# Plan de Rollback y Recuperación — `P3-003` (Visibilidad `PUBLIC_NON_DRAFT` y `published_at_utc`)

- **Task ID:** `P3-003`
- **Migración:** `supabase/migrations/20261220000001_catalog_non_draft_rls.sql`
- **Migraciones previas intactas (`N-1`):** `20261217000001_initial_schema.sql`, `20261219000001_rls_hardening.sql` (forward-only)
- **Dictamen:** `release-guardian` (`a5ea72c3`) — Opción A autorizada
- **Referencia normativa:** `docs/adr/ADR-004-migrations-recovery-and-budgets.md` (§2.1 y §2.3), `docs/adr/ADR-003-auth-tenancy-and-integrations.md` (§2.2.3)

---

## 1. Naturaleza del cambio e impacto

1. `20261220000001_catalog_non_draft_rls.sql` es **aditiva y forward-only**: se ejecuta en una transacción única con `SET lock_timeout = '5s'` y `SET statement_timeout = '30s'`.
2. Añade:
   - Columna anulable `public.events.published_at_utc TIMESTAMPTZ`, backfill determinista previo al constraint para filas no-`DRAFT` existentes (`COALESCE(published_at_utc, created_at_utc, timezone('utc', now()))`) y `NULL` en `DRAFT`.
   - Constraint `events_published_at_status_check`: `(status <> 'PUBLISHED' OR published_at_utc IS NOT NULL) AND (status <> 'DRAFT' OR published_at_utc IS NULL)`.
   - Trigger `BEFORE INSERT OR UPDATE` `events_sync_published_at_trg` (`public.oak_sync_event_published_at()`, `SET search_path = public, pg_temp`), garantizando que `DRAFT` y `PUBLISHED -> DRAFT -> CANCELLED` / `DRAFT -> CANCELLED` mantengan `published_at_utc IS NULL` y sigan ocultos (`404`).
   - Predicados `SECURITY DEFINER` sin recursión `public.oak_is_event_publicly_visible(UUID)` y `public.oak_org_has_public_event(UUID)`, y actualización de `public.oak_can_read_event(UUID)`.
   - Políticas `SELECT` alineadas en `organizations`, `events`, `event_modalities`, `price_tiers` y `event_media` (`o.status = 'ACTIVE'` y `e.status = 'PUBLISHED' OR (e.status IN ('CLOSED', 'CANCELLED', 'COMPLETED') AND e.published_at_utc IS NOT NULL)`), preservando `oak_is_org_member` y `oak_user_has_registration_for_event` sin filtrar por `o.status`.
3. **Sin impacto en escrituras ni datos privados:** `favourites_insert_self_published`, `registrations_insert_self_draft`, `event_private_ops` y el filtro `PUBLISHED` abierto de `UC-CAT-01` permanecen intactos.

---

## 2. Escenarios de Rollback

### Escenario A — Reversión previa a fusión o antes de aplicar en entornos compartidos

1. Cerrar la PR de `feat/p3-003-public-event-detail` sin fusionar y eliminar la rama, o ejecutar `git revert <commit_sha>` en `master` si el DDL aún no se ha aplicado en entornos compartidos.

### Escenario B — Reversión en entorno efímero/local (`PGlite` o `G3_TEST_DATABASE_URL`)

1. En `PGlite` (`G3_DB_MODE=pglite-dev`), cada instancia vive en memoria y se descarta en `close()`.
2. En PostgreSQL efímero (`G3_DB_MODE=ephemeral-pg-url`), recrear la base o restaurar el snapshot previo a la ejecución.

### Escenario C — Rollback / Forward-fix tras aplicación en `staging` (o futuro `production`)

1. **No editar ni borrar** `20261220000001_catalog_non_draft_rls.sql` ni modificar `public.oak_schema_migrations`.
2. **Opción preferida (forward-fix seguro):** Crear una nueva migración numerada `20261220000002_<descripcion>.sql` que ajuste exclusivamente el predicado o política afectada (p. ej. volver a restringir `oak_is_event_publicly_visible` a `e.status = 'PUBLISHED'`) sin eliminar `published_at_utc` de forma destructiva ni relajar `DRAFT`, `SUSPENDED` o `event_private_ops`.
3. **Opción de emergencia (solo con aprobación explícita de usuario y riesgo aceptado):** Restaurar snapshot PITR/lógico cifrado previo (`RPO <= 24h`, `RTO <= 4h`, `ADR-004` §2.3).
4. **Verificación post-rollback / post-forward-fix:**
   - Comprobar `SELECT version, name, checksum_sha256 FROM public.oak_schema_migrations ORDER BY version;`.
   - Confirmar `17/17` tablas con `relrowsecurity = true AND relforcerowsecurity = true`.
   - Verificar `SELECT COUNT(*) FROM public.events WHERE (status = 'PUBLISHED' AND published_at_utc IS NULL) OR (status = 'DRAFT' AND published_at_utc IS NOT NULL);` = `0`.
   - Re-ejecutar `corepack pnpm run db:migrate:fresh`, `corepack pnpm run db:migrate:previous`, `corepack pnpm run db:seed:check` y `corepack pnpm run test:integration`.
