# Registro de aprobaciones y gobernanza — P3-005

## 1. Separación de responsabilidades

| Rol | Agente | Estado | Alcance y regla aplicada |
| --- | --- | --- | --- |
| **Execution Owner** | `frontend` | Completado (`PEER_REVIEW` — `2026-12-20`) | Implementación de `src/app/page.tsx`, `src/components/catalog/**`, `tests/unit/page.test.tsx`, `tests/unit/home-catalog.test.tsx`, actualización autorizada de línea 30 en `tests/e2e/foundation-auth.spec.ts`, paquete `P3-005.md` y evidencia `W04/P3-005`. **Prohibida la autoaprobación** conforme a `AGENTS.md` y `.agents/rules/oak-quality-gates.md`. |
| **Peer Reviewer independiente** | `qa-e2e` | `PENDIENTE` | Revisión independiente (`!= frontend`) de cumplimiento `D1-06`/`D1-07`/`D1-12`, reflow `320 px` y zoom `200 %`, accesibilidad `WCAG 2.2 AA`, cobertura `100 %` del diff, `SEC-CTRL-12` y alcance de `allowed_paths`. |
| **Release Guardian (Fase 3 / Wave 2)** | `release-guardian` | `PENDIENTE` | Verificación independiente en checkout limpio y veredicto `ACEPTADA` previo a fusión del PR. |

## 2. Verificación previa a transición `PEER_REVIEW -> QA -> ACEPTADA`

- [x] Diff acotado exclusivamente a `allowed_paths` (incl. `tests/e2e/foundation-auth.spec.ts:30` autorizado en sesión por el orquestador).
- [x] Checks locales en verde (`format:check`, `lint --max-warnings=0`, `typecheck`, `test:unit 141/141`, `test:coverage 100.00% L / 100.00% B diff`, `build`, `test:e2e:critical 14/14`, `test:a11y 8/8 matrix 20/20`, `security:sast 6/6`, `security:secrets 0 findings`, `sites/** 19/19 MATCH`, higiene LF/BOM/D1/`.invalid`/`BANNED_DECK_TERMS`).
- [ ] Revisión independiente aprobada por `qa-e2e`.
- [ ] Checks de CI en GitHub Actions en verde (`4/4 PASS`) sobre la PR hacia `master` (sin fusionar).
- [ ] `Release Guardian` emite veredicto `ACEPTADA` para `P3-005`.
