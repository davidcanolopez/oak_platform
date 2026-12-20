# Resumen de evidencia — P3-008 (UI interactiva de favoritos, flujo `intent=fav` y `/mis-retos/favoritos`)

## 1. Alcance implementado

- **Rama:** `feat/p3-008-favourites-ui` creada exactamente desde `origin/master` (`cf3c4916c9a6bf130bceb1cdeb70e526c0e812bc`).
- **Owner:** `frontend` · **Reviewer independiente:** `qa-e2e` (`PENDIENTE`) · **Release Guardian:** `release-guardian` (`PENDIENTE`).
- **Archivos creados (11):**
  - `src/components/catalog/catalog-ssr-actor.ts`
  - `src/components/catalog/favourites-client.ts`
  - `src/components/catalog/FavouritesCatalogGrid.tsx`
  - `src/components/catalog/FavouritesListGrid.tsx`
  - `src/components/catalog/FavouritesPagination.tsx`
  - `src/app/mis-retos/favoritos/page.tsx`
  - `tests/unit/favourites-ui.test.tsx`
  - `docs/agentic/packets/P3-008.md`
  - `docs/evidence/W04/P3-008/summary.md`
  - `docs/evidence/W04/P3-008/approvals.md`
  - `docs/evidence/W04/P3-008/commands.txt`
- **Archivos modificados (9):**
  - `src/app/page.tsx`
  - `src/app/explorar/page.tsx`
  - `src/app/retos/[slug]/page.tsx`
  - `src/components/catalog/HomeHeader.tsx`
  - `src/components/catalog/HomeEditorialGrid.tsx`
  - `src/components/catalog/ExplorarResultsGrid.tsx`
  - `src/components/catalog/RetoDetailCtaPanel.tsx`
  - `src/components/catalog/index.ts`
  - `tests/unit/reto-detail.test.tsx` (solo mock `useRouter`)
- **Archivos prohibidos intactos:** `0` cambios en `src/modules/**`, `src/shared/**`, `src/app/api/**`, `src/components/ui/**`, `scripts/**`, `tests/e2e/**`, migraciones SQL, `CONTRACT_FREEZE_V1` ni `sites/**`.

## 2. Decisiones técnicas y seguridad

1. **Resolución SSR fail-safe (`catalog-ssr-actor.ts`):** No se re-exporta desde `src/components/catalog/index.ts` para evitar arrastrar `next/headers` a bundles cliente. Lee `headers()`/`cookies()` y omite llamadas a identidad si no existe cookie `sb-*`. Cuando hay sesión, construye una `Request` sintética con `cookie` real y llama a `getActorContextFromRequest`. Usa `actor.platformRole !== "ADMIN"` para `canManageFavourites` (coincide con `AuthenticatedActorContext` en `src/modules/identity/domain/actor.ts`). En `/mis-retos/favoritos`, si `!actor.authenticated`, redirige siempre a `/entrar?returnTo=%2Fmis-retos%2Ffavoritos&motivo=requiere-acceso`.
2. **Toggle interactivo (`favourites-client.ts`, `FavouritesCatalogGrid.tsx`, `RetoDetailCtaPanel.tsx`):** `PUT`/`DELETE /api/v1/catalog/favourites/[eventId]` con `credentials: "same-origin"`, validación estricta de UUID, parseo con `FavouriteToggleResponseSchema`, prevención de doble envío con `inFlightRef`, actualización optimista con rollback ante error (`403`/`404`/`429`/red) y redirección en `401` con `motivo=sesion-expirada` validado por `validateSafeInternalReturnTo`.
3. **Flujo anónimo y retorno `intent=fav`:** Mantiene `buildFavouriteAuthReturnHref` compatible con `SEC-CTRL-10` (`/explorar?...&intent=fav&eventId=<id>` y `/retos/<slug>?intent=fav`). Al volver autenticado (`canManageFavourites`), ejecuta `PUT` una sola vez idempotentemente si no estaba guardado, anuncia `"Reto guardado en tus favoritos"` y limpia `intent`/`eventId` con `window.history.replaceState(window.history.state, "", nextUrl)` preservando filtros. `FavouritesIntentHandler` cubre incluso resultados vacíos/error en `/explorar`.
4. **Regla de dominio en `/retos/[slug]`:** Cuando `detail.status !== "PUBLISHED"` y `!isFavourite`, no se renderiza botón activo de añadir favorito (muestra nota explicativa); cuando ya es favorito, permite retirarlo con `DELETE`. Añade `key` por evento en `RetoDetailCtaPanel` y por página/IDs en `FavouritesListGrid` para reiniciar estado en navegaciones cliente.
5. **Vista privada `/mis-retos/favoritos` (`UC-CAT-05`):** Protegida en SSR, `ADMIN -> StateShell kind="403"` sin invocar `listMyFavourites`, consulta real `listMyFavourites({ pagina, pageSize: 12 }, { enforceRateLimit: false })`, `HomeHeader` con `Favoritos` activo solo en sesión autenticada no-admin (sin ruido para anónimos en `/`), un único `<h1>` y único landmark `banner`, `SubNavTabs`, `FavouritesPagination`, `DELETE` reactivo con transición a `empty`/`filtered-empty` y sanitización segura de `?pagina`.

