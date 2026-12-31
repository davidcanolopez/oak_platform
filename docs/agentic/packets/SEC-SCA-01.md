# Paquete de trabajo SEC-SCA-01

## 1. Cabecera exacta

    packet_version: "1.0"
    task_id: "SEC-SCA-01"
    title: "Remediar 5 vulnerabilidades SCA High en devDependencies transitivas (ws y js-yaml) mediante pnpm.overrides exactos"
    type: "security"
    priority: "P0"
    status: "PEER_REVIEW"
    requested_by: "orquestador-oak"
    owner_agent: "devops-release"
    reviewer_agent: "arquitecto-seguridad"
    guardian_agent: "release-guardian"
    created_at_utc: "2026-12-31T08:15:26Z"
    due_at_utc: "NO_APLICA"
    repository: "https://github.com/davidcanolopez/oak_platform"
    branch: "chore/sca-remediation"
    base_branch: "master"
    base_sha: "cbb14c1ddc39836ec6718075b648c1677f6d8282"
    candidate_sha: "VER_GIT_REV_PARSE_HEAD (informado en handoff y PR; un commit no puede autoreferenciar su propio SHA)"

## 2. Objetivo y valor

    objective: |
      Restaurar `corepack pnpm run security:sca` a `PASS (exit=0, high=0, critical=0)` en `master @ cbb14c1ddc39836ec6718075b648c1677f6d8282` remediando las `5` vulnerabilidades `HIGH` en `ws@8.23.0` (`GHSA-rx28-c24h-x234`, `GHSA-w7p6-25gg-jppr`, `GHSA-8862-65x6-997w`, `GHSA-25qv-j4h4-x525`) y `js-yaml@4.3.2` (`GHSA-2xrw-5p2q-h55j`) mediante `pnpm.overrides` exactos en `package.json` y regeneración determinista de `pnpm-lock.yaml`, sin tocar dependencias directas ni scripts de seguridad.

    user_value: |
      Mantiene el pipeline de calidad y seguridad de OAK en `PASS` honesto (`high=0, critical=0`) tanto en local como en CI sin suprimir alertas, sin introducir rangos flotantes y preservando `js-yaml@5.5.0` en los consumidores v5 (`@lhci/utils`, `rc-config-loader`).

    user_story: |
      Como Release Guardian e ingeniero de plataforma de OAK, quiero fijar versiones exactas parcheadas para `ws` (`8.23.4`) y `js-yaml` (`4.3.3`) bajo sus padres transitivos afectados, para eliminar las 5 vulnerabilidades High sin romper ESLint, Secretlint, Storybook ni Lighthouse CI.

    success_signal: |
      `corepack pnpm install --frozen-lockfile` exit `0`, `corepack pnpm run security:sca` en `PASS (high=0, critical=0)`, `corepack pnpm audit --prod --audit-level=high` en `exit 0`, `pnpm why ws` mostrando únicamente `ws@8.23.4`, `pnpm why js-yaml` mostrando `js-yaml@4.3.3` en `@eslint/eslintrc` y `@secretlint/formatter` con `js-yaml@5.5.0` intacto, toda la matriz de `QUALITY_GATES.md §8` en verde y PR abierta hacia `master` sin autoaprobación ni merge.

