# Evidencia de ejecución — P4-004 (`feat/p4-004-registration-slots`)

## 1. Resumen

- **Base SHA:** `91887f236aa8f0082cb33a5b1a9d4c342c4a6fc2` (`origin/master`)
- **Rama:** `feat/p4-004-registration-slots`
- **Estado de gobernanza:** `DESARROLLO -> PEER_REVIEW` (`approvals.md` en `PENDIENTE` para `arquitecto-seguridad` y `release-guardian`)
- **Alcance entregado (dictámenes Release Guardian `57472a8e` + `0142f4dd`):**
  - `supabase/migrations/20261228000002_registration_slot_rpcs.sql` _(migración aditiva forward-only con 5 RPCs `SECURITY DEFINER`)_
  - `src/shared/contracts/registration.ts` _(`ConfirmFreeRegistrationRequestSchema`, `ConfirmFreeRegistrationRequest`)_
  - `src/modules/registration/domain/registration.ts` _(constantes TTL 15m/outbox y helpers puros de transición e `Idempotency-Key`)_
  - `src/modules/registration/domain/registration-errors.ts` _(7 fábricas de error `P4-004` y `mapSlotRpcError`)_
  - `src/modules/registration/infrastructure/registration-rate-limiter.ts` _(política `checkout-10rpm-user` y `assertRegistrationCheckoutRateLimit`)_
  - `src/modules/registration/infrastructure/registration-repository.ts` _(4 métodos opcionales en `RegistrationRepository`, implementados en `createPgRegistrationRepository` sin `admin-client`, más `releaseExpiredPendingRegistrationInTx` para workers)_
  - `src/modules/registration/application/reserve-registration-slot.ts` _(nuevo caso de uso)_
  - `src/modules/registration/application/confirm-free-registration.ts` _(nuevo caso de uso)_
  - `src/modules/registration/application/release-expired-hold.ts` _(nuevo caso de uso para hold propio)_
  - `src/modules/registration/application/cancel-registration.ts` _(nuevo caso de uso `D1-08`)_
  - `src/modules/registration/index.ts` _(`executeConfirmFreeRegistrationRoute`, `executeCancelRegistrationRoute`, delegación desde `executeCancelRegistrationDraftRoute` y exportaciones)_
  - `src/app/api/v1/registrations/[registrationId]/confirm-free/route.ts` _(nuevo Route Handler `POST`)_
  - `src/app/api/v1/registrations/[registrationId]/cancel/route.ts` _(conectado a `executeCancelRegistrationRoute`)_
  - `tests/unit/registration-slots.test.ts` _(nuevo)_
  - `tests/unit/registration-steps.test.ts` _(actualización mínima por delegación a `cancelRegistration` y código real `REGISTRATION_PAID_CANCEL_REQUIRES_REFUND`)_
  - `tests/integration/registration-slots.test.ts` _(nuevo: grants/authz, `confirm-free`, outbox `confirm:<id>`, restore de claims, `NT-04` 25x sobre `capacity_limit=1`, separación worker/self y matriz `D1-08`)_
  - `tests/integration/registration-draft.test.ts` _(actualización mínima de L842–L869 desde placeholder `P4-004` hacia matriz `D1-08` real)_
  - `tests/integration/db-schema-migrations.test.ts` _(registro de `20261228000002` en N-1 -> N)_
  - `tests/integration/rls-isolation.test.ts` _(`20261228000002`, `prosecdef = true` en los 5 RPCs y denegación de `oak_release_expired_pending_registration` para `anon`/`authenticated`/`oak_app_runtime`)_
  - `docs/agentic/packets/P4-004.md`
  - `docs/evidence/W04/P4-004/{summary.md,approvals.md,commands.txt,rollback.md}`

## 2. Garantías de seguridad e invariantes verificadas

