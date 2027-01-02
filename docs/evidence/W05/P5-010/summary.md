# Resumen de evidencia — P5-010 (Panel `/pro`, participantes, CSV seguro y analítica KPI)

## 1. Alcance implementado

- **Rama:** `feat/p5-010-pro-dashboard-participants-analytics` (desde `master @ a3d886f8`).
- **Owner:** `frontend` · **Reviewer independiente:** `qa-e2e` (`PENDIENTE`) · **Release Guardian:** `release-guardian` (`PENDIENTE`).
- **Paquete:** `docs/agentic/packets/P5-010.md` (`RG a636fc7a` / `C-P510-01..06`).
- **Archivos modificados:**
  - `src/app/pro/eventos/page.tsx`
  - `src/components/pro/pro-events-format.ts`
  - `src/components/pro/ProEventsListClient.tsx`
  - `src/components/pro/ProEventEditorWorkspace.tsx`
  - `src/components/pro/index.ts`
  - `tests/unit/pro-eventos-views.test.tsx` (adición quirúrgica para `?siguiente=` y enlaces rápidos)
- **Archivos creados:**
  - `src/app/pro/{page,loading,error}.tsx`
  - `src/app/pro/eventos/[eventId]/participantes/{page,loading,error}.tsx`
  - `src/app/pro/eventos/[eventId]/analitica/{page,loading,error}.tsx`
  - `src/components/pro/{ProDashboardSummary,ProParticipantsWorkspace,ProAnalyticsWorkspace}.tsx`
  - `src/components/pro/{pro-ops-format,pro-ops-api}.ts`
  - `tests/unit/{pro-ops-format,pro-ops-api}.test.ts`
  - `tests/unit/{pro-ops-components,pro-ops-pages}.test.tsx`
  - `tests/e2e/pro-ops-dashboard.spec.ts`
  - `docs/agentic/packets/P5-010.md`
  - `docs/evidence/W05/P5-010/**`
- **Frontera `forbidden_paths` intacta:** `src/app/pro/eventos/[eventId]/page.tsx`, `src/app/pro/eventos/nuevo/**`, `src/app/pro/eventos/[eventId]/comunicaciones/**`, `src/components/pro/communications/**`, `src/components/pro/{pro-ssr-actor,ProPageChrome,ProHeaderNav}.ts*`, `src/components/ui/**`, `src/modules/**`, `src/app/api/**`, `supabase/**`, `package.json`, `pnpm-lock.yaml`, `scripts/**`, `tests/e2e/support/local-stack.ts`, `tests/e2e/pro-eventos-{workspace,lifecycle}.spec.ts`, `data/fixtures/**`, `docs/architecture/contracts/**` y `docs/agentic/TASK_BOARD.md` sin cambios.

## 2. Hallazgos reales detectados y corregidos durante la verificación

1. **`sanitizeCsvDownloadFilename` con `.csv` sin nombre base:** el recorte inicial de puntos dejó `"csv.csv"` para `filename=".csv"`. Se extrajo la extensión `.csv` antes de sanear el nombre base, devolviendo el fallback `participantes-${eventId}.csv` cuando el nombre queda vacío.
2. **Placeholder de estado en `/participantes`:** `"Todos los estados (sin borradores)"` coincidía con `/Borrador/i` en selectores de filtro. Se cambió a `"Todos los estados"` con `hint="Confirmadas, pendientes, canceladas y reembolsadas."`.
3. **WCAG 2.2 AA `scrollable-region-focusable` en `/analitica @ 320 px` (`VP-01`):** `AnalyticsDataTable` (`src/components/ui/ParticipantTable.tsx`, prohibido editar) envuelve la tabla en `overflow-x-auto` sin `tabIndex`. Se añadió una vista móvil de tarjetas `<dl>` (`md:hidden`) y se restringió la tabla HTML a `hidden md:block`, cumpliendo además `BRAND_UX_CONTRACT.md §12.2`.
4. **WCAG 2.2 AA `scrollable-region-focusable` en `DialogSheet @ 320 px`:** el contenedor desplazable interno de `DialogSheet.tsx` carecía de contenido enfocable cuando los 16 campos superaban `85dvh` en `320×568`. Se añadió `role="region" aria-label="Datos operativos de la inscripción" tabIndex={0}` en el contenedor interno dentro de `ProParticipantsWorkspace.tsx` sin editar `src/components/ui/**`.
5. **Pulido visual en `DialogSheet`:** se eliminó el sufijo redundante `(EUR)` junto a `formatEurCents(...)` (`"23,50 EUR"` en lugar de `"23,50 EUR (EUR)"`).

## 3. Verificación reproducible

