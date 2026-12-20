# Paquete de trabajo P2-MNT-02

## 1. Cabecera exacta

    packet_version: "1.0"
    task_id: "P2-MNT-02"
    title: "Cierre backend CSRF P2-004 P2 (SEC-CTRL-12) y flag --file Node 24 en env-check.ts (P2-001-RG-P3-01)"
    type: "security"
    priority: "P2"
    status: "PEER_REVIEW"
    requested_by: "orquestador-oak"
    owner_agent: "devops-release"
    reviewer_agent: "arquitecto-seguridad"
    guardian_agent: "Release Guardian"
    created_at_utc: "2026-12-20T09:38:00Z"
    due_at_utc: "NO_APLICA"
    repository: "https://github.com/davidcanolopez/oak_platform"
    branch: "feat/p2-mnt-02-csrf-envcheck-closure"
    base_branch: "master"
    base_sha: "1b2b32895c47f5dce2245ed7d0ca8ea608bba145"
    candidate_sha: "VER_GIT_REV_PARSE_HEAD (informado en handoff; un commit no puede autoreferenciar su propio SHA)"

## 2. Objetivo y valor

    objective: |
      Endurecer fail-closed la barrera CSRF assertSameOriginMutation en entornos desplegados cuando faltan Origin y Referer o cuando Sec-Fetch-Site no es same-origin (P2-004 P2 / SEC-CTRL-12), y habilitar --file=<path> / --file <path> compatible con Node 24 en scripts/ops/env-check.ts (P2-001-RG-P3-01) con documentacion y tests unitarios de cobertura >= 90 %.

    user_value: |
      Elimina el bypass residual en entornos desplegados (preview, staging, production) para mutaciones sin cabeceras de origen explicitas y evita colisiones del CLI de Node 24 con --env-file al ejecutar el validador fail-closed de entornos.

    user_story: |
      Como equipo de seguridad y operacion de OAK, quiero que las mutaciones en entornos desplegados fallen cerrado ante ausencia de Origin/Referer sin Sec-Fetch-Site: same-origin y que env-check.ts acepte --file en Node 24, para mantener integridad CSRF y validacion reproducible sin exponer secretos.

    success_signal: |
      assertSameOriginMutation rechaza con 403 (code="FORBIDDEN", messageKey="oak.errors.authz.csrfOriginForbidden") mutaciones desplegadas sin Origin/Referer ni Sec-Fetch-Site: same-origin y cualquier Sec-Fetch-Site distinto de same-origin; env-check.ts soporta --file y --env-file rechazando ambiguedades; cobertura del diff >= 90 % en lineas y ramas (100 % en ramas nuevas de assertSameOriginMutation); checks locales y CI en PASS.

## 3. Contexto y fuentes de verdad

    context:
      product_reference:
        - "docs/agentic/CONTRACT_FREEZE_V1.md (SEC-CTRL-12)"
      architecture_reference:
        - "docs/adr/ADR-003-auth-tenancy-and-integrations.md (§2.1 Autenticacion y ciclo de sesion)"
        - "docs/architecture/API_AND_EVENT_CONTRACTS.md (§3 Cabeceras/MFA/429, §4 OakErrorEnvelope)"
        - "docs/ops/ENVIRONMENTS_MATRIX.md (§4.1 Validador CLI env-check.ts)"
      brand_ux_reference:
        - "NO_APLICA (cambio estrictamente backend, CLI ops, tests y documentacion)"
      api_data_reference:
        - "src/modules/identity/domain/auth-errors.ts (forbiddenOriginError -> 403 FORBIDDEN)"
        - "src/shared/contracts/http-errors.ts (OAK_ERROR_CODES)"
      related_decisions:
        - "D0 = APPROVED (2026-11-20)"
        - "D1 = APPROVED (2026-12-04)"
        - "Hallazgos cerrados: P2-004 P2 (SEC-CTRL-12) y P2-001-RG-P3-01 sobre master @ 1b2b32895c47f5dce2245ed7d0ca8ea608bba145"

