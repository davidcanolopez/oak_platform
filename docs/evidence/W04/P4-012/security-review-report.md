# Informe de Auditoría de Seguridad y No Funcionales — P4-012 (`G5 parcial`)

- **Snapshot evaluado (`AMB-P412-01`):** `master @ cbb14c1ddc39836ec6718075b648c1677f6d8282`
- **Rama documental:** `audit/p4-012-payment-security-review` (`0` cambios en código, SQL, lockfile ni contratos)
- **Auditor:** `arquitecto-seguridad` | **Fecha UTC:** `2026-12-31`
- **Runtime:** `Node v24.16.0`, `pnpm 10.34.9`, `@electric-sql/pglite@0.5.16` (PG WASM mono-sesión), `Next.js 16.4.6` (Turbopack)
- **Veredicto técnico propuesto (fail-closed):** **`NO-GO`** *(único disparador bloqueante: `security:sca` fresco `exit 1` con **`high=5, critical=0`** en `devDependencies`)*

---

## 1. Alcance exacto y exclusiones (`AMB-P412-01`)

PRs fusionados incluidos en el snapshot `master @ cbb14c1ddc39836ec6718075b648c1677f6d8282`:

| Tarea | PR | Merge SHA | Superficie auditada |
| --- | --- | --- | --- |
| `P4-005` | `#64` | `e993b4c2d0a3ade38c62f66dc723b7da324c03ea` | Checkout Stripe test, `Idempotency-Key`, `TX_COMP`, `20261229000001_payment_checkout_rpcs.sql` |
| `P4-006` | `#66` | `6c6ddd2b90fba2db4ddb3ff58178563c95934222` | Webhook HMAC Stripe (`POST /api/webhooks/stripe`), Rama A/B, `charge.refunded`, `GET /outcome`, `20261230000001_payment_webhook_rpcs.sql` |
| `P4-008` | `#67` | `942f54aa54084951c40cef1876ef2a9f782d3db7` | Wizard 4 etapas, guarda local `isSafeStripeCheckoutUrl` (`registration-client.ts:196-217`), `0` inputs tarjeta/DNI |
| `P5-007` | `#68` | `3f24e9d00f7e8b8cdd0651d06cb85cc6271db67a` | Roster paginado `/api/v1/pro/events/{eventId}/participants`, `withRlsContext`, `<= 50`, `0` `JOIN public.users` |
| `P4-010` | `#69` | `cbb14c1ddc39836ec6718075b648c1677f6d8282` | Outbox confirmación correo, `20261231000001_communication_outbox_rpcs.sql`, `resend-email-client.ts` |

**Explícitamente FUERA del snapshot `cbb14c1d`:**

- **`P4-009` (`/inscripciones/[eventId]/resultado/page.tsx`):** confirmado ausente (`Test-Path = False`, ausente en ruta map de `next build`).
- **`P5-008` (`/api/v1/pro/events/[eventId]/participants/export/route.ts` / `SafeCsvCell`):** confirmado ausente (`Test-Path = False`).
- **`uploadEventMedia` (`P5-002` diferido), exportación/anonimización RGPD (`P7-007`) y lookup soporte `ADMIN` (`P7-005`):** confirmados ausentes en `src/**`.

---

## 2. Resumen de hallazgos por severidad (`P0`..`P3`)

