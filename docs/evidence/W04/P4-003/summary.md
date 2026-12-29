# Evidencia de ejecución — P4-003 (`feat/p4-003-pricing-engine`)

## 1. Resumen

- **Base SHA:** `8e72eed780cbd762252e98866876cd76915dbd71` (`origin/master`)
- **Rama:** `feat/p4-003-pricing-engine`
- **Estado de gobernanza:** `DESARROLLO -> PEER_REVIEW` (`approvals.md` en `PENDIENTE` para `arquitecto-seguridad` y `release-guardian`)
- **Alcance entregado (`AMB-P403-01` — dictamen `57472a8e`):**
  - `supabase/migrations/20261228000001_active_price_tier_rpc.sql` *(migración aditiva forward-only)*
  - `src/shared/contracts/registration.ts` *(suma segura explícita en `MoneyEurCentsBreakdownSchema`)*
  - `src/modules/registration/domain/pricing.ts` *(calculadora pura `INV-04`, `NT-07`)*
  - `src/modules/registration/domain/registration-errors.ts` *(mapeo `40001 OAK_CONCURRENT_MODIFICATION -> 409 CONFLICT`)*
  - `src/modules/registration/application/recalculate-draft-pricing.ts` *(`recalculateDraftPricing` / `refreshDraftPricing` sin endpoint REST nuevo)*
  - `src/modules/registration/infrastructure/registration-repository.ts` *(`selectActivePriceTier` vía `public.oak_select_active_price_tier($1::uuid)` + `refreshDraftPricing` single-tx)*
  - `src/modules/registration/index.ts` *(re-exportación pública de helpers y `recalculateDraftPricing` / `refreshDraftPricing`)*
  - `tests/integration/db-schema-migrations.test.ts` *(`20261228000001` en N-1 -> N e idempotencia)*
  - `tests/integration/rls-isolation.test.ts` *(`20261228000001` + `prosecdef: true` de `oak_select_active_price_tier`)*
  - `tests/unit/registration-pricing.test.ts` *(nuevo)*
  - `tests/integration/registration-pricing.test.ts` *(nuevo)*
  - `tests/unit/registration-repository.test.ts` *(autorizado: selector mock `oak_select_active_price_tier` + 4 filas mock conformes a `INV-04`)*
  - `tests/integration/registration-draft.test.ts` *(autorizado: setup `withSystemBypassTx` L1305–L1312 relativo a `timezone('utc', now())`)*
  - `docs/agentic/packets/P4-003.md`
  - `docs/evidence/W04/P4-003/{summary.md,approvals.md,commands.txt,rollback.md}`

## 2. Garantías de seguridad e invariantes verificadas

- **Migración forward-only (`20261228000001_active_price_tier_rpc.sql`):** `SET lock_timeout = '5s'; SET statement_timeout = '30s';`. Sin cambios en `20261217000001`, `20261219000001`, `20261220000001`, `20261227000001` ni `public.oak_guard_registrations_update()`.
- **`public.oak_select_active_price_tier(UUID)`:** `STABLE`, `SECURITY DEFINER`, `SET search_path = public, pg_temp`, reloj UTC servidor (`timezone('utc', now())`), sin `p_now_utc`, `0` PII y `0` filas individuales (solo conteos agregados `active_count` / `remaining_quantity`). Bloquea `NULL` (`22023`), sin `sub` (`42501 OAK_UNAUTHORIZED`), usuario inexistente/borrado/`ADMIN` (`42501 OAK_FORBIDDEN`), `anon` y `oak_app_runtime` (`permission denied`). Aislado por `public.oak_can_read_event(em.event_id)` (0 filas para eventos `DRAFT` ajenos). Filtra `currency = 'EUR'`, ventana inclusiva y `COUNT(PENDING_PAYMENT|CONFIRMED) < max_quantity` (`DRAFT`, `CANCELLED` y `REFUNDED` no consumen cupo).
- **`public.oak_change_draft_modality(UUID, UUID)`:** firma de 2 argumentos y `RETURNS TABLE` idénticos; `draft-modality-rpc.test.ts` `6/6 PASS`. Adopta orden canónico anti-deadlock: peek inicial sin lock -> `events/organizations (FOR SHARE)` -> `event_modalities (FOR SHARE, ORDER BY id ASC)` -> `price_tiers (FOR SHARE OF pt)` con `max_quantity` -> `registrations (FOR UPDATE)` con re-verificación de `event_id`/`event_modality_id` (`40001 OAK_CONCURRENT_MODIFICATION`). Mantiene save/restore de `request.jwt.claims` en ruta normal y `EXCEPTION WHEN OTHERS`.
- **TS / `FORCE RLS`:** `0` `admin-client` y `0` `withSystemBypassTx` en `src/**` de `registration`. `selectActivePriceTier` delega siempre en `public.oak_select_active_price_tier($1::uuid)` dentro de `withRlsContext('authenticated', actor.userId)`. `POST /review` mantiene `409 PRICE_TIER_CHANGED` sin re-cotizar silenciosamente. `recalculateDraftPricing` (`refreshDraftPricing`) actualiza el snapshot solo bajo llamada explícita reutilizando `oak_change_draft_modality(registrationId, currentModalityId)`.

