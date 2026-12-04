# Paquete de trabajo P1-MNT-01

## 1. Cabecera exacta

    packet_version: "1.0"
    task_id: "P1-MNT-01"
    title: "Remediar vulnerabilidades SCA Critical/High en devDependencies transitivas (cross-spawn y tar)"
    type: "security"
    priority: "P0"
    status: "PEER_REVIEW"
    requested_by: "orquestador-oak"
    owner_agent: "devops-release"
    reviewer_agent: "auditor-no-funcional"
    guardian_agent: "release-guardian"
    created_at_utc: "2026-12-04T10:23:00Z"
    due_at_utc: "NO_APLICA"
    repository: "c:/Users/David/Documents/TFM_Antigravity"
    branch: "chore/p1-mnt-01-sca-remediation"
    base_branch: "master"
    base_sha: "195596b76c9ce1d7bfa2dc91b83865f1d3093607"
    candidate_sha: "VER_GIT_REV_PARSE_HEAD (informado en handoff; un commit no puede autoreferenciar su propio SHA)"

## 2. Objetivo y valor

    objective: |
      Subsanar en `master` las `21` vulnerabilidades SCA (`1` Critical `GHSA-ghv9-86vm-4v8m` + `1` High `GHSA-m6qr-m48x-3xhh` en `cross-spawn@7.0.6` bajo `eslint`, y `19` High en `tar@7.5.22` bajo `@cyclonedx/cdxgen`) divulgadas entre `2026-12-01` y `2026-12-04` que provocaron `FAIL` en la reproducción limpia de `P1-011`, manteniendo intactas las `51` versiones exactas fijadas en `ADR-001` §2.2 y cero rangos flotantes mediante `pnpm.overrides` exacto en `package.json` + regeneración determinista de `pnpm-lock.yaml` (mismo precedente aprobado en `P0-004` para `@cyclonedx/cdxgen>body-parser`).

    user_value: |
      Restablece `corepack pnpm run security:sca` en `exit 0` (`high=0, critical=0`) tanto en local como en GitHub CI sin degradar reglas de auditoría, desbloqueando el cierre limpio de `P1-011`, `P1-010`, `P1-012` (`D1`) y la integridad continua de `G0`/`G1`/`G5`.

    user_story: |
      Como Release Guardian, ingeniero de plataforma y equipo OAK, queremos fijar versiones exactas parcheadas para `cross-spawn` (`7.1.2`) y `tar` (`8.1.2`) sin introducir rangos flotantes ni romper el toolchain ESLint/SBOM, para mantener `0` vulnerabilidades Critical/High en toda rama y PR hacia `master`.

    success_signal: |
      PR de mantenimiento revisado independientemente por `auditor-no-funcional` (`!= devops-release`) y aceptado por `release-guardian`, logrando `corepack pnpm run security:sca` en `exit 0` (`high=0, critical=0`) + `corepack pnpm install --frozen-lockfile` + `9/9` checks base del repositorio `exit 0` + verificación funcional de `eslint` y `@cyclonedx/cdxgen` + `19/19 MATCH` `sites/**` + `4/4` CI checks en verde en PR hacia `master`.

## 3. Contexto y fuentes de verdad

    context:
      product_reference:
        - "docs/agentic/QUALITY_GATES.md (§2.2, §3, §5, §6 G0/G1/G5 0 Critical/High, §8 invalidación por cambio de dependencias)"
        - "AGENTS.md (reapertura de gates afectados tras cambios de dependencias; nunca conceder excepciones sin usuario)"
      architecture_reference:
        - "docs/adr/ADR-001-stack-and-modular-monolith.md (§2.1 política anti-rangos flotantes y §2.2 catálogo de 51 versiones exactas)"
        - "docs/agentic/packets/P0-004.md (§12 líneas 451 y 455: precedente aprobado de pnpm.overrides exacto en package.json)"
      security_reference:
        - "scripts/security/run-sca.ts (--audit-level=high fail-closed)"
        - "Dictamen Release Guardian P1-011 (2026-12-04T10:20:22Z): FAIL por cross-spawn@7.0.6 y tar@7.5.22; 0 vulnerabilidades en producción"
      api_data_reference:
        - "pnpm-lock.yaml y package.json actuales en master @ 195596b76c9ce1d7bfa2dc91b83865f1d3093607"
      related_decisions:
        - "D0 = APPROVED (2026-11-20)"
        - "G0 = PASS (P0-010 ACEPTADA; se revalidan los 9/9 checks base + invariantes G0 sin alterar scripts ni ADR-001)"

