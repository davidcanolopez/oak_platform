# Resumen de entrega — P5-011 (Vía B)

- **Tarea:** `P5-011` — Envío de briefing en sandbox (`UC-COM-02`, `UC-COM-03`, `UC-COM-04` / `EVT-COM-02`)
- **Dictamen DoR:** `bcb34883` (**Vía B** — `0` solape con `src/modules/organizer-ops/**`)
- **Rama:** `feat/p5-011-organizer-briefing` desde `master @ 7d07a7cdb82347273f101b4cea9dceabf653b5b0`
- **Responsable:** `backend-datos` (sin autoaprobación ni fusión)

## 1. Cambios implementados (`allowed_paths`)

- **Migración aditiva forward-only:** [`supabase/migrations/20270101000001_briefing_outbox_rpcs.sql`](../../../supabase/migrations/20270101000001_briefing_outbox_rpcs.sql)
  - Tabla auxiliar `public.briefing_batches` (`ENABLE + FORCE ROW LEVEL SECURITY`, `0` políticas `anon`/`authenticated`, FK compuesta `(event_id, organization_id)` a `events`, `idempotency_key_hash` SHA-256 64-hex único parcial por evento, `subject_text`/`body_text` planos sin caracteres de control, consistencia `(batch_id IS NULL) = (idempotency_key_hash IS NULL)`). Preserva `EXPECTED_BUSINESS_TABLES` `17/17`.
  - Columnas nulables `batch_id UUID` (FK a `briefing_batches.batch_id`) y `subject_code TEXT` en `public.communication_logs` + índices parciales `communication_logs_briefing_batch_idx` y `communication_logs_briefing_retry_idx`. Sin `UPDATE`/`DELETE` directo a `PUBLIC`/`anon`/`authenticated`/`oak_app_runtime`.
  - 9 RPCs `SECURITY DEFINER` (`search_path = public, pg_temp`, `lock_timeout = '5s'`, `statement_timeout = '30s'`, guardia `oak_is_privileged_system_scope(ARRAY['SYSTEM_COMPENSATION']::text[])`, `REVOKE ALL FROM PUBLIC, anon, authenticated, oak_app_runtime`, `GRANT EXECUTE TO service_role` condicional): `oak_assert_briefing_event_access` (verifica explícitamente `organizations.status = 'ACTIVE'`), `oak_resolve_briefing_recipients`, `oak_store_briefing_preview`, `oak_commit_briefing_batch` (advisory locks ordenados `NT-17` + `AuditLog BRIEFING_BATCH_SENT` sin PII/cuerpo/clave raw), `oak_claim_briefing_batch_outbox`, `oak_mark_briefing_outbox_sent`, `oak_mark_briefing_outbox_failed`, `oak_get_briefing_batch_status`, `oak_list_briefing_batches`.
- **Dominio puro TS:** [`src/modules/communications/domain/briefing-outbox.ts`](../../../src/modules/communications/domain/briefing-outbox.ts) (esquemas Zod `strictObject` alineados 1:1 con `oak-api.v1.json`, validación `detectSensitiveStringIssues` + rechazo de control chars, validación estricta de cabecera `Idempotency-Key` incluyendo DNI tras guión, builders deterministas de selección/digest, renderizado HTML escapado `< > & " '` en memoria, `BriefingDomainError`).
- **Aplicación (0 `withSystemBypassTx`):**
  - `src/modules/communications/application/list-event-communications.ts`
  - `src/modules/communications/application/preview-organizer-briefing.ts`
  - `src/modules/communications/application/send-organizer-briefing.ts`
  - `src/modules/communications/application/retry-briefing-batch.ts`
