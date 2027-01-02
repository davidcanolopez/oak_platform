# Resumen ejecutivo — P4-012 (Auditoría independiente de seguridad, G5 parcial)

- **Task ID:** `P4-012`
- **Owner / Auditor:** `arquitecto-seguridad`
- **Snapshot auditado:** `master @ cbb14c1ddc39836ec6718075b648c1677f6d8282` (`P4-005 #64`, `P4-006 #66`, `P4-008 #67`, `P5-007 #68`, `P4-010 #69`; **`P4-009` y `P5-008` explícitamente ausentes**)
- **Rama documental:** `audit/p4-012-payment-security-review` (`0` cambios en `src/**`, `supabase/**`, `tests/**`, `scripts/**`, `package.json`, `pnpm-lock.yaml`, contratos ni documentos congelados)
- **Peer Reviewer / Release Guardian:** **`PENDIENTE`** (sin autoaprobación ni merge)

## Veredicto técnico propuesto: **`NO-GO`** *(fail-closed por SCA vivo)*

| Dimensión | Estado | Detalle |
| --- | --- | --- |
| **Código OAK (pagos, webhooks, outbox, PII, RLS, CSRF, bundle)** | **`VERIFIED_IN_CODE_AND_PGLITE`** | **`0` hallazgos `P0`/`P1` confirmados** en el código de aplicación, RPCs SQL, triggers, `FORCE RLS 17/17`, `REVOKE ALL`, `scrubber.ts`, `GET /outcome` `404` uniforme, `resend-email-client.ts` y bundle `.next/static/**` (`32` ficheros, `0` hits). |
| **SCA (`corepack pnpm run security:sca`, feed vivo `2026-12-31`)** | **`FAIL` (`exit 1` — BLOQUEANTE `NO-GO`)** | **`high=5, critical=0, moderate=13` (`10` únicas), `low=5` (`4` únicas)** en `1190` dependencias sobre **`cbb14c1d`**. **Todas las `5` `HIGH` son `devDependencies`** (`ws@8.23.0` x4 vía `@lhci/cli`, `js-yaml@4.3.2` x1 vía `eslint`, publicados la noche `2026-12-30/31`). En `--prod`: **`high=0, critical=0, moderate=7, low=4`**. Regla `AMB-P412-03` exige `high=0, critical=0` -> **`NO-GO`**. Remediación activa en curso: **`SEC-SCA-01` (`chore/sca-remediation`, DoR `69465e59`)**; la certificación `security:sca = PASS` post-parche recaerá en `SEC-SCA-01` y en `P4-014`/`G5`. |
| **Secretos (`security:secrets` + CI `52849364409`)** | **`PASS`** | Local: `files=793, findings=0` (`gitleaks` ausente en `PATH` Windows). CI Baseline `52849364409` (job `163602824260` en `master @ cbb14c1d`): **`gitleaks v8.30.1 PASS`**, `files=793, findings=0`. |
| **Hallazgos `P2` abiertos (no bloquean código pre-staging, obligatorios antes de `G5`/`G6`/`G7`)** | **Abiertos** | `DOC-AL04-CONFLICT` (pre-`G6`), `AMB-P412-05` (`x-forwarded-for` + rate-limit in-memory FIFO, pre-`G6`; escala a `P1` si multi-réplica/sin trusted proxy), `SEC-HDR-CSP-HSTS` (`next.config.ts` sin `CSP`/`HSTS`, pre-`G5`/`G6`), `DEF-P5-003-01` (pre-`G7`), `DEF-P5-004-01` (pre-`G7`). |
| **Hallazgos `P3` trazados** | **Backlog** | `AUD-RAMA-B-MANUAL` (falta `audit_logs` en `MANUAL_INTERVENTION_REQUIRED`), `RL-STORE-SPLIT` (`athlete-read-60rpm` en 3 instancias `Map`), `DEF-P406-NEG-REFUND` (`p_amount_refunded_cents < 0` cae en `IGNORED_OUT_OF_ORDER`, seguro pero mejor explícito `FAILED`). |

## Resultados exactos de comandos ejecutados

| Comando | Exit | Duración | Resumen |
| --- | --- | --- | --- |
| `corepack pnpm install --frozen-lockfile --prefer-offline` | `0` | `124.7 s` | `+976` paquetes; lockfile intacto |
| `corepack pnpm run lint` | `0` | `104758 ms` | `359` ficheros, `0` errores, `0` warnings |
| `corepack pnpm run typecheck` | `0` | `68207 ms` | `tsc --noEmit` limpio |
| `corepack pnpm run test:contract` | `0` | `6153 ms` | **`11/11 PASS`** |
| `corepack pnpm run ops:observability-check` | `0` | `5562 ms` | **`4/4 PASS`** |
| `corepack pnpm run security:sca` | **`1`** | `9501 ms` | **`FAIL`: `high=5, critical=0, moderate=13, low=5`** |
| `corepack pnpm run security:secrets` | `0` | `12294 ms` | **`PASS`**: `files=793, findings=0` (`gitleaks` en CI `52849364409`) |
| `corepack pnpm run security:sast` | `0` | `191383 ms` | **`PASS` (`6/6`)**, `files=359, errors=0, warnings=0` |
| `corepack pnpm run db:migrate:fresh` | `0` | `18128 ms` | `pglite-dev`, `9` migraciones, `17/17 FORCE RLS` |
| `corepack pnpm run db:migrate:previous` | `0` | `19951 ms` | `pglite-dev`, `N-1 -> 20261231000001`, `refErrors=0` |
| `vitest run --project integration --no-file-parallelism` (5 suites) | `0` | `109190 ms` | **`5/5` ficheros, `20/20 PASS`** (`rls`, `outbox`, `webhook`, `checkout`, `outcome`) |
| `corepack pnpm run build` + escaneo `.next/static/**` | `0` | `83666 ms` + `266 ms` | Next.js `16.4.6` Turbopack; `32` ficheros escaneados, **`0` hits** |

## Limitaciones honestas y siguiente acción recomendada

- **Local vs staging:** verificación SQL/concurrencia ejecutada en `@electric-sql/pglite@0.5.16` (WASM mono-sesión); PostgreSQL real multi-sesión (`G3_DB_MODE=ephemeral-pg-url`) sigue obligatorio en `staging`/`G6`.
- **Controles aún no implementados en `cbb14c1d`:** `P4-009` (página `/resultado`), `P5-008` (export CSV + `SafeCsvCell`), `uploadEventMedia` (`P5-002` diferido), exportación/borrado RGPD (`P7-007`), soporte `ADMIN` (`P7-005`).
- **Desbloqueo de `NO-GO`:** `P4-012` conserva fielmente `high=5, critical=0` sobre `cbb14c1ddc39836ec6718075b648c1677f6d8282` (sin mezclar resultados de otro SHA). La remediación activa de los `5` advisories dev-only (`ws@8.23.0`, `js-yaml@4.3.2`) cursa en **`SEC-SCA-01` (`chore/sca-remediation`, DoR `69465e59`)**; la certificación `security:sca = PASS` post-parche recaerá en `SEC-SCA-01` y en `P4-014`/`G5`.