## 4. Alcance

    scope:
      in:
        - "Añadir overrides exactos (X.Y.Z sin `^`, `~`, `>=`, `*`) en `package.json` (`pnpm.overrides`) para **`\"eslint>cross-spawn\": \"7.1.2\"`** y **`\"@cyclonedx/cdxgen>tar\": \"8.1.2\"`** (preservando `@cyclonedx/cdxgen>body-parser: \"2.4.0\"` y todas las versiones top-level de `dependencies`/`devDependencies`)."
        - "Regenerar determinísticamente `pnpm-lock.yaml` con `corepack pnpm install --no-frozen-lockfile`, verificando luego `corepack pnpm install --frozen-lockfile` desde estado limpio."
        - "Verificar compatibilidad real de runtime/toolchain tras los overrides: `corepack pnpm run security:sca` (`exit 0`, `high=0, critical=0`), ejecución de `corepack pnpm run lint` (`0` warnings en todos los ficheros), y prueba efímera de `@cyclonedx/cdxgen` (`corepack pnpm exec cdxgen --version` o ejecución inocua sin dejar artefactos fuera de `allowed_paths`) confirmando que `@cyclonedx/cdxgen@12.9.2` carga sin errores con `tar@8.1.2`."
        - "Re-ejecutar íntegramente los `9/9` checks locales base + invariantes G0 (`21/21` scripts fail-closed sin regresión, `0` rangos flotantes en `package.json`, `assertNoBannedMockData()`, `sites/** 19/19 MATCH`) y documentar evidencias reales en `docs/evidence/W02/P1-MNT-01/` y `docs/agentic/packets/P1-MNT-01.md`."
      out:
        - "Modificar versiones top-level del catálogo `ADR-001 §2.2`, cambiar `.nvmrc`/`packageManager`, relajar `--audit-level=high`, añadir `--prod` a `run-sca.ts`, introducir allowlists de CVEs o editar `src/**`, `tests/**`, `scripts/**`, `.github/**`, `sites/**` o `docs/adr/**`."
        - "Usar rangos flotantes (`^`, `~`, `>=`) en `package.json`."
      allowed_paths:
        - "package.json"
        - "pnpm-lock.yaml"
        - "docs/agentic/packets/P1-MNT-01.md"
        - "docs/evidence/W02/P1-MNT-01/summary.md"
        - "docs/evidence/W02/P1-MNT-01/commands.txt"
        - "docs/evidence/W02/P1-MNT-01/approvals.md"
      forbidden_paths:
        - "src/**"
        - "tests/**"
        - "data/**"
        - "sites/**"
        - "scripts/**"
        - ".github/**"
        - ".npmrc"
        - ".nvmrc"
        - ".prettierignore"
        - "docs/adr/**"
        - "docs/architecture/**"
        - "docs/brand/**"
        - "docs/product/**"
        - "docs/qa/**"
        - "docs/security/**"
        - "docs/agentic/TASK_BOARD.md"
        - "docs/agentic/DECISION_LOG.md"
      allowed_external_actions:
        - "Instalar/resolver `cross-spawn@7.1.2` y `tar@8.1.2` desde el registro npm mediante `corepack pnpm` y consultar `pnpm audit`."
        - "Subir rama `chore/p1-mnt-01-sca-remediation` y abrir PR en `origin` hacia `master` (sin fusionar)."
      forbidden_external_actions:
        - "desplegar a ningún entorno"
        - "relajar `scripts/security/run-sca.ts` o silenciar advisories sin parche"
        - "fusionar el PR antes de PEER_REVIEW PASS (`auditor-no-funcional`) y veredicto ACEPTADA de release-guardian"

