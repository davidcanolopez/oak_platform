# Registro de aprobaciones y gobernanza — P1-012 (Puerta D1)

- **Tarea:** `P1-012` — Registrar aprobación explícita del usuario en Puerta `D1` (`D1-01..D1-14`)
- **Rama aislada:** `feat/p1-012-d1-approval`
- **Base SHA:** `81a0a6f9450224cfefce1af85656bab0ba04600f` (`master`)
- **Estado solicitado:** `PEER_REVIEW`

## Separación de responsabilidades

| Rol                                    | Agente / Actor                             | Estado                    | Notas y regla aplicada                                                                                                                                                                                                                                                   |
| -------------------------------------- | ------------------------------------------ | ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Aprobador de negocio (`Puerta D1`)** | `User (David)` / `usuario-validador (USR)` | `APPROVED` (`2026-12-04`) | Validación explícita `"ok a todo"` sobre `D1-01..D1-14` respaldada por prototipo `P1-007` (`master @ 5beccb1` / `playwright-a11y-report.json`), manteniendo activos pendientes pre-`P2-007` (`D1-03`, `D1-04`, `D1-12`), `blocked_by_D1_09` y `ORG_VIEWER` solo lectura. |
| **Materialización documental**         | `documentacion-handoff`                    | Entregado (`PEER_REVIEW`) | Registro formal en `DECISION_LOG.md`, `TASK_BOARD.md`, `P1-012.md` y `docs/evidence/W02/P1-012/` dentro de los `6` `allowed_paths`. No auto-aprueba `ACEPTADA`.                                                                                                          |
| **Reviewer independiente y Guardian**  | `release-guardian`                         | `PENDIENTE`               | Único rol autorizado para revisar independientemente esta entrega y emitir `PASS` / `ACEPTADA` antes de desbloquear `P1-013` y fusionar la PR.                                                                                                                           |

## Checklist de transición `PEER_REVIEW -> ACEPTADA`

- [x] Validación explícita del usuario (`User (David)`, `2026-12-04`, `"ok a todo"`) registrada en `docs/agentic/DECISION_LOG.md` con `D1-01..D1-14`.
- [x] `docs/agentic/TASK_BOARD.md` actualizado en cabecera (`D1 = APPROVED (2026-12-04)`), `P1-012 -> PEER_REVIEW` y `P1-013 -> PROPUESTA`, sin alterar Fases `0` ni `2..8`.
- [x] Diff acotado exclusivamente a los `6` `allowed_paths` sin tocar OpenAPI/Eventos ni `src/**`.
- [x] `format:check`, `lint`, `typecheck`, `test:unit`, `build`, `security:sca`, `security:secrets`, `sites/**` (`19/19 MATCH`), LF sin BOM, `0` `BANNED_DECK_TERMS` y `0` PII real superados en local tras la última edición.
- [ ] Verificación de `4/4` checks CI en PR (`CI Baseline` `3/3` + `GitGuardian`) ejecutada tras `push` sin fusionar.
- [ ] Revisión independiente y veredicto `PASS` / `ACEPTADA` emitido por `release-guardian` antes de fusionar.