## 4. Alcance

    scope:
      in:
        - "Endurecer assertSameOriginMutation en src/modules/identity/infrastructure/supabase-ssr-auth-gateway.ts."
        - "Añadir --file=<path> y --file <path> junto a --env-file (rechazando duplicados/conflictos), mas guarda isDirectCliRun() y runCli() en scripts/ops/env-check.ts."
        - "Documentar el uso seguro en Node 24 en docs/ops/ENVIRONMENTS_MATRIX.md."
        - "Añadir tests positivos y negativos en tests/unit/identity-auth.test.ts y tests/unit/env.test.ts con cobertura del diff >= 90 %."
        - "Crear docs/agentic/packets/P2-MNT-02.md y docs/evidence/W03/P2-MNT-02/{summary.md,approvals.md,commands.txt}."
      out:
        - "Modificar supabase/**, src/components/**, src/app/api/**, src/shared/**, package.json, pnpm-lock.yaml, TASK_BOARD.md, GATE_STATUS.md o sites/**."
        - "Cambiar code='FORBIDDEN' en src/modules/identity/domain/auth-errors.ts (fuera de allowed_paths)."
        - "Autoaprobar o fusionar el PR."
      allowed_paths:
        - "src/modules/identity/infrastructure/supabase-ssr-auth-gateway.ts"
        - "scripts/ops/env-check.ts"
        - "docs/ops/ENVIRONMENTS_MATRIX.md"
        - "tests/unit/identity-auth.test.ts"
        - "tests/unit/env.test.ts"
        - "docs/agentic/packets/P2-MNT-02.md"
        - "docs/evidence/W03/P2-MNT-02/summary.md"
        - "docs/evidence/W03/P2-MNT-02/approvals.md"
        - "docs/evidence/W03/P2-MNT-02/commands.txt"
      forbidden_paths:
        - "supabase/**"
        - "src/components/**"
        - "src/app/api/**"
        - "src/shared/**"
        - "package.json"
        - "pnpm-lock.yaml"
        - "docs/agentic/TASK_BOARD.md"
        - "docs/agentic/GATE_STATUS.md"
        - "sites/**"
      allowed_external_actions:
        - "Push de la rama feat/p2-mnt-02-csrf-envcheck-closure y creacion de PR hacia master sin fusionar."
      forbidden_external_actions:
        - "desplegar a produccion sin G7"
        - "usar o copiar datos personales reales"
        - "enviar mensajes, cobrar o crear cuentas reales sin autorizacion explicita"
        - "fusionar el PR antes de PEER_REVIEW PASS y veredicto ACEPTADA del Release Guardian"

## 5. Criterios de aceptacion

