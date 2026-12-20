# Registro de aprobaciones y gobernanza — P3-004

## 1. Separación de responsabilidades

| Rol | Agente | Estado | Alcance y regla aplicada |
| --- | --- | --- | --- |
| **Execution Owner** | `backend-datos` | Completado (`PEER_REVIEW` — `2026-12-20`) | Implementación de `GET/PUT/DELETE /api/v1/catalog/favourites*` (`UC-CAT-03..05`), contratos Zod, paridad OpenAPI, pruebas unitarias e integración PGlite (`FORCE RLS`), paquete `P3-004.md` y evidencia `W04/P3-004`. **Prohibida la autoaprobación.** |
| **Peer Reviewer independiente** | `arquitecto-seguridad` | `PENDIENTE` | Revisión independiente (`!= backend-datos`) de RBAC (`ADMIN -> 403`, `ANONYMOUS -> 401`), CSRF same-origin, rate limit `athlete-read-60rpm` / `athlete-write-30rpm`, `404` anti-enumeración, idempotencia `PUT`/`DELETE`, `PUBLIC_NON_DRAFT`, `0` `EventPrivateOps`, `0` PII en logs y nota defense-in-depth sobre `favourites_insert_self_published`. |
| **Release Guardian** | `release-guardian` | `PENDIENTE` | Verificación independiente en checkout limpio y veredicto `ACEPTADA` previo a fusión del PR. |

## 2. Verificación previa a transición `PEER_REVIEW -> QA -> ACEPTADA`

- [x] Rama `feat/p3-004-favourites` creada exactamente sobre `origin/master @ a6f013b03592ff8527530a86b8e63445e4c243a2`.
- [x] Diff acotado exclusivamente a `allowed_paths`.
- [x] Checks locales en verde (`format:check`, `lint --max-warnings=0`, `typecheck`, `test:contract 11/11`, `security:sast 6/6`, `security:secrets 0 findings`, `test:unit 173/173`, cobertura `catalog 99.71% L / 97.61% B`, `test:integration --no-file-parallelism 40/40`, `build`).
- [ ] Revisión independiente aprobada por `arquitecto-seguridad`.
- [ ] Checks de CI en GitHub Actions en verde sobre la PR hacia `master` (sin fusionar).
- [ ] `Release Guardian` emite veredicto `ACEPTADA` para `P3-004`.