# Resumen de evidencia — P4-008 (Wizard de inscripción en 4 etapas)

## 1. Alcance implementado

- **Rama:** `feat/p4-008-registration-wizard` (creada desde `master @ e993b4c2d0a3ade38c62f66dc723b7da324c03ea`).
- **Owner:** `frontend` · **Reviewer independiente:** `qa-e2e` (`PENDIENTE`) · **Release Guardian:** `release-guardian` (`PENDIENTE`).
- **Paquete:** `docs/agentic/packets/P4-008.md` (`status: "DESARROLLO"`, `candidate_sha: "PENDIENTE"`).
- **Archivos de código y pruebas creados/editados (100 % dentro de `allowed_paths`):**
  - `src/modules/catalog/infrastructure/catalog-repository.ts` (`AMB-P408-01`: método opcional `getPublicEventDetailById?` compartido con `getPublicEventDetailBySlug`)
  - `src/modules/catalog/application/get-public-event-detail-by-id.ts` (`AMB-P408-01`: validación UUID + telemetría segura)
  - `src/modules/catalog/index.ts`
  - `src/components/catalog/catalog-format.ts` (`AMB-P408-08`: `buildRetoRegisterHref` + `REGISTRATION_ADMIN_NOTICE_ES`)
  - `src/components/catalog/RetoDetailCtaPanel.tsx` (`AMB-P408-08`: aviso `ADMIN` sin enlace activo)
  - `src/components/registration/{registration-client.ts,registration-ssr.ts,RegistrationWizardShell.tsx,RegistrationModalityStep.tsx,RegistrationParticipantStep.tsx,RegistrationReviewStep.tsx,RegistrationPaymentStep.tsx,index.ts}`
  - `src/app/inscripciones/[eventId]/{modalidad,datos,revision,pago}/{page,loading,error}.tsx` (12 archivos)
  - `tests/unit/catalog-discovery.test.ts`
  - `tests/unit/reto-detail.test.tsx`
  - `tests/unit/registration-wizard.test.tsx`
  - `tests/unit/registration-wizard-branches.test.tsx`
  - `tests/integration/catalog-discovery.test.ts`
  - `tests/e2e/discovery-catalog.spec.ts` (actualización quirúrgica de aserciones de `href` en líneas 221-225)
  - `tests/e2e/registration-wizard.spec.ts`
- **Cero archivos prohibidos creados o modificados:** sin `src/app/inscripciones/[eventId]/layout.tsx`, sin `src/app/inscripciones/[eventId]/resultado/page.tsx` (`P4-009`), sin cambios en `payments`, `registration`, `identity`, `athlete`, `audit-observability`, `organization`, `organizer-ops`, `shared/contracts`, `app/api`, `components/{ui,auth,profile,pro}`, `supabase`, ni `TASK_BOARD.md`.

## 2. Garantías de UX, Marca, Seguridad y Resoluciones (`AMB-P408-01..08`)

