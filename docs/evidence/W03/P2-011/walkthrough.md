# Walkthrough interno de acceso y base visual — P2-011

- **Task ID:** `P2-011` (`Revisar internamente acceso y base visual`)
- **Commit inspeccionado (`base_sha`):** `5012f637dacd93f348c17dd502487d0edc98d2cb` (`origin/master`, tras `PR #28` de `P2-008` y `PR #23` `30b59f3` de `P2-007`)
- **Revisión funcional/UX:** `analista-funcional` (`825ab284`)
- **Materialización documental:** `documentacion-handoff` (sin cambios en código productivo ni tests)
- **Alcance de la evidencia:** Inspección estática línea a línea sobre código y pruebas versionadas. **No incluye ejecución en navegador real (`Playwright`, `axe-core`, zoom `200 %` ni lector de pantalla)**, que permanece pendiente en **`P2-010`**.

---

## 1. Revisión funcional de `P2-008` (`AC-J03-01..03`, `P2-004`)

### 1.1 Rutas de acceso y enlaces cruzados

| Ruta                | Archivo y líneas verificadas                | Comportamiento verificado estáticamente                                                   |
| ------------------- | ------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `/entrar`           | `src/app/entrar/page.tsx#L10-L15,L21-L78`   | `export const dynamic = "force-dynamic"`, `metadata.title = "Entrar en tu cuenta          | OAK"`, `<h1>` `"Entrar en OAK"`vía`AuthShell`. Interpreta `motivo` (`sesion-expirada`, `requiere-acceso`, `reautenticacion`en`#L29-L53`), sanitiza `returnTo` (`sanitizeOptionalReturnTo`en`#L57`), propaga `returnTo`seguro a`/registro` (`buildAuthRouteHref`en`#L69`) y omite `returnTo`en el enlace a`/recuperar-acceso` (`#L67`). |
| `/registro`         | `src/app/registro/page.tsx#L11-L17,L23-L62` | `export const dynamic = "force-dynamic"`, `metadata.title = "Crear cuenta de deportista   | OAK"`, `<h1>` `"Crea tu cuenta en OAK"`, soporta `estado=verificacion-enviada` (`#L31-L40`) y propaga `returnTo`seguro hacia`/entrar` (`#L54`).                                                                                                                                                                                        |
| `/recuperar-acceso` | `src/app/recuperar-acceso/page.tsx#L4-L28`  | `export const dynamic = "force-dynamic"`, `metadata.title = "Recuperar acceso a tu cuenta | OAK"`, `<h1>` `"Recuperar acceso"`y enlaces cruzados a`/entrar`, `/registro`y`/` (`#L19-L23`).                                                                                                                                                                                                                                         |

### 1.2 Transporte, sesión, `returnTo`, antirebote y errores

- **Sanitización `returnTo` y destino seguro:**
  - `LoginForm` valida en entrada (`src/components/auth/LoginForm.tsx#L46-L47`) con `sanitizeOptionalReturnTo` y extrae intención de favorito con `extractPendingFavouriteIntent` (`src/components/auth/auth-client.ts#L66-L87`).
  - Al autenticar con éxito (`src/components/auth/LoginForm.tsx#L150-L158`), revalida `redirectTo` del servidor con `resolveSafeInternalReturnTo(serverRedirectTo, fallbackDestination)`.
  - `buildAuthRouteHref` (`src/components/auth/auth-client.ts#L55-L64`) omite explícitamente `returnTo` para `/recuperar-acceso` (`#L60`).
- **Cookies SSR y cero Web Storage:**
  - `fetch("/api/v1/auth/login", ...)` usa `credentials: "same-origin"` (`src/components/auth/LoginForm.tsx#L107-L115`), igual que `/api/v1/auth/register` (`src/components/auth/RegisterForm.tsx#L121-L129`) y `/api/v1/auth/recover` (`src/components/auth/RecoverAccessForm.tsx#L78-L86`).
  - Búsqueda estática en `src/**`: `0` referencias a `localStorage` ni `sessionStorage`.
