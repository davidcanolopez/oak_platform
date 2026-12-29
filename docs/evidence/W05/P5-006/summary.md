# Resumen de evidencia — P5-006 (Ciclo de vida de eventos y paridad de vista previa pública)

## 1. Alcance implementado

- **Rama:** `feat/p5-006-lifecycle-preview` (desde `master @ 8c6282f937c7c8638cd16248446fd421f34b30cb`).
- **Owner:** `frontend` · **Reviewer independiente:** `qa-e2e` (`PENDIENTE`) · **Release Guardian:** `release-guardian` (`PENDIENTE`).
- **Paquete:** `docs/agentic/packets/P5-006.md` (`DoR PASS 4de8e087`).
- **Archivos dentro de `allowed_paths`:**
  - Modificados:
    - `src/components/pro/ProEventChecklistSection.tsx`
    - `src/components/pro/ProEventEditorWorkspace.tsx`
    - `src/components/pro/ProEventPublicPreview.tsx`
    - `src/components/pro/index.ts`
    - `src/components/pro/pro-events-api.ts`
    - `src/components/pro/pro-events-format.ts`
    - `tests/unit/pro-eventos-format.test.tsx` (solo adiciones; L262-266 intactas)
    - `tests/unit/pro-eventos-views.test.tsx` (quirúrgico L402, L434, L659)
    - `tests/e2e/pro-eventos-workspace.spec.ts` (quirúrgico L674, L687)
  - Creados:
    - `src/components/pro/ProEventLifecycleActions.tsx`
    - `tests/unit/pro-eventos-lifecycle.test.tsx`
    - `tests/e2e/pro-eventos-lifecycle.spec.ts`
    - `docs/agentic/packets/P5-006.md`
    - `docs/evidence/W05/P5-006/**`
- **Cero cambios en `forbidden_paths`:** `docs/evidence/W05/P5-005/` restaurado y verificado intacto; `src/modules/**`, `src/shared/**`, `src/app/api/**`, `src/components/{ui,auth,catalog,profile,icons}/**`, `src/app/pro/eventos/[eventId]/preview/page.tsx`, `supabase/**`, `data/fixtures/**` y contratos congelados sin modificar.

## 2. Hallazgos resueltos en la reanudación

1. **Diagnóstico del fallo previo (`pro-eventos-lifecycle.spec.ts:560`):** La inspección de `trace.zip` confirmó que el timeout en `waitForResponse` se debió al aviso `"Sin conexión con el servidor"` emitido por `isBrowserOffline()` (`navigator.onLine === false`) al coincidir la corrida anterior con la caída de red del host. En la ejecución actual el `POST /api/v1/pro/organizations/{id}/events` devolvió `201` de forma inmediata.
2. **Aserción `CONFLICTO-2` en Playwright (`#__next-route-announcer__`):** Next.js renderiza un `<div id="__next-route-announcer__" role="alert">` en shadow DOM abierto. Se acotaron las aserciones E2E a `[role='alert']:not(#__next-route-announcer__)` para verificar `0` alertas de aplicación en `<main>`, cabecera, pie y portales Radix (`DialogSheet`).
3. **Bug real de accesibilidad corregido en `ProEventLifecycleActions.tsx`:** El montaje condicional de `DialogSheet` (`{activeDialog && ... <DialogSheet open={true}>}`) desmontaba el árbol antes de que Radix restaurase el foco al botón disparador al pulsar `Escape` o cancelar. Se añadió `lastTriggerRef` + `shouldRestoreFocusRef` + `useEffect` que devuelve el foco únicamente en cierres manuales (`closeDialog`) cuando el botón sigue conectado y habilitado (sin robo de foco en errores de servidor conforme a `CONFLICTO-2`), más la aserción correspondiente en `tests/unit/pro-eventos-lifecycle.test.tsx`.
4. **Pulido de capturas E2E tras inspección visual:** La revisión directa de los PNG detectó skeleton de streaming en `p506-preview-closed-1440.png`, scroll de cabecera sticky en `p506-publicacion-closed-1440.png` / `p506-publicacion-cancelled-1440.png` y actualización en curso del badge superior. Se añadieron esperas explícitas a `h1` y badges de servidor (`Cerrada`/`Cancelada`, confirmando `router.refresh()`) y `window.scrollTo(0, 0)` antes de las capturas `fullPage: true`, regenerando y reinspeccionando visualmente los 3 archivos.

## 3. Verificación reproducible

