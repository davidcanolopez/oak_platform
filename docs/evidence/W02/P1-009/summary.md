# Resumen de ejecución — P1-009

## 1. Alcance e identidad de la tarea

- **Task ID:** `P1-009` (_Definir contratos de casos de uso, API REST/Server Actions y eventos/webhooks versionados V1_).
- **Rama aislada:** `feat/p1-009-api-contracts` (desde `master @ 5dd0d3a7bbdc98a4f35be99b4738985eeb541c27`).
- **Owner:** `arquitecto-seguridad`.
- **Estado entregado:** `PEER_REVIEW` (revisión independiente asignada a `auditor-no-funcional` y aprobación final de gate reservada a `release-guardian`).
- **Integridad de scope:** cambios estrictamente acotados a los `7` `allowed_paths` declarados en `docs/agentic/packets/P1-009.md`; `0` cambios en código `src/`, migraciones SQL o archivos de referencia bajo `sites/**`.

## 2. Entregables producidos

| Archivo                                          | Propósito                                                                                                                                          | Detalles verificables                                                                                                                                                          |
| ------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `docs/architecture/API_AND_EVENT_CONTRACTS.md`   | Contrato normativo completo V1 (HTTP, Server Actions, Webhooks, RBAC, errores `es-ES`, trazabilidad y rollback)                                    | Cubre los `10` módulos del DAG, SLO `p95 <= 500 ms`, cabeceras `Idempotency-Key` / `X-Correlation-Id` / reautenticación y matrices completas                                   |
| `docs/architecture/contracts/oak-api.v1.json`    | Especificación máquina OpenAPI `3.1.0` (`x-oak-contract-version: "1.0.0"`)                                                                         | `51` paths, `96` schemas en `#/components/schemas/*`, seguridad `BearerAuth` + `SessionCookie` + `MfaStepUp`, ejemplos sintéticos con `oak-seed.v1.json` y correos `*.invalid` |
| `docs/architecture/contracts/oak-events.v1.json` | Catálogo máquina JSON Schema `2020-12` (`v1.0.0`) de webhooks entrantes Stripe, outbox `Resend`, auditoría `INSERT`-only, compensaciones y alertas | `13` entradas en `x-oak-event-catalog`, 4 webhooks Stripe literales, `OBS-01..OBS-03`, `AL-01..AL-06` y guardas `not.anyOf` anti-PII en `AuditLogEntry`                        |
| `docs/agentic/packets/P1-009.md`                 | Packet actualizado a `PEER_REVIEW`                                                                                                                 | §§12–13 completos sin pre-claims de commit/CI; §§14–16 abiertos para revisores independientes                                                                                  |
| `docs/evidence/W02/P1-009/summary.md`            | Este resumen ejecutivo y técnico de evidencia                                                                                                      | Alineado con los artefactos finales                                                                                                                                            |
| `docs/evidence/W02/P1-009/commands.txt`          | Registro literal de comandos reproducibles y verificaciones                                                                                        | Incluye script Node + TSX read-only, Prettier, lint, typecheck, cobertura, build, SCA y secret scan                                                                            |
| `docs/evidence/W02/P1-009/approvals.md`          | Registro de gobernanza, separación de deberes y decisiones `D1`                                                                                    | Registra `PEER_REVIEW` independiente y bloqueo `D1-05..D1-12`                                                                                                                  |

## 3. Decisiones contractuales y controles de seguridad aplicados

1. **Alineación estricta con `P1-008-OBS-01..OBS-03`:**
   - `Payment.status` (`PaymentStatus`) se mantiene cerrado en `CREATED | REQUIRES_ACTION | SUCCEEDED | FAILED | REFUNDED`.
   - El estado transitorio **`REFUND_PENDING`** durante la **Rama B (`LATE_SETTLEMENT_CONFLICT`)** se modela exclusivamente en el comando/outbox/job `LateSettlementRefundCompensationCommand` (`compensationState: "REFUND_PENDING"`), emitiendo `AL-04` (`CRITICAL`), preservando `reconciled_from_payment_id` cuando procede una segunda sesión de checkout y deduplicando webhooks entrantes por `provider_event_id`.
   - El borrado/anonimización RGPD (`OBS-03`) limpia explícitamente `clubOrTeam: null` (`club_or_team = NULL`) junto con `deleted-<reg_id>@anon.oak.invalid` y la conservación mínima fiscal/contable de `Payment`.
2. **Aislamiento de PII, secretos y `EventPrivateOps` (`AC-J06-04`):**
   - Ningún DTO público ni de vista previa (`PublicEventSummary`, `PublicEventDetail`, `OrganizerEventPreview`, `PublicCatalogSearchResponse`, `FavouriteListResponse`) expone campos de `EventPrivateOps` (`internalNotes`, `privateOpsContactEmail`, `privateOpsPhone`, `commercialNotes`).
   - El sobre de error estándar `OakErrorEnvelope` (`{ code, httpStatus, messageKey, userMessageEs, fieldErrors?, missingChecklistItems?, correlationId }`) prohíbe trazas de pila, PII y detalles internos, devolviendo errores accesibles en `es-ES`.
   - `AuditLogEntry` bloquea atributos PII directos (`athleteEmail`, `participantEmail`, `participantName`, `emergencyContact`, `phone`, `birthDate`, `dni`) mediante `not.anyOf`.
