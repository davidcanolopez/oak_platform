# Paquete de trabajo P3-MNT-03

## 1. Cabecera exacta

    packet_version: "1.0"
    task_id: "P3-MNT-03"
    title: "Remediar 3 vulnerabilidades SCA HIGH en devDependency transitiva @cyclonedx/cdxgen>cheerio (parse5 y domutils)"
    type: "security"
    priority: "P0"
    status: "PEER_REVIEW"
    requested_by: "orquestador-oak"
    owner_agent: "devops-release"
    reviewer_agent: "auditor-no-funcional"
    guardian_agent: "release-guardian"
    created_at_utc: "2026-12-26T12:40:08Z"
    due_at_utc: "NO_APLICA"
    repository: "https://github.com/davidcanolopez/oak_platform"
    branch: "fix/p3-mnt-03-sca-cdxgen"
    base_branch: "master"
    base_sha: "81c12a5b121cc3f0cba0c609a4ea19a95b44819b"
    candidate_sha: "VER_GIT_REV_PARSE_HEAD (informado en handoff y PR; un commit no puede autoreferenciar su propio SHA)"

## 2. Objetivo y valor

    objective: |
      Restaurar `corepack pnpm run security:sca` a `PASS (exit=0, high=0, critical=0)` en `master @ 81c12a5b` eliminando las 3 vulnerabilidades `HIGH` recién reportadas en la devDependency transitiva `.>@cyclonedx/cdxgen>cheerio` (`GHSA-wp8c-jm64-5g84` en `parse5@7.3.0`, y `GHSA-42h4-gpjh-8xhf` + `GHSA-67qx-9g9r-35qr` en `domutils@3.2.2`), sin relajar reglas de auditoría, sin introducir overrides mayores incompatibles y sin modificar dependencias de runtime ni scripts.

    user_value: |
      Desbloquea el gate SCA (`high=0, critical=0`) en local y CI Linux, y reduce la superficie de dependencias transitivas no utilizadas (`1297 -> 1190` paquetes; `moderate 15 -> 5`) manteniendo intacto el stub fail-closed `security:sbom` (`exit 2`, `--phase P7-005`).

    user_story: |
      Como Release Guardian e ingeniero de plataforma de OAK, quiero resolver de forma honesta y compatible las 3 vulnerabilidades `HIGH` de `@cyclonedx/cdxgen>cheerio`, para mantener el pipeline de calidad y seguridad en `PASS` real sin suprimir alertas ni romper el árbol de dependencias.

    success_signal: |
      `corepack pnpm install --frozen-lockfile` exit `0`, `corepack pnpm run security:sca` devuelve `PASS (high=0, critical=0)`, `package.json` conserva `13/13` dependencias runtime y `0` rangos flotantes, todos los checks reabiertos según `QUALITY_GATES.md §8` terminan en `PASS`, y la PR hacia `master` supera `4/4` checks en GitHub Actions sin fusionarse.

## 3. Contexto y fuentes de verdad

    context:
      product_reference:
        - "docs/agentic/QUALITY_GATES.md (§2.2, §3, §5, §6 G1/G5 0 Critical/High, §8 invalidación automática por cambio de lockfile)"
        - "AGENTS.md (reapertura de gates afectados; nunca aprobar cambios propios ni relajar controles)"
      architecture_reference:
        - "docs/adr/ADR-001-stack-and-modular-monolith.md (§2.1 política anti-rangos flotantes y §2.2 catálogo — pendiente de actualización en P7-005 para herramienta SBOM)"
        - "docs/adr/ADR-002-canonical-commands-and-environments.md (§2.4 comando futuro `<SBOM>` / `P7-005`)"
      security_reference:
        - "scripts/security/run-sca.ts (--audit-level=high fail-closed, sin cambios)"
        - ".github/workflows/ci.yml (job SCA & Secret Scan (Gitleaks), sin cambios)"
        - "GHSA-wp8c-jm64-5g84 (CVE-2026-133245, parse5 >=7.0.0 <8.1.1, patched >=8.1.1, CVSS 7.5)"
        - "GHSA-42h4-gpjh-8xhf (CVE-2026-145165, domutils >=1.3.0 <=4.0.2, patched >=4.1.0, CVSS 7.5)"
        - "GHSA-67qx-9g9r-35qr (CVE-2026-145164, domutils >=2.8.0 <=4.0.2, patched >=4.1.0, CVSS 7.5)"
      api_data_reference:
        - "package.json y pnpm-lock.yaml en master @ 81c12a5b121cc3f0cba0c609a4ea19a95b44819b"
      related_decisions:
        - "D0 = APPROVED"
        - "D1 = APPROVED"
        - "Precedente P1-MNT-01 (overrides exactos compatibles para cross-spawn@7.1.2 y tar@8.1.2); aquí no existe parche compatible para cheerio 1.2.0 + domutils 4.x."