- **Infraestructura:**
  - `src/modules/communications/infrastructure/briefing-rate-limiter.ts` (`pro-read-60rpm`, `pro-write-20rpm`, `pro-briefing-send-10per5m` compartido entre `send` y `retry` reutilizando `getDefaultAuthRateLimiter()` y `hashRateLimitIdentifier()`).
  - `src/modules/communications/infrastructure/communication-outbox-repository.ts` (extensión aditiva con `createPgBriefingOutboxRepository`; sigue siendo el único archivo autorizado en `ALLOWED_BYPASS_FILES_EXACT`).
  - `src/modules/communications/infrastructure/resend-email-client.ts` (extensión aditiva con `sendBriefingEmail`, renderizado HTML escapado solo al vuelo en memoria, `RESEND_MAX_RETRIES = 0`, timeout `<= 5_000 ms`, `AbortSignal`, `sdkClient` inyectable, `sendConfirmationEmail` intacto).
- **Wiring y Route Handlers:**
  - `src/modules/communications/index.ts`
  - `src/app/api/v1/pro/events/[eventId]/communications/route.ts` (`GET`)
  - `src/app/api/v1/pro/events/[eventId]/communications/preview/route.ts` (`POST`)
  - `src/app/api/v1/pro/events/[eventId]/communications/send/route.ts` (`POST`)
  - `src/app/api/v1/pro/events/[eventId]/communications/batches/[batchId]/retry/route.ts` (`POST`)
- **Tests:**
  - `tests/unit/communications-briefing.test.ts`
  - `tests/unit/communications-briefing-routes.test.ts`
  - `tests/integration/communications-briefing.test.ts`
  - `tests/integration/db-schema-migrations.test.ts` (aditivo)
  - `tests/integration/rls-isolation.test.ts` (aditivo)

## 2. Nota de alineación de configuración (`OAK_EMAIL_FROM`)

El repositorio estandariza `OAK_EMAIL_FROM` (no `RESEND_FROM_EMAIL`) en `src/shared/env.ts`, `.env*.example`, `ADR-003`, `ENVIRONMENTS_MATRIX.md`, `P4-010` y `src/modules/communications/infrastructure/resend-email-config.ts`. `P5-011` reutiliza `resolveConfirmationEmailConfig()` fail-closed exigiendo `RESEND_API_KEY`, `OAK_EMAIL_FROM` y `NEXT_PUBLIC_APP_URL` antes de confirmar o despachar lotes.

## 3. Resultados de verificación

- `format:check`: `EXIT 0`
- `lint` (`--max-warnings=0`): `EXIT 0` (372 archivos, 0 errores, 0 warnings)
- `typecheck`: `EXIT 0`
- `test:contract`: `PASS (11/11)`
- `ops:observability-check`: `PASS (4/4)`
- `security:sca`: `PASS (high=0, critical=0, moderate=13, low=5)`
- `security:sast`: `PASS (6/6)`
- `security:secrets`: `PASS (files=812, findings=0, gitleaks=NOT_INSTALLED_IN_LOCAL_PATH)`
- `db:migrate:fresh` (`pglite-dev`, **`DEV_PRECHECK_ONLY`**): `PASS (tables=17/17, forceRls=17/17)`
- `db:migrate:previous` (`pglite-dev`, **`DEV_PRECHECK_ONLY`**): `PASS (tables=17/17, forceRls=17/17, refErrors=0)`
- `db:seed:check` (`pglite-dev`, **`DEV_PRECHECK_ONLY`**): `PASS (tables=17/17, forceRls=17/17, regCents=18650, payCents=17050)`
- `test:coverage`: `47/47` suites, `432/432` tests (`0` skips)
  - Global: `98.64%` Lines (`10666/10812`) / `95.25%` Branches (`8351/8767`)
  - Diff `src/` `P5-011`: **`99.64%` Lines (`547/549`) / `91.02%` Branches (`304/334`)**
- `vitest run --project integration --no-file-parallelism`: `21/21` suites, `97/97` tests (`0` skips)
- `corepack pnpm run build`: `EXIT 0` (las 4 rutas dinámicas compiladas)
