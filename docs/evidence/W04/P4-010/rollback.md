# Plan de rollback — P4-010

## 1. Estrategia preferida (despliegue / aplicación)

La migración `supabase/migrations/20261231000001_communication_outbox_rpcs.sql` es **aditiva y forward-only**:

- Añade 5 columnas con valores por defecto seguros o nulables (`attempt_count`, `claimed_until_utc`, `next_retry_at_utc`, `last_error_code`, `updated_at_utc`) sobre `public.communication_logs`, 2 restricciones `CHECK`, 1 índice parcial de worker y 3 RPCs `SECURITY DEFINER` revocadas a `PUBLIC`, `anon`, `authenticated` y `oak_app_runtime`.
- No modifica el enum cerrado `status IN ('PENDING','SENT','FAILED')`, no altera `provider = 'resend_sandbox'`, mantiene `FORCE RLS`, no añade políticas RLS y no modifica migraciones `20261217000001..20261230000001`.
- Si es necesario revertir `P4-010` en staging/producción:
  1. Detener la ejecución del worker de confirmación de correos (no hay endpoint HTTP público nuevo que deshabilitar).
  2. Revertir el artefacto / commit de aplicación al SHA `6c6ddd2b90fba2db4ddb3ff58178563c95934222` (`master` previa).
  3. Las columnas aditivas y las 3 RPCs permanecen inocuas para versiones previas (`backward-compatible`), y las filas `PENDING` en `public.communication_logs` se conservan intactas para reprocesamiento tras el forward-fix.

## 2. Forward-fix / limpieza controlada (solo con aprobación explícita)

Antes de cualquier `DROP` destructivo (prohibido sin aprobación explícita del usuario y snapshot previo), comprobar que no existen filas en vuelo con lease activo ni reintentos programados:

```sql
SELECT count(*)
  FROM public.communication_logs
 WHERE communication_type = 'REGISTRATION_CONFIRMATION'
   AND status = 'PENDING'
   AND (claimed_until_utc IS NOT NULL OR next_retry_at_utc IS NOT NULL OR attempt_count > 0);
```

Solo si el conteo es `0` y bajo ventana aprobada:
1. Revocar y eliminar las 3 funciones:
   - `DROP FUNCTION IF EXISTS public.oak_claim_pending_confirmation_outbox(INTEGER, INTEGER, INTEGER, UUID, UUID, TIMESTAMPTZ);`
   - `DROP FUNCTION IF EXISTS public.oak_mark_confirmation_outbox_sent(UUID, TEXT, TIMESTAMPTZ);`
   - `DROP FUNCTION IF EXISTS public.oak_mark_confirmation_outbox_failed(UUID, TEXT, BOOLEAN, INTEGER, INTEGER, TIMESTAMPTZ);`
2. `DROP INDEX IF EXISTS public.communication_logs_confirm_pending_worker_idx;`
3. `ALTER TABLE public.communication_logs DROP CONSTRAINT IF EXISTS communication_logs_attempt_count_check;`
4. `ALTER TABLE public.communication_logs DROP CONSTRAINT IF EXISTS communication_logs_last_error_code_check;`
5. `ALTER TABLE public.communication_logs DROP COLUMN IF EXISTS updated_at_utc, DROP COLUMN IF EXISTS last_error_code, DROP COLUMN IF EXISTS next_retry_at_utc, DROP COLUMN IF EXISTS claimed_until_utc, DROP COLUMN IF EXISTS attempt_count;`