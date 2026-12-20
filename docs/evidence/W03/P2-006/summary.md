# Resumen de entrega — P2-006

- **Paquete:** `P2-006` — Endurecimiento RLS aditivo + Suite exhaustiva de aislamiento RLS (`17/17` tablas)
- **Rama:** `feat/p2-006-rls-isolation-hardening` (desde `master @ d3f4a2b2491c04e9588de4cd60d3f77c7884b92a`)
- **Owner:** `backend-datos`
- **Peer Reviewer independiente:** `arquitecto-seguridad` (`PENDIENTE`)
- **Release Guardian:** `Release Guardian` (`PENDIENTE`)
- **Estado:** `PEER_REVIEW` (sin autoaprobación ni merge)

## 1. Cambios implementados

1. **Migración forward-only [`supabase/migrations/20261219000001_rls_hardening.sql`](../../../supabase/migrations/20261219000001_rls_hardening.sql)** (`20261217000001_initial_schema.sql` intacta):
   - **Predicado anti-spoofing `public.oak_is_privileged_system_scope(TEXT[])` (`SECURITY INVOKER`):** rechaza cualquier llamada con `current_user IN ('anon', 'authenticated', 'oak_app_runtime')` aunque se falsifique `request.jwt.claims`, exige `role = 'service_role'` + `scope` permitido y falla cerrado ante JSON nulo/inválido. `REVOKE ALL` desde `PUBLIC`; `GRANT EXECUTE` únicamente a `authenticated`.
   - **Cierre `P2-002 P2` (`registrations` y `registration_participants`):**
     - Trigger `BEFORE UPDATE` `oak_guard_registrations_update()` (`SECURITY INVOKER`, `scope` mínimo `SYSTEM_COMPENSATION | SYSTEM_WEBHOOK | MIGRATION_OR_SEED`): bloquea cambios fuera de `DRAFT`, bloquea mutación de `id`, `registration_code`, `user_id`, `event_id`, `event_modality_id`, `unit_amount_cents`, `fee_cents`, `total_cents`, `currency`, `confirmed_at_utc`, `reserved_until_utc` y `created_at_utc`, bloquea saltos a `CONFIRMED`/`PENDING_PAYMENT`/`REFUNDED` bajo RLS e impide cambiar `price_tier_id` hacia una tarifa de pago o incompatible (`42501`).
     - `registrations_insert_self_draft` exige `status = 'DRAFT'`, timestamps de confirmación/reserva nulos, evento `PUBLISHED` y coincidencia exacta de `amount_cents`, `management_fee_cents`, `total_cents` y `currency` con `public.price_tiers`.
     - `registrations_update_self` exige `USING (user_id = self AND status = 'DRAFT')` y `WITH CHECK (user_id = self AND status IN ('DRAFT', 'CANCELLED') AND confirmed_at_utc IS NULL AND reserved_until_utc IS NULL)`.
     - `registration_participants_insert_self` y `registration_participants_update_self` exigen `r.status = 'DRAFT'`.
   - **Cierre `P2-002 P3-1` (`consent_records_insert_self`):** exige `registration_id IS NULL OR EXISTS (SELECT 1 FROM public.registrations r WHERE r.id = consent_records.registration_id AND r.user_id = public.oak_actor_user_id())`.
   - **Cierre `P2-002 P3-2` (`organization_memberships_update_owner`):** trigger `BEFORE UPDATE` `oak_guard_organization_memberships_update()` (`SECURITY INVOKER`, `scope` mínimo `SYSTEM_COMPENSATION | MIGRATION_OR_SEED`) + `WITH CHECK (status IN ('INVITED', 'REVOKED'))`: bloquea `INVITED -> ACTIVE`, `REVOKED -> ACTIVE`, `ACTIVE -> ACTIVE`, mutaciones de `id`/`organization_id`/`created_at_utc` bajo RLS y bloquea `REVOKED -> ACTIVE` (`23514`) incluso en `SYSTEM_COMPENSATION`; preserva revocaciones/auto-revocaciones de `P2-005`, `REVOKED -> INVITED` y `acceptInvitation`.