| ID | Severidad | Ámbito | Ubicación exacta / Evidencia | Impacto y remediación requerida |
| --- | --- | --- | --- | --- |
| **`SCA-HIGH-20261231`** | **`HIGH` (Bloqueante `NO-GO` por `AMB-P412-03` y `G5`)** | Dependencias (`devDependencies`) | `pnpm-lock.yaml` (`69ac4ee`, sin cambios desde `P3-MNT-03`); `reports/security/sca-audit.json` (`2026-12-31T07:52:08.597Z`) | `5` advisories **`HIGH`** dev-only publicados la noche `2026-12-30/31` en el feed npm vivo (`ws@8.23.0` x4 vía `@lhci/cli`, `js-yaml@4.3.2` x1 vía `eslint`) sobre **`cbb14c1d`**. **`0` en `--prod` (`high=0, critical=0`).** Remediación activa en curso: **`SEC-SCA-01` (`chore/sca-remediation`, DoR `69465e59`)**; la certificación `security:sca = PASS` post-parche recaerá en `SEC-SCA-01` y en `P4-014`/`G5`. |
| **`DOC-AL04-CONFLICT`** | **`P2` pre-`G6`** | Documental / Alertas (`AMB-P412-02`) | `docs/security/THREAT_MODEL.md:111` vs `docs/architecture/contracts/oak-events.v1.json:56,851` | Conflicto normativo: `THREAT_MODEL.md:111` define `AL-04` como `5xx > 2%` / caída `/api/health`, mientras `oak-events.v1.json:56,851` y `process-stripe-webhook.ts:198-215,285-300` asignan `AL-04` a `LATE_SETTLEMENT_CONFLICT`. Sin editar ninguno de los dos documentos congelados. Remediación pre-`G6`: micro-enmienda aprobada asignando ID único (p. ej. `AL-07`) a `LATE_SETTLEMENT_CONFLICT` o actualizando `THREAT_MODEL.md`. |
| **`AMB-P412-05`** | **`P2` pre-`G6`** *(escala a **`P1`** si staging/prod es multi-réplica o sin trusted proxy)* | Rate limiting & IP (`TM-11`) | `src/modules/identity/infrastructure/rate-limiter.ts:42-61,63-128`; `src/modules/payments/infrastructure/webhook-rate-limit.ts:1-52`; `src/modules/{athlete,catalog,registration}/infrastructure/*-rate-limiter.ts` | (1) `extractClientIp` (`:47-60`) confía en el primer hop de `x-forwarded-for` (controlable por cliente si el proxy no sobrescribe/elimina) con fallback `x-real-ip` y `"127.0.0.1"` compartido (riesgo de denegación entre usuarios si faltan cabeceras). (2) `createInMemoryRateLimiter` (`:63-128`) es un `Map` por proceso con `maxEntries=10_000` y expulsión **FIFO** (`:80-85`): rotando `X-Forwarded-For` un atacante puede evadir límites IP o expulsar buckets activos incluso en instancia única, y en multi-réplica cada réplica mantiene su propio contador. **Mitigaciones hoy:** pre-staging mono-instancia, HMAC `stripe-signature` obligatorio, anti-enumeración `TM-07` y límites por `userId` en checkout/`/pro`. **Remediación pre-`G6`:** leer IP real solo desde cabecera de proxy de confianza o índice right-to-left con `TRUSTED_PROXY_HOPS` + store distribuido compartido (Redis/Upstash/WAF edge). |
| **`SEC-HDR-CSP-HSTS`** | **`P2` pre-`G5`/`G6`** | Cabeceras HTTP (`TM-09`) | `next.config.ts:3-8` | Existen `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy` y `poweredByHeader: false`, pero **faltan `Content-Security-Policy` (CSP) y `Strict-Transport-Security` (HSTS)**. Exigible antes de `DAST`/`G5` y despliegue `staging`/`G6`. |
| **`DEF-P5-003-01`** | **`P2` pre-`G7`** *(heredado)* | Integridad UX/API | `src/modules/organizer-ops/infrastructure/organizer-events-repository.ts:961-975,1003-1019` | Reconfirmado intacto en `cbb14c1d`: la fase 1 de renombrado solo usa nombre/etiqueta temporal cuando `survivingOldModNames.has(modUpdate.input.name)` / `survivingOldTierLabels.has(...)`. Un renombre en cadena (`A->B, B->C` con `C` nuevo y `A` antes de `B`) produce `23505 -> 409 CONFLICT` con rollback atómico (sin corrupción). Owner recomendado: `backend-datos`. |
| **`DEF-P5-004-01`** | **`P2` pre-`G7`** *(heredado)* | Privacidad / AuditLog | `src/modules/organizer-ops/infrastructure/organizer-events-repository.ts:368-398,1880,1915-1930` | Reconfirmado intacto en `cbb14c1d`: `insertEventAuditLog` solo ejecuta `assertAuditMetadataSafe(input.metadataSafe)` (`:386`) y **no aplica `detectSensitiveStringIssues` (`scrubber.ts:216-246`) sobre `audit_logs.reason`** en `cancelEvent`. Contraste verificado: `src/modules/registration/infrastructure/registration-repository.ts:410-425` solo pasa razones constantes predefinidas. Owner recomendado: `backend-datos`. |
| **`AUD-RAMA-B-MANUAL`** | **`P3`** *(nuevo `P4-012`)* | Trazabilidad | `supabase/migrations/20261230000001_payment_webhook_rpcs.sql:1139-1208` | `oak_record_webhook_compensation_failure` actualiza `compensation_metadata` (`MANUAL_INTERVENTION_REQUIRED` o `REFUND_PENDING` + `refundAttemptCount`) y la app emite alerta estructurada `AL-04`, pero no inserta fila inmutable en `audit_logs` cuando falla el reembolso automático de Rama B. Recomendado añadir `AuditLog` en futuro hardening. |
| **`RL-STORE-SPLIT`** | **`P3`** *(nuevo `P4-012`)* | Rate limiting | `src/modules/{athlete,catalog,registration}/infrastructure/*-rate-limiter.ts` | `athlete-read-60rpm` se instancia en 3 `Map` independientes, otorgando un cupo efectivo de `180 rpm` al mismo `userId` repartido entre módulos. Se resolverá automáticamente al unificar el store compartido pre-`G6`. |
| **`DEF-P406-NEG-REFUND`** | **`P3`** *(nuevo `P4-012`)* | Defensa en profundidad SQL | `supabase/migrations/20261230000001_payment_webhook_rpcs.sql:907-927,989-1007` | Si un evento `charge.refunded` llegara con `p_amount_refunded_cents < 0` (ya filtrado por `readSafeInteger` en Node `:256-261`), en SQL caería en `< expected` (`IGNORED_OUT_OF_ORDER`, `200`, sin mutación) en lugar de `FAILED` (`422`). Sin riesgo explotable actual; añadir `< 0` explícito en futura migración. |