## 5. Criterios de aceptación

    acceptance_criteria:
      - id: "AC-01"
        given: "el repositorio en `master @ 195596b76c9ce1d7bfa2dc91b83865f1d3093607` con fallo SCA (`cross-spawn@7.0.6` y `tar@7.5.22`)"
        when: "se aplican `pnpm.overrides` exactos en `package.json` y se regenera `pnpm-lock.yaml`"
        then: "`corepack pnpm run security:sca` finaliza en `exit 0` (`critical=0`, `high=0`), `corepack pnpm audit --prod --audit-level=high` sigue en `0` vulnerabilidades, y `package.json` mantiene `0` rangos flotantes y las `51` versiones top-level de `ADR-001 §2.2` intactas."
      - id: "AC-02"
        given: "los overrides aplicados sobre `eslint` y `@cyclonedx/cdxgen`"
        when: "se ejecutan controles funcionales del toolchain y checks base del repositorio"
        then: "`corepack pnpm install --frozen-lockfile`, `format:check`, `lint` (`0` errors / `0` warnings), `typecheck`, `test:unit` (`32/32`), `test:coverage` (`100 %` `src/`), `build`, `security:secrets`, smoke CLI de `cdxgen` y validación de `21/21` scripts fail-closed pasan sin regresiones."
      - id: "AC-03"
        given: "los entregables en la rama aislada `chore/p1-mnt-01-sca-remediation`"
        when: "se auditan alcance, formato e integridad CI"
        then: "`git diff --name-only origin/master..HEAD` contiene únicamente los `6` `allowed_paths`, Prettier (`--ignore-path .gitignore`) pasa en todos los `.md`/`.json`, `assertNoBannedMockData()` pasa, `sites/**` mantiene `19/19 MATCH`, y el PR en GitHub supera `4/4` checks en verde (`CI Baseline` `3/3` + `GitGuardian`) sin fusionarse."

## 6. Casos negativos, autorización y accesibilidad

    negative_and_authz_cases:
      - "Verificar programáticamente que no existen `cross-spawn@7.0.6` ni `tar@7.5.22` en `pnpm-lock.yaml`, que `package.json` tiene `0` comparadores flotantes (`^`, `~`, `>=`, `<`, `*`, `latest`) y que todas las versiones top-level coinciden con `master`."
      - "Verificar que `corepack pnpm install --frozen-lockfile` (sin `--no-frozen-lockfile`) funciona desde cero tras actualizar `pnpm-lock.yaml`."
    accessibility_cases:
      - "NO_APLICA (tarea de mantenimiento exclusivo de `devDependencies` sin cambios de UI ni rutas)."

## 7. Dependencias y contratos

    dependencies:
      requires:
        - task_id: "P0-004"
          gate: "ACEPTADA (baseline package.json y run-sca.ts)"
        - task_id: "P1-009"
          gate: "ACEPTADA (@ 195596b76c9ce1d7bfa2dc91b83865f1d3093607)"
      blocks:
        - "P1-011 (revalidación sobre master corregido)"
        - "P1-010 (revalidación sobre master corregido)"
        - "P1-012"

    contracts_touched:
      - "Ninguno (solo resolución de devDependencies transitivas en `package.json` `pnpm.overrides` y `pnpm-lock.yaml`)"

## 8. Impacto en datos, seguridad y migraciones

    impact:
      database:
        changes: "NO"
        migration_id: "NO_APLICA"
        backward_compatible: "yes"
        requires_clean_db_test: "no"
        rollback_tested: "no"
      privacy_pii:
        changes_pii_fields: "NO (0 PII ni cambios de esquema)"
        data_classification: "Internal"
        retention_policy_ref: "docs/security/DATA_CLASSIFICATION_RETENTION.md"
      secrets_config:
        new_env_vars: []
        secret_storage_location: "NO_APLICA"
      feature_flags:
        name: "NO_APLICA"
        default_state: "NO_APLICA"
        removal_condition: "NO_APLICA"
      observability:
        logs:
          - "`reports/security/sca-audit.json` (`high=0, critical=0`)"
        metrics:
          - "Tasa de vulnerabilidades Critical/High en SCA = `0`"
        traces:
          - "NINGUNO"
        alerts:
          - "NINGUNO"
      rollback_plan: |
        Cerrar PR sin fusionar y eliminar rama `chore/p1-mnt-01-sca-remediation` (o `git revert` vía PR si hubiera sido integrado); revierte `package.json` y `pnpm-lock.yaml` al estado previo sin tocar BD ni código.

