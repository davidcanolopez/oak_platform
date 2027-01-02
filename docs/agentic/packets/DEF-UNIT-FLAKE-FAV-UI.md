# Paquete de trabajo DEF-UNIT-FLAKE-FAV-UI

## 1. Cabecera exacta

    packet_version: "1.0"
    task_id: "DEF-UNIT-FLAKE-FAV-UI"
    title: "Eliminar race/flake en efecto ?intent=fav de FavouritesCatalogGrid y estabilizar tests/unit/favourites-ui.test.tsx"
    type: "bug"
    priority: "P1"
    status: "DESARROLLO"
    requested_by: "orquestador-oak"
    owner_agent: "frontend"
    reviewer_agent: "qa-e2e"
    guardian_agent: "release-guardian"
    created_at_utc: "2027-01-02T19:42:41Z"
    due_at_utc: "NO_APLICA"
    repository: "https://github.com/davidcanolopez/oak_platform"
    branch: "fix/def-unit-flake-fav-ui"
    base_branch: "master"
    base_sha: "eb7ec84a7750ac3154a2d904ee945fe51afd2745"
    candidate_sha: "PENDIENTE (ver HEAD del PR)"
    dor_reference: "f9814089"

## 2. Objetivo y valor

    objective: |
      Desacoplar el efecto de auto-guardado ?intent=fav de FavouritesCatalogGrid respecto a cambios de identidad de router/sessionReturnPath mediante refs sincronizadas en useEffect y leer items directamente como dependencia del efecto, eliminando disparos espurios de PUT en re-renders provocados por setFeedback o finally/setInFlightIds y estabilizando tests/unit/favourites-ui.test.tsx con prueba de regresión determinista.

    user_value: |
      Impide peticiones PUT duplicadas o erróneas tras el inicio de sesión cuando el componente se re-renderiza con un useRouter() de referencia inestable y elimina un flake P1 en la suite unitaria G2 sin alterar UI, accesibilidad ni contratos de API.

    user_story: |
      Como atleta autenticado y como equipo de ingeniería de OAK, quiero que ?intent=fav&eventId=<uuid> se aplique de forma determinista contra los items vigentes sin depender de la estabilidad referencial de useRouter() ni de sessionReturnPath, para evitar llamadas PUT indebidas y fallos intermitentes en CI.

    success_signal: |
      10/10 ejecuciones consecutivas en PASS de tests/unit/favourites-ui.test.tsx (19/19 tests, 0 fallos, 0 skips), 59/59 archivos y 521/521 tests unitarios en PASS con cobertura de FavouritesCatalogGrid.tsx >= 90% Lines & Branches (98.92% L / 96.72% B; diff 8/8 L = 100.00%), build EXIT=0, test:e2e:critical 28/28 PASS (retries=0, flaky=0, skipped=0, 0 HTTP 429) y eslint --max-warnings=0 limpio.

## 3. Contexto y fuentes de verdad

    context:
      product_reference:
        - "docs/agentic/QUALITY_GATES.md (G1, G2, G4)"
        - "docs/agentic/MASTER_EXECUTION_PLAN.md (descubrimiento / favoritos)"
      architecture_reference:
        - "src/components/catalog/FavouritesCatalogGrid.tsx (líneas 113-227; FavouritesIntentHandler líneas 38-99 intactas)"
        - "src/components/ui/Button.tsx (FavouriteToggleButton expone aria-busy mientras loading=true)"
      brand_ux_reference:
        - "docs/brand/BRAND_UX_CONTRACT.md (0 cambios visuales, DOM, CSS, ARIA ni foco)"
      api_data_reference:
        - "src/components/catalog/favourites-client.ts (sin cambios)"
      related_decisions:
        - "Dictamen DoR del Release Guardian f9814089 (READY condicionado, C1..C6)"