## 4. Alcance

    scope:
      in:
        - "Investigar versiones publicadas de `@cyclonedx/cdxgen`, `cheerio`, `parse5`, `domutils` y alternativas oficiales CycloneDX compatibles con `pnpm`."
        - "Retirar temporalmente `@cyclonedx/cdxgen` (`12.9.2`) de `devDependencies` y sus 2 `pnpm.overrides` huérfanos (`@cyclonedx/cdxgen>body-parser` y `@cyclonedx/cdxgen>tar`) en `package.json`, preservando `eslint>cross-spawn: \"7.1.2\"`, las 13 dependencias runtime y el stub fail-closed `security:sbom`."
        - "Regenerar determinísticamente `pnpm-lock.yaml` y validar `corepack pnpm install --frozen-lockfile`."
        - "Re-ejecutar la matriz exigida por `QUALITY_GATES.md §8`: `format:check`, `lint`, `typecheck`, `test:contract`, `security:sast`, `security:sca`, `security:secrets`, `test:unit`, `test:integration`, `build`, `test:a11y` y `test:e2e:critical`."
        - "Documentar el análisis de opciones, la evidencia y la nota de seguimiento para `P7-005` / `ADR-001` / `ADR-002` en `docs/agentic/packets/P3-MNT-03.md` y `docs/evidence/W04/P3-MNT-03/{summary.md,approvals.md,commands.txt}`."
      out:
        - "Modificar `scripts/security/run-sca.ts`, `.github/workflows/ci.yml` o cualquier umbral/auditoría (`high=0, critical=0`)."
        - "Modificar versiones de runtime (`dependencies`), scripts de `package.json` o forzar overrides mayores incompatibles (`domutils@4.x` bajo `cheerio@1.2.0`)."
        - "Editar `src/**`, `supabase/**`, `tests/**`, `docs/adr/**`, `docs/agentic/CONTRACT_FREEZE_V1.md` o `sites/**`."
      allowed_paths:
        - "package.json"
        - "pnpm-lock.yaml"
        - "docs/agentic/packets/P3-MNT-03.md"
        - "docs/evidence/W04/P3-MNT-03/summary.md"
        - "docs/evidence/W04/P3-MNT-03/approvals.md"
        - "docs/evidence/W04/P3-MNT-03/commands.txt"
      forbidden_paths:
        - "scripts/security/run-sca.ts"
        - ".github/workflows/ci.yml"
        - "src/**"
        - "supabase/**"
        - "tests/**"
        - "docs/adr/**"
        - "docs/agentic/CONTRACT_FREEZE_V1.md"
        - "sites/**"
      allowed_external_actions:
        - "Consultar metadatos npm mediante `corepack pnpm view` y `corepack pnpm audit`."
        - "Subir la rama `fix/p3-mnt-03-sca-cdxgen` y abrir PR hacia `master` (sin merge)."
      forbidden_external_actions:
        - "Fusionar la PR antes de revisión independiente y veredicto `ACEPTADA` de `release-guardian`."
        - "Relajar auditorías SCA o silenciar advisories sin remediación real."
        - "Desplegar a ningún entorno o usar datos reales."

## 5. Evaluación técnica de opciones