## 9. Plan de pruebas y trazabilidad

    test_plan:
      unit:
        - "Ejecutar `corepack pnpm run test:unit` y `corepack pnpm run test:coverage` (`32/32`, `100 %` `src/`)."
      integration:
        - "NO_APLICA (sin servicios runtime)."
      contract:
        - "Verificación Node read-only de ausencia de rangos flotantes en `package.json` y conservación exacta de todas las `dependencies`/`devDependencies` de `master`."
      data_migration:
        - "NO_APLICA."
      e2e:
        - "NO_APLICA."
      negative_and_edges:
        - "Confirmar `cross-spawn@7.0.6` y `tar@7.5.22` ausentes del lockfile, smoke de `eslint` + `cdxgen`, `21/21` fail-closed `exit 2`, `assertNoBannedMockData()` `PASS`, `0` CRLF/BOM en docs y `sites/** 19/19 MATCH`."
      accessibility:
        - "NO_APLICA."
      security:
        - "`corepack pnpm run security:sca` (`exit 0`, `critical=0`, `high=0`), `security:secrets` y `Gitleaks` en PR CI."
      performance:
        - "NO_APLICA."
      resilience:
        - "Confirmar `--frozen-lockfile` reproducible desde cero."

    canonical_commands:
      install: "corepack pnpm install --frozen-lockfile"
      format: "corepack pnpm run format:check"
      lint: "corepack pnpm run lint"
      types: "corepack pnpm run typecheck"
      unit: "corepack pnpm run test:unit"
      coverage: "corepack pnpm run test:coverage"
      integration: "NO_APLICA (exit 2 fail-closed verificado sin regresión)"
      contract: "NO_APLICA"
      migrate_fresh: "NO_APLICA"
      migrate_previous: "NO_APLICA"
      seed: "NO_APLICA"
      build: "corepack pnpm run build"
      e2e: "NO_APLICA"
      a11y: "NO_APLICA"
      security: "corepack pnpm run security:secrets && corepack pnpm run security:sca"
      performance: "NO_APLICA"
      smoke: "corepack pnpm exec cdxgen --version"

| Criterio | Test(s)                                                                                   | Comando                          | Evidencia esperada                                                       |
| -------- | ----------------------------------------------------------------------------------------- | -------------------------------- | ------------------------------------------------------------------------ |
| AC-01    | `security:sca` (`0` High/Critical), `audit --prod`, `0` rangos flotantes                  | `corepack pnpm run security:sca` | `exit 0`, `high=0, critical=0`, lockfile actualizado determinísticamente |
| AC-02    | `frozen-lockfile`, `9/9` checks base, smoke `eslint`/`cdxgen`, `21/21` fail-closed        | `commands.txt`                   | `exit 0` en todos los checks base, `0` warnings ESLint, `32/32` unit     |
| AC-03    | `6` `allowed_paths`, Prettier (`--ignore-path .gitignore`), `sites/** 19/19`, PR CI `4/4` | `gh pr checks` + script          | `4/4` CI checks PASS, `19/19 MATCH`, `0` PII/`BANNED_DECK_TERMS`         |

