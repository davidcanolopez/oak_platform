# Resumen de evidencia — P3-004 (Favoritos idempotentes `UC-CAT-03`, `UC-CAT-04`, `UC-CAT-05`)

## 1. Alcance implementado

- **Rama:** `feat/p3-004-favourites` (creada exactamente desde `origin/master @ a6f013b03592ff8527530a86b8e63445e4c243a2`).
- **Owner:** `backend-datos` · **Reviewer independiente:** `arquitecto-seguridad` (`PENDIENTE`) · **Release Guardian:** `release-guardian` (`PENDIENTE`).
- **Archivos creados (9):**
  - `src/modules/catalog/application/list-my-favourites.ts`
  - `src/modules/catalog/application/add-favourite.ts`
  - `src/modules/catalog/application/remove-favourite.ts`
  - `src/app/api/v1/catalog/favourites/route.ts`
  - `src/app/api/v1/catalog/favourites/[eventId]/route.ts`
  - `docs/agentic/packets/P3-004.md`
  - `docs/evidence/W04/P3-004/summary.md`
  - `docs/evidence/W04/P3-004/approvals.md`
  - `docs/evidence/W04/P3-004/commands.txt`
- **Archivos modificados (9):**
  - `src/shared/contracts/catalog.ts`
  - `src/modules/catalog/domain/catalog.ts`
  - `src/modules/catalog/infrastructure/catalog-rate-limiter.ts`
  - `src/modules/catalog/infrastructure/catalog-repository.ts`
  - `src/modules/catalog/index.ts`
  - `scripts/ci/run-contract-checks.ts`
  - `tests/unit/catalog-discovery.test.ts`
  - `tests/integration/catalog-discovery.test.ts`
  - `tests/integration/rls-isolation.test.ts`

  `0` cambios en `src/app/explorar/**`, `src/app/retos/**`, `src/components/**`, migraciones SQL, `CONTRACT_FREEZE_V1`, `vitest.config.ts` ni `sites/**`.

## 2. Garantías funcionales y de seguridad

1. **RBAC y fail-closed (`SEC-CTRL-12`, `INV-01`, `INV-09`):**
   - `ATHLETE`, `ORG_OWNER`, `ORG_MANAGER`, `ORG_VIEWER` permitidos; `ANONYMOUS -> 401`, `ADMIN -> 403`.
   - `resolveRequiredActor` no realiza fallback a `ANONYMOUS` si `getActorContextFromRequest` falla (`500 INTERNAL_ERROR` sin fuga de detalles).
2. **Anti-CSRF y anti-abuso:**
   - `assertSameOriginMutation` exigido antes de resolver actor en `PUT` y `DELETE` (`403 FORBIDDEN` ante origen cruzado/`null`/`Sec-Fetch-Site: cross-site`).
   - `athlete-read-60rpm` (`GET`) y `athlete-write-30rpm` (`PUT`/`DELETE`) por hash SHA-256 de `actor.userId` (o IP si anónimo), devolviendo `429` + `Retry-After`. Nunca se confía `user_id` de query/body.
   - Headers en todas las respuestas (200 y error): `Cache-Control: private, no-store`, `Vary: Cookie`, `x-correlation-id`, `x-oak-correlation-id`.
