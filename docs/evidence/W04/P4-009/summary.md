# Resumen de entrega — P4-009 (`/inscripciones/[eventId]/resultado`)

## 1. Alcance y archivos

- **Rama:** `feat/p4-009-registration-outcome`
- **Base SHA:** `942f54aa54084951c40cef1876ef2a9f782d3db7` (`master` al iniciar la tarea; posteriormente `origin/master` avanzó a `cbb14c1ddc39836ec6718075b648c1677f6d8282` sin solapamiento de archivos con `P4-009`).
- **Creados:**
  - `src/app/inscripciones/[eventId]/resultado/{page,loading,error}.tsx`
  - `src/components/registration/registration-outcome-client.ts`
  - `src/components/registration/registration-outcome-ssr.ts`
  - `src/components/registration/RegistrationOutcomeView.tsx`
  - `tests/unit/registration-outcome-logic.test.tsx`
  - `tests/unit/registration-outcome-view.test.tsx`
  - `tests/unit/registration-outcome-edges.test.tsx`
  - `tests/e2e/registration-outcome.spec.ts`
  - `docs/agentic/packets/P4-009.md`
  - `docs/evidence/W04/P4-009/{summary.md,approvals.md,commands.txt,axe-outcome-report.json,*.png}`
- **Modificados:**
  - `src/components/registration/index.ts` (re-export aditivo únicamente de cliente/vista; **no** re-exporta `registration-outcome-ssr.ts`)
  - `tests/unit/registration-wizard.test.tsx` (exclusivamente bloque `1288-1328` bajo enmienda DoR **`AMB-P409-09`** `PASS` `37d47cef`)
- **Intactos:** `pago/**`, archivos de implementación de `P4-008`, `src/components/ui/**`, `src/modules/**`, `src/app/api/**`, `supabase/**`, `docs/architecture/contracts/**`, `docs/agentic/TASK_BOARD.md`, `package.json`, `pnpm-lock.yaml` y carpetas de evidencia previas.

## 2. Resoluciones implementadas

- **`AMB-P409-01`:** SSR cross-fetch en `registration-outcome-ssr.ts` mediante `Promise.allSettled([getCheckoutOutcome, getRegistrationDetail])` con `enforceRateLimit: false`, verificando `outcome.registrationId === detail.id` y `detail.eventId.toLowerCase() === path.eventId.toLowerCase()` antes de exponer datos (`notFound()` si no coinciden).
- **`AMB-P409-02`:** `0` cambios en backend o contratos.
- **`AMB-P409-03`:** `PENDING_PAYMENT` caducado o sin `reservedUntilUtc` ignora `canRetryPayment: true` (`0` ticks, `0` `POST /checkout`, sin enum `EXPIRED`). El botón «Reintentar pago» solo se muestra cuando `registrationStatus === "DRAFT" && paymentStatus === "FAILED" && canRetryPayment === true`, enviando `knownPriceTierId` e `Idempotency-Key` estable (regenerado únicamente si cambia `priceTierId`), con bloqueo in-flight y validación estricta `isSafeStripeCheckoutUrl`.
- **`AMB-P409-05`:** `0` referencias a `/mis-retos` en todos los archivos propios de `P4-009` (comprobado por test estático y Playwright en `<main>`).
- **`AMB-P409-06`:** Polling acotado exacto `2s -> 4s -> 8s -> 15s -> 15s -> 16s` (máx. 6 ticks llamando únicamente a `GET /api/v1/registrations/[id]/outcome`; `detail` solo se recarga ante `409 PRICE_TIER_CHANGED`). Parada inmediata ante `document.hidden`, `offline`, `CONFIRMED`, `CANCELLED`, `REFUNDED`, `DRAFT`, `reservedUntilUtc <= nowUtc`, `401/403/404/410` o 2 errores `5xx`/red consecutivos. `429` parsea `Retry-After` en segundos enteros y HTTP-date (`IMF-fixdate`, `RFC 850`, `asctime`) con fallback fail-closed de `60s`. Botón manual con cooldown mínimo `5s`.
- **`AMB-P409-07` (`CONFLICTO-2`):** Sin `StateShell kind="error"` y con `liveMode="polite"` o `"off"` explícito en todo `InlineAlert`. `0` `[role="alert"]` y `0` `[aria-live="assertive"]` en todos los estados (unit + `20/20` axe-core).
- **`AMB-P409-08`:** Si `getRegistrationDetail` devuelve `410` aunque `getCheckoutOutcome` devuelva `200`, se muestra «Borrador caducado» con CTA único a `/explorar`, `0` ticks, `0` `POST /checkout` y sin pasar `eventId` a la vista.
- **`AMB-P409-09` (enmienda DoR `37d47cef`):** Actualiza exclusivamente `tests/unit/registration-wizard.test.tsx:1288-1328` eliminando la aserción obsoleta de inexistencia de `resultado/` y permitiendo `@/modules/payments` únicamente en `src/components/registration/registration-outcome-ssr.ts` (server-only, no re-exportado en `index.ts`).
- **`NT-16`:** Redirect `401` anónimo con `returnTo` limpio (`/inscripciones/[eventId]/resultado?registrationId=[id]`), ignorando parámetros de retorno de pago no confiables; `0` uso de `localStorage`, `sessionStorage`, `console.*` o lectura de `session_id`.