- **`corepack pnpm run format:check`:** `EXIT=0` (`All matched files use Prettier code style!`)
- **`corepack pnpm run lint`:** `EXIT=0` (`eslint . --max-warnings=0; files=287 errors=0 warnings=0`)
- **`corepack pnpm run typecheck`:** `EXIT=0` (`tsc --noEmit`)
- **`corepack pnpm run test:contract`:** `EXIT=0` (`PASS 11/11 -> reports/contract/fail-closed.json`)
- **`corepack pnpm run security:sca`:** `EXIT=0` (`PASS high=0, critical=0, moderate=5, low=1 -> reports/security/sca-audit.json`)
- **`corepack pnpm run security:sast`:** `EXIT=0` (`PASS 6/6 -> reports/security/sast-fail-closed.json`)
- **`corepack pnpm run security:secrets`:** `EXIT=0` (`PASS files=684, findings=0, gitleaks=NOT_INSTALLED_IN_LOCAL_PATH -> reports/security/secret-scan.json`)
- **`corepack pnpm run test:coverage`:** `EXIT=0` (`35/35` suites, `332/332` tests, `66.10s`)
  - **Global:** `98.74%` Lines (`7923/8024`) · `98.71%` Statements (`8068/8173`) · `99.19%` Functions (`1472/1484`) · `95.67%` Branches (`6240/6522`)
  - **Diff `src/` vs `8c6282f937c7c8638cd16248446fd421f34b30cb`:** **`98.48%` Lines (`259/263`)** · **`95.60%` Branches (`261/273`)** (umbral `>=90% L y B` cumplido en agregado y por archivo):
    - `src/components/pro/ProEventChecklistSection.tsx`: `11/11 (100.00%)` L / `18/18 (100.00%)` B
    - `src/components/pro/ProEventEditorWorkspace.tsx`: `1/1 (100.00%)` L / `0/0 (100.00%)` B
    - `src/components/pro/ProEventLifecycleActions.tsx`: `158/162 (97.53%)` L / `137/145 (94.48%)` B
    - `src/components/pro/ProEventPublicPreview.tsx`: `15/15 (100.00%)` L / `24/24 (100.00%)` B
    - `src/components/pro/index.ts`: `0/0 (100.00%)` L / `0/0 (100.00%)` B
    - `src/components/pro/pro-events-api.ts`: `21/21 (100.00%)` L / `40/43 (93.02%)` B
    - `src/components/pro/pro-events-format.ts`: `53/53 (100.00%)` L / `42/43 (97.67%)` B
- **`corepack pnpm run build`:** `EXIT=0` (`Next.js 16.4.6 Turbopack`)
- **`OAK_UPDATE_EVIDENCE=1 corepack pnpm exec playwright test tests/e2e/pro-eventos-lifecycle.spec.ts --project=chromium-desktop --retries=0`:** `EXIT=0` (`1/1`, `32.3s` total / `25.8s` test, `axe-p506-report.json`: `15/15` checks, `blockingCriticalSeriousTotal=0`, `violations=[]`, `tooSmallTargets=[]`, `0` overflow, `h1Count=1`)
- **`corepack pnpm exec playwright test tests/e2e/pro-eventos-workspace.spec.ts --project=chromium-desktop --retries=0`:** `EXIT=0` (`2/2`, `50.3s`)
- **`corepack pnpm run test:e2e:critical`:** `EXIT=0` (`24/24`, `1.2m`, `expected=24 unexpected=0 flaky=0 skipped=0 engine=system-chrome`)
- **`corepack pnpm run test:a11y`:** `EXIT=0` (`8/8`, `39.4s`, `matrix=30/30 blockingCriticalSerious=0 engine=system-chrome`)

## 4. Garantías verificadas (`DoR 4de8e087`)

- **Placeholder eliminado:** `"Acciones de ciclo de vida en P5-006"` sustituido por `ProEventLifecycleActions`.
- **RBAC y estados terminales:** `ORG_VIEWER`, `CANCELLED` y `COMPLETED` muestran aviso `liveMode="off"` y `0` botones de mutación habilitados; `"Ver ficha pública"` -> `/retos/${slug}` únicamente cuando `status !== "DRAFT"`.
- **4 transiciones reales PGlite:** `publish` (sin body/Content-Type, manejo dinámico `422 EVENT_PUBLISH_CHECKLIST_INCOMPLETE` con enlaces `Revisar sección`), `unpublish` (preaviso `warning liveMode="off"` sin bloqueo cliente y `409` real ante reservas), `close` (sin botón `COMPLETED`/`Finalizar`), `cancel` (advertencia irreversible sin reembolsos automáticos, `reason` trimmed `5..500`, validación cliente/servidor y conservación de `reason` ante error/red).
- **`CONFLICTO-2` y `P505-P3-01`:** `0` `[role="alert"]` emitidos por la aplicación (`liveMode="polite"` en dinámicos, `liveMode="off"` en estáticos/preavisos); `break-all` aplicado únicamente cuando existe `preview.publicContactEmail` real.
- **Separación SSR en `?vista=vista-previa`:** HTML SSR verificado sin `SECRETO-P506-E2E-NO-PREVIEW`, `privateOps`, `publishChecklist` ni `ORG_1_ID`.

## 5. Evidencia visual y de accesibilidad (`docs/evidence/W05/P5-006/`)

- `axe-p506-report.json` (`15/15` checks WCAG 2.2 AA en `320/390/768/1200/1440`, `0` violaciones)
- `p506-publicacion-draft-1440.png`
- `p506-preview-published-1440.png`
- `p506-publicacion-closed-1440.png`
- `p506-preview-closed-1440.png`
- `p506-cancel-dialog-1440.png`
- `p506-publicacion-cancelled-1440.png`

## 6. Limitaciones y riesgos residuales

- `firefox` y `webkit` no están instalados en el entorno local Windows; pruebas E2E ejecutadas en `system-chrome`.
- `gitleaks` no está instalado en el `PATH` local (`gitleaks=NOT_INSTALLED_IN_LOCAL_PATH`); el escáner nativo del repo evaluó `684` archivos con `0` hallazgos.
- E2E ejecutado contra PGlite efímero + GoTrue local; la verificación contra PostgreSQL real y entorno staging queda para `G6`.
- En `p506-preview-published-1440.png` y `p506-preview-closed-1440.png`, el correo sintético `contacto-lozoya@oak-demo.invalid` se parte con `break-all` por requisito explícito de `P505-P3-01`.
- Pendientes: revisión independiente por `qa-e2e` y veredicto de `release-guardian`. Sin autoaprobación ni merge.
