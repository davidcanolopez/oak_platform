# Resumen de evidencia — P4-007 (Interfaz `/perfil` de deportista, accesibilidad y bloqueo `D1-09`)

## 1. Alcance implementado

- **Rama:** `feat/p4-007-athlete-profile-ui` (creada desde `origin/master @ 504b9e7d3ae20804da0d321c6568323fcf1fcf86`).
- **Owner:** `frontend` · **Reviewer independiente:** `qa-e2e` (`PENDIENTE`) · **Release Guardian:** `release-guardian` (`PENDIENTE`).
- **Paquete:** `docs/agentic/packets/P4-007.md` (`status: "DESARROLLO"`, `candidate_sha: "PENDIENTE"`).
- **Archivos de código y pruebas creados (100 % dentro de `allowed_paths`):**
  - `src/components/profile/profile-client.ts`
  - `src/components/profile/ProfileHeaderNav.tsx`
  - `src/components/profile/ProfilePreferencesSection.tsx`
  - `src/components/profile/ProfilePrivacySection.tsx`
  - `src/components/profile/ProfileWorkspace.tsx`
  - `src/components/profile/index.ts`
  - `src/app/perfil/page.tsx`
  - `src/app/perfil/loading.tsx`
  - `src/app/perfil/error.tsx`
  - `tests/unit/perfil-client.test.tsx`
  - `tests/e2e/perfil-athlete.spec.ts`
- **Cero modificaciones** en `src/modules/**`, `src/shared/**`, `src/components/{ui,auth,catalog}/**`, `src/app/layout.tsx`, `src/app/api/**`, `scripts/ci/**`, `supabase/**`, `package.json`, `pnpm-lock.yaml` ni `TASK_BOARD.md`.

## 2. Garantías de UX, Marca, Privacidad y Seguridad

1. **RSC `/perfil` y guardias:** `<title>`: `Perfil y privacidad | OAK`, único `<h1>`: `Perfil y privacidad`, breadcrumb `Inicio > Perfil y privacidad` con target `>= 48x48 px`. `ANONYMOUS` redirige a `/entrar?returnTo=/perfil`; `ADMIN` muestra `StateShell kind="403"` sin consultar `@/modules/athlete`.
2. **`AMB-P4-01`:** Cuando `getMyProfile` lanza `AthleteDomainError` con `code === "PROFILE_NOT_FOUND"` (`404`), la ruta inicializa `initialProfile = null` con formulario editable vacío y `InlineAlert tone="info"` (`"Aún no has completado tu perfil de deportista. Completa tus datos para reutilizarlos en tus próximas inscripciones."`), sin renderizar pantalla 404 ni error.
3. **Proyección cliente sin PII sensible:** `toProfileClientData` y `toConsentClientItem` eliminan `userId`; nunca se serializa `email` ni `userId` hacia componentes cliente ni URL. `ProfileHeaderNav` envuelve `AppNavigation` (`mode="athlete"`, `currentPath="/perfil"`, `hasActiveOrganizerMembership: actor.showProSwitcher`) y cierra sesión con `POST /api/v1/auth/logout` (`credentials: "same-origin"`) -> `router.push("/")` + `router.refresh()`.
4. **3 secciones accesibles (`seccion=datos|preferencias|privacidad`):**
   - `datos`: `fullName` (`2..120`), `birthDate` (`DateField`), `phone`, `municipality` (`SelectField` con `MADRID_MUNICIPALITY_OPTIONS`, placeholder `"Selecciona un municipio"`, inicializado con `normalizeMadridMunicipality(initialProfile?.municipality ?? "") ?? ""`), `emergencyContactName`, `emergencyContactPhone`.
   - `preferencias`: `preferredDisciplines` (`trail`/`running`, `min 1 max 2` — nunca permite envío vacío) y `preferredLevel` (`INICIACION`/`MEDIO`/`AVANZADO` + sin preferencia) con copy no competitivo/no clínico (`AC-J05-05`).
   - `privacidad`: historial cronológico `ConsentRecord` (`UTC -> Europe/Madrid`, tabla semántica en `md+`, tarjetas apiladas en móvil), control append-only `EVENT_COMMUNICATIONS` (`POST /api/v1/athlete/consents`, casilla nunca premarcada y reseteada tras envío), **`AMB-P407-01`** (sin enlace muerto a `/privacidad`, resumen explícito `v1.0-synthetic`), bloque `blocked_by_D1_09` (`0` inputs de DNI/NIE/pasaporte/salud), aviso no interactivo de fase futura (`P7-007`) y botón `Cerrar sesión`.
