# Registro de aprobaciones y gobernanza — P5-006

## 1. Separación de responsabilidades

| Rol | Agente | Estado | Alcance y regla aplicada |
| --- | --- | --- | --- |
| **Execution Owner** | `frontend` | En entrega (`DESARROLLO -> PEER_REVIEW`, `2026-12-29`) | Conexión de `/pro/eventos/[eventId]?vista=publicacion` a las 4 transiciones de ciclo de vida P5-004 (`publish`, `unpublish`, `close`, `cancel`) con `DialogSheet`, restauración de foco en `Escape`/cancelación, RBAC en cliente, `CONFLICTO-2` (`0` `[role="alert"]` de aplicación), manejo vivo de `422`/`409`, paridad de `ProEventPublicPreview` (`P505-P3-01`, `AMB-P506-02/03/05`), pruebas unitarias y E2E Playwright con `axe-core` y capturas. **Prohibida la autoaprobación.** |
| **Peer Reviewer independiente** | `qa-e2e` | `PENDIENTE` | Revisión independiente (`!= frontend`) de transiciones de ciclo de vida, errores `422`/`409`, cancelación irreversible con motivo obligatorio, separación SSR en `vista-previa`, `CONFLICTO-2`, restauración de foco en `DialogSheet` y matriz WCAG 2.2 AA (`320/390/768/1200/1440`, zoom `200%`, teclado, `prefers-reduced-motion`). |
| **Release Guardian** | `release-guardian` | `PENDIENTE` | Verificación independiente sobre checkout limpio, validación de gates `G1`, `G2` y `G4`, cobertura global `>=85% L / >=80% B` y diff `src/` `>=90% L y B`, cumplimiento estricto de `allowed_paths`/`forbidden_paths` (DoR `4de8e087`) y autorización de fusión. |
