-- OAK V1 Initial Schema, Constraints, Indexes and FORCE RLS (P2-002)
-- Conforms to DOMAIN_MODEL_AND_INVARIANTS.md (sections 2-5), ADR-003 (2.2), ADR-004 (2.1),
-- CONTRACT_FREEZE_V1.md (SEC-CTRL-04, SEC-CTRL-06, SEC-CTRL-11).

SET lock_timeout = '5s';
SET statement_timeout = '30s';

-- =============================================================================
-- 1. Runtime & RLS Roles (compatible with Supabase PG and vanilla PG / PGlite)
-- =============================================================================

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    CREATE ROLE anon NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    CREATE ROLE authenticated NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'oak_app_runtime') THEN
    CREATE ROLE oak_app_runtime NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS NOINHERIT;
  END IF;
END
$$;

GRANT anon TO oak_app_runtime;
GRANT authenticated TO oak_app_runtime;
GRANT USAGE ON SCHEMA public TO anon, authenticated, oak_app_runtime;

-- =============================================================================
-- 2. Pure SQL Helper Functions (D0 Madrid allowlist, JWT claims, immutability)
-- =============================================================================

CREATE OR REPLACE FUNCTION public.oak_normalize_text(input_text TEXT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
STRICT
AS $$
  SELECT translate(
    lower(btrim(input_text)),
    'áàäâãéèëêíìïîóòöôõúùüûñçÁÀÄÂÃÉÈËÊÍÌÏÎÓÒÖÔÕÚÙÜÛÑÇ',
    'aaaaaeeeeiiiiooooouuuuncaaaaaeeeeiiiiooooouuuunc'
  );
$$;

CREATE OR REPLACE FUNCTION public.oak_is_valid_madrid_municipality(input_text TEXT)
RETURNS BOOLEAN
LANGUAGE sql
IMMUTABLE
STRICT
AS $$
  SELECT public.oak_normalize_text(input_text) = ANY (
    ARRAY[
      'alcala de henares',
      'alcobendas',
      'alcorcon',
      'alpedrete',
      'aranjuez',
      'arganda del rey',
      'becerril de la sierra',
      'boadilla del monte',
      'buitrago del lozoya',
      'bustarviejo',
      'cercedilla',
      'chinchon',
      'ciempozuelos',
      'collado mediano',
      'collado villalba',
      'colmenar viejo',
      'coslada',
      'el boalo',
      'el escorial',
      'fuenlabrada',
      'galapagar',
      'getafe',
      'guadarrama',
      'hoyo de manzanares',
      'las rozas de madrid',
      'leganes',
      'los molinos',
      'lozoya',
      'madrid',
      'majadahonda',
      'manzanares el real',
      'mejorada del campo',
      'miraflores de la sierra',
      'moralzarzal',
      'mostoles',
      'navacerrada',
      'navalcarnero',
      'paracuellos de jarama',
      'parla',
      'patones',
      'pinto',
      'pozuelo de alarcon',
      'rascafria',
      'rivas-vaciamadrid',
      'san lorenzo de el escorial',
      'san martin de valdeiglesias',
      'san sebastian de los reyes',
      'soto del real',
      'torrejon de ardoz',
      'torrelodones',
      'tres cantos',
      'valdemorillo',
      'valdemoro',
      'villanueva de la canada',
      'villaviciosa de odon'
    ]::text[]
  );
$$;

CREATE OR REPLACE FUNCTION public.oak_actor_user_id()
RETURNS UUID
LANGUAGE sql
STABLE
AS $$
  SELECT CASE
    WHEN nullif(current_setting('request.jwt.claims', true), '') IS NULL THEN NULL::uuid
    WHEN (current_setting('request.jwt.claims', true)::jsonb ->> 'sub') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      THEN (current_setting('request.jwt.claims', true)::jsonb ->> 'sub')::uuid
    ELSE NULL::uuid
  END;
$$;

CREATE OR REPLACE FUNCTION public.oak_prevent_immutable_table_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'Table %.% is immutable and append-only (SEC-CTRL-11).', TG_TABLE_SCHEMA, TG_TABLE_NAME
    USING ERRCODE = '42501';
END;
$$;

CREATE OR REPLACE FUNCTION public.oak_prevent_failed_payment_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.status = 'FAILED' THEN
    RAISE EXCEPTION 'Payment row % is in terminal FAILED state and cannot be mutated (SEC-CTRL-04).', OLD.id
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

-- =============================================================================
-- 3. Internal Migration Tracking Table
-- =============================================================================

CREATE TABLE public.oak_schema_migrations (
  version TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  checksum_sha256 TEXT NOT NULL
    CONSTRAINT oak_schema_migrations_checksum_check CHECK (checksum_sha256 ~ '^[0-9a-f]{64}$'),
  applied_at_utc TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);

-- =============================================================================
-- 4. Business Tables (17/17 Entities from DOMAIN_MODEL_AND_INVARIANTS.md)
-- =============================================================================

-- 4.1 users (identity)
CREATE TABLE public.users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT NOT NULL
    CONSTRAINT users_email_format_check CHECK (char_length(btrim(email)) > 3 AND position('@' IN email) > 1),
  platform_role TEXT NOT NULL DEFAULT 'ATHLETE'
    CONSTRAINT users_platform_role_check CHECK (platform_role IN ('ATHLETE', 'ADMIN')),
  mfa_enabled BOOLEAN NOT NULL DEFAULT false,
  email_verified_at_utc TIMESTAMPTZ,
  last_auth_at_utc TIMESTAMPTZ,
  deleted_at_utc TIMESTAMPTZ,
  created_at_utc TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  updated_at_utc TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  CONSTRAINT users_admin_mfa_check CHECK (platform_role <> 'ADMIN' OR mfa_enabled = true)
);

CREATE UNIQUE INDEX users_email_lower_uidx ON public.users (lower(email));
CREATE INDEX users_platform_role_deleted_idx ON public.users (platform_role, deleted_at_utc);

-- 4.2 athlete_profiles (athlete)
CREATE TABLE public.athlete_profiles (
  user_id UUID PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  full_name TEXT NOT NULL
    CONSTRAINT athlete_profiles_full_name_len_check CHECK (char_length(btrim(full_name)) BETWEEN 1 AND 120)
    CONSTRAINT athlete_profiles_full_name_no_html_check CHECK (full_name !~ '[<>]'),
  birth_date DATE,
  phone TEXT,
  municipality TEXT
    CONSTRAINT athlete_profiles_municipality_check CHECK (
      municipality IS NULL OR public.oak_is_valid_madrid_municipality(municipality)
    ),
  emergency_contact_name TEXT,
  emergency_contact_phone TEXT,
  preferred_disciplines TEXT[] NOT NULL DEFAULT ARRAY['trail']::text[]
    CONSTRAINT athlete_profiles_disciplines_check CHECK (
      cardinality(preferred_disciplines) >= 1
      AND preferred_disciplines <@ ARRAY['trail', 'running']::text[]
    ),
  preferred_level TEXT
    CONSTRAINT athlete_profiles_level_check CHECK (
      preferred_level IS NULL OR preferred_level IN ('INICIACION', 'MEDIO', 'AVANZADO')
    ),
  document_type TEXT,
  document_number TEXT,
  created_at_utc TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  updated_at_utc TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  CONSTRAINT athlete_profiles_blocked_by_d1_09_check CHECK (
    document_type IS NULL AND document_number IS NULL
  )
);

