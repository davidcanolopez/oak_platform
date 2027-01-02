# Registro de aprobaciones y gobernanza — P5-011

## 1. Separación de responsabilidades

| Rol | Agente | Estado | Alcance y regla aplicada |
| --- | --- | --- | --- |
| **Execution Owner** | `backend-datos` | Entregado (`DESARROLLO` — `2026-12-31`) | Implementación **Vía B** de `P5-011` (`UC-COM-02`, `UC-COM-03`, `UC-COM-04` / `EVT-COM-02`), migración aditiva `20270101000001_briefing_outbox_rpcs.sql`, 4 Route Handlers, tests unitarios e integración PGlite (`FORCE RLS`), paquete `P5-011.md` y evidencia `W05/P5-011`. **Prohibida la autoaprobación.** |
| **Peer Reviewer independiente** | `arquitecto-seguridad` | `PENDIENTE` | Revisión independiente (`!= backend-datos`) de RBAC `org:communications:read/send`, `organizations.status = 'ACTIVE'` en app y RPCs, anti-IDOR (`DRAFT -> 404` / no-`DRAFT -> 403`), `briefing_batches` `FORCE RLS` (`0` políticas), hash SHA-256 de `Idempotency-Key`, 0 HTML/PII persistidos, `AuditLog BRIEFING_BATCH_SENT`, `pro-briefing-send-10per5m`, concurrencia `NT-17` y exclusión `BR-01` en `preview`/`send`/`retry`. |
| **Release Guardian** | `release-guardian` | `PENDIENTE` | Verificación independiente sobre PR hacia `master` y veredicto `ACEPTADA` previo a fusión. |

## 2. Verificación previa a transición `DESARROLLO -> PEER_REVIEW -> QA -> ACEPTADA`

- [x] Rama `feat/p5-011-organizer-briefing` creada desde `master @ 7d07a7cdb82347273f101b4cea9dceabf653b5b0`.
- [x] Paquete `docs/agentic/packets/P5-011.md` fijando Vía B explícitamente.
- [x] Diff estrictamente acotado a `allowed_paths` (`0` archivos en `forbidden_paths`, `0` ediciones en `src/modules/organizer-ops/**`, `scripts/db/**`, `scripts/security/run-sast.ts` o `supabase/migrations/202612*.sql`).
- [x] Checks locales `format:check`, `lint`, `typecheck`, `test:contract` (`11/11`), `ops:observability-check` (`4/4`), `security:sca`, `security:sast` (`6/6`), `security:secrets` (`0` findings), `db:migrate:fresh`/`previous`/`seed:check` (`pglite-dev`, `DEV_PRECHECK_ONLY`), `test:coverage` (`99.64% L / 91.02% B` diff `src/`), `integration --no-file-parallelism` (`21/21`, `97/97`) y `build` en verde (`EXIT 0`).
- [ ] Checks de CI en GitHub Actions sobre PR abierto hacia `master` (sin fusionar).
- [ ] Revisión independiente aprobada por `arquitecto-seguridad`.
- [ ] `Release Guardian` emite veredicto `ACEPTADA` para `P5-011`.