---

## 3. Análisis SCA completo y evolución del feed npm (`AMB-P412-03`)

**Lockfile inalterado desde `P3-MNT-03` (`69ac4ee`):** `git log -n 5 -- package.json pnpm-lock.yaml` confirma cero cambios de dependencias durante `P4-005`, `P4-006`, `P4-008`, `P5-007` y `P4-010`. La variación se debe exclusivamente a **nuevos advisories publicados en el feed npm vivo**:

| Momento UTC | Fuente | `critical` | `high` | `moderate` | `low` | Resultado |
| --- | --- | --- | --- | --- | --- | --- |
| `2026-12-27`..`2026-12-30` mañana | `P3-MNT-03`, `P4-005`, `P4-006` | `0` | `0` | `5` (`3` únicos) | `1` (`1` único) | `PASS` |
| `2026-12-30T22:05:13Z` | `CI Baseline` run `52849364409` (`cbb14c1d`) | `0` | `0` | `6` | `1` | `PASS` |
| **`2026-12-31T07:52:08.597Z`** | **`P4-012` fresco (`cbb14c1d`, árbol total `1190` deps)** | **`0`** | **`5`** | **`13` (`10` únicos)** | **`5` (`4` únicos)** | **`FAIL (exit 1)` -> `NO-GO`** |
| `2026-12-31T07:53:41Z` | `P4-012` fresco (`pnpm audit --prod --json`) | `0` | **`0`** | `7` (`7` únicos) | `4` (`4` únicos) | Build-time `@sentry/bundler-plugins` |

