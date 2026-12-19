# Registro de aprobaciones y gobernanza — P2-004

## 1. Separación de responsabilidades

| Rol | Agente | Estado | Alcance y regla aplicada |
| --- | --- | --- | --- |
| **Execution Owner** | `backend-datos` | Completado (`PEER_REVIEW` — `2026-12-17`) | Implementación del módulo `src/modules/identity/**`, contratos `src/shared/contracts/{http-errors,auth}.ts`, rutas `/api/v1/auth/{register,login,logout,recover,session,reauth}/route.ts`, pruebas unitarias (`tests/unit/identity-auth.test.ts`) e integración sobre PGlite (`tests/integration/identity-auth.test.ts`), paquete `P2-004.md` y evidencia `W03/P2-004`. **Prohibida la autoaprobación** conforme a `AGENTS.md` y `.agents/rules/oak-quality-gates.md`. |
| **Peer Reviewer independiente** | `arquitecto-seguridad` | `PENDIENTE` | Revisión técnica y de seguridad independiente (`!= backend-datos`) de `SEC-CTRL-10`, `SEC-CTRL-12`, cookies `HttpOnly; SameSite=Lax`, paridad anti-enumeración `TM-07`, `auth_time <= 15 min`, aislamiento RLS y estricto cumplimiento de `allowed_paths`. |
| **Release Guardian (G1/G2/G3-auth)** | `release-guardian` | `PENDIENTE` | Verificación independiente en checkout limpio y veredicto `ACEPTADA` previo a fusión del PR. |

## 2. Verificación previa a transición `PEER_REVIEW -> QA -> ACEPTADA`

- [x] Diff acotado exclusivamente a los `28` `allowed_paths` declarados en `docs/agentic/packets/P2-004.md` (sin modificar `package.json`, `pnpm-lock.yaml`, `scripts/db/**`, `supabase/migrations/**`, `vitest.config.ts`, `src/components/**`, `src/styles/**`, `public/**`, `sites/**`, `TASK_BOARD.md`, `GATE_STATUS.md` ni `src/modules/audit-observability/**`).
- [x] `format:check`, `lint` (`0` warnings), `typecheck`, `test:unit`, `test:coverage` (`>= 90%` en `src/modules/identity/**` y rutas auth), `build`, `security:sca`, `security:secrets`, `19/19 MATCH` en `sites/**` e higiene LF/sin BOM/`.invalid`/`0` `BANNED_DECK_TERMS` en verde.
- [x] `tests/integration/identity-auth.test.ts` en `PASS` contra `@electric-sql/pglite` con persistencia real en `users`, `consent_records`, `audit_logs`, `favourites` y aislamiento `FORCE RLS`.
- [ ] Revisión independiente aprobada por `arquitecto-seguridad`.
- [ ] PR CI (`CI Baseline` `3/3` incl. `gitleaks`) en verde sobre la PR hacia `master` sin fusionar.
- [ ] `Release Guardian` emite veredicto `ACEPTADA` para `P2-004`.
