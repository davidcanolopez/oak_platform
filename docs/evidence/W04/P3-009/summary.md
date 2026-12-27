# Resumen de evidencia — P3-009 (`PASS` local sobre `master @ ea48e1e2`, pendiente de revisión independiente)

## 1. Cambios implementados dentro de `allowed_paths`

- **Rama:** `feat/p3-009-discovery-e2e-v2` desde `origin/master` (`ea48e1e224b3d422ccc9e88e131c67100fc317e5`, que integra `P3-MNT-02` `81c12a5`, `P3-MNT-03` `69ac4ee` y `P3-MNT-01` `ea48e1e`).
- **Archivos modificados/creados (8 exactos en `allowed_paths`):**
  - `tests/e2e/support/local-stack.ts` (reutiliza `seedDeterministicDataset` sobre `data/fixtures/oak-seed.v1.json` + 7 eventos sintéticos futuros `> 2027-06-19` vía `pglite.transaction` directo para cumplir `SEC-CTRL-12` sin `admin-client`/`withSystemBypassTx`, manteniendo `E2E_VERIFIED_ATHLETE_ID` y `E2E_VERIFIED_ATHLETE_EMAIL` compatibles con `foundation-auth.spec.ts` `14/14 PASS`).
  - `tests/e2e/discovery-catalog.spec.ts` (suite Playwright `@p0` + `@p1`: `/` -> `/explorar` + búsqueda GET + filtros URL + paginación real `Página 1 de 2` / `Página 2 de 2` + recuperación ante parámetros inválidos y rangos contradictorios por separado; ficha `/retos/[slug]` en `PUBLISHED`, agotado, `CLOSED`, `CANCELLED`, `COMPLETED`, `DRAFT -> 404` e inexistente `-> 404`; favoritos `intent=fav` end-to-end desde `/explorar` vía `pendingIntent` atómico en `POST /api/v1/auth/login` capturado con pass-through `page.route` + `route.fetch()` e idempotencia `PUT 200`, y desde `/retos/[slug]` vía `PUT 200` cliente, persistencia tras recarga y `DELETE 200` hasta estado vacío + redirect fail-closed de `/mis-retos/favoritos`; `DialogSheet` móvil `320px`/`390px` + `Escape` + chips eliminables; recorrido por teclado y `prefers-reduced-motion: reduce`; `test.setTimeout(90_000)` en los tests multinavegación para evitar falsos timeouts de 30 s bajo contención PGlite).
  - `tests/e2e/a11y-responsive.spec.ts` (añade `/retos/trail-puentes-viejas-lozoya`, aserta `6` tarjetas en `/`, `12` tarjetas + paginación en `/explorar`, `h1 === "Trail Puentes Viejas"` en detalle, sanea `/` -> `-` en el nombre de adjuntos axe y fija `test.setTimeout(90_000)` por viewport al recorrer 6 rutas con axe-core).
  - `scripts/ci/run-a11y-checks.ts` (añade `/retos/${E2E_PUBLISHED_EVENT_SLUG}` a `a11yRoutes` -> matriz dinámica `6 * 5 = 30`).
  - `docs/agentic/packets/P3-009.md` y `docs/evidence/W04/P3-009/{summary.md,approvals.md,commands.txt}`.
- **Archivos prohibidos intactos:** `0` cambios en `src/**`, `supabase/**`, `CONTRACT_FREEZE_V1`, `sites/**`, `package.json`, `pnpm-lock.yaml`, `TASK_BOARD.md`, `GATE_STATUS.md` y `tests/e2e/foundation-auth.spec.ts`.

## 2. Verificación ejecutada sobre `ea48e1e2` y resultados exactos

| Check | Resultado | Detalle |
| --- | --- | --- |
| `install --frozen-lockfile --prefer-offline` | `PASS` | `Packages: +976`, `Done in 1m 50.4s` (`pnpm@10.34.9`). |
| `format:check` | `PASS` | `All matched files use Prettier code style!` (se re-ejecuta tras actualizar docs). |
| `lint` (`--max-warnings=0`) | `PASS` | `0` errores, `0` warnings (se re-ejecuta tras actualizar docs). |
| `typecheck` | `PASS` | `tsc --noEmit` exit `0`. |
| `security:sca` | `PASS` | `high=0, critical=0, moderate=5, low=1`. |
| `security:sast` | `PASS (6/6)` | `ESLint exit=0 files=175 errors=0 warnings=0`, `SEC-CTRL-12` confinado. |
| `security:secrets` | `PASS` | `files=510, findings=0, gitleaks=NOT_INSTALLED_IN_LOCAL_PATH`. |
| `test:unit` | `PASS` | `18/18` archivos, `211/211` tests. |
| `build` | `PASS` | `Next.js 16.4.6 (Turbopack)`. |
| `test:a11y` (matriz `30/30`) | `PASS` | `tests=8, matrix=30/30, blockingCriticalSerious=0, violationsTotal=0, overflows=0, badH1=0, engine=system-chrome` (confirma resueltos `DEF-P3-009-01` y `DEF-P3-009-02`). |
| `test:e2e:critical` (`retries=0`, desktop + mobile) | `PASS` | `expected=24, unexpected=0, flaky=0, skipped=0, engine=system-chrome` (`foundation-auth` `14/14` + `discovery-catalog` `@p0` `6/6` + `discovery-catalog` `@p1` `4/4` incluidos por título del `describe`). |
| Standalone `@p1` (`discovery-catalog.spec.ts`, `--grep "@p1 (mobile|keyboard)"`) | `PASS` | `4/4` en `21.2s` (`retries=0`, desktop + mobile). |
| `test:e2e:flake` (`--runs 3`, `retries=0`) | `PASS` | `3/3` iteraciones (`72/72` ejecuciones: `24/24` en `70043ms`, `24/24` en `80569ms`, `24/24` en `127001ms`, `0` flaky, `0` skipped). |

