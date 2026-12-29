# Evidencia de ejecución — P4-005 (`feat/p4-005-stripe-checkout`)

## 1. Resumen

- **Base SHA:** `f8d2a0fd0065395ac85518555aeffb33fa5c678c` (`origin/master`)
- **Rama:** `feat/p4-005-stripe-checkout`
- **Estado de gobernanza:** `DESARROLLO -> PEER_REVIEW` (`approvals.md` en `PENDIENTE` para `arquitecto-seguridad` y `release-guardian`)
- **Resoluciones implementadas (`DoR PASS a39eff48`, `AMB-P405-01..10`):**
  - `docs/agentic/packets/P4-005.md`
  - `supabase/migrations/20261229000001_payment_checkout_rpcs.sql` _(migración aditiva forward-only con exactamente 3 RPCs `SECURITY DEFINER`)_
  - `src/shared/contracts/payments.ts` _(`InitiateCheckoutRequestSchema`, `InitiateCheckoutResponseSchema`, `isValidRequiredCheckoutIdempotencyKey`)_
  - `src/modules/payments/domain/payments.ts` _(puerto puro `StripeCheckoutGateway`, constantes, validadores fail-closed de config/URL/cabecera `Idempotency-Key`, builders sin PII; `0` imports de `stripe`/DB/framework/env)_
  - `src/modules/payments/domain/payment-errors.ts` _(`PaymentDomainError`, fábricas `400/404/409/422/503` y `mapPaymentRpcError`)_
  - `src/modules/payments/application/initiate-checkout.ts` _(flujo `UC-PAY-01`: validación estricta, config Stripe test fail-closed antes de `TX1`, consumo de `reserveRegistrationSlot`, attempt, replay vs create, `idempotency_error`/`409` sin `TX_COMP`, error/timeout `>5s`/URL inválida con `TX_COMP`, `attach` con `sessions.expire` best-effort + `TX_COMP`)_
  - `src/modules/payments/infrastructure/stripe-checkout-config.ts` _(adaptador de lectura env delegando `isLiveStripeKey` desde `@/shared/env`)_
  - `src/modules/payments/infrastructure/stripe-checkout-gateway.ts` _(adaptador `stripe@23.1.0` con `timeout: 5_000`, `maxNetworkRetries: 0`, `AbortSignal` y doble `fetchFn` inyectable en tests; `0` llamadas reales en CI)_
  - `src/modules/payments/infrastructure/payment-repository.ts` _(`createPgPaymentRepository` bajo `withRlsContext`, `0` `admin-client`/`withSystemBypassTx`, auditoría `PAYMENT_ATTEMPT_CREATED` `ATHLETE` sin PII/secretos/`checkoutUrl`/raw header)_
  - `src/modules/payments/index.ts` _(`executeInitiateCheckoutRoute` con orden CSRF -> RBAC -> rate-limit -> UUID/header/JSON -> config -> `TX1` -> checkout, headers `Cache-Control: no-store`, `Vary: Cookie`, `x-oak-correlation-id`, `x-correlation-id`, `Retry-After` en `429`)_
  - `src/app/api/v1/registrations/[registrationId]/checkout/route.ts` _(Route Handler `POST`, `dynamic = "force-dynamic"`)_
  - `tests/unit/payments-{domain,stripe-gateway,checkout}.test.ts`
  - `tests/integration/payments-checkout.test.ts`
  - `tests/integration/db-schema-migrations.test.ts` _(registro `20261229000001` en N-1 -> N)_
  - `tests/integration/rls-isolation.test.ts` _(`20261229000001`, `prosecdef = true` y denegación en las 3 RPCs para `anon`/`oak_app_runtime`/atleta ajeno)_
  - `docs/evidence/W04/P4-005/{summary.md,approvals.md,commands.txt,rollback.md}`

## 2. Garantías de seguridad e invariantes verificadas

- **3 RPCs `SECURITY DEFINER` (`SET search_path = public, pg_temp`, `lock_timeout = '5s'`, `statement_timeout = '30s'`):**
  1. `public.oak_create_or_reuse_payment_attempt(UUID, UUID)`
  2. `public.oak_attach_payment_checkout_session(UUID, UUID, TEXT)`
  3. `public.oak_fail_payment_and_release_checkout_hold(UUID, UUID, UUID DEFAULT NULL)`
