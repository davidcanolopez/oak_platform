# Evidencia P3-012 — Auditoría del incremento Fase 3 Discovery (G1–G4)

- **Task ID:** `P3-012`
- **Owner / Autor:** `release-guardian`
- **Peer Reviewer independiente:** `auditor-no-funcional` (`!= release-guardian`, **`PENDIENTE`**)
- **Release Guardian verificador:** `Release Guardian` en sesión separada (**`PENDIENTE`**)
- **Rama y base:** `feat/p3-012-discovery-gate-audit` sobre `master @ 43216fc1c52d976c19977a4754569c608c459276`
- **Candidate SHA:** `VER_GIT_REV_PARSE_HEAD` (informado en PR y handoff; sin autorreferencia)
- **Pull Request:** abierto contra `master` tras commit/push (**sin fusionar**)

## 1. Estado de gates emitido (candidato `P3-012`: `PEER_REVIEW` / `PENDIENTE`)

| Gate | Estado en `GATE_STATUS.md` | Evidencia clave reproducida sobre `43216fc1c52d976c19977a4754569c608c459276` |
| --- | --- | --- |
| `G0 Baseline` | **`PASS`** (`2026-12-10`) | Preservado (`P0-010` + revalidación `P1-MNT-02` `8793e30`) |
| `G1 Static quality` | **`PASS`** (`2026-12-27`) | `install --frozen-lockfile --force` (`+1189`, `61620 ms`), `format:check` (`6907 ms`), `lint --max-warnings=0` (`175` ficheros, `0/0`), `typecheck` (`12697 ms`), `build` (`Next.js 16.4.6` Turbopack, `30786 ms`, `1` estática + `23` dinámicas), `security:secrets` (`520` ficheros, `0` hallazgos locales; `gitleaks v8.30.1` en CI `52092076406`), `CONTRACT_FREEZE_V1 47/48` intactos (solo `GATE_STATUS.md`), `sites/** 19/19 MATCH`, `LF`/sin BOM (`173` código `bom=0 crlf=0`), `0` no-`.invalid` en seed y `assertNoBannedMockData()` `PASS` |
| `G2 Unit and component` | **`PASS`** (`2026-12-27`) | `18/18` ficheros, `211/211` tests `PASS` (`0` skips, `23.5369086s` / `28499 ms` pared); global **`98.54%` líneas** (`3855/3912`), `98.46%` stmts (`3908/3969`), `99.04%` funcs (`729/736`), **`95.02%` ramas** (`3116/3279`) |
| `G3 Integration and data` | **`PASS`** (`2026-12-27`) | Reabierto y revalidado tras `20261220000001_catalog_non_draft_rls.sql`: `test:contract` `11/11`, `db:migrate:fresh` (`3` migraciones, `17/17` `FORCE RLS`), `db:migrate:previous` (`N-1 -> N` `20261220000001`, `refErrors=0`), `db:seed:check` (igualdad exacta `17/17`, importes `18650`/`17050`/`37000`), `test:integration` **`6/6` / `40/40 PASS` en paralelo** (`0` skips, sin requerir `--no-file-parallelism`), `ops:observability-check` `4/4` (**local `PGlite@0.5.16` PG 18.6 WASM; PostgreSQL real obligatorio en `staging`/`G6`**) |
| `G4 Functional E2E` | **`PARTIAL (DISCOVERY_PASS)`** (`2026-12-27`) | Chromium (`system-chrome`) únicamente: `test:a11y` `8/8` (**`30/30`** matriz `axe-core` en `6` rutas × `VP-01..VP-05`, `blockingViolationsTotal=0`, `totalViolationsSum=0`, `badH1=0`, `overflows=0`, zoom `200%`, teclado, `reduced-motion`), `test:e2e:critical` **`24/24 PASS`** (`retries=0`, `flaky=0`, `skipped=0`), `test:e2e:flake` **`3/3` iteraciones consecutivas `24/24 PASS` (`72/72`, `retries=0`)**. **`firefox`/`webkit` y Fases `4..6` pendientes.** |
| `G5 Non-functional` | **`BLOCKED`** (`2026-12-27`) | Baseline parcial: `security:sast` `6/6`, `security:sca` (`auditLevel=high`) `PASS` (`high=0`, `critical=0`, `moderate=5`, `low=1`, `totalDependencies=1190`), `security:secrets` `0`, `test:a11y` `30/30` Chromium; `dast`/`sbom` (`exit 2` confirmado)/`a11y:manual`/`perf`/`load` siguen `exit 2` |
| `G6 Staging` | **`BLOCKED`** (`2026-11-20`) | Requiere `G5`, PostgreSQL real (`G3_DB_MODE=ephemeral-pg-url`), secretos externos y drills (`exit 2`) |
| `G7 Release` | **`BLOCKED`** (`2026-11-20`) | Requiere `G6`, `D2`, `D3` y evidencia post-deploy |