- **Migración forward-only (`20261228000002_registration_slot_rpcs.sql`):** `SET lock_timeout = '5s'; SET statement_timeout = '30s';`. Sin cambios en `20261217000001..20261228000001` ni en `public.oak_guard_registrations_update()`.
- **Orden canónico anti-deadlock:** peek inicial sin lock -> `events` + `organizations` (`FOR SHARE OF e, o`) -> `event_modalities` (`FOR UPDATE ORDER BY id ASC`) -> `price_tiers` (`FOR SHARE OF pt`) -> `registrations` (`FOR UPDATE` + guardia `40001 OAK_CONCURRENT_MODIFICATION`) -> `payments` (`FOR UPDATE ORDER BY id ASC`, donde aplica). Compatible con `P4-003`, `P5-003` y `P5-004`.
- **Autorización y separación estricta (`SECURITY DEFINER`, `SET search_path = public, pg_temp`):**
  - Los 4 RPCs otorgados a `authenticated` (`oak_reserve_registration_slot`, `oak_confirm_free_registration`, `oak_release_own_expired_pending_registration`, `oak_cancel_registration`) **nunca** autorizan mediante `oak_is_privileged_system_scope()`. Validan `oak_actor_user_id()`, usuario activo no borrado con `platform_role = 'ATHLETE'` (`ADMIN` denegado `42501`) y `registrations.user_id = v_actor_id`.
  - `oak_release_expired_pending_registration(UUID, UUID)` está revocado de `PUBLIC`, `anon`, `authenticated` y `oak_app_runtime` (con `GRANT EXECUTE` condicional únicamente a `service_role` si existe el rol, más verificación interna `SYSTEM_COMPENSATION`).
- **Atomicidad, idempotencia y outbox (`INV-03`, `INV-06`, `INV-09`, `D1-08`):**
  - `oak_reserve_registration_slot`: `DRAFT -> PENDING_PAYMENT` solo para pago (`total_cents > 0`), TTL fijo servidor `15 minutes`, verifica `capacity_limit` y `price_tier.max_quantity`, replay idempotente en hold vigente.
  - `oak_confirm_free_registration`: firma `(UUID, UUID DEFAULT NULL)` validando `p_known_price_tier_id` bajo Lock 4 (`registrations FOR UPDATE`), guardia `40001` ante `v_reg.status <> v_peek.status`, retorno `previous_status` usado en `audit_logs` sin TOCTOU, solo `total_cents = 0` (`DRAFT` o `PENDING_PAYMENT` sin doble incremento de `reserved_count`), inserta outbox `communication_logs` (`idempotency_key = 'confirm:' || registration_id`, `REGISTRATION_CONFIRMATION`, `resend_sandbox`, `PENDING`, `confirm-es-v1.0.0`, `ON CONFLICT (idempotency_key) DO NOTHING`) **antes** de restaurar `request.jwt.claims` (con restauración en `EXCEPTION WHEN OTHERS`).
  - `oak_reserve_registration_slot`: guardia `40001` ante `v_reg.status <> v_peek.status`.
  - `oak_cancel_registration`: `DRAFT -> CANCELLED` (sin tocar cupo), `PENDING_PAYMENT -> CANCELLED` (libera cupo y cierra pagos abiertos `FAILED`), `CONFIRMED` gratuita -> `CANCELLED` (libera cupo; rechaza pagos `SUCCEEDED`/`REFUNDED` y evento `COMPLETED`), `CONFIRMED` de pago -> `409 REGISTRATION_PAID_CANCEL_REQUIRES_REFUND` (sin mutar `payments`, `registrations` ni `event_modalities`), terminales -> `409 REGISTRATION_TERMINAL_OR_INVALID_TRANSITION`.
