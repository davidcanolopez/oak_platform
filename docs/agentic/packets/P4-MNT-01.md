# Paquete de trabajo P4-MNT-01

## 1. Cabecera exacta

    packet_version: "1.0"
    task_id: "P4-MNT-01"
    title: "Paquete atómico preparatorio pre-Ola 2: municipios Madrid, RPC oak_change_draft_modality, upsertAthleteProfileInTx y sync tablero/gates"
    type: "data"
    priority: "P0"
    status: "DESARROLLO"
    requested_by: "orquestador-oak"
    owner_agent: "backend-datos"
    reviewer_agent: "arquitecto-seguridad"
    guardian_agent: "release-guardian"
    created_at_utc: "2026-12-27T17:42:10Z"
    due_at_utc: "NO_APLICA"
    repository: "https://github.com/davidcanolopez/oak_platform"
    branch: "feat/p4-mnt-01-pre-wave2"
    base_branch: "master"
    base_sha: "5819314ae8ba2a9680bbf4f70c5a1482bdeba7c6"
    candidate_sha: "PENDIENTE"

## 2. Objetivo y valor

    objective: |
      Entregar los prerrequisitos compartidos de Ola 2 (`P4-002`, `P4-007`, `P5-002`): fuente única pura de 55 municipios Madrid (`AMB-P407-02`), migración aditiva forward-only con la RPC `public.oak_change_draft_modality(UUID, UUID)` (`AMB-P402-01`), helper transaccional reutilizable `upsertAthleteProfileInTx(tx, input)` (`AMB-P402-03`) y sincronización exacta de `TASK_BOARD.md`/`GATE_STATUS.md` (`AMB-SYNC-01`).

    user_value: |
      Elimina duplicación de municipios entre dominios y UI, habilita cambios atómicos de modalidad sobre borradores sin debilitar `oak_guard_registrations_update()`, permite actualizar el perfil deportivo dentro de una TX existente bajo RLS sin bypass privilegiado y alinea el tablero con el estado real de `origin/master`.

    user_story: |
      Como equipo de ingeniería OAK (backend/frontend), quiero contratos y primitivas compartidas auditadas antes de abrir `P4-002`, `P4-007` y `P5-002`, para evitar drift de validación, fugas de claims o regresiones de RLS.

    success_signal: |
      `src/shared/contracts/madrid-municipalities.ts` puro con `0` imports y paridad `55/55` con `oak-api.v1.json`, `catalog-format.ts` y SQL; migración `20261227000001_draft_modality_rpc.sql` aplicada en `db:migrate:fresh` y `db:migrate:previous` con `13+` casos negativos, savepoint sin fuga de claims y `oak_guard_registrations_update()` intacto; `upsertAthleteProfileInTx` cubierto en PGlite con `undefined` vs `null` y `0` `AuditLog`; `TASK_BOARD.md` en `122` tareas y `G1-G3 PASS` con CI `4/4 PASS` sin merge.

## 3. Contexto y fuentes de verdad

    context:
      product_reference:
        - "docs/product/FUNCTIONAL_ACCEPTANCE_CRITERIA.md (AC-J03-02, AC-J04-01, AC-J04-02)"
      architecture_reference:
        - "Estructura aprobada por Release Guardian (4398a6ef) y analista-funcional (be5b503f)"
        - "docs/adr/ADR-003-auth-tenancy-and-integrations.md (§2.2 FORCE RLS)"
        - "docs/agentic/QUALITY_GATES.md (§6 G1-G3)"
      brand_ux_reference:
        - "src/components/catalog/catalog-format.ts (#L111-L167, etiquetas es-ES acentuadas)"
      api_data_reference:
        - "docs/architecture/contracts/oak-api.v1.json (#L1302-L1361, #L3955-L4016)"
        - "supabase/migrations/20261217000001_initial_schema.sql (#L169-L217, #L483-L543)"
        - "supabase/migrations/20261219000001_rls_hardening.sql (#L23-L139)"
        - "supabase/migrations/20261220000001_catalog_non_draft_rls.sql"
      related_decisions:
        - "origin/master @ 5819314ae8ba2a9680bbf4f70c5a1482bdeba7c6 (P3-012 #50, P5-001 #52, P4-001 #51)"
        - "AMB-P407-02, AMB-P402-01, AMB-P402-03, AMB-SYNC-01"

