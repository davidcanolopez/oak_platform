# Resumen de evidencia — P5-009 (Resumen operativo y analítica de evento, `UC-OPS-01` + `UC-OPS-11`)

## 1. Alcance implementado

- **Rama:** `feat/p5-009-event-analytics` (creada desde `master @ 231d81c39c90d85388fcb0a28c4b06b10471dd8c`, `P5-008 #70`).
- **Owner:** `backend-datos` · **Reviewer independiente:** `arquitecto-seguridad` (`PENDIENTE`) · **Release Guardian:** `release-guardian` (`PENDIENTE`).
- **Archivos creados/modificados (12):**
  - `src/modules/organizer-ops/domain/organizer-analytics.ts` *(nuevo)*
  - `src/modules/organizer-ops/application/organizer-analytics-service.ts` *(nuevo)*
  - `src/modules/organizer-ops/infrastructure/organizer-analytics-repository.ts` *(nuevo — SQL read-only con CTEs sin fan-out)*
  - `src/modules/organizer-ops/index.ts` *(aditivo: +122 líneas, 0 borrados)*
  - `src/app/api/v1/pro/organizations/[organizationId]/summary/route.ts` *(nuevo — `UC-OPS-01`)*
  - `src/app/api/v1/pro/events/[eventId]/analytics/route.ts` *(nuevo — `UC-OPS-11`)*
  - `tests/unit/organizer-analytics.test.ts` *(nuevo)*
  - `tests/integration/organizer-analytics.test.ts` *(nuevo)*
  - `docs/agentic/packets/P5-009.md` *(nuevo)*
  - `docs/evidence/W05/P5-009/{summary.md,approvals.md,commands.txt}` *(nuevo)*

**`0` archivos tocados fuera de `allowed_paths`.** Sin cambios en `src/modules/payments/**`, `src/modules/communications/**`, `organizer-events-repository.ts`, `participants-csv-repository.ts`, `src/shared/contracts/organizer-ops.ts`, `supabase/migrations/**`, `package.json`, `pnpm-lock.yaml`, `docs/architecture/contracts/**` ni `docs/agentic/TASK_BOARD.md`.

## 2. Garantías implementadas (`37d47cef` / `AMB-P509-01..07`)

1. **`AMB-P509-01` (Opción B, sin fan-out, enteros `EUR`):**
   - `grossTestRevenueCents`: `COALESCE(SUM(p.amount_cents) FILTER (WHERE p.status IN ('SUCCEEDED', 'REFUNDED') AND p.mode = 'test' AND p.currency = 'EUR' AND r.currency = 'EUR' AND r.status IN ('CONFIRMED', 'CANCELLED', 'REFUNDED')), 0)::bigint::text`.
   - `refundedTestRevenueCents`: mismo filtro con `p.status = 'REFUNDED'`.
   - CTEs independientes de 1 fila (`event_counts`/`capacity_totals`, `reg_counts`, `payment_totals`) combinadas con `CROSS JOIN`: `0` fan-out entre modalidades, inscripciones y pagos (probado con 2 modalidades y 2 `FAILED` + 1 `SUCCEEDED` en la misma inscripción).
2. **`AMB-P509-02` (Rama B excluida):** `0` lecturas a `payment_webhook_events`, `0` `withSystemBypassTx` / `admin-client`. Todas las consultas corren bajo `withRlsContext({ kind: "authenticated", userId })` y `FORCE RLS`.
3. **`AMB-P509-03`:** SQL read-only confinado en `src/modules/organizer-ops/infrastructure/organizer-analytics-repository.ts`, `0` escrituras en `audit_logs`, `0` migraciones SQL nuevas.
4. **`AMB-P509-04` (ocupación, capacidad y `modalidadId`):**
   - `Math.min(100, Math.max(0, Math.round((reservedCount / capacityLimit) * 100)))`.
   - `capacityLimit <= 0` (p. ej. evento sin modalidades) -> `422 ANALYTICS_EVENT_HAS_NO_CAPACITY`.
   - `modalidadId` inexistente, de otro evento misma org o de otro tenant -> `404` sin filtrar existencia.
