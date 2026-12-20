-- OAK V1 Additive Forward-Only Migration: PUBLIC_NON_DRAFT Catalog Visibility (P3-003)
-- Authorizes Option A per Release Guardian ruling (a5ea72c3) to align FORCE RLS with
-- oak-api.v1.json (tenantScope: PUBLIC_NON_DRAFT, rlsPolicy: catalog_non_draft_404_on_draft)
-- and API_AND_EVENT_CONTRACTS.md (section 6).
-- Forward-only: DO NOT modify 20261217000001_initial_schema.sql or 20261219000001_rls_hardening.sql.

SET lock_timeout = '5s';
SET statement_timeout = '30s';

-- =============================================================================
-- 1. Track publication history on public.events (blocks DRAFT -> CANCELLED leak)
-- =============================================================================

ALTER TABLE public.events
  ADD COLUMN published_at_utc TIMESTAMPTZ;

-- Mandatory backfill BEFORE adding CHECK constraint (for db:migrate:previous N-1 -> N).
UPDATE public.events
   SET published_at_utc = COALESCE(published_at_utc, created_at_utc, timezone('utc', now()))
 WHERE status IN ('PUBLISHED', 'CLOSED', 'CANCELLED', 'COMPLETED')
   AND published_at_utc IS NULL;

UPDATE public.events
   SET published_at_utc = NULL
 WHERE status = 'DRAFT'
   AND published_at_utc IS NOT NULL;

ALTER TABLE public.events
  ADD CONSTRAINT events_published_at_status_check CHECK (
    (status <> 'PUBLISHED' OR published_at_utc IS NOT NULL)
    AND (status <> 'DRAFT' OR published_at_utc IS NULL)
  );

-- Synchronize published_at_utc automatically:
--   - DRAFT: always NULL (so PUBLISHED -> DRAFT -> CANCELLED stays hidden 404).
--   - PUBLISHED: preserve explicit/existing timestamp or default to UTC now().
--   - CLOSED / CANCELLED / COMPLETED on UPDATE: preserve OLD.published_at_utc
--     (prevents forging published_at_utc during DRAFT -> CANCELLED).
CREATE OR REPLACE FUNCTION public.oak_sync_event_published_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.status = 'DRAFT' THEN
    NEW.published_at_utc := NULL;
  ELSIF NEW.status = 'PUBLISHED' THEN
    IF TG_OP = 'UPDATE' THEN
      NEW.published_at_utc := COALESCE(
        NEW.published_at_utc,
        OLD.published_at_utc,
        timezone('utc', now())
      );
    ELSE
      NEW.published_at_utc := COALESCE(NEW.published_at_utc, timezone('utc', now()));
    END IF;
  ELSIF TG_OP = 'UPDATE' THEN
    NEW.published_at_utc := OLD.published_at_utc;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.oak_sync_event_published_at() FROM PUBLIC;

DROP TRIGGER IF EXISTS events_sync_published_at_trg ON public.events;
CREATE TRIGGER events_sync_published_at_trg
  BEFORE INSERT OR UPDATE ON public.events
  FOR EACH ROW
  EXECUTE FUNCTION public.oak_sync_event_published_at();

-- =============================================================================
-- 2. Recursion-Free SECURITY DEFINER Predicates for PUBLIC_NON_DRAFT Visibility
-- =============================================================================
-- Publicly visible iff owning organization is ACTIVE and the event is either:
--   - currently PUBLISHED, or
--   - CLOSED / CANCELLED / COMPLETED with published_at_utc IS NOT NULL.

CREATE OR REPLACE FUNCTION public.oak_is_event_publicly_visible(p_event_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.events e
    JOIN public.organizations o
      ON o.id = e.organization_id
    WHERE e.id = p_event_id
      AND o.status = 'ACTIVE'
      AND (
        e.status = 'PUBLISHED'
        OR (
          e.status IN ('CLOSED', 'CANCELLED', 'COMPLETED')
          AND e.published_at_utc IS NOT NULL
        )
      )
  );
$$;

