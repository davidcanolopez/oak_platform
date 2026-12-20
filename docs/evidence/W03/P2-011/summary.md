# Evidencia P2-011 — Revisión interna de acceso y base visual

- **Task ID:** `P2-011`
- **Owner funcional:** `analista-funcional` (`825ab284`)
- **Materialización documental:** `documentacion-handoff`
- **Peer Reviewer asignado:** `ux-brand` (`!=` `analista-funcional`, `!=` `documentacion-handoff`; **conflicto registrado frente a `TASK_BOARD.md#L121`**, que lista `orquestador-oak`)
- **Release Guardian:** `Release Guardian` (`PENDIENTE`)
- **Rama y base:** `docs/p2-011-internal-access-visual-review` sobre `origin/master @ 5012f637dacd93f348c17dd502487d0edc98d2cb`
- **Candidate SHA:** `PENDIENTE_COMMIT` (el SHA exacto se reporta en el PR y handoff sin autorreferencia)
- **Pull Request:** `PR contra master abierto tras push (sin fusionar)`

## 1. Resumen ejecutivo

Revisión interna funcional y de marca `D1` completada por `analista-funcional` (`825ab284`) y materializada fielmente por `documentacion-handoff` sobre `master @ 5012f637dacd93f348c17dd502487d0edc98d2cb` (`P2-008` PR `#28` + `P2-007` PR `#23`), **sin cambios en código productivo ni tests**:

- **Funcional `P2-008` (`AC-J03-01..03`, `P2-004`):** `verificado estáticamente` sin hallazgos `P0`/`P1` — `/entrar`, `/registro` y `/recuperar-acceso` (`force-dynamic`, títulos y `<h1>` únicos, enlaces cruzados), `resolveSafeInternalReturnTo`, `credentials: "same-origin"`, `0` usos de `localStorage`/`sessionStorage`, banner contextual de favorito en `/explorar?intent=fav&eventId=<uuid>`, antirebote `submittingRef` + `aria-busy` + `min-h-[48px]`, manejo `401`/`429` (`Retry-After`)/`422`/`403`/`5xx` (`correlationId`), respuestas `202` neutras y alineamiento estricto con `RegisterAthleteRequestSchema` (`NFR-03` / `blocked_by_D1_09`).
- **Visual/marca `D1` (`P2-007` + `P2-008`, `SPEC-05`):** `verificado estáticamente` sin hallazgos `P0`/`P1` — `<html lang="es">`, `<SkipLink />`, fuentes locales `Sora`/`Inter` `.woff2` (`0` CDN externo), `10` primitivos sin `#FFFFFF`/`#000000`, `type.label = 12px`, foco `3px`/`2px`, `scroll-padding-top/bottom: 84px`, `prefers-reduced-motion: reduce`, `32` iconos SVG sin glifos Unicode, `OakLink` `rel="noopener noreferrer"`, `0` usos de `--oak-text-secondary` en auth (y sobre `surface.raised` en las `8` primitivas principales), targets `>= 48 px`, `StateShell` `<h1>`/`<h2>` (`SPEC-05`), `FormErrorSummary` + `aria-describedby` + `InlineAlert` sin robo automático de foco.
- **Detalle línea a línea:** ver [`walkthrough.md`](./walkthrough.md).

## 2. Separación estricta: verificado estáticamente vs pendiente en navegador real

| Dimensión                                                                                                                                            | Estado                                | Evidencia / Destino                   |
| ---------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------- | ------------------------------------- |
| Rutas `/entrar`, `/registro`, `/recuperar-acceso`, `returnTo`, `credentials`, errores, `202` neutro, `RegisterAthleteRequestSchema`                  | Verificado estáticamente (`0` P0/P1)  | `walkthrough.md` §1                   |
| Tokens, fuentes locales `.woff2`, iconos SVG, `SPEC-05`, `muted.700` en auth y `8` primitivas, `rel="noopener noreferrer"`, `prefers-reduced-motion` | Verificado estáticamente (`0` P0/P1)  | `walkthrough.md` §2                   |
| `Playwright` + `axe-core` en `320x568`, `390x844`, `768x1024`, `1200x800`, `1440x900`, zoom `200 %`, contraste efectivo de foco y NVDA/TalkBack      | **`PENDIENTE` (navegador real)**      | `P2-010`                              |
| `AC-J03-02` (`/perfil`) y `AC-J03-03` (reutilización en inscripción)                                                                                 | Fuera de alcance de `P2-007`/`P2-008` | Fase 4 (`P4-001`, `P4-007`, `P4-008`) |

