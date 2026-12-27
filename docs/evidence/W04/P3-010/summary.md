# Resumen de evidencia — P3-010 (Re-auditoría visual, responsive, accesibilidad y copy/marca — Fase 3 Discovery)

## 1. Identificación y trazabilidad

- **Base inicial auditada (`FAIL`):** `master @ 3937e3af9d763f5b99a3e5c2cf4d476551` (commit de auditoría `dd35a519`).
- **Base actual re-auditada (`AUDIT PASS`):** `master @ ea48e1e224b3d422ccc9e88e131c67100fc317e5` (incluye `P3-MNT-01` `PR #45`, `P3-MNT-02` `PR #46` `81c12a5` y `P3-MNT-03` `PR #47` `69ac4ee`).
- **Rama de entrega:** `feat/p3-010-visual-copy-audit` (`PR #44`, sin merge; merge commit `bae9809e`).
- **Auditor (`owner_agent`):** `ux-brand` · **Reviewer:** `qa-e2e` (`PENDIENTE`) · **Release Guardian:** `release-guardian` (`PENDIENTE`).
- **Veredicto actual:** **`AUDIT PASS`** (`0` P0, **`0` P1 abiertos**, `0` P2, `10` P3 informativos).
- **Archivos propios modificados (5, `allowed_paths`):**
  - `docs/agentic/packets/P3-010.md`
  - `docs/evidence/W04/P3-010/summary.md`
  - `docs/evidence/W04/P3-010/approvals.md`
  - `docs/evidence/W04/P3-010/commands.txt`
  - `docs/evidence/W04/P3-010/visual-copy-audit.md`
- **Archivos prohibidos intactos en diff propio:** `src/**`, `tests/**`, `scripts/**`, `package.json`, `pnpm-lock.yaml`, `docs/agentic/CONTRACT_FREEZE_V1.md`, `sites/**` (`0` modificaciones).

## 2. Resumen de hallazgos por severidad

| Severidad | Inicial (`3937e3af`) | Actual (`ea48e1e2`) | IDs / Estado |
| --- | ---: | ---: | --- |
| **P0** | `0` | `0` | — |
| **P1 (bloqueante)** | `3` | **`0`** | `AUD-01`, `AUD-02`, `AUD-03` -> **`RESOLVED` en `P3-MNT-01` (`ea48e1e2`)** |
| **P2** | `0` | `0` | — |
| **P3 (informativo)** | `10` | `10` | `AUD-04`..`AUD-13` (`BACKLOG`, no bloqueantes) |

### Verificación en vivo de cierre de `AUD-01..03` y `P3-MNT-02`

1. **`AUD-01` (`RESOLVED` en `P3-MNT-01` / `ea48e1e2`):** `HomeSearchForm.tsx:17` añade `data-oak-surface="light"` y `globals.css:46-58` introduce `--oak-active-focus-ring` heredable. Verificado en vivo en Chromium (`1200x800`, `250 ms` tras `Tab`): **6/6** controles (`#home-search-q`, `#home-search-disciplina`, `Buscar retos`, `Trail`, `Running`, `Ver todos los retos`) muestran `outline: 3px solid rgb(18, 55, 42)` (`#12372A`) sobre `rgb(234, 220, 197)` (`#EADCC5`) = **`9.6797:1`** (antes `1.0251:1`). `HomeHeader` (7/7 enlaces `dark`) conserva `#B7F34A` sobre `#12372A` = **`9.923:1`**.
2. **`AUD-02` (`RESOLVED` en `P3-MNT-01` / `ea48e1e2`):** `.oak-skip-link:focus-visible` (`globals.css:88-95`) aplica `outline: 3px solid var(--oak-focus-on-light)` (`#12372A`, `offset 2px`) + halo `box-shadow: 0 0 0 7px var(--oak-surface-raised)` (`#EADCC5`). Verificado en vivo en Chromium en `/` y `/entrar`: **`9.6797:1`** vs halo `#EADCC5` y **`8.9692:1`** vs cabecera `#E3D4BB` (antes `1.1063:1`).
3. **`AUD-03` (`RESOLVED` en `P3-MNT-01` / `ea48e1e2`):** retirada `.oak-on-dark` en `Button.tsx:221`, `FilterChip.tsx:27` y `ParticipantTable.tsx:70`. Verificado en Chromium con las hojas CSS compiladas de Next.js: `FavouriteToggleButton(pressed)`, `FilterChip(selected)` y `PaginationNav(isCurrent)` sobre `data-oak-surface="light"` obtienen **`9.6797:1`** (`#12372A` sobre `#EADCC5`), y un control anidado `dark -> light -> dark` obtiene **`9.923:1`** (`#B7F34A` sobre `#12372A`).
4. **`P3-MNT-02` (`81c12a5`, verificado):** `/explorar` ya no muestra estado de error con claves `null` (`hasErrorAlert: false`, encabezado `"Aún no hay retos abiertos publicados"`); `RetoDetailHero.tsx:96-170` cumple `<dl> > div > (dt | dd)` estricto en los 5 bloques con `<OakIcon size={16}>` dentro de `<dt>` y `0` `<div>` anidados.

## 3. Verificación reproducida sobre `ea48e1e2`

Ver `commands.txt` para salidas exactas:

- `corepack pnpm install --frozen-lockfile --prefer-offline`: `EXIT=0` (`-94` paquetes tras `P3-MNT-03`)
- `corepack pnpm run lint`: `EXIT=0` (`ESLINT files=174 errors=0 warnings=0`)
- `corepack pnpm run build`: `EXIT=0` (`Next.js 16.4.6 Turbopack`)
- `corepack pnpm run test:a11y`: `EXIT=0` (`8/8`, `matrix=25/25`, `blocking=0`, `totalViolations=0`, `engine=system-chrome`)
- Sonda Chromium viva (`reaudit-live.ts`, `1200x800`): `EXIT=0`, todos los controles verificados `>= 8.9692:1`, `/explorar` sin `role="alert"`.
- Conservados desde `3937e3af` (sin cambios en los archivos afectados por `P3-MNT-01..03`): `0` hex raw fuera de `tokens.css`, `0` `#FFFFFF`/`#000000`, `0` copy prohibido, `0` Unicode icons, `0` CDN externos, SHA-256 `3/3` `.woff2` idénticos (`78,384 B <= 120 KB`), `MobileBottomNav` `0` truncamiento (`320px`/`600px`), `DialogSheet` móvil `role="dialog"` con retorno tras `Escape`.

## 4. Limitaciones honestas y siguiente paso

- `docs/brand/DESIGN_TOKENS_AND_PATTERNS.md` no existe en el repositorio (`CANONICAL_TOKENS_AND_CONTRAST.md`, `CONTRAST_MATRIX.md`, `COMPONENT_AND_STATE_INVENTORY.md` y `tokens.oak.v1.json` son las referencias vigentes).
- `test:a11y` no incluye aún `/retos/[slug]`, `/mis-retos/favoritos` autenticado, aserciones automáticas de contraste real de `outline-color`, `EventCard` con datos sembrados ni `firefox`/`webkit` en local (alcance de `P3-009` y CI Linux).
- `StepperProgress.tsx:37` mantiene `.oak-on-dark` en un `<li>` no enfocable (anotado en `AUD-03`/`AUD-13` para limpieza menor en Fase 4).
- **Siguiente paso:** revisión independiente de `qa-e2e` y cierre `ACEPTADA` por `release-guardian` sobre `PR #44` (sin merge hasta aprobación).