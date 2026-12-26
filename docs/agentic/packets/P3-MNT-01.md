# Paquete de trabajo P3-MNT-01

## 1. Cabecera exacta

    packet_version: "1.0"
    task_id: "P3-MNT-01"
    title: "Remediar los 3 hallazgos P1 de contraste de foco WCAG 2.2 AA SC 1.4.11 detectados en P3-010 (AUD-01, AUD-02, AUD-03)"
    type: "bug"
    priority: "P1"
    status: "DESARROLLO"
    requested_by: "orquestador-oak"
    owner_agent: "frontend"
    reviewer_agent: "ux-brand"
    guardian_agent: "release-guardian"
    created_at_utc: "2026-12-21T08:03:38Z"
    due_at_utc: "NO_APLICA"
    repository: "https://github.com/davidcanolopez/oak_platform"
    branch: "fix/p3-mnt-01-focus-contrast"
    base_branch: "master"
    base_sha: "3937e3af9d763f5b99a081b9a3e5c2cf4d476551"
    candidate_sha: "VER_GIT_REV_PARSE_HEAD (informado en PR y handoff; un commit no puede autoreferenciar su propio SHA)"

## 2. Objetivo y valor

    objective: |
      Cerrar los tres defectos P1 bloqueantes de contraste de anillo de foco `:focus-visible` (WCAG 2.2 AA SC 1.4.11 / SC 2.4.7) detectados en la auditoría P3-010 (`AUD-01`, `AUD-02`, `AUD-03`) mediante herencia correcta de superficie vía CSS Custom Property `--oak-active-focus-ring`, halo dual con tokens `--oak-*` en `.oak-skip-link:focus-visible` y retirada de `.oak-on-dark` en controles sólidos de marca pintados sobre contenedores claros.

    user_value: |
      Las personas usuarias de teclado y de baja visión distinguen con contraste real >= 8.97:1 (muy superior al umbral WCAG 3.0:1) el foco activo en el buscador de portada (`/`), en el enlace `Saltar al contenido` sobre cabeceras claras u oscuras, y en los controles activos de favorito, chip de filtro y paginación.

    user_story: |
      Como persona deportista que navega con teclado, quiero percibir un anillo de foco con alto contraste sobre cualquier superficie clara u oscura para saber siempre qué control está activo.

    success_signal: |
      Todos los controles de `AUD-01`, `AUD-02` y `AUD-03` exponen un anillo de foco `3px` con contraste >= 3.0:1 en Chromium (`8.97:1`–`11.83:1`), `tests/unit/ui-focus-contrast.test.tsx` cubre las reglas CSS y clases JSX, los archivos tocados cumplen >= 90% líneas y ramas y todos los checks prescritos terminan en `PASS`.

## 3. Contexto y fuentes de verdad

    context:
      product_reference:
        - "docs/evidence/W04/P3-010/visual-copy-audit.md (origin/feat/p3-010-visual-copy-audit @ dd35a519 — hallazgos P1 AUD-01, AUD-02, AUD-03)"
      architecture_reference:
        - "docs/agentic/QUALITY_GATES.md"
      brand_ux_reference:
        - "docs/brand/BRAND_UX_CONTRACT.md (§4.3, §4.5, §13.3)"
        - "docs/brand/CONTRAST_MATRIX.md (§5 pares #4 Lime/Sand y #5 Lime/Cream)"
        - "src/styles/tokens.css (tokens canónicos --oak-focus-on-light, --oak-focus-on-dark, --oak-surface-raised)"
      api_data_reference:
        - "NO_APLICA (remediación exclusivamente de estilos/clases UI)"
      related_decisions:
        - "D1 = APPROVED (WCAG 2.2 AA, cero hexadecimales fuera de tokens.css, pares prohibidos lime/cream y lime/sand)"

