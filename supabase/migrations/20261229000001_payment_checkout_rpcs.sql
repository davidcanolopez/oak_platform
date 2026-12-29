-- OAK V1 Additive Forward-Only Migration: Stripe Test Checkout Payment RPCs & TX_COMP (P4-005)
-- Forward-only: DO NOT modify 20261217000001..20261228000002 or public.oak_guard_registrations_update().
--
-- Canonical anti-deadlock lock order (compatible with P4-003, P4-004, P5-003, P5-004):
--   unlocked peek -> events/organizations (FOR SHARE OF e, o)
--   -> event_modalities (FOR UPDATE ORDER BY id ASC)
--   -> price_tiers (FOR SHARE OF pt)
--   -> registrations (FOR UPDATE) + concurrent modification guard (40001)
--   -> payments (FOR UPDATE ORDER BY id ASC).
--
-- Authorization invariant (AMB-P405-02):
--   All 3 RPCs granted to authenticated NEVER authorize callers via
--   oak_is_privileged_system_scope(). They resolve oak_actor_user_id() BEFORE
--   touching request.jwt.claims, require active non-deleted platform_role = 'ATHLETE'
--   (ADMIN denied 42501), and enforce registrations.user_id = v_actor_id in peek and lock.

SET lock_timeout = '5s';
SET statement_timeout = '30s';

-- =============================================================================
-- 1. Create or Reuse Payment Attempt RPC (idempotent monotonic attempt keys)
-- =============================================================================

