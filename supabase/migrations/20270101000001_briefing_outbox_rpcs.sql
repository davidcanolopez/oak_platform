-- OAK V1 Additive Forward-Only Migration: Organizer Briefing Auxiliary Table & Outbox RPCs (P5-011 / UC-COM-02..04 / EVT-COM-02)
-- Forward-only: DO NOT modify 20261217000001..20261231000001.
--
-- Preserves EXPECTED_BUSINESS_TABLES (17/17) in scripts/db/with-ephemeral-pg.ts:
-- public.briefing_batches is an auxiliary table with ENABLE + FORCE ROW LEVEL SECURITY
-- and ZERO policies for anon/authenticated (access strictly via SECURITY DEFINER RPCs
-- guarded by SYSTEM_COMPENSATION scope).
-- Zero HTML and zero raw Idempotency-Key or PII are persisted in briefing_batches,
-- communication_logs or audit_logs.

SET lock_timeout = '5s';
SET statement_timeout = '30s';

-- =============================================================================
-- 1. Auxiliary table public.briefing_batches (FORCE RLS, 0 anon/auth policies)
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.briefing_batches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_id UUID,
  event_id UUID NOT NULL,
  organization_id UUID NOT NULL,
  created_by_user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  preview_digest TEXT NOT NULL
    CONSTRAINT briefing_batches_preview_digest_check CHECK (preview_digest ~ '^[0-9a-f]{64}$'),
  expires_at_utc TIMESTAMPTZ NOT NULL,
  idempotency_key_hash TEXT
    CONSTRAINT briefing_batches_idempotency_key_hash_check CHECK (
      idempotency_key_hash IS NULL OR idempotency_key_hash ~ '^[0-9a-f]{64}$'
    ),
  selection_hash TEXT NOT NULL
    CONSTRAINT briefing_batches_selection_hash_check CHECK (selection_hash ~ '^[0-9a-f]{64}$'),
  subject_text TEXT NOT NULL
    CONSTRAINT briefing_batches_subject_text_check CHECK (
      char_length(subject_text) BETWEEN 3 AND 140
      AND subject_text !~ '[[:cntrl:]]'
    ),
  body_text TEXT NOT NULL
    CONSTRAINT briefing_batches_body_text_check CHECK (
      char_length(body_text) BETWEEN 10 AND 4000
      AND replace(body_text, E'\n', '') !~ '[[:cntrl:]]'
    ),
  recipient_count INTEGER NOT NULL
    CONSTRAINT briefing_batches_recipient_count_check CHECK (recipient_count >= 1),
  created_at_utc TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  CONSTRAINT briefing_batches_batch_id_key UNIQUE (batch_id),
  CONSTRAINT briefing_batches_event_org_fk
    FOREIGN KEY (event_id, organization_id)
    REFERENCES public.events(id, organization_id)
    ON DELETE RESTRICT,
  CONSTRAINT briefing_batches_send_consistency_check
    CHECK ((batch_id IS NULL) = (idempotency_key_hash IS NULL))
);

CREATE UNIQUE INDEX IF NOT EXISTS briefing_batches_event_idempotency_hash_uidx
  ON public.briefing_batches (event_id, idempotency_key_hash)
  WHERE idempotency_key_hash IS NOT NULL;

CREATE INDEX IF NOT EXISTS briefing_batches_event_digest_created_idx
  ON public.briefing_batches (event_id, preview_digest, created_at_utc DESC, id DESC)
  WHERE batch_id IS NULL;

CREATE INDEX IF NOT EXISTS briefing_batches_event_confirmed_created_idx
  ON public.briefing_batches (event_id, created_at_utc DESC, batch_id ASC)
  WHERE batch_id IS NOT NULL;

ALTER TABLE public.briefing_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.briefing_batches FORCE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.briefing_batches FROM PUBLIC, anon, authenticated;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'oak_app_runtime') THEN
    REVOKE ALL ON TABLE public.briefing_batches FROM oak_app_runtime;
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    GRANT SELECT, INSERT, UPDATE ON TABLE public.briefing_batches TO service_role;
  END IF;
END
$$;

-- =============================================================================
-- 2. Additive nullable columns & partial indexes on public.communication_logs
-- =============================================================================

ALTER TABLE public.communication_logs
  ADD COLUMN IF NOT EXISTS batch_id UUID,
  ADD COLUMN IF NOT EXISTS subject_code TEXT;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
      FROM pg_constraint
     WHERE conname = 'communication_logs_batch_id_fkey'
       AND conrelid = 'public.communication_logs'::regclass
  ) THEN
    ALTER TABLE public.communication_logs
      ADD CONSTRAINT communication_logs_batch_id_fkey
      FOREIGN KEY (batch_id)
      REFERENCES public.briefing_batches(batch_id)
      ON DELETE RESTRICT;
  END IF;

  IF NOT EXISTS (
    SELECT 1
      FROM pg_constraint
     WHERE conname = 'communication_logs_subject_code_check'
       AND conrelid = 'public.communication_logs'::regclass
  ) THEN
    ALTER TABLE public.communication_logs
      ADD CONSTRAINT communication_logs_subject_code_check
      CHECK (
        subject_code IS NULL
        OR (
          char_length(subject_code) BETWEEN 1 AND 120
          AND subject_code !~ '[[:cntrl:]]'
        )
      );
  END IF;
END
$$;

CREATE INDEX IF NOT EXISTS communication_logs_briefing_batch_idx
  ON public.communication_logs (event_id, batch_id, created_at_utc DESC, id ASC)
  WHERE communication_type = 'ORGANIZER_BRIEFING' AND batch_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS communication_logs_briefing_retry_idx
  ON public.communication_logs (batch_id, status, id ASC)
  WHERE communication_type = 'ORGANIZER_BRIEFING' AND batch_id IS NOT NULL;

REVOKE UPDATE, DELETE ON TABLE public.communication_logs FROM PUBLIC, anon, authenticated;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'oak_app_runtime') THEN
    REVOKE UPDATE, DELETE ON TABLE public.communication_logs FROM oak_app_runtime;
  END IF;
END
$$;

-- =============================================================================
-- 3. Internal access guard (verifies organizations.status = 'ACTIVE' explicitly!)
-- =============================================================================