## 4. Alcance

    scope:
      in:
        - "AUD-01: Añadir `data-oak-surface=\"light\"` al contenedor claro de `src/components/catalog/HomeSearchForm.tsx` y reemplazar la herencia de foco en `src/app/globals.css` por `--oak-active-focus-ring` heredable con soporte para anidamiento arbitrario `dark -> light -> dark`, conservando `.oak-on-dark:focus-visible` únicamente para controles explícitamente pintados sobre fondo oscuro."
        - "AUD-02: Actualizar `.oak-skip-link:focus-visible` en `src/app/globals.css` para usar `--oak-focus-on-light` y un halo exterior `box-shadow` con `--oak-surface-raised` (cero hex raw), garantizando contraste >= 3.0:1 tanto sobre superficies claras (`#E3D4BB`/`#EADCC5`) como oscuras (`#08291F`/`#12372A`)."
        - "AUD-03: Retirar `.oak-on-dark` de `FavouriteToggleButton` (`pressed`), `FilterChip` (`selected`) y `PaginationNav` (`isCurrent`)."
        - "Añadir `tests/unit/ui-focus-contrast.test.tsx` con cobertura de reglas CSS, atributos de superficie, ausencia/presencia de `.oak-on-dark` y verificación de contraste WCAG con `contrastRatio`."
        - "Registrar `docs/agentic/packets/P3-MNT-01.md` y `docs/evidence/W04/P3-MNT-01/{summary.md,approvals.md,commands.txt}`."
      out:
        - "Cambios en `tests/e2e/**`, `scripts/**`, `src/modules/**`, `src/shared/**`, `CONTRACT_FREEZE_V1`, `sites/**` o componentes fuera de `allowed_paths` (p. ej. `StepperProgress.tsx`)."
        - "Remediación de hallazgos informativos P3 (`AUD-04..AUD-13`)."
      allowed_paths:
        - "src/app/globals.css"
        - "src/components/catalog/HomeSearchForm.tsx"
        - "src/components/ui/Button.tsx"
        - "src/components/ui/FilterChip.tsx"
        - "src/components/ui/ParticipantTable.tsx"
        - "tests/unit/ui-focus-contrast.test.tsx"
        - "docs/agentic/packets/P3-MNT-01.md"
        - "docs/evidence/W04/P3-MNT-01/{summary.md,approvals.md,commands.txt}"
      forbidden_paths:
        - "tests/e2e/**"
        - "scripts/**"
        - "src/modules/**"
        - "src/shared/**"
        - "docs/agentic/CONTRACT_FREEZE_V1.md"
        - "sites/**"

## 5. Criterios de aceptación

| ID | Criterio | Estado |
| --- | --- | --- |
| AC-01 (`AUD-01`) | `HomeSearchForm` expone `data-oak-surface="light"` dentro del hero oscuro y `globals.css` define `--oak-active-focus-ring` heredable (`:root, [data-oak-surface="light"]` -> `--oak-focus-on-light`; `[data-oak-surface="dark"]` -> `--oak-focus-on-dark`), logrando `#12372A` (`9.68:1`) sobre `#EADCC5` en `#home-search-q`, `#home-search-disciplina`, `"Buscar retos"`, `"Trail"`, `"Running"` y `"Ver todos los retos"`, manteniendo `#B7F34A` (`9.92:1`) en `HomeHeader` y `dark -> light -> dark`. | Verificado (unit + Chromium vivo) |
| AC-02 (`AUD-02`) | `.oak-skip-link:focus-visible` usa `outline: var(--oak-focus-ring-width) solid var(--oak-focus-on-light)`, `outline-offset: var(--oak-focus-ring-offset)` y halo exterior `box-shadow: 0 0 0 calc(var(--oak-focus-ring-offset) + var(--oak-focus-ring-width) + 2px) var(--oak-surface-raised)` sin colores hexadecimales raw (`9.68:1` vs halo, `8.97:1` vs `#E3D4BB`, halo `11.54:1` vs `#08291F` / `9.68:1` vs `#12372A`). | Verificado (unit + Chromium vivo) |
| AC-03 (`AUD-03`) | `FavouriteToggleButton(pressed)`, `FilterChip(selected)` y `PaginationNav(isCurrent)` ya no aplican `.oak-on-dark`, heredando `--oak-active-focus-ring` del contenedor (`#12372A`, `9.68:1` en padre `#EADCC5`), mientras los controles transparentes/inline sobre fondo oscuro (`Button`/`OakLink` `surface="dark"`) preservan `.oak-on-dark`. | Verificado (unit + harness CSS compilado en Chromium) |
| AC-04 | `tests/unit/ui-focus-contrast.test.tsx` pasa junto con toda la suite y los 4 archivos `src/*.tsx` tocados cumplen >= 90% líneas y ramas. | Verificado (`18/18` suites, `208/208` tests) |
| AC-05 | `format:check`, `lint`, `typecheck`, `test:unit`, `test:coverage`, `build`, `test:a11y` (`25/25`, `blockingCriticalSerious=0`), `test:e2e:critical` (`14/14`), `security:sast` y `security:secrets` en `PASS`. | Verificado (ver `commands.txt`) |

## 6. Riesgo y rollback

- **Nivel de riesgo:** `LOW` (ajuste puramente CSS/JSX de indicadores de foco sin cambios en lógica de negocio, BD, API ni autenticación).
- **Migraciones SQL / cambios API:** `NINGUNO`.
- **Rollback:** Cerrar el PR sin fusionar o revertir con `git revert <sha>`.

## 7. Informe de entrega

- **Estado:** `DESARROLLO` (`reviewer_agent: ux-brand`, `Release Guardian: PENDIENTE`). Prohibida la autoaprobación y sin merge.