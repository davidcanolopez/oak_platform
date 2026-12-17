# Resumen de ejecución — P2-002

## 1. Alcance e identidad de la tarea

- **Task ID:** `P2-002` (_Crear migración inicial del esquema, infraestructura DB con RLS y verificación PGlite/PG_).
- **Rama aislada:** `feat/p2-002-initial-schema` (desde `master @ c9b37ae9c933eeb203d6dd78f5ebb385314a44e8`).
- **Owner:** `backend-datos`.
- **Reviewer designado:** `arquitecto-seguridad` (revisión independiente obligatoria antes de `ACEPTADA`).
- **Estado entregado:** `PEER_REVIEW` (`2026-12-17`).
- **Integridad de scope:** cambios acotados exclusivamente a los `19/19` entregables permitidos (`allowed_paths` en `docs/agentic/packets/P2-002.md`; `pnpm-lock.yaml`, dependencias, `src/app/**`, `src/components/**`, `src/styles/**`, `public/**`, `sites/**`, `TASK_BOARD.md`, `GATE_STATUS.md` y `src/modules/audit-observability/**` intactos).

## 2. Entregables implementados (`19/19`)

| # | Artefacto | Tipo | Descripción |
| --: | --- | --- | --- |
| 1 | [`supabase/migrations/20261217000001_initial_schema.sql`](../../../supabase/migrations/20261217000001_initial_schema.sql) | Creado | Esquema SQL inicial: `17` tablas de negocio + `oak_schema_migrations`, `lock_timeout='5s'`, `statement_timeout='30s'`, `TIMESTAMPTZ` UTC + `timezone='Europe/Madrid'`, importes enteros `EUR`, allowlist de `55` municipios Madrid, `OrganizationMembership` exacto, `SEC-CTRL-04` (índices únicos parciales en `payments` + trigger inmutable `FAILED`) y `SEC-CTRL-11` (`ENABLE` + `FORCE ROW LEVEL SECURITY` en `17/17` tablas, rol `oak_app_runtime` sin `BYPASSRLS` + `NOINHERIT`, `anon`/`authenticated`, FK compuesta `event_private_ops`, `REVOKE UPDATE/DELETE` en `consent_records`/`audit_logs` + trigger append-only, `CHECK blocked_by_D1_09` y `reserved_count <= capacity_limit`). |
| 2 | [`scripts/db/fixtures/n-minus-1-baseline.sql`](../../../scripts/db/fixtures/n-minus-1-baseline.sql) | Creado | Baseline SQL sintético `N-1` con roles preexistentes `anon`/`authenticated` y marcador pre-migración. |
| 3 | [`scripts/db/fixtures/n-minus-1-synthetic.json`](../../../scripts/db/fixtures/n-minus-1-synthetic.json) | Creado | Fixture sintética mínima `.invalid` sin PII ni `BANNED_DECK_TERMS` cubriendo las `17/17` tablas para verificar integridad referencial tras `N-1 -> N`. |
| 4 | [`src/shared/infrastructure/db/pool.ts`](../../../src/shared/infrastructure/db/pool.ts) | Creado | Puertos SQL (`DbExecutor`, `DbTransaction`) y adaptadores `createPgDbExecutor` (timeouts `5s`/`30s`, `BEGIN`/`COMMIT`/`ROLLBACK` seguro) y `createPgliteDbExecutor` + `getRuntimeDbExecutor`. |
| 5 | [`src/shared/infrastructure/db/rls-context.ts`](../../../src/shared/infrastructure/db/rls-context.ts) | Creado | `withRlsContext(actor, fn)` ejecutando en transacción bajo `oak_app_runtime` con `SET LOCAL ROLE anon/authenticated` y `request.jwt.claims`. |
| 6 | [`src/shared/infrastructure/db/admin-client.ts`](../../../src/shared/infrastructure/db/admin-client.ts) | Creado | `withSystemBypassTx` y `getAdminDbExecutor` confinados fuera de `index.ts` con validación estricta de `scope`, `correlationId` UUID y `reason` no vacío. |
| 7 | [`src/shared/infrastructure/db/index.ts`](../../../src/shared/infrastructure/db/index.ts) | Creado | Fachada pública RLS-safe (`pool.ts` + `rls-context.ts`), excluyendo deliberadamente `admin-client.ts`. |
| 8 | [`scripts/db/with-ephemeral-pg.ts`](../../../scripts/db/with-ephemeral-pg.ts) | Creado | Harness efímero dual (`pglite-dev` con `@electric-sql/pglite` y `ephemeral-pg-url` con `pg`), aplicador idempotente con SHA-256 y verificador estructural de esquema. |
| 9 | [`scripts/db/migrate-fresh.ts`](../../../scripts/db/migrate-fresh.ts) | Creado | Runner `<DB_MIGRATE_FRESH>` generando `reports/db/migrate-fresh.json` (`PASS`). |
| 10 | [`scripts/db/migrate-from-previous.ts`](../../../scripts/db/migrate-from-previous.ts) | Creado | Runner `<DB_MIGRATE_FROM_PREVIOUS>` generando `reports/db/migrate-previous.json` (`PASS`). |
| 11 | [`vitest.config.ts`](../../../vitest.config.ts) | Modificado | Añadido proyecto `integration` (`environment: "node"`, `tests/integration/**/*.{test,spec}.{ts,tsx}`). |
| 12 | [`package.json`](../../../package.json) | Modificado | Activados exclusivamente `test:integration`, `db:migrate:fresh` y `db:migrate:previous`. |
| 13 | [`tests/integration/db-schema-migrations.test.ts`](../../../tests/integration/db-schema-migrations.test.ts) | Creado | Suite real de integración sobre PGlite: `DB_MIGRATE_FRESH`, `DB_MIGRATE_FROM_PREVIOUS`, `FORCE RLS` 17/17, `oak_app_runtime` directo denegado, aislamiento cross-tenant/atleta, FK compuesta `event_private_ops`, `REVOKE UPDATE/DELETE`, `blocked_by_D1_09`, cupos y `SEC-CTRL-04`. |
| 14 | [`tests/unit/db-infrastructure.test.ts`](../../../tests/unit/db-infrastructure.test.ts) | Creado | Pruebas unitarias de `src/shared/infrastructure/db/**` cubriendo caminos felices, fallos, rollback, validación UUID/scope y confinamiento de `admin-client.ts`. |
| 15 | [`docs/database/ROLLBACK_P2_002.md`](../../database/ROLLBACK_P2_002.md) | Creado | Plan de rollback no destructivo (`ADR-004`) para escenarios pre-fusión, efímero y `staging`/`production`. |
| 16 | [`docs/agentic/packets/P2-002.md`](../../agentic/packets/P2-002.md) | Creado | Paquete de trabajo completo en estado `PEER_REVIEW`. |
| 17 | [`docs/evidence/W03/P2-002/summary.md`](./summary.md) | Creado | Resumen de ejecución y trazabilidad de los `19/19` entregables. |
| 18 | [`docs/evidence/W03/P2-002/commands.txt`](./commands.txt) | Creado | Evidencia verbatim post-última edición de migraciones, integración, calidad estática, cobertura, build y seguridad. |
| 19 | [`docs/evidence/W03/P2-002/approvals.md`](./approvals.md) | Creado | Registro de separación de responsabilidades y revisiones pendientes. |