-- 4.3 organizations (organization)
CREATE TABLE public.organizations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT NOT NULL
    CONSTRAINT organizations_slug_format_check CHECK (
      char_length(slug) BETWEEN 3 AND 100
      AND slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'
    ),
  display_name TEXT NOT NULL
    CONSTRAINT organizations_display_name_check CHECK (char_length(btrim(display_name)) > 0),
  region TEXT NOT NULL DEFAULT 'Comunidad de Madrid'
    CONSTRAINT organizations_region_check CHECK (region = 'Comunidad de Madrid'),
  municipality TEXT NOT NULL
    CONSTRAINT organizations_municipality_check CHECK (public.oak_is_valid_madrid_municipality(municipality)),
  public_description TEXT NOT NULL DEFAULT '',
  public_contact_email TEXT NOT NULL
    CONSTRAINT organizations_contact_email_check CHECK (
      char_length(btrim(public_contact_email)) > 3 AND position('@' IN public_contact_email) > 1
    ),
  status TEXT NOT NULL DEFAULT 'ACTIVE'
    CONSTRAINT organizations_status_check CHECK (status IN ('ACTIVE', 'SUSPENDED')),
  created_at_utc TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  updated_at_utc TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  CONSTRAINT organizations_slug_key UNIQUE (slug)
);

CREATE INDEX organizations_status_municipality_idx ON public.organizations (status, municipality);

-- 4.4 organization_memberships (organization)
CREATE TABLE public.organization_memberships (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  user_id UUID REFERENCES public.users(id) ON DELETE RESTRICT,
  org_role TEXT NOT NULL
    CONSTRAINT organization_memberships_org_role_check CHECK (
      org_role IN ('ORG_OWNER', 'ORG_MANAGER', 'ORG_VIEWER')
    ),
  status TEXT NOT NULL
    CONSTRAINT organization_memberships_status_check CHECK (
      status IN ('INVITED', 'ACTIVE', 'REVOKED')
    ),
  invited_email TEXT,
  invitation_token_hash TEXT,
  invitation_expires_at_utc TIMESTAMPTZ,
  accepted_at_utc TIMESTAMPTZ,
  revoked_at_utc TIMESTAMPTZ,
  created_at_utc TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  updated_at_utc TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  CONSTRAINT organization_memberships_state_invariants_check CHECK (
    (
      status = 'INVITED'
      AND user_id IS NULL
      AND invited_email IS NOT NULL
      AND char_length(btrim(invited_email)) > 3
      AND position('@' IN invited_email) > 1
      AND invitation_token_hash IS NOT NULL
      AND invitation_token_hash ~ '^[0-9a-f]{64}$'
      AND invitation_expires_at_utc IS NOT NULL
      AND accepted_at_utc IS NULL
      AND revoked_at_utc IS NULL
    )
    OR (
      status = 'ACTIVE'
      AND user_id IS NOT NULL
      AND invited_email IS NULL
      AND invitation_token_hash IS NULL
      AND invitation_expires_at_utc IS NULL
      AND accepted_at_utc IS NOT NULL
      AND revoked_at_utc IS NULL
    )
    OR (
      status = 'REVOKED'
      AND invited_email IS NULL
      AND invitation_token_hash IS NULL
      AND invitation_expires_at_utc IS NULL
      AND revoked_at_utc IS NOT NULL
    )
  )
);

CREATE UNIQUE INDEX organization_memberships_token_hash_uidx
  ON public.organization_memberships (invitation_token_hash)
  WHERE invitation_token_hash IS NOT NULL;
CREATE UNIQUE INDEX organization_memberships_active_user_uidx
  ON public.organization_memberships (organization_id, user_id)
  WHERE status = 'ACTIVE';
CREATE UNIQUE INDEX organization_memberships_invited_email_uidx
  ON public.organization_memberships (organization_id, lower(invited_email))
  WHERE status = 'INVITED';
CREATE INDEX organization_memberships_user_status_org_idx
  ON public.organization_memberships (user_id, status, organization_id);
CREATE INDEX organization_memberships_invited_expiry_idx
  ON public.organization_memberships (status, invitation_expires_at_utc)
  WHERE status = 'INVITED';

-- 4.5 events (organizer-ops / catalog)
CREATE TABLE public.events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  slug TEXT NOT NULL
    CONSTRAINT events_slug_format_check CHECK (
      char_length(slug) BETWEEN 3 AND 100
      AND slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'
    ),
  title TEXT NOT NULL
    CONSTRAINT events_title_check CHECK (char_length(btrim(title)) > 0),
  discipline TEXT NOT NULL
    CONSTRAINT events_discipline_check CHECK (discipline IN ('trail', 'running')),
  status TEXT NOT NULL DEFAULT 'DRAFT'
    CONSTRAINT events_status_check CHECK (
      status IN ('DRAFT', 'PUBLISHED', 'CLOSED', 'CANCELLED', 'COMPLETED')
    ),
  region TEXT NOT NULL DEFAULT 'Comunidad de Madrid'
    CONSTRAINT events_region_check CHECK (region = 'Comunidad de Madrid'),
  municipality TEXT NOT NULL
    CONSTRAINT events_municipality_check CHECK (public.oak_is_valid_madrid_municipality(municipality)),
  location_name TEXT NOT NULL
    CONSTRAINT events_location_name_check CHECK (char_length(btrim(location_name)) > 0),
  starts_at_utc TIMESTAMPTZ NOT NULL,
  registration_closes_at_utc TIMESTAMPTZ NOT NULL,
  timezone TEXT NOT NULL DEFAULT 'Europe/Madrid'
    CONSTRAINT events_timezone_check CHECK (timezone = 'Europe/Madrid'),
  regulation_summary TEXT NOT NULL DEFAULT '',
  cancellation_policy_summary TEXT NOT NULL DEFAULT '',
  public_contact_email TEXT NOT NULL
    CONSTRAINT events_public_contact_email_check CHECK (
      char_length(btrim(public_contact_email)) > 3 AND position('@' IN public_contact_email) > 1
    ),
  created_at_utc TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  updated_at_utc TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  CONSTRAINT events_slug_key UNIQUE (slug),
  CONSTRAINT events_id_organization_id_key UNIQUE (id, organization_id),
  CONSTRAINT events_closes_before_starts_check CHECK (registration_closes_at_utc <= starts_at_utc)
);

CREATE INDEX events_catalog_published_idx
  ON public.events (starts_at_utc, discipline, municipality)
  WHERE status = 'PUBLISHED';
CREATE INDEX events_org_status_starts_idx
  ON public.events (organization_id, status, starts_at_utc DESC);

