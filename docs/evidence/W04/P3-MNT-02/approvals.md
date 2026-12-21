# Registro de aprobaciones y gobernanza — P3-MNT-02

## 1. Separación de responsabilidades

| Rol | Agente | Estado | Alcance y regla aplicada |
| --- | --- | --- | --- |
| **Execution Owner** | `frontend` | `DESARROLLO` (entrega lista para revisión) | Implementación del hotfix `DEF-P3-009-01` (`toRawCatalogSearchInput` + `src/app/explorar/page.tsx`) y `DEF-P3-009-02` (`RetoDetailHero.tsx`), tests anti-regresión en `explorar-catalog.test.tsx` y `reto-detail.test.tsx`, paquete `P3-MNT-02.md` y evidencia `W04/P3-MNT-02`. **Prohibida la autoaprobación**. |
| **Peer Reviewer independiente** | `qa-e2e` | `PENDIENTE` | Re-validación independiente (`!= frontend`) de `DEF-P3-009-01` y `DEF-P3-009-02` con `P3-009` (E2E/axe sembrado sobre `/explorar` y `/retos/[slug]`), verificación de cobertura `>= 90 %` L/B y revisión del diff mínimo. |
| **Release Guardian** | `release-guardian` | `PENDIENTE` | Verificación independiente en checkout limpio y veredicto `ACEPTADA` previo a fusión del PR. |

## 2. Checklist de verificación previo a `ACEPTADA`

- [x] Rama `fix/p3-mnt-02-hotfix` creada exactamente desde `origin/master` (`3937e3af9d763f5b99a081b9a3e5c2cf4d476551`).
- [x] Diff acotado exclusivamente a `allowed_paths`.
- [x] Checks locales en verde (`format:check`, `lint`, `typecheck`, `test:unit`, `test:coverage`, `build`, `test:a11y`, `test:e2e:critical`, `security:sast`, `security:secrets`).
- [ ] Re-validación independiente E2E/axe sembrada (`P3-009`) y peer review aprobados por `qa-e2e`.
- [ ] Checks de CI en GitHub Actions en verde sobre la PR hacia `master` (sin fusionar).
- [ ] `Release Guardian` emite veredicto `ACEPTADA` para `P3-MNT-02`.