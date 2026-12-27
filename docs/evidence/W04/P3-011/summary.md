# Resumen de evidencia — P3-011 (Aceptación funcional interna de Fase 3 Discovery)

## 1. Identificación y alcance

- **Task ID:** `P3-011` (`G4` — aceptación funcional interna de Fase 3 Discovery)
- **Veredicto funcional interno:** **`ACEPTACION_FUNCIONAL_INTERNA: PASS`** (`18/18` PASS, `0` P0, `0` P1, `0` P2 abiertos)
- **Rama y base:** `docs/p3-011-uat-discovery` desde **`origin/master @ 769477bf3e6a46f26ae658bc4d91db6fe6778975`** (`P3-009`, PR `#48`)
- **Owner / Autor UAT:** `analista-funcional` (`7033caa1`) · **Materializador:** `documentacion-handoff` · **Reviewer:** `orquestador-oak / auditor-no-funcional` (`PENDIENTE`) · **Guardian:** `release-guardian` (`PENDIENTE`)
- **Estado del paquete:** **`DESARROLLO`** (listo para revisión independiente; **sin pre-claims `ACEPTADA`**)
- **Archivos creados (`5` exactos en `allowed_paths`):**
  - `docs/agentic/packets/P3-011.md`
  - `docs/evidence/W04/P3-011/uat-discovery.md`
  - `docs/evidence/W04/P3-011/summary.md`
  - `docs/evidence/W04/P3-011/approvals.md`
  - `docs/evidence/W04/P3-011/commands.txt`
- **Archivos prohibidos intactos (`0` cambios):** `src/**`, `tests/**`, `scripts/**`, `package.json`, `pnpm-lock.yaml`, `docs/agentic/TASK_BOARD.md`, `docs/agentic/GATE_STATUS.md` (se sincronizan en `P3-012`), `docs/agentic/CONTRACT_FREEZE_V1.md` y `sites/**`.

## 2. Síntesis de resultados (`UAT-P3-01..UAT-P3-18`)

Ver matriz completa en [uat-discovery.md](./uat-discovery.md):

- **`UC-CAT-01` (`UAT-P3-01..03`):** `PASS` — elegibilidad `PUBLISHED`, filtros combinados (`q`, D0, `55` municipios, `Europe/Madrid` DST, distancias, nivel), ordenación determinista, rate limits, `test:contract 11/11` y `test:integration`.
- **`UC-CAT-02` (`UAT-P3-04..05`):** `PASS` — `PUBLIC_NON_DRAFT` RLS (`20261220000001_catalog_non_draft_rls.sql`), anti-enumeración `404`, `5` `registrationBlockedReason` y céntimos enteros `EUR`.
- **`UC-CAT-03..05` (`UAT-P3-06..07`):** `PASS` — `401`, `ADMIN -> 403`, CSRF, idempotencia `Promise.all` y aislamiento A vs B.
- **Home `/`, `/explorar` y móvil (`UAT-P3-08..11`):** `PASS` — `toRawCatalogSearchInput` (`DEF-P3-009-01 CLOSED`), `11` params de URL, degradación `HTTP 200` y `DialogSheet` móvil (`320px`/`390px`).
- **`/retos/[slug]` y `not-found` (`UAT-P3-12..13`):** `PASS` — `<dl>` estricto (`DEF-P3-009-02 CLOSED`), `Europe/Madrid`, `5` bloqueos y `DRAFT -> 404`.
- **`intent=fav` y `/mis-retos/favoritos` (`UAT-P3-14..16`):** `PASS` — login atómico `pendingIntent`, `RetoDetailCtaPanel` `PUT` idempotente, `ADMIN -> StateShell kind="403"` y `DELETE -> empty`.
- **Calidad transversal y alcance `D0/D1` (`UAT-P3-17..18`):** `PASS` — `30/30` a11y, `24/24` E2E, `72/72` flake, foco WCAG `>= 8.9692:1` (`AUD-01..03 CLOSED` en `ea48e1e2`), `P3-MNT-03` (`0 high, 0 critical` en `69ac4ee0`) y cumplimiento `D0`/`D1`.

## 3. Observaciones `P3` no bloqueantes diferidas

- **`AUD-04..AUD-13`** ([P3-010/visual-copy-audit.md](../P3-010/visual-copy-audit.md) §3).
- **`OBS-P3-009-01` y `OBS-P3-009-02`** ([P3-009/summary.md](../P3-009/summary.md) §4).
- **`P3-011-OBS-01..08`** ([uat-discovery.md](./uat-discovery.md) §4.2): ausencia de `loading.tsx`/`error.tsx` de ruta, `JOIN organizations` defense-in-depth en `applyFavouriteSaveIntent`, aviso en login para `extractPendingFavouriteIntent` desde ficha, paridad de desnivel en tarjetas resumen, aserciones `goBack`/`goForward` en `P6-010`/`P8-001`, frescura `TASK_BOARD`/`GATE_STATUS` diferida a `P3-012`, CTAs por modalidad en Fase 4 y brechas de entorno local (`firefox`/`webkit`, `gitleaks`, PostgreSQL real y rate limiter en memoria).

## 4. Comprobaciones locales ejecutadas y siguiente paso

Ver detalle exacto y códigos de salida en [commands.txt](./commands.txt):

- Higiene **UTF-8 sin BOM / LF (`0` CRLF, `0` BOM)** sobre los 5 archivos creados.
- `corepack pnpm run format:check`: `PASS` (nota: `.prettierignore` excluye `docs/agentic/**` y `docs/evidence/**`).
- `corepack pnpm run lint`: `PASS` (`--max-warnings=0`).
- `corepack pnpm run security:secrets`: `PASS` (`0` hallazgos locales; `gitleaks` en CI Linux).
- Verificación automática de existencia de rutas/enlaces relativos citados en los documentos.
- **Limitaciones honestas:** lectura estática en `769477bf` + logs reproducidos en `ea48e1e2`/`69ac4ee0`; `firefox`/`webkit`, `gitleaks` y PostgreSQL real siguen siendo obligatorios en CI Linux / staging `G6`.
- **Siguiente paso:** revisión independiente de `orquestador-oak / auditor-no-funcional` y dictamen `ACEPTADA` de `release-guardian` previo a `P3-012`.
