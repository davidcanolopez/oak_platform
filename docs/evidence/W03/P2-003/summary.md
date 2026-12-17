# Resumen de ejecución — P2-003

## 1. Alcance e identidad de la tarea

- **Task ID:** `P2-003` (_Implementar seed determinista e idempotente `<SEED_IDEMPOTENCY_CHECK>`_).
- **Rama aislada:** `feat/p2-003-deterministic-seed` (desde `master @ 440704c5b6c44c78384a0677540f480245542e7b`).
- **Owner:** `backend-datos`.
- **Reviewer designado:** `arquitecto-seguridad` (revisión independiente obligatoria antes de `ACEPTADA`).
- **Estado entregado:** `PEER_REVIEW` (`2026-12-17`).
- **Integridad de scope:** cambios acotados exclusivamente a los `9/9` entregables permitidos (`allowed_paths` en `docs/agentic/packets/P2-003.md`, incluyendo la ampliación explícita de **`vitest.config.ts`** autorizada por `orquestador-oak` el `2026-12-17T10:46:39Z` únicamente para `testTimeout: 30000` y `hookTimeout: 30000` en el proyecto `integration`, manteniendo `unit` intacto y sin modificar `tests/integration/db-schema-migrations.test.ts`, `src/modules/**`, `src/app/**`, `src/shared/**`, `supabase/migrations/**`, `sites/**`, `TASK_BOARD.md`, `GATE_STATUS.md` ni `pnpm-lock.yaml`).

## 2. Entregables implementados (`9/9`)

| # | Artefacto | Tipo | Descripción |
| --: | --- | --- | --- |
| 1 | [`scripts/db/seed.ts`](../../../scripts/db/seed.ts) | Creado | Runner determinista e idempotente de `oak-seed.v1.json` con guardia fail-closed (`parseEnv`, aborto si `APP_ENV === "production"` o `OAK_ALLOW_DEMO_SEED !== "true"`), validación previa (`validateSyntheticDataset` + `assertNoBannedMockData` + coherencia `reserved_count`) y upserts transaccionales en orden topológico (`withSystemBypassTx`) cubriendo las `17/17` tablas (`ON CONFLICT DO UPDATE` en mutables, `WHERE status <> 'FAILED'` en `payments` para preservar `SEC-CTRL-04`, y `ON CONFLICT (id) DO NOTHING` en `consent_records`/`audit_logs` append-only). |
| 2 | [`scripts/db/seed-idempotency-check.ts`](../../../scripts/db/seed-idempotency-check.ts) | Creado | Verificador `<SEED_IDEMPOTENCY_CHECK>` sobre base recién migrada (`applyMigrations` + `verifySchemaBaseline`) ejecutando el seed dos veces consecutivas y validando igualdad exacta de conteos en las `17` tablas, igualdad exacta de `SUM(total_cents)` y `SUM(amount_cents)`, `0` duplicados, `0` violaciones D1-09 (`document_type=null`, `document_number=null`), `100 %` `.invalid` y coherencia de cupos, generando `reports/db/seed-check.json` (`PASS`). |
| 3 | [`package.json`](../../../package.json) | Modificado | Activado exclusivamente `"db:seed:check": "corepack pnpm exec tsx scripts/db/seed-idempotency-check.ts --report reports/db/seed-check.json"` sin alterar otras líneas, dependencias ni `pnpm-lock.yaml`. |
| 4 | [`vitest.config.ts`](../../../vitest.config.ts) | Modificado | Ampliación explícitamente autorizada por `orquestador-oak`: añadidos `testTimeout: 30000` y `hookTimeout: 30000` únicamente dentro del proyecto `integration` (manteniendo `unit` en el timeout por defecto) para evitar fallos `> 5000ms` de PGlite al migrar en frío/paralelo (`db-schema-migrations.test.ts:250`). |
| 5 | [`tests/integration/db-seed.test.ts`](../../../tests/integration/db-seed.test.ts) | Creado | Pruebas reales de integración sobre PGlite: doble ejecución idempotente en las `17` tablas e importes totales, preservación de fila `FAILED` (`SEC-CTRL-04`), visibilidad RLS con `withRlsContext` (`anon`, Org1 vs Org2, `REVOKED`, atleta historial vs nuevo) y pruebas negativas de guardia fail-closed (`APP_ENV=production` y `OAK_ALLOW_DEMO_SEED=false` in-process y subproceso CLI `exit != 0`). |
| 6 | [`docs/agentic/packets/P2-003.md`](../../agentic/packets/P2-003.md) | Creado | Paquete de trabajo completo en estado `PEER_REVIEW`. |
| 7 | [`docs/evidence/W03/P2-003/summary.md`](./summary.md) | Creado | Resumen de ejecución y trazabilidad de los `9/9` entregables. |
| 8 | [`docs/evidence/W03/P2-003/commands.txt`](./commands.txt) | Creado | Evidencia verbatim post-última edición de `db:seed:check`, migraciones, integración, calidad estática, cobertura, build, seguridad y chequeos de higiene. |
| 9 | [`docs/evidence/W03/P2-003/approvals.md`](./approvals.md) | Creado | Registro de separación de responsabilidades y revisiones pendientes. |

## 3. Trazabilidad de Criterios de Aceptación y verificación

- **AC-01..AC-04:** Verificados mediante la ejecución consolidada post-última edición registrada verbatim en [`commands.txt`](./commands.txt) (`db:seed:check`, `db:migrate:fresh`, `db:migrate:previous`, `test:integration`, `format:check`, `lint`, `typecheck`, `test:unit`, `test:coverage`, `build`, `security:sca`, `security:secrets`, `sites/** 19/19 MATCH`, LF sin BOM, `.invalid` y `0` `BANNED_DECK_TERMS`).
- **Cobertura y reporte seed:** ver cifras exactas post-última edición en `SEED_CHECK_REPORT_JSON` y `COVERAGE_SUMMARY_JSON` dentro de [`commands.txt`](./commands.txt).

## 4. Rollback y riesgos residuales

- **Rollback:** Reversible cerrando el PR sin fusionar o revirtiendo el commit en `feat/p2-003-deterministic-seed` (cero cambios DDL ni mutación de datos productivos); en entorno local/efímero, recreable con `db:migrate:fresh`.
- **Riesgos residuales:**
  1. En entornos sin servidor PostgreSQL externo (`G3_TEST_DATABASE_URL`), `db:seed:check` y `db-seed.test.ts` verifican contra `@electric-sql/pglite@0.5.16` (`PostgreSQL 18.6 WASM`), manteniendo compatibilidad con `G3_DB_MODE=ephemeral-pg-url`.
  2. `gitleaks` completo se ejecuta en GitHub Actions Linux CI; localmente Windows ejecuta `secretlint@14.0.1` + reglas determinísticas OAK.

