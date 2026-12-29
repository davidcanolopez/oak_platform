-- OAK V1 Additive Forward-Only Migration: Active Price Tier RPC & Anti-Deadlock Modality RPC (P4-003 / AMB-P403-01)
-- Forward-only: DO NOT modify 20261217000001_initial_schema.sql,
-- 20261219000001_rls_hardening.sql, 20261220000001_catalog_non_draft_rls.sql,
-- 20261227000001_draft_modality_rpc.sql, or public.oak_guard_registrations_update().
--
-- Purpose:
--   1. Provides public.oak_select_active_price_tier(UUID) as a read-only
--      SECURITY DEFINER RPC that resolves the deterministic active EUR price tier
--      using server UTC clock and aggregate PENDING_PAYMENT/CONFIRMED counts
--      against PriceTier.max_quantity (DRAFT never consumes tier quota),
--      returning zero PII and zero individual registration rows.
--   2. Replaces public.oak_change_draft_modality(UUID, UUID) with identical
--      2-arg signature and RETURNS TABLE to enforce:
--        - Canonical anti-deadlock lock order:
--          unlocked peek -> events/organizations (FOR SHARE)
--          -> event_modalities (FOR SHARE, ORDER BY id ASC)
--          -> price_tiers (FOR SHARE)
--          -> registrations (FOR UPDATE) + concurrent modification guard.
--        - Identical PriceTier.max_quantity filtering (active_count < max_quantity).
--        - Strict request.jwt.claims save/restore on both normal and exception paths.

SET lock_timeout = '5s';
SET statement_timeout = '30s';

-- =============================================================================
-- 1. Active Price Tier Resolution RPC (SECURITY DEFINER, 0 PII)
-- =============================================================================

CREATE OR REPLACE FUNCTION public.oak_select_active_price_tier(
  p_event_modality_id UUID
)
RETURNS TABLE (
  id UUID,
  event_modality_id UUID,
  label TEXT,
  amount_cents INTEGER,
  management_fee_cents INTEGER,
  total_cents INTEGER,
  currency TEXT,
  valid_from_utc TIMESTAMPTZ,
  valid_until_utc TIMESTAMPTZ,
  max_quantity INTEGER,
  active_count INTEGER,
  remaining_quantity INTEGER
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_now_utc TIMESTAMPTZ := timezone('utc', now());
  v_actor_id UUID;
  v_platform_role TEXT;
  v_deleted_at_utc TIMESTAMPTZ;
BEGIN
  -- 1. Reject NULL argument fail-closed.
  IF p_event_modality_id IS NULL THEN
    RAISE EXCEPTION 'OAK_INVALID_ARGUMENT: event_modality_id is required.'
      USING ERRCODE = '22023';
  END IF;

  -- 2. Resolve authenticated caller identity (fail-closed).
  v_actor_id := public.oak_actor_user_id();
  IF v_actor_id IS NULL THEN
    RAISE EXCEPTION 'OAK_UNAUTHORIZED: Authenticated actor is required.'
      USING ERRCODE = '42501';
  END IF;

  SELECT u.platform_role, u.deleted_at_utc
    INTO v_platform_role, v_deleted_at_utc
    FROM public.users AS u
   WHERE u.id = v_actor_id;

  -- Note: ORG_OWNER/ORG_MANAGER/ORG_VIEWER also carry platform_role = 'ATHLETE' in OAK;
  -- only ADMIN (or missing / soft-deleted user) is denied here.
  IF NOT FOUND OR v_deleted_at_utc IS NOT NULL OR v_platform_role <> 'ATHLETE' THEN
    RAISE EXCEPTION 'OAK_FORBIDDEN: Actor is not authorized to query active price tiers.'
      USING ERRCODE = '42501';
  END IF;

  -- 3. Return the single deterministic active EUR tier with remaining quota.
  --    Aggregate counts only: 0 PII, 0 individual registration rows.
  --    DRAFT, CANCELLED and REFUNDED rows never consume PriceTier.max_quantity.
  RETURN QUERY
  SELECT
    pt.id,
    pt.event_modality_id,
    pt.label,
    pt.amount_cents,
    pt.management_fee_cents,
    pt.total_cents,
    pt.currency,
    pt.valid_from_utc,
    pt.valid_until_utc,
    pt.max_quantity,
    tier_usage.active_count,
    (pt.max_quantity - tier_usage.active_count)::INTEGER AS remaining_quantity
  FROM public.price_tiers AS pt
  JOIN public.event_modalities AS em
    ON em.id = pt.event_modality_id
  CROSS JOIN LATERAL (
    SELECT COUNT(*)::INTEGER AS active_count
      FROM public.registrations AS r
     WHERE r.price_tier_id = pt.id
       AND r.status IN ('PENDING_PAYMENT', 'CONFIRMED')
  ) AS tier_usage
  WHERE pt.event_modality_id = p_event_modality_id
    AND pt.currency = 'EUR'
    AND pt.valid_from_utc <= v_now_utc
    AND v_now_utc <= pt.valid_until_utc
    AND public.oak_can_read_event(em.event_id)
    AND tier_usage.active_count < pt.max_quantity
  ORDER BY pt.total_cents ASC, pt.valid_from_utc ASC, pt.id ASC
  LIMIT 1;
END;
$$;

REVOKE ALL ON FUNCTION public.oak_select_active_price_tier(UUID) FROM PUBLIC, anon;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'oak_app_runtime') THEN
    REVOKE ALL ON FUNCTION public.oak_select_active_price_tier(UUID) FROM oak_app_runtime;
  END IF;