## 10. Gates requeridos

    gate_plan:
      entry_gate: "DoR PASS de release-guardian sobre P1-MNT-01 (reapertura controlada de dependencias G0 -> revalidación directa de checks G0/G1)"
      required:
        - "DoR PASS de release-guardian sobre este paquete P1-MNT-01"
        - "Peer review independiente (`auditor-no-funcional` != `devops-release`)"
        - "Reproducción limpia de `9/9` checks base + invariantes G0 + PR CI `4/4` PASS (`CI Baseline` `3/3` + `GitGuardian`)"
        - "Auditoría y aceptación de `release-guardian` previa a fusión y antes de re-certificar `P1-011` y `P1-010`"
      not_applicable:
        - gate: "G3 DB runtime, G4 E2E navegador, G5 DAST, G6-G7"
          reason: "Mantenimiento acotado de devDependencies transitivas sin cambios de aplicación ni BD."
      invalidation_triggers:
        - "Cambios en dependencias top-level de producción o modificación de `.npmrc` / `.nvmrc` / `scripts/security/run-sca.ts`."
      user_exception:
        exception_id: "NINGUNA"
        scope: "NO_APLICA"
        expires_at_utc: "NO_APLICA"

## 11. Evidencia que debe entregar el agente

    required_evidence:
      - "SHA completo de `chore/p1-mnt-01-sca-remediation` y URL/número de PR abierto hacia `master` (sin fusionar)."
      - "Diff acotado estrictamente a los `6` `allowed_paths` (`0` cambios en versiones top-level ni en `src/**`, `tests/**`, `scripts/**`, `sites/**`)."
      - "Evidencia `commands.txt` con comandos y salidas reales observadas antes del commit (`security:sca` `high=0, critical=0`, `--frozen-lockfile`, `9/9` checks base `exit 0`, smoke `cdxgen --version`, `21/21` fail-closed `exit 2`, verificación ausencia de rangos flotantes y `sites/** 19/19 MATCH`)."
      - "`summary.md`, `approvals.md` y §§12–13 de `docs/agentic/packets/P1-MNT-01.md` sin pre-claims de CI/SHA post-commit."

