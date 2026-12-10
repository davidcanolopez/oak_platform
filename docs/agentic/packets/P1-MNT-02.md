# Paquete de trabajo P1-MNT-02

## 1. Cabecera exacta

    packet_version: "1.0"
    task_id: "P1-MNT-02"
    title: "Cerrar remediación contractual SEC-CTRL-01..03 y SEC-CTRL-06..10 previa a P1-013"
    type: "security"
    priority: "P0"
    status: "PEER_REVIEW"
    requested_by: "orquestador-oak"
    owner_agent: "arquitecto-seguridad"
    reviewer_agent: "auditor-no-funcional"
    guardian_agent: "release-guardian"
    created_at_utc: "2026-12-04T11:47:42Z"
    due_at_utc: "NO_APLICA"
    repository: "c:/Users/David/Documents/TFM_Antigravity"
    branch: "feat/p1-mnt-02-sec-ctrl-contracts"
    base_branch: "master"
    base_sha: "81a0a6f9450224cfefce1af85656bab0ba04600f"
    candidate_sha: "VER_GIT_REV_PARSE_HEAD (informado en handoff; un commit no puede autoreferenciar su propio SHA)"

## 2. Objetivo y valor

    objective: |
      Cerrar en los contratos OpenAPI, eventos/auditoría, retención RGPD y trazabilidad de amenazas (`oak-api.v1.json`, `oak-events.v1.json`, `API_AND_EVENT_CONTRACTS.md`, `DATA_CLASSIFICATION_RETENTION.md`, `security-controls-audit.v1.json` y `THREAT_MODEL_V1_REVIEW.md`) las `8` acciones contractuales obligatorias **`SEC-CTRL-01`, `SEC-CTRL-02`, `SEC-CTRL-03`, `SEC-CTRL-06`, `SEC-CTRL-07`, `SEC-CTRL-08`, `SEC-CTRL-09` y `SEC-CTRL-10`** asignadas para cerrar antes/en `P1-013`, dejando intactos `SEC-CTRL-04`, `05`, `11`, `12` y `13` en sus fases destino (`P2-002`, `P2-010`, `P4-006`) y solicitando explícitamente revalidación de continuidad `G0` al `release-guardian` por la actualización de `DATA_CLASSIFICATION_RETENTION.md` (`P0-006`/`G0`).

    user_value: |
      Elimina ambigüedades contractuales de rate limiting (`56/56` `429` y `23` etiquetas `rateLimitPolicy`), validación de cancelación (`400`/`422`/`429`), anonimización `BR-01` (`club_or_team = NULL` + `deleted-<reg_id>@anon.oak.invalid`), alias PII en `AuditLog.metadataSafe`, roles de briefing `EVT-COM-02`, segregación estricta de `ADMIN` (`403`) y prevención de Open Redirect en `SafeInternalReturnTo`, permitiendo congelar `P1-013` tras `D1` (`P1-012`) sin deuda contractual de seguridad.

    user_story: |
      Como arquitecto de seguridad, auditor independiente y Release Guardian, queremos cerrar todas las brechas contractuales `SEC-CTRL-01..03` y `SEC-CTRL-06..10` detectadas en `P1-008`, `P1-009` y `P1-011` antes de la congelación `P1-013`, para que las Fases 2–7 implementen un contrato unívoco, verificable por parser y libre de regresiones `G0`.

    success_signal: |
      Contratos y trazabilidad actualizados y verificados programáticamente (`56/56` operaciones con `429` `$ref TooManyRequests`, `cancelMyRegistration` con `400`/`422`/`429`, `23/23` `rateLimitPolicy` sincronizadas en `§3.3`, `BR-01` alineado en `§6.2`, `AuditLog.metadataSafe.not.anyOf` ampliado a `23` llaves + scrubber `P2-009`, `EVT-COM-02` `ORG_OWNER`/`ORG_MANAGER`, `ADMIN` `403` estricto en `§6` y `48/56` `deniedRoles`, `SafeInternalReturnTo` JSON Schema ECMA-262 compilable y robusto), `9/9` checks del repositorio + `sites/** 19/19 MATCH` + PR CI en verde, revisión independiente de `auditor-no-funcional` (`!= arquitecto-seguridad`) y revalidación de continuidad `G0` + aceptación de `release-guardian`.