## 4. Alcance

    scope:
      in:
        - "Sincronizar router y sessionReturnPath mediante routerRef y sessionReturnPathRef actualizadas en useEffect en FavouritesCatalogGrid.tsx (sin mutar .current en render)."
        - "Reducir dependencias de executeToggle a [setOverride] leyendo routerRef.current y sessionReturnPathRef.current en el manejador 401."
        - "Eliminar itemsRef (L129-132 previas) y leer items directamente dentro del efecto ?intent=fav con dependencias [canManageFavourites, executeToggle, items]."
        - "Estabilizar routerMock en tests/unit/favourites-ui.test.tsx (L55), esperar explícitamente a que finally/setInFlightIds asiente (not.toHaveAttribute('aria-busy')) y añadir test de regresión con useRouter() inestable sin retries ni sleep."
        - "Materializar paquete y evidencia en docs/agentic/packets/DEF-UNIT-FLAKE-FAV-UI.md y docs/evidence/W05/DEF-UNIT-FLAKE-FAV-UI/{summary.md,commands.txt,approvals.md}."
      out:
        - "Cualquier cambio en FavouritesIntentHandler (FavouritesCatalogGrid.tsx:38-99)."
        - "Cambios de JSX, CSS, aria-*, redirección anónima, aviso ADMIN, rollback optimista, idempotencia inFlightRef, limpieza URL sin ?intent=fav o FAVOURITE_SAVED_MESSAGE_ES."
        - "Cambios en .github/**, configuraciones de eslint/vitest/playwright, otros componentes de catálogo, scripts/**, supabase/**, package.json, pnpm-lock.yaml, TASK_BOARD.md o GATE_STATUS.md."
        - "Hacer merge del PR o desplegar a producción."
      allowed_paths:
        - "src/components/catalog/FavouritesCatalogGrid.tsx"
        - "tests/unit/favourites-ui.test.tsx"
        - "docs/agentic/packets/DEF-UNIT-FLAKE-FAV-UI.md"
        - "docs/evidence/W05/DEF-UNIT-FLAKE-FAV-UI/**"
      forbidden_paths:
        - ".github/**"
        - "eslint.config.mjs"
        - "vitest.config.ts"
        - "playwright.config.ts"
        - "src/components/catalog/favourites-client.ts"
        - "src/components/catalog/RetoDetailCtaPanel.tsx"
        - "src/components/catalog/ExplorarResultsGrid.tsx"
        - "src/components/catalog/HomeEditorialGrid.tsx"
        - "src/components/catalog/FavouritesCatalogGrid.tsx:38-99 (FavouritesIntentHandler)"
        - "supabase/**"
        - "scripts/**"
        - "package.json"
        - "pnpm-lock.yaml"
        - "TASK_BOARD.md"
        - "GATE_STATUS.md"
      allowed_external_actions:
        - "push de rama fix/def-unit-flake-fav-ui y apertura de PR contra master sin merge"
      forbidden_external_actions:
        - "desplegar a producción sin G7"
        - "usar o copiar datos personales reales"
        - "enviar mensajes, cobrar o crear cuentas reales sin autorización explícita"
        - "hacer merge del PR"

## 5. Criterios de aceptación