| ID | Dado | Cuando | Entonces | Prioridad |
| --- | --- | --- | --- | --- |
| AC-01 | Entorno desplegado (`preview`, `staging`, `production`) | Se invoca `assertSameOriginMutation` sin `Origin` ni `Referer` y sin `Sec-Fetch-Site: same-origin` | Lanza `forbiddenOriginError()` (`403`, `code: "FORBIDDEN"`, `messageKey: "oak.errors.authz.csrfOriginForbidden"`) | P0 |
| AC-02 | Cualquier entorno | `Sec-Fetch-Site` esta presente con `cross-site`, `same-site`, `none` o vacio | Falla cerrado con `403` incluso si `Origin` coincide | P0 |
| AC-03 | Entorno desplegado | Faltan `Origin` y `Referer` pero `Sec-Fetch-Site: same-origin` (o `Referer` valido sin `Origin`) | Permite la mutacion sin regresiones en `identity-auth` ni `organization-rbac` | P0 |
| AC-04 | CLI `scripts/ops/env-check.ts` | Se invoca con `--file=`, `--file `, `--env-file=` o `--env-file ` | Valida el archivo; rechaza duplicados/conflictos, vacios, rutas externas y mismatch de `APP_ENV` con `exit != 0` | P2 |
| AC-05 | Suites locales y seguridad | Se ejecutan Step 1 y Step 2 completos | `format:check`, `lint`, `typecheck`, `test:unit`, `test:coverage` (diff `>= 90 %`), `test:integration`, `build`, `security:secrets`, `sites/** 19/19` e higiene en `PASS` | P0 |

    business_rules:
      - id: "BR-01"
        rule: "Denegar por defecto cualquier mutacion cross-origin o con Sec-Fetch-Site distinto de same-origin."
        source: "CONTRACT_FREEZE_V1.md (SEC-CTRL-12), ADR-003 §2.1"
      - id: "BR-02"
        rule: "env-check.ts nunca imprime valores de variables ni secretos y falla cerrado ante banderas ambiguas."
        source: "docs/ops/ENVIRONMENTS_MATRIX.md §1 y §4.1"

    non_functional_requirements:
      security:
        - "Cero secretos, cero PII y fallo cerrado en CSRF y validacion de entorno."
      privacy:
        - "NO_APLICA cambio de datos personales; solo fixtures sinteticos .invalid/.example/.test."
      accessibility:
        - "NO_APLICA (sin cambios de UI)."
      performance:
        - "Sin impacto medible (O(1) en cabeceras y O(n) sobre argv)."
      reliability:
        - "Compatibilidad preservada para local/test sin Origin/Referer y para --env-file via tsx."
      compatibility:
        - "Node 24.16.0, pnpm 10.34.9, TypeScript 5.9.3, Next.js 16.4.6."

## 6. Dependencias y bloqueos

    dependencies:
      task_ids:
        - "P2-001"
        - "P2-004"
        - "P2-005"
      required_gates:
        - "Base master @ 1b2b32895c47f5dce2245ed7d0ca8ea608bba145."
      services:
        - "NINGUNO"
      data_contracts:
        - "src/shared/contracts/http-errors.ts (OAK_ERROR_CODES.FORBIDDEN)"
      credentials:
        - "NINGUNA"

    blockers:
      - id: "BL-01"
        description: "NINGUNO"
        owner: "NO_APLICA"
        resolution_needed: "NO_APLICA"
        due_at_utc: "NO_APLICA"

## 7. Riesgo e impacto

    risk:
      level: "MEDIUM"
      categories:
        - "auth"
        - "security"
        - "operations"
      contains_pii: "no"
      affects_authentication: "yes"
      affects_authorization: "yes"
      affects_payments: "no"
      affects_capacity_or_registration: "no"
      changes_api_contract: "no"
      changes_database: "no"
      requires_migration: "no"
      requires_feature_flag: "no"
      requires_rollback: "yes"
      worst_case: "Rechazo 403 de mutaciones legitimas en entornos desplegados si un proxy elimina Origin, Referer y Sec-Fetch-Site simultaneamente."
      mitigations:
        - "Permitir Sec-Fetch-Site: same-origin y Referer valido ademas de Origin valido; mantener excepcion solo en local/test."
        - "Cobertura 100 % en lineas y ramas del diff de assertSameOriginMutation y suite PGlite sin regresiones."

