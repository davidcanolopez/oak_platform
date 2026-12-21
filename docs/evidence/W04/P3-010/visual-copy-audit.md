# Informe de Auditoría Visual, Responsive, Accesibilidad y Copy/Marca — Fase 3 (`P3-010`)

- **Commit auditado:** `master @ 3937e3af9d763f5b99a3e5c2cf4d476551`
- **Veredicto:** **`FAIL`** (`0` P0 · **`3` P1 bloqueantes** · `0` P2 · `10` P3 informativos)
- **Alcance revisado:** `src/app/globals.css`, `src/styles/tokens.css`, `src/app/layout.tsx`, `src/app/{page,explorar/page,retos/[slug]/page,retos/[slug]/not-found,mis-retos/favoritos/page}.tsx`, `src/components/catalog/**`, `src/components/ui/**`, `src/components/icons/OakIcons.tsx`, `src/components/auth/AuthShell.tsx` (contexto SkipLink), `src/shared/contracts/catalog.ts`, `src/modules/catalog/domain/catalog.ts`, `public/brand/**`, `public/fonts/**` y `data/fixtures/oak-seed.v1.json`.
- **Nota de referencia documental:** `docs/brand/DESIGN_TOKENS_AND_PATTERNS.md` no existe en el repositorio; la auditoría aplicó las referencias canónicas reales: `docs/brand/BRAND_UX_CONTRACT.md`, `docs/brand/CANONICAL_TOKENS_AND_CONTRAST.md`, `docs/brand/CONTRAST_MATRIX.md`, `docs/brand/COMPONENT_AND_STATE_INVENTORY.md`, `docs/brand/INFORMATION_ARCHITECTURE_AND_ROUTES.md`, `docs/brand/LOGO_USAGE_V1.md`, `docs/brand/FONT_LICENSES_V1.md` y `docs/brand/tokens.oak.v1.json`.

---

## 1. Matriz de cumplimiento por eje obligatorio