-- 4.6 event_private_ops (organizer-ops; ADR-003 2.2 + SEC-CTRL-11 composite FK)
CREATE TABLE public.event_private_ops (
  event_id UUID PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  internal_notes TEXT NOT NULL DEFAULT '',
  private_ops_contact_email TEXT,
  private_ops_phone TEXT,
  commercial_notes TEXT NOT NULL DEFAULT '',
  updated_at_utc TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  CONSTRAINT event_private_ops_event_org_key UNIQUE (event_id, organization_id),
  CONSTRAINT event_private_ops_event_org_fk
    FOREIGN KEY (event_id, organization_id)
    REFERENCES public.events(id, organization_id)
    ON DELETE CASCADE
);

CREATE INDEX event_private_ops_org_event_idx
  ON public.event_private_ops (organization_id, event_id);

-- 4.7 event_modalities (organizer-ops / registration)
CREATE TABLE public.event_modalities (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id UUID NOT NULL REFERENCES public.events(id) ON DELETE RESTRICT,
  name TEXT NOT NULL
    CONSTRAINT event_modalities_name_check CHECK (char_length(btrim(name)) > 0),
  distance_meters INTEGER NOT NULL
    CONSTRAINT event_modalities_distance_check CHECK (distance_meters > 0),
  elevation_gain_meters INTEGER NOT NULL DEFAULT 0
    CONSTRAINT event_modalities_elevation_check CHECK (elevation_gain_meters >= 0),
  level TEXT NOT NULL
    CONSTRAINT event_modalities_level_check CHECK (level IN ('INICIACION', 'MEDIO', 'AVANZADO')),
  time_limit_minutes INTEGER NOT NULL
    CONSTRAINT event_modalities_time_limit_check CHECK (time_limit_minutes > 0),
  capacity_limit INTEGER NOT NULL
    CONSTRAINT event_modalities_capacity_limit_check CHECK (capacity_limit >= 1),
  reserved_count INTEGER NOT NULL DEFAULT 0
    CONSTRAINT event_modalities_reserved_nonneg_check CHECK (reserved_count >= 0),
  created_at_utc TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  updated_at_utc TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  CONSTRAINT event_modalities_event_name_key UNIQUE (event_id, name),
  CONSTRAINT event_modalities_id_event_key UNIQUE (id, event_id),
  CONSTRAINT event_modalities_capacity_guard_check CHECK (
    reserved_count >= 0 AND reserved_count <= capacity_limit
  )
);

CREATE INDEX event_modalities_event_level_dist_idx
  ON public.event_modalities (event_id, level, distance_meters);

-- 4.8 price_tiers (organizer-ops / catalog)
CREATE TABLE public.price_tiers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_modality_id UUID NOT NULL REFERENCES public.event_modalities(id) ON DELETE RESTRICT,
  label TEXT NOT NULL
    CONSTRAINT price_tiers_label_check CHECK (char_length(btrim(label)) > 0),
  amount_cents INTEGER NOT NULL
    CONSTRAINT price_tiers_amount_check CHECK (amount_cents >= 0),
  management_fee_cents INTEGER NOT NULL DEFAULT 0
    CONSTRAINT price_tiers_fee_check CHECK (management_fee_cents >= 0),
  total_cents INTEGER NOT NULL
    CONSTRAINT price_tiers_total_nonneg_check CHECK (total_cents >= 0),
  currency TEXT NOT NULL DEFAULT 'EUR'
    CONSTRAINT price_tiers_currency_check CHECK (currency = 'EUR'),
  valid_from_utc TIMESTAMPTZ NOT NULL,
  valid_until_utc TIMESTAMPTZ NOT NULL,
  max_quantity INTEGER NOT NULL
    CONSTRAINT price_tiers_max_qty_check CHECK (max_quantity >= 1),
  created_at_utc TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  updated_at_utc TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  CONSTRAINT price_tiers_modality_label_key UNIQUE (event_modality_id, label),
  CONSTRAINT price_tiers_id_modality_key UNIQUE (id, event_modality_id),
  CONSTRAINT price_tiers_total_sum_check CHECK (total_cents = amount_cents + management_fee_cents),
  CONSTRAINT price_tiers_validity_window_check CHECK (valid_from_utc <= valid_until_utc)
);

CREATE INDEX price_tiers_modality_window_idx
  ON public.price_tiers (event_modality_id, valid_from_utc, valid_until_utc);

-- 4.9 event_media (organizer-ops / catalog)
CREATE TABLE public.event_media (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id UUID NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  sort_order INTEGER NOT NULL DEFAULT 0
    CONSTRAINT event_media_sort_order_check CHECK (sort_order >= 0),
  storage_path TEXT NOT NULL
    CONSTRAINT event_media_storage_path_check CHECK (char_length(btrim(storage_path)) > 0),
  mime_type TEXT NOT NULL
    CONSTRAINT event_media_mime_type_check CHECK (
      mime_type IN ('image/webp', 'image/avif', 'image/jpeg', 'image/png')
    ),
  size_bytes INTEGER NOT NULL
    CONSTRAINT event_media_size_bytes_check CHECK (size_bytes BETWEEN 1 AND 5242880),
  width_px INTEGER NOT NULL
    CONSTRAINT event_media_width_check CHECK (width_px > 0),
  height_px INTEGER NOT NULL
    CONSTRAINT event_media_height_check CHECK (height_px > 0),
  exif_stripped BOOLEAN NOT NULL
    CONSTRAINT event_media_exif_check CHECK (exif_stripped = true),
  is_decorative BOOLEAN NOT NULL DEFAULT false,
  alt_text TEXT NOT NULL DEFAULT '',
  rights_owner TEXT NOT NULL
    CONSTRAINT event_media_rights_owner_check CHECK (char_length(btrim(rights_owner)) > 0),
  provenance_note TEXT NOT NULL DEFAULT '',
  created_at_utc TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  CONSTRAINT event_media_storage_path_key UNIQUE (storage_path),
  CONSTRAINT event_media_alt_text_required_check CHECK (
    is_decorative OR char_length(btrim(alt_text)) > 0
  )
);

CREATE INDEX event_media_event_sort_idx ON public.event_media (event_id, sort_order);

-- 4.10 favourites (catalog)
CREATE TABLE public.favourites (
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  event_id UUID NOT NULL REFERENCES public.events(id) ON DELETE RESTRICT,
  created_at_utc TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  PRIMARY KEY (user_id, event_id)
);

CREATE INDEX favourites_user_created_idx ON public.favourites (user_id, created_at_utc DESC);