| ID | Dado | Cuando | Entonces | Prioridad |
|---|---|---|---|---|
| AC-01 | `FavouritesCatalogGrid` montado con `canManageFavourites=true` y `?intent=fav&eventId=<EVENT_ID_1>` | Se completa `PUT /EVENT_ID_1` (`setFeedback` + `finally/setInFlightIds`) aunque `useRouter()` o `sessionReturnPath` cambien de identidad en cada render | `executeToggle` mantiene identidad estable (`[setOverride]`), `routerRef` y `sessionReturnPathRef` se actualizan en `useEffect`, `itemsRef` no existe y el efecto `?intent=fav` lee `items.find(...)` con deps `[canManageFavourites, executeToggle, items]` sin re-dispararse por `setFeedback`/`setInFlightIds`/`router`/`sessionReturnPath` | P1 |
| AC-02 | Suite `tests/unit/favourites-ui.test.tsx` con `routerMock` estabilizado y test de regresión que fuerza `useRouter()` inestable (`vi.spyOn`) | Se resuelve `EVENT_ID_1` esperando `not.toHaveAttribute("aria-busy")`, se cierra el aviso, se cambia la URL a `?disciplina=trail&intent=fav&eventId=<EVENT_ID_2>`, se re-renderiza con los mismos `items` y luego con `EVENT_ID_2` (`isFavourite: true`) | En el re-render con mismos `items` no se consume `?intent=fav` ni se llama a `fetch`; en el re-render con `EVENT_ID_2` (`isFavourite: true`), `window.location.search === "?disciplina=trail"`, se muestra `FAVOURITE_SAVED_MESSAGE_ES` y se registran `0` llamadas `PUT .../EVENT_ID_2` (`10/10` ejecuciones consecutivas PASS, sin `retries` ni `sleep`) | P1 |
| AC-03 | Verificación integral de calidad, seguridad y E2E sobre el diff | Se ejecutan `format:check`, `lint`, `typecheck`, `security:secrets`, unit coverage completo, `build` y `test:e2e:critical` | Todos devuelven `EXIT=0`, `eslint --max-warnings=0` limpio (`react-hooks/refs`, `react-hooks/exhaustive-deps`, `react-hooks/set-state-in-effect`), cobertura de `FavouritesCatalogGrid.tsx` >= 90% L & B, `59/59` archivos / `521/521` tests `0` skips y `28/28` E2E críticos `0` flaky / `0` skipped / `0` HTTP `429` | P1 |

    business_rules:
      - id: "BR-01"
        rule: "Prohibido mutar ref.current durante la fase de render; toda sincronización de routerRef y sessionReturnPathRef ocurre dentro de useEffect."
        source: "DoR f9814089 / react-hooks/refs"
      - id: "BR-02"
        rule: "Prohibido mantener itemsRef; el efecto ?intent=fav debe depender directamente de items y leer items.find(...)."
        source: "DoR f9814089 (C2)"
      - id: "BR-03"
        rule: "Cero cambios en FavouritesIntentHandler (L38-99), JSX, CSS, aria-*, redirección anónima, aviso ADMIN, rollback optimista, idempotencia inFlightRef, limpieza URL ni mensajes es-ES."
        source: "DoR f9814089 (C2/C6)"

    non_functional_requirements:
      security:
        - "Sin cambios en autenticación, autorización, CSRF, URLs ni llamadas de red; `security:secrets` en PASS (0 hallazgos)."
      privacy:
        - "0 PII real; únicamente IDs y datos sintéticos en tests."
      accessibility:
        - "WCAG 2.2 AA preservado por ausencia total de cambios en JSX, DOM, CSS, atributos ARIA o gestión de foco."
      performance:
        - "Reduce ejecuciones innecesarias del efecto ?intent=fav y recreaciones de useCallback sin introducir allocations adicionales."
      reliability:
        - "Elimina el race/flake P1 en `?intent=fav` ante referencias inestables de `useRouter()` (`10/10` ejecuciones consecutivas PASS, `521/521` unit PASS, `28/28` E2E críticos PASS)."
      compatibility:
        - "Next.js 16.4.6, React 19.3.1, ESLint eslint-config-next (--max-warnings=0), Chromium desktop y mobile."

## 6. Dependencias y bloqueos

    dependencies:
      task_ids:
        - "P3-008 (implementación original de favoritos UI)"
        - "DEF-E2E-CRIT-429 (#80, aislamiento de stack en test:e2e:critical)"
      required_gates:
        - "DoR PASS f9814089 (READY condicionado)"
      services:
        - "Stack efímero local iniciado automáticamente por scripts/ci/run-e2e-critical.ts"
      data_contracts:
        - "NINGUNO (sin cambios de contrato)"
      credentials:
        - "NINGUNA"

    blockers:
      - id: "BL-01"
        description: "NINGUNO"
        owner: "frontend"
        resolution_needed: "NO_APLICA"
        due_at_utc: "NO_APLICA"