| Opción                                                                                                        | Resultado                                | Justificación verificada                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ------------------------------------------------------------------------------------------------------------- | ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Opción 1:** actualizar `@cyclonedx/cdxgen`                                                                  | **Descartada (sin parche upstream)**     | La última versión publicada (`latest`) en npm es `12.9.3` (tags `alpha`/`beta` anteriores en `12.1.0`), y `12.9.3` sigue fijando `cheerio: "1.2.0"` y `tar: "7.5.22"`. La última `cheerio` es `1.2.0`, que depende de `parse5: "^7.3.0"` y `domutils: "^3.2.2"`. `GHSA-42h4-gpjh-8xhf` advierte explícitamente que no existe parche para `domutils 3.x` y que `cheerio 1.2.0` **no funciona** con `domutils 4.x`; forzar override mayor rompería compatibilidad.                                               |
| **Opción 2a:** sustituir por `@cyclonedx/cyclonedx-npm@7.0.1`                                                 | **Descartada (incompatible con `pnpm`)** | `@cyclonedx/cyclonedx-npm` está diseñado exclusivamente para proyectos npm (`engines: { npm: ">=9", node: ">=20.18.0" }`), mientras OAK usa `pnpm@10.34.9` y `pnpm-lock.yaml` (sin `package-lock.json`). Los nombres `@cyclonedx/cyclonedx-pnpm`, `@cyclonedx/cyclonedx-node` y `@cyclonedx/cdxgen-cli` devuelven `404 Not Found` en npm.                                                                                                                                                                      |
| **Opción 2b (elegida):** retirar temporalmente `@cyclonedx/cdxgen` y sus 2 overrides huérfanos hasta `P7-005` | **Aplicada**                             | `package.json:33` (`security:sbom`) es actualmente un stub fail-closed (`exit 2`, `--phase P7-005`), y `git grep cdxgen` confirma `0` usos en `src/**`, `scripts/**`, `tests/**` y `.github/**`. Su retirada elimina `cheerio@1.2.0`, `parse5@7.3.0`, `domutils@3.2.2`, `body-parser@2.4.0` y `tar@8.1.2`, conserva `parse5@8.1.1` (parcheada, vía `jsdom@31.0.1`) y `eslint>cross-spawn: "7.1.2"`, y reduce la superficie transitiva en `-107` paquetes (`moderate: 15 -> 5`, `high: 3 -> 0`, `critical: 0`). |

### Nota de seguimiento obligatoria para `P7-005` (`ADR-001` / `ADR-002`)

Dado que `docs/adr/**` está fuera de `allowed_paths` en esta remediación acotada, queda registrada aquí la deuda documental/técnica para **`P7-005`**:

- `ADR-001 §2.2` (línea 79: `@cyclonedx/cdxgen@12.9.2`) y `ADR-002 §2.4` (línea 67: `<SBOM>`) deberán actualizarse al activar `security:sbom` en `P7-005` para fijar una herramienta CycloneDX limpia y compatible con `pnpm-lock.yaml`: bien `@cyclonedx/cdxgen` cuando publique versión sin `cheerio` vulnerable (`parse5 >= 8.1.1` y `domutils >= 4.1.0`), bien una alternativa externa fijada en CI (p. ej. Syft/Trivy con digest verificado).
- Hasta entonces, `security:sbom` permanece fail-closed (`exit 2`, `FAIL_CLOSED_NOT_IMPLEMENTED`).

## 6. Criterios de aceptación

| ID    | Dado                                                                     | Cuando                                                                                    | Entonces                                                                                                                                                                                                                                                | Prioridad |
| ----- | ------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------- |
| AC-01 | `master @ 81c12a5b` con 3 `HIGH` en `.>@cyclonedx/cdxgen>cheerio`        | Se retiran `@cyclonedx/cdxgen` y sus 2 overrides huérfanos y se regenera `pnpm-lock.yaml` | `corepack pnpm install --frozen-lockfile` sale `0` y `corepack pnpm run security:sca` devuelve `PASS (high=0, critical=0)`                                                                                                                              | P0        |
| AC-02 | `package.json` y `pnpm-lock.yaml` actualizados                           | Se inspeccionan dependencias, overrides y árbol `pnpm why`                                | `13/13` deps runtime idénticas, `0` rangos flotantes, `eslint>cross-spawn: "7.1.2"` intacto, `0` apariciones de `parse5@7.3.0`/`domutils@3.2.2`/`cheerio@1.2.0`/`@cyclonedx/cdxgen` en `pnpm-lock.yaml`, y `security:sbom` sigue fail-closed (`exit 2`) | P0        |
| AC-03 | Cambio en lockfile (`QUALITY_GATES.md §8`)                               | Se re-ejecutan los checks exigidos                                                        | `format:check`, `lint`, `typecheck`, `test:contract`, `security:sast`, `security:sca`, `security:secrets`, `test:unit`, `test:integration`, `build`, `test:a11y` (`25/25`) y `test:e2e:critical` (`14/14`) terminan en `PASS`                           | P0        |
| AC-04 | Rama `fix/p3-mnt-03-sca-cdxgen` con diff acotado a los 6 `allowed_paths` | Se abre PR hacia `master` (sin merge)                                                     | `gh pr checks <PR> --watch` alcanza `4/4 PASS` (incluido `SCA & Secret Scan (Gitleaks)` en Linux) y `approvals.md` permanece `PENDIENTE` sin autoaprobación                                                                                             | P0        |

