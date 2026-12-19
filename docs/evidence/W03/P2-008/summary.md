# Evidencia P2-008 — Pantallas de autenticación responsive `/entrar`, `/registro` y `/recuperar-acceso`

- **Task ID:** `P2-008`
- **Owner:** `frontend`
- **Peer Reviewer:** `qa-e2e` (`!=` `frontend`)
- **Release Guardian:** `Release Guardian`
- **Rama y base:** `feat/p2-008-auth-screens` sobre `master @ d6839afaaa33cc0111cc40c75631d9ea888c4170`
- **Candidate SHA:** `PENDIENTE_COMMIT (informado tras commit/push y PR en el handoff)`
- **Pull Request:** `PR hacia master abierto tras push (sin fusionar)`

## 1. Resumen verificable de entregables

- **Rutas y semántica `WCAG 2.2 AA` (`es-ES`):**
  - `src/app/entrar/page.tsx`: `<title>` `Entrar en tu cuenta | OAK`, `<h1>` `Entrar en OAK`, soporte `motivo` (`sesion-expirada`, `requiere-acceso`, `reautenticacion`) y `returnTo` validado (`SEC-CTRL-10`).
  - `src/app/registro/page.tsx`: `<title>` `Crear cuenta de deportista | OAK`, `<h1>` `Crea tu cuenta en OAK`, soporte `estado=verificacion-enviada` y `returnTo` validado.
  - `src/app/recuperar-acceso/page.tsx`: `<title>` `Recuperar acceso a tu cuenta | OAK`, `<h1>` `Recuperar acceso`.
  - `src/components/auth/AuthShell.tsx`: `<header>`, `<main id="contenido-principal" tabIndex={-1}>`, `<footer>`, `<nav aria-label="Enlaces de acceso">`, `OakLogo` + `OakLink` + `OakIcon`, targets `>= 48x48 px`, foco visible `>= 3 px`, cero `#FFFFFF`/`#000000`, cero glifos Unicode y cero `oak.color.muted.700` sobre `surface.canvas`.
- **Integración con `/api/v1/auth/**` sin Web Storage (`TM-07`, `TM-15`, `SEC-CTRL-10`):**
  - `LoginForm.tsx` llama a `POST /api/v1/auth/login` con `credentials: "same-origin"`, sanitiza `returnTo` en entrada y salida (preservando `/` y filtros de `/explorar` + intención `FAVOURITE_SAVE`), y gestiona `401` (`AUTH_INVALID_CREDENTIALS`), `429` (`TOO_MANY_REQUESTS` con `Retry-After`), `422` (`fieldErrors`), `403`, `5xx` (con `correlationId`) y fallos de red.
  - `RegisterForm.tsx` llama a `POST /api/v1/auth/register` enviando `email`, `password` (`12..128`), `acceptPrivacyPolicy: true`, `privacyConsentVersion: "v1.0-synthetic"` y `returnTo?` opcional validado; tras `202` limpia contraseña y checkbox mostrando respuesta neutra no enumeradora.
  - `RecoverAccessForm.tsx` llama a `POST /api/v1/auth/recover` y muestra mensaje neutro `202` idéntico exista o no el correo.
  - Prevención síncrona de doble envío mediante `useRef` + `aria-busy`/`aria-disabled` conservando dimensiones del botón (`w-full min-h-[48px]`).
  - Cero imports directos de `@supabase/*`, `pg` o BD en `src/app/**` y `src/components/**`; cero `localStorage`/`sessionStorage`.

## 2. Conflicto contractual registrado para Release Guardian

- El brief de `P2-008` citaba `nombre` y `privacyAccepted` para `/registro`, pero el contrato congelado `RegisterAthleteRequestSchema` (`src/shared/contracts/auth.ts`, `P2-004`) es `z.strictObject({ email, password: min(12).max(128), acceptPrivacyPolicy: z.literal(true), privacyConsentVersion, returnTo? })`. Se implementa estrictamente el contrato del servidor (sin modificar `src/shared/**` ni `src/modules/**`) y se omite `nombre` para no recoger PII no persistida (`NFR-03`), informando al deportista que puede completarlo en su perfil tras verificar el correo.

## 3. Verificación y cobertura

- **Paso 1 (`format:check`, `lint`, `typecheck`, `test:unit`, `test:coverage`):** `PASS` (`exit 0`).
  - `10/10` ficheros de test, `96/96` tests `PASS` (`tests/unit/auth-pages.test.tsx`: `10/10 PASS`, `0` skips).
  - Cobertura global: `97.35%` stmts / `92.1%` branches / `97.94%` funcs / `97.51%` lines (umbrales `>= 85%` / `>= 80%`).
  - `src/components/auth`: `94.78%` stmts / `88.79%` branches / `97.05%` funcs / `95.01%` lines.
  - `src/app/entrar/page.tsx`: `100%` lines (`90%` branches); `src/app/recuperar-acceso/page.tsx`: `100%` lines (`100%` branches); `src/app/registro/page.tsx`: `100%` lines (`100%` branches).
- **Paso 2 (`build`, `security:sca`, `security:secrets`, `sites 19/19`, invariantes estáticos):** `PASS` (`exit 0`).
  - `next build`: compilación limpia con rutas dinámicas `ƒ /entrar`, `ƒ /recuperar-acceso`, `ƒ /registro`.
  - `security:sca`: `PASS (high=0, critical=0, moderate=14, low=1)`.
  - `security:secrets`: `PASS (files=347, findings=0, gitleaks=NOT_INSTALLED_IN_LOCAL_PATH)`.
  - `sites_sha256_match=19/19` y `STATIC_INVARIANTS_OK files_checked=10` (UTF-8 sin BOM, LF, `assertNoBannedMockData()`, `.invalid`).

## 4. Rollback y limitaciones

- **Rollback:** Cerrar el PR sin fusionar y eliminar la rama `feat/p2-008-auth-screens`.
- **Limitaciones:** `gitleaks` no está en `PATH` local de Windows (cubierto por CI del PR); E2E en navegador real (`Playwright` / `axe-core` en `320 px`, zoom `200 %` y lector de pantalla) diferido a `P2-010`/`P2-011`.