| Eje | Resultado | Evidencia clave |
| --- | --- | --- |
| **Tokens `--oak-*` y `0` `#FFFFFF`/`#000000` raw** | **PASS** | `0` hexadecimales fuera de `src/styles/tokens.css` (salvo comentario JSDoc en `SkeletonBlock.tsx:85`), `0` `bg-white`/`text-black`/`rgb()`/`hsl()`, `0` clases de paleta Tailwind por defecto, `0` variables legadas (`--mist`, `--forest-deep`, `--deep`), `0` tamaños `< 12 px`, `0` peso `650`. `public/brand/*.svg` usa únicamente `#08291F`, `#12372A`, `#EADCC5`, `#FF6B35`, `#B7F34A`. |
| **Restricción `muted.700` sobre `sand.300`** | **PASS** | Todos los usos de `--oak-text-secondary` en UI (`ExplorarActiveFilters`, `ExplorarFilterPanel`, `HomeFooter`, `HomeSearchForm`, `RetoDetail*`, `EventCard`, `Button`, `CompliancePanel`, `DialogSheet`, `FormFields`, `ParticipantTable`, `PriceSummary`, `SearchInput`, `StepperProgress`) se renderizan sobre `--oak-surface-raised` (`#EADCC5` Cream, `4.8515:1`) o `--oak-surface-inverse` (`text-inverse`). Los bloques con fondo `--oak-surface-canvas` (`#E3D4BB` Sand) usan `--oak-text-brand` o `--oak-text-primary`. |
| **Pares prohibidos naranja/sky/lime/muted** | **FAIL (`P1`)** | Textos y fondos cumplen (`orange` con `ground.900` `5.83:1`, `sky` con `ground.900` `7.12:1`, `lime` con `forest.700` `9.92:1`), **pero el anillo `:focus-visible` (`outline: 3px solid #B7F34A` con `outline-offset: 2px`) incumple `Lime/Cream` (`1.0251:1`) y `Lime/Sand` (`1.1063:1`) en `AUD-01`, `AUD-02` y `AUD-03`**. |
| **Foco visible `3px` (`:focus-visible`)** | **FAIL (`P1`)** | Grosor (`3px`) y separación (`2px`) presentes, pero contraste real `< 3.0:1` (`1.0251:1` y `1.1063:1`) en `AUD-01`, `AUD-02` y `AUD-03` (`WCAG 2.2 AA SC 1.4.11` / `SC 2.4.7`). |
| **`prefers-reduced-motion`** | **PASS** | `src/app/globals.css:111-128` colapsa tokens de duración a `0ms` y fuerza `animation-duration: 0ms`, `animation-name: none`, `transition-duration: 0ms`, `scroll-behavior: auto`. JS (`src/lib/brand/tokens.ts:231-236`) desactiva spinner/pulse en `OakIcons.tsx:194` y `SkeletonBlock.tsx:19`. Validado en `test:a11y`. |
| **Idioma `lang="es"` y promesa/firma `D1-06`** | **PASS** | `src/app/layout.tsx:21` declara `lang="es"`. UI en español `es-ES`. En `/` se preservan `"Your next challenge starts here."` y `"Overcome. Achieve. Keep going."`. Ver nota `P3` `AUD-12d` sobre la firma en `HomeFooter`/`OakLogo`. |
| **Prohibiciones `D0`/`D1` de copy y dominio** | **PASS** | `0` enlaces/menciones UI a `/soporte`, `Decision page`, `Conversion flow`, `Athlete home`, `B2B workspace`, `Para ti`, `Elegidos para ti`, mapas/GPX, dorsal QR/wallet, wearables, IA, urgencia artificial (`"últimas plazas"`, `"no te quedes sin"`; `last_spot` solo se activa si `remainingSpots === 1`), etiquetas genéricas (`Aceptar`/`Enviar`/`OK`), iconos Unicode ni datos ilustrativos de decks. |
| **Importes `EUR` y fechas `Europe/Madrid`** | **PASS** | `formatEurCents` (`PriceSummary.tsx:7-11`) formatea céntimos enteros (`amountCents`, `managementFeeCents`, `totalCents`, `minTotalCents`, `0,00 EUR` gratuito). `formatEventDateMadrid` (`catalog-format.ts:85-93,172-178`) aplica `timeZone: "Europe/Madrid"` explícitamente. |
| **Jerarquía `h1Count === 1`, targets `>= 48x48px`, landmarks** | **PASS** | `h1Count === 1` en todas las rutas auditadas (incluida `404` de `/retos/[slug]`). Targets `>= 48x48px` (`MobileBottomNav` `75x50 px` a `320px`, `0` truncamiento en `320px` y `600px`). Landmarks únicos (`banner=1`, `main=1`, `footer=1`) y `aria-label` único en cada `<nav>`. Ver notas `P3` `AUD-05` y `AUD-06`. |
| **`DialogSheet` móvil y `MobileBottomNav`** | **PASS** | `DialogSheet` en `/explorar` (`390x844`): `role="dialog"`, foco inicial dentro del diálogo, `0` overflow (`390x717.4 px`), `Escape` cierra y devuelve el foco a `"Abrir filtros"`. `MobileBottomNav` mantiene los 4 ítems canónicos (`Inicio`, `Explorar`, `Mis retos`, `Trayectoria`) y se oculta en `/inscripciones/*`. Ver nota `P3` `AUD-04`. |
| **Fallback SVG `D1-12`, fuentes locales y provenance media** | **PASS** | `0` peticiones externas (`externalRequests=[]`), `Sora 600`/`700` e `Inter 400 800` servidas en local (`78,384 bytes <= 120 KB`, SHA-256 `3/3` exactos a `FONT_LICENSES_V1.md`, `SIL OFL 1.1`). `0` PNGs de decks en `src/` o `data/`. `EventMediaDtoSchema` exige `exifStripped: true`, `rightsOwner`, `provenanceNote`, `widthPx`, `heightPx`, `isDecorative`. `EVENT_MEDIA_MIME_TYPES` solo permite `webp`/`avif`/`jpeg`/`png` (sin `.svg`). Fallback SVG topográfico decorativo (`aria-hidden="true"`) en `EventCard.tsx:83-99` y `RetoDetailHero.tsx:37-58`. |

---

## 2. Registro detallado de defectos y observaciones

### A. Defectos `P1` bloqueantes (requieren remediación en `src/**`)

