# Paquete de trabajo P2-MNT-01 — Cierre UI/a11y pre-P2-012

## 1. Cabecera exacta

    packet_version: "1.0"
    task_id: "P2-MNT-01"
    title: "Cerrar hallazgos UI/a11y pre-P2-012: Mostrar contraseña, CONFLICTO-2, P2-007 P3-1/P3-2, DialogSheet y StatusBadge"
    type: "refactor"
    priority: "P1"
    status: "PEER_REVIEW"
    requested_by: "Orchestrator / Pre-P2-012"
    owner_agent: "frontend"
    reviewer_agent: "ux-brand"
    guardian_agent: "Release Guardian"
    created_at_utc: "2026-12-19T21:05:47Z"
    due_at_utc: "2026-12-20T23:59:59Z"
    repository: "https://github.com/davidcanolopez/oak_platform.git"
    branch: "feat/p2-mnt-01-ui-a11y-closure"
    base_branch: "master"
    base_sha: "1b2b32895c47f5dce2245ed7d0ca8ea608bba145"
    candidate_sha: "PENDIENTE_COMMIT"

## 2. Objetivo y valor

    objective: |
      Cerrar en un único diff revisable los hallazgos UI y de accesibilidad detectados en P2-007 y P2-011 antes de P2-012: toggle accesible "Mostrar contraseña" con iconos SVG propios, conciliación de CONFLICTO-2 sin doble anuncio role="alert", contraste seguro en P2-007 P3-1/P3-2, limpieza de aria-describedby en DialogSheet, alineación de copy "Prueba cancelada" en StatusBadge y dominio .invalid en pruebas unitarias.

    user_value: |
      Personas deportistas y usuarias de lector de pantalla/teclado pueden revelar u ocultar su contraseña con controles accesibles >= 48x48 px, reciben un único anuncio coherente al enviar formularios con errores síncronos sin robo de foco al escribir ni hacer blur, y disfrutan de contraste y copy consistentes con AC-J02-03 y AC-J03-01.

## 3. Contexto y fuentes de verdad

    context:
      product_reference:
        - "docs/product/FUNCTIONAL_ACCEPTANCE_CRITERIA.md — AC-J02-03#L208 ('Prueba cancelada') y AC-J03-01#L268 ('Mostrar contraseña' y foco tras envío fallido)"
      brand_ux_reference:
        - "docs/brand/BRAND_UX_CONTRACT.md#L595 (CONFLICTO-2: sin robo inesperado de foco al escribir o hacer blur)"
        - "docs/evidence/W03/P2-011/walkthrough.md (§3: seguimientos P2-007 P3-1/P3-2, CONFLICTO-2, Mostrar contraseña, DialogSheet, StatusBadge)"
      related_decisions:
        - "D1 = APPROVED (archivos congelados en P1-013 sin modificar)"