## 7. Riesgo e impacto

    risk:
      level: "MEDIUM"
      categories:
        - "functionality"
        - "operations"
      contains_pii: "no"
      affects_authentication: "no"
      affects_authorization: "no"
      affects_payments: "no"
      affects_capacity_or_registration: "no"
      changes_api_contract: "no"
      changes_database: "no"
      requires_migration: "no"
      requires_feature_flag: "no"
      requires_rollback: "yes"
      worst_case: "Una ref desincronizada podría redirigir con un returnPath previo o un efecto mal dependenciado omitir el auto-guardado ?intent=fav tras navegación."
      mitigations:
        - "routerRef y sessionReturnPathRef se inicializan con el valor actual y se sincronizan en useEffect en cada cambio."
        - "items se declara explícitamente en las dependencias de ?intent=fav sin itemsRef."
        - "Test de regresión con useRouter() inestable + 10/10 ejecuciones consecutivas + E2E crítico de favoritos end-to-end en Chromium desktop y mobile."

## 8. Contrato de implementación

    implementation:
      proposed_approach: |
        En `src/components/catalog/FavouritesCatalogGrid.tsx`, sustituir `itemsRef` y su `useEffect` por `routerRef` y `sessionReturnPathRef` actualizadas mediante `useEffect`, usar `routerRef.current.push(buildSessionExpiredLoginHref(sessionReturnPathRef.current))` dentro de `executeToggle` con deps `[setOverride]`, y leer `items.find(...)` directamente en el `useEffect` de `?intent=fav` con deps `[canManageFavourites, executeToggle, items]`. En `tests/unit/favourites-ui.test.tsx`, estabilizar `routerMock`, esperar `not.toHaveAttribute("aria-busy")` tras resolver `EVENT_ID_1` y añadir un test de regresión que espie `nextNavigation.useRouter` devolviendo un objeto nuevo en cada render (restaurado en `finally`).
      expected_files:
        create:
          - "docs/agentic/packets/DEF-UNIT-FLAKE-FAV-UI.md"
          - "docs/evidence/W05/DEF-UNIT-FLAKE-FAV-UI/summary.md"
          - "docs/evidence/W05/DEF-UNIT-FLAKE-FAV-UI/commands.txt"
          - "docs/evidence/W05/DEF-UNIT-FLAKE-FAV-UI/approvals.md"
        modify:
          - "src/components/catalog/FavouritesCatalogGrid.tsx"
          - "tests/unit/favourites-ui.test.tsx"
        delete:
          - "NINGUNO"
      public_interfaces:
        - "Sin cambios en props ni exports de FavouritesCatalogGrid o FavouritesIntentHandler."
      data_changes:
        - "NINGUNO"
      migration_plan: |
        NO_APLICA (sin cambios de esquema ni migraciones).
      feature_flag:
        name: "NO_APLICA"
        default: "NO_APLICA"
        removal_condition: "NO_APLICA"
      observability:
        logs:
          - "NO_APLICA (sin cambios de logging ni telemetría)"
        metrics:
          - "NO_APLICA"
        traces:
          - "NO_APLICA"
        alerts:
          - "NO_APLICA"
      rollback_plan: |
        Revertir el commit del PR (`git revert <merge-sha>`) y reconstruir; al no existir migraciones, cambios de contrato ni estado persistido, el rollback es inmediato (< 5 min) y no afecta datos.