## 4. Alcance

    scope:
      in:
        - "`src/shared/contracts/madrid-municipalities.ts` puro (0 imports) con 55 municipios `{ normalized, label }`, helpers y opciones."
        - "Re-exportación/consumo desde `athlete-profile.ts` y `catalog.ts` sin romper exports ni tests."
        - "Helper `upsertAthleteProfileInTx(tx, input)` en `athlete-repository.ts` (exportado en `src/modules/athlete/index.ts`) reutilizado por `updateMyProfile`."
        - "Migración aditiva forward-only `supabase/migrations/20261227000001_draft_modality_rpc.sql` (`oak_change_draft_modality(UUID, UUID)`)."
        - "Tests unitarios (`madrid-municipalities.test.ts`), integración (`draft-modality-rpc.test.ts`) y actualización de `db-schema-migrations.test.ts` y `rls-isolation.test.ts`."
        - "Sincronización `TASK_BOARD.md` (122 tareas) y `GATE_STATUS.md` (nota `G3` con `20261227000001`)."
        - "Packet `P4-MNT-01.md` y evidencia `docs/evidence/W04/P4-MNT-01/{summary,approvals,commands,rollback}.md`."
      out:
        - "Endpoints HTTP de `P4-002`, UI `/perfil` de `P4-007` y CRUD de eventos de `P5-002`."
        - "Cambios en migraciones previas, `oak_guard_registrations_update()`, `oak-api.v1.json`, `oak-events.v1.json`, `src/components/**`, `data/fixtures/schema.ts`, `src/shared/contracts/http-errors.ts`, `src/shared/infrastructure/db/**`, `scripts/**`, `eslint.config.mjs`, `package.json`, `pnpm-lock.yaml` o `sites/**`."
      allowed_paths:
        - "src/shared/contracts/madrid-municipalities.ts"
        - "src/modules/athlete/domain/athlete-profile.ts"
        - "src/modules/catalog/domain/catalog.ts"
        - "src/modules/athlete/infrastructure/athlete-repository.ts"
        - "src/modules/athlete/index.ts"
        - "supabase/migrations/20261227000001_draft_modality_rpc.sql"
        - "tests/unit/madrid-municipalities.test.ts"
        - "tests/integration/draft-modality-rpc.test.ts"
        - "tests/integration/db-schema-migrations.test.ts"
        - "tests/integration/rls-isolation.test.ts"
        - "docs/agentic/packets/P4-MNT-01.md"
        - "docs/agentic/TASK_BOARD.md"
        - "docs/agentic/GATE_STATUS.md"
        - "docs/evidence/W04/P4-MNT-01/{summary.md,approvals.md,commands.txt,rollback.md}"
      forbidden_paths:
        - "supabase/migrations/20261217000001_initial_schema.sql"
        - "supabase/migrations/20261219000001_rls_hardening.sql"
        - "supabase/migrations/20261220000001_catalog_non_draft_rls.sql"
        - "docs/architecture/contracts/{oak-api.v1.json,oak-events.v1.json}"
        - "src/components/**"
        - "data/fixtures/schema.ts"
        - "src/shared/contracts/http-errors.ts"
        - "src/shared/infrastructure/db/**"
        - "scripts/**"
        - "eslint.config.mjs"
        - "package.json"
        - "pnpm-lock.yaml"
        - "sites/**"
      allowed_external_actions:
        - "git push de feat/p4-mnt-01-pre-wave2 y apertura de PR sin merge hacia master"
      forbidden_external_actions:
        - "hacer merge o autoaprobar el PR"
        - "desplegar a producción sin G7"
        - "usar o copiar datos personales reales"

## 5. Criterios de aceptación

