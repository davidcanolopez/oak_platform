# Resumen de evidencia — P3-MNT-02 (Hotfix `DEF-P3-009-01` y `DEF-P3-009-02`)

## 1. Alcance implementado

- **Rama:** `fix/p3-mnt-02-hotfix` creada exactamente desde `origin/master` (`3937e3af9d763f5b99a081b9a3e5c2cf4d476551`).
- **Owner:** `frontend` · **Reviewer independiente:** `qa-e2e` (`PENDIENTE`) · **Release Guardian:** `release-guardian` (`PENDIENTE`).
- **Archivos modificados (5):**
  - `src/components/catalog/catalog-format.ts` (nuevo tipo `RawCatalogSearchInput` y helper puro `toRawCatalogSearchInput`, re-exportados automáticamente por `export * from "./catalog-format"` en `src/components/catalog/index.ts`).
  - `src/app/explorar/page.tsx` (`loadExplorarCatalog` pasa `toRawCatalogSearchInput(query)` a `searchPublishedEvents`).
  - `src/components/catalog/RetoDetailHero.tsx` (los 5 bloques del `<dl>` colocan `<OakIcon>` dentro de `<dt>` y dejan los `<dd>` como hermanos directos del `<div>` de grupo).
  - `tests/unit/explorar-catalog.test.tsx` (tests anti-regresión para `toRawCatalogSearchInput`, `PublicCatalogSearchQuerySchema.safeParse` y ejecución del `searchPublishedEvents` real vía `vi.importActual`).
  - `tests/unit/reto-detail.test.tsx` (test anti-regresión verificando estructura estricta `<dl> > div > (dt | dd)` sin `<svg>` ni `<div>` anidados).
- **Archivos creados (4):**
  - `docs/agentic/packets/P3-MNT-02.md`
  - `docs/evidence/W04/P3-MNT-02/summary.md`
  - `docs/evidence/W04/P3-MNT-02/approvals.md`
  - `docs/evidence/W04/P3-MNT-02/commands.txt`
- **Archivos prohibidos intactos:** `0` cambios en `src/app/globals.css`, `src/components/catalog/HomeSearchForm.tsx`, `src/components/ui/**`, `tests/e2e/**`, `scripts/**`, `src/modules/**`, `src/shared/**`, `CONTRACT_FREEZE_V1` ni `sites/**`. (`src/components/catalog/index.ts` tampoco requirió cambios).

## 2. Causa raíz y corrección aplicada

1. **`DEF-P3-009-01` (`P0` — doble parseo con `null` en `/explorar`):**
   - `parseExplorarSearchParams` devuelve `PublicCatalogSearchQuery` con `null` en los 9 filtros opcionales omitidos (`q`, `disciplina`, `municipio`, `fechaDesde`, `fechaHasta`, `distancia`, `distMinKm`, `distMaxKm`, `nivel`).
   - `loadExplorarCatalog` reenviaba ese objeto con `null`s a `searchPublishedEvents`, que vuelve a validar con `PublicCatalogSearchQuerySchema.safeParse(rawQuery)` y rechaza `null` con errores Zod (`VALIDATION_ERROR` -> estado de error `"No hemos podido cargar el catálogo de retos"`).
   - Se añadió `toRawCatalogSearchInput(query)` en `catalog-format.ts` usando spreads condicionales (`!== null`) para omitir toda clave con `null` y emitir únicamente valores `string | number` válidos (compatible con `exactOptionalPropertyTypes`). `loadExplorarCatalog` lo aplica antes de llamar a `searchPublishedEvents`.
   - Test anti-regresión: comprueba además que `PublicCatalogSearchQuerySchema.safeParse(emptyParsed.query).success === false` (reproduce el defecto original) mientras `toRawCatalogSearchInput(...)` pasa `safeParse`, y ejecuta el `searchPublishedEvents` real en `loadExplorarCatalog` para 0 filtros, `disciplina=trail` y los 9 filtros activos simultáneamente.