-- 4.11 registrations (registration)
CREATE TABLE public.registrations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  registration_code TEXT NOT NULL
    CONSTRAINT registrations_code_check CHECK (
      registration_code ~ '^OAK-(?:[A-Z0-9]{4}-[A-Z0-9]{4}|DEMO-[0-9]{4}-[0-9]{4})$'
    ),
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  event_id UUID NOT NULL REFERENCES public.events(id) ON DELETE RESTRICT,
  event_modality_id UUID NOT NULL REFERENCES public.event_modalities(id) ON DELETE RESTRICT,
  price_tier_id UUID NOT NULL REFERENCES public.price_tiers(id) ON DELETE RESTRICT,
  status TEXT NOT NULL DEFAULT 'DRAFT'
    CONSTRAINT registrations_status_check CHECK (
      status IN ('DRAFT', 'PENDING_PAYMENT', 'CONFIRMED', 'CANCELLED', 'REFUNDED')
    ),
  unit_amount_cents INTEGER NOT NULL
    CONSTRAINT registrations_unit_amount_check CHECK (unit_amount_cents >= 0),
  fee_cents INTEGER NOT NULL DEFAULT 0
    CONSTRAINT registrations_fee_check CHECK (fee_cents >= 0),
  total_cents INTEGER NOT NULL
    CONSTRAINT registrations_total_nonneg_check CHECK (total_cents >= 0),
  currency TEXT NOT NULL DEFAULT 'EUR'
    CONSTRAINT registrations_currency_check CHECK (currency = 'EUR'),
  draft_expires_at_utc TIMESTAMPTZ,
  reserved_until_utc TIMESTAMPTZ,
  confirmed_at_utc TIMESTAMPTZ,
  created_at_utc TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  updated_at_utc TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  CONSTRAINT registrations_code_key UNIQUE (registration_code),
  CONSTRAINT registrations_modality_event_fk
    FOREIGN KEY (event_modality_id, event_id)
    REFERENCES public.event_modalities(id, event_id)
    ON DELETE RESTRICT,
  CONSTRAINT registrations_tier_modality_fk
    FOREIGN KEY (price_tier_id, event_modality_id)
    REFERENCES public.price_tiers(id, event_modality_id)
    ON DELETE RESTRICT,
  CONSTRAINT registrations_total_sum_check CHECK (total_cents = unit_amount_cents + fee_cents),
  CONSTRAINT registrations_confirmed_at_check CHECK (
    status <> 'CONFIRMED' OR confirmed_at_utc IS NOT NULL
  ),
  CONSTRAINT registrations_reserved_until_check CHECK (
    status <> 'PENDING_PAYMENT' OR reserved_until_utc IS NOT NULL
  )
);

CREATE UNIQUE INDEX registrations_active_user_modality_uidx
  ON public.registrations (user_id, event_modality_id)
  WHERE status IN ('PENDING_PAYMENT', 'CONFIRMED');
CREATE UNIQUE INDEX registrations_draft_user_modality_uidx
  ON public.registrations (user_id, event_modality_id)
  WHERE status = 'DRAFT';
CREATE INDEX registrations_pending_ttl_idx
  ON public.registrations (status, reserved_until_utc)
  WHERE status = 'PENDING_PAYMENT';
CREATE INDEX registrations_draft_ttl_idx
  ON public.registrations (status, draft_expires_at_utc)
  WHERE status = 'DRAFT';
CREATE INDEX registrations_user_status_confirmed_idx
  ON public.registrations (user_id, status, confirmed_at_utc DESC);
CREATE INDEX registrations_event_mod_status_created_idx
  ON public.registrations (event_id, event_modality_id, status, created_at_utc DESC);

-- 4.12 consent_records (athlete, immutable append-only)
CREATE TABLE public.consent_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  registration_id UUID REFERENCES public.registrations(id) ON DELETE RESTRICT,
  purpose TEXT NOT NULL
    CONSTRAINT consent_records_purpose_check CHECK (
      purpose IN (
        'ACCOUNT_PRIVACY_POLICY',
        'EVENT_REGULATION_ACCEPTANCE',
        'EVENT_COMMUNICATIONS'
      )
    ),
  consent_version TEXT NOT NULL
    CONSTRAINT consent_records_version_check CHECK (char_length(btrim(consent_version)) > 0),
  granted BOOLEAN NOT NULL,
  acted_at_utc TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  actor_id UUID NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  evidence_context TEXT
);

CREATE INDEX consent_records_user_purpose_acted_idx
  ON public.consent_records (user_id, purpose, acted_at_utc DESC);
CREATE INDEX consent_records_registration_purpose_idx
  ON public.consent_records (registration_id, purpose);

CREATE TRIGGER consent_records_immutable_trg
  BEFORE UPDATE OR DELETE ON public.consent_records
  FOR EACH ROW
  EXECUTE FUNCTION public.oak_prevent_immutable_table_mutation();

-- 4.13 registration_participants (registration)
CREATE TABLE public.registration_participants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  registration_id UUID NOT NULL REFERENCES public.registrations(id) ON DELETE RESTRICT,
  full_name TEXT NOT NULL
    CONSTRAINT registration_participants_full_name_check CHECK (
      char_length(btrim(full_name)) BETWEEN 1 AND 120
      AND full_name !~ '[<>]'
    ),
  email TEXT NOT NULL
    CONSTRAINT registration_participants_email_check CHECK (
      char_length(btrim(email)) > 3 AND position('@' IN email) > 1
    ),
  birth_date DATE,
  phone TEXT,
  emergency_contact TEXT,
  club_or_team TEXT,
  document_type TEXT,
  document_number TEXT,
  anonymized_at_utc TIMESTAMPTZ,
  created_at_utc TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  updated_at_utc TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  CONSTRAINT registration_participants_registration_id_key UNIQUE (registration_id),
  CONSTRAINT registration_participants_blocked_by_d1_09_check CHECK (
    document_type IS NULL AND document_number IS NULL
  )
);

CREATE INDEX registration_participants_reg_anon_idx
  ON public.registration_participants (registration_id, anonymized_at_utc);

-- 4.14 payments (payments; SEC-CTRL-04 partial unique indexes)
CREATE TABLE public.payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  registration_id UUID NOT NULL REFERENCES public.registrations(id) ON DELETE RESTRICT,
  reconciled_from_payment_id UUID REFERENCES public.payments(id) ON DELETE RESTRICT,
  provider TEXT NOT NULL DEFAULT 'stripe_test'
    CONSTRAINT payments_provider_check CHECK (provider = 'stripe_test'),
  mode TEXT NOT NULL DEFAULT 'test'
    CONSTRAINT payments_mode_check CHECK (mode = 'test'),
  status TEXT NOT NULL DEFAULT 'CREATED'
    CONSTRAINT payments_status_check CHECK (
      status IN ('CREATED', 'REQUIRES_ACTION', 'SUCCEEDED', 'FAILED', 'REFUNDED')
    ),
  amount_cents INTEGER NOT NULL
    CONSTRAINT payments_amount_check CHECK (amount_cents >= 0),
  currency TEXT NOT NULL DEFAULT 'EUR'
    CONSTRAINT payments_currency_check CHECK (currency = 'EUR'),
  idempotency_key TEXT NOT NULL
    CONSTRAINT payments_idempotency_key_check CHECK (char_length(btrim(idempotency_key)) > 0),
  provider_checkout_session_id TEXT,
  provider_payment_intent_id TEXT,
  created_at_utc TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  succeeded_at_utc TIMESTAMPTZ,
  refunded_at_utc TIMESTAMPTZ,
  CONSTRAINT payments_idempotency_key_key UNIQUE (idempotency_key),
  CONSTRAINT payments_succeeded_at_check CHECK (
    status <> 'SUCCEEDED' OR succeeded_at_utc IS NOT NULL
  ),
  CONSTRAINT payments_refunded_at_check CHECK (
    status <> 'REFUNDED' OR refunded_at_utc IS NOT NULL
  )
);