## 7. Riesgo, impacto y rollback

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
      worst_case: "Pérdida temporal de la CLI local `cdxgen` no invocada hoy por ningún script, test ni workflow (`security:sbom` sigue fail-closed hasta `P7-005`)."
      mitigations:
        - "Nota de seguimiento explícita para reintroducir herramienta SBOM limpia en `P7-005` y actualizar `ADR-001 §2.2` / `ADR-002 §2.4`."
        - "Reapertura completa de los 12 checks exigidos en local + `4/4` checks remotos en CI Linux."

    rollback_plan: |
      Cerrar la PR sin fusionar y eliminar la rama `fix/p3-mnt-03-sca-cdxgen` (o `git revert <commit_sha>` vía PR si se fusionase). Revierte `package.json` y `pnpm-lock.yaml` al estado `81c12a5b` sin impacto en BD, contratos ni código de aplicación.

## 8. Informe de entrega del agente

    delivery_report:
      outcome: "DELIVERED_FOR_PEER_REVIEW"
      candidate_sha: "VER_GIT_REV_PARSE_HEAD (informado en handoff y PR)"
      files_created:
        - "docs/agentic/packets/P3-MNT-03.md"
        - "docs/evidence/W04/P3-MNT-03/summary.md"
        - "docs/evidence/W04/P3-MNT-03/approvals.md"
        - "docs/evidence/W04/P3-MNT-03/commands.txt"
      files_modified:
        - "package.json"
        - "pnpm-lock.yaml"
      files_deleted: []
      acceptance_criteria_met:
        - "AC-01: PASS — security:sca exit 0 (high=0, critical=0, moderate=5, low=1, 1190 deps) y --frozen-lockfile exit 0."
        - "AC-02: PASS — 13/13 runtime deps intactas, 36 devDeps, 1 override (eslint>cross-spawn: 7.1.2), 0 rangos flotantes, 0 coincidencias en pnpm-lock.yaml para parse5@7.3.0/domutils@3.2.2/cheerio@1.2.0/@cyclonedx/cdxgen/tar@8.1.2/body-parser@2.4.0, security:sbom exit 2."
        - "AC-03: PASS — lint, typecheck, test:contract (11/11), security:sast (6/6), security:sca, security:secrets (0 hallazgos), test:unit (17/17 archivos, 207/207), test:integration (6/6 archivos, 40/40), build (Next.js 16.4.6 Turbopack), test:a11y (8/8, matrix=25/25), test:e2e:critical (14/14) y format:check verificados antes del commit (ver commands.txt)."
        - "AC-04: EN_CURSO_POST_PUSH — PR abierta sin merge y verificada con gh pr checks --watch (resultado final reportado en handoff)."
      defects_found:
        - "Resueltas las 3 vulnerabilidades HIGH (GHSA-wp8c-jm64-5g84, GHSA-42h4-gpjh-8xhf, GHSA-67qx-9g9r-35qr); 0 defectos P0/P1 abiertos."
      residual_risks:
        - "Permanecen 5 hallazgos moderate en devDependencies transitivas (minimatch 9.0.9/10.2.6 y glob 13.0.7 bajo @microsoft/eslint-plugin-sdl y @storybook/nextjs-vite) y 1 hallazgo low (minimatch 11.0.9 GHSA-3924-r96c-gp9w; 1 low también en --prod), pendientes de triaje en P7-005/G5."
        - "ADR-001 §2.2 y ADR-002 §2.4 siguen listando @cyclonedx/cdxgen@12.9.2 hasta P7-005 (fuera de allowed_paths en esta tarea)."
        - "gitleaks no está instalado en PATH local Windows; se ejecuta de forma obligatoria en CI Linux."
      recommended_next_state: "PEER_REVIEW"

## 9. Checklist de Peer Reviewer y Release Guardian

- [ ] Peer Reviewer independiente (`auditor-no-funcional` != `devops-release`) revisa diff de los 6 `allowed_paths`, ausencia de rangos flotantes y justificación técnica de retirada temporal vs override incompatible.
- [ ] Release Guardian reproduce/verifica evidencia limpia, checks `4/4 PASS` en GitHub Linux y ausencia de defectos P0/P1.
- [ ] Veredicto `ACEPTADA` emitido por `release-guardian` antes de fusionar la PR.

## 10. Veredicto del Guardian

    guardian_verdict:
      task_id: "P3-MNT-03"
      candidate_sha: "PENDIENTE"
      evaluated_gates:
        - "G1/G5 SCA y reapertura QUALITY_GATES.md §8"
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