5. **`AMB-P509-05`:** `summary` cumple estrictamente `OrganizerWorkspaceSummaryResponse` (`additionalProperties: false`) agregando los 5 estados de evento (`DRAFT`, `PUBLISHED`, `CLOSED`, `CANCELLED`, `COMPLETED`); `analytics` cumple estrictamente `EventAnalyticsResponse` (`additionalProperties: false`) devolviendo los 4 estados de inscripción no-`DRAFT` (`confirmedCount`, `pendingPaymentCount`, `cancelledCount`, `refundedCount`).
6. **`AMB-P509-06` (literal exacto):** `testModeNoticeEs` = `"Importes simulados en modo de prueba (EUR). No representan cobros reales ni incluyen reembolsos automáticos por conflicto tardío de Stripe."`
7. **`AMB-P509-07` (validación estricta, `bigint`, RBAC, rate limit y cabeceras):**
   - `400 MALFORMED_REQUEST` en UUID inválido o `__proto__`/`constructor`/`prototype`.
   - `422 VALIDATION_ERROR` en query desconocida o duplicada (incluida **cualquier query** no vacía en `summary`).
   - `parsePgNonNegativeSafeInt`: regex `/^[0-9]+$/` + `BigInt(raw) <= BigInt(Number.MAX_SAFE_INTEGER)` **antes** de `Number(...)`; falla cerrado `500 INTERNAL_ERROR` sin fuga de valor/SQL.
   - RBAC real (`rbac-policy.ts`): `ORG_OWNER`, `ORG_MANAGER`, `ORG_VIEWER` `ACTIVE` -> `200`; `ANONYMOUS` -> `401`; `ATHLETE`, `ADMIN`, `INVITED`, `REVOKED`, org `SUSPENDED` y cross-tenant -> `403` (excepto `DRAFT` cross-tenant -> `404`).
   - Rate limit `pro-read-60rpm` (`60 req / 60s`), `61ª` devuelve `429 TOO_MANY_REQUESTS` + `Retry-After` + `Cache-Control: no-store`.
   - Cabeceras `buildBaseHeaders`: `Cache-Control: no-store`, `Vary: Cookie`, `x-correlation-id`, `x-oak-correlation-id`.

## 3. Resultados verificados

- `format:check`: `PASS` (`All matched files use Prettier code style!`)
- `lint` (`--max-warnings=0`): `PASS` (`files=373, errors=0, warnings=0`)
- `typecheck`: `PASS` (`tsc --noEmit`, exit `0`)
- `test:contract`: `PASS (11/11)`
- `security:sast`: `PASS (6/6)` (`ESLint exit=0`, `tsc --noEmit exit=0`, `0` bypass violations, `0` UI boundary violations)
- `security:secrets`: `PASS (files=816, findings=0, gitleaks=NOT_INSTALLED_IN_LOCAL_PATH)`
- `test:coverage` (`--project unit`): `PASS (48/48 files, 442/442 tests, 106.98s)`
  - **Global:** `98.64% L (10449/10593)` · `95.42% B (8215/8609)` · `99.08% F (1842/1859)` · `98.61% S (10612/10761)`
  - **Diff `P5-009` (`src/`):** **`100.00% L (135/135)` · `100.00% B (68/68)`** (supera `>= 90% L y B`)
  - `domain/organizer-analytics.ts`: `L=39/39 (100%) · B=26/26 (100%) · F=9/9 (100%)`
  - `application/organizer-analytics-service.ts`: `L=35/35 (100%) · B=18/18 (100%) · F=2/2 (100%)`
  - `infrastructure/organizer-analytics-repository.ts`: `L=26/26 (100%) · B=10/10 (100%) · F=5/5 (100%)`
  - `src/app/api/v1/pro/organizations/[organizationId]/summary/route.ts`: `L=4/4 (100%) · B=0/0 (100%) · F=1/1 (100%)`
  - `src/app/api/v1/pro/events/[eventId]/analytics/route.ts`: `L=4/4 (100%) · B=0/0 (100%) · F=1/1 (100%)`
  - `src/modules/organizer-ops/index.ts` *(diff `>=950`)*: `L=27/27 (100%) · B=14/14 (100%)`
- Integración PGlite `FORCE RLS`:
  - `corepack pnpm exec vitest run --project integration --no-file-parallelism --reporter=default`: `PASS (22/22 files, 100/100 tests, 335.68s)` incl. `organizer-analytics.test.ts` (`4/4` en `10522ms`).
- `build`: `PASS` (`Next.js 16.4.6 Turbopack`; rutas dinámicas activas `ƒ /api/v1/pro/events/[eventId]/analytics` y `ƒ /api/v1/pro/organizations/[organizationId]/summary`).

## 4. Riesgos residuales, limitaciones y rollback

- **Limitación conocida (`AMB-P509-02`):** Los reembolsos automáticos por conflicto tardío Rama B (`LATE_SETTLEMENT_CONFLICT`) no son visibles bajo `FORCE RLS authenticated` y quedan explícitamente excluidos y advertidos en `testModeNoticeEs`.
- **`gitleaks`:** no instalado en el `PATH` local (`secretlint` y reglas deterministas `OAK` ejecutados con `0` hallazgos).
- **Rollback:** `git revert <merge_sha>` sobre `master` (sin migraciones ni mutación de esquema).
- **Estado:** `DESARROLLO` (PR sin autoaprobación ni merge; pendiente de revisión independiente por `arquitecto-seguridad` y veredicto de `release-guardian`).
