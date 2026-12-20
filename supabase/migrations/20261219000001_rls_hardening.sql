-- OAK V1 Additive RLS Hardening & P2-002 Deferred Findings Closure (P2-006)
-- Forward-only migration: DO NOT modify 20261217000001_initial_schema.sql.
-- Remediations:
--   - P2-002 P2: Harden registrations_{insert_self_draft,update_self} + BEFORE UPDATE guard
--     and restrict registration_participants_{insert,update}_self to DRAFT registrations.
--   - P2-002 P3-1: Harden consent_records_insert_self to verify ownership of registration_id.
--   - P2-002 P3-2: Harden organization_memberships_update_owner + BEFORE UPDATE guard to block
--     direct INVITED/REVOKED -> ACTIVE transitions outside SYSTEM_COMPENSATION (acceptInvitation).
--
-- Schema column mapping note (registrations):
--   Actual columns in 20261217000001_initial_schema.sql are unit_amount_cents (organizer net base),
--   fee_cents (platform management fee), total_cents, currency, event_id, event_modality_id, user_id.

SET lock_timeout = '5s';
SET statement_timeout = '30s';

-- =============================================================================
-- 1. Spoof-Resistant Privileged System Scope Predicate (SECURITY INVOKER)
-- =============================================================================
-- Must remain SECURITY INVOKER so current_user reflects the exact caller role.
-- Even if anon/authenticated/oak_app_runtime forge request.jwt.claims, they are rejected.

CREATE OR REPLACE FUNCTION public.oak_is_privileged_system_scope(
  p_allowed_scopes TEXT[] DEFAULT ARRAY[
    'SYSTEM_COMPENSATION',
    'SYSTEM_WEBHOOK',
    'ADMIN_SUPPORT',
    'MIGRATION_OR_SEED'
  ]::text[]
)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  v_raw_claims TEXT;
  v_claims JSONB;
BEGIN
  IF current_user IN ('anon', 'authenticated', 'oak_app_runtime') THEN
    RETURN FALSE;
  END IF;

  v_raw_claims := nullif(current_setting('request.jwt.claims', true), '');
  IF v_raw_claims IS NULL THEN
    RETURN FALSE;
  END IF;

  BEGIN
    v_claims := v_raw_claims::jsonb;
  EXCEPTION WHEN invalid_text_representation OR data_exception THEN
    RETURN FALSE;
  END;

  RETURN COALESCE(
    (v_claims ->> 'role') = 'service_role'
      AND (v_claims ->> 'scope') = ANY (p_allowed_scopes),
    FALSE
  );
END;
$$;