### 3.1 Catálogo completo de advisories (`19` pares únicos advisory/paquete)

#### Severidad `HIGH` (`5` — BLOQUEANTES `NO-GO`, todas en `devDependencies`, `0` en `--prod`)

| GHSA | Paquete | Parche | Ruta (`pnpm audit`) | Ámbito | Remediación / Fecha límite |
| --- | --- | --- | --- | --- | --- |
| `GHSA-rx28-c24h-x234` | `ws@8.23.0` | `>=8.23.2` | `.>@lhci/cli>lighthouse>puppeteer-core>ws` | `devDep` | `SEC-SCA-01` (`chore/sca-remediation`, en curso) |
| `GHSA-w7p6-25gg-jppr` | `ws@8.23.0` | `>=8.23.2` | `.>@lhci/cli>lighthouse>puppeteer-core>ws` | `devDep` | `SEC-SCA-01` (`chore/sca-remediation`, en curso) |
| `GHSA-8862-65x6-997w` | `ws@8.23.0` | `>=8.23.4` | `.>@lhci/cli>lighthouse>puppeteer-core>ws` | `devDep` | `SEC-SCA-01` (`chore/sca-remediation`, en curso) |
| `GHSA-25qv-j4h4-x525` | `ws@8.23.0` | `>=8.23.4` | `.>@lhci/cli>lighthouse>puppeteer-core>ws` | `devDep` | `SEC-SCA-01` (`chore/sca-remediation`, en curso) |
| `GHSA-2xrw-5p2q-h55j` | `js-yaml@4.3.2` | `>=4.3.3` | `.>eslint>@eslint/eslintrc>js-yaml` | `devDep` | `SEC-SCA-01` (`chore/sca-remediation`, en curso) |

#### Severidad `MODERATE` (`10` únicos / `13` rutas — mitigación y triaje en `P7-005` / `G5`)

| GHSA | Paquete | Parche | Rutas (`--prod` marcado) | Mitigación / Fecha límite |
| --- | --- | --- | --- | --- |
| `GHSA-g3hv-75wg-m249` | `minimatch@9.0.9,10.2.6` | `>=11.0.1` | `2` (`devDep`: `eslint-plugin-n`, `storybook`) | Solo tooling dev; no procesa globs de usuario. `P7-005` |
| `GHSA-qxr8-q827-836c` | `glob@13.0.7` | `>=14.0.6` | `1` (`devDep`: `storybook`) | Solo build Storybook dev. `P7-005` |
| `GHSA-c859-jr93-m5j4` | `minimatch@9.0.9,10.2.6` | `>=11.0.8` | `2` (`devDep`: `eslint-plugin-n`, `storybook`) | Solo tooling dev. `P7-005` |
| `GHSA-p9q2-3w37-w9wr` | `minimatch@11.0.9` | `>=11.0.25` | `1` (`@lhci/cli` + **`--prod`** `@sentry/nextjs>@sentry/bundler-plugins>glob>minimatch`) | Plugin bundler en build-time (no runtime HTTP). `P7-005` |
| `GHSA-c2rc-mfgr-7g6v` | `glob@14.0.6` | `>=14.0.9` | `1` (`@lhci/cli` + **`--prod`** `@sentry/nextjs>@sentry/bundler-plugins>glob`) | Plugin bundler en build-time. `P7-005` |
| `GHSA-hp5p-9wvv-f553` | `glob@14.0.6` | `>=14.0.8` | `1` (`@lhci/cli` + **`--prod`** `@sentry/nextjs>@sentry/bundler-plugins>glob`) | Plugin bundler en build-time. `P7-005` |
| `GHSA-ph72-6qx5-m2gq` | `glob@14.0.6,13.0.7` | `>=15.0.5` | `2` (`@lhci/cli`/`storybook` + **`--prod`** `@sentry/nextjs>@sentry/bundler-plugins>glob`) | Plugin bundler en build-time. `P7-005` |
| `GHSA-69rp-mmxg-f33g` | `@isaacs/nonrecursive-glob-match@1.1.0` | `>=1.1.11` | `1` (`@lhci/cli` + **`--prod`** `@sentry/nextjs>@sentry/bundler-plugins>glob>minimatch>@isaacs/nonrecursive-glob-match`) | Plugin bundler en build-time. `P7-005` |
| `GHSA-69rp-mmxg-f33g` | `minimatch@11.0.9` | `>=11.0.23` | `1` (`@lhci/cli` + **`--prod`** `@sentry/nextjs>@sentry/bundler-plugins>glob>minimatch`) | Plugin bundler en build-time. `P7-005` |
| `GHSA-x3pc-7mcg-p4r2` | `minimatch@11.0.9` | `>=11.0.14` | `1` (`@lhci/cli` + **`--prod`** `@sentry/nextjs>@sentry/bundler-plugins>glob>minimatch`) | Plugin bundler en build-time. `P7-005` |

