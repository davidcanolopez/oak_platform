# Resumen de evidencia — P3-006 (Página pública `/explorar`)

## 1. Alcance implementado

- **Rama:** `feat/p3-006-explorar-catalog` sobre `master @ 16fddbf`.
- **Owner:** `frontend` · **Reviewer independiente:** `qa-e2e` (`PENDIENTE`) · **Release Guardian:** `release-guardian` (`PENDIENTE`).
- **Archivos creados (10):**
  - `src/app/explorar/page.tsx`
  - `src/components/catalog/ExplorarActiveFilters.tsx`
  - `src/components/catalog/ExplorarFilterPanel.tsx`
  - `src/components/catalog/ExplorarPagination.tsx`
  - `src/components/catalog/ExplorarResultsGrid.tsx`
  - `tests/unit/explorar-catalog.test.tsx`
  - `docs/agentic/packets/P3-006.md`
  - `docs/evidence/W04/P3-006/summary.md`
  - `docs/evidence/W04/P3-006/approvals.md`
  - `docs/evidence/W04/P3-006/commands.txt`
- **Archivos modificados (6):**
  - `src/components/catalog/HomeHeader.tsx` (props opcionales retrocompatibles `activeNav` y `loginHref`)
  - `src/components/catalog/HomeFooter.tsx` (prop opcional retrocompatible `loginHref`)
  - `src/components/catalog/catalog-format.ts` (helpers de formato, 55 municipios Madrid, parseo/sanitización URL con `PublicCatalogSearchQuerySchema`, serialización limpia, chips eliminables y `returnTo` seguro)
  - `src/components/catalog/index.ts` (re-exportaciones `Explorar*`)
  - `tests/e2e/a11y-responsive.spec.ts` (`"/explorar"` añadido a `ROUTES`)
  - `scripts/ci/run-a11y-checks.ts` (autorizado por el orquestador: añadido `"/explorar"` y `expectedMatrixChecks = a11yRoutes.length * viewportsCount` -> `25/25`)
- **Archivos prohibidos intactos:** `0` cambios en migraciones SQL, backend/API routes, `src/app/page.tsx`, `src/modules/**`, `src/shared/**`, `src/components/ui/**`, `src/components/auth/**`, `package.json`, `sites/**`, `CONTRACT_FREEZE_V1`, `oak-api.v1.json`, `TASK_BOARD.md`, `GATE_STATUS.md`.

## 2. Decisiones técnicas y cumplimiento `D0` / `D1` / `SEC-CTRL-12`

1. **Reutilización estricta de contratos reales del repositorio:** Usa `DISCIPLINES`, `EVENT_LEVELS`, `CATALOG_DISTANCE_BUCKETS` (`["hasta-10k", "10k-25k", "mas-25k"]`), `CATALOG_SORT_ORDERS` (`["fecha_asc", "precio_asc", "distancia_asc"]`), `MADRID_MUNICIPALITIES_NORMALIZED` (`55` municipios), `PublicCatalogSearchQuerySchema` y `searchPublishedEvents` (`createPgCatalogRepository`, `createAnonymousActorContext`, `enforceRateLimit: false`, `clientIp: "ssr-explorar"`).
2. **Degradación segura ante URLs inválidas o contradictorias:** `parseExplorarSearchParams` ignora parámetros desconocidos y cadenas vacías del `<form method="get">`, detecta duplicados (`string[]`), rangos contradictorios (`fechaDesde > fechaHasta`, `distMinKm > distMaxKm`) y valores fuera de allowlist, restablece solo los filtros inválidos conservando los válidos y muestra `InlineAlert` accesible (`role="status"`) en español sin devolver `500`.
3. **UX accesible y responsive (`320 px..1440 px` + zoom `200 %`):** Formulario de mejora progresiva (`GET /explorar`) inline en tablet/desktop y en `DialogSheet` (`variant="sheet"`, foco atrapado y cierre `Escape`) en móvil; resumen `X retos encontrados` + orden activo + chips eliminables y paginación `Anterior`/`Siguiente` mediante enlaces nativos que preservan los filtros; aplicar filtros/orden reinicia `pagina=1`. Todos los targets miden `>= 48x48 px` (incluido el breadcrumb `Inicio > Explorar`).
4. **Estados `empty` / `filtered-empty` / `error` y favoritos:** `EventCard` con fecha en `Europe/Madrid`, importe entero `EUR` y acción de favorito que redirige a `/entrar?returnTo=...` preservando query actual + `intent=fav&eventId=...` validada contra `SafeInternalReturnTo` (`<= 512` chars). `StateShell asPageShell={false}` cubre vacío sin filtros, vacío con filtros (`Limpiar filtros`), página fuera de rango (`Volver a la primera página`) y error BD sin filtrar secretos ni trazas.
5. **Frontera `SEC-CTRL-12` y marca:** `0` imports directos de `pg`, `@supabase/*`, `admin-client` ni `infrastructure/*` en presentación; `0` `#FFFFFF`/`#000000`, `0` `fonts.googleapis`, `0` glifos Unicode UI, `0` mapa/IA, `0` `/soporte`, `0` `BANNED_DECK_TERMS`, `muted.700` restringido a `surface.raised`.

