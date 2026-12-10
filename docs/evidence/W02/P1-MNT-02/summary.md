# Resumen de ejecución — P1-MNT-02

## 1. Alcance e identidad de la tarea

- **Task ID:** `P1-MNT-02` (_Cierre contractual de acciones obligatorias `SEC-CTRL-01..03` y `SEC-CTRL-06..10` previas a `P1-013`_).
- **Rama aislada:** `feat/p1-mnt-02-sec-ctrl-contracts` (desde `master @ 81a0a6f9450224cfefce1af85656bab0ba04600f`).
- **Owner:** `arquitecto-seguridad`.
- **Estado entregado:** `PEER_REVIEW` (revisión independiente asignada a `auditor-no-funcional` != `arquitecto-seguridad` y aceptación + revalidación de continuidad `G0` reservadas a `release-guardian`).
- **Integridad de scope:** cambios estrictamente acotados a los `10` `allowed_paths` declarados en `docs/agentic/packets/P1-MNT-02.md`; `DECISION_LOG.md`, `TASK_BOARD.md`, `GATE_STATUS.md`, `src/**`, `sites/**` y los artefactos de `P1-012` permanecen intactos.

## 2. Remediaciones contractuales implementadas (`8/8` `SEC-CTRL-*` asignados)

| Control           | Origen          | Sev.     | Cambio exacto aplicado                                                                                                                                                                                                                                                                                 | Artefacto(s)                                            |
| ----------------- | --------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------- |
| **`SEC-CTRL-01`** | `P1-009-REV-01` | `HIGH`   | Añadidas respuestas `$ref BadRequest` (`400`), `$ref UnprocessableEntity` (`422`) y `$ref TooManyRequests` (`429`) en `cancelMyRegistration` (`POST /api/v1/registrations/{registrationId}/cancel`).                                                                                                   | `oak-api.v1.json`, `API_AND_EVENT_CONTRACTS.md` §7      |
| **`SEC-CTRL-02`** | `P1-009-REV-01` | `MEDIUM` | Completado `$ref #/components/responses/TooManyRequests` (`429` con cabecera `Retry-After`) en las `36` operaciones omitidas (`56/56` cubiertas).                                                                                                                                                      | `oak-api.v1.json`                                       |
| **`SEC-CTRL-03`** | `P1-009-REV-01` | `MEDIUM` | Sincronizadas en paridad `1:1` las `23` etiquetas granulares `x-oak-slo.rateLimitPolicy` sobre las `56` operaciones.                                                                                                                                                                                   | `API_AND_EVENT_CONTRACTS.md` §3.3                       |
| **`SEC-CTRL-06`** | `P1-008-OBS-03` | `MEDIUM` | Alineación explícita `BR-01` (`club_or_team = NULL`, `email = deleted-<reg_id>@anon.oak.invalid`, `full_name = Participante Anonimizado`, conservación `Registration`/`Payment`/`ConsentRecord`/`AuditLog`). **Solicitud explícita de revalidación de continuidad `G0` a `release-guardian`**.         | `DATA_CLASSIFICATION_RETENTION.md` §6.2                 |
| **`SEC-CTRL-07`** | `P1-009-P3-01`  | `MEDIUM` | Ampliado `AuditLogEntry.properties.metadataSafe.not.anyOf` a `23` llaves (`+5` alias PII: `dni`, `athleteEmail`, `participantEmail`, `participantName`, `emergency_contact`) + requisito documentado de scrubber recursivo profundo en `P2-009`.                                                       | `oak-events.v1.json`, `API_AND_EVENT_CONTRACTS.md` §8.2 |
| **`SEC-CTRL-08`** | `P1-009-P3-02`  | `LOW`    | Alineado `actorRole` de `EVT-COM-02` (`ORGANIZER_BRIEFING`) a `["ORG_OWNER", "ORG_MANAGER"]` en paridad con `UC-COM-02/03`.                                                                                                                                                                            | `oak-events.v1.json`                                    |
| **`SEC-CTRL-09`** | `P1-009-P3-03`  | `MEDIUM` | Reconciliada matriz `ADMIN` en §6 frente a `x-oak-rbac` (`403` estricto en endpoints personales de atleta/favoritos/inscripciones/trayectoria/`/pro`; `"ADMIN"` explícito en `48/56` `deniedRoles`, permitido solo en `8/56` ops).                                                                     | `API_AND_EVENT_CONTRACTS.md` §6–§7, `oak-api.v1.json`   |
| **`SEC-CTRL-10`** | `P1-009-P3-04`  | `MEDIUM` | Endurecido `SafeInternalReturnTo` en JSON Schema ECMA-262 válido y §5.3: pre-normalización `lowercase` sobre copias inspeccionadas, `decodeURIComponent` único estricto, rechazo de `%2F%2F`, `%252f%252f`, `HTTPS:`, `JAVASCRIPT:`, `/\`, CRLF y `?EMAIL=`, preservando `'/'` exacto y `nivel=MEDIO`. | `oak-api.v1.json`, `API_AND_EVENT_CONTRACTS.md` §5.3    |

## 3. Estado consolidado de `SEC-CTRL-01..13` y solicitud de continuidad `G0`

- **Implementados en contrato para `PEER_REVIEW` (`8`):** `SEC-CTRL-01`, `SEC-CTRL-02`, `SEC-CTRL-03`, `SEC-CTRL-06`, `SEC-CTRL-07`, `SEC-CTRL-08`, `SEC-CTRL-09`, `SEC-CTRL-10` (registrados como `CONTRACT_IMPLEMENTED_PEER_REVIEW` en `docs/security/security-controls-audit.v1.json` y trazados en `docs/security/THREAT_MODEL_V1_REVIEW.md` §6.1).
- **Abiertos hacia implementación SQL/runtime (`5`):** `SEC-CTRL-04` (`P2-002`), `SEC-CTRL-05` (`P4-006`), `SEC-CTRL-11` (`P2-002`), `SEC-CTRL-12` (`P2-010`), `SEC-CTRL-13` (`P4-006`) permanecen en `OPEN_ACTION_REQUIRED` con su owner y gate original intactos.
- **Revalidación de continuidad `G0`:** Al haberse actualizado `docs/security/DATA_CLASSIFICATION_RETENTION.md` §6.2 (`P0-006` / `G0`) por `SEC-CTRL-06`, se solicita explícitamente a `release-guardian` revalidar la continuidad de `G0` conforme a `AGENTS.md` y `QUALITY_GATES.md` §8.

## 4. Rollback y riesgos residuales

- **Rollback:** Cerrar el PR sin fusionar y eliminar la rama `feat/p1-mnt-02-sec-ctrl-contracts` (o `git revert` si llegase a integrarse), dejando intactos `master`, `src/**`, `sites/**` y tablero/gates.
- **Riesgos residuales:** Las verificaciones runtime/DDL derivadas (`P2-002`, `P2-004`, `P2-005`, `P2-009`, `P2-010`, `P4-002`, `P5-011`, `P7-007`) y los `5` controles SQL/runtime (`SEC-CTRL-04/05/11/12/13`) quedan pendientes de sus fases objetivo; `gitleaks` completo corre en CI Linux PR.