## 3. Seguimientos y conflictos escalados al Release Guardian

1. **`P2-010`:** ejecución real `Playwright`/`axe-core` + lector de pantalla, resolución de `CONFLICTO-2` sobre foco tras submit fallido (`BRAND_UX_CONTRACT.md#L595` vs `AC-J03-01#L268`), y cierre de `P2-007 P3-1/P3-2` (`Button.tsx#L251` y `AppNavigation.tsx#L321`).
2. **`P3-008` / `AC-J02-04`:** extender `extractPendingFavouriteIntent` (`auth-client.ts#L66-L87`) a `/retos/<slug>?intent=fav` cuando exista ficha pública.
3. **`P2-008 P3-1` / `P3-3` (Fases 4/7):** enlace previo a política (`CompliancePanel.tsx#L132-L187`) + sustitución de literal `"v1.0-synthetic"` (`RegisterForm.tsx#L259`), y toggle `"Mostrar contraseña"` (`aria-pressed`).
4. **Limpieza `P3` menor:** `DialogSheet.tsx#L48` (`aria-describedby` redundante), `StatusBadge.tsx#L150` (`"Evento cancelado"` vs `"Prueba cancelada"` en `AC-J02-03#L208`) y bootstrap temporal en `src/app/page.tsx#L14` hasta `P3-005`.
5. **Discrepancias de gobierno (no editadas por estar fuera de `allowed_paths`):**
   - `CONFLICTO-1`: `TASK_BOARD.md#L121` indica `orquestador-oak` como reviewer de `P2-011`, mientras la asignación activa designa a `ux-brand`.
   - Material desactualizado: `TASK_BOARD.md` y `GATE_STATUS.md` permanecen en `8793e30` (`P1-013` en `PEER_REVIEW`, `P2-001..P2-012` en `PROPUESTA`), y `docs/evidence/W03/{P2-007,P2-008}/approvals.md` conservan marcas pre-commit `PENDIENTE` tras los merges de PR `#23` (`30b59f3`) y PR `#28` (`5012f63`).

## 4. Comprobaciones locales ejecutadas

Salida completa en [`commands.txt`](./commands.txt):

- `corepack pnpm exec prettier --check` sobre los `5` ficheros nuevos (nota: `.prettierignore` excluye `docs/agentic/**` y `docs/evidence/**`; validado también explícitamente con `--ignore-path .gitignore`).
- `corepack pnpm run format:check` (`exit 0`).
- Verificación `SHA-256` de `sites/**` (`19/19` coincidencias contra `docs/evidence/W01/P0-001/sha256-sites.txt`).
- Higiene UTF-8 sin BOM, finales `LF`, sufijos sintéticos `.invalid` y `0` ocurrencias de `BANNED_DECK_TERMS` (`data/fixtures/schema.ts#L39-L48`).
- Checks completos de CI (`Static Quality & Unit Tests`, `Production Build`, `SCA & Secret Scan (Gitleaks)`) se ejecutan en el PR contra `master`.

## 5. Rollback y limitaciones

- **Rollback:** cerrar el PR sin fusionar y eliminar la rama `docs/p2-011-internal-access-visual-review`.
- **Limitaciones:** esta entrega es exclusivamente documental; no ejecuta pruebas E2E en navegador real ni sustituye la revisión independiente de `ux-brand` ni la auditoría del `Release Guardian`.
