# Plan de Rollback y Recuperación — `P2-002` (Migración Inicial y RLS)

- **Task ID:** `P2-002`
- **Migración:** `supabase/migrations/20261217000001_initial_schema.sql`
- **Base commit:** `master @ c9b37ae9c933eeb203d6dd78f5ebb385314a44e8`
- **Referencia normativa:** `docs/adr/ADR-004-migrations-recovery-and-budgets.md` (§2.1 y §2.3)

---

## 1. Principios de Seguridad (`ADR-004` §2.1)

1. La migración inicial `20261217000001_initial_schema.sql` es **forward-only** y se aplica en una única transacción con `SET lock_timeout = '5s'` y `SET statement_timeout = '30s'`.
2. Conforme a `ADR-004` §2.1 y `AGENTS.md`, **están prohibidos los `DROP TABLE` o `TRUNCATE` destructivos en caliente sobre entornos compartidos (`staging` / `production`) sin aprobación explícita del usuario y snapshot cifrado verificado**.

---

## 2. Escenarios de Rollback

### Escenario A — Reversión previa a fusión o antes de aplicar DDL en entornos compartidos

1. Cerrar el Pull Request de `feat/p2-002-initial-schema` sin fusionar y eliminar la rama remota/local, **o** ejecutar `git revert <commit_sha>` sobre `master` si ya se hubiera integrado sin aplicar el DDL.
2. Verificar que los scripts de `package.json` (`db:migrate:fresh`, `db:migrate:previous`, `test:integration`) vuelven al estado anterior sin dejar migraciones huérfanas.

### Escenario B — Reversión tras aplicación en entorno efímero/local (`PGlite` o `G3_TEST_DATABASE_URL`)

1. En `PGlite` (`G3_DB_MODE=pglite-dev`), cada instancia vive únicamente en memoria durante la ejecución y se destruye al finalizar `close()`.
2. En una base de pruebas aislada (`G3_DB_MODE=ephemeral-pg-url`), recrear la base de pruebas o restaurar el snapshot previo a la ejecución de `migrate-fresh.ts` / `migrate-from-previous.ts`.

### Escenario C — Incidente tras aplicación en `staging` (o futuro `production`)

1. **Detener tráfico / mutaciones de escritura** y conservar el artefacto previo `N-1`.
2. **Restaurar el snapshot lógico/PITR cifrado** tomado inmediatamente antes de la ventana de migración (`RPO <= 24h`, `RTO <= 4h`, `ADR-004` §2.3), o aplicar una **migración forward-fix** numerada (`20261217000002_<descripcion>.sql`) bajo el patrón `Expand / Migrate / Contract` si ya existieran inscripciones o pagos confirmados que deban preservarse.
3. **Verificación post-restauración / post-forward-fix:**
   - Comprobar `SELECT version, name, checksum_sha256 FROM public.oak_schema_migrations ORDER BY version;`.
   - Comprobar integridad `17/17` tablas con `relrowsecurity = true AND relforcerowsecurity = true` en `pg_class`.
   - Ejecutar reconciliación contable de `registrations` vs `payments` (`0` discrepancias) y confirmar que no existen roles privilegiados `oak_app_runtime` con `rolsuper` ni `rolbypassrls`.
   - Re-ejecutar `corepack pnpm run db:migrate:fresh`, `corepack pnpm run db:migrate:previous` y `corepack pnpm run test:integration`.
