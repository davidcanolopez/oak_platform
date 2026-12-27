# Resumen de evidencia — P4-001 (Módulo `athlete`: `AthleteProfile` + `ConsentRecord` append-only, `UC-ATH-01..03`)

## 1. Alcance implementado

- **Rama:** `feat/p4-001-athlete-profile` (creada exactamente desde `origin/master @ 64771190fa2d9206c05508561745dcc60b15d549`).
- **Owner:** `backend-datos` · **Reviewer independiente:** `arquitecto-seguridad` (`PENDIENTE`) · **Release Guardian:** `release-guardian` (`PENDIENTE`).
- **Paquete:** `docs/agentic/packets/P4-001.md` (`status: "DESARROLLO"`).
- **Archivos creados (20, 100 % dentro de `allowed_paths`):**
  - `src/shared/contracts/athlete.ts`
  - `src/modules/athlete/domain/athlete-errors.ts`
  - `src/modules/athlete/domain/athlete-profile.ts`
  - `src/modules/athlete/domain/consent.ts`
  - `src/modules/athlete/application/get-my-profile.ts`
  - `src/modules/athlete/application/update-my-profile.ts`
  - `src/modules/athlete/application/list-my-consents.ts`
  - `src/modules/athlete/application/record-my-consent.ts`
  - `src/modules/athlete/infrastructure/athlete-rate-limiter.ts`
  - `src/modules/athlete/infrastructure/athlete-repository.ts`
  - `src/modules/athlete/index.ts`
  - `src/app/api/v1/athlete/profile/route.ts`
  - `src/app/api/v1/athlete/consents/route.ts`
  - `tests/unit/athlete-profile.test.ts`
  - `tests/unit/athlete-consent.test.ts`
  - `tests/integration/athlete-profile-consents.test.ts`
  - `docs/agentic/packets/P4-001.md`
  - `docs/evidence/W04/P4-001/summary.md`
  - `docs/evidence/W04/P4-001/approvals.md`
  - `docs/evidence/W04/P4-001/commands.txt`
- **Cero modificaciones** en `src/modules/{organization,catalog,identity,audit-observability}/**`, `admin-client.ts` / `withSystemBypassTx`, `supabase/migrations/**`, `oak-api.v1.json`, `scripts/ci/**`, `package.json`, `pnpm-lock.yaml` ni `sites/**`.

## 2. Garantías de seguridad, privacidad y dominio

1. **DAG y aislamiento:** `src/modules/athlete/**` solo importa `@/modules/identity`, `@/modules/audit-observability` y `@/shared/**` (`0` imports a `@/modules/catalog`, `0` `admin-client`/`withSystemBypassTx`). Allowlist de 55 municipios Madrid verificada 1:1 contra `oak-api.v1.json`.
2. **RBAC, CSRF, rate limit y cabeceras:**
   - Permitidos: `ATHLETE`, `ORG_OWNER`, `ORG_MANAGER`, `ORG_VIEWER` (`OWN_USER_ID`). Denegados: `ANONYMOUS -> 401`, `ADMIN -> 403`.
   - `PUT` y `POST` exigen `assertSameOriginMutation` (`403` si falla).
   - Rate limiting por SHA-256 de `userId`: `athlete-read-60rpm` (`GET`) y `athlete-write-20rpm` (`PUT`/`POST`), consumido antes de parsing/BD (`429` + `Retry-After >= 1`).
   - Cabeceras en todas las respuestas: `Cache-Control: no-store`, `Vary: Cookie`, `x-oak-correlation-id` y `x-correlation-id`.
