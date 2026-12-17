-- Synthetic N-1 pre-initial-schema baseline for migrate-from-previous.ts (P2-002)
-- Simulates an existing PostgreSQL/Supabase-compatible N-1 database that already has
-- pre-created anon/authenticated roles and a pre-migration baseline marker before
-- applying migration 20261217000001_initial_schema.sql.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    CREATE ROLE anon NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    CREATE ROLE authenticated NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
  END IF;
END
$$;

CREATE TABLE IF NOT EXISTS public.oak_n_minus_1_baseline_marker (
  baseline_id TEXT PRIMARY KEY,
  recorded_at_utc TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);

INSERT INTO public.oak_n_minus_1_baseline_marker (baseline_id)
VALUES ('pre-20261217000001')
ON CONFLICT (baseline_id) DO NOTHING;