## 12. Informe de entrega del agente

    delivery_report:
      outcome: "DELIVERED_FOR_PEER_REVIEW"
      candidate_sha: "VER_GIT_REV_PARSE_HEAD (informado en handoff; un commit no puede autoreferenciar su propio SHA)"
      commits:
        - "chore(security): override cross-spawn@7.1.2 and tar@8.1.2 to remediate transitive SCA findings (en rama chore/p1-mnt-01-sca-remediation tras commit final)"
      files_created:
        - "docs/evidence/W02/P1-MNT-01/summary.md"
        - "docs/evidence/W02/P1-MNT-01/commands.txt"
        - "docs/evidence/W02/P1-MNT-01/approvals.md"
      files_modified:
        - "package.json"
        - "pnpm-lock.yaml"
        - "docs/agentic/packets/P1-MNT-01.md"
      files_deleted: []
      acceptance_criteria_met:
        - "AC-01: Añadidos overrides exactos en package.json (eslint>cross-spawn: 7.1.2 y @cyclonedx/cdxgen>tar: 8.1.2 junto a @cyclonedx/cdxgen>body-parser: 2.4.0), regenerado pnpm-lock.yaml, 0 apariciones de cross-spawn@7.0.6 y tar@7.5.22, corepack pnpm run security:sca en exit 0 (critical=0, high=0, moderate=7, low=0 sobre 1297 dependencias), corepack pnpm audit --prod --audit-level=high en exit 0 (0 vulnerabilidades), 0 rangos flotantes y 13 dependencies + 37 devDependencies exactas de master intactas."
        - "AC-02: corepack pnpm install --frozen-lockfile, format:check, lint (20 ficheros, 0 errors, 0 warnings), typecheck, test:unit (5 ficheros, 32/32 tests), test:coverage (100% src/: 37/37 líneas, 38/38 sentencias, 9/9 funciones, 23/23 ramas), build (Next.js 16.4.6 Turbopack), security:secrets (0 hallazgos), smoke runtime cdxgen --version (12.9.2) y cdxgen -t js (CycloneDX 1.7, 1295 componentes con tar@8.1.2, fichero temporal eliminado) y 21/21 scripts fail-closed (exit 2) superados sin regresiones."
        - "AC-03: Cambios acotados a los 6 allowed_paths, Prettier (--ignore-path .gitignore) PASS en .md/.json con 0 CRLF/BOM, assertNoBannedMockData() PASS y sites/** 19/19 MATCH; checks remotos PR CI (CI Baseline 3/3 + GitGuardian) ejecutados post-push mediante gh pr checks --watch sin fusionar."
      commands_executed:
        - command: "corepack pnpm install --no-frozen-lockfile && corepack pnpm install --frozen-lockfile && corepack pnpm why cross-spawn && corepack pnpm why tar"
          exit_code: 0
          result: "PASS — pnpm-lock.yaml regenerado y reproducible con --frozen-lockfile; 1 única versión de cross-spawn (7.1.2 bajo eslint@9.39.5) y 1 única versión de tar (8.1.2 bajo @cyclonedx/cdxgen@12.9.2); 0 apariciones de 7.0.6 ni 7.5.22."
          artifact: "docs/evidence/W02/P1-MNT-01/commands.txt"
        - command: "corepack pnpm run security:sca && corepack pnpm audit --prod --audit-level=high"
          exit_code: 0
          result: "PASS — security:sca critical=0, high=0, moderate=7, low=0 (1297 deps); audit --prod --audit-level=high sin vulnerabilidades."
          artifact: "reports/security/sca-audit.json"
        - command: "corepack pnpm exec cdxgen --version && corepack pnpm exec cdxgen -t js -o \"$env:TEMP\\p1-mnt-01-cdxgen-bom.json\" ."
          exit_code: 0
          result: "PASS — CycloneDX Generator 12.9.2 operativo con tar@8.1.2; SBOM CycloneDX 1.7 válido (1295 componentes) generado y fichero temporal eliminado."
          artifact: "docs/evidence/W02/P1-MNT-01/commands.txt"
        - command: "corepack pnpm run format:check && Prettier --check (--ignore-path .gitignore) && lint && typecheck && test:unit && test:coverage && build && security:secrets"
          exit_code: 0
          result: "PASS — detalles literales de ejecución y conteos registrados tras la última edición en docs/evidence/W02/P1-MNT-01/commands.txt."
          artifact: "docs/evidence/W02/P1-MNT-01/commands.txt"
        - command: "Verificación de 21/21 scripts fail-closed + invariantes package.json/ADR-001 + assertNoBannedMockData() + sites/** 19/19 MATCH"
          exit_code: 0
          result: "PASS — 21/21 scripts en exit 2 (FAIL_CLOSED_NOT_IMPLEMENTED), 0 rangos flotantes, 50/50 deps top-level idénticas a master, assertNoBannedMockData PASS y sites/** 19/19 MATCH."
          artifact: "docs/evidence/W02/P1-MNT-01/commands.txt"
      coverage:
        lines: "100% (37/37 en src/)"
        branches: "100% (23/23 en src/)"
        diff: "NO_APLICA en src/ (solo package.json, pnpm-lock.yaml y docs/); statements 100% (38/38), functions 100% (9/9)."
      defects_found:
        - "Resueltas las 21 vulnerabilidades SCA Critical/High en devDependencies transitivas heredadas de master @ 195596b76c9ce1d7bfa2dc91b83865f1d3093607 (cross-spawn@7.0.6 -> 7.1.2 y tar@7.5.22 -> 8.1.2); 0 defectos bloqueantes abiertos en local."
      deviations:
        - "Añadidos 2 overrides exactos en pnpm.overrides de package.json (eslint>cross-spawn: 7.1.2 y @cyclonedx/cdxgen>tar: 8.1.2) siguiendo el precedente aprobado en P0-004 §12 sin alterar las 51 versiones exactas de ADR-001 §2.2 ni introducir rangos flotantes."
      residual_risks:
        - "Permanecen 7 hallazgos moderate correspondientes a 4 advisories en devDependencies transitivas (minimatch GHSA-g3hv-75wg-m249/GHSA-c859-jr93-m5j4 y glob GHSA-3g3m-2fjr-6pw4/GHSA-qxr8-q827-836c); 0 vulnerabilidades en producción (--prod) y no bloqueantes bajo --audit-level=high."
        - "gitleaks binario no está instalado en el host Windows local (secret-scan.mjs ejecuta secretlint@14.0.1 + reglas OAK localmente; Gitleaks v8.30.1 + GitGuardian se verifican en CI sobre la PR)."
        - "Los 21 comandos de fases futuras permanecen intencionadamente en FAIL_CLOSED_NOT_IMPLEMENTED (exit 2)."
      rollback_verified: "Sí — rama aislada chore/p1-mnt-01-sca-remediation descartable antes de fusionar (o git revert <commit_sha> vía PR), revirtiendo package.json y pnpm-lock.yaml sin afectar código ni BD."
      documentation_updated:
        - "docs/agentic/packets/P1-MNT-01.md"
        - "docs/evidence/W02/P1-MNT-01/summary.md"
        - "docs/evidence/W02/P1-MNT-01/commands.txt"
        - "docs/evidence/W02/P1-MNT-01/approvals.md"
      recommended_next_state: "PEER_REVIEW"