## 3. Contexto y fuentes de verdad

    context:
      product_reference:
        - "docs/agentic/QUALITY_GATES.md (§2.2, §3, §5, §6 G1/G5 0 Critical/High, §8 invalidación automática por cambio de lockfile)"
        - "AGENTS.md (reapertura de gates afectados; nunca aprobar cambios propios ni relajar controles)"
      architecture_reference:
        - "docs/adr/ADR-001-stack-and-modular-monolith.md (§1 entorno Windows sin pnpm global, §2.1 política anti-rangos flotantes, §2.5 pglite-dev DEV_PRECHECK_ONLY)"
        - "Precedente aprobado en P1-MNT-01 (`eslint>cross-spawn: 7.1.2`) y P3-MNT-03"
      brand_ux_reference:
        - "NO_APLICA (tarea de seguridad de dependencias transitivas sin cambios de UI, tokens ni copy)"
      api_data_reference:
        - "package.json y pnpm-lock.yaml en master @ cbb14c1ddc39836ec6718075b648c1677f6d8282"
        - "scripts/security/run-sca.ts (--audit-level=high fail-closed, sin cambios)"
        - "Advisories baseline: GHSA-rx28-c24h-x234 (1255200), GHSA-2xrw-5p2q-h55j (1255210), GHSA-w7p6-25gg-jppr (1255213), GHSA-8862-65x6-997w (1255226), GHSA-25qv-j4h4-x525 (1255230)"
      related_decisions:
        - "Dictamen DoR vinculante 69465e59 sobre SEC-SCA-01"
        - "D0 = APPROVED, D1 = APPROVED"

## 4. Alcance

    scope:
      in:
        - "Actualizar exclusivamente `pnpm.overrides` en `package.json` añadiendo `puppeteer-core>ws: 8.23.4`, `storybook>ws: 8.23.4`, `@eslint/eslintrc>js-yaml: 4.3.3` y `@secretlint/formatter>js-yaml: 4.3.3` (preservando `eslint>cross-spawn: 7.1.2`)."
        - "Regenerar `pnpm-lock.yaml` con `corepack pnpm install --no-frozen-lockfile` y validar `corepack pnpm install --frozen-lockfile`."
        - "Verificar árboles `pnpm why ws`, `pnpm why js-yaml`, resolución runtime de los 6 pares padre->dependencia, smoke CLI (`storybook build --help` y `lhci --version`; documentando limitación local de `storybook --version` sin `pnpm` global en `PATH`)."
        - "Revalidar la matriz exigida por `QUALITY_GATES.md §8` y registrar evidencia en `docs/agentic/packets/SEC-SCA-01.md` y `docs/evidence/W05/SEC-SCA-01/{summary.md,approvals.md,commands.txt}`."
      out:
        - "Modificar `dependencies` (13), `devDependencies` (36), `scripts`, `engines`, `packageManager` o `type` en `package.json`."
        - "Introducir rangos flotantes (`^`, `~`, `>=`, `<`, `*`, `latest`), allowlists de CVEs o flag `--prod` en `scripts/security/run-sca.ts`."
        - "Ejecutar scripts fail-closed diferidos (`test:e2e:full`, `test:e2e:flake`, `security:dast`, `security:sbom`, `test:perf`, `test:load`, `deploy:*`, `ops:backup-restore-drill`, `ops:rollback-drill`)."
        - "Tocar `src/**`, `supabase/**`, `tests/**`, `scripts/**`, `.github/**`, `.npmrc`, `docs/security/**` o `docs/agentic/{TASK_BOARD,GATE_STATUS,DECISION_LOG}.md`."
      allowed_paths:
        - "package.json"
        - "pnpm-lock.yaml"
        - "docs/agentic/packets/SEC-SCA-01.md"
        - "docs/evidence/W05/SEC-SCA-01/summary.md"
        - "docs/evidence/W05/SEC-SCA-01/approvals.md"
        - "docs/evidence/W05/SEC-SCA-01/commands.txt"
      forbidden_paths:
        - "src/**"
        - "supabase/**"
        - "tests/**"
        - "scripts/**"
        - ".github/**"
        - ".npmrc"
        - "docs/security/**"
        - "docs/agentic/TASK_BOARD.md"
        - "docs/agentic/GATE_STATUS.md"
        - "docs/agentic/DECISION_LOG.md"
      allowed_external_actions:
        - "Resolver `ws@8.23.4` y `js-yaml@4.3.3` desde npm mediante `corepack pnpm` y consultar `pnpm audit`."
        - "Subir la rama `chore/sca-remediation` a `origin` y abrir PR hacia `master` con `gh pr create` (sin merge)."
      forbidden_external_actions:
        - "desplegar a producción sin G7"
        - "usar o copiar datos personales reales"
        - "enviar mensajes, cobrar o crear cuentas reales sin autorización explícita"
        - "autoaprobar o fusionar la PR antes de revisión independiente (`arquitecto-seguridad`) y veredicto `ACEPTADA` (`release-guardian`)"

