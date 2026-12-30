-- OAK V1 Additive Forward-Only Migration: Confirmation Email Outbox Queue & RPCs (P4-010 / UC-COM-01 / EVT-COM-01)
-- Forward-only: DO NOT modify 20261217000001..20261230000001.
--
-- Keeps public.communication_logs.status closed ('PENDING', 'SENT', 'FAILED'),
-- provider = 'resend_sandbox', and FORCE RLS with zero new anon/authenticated policies.
-- All 3 RPCs require SYSTEM_COMPENSATION scope via oak_is_privileged_system_scope(),
-- are REVOKED from PUBLIC, anon, authenticated and oak_app_runtime, and are GRANTED
-- only to service_role (when present).

SET lock_timeout = '5s';
SET statement_timeout = '30s';

-- =============================================================================
-- 1. Additive outbox lease/retry metadata columns, CHECK constraints & index
-- =============================================================================

ALTER TABLE public.communication_logs
  ADD COLUMN IF NOT EXISTS attempt_count INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS claimed_until_utc TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS next_retry_at_utc TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS last_error_code TEXT,
  ADD COLUMN IF NOT EXISTS updated_at_utc TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now());

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
      FROM pg_constraint
     WHERE conname = 'communication_logs_attempt_count_check'
       AND conrelid = 'public.communication_logs'::regclass
  ) THEN
    ALTER TABLE public.communication_logs
      ADD CONSTRAINT communication_logs_attempt_count_check
      CHECK (attempt_count >= 0);
  END IF;

  IF NOT EXISTS (
    SELECT 1
      FROM pg_constraint
     WHERE conname = 'communication_logs_last_error_code_check'
       AND conrelid = 'public.communication_logs'::regclass
  ) THEN
    ALTER TABLE public.communication_logs
      ADD CONSTRAINT communication_logs_last_error_code_check
      CHECK (
        last_error_code IS NULL
        OR (
          char_length(last_error_code) BETWEEN 1 AND 64
          AND last_error_code ~ '^[A-Z0-9_]+$'
        )
      );
  END IF;
END
$$;

CREATE INDEX IF NOT EXISTS communication_logs_confirm_pending_worker_idx
  ON public.communication_logs (next_retry_at_utc NULLS FIRST, created_at_utc)
  WHERE communication_type = 'REGISTRATION_CONFIRMATION' AND status = 'PENDING';

-- =============================================================================
-- 2. Worker Claim RPC (SKIP LOCKED + strict pre-emission skip validation)
-- =============================================================================