- **Intención de favorito contextual:**
  - Para `/explorar?intent=fav&eventId=<uuid>`, `LoginForm` muestra el banner informativo `"Continuar para guardar tu reto"` (`src/components/auth/LoginForm.tsx#L189-L196`) con `liveMode="polite"`.
- **Antirebote y estabilidad visual en carga:**
  - Guarda síncrona `submittingRef` (`src/components/auth/LoginForm.tsx#L54,L67,L94`), `aria-busy={isSubmitting || undefined}` (`#L177`), y botón `Button` `fullWidth` con `min-h-[48px]` (`src/components/ui/Button.tsx#L96`). Patrón equivalente en `RegisterForm` (`#L53,L75,L107,L194`) y `RecoverAccessForm` (`#L37,L45,L68,L138`).
- **Gestión de errores y no enumeración (`auth-client.ts#L203-L273`):**
  - `429` / `TOO_MANY_REQUESTS` (`#L214-L231`): interpreta `Retry-After` entero en `1..86400` segundos (`parseRetryAfterSeconds`, `#L115-L128`).
  - `401` / `AUTH_INVALID_CREDENTIALS` (`#L233-L240`): mensaje neutro `"El correo o la contraseña no son válidos, o la cuenta todavía no ha sido verificada."`.
  - `422` / `VALIDATION_ERROR` (`#L242-L250`): mapeo a `fieldErrors`.
  - `403` / `FORBIDDEN` (`#L252-L260`): mensaje genérico de sesión/estado no permitido.
  - `5xx` (`#L262-L272`): incluye `correlationId` solo si cumple `UUID_PATTERN` (`#L20-L21`).
  - Respuestas `202` neutras idénticas en `/registro` (`RegisterForm.tsx#L168-L175`, `NEUTRAL_REGISTER_NOTICE_ES`) y `/recuperar-acceso` (`RecoverAccessForm.tsx#L114-L119`, `NEUTRAL_RECOVER_NOTICE_ES`), sin revelar si correos sintéticos como `atleta.historial@oak-demo.invalid` o `noexiste@oak-demo.invalid` existen.

### 1.3 Alineamiento con `RegisterAthleteRequestSchema` (`NFR-03` / `blocked_by_D1_09`)

- `src/shared/contracts/auth.ts#L27-L33` define `RegisterAthleteRequestSchema` como `z.strictObject({ email, password: min(12).max(128), acceptPrivacyPolicy: z.literal(true), privacyConsentVersion, returnTo? })`.
- `src/components/auth/RegisterForm.tsx#L88-L90` valida longitud `12..128` y `#L112-L118` envía exactamente las claves permitidas por el contrato estricto (`acceptPrivacyPolicy: true`, `privacyConsentVersion: "v1.0-synthetic"`, `returnTo?`).
- El checkbox de privacidad inicia sin premarcar (`useState(false)` en `#L49`).
- No solicita `nombre`, DNI/NIE/pasaporte ni datos de menores/salud (`NFR-03` / `blocked_by_D1_09`), e informa en `#L260`: `"No pedimos DNI ni datos de salud. Podrás completar tu nombre en tu perfil tras verificar la cuenta."`.
- **Cobertura indirecta fuera de alcance de `P2-007`/`P2-008`:** `AC-J03-02` (`/perfil`) y `AC-J03-03` (reutilización de perfil en inscripción) pertenecen a Fase 4 (`P4-001`, `P4-007`, `P4-008`).

---

## 2. Revisión visual y de marca `D1` (`P2-007` + `P2-008`, `SPEC-05`)