END
$$;

GRANT EXECUTE ON FUNCTION public.oak_select_active_price_tier(UUID) TO authenticated;

-- =============================================================================
-- 2. Atomic Draft Modality Change RPC (anti-deadlock lock order + max_quantity)
-- =============================================================================

CREATE OR REPLACE FUNCTION public.oak_change_draft_modality(
  p_registration_id UUID,
  p_new_event_modality_id UUID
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
  created_at_utc TIMESTAMPTZ,
  updated_at_utc TIMESTAMPTZ,
  previous_event_modality_id UUID,
  previous_price_tier_id UUID,
  previous_unit_amount_cents INTEGER,
  previous_fee_cents INTEGER,
  previous_total_cents INTEGER,
  changed BOOLEAN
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
  v_reg RECORD;
  v_event RECORD;
  v_locked_mod RECORD;
  v_mod RECORD;
  v_target_mod_found BOOLEAN := FALSE;
  v_tier RECORD;
  v_updated RECORD;
  v_prev_claims TEXT;
BEGIN
  -- 1. Reject NULL parameters fail-closed.
  IF p_registration_id IS NULL OR p_new_event_modality_id IS NULL THEN
    RAISE EXCEPTION 'OAK_INVALID_ARGUMENT: registration_id and new_event_modality_id are required.'
      USING ERRCODE = '22023';
  END IF;

  -- 2. Resolve caller identity BEFORE touching request.jwt.claims.
  v_actor_id := public.oak_actor_user_id();
  IF v_actor_id IS NULL THEN
    RAISE EXCEPTION 'OAK_UNAUTHORIZED: Authenticated actor is required.'
      USING ERRCODE = '42501';
  END IF;

  SELECT u.platform_role, u.deleted_at_utc
    INTO v_platform_role, v_deleted_at_utc
    FROM public.users AS u
   WHERE u.id = v_actor_id;

  -- Note: ORG_OWNER/ORG_MANAGER/ORG_VIEWER also carry platform_role = 'ATHLETE' in OAK;
  -- only ADMIN (or missing / soft-deleted user) is denied here.
  IF NOT FOUND OR v_deleted_at_utc IS NOT NULL OR v_platform_role <> 'ATHLETE' THEN
    RAISE EXCEPTION 'OAK_FORBIDDEN: Actor is not authorized to change draft modality.'
      USING ERRCODE = '42501';
  END IF;

  -- 3. Unlocked initial peek for ownership/state pre-checks (no registrations lock yet).
  SELECT r.id,
         r.user_id,
         r.event_id,
         r.event_modality_id,
         r.status,
         r.draft_expires_at_utc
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

  IF v_peek.status <> 'DRAFT' THEN
    RAISE EXCEPTION 'OAK_REGISTRATION_NOT_DRAFT: Only DRAFT registrations may change modality.'
      USING ERRCODE = '23514';
  END IF;

  IF v_peek.draft_expires_at_utc IS NULL OR v_peek.draft_expires_at_utc <= v_now_utc THEN
    RAISE EXCEPTION 'OAK_REGISTRATION_DRAFT_EXPIRED: Draft registration has expired.'
      USING ERRCODE = 'P0001';
  END IF;

  -- 4. Canonical Lock 1: events & organizations (FOR SHARE).
  SELECT e.status AS event_status,
         e.registration_closes_at_utc,
         o.status AS org_status
    INTO v_event
    FROM public.events AS e
    JOIN public.organizations AS o
      ON o.id = e.organization_id
   WHERE e.id = v_peek.event_id
     FOR SHARE OF e, o;

  IF NOT FOUND OR v_event.org_status <> 'ACTIVE' OR v_event.event_status <> 'PUBLISHED' THEN
    RAISE EXCEPTION 'OAK_EVENT_NOT_OPEN: Event is not open for registration.'
      USING ERRCODE = 'P0001';
  END IF;

  IF v_event.registration_closes_at_utc <= v_now_utc THEN
    RAISE EXCEPTION 'OAK_REGISTRATION_DEADLINE_PASSED: Event registration deadline has passed.'
      USING ERRCODE = 'P0001';
  END IF;

  -- 5. Canonical Lock 2: event_modalities (FOR SHARE, ORDER BY id ASC for current and target).
  FOR v_locked_mod IN
    SELECT em.id, em.event_id, em.capacity_limit, em.reserved_count
      FROM public.event_modalities AS em
     WHERE em.event_id = v_peek.event_id
       AND em.id IN (v_peek.event_modality_id, p_new_event_modality_id)
     ORDER BY em.id ASC
       FOR SHARE
  LOOP
    IF v_locked_mod.id = p_new_event_modality_id THEN
      v_mod := v_locked_mod;
      v_target_mod_found := TRUE;
    END IF;
  END LOOP;

  IF NOT v_target_mod_found THEN
    RAISE EXCEPTION 'OAK_MODALITY_NOT_FOUND: Modality does not exist for this event.'
      USING ERRCODE = 'P0002';
  END IF;

  IF v_mod.reserved_count >= v_mod.capacity_limit THEN
    RAISE EXCEPTION 'OAK_CAPACITY_EXHAUSTED: Target modality has no remaining capacity.'
      USING ERRCODE = 'P0001';
  END IF;

  -- 6. Canonical Lock 3: active EUR price tier with max_quantity quota check (FOR SHARE OF pt).
  SELECT pt.id,
         pt.amount_cents,
         pt.management_fee_cents,
         pt.total_cents,
         pt.currency
    INTO v_tier
    FROM public.price_tiers AS pt
   WHERE pt.event_modality_id = v_mod.id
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

  IF NOT FOUND THEN
    RAISE EXCEPTION 'OAK_NO_ACTIVE_PRICE_TIER: Target modality has no active price tier.'
      USING ERRCODE = 'P0001';
  END IF;

  -- 7. Canonical Lock 4: registrations (FOR UPDATE) and re-verify peeked identity/modality.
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

  IF v_reg.status <> 'DRAFT' THEN
    RAISE EXCEPTION 'OAK_REGISTRATION_NOT_DRAFT: Only DRAFT registrations may change modality.'
      USING ERRCODE = '23514';
  END IF;

  IF v_reg.draft_expires_at_utc IS NULL OR v_reg.draft_expires_at_utc <= v_now_utc THEN
    RAISE EXCEPTION 'OAK_REGISTRATION_DRAFT_EXPIRED: Draft registration has expired.'
      USING ERRCODE = 'P0001';
  END IF;

  IF v_reg.event_id <> v_peek.event_id OR v_reg.event_modality_id <> v_peek.event_modality_id THEN
    RAISE EXCEPTION 'OAK_CONCURRENT_MODIFICATION: Registration changed concurrently; retry request.'
      USING ERRCODE = '40001';
  END IF;

  -- 8. Explicit unique conflict checks (fail-closed without DELETE).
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

  PERFORM 1
     FROM public.registrations AS r
    WHERE r.user_id = v_actor_id
      AND r.event_modality_id = v_mod.id
      AND r.status = 'DRAFT'
      AND r.id <> v_reg.id
    LIMIT 1;

  IF FOUND THEN
    RAISE EXCEPTION 'OAK_DUPLICATE_DRAFT_MODALITY: Actor already has another draft registration for this modality.'
      USING ERRCODE = '23505';
  END IF;

  -- Idempotent no-op when modality, active tier, amounts and currency are unchanged.
  IF v_reg.event_modality_id = v_mod.id
    AND v_reg.price_tier_id = v_tier.id
    AND v_reg.unit_amount_cents = v_tier.amount_cents
    AND v_reg.fee_cents = v_tier.management_fee_cents
    AND v_reg.total_cents = v_tier.total_cents
    AND v_reg.currency = v_tier.currency
  THEN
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
    created_at_utc := v_reg.created_at_utc;
    updated_at_utc := v_reg.updated_at_utc;
    previous_event_modality_id := v_reg.event_modality_id;
    previous_price_tier_id := v_reg.price_tier_id;
    previous_unit_amount_cents := v_reg.unit_amount_cents;
    previous_fee_cents := v_reg.fee_cents;
    previous_total_cents := v_reg.total_cents;
    changed := FALSE;
    RETURN NEXT;
    RETURN;
  END IF;

  -- 9. Save/restore request.jwt.claims strictly around the guarded UPDATE.
  v_prev_claims := current_setting('request.jwt.claims', true);

  BEGIN
    PERFORM set_config(
      'request.jwt.claims',
      json_build_object(
        'role', 'service_role',
        'scope', 'SYSTEM_COMPENSATION'
      )::text,
      true
    );

    UPDATE public.registrations AS r
       SET event_modality_id = v_mod.id,
           price_tier_id = v_tier.id,
           unit_amount_cents = v_tier.amount_cents,
           fee_cents = v_tier.management_fee_cents,
           total_cents = v_tier.total_cents,
           currency = v_tier.currency,
           updated_at_utc = v_now_utc
     WHERE r.id = v_reg.id
       AND r.user_id = v_actor_id
       AND r.status = 'DRAFT'
     RETURNING r.*
       INTO v_updated;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'OAK_REGISTRATION_NOT_DRAFT: Draft registration could not be updated.'
        USING ERRCODE = '23514';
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
  created_at_utc := v_updated.created_at_utc;
  updated_at_utc := v_updated.updated_at_utc;
  previous_event_modality_id := v_reg.event_modality_id;
  previous_price_tier_id := v_reg.price_tier_id;
  previous_unit_amount_cents := v_reg.unit_amount_cents;
  previous_fee_cents := v_reg.fee_cents;
  previous_total_cents := v_reg.total_cents;
  changed := TRUE;
  RETURN NEXT;
END;
$$;

-- 10. Least-privilege execute grants.
REVOKE ALL ON FUNCTION public.oak_change_draft_modality(UUID, UUID) FROM PUBLIC, anon;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'oak_app_runtime') THEN
    REVOKE ALL ON FUNCTION public.oak_change_draft_modality(UUID, UUID) FROM oak_app_runtime;
  END IF;
END
$$;

GRANT EXECUTE ON FUNCTION public.oak_change_draft_modality(UUID, UUID) TO authenticated;