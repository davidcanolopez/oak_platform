# Resumen de evidencia — P5-008 (Exportación CSV de participantes por evento, `UC-OPS-10`)

## 1. Alcance implementado

- **Rama:** `feat/p5-008-participants-csv-export` (creada desde `master @ 3f24e9d00f7e8b8cdd0651d06cb85cc6271db67a`).
- **Owner:** `backend-datos` · **Reviewer independiente:** `arquitecto-seguridad` (`PENDIENTE`) · **Release Guardian:** `release-guardian` (`PENDIENTE`).
- **Archivos creados/modificados (13):**
  - `src/modules/organizer-ops/domain/participants-csv.ts` *(nuevo)*
  - `src/modules/organizer-ops/application/export-participants-csv.ts` *(nuevo)*
  - `src/modules/organizer-ops/infrastructure/participants-csv-repository.ts` *(nuevo — helper `insertParticipantsExportAuditLog` propio)*
  - `src/modules/organizer-ops/infrastructure/organizer-events-rate-limiter.ts` *(aditivo: `pro-csv-export-10per5m`)*
  - `src/modules/organizer-ops/index.ts` *(aditivo: exports + `executeExportEventParticipantsCsvRoute`)*
  - `src/app/api/v1/pro/events/[eventId]/participants/export.csv/route.ts` *(nuevo)*
  - `tests/unit/participants-csv.test.ts` *(nuevo)*
  - `tests/unit/participants-csv-branches.test.ts` *(nuevo)*
  - `tests/integration/organizer-csv-export.test.ts` *(nuevo)*
  - `docs/agentic/packets/P5-008.md` *(nuevo)*
  - `docs/evidence/W05/P5-008/{summary.md,approvals.md,commands.txt}` *(nuevo)*

**`0` archivos tocados fuera de `allowed_paths`.** Sin cambios en `organizer-events-repository.ts`, `domain/organizer-participants.ts`, `infrastructure/organizer-participants-repository.ts`, `src/shared/contracts/organizer-ops.ts`, `src/modules/{organization,payments,registration,audit-observability}/**`, `src/app/pro/**`, `src/components/**`, `supabase/migrations/**`, `admin-client.ts`, `scripts/security/run-sast.ts`, `docs/architecture/contracts/**` ni `docs/agentic/TASK_BOARD.md`.

## 2. Garantías implementadas (`DoR PASS` `37d47cef` / `AMB-P508-01..07`)

1. **`AMB-P508-01` (12 columnas fijas, whitelist, `BR-01`, orden):**
   - Encabezado exacto: `codigo_inscripcion,modalidad,estado,nombre_completo,email,club_equipo,telefono,contacto_emergencia,importe_centimos,moneda,fecha_confirmacion_madrid,anonimizado_en_madrid`.
   - Proyección defensiva `BR-01` si `anonymized_at_utc IS NOT NULL`: `'Participante Anonimizado'`, `deleted-${registrationId}@anon.oak.invalid` y `""` en `club_equipo`, `telefono`, `contacto_emergencia` (probado en integración con PII residual deliberada en BD).
   - SQL whitelist (`0` `SELECT *`, `INNER JOIN public.registration_participants`, `0` `JOIN public.users`, `0` `DRAFT`, `0` `birth_date`/`r.user_id`/`document_type`/`document_number`/`event_private_ops`/`public.payments`), exclusivamente bajo `withRlsContext({ kind: "authenticated", userId })` (`0` `withSystemBypassTx` / `admin-client`).
   - Orden determinista: `ORDER BY r.confirmed_at_utc ASC NULLS LAST, r.created_at_utc ASC, r.id ASC`.
