# Registro de aprobaciones y gobernanza — P1-009

## 1. Separación de responsabilidades

| Rol                                               | Agente                 | Estado                     | Alcance y regla aplicada                                                                                                                                        |
| ------------------------------------------------- | ---------------------- | -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Execution Owner**                               | `arquitecto-seguridad` | Completado (`PEER_REVIEW`) | Autor de contratos `v1.0.0`, packet §12–§13 y evidencia inicial. **Prohibida la autoaprobación** conforme a `AGENTS.md` y `.agents/rules/oak-quality-gates.md`. |
| **Peer Reviewer independiente**                   | `auditor-no-funcional` | `PENDIENTE`                | Revisión técnica independiente de diff, OpenAPI `3.1.0`, JSON Schema `2020-12`, seguridad RBAC/PII/`OBS-01..03` y reproducibilidad de `commands.txt`.           |
| **Release Guardian (Gate W02 / Task Acceptance)** | `release-guardian`     | `PENDIENTE`                | Único rol autorizado para emitir `ACEPTADA` (`G1`) sobre `P1-009` tras `PEER_REVIEW`, `QA`, `NO_FUNCIONAL` y checks verdes en PR CI.                            |

## 2. Estado de decisiones de negocio `D0` y `D1`

| Decisión                                                            | Estado en `P1-009`                                                                 | Impacto en contratos `v1.0.0`                                                                                                                                                                                                                            |
| ------------------------------------------------------------------- | ---------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **`D0` (Alcance V1 trail/running Madrid)**                          | Vigente como supuesto contractual (`PENDING USER APPROVAL` en gate D0 consolidado) | Cero endpoints o campos de capacidades `Out-of-Scope D0`. Catálogo acotado a `55` municipios de Madrid y `EUR` / `Europe/Madrid`.                                                                                                                        |
| **`D1-05..D1-06`**                                                  | `PENDING USER VALIDATION`                                                          | Confirmaciones e identidad/estado visual de ficha pública de evento modelados sin bloquear futuras variantes aprobadas.                                                                                                                                  |
| **`D1-07..D1-08`**                                                  | `PENDING USER VALIDATION`                                                          | Flujo de favoritos/trayectoria (`athlete-journey`), flujo de 4 etapas + checkout test y políticas finas de cancelación/reembolso (`cancelMyRegistration`, `cancelEvent`) marcados `PENDING_USER_VALIDATION` sin autoaprobación.                          |
| **`D1-09` (`blocked_by_D1_09`: DNI, documentos y campos clínicos)** | `PENDING USER VALIDATION` (`blocked_by_D1_09`)                                     | Bloqueo activo `blocked_by_D1_09` en `AthleteProfile`, `RegistrationParticipant` (`documentType: null`, `documentNumber: null`) y exportación CSV; rechazo estricto **`422 POLICY_LOCKED_BY_D1_09`** ante intentos de envío hasta aprobación de usuario. |
| **`D1-10..D1-12`**                                                  | `PENDING USER VALIDATION`                                                          | Ventanas operativas, umbrales de alertas/comunicaciones y exportación CSV parametrizados para cierre en D1 sin alterar `Payment.status`.                                                                                                                 |

## 3. Verificación previa a transición `PEER_REVIEW -> QA -> ACEPTADA`

- [x] Los cambios locales pertenecen exclusivamente a los `7` `allowed_paths` de `docs/agentic/packets/P1-009.md`.
- [x] `docs/agentic/packets/P1-009.md` actualizado a `status: "PEER_REVIEW"` sin pre-claims de commit ni CI y manteniendo §§14–16 abiertos.
- [ ] PR revisada por `auditor-no-funcional` (`PEER_REVIEW` independiente).
- [ ] `CI Baseline` (`3/3` jobs) y `GitGuardian` verificados en verde sobre la PR sin fusionar.
- [ ] `Release Guardian` registra veredicto `PASS` / `ACEPTADA` antes de fusionar o abrir dependencias aguas abajo que requieran `P1-009`.