## 9. Plan de pruebas y trazabilidad

    test_plan:
      unit:
        - "10/10 ejecuciones consecutivas de `tests/unit/favourites-ui.test.tsx` (19/19 tests, incluye test de regresión con `useRouter()` inestable)."
        - "Suite unitaria completa `--project unit --no-file-parallelism --coverage` (59/59 archivos, 521/521 tests, cobertura diff y archivo `FavouritesCatalogGrid.tsx` >= 90% L & B)."
      integration:
        - "NO_APLICA (defecto puro de ciclo de vida React cliente en FavouritesCatalogGrid sin cambios SQL/DB/API)."
      contract:
        - "NO_APLICA (sin cambios en contratos API ni esquemas Zod)."
      data_migration:
        - "NO_APLICA (sin cambios en `supabase/migrations/**`)."
      e2e:
        - "`corepack pnpm run test:e2e:critical` en Chromium desktop y Chromium mobile (`retries=0`, `28/28` PASS, incluye journey `@p0 favourites intent=fav end-to-end`)."
      negative_and_edges:
        - "Re-render con `useRouter()` inestable y misma referencia `items` con URL mutada a `EVENT_ID_2`: 0 llamadas `fetch` y URL intacta; re-render con `EVENT_ID_2` (`isFavourite: true`): limpia URL a `?disciplina=trail`, muestra `FAVOURITE_SAVED_MESSAGE_ES` y registra 0 `PUT .../EVENT_ID_2`."
        - "Caso 401 sigue cubierto en `favourites-ui.test.tsx` ejercitando `routerRef.current.push(buildSessionExpiredLoginHref(sessionReturnPathRef.current))`."
      accessibility:
        - "`test:a11y = NO_APLICA`: 0 cambios en JSX, DOM, CSS, atributos ARIA o gestión de foco (verificable en `git diff src/components/catalog/FavouritesCatalogGrid.tsx`)."
      security:
        - "`corepack pnpm run security:secrets` (0 hallazgos) y `corepack pnpm run lint` (`--max-warnings=0`)."
      performance:
        - "NO_APLICA (sin nuevas rutas ni dependencias; `build` Next.js 16.4.6 en PASS)."
      resilience:
        - "Idempotencia `inFlightRef` y rollback optimista intactos."

    canonical_commands:
      install: "corepack pnpm install --frozen-lockfile --prefer-offline"
      format: "corepack pnpm run format:check"
      lint: "corepack pnpm run lint"
      types: "corepack pnpm run typecheck"
      unit: "corepack pnpm exec vitest run --project unit tests/unit/favourites-ui.test.tsx"
      coverage: "corepack pnpm exec vitest run --project unit --no-file-parallelism --coverage --coverage.reportsDirectory=reports/coverage --coverage.reporter=json-summary --coverage.reporter=lcov --coverage.reporter=text"
      integration: "NO_APLICA (sin cambios DB/SQL/API)"
      contract: "NO_APLICA (sin cambios de contrato API/Zod)"
      migrate_fresh: "NO_APLICA (sin cambios DB/SQL)"
      migrate_previous: "NO_APLICA (sin cambios DB/SQL)"
      seed: "NO_APLICA (sin cambios DB/SQL)"
      build: "corepack pnpm run build"
      e2e: "corepack pnpm run test:e2e:critical"
      a11y: "NO_APLICA (0 cambios en JSX, DOM, CSS, ARIA ni foco)"
      security: "corepack pnpm run security:secrets"
      performance: "NO_APLICA (sin cambios de rutas, bundle ni consultas backend)"
      smoke: "NO_APLICA (sin despliegue; verificado por test:e2e:critical en stack efímero local)"

| Criterio | Test(s) | Comando | Evidencia esperada |
|---|---|---|---|
| AC-01 | `src/components/catalog/FavouritesCatalogGrid.tsx` + `tests/unit/favourites-ui.test.tsx` (incl. 401 y `intent=fav`) | `corepack pnpm run lint` + `corepack pnpm run typecheck` + `corepack pnpm exec vitest run --project unit --no-file-parallelism --coverage ...` | `lint`/`typecheck` EXIT 0 (`--max-warnings=0`); `FavouritesCatalogGrid.tsx` `98.92%` L / `96.72%` B; diff `8/8` L (`100.00%`) |
| AC-02 | `tests/unit/favourites-ui.test.tsx` (`auto-applies ?intent=fav...` + regresión `useRouter()` inestable) | 10x `corepack pnpm exec vitest run --project unit tests/unit/favourites-ui.test.tsx` | `10/10` PASS (`19/19` tests por ejecución, `0` fallos, `0` skips, `0` llamadas `PUT .../EVENT_ID_2`) |
| AC-03 | Suite estática, secretos, unit completa, build y E2E crítico | `format:check`, `lint`, `typecheck`, `security:secrets`, `vitest --coverage`, `build`, `test:e2e:critical` | Todos `EXIT=0`; `59/59` archivos / `521/521` tests `0` skips; `build` OK; E2E `28/28` PASS (`retries=0`, `flaky=0`, `skipped=0`, `0` HTTP `429`) |

