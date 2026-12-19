# Resumen de ejecución — P2-004

## 1. Alcance e identidad de la tarea

- **Task ID:** `P2-004` (_Implementar autenticación, ciclo de sesión SSR y SEC-CTRL-10_).
- **Rama aislada:** `feat/p2-004-auth-session` (desde `master @ f78900f6f40ee91cb8ae92e0567cde0f186b737a`).
- **Owner:** `backend-datos`.
- **Reviewer designado:** `arquitecto-seguridad` (revisión independiente obligatoria antes de `ACEPTADA`).
- **Estado entregado:** `PEER_REVIEW` (`2026-12-17`).
- **Integridad de scope:** cambios acotados exclusivamente a los `28/28` entregables permitidos (`allowed_paths` en `docs/agentic/packets/P2-004.md`; `package.json`, `pnpm-lock.yaml`, `scripts/db/**`, `supabase/migrations/**`, `vitest.config.ts`, `src/components/**`, `src/styles/**`, `public/**`, `sites/**`, `TASK_BOARD.md`, `GATE_STATUS.md` y `src/modules/audit-observability/**` intactos).

## 2. Entregables implementados (`28/28`)

| # | Artefacto | Tipo | Descripción |
| --: | --- | --- | --- |
| 1 | [`src/modules/identity/domain/actor.ts`](../../../src/modules/identity/domain/actor.ts) | Creado | Modelo puro `ActorContext` (`Anonymous`/`Authenticated`), `isRecentAuthValid`, `assertRecentReauth`, segregación `ADMIN` (`showProSwitcher: false`) y proyección sin PII `toActorSessionProjection`. |
| 2 | [`src/modules/identity/domain/return-to.ts`](../../../src/modules/identity/domain/return-to.ts) | Creado | Validador puro `SEC-CTRL-10` (`validateSafeInternalReturnTo`, `resolveSafeInternalReturnTo`): pre-normalización `lowercase` en copias de inspección, `decodeURIComponent` único estricto, preservación de `'/'` y valores query válidos (`nivel=MEDIO`), rechazo de `//`, `/\`, `%2F%2F`, `%252f%252f`, esquemas mixtos, CRLF, parámetros PII (`?EMAIL=`, `?email%3Da`, etc.) y bucles auth/API. |
| 3 | [`src/modules/identity/domain/auth-errors.ts`](../../../src/modules/identity/domain/auth-errors.ts) | Creado | Errores de dominio puros `IdentityDomainError` y mensajes neutros `TM-07` (`NEUTRAL_REGISTER_NOTICE_ES`, `NEUTRAL_RECOVER_NOTICE_ES`) en `es-ES` sin PII. |
| 4 | [`src/shared/contracts/http-errors.ts`](../../../src/shared/contracts/http-errors.ts) | Creado | Contrato Zod `OakErrorEnvelope`, `OakHttpError`, `toOakErrorEnvelope`, `zodIssuesToFieldErrors` y `parseSchemaOrThrow` con `0` PII ni trazas técnicas. |
| 5 | [`src/shared/contracts/auth.ts`](../../../src/shared/contracts/auth.ts) | Creado | Esquemas Zod alineados con `oak-api.v1.json`: `SafeInternalReturnToSchema`, `RegisterAthleteRequestSchema`, `LoginPasswordRequestSchema`, `PasswordRecoveryRequestSchema`, `ReauthenticateSessionRequestSchema`, respuestas neutras/sesión y DTOs. |
| 6 | [`src/modules/identity/infrastructure/rate-limiter.ts`](../../../src/modules/identity/infrastructure/rate-limiter.ts) | Creado | Rate limiter acotado en memoria por política (`auth-10rpm-ip`, `auth-10rpm-ip-id`, `auth-5rpm-ip-id`, `auth-30rpm-user`, `session-read-60rpm`) con identificadores SHA-256 sin PII y `429` + `Retry-After`. |
| 7 | [`src/modules/identity/infrastructure/supabase-ssr-auth-gateway.ts`](../../../src/modules/identity/infrastructure/supabase-ssr-auth-gateway.ts) | Creado | Adaptador `@supabase/ssr` con cookie `sb-oak-auth-token` forzada a `HttpOnly; SameSite=Lax` (`Secure` en HTTPS/prod), verificación por `getUser()` + MFA `aal2`, registro sin emisión de `Set-Cookie`, login con bloqueo a correos no verificados y barrera CSRF `Origin`/`Host`/`Sec-Fetch-Site` (`assertSameOriginMutation`). |
| 8 | [`src/modules/identity/infrastructure/user-repository.ts`](../../../src/modules/identity/infrastructure/user-repository.ts) | Creado | Repositorio SQL bajo `withRlsContext` (`users`, `consent_records`, `audit_logs`, `organizations`, `organization_memberships`, `favourites`) con validación `assertAuditMetadataSafe` y `0` PII. |
| 9–15 | `src/modules/identity/application/*.ts` (`7` casos de uso) | Creado | `register-athlete.ts`, `login-password.ts`, `logout-session.ts`, `recover-access.ts`, `get-current-session.ts`, `require-actor.ts` (`requireRecentReauth(actor, 15)`), `reauthenticate-session.ts`. |
| 16 | [`src/modules/identity/index.ts`](../../../src/modules/identity/index.ts) | Creado | Fachada pública única del módulo `identity` y helper `executeIdentityRoute` con `x-oak-correlation-id`, `x-correlation-id` y `Cache-Control: no-store`. |
| 17–22 | `src/app/api/v1/auth/{register,login,logout,recover,session,reauth}/route.ts` (`6` rutas) | Creado | Route Handlers finos invocando exclusivamente `@/modules/identity`. |
| 23 | [`tests/unit/identity-auth.test.ts`](../../../tests/unit/identity-auth.test.ts) | Creado | Suite unitaria: fuzzing `SEC-CTRL-10`, paridad `TM-07`, cookies `HttpOnly; SameSite=Lax; Secure`, CSRF `403`, rate limit `429`, ventana `15m` y cobertura `>= 90%`. |
| 24 | [`tests/integration/identity-auth.test.ts`](../../../tests/integration/identity-auth.test.ts) | Creado | Suite de integración real sobre PGlite (`FORCE RLS`): persistencia de registro, consentimientos, `last_auth_at_utc`, `FAVOURITE_SAVE`, re-auth `<= 15m`, `ACTIVE`/`REVOKED`, `ADMIN + MFA` y aislamiento cross-actor. |
| 25–28 | [`P2-004.md`](../../../docs/agentic/packets/P2-004.md) y `docs/evidence/W03/P2-004/{summary.md,commands.txt,approvals.md}` | Creado | Paquete de trabajo en estado `PEER_REVIEW` y evidencias reproducibles. |

## 3. Trazabilidad de Criterios de Aceptación y verificación

- **AC-01..AC-05:** Verificados mediante la ejecución consolidada post-última edición registrada verbatim en [`commands.txt`](./commands.txt) (`format:check`, `lint`, `typecheck`, `test:unit`, `test:coverage`, `test:integration`, `build`, `security:sca`, `security:secrets`, `sites/** 19/19 MATCH`, `assertNoBannedMockData()`, LF sin BOM y `.invalid`).
- **Cobertura:** ver cifras exactas post-última edición en `COVERAGE_SUMMARY_JSON` de [`commands.txt`](./commands.txt).

## 4. Rollback y riesgos residuales

- **Rollback:** Sin cambios DDL ni migraciones; reversible al 100% cerrando el PR sin fusionar o revirtiendo el commit en `master`.
- **Riesgos residuales:**
  1. El rate limiter en memoria protege instancias individuales; en entornos multi-réplica se recomienda adaptador compartido en fase de hardening operacional.
  2. `gitleaks` completo corre en GitHub Actions Linux CI; localmente Windows ejecuta `secretlint@14.0.1` + reglas OAK.
