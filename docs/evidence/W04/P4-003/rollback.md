# Plan de rollback y compatibilidad — P4-003

## 1. Estrategia forward-only y compatibilidad hacia atrás

- La migración `supabase/migrations/20261228000001_active_price_tier_rpc.sql` es **aditiva y forward-only**.
- No modifica tablas, columnas, índices, políticas RLS, `public.oak_guard_registrations_update()` ni ninguna migración anterior (`20261217000001`, `20261219000001`, `20261220000001`, `20261227000001`).
- `public.oak_change_draft_modality(UUID, UUID)` mantiene exactamente la firma de 2 argumentos, el `RETURNS TABLE` de 22 columnas y los permisos (`REVOKE` a `PUBLIC, anon, oak_app_runtime`; `GRANT EXECUTE` a `authenticated`).
- `RegistrationRepository.refreshDraftPricing` es opcional en la interfaz para no romper consumidores previos mientras `createPgRegistrationRepository` siempre lo provee de forma atómica.

## 2. Reversión SQL verificable

Ejecutar primero `git revert <merge_sha>` del código de aplicación que invoca `public.oak_select_active_price_tier(UUID)` y `recalculateDraftPricing`, y a continuación (con rol propietario de esquema o preferiblemente vía nueva migración correctiva forward-only sin alterar checksums de `public.oak_schema_migrations`):

```sql
SET lock_timeout = '5s';
SET statement_timeout = '30s';

DROP FUNCTION IF EXISTS public.oak_select_active_price_tier(UUID);
```

Para restaurar el cuerpo previo de `public.oak_change_draft_modality(UUID, UUID)` si fuese necesario, ejecutar exactamente la definición y los `REVOKE`/`GRANT` de `supabase/migrations/20261227000001_draft_modality_rpc.sql` (líneas 16–308).

## 3. Impacto y verificación posterior al rollback

- **Impacto en datos:** nulo (`0` tablas ni filas alteradas; la migración no contiene `ALTER TABLE`, `INSERT`, `UPDATE` ni `DELETE`).
- **Verificación:**
  1. Confirmar en `pg_proc` ausencia de `public.oak_select_active_price_tier`.
  2. Confirmar que `public.oak_change_draft_modality(UUID, UUID)` sigue con `prosecdef = true`, `proconfig = ['search_path=public, pg_temp']` y permisos solo para `authenticated`.
  3. Confirmar que `public.oak_guard_registrations_update` sigue en `prosecdef = false` y continúa rechazando `UPDATE` directo de modalidad/tarifa/importes con `SQLSTATE 42501`.
  4. Confirmar integridad `17/17` tablas con `FORCE RLS`.
- **Reversión de código de aplicación:** `git revert <merge_sha>` (`< 5 min`, sin pérdida de datos ni cambios en `oak-api.v1.json` / `oak-events.v1.json`).