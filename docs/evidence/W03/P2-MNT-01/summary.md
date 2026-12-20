# Evidencia P2-MNT-01 — Cierre UI/a11y pre-P2-012

- **Task ID:** `P2-MNT-01`
- **Owner:** `frontend`
- **Peer Reviewer asignado:** `ux-brand` (`!=` `frontend`, `PENDIENTE`)
- **Release Guardian:** `Release Guardian` (`PENDIENTE`)
- **Rama y base:** `feat/p2-mnt-01-ui-a11y-closure` sobre `origin/master @ 1b2b32895c47f5dce2245ed7d0ca8ea608bba145`
- **Candidate SHA:** `PENDIENTE_COMMIT` (informado tras commit/push y PR)
- **Pull Request:** `PR contra master abierto tras push (sin fusionar)`

## 1. Cambios implementados

1. **Toggle accesible `Mostrar contraseña` (`AC-J03-01#L268`):**
   - `src/components/icons/OakIcons.tsx`: añadidos `action-eye` y `action-eye-off` usando `lucide-react` (`Eye`, `EyeOff`), con `aria-hidden="true"` y `focusable="false"` (`32 -> 34` iconos SVG, cero Unicode).
   - `src/components/ui/FormFields.tsx`: `TextField` incorpora `passwordToggle`, `passwordVisible` y `onPasswordVisibleChange` (controlado/no controlado), botón `type="button"` con `aria-pressed`, `aria-controls={fieldId}`, `aria-label` `"Mostrar contraseña"` / `"Ocultar contraseña"`, objetivo `>= 48x48 px` (`min-h-[48px] min-w-[48px]`), foco visible global `3px`/`2px`, `spellCheck={false}` en campos `password` y deshabilitado coherente cuando `disabled=true`. `FormErrorSummary` acepta `ref` nativo React 19.
   - `src/components/auth/LoginForm.tsx`: `passwordToggle` activo manteniendo `autoComplete="current-password"`.
   - `src/components/auth/RegisterForm.tsx`: `passwordToggle` controlado manteniendo `autoComplete="new-password"`; al recibir `202` se limpia la contraseña y se resetea la visibilidad a oculta (`setShowPassword(false)`).
2. **Conciliación `CONFLICTO-2` (`BRAND_UX_CONTRACT.md#L595` + `AC-J03-01#L268`):**
   - `src/components/auth/{LoginForm,RegisterForm,RecoverAccessForm}.tsx`:
     - Nunca roban foco al escribir ni al hacer `blur`.
     - Solo tras `onSubmit` explícito con errores de validación cliente síncronos mueven el foco una única vez a `FormErrorSummary` (`tabIndex={-1}`).
     - Eliminado el doble anuncio competitivo: cuando `FormErrorSummary` muestra errores cliente o errores de campo `422` del servidor, no se renderiza `InlineAlert` con `role="alert"`. `InlineAlert` queda para banners globales de servidor/red (`401`, `429`, `422` sin campos mapeados, error de red) o avisos `202` neutros (`role="status"`).
3. **Cierre `P2-007 P3-1 / P3-2` y limpieza UI `P2-011`:**
   - `src/components/ui/Button.tsx`: `FavouriteToggleButton` enlaza `requiresAuthHint` con `aria-describedby` y aplica fondo `bg-[var(--oak-surface-raised)]` para garantizar contraste `>= 4.85:1` con `--oak-text-secondary`.
   - `src/components/ui/AppNavigation.tsx`: chevron de `Breadcrumbs` cambia de `--oak-text-secondary` a `--oak-text-brand`.
   - `src/components/ui/DialogSheet.tsx`: eliminado ternario redundante `aria-describedby={description ? undefined : undefined}`, dejando que Radix enlace `Dialog.Description`.
   - `src/components/ui/StatusBadge.tsx`: `CapacityBadge state="cancelled"` actualiza copy a `"Prueba cancelada"` (`AC-J02-03#L208`).
   - `tests/unit/ui-primitives.test.tsx`: reemplazado `https://stripe.com/es` por `https://pagos-demo.invalid/es`.

## 2. Verificación y cobertura

Salida resumida y comandos exactos en [`commands.txt`](./commands.txt):

- **Step 1 (`format:check`, `lint --max-warnings=0`, `typecheck`, `test:unit`, `test:coverage`):** `PASS` (`exit 0`).
  - `11/11` archivos de test, `108/108` tests `PASS` (`0` skips).
  - Global: `98.11%` lines (`2443/2490`) · `93.29%` branches (`2116/2268`) · `97.97%` stmts · `98.58%` funcs.
  - **Cobertura del diff en los `9` ficheros `src/` modificados:** **`100.00%` lines (`56/56`) y `100.00%` branches (`51/51`), `missed=NONE`**.
- **Step 2 (`build`, `security:sca`, `security:secrets`, `sites/** 19/19`, invariantes):** `PASS` (`exit 0`).
  - `next build`: compilación limpia (`ƒ /entrar`, `ƒ /recuperar-acceso`, `ƒ /registro`).
  - `security:sca`: `PASS (high=0, critical=0, moderate=14, low=1)`.
  - `security:secrets`: `PASS (files=380, findings=0, gitleaks=NOT_INSTALLED_IN_LOCAL_PATH)`.
  - `SITES_SHA256=19/19`, `STATIC_INVARIANTS=PASS files=11` (UTF-8 sin BOM, `LF`, cero `stripe.com`, `.invalid`, `assertNoBannedMockData()`).

## 3. Cobertura por fichero `src/` modificado

| Archivo                                     | Lines            | Branches           | Stmts    | Funcs   |
| ------------------------------------------- | ---------------- | ------------------ | -------- | ------- |
| `src/components/icons/OakIcons.tsx`         | `100% (40/40)`   | `100% (42/42)`     | `100%`   | `100%`  |
| `src/components/ui/FormFields.tsx`          | `100% (69/69)`   | `85.92% (171/199)` | `100%`   | `100%`  |
| `src/components/ui/Button.tsx`              | `100% (31/31)`   | `96.33% (105/109)` | `100%`   | `100%`  |
| `src/components/ui/AppNavigation.tsx`       | `100% (30/30)`   | `94% (47/50)`      | `100%`   | `100%`  |
| `src/components/ui/DialogSheet.tsx`         | `100% (3/3)`     | `91.66% (11/12)`   | `100%`   | `100%`  |
| `src/components/ui/StatusBadge.tsx`         | `100% (14/14)`   | `100% (26/26)`     | `100%`   | `100%`  |
| `src/components/auth/LoginForm.tsx`         | `97.4% (75/77)`  | `93.61% (44/47)`   | `97.5%`  | `100%`  |
| `src/components/auth/RegisterForm.tsx`      | `96.55% (84/87)` | `92.85% (52/56)`   | `95.6%`  | `90.9%` |
| `src/components/auth/RecoverAccessForm.tsx` | `96.66% (58/60)` | `92.85% (26/28)`   | `96.72%` | `100%`  |

## 4. Rollback y limitaciones

- **Rollback:** cerrar el PR sin fusionar y eliminar la rama `feat/p2-mnt-01-ui-a11y-closure`.
- **Limitaciones:** `gitleaks` no está disponible en `PATH` local de Windows (ejecutado en el job obligatorio de CI del PR). Las pruebas en navegador real (`Playwright`, `axe-core`, zoom `200 %` y lector de pantalla) quedan pendientes en `P2-010`/`P2-012`.
