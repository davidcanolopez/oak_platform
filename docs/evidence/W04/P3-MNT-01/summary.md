# Resumen de evidencia — P3-MNT-01 (Remediación de contraste de foco WCAG 2.2 AA SC 1.4.11)

## 1. Alcance implementado

- **Rama:** `fix/p3-mnt-01-focus-contrast` creada exactamente desde `origin/master` (`3937e3af9d763f5b99a081b9a3e5c2cf4d476551`).
- **Owner:** `frontend` · **Reviewer independiente:** `ux-brand` (`PENDIENTE`) · **Release Guardian:** `release-guardian` (`PENDIENTE`).
- **Archivos modificados (5):**
  - `src/app/globals.css` (`AUD-01`, `AUD-02`)
  - `src/components/catalog/HomeSearchForm.tsx` (`AUD-01`)
  - `src/components/ui/Button.tsx` (`AUD-03`, línea 221)
  - `src/components/ui/FilterChip.tsx` (`AUD-03`, línea 27)
  - `src/components/ui/ParticipantTable.tsx` (`AUD-03`, línea 70)
- **Archivos creados (5):**
  - `tests/unit/ui-focus-contrast.test.tsx`
  - `docs/agentic/packets/P3-MNT-01.md`
  - `docs/evidence/W04/P3-MNT-01/summary.md`
  - `docs/evidence/W04/P3-MNT-01/approvals.md`
  - `docs/evidence/W04/P3-MNT-01/commands.txt`
- **Archivos prohibidos intactos:** `0` cambios en `tests/e2e/**`, `scripts/**`, `src/modules/**`, `src/shared/**`, `CONTRACT_FREEZE_V1` ni `sites/**`.

## 2. Remediación aplicada

1. **`AUD-01` (herencia de superficie en `globals.css` + `HomeSearchForm.tsx`):**
   - Añadido `data-oak-surface="light"` al contenedor claro (`bg-[var(--oak-surface-raised)]`) de `HomeSearchForm.tsx:17`, montado dentro de `<section data-oak-surface="dark">` en `src/app/page.tsx:106`.
   - Reemplazado `[data-oak-surface="dark"] :focus-visible` por la propiedad heredable `--oak-active-focus-ring` (`:root, [data-oak-surface="light"] -> var(--oak-focus-on-light)`, `[data-oak-surface="dark"] -> var(--oak-focus-on-dark)`), garantizando anidamiento arbitrario `dark -> light -> dark`.
   - Conservada `.oak-on-dark:focus-visible` únicamente para controles inline/transparentes sobre superficie oscura (`Button` secondary/tertiary y `IconButton` con `surface="dark"`, `OakLink` con `surface="dark"`).
2. **`AUD-02` (halo dual universal en `.oak-skip-link:focus-visible`):**
   - Sustituido `var(--oak-focus-on-dark)` por `outline: var(--oak-focus-ring-width) solid var(--oak-focus-on-light); outline-offset: var(--oak-focus-ring-offset);` y `box-shadow: 0 0 0 calc(var(--oak-focus-ring-offset) + var(--oak-focus-ring-width) + 2px) var(--oak-surface-raised);` (`0` hex raw).
   - Al quedar `top: 8px; left: 8px`, el halo de `7px` cabe dentro del viewport y cubre tanto el hueco de `2px` como un borde exterior de `2px`, garantizando contraste sobre fondos claros y oscuros.
3. **`AUD-03` (controles sólidos de marca sobre contenedores claros):**
   - Retirada `.oak-on-dark` de `FavouriteToggleButton` (`pressed`, `Button.tsx:221`), `FilterChip` (`selected`, `FilterChip.tsx:27`) y `PaginationNav` (`isCurrent`, `ParticipantTable.tsx:70`), heredando ahora `--oak-active-focus-ring` del padre.

## 3. Verificación en Chromium (estilos computados reales)

Ejecutada mediante script efímero por `stdin` con `corepack pnpm exec tsx -` (`0` archivos guardados en el repo) sobre `next start` (`1200x800`, `250 ms` tras `Tab`, `engine=system-chrome`):

