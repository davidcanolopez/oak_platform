# Resumen de evidencia — P5-003 (Modalidades, cupos y tramos de precio vía `PATCH /api/v1/pro/events/{eventId}`)

## 1. Alcance implementado

- **Rama:** `feat/p5-003-modalities-tiers` (creada desde `origin/master @ 8e72eed780cbd762252e98866876cd76915dbd71`).
- **Owner:** `backend-datos` · **Reviewer independiente:** `arquitecto-seguridad` (`PENDIENTE`) · **Release Guardian:** `release-guardian` (`PENDIENTE`).
- **Archivos modificados/creados (16):**
  - `src/shared/contracts/organizer-ops.ts`
  - `src/modules/organizer-ops/domain/organizer-ops-errors.ts`
  - `src/modules/organizer-ops/domain/organizer-events.ts`
  - `src/modules/organizer-ops/domain/modalities-sync.ts` *(nuevo)*
  - `src/modules/organizer-ops/application/organizer-events-service.ts`
  - `src/modules/organizer-ops/infrastructure/organizer-events-repository.ts`
  - `src/modules/organizer-ops/index.ts`
  - `tests/unit/organizer-events-domain.test.ts`
  - `tests/unit/organizer-events-routes.test.ts`
  - `tests/unit/organizer-modalities-tiers.test.ts` *(nuevo)*
  - `tests/integration/organizer-events-crud.test.ts`
  - `tests/integration/organizer-modalities-tiers.test.ts` *(nuevo)*
  - `docs/agentic/packets/P5-003.md` *(nuevo)*
  - `docs/evidence/W05/P5-003/{summary.md,approvals.md,commands.txt}` *(nuevo)*

**`0` archivos tocados fuera de `allowed_paths`.** Cero cambios en `src/app/api/v1/pro/**`, `oak-api.v1.json`, `oak-events.v1.json`, `src/modules/{registration,catalog,athlete,organization,identity,audit-observability}/**`, `supabase/migrations/**`, `src/components/**` ni `TASK_BOARD.md`. Cero uso de `admin-client` o `withSystemBypassTx` en `src/modules/organizer-ops/**`.

## 2. Garantías implementadas (`AMB-P503-01` — dictamen `57472a8e`, `AC-J06-05`, `INV-10`, `NT-16`)

1. **Validación Zod (`src/shared/contracts/organizer-ops.ts`):**
   - `validateModalitiesCollection` aplicado tanto en `CreateEventDraftRequestSchema` como en `UpdateEventDraftRequestSchema`: rechaza con `422` nombres de modalidad duplicados (case-insensitive trimmed), `modality.id` duplicados y `priceTier.id` duplicados en todo el payload (incluso entre modalidades distintas).
   - `ModalityInputSchema` mantiene `maxQuantity <= capacityLimit` y valida `priceTier.label` único (case-insensitive trimmed) por modalidad.
   - `PriceTierInputSchema` mantiene `validFromUtc <= validUntilUtc`, desbordamiento `int32` y normaliza `id` UUID a minúsculas.
   - Se mantiene `.strictObject()` (`additionalProperties: false`) y el bloqueo `status -> 422 EVENT_STATUS_MUTATION_REQUIRES_TRANSITION_COMMAND`.
2. **Retirada del bloqueo temporal y política `INV-10` / `AC-J06-05`:**
   - Retirados `assertPatchPayloadDoesNotMutateModalities` y `eventModalitiesUpdateDeferredError`; `collectPatchedFieldKeys` incorpora `hasModalitiesField` e incluye `"modalities"` en `changedFieldKeys`.
   - **Orden de locks anti-deadlock (1 TX bajo `withRlsContext("authenticated", actor.userId)`):** `events FOR UPDATE` -> `event_modalities FOR UPDATE ORDER BY id ASC` -> `price_tiers FOR UPDATE ORDER BY id ASC` -> `event_private_ops FOR UPDATE` (cuando aplica).
   - **Anti-IDOR estricto (`404 NOT_FOUND` anti-enumeración):** rechaza `modality.id` ajeno al evento y `priceTier.id` ausente, de otra modalidad, de otro evento, de otra organización o adjuntado a una modalidad nueva, sin modificar filas.
   - **Integridad con inscripciones existentes (`409 EVENT_EDIT_INCOMPATIBLE_WITH_REGISTRATIONS`):**
     - `event.status IN ('CANCELLED', 'COMPLETED')` con `modalities` o campos públicos -> `409`.
     - `capacityLimit < max(reserved_count, activeCount(PENDING_PAYMENT|CONFIRMED))` -> `409`.
     - `maxQuantity < activeCount(PENDING_PAYMENT|CONFIRMED)` -> `409`.
     - Mutación de `amountCents`, `managementFeeCents` o `currency` en tramo con `PENDING_PAYMENT`/`CONFIRMED` -> `409`.
     - Borrado de modalidad o tramo con `PENDING_PAYMENT`/`CONFIRMED` o `reserved_count > 0` -> `409`.
     - **Hallazgo real en PGlite (`ON DELETE RESTRICT`):** PostgreSQL 17/PGlite lanza SQLSTATE **`23001` (`restrict_violation`)** en lugar de `23503` al violar `ON DELETE RESTRICT` por filas `DRAFT`/`CANCELLED`/`REFUNDED`. `isPgForeignKeyViolation` captura ambos (**`23503` y `23001`**), devuelve `409 EVENT_EDIT_INCOMPATIBLE_WITH_REGISTRATIONS` limpio sin filtrar texto crudo de PostgreSQL y revierte la transacción completa.
   - **Swaps seguros y unicidad:** borrados antes de actualizaciones/inserciones y renombrado temporal en 2 fases con `randomUUID()` cuando se intercambian nombres de modalidades o etiquetas de tramos; `23505` mapeado a `409 CONFLICT` sin detalles crudos PG.
   - **Compatibilidad RBAC/cross-tenant:** `ORG_VIEWER -> 403`, cross-tenant `DRAFT -> 404`, `PUBLISHED -> 403`.