CREATE OR REPLACE FUNCTION public.oak_claim_pending_confirmation_outbox(
  p_limit INTEGER DEFAULT 10,
  p_max_attempts INTEGER DEFAULT 5,
  p_lease_seconds INTEGER DEFAULT 60,
  p_communication_log_id UUID DEFAULT NULL,
  p_registration_id UUID DEFAULT NULL,
  p_now_utc TIMESTAMPTZ DEFAULT NULL
)
RETURNS TABLE (
  id UUID,
  idempotency_key TEXT,
  registration_id UUID,
  event_id UUID,
  recipient_user_id UUID,
  communication_type TEXT,
  provider TEXT,
  status TEXT,
  template_version TEXT,
  created_at_utc TIMESTAMPTZ,
  attempt_count INTEGER,
  claimed_until_utc TIMESTAMPTZ,
  recipient_email TEXT,
  registration_code TEXT,
  unit_amount_cents INTEGER,
  fee_cents INTEGER,
  total_cents INTEGER,
  currency TEXT,
  confirmed_at_utc TIMESTAMPTZ,
  event_title TEXT,
  event_starts_at_utc TIMESTAMPTZ,
  event_timezone TEXT,
  event_location_name TEXT,
  event_municipality TEXT,
  modality_name TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
SET lock_timeout = '5s'
SET statement_timeout = '30s'
AS $$
DECLARE
  v_now_utc TIMESTAMPTZ;
  v_lease_until TIMESTAMPTZ;
  v_comm RECORD;
  v_reg RECORD;
  v_reg_found BOOLEAN;
  v_event RECORD;
  v_event_found BOOLEAN;
  v_mod RECORD;
  v_mod_found BOOLEAN;
  v_rp RECORD;
  v_rp_found BOOLEAN;
  v_rp_email TEXT;
  v_rp_anonymized_at TIMESTAMPTZ;
  v_user RECORD;
  v_user_found BOOLEAN;
  v_user_email TEXT;
  v_user_deleted_at TIMESTAMPTZ;
  v_not_confirmed BOOLEAN;
  v_is_anonymized BOOLEAN;
  v_recipient_email TEXT;
  v_new_attempt_count INTEGER;
BEGIN
  IF NOT public.oak_is_privileged_system_scope(ARRAY['SYSTEM_COMPENSATION']::text[]) THEN
    RAISE EXCEPTION 'OAK_FORBIDDEN: SYSTEM_COMPENSATION scope is required.'
      USING ERRCODE = '42501';
  END IF;

  IF p_limit IS NULL OR p_limit < 1 OR p_limit > 100
    OR p_max_attempts IS NULL OR p_max_attempts < 1 OR p_max_attempts > 20
    OR p_lease_seconds IS NULL OR p_lease_seconds < 5 OR p_lease_seconds > 3600
  THEN
    RAISE EXCEPTION 'OAK_INVALID_ARGUMENT: Outbox claim bounds are invalid.'
      USING ERRCODE = '22023';
  END IF;

  v_now_utc := COALESCE(p_now_utc, timezone('utc', now()));
  v_lease_until := v_now_utc + make_interval(secs => p_lease_seconds);

  FOR v_comm IN
    SELECT c.id,
           c.idempotency_key,
           c.registration_id,
           c.event_id,
           c.recipient_user_id,
           c.communication_type,
           c.provider,
           c.status,
           c.template_version,
           c.created_at_utc,
           c.attempt_count
      FROM public.communication_logs AS c
     WHERE c.communication_type = 'REGISTRATION_CONFIRMATION'
       AND c.status = 'PENDING'
       AND (c.next_retry_at_utc IS NULL OR c.next_retry_at_utc <= v_now_utc)
       AND (c.claimed_until_utc IS NULL OR c.claimed_until_utc <= v_now_utc)
       AND c.attempt_count < p_max_attempts
       AND (p_communication_log_id IS NULL OR c.id = p_communication_log_id)
       AND (p_registration_id IS NULL OR c.registration_id = p_registration_id)
     ORDER BY c.next_retry_at_utc ASC NULLS FIRST, c.created_at_utc ASC, c.id ASC
     LIMIT p_limit
     FOR UPDATE OF c SKIP LOCKED
  LOOP
    v_reg_found := FALSE;
    v_event_found := FALSE;
    v_mod_found := FALSE;
    v_rp_found := FALSE;
    v_user_found := FALSE;
    v_new_attempt_count := v_comm.attempt_count + 1;

    -- Strict check 1: registration must exist, match event/user, and be CONFIRMED.
    IF v_comm.registration_id IS NOT NULL THEN
      SELECT r.id,
             r.user_id,
             r.event_id,
             r.event_modality_id,
             r.registration_code,
             r.status,
             r.unit_amount_cents,
             r.fee_cents,
             r.total_cents,
             r.currency,
             r.confirmed_at_utc
        INTO v_reg
        FROM public.registrations AS r
       WHERE r.id = v_comm.registration_id;
      v_reg_found := FOUND;
    END IF;

    IF v_reg_found THEN
      SELECT e.id,
             e.title,
             e.starts_at_utc,
             e.timezone,
             e.location_name,
             e.municipality
        INTO v_event
        FROM public.events AS e
       WHERE e.id = v_reg.event_id;
      v_event_found := FOUND;

      SELECT em.id,
             em.name
        INTO v_mod
        FROM public.event_modalities AS em
       WHERE em.id = v_reg.event_modality_id;
      v_mod_found := FOUND;
    END IF;

    v_not_confirmed := TRUE;
    IF v_reg_found AND v_event_found AND v_mod_found THEN
      IF v_reg.status = 'CONFIRMED'
        AND v_reg.event_id = v_comm.event_id
        AND v_reg.user_id = v_comm.recipient_user_id
      THEN
        v_not_confirmed := FALSE;
      END IF;
    END IF;

    IF v_not_confirmed THEN
      UPDATE public.communication_logs AS c
         SET status = 'FAILED',
             attempt_count = v_new_attempt_count,
             claimed_until_utc = NULL,
             next_retry_at_utc = NULL,
             last_error_code = 'SKIPPED_NOT_CONFIRMED',
             updated_at_utc = v_now_utc
       WHERE c.id = v_comm.id
         AND c.status = 'PENDING';
      CONTINUE;
    END IF;

    -- Strict check 2: participant/user must NOT be anonymized or soft-deleted.
    v_rp_email := NULL;
    v_rp_anonymized_at := NULL;
    SELECT rp.email,
           rp.anonymized_at_utc
      INTO v_rp
      FROM public.registration_participants AS rp
     WHERE rp.registration_id = v_reg.id;
    v_rp_found := FOUND;
    IF v_rp_found THEN
      v_rp_email := v_rp.email;
      v_rp_anonymized_at := v_rp.anonymized_at_utc;
    END IF;

    v_user_email := NULL;
    v_user_deleted_at := NULL;
    SELECT u.email,
           u.deleted_at_utc
      INTO v_user
      FROM public.users AS u
     WHERE u.id = v_reg.user_id;
    v_user_found := FOUND;
    IF v_user_found THEN
      v_user_email := v_user.email;
      v_user_deleted_at := v_user.deleted_at_utc;
    END IF;

    v_is_anonymized :=
      (v_rp_anonymized_at IS NOT NULL)
      OR (NOT v_user_found)
      OR (v_user_deleted_at IS NOT NULL)
      OR (lower(btrim(COALESCE(v_user_email, ''))) LIKE 'deleted-%@anon.oak.invalid')
      OR (lower(btrim(COALESCE(v_rp_email, ''))) LIKE 'deleted-%@anon.oak.invalid');

    IF v_is_anonymized THEN
      UPDATE public.communication_logs AS c
         SET status = 'FAILED',
             attempt_count = v_new_attempt_count,
             claimed_until_utc = NULL,
             next_retry_at_utc = NULL,
             last_error_code = 'SKIPPED_ANONYMIZED',
             updated_at_utc = v_now_utc
       WHERE c.id = v_comm.id
         AND c.status = 'PENDING';
      CONTINUE;
    END IF;

    -- Strict check 3: resolve and validate recipient email before ever returning it.
    v_recipient_email := COALESCE(
      NULLIF(btrim(v_rp_email), ''),
      NULLIF(btrim(v_user_email), '')
    );

    IF v_recipient_email IS NULL
      OR char_length(v_recipient_email) > 254
      OR v_recipient_email ~ '[[:space:][:cntrl:]<>]'
      OR v_recipient_email ~ '\.\.'
      OR v_recipient_email !~ '^[A-Za-z0-9.!#$%&''*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*\.[A-Za-z]{2,}$'
    THEN
      UPDATE public.communication_logs AS c
         SET status = 'FAILED',
             attempt_count = v_new_attempt_count,
             claimed_until_utc = NULL,
             next_retry_at_utc = NULL,
             last_error_code = 'INVALID_RECIPIENT_EMAIL',
             updated_at_utc = v_now_utc
       WHERE c.id = v_comm.id
         AND c.status = 'PENDING';
      CONTINUE;
    END IF;

    -- Eligible row: increment attempt_count and acquire lease.
    UPDATE public.communication_logs AS c
       SET attempt_count = v_new_attempt_count,
           claimed_until_utc = v_lease_until,
           updated_at_utc = v_now_utc
     WHERE c.id = v_comm.id
       AND c.status = 'PENDING';

    id := v_comm.id;
    idempotency_key := v_comm.idempotency_key;
    registration_id := v_comm.registration_id;
    event_id := v_comm.event_id;
    recipient_user_id := v_comm.recipient_user_id;
    communication_type := v_comm.communication_type;
    provider := v_comm.provider;
    status := v_comm.status;
    template_version := v_comm.template_version;
    created_at_utc := v_comm.created_at_utc;
    attempt_count := v_new_attempt_count;
    claimed_until_utc := v_lease_until;
    recipient_email := v_recipient_email;
    registration_code := v_reg.registration_code;
    unit_amount_cents := v_reg.unit_amount_cents;
    fee_cents := v_reg.fee_cents;
    total_cents := v_reg.total_cents;
    currency := v_reg.currency;
    confirmed_at_utc := v_reg.confirmed_at_utc;
    event_title := v_event.title;
    event_starts_at_utc := v_event.starts_at_utc;
    event_timezone := v_event.timezone;
    event_location_name := v_event.location_name;
    event_municipality := v_event.municipality;
    modality_name := v_mod.name;
    RETURN NEXT;
  END LOOP;
END;
$$;
-- =============================================================================
-- 3. Mark Sent RPC (CAS idempotent PENDING -> SENT; never overwrites SENT/FAILED)
-- =============================================================================

CREATE OR REPLACE FUNCTION public.oak_mark_confirmation_outbox_sent(
  p_communication_log_id UUID,
  p_provider_message_id TEXT,
  p_now_utc TIMESTAMPTZ DEFAULT NULL
)
RETURNS TABLE (
  id UUID,
  status TEXT,
  provider_message_id TEXT,
  sent_at_utc TIMESTAMPTZ,
  updated BOOLEAN
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
SET lock_timeout = '5s'
SET statement_timeout = '30s'
AS $$
DECLARE
  v_now_utc TIMESTAMPTZ;
  v_clean_msg_id TEXT;
  v_row RECORD;
BEGIN
  IF NOT public.oak_is_privileged_system_scope(ARRAY['SYSTEM_COMPENSATION']::text[]) THEN
    RAISE EXCEPTION 'OAK_FORBIDDEN: SYSTEM_COMPENSATION scope is required.'
      USING ERRCODE = '42501';
  END IF;

  v_clean_msg_id := NULLIF(btrim(COALESCE(p_provider_message_id, '')), '');

  IF p_communication_log_id IS NULL
    OR v_clean_msg_id IS NULL
    OR char_length(v_clean_msg_id) > 128
    OR v_clean_msg_id ~ '[[:cntrl:]]'
  THEN
    RAISE EXCEPTION 'OAK_INVALID_ARGUMENT: Valid communication_log_id and provider_message_id are required.'
      USING ERRCODE = '22023';
  END IF;

  v_now_utc := COALESCE(p_now_utc, timezone('utc', now()));

  UPDATE public.communication_logs AS c
     SET status = 'SENT',
         provider_message_id = v_clean_msg_id,
         sent_at_utc = v_now_utc,
         claimed_until_utc = NULL,
         next_retry_at_utc = NULL,
         last_error_code = NULL,
         updated_at_utc = v_now_utc
   WHERE c.id = p_communication_log_id
     AND c.communication_type = 'REGISTRATION_CONFIRMATION'
     AND c.status = 'PENDING'
  RETURNING c.id, c.status, c.provider_message_id, c.sent_at_utc
    INTO v_row;

  IF FOUND THEN
    id := v_row.id;
    status := v_row.status;
    provider_message_id := v_row.provider_message_id;
    sent_at_utc := v_row.sent_at_utc;
    updated := TRUE;
    RETURN NEXT;
    RETURN;
  END IF;

  SELECT c.id, c.status, c.provider_message_id, c.sent_at_utc
    INTO v_row
    FROM public.communication_logs AS c
   WHERE c.id = p_communication_log_id
     AND c.communication_type = 'REGISTRATION_CONFIRMATION';

  IF FOUND THEN
    id := v_row.id;
    status := v_row.status;
    provider_message_id := v_row.provider_message_id;
    sent_at_utc := v_row.sent_at_utc;
    updated := FALSE;
    RETURN NEXT;
  END IF;
END;
$$;

-- =============================================================================
-- 4. Mark Failed RPC (never overwrites SENT or FAILED; transient retry backoff)
-- =============================================================================

CREATE OR REPLACE FUNCTION public.oak_mark_confirmation_outbox_failed(
  p_communication_log_id UUID,
  p_error_code TEXT,
  p_permanent BOOLEAN DEFAULT FALSE,
  p_backoff_seconds INTEGER DEFAULT 60,
  p_max_attempts INTEGER DEFAULT 5,
  p_now_utc TIMESTAMPTZ DEFAULT NULL
)
RETURNS TABLE (
  id UUID,
  status TEXT,
  attempt_count INTEGER,
  next_retry_at_utc TIMESTAMPTZ,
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
  v_now_utc TIMESTAMPTZ;
  v_row RECORD;
BEGIN
  IF NOT public.oak_is_privileged_system_scope(ARRAY['SYSTEM_COMPENSATION']::text[]) THEN
    RAISE EXCEPTION 'OAK_FORBIDDEN: SYSTEM_COMPENSATION scope is required.'
      USING ERRCODE = '42501';
  END IF;

  IF p_communication_log_id IS NULL
    OR p_error_code IS NULL
    OR char_length(p_error_code) < 1
    OR char_length(p_error_code) > 64
    OR p_error_code !~ '^[A-Z0-9_]+$'
    OR p_permanent IS NULL
    OR p_backoff_seconds IS NULL
    OR p_backoff_seconds < 0
    OR p_backoff_seconds > 86400
    OR p_max_attempts IS NULL
    OR p_max_attempts < 1
    OR p_max_attempts > 20
  THEN
    RAISE EXCEPTION 'OAK_INVALID_ARGUMENT: Valid failure code, backoff_seconds and max_attempts are required.'
      USING ERRCODE = '22023';
  END IF;

  v_now_utc := COALESCE(p_now_utc, timezone('utc', now()));

  UPDATE public.communication_logs AS c
     SET status = CASE
           WHEN p_permanent OR c.attempt_count >= p_max_attempts THEN 'FAILED'
           ELSE 'PENDING'
         END,
         claimed_until_utc = NULL,
         next_retry_at_utc = CASE
           WHEN p_permanent OR c.attempt_count >= p_max_attempts THEN NULL
           ELSE v_now_utc + make_interval(secs => p_backoff_seconds)
         END,
         last_error_code = p_error_code,
         updated_at_utc = v_now_utc
   WHERE c.id = p_communication_log_id
     AND c.communication_type = 'REGISTRATION_CONFIRMATION'
     AND c.status = 'PENDING'
  RETURNING c.id, c.status, c.attempt_count, c.next_retry_at_utc, c.last_error_code
    INTO v_row;

  IF FOUND THEN
    id := v_row.id;
    status := v_row.status;
    attempt_count := v_row.attempt_count;
    next_retry_at_utc := v_row.next_retry_at_utc;
    last_error_code := v_row.last_error_code;
    updated := TRUE;
    RETURN NEXT;
    RETURN;
  END IF;

  SELECT c.id, c.status, c.attempt_count, c.next_retry_at_utc, c.last_error_code
    INTO v_row
    FROM public.communication_logs AS c
   WHERE c.id = p_communication_log_id
     AND c.communication_type = 'REGISTRATION_CONFIRMATION';

  IF FOUND THEN
    id := v_row.id;
    status := v_row.status;
    attempt_count := v_row.attempt_count;
    next_retry_at_utc := v_row.next_retry_at_utc;
    last_error_code := v_row.last_error_code;
    updated := FALSE;
    RETURN NEXT;
  END IF;
END;
$$;

-- =============================================================================
-- 5. Least-Privilege Function ACLs (service_role / SYSTEM_COMPENSATION only)
-- =============================================================================

REVOKE ALL ON FUNCTION public.oak_claim_pending_confirmation_outbox(INTEGER, INTEGER, INTEGER, UUID, UUID, TIMESTAMPTZ)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.oak_mark_confirmation_outbox_sent(UUID, TEXT, TIMESTAMPTZ)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.oak_mark_confirmation_outbox_failed(UUID, TEXT, BOOLEAN, INTEGER, INTEGER, TIMESTAMPTZ)
  FROM PUBLIC, anon, authenticated;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'oak_app_runtime') THEN
    REVOKE ALL ON FUNCTION public.oak_claim_pending_confirmation_outbox(INTEGER, INTEGER, INTEGER, UUID, UUID, TIMESTAMPTZ)
      FROM oak_app_runtime;
    REVOKE ALL ON FUNCTION public.oak_mark_confirmation_outbox_sent(UUID, TEXT, TIMESTAMPTZ)
      FROM oak_app_runtime;
    REVOKE ALL ON FUNCTION public.oak_mark_confirmation_outbox_failed(UUID, TEXT, BOOLEAN, INTEGER, INTEGER, TIMESTAMPTZ)
      FROM oak_app_runtime;
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    GRANT EXECUTE ON FUNCTION public.oak_claim_pending_confirmation_outbox(INTEGER, INTEGER, INTEGER, UUID, UUID, TIMESTAMPTZ)
      TO service_role;
    GRANT EXECUTE ON FUNCTION public.oak_mark_confirmation_outbox_sent(UUID, TEXT, TIMESTAMPTZ)
      TO service_role;
    GRANT EXECUTE ON FUNCTION public.oak_mark_confirmation_outbox_failed(UUID, TEXT, BOOLEAN, INTEGER, INTEGER, TIMESTAMPTZ)
      TO service_role;
  END IF;
END
$$;