## 3. Métricas reales de verificación local

- `corepack pnpm install --frozen-lockfile --prefer-offline`: `PASS` (`exit 0`, `+976` paquetes)
- `format:check`: `PASS` (`All matched files use Prettier code style!`)
- `lint`: `PASS` (`exit 0`, `0` errores, `0` warnings)
- `typecheck`: `PASS` (`exit 0`)
- `test:contract`: `PASS` (`11/11`)
- `security:sca`: `PASS` (`high=0, critical=0, moderate=5, low=1`)
- `security:sast`: `PASS` (`6/6`, `files=248`, `errors=0`, `warnings=0`)
- `security:secrets`: `PASS` (`files=629`, `findings=0`, `gitleaks=NOT_INSTALLED_IN_LOCAL_PATH`)
- `db:migrate:fresh`: `PASS` (`mode=pglite-dev`, `tables=17/17`, `forceRls=17/17`)
- `db:migrate:previous`: `PASS` (`mode=pglite-dev`, `tables=17/17`, `forceRls=17/17`, `refErrors=0`)
- `db:seed:check`: `PASS` (`mode=pglite-dev`, `tables=17/17`, `forceRls=17/17`, `regCents=18650`, `payCents=17050`)
- `test:unit`: `PASS` (`29/29` archivos, `294/294` tests)
- `test:coverage` (**global**): `PASS` — `lines=98.81%` (`6345/6421`), `statements=98.76%` (`6423/6503`), `functions=99.39%` (`1146/1153`), `branches=95.80%` (`4914/5129`)
- `test:coverage` (**diff exacto sobre `src/` vs `8e72eed780cbd762252e98866876cd76915dbd71`**):
  - **TOTAL DIFF:** **`lines=152/152 (100.00%)`**, **`branches=109/109 (100.00%)`**
  - `src/modules/registration/domain/pricing.ts`: `L 62/62 (100.00%)`, `B 60/60 (100.00%)`, `F 100%`, `S 100%`
  - `src/modules/registration/application/recalculate-draft-pricing.ts`: `L 36/36 (100.00%)`, `B 17/17 (100.00%)`
  - `src/modules/registration/domain/registration-errors.ts`: `L 3/3 (100.00%)`, `B 4/4 (100.00%)`
  - `src/modules/registration/infrastructure/registration-repository.ts`: `L 50/50 (100.00%)`, `B 23/23 (100.00%)`
  - `src/shared/contracts/registration.ts`: `L 1/1 (100.00%)`, `B 5/5 (100.00%)`
  - `src/modules/registration/index.ts`: `L 0/0 (100.00%)`, `B 0/0 (100.00%)`
- `corepack pnpm exec vitest run --project integration --no-file-parallelism --reporter=default`: `PASS` (`12/12` archivos, `62/62` tests, `183.73s`; incluye `registration-pricing`, `registration-draft`, `draft-modality-rpc`, `db-schema-migrations`, `rls-isolation`)
- `build`: `PASS` (`next build` Next.js 16.4.6 Turbopack)

## 4. Rollback y limitaciones conocidas

- **Rollback:** ver `docs/evidence/W04/P4-003/rollback.md`.
- **Limitación conocida:** las pruebas de migración y RPC corrieron sobre `@electric-sql/pglite@0.5.16` (WASM mono-sesión); la validación multi-conexión real de locks anti-deadlock (`FOR SHARE` / `FOR UPDATE` en `G3_DB_MODE=ephemeral-pg-url`) permanece obligatoria en `staging`/`G6`.
- **Contratos y board:** `oak-api.v1.json`, `oak-events.v1.json` y `TASK_BOARD.md` no fueron modificados.