3. **AuditLog (`0` PII):**
   - `PATCH` con `modalities` emite **`EVENT_CAPACITY_UPDATED`** (`oak-events.v1.json:611`) con `metadataSafe` libre de PII (`status`, IDs de modalidades creadas/actualizadas/borradas, conteos, `totalCapacityBefore`, `totalCapacityAfter`).
   - Cuando además (o únicamente) cambian campos escalares públicos o `privateOps`, se emite `EVENT_UPDATED` con nombres de campo cambiados.
4. **Decisión acotada sobre `loadModalitiesAndMedia` / `selectActivePriceTier`:**
   - `src/modules/registration/infrastructure/registration-repository.ts` está en `forbidden_paths`, y `loadModalitiesAndMedia` mantiene paridad con `catalog-repository.ts` y `registration-repository.ts` en selección por ventana de vigencia + menor `total_cents`. La verificación de `max_quantity` frente a `PENDING_PAYMENT`/`CONFIRMED` se aplica estrictamente en mutación `PATCH` bajo RLS (`registrations_select_self_or_org`).

## 3. Resultados verificados

- `format:check`: `PASS` (`All matched files use Prettier code style!`)
- `lint` (`--max-warnings=0`): `PASS` (`files=247, errors=0, warnings=0`)
- `typecheck`: `PASS` (`tsc --noEmit`, exit `0`)
- `test:contract`: `PASS (11/11)`
- `security:sca`: `PASS (high=0, critical=0, moderate=5, low=1)`
- `security:sast`: `PASS (6/6)`
- `security:secrets`: `PASS (files=626, findings=0, gitleaks=NOT_INSTALLED_IN_LOCAL_PATH)`
- `test:unit`: `PASS (29/29 files, 297/297 tests)`
- `test:coverage`: `PASS (29/29 files, 297/297 tests)`
  - **Global:** `98.71% L (6385/6468)` · `95.76% B (4904/5121)` · `99.31% F (1153/1161)` · `98.67% S (6464/6551)` (umbrales `85% L / 80% B`)
  - **Diff `P5-003` (`src/**`):** **`DIFF_LINES = 198/205 (96.59%)`** · **`DIFF_BRANCHES = 108/110 (98.18%)`** (umbral `G2 >= 90%`)
  - `src/shared/contracts/organizer-ops.ts`: `100% L (25/25) / 100% B (14/14)`
  - `src/modules/organizer-ops/domain/modalities-sync.ts`: `100% L (87/87) / 100% B (51/51)`
  - `src/modules/organizer-ops/domain/organizer-events.ts`: `100% L (4/4) / 100% B (2/2)`
  - `src/modules/organizer-ops/domain/organizer-ops-errors.ts`: `100% L (3/3) / 100% B (0/0)`
  - `src/modules/organizer-ops/application/organizer-events-service.ts`: `100% L (1/1) / 100% B (5/5)`
  - `src/modules/organizer-ops/infrastructure/organizer-events-repository.ts`: `91.76% L (78/85) / 94.74% B (36/38)`
- `corepack pnpm exec vitest run --project integration --no-file-parallelism --reporter=default`: `PASS (12/12 files, 64/64 tests)` — incluye `organizer-modalities-tiers.test.ts` (4/4) y `organizer-events-crud.test.ts` (3/3)
- `build`: `PASS` (`ƒ /api/v1/pro/events/[eventId]`, `ƒ /api/v1/pro/events/[eventId]/preview`, `ƒ /api/v1/pro/organizations/[organizationId]/events`)

## 4. Rollback y estado

- **Rollback:** `git revert <merge_sha>` sobre `master` (sin migraciones ni pérdida de esquema).
- **Estado:** `DESARROLLO` (PR sin autoaprobación ni merge; pendiente de revisión independiente por `arquitecto-seguridad` y veredicto de `release-guardian`).