# Registro de aprobaciones y gobernanza — P3-MNT-01

## 1. Separación de responsabilidades

| Rol | Agente | Estado | Alcance y regla aplicada |
| --- | --- | --- | --- |
| **Execution Owner** | `frontend` | `DESARROLLO` (entrega lista para revisión) | Implementación de remediaciones `AUD-01`, `AUD-02` y `AUD-03` en `globals.css`, `HomeSearchForm.tsx`, `Button.tsx`, `FilterChip.tsx`, `ParticipantTable.tsx`, tests `tests/unit/ui-focus-contrast.test.tsx`, paquete `P3-MNT-01.md` y evidencia `W04/P3-MNT-01`. **Prohibida la autoaprobación**. |
| **Peer Reviewer / Auditor independiente** | `ux-brand` | `PENDIENTE` | Re-auditoría independiente (`!= frontend`) de los tres hallazgos P1 de `P3-010` (`AUD-01`, `AUD-02`, `AUD-03`), verificación de tokens `--oak-*` y contraste real `WCAG 2.2 AA SC 1.4.11`. |
| **Release Guardian** | `release-guardian` | `PENDIENTE` | Verificación independiente en checkout limpio y veredicto `ACEPTADA` previo a fusión del PR. |

## 2. Checklist de verificación previo a `ACEPTADA`

- [x] Rama `fix/p3-mnt-01-focus-contrast` creada exactamente desde `origin/master` (`3937e3af9d763f5b99a081b9a3e5c2cf4d476551`).
- [x] Diff acotado exclusivamente a `allowed_paths`.
- [x] Checks locales en verde (`format:check`, `lint`, `typecheck`, `test:unit`, `test:coverage`, `build`, `test:a11y`, `test:e2e:critical`, `security:sast`, `security:secrets`).
- [x] Verificación de estilos computados `:focus-visible` en Chromium (`system-chrome`) documentada en `summary.md`.
- [ ] Re-auditoría independiente aprobada por `ux-brand`.
- [ ] Checks de CI en GitHub Actions en verde sobre la PR hacia `master` (sin fusionar).
- [ ] `Release Guardian` emite veredicto `ACEPTADA` para `P3-MNT-01`.