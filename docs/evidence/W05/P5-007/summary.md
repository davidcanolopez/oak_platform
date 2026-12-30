# Resumen de evidencia — P5-007 (Consulta paginada de participantes por evento, `UC-OPS-09`)

## 1. Alcance implementado

- **Rama:** `feat/p5-007-event-participants` (creada desde `master @ 6c6ddd2b90fba2db4ddb3ff58178563c95934222`).
- **Owner:** `backend-datos` · **Reviewer independiente:** `arquitecto-seguridad` (`PENDIENTE`) · **Release Guardian:** `release-guardian` (`PENDIENTE`).
- **Archivos creados/modificados (11):**
  - `src/modules/organizer-ops/domain/organizer-participants.ts` *(nuevo)*
  - `src/modules/organizer-ops/application/organizer-participants-service.ts` *(nuevo)*
  - `src/modules/organizer-ops/infrastructure/organizer-participants-repository.ts` *(nuevo)*
  - `src/modules/organizer-ops/index.ts` *(wiring aditivo y export `executeListEventParticipantsRoute`)*
  - `src/app/api/v1/pro/events/[eventId]/participants/route.ts` *(nuevo)*
  - `tests/unit/organizer-participants.test.ts` *(nuevo)*
  - `tests/integration/organizer-participants.test.ts` *(nuevo)*
  - `docs/agentic/packets/P5-007.md` *(nuevo)*
  - `docs/evidence/W05/P5-007/{summary.md,approvals.md,commands.txt}` *(nuevo)*

**`0` archivos tocados fuera de `allowed_paths`.** Sin cambios en `organizer-events-repository.ts`, `organizer-events-service.ts`, `src/shared/contracts/**`, `supabase/migrations/**`, `scripts/security/run-sast.ts`, `tests/integration/{db-schema-migrations,rls-isolation}.test.ts`, `src/modules/communications/**` ni `TASK_BOARD.md`. **`0` `withSystemBypassTx` / `admin-client`**, **`0` `JOIN public.users`**, **`0` `event_private_ops` / `payments`**, **`0` PII en logs estructurados** y **`0` filas en `audit_logs`**.

## 2. Garantías implementadas (`DoR PASS` `18b285cd` / `AMB-P507-01..04`)

1. **Contrato exacto `GET /api/v1/pro/events/{eventId}/participants` (`operationId: listEventParticipants`):**
   - `ROUTE_HANDLER` dinámico con `pro-read-60rpm` (`assertOrganizerEventsReadRateLimit`, `429` + `Retry-After`).
   - Query params estrictos reutilizando `extractListQueryObject`: `modalidadId` (UUID normalizado a lowercase, opcional), `estado` (`CONFIRMED | PENDING_PAYMENT | CANCELLED | REFUNDED`, opcional — `DRAFT` e inválidos -> `422`), `pagina` (entero `>= 1`, default `1`), `pageSize` (entero `1..50`, default `25`, `> 50` -> `422` sin clamp silencioso), desconocidos/duplicados -> `422`, `__proto__`/`constructor`/`prototype` -> `400`, path `eventId` inválido -> `400 MALFORMED_REQUEST`.
   - `OrganizerParticipantsListResponse` (`z.strictObject`, `<= 50` filas): `{ items, pagina, pageSize, totalItems, totalPages (`0` si `totalItems === 0`, si no `Math.ceil`) }`.
   - `OrganizerParticipantRowDto` (`z.strictObject`, exactamente 16 campos): `registrationId`, `registrationCode`, `status`, `eventModalityId`, `modalityName`, `totalCents`, `currency`, `confirmedAtUtc`, `fullName`, `email` (`ReservedOrValidEmail` sin enmascarar), `phone`, `emergencyContact`, `clubOrTeam`, `documentType: null`, `documentNumber: null`, `anonymizedAtUtc`. Excluidos estrictamente: `birthDate`, `userId`, `EventPrivateOps`, `payments`.
   - Cabeceras: `Cache-Control: no-store`, `Vary: Cookie`, `x-oak-correlation-id` y alias `x-correlation-id`.
