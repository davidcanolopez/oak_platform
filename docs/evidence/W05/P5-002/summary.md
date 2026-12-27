# Resumen de evidencia — P5-002 (Backend CRUD de borradores de evento `UC-OPS-02..06`)

## 1. Alcance implementado

- **Rama:** `feat/p5-002-event-drafts` (creada desde `origin/master @ 504b9e7d3ae20804da0d321c6568323fcf1fcf86`).
- **Owner:** `backend-datos` · **Reviewer independiente:** `arquitecto-seguridad` (`PENDIENTE`) · **Release Guardian:** `release-guardian` (`PENDIENTE`).
- **Archivos creados (17):**
  - `src/shared/contracts/organizer-ops.ts`
  - `src/modules/organizer-ops/domain/organizer-events.ts`
  - `src/modules/organizer-ops/domain/organizer-ops-errors.ts`
  - `src/modules/organizer-ops/application/organizer-events-service.ts`
  - `src/modules/organizer-ops/infrastructure/organizer-events-rate-limiter.ts`
  - `src/modules/organizer-ops/infrastructure/organizer-events-repository.ts`
  - `src/modules/organizer-ops/index.ts`
  - `src/app/api/v1/pro/organizations/[organizationId]/events/route.ts`
  - `src/app/api/v1/pro/events/[eventId]/route.ts`
  - `src/app/api/v1/pro/events/[eventId]/preview/route.ts`
  - `tests/unit/organizer-events-domain.test.ts`
  - `tests/unit/organizer-events-routes.test.ts`
  - `tests/integration/organizer-events-crud.test.ts`
  - `docs/agentic/packets/P5-002.md`
  - `docs/evidence/W05/P5-002/{summary.md,approvals.md,commands.txt}`

**`0` archivos modificados fuera de `allowed_paths`.** `0` cambios en `media/route.ts`, `src/modules/{organization,athlete,catalog,registration,identity,audit-observability}/**`, `src/shared/contracts/{http-errors,madrid-municipalities,athlete,catalog,organization}.ts`, `src/shared/infrastructure/db/**`, `src/shared/env.ts`, `supabase/migrations/**`, `oak-api.v1.json`, `scripts/**`, `package.json`, `pnpm-lock.yaml` ni `TASK_BOARD.md`.

## 2. Garantías funcionales, contractuales y de seguridad

1. **Aislamiento RLS sin bypass (`0` `admin-client` / `withSystemBypassTx`):**
   - Todas las lecturas y escrituras en `src/modules/organizer-ops/**` usan exclusivamente `withRlsContext({ kind: "authenticated", userId: actor.userId }, ...)`.
   - Verificado mediante aserción estática en `tests/integration/organizer-events-crud.test.ts` y SAST `6/6`.
2. **5 endpoints exactos (`Cache-Control: no-store`, `Vary: Cookie`, `X-Correlation-Id`/`x-correlation-id`, `assertSameOriginMutation` en `POST`/`PATCH`, rate limit `pro-read-60rpm` / `pro-write-20rpm` por SHA-256 de `userId` antes de parsear/BD):**
   - `GET /api/v1/pro/organizations/{organizationId}/events` (`UC-OPS-02`): `org:events:read`, paginación `1..50` (default `25`, `>50 -> 422`), filtro `estado?`, `OrganizerEventListResponse` con `confirmedCount` sin producto cartesiano.
   - `POST /api/v1/pro/organizations/{organizationId}/events` (`UC-OPS-03`): `org:events:write` (`ORG_VIEWER -> 403`), canonización de municipio (`formatMadridMunicipalityLabel(normalizeMadridMunicipality(...))`), **`AMB-P502-01`** fallback server-side de `publicContactEmail` a `organizations.public_contact_email` cuando se omite (inválido/`""`/`null` -> `422`), `status='DRAFT'`, `published_at_utc=NULL`, `region='Comunidad de Madrid'`, `timezone='Europe/Madrid'`, `event_private_ops`, `event_modalities` (`reserved_count=0`), `price_tiers` (`EUR` enteros, `total_cents = amount_cents + management_fee_cents`, `maxQuantity <= capacityLimit`) y `AuditLog EVENT_DRAFT_CREATED` en 1 TX (`23505 -> 409`). Devuelve `201` `OrganizerEventPrivateDetail` (19 claves exactas).
   - `GET /api/v1/pro/events/{eventId}` (`UC-OPS-04`): consulta bajo RLS (`DRAFT` ajeno para miembro de otra org -> `404` anti-enumeración; `PUBLISHED` ajeno -> `403`; `ATHLETE`/`INVITED`/`REVOKED`/`ADMIN` -> `403`; `ANONYMOUS` -> `401`) + `org:events:read`. Único endpoint que devuelve `EventPrivateOps` + `publishChecklist` (`MissingChecklistItemSchema`).
   - `PATCH /api/v1/pro/events/{eventId}` (`UC-OPS-06`): `org:events:write`. **`AMB-P502-03`:** si el JSON contiene propiedad propia `status`, devuelve **`422 EVENT_STATUS_MUTATION_REQUIRES_TRANSITION_COMMAND`**. Si intenta mutar `modalities`, rechaza explícitamente con **`409 CONFLICT`** (diferido a `P5-003`, junto con `EVENT_CAPACITY_UPDATED`). Valida ventana de fechas combinada con fila bloqueada `FOR UPDATE` (`422`), bloquea mutación de campos públicos en `CANCELLED`/`COMPLETED` (`409`), actualiza parcialmente `event_private_ops` y registra `AuditLog EVENT_UPDATED` (solo nombres de campo cambiados, `0` PII/valores).
   - `GET /api/v1/pro/events/{eventId}/preview` (`UC-OPS-05`): `org:events:read`, devuelve `OrganizerEventPreview` (19 claves exactas, `interactiveCtaDisabledInPreview: true`, `isDraftPreviewBanner: status === "DRAFT"`), **nunca** ejecuta SQL contra `event_private_ops` ni proyecta `organizationId`, `privateOps` ni `publishChecklist`.