- **Documento raíz e idioma:** `src/app/layout.tsx#L21-L23` define `<html lang="es">` y renderiza `<SkipLink />` como primer foco.
- **Voz, marca y términos prohibidos:** copia `es-ES` sin `BANNED_DECK_TERMS` (`data/fixtures/schema.ts#L39-L48`); `OakLogo` decorativo con firma protegida dentro del enlace `"Ir al inicio de OAK"` (`src/components/auth/AuthShell.tsx#L35-L41`, `OakLogo` en `#L40`).
- **Nota menor sobre portada temporal:** `src/app/page.tsx#L14` mantiene el `StatusBadge` `"Design system WCAG 2.2 AA activo"` de la pantalla de bootstrap temporal hasta su reemplazo en `P3-005`.
- **Tokens, tipografías locales y movimiento reducido:**
  - `src/styles/tokens.css#L7-L51`: `@font-face` locales `.woff2` para `Sora` (`600`/`700`) e `Inter` (`400 800`), `0` referencias a `googleapis`/`gstatic` en `src/**`, y los `10` primitivos base (`#08291f`, `#12372a`, `#17211b`, `#b7f34a`, `#ff6b35`, `#28b7e9`, `#e3d4bb`, `#eadcc5`, `#4d6258`, `rgba(18, 55, 42, 0.18)`) sin `#FFFFFF` ni `#000000`.
  - `src/styles/tokens.css#L194-L245`: `--oak-type-label-size: 12px`, `--oak-focus-ring-width: 3px`, `--oak-focus-ring-offset: 2px`, `--oak-touch-target-min: 48px` y tokens de movimiento.
  - `src/app/globals.css#L35-L36,L46-L55,L111-L128`: `scroll-padding-top: 84px`, `scroll-padding-bottom: 84px`, `:focus-visible` con anillo `3px` / offset `2px`, y `@media (prefers-reduced-motion: reduce)`.
- **Iconos y enlaces seguros:**
  - `src/components/icons/OakIcons.tsx#L36-L194`: `32` iconos SVG con `aria-hidden: true` y `focusable: false`.
  - Cero glifos Unicode de iconos UI en las rutas de acceso (`tests/unit/auth-pages.test.tsx#L29,L61,L583`).
  - `OakLink` (`src/components/ui/OakLink.tsx#L98-L99,L109-L126`) aplica `rel="noopener noreferrer"` cuando `target="_blank"`.
- **Uso de `oak.color.muted.700` (`--oak-text-secondary`):**
  - `0` usos en `src/components/auth/**` ni en `src/app/{entrar,registro,recuperar-acceso}/**` (verificado por `tests/unit/auth-pages.test.tsx#L581` y búsqueda directa).
  - En primitivas UI, confirmado sobre contenedor `bg-[var(--oak-surface-raised)]` en: `EventCard.tsx`, `PriceSummary.tsx`, `CompliancePanel.tsx`, `DialogSheet.tsx`, `FormFields.tsx#L599`, `SearchInput.tsx`, `StepperProgress.tsx` y `ParticipantTable.tsx`.
  - Dos excepciones menores `P3` fuera de `auth` (`Button.tsx#L251` y `AppNavigation.tsx#L321`) registradas abajo para `P2-010`.
- **Targets táctiles, jerarquía `h1` y errores sin robo de foco:**
  - Targets `>= 48 px` confirmados en `Button.tsx#L96`, `AuthShell.tsx#L38,L76,L95`, `OakLink.tsx#L49-L57` y `FormFields.tsx#L575,L670`.
  - `StateShell` (`src/components/ui/StateShell.tsx#L15,L125-L170`) implementa `asPageShell = true` (`<h1>`) / `false` (`<h2>`), cubriendo `SPEC-05` (`P1-007 P2-02`).
  - `AuthShell` (`src/components/auth/AuthShell.tsx#L48-L57`) garantiza `<main id="contenido-principal" tabIndex={-1}>` y un único `<h1>`.
  - `FormErrorSummary` (`src/components/ui/FormFields.tsx#L636-L681`) + `aria-describedby` + `InlineAlert` (`src/components/ui/InlineAlert.tsx#L64-L116`) anuncian errores sin robo automático de foco, conforme a `docs/brand/BRAND_UX_CONTRACT.md#L595`.

---

## 3. Observaciones, conflictos y seguimientos (no bloqueantes para `P2-011`)