3. **Idempotencia, `PUBLIC_NON_DRAFT` y aislamiento bajo `FORCE RLS`:**
   - `PUT`: CTE atómico con `e.status = 'PUBLISHED' AND o.status = 'ACTIVE'` + `INSERT ... ON CONFLICT (user_id, event_id) DO NOTHING`; llamadas secuenciales y `Promise.all` devuelven `200 { eventId, isFavourite: true }` con `1` sola fila. UUID inválido, inexistente, `DRAFT` (incluso `ORG_OWNER`), `CLOSED`, `CANCELLED`, `COMPLETED` u org `SUSPENDED` (incluso `ORG_OWNER`) -> `404 NOT_FOUND` (`oak.errors.resource.notFound`).
   - `DELETE`: `DELETE FROM public.favourites WHERE user_id = $1::uuid AND event_id = $2::uuid`; idempotente (`200 { eventId, isFavourite: false }`), sin afectar filas ajenas; UUID inválido -> `422 VALIDATION_ERROR` seguro sin `500`.
   - `GET`: orden `f.created_at_utc DESC, e.starts_at_utc ASC, e.id ASC`, `pagina >= 1`, `pageSize 1..24`, `422` en inválidos o parámetros desconocidos (`user_id`, `q`, etc.), `isFavourite: true`, `m.exif_stripped = true`, respeta `PUBLIC_NON_DRAFT` (`o.status = 'ACTIVE'`), `0` `EventPrivateOps`, aislamiento total A vs B.
   - `0` PII en logs estructurados (`actorScope`, `pagina`, `pageSize`, `totalItems`, `itemCount`, `eventId`, `created`, `removed`), `0` `withSystemBypassTx`.

## 3. Verificación reproducible

- `format:check`: `PASS`
- `lint --max-warnings=0`: `PASS` (`0` errores, `0` warnings, `159` archivos)
- `typecheck`: `PASS` (`tsc --noEmit`)
- `test:contract`: `PASS (11/11)`
- `security:sast`: `PASS (6/6)`
- `security:secrets`: `PASS (files=466, findings=0; gitleaks=NOT_INSTALLED_IN_LOCAL_PATH)`
- `test:unit`: `PASS` (`15/15` suites, `173/173` tests)
- Cobertura `catalog` (`tests/unit/catalog-discovery.test.ts --coverage`):
  - Global: **`99.71 %` L / `97.61 %` B / `100 %` F / `99.71 %` Stmts**
  - `src/app/api/v1/catalog/favourites/route.ts`: `100 / 100 / 100 / 100`
  - `src/app/api/v1/catalog/favourites/[eventId]/route.ts`: `100 / 100 / 100 / 100`
  - `src/modules/catalog/application/add-favourite.ts`: `100 / 100 / 100 / 100`
  - `src/modules/catalog/application/remove-favourite.ts`: `100 / 100 / 100 / 100`
  - `src/modules/catalog/application/list-my-favourites.ts`: `96 / 91.66 / 100 / 96`
  - `src/modules/catalog/infrastructure/catalog-rate-limiter.ts`: `100 / 100 / 100 / 100`
  - `src/modules/catalog/infrastructure/catalog-repository.ts`: `100 / 98.79 / 100 / 100`
  - `src/modules/catalog/index.ts`: `100 / 93.58 / 100 / 100`
  - `src/shared/contracts/catalog.ts`: `100 / 100 / 100 / 100`
- `test:integration` (PGlite `FORCE RLS`):
  - En paralelo por defecto en Windows sufrió timeouts de `beforeAll`/`test` (`30000 ms`) al arrancar 6 instancias WASM simultáneas.
  - Secuencial (`corepack pnpm exec vitest run --project integration --no-file-parallelism`): **`PASS (6/6 suites, 40/40 tests, 106.37s)`**.
- `build`: `PASS` (`ƒ /api/v1/catalog/favourites`, `ƒ /api/v1/catalog/favourites/[eventId]`)

## 4. Rollback y limitaciones conocidas

- **Rollback:** `git revert <merge_sha>` (sin migraciones SQL ni cambios destructivos).
- **Observación defense-in-depth (no bloqueante):** RLS `favourites_insert_self_published` no filtra `o.status = 'ACTIVE'` directamente para un `ORG_OWNER` de org `SUSPENDED` que hiciera un `INSERT` SQL directo fuera de la API; la API bloquea dicho caso explícitamente en SQL (`o.status = 'ACTIVE'`).
- **Riesgo residual:** Rate limiter en memoria por instancia; requiere almacén compartido para escalado horizontal.
- **Estado:** `PEER_REVIEW` — sin autoaprobación ni merge.