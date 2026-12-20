# Plan de Rollback y Recuperación — `P2-006` (Endurecimiento RLS Aditivo)

- **Task ID:** `P2-006`
- **Migración:** `supabase/migrations/20261219000001_rls_hardening.sql`
- **Base commit:** `master @ d3f4a2b2491c04e9588de4cd60d3f77c7884b92a`
- **Migración previa (`N-1`):** `supabase/migrations/20261217000001_initial_schema.sql` (intacta, forward-only)
- **Referencia normativa:** `docs/adr/ADR-004-migrations-recovery-and-budgets.md` (§2.1 y §2.3)

---

## 1. Naturaleza del cambio e impacto

1. `20261219000001_rls_hardening.sql` es **estrictamente aditiva y forward-only**: no añade ni elimina tablas ni columnas, no altera datos existentes y se ejecuta en una transacción única con `SET lock_timeout = '5s'` y `SET statement_timeout = '30s'`.
2. Añade:
   - Predicado `SECURITY INVOKER` `public.oak_is_privileged_system_scope(TEXT[])` resistente a spoofing de `request.jwt.claims` (`current_user NOT IN ('anon', 'authenticated', 'oak_app_runtime')`).
   - Triggers `BEFORE UPDATE` `registrations_guard_update_trg` y `organization_memberships_guard_update_trg`.
   - Políticas endurecidas `registrations_insert_self_draft`, `registrations_update_self`, `registration_participants_insert_self`, `registration_participants_update_self`, `consent_records_insert_self` y `organization_memberships_update_owner`.
3. **Nota operativa sobre DML privilegiado:** Cualquier migración de datos futura o job batch que actualice `public.registrations` o `public.organization_memberships` debe ejecutarse bajo `withSystemBypassTx` con el `scope` mínimo correspondiente (`SYSTEM_COMPENSATION`, `SYSTEM_WEBHOOK` o `MIGRATION_OR_SEED`).

---

## 2. Escenarios de Rollback

### Escenario A — Reversión previa a fusión o antes de aplicar en entornos compartidos

1. Cerrar el PR de `feat/p2-006-rls-isolation-hardening` sin fusionar y eliminar la rama, o ejecutar `git revert <commit_sha>` en `master` si aún no se aplicó el DDL.

### Escenario B — Reversión en entorno efímero/local (`PGlite` o `G3_TEST_DATABASE_URL`)

1. En `PGlite` (`G3_DB_MODE=pglite-dev`), cada instancia es efímera en memoria y se destruye al finalizar `close()`.
2. En PostgreSQL efímero (`G3_DB_MODE=ephemeral-pg-url`), recrear la base o restaurar el snapshot previo a la ejecución.

### Escenario C — Rollback / Forward-fix tras aplicación en `staging` (o futuro `production`)

1. **No editar ni borrar** `20261219000001_rls_hardening.sql` ni alterar `public.oak_schema_migrations`.
2. **Opción preferida (forward-fix seguro):** Crear una nueva migración numerada `20261219000002_<descripcion>.sql` que corrija exclusivamente la política o trigger afectado **sin** reabrir los hallazgos `P2-002 P2`, `P3-1` ni `P3-2`.
3. **Opción de emergencia (solo con aprobación explícita de usuario y riesgo aceptado):** Restaurar snapshot PITR/lógico cifrado previo (`RPO <= 24h`, `RTO <= 4h`, `ADR-004` §2.3). Queda prohibido revertir en caliente a políticas permisivas de `20261217000001` sin excepción aprobada por el usuario (`AGENTS.md`).
4. **Verificación post-rollback / post-forward-fix:**
   - Comprobar `SELECT version, name, checksum_sha256 FROM public.oak_schema_migrations ORDER BY version;`.
   - Confirmar `17/17` tablas con `relrowsecurity = true AND relforcerowsecurity = true`.
   - Re-ejecutar `corepack pnpm run db:migrate:fresh`, `corepack pnpm run db:migrate:previous`, `corepack pnpm run db:seed:check` y `corepack pnpm run test:integration`.
