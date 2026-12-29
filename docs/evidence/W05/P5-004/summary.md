# Resumen de evidencia — P5-004 (Transiciones de ciclo de vida de evento: `publish`, `unpublish`, `close`, `cancel`)

## 1. Alcance implementado

- **Rama:** `feat/p5-004-event-lifecycle` (creada desde `master @ 91887f236aa8f0082cb33a5b1a9d4c342c4a6fc2`).
- **Owner:** `backend-datos` · **Reviewer independiente:** `arquitecto-seguridad` (`PENDIENTE`) · **Release Guardian:** `release-guardian` (`PENDIENTE`).
- **Archivos modificados/creados (18):**
  - `src/shared/contracts/organizer-ops.ts`
  - `src/modules/organizer-ops/domain/event-lifecycle.ts` *(nuevo)*
  - `src/modules/organizer-ops/domain/organizer-events.ts`
  - `src/modules/organizer-ops/domain/organizer-ops-errors.ts`
  - `src/modules/organizer-ops/application/organizer-events-service.ts`
  - `src/modules/organizer-ops/infrastructure/organizer-events-repository.ts`
  - `src/modules/organizer-ops/index.ts`
  - `src/app/api/v1/pro/events/[eventId]/publish/route.ts` *(nuevo)*
  - `src/app/api/v1/pro/events/[eventId]/unpublish/route.ts` *(nuevo)*
  - `src/app/api/v1/pro/events/[eventId]/close/route.ts` *(nuevo)*
  - `src/app/api/v1/pro/events/[eventId]/cancel/route.ts` *(nuevo)*
  - `tests/unit/organizer-events-domain.test.ts`
  - `tests/unit/organizer-event-lifecycle.test.ts` *(nuevo)*
  - `tests/integration/organizer-event-lifecycle.test.ts` *(nuevo)*
  - `docs/agentic/packets/P5-004.md` *(nuevo)*
  - `docs/evidence/W05/P5-004/{summary.md,approvals.md,commands.txt}` *(nuevo)*

**`0` archivos tocados fuera de `allowed_paths`.** No se creó `.../complete/route.ts` (`P6-002`). Cero cambios en `supabase/migrations/**`, `src/modules/registration/**`, `src/app/api/v1/registrations/**`, `src/components/**`, `src/app/pro/**`, `oak-api.v1.json`, `oak-events.v1.json`, `data/fixtures/**`, `TASK_BOARD.md` ni `tests/unit/organizer-modalities-tiers.test.ts` (gracias a la segregación ISP de `OrganizerEventLifecycleRepository`). Cero uso de `admin-client` o `withSystemBypassTx` en `src/modules/organizer-ops/**` ni en `src/app/api/**`. `DEF-P5-003-01` permanece sin modificar (trazado como P2 pre-G7).

## 2. Garantías implementadas (`DoR PASS` `0142f4dd` / Analista `be5b503f` / `AMB-P504-01..04`)

1. **4 endpoints y parseo exacto de cuerpo (`AMB-P504-01`):**
   - `POST /api/v1/pro/events/{eventId}/publish` (`publishEvent`), `/unpublish` (`unpublishEvent`), `/close` (`closeEventRegistrations`): **NO** llaman a `parseJsonRequestBody`, aceptan cuerpo vacío y no exigen `Content-Type: application/json`.
   - `POST /api/v1/pro/events/{eventId}/cancel` (`cancelEvent`): parsea `CancelEventRequest` (`{ reason: string trimmed 5..500 }` estricto, sin HTML `<`/`>` ni chars de control): JSON ausente/malformado -> `400 MALFORMED_REQUEST`, media type no soportado -> `415 UNSUPPORTED_MEDIA_TYPE`, `reason` ausente/null/vacío/whitespace sin claves extra -> `422 EVENT_CANCEL_REASON_REQUIRED`, otros fallos Zod (`<5`, `>500`, HTML/control, extra key, no-objeto) -> `422 VALIDATION_ERROR`.
   - Todos devuelven `200 EventLifecycleTransitionResponse` (`{ eventId, previousStatus, status, auditLogId, transitionedAtUtc }`), aplican `assertSameOriginMutation`, RBAC `org:events:write` (`ORG_OWNER`/`ORG_MANAGER` + `organizations.status = 'ACTIVE'`), anti-IDOR cross-tenant (`DRAFT -> 404`, no-`DRAFT -> 403`), `pro-write-20rpm` (`429` + `Retry-After`), `Cache-Control: no-store`, `Vary: Cookie`, `X-Correlation-Id`.
2. **Checklist de publicación endurecido (`AMB-P504-02` y `AMB-P504-03`):**
   - `evaluatePublishChecklist` exige `registrationClosesAtUtc > nowUtc` (además de `<= startsAtUtc`, `itemKey: "registration_window"`).
   - Reutiliza `isPriceTierActiveAt` de `@/modules/catalog/domain/catalog` (sin modificar `catalog/**`): exige `priceTiers.length >= 1`, todos `currency === "EUR"`, al menos un tramo con timestamps UTC estrictos vigente en `nowUtc`, y si incluye enteros de importe (`amountCents`, `managementFeeCents`, `totalCents`), `computePriceTierTotalCents(...) === totalCents`.
   - `loadOrganizerEventPrivateDetailInTx` y `publishEvent` comparten `evaluateChecklistForEventRow`.
   - `OrganizerOpsDomainError` y `mapOrganizerOpsError` propagan `missingChecklistItems[]` en `422 EVENT_PUBLISH_CHECKLIST_INCOMPLETE`.
