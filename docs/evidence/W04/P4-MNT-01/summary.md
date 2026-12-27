# Resumen de evidencia — P4-MNT-01 (Preparatorio pre-Ola 2)

## 1. Alcance implementado

- **Rama:** `feat/p4-mnt-01-pre-wave2` (creada exactamente desde `origin/master @ 5819314ae8ba2a9680bbf4f70c5a1482bdeba7c6`).
- **Owner:** `backend-datos` · **Reviewer independiente:** `arquitecto-seguridad` (`PENDIENTE`) · **Release Guardian:** `release-guardian` (`PENDIENTE`).
- **Paquete:** `docs/agentic/packets/P4-MNT-01.md` (`status: "DESARROLLO"`, `base_sha: "5819314ae8ba2a9680bbf4f70c5a1482bdeba7c6"`, `candidate_sha: "PENDIENTE"`).
- **Archivos nuevos (9) y modificados (8), 100 % dentro de `allowed_paths`:**
  - `src/shared/contracts/madrid-municipalities.ts` *(nuevo)*
  - `src/modules/athlete/domain/athlete-profile.ts` *(modificado — reutiliza fuente única)*
  - `src/modules/catalog/domain/catalog.ts` *(modificado — reutiliza fuente única)*
  - `src/modules/athlete/infrastructure/athlete-repository.ts` *(modificado — extrae `upsertAthleteProfileInTx`)*
  - `src/modules/athlete/index.ts` *(modificado — exporta `upsertAthleteProfileInTx` y sus tipos)*
  - `supabase/migrations/20261227000001_draft_modality_rpc.sql` *(nueva migración aditiva forward-only)*
  - `tests/unit/madrid-municipalities.test.ts` *(nuevo)*
  - `tests/integration/draft-modality-rpc.test.ts` *(nuevo)*
  - `tests/integration/db-schema-migrations.test.ts` *(modificado — `20261227000001` en `N-1 -> N`)*
  - `tests/integration/rls-isolation.test.ts` *(modificado — lista exacta de migraciones + `prosecdef` de `oak_change_draft_modality`)*
  - `docs/agentic/packets/P4-MNT-01.md` *(nuevo)*
  - `docs/agentic/TASK_BOARD.md` *(modificado — `AMB-SYNC-01`)*
  - `docs/agentic/GATE_STATUS.md` *(modificado — nota de revalidación `G3` con `20261227000001`)*
  - `docs/evidence/W04/P4-MNT-01/{summary.md,approvals.md,commands.txt,rollback.md}` *(nuevos)*
- **Cero modificaciones** en migraciones previas (`20261217000001`, `20261219000001`, `20261220000001`), `oak-api.v1.json`, `oak-events.v1.json`, `src/components/**`, `data/fixtures/schema.ts`, `src/shared/contracts/http-errors.ts`, `src/shared/infrastructure/db/**`, `scripts/**`, `eslint.config.mjs`, `package.json`, `pnpm-lock.yaml` ni `sites/**`.

## 2. Garantías implementadas

1. **`AMB-P407-02` — Fuente única pura `src/shared/contracts/madrid-municipalities.ts`:**
   - TypeScript puro (`0` imports externos, SDK, infraestructura ni `process.env`).
   - 55 entradas `{ normalized, label }` en orden alfabético `1:1` con `oak-api.v1.json#x-oak-allowlist-normalized` y etiquetas acentuadas `es-ES` de `src/components/catalog/catalog-format.ts:111-167`, más `MADRID_MUNICIPALITIES_NORMALIZED`, `MadridMunicipalityNormalized`, `MADRID_MUNICIPALITY_LABELS`, `MADRID_MUNICIPALITY_OPTIONS`, `normalizeMadridMunicipalityText`, `isValidMadridMunicipality`, `normalizeMadridMunicipality` y `formatMadridMunicipalityLabel`.
   - `athlete-profile.ts` y `catalog.ts` consumen/re-exportan la fuente única sin eliminar ningún símbolo preexistente (`normalizeAthleteText`, `normalizeCatalogText`, `normalizeCatalogMunicipality`, etc.).