## 4. Alcance y límites

    scope:
      in:
        - "Iconos SVG action-eye y action-eye-off en OakIcons.tsx (lucide-react Eye / EyeOff, aria-hidden, sin Unicode)."
        - "Propiedad accesible passwordToggle (modo controlado y no controlado) en TextField y ref en FormErrorSummary (FormFields.tsx)."
        - "Integración de Mostrar contraseña en LoginForm.tsx (autoComplete=current-password) y RegisterForm.tsx (autoComplete=new-password, reseteo de visibilidad a oculta tras 202)."
        - "Conciliación CONFLICTO-2 en LoginForm.tsx, RegisterForm.tsx y RecoverAccessForm.tsx: foco único en FormErrorSummary solo tras onSubmit síncrono con errores de validación cliente, nunca al escribir/blur ni en respuestas asíncronas 422, y cero role=alert competitivo cuando FormErrorSummary muestra errores de campo."
        - "P2-007 P3-1: FavouriteToggleButton (Button.tsx) enlaza requiresAuthHint con aria-describedby y fondo bg-[var(--oak-surface-raised)]."
        - "P2-007 P3-2: Breadcrumbs (AppNavigation.tsx) usa var(--oak-text-brand) en el chevron separador en lugar de var(--oak-text-secondary)."
        - "DialogSheet.tsx: eliminación del ternario redundante aria-describedby={description ? undefined : undefined}, delegando en Radix Dialog.Description."
        - "StatusBadge.tsx: copy 'Evento cancelado' -> 'Prueba cancelada' (AC-J02-03#L208)."
        - "tests/unit/ui-primitives.test.tsx: sustitución de dominio stripe.com por pagos-demo.invalid y cobertura de todos los cambios."
      out:
        - "Cambios en documentos congelados P1-013 (BRAND_UX_CONTRACT.md, FUNCTIONAL_ACCEPTANCE_CRITERIA.md)."
        - "Cambios en contratos/módulos backend, BD, scripts, dependencias o tableros de gobierno."
        - "Ejecución Playwright/axe-core en navegador real (corresponde a P2-010/P2-012)."
      allowed_paths:
        - "src/components/icons/OakIcons.tsx"
        - "src/components/ui/FormFields.tsx"
        - "src/components/ui/Button.tsx"
        - "src/components/ui/AppNavigation.tsx"
        - "src/components/ui/DialogSheet.tsx"
        - "src/components/ui/StatusBadge.tsx"
        - "src/components/auth/LoginForm.tsx"
        - "src/components/auth/RegisterForm.tsx"
        - "src/components/auth/RecoverAccessForm.tsx"
        - "tests/unit/ui-primitives.test.tsx"
        - "tests/unit/auth-pages.test.tsx"
        - "docs/agentic/packets/P2-MNT-01.md"
        - "docs/evidence/W03/P2-MNT-01/{summary.md,approvals.md,commands.txt}"
      forbidden_paths:
        - "docs/brand/BRAND_UX_CONTRACT.md"
        - "docs/product/FUNCTIONAL_ACCEPTANCE_CRITERIA.md"
        - "src/modules/**"
        - "src/shared/**"
        - "supabase/**"
        - "scripts/**"
        - "package.json"
        - "docs/agentic/TASK_BOARD.md"
        - "docs/agentic/GATE_STATUS.md"
        - "sites/**"

## 5. Criterios de aceptación

| ID    | Descripción                                                                                                                                                                                                                                                        | Evidencia                                                                   | Estado |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------- | ------ |
| AC-01 | Toggle accesible "Mostrar contraseña" / "Ocultar contraseña" (`type="button"`, `aria-pressed`, `aria-controls`, `>= 48x48 px`, foco visible `>= 3 px`, iconos SVG) en LoginForm y RegisterForm; resetea a oculta tras `202` en RegisterForm.                       | `tests/unit/ui-primitives.test.tsx` + `tests/unit/auth-pages.test.tsx`      | PASS   |
| AC-02 | CONFLICTO-2 en LoginForm, RegisterForm y RecoverAccessForm: foco movido una sola vez a `FormErrorSummary` tras `onSubmit` síncrono con errores cliente; nunca en escritura/blur ni en `422` asíncrono; cero `role="alert"` competitivo junto a `FormErrorSummary`. | `tests/unit/auth-pages.test.tsx`                                            | PASS   |
| AC-03 | `FavouriteToggleButton` enlaza `requiresAuthHint` mediante `aria-describedby` con fondo `bg-[var(--oak-surface-raised)]`.                                                                                                                                          | `src/components/ui/Button.tsx` + `tests/unit/ui-primitives.test.tsx`        | PASS   |
| AC-04 | Chevron de `Breadcrumbs` usa `--oak-text-brand` evitando dependencia de `muted.700` sobre canvas.                                                                                                                                                                  | `src/components/ui/AppNavigation.tsx` + `tests/unit/ui-primitives.test.tsx` | PASS   |
| AC-05 | `DialogSheet` elimina `aria-describedby={description ? undefined : undefined}` exponiendo la descripción accesible real de `Dialog.Description`.                                                                                                                   | `src/components/ui/DialogSheet.tsx` + `tests/unit/ui-primitives.test.tsx`   | PASS   |
| AC-06 | `CapacityBadge` en estado `cancelled` muestra `"Prueba cancelada"` alineado con `AC-J02-03#L208`.                                                                                                                                                                  | `src/components/ui/StatusBadge.tsx` + `tests/unit/ui-primitives.test.tsx`   | PASS   |
| AC-07 | `tests/unit/ui-primitives.test.tsx` sustituye `stripe.com` por `pagos-demo.invalid`.                                                                                                                                                                               | `tests/unit/ui-primitives.test.tsx`                                         | PASS   |
| AC-08 | Checks completos en verde (`format:check`, `lint`, `typecheck`, `test:unit`, `test:coverage`, `build`, `security:sca`, `security:secrets`), `DIFF_COV = 100%` líneas y ramas, `sites/** 19/19`, UTF-8 sin BOM, LF, `.invalid`, `assertNoBannedMockData()`.         | `docs/evidence/W03/P2-MNT-01/commands.txt`                                  | PASS   |

