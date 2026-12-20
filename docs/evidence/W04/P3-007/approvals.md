# Registro de aprobaciones y gobernanza — P3-007

## 1. Separación de responsabilidades

| Rol | Agente | Estado | Alcance y regla aplicada |
| --- | --- | --- | --- |
| **Execution Owner** | `frontend` | `DESARROLLO` (entrega lista para revisión) | Implementación de `src/app/retos/[slug]/{page,not-found}.tsx`, `src/components/catalog/RetoDetail*.tsx`, extensiones en `catalog-format.ts`/`index.ts`, `tests/unit/reto-detail.test.tsx`, paquete `P3-007.md` y evidencia `W04/P3-007`. **Prohibida la autoaprobación** conforme a `AGENTS.md` y `.agents/rules/oak-quality-gates.md`. |
| **Peer Reviewer independiente** | `qa-e2e` | `PENDIENTE` | Revisión independiente (`!= frontend`) de paridad con `PublicEventDetail` (20 campos), `404` anti-enumeración, degradación `error`, `canRegister`/`registrationBlockedReason`, `returnTo` seguro (`SEC-CTRL-10`), accesibilidad `WCAG 2.2 AA` y cobertura diff `>= 90 %`. |
| **Release Guardian** | `release-guardian` | `PENDIENTE` | Verificación independiente en checkout limpio y veredicto `ACEPTADA` previo a fusión del PR. |

## 2. Checklist de verificación previo a `ACEPTADA`

- [x] Rama `feat/p3-007-reto-detail` creada exactamente desde `origin/master` (`a6f013b03592ff8527530a86b8e63445e4c243a2`).
- [x] Diff acotado exclusivamente a `allowed_paths` (`0` cambios en `src/modules/**`, `src/shared/**`, `src/app/api/**`, `src/app/explorar/**`, `src/app/page.tsx`, `src/components/ui/**`, `scripts/**`, `tests/e2e/**`, migraciones SQL, `CONTRACT_FREEZE_V1` ni `sites/**`).
- [x] Checks locales en verde (revalidados tras ajuste de comentario JSDoc en `RetoDetailPolicies.tsx`).
- [ ] Revisión independiente aprobada por `qa-e2e`.
- [ ] Checks de CI en GitHub Actions en verde sobre la PR hacia `master` (sin fusionar).
- [ ] `Release Guardian` emite veredicto `ACEPTADA` para `P3-007`.