2. **`DEF-P3-009-02` (`P1 / G5` — violaciones `axe-core` `definition-list` y `dlitem` en `RetoDetailHero`):**
   - En `RetoDetailHero.tsx:96-176`, cada `<div>` hijo de `<dl>` contenía `<OakIcon>` (`<svg>`) hermano de un `<div>` anidado que envolvía `<dt>` y `<dd>`, violando la especificación HTML de listas de definición.
   - Se reestructuraron los 5 bloques (`Inicio del reto`, `Cierre de inscripciones`, `Ubicación`, `Organización`, `Correo de contacto público`) moviendo `<OakIcon size={16} className="shrink-0 text-[var(--oak-text-brand)]" />` dentro de `<dt className="flex items-center gap-2 ..."><span>...</span></dt>` y eliminando el `<div>` interior para que cada `<div>` directo de `<dl>` tenga exclusivamente hijos directos `<dt>` y `<dd>`.
   - Se verificó en lectura que `RetoDetailPolicies.tsx` ya usa estructura `<dl> > div > (dt | dd)` válida.
   - Se ajustó `expectedLabels[index]` a `expectedLabels.at(index)` en `tests/unit/reto-detail.test.tsx` tras un warning inicial `security/detect-object-injection` de ESLint.

## 3. Verificación reproducible

Ver `commands.txt` para comandos exactos y salidas reales.

- `format:check`: `PASS` (`All matched files use Prettier code style!`)
- `lint` (`--max-warnings=0`): `PASS` (`0` errores, `0` warnings)
- `typecheck`: `PASS` (`tsc --noEmit` exit `0`)
- `security:sast`: `PASS (6/6)` (`ESLint exit=0 files=173 errors=0 warnings=0`, `tsc=0`, `0` hallazgos `SEC-CTRL-12`)
- `security:secrets`: `PASS` (`files=492, findings=0, gitleaks=NOT_INSTALLED_IN_LOCAL_PATH`)
- `test:unit`: `PASS` (`17/17` suites, `207/207` tests, `0` failures, `0` errors)
- `test:coverage`: `PASS` — **Diff `P3-MNT-02` (`3` archivos `src/`): `99.63 %` L (`272/273`), `97.63 %` B (`206/211`), `100.00 %` F (`45/45`), `99.64 %` S (`277/278`), `BELOW_90_COUNT=0`**. Global: `98.54 %` L (`3855/3912`), `95.02 %` B (`3116/3279`), `99.04 %` F (`729/736`), `98.46 %` S (`3908/3969`).
- `build`: `PASS` (`Next.js 16.4.6 Turbopack`, `ƒ /`, `ƒ /explorar`, `ƒ /mis-retos/favoritos`, `ƒ /retos/[slug]`)
- `test:a11y`: `PASS` en ejecución limpia (`tests=8, matrix=25/25, blockingCriticalSerious=0, engine=system-chrome`). Nota: la primera ejecución simultánea en frío agotó el timeout de 30 s en `VP-04` (`/recuperar-acceso`) por contención de CPU entre 4 workers (`blocking=0`, `matrix=25/25`); la re-ejecución inmediata pasó `8/8` (`32.1s`).
- `test:e2e:critical`: `PASS` (`expected=14, unexpected=0, flaky=0, skipped=0, engine=system-chrome`)

## 4. Rollback y limitaciones honestas

- **Rollback:** Cerrar la PR sin fusionar o revertir con `git revert`; `0` cambios en BD, migraciones ni contratos API.
- **Limitaciones honestas:**
  - `tests/e2e/**` y `scripts/**` están fuera de `allowed_paths`, por lo que `test:a11y` y `test:e2e:critical` validan en Chromium vivo las suites existentes de fundación (`/`, `/entrar`, `/registro`, `/recuperar-acceso`). La re-validación E2E/axe sembrada de `P3-009` sobre `/explorar` y `/retos/[slug]` con base de datos real queda a cargo de `qa-e2e` en la revisión de esta PR.
  - En local Windows solo está disponible `system-chrome` y no está instalado `gitleaks` en PATH; `firefox`, `webkit` y `gitleaks` se ejecutan en CI Linux.
  - Los veredictos independientes de `qa-e2e` y `release-guardian` siguen `PENDIENTE` (prohibida la autoaprobación).