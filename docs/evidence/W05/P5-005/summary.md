# Resumen de evidencia — P5-005 (Workspace organizador `/pro/eventos`, creación de borradores y editor por secciones)

## 1. Alcance implementado

- **Rama:** `feat/p5-005-pro-event-editor-ui` (creada desde `origin/master @ 8e72eed780cbd762252e98866876cd76915dbd71`).
- **Owner:** `frontend` · **Reviewer independiente:** `qa-e2e` (`PENDIENTE`) · **Release Guardian:** `release-guardian` (`PENDIENTE`).
- **Paquete:** `docs/agentic/packets/P5-005.md` (`status: "DESARROLLO"`, `candidate_sha: "PENDIENTE"`).
- **Archivos de código y pruebas creados (100 % dentro de `allowed_paths`):**
  - `src/components/pro/pro-events-format.ts`
  - `src/components/pro/pro-events-client.ts`
  - `src/components/pro/pro-events-api.ts`
  - `src/components/pro/pro-ssr-actor.ts`
  - `src/components/pro/ProHeaderNav.tsx`
  - `src/components/pro/ProPageChrome.tsx`
  - `src/components/pro/ProEventsListClient.tsx`
  - `src/components/pro/ProModalityDraftEditor.tsx`
  - `src/components/pro/ProEventCreateForm.tsx`
  - `src/components/pro/ProEventEditForm.tsx`
  - `src/components/pro/ProEventEditorWorkspace.tsx`
  - `src/components/pro/ProEventModalitiesReadonly.tsx`
  - `src/components/pro/ProEventChecklistSection.tsx`
  - `src/components/pro/ProEventPublicPreview.tsx`
  - `src/components/pro/index.ts`
  - `src/app/pro/eventos/page.tsx`
  - `src/app/pro/eventos/loading.tsx`
  - `src/app/pro/eventos/error.tsx`
  - `src/app/pro/eventos/nuevo/page.tsx`
  - `src/app/pro/eventos/[eventId]/page.tsx`
  - `src/app/pro/eventos/[eventId]/loading.tsx`
  - `src/app/pro/eventos/[eventId]/error.tsx`
  - `tests/unit/pro-eventos-format.test.tsx`
  - `tests/unit/pro-eventos-views.test.tsx`
  - `tests/unit/pro-eventos-forms.test.tsx`
  - `tests/e2e/pro-eventos-workspace.spec.ts`
- **Cero modificaciones** en `src/app/pro/invitacion/route.ts`, `src/app/pro/page.tsx`, `src/modules/**`, `src/shared/**`, `src/components/{ui,auth,catalog,profile}/**`, `src/app/layout.tsx`, `src/app/api/**`, `scripts/ci/**`, `supabase/**`, `package.json`, `pnpm-lock.yaml` ni `TASK_BOARD.md`.

## 2. Garantías de UX, Marca, Privacidad, Seguridad y A11y

1. **Guardias SSR (`enforceRateLimit: false`) y RBAC multi-tenant:**
   - `ANONYMOUS` redirige a `/entrar?returnTo=...`.
   - `ATHLETE` puro, usuarios sin membresía activa de organizador y `ADMIN` reciben `StateShell kind="403"` en español sin filtrar datos de organización.
   - `ORG_VIEWER` puede consultar `/pro/eventos` (sin botón crear) y `/pro/eventos/[eventId]` en **solo lectura** (campos deshabilitados y aviso explícito), y queda bloqueado (`StateShell kind="403"`) en `/pro/eventos/nuevo`.
   - Eventos inexistentes o ajenos (cross-tenant) devuelven `notFound()` sin filtrar `EventPrivateOps`; los Route Handlers `/api/v1/pro/events/{id}` responden `401`/`403`/`404` estrictos.
2. **Shell cliente (`ProHeaderNav.tsx` y `ProPageChrome.tsx`):**
   - Envuelve `<AppNavigation mode="pro" currentPath={...} activeEventId={...} user={{ displayName, hasActiveOrganizerMembership: true }} onLogout={handleLogout} />` (`POST /api/v1/auth/logout`, `credentials: "same-origin"`, redirección a `/` + `router.refresh()`), sin exponer `email` ni `userId`.
   - Reutiliza `MobileBottomNav` y `HomeFooter`.
