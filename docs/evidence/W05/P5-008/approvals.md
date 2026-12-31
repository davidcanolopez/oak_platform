# Registro de aprobaciones y gobernanza — P5-008

## 1. Separación de responsabilidades

| Rol | Agente | Estado | Alcance y regla aplicada |
| --- | --- | --- | --- |
| **Execution Owner** | `backend-datos` | Entregado (`DESARROLLO` — `2026-12-30`) | Implementación de `P5-008` (`UC-OPS-10`, `AMB-P508-01..07`) en `src/modules/organizer-ops/**` (archivos aditivos + wiring en `index.ts` y `organizer-events-rate-limiter.ts`), `src/app/api/v1/pro/events/[eventId]/participants/export.csv/route.ts`, tests unitarios e integración PGlite (`FORCE RLS`), paquete `P5-008.md` y evidencia `W05/P5-008`. **Prohibida la autoaprobación.** |
| **Peer Reviewer independiente** | `arquitecto-seguridad` | `PENDIENTE` | Revisión independiente (`!= backend-datos`) de `NT-08` formula injection, RFC 4180 UTF-8 sin BOM, RBAC `org:participants:export_csv` (`ORG_VIEWER 403 D1-10`), aislamiento cross-tenant, ausencia de `admin-client`/`withSystemBypassTx`/`SELECT *`/`JOIN public.users`, `BR-01` defensivo, tope `10_000` (`422 CSV_EXPORT_LIMIT_EXCEEDED`), rate limit `pro-csv-export-10per5m`, auditoría atómica fail-closed (`PARTICIPANTS_EXPORTED_CSV`) sin PII y sanitización de `Content-Disposition`. |
| **Release Guardian** | `release-guardian` | `PENDIENTE` | Verificación independiente sobre PR y veredicto `ACEPTADA` previo a fusión. |

## 2. Verificación previa a transición `DESARROLLO -> PEER_REVIEW -> QA -> ACEPTADA`

- [x] Rama `feat/p5-008-participants-csv-export` creada desde `master @ 3f24e9d00f7e8b8cdd0651d06cb85cc6271db67a`.
- [x] Diff estrictamente acotado a `allowed_paths` (`0` archivos prohibidos).
- [x] Checks locales `format:check`, `lint`, `typecheck`, `test:contract`, `security:sca`, `security:sast`, `security:secrets`, `test:coverage` (`98.58% L / 95.31% B` global; `100.00% L / 93.98% B` diff `src/`; `100.00% L / 100.00% B` en `domain/participants-csv.ts`), integración PGlite (`19/20` + re-run aislado `db-seed.test.ts` `5/5` = `20/20`, `94/94`, `0` skips) y `build` en verde.
- [ ] Checks de CI en GitHub Actions sobre PR abierto hacia `master` (sin fusionar).
- [ ] Revisión independiente aprobada por `arquitecto-seguridad`.
- [ ] `Release Guardian` emite veredicto `ACEPTADA` para `P5-008`.
