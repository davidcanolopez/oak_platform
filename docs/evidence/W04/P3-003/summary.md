# Resumen de evidencia — P3-003 (Detalle público de evento `UC-CAT-02`)

## 1. Alcance implementado (Opción A autorizada por `release-guardian` `a5ea72c3`)

- **Rama:** `feat/p3-003-public-event-detail` (sincronizada con `origin/master @ 16fddbf`).
- **Owner:** `backend-datos` · **Reviewer independiente:** `arquitecto-seguridad` (`PENDIENTE`) · **Release Guardian:** `release-guardian` (`PENDIENTE`).
- **Archivos creados (8):**
  - `supabase/migrations/20261220000001_catalog_non_draft_rls.sql`
  - `docs/db/ROLLBACK_P3_003.md`
  - `src/modules/catalog/application/get-public-event-detail.ts`
  - `src/app/api/v1/catalog/events/[eventSlug]/route.ts`
  - `docs/agentic/packets/P3-003.md`
  - `docs/evidence/W04/P3-003/summary.md`
  - `docs/evidence/W04/P3-003/approvals.md`
  - `docs/evidence/W04/P3-003/commands.txt`
- **Archivos modificados (13):**
  - `docs/adr/ADR-003-auth-tenancy-and-integrations.md` (§2.2.3 `#L45`)
  - `scripts/db/seed.ts`
  - `src/shared/contracts/catalog.ts`
  - `src/modules/catalog/domain/catalog.ts`
  - `src/modules/catalog/domain/catalog-errors.ts`
  - `src/modules/catalog/infrastructure/catalog-repository.ts`
  - `src/modules/catalog/index.ts`
  - `scripts/ci/run-contract-checks.ts`
  - `tests/unit/catalog-discovery.test.ts`
  - `tests/integration/catalog-discovery.test.ts`
  - `tests/integration/rls-isolation.test.ts`
  - `tests/integration/db-schema-migrations.test.ts`
  - `tests/integration/db-seed.test.ts`

(Total: 8 archivos creados, 13 archivos modificados; `0` cambios en `CONTRACT_FREEZE_V1`, migraciones previas, `src/app/page.tsx`, `src/components/**`, `src/app/api/v1/catalog/events/route.ts`, `sites/**`, `package.json`, `pnpm-lock.yaml`, `TASK_BOARD.md`, `GATE_STATUS.md`.)

## 2. Garantías funcionales y de seguridad

1. **Migración forward-only y anti-leak de borradores (`20261220000001_catalog_non_draft_rls.sql`):**
   - Añade `public.events.published_at_utc`, ejecuta backfill previo al `CHECK` `events_published_at_status_check` (compatible con `db:migrate:previous`), e instala el trigger `events_sync_published_at_trg` (`SET search_path = public, pg_temp`) que limpia `published_at_utc` en `DRAFT`, lo preserva en `PUBLISHED -> CLOSED|CANCELLED|COMPLETED` y bloquea falsificación en `DRAFT -> CANCELLED` / `PUBLISHED -> DRAFT -> CANCELLED`.
   - Predicados `SECURITY DEFINER` sin recursión (`oak_is_event_publicly_visible`, `oak_org_has_public_event`) y `oak_can_read_event` alinean las políticas `SELECT` de `organizations`, `events`, `event_modalities`, `price_tiers` y `event_media` a `PUBLIC_NON_DRAFT` con `o.status = 'ACTIVE'`, manteniendo intactos el acceso de miembros/inscritos, `event_private_ops`, `favourites_insert_self_published`, `registrations_insert_self_draft` y el filtro abierto `PUBLISHED` de `UC-CAT-01`.
2. **Contrato `PublicEventDetailSchema` y paridad OpenAPI:**
   - Exactos `20` campos requeridos (`strictObject`), `PublicOrganizationDto`, `PublicModalityDto` (`minItems: 1`, `availabilityState`), `PublicPriceTierDto` (`EUR` céntimos enteros, `isCurrentlyActive`, `activePriceTier`), `EventMediaDto` (`exifStripped: true`, `sort_order ASC, id ASC`), y rechazo estricto de las `4` claves `EventPrivateOps`.
   - `zod_catalog_openapi_parity` ampliado en `scripts/ci/run-contract-checks.ts` (`11/11 PASS`).
3. **Anti-enumeración (`NT-09`), disponibilidad honesta y anti-abuso:**
   - `404 NOT_FOUND` (`oak.errors.resource.notFound`) idéntico para `eventSlug` inválido (paridad 1:1 con `oak-api.v1.json#L940-L954` confirmado por orquestador/`release-guardian`), inexistente, `DRAFT` (incluso `ORG_OWNER` de la misma org), `DRAFT -> CANCELLED`, `PUBLISHED -> DRAFT -> CANCELLED` u org `SUSPENDED`.
   - `canRegister` / `registrationBlockedReason` calculado en función pura `evaluateEventRegistrationAvailability` con `100 %` de cobertura.
   - `public-catalog-60rpm` aplicado antes de resolver sesión opcional (`429` + `Retry-After`), `withRlsContext` sin `withSystemBypassTx`, `isFavourite` aislado por usuario (`Vary: Cookie`, `Cache-Control: private, no-store` / `no-store`) y `X-Correlation-Id`.

## 3. Verificación reproducible

- `format:check`: `PASS` (re-verificado tras docs)
- `lint --max-warnings=0`: `PASS` (`0` errores, `0` warnings, `148` archivos)
- `typecheck`: `PASS` (`tsc --noEmit`)
- `test:contract`: `PASS (11/11)`
- `security:sast`: `PASS (6/6)`
- `test:unit`: `PASS` (`152/152` tests)
- Cobertura `catalog` (`tests/unit/catalog-discovery.test.ts --coverage`): **`99.81 %` líneas (`544/545`), `98.60 %` ramas (`354/359`), `100.00 %` funciones (`83/83`)**; `100/100/100/100` en `[eventSlug]/route.ts`, `get-public-event-detail.ts`, `catalog-errors.ts` y `shared/contracts/catalog.ts`.
- `db:migrate:fresh`: `PASS (mode=pglite-dev, tables=17/17, forceRls=17/17)`
- `db:migrate:previous`: `PASS (mode=pglite-dev, tables=17/17, forceRls=17/17, refErrors=0)`
- `db:seed:check`: `PASS (mode=pglite-dev, tables=17/17, forceRls=17/17, regCents=18650, payCents=17050)`
- `test:integration`: `PASS` (`6/6` suites, `36/36` tests en PGlite real con `FORCE RLS`)
- `build`: `PASS` (`ƒ /api/v1/catalog/events/[eventSlug]`)
- `security:secrets`: `PASS (files=447, findings=0; gitleaks pendiente en CI Linux)`

## 4. Rollback y limitaciones conocidas

- **Rollback:** Ver `docs/db/ROLLBACK_P3_003.md`.
- **Riesgo residual:** Rate limiter en memoria por instancia; requiere almacén compartido para escalado horizontal en staging/producción.
- **Estado:** `PEER_REVIEW` — sin autoaprobación ni merge; `arquitecto-seguridad` y `release-guardian` pendientes.