3. **Concurrencia, máquina de estados, guardias e `AuditLog` (`AMB-P504-04`):**
   - Ejecutado 100% bajo `withRlsContext({ kind: "authenticated", userId }, ...)`.
   - Orden canónico en `unpublish`: `events FOR UPDATE` -> `event_modalities ORDER BY id ASC FOR UPDATE` -> doble guardia: `every(reserved_count === 0)` **Y** `COUNT(registrations WHERE status IN ('PENDING_PAYMENT', 'CONFIRMED')) === 0` (`409 EVENT_UNPUBLISH_HAS_ACTIVE_OR_CONFIRMED_REGISTRATIONS`; `DRAFT`/`CANCELLED`/`REFUNDED` no bloquean).
   - `PUBLISHED -> DRAFT` limpia `published_at_utc = NULL` (y `PUBLISHED -> DRAFT -> CANCELLED` permanece oculto `404` para `anon`).
   - `cancel` (`DRAFT | PUBLISHED | CLOSED -> CANCELLED`): no bloquea por `CONFIRMED > 0`, no muta `registrations`, `event_modalities.reserved_count` ni `communication_logs`. Persiste `audit_logs.reason` y `metadata_safe = { from_status, to_status: "CANCELLED", confirmedCountAtCancel, pendingPaymentCountAtCancel, refundsPendingExternalReconciliation, reasonLength }` (sin duplicar texto libre en `metadata_safe` ni en logs estructurados).
   - Terminales `CANCELLED`/`COMPLETED` -> `409 EVENT_TERMINAL_STATE_IMMUTABLE`; otras inválidas -> `409 EVENT_INVALID_STATE_TRANSITION`.
   - `insertEventAuditLog` admite `EVENT_PUBLISHED`, `EVENT_UNPUBLISHED_TO_DRAFT`, `EVENT_CLOSED`, `EVENT_CANCELLED`, `reason?: string | null` y devuelve `auditLogId` vía `RETURNING id`.
4. **Decisión de diseño ISP:**
   - `OrganizerEventLifecycleRepository` segregado de `OrganizerEventsRepository` (mismo factory `createPgOrganizerEventsRepository`), evitando modificar `tests/unit/organizer-modalities-tiers.test.ts` (fuera de `allowed_paths`).

## 3. Resultados verificados

- `format:check`: `PASS` (`All matched files use Prettier code style!`)
- `lint` (`--max-warnings=0`): `PASS` (`files=258, errors=0, warnings=0`)
- `typecheck`: `PASS` (`tsc --noEmit`, exit `0`)
- `test:contract`: `PASS (11/11)`
- `security:sca`: `PASS (high=0, critical=0, moderate=5, low=1)`
- `security:sast`: `PASS (6/6)`
- `security:secrets`: `PASS (files=646, findings=0, gitleaks=NOT_INSTALLED_IN_LOCAL_PATH)`
- `test:unit`: `PASS (31/31 files, 311/311 tests)` *(nota de transparencia: dos ejecuciones previas bajo carga concurrente registraron un timeout de 5 s en `tests/unit/auth-pages.test.tsx:517` y un fallo transitorio en `tests/unit/favourites-ui.test.tsx:648`, ambos en suites UI no tocadas por `P5-004`; re-ejecución limpia pasó 31/31, 311/311)*
- `test:coverage`: `PASS (31/31 files, 311/311 tests)`
  - **Global:** `98.78% L (6722/6805)` · `95.93% B (5122/5339)` · `99.34% F (1206/1214)` · `98.73% S (6803/6890)` (umbrales `85% L / 80% B`)
  - **Diff `P5-004` (`src/`):** **`100.00% L (207/207)` · `100.00% B (115/115)`** (umbral `G2 >= 90%`)
  - `src/shared/contracts/organizer-ops.ts`: `L=2/2 (100.00%) B=0/0 (100.00%)`
  - `src/modules/organizer-ops/domain/event-lifecycle.ts`: `L=20/20 (100.00%) B=19/19 (100.00%)`
  - `src/modules/organizer-ops/domain/organizer-events.ts`: `L=16/16 (100.00%) B=25/25 (100.00%)`
  - `src/modules/organizer-ops/domain/organizer-ops-errors.ts`: `L=6/6 (100.00%) B=0/0 (100.00%)`
  - `src/modules/organizer-ops/application/organizer-events-service.ts`: `L=36/36 (100.00%) B=17/17 (100.00%)`
  - `src/modules/organizer-ops/infrastructure/organizer-events-repository.ts`: `L=55/55 (100.00%) B=18/18 (100.00%)`
  - `src/modules/organizer-ops/index.ts`: `L=56/56 (100.00%) B=36/36 (100.00%)`
  - `src/app/api/v1/pro/events/[eventId]/{publish,unpublish,close,cancel}/route.ts`: `L=4/4 (100.00%) B=0/0 (100.00%)` cada uno
- `corepack pnpm exec vitest run --project integration --no-file-parallelism --reporter=default`: `PASS (14/14 files, 73/73 tests)` — incluye `organizer-event-lifecycle.test.ts` (7/7), `organizer-events-crud.test.ts`, `organizer-modalities-tiers.test.ts`
- `build`: `PASS` (`Next.js 16.4.6 Turbopack`; rutas activas: `/api/v1/pro/events/[eventId]/{cancel,close,preview,publish,unpublish}`; ausente `/complete`)

## 4. Rollback y estado

- **Rollback:** `git revert <merge_sha>` sobre `master` (sin migraciones ni pérdida de esquema).
- **Estado:** `DESARROLLO` (PR sin autoaprobación ni merge; pendiente de revisión independiente por `arquitecto-seguridad` y veredicto de `release-guardian`).
