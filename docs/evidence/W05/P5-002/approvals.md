# Registro de aprobaciones y gobernanza — P5-002

## 1. Separación de responsabilidades

| Rol | Agente | Estado | Alcance y regla aplicada |
| --- | --- | --- | --- |
| **Execution Owner** | `backend-datos` | Entregado (`DESARROLLO` — `2026-12-27`) | Implementación de `UC-OPS-02..06` (`src/shared/contracts/organizer-ops.ts`, `src/modules/organizer-ops/**`, 3 rutas `/api/v1/pro/**`), tests unitarios e integración PGlite (`FORCE RLS`), paquete `P5-002.md` y evidencia `W05/P5-002`. **Prohibida la autoaprobación.** |
| **Peer Reviewer independiente** | `arquitecto-seguridad` | `PENDIENTE` | Revisión independiente (`!= backend-datos`) de RBAC/RLS (`withRlsContext` sin bypass), anti-enumeración `404`/`403`, `AMB-P502-01` fallback `publicContactEmail`, `AMB-P502-03` bloqueo `status -> 422`, rechazo `modalities -> 409`, ausencia de `event_private_ops` en `preview` y `AuditLog` sin PII. |
| **Release Guardian** | `release-guardian` | `PENDIENTE` | Verificación independiente sobre PR y veredicto `ACEPTADA` previo a fusión. |

## 2. Verificación previa a transición `DESARROLLO -> PEER_REVIEW -> QA -> ACEPTADA`

- [x] Rama `feat/p5-002-event-drafts` creada desde `origin/master @ 504b9e7d3ae20804da0d321c6568323fcf1fcf86`.
- [x] Diff estrictamente acotado a `allowed_paths`.
- [x] Checks locales `format:check`, `lint`, `typecheck`, `test:contract`, `security:sca`, `security:sast`, `security:secrets`, `test:unit`, `test:coverage`, `integration` (`10/10`, `57/57`) y `build` en verde (`EXIT 0`).
- [ ] Checks de CI en GitHub Actions (`4/4 PASS`) sobre PR abierto hacia `master` (sin fusionar).
- [ ] Revisión independiente aprobada por `arquitecto-seguridad`.
- [ ] `Release Guardian` emite veredicto `ACEPTADA` para `P5-002`.