## 3. Verificación reproducible

- `format:check`: `PASS` (`All matched files use Prettier code style!`)
- `lint` (`--max-warnings=0`): `PASS` (`0` errores, `0` warnings; revalidado post-Prettier en `security:sast`, `files=152`)
- `typecheck`: `PASS` (`tsc --noEmit`)
- `test:unit`: `PASS` (`15/15` suites, `163/163` tests)
- `test:coverage`: `PASS` — **Diff `P3-006` (`9` archivos `src/`): `99.22 %` L (`256/258`), `97.51 %` B (`196/201`), `100.00 %` F (`44/44`), `99.24 %` S (`261/263`)**. Global: `98.44 %` L / `94.72 %` B / `98.85 %` F / `98.34 %` S.
- `build`: `PASS` (`Next.js 16.4.6 Turbopack`, `ƒ /explorar` dinámica)
- `test:a11y`: `PASS` (`8/8`, matriz `25/25`, `blockingCriticalSerious=0`, zoom `200 %`, `prefers-reduced-motion`; ruta `/explorar`: `totalViolations=0`, `blockingCount=0`, `h1Count=1`, `overflow=false` en los `5` viewports `320x568..1440x900`)
- `test:e2e:critical`: `PASS` (`14/14`, `0` unexpected, `0` flaky, `0` skipped, `system-chrome`)
- `security:sast`: `PASS (6/6)` (`ESLint exit=0 files=152 errors=0 warnings=0`, `tsc=0`, `0` leaks `SEC-CTRL-12`)
- `security:secrets`: `PASS` (`files=450, findings=0`; `gitleaks` no instalado en `PATH` local)
- Higiene LF / sin BOM / D1 color-font / `BANNED_DECK_TERMS`: `PASS` (`13/13` archivos)

## 4. Rollback y limitaciones conocidas

- **Rollback:** Cerrar la PR sin fusionar o revertir el commit con `git revert`; `0` cambios en BD, seeds ni contratos congelados.
- **Limitaciones honestas:**
  - `local-stack.ts` ejecuta E2E/a11y sin eventos sembrados, por lo que en Chromium vivo `/explorar` valida la rama `empty` (`StateShell`); las ramas `ready`, `filtered-empty`, página fuera de rango, alerta de filtros inválidos/contradictorios, `DialogSheet` móvil, paginación y `error` quedan cubiertas en `tests/unit/explorar-catalog.test.tsx`.
  - Solo Chromium (`system-chrome`) está disponible en local Windows; `firefox`/`webkit` y `gitleaks` permanecen en CI Linux.
  - Los veredictos de `qa-e2e` y `release-guardian` siguen `PENDIENTE` (prohibida la autoaprobación).