CREATE OR REPLACE FUNCTION public.oak_org_has_public_event(p_organization_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.events e
    JOIN public.organizations o
      ON o.id = e.organization_id
    WHERE e.organization_id = p_organization_id
      AND o.status = 'ACTIVE'
      AND (
        e.status = 'PUBLISHED'
        OR (
          e.status IN ('CLOSED', 'CANCELLED', 'COMPLETED')
          AND e.published_at_utc IS NOT NULL
        )
      )
  );
$$;

-- Preserve active org member and registered athlete read access regardless of org status.
CREATE OR REPLACE FUNCTION public.oak_can_read_event(p_event_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT public.oak_is_event_publicly_visible(p_event_id)
    OR EXISTS (
      SELECT 1
      FROM public.events e
      WHERE e.id = p_event_id
        AND (
          public.oak_is_org_member(e.organization_id)
          OR public.oak_user_has_registration_for_event(e.id)
        )
    );
$$;

REVOKE ALL ON FUNCTION public.oak_is_event_publicly_visible(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.oak_org_has_public_event(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.oak_can_read_event(UUID) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.oak_is_event_publicly_visible(UUID) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.oak_org_has_public_event(UUID) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.oak_can_read_event(UUID) TO authenticated;

-- =============================================================================
-- 3. Align SELECT RLS Policies (writes, favourites, registrations & private ops UNCHANGED)
-- =============================================================================

-- 3.1 organizations
DROP POLICY IF EXISTS organizations_select_anon_published ON public.organizations;
CREATE POLICY organizations_select_anon_published
  ON public.organizations
  FOR SELECT
  TO anon
  USING (
    status = 'ACTIVE'
    AND public.oak_org_has_public_event(id)
  );

DROP POLICY IF EXISTS organizations_select_authenticated ON public.organizations;
CREATE POLICY organizations_select_authenticated
  ON public.organizations
  FOR SELECT
  TO authenticated
  USING (
    public.oak_is_org_member(id)
    OR (
      status = 'ACTIVE'
      AND (
        public.oak_org_has_public_event(id)
        OR EXISTS (
          SELECT 1
          FROM public.events e
          WHERE e.organization_id = organizations.id
            AND public.oak_user_has_registration_for_event(e.id)
        )
      )
    )
  );

-- 3.2 events
DROP POLICY IF EXISTS events_select_anon_published ON public.events;
CREATE POLICY events_select_anon_published
  ON public.events
  FOR SELECT
  TO anon
  USING (public.oak_is_event_publicly_visible(id));

DROP POLICY IF EXISTS events_select_authenticated ON public.events;
CREATE POLICY events_select_authenticated
  ON public.events
  FOR SELECT
  TO authenticated
  USING (
    public.oak_is_event_publicly_visible(id)
    OR public.oak_is_org_member(organization_id)
    OR public.oak_user_has_registration_for_event(id)
  );

-- 3.3 event_modalities (authenticated policy delegates to updated oak_can_read_event)
DROP POLICY IF EXISTS event_modalities_select_anon_published ON public.event_modalities;
CREATE POLICY event_modalities_select_anon_published
  ON public.event_modalities
  FOR SELECT
  TO anon
  USING (public.oak_is_event_publicly_visible(event_id));

-- 3.4 price_tiers (authenticated policy delegates to updated oak_can_read_event)
DROP POLICY IF EXISTS price_tiers_select_anon_published ON public.price_tiers;
CREATE POLICY price_tiers_select_anon_published
  ON public.price_tiers
  FOR SELECT
  TO anon
  USING (
    EXISTS (
      SELECT 1
      FROM public.event_modalities em
      WHERE em.id = price_tiers.event_modality_id
        AND public.oak_is_event_publicly_visible(em.event_id)
    )
  );

-- 3.5 event_media (authenticated policy delegates to updated oak_can_read_event)
DROP POLICY IF EXISTS event_media_select_anon_published ON public.event_media;
CREATE POLICY event_media_select_anon_published
  ON public.event_media
  FOR SELECT
  TO anon
  USING (public.oak_is_event_publicly_visible(event_id));
