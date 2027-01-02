# Paquete de trabajo P5-MNT-COM-UI

## 1. Cabecera exacta

    packet_version: "1.0"
    task_id: "P5-MNT-COM-UI"
    title: "UI /pro/eventos/[eventId]/comunicaciones (historial, preview en DialogSheet, envío idempotente y retry)"
    type: "feature"
    priority: "P1"
    status: "DESARROLLO"
    requested_by: "orquestador-oak"
    owner_agent: "frontend"
    reviewer_agent: "qa-e2e"
    guardian_agent: "release-guardian"
    created_at_utc: "2027-01-02T12:43:15Z"
    due_at_utc: "NO_APLICA"
    repository: "https://github.com/davidcanolopez/oak_platform"
    branch: "feat/p5-mnt-com-ui"
    base_branch: "master"
    base_sha: "e2f1403307f7e439ac4378b215da9041377ac237"
    candidate_sha: "PENDIENTE"

## 2. Objetivo y valor

    objective: |
      Implementar la ruta `/pro/eventos/[eventId]/comunicaciones` conectada a los 4 endpoints de `P5-011` (`GET /communications`, `POST /preview`, `POST /send`, `POST /batches/{batchId}/retry`) con historial agregado, vista previa obligatoria en `DialogSheet`, confirmación explícita con par UUID (`batchId` + `Idempotency-Key`), minimización estricta de PII en props RSC y cero `[role="alert"]` (`CONFLICTO-2`).

    user_value: |
      Permite a `ORG_OWNER` y `ORG_MANAGER` redactar y confirmar briefings operativos en texto plano hacia participantes confirmados en modo sandbox con protección anti-deriva e idempotencia, consultar el historial agregado (`ORG_VIEWER` en solo lectura) y reintentar envíos fallidos o pendientes aclarando qué códigos permanentes no se reenvían.

    user_story: |
      Como miembro autorizado de una organización en OAK Pro, quiero previsualizar, confirmar con garantía de idempotencia y consultar el estado de mis briefings operativos del evento sin exponer PII de los participantes, para comunicar avisos de servicio de forma segura y accesible (WCAG 2.2 AA).

    success_signal: |
      Presupuesto SSR <= 4 llamadas (`enforceRateLimit: false`); props RSC sin `email`, `phone`, `emergencyContact`, `clubOrTeam`, `totalCents` ni `confirmedAtUtc`; `ORG_VIEWER` sin formulario ni botones de mutación; `DRAFT` bloqueado con aviso `409 OAK_EVENT_DRAFT`; flujo 2 fases con checkbox no premarcado, `expiresAtUtc` en `Europe/Madrid`, par UUID reutilizado en red incierta y regenerado al editar/caducar; retry habilitado cuando `failedCount > 0 || pendingCount > 0`; `>= 7` checks `@axe-core/playwright` (`wcag22aa`, 5 viewports + 2 `DialogSheet` abiertos); `0` `[role="alert"]` / `[aria-live="assertive"]`; cobertura diff `src/` `>= 90% L y B`.

## 3. Contexto y fuentes de verdad

    context:
      product_reference:
        - "docs/product/FUNCTIONAL_ACCEPTANCE_CRITERIA.md (AC-J07-04, AC-J07-05)"
      architecture_reference:
        - "docs/agentic/packets/P5-011.md (PR #74 mergeada en master @ e2f14033)"
        - "src/modules/communications/index.ts"
        - "src/modules/communications/domain/briefing-outbox.ts"
        - "src/modules/organizer-ops/index.ts (listEventParticipants P5-007)"
      brand_ux_reference:
        - "docs/brand/BRAND_UX_CONTRACT.md"
        - "CONFLICTO-2 (0 role='alert', 0 aria-live='assertive')"
      api_data_reference:
        - "GET /api/v1/pro/events/{eventId}/communications"
        - "POST /api/v1/pro/events/{eventId}/communications/preview"
        - "POST /api/v1/pro/events/{eventId}/communications/send"
        - "POST /api/v1/pro/events/{eventId}/communications/batches/{batchId}/retry"
      related_decisions:
        - "DoR Wave 6 dictamen vinculante Release Guardian a636fc7a (C-P5COM-01..05, AMB-P5COM-01..03, BR-COM-01..03)"
        - "master @ e2f1403307f7e439ac4378b215da9041377ac237 (P5-011 #74 integrada + G3 revalidado PASS)"