2. **`AMB-P402-01` — Migración aditiva `20261227000001_draft_modality_rpc.sql`:**
   - Forward-only con `SET lock_timeout = '5s'; SET statement_timeout = '30s';`. `public.oak_guard_registrations_update()` permanece intacto (`prosecdef = false`).
   - `public.oak_change_draft_modality(p_registration_id UUID, p_new_event_modality_id UUID)` (`SECURITY DEFINER`, `SET search_path = public, pg_temp`, reloj UTC del servidor `timezone('utc', now())`, sin parámetros `p_now_utc`/`user_id`/`price_tier_id`/importes).
   - Validaciones secuenciales con `SQLSTATE` + prefijos `OAK_*` (`22023 OAK_INVALID_ARGUMENT`, `42501 OAK_UNAUTHORIZED`, `42501 OAK_FORBIDDEN` para ausente/soft-deleted/`ADMIN` permitiendo `ORG_OWNER`/`ORG_MANAGER`/`ORG_VIEWER` con `platform_role = 'ATHLETE'`, `P0002 OAK_REGISTRATION_NOT_FOUND`, `42501 OAK_FORBIDDEN` cross-user, `23514 OAK_REGISTRATION_NOT_DRAFT`, `P0001 OAK_REGISTRATION_DRAFT_EXPIRED`, `P0001 OAK_EVENT_NOT_OPEN`, `P0001 OAK_REGISTRATION_DEADLINE_PASSED`, `P0002 OAK_MODALITY_NOT_FOUND`, `P0001 OAK_CAPACITY_EXHAUSTED`, `P0001 OAK_NO_ACTIVE_PRICE_TIER`, `23505 OAK_DUPLICATE_ACTIVE_REGISTRATION`, `23505 OAK_DUPLICATE_DRAFT_MODALITY` sin `DELETE` interno).
   - Selección determinista de tarifa activa (`ORDER BY total_cents ASC, valid_from_utc ASC, id ASC LIMIT 1 FOR SHARE`), idempotencia (`changed = false` sin mutar `updated_at_utc` cuando modalidad y tarifa activa no cambian), guardado/restauración estricta de `request.jwt.claims` en ruta normal y `EXCEPTION WHEN OTHERS` (`COALESCE(v_prev_claims, '')`, `is_local = true`).
   - Privilegios mínimos: `REVOKE ALL` de `PUBLIC`, `anon` y `oak_app_runtime` (bloque condicional); `GRANT EXECUTE` solo a `authenticated`.
3. **`AMB-P402-03` — Helper `upsertAthleteProfileInTx(tx, input)`:**
   - Exportado en `src/modules/athlete/infrastructure/athlete-repository.ts` y `src/modules/athlete/index.ts`.
   - Acepta `DbTransaction` sin abrir TX nueva, sin `withSystemBypassTx` y sin `AuditLog` oculto.
   - Flags booleanos parametrizados para diferenciar `undefined` (preservar en `ON CONFLICT DO UPDATE`) frente a `null` (limpiar); `preferred_disciplines` por defecto `['trail']` solo en `INSERT`; `document_type = NULL, document_number = NULL` forzados siempre. Reutilizado desde `updateMyProfile` (`athlete-profile-consents.test.ts` `3/3 PASS`).
4. **`AMB-SYNC-01` — Sincronización tablero/gates:**
   - `TASK_BOARD.md`: `total tareas 122`, `P3-012 -> ACEPTADA` (`64771190`, PR `#50`, CI `52137623513`), `P5-001 -> ACEPTADA` (`a28151ea`, PR `#52`, CI `52144788464`), `P4-001 -> ACEPTADA` (`5819314a`, PR `#51`, CI `52146406083`), `P4-MNT-01` añadida, `G3` actualizado con `20261227000001`, y `P4-002`/`P4-007`/`P5-002` limpios de `PENDIENTE_P2-012` apuntando a `P4-MNT-01`.
   - `GATE_STATUS.md`: nota de revalidación `G3 = PASS (PGlite + 20261227000001; PG real pendiente en staging/G6)`.