3. **Listado `/pro/eventos`, creación `/pro/eventos/nuevo` y editor `/pro/eventos/[eventId]`:**
   - **`/pro/eventos`:** selector de organización activa si `> 1`, filtro por estado, paginación, resumen de pruebas/cupo/reservas/confirmadas, tabla en `lg+` y tarjetas apiladas en `< 1024 px` (incluyendo `768 px`).
   - **`/pro/eventos/nuevo`:** `POST /api/v1/pro/organizations/{organizationId}/events`, `slug` autogenerable y editable, `discipline` (`trail|running`), `MADRID_MUNICIPALITY_OPTIONS` con etiquetas acentuadas, conversión DST-safe `Europe/Madrid -> UTC ISO`, conversión exacta EUR -> céntimos enteros sin coma flotante (`parseEurToCents`), `publicContactEmail` opcional con aviso de fallback (`AMB-P502-01`), `1+` modalidad y tramo EUR con etiquetas distintas (`Quitar tramo N`), `privateOps`, y redirección a `/pro/eventos/[newEventId]`.
   - **`?vista=edicion`:** envía `PATCH /api/v1/pro/events/{eventId}` solo con campos modificados; **jamás** incluye `status` ni `modalities`. Deshabilita campos públicos en estados terminales (`CANCELLED`/`COMPLETED`).
   - **`?vista=modalidades`:** solo lectura con aviso explícito de que la edición tras crear el borrador se habilita en **`P5-003`**.
   - **`?vista=publicacion`:** renderiza `publishChecklist` (`isReadyToPublish`, `missingChecklistItems`) con aviso explícito de que publicar/despublicar/cerrar/cancelar pertenece a **`P5-006`** y sin enlaces muertos.
   - **`?vista=vista-previa`:** RSC invoca únicamente `getOrganizerEventPublicPreview` (nunca `getOrganizerEventDetail`), proyecta con `toProEventPreviewData` (elimina `privateOps`, `organizationId`, `organization.id`, `publishChecklist`), muestra banner de borrador y CTA deshabilitado (`interactiveCtaDisabledInPreview: true`). Verificado en HTML SSR/Flight y DOM: `0` apariciones de `SECRETO-OPS-E2E-NO-PREVIEW`, `privateOps`, `publishChecklist` ni `ORG_1_ID`.
4. **Errores (`CONFLICTO-2`), tokens `--oak-*` y accesibilidad:**
   - Errores cliente enfocan `FormErrorSummary` una sola vez al enviar (`0` `role="alert"`).
   - Errores servidor (`422`, `409`, `403`, `429 Retry-After`, `500 correlationId` validado como UUID) se anuncian en un único `role="status" aria-live="polite"` sin robo de foco ni `role="alert"`; etiquetas en español vía `SERVER_FIELD_META_MAP`; `401 -> /entrar?returnTo=...&motivo=sesion-expirada`.
   - Tokens `--oak-*`, solo `OakIcon`, objetivos táctiles `>= 48x48 px`, foco visible `>= 2.5 px` en prueba automatizada (`>= 3 px` por token CSS), `prefers-reduced-motion: reduce`, zoom `200%` (`600x400`) y `0` overflow horizontal en `320`, `390`, `768`, `1200` y `1440`.

## 3. Verificación reproducible

