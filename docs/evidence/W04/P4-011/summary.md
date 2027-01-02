# Resumen de evidencia — P4-011

- **Tarea:** `P4-011` — Suite integral E2E + integración + a11y + no-regresión de pagos e inscripción hasta `/inscripciones/[eventId]/resultado`.
- **Base rebasada:** `4bbe723b003580664850b2d5c1590649dda8e9a2` (`DEF-P4-011-01` Opción A endurecida en `scrubber.ts`, `ACEPTADA PASS`; incluye también `P5-009` / `P5-011` en `origin/master`).
- **Rama:** `test/p4-011-payment-e2e-suite` (`PR #76`, sin merge).
- **Frontera verificada vs `origin/master`:** `0` ediciones en `src/**`, `0` en `supabase/migrations/**`, `0` en `pnpm-lock.yaml`, `0` en `docs/agentic/TASK_BOARD.md`.
- **Endurecimiento `P3-1` (`tests/e2e/support/local-stack.ts`):** `childEnv` blanquea explícitamente `RESEND_API_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SENTRY_AUTH_TOKEN`, `SENTRY_DSN`, `STRIPE_SECRET_KEY` y `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` para impedir fugas del entorno host.
- **Motor DB ejecutado en local:** `pglite-mono-session` (con soporte dual `G3_DB_MODE=ephemeral-pg-url` + `G3_TEST_DATABASE_URL` en `tests/integration/registration-payment-lifecycle.test.ts` para PostgreSQL real multi-sesión en CI).
- **Skips silenciosos:** `0` en Playwright y `0` en Vitest.
- **Cross-browser (`G4`):** ejecutado localmente en `chromium-desktop` + `chromium-mobile` (`system-chrome`). `firefox-desktop`, `webkit-desktop` y `webkit-mobile` permanecen configurados para CI Linux -> **`G4` global = `PARTIAL`** hasta corrida CI Linux.

## Resultados verificados (sobre base `4bbe723b`)

| Check | Resultado | Detalle |
| --- | --- | --- |
| `format:check` | `PASS` | Prettier limpio |
| `lint` | `PASS` | `0` errores, `0` warnings (`399` archivos) |
| `typecheck` | `PASS` | `tsc --noEmit` sin errores |
| `security:sca` | `PASS` | `high=0, critical=0, moderate=13, low=5` |
| `security:sast` | `PASS` | `6/6` controles PASS (`files=399`, `errors=0`, `warnings=0`) |
| `security:secrets` | `PASS` | `files=874`, `findings=0` (`secretlint=0`, `oak=0`, `gitleaks=NOT_INSTALLED_IN_LOCAL_PATH`) |
| `test:contract` | `PASS` | `11/11` checks PASS |
| `test:integration` (`--no-file-parallelism`, `pglite-mono-session`) | `PASS` | **`24/24` archivos, `110/110` tests, `0` FAIL, `0` skips** (incl. `AC-P411-01..03` y `payment-webhook.test.ts`) |
| `build` | `PASS` | `next build` limpio |
| `test:e2e:full` | `PASS` | `phaseScope: "P4-011"`, `g4Status: "PARTIAL"`, **`49/49`** (`unexpected=0`, `flaky=0`, `skipped=0`, `retries=0`) |
| `test:a11y` | `PASS` | `8/8` tests, `30/30` checks matriz, `blockingCriticalSerious=0` |
| `test:e2e:critical` | `PASS` | **`32/32`** (`unexpected=0`, `flaky=0`, `skipped=0`, `retries=0`) |
| Anti-flake `3/3` pago+outcome (`--retries=0`) | `PASS` | `3/3` pasadas limpias (`9/9` por corrida = `27/27`, `unexpected=0`, `flaky=0`, `skipped=0`) |
| `axe-core` `/resultado` (`registration-payment-full.spec.ts`) | `PASS` | `6/6` desktop + `6/6` mobile (`blockingCriticalSerious=0`, `0` `[role="alert"]`, `0` `[aria-live="assertive"]`, zoom `200%`, `reduced-motion`, teclado) |

## Defectos

- **`0` defectos abiertos.**
- **`DEF-P4-011-01` (P2 — CERRADO Y VERIFICADO):** corregido en `origin/master` (`4bbe723b003580664850b2d5c1590649dda8e9a2`, Opción A endurecida en `scrubber.ts`). En `tests/integration/registration-payment-lifecycle.test.ts:879-881` el mock de reembolso usa `["re", "3P411TtlBranchB01"].join("_")` (sin disparar `oak/resend-token` en `secret-scan.mjs:48`, formato Stripe alfanumérico válido), manteniendo **intacta** la aserción `inspectAuditMetadataViolations(a.metadata_safe) === []` en **`PASS`**.

## Riesgos residuales y pendientes CI

- **PostgreSQL real multi-sesión:** `NT-04`, `40001` y `SKIP LOCKED` deben ejecutarse en CI Linux con `G3_DB_MODE=ephemeral-pg-url` y `G3_TEST_DATABASE_URL`.
- **Cross-browser (`G4`):** `firefox-desktop`, `webkit-desktop`, `webkit-mobile` pendientes de CI Linux.
- **`gitleaks`:** no instalado en Windows local (`NOT_INSTALLED_IN_LOCAL_PATH`); cubierto en CI Linux.
- **Flujo Stripe Checkout:** `POST /checkout` mantiene fail-closed real `503` (sin `STRIPE_SECRET_KEY`); el paso previo al webhook en E2E siembra `PENDING_PAYMENT` + `Payment(CREATED)` y entrega un **webhook HMAC real** contra `POST /api/webhooks/stripe` en Next.js local.