CREATE UNIQUE INDEX payments_checkout_session_active_uidx
  ON public.payments (provider_checkout_session_id)
  WHERE provider_checkout_session_id IS NOT NULL AND status <> 'FAILED';
CREATE UNIQUE INDEX payments_payment_intent_active_uidx
  ON public.payments (provider_payment_intent_id)
  WHERE provider_payment_intent_id IS NOT NULL AND status <> 'FAILED';
CREATE UNIQUE INDEX payments_active_registration_uidx
  ON public.payments (registration_id)
  WHERE status IN ('CREATED', 'REQUIRES_ACTION', 'SUCCEEDED');
CREATE INDEX payments_reg_created_idx
  ON public.payments (registration_id, created_at_utc DESC);
CREATE INDEX payments_status_created_idx
  ON public.payments (status, created_at_utc);

CREATE TRIGGER payments_failed_immutable_trg
  BEFORE UPDATE ON public.payments
  FOR EACH ROW
  EXECUTE FUNCTION public.oak_prevent_failed_payment_mutation();

-- 4.15 payment_webhook_events (payments)
CREATE TABLE public.payment_webhook_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  provider TEXT NOT NULL DEFAULT 'stripe'
    CONSTRAINT payment_webhook_events_provider_check CHECK (provider = 'stripe'),
  provider_event_id TEXT NOT NULL
    CONSTRAINT payment_webhook_events_event_id_check CHECK (char_length(btrim(provider_event_id)) > 0),
  event_type TEXT NOT NULL
    CONSTRAINT payment_webhook_events_type_check CHECK (char_length(btrim(event_type)) > 0),
  processing_status TEXT NOT NULL DEFAULT 'RECEIVED'
    CONSTRAINT payment_webhook_events_status_check CHECK (
      processing_status IN (
        'RECEIVED',
        'PROCESSED',
        'IGNORED_OUT_OF_ORDER',
        'LATE_SETTLEMENT_CONFLICT',
        'LATE_SETTLEMENT_REFUND_INITIATED',
        'FAILED'
      )
    ),
  payment_id UUID REFERENCES public.payments(id) ON DELETE RESTRICT,
  sanitized_summary JSONB NOT NULL DEFAULT '{}'::jsonb,
  received_at_utc TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  processed_at_utc TIMESTAMPTZ,
  CONSTRAINT payment_webhook_events_provider_event_id_key UNIQUE (provider_event_id)
);

CREATE INDEX payment_webhook_events_status_received_idx
  ON public.payment_webhook_events (processing_status, received_at_utc);

-- 4.16 communication_logs (communications)
CREATE TABLE public.communication_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  idempotency_key TEXT NOT NULL
    CONSTRAINT communication_logs_idempotency_key_check CHECK (char_length(btrim(idempotency_key)) > 0),
  registration_id UUID REFERENCES public.registrations(id) ON DELETE RESTRICT,
  event_id UUID NOT NULL REFERENCES public.events(id) ON DELETE RESTRICT,
  recipient_user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  communication_type TEXT NOT NULL
    CONSTRAINT communication_logs_type_check CHECK (
      communication_type IN ('REGISTRATION_CONFIRMATION', 'ORGANIZER_BRIEFING')
    ),
  provider TEXT NOT NULL DEFAULT 'resend_sandbox'
    CONSTRAINT communication_logs_provider_check CHECK (provider = 'resend_sandbox'),
  provider_message_id TEXT,
  status TEXT NOT NULL DEFAULT 'PENDING'
    CONSTRAINT communication_logs_status_check CHECK (status IN ('PENDING', 'SENT', 'FAILED')),
  template_version TEXT NOT NULL
    CONSTRAINT communication_logs_template_version_check CHECK (char_length(btrim(template_version)) > 0),
  created_at_utc TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  sent_at_utc TIMESTAMPTZ,
  CONSTRAINT communication_logs_idempotency_key_key UNIQUE (idempotency_key)
);

CREATE INDEX communication_logs_status_created_idx
  ON public.communication_logs (status, created_at_utc);
CREATE INDEX communication_logs_event_type_created_idx
  ON public.communication_logs (event_id, communication_type, created_at_utc DESC);

-- 4.17 audit_logs (audit-observability, immutable append-only)
CREATE TABLE public.audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at_utc TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  correlation_id UUID NOT NULL,
  actor_id UUID REFERENCES public.users(id) ON DELETE RESTRICT,
  actor_role TEXT NOT NULL
    CONSTRAINT audit_logs_actor_role_check CHECK (
      actor_role IN (
        'ANONYMOUS',
        'ATHLETE',
        'ORG_OWNER',
        'ORG_MANAGER',
        'ORG_VIEWER',
        'ADMIN',
        'SYSTEM_WEBHOOK',
        'SYSTEM_COMPENSATION'
      )
    ),
  organization_id UUID REFERENCES public.organizations(id) ON DELETE RESTRICT,
  action TEXT NOT NULL
    CONSTRAINT audit_logs_action_check CHECK (char_length(btrim(action)) > 0),
  resource_type TEXT NOT NULL
    CONSTRAINT audit_logs_resource_type_check CHECK (char_length(btrim(resource_type)) > 0),
  resource_id UUID,
  reason TEXT,
  metadata_safe JSONB NOT NULL DEFAULT '{}'::jsonb,
  CONSTRAINT audit_logs_admin_reason_check CHECK (
    actor_role <> 'ADMIN' OR (reason IS NOT NULL AND char_length(btrim(reason)) > 0)
  ),
  CONSTRAINT audit_logs_actor_id_consistency_check CHECK (
    actor_role IN ('ANONYMOUS', 'SYSTEM_WEBHOOK', 'SYSTEM_COMPENSATION')
    OR actor_id IS NOT NULL
  )
);

CREATE INDEX audit_logs_org_created_idx
  ON public.audit_logs (organization_id, created_at_utc DESC);
CREATE INDEX audit_logs_resource_created_idx
  ON public.audit_logs (resource_type, resource_id, created_at_utc DESC);
CREATE INDEX audit_logs_correlation_idx
  ON public.audit_logs (correlation_id);
CREATE INDEX audit_logs_actor_role_created_idx
  ON public.audit_logs (actor_role, created_at_utc DESC);

CREATE TRIGGER audit_logs_immutable_trg
  BEFORE UPDATE OR DELETE ON public.audit_logs
  FOR EACH ROW
  EXECUTE FUNCTION public.oak_prevent_immutable_table_mutation();

-- =============================================================================
-- 5. SECURITY DEFINER RLS Predicates (anti-recursion, actor derived from JWT)
-- =============================================================================

