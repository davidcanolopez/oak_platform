# Plan de rollback y compatibilidad hacia atrás — P5-011

## 1. Estrategia de despliegue y compatibilidad

- La migración `supabase/migrations/20270101000001_briefing_outbox_rpcs.sql` es **estrictamente aditiva y forward-only**.
- No modifica tablas ni políticas previas ni altera `EXPECTED_BUSINESS_TABLES` (`17/17`).
- Las columnas nuevas `batch_id` y `subject_code` en `public.communication_logs` son **nulables**, manteniendo compatibilidad total con `P4-010` (`REGISTRATION_CONFIRMATION`) y `GET /outcome`.
- `public.briefing_batches` nace con `ENABLE + FORCE ROW LEVEL SECURITY` y `0` políticas para `anon`/`authenticated`.

## 2. Rollback de aplicación (preferido, reversible en minutos)

1. Revertir el commit / PR de `P5-011` en `master` y redesplegar la aplicación sin los 4 Route Handlers `/api/v1/pro/events/[eventId]/communications/**`.
2. Las columnas nulables `communication_logs.{batch_id,subject_code}`, la tabla auxiliar `briefing_batches` y las 9 RPCs `SECURITY DEFINER` revocadas pueden permanecer dormidas sin afectar `REGISTRATION_CONFIRMATION`, `checkout`, `webhooks` ni el catálogo público.

## 3. Rollback de base de datos (destructivo — requiere aprobación explícita del usuario)

> **PRECAUCIÓN:** No ejecutar en staging/producción sin aprobación explícita y copia de seguridad verificada. Preservar cualquier fila ya registrada en `public.audit_logs` (`BRIEFING_BATCH_SENT`, append-only).

1. Verificar si existen filas `ORGANIZER_BRIEFING` con `batch_id IS NOT NULL` y exportar metadatos agregados si aplica.
2. Revocar/eliminar en una nueva migración correctiva forward-only (nunca editar migraciones ya aplicadas):
   - `DROP FUNCTION IF EXISTS public.oak_list_briefing_batches(UUID, UUID, INTEGER, INTEGER);`
   - `DROP FUNCTION IF EXISTS public.oak_get_briefing_batch_status(UUID, UUID, UUID, TEXT[]);`
   - `DROP FUNCTION IF EXISTS public.oak_mark_briefing_outbox_failed(UUID, UUID, TEXT, BOOLEAN, INTEGER, INTEGER, TIMESTAMPTZ);`
   - `DROP FUNCTION IF EXISTS public.oak_mark_briefing_outbox_sent(UUID, UUID, TEXT, TIMESTAMPTZ);`
   - `DROP FUNCTION IF EXISTS public.oak_claim_briefing_batch_outbox(UUID, UUID, UUID, TEXT, INTEGER, INTEGER, TIMESTAMPTZ);`
   - `DROP FUNCTION IF EXISTS public.oak_commit_briefing_batch(UUID, UUID, UUID, TEXT, TEXT, TEXT, TEXT, TEXT, UUID[], UUID[], UUID, TEXT, TIMESTAMPTZ);`
   - `DROP FUNCTION IF EXISTS public.oak_store_briefing_preview(UUID, UUID, TEXT, TIMESTAMPTZ, TEXT, TEXT, TEXT, INTEGER, TIMESTAMPTZ);`
   - `DROP FUNCTION IF EXISTS public.oak_resolve_briefing_recipients(UUID, UUID, UUID[], UUID[], TEXT[]);`
   - `DROP FUNCTION IF EXISTS public.oak_assert_briefing_event_access(UUID, UUID, TEXT[], BOOLEAN);`
   - `DROP INDEX IF EXISTS public.communication_logs_briefing_retry_idx;`
   - `DROP INDEX IF EXISTS public.communication_logs_briefing_batch_idx;`
   - `ALTER TABLE public.communication_logs DROP CONSTRAINT IF EXISTS communication_logs_batch_id_fkey, DROP CONSTRAINT IF EXISTS communication_logs_subject_code_check, DROP COLUMN IF EXISTS batch_id, DROP COLUMN IF EXISTS subject_code;`
   - `DROP TABLE IF EXISTS public.briefing_batches;`
