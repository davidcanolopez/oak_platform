# Registro de aprobaciones y gobernanza — P4-003

## 1. Separación de responsabilidades

| Rol | Agente | Estado | Alcance y regla aplicada |
| --- | --- | --- | --- |
| **Execution Owner** | `backend-datos` | En entrega (`DESARROLLO -> PEER_REVIEW`, `2026-12-28`) | Implementación de migración aditiva `20261228000001_active_price_tier_rpc.sql`, calculadora pura `domain/pricing.ts`, `recalculateDraftPricing` (`refreshDraftPricing`), refactor `selectActivePriceTier` vía RPC `SECURITY DEFINER`, pruebas unitarias e integración PGlite, paquete `P4-003.md` y evidencia `W04/P4-003`. **Prohibida la autoaprobación.** |
| **Peer Reviewer independiente** | `arquitecto-seguridad` | `PENDIENTE` | Revisión independiente (`!= backend-datos`) de `oak_select_active_price_tier` (`SECURITY DEFINER`, `search_path = public, pg_temp`, 0 PII, aislamiento `oak_can_read_event`), orden canónico anti-deadlock y filtro `max_quantity` en `oak_change_draft_modality`, `oak_guard_registrations_update()` intacto, `0` `admin-client`/`withSystemBypassTx` en `src/**`, `409 PRICE_TIER_CHANGED` en `POST /review` y ajustes autorizados en `registration-repository.test.ts` / `registration-draft.test.ts`. |
| **Release Guardian** | `release-guardian` | `PENDIENTE` | Verificación independiente sobre checkout limpio, validación de gates `G2` (`>= 90%` diff L & B, `100%` en `domain/pricing.ts`) y `G3` (`db:migrate:fresh`, `db:migrate:previous`, `db:seed:check`, suite integración completa PGlite) y CI `4/4 PASS`. |

## 2. Notas de gobernanza contractual y ajustes autorizados

- `docs/architecture/contracts/oak-api.v1.json` y `docs/architecture/contracts/oak-events.v1.json` **no fueron modificados** en `P4-003`.
- No se añade ningún endpoint REST nuevo para `recalculateDraftPricing`.
- Se dejan documentados los dos ajustes mínimos autorizados por el orquestador para mantener seguridad `NT-07` sin debilitar aserciones:
  1. `tests/unit/registration-repository.test.ts`: selector mock SQL `FROM public.price_tiers AS pt` -> `oak_select_active_price_tier`.
  2. `tests/integration/registration-draft.test.ts` (L1305–L1312): expiración/apertura de `event1Mod28kTierEarly`/`event1Mod28kTierRegular` relativa a `timezone('utc', now())` dentro de `withSystemBypassTx`, manteniendo `oak_select_active_price_tier(UUID)` sin `p_now_utc`.
- Validación en PostgreSQL real (`G3_DB_MODE=ephemeral-pg-url`) recomendada en `staging`/`G6` para confirmar concurrencia real y locks `FOR SHARE` / `FOR UPDATE` fuera de PGlite WASM.