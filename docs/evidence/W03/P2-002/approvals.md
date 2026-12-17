# Registro de aprobaciones y gobernanza — P2-002

## 1. Separación de responsabilidades

| Rol | Agente | Estado | Alcance y regla aplicada |
| --- | --- | --- | --- |
| **Execution Owner** | `backend-datos` | Completado (`PEER_REVIEW` — `2026-12-17`) | Implementación del esquema SQL inicial `20261217000001_initial_schema.sql` (`17/17` tablas con `ENABLE` + `FORCE RLS`, `oak_schema_migrations`, `SEC-CTRL-04`, `SEC-CTRL-11`), puertos DB en `src/shared/infrastructure/db/**`, scripts `scripts/db/**`, proyecto `integration` en `vitest.config.ts`, activación selectiva en `package.json`, suites de integración/unidad, `ROLLBACK_P2_002.md`, paquete `P2-002.md` y evidencia `W03/P2-002`. **Prohibida la autoaprobación** conforme a `AGENTS.md` y `.agents/rules/oak-quality-gates.md`. |
| **Peer Reviewer independiente** | `arquitecto-seguridad` | `PENDIENTE` | Revisión técnica y de seguridad independiente (`!= backend-datos`) de `SEC-CTRL-04`, `SEC-CTRL-11`, aislamiento `oak_app_runtime` y `withRlsContext`, confinamiento `admin-client.ts`, migraciones `fresh`/`N-1`, cobertura y alcance estricto en `allowed_paths`. |
| **Release Guardian (G1/G2/G3-DB)** | `release-guardian` | `PENDIENTE` | Verificación independiente en checkout limpio y veredicto `ACEPTADA` previo a fusión del PR y desbloqueo de `P2-003`..`P2-006`. |

## 2. Verificación previa a transición `PEER_REVIEW -> QA -> ACEPTADA`

- [x] Diff acotado exclusivamente a los `19` `allowed_paths` declarados en `docs/agentic/packets/P2-002.md` (sin modificar `pnpm-lock.yaml`, `src/app/**`, `src/components/**`, `src/styles/**`, `public/**`, `sites/**`, `TASK_BOARD.md`, `GATE_STATUS.md` ni `src/modules/audit-observability/**`).
- [x] `db:migrate:fresh`, `db:migrate:previous` y `test:integration` en `PASS` contra `@electric-sql/pglite` con `FORCE RLS` en `17/17` tablas y todos los controles negativos en verde.
- [x] `format:check`, `lint` (`0` warnings), `typecheck`, `test:unit`, `test:coverage` (`>= 85%/80%` global y `>= 90%` en `src/shared/infrastructure/db/**`), `build`, `security:sca`, `security:secrets`, `19/19 MATCH` en `sites/**` e higiene LF/sin BOM/`.invalid`/`0` `BANNED_DECK_TERMS` en verde.
- [ ] Revisión independiente aprobada por `arquitecto-seguridad`.
- [ ] PR CI (`CI Baseline` `3/3` incl. `gitleaks`) en verde sobre la PR hacia `master` sin fusionar.
- [ ] `Release Guardian` emite veredicto `ACEPTADA` para `P2-002`.

