# Informe de Auditoría Visual, Responsive, Accesibilidad y Copy/Marca — Fase 3 (`P3-010`)

- **Auditoría inicial (`FAIL`):** `master @ 3937e3af9d763f5b99a3e5c2cf4d476551` (`2026-12-21`, commit `dd35a519`)
- **Re-auditoría actual (`AUDIT PASS`):** `master @ ea48e1e224b3d422ccc9e88e131c67100fc317e5` (`2026-12-26`, incluye `P3-MNT-01` `PR #45`, `P3-MNT-02` `PR #46` `81c12a5`, `P3-MNT-03` `PR #47` `69ac4ee`)
- **Veredicto:** **`AUDIT PASS`** (`0` P0 · **`0` P1 abiertos** · `0` P2 · `10` P3 informativos)
- **Alcance revisado:** `src/app/globals.css`, `src/styles/tokens.css`, `src/app/layout.tsx`, `src/app/{page,explorar/page,retos/[slug]/page,retos/[slug]/not-found,mis-retos/favoritos/page}.tsx`, `src/components/catalog/**`, `src/components/ui/**`, `src/components/icons/OakIcons.tsx`, `src/components/auth/AuthShell.tsx`, `src/shared/contracts/catalog.ts`, `src/modules/catalog/domain/catalog.ts`, `public/brand/**`, `public/fonts/**`, `data/fixtures/oak-seed.v1.json` y diff completo `3937e3af..ea48e1e2`.
- **Nota de referencia documental:** `docs/brand/DESIGN_TOKENS_AND_PATTERNS.md` no existe en el repositorio; la auditoría aplicó las referencias canónicas reales: `docs/brand/BRAND_UX_CONTRACT.md`, `docs/brand/CANONICAL_TOKENS_AND_CONTRAST.md`, `docs/brand/CONTRAST_MATRIX.md`, `docs/brand/COMPONENT_AND_STATE_INVENTORY.md`, `docs/brand/INFORMATION_ARCHITECTURE_AND_ROUTES.md`, `docs/brand/LOGO_USAGE_V1.md`, `docs/brand/FONT_LICENSES_V1.md` y `docs/brand/tokens.oak.v1.json`.

---

## 1. Matriz de cumplimiento por eje obligatorio (`ea48e1e2`)

