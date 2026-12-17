# Registro de aprobaciones y gobernanza — P2-003

## 1. Separación de responsabilidades

| Rol | Agente | Estado | Alcance y regla aplicada |
| --- | --- | --- | --- |
| **Execution Owner** | `backend-datos` | Completado (`PEER_REVIEW` — `2026-12-17`) | Implementación del runner determinista e idempotente (`scripts/db/seed.ts`), verificador `<SEED_IDEMPOTENCY_CHECK>` (`scripts/db/seed-idempotency-check.ts`), activación exclusiva de `db:seed:check` en `package.json`, ajuste autorizado de `testTimeout`/`hookTimeout` (`30000`) en el proyecto `integration` de `vitest.config.ts`, suite de integración negativa/idempotencia (`tests/integration/db-seed.test.ts`), paquete `P2-003.md` y evidencia `W03/P2-003`. **Prohibida la autoaprobación** conforme a `AGENTS.md` y `.agents/rules/oak-quality-gates.md`. |
| **Peer Reviewer independiente** | `arquitecto-seguridad` | `PENDIENTE` | Revisión técnica y de seguridad independiente (`!= backend-datos`) de la guardia fail-closed (`parseEnv`, `APP_ENV=production`, `OAK_ALLOW_DEMO_SEED !== "true"`), idempotencia en las `17` tablas sin mutar filas `FAILED` (`SEC-CTRL-04`) ni append-only (`consent_records`/`audit_logs`), ausencia total de PII (`100 %` `.invalid`, `document_type=null`, `document_number=null`) y respeto estricto de `allowed_paths`. |
| **Release Guardian (G1/G2/G3-DB)** | `release-guardian` | `PENDIENTE` | Verificación independiente en checkout limpio y veredicto `ACEPTADA` previo a fusión del PR. |

## 2. Verificación previa a transición `PEER_REVIEW -> QA -> ACEPTADA`

- [x] Diff acotado exclusivamente a los `9` `allowed_paths` declarados en `docs/agentic/packets/P2-003.md` (incluyendo ampliación de `vitest.config.ts` autorizada por `orquestador-oak`; sin modificar `src/modules/**`, `src/app/**`, `src/shared/**`, `supabase/migrations/**`, `tests/integration/db-schema-migrations.test.ts`, `sites/**`, `TASK_BOARD.md`, `GATE_STATUS.md` ni `pnpm-lock.yaml`).
- [x] `db:seed:check` en `PASS` generando `reports/db/seed-check.json` tras doble ejecución consecutiva con igualdad exacta de conteos en las `17` tablas, importes totales (`SUM(total_cents)`, `SUM(amount_cents)`), `0` duplicados, `0` violaciones D1-09 y `100 %` `.invalid`.
- [x] `db:migrate:fresh`, `db:migrate:previous`, `test:integration`, `format:check`, `lint` (`0` warnings), `typecheck`, `test:unit`, `test:coverage`, `build`, `security:sca`, `security:secrets`, `19/19 MATCH` en `sites/**` e higiene LF/sin BOM/`.invalid`/`0` `BANNED_DECK_TERMS` en verde.
- [ ] Revisión independiente aprobada por `arquitecto-seguridad`.
- [ ] PR CI (`CI Baseline` `3/3` incl. `gitleaks`) en verde sobre la PR hacia `master` sin fusionar.
- [ ] `Release Guardian` emite veredicto `ACEPTADA` para `P2-003`.

