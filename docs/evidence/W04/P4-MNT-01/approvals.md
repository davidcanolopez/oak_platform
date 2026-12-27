# Registro de aprobaciones y gobernanza — P4-MNT-01

## 1. Separación de responsabilidades

| Rol | Agente | Estado | Alcance y regla aplicada |
| --- | --- | --- | --- |
| **Execution Owner** | `backend-datos` | En entrega (`DESARROLLO -> PEER_REVIEW`, `2026-12-27`) | Implementación de `P4-MNT-01` (`AMB-P407-02`, `AMB-P402-01`, `AMB-P402-03`, `AMB-SYNC-01`), migración aditiva `20261227000001_draft_modality_rpc.sql`, pruebas unitarias e integración PGlite, paquete `P4-MNT-01.md` y evidencia `W04/P4-MNT-01`. **Prohibida la autoaprobación ni el merge.** |
| **Peer Reviewer independiente** | `arquitecto-seguridad` | `PENDIENTE` | Revisión independiente (`!= backend-datos`) de `oak_change_draft_modality` (`SECURITY DEFINER`, `search_path = public, pg_temp`, `v_actor_id` previo a claims, denegación `ADMIN`/soft-deleted/missing, guardado/restauración de claims en ruta normal y `EXCEPTION WHEN OTHERS`, ausencia de `DELETE` interno, privilegios `REVOKE`/`GRANT`, `oak_guard_registrations_update()` intacto), `upsertAthleteProfileInTx` (`undefined` vs `null`, `0` `withSystemBypassTx`, `0` `AuditLog` oculto) y pureza de `madrid-municipalities.ts`. |
| **Release Guardian** | `release-guardian` | `PENDIENTE` | Verificación independiente en checkout limpio, validación de gates `G1-G3` con `20261227000001` sobre PGlite y confirmación del registro `staging`/`G6` para PostgreSQL real antes de autorizar `ACEPTADA` y desbloquear `P4-002`/`P4-007`/`P5-002`. |

## 2. Notas de gobernanza

- `oak-api.v1.json`, `oak-events.v1.json`, migraciones previas (`20261217000001`, `20261219000001`, `20261220000001`), `package.json`, `pnpm-lock.yaml`, `scripts/**` y `sites/**` **no fueron modificados**.
- La estructura preparatoria fue aprobada previamente por `Release Guardian` (`4398a6ef`) y `analista-funcional` (`be5b503f`).
- Este PR se entrega **sin merge** y con aprobaciones en `PENDIENTE`.