| Eje | Estado inicial (`3937e3af`) | Estado actual (`ea48e1e2`) | Evidencia clave |
| --- | --- | --- | --- |
| **Tokens `--oak-*` y `0` `#FFFFFF`/`#000000` raw** | PASS | **PASS** | `0` hex raw fuera de `src/styles/tokens.css` (salvo comentario JSDoc en `SkeletonBlock.tsx:85`), `0` `bg-white`/`text-black`/`rgb()`/`hsl()`, `0` paleta Tailwind por defecto, `0` variables legadas, `0` `<12 px`, `0` peso `650`. `P3-MNT-01` tampoco introdujo ningún literal hex en `globals.css`. |
| **Restricción `muted.700` sobre `sand.300`** | PASS | **PASS** | Todos los usos de `--oak-text-secondary` permanecen sobre `--oak-surface-raised` (`#EADCC5`, `4.8515:1`) o `--oak-surface-inverse`. |
| **Pares prohibidos naranja/sky/lime/muted** | FAIL (`P1`) | **PASS** | `AUD-01..03` cerrados en `P3-MNT-01`: `0` pares `Lime/Cream` o `Lime/Sand` en anillos de foco activos. |
| **Foco visible `3px` (`:focus-visible`)** | FAIL (`P1`) | **PASS** | Sonda Chromium viva (`1200x800`, `250 ms`): `--oak-active-focus-ring` heredable (`9.6797:1` en `HomeSearchForm`, `9.923:1` en `HomeHeader` y `dark -> light -> dark`), halo dual en `.oak-skip-link` (`9.6797:1` vs `#EADCC5` / `8.9692:1` vs `#E3D4BB`), `9.6797:1` en `FavouriteToggleButton(pressed)`, `FilterChip(selected)` y `PaginationNav(isCurrent)`. |
| **`prefers-reduced-motion`** | PASS | **PASS** | `src/app/globals.css:121-138` colapsa tokens/animaciones a `0ms` + `src/lib/brand/tokens.ts:231-236`. Validado en `test:a11y`. |
| **Idioma `lang="es"` y promesa/firma `D1-06`** | PASS | **PASS** | `lang="es"`, UI `es-ES`, promesa `"Your next challenge starts here."` y firma `"Overcome. Achieve. Keep going."` preservadas en `/`. |
| **Prohibiciones `D0`/`D1` de copy y dominio** | PASS | **PASS** | `0` `/soporte`, `Decision page`, `Conversion flow`, `Athlete home`, `B2B workspace`, `Para ti`, mapas/GPX, dorsal QR/wallet, wearables, IA, urgencia artificial, etiquetas genéricas, iconos Unicode ni datos ilustrativos de decks. |
| **Importes `EUR` y fechas `Europe/Madrid`** | PASS | **PASS** | `formatEurCents` en céntimos enteros (`0,00 EUR` gratuito); `formatEventDateMadrid` con `timeZone: "Europe/Madrid"`. |
| **Jerarquía `h1Count === 1`, `<dl>` semántico, targets `>= 48x48px`, landmarks** | PASS | **PASS** | `h1Count === 1`, `MobileBottomNav` `75x50 px` (`0` truncamiento en `320px`/`600px`), landmarks únicos, `/explorar` sin error falso con claves `null` (`P3-MNT-02`), `RetoDetailHero.tsx:96-170` con 5 grupos `<dl> > div > (dt \| dd)` estrictos (`<OakIcon size={16}>` dentro de `<dt>`). |
| **`DialogSheet` móvil y `MobileBottomNav`** | PASS | **PASS** | `DialogSheet` en `/explorar` (`390x844`): `role="dialog"`, foco interno, `0` overflow, `Escape` devuelve foco a `"Abrir filtros"` (nota `P3` `AUD-04`). `MobileBottomNav` 4 ítems canónicos. |
| **Fallback SVG `D1-12`, fuentes locales y provenance media** | PASS | **PASS** | `0` CDN externos, `Sora 600`/`700` + `Inter 400 800` locales (`78,384 B <= 120 KB`, `SIL OFL 1.1`, SHA-256 `3/3` exactos), `0` PNGs de decks, `EventMediaDtoSchema` exige `exifStripped: true`, `rightsOwner` y `provenanceNote`. |

---

## 2. Registro de defectos `P1` cerrados (`RESOLVED` en `P3-MNT-01` / `ea48e1e2`)

| ID | Severidad original | Estado actual | Remediación verificada | Evidencia antes -> después (Chromium `1200x800`) |
| --- | --- | --- | --- | --- |
| **`AUD-01`** | `P1` | **`RESOLVED`** (`P3-MNT-01`, `ea48e1e2`) | `HomeSearchForm.tsx:17` declara `data-oak-surface="light"`; `globals.css:46-58` define `--oak-active-focus-ring` heredable (`:root, [data-oak-surface="light"] -> --oak-focus-on-light`, `[data-oak-surface="dark"] -> --oak-focus-on-dark`). | **6/6** controles de `HomeSearchForm`: `1.0251:1` (`#B7F34A` sobre `#EADCC5`) -> **`9.6797:1`** (`#12372A` sobre `#EADCC5`). |
| **`AUD-02`** | `P1` | **`RESOLVED`** (`P3-MNT-01`, `ea48e1e2`) | `globals.css:88-95`: `.oak-skip-link:focus-visible` usa `outline: 3px solid var(--oak-focus-on-light)` (`offset 2px`) + `box-shadow: 0 0 0 7px var(--oak-surface-raised)` (`#EADCC5`, `0` hex raw). | `.oak-skip-link` en `/entrar` (cabecera `#E3D4BB`): `1.1063:1` -> **`9.6797:1`** vs halo `#EADCC5` / **`8.9692:1`** vs `#E3D4BB` (en oscuro `#12372A`/`#08291F`, el halo contrasta `9.6797:1`/`11.5358:1`). |
| **`AUD-03`** | `P1` | **`RESOLVED`** (`P3-MNT-01`, `ea48e1e2`) | Retirada `.oak-on-dark` en `Button.tsx:221`, `FilterChip.tsx:27` y `ParticipantTable.tsx:70` (heredan `--oak-active-focus-ring` del padre). Nota: `StepperProgress.tsx:37` mantiene `.oak-on-dark` en un `<li>` no enfocable (limpieza menor para Fase 4). | Harness CSS compilado (`data-oak-surface="light"`): `1.0251:1`/`1.1063:1` -> **`9.6797:1`** en `FavouriteToggleButton(pressed)`, `FilterChip(selected)` y `PaginationNav(isCurrent)`; anidado `dark -> light -> dark` = **`9.923:1`**. |