CREATE OR REPLACE FUNCTION public.oak_assert_briefing_event_access(
  p_actor_user_id UUID,
  p_event_id UUID,
  p_allowed_roles TEXT[],
  p_block_draft BOOLEAN DEFAULT TRUE
)
RETURNS TABLE (
  organization_id UUID,
  actor_role TEXT,
  event_status TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
SET lock_timeout = '5s'
SET statement_timeout = '30s'
AS $$
DECLARE
  v_event RECORD;
  v_org_role TEXT;
BEGIN
  IF NOT public.oak_is_privileged_system_scope(ARRAY['SYSTEM_COMPENSATION']::text[]) THEN
    RAISE EXCEPTION 'OAK_FORBIDDEN: SYSTEM_COMPENSATION scope is required.'
      USING ERRCODE = '42501';
  END IF;

  IF p_actor_user_id IS NULL OR p_event_id IS NULL OR p_allowed_roles IS NULL OR cardinality(p_allowed_roles) = 0 THEN
    RAISE EXCEPTION 'OAK_INVALID_ARGUMENT: Actor, event and allowed roles are required.'
      USING ERRCODE = '22023';
  END IF;

  -- Explicit JOIN to public.organizations so SUSPENDED orgs are never bypassed (unlike oak_is_org_member_of_event).
  SELECT e.id, e.organization_id, e.status, o.status AS org_status
    INTO v_event
    FROM public.events AS e
    JOIN public.organizations AS o
      ON o.id = e.organization_id
   WHERE e.id = p_event_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'OAK_NOT_FOUND: Event not found.'
      USING ERRCODE = 'P0002';
  END IF;

  SELECT om.org_role
    INTO v_org_role
    FROM public.organization_memberships AS om
   WHERE om.organization_id = v_event.organization_id
     AND om.user_id = p_actor_user_id
     AND om.status = 'ACTIVE'
   LIMIT 1;

  IF NOT FOUND THEN
    IF v_event.status = 'DRAFT' THEN
      RAISE EXCEPTION 'OAK_NOT_FOUND: Event not found.'
        USING ERRCODE = 'P0002';
    END IF;
    RAISE EXCEPTION 'OAK_FORBIDDEN: Active membership in owning organization is required.'
      USING ERRCODE = '42501';
  END IF;

  IF v_event.org_status <> 'ACTIVE' THEN
    RAISE EXCEPTION 'OAK_FORBIDDEN_ORG_INACTIVE: Organization is not active.'
      USING ERRCODE = '42501';
  END IF;

  IF NOT (v_org_role = ANY (p_allowed_roles)) THEN
    RAISE EXCEPTION 'OAK_FORBIDDEN: Role does not allow this briefing action.'
      USING ERRCODE = '42501';
  END IF;

  IF p_block_draft AND v_event.status = 'DRAFT' THEN
    RAISE EXCEPTION 'OAK_EVENT_DRAFT: Briefings cannot be managed for DRAFT events.'
      USING ERRCODE = '23514';
  END IF;

  IF v_event.status NOT IN ('DRAFT', 'PUBLISHED', 'CLOSED', 'COMPLETED', 'CANCELLED') THEN
    RAISE EXCEPTION 'OAK_EVENT_DRAFT: Event status does not allow briefings.'
      USING ERRCODE = '23514';
  END IF;

  organization_id := v_event.organization_id;
  actor_role := v_org_role;
  event_status := v_event.status;
  RETURN NEXT;
END;
$$;

-- =============================================================================
-- 4. Resolve deterministic briefing recipients (no emails returned!)
-- =============================================================================

CREATE OR REPLACE FUNCTION public.oak_resolve_briefing_recipients(
  p_actor_user_id UUID,
  p_event_id UUID,
  p_modality_ids UUID[] DEFAULT NULL,
  p_registration_ids UUID[] DEFAULT NULL,
  p_allowed_roles TEXT[] DEFAULT ARRAY['ORG_OWNER', 'ORG_MANAGER']::text[]
)
RETURNS TABLE (
  organization_id UUID,
  actor_role TEXT,
  event_status TEXT,
  recipient_user_id UUID,
  registration_id UUID
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
SET lock_timeout = '5s'
SET statement_timeout = '30s'
AS $$
DECLARE
  v_access RECORD;
  v_mod_ids UUID[];
  v_reg_ids UUID[];
  v_valid_mod_count INTEGER;
  v_valid_reg_count INTEGER;
  v_returned_count INTEGER := 0;
  v_rec RECORD;
BEGIN
  IF NOT public.oak_is_privileged_system_scope(ARRAY['SYSTEM_COMPENSATION']::text[]) THEN
    RAISE EXCEPTION 'OAK_FORBIDDEN: SYSTEM_COMPENSATION scope is required.'
      USING ERRCODE = '42501';
  END IF;

  SELECT *
    INTO v_access
    FROM public.oak_assert_briefing_event_access(
      p_actor_user_id,
      p_event_id,
      p_allowed_roles,
      TRUE
    );

  IF p_modality_ids IS NOT NULL AND cardinality(p_modality_ids) > 0 THEN
    IF array_position(p_modality_ids, NULL) IS NOT NULL THEN
      RAISE EXCEPTION 'OAK_INVALID_SELECTION: Modality selection is invalid.'
        USING ERRCODE = '22023';
    END IF;
    SELECT ARRAY(SELECT DISTINCT x FROM unnest(p_modality_ids) AS x ORDER BY x)
      INTO v_mod_ids;

    IF cardinality(v_mod_ids) > 100 THEN
      RAISE EXCEPTION 'OAK_INVALID_SELECTION: Too many modality filters.'
        USING ERRCODE = '22023';
    END IF;

    SELECT COUNT(*)::integer
      INTO v_valid_mod_count
      FROM public.event_modalities AS em
     WHERE em.event_id = p_event_id
       AND em.id = ANY (v_mod_ids);

    IF v_valid_mod_count <> cardinality(v_mod_ids) THEN
      RAISE EXCEPTION 'OAK_INVALID_SELECTION: One or more selected modalities are invalid.'
        USING ERRCODE = '22023';
    END IF;
  END IF;

  IF p_registration_ids IS NOT NULL AND cardinality(p_registration_ids) > 0 THEN
    IF array_position(p_registration_ids, NULL) IS NOT NULL THEN
      RAISE EXCEPTION 'OAK_INVALID_SELECTION: Registration selection is invalid.'
        USING ERRCODE = '22023';
    END IF;
    SELECT ARRAY(SELECT DISTINCT x FROM unnest(p_registration_ids) AS x ORDER BY x)
      INTO v_reg_ids;

    IF cardinality(v_reg_ids) > 500 THEN
      RAISE EXCEPTION 'OAK_INVALID_SELECTION: Too many registration filters.'
        USING ERRCODE = '22023';
    END IF;

    -- Atomic check: ANY foreign/non-existent/non-CONFIRMED/BR-01 anonymized registration ID rejects the entire request.
    SELECT COUNT(*)::integer
      INTO v_valid_reg_count
      FROM public.registrations AS r
      JOIN public.users AS u
        ON u.id = r.user_id
      LEFT JOIN public.registration_participants AS rp
        ON rp.registration_id = r.id
     WHERE r.id = ANY (v_reg_ids)
       AND r.event_id = p_event_id
       AND r.status = 'CONFIRMED'
       AND (v_mod_ids IS NULL OR r.event_modality_id = ANY (v_mod_ids))
       AND rp.anonymized_at_utc IS NULL
       AND u.deleted_at_utc IS NULL
       AND lower(btrim(COALESCE(u.email, ''))) NOT LIKE 'deleted-%@anon.oak.invalid'
       AND lower(btrim(COALESCE(rp.email, ''))) NOT LIKE 'deleted-%@anon.oak.invalid';

    IF v_valid_reg_count <> cardinality(v_reg_ids) THEN
      RAISE EXCEPTION 'OAK_INVALID_SELECTION: One or more selected registrations are invalid or ineligible.'
        USING ERRCODE = '22023';
    END IF;
  END IF;

  FOR v_rec IN
    SELECT DISTINCT ON (r.user_id)
           r.user_id AS res_user_id,
           r.id AS res_reg_id
      FROM public.registrations AS r
      JOIN public.users AS u
        ON u.id = r.user_id
      LEFT JOIN public.registration_participants AS rp
        ON rp.registration_id = r.id
     WHERE r.event_id = p_event_id
       AND r.status = 'CONFIRMED'
       AND (v_mod_ids IS NULL OR r.event_modality_id = ANY (v_mod_ids))
       AND (v_reg_ids IS NULL OR r.id = ANY (v_reg_ids))
       AND rp.anonymized_at_utc IS NULL
       AND u.deleted_at_utc IS NULL
       AND lower(btrim(COALESCE(u.email, ''))) NOT LIKE 'deleted-%@anon.oak.invalid'
       AND lower(btrim(COALESCE(rp.email, ''))) NOT LIKE 'deleted-%@anon.oak.invalid'
     ORDER BY r.user_id ASC,
              r.confirmed_at_utc DESC NULLS LAST,
              r.created_at_utc DESC,
              r.id ASC
  LOOP
    v_returned_count := v_returned_count + 1;
    organization_id := v_access.organization_id;
    actor_role := v_access.actor_role;
    event_status := v_access.event_status;
    recipient_user_id := v_rec.res_user_id;
    registration_id := v_rec.res_reg_id;
    RETURN NEXT;
  END LOOP;

  IF v_returned_count = 0 THEN
    RAISE EXCEPTION 'OAK_NO_ELIGIBLE_RECIPIENTS: No eligible confirmed recipients found.'
      USING ERRCODE = '22023';
  END IF;
END;
$$;

-- =============================================================================
-- 5. Store unconfirmed preview snapshot (TTL 15 min, batch_id = NULL)
-- =============================================================================

CREATE OR REPLACE FUNCTION public.oak_store_briefing_preview(
  p_actor_user_id UUID,
  p_event_id UUID,
  p_preview_digest TEXT,
  p_expires_at_utc TIMESTAMPTZ,
  p_selection_hash TEXT,
  p_subject_text TEXT,
  p_body_text TEXT,
  p_recipient_count INTEGER,
  p_now_utc TIMESTAMPTZ DEFAULT NULL
)
RETURNS TABLE (
  id UUID,
  organization_id UUID,
  preview_digest TEXT,
  expires_at_utc TIMESTAMPTZ,
  recipient_count INTEGER
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
SET lock_timeout = '5s'
SET statement_timeout = '30s'
AS $$
DECLARE
  v_access RECORD;
  v_now_utc TIMESTAMPTZ;
  v_row RECORD;
BEGIN
  IF NOT public.oak_is_privileged_system_scope(ARRAY['SYSTEM_COMPENSATION']::text[]) THEN
    RAISE EXCEPTION 'OAK_FORBIDDEN: SYSTEM_COMPENSATION scope is required.'
      USING ERRCODE = '42501';
  END IF;

  SELECT *
    INTO v_access
    FROM public.oak_assert_briefing_event_access(
      p_actor_user_id,
      p_event_id,
      ARRAY['ORG_OWNER', 'ORG_MANAGER']::text[],
      TRUE
    );

  v_now_utc := COALESCE(p_now_utc, timezone('utc', now()));

  IF p_preview_digest IS NULL OR p_preview_digest !~ '^[0-9a-f]{64}$'
    OR p_selection_hash IS NULL OR p_selection_hash !~ '^[0-9a-f]{64}$'
    OR p_subject_text IS NULL OR char_length(p_subject_text) NOT BETWEEN 3 AND 140
    OR p_subject_text ~ '[[:cntrl:]]'
    OR p_body_text IS NULL OR char_length(p_body_text) NOT BETWEEN 10 AND 4000
    OR replace(p_body_text, E'\n', '') ~ '[[:cntrl:]]'
    OR p_recipient_count IS NULL OR p_recipient_count < 1
    OR p_expires_at_utc IS NULL OR p_expires_at_utc <= v_now_utc
    OR p_expires_at_utc > v_now_utc + interval '16 minutes'
  THEN
    RAISE EXCEPTION 'OAK_INVALID_ARGUMENT: Briefing preview snapshot arguments are invalid.'
      USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.briefing_batches (
    batch_id,
    event_id,
    organization_id,
    created_by_user_id,
    preview_digest,
    expires_at_utc,
    idempotency_key_hash,
    selection_hash,
    subject_text,
    body_text,
    recipient_count,
    created_at_utc
  )
  VALUES (
    NULL,
    p_event_id,
    v_access.organization_id,
    p_actor_user_id,
    p_preview_digest,
    p_expires_at_utc,
    NULL,
    p_selection_hash,
    p_subject_text,
    p_body_text,
    p_recipient_count,
    v_now_utc
  )
  RETURNING
    briefing_batches.id,
    briefing_batches.organization_id,
    briefing_batches.preview_digest,
    briefing_batches.expires_at_utc,
    briefing_batches.recipient_count
  INTO v_row;

  id := v_row.id;
  organization_id := v_row.organization_id;
  preview_digest := v_row.preview_digest;
  expires_at_utc := v_row.expires_at_utc;
  recipient_count := v_row.recipient_count;
  RETURN NEXT;
END;
$$;

-- =============================================================================
-- 6. Commit briefing batch idempotently + enqueue outbox + AuditLog
-- =============================================================================

CREATE OR REPLACE FUNCTION public.oak_commit_briefing_batch(
  p_actor_user_id UUID,
  p_event_id UUID,
  p_batch_id UUID,
  p_preview_digest TEXT,
  p_idempotency_key_hash TEXT,
  p_selection_hash TEXT,
  p_subject_text TEXT,
  p_body_text TEXT,
  p_recipient_user_ids UUID[],
  p_registration_ids UUID[],
  p_correlation_id UUID,
  p_template_version TEXT DEFAULT 'briefing-es-v1.0.0',
  p_now_utc TIMESTAMPTZ DEFAULT NULL
)
RETURNS TABLE (
  batch_id UUID,
  event_id UUID,
  organization_id UUID,
  total_recipients INTEGER,
  sent_count INTEGER,
  pending_count INTEGER,
  failed_count INTEGER,
  created_at_utc TIMESTAMPTZ,
  idempotent_replay BOOLEAN
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
SET lock_timeout = '5s'
SET statement_timeout = '30s'
AS $$
DECLARE
  v_access RECORD;
  v_now_utc TIMESTAMPTZ;
  v_lock_1 INTEGER;
  v_lock_2 INTEGER;
  v_existing RECORD;
  v_preview RECORD;
  v_counts RECORD;
  v_distinct_recipients INTEGER;
  v_valid_pair_count INTEGER;
  v_subject_code TEXT;
  v_idx INTEGER;
  v_uid UUID;
  v_rid UUID;
BEGIN
  IF NOT public.oak_is_privileged_system_scope(ARRAY['SYSTEM_COMPENSATION']::text[]) THEN
    RAISE EXCEPTION 'OAK_FORBIDDEN: SYSTEM_COMPENSATION scope is required.'
      USING ERRCODE = '42501';
  END IF;

  IF p_batch_id IS NULL
    OR p_correlation_id IS NULL
    OR p_preview_digest IS NULL OR p_preview_digest !~ '^[0-9a-f]{64}$'
    OR p_idempotency_key_hash IS NULL OR p_idempotency_key_hash !~ '^[0-9a-f]{64}$'
    OR p_selection_hash IS NULL OR p_selection_hash !~ '^[0-9a-f]{64}$'
    OR p_subject_text IS NULL OR char_length(p_subject_text) NOT BETWEEN 3 AND 140
    OR p_subject_text ~ '[[:cntrl:]]'
    OR p_body_text IS NULL OR char_length(p_body_text) NOT BETWEEN 10 AND 4000
    OR replace(p_body_text, E'\n', '') ~ '[[:cntrl:]]'
    OR p_template_version IS NULL OR char_length(btrim(p_template_version)) NOT BETWEEN 2 AND 40
    OR p_recipient_user_ids IS NULL OR p_registration_ids IS NULL
    OR cardinality(p_recipient_user_ids) <> cardinality(p_registration_ids)
    OR array_position(p_recipient_user_ids, NULL) IS NOT NULL
    OR array_position(p_registration_ids, NULL) IS NOT NULL
  THEN
    RAISE EXCEPTION 'OAK_INVALID_ARGUMENT: Briefing commit arguments are invalid.'
      USING ERRCODE = '22023';
  END IF;

  SELECT *
    INTO v_access
    FROM public.oak_assert_briefing_event_access(
      p_actor_user_id,
      p_event_id,
      ARRAY['ORG_OWNER', 'ORG_MANAGER']::text[],
      TRUE
    );

  v_now_utc := COALESCE(p_now_utc, timezone('utc', now()));

  -- Deadlock-free ordered transaction advisory locks for concurrent NT-17 safety.
  v_lock_1 := hashtext('oak_briefing_batch:' || p_batch_id::text);
  v_lock_2 := hashtext('oak_briefing_idem:' || p_event_id::text || ':' || p_idempotency_key_hash);
  IF v_lock_1 <= v_lock_2 THEN
    PERFORM pg_advisory_xact_lock(v_lock_1);
    IF v_lock_2 <> v_lock_1 THEN
      PERFORM pg_advisory_xact_lock(v_lock_2);
    END IF;
  ELSE
    PERFORM pg_advisory_xact_lock(v_lock_2);
    PERFORM pg_advisory_xact_lock(v_lock_1);
  END IF;

  -- Step 1: Check existing batch_id (idempotent replay vs conflict).
  SELECT bb.id,
         bb.batch_id,
         bb.event_id,
         bb.organization_id,
         bb.idempotency_key_hash,
         bb.preview_digest,
         bb.selection_hash,
         bb.subject_text,
         bb.body_text,
         bb.created_at_utc
    INTO v_existing
    FROM public.briefing_batches AS bb
   WHERE bb.batch_id = p_batch_id
   FOR UPDATE;

  IF FOUND THEN
    IF v_existing.event_id <> p_event_id
      OR v_existing.organization_id <> v_access.organization_id
      OR v_existing.idempotency_key_hash <> p_idempotency_key_hash
      OR v_existing.preview_digest <> p_preview_digest
      OR v_existing.selection_hash <> p_selection_hash
      OR v_existing.subject_text <> p_subject_text
      OR v_existing.body_text <> p_body_text
    THEN
      RAISE EXCEPTION 'OAK_CONFLICT: Batch identifier conflicts with an existing briefing batch.'
        USING ERRCODE = '23505';
    END IF;

    SELECT COUNT(*)::integer AS total_recipients,
           COUNT(*) FILTER (WHERE c.status = 'SENT')::integer AS sent_count,
           COUNT(*) FILTER (WHERE c.status = 'PENDING')::integer AS pending_count,
           COUNT(*) FILTER (WHERE c.status = 'FAILED')::integer AS failed_count
      INTO v_counts
      FROM public.communication_logs AS c
     WHERE c.event_id = p_event_id
       AND c.batch_id = p_batch_id
       AND c.communication_type = 'ORGANIZER_BRIEFING';

    batch_id := v_existing.batch_id;
    event_id := v_existing.event_id;
    organization_id := v_existing.organization_id;
    total_recipients := COALESCE(v_counts.total_recipients, 0);
    sent_count := COALESCE(v_counts.sent_count, 0);
    pending_count := COALESCE(v_counts.pending_count, 0);
    failed_count := COALESCE(v_counts.failed_count, 0);
    created_at_utc := v_existing.created_at_utc;
    idempotent_replay := TRUE;
    RETURN NEXT;
    RETURN;
  END IF;

  -- Step 2: Check (event_id, idempotency_key_hash) collision with a different batch_id.
  IF EXISTS (
    SELECT 1
      FROM public.briefing_batches AS bb
     WHERE bb.event_id = p_event_id
       AND bb.idempotency_key_hash = p_idempotency_key_hash
  ) THEN
    RAISE EXCEPTION 'OAK_CONFLICT: Idempotency key hash was already used for another batch.'
      USING ERRCODE = '23505';
  END IF;

  -- Step 3: Validate non-empty distinct recipients and DB eligibility (defense in depth).
  IF cardinality(p_recipient_user_ids) < 1 THEN
    RAISE EXCEPTION 'OAK_NO_ELIGIBLE_RECIPIENTS: No eligible confirmed recipients found.'
      USING ERRCODE = '22023';
  END IF;

  SELECT COUNT(DISTINCT uid)::integer
    INTO v_distinct_recipients
    FROM unnest(p_recipient_user_ids) AS uid;

  IF v_distinct_recipients <> cardinality(p_recipient_user_ids) THEN
    RAISE EXCEPTION 'OAK_INVALID_ARGUMENT: Duplicate recipients are not allowed in a briefing batch.'
      USING ERRCODE = '22023';
  END IF;

  SELECT COUNT(*)::integer
    INTO v_valid_pair_count
    FROM unnest(p_recipient_user_ids, p_registration_ids) AS pair(uid, rid)
    JOIN public.registrations AS r
      ON r.id = pair.rid
     AND r.user_id = pair.uid
     AND r.event_id = p_event_id
     AND r.status = 'CONFIRMED'
    JOIN public.users AS u
      ON u.id = r.user_id
    LEFT JOIN public.registration_participants AS rp
      ON rp.registration_id = r.id
   WHERE rp.anonymized_at_utc IS NULL
     AND u.deleted_at_utc IS NULL
     AND lower(btrim(COALESCE(u.email, ''))) NOT LIKE 'deleted-%@anon.oak.invalid'
     AND lower(btrim(COALESCE(rp.email, ''))) NOT LIKE 'deleted-%@anon.oak.invalid';

  IF v_valid_pair_count <> cardinality(p_recipient_user_ids) THEN
    RAISE EXCEPTION 'OAK_INVALID_SELECTION: One or more briefing recipients are no longer eligible.'
      USING ERRCODE = '22023';
  END IF;

  -- Step 4: Lock and consume the latest matching unconfirmed preview row owned by this actor.
  SELECT bb.id,
         bb.expires_at_utc,
         bb.selection_hash,
         bb.subject_text,
         bb.body_text,
         bb.recipient_count
    INTO v_preview
    FROM public.briefing_batches AS bb
   WHERE bb.event_id = p_event_id
     AND bb.organization_id = v_access.organization_id
     AND bb.created_by_user_id = p_actor_user_id
     AND bb.preview_digest = p_preview_digest
     AND bb.batch_id IS NULL
   ORDER BY bb.created_at_utc DESC, bb.id DESC
   LIMIT 1
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'OAK_CONFLICT: Valid briefing preview not found for this confirmation.'
      USING ERRCODE = '23505';
  END IF;

  IF v_preview.expires_at_utc <= v_now_utc THEN
    RAISE EXCEPTION 'OAK_CONFLICT: Briefing preview has expired.'
      USING ERRCODE = '23505';
  END IF;

  IF v_preview.selection_hash <> p_selection_hash
    OR v_preview.subject_text <> p_subject_text
    OR v_preview.body_text <> p_body_text
    OR v_preview.recipient_count <> cardinality(p_recipient_user_ids)
  THEN
    RAISE EXCEPTION 'OAK_CONFLICT: Briefing content or audience no longer matches the preview.'
      USING ERRCODE = '23505';
  END IF;

  UPDATE public.briefing_batches AS bb
     SET batch_id = p_batch_id,
         idempotency_key_hash = p_idempotency_key_hash,
         created_at_utc = v_now_utc
   WHERE bb.id = v_preview.id
     AND bb.batch_id IS NULL;

  v_subject_code := 'briefing-' || left(p_preview_digest, 12);

  FOR v_idx IN 1..cardinality(p_recipient_user_ids) LOOP
    v_uid := p_recipient_user_ids[v_idx];
    v_rid := p_registration_ids[v_idx];

    INSERT INTO public.communication_logs (
      idempotency_key,
      registration_id,
      event_id,
      recipient_user_id,
      communication_type,
      provider,
      status,
      template_version,
      batch_id,
      subject_code,
      created_at_utc,
      updated_at_utc
    )
    VALUES (
      'briefing:' || p_batch_id::text || ':' || v_uid::text,
      v_rid,
      p_event_id,
      v_uid,
      'ORGANIZER_BRIEFING',
      'resend_sandbox',
      'PENDING',
      p_template_version,
      p_batch_id,
      v_subject_code,
      v_now_utc,
      v_now_utc
    )
    ON CONFLICT (idempotency_key) DO NOTHING;
  END LOOP;

  -- Append-only AuditLog (0 PII, 0 subject/body text, 0 raw Idempotency-Key).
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
    p_correlation_id,
    p_actor_user_id,
    v_access.actor_role,
    v_access.organization_id,
    'BRIEFING_BATCH_SENT',
    'CommunicationLog',
    p_batch_id,
    NULL,
    jsonb_build_object(
      'batchId', p_batch_id,
      'eventId', p_event_id,
      'recipientCount', cardinality(p_recipient_user_ids),
      'selectionHash', p_selection_hash,
      'previewDigest', p_preview_digest,
      'idempotencyHashPrefix', left(p_idempotency_key_hash, 12),
      'provider', 'resend_sandbox',
      'templateVersion', p_template_version
    )
  );

  SELECT COUNT(*)::integer AS total_recipients,
         COUNT(*) FILTER (WHERE c.status = 'SENT')::integer AS sent_count,
         COUNT(*) FILTER (WHERE c.status = 'PENDING')::integer AS pending_count,
         COUNT(*) FILTER (WHERE c.status = 'FAILED')::integer AS failed_count
    INTO v_counts
    FROM public.communication_logs AS c
   WHERE c.event_id = p_event_id
     AND c.batch_id = p_batch_id
     AND c.communication_type = 'ORGANIZER_BRIEFING';

  batch_id := p_batch_id;
  event_id := p_event_id;
  organization_id := v_access.organization_id;
  total_recipients := COALESCE(v_counts.total_recipients, 0);
  sent_count := COALESCE(v_counts.sent_count, 0);
  pending_count := COALESCE(v_counts.pending_count, 0);
  failed_count := COALESCE(v_counts.failed_count, 0);
  created_at_utc := v_now_utc;
  idempotent_replay := FALSE;
  RETURN NEXT;
END;
$$;

-- =============================================================================
-- 7. Claim briefing batch outbox rows (SEND / RETRY, SKIP LOCKED)
-- =============================================================================

CREATE OR REPLACE FUNCTION public.oak_claim_briefing_batch_outbox(
  p_actor_user_id UUID,
  p_event_id UUID,
  p_batch_id UUID,
  p_mode TEXT,
  p_max_attempts INTEGER DEFAULT 5,
  p_lease_seconds INTEGER DEFAULT 60,
  p_now_utc TIMESTAMPTZ DEFAULT NULL
)
RETURNS TABLE (
  id UUID,
  idempotency_key TEXT,
  batch_id UUID,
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
  subject_text TEXT,
  body_text TEXT,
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
  v_access RECORD;
  v_batch RECORD;
  v_now_utc TIMESTAMPTZ;
  v_lease_until TIMESTAMPTZ;
  v_comm RECORD;
  v_reg RECORD;
  v_reg_found BOOLEAN;
  v_event RECORD;
  v_mod RECORD;
  v_rp RECORD;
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

  IF p_batch_id IS NULL
    OR p_mode IS NULL OR p_mode NOT IN ('SEND', 'RETRY')
    OR p_max_attempts IS NULL OR p_max_attempts < 1 OR p_max_attempts > 20
    OR p_lease_seconds IS NULL OR p_lease_seconds < 5 OR p_lease_seconds > 3600
  THEN
    RAISE EXCEPTION 'OAK_INVALID_ARGUMENT: Briefing outbox claim bounds are invalid.'
      USING ERRCODE = '22023';
  END IF;

  SELECT *
    INTO v_access
    FROM public.oak_assert_briefing_event_access(
      p_actor_user_id,
      p_event_id,
      ARRAY['ORG_OWNER', 'ORG_MANAGER']::text[],
      TRUE
    );

  SELECT bb.batch_id, bb.subject_text, bb.body_text
    INTO v_batch
    FROM public.briefing_batches AS bb
   WHERE bb.batch_id = p_batch_id
     AND bb.event_id = p_event_id
     AND bb.organization_id = v_access.organization_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'OAK_NOT_FOUND: Briefing batch not found.'
      USING ERRCODE = 'P0002';
  END IF;

  v_now_utc := COALESCE(p_now_utc, timezone('utc', now()));
  v_lease_until := v_now_utc + make_interval(secs => p_lease_seconds);

  SELECT e.title, e.starts_at_utc, e.timezone, e.location_name, e.municipality
    INTO v_event
    FROM public.events AS e
   WHERE e.id = p_event_id;

  FOR v_comm IN
    SELECT c.id,
           c.idempotency_key,
           c.batch_id,
           c.registration_id,
           c.event_id,
           c.recipient_user_id,
           c.communication_type,
           c.provider,
           c.status,
           c.template_version,
           c.created_at_utc,
           c.attempt_count,
           c.last_error_code
      FROM public.communication_logs AS c
     WHERE c.communication_type = 'ORGANIZER_BRIEFING'
       AND c.event_id = p_event_id
       AND c.batch_id = p_batch_id
       AND (
         (
           p_mode = 'SEND'
           AND c.status = 'PENDING'
           AND (c.next_retry_at_utc IS NULL OR c.next_retry_at_utc <= v_now_utc)
           AND (c.claimed_until_utc IS NULL OR c.claimed_until_utc <= v_now_utc)
           AND c.attempt_count < p_max_attempts
         )
         OR (
           p_mode = 'RETRY'
           AND (
             (c.status = 'PENDING' AND (c.claimed_until_utc IS NULL OR c.claimed_until_utc <= v_now_utc))
             OR (
               c.status = 'FAILED'
               AND c.last_error_code IS DISTINCT FROM 'NON_SYNTHETIC_RECIPIENT_BLOCKED'
               AND c.last_error_code IS DISTINCT FROM 'SKIPPED_ANONYMIZED'
               AND c.last_error_code IS DISTINCT FROM 'SKIPPED_NOT_CONFIRMED'
             )
           )
         )
       )
     ORDER BY c.created_at_utc ASC, c.id ASC
     FOR UPDATE OF c SKIP LOCKED
  LOOP
    v_reg_found := FALSE;
    v_user_found := FALSE;
    v_new_attempt_count := v_comm.attempt_count + 1;

    -- Check 1: registration must exist, match event/user, and still be CONFIRMED.
    IF v_comm.registration_id IS NOT NULL THEN
      SELECT r.id, r.user_id, r.event_id, r.event_modality_id, r.status
        INTO v_reg
        FROM public.registrations AS r
       WHERE r.id = v_comm.registration_id;
      v_reg_found := FOUND;
    END IF;

    v_not_confirmed := TRUE;
    IF v_reg_found THEN
      IF v_reg.status = 'CONFIRMED'
        AND v_reg.event_id = v_comm.event_id
        AND v_reg.user_id = v_comm.recipient_user_id
      THEN
        SELECT em.name
          INTO v_mod
          FROM public.event_modalities AS em
         WHERE em.id = v_reg.event_modality_id;
        IF FOUND THEN
          v_not_confirmed := FALSE;
        END IF;
      END IF;
    END IF;

    IF v_not_confirmed THEN
      UPDATE public.communication_logs AS c
         SET status = 'FAILED',
             attempt_count = CASE WHEN v_comm.status = 'FAILED' THEN v_comm.attempt_count ELSE v_new_attempt_count END,
             claimed_until_utc = NULL,
             next_retry_at_utc = NULL,
             last_error_code = 'SKIPPED_NOT_CONFIRMED',
             updated_at_utc = v_now_utc
       WHERE c.id = v_comm.id
         AND c.communication_type = 'ORGANIZER_BRIEFING';
      CONTINUE;
    END IF;

    -- Check 2: BR-01 anonymization / user deletion guard (checked again on retry!).
    v_rp_email := NULL;
    v_rp_anonymized_at := NULL;
    SELECT rp.email, rp.anonymized_at_utc
      INTO v_rp
      FROM public.registration_participants AS rp
     WHERE rp.registration_id = v_reg.id;
    IF FOUND THEN
      v_rp_email := v_rp.email;
      v_rp_anonymized_at := v_rp.anonymized_at_utc;
    END IF;

    v_user_email := NULL;
    v_user_deleted_at := NULL;
    SELECT u.email, u.deleted_at_utc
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
             attempt_count = CASE WHEN v_comm.status = 'FAILED' THEN v_comm.attempt_count ELSE v_new_attempt_count END,
             claimed_until_utc = NULL,
             next_retry_at_utc = NULL,
             last_error_code = 'SKIPPED_ANONYMIZED',
             updated_at_utc = v_now_utc
       WHERE c.id = v_comm.id
         AND c.communication_type = 'ORGANIZER_BRIEFING';
      CONTINUE;
    END IF;

    -- Check 3: validate resolved recipient email before ever returning it.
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
             attempt_count = CASE WHEN v_comm.status = 'FAILED' THEN v_comm.attempt_count ELSE v_new_attempt_count END,
             claimed_until_utc = NULL,
             next_retry_at_utc = NULL,
             last_error_code = 'INVALID_RECIPIENT_EMAIL',
             updated_at_utc = v_now_utc
       WHERE c.id = v_comm.id
         AND c.communication_type = 'ORGANIZER_BRIEFING';
      CONTINUE;
    END IF;

    UPDATE public.communication_logs AS c
       SET status = 'PENDING',
           attempt_count = v_new_attempt_count,
           claimed_until_utc = v_lease_until,
           next_retry_at_utc = NULL,
           updated_at_utc = v_now_utc
     WHERE c.id = v_comm.id
       AND c.communication_type = 'ORGANIZER_BRIEFING';

    id := v_comm.id;
    idempotency_key := v_comm.idempotency_key;
    batch_id := v_comm.batch_id;
    registration_id := v_comm.registration_id;
    event_id := v_comm.event_id;
    recipient_user_id := v_comm.recipient_user_id;
    communication_type := v_comm.communication_type;
    provider := v_comm.provider;
    status := 'PENDING';
    template_version := v_comm.template_version;
    created_at_utc := v_comm.created_at_utc;
    attempt_count := v_new_attempt_count;
    claimed_until_utc := v_lease_until;
    recipient_email := v_recipient_email;
    subject_text := v_batch.subject_text;
    body_text := v_batch.body_text;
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
-- 8. Mark Briefing Sent / Failed (CAS idempotent, isolated to ORGANIZER_BRIEFING)
-- =============================================================================

CREATE OR REPLACE FUNCTION public.oak_mark_briefing_outbox_sent(
  p_communication_log_id UUID,
  p_batch_id UUID,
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
    OR p_batch_id IS NULL
    OR v_clean_msg_id IS NULL
    OR char_length(v_clean_msg_id) > 128
    OR v_clean_msg_id ~ '[[:cntrl:]]'
  THEN
    RAISE EXCEPTION 'OAK_INVALID_ARGUMENT: Valid communication_log_id, batch_id and provider_message_id are required.'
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
     AND c.batch_id = p_batch_id
     AND c.communication_type = 'ORGANIZER_BRIEFING'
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
     AND c.batch_id = p_batch_id
     AND c.communication_type = 'ORGANIZER_BRIEFING';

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

CREATE OR REPLACE FUNCTION public.oak_mark_briefing_outbox_failed(
  p_communication_log_id UUID,
  p_batch_id UUID,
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
    OR p_batch_id IS NULL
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
    OR p_max_attempts > 100
  THEN
    RAISE EXCEPTION 'OAK_INVALID_ARGUMENT: Valid briefing failure code, backoff_seconds and max_attempts are required.'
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
     AND c.batch_id = p_batch_id
     AND c.communication_type = 'ORGANIZER_BRIEFING'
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
     AND c.batch_id = p_batch_id
     AND c.communication_type = 'ORGANIZER_BRIEFING';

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
-- 9. Aggregated batch status & list RPCs (0 PII, 0 HTML, 0 unconfirmed previews)
-- =============================================================================

CREATE OR REPLACE FUNCTION public.oak_get_briefing_batch_status(
  p_actor_user_id UUID,
  p_event_id UUID,
  p_batch_id UUID,
  p_allowed_roles TEXT[] DEFAULT ARRAY['ORG_OWNER', 'ORG_MANAGER', 'ORG_VIEWER']::text[]
)
RETURNS TABLE (
  batch_id UUID,
  event_id UUID,
  provider TEXT,
  total_recipients INTEGER,
  sent_count INTEGER,
  pending_count INTEGER,
  failed_count INTEGER,
  created_at_utc TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
SET lock_timeout = '5s'
SET statement_timeout = '30s'
AS $$
DECLARE
  v_access RECORD;
  v_batch RECORD;
  v_counts RECORD;
BEGIN
  IF NOT public.oak_is_privileged_system_scope(ARRAY['SYSTEM_COMPENSATION']::text[]) THEN
    RAISE EXCEPTION 'OAK_FORBIDDEN: SYSTEM_COMPENSATION scope is required.'
      USING ERRCODE = '42501';
  END IF;

  IF p_batch_id IS NULL THEN
    RAISE EXCEPTION 'OAK_INVALID_ARGUMENT: batch_id is required.'
      USING ERRCODE = '22023';
  END IF;

  SELECT *
    INTO v_access
    FROM public.oak_assert_briefing_event_access(
      p_actor_user_id,
      p_event_id,
      p_allowed_roles,
      TRUE
    );

  SELECT bb.batch_id, bb.event_id, bb.created_at_utc
    INTO v_batch
    FROM public.briefing_batches AS bb
   WHERE bb.batch_id = p_batch_id
     AND bb.event_id = p_event_id
     AND bb.organization_id = v_access.organization_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'OAK_NOT_FOUND: Briefing batch not found.'
      USING ERRCODE = 'P0002';
  END IF;

  SELECT COUNT(*)::integer AS total_recipients,
         COUNT(*) FILTER (WHERE c.status = 'SENT')::integer AS sent_count,
         COUNT(*) FILTER (WHERE c.status = 'PENDING')::integer AS pending_count,
         COUNT(*) FILTER (WHERE c.status = 'FAILED')::integer AS failed_count
    INTO v_counts
    FROM public.communication_logs AS c
   WHERE c.event_id = p_event_id
     AND c.batch_id = p_batch_id
     AND c.communication_type = 'ORGANIZER_BRIEFING';

  batch_id := v_batch.batch_id;
  event_id := v_batch.event_id;
  provider := 'resend_sandbox';
  total_recipients := COALESCE(v_counts.total_recipients, 0);
  sent_count := COALESCE(v_counts.sent_count, 0);
  pending_count := COALESCE(v_counts.pending_count, 0);
  failed_count := COALESCE(v_counts.failed_count, 0);
  created_at_utc := v_batch.created_at_utc;
  RETURN NEXT;
END;
$$;

CREATE OR REPLACE FUNCTION public.oak_list_briefing_batches(
  p_actor_user_id UUID,
  p_event_id UUID,
  p_limit INTEGER DEFAULT 25,
  p_offset INTEGER DEFAULT 0
)
RETURNS TABLE (
  batch_id UUID,
  event_id UUID,
  provider TEXT,
  total_recipients INTEGER,
  sent_count INTEGER,
  pending_count INTEGER,
  failed_count INTEGER,
  created_at_utc TIMESTAMPTZ,
  total_items INTEGER
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
SET lock_timeout = '5s'
SET statement_timeout = '30s'
AS $$
DECLARE
  v_access RECORD;
  v_total INTEGER;
  v_has_rows BOOLEAN := FALSE;
  v_row RECORD;
BEGIN
  IF NOT public.oak_is_privileged_system_scope(ARRAY['SYSTEM_COMPENSATION']::text[]) THEN
    RAISE EXCEPTION 'OAK_FORBIDDEN: SYSTEM_COMPENSATION scope is required.'
      USING ERRCODE = '42501';
  END IF;

  IF p_limit IS NULL OR p_limit < 1 OR p_limit > 50
    OR p_offset IS NULL OR p_offset < 0
  THEN
    RAISE EXCEPTION 'OAK_INVALID_ARGUMENT: Pagination bounds are invalid.'
      USING ERRCODE = '22023';
  END IF;

  SELECT *
    INTO v_access
    FROM public.oak_assert_briefing_event_access(
      p_actor_user_id,
      p_event_id,
      ARRAY['ORG_OWNER', 'ORG_MANAGER', 'ORG_VIEWER']::text[],
      FALSE
    );

  SELECT COUNT(*)::integer
    INTO v_total
    FROM public.briefing_batches AS bb
   WHERE bb.event_id = p_event_id
     AND bb.organization_id = v_access.organization_id
     AND bb.batch_id IS NOT NULL
     AND EXISTS (
       SELECT 1
         FROM public.communication_logs AS c
        WHERE c.event_id = p_event_id
          AND c.batch_id = bb.batch_id
          AND c.communication_type = 'ORGANIZER_BRIEFING'
     );

  FOR v_row IN
    SELECT bb.batch_id AS res_batch_id,
           bb.event_id AS res_event_id,
           'resend_sandbox'::text AS res_provider,
           COUNT(c.id)::integer AS res_total_recipients,
           COUNT(c.id) FILTER (WHERE c.status = 'SENT')::integer AS res_sent_count,
           COUNT(c.id) FILTER (WHERE c.status = 'PENDING')::integer AS res_pending_count,
           COUNT(c.id) FILTER (WHERE c.status = 'FAILED')::integer AS res_failed_count,
           bb.created_at_utc AS res_created_at_utc
      FROM public.briefing_batches AS bb
      JOIN public.communication_logs AS c
        ON c.event_id = bb.event_id
       AND c.batch_id = bb.batch_id
       AND c.communication_type = 'ORGANIZER_BRIEFING'
     WHERE bb.event_id = p_event_id
       AND bb.organization_id = v_access.organization_id
       AND bb.batch_id IS NOT NULL
     GROUP BY bb.batch_id, bb.event_id, bb.created_at_utc
     ORDER BY bb.created_at_utc DESC, bb.batch_id ASC
     LIMIT p_limit
     OFFSET p_offset
  LOOP
    v_has_rows := TRUE;
    batch_id := v_row.res_batch_id;
    event_id := v_row.res_event_id;
    provider := v_row.res_provider;
    total_recipients := v_row.res_total_recipients;
    sent_count := v_row.res_sent_count;
    pending_count := v_row.res_pending_count;
    failed_count := v_row.res_failed_count;
    created_at_utc := v_row.res_created_at_utc;
    total_items := v_total;
    RETURN NEXT;
  END LOOP;

  IF NOT v_has_rows THEN
    batch_id := NULL;
    event_id := NULL;
    provider := NULL;
    total_recipients := NULL;
    sent_count := NULL;
    pending_count := NULL;
    failed_count := NULL;
    created_at_utc := NULL;
    total_items := v_total;
    RETURN NEXT;
  END IF;
END;
$$;

-- =============================================================================
-- 10. Least-Privilege Function ACLs (service_role / SYSTEM_COMPENSATION only)
-- =============================================================================

REVOKE ALL ON FUNCTION public.oak_assert_briefing_event_access(UUID, UUID, TEXT[], BOOLEAN)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.oak_resolve_briefing_recipients(UUID, UUID, UUID[], UUID[], TEXT[])
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.oak_store_briefing_preview(UUID, UUID, TEXT, TIMESTAMPTZ, TEXT, TEXT, TEXT, INTEGER, TIMESTAMPTZ)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.oak_commit_briefing_batch(UUID, UUID, UUID, TEXT, TEXT, TEXT, TEXT, TEXT, UUID[], UUID[], UUID, TEXT, TIMESTAMPTZ)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.oak_claim_briefing_batch_outbox(UUID, UUID, UUID, TEXT, INTEGER, INTEGER, TIMESTAMPTZ)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.oak_mark_briefing_outbox_sent(UUID, UUID, TEXT, TIMESTAMPTZ)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.oak_mark_briefing_outbox_failed(UUID, UUID, TEXT, BOOLEAN, INTEGER, INTEGER, TIMESTAMPTZ)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.oak_get_briefing_batch_status(UUID, UUID, UUID, TEXT[])
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.oak_list_briefing_batches(UUID, UUID, INTEGER, INTEGER)
  FROM PUBLIC, anon, authenticated;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'oak_app_runtime') THEN
    REVOKE ALL ON FUNCTION public.oak_assert_briefing_event_access(UUID, UUID, TEXT[], BOOLEAN) FROM oak_app_runtime;
    REVOKE ALL ON FUNCTION public.oak_resolve_briefing_recipients(UUID, UUID, UUID[], UUID[], TEXT[]) FROM oak_app_runtime;
    REVOKE ALL ON FUNCTION public.oak_store_briefing_preview(UUID, UUID, TEXT, TIMESTAMPTZ, TEXT, TEXT, TEXT, INTEGER, TIMESTAMPTZ) FROM oak_app_runtime;
    REVOKE ALL ON FUNCTION public.oak_commit_briefing_batch(UUID, UUID, UUID, TEXT, TEXT, TEXT, TEXT, TEXT, UUID[], UUID[], UUID, TEXT, TIMESTAMPTZ) FROM oak_app_runtime;
    REVOKE ALL ON FUNCTION public.oak_claim_briefing_batch_outbox(UUID, UUID, UUID, TEXT, INTEGER, INTEGER, TIMESTAMPTZ) FROM oak_app_runtime;
    REVOKE ALL ON FUNCTION public.oak_mark_briefing_outbox_sent(UUID, UUID, TEXT, TIMESTAMPTZ) FROM oak_app_runtime;
    REVOKE ALL ON FUNCTION public.oak_mark_briefing_outbox_failed(UUID, UUID, TEXT, BOOLEAN, INTEGER, INTEGER, TIMESTAMPTZ) FROM oak_app_runtime;
    REVOKE ALL ON FUNCTION public.oak_get_briefing_batch_status(UUID, UUID, UUID, TEXT[]) FROM oak_app_runtime;
    REVOKE ALL ON FUNCTION public.oak_list_briefing_batches(UUID, UUID, INTEGER, INTEGER) FROM oak_app_runtime;
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    GRANT EXECUTE ON FUNCTION public.oak_assert_briefing_event_access(UUID, UUID, TEXT[], BOOLEAN) TO service_role;
    GRANT EXECUTE ON FUNCTION public.oak_resolve_briefing_recipients(UUID, UUID, UUID[], UUID[], TEXT[]) TO service_role;
    GRANT EXECUTE ON FUNCTION public.oak_store_briefing_preview(UUID, UUID, TEXT, TIMESTAMPTZ, TEXT, TEXT, TEXT, INTEGER, TIMESTAMPTZ) TO service_role;
    GRANT EXECUTE ON FUNCTION public.oak_commit_briefing_batch(UUID, UUID, UUID, TEXT, TEXT, TEXT, TEXT, TEXT, UUID[], UUID[], UUID, TEXT, TIMESTAMPTZ) TO service_role;
    GRANT EXECUTE ON FUNCTION public.oak_claim_briefing_batch_outbox(UUID, UUID, UUID, TEXT, INTEGER, INTEGER, TIMESTAMPTZ) TO service_role;
    GRANT EXECUTE ON FUNCTION public.oak_mark_briefing_outbox_sent(UUID, UUID, TEXT, TIMESTAMPTZ) TO service_role;
    GRANT EXECUTE ON FUNCTION public.oak_mark_briefing_outbox_failed(UUID, UUID, TEXT, BOOLEAN, INTEGER, INTEGER, TIMESTAMPTZ) TO service_role;
    GRANT EXECUTE ON FUNCTION public.oak_get_briefing_batch_status(UUID, UUID, UUID, TEXT[]) TO service_role;
    GRANT EXECUTE ON FUNCTION public.oak_list_briefing_batches(UUID, UUID, INTEGER, INTEGER) TO service_role;
  END IF;
END
$$;
