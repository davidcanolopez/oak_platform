# Registro de aprobaciones y gobernanza — P4-002

## 1. Separación de responsabilidades

| Rol | Agente | Estado | Alcance y regla aplicada |
| --- | --- | --- | --- |
| **Execution Owner** | `backend-datos` | En entrega (`DESARROLLO -> PEER_REVIEW`, `2026-12-27`) | Implementación del módulo `registration` (`UC-REG-01..05, UC-REG-07`), contratos Zod, 6 route handlers, tests unitarios e integración PGlite (`FORCE RLS`), paquete `P4-002.md` y evidencia `W04/P4-002`. **Prohibida la autoaprobación.** |
| **Peer Reviewer independiente** | `arquitecto-seguridad` | `PENDIENTE` | Revisión independiente (`!= backend-datos`) de RBAC (`OWN_REGISTRATION_USER_ID`, `ANONYMOUS -> 401`, `ADMIN -> 403`, miembro de org no dueño -> `403`), CSRF same-origin, rate limit `registration-write-20rpm` / `athlete-read-60rpm`, mapeo exacto de `oak_change_draft_modality`, `D1-09` previo a `strictObject`, rollback atómico de `alsoSaveToProfile`, `consent_records` append-only sin duplicado, `0` `admin-client`/`withSystemBypassTx` y `AuditLog` sin PII. |
| **Release Guardian** | `release-guardian` | `PENDIENTE` | Verificación independiente sobre checkout limpio, validación de gates `G1-G3` y nota para futura micro-enmienda en `oak-events.v1.json` (`REGISTRATION_MODALITY_UPDATED`). |

## 2. Notas de gobernanza contractual

- `docs/architecture/contracts/oak-api.v1.json` y `docs/architecture/contracts/oak-events.v1.json` **no fueron modificados** en P4-002 (`CONTRACT_FREEZE_V1` intacto).
- Se deja trazada una futura micro-enmienda pre-`G5`/`G6` en `oak-events.v1.json` para incorporar formalmente la acción `REGISTRATION_MODALITY_UPDATED` en `AuditLogAction`.
- El alcance de `POST /api/v1/registrations/{registrationId}/cancel` queda explícitamente acotado a `DRAFT -> CANCELLED` (`409 CONFLICT` para otros estados hasta `P4-004`).
