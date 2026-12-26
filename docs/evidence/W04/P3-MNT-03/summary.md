# Resumen de evidencia — P3-MNT-03 (Remediación SCA `@cyclonedx/cdxgen>cheerio`)

- **Task ID:** `P3-MNT-03`
- **Owner:** `devops-release` · **Peer Reviewer:** `auditor-no-funcional` (`PENDIENTE`) · **Release Guardian:** `release-guardian` (`PENDIENTE`)
- **Rama:** `fix/p3-mnt-03-sca-cdxgen` creada desde `origin/master` (`81c12a5b121cc3f0cba0c609a4ea19a95b44819b`)
- **Candidate SHA:** `VER_GIT_REV_PARSE_HEAD` (informado en handoff y PR; un commit no puede autoreferenciar su propio SHA)
- **Estado entregado:** `PEER_REVIEW`

## 1. Causa raíz y decisión técnica

En `master @ 81c12a5b`, `corepack pnpm audit --audit-level=high --json` falló (`exit 1`) con **3 vulnerabilidades `HIGH`** (`0 critical`, `15 moderate`, `1 low`, `1297` dependencias), todas bajo la devDependency transitiva `.>@cyclonedx/cdxgen>cheerio`:

1. `GHSA-wp8c-jm64-5g84` (`CVE-2026-133245`, `CVSS 7.5`, `CWE-248`): `parse5@7.3.0` (`>=7.0.0 <8.1.1`, parche `>=8.1.1`).
2. `GHSA-42h4-gpjh-8xhf` (`CVE-2026-145165`, `CVSS 7.5`, `CWE-407`): `domutils@3.2.2` (`>=1.3.0 <=4.0.2`, parche `>=4.1.0`). El propio advisory indica que **no existe parche para `domutils 3.x`** y que **`cheerio 1.2.0` no funciona con `domutils 4`**.
3. `GHSA-67qx-9g9r-35qr` (`CVE-2026-145164`, `CVSS 7.5`, `CWE-770`): `domutils@3.2.2` (`>=2.8.0 <=4.0.2`, parche `>=4.1.0`).

**Opciones evaluadas:**

- **Opción 1 (descartada):** `@cyclonedx/cdxgen` `latest` es `12.9.3` (sin tags `alpha`/`beta` superiores a `12.1.0`) y mantiene `cheerio: "1.2.0"` y `tar: "7.5.22"`. `cheerio` `latest` es `1.2.0` (`parse5: "^7.3.0"`, `domutils: "^3.2.2"`). No existe actualización ni override mayor compatible.
- **Opción 2a (descartada):** `@cyclonedx/cyclonedx-npm@7.0.1` está orientado a npm (`npm >= 9`), no a `pnpm-lock.yaml`; `@cyclonedx/cyclonedx-pnpm`, `@cyclonedx/cyclonedx-node` y `@cyclonedx/cdxgen-cli` devuelven `404` en el registro npm.
- **Opción 2b (aplicada):** `package.json:33` (`security:sbom`) es hoy un stub fail-closed (`--phase P7-005`, `exit 2`) y ningún archivo de `src/**`, `scripts/**`, `tests/**` ni `.github/**` importa o invoca `@cyclonedx/cdxgen`. Se retiran `@cyclonedx/cdxgen` (`12.9.2`) y sus 2 overrides huérfanos (`@cyclonedx/cdxgen>body-parser: "2.4.0"` y `@cyclonedx/cdxgen>tar: "8.1.2"`) de `package.json`, manteniendo `"eslint>cross-spawn": "7.1.2"`, las `13` dependencias runtime intactas y `security:sbom` fail-closed.

**Nota para `P7-005`:** actualizar `docs/adr/ADR-001-stack-and-modular-monolith.md` §2.2 y `docs/adr/ADR-002-canonical-commands-and-environments.md` §2.4 (fuera de `allowed_paths` aquí) al activar `security:sbom` con una herramienta CycloneDX limpia compatible con `pnpm-lock.yaml`.

## 2. Resultado observable (antes vs después)