## 10. Gates requeridos

    gate_plan:
      entry_gate: "G0"
      required:
        - "G1 (format:check, lint --max-warnings=0, typecheck, security:secrets, build)"
        - "G2 (10/10 favourites-ui + suite unitaria completa 59/59 y cobertura >= 90% L/B)"
        - "G4 (test:e2e:critical Chromium desktop y mobile, retries=0, 28/28)"
      not_applicable:
        - gate: "G3 migraciones/integración DB/contratos"
          reason: "Sin cambios de esquema SQL, RPCs, endpoints ni contratos Zod."
        - gate: "G5 test:a11y automatizada"
          reason: "0 cambios en JSX, DOM, CSS, atributos ARIA o foco."
        - gate: "G6/G7 despliegue y smoke"
          reason: "No hay despliegue ni merge autorizado en esta tarea."
      invalidation_triggers:
        - "Cualquier cambio posterior en `src/components/catalog/FavouritesCatalogGrid.tsx`, `tests/unit/favourites-ui.test.tsx` o `src/components/ui/Button.tsx` (contrato `aria-busy`)."
      user_exception:
        exception_id: "NINGUNA"
        scope: "NO_APLICA"
        expires_at_utc: "NO_APLICA"

## 11. Evidencia que debe entregar el agente

    required_evidence:
      - "SHA completo del commit candidato (en PR y handoff)"
      - "diff y lista de archivos cambiados (estrictamente dentro de allowed_paths)"
      - "docs/evidence/W05/DEF-UNIT-FLAKE-FAV-UI/commands.txt con comandos exactos y exit codes"
      - "docs/evidence/W05/DEF-UNIT-FLAKE-FAV-UI/summary.md con resultados 10/10, cobertura global/archivo/diff, build y E2E crítico"
      - "docs/evidence/W05/DEF-UNIT-FLAKE-FAV-UI/approvals.md en PENDIENTE para revisión independiente"
      - "plan de rollback documentado"

## 12. Informe de entrega del agente

    delivery_report:
      outcome: "Eliminado el disparo espurio del efecto ?intent=fav en FavouritesCatalogGrid ante referencias inestables de router/sessionReturnPath; añadida prueba de regresión determinista y verificados 10/10, 59/59 (521/521), build y 28/28 E2E críticos."
      candidate_sha: "PENDIENTE (ver HEAD del PR)"
      commits:
        - "HEAD de rama fix/def-unit-flake-fav-ui (ver PR contra master)"
      files_created:
        - "docs/agentic/packets/DEF-UNIT-FLAKE-FAV-UI.md"
        - "docs/evidence/W05/DEF-UNIT-FLAKE-FAV-UI/summary.md"
        - "docs/evidence/W05/DEF-UNIT-FLAKE-FAV-UI/commands.txt"
        - "docs/evidence/W05/DEF-UNIT-FLAKE-FAV-UI/approvals.md"
      files_modified:
        - "src/components/catalog/FavouritesCatalogGrid.tsx"
        - "tests/unit/favourites-ui.test.tsx"
      files_deleted:
        - "NINGUNO"
      acceptance_criteria_met:
        - "AC-01: PASS (diff limpio en FavouritesCatalogGrid.tsx; lint/typecheck EXIT 0; cobertura 98.92% L / 96.72% B)"
        - "AC-02: PASS (10/10 consecutive runs de favourites-ui.test.tsx, 19/19 tests, regresión useRouter inestable incluida)"
        - "AC-03: PASS (format:check, lint, typecheck, security:secrets, vitest coverage, build, test:e2e:critical todos EXIT 0)"
      commands_executed:
        - command: "corepack pnpm install --frozen-lockfile --prefer-offline"
          exit_code: "0"
          result: "PASS"
          artifact: "node_modules/"
        - command: "corepack pnpm run format:check"
          exit_code: "0"
          result: "PASS"
          artifact: "reports/static/prettier.log"
        - command: "corepack pnpm run lint"
          exit_code: "0"
          result: "PASS"
          artifact: "reports/static/eslint.json"
        - command: "corepack pnpm run typecheck"
          exit_code: "0"
          result: "PASS"
          artifact: "reports/static/tsc.log"
        - command: "corepack pnpm run security:secrets"
          exit_code: "0"
          result: "PASS"
          artifact: "reports/security/secret-scan.json"
        - command: "10x corepack pnpm exec vitest run --project unit tests/unit/favourites-ui.test.tsx"
          exit_code: "0"
          result: "PASS"
          artifact: "docs/evidence/W05/DEF-UNIT-FLAKE-FAV-UI/commands.txt"
        - command: "corepack pnpm exec vitest run --project unit --no-file-parallelism --coverage --coverage.reportsDirectory=reports/coverage --coverage.reporter=json-summary --coverage.reporter=lcov --coverage.reporter=text"
          exit_code: "0"
          result: "PASS"
          artifact: "reports/coverage/"
        - command: "corepack pnpm run build"
          exit_code: "0"
          result: "PASS"
          artifact: "reports/build/next-build.log"
        - command: "corepack pnpm run test:e2e:critical"
          exit_code: "0"
          result: "PASS"
          artifact: "reports/e2e/critical-results.json"
      coverage:
        lines: "98.51% global (12566/12756); 98.92% FavouritesCatalogGrid.tsx (92/93)"
        branches: "95.00% global (9880/10400); 96.72% FavouritesCatalogGrid.tsx (59/61)"
        diff: "100.00% lines (8/8), 0 nuevas ramas (0/0; archivo 96.72% B)"
      defects_found:
        - "NINGUNO abierto en alcance"
      deviations:
        - "NINGUNA respecto al dictamen DoR f9814089"
      residual_risks:
        - "FavouritesCatalogGrid.tsx mantiene 1 línea (150) y 2 ramas (L149(10,0), L165(13,1)) preexistentes no cubiertas fuera del diff."
        - "test:a11y marcado NO_APLICA por 0 cambios JSX/DOM/CSS/ARIA/foco; las rutas de descubrimiento siguen ejercitadas en test:e2e:critical."
      rollback_verified: "no (documentado: git revert <merge-sha>; sin migraciones ni estado persistido)"
      documentation_updated:
        - "docs/agentic/packets/DEF-UNIT-FLAKE-FAV-UI.md"
        - "docs/evidence/W05/DEF-UNIT-FLAKE-FAV-UI/summary.md"
        - "docs/evidence/W05/DEF-UNIT-FLAKE-FAV-UI/commands.txt"
        - "docs/evidence/W05/DEF-UNIT-FLAKE-FAV-UI/approvals.md"
      recommended_next_state: "PEER_REVIEW"

