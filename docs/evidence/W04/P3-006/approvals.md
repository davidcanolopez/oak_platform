# Registro de aprobaciones y gobernanza — P3-006

## 1. Separación de responsabilidades

| Rol | Agente | Estado | Alcance y regla aplicada |
| --- | --- | --- | --- |
| **Execution Owner** | `frontend` | `DESARROLLO` (entrega lista para revisión) | Implementación de `src/app/explorar/page.tsx`, extensiones retrocompatibles en `HomeHeader.tsx`/`HomeFooter.tsx`/`catalog-format.ts`/`index.ts`, componentes `Explorar*.tsx`, `tests/unit/explorar-catalog.test.tsx`, `tests/e2e/a11y-responsive.spec.ts`, ampliación autorizada en `scripts/ci/run-a11y-checks.ts`, paquete `P3-006.md` y evidencia `W04/P3-006`. **Prohibida la autoaprobación** conforme a `AGENTS.md` y `.agents/rules/oak-quality-gates.md`. |
| **Peer Reviewer independiente** | `qa-e2e` | `PENDIENTE` | Revisión independiente (`!= frontend`) de cumplimiento `D0`/`D1`, filtros/orden/paginación/URL compartible, degradación segura sin `500`, reflow `320 px` y zoom `200 %`, accesibilidad `WCAG 2.2 AA`, cobertura del diff `>= 90 %` y `SEC-CTRL-12`. |
| **Release Guardian** | `release-guardian` | `PENDIENTE` | Verificación independiente en checkout limpio y veredicto `ACEPTADA` previo a fusión del PR. |

## 2. Checklist de verificación previo a `ACEPTADA`

- [x] Diff acotado exclusivamente a `allowed_paths` (incl. `scripts/ci/run-a11y-checks.ts` autorizado en sesión por el orquestador).
- [x] Checks locales en verde (`format:check`, `lint --max-warnings=0`, `typecheck`, `test:unit 163/163`, `test:coverage 99.22% L / 97.51% B diff`, `build`, `test:a11y 8/8 matrix 25/25`, `test:e2e:critical 14/14`, `security:sast 6/6`, `security:secrets 0 findings`, higiene LF/BOM/D1/`BANNED_DECK_TERMS`).
- [ ] Revisión independiente aprobada por `qa-e2e`.
- [ ] Checks de CI en GitHub Actions en verde sobre la PR hacia `master` (sin fusionar).
- [ ] `Release Guardian` emite veredicto `ACEPTADA` para `P3-006`.