| Métrica                                                                          | `master @ 81c12a5b`  | `fix/p3-mnt-03-sca-cdxgen`                                                          |
| -------------------------------------------------------------------------------- | -------------------- | ----------------------------------------------------------------------------------- |
| `security:sca`                                                                   | `FAIL (exit=1)`      | **`PASS (exit=0)`**                                                                 |
| `critical` / `high`                                                              | `0` / **`3`**        | **`0` / `0`**                                                                       |
| `moderate` / `low`                                                               | `15` / `1`           | **`5` / `1`**                                                                       |
| `totalDependencies`                                                              | `1297`               | **`1190` (`-107`)**                                                                 |
| `pnpm-lock.yaml` diff                                                            | baseline             | `+7 / -951` líneas (`optional: true` en `fast-uri`, `json-schema-traverse`, `yaml`) |
| `parse5` en árbol                                                                | `7.3.0` + `8.1.1`    | Solo **`8.1.1`** (vía `jsdom@31.0.1`)                                               |
| `domutils` / `cheerio` / `@cyclonedx/cdxgen` / `tar@8.1.2` / `body-parser@2.4.0` | presentes            | **`0` apariciones** en `pnpm-lock.yaml`                                             |
| `dependencies` runtime / rangos flotantes                                        | `13` / `0`           | **`13` / `0`** (idénticas)                                                          |
| `security:sbom`                                                                  | `exit 2` fail-closed | **`exit 2` fail-closed** (intacto)                                                  |

## 3. Verificación reproducible (`QUALITY_GATES.md §8`)

Ver detalle completo en `commands.txt`:

- `corepack pnpm install --frozen-lockfile`: `PASS` (`exit 0`, lockfile up to date)
- `corepack pnpm run security:sca`: `PASS` (`[SCA] PASS (high=0, critical=0, moderate=5, low=1) -> reports/security/sca-audit.json`)
- `corepack pnpm audit --prod --audit-level=high`: `PASS` (`exit 0`, `1 low`)
- `corepack pnpm run security:sbom`: `PASS` fail-closed (`exit 2`, `FAIL_CLOSED_NOT_IMPLEMENTED`)
- `corepack pnpm run format:check`: `PASS` (revalidado tras crear documentación)
- `corepack pnpm run lint`: `PASS` (`0` errors, `0` warnings)
- `corepack pnpm run typecheck`: `PASS` (`exit 0`)
- `corepack pnpm run test:contract`: `PASS (11/11)`
- `corepack pnpm run security:sast`: `PASS (6/6)` (`ESLint exit=0 files=173 errors=0 warnings=0`)
- `corepack pnpm run security:secrets`: `PASS` (revalidado tras crear documentación; `gitleaks=NOT_INSTALLED_IN_LOCAL_PATH` en Windows)
- `corepack pnpm run test:unit`: `PASS` (`17/17` suites, `207/207` tests, `0` failures, `0` errors)
- `corepack pnpm run test:integration`: `PASS` (`6/6` archivos, `40/40` tests, `0` failures, `0` errors, sin contención WASM)
- `corepack pnpm run build`: `PASS` (`Next.js 16.4.6 Turbopack`)
- `corepack pnpm run test:a11y`: `PASS` (`tests=8 matrix=25/25 blockingCriticalSerious=0 engine=system-chrome`)
- `corepack pnpm run test:e2e:critical`: `PASS` (`expected=14 unexpected=0 flaky=0 skipped=0 engine=system-chrome`)

## 4. Riesgos residuales, rollback y limitaciones

- **Hallazgos no bloqueantes restantes (`--audit-level=high`):** `5` `moderate` en devDependencies (`minimatch@9.0.9`, `minimatch@10.2.6`, `glob@13.0.7`: `GHSA-g3hv-75wg-m249`, `GHSA-qxr8-q827-836c`, `GHSA-c859-jr93-m5j4`) y `1` `low` (`minimatch@11.0.9`: `GHSA-3924-r96c-gp9w`; también `1 low` en `--prod`), pendientes de triaje en `P7-005`/`G5`.
- **Limitaciones de entorno local:** `gitleaks` no está en `PATH` local Windows (se ejecuta de forma obligatoria en CI Linux en la PR).
- **Rollback:** cerrar la PR sin fusionar o ejecutar `git revert <commit_sha>` vía PR; `0` impacto en BD, contratos o runtime.
- **Sin cambios prohibidos:** `0` modificaciones en `scripts/security/run-sca.ts`, `.github/workflows/ci.yml`, `src/**`, `supabase/**`, `tests/**`, `docs/adr/**`, `CONTRACT_FREEZE_V1` ni `sites/**`.