#### Severidad `LOW` (`4` únicos / `5` rutas — `P7-005`)

| GHSA | Paquete | Parche | Rutas (`--prod` marcado) | Fecha límite |
| --- | --- | --- | --- | --- |
| `GHSA-3924-r96c-gp9w` | `minimatch@11.0.9` | `>=11.0.10` | `1` (`@lhci/cli` + **`--prod`** `@sentry/bundler-plugins`) | `P7-005` |
| `GHSA-49wm-jrhm-7jr8` | `minimatch@11.0.9` | `>=11.0.12` | `1` (`@lhci/cli` + **`--prod`** `@sentry/bundler-plugins`) | `P7-005` |
| `GHSA-2mvf-44v5-7m6v` | `minimatch@11.0.9` | `>=11.0.11` | `1` (`@lhci/cli` + **`--prod`** `@sentry/bundler-plugins`) | `P7-005` |
| `GHSA-w4g8-mp59-hhc3` | `glob@14.0.6,13.0.7` | `>=15.0.14` | `2` (`@lhci/cli`/`storybook` + **`--prod`** `@sentry/bundler-plugins`) | `P7-005` |

*(Owner de remediación `HIGH`: `devops-release` vía **`SEC-SCA-01` (`chore/sca-remediation`, DoR `69465e59`)** — certificación `security:sca = PASS` post-parche en `SEC-SCA-01` y `P4-014`/`G5`; triaje `MODERATE`/`LOW` + sustitución de `@cyclonedx/cdxgen` para `security:sbom`: `P7-005`.)*

---

## 4. Verificación de secretos y `gitleaks` (`AMB-P412-04`)

1. **Ejecución local (`corepack pnpm run security:secrets`):** `exit 0`, `files=793, findings=0`, `gitleaks=NOT_INSTALLED_IN_LOCAL_PATH` (limitación conocida del entorno Windows local; `secretlint@14.0.1` + reglas deterministas OAK pasaron con `0` hallazgos).
2. **Verificación CI Linux obligatoria en `master @ cbb14c1ddc39836ec6718075b648c1677f6d8282`:**
   - **Workflow:** `CI Baseline`, **`run_id = 52849364409`** (`conclusion: success`, `2026-12-30T22:04:49Z` – `22:06:21Z`).
   - **Job:** `SCA & Secret Scan (Gitleaks)` (`job_id = 163602824260`, `conclusion: success`).
   - **Step 7 (`Install pinned Gitleaks binary (v8.30.1)`):** `GITLEAKS_VERSION="8.30.1"`, checksum `/tmp/tmp.HwHfwu0NSL/gitleaks_8.30.1_linux_x64.tar.gz: OK`.
   - **Step 9:** `[SECRET_SCAN] PASS (files=793, findings=0, gitleaks=PASS) -> reports/security/secret-scan.json`.
