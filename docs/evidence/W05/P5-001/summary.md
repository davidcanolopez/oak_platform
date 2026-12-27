# Resumen de evidencia — P5-001 (Aceptación cerrada de invitación `UC-ORG-02`)

## 1. Alcance implementado

- **Rama:** `feat/p5-001-invite-accept` (creada exactamente desde `origin/master @ 64771190fa2d9206c05508561745dcc60b15d549`).
- **Owner:** `backend-datos` · **Reviewer independiente:** `arquitecto-seguridad` (`PENDIENTE`) · **Release Guardian:** `release-guardian` (`PENDIENTE`).
- **Dictámenes aplicados:** `4398a6ef` (`Release Guardian`) y DoR `be5b503f` (`AMB-P5-01`..`AMB-P5-04`).
- **Archivos creados (7):**
  - `src/app/pro/invitacion/route.ts`
  - `tests/unit/organization-accept-invitation.test.ts`
  - `tests/integration/organization-accept-invitation.test.ts`
  - `docs/agentic/packets/P5-001.md`
  - `docs/evidence/W05/P5-001/summary.md`
  - `docs/evidence/W05/P5-001/approvals.md`
  - `docs/evidence/W05/P5-001/commands.txt`
- **Archivos modificados (7):**
  - `src/modules/organization/domain/membership.ts`
  - `src/modules/organization/domain/organization-errors.ts`
  - `src/modules/organization/application/accept-invitation.ts`
  - `src/modules/organization/infrastructure/organization-repository.ts` (acotado exclusivamente a `acceptInvitation`)
  - `src/modules/organization/index.ts`
  - `src/app/api/v1/pro/invitations/accept/route.ts`
  - `tests/unit/organization-rbac.test.ts` (autorizado por orquestador `2026-12-27T16:35:35Z`: solo mock `FROM public.users` en `makeAcceptRepo` y `acceptInvitePost` sin relajar asserts ni lógica fail-closed)

`0` cambios en `src/modules/{athlete,catalog,identity,audit-observability}/**`, `src/shared/**`, `supabase/migrations/**`, `CONTRACT_FREEZE_V1` (`oak-api.v1.json`), `scripts/**`, `eslint.config.mjs`, `package.json`, `pnpm-lock.yaml` ni `sites/**`.

## 2. Garantías funcionales y de seguridad

1. **`AMB-P5-01` (`POST /pro/invitacion` y `/api/v1/pro/invitations/accept`):**
   - `POST /pro/invitacion` acepta `application/json` y `application/x-www-form-urlencoded` (con límite `8192` bytes, `<= 16` campos, rechazo de duplicados, percent-encoding corrupto, `Content-Length` excesivo y claves `__proto__`/`constructor`/`prototype` -> `400`).
   - Validación estricta contra `AcceptInvitationRequestSchema` (`token` `32..256`, `0` campos extra como `orgRole`, `organizationId`, `userId` -> `422`).
   - `Content-Type` no soportado -> `415 UNSUPPORTED_MEDIA_TYPE` sin `500`. (`/api/v1/pro/invitations/accept` restringido a JSON y `text/plain`/vacío para compatibilidad con Fetch API.)
   - `GET /pro/invitacion` y `GET /api/v1/pro/invitations/accept` -> `405 METHOD_NOT_ALLOWED`, `Allow: POST`, `Cache-Control: no-store`, sin consumir tokens ni invocar auth/BD.
2. **`AMB-P5-02` (fail-closed dentro de `withSystemBypassTx`):**
   - Verificación `sha256(rawToken)` en tiempo constante (`verifyInvitationTokenHashConstantTime`) **antes** de comprobar estado de organización (`410 INVITATION_EXPIRED_OR_CONSUMED` si falla).
   - Bloqueo `FOR UPDATE`, comprobación de org `ACTIVE` (`403`), expiración `72 h` exacta/pasada (`410`), no existencia de membresía `ACTIVE` previa (`409`).
   - Consulta obligatoria en `public.users`: exige fila existente, `email_verified_at_utc IS NOT NULL`, `deleted_at_utc IS NULL` y `lower(btrim(users.email)) === lower(btrim(invited_email))` mediante `canVerifiedActorAcceptInvitedEmail`.
   - Incumplimiento -> `403 FORBIDDEN` genérico sin revelar `invited_email` en respuesta, logs ni `AuditLog`, y **sin consumir el token** (canje posterior válido -> `200 ACTIVE`).
3. **`AMB-P5-03` (CSRF + rate limit pre-auth `invite-accept-10rpm-ip`):**
   - `POST` ejecuta `assertSameOriginMutation` (`403` sin consumir bucket IP) y después `consumeInviteAcceptIpRateLimit` (`invite-accept-10rpm-ip`, `10/60s` por SHA-256 de IP -> `429` + `Retry-After >= 1`) **antes** de resolver actor (`getActorContextFromRequest`).
   - `acceptOrganizationInvitation` mantiene bucket separado `invite-accept:${ip}:${userId}` (SHA-256), evitando doble descuento en llamadas HTTP (10/10 permitidas antes del 429).