## 2. Sincronización de `master` (`PR #35..#49`) y `TASK_BOARD.md`

Orden `--first-parent` exacto verificado en `git log origin/master`:

- `P2-012` (`ACEPTADA`, PR `#35` `c7bb8fd`, CI `push master` run `50627343636` `success`, PR checks `4/4`)
- `P3-001` (`#36 5b9c676`, run `50672694585` `success`, PR `4/4`)
- `P3-002` (`#38 ef70262`, run `50676326190` `success`, PR `4/4`)
- `P3-005` (`#37 16fddbf`, run `50677329707` `success`, PR `4/4`)
- `P3-006` (`#39 2056611`, run `50681298435` `success`, PR `4/4`)
- `P3-003` (`#40 a6f013b`, run `50683843977` `success`, PR `4/4`)
- `P3-004` (`#41 a1a1539`, run `50688310697` `success`, PR `4/4`)
- `P3-007` (`#42 cf3c491`, run `50689186787` `success`, PR `4/4`)
- `P3-008` (`#43 3937e3a`, run `50692415633` `success`, PR `4/4`)
- `P3-MNT-02` (`#46 81c12a5`, PR `4/4`; **nota CI transparente:** `push master` run `51943509152` `failure` en `security:sca` por `high=3` en `@cyclonedx/cdxgen>cheerio`, remediado en `P3-MNT-03`)
- `P3-MNT-03` (`#47 69ac4ee`, run `51952275808` `success`, PR `4/4`)
- `P3-MNT-01` (`#45 ea48e1e`, run `51953625487` `success`, PR `4/4`)
- `P3-010` (`#44 ec94ff0`, run `52086430266` `success`, PR `4/4`)
- `P3-009` (`#48 769477b`, run `52089930327` `success`, PR `4/4`)
- `P3-011` (`#49 43216fc`, run `52092076406` `success`, PR `4/4`)

- **Total en `TASK_BOARD.md`:** **`121`** filas (`118` IDs previos íntegros + `P3-MNT-01..03`, sin renumerar `P0-001..P8-011`).
- **Desbloqueo estricto Fases 4–5:** **`P4-001`** (`deps: P2-004, P2-002`) y **`P5-001`** (`dep: P2-005`) pasan a **`READY`**. `P4-002` (`deps: P3-003, P4-001`), `P4-007` (`deps: P4-001, P2-007`) y `P5-002` (`deps: P5-001, P1-008`) permanecen en **`PROPUESTA`** hasta que sus predecesoras pasen a `ACEPTADA`. `P7-009` (DAG `P2-002`) permanece en `PROPUESTA` hasta disponer de PostgreSQL real aislado (`ops:backup-restore-drill` `exit 2`).

## 3. Trazabilidad de defectos cerrados y observaciones `P3` abiertas

### Cerrados en Fase 3 (`0` P0/P1/P2 abiertos en Discovery)

- `DEF-P3-009-01` (`P0`): `RESOLVED` en `P3-MNT-02` (`PR #46`, `81c12a5`).
- `DEF-P3-009-02` (`P1`, `<dl>` `RetoDetailHero`): `RESOLVED` en `P3-MNT-02` (`PR #46`, `81c12a5`).
- `AUD-01..03` (`P1`, foco WCAG 2.2 SC 1.4.11): `RESOLVED` en `P3-MNT-01` (`PR #45`, `ea48e1e`, `>= 8.9692:1` en Chromium).
- `3` advisories `HIGH` SCA (`@cyclonedx/cdxgen>cheerio`): `RESOLVED` en `P3-MNT-03` (`PR #47`, `69ac4ee`).
- `P3-011-OBS-06` (tablero/gates pendientes de sincronizar): **resuelta en `P3-012`**.
- `src/app/page.tsx` bootstrap temporal: **reemplazado en `P3-005`** (`PR #37`, `16fddbf`).

### Observaciones `P3` y notas técnicas abiertas (backlog trazado)

