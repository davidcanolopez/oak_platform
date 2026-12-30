# Evidencia de ejecución — P4-010 (`feat/p4-010-confirmation-email`)

## 1. Resumen

- **Traza:** `UC-COM-01` / `EVT-COM-01` / `AC-J04-08` (sin endpoint HTTP público nuevo; sin `UC-PAY-04`)
- **Base SHA:** `6c6ddd2b90fba2db4ddb3ff58178563c95934222` (`master`, `P4-006` integrada)
- **Rama:** `feat/p4-010-confirmation-email`
- **Estado de gobernanza:** `DESARROLLO -> PEER_REVIEW` (`approvals.md` en `PENDIENTE` para `arquitecto-seguridad` y `release-guardian`)
- **Cambios implementados (`DoR PASS 18b285cd`):**
  - `docs/agentic/packets/P4-010.md` y `docs/evidence/W04/P4-010/{summary,approvals,rollback}.md`, `commands.txt`
  - `supabase/migrations/20261231000001_communication_outbox_rpcs.sql` _(5 columnas aditivas en `public.communication_logs`, 2 `CHECK`, índice parcial `communication_logs_confirm_pending_worker_idx`, y 3 RPCs `SECURITY DEFINER` exclusivas de `SYSTEM_COMPENSATION`/`service_role` con `REVOKE ALL FROM PUBLIC, anon, authenticated, oak_app_runtime`)_
  - `src/modules/communications/domain/confirmation-outbox.ts` _(puro TS: `CommunicationOutboxRecordSchema` estricto sin columnas de cola, `EnqueueConfirmationInputSchema`, `DispatchResultSchema`, validación fail-closed de config y URL, backoff `60/300/900/3600` con `maxAttempts=5`, clasificación errores permanentes vs transitorios, plantilla HTML/text `es-ES` con escape XSS, enlace `${NEXT_PUBLIC_APP_URL}/mis-retos` validado, aviso entorno de pruebas y `0` DNI/birthDate/phone/emergencyContact/salud)_
  - `src/modules/communications/infrastructure/resend-email-config.ts` _(delega `isAllowedSyntheticEmail` de `@/modules/audit-observability`)_
  - `src/modules/communications/infrastructure/resend-email-client.ts` _(único import de `resend@6.39.0`, `timeout <= 5_000 ms`, `RESEND_MAX_RETRIES = 0`, `idempotencyKey = confirm:<registration_id>`, `AbortController` + `sdkClient` inyectable sin red real en CI)_
  - `src/modules/communications/infrastructure/communication-outbox-repository.ts` _(único archivo en `communications/` con `withSystemBypassTx({ scope: "SYSTEM_COMPENSATION" })`)_
  - `src/modules/communications/application/dispatch-confirmation-emails.ts` _(validación fail-closed antes de reclamar filas, guardia RFC 2606 `NON_SYNTHETIC_RECIPIENT_BLOCKED` permanente sin llamar a Resend, logging estructurado con `0` PII/email/HTML/API key)_
  - `src/modules/communications/index.ts` _(barrel público)_
  - `scripts/security/run-sast.ts` _(+1 línea exacta en `ALLOWED_BYPASS_FILES_EXACT`: `src/modules/communications/infrastructure/communication-outbox-repository.ts`)_
  - `tests/unit/{communications-outbox,foundation-gates}.test.ts`
  - `tests/integration/{communications-outbox,db-schema-migrations,rls-isolation}.test.ts`

## 2. Métricas de verificación

- `format:check`: `PASS`
- `lint`: `PASS` (`exit=0`, `files=329`, `errors=0`, `warnings=0`)
- `typecheck`: `PASS` (`exit=0`)
- `test:contract`: `PASS` (`11/11`)
- `ops:observability-check`: `PASS` (`4/4`)
- `security:sca`: `PASS` (`high=0`, `critical=0`, `moderate=6`, `low=1`)
- `security:sast`: `PASS` (`6/6`, `files=329`, `errors=0`, `warnings=0`)
- `security:secrets`: `PASS` (`files=752`, `findings=0`, `gitleaks=NOT_INSTALLED_IN_LOCAL_PATH`)
- `db:migrate:fresh`: `PASS` (`mode=pglite-dev`, `tables=17/17`, `forceRls=17/17`)
- `db:migrate:previous`: `PASS` (`mode=pglite-dev`, `tables=17/17`, `forceRls=17/17`, `refErrors=0`)
- `db:seed:check`: `PASS` (`mode=pglite-dev`, `tables=17/17`, `forceRls=17/17`, `regCents=18650`, `payCents=17050`)
- `test:coverage` (paralelismo por defecto, `exit 0`): `PASS` (`42/42` archivos, `377/377` tests, `186.33s`; y re-verificado `tests/unit/communications-outbox.test.ts` `11/11` tras añadir `driver: "pglite"` al doble de `DbExecutor`)
  - **Global:** **`lines=98.76%`** (`9184/9299`), **`statements=98.74%`** (`9332/9451`), **`functions=99.04%`** (`1661/1677`), **`branches=95.66%`** (`7231/7559`)
  - **Diff `src/` (`P4-010`, 6 archivos):** **`lines=301/301 (100.00%)`**, **`branches=274/281 (97.51%)`**, **`functions=39/39 (100.00%)`**
  - **`src/modules/communications/domain/confirmation-outbox.ts`:** **`100.00% L / 100.00% B / 100.00% F`** (`150/150 L`, `111/111 B`, `16/16 F`)
  - **`src/modules/communications/infrastructure/communication-outbox-repository.ts`:** **`100.00% L / 100.00% B / 100.00% F`**
  - **`src/modules/communications/infrastructure/resend-email-config.ts`:** **`100.00% L / 100.00% B / 100.00% F`**
  - **`src/modules/communications/application/dispatch-confirmation-emails.ts`:** **`100.00% L / 96.38% B / 100.00% F`**
  - **`src/modules/communications/infrastructure/resend-email-client.ts`:** **`100.00% L / 93.33% B / 100.00% F`**
- `corepack pnpm exec vitest run --project integration --no-file-parallelism`: `PASS` (`19/19` archivos, `87/87` tests, `345.53s`)
- `corepack pnpm run build`: `PASS` (Next.js `16.4.6` Turbopack; `0` nuevos endpoints HTTP públicos)

## 3. Hallazgos corregidos durante desarrollo y riesgos residuales

- **PL/pgSQL record evaluation (`20261231000001`):** los tests de integración (`commNullReg`, `commNoParticipant`) detectaron que evaluar `v_reg.status` / `v_rp.anonymized_at_utc` en expresiones `OR`/`AND` tras `FOUND = FALSE` podía lanzar `record is not assigned yet`. Se corrigió extrayendo escalares dentro de bloques `IF v_*_found THEN`.
- **Control chars antes de `.trim()` y regex lineal (`confirmation-outbox.ts`):** se validaron caracteres de control antes de `.trim()` en `isValidEmailAddress`, `validateAppBaseUrl` y `validateConfirmationEmailConfig`, y se sustituyó la regex de timestamps por `isUtcIsoTimestamp` sin cuantificadores anidados (`0` warnings ESLint).
- **Red real y PGlite mono-sesión:** `0` llamadas reales a Resend en CI/tests; `SKIP LOCKED` y leases verificados sobre `@electric-sql/pglite@0.5.16`. La validación multi-sesión real bajo `G3_DB_MODE=ephemeral-pg-url` sigue obligatoria en `staging`/`G6`.
- **`gitleaks`:** no instalado en el `PATH` local; `secretlint` + escáner OAK finalizaron con `0` hallazgos.