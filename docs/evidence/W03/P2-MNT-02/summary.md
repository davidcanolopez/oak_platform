# Resumen de entrega — P2-MNT-02

- **Paquete:** `P2-MNT-02` (_Cierre backend CSRF `P2-004 P2` / `SEC-CTRL-12` + `P2-001-RG-P3-01` `env-check.ts`_)
- **Rama aislada:** `feat/p2-mnt-02-csrf-envcheck-closure` (desde `master @ 1b2b32895c47f5dce2245ed7d0ca8ea608bba145`)
- **Owner:** `devops-release`
- **Reviewer independiente:** `arquitecto-seguridad` (`PENDIENTE`)
- **Release Guardian:** `PENDIENTE` (sin autoaprobación ni fusión)
- **Estado entregado:** `PEER_REVIEW`

## 1. Cambios implementados

| # | Archivo | Tipo | Resumen |
| --: | --- | --- | --- |
| 1 | [`src/modules/identity/infrastructure/supabase-ssr-auth-gateway.ts`](../../../src/modules/identity/infrastructure/supabase-ssr-auth-gateway.ts) | Modificado | En `assertSameOriginMutation`: rechaza cualquier cabecera `Sec-Fetch-Site` presente distinta de `"same-origin"` (`cross-site`, `same-site`, `none`, vacía); retorna tras validar `Referer` válido; y en entornos desplegados (`!isLocalOrTest`) falla cerrado (`forbiddenOriginError()`) si faltan `Origin` y `Referer` sin `Sec-Fetch-Site: same-origin`. |
| 2 | [`scripts/ops/env-check.ts`](../../../scripts/ops/env-check.ts) | Modificado | Soporta `--file=<path>` y `--file <path>` junto a `--env-file=<path>` / `--env-file <path>` para evitar colisión con la intercepción de `--env-file` en Node 24 CLI; rechaza combinaciones/duplicados; añade guarda `isDirectCliRun()` y `runCli()` exportados para importación segura en tests unitarios. |
| 3 | [`docs/ops/ENVIRONMENTS_MATRIX.md`](../../../docs/ops/ENVIRONMENTS_MATRIX.md) | Modificado | Documenta `--file=<path>` / `--file <path>` como bandera recomendada en Node 24, alias `--env-file`, rechazo de banderas combinadas y cierre `P2-MNT-02` en §4.1–§4.2. |
| 4 | [`tests/unit/identity-auth.test.ts`](../../../tests/unit/identity-auth.test.ts) | Modificado | Añade pruebas positivas y negativas en `preview`, `staging` y `production` (sin `Origin`/`Referer` ni `Sec-Fetch-Site` -> `403`, `Sec-Fetch-Site: same-origin` -> permitido, `Referer` válido -> permitido, `cross-site`/`same-site`/`none`/vacío -> `403`, `Referer` malformado -> `403`) y compatibilidad `local`/`test`. |
| 5 | [`tests/unit/env.test.ts`](../../../tests/unit/env.test.ts) | Modificado | Importa y ejercita `parseCliArgs`, `resolveEnvFilePath`, `parseDotEnvContent`, `loadRawEnv`, `isDirectCliRun`, `main()` y `runCli()` cubriendo `--file`, `--env-file`, errores fail-closed y ejecución CLI sin efectos secundarios. |
| 6–9 | [`P2-MNT-02.md`](../../agentic/packets/P2-MNT-02.md), `summary.md`, [`approvals.md`](./approvals.md), [`commands.txt`](./commands.txt) | Creados | Paquete de trabajo y evidencias reproducibles sin PII ni secretos. |

## 2. Desviaciones y aclaraciones honestas

1. **Código de error CSRF:** El brief mencionó `AUTH_FORBIDDEN_ORIGIN`, pero `forbiddenOriginError()` en `src/modules/identity/domain/auth-errors.ts` (fuera de `allowed_paths` y alineado con `OAK_ERROR_CODES` en `src/shared/contracts/http-errors.ts`) emite `httpStatus: 403`, `code: "FORBIDDEN"`, `messageKey: "oak.errors.authz.csrfOriginForbidden"`. Se preservó el contrato real y los tests asertan esos tres campos.
2. **Script `ops:env-check`:** `package.json` está en `forbidden_paths` y no declara un script `ops:env-check`, por lo que el validador se ejecutó directamente vía `corepack pnpm exec tsx scripts/ops/env-check.ts`.
3. **Primer intento local `test:unit`:** Tras `pnpm install`, un primer intento falló por timeout de importación en frío en `tests/unit/audit-observability.test.ts` (5405 ms > 5000 ms) y por la aserción `AUTH_FORBIDDEN_ORIGIN`; tras corregir la aserción al contrato real `FORBIDDEN`, la ejecución limpia final pasó `11/11` archivos y `109/109` tests sin skips.

## 3. Resultados y cobertura

| Verificación | Resultado |
| --- | --- |
| `format:check` / `lint --max-warnings=0` / `typecheck` | `PASS` (`118` archivos ESLint, `0` errores, `0` warnings) |
| `test:unit` | `PASS` (`11/11` archivos, `109/109` tests, `0` skips) |
| Cobertura global (`test:coverage`) | `97.99 %` líneas (`2394/2443`) / `97.85 %` statements / `98.56 %` funciones / `93.18 %` ramas (`2079/2231`) |
| `supabase-ssr-auth-gateway.ts` | Archivo: `96.10 %` líneas / `92.41 %` ramas · **Diff: `100.00 %` líneas (`4/4`) / `100.00 %` ramas (`8/8`)** |
| `scripts/ops/env-check.ts` | Archivo: `98.88 %` líneas / `95.89 %` ramas / `100 %` funciones · **Diff: `96.00 %` líneas (`24/25`) / `92.86 %` ramas (`26/28`)** |
| `env-check.ts` CLI (`--file` y `--env-file`) | `PASS` (`4/4` positivos `exit 0`, `4/4` negativos `exit 1`) |
| `test:integration` (PGlite `FORCE RLS`) | `PASS` (`4/4` archivos, `15/15` tests) |
| `build` (Next.js 16.4.6 Turbopack) | `PASS` |
| `security:secrets` | `PASS` (`files=380`, `findings=0`, `gitleaks=NOT_INSTALLED_IN_LOCAL_PATH`; Gitleaks v8.30.1 en CI Linux) |
| `sites/**` SHA-256 baseline | `19/19 MATCH` (ver [`commands.txt`](./commands.txt)) |
| Higiene (`LF`, sin BOM, `.invalid`, `assertNoBannedMockData()`) | `PASS` (`0` violaciones; ver [`commands.txt`](./commands.txt)) |

## 4. Rollback y riesgos residuales

- **Rollback:** Sin cambios DDL ni migraciones; reversible cerrando el PR sin fusionar o ejecutando `git revert <merge-sha>`.
- **Riesgos residuales:** (1) En entornos desplegados, proxies intermedios deben preservar `Origin`, `Referer` o `Sec-Fetch-Site: same-origin` en mutaciones. (2) `gitleaks` completo corre en GitHub Actions Linux CI.