1. **`AUD-04..AUD-13` (`P3-010`):** `DialogSheet.tsx:47` (`aria-modal="true"`), `layout.tsx:7` `<title>` raíz, `EventCard.tsx:111` `headingLevel`, `HomeHeader.tsx` `aria-current`, literales `/mis-retos/favoritos`, copy/destino CTA (`AUD-09`, Fase 4), clamp `<h1>`, `elevationLabel={null}`, pulido `(Europe/Madrid)` / chips ISO, ruta documental `DESIGN_TOKENS_AND_PATTERNS.md` ausente y **`src/components/ui/StepperProgress.tsx:37`** (`.oak-on-dark` residual en `<li>` no enfocable, limpieza Fase 4).
2. **`OBS-P3-009-01` / `OBS-P3-009-02` (`P3-009`):** combinación simultánea de campo inválido + rango contradictorio en `/explorar` (`HTTP 200` aviso genérico por Zod v4 `superRefine`), y prefetch RSC `404` hacia rutas futuras de Fase 4 (`/mis-retos`, `/trayectoria`, `/perfil`).
3. **`P3-011-OBS-01..08` (`P3-011`):** sin `loading.tsx`/`error.tsx` de ruta (`OBS-01`), `applyFavouriteSaveIntent` sin `JOIN organizations o.status = 'ACTIVE'` explícito (`OBS-02`, protegido por RLS), `extractPendingFavouriteIntent` solo `/explorar` (`OBS-03`), paridad desnivel (`OBS-04`), `goBack`/`goForward` (`OBS-05`), `OBS-06` (cubierta aquí), CTA único hasta Fase 4 (`OBS-07`), entorno Windows + rate limiter en memoria (`OBS-08`).
4. **Notas `P3-001..008` y `P3-MNT-01..03`:** `catalog-rate-limiter.ts` en memoria por instancia (`createInMemoryRateLimiter()`, requiere store compartido multi-réplica); `event_media.sort_order`; Zod v4 `.superRefine`; RLS `favourites_insert_self_published` sin filtro `o.status = 'ACTIVE'` ante `INSERT` SQL directo de `ORG_OWNER` suspendido (API sí lo bloquea); `test:integration` en Windows requirió `--no-file-parallelism` en `P3-004` pero pasó limpio en paralelo en `P3-MNT-03` y `P3-012`; `EventCard` icono compacto en `/mis-retos/favoritos`.
5. **SCA `5M/1L` y `SBOM` (`P3-MNT-03` -> `P7-005`/`G5`):** `3` advisories `moderate` únicas (`5` rutas devDeps: `GHSA-g3hv-75wg-m249` `minimatch` x2, `GHSA-qxr8-q827-836c` `glob` x1, `GHSA-c859-jr93-m5j4` `minimatch` x2) y **`1 low` prod transitiva** (`@sentry/nextjs>@sentry/bundler-plugins>glob>minimatch`, `GHSA-3924-r96c-gp9w`, parche `>=11.0.10`). Actualizar `ADR-001` §2.2 y `ADR-002` §2.4 al sustituir `@cyclonedx/cdxgen` para `security:sbom` (`exit 2` fail-closed).
6. **Históricos Fase 2/3 vigentes:** `POST /api/v1/auth/reauth` (`P2-004`) aún ausente como path propio en `oak-api.v1.json`; `approvals.md` históricos de `P2-007`/`P2-008`/`P3-001..011`/`P3-MNT-01..03` conservan marcas pre-commit `PENDIENTE` (no editados); `CONFLICTO-1`, `CONFLICTO-2`, `RegisterAthleteRequestSchema` sin `nombre`, `D1-12` (fotografía definitiva), `deploy:preview` (`19/30` tokens activos, `11/30` `exit 2`), `P1-007 P3-02` (`P5-010`), `P2-008 P3-1` (`RegisterForm.tsx` `"v1.0-synthetic"` + enlace privacidad), `Branch Protection` cuenta individual (`required_approving_review_count=0`, `docs/ops/CI_CD.md` §5).

## 4. Limitaciones honestas del entorno local

1. **Motores de navegador (`G4`):** solo Chromium (`system-chrome`); `firefox` y `webkit` ausentes en Windows local (`installedEngines: { chromium: true, firefox: false, webkit: false }`).
2. **Base de datos (`G3`):** **`@electric-sql/pglite@0.5.16` (PostgreSQL 18.6 WASM)**; **PostgreSQL real** (`G3_DB_MODE=ephemeral-pg-url`) obligatorio en `staging`/`G6`.
3. **Secretos:** `gitleaks` ausente en `PATH` local; obligatorio en CI Linux (`gitleaks v8.30.1`).
4. **Cobertura CI (`.github/workflows/ci.yml`):** ejecuta `3` jobs (`Static Quality & Unit Tests`, `Production Build`, `SCA & Secret Scan (Gitleaks)`) + GitGuardian (`4/4`); no ejecuta aún `test:contract`, `security:sast`, `db:*`, `test:integration`, `ops:observability-check`, `test:e2e:*` ni `test:a11y`.
5. **Escenario UI `422`:** `foundation-auth.spec.ts` usa `page.route` para aislar `fieldErrors` UI (backend `422` real verificado).

## 5. Rollback

Sin cambios en código, BD ni dependencias: cerrar el PR sin fusionar y eliminar `feat/p3-012-discovery-gate-audit` (o `git revert` del merge SHA vía PR).
