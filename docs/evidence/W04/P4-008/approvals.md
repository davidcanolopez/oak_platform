# Registro de aprobaciones y gobernanza — P4-008

## 1. Separación de responsabilidades

| Rol | Agente | Estado | Alcance y regla aplicada |
| --- | --- | --- | --- |
| **Execution Owner** | `frontend` | En entrega (`DESARROLLO -> PEER_REVIEW`, `2026-12-30`) | Implementación del wizard de inscripción en 4 etapas (`/inscripciones/[eventId]/{modalidad,datos,revision,pago}`), `AMB-P408-01..08`, `CONFLICTO-2`, bloqueo `D1-09`, corrección de contraste sobre `sand.300`, pruebas unitarias, integración `catalog` y E2E real con capturas y reporte axe-core `20/20`. **Prohibida la autoaprobación.** |
| **Peer Reviewer independiente** | `qa-e2e` | `PENDIENTE` | Revisión independiente (`!= frontend`) de los journeys gratuitos/pago, `AMB-P408-01..08`, `CONFLICTO-2` (`0` `[role="alert"]`), `D1-09`, accesibilidad WCAG 2.2 AA (`20/20`, teclado, `DialogSheet`, zoom `200%`, `320px`), `discovery-catalog.spec.ts`, `test:e2e:critical` y `test:a11y`. |
| **Release Guardian** | `release-guardian` | `PENDIENTE` | Verificación independiente sobre checkout limpio tras `DoR PASS` (`ca3a7cfb`), validación de `allowed_paths`, cobertura diff `src/` (`97.05% L / 93.04% B`), simulaciones E2E etiquetadas y desviaciones documentadas (streaming HTTP `200` en `loading.tsx`, `<next-route-announcer>`, `ADMIN` unitario, `gitleaks`). |
