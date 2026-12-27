# Registro de aprobaciones y gobernanza — P3-011

## 1. Separación de responsabilidades

| Rol | Agente | Estado | Notas y evidencia |
| --- | --- | --- | --- |
| **Owner / Autor UAT** | `analista-funcional` (`7033caa1`) | `ACEPTACION_FUNCIONAL_INTERNA: PASS` | Evaluación funcional interna de Fase 3 Discovery (`UAT-P3-01..UAT-P3-18`, `18/18 PASS`, `0` P0/P1/P2 abiertos) sobre `master @ 769477bf3e6a46f26ae658bc4d91db6fe6778975`. No aprueba su propio trabajo como Release Guardian. |
| **Materializador documental** | `documentacion-handoff` | `MATERIALIZADO` | Redacción y verificación cruzada de los 5 archivos en `allowed_paths` (`P3-011.md`, `uat-discovery.md`, `summary.md`, `approvals.md`, `commands.txt`) sobre `docs/p3-011-uat-discovery` desde `origin/master @ 769477bf`. Sin autoaprobación. |
| **Peer Reviewer independiente** | `orquestador-oak / auditor-no-funcional` | `PENDIENTE` | Revisión independiente (`!= analista-funcional` y `!= documentacion-handoff`) de la trazabilidad `UAT-P3-01..18`, observaciones `P3-011-OBS-01..08` y alcance estricto. |
| **Release Guardian** | `release-guardian` | `PENDIENTE` | Verificación independiente en checkout limpio y emisión formal de `PASS`/`ACEPTADA` previo a `P3-012` y fusión de la PR. |

## 2. Checklist de gobernanza previo a `ACEPTADA`

- [x] Rama `docs/p3-011-uat-discovery` parte exactamente de `origin/master` (`769477bf3e6a46f26ae658bc4d91db6fe6778975`).
- [x] Diff acotado exclusivamente a los `5` archivos de `allowed_paths` (`0` cambios en `src/**`, `tests/**`, `scripts/**`, `package.json`, `pnpm-lock.yaml`, `TASK_BOARD.md`, `GATE_STATUS.md`, `CONTRACT_FREEZE_V1.md` ni `sites/**`).
- [x] Matriz `UAT-P3-01..UAT-P3-18` (`18/18 PASS`) verificada contra los archivos reales de `master @ 769477bf` y las evidencias enlazadas.
- [x] Observaciones `P3` no bloqueantes diferidas registradas (`AUD-04..13`, `OBS-P3-009-01/02`, `P3-011-OBS-01..08`).
- [x] `0` firmas falsas y `0` pre-claims `ACEPTADA`.
- [ ] Revisión independiente de `orquestador-oak / auditor-no-funcional` (`PENDIENTE`).
- [ ] Veredicto formal `ACEPTADA` de `release-guardian` (`PENDIENTE`).
- [ ] Sincronización de `docs/agentic/TASK_BOARD.md` y `docs/agentic/GATE_STATUS.md` (diferida a `P3-012`).