## 3. Contexto y fuentes de verdad

    context:
      product_reference:
        - "docs/product/V1_SCOPE_AND_EXCLUSIONS.md (D0 = APPROVED)"
        - "docs/product/FUNCTIONAL_ACCEPTANCE_CRITERIA.md (44/44 AC + 17/17 NT)"
      architecture_reference:
        - "docs/architecture/DOMAIN_MODEL_AND_INVARIANTS.md (P1-008: BR-01, INV-01..INV-12)"
        - "docs/architecture/API_AND_EVENT_CONTRACTS.md (§3.3, §5.3, §6, §7, §8.2)"
        - "docs/architecture/contracts/oak-api.v1.json y oak-events.v1.json (P1-009)"
      security_reference:
        - "docs/security/THREAT_MODEL_V1_REVIEW.md (§2, §4, §6)"
        - "docs/security/security-controls-audit.v1.json (`SEC-CTRL-01..13`)"
        - "docs/security/DATA_CLASSIFICATION_RETENTION.md (§6.2, artefacto P0-006/G0)"
      brand_ux_reference:
        - "docs/brand/BRAND_UX_CONTRACT.md (mensajes es-ES sin PII)"
      api_data_reference:
        - "data/fixtures/schema.ts (`assertNoBannedMockData`)"
      related_decisions:
        - "D0 = APPROVED (2026-11-20); D1-05..D1-12 en PENDING USER VALIDATION (P1-012)"
        - "G0 = PASS (P0-010 ACEPTADA; se solicita revalidación de continuidad G0 por edición en DATA_CLASSIFICATION_RETENTION.md)"
        - "P1-008, P1-009, P1-010, P1-011 y P1-MNT-01 en ACEPTADA sobre master @ 81a0a6f9450224cfefce1af85656bab0ba04600f"

## 4. Alcance

    scope:
      in:
        - "`SEC-CTRL-01` (`P1-009-REV-01` HIGH): añadir `$ref BadRequest` (`400`), `$ref UnprocessableEntity` (`422`) y `$ref TooManyRequests` (`429`) en `cancelMyRegistration` (`POST /api/v1/registrations/{registrationId}/cancel`) dentro de `oak-api.v1.json`."
        - "`SEC-CTRL-02` (`P1-009-REV-01` MEDIUM): completar `$ref #/components/responses/TooManyRequests` (`429` con cabecera `Retry-After`) en las `36` operaciones con `rateLimitPolicy` que lo omitían (`56/56` cubiertas en `oak-api.v1.json`)."
        - "`SEC-CTRL-03` (`P1-009-REV-01` MEDIUM): sincronizar en `API_AND_EVENT_CONTRACTS.md` §3.3 las `23` etiquetas granulares `x-oak-slo.rateLimitPolicy` en paridad 1:1 con `oak-api.v1.json`."
        - "`SEC-CTRL-06` (`P1-008-OBS-03` MEDIUM): alinear `DATA_CLASSIFICATION_RETENTION.md` §6.2 con `DOMAIN_MODEL_AND_INVARIANTS.md` y `API_AND_EVENT_CONTRACTS.md` (`club_or_team = NULL`, `email = deleted-<reg_id>@anon.oak.invalid`, `full_name = Participante Anonimizado`, preservación contable/auditoría `BR-01`) y solicitar explícitamente revalidación de continuidad `G0` al `release-guardian`."
        - "`SEC-CTRL-07` (`P1-009-P3-01` MEDIUM): ampliar `AuditLogEntry.properties.metadataSafe.not.anyOf` en `oak-events.v1.json` con los `5` alias PII (`dni`, `athleteEmail`, `participantEmail`, `participantName`, `emergency_contact`, total `23` llaves) y documentar en `API_AND_EVENT_CONTRACTS.md` §8.2 el requisito de scrubber recursivo profundo en `P2-009`."
        - "`SEC-CTRL-08` (`P1-009-P3-02` LOW): alinear `actorRole` de `EVT-COM-02` (`ORGANIZER_BRIEFING`) en `oak-events.v1.json` para declarar explícitamente `ORG_OWNER` y `ORG_MANAGER` (paridad `UC-COM-02/03`)."
        - "`SEC-CTRL-09` (`P1-009-P3-03` MEDIUM): reconciliar la matriz `ADMIN` de `API_AND_EVENT_CONTRACTS.md` §6 frente a `x-oak-rbac.allowedRoles` / `deniedRoles` en `oak-api.v1.json`, congelando segregación estricta (`403` para `ADMIN` en endpoints personales de atleta/favoritos y explicitación de `ADMIN` en `48/56` `deniedRoles`)."
        - "`SEC-CTRL-10` (`P1-009-P3-04` MEDIUM): endurecer `SafeInternalReturnTo` en `oak-api.v1.json` (JSON Schema ECMA-262 válido) y `API_AND_EVENT_CONTRACTS.md` §5.3 (pre-normalización `lowercase` sobre copias inspeccionadas, `decodeURIComponent` único estricto, rechazo de `%2F%2F`, `%252f%252f`, `HTTPS:`, `JAVASCRIPT:`, `/\\`, CRLF, `?EMAIL=`, preservando `'/'` exacto y valores query válidos)."
        - "Actualizar `docs/security/security-controls-audit.v1.json` y añadir nota de cierre/trazabilidad en `docs/security/THREAT_MODEL_V1_REVIEW.md` (`SEC-CTRL-01..03` y `06..10` implementados en contrato para `PEER_REVIEW`; `SEC-CTRL-04`, `05`, `11`, `12`, `13` abiertos en `P2-002`/`P2-010`/`P4-006`)."
      out:
        - "Tocar `docs/agentic/DECISION_LOG.md`, `docs/agentic/TASK_BOARD.md`, `docs/agentic/GATE_STATUS.md`, `src/**`, `sites/**`, `tests/**`, `data/**`, `scripts/**` o artefactos de `P1-012`."
        - "Implementar en código runtime `SEC-CTRL-04`, `05`, `11`, `12` o `13` (asignados a `P2-002`, `P2-010` y `P4-006`) o auto-aprobar `D1-05..D1-12`."
      allowed_paths:
        - "docs/architecture/contracts/oak-api.v1.json"
        - "docs/architecture/contracts/oak-events.v1.json"
        - "docs/architecture/API_AND_EVENT_CONTRACTS.md"
        - "docs/security/DATA_CLASSIFICATION_RETENTION.md"
        - "docs/security/security-controls-audit.v1.json"
        - "docs/security/THREAT_MODEL_V1_REVIEW.md"
        - "docs/agentic/packets/P1-MNT-02.md"
        - "docs/evidence/W02/P1-MNT-02/summary.md"
        - "docs/evidence/W02/P1-MNT-02/commands.txt"
        - "docs/evidence/W02/P1-MNT-02/approvals.md"
      forbidden_paths:
        - "docs/agentic/DECISION_LOG.md"
        - "docs/agentic/TASK_BOARD.md"
        - "docs/agentic/GATE_STATUS.md"
        - "docs/agentic/packets/P1-012.md"
        - "src/**"
        - "sites/**"
        - "tests/**"
        - "data/**"
        - "scripts/**"
        - "package.json"
        - "pnpm-lock.yaml"
      allowed_external_actions:
        - "Subir rama `feat/p1-mnt-02-sec-ctrl-contracts` y abrir PR en `origin` hacia `master` (sin fusionar)."
      forbidden_external_actions:
        - "desplegar a staging o producción"
        - "usar o copiar datos personales o secretos reales"
        - "fusionar el PR antes de PEER_REVIEW PASS (`auditor-no-funcional`), revalidación de continuidad G0 y aceptación de `release-guardian`"