## 5. Criterios de aceptación

| ID | Dado | Cuando | Entonces | Prioridad |
| --- | --- | --- | --- | --- |
| AC-01 | `master @ cbb14c1d` con `5` advisories `HIGH` (`ws@8.23.0` x4, `js-yaml@4.3.2` x1) | Se aplican los 4 overrides exactos en `pnpm.overrides` y se regenera `pnpm-lock.yaml` | `corepack pnpm install --frozen-lockfile` sale `0`, `security:sca` devuelve `PASS (high=0, critical=0)` y `pnpm audit --prod --audit-level=high` sale `0` | P0 |
| AC-02 | `package.json` y `pnpm-lock.yaml` actualizados | Se inspeccionan pins, overrides, `pnpm why` y resolución runtime | `13/13` `dependencies` y `36/36` `devDependencies` idénticas a `cbb14c1d`, `scripts`/`engines`/`packageManager`/`type` intactos, `0` rangos flotantes, `ws@8.23.0`=`0`, solo `ws@8.23.4`, `js-yaml@4.3.2`=`0`, `js-yaml@4.3.3` en ambos padres y `js-yaml@5.5.0` preservado | P0 |
| AC-03 | Cambio en `pnpm-lock.yaml` (`QUALITY_GATES.md §8`) | Se re-ejecuta la matriz aplicable de estáticos, seguridad, cobertura, contratos, DB `pglite-dev`, integración, build, E2E crítico y a11y | Todos los checks ejecutan `EXIT=0` sin `skip`/`only`/flakes ni hallazgos `critical`/`serious`, con `format:check` y `security:secrets` re-ejecutados tras escribir los `.md` | P0 |
| AC-04 | Rama `chore/sca-remediation` con diff acotado a los 6 `allowed_paths` | Se abre PR hacia `master` (sin merge) | `git status` limpio, `0` archivos prohibidos y `approvals.md` dejando `arquitecto-seguridad` y `release-guardian` en `PENDIENTE` | P0 |

    business_rules:
      - id: "BR-01"
        rule: "Ninguna entrada en `dependencies`, `devDependencies` ni `pnpm.overrides` puede usar rangos flotantes; todas deben fijar `X.Y.Z` exacto."
        source: "docs/adr/ADR-001-stack-and-modular-monolith.md §2.1"
      - id: "BR-02"
        rule: "Todo cambio en `pnpm-lock.yaml` obliga a revalidar los gates aplicables de `QUALITY_GATES.md §8` sobre el mismo candidato."
        source: "docs/agentic/QUALITY_GATES.md §8"

    non_functional_requirements:
      security:
        - "0 vulnerabilidades Critical o High en `security:sca` (`--audit-level=high` sobre todo el árbol, sin `--prod` ni allowlists) y `0` hallazgos en `security:secrets`."
      privacy:
        - "NO_APLICA (cambio exclusivo de dependencias transitivas dev; 0 PII ni cambios de esquema)."
      accessibility:
        - "WCAG 2.2 AA"
        - "Revalidado mediante `corepack pnpm run test:a11y` (`8/8`, `blockingCriticalSerious=0`)."
      performance:
        - "NO_APLICA (ejecución completa de `test:perf`/`test:load` diferida a sus fases fail-closed `P7-003`/`P7-004`)."
      reliability:
        - "Instalación determinista verificada mediante `corepack pnpm install --frozen-lockfile` (`Lockfile is up to date, resolution step is skipped`)."
      compatibility:
        - "Node `24.16.0`, `pnpm@10.34.9` vía `corepack`, preservando `js-yaml@5.5.0` para `@lhci/utils` y `rc-config-loader`, y compatibilidad CLI de `storybook` y `lhci`."

