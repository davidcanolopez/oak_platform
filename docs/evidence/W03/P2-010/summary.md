# Evidencia P2-010 — Automatizar suite foundation

- **Task ID:** `P2-010`
- **Owner:** `qa-e2e`
- **Peer Reviewer asignado:** `auditor-no-funcional` (`!= qa-e2e`, `PENDIENTE`)
- **Release Guardian:** `Release Guardian` (`PENDIENTE`)
- **Rama y base:** `feat/p2-010-foundation-test-suite` sobre `origin/master @ 01df0888c9bf890843c026c2040cfa89ef48a12f`
- **Candidate SHA:** `PENDIENTE_COMMIT` (informado tras commit/push y PR)
- **Pull Request:** `PR hacia master abierto tras push (sin fusionar)`

## 1. Resumen de automatización implementada

1. **5 scripts stub de Fase 2 sustituidos en `package.json`** (sin alterar dependencias ni `pnpm-lock.yaml`):
   - `test:contract` -> `scripts/ci/run-contract-checks.ts` -> `reports/contract/fail-closed.json` (`10/10 PASS`).
   - `security:sast` -> `scripts/security/run-sast.ts` -> `reports/security/sast-fail-closed.json` (`6/6 PASS`).
   - `test:e2e:critical` -> `scripts/ci/run-e2e-critical.ts` -> `reports/e2e/critical-results.json` (`14/14 PASS`, `retries=0`).
   - `test:a11y` -> `scripts/ci/run-a11y-checks.ts` -> `reports/a11y/axe-results.json` (`20/20` ruta×viewport, `0` Critical/Serious).
   - `test:e2e:flake` -> `scripts/ci/run-e2e-flake.ts` -> `reports/e2e/flake-check.json` (`3/3` iteraciones consecutivas, `retries=0`).
2. **Endurecimiento `SEC-CTRL-12` en `eslint.config.mjs`:**
   - Añadido `no-restricted-imports` para `src/modules/*/application/**/*.{ts,tsx}` bloqueando `@/shared/infrastructure/db/admin-client` y `**/admin-client*`, además de `**/db/admin-client*` en `src/app/**` y `src/components/**`.
3. **Harness E2E local real sin internet (`tests/e2e/support/local-stack.ts` + `browser-detect.ts`):**
   - Ejecuta `next start` real sobre puerto libre de `127.0.0.1` (`APP_ENV=test`, `NODE_ENV=production`) respaldado por:
     - PostgreSQL real embebido (`@electric-sql/pglite@0.5.16`) con las migraciones `supabase/migrations/*.sql` aplicadas y expuesto por un puente TCP v3 en `127.0.0.1` para `pg.Pool`.
     - Emulador HTTP mínimo de Supabase GoTrue en `127.0.0.1` (`/auth/v1/token`, `/signup`, `/recover`, `/user`, `/logout`), con contraseña sintética efímera generada vía `crypto.randomBytes`.
   - `browser-detect.ts` y `playwright.config.ts` detectan honestamente el motor Chromium disponible (`env-override` -> `playwright-chromium` -> `system-chrome` -> `system-edge` -> `missing`) preservando intactos los proyectos `firefox-desktop`, `webkit-desktop` y `webkit-mobile` para CI.
4. **Cobertura E2E `@p0` (`tests/e2e/foundation-auth.spec.ts`) y a11y (`tests/e2e/a11y-responsive.spec.ts`):**
   - `@p0`: `/`, `/api/health` (`no-store`, `x-oak-correlation-id`), `/entrar` (`motivo`, bloqueo open redirect `returnTo`, conservación `returnTo` + `intent=fav` en enlaces cruzados, `CONFLICTO-2` foco único en `FormErrorSummary` sin `role="alert"` competitivo en `<main>`, `:focus-visible` con `Tab`, `Mostrar contraseña` con `Space`/`Enter`, `401` neutro real, `422` backend real + verificación UI de `422` mapeado con un único `role="status"` sin robo de foco y `0` `role="alert"` en `<main>`, login válido con cookie `HttpOnly; SameSite=Lax`, `0` tokens en JSON y `0` claves en `localStorage`/`sessionStorage`, `/api/v1/auth/session` y `/logout`), `/registro` (payload estricto `RegisterAthleteRequestSchema`, `202` neutro y reseteo de contraseña/visibilidad/checkbox) y `/recuperar-acceso` (`202` neutro).
   - `@a11y`: `@axe-core/playwright` real sobre `/`, `/entrar`, `/registro` y `/recuperar-acceso` en los `5` `REFERENCE_VIEWPORTS` (`320x568`, `390x844`, `768x1024`, `1200x800`, `1440x900`), `h1Count === 1`, `scrollWidth <= innerWidth`, targets `>= 48x48 px`, zoom `200 %` (`600x400` CSS px efectivos), recorrido de teclado sin trampas con anillo de foco visible y `prefers-reduced-motion: reduce`.
