# Registro de aprobaciones y gobernanza — P3-MNT-03

## 1. Separación de responsabilidades

| Rol                             | Agente                 | Estado                     | Alcance y regla aplicada                                                                                                                                                                                                                                                                                              |
| ------------------------------- | ---------------------- | -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Execution Owner**             | `devops-release`       | Completado (`PEER_REVIEW`) | Diagnóstico de los 3 advisories `HIGH` en `.>@cyclonedx/cdxgen>cheerio`, evaluación de opciones, retirada temporal de `@cyclonedx/cdxgen` y sus 2 overrides huérfanos, regeneración de `pnpm-lock.yaml`, reapertura de checks `QUALITY_GATES.md §8` y evidencias en `W04/P3-MNT-03`. **Prohibida la autoaprobación**. |
| **Peer Reviewer independiente** | `auditor-no-funcional` | `PENDIENTE`                | Revisión independiente (`!= devops-release`) del diff de los 6 `allowed_paths`, ausencia de rangos flotantes, conservación de `13/13` deps runtime, `security:sca` (`high=0, critical=0`), nota `P7-005` y checks CI `4/4`.                                                                                           |
| **Release Guardian**            | `release-guardian`     | `PENDIENTE`                | Único rol autorizado para emitir veredicto `ACEPTADA` / `PASS` sobre la PR hacia `master` antes del merge.                                                                                                                                                                                                            |

## 2. Verificación previa a `ACEPTADA`

- [x] Rama `fix/p3-mnt-03-sca-cdxgen` verificada exactamente desde `origin/master` (`81c12a5b121cc3f0cba0c609a4ea19a95b44819b`).
- [x] Diff acotado exclusivamente a los 6 `allowed_paths` (`package.json`, `pnpm-lock.yaml`, `docs/agentic/packets/P3-MNT-03.md`, `docs/evidence/W04/P3-MNT-03/{summary.md,approvals.md,commands.txt}`).
- [x] `scripts/security/run-sca.ts`, `.github/workflows/ci.yml`, `src/**`, `supabase/**`, `tests/**`, `docs/adr/**`, `CONTRACT_FREEZE_V1` y `sites/**` intactos.
- [x] `corepack pnpm install --frozen-lockfile`, `security:sca` (`high=0, critical=0`) y reapertura local completa en `PASS`.
- [ ] Peer review independiente aprobado por `auditor-no-funcional`.
- [ ] `gh pr checks <PR> --watch` en `4/4 PASS` (incluido `SCA & Secret Scan (Gitleaks)` en Linux) sin fusionar.
- [ ] `Release Guardian` emite veredicto `ACEPTADA` para `P3-MNT-03`.
