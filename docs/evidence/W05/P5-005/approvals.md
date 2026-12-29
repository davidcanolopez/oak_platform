# Registro de aprobaciones y gobernanza — P5-005

## 1. Separación de responsabilidades

| Rol | Agente | Estado | Alcance y regla aplicada |
| --- | --- | --- | --- |
| **Execution Owner** | `frontend` | En entrega (`DESARROLLO -> PEER_REVIEW`, `2026-12-28`) | Implementación de `/pro/eventos`, `/pro/eventos/nuevo`, `/pro/eventos/[eventId]` (`edicion`, `modalidades` solo lectura `P5-003`, `publicacion` checklist `P5-006`, `vista-previa` sin fugas privadas), `ProHeaderNav`, pruebas unitarias/componentes y E2E Playwright con axe-core y capturas. **Prohibida la autoaprobación.** |
| **Peer Reviewer independiente** | `qa-e2e` | `PENDIENTE` | Revisión independiente (`!= frontend`) de flujos CRUD/preview organizador, aislamiento RBAC (`ORG_VIEWER`, `ATHLETE`, `ADMIN`, cross-tenant), `CONFLICTO-2`, WCAG 2.2 AA (`320/390/768/1200/1440`, zoom `200%`, teclado, `prefers-reduced-motion`) y regresiones `test:e2e:critical` / `test:a11y`. |
| **Release Guardian** | `release-guardian` | `PENDIENTE` | Verificación independiente sobre checkout limpio, validación de gates `G1-G5`, `DIFF_LINES >= 90%` / `DIFF_BRANCHES >= 90%`, ausencia de fugas privadas en preview y autorización de PR. |