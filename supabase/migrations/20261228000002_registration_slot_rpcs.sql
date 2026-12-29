-- OAK V1 Additive Forward-Only Migration: Atomic Registration Slot RPCs,
-- Hold Expiration Separation and Confirm-Free / Cancel Lifecycle (P4-004)
-- Forward-only: DO NOT modify 20261217000001_initial_schema.sql,
-- 20261219000001_rls_hardening.sql, 20261220000001_catalog_non_draft_rls.sql,
-- 20261227000001_draft_modality_rpc.sql, 20261228000001_active_price_tier_rpc.sql,
-- or public.oak_guard_registrations_update().
--
-- Canonical anti-deadlock lock order (compatible with P4-003, P5-003, P5-004):
--   unlocked peek -> events/organizations (FOR SHARE OF e, o)
--   -> event_modalities (FOR UPDATE ORDER BY id ASC)
--   -> price_tiers (FOR SHARE OF pt)
--   -> registrations (FOR UPDATE) + concurrent modification guard (40001)
--   -> payments (FOR UPDATE ORDER BY id ASC) where applicable.
--
-- Authorization invariant:
--   Functions granted to authenticated NEVER authorize callers via
--   oak_is_privileged_system_scope(). They strictly enforce oak_actor_user_id(),
--   active non-deleted platform_role = 'ATHLETE' (ADMIN denied 42501), and
--   registrations.user_id = v_actor_id. Worker-only hold expiration is revoked
--   from PUBLIC, anon, authenticated and oak_app_runtime.

SET lock_timeout = '5s';
SET statement_timeout = '30s';

-- =============================================================================
-- 1. Atomic Slot Hold RPC: DRAFT -> PENDING_PAYMENT (paid only, fixed 15m TTL)
-- =============================================================================