- **Remediación `PEER_REVIEW b5b235c7` (`P1`, `P2`, `P3`):** corregidos `OR v_reg.status <> v_peek.status` (`40001`) en `oak_reserve_registration_slot` y `oak_confirm_free_registration`; `p_known_price_tier_id UUID DEFAULT NULL` + `previous_status TEXT` en `oak_confirm_free_registration` y `registration-repository.ts`; comprobación `p.status IN ('SUCCEEDED', 'REFUNDED')` en rama `CONFIRMED` gratuita de `oak_cancel_registration`.
- **Capa HTTP y `FORCE RLS`:** `0` `admin-client` / `withSystemBypassTx` en `src/modules/registration/**` y `src/app/api/**`; `domain/**` puro; `POST /confirm-free` (`checkout-10rpm-user`) y `POST /cancel` (`registration-write-20rpm`) con RBAC `ATHLETE`, anti-IDOR, CSRF `assertSameOriginMutation`, `Cache-Control: no-store`, `X-Correlation-Id` y `AuditLog` sin PII.

## 3. Métricas reales de verificación local (post-remediación `b5b235c7`)

- `corepack pnpm run format:check`: `PASS` (`All matched files use Prettier code style!`)
- `corepack pnpm run lint`: `PASS` (`exit 0`, `files=258`, `errors=0`, `warnings=0`)
- `corepack pnpm run typecheck`: `PASS` (`exit 0`)
- `corepack pnpm run test:contract`: `PASS` (`11/11`, hashes congelados `oak-api.v1.json`, `oak-events.v1.json`, `API_AND_EVENT_CONTRACTS.md` intactos)
- `corepack pnpm run security:sca`: `PASS` (`high=0`, `critical=0`, `moderate=5`, `low=1`)
- `corepack pnpm run security:sast`: `PASS` (`6/6`, `files=258`, `errors=0`, `warnings=0`)
- `corepack pnpm run security:secrets`: `PASS` (`files=651`, `findings=0`, `gitleaks=NOT_INSTALLED_IN_LOCAL_PATH`)
- `corepack pnpm run db:migrate:fresh`: `PASS` (`mode=pglite-dev`, `appliedVersions=6` incl. `20261228000002`, `tables=17/17`, `forceRls=17/17`)
- `corepack pnpm run db:migrate:previous`: `PASS` (`mode=pglite-dev`, `appliedFromPreviousVersions=["20261228000002"]`, `tables=17/17`, `forceRls=17/17`, `referentialIntegrityErrors=0`)
- `corepack pnpm run db:seed:check`: `PASS` (`mode=pglite-dev`, `datasetId=oak-seed.v1`, `tables=17/17`, `forceRls=17/17`, `regCents=18650`, `payCents=17050`, `priceTiersTotalCents=37000`, `duplicateCount=0`, `capacityViolations=0`, `nonInvalidEmails=0`)
- `corepack pnpm run test:coverage` (**unit + v8 coverage**): `PASS` (`31/31` archivos, `308/308` tests, `49.42s`)
  - **Global:** `lines=98.71%` (`6835/6924`), `statements=98.67%` (`6915/7008`), `functions=99.25%` (`1197/1206`), `branches=95.84%` (`5215/5441`)
  - **Por archivo `src/` nuevo/modificado (todos `>= 95.45%` L y B):**
    - `src/app/api/v1/registrations/[registrationId]/cancel/route.ts`: `L 4/4 (100%)`, `B 0/0 (100%)`, `F 1/1 (100%)`, `S 4/4 (100%)`
    - `src/app/api/v1/registrations/[registrationId]/confirm-free/route.ts`: `L 4/4 (100%)`, `B 0/0 (100%)`, `F 1/1 (100%)`, `S 4/4 (100%)`
    - `src/modules/registration/application/cancel-registration.ts`: `L 31/31 (100%)`, `B 21/21 (100%)`, `F 2/2 (100%)`, `S 31/31 (100%)`
    - `src/modules/registration/application/confirm-free-registration.ts`: `L 35/35 (100%)`, `B 23/23 (100%)`, `F 2/2 (100%)`, `S 35/35 (100%)`
    - `src/modules/registration/application/release-expired-hold.ts`: `L 15/15 (100%)`, `B 9/9 (100%)`, `F 1/1 (100%)`, `S 15/15 (100%)`
    - `src/modules/registration/application/reserve-registration-slot.ts`: `L 21/21 (100%)`, `B 15/15 (100%)`, `F 1/1 (100%)`, `S 21/21 (100%)`
    - `src/modules/registration/domain/registration-errors.ts`: `L 108/109 (99.08%)`, `B 125/125 (100%)`, `F 33/34 (97.05%)`, `S 108/109 (99.08%)`
    - `src/modules/registration/domain/registration.ts`: `L 108/108 (100%)`, `B 105/105 (100%)`, `F 13/13 (100%)`, `S 110/110 (100%)`
    - `src/modules/registration/index.ts`: `L 119/119 (100%)`, `B 63/66 (95.45%)`, `F 13/13 (100%)`, `S 119/119 (100%)`
    - `src/modules/registration/infrastructure/registration-rate-limiter.ts`: `L 13/13 (100%)`, `B 6/6 (100%)`, `F 5/5 (100%)`, `S 13/13 (100%)`
    - `src/modules/registration/infrastructure/registration-repository.ts`: `L 416/417 (99.76%)`, `B 249/254 (98.03%)`, `F 38/38 (100%)`, `S 418/419 (99.76%)`
    - `src/shared/contracts/registration.ts`: `L 51/51 (100%)`, `B 28/28 (100%)`, `F 25/25 (100%)`, `S 51/51 (100%)`
  - **Diff exacto sobre `src/` vs `91887f236aa8f0082cb33a5b1a9d4c342c4a6fc2`:**
    - **TOTAL DIFF:** **`lines=320/320 (100.00%)`**, **`branches=210/213 (98.59%)`** _(11 de 12 archivos en `100.00%` L y B; las 3 ramas sin cubrir en `index.ts` líneas `549,557,558` corresponden a los fallbacks `??` por defecto de `executeConfirmFreeRegistrationRoute` cuando no se pasan `overrides`)_.
