# Resumen de evidencia — P3-010 (Auditoría visual, responsive, accesibilidad y copy/marca — Fase 3 Discovery)

## 1. Identificación y alcance

- **Base auditada:** `master @ 3937e3af9d763f5b99a3e5c2cf4d476551` (incluye `P3-001`..`P3-008`).
- **Rama de entrega:** `feat/p3-010-visual-copy-audit` (`0` cambios fuera de `allowed_paths`).
- **Auditor (`owner_agent`):** `ux-brand` · **Reviewer:** `qa-e2e` (`PENDIENTE`) · **Release Guardian:** `release-guardian` (`PENDIENTE`).
- **Veredicto de auditoría:** **`FAIL`** (`0` P0, **`3` P1 bloqueantes**, `0` P2, `10` P3 informativos).
- **Archivos entregados (5):**
  - `docs/agentic/packets/P3-010.md`
  - `docs/evidence/W04/P3-010/summary.md`
  - `docs/evidence/W04/P3-010/approvals.md`
  - `docs/evidence/W04/P3-010/commands.txt`
  - `docs/evidence/W04/P3-010/visual-copy-audit.md`
- **Archivos prohibidos intactos:** `src/**`, `tests/**`, `scripts/**`, `docs/agentic/CONTRACT_FREEZE_V1.md`, `sites/**` (`0` modificaciones).

## 2. Resumen de hallazgos por severidad

| Severidad | Cantidad | IDs | Estado |
| --- | ---: | --- | --- |
| **P0** | `0` | — | — |
| **P1 (bloqueante)** | `3` | `AUD-01`, `AUD-02`, `AUD-03` | `OPEN` (requiere remediación por `frontend`) |
| **P2** | `0` | — | — |
| **P3 (informativo)** | `10` | `AUD-04`..`AUD-13` | `BACKLOG` |

### Defectos `P1` bloqueantes (WCAG 2.2 AA SC 1.4.11 + pares prohibidos `D1`)

1. **`AUD-01` (`src/app/page.tsx:106` + `src/components/catalog/HomeSearchForm.tsx:17` + `src/app/globals.css:51-55`):** `HomeSearchForm` (superficie clara `#EADCC5` Cream) está anidado dentro de `<section data-oak-surface="dark">` y `globals.css` carece de `[data-oak-surface="light"] :focus-visible`. Verificado en vivo en Chromium tras `250 ms`: **6/6** controles (`#home-search-q`, `#home-search-disciplina`, `Buscar retos`, `Trail`, `Running`, `Ver todos los retos`) muestran `outline: 3px solid rgb(183, 243, 74)` (`#B7F34A` Lime) sobre `#EADCC5` Cream = **`1.0251:1`** (exigido `>= 3.0:1`; par prohibido #5 `Lime/Cream`).
2. **`AUD-02` (`src/app/globals.css:80-85` + `src/components/auth/AuthShell.tsx:33`):** `.oak-skip-link:focus-visible` aplica `--oak-focus-on-dark` (`#B7F34A`) con `outline-offset: 2px` fijo (`top: 8px; left: 8px`). Verificado en vivo en Chromium en `/entrar` (cabecera `#E3D4BB` Sand): **`1.1063:1`** (par prohibido #4 `Lime/Sand`; afecta igualmente a `/registro` y `/recuperar-acceso`, y al estado con scroll sobre lienzo claro).
3. **`AUD-03` (`src/components/ui/Button.tsx:221`, `src/components/ui/FilterChip.tsx:27`, `src/components/ui/ParticipantTable.tsx:70`):** `FavouriteToggleButton` (`pressed`), `FilterChip` (`selected`) y `PaginationNav` (`isCurrent`) añaden la clase `.oak-on-dark` sobre botones oscuros situados sobre contenedores padres claros (`#EADCC5`/`#E3D4BB`). Como `outline-offset: 2px` dibuja el anillo fuera de la caja del botón, el foco `#B7F34A` cae sobre `#EADCC5` (`1.0251:1`) o `#E3D4BB` (`1.1063:1`). Confirmado por análisis exacto de código/CSS (`OakLink.tsx:50` lo evita correctamente cuando `surface === "light"`).

## 3. Verificación reproducida

Ver `commands.txt` y `visual-copy-audit.md` para detalle íntegro y salidas exactas:

- `corepack pnpm install --frozen-lockfile`: `EXIT=0`
- `corepack pnpm run lint`: `EXIT=0` (`ESLINT files=173 errors=0 warnings=0`)
- `corepack pnpm run build`: `EXIT=0` (`Next.js 16.4.6 Turbopack`, `ƒ /`, `ƒ /explorar`, `ƒ /retos/[slug]`, `ƒ /mis-retos/favoritos`)
- `corepack pnpm run test:a11y`: `EXIT=0` (`8/8` tests, matriz `25/25`, `blockingCriticalSerious=0`, `engine=system-chrome`)
- Escaneo estático de tokens/colores/copy/Unicode/assets raster: `0` hex raw fuera de `src/styles/tokens.css`, `0` `#FFFFFF`/`#000000`/`bg-white`/`text-black`, `0` colores Tailwind por defecto, `0` CDNs Google Fonts, `0` iconos Unicode, `0` copy prohibido (`mapa`, `IA`, `/soporte`, `Para ti`, urgencia artificial, datos ilustrativos de decks), `0` PNGs raster de `sites/**`.
- Integridad tipográfica local (`Get-FileHash` SHA-256): `3/3` `.woff2` idénticos a `docs/brand/FONT_LICENSES_V1.md` (`78,384 bytes <= 120 KB`, `SIL OFL 1.1`).
- Diagnóstico vivo Chromium (`system-chrome`, solo lectura): `externalRequests=[]`, `Sora 600`/`700` e `Inter 400 800` `loaded`, `MobileBottomNav` `0` truncamiento a `320px` y `600px` (`75x50 px`), `DialogSheet` móvil `role="dialog"` con foco interno, `0` overflow y retorno de foco tras `Escape` (ver nota `AUD-04` sobre `aria-modal`), landmarks únicos (`banner=1`, `main=1`, `footer=1`, `nav` `aria-label` únicos), redirect anónimo de `/mis-retos/favoritos` correcto, `404` en `/retos/no-existe-auditoria` correcto (`h1=1`).

## 4. Limitaciones honestas y siguiente paso

- `docs/brand/DESIGN_TOKENS_AND_PATTERNS.md` no existe en el repositorio; la auditoría se contrastó contra `CANONICAL_TOKENS_AND_CONTRAST.md`, `CONTRAST_MATRIX.md`, `COMPONENT_AND_STATE_INVENTORY.md` y `tokens.oak.v1.json`.
- `test:a11y` no cubre todavía `/retos/[slug]`, `/mis-retos/favoritos` autenticado, contraste real de `outline-color`, recorrido de teclado en `/`/`/explorar`, `EventCard` con datos sembrados ni `firefox`/`webkit` en local (alcance de `P3-009` y CI Linux).
- **Siguiente paso recomendado:** `frontend` remedia `AUD-01`, `AUD-02` y `AUD-03` en rama dedicada con tests de contraste de foco real en Chromium (incluyendo `/` y `AuthShell`), tras lo cual `ux-brand`/`qa-e2e` re-auditan para pasar a `AUDIT PASS`.