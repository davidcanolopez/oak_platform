# Registro de aprobaciones y gobernanza — P5-004

## 1. Separación de responsabilidades

| Rol | Agente | Estado | Alcance y regla aplicada |
| --- | --- | --- | --- |
| **Execution Owner** | `backend-datos` | Entregado (`DESARROLLO` — `2026-12-29`) | Implementación de `P5-004` (`UC-OPS-08`, `AMB-P504-01..04`) en `src/shared/contracts/organizer-ops.ts`, `src/modules/organizer-ops/**`, 4 Route Handlers (`publish`, `unpublish`, `close`, `cancel`), tests unitarios e integración PGlite (`FORCE RLS`), paquete `P5-004.md` y evidencia `W05/P5-004`. **Prohibida la autoaprobación.** |
| **Peer Reviewer independiente** | `arquitecto-seguridad` | `PENDIENTE` | Revisión independiente (`!= backend-datos`) de RBAC `org:events:write`, anti-IDOR cross-tenant, ausencia de `admin-client`/`withSystemBypassTx`, locks canónicos en `unpublish`, checklist endurecido (`AMB-P504-02`/`03`), validación `CancelEventRequest` (`400`/`415`/`422`), `cancel` sin side-effects sobre inscripciones/cupos/comunicaciones y `AuditLog` sin PII. |
| **Release Guardian** | `release-guardian` | `PENDIENTE` | Verificación independiente sobre PR y veredicto `ACEPTADA` previo a fusión. |

## 2. Verificación previa a transición `DESARROLLO -> PEER_REVIEW -> QA -> ACEPTADA`

- [x] Rama `feat/p5-004-event-lifecycle` creada desde `master @ 91887f236aa8f0082cb33a5b1a9d4c342c4a6fc2`.
- [x] Diff estrictamente acotado a `allowed_paths` (`0` archivos prohibidos; sin `/complete/route.ts`).
- [x] Checks locales `format:check`, `lint`, `typecheck`, `test:contract`, `security:sca`, `security:sast`, `security:secrets`, `test:unit`, `test:coverage` (`100% L / 100% B` diff `src/`), `integration --no-file-parallelism` (`14/14`, `73/73`) y `build` en verde (`EXIT 0`).
- [ ] Checks de CI en GitHub Actions sobre PR abierto hacia `master` (sin fusionar).
- [ ] Revisión independiente aprobada por `arquitecto-seguridad`.
- [ ] `Release Guardian` emite veredicto `ACEPTADA` para `P5-004`.