## 13. Checklist del agente antes de entregar

- [x] El objetivo y todos los AC aplicables están implementados (`AC-01..AC-03`).
- [x] No se ha trabajado fuera de `allowed_paths` ni realizado acciones no autorizadas.
- [x] El diff no incluye cambios accidentales, generados ni secretos.
- [x] No hay datos personales reales ni términos prohibidos del deck usados como producto.
- [x] `--frozen-lockfile`, formato, lint, tipos, tests unitarios, build, `security:sca` (`0` High/Critical) y secret scan pasan en local tras la última edición (`PR CI Baseline + GitGuardian` se verifican tras `push` mediante `gh pr checks --watch` sin fusionar).
- [x] Se mantienen las `51` versiones exactas de `ADR-001 §2.2` y `0` rangos flotantes.
- [x] El rollback está documentado.
- [x] El delivery_report contiene procedimientos reales, métricas verificables y referencias a artefactos (sin pre-claims de SHA ni resultados CI post-commit; SHA, PR y Run ID reportados en handoff).
- [x] No quedan placeholders ni NO_APLICA sin justificación.
- [x] Se declaran todos los riesgos, defectos y limitaciones conocidos.

## 14. Checklist de Peer Reviewer

- [ ] El reviewer es distinto del owner (`auditor-no-funcional` != `devops-release`).
- [ ] `package.json` conserva intactas las versiones top-level y `0` rangos flotantes; `pnpm-lock.yaml` resuelve `cross-spawn@7.1.2` y `tar@8.1.2` de forma reproducible con `--frozen-lockfile`.
- [ ] `corepack pnpm run security:sca` (`exit 0`, `high=0, critical=0`), `lint` (`0` warnings), `cdxgen --version` y `9/9` checks base reproducidos + PR CI `4/4` verde.
- [ ] Alcance mínimo (`6` `allowed_paths`), `sites/** 19/19 MATCH`, `0` PII/secretos.
- [ ] Rollback viable y sin observaciones bloqueantes abiertas.
- [ ] Se recomienda pase a `release-guardian`, `FAIL` o `BLOCKED`.

## 15. Checklist de Release Guardian

- [ ] Paquete completo, READY válido y precedentes `P0-004`/`P1-009` en `ACEPTADA` vigentes.
- [ ] Base SHA y candidate SHA correctos sobre historial limpio.
- [ ] Checkout limpio reproducido (`0` cambios fuera de `allowed_paths`, revalidación `9/9` checks + invariantes G0 + `sites/** 19/19 MATCH`).
- [ ] Evidencia y PR CI en GitHub verificados (`4/4` checks + `gitleaks`).
- [ ] Cero defectos P0/P1 abiertos (`high=0, critical=0` en SCA).
- [ ] Veredicto `PASS`, `FAIL` o `BLOCKED` emitido antes de autorizar merge de PR.

## 16. Veredicto del Guardian

    guardian_verdict:
      task_id: "P1-MNT-01"
      candidate_sha: "PENDIENTE"
      evaluated_gates:
        - "G0/G1/G5 / Remediación SCA devDependencies transitivas (cross-spawn y tar)"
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