## 6. Dependencias y bloqueos

    dependencies:
      task_ids:
        - "P4-010 (master @ cbb14c1ddc39836ec6718075b648c1677f6d8282)"
        - "P1-MNT-01 (precedente de override exacto eslint>cross-spawn)"
      required_gates:
        - "Dictamen DoR vinculante 69465e59 sobre SEC-SCA-01"
      services:
        - "Registro npm público para resolución de ws@8.23.4 y js-yaml@4.3.3 y metadatos pnpm audit"
      data_contracts:
        - "NINGUNO"
      credentials:
        - "NINGUNA"

    blockers:
      - id: "BL-01"
        description: "NINGUNO bloqueante para la entrega en PEER_REVIEW (limitación local documentada: storybook --version invoca pnpm global ausente en PATH Windows; gitleaks no instalado en PATH local Windows; DB validada en pglite-dev DEV_PRECHECK_ONLY)."
        owner: "release-guardian"
        resolution_needed: "Validar checks CI Linux (incluyendo Gitleaks obligatorio y Postgres real si aplica) antes de emitir ACEPTADA."
        due_at_utc: "NO_APLICA"

## 7. Riesgo e impacto

    risk:
      level: "LOW"
      categories:
        - "security"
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
      requires_rollback: "no"
      worst_case: "Incompatibilidad menor de API en devDependencies transitivas `ws` (`8.23.0 -> 8.23.4`) o `js-yaml` (`4.3.2 -> 4.3.3`)."
      mitigations:
        - "Actualizaciones exclusivamente patch dentro de la misma rama major (`8.23.x` y `4.3.x`), preservando `js-yaml@5.5.0`."
        - "Revalidación completa de `lint`, `security:secrets`, `build`, `test:coverage`, `test:contract`, DB `pglite-dev`, `integration`, `test:e2e:critical`, `test:a11y`, `lhci --version` y `storybook build --help`."

## 8. Contrato de implementación

    implementation:
      proposed_approach: |
        Añadir en `package.json` (`pnpm.overrides`) las 4 entradas exactas aprobadas en el DoR `69465e59`, regenerar `pnpm-lock.yaml` con `corepack pnpm install --no-frozen-lockfile`, confirmar determinismo con `--frozen-lockfile` y ejecutar la matriz completa de revalidación de `QUALITY_GATES.md §8`.
      expected_files:
        create:
          - "docs/agentic/packets/SEC-SCA-01.md"
          - "docs/evidence/W05/SEC-SCA-01/summary.md"
          - "docs/evidence/W05/SEC-SCA-01/approvals.md"
          - "docs/evidence/W05/SEC-SCA-01/commands.txt"
        modify:
          - "package.json"
          - "pnpm-lock.yaml"
        delete: []
      public_interfaces:
        - "NINGUNO"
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
          - "reports/security/sca-audit.json (PASS, high=0, critical=0, moderate=13, low=5)"
        metrics:
          - "Vulnerabilidades Critical/High en SCA = 0 (total y --prod)"
        traces:
          - "NO_APLICA"
        alerts:
          - "NO_APLICA (job SCA & Secret Scan en GitHub Actions actúa como puerta bloqueante)"
      rollback_plan: |
        Cerrar la PR sin fusionar y eliminar la rama `chore/sca-remediation` (o `git revert <merge_sha>` sobre `master` si hubiese sido integrada). Revierte `package.json` y `pnpm-lock.yaml` a `cbb14c1d` en `< 2 min` sin impacto en BD, contratos ni código de aplicación.

