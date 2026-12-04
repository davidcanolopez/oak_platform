# Evidencia de entrega P1-010 — Matriz Completa de Trazabilidad V1 y Comandos Canonicos (Ronda 2 PEER_REVIEW)

- **Tarea:** `P1-010` (_Instanciar matriz completa requisitos -> pruebas -> evidencias V1 y resolver comandos canonicos_)
- **Estado solicitado:** `PEER_REVIEW` (Ronda 2 tras correccion de hallazgos de Ronda 1 `87d5f034`: `P1-01`, `P1-02`, `P2-01`, `P2-02`, `P2-03`)
- **Owner:** `qa-e2e` · **Reviewer independiente:** `auditor-no-funcional` · **Guardian:** `release-guardian`
- **Rama:** `feat/p1-010-requirements-matrix` · **Base SHA:** `195596b76c9ce1d7bfa2dc91b83865f1d3093607`
- **PR:** https://github.com/davidcanolopez/oak_platform/pull/16 (sin fusionar; candidato Ronda 2 informado en handoff sin pre-claim)

---

## 1. Correcciones aplicadas en Ronda 2

1. **`[P1] P1-01` Prioridades `44/44` `AC-*` y escalado dual `AGENTS.md`:** Alineadas al `100 %` con `REQUIREMENTS_BASELINE.md`, `V1_SCOPE_AND_EXCLUSIONS.md` y `FUNCTIONAL_ACCEPTANCE_CRITERIA.md` (`AC-J03-05 = P1`, `AC-J04-03 = P1`, `AC-J05-03 = P0`, `0` diferencias en `44/44`). Escalados explicitamente al `release-guardian` tanto la numeracion dual `NFR-01..10` vs `Baseline NFR-01..09` como la discrepancia previa de `TRACEABILITY_MATRIX_TEMPLATE.md`.
2. **`[P1] P1-02` `x-oak-rbac` y `negativeScenarios` fieles (`56/56` API):** Extraccion directa de `x-oak-rbac` (`allowedRoles`, `deniedRoles`, `tenantScope`, `mfaRequired`, `rlsPolicy`, `rbacDiffs === 0`) desde `oak-api.v1.json`; eliminacion de respuestas genericas/inexistentes (`503`/`422 checklist` fuera de lugar), corrigiendo `processStripeWebhook` a `401 WEBHOOK_SIGNATURE_INVALID` (`AL-01`) y `getCurrentActorSession` con invariantes `200 Cache-Control: no-store`, `0` JWTs y `showProSwitcher = false` para `INVITED`/`REVOKED`.
3. **`[P2] P2-01` Integridad GFM en tablas Markdown:** Escapado `=CMD\\|calc` y cualquier pipe interno mediante `mdCell()` en `REQUIREMENTS_TO_TESTS_MATRIX.md`, con verificacion programatica uniforme de columnas en todas las tablas Markdown.
4. **`[P2] P2-02` Evidencia real capturada y `4` checks CI PR:** Salidas reales de comandos ejecutados antes del commit capturadas en `commands.txt`; `P1-010.md` §§12–13 actualizados sin textos genericos ni `3/3` sino `4` checks CI objetivo en PR (`3` jobs `CI Baseline` + `GitGuardian Security Checks`).
5. **`[P2] P2-03` Paridad `AC.testTypes -> TC-*`, `UAT` y `6/6` alertas `AL-01..AL-06`:** Todo `testType` de los `44/44` `AC-*` enlazado a su `TC-*` de capa equivalente (`AC-J02-02` con `integration`, `AC-J03-02` con `TC-A11Y-AXE-01`/`TC-A11Y-MAN-01`, `AC-J02-05` con `TC-UNIT-EVD-01` `component` y `TC-VIS-5X3-01` `visual`), `UAT` + protocolo `P6-006`/`P6-007`/`P8-002`/`P8-004` en `44/44` `AC-*`, y `6/6` alertas `AL-01..AL-06` individualizadas en `operationalAlerts` + `TC-OBS-AL-01..06` y §9.1.

---

