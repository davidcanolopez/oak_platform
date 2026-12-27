# Registro de aprobaciones y gobernanza — P4-001

## 1. Separación de responsabilidades

| Rol | Agente | Estado | Alcance y regla aplicada |
| --- | --- | --- | --- |
| **Execution Owner** | `backend-datos` | En entrega (`DESARROLLO -> PEER_REVIEW`, `2026-12-27`) | Implementación del módulo `athlete` (`AthleteProfile` + `ConsentRecord` append-only, `UC-ATH-01..03`), contratos Zod, pruebas unitarias e integración PGlite (`FORCE RLS`), paquete `P4-001.md` y evidencia `W04/P4-001`. **Prohibida la autoaprobación.** |
| **Peer Reviewer independiente** | `arquitecto-seguridad` | `PENDIENTE` | Revisión independiente (`!= backend-datos`) de RBAC (`OWN_USER_ID`, `ANONYMOUS -> 401`, `ADMIN -> 403`), CSRF same-origin, rate limit `athlete-read-60rpm` / `athlete-write-20rpm`, guard `D1-09` por presencia de clave y menores `< 18` UTC, `AMB-P4-01` (`404 PROFILE_NOT_FOUND`), `AMB-P4-05` (`42501 -> 403`), `0` `withSystemBypassTx`, `0` `@/modules/catalog` y `AuditLog` sin PII. |
| **Release Guardian** | `release-guardian` | `PENDIENTE` | Verificación independiente sobre checkout limpio, validación de gates `G1-G3` y nota para futura micro-enmienda OpenAPI pre-`G5`/`G6` (`AMB-P4-01`). |

## 2. Nota de gobernanza contractual (`AMB-P4-01`)

- `docs/architecture/contracts/oak-api.v1.json` **no fue modificado** en P4-001 (`CONTRACT_FREEZE_V1` intacto).
- Se deja trazada la necesidad de una micro-enmienda OpenAPI pre-`G5`/`G6` para documentar formalmente la respuesta `404 PROFILE_NOT_FOUND` en `GET /api/v1/athlete/profile` cuando el usuario autenticado no tiene fila en `public.athlete_profiles`.