REVOKE ALL ON FUNCTION public.oak_is_privileged_system_scope(TEXT[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.oak_is_privileged_system_scope(TEXT[]) TO authenticated;

-- =============================================================================
-- 2. P2-002 P2: Registrations & Registration Participants Hardening
-- =============================================================================

CREATE OR REPLACE FUNCTION public.oak_guard_registrations_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  v_new_tier_total_cents INTEGER;
  v_new_tier_currency TEXT;
BEGIN
  IF public.oak_is_privileged_system_scope(
    ARRAY['SYSTEM_COMPENSATION', 'SYSTEM_WEBHOOK', 'MIGRATION_OR_SEED']::text[]
  ) THEN
    RETURN NEW;
  END IF;

  IF OLD.status <> 'DRAFT' THEN
    RAISE EXCEPTION 'Only DRAFT registrations may be updated under RLS (P2-002 P2).'
      USING ERRCODE = '42501';
  END IF;

  IF NEW.id IS DISTINCT FROM OLD.id
    OR NEW.registration_code IS DISTINCT FROM OLD.registration_code
    OR NEW.user_id IS DISTINCT FROM OLD.user_id
    OR NEW.event_id IS DISTINCT FROM OLD.event_id
    OR NEW.event_modality_id IS DISTINCT FROM OLD.event_modality_id
    OR NEW.unit_amount_cents IS DISTINCT FROM OLD.unit_amount_cents
    OR NEW.fee_cents IS DISTINCT FROM OLD.fee_cents
    OR NEW.total_cents IS DISTINCT FROM OLD.total_cents
    OR NEW.currency IS DISTINCT FROM OLD.currency
    OR NEW.confirmed_at_utc IS DISTINCT FROM OLD.confirmed_at_utc
    OR NEW.reserved_until_utc IS DISTINCT FROM OLD.reserved_until_utc
    OR NEW.created_at_utc IS DISTINCT FROM OLD.created_at_utc
  THEN
    RAISE EXCEPTION 'Immutable registration identity, event, pricing, currency or settlement fields cannot be mutated under RLS (P2-002 P2).'
      USING ERRCODE = '42501';
  END IF;

  IF NEW.status NOT IN ('DRAFT', 'CANCELLED') THEN
    RAISE EXCEPTION 'Registration transition % -> % is forbidden under RLS; requires server payment/RPC flow (P2-002 P2).', OLD.status, NEW.status
      USING ERRCODE = '42501';
  END IF;

  IF NEW.price_tier_id IS DISTINCT FROM OLD.price_tier_id THEN
    SELECT pt.total_cents, pt.currency
      INTO v_new_tier_total_cents, v_new_tier_currency
      FROM public.price_tiers pt
     WHERE pt.id = NEW.price_tier_id
       AND pt.event_modality_id = NEW.event_modality_id;

    IF v_new_tier_total_cents IS NULL
      OR v_new_tier_total_cents > 0
      OR v_new_tier_currency IS DISTINCT FROM NEW.currency
      OR OLD.total_cents <> 0
    THEN
      RAISE EXCEPTION 'Selecting a paid or mismatched price_tier_id is forbidden under RLS (P2-002 P2).'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.oak_guard_registrations_update() FROM PUBLIC;

DROP TRIGGER IF EXISTS registrations_guard_update_trg ON public.registrations;
CREATE TRIGGER registrations_guard_update_trg
  BEFORE UPDATE ON public.registrations
  FOR EACH ROW
  EXECUTE FUNCTION public.oak_guard_registrations_update();

DROP POLICY IF EXISTS registrations_insert_self_draft ON public.registrations;
CREATE POLICY registrations_insert_self_draft
  ON public.registrations
  FOR INSERT
  TO authenticated
  WITH CHECK (
    user_id = public.oak_actor_user_id()
    AND status = 'DRAFT'
    AND confirmed_at_utc IS NULL
    AND reserved_until_utc IS NULL
    AND EXISTS (
      SELECT 1
      FROM public.events e
      JOIN public.event_modalities em
        ON em.id = registrations.event_modality_id
       AND em.event_id = e.id
      JOIN public.price_tiers pt
        ON pt.id = registrations.price_tier_id
       AND pt.event_modality_id = em.id
      WHERE e.id = registrations.event_id
        AND e.status = 'PUBLISHED'
        AND pt.amount_cents = registrations.unit_amount_cents
        AND pt.management_fee_cents = registrations.fee_cents
        AND pt.total_cents = registrations.total_cents
        AND pt.currency = registrations.currency
    )
  );

DROP POLICY IF EXISTS registrations_update_self ON public.registrations;
CREATE POLICY registrations_update_self
  ON public.registrations
  FOR UPDATE
  TO authenticated
  USING (
    user_id = public.oak_actor_user_id()
    AND status = 'DRAFT'
  )
  WITH CHECK (
    user_id = public.oak_actor_user_id()
    AND status IN ('DRAFT', 'CANCELLED')
    AND confirmed_at_utc IS NULL
    AND reserved_until_utc IS NULL
  );

DROP POLICY IF EXISTS registration_participants_insert_self ON public.registration_participants;
CREATE POLICY registration_participants_insert_self
  ON public.registration_participants
  FOR INSERT
  TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.registrations r
      WHERE r.id = registration_participants.registration_id
        AND r.user_id = public.oak_actor_user_id()
        AND r.status = 'DRAFT'
    )
  );