## 3. Resultados de verificación

| Comprobación | Resultado | Detalle |
| --- | --- | --- |
| `format:check` | `PASS` | `All matched files use Prettier code style!` |
| `lint` | `PASS` | `eslint . --max-warnings=0` (`files=355`, `0` errors, `0` warnings) |
| `typecheck` | `PASS` | `tsc --noEmit` exit `0` |
| `test:contract` | `PASS` | `11/11` |
| `security:sast` | `PASS` | `6/6` (`0` DB/SDK/Web Storage/XSS sinks en UI) |
| `security:secrets` | `PASS` | `files=782`, `findings=0` (`gitleaks=NOT_INSTALLED_IN_LOCAL_PATH`) |
| `security:sca` | `FAIL (upstream)` | Inicial `2026-12-30T21:46Z`: `PASS (high=0, critical=0, moderate=6, low=1)`. Re-ejecución `2026-12-31T07:48Z`: `FAIL (high=5, critical=0, moderate=13, low=5)` por 5 advisories publicados la noche del `2026-12-30/31` en transitivas dev-only no tocadas por `P4-009` (`ws@8.23.0` en `@lhci/cli` y `js-yaml@4.3.2` en `eslint`). Requiere tarea separada `chore/sca-remediation`. |
| `test:coverage` | `PASS` | `46/46` archivos, `430/430` tests (`0` skips, `0` timeouts, `160.45s`). Global: `98.35% L / 95.05% B / 99.06% F / 98.33% S`. **Diff `src/` `P4-009` (6 archivos):** **`496/524 = 94.66%` Lines**, **`443/492 = 90.04%` Branches**, **`58/58 = 100.00%` Functions**, **`503/531 = 94.73%` Statements**. |
| `build` | `PASS` | Next.js `16.4.6` Turbopack (`ƒ /inscripciones/[eventId]/resultado`) |
| `registration-outcome.spec.ts` (`chromium-desktop`) | `PASS` | `3/3` (`1.5m`), matriz `20/20` axe-core WCAG 2.2 AA (`0` Critical/Serious, `0` `[role="alert"]`, `0` `[aria-live="assertive"]`, `0` `/mis-retos` en `<main>`, `>=48x48 px`, zoom `200%`, `prefers-reduced-motion`, teclado) |
| `registration-outcome.spec.ts` (`chromium-mobile`) | `PASS` | `3/3` (`1.6m`) |
| `test:e2e:critical` | `PASS` | `28/28` (`expected=28 unexpected=0 flaky=0 skipped=0 engine=system-chrome`, `1.8m`) |
| `test:a11y` | `PASS` | `8/8` (`matrix=30/30 blockingCriticalSerious=0 engine=system-chrome`, `58.1s`) |

## 4. Simulaciones E2E etiquetadas y limitaciones

- **Simulados explícitamente con `page.route` en E2E:** transición en vivo `PENDING_PAYMENT -> CONFIRMED` (`GET .../outcome`), pausa `429 Retry-After` (`GET .../outcome`), y redirección segura a `https://checkout.stripe.com/c/pay/sim_outcome_retry` (`POST .../checkout` + `checkout.stripe.com/**`).
- **Reales contra PostgreSQL/PGlite y Next.js:** `NT-16` redirect limpio, `registrationId` ausente/malformado, `eventId` inválido/cruzado `404`, `CONFIRMED` pago+`SENT`, `CONFIRMED` gratuito (`0,00 EUR`, `paymentStatus=null`)+`FAILED`, `PENDING_PAYMENT` activo, `PENDING_PAYMENT` caducado, `DRAFT+FAILED` reintento (`503` real sin `STRIPE_SECRET_KEY`), `CANCELLED` terminal y asimetría real `AMB-P409-08` (`outcome 200 + detail 410`).
- **Limitaciones:**
  1. `security:sca` requiere tarea independiente de remediación para los 5 advisories upstream nuevos en `ws@8.23.0` (`GHSA-rx28-c24h-x234`, `GHSA-w7p6-25gg-jppr`, `GHSA-8862-65x6-997w`, `GHSA-25qv-j4h4-x525`) y `js-yaml@4.3.2` (`GHSA-2xrw-5p2q-h55j`).
  2. `gitleaks` no está instalado en el PATH local (validado con `security:secrets` sobre `782` archivos, `0` hallazgos).
  3. El componente compartido de solo lectura `RegistrationWizardShell` (de `P4-008`) marca `currentPath="/mis-retos"` en `AppNavigation`/`MobileBottomNav`; el código de `P4-009` no contiene ningún enlace a `/mis-retos`.
  4. Next.js 16 transmite HTTP `200` ante `notFound()` cuando existe `loading.tsx`, mostrando el fallback 404 sin filtrar datos.