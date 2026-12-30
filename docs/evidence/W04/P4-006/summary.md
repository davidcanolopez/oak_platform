# Evidencia de ejecución — P4-006 (`feat/p4-006-stripe-webhook`)

## 1. Resumen

- **Base SHA:** `e993b4c2d0a3ade38c62f66dc723b7da324c03ea` (`master`, `P4-005` integrada)
- **Rama:** `feat/p4-006-stripe-webhook`
- **Estado de gobernanza:** `DESARROLLO -> PEER_REVIEW` (`approvals.md` en `PENDIENTE` para `arquitecto-seguridad` y `release-guardian`)
- **Resoluciones implementadas (`DoR PASS 80335998`, `AMB-P406-01..08`, `DOC-AL04-CONFLICT`):**
  - `docs/agentic/packets/P4-006.md` _(con `base_sha`, `AMB-P406-01..08`, `DOC-AL04-CONFLICT` P2 pre-`G6` y `allowed_paths`)_
  - `supabase/migrations/20261230000001_payment_webhook_rpcs.sql` _(columna aditiva nulable `compensation_metadata JSONB DEFAULT NULL` + `CHECK` sin subconsultas de 14 claves + índice parcial `payment_webhook_events_pending_comp_idx` + 3 RPCs `SECURITY DEFINER` solo `SYSTEM_WEBHOOK`/`service_role`)_
  - `src/shared/contracts/payments.ts` _(`StripeWebhookAckResponseSchema`, `CheckoutOutcomeResponseSchema`)_
  - `src/modules/payments/domain/webhook-policy.ts` _(puerto puro `StripeWebhookGateway`, config fail-closed, sanitizador estricto `StripeSanitizedSummary` sin PII, clasificador de errores de reembolso y constructor `OperationalAlertPayload`)_
  - `src/modules/payments/domain/checkout-outcome.ts` _(política pura `evaluateCheckoutOutcome` y `normalizeOutcomeCommunicationStatus`)_
  - `src/modules/payments/domain/payment-errors.ts` _(`webhookConfigUnavailableError` `500`, `webhookSignatureInvalidError` `401`, `webhookUnprocessableError` `422`, `checkoutOutcomeNotFoundError` `404`)_
  - `src/modules/payments/infrastructure/stripe-webhook-config.ts` _(lectura env delegando `isLiveStripeKey` a `@/shared/env`)_
  - `src/modules/payments/infrastructure/stripe-webhook-gateway.ts` _(adaptador `stripe@23.1.0` HMAC `constructEvent` + `refunds.create` `timeout: 5_000`, `maxNetworkRetries: 0`, `AbortSignal`, doble `fetchFn` inyectable)_
  - `src/modules/payments/infrastructure/webhook-rate-limit.ts` _(`stripe-webhook-300rpm` + bucket separado `stripe-webhook-invalid-sig-30rpm` por IP hasheada)_
  - `src/modules/payments/infrastructure/payment-webhook-repository.ts` _(único archivo con `withSystemBypassTx` `scope: "SYSTEM_WEBHOOK"` en `payments/`)_
  - `src/modules/payments/infrastructure/payment-repository.ts` _(segregación `CheckoutOutcomeRepository` + `getCheckoutOutcome` vía `withRlsContext`, `0` bypass, `LEFT JOIN` a `events`/`organizations` y filtros explícitos `AND r.user_id = $actorUserId` y `AND c.recipient_user_id = $actorUserId AND c.communication_type = 'REGISTRATION_CONFIRMATION'`)_
  - `src/modules/payments/application/process-stripe-webhook.ts` _(`UC-PAY-03`: tope `262_144` B, config `500` + `AL-01`/`AL-06`, HMAC `401` + `AL-01`, `livemode` `422` + `AL-06`, `TX_WEBHOOK` y reembolso post-`COMMIT` Rama B)_
  - `src/modules/payments/application/get-checkout-outcome.ts` _(`UC-PAY-02`: auth non-admin, rate limit `athlete-read-60rpm`, UUID `400`, `404` uniforme, ignora query params)_
  - `src/modules/payments/index.ts` _(`executeStripeWebhookRoute`, `executeGetCheckoutOutcomeRoute` y exports)_
  - `src/app/api/webhooks/stripe/route.ts` _(Route Handler `POST`, `dynamic = "force-dynamic"`)_
  - `src/app/api/v1/registrations/[registrationId]/outcome/route.ts` _(Route Handler `GET`, `dynamic = "force-dynamic"`)_
  - `scripts/security/run-sast.ts` _(1 línea añadida en `ALLOWED_BYPASS_FILES_EXACT`: `src/modules/payments/infrastructure/payment-webhook-repository.ts`)_
  - `tests/unit/{foundation-gates,payment-webhook,checkout-outcome}.test.ts`
  - `tests/integration/{payment-webhook,checkout-outcome,db-schema-migrations,rls-isolation}.test.ts`

