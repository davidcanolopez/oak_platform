# Evidencia de ejecución — DEF-UNIT-FLAKE-FAV-UI (`fix/def-unit-flake-fav-ui`)

## 1. Resumen

- **Tipo / Prioridad:** `bug` / `P1` (`G2`, dictamen DoR `f9814089` READY condicionado)
- **Base SHA:** `eb7ec84a7750ac3154a2d904ee945fe51afd2745`
- **Rama:** `fix/def-unit-flake-fav-ui`
- **Estado de gobernanza:** `DESARROLLO -> PEER_REVIEW` (`approvals.md` en `PENDIENTE`; sin auto-aprobación ni merge)
- **Causa raíz:** en `src/components/catalog/FavouritesCatalogGrid.tsx`, `executeToggle` dependía de `[router, sessionReturnPath, setOverride]`, mientras `tests/unit/favourites-ui.test.tsx:55` devolvía una nueva referencia `{ push: routerPushMock }` en cada render. Tras resolver `EVENT_ID_1`, los re-renders por `setFeedback` / `finally setInFlightIds` recreaban `executeToggle` y re-disparaban el `useEffect` de `?intent=fav` (que además ocultaba `items` tras `itemsRef`), pudiendo leer `EVENT_ID_2` desde `window.location.search` antes de que llegaran los nuevos `items` y emitir un `PUT .../EVENT_ID_2` espurio.
- **Archivos tocados (estrictamente dentro de `allowed_paths`):**
  - `src/components/catalog/FavouritesCatalogGrid.tsx`: eliminada `itemsRef`; añadidas `routerRef` y `sessionReturnPathRef` actualizadas en `useEffect` (sin mutar `.current` durante render); `executeToggle` depende únicamente de `[setOverride]` leyendo `routerRef.current` y `sessionReturnPathRef.current` en el flujo 401; el `useEffect` de `?intent=fav` lee `items.find(...)` directamente con deps `[canManageFavourites, executeToggle, items]`. `FavouritesIntentHandler` (`L38-99`), JSX, CSS, `aria-*`, redirección anónima, aviso ADMIN, rollback optimista, `inFlightRef`, limpieza de URL y `FAVOURITE_SAVED_MESSAGE_ES` permanecen intactos.
  - `tests/unit/favourites-ui.test.tsx`: estabilizado `routerMock` (`const routerMock = { push: routerPushMock }; useRouter: () => routerMock`); en el test `auto-applies ?intent=fav...` se espera explícitamente `aria-pressed="true"` y `not.toHaveAttribute("aria-busy")` (evidencia de que `finally setInFlightIds` asentó) y el estado de `EVENT_ID_2`; añadido test de regresión con `vi.spyOn(nextNavigation, "useRouter")` devolviendo una referencia nueva en cada render (restaurado en `finally`), comprobando que tras resolver `EVENT_ID_1` y cerrar el aviso, mutar la URL a `EVENT_ID_2` y re-renderizar con mismos `items` no consume la URL ni llama a `fetch`, y al re-renderizar con `EVENT_ID_2` (`isFavourite: true`) limpia a `?disciplina=trail`, muestra `FAVOURITE_SAVED_MESSAGE_ES` y registra `0` llamadas `PUT .../EVENT_ID_2`. Sin `retries` ni `sleep`.
  - `docs/agentic/packets/DEF-UNIT-FLAKE-FAV-UI.md`
  - `docs/evidence/W05/DEF-UNIT-FLAKE-FAV-UI/{summary.md,commands.txt,approvals.md}`

## 2. Métricas de verificación

- `corepack pnpm install --frozen-lockfile --prefer-offline`: `PASS` (`EXIT 0`, `+976` paquetes reutilizados offline, `52.4s`, sin cambios en `pnpm-lock.yaml`)
- `corepack pnpm run format:check`: `PASS` (`EXIT 0`)
- `corepack pnpm run lint`: `PASS` (`EXIT 0`, `--max-warnings=0`, `react-hooks/refs`, `react-hooks/exhaustive-deps`, `react-hooks/set-state-in-effect` limpios)
- `corepack pnpm run typecheck`: `PASS` (`EXIT 0`, `tsc --noEmit`)
- `corepack pnpm run security:secrets`: `PASS` (`EXIT 0`, `reports/security/secret-scan.json`)
- `10x corepack pnpm exec vitest run --project unit tests/unit/favourites-ui.test.tsx`: `PASS` (`10/10` consecutivas, `19/19` tests en cada corrida, `0` fallos, `0` skips)
- `corepack pnpm exec vitest run --project unit --no-file-parallelism --coverage --coverage.reportsDirectory=reports/coverage --coverage.reporter=json-summary --coverage.reporter=lcov --coverage.reporter=text`: `PASS` (`EXIT 0`, `59/59` archivos, `521/521` tests, `0` skips, `246.68s`)
  - **Global:** `lines=98.51%` (`12566/12756`), `branches=95.00%` (`9880/10400`), `functions=98.76%` (`2162/2189`), `statements=98.46%` (`12756/12955`)
  - **`FavouritesCatalogGrid.tsx`:** `lines=98.92%` (`92/93`), `branches=96.72%` (`59/61`), `functions=100.00%` (`19/19`), `statements=98.94%` (`94/95`); no cubiertos preexistentes: línea `150`, ramas `L149(10,0)` y `L165(13,1)`
  - **Diff `src/components/catalog/FavouritesCatalogGrid.tsx`:** `8/8` líneas ejecutables cubiertas (`100.00%`: `L129, L130, L131, L134, L135, L136, L169, L211`), `0/0` nuevas ramas (archivo `96.72%` Branches >= `90%`)
- `corepack pnpm run build`: `PASS` (`EXIT 0`, Next.js `16.4.6` Turbopack; compilado en `14.2s`, TypeScript en `25.5s`)
- `corepack pnpm run test:e2e:critical`: `PASS` (`EXIT 0`, `retries=0`, `engine=system-chrome`, `28/28` PASS, `unexpected=0`, `flaky=0`, `skipped=0`, `errors=0`, `0` HTTP `429`)
  - `chromium-desktop`: `14/14` PASS (`48651ms`)
  - `chromium-mobile`: `14/14` PASS (`44784ms`)
- `test:a11y`: `NO_APLICA` (`0` cambios JSX, DOM, CSS, atributos ARIA o gestión de foco)

## 3. Notas y riesgos residuales

- **Sin `retries` ni `sleep`:** la regresión se comprueba de forma determinista con promesa diferida y aserción sobre `aria-busy` (`FavouriteToggleButton` en `src/components/ui/Button.tsx:230`).
- **Única coincidencia textual `"429"` en `reports/e2e/critical-playwright-raw.json`:** `"duration": 14299`; `0` respuestas HTTP `429`.
- **Rollback:** `git revert <merge-sha>`; sin migraciones ni estado persistido.