## 8. Contrato de implementacion

    implementation:
      proposed_approach: |
        1) assertSameOriginMutation: rechaza Sec-Fetch-Site presente != "same-origin", retorna tras validar Referer valido y falla cerrado si faltan Origin y Referer con !isLocalOrTest y secFetchSite !== "same-origin".
        2) env-check.ts: añade --file= / --file junto a --env-file= / --env-file rechazando duplicados/conflictos, documenta Node 24 en ENVIRONMENTS_MATRIX.md y añade isDirectCliRun() + runCli() para tests unitarios limpios.
      expected_files:
        create:
          - "docs/agentic/packets/P2-MNT-02.md"
          - "docs/evidence/W03/P2-MNT-02/summary.md"
          - "docs/evidence/W03/P2-MNT-02/approvals.md"
          - "docs/evidence/W03/P2-MNT-02/commands.txt"
        modify:
          - "src/modules/identity/infrastructure/supabase-ssr-auth-gateway.ts"
          - "scripts/ops/env-check.ts"
          - "docs/ops/ENVIRONMENTS_MATRIX.md"
          - "tests/unit/identity-auth.test.ts"
          - "tests/unit/env.test.ts"
        delete:
          - "NINGUNO"
      public_interfaces:
        - "assertSameOriginMutation (sin cambio de firma)"
        - "CLI scripts/ops/env-check.ts (--file | --env-file)"
      data_changes:
        - "NINGUNO"
      migration_plan: |
        NO_APLICA (cero cambios DDL ni datos).
      feature_flag:
        name: "NO_APLICA"
        default: "NO_APLICA"
        removal_condition: "NO_APLICA"
      observability:
        logs:
          - "env-check.ts emite solo etiquetas seguras ([ENV_CHECK] PASS/FAIL) sin valores de secretos."
        metrics:
          - "NO_APLICA"
        traces:
          - "NO_APLICA"
        alerts:
          - "NO_APLICA"
      rollback_plan: |
        Cerrar el PR sin fusionar o ejecutar git revert <merge-sha> sobre master. Sin impacto DDL.

## 9. Plan de pruebas y trazabilidad

    test_plan:
      unit:
        - "tests/unit/identity-auth.test.ts: casos preview/staging/production positivos y negativos CSRF + local/test."
        - "tests/unit/env.test.ts: parseCliArgs, resolveEnvFilePath, parseDotEnvContent, loadRawEnv, isDirectCliRun, main() y runCli()."
      integration:
        - "corepack pnpm run test:integration (4 archivos, 15 tests sobre PGlite FORCE RLS)."
      contract:
        - "NO_APLICA (sin cambios de contrato API; se conserva 403 FORBIDDEN)."
      data_migration:
        - "NO_APLICA (sin cambios DDL ni seeds)."
      e2e:
        - "NO_APLICA (sin cambios de UI)."
      negative_and_edges:
        - "Sec-Fetch-Site cross-site/same-site/none/vacio; Referer malformado; --file fuera de repo; conflicto --file + --env-file; APP_ENV faltante o distinto."
      accessibility:
        - "NO_APLICA (sin cambios de UI)."
      security:
        - "corepack pnpm run security:secrets (+ Gitleaks v8.30.1 y SCA en CI Linux)."
      performance:
        - "NO_APLICA"
      resilience:
        - "Fail-closed ante cabeceras o archivos invalidos/ausentes."

    canonical_commands:
      install: "corepack pnpm install --frozen-lockfile"
      format: "corepack pnpm run format:check"
      lint: "corepack pnpm run lint"
      types: "corepack pnpm run typecheck"
      unit: "corepack pnpm run test:unit"
      coverage: "corepack pnpm run test:coverage"
      integration: "corepack pnpm run test:integration"
      contract: "NO_APLICA"
      migrate_fresh: "NO_APLICA"
      migrate_previous: "NO_APLICA"
      seed: "NO_APLICA"
      build: "corepack pnpm run build"
      e2e: "NO_APLICA"
      a11y: "NO_APLICA"
      security: "corepack pnpm run security:secrets"
      performance: "NO_APLICA"
      smoke: "corepack pnpm exec tsx scripts/ops/env-check.ts --target=test --file=.env.test.example"

| Criterio | Test(s) | Comando | Evidencia esperada |
| --- | --- | --- | --- |
| AC-01 | `tests/unit/identity-auth.test.ts` | `corepack pnpm run test:unit` | `403 FORBIDDEN` (`oak.errors.authz.csrfOriginForbidden`) |
| AC-02 | `tests/unit/identity-auth.test.ts` | `corepack pnpm run test:unit` | `403 FORBIDDEN` para `cross-site`/`same-site`/`none`/vacio |
| AC-03 | `tests/unit/identity-auth.test.ts`, `organization-rbac.test.ts` | `corepack pnpm run test:unit` | `PASS` sin regresiones |
| AC-04 | `tests/unit/env.test.ts`, CLI `env-check.ts` | `corepack pnpm exec tsx scripts/ops/env-check.ts --target=test --file=.env.test.example` | `exit 0` positivos / `exit 1` negativos |
| AC-05 | Suites completas + diff coverage | Step 1 + Step 2 + CI PR | `>= 90 %` diff y `0` secretos/PII |

