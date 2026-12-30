-- OAK V1 Additive Forward-Only Migration: Stripe Webhook Processing & Late Settlement Compensation RPCs (P4-006)
-- Forward-only: DO NOT modify 20261217000001..20261229000001 or public.oak_guard_registrations_update().
--
-- Canonical anti-deadlock lock order (compatible with P4-003, P4-004, P4-005, P5-003, P5-004):
--   unlocked peek -> events/organizations (FOR SHARE OF e, o)
--   -> event_modalities (FOR UPDATE ORDER BY id ASC)
--   -> price_tiers (FOR SHARE OF pt)
--   -> registrations (FOR UPDATE) + concurrent modification guard (40001)
--   -> payments (FOR UPDATE ORDER BY id ASC)
--   -> existing payment_webhook_events compensation row (FOR UPDATE ORDER BY id ASC) when charge.refunded.
--
-- Authorization invariant (AMB-P406-02):
--   All 3 RPCs require SYSTEM_WEBHOOK scope via oak_is_privileged_system_scope(),
--   are REVOKED from PUBLIC, anon, authenticated and oak_app_runtime, and are GRANTED
--   only to service_role (when present). payment_webhook_events keeps 0 RLS policies
--   for anon/authenticated; public.payments.status enum remains closed and untouched.

SET lock_timeout = '5s';
SET statement_timeout = '30s';

-- =============================================================================
-- 1. Additive nullable compensation_metadata column, CHECK constraint & index
-- =============================================================================

ALTER TABLE public.payment_webhook_events
  ADD COLUMN IF NOT EXISTS compensation_metadata JSONB DEFAULT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
      FROM pg_constraint
     WHERE conname = 'payment_webhook_events_compensation_metadata_check'
       AND conrelid = 'public.payment_webhook_events'::regclass
  ) THEN
    ALTER TABLE public.payment_webhook_events
      ADD CONSTRAINT payment_webhook_events_compensation_metadata_check
      CHECK (
        compensation_metadata IS NULL
        OR (
          jsonb_typeof(compensation_metadata) = 'object'
          AND (
            compensation_metadata - ARRAY[
              'compensationStatus',
              'conflictReason',
              'reconciledFromPaymentId',
              'providerPaymentIntentId',
              'providerRefundId',
              'idempotencyKey',
              'registrationId',
              'providerEventId',
              'amountCents',
              'currency',
              'alertId',
              'refundAttemptCount',
              'lastErrorCode',
              'updatedAtUtc'
            ]::text[]
          ) = '{}'::jsonb
          AND (
            compensation_metadata ?& ARRAY[
              'compensationStatus',
              'conflictReason',
              'reconciledFromPaymentId',
              'providerPaymentIntentId',
              'idempotencyKey',
              'registrationId',
              'providerEventId',
              'amountCents',
              'currency',
              'alertId',
              'refundAttemptCount',
              'updatedAtUtc'
            ]::text[]
          )
          AND (compensation_metadata ->> 'compensationStatus') IN (
            'REFUND_PENDING',
            'REFUND_INITIATED',
            'REFUNDED',
            'MANUAL_INTERVENTION_REQUIRED'
          )
          AND (compensation_metadata ->> 'conflictReason') IN (
            'CAPACITY_EXHAUSTED',
            'EVENT_CLOSED_OR_CANCELLED',
            'REGISTRATION_DEADLINE_PASSED',
            'DUPLICATE_ACTIVE_REGISTRATION'
          )
          AND (compensation_metadata ->> 'currency') = 'EUR'
          AND jsonb_typeof(compensation_metadata -> 'amountCents') = 'number'
          AND (compensation_metadata ->> 'amountCents') ~ '^[0-9]+$'
          AND ((compensation_metadata ->> 'amountCents')::bigint) >= 0
          AND (compensation_metadata ->> 'idempotencyKey') ~ '^refund:late_settlement:evt_[A-Za-z0-9_]{6,120}$'
          AND (compensation_metadata ->> 'providerEventId') ~ '^evt_[A-Za-z0-9_]{6,120}$'
          AND (compensation_metadata ->> 'registrationId') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
          AND (compensation_metadata ->> 'reconciledFromPaymentId') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
          AND char_length(compensation_metadata ->> 'providerPaymentIntentId') BETWEEN 6 AND 128
          AND (
            NOT (compensation_metadata ? 'providerRefundId')
            OR jsonb_typeof(compensation_metadata -> 'providerRefundId') = 'null'
            OR (
              jsonb_typeof(compensation_metadata -> 'providerRefundId') = 'string'
              AND char_length(compensation_metadata ->> 'providerRefundId') BETWEEN 1 AND 128
            )
          )
          AND (compensation_metadata ->> 'alertId') = 'AL-04'
          AND jsonb_typeof(compensation_metadata -> 'refundAttemptCount') = 'number'
          AND (compensation_metadata ->> 'refundAttemptCount') ~ '^[0-9]+$'
          AND ((compensation_metadata ->> 'refundAttemptCount')::bigint) >= 0
          AND (
            NOT (compensation_metadata ? 'lastErrorCode')
            OR jsonb_typeof(compensation_metadata -> 'lastErrorCode') = 'null'
            OR (
              jsonb_typeof(compensation_metadata -> 'lastErrorCode') = 'string'
              AND char_length(compensation_metadata ->> 'lastErrorCode') BETWEEN 1 AND 80
            )
          )
          AND (compensation_metadata ->> 'updatedAtUtc') ~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?Z$'
        )
      );
  END IF;
END
$$;

CREATE INDEX IF NOT EXISTS payment_webhook_events_pending_comp_idx
  ON public.payment_webhook_events (received_at_utc)
  WHERE processing_status IN ('LATE_SETTLEMENT_CONFLICT', 'LATE_SETTLEMENT_REFUND_INITIATED');

-- =============================================================================
-- 2. Main Transactional Webhook Processor RPC (TX_WEBHOOK)
-- =============================================================================