3. **Escaneo de bundle cliente `.next/static/**` tras `corepack pnpm run build`:** `32` ficheros escaneados (JS/CSS/mapas no binarios), **`hitsCount = 0`** para `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `RESEND_API_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `MIGRATION_DATABASE_URL`, `sk_live_`, `pk_live_`, `rk_live_` y `6` regexes adicionales de literales (`sk_test_`, `whsec_`, `re_`, `sbp_`, PEM, URI PostgreSQL).

---

## 5. Addendum `security-controls-audit.v1.json` (`AMB-P412-06` y `AMB-P412-07`)

> `docs/security/security-controls-audit.v1.json` permanece **congelado e intacto** en Git. Este addendum registra la evaluación actualizada sobre `master @ cbb14c1d` usando exclusivamente la etiqueta **`VERIFIED_IN_CODE_AND_PGLITE`** (nunca `CLOSED_IN_PROD`, pues PostgreSQL real, `staging`, `DAST` y `G6` aún no se han ejecutado).

| Control | Estado en JSON congelado | Evaluación `P4-012` (`cbb14c1d`) | Evidencia exacta archivo:línea y pruebas |
| --- | --- | --- | --- |
| **`SEC-CTRL-04`** | `OPEN_ACTION_REQUIRED` | **`VERIFIED_IN_CODE_AND_PGLITE`** | Índice parcial `payments_payment_intent_active_uidx` con `WHERE provider_payment_intent_id IS NOT NULL AND status <> 'FAILED'` (`supabase/migrations/20261217000001_initial_schema.sql:643-645`), además de `payments_checkout_session_active_uidx` (`:640-642`) y `payments_active_registration_uidx` (`:646-648`). Rama A reconcilia creando nueva fila `Payment(SUCCEEDED)` con `reconciled_from_payment_id` sin mutar `FAILED` (`20261230000001_payment_webhook_rpcs.sql:744-792`). Verificado en `payment-webhook.test.ts:454`. |
| **`SEC-CTRL-05`** | `OPEN_ACTION_REQUIRED` | **`VERIFIED_IN_CODE_AND_PGLITE`** | Rama B `LATE_SETTLEMENT_CONFLICT` (`20261230000001_payment_webhook_rpcs.sql:794-824`), columna `compensation_metadata` con `CHECK` estricto (`:25-122`), cierre `charge.refunded -> REFUNDED` / `PaymentWebhookEvent=PROCESSED` sin mutar `Payment(FAILED)` ni liberar cupo (`:903-947`), CAS post-`COMMIT` `oak_mark_late_settlement_refund_initiated` (`:1049-1133`) y `oak_record_webhook_compensation_failure` (`:1139-1208`), trigger inmutable `payments_failed_immutable_trg` (`20261217000001_initial_schema.sql:139-150,654-657`). Verificado en `payment-webhook.test.ts:594`. *(Nota `P3`: `AUD-RAMA-B-MANUAL`.)* |
| **`SEC-CTRL-11`** | `OPEN_ACTION_REQUIRED` | **`VERIFIED_IN_CODE_AND_PGLITE`** | `ENABLE + FORCE ROW LEVEL SECURITY` en **`17/17`** tablas (`20261217000001_initial_schema.sql:916-965`); `payment_webhook_events` `0` políticas RLS (`:1474`); `REVOKE ALL ON ALL TABLES` + `REVOKE UPDATE, DELETE` append-only (`:885,909-910`); `oak_is_privileged_system_scope` `SECURITY INVOKER` anti-spoof (`20261219000001_rls_hardening.sql:23-64`); guards `oak_guard_registrations_update` (`:70-139`) y `oak_guard_organization_memberships_update` (`:251-302`); `REVOKE ALL` RPCs webhook (`20261230000001:1214-1239`) y outbox (`20261231000001:536-563`); `event_private_ops` FK compuesta (`20261217000001:361-374`); `CHECK` `D1-09` (`:214-216,599-601`). Verificado en `db:migrate:fresh`, `db:migrate:previous` y `rls-isolation.test.ts` (`10/10`). |
| **`SEC-CTRL-12`** | `OPEN_ACTION_REQUIRED` | **`VERIFIED_IN_CODE_AND_PGLITE`** *(nota `P2`: `SEC-HDR-CSP-HSTS` y `AMB-P412-05`)* | `ALLOWED_BYPASS_FILES_EXACT` (`scripts/security/run-sast.ts:36-43`: `admin-client.ts`, `organization-repository.ts`, `payment-webhook-repository.ts`, `communication-outbox-repository.ts` + 2 tests unitarios), reglas `no-restricted-imports` (`eslint.config.mjs:83-200`), guardias `sk_live_`/`pk_live_`/`rk_live_` y `OAK_ALLOW_DEMO_SEED` (`src/shared/env.ts:173-197`, `src/shared/public-env.ts:57-105`), `assertSameOriginMutation` (`supabase-ssr-auth-gateway.ts:267-336`, activo en 19 rutas mutantes autenticadas), `scrubber.ts:6-30,216-246,508-516` (`23` claves prohibidas), `sentry-sanitizer.ts:21-30,244-253`, `Cache-Control: no-store` en pagos/health/pro, `security:sast` `6/6 PASS`, `ops:observability-check` `4/4 PASS`, `0` hits en `.next/static/**`. |
| **`SEC-CTRL-13`** | `OPEN_ACTION_REQUIRED` | **`PARTIAL`** (`processStripeWebhook` + `GET /outcome` + `P4-010` **`VERIFIED_IN_CODE_AND_PGLITE`**; media/CSV/RGPD/soporte **`DEFERRED`**) | Implementados y verificados en `cbb14c1d`: `POST /api/webhooks/stripe` (`process-stripe-webhook.ts:89-311`, tope `262_144` B, HMAC `constructEvent` sobre `rawBody`, `livemode === false`, `maxNetworkRetries: 0`, `timeout <= 5_000 ms`, `AL-01`/`AL-04`/`AL-06`, `stripe-webhook-gateway.ts:79-122`, `webhook-policy.ts:6-307`), `GET /outcome` `404` uniforme ignorando query params (`get-checkout-outcome.ts:54-56`, `payment-repository.ts:336-384`, `payment-errors.ts:135-142`, `payments/index.ts:478-518`), y `P4-010` (`20261231000001_communication_outbox_rpcs.sql:1-563`, `dispatch-confirmation-emails.ts:68-177`, `resend-email-client.ts:15,82-87,132-196`; confirmado en `node_modules/resend/dist/index.mjs:1748-1750,1823` que `resend@6.39.0` reenvía `signal` e `Idempotency-Key` sin reintentos internos, y que si `fetch` aborta `resend-email-client.ts:148` clasifica limpiamente `PROVIDER_TIMEOUT`). **Pendientes futuros (ausentes en `cbb14c1d`):** `uploadEventMedia` (`P5-002` diferido), `exportEventParticipantsCsv`/`SafeCsvCell` (`P5-008`), exportación/borrado RGPD (`P7-007`), soporte `ADMIN` con MFA/reason (`P7-005`). |

