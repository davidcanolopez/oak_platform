# Registro de aprobaciones y gobernanza — P1-011

## 1. Separación de responsabilidades

| Rol                                    | Agente                 | Estado                     | Alcance y regla aplicada                                                                                                                                                                                                                                                                                      |
| -------------------------------------- | ---------------------- | -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Execution Owner**                    | `arquitecto-seguridad` | Completado (`PEER_REVIEW`) | Autor de `THREAT_MODEL_V1_REVIEW.md` (`v1.1`), `security-controls-audit.v1.json`, `P1-011.md` §§12–13 y evidencia inicial. **Prohibida la autoaprobación** conforme a `AGENTS.md` y `.agents/rules/oak-quality-gates.md`.                                                                                     |
| **Peer Reviewer independiente**        | `auditor-no-funcional` | `PENDIENTE`                | Revisión técnica independiente (`!= arquitecto-seguridad`) de cobertura `TM-01..TM-17` + `TM-18..TM-24`, `44/44` `AC-*`, `17/17` `NT-*`, `12/12` `INV-*`, `AL-01..AL-06`, backlog `SEC-CTRL-01..13` (`P1-009-REV-01`, `P1-008-OBS-01..03`, notas P3), preservación `G0` y reproducibilidad de `commands.txt`. |
| **Release Guardian (Gate Acceptance)** | `release-guardian`     | `PENDIENTE`                | Único rol autorizado para emitir `ACEPTADA` sobre `P1-011` tras `PEER_REVIEW`, `QA`, `NO_FUNCIONAL`, `19/19 MATCH` `sites/**` y checks verdes en PR CI (`CI Baseline` `3/3` + `GitGuardian`), antes de autorizar `merge` y desbloquear `P1-013`, `P2-002`, `P2-005` y `P2-006`.                               |

## 2. Estado de decisiones de negocio `D0` y `D1`

| Decisión                                                  | Estado en `P1-011`                             | Verificación de cumplimiento en la auditoría                                                                                                                                                               |
| --------------------------------------------------------- | ---------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **`D0` (Trail/running Madrid + Favoritos + Stripe test)** | `APPROVED` (`2026-11-20`)                      | Verificados **`0` controles/endpoints `Out-of-Scope D0`** en `oak-api.v1.json`, `oak-events.v1.json` y diseño; catálogo acotado a `55` municipios de Madrid y modo `Stripe test` hasta `D3`.               |
| **`D1-05..D1-06`**                                        | `PENDING USER VALIDATION`                      | Confirmaciones de lectura/estado en ficha pública auditadas sin auto-aprobación ni bloqueo operativo.                                                                                                      |
| **`D1-07` (`/mis-retos/favoritos`)**                      | `PENDING USER VALIDATION`                      | Incluido bajo aislamiento estricto `user_id` + RLS y retorno `404` en eventos `DRAFT`, sujeto a validación final del usuario en `P1-012`.                                                                  |
| **`D1-08` (edad/menores, cancelación y reembolsos)**      | `PENDING USER VALIDATION`                      | Flujo de cancelación en `cancelMyRegistration` (`SEC-CTRL-01`) y políticas de cancelación/reembolso quedan vinculadas a cierre en `D1` sin habilitar reembolsos autónomos prematuros.                      |
| **`D1-09` (`blocked_by_D1_09`: DNI, salud y menores)**    | `PENDING USER VALIDATION` (`blocked_by_D1_09`) | Bloqueo estricto verificado: **`422 POLICY_LOCKED_BY_D1_09`**, `additionalProperties: false`, `x-oak-d1-09-blocked-fields`, exclusión en export CSV (`AC-J07-03`) y requisito `CHECK SQL` (`SEC-CTRL-11`). |
| **`D1-10` (alcance `ORG_VIEWER` en `/pro`)**              | `PENDING USER VALIDATION`                      | Denegación `403 FORBIDDEN` por defecto para `ORG_VIEWER` en exportación CSV y envío/vista previa de briefings hasta ratificación en `D1`.                                                                  |
| **`D1-11..D1-12` (parámetros operativos)**                | `PENDING USER VALIDATION`                      | Umbrales de rate limiting, `TTL 15 min` y alertas `AL-01..AL-06` auditados sin auto-aprobación de cambios de negocio.                                                                                      |

## 3. Verificación previa a transición `PEER_REVIEW -> QA -> ACEPTADA`

- [x] Diff acotado exclusivamente a los `6` `allowed_paths` de `docs/agentic/packets/P1-011.md` (`THREAT_MODEL.md` `P0-006`, `oak-api.v1.json`, `oak-events.v1.json`, `docs/qa/**` y `src/**` sin modificar).
- [x] `docs/agentic/packets/P1-011.md` actualizado a `status: "PEER_REVIEW"` sin pre-claims de commit ni CI y manteniendo §§14–16 abiertos.
- [x] Cobertura consolidada `24/24` amenazas (`TM-01..TM-17` + `TM-18..TM-24`), `44/44` `AC-*`, `17/17` `NT-*`, `12/12` `INV-*`, `6/6` `AL-01..AL-06` y backlog cerrado `SEC-CTRL-01..13`.
- [ ] PR revisada por `auditor-no-funcional` (`PEER_REVIEW` independiente).
- [ ] `CI Baseline` (`3/3` jobs) y `GitGuardian` verificados en verde sobre la PR sin fusionar.
- [ ] `Release Guardian` registra veredicto `PASS` / `ACEPTADA` antes de fusionar o iniciar `P1-013`, `P2-002`, `P2-005` y `P2-006`.