- `corepack pnpm run format:check`: `PASS` (`All matched files use Prettier code style!`)
- `corepack pnpm run lint`: `PASS` (`eslint . --max-warnings=0; files=270 errors=0 warnings=0`)
- `corepack pnpm run typecheck`: `PASS` (`tsc --noEmit`)
- `corepack pnpm run security:sca`: `PASS (high=0, critical=0, moderate=5, low=1)`
- `corepack pnpm run security:sast`: `PASS (6/6)`
- `corepack pnpm run security:secrets`: `PASS (files=650, findings=0, gitleaks=NOT_INSTALLED_IN_LOCAL_PATH)`
- `corepack pnpm run test:unit`: `PASS (31/31 suites, 303/303 tests)`
- `corepack pnpm run test:coverage`: `PASS`
  - Global: `98.74%` Lines (`7163/7254`) / `98.71%` Statements (`7301/7396`) / `99.34%` Functions (`1367/1376`) / `95.39%` Branches (`5692/5967`)
  - Scoped `P5-005` (22 archivos `src/app/pro/eventos/**` + `src/components/pro/**`): **`98.46%` Lines (`956/971`) / `98.55%` Statements (`1017/1032`) / `99.15%` Functions (`234/236`) / `93.23%` Branches (`881/945`)**
    - `app/pro/eventos/error.tsx`: `100% L (2/2) / 100% S (2/2) / 100% F (1/1) / 100% B (0/0)`
    - `app/pro/eventos/loading.tsx`: `100% L (1/1) / 100% S (1/1) / 100% F (1/1) / 100% B (0/0)`
    - `app/pro/eventos/page.tsx`: `100% L (37/37) / 100% S (37/37) / 100% F (3/3) / 100% B (29/29)`
    - `app/pro/eventos/[eventId]/error.tsx`: `100% L (2/2) / 100% S (2/2) / 100% F (1/1) / 100% B (0/0)`
    - `app/pro/eventos/[eventId]/loading.tsx`: `100% L (1/1) / 100% S (1/1) / 100% F (1/1) / 100% B (0/0)`
    - `app/pro/eventos/[eventId]/page.tsx`: `98.07% L (51/52) / 98.07% S (51/52) / 100% F (3/3) / 90.24% B (37/41)`
    - `app/pro/eventos/nuevo/page.tsx`: `97.43% L (38/39) / 97.5% S (39/40) / 100% F (4/4) / 97.05% B (33/34)`
    - `components/pro/ProEventChecklistSection.tsx`: `100% L (3/3) / 100% S (3/3) / 100% F (2/2) / 100% B (6/6)`
    - `components/pro/ProEventCreateForm.tsx`: `99.19% L (123/124) / 99.31% S (144/145) / 100% F (52/52) / 82.5% B (33/40)`
    - `components/pro/ProEventEditForm.tsx`: `99.08% L (108/109) / 99.19% S (123/124) / 100% F (36/36) / 96.11% B (99/103)`
    - `components/pro/ProEventEditorWorkspace.tsx`: `100% L (4/4) / 100% S (4/4) / 100% F (1/1) / 100% B (11/11)`
    - `components/pro/ProEventModalitiesReadonly.tsx`: `100% L (3/3) / 100% S (3/3) / 100% F (3/3) / 100% B (4/4)`
    - `components/pro/ProEventPublicPreview.tsx`: `93.33% L (14/15) / 93.75% S (15/16) / 100% F (5/5) / 84.21% B (32/38)`
    - `components/pro/ProEventsListClient.tsx`: `100% L (20/20) / 100% S (23/23) / 100% F (9/9) / 94.59% B (35/37)`
    - `components/pro/ProHeaderNav.tsx`: `96.15% L (25/26) / 96.15% S (25/26) / 100% F (4/4) / 92.85% B (13/14)`
    - `components/pro/ProModalityDraftEditor.tsx`: `100% L (37/37) / 100% S (52/52) / 100% F (34/34) / 90% B (9/10)`
    - `components/pro/ProPageChrome.tsx`: `100% L (3/3) / 100% S (3/3) / 100% F (2/2) / 81.81% B (9/11)`
    - `components/pro/index.ts`: `100% L (0/0) / 100% S (0/0) / 100% F (0/0) / 100% B (0/0)`
    - `components/pro/pro-events-api.ts`: `98.4% L (123/125) / 98.4% S (123/125) / 100% F (13/13) / 90.5% B (181/200)`
    - `components/pro/pro-events-client.ts`: `97.56% L (120/123) / 97.6% S (122/125) / 100% F (11/11) / 97.33% B (146/150)`
    - `components/pro/pro-events-format.ts`: `99.05% L (209/211) / 99.06% S (211/213) / 97.67% F (42/43) / 94.3% B (182/193)`
    - `components/pro/pro-ssr-actor.ts`: `94.11% L (32/34) / 94.28% S (33/35) / 85.71% F (6/7) / 91.66% B (22/24)`