---

## 6. Revisión de seguridad adicional sobre `P4-005`, `P4-006`, `P4-010` y `P5-007`

- **`P4-005` (`20261229000001_payment_checkout_rpcs.sql`):** los 3 RPCs granted a `authenticated` resuelven `oak_actor_user_id()` **antes** de tocar `request.jwt.claims` (`:90,:419,:628`), exigen `platform_role = 'ATHLETE'` (`ADMIN` rechazado `42501`), validan propiedad `registrations.user_id = v_actor_id` en peek y lock, restauran `v_prev_claims` tanto en éxito como en excepción (`:886-888`), y envían únicamente metadata opaca sin PII a Stripe (`payments.ts:281-298`). `test:integration` `payments-checkout.test.ts` `3/3 PASS`.
- **`P4-006` (`20261230000001_payment_webhook_rpcs.sql`):** los 3 RPCs están revocados de `PUBLIC, anon, authenticated, oak_app_runtime` y requieren `SYSTEM_WEBHOOK`. Orden canónico anti-deadlock (`events/orgs FOR SHARE` -> `event_modalities FOR UPDATE ORDER BY id ASC` -> `price_tiers FOR SHARE` -> `registrations FOR UPDATE` -> `payments FOR UPDATE ORDER BY id ASC`). Reembolso Rama B se ejecuta **post-`COMMIT`** con `idempotency_key = refund:late_settlement:<evt_id>`, `timeout: 5_000 ms`, `maxNetworkRetries: 0`. `payment-webhook.test.ts` `4/4 PASS` (incl. `20x` replay concurrente) y `checkout-outcome.test.ts` `1/1 PASS`.
- **`P4-010` (`20261231000001_communication_outbox_rpcs.sql` + `dispatch-confirmation-emails.ts`):** los 3 RPCs requieren `SYSTEM_COMPENSATION`, validan `CONFIRMED` + no anonimizado (`anonymized_at_utc` / `deleted_at_utc` / `deleted-%@anon.oak.invalid`) + regex lineal de email antes de devolver destinatario. La validación fail-closed de configuración ocurre **antes** de reclamar filas (`dispatch-confirmation-emails.ts:68-102`) para no consumir `attempt_count`. En entornos `!== "production"`, bloquea permanentemente destinatarios no RFC 2606 (`NON_SYNTHETIC_RECIPIENT_BLOCKED`, `:123-177`). Plantilla HTML `es-ES` escapa todas las variables dinámicas (`confirmation-outbox.ts:494-583`) y valida origen de `/mis-retos` (`:324-369`). `communications-outbox.test.ts` `2/2 PASS`.
- **`P5-007` (`organizer-participants-repository.ts`):** `0` `withSystemBypassTx`, `0` `JOIN public.users`, `0` `event_private_ops`/`payments`, `INNER JOIN organizations o.status = 'ACTIVE'` bajo `withRlsContext`, filtro estricto de `estado` (excluye `DRAFT`), `pageSize <= 50` sin clamp silencioso y `0` PII en logs estructurados (`organizer-participants-service.ts:84-98`).