## 9. Plan de pruebas y trazabilidad

    test_plan:
      unit:
        - "`corepack pnpm run test:coverage` (`45/45` archivos, `421/421` tests, `98.60%` líneas, `95.40%` ramas, `0` skipped)."
      integration:
        - "`corepack pnpm exec vitest run --project integration --no-file-parallelism` (`20/20` archivos, `92/92` tests, `0` skipped)."
      contract:
        - "`corepack pnpm run test:contract` (`11/11 PASS`)."
      data_migration:
        - "`db:migrate:fresh`, `db:migrate:previous` y `db:seed:check` en modo `pglite-dev` (`DEV_PRECHECK_ONLY (NO_CERTIFIES_G3_TCP)` conforme a `ADR-001 §2.5`)."
      e2e:
        - "`corepack pnpm run test:e2e:critical` (`26/26`, `0` flaky/skipped, `engine=system-chrome`)."
      negative_and_edges:
        - "Verificación programática de `package.json` (`13/13` deps y `36/36` devDeps idénticas a `cbb14c1d`, `0` rangos flotantes), `0` apariciones de `ws@8.23.0` y `js-yaml@4.3.2` en `pnpm-lock.yaml`, y `js-yaml@5.5.0` intacto."
      accessibility:
        - "`corepack pnpm run test:a11y` (`8/8`, `matrix=30/30`, `blockingCriticalSerious=0`, `engine=system-chrome`)."
      security:
        - "`security:sca` (`high=0, critical=0`), `pnpm audit --prod --audit-level=high`, `security:sast` (`6/6`), `security:secrets` (`0` hallazgos)."
      performance:
        - "NO_APLICA (diferido a `P7-003`/`P7-004` fail-closed)."
      resilience:
        - "`corepack pnpm install --frozen-lockfile` verificando reproducibilidad sin resolución."

    canonical_commands:
      install: "corepack pnpm install --frozen-lockfile"
      format: "corepack pnpm run format:check"
      lint: "corepack pnpm run lint"
      types: "corepack pnpm run typecheck"
      unit: "corepack pnpm run test:coverage"
      coverage: "corepack pnpm run test:coverage"
      integration: "corepack pnpm exec vitest run --project integration --no-file-parallelism"
      contract: "corepack pnpm run test:contract"
      migrate_fresh: "G3_DB_MODE=pglite-dev corepack pnpm run db:migrate:fresh"
      migrate_previous: "G3_DB_MODE=pglite-dev corepack pnpm run db:migrate:previous"
      seed: "G3_DB_MODE=pglite-dev corepack pnpm run db:seed:check"
      build: "corepack pnpm run build"
      e2e: "corepack pnpm run test:e2e:critical"
      a11y: "corepack pnpm run test:a11y"
      security: "corepack pnpm run security:sca && corepack pnpm audit --prod --audit-level=high && corepack pnpm run security:sast && corepack pnpm run security:secrets"
      performance: "NO_APLICA (test:perf/test:load diferidos fail-closed a P7-003/P7-004)"
      smoke: "corepack pnpm exec lhci --version && corepack pnpm exec storybook build --help"

| Criterio | Test(s) | Comando | Evidencia esperada |
| --- | --- | --- | --- |
| AC-01 | `security:sca`, `audit --prod`, `frozen-lockfile` | `corepack pnpm run security:sca` | `exit 0`, `high=0, critical=0`, `reports/security/sca-audit.json` |
| AC-02 | Pins exactos, `pnpm why`, resolución `createRequire` | `corepack pnpm why ws && corepack pnpm why js-yaml` | Solo `ws@8.23.4`, `js-yaml@4.3.3` en ambos padres, `js-yaml@5.5.0` preservado |
| AC-03 | Matriz `QUALITY_GATES.md §8` | Ver `docs/evidence/W05/SEC-SCA-01/commands.txt` | `exit 0` en todos los checks aplicables, `0` skips/flakes |
| AC-04 | Alcance `6` `allowed_paths`, `approvals.md` `PENDIENTE` | `git diff --name-only master..HEAD` | Solo los 6 archivos permitidos y PR sin merge |

