# Registro de aprobaciones y gobernanza — P1-MNT-01

## 1. Separación de responsabilidades

| Rol                                  | Agente                 | Estado                     | Alcance y regla aplicada                                                                                                                                                                                                                                                    |
| ------------------------------------ | ---------------------- | -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Execution Owner**                  | `devops-release`       | Completado (`PEER_REVIEW`) | Implementación de `pnpm.overrides` exactos, regeneración de `pnpm-lock.yaml`, smoke runtime de `eslint`/`cdxgen`, revalidación de checks base y documentación de evidencias. **Prohibida la autoaprobación** conforme a `AGENTS.md` y `.agents/rules/oak-quality-gates.md`. |
| **Peer Reviewer independiente**      | `auditor-no-funcional` | `PENDIENTE`                | Revisión técnica independiente de diff (`6` `allowed_paths`), ausencia de rangos flotantes, reproducibilidad `--frozen-lockfile`, `security:sca` (`high=0, critical=0`), prueba real `cdxgen` con `tar@8.1.2`, checks base `9/9` y PR CI `4/4`.                             |
| **Release Guardian (Gate G0/G1/G5)** | `release-guardian`     | `PENDIENTE`                | Único rol autorizado para emitir veredicto `PASS` / `ACEPTADA` tras `PEER_REVIEW` independiente, reproducción limpia y `4/4` checks en PR CI antes de autorizar el merge y desbloquear la re-certificación de `P1-011` y `P1-010`.                                          |

## 2. Verificación previa a transición `PEER_REVIEW -> ACEPTADA`

- [x] Los cambios locales pertenecen exclusivamente a los `6` `allowed_paths` de `docs/agentic/packets/P1-MNT-01.md`.
- [x] `package.json` conserva intactas las `13` `dependencies`, `37` `devDependencies`, `packageManager`, `engines`, `scripts`, `.npmrc` y `.nvmrc`, con `0` rangos flotantes y `3` overrides exactos.
- [x] `docs/agentic/packets/P1-MNT-01.md` actualizado a `status: "PEER_REVIEW"` sin pre-claims de SHA ni CI y manteniendo §§14–16 abiertos.
- [ ] PR revisada por `auditor-no-funcional` (`PEER_REVIEW` independiente).
- [ ] `CI Baseline` (`3/3` jobs) y `GitGuardian` verificados en verde sobre la PR sin fusionar.
- [ ] `Release Guardian` emite veredicto `PASS` / `ACEPTADA` antes de fusionar la PR a `master`.