1. **`AMB-P408-01` (lookup por UUID):** `getPublicEventDetailById?` es aditivo y opcional en `CatalogRepository`, implementado en `createPgCatalogRepository()` compartiendo consulta/RLS/mapper exactos con `getPublicEventDetailBySlug`. UUID inválido o evento `DRAFT` / organización `SUSPENDED` devuelven `null`/`404`. `0` cambios SQL/migraciones/OpenAPI.
2. **`AMB-P408-08` (entrada desde `/retos/[slug]`):** `buildRetoRegisterHref` dirige `ANONYMOUS` a `/entrar?returnTo=${encodeURIComponent('/inscripciones/' + eventId + '/modalidad')}`, usuarios autenticados no-`ADMIN` a `/inscripciones/${eventId}/modalidad`, y `ADMIN` (`isAuthenticated && !canManageFavourites`) queda sin enlace activo con aviso coherente (`REGISTRATION_ADMIN_NOTICE_ES`).
3. **`AMB-P408-02` (borrador y gratuita inline):** `"Guardar borrador y salir"` enlaza a `/retos/${eventSlug}` (nunca `/mis-retos`). En Paso 4 con `totalCents === 0`, `POST .../confirm-free` (`Idempotency-Key` UUID, `{ knownPriceTierId }`) renderiza una vista inline duradera `CONFIRMED` con código (`registrationCode`), modalidad, desglose, fecha `Europe/Madrid` y enlaces `/retos/${eventSlug}` y `/explorar`, idéntica tras `F5` releído de BD (`0` navegación a `/resultado`).
4. **`AMB-P408-03` (tarifa vigente `INV-04`):** ante `priceChangedSinceDraft` o `409 PRICE_TIER_CHANGED` en Paso 3 o Paso 4, el botón `"Actualizar importe con tarifa vigente"` reutiliza `PATCH .../modality` con el mismo `eventModalityId` y rota `Idempotency-Key` al cambiar `priceTierId`.
5. **`AMB-P408-04` (pago seguro `INV-05`):** `totalCents > 0` invoca `POST .../checkout` con `Idempotency-Key` UUID (`crypto.randomUUID()`) y `{ knownPriceTierId }`, esperando `201`. Un helper local puro en `src/components/registration/registration-client.ts` valida estrictamente `checkoutUrl` (`https:`, hostname exacto `checkout.stripe.com`, `port === ""`, `username === ""`, `password === ""`, `1..2048` chars) **sin importar `@/modules/payments` ni `@/shared/contracts/payments`**. `0` inputs de tarjeta.
6. **`AMB-P408-05` (Paso 2 y `D1-09`):** prefill desde `draft.participant` o `getMyProfile` (`404 PROFILE_NOT_FOUND` -> vacío); `email` arranca vacío y obligatorio; bloquea `emergencyContact.trim().length > 120` cuando `alsoSaveToProfile === true` (defecto latente en `AthleteProfileResponseSchema`); hint explícito sobre qué campos actualiza `alsoSaveToProfile`; `0` inputs `municipality`, DNI/NIE/pasaporte/salud.
7. **`AMB-P408-06` (Paso 3):** `DialogSheet` de reglamento/cancelación accesible (`Escape`, botón `"Entendido"`), `0` enlace `/privacidad`, checkboxes nunca premarcados, solo llama `POST .../review` (`knownPriceTierId`, `"v1.0-synthetic"`, `communicationsConsentVersion: acceptEventCommunications ? "v1.0-synthetic" : null`, `0` llamadas a `/api/v1/athlete/consents`).
8. **`AMB-P408-07` (`PENDING_PAYMENT` expirado):** countdown activo `reservedUntilUtc` (`TTL 15m`) con aviso honesto en `?checkout=cancelled`. Si expira, `"Cancelar intento y empezar de nuevo"` invoca `POST .../cancel`; ante `409`, relee obligatoriamente `GET /api/v1/registrations/${draftId}` antes de afirmar cancelación o confirmar estado.
9. **`CONFLICTO-2` y contraste `D1`:** `0` `[role="alert"]` en el diff (todo `<InlineAlert>` pasa `liveMode="polite"` o `liveMode="off"`; `FormErrorSummary` solo para validación cliente al enviar). Corregido en `RegistrationWizardShell.tsx:173` el subtítulo sobre `sand.300` (`text-[var(--oak-text-secondary)]` `4.49:1` -> `text-[var(--oak-text-brand)]` `8.97:1`) tras detección real de `axe-core` en `VP-01`.

## 3. Verificación reproducible

