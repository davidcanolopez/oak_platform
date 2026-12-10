# Evidencia P2-007 — Sistema de diseño canónico, tipografías locales SIL OFL, masters SVG y primitivas UI accesibles

- **Task ID:** `P2-007`
- **Owner:** `frontend`
- **Peer Reviewer:** `qa-e2e` (`!=` `frontend`)
- **Release Guardian:** `Release Guardian`
- **Rama y base:** `feat/p2-007-design-system-primitives` sobre `master @ d54a306bd61d925771426ad72b41548ddbcbbed2`
- **Candidate SHA:** `PENDIENTE_COMMIT (SHA completo tras commit informado en el handoff)`
- **Pull Request:** `CI en PR: PENDIENTE DE EJECUCIÓN EN PR (PR hacia master abierto tras commit/push y verificado con gh pr checks --watch, sin fusionar)`

## 1. Resumen verificable de entregables (`AC-01`..`AC-05`)

- **`AC-01` (Fuentes locales `D1-04`, masters SVG `D1-03` y tokens canónicos `tokens.oak.v1.json`):** `PASS` — Descargados oficialmente desde `@fontsource/sora@5.3.1` y `@fontsource-variable/inter@5.3.1` (licencia SIL OFL 1.1 verificada en `public/fonts/sora/OFL-1.1.txt` y `public/fonts/inter/OFL-1.1.txt`, detallados en `docs/brand/FONT_LICENSES_V1.md`) con un total exacto de **`78.384` bytes (`<= 122.880` bytes / `120` KB)**:
  - `public/fonts/sora/sora-latin-600-normal.woff2`: `15.000` bytes
  - `public/fonts/sora/sora-latin-700-normal.woff2`: `15.128` bytes
  - `public/fonts/inter/inter-latin-wght-normal.woff2`: `48.256` bytes
  - Cero peticiones externas (`0` referencias a `fonts.googleapis.com` o `fonts.gstatic.com`), `font-display: swap` y `src/styles/tokens.css` + `src/lib/brand/tokens.ts` sincronizados al `100 %` con `docs/brand/tokens.oak.v1.json`.
  - Creados `5` masters SVG vectoriales (`public/brand/{oak-logo,oak-mark,oak-mark-inverse,favicon,topography-pattern}.svg`) y `docs/brand/LOGO_USAGE_V1.md` sin `#FFFFFF`, `#000000` ni filtros CSS.
- **`AC-02` (Contraste `D1-02`/`D1-05` y prohibiciones cromáticas):** `PASS` — `tests/unit/brand-tokens.test.ts` (`6/6` tests) recalcula y valida los `3` vectores ancla sRGB, `20` pares base, `45` candidatos D1 (`>= 4,5:1`), `27` pares UI/foco (`>= 3,0:1`), `2` divisores decorativos (`< 3,0:1` solo no-texto) y rechazo de los `7` pares prohibidos; restringe `oak.color.muted.700` fuera de texto denso sobre `surface.canvas`, bloquea fuentes `< 12 px`, peso `650` y variables heredadas (`--mist`, `--forest-deep`, `--deep`).
- **`AC-03` (Iconos `D1-11` y las `16` familias de `COMPONENT_AND_STATE_INVENTORY.md`):** `PASS` — `src/components/icons/OakIcons.tsx` expone `32` iconos SVG consistentes (`0` glifos Unicode UI) y `src/components/ui/**` implementa las `16` familias (`OakLogo`, `Button`/`IconButton`/`FavouriteToggleButton`, `SkipLink`/`OakLink`, `FormFields` [`TextField`, `DateField`, `TextareaField`, `SelectField`, `CheckboxField`, `RadioGroupField`, `FormErrorSummary`], `SearchInput`, `FilterChip`/`RemovableFilterChip`/`ActiveFiltersBar`, `EventCard`/`RegistrationSummaryCard`/`TrajectoryMetricCard`, `AppNavigation`/`MobileBottomNav`/`SubNavTabs`/`Breadcrumbs`, `PriceSummary`, `StepperProgress`, `DialogSheet`, `ParticipantTable`/`PaginationNav`/`AnalyticsDataTable`, `StatusBadge`/`CapacityBadge`, `InlineAlert`/`LiveToast`, `SkeletonBlock`/`ProgressBar`, `StateShell` y `PublicationChecklistPanel`/`ConsentCheckboxBlock`).
- **`AC-04` (Resolución `P1-007 P2-02` / `SPEC-05`):** `PASS` — `StateShell` (`src/components/ui/StateShell.tsx`) incorpora `asPageShell?: boolean` (`true` emite `<h1>`, `false` emite `<h2>`), garantizando exactamente `1` `<h1>` (`h1Count === 1`) tanto en vistas completas (`loading`, `delayed`, `empty`, `filtered-empty`, `error`, `offline`, `403`, `404`) como embebido tras un encabezado de página existente (`ORG_VIEWER /comunicaciones`).
- **`AC-05` (Calidad local, cobertura, build y seguridad):** `PASS` local post-edición — `6/6` ficheros / `44/44` tests unitarios y RTL (`0` skips), cobertura global **`97,67 %` líneas (`97,70 %` sentencias, `99,18 %` funciones, `91,64 %` ramas)** sobre umbrales `>= 85 %` / `>= 80 %`, `format:check`, `lint`, `typecheck`, `build` Next.js, `security:sca`, `security:secrets` y `19/19 MATCH` en `sites/**` (`docs/evidence/W03/P2-007/commands.txt`).

## 2. Seguridad, privacidad y accesibilidad

- `0` secretos detectados y `0` PII real (`security:secrets` `PASS`); `0` dependencias críticas o altas (`security:sca` `PASS`); `0` ocurrencias de `BANNED_DECK_TERMS` (`assertNoBannedMockData()` `PASS`).
- Enlaces externos en `OakLink` fuerzan `rel="noopener noreferrer"`; objetivos táctiles `>= 48x48 px`; anillo de foco `>= 3 px` (`offset >= 2 px`); soporte CSS/JS para `@media (prefers-reduced-motion: reduce)`; diálogos Radix `DialogSheet` con cierre `Escape` y retorno de foco al disparador.

## 3. Rollback y limitaciones

- **Impacto en BD / env / congelados:** Ninguno (`0` cambios en `package.json`, `pnpm-lock.yaml`, `src/shared/env.ts`, `.env*`, `scripts/ops/**`, `sites/**`, `TASK_BOARD.md`, `GATE_STATUS.md` ni artefactos congelados de `CONTRACT_FREEZE_V1`).
- **Rollback verificado:** Cerrar el PR sin fusionar y eliminar la rama `feat/p2-007-design-system-primitives`.
- **Limitaciones declaradas:** (1) `gitleaks` no está instalado localmente en `PATH` de Windows (cubierto por el job de CI del PR); (2) la validación visual E2E en navegador real (`Playwright` / `axe-core` en `320 px`, `zoom 200 %` y lector de pantalla) se ejecutará al integrar páginas de producto en `P2-010`/`P2-011`.