3. **`AMB-P4-01`:** `GET /api/v1/athlete/profile` sin fila devuelve `404` con `code: "PROFILE_NOT_FOUND"` (`OakErrorEnvelope`, `0` PII). Nota registrada para futura micro-enmienda OpenAPI pre-`G5`/`G6`.
4. **`AMB-P4-02` / `AMB-P4-03` (`D1-09`):**
   - Evaluación por presencia de clave en payload crudo antes de `strictObject` de Zod: las 8 claves `camelCase` (`documentType`, `documentNumber`, `allergies`, `bloodGroup`, `medicalConditions`, `heartRate`, `vo2max`, `injuries`) y 5 alias `snake_case` (`document_type`, `document_number`, `blood_group`, `medical_conditions`, `heart_rate`), incluso con `null` o `""`, devuelven `422 POLICY_LOCKED_BY_D1_09`.
   - `birthDate`: futura -> `422 VALIDATION_ERROR`; `< 18` años calendario UTC (exacto 18º cumpleaños = OK; 1 día antes = rechazo; bisiesto verificado) -> `422 POLICY_LOCKED_BY_D1_09` (`field: "birthDate"`).
   - Upsert idempotente con `document_type = NULL, document_number = NULL` y `AuditLog` (`ATHLETE_PROFILE_UPDATED`, `actor_role: 'ATHLETE'`, `organization_id: NULL`, `resource_type: 'AthleteProfile'`, `resource_id: actor.userId`, `0` PII).
5. **`ConsentRecord` append-only y `AMB-P4-05`:**
   - `GET`: `{ items }` ordenados `acted_at_utc DESC, id DESC`.
   - `POST`: `201`, servidor fija `user_id`, `actor_id`, `acted_at_utc`, `evidence_context = consent:web:correlation=<uuid>` (sin IP/User-Agent). Revocación añade fila `granted: false`. SQLSTATE `42501` de `consent_records_insert_self` (`registrationId` ajeno o inexistente) se traduce a `403 FORBIDDEN` sin insertar en `consent_records` ni `audit_logs`. `AuditLog` `CONSENT_RECORDED` con `0` PII.

## 3. Verificación reproducible (`G1-G3`)

- `format:check`: `PASS`
- `lint` (`--max-warnings=0`): `PASS` (`files=191 errors=0 warnings=0`)
- `typecheck` (`tsc --noEmit`): `PASS`
- `test:contract`: `PASS (11/11)`
- `security:sca`: `PASS (high=0, critical=0, moderate=5, low=1)`
- `security:sast`: `PASS (6/6)`
- `security:secrets`: `PASS (files=543, findings=0, gitleaks=NOT_INSTALLED_IN_LOCAL_PATH)`
- `test:unit`: `PASS (20/20 suites, 224/224 tests)`
- `test:coverage`: `PASS`
  - Global: `98.57%` Lines / `98.50%` Stmts / `99.14%` Funcs / `94.83%` Branches
  - P4-001 scoped (`src/modules/athlete/**`, `src/shared/contracts/athlete.ts`, `src/app/api/v1/athlete/**`): `98.95%` Lines / `98.96%` Stmts / `100%` Funcs / `91.89%` Branches
- `db:migrate:fresh`: `PASS (tables=17/17, forceRls=17/17)`
- `db:migrate:previous`: `PASS (tables=17/17, forceRls=17/17, refErrors=0)`
- `db:seed:check`: `PASS (tables=17/17, forceRls=17/17, regCents=18650, payCents=17050)`
- `test:integration`: `PASS (7/7 suites, 43/43 tests)`
- `build`: `PASS` (`ƒ /api/v1/athlete/consents`, `ƒ /api/v1/athlete/profile`)

## 4. Rollback y limitaciones conocidas

- **Rollback:** `git revert <merge_sha>` (sin migraciones SQL ni cambios destructivos).
- **Riesgo residual:** Rate limiter en memoria por instancia; requiere almacén compartido para escalado horizontal. `gitleaks` no está instalado en el `PATH` local (escaneo JS nativo `0 findings`).
- **Pendientes:** revisión independiente por `arquitecto-seguridad`, `Release Guardian` y micro-enmienda OpenAPI pre-`G5`/`G6` para `404 PROFILE_NOT_FOUND`.