- `corepack pnpm exec vitest run --project integration --no-file-parallelism`: `PASS` (`14/14` archivos, `70/70` tests, `174.27s`; primer intento sufrió `HookTimeoutError` puntual de `30s` en `beforeEach` PGlite bajo carga, re-ejecución inmediata limpia en `PASS`)
- `corepack pnpm run build`: `PASS` (Next.js 16.4.6 Turbopack; `/api/v1/registrations/[registrationId]/confirm-free` y `/api/v1/registrations/[registrationId]/cancel` compiladas como rutas dinámicas `ƒ`)

## 4. Rollback y limitaciones conocidas

- **Rollback:** ver `docs/evidence/W04/P4-004/rollback.md`.
- **Limitación conocida (`PGlite` mono-sesión):** las pruebas de migración, RPC y contienda `NT-04` (`25x` paralelas sobre `capacity_limit = 1`) corrieron sobre `@electric-sql/pglite@0.5.16` (WASM mono-sesión). La verificación multi-sesión real de locks anti-deadlock (`FOR SHARE` / `FOR UPDATE` / `40001`) bajo `G3_DB_MODE=ephemeral-pg-url` sigue siendo obligatoria en `staging`/`G6`.
- **Alcance diferido:** el barrido cron multi-usuario de holds expirados (`oak_release_expired_pending_registration` bajo `SYSTEM_COMPENSATION`), el checkout Stripe en vivo, los reembolsos de inscripciones pagadas y el despacho Resend post-COMMIT pertenecen a `P4-006`.
- **Contratos y board:** `oak-api.v1.json`, `oak-events.v1.json`, `TASK_BOARD.md`, migraciones previas `20261217000001..20261228000001` y `organizer-ops`/`/pro` no fueron modificados.