CREATE OR REPLACE FUNCTION public.oak_create_or_reuse_payment_attempt(
  p_registration_id UUID,
  p_known_price_tier_id UUID
)
RETURNS TABLE (
  payment_id UUID,
  registration_id UUID,
  user_id UUID,
  event_id UUID,
  event_modality_id UUID,
  price_tier_id UUID,
  status TEXT,
  mode TEXT,
  provider TEXT,
  amount_cents INTEGER,
  unit_amount_cents INTEGER,
  fee_cents INTEGER,
  currency TEXT,
  idempotency_key TEXT,
  provider_checkout_session_id TEXT,
  reserved_until_utc TIMESTAMPTZ,
  event_title TEXT,
  modality_name TEXT,
  reused_attempt BOOLEAN,
  created_attempt BOOLEAN
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_now_utc TIMESTAMPTZ := timezone('utc', now());
  v_actor_id UUID;
  v_platform_role TEXT;
  v_deleted_at_utc TIMESTAMPTZ;
  v_peek RECORD;
  v_event RECORD;
  v_event_found BOOLEAN := FALSE;
  v_locked_mod RECORD;
  v_mod_found BOOLEAN := FALSE;
  v_modality_name TEXT := '';
  v_reg RECORD;
  v_pay RECORD;
  v_settled_found BOOLEAN := FALSE;
  v_requires_action_found BOOLEAN := FALSE;
  v_created_found BOOLEAN := FALSE;
  v_created_id UUID;
  v_created_amount INTEGER;
  v_created_currency TEXT;
  v_created_provider TEXT;
  v_created_mode TEXT;
  v_created_idem_key TEXT;
  v_created_session_id TEXT;
  v_attempt_count BIGINT := 0;
  v_max_attempt_num BIGINT := 0;
  v_parsed_attempt_text TEXT;
  v_next_attempt BIGINT;
  v_new_idempotency_key TEXT;
  v_inserted RECORD;
BEGIN
  IF p_registration_id IS NULL OR p_known_price_tier_id IS NULL THEN
    RAISE EXCEPTION 'OAK_INVALID_ARGUMENT: registration_id and known_price_tier_id are required.'
      USING ERRCODE = '22023';
  END IF;

  -- Resolve caller identity BEFORE touching request.jwt.claims.
  v_actor_id := public.oak_actor_user_id();
  IF v_actor_id IS NULL THEN
    RAISE EXCEPTION 'OAK_UNAUTHORIZED: Authenticated actor is required.'
      USING ERRCODE = '42501';
  END IF;

  SELECT u.platform_role, u.deleted_at_utc
    INTO v_platform_role, v_deleted_at_utc
    FROM public.users AS u
   WHERE u.id = v_actor_id;

  IF NOT FOUND OR v_deleted_at_utc IS NOT NULL OR v_platform_role <> 'ATHLETE' THEN
    RAISE EXCEPTION 'OAK_FORBIDDEN: Actor is not authorized to initiate checkout.'
      USING ERRCODE = '42501';
  END IF;

  -- Unlocked peek for canonical lock acquisition.
  SELECT r.id,
         r.user_id,
         r.event_id,
         r.event_modality_id,
         r.price_tier_id,
         r.status
    INTO v_peek
    FROM public.registrations AS r
   WHERE r.id = p_registration_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'OAK_REGISTRATION_NOT_FOUND: Registration does not exist.'
      USING ERRCODE = 'P0002';
  END IF;

  IF v_peek.user_id <> v_actor_id THEN
    RAISE EXCEPTION 'OAK_FORBIDDEN: Registration does not belong to the authenticated actor.'
      USING ERRCODE = '42501';
  END IF;

  -- Canonical Lock 1: events & organizations (FOR SHARE OF e, o).
  SELECT e.status AS event_status,
         e.title AS event_title,
         e.registration_closes_at_utc,
         o.status AS org_status
    INTO v_event
    FROM public.events AS e
    JOIN public.organizations AS o
      ON o.id = e.organization_id
   WHERE e.id = v_peek.event_id
     FOR SHARE OF e, o;
  v_event_found := FOUND;

  IF NOT v_event_found THEN
    RAISE EXCEPTION 'OAK_EVENT_NOT_OPEN: Event is not open for registration.'
      USING ERRCODE = 'P0001';
  END IF;

  -- Canonical Lock 2: event_modalities (FOR UPDATE ORDER BY id ASC).
  FOR v_locked_mod IN
    SELECT em.id, em.name
      FROM public.event_modalities AS em
     WHERE em.event_id = v_peek.event_id
       AND em.id = v_peek.event_modality_id
     ORDER BY em.id ASC
       FOR UPDATE
  LOOP
    v_modality_name := v_locked_mod.name;
    v_mod_found := TRUE;
  END LOOP;

  -- Canonical Lock 3: price_tiers (FOR SHARE OF pt).
  PERFORM 1
     FROM public.price_tiers AS pt
    WHERE pt.id = v_peek.price_tier_id
      FOR SHARE OF pt;

  -- Canonical Lock 4: registrations (FOR UPDATE) + concurrent modification guard.
  SELECT r.*
    INTO v_reg
    FROM public.registrations AS r
   WHERE r.id = p_registration_id
     FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'OAK_REGISTRATION_NOT_FOUND: Registration does not exist.'
      USING ERRCODE = 'P0002';
  END IF;

  IF v_reg.user_id <> v_actor_id THEN
    RAISE EXCEPTION 'OAK_FORBIDDEN: Registration does not belong to the authenticated actor.'
      USING ERRCODE = '42501';
  END IF;

  IF v_reg.event_id <> v_peek.event_id
    OR v_reg.event_modality_id <> v_peek.event_modality_id
    OR v_reg.price_tier_id <> v_peek.price_tier_id
    OR v_reg.status <> v_peek.status
  THEN
    RAISE EXCEPTION 'OAK_CONCURRENT_MODIFICATION: Registration changed concurrently; retry request.'
      USING ERRCODE = '40001';
  END IF;

  -- Canonical Lock 5: payments (FOR UPDATE ORDER BY id ASC).
  FOR v_pay IN
    SELECT p.id,
           p.status,
           p.provider,
           p.mode,
           p.amount_cents,
           p.currency,
           p.idempotency_key,
           p.provider_checkout_session_id
      FROM public.payments AS p
     WHERE p.registration_id = v_reg.id
     ORDER BY p.id ASC
       FOR UPDATE
  LOOP
    v_attempt_count := v_attempt_count + 1;

    v_parsed_attempt_text := substring(
      v_pay.idempotency_key FROM '^reg:[0-9a-fA-F-]+:attempt:([0-9]{1,9})$'
    );
    IF v_parsed_attempt_text IS NOT NULL THEN
      v_max_attempt_num := GREATEST(v_max_attempt_num, v_parsed_attempt_text::bigint);
    END IF;

    IF v_pay.status IN ('SUCCEEDED', 'REFUNDED') THEN
      v_settled_found := TRUE;
    ELSIF v_pay.status = 'REQUIRES_ACTION' THEN
      v_requires_action_found := TRUE;
    ELSIF v_pay.status = 'CREATED' AND NOT v_created_found THEN
      v_created_found := TRUE;
      v_created_id := v_pay.id;
      v_created_amount := v_pay.amount_cents;
      v_created_currency := v_pay.currency;
      v_created_provider := v_pay.provider;
      v_created_mode := v_pay.mode;
      v_created_idem_key := v_pay.idempotency_key;
      v_created_session_id := v_pay.provider_checkout_session_id;
    END IF;
  END LOOP;

  IF v_settled_found THEN
    RAISE EXCEPTION 'OAK_PAYMENT_ALREADY_SETTLED: Registration already has a settled or refunded payment.'
      USING ERRCODE = '23514';
  END IF;

  IF v_reg.status <> 'PENDING_PAYMENT' THEN
    RAISE EXCEPTION 'OAK_TERMINAL_OR_INVALID_TRANSITION: Registration must be in PENDING_PAYMENT state to start checkout.'
      USING ERRCODE = '23514';
  END IF;

  IF v_reg.reserved_until_utc IS NULL OR v_reg.reserved_until_utc <= v_now_utc THEN
    RAISE EXCEPTION 'OAK_HOLD_EXPIRED: Pending registration hold has expired and must be released.'
      USING ERRCODE = 'P0001';
  END IF;

  IF v_reg.currency <> 'EUR'
    OR v_reg.total_cents <= 0
    OR v_reg.unit_amount_cents < 0
    OR v_reg.fee_cents < 0
    OR (v_reg.unit_amount_cents::bigint + v_reg.fee_cents::bigint) <> v_reg.total_cents::bigint
  THEN
    RAISE EXCEPTION 'OAK_FREE_MUST_CONFIRM_DIRECTLY: Free or inconsistent registration pricing cannot initiate paid checkout.'
      USING ERRCODE = '23514';
  END IF;

  IF NOT v_mod_found THEN
    RAISE EXCEPTION 'OAK_MODALITY_NOT_FOUND: Modality does not exist for this event.'
      USING ERRCODE = 'P0002';
  END IF;

  IF p_known_price_tier_id <> v_reg.price_tier_id THEN
    RAISE EXCEPTION 'OAK_PRICE_TIER_CHANGED: Registration price tier does not match the confirmed tier.'
      USING ERRCODE = 'P0001';
  END IF;

  IF v_requires_action_found THEN
    RAISE EXCEPTION 'OAK_PAYMENT_REQUIRES_ACTION: Registration already has a payment attempt awaiting action.'
      USING ERRCODE = '23505';
  END IF;

  -- Replay: reuse existing CREATED payment attempt for the matching price tier.
  IF v_created_found THEN
    IF v_created_amount <> v_reg.total_cents
      OR v_created_currency <> v_reg.currency
      OR v_created_provider <> 'stripe_test'
      OR v_created_mode <> 'test'
    THEN
      RAISE EXCEPTION 'OAK_TERMINAL_OR_INVALID_TRANSITION: Existing payment attempt does not match registration pricing invariants.'
        USING ERRCODE = '23514';
    END IF;

    payment_id := v_created_id;
    registration_id := v_reg.id;
    user_id := v_reg.user_id;
    event_id := v_reg.event_id;
    event_modality_id := v_reg.event_modality_id;
    price_tier_id := v_reg.price_tier_id;
    status := 'CREATED';
    mode := v_created_mode;
    provider := v_created_provider;
    amount_cents := v_created_amount;
    unit_amount_cents := v_reg.unit_amount_cents;
    fee_cents := v_reg.fee_cents;
    currency := v_created_currency;
    idempotency_key := v_created_idem_key;
    provider_checkout_session_id := v_created_session_id;
    reserved_until_utc := v_reg.reserved_until_utc;
    event_title := v_event.event_title;
    modality_name := v_modality_name;
    reused_attempt := TRUE;
    created_attempt := FALSE;
    RETURN NEXT;
    RETURN;
  END IF;

  -- New attempt guards (event must remain active/published and deadline open).
  IF v_event.org_status <> 'ACTIVE' OR v_event.event_status <> 'PUBLISHED' THEN
    RAISE EXCEPTION 'OAK_EVENT_NOT_OPEN: Event is not open for new payment attempts.'
      USING ERRCODE = 'P0001';
  END IF;

  IF v_event.registration_closes_at_utc <= v_now_utc THEN
    RAISE EXCEPTION 'OAK_REGISTRATION_DEADLINE_PASSED: Event registration deadline has passed.'
      USING ERRCODE = 'P0001';
  END IF;

  v_next_attempt := GREATEST(v_attempt_count, v_max_attempt_num) + 1;
  v_new_idempotency_key := 'reg:' || lower(v_reg.id::text) || ':attempt:' || v_next_attempt::text;

  INSERT INTO public.payments (
    registration_id,
    provider,
    mode,
    status,
    amount_cents,
    currency,
    idempotency_key,
    provider_checkout_session_id,
    provider_payment_intent_id,
    created_at_utc
  )
  VALUES (
    v_reg.id,
    'stripe_test',
    'test',
    'CREATED',
    v_reg.total_cents,
    'EUR',
    v_new_idempotency_key,
    NULL,
    NULL,
    v_now_utc
  )
  RETURNING *
    INTO v_inserted;

  payment_id := v_inserted.id;
  registration_id := v_inserted.registration_id;
  user_id := v_reg.user_id;
  event_id := v_reg.event_id;
  event_modality_id := v_reg.event_modality_id;
  price_tier_id := v_reg.price_tier_id;
  status := v_inserted.status;
  mode := v_inserted.mode;
  provider := v_inserted.provider;
  amount_cents := v_inserted.amount_cents;
  unit_amount_cents := v_reg.unit_amount_cents;
  fee_cents := v_reg.fee_cents;
  currency := v_inserted.currency;
  idempotency_key := v_inserted.idempotency_key;
  provider_checkout_session_id := v_inserted.provider_checkout_session_id;
  reserved_until_utc := v_reg.reserved_until_utc;
  event_title := v_event.event_title;
  modality_name := v_modality_name;
  reused_attempt := FALSE;
  created_attempt := TRUE;
  RETURN NEXT;
END;
$$;

-- =============================================================================
-- 2. Attach Stripe Test Checkout Session ID RPC (idempotent on exact match)
-- =============================================================================

CREATE OR REPLACE FUNCTION public.oak_attach_payment_checkout_session(
  p_registration_id UUID,
  p_payment_id UUID,
  p_provider_checkout_session_id TEXT
)
RETURNS TABLE (
  payment_id UUID,
  registration_id UUID,
  status TEXT,
  provider_checkout_session_id TEXT,
  attached BOOLEAN,
  already_attached BOOLEAN
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor_id UUID;
  v_platform_role TEXT;
  v_deleted_at_utc TIMESTAMPTZ;
  v_peek RECORD;
  v_reg RECORD;
  v_pay RECORD;
  v_target_found BOOLEAN := FALSE;
  v_target_status TEXT := NULL;
  v_target_session_id TEXT := NULL;
  v_updated RECORD;
BEGIN
  IF p_registration_id IS NULL
    OR p_payment_id IS NULL
    OR p_provider_checkout_session_id IS NULL
  THEN
    RAISE EXCEPTION 'OAK_INVALID_ARGUMENT: registration_id, payment_id and provider_checkout_session_id are required.'
      USING ERRCODE = '22023';
  END IF;

  IF p_provider_checkout_session_id !~ '^cs_test_[A-Za-z0-9_]+$'
    OR char_length(p_provider_checkout_session_id) > 128
  THEN
    RAISE EXCEPTION 'OAK_INVALID_ARGUMENT: provider_checkout_session_id must be a valid Stripe test session id.'
      USING ERRCODE = '22023';
  END IF;

  -- Resolve caller identity BEFORE touching request.jwt.claims.
  v_actor_id := public.oak_actor_user_id();
  IF v_actor_id IS NULL THEN
    RAISE EXCEPTION 'OAK_UNAUTHORIZED: Authenticated actor is required.'
      USING ERRCODE = '42501';
  END IF;

  SELECT u.platform_role, u.deleted_at_utc
    INTO v_platform_role, v_deleted_at_utc
    FROM public.users AS u
   WHERE u.id = v_actor_id;

  IF NOT FOUND OR v_deleted_at_utc IS NOT NULL OR v_platform_role <> 'ATHLETE' THEN
    RAISE EXCEPTION 'OAK_FORBIDDEN: Actor is not authorized to update this payment session.'
      USING ERRCODE = '42501';
  END IF;

  -- Unlocked peek for canonical lock acquisition.
  SELECT r.id,
         r.user_id,
         r.event_id,
         r.event_modality_id,
         r.price_tier_id,
         r.status
    INTO v_peek
    FROM public.registrations AS r
   WHERE r.id = p_registration_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'OAK_REGISTRATION_NOT_FOUND: Registration does not exist.'
      USING ERRCODE = 'P0002';
  END IF;

  IF v_peek.user_id <> v_actor_id THEN
    RAISE EXCEPTION 'OAK_FORBIDDEN: Registration does not belong to the authenticated actor.'
      USING ERRCODE = '42501';
  END IF;

  -- Canonical Lock 1: events & organizations (FOR SHARE OF e, o).
  PERFORM 1
     FROM public.events AS e
     JOIN public.organizations AS o
       ON o.id = e.organization_id
    WHERE e.id = v_peek.event_id
      FOR SHARE OF e, o;

  -- Canonical Lock 2: event_modalities (FOR UPDATE ORDER BY id ASC).
  PERFORM 1
     FROM public.event_modalities AS em
    WHERE em.event_id = v_peek.event_id
      AND em.id = v_peek.event_modality_id
    ORDER BY em.id ASC
      FOR UPDATE;

  -- Canonical Lock 3: price_tiers (FOR SHARE OF pt).
  PERFORM 1
     FROM public.price_tiers AS pt
    WHERE pt.id = v_peek.price_tier_id
      FOR SHARE OF pt;

  -- Canonical Lock 4: registrations (FOR UPDATE) + concurrent modification guard.
  SELECT r.*
    INTO v_reg
    FROM public.registrations AS r
   WHERE r.id = p_registration_id
     FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'OAK_REGISTRATION_NOT_FOUND: Registration does not exist.'
      USING ERRCODE = 'P0002';
  END IF;

  IF v_reg.user_id <> v_actor_id THEN
    RAISE EXCEPTION 'OAK_FORBIDDEN: Registration does not belong to the authenticated actor.'
      USING ERRCODE = '42501';
  END IF;

  IF v_reg.event_id <> v_peek.event_id
    OR v_reg.event_modality_id <> v_peek.event_modality_id
    OR v_reg.price_tier_id <> v_peek.price_tier_id
    OR v_reg.status <> v_peek.status
  THEN
    RAISE EXCEPTION 'OAK_CONCURRENT_MODIFICATION: Registration changed concurrently; retry request.'
      USING ERRCODE = '40001';
  END IF;

  -- Canonical Lock 5: payments (FOR UPDATE ORDER BY id ASC).
  FOR v_pay IN
    SELECT p.id, p.status, p.provider_checkout_session_id
      FROM public.payments AS p
     WHERE p.registration_id = v_reg.id
     ORDER BY p.id ASC
       FOR UPDATE
  LOOP
    IF v_pay.id = p_payment_id THEN
      v_target_found := TRUE;
      v_target_status := v_pay.status;
      v_target_session_id := v_pay.provider_checkout_session_id;
    END IF;
  END LOOP;

  IF NOT v_target_found THEN
    RAISE EXCEPTION 'OAK_PAYMENT_NOT_FOUND: Payment attempt does not exist for this registration.'
      USING ERRCODE = 'P0002';
  END IF;

  IF v_target_status <> 'CREATED' THEN
    RAISE EXCEPTION 'OAK_TERMINAL_OR_INVALID_TRANSITION: Only CREATED payment attempts can attach a checkout session.'
      USING ERRCODE = '23514';
  END IF;

  IF v_target_session_id IS NOT NULL THEN
    IF v_target_session_id = p_provider_checkout_session_id THEN
      payment_id := p_payment_id;
      registration_id := v_reg.id;
      status := v_target_status;
      provider_checkout_session_id := v_target_session_id;
      attached := FALSE;
      already_attached := TRUE;
      RETURN NEXT;
      RETURN;
    END IF;

    RAISE EXCEPTION 'OAK_PAYMENT_SESSION_MISMATCH: Payment attempt is already linked to a different checkout session.'
      USING ERRCODE = '23505';
  END IF;

  IF v_reg.status <> 'PENDING_PAYMENT' THEN
    RAISE EXCEPTION 'OAK_TERMINAL_OR_INVALID_TRANSITION: Registration is no longer in PENDING_PAYMENT state.'
      USING ERRCODE = '23514';
  END IF;

  UPDATE public.payments AS p
     SET provider_checkout_session_id = p_provider_checkout_session_id
   WHERE p.id = p_payment_id
     AND p.registration_id = v_reg.id
     AND p.status = 'CREATED'
     AND p.provider_checkout_session_id IS NULL
  RETURNING p.*
    INTO v_updated;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'OAK_CONCURRENT_MODIFICATION: Payment attempt changed concurrently; retry request.'
      USING ERRCODE = '40001';
  END IF;

  payment_id := v_updated.id;
  registration_id := v_updated.registration_id;
  status := v_updated.status;
  provider_checkout_session_id := v_updated.provider_checkout_session_id;
  attached := TRUE;
  already_attached := FALSE;
  RETURN NEXT;
END;
$$;

-- =============================================================================
-- 3. Compensating Transaction RPC (TX_COMP): Fail unattached CREATED + release hold
-- =============================================================================

CREATE OR REPLACE FUNCTION public.oak_fail_payment_and_release_checkout_hold(
  p_registration_id UUID,
  p_payment_id UUID,
  p_correlation_id UUID DEFAULT NULL
)
RETURNS TABLE (
  payment_id UUID,
  registration_id UUID,
  registration_status TEXT,
  payment_status TEXT,
  reserved_until_utc TIMESTAMPTZ,
  draft_expires_at_utc TIMESTAMPTZ,
  payment_failed BOOLEAN,
  released BOOLEAN,
  updated_at_utc TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_now_utc TIMESTAMPTZ := timezone('utc', now());
  v_draft_ttl CONSTANT INTERVAL := INTERVAL '7 days';
  v_actor_id UUID;
  v_platform_role TEXT;
  v_deleted_at_utc TIMESTAMPTZ;
  v_peek RECORD;
  v_locked_mod RECORD;
  v_mod_found BOOLEAN := FALSE;
  v_reserved_count INTEGER := 0;
  v_mod_id UUID;
  v_reg RECORD;
  v_pay RECORD;
  v_target_found BOOLEAN := FALSE;
  v_target_status TEXT := NULL;
  v_target_session_id TEXT := NULL;
  v_target_amount_cents INTEGER := 0;
  v_target_currency TEXT := 'EUR';
  v_settled_found BOOLEAN := FALSE;
  v_other_draft_found BOOLEAN := FALSE;
  v_updated_reg RECORD;
  v_prev_claims TEXT;
  v_effective_correlation_id UUID;
BEGIN
  IF p_registration_id IS NULL OR p_payment_id IS NULL THEN
    RAISE EXCEPTION 'OAK_INVALID_ARGUMENT: registration_id and payment_id are required.'
      USING ERRCODE = '22023';
  END IF;

  -- Resolve caller identity BEFORE touching request.jwt.claims.
  v_actor_id := public.oak_actor_user_id();
  IF v_actor_id IS NULL THEN
    RAISE EXCEPTION 'OAK_UNAUTHORIZED: Authenticated actor is required.'
      USING ERRCODE = '42501';
  END IF;

  SELECT u.platform_role, u.deleted_at_utc
    INTO v_platform_role, v_deleted_at_utc
    FROM public.users AS u
   WHERE u.id = v_actor_id;

  IF NOT FOUND OR v_deleted_at_utc IS NOT NULL OR v_platform_role <> 'ATHLETE' THEN
    RAISE EXCEPTION 'OAK_FORBIDDEN: Actor is not authorized to compensate this registration hold.'
      USING ERRCODE = '42501';
  END IF;

  -- Unlocked peek for canonical lock acquisition.
  SELECT r.id,
         r.user_id,
         r.event_id,
         r.event_modality_id,
         r.price_tier_id,
         r.status
    INTO v_peek
    FROM public.registrations AS r
   WHERE r.id = p_registration_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'OAK_REGISTRATION_NOT_FOUND: Registration does not exist.'
      USING ERRCODE = 'P0002';
  END IF;

  IF v_peek.user_id <> v_actor_id THEN
    RAISE EXCEPTION 'OAK_FORBIDDEN: Registration does not belong to the authenticated actor.'
      USING ERRCODE = '42501';
  END IF;

  -- Canonical Lock 1: events & organizations (FOR SHARE OF e, o).
  PERFORM 1
     FROM public.events AS e
     JOIN public.organizations AS o
       ON o.id = e.organization_id
    WHERE e.id = v_peek.event_id
      FOR SHARE OF e, o;

  -- Canonical Lock 2: event_modalities (FOR UPDATE ORDER BY id ASC).
  FOR v_locked_mod IN
    SELECT em.id, em.reserved_count
      FROM public.event_modalities AS em
     WHERE em.event_id = v_peek.event_id
       AND em.id = v_peek.event_modality_id
     ORDER BY em.id ASC
       FOR UPDATE
  LOOP
    v_mod_id := v_locked_mod.id;
    v_reserved_count := v_locked_mod.reserved_count;
    v_mod_found := TRUE;
  END LOOP;

  -- Canonical Lock 3: price_tiers (FOR SHARE OF pt).
  PERFORM 1
     FROM public.price_tiers AS pt
    WHERE pt.id = v_peek.price_tier_id
      FOR SHARE OF pt;

  -- Canonical Lock 4: registrations (FOR UPDATE) + concurrent modification guard.
  SELECT r.*
    INTO v_reg
    FROM public.registrations AS r
   WHERE r.id = p_registration_id
     FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'OAK_REGISTRATION_NOT_FOUND: Registration does not exist.'
      USING ERRCODE = 'P0002';
  END IF;

  IF v_reg.user_id <> v_actor_id THEN
    RAISE EXCEPTION 'OAK_FORBIDDEN: Registration does not belong to the authenticated actor.'
      USING ERRCODE = '42501';
  END IF;

  IF v_reg.event_id <> v_peek.event_id
    OR v_reg.event_modality_id <> v_peek.event_modality_id
    OR v_reg.price_tier_id <> v_peek.price_tier_id
    OR v_reg.status <> v_peek.status
  THEN
    RAISE EXCEPTION 'OAK_CONCURRENT_MODIFICATION: Registration changed concurrently; retry request.'
      USING ERRCODE = '40001';
  END IF;

  -- Canonical Lock 5: payments (FOR UPDATE ORDER BY id ASC).
  FOR v_pay IN
    SELECT p.id,
           p.status,
           p.provider_checkout_session_id,
           p.amount_cents,
           p.currency
      FROM public.payments AS p
     WHERE p.registration_id = v_reg.id
     ORDER BY p.id ASC
       FOR UPDATE
  LOOP
    IF v_pay.status IN ('SUCCEEDED', 'REFUNDED') THEN
      v_settled_found := TRUE;
    END IF;
    IF v_pay.id = p_payment_id THEN
      v_target_found := TRUE;
      v_target_status := v_pay.status;
      v_target_session_id := v_pay.provider_checkout_session_id;
      v_target_amount_cents := v_pay.amount_cents;
      v_target_currency := v_pay.currency;
    END IF;
  END LOOP;

  SELECT EXISTS (
    SELECT 1
      FROM public.registrations AS r_other
     WHERE r_other.user_id = v_reg.user_id
       AND r_other.event_modality_id = v_reg.event_modality_id
       AND r_other.status = 'DRAFT'
       AND r_other.id <> v_reg.id
  )
    INTO v_other_draft_found;

  -- Strict idempotent no-op guard (AMB-P405-06):
  -- Mutate ONLY if payment exists for this registration, status = 'CREATED',
  -- provider_checkout_session_id IS NULL, registration status = 'PENDING_PAYMENT',
  -- zero settled/refunded payments, no other DRAFT on (user_id, event_modality_id),
  -- and modality reserved_count > 0.
  IF NOT v_target_found
    OR v_target_status <> 'CREATED'
    OR v_target_session_id IS NOT NULL
    OR v_reg.status <> 'PENDING_PAYMENT'
    OR v_settled_found
    OR v_other_draft_found
    OR NOT v_mod_found
    OR v_reserved_count <= 0
  THEN
    payment_id := p_payment_id;
    registration_id := v_reg.id;
    registration_status := v_reg.status;
    payment_status := v_target_status;
    reserved_until_utc := v_reg.reserved_until_utc;
    draft_expires_at_utc := v_reg.draft_expires_at_utc;
    payment_failed := FALSE;
    released := FALSE;
    updated_at_utc := v_reg.updated_at_utc;
    RETURN NEXT;
    RETURN;
  END IF;

  UPDATE public.payments AS p
     SET status = 'FAILED'
   WHERE p.id = p_payment_id
     AND p.registration_id = v_reg.id
     AND p.status = 'CREATED'
     AND p.provider_checkout_session_id IS NULL;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'OAK_CONCURRENT_MODIFICATION: Payment attempt changed concurrently; retry request.'
      USING ERRCODE = '40001';
  END IF;

  UPDATE public.event_modalities AS em
     SET reserved_count = em.reserved_count - 1,
         updated_at_utc = v_now_utc
   WHERE em.id = v_mod_id
     AND em.reserved_count > 0;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'OAK_CAPACITY_UNDERFLOW: Modality reserved_count cannot become negative.'
      USING ERRCODE = '23514';
  END IF;

  v_effective_correlation_id := COALESCE(p_correlation_id, gen_random_uuid());
  v_prev_claims := current_setting('request.jwt.claims', true);

  BEGIN
    PERFORM set_config(
      'request.jwt.claims',
      json_build_object(
        'sub', v_actor_id::text,
        'role', 'service_role',
        'scope', 'SYSTEM_COMPENSATION'
      )::text,
      true
    );

    UPDATE public.registrations AS r
       SET status = 'DRAFT',
           reserved_until_utc = NULL,
           draft_expires_at_utc = v_now_utc + v_draft_ttl,
           updated_at_utc = v_now_utc
     WHERE r.id = v_reg.id
       AND r.user_id = v_actor_id
       AND r.status = 'PENDING_PAYMENT'
    RETURNING r.*
      INTO v_updated_reg;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'OAK_CONCURRENT_MODIFICATION: Pending registration changed concurrently.'
        USING ERRCODE = '40001';
    END IF;

    INSERT INTO public.audit_logs (
      created_at_utc,
      correlation_id,
      actor_id,
      actor_role,
      organization_id,
      action,
      resource_type,
      resource_id,
      reason,
      metadata_safe
    )
    VALUES
      (
        v_now_utc,
        v_effective_correlation_id,
        NULL,
        'SYSTEM_COMPENSATION',
        NULL,
        'PAYMENT_FAILED',
        'Payment',
        p_payment_id,
        'Compensación automática tras fallo al crear la sesión de pago en modo test.',
        jsonb_build_object(
          'flow', 'checkout_compensation_tx_comp',
          'registrationId', v_reg.id,
          'previousPaymentStatus', 'CREATED',
          'newPaymentStatus', 'FAILED',
          'provider', 'stripe_test',
          'mode', 'test',
          'amountCents', v_target_amount_cents,
          'currency', v_target_currency
        )
      ),
      (
        v_now_utc,
        v_effective_correlation_id,
        NULL,
        'SYSTEM_COMPENSATION',
        NULL,
        'REGISTRATION_RESERVATION_RELEASED',
        'Registration',
        v_reg.id,
        'Liberación automática de plaza reservada tras fallo al abrir la pasarela de pago.',
        jsonb_build_object(
          'flow', 'checkout_compensation_tx_comp',
          'previousStatus', 'PENDING_PAYMENT',
          'newStatus', 'DRAFT',
          'releasedSlot', TRUE,
          'paymentId', p_payment_id
        )
      );

    PERFORM set_config('request.jwt.claims', COALESCE(v_prev_claims, ''), true);
  EXCEPTION WHEN OTHERS THEN
    PERFORM set_config('request.jwt.claims', COALESCE(v_prev_claims, ''), true);
    RAISE;
  END;

  payment_id := p_payment_id;
  registration_id := v_updated_reg.id;
  registration_status := v_updated_reg.status;
  payment_status := 'FAILED';
  reserved_until_utc := v_updated_reg.reserved_until_utc;
  draft_expires_at_utc := v_updated_reg.draft_expires_at_utc;
  payment_failed := TRUE;
  released := TRUE;
  updated_at_utc := v_updated_reg.updated_at_utc;
  RETURN NEXT;
END;
$$;

-- =============================================================================
-- 4. Strict Least-Privilege Execute Grants & Revocations (AMB-P405-01)
-- =============================================================================

REVOKE ALL ON FUNCTION public.oak_create_or_reuse_payment_attempt(UUID, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.oak_attach_payment_checkout_session(UUID, UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.oak_fail_payment_and_release_checkout_hold(UUID, UUID, UUID) FROM PUBLIC, anon;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'oak_app_runtime') THEN
    REVOKE ALL ON FUNCTION public.oak_create_or_reuse_payment_attempt(UUID, UUID) FROM oak_app_runtime;
    REVOKE ALL ON FUNCTION public.oak_attach_payment_checkout_session(UUID, UUID, TEXT) FROM oak_app_runtime;
    REVOKE ALL ON FUNCTION public.oak_fail_payment_and_release_checkout_hold(UUID, UUID, UUID) FROM oak_app_runtime;
  END IF;
END
$$;

GRANT EXECUTE ON FUNCTION public.oak_create_or_reuse_payment_attempt(UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.oak_attach_payment_checkout_session(UUID, UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.oak_fail_payment_and_release_checkout_hold(UUID, UUID, UUID) TO authenticated;