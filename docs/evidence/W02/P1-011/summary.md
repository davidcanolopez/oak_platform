# Resumen de ejecución — P1-011

## 1. Alcance e identidad de la tarea

- **Task ID:** `P1-011` (_Revisar privacidad, abuso y autorización del diseño y consolidar Threat Model V1_).
- **Rama aislada:** `feat/p1-011-security-privacy-review` (desde `master @ 195596b76c9ce1d7bfa2dc91b83865f1d3093607`).
- **Owner:** `arquitecto-seguridad`.
- **Estado entregado:** `PEER_REVIEW` (revisión independiente asignada a `auditor-no-funcional` != `arquitecto-seguridad` y aceptación reservada a `release-guardian`).
- **Integridad de scope:** cambios estrictamente acotados a los `6` `allowed_paths` declarados en `docs/agentic/packets/P1-011.md`; `THREAT_MODEL.md` (`P0-006`, `G0` intacto), `oak-api.v1.json`, `oak-events.v1.json`, `docs/qa/**`, `src/**`, `data/**` y `sites/**` permanecen intactos.

## 2. Entregables producidos

| Archivo                                         | Propósito                                                                                                      | Detalles verificables                                                                                                                                                                                                                                 |
| ----------------------------------------------- | -------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `docs/security/THREAT_MODEL_V1_REVIEW.md`       | Consolidado `v1.1` del Threat Model sobre el diseño completo de Fase 1 (`P1-001..P1-009`) sin alterar `P0-006` | Audita `A1..A6`, `DS-01..DS-08`, `TB-01..TB-06`, `DF-01..DF-15`, `51` paths / `56` ops / `96` esquemas OpenAPI, `13` entradas de catálogo de eventos, `23` políticas `rateLimitPolicy`, `TM-01..TM-17` + `TM-18..TM-24` y `SEC-CTRL-01..SEC-CTRL-13`. |
| `docs/security/security-controls-audit.v1.json` | Mapa estructural verificable `version: "1.0.0"` de amenazas, controles, operaciones, eventos y backlog         | Mapea `24/24` amenazas (`17` baseline + `7` incrementales), `44/44` `AC-*`, `17/17` `NT-*`, `12/12` `INV-*`, `6/6` `AL-01..AL-06`, `56/56` `operationId`, `13/13` eventos, `23/23` `rateLimitPolicy` y `13/13` `SEC-CTRL-*`.                          |
| `docs/agentic/packets/P1-011.md`                | Packet actualizado a `PEER_REVIEW`                                                                             | §§12–13 completos sin pre-claims de commit/CI; §§14–16 abiertos para revisores independientes.                                                                                                                                                        |
| `docs/evidence/W02/P1-011/summary.md`           | Este resumen ejecutivo y técnico de evidencia                                                                  | Alineado con los artefactos finales.                                                                                                                                                                                                                  |
| `docs/evidence/W02/P1-011/commands.txt`         | Registro literal de comandos reproducibles y verificaciones                                                    | Incluye script Node + TSX read-only completo, Prettier (`--ignore-path .gitignore` + `format:check`), lint, typecheck, tests/cobertura, build, SCA, secret scan y `sites/**`.                                                                         |
| `docs/evidence/W02/P1-011/approvals.md`         | Registro de gobernanza, separación de deberes y decisiones `D0`/`D1`                                           | Registra `PEER_REVIEW` independiente, `D0 = APPROVED`, `D1-07..D1-10` en `PENDING USER VALIDATION` y bloqueo `blocked_by_D1_09`.                                                                                                                      |

## 3. Hallazgos consolidados y backlog de endurecimiento (`SEC-CTRL-01..SEC-CTRL-13`)

1. **Superficie OpenAPI `P1-009-REV-01` (`SEC-CTRL-01..SEC-CTRL-03` -> `P1-013` / `P2-010`):**
   - `SEC-CTRL-01`: añadir `$ref BadRequest` (`400`), `$ref UnprocessableEntity` (`422`) y `$ref TooManyRequests` (`429`) en `cancelMyRegistration` (`POST /api/v1/registrations/{registrationId}/cancel`).
   - `SEC-CTRL-02`: completar `$ref #/components/responses/TooManyRequests` (`429`) en las `36/56` operaciones con `rateLimitPolicy` que actualmente lo omiten.
   - `SEC-CTRL-03`: sincronizar las `23` etiquetas granulares `x-oak-slo.rateLimitPolicy` (incluyendo `pro-read-60rpm` con `9` ops y `pro-write-20rpm` con `11` ops) en `API_AND_EVENT_CONTRACTS.md §3.3`.