- `corepack pnpm run format:check`: `PASS` (`All matched files use Prettier code style!`)
- `corepack pnpm run lint`: `PASS` (`files=331, errors=0, warnings=0`)
- `corepack pnpm run typecheck`: `PASS` (`exit 0`)
- `corepack pnpm run test:contract`: `PASS (11/11)`
- `corepack pnpm run security:sca`: `PASS (high=0, critical=0, moderate=6, low=1)`
- `corepack pnpm run security:sast`: `PASS (6/6)`
- `corepack pnpm run security:secrets`: `PASS (files=745, findings=0, gitleaks=NOT_INSTALLED_IN_LOCAL_PATH)`
- `corepack pnpm exec vitest run tests/integration/catalog-discovery.test.ts --project integration --no-file-parallelism`: `PASS (15/15)` *(corrida sobre `src/modules/catalog/**`, sin cambios posteriores en `catalog`)*
- `corepack pnpm run test:unit`: `PASS (41/41 suites, 376/376 tests, failures=0, errors=0)` *(corrida previa a la partición de `registration-wizard-branches.test.tsx`)*
- `corepack pnpm exec vitest run tests/unit/registration-wizard.test.tsx tests/unit/registration-wizard-branches.test.tsx --project unit`: `PASS (2/2 suites, 36/36 tests, 17.08s; registration-wizard-branches: 22 tests, máx. 796ms)` *(tras `PEER_REVIEW FAIL c9d7b768`)*
- `corepack pnpm run test:coverage` *(paralelismo por defecto, sin `--no-file-parallelism`)*: `PASS (41/41 suites, 389/389 tests, 73.87s, 0 timeouts; registration-wizard-branches: 22 tests, 316ms–1730ms, máx. 1730ms < 5000ms)`
  - **Global:** `98.52%` Lines (`9449/9590`) / `98.50%` Statements (`9610/9756`) / `99.05%` Functions (`1686/1702`) / `95.36%` Branches (`7468/7831`)
  - **Diff `src/` (`git diff -U0 master -- src/`):** **`97.05%` Lines (`954/983`) / `93.15%` Branches (`830/891`)**
    - `src/modules/catalog/application/get-public-event-detail-by-id.ts`: `100.00% L / 100.00% B`
    - `src/modules/catalog/infrastructure/catalog-repository.ts` (diff): `100.00% L / 96.67% B`
    - `src/components/catalog/catalog-format.ts` (diff): `100.00% L / 100.00% B`
    - `src/components/catalog/RetoDetailCtaPanel.tsx` (diff): `100.00% B` (`0` líneas añadidas ejecutables fuera de ramas)
    - `src/components/registration/registration-ssr.ts`: `100.00% L / 94.44% B`
    - `src/components/registration/registration-client.ts`: `96.35% L / 91.59% B`
    - `src/components/registration/RegistrationWizardShell.tsx`: `96.67% L / 96.00% B`
    - `src/components/registration/RegistrationModalityStep.tsx`: `94.05% L / 94.74% B`
    - `src/components/registration/RegistrationParticipantStep.tsx`: `96.83% L / 90.67% B`
    - `src/components/registration/RegistrationReviewStep.tsx`: `98.08% L / 93.85% B`
    - `src/components/registration/RegistrationPaymentStep.tsx`: `97.45% L / 95.83% B`
    - `src/app/inscripciones/[eventId]/{modalidad,datos,revision,pago}/page.tsx`: `91.67%–93.75% L / 81.82%–88.89% B` (únicas líneas no cubiertas: guardas defensivas inalcanzables `if (!resolution.draft)` tras `resolveWizardSsrContext`)
    - `src/app/inscripciones/[eventId]/{modalidad,datos,revision,pago}/{loading,error}.tsx`: `100.00% L / 100.00% B`
- `corepack pnpm run build`: `PASS` (Next.js 16.4.6 Turbopack; rutas dinámicas `ƒ /inscripciones/[eventId]/{datos,modalidad,pago,revision}`, sin `layout.tsx` ni `resultado`)
- `OAK_UPDATE_EVIDENCE=1 corepack pnpm exec playwright test tests/e2e/registration-wizard.spec.ts --project=chromium-desktop --retries=0`: `PASS (3/3, 1.6m, engine=system-chrome)`
  - Matriz `axe-core` WCAG 2.2 AA (`4` rutas × `5` viewports `320, 390, 768, 1200, 1440`): **`20/20` checks, `blockingCriticalSeriousTotal=0`, `violations=[]` en todas las comprobaciones, `alertRolesTotal=0`, `tooSmallTargets=[]`, `0` overflow, `h1Count=1`**.
  - Zoom `200%` (`600x400`), `prefers-reduced-motion: reduce`, `DialogSheet` teclado/`Escape`, `confirm-free` real + `F5`, `409 PRICE_TIER_CHANGED` (simulado vía `page.route`), `503` real sin `STRIPE_SECRET_KEY`, `checkoutUrl` segura (simulada vía `page.route`), `PENDING_PAYMENT` expirado cancel real contra PostgreSQL efímero y negativos `302/403/404`.
