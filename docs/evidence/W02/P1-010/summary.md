# Evidencia de entrega P1-010 — Matriz Completa de Trazabilidad V1 y Comandos Canonicos

- **Tarea:** `P1-010` (_Instanciar matriz completa requisitos -> pruebas -> evidencias V1 y resolver comandos canonicos_)
- **Estado solicitado:** `PEER_REVIEW`
- **Owner:** `qa-e2e` · **Reviewer independiente:** `auditor-no-funcional` · **Guardian:** `release-guardian`
- **Rama:** `feat/p1-010-requirements-matrix` · **Base SHA:** `195596b76c9ce1d7bfa2dc91b83865f1d3093607`
- **Candidato:** Commit actual en rama `feat/p1-010-requirements-matrix` (`git rev-parse HEAD`, informado en handoff/PR sin pre-claim dentro de los archivos versionados)

---

## 1. Entregables producidos dentro de allowed_paths (6/6)

1. `docs/qa/REQUIREMENTS_TO_TESTS_MATRIX.md` — Matriz humana completa V1 en estado `DISENADO` con resolucion literal de los `30` comandos canonicos.
2. `docs/qa/requirements-traceability.v1.json` — Esquema JSON `1.0.0` legible por maquina enlazando `100 %` de los requisitos, contratos, casos negativos, fixtures, rutas `tests/...`, tareas productoras `P2..P8`, Gates `G1..G7` y disparadores de invalidacion por `commit_sha`.
3. `docs/agentic/packets/P1-010.md` — Paquete actualizado a `PEER_REVIEW` con informe de entrega §§12–13 honesto (sin pre-claims de CI/SHA).
4. `docs/evidence/W02/P1-010/summary.md` — Este resumen ejecutivo de trazabilidad.
5. `docs/evidence/W02/P1-010/commands.txt` — Comandos canonicos ejecutados y script verificador read-only Node/TSX reproducible.
6. `docs/evidence/W02/P1-010/approvals.md` — Registro de entrega `qa-e2e` y revisiones independientes pendientes (`auditor-no-funcional` y `release-guardian`).

---

## 2. Cobertura verificada en estado DISENADO (0 falsos PASS)

| Coleccion trazada                                                                    | Cobertura                                             | Estado producto (Fases 2–8)             |
| ------------------------------------------------------------------------------------ | ----------------------------------------------------- | --------------------------------------- |
| Criterios funcionales minimos (`AC-J01-01..AC-J08-04`)                               | `44/44`                                               | `DISENADO`                              |
| Requisitos no funcionales plantilla (`NFR-01..NFR-10`) + mapeo `Baseline NFR-01..09` | `10/10` (`9/9` baseline)                              | `DISENADO`                              |
| Pruebas negativas de seguridad (`NT-01..NT-17`, `TM-01..TM-17`)                      | `17/17`                                               | `DISENADO`                              |
| Casos limite contractuales (`CL-01..CL-28`)                                          | `28/28`                                               | `DISENADO`                              |
| Invariantes de dominio en 3 capas (`INV-01..INV-12`)                                 | `12/12`                                               | `DISENADO`                              |
| Operaciones API OpenAPI (`oak-api.v1.json`) incl. `400`/`422`/`429`                  | `56/56` `operationId`                                 | `DISENADO`                              |
| Eventos, comandos y alertas (`oak-events.v1.json`)                                   | `13/13` `eventId`                                     | `DISENADO`                              |
| Comandos canonicos `package.json` resueltos (`ADR-002`)                              | `30/30`                                               | Resueltos (`0` placeholders pendientes) |
| Exclusiones `D0` (`Out-of-Scope V1`, 15 items)                                       | `0` tests de producto (`15/15` vigiladas en negativo) | `DISENADO` (`TC-SCOPE-D0-EX-01`)        |
| Frontera `D1-01..D1-14`                                                              | `14/14`                                               | `PENDING USER VALIDATION` (`P1-012`)    |

---

## 3. Cobertura de hallazgos heredados y escenarios criticos obligatorios

- **`AC-J02-04` Favoritos + `SafeInternalReturnTo`:** Cubre redireccion `/entrar?returnTo=..` admitiendo ruta raiz exacta `"/"`, filtros canonicos `/explorar?...`, bloqueo de `open redirect` y doble clic idempotente (`TC-UNIT-RET-01`, `TC-INT-FAV-01`, `TC-E2E-DISC-01`).
- **`P1-008-OBS-01..03`:** Modela expresamente `Rama A` vs `Rama B LATE_SETTLEMENT_CONFLICT` (manteniendo `Payment FAILED` terminal inmutable y encolando `CMD-COMP-02` `REFUND_PENDING -> REFUND_INITIATED -> REFUNDED` fuera del enum cerrado `Payment.status`, con `AL-04` y `reconciled_from_payment_id`) y anonimizacion `BR-01` con `club_or_team = null` (`TC-UNIT-REG-SM-01`, `TC-INT-PAY-LATE-01`, `TC-INT-PROF-GDPR-01`).
- **`P1-009-REV-01` (`400`/`422`/`429`):** Trazado completo de `OakErrorEnvelope` y `Retry-After` en las operaciones declaradas en `oak-api.v1.json` (`TC-CTR-API-ERR-01`).
- **`P1-007 P2-02` y `P3-02` (objetivo `P2-007`/`P5-010`/`G4`–`G5`):** Casos especificos verificando `h1Count === 1` en `loading`/`delayed`/`error`/`offline` y `403` `ORG_VIEWER` en `/pro/.../comunicaciones` (`TC-UNIT-A11Y-H1-01`, `TC-A11Y-AXE-01`) y tabla HTML semantica equivalente en `/pro/.../analitica` (`TC-UNIT-A11Y-ANA-01`, `TC-A11Y-AXE-01`).
- **`blocked_by_D1_09`:** Validacion unitaria, contrato e integracion exigiendo `422 POLICY_LOCKED_BY_D1_09`, `documentType = null`, `documentNumber = null` y cero campos clinicos (`TC-UNIT-SCOPE-01`, `TC-UNIT-PROF-01`, `TC-INT-PROF-GDPR-01`, `TC-E2E-PROF-GDPR-01`).
- **`ORG_VIEWER` cero mutaciones y `/soporte` `ADMIN + MFA`:** Cobertura RBAC/RLS negativa total para `ORG_VIEWER` (`TC-INT-RLS-01`, `TC-E2E-PRO-01`) y aislamiento estricto de `/soporte` (`TC-UNIT-ADM-01`, `TC-INT-ADM-01`, `TC-E2E-SUP-01`).
- **Matriz `5` viewports x `3` navegadores y `0 %` flakes `3x`:** `TC-E2E-MAT-5X3-01` y `TC-E2E-FLAKE-3X-01` (`retries: 0`, `P8-001`).

---

## 4. Escalado de conflicto documental y rollback

1. **Conflicto escalado (`AGENTS.md`):** `TRACEABILITY_MATRIX_TEMPLATE.md` §3 define `NFR-01..NFR-10` mientras `REQUIREMENTS_BASELINE.md` §2 define `NFR-01..NFR-09`. La matriz conserva `NFR-01..NFR-10` y provee el mapeo 1:1 en `baselineNfrRefs` hacia `Baseline NFR-01..NFR-09` para decision del `release-guardian`.
2. **Rollback:** Revertir el commit de `feat/p1-010-requirements-matrix` (`git revert HEAD`) elimina sin efectos secundarios los 5 ficheros nuevos y devuelve `docs/agentic/packets/P1-010.md` a `READY`, sin impacto en codigo, esquema DB ni contratos.