2. **Observaciones de dominio/pagos `P1-008-OBS-01..03` (`SEC-CTRL-04..SEC-CTRL-06`):**
   - `SEC-CTRL-04` (`P2-002`): índice único parcial `provider_payment_intent_id` con `AND status <> 'FAILED'` para permitir reconciliación tardía `Rama A` sin colisionar con el intento expirado.
   - `SEC-CTRL-05` (`P4-006`): en `Rama B` (`LATE_SETTLEMENT_CONFLICT` + alerta `AL-04`), al llegar `charge.refunded`, reconciliar mediante `reconcilesCompensationId`/`payment_intent`, cerrar compensación en `REFUNDED` y `PaymentWebhookEvent` en `PROCESSED` manteniendo inmutable `Payment(FAILED)`.
   - `SEC-CTRL-06` (`P1-013`/`P2-002`/`P7-007`): alinear `BR-01` (`club_or_team = NULL` + `deleted-<reg_id>@anon.oak.invalid` + conservación de `Registration`/`Payment`/`ConsentRecord`/`AuditLog`) con `DATA_CLASSIFICATION_RETENTION.md §6.2`.
3. **Observaciones `P3` de `P1-009` (`SEC-CTRL-07..SEC-CTRL-10` -> `P1-013`):**
   - `SEC-CTRL-07`: ampliar `AuditLogEntry.properties.metadataSafe.not.anyOf` con `dni`, `athleteEmail`, `participantEmail`, `participantName` y `emergency_contact` + scrubber recursivo en `audit-observability` (`P2-009`).
   - `SEC-CTRL-08`: añadir `ORG_MANAGER` junto a `ORG_OWNER` en `EVT-COM-02` (`ORGANIZER_BRIEFING`) dentro de `oak-events.v1.json`.
   - `SEC-CTRL-09`: reconciliar matriz `ADMIN` de `API_AND_EVENT_CONTRACTS.md §6` con `x-oak-rbac.allowedRoles` en `oak-api.v1.json` (segregación estricta `403`).
   - `SEC-CTRL-10`: endurecer `SafeInternalReturnTo` (pre-normalización lowercase y `decodeURIComponent` único estricto frente a `%2F%2F`, `%252f`, `HTTPS:`, `JaVaScRiPt:`, `\`, CRLF, bucles y `?EMAIL=`) preservando `'/'` exacto.
4. **Blindaje de implementación en Fases 2–4 (`SEC-CTRL-11..SEC-CTRL-13`):**
   - `SEC-CTRL-11` (`P2-002`): `ENABLE` + `FORCE ROW LEVEL SECURITY` en `17` tablas, rol `oak_app_runtime` sin `BYPASSRLS`, FK compuesta en `EventPrivateOps`, `REVOKE UPDATE/DELETE` en `AuditLog`/`ConsentRecord`, `CHECK` SQL para `document_type`/`document_number` (`blocked_by_D1_09`) y `reserved_count <= capacity_limit`.
   - `SEC-CTRL-12` (`P2-010`): reglas ESLint bloqueando `supabase.from`/`pg` en UI, confinamiento `admin-client.ts`, `env.ts` fail-closed (`sk_live_` sin `D3` y `OAK_ALLOW_DEMO_SEED` en prod), CSRF `Origin`/`Host` y `Cache-Control: no-store`.
   - `SEC-CTRL-13` (`P4-006`): firma HMAC Stripe sobre `rawBody`, allowlist por magic bytes sin SVG y limpieza EXIF en `EventMedia`, `SafeCsvCell` (`'`) en exportación CSV, re-autenticación RGPD `auth_time <= 15 min` y MFA `aal2` + `reason` en `/soporte`.

## 4. Trazabilidad y verificación

- **Amenazas cubiertas:** `17/17` baseline (`TM-01..TM-17`, `0` regresiones) + `7` incrementales (`TM-18..TM-24`) = **`24/24`**.
- **Superficie OpenAPI / Eventos:** **`56/56`** `operationId` (`51` paths, `96` schemas, `23` políticas `rateLimitPolicy`) y **`13/13`** entradas de `oak-events.v1.json` referenciadas con **`0` IDs rotos**.
- **Criterios, pruebas, invariantes y alertas:** **`44/44`** `AC-J01..AC-J08`, **`17/17`** `NT-01..NT-17`, **`12/12`** `INV-01..INV-12` y **`6/6`** `AL-01..AL-06`.
- **Frontera `D0`/`D1` y datos sintéticos:** **`0`** capacidades `Out-of-Scope D0`, `blocked_by_D1_09` (`422 POLICY_LOCKED_BY_D1_09`) activo, `D1-07..D1-10` en `PENDING USER VALIDATION`, `assertNoBannedMockData()` `PASS`, `0` correos fuera de `.invalid`, `0` secretos, `0` CRLF/BOM y `sites/** 19/19 MATCH`.

## 5. Rollback y riesgos residuales

- **Rollback:** reversible de inmediato cerrando la PR sin fusionar y eliminando `feat/p1-011-security-privacy-review` (o mediante `git revert` si estuviera integrada), sin afectar `THREAT_MODEL.md` (`G0`), contratos OpenAPI/Eventos, `docs/qa/**` ni código productivo.
- **Riesgos residuales:** ejecución pendiente de `SEC-CTRL-01..10` en `P1-013` y de controles runtime SQL/App/Stripe/Media/MFA en `P2-002..P7-008`; `D1-05..D1-12` pendientes de decisión del usuario en `P1-012`; `gitleaks` completo en CI Linux; reaplicación `BR-01` en restauración de snapshots cifrados (`7–30 d`); recomendación MFA en organizadores antes de `D3`.
