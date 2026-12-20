# Registro de aprobaciones y gobernanza — P3-003

## 1. Separación de responsabilidades

| Rol | Agente | Estado | Alcance y regla aplicada |
| --- | --- | --- | --- |
| **Execution Owner** | `backend-datos` | Completado (`PEER_REVIEW` — `2026-12-20`) | Implementación de `GET /api/v1/catalog/events/[eventSlug]` (`UC-CAT-02`), migración aditiva `20261220000001_catalog_non_draft_rls.sql`, `ROLLBACK_P3_003.md`, enmienda `ADR-003` §2.2.3, `seed.ts`, paridad OpenAPI, pruebas unitarias e integración PGlite, paquete `P3-003.md` y evidencia `W04/P3-003`. **Prohibida la autoaprobación.** |
| **Dictamen previo (Opción A)** | `release-guardian` (`a5ea72c3`) | Autorizado (`2026-12-20`) | Resolución formal del conflicto entre `oak-api.v1.json` / `API_AND_EVENT_CONTRACTS.md` y `ADR-003#L45` autorizando migración aditiva `PUBLIC_NON_DRAFT` con `published_at_utc`, backfill previo al `CHECK`, trigger anti-leak, `ROLLBACK_P3_003.md` y enmienda `ADR-003` §2.2.3. |
| **Peer Reviewer independiente** | `arquitecto-seguridad` | `PENDIENTE` | Revisión independiente (`!= backend-datos`) de migración, trigger `oak_sync_event_published_at`, predicados `SECURITY DEFINER`, aislamiento `SUSPENDED`/`DRAFT`/`DRAFT->CANCELLED`/`event_private_ops`, `404` anti-enumeración (`NT-09`), rate limit previo a sesión y `allowed_paths`. |
| **Release Guardian (Fase 3 / Wave 2)** | `release-guardian` | `PENDIENTE` | Verificación independiente en checkout limpio y veredicto `ACEPTADA` previo a fusión del PR. |

## 2. Verificación previa a transición `PEER_REVIEW -> QA -> ACEPTADA`

- [x] Diff acotado exclusivamente a los `allowed_paths` autorizados por `release-guardian` para `P3-003`.
- [x] Checks locales en verde (`format:check`, `lint --max-warnings=0`, `typecheck`, `test:contract 11/11`, `security:sast 6/6`, `test:unit 152/152`, cobertura `catalog 99.81% L / 98.60% B`, `db:migrate:fresh`, `db:migrate:previous`, `db:seed:check`, `test:integration 36/36`, `build`, `security:secrets 0 findings`).
- [ ] Revisión independiente aprobada por `arquitecto-seguridad`.
- [ ] Checks de CI en GitHub Actions en verde (`4/4 PASS`) sobre la PR hacia `master` (sin fusionar).
- [ ] `Release Guardian` emite veredicto `ACEPTADA` para `P3-003`.
