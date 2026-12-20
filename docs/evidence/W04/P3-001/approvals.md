# Registro de aprobaciones y gobernanza — P3-001

## 1. Separación de responsabilidades

| Rol | Agente | Estado | Alcance y regla aplicada |
| --- | --- | --- | --- |
| **Execution Owner** | `backend-datos` | Completado (`PEER_REVIEW` — `2026-12-20`) | Implementación de `src/shared/contracts/catalog.ts`, `src/modules/catalog/**`, `src/app/api/v1/catalog/events/route.ts`, pruebas unitarias e integración PGlite, paquete `P3-001.md` y evidencia `W04/P3-001`. **Prohibida la autoaprobación** conforme a `AGENTS.md` y `.agents/rules/oak-quality-gates.md`. |
| **Peer Reviewer independiente** | `arquitecto-seguridad` | `PENDIENTE` | Revisión independiente (`!= backend-datos`) de contratos Zod `strict`, ausencia de `withSystemBypassTx`/`EventPrivateOps`/PII, orden rate limit -> sesión opcional, aislamiento `isFavourite` bajo `FORCE RLS`, política `Cache-Control` y `allowed_paths`. |
| **Release Guardian (Fase 3 / Wave 1)** | `release-guardian` | `PENDIENTE` | Verificación independiente en checkout limpio y veredicto `ACEPTADA` previo a fusión del PR. |

## 2. Verificación previa a transición `PEER_REVIEW -> QA -> ACEPTADA`

- [x] Diff acotado exclusivamente a los `allowed_paths` de `P3-001`.
- [x] Checks locales en verde (`format:check`, `lint --max-warnings=0`, `typecheck`, `test:unit 130/130`, `test:coverage 99.51% L / 98.50% B diff`, `test:contract 10/10`, `security:sast 6/6`, `test:integration 26/26`, `build`, `security:secrets 0 findings`, `sites/** 19/19 MATCH`, higiene LF/BOM/`.invalid`/`assertNoBannedMockData()`).
- [ ] Revisión independiente aprobada por `arquitecto-seguridad`.
- [ ] Checks de CI en GitHub Actions en verde (`4/4 PASS`) sobre la PR hacia `master` (sin fusionar).
- [ ] `Release Guardian` emite veredicto `ACEPTADA` para `P3-001`.