## 10. Gates requeridos

    gate_plan:
      entry_gate: "Dictamen DoR vinculante 69465e59 sobre SEC-SCA-01"
      required:
        - "G1 (estáticos, build, secretos y revisión independiente)"
        - "G2 (test:coverage >= 85% líneas / >= 80% ramas)"
        - "G3 (contratos, DB pglite-dev DEV_PRECHECK_ONLY e integración)"
        - "G4 (test:e2e:critical)"
        - "G5 (SCA, SAST, secretos y test:a11y)"
      not_applicable:
        - gate: "G4 E2E full/flake, G5 DAST/SBOM/perf/load, G6-G7"
          reason: "Scripts fail-closed diferidos a sus fases (P4-011/P5-013/P6-010/P7-003..P7-010) según mandato DoR 69465e59."
      invalidation_triggers:
        - "Cualquier cambio posterior en `package.json`, `pnpm-lock.yaml`, `scripts/security/run-sca.ts`, `.npmrc` o código fuente."
      user_exception:
        exception_id: "NINGUNA"
        scope: "NO_APLICA"
        expires_at_utc: "NO_APLICA"

## 11. Evidencia que debe entregar el agente

    required_evidence:
      - "SHA completo del commit candidato (en handoff y PR)"
      - "URL de PR abierta hacia master sin merge"
      - "diff y lista exacta de los 6 archivos cambiados"
      - "comandos exactos, códigos de salida y resultados en docs/evidence/W05/SEC-SCA-01/commands.txt"
      - "resultados de pnpm why ws, pnpm why js-yaml y resolución runtime"
      - "informe SCA (high=0, critical=0) y triaje de moderate/low remanentes"
      - "resultados de test:coverage, test:contract, DB pglite-dev, integration, build, test:e2e:critical y test:a11y"
      - "evidencia de observabilidad (reports/security/sca-audit.json sin PII)"
      - "plan de rollback documentado"
      - "riesgos residuales y limitaciones locales"