## 3. Defectos previos verificados resueltos y ajustes de prueba

### Defectos de `src/**` resueltos en `P3-MNT-02` (`81c12a5`, PR #46)
- **`DEF-P3-009-01` (P0 — RESUELTO):** `/explorar` ya no falla al omitir filtros opcionales; `GET /explorar` carga `12` retos en página 1 de 2 (`13` totales), filtra y pagina correctamente y degrada errores de URL con `HTTP 200`.
- **`DEF-P3-009-02` (P1 / G5 A11y — RESUELTO):** `RetoDetailHero.tsx` en `/retos/trail-puentes-viejas-lozoya` pasa `axe-core` con `0` violaciones (`critical`, `serious`, `moderate` o `minor`) en los 5 viewports (`320x568`..`1440x900`).

### Ajustes de test aplicados durante la verificación (sin debilitar aserciones ni tocar `src/**`)
1. `tests/e2e/a11y-responsive.spec.ts`: añadido `test.setTimeout(90_000)` en el bucle por viewport (antes alcanzaba el timeout por defecto de 30 s al cerrar la 6.ª ruta bajo 4 workers paralelos; las 30 capturas axe ya daban `0` violaciones).
2. `tests/e2e/discovery-catalog.spec.ts`:
   - separados los casos de parámetros de campo inválidos (`/explorar?disciplina=natacion&pagina=-3`) y rangos contradictorios (`/explorar?disciplina=running&fechaDesde=2027-06-01&fechaHasta=2027-05-01&distMinKm=30&distMaxKm=10`), verificando también que se conserva el filtro válido `disciplina=running`;
   - alineado el Paso A de `intent=fav` desde `/explorar?eventId=<uuid>` con el contrato real de `LoginForm` + `loginWithPassword` (`pendingIntent` guardado atómicamente en `POST /api/v1/auth/login` con `favouriteIntentApplied: true`), capturado de forma determinista con pass-through `page.route` + `route.fetch()` antes de `window.location.assign()` para evitar carreras de Chromium (`No resource with given identifier found`), manteniendo el chequeo explícito de idempotencia `PUT 200` y el Paso B cliente `PUT 200` desde `/retos/[slug]`;
   - añadido `test.setTimeout(90_000)` a los 4 tests multinavegación restantes tras detectar un timeout de 30 s en la iteración 2/3 del primer `flake` run (`discovery-catalog.spec.ts:83` con 9 navegaciones SSR bajo 4 workers PGlite), resultando en `3/3` (`72/72`) limpio en la siguiente ejecución.

## 4. Observaciones no bloqueantes (`P3`, no reparadas en `src/**`)

- **`OBS-P3-009-01` (P3, UX menor):** Cuando `/explorar` combina simultáneamente parámetros de campo inválidos (p. ej. `disciplina=natacion`) y rangos contradictorios (`fechaDesde > fechaHasta`), Zod omite `superRefine` en el primer pase y en el segundo (`src/components/catalog/catalog-format.ts:486-496`) cae al estado por defecto sin mostrar las frases específicas de rango contradictorio (sí devuelve `HTTP 200` y aviso genérico de filtros restablecidos).
- **`OBS-P3-009-02` (P3, prefetch pre-Fase 4):** Los `<Link>` de navegación disparan prefetch RSC a rutas futuras de Fase 4 (`/mis-retos`, `/trayectoria`, `/perfil`) que responden `404` en consola. Fuera del alcance de `P3-009`.

## 5. Limitaciones del entorno local y artefactos

- Entorno local Windows: solo `system-chrome` disponible (`firefox`/`webkit` y `gitleaks` no instalados localmente; se ejecutan en CI Linux).
- Informes locales generados en `reports/` (gitignored): `reports/a11y/axe-results.json`, `reports/e2e/critical-results.json`, `reports/e2e/flake-check.json`, `reports/security/{sca-audit,sast-fail-closed,secret-scan}.json`, `reports/unit/junit.xml`.
- Nota: `test:e2e:critical` se inició antes de la suspensión del equipo (`2026-12-26T15:27:04Z`) y finalizó al reanudarse (`2026-12-27T09:10:02Z`) con `24/24 PASS`, seguido inmediatamente por `test:e2e:flake` (`2026-12-27T09:10:11Z`–`09:14:48Z`, `3/3 PASS`) y `@p1` standalone (`4/4 PASS`, `21.2s`).