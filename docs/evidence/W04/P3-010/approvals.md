# Registro de aprobaciones y gobernanza — P3-010

## 1. Separación de responsabilidades

| Rol | Agente | Estado | Alcance y regla aplicada |
| --- | --- | --- | --- |
| **Execution Owner (Auditor UX/Marca)** | `ux-brand` | `FAIL` (auditoría emitida — `3` defectos `P1` abiertos) | Auditoría independiente visual, responsive, accesibilidad y copy sobre `master @ 3937e3af9d763f5b99a3e5c2cf4d476551` sin editar `src/**`, `tests/**`, `scripts/**`, `CONTRACT_FREEZE_V1` ni `sites/**`. **Prohibida la autoaprobación**. |
| **Peer Reviewer independiente** | `qa-e2e` | `PENDIENTE` | Validación independiente de hallazgos `AUD-01..AUD-03` (`P1`) y `AUD-04..AUD-13` (`P3`) y de la remediación posterior por `frontend`. |
| **Release Guardian** | `release-guardian` | `PENDIENTE` | Confirmación de bloqueo por `AUD-01..AUD-03` (`FAIL`), seguimiento de remediación y cierre posterior de gate cuando `0` P0/P1 queden abiertos. |

## 2. Checklist de verificación previo a `ACEPTADA`

- [x] Rama `feat/p3-010-visual-copy-audit` verificada exactamente en `origin/master` (`3937e3af9d763f5b99a3e5c2cf4d476551`).
- [x] Diff acotado exclusivamente a `allowed_paths` (`0` cambios en `src/**`, `tests/**`, `scripts/**`, `CONTRACT_FREEZE_V1` ni `sites/**`).
- [x] Checks de respaldo ejecutados en worktree limpio (`lint=0`, `build=0`, `test:a11y=0` `25/25`, diagnóstico Chromium `system-chrome` solo lectura).
- [x] Defectos `P1` reales (`AUD-01`, `AUD-02`, `AUD-03`) documentados con archivo, línea exacta y medición matemática/viva sin corregirlos en `src/**`.
- [ ] Revisión independiente completada por `qa-e2e`.
- [ ] Remediación de `AUD-01..AUD-03` implementada por `frontend` en PR aparte y re-auditada.
- [ ] `Release Guardian` emite veredicto para `P3-010`.