5. **Errores y accesibilidad (`CONFLICTO-2`):** Reutiliza `D1_09_DEFAULT_MESSAGE_ES`, `D1_09_MINOR_PROFILE_MESSAGE_ES` y `MINIMUM_ADULT_AGE_YEARS` desde `@/modules/athlete/domain/*` en cliente (sin empaquetar `pg`) y desde `@/modules/athlete` en RSC. Validación cliente enfoca `FormErrorSummary` una sola vez; errores servidor (`422` incl. `POLICY_LOCKED_BY_D1_09`) anuncian con `role="status" aria-live="polite"` sin robar foco ni doble `role="alert"`. Maneja `401` (`/entrar?returnTo=/perfil&motivo=sesion-expirada`), `403`, `429` (`Retry-After`), `500` (`correlationId` validado como UUID), offline/red, `loading.tsx` y `error.tsx`.

## 3. Verificación reproducible

- `corepack pnpm exec prettier --check .` (`format:check`): `PASS`
- `corepack pnpm run lint` (`eslint . --max-warnings=0`): `PASS` (`files=208 errors=0 warnings=0`)
- `corepack pnpm run typecheck` (`tsc --noEmit`): `PASS`
- `corepack pnpm run security:sca`: `PASS (high=0, critical=0, moderate=5, low=1)`
- `corepack pnpm run security:sast`: `PASS (6/6)`
- `corepack pnpm run security:secrets`: `PASS (files=573, findings=0, gitleaks=NOT_INSTALLED_IN_LOCAL_PATH)`
- `corepack pnpm run test:unit`: `PASS (23/23 suites, 252/252 tests)`
- `corepack pnpm run test:coverage`: `PASS`
  - Global: `98.56%` Lines / `98.50%` Statements / `99.24%` Functions / `95.31%` Branches
  - Scoped `P4-007` (9 archivos `src/components/profile/**`, `src/app/perfil/**`): `98.22%` Lines (`553/563`) / `98.26%` Statements (`564/574`) / `100.00%` Functions (`87/87`) / `95.19%` Branches (`495/520`)
    - `app/perfil/page.tsx`: `100% L (35/35) / 100% S (35/35) / 100% F (3/3) / 100% B (18/18)`
    - `app/perfil/loading.tsx`: `100% L (1/1) / 100% S (1/1) / 100% F (1/1) / 100% B (0/0)`
    - `app/perfil/error.tsx`: `100% L (2/2) / 100% S (2/2) / 100% F (1/1) / 100% B (0/0)`
    - `components/profile/index.ts`: `100% L (0/0) / 100% S (0/0) / 100% F (0/0) / 100% B (0/0)`
    - `components/profile/profile-client.ts`: `98.78% L (163/165) / 98.79% S (164/166) / 100% F (27/27) / 97.00% B (227/234)`
    - `components/profile/ProfileWorkspace.tsx`: `98.52% L (134/136) / 98.56% S (137/139) / 100% F (23/23) / 92.39% B (85/92)`
    - `components/profile/ProfilePreferencesSection.tsx`: `97.82% L (90/92) / 97.91% S (94/96) / 100% F (15/15) / 93.50% B (72/77)`
    - `components/profile/ProfilePrivacySection.tsx`: `97.14% L (102/105) / 97.19% S (104/107) / 100% F (13/13) / 93.58% B (73/78)`
    - `components/profile/ProfileHeaderNav.tsx`: `96.29% L (26/27) / 96.42% S (27/28) / 100% F (4/4) / 95.23% B (20/21)`
