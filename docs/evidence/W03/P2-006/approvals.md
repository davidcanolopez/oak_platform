# Registro de aprobaciones y gobernanza — P2-006

## 1. Separación de responsabilidades

| Rol | Agente | Estado | Alcance y regla aplicada |
| --- | --- | --- | --- |
| **Execution Owner** | `backend-datos` | Completado (`PEER_REVIEW` — `2026-12-20`) | Migración forward-only `supabase/migrations/20261219000001_rls_hardening.sql` (cierres `P2-002 P2`, `P3-1`, `P3-2` y guarda anti-spoofing `SECURITY INVOKER`), `docs/db/ROLLBACK_P2_006.md`, suite exhaustiva `tests/integration/rls-isolation.test.ts`, ajuste mínimo de harness `N-1 -> N` en `scripts/db/migrate-from-previous.ts` y `tests/integration/db-schema-migrations.test.ts`, paquete `P2-006.md` y evidencia `W03/P2-006`. **Prohibida la autoaprobación** conforme a `AGENTS.md` y `.agents/rules/oak-quality-gates.md`. |
| **Peer Reviewer independiente** | `arquitecto-seguridad` | `PENDIENTE` | Revisión técnica y de seguridad independiente (`!= backend-datos`) de `oak_is_privileged_system_scope`, triggers `BEFORE UPDATE` `SECURITY INVOKER`, cierres `P2-002 P2/P3-1/P3-2`, cobertura 17/17 tablas y pruebas negativas. |
| **Release Guardian (G1/G2/G3-RLS)** | `Release Guardian` | `PENDIENTE` | Verificación independiente en checkout limpio y veredicto `ACEPTADA` previo a fusión del PR hacia `master`. |

## 2. Verificación previa a transición `PEER_REVIEW -> QA -> ACEPTADA`

- [x] `supabase/migrations/20261217000001_initial_schema.sql`, `src/**`, `tests/unit/**`, `package.json`, `pnpm-lock.yaml` y `sites/**` intactos.
- [x] Evidencia verbatim de Steps 1–3 registrada en `docs/evidence/W03/P2-006/commands.txt` (`format:check`, `lint`, `typecheck`, `test:unit 106/106`, `test:coverage 97.99%/93.03%`, `db:migrate:fresh`, `db:migrate:previous`, `db:seed:check`, `test:integration 23/23`, `build`, `security:sca`, `security:secrets`, `sites/** 19/19 MATCH`, higiene).
- [ ] Revisión independiente aprobada por `arquitecto-seguridad`.
- [ ] Checks de CI en GitHub Actions en verde sobre la PR hacia `master` (sin fusionar).
- [ ] `Release Guardian` emite veredicto `ACEPTADA` para `P2-006`.