2. **`AMB-P508-02` (RFC 4180 estricto sin BOM):** coma `,`, `CRLF` (`\r\n`), UTF-8 **sin BOM**, `Content-Type: text/csv; charset=utf-8`.
3. **`AMB-P508-03` (`NT-08` CSV formula injection):** `trimmedLead = value.replace(/^[\s\uFEFF\u200B-\u200D\u00A0]+/u, "")`; antepone `'` si `/^[\t\r\n]/.test(value)` o `/^[=+\-@]/.test(trimmedLead)`, seguido de escape RFC 4180. `importe_centimos` entero no negativo sin signo. **`100.00% L (87/87) / 100.00% B (41/41)`** en `domain/participants-csv.ts`.
4. **`AMB-P508-04` (Tope y streaming):** `MAX_CSV_EXPORT_ROWS = 10_000`, consulta `LIMIT 10001`. Si `rows.length > 10_000` -> `422 CSV_EXPORT_LIMIT_EXCEEDED` (`0` CSV, `0` `AuditLog`). Si `<= 10_000` -> inserta exactamente `1` `AuditLog` en la misma transacción antes de emitir `ReadableStream<Uint8Array>` en lotes de `500` filas (si falla `AuditLog`, rollback fail-closed `500`, `0` CSV).
5. **`AMB-P508-05` (Fechas DST e importes):** `fecha_confirmacion_madrid` y `anonimizado_en_madrid` en ISO-8601 con offset DST real de `Europe/Madrid` (`+01:00` invierno / `+02:00` verano; `""` si `null`), `importe_centimos` entero + `moneda` (`EUR`).
6. **`AMB-P508-06` (Códigos HTTP y `modalidadId`):** `eventId` inválido o `__proto__`/`constructor`/`prototype` -> `400 MALFORMED_REQUEST`; duplicados, desconocidos, `estado=DRAFT`/inválido, `modalidadId` inválido -> `422 VALIDATION_ERROR`; `modalidadId` UUID válido ajeno/inexistente -> `200` solo cabecera (`0` filas) + `1` `AuditLog` (`rowCount: 0, hasModalityFilter: true`); exceso `> 10_000` -> `422 CSV_EXPORT_LIMIT_EXCEEDED`.
7. **`AMB-P508-07` (`AuditLog`, RBAC, rate limit y cabeceras):**
   - `0` `audit_logs` en toda denegación (`401/403/404/429/400/422`, incluido `ORG_VIEWER 403`). En `200`: exactamente `1` `PARTICIPANTS_EXPORTED_CSV` (`resource_type = 'Event'`, `resource_id = eventId`, `organization_id`, `actor_role IN ('ORG_OWNER','ORG_MANAGER')`, `metadata_safe = { flow: 'participants_csv_export', rowCount, hasModalityFilter, statusFilter, format: 'rfc4180_utf8' }`, validado por `assertAuditMetadataSafe` + `scrubAuditMetadata`).
   - RBAC `org:participants:export_csv` (`hideExistenceAsNotFound: false`): `ORG_OWNER`/`ORG_MANAGER` `ACTIVE` -> `200`; `ORG_VIEWER` (`D1-10`), `ADMIN`, `ATHLETE`, `INVITED`, `REVOKED`, org `SUSPENDED`, cross-tenant no-`DRAFT` -> `403`; `ANONYMOUS` -> `401`; cross-tenant `DRAFT`/inexistente -> `404`. Defensa en profundidad en SQL con `INNER JOIN public.organizations o ... AND o.status = 'ACTIVE'`.
   - Rate limit `pro-csv-export-10per5m` (`10 req / 300_000 ms`, clave `hashRateLimitIdentifier("pro-csv-export:" + userId)`) evaluado tras auth/authz y antes de query/`AuditLog` -> `11ª` req devuelve `429` + `Retry-After` + `Cache-Control: no-store`.
   - Cabeceras `200`: `Content-Type: text/csv; charset=utf-8`, `Content-Disposition: attachment; filename="participantes-<slug>.csv"` (`[a-z0-9-]+`, max 64, fallback `"evento"`), `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`, `Vary: Cookie`, `x-oak-correlation-id`, `x-correlation-id`.

## 3. Resultados verificados

- `format:check`: `PASS` (`All matched files use Prettier code style!`)
- `lint` (`--max-warnings=0`): `PASS` (`files=358, errors=0, warnings=0`)
- `typecheck`: `PASS` (`tsc --noEmit`, exit `0`)
- `test:contract`: `PASS (11/11)`
- `security:sca`: `PASS (high=0, critical=0, moderate=6, low=1)`
- `security:sast`: `PASS (6/6)`
- `security:secrets`: `PASS (files=787, findings=0, gitleaks=NOT_INSTALLED_IN_LOCAL_PATH)`
- `test:coverage` (`--project unit`): `PASS (46/46 files, 420/420 tests)`
  - **Global:** `98.58% L (10015/10159)` · `95.31% B (7873/8260)` · `99.05% F (1783/1800)` · `98.55% S (10178/10327)`
  - **Diff `P5-008` (`src/`):** **`100.00% L (178/178)` · `93.98% B (78/83)`** (supera `>= 90% L y B`)
  - `src/modules/organizer-ops/domain/participants-csv.ts`: **`L=87/87 (100.00%) · B=41/41 (100.00%) · F=17/17 (100.00%)`**
  - `src/modules/organizer-ops/application/export-participants-csv.ts`: **`L=19/19 (100.00%) · B=12/12 (100.00%) · F=1/1 (100.00%)`**
  - `src/modules/organizer-ops/infrastructure/participants-csv-repository.ts`: **`L=37/37 (100.00%) · B=16/16 (100.00%) · F=6/6 (100.00%)`**
  - `src/modules/organizer-ops/infrastructure/organizer-events-rate-limiter.ts`: **`L=14/14 (100.00%) · B=6/6 (100.00%) · F=4/4 (100.00%)`** *(diff: `4/4 L, 2/2 B`)*
  - `src/app/api/v1/pro/events/[eventId]/participants/export.csv/route.ts`: **`L=6/6 (100.00%) · B=2/2 (100.00%) · F=1/1 (100.00%)`**
  - `src/modules/organizer-ops/index.ts` *(diff)*: **`L=25/25 (100.00%) · B=5/10 (50.00%)`** *(5 ramas `??` de fallback a factorías PG/limiter/`new Date()`)*
- Integración PGlite `FORCE RLS`:
  - `corepack pnpm exec vitest run --project integration --no-file-parallelism --reporter=default`: `19/20` files passed (`89/89` tests passed, incl. `organizer-csv-export.test.ts` `4/4` en `9072ms` y `organizer-participants.test.ts` `4/4` en `12691ms`); únicamente `tests/integration/db-seed.test.ts` (ajeno a `P5-008`) superó el hook timeout `20_000ms` en `beforeAll`.
  - Re-ejecución aislada `corepack pnpm exec vitest run tests/integration/db-seed.test.ts --no-file-parallelism --reporter=default`: `PASS (1/1 file, 5/5 tests, 13695ms)`. Total combinado verificado: `20/20` files, `94/94` tests (`0` skips).
- `build`: `PASS` (`Next.js 16.4.6 Turbopack`; ruta activa `ƒ /api/v1/pro/events/[eventId]/participants/export.csv`)

## 4. Rollback y estado

- **Rollback:** `git revert <merge_sha>` sobre `master` (sin migraciones ni mutación de esquema).
- **Estado:** `DESARROLLO` (PR sin autoaprobación ni merge; pendiente de revisión independiente por `arquitecto-seguridad` y veredicto de `release-guardian`).