## 3. Verificación reproducible (`G1-G3`)

- `corepack pnpm install --frozen-lockfile --prefer-offline`: `PASS (exit 0, +976)`
- `format:check`: `PASS (exit 0)`
- `lint` (`--max-warnings=0`): `PASS (exit 0, files=197, errors=0, warnings=0)`
- `typecheck` (`tsc --noEmit`): `PASS (exit 0)`
- `test:contract`: `PASS (11/11, exit 0)`
- `security:sca`: `PASS (high=0, critical=0, moderate=5, low=1, exit 0)`
- `security:sast`: `PASS (6/6, exit 0)`
- `security:secrets`: `PASS (files=559, findings=0, gitleaks=NOT_INSTALLED_IN_LOCAL_PATH, exit 0)`
- `test:unit`: `PASS (22/22 suites, 233/233 tests, failures=0, errors=0, time=26.10s, exit 0)`
- `test:coverage`: `PASS (22/22 suites, 233/233 tests, exit 0)`
  - Global: `98.60%` Lines (`4323/4384`) / `98.53%` Stmts (`4380/4445`) / `99.16%` Funcs (`829/836`) / `94.87%` Branches (`3391/3574`, `skipped=0`)
  - `src/shared/contracts/madrid-municipalities.ts`: `100%` L (`16/16`) / `100%` S (`18/18`) / `100%` F (`8/8`) / `100%` B (`7/7`)
  - `src/modules/athlete/domain/athlete-profile.ts`: `100%` L (`62/62`) / `100%` S (`63/63`) / `100%` F (`9/9`) / `100%` B (`49/49`)
  - `src/modules/athlete/infrastructure/athlete-repository.ts`: `100%` L (`66/66`) / `100%` S (`67/67`) / `100%` F (`17/17`) / `98.27%` B (`57/58`)
  - `src/modules/catalog/domain/catalog.ts`: `100%` L (`130/130`) / `100%` S (`133/133`) / `100%` F (`25/25`) / `97.89%` B (`93/95`)
- `db:migrate:fresh`: `PASS (mode=pglite-dev, tables=17/17, forceRls=17/17, exit 0)`
- `db:migrate:previous`: `PASS (mode=pglite-dev, tables=17/17, forceRls=17/17, refErrors=0, exit 0)`
- `db:seed:check`: `PASS (mode=pglite-dev, tables=17/17, forceRls=17/17, regCents=18650, payCents=17050, exit 0)`
- `corepack pnpm exec vitest run --project integration --no-file-parallelism --reporter=default`: `PASS (9/9 suites, 54/54 tests, 110.49s, exit 0)` — cubre los casos negativos RPC (incl. savepoint sin fuga de claims), `oak_guard_registrations_update()` intacto, `upsertAthleteProfileInTx` y paridad SQL `55/55` en `oak_is_valid_madrid_municipality`.
- `build`: `PASS (Next.js 16.4.6 Turbopack, 27 rutas, exit 0)`

## 4. Rollback y limitaciones conocidas

- **Rollback:** ver [rollback.md](./rollback.md) (`DROP FUNCTION IF EXISTS public.oak_change_draft_modality(UUID, UUID);` + `git revert <merge_sha>`).
- **Limitaciones honestas:** la verificación SQL local se ejecuta sobre **`@electric-sql/pglite@0.5.16` (PostgreSQL 18.6 WASM)**; la re-verificación sobre **PostgreSQL real** (`G3_DB_MODE=ephemeral-pg-url`) permanece obligatoria en `staging`/`G6`. `gitleaks` no está instalado en el `PATH` local (obligatorio en CI Linux).
- **Pendientes:** revisión independiente por `arquitecto-seguridad` y dictamen de `release-guardian`. Sin autoaprobación ni merge.