| ID | Dado | Cuando | Entonces | Prioridad |
| --- | --- | --- | --- | --- |
| AC-01 | `src/shared/contracts/madrid-municipalities.ts` | Se inspecciona y ejecuta `madrid-municipalities.test.ts` | `0` imports, `55` `{ normalized, label }` 1:1 con `oak-api.v1.json` y `catalog-format.ts`; `athlete-profile.ts` y `catalog.ts` re-exportan la misma fuente sin romper símbolos | P0 |
| AC-02 | Migración `20261227000001_draft_modality_rpc.sql` | Se aplica en `fresh` y `N-1 -> N` | `public.oak_change_draft_modality(UUID, UUID)` `SECURITY DEFINER`, `search_path = public, pg_temp`, `oak_guard_registrations_update()` intacto (`prosecdef = false`), `REVOKE` de `PUBLIC`/`anon`/`oak_app_runtime` y `GRANT EXECUTE` a `authenticated` | P0 |
| AC-03 | Actor autenticado no-`ADMIN` (`ATHLETE` u `ORG_OWNER` con `platform_role = 'ATHLETE'`) sobre `DRAFT` propio vigente | Llama `oak_change_draft_modality` | Actualiza modalidad y tarifa determinista (`total_cents ASC, valid_from_utc ASC, id ASC`) usando `timezone('utc', now())`, devuelve `previous_*` + `changed`; si misma modalidad + misma tarifa activa es idempotente (`changed = false`) | P0 |
| AC-04 | Cualquier entrada inválida, actor `NULL`/ausente/soft-deleted/`ADMIN`, registro ajeno/no-DRAFT/expirado, evento cerrado/org suspendida/plazo vencido, modalidad inexistente/otro evento/sin cupo, sin tarifa activa, o duplicado activo/`DRAFT` | Llama `oak_change_draft_modality` | Falla cerrado con exacto `SQLSTATE` + prefijo `OAK_*` sin `DELETE` interno | P0 |
| AC-05 | Error inducido en `BEFORE UPDATE` sobre `public.registrations` dentro de `SAVEPOINT` | Llama `oak_change_draft_modality` y captura error | `request.jwt.claims` restaurado exactamente sin fuga de `service_role` ni `SYSTEM_COMPENSATION`; `UPDATE` directo posterior sigue bloqueado con `42501` | P0 |
| AC-06 | `upsertAthleteProfileInTx(tx, input)` bajo `withRlsContext` | `INSERT` omitiendo opcionales, `UPDATE` con `undefined`, `UPDATE` con `null`, intento cross-tenant | `INSERT` usa `['trail']` por defecto; `undefined` preserva; `null` limpia; `document_type`/`document_number` siempre `NULL`; `0` `AuditLog` oculto; cross-tenant rechazado por RLS | P0 |
| AC-07 | `TASK_BOARD.md` y `GATE_STATUS.md` | Revisión de `AMB-SYNC-01` | `122` tareas, `P3-012`/`P5-001`/`P4-001` en `ACEPTADA` con SHAs/PRs/CI exactos, `P4-MNT-01` añadida, `P4-002`/`P4-007`/`P5-002` sin `PENDIENTE_P2-012` y `G3` anotado con `20261227000001` | P1 |

    business_rules:
      - id: "BR-01"
        rule: "Prohibido modificar public.oak_guard_registrations_update() o migraciones ya aplicadas."
        source: "AMB-P402-01"
      - id: "BR-02"
        rule: "En OAK, ORG_OWNER/ORG_MANAGER/ORG_VIEWER comparten platform_role = 'ATHLETE'; solo platform_role <> 'ATHLETE' (ADMIN), missing o deleted_at_utc IS NOT NULL se deniegan en la RPC."
        source: "initial_schema.sql#L173-L174 + oak-api.v1.json#L1312-L1313"
      - id: "BR-03"
        rule: "Sin DELETE interno ante duplicado DRAFT (respeto estricto de FKs ON DELETE RESTRICT)."
        source: "AMB-P402-01"

    non_functional_requirements:
      security:
        - "SECURITY DEFINER con search_path fijo, v_actor_id previo a claims, guardado/restauración estricta de request.jwt.claims incluso en EXCEPTION WHEN OTHERS, 0 withSystemBypassTx en athlete."
      privacy:
        - "0 PII real, document_type/document_number siempre NULL."
      accessibility:
        - "NO_APLICA (paquete de contratos, datos y gobernanza sin cambios de UI)."
      performance:
        - "Bloqueo granular FOR UPDATE en registration y FOR SHARE en event/org/modality/price_tier."
      reliability:
        - "Idempotencia cuando modalidad y tarifa activa no cambian; migración aditiva forward-only con rollback documentado."
      compatibility:
        - "Node 24.16.0, PGlite 0.5.16 (PG 18.6 WASM); re-verificación obligatoria en PostgreSQL real en staging/G6."