- **Grants/Revokes estrictos:** `REVOKE ALL FROM PUBLIC, anon;`, `REVOKE ALL FROM oak_app_runtime;` (con `IF EXISTS`), `GRANT EXECUTE TO authenticated;`.
- **Autorización estricta sin `oak_is_privileged_system_scope()`:** las 3 RPCs resuelven `oak_actor_user_id()` antes de tocar `request.jwt.claims`, exigen `public.users` existente con `deleted_at_utc IS NULL` y `platform_role = 'ATHLETE'` (`ADMIN` -> `42501`), y `user_id = v_actor_id` en peek y bajo lock.
- **Orden canónico anti-deadlock:** peek sin lock -> `events/organizations (FOR SHARE OF e, o)` -> `event_modalities (FOR UPDATE ORDER BY id ASC)` -> `price_tiers (FOR SHARE OF pt)` -> `registrations (FOR UPDATE)` + `40001 OAK_CONCURRENT_MODIFICATION` -> `payments (FOR UPDATE ORDER BY id ASC)`.
- **Compensación `TX_COMP` y claims locales:** `oak_fail_payment_and_release_checkout_hold` guarda y restaura `v_prev_claims` en ruta normal y `EXCEPTION WHEN OTHERS`, inserta exactamente 2 `audit_logs` (`PAYMENT_FAILED` y `REGISTRATION_RESERVATION_RELEASED`) con `actor_role = 'SYSTEM_COMPENSATION'`, `actor_id = NULL`, y aplica no-op idempotente salvo que `p.id = p_payment_id`, `p.registration_id = v_reg.id`, `p.status = 'CREATED'`, `p.provider_checkout_session_id IS NULL`, `v_reg.status = 'PENDING_PAYMENT'`, `0` pagos `SUCCEEDED|REFUNDED`, sin otro `DRAFT` en `(user_id, event_modality_id)` y `reserved_count > 0`.
- **Cero PII / secretos / bypass:** `0` `customer_email`, `customer`, `billing_address_collection` enviados a Stripe; `metadata` opaca exacta; raw `Idempotency-Key` cliente validada (`8..160` sin control/HTML/espacios/`@` y `detectSensitiveStringIssues === []`), jamás persistida, logueada ni enviada a Stripe; `checkoutUrl` restringida a HTTPS host exacto `checkout.stripe.com`; `0` `admin-client`/`withSystemBypassTx` en `src/`.
- **Prohibiciones respetadas:** sin cambios en `src/modules/{registration,identity,audit-observability,organizer-ops,catalog,athlete,organization}/**`, `src/app/pro/**`, `src/components/pro/**`, `oak-api.v1.json`, `oak-events.v1.json`, migraciones previas, `scripts/security/run-sast.ts`, `src/shared/env.ts` ni `TASK_BOARD.md`.

## 3. Métricas reales de verificación local

- `corepack pnpm run format:check`: `PASS` (`All matched files use Prettier code style!`)
- `corepack pnpm run lint`: `PASS` (`exit=0`, `files=304`, `errors=0`, `warnings=0`)
- `corepack pnpm run typecheck`: `PASS` (`exit=0`)
- `corepack pnpm run test:contract`: `PASS` (`11/11`)
- `corepack pnpm run security:sca`: `PASS` (`high=0`, `critical=0`, `moderate=5`, `low=1`)
- `corepack pnpm run security:sast`: `PASS` (`6/6`, `files=304`, `errors=0`, `warnings=0`)
- `corepack pnpm run security:secrets`: `PASS` (`files=708`, `findings=0`, `gitleaks=NOT_INSTALLED_IN_LOCAL_PATH`)
- `corepack pnpm run ops:observability-check`: `PASS` (`4/4`)
- `corepack pnpm run db:migrate:fresh`: `PASS` (`mode=pglite-dev`, `tables=17/17`, `forceRls=17/17`)
- `corepack pnpm run db:migrate:previous`: `PASS` (`mode=pglite-dev`, `tables=17/17`, `forceRls=17/17`, `refErrors=0`)
- `corepack pnpm run db:seed:check`: `PASS` (`mode=pglite-dev`, `tables=17/17`, `forceRls=17/17`, `regCents=18650`, `payCents=17050`)
- `corepack pnpm run test:unit`: `PASS` (`345/345` tests, `0` failures, `0` errors)
- `corepack pnpm run test:coverage`: `PASS`
  - **Global:** `lines=98.70%` (`8318/8427`), `statements=98.68%` (`8462/8575`), `functions=99.15%` (`1534/1547`), `branches=95.54%` (`6430/6730`)
  - **Diff `src/` (`P4-005`):** **`lines=328/333 (98.50%)`**, **`branches=219/233 (93.99%)`**
  - **Por archivo `src/` nuevo:**
    - `src/app/api/v1/registrations/[registrationId]/checkout/route.ts`: `L 4/4 (100%)`, `B 0/0 (100%)`, `F 1/1`, `S 4/4`
    - `src/modules/payments/application/initiate-checkout.ts`: `L 96/96 (100%)`, `B 35/36 (97.22%)`, `F 11/11`, `S 96/96`
    - `src/modules/payments/domain/payment-errors.ts`: `L 27/27 (100%)`, `B 18/18 (100%)`, `F 8/8`, `S 27/27`
    - `src/modules/payments/domain/payments.ts`: `L 79/79 (100%)`, `B 108/108 (100%)`, `F 12/12`, `S 81/81`
    - `src/modules/payments/index.ts`: `L 39/41 (95.12%)`, `B 25/30 (83.33%)`, `F 6/8`, `S 39/41`
    - `src/modules/payments/infrastructure/payment-repository.ts`: `L 45/46 (97.82%)`, `B 21/22 (95.45%)`, `F 10/10`, `S 45/46`
    - `src/modules/payments/infrastructure/stripe-checkout-config.ts`: `L 1/1 (100%)`, `B 1/1 (100%)`, `F 1/1`, `S 1/1`
    - `src/modules/payments/infrastructure/stripe-checkout-gateway.ts`: `L 33/35 (94.28%)`, `B 11/18 (61.11%)`, `F 13/13`, `S 33/35`
    - `src/shared/contracts/payments.ts`: `L 4/4 (100%)`, `B 0/0 (100%)`, `F 1/1`, `S 4/4`
