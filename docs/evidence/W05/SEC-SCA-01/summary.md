# Resumen de evidencia — SEC-SCA-01 (Remediación SCA High: `ws` y `js-yaml`)

## 1. Alcance implementado

- **Rama:** `chore/sca-remediation` (creada desde `master @ cbb14c1ddc39836ec6718075b648c1677f6d8282`).
- **Owner:** `devops-release` · **Reviewer independiente:** `arquitecto-seguridad` (`PENDIENTE`) · **Release Guardian:** `release-guardian` (`PENDIENTE`).
- **Archivos modificados/creados (6 `allowed_paths`):**
  - `package.json` *(exclusivamente `pnpm.overrides`: +4 líneas exactas, preservando `eslint>cross-spawn: "7.1.2"`)*
  - `pnpm-lock.yaml` *(regenerado determinísticamente con `corepack pnpm install --no-frozen-lockfile`, +14/-10 líneas)*
  - `docs/agentic/packets/SEC-SCA-01.md` *(nuevo)*
  - `docs/evidence/W05/SEC-SCA-01/{summary.md,approvals.md,commands.txt}` *(nuevos)*

**`0` archivos tocados fuera de `allowed_paths`.** Sin cambios en `dependencies` (13), `devDependencies` (36), `scripts`, `engines`, `packageManager`, `type`, `src/**`, `supabase/**`, `tests/**`, `scripts/**`, `.github/**`, `.npmrc`, `docs/security/**` ni `docs/agentic/{TASK_BOARD,GATE_STATUS,DECISION_LOG}.md`.

## 2. Remediación verificada (`DoR 69465e59`)

Overrides exactos (`ADR-001 §2.1`, cero rangos flotantes):

```json
"pnpm": {
  "overrides": {
    "eslint>cross-spawn": "7.1.2",
    "puppeteer-core>ws": "8.23.4",
    "storybook>ws": "8.23.4",
    "@eslint/eslintrc>js-yaml": "4.3.3",
    "@secretlint/formatter>js-yaml": "4.3.3"
  }
}
```

### Vulnerabilidades `HIGH` eliminadas (`5 -> 0`)

| Advisory ID | GHSA                  | Paquete   | Rango vulnerable | Parche     | Delta                          |
| ----------- | --------------------- | --------- | ---------------- | ---------- | ------------------------------ |
| `1255200`   | `GHSA-rx28-c24h-x234` | `ws`      | `>=8.0.0 <8.23.2` | `>=8.23.2` | `8.23.0 -> 8.23.4` (`RESOLVED`) |
| `1255210`   | `GHSA-2xrw-5p2q-h55j` | `js-yaml` | `>=4.0.0 <4.3.3` | `>=4.3.3`  | `4.3.2 -> 4.3.3` (`RESOLVED`)  |
| `1255213`   | `GHSA-w7p6-25gg-jppr` | `ws`      | `>=8.0.0 <8.23.2` | `>=8.23.2` | `8.23.0 -> 8.23.4` (`RESOLVED`) |
| `1255226`   | `GHSA-8862-65x6-997w` | `ws`      | `>=8.0.0 <8.23.4` | `>=8.23.4` | `8.23.0 -> 8.23.4` (`RESOLVED`) |
| `1255230`   | `GHSA-25qv-j4h4-x525` | `ws`      | `>=8.0.0 <8.23.4` | `>=8.23.4` | `8.23.0 -> 8.23.4` (`RESOLVED`) |

### Árbol y resolución runtime confirmados

