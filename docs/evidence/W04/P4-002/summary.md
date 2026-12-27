# Evidencia de ejecución — P4-002 (`feat/p4-002-registration-draft`)

## 1. Resumen

- **Base SHA:** `504b9e7d3ae20804da0d321c6568323fcf1fcf86` (`origin/master`, `P4-MNT-01`)
- **Rama:** `feat/p4-002-registration-draft`
- **Estado de gobernanza:** `DESARROLLO -> PEER_REVIEW` (sin autoaprobación; `approvals` en `PENDIENTE` para `arquitecto-seguridad` y `release-guardian`)
- **Alcance entregado (`UC-REG-01..05`, `UC-REG-07`):**
  - `src/shared/contracts/registration.ts`
  - `src/modules/registration/domain/{registration,registration-errors}.ts`
  - `src/modules/registration/application/{start-or-resume-draft,get-registration-detail,update-draft-modality,save-participant-step,submit-review-step,cancel-registration-draft}.ts`
  - `src/modules/registration/infrastructure/{registration-code,registration-rate-limiter,registration-repository}.ts`
  - `src/modules/registration/index.ts`
  - `src/app/api/v1/registrations/drafts/route.ts` (`POST`)
  - `src/app/api/v1/registrations/[registrationId]/route.ts` (`GET`)
  - `src/app/api/v1/registrations/[registrationId]/modality/route.ts` (`PATCH`)
  - `src/app/api/v1/registrations/[registrationId]/participant/route.ts` (`PUT`)
  - `src/app/api/v1/registrations/[registrationId]/review/route.ts` (`POST`)
  - `src/app/api/v1/registrations/[registrationId]/cancel/route.ts` (`POST`)
  - `tests/unit/registration-{draft,steps,repository}.test.ts`
  - `tests/integration/registration-draft.test.ts`
  - `docs/agentic/packets/P4-002.md`
  - `docs/evidence/W04/P4-002/{summary.md,approvals.md,commands.txt}`

## 2. Garantías de seguridad e invariantes verificadas

- **Aislamiento RLS (`0` `admin-client` / `0` `withSystemBypassTx`):** todas las operaciones usan exclusivamente `withRlsContext({ kind: "authenticated", userId })`. Verificado por test estático y `security:sast` (6/6 `PASS`).
- **RBAC, CSRF y rate limit:** `ANONYMOUS -> 401`, `ADMIN -> 403`, miembro de org no dueño -> `403`, usuario ajeno -> `404` (`403 OAK_FORBIDDEN` en RPC `SECURITY DEFINER`), `assertSameOriginMutation` en mutaciones, `registration-write-20rpm` / `athlete-read-60rpm` por SHA-256 `userId` antes de parsear/BD, headers `Cache-Control: no-store`, `Vary: Cookie`, `x-correlation-id`.
- **Código `registration_code` y reciclaje:** CSPRNG (`randomInt` sin sesgo sobre `ABCDEFGHJKLMNPQRSTUVWXYZ23456789` -> `OAK-XXXX-XXXX`), `SAVEPOINT oak_reg_code_insert` con hasta 5 reintentos solo ante `23505` en `registrations_code_key`, recuperación ante `23505` concurrente en `registrations_draft_user_modality_uidx`, reciclaje atómico de `DRAFT` caducado con `REGISTRATION_EXPIRED_DRAFT_CANCELLED` + `REGISTRATION_DRAFT_CREATED`.
- **Cambio de modalidad (`PATCH /modality`):** invoca `public.oak_change_draft_modality($1::uuid, $2::uuid)` con mapeo exacto `(code ?? cause?.code)` + token `OAK_*` sin filtrar PG crudo; `oak_guard_registrations_update()` intacto (`42501` en `UPDATE` directo).
- **`D1-09` y sincronización atómica de perfil (`PUT /participant`):** reutiliza `findBlockedD109Keys` (13 claves antes de `strictObject`), validación `< 18` UTC y `isFutureCalendarDateUtc` de `@/modules/athlete`, `document_type = NULL, document_number = NULL`, y `alsoSaveToProfile: true` llama `upsertAthleteProfileInTx` + `ATHLETE_PROFILE_UPDATED` en la misma TX (rollback atómico probado).
- **Revisión y consentimientos (`POST /review`):** detecta `knownPriceTierId` distinto y cambio de tramo activo (`409 PRICE_TIER_CHANGED`), inserta `consent_records` append-only (`EVENT_REGULATION_ACCEPTANCE` y opcional `EVENT_COMMUNICATIONS`) evitando duplicados idénticos, `UPDATE`/`DELETE` bloqueados por `42501`.
- **Cancelación (`POST /cancel`):** acotada estrictamente a `DRAFT -> CANCELLED` (`409 CONFLICT` pre-`P4-004` para `PENDING_PAYMENT`, `CONFIRMED`, `CANCELLED`, `REFUNDED`); texto libre `reason` del cliente nunca entra en `audit_logs.reason` ni en `metadata_safe`.
- **`AuditLog` sin PII:** validado con `assertAuditMetadataSafe`, `scrubAuditMetadata` e `inspectAuditMetadataViolations` sobre todas las filas creadas en PGlite.

## 3. Métricas reales de verificación local

- `format:check`: `PASS` (`All matched files use Prettier code style!`)
- `typecheck`: `PASS` (`0` errores)
- `lint`: `PASS` (`0` errores, `0` warnings)
- `test:contract`: `PASS` (`11/11`)
- `security:sast`: `PASS` (`6/6`, `files=219`, `errors=0`, `warnings=0`)
- `security:secrets`: `PASS` (`files=585`, `findings=0`, `gitleaks=NOT_INSTALLED_IN_LOCAL_PATH`)
- `security:sca`: `PASS` (`high=0`, `critical=0`, `moderate=5`, `low=1`)
- `test:unit`: `PASS` (`242/242` en corrida previa a añadir `registration-repository.test.ts`)
- `test:coverage`: `PASS` — global `lines=95.64%` (`4969/5195`), `statements=95.60%` (`5030/5261`), `functions=98.01%` (`939/958`), `branches=91.79%` (`3805/4145`); `registration-errors.ts` `100/100/100`, `registration.ts` `100/100/100`, `registration-code.ts` `100/100/100`, `registration-rate-limiter.ts` `100/100/100`, `get-registration-detail.ts` `100/100/100`, `registration-repository.ts` `48.28%` líneas unit (+ rutas SQL completas en PGlite).
- `vitest run --project integration --no-file-parallelism --reporter=default`: `PASS` (`10/10` archivos, `57/57` tests).
- `build`: `PASS` (`next build` Next.js 16.4.6 Turbopack; las 6 rutas `/api/v1/registrations/**` compiladas como `ƒ` dinámicas).

## 4. Exclusiones y rollback

- **Exclusiones:** no se implementan `confirm-free`, reserva atómica/`reserved_count`, `PENDING_PAYMENT`, Stripe checkout ni webhooks (`P4-003..P4-006`). No se modifican migraciones, `http-errors.ts`, contratos congelados ni `TASK_BOARD.md`.
- **Nota contractual:** se propone micro-enmienda pre-`G5`/`G6` en `oak-events.v1.json` para declarar `REGISTRATION_MODALITY_UPDATED` en `AuditLogAction`.
- **Rollback:** `git revert <merge_sha>` (< 5 min, sin migraciones SQL ni pérdida de datos).