## 3. Verificación reproducible

Ver `commands.txt` para comandos exactos y salidas reales.

- `format:check`: `PASS` (`All matched files use Prettier code style!`)
- `lint` (`--max-warnings=0`): `PASS` (`0` errores, `0` warnings)
- `typecheck`: `PASS` (`tsc --noEmit` exit `0`)
- `test:unit`: `PASS` (`17/17` suites, `204/204` tests)
- `test:coverage`: `PASS` — **Diff `P3-008` (`13` archivos `src/`): `98.27 %` L (`397/404`), `96.56 %` B (`309/320`), `100.00 %` F (`72/72`), `98.29 %` S (`403/410`), todos >= 94.2 % B y >= 96.51 % L (`BELOW_90_COUNT=0`)**. Global: `98.54 %` L (`3854/3911`), `95.00 %` B (`3098/3261`), `99.04 %` F (`728/735`), `98.46 %` S (`3907/3968`).
- `build`: `PASS` (`Next.js 16.4.6 Turbopack`, `ƒ /`, `ƒ /explorar`, `ƒ /retos/[slug]`, `ƒ /mis-retos/favoritos`)
- `test:a11y`: `PASS` (`8/8`, matriz `25/25`, `blockingCriticalSerious=0`, `engine=system-chrome`)
- `test:e2e:critical`: `PASS` (`14/14`, `0` unexpected, `0` flaky, `0` skipped, `engine=system-chrome`)
- `security:sast`: `PASS (6/6)` (`ESLint exit=0 files=173 errors=0 warnings=0`, `tsc=0`, `0` leaks `SEC-CTRL-12`)
- `security:secrets`: `PASS` (`files=489, findings=0, gitleaks=NOT_INSTALLED_IN_LOCAL_PATH`)
- Higiene LF / sin BOM / D1 color-font / `/soporte`: `PASS` (`HYGIENE_ISSUES=0`)

## 4. Rollback y limitaciones honestas

- **Rollback:** Cerrar la PR sin fusionar o revertir con `git revert`; `0` cambios en BD, migraciones ni API.
- **Limitaciones honestas:**
  - `scripts/**` y `tests/e2e/**` están fuera de `allowed_paths` en `P3-008`, por lo que `test:a11y` y `test:e2e:critical` validan en Chromium vivo las rutas existentes (`/` + `/explorar` + auth, matriz `25/25`) sin incluir aún un usuario sembrado autenticado visitando `/mis-retos/favoritos` ni `/retos/[slug]` en Playwright; todos los estados interactivos, RBAC (`ADMIN`/anónimo/atleta), `intent=fav`, rollback, `401` y `DELETE` se cubren en `tests/unit/favourites-ui.test.tsx`.
  - Solo Chromium (`system-chrome`) está disponible en local Windows; `firefox`/`webkit` y `gitleaks` se ejecutan en CI Linux.
  - En `EventCard` (`src/components/ui/EventCard.tsx`, fuera de `allowed_paths`), el botón de favorito es compacto (`icon-only` con `aria-label="Quitar <título> de favoritos"`); la página `/mis-retos/favoritos` lo explica textualmente sobre la rejilla y no se altera `src/components/ui/**`.
  - Los veredictos independientes de `qa-e2e` y `release-guardian` siguen `PENDIENTE` (prohibida la autoaprobación).
