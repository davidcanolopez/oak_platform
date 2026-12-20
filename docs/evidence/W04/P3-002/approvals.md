# Registro de aprobaciones y gobernanza — P3-002

## 1. Separación de responsabilidades

| Rol | Agente | Estado | Alcance y regla aplicada |
| --- | --- | --- | --- |
| **Execution Owner** | `backend-datos` | Completado (`PEER_REVIEW` — `2026-12-20`) | Implementación de los filtros y ordenaciones de `GET /api/v1/catalog/events`, cierre `P3-001-P3-03` en `scripts/ci/run-contract-checks.ts`, pruebas unitarias e integración PGlite, paquete `P3-002.md` y evidencia `W04/P3-002`. **Prohibida la autoaprobación** conforme a `AGENTS.md` y `.agents/rules/oak-quality-gates.md`. |
| **Peer Reviewer independiente** | `arquitecto-seguridad` | `PENDIENTE` | Revisión independiente (`!= backend-datos`) de parametrización SQL, escape `LIKE`, ausencia de `q` en logs, códigos `422 DOMAIN_SCOPE_VIOLATION_D0` / `422 DATE_RANGE_INVERTED`, límites `Europe/Madrid` DST, partición `distancia`, `EXISTS` unificado, `run-contract-checks.ts` y `allowed_paths`. |
| **Release Guardian (Fase 3 / Wave 2)** | `release-guardian` | `PENDIENTE` | Verificación independiente en checkout limpio y veredicto `ACEPTADA` previo a fusión del PR. |

## 2. Verificación previa a transición `PEER_REVIEW -> QA -> ACEPTADA`

- [x] Diff acotado exclusivamente a los `allowed_paths` de `P3-002`.
- [x] Checks locales en verde (`format:check`, `lint --max-warnings=0`, `typecheck`, `test:unit 136/136`, `test:coverage 99.76% L / 98.66% B en archivos catalog modificados`, `test:contract 11/11`, `security:sast 6/6`, `test:integration 31/31`, `build`, `security:secrets 0 findings`, `sites/** 19/19 MATCH`, higiene `9/9 PASS`).
- [ ] Revisión independiente aprobada por `arquitecto-seguridad`.
- [ ] Checks de CI en GitHub Actions en verde (`4/4 PASS`) sobre la PR hacia `master` (sin fusionar).
- [ ] `Release Guardian` emite veredicto `ACEPTADA` para `P3-002`.