- `corepack pnpm run build`: `PASS` (`ƒ /perfil` en Next.js 16.4.6 Turbopack)
- `corepack pnpm exec playwright test tests/e2e/perfil-athlete.spec.ts --project=chromium-desktop --retries=0`: `PASS (2/2, 1.1m, engine=system-chrome)` — las capturas dinámicas se escriben ahora en `reports/e2e/perfil-evidence/` salvo `OAK_UPDATE_EVIDENCE=1`, preservando intactos los PNG/JSON versionados en `docs/evidence/W04/P4-007/`.
  - 5 viewports (`320`, `390`, `768`, `1200`, `1440`) × 3 secciones = `15/15` checks axe-core WCAG 2.2 AA (`blockingCriticalSeriousTotal=0`, `violations=0`, `tooSmallTargets=[]`, `0` overflow, `h1Count=1`).
  - Zoom `200%` (`600x400`), teclado sin trampas con foco visible `>= 2.5px` y `prefers-reduced-motion: reduce`: `PASS`.
- `corepack pnpm run test:e2e:critical`: `PASS (expected=24 unexpected=0 flaky=0 skipped=0 engine=system-chrome)` *(corrida previa sobre el mismo `src/**` sin cambios de código)*
- `corepack pnpm run test:a11y`: `PASS (tests=8 matrix=30/30 blockingCriticalSerious=0 engine=system-chrome)` *(corrida previa sobre el mismo `src/**` sin cambios de código)*

## 4. Evidencia visual y de accesibilidad (`docs/evidence/W04/P4-007/`)

- `axe-perfil-report.json` (`15/15` checks, `0` violaciones totales)
- `perfil-empty-1440.png` (`AMB-P4-01`: `PROFILE_NOT_FOUND` -> formulario vacío + `InlineAlert info`)
- `perfil-error-1440.png` (`CONFLICTO-2`: `FormErrorSummary` enfocado + borde/texto accesible)
- `perfil-datos-390.png`, `perfil-datos-768.png`, `perfil-datos-1440.png`
- `perfil-preferencias-1440.png`
- `perfil-privacidad-390.png`, `perfil-privacidad-1440.png`

## 5. Limitaciones, desviaciones documentadas y rollback

- **Streaming RSC de `redirect()` y `StateShell kind="403"`:** Al existir `src/app/perfil/loading.tsx` y no estar habilitado `experimental.authInterrupts` ni middleware en `allowed_paths`, Next.js 16 inicia el stream con HTTP `200` y ejecuta la redirección RSC cliente a `/entrar?returnTo=/perfil` (mismo patrón visual para `ADMIN` con `StateShell kind="403"`). Los Route Handlers `/api/v1/athlete/{profile,consents}` sí devuelven HTTP `401` y `403` estrictos.
- **Nombre de proyecto Playwright:** `playwright.config.ts` (fuera de `allowed_paths`) no define un proyecto llamado `system-chrome`; se ejecutó `--project=chromium-desktop`, que resuelve automáticamente `system-chrome` vía `tests/e2e/support/browser-detect.ts`.
- **Cobertura `ADMIN`:** `tests/e2e/support/local-stack.ts` (fuera de `allowed_paths`) solo aprovisiona un usuario `ATHLETE`; la guarda `ADMIN -> StateShell kind="403"` se valida de forma unitaria en `tests/unit/perfil-client.test.tsx`.
- **Nota residual `navigator.onLine`:** En una corrida intermedia del E2E local el adaptador de red del host reportó `navigator.onLine === false`, disparando correctamente el banner de aviso offline (`Sin conexión con el servidor`); la repetición limpia sin cambios en `src/**` pasó `2/2` (`1.1m`). No se alteró `src/**` para mantener intacto el comportamiento aprobado en `PEER_REVIEW`.
- **Rollback:** `git revert <merge_sha>` (sin migraciones SQL ni cambios destructivos).
- **Pendientes:** Revisión independiente por `qa-e2e` y veredicto de `release-guardian`.