## 2. Cobertura verificada en estado DISENADO (0 falsos PASS)

| Coleccion trazada                                                              | Cobertura                                             | Estado producto (Fases 2–8)             |
| ------------------------------------------------------------------------------ | ----------------------------------------------------- | --------------------------------------- |
| Criterios funcionales minimos (`AC-J01-01..AC-J08-04`)                         | `44/44` (`0` diffs prioridad, `44/44` con `UAT`)      | `DISENADO`                              |
| Requisitos no funcionales plantilla (`NFR-01..NFR-10`) + `Baseline NFR-01..09` | `10/10` (`9/9` baseline)                              | `DISENADO`                              |
| Pruebas negativas de seguridad (`NT-01..NT-17`, `TM-01..TM-17`)                | `17/17`                                               | `DISENADO`                              |
| Casos limite contractuales (`CL-01..CL-28`)                                    | `28/28`                                               | `DISENADO`                              |
| Invariantes de dominio en 3 capas (`INV-01..INV-12`)                           | `12/12`                                               | `DISENADO`                              |
| Operaciones API OpenAPI (`oak-api.v1.json`) + `x-oak-rbac`                     | `56/56` `operationId` (`rbacDiffs === 0`)             | `DISENADO`                              |
| Eventos, comandos y alertas (`oak-events.v1.json`) + `AL-01..AL-06`            | `13/13` `eventId` + `6/6` alertas individuales        | `DISENADO`                              |
| Comandos canonicos `package.json` resueltos (`ADR-002`)                        | `30/30`                                               | Resueltos (`0` placeholders pendientes) |
| Exclusiones `D0` (`Out-of-Scope V1`, 15 items)                                 | `0` tests de producto (`15/15` vigiladas en negativo) | `DISENADO` (`TC-SCOPE-D0-EX-01`)        |
| Frontera `D1-01..D1-14`                                                        | `14/14`                                               | `PENDING USER VALIDATION` (`P1-012`)    |

---

## 3. Escalado de conflictos documentales y rollback

1. **Conflicto 1 escalado (`AGENTS.md`):** `TRACEABILITY_MATRIX_TEMPLATE.md` §3 define `NFR-01..NFR-10` mientras `REQUIREMENTS_BASELINE.md` §2 define `NFR-01..NFR-09`. Se mantienen `NFR-01..NFR-10` con mapeo 1:1 en `baselineNfrRefs` para ratificacion del `release-guardian`.
2. **Conflicto 2 escalado (`AGENTS.md`):** `TRACEABILITY_MATRIX_TEMPLATE.md` (`P0-007`) listaba `AC-J03-05=P0`, `AC-J04-03=P0` y `AC-J05-03=P1`, en conflicto con `REQUIREMENTS_BASELINE.md`, `V1_SCOPE_AND_EXCLUSIONS.md` y `FUNCTIONAL_ACCEPTANCE_CRITERIA.md` (`AC-J03-05=P1`, `AC-J04-03=P1`, `AC-J05-03=P0`). Esta matriz sigue la fuente normativa superior y escala el ajuste al `release-guardian`.
3. **Bloqueador SCA heredado del baseline (`2026-12-04`):** `corepack pnpm run security:sca` falla (`exit=1`, `high=20, critical=1`) debido a `21` advisories publicados entre `2026-12-01` y `2026-12-04` sobre dependencias de desarrollo transitivas del `pnpm-lock.yaml` heredado de `master @ 195596b7` (`eslint > cross-spawn@7.0.6`, `@cyclonedx/cdxgen > tar@7.5.22`), archivo fuera de los `allowed_paths` de `P1-010`. Todos los demas controles locales (`prettier`, `format:check`, `lint`, `typecheck`, `test:unit`, `test:coverage` `100 %`, `build`, `security:secrets` y verificador Node/TSX Ronda 2) pasan con `exit=0`.
4. **Rollback:** Revertir el commit de `feat/p1-010-requirements-matrix` (`git revert HEAD`) limpia sin impacto los `6` `allowed_paths`, sin alterar `src/`, `package.json`, contratos ni `sites/**`.