| Superficie / prueba | Control | `outline` computado | `box-shadow` | `--oak-active-focus-ring` | Contraste WCAG 2.2 |
| --- | --- | --- | --- | --- | --- |
| Live `/` | `.oak-skip-link` | `3px solid #12372A` (`offset 2px`) | `#EADCC5 0 0 0 7px` | `#12372a` | `9.68:1` vs halo (`8.97:1` vs `#E3D4BB`) |
| Live `/` | `HomeHeader` (7 enlaces `dark`) | `3px solid #B7F34A` (`offset 2px`) | `none` | `#b7f34a` | `9.92:1` vs `#12372A` |
| Live `/` | `#home-search-q` (`light` en hero `dark`) | `3px solid #12372A` (`offset 2px`) | `none` | `#12372a` | `9.68:1` vs `#EADCC5` (antes `1.0251:1`) |
| Live `/` | `#home-search-disciplina` | `3px solid #12372A` (`offset 2px`) | `none` | `#12372a` | `9.68:1` vs `#EADCC5` (antes `1.0251:1`) |
| Live `/` | `BUTTON "Buscar retos"` | `3px solid #12372A` (`offset 2px`) | `none` | `#12372a` | `9.68:1` vs `#EADCC5` (antes `1.0251:1`) |
| Live `/` | `A "Trail"`, `A "Running"`, `A "Ver todos los retos"` | `3px solid #12372A` (`offset 2px`) | `none` | `#12372a` | `9.68:1` vs `#EADCC5` (antes `1.0251:1`) |
| Live `/` | `A "Explorar catálogo completo"` / `"Explorar retos en Madrid"` | `3px solid #12372A` (`offset 2px`) | `none` | `#12372a` | `8.97:1` vs `#E3D4BB` / `9.68:1` vs `#EADCC5` |
| Live `/entrar` | `.oak-skip-link` (sobre `header #E3D4BB`) | `3px solid #12372A` (`offset 2px`) | `#EADCC5 0 0 0 7px` | `#12372a` | `9.68:1` vs halo / `8.97:1` vs `#E3D4BB` (antes `1.1063:1`) |
| Harness CSS compilado | `FavouriteToggleButton(pressed)` (`data-oak-surface="light"`) | `3px solid #12372A` (`offset 2px`) | `none` | `#12372a` | `9.68:1` vs `#EADCC5` |
| Harness CSS compilado | `FilterChip(selected)` (`data-oak-surface="light"`) | `3px solid #12372A` (`offset 2px`) | `none` | `#12372a` | `9.68:1` vs `#EADCC5` |
| Harness CSS compilado | `PaginationNav(isCurrent)` (`data-oak-surface="light"`) | `3px solid #12372A` (`offset 2px`) | `none` | `#12372a` | `9.68:1` vs `#EADCC5` |
| Harness CSS compilado | Botón anidado `dark -> light -> dark` | `3px solid #B7F34A` (`offset 2px`) | `none` | `#b7f34a` | `9.92:1` vs `#12372A` |
| Harness CSS compilado | `.oak-skip-link` sobre `#08291F` | `3px solid #12372A` (`offset 2px`) | `#EADCC5 0 0 0 7px` | `#12372a` | Halo `11.54:1` vs `#08291F`; anillo `9.68:1` vs halo |

Valores exactos verificados vía `src/lib/brand/tokens.ts`: `forest.700/cream.100 = 9.6797:1`, `forest.700/sand.300 = 8.9692:1`, `cream.100/forest.950 = 11.5358:1`, `cream.100/forest.700 = 9.6797:1`, `lime.400/forest.950 = 11.8257:1`, `lime.400/forest.700 = 9.923:1`, `lime.400/cream.100 = 1.0251:1` (antiguo fallo), `lime.400/sand.300 = 1.1063:1` (antiguo fallo).

## 4. Verificación reproducible

Ver `commands.txt` para comandos exactos, salidas y cobertura por archivo:

- `format:check`: `PASS` (revalidado tras añadir docs markdown)
- `lint` (`--max-warnings=0`): `PASS` (`0` errores, `0` warnings)
- `typecheck`: `PASS` (`tsc --noEmit` exit `0`)
- `test:unit`: `PASS` (`18/18` suites, `208/208` tests)
- `test:coverage`: `PASS` — **4 archivos `src/*.tsx` tocados >= 90% L/B**: `HomeSearchForm.tsx` (`100%` L / `100%` B), `Button.tsx` (`100%` L / `98.16%` B), `FilterChip.tsx` (`100%` L / `94.73%` B), `ParticipantTable.tsx` (`94.28%` L / `90.19%` B). Global: `98.54%` L (`3854/3911`), `95%` B (`3098/3261`), `99.04%` F (`728/735`), `98.46%` S (`3907/3968`).
- `build`: `PASS` (`Next.js 16.4.6 Turbopack`)
- `test:a11y`: `PASS` (`8/8`, matriz `25/25`, `blockingCriticalSerious=0`, `engine=system-chrome`)
- `test:e2e:critical`: `PASS` (`14/14`, `0` unexpected, `0` flaky, `0` skipped, `engine=system-chrome`)
- `security:sast`: `PASS (6/6)` (`ESLint exit=0 files=174 errors=0 warnings=0`, `tsc=0`)
- `security:secrets`: `PASS` (`findings=0`, `gitleaks=NOT_INSTALLED_IN_LOCAL_PATH`)

## 5. Rollback y limitaciones honestas

- **Rollback:** Cerrar la PR sin fusionar o revertir con `git revert`; `0` cambios en BD, migraciones ni API.
- **Limitaciones honestas:**
  - La BD efímera local de `test:a11y` y `test:e2e:critical` no tiene eventos sembrados, por lo que `FavouriteToggleButton(pressed)`, `FilterChip(selected)` y `PaginationNav(isCurrent)` se verificaron en vivo en Chromium mediante un harness con las hojas CSS compiladas de Next.js y las clases exactas de cada componente, además de sus unit tests en `tests/unit/ui-focus-contrast.test.tsx`.
  - `tests/e2e/**` y `scripts/**` están fuera de `allowed_paths`, por lo que la ampliación de `a11y-responsive.spec.ts` para comprobar contraste real de `outline-color` y rutas sembradas sigue pendiente en `P3-009` o seguimiento QA.
  - `src/components/ui/StepperProgress.tsx:37` (fuera de `allowed_paths`) conserva `oak-on-dark` en un `<li>` **no enfocable** (`status === "current"` no renderiza enlace); no presenta defecto de foco activo actual y se deja anotado para limpieza menor en Fase 4.
  - `src/app/globals.css` está excluido de cobertura v8 (`vitest.config.ts:38`) y se verifica mediante pruebas de contrato CSS en `ui-focus-contrast.test.tsx` + Chromium vivo.
  - Solo Chromium (`system-chrome`) está disponible en local Windows; `firefox`/`webkit` y `gitleaks` se ejecutan en CI Linux.
  - Los veredictos independientes de `ux-brand` y `release-guardian` siguen `PENDIENTE` (prohibida la autoaprobación).