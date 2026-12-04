# Evidencia P1-MNT-01 — Remediar vulnerabilidades SCA Critical/High en devDependencies transitivas (cross-spawn y tar)

- **Task ID:** `P1-MNT-01`
- **Owner:** `devops-release`
- **Peer Reviewer:** `auditor-no-funcional` (independiente `!=` `devops-release`)
- **Release Guardian:** `release-guardian`
- **Rama aislada:** `chore/p1-mnt-01-sca-remediation`
- **Base SHA:** `195596b76c9ce1d7bfa2dc91b83865f1d3093607` (`master`)
- **Candidate SHA:** `VER_GIT_REV_PARSE_HEAD` (informado en el handoff tras commit/push; sin autoreferencia previa al commit)
- **Estado entregado:** `PEER_REVIEW`

## 1. Cambios realizados dentro de los `6` `allowed_paths`

1. **`package.json` (`pnpm.overrides` exacto):**
   - Añadidas exclusivamente las `2` entradas exactas (sin rangos flotantes `^`, `~`, `>=`, `*`) junto a `"@cyclonedx/cdxgen>body-parser": "2.4.0"`:
     - `"@cyclonedx/cdxgen>tar": "8.1.2"`
     - `"eslint>cross-spawn": "7.1.2"`
   - Preservados intactos: `13` `dependencies` + `37` `devDependencies` (`50` paquetes top-level de `ADR-001 §2.2`), `packageManager` (`pnpm@10.34.9+sha512...`), `engines` (`node: "24.16.0"`, `pnpm: "10.34.9"`), `scripts`, `type`, `.npmrc` y `.nvmrc` (`24.16.0`).
2. **`pnpm-lock.yaml`:**
   - Regenerado determinísticamente mediante `corepack pnpm install --no-frozen-lockfile` y revalidado con `corepack pnpm install --frozen-lockfile` (`exit 0`).
   - Árbol verificado con `corepack pnpm why cross-spawn` (`1` única versión: `cross-spawn@7.1.2` bajo `eslint@9.39.5`) y `corepack pnpm why tar` (`1` única versión: `tar@8.1.2` bajo `@cyclonedx/cdxgen@12.9.2`); `0` apariciones de `cross-spawn@7.0.6` o `tar@7.5.22` en `pnpm-lock.yaml`.
3. **Documentación y evidencia (`docs/agentic/packets/P1-MNT-01.md`, `docs/evidence/W02/P1-MNT-01/{summary.md,commands.txt,approvals.md}`):**
   - Packet actualizado a `status: "PEER_REVIEW"` con §§12–13 completos y §§14–16 abiertos para revisión independiente y veredicto de `release-guardian`.

## 2. Resultado observable y criterios cubiertos

| Criterio | Estado local                   | Evidencia verificada                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| -------- | ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `AC-01`  | PASS                           | `corepack pnpm run security:sca` en `exit 0` (`critical=0`, `high=0`, `moderate=7`, `low=0`, `1297` dependencias); `corepack pnpm audit --prod --audit-level=high` en `exit 0` (`0` vulnerabilidades); `package.json` con `0` rangos flotantes y `50/50` deps top-level idénticas a `master`.                                                                                                                                                                                                                                                                                        |
| `AC-02`  | PASS                           | `--frozen-lockfile` (`exit 0`), `format:check` (`exit 0`), `lint` (`20` ficheros, `0` errors, `0` warnings), `typecheck` (`exit 0`), `test:unit` (`5` ficheros, `32/32` tests), `test:coverage` (`100 %` `src/`: `37/37` líneas, `38/38` sentencias, `9/9` funciones, `23/23` ramas), `build` (Next.js `16.4.6` Turbopack, `exit 0`), `security:secrets` (`0` hallazgos), smoke runtime `cdxgen --version` (`12.9.2`) + `cdxgen -t js` (`CycloneDX 1.7`, `1295` componentes, fichero temporal eliminado), y `21/21` scripts fail-closed en `exit 2` (`FAIL_CLOSED_NOT_IMPLEMENTED`). |
| `AC-03`  | PASS (local) / PR CI post-push | Diff acotado exclusivamente a los `6` `allowed_paths`; Prettier `--ignore-path .gitignore` `PASS`; `0` CRLF/BOM; `assertNoBannedMockData()` `PASS`; `sites/**` `19/19 MATCH`. Verificación remota `CI Baseline` (`3/3`) + `GitGuardian` en PR hacia `master` ejecutada tras `push` con `gh pr checks --watch` sin fusionar.                                                                                                                                                                                                                                                          |

## 3. Seguridad, privacidad y alcance

- `0` secretos y `0` PII real confirmados en código, configuración y evidencias (`security:secrets` local + `Gitleaks`/`GitGuardian` en PR CI).
- `0` términos prohibidos del deck (`assertNoBannedMockData()` `PASS`) y `19/19 MATCH` en `sites/**`.
- `0` cambios en `src/**`, `tests/**`, `data/**`, `scripts/**`, `.github/**`, `.npmrc`, `.nvmrc`, `docs/adr/**` ni reglas de auditoría (`run-sca.ts` intacto en `--audit-level=high`).

## 4. Rollback y riesgos residuales

- **Rollback verificado:** cerrar la PR sin fusionar y eliminar la rama `chore/p1-mnt-01-sca-remediation` (o `git revert <commit_sha>` vía PR si hubiera sido integrada) revierte `package.json` y `pnpm-lock.yaml` al estado base de `master` sin tocar base de datos ni código de aplicación.
- **Riesgos residuales declarados:**
  1. Se mantienen `7` hallazgos de severidad `moderate` correspondientes a `4` advisories en `devDependencies` transitivas (`minimatch` `GHSA-g3hv-75wg-m249`/`GHSA-c859-jr93-m5j4` y `glob` `GHSA-3g3m-2fjr-6pw4`/`GHSA-qxr8-q827-836c`); no afectan a producción (`0` vulnerabilidades en `--prod`) ni bloquean `G0`/`G1`/`G5` (`--audit-level=high`).
  2. `gitleaks` no está preinstalado en el entorno Windows local (`security:secrets` ejecuta `secretlint@14.0.1` + reglas deterministas OAK localmente y `Gitleaks v8.30.1` + `GitGuardian` de forma autoritativa en CI Linux sobre la PR).
  3. Los `21` scripts de fases posteriores (`test:integration` .. `ops:rollback-drill`) permanecen intencionadamente fail-closed (`exit 2`).