## 4. Alcance y límites

    scope:
      in:
        - "Ruta SSR `/pro/eventos/[eventId]/comunicaciones` (`page.tsx`, `loading.tsx`, `error.tsx`) con presupuesto <= 4 llamadas (`enforceRateLimit: false`)."
        - "Componentes en `src/components/pro/communications/**` con barrel propio (`index.ts`): formato/proyección mínima PII, parser de errores API, historial responsive con retry, compositor texto plano + `CommunicationsPreviewDialog` (`DialogSheet`), workspace coordinado."
        - "Tests unitarios (`pro-communications-format.test.ts`, `pro-communications-views.test.tsx`) y E2E Playwright (`pro-communications.spec.ts`) con >= 7 checks `axe-core`."
        - "Evidencia reproducible en `docs/evidence/W05/P5-MNT-COM-UI/**`."
      out:
        - "Rutas `/pro`, `/participantes`, `/analitica` (`P5-010`)."
        - "Cambios en `src/modules/**`, `src/app/api/**`, `src/components/ui/**`, `supabase/**`, `package.json` o `TASK_BOARD.md`."
        - "Envío de correos reales (sin claves Resend en local; se prueba `503` real y `200`/`202` mediante `page.route` etiquetado)."
      allowed_paths:
        - "src/app/pro/eventos/[eventId]/comunicaciones/{page,loading,error}.tsx"
        - "src/components/pro/communications/**"
        - "tests/unit/pro-communications-*.test.{ts,tsx}"
        - "tests/e2e/pro-communications.spec.ts"
        - "docs/agentic/packets/P5-MNT-COM-UI.md"
        - "docs/evidence/W05/P5-MNT-COM-UI/**"
      forbidden_paths:
        - "src/components/pro/index.ts"
        - "src/components/pro/{ProEventsListClient,ProEventEditorWorkspace,ProDashboardSummary,ProParticipantsWorkspace,ProAnalyticsWorkspace,pro-ops-*,pro-events-format,pro-ssr-actor,ProPageChrome,ProHeaderNav}.ts*"
        - "src/app/pro/eventos/page.tsx"
        - "src/components/ui/**"
        - "src/modules/**"
        - "src/app/api/**"
        - "supabase/**"
        - "package.json"
        - "pnpm-lock.yaml"
        - "scripts/**"
        - "tests/e2e/support/local-stack.ts"
        - "data/fixtures/**"
        - "docs/architecture/contracts/**"
        - "docs/agentic/{TASK_BOARD,GATE_STATUS}.md"

## 5. Criterios de aceptación

| ID | Criterio | Prioridad |
| --- | --- | --- |
| AC-01 | Preview obligatorio (`recipientCount`, `sanitizedSubject/Body`, `previewDigest`, `expiresAtUtc` 15 min en `Europe/Madrid`) en `DialogSheet` con invalidación si cambian inputs o caduca el TTL. | P0 |
| AC-02 | `confirmSend: true` con checkbox no premarcado + par UUID (`batchId` + `Idempotency-Key`) por preview, reutilizado ante fallo de red incierto y regenerado al editar/caducar; `inFlightRef`; manejo honesto de `409`, `422 SENSITIVE_DATA_FORBIDDEN` (`aria-describedby`), `429 Retry-After` (`pro-briefing-send-10per5m`) y `503`. | P0 |
| AC-03 | Retry habilitado cuando `failedCount > 0 || pendingCount > 0` (`POST .../batches/{batchId}/retry`) aclarando fallos permanentes no reintentables (`NON_SYNTHETIC_RECIPIENT_BLOCKED`, `SKIPPED_ANONYMIZED`, `SKIPPED_NOT_CONFIRMED`). | P0 |
| AC-04 | Auth SSR fail-closed (`ANONYMOUS -> redirect`, `ADMIN/cross-tenant PUBLISHED -> 403`, `DRAFT cross-tenant/UUID inválido -> 404`), `ORG_VIEWER` solo lectura con 0 formulario ni botones de mutación, `DRAFT` propio bloqueado (`409 OAK_EVENT_DRAFT`) y minimización estricta de PII en props RSC (`C-P5COM-02`). | P0 |
| AC-05 | Anti-XSS texto plano (`0` HTML crudo ni storage de navegador), `0` `[role="alert"]` / `[aria-live="assertive"]`, `>= 7` checks `axe-core` (`wcag22aa`), `320 px` sin overflow, `zoom 200%`, `prefers-reduced-motion`, targets `>= 48x48 px`, diff `src/` `>= 90% L y B`. | P0 |

## 6. Dependencias y condiciones vinculantes

- **Dependencias satisfechas:** `P5-011` (`PR #74` integrada en `e2f14033`, `G3` revalidado `PASS`), `P5-007` (en `master`).
- **Condiciones `a636fc7a`:** `C-P5COM-01` (frontera estricta sin solape con `P5-010`), `C-P5COM-02` (minimización PII + aviso selección vacía), `C-P5COM-03` (retry + errores honestos), `C-P5COM-04` (flujo 2 fases + UUID idempotencia + 0 logging/storage), `C-P5COM-05` (`>= 7` checks `axe-core` + diff `>= 90% L y B`).
- **Resoluciones:** `AMB-P5COM-01..03`, `BR-COM-01..03`.

## 7. Riesgo y rollback

    risk:
      level: "MEDIUM"
      categories: ["communications", "pii", "auth", "idempotency", "accessibility"]
      contains_pii: "minimized (solo registrationId, registrationCode, eventModalityId, modalityName, displayName en RSC; 0 emails/teléfonos/totales/confirmedAtUtc)"
      affects_authentication: "no (reutiliza resolveProSsrActor)"
      affects_authorization: "no (enforce server P5-011 + guards SSR fail-closed)"
      affects_payments: "no"
      changes_api_contract: "no"
      changes_database: "no"
      requires_migration: "no"
      rollback_plan: "Revertir el PR (0 cambios de BD, contratos ni APIs)."