## 6. Dependencias y gates

    dependencies:
      - "master @ 1b2b32895c47f5dce2245ed7d0ca8ea608bba145 (P2-011 merged PR #30)"
      - "P2-007 (primitivas UI) y P2-008 (formularios auth)"
    required_gates:
      - "G1"
      - "G2"

## 7. Informe de entrega (`delivery_report`)

    delivery_report:
      candidate_sha: "PENDIENTE_COMMIT"
      files_created:
        - "docs/agentic/packets/P2-MNT-01.md"
        - "docs/evidence/W03/P2-MNT-01/summary.md"
        - "docs/evidence/W03/P2-MNT-01/approvals.md"
        - "docs/evidence/W03/P2-MNT-01/commands.txt"
      files_modified:
        - "src/components/icons/OakIcons.tsx"
        - "src/components/ui/FormFields.tsx"
        - "src/components/ui/Button.tsx"
        - "src/components/ui/AppNavigation.tsx"
        - "src/components/ui/DialogSheet.tsx"
        - "src/components/ui/StatusBadge.tsx"
        - "src/components/auth/LoginForm.tsx"
        - "src/components/auth/RegisterForm.tsx"
        - "src/components/auth/RecoverAccessForm.tsx"
        - "tests/unit/ui-primitives.test.tsx"
        - "tests/unit/auth-pages.test.tsx"
      files_deleted: []
      coverage:
        global: "98.11% lines (2443/2490) / 93.29% branches (2116/2268) / 97.97% stmts / 98.58% funcs"
        diff_src_9_files: "100.00% lines (56/56) / 100.00% branches (51/51)"
      deviations:
        - "Se incluyó src/components/icons/OakIcons.tsx (no existían iconos eye/eye-off; añadidos action-eye y action-eye-off vía lucide-react, pasando de 32 a 34 iconos)."
        - "Se incluyó src/components/auth/RecoverAccessForm.tsx porque también renderizaba simultáneamente InlineAlert (role=alert) y FormErrorSummary tras errores de validación cliente o 422 con fieldErrors."
      residual_risks:
        - "gitleaks no está instalado en el PATH local de Windows; cubierto por el job de CI del PR."
        - "La validación en navegador real (Playwright, axe-core, zoom 200 % y lector de pantalla) permanece pendiente en P2-010/P2-012."
      recommended_next_state: "PEER_REVIEW"

## 8. Rollback

    rollback_plan: |
      Cerrar el PR sin fusionar y eliminar la rama feat/p2-mnt-01-ui-a11y-closure. Sin cambios en BD, migraciones, env ni contratos API.