- `corepack pnpm why ws`: únicamente **`ws@8.23.4`** (`Found 1 version of ws`); `0` apariciones de `ws@8.23.0` y `2` de `ws@8.23.4` en `pnpm-lock.yaml`.
- `corepack pnpm why js-yaml`: **`js-yaml@4.3.3`** en `@eslint/eslintrc@3.3.7` y `@secretlint/formatter@14.0.1`, y **`js-yaml@5.5.0`** preservado en `@lhci/utils@0.16.1` y `rc-config-loader@4.2.0`; `0` apariciones de `js-yaml@4.3.2`, `2` de `js-yaml@4.3.3` y `2` de `js-yaml@5.5.0` en `pnpm-lock.yaml`.
- Resolución `createRequire` confirmada: `storybook->ws: 8.23.4`, `puppeteer-core->ws: 8.23.4`, `@eslint/eslintrc->js-yaml: 4.3.3`, `@secretlint/formatter->js-yaml: 4.3.3`, `rc-config-loader->js-yaml: 5.5.0`, `@lhci/utils->js-yaml: 5.5.0`.
- Smoke toolchain:
  - `corepack pnpm exec lhci --version`: `0.16.1` (`EXIT=0`).
  - `corepack pnpm exec storybook --version`: `EXIT=1` (`"pnpm" no se reconoce como un comando interno o externo`) porque `dispatcher.js` de `storybook@10.6.7` solo enruta `dev|build|index|ai|tools|skills` a `dist/bin/core.js` y delega cualquier otro subcomando (incluido `--version`) al ejecutable global `pnpm` (ausente en `PATH` Windows según `ADR-001 §1`). En su lugar, `corepack pnpm exec storybook build --help` ejecutó `dist/bin/core.js` limpiamente (`EXIT=0`).

## 3. Triaje de hallazgos remanentes `moderate`/`low` (seguimiento `P7-005` / `G5`)

Tras la remediación, `security:sca` reporta `high=0, critical=0, moderate=13, low=5` (`totalDependencies=1190`) y `pnpm audit --prod --audit-level=high` reporta `exit 0` (`moderate=7, low=4`, `totalDependencies=365`). Ninguno bloquea `--audit-level=high`:

| Severidad       | Módulo                           | GHSA (advisory)                | Versión / Ruta                                                                       | Alcance `--prod`      |
| --------------- | -------------------------------- | ------------------------------ | ------------------------------------------------------------------------------------ | --------------------- |
| `moderate` (x2) | `minimatch`                      | `GHSA-g3hv-75wg-m249` (`1244623`) | `9.0.9` (`@microsoft/eslint-plugin-sdl`), `10.2.6` (`@storybook/nextjs-vite`)         | devOnly               |
| `moderate` (x2) | `minimatch`                      | `GHSA-c859-jr93-m5j4` (`1251034`) | `9.0.9` (`@microsoft/eslint-plugin-sdl`), `10.2.6` (`@storybook/nextjs-vite`)         | devOnly               |
| `moderate`      | `glob`                           | `GHSA-qxr8-q827-836c` (`1250818`) | `13.0.7` (`@storybook/nextjs-vite`)                                                   | devOnly               |
| `moderate`      | `minimatch`                      | `GHSA-p9q2-3w37-w9wr` (`1255162`) | `11.0.9` (`@sentry/bundler-plugins>glob>minimatch`)                                   | Sí (`@sentry/nextjs`) |
| `moderate`      | `minimatch`                      | `GHSA-69rp-mmxg-f33g` (`1255223`) | `11.0.9` (`@sentry/bundler-plugins>glob>minimatch`)                                   | Sí (`@sentry/nextjs`) |
| `moderate`      | `minimatch`                      | `GHSA-x3pc-7mcg-p4r2` (`1255234`) | `11.0.9` (`@sentry/bundler-plugins>glob>minimatch`)                                   | Sí (`@sentry/nextjs`) |
| `moderate`      | `@isaacs/nonrecursive-glob-match` | `GHSA-69rp-mmxg-f33g` (`1255222`) | `1.1.0` (`@sentry/bundler-plugins>glob>minimatch`)                                    | Sí (`@sentry/nextjs`) |
| `moderate`      | `glob`                           | `GHSA-c2rc-mfgr-7g6v` (`1255205`) | `14.0.6` (`@sentry/bundler-plugins>glob`)                                             | Sí (`@sentry/nextjs`) |
| `moderate`      | `glob`                           | `GHSA-hp5p-9wvv-f553` (`1255209`) | `14.0.6` (`@sentry/bundler-plugins>glob`)                                             | Sí (`@sentry/nextjs`) |
| `moderate` (x2) | `glob`                           | `GHSA-ph72-6qx5-m2gq` (`1255212`) | `14.0.6` (`@sentry/bundler-plugins`), `13.0.7` (`@storybook/nextjs-vite`)             | Sí (`14.0.6`)         |
| `low`           | `minimatch`                      | `GHSA-3924-r96c-gp9w` (`1251593`) | `11.0.9` (`@sentry/bundler-plugins>glob>minimatch`)                                   | Sí (`@sentry/nextjs`) |
| `low`           | `minimatch`                      | `GHSA-49wm-jrhm-7jr8` (`1255206`) | `11.0.9` (`@sentry/bundler-plugins>glob>minimatch`)                                   | Sí (`@sentry/nextjs`) |
| `low`           | `minimatch`                      | `GHSA-2mvf-44v5-7m6v` (`1255207`) | `11.0.9` (`@sentry/bundler-plugins>glob>minimatch`)                                   | Sí (`@sentry/nextjs`) |
| `low` (x2)      | `glob`                           | `GHSA-w4g8-mp59-hhc3` (`1255221`) | `14.0.6` (`@sentry/bundler-plugins`), `13.0.7` (`@storybook/nextjs-vite`)             | Sí (`14.0.6`)         |