## 13. Checklist del agente antes de entregar

- [x] El objetivo y todos los AC aplicables están implementados.
- [x] No se ha trabajado fuera de allowed_paths ni realizado acciones no autorizadas.
- [x] El diff no incluye cambios accidentales, generados o secretos.
- [x] No hay datos personales reales en código, fixtures, logs o capturas.
- [x] Formato, lint, tipos y build pasan sin warnings nuevos.
- [x] Se añadieron pruebas para caminos felices, errores y regresión de flake.
- [x] Los scans de secretos no reportan hallazgos.
- [x] Los journeys E2E críticos pasan en Chromium desktop y mobile (retries=0, flaky=0, skipped=0, 0 HTTP 429).
- [x] El rollback está documentado (sin migraciones).
- [x] El delivery_report contiene comandos, códigos de salida y artefactos.
- [x] Se declaran todos los riesgos y limitaciones conocidos.

## 14. Checklist de Peer Reviewer

Pendiente de revisión independiente por `qa-e2e`.

## 15. Checklist de Release Guardian

Pendiente de verificación independiente por `release-guardian`.

## 16. Veredicto del Guardian

    guardian_verdict:
      task_id: "DEF-UNIT-FLAKE-FAV-UI"
      candidate_sha: "PENDIENTE"
      evaluated_gates: []
      status: "BLOCKED"
      reason: |
        Pendiente de revisión independiente de Peer Review y ejecución del Release Guardian sobre el SHA candidato del PR.
      evidence_manifest: "docs/evidence/W05/DEF-UNIT-FLAKE-FAV-UI/summary.md"
      defects:
        - "NINGUNO"
      invalidated_evidence:
        - "NINGUNA"
      user_exception_id: "NINGUNA"
      next_allowed_state: "PEER_REVIEW"
      guardian_agent: "PENDIENTE"
      verified_at_utc: "PENDIENTE"