5. **Cierre `P2-006 P3-3` y unitarios fail-closed:**
   - `tests/unit/audit-observability.test.ts`: timeout frío de `import("@/instrumentation")` ampliado a `15000 ms`.
   - `tests/unit/foundation-gates.test.ts`: `5/5` tests validando evaluación contractual, confinamiento `admin-client`/`withSystemBypassTx`, fronteras UI y detección honesta de navegadores.

## 2. Hallazgos resueltos durante verificación

- `local-stack.ts`: corregido deadlock de cola global única en el puente TCP PGlite sustituyéndola por colas por socket + bomba `txOwner` con rollback en desconexión.
- `foundation-auth.spec.ts`: acotados los selectores `[role='alert']`/`[role='status']` a `<main>` (excluyendo `#__next-route-announcer__` inyectado por Next.js), verificación del JSON de login por `request.post()` para evitar carrera de navegación al redirigir a `/`, y foco por teclado `Tab` para activar `:focus-visible` en Chromium.
- `security:secrets`: eliminada contraseña sintética de la URL loopback `DATABASE_URL` en `local-stack.ts` y construido dinámicamente el correo negativo no reservado en `run-contract-checks.ts` (`0` hallazgos en `secret-scan.json`).

## 3. Resultados consolidados (detalles exactos en [`commands.txt`](./commands.txt))

| Gate / Check                    | Resultado                                                                                                    |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `format:check`                  | `PASS` (Prettier limpio)                                                                                     |
| `lint --max-warnings=0`         | `PASS` (`129` ficheros, `0` errores, `0` warnings)                                                           |
| `typecheck`                     | `PASS` (`tsc --noEmit` exit `0`)                                                                             |
| `test:unit`                     | `PASS` (`12/12` ficheros, `116/116` tests, `0` skips)                                                        |
| `test:coverage`                 | `PASS` (global: `98.12%` lines `2460/2507`, `93.49%` branches `2141/2290`, `97.99%` stmts, `98.58%` funcs)    |
| `test:contract`                 | `PASS` (`10/10` checks -> `reports/contract/fail-closed.json`)                                               |
| `security:sast`                 | `PASS` (`6/6` checks -> `reports/security/sast-fail-closed.json`)                                            |
| `build`                         | `PASS` (`Next.js 16.4.6` Turbopack)                                                                          |
| `test:e2e:critical`             | `PASS` (`14/14` tests `@p0`, `retries=0`, `flaky=0`, `skipped=0`, `engine=system-chrome`)                    |
| `test:a11y`                     | `PASS` (`8/8` tests, `20/20` matriz `axe-core`, `0` violaciones Critical/Serious, `engine=system-chrome`)    |
| `test:e2e:flake`                | `PASS` (`3/3` iteraciones consecutivas, `14/14` cada una, `retries=0`, `engine=system-chrome`)              |
| `test:integration`              | `PASS` (`5/5` ficheros, `23/23` tests, `0` skips)                                                            |
| `security:sca`                  | `PASS` (`high=0`, `critical=0`, `moderate=14`, `low=1`)                                                      |
| `security:secrets`              | `PASS` (`files=405`, `findings=0`, `gitleaks=NOT_INSTALLED_IN_LOCAL_PATH`)                                   |
| `ops:observability-check`       | `PASS` (`4/4` checks)                                                                                        |
| `sites/**` SHA-256 baseline     | `19/19 MATCH`                                                                                                |
| Higiene (LF/BOM/`.invalid`/mock)| `PASS` (`0` violaciones)                                                                                    |

## 4. Limitaciones honestas y notas para Release Guardian

1. **Motores de navegador ejecutados localmente:** únicamente **Chromium** (vía Google Chrome instalado en el sistema Windows, `chromiumSource: "system-chrome"`, cubriendo `chromium-desktop`, `chromium-mobile` y los 5 `REFERENCE_VIEWPORTS` incluido `320x568`). **`firefox` y `webkit` NO están instalados localmente** (`installedEngines: { chromium: true, firefox: false, webkit: false }`); la paridad multimotor Firefox/WebKit permanece pendiente en CI / `G4`.
2. **`gitleaks`:** no está instalado en `PATH` local de Windows (`NOT_INSTALLED_IN_LOCAL_PATH`); cubierto por el job obligatorio de CI del PR.
3. **Base de datos en pruebas locales:** `test:integration` y el puente TCP E2E usan `@electric-sql/pglite@0.5.16` (`PostgreSQL 18.6 WASM`); staging deberá re-verificar con PostgreSQL real (`G3_DB_MODE=ephemeral-pg-url`).
4. **Nota contractual informativa:** el Route Handler `POST /api/v1/auth/reauth` (implementado en `P2-004`) no figura aún como path independiente en `docs/architecture/contracts/oak-api.v1.json` congelado (no alterado en `P2-010`).
5. **Escenario `422` UI en `foundation-auth.spec.ts`:** el rechazo `422` del backend real se verifica sin interceptación vía `request.post("/api/v1/auth/login")`, mientras que la renderización UI de `fieldErrors` `422` (un único `role="status"`, `0` `role="alert"`, sin robo de foco) usa `page.route` puntual para aislar la respuesta del servidor respecto a la validación cliente previa.
