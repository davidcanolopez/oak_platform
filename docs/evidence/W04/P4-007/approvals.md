# Registro de aprobaciones y gobernanza — P4-007

## 1. Separación de responsabilidades

| Rol | Agente | Estado | Alcance y regla aplicada |
| --- | --- | --- | --- |
| **Execution Owner** | `frontend` | En entrega (`DESARROLLO -> PEER_REVIEW`, `2026-12-27`) | Implementación de `/perfil` (`datos`, `preferencias`, `privacidad`), proyección cliente sin `email`/`userId`, `AMB-P4-01`, `AMB-P407-01`, `CONFLICTO-2`, bloqueo `D1-09`, pruebas unitarias y E2E real con capturas y reporte axe-core. **Prohibida la autoaprobación.** |
| **Peer Reviewer independiente** | `qa-e2e` | `PENDIENTE` | Revisión independiente (`!= frontend`) de journeys `/perfil`, accesibilidad WCAG 2.2 AA (`CONFLICTO-2`, teclado, zoom `200%`, `320px`), `AMB-P4-01`, `AMB-P407-01`, `D1-09`, ausencia de `userId`/`email` y regresiones `test:e2e:critical` / `test:a11y`. |
| **Release Guardian** | `release-guardian` | `PENDIENTE` | Verificación independiente sobre checkout limpio, validación de gates y evaluación de desviaciones documentadas (HTTP streaming en `loading.tsx`/`redirect()`, `ADMIN` `StateShell 403`, nombre de proyecto Playwright). |