3. **Diferidos explícitos:** `POST /media` (`UC-OPS-07`, `AMB-P502-02`), `DELETE` borrador, transiciones `publish/unpublish/close/complete/cancel` (`P5-004`) y edición granular de modalidades/cupos/tarifas post-creación + `EVENT_CAPACITY_UPDATED` (`P5-003`).

## 3. Resultados verificados

- `format:check`: `PASS` (`All matched files use Prettier code style!`)
- `lint` (`--max-warnings=0`): `PASS` (`files=210, errors=0, warnings=0`)
- `typecheck`: `PASS` (`tsc --noEmit` exit `0`)
- `test:contract`: `PASS (11/11)`
- `security:sca`: `PASS (high=0, critical=0, moderate=5, low=1)`
- `security:sast`: `PASS (6/6)`
- `security:secrets`: `PASS (files=575, findings=0, gitleaks=NOT_INSTALLED_IN_LOCAL_PATH)`
- `test:unit`: `PASS (253/253 tests, 0 failures, 0 errors)`
- `test:coverage`: `PASS`
  - Global: `98.65% L / 94.37% B / 99.24% F / 98.59% S` (umbrales `85% L / 80% B`)
  - `src/shared/contracts/organizer-ops.ts`: `100% L / 100% B / 100% F / 100% S`
  - `src/modules/organizer-ops/domain/organizer-events.ts`: `100% L / 100% B / 100% F / 100% S`
  - `src/modules/organizer-ops/domain/organizer-ops-errors.ts`: `100% L / 100% B / 100% F / 100% S`
  - `src/modules/organizer-ops/application/organizer-events-service.ts`: `100% L / 100% B / 100% F / 100% S`
  - `src/modules/organizer-ops/infrastructure/organizer-events-rate-limiter.ts`: `100% L / 100% B / 100% F / 100% S`
  - `src/modules/organizer-ops/index.ts`: `100% L / 71.79% B / 100% F / 100% S` (fallbacks `overrides?.xxx ?? default`)
  - `src/modules/organizer-ops/infrastructure/organizer-events-repository.ts`: `97% L / 86.32% B / 100% F / 97.02% S`
  - `src/app/api/v1/pro/organizations/[organizationId]/events/route.ts`: `100% L / 100% B / 100% F / 100% S`
  - `src/app/api/v1/pro/events/[eventId]/route.ts`: `100% L / 100% B / 100% F / 100% S`
  - `src/app/api/v1/pro/events/[eventId]/preview/route.ts`: `100% L / 100% B / 100% F / 100% S`
- `vitest run --project integration --no-file-parallelism --reporter=default`: `PASS (10/10 files, 57/57 tests)`
- `build`: `PASS` (`ƒ /api/v1/pro/events/[eventId]`, `ƒ /api/v1/pro/events/[eventId]/preview`, `ƒ /api/v1/pro/organizations/[organizationId]/events`)

## 4. Rollback y notas

- **Rollback:** `git revert <merge_sha>` sobre `master` (sin migraciones ni pérdida de datos).
- **Notas de seguridad:** (1) Rate limiter en memoria reutilizado de `identity` (`getDefaultAuthRateLimiter`); para multi-instancia en producción requiere store distribuido. (2) Los textos se sirven únicamente como JSON (`Content-Type: application/json`), rechazando caracteres de control en todos los campos y `<`/`>` en campos cortos de una línea (`title`, `locationName`, `name`, `label`, `privateOpsPhone`); la UI (`P5-005+`) debe renderizar siempre mediante nodos de texto escapados por React.
- **Estado:** `DESARROLLO` (PR sin autoaprobación ni merge).