## 5. Criterios de aceptación

| ID    | Dado                                                                                                                                             | Cuando                                                                                                                                     | Entonces                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Prioridad |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------- |
| AC-01 | `oak-api.v1.json` y `API_AND_EVENT_CONTRACTS.md` con hallazgos `P1-009-REV-01` (`SEC-CTRL-01..03`)                                               | Se añaden `400`/`422`/`429` en `cancelMyRegistration`, `$ref 429` en las `36` ops faltantes y las `23` etiquetas `rateLimitPolicy` en §3.3 | Parser JSON verifica `56/56` operaciones con `429` `$ref TooManyRequests`, `cancelMyRegistration` con `400`/`422`/`429` y paridad `1:1` de las `23` etiquetas (`56` ops) en §3.3                                                                                                                                                                                                                                                                              | P0        |
| AC-02 | `DATA_CLASSIFICATION_RETENTION.md` §6.2, `oak-events.v1.json` y `API_AND_EVENT_CONTRACTS.md` con brechas `P1-008-OBS-03` y `P1-009-P3-01..04`    | Se aplican `SEC-CTRL-06..10`                                                                                                               | §6.2 fija `BR-01` (`club_or_team = NULL`, `email = deleted-<reg_id>@anon.oak.invalid`, `full_name = Participante Anonimizado`) solicitando revalidación `G0`; `metadataSafe.not.anyOf` tiene `23` llaves (+5 alias PII) + scrubber `P2-009`; `EVT-COM-02` declara `ORG_OWNER` y `ORG_MANAGER`; `§6` y `oak-api.v1.json` congelan `403` estricto para `ADMIN`; `SafeInternalReturnTo` compila en JSON Schema ECMA-262 rechazando evasiones y preservando `'/'` | P0        |
| AC-03 | Los contratos actualizados, `security-controls-audit.v1.json`, `THREAT_MODEL_V1_REVIEW.md` y la evidencia en `feat/p1-mnt-02-sec-ctrl-contracts` | Se ejecutan validaciones programáticas, higiene, `9/9` checks del repositorio, `sites/**` `19/19 MATCH` y PR CI                            | `SEC-CTRL-01..03` y `06..10` constan implementados en contrato (`PEER_REVIEW`), `SEC-CTRL-04/05/11/12/13` siguen abiertos en `P2-002`/`P2-010`/`P4-006`, diff estrictamente acotado a los `10` `allowed_paths`, `0` PII real/`.invalid`, `0` `BANNED_DECK_TERMS`, LF sin BOM, `sites/** 19/19 MATCH` y CI verde en PR hacia `master` sin fusionar                                                                                                             | P0        |

    business_rules:
      - id: "BR-01"
        rule: "Anonimización determinista de RegistrationParticipant (club_or_team = NULL, email = deleted-<reg_id>@anon.oak.invalid, full_name = Participante Anonimizado, birth_date/phone/emergency_contact/document_* = NULL) preservando Registration, Payment, ConsentRecord y AuditLog sin PII."
        source: "DOMAIN_MODEL_AND_INVARIANTS.md §2.4 #13 y DATA_CLASSIFICATION_RETENTION.md §6.2"
      - id: "BR-02"
        rule: "Segregación estricta de rol ADMIN (403 FORBIDDEN en endpoints personales de atleta, favoritos, inscripciones, trayectoria y /pro) y validación fail-closed SafeInternalReturnTo (preservando '/' exacto)."
        source: "API_AND_EVENT_CONTRACTS.md §5.3 y §6; oak-api.v1.json"

    non_functional_requirements:
      security:
        - "Cierre contractual de SEC-CTRL-01..03 y SEC-CTRL-06..10 previo a P1-013; cero regresiones en blocked_by_D1_09 (422 POLICY_LOCKED_BY_D1_09) ni D0 (0 exclusiones)."
      privacy:
        - "0 PII real, 100% correos sintéticos en *.invalid, 23 alias PII bloqueados en AuditLogEntry.metadataSafe y paridad BR-01 en RGPD."
      accessibility:
        - "NO_APLICA directamente (sin cambios UI); se preservan las respuestas 400/422/429 basadas en OakErrorEnvelope accesible es-ES."
      performance:
        - "Paridad 1:1 de las 23 políticas SLO x-oak-slo.rateLimitPolicy (p95Ms + cuotas 429) entre oak-api.v1.json y §3.3."
      reliability:
        - "Contratos JSON parseables, 100% $ref resueltos y regex JSON Schema ECMA-262 compilable con y sin flag Unicode."
      compatibility:
        - "OpenAPI 3.1.0 y JSON Schema 2020-12 retrocompatibles dentro de v1.0.0."

