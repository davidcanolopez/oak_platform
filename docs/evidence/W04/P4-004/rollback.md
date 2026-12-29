# Plan de rollback y compatibilidad — P4-004

## 1. Estrategia forward-only y compatibilidad hacia atrás

- La migración `supabase/migrations/20261228000002_registration_slot_rpcs.sql` es **aditiva y forward-only**.
- No modifica tablas, columnas, índices, políticas RLS, `public.oak_guard_registrations_update()` ni ninguna migración anterior (`20261217000001..20261228000001`).
- Los nuevos métodos en `RegistrationRepository` (`reserveRegistrationSlot?`, `confirmFreeRegistration?`, `releaseOwnExpiredPendingRegistration?`, `cancelRegistration?`) son opcionales en la interfaz para compatibilidad con consumidores previos; `createPgRegistrationRepository` siempre los implementa.

## 2. Reversión SQL verificable

Ejecutar primero `git revert <merge_sha>` del código de aplicación que expone `confirm-free` e invoca los RPCs de `P4-004`, y después (vía nueva migración correctiva forward-only sin alterar checksums de `public.oak_schema_migrations`):

```sql
SET lock_timeout = '5s';
SET statement_timeout = '30s';

DROP FUNCTION IF EXISTS public.oak_reserve_registration_slot(UUID, UUID);
DROP FUNCTION IF EXISTS public.oak_confirm_free_registration(UUID, UUID);
DROP FUNCTION IF EXISTS public.oak_release_expired_pending_registration(UUID, UUID);
DROP FUNCTION IF EXISTS public.oak_release_own_expired_pending_registration(UUID);
DROP FUNCTION IF EXISTS public.oak_cancel_registration(UUID);
```

## 3. Impacto y verificación posterior al rollback

- **Impacto en datos:** nulo (`0` alteraciones de esquema ni borrado de filas). Las filas `CONFIRMED`/`CANCELLED`/`PENDING_PAYMENT`/`communication_logs`/`audit_logs` ya confirmadas deben reconciliarse por operación si el rollback ocurre tras tráfico en `staging`.
- **Verificación:**
  1. Confirmar ausencia en `pg_proc` de las 5 funciones de `20261228000002`.
  2. Confirmar que `public.oak_change_draft_modality`, `public.oak_select_active_price_tier` y `public.oak_guard_registrations_update` siguen intactas.
  3. Confirmar `17/17` tablas con `FORCE RLS`.
- **Reversión de aplicación:** `git revert <merge_sha>` (`< 5 min`, sin cambios en `oak-api.v1.json` / `oak-events.v1.json`).