- **`corepack pnpm run format:check`:** `EXIT=0` (`All matched files use Prettier code style!`)
- **`corepack pnpm run lint`:** `EXIT=0` (`eslint . --max-warnings=0; files=415 errors=0 warnings=0`)
- **`corepack pnpm run typecheck`:** `EXIT=0` (`tsc --noEmit`)
- **`corepack pnpm run test:contract`:** `EXIT=0` (`PASS 11/11 -> reports/contract/fail-closed.json`)
- **`corepack pnpm run security:sca`:** `EXIT=0` (`PASS high=0, critical=0, moderate=13, low=5 -> reports/security/sca-audit.json`)
- **`corepack pnpm run security:sast`:** `EXIT=0` (`PASS 6/6 -> reports/security/sast-fail-closed.json`)
- **`corepack pnpm run security:secrets`:** `EXIT=0` (`PASS files=880, findings=0, gitleaks=NOT_INSTALLED_IN_LOCAL_PATH -> reports/security/secret-scan.json`)
- **`corepack pnpm exec vitest run --project unit --no-file-parallelism --coverage`:** `EXIT=0` (`57/57` archivos, `499/499` tests, `433.76s`)
  - **Global:** `98.55%` Lines (`11945/12120`) · `95.08%` Branches (`9386/9871`) · `98.5%` Statements · `98.99%` Functions
  - **Agregado P5-010 `src/`:** **`99.51%` Lines (`805/809`)** · **`95.99%` Branches (`743/774`)** (todos los archivos `>= 90%` L y B individualmente):
    - `src/app/pro/page.tsx`: `37/37 (100%)` L / `27/27 (100%)` B
    - `src/app/pro/loading.tsx`: `1/1 (100%)` L / `0/0 (100%)` B
    - `src/app/pro/error.tsx`: `2/2 (100%)` L / `0/0 (100%)` B
    - `src/app/pro/eventos/page.tsx`: `38/38 (100%)` L / `31/31 (100%)` B
    - `src/app/pro/eventos/[eventId]/participantes/page.tsx`: `51/51 (100%)` L / `42/43 (97.67%)` B
    - `src/app/pro/eventos/[eventId]/participantes/loading.tsx`: `1/1 (100%)` L / `0/0 (100%)` B
    - `src/app/pro/eventos/[eventId]/participantes/error.tsx`: `2/2 (100%)` L / `0/0 (100%)` B
    - `src/app/pro/eventos/[eventId]/analitica/page.tsx`: `76/76 (100%)` L / `57/59 (96.61%)` B
    - `src/app/pro/eventos/[eventId]/analitica/loading.tsx`: `1/1 (100%)` L / `0/0 (100%)` B
    - `src/app/pro/eventos/[eventId]/analitica/error.tsx`: `2/2 (100%)` L / `0/0 (100%)` B
    - `src/components/pro/ProDashboardSummary.tsx`: `12/12 (100%)` L / `16/16 (100%)` B
    - `src/components/pro/ProParticipantsWorkspace.tsx`: `64/66 (96.96%)` L / `75/82 (91.46%)` B
    - `src/components/pro/ProAnalyticsWorkspace.tsx`: `10/10 (100%)` L / `21/21 (100%)` B
    - `src/components/pro/pro-ops-format.ts`: `162/162 (100%)` L / `155/160 (96.87%)` B
    - `src/components/pro/pro-ops-api.ts`: `38/38 (100%)` L / `18/20 (90%)` B
    - `src/components/pro/ProEventsListClient.tsx`: `24/24 (100%)` L / `50/52 (96.15%)` B
    - `src/components/pro/ProEventEditorWorkspace.tsx`: `5/5 (100%)` L / `11/11 (100%)` B
    - `src/components/pro/pro-events-format.ts`: `279/281 (99.28%)` L / `240/252 (95.23%)` B
    - `src/components/pro/index.ts`: `0/0 (100%)` L / `0/0 (100%)` B
- **`corepack pnpm run build`:** `EXIT=0` (`Next.js 16.4.6 Turbopack`)
- **`OAK_UPDATE_EVIDENCE=1 corepack pnpm exec playwright test tests/e2e/pro-ops-dashboard.spec.ts --project=chromium-desktop --project=chromium-mobile --retries=0`:** `EXIT=0` (`4/4`, `2.4m`, `axe-p510-report.json`: **`17/17` checks**, `blockingCriticalSeriousTotal=0`, `violations=[]` en los 17 checks, `appAlerts=0`, `tooSmallTargets=[]`, `0` overflow `320 px` y `zoom 200%`, `Escape` restaura foco, descarga CSV real + `AuditLog PARTICIPANTS_EXPORTED_CSV` en PGlite, `0` `localStorage`/`sessionStorage`)
- **No-regresión `corepack pnpm exec playwright test tests/e2e/pro-eventos-workspace.spec.ts tests/e2e/pro-eventos-lifecycle.spec.ts --project=chromium-desktop --retries=0`:** `EXIT=0` (`3/3`, `2.8m`, sin `OAK_UPDATE_EVIDENCE`)
- **`corepack pnpm run test:e2e:critical`:** `EXIT=0` (`28/28`, `1.8m`, `expected=28 unexpected=0 flaky=0 skipped=0 engine=system-chrome`)
- **`corepack pnpm run test:a11y`:** `EXIT=0` (`8/8`, `1.0m`, `matrix=30/30 blockingCriticalSerious=0 engine=system-chrome`)

## 4. Evidencia visual y de accesibilidad (`docs/evidence/W05/P5-010/`)

- `axe-p510-report.json` (`17/17` checks WCAG 2.2 AA en `320/390/768/1200/1440` + `DialogSheet` abierto en `320` y `1440`, `0` violaciones)
- `p510-dashboard-1440.png`
- `p510-participantes-1440.png`
- `p510-participantes-dialog-1440.png`
- `p510-participantes-320.png`
- `p510-analitica-1440.png`

## 5. Limitaciones y riesgos residuales

- `firefox` y `webkit` no están instalados en el entorno local Windows; pruebas E2E ejecutadas en `system-chrome`.
- `gitleaks` no está instalado en el `PATH` local (`gitleaks=NOT_INSTALLED_IN_LOCAL_PATH`); el escáner nativo del repo evaluó `880` archivos con `0` hallazgos.
- E2E ejecutado contra PGlite efímero mono-sesión + GoTrue local; la validación contra PostgreSQL real y entorno staging queda para `G6`.
- El enlace rápido `Comunicaciones` en `ProEventEditorWorkspace.tsx` (y en `AppNavigation.tsx`) apunta a `/pro/eventos/[eventId]/comunicaciones`, cuya página UI se entrega en la tarea paralela `P5-MNT-COM-UI`.
- Pendientes: revisión independiente por `qa-e2e` y veredicto de `release-guardian`. Sin autoaprobación ni merge.