## 6. Dependencias y bloqueos

    dependencies:
      task_ids:
        - "P1-011 (ACEPTADA @ c0daf796113a898d412536a78092d494bea5c341)"
        - "P1-MNT-01 (ACEPTADA @ 0ca50faae51fb5af38ccacd6a3b944b9468575e2)"
      required_gates:
        - "G0 PASS vigente (con solicitud explícita de revalidación de continuidad G0 por modificación de DATA_CLASSIFICATION_RETENTION.md §6.2)"
      services:
        - "NINGUNO (remediación documental y de contratos)"
      data_contracts:
        - "oak-api.v1.json, oak-events.v1.json, security-controls-audit.v1.json"
      credentials:
        - "NINGUNA"

    blockers:
      - id: "BL-01"
        description: "NINGUNO en el alcance contractual de P1-MNT-02 (la congelación final P1-013 sigue dependiendo de D1 en P1-012 y de la aceptación de este paquete)."
        owner: "arquitecto-seguridad"
        resolution_needed: "PEER_REVIEW de auditor-no-funcional y aceptación + revalidación de continuidad G0 por release-guardian."
        due_at_utc: "NO_APLICA"

## 7. Riesgo e impacto

    risk:
      level: "MEDIUM"
      categories:
        - "security"
        - "privacy"
        - "auth"
      contains_pii: "no"
      affects_authentication: "no"
      affects_authorization: "yes"
      affects_payments: "no"
      affects_capacity_or_registration: "yes"
      changes_api_contract: "yes"
      changes_database: "no"
      requires_migration: "no"
      requires_feature_flag: "no"
      requires_rollback: "yes"
      worst_case: "Desalineación contractual entre OpenAPI, eventos, retención G0 o matriz RBAC antes de congelar P1-013, o invalidación no atendida de G0 al editar DATA_CLASSIFICATION_RETENTION.md."
      mitigations:
        - "Validación programática por parser sobre 56/56 ops, 23 etiquetas rateLimitPolicy, 23 llaves not.anyOf, EVT-COM-02, matriz ADMIN, SafeInternalReturnTo y JSON refs."
        - "Solicitud explícita de revalidación de continuidad G0 a release-guardian por cambio en artefacto P0-006."
        - "Cierre completo de checks locales (format:check, lint, typecheck, test:unit, build, security:sca, security:secrets) y CI PR (incl. gitleaks)."

