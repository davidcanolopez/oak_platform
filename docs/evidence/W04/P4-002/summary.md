# Evidencia de ejecución — P4-002 (`feat/p4-002-registration-draft`)

## 1. Resumen

- **Base SHA:** `504b9e7d3ae20804da0d321c6568323fcf1fcf86` (`origin/master`, `P4-MNT-01`)
- **Rama:** `feat/p4-002-registration-draft` (`PR #55`)
- **Estado de gobernanza:** `DESARROLLO -> PEER_REVIEW` (remediación `G2` completada con `0` cambios en `src/**`; `approvals` en `PENDIENTE` para `arquitecto-seguridad` y `release-guardian`)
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

- **Aislamiento RLS (`0` `admin-client` / `0` `withSystemBypassTx`):** todas las operaciones usan exclusivamente `withRlsContext({ kind: "authenticated", userId })`. Verificado por test estático y `security:sast` (`6/6 PASS`).
- **RBAC, CSRF y rate limit:** `ANONYMOUS -> 401`, `ADMIN -> 403`, miembro de org no dueño -> `403`, usuario ajeno -> `404` (`403 OAK_FORBIDDEN` en RPC `SECURITY DEFINER`), `assertSameOriginMutation` en mutaciones, `registration-write-20rpm` / `athlete-read-60rpm` por SHA-256 `userId` antes de parsear/BD, headers `Cache-Control: no-store`, `Vary: Cookie`, `x-correlation-id`.
- **Código `registration_code` y reciclaje:** CSPRNG (`randomInt` sin sesgo sobre `ABCDEFGHJKLMNPQRSTUVWXYZ23456789` -> `OAK-XXXX-XXXX`), `SAVEPOINT oak_reg_code_insert` con hasta 5 reintentos solo ante `23505` en `registrations_code_key`, recuperación ante `23505` concurrente en `registrations_draft_user_modality_uidx`, reciclaje atómico de `DRAFT` caducado con `REGISTRATION_EXPIRED_DRAFT_CANCELLED` + `REGISTRATION_DRAFT_CREATED`.
- **Cambio de modalidad (`PATCH /modality`):** invoca `public.oak_change_draft_modality($1::uuid, $2::uuid)` con mapeo exacto `(code ?? cause?.code)` + token `OAK_*` sin filtrar PG crudo; `oak_guard_registrations_update()` intacto (`42501` en `UPDATE` directo).
- **`D1-09` y sincronización atómica de perfil (`PUT /participant`):** reutiliza `findBlockedD109Keys` (13 claves antes de `strictObject`), validación `< 18` UTC y `isFutureCalendarDateUtc` de `@/modules/athlete`, `document_type = NULL, document_number = NULL`, y `alsoSaveToProfile: true` llama `upsertAthleteProfileInTx` + `ATHLETE_PROFILE_UPDATED` en la misma TX (rollback atómico probado).
- **Revisión y consentimientos (`POST /review`):** detecta `knownPriceTierId` distinto y cambio de tramo activo (`409 PRICE_TIER_CHANGED`), inserta `consent_records` append-only (`EVENT_REGULATION_ACCEPTANCE` y opcional `EVENT_COMMUNICATIONS`) evitando duplicados idénticos, `UPDATE`/`DELETE` bloqueados por `42501`.
- **Cancelación (`POST /cancel`):** acotada estrictamente a `DRAFT -> CANCELLED` (`409 CONFLICT` pre-`P4-004` para `PENDING_PAYMENT`, `CONFIRMED`, `CANCELLED`, `REFUNDED`); texto libre `reason` del cliente nunca entra en `audit_logs.reason` ni en `metadata_safe`.
- **`AuditLog` sin PII:** validado con `assertAuditMetadataSafe`, `scrubAuditMetadata` e `inspectAuditMetadataViolations` sobre todas las filas creadas en PGlite.

## 3. Métricas reales de verificación local (remediación `G2`)

