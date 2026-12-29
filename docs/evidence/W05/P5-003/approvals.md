# Registro de aprobaciones y gobernanza — P5-003

## 1. Separación de responsabilidades

| Rol | Agente | Estado | Alcance y regla aplicada |
| --- | --- | --- | --- |
| **Execution Owner** | `backend-datos` | Entregado (`DESARROLLO` — `2026-12-28`) | Implementación de `AMB-P503-01` (`AC-J06-05` / `INV-10` / `NT-16`) en `src/shared/contracts/organizer-ops.ts`, `src/modules/organizer-ops/**`, tests unitarios e integración PGlite (`FORCE RLS`), paquete `P5-003.md` y evidencia `W05/P5-003`. **Prohibida la autoaprobación.** |
| **Peer Reviewer independiente** | `arquitecto-seguridad` | `PENDIENTE` | Revisión independiente (`!= backend-datos`) de validaciones Zod (`422`), ausencia de `admin-client`/`withSystemBypassTx`, orden de locks anti-deadlock (`events -> event_modalities ORDER BY id ASC -> price_tiers ORDER BY id ASC`), anti-IDOR `404`, reglas `INV-10` (`409 EVENT_EDIT_INCOMPATIBLE_WITH_REGISTRATIONS`), captura FK `23503` sin fugas PG y `AuditLog EVENT_CAPACITY_UPDATED` sin PII. |
| **Release Guardian** | `release-guardian` | `PENDIENTE` | Verificación independiente sobre PR y veredicto `ACEPTADA` previo a fusión. |

## 2. Verificación previa a transición `DESARROLLO -> PEER_REVIEW -> QA -> ACEPTADA`

- [x] Rama `feat/p5-003-modalities-tiers` creada desde `origin/master @ 8e72eed780cbd762252e98866876cd76915dbd71`.
- [x] Diff estrictamente acotado a `allowed_paths`.
- [x] Checks locales `format:check`, `lint`, `typecheck`, `test:contract`, `security:sca`, `security:sast`, `security:secrets`, `test:unit`, `test:coverage`, `integration` (`12/12`, `64/64`) y `build` en verde (`EXIT 0`).
- [ ] Checks de CI en GitHub Actions (`4/4 PASS`) sobre PR abierto hacia `master` (sin fusionar).
- [ ] Revisión independiente aprobada por `arquitecto-seguridad`.
- [ ] `Release Guardian` emite veredicto `ACEPTADA` para `P5-003`.