## 8. Contrato de implementación

    implementation:
      proposed_approach: |
        Edición quirúrgica y sincronizada de los 6 artefactos contractuales/seguridad afectados (`oak-api.v1.json`, `oak-events.v1.json`, `API_AND_EVENT_CONTRACTS.md`, `DATA_CLASSIFICATION_RETENTION.md`, `security-controls-audit.v1.json` y `THREAT_MODEL_V1_REVIEW.md`), preservando formatos existentes y verificando mediante script Node/TSX cada invariante y vector negativo antes de abrir PR hacia `master`.
      expected_files:
        create:
          - "docs/agentic/packets/P1-MNT-02.md"
          - "docs/evidence/W02/P1-MNT-02/summary.md"
          - "docs/evidence/W02/P1-MNT-02/commands.txt"
          - "docs/evidence/W02/P1-MNT-02/approvals.md"
        modify:
          - "docs/architecture/contracts/oak-api.v1.json"
          - "docs/architecture/contracts/oak-events.v1.json"
          - "docs/architecture/API_AND_EVENT_CONTRACTS.md"
          - "docs/security/DATA_CLASSIFICATION_RETENTION.md"
          - "docs/security/security-controls-audit.v1.json"
          - "docs/security/THREAT_MODEL_V1_REVIEW.md"
        delete:
          - "NINGUNO"
      public_interfaces:
        - "POST /api/v1/registrations/{registrationId}/cancel (400/422/429)"
        - "56/56 operaciones oak-api.v1.json (429 $ref TooManyRequests + x-oak-rbac.deniedRoles ADMIN)"
        - "SafeInternalReturnTo y AuditLogEntry.metadataSafe / EVT-COM-02"
      data_changes:
        - "Alineación documental BR-01 en DATA_CLASSIFICATION_RETENTION.md §6.2 (sin DDL SQL; DDL en P2-002)."
      migration_plan: "NO_APLICA (sin migraciones SQL en esta tarea contractual)."
      feature_flag:
        name: "NO_APLICA"
        default: "NO_APLICA"
        removal_condition: "NO_APLICA"
      observability:
        logs:
          - "Requisito scrubber recursivo profundo en P2-009 (audit-observability) y 23 llaves not.anyOf en AuditLogEntry."
        metrics:
          - "23 etiquetas x-oak-slo.rateLimitPolicy sincronizadas 1:1 en §3.3 y security-controls-audit.v1.json."
        traces:
          - "NO_APLICA (sin código runtime nuevo)."
        alerts:
          - "Cobertura AL-01..AL-06 preservada sin cambios."
      rollback_plan: |
        Cerrar PR sin fusionar y eliminar rama `feat/p1-mnt-02-sec-ctrl-contracts` (o `git revert` sobre el commit si se hubiera integrado), dejando intactos `master` (`81a0a6f9450224cfefce1af85656bab0ba04600f`), `src/**`, `sites/**` y tablero/gates.

## 9. Plan de pruebas y trazabilidad

    test_plan:
      unit:
        - "`corepack pnpm run test:unit` (regresión 32/32 sobre código base)."
      integration:
        - "NO_APLICA (tarea contractual sin base de datos ni servicios runtime)."
      contract:
        - "Script Node/TSX verificando 56/56 429 $ref, cancelMyRegistration (400/422/429), 23/23 rateLimitPolicy en §3.3, metadataSafe.not.anyOf (23 llaves), EVT-COM-02 (ORG_OWNER/ORG_MANAGER), matriz ADMIN 403 y 48/56 deniedRoles, BR-01 en §6.2, SafeInternalReturnTo compilable + vectores positivos/negativos y $ref 0 rotos."
      data_migration:
        - "NO_APLICA (sin migraciones)."
      e2e:
        - "NO_APLICA (sin UI ni flujos runtime)."
      negative_and_edges:
        - "Vectores SafeInternalReturnTo (`%2F%2F`, `%252f%252f`, `HTTPS:`, `JAVASCRIPT:`, `/\\`, CRLF, `?EMAIL=`, `/` exacto, `nivel=MEDIO`), `assertNoBannedMockData()` PASS, 0 emails fuera de `.invalid`, 0 CRLF/BOM, `sites/** 19/19 MATCH`."
      accessibility:
        - "NO_APLICA (sin cambios UI; sobres OakErrorEnvelope preservados)."
      security:
        - "`lint`, `security:sca`, `security:secrets` local + `gitleaks` CI PR."
      performance:
        - "NO_APLICA (sin runtime; presupuestos p95Ms preservados en §3.3)."
      resilience:
        - "NO_APLICA (sin runtime)."

    canonical_commands:
      install: "corepack pnpm install --frozen-lockfile"
      format: "corepack pnpm run format:check && corepack pnpm exec prettier --check --ignore-path .gitignore <10 entregables P1-MNT-02>"
      lint: "corepack pnpm run lint"
      types: "corepack pnpm run typecheck"
      unit: "corepack pnpm run test:unit"
      coverage: "corepack pnpm run test:coverage"
      integration: "NO_APLICA (tarea contractual Fase 1 sin runtime)"
      contract: "Script Node/TSX de parseo y verificación contractual en docs/evidence/W02/P1-MNT-02/commands.txt"
      migrate_fresh: "NO_APLICA (sin DDL/SQL)"
      migrate_previous: "NO_APLICA (sin DDL/SQL)"
      seed: "NO_APLICA (fixtures validados en test:unit)"
      build: "corepack pnpm run build"
      e2e: "NO_APLICA (sin UI/runtime)"
      a11y: "NO_APLICA (sin UI/runtime)"
      security: "corepack pnpm run security:sca && corepack pnpm run security:secrets"
      performance: "NO_APLICA (sin runtime)"
      smoke: "NO_APLICA (sin despliegue)"