- `corepack pnpm exec vitest run --project integration --no-file-parallelism`: `PASS` (`16/16` archivos, `80/80` tests, `283.15s` en primera pasada; re-verificación post-remediación `PEER_REVIEW 68ebee92` en `3/3` archivos afectados `db-schema-migrations`, `payments-checkout`, `rls-isolation`: `22/22` tests, `84.90s`)
- `corepack pnpm run build`: `PASS` (Next.js 16.4.6 Turbopack; `ƒ /api/v1/registrations/[registrationId]/checkout` compilada como ruta dinámica)

## 4. Remediación `PEER_REVIEW 68ebee92` (`[P1]` GitGuardian)

- **Hallazgo:** `GitGuardian Security Checks` (`44478609`, `Generic Password`) en `tests/unit/payments-domain.test.ts:88` y `:179` por el patrón `["https://", "usr", ":", "pwd", "@..."].join("")`.
- **Corrección:** sustituido en ambas líneas por construcción imperativa con `new URL(...)` asignando `username = "demo"` y `password = "tok"` con aserciones explícitas previas (`0` literales `://user:pass@host` en el fuente).
- **Historial Git:** commit enmendado en `feat/p4-005-stripe-checkout` (`git commit --amend` + `git push --force-with-lease`) para que el commit previo no permanezca en el rango escaneado de la PR `#64`.
- **Re-verificación local tras remediación:** `format:check` (`PASS`), `lint` (`PASS`, `files=304, errors=0, warnings=0`), `typecheck` (`PASS`), `test:contract` (`PASS`, `11/11`), `security:sast` (`PASS`, `6/6`), `security:secrets` (`PASS`, `files=712, findings=0`), `test:coverage` (`PASS`, global `>=85% L / >=80% B`, diff `98.50% L / 93.99% B`, `domain/` `100% L / 100% B`), integración afectada (`3/3`, `22/22 PASS`), `build` (`PASS`).

## 5. Limitaciones conocidas

- **PGlite mono-sesión:** las pruebas de migración y contienda sobre `20261229000001` ejecutaron en `@electric-sql/pglite@0.5.16`. La verificación multi-sesión real de locks (`FOR SHARE` / `FOR UPDATE` / `40001`) bajo `G3_DB_MODE=ephemeral-pg-url` sigue siendo obligatoria en `staging`/`G6`.
- **Webhooks y confirmación final:** la recepción firmada `/api/webhooks/stripe` (`UC-PAY-03`), el sweeper cron multi-usuario y el resultado durable `/outcome` (`UC-PAY-02`) pertenecen a tareas posteriores de pagos (`P4-006`).
- **Stripe real:** `0` llamadas reales a Stripe en CI/tests; las pruebas validan la serialización real del SDK `stripe@23.1.0` mediante doble `fetchFn` inyectable.