| #   | Destino                                      | Tipo / Severidad                                     | Evidencia verificada                                                                                                                                                                                            | Acción requerida                                                                                                                                                                                  |
| --- | -------------------------------------------- | ---------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | `P2-010`                                     | Pendiente navegador real / `G4`-`G5`                 | `tests/unit/auth-pages.test.tsx` solo ejecuta jsdom/RTL                                                                                                                                                         | Ejecutar `Playwright` + `axe-core` real en `320x568`, `390x844`, `768x1024`, `1200x800`, `1440x900` + zoom `200 %` + lector de pantalla NVDA/TalkBack; medir contraste efectivo de foco y escala. |
| 2   | `P2-010` / `analista-funcional` + `ux-brand` | Conflicto documental (`CONFLICTO-2`)                 | `docs/brand/BRAND_UX_CONTRACT.md#L595` (_"without unexpectedly moving focus"_) vs `docs/product/FUNCTIONAL_ACCEPTANCE_CRITERIA.md#L268` (`AC-J03-01`: _"foco movido al resumen o primer error"_)                | Resolver en una única norma antes del cierre de `P2-010` y alinear tests/implementación.                                                                                                          |
| 3   | `P2-010`                                     | `P2-007 P3-1` / `P3-2`                               | `src/components/ui/Button.tsx#L251` (`FavouriteToggleButton` `requiresAuthHint`) y `src/components/ui/AppNavigation.tsx#L321` (chevron de `Breadcrumbs`)                                                        | Garantizar que `--oak-text-secondary` no quede renderizado sobre `surface.canvas` (`sand.300`) sin contenedor `surface.raised`.                                                                   |
| 4   | `P3-008` / `AC-J02-04`                       | Seguimiento funcional                                | `src/components/auth/auth-client.ts#L66-L87` (`extractPendingFavouriteIntent`)                                                                                                                                  | Hoy solo extrae `/explorar?intent=fav&eventId=<uuid>`; contemplar `/retos/<slug>?intent=fav` cuando exista la ficha pública.                                                                      |
| 5   | Fases 4/7 (`P2-008 P3-1` / `P3-3`)           | `P3` UX/compliance                                   | `src/components/auth/RegisterForm.tsx#L259` (`"v1.0-synthetic"` literal), `src/components/ui/CompliancePanel.tsx#L132-L187`, `AC-J03-01#L268`                                                                   | Añadir enlace previo a política de privacidad (patrón `ConsentCheckboxBlock`) y reemplazar literal sintético; implementar toggle accesible `"Mostrar contraseña"` (`aria-pressed`).               |
| 6   | Limpieza `P3` menor                          | `P3` código/copy                                     | `src/components/ui/DialogSheet.tsx#L48` (`aria-describedby={description ? undefined : undefined}`), `src/components/ui/StatusBadge.tsx#L150` (`"Evento cancelado"` vs `"Prueba cancelada"` en `AC-J02-03#L208`) | Simplificar prop redundante y alinear copy con `AC-J02-03` en el siguiente PR UI que toque esos archivos.                                                                                         |
| 7   | `Release Guardian` / `orquestador-oak`       | Gobernanza / material desactualizado (`CONFLICTO-1`) | `docs/agentic/TASK_BOARD.md#L121` (`orquestador-oak` vs `ux-brand`), `TASK_BOARD.md`/`GATE_STATUS.md` en `8793e30`, `docs/evidence/W03/{P2-007,P2-008}/approvals.md` en pre-commit `PENDIENTE`                  | Confirmar reviewer de `P2-011` y sincronizar tablero, gates y `approvals.md` de PRs `#21..#28` preservando trazabilidad de `PENDIENTE` previos.                                                   |

---

## 4. Veredicto interno preliminar (no sustituye `PEER_REVIEW` ni `Release Guardian`)

- **Cobertura estática `P2-008` + base visual `D1`:** **sin defectos `P0`/`P1` detectados** en inspección estática de `master @ 5012f637dacd93f348c17dd502487d0edc98d2cb`.
- **Estado de validación en navegador real:** **`PENDIENTE` en `P2-010`**.
- **Siguiente transición solicitada:** `PEER_REVIEW` independiente por `ux-brand` y decisión final de **`Release Guardian`**.
