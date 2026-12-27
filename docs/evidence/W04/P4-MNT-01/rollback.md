# Plan de rollback y compatibilidad — P4-MNT-01

## 1. Estrategia forward-only y compatibilidad hacia atrás

- La migración `supabase/migrations/20261227000001_draft_modality_rpc.sql` es **estrictamente aditiva y forward-only**.
- No modifica ni elimina tablas, columnas, índices, políticas RLS, `public.oak_guard_registrations_update()` ni ninguna migración previa (`20261217000001`, `20261219000001`, `20261220000001`).
- Los módulos `athlete` y `catalog` conservan todos sus símbolos y contratos públicos preexistentes (re-exportando desde `src/shared/contracts/madrid-municipalities.ts`).
- `upsertAthleteProfileInTx(tx, input)` es retrocompatible con `updateMyProfile` (`P4-001`) porque los campos presentes como `null` siguen limpiando la columna y solo `undefined` preserva el valor existente.

## 2. Reversión SQL verificable (RPC)

Ejecutar con un rol propietario de esquema en el entorno objetivo únicamente si `P4-002` todavía no depende de la función (o tras revertir primero el tráfico de aplicación que la invoca):

```sql
SET lock_timeout = '5s';
SET statement_timeout = '30s';

DROP FUNCTION IF EXISTS public.oak_change_draft_modality(UUID, UUID);
```

- **Impacto en datos:** nulo (`0` tablas ni filas alteradas; no existen `DELETE` ni `ALTER TABLE` en la migración).
- **Verificación posterior al rollback:**
  1. Confirmar ausencia de `public.oak_change_draft_modality` en `pg_proc`.
  2. Confirmar que `public.oak_guard_registrations_update` sigue en `prosecdef = false` y continúa rechazando `UPDATE` directo de modalidad/tarifa/importes con `SQLSTATE 42501`.
  3. Confirmar integridad `17/17` tablas con `FORCE RLS`.
- **Nota operativa:** en entornos donde ya se registró `20261227000001` en `public.oak_schema_migrations`, preferir una migración correctiva forward-only (`DROP FUNCTION IF EXISTS ...` o reemplazo `CREATE OR REPLACE FUNCTION ...`) en lugar de alterar el historial de checksums de `oak_schema_migrations`.

## 3. Reversión de código de aplicación

```bash
git revert <merge_sha>
```

- Tiempo estimado de reversión: `< 5 min`.
- Sin pérdida de datos, sin cambios de `oak-api.v1.json` ni `oak-events.v1.json`, y sin impacto en `P4-001` ni `P5-001`.
