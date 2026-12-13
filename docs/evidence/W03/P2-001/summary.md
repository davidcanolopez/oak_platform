# Resumen de ejecucion — P2-001

## 1. Alcance e identidad de la tarea

- **Task ID:** `P2-001` (_Configurar entornos development, test y staging_).
- **Rama aislada:** `feat/p2-001-environments` (desde `master @ d54a306bd61d925771426ad72b41548ddbcbbed2`).
- **Owner:** `devops-release`.
- **Reviewer designado:** `auditor-no-funcional` (revision independiente obligatoria antes de `ACEPTADA`).
- **Estado entregado:** `PEER_REVIEW` (`2026-12-10`).
- **Integridad de scope:** cambios acotados exclusivamente a los `12` `allowed_paths` declarados en `docs/agentic/packets/P2-001.md`; `package.json`, `pnpm-lock.yaml`, `src/app/**`, `src/styles/**`, `src/components/**`, `public/**`, `sites/**`, `TASK_BOARD.md` y `GATE_STATUS.md` permanecen intactos.

## 2. Entregables implementados

| Artefacto | Tipo | Descripcion |
| --- | --- | --- |
| [`src/shared/env.ts`](../../../src/shared/env.ts) | Modificado | Esquema discriminado para `local | test | preview | staging | production`, bloqueo fail-closed de `sk_live_`/`pk_live_`/`rk_live_` y `OAK_ENABLE_LIVE_PAYMENTS=true` fuera de `production+D3`, rechazo `OAK_ALLOW_DEMO_SEED=true` en `production`, validacion de `OAK_EMAIL_FROM` restringida a `.invalid`/`.example`/`.test` en pre-produccion y exigencia de `G3_TEST_DATABASE_URL` cuando `G3_DB_MODE=ephemeral-pg-url`. |
| [`src/shared/public-env.ts`](../../../src/shared/public-env.ts) | Creado | Frontera estricta de cliente (`getPublicEnv()` / `parsePublicEnv()`) acotada a `NEXT_PUBLIC_APP_URL`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` y `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY`, bloqueando claves `NEXT_PUBLIC_*` no autorizadas, `sk_live_`/`pk_live_`/`rk_live_` y secretos de servidor. |
| [`scripts/ops/env-check.ts`](../../../scripts/ops/env-check.ts) | Creado | Validador CLI fail-closed (`corepack pnpm exec tsx scripts/ops/env-check.ts --target=<env> [--env-file=<path>]`) que valida coincidencia `--target` == `APP_ENV`, `parseEnv()` y `parsePublicEnv()` sin exponer valores ni secretos. |
| [`.env.example`](../../../.env.example), [`.env.local.example`](../../../.env.local.example), [`.env.test.example`](../../../.env.test.example) | Modificado / Creados | Plantillas 100 % sinteticas con puertos `127.0.0.1` y dominios RFC 2606 (`.invalid`) sin secretos ni falsos positivos en `secretlint`/`gitleaks`. |
| [`docs/ops/ENVIRONMENTS_MATRIX.md`](../../../docs/ops/ENVIRONMENTS_MATRIX.md) | Creado | Matriz de los 5 entornos (`local`, `test`, `preview`, `staging`, `production` bloqueado hasta `D3`), mapeo completo de las 20 variables y origen externo de secretos (Vercel, Supabase, Stripe test, Resend sandbox, Sentry, CI). |
| [`tests/unit/env.test.ts`](../../../tests/unit/env.test.ts) | Modificado | 15 casos unitarios cubriendo los 5 entornos, `public-env.ts`, bloqueos Stripe live, `OAK_ALLOW_DEMO_SEED`, dominio `OAK_EMAIL_FROM` y no-fuga de secretos en errores. |
| [`docs/agentic/packets/P2-001.md`](../../agentic/packets/P2-001.md), [`approvals.md`](./approvals.md), [`commands.txt`](./commands.txt) | Creados | Paquete de trabajo completo segun `TASK_PACKET_TEMPLATE.md` y evidencia reproducible de ejecucion. |

## 3. Trazabilidad de Criterios de Aceptacion y verificacion

- **AC-01..AC-04:** Verificados mediante la ejecucion consolidada registrada verbatim en [`commands.txt`](./commands.txt) (`env-check.ts` positivo y negativo, `format:check`, `lint`, `typecheck`, `test:unit`, `test:coverage`, `build`, `security:sca`, `security:secrets`, `sites/** 19/19 MATCH`, verificacion LF sin BOM, `.invalid` y cero `BANNED_DECK_TERMS`).
- **Cobertura en archivos tocados:** `src/shared/env.ts` `100%` lineas / `97.5%` ramas; `src/shared/public-env.ts` `97.87%` lineas / `94.44%` ramas (global `99.07%` lineas / `96.05%` ramas).

## 4. Rollback y riesgos residuales

- **Rollback:** Cerrar el PR sin fusionar y eliminar `feat/p2-001-environments` (o `git revert <sha>`), dejando intacto `master @ d54a306bd61d925771426ad72b41548ddbcbbed2`.
- **Riesgos residuales:**
  1. `SEC-CTRL-12` queda cubierto parcialmente en configuracion de entorno (`env.ts`, `public-env.ts`, `env-check.ts`); el confinamiento de `admin-client.ts`, `Origin`/`Host` CSRF y `Cache-Control: no-store` se cierran en `P2-002`/`P2-004`/`P2-005`/`P2-010`.
  2. `gitleaks` completo corre en GitHub Actions Linux CI; localmente Windows ejecuta `secretlint@14.0.1` + reglas deterministicas OAK.
  3. Los secretos reales de `preview` y `staging` se aprovisionaran externamente en Vercel/Supabase/Stripe test/Resend sandbox/Sentry fuera de Git antes de los despliegues correspondientes.