## 10. Gates requeridos

    gate_plan:
      entry_gate: "G0"
      required:
        - "G1"
        - "G2"
        - "G3 (integracion PGlite existente sin regresiones)"
      not_applicable:
        - gate: "G4/G5/G6/G7"
          reason: "Endurecimiento backend/CLI sin UI nueva ni despliegue."
      invalidation_triggers:
        - "Cambios posteriores en supabase-ssr-auth-gateway.ts, auth-errors.ts, env-check.ts o dependencias."
      user_exception:
        exception_id: "NINGUNA"
        scope: "NO_APLICA"
        expires_at_utc: "NO_APLICA"

## 11. Evidencia que debe entregar el agente

    required_evidence:
      - "SHA completo del commit candidato"
      - "diff y lista de archivos cambiados"
      - "comandos exactos y codigos de salida (docs/evidence/W03/P2-MNT-02/commands.txt)"
      - "resultados de tests y cobertura del diff >= 90 %"
      - "security:secrets y CI PR (incl. Gitleaks v8.30.1)"
      - "sites/** 19/19 MATCH e higiene LF/no-BOM/.invalid/assertNoBannedMockData"
      - "riesgos residuales y desviaciones"

## 12. Informe de entrega del agente

    delivery_report:
      outcome: "Cierre P2-004 P2 (CSRF fail-closed) y P2-001-RG-P3-01 (--file Node 24) verificado localmente."
      candidate_sha: "VER_GIT_REV_PARSE_HEAD"
      commits:
        - "Ver PR de feat/p2-mnt-02-csrf-envcheck-closure contra master"
      files_created:
        - "docs/agentic/packets/P2-MNT-02.md"
        - "docs/evidence/W03/P2-MNT-02/summary.md"
        - "docs/evidence/W03/P2-MNT-02/approvals.md"
        - "docs/evidence/W03/P2-MNT-02/commands.txt"
      files_modified:
        - "src/modules/identity/infrastructure/supabase-ssr-auth-gateway.ts"
        - "scripts/ops/env-check.ts"
        - "docs/ops/ENVIRONMENTS_MATRIX.md"
        - "tests/unit/identity-auth.test.ts"
        - "tests/unit/env.test.ts"
      files_deleted:
        - "NINGUNO"
      acceptance_criteria_met:
        - "AC-01: PASS"
        - "AC-02: PASS"
        - "AC-03: PASS"
        - "AC-04: PASS"
        - "AC-05: PASS local (CI PR ejecutado tras push)"
      commands_executed:
        - command: "Step 1 (format:check, lint, typecheck, test:unit, test:coverage, scoped env-check coverage, git-diff coverage)"
          exit_code: "0"
          result: "PASS"
          artifact: "docs/evidence/W03/P2-MNT-02/commands.txt"
        - command: "Step 2 (env-check CLI, test:integration, build, security:secrets, sites 19/19, higiene)"
          exit_code: "0"
          result: "PASS"
          artifact: "docs/evidence/W03/P2-MNT-02/commands.txt"
      coverage:
        lines: "97.99% global | 96.10% gateway | 98.88% env-check"
        branches: "93.18% global | 92.41% gateway | 95.89% env-check"
        diff: "gateway 100.00%/100.00% (4/4, 8/8) | env-check 96.00%/92.86% (24/25, 26/28)"
      defects_found:
        - "NINGUNO"
      deviations:
        - "package.json fuera de allowed_paths sin ops:env-check -> ejecutado via corepack pnpm exec tsx scripts/ops/env-check.ts."
        - "auth-errors.ts fuera de allowed_paths -> se preserva code='FORBIDDEN' (no AUTH_FORBIDDEN_ORIGIN)."
      residual_risks:
        - "gitleaks v8.30.1 corre en CI Linux (no instalado en PATH local Windows)."
        - "Proxies desplegados deben preservar Origin, Referer o Sec-Fetch-Site: same-origin."
      rollback_verified: "no (solo documental; reversible via cierre PR o git revert)"
      documentation_updated:
        - "docs/ops/ENVIRONMENTS_MATRIX.md"
        - "docs/agentic/packets/P2-MNT-02.md"
        - "docs/evidence/W03/P2-MNT-02/summary.md"
        - "docs/evidence/W03/P2-MNT-02/approvals.md"
        - "docs/evidence/W03/P2-MNT-02/commands.txt"
      recommended_next_state: "PEER_REVIEW"