## 12. Informe de entrega del agente

    delivery_report:
      outcome: "DELIVERED_FOR_PEER_REVIEW"
      candidate_sha: "VER_GIT_REV_PARSE_HEAD (informado en handoff y PR)"
      commits:
        - "VER_GIT_LOG (1 commit limpio chore(security): SEC-SCA-01 en chore/sca-remediation)"
      files_created:
        - "docs/agentic/packets/SEC-SCA-01.md"
        - "docs/evidence/W05/SEC-SCA-01/summary.md"
        - "docs/evidence/W05/SEC-SCA-01/approvals.md"
        - "docs/evidence/W05/SEC-SCA-01/commands.txt"
      files_modified:
        - "package.json"
        - "pnpm-lock.yaml"
      files_deleted: []
      acceptance_criteria_met:
        - "AC-01: PASS — frozen-lockfile exit 0, security:sca PASS (high=0, critical=0, moderate=13, low=5), audit --prod --audit-level=high exit 0 (moderate=7, low=4)."
        - "AC-02: PASS — 13/13 deps y 36/36 devDeps idénticas a cbb14c1d, scripts/engines/packageManager/type intactos, 0 rangos flotantes, ws@8.23.0=0, solo ws@8.23.4, js-yaml@4.3.2=0, js-yaml@4.3.3 en ambos padres y js-yaml@5.5.0 preservado."
        - "AC-03: PASS — format:check, lint, typecheck, security:sast (6/6), security:secrets (0 hallazgos), test:contract (11/11), build, test:coverage (45/45, 421/421, 98.60% L / 95.40% B), DB pglite-dev (fresh/previous/seed), integration (20/20, 92/92), test:e2e:critical (26/26), test:a11y (8/8, blockingCriticalSerious=0) en EXIT=0; format:check y security:secrets re-ejecutados tras redactar los .md."
        - "AC-04: EN_CURSO_POST_PUSH — diff acotado a los 6 allowed_paths y PR abierta hacia master sin merge (ver handoff)."
      commands_executed:
        - command: "corepack pnpm install --no-frozen-lockfile && corepack pnpm install --frozen-lockfile"
          exit_code: "0"
          result: "PASS"
          artifact: "pnpm-lock.yaml"
        - command: "corepack pnpm run security:sca"
          exit_code: "0"
          result: "PASS"
          artifact: "reports/security/sca-audit.json"
        - command: "corepack pnpm audit --prod --audit-level=high"
          exit_code: "0"
          result: "PASS"
          artifact: "docs/evidence/W05/SEC-SCA-01/commands.txt"
        - command: "corepack pnpm run test:coverage"
          exit_code: "0"
          result: "PASS"
          artifact: "reports/coverage/coverage-summary.json"
        - command: "corepack pnpm run test:contract"
          exit_code: "0"
          result: "PASS"
          artifact: "reports/contract/fail-closed.json"
        - command: "G3_DB_MODE=pglite-dev corepack pnpm run db:migrate:fresh / db:migrate:previous / db:seed:check"
          exit_code: "0"
          result: "PASS"
          artifact: "reports/db/{migrate-fresh,migrate-previous,seed-check}.json"
        - command: "corepack pnpm exec vitest run --project integration --no-file-parallelism"
          exit_code: "0"
          result: "PASS"
          artifact: "docs/evidence/W05/SEC-SCA-01/commands.txt"
        - command: "corepack pnpm run build"
          exit_code: "0"
          result: "PASS"
          artifact: "reports/build/next-build.log"
        - command: "corepack pnpm run test:e2e:critical"
          exit_code: "0"
          result: "PASS"
          artifact: "reports/e2e/critical-results.json"
        - command: "corepack pnpm run test:a11y"
          exit_code: "0"
          result: "PASS"
          artifact: "reports/a11y/axe-results.json"
      coverage:
        lines: "98.60%"
        branches: "95.40%"
        diff: "NO_APLICA (sin cambios en src/)"
      defects_found:
        - "Resueltas las 5 vulnerabilidades HIGH (GHSA-rx28-c24h-x234, GHSA-2xrw-5p2q-h55j, GHSA-w7p6-25gg-jppr, GHSA-8862-65x6-997w, GHSA-25qv-j4h4-x525); 0 defectos P0/P1 abiertos."
      deviations:
        - "corepack pnpm exec storybook --version sale 1 en Windows local porque dispatcher.js de storybook@10.6.7 intenta invocar pnpm global (ausente en PATH según ADR-001 §1) para @storybook/cli; se validó en su lugar corepack pnpm exec storybook build --help (exit 0) y resolución createRequire de storybook->ws (8.23.4)."
      residual_risks:
        - "Permanecen 13 hallazgos moderate y 5 low en total (7 moderate y 4 low en --prod, bajo @sentry/nextjs>@sentry/bundler-plugins>glob@14.0.6/minimatch@11.0.9/@isaacs/nonrecursive-glob-match@1.1.0; resto en devDeps @microsoft/eslint-plugin-sdl y @storybook/nextjs-vite), documentados en summary.md para triaje en P7-005/G5."
        - "gitleaks no está instalado en PATH local Windows; se valida obligatoriamente en CI Linux."
        - "DB ejecutada en modo pglite-dev (DEV_PRECHECK_ONLY (NO_CERTIFIES_G3_TCP))."
      rollback_verified: "no"
      documentation_updated:
        - "docs/agentic/packets/SEC-SCA-01.md"
        - "docs/evidence/W05/SEC-SCA-01/summary.md"
        - "docs/evidence/W05/SEC-SCA-01/approvals.md"
        - "docs/evidence/W05/SEC-SCA-01/commands.txt"
      recommended_next_state: "PEER_REVIEW"

## 13. Checklist del agente antes de entregar