CREATE OR REPLACE FUNCTION public.oak_process_stripe_webhook_event(
  p_provider_event_id TEXT,
  p_event_type TEXT,
  p_correlation_id UUID,
  p_sanitized_summary JSONB,
  p_registration_id UUID DEFAULT NULL,
  p_provider_checkout_session_id TEXT DEFAULT NULL,
  p_provider_payment_intent_id TEXT DEFAULT NULL,
  p_provider_charge_id TEXT DEFAULT NULL,
  p_amount_cents INTEGER DEFAULT NULL,
  p_amount_refunded_cents INTEGER DEFAULT NULL,
  p_currency TEXT DEFAULT NULL,
  p_payment_status TEXT DEFAULT NULL,
  p_failure_reason_code TEXT DEFAULT NULL
)
RETURNS TABLE (
  webhook_event_id UUID,
  provider_event_id TEXT,
  processing_status TEXT,
  ack_status TEXT,
  idempotent_replay BOOLEAN,
  payment_id UUID,
  registration_id UUID,
  reconciled_from_payment_id UUID,
  conflict_reason TEXT,
  compensation_status TEXT,
  provider_payment_intent_id TEXT,
  amount_cents INTEGER,
  currency TEXT,
  alert_id TEXT,
  alert_summary_code TEXT,
  http_status INTEGER,
  should_trigger_refund BOOLEAN,
  should_retry_refund BOOLEAN,
  refund_idempotency_key TEXT,
  outbox_created BOOLEAN
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
SET lock_timeout = '5s'
SET statement_timeout = '30s'
AS $$
DECLARE
  v_now_utc TIMESTAMPTZ := timezone('utc', now());
  v_now_iso TEXT := to_char(timezone('utc', now()), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
  v_draft_ttl CONSTANT INTERVAL := INTERVAL '7 days';
  v_webhook_id UUID;
  v_existing_webhook RECORD;
  v_attempt_key TEXT;
  v_reg_from_arg UUID := NULL;
  v_reg_from_session UUID := NULL;
  v_reg_from_intent UUID := NULL;
  v_reg_from_comp UUID := NULL;
  v_peek_reg_id UUID := NULL;
  v_peek RECORD;
  v_event RECORD;
  v_locked_mod RECORD;
  v_mod RECORD;
  v_mod_found BOOLEAN := FALSE;
  v_reg RECORD;
  v_pay RECORD;
  v_has_settled_payment BOOLEAN := FALSE;
  v_has_active_payment BOOLEAN := FALSE;
  v_has_other_active_payment BOOLEAN := FALSE;
  v_has_other_active_reg BOOLEAN := FALSE;
  v_has_other_draft_reg BOOLEAN := FALSE;
  v_match_session RECORD;
  v_match_session_found BOOLEAN := FALSE;
  v_match_intent RECORD;
  v_match_intent_found BOOLEAN := FALSE;
  v_match_attempt RECORD;
  v_match_attempt_found BOOLEAN := FALSE;
  v_target_pay RECORD;
  v_target_pay_found BOOLEAN := FALSE;
  v_new_payment RECORD;
  v_comp_webhook RECORD;
  v_comp_active_found BOOLEAN := FALSE;
  v_comp_refunded_found BOOLEAN := FALSE;
  v_conflict_reason TEXT := NULL;
  v_refund_idem_key TEXT := NULL;
  v_comp_metadata JSONB := NULL;
  v_updated_comp_metadata JSONB := NULL;
  v_outbox_rows INTEGER := 0;
  v_released_slot BOOLEAN := FALSE;
  v_expected_comp_amount INTEGER := NULL;
  v_comp_reconciled_pay_id UUID := NULL;
BEGIN
  -- Strict privileged scope guard (defense-in-depth alongside REVOKEs).
  IF NOT public.oak_is_privileged_system_scope(ARRAY['SYSTEM_WEBHOOK']::text[]) THEN
    RAISE EXCEPTION 'OAK_FORBIDDEN: SYSTEM_WEBHOOK scope is required.'
      USING ERRCODE = '42501';
  END IF;

  IF p_provider_event_id IS NULL
    OR p_provider_event_id !~ '^evt_[A-Za-z0-9_]{6,120}$'
    OR p_event_type IS NULL
    OR char_length(btrim(p_event_type)) = 0
    OR p_correlation_id IS NULL
    OR p_sanitized_summary IS NULL
    OR jsonb_typeof(p_sanitized_summary) <> 'object'
  THEN
    RAISE EXCEPTION 'OAK_INVALID_ARGUMENT: Valid Stripe webhook event parameters are required.'
      USING ERRCODE = '22023';
  END IF;

  v_attempt_key := NULLIF(btrim(p_sanitized_summary ->> 'paymentAttemptIdempotencyKey'), '');

  -- Step 1: Atomic deduplication on provider_event_id UNIQUE.
  INSERT INTO public.payment_webhook_events (
    provider,
    provider_event_id,
    event_type,
    processing_status,
    sanitized_summary,
    received_at_utc
  )
  VALUES (
    'stripe',
    p_provider_event_id,
    p_event_type,
    'RECEIVED',
    p_sanitized_summary,
    v_now_utc
  )
  ON CONFLICT ON CONSTRAINT payment_webhook_events_provider_event_id_key DO NOTHING
  RETURNING id
    INTO v_webhook_id;

  IF v_webhook_id IS NULL THEN
    SELECT pwe.*
      INTO v_existing_webhook
      FROM public.payment_webhook_events AS pwe
     WHERE pwe.provider_event_id = p_provider_event_id
       FOR UPDATE;

    IF v_existing_webhook.processing_status = 'LATE_SETTLEMENT_CONFLICT'
      AND v_existing_webhook.compensation_metadata IS NOT NULL
      AND (v_existing_webhook.compensation_metadata ->> 'compensationStatus') = 'REFUND_PENDING'
    THEN
      webhook_event_id := v_existing_webhook.id;
      provider_event_id := v_existing_webhook.provider_event_id;
      processing_status := v_existing_webhook.processing_status;
      ack_status := 'LATE_SETTLEMENT_CONFLICT';
      idempotent_replay := TRUE;
      payment_id := v_existing_webhook.payment_id;
      registration_id := (v_existing_webhook.compensation_metadata ->> 'registrationId')::uuid;
      reconciled_from_payment_id := (v_existing_webhook.compensation_metadata ->> 'reconciledFromPaymentId')::uuid;
      conflict_reason := v_existing_webhook.compensation_metadata ->> 'conflictReason';
      compensation_status := 'REFUND_PENDING';
      provider_payment_intent_id := v_existing_webhook.compensation_metadata ->> 'providerPaymentIntentId';
      amount_cents := (v_existing_webhook.compensation_metadata ->> 'amountCents')::integer;
      currency := v_existing_webhook.compensation_metadata ->> 'currency';
      alert_id := NULL;
      alert_summary_code := NULL;
      http_status := 200;
      should_trigger_refund := TRUE;
      should_retry_refund := TRUE;
      refund_idempotency_key := v_existing_webhook.compensation_metadata ->> 'idempotencyKey';
      outbox_created := FALSE;
      RETURN NEXT;
      RETURN;
    END IF;

    webhook_event_id := v_existing_webhook.id;
    provider_event_id := v_existing_webhook.provider_event_id;
    processing_status := v_existing_webhook.processing_status;
    ack_status := 'DUPLICATE_IGNORED';
    idempotent_replay := TRUE;
    payment_id := v_existing_webhook.payment_id;
    registration_id := CASE
      WHEN (v_existing_webhook.sanitized_summary ->> 'registrationId') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        THEN (v_existing_webhook.sanitized_summary ->> 'registrationId')::uuid
      ELSE NULL
    END;
    reconciled_from_payment_id := CASE
      WHEN v_existing_webhook.compensation_metadata IS NOT NULL
        THEN (v_existing_webhook.compensation_metadata ->> 'reconciledFromPaymentId')::uuid
      ELSE NULL
    END;
    conflict_reason := CASE
      WHEN v_existing_webhook.compensation_metadata IS NOT NULL
        THEN v_existing_webhook.compensation_metadata ->> 'conflictReason'
      ELSE NULL
    END;
    compensation_status := CASE
      WHEN v_existing_webhook.compensation_metadata IS NOT NULL
        THEN v_existing_webhook.compensation_metadata ->> 'compensationStatus'
      ELSE NULL
    END;
    provider_payment_intent_id := CASE
      WHEN v_existing_webhook.compensation_metadata IS NOT NULL
        THEN v_existing_webhook.compensation_metadata ->> 'providerPaymentIntentId'
      ELSE NULL
    END;
    amount_cents := CASE
      WHEN v_existing_webhook.compensation_metadata IS NOT NULL
        THEN (v_existing_webhook.compensation_metadata ->> 'amountCents')::integer
      ELSE NULL
    END;
    currency := CASE
      WHEN v_existing_webhook.compensation_metadata IS NOT NULL
        THEN v_existing_webhook.compensation_metadata ->> 'currency'
      ELSE NULL
    END;
    alert_id := NULL;
    alert_summary_code := NULL;
    http_status := 200;
    should_trigger_refund := FALSE;
    should_retry_refund := FALSE;
    refund_idempotency_key := NULL;
    outbox_created := FALSE;
    RETURN NEXT;
    RETURN;
  END IF;

  -- Step 1b: Unsupported event types or unpaid checkout.session.completed -> IGNORED_OUT_OF_ORDER (200 OK).
  IF p_event_type NOT IN (
    'checkout.session.completed',
    'checkout.session.expired',
    'payment_intent.payment_failed',
    'charge.refunded'
  )
    OR (p_event_type = 'checkout.session.completed' AND COALESCE(p_payment_status, '') <> 'paid')
  THEN
    UPDATE public.payment_webhook_events AS pwe
       SET processing_status = 'IGNORED_OUT_OF_ORDER',
           processed_at_utc = v_now_utc
     WHERE pwe.id = v_webhook_id;

    webhook_event_id := v_webhook_id;
    provider_event_id := p_provider_event_id;
    processing_status := 'IGNORED_OUT_OF_ORDER';
    ack_status := 'IGNORED_OUT_OF_ORDER';
    idempotent_replay := FALSE;
    payment_id := NULL;
    registration_id := NULL;
    reconciled_from_payment_id := NULL;
    conflict_reason := NULL;
    compensation_status := NULL;
    provider_payment_intent_id := NULL;
    amount_cents := NULL;
    currency := NULL;
    alert_id := NULL;
    alert_summary_code := NULL;
    http_status := 200;
    should_trigger_refund := FALSE;
    should_retry_refund := FALSE;
    refund_idempotency_key := NULL;
    outbox_created := FALSE;
    RETURN NEXT;
    RETURN;
  END IF;

  -- Step 2: Unlocked peek to resolve target registration_id & cross-check consistency.
  IF p_registration_id IS NOT NULL THEN
    SELECT r.id
      INTO v_reg_from_arg
      FROM public.registrations AS r
     WHERE r.id = p_registration_id;

    IF NOT FOUND THEN
      UPDATE public.payment_webhook_events AS pwe
         SET processing_status = 'FAILED',
             processed_at_utc = v_now_utc
       WHERE pwe.id = v_webhook_id;

      webhook_event_id := v_webhook_id;
      provider_event_id := p_provider_event_id;
      processing_status := 'FAILED';
      ack_status := 'FAILED';
      idempotent_replay := FALSE;
      payment_id := NULL;
      registration_id := p_registration_id;
      reconciled_from_payment_id := NULL;
      conflict_reason := NULL;
      compensation_status := NULL;
      provider_payment_intent_id := p_provider_payment_intent_id;
      amount_cents := p_amount_cents;
      currency := p_currency;
      alert_id := 'AL-01';
      alert_summary_code := 'WEBHOOK_REGISTRATION_NOT_FOUND';
      http_status := 422;
      should_trigger_refund := FALSE;
      should_retry_refund := FALSE;
      refund_idempotency_key := NULL;
      outbox_created := FALSE;
      RETURN NEXT;
      RETURN;
    END IF;
  END IF;

  IF p_provider_checkout_session_id IS NOT NULL THEN
    SELECT p.registration_id
      INTO v_reg_from_session
      FROM public.payments AS p
     WHERE p.provider_checkout_session_id = p_provider_checkout_session_id
     ORDER BY (p.status <> 'FAILED') DESC, p.created_at_utc DESC, p.id DESC
     LIMIT 1;
  END IF;

  IF p_provider_payment_intent_id IS NOT NULL THEN
    SELECT p.registration_id
      INTO v_reg_from_intent
      FROM public.payments AS p
     WHERE p.provider_payment_intent_id = p_provider_payment_intent_id
     ORDER BY (p.status <> 'FAILED') DESC, p.created_at_utc DESC, p.id DESC
     LIMIT 1;
  END IF;

  IF p_event_type = 'charge.refunded' AND p_provider_payment_intent_id IS NOT NULL THEN
    SELECT (pwe.compensation_metadata ->> 'registrationId')::uuid
      INTO v_reg_from_comp
      FROM public.payment_webhook_events AS pwe
     WHERE pwe.compensation_metadata IS NOT NULL
       AND (pwe.compensation_metadata ->> 'providerPaymentIntentId') = p_provider_payment_intent_id
     ORDER BY (pwe.processing_status IN ('LATE_SETTLEMENT_CONFLICT', 'LATE_SETTLEMENT_REFUND_INITIATED')) DESC,
              pwe.received_at_utc DESC,
              pwe.id DESC
     LIMIT 1;
  END IF;

  IF (v_reg_from_arg IS NOT NULL AND v_reg_from_session IS NOT NULL AND v_reg_from_arg <> v_reg_from_session)
    OR (v_reg_from_arg IS NOT NULL AND v_reg_from_intent IS NOT NULL AND v_reg_from_arg <> v_reg_from_intent)
    OR (v_reg_from_arg IS NOT NULL AND v_reg_from_comp IS NOT NULL AND v_reg_from_arg <> v_reg_from_comp)
    OR (v_reg_from_session IS NOT NULL AND v_reg_from_intent IS NOT NULL AND v_reg_from_session <> v_reg_from_intent)
    OR (v_reg_from_session IS NOT NULL AND v_reg_from_comp IS NOT NULL AND v_reg_from_session <> v_reg_from_comp)
    OR (v_reg_from_intent IS NOT NULL AND v_reg_from_comp IS NOT NULL AND v_reg_from_intent <> v_reg_from_comp)
  THEN
    UPDATE public.payment_webhook_events AS pwe
       SET processing_status = 'FAILED',
           processed_at_utc = v_now_utc
     WHERE pwe.id = v_webhook_id;

    webhook_event_id := v_webhook_id;
    provider_event_id := p_provider_event_id;
    processing_status := 'FAILED';
    ack_status := 'FAILED';
    idempotent_replay := FALSE;
    payment_id := NULL;
    registration_id := COALESCE(v_reg_from_arg, v_reg_from_session, v_reg_from_intent, v_reg_from_comp);
    reconciled_from_payment_id := NULL;
    conflict_reason := NULL;
    compensation_status := NULL;
    provider_payment_intent_id := p_provider_payment_intent_id;
    amount_cents := p_amount_cents;
    currency := p_currency;
    alert_id := 'AL-01';
    alert_summary_code := 'WEBHOOK_REGISTRATION_MISMATCH';
    http_status := 422;
    should_trigger_refund := FALSE;
    should_retry_refund := FALSE;
    refund_idempotency_key := NULL;
    outbox_created := FALSE;
    RETURN NEXT;
    RETURN;
  END IF;

  v_peek_reg_id := COALESCE(v_reg_from_arg, v_reg_from_session, v_reg_from_intent, v_reg_from_comp);

  IF v_peek_reg_id IS NULL THEN
    UPDATE public.payment_webhook_events AS pwe
       SET processing_status = 'FAILED',
           processed_at_utc = v_now_utc
     WHERE pwe.id = v_webhook_id;

    webhook_event_id := v_webhook_id;
    provider_event_id := p_provider_event_id;
    processing_status := 'FAILED';
    ack_status := 'FAILED';
    idempotent_replay := FALSE;
    payment_id := NULL;
    registration_id := NULL;
    reconciled_from_payment_id := NULL;
    conflict_reason := NULL;
    compensation_status := NULL;
    provider_payment_intent_id := p_provider_payment_intent_id;
    amount_cents := p_amount_cents;
    currency := p_currency;
    alert_id := 'AL-01';
    alert_summary_code := 'WEBHOOK_REGISTRATION_NOT_FOUND';
    http_status := 422;
    should_trigger_refund := FALSE;
    should_retry_refund := FALSE;
    refund_idempotency_key := NULL;
    outbox_created := FALSE;
    RETURN NEXT;
    RETURN;
  END IF;

  SELECT r.id, r.event_id, r.event_modality_id, r.price_tier_id, r.user_id
    INTO v_peek
    FROM public.registrations AS r
   WHERE r.id = v_peek_reg_id;

  -- Step 3: Canonical Anti-Deadlock Locks.
  SELECT e.id, e.organization_id, e.status AS event_status, e.registration_closes_at_utc, o.status AS org_status
    INTO v_event
    FROM public.events AS e
    JOIN public.organizations AS o ON o.id = e.organization_id
   WHERE e.id = v_peek.event_id
     FOR SHARE OF e, o;

  FOR v_locked_mod IN
    SELECT em.id, em.capacity_limit, em.reserved_count
      FROM public.event_modalities AS em
     WHERE em.event_id = v_peek.event_id AND em.id = v_peek.event_modality_id
     ORDER BY em.id ASC
       FOR UPDATE
  LOOP
    v_mod := v_locked_mod;
    v_mod_found := TRUE;
  END LOOP;

  PERFORM 1 FROM public.price_tiers AS pt WHERE pt.id = v_peek.price_tier_id FOR SHARE OF pt;

  SELECT r.* INTO v_reg FROM public.registrations AS r WHERE r.id = v_peek_reg_id FOR UPDATE;

  IF NOT FOUND
    OR v_reg.event_id <> v_peek.event_id
    OR v_reg.event_modality_id <> v_peek.event_modality_id
    OR v_reg.price_tier_id <> v_peek.price_tier_id
  THEN
    RAISE EXCEPTION 'OAK_CONCURRENT_MODIFICATION: Registration changed concurrently; retry request.'
      USING ERRCODE = '40001';
  END IF;

  FOR v_pay IN
    SELECT p.* FROM public.payments AS p WHERE p.registration_id = v_reg.id ORDER BY p.id ASC FOR UPDATE
  LOOP
    IF v_pay.status IN ('SUCCEEDED', 'REFUNDED') THEN v_has_settled_payment := TRUE; END IF;
    IF v_pay.status IN ('CREATED', 'REQUIRES_ACTION', 'SUCCEEDED') THEN v_has_active_payment := TRUE; END IF;

    IF p_provider_checkout_session_id IS NOT NULL AND v_pay.provider_checkout_session_id = p_provider_checkout_session_id THEN
      IF NOT v_match_session_found THEN
        v_match_session := v_pay; v_match_session_found := TRUE;
      ELSIF (v_match_session.status = 'FAILED' AND v_pay.status <> 'FAILED')
        OR ((v_match_session.status <> 'FAILED') = (v_pay.status <> 'FAILED') AND v_pay.created_at_utc >= v_match_session.created_at_utc)
      THEN
        v_match_session := v_pay; v_match_session_found := TRUE;
      END IF;
    END IF;

    IF p_provider_payment_intent_id IS NOT NULL AND v_pay.provider_payment_intent_id = p_provider_payment_intent_id THEN
      IF NOT v_match_intent_found THEN
        v_match_intent := v_pay; v_match_intent_found := TRUE;
      ELSIF (v_match_intent.status = 'FAILED' AND v_pay.status <> 'FAILED')
        OR ((v_match_intent.status <> 'FAILED') = (v_pay.status <> 'FAILED') AND v_pay.created_at_utc >= v_match_intent.created_at_utc)
      THEN
        v_match_intent := v_pay; v_match_intent_found := TRUE;
      END IF;
    END IF;

    IF v_attempt_key IS NOT NULL AND v_pay.idempotency_key = v_attempt_key THEN
      v_match_attempt := v_pay; v_match_attempt_found := TRUE;
    END IF;
  END LOOP;

  IF v_match_session_found THEN v_target_pay := v_match_session; v_target_pay_found := TRUE;
  ELSIF v_match_intent_found THEN v_target_pay := v_match_intent; v_target_pay_found := TRUE;
  ELSIF v_match_attempt_found THEN v_target_pay := v_match_attempt; v_target_pay_found := TRUE;
  END IF;

  IF p_event_type = 'charge.refunded' AND p_provider_payment_intent_id IS NOT NULL THEN
    FOR v_existing_webhook IN
      SELECT pwe.* FROM public.payment_webhook_events AS pwe
       WHERE pwe.id <> v_webhook_id
         AND pwe.compensation_metadata IS NOT NULL
         AND (pwe.compensation_metadata ->> 'providerPaymentIntentId') = p_provider_payment_intent_id
       ORDER BY pwe.id ASC
         FOR UPDATE
    LOOP
      IF v_existing_webhook.processing_status IN ('LATE_SETTLEMENT_CONFLICT', 'LATE_SETTLEMENT_REFUND_INITIATED')
        AND (v_existing_webhook.compensation_metadata ->> 'compensationStatus') IN ('REFUND_PENDING', 'REFUND_INITIATED', 'MANUAL_INTERVENTION_REQUIRED')
      THEN
        IF NOT v_comp_active_found THEN v_comp_webhook := v_existing_webhook; v_comp_active_found := TRUE; END IF;
      ELSIF (v_existing_webhook.compensation_metadata ->> 'compensationStatus') = 'REFUNDED' THEN
        v_comp_refunded_found := TRUE;
        IF NOT v_comp_active_found THEN v_comp_webhook := v_existing_webhook; END IF;
      END IF;
    END LOOP;
  END IF;
  -- =========================================================================
  -- Branch 1: checkout.session.completed (payment_status = 'paid')
  -- =========================================================================
  IF p_event_type = 'checkout.session.completed' THEN
    IF p_currency IS DISTINCT FROM 'EUR' OR p_amount_cents IS NULL OR p_amount_cents < 0 THEN
      UPDATE public.payment_webhook_events AS pwe
         SET processing_status = 'FAILED', payment_id = CASE WHEN v_target_pay_found THEN v_target_pay.id ELSE NULL END, processed_at_utc = v_now_utc
       WHERE pwe.id = v_webhook_id;
      webhook_event_id := v_webhook_id; provider_event_id := p_provider_event_id; processing_status := 'FAILED'; ack_status := 'FAILED'; idempotent_replay := FALSE;
      payment_id := CASE WHEN v_target_pay_found THEN v_target_pay.id ELSE NULL END; registration_id := v_reg.id; reconciled_from_payment_id := NULL;
      conflict_reason := NULL; compensation_status := NULL; provider_payment_intent_id := p_provider_payment_intent_id; amount_cents := p_amount_cents; currency := p_currency;
      alert_id := 'AL-01'; alert_summary_code := 'WEBHOOK_AMOUNT_OR_CURRENCY_MISMATCH'; http_status := 422;
      should_trigger_refund := FALSE; should_retry_refund := FALSE; refund_idempotency_key := NULL; outbox_created := FALSE;
      RETURN NEXT; RETURN;
    END IF;

    IF NOT v_target_pay_found THEN
      UPDATE public.payment_webhook_events AS pwe SET processing_status = 'FAILED', processed_at_utc = v_now_utc WHERE pwe.id = v_webhook_id;
      webhook_event_id := v_webhook_id; provider_event_id := p_provider_event_id; processing_status := 'FAILED'; ack_status := 'FAILED'; idempotent_replay := FALSE;
      payment_id := NULL; registration_id := v_reg.id; reconciled_from_payment_id := NULL; conflict_reason := NULL; compensation_status := NULL;
      provider_payment_intent_id := p_provider_payment_intent_id; amount_cents := p_amount_cents; currency := p_currency;
      alert_id := 'AL-01'; alert_summary_code := 'WEBHOOK_PAYMENT_NOT_FOUND'; http_status := 422;
      should_trigger_refund := FALSE; should_retry_refund := FALSE; refund_idempotency_key := NULL; outbox_created := FALSE;
      RETURN NEXT; RETURN;
    END IF;

    IF v_target_pay.provider_checkout_session_id IS NOT NULL AND p_provider_checkout_session_id IS NOT NULL AND v_target_pay.provider_checkout_session_id <> p_provider_checkout_session_id THEN
      UPDATE public.payment_webhook_events AS pwe SET processing_status = 'FAILED', payment_id = v_target_pay.id, processed_at_utc = v_now_utc WHERE pwe.id = v_webhook_id;
      webhook_event_id := v_webhook_id; provider_event_id := p_provider_event_id; processing_status := 'FAILED'; ack_status := 'FAILED'; idempotent_replay := FALSE;
      payment_id := v_target_pay.id; registration_id := v_reg.id; reconciled_from_payment_id := NULL; conflict_reason := NULL; compensation_status := NULL;
      provider_payment_intent_id := p_provider_payment_intent_id; amount_cents := p_amount_cents; currency := p_currency;
      alert_id := 'AL-01'; alert_summary_code := 'WEBHOOK_SESSION_MISMATCH'; http_status := 422;
      should_trigger_refund := FALSE; should_retry_refund := FALSE; refund_idempotency_key := NULL; outbox_created := FALSE;
      RETURN NEXT; RETURN;
    END IF;

    IF p_amount_cents <> v_target_pay.amount_cents OR p_currency <> v_target_pay.currency THEN
      UPDATE public.payment_webhook_events AS pwe SET processing_status = 'FAILED', payment_id = v_target_pay.id, processed_at_utc = v_now_utc WHERE pwe.id = v_webhook_id;
      webhook_event_id := v_webhook_id; provider_event_id := p_provider_event_id; processing_status := 'FAILED'; ack_status := 'FAILED'; idempotent_replay := FALSE;
      payment_id := v_target_pay.id; registration_id := v_reg.id; reconciled_from_payment_id := NULL; conflict_reason := NULL; compensation_status := NULL;
      provider_payment_intent_id := p_provider_payment_intent_id; amount_cents := p_amount_cents; currency := p_currency;
      alert_id := 'AL-01'; alert_summary_code := 'WEBHOOK_AMOUNT_OR_CURRENCY_MISMATCH'; http_status := 422;
      should_trigger_refund := FALSE; should_retry_refund := FALSE; refund_idempotency_key := NULL; outbox_created := FALSE;
      RETURN NEXT; RETURN;
    END IF;

    IF v_target_pay.status IN ('SUCCEEDED', 'REFUNDED') THEN
      UPDATE public.payment_webhook_events AS pwe SET processing_status = 'IGNORED_OUT_OF_ORDER', payment_id = v_target_pay.id, processed_at_utc = v_now_utc WHERE pwe.id = v_webhook_id;
      webhook_event_id := v_webhook_id; provider_event_id := p_provider_event_id; processing_status := 'IGNORED_OUT_OF_ORDER'; ack_status := 'IGNORED_OUT_OF_ORDER'; idempotent_replay := FALSE;
      payment_id := v_target_pay.id; registration_id := v_reg.id; reconciled_from_payment_id := NULL; conflict_reason := NULL; compensation_status := NULL;
      provider_payment_intent_id := p_provider_payment_intent_id; amount_cents := p_amount_cents; currency := p_currency;
      alert_id := NULL; alert_summary_code := NULL; http_status := 200;
      should_trigger_refund := FALSE; should_retry_refund := FALSE; refund_idempotency_key := NULL; outbox_created := FALSE;
      RETURN NEXT; RETURN;
    END IF;

    IF v_target_pay.status IN ('CREATED', 'REQUIRES_ACTION') THEN
      IF v_reg.status <> 'PENDING_PAYMENT' THEN
        UPDATE public.payment_webhook_events AS pwe SET processing_status = 'FAILED', payment_id = v_target_pay.id, processed_at_utc = v_now_utc WHERE pwe.id = v_webhook_id;
        webhook_event_id := v_webhook_id; provider_event_id := p_provider_event_id; processing_status := 'FAILED'; ack_status := 'FAILED'; idempotent_replay := FALSE;
        payment_id := v_target_pay.id; registration_id := v_reg.id; reconciled_from_payment_id := NULL; conflict_reason := NULL; compensation_status := NULL;
        provider_payment_intent_id := p_provider_payment_intent_id; amount_cents := p_amount_cents; currency := p_currency;
        alert_id := 'AL-01'; alert_summary_code := 'WEBHOOK_INVALID_REGISTRATION_STATE'; http_status := 422;
        should_trigger_refund := FALSE; should_retry_refund := FALSE; refund_idempotency_key := NULL; outbox_created := FALSE;
        RETURN NEXT; RETURN;
      END IF;

      UPDATE public.payments AS p
         SET status = 'SUCCEEDED',
             provider_checkout_session_id = COALESCE(p.provider_checkout_session_id, p_provider_checkout_session_id),
             provider_payment_intent_id = COALESCE(p.provider_payment_intent_id, p_provider_payment_intent_id),
             succeeded_at_utc = v_now_utc
       WHERE p.id = v_target_pay.id AND p.status IN ('CREATED', 'REQUIRES_ACTION');

      IF NOT FOUND THEN
        RAISE EXCEPTION 'OAK_CONCURRENT_MODIFICATION: Payment changed concurrently.' USING ERRCODE = '40001';
      END IF;

      UPDATE public.registrations AS r
         SET status = 'CONFIRMED', confirmed_at_utc = v_now_utc, reserved_until_utc = NULL, draft_expires_at_utc = NULL, updated_at_utc = v_now_utc
       WHERE r.id = v_reg.id AND r.status = 'PENDING_PAYMENT';

      IF NOT FOUND THEN
        RAISE EXCEPTION 'OAK_CONCURRENT_MODIFICATION: Registration changed concurrently.' USING ERRCODE = '40001';
      END IF;

      INSERT INTO public.communication_logs (
        idempotency_key, registration_id, event_id, recipient_user_id, communication_type, provider, provider_message_id, status, template_version, created_at_utc, sent_at_utc
      ) VALUES (
        'confirm:' || lower(v_reg.id::text), v_reg.id, v_reg.event_id, v_reg.user_id, 'REGISTRATION_CONFIRMATION', 'resend_sandbox', NULL, 'PENDING', 'confirm-es-v1.0.0', v_now_utc, NULL
      ) ON CONFLICT ON CONSTRAINT communication_logs_idempotency_key_key DO NOTHING;
      GET DIAGNOSTICS v_outbox_rows = ROW_COUNT;

      INSERT INTO public.audit_logs (
        created_at_utc, correlation_id, actor_id, actor_role, organization_id, action, resource_type, resource_id, reason, metadata_safe
      ) VALUES
        (v_now_utc, p_correlation_id, NULL, 'SYSTEM_WEBHOOK', v_event.organization_id, 'PAYMENT_SUCCEEDED', 'Payment', v_target_pay.id, NULL,
         jsonb_build_object('flow', 'stripe_webhook_completed', 'providerEventId', p_provider_event_id, 'registrationId', v_reg.id, 'amountCents', p_amount_cents, 'currency', 'EUR', 'provider', 'stripe_test', 'mode', 'test')),
        (v_now_utc, p_correlation_id, NULL, 'SYSTEM_WEBHOOK', v_event.organization_id, 'REGISTRATION_CONFIRMED', 'Registration', v_reg.id, NULL,
         jsonb_build_object('flow', 'stripe_webhook_completed', 'providerEventId', p_provider_event_id, 'paymentId', v_target_pay.id, 'previousStatus', 'PENDING_PAYMENT', 'newStatus', 'CONFIRMED'));

      UPDATE public.payment_webhook_events AS pwe SET processing_status = 'PROCESSED', payment_id = v_target_pay.id, processed_at_utc = v_now_utc WHERE pwe.id = v_webhook_id;

      webhook_event_id := v_webhook_id; provider_event_id := p_provider_event_id; processing_status := 'PROCESSED'; ack_status := 'PROCESSED'; idempotent_replay := FALSE;
      payment_id := v_target_pay.id; registration_id := v_reg.id; reconciled_from_payment_id := NULL; conflict_reason := NULL; compensation_status := NULL;
      provider_payment_intent_id := p_provider_payment_intent_id; amount_cents := p_amount_cents; currency := 'EUR';
      alert_id := NULL; alert_summary_code := NULL; http_status := 200;
      should_trigger_refund := FALSE; should_retry_refund := FALSE; refund_idempotency_key := NULL; outbox_created := (v_outbox_rows > 0);
      RETURN NEXT; RETURN;
    END IF;

    -- Late Settlement path (v_target_pay.status = 'FAILED'): NEVER mutate FAILED row.
    SELECT EXISTS (
      SELECT 1 FROM public.registrations AS r_other
       WHERE r_other.user_id = v_reg.user_id AND r_other.event_modality_id = v_reg.event_modality_id
         AND r_other.status IN ('PENDING_PAYMENT', 'CONFIRMED') AND r_other.id <> v_reg.id
    ) INTO v_has_other_active_reg;

    IF v_has_other_active_reg OR v_has_settled_payment OR v_has_active_payment OR v_reg.status IN ('PENDING_PAYMENT', 'CONFIRMED') THEN
      v_conflict_reason := 'DUPLICATE_ACTIVE_REGISTRATION';
    ELSIF v_event.org_status <> 'ACTIVE' OR v_event.event_status <> 'PUBLISHED' OR v_reg.status IN ('CANCELLED', 'REFUNDED') THEN
      v_conflict_reason := 'EVENT_CLOSED_OR_CANCELLED';
    ELSIF v_event.registration_closes_at_utc <= v_now_utc THEN
      v_conflict_reason := 'REGISTRATION_DEADLINE_PASSED';
    ELSIF NOT v_mod_found THEN
      v_conflict_reason := 'CAPACITY_EXHAUSTED';
    ELSIF v_mod.reserved_count >= v_mod.capacity_limit THEN
      v_conflict_reason := 'CAPACITY_EXHAUSTED';
    END IF;

    IF v_conflict_reason IS NULL AND v_reg.status = 'DRAFT' THEN
      INSERT INTO public.payments (
        registration_id, reconciled_from_payment_id, provider, mode, status, amount_cents, currency, idempotency_key,
        provider_checkout_session_id, provider_payment_intent_id, created_at_utc, succeeded_at_utc
      ) VALUES (
        v_reg.id, v_target_pay.id, 'stripe_test', 'test', 'SUCCEEDED', p_amount_cents, 'EUR',
        'reg:' || lower(v_reg.id::text) || ':late_settlement:' || p_provider_event_id,
        COALESCE(p_provider_checkout_session_id, v_target_pay.provider_checkout_session_id),
        p_provider_payment_intent_id, v_now_utc, v_now_utc
      ) RETURNING * INTO v_new_payment;

      UPDATE public.event_modalities AS em
         SET reserved_count = em.reserved_count + 1, updated_at_utc = v_now_utc
       WHERE em.id = v_mod.id AND em.reserved_count < em.capacity_limit;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'OAK_CAPACITY_EXHAUSTED: No capacity remaining for late settlement.' USING ERRCODE = '23514';
      END IF;

      UPDATE public.registrations AS r
         SET status = 'CONFIRMED', confirmed_at_utc = v_now_utc, reserved_until_utc = NULL, draft_expires_at_utc = NULL, updated_at_utc = v_now_utc
       WHERE r.id = v_reg.id AND r.status = 'DRAFT';
      IF NOT FOUND THEN
        RAISE EXCEPTION 'OAK_CONCURRENT_MODIFICATION: Draft registration changed concurrently.' USING ERRCODE = '40001';
      END IF;

      INSERT INTO public.communication_logs (
        idempotency_key, registration_id, event_id, recipient_user_id, communication_type, provider, provider_message_id, status, template_version, created_at_utc, sent_at_utc
      ) VALUES (
        'confirm:' || lower(v_reg.id::text), v_reg.id, v_reg.event_id, v_reg.user_id, 'REGISTRATION_CONFIRMATION', 'resend_sandbox', NULL, 'PENDING', 'confirm-es-v1.0.0', v_now_utc, NULL
      ) ON CONFLICT ON CONSTRAINT communication_logs_idempotency_key_key DO NOTHING;
      GET DIAGNOSTICS v_outbox_rows = ROW_COUNT;

      INSERT INTO public.audit_logs (
        created_at_utc, correlation_id, actor_id, actor_role, organization_id, action, resource_type, resource_id, reason, metadata_safe
      ) VALUES
        (v_now_utc, p_correlation_id, NULL, 'SYSTEM_WEBHOOK', v_event.organization_id, 'PAYMENT_LATE_SETTLEMENT_RECONCILED', 'Payment', v_new_payment.id, NULL,
         jsonb_build_object('flow', 'late_settlement_branch_a', 'providerEventId', p_provider_event_id, 'registrationId', v_reg.id, 'reconciledFromPaymentId', v_target_pay.id, 'amountCents', p_amount_cents, 'currency', 'EUR', 'provider', 'stripe_test', 'mode', 'test')),
        (v_now_utc, p_correlation_id, NULL, 'SYSTEM_WEBHOOK', v_event.organization_id, 'REGISTRATION_CONFIRMED', 'Registration', v_reg.id, NULL,
         jsonb_build_object('flow', 'late_settlement_branch_a', 'providerEventId', p_provider_event_id, 'paymentId', v_new_payment.id, 'reconciledFromPaymentId', v_target_pay.id, 'previousStatus', 'DRAFT', 'newStatus', 'CONFIRMED'));

      UPDATE public.payment_webhook_events AS pwe SET processing_status = 'PROCESSED', payment_id = v_new_payment.id, processed_at_utc = v_now_utc WHERE pwe.id = v_webhook_id;

      webhook_event_id := v_webhook_id; provider_event_id := p_provider_event_id; processing_status := 'PROCESSED'; ack_status := 'PROCESSED'; idempotent_replay := FALSE;
      payment_id := v_new_payment.id; registration_id := v_reg.id; reconciled_from_payment_id := v_target_pay.id; conflict_reason := NULL; compensation_status := NULL;
      provider_payment_intent_id := p_provider_payment_intent_id; amount_cents := p_amount_cents; currency := 'EUR';
      alert_id := NULL; alert_summary_code := NULL; http_status := 200;
      should_trigger_refund := FALSE; should_retry_refund := FALSE; refund_idempotency_key := NULL; outbox_created := (v_outbox_rows > 0);
      RETURN NEXT; RETURN;
    END IF;

    -- Rama B: LATE_SETTLEMENT_CONFLICT.
    IF p_provider_payment_intent_id IS NULL OR char_length(btrim(p_provider_payment_intent_id)) < 6 OR char_length(btrim(p_provider_payment_intent_id)) > 128 THEN
      UPDATE public.payment_webhook_events AS pwe SET processing_status = 'FAILED', payment_id = v_target_pay.id, processed_at_utc = v_now_utc WHERE pwe.id = v_webhook_id;
      webhook_event_id := v_webhook_id; provider_event_id := p_provider_event_id; processing_status := 'FAILED'; ack_status := 'FAILED'; idempotent_replay := FALSE;
      payment_id := v_target_pay.id; registration_id := v_reg.id; reconciled_from_payment_id := v_target_pay.id; conflict_reason := v_conflict_reason; compensation_status := NULL;
      provider_payment_intent_id := NULL; amount_cents := p_amount_cents; currency := 'EUR';
      alert_id := 'AL-01'; alert_summary_code := 'WEBHOOK_MISSING_PAYMENT_INTENT'; http_status := 422;
      should_trigger_refund := FALSE; should_retry_refund := FALSE; refund_idempotency_key := NULL; outbox_created := FALSE;
      RETURN NEXT; RETURN;
    END IF;

    v_refund_idem_key := 'refund:late_settlement:' || p_provider_event_id;
    v_comp_metadata := jsonb_build_object(
      'compensationStatus', 'REFUND_PENDING', 'conflictReason', COALESCE(v_conflict_reason, 'CAPACITY_EXHAUSTED'),
      'reconciledFromPaymentId', lower(v_target_pay.id::text), 'providerPaymentIntentId', btrim(p_provider_payment_intent_id),
      'providerRefundId', NULL, 'idempotencyKey', v_refund_idem_key, 'registrationId', lower(v_reg.id::text),
      'providerEventId', p_provider_event_id, 'amountCents', p_amount_cents, 'currency', 'EUR',
      'alertId', 'AL-04', 'refundAttemptCount', 0, 'lastErrorCode', NULL, 'updatedAtUtc', v_now_iso
    );

    UPDATE public.payment_webhook_events AS pwe
       SET processing_status = 'LATE_SETTLEMENT_CONFLICT', payment_id = v_target_pay.id, compensation_metadata = v_comp_metadata, processed_at_utc = v_now_utc
     WHERE pwe.id = v_webhook_id;

    webhook_event_id := v_webhook_id; provider_event_id := p_provider_event_id; processing_status := 'LATE_SETTLEMENT_CONFLICT'; ack_status := 'LATE_SETTLEMENT_CONFLICT'; idempotent_replay := FALSE;
    payment_id := v_target_pay.id; registration_id := v_reg.id; reconciled_from_payment_id := v_target_pay.id; conflict_reason := COALESCE(v_conflict_reason, 'CAPACITY_EXHAUSTED'); compensation_status := 'REFUND_PENDING';
    provider_payment_intent_id := btrim(p_provider_payment_intent_id); amount_cents := p_amount_cents; currency := 'EUR';
    alert_id := 'AL-04'; alert_summary_code := 'LATE_SETTLEMENT_CONFLICT'; http_status := 200;
    should_trigger_refund := TRUE; should_retry_refund := FALSE; refund_idempotency_key := v_refund_idem_key; outbox_created := FALSE;
    RETURN NEXT; RETURN;
  END IF;
  -- =========================================================================
  -- Branch 2: checkout.session.expired / payment_intent.payment_failed
  -- =========================================================================
  IF p_event_type IN ('checkout.session.expired', 'payment_intent.payment_failed') THEN
    IF NOT v_target_pay_found THEN
      UPDATE public.payment_webhook_events AS pwe SET processing_status = 'FAILED', processed_at_utc = v_now_utc WHERE pwe.id = v_webhook_id;
      webhook_event_id := v_webhook_id; provider_event_id := p_provider_event_id; processing_status := 'FAILED'; ack_status := 'FAILED'; idempotent_replay := FALSE;
      payment_id := NULL; registration_id := v_reg.id; reconciled_from_payment_id := NULL; conflict_reason := NULL; compensation_status := NULL;
      provider_payment_intent_id := p_provider_payment_intent_id; amount_cents := p_amount_cents; currency := p_currency;
      alert_id := 'AL-01'; alert_summary_code := 'WEBHOOK_PAYMENT_NOT_FOUND'; http_status := 422;
      should_trigger_refund := FALSE; should_retry_refund := FALSE; refund_idempotency_key := NULL; outbox_created := FALSE;
      RETURN NEXT; RETURN;
    END IF;

    IF v_target_pay.status IN ('SUCCEEDED', 'REFUNDED', 'FAILED') THEN
      UPDATE public.payment_webhook_events AS pwe SET processing_status = 'IGNORED_OUT_OF_ORDER', payment_id = v_target_pay.id, processed_at_utc = v_now_utc WHERE pwe.id = v_webhook_id;
      webhook_event_id := v_webhook_id; provider_event_id := p_provider_event_id; processing_status := 'IGNORED_OUT_OF_ORDER'; ack_status := 'IGNORED_OUT_OF_ORDER'; idempotent_replay := FALSE;
      payment_id := v_target_pay.id; registration_id := v_reg.id; reconciled_from_payment_id := NULL; conflict_reason := NULL; compensation_status := NULL;
      provider_payment_intent_id := p_provider_payment_intent_id; amount_cents := p_amount_cents; currency := p_currency;
      alert_id := NULL; alert_summary_code := NULL; http_status := 200;
      should_trigger_refund := FALSE; should_retry_refund := FALSE; refund_idempotency_key := NULL; outbox_created := FALSE;
      RETURN NEXT; RETURN;
    END IF;

    UPDATE public.payments AS p
       SET status = 'FAILED',
           provider_checkout_session_id = COALESCE(p.provider_checkout_session_id, p_provider_checkout_session_id),
           provider_payment_intent_id = COALESCE(p.provider_payment_intent_id, p_provider_payment_intent_id)
     WHERE p.id = v_target_pay.id AND p.status IN ('CREATED', 'REQUIRES_ACTION');

    IF NOT FOUND THEN
      RAISE EXCEPTION 'OAK_CONCURRENT_MODIFICATION: Payment changed concurrently.' USING ERRCODE = '40001';
    END IF;

    INSERT INTO public.audit_logs (
      created_at_utc, correlation_id, actor_id, actor_role, organization_id, action, resource_type, resource_id, reason, metadata_safe
    ) VALUES (
      v_now_utc, p_correlation_id, NULL, 'SYSTEM_WEBHOOK', v_event.organization_id, 'PAYMENT_FAILED', 'Payment', v_target_pay.id, NULL,
      jsonb_build_object('flow', 'stripe_webhook_failed_or_expired', 'eventType', p_event_type, 'providerEventId', p_provider_event_id, 'registrationId', v_reg.id, 'previousPaymentStatus', v_target_pay.status, 'newPaymentStatus', 'FAILED', 'failureReasonCode', p_failure_reason_code)
    );

    SELECT EXISTS (
      SELECT 1 FROM public.payments AS p_other
       WHERE p_other.registration_id = v_reg.id AND p_other.id <> v_target_pay.id AND p_other.status IN ('CREATED', 'REQUIRES_ACTION', 'SUCCEEDED', 'REFUNDED')
    ) INTO v_has_other_active_payment;

    SELECT EXISTS (
      SELECT 1 FROM public.registrations AS r_other
       WHERE r_other.user_id = v_reg.user_id AND r_other.event_modality_id = v_reg.event_modality_id AND r_other.status = 'DRAFT' AND r_other.id <> v_reg.id
    ) INTO v_has_other_draft_reg;

    IF v_reg.status = 'PENDING_PAYMENT' AND NOT v_has_other_active_payment AND NOT v_has_other_draft_reg AND v_mod_found THEN
      IF v_mod.reserved_count > 0 THEN
        UPDATE public.event_modalities AS em SET reserved_count = em.reserved_count - 1, updated_at_utc = v_now_utc WHERE em.id = v_mod.id AND em.reserved_count > 0;
        UPDATE public.registrations AS r SET status = 'DRAFT', reserved_until_utc = NULL, draft_expires_at_utc = v_now_utc + v_draft_ttl, updated_at_utc = v_now_utc WHERE r.id = v_reg.id AND r.status = 'PENDING_PAYMENT';
        v_released_slot := TRUE;
        INSERT INTO public.audit_logs (
          created_at_utc, correlation_id, actor_id, actor_role, organization_id, action, resource_type, resource_id, reason, metadata_safe
        ) VALUES (
          v_now_utc, p_correlation_id, NULL, 'SYSTEM_WEBHOOK', v_event.organization_id, 'REGISTRATION_RESERVATION_RELEASED', 'Registration', v_reg.id, NULL,
          jsonb_build_object('flow', 'stripe_webhook_failed_or_expired', 'eventType', p_event_type, 'providerEventId', p_provider_event_id, 'paymentId', v_target_pay.id, 'previousStatus', 'PENDING_PAYMENT', 'newStatus', 'DRAFT', 'releasedSlot', TRUE)
        );
      END IF;
    END IF;

    UPDATE public.payment_webhook_events AS pwe SET processing_status = 'PROCESSED', payment_id = v_target_pay.id, processed_at_utc = v_now_utc WHERE pwe.id = v_webhook_id;

    webhook_event_id := v_webhook_id; provider_event_id := p_provider_event_id; processing_status := 'PROCESSED'; ack_status := 'PROCESSED'; idempotent_replay := FALSE;
    payment_id := v_target_pay.id; registration_id := v_reg.id; reconciled_from_payment_id := NULL; conflict_reason := NULL; compensation_status := NULL;
    provider_payment_intent_id := p_provider_payment_intent_id; amount_cents := p_amount_cents; currency := p_currency;
    alert_id := NULL; alert_summary_code := NULL; http_status := 200;
    should_trigger_refund := FALSE; should_retry_refund := FALSE; refund_idempotency_key := NULL; outbox_created := FALSE;
    RETURN NEXT; RETURN;
  END IF;

  -- =========================================================================
  -- Branch 3: charge.refunded (Rama B compensation closure OR normal full refund)
  -- =========================================================================
  IF v_comp_active_found THEN
    v_expected_comp_amount := (v_comp_webhook.compensation_metadata ->> 'amountCents')::integer;
    v_comp_reconciled_pay_id := (v_comp_webhook.compensation_metadata ->> 'reconciledFromPaymentId')::uuid;

    IF p_currency IS DISTINCT FROM 'EUR' OR p_amount_refunded_cents IS NULL OR p_amount_refunded_cents > v_expected_comp_amount THEN
      UPDATE public.payment_webhook_events AS pwe SET processing_status = 'FAILED', payment_id = v_comp_reconciled_pay_id, processed_at_utc = v_now_utc WHERE pwe.id = v_webhook_id;
      webhook_event_id := v_webhook_id; provider_event_id := p_provider_event_id; processing_status := 'FAILED'; ack_status := 'FAILED'; idempotent_replay := FALSE;
      payment_id := v_comp_reconciled_pay_id; registration_id := v_reg.id; reconciled_from_payment_id := v_comp_reconciled_pay_id;
      conflict_reason := v_comp_webhook.compensation_metadata ->> 'conflictReason'; compensation_status := v_comp_webhook.compensation_metadata ->> 'compensationStatus';
      provider_payment_intent_id := p_provider_payment_intent_id; amount_cents := p_amount_refunded_cents; currency := p_currency;
      alert_id := 'AL-01'; alert_summary_code := 'WEBHOOK_AMOUNT_OR_CURRENCY_MISMATCH'; http_status := 422;
      should_trigger_refund := FALSE; should_retry_refund := FALSE; refund_idempotency_key := NULL; outbox_created := FALSE;
      RETURN NEXT; RETURN;
    END IF;

    IF p_amount_refunded_cents < v_expected_comp_amount THEN
      UPDATE public.payment_webhook_events AS pwe SET processing_status = 'IGNORED_OUT_OF_ORDER', payment_id = v_comp_reconciled_pay_id, processed_at_utc = v_now_utc WHERE pwe.id = v_webhook_id;
      webhook_event_id := v_webhook_id; provider_event_id := p_provider_event_id; processing_status := 'IGNORED_OUT_OF_ORDER'; ack_status := 'IGNORED_OUT_OF_ORDER'; idempotent_replay := FALSE;
      payment_id := v_comp_reconciled_pay_id; registration_id := v_reg.id; reconciled_from_payment_id := v_comp_reconciled_pay_id;
      conflict_reason := v_comp_webhook.compensation_metadata ->> 'conflictReason'; compensation_status := v_comp_webhook.compensation_metadata ->> 'compensationStatus';
      provider_payment_intent_id := p_provider_payment_intent_id; amount_cents := p_amount_refunded_cents; currency := 'EUR';
      alert_id := NULL; alert_summary_code := NULL; http_status := 200;
      should_trigger_refund := FALSE; should_retry_refund := FALSE; refund_idempotency_key := NULL; outbox_created := FALSE;
      RETURN NEXT; RETURN;
    END IF;

    v_updated_comp_metadata := jsonb_set(jsonb_set(v_comp_webhook.compensation_metadata, '{compensationStatus}', '"REFUNDED"'::jsonb, true), '{updatedAtUtc}', to_jsonb(v_now_iso), true);
    UPDATE public.payment_webhook_events AS pwe SET processing_status = 'PROCESSED', compensation_metadata = v_updated_comp_metadata, processed_at_utc = v_now_utc WHERE pwe.id = v_comp_webhook.id;
    UPDATE public.payment_webhook_events AS pwe SET processing_status = 'PROCESSED', payment_id = v_comp_reconciled_pay_id, processed_at_utc = v_now_utc WHERE pwe.id = v_webhook_id;

    INSERT INTO public.audit_logs (
      created_at_utc, correlation_id, actor_id, actor_role, organization_id, action, resource_type, resource_id, reason, metadata_safe
    ) VALUES (
      v_now_utc, p_correlation_id, NULL, 'SYSTEM_WEBHOOK', v_event.organization_id, 'PAYMENT_REFUNDED', 'Payment', v_comp_reconciled_pay_id, NULL,
      jsonb_build_object('flow', 'late_settlement_conflict_refunded', 'providerEventId', p_provider_event_id, 'reconcilesWebhookEventId', v_comp_webhook.id, 'registrationId', v_reg.id, 'amountCents', p_amount_refunded_cents, 'currency', 'EUR', 'releasedSlot', FALSE)
    );

    webhook_event_id := v_webhook_id; provider_event_id := p_provider_event_id; processing_status := 'PROCESSED'; ack_status := 'PROCESSED'; idempotent_replay := FALSE;
    payment_id := v_comp_reconciled_pay_id; registration_id := v_reg.id; reconciled_from_payment_id := v_comp_reconciled_pay_id;
    conflict_reason := v_comp_webhook.compensation_metadata ->> 'conflictReason'; compensation_status := 'REFUNDED';
    provider_payment_intent_id := p_provider_payment_intent_id; amount_cents := p_amount_refunded_cents; currency := 'EUR';
    alert_id := NULL; alert_summary_code := NULL; http_status := 200;
    should_trigger_refund := FALSE; should_retry_refund := FALSE; refund_idempotency_key := NULL; outbox_created := FALSE;
    RETURN NEXT; RETURN;
  END IF;

  IF v_comp_refunded_found THEN
    IF NOT v_target_pay_found THEN
      UPDATE public.payment_webhook_events AS pwe SET processing_status = 'IGNORED_OUT_OF_ORDER', payment_id = NULL, processed_at_utc = v_now_utc WHERE pwe.id = v_webhook_id;
      webhook_event_id := v_webhook_id; provider_event_id := p_provider_event_id; processing_status := 'IGNORED_OUT_OF_ORDER'; ack_status := 'IGNORED_OUT_OF_ORDER'; idempotent_replay := FALSE;
      payment_id := NULL; registration_id := v_reg.id; reconciled_from_payment_id := NULL;
      conflict_reason := NULL; compensation_status := 'REFUNDED'; provider_payment_intent_id := p_provider_payment_intent_id; amount_cents := p_amount_refunded_cents; currency := p_currency;
      alert_id := NULL; alert_summary_code := NULL; http_status := 200;
      should_trigger_refund := FALSE; should_retry_refund := FALSE; refund_idempotency_key := NULL; outbox_created := FALSE;
      RETURN NEXT; RETURN;
    ELSIF v_target_pay.status = 'FAILED' THEN
      UPDATE public.payment_webhook_events AS pwe SET processing_status = 'IGNORED_OUT_OF_ORDER', payment_id = v_target_pay.id, processed_at_utc = v_now_utc WHERE pwe.id = v_webhook_id;
      webhook_event_id := v_webhook_id; provider_event_id := p_provider_event_id; processing_status := 'IGNORED_OUT_OF_ORDER'; ack_status := 'IGNORED_OUT_OF_ORDER'; idempotent_replay := FALSE;
      payment_id := v_target_pay.id; registration_id := v_reg.id; reconciled_from_payment_id := NULL;
      conflict_reason := NULL; compensation_status := 'REFUNDED'; provider_payment_intent_id := p_provider_payment_intent_id; amount_cents := p_amount_refunded_cents; currency := p_currency;
      alert_id := NULL; alert_summary_code := NULL; http_status := 200;
      should_trigger_refund := FALSE; should_retry_refund := FALSE; refund_idempotency_key := NULL; outbox_created := FALSE;
      RETURN NEXT; RETURN;
    END IF;
  END IF;

  IF NOT v_target_pay_found THEN
    UPDATE public.payment_webhook_events AS pwe SET processing_status = 'FAILED', processed_at_utc = v_now_utc WHERE pwe.id = v_webhook_id;
    webhook_event_id := v_webhook_id; provider_event_id := p_provider_event_id; processing_status := 'FAILED'; ack_status := 'FAILED'; idempotent_replay := FALSE;
    payment_id := NULL; registration_id := v_reg.id; reconciled_from_payment_id := NULL; conflict_reason := NULL; compensation_status := NULL;
    provider_payment_intent_id := p_provider_payment_intent_id; amount_cents := p_amount_refunded_cents; currency := p_currency;
    alert_id := 'AL-01'; alert_summary_code := 'WEBHOOK_PAYMENT_NOT_FOUND'; http_status := 422;
    should_trigger_refund := FALSE; should_retry_refund := FALSE; refund_idempotency_key := NULL; outbox_created := FALSE;
    RETURN NEXT; RETURN;
  END IF;

  IF v_target_pay.status IN ('CREATED', 'REQUIRES_ACTION', 'FAILED', 'REFUNDED') THEN
    UPDATE public.payment_webhook_events AS pwe SET processing_status = 'IGNORED_OUT_OF_ORDER', payment_id = v_target_pay.id, processed_at_utc = v_now_utc WHERE pwe.id = v_webhook_id;
    webhook_event_id := v_webhook_id; provider_event_id := p_provider_event_id; processing_status := 'IGNORED_OUT_OF_ORDER'; ack_status := 'IGNORED_OUT_OF_ORDER'; idempotent_replay := FALSE;
    payment_id := v_target_pay.id; registration_id := v_reg.id; reconciled_from_payment_id := NULL; conflict_reason := NULL; compensation_status := NULL;
    provider_payment_intent_id := p_provider_payment_intent_id; amount_cents := p_amount_refunded_cents; currency := p_currency;
    alert_id := NULL; alert_summary_code := NULL; http_status := 200;
    should_trigger_refund := FALSE; should_retry_refund := FALSE; refund_idempotency_key := NULL; outbox_created := FALSE;
    RETURN NEXT; RETURN;
  END IF;

  IF p_currency IS DISTINCT FROM 'EUR' OR p_amount_refunded_cents IS NULL OR p_amount_refunded_cents > v_target_pay.amount_cents THEN
    UPDATE public.payment_webhook_events AS pwe SET processing_status = 'FAILED', payment_id = v_target_pay.id, processed_at_utc = v_now_utc WHERE pwe.id = v_webhook_id;
    webhook_event_id := v_webhook_id; provider_event_id := p_provider_event_id; processing_status := 'FAILED'; ack_status := 'FAILED'; idempotent_replay := FALSE;
    payment_id := v_target_pay.id; registration_id := v_reg.id; reconciled_from_payment_id := NULL; conflict_reason := NULL; compensation_status := NULL;
    provider_payment_intent_id := p_provider_payment_intent_id; amount_cents := p_amount_refunded_cents; currency := p_currency;
    alert_id := 'AL-01'; alert_summary_code := 'WEBHOOK_AMOUNT_OR_CURRENCY_MISMATCH'; http_status := 422;
    should_trigger_refund := FALSE; should_retry_refund := FALSE; refund_idempotency_key := NULL; outbox_created := FALSE;
    RETURN NEXT; RETURN;
  END IF;

  IF p_amount_refunded_cents < v_target_pay.amount_cents THEN
    UPDATE public.payment_webhook_events AS pwe SET processing_status = 'IGNORED_OUT_OF_ORDER', payment_id = v_target_pay.id, processed_at_utc = v_now_utc WHERE pwe.id = v_webhook_id;
    webhook_event_id := v_webhook_id; provider_event_id := p_provider_event_id; processing_status := 'IGNORED_OUT_OF_ORDER'; ack_status := 'IGNORED_OUT_OF_ORDER'; idempotent_replay := FALSE;
    payment_id := v_target_pay.id; registration_id := v_reg.id; reconciled_from_payment_id := NULL; conflict_reason := NULL; compensation_status := NULL;
    provider_payment_intent_id := p_provider_payment_intent_id; amount_cents := p_amount_refunded_cents; currency := 'EUR';
    alert_id := NULL; alert_summary_code := NULL; http_status := 200;
    should_trigger_refund := FALSE; should_retry_refund := FALSE; refund_idempotency_key := NULL; outbox_created := FALSE;
    RETURN NEXT; RETURN;
  END IF;

  UPDATE public.payments AS p SET status = 'REFUNDED', refunded_at_utc = v_now_utc WHERE p.id = v_target_pay.id AND p.status = 'SUCCEEDED';

  IF v_reg.status = 'CONFIRMED' THEN
    IF v_event.event_status IN ('PUBLISHED', 'CLOSED') AND v_mod_found THEN
      IF v_mod.reserved_count > 0 THEN
        UPDATE public.event_modalities AS em SET reserved_count = em.reserved_count - 1, updated_at_utc = v_now_utc WHERE em.id = v_mod.id AND em.reserved_count > 0;
        v_released_slot := TRUE;
      END IF;
    END IF;
    UPDATE public.registrations AS r SET status = 'REFUNDED', reserved_until_utc = NULL, updated_at_utc = v_now_utc WHERE r.id = v_reg.id AND r.status = 'CONFIRMED';
    INSERT INTO public.audit_logs (
      created_at_utc, correlation_id, actor_id, actor_role, organization_id, action, resource_type, resource_id, reason, metadata_safe
    ) VALUES (
      v_now_utc, p_correlation_id, NULL, 'SYSTEM_WEBHOOK', v_event.organization_id, 'REGISTRATION_REFUNDED', 'Registration', v_reg.id, NULL,
      jsonb_build_object('flow', 'stripe_webhook_normal_refund', 'providerEventId', p_provider_event_id, 'paymentId', v_target_pay.id, 'previousStatus', 'CONFIRMED', 'newStatus', 'REFUNDED', 'releasedSlot', v_released_slot, 'eventStatus', v_event.event_status)
    );
  END IF;

  INSERT INTO public.audit_logs (
    created_at_utc, correlation_id, actor_id, actor_role, organization_id, action, resource_type, resource_id, reason, metadata_safe
  ) VALUES (
    v_now_utc, p_correlation_id, NULL, 'SYSTEM_WEBHOOK', v_event.organization_id, 'PAYMENT_REFUNDED', 'Payment', v_target_pay.id, NULL,
    jsonb_build_object('flow', 'stripe_webhook_normal_refund', 'providerEventId', p_provider_event_id, 'registrationId', v_reg.id, 'amountCents', p_amount_refunded_cents, 'currency', 'EUR', 'releasedSlot', v_released_slot)
  );

  UPDATE public.payment_webhook_events AS pwe SET processing_status = 'PROCESSED', payment_id = v_target_pay.id, processed_at_utc = v_now_utc WHERE pwe.id = v_webhook_id;

  webhook_event_id := v_webhook_id; provider_event_id := p_provider_event_id; processing_status := 'PROCESSED'; ack_status := 'PROCESSED'; idempotent_replay := FALSE;
  payment_id := v_target_pay.id; registration_id := v_reg.id; reconciled_from_payment_id := NULL; conflict_reason := NULL; compensation_status := NULL;
  provider_payment_intent_id := p_provider_payment_intent_id; amount_cents := p_amount_refunded_cents; currency := 'EUR';
  alert_id := NULL; alert_summary_code := NULL; http_status := 200;
  should_trigger_refund := FALSE; should_retry_refund := FALSE; refund_idempotency_key := NULL; outbox_created := FALSE;
  RETURN NEXT;
END;
$$;

-- =============================================================================
-- 3. Post-COMMIT CAS RPC: Mark Late Settlement Refund Initiated
-- =============================================================================

CREATE OR REPLACE FUNCTION public.oak_mark_late_settlement_refund_initiated(
  p_webhook_event_id UUID,
  p_provider_refund_id TEXT,
  p_correlation_id UUID
)
RETURNS TABLE (
  webhook_event_id UUID,
  processing_status TEXT,
  compensation_status TEXT,
  provider_refund_id TEXT,
  refund_attempt_count INTEGER,
  transitioned BOOLEAN
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
SET lock_timeout = '5s'
SET statement_timeout = '30s'
AS $$
DECLARE
  v_now_utc TIMESTAMPTZ := timezone('utc', now());
  v_now_iso TEXT := to_char(timezone('utc', now()), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
  v_row RECORD;
  v_next_attempt_count INTEGER;
  v_updated_meta JSONB;
  v_org_id UUID := NULL;
  v_reg_id UUID := NULL;
BEGIN
  IF NOT public.oak_is_privileged_system_scope(ARRAY['SYSTEM_WEBHOOK']::text[]) THEN
    RAISE EXCEPTION 'OAK_FORBIDDEN: SYSTEM_WEBHOOK scope is required.' USING ERRCODE = '42501';
  END IF;

  IF p_webhook_event_id IS NULL OR p_correlation_id IS NULL OR p_provider_refund_id IS NULL
    OR char_length(btrim(p_provider_refund_id)) < 1 OR char_length(btrim(p_provider_refund_id)) > 128
    OR btrim(p_provider_refund_id) ~ '[\s<>]'
  THEN
    RAISE EXCEPTION 'OAK_INVALID_ARGUMENT: Valid webhook_event_id, provider_refund_id and correlation_id are required.' USING ERRCODE = '22023';
  END IF;

  SELECT pwe.* INTO v_row FROM public.payment_webhook_events AS pwe WHERE pwe.id = p_webhook_event_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'OAK_WEBHOOK_EVENT_NOT_FOUND: Webhook event does not exist.' USING ERRCODE = 'P0002';
  END IF;

  IF v_row.compensation_metadata IS NULL OR v_row.processing_status <> 'LATE_SETTLEMENT_CONFLICT'
    OR (v_row.compensation_metadata ->> 'compensationStatus') <> 'REFUND_PENDING'
  THEN
    webhook_event_id := v_row.id; processing_status := v_row.processing_status;
    compensation_status := CASE WHEN v_row.compensation_metadata IS NOT NULL THEN v_row.compensation_metadata ->> 'compensationStatus' ELSE NULL END;
    provider_refund_id := CASE WHEN v_row.compensation_metadata IS NOT NULL THEN v_row.compensation_metadata ->> 'providerRefundId' ELSE NULL END;
    refund_attempt_count := CASE WHEN v_row.compensation_metadata IS NOT NULL THEN (v_row.compensation_metadata ->> 'refundAttemptCount')::integer ELSE 0 END;
    transitioned := FALSE; RETURN NEXT; RETURN;
  END IF;

  v_next_attempt_count := (v_row.compensation_metadata ->> 'refundAttemptCount')::integer + 1;
  v_updated_meta := v_row.compensation_metadata || jsonb_build_object(
    'compensationStatus', 'REFUND_INITIATED', 'providerRefundId', btrim(p_provider_refund_id),
    'refundAttemptCount', v_next_attempt_count, 'lastErrorCode', NULL, 'updatedAtUtc', v_now_iso
  );

  UPDATE public.payment_webhook_events AS pwe
     SET processing_status = 'LATE_SETTLEMENT_REFUND_INITIATED', compensation_metadata = v_updated_meta, processed_at_utc = v_now_utc
   WHERE pwe.id = v_row.id;

  v_reg_id := (v_row.compensation_metadata ->> 'registrationId')::uuid;
  SELECT e.organization_id INTO v_org_id FROM public.registrations AS r JOIN public.events AS e ON e.id = r.event_id WHERE r.id = v_reg_id;

  INSERT INTO public.audit_logs (
    created_at_utc, correlation_id, actor_id, actor_role, organization_id, action, resource_type, resource_id, reason, metadata_safe
  ) VALUES (
    v_now_utc, p_correlation_id, NULL, 'SYSTEM_WEBHOOK', v_org_id, 'PAYMENT_LATE_SETTLEMENT_CONFLICT_REFUND_INITIATED', 'Payment',
    (v_row.compensation_metadata ->> 'reconciledFromPaymentId')::uuid, NULL,
    jsonb_build_object(
      'flow', 'late_settlement_refund_initiated', 'webhookEventId', v_row.id, 'providerEventId', v_row.provider_event_id,
      'registrationId', v_reg_id, 'providerRefundId', btrim(p_provider_refund_id), 'idempotencyKey', v_row.compensation_metadata ->> 'idempotencyKey',
      'conflictReason', v_row.compensation_metadata ->> 'conflictReason', 'amountCents', (v_row.compensation_metadata ->> 'amountCents')::integer,
      'currency', 'EUR', 'refundAttemptCount', v_next_attempt_count
    )
  );

  webhook_event_id := v_row.id; processing_status := 'LATE_SETTLEMENT_REFUND_INITIATED'; compensation_status := 'REFUND_INITIATED';
  provider_refund_id := btrim(p_provider_refund_id); refund_attempt_count := v_next_attempt_count; transitioned := TRUE;
  RETURN NEXT;
END;
$$;

-- =============================================================================
-- 4. Post-COMMIT CAS RPC: Record Late Settlement Compensation Failure
-- =============================================================================

CREATE OR REPLACE FUNCTION public.oak_record_webhook_compensation_failure(
  p_webhook_event_id UUID,
  p_error_code TEXT,
  p_permanent BOOLEAN,
  p_correlation_id UUID
)
RETURNS TABLE (
  webhook_event_id UUID,
  processing_status TEXT,
  compensation_status TEXT,
  refund_attempt_count INTEGER,
  last_error_code TEXT,
  updated BOOLEAN
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
SET lock_timeout = '5s'
SET statement_timeout = '30s'
AS $$
DECLARE
  v_now_iso TEXT := to_char(timezone('utc', now()), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
  v_row RECORD;
  v_safe_error_code TEXT;
  v_next_attempt_count INTEGER;
  v_next_comp_status TEXT;
  v_updated_meta JSONB;
BEGIN
  IF NOT public.oak_is_privileged_system_scope(ARRAY['SYSTEM_WEBHOOK']::text[]) THEN
    RAISE EXCEPTION 'OAK_FORBIDDEN: SYSTEM_WEBHOOK scope is required.' USING ERRCODE = '42501';
  END IF;

  IF p_webhook_event_id IS NULL OR p_correlation_id IS NULL THEN
    RAISE EXCEPTION 'OAK_INVALID_ARGUMENT: webhook_event_id and correlation_id are required.' USING ERRCODE = '22023';
  END IF;

  v_safe_error_code := CASE
    WHEN p_error_code IS NOT NULL AND btrim(p_error_code) ~ '^[A-Za-z0-9_.-]{1,80}$' THEN btrim(p_error_code)
    ELSE 'REFUND_REQUEST_FAILED'
  END;

  SELECT pwe.* INTO v_row FROM public.payment_webhook_events AS pwe WHERE pwe.id = p_webhook_event_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'OAK_WEBHOOK_EVENT_NOT_FOUND: Webhook event does not exist.' USING ERRCODE = 'P0002';
  END IF;

  IF v_row.compensation_metadata IS NULL OR v_row.processing_status <> 'LATE_SETTLEMENT_CONFLICT'
    OR (v_row.compensation_metadata ->> 'compensationStatus') <> 'REFUND_PENDING'
  THEN
    webhook_event_id := v_row.id; processing_status := v_row.processing_status;
    compensation_status := CASE WHEN v_row.compensation_metadata IS NOT NULL THEN v_row.compensation_metadata ->> 'compensationStatus' ELSE NULL END;
    refund_attempt_count := CASE WHEN v_row.compensation_metadata IS NOT NULL THEN (v_row.compensation_metadata ->> 'refundAttemptCount')::integer ELSE 0 END;
    last_error_code := CASE WHEN v_row.compensation_metadata IS NOT NULL THEN v_row.compensation_metadata ->> 'lastErrorCode' ELSE NULL END;
    updated := FALSE; RETURN NEXT; RETURN;
  END IF;

  v_next_attempt_count := (v_row.compensation_metadata ->> 'refundAttemptCount')::integer + 1;
  v_next_comp_status := CASE WHEN COALESCE(p_permanent, FALSE) THEN 'MANUAL_INTERVENTION_REQUIRED' ELSE 'REFUND_PENDING' END;
  v_updated_meta := v_row.compensation_metadata || jsonb_build_object(
    'compensationStatus', v_next_comp_status, 'refundAttemptCount', v_next_attempt_count,
    'lastErrorCode', v_safe_error_code, 'updatedAtUtc', v_now_iso
  );

  UPDATE public.payment_webhook_events AS pwe SET compensation_metadata = v_updated_meta WHERE pwe.id = v_row.id;

  webhook_event_id := v_row.id; processing_status := 'LATE_SETTLEMENT_CONFLICT'; compensation_status := v_next_comp_status;
  refund_attempt_count := v_next_attempt_count; last_error_code := v_safe_error_code; updated := TRUE;
  RETURN NEXT;
END;
$$;

-- =============================================================================
-- 5. Strict Least-Privilege Execute Grants & Revocations (AMB-P406-02)
-- =============================================================================

REVOKE ALL ON FUNCTION public.oak_process_stripe_webhook_event(
  TEXT, TEXT, UUID, JSONB, UUID, TEXT, TEXT, TEXT, INTEGER, INTEGER, TEXT, TEXT, TEXT
) FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.oak_mark_late_settlement_refund_initiated(UUID, TEXT, UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.oak_record_webhook_compensation_failure(UUID, TEXT, BOOLEAN, UUID) FROM PUBLIC, anon, authenticated;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'oak_app_runtime') THEN
    REVOKE ALL ON FUNCTION public.oak_process_stripe_webhook_event(
      TEXT, TEXT, UUID, JSONB, UUID, TEXT, TEXT, TEXT, INTEGER, INTEGER, TEXT, TEXT, TEXT
    ) FROM oak_app_runtime;
    REVOKE ALL ON FUNCTION public.oak_mark_late_settlement_refund_initiated(UUID, TEXT, UUID) FROM oak_app_runtime;
    REVOKE ALL ON FUNCTION public.oak_record_webhook_compensation_failure(UUID, TEXT, BOOLEAN, UUID) FROM oak_app_runtime;
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    GRANT EXECUTE ON FUNCTION public.oak_process_stripe_webhook_event(
      TEXT, TEXT, UUID, JSONB, UUID, TEXT, TEXT, TEXT, INTEGER, INTEGER, TEXT, TEXT, TEXT
    ) TO service_role;
    GRANT EXECUTE ON FUNCTION public.oak_mark_late_settlement_refund_initiated(UUID, TEXT, UUID) TO service_role;
    GRANT EXECUTE ON FUNCTION public.oak_record_webhook_compensation_failure(UUID, TEXT, BOOLEAN, UUID) TO service_role;
  END IF;
END
$$;
