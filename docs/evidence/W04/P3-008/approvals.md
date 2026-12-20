# Registro de aprobaciones y gobernanza — P3-008

## 1. Separación de responsabilidades

| Rol | Agente | Estado | Alcance y regla aplicada |
| --- | --- | --- | --- |
| **Execution Owner** | `frontend` | `DESARROLLO` (entrega lista para revisión) | Implementación de `catalog-ssr-actor.ts`, `favourites-client.ts`, `Favourites*`, `src/app/mis-retos/favoritos/page.tsx`, integración en `/`, `/explorar`, `/retos/[slug]`, `HomeHeader`, `tests/unit/favourites-ui.test.tsx`, paquete `P3-008.md` y evidencia `W04/P3-008`. **Prohibida la autoaprobación**. |
| **Peer Reviewer independiente** | `qa-e2e` | `PENDIENTE` | Revisión independiente (`!= frontend`) de sesión SSR fail-safe, RBAC (`ADMIN -> 403`, anónimo -> redirect), flujo `intent=fav`, regla de dominio en `/retos/[slug]`, `PUT`/`DELETE` same-origin, a11y `WCAG 2.2 AA` y cobertura `>= 90 %` L/B por archivo. |
| **Release Guardian** | `release-guardian` | `PENDIENTE` | Verificación independiente en checkout limpio y veredicto `ACEPTADA` previo a fusión del PR. |

## 2. Checklist de verificación previo a `ACEPTADA`

- [x] Rama `feat/p3-008-favourites-ui` creada exactamente desde `origin/master` (`cf3c4916c9a6bf130bceb1cdeb70e526c0e812bc`).
- [x] Diff acotado exclusivamente a `allowed_paths`.
- [x] Checks locales en verde (`format:check`, `lint`, `typecheck`, `test:unit`, `test:coverage`, `build`, `test:a11y`, `test:e2e:critical`, `security:sast`, `security:secrets`).
- [ ] Revisión independiente aprobada por `qa-e2e`.
- [ ] Checks de CI en GitHub Actions en verde sobre la PR hacia `master` (sin fusionar).
- [ ] `Release Guardian` emite veredicto `ACEPTADA` para `P3-008`.