4. **`AMB-P5-04` (PII, concurrencia, `AuditLog` y RLS):**
   - `UPDATE ... WHERE id = $1::uuid AND status = 'INVITED'` purga `invited_email = NULL`, `invitation_token_hash = NULL`, `invitation_expires_at_utc = NULL`, fija `user_id` y `accepted_at_utc`, preserva `org_role`, e inserta `AuditLog` (`MEMBERSHIP_ACCEPTED`, `0` email/token/hash) bajo `withSystemBypassTx` en PGlite.
   - Carrera `Promise.all` (10 peticiones simultáneas con el mismo token): exactamente `1x 200 ACTIVE`, `9x 410 INVITATION_EXPIRED_OR_CONSUMED`, `0x 5xx` y `1` fila `AuditLog`.
   - Spoofing de `request.jwt.claims` en `oak_is_privileged_system_scope` rechazado (`false` y error PG `42501`); transición directa `REVOKED -> ACTIVE` bajo `SYSTEM_COMPENSATION` rechazada (`23514`).
   - Nota de seed: `30000000-0000-4000-8000-000000000002` en `oak-seed.v1.json` caducó en `2026-11-21T22:00:00Z`; tests de canje válido usan invitaciones sintéticas vigentes (`test.oak.invalid`).

## 3. Resultados verificados (G1–G3 y build)

- `format:check`: `PASS`
- `lint` (`--max-warnings=0`): `PASS` (`0` errores, `0` warnings, `178` archivos)
- `typecheck`: `PASS` (`tsc --noEmit`)
- `test:contract`: `PASS (11/11)`
- `security:sca`: `PASS (high=0, critical=0, moderate=5, low=1)`
- `security:sast`: `PASS (6/6)`
- `security:secrets`: `PASS (files=529, findings=0, gitleaks=NOT_INSTALLED_IN_LOCAL_PATH)`
- `test:unit`: `PASS (216/216 tests, 0 failures, 0 errors)`
- `test:coverage`: `PASS`
  - Global: `98.57% L / 95.09% B / 99.06% F / 98.49% S`
  - `src/app/pro/invitacion/route.ts`: `100% L / 100% B / 100% F / 100% S`
  - `src/app/api/v1/pro/invitations/accept/route.ts`: `100% L / 100% B / 100% F / 100% S`
  - `src/modules/organization/domain/membership.ts`: `100% L / 100% B / 100% F / 100% S`
  - `src/modules/organization/domain/organization-errors.ts`: `100% L / 100% B / 100% F / 100% S`
  - `src/modules/organization/application/accept-invitation.ts`: `100% L / 100% B / 100% F / 100% S`
  - `src/modules/organization/index.ts`: `100% L / 96.77% B / 100% F / 100% S`
  - `src/modules/organization/infrastructure/organization-repository.ts`: `99.27% L / 98.38% B / 100% F / 99.29% S` (única línea no cubierta: L171 preexistente)
- `db:migrate:fresh`: `PASS (tables=17/17, forceRls=17/17)`
- `db:migrate:previous`: `PASS (tables=17/17, forceRls=17/17, refErrors=0)`
- `db:seed:check`: `PASS (tables=17/17, forceRls=17/17, regCents=18650, payCents=17050)`
- `test:integration --no-file-parallelism`: `PASS (7/7 suites, 45/45 tests; incluye organization-rbac.test.ts y organization-accept-invitation.test.ts)`
- `build`: `PASS` (`ƒ /api/v1/pro/invitations/accept`, `ƒ /pro/invitacion`)

## 4. Rollback y riesgos residuales

- **Rollback:** `git revert <merge_sha>` (sin migraciones SQL ni cambios destructivos).
- **Riesgo residual:** (1) Rate limiter en memoria por instancia (`invite-accept-10rpm-ip`); para escalado horizontal requiere almacén distribuido. (2) `public.audit_logs` tiene `FORCE ROW LEVEL SECURITY` y política `INSERT` solo para `authenticated`; funciona bajo `withSystemBypassTx` con rol superusuario (`MIGRATION_DATABASE_URL` / PGlite) — si staging/prod migra a rol `NOBYPASSRLS`, añadir política `INSERT` explícita para `oak_is_privileged_system_scope`. (3) Confianza en `x-forwarded-for` delegada a `extractClientIp` (`identity`, fuera de alcance de `P5-001`).
- **Estado:** `DESARROLLO` (PR abierto hacia `master`, sin autoaprobación ni merge).