## 6. Dependencias y bloqueos

    dependencies:
      task_ids:
        - "P3-012 (ACEPTADA @ 64771190)"
        - "P5-001 (ACEPTADA @ a28151ea)"
        - "P4-001 (ACEPTADA @ 5819314a)"
      required_gates:
        - "G1, G2 y G3 requeridos antes de PEER_REVIEW/ACEPTADA"
      services:
        - "PGlite en memoria (PG real requerido en staging/G6)"
      data_contracts:
        - "oak-api.v1.json congelado (sin cambios)"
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
      level: "HIGH"
      categories:
        - "auth"
        - "data"
        - "migration"
        - "security"
      contains_pii: "yes"
      affects_authentication: "no"
      affects_authorization: "yes"
      affects_payments: "no"
      affects_capacity_or_registration: "yes"
      changes_api_contract: "no"
      changes_database: "yes"
      requires_migration: "yes"
      requires_feature_flag: "no"
      requires_rollback: "yes"
      worst_case: "Fuga de claims privilegiados tras error en RPC SECURITY DEFINER o bypass de precios/propiedad/unicidad de borradores."
      mitigations:
        - "Identidad resuelta antes de modificar claims; restauración en ruta normal y EXCEPTION WHEN OTHERS probada con SAVEPOINT."
        - "oak_guard_registrations_update() intacto; REVOKE de PUBLIC/anon/oak_app_runtime."
        - "Precios y reloj UTC resueltos exclusivamente en servidor dentro de la RPC."
        - "Rollback SQL documentado (DROP FUNCTION IF EXISTS public.oak_change_draft_modality(UUID, UUID);)."

## 8. Contrato de implementación

    implementation:
      proposed_approach: |
        Extraer allowlist pura de 55 municipios a shared/contracts, delegar desde athlete/domain y catalog/domain, añadir upsertAthleteProfileInTx parametrizado con flags booleanos para distinguir undefined vs null, e introducir la migración forward-only 20261227000001_draft_modality_rpc.sql.
      expected_files:
        create:
          - "src/shared/contracts/madrid-municipalities.ts"
          - "supabase/migrations/20261227000001_draft_modality_rpc.sql"
          - "tests/unit/madrid-municipalities.test.ts"
          - "tests/integration/draft-modality-rpc.test.ts"
          - "docs/agentic/packets/P4-MNT-01.md"
          - "docs/evidence/W04/P4-MNT-01/summary.md"
          - "docs/evidence/W04/P4-MNT-01/approvals.md"
          - "docs/evidence/W04/P4-MNT-01/commands.txt"
          - "docs/evidence/W04/P4-MNT-01/rollback.md"
        modify:
          - "src/modules/athlete/domain/athlete-profile.ts"
          - "src/modules/catalog/domain/catalog.ts"
          - "src/modules/athlete/infrastructure/athlete-repository.ts"
          - "src/modules/athlete/index.ts"
          - "tests/integration/db-schema-migrations.test.ts"
          - "tests/integration/rls-isolation.test.ts"
          - "docs/agentic/TASK_BOARD.md"
          - "docs/agentic/GATE_STATUS.md"
        delete:
          - "NINGUNO"
      public_interfaces:
        - "src/shared/contracts/madrid-municipalities.ts"
        - "upsertAthleteProfileInTx (src/modules/athlete/index.ts)"
        - "public.oak_change_draft_modality(UUID, UUID)"
      data_changes:
        - "Nueva función SQL public.oak_change_draft_modality(UUID, UUID); 0 cambios en tablas/columnas/políticas/triggers."
      migration_plan: |
        Forward-only aditiva (20261227000001). Compatible con código previo; sin backfill ni locks prolongados.
      feature_flag:
        name: "NO_APLICA"
        default: "NO_APLICA"
        removal_condition: "NO_APLICA"
      observability:
        logs:
          - "NO_APLICA (sin nuevos endpoints ni logs runtime; P4-002 registrará AuditLog en la TX llamadora)"
        metrics:
          - "NO_APLICA"
        traces:
          - "NO_APLICA"
        alerts:
          - "NO_APLICA"
      rollback_plan: |
        Ver docs/evidence/W04/P4-MNT-01/rollback.md (DROP FUNCTION IF EXISTS public.oak_change_draft_modality(UUID, UUID); + git revert <merge_sha>).