2. **Integridad SQL y `AMB-P507-01..04`:**
   - `AMB-P507-01`: filtro por defecto `r.status IN ('CONFIRMED', 'PENDING_PAYMENT', 'CANCELLED', 'REFUNDED')` + `INNER JOIN public.registration_participants rp ON rp.registration_id = r.id` en `COUNT(*)` y listado (`COUNT === items`). Orden determinista `r.confirmed_at_utc DESC NULLS LAST, r.created_at_utc DESC, r.id ASC`.
   - `AMB-P507-02`: `modalidadId` UUID válido inexistente o de otro evento devuelve `200 { items: [], pagina, pageSize, totalItems: 0, totalPages: 0 }` (anti-enumeración).
   - `AMB-P507-03`: RBAC `org:participants:read` (`ORG_OWNER | ORG_MANAGER | ORG_VIEWER` activos) vía `organizerEventsRepository.findEventOwnershipHeader` + `requireOrgMembership(..., "org:participants:read", ..., { hideExistenceAsNotFound: false })`: anónimo `401`, `ADMIN`/`ATHLETE`/`INVITED`/`REVOKED`/`SUSPENDED`/cross-tenant `PUBLISHED` -> `403`, cross-tenant `DRAFT`/UUID inexistente -> `404`. Defensa en profundidad en el repositorio: `INNER JOIN public.organizations o ON o.id = e.organization_id AND o.status = 'ACTIVE'` y `e.organization_id = $2::uuid`, exclusivamente bajo `withRlsContext({ kind: "authenticated", userId })`.
   - `AMB-P507-04`: paridad completa de lectura para `ORG_OWNER`, `ORG_MANAGER` y `ORG_VIEWER`; filas anonimizadas `BR-01` devuelven el snapshot ya anonimizado en `registration_participants` sin `JOIN public.users` ni fallback.
3. **Observabilidad segura:**
   - `emitStructuredLog` (`organizer_ops.participants.listed`) emite únicamente `organizationId`, `eventId`, `hasModalityFilter`, `statusFilter`, `pagina`, `pageSize`, `itemCount`, `totalItems`. Cero PII.

## 3. Resultados verificados

- `format:check`: `PASS` (`All matched files use Prettier code style!`)
- `lint` (`--max-warnings=0`): `PASS` (`files=327, errors=0, warnings=0`)
- `typecheck`: `PASS` (`tsc --noEmit`, exit `0`)
- `test:contract`: `PASS (11/11)`
- `security:sca`: `PASS (high=0, critical=0, moderate=6, low=1)`
- `security:sast`: `PASS (6/6)`
- `security:secrets`: `PASS (files=747, findings=0, gitleaks=NOT_INSTALLED_IN_LOCAL_PATH)`
- `test:coverage` (paralelismo por defecto): `PASS (42/42 files, 373/373 tests)`
  - **Global:** `98.73% L (8962/9077)` · `95.57% B (6990/7314)` · `99.03% F (1636/1652)` · `98.71% S (9110/9229)` (umbrales `>= 85% L / 80% B`)
  - **Diff `P5-007` (`src/`):** **`100.00% L (79/79)` · `91.67% B (33/36)`** (umbral `>= 90% L y B`)
  - `src/app/api/v1/pro/events/[eventId]/participants/route.ts`: `L=4/4 (100.00%) B=0/0 (100.00%)`
  - `src/modules/organizer-ops/domain/organizer-participants.ts`: `L=18/18 (100.00%) B=6/6 (100.00%)`
  - `src/modules/organizer-ops/application/organizer-participants-service.ts`: `L=17/17 (100.00%) B=10/10 (100.00%)`
  - `src/modules/organizer-ops/infrastructure/organizer-participants-repository.ts`: `L=27/27 (100.00%) B=12/12 (100.00%)`
  - `src/modules/organizer-ops/index.ts` *(diff)*: `L=13/13 (100.00%) B=5/8 (62.50%)` *(3 ramas `??` de fallback hacia factorías PG por defecto)*
- `corepack pnpm exec vitest run --project integration --no-file-parallelism --reporter=default`: `PASS (19/19 files, 89/89 tests)` — incluye `organizer-participants.test.ts` (`4/4`)
- `build`: `PASS` (`Next.js 16.4.6 Turbopack`; ruta activa `ƒ /api/v1/pro/events/[eventId]/participants`)

## 4. Rollback y estado

- **Rollback:** `git revert <merge_sha>` sobre `master` (sin migraciones ni pérdida de esquema).
- **Estado:** `DESARROLLO` (PR sin autoaprobación ni merge; pendiente de revisión independiente por `arquitecto-seguridad` y veredicto de `release-guardian`).
