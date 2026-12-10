# Resumen de evidencia — P1-012 (Puerta D1)

- **Tarea:** `P1-012` (_Validar D0 y D1: alcance, navegación, prototipo y desviaciones de marca_)
- **Decisión registrada:** `D1 = APPROVED` (`User (David)`, `2026-12-04`, validación explícita en sesión `"ok a todo"` sobre `D1-01..D1-14`)
- **Owner / Materialización:** `usuario-validador (USR)` / `documentacion-handoff`
- **Reviewer / Guardian:** `release-guardian`
- **Rama aislada:** `feat/p1-012-d1-approval` (desde `master @ 81a0a6f9450224cfefce1af85656bab0ba04600f`)
- **Estado entregado:** `PEER_REVIEW` (pendiente de certificación final de `release-guardian` para pasar a `ACEPTADA`)
- **PR / CI:** `PENDIENTE DE EJECUCIÓN EN PR` (se abre PR hacia `master` tras commit y push, esperando `4/4` checks mediante `gh pr checks --watch` sin fusionar)

## 1. Archivos tocados (`6` `allowed_paths`)

1. `docs/agentic/DECISION_LOG.md` — Fila `D1` actualizada a `APPROVED` (`User (David)`, `2026-12-04`) con detalle exacto de `D1-01..D1-14`.
2. `docs/agentic/TASK_BOARD.md` — Cabecera (`D1 = APPROVED (2026-12-04)`), `Ola 11`/`Ola 12` y filas `P1-012 -> PEER_REVIEW` y `P1-013 -> PROPUESTA` (Fases `0` y `2..8` intactas).
3. `docs/agentic/packets/P1-012.md` — Paquete completo basado en `TASK_PACKET_TEMPLATE.md`.
4. `docs/evidence/W02/P1-012/summary.md` — Este resumen de evidencia.
5. `docs/evidence/W02/P1-012/commands.txt` — Comandos exactos y salidas reales observadas tras la última edición.
6. `docs/evidence/W02/P1-012/approvals.md` — Registro de gobernanza y separación de aprobaciones.

## 2. Resumen exacto validado en D1 (`D1-01..D1-14`, `"ok a todo"`)

| ID                        | Decisión validada                                                                                                                | Restricciones o entregables pendientes asociados                                                                                                                                               |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `D1-01`                   | Aprobados `BRAND_UX_CONTRACT.md` y responsables nombrados                                                                        | Revisión continua bajo `QUALITY_GATES.md`                                                                                                                                                      |
| `D1-02`, `D1-05`          | Tokens canónicos `docs/brand/tokens.oak.v1.json` y paleta semántica `status.*`/`viz.*`                                           | `oak.color.muted.700` (`#4D6258`) restringido a `surface.raised` (`cream.100`, `4.8515:1`) y texto no denso; prohibido texto denso/pequeño sobre `sand.300` (`4.4954:1`)                       |
| `D1-03`, `D1-04`, `D1-12` | Dirección SVG provisional, política `Sora`/`Inter` `local-woff2-subsetted` sin Google Fonts CDN y respaldo topográfico SVG local | **Pendientes antes de UI de producción `P2-007`:** masters SVG del logotipo (`D1-03`), binarios `.woff2` y registro de licencias (`D1-04`), y fotografía definitiva con _rights log_ (`D1-12`) |
| `D1-06`                   | Idioma UI `es-ES`                                                                                                                | Promesa maestra `"Your next challenge starts here."` y firma `"Overcome. Achieve. Keep going."` preservadas en inglés en `/`                                                                   |
| `D1-07`                   | IA y navegación unificadas                                                                                                       | Barra primaria `4` ítems + `/perfil` + `/pro` restringido a `ACTIVE` + `/pro/invitacion` + Favoritos en `/mis-retos/favoritos` + consola oculta `/soporte`                                     |
| `D1-08`                   | Inscripción recuperable                                                                                                          | `4` etapas + resultado durable con Stripe Hosted Checkout modo `test` y flujo gratuito `0 EUR`                                                                                                 |
| `D1-09`                   | Privacidad y documentos                                                                                                          | Bloqueo `blocked_by_D1_09` activo (`422 POLICY_LOCKED_BY_D1_09`, cero DNI/menores/salud)                                                                                                       |
| `D1-10`                   | Operativa `/retos` y `/pro`                                                                                                      | Campos operativos aprobados; `ORG_VIEWER` en solo lectura (`403` en CSV y briefing)                                                                                                            |
| `D1-11`                   | Sistema de componentes e iconos                                                                                                  | Inventario de `16` familias (`F-01..F-16`) e iconos SVG (`viewBox="0 0 24 24"`) sin glifos Unicode                                                                                             |
| `D1-13`, `D1-14`          | Plan WCAG 2.2 AA y regresión visual                                                                                              | `5` viewports (`320x568..1440x900`) + zoom `200 %`, respaldado por prototipo `P1-007` (`master @ 5beccb1` / `playwright-a11y-report.json`: `0` violaciones `axe-core`, `0` overflow)           |

## 3. Continuidad hacia `P1-013` y verificación de calidad

- `P1-013` permanece en estado `PROPUESTA` hasta que `release-guardian` certifique `P1-012 = ACEPTADA` y se completen las acciones contractuales `SEC-CTRL-01..03` y `SEC-CTRL-06..10` registradas en `THREAT_MODEL_V1_REVIEW.md`.
- `0` cambios realizados en `docs/architecture/contracts/**`, `src/**`, `tests/**`, `data/**`, `sites/**` ni Fases `0`, `2..8` de `TASK_BOARD.md`.
- Ver las salidas literales de todos los checks locales y de red en `docs/evidence/W02/P1-012/commands.txt`.