- `tests/e2e/discovery-catalog.spec.ts --project=chromium-desktop --retries=0` (contra `startLocalE2eStack()`): `PASS (5/5, 30.8s, engine=system-chrome)`
- `corepack pnpm run test:e2e:critical`: `PASS (expected=26 unexpected=0 flaky=0 skipped=0 engine=system-chrome)`
- `corepack pnpm run test:a11y`: `PASS (tests=8 matrix=30/30 blockingCriticalSerious=0 engine=system-chrome)`

## 4. Evidencia visual y de accesibilidad (`docs/evidence/W04/P4-008/`)

- `axe-wizard-report.json` (`20/20` checks, `0` violaciones totales, `0` `[role="alert"]`)
- `wizard-modalidad-390.png`, `wizard-modalidad-1440.png`
- `wizard-datos-390.png`, `wizard-datos-1440.png`
- `wizard-revision-390.png`, `wizard-revision-1440.png`
- `wizard-pago-free-390.png`, `wizard-pago-free-1440.png`
- `wizard-pago-confirmed-1440.png` (confirmación inline `CONFIRMED` duradera con código)
- `wizard-pago-expired-1440.png` (reserva temporal caducada + acción de cancelación)

## 5. Limitaciones, simulaciones etiquetadas y rollback

- **Intercepciones simuladas en `registration-wizard.spec.ts` (`page.route`):**
  - `409 PRICE_TIER_CHANGED` en `POST /api/v1/registrations/[id]/review` (simula cambio concurrente de tarifa durante el flujo E2E; la recuperación posterior sí ejecuta `PATCH .../modality` real).
  - Redirección `https://checkout.stripe.com/c/pay/cs_test_oak_simulated` en `POST .../checkout` y HTML simulado de `checkout.stripe.com` (etiquetados como simulados; la llamada previa sin `STRIPE_SECRET_KEY` verifica el `503` real del backend).
- **Preparación de `PENDING_PAYMENT` expirado en E2E:** en el PostgreSQL local efímero (`ownedStack.pgPort`), el test aplica `UPDATE public.registrations` dentro de una transacción con `request.jwt.claims = {"role":"service_role","scope":"MIGRATION_OR_SEED"}` para respetar el trigger `oak_guard_registrations_update` (P2-002 P2); posteriormente la página y `POST /api/v1/registrations/[id]/cancel` operan 100 % reales.
- **Streaming RSC de `redirect()` y `notFound()`:** al existir `loading.tsx` en las 4 rutas del wizard sin `experimental.authInterrupts`, Next.js 16 envía HTTP `200` inicial al streamear el redirect RSC o el boundary `404` (mismo patrón documentado en `docs/evidence/W04/P4-007/summary.md`). Las pruebas E2E validan tanto la redirección real a `/entrar?returnTo=...` como el contenido `404` sin fuga de datos.
- **`<next-route-announcer>` nativo de Next.js:** Next.js monta un `<div id="__next-route-announcer__" role="alert">` fuera de `header/main/footer`, por lo que las aserciones E2E comprueban `header [role='alert'], main [role='alert'], footer [role='alert']` = `0`.
- **Cobertura `ADMIN`:** `tests/e2e/support/local-stack.ts` (fuera de `allowed_paths`) solo aprovisiona un usuario `ATHLETE`; la guarda `ADMIN -> StateShell kind="403"` y la ocultación del enlace en `RetoDetailCtaPanel` se prueban unitariamente en `tests/unit/reto-detail.test.tsx`, `tests/unit/registration-wizard.test.tsx` y `tests/unit/registration-wizard-branches.test.tsx`.
- **`gitleaks`:** no instalado localmente (`gitleaks=NOT_INSTALLED_IN_LOCAL_PATH`); escáner secreto nativo ejecutado sobre `745` archivos con `0` hallazgos.
- **Rollback:** `git revert <merge_sha>` (sin migraciones SQL ni cambios destructivos).
- **Pendientes:** Revisión independiente por `qa-e2e` y veredicto de `release-guardian`.