- `format:check`: `PASS` (`All matched files use Prettier code style!`)
- `lint`: `PASS` (`0` errores, `0` warnings)
- `typecheck`: `PASS` (`0` errores)
- `test:contract`: `PASS` (`11/11`)
- `security:sast`: `PASS` (`6/6`, `files=220`, `errors=0`, `warnings=0`)
- `security:secrets`: `PASS` (`files=588`, `findings=0`, `gitleaks=NOT_INSTALLED_IN_LOCAL_PATH`)
- `security:sca`: `PASS` (`high=0`, `critical=0`, `moderate=5`, `low=1`)
- `test:unit`: `PASS` (`25/25` archivos, `248/248` tests, `0` fallos, `43.55s`)
- `test:coverage` (global): `PASS` — `lines=98.72%` (`5129/5195`), `statements=98.66%` (`5191/5261`), `functions=99.26%` (`951/958`), `branches=95.05%` (`3940/4145`).
- `test:coverage` (**diff ponderado `P4-002`, `19` archivos `src/`**):
  - **Total diff:** **`lines=99.38%` (`806/811`)**, **`statements=99.39%` (`811/816`)**, **`branches=95.97%` (`548/571`)**, **`functions=100.00%` (`122/122`)**
  - `src/app/api/v1/registrations/drafts/route.ts`: `L 3/3 (100%)`, `B 0/0 (100%)`, `F 1/1 (100%)`
  - `src/app/api/v1/registrations/[registrationId]/route.ts`: `L 4/4 (100%)`, `B 0/0 (100%)`, `F 1/1 (100%)`
  - `src/app/api/v1/registrations/[registrationId]/modality/route.ts`: `L 4/4 (100%)`, `B 0/0 (100%)`, `F 1/1 (100%)`
  - `src/app/api/v1/registrations/[registrationId]/participant/route.ts`: `L 4/4 (100%)`, `B 0/0 (100%)`, `F 1/1 (100%)`
  - `src/app/api/v1/registrations/[registrationId]/review/route.ts`: `L 4/4 (100%)`, `B 0/0 (100%)`, `F 1/1 (100%)`
  - `src/app/api/v1/registrations/[registrationId]/cancel/route.ts`: `L 4/4 (100%)`, `B 0/0 (100%)`, `F 1/1 (100%)`
  - `src/modules/registration/index.ts`: `L 103/103 (100%)`, `B 58/58 (100%)`, `F 11/11 (100%)`
  - `src/modules/registration/infrastructure/registration-repository.ts`: `L 260/261 (99.61%)`, `B 165/170 (97.05%)`, `F 27/27 (100%)`
  - `src/modules/registration/infrastructure/registration-code.ts`: `L 6/6 (100%)`, `B 0/0 (100%)`, `F 2/2 (100%)`
  - `src/modules/registration/infrastructure/registration-rate-limiter.ts`: `L 10/10 (100%)`, `B 4/4 (100%)`, `F 4/4 (100%)`
  - `src/modules/registration/domain/registration-errors.ts`: `L 78/78 (100%)`, `B 85/85 (100%)`, `F 25/25 (100%)`
  - `src/modules/registration/domain/registration.ts`: `L 63/63 (100%)`, `B 69/69 (100%)`, `F 8/8 (100%)`
  - `src/modules/registration/application/get-registration-detail.ts`: `L 14/14 (100%)`, `B 8/8 (100%)`, `F 1/1 (100%)`
  - `src/modules/registration/application/start-or-resume-draft.ts`: `L 36/36 (100%)`, `B 31/34 (91.17%)`, `F 2/2 (100%)`
  - `src/modules/registration/application/update-draft-modality.ts`: `L 30/30 (100%)`, `B 17/20 (85%)`, `F 2/2 (100%)`
  - `src/modules/registration/application/save-participant-step.ts`: `L 52/54 (96.29%)`, `B 34/39 (87.17%)`, `F 4/4 (100%)`
  - `src/modules/registration/application/submit-review-step.ts`: `L 46/48 (95.83%)`, `B 29/33 (87.87%)`, `F 3/3 (100%)`
  - `src/modules/registration/application/cancel-registration-draft.ts`: `L 35/35 (100%)`, `B 25/28 (89.28%)`, `F 2/2 (100%)`
  - `src/shared/contracts/registration.ts`: `L 50/50 (100%)`, `B 23/23 (100%)`, `F 25/25 (100%)`
- `vitest run --project integration --no-file-parallelism --reporter=default`: `PASS` (`10/10` archivos, `57/57` tests, `140.91s`).
- `build`: `PASS` (`next build` Next.js 16.4.6 Turbopack; `6/6` rutas `/api/v1/registrations/**` compiladas como `ƒ` dinámicas).

## 4. Exclusiones y rollback

- **Exclusiones:** no se implementan `confirm-free`, reserva atómica/`reserved_count`, `PENDING_PAYMENT`, Stripe checkout ni webhooks (`P4-003..P4-006`). No se modifican `src/**` en la remediación `G2`, ni migraciones, `http-errors.ts`, contratos congelados ni `TASK_BOARD.md`.
- **Nota contractual:** se propone micro-enmienda pre-`G5`/`G6` en `oak-events.v1.json` para declarar `REGISTRATION_MODALITY_UPDATED` en `AuditLogAction`.
- **Rollback:** `git revert <merge_sha>` (< 5 min, sin migraciones SQL ni pérdida de datos).