DROP POLICY IF EXISTS registration_participants_update_self ON public.registration_participants;
CREATE POLICY registration_participants_update_self
  ON public.registration_participants
  FOR UPDATE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.registrations r
      WHERE r.id = registration_participants.registration_id
        AND r.user_id = public.oak_actor_user_id()
        AND r.status = 'DRAFT'
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.registrations r
      WHERE r.id = registration_participants.registration_id
        AND r.user_id = public.oak_actor_user_id()
        AND r.status = 'DRAFT'
    )
  );

-- =============================================================================
-- 3. P2-002 P3-1: Consent Records Registration Ownership Hardening
-- =============================================================================

DROP POLICY IF EXISTS consent_records_insert_self ON public.consent_records;
CREATE POLICY consent_records_insert_self
  ON public.consent_records
  FOR INSERT
  TO authenticated
  WITH CHECK (
    user_id = public.oak_actor_user_id()
    AND actor_id = public.oak_actor_user_id()
    AND (
      registration_id IS NULL
      OR EXISTS (
        SELECT 1
        FROM public.registrations r
        WHERE r.id = consent_records.registration_id
          AND r.user_id = public.oak_actor_user_id()
      )
    )
  );

-- =============================================================================
-- 4. P2-002 P3-2: Organization Memberships Transition Guard Hardening
-- =============================================================================

CREATE OR REPLACE FUNCTION public.oak_guard_organization_memberships_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF public.oak_is_privileged_system_scope(
    ARRAY['SYSTEM_COMPENSATION', 'MIGRATION_OR_SEED']::text[]
  ) THEN
    IF NOT public.oak_is_privileged_system_scope(ARRAY['MIGRATION_OR_SEED']::text[])
      AND OLD.status = 'REVOKED'
      AND NEW.status = 'ACTIVE'
    THEN
      RAISE EXCEPTION 'Direct REVOKED -> ACTIVE membership transition is forbidden; reinvite required (P2-002 P3-2 / INV-10).'
        USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.id IS DISTINCT FROM OLD.id
    OR NEW.organization_id IS DISTINCT FROM OLD.organization_id
    OR NEW.created_at_utc IS DISTINCT FROM OLD.created_at_utc
  THEN
    RAISE EXCEPTION 'Immutable organization_memberships fields cannot be mutated under RLS (P2-002 P3-2).'
      USING ERRCODE = '42501';
  END IF;

  IF NEW.status = 'ACTIVE' THEN
    RAISE EXCEPTION 'Transition % -> ACTIVE on organization_memberships is forbidden under RLS; requires closed invitation acceptance flow (P2-002 P3-2).', OLD.status
      USING ERRCODE = '42501';
  END IF;

  IF NOT (
    (OLD.status = 'ACTIVE' AND NEW.status = 'REVOKED')
    OR (OLD.status = 'INVITED' AND NEW.status = 'REVOKED')
    OR (OLD.status = 'REVOKED' AND NEW.status = 'INVITED')
  ) THEN
    RAISE EXCEPTION 'Invalid organization_memberships transition % -> % under RLS (P2-002 P3-2).', OLD.status, NEW.status
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.oak_guard_organization_memberships_update() FROM PUBLIC;

DROP TRIGGER IF EXISTS organization_memberships_guard_update_trg ON public.organization_memberships;
CREATE TRIGGER organization_memberships_guard_update_trg
  BEFORE UPDATE ON public.organization_memberships
  FOR EACH ROW
  EXECUTE FUNCTION public.oak_guard_organization_memberships_update();

DROP POLICY IF EXISTS organization_memberships_update_owner ON public.organization_memberships;
CREATE POLICY organization_memberships_update_owner
  ON public.organization_memberships
  FOR UPDATE
  TO authenticated
  USING (public.oak_is_org_member(organization_id, ARRAY['ORG_OWNER']::text[]))
  WITH CHECK (
    public.oak_is_org_member(organization_id, ARRAY['ORG_OWNER']::text[])
    AND status IN ('INVITED', 'REVOKED')
  );