### Verificación adicional de `P3-MNT-02` (`81c12a5`)
- **`src/app/explorar/page.tsx:79` + `src/components/catalog/catalog-format.ts:546-561`:** `loadExplorarCatalog` pasa `toRawCatalogSearchInput(query)` eliminando claves `null`; en Chromium vivo sobre BD vacía muestra `"Aún no hay retos abiertos publicados"` (`hasErrorAlert: false`).
- **`src/components/catalog/RetoDetailHero.tsx:96-170`:** los 5 ítems (`Inicio del reto`, `Cierre de inscripciones`, `Ubicación`, `Organización`, `Correo de contacto público`) cumplen `<dl> > div > (dt | dd)` estricto con `<OakIcon size={16}>` dentro de `<dt>` y `0` `<div>` anidados.

---

## 3. Observaciones `P3` informativas (no bloqueantes, backlog trazado)

| ID | Ubicación exacta | Hallazgo informativo | Recomendación |
| --- | --- | --- | --- |
| **`AUD-04`** | `src/components/ui/DialogSheet.tsx:47` | En vivo en Chromium (`radix-ui@1.8.1`), el diálogo móvil de `/explorar` expone `role="dialog"` pero `ariaModal: null` (`aria-hidden`, focus trap y `Escape` sí funcionan correctamente). `IA` §4.4 #L344 menciona `aria-modal="true"`. | Declarar `aria-modal="true"` explícitamente en `Dialog.Content` para paridad literal con `IA` §4.4. |
| **`AUD-05`** | `src/app/layout.tsx:7` | Título de respaldo raíz `"OAK — Base técnica inicial"` (sobrescrito en todas las rutas P2/P3, incluida la `404` de `/retos/[slug]`). | Actualizar a `"OAK — Retos de trail y running en Madrid"`. |
| **`AUD-06`** | `src/components/ui/EventCard.tsx:111` | Renderiza el título de tarjeta como `<h2>` dentro de secciones ya encabezadas por `<h2>` en `/`, `/explorar` y `/mis-retos/favoritos`. | Añadir prop `headingLevel?: "h2" | "h3"` usando `"h3"` dentro de secciones con `<h2>`. |
| **`AUD-07`** | `src/components/catalog/HomeHeader.tsx:68,79-89` | Para usuarios autenticados no-admin añade `Favoritos` en cabecera y no marca `Mis retos` como `aria-current="page"` en `/mis-retos/favoritos` (a diferencia de `IA` §4.1 #L302 y de `MobileBottomNav`). Conmutador `/pro` pendiente de Fase `/pro`. | Alinear `aria-current="page"` en `Mis retos` y unificar con `AppNavigation` al desplegar `/pro`. |
| **`AUD-08`** | `src/app/mis-retos/favoritos/page.tsx:191,236` y `favourites-client.ts:5` | `<h1>` `"Mis retos favoritos"` (`<h2>` `"Retos guardados"`) y `<title>` `"Mis retos favoritos \| OAK"` frente a `IA` §3.3 #L218 (`<h1>` `"Retos guardados"`, `<title>` `"Mis retos guardados — Favoritos \| OAK"`). | Alinear literales o actualizar `IA` §3.3. |
| **`AUD-09`** | `src/components/catalog/RetoDetailCtaPanel.tsx:171-180` y `catalog-format.ts:708-710` | Etiqueta `"Iniciar inscripción"` frente a `"Inscribirme en este reto"` (`IA` §5.2 #L378); enlaza a `/entrar?...&intent=register` también si autenticado (esperado hasta Fase 4). | Actualizar destino y copy según `isAuthenticated` en Fase 4. |
| **`AUD-10`** | `src/app/page.tsx:138` | El hero `<h1>` usa `text-[clamp(28px,5vw,60px)]` en vez de `var(--oak-type-display-size)` (`clamp(48px, 5vw, 72px)`). | Documentar clamp móvil en `tokens.oak.v1.json`. |
| **`AUD-11`** | `FavouritesCatalogGrid.tsx:266`, `FavouritesListGrid.tsx:159`, `src/shared/contracts/catalog.ts:91-112` | Se pasa `elevationLabel={null}` fijo porque `PublicEventSummarySchema` omite `elevationGainMeters`, mostrando `"Desnivel no especificado"` en tarjetas. | Ocultar separador si `null` o exponer desnivel agregado en `PublicEventSummary`. |
| **`AUD-12`** | `catalog-format.ts:177,610-625`, `RetoDetailModalities.tsx:159-160`, `RetoDetailHero.tsx:140-169`, `RetoDetailPolicies.tsx:52-88`, `HomeFooter.tsx:28`, `OakLogo.tsx:35` | (a) Literal `(Europe/Madrid)` repetido en cada fecha; (b) chips de `fechaDesde`/`fechaHasta` en ISO `YYYY-MM-DD`; (c) organización/correo duplicados en hero y políticas (sin `mailto:`); (d) firma inglesa en todas las páginas vía `HomeFooter`/`OakLogo` (permitida por `BRAND_UX_CONTRACT.md` §2.2/§3.4). | Pulido editorial opcional en iteración UX. |
| **`AUD-13`** | `docs/brand/DESIGN_TOKENS_AND_PATTERNS.md` (ausente), `scripts/ci/run-a11y-checks.ts:165`, `tests/e2e/a11y-responsive.spec.ts:4,123`, `EventCard.tsx:145-161` + `Button.tsx:252-259`, `StepperProgress.tsx:37` | (a) Ruta documental ausente (equivalentes listados arriba); (b) `test:a11y` no verifica aún `/retos/[slug]`, `/mis-retos/favoritos` autenticado, contraste real de `outline-color`, `EventCard` sembrada (`requiresAuthHint` a `320 px`) ni `firefox`/`webkit` en local; (c) `StepperProgress.tsx:37` conserva `.oak-on-dark` en un `<li>` no enfocable (limpieza menor para Fase 4). | Ampliar `a11y-responsive.spec.ts` en `P3-009` / seguimiento QA. |

---

## 3. Veredicto final de auditoría (`P3-010`)

- **Veredicto:** **`AUDIT PASS`** (`0` P0 · **`0` P1** · `0` P2 · `10` P3 informativos).
- Los tres defectos bloqueantes detectados inicialmente (`AUD-01`, `AUD-02`, `AUD-03`) están verificados independientemente como **`RESOLVED`** en `master @ ea48e1e2` (`P3-MNT-01`, `PR #45`), junto con la corrección de `/explorar` y `<dl>` de `RetoDetailHero` (`P3-MNT-02`, `PR #46`).
- **Pendiente de gobernanza:** revisión independiente de `qa-e2e` y cierre `ACEPTADA` por `release-guardian` (prohibida la autoaprobación).