## 3. Trazabilidad de Criterios de Aceptación y verificación

- **AC-01..AC-05:** Verificados mediante la ejecución consolidada post-última edición registrada verbatim en [`commands.txt`](./commands.txt) (`db:migrate:fresh`, `db:migrate:previous`, `test:integration`, `format:check`, `lint`, `typecheck`, `test:unit`, `test:coverage`, `build`, `security:sca`, `security:secrets`, `sites/** 19/19 MATCH`, LF sin BOM, `.invalid` y `0` `BANNED_DECK_TERMS`).
- **Cobertura:** ver cifras exactas post-última edición en la sección `COVERAGE_SUMMARY_JSON` de [`commands.txt`](./commands.txt).

## 4. Rollback y riesgos residuales

- **Rollback:** Documentado en [`ROLLBACK_P2_002.md`](../../database/ROLLBACK_P2_002.md); reversible cerrando el PR sin fusionar y eliminando `feat/p2-002-initial-schema`.
- **Riesgos residuales:**
  1. En entornos sin servidor PostgreSQL externo (`G3_TEST_DATABASE_URL`), los runners verifican contra `@electric-sql/pglite@0.5.16` (`PostgreSQL 18.6 WASM`), manteniendo soporte nativo para `G3_DB_MODE=ephemeral-pg-url`.
  2. `gitleaks` completo se ejecuta en GitHub Actions Linux CI; localmente Windows ejecuta `secretlint@14.0.1` + reglas determinísticas OAK.
  3. El poblamiento completo idempotente de `oak-seed.v1.json` (`<SEED_IDEMPOTENCY_CHECK>`) corresponde a `P2-003`.