3. **Integridad de rutas, entrada y aislamiento organizativo:**
   - `/pro/invitacion` está restringido exclusivamente a **`POST`** (sin operación `GET`, mitigando pérdida de tokens en referrers/cachés/historiales; `TM-05`/`NT-05`).
   - `SafeInternalReturnTo` acepta explícitamente `'/'` exacto o ruta interna relativa válida sin esquema ni `//`, rechazando `//`, `https://`, `http://` y `javascript:` (`P1-004` §3.5 / `NT-02`).
   - Los parámetros de búsqueda de `/explorar` respetan exactamente `P1-004` §3.4 (`q`, `disciplina`, `municipio`, `fechaDesde`, `fechaHasta`, `distancia`, `distMinKm`, `distMaxKm`, `nivel`, `orden`, `pagina` + `pageSize` máx. `24`), con catálogo cerrado de `55` municipios de Madrid (`MadridMunicipality`).
   - `SafeCsvCell` neutraliza prefijos `=`, `+`, `-`, `@`, tabulador y CR en exportación participante (`TM-06`/`NT-06`).
4. **Dinero, tiempo, concurrencia y puertas bloqueantes:**
   - Todos los importes se representan como enteros positivos en céntimos de euro (`EUR`), prohibiendo coma flotante.
   - Las marcas temporales se serializan en `UTC` (`date-time`) acompañadas de `eventTimezone: "Europe/Madrid"`.
   - Todas las mutaciones sensibles exigen `Idempotency-Key` (`TX1`, `confirm-free`, `checkout`, `cancel`, `invite`, `communications/send`) con bloqueo transaccional e invariantes `INV-01..INV-12`.
   - La recogida o envío de campos de documento oficial/salud (`documentType`, `documentNumber`, campos clínicos/biométricos) en `AthleteProfile`, `RegistrationParticipant` y exportación CSV lleva el marcador explícito **`blocked_by_D1_09`** y devuelve **`422 POLICY_LOCKED_BY_D1_09`** mientras `D1-09` siga en `PENDING USER VALIDATION` (mientras las políticas finas de cancelación/reembolso se mantienen vinculadas a `D1-08` en `PENDING USER VALIDATION`).
   - **Cero** capacidades `Out-of-Scope D0` (ranking global social, feed social, marketplace de equipamiento, clubes privados, coaching/planes de entrenamiento o integraciones no V1) aparecen en OpenAPI, eventos ni markdown normativo.

## 4. Trazabilidad y verificación

- **Módulos DAG cubiertos:** `10 / 10` (`audit-observability`, `identity`, `communications`, `athlete`, `organization`, `catalog`, `registration`, `payments`, `journey`, `organizer-ops`).
- **Criterios funcionales (`FUNCTIONAL_ACCEPTANCE_CRITERIA.md`):** `44 / 44` (`AC-J01-01..AC-J08-04`).
- **Pruebas negativas de seguridad (`THREAT_MODEL.md` / `P1-007`):** `17 / 17` (`NT-01..NT-17`).
- **Casos límite (`PERSONAS_AND_DATA_CATALOG.md` / `P1-002`):** `28 / 28` (`CL-01..CL-28`).
- **Invariantes y observaciones (`P1-008`):** `12 / 12` (`INV-01..INV-12`) + `OBS-01..OBS-03`.
- **Integridad de referencias visuales `sites/**`:** `19 / 19 MATCH` frente a `docs/evidence/W01/P0-001/sha256-sites.txt`.
- **Higiene de datos y formato:** `assertNoBannedMockData()` `PASS` (`0` términos prohibidos del deck), `0` correos fuera de `*.invalid`, `0` CRLF ni BOM en los `7` archivos, y `Prettier` + checks baseline ejecutados tras la última edición (detalle exacto en `docs/evidence/W02/P1-009/commands.txt`).

## 5. Rollback y riesgos residuales

- **Rollback:** tarea 100% documental/contractual sin cambios en `src/`, migraciones ni dependencias; la reversión es inmediata e inocua mediante `git revert <commit_sha>`.
- **Riesgos declarados:**
  1. `D1-05..D1-12` (en especial `D1-07..D1-10` y `D1-09`) siguen en `PENDING USER VALIDATION` y requieren ratificación explícita del usuario antes de habilitar reembolsos automáticos en W03+.
  2. La verificación criptográfica en ejecución de firmas Stripe, políticas RLS, bloqueo `FOR UPDATE` y pruebas Playwright a11y/negativas corresponden a la fase de implementación W03+ (`G3`/`G5`).
  3. `gitleaks` binario no está preinstalado en el host Windows local, por lo que `security:secrets` ejecuta `scripts/security/secret-scan.mjs` localmente y el escaneo completo `Gitleaks` + `GitGuardian` se verifica en CI sobre la PR.
