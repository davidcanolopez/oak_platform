# Registro de aprobaciones y gobernanza — P2-MNT-02

## 1. Separación de responsabilidades

| Rol | Agente | Estado | Alcance y regla aplicada |
| --- | --- | --- | --- |
| **Execution Owner** | `devops-release` | Completado (`PEER_REVIEW`) | Implementación de cierre CSRF `P2-004 P2` (`SEC-CTRL-12`) en `supabase-ssr-auth-gateway.ts`, soporte `--file` Node 24 (`P2-001-RG-P3-01`) en `scripts/ops/env-check.ts`, documentación en `docs/ops/ENVIRONMENTS_MATRIX.md`, pruebas en `tests/unit/{identity-auth,env}.test.ts`, paquete `P2-MNT-02.md` y evidencia `W03/P2-MNT-02`. **Prohibida la autoaprobación** conforme a `AGENTS.md` y `.agents/rules/oak-quality-gates.md`. |
| **Peer Reviewer independiente** | `arquitecto-seguridad` | `PENDIENTE` | Revisión técnica y de seguridad independiente (`!= devops-release`) de `assertSameOriginMutation` fail-closed, comportamiento `Sec-Fetch-Site`, compatibilidad `--file`/`--env-file` en Node 24 y cumplimiento estricto de `allowed_paths`. |
| **Release Guardian (G1/G2/G3)** | `release-guardian` | `PENDIENTE` | Verificación independiente en checkout limpio y veredicto `ACEPTADA` previo a fusión del PR. |

## 2. Verificación previa a transición `PEER_REVIEW -> QA -> ACEPTADA`

- [x] Diff acotado exclusivamente a los `9` `allowed_paths` de `P2-MNT-02` (sin tocar `supabase/**`, `src/components/**`, `src/app/api/**`, `src/shared/**`, `package.json`, `pnpm-lock.yaml`, `TASK_BOARD.md`, `GATE_STATUS.md` ni `sites/**`).
- [x] `format:check`, `lint --max-warnings=0`, `typecheck`, `test:unit`, `test:coverage` (diff `>= 90 %` en líneas y ramas; `100 %` en ramas nuevas de `assertSameOriginMutation`), `test:integration`, `build`, `security:secrets`, `19/19 MATCH` `sites/**` e higiene LF/sin BOM/`.invalid`/`assertNoBannedMockData()` en `PASS`.
- [ ] Revisión independiente aprobada por `arquitecto-seguridad`.
- [ ] PR CI en verde sobre el PR hacia `master` sin fusionar (incl. `gitleaks` v8.30.1).
- [ ] `Release Guardian` emite veredicto `ACEPTADA` para `P2-MNT-02`.
