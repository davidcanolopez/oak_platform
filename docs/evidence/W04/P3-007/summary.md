# Resumen de evidencia — P3-007 (Ficha pública `/retos/[slug]` y CTA)

## 1. Alcance implementado

- **Rama:** `feat/p3-007-reto-detail` creada desde `origin/master` (`a6f013b03592ff8527530a86b8e63445e4c243a2`).
- **Owner:** `frontend` · **Reviewer independiente:** `qa-e2e` (`PENDIENTE`) · **Release Guardian:** `release-guardian` (`PENDIENTE`).
- **Archivos creados (11):**
  - `src/app/retos/[slug]/page.tsx`
  - `src/app/retos/[slug]/not-found.tsx`
  - `src/components/catalog/RetoDetailHero.tsx`
  - `src/components/catalog/RetoDetailModalities.tsx`
  - `src/components/catalog/RetoDetailPolicies.tsx`
  - `src/components/catalog/RetoDetailCtaPanel.tsx`
  - `tests/unit/reto-detail.test.tsx`
  - `docs/agentic/packets/P3-007.md`
  - `docs/evidence/W04/P3-007/summary.md`
  - `docs/evidence/W04/P3-007/approvals.md`
  - `docs/evidence/W04/P3-007/commands.txt`
- **Archivos modificados (2):**
  - `src/components/catalog/catalog-format.ts` (helpers puros para `/retos/[slug]`)
  - `src/components/catalog/index.ts` (re-exportaciones `RetoDetail*`)
- **Nota de recuento:** `11` archivos creados + `2` modificados = `13` archivos totales, estrictamente dentro de `allowed_paths`.
- **Archivos prohibidos intactos:** `0` cambios en `src/modules/**`, `src/shared/**`, `src/app/api/**`, `src/app/explorar/**`, `src/app/page.tsx`, `src/components/ui/**`, `scripts/**`, `tests/e2e/**`, migraciones SQL, `CONTRACT_FREEZE_V1` ni `sites/**`.

## 2. Decisiones técnicas y cumplimiento `D0` / `D1` / `SEC-CTRL-10` / `SEC-CTRL-12`

1. **Carga SSR real sin mocks ni mutaciones:** `src/app/retos/[slug]/page.tsx` (`force-dynamic`) invoca `getPublicEventDetail` con `createAnonymousActorContext()`, `createPgCatalogRepository()`, `getDefaultCatalogRateLimiter()`, `clientIp: "ssr-reto-detail"` y `enforceRateLimit: false`, reutilizando el resultado por petición con `cache()` de React entre `generateMetadata` y `RetoDetailPage`. No implementa `PUT/DELETE` de favoritos (`P3-008`).
2. **Paridad estricta con contratos congelados:** Se consume exactamente `PublicEventDetailSchema` (20 campos), incluidos `organization.displayName` y `organization.municipality` (el contrato no expone `organization.name` ni URL web) y `publicContactEmail`.
3. **Anti-enumeración 404 y degradación segura:** `CatalogDomainError` con `httpStatus === 404` llama a `notFound()` y renderiza `src/app/retos/[slug]/not-found.tsx` con único `<h1>`. Cualquier otro error degrada a `StateShell kind="error" asPageShell={false}` con único `<h1>`, sin filtrar trazas ni reflejar el `slug` no validado en `loginHref` (`EXPLORAR_LOGIN_HREF`).
4. **CTA y `returnTo` seguros (`SEC-CTRL-10`):** Cuando `canRegister === true`, el botón principal (`>= 48x48 px`, naranja `#FF6B35` + `#17211B`) enlaza a `/entrar?returnTo=%2Fretos%2F<slug>&intent=register` (`returnTo` validado por `validateSafeInternalReturnTo`, sin `intent=register` dentro de `returnTo`). El enlace secundario `Guardar reto` enlaza a `/entrar?returnTo=%2Fretos%2F<slug>%3Fintent%3Dfav`. Cuando `canRegister === false`, se deshabilita el botón y se muestra `InlineAlert` en español para los 5 motivos (`EVENT_CLOSED`, `EVENT_CANCELLED`, `EVENT_COMPLETED`, `REGISTRATION_DEADLINE_PASSED`, `CAPACITY_EXHAUSTED`) más enlace a `/explorar`.
5. **UX accesible y responsive:** Breadcrumb `Inicio > Explorar > <Título>` con targets `>= 48x48 px`, horarios en `Europe/Madrid`, media verificada con `resolveSafeEventImageSrc` respetando `isDecorative` (respaldo SVG topográfico si falta o es insegura), modalidades apiladas sin overflow en `320 px..1440 px` y zoom `200 %`, cero `muted.700` sobre `surface.canvas`, cero `#FFFFFF`/`#000000`, cero `fonts.googleapis`, cero `/soporte` y cero términos prohibidos del deck.

## 3. Verificación reproducible

Ver `commands.txt` para comandos exactos y salidas literales.

- `format:check`: `PASS` (`All matched files use Prettier code style!`)
- `lint` (`--max-warnings=0`): `PASS` (`0` errores, `0` warnings; revalidado tras edición de comentario JSDoc en `security:sast`)
- `typecheck`: `PASS` (`tsc --noEmit` exit `0`)
- `test:unit`: `PASS` (`16/16` suites, `181/181` tests)
- `test:coverage`: `PASS` — **Diff `P3-007` (`7` archivos `src/`): `99.66 %` L (`289/290`), `98.03 %` B (`199/203`), `100.00 %` F (`52/52`), `99.66 %` S (`294/295`)**. Global: `98.54 %` L (`3383/3433`), `94.88 %` B (`2784/2934`), `98.92 %` F (`647/654`), `98.45 %` S (`3430/3484`).
- `build`: `PASS` (`Next.js 16.4.6 Turbopack`, `ƒ /retos/[slug]` dinámica)
- `test:a11y`: `PASS` (`8/8`, matriz `25/25`, `blockingCriticalSerious=0`, `engine=system-chrome`)
- `test:e2e:critical`: `PASS` (`14/14`, `0` unexpected, `0` flaky, `0` skipped, `engine=system-chrome`)
- `security:sast`: `PASS (6/6)` (`ESLint exit=0 files=161 errors=0 warnings=0`, `tsc=0`, `0` leaks `SEC-CTRL-12`)
- `security:secrets`: `PASS` (`files=469, findings=0`, `gitleaks=NOT_INSTALLED_IN_LOCAL_PATH`)
- Higiene LF / sin BOM / D1 color-font / `/soporte` / términos prohibidos: `PASS` (`10/10` archivos fuente y test)

## 4. Rollback y limitaciones conocidas

- **Rollback:** Cerrar la PR sin fusionar o revertir con `git revert`; `0` cambios en BD, seeds ni contratos congelados.
- **Limitaciones honestas:**
  - `scripts/**` y `tests/e2e/**` están fuera de `allowed_paths` en `P3-007`, por lo que `test:a11y` y `test:e2e:critical` validan las rutas existentes (`/` + `/explorar` + auth, matriz `25/25`) sin incluir aún una ruta sembrada `/retos/[slug]` en Chromium vivo; todas las ramas de `/retos/[slug]` (`ready`, `404`, `error`, media, tramos, modalidades y los `5` motivos de bloqueo) se verifican en `tests/unit/reto-detail.test.tsx`.
  - Solo Chromium (`system-chrome`) está disponible en local Windows; `firefox`/`webkit` y `gitleaks` permanecen en CI Linux.
  - Los veredictos independientes de `qa-e2e` y `release-guardian` siguen `PENDIENTE` (prohibida la autoaprobación).