---

## 7. Limitaciones honestas y criterios de salida para revertir `NO-GO`

1. **Disparador único de `NO-GO` (`cbb14c1ddc39836ec6718075b648c1677f6d8282`):** `P4-012` conserva fielmente `high=5, critical=0` sobre `cbb14c1d` (sin mezclar resultados de otro SHA). Los `5` advisories dev-only (`ws@8.23.0` x4, `js-yaml@4.3.2` x1, publicados la noche `2026-12-30/31`) tienen remediación activa en curso en **`SEC-SCA-01` (`chore/sca-remediation`, DoR `69465e59`)**; la certificación `security:sca = PASS` post-parche recaerá en **`SEC-SCA-01`** y en **`P4-014`/`G5`**. *(Nota: en el PR documental de `P4-012`, el job remoto `SCA & Secret Scan (Gitleaks)` también consultará el feed npm vivo y es esperable que falle con `high=5` hasta integrar `SEC-SCA-01`.)*
2. **PostgreSQL real obligatorio en `staging`/`G6`:** `PGlite@0.5.16` es mono-sesión WASM; la contención multi-sesión (`25x` última plaza, `20x` webhook, `SKIP LOCKED`) debe revalidarse bajo `G3_DB_MODE=ephemeral-pg-url`.
3. **Sin tráfico real ni credenciales vivas:** `0` llamadas reales a Stripe/Resend; no se ha ejecutado `DAST`, `SBOM` (`exit 2`), `test:perf`, `test:load` ni `a11y` manual.