- `corepack pnpm run build`: `PASS` (`ƒ /pro/eventos`, `ƒ /pro/eventos/[eventId]`, `ƒ /pro/eventos/nuevo` en Next.js 16.4.6 Turbopack)
- `OAK_UPDATE_EVIDENCE=1 corepack pnpm exec playwright test tests/e2e/pro-eventos-workspace.spec.ts --project=chromium-desktop --retries=0`: `PASS (2/2, 1.8m, engine=system-chrome)` — `20/20` checks axe-core WCAG 2.2 AA (`blockingCriticalSeriousTotal=0`, `violations=0`, `tooSmallTargets=[]`, `0` overflow, `h1Count=1`).
- `corepack pnpm exec playwright test tests/e2e/pro-eventos-workspace.spec.ts --project=chromium-desktop --retries=0`: `PASS (2/2, 1.9m, engine=system-chrome, salida -> reports/e2e/pro-eventos-evidence/)`
- `corepack pnpm run test:e2e:critical`: `PASS (expected=24 unexpected=0 flaky=0 skipped=0 engine=system-chrome)`
- `corepack pnpm run test:a11y`: `PASS (tests=8 matrix=30/30 blockingCriticalSerious=0 engine=system-chrome)`

## 4. Evidencia visual y de accesibilidad (`docs/evidence/W05/P5-005/`)

- `axe-pro-eventos-report.json` (`20/20` checks, `0` violaciones totales)
- `pro-eventos-list-390.png`, `pro-eventos-list-768.png`, `pro-eventos-list-1440.png`
- `pro-eventos-empty-1440.png` (estado filtrado vacío con botón para limpiar filtro)
- `pro-eventos-error-1440.png` (`CONFLICTO-2`: `FormErrorSummary` enfocado al enviar borrador inválido)
- `pro-eventos-editor-390.png`, `pro-eventos-editor-768.png`, `pro-eventos-editor-1440.png`
- `pro-eventos-preview-1440.png` (banner de borrador, CTA deshabilitado, cero datos privados)

## 5. Limitaciones, desviaciones documentadas y rollback

- **Hallazgo upstream en `src/components/ui/AppNavigation.tsx` (fuera de `allowed_paths`):** En `mode="pro"` a `768 px`, el contenedor `div` y `<nav aria-label="Navegación de organizador">` en `AppNavigation.tsx` carecen de `flex-wrap`/`min-w-0`, empujando `Analítica` hasta `898 px`. Como `src/components/ui/**` no puede editarse en `P5-005`, se mitigó con un envoltorio `contents` en `src/components/pro/ProHeaderNav.tsx` que aplica `min-w-0 flex-wrap` únicamente al header `mode="pro"` (preservando `sticky top-0`). Recomendación para tarea transversal UI: añadir `min-w-0 flex-wrap` directamente en `AppNavigation.tsx`.
- **Breakpoint tabla/tarjetas a `768 px`:** `ProEventsListClient.tsx` muestra tarjetas apiladas hasta `< 1024 px` (`lg:hidden`) y tabla completa en `lg+` (`hidden lg:block`) para evitar el recorte de la columna `ACCIONES` en tablets verticales (`768 px`).
- **Streaming RSC de `redirect()` y `notFound()`:** Al existir `loading.tsx`, Next.js 16 inicia el stream con HTTP `200` y resuelve la redirección/404 cliente en la frontera RSC. Los Route Handlers `/api/v1/pro/events/{id}` sí devuelven HTTP `401`, `403` y `404` estrictos. No se creó `not-found.tsx` por quedar fuera de `allowed_paths`.
- **Escaneo local de secretos:** `gitleaks` no está instalado en el `PATH` local (`gitleaks=NOT_INSTALLED_IN_LOCAL_PATH`); el escáner nativo del repo evaluó `650` archivos con `0` hallazgos.
- **Corte de suspensión del host durante verificación:** Una primera corrida de `test:unit` (`task-343`) coincidió con la suspensión nocturna del equipo (`42054.55s`) y una segunda (`task-355`) detectó timeout de `5000ms` bajo carga paralela en el primer test de `tests/unit/pro-eventos-forms.test.tsx`; se igualó el timeout a `15000ms` en los 3 primeros casos y la corrida completa posterior (`task-367`) pasó `31/31` suites (`303/303` tests) con `exit 0`.
- **Rollback:** `git revert <merge_sha>` sobre `master` (sin migraciones SQL ni cambios destructivos).
- **Pendientes:** Revisión independiente por `qa-e2e` y veredicto de `release-guardian`. Sin autoaprobación ni merge.
