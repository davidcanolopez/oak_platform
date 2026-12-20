# Resumen de evidencia — P3-001 (Consulta de eventos publicados)

## 1. Alcance implementado

- **Rama:** `feat/p3-001-published-events-catalog` sobre `master @ c7bb8fd06b3627343128addd20dcb8ba2df7bc86`.
- **Owner:** `backend-datos` · **Reviewer independiente:** `arquitecto-seguridad` (`PENDIENTE`) · **Release Guardian:** `release-guardian` (`PENDIENTE`).
- **Archivos creados (14):**
  - `src/shared/contracts/catalog.ts`
  - `src/modules/catalog/domain/catalog.ts`
  - `src/modules/catalog/domain/catalog-errors.ts`
  - `src/modules/catalog/application/search-published-events.ts`
  - `src/modules/catalog/infrastructure/catalog-rate-limiter.ts`
  - `src/modules/catalog/infrastructure/catalog-repository.ts`
  - `src/modules/catalog/index.ts`
  - `src/app/api/v1/catalog/events/route.ts`
  - `tests/unit/catalog-discovery.test.ts`
  - `tests/integration/catalog-discovery.test.ts`
  - `docs/agentic/packets/P3-001.md`
  - `docs/evidence/W04/P3-001/summary.md`
  - `docs/evidence/W04/P3-001/approvals.md`
  - `docs/evidence/W04/P3-001/commands.txt`
- **Archivos modificados:** `NINGUNO` (`0` cambios en `CONTRACT_FREEZE_V1`, migraciones, `identity`, `organization`, `components`, `sites/**`, `TASK_BOARD.md`, `GATE_STATUS.md`).

## 2. Garantías funcionales y de seguridad (`UC-CAT-01`)

1. **Separación DAG (`SEC-CTRL-12`):** `domain/**` es TypeScript puro sin drivers/frameworks/env; `application/**` e `infrastructure/**` contienen `0` usos de `withSystemBypassTx`/`admin-client`; el Route Handler importa solo `next/server` y `@/modules/catalog`.
2. **Elegibilidad estricta y orden determinista:** `withRlsContext` (`anon` o `authenticated`) devuelve únicamente eventos con `events.status = 'PUBLISHED'`, `registration_closes_at_utc > referenceNowUtc`, `organizations.status = 'ACTIVE'` y `>= 1` modalidad con tarifa `EUR`, ordenados por `starts_at_utc ASC, id ASC`. `appliedFilters` conserva los defaults `null` / `"fecha_asc"` para extensión en `P3-002`.
3. **Cero `EventPrivateOps` ni PII:** Nunca se consulta `public.event_private_ops` ni se proyectan correos de contacto o notas privadas; `PublicEventSummarySchema` (`z.strictObject`) rechaza cualquier clave extra en contrato y en runtime antes de responder.
4. **Agregaciones y miniatura:** `minTotalCents` prefiere `price_tiers` vigente en `referenceNowUtc` con fallback al menor tramo `EUR` (`0` permitido para eventos gratuitos); `minDistanceMeters`, `maxDistanceMeters`, `levels` (únicos ordenados), `totalRemainingSpots = SUM(GREATEST(capacity_limit - reserved_count, 0))` y `thumbnailMedia` por `ORDER BY sort_order ASC, id ASC LIMIT 1` (`null` si no hay media).
5. **Aislamiento de `isFavourite` y caché:** Para `ANONYMOUS` no se consulta `public.favourites` (`false AS is_favourite`, respetando que `anon` carece de `GRANT SELECT`). Para `AUTHENTICATED` se evalúa bajo `FORCE RLS` con `f.user_id = $4::uuid`. Se emite `Cache-Control: private, no-store` (autenticado) o `no-store` (anónimo) junto a `Vary: Cookie` para impedir fugas cruzadas de `isFavourite` en cachés intermedios.
6. **Paginación, sesión opcional y anti-abuso:** `pagina >= 1`, `pageSize` `1..24` (defecto `12`), duplicados o `pageSize > 24` -> `422 VALIDATION_ERROR`. Rate limit `public-catalog-60rpm-burst-120-5m` (`60 req/min` sostenido y `120 req/5 min` ráfaga por IP) se evalúa antes de resolver la sesión opcional (`429` + `Retry-After`) para evitar amplificación DoS sobre Supabase Auth. Cookie ausente o inválida degrada a `ANONYMOUS` con log saneado (`0` PII/tokens).

## 3. Verificación reproducible

- `format:check`: `PASS` (`0` problemas)
- `lint --max-warnings=0`: `PASS` (`0` errores, `0` warnings, `139` archivos)
- `typecheck`: `PASS` (`tsc --noEmit`)
- `test:unit`: `PASS` (`13/13` suites, `130/130` tests)
- `test:coverage`: `PASS` — Diff `P3-001` (`8` archivos `src/`): **`99.51 %` líneas (`202/203`), `98.50 %` ramas (`131/133`), `100.00 %` funciones (`38/38`)**; dominio **`100.00 %` líneas** (`97.67 %` ramas en `catalog.ts`, `100 %` en `catalog-errors.ts`). Global: `98.22 %` líneas / `93.76 %` ramas.
- `test:contract`: `PASS (10/10)`
- `security:sast`: `PASS (6/6)`
- `test:integration`: `PASS` (`6/6` suites, `26/26` tests en PGlite real con `FORCE RLS` + `db:seed`)
- `build`: `PASS` (`ƒ /api/v1/catalog/events`)
- `security:secrets`: `PASS` (`files=426, findings=0`; `gitleaks` pendiente en CI Linux)
- `sites/**` SHA-256: `19/19 MATCH`
- Higiene LF / sin BOM / `.invalid` / `assertNoBannedMockData()`: `12/12 PASS` (y verificado de nuevo para `commands.txt`/`summary.md`/`approvals.md` antes del commit)

## 4. Rollback y limitaciones conocidas

- **Rollback:** Cerrar la PR sin fusionar o revertir el commit de fusión con `git revert`; `0` cambios DDL ni de semillas.
- **Nota de esquema:** `event_media` usa la columna `sort_order` (no `is_primary`/`display_order`) conforme a `20261217000001_initial_schema.sql`.
- **Riesgo residual:** El rate limiter en memoria es por instancia; requiere almacén compartido para escalado horizontal en staging/producción. `P3-002` extenderá la validación/filtrado SQL y `appliedFilters`.
- **Estado de aprobación:** `PEER_REVIEW` — prohibida la autoaprobación; `arquitecto-seguridad` y `Release Guardian` pendientes.