## 2. Métricas de verificación

- `format:check`: `PASS`
- `lint`: `PASS` (`exit=0`, `files=321`, `errors=0`, `warnings=0`)
- `typecheck`: `PASS` (`exit=0`)
- `test:contract`: `PASS` (`11/11`)
- `ops:observability-check`: `PASS` (`4/4`)
- `security:sca`: `PASS` (`high=0`, `critical=0`, `moderate=5`, `low=1`)
- `security:sast`: `PASS` (`6/6`, `files=321`, `errors=0`, `warnings=0`)
- `security:secrets`: `PASS` (`files=736`, `findings=0`, `gitleaks=NOT_INSTALLED_IN_LOCAL_PATH`)
- `db:migrate:fresh`: `PASS` (`mode=pglite-dev`, `tables=17/17`, `forceRls=17/17`)
- `db:migrate:previous`: `PASS` (`mode=pglite-dev`, `tables=17/17`, `forceRls=17/17`, `refErrors=0`)
- `db:seed:check`: `PASS` (`mode=pglite-dev`, `tables=17/17`, `forceRls=17/17`, `regCents=18650`, `payCents=17050`)
- `test:unit` (default workers): `362/363 PASS` (`tests/unit/auth-pages.test.tsx:517`, fichero P2 no modificado, alcanzó timeout de 5000ms bajo paralelismo por defecto en Windows); verificado `PASS` completo (`41/41` archivos, `368/368` tests tras añadir tests de cobertura `payment-webhook`/`checkout-outcome`) con `--maxWorkers=2 --testTimeout=15000 --coverage`
- `test:coverage` (`--maxWorkers=2 --testTimeout=15000`): `PASS`
  - **Global:** **`lines=98.72%`** (`8883/8998`), **`statements=98.69%`** (`9031/9150`), **`functions=99.02%`** (`1622/1638`), **`branches=95.58%`** (`6957/7278`)
  - **Diff `src/` (`P4-006`, 14 archivos):** **`lines=435/441 (98.64%)`**, **`branches=358/380 (94.21%)`**, **`functions=81/84 (96.43%)`**
  - **`src/modules/payments/domain/**`:** **`100.00% L / 100.00% B / 100.00% F`** en los 4 archivos (`webhook-policy.ts`, `checkout-outcome.ts`, `payment-errors.ts`, `payments.ts`)
- `corepack pnpm exec vitest run --project integration --no-file-parallelism`: `PASS` (`18/18` archivos, `85/85` tests, `298.92s`)
- `corepack pnpm run build`: `PASS` (`ƒ /api/webhooks/stripe` y `ƒ /api/v1/registrations/[registrationId]/outcome`)

## 3. Riesgos residuales y conflictos registrados

- **`DOC-AL04-CONFLICT` (`P2` pre-`G6`):** `docs/security/THREAT_MODEL.md:111` asigna `AL-04` a errores `5xx`/`/api/health`, mientras `docs/architecture/contracts/oak-events.v1.json:56,851` asigna `AL-04` a `LATE_SETTLEMENT_CONFLICT`. `P4-006` sigue `oak-events.v1.json` según `DoR 80335998` sin alterar ninguno de los documentos congelados.
- **PGlite mono-sesión:** la concurrencia `20x` y los locks canónicos se verifican en `@electric-sql/pglite@0.5.16`; la validación multi-sesión real bajo `G3_DB_MODE=ephemeral-pg-url` sigue siendo obligatoria en `staging`/`G6`.
- **Stripe real:** `0` llamadas reales a Stripe en CI/tests; firma HMAC real con SDK `stripe@23.1.0` y `refunds.create` probado mediante `fetchFn` inyectable.
- **`gitleaks`:** no disponible en el `PATH` local; `secretlint` + escáner OAK ejecutaron con `0` hallazgos.