2. **Rollback no destructivo:** [`docs/db/ROLLBACK_P2_006.md`](../../db/ROLLBACK_P2_006.md).
3. **Suite exhaustiva [`tests/integration/rls-isolation.test.ts`](../../../tests/integration/rls-isolation.test.ts):** `8/8` pruebas en PGlite real bajo `oak_app_runtime` (`NOBYPASSRLS` + `NOINHERIT` + `FORCE RLS 17/17`), cubriendo las `17/17` tablas de negocio, `anon`, `ATHLETE A` vs `ATHLETE B`, `ORG1 (ORG_OWNER / ORG_MANAGER / ORG_VIEWER)` vs `ORG2`, `INVITED`, `REVOKED`, `ORG_VIEWER` write-deny, `ADMIN` sin bypass implícito (`ADMIN_SUPPORT` con mínimo privilegio) y ataques reales para `P2-002 P2`, `P3-1`, `P3-2` y spoofing de `request.jwt.claims`.
4. **Corrección mínima de harness `N-1 -> N` (desbloqueo al existir 2 migraciones):** `scripts/db/migrate-from-previous.ts` ejecuta `baselineSql` antes de `maxCount: migrations.length - 1` y `tests/integration/db-schema-migrations.test.ts` verifica `appliedFromPreviousVersions` contiene `20261219000001` e `idempotentRetrySkippedVersions` contiene `20261217000001` y `20261219000001`.

## 2. Notas de alineación con esquema congelado

- **`ORG_MANAGER` vs `ORG_EDITOR`:** El enum congelado de `organization_memberships.org_role` (`ADR-003 §2.2`) es `ORG_OWNER | ORG_MANAGER | ORG_VIEWER`; `ORG_MANAGER` equivale al rol editor (`ORG_EDITOR`) citado en el enunciado.
- **Columnas de `registrations`:** Las columnas reales son `unit_amount_cents`, `fee_cents`, `total_cents`, `currency`, `event_id`, `event_modality_id`, `user_id`, `registration_code`, `confirmed_at_utc`, `reserved_until_utc` y `created_at_utc`.
- **Alcance limpio:** `0` cambios en `supabase/migrations/20261217000001_initial_schema.sql`, `src/**`, `tests/unit/**`, `package.json`, `pnpm-lock.yaml` y `sites/**`.

## 3. Resultados de verificación

| Check | Resultado |
| --- | --- |
| `format:check` / `lint --max-warnings=0` / `typecheck` | `PASS` (`0` warnings, `0` errores) |
| `test:unit` | `11` ficheros, `106/106 PASS` |
| `test:coverage` (global; `src/**` intacto) | `lines 97.99 % (2391/2440)`, `statements 97.85 % (2415/2468)`, `functions 98.56 % (480/487)`, `branches 93.03 % (2070/2225)` |
| `db:migrate:fresh` | `PASS` (`20261217000001`, `20261219000001`; `17/17` `FORCE RLS`) |
| `db:migrate:previous` | `PASS` (`baselineMarkerCount=1`, `applied=[20261219000001]`, `refErrors=0`, `17/17` `FORCE RLS`) |
| `db:seed:check` | `PASS` (igualdad exacta `17/17` tablas y totales `18650`/`17050`/`37000`, `0` duplicados/`D1-09`/no-`.invalid`/cupo) |
| `test:integration` | `5` ficheros, `23/23 PASS` (`rls-isolation 8/8`, `db-schema-migrations 8/8`, `db-seed 5/5`, `identity-auth 1/1`, `organization-rbac 1/1`) |
| `build` (`Next.js 16.4.6` Turbopack) | `PASS` |
| `security:sca` | `PASS` (`high=0`, `critical=0`, `moderate=14`, `low=1`) |
| `security:secrets` | `PASS` (`scannedFilesCount=380`, `findings=0`; `gitleaks` corre en GitHub Actions Linux CI) |
| `sites/**` SHA-256 baseline | `19/19 MATCH` |
| Higiene (`LF`/sin BOM/`.invalid`/`BANNED_DECK_TERMS`) | `PASS` (`0` violaciones) |

## 4. Rollback y riesgos residuales

- **Rollback:** Ver [`docs/db/ROLLBACK_P2_006.md`](../../db/ROLLBACK_P2_006.md).
- **Riesgos residuales:**
  1. `gitleaks` completo se ejecuta en GitHub Actions Linux CI (no instalado localmente en Windows).
  2. La suite de integración local corre sobre `@electric-sql/pglite@0.5.16` (`PostgreSQL 18.6 WASM`); en `staging` deberá re-verificarse con PostgreSQL real / `G3_DB_MODE=ephemeral-pg-url`.
  3. Cualquier migración DML futura que actualice `registrations` u `organization_memberships` debe declarar explícitamente `withSystemBypassTx` con el `scope` mínimo requerido.