| Criterio | Test(s)                                                                                                                                           | Comando                                     | Evidencia esperada                                             |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- | -------------------------------------------------------------- |
| AC-01    | `56/56` `429` `$ref`, `cancelMyRegistration` `400/422/429`, `23/23` `rateLimitPolicy` en §3.3                                                     | Script Node parser en `commands.txt`        | `exit 0`, `opsWith429: "56/56"`, `labelsInSection3_3: "23/23"` |
| AC-02    | `BR-01` §6.2, `not.anyOf` 23 llaves + scrubber §8.2, `EVT-COM-02`, `ADMIN` §6/`deniedRoles`, `SafeInternalReturnTo` regex + vectores              | Script Node parser en `commands.txt`        | `exit 0`, todos los vectores positivos/negativos en `PASS`     |
| AC-03    | `security-controls-audit.v1.json`, `THREAT_MODEL_V1_REVIEW.md`, Prettier, `9/9` checks, `19/19 MATCH` `sites/**`, `assertNoBannedMockData`, PR CI | Comandos canónicos + `gh pr checks --watch` | `exit 0`, `10` archivos en diff, `0` PII/secretos, CI en verde |

## 10. Gates requeridos

    gate_plan:
      entry_gate: "P1-011 ACEPTADA + P1-MNT-01 ACEPTADA sobre master @ 81a0a6f9450224cfefce1af85656bab0ba04600f"
      required:
        - "PEER_REVIEW independiente (`auditor-no-funcional` != `arquitecto-seguridad`)"
        - "Revalidación de continuidad `G0` por `release-guardian` (debido a actualización de `DATA_CLASSIFICATION_RETENTION.md` §6.2 / `P0-006`)"
        - "Checks locales (`format:check`, `lint`, `typecheck`, `test:unit`, `build`, `security:sca`, `security:secrets`), validación contractual + `sites/**` `19/19 MATCH` y PR CI en verde"
        - "Veredicto `ACEPTADA` de `release-guardian` previo a merge y congelación `P1-013`"
      not_applicable:
        - gate: "G2 código nuevo, G3 DB runtime, G4 E2E, G5 DAST, G6-G7"
          reason: "Tarea auxiliar exclusiva de remediación contractual y documentación de seguridad."
      invalidation_triggers:
        - "Cualquier cambio posterior en `oak-api.v1.json`, `oak-events.v1.json`, `API_AND_EVENT_CONTRACTS.md`, `DATA_CLASSIFICATION_RETENTION.md` o decisiones `D0`/`D1`."
      user_exception:
        exception_id: "NINGUNA"
        scope: "NO_APLICA"
        expires_at_utc: "NO_APLICA"

## 11. Evidencia que debe entregar el agente

    required_evidence:
      - "SHA completo de `feat/p1-mnt-02-sec-ctrl-contracts` y número/URL de PR abierto hacia `master` (sin fusionar)."
      - "Diff estricto acotado a los `10` `allowed_paths` (sin tocar `DECISION_LOG.md`, `TASK_BOARD.md`, `GATE_STATUS.md`, `src/**`, `sites/**` ni `P1-012`)."
      - "Evidencia `commands.txt` con script Node/TSX reproducible y salidas reales de todos los checks locales + `sites/** 19/19 MATCH` + `assertNoBannedMockData()` + `0` PII/`.invalid` + `0` CRLF/BOM."
      - "`summary.md`, `approvals.md` y declaración explícita de solicitud de revalidación de continuidad `G0` al `release-guardian`."

