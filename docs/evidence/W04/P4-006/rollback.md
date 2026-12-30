# Plan de rollback — P4-006

## 1. Estrategia preferida (despliegue / aplicación)

La migración `supabase/migrations/20261230000001_payment_webhook_rpcs.sql` es **aditiva y forward-only**:

- Añade una columna nulable (`compensation_metadata JSONB DEFAULT NULL`) en `public.payment_webhook_events`, una restricción `CHECK`, un índice parcial y 3 RPCs nuevas revocadas a `PUBLIC`, `anon`, `authenticated` y `oak_app_runtime`.
- No modifica tablas previas, no altera `public.payments.status` y no toca migraciones `20261217000001..20261229000001`.
- Si es necesario revertir `P4-006` en staging/producción:
  1. Revertir el artefacto / commit de aplicación al SHA `e993b4c2d0a3ade38c62f66dc723b7da324c03ea` (`master` previa).
  2. La columna nulable `compensation_metadata` y las 3 RPCs permanecen inocuas para la versión anterior (`backward-compatible`).
  3. Deshabilitar temporalmente el endpoint webhook en el panel de Stripe test o rotar `<STRIPE_WEBHOOK_SECRET>` para detener reintentos hasta completar el forward-fix.

## 2. Forward-fix / limpieza controlada (solo con aprobación explícita)

Antes de ejecutar cualquier `DROP` destructivo (prohibido sin aprobación de usuario y snapshot previo), comprobar que no existen filas en `LATE_SETTLEMENT_CONFLICT` o `LATE_SETTLEMENT_REFUND_INITIATED` pendientes de reembolso:

```sql
SELECT count(*) FROM public.payment_webhook_events
 WHERE processing_status IN ('LATE_SETTLEMENT_CONFLICT', 'LATE_SETTLEMENT_REFUND_INITIATED');
```

Solo si el conteo es `0` y bajo ventana aprobada:
1. Revocar y eliminar las 3 funciones (`oak_process_stripe_webhook_event`, `oak_mark_late_settlement_refund_initiated`, `oak_record_webhook_compensation_failure`).
2. `DROP INDEX IF EXISTS public.payment_webhook_events_pending_comp_idx;`
3. `ALTER TABLE public.payment_webhook_events DROP CONSTRAINT IF EXISTS payment_webhook_events_compensation_metadata_check;`
4. `ALTER TABLE public.payment_webhook_events DROP COLUMN IF EXISTS compensation_metadata;`