CREATE OR REPLACE FUNCTION public.oak_actor_stored_platform_role()
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT u.platform_role
  FROM public.users u
  WHERE u.id = public.oak_actor_user_id()
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.oak_is_org_member(
  p_organization_id UUID,
  p_allowed_roles TEXT[] DEFAULT ARRAY['ORG_OWNER', 'ORG_MANAGER', 'ORG_VIEWER']::text[]
)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.organization_memberships om
    WHERE om.organization_id = p_organization_id
      AND om.user_id = public.oak_actor_user_id()
      AND om.status = 'ACTIVE'
      AND om.org_role = ANY (p_allowed_roles)
  );
$$;

CREATE OR REPLACE FUNCTION public.oak_is_org_member_of_event(
  p_event_id UUID,
  p_allowed_roles TEXT[] DEFAULT ARRAY['ORG_OWNER', 'ORG_MANAGER', 'ORG_VIEWER']::text[]
)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.events e
    JOIN public.organization_memberships om
      ON om.organization_id = e.organization_id
    WHERE e.id = p_event_id
      AND om.user_id = public.oak_actor_user_id()
      AND om.status = 'ACTIVE'
      AND om.org_role = ANY (p_allowed_roles)
  );
$$;

CREATE OR REPLACE FUNCTION public.oak_user_has_registration_for_event(p_event_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.registrations r
    WHERE r.event_id = p_event_id
      AND r.user_id = public.oak_actor_user_id()
  );
$$;

CREATE OR REPLACE FUNCTION public.oak_can_read_event(p_event_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.events e
    WHERE e.id = p_event_id
      AND (
        e.status = 'PUBLISHED'
        OR public.oak_is_org_member(e.organization_id)
        OR public.oak_user_has_registration_for_event(e.id)
      )
  );
$$;