#### `AUD-01` — Anillo de foco `:focus-visible` invisible (`Lime/Cream 1.0251:1`) en `HomeSearchForm` (`/`)
- **Severidad:** **`P1`** (WCAG 2.2 AA SC 1.4.11 Non-text Contrast, SC 2.4.7 Focus Visible, `BRAND_UX_CONTRACT.md` §4.3/§4.5/§13.3, `CONTRAST_MATRIX.md` §5 par #5).
- **Ubicación exacta:**
  - `src/app/page.tsx:106` (`<section aria-labelledby="home-hero-heading" data-oak-surface="dark" ...>`)
  - `src/components/catalog/HomeSearchForm.tsx:17` (`<div className="... bg-[var(--oak-surface-raised)] ...">` sin `data-oak-surface="light"`)
  - `src/app/globals.css:51-55` (regla `[data-oak-surface="dark"] :focus-visible` sin regla complementaria `[data-oak-surface="light"] :focus-visible`)
- **Evidencia reproducida en vivo (`audit-focus-settled.ts`, Chromium `1200x800`, `250 ms` tras `Tab`):**
  - `INPUT#home-search-q`: `3px solid rgb(183, 243, 74)` (`#B7F34A`) sobre `rgb(234, 220, 197)` (`#EADCC5`) = **`1.0251:1`**
  - `SELECT#home-search-disciplina`: `3px solid rgb(183, 243, 74)` sobre `rgb(234, 220, 197)` = **`1.0251:1`**
  - `BUTTON "Buscar retos"`: `3px solid rgb(183, 243, 74)` sobre `rgb(234, 220, 197)` = **`1.0251:1`**
  - `A "Trail"`: `3px solid rgb(183, 243, 74)` sobre `rgb(234, 220, 197)` = **`1.0251:1`**
  - `A "Running"`: `3px solid rgb(183, 243, 74)` sobre `rgb(234, 220, 197)` = **`1.0251:1`**
  - `A "Ver todos los retos"`: `3px solid rgb(183, 243, 74)` sobre `rgb(234, 220, 197)` = **`1.0251:1`**
- **Por qué no lo detectó `test:a11y`:** `tests/e2e/a11y-responsive.spec.ts:123` solo ejecuta recorrido de teclado en `["/entrar", "/registro", "/recuperar-acceso"]`, y además únicamente valida `outlineWidth >= 2`, no el contraste de `outlineColor` frente al fondo padre.
- **Remediación sugerida (owner: `frontend`):** Añadir `data-oak-surface="light"` en `HomeSearchForm.tsx:17` y añadir `[data-oak-surface="light"] :focus-visible { outline: var(--oak-focus-ring-width) solid var(--oak-focus-on-light); outline-offset: var(--oak-focus-ring-offset); }` en `src/app/globals.css` (o bien extraer `HomeSearchForm` fuera del elemento `data-oak-surface="dark"`).

#### `AUD-02` — `.oak-skip-link:focus-visible` invisible (`Lime/Sand 1.1063:1`) sobre cabeceras claras
- **Severidad:** **`P1`** (WCAG 2.2 AA SC 1.4.11 Non-text Contrast, `CONTRAST_MATRIX.md` §5 par #4 `Lime/Sand`).
- **Ubicación exacta:**
  - `src/app/globals.css:80-85` (`outline: var(--oak-focus-ring-width) solid var(--oak-focus-on-dark); outline-offset: var(--oak-focus-ring-offset);`)
  - `src/components/auth/AuthShell.tsx:33` (`<header className="... bg-[var(--oak-surface-canvas)]">`, `#E3D4BB` Sand)
- **Evidencia reproducida en vivo (`audit-focus-settled.ts`, `/entrar` `1200x800`):**
  - `SkipLink ("Saltar al contenido")`: `3px solid rgb(183, 243, 74)` (`#B7F34A`) con `outline-offset: 2px` (`position: fixed; top: 8px; left: 8px`) pintado sobre `header` `rgb(227, 212, 187)` (`#E3D4BB`) = **`1.1063:1`**.
  - Afecta a `/entrar`, `/registro`, `/recuperar-acceso` y, durante scroll o cambio de layout, a cualquier zona clara de `HomeHeader`/canvas donde el elemento fijo se superponga.
- **Remediación sugerida (owner: `frontend`):** Usar un indicador con contraste `>= 3.0:1` universal sobre fondos claros y oscuros (por ejemplo, `outline: 3px solid var(--oak-focus-on-light)` con un `box-shadow: 0 0 0 2px var(--oak-text-inverse)` exterior, o una regla de tema explícita por shell).

#### `AUD-03` — Controles oscuros con `.oak-on-dark` sobre superficies padres claras (`Lime/Cream 1.0251:1` y `Lime/Sand 1.1063:1`)
- **Severidad:** **`P1`** (WCAG 2.2 AA SC 1.4.11 Non-text Contrast, `CONTRAST_MATRIX.md` §5 pares #4/#5; defecto detectado por inspección exacta de CSS/JSX, sin instancia sembrada activa en el entorno `test:a11y` vacío).
- **Ubicación exacta:**
  - `src/components/ui/Button.tsx:221` (`FavouriteToggleButton` con `pressed={true}` dentro de `EventCard` y `RetoDetailCtaPanel`, ambos `bg-[var(--oak-surface-raised)]` `#EADCC5` -> `outline-offset: 2px` `#B7F34A` sobre Cream = **`1.0251:1`**).
  - `src/components/ui/FilterChip.tsx:27` (`FilterChip` con `selected={true}` sobre superficies claras `#EADCC5`/`#E3D4BB` -> **`1.0251:1` / `1.1063:1`**).
  - `src/components/ui/ParticipantTable.tsx:70` (`PaginationNav` con `isCurrent={true}` sobre superficies claras `#EADCC5`/`#E3D4BB` -> **`1.0251:1` / `1.1063:1`**).
- **Contraste positivo:** `src/components/ui/OakLink.tsx:50` (`variant="nav"`, `surface="light"`, `current={true}`) **no** aplica `.oak-on-dark`, por lo que mantiene `#12372A` (`9.6797:1` sobre Cream / `8.9692:1` sobre Sand).
- **Remediación sugerida (owner: `frontend`):** Retirar la clase `.oak-on-dark` de `Button.tsx:221`, `FilterChip.tsx:27` y `ParticipantTable.tsx:70` cuando su superficie contenedora sea clara.

---

### B. Observaciones `P3` informativas (no bloqueantes, backlog trazado)

| ID | Ubicación exacta | Hallazgo informativo | Recomendación |
| --- | --- | --- | --- |
| **`AUD-04`** | `src/components/ui/DialogSheet.tsx:47` | En vivo en Chromium (`radix-ui@1.8.1`), el diálogo móvil de `/explorar` expone `role="dialog"` pero `ariaModal: null` (`aria-hidden` sí oculta hermanos, trampa de foco y `Escape` funcionan correctamente). `IA` §4.4 #L344 menciona `aria-modal="true"`. | Declarar `aria-modal="true"` explícitamente en `Dialog.Content` para paridad literal con `IA` §4.4. |
| **`AUD-05`** | `src/app/layout.tsx:7` | Título de respaldo raíz `"OAK — Base técnica inicial"` (actualmente sobrescrito por todas las rutas P2/P3, incluida la `404` de `/retos/[slug]`). | Actualizar a un título neutro de producto (p. ej. `"OAK — Retos de trail y running en Madrid"`). |
| **`AUD-06`** | `src/components/ui/EventCard.tsx:111` | Renderiza el título de tarjeta como `<h2>` dentro de secciones ya encabezadas por `<h2>` en `src/app/page.tsx:157`, `src/app/explorar/page.tsx:208` y `src/app/mis-retos/favoritos/page.tsx:262` (no salta niveles, pero debilita el esquema `h1 -> h2 -> h3`). | Añadir prop `headingLevel?: "h2" | "h3"` usando `"h3"` dentro de secciones con `<h2>`. |
| **`AUD-07`** | `src/components/catalog/HomeHeader.tsx:68,79-89` | Para usuarios autenticados no-admin añade un enlace `Favoritos` en cabecera y no marca `Mis retos` como `aria-current="page"` en `/mis-retos/favoritos` (a diferencia de `IA` §4.1 #L302 y de `MobileBottomNav` en `AppNavigation.tsx:46`). Además, `HomeHeader` aún no incorpora el conmutador condicional `/pro` de `AppNavigation.tsx:159-163` (previsto en Fase `/pro`). | Alinear `aria-current="page"` en `Mis retos` al visitar `/mis-retos/favoritos` y unificar con `AppNavigation` al desplegar `/pro`. |
| **`AUD-08`** | `src/app/mis-retos/favoritos/page.tsx:191,236` y `src/components/catalog/favourites-client.ts:5` | `<h1>` `"Mis retos favoritos"` (`<h2>` `"Retos guardados"`) y `<title>` `"Mis retos favoritos | OAK"` frente a `IA` §3.3 #L218 (`<h1>` `"Retos guardados"`, `<title>` `"Mis retos guardados — Favoritos | OAK"`). | Alinear literales o actualizar `IA` §3.3 si se prefiere la redacción actual. |
| **`AUD-09`** | `src/components/catalog/RetoDetailCtaPanel.tsx:171-180` y `src/components/catalog/catalog-format.ts:708-710` | Etiqueta `"Iniciar inscripción"` frente a la recomendada `"Inscribirme en este reto"` (`IA` §5.2 #L378). Además, incluso si `isAuthenticated === true`, enlaza a `/entrar?returnTo=%2Fretos%2F<slug>&intent=register` y muestra `"Te pediremos iniciar sesión..."` (esperado hasta Fase 4; `src/app/entrar/page.tsx` aún no consume `intent=register`). | Actualizar destino y copy según `isAuthenticated` cuando se entregue `/inscripciones/:eventId/modalidad` en Fase 4. |
| **`AUD-10`** | `src/app/page.tsx:138` | El hero `<h1>` usa `text-[clamp(28px,5vw,60px)]` en vez del token `var(--oak-type-display-size)` (`clamp(48px, 5vw, 72px)` en `BRAND_UX_CONTRACT.md` §5.2 / `src/styles/tokens.css:161`). | Adaptación acertada para `320 px`, recomendable documentar el clamp móvil en `tokens.oak.v1.json`. |
| **`AUD-11`** | `src/components/catalog/FavouritesCatalogGrid.tsx:266`, `src/components/catalog/FavouritesListGrid.tsx:159`, `src/shared/contracts/catalog.ts:91-112` | Se pasa `elevationLabel={null}` fijo porque `PublicEventSummarySchema` omite `elevationGainMeters`, mostrando `"Desnivel no especificado"` en todas las tarjetas de catálogo y favoritos (`EventCard.tsx:130`). En `/retos/[slug]` sí se muestra el desnivel real. | Ocultar el separador de desnivel cuando sea `null` o exponer desnivel agregado en `PublicEventSummary`. |
| **`AUD-12`** | `catalog-format.ts:177,610-625`, `RetoDetailModalities.tsx:159-160`, `RetoDetailHero.tsx:146-175`, `RetoDetailPolicies.tsx:52-88`, `HomeFooter.tsx:28`, `OakLogo.tsx:35` | (a) Literal `(Europe/Madrid)` repetido en cada fecha (dos veces por tramo de precio); (b) chips de `fechaDesde`/`fechaHasta` muestran ISO `YYYY-MM-DD` en vez de formato `es-ES`; (c) organización y correo de contacto aparecen duplicados en hero y políticas (sin `mailto:`); (d) firma inglesa `"Overcome. Achieve. Keep going."` aparece en todas las páginas vía `HomeFooter`/`OakLogo` (permitida por `BRAND_UX_CONTRACT.md` §2.2/§3.4, aunque `D1-06` la cita en `/`). | Pulido editorial opcional en iteración UX. |
| **`AUD-13`** | `docs/brand/DESIGN_TOKENS_AND_PATTERNS.md` (ausente), `scripts/ci/run-a11y-checks.ts:165`, `tests/e2e/a11y-responsive.spec.ts:4,123`, `src/components/ui/EventCard.tsx:145-161` + `Button.tsx:252-259` | (a) La referencia documental del encargo no existe (los nombres vigentes están listados arriba); (b) `test:a11y` no verifica `/retos/[slug]`, `/mis-retos/favoritos` autenticado, contraste real de `outline-color`, recorrido de teclado en `/`/`/explorar`, `EventCard` con datos sembrados ni `firefox`/`webkit` en local; (c) en estado anónimo `FavouriteToggleButton` envuelve el botón compacto y el hint `requiresAuthHint` en un `<span>` columna junto a `Ver ficha de ...`: conviene confirmar visualmente su alineación a `320 px` con datos sembrados en `P3-009`. | Ampliar `a11y-responsive.spec.ts` (en `P3-009` o remediación de `AUD-01..AUD-03`) para validar contraste real de `outline-color` frente al fondo contenedor y rutas de catálogo sembradas. |

---

## 3. Veredicto final de auditoría (`P3-010`)

- **Veredicto:** **`FAIL`** (NO se emite `AUDIT PASS` debido a `3` defectos **`P1`** reales y reproducibles de contraste de foco visible `WCAG 2.2 AA SC 1.4.11` / pares prohibidos `D1`: `AUD-01`, `AUD-02`, `AUD-03`).
- **Eje de copy/idioma/marca `D1`, fuentes locales, SVG fallback `D1-12`, provenance media, `MobileBottomNav`, `DialogSheet` y `prefers-reduced-motion`:** conformes (`0` P0, `0` P2; `10` P3 informativos).
- **Acción requerida:** devolver remediación de `AUD-01`, `AUD-02` y `AUD-03` al owner `frontend`, ampliar la aserción de contraste de foco en E2E/a11y y re-ejecutar esta auditoría antes de certificar Fase 3.