- [x] El objetivo y todos los AC aplicables están implementados.
- [x] No se ha trabajado fuera de allowed_paths ni realizado acciones no autorizadas.
- [x] El diff no incluye cambios accidentales, generados o secretos.
- [x] No hay datos personales reales en código, fixtures, logs o capturas.
- [x] Formato, lint, tipos y build pasan sin warnings nuevos.
- [x] Se verificaron suites unitarias, integración, contratos y DB precheck `pglite-dev`.
- [x] Se probaron permisos negativos y aislamiento (suites existentes sin cambios).
- [x] Se probaron idempotencia y concurrencia (seed idempotency + suites existentes).
- [x] Migraciones fresh y N-1 y seed pasan en `pglite-dev` (`DEV_PRECHECK_ONLY`).
- [x] Los journeys E2E críticos pasan en `chromium-desktop` y `chromium-mobile` (`system-chrome`).
- [x] Se verificó WCAG 2.2 AA automática (`test:a11y`, `0` critical/serious).
- [x] Los scans de seguridad no tienen Critical/High ni secretos.
- [x] Rendimiento/carga diferidos explícitamente (`P7-003`/`P7-004` fail-closed).
- [x] Evidencias generadas sin PII.
- [x] El rollback está documentado (reversión de PR / `git revert` sin impacto de datos).
- [x] La documentación de evidencia se actualizó en `docs/evidence/W05/SEC-SCA-01/`.
- [x] El delivery_report contiene comandos, códigos de salida y artefactos (SHA en handoff).
- [x] No quedan placeholders `POR_DEFINIR` ni `NO_APLICA` sin justificación.
- [x] Se declaran todos los riesgos, defectos y limitaciones conocidos.

## 14. Checklist de Peer Reviewer

- [ ] El reviewer es distinto del owner.
- [ ] El cambio satisface cada AC y respeta arquitectura y política anti-rangos flotantes.
- [ ] El alcance es mínimo (solo `pnpm.overrides` y lockfile) y no introduce comportamiento oculto.
- [ ] Los overrides resuelven únicamente `ws@8.23.4` y `js-yaml@4.3.3` preservando `js-yaml@5.5.0`.
- [ ] Se revisaron seguridad, privacidad, datos y accesibilidad.
- [ ] No hay compatibilidad rota sin migración o versionado.
- [ ] El rollback es viable.
- [ ] Todas las observaciones bloqueantes están resueltas.
- [ ] Se recomienda QA, BLOCKED o FAIL con motivo.

## 15. Checklist de Release Guardian

- [ ] Paquete completo, READY válido y dependencias en PASS.
- [ ] Base SHA y candidate SHA son correctos.
- [ ] Checkout limpio y entorno/versiones registrados.
- [ ] Comandos canónicos ejecutados independientemente.
- [ ] Criterios trazados a pruebas y evidencia.
- [ ] Umbrales de QUALITY_GATES.md cumplidos.
- [ ] Evidencia vigente, íntegra y sin PII/secretos.
- [ ] No hay skips, only, cuarentenas ni reintentos que oculten flakes.
- [ ] Cero defectos P0/P1 abiertos.
- [ ] Excepciones, si existen, fueron aprobadas por el usuario y siguen vigentes.
- [ ] No hubo cambios posteriores al SHA certificado.
- [ ] Se emite PASS, FAIL, BLOCKED o INVALIDATED con razón verificable.
- [ ] Solo con PASS vigente se autoriza la siguiente transición.

## 16. Veredicto del Guardian

    guardian_verdict:
      task_id: "SEC-SCA-01"
      candidate_sha: "PENDIENTE"
      evaluated_gates:
        - "G1/G2/G3/G4/G5 (revalidación QUALITY_GATES.md §8)"
      status: "PENDIENTE"
      reason: |
        PENDIENTE
      evidence_manifest: "PENDIENTE"
      defects:
        - "NINGUNO"
      invalidated_evidence:
        - "NINGUNA"
      user_exception_id: "NINGUNA"
      next_allowed_state: "PENDIENTE"
      guardian_agent: "release-guardian"
      verified_at_utc: "PENDIENTE"