REVOKE ALL ON FUNCTION public.oak_normalize_text(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.oak_is_valid_madrid_municipality(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.oak_actor_user_id() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.oak_prevent_immutable_table_mutation() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.oak_prevent_failed_payment_mutation() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.oak_actor_stored_platform_role() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.oak_is_org_member(UUID, TEXT[]) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.oak_is_org_member_of_event(UUID, TEXT[]) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.oak_user_has_registration_for_event(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.oak_can_read_event(UUID) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.oak_normalize_text(TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.oak_is_valid_madrid_municipality(TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.oak_actor_user_id() TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.oak_actor_stored_platform_role() TO authenticated;
GRANT EXECUTE ON FUNCTION public.oak_is_org_member(UUID, TEXT[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.oak_is_org_member_of_event(UUID, TEXT[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.oak_user_has_registration_for_event(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.oak_can_read_event(UUID) TO authenticated;

-- =============================================================================
-- 6. Least-Privilege Grants & Append-Only Revocations (SEC-CTRL-11)
-- =============================================================================

REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC, oak_app_runtime, anon, authenticated;

GRANT SELECT ON public.organizations, public.events, public.event_modalities, public.price_tiers, public.event_media
  TO anon;

GRANT SELECT, INSERT, UPDATE ON public.users TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.athlete_profiles TO authenticated;
GRANT SELECT, INSERT ON public.consent_records TO authenticated;
GRANT SELECT, UPDATE ON public.organizations TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.organization_memberships TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON
  public.events,
  public.event_private_ops,
  public.event_modalities,
  public.price_tiers,
  public.event_media,
  public.registrations,
  public.registration_participants
  TO authenticated;
GRANT SELECT, INSERT, DELETE ON public.favourites TO authenticated;
GRANT SELECT ON public.payments TO authenticated;
GRANT SELECT, INSERT ON public.communication_logs TO authenticated;
GRANT SELECT, INSERT ON public.audit_logs TO authenticated;

REVOKE UPDATE, DELETE ON public.consent_records, public.audit_logs
  FROM PUBLIC, oak_app_runtime, anon, authenticated;

-- =============================================================================
-- 7. ENABLE & FORCE ROW LEVEL SECURITY on 17/17 Business Tables (SEC-CTRL-11)
-- =============================================================================

ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.users FORCE ROW LEVEL SECURITY;

ALTER TABLE public.athlete_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.athlete_profiles FORCE ROW LEVEL SECURITY;

ALTER TABLE public.consent_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.consent_records FORCE ROW LEVEL SECURITY;

ALTER TABLE public.organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organizations FORCE ROW LEVEL SECURITY;

ALTER TABLE public.organization_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organization_memberships FORCE ROW LEVEL SECURITY;

ALTER TABLE public.events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.events FORCE ROW LEVEL SECURITY;

ALTER TABLE public.event_private_ops ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.event_private_ops FORCE ROW LEVEL SECURITY;

ALTER TABLE public.event_modalities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.event_modalities FORCE ROW LEVEL SECURITY;

ALTER TABLE public.price_tiers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.price_tiers FORCE ROW LEVEL SECURITY;

ALTER TABLE public.event_media ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.event_media FORCE ROW LEVEL SECURITY;

ALTER TABLE public.favourites ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.favourites FORCE ROW LEVEL SECURITY;

ALTER TABLE public.registrations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.registrations FORCE ROW LEVEL SECURITY;

ALTER TABLE public.registration_participants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.registration_participants FORCE ROW LEVEL SECURITY;

ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payments FORCE ROW LEVEL SECURITY;

ALTER TABLE public.payment_webhook_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_webhook_events FORCE ROW LEVEL SECURITY;

ALTER TABLE public.communication_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.communication_logs FORCE ROW LEVEL SECURITY;

ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs FORCE ROW LEVEL SECURITY;

-- =============================================================================
-- 8. Row Level Security Policies (ADR-003 2.2 Deny-by-Default)
-- =============================================================================

-- 8.1 users
CREATE POLICY users_select_self
  ON public.users
  FOR SELECT
  TO authenticated
  USING (id = public.oak_actor_user_id());

CREATE POLICY users_insert_self_athlete
  ON public.users
  FOR INSERT
  TO authenticated
  WITH CHECK (id = public.oak_actor_user_id() AND platform_role = 'ATHLETE');

CREATE POLICY users_update_self
  ON public.users
  FOR UPDATE
  TO authenticated
  USING (id = public.oak_actor_user_id())
  WITH CHECK (
    id = public.oak_actor_user_id()
    AND platform_role = COALESCE(public.oak_actor_stored_platform_role(), 'ATHLETE')
  );

-- 8.2 athlete_profiles
CREATE POLICY athlete_profiles_select_self
  ON public.athlete_profiles
  FOR SELECT
  TO authenticated
  USING (user_id = public.oak_actor_user_id());

CREATE POLICY athlete_profiles_insert_self
  ON public.athlete_profiles
  FOR INSERT
  TO authenticated
  WITH CHECK (user_id = public.oak_actor_user_id());

CREATE POLICY athlete_profiles_update_self
  ON public.athlete_profiles
  FOR UPDATE
  TO authenticated
  USING (user_id = public.oak_actor_user_id())
  WITH CHECK (user_id = public.oak_actor_user_id());

CREATE POLICY athlete_profiles_delete_self
  ON public.athlete_profiles
  FOR DELETE
  TO authenticated
  USING (user_id = public.oak_actor_user_id());

-- 8.3 consent_records (append-only: SELECT + INSERT only)
CREATE POLICY consent_records_select_self
  ON public.consent_records
  FOR SELECT
  TO authenticated
  USING (user_id = public.oak_actor_user_id());

CREATE POLICY consent_records_insert_self
  ON public.consent_records
  FOR INSERT
  TO authenticated
  WITH CHECK (
    user_id = public.oak_actor_user_id()
    AND actor_id = public.oak_actor_user_id()
  );

-- 8.4 organizations
CREATE POLICY organizations_select_anon_published
  ON public.organizations
  FOR SELECT
  TO anon
  USING (
    status = 'ACTIVE'
    AND EXISTS (
      SELECT 1
      FROM public.events e
      WHERE e.organization_id = organizations.id
        AND e.status = 'PUBLISHED'
    )
  );

CREATE POLICY organizations_select_authenticated
  ON public.organizations
  FOR SELECT
  TO authenticated
  USING (
    public.oak_is_org_member(id)
    OR (
      status = 'ACTIVE'
      AND EXISTS (
        SELECT 1
        FROM public.events e
        WHERE e.organization_id = organizations.id
          AND (
            e.status = 'PUBLISHED'
            OR public.oak_user_has_registration_for_event(e.id)
          )
      )
    )
  );

CREATE POLICY organizations_update_owner
  ON public.organizations
  FOR UPDATE
  TO authenticated
  USING (public.oak_is_org_member(id, ARRAY['ORG_OWNER']::text[]))
  WITH CHECK (public.oak_is_org_member(id, ARRAY['ORG_OWNER']::text[]));

-- 8.5 organization_memberships
CREATE POLICY organization_memberships_select_self_or_org
  ON public.organization_memberships
  FOR SELECT
  TO authenticated
  USING (
    user_id = public.oak_actor_user_id()
    OR public.oak_is_org_member(organization_id)
  );

CREATE POLICY organization_memberships_insert_owner
  ON public.organization_memberships
  FOR INSERT
  TO authenticated
  WITH CHECK (
    status = 'INVITED'
    AND public.oak_is_org_member(organization_id, ARRAY['ORG_OWNER']::text[])
  );

CREATE POLICY organization_memberships_update_owner
  ON public.organization_memberships
  FOR UPDATE
  TO authenticated
  USING (public.oak_is_org_member(organization_id, ARRAY['ORG_OWNER']::text[]))
  WITH CHECK (public.oak_is_org_member(organization_id, ARRAY['ORG_OWNER']::text[]));

-- 8.6 events
CREATE POLICY events_select_anon_published
  ON public.events
  FOR SELECT
  TO anon
  USING (status = 'PUBLISHED');

CREATE POLICY events_select_authenticated
  ON public.events
  FOR SELECT
  TO authenticated
  USING (
    status = 'PUBLISHED'
    OR public.oak_is_org_member(organization_id)
    OR public.oak_user_has_registration_for_event(id)
  );

CREATE POLICY events_insert_org_manager
  ON public.events
  FOR INSERT
  TO authenticated
  WITH CHECK (public.oak_is_org_member(organization_id, ARRAY['ORG_OWNER', 'ORG_MANAGER']::text[]));

CREATE POLICY events_update_org_manager
  ON public.events
  FOR UPDATE
  TO authenticated
  USING (public.oak_is_org_member(organization_id, ARRAY['ORG_OWNER', 'ORG_MANAGER']::text[]))
  WITH CHECK (public.oak_is_org_member(organization_id, ARRAY['ORG_OWNER', 'ORG_MANAGER']::text[]));

CREATE POLICY events_delete_draft_org_manager
  ON public.events
  FOR DELETE
  TO authenticated
  USING (
    status = 'DRAFT'
    AND public.oak_is_org_member(organization_id, ARRAY['ORG_OWNER', 'ORG_MANAGER']::text[])
  );

-- 8.7 event_private_ops (strict tenant isolation; ZERO anon/athlete access)
CREATE POLICY event_private_ops_select_org_member
  ON public.event_private_ops
  FOR SELECT
  TO authenticated
  USING (public.oak_is_org_member(organization_id));

CREATE POLICY event_private_ops_insert_org_manager
  ON public.event_private_ops
  FOR INSERT
  TO authenticated
  WITH CHECK (public.oak_is_org_member(organization_id, ARRAY['ORG_OWNER', 'ORG_MANAGER']::text[]));

CREATE POLICY event_private_ops_update_org_manager
  ON public.event_private_ops
  FOR UPDATE
  TO authenticated
  USING (public.oak_is_org_member(organization_id, ARRAY['ORG_OWNER', 'ORG_MANAGER']::text[]))
  WITH CHECK (public.oak_is_org_member(organization_id, ARRAY['ORG_OWNER', 'ORG_MANAGER']::text[]));

CREATE POLICY event_private_ops_delete_org_manager
  ON public.event_private_ops
  FOR DELETE
  TO authenticated
  USING (public.oak_is_org_member(organization_id, ARRAY['ORG_OWNER', 'ORG_MANAGER']::text[]));

-- 8.8 event_modalities
CREATE POLICY event_modalities_select_anon_published
  ON public.event_modalities
  FOR SELECT
  TO anon
  USING (
    EXISTS (
      SELECT 1
      FROM public.events e
      WHERE e.id = event_modalities.event_id
        AND e.status = 'PUBLISHED'
    )
  );

CREATE POLICY event_modalities_select_authenticated
  ON public.event_modalities
  FOR SELECT
  TO authenticated
  USING (public.oak_can_read_event(event_id));

CREATE POLICY event_modalities_insert_org_manager
  ON public.event_modalities
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.oak_is_org_member_of_event(event_id, ARRAY['ORG_OWNER', 'ORG_MANAGER']::text[])
  );

CREATE POLICY event_modalities_update_org_manager
  ON public.event_modalities
  FOR UPDATE
  TO authenticated
  USING (public.oak_is_org_member_of_event(event_id, ARRAY['ORG_OWNER', 'ORG_MANAGER']::text[]))
  WITH CHECK (
    public.oak_is_org_member_of_event(event_id, ARRAY['ORG_OWNER', 'ORG_MANAGER']::text[])
  );

CREATE POLICY event_modalities_delete_org_manager
  ON public.event_modalities
  FOR DELETE
  TO authenticated
  USING (public.oak_is_org_member_of_event(event_id, ARRAY['ORG_OWNER', 'ORG_MANAGER']::text[]));

-- 8.9 price_tiers
CREATE POLICY price_tiers_select_anon_published
  ON public.price_tiers
  FOR SELECT
  TO anon
  USING (
    EXISTS (
      SELECT 1
      FROM public.event_modalities em
      JOIN public.events e ON e.id = em.event_id
      WHERE em.id = price_tiers.event_modality_id
        AND e.status = 'PUBLISHED'
    )
  );

CREATE POLICY price_tiers_select_authenticated
  ON public.price_tiers
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.event_modalities em
      WHERE em.id = price_tiers.event_modality_id
        AND public.oak_can_read_event(em.event_id)
    )
  );

CREATE POLICY price_tiers_insert_org_manager
  ON public.price_tiers
  FOR INSERT
  TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.event_modalities em
      WHERE em.id = price_tiers.event_modality_id
        AND public.oak_is_org_member_of_event(em.event_id, ARRAY['ORG_OWNER', 'ORG_MANAGER']::text[])
    )
  );

CREATE POLICY price_tiers_update_org_manager
  ON public.price_tiers
  FOR UPDATE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.event_modalities em
      WHERE em.id = price_tiers.event_modality_id
        AND public.oak_is_org_member_of_event(em.event_id, ARRAY['ORG_OWNER', 'ORG_MANAGER']::text[])
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.event_modalities em
      WHERE em.id = price_tiers.event_modality_id
        AND public.oak_is_org_member_of_event(em.event_id, ARRAY['ORG_OWNER', 'ORG_MANAGER']::text[])
    )
  );

CREATE POLICY price_tiers_delete_org_manager
  ON public.price_tiers
  FOR DELETE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.event_modalities em
      WHERE em.id = price_tiers.event_modality_id
        AND public.oak_is_org_member_of_event(em.event_id, ARRAY['ORG_OWNER', 'ORG_MANAGER']::text[])
    )
  );

-- 8.10 event_media
CREATE POLICY event_media_select_anon_published
  ON public.event_media
  FOR SELECT
  TO anon
  USING (
    EXISTS (
      SELECT 1
      FROM public.events e
      WHERE e.id = event_media.event_id
        AND e.status = 'PUBLISHED'
    )
  );

CREATE POLICY event_media_select_authenticated
  ON public.event_media
  FOR SELECT
  TO authenticated
  USING (public.oak_can_read_event(event_id));

CREATE POLICY event_media_insert_org_manager
  ON public.event_media
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.oak_is_org_member_of_event(event_id, ARRAY['ORG_OWNER', 'ORG_MANAGER']::text[])
  );