## 12. Informe de entrega del agente

    delivery_report:
      outcome: "DELIVERED_FOR_PEER_REVIEW"
      remediated_at_utc: "2026-12-10"
      candidate_sha: "VER_GIT_REV_PARSE_HEAD (informado en handoff; un commit no puede autoreferenciar su propio SHA)"
      commits:
        - "Ronda 1 + Ronda 2 en rama feat/p1-mnt-02-sec-ctrl-contracts (SHA final informado en handoff)"
      files_created:
        - "docs/agentic/packets/P1-MNT-02.md"
        - "docs/evidence/W02/P1-MNT-02/summary.md"
        - "docs/evidence/W02/P1-MNT-02/commands.txt"
        - "docs/evidence/W02/P1-MNT-02/approvals.md"
      files_modified:
        - "docs/architecture/contracts/oak-api.v1.json"
        - "docs/architecture/contracts/oak-events.v1.json"
        - "docs/architecture/API_AND_EVENT_CONTRACTS.md"
        - "docs/security/DATA_CLASSIFICATION_RETENTION.md"
        - "docs/security/security-controls-audit.v1.json"
        - "docs/security/THREAT_MODEL_V1_REVIEW.md"
      files_deleted: []
      acceptance_criteria_met:
        - "AC-01: SEC-CTRL-01 (cancelMyRegistration con $ref 400 BadRequest, 422 UnprocessableEntity y 429 TooManyRequests), SEC-CTRL-02 (56/56 operaciones con rateLimitPolicy incluyen 429 $ref TooManyRequests con cabecera Retry-After) y SEC-CTRL-03 (23/23 etiquetas granulares sincronizadas 1:1 en API_AND_EVENT_CONTRACTS.md §3.3)."
        - "AC-02: SEC-CTRL-06 (BR-01 alineado en DATA_CLASSIFICATION_RETENTION.md §6.2 el 2026-12-10 con solicitud explícita de revalidación de continuidad G0 a release-guardian), SEC-CTRL-07 (AuditLogEntry.metadataSafe.not.anyOf ampliado a 23 llaves + requisito de scrubber recursivo profundo P2-009 en §8.2), SEC-CTRL-08 (EVT-COM-02 actorRole [ORG_OWNER, ORG_MANAGER]), SEC-CTRL-09 (segregación estricta ADMIN 403 en §6, UC-ATH-02 y UC-JRN-01/02; 48/56 deniedRoles en oak-api.v1.json con 47/47 endpoints HTTP protegidos por RBAC declarando 403 $ref y processStripeWebhook declarando 401 WEBHOOK_SIGNATURE_INVALID) y SEC-CTRL-10 (SafeInternalReturnTo endurecido con regex JSON Schema ECMA-262 válido que rechaza también ?email%3Da + pre-normalización lowercase y singleDecodeOnly trazado a P2-004 en §5.3)."
        - "AC-03: security-controls-audit.v1.json y THREAT_MODEL_V1_REVIEW.md actualizados reflejando SEC-CTRL-01..03 y 06..10 implementados en contrato para PEER_REVIEW y SEC-CTRL-04/05/11/12/13 abiertos hacia P2-002/P2-010/P4-006; remediación completa de P1-MNT-02-REV-01..03 con salidas reales y códigos EXIT:0 post-edición en commands.txt."
      commands_executed:
        - command: "Script Node/TSX único de validación contractual (56/56 429, 47/47 403 en deniedRoles HTTP + 401 webhook, SafeInternalReturnTo incl. ?email%3Da, metadataSafe 23 llaves, EVT-COM-02, matriz ADMIN/UC-ATH-02/UC-JRN-01..02, fecha 2026-12-10), assertNoBannedMockData(), sites/** 19/19 MATCH y LF/sin BOM"
          exit_code: 0
          result: "PASS — salidas reales y EXIT:0 capturados tras la edición contractual final en docs/evidence/W02/P1-MNT-02/commands.txt."
          artifact: "docs/evidence/W02/P1-MNT-02/commands.txt"
        - command: "corepack pnpm exec prettier --check --ignore-path .gitignore (entregables JSON/MD) && format:check && lint && typecheck && test:unit && build && security:sca && security:secrets"
          exit_code: 0
          result: "PASS — salidas reales y EXIT:0 capturados en docs/evidence/W02/P1-MNT-02/commands.txt; PR #19 CI en GitHub Actions verificado con gh pr checks 19 --watch."
          artifact: "docs/evidence/W02/P1-MNT-02/commands.txt"
      coverage:
        lines: "NO_APLICA en src/ (sin cambios de código; test:unit baseline 32/32 ejecutado)"
        branches: "NO_APLICA en src/ (cobertura contractual 8/8 SEC-CTRL asignados = 100%)"
        diff: "100% de los 8 SEC-CTRL contractuales y hallazgos P1-MNT-02-REV-01..03 verificados por parser y trazados."
      defects_found:
        - "Ronda 1 PEER_REVIEW FAIL (auditor-no-funcional): P1-MNT-02-REV-01, P1-MNT-02-REV-02 y P1-MNT-02-REV-03 — todos remediados en Ronda 2 (2026-12-10)."
      deviations:
        - "NINGUNA (alcance acotado a los 10 allowed_paths; revalidación de continuidad G0 solicitada explícitamente por edición de DATA_CLASSIFICATION_RETENTION.md §6.2)."
      residual_risks:
        - "SEC-CTRL-04, 05, 11, 12 y 13 permanecen abiertos en sus fases destino (P2-002, P2-010, P4-006); las implementaciones runtime derivadas de SEC-CTRL-06..10 (DDL P2-002, Zod P2-004, RBAC P2-005, scrubber P2-009, rate limiter P2-010, briefing P5-011, test RGPD P7-007) se verificarán al ejecutar dichas fases."
        - "G0 requiere revalidación formal de continuidad por release-guardian debido a la actualización de DATA_CLASSIFICATION_RETENTION.md §6.2."
        - "gitleaks completo corre en CI Linux PR; localmente Windows ejecuta secretlint + scripts/security/secret-scan.mjs."
      rollback_verified: "Sí — reversible cerrando el PR sin fusionar y eliminando feat/p1-mnt-02-sec-ctrl-contracts (o git revert tras integración), sin alterar src/**, sites/** ni tablero/gates."
      documentation_updated:
        - "docs/architecture/contracts/oak-api.v1.json"
        - "docs/architecture/contracts/oak-events.v1.json"
        - "docs/architecture/API_AND_EVENT_CONTRACTS.md"
        - "docs/security/DATA_CLASSIFICATION_RETENTION.md"
        - "docs/security/security-controls-audit.v1.json"
        - "docs/security/THREAT_MODEL_V1_REVIEW.md"
        - "docs/agentic/packets/P1-MNT-02.md"
        - "docs/evidence/W02/P1-MNT-02/summary.md"
        - "docs/evidence/W02/P1-MNT-02/commands.txt"
        - "docs/evidence/W02/P1-MNT-02/approvals.md"
      recommended_next_state: "PEER_REVIEW"

