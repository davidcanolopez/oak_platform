# Registro de aprobaciones y gobernanza — P1-MNT-02

## 1. Separación de responsabilidades

| Rol                                                 | Agente                 | Estado                                            | Alcance y regla aplicada                                                                                                                                                                                                                                                                                                           |
| --------------------------------------------------- | ---------------------- | ------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Execution Owner**                                 | `arquitecto-seguridad` | Completado (`PEER_REVIEW` Ronda 2 — `2026-12-10`) | Implementación contractual de `SEC-CTRL-01..03` y `SEC-CTRL-06..10`, remediación `P1-MNT-02-REV-01..03`, actualización de `security-controls-audit.v1.json` y `THREAT_MODEL_V1_REVIEW.md` §6.1, paquete `P1-MNT-02.md` y evidencia. **Prohibida la autoaprobación** conforme a `AGENTS.md` y `.agents/rules/oak-quality-gates.md`. |
| **Peer Reviewer independiente**                     | `auditor-no-funcional` | `PENDIENTE` (Ronda 2 tras `FAIL` Ronda 1)         | Revisión técnica independiente (`!= arquitecto-seguridad`) de los `8` controles contractuales + cierre `P1-MNT-02-REV-01..03`, paridad OpenAPI/Eventos/Markdown/Retención, preservación de `SEC-CTRL-04/05/11/12/13` y reproducibilidad de `commands.txt`.                                                                         |
| **Release Guardian (Gate Acceptance & Contin. G0)** | `release-guardian`     | `PENDIENTE`                                       | Veredicto independiente `ACEPTADA` tras `PEER_REVIEW` + checks CI y **revalidación explícita de continuidad `G0`** provocada por la edición de `docs/security/DATA_CLASSIFICATION_RETENTION.md` §6.2 (`P0-006`/`G0`).                                                                                                              |

## 2. Solicitud explícita de revalidación de continuidad `G0`

- **Disparador (`AGENTS.md` / `QUALITY_GATES.md` §8):** En cumplimiento de `SEC-CTRL-06` (`P1-008-OBS-03`), `P1-MNT-02` actualiza `docs/security/DATA_CLASSIFICATION_RETENTION.md` §6.2 (artefacto fundacional `P0-006` certificado en `G0`) para fijar explícitamente `club_or_team = NULL`, `email = deleted-<reg_id>@anon.oak.invalid` y `full_name = Participante Anonimizado` en `BR-01`.
- **Acción solicitada al `release-guardian`:** Revalidar que el resto de invariantes `G0` (`14/14` requisitos, `9/9` checks base, `sites/** 19/19 MATCH`, `0` PII real, `0` secretos, `0` términos prohibidos y coherencia entre `P0-006` y Fase 1) permanecen intactos y emitir continuidad `G0 = PASS` junto con la aceptación de `P1-MNT-02`.

## 3. Verificación previa a transición `PEER_REVIEW -> QA -> ACEPTADA`

- [x] Diff acotado exclusivamente a los `10` `allowed_paths` de `docs/agentic/packets/P1-MNT-02.md` (`DECISION_LOG.md`, `TASK_BOARD.md`, `GATE_STATUS.md`, `src/**`, `sites/**` y `P1-012` intactos).
- [x] `SEC-CTRL-01..03` y `SEC-CTRL-06..10` implementados en contrato (`CONTRACT_IMPLEMENTED_PEER_REVIEW`); `SEC-CTRL-04`, `05`, `11`, `12` y `13` mantenidos en `OPEN_ACTION_REQUIRED` hacia `P2-002`/`P2-010`/`P4-006`.
- [x] Solicitud explícita de revalidación de continuidad `G0` registrada en paquete y evidencia.
- [ ] Revisión independiente aprobada por `auditor-no-funcional`.
- [ ] PR CI (`CI Baseline` `3/3` + `GitGuardian`) verificado en verde sobre la PR hacia `master` sin fusionar.
- [ ] `Release Guardian` emite continuidad `G0 = PASS` y veredicto `ACEPTADA` para `P1-MNT-02`.