## 13. Checklist del agente antes de entregar

- [x] El objetivo y todos los AC aplicables estan implementados.
- [x] No se ha trabajado fuera de allowed_paths ni realizado acciones no autorizadas.
- [x] El diff no incluye cambios accidentales, generados o secretos.
- [x] No hay datos personales reales en codigo, fixtures, logs o capturas.
- [x] Formato, lint, tipos y build pasan sin warnings nuevos.
- [x] Se añadieron pruebas para caminos felices, errores y limites.
- [x] Se probaron permisos negativos y aislamiento cuando aplica.
- [x] Logs y salidas CLI no exponen PII ni secretos.
- [x] El rollback esta documentado.
- [x] La documentacion se actualizo.
- [x] El delivery_report contiene comandos, codigos de salida y artefactos.
- [x] Se declaran todos los riesgos, desviaciones y limitaciones conocidos.

## 14. Checklist de Peer Reviewer

- [ ] El reviewer es distinto del owner.
- [ ] El cambio satisface cada AC y respeta arquitectura y seguridad.
- [ ] El alcance es minimo y no introduce comportamiento oculto.
- [ ] Los tests fallarian sin el cambio y cubren errores relevantes.
- [ ] Se revisaron seguridad, privacidad y compatibilidad.
- [ ] El rollback es viable.
- [ ] Todas las observaciones bloqueantes estan resueltas.
- [ ] Se recomienda QA, BLOCKED o FAIL con motivo.

## 15. Checklist de Release Guardian

- [ ] Paquete completo, READY valido y dependencias en PASS.
- [ ] Base SHA y candidate SHA son correctos.
- [ ] Checkout limpio y entorno/versiones registrados.
- [ ] Comandos canonicos ejecutados independientemente.
- [ ] Criterios trazados a pruebas y evidencia.
- [ ] Umbrales de QUALITY_GATES.md cumplidos.
- [ ] Evidencia vigente, integra y sin PII/secretos.
- [ ] No hay skips, only, cuarentenas ni reintentos que oculten flakes.
- [ ] Cero defectos P0/P1 abiertos.
- [ ] No hubo cambios posteriores al SHA certificado.
- [ ] Se emite PASS, FAIL, BLOCKED o INVALIDATED con razon verificable.

## 16. Veredicto del Guardian

    guardian_verdict:
      task_id: "P2-MNT-02"
      candidate_sha: "PENDIENTE"
      evaluated_gates:
        - "PENDIENTE"
      status: "BLOCKED"
      reason: |
        Pendiente de revision independiente (arquitecto-seguridad) y verificacion de Release Guardian sobre el PR. Prohibida la autoaprobacion.
      evidence_manifest: "docs/evidence/W03/P2-MNT-02/summary.md"
      defects:
        - "PENDIENTE"
      invalidated_evidence:
        - "NINGUNA"
      user_exception_id: "NINGUNA"
      next_allowed_state: "PEER_REVIEW"
      guardian_agent: "PENDIENTE"
      verified_at_utc: "PENDIENTE"