## 13. Checklist del agente antes de entregar

- [x] El objetivo y todos los AC aplicables (`AC-01..AC-03`) están implementados.
- [x] No se ha trabajado fuera de `allowed_paths` ni tocado `DECISION_LOG.md`, `TASK_BOARD.md`, `GATE_STATUS.md`, `src/**`, `sites/**` ni `P1-012`.
- [x] El diff no incluye cambios accidentales, generados ni secretos.
- [x] No hay datos personales reales, correos fuera de `.invalid` ni `BANNED_DECK_TERMS`.
- [x] Formato, lint, tipos, tests unitarios, build, SCA, secret scan y checks contractuales por parser pasan tras la última edición.
- [x] Solicitud explícita de revalidación de continuidad `G0` registrada para `release-guardian`.
- [x] El rollback está documentado.
- [x] El delivery_report no contiene pre-claims de SHA ni resultados CI futuros.
- [x] No quedan placeholders ni `NO_APLICA` sin justificación.
- [x] Se declaran todos los riesgos residuales conocidos.

## 14. Checklist de Peer Reviewer

- [ ] El reviewer es distinto del owner (`auditor-no-funcional` != `arquitecto-seguridad`).
- [ ] Verificados `SEC-CTRL-01..03` y `SEC-CTRL-06..10` en contratos y documentación (`56/56` `429`, `400/422/429` en `/cancel`, `23/23` `rateLimitPolicy`, `BR-01` §6.2, `metadataSafe` 23 llaves + scrubber `P2-009`, `EVT-COM-02`, `ADMIN` `403`, `SafeInternalReturnTo` ECMA-262).
- [ ] `SEC-CTRL-04`, `05`, `11`, `12`, `13` conservados en `OPEN_ACTION_REQUIRED` hacia `P2-002`/`P2-010`/`P4-006`.
- [ ] Alcance mínimo (`10` `allowed_paths`), `sites/** 19/19 MATCH`, `0` PII/`BANNED_DECK_TERMS` y PR CI en verde.
- [ ] Sin observaciones bloqueantes abiertas.
- [ ] Se recomienda pase a `release-guardian`, `FAIL` o `BLOCKED`.

## 15. Checklist de Release Guardian

- [ ] Paquete completo y dependencias `P1-011` + `P1-MNT-01` en `ACEPTADA` vigentes sobre `81a0a6f9450224cfefce1af85656bab0ba04600f`.
- [ ] Base SHA y candidate SHA correctos en checkout limpio.
- [ ] Revalidación de continuidad `G0` verificada tras edición de `DATA_CLASSIFICATION_RETENTION.md` §6.2 (`P0-006`).
- [ ] Reproducción independiente de parser contractual, `9/9` checks, `sites/** 19/19 MATCH` y PR CI en GitHub.
- [ ] Cero defectos P0/P1 abiertos.
- [ ] Veredicto `PASS`, `FAIL` o `BLOCKED` emitido antes de autorizar merge de PR.

## 16. Veredicto del Guardian

    guardian_verdict:
      task_id: "P1-MNT-02"
      candidate_sha: "PENDIENTE"
      evaluated_gates:
        - "Cierre contractual P1-MNT-02 (SEC-CTRL-01..03, 06..10) + Revalidación de continuidad G0"
      status: "PENDIENTE"
      reason: |
        PENDIENTE
      evidence_manifest: "PENDIENTE"
      defects:
        - "NINGUNO"
      invalidated_evidence:
        - "NINGUNA"
      user_exception_id: "NINGUNA"
      next_allowed_state: "PENDIENTE"
      guardian_agent: "release-guardian"
      verified_at_utc: "PENDIENTE"