*Acción recomendada:* triajar e investigar actualizaciones compatibles de `@sentry/nextjs`, `@microsoft/eslint-plugin-sdl` y `@storybook/nextjs-vite` en `P7-005`/`G5` (evitando overrides mayores incompatibles fuera de alcance).

## 4. Resultados de la matriz de revalidación (`QUALITY_GATES.md §8`)

- `install --no-frozen-lockfile` / `install --frozen-lockfile`: `PASS` (`EXIT=0`, lockfile up to date)
- `security:sca`: `PASS (high=0, critical=0, moderate=13, low=5)` (`EXIT=0`)
- `pnpm audit --prod --audit-level=high`: `PASS (11 vulnerabilities found: 4 low | 7 moderate)` (`EXIT=0`)
- `format:check`: `PASS` (`EXIT=0`, re-ejecutado tras escribir `.md`)
- `lint` (`--max-warnings=0`): `PASS` (`files=359, errors=0, warnings=0`, `EXIT=0`)
- `typecheck`: `PASS` (`tsc --noEmit`, `EXIT=0`)
- `security:sast`: `PASS (6/6)` (`EXIT=0`)
- `security:secrets`: `PASS (findings=0, gitleaks=NOT_INSTALLED_IN_LOCAL_PATH)` (`EXIT=0`, re-ejecutado tras escribir `.md`)
- `build`: `PASS` (`Next.js 16.4.6 Turbopack`, `EXIT=0`)
- `test:coverage`: `PASS (45/45 files, 421/421 tests, 98.60% L / 95.40% B, skipped=0)` (`EXIT=0`)
- `test:contract`: `PASS (11/11)` (`EXIT=0`)
- `db:migrate:fresh` / `db:migrate:previous` / `db:seed:check` (`G3_DB_MODE=pglite-dev`, **`DEV_PRECHECK_ONLY (NO_CERTIFIES_G3_TCP)`**): `PASS` (`tables=17/17, forceRls=17/17, refErrors=0`, `EXIT=0`)
- `vitest run --project integration --no-file-parallelism`: `PASS (20/20 files, 92/92 tests, skipped=0)` (`EXIT=0`)
- `test:e2e:critical`: `PASS (26/26, flaky=0, skipped=0, engine=system-chrome)` (`EXIT=0`)
- `test:a11y`: `PASS (8/8, matrix=30/30, blockingCriticalSerious=0, engine=system-chrome)` (`EXIT=0`)

## 5. Rollback y estado

- **Rollback:** cerrar PR sin fusionar o ejecutar `git revert <merge_sha>` sobre `master` (sin cambios de esquema ni pérdida de datos).
- **Scripts diferidos fail-closed no ejecutados:** `test:e2e:full`, `test:e2e:flake`, `test:a11y:manual-check`, `security:dast`, `security:sbom`, `test:perf`, `test:load`, `deploy:*`, `test:smoke`, `ops:backup-restore-drill`, `ops:rollback-drill`.
- **Estado:** `DESARROLLO -> PEER_REVIEW` (PR sin autoaprobación ni merge; pendiente de revisión independiente por `arquitecto-seguridad` y veredicto de `release-guardian`).