CREATE OR REPLACE FUNCTION public.oak_reserve_registration_slot(
  p_registration_id UUID,
  p_known_price_tier_id UUID DEFAULT NULL
)
RETURNS TABLE (
  id UUID,
  registration_code TEXT,
  user_id UUID,
  event_id UUID,
  event_modality_id UUID,
  price_tier_id UUID,
  status TEXT,
  unit_amount_cents INTEGER,
  fee_cents INTEGER,
  total_cents INTEGER,
  currency TEXT,
  draft_expires_at_utc TIMESTAMPTZ,
  reserved_until_utc TIMESTAMPTZ,
  confirmed_at_utc TIMESTAMPTZ,
  updated_at_utc TIMESTAMPTZ,
  already_reserved BOOLEAN,
  slot_reserved BOOLEAN
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_now_utc TIMESTAMPTZ := timezone('utc', now());
  v_hold_interval CONSTANT INTERVAL := INTERVAL '15 minutes';
  v_actor_id UUID;
  v_platform_role TEXT;
  v_deleted_at_utc TIMESTAMPTZ;
  v_peek RECORD;
  v_event RECORD;
  v_locked_mod RECORD;
  v_mod RECORD;
  v_mod_found BOOLEAN := FALSE;
  v_tier RECORD;
  v_active_tier_found BOOLEAN := FALSE;
  v_reg RECORD;
  v_updated RECORD;
  v_prev_claims TEXT;
BEGIN
  IF p_registration_id IS NULL THEN
    RAISE EXCEPTION 'OAK_INVALID_ARGUMENT: registration_id is required.'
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
    RAISE EXCEPTION 'OAK_FORBIDDEN: Actor is not authorized to reserve a registration slot.'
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
         e.registration_closes_at_utc,
         o.status AS org_status
    INTO v_event
    FROM public.events AS e
    JOIN public.organizations AS o
      ON o.id = e.organization_id
   WHERE e.id = v_peek.event_id
     FOR SHARE OF e, o;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'OAK_EVENT_NOT_OPEN: Event is not open for registration.'
      USING ERRCODE = 'P0001';
  END IF;

  -- Canonical Lock 2: event_modalities (FOR UPDATE ORDER BY id ASC).
  FOR v_locked_mod IN
    SELECT em.id, em.event_id, em.capacity_limit, em.reserved_count
      FROM public.event_modalities AS em
     WHERE em.event_id = v_peek.event_id
       AND em.id = v_peek.event_modality_id
     ORDER BY em.id ASC
       FOR UPDATE
  LOOP
    v_mod := v_locked_mod;
    v_mod_found := TRUE;
  END LOOP;

  -- Canonical Lock 3: price_tiers (FOR SHARE OF pt).
  IF v_peek.status = 'DRAFT' THEN
    SELECT pt.id,
           pt.amount_cents,
           pt.management_fee_cents,
           pt.total_cents,
           pt.currency
      INTO v_tier
      FROM public.price_tiers AS pt
     WHERE pt.event_modality_id = v_peek.event_modality_id
       AND pt.currency = 'EUR'
       AND pt.valid_from_utc <= v_now_utc
       AND v_now_utc <= pt.valid_until_utc
       AND (
         SELECT COUNT(*)
           FROM public.registrations AS r_cnt
          WHERE r_cnt.price_tier_id = pt.id
            AND r_cnt.status IN ('PENDING_PAYMENT', 'CONFIRMED')
       ) < pt.max_quantity
     ORDER BY pt.total_cents ASC, pt.valid_from_utc ASC, pt.id ASC
     LIMIT 1
       FOR SHARE OF pt;
    v_active_tier_found := FOUND;
  ELSE
    SELECT pt.id,
           pt.amount_cents,
           pt.management_fee_cents,
           pt.total_cents,
           pt.currency
      INTO v_tier
      FROM public.price_tiers AS pt
     WHERE pt.id = v_peek.price_tier_id
       FOR SHARE OF pt;
  END IF;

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

  -- Idempotent replay for an already active hold.
  IF v_reg.status = 'PENDING_PAYMENT' THEN
    IF v_reg.reserved_until_utc IS NOT NULL AND v_reg.reserved_until_utc > v_now_utc THEN
      id := v_reg.id;
      registration_code := v_reg.registration_code;
      user_id := v_reg.user_id;
      event_id := v_reg.event_id;
      event_modality_id := v_reg.event_modality_id;
      price_tier_id := v_reg.price_tier_id;
      status := v_reg.status;
      unit_amount_cents := v_reg.unit_amount_cents;
      fee_cents := v_reg.fee_cents;
      total_cents := v_reg.total_cents;
      currency := v_reg.currency;
      draft_expires_at_utc := v_reg.draft_expires_at_utc;
      reserved_until_utc := v_reg.reserved_until_utc;
      confirmed_at_utc := v_reg.confirmed_at_utc;
      updated_at_utc := v_reg.updated_at_utc;
      already_reserved := TRUE;
      slot_reserved := FALSE;
      RETURN NEXT;
      RETURN;
    END IF;

    RAISE EXCEPTION 'OAK_HOLD_EXPIRED: Pending registration hold has expired and must be released.'
      USING ERRCODE = 'P0001';
  END IF;

  IF v_reg.status <> 'DRAFT' THEN
    RAISE EXCEPTION 'OAK_TERMINAL_OR_INVALID_TRANSITION: Registration cannot reserve a slot from its current state.'
      USING ERRCODE = '23514';
  END IF;

  IF v_reg.draft_expires_at_utc IS NULL OR v_reg.draft_expires_at_utc <= v_now_utc THEN
    RAISE EXCEPTION 'OAK_REGISTRATION_DRAFT_EXPIRED: Draft registration has expired.'
      USING ERRCODE = 'P0001';
  END IF;

  IF v_event.org_status <> 'ACTIVE' OR v_event.event_status <> 'PUBLISHED' THEN
    RAISE EXCEPTION 'OAK_EVENT_NOT_OPEN: Event is not open for registration.'
      USING ERRCODE = 'P0001';
  END IF;

  IF v_event.registration_closes_at_utc <= v_now_utc THEN
    RAISE EXCEPTION 'OAK_REGISTRATION_DEADLINE_PASSED: Event registration deadline has passed.'
      USING ERRCODE = 'P0001';
  END IF;

  IF NOT v_mod_found THEN
    RAISE EXCEPTION 'OAK_MODALITY_NOT_FOUND: Modality does not exist for this event.'
      USING ERRCODE = 'P0002';
  END IF;

  -- Require stages 2 and 3 complete (participant snapshot + regulation consent).
  PERFORM 1
     FROM public.registration_participants AS rp
    WHERE rp.registration_id = v_reg.id
    LIMIT 1;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'OAK_STAGE_INCOMPLETE: Participant data step must be completed first.'
      USING ERRCODE = '23514';
  END IF;

  PERFORM 1
     FROM public.consent_records AS cr
    WHERE cr.registration_id = v_reg.id
      AND cr.user_id = v_actor_id
      AND cr.purpose = 'EVENT_REGULATION_ACCEPTANCE'
      AND cr.granted = TRUE
    LIMIT 1;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'OAK_STAGE_INCOMPLETE: Event regulation acceptance is required.'
      USING ERRCODE = '23514';
  END IF;

  IF v_reg.total_cents = 0 THEN
    RAISE EXCEPTION 'OAK_FREE_MUST_CONFIRM_DIRECTLY: Free registrations must use confirm-free flow.'
      USING ERRCODE = '23514';
  END IF;

  IF NOT v_active_tier_found THEN
    RAISE EXCEPTION 'OAK_NO_ACTIVE_PRICE_TIER: Modality has no active price tier with remaining quota.'
      USING ERRCODE = 'P0001';
  END IF;

  IF v_tier.total_cents = 0 THEN
    RAISE EXCEPTION 'OAK_FREE_MUST_CONFIRM_DIRECTLY: Free registrations must use confirm-free flow.'
      USING ERRCODE = '23514';
  END IF;

  IF (p_known_price_tier_id IS NOT NULL AND p_known_price_tier_id <> v_reg.price_tier_id)
    OR v_tier.id <> v_reg.price_tier_id
    OR v_tier.amount_cents <> v_reg.unit_amount_cents
    OR v_tier.management_fee_cents <> v_reg.fee_cents
    OR v_tier.total_cents <> v_reg.total_cents
    OR v_tier.currency <> v_reg.currency
  THEN
    RAISE EXCEPTION 'OAK_PRICE_TIER_CHANGED: Active price tier changed since draft creation.'
      USING ERRCODE = 'P0001';
  END IF;

  PERFORM 1
     FROM public.registrations AS r
    WHERE r.user_id = v_actor_id
      AND r.event_modality_id = v_mod.id
      AND r.status IN ('PENDING_PAYMENT', 'CONFIRMED')
      AND r.id <> v_reg.id
    LIMIT 1;
  IF FOUND THEN
    RAISE EXCEPTION 'OAK_DUPLICATE_ACTIVE_REGISTRATION: Actor already has an active registration for this modality.'
      USING ERRCODE = '23505';
  END IF;

  IF v_mod.reserved_count >= v_mod.capacity_limit THEN
    RAISE EXCEPTION 'OAK_CAPACITY_EXHAUSTED: Modality has no remaining capacity.'
      USING ERRCODE = 'P0001';
  END IF;

  UPDATE public.event_modalities AS em
     SET reserved_count = em.reserved_count + 1,
         updated_at_utc = v_now_utc
   WHERE em.id = v_mod.id;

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
       SET status = 'PENDING_PAYMENT',
           reserved_until_utc = v_now_utc + v_hold_interval,
           updated_at_utc = v_now_utc
     WHERE r.id = v_reg.id
       AND r.user_id = v_actor_id
       AND r.status = 'DRAFT'
     RETURNING r.*
       INTO v_updated;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'OAK_CONCURRENT_MODIFICATION: Draft registration changed concurrently.'
        USING ERRCODE = '40001';
    END IF;

    PERFORM set_config('request.jwt.claims', COALESCE(v_prev_claims, ''), true);
  EXCEPTION WHEN OTHERS THEN
    PERFORM set_config('request.jwt.claims', COALESCE(v_prev_claims, ''), true);
    RAISE;
  END;

  id := v_updated.id;
  registration_code := v_updated.registration_code;
  user_id := v_updated.user_id;
  event_id := v_updated.event_id;
  event_modality_id := v_updated.event_modality_id;
  price_tier_id := v_updated.price_tier_id;
  status := v_updated.status;
  unit_amount_cents := v_updated.unit_amount_cents;
  fee_cents := v_updated.fee_cents;
  total_cents := v_updated.total_cents;
  currency := v_updated.currency;
  draft_expires_at_utc := v_updated.draft_expires_at_utc;
  reserved_until_utc := v_updated.reserved_until_utc;
  confirmed_at_utc := v_updated.confirmed_at_utc;
  updated_at_utc := v_updated.updated_at_utc;
  already_reserved := FALSE;
  slot_reserved := TRUE;
  RETURN NEXT;
END;
$$;

-- =============================================================================
-- 2. Atomic Confirm-Free RPC: total_cents = 0 (DRAFT | PENDING_PAYMENT -> CONFIRMED)
-- =============================================================================

CREATE OR REPLACE FUNCTION public.oak_confirm_free_registration(
  p_registration_id UUID,
  p_known_price_tier_id UUID DEFAULT NULL
)
RETURNS TABLE (
  id UUID,
  registration_code TEXT,
  user_id UUID,
  event_id UUID,
  event_modality_id UUID,
  price_tier_id UUID,
  previous_status TEXT,
  status TEXT,
  unit_amount_cents INTEGER,
  fee_cents INTEGER,
  total_cents INTEGER,
  currency TEXT,
  draft_expires_at_utc TIMESTAMPTZ,
  reserved_until_utc TIMESTAMPTZ,
  confirmed_at_utc TIMESTAMPTZ,
  updated_at_utc TIMESTAMPTZ,
  already_confirmed BOOLEAN,
  slot_consumed BOOLEAN,
  outbox_enqueued BOOLEAN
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
  v_locked_mod RECORD;
  v_mod RECORD;
  v_mod_found BOOLEAN := FALSE;
  v_tier RECORD;
  v_tier_found BOOLEAN := FALSE;
  v_reg RECORD;
  v_updated RECORD;
  v_prev_claims TEXT;
  v_slot_consumed BOOLEAN := FALSE;
  v_outbox_rows INTEGER := 0;
BEGIN
  IF p_registration_id IS NULL THEN
    RAISE EXCEPTION 'OAK_INVALID_ARGUMENT: registration_id is required.'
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
    RAISE EXCEPTION 'OAK_FORBIDDEN: Actor is not authorized to confirm this registration.'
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
         e.registration_closes_at_utc,
         o.status AS org_status
    INTO v_event
    FROM public.events AS e
    JOIN public.organizations AS o
      ON o.id = e.organization_id
   WHERE e.id = v_peek.event_id
     FOR SHARE OF e, o;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'OAK_EVENT_NOT_OPEN: Event is not open for registration.'
      USING ERRCODE = 'P0001';
  END IF;

  -- Canonical Lock 2: event_modalities (FOR UPDATE ORDER BY id ASC).
  FOR v_locked_mod IN
    SELECT em.id, em.event_id, em.capacity_limit, em.reserved_count
      FROM public.event_modalities AS em
     WHERE em.event_id = v_peek.event_id
       AND em.id = v_peek.event_modality_id
     ORDER BY em.id ASC
       FOR UPDATE
  LOOP
    v_mod := v_locked_mod;
    v_mod_found := TRUE;
  END LOOP;

  -- Canonical Lock 3: price_tiers (FOR SHARE OF pt).
  IF v_peek.status = 'DRAFT' THEN
    SELECT pt.id,
           pt.amount_cents,
           pt.management_fee_cents,
           pt.total_cents,
           pt.currency,
           pt.valid_from_utc,
           pt.valid_until_utc
      INTO v_tier
      FROM public.price_tiers AS pt
     WHERE pt.event_modality_id = v_peek.event_modality_id
       AND pt.currency = 'EUR'
       AND pt.valid_from_utc <= v_now_utc
       AND v_now_utc <= pt.valid_until_utc
       AND (
         SELECT COUNT(*)
           FROM public.registrations AS r_cnt
          WHERE r_cnt.price_tier_id = pt.id
            AND r_cnt.status IN ('PENDING_PAYMENT', 'CONFIRMED')
       ) < pt.max_quantity
     ORDER BY pt.total_cents ASC, pt.valid_from_utc ASC, pt.id ASC
     LIMIT 1
       FOR SHARE OF pt;
    v_tier_found := FOUND;
  ELSE
    SELECT pt.id,
           pt.amount_cents,
           pt.management_fee_cents,
           pt.total_cents,
           pt.currency,
           pt.valid_from_utc,
           pt.valid_until_utc
      INTO v_tier
      FROM public.price_tiers AS pt
     WHERE pt.id = v_peek.price_tier_id
       FOR SHARE OF pt;
    v_tier_found := FOUND;
  END IF;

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

  -- Paid registrations can never confirm without a SUCCEEDED payment (INV-06).
  IF v_reg.total_cents > 0 THEN
    RAISE EXCEPTION 'OAK_PAYMENT_REQUIRED: Paid registrations require verified payment confirmation.'
      USING ERRCODE = '23514';
  END IF;

  -- Idempotent replay for already-confirmed free registration.
  IF v_reg.status = 'CONFIRMED' THEN
    id := v_reg.id;
    registration_code := v_reg.registration_code;
    user_id := v_reg.user_id;
    event_id := v_reg.event_id;
    event_modality_id := v_reg.event_modality_id;
    price_tier_id := v_reg.price_tier_id;
    previous_status := v_reg.status;
    status := v_reg.status;
    unit_amount_cents := v_reg.unit_amount_cents;
    fee_cents := v_reg.fee_cents;
    total_cents := v_reg.total_cents;
    currency := v_reg.currency;
    draft_expires_at_utc := v_reg.draft_expires_at_utc;
    reserved_until_utc := v_reg.reserved_until_utc;
    confirmed_at_utc := v_reg.confirmed_at_utc;
    updated_at_utc := v_reg.updated_at_utc;
    already_confirmed := TRUE;
    slot_consumed := FALSE;
    outbox_enqueued := FALSE;
    RETURN NEXT;
    RETURN;
  END IF;

  IF v_reg.status NOT IN ('DRAFT', 'PENDING_PAYMENT') THEN
    RAISE EXCEPTION 'OAK_TERMINAL_OR_INVALID_TRANSITION: Registration cannot be confirmed from its current state.'
      USING ERRCODE = '23514';
  END IF;

  IF p_known_price_tier_id IS NOT NULL AND p_known_price_tier_id <> v_reg.price_tier_id THEN
    RAISE EXCEPTION 'OAK_PRICE_TIER_CHANGED: Active price tier changed since draft creation.'
      USING ERRCODE = 'P0001';
  END IF;

  IF v_reg.status = 'DRAFT' AND (v_reg.draft_expires_at_utc IS NULL OR v_reg.draft_expires_at_utc <= v_now_utc) THEN
    RAISE EXCEPTION 'OAK_REGISTRATION_DRAFT_EXPIRED: Draft registration has expired.'
      USING ERRCODE = 'P0001';
  END IF;

  IF v_reg.status = 'PENDING_PAYMENT' AND (v_reg.reserved_until_utc IS NULL OR v_reg.reserved_until_utc <= v_now_utc) THEN
    RAISE EXCEPTION 'OAK_HOLD_EXPIRED: Pending registration hold has expired and must be released.'
      USING ERRCODE = 'P0001';
  END IF;

  IF v_event.org_status <> 'ACTIVE' OR v_event.event_status <> 'PUBLISHED' THEN
    RAISE EXCEPTION 'OAK_EVENT_NOT_OPEN: Event is not open for registration.'
      USING ERRCODE = 'P0001';
  END IF;

  IF v_event.registration_closes_at_utc <= v_now_utc THEN
    RAISE EXCEPTION 'OAK_REGISTRATION_DEADLINE_PASSED: Event registration deadline has passed.'
      USING ERRCODE = 'P0001';
  END IF;

  IF NOT v_mod_found THEN
    RAISE EXCEPTION 'OAK_MODALITY_NOT_FOUND: Modality does not exist for this event.'
      USING ERRCODE = 'P0002';
  END IF;

  -- Require stages 2 and 3 complete (participant snapshot + regulation consent).
  PERFORM 1
     FROM public.registration_participants AS rp
    WHERE rp.registration_id = v_reg.id
    LIMIT 1;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'OAK_STAGE_INCOMPLETE: Participant data step must be completed first.'
      USING ERRCODE = '23514';
  END IF;

  PERFORM 1
     FROM public.consent_records AS cr
    WHERE cr.registration_id = v_reg.id
      AND cr.user_id = v_actor_id
      AND cr.purpose = 'EVENT_REGULATION_ACCEPTANCE'
      AND cr.granted = TRUE
    LIMIT 1;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'OAK_STAGE_INCOMPLETE: Event regulation acceptance is required.'
      USING ERRCODE = '23514';
  END IF;

  IF v_reg.status = 'DRAFT' THEN
    IF NOT v_tier_found THEN
      RAISE EXCEPTION 'OAK_NO_ACTIVE_PRICE_TIER: Modality has no active price tier with remaining quota.'
        USING ERRCODE = 'P0001';
    END IF;

    IF v_tier.total_cents > 0 THEN
      RAISE EXCEPTION 'OAK_PAYMENT_REQUIRED: Active tier requires verified payment confirmation.'
        USING ERRCODE = '23514';
    END IF;

    IF v_tier.id <> v_reg.price_tier_id
      OR v_tier.amount_cents <> v_reg.unit_amount_cents
      OR v_tier.management_fee_cents <> v_reg.fee_cents
      OR v_tier.total_cents <> v_reg.total_cents
      OR v_tier.currency <> v_reg.currency
    THEN
      RAISE EXCEPTION 'OAK_PRICE_TIER_CHANGED: Active price tier changed since draft creation.'
        USING ERRCODE = 'P0001';
    END IF;

    PERFORM 1
       FROM public.registrations AS r
      WHERE r.user_id = v_actor_id
        AND r.event_modality_id = v_mod.id
        AND r.status IN ('PENDING_PAYMENT', 'CONFIRMED')
        AND r.id <> v_reg.id
      LIMIT 1;
    IF FOUND THEN
      RAISE EXCEPTION 'OAK_DUPLICATE_ACTIVE_REGISTRATION: Actor already has an active registration for this modality.'
        USING ERRCODE = '23505';
    END IF;

    IF v_mod.reserved_count >= v_mod.capacity_limit THEN
      RAISE EXCEPTION 'OAK_CAPACITY_EXHAUSTED: Modality has no remaining capacity.'
        USING ERRCODE = 'P0001';
    END IF;

    UPDATE public.event_modalities AS em
       SET reserved_count = em.reserved_count + 1,
           updated_at_utc = v_now_utc
     WHERE em.id = v_mod.id;

    v_slot_consumed := TRUE;
  ELSE
    -- PENDING_PAYMENT with total_cents = 0 already holds one slot; do not double-increment.
    IF NOT v_tier_found
      OR v_tier.currency <> 'EUR'
      OR v_tier.valid_from_utc > v_now_utc
      OR v_now_utc > v_tier.valid_until_utc
    THEN
      RAISE EXCEPTION 'OAK_NO_ACTIVE_PRICE_TIER: Registration price tier is no longer active.'
        USING ERRCODE = 'P0001';
    END IF;

    IF v_tier.total_cents > 0 THEN
      RAISE EXCEPTION 'OAK_PAYMENT_REQUIRED: Registration tier requires verified payment confirmation.'
        USING ERRCODE = '23514';
    END IF;

    PERFORM 1
       FROM public.registrations AS r
      WHERE r.user_id = v_actor_id
        AND r.event_modality_id = v_mod.id
        AND r.status IN ('PENDING_PAYMENT', 'CONFIRMED')
        AND r.id <> v_reg.id
      LIMIT 1;
    IF FOUND THEN
      RAISE EXCEPTION 'OAK_DUPLICATE_ACTIVE_REGISTRATION: Actor already has an active registration for this modality.'
        USING ERRCODE = '23505';
    END IF;

    v_slot_consumed := FALSE;
  END IF;

  -- Save/restore request.jwt.claims around guarded UPDATE and outbox INSERT.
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
       SET status = 'CONFIRMED',
           reserved_until_utc = NULL,
           confirmed_at_utc = v_now_utc,
           updated_at_utc = v_now_utc
     WHERE r.id = v_reg.id
       AND r.user_id = v_actor_id
       AND r.status IN ('DRAFT', 'PENDING_PAYMENT')
     RETURNING r.*
       INTO v_updated;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'OAK_CONCURRENT_MODIFICATION: Registration changed concurrently.'
        USING ERRCODE = '40001';
    END IF;

    -- Enqueue idempotent confirmation outbox record BEFORE restoring temporary claims.
    INSERT INTO public.communication_logs (
      idempotency_key,
      registration_id,
      event_id,
      recipient_user_id,
      communication_type,
      provider,
      status,
      template_version,
      created_at_utc
    )
    VALUES (
      'confirm:' || v_reg.id::text,
      v_reg.id,
      v_reg.event_id,
      v_actor_id,
      'REGISTRATION_CONFIRMATION',
      'resend_sandbox',
      'PENDING',
      'confirm-es-v1.0.0',
      v_now_utc
    )
    ON CONFLICT (idempotency_key) DO NOTHING;

    GET DIAGNOSTICS v_outbox_rows = ROW_COUNT;

    PERFORM set_config('request.jwt.claims', COALESCE(v_prev_claims, ''), true);
  EXCEPTION WHEN OTHERS THEN
    PERFORM set_config('request.jwt.claims', COALESCE(v_prev_claims, ''), true);
    RAISE;
  END;

  id := v_updated.id;
  registration_code := v_updated.registration_code;
  user_id := v_updated.user_id;
  event_id := v_updated.event_id;
  event_modality_id := v_updated.event_modality_id;
  price_tier_id := v_updated.price_tier_id;
  previous_status := v_reg.status;
  status := v_updated.status;
  unit_amount_cents := v_updated.unit_amount_cents;
  fee_cents := v_updated.fee_cents;
  total_cents := v_updated.total_cents;
  currency := v_updated.currency;
  draft_expires_at_utc := v_updated.draft_expires_at_utc;
  reserved_until_utc := v_updated.reserved_until_utc;
  confirmed_at_utc := v_updated.confirmed_at_utc;
  updated_at_utc := v_updated.updated_at_utc;
  already_confirmed := FALSE;
  slot_consumed := v_slot_consumed;
  outbox_enqueued := (v_outbox_rows > 0);
  RETURN NEXT;
END;
$$;

-- =============================================================================
-- 3. Worker-Only Expired Hold Release RPC (REVOKED from authenticated/anon/runtime)
-- =============================================================================

CREATE OR REPLACE FUNCTION public.oak_release_expired_pending_registration(
  p_registration_id UUID,
  p_correlation_id UUID DEFAULT NULL
)
RETURNS TABLE (
  id UUID,
  user_id UUID,
  event_id UUID,
  event_modality_id UUID,
  status TEXT,
  reserved_until_utc TIMESTAMPTZ,
  draft_expires_at_utc TIMESTAMPTZ,
  released BOOLEAN,
  failed_payments_count INTEGER,
  updated_at_utc TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_now_utc TIMESTAMPTZ := timezone('utc', now());
  v_draft_ttl CONSTANT INTERVAL := INTERVAL '7 days';
  v_peek RECORD;
  v_locked_mod RECORD;
  v_mod RECORD;
  v_mod_found BOOLEAN := FALSE;
  v_reg RECORD;
  v_updated RECORD;
  v_failed_payments INTEGER := 0;
  v_effective_correlation_id UUID;
BEGIN
  IF p_registration_id IS NULL THEN
    RAISE EXCEPTION 'OAK_INVALID_ARGUMENT: registration_id is required.'
      USING ERRCODE = '22023';
  END IF;

  -- Defense-in-depth on worker-only RPC (also REVOKED from authenticated/anon/oak_app_runtime).
  IF NOT public.oak_is_privileged_system_scope(ARRAY['SYSTEM_COMPENSATION']::text[]) THEN
    RAISE EXCEPTION 'OAK_FORBIDDEN: Worker SYSTEM_COMPENSATION scope is required.'
      USING ERRCODE = '42501';
  END IF;

  SELECT r.id,
         r.user_id,
         r.event_id,
         r.event_modality_id,
         r.price_tier_id
    INTO v_peek
    FROM public.registrations AS r
   WHERE r.id = p_registration_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'OAK_REGISTRATION_NOT_FOUND: Registration does not exist.'
      USING ERRCODE = 'P0002';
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
    SELECT em.id, em.event_id, em.capacity_limit, em.reserved_count
      FROM public.event_modalities AS em
     WHERE em.event_id = v_peek.event_id
       AND em.id = v_peek.event_modality_id
     ORDER BY em.id ASC
       FOR UPDATE
  LOOP
    v_mod := v_locked_mod;
    v_mod_found := TRUE;
  END LOOP;

  -- Canonical Lock 3: price_tiers (FOR SHARE OF pt).
  PERFORM 1
     FROM public.price_tiers AS pt
    WHERE pt.id = v_peek.price_tier_id
      FOR SHARE OF pt;

  -- Canonical Lock 4: registrations (FOR UPDATE).
  SELECT r.*
    INTO v_reg
    FROM public.registrations AS r
   WHERE r.id = p_registration_id
     FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'OAK_REGISTRATION_NOT_FOUND: Registration does not exist.'
      USING ERRCODE = 'P0002';
  END IF;

  IF v_reg.event_id <> v_peek.event_id
    OR v_reg.event_modality_id <> v_peek.event_modality_id
    OR v_reg.price_tier_id <> v_peek.price_tier_id
  THEN
    RAISE EXCEPTION 'OAK_CONCURRENT_MODIFICATION: Registration changed concurrently; retry request.'
      USING ERRCODE = '40001';
  END IF;

  -- Idempotent no-op if no longer PENDING_PAYMENT or hold is still active.
  IF v_reg.status <> 'PENDING_PAYMENT'
    OR v_reg.reserved_until_utc IS NULL
    OR v_reg.reserved_until_utc > v_now_utc
  THEN
    id := v_reg.id;
    user_id := v_reg.user_id;
    event_id := v_reg.event_id;
    event_modality_id := v_reg.event_modality_id;
    status := v_reg.status;
    reserved_until_utc := v_reg.reserved_until_utc;
    draft_expires_at_utc := v_reg.draft_expires_at_utc;
    released := FALSE;
    failed_payments_count := 0;
    updated_at_utc := v_reg.updated_at_utc;
    RETURN NEXT;
    RETURN;
  END IF;

  -- Canonical Lock 5: payments (FOR UPDATE ORDER BY id ASC).
  PERFORM 1
     FROM public.payments AS p
    WHERE p.registration_id = v_reg.id
    ORDER BY p.id ASC
      FOR UPDATE;

  PERFORM 1
     FROM public.payments AS p
    WHERE p.registration_id = v_reg.id
      AND p.status IN ('SUCCEEDED', 'REFUNDED')
    LIMIT 1;
  IF FOUND THEN
    RAISE EXCEPTION 'OAK_PAYMENT_ALREADY_SETTLED: Cannot release a registration with a settled payment.'
      USING ERRCODE = '23514';
  END IF;

  PERFORM 1
     FROM public.registrations AS r
    WHERE r.user_id = v_reg.user_id
      AND r.event_modality_id = v_reg.event_modality_id
      AND r.status = 'DRAFT'
      AND r.id <> v_reg.id
    LIMIT 1;
  IF FOUND THEN
    RAISE EXCEPTION 'OAK_DUPLICATE_DRAFT_MODALITY: Another draft already exists for this modality.'
      USING ERRCODE = '23505';
  END IF;

  IF NOT v_mod_found OR v_mod.reserved_count <= 0 THEN
    RAISE EXCEPTION 'OAK_CAPACITY_UNDERFLOW: Modality reserved_count cannot become negative.'
      USING ERRCODE = '23514';
  END IF;

  UPDATE public.payments AS p
     SET status = 'FAILED'
   WHERE p.registration_id = v_reg.id
     AND p.status IN ('CREATED', 'REQUIRES_ACTION');
  GET DIAGNOSTICS v_failed_payments = ROW_COUNT;

  UPDATE public.event_modalities AS em
     SET reserved_count = em.reserved_count - 1,
         updated_at_utc = v_now_utc
   WHERE em.id = v_mod.id;

  UPDATE public.registrations AS r
     SET status = 'DRAFT',
         reserved_until_utc = NULL,
         draft_expires_at_utc = v_now_utc + v_draft_ttl,
         updated_at_utc = v_now_utc
   WHERE r.id = v_reg.id
     AND r.status = 'PENDING_PAYMENT'
   RETURNING r.*
     INTO v_updated;

  v_effective_correlation_id := COALESCE(p_correlation_id, gen_random_uuid());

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
  VALUES (
    v_now_utc,
    v_effective_correlation_id,
    NULL,
    'SYSTEM_COMPENSATION',
    NULL,
    'REGISTRATION_RESERVATION_RELEASED',
    'Registration',
    v_reg.id,
    'Liberación automática de plaza reservada tras expirar el plazo de 15 minutos.',
    jsonb_build_object(
      'flow', 'registration_hold_ttl_15m_worker',
      'previousStatus', 'PENDING_PAYMENT',
      'newStatus', 'DRAFT',
      'releasedSlot', TRUE,
      'failedPaymentsCount', v_failed_payments
    )
  );

  id := v_updated.id;
  user_id := v_updated.user_id;
  event_id := v_updated.event_id;
  event_modality_id := v_updated.event_modality_id;
  status := v_updated.status;
  reserved_until_utc := v_updated.reserved_until_utc;
  draft_expires_at_utc := v_updated.draft_expires_at_utc;
  released := TRUE;
  failed_payments_count := v_failed_payments;
  updated_at_utc := v_updated.updated_at_utc;
  RETURN NEXT;
END;
$$;

-- =============================================================================
-- 4. Authenticated Self-Only Expired Hold Release RPC (user_id = oak_actor_user_id())
-- =============================================================================

CREATE OR REPLACE FUNCTION public.oak_release_own_expired_pending_registration(
  p_registration_id UUID
)
RETURNS TABLE (
  id UUID,
  user_id UUID,
  event_id UUID,
  event_modality_id UUID,
  status TEXT,
  reserved_until_utc TIMESTAMPTZ,
  draft_expires_at_utc TIMESTAMPTZ,
  released BOOLEAN,
  failed_payments_count INTEGER,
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
  v_mod RECORD;
  v_mod_found BOOLEAN := FALSE;
  v_reg RECORD;
  v_updated RECORD;
  v_failed_payments INTEGER := 0;
  v_prev_claims TEXT;
BEGIN
  IF p_registration_id IS NULL THEN
    RAISE EXCEPTION 'OAK_INVALID_ARGUMENT: registration_id is required.'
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
    RAISE EXCEPTION 'OAK_FORBIDDEN: Actor is not authorized to release this registration hold.'
      USING ERRCODE = '42501';
  END IF;

  -- Unlocked peek + strict ownership check.
  SELECT r.id,
         r.user_id,
         r.event_id,
         r.event_modality_id,
         r.price_tier_id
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
    SELECT em.id, em.event_id, em.capacity_limit, em.reserved_count
      FROM public.event_modalities AS em
     WHERE em.event_id = v_peek.event_id
       AND em.id = v_peek.event_modality_id
     ORDER BY em.id ASC
       FOR UPDATE
  LOOP
    v_mod := v_locked_mod;
    v_mod_found := TRUE;
  END LOOP;

  -- Canonical Lock 3: price_tiers (FOR SHARE OF pt).
  PERFORM 1
     FROM public.price_tiers AS pt
    WHERE pt.id = v_peek.price_tier_id
      FOR SHARE OF pt;

  -- Canonical Lock 4: registrations (FOR UPDATE) + re-verify ownership/peek.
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
  THEN
    RAISE EXCEPTION 'OAK_CONCURRENT_MODIFICATION: Registration changed concurrently; retry request.'
      USING ERRCODE = '40001';
  END IF;

  -- Idempotent no-op if no longer PENDING_PAYMENT or hold is still active.
  IF v_reg.status <> 'PENDING_PAYMENT'
    OR v_reg.reserved_until_utc IS NULL
    OR v_reg.reserved_until_utc > v_now_utc
  THEN
    id := v_reg.id;
    user_id := v_reg.user_id;
    event_id := v_reg.event_id;
    event_modality_id := v_reg.event_modality_id;
    status := v_reg.status;
    reserved_until_utc := v_reg.reserved_until_utc;
    draft_expires_at_utc := v_reg.draft_expires_at_utc;
    released := FALSE;
    failed_payments_count := 0;
    updated_at_utc := v_reg.updated_at_utc;
    RETURN NEXT;
    RETURN;
  END IF;

  -- Canonical Lock 5: payments (FOR UPDATE ORDER BY id ASC).
  PERFORM 1
     FROM public.payments AS p
    WHERE p.registration_id = v_reg.id
    ORDER BY p.id ASC
      FOR UPDATE;

  PERFORM 1
     FROM public.payments AS p
    WHERE p.registration_id = v_reg.id
      AND p.status IN ('SUCCEEDED', 'REFUNDED')
    LIMIT 1;
  IF FOUND THEN
    RAISE EXCEPTION 'OAK_PAYMENT_ALREADY_SETTLED: Cannot release a registration with a settled payment.'
      USING ERRCODE = '23514';
  END IF;

  PERFORM 1
     FROM public.registrations AS r
    WHERE r.user_id = v_actor_id
      AND r.event_modality_id = v_reg.event_modality_id
      AND r.status = 'DRAFT'
      AND r.id <> v_reg.id
    LIMIT 1;
  IF FOUND THEN
    RAISE EXCEPTION 'OAK_DUPLICATE_DRAFT_MODALITY: Another draft already exists for this modality.'
      USING ERRCODE = '23505';
  END IF;

  IF NOT v_mod_found OR v_mod.reserved_count <= 0 THEN
    RAISE EXCEPTION 'OAK_CAPACITY_UNDERFLOW: Modality reserved_count cannot become negative.'
      USING ERRCODE = '23514';
  END IF;

  UPDATE public.payments AS p
     SET status = 'FAILED'
   WHERE p.registration_id = v_reg.id
     AND p.status IN ('CREATED', 'REQUIRES_ACTION');
  GET DIAGNOSTICS v_failed_payments = ROW_COUNT;

  UPDATE public.event_modalities AS em
     SET reserved_count = em.reserved_count - 1,
         updated_at_utc = v_now_utc
   WHERE em.id = v_mod.id;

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
       INTO v_updated;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'OAK_CONCURRENT_MODIFICATION: Pending registration changed concurrently.'
        USING ERRCODE = '40001';
    END IF;

    PERFORM set_config('request.jwt.claims', COALESCE(v_prev_claims, ''), true);
  EXCEPTION WHEN OTHERS THEN
    PERFORM set_config('request.jwt.claims', COALESCE(v_prev_claims, ''), true);
    RAISE;
  END;

  id := v_updated.id;
  user_id := v_updated.user_id;
  event_id := v_updated.event_id;
  event_modality_id := v_updated.event_modality_id;
  status := v_updated.status;
  reserved_until_utc := v_updated.reserved_until_utc;
  draft_expires_at_utc := v_updated.draft_expires_at_utc;
  released := TRUE;
  failed_payments_count := v_failed_payments;
  updated_at_utc := v_updated.updated_at_utc;
  RETURN NEXT;
END;
$$;

-- =============================================================================
-- 5. Atomic Cancel Registration RPC (D1-08: DRAFT, PENDING_PAYMENT, free CONFIRMED)
-- =============================================================================

CREATE OR REPLACE FUNCTION public.oak_cancel_registration(
  p_registration_id UUID
)
RETURNS TABLE (
  id UUID,
  user_id UUID,
  event_id UUID,
  event_modality_id UUID,
  price_tier_id UUID,
  previous_status TEXT,
  status TEXT,
  released_slot BOOLEAN,
  failed_payments_count INTEGER,
  updated_at_utc TIMESTAMPTZ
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
  v_locked_mod RECORD;
  v_mod RECORD;
  v_mod_found BOOLEAN := FALSE;
  v_reg RECORD;
  v_updated RECORD;
  v_released_slot BOOLEAN := FALSE;
  v_failed_payments INTEGER := 0;
  v_prev_claims TEXT;
BEGIN
  IF p_registration_id IS NULL THEN
    RAISE EXCEPTION 'OAK_INVALID_ARGUMENT: registration_id is required.'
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
    RAISE EXCEPTION 'OAK_FORBIDDEN: Actor is not authorized to cancel this registration.'
      USING ERRCODE = '42501';
  END IF;

  -- Unlocked peek + strict ownership check.
  SELECT r.id,
         r.user_id,
         r.event_id,
         r.event_modality_id,
         r.price_tier_id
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
         o.status AS org_status
    INTO v_event
    FROM public.events AS e
    JOIN public.organizations AS o
      ON o.id = e.organization_id
   WHERE e.id = v_peek.event_id
     FOR SHARE OF e, o;

  -- Canonical Lock 2: event_modalities (FOR UPDATE ORDER BY id ASC).
  FOR v_locked_mod IN
    SELECT em.id, em.event_id, em.capacity_limit, em.reserved_count
      FROM public.event_modalities AS em
     WHERE em.event_id = v_peek.event_id
       AND em.id = v_peek.event_modality_id
     ORDER BY em.id ASC
       FOR UPDATE
  LOOP
    v_mod := v_locked_mod;
    v_mod_found := TRUE;
  END LOOP;

  -- Canonical Lock 3: price_tiers (FOR SHARE OF pt).
  PERFORM 1
     FROM public.price_tiers AS pt
    WHERE pt.id = v_peek.price_tier_id
      FOR SHARE OF pt;

  -- Canonical Lock 4: registrations (FOR UPDATE) + re-verify ownership/peek.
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
  THEN
    RAISE EXCEPTION 'OAK_CONCURRENT_MODIFICATION: Registration changed concurrently; retry request.'
      USING ERRCODE = '40001';
  END IF;

  IF v_reg.status IN ('CANCELLED', 'REFUNDED') THEN
    RAISE EXCEPTION 'OAK_TERMINAL_OR_INVALID_TRANSITION: Registration is already in a terminal state.'
      USING ERRCODE = '23514';
  END IF;

  -- Canonical Lock 5: payments (FOR UPDATE ORDER BY id ASC).
  PERFORM 1
     FROM public.payments AS p
    WHERE p.registration_id = v_reg.id
    ORDER BY p.id ASC
      FOR UPDATE;

  IF v_reg.status = 'DRAFT' THEN
    v_released_slot := FALSE;
    v_failed_payments := 0;
  ELSIF v_reg.status = 'PENDING_PAYMENT' THEN
    PERFORM 1
       FROM public.payments AS p
      WHERE p.registration_id = v_reg.id
        AND p.status IN ('SUCCEEDED', 'REFUNDED')
      LIMIT 1;
    IF FOUND THEN
      RAISE EXCEPTION 'OAK_PAID_CANCEL_REQUIRES_REFUND: Paid registration requires refund flow.'
        USING ERRCODE = '23514';
    END IF;

    IF NOT v_mod_found OR v_mod.reserved_count <= 0 THEN
      RAISE EXCEPTION 'OAK_CAPACITY_UNDERFLOW: Modality reserved_count cannot become negative.'
        USING ERRCODE = '23514';
    END IF;

    UPDATE public.payments AS p
       SET status = 'FAILED'
     WHERE p.registration_id = v_reg.id
       AND p.status IN ('CREATED', 'REQUIRES_ACTION');
    GET DIAGNOSTICS v_failed_payments = ROW_COUNT;

    UPDATE public.event_modalities AS em
       SET reserved_count = em.reserved_count - 1,
           updated_at_utc = v_now_utc
     WHERE em.id = v_mod.id;

    v_released_slot := TRUE;
  ELSIF v_reg.status = 'CONFIRMED' THEN
    IF v_reg.total_cents > 0 THEN
      RAISE EXCEPTION 'OAK_PAID_CANCEL_REQUIRES_REFUND: Paid confirmed registration requires refund flow (D1-08).'
        USING ERRCODE = '23514';
    END IF;

    PERFORM 1
       FROM public.payments AS p
      WHERE p.registration_id = v_reg.id
        AND p.status IN ('SUCCEEDED', 'REFUNDED')
      LIMIT 1;
    IF FOUND THEN
      RAISE EXCEPTION 'OAK_PAID_CANCEL_REQUIRES_REFUND: Registration with settled payment requires refund flow.'
        USING ERRCODE = '23514';
    END IF;

    IF v_event.event_status = 'COMPLETED' THEN
      RAISE EXCEPTION 'OAK_TERMINAL_OR_INVALID_TRANSITION: Cannot cancel a confirmed registration of a completed event.'
        USING ERRCODE = '23514';
    END IF;

    IF NOT v_mod_found OR v_mod.reserved_count <= 0 THEN
      RAISE EXCEPTION 'OAK_CAPACITY_UNDERFLOW: Modality reserved_count cannot become negative.'
        USING ERRCODE = '23514';
    END IF;

    UPDATE public.event_modalities AS em
       SET reserved_count = em.reserved_count - 1,
           updated_at_utc = v_now_utc
     WHERE em.id = v_mod.id;

    v_released_slot := TRUE;
  ELSE
    RAISE EXCEPTION 'OAK_TERMINAL_OR_INVALID_TRANSITION: Invalid registration state for cancellation.'
      USING ERRCODE = '23514';
  END IF;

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
       SET status = 'CANCELLED',
           reserved_until_utc = NULL,
           updated_at_utc = v_now_utc
     WHERE r.id = v_reg.id
       AND r.user_id = v_actor_id
       AND r.status = v_reg.status
     RETURNING r.*
       INTO v_updated;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'OAK_CONCURRENT_MODIFICATION: Registration changed concurrently.'
        USING ERRCODE = '40001';
    END IF;

    PERFORM set_config('request.jwt.claims', COALESCE(v_prev_claims, ''), true);
  EXCEPTION WHEN OTHERS THEN
    PERFORM set_config('request.jwt.claims', COALESCE(v_prev_claims, ''), true);
    RAISE;
  END;

  id := v_updated.id;
  user_id := v_updated.user_id;
  event_id := v_updated.event_id;
  event_modality_id := v_updated.event_modality_id;
  price_tier_id := v_updated.price_tier_id;
  previous_status := v_reg.status;
  status := v_updated.status;
  released_slot := v_released_slot;
  failed_payments_count := v_failed_payments;
  updated_at_utc := v_updated.updated_at_utc;
  RETURN NEXT;
END;
$$;

-- =============================================================================
-- 6. Strict Least-Privilege Execute Grants & Revocations
-- =============================================================================

REVOKE ALL ON FUNCTION public.oak_reserve_registration_slot(UUID, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.oak_confirm_free_registration(UUID, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.oak_release_expired_pending_registration(UUID, UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.oak_release_own_expired_pending_registration(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.oak_cancel_registration(UUID) FROM PUBLIC, anon;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'oak_app_runtime') THEN
    REVOKE ALL ON FUNCTION public.oak_reserve_registration_slot(UUID, UUID) FROM oak_app_runtime;
    REVOKE ALL ON FUNCTION public.oak_confirm_free_registration(UUID, UUID) FROM oak_app_runtime;
    REVOKE ALL ON FUNCTION public.oak_release_expired_pending_registration(UUID, UUID) FROM oak_app_runtime;
    REVOKE ALL ON FUNCTION public.oak_release_own_expired_pending_registration(UUID) FROM oak_app_runtime;
    REVOKE ALL ON FUNCTION public.oak_cancel_registration(UUID) FROM oak_app_runtime;
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    GRANT EXECUTE ON FUNCTION public.oak_release_expired_pending_registration(UUID, UUID) TO service_role;
  END IF;
END
$$;

GRANT EXECUTE ON FUNCTION public.oak_reserve_registration_slot(UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.oak_confirm_free_registration(UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.oak_release_own_expired_pending_registration(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.oak_cancel_registration(UUID) TO authenticated;