CREATE POLICY event_media_update_org_manager
  ON public.event_media
  FOR UPDATE
  TO authenticated
  USING (public.oak_is_org_member_of_event(event_id, ARRAY['ORG_OWNER', 'ORG_MANAGER']::text[]))
  WITH CHECK (
    public.oak_is_org_member_of_event(event_id, ARRAY['ORG_OWNER', 'ORG_MANAGER']::text[])
  );

CREATE POLICY event_media_delete_org_manager
  ON public.event_media
  FOR DELETE
  TO authenticated
  USING (public.oak_is_org_member_of_event(event_id, ARRAY['ORG_OWNER', 'ORG_MANAGER']::text[]));

-- 8.11 favourites
CREATE POLICY favourites_select_self
  ON public.favourites
  FOR SELECT
  TO authenticated
  USING (user_id = public.oak_actor_user_id());

CREATE POLICY favourites_insert_self_published
  ON public.favourites
  FOR INSERT
  TO authenticated
  WITH CHECK (
    user_id = public.oak_actor_user_id()
    AND EXISTS (
      SELECT 1
      FROM public.events e
      WHERE e.id = favourites.event_id
        AND e.status = 'PUBLISHED'
    )
  );

CREATE POLICY favourites_delete_self
  ON public.favourites
  FOR DELETE
  TO authenticated
  USING (user_id = public.oak_actor_user_id());

-- 8.12 registrations
CREATE POLICY registrations_select_self_or_org
  ON public.registrations
  FOR SELECT
  TO authenticated
  USING (
    user_id = public.oak_actor_user_id()
    OR public.oak_is_org_member_of_event(event_id)
  );

CREATE POLICY registrations_insert_self_draft
  ON public.registrations
  FOR INSERT
  TO authenticated
  WITH CHECK (
    user_id = public.oak_actor_user_id()
    AND status = 'DRAFT'
  );

CREATE POLICY registrations_update_self
  ON public.registrations
  FOR UPDATE
  TO authenticated
  USING (user_id = public.oak_actor_user_id())
  WITH CHECK (
    user_id = public.oak_actor_user_id()
    AND (status <> 'CONFIRMED' OR total_cents = 0)
  );

CREATE POLICY registrations_delete_self_draft
  ON public.registrations
  FOR DELETE
  TO authenticated
  USING (user_id = public.oak_actor_user_id() AND status = 'DRAFT');

-- 8.13 registration_participants
CREATE POLICY registration_participants_select_self_or_org
  ON public.registration_participants
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.registrations r
      WHERE r.id = registration_participants.registration_id
        AND (
          r.user_id = public.oak_actor_user_id()
          OR public.oak_is_org_member_of_event(r.event_id)
        )
    )
  );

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
    )
  );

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
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.registrations r
      WHERE r.id = registration_participants.registration_id
        AND r.user_id = public.oak_actor_user_id()
    )
  );

CREATE POLICY registration_participants_delete_self_draft
  ON public.registration_participants
  FOR DELETE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.registrations r
      WHERE r.id = registration_participants.registration_id
        AND r.user_id = public.oak_actor_user_id()
        AND r.status = 'DRAFT'
    )
  );

-- 8.14 payments (read-only for owner athlete or org members; mutations strictly system/webhook)
CREATE POLICY payments_select_self_or_org
  ON public.payments
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.registrations r
      WHERE r.id = payments.registration_id
        AND (
          r.user_id = public.oak_actor_user_id()
          OR public.oak_is_org_member_of_event(r.event_id)
        )
    )
  );

-- 8.15 payment_webhook_events (zero anon/authenticated policies; system bypass only)

-- 8.16 communication_logs
CREATE POLICY communication_logs_select_recipient_or_org
  ON public.communication_logs
  FOR SELECT
  TO authenticated
  USING (
    recipient_user_id = public.oak_actor_user_id()
    OR public.oak_is_org_member_of_event(event_id)
  );

CREATE POLICY communication_logs_insert_authorized
  ON public.communication_logs
  FOR INSERT
  TO authenticated
  WITH CHECK (
    (
      recipient_user_id = public.oak_actor_user_id()
      AND communication_type = 'REGISTRATION_CONFIRMATION'
    )
    OR public.oak_is_org_member_of_event(event_id, ARRAY['ORG_OWNER', 'ORG_MANAGER']::text[])
  );

-- 8.17 audit_logs (append-only; SELECT scoped to active org members, INSERT scoped to actor)
CREATE POLICY audit_logs_select_org_member
  ON public.audit_logs
  FOR SELECT
  TO authenticated
  USING (
    organization_id IS NOT NULL
    AND public.oak_is_org_member(organization_id)
  );

CREATE POLICY audit_logs_insert_actor
  ON public.audit_logs
  FOR INSERT
  TO authenticated
  WITH CHECK (
    actor_id = public.oak_actor_user_id()
    AND actor_role IN ('ATHLETE', 'ORG_OWNER', 'ORG_MANAGER', 'ORG_VIEWER')
    AND (
      organization_id IS NULL
      OR public.oak_is_org_member(organization_id)
    )
  );

