# Registro de aprobaciones y gobernanza — SEC-SCA-01

## 1. Separación de responsabilidades

| Rol | Agente | Estado | Alcance y regla aplicada |
| --- | --- | --- | --- |
| **Execution Owner** | `devops-release` | Entregado (`PEER_REVIEW` — `2026-12-31`) | Aplicación de 4 overrides exactos en `package.json` (`pnpm.overrides`), regeneración determinista de `pnpm-lock.yaml`, revalidación completa según `QUALITY_GATES.md §8`, paquete `SEC-SCA-01.md` y evidencia `W05/SEC-SCA-01`. **Prohibida la autoaprobación.** |
| **Peer Reviewer independiente** | `arquitecto-seguridad` | `PENDIENTE` | Revisión independiente (`!= devops-release`) del diff acotado a `allowed_paths`, ausencia de rangos flotantes (`ADR-001 §2.1`), preservación de `js-yaml@5.5.0`, integridad de `scripts/security/run-sca.ts` y triaje de `moderate`/`low` remanentes. |
| **Release Guardian** | `release-guardian` | `PENDIENTE` | Verificación independiente sobre PR y CI Linux (incluyendo `Gitleaks` obligatorio) y veredicto `ACEPTADA` previo a fusión. |

## 2. Verificación previa a transición `DESARROLLO -> PEER_REVIEW -> QA -> ACEPTADA`

- [x] Rama `chore/sca-remediation` creada desde `master @ cbb14c1ddc39836ec6718075b648c1677f6d8282`.
- [x] Diff estrictamente acotado a los `6` `allowed_paths` (`0` archivos prohibidos).
- [x] `package.json` conserva `13/13` `dependencies`, `36/36` `devDependencies`, `scripts`, `engines`, `packageManager` y `type` idénticos a `cbb14c1d` con `0` rangos flotantes.
- [x] `security:sca` (`high=0, critical=0`), `pnpm audit --prod --audit-level=high`, `format:check`, `lint`, `typecheck`, `security:sast` (`6/6`), `security:secrets` (`0` hallazgos), `build`, `test:coverage` (`45/45`, `421/421`), `test:contract` (`11/11`), DB `pglite-dev` (`DEV_PRECHECK_ONLY (NO_CERTIFIES_G3_TCP)`), `integration` (`20/20`, `92/92`), `test:e2e:critical` (`26/26`) y `test:a11y` (`8/8`) en verde (`EXIT=0`).
- [ ] Checks de CI en GitHub Actions sobre PR abierta hacia `master` (sin fusionar).
- [ ] Revisión independiente aprobada por `arquitecto-seguridad`.
- [ ] `Release Guardian` emite veredicto `ACEPTADA` para `SEC-SCA-01`.
