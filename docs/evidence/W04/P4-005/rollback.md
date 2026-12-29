# Plan de rollback — P4-005 (`20261229000001_payment_checkout_rpcs.sql`)

## 1. Impacto en datos y compatibilidad

- `20261229000001_payment_checkout_rpcs.sql` es **estrictamente aditiva**: no altera columnas, tablas, índices, triggers ni políticas RLS existentes.
- Añade únicamente 3 funciones `SECURITY DEFINER`:
  - `public.oak_create_or_reuse_payment_attempt(UUID, UUID)`
  - `public.oak_attach_payment_checkout_session(UUID, UUID, TEXT)`
  - `public.oak_fail_payment_and_release_checkout_hold(UUID, UUID, UUID)`
- Revertir el despliegue de la aplicación desactiva `POST /api/v1/registrations/[registrationId]/checkout` sin afectar a `P4-004` (`confirm-free`, `cancel`, `reserve`).

## 2. Procedimiento de rollback (si se requiere retirada de BD)

1. Revertir el merge/PR de `feat/p4-005-stripe-checkout` para retirar la ruta HTTP y el módulo `src/modules/payments`.
2. Si además se requiere retirar explícitamente las 3 RPCs en un entorno de pruebas/staging, ejecutar con aprobación explícita una migración forward-only compensatoria:

```sql
REVOKE ALL ON FUNCTION public.oak_create_or_reuse_payment_attempt(UUID, UUID) FROM authenticated, anon, PUBLIC;
REVOKE ALL ON FUNCTION public.oak_attach_payment_checkout_session(UUID, UUID, TEXT) FROM authenticated, anon, PUBLIC;
REVOKE ALL ON FUNCTION public.oak_fail_payment_and_release_checkout_hold(UUID, UUID, UUID) FROM authenticated, anon, PUBLIC;

DROP FUNCTION IF EXISTS public.oak_fail_payment_and_release_checkout_hold(UUID, UUID, UUID);
DROP FUNCTION IF EXISTS public.oak_attach_payment_checkout_session(UUID, UUID, TEXT);
DROP FUNCTION IF EXISTS public.oak_create_or_reuse_payment_attempt(UUID, UUID);
```

3. **Integridad de registros históricos:** no borrar filas de `public.payments` ni `public.audit_logs` (`audit_logs` es inmutable append-only). Cualquier inscripción en `PENDING_PAYMENT` con hold vencido queda cubierta por el RPC `public.oak_release_expired_pending_registration` de `P4-004`.