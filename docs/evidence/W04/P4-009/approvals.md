# Registro de aprobaciones y gobernanza — P4-009

| Rol | Agente | Estado | Alcance y regla aplicada |
| --- | --- | --- | --- |
| **Execution Owner** | `frontend` | En entrega (`DESARROLLO -> PEER_REVIEW`, `2026-12-30`) | Implementación de `/inscripciones/[eventId]/resultado` (`AMB-P409-01..08`, `CONFLICTO-2`, `NT-16`), pruebas unitarias y E2E con matriz `axe-core` `20/20`. **Prohibida la autoaprobación.** |
| **Peer Reviewer independiente** | `qa-e2e` | `PENDIENTE` | Revisión independiente (`!= frontend`) de polling acotado, `429 Retry-After`, `PENDING_PAYMENT` caducado vs `DRAFT+FAILED`, `AMB-P409-08`, `NT-16`, `CONFLICTO-2` y suite E2E/A11y. |
| **Release Guardian** | `release-guardian` | `PENDIENTE` | Verificación independiente sobre checkout limpio tras `DoR PASS` (`37d47cef`), validación de `allowed_paths`, cobertura diff `src/` (`>= 90% L/B`), simulaciones E2E etiquetadas y ausencia de regresiones. |