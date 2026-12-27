# Registro de aprobaciones y gobernanza — P5-001

## 1. Separación de responsabilidades

| Rol | Agente | Estado | Alcance y regla aplicada |
| --- | --- | --- | --- |
| **Execution Owner** | `backend-datos` | Entregado (`DESARROLLO` — `2026-12-27`) | Implementación de `UC-ORG-02` (`POST /pro/invitacion`, `POST /api/v1/pro/invitations/accept`, `AMB-P5-01`..`AMB-P5-04`), pruebas unitarias e integración PGlite (`FORCE RLS`), paquete `P5-001.md` y evidencia `W05/P5-001`. **Prohibida la autoaprobación.** |
| **Peer Reviewer independiente** | `arquitecto-seguridad` | `PENDIENTE` | Revisión independiente (`!= backend-datos`) de `AMB-P5-01` (JSON + form-urlencoded, `GET -> 405`), `AMB-P5-02` (fail-closed `email_verified_at_utc`, `deleted_at_utc`, igualdad de email sin fuga ni consumo), `AMB-P5-03` (CSRF + rate limit pre-auth), `AMB-P5-04` (`audit_logs` + `FOR UPDATE` + spoofing RLS) y cambio mínimo autorizado en `tests/unit/organization-rbac.test.ts`. |
| **Release Guardian** | `release-guardian` | `PENDIENTE` | Verificación independiente en checkout limpio y veredicto `ACEPTADA` previo a fusión del PR. |

## 2. Verificación previa a transición `DESARROLLO -> PEER_REVIEW -> QA -> ACEPTADA`

- [x] Rama `feat/p5-001-invite-accept` creada exactamente sobre `origin/master @ 64771190fa2d9206c05508561745dcc60b15d549`.
- [x] Diff acotado exclusivamente a `allowed_paths` (incluyendo `tests/unit/organization-rbac.test.ts` autorizado por orquestador `2026-12-27T16:35:35Z`).
- [x] Checks locales `G1–G3` y `build` en verde (`EXIT 0`).
- [ ] Checks de CI en GitHub Actions (`4/4 PASS`) sobre PR abierto hacia `master` (sin fusionar).
- [ ] Revisión independiente aprobada por `arquitecto-seguridad`.
- [ ] `Release Guardian` emite veredicto `ACEPTADA` para `P5-001`.
