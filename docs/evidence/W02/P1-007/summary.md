# Resumen de evidencia — P1-007

- **Tarea:** `P1-007` — Crear prototipo navegable responsive de los journeys P0 y estados clave pre-D1
- **Rama:** `feat/p1-007-responsive-prototype`
- **Base SHA:** `b94307ea0f251fd8696f66941dd87aa16272dd7a`
- **Candidate SHA:** `PENDIENTE_COMMIT` (se registra tras commit y push de PR; CI en PR: `PENDIENTE DE EJECUCIÓN EN PR`)
- **Estado objetivo tras entrega:** `PEER_REVIEW`

## 1. Entregables dentro de `allowed_paths` (9 archivos)

1. `docs/brand/prototype/index.html` — Contenedor SPA accesible (`lang="es"`, CSP estricta `default-src 'self'`, enlace de salto, regiones vivas `polite` y `assertive`).
2. `docs/brand/prototype/styles.css` — Hoja de estilos responsive basada al 100 % en `docs/brand/tokens.oak.v1.json` (`320–767 px`, `768–1199 px`, `>= 1200 px`, `zoom 200 %`, `prefers-reduced-motion: reduce`, foco `>= 3 px`, objetivos interactivos `>= 48x48 px`).
3. `docs/brand/prototype/prototype.js` — Lógica interactiva SPA por rutas hash, construcción DOM segura sin `innerHTML`/`eval` ni `security/detect-object-injection`, `Simulador D1`, datos de `data/fixtures/oak-seed.v1.json`, `EUR` en formato español y fechas UTC convertidas a `Europe/Madrid`.
4. `docs/brand/PROTOTYPE_WALKTHROUGH.md` — Guía de validación `D1` paso a paso para `P1-012`, matriz `F1..F7` × viewports, lista `D1-01..D1-14` (`PENDING_D1_APPROVAL`) y exclusiones `D0` / `D1-09` verificadas.
5. `docs/agentic/packets/P1-007.md` — Paquete actualizado a `status: "PEER_REVIEW"` con `delivery_report` y checklist completados sin afirmaciones adelantadas de CI.
6. `docs/evidence/W02/P1-007/summary.md` — Este resumen de evidencia.
7. `docs/evidence/W02/P1-007/commands.txt` — Comandos exactos ejecutados, incluyendo literalmente el script reproducible Playwright + `@axe-core/playwright` y el auditor estático Node/TSX.
8. `docs/evidence/W02/P1-007/approvals.md` — Registro de gobernanza y separaciones de aprobación pendientes.
9. `docs/evidence/W02/P1-007/playwright-a11y-report.json` — Evidencia estructurada de render real en Chrome headless (`@playwright/test` + `@axe-core/playwright`).

## 2. Cobertura funcional, marca y accesibilidad

- **Rutas y flujos `F1..F7` + `AC-J02-04` Favoritos:** cubiertos al 100 % desde `#/` y `#/explorar` hasta `#/soporte` (oculto en navegación pública), incluyendo preservación de `returnTo` seguro en `#/entrar`, anti-enumeración `404` de borradores, guardia secuencial del asistente de inscripción (`modalidad -> datos -> revision -> pago -> resultado`), flujo gratuito `0,00 EUR` sin pasarela externa, simulación `409` última plaza, fallo `FAILED` con ignorado de query manipulada y reintento exitoso, trayectoria con `2` retos completados (`29 km`), aislamiento multitenant entre organizaciones, neutralización CSV contra inyección de fórmulas (`'=CMD(demo)`) y restricción `403` para `ORG_VIEWER`.
- **`Simulador D1`:** permite conmutar roles (`ANONYMOUS`, `ATHLETE_NEW`, `ATHLETE_HISTORY`, `ORG_OWNER`, `ORG_OWNER_ORG2`, `ORG_VIEWER`, `ADMIN_MFA`), estados (`normal`, `loading`, `delayed_loading`, `empty`, `stale`, `error`, `403`, `404`, `offline`), cupo (`OPEN`, `FEW_LEFT`, `SOLD_OUT`, `CLOSED`) y resultado de pago test (`CONFIRMED`, `PENDING_PAYMENT`, `FAILED`, `409_LAST_SLOT`).
- **Conformidad `P1-005` / `P1-006` / `D1`:**
  - `0` peticiones de red externas y `0` Google Fonts CDN; respaldo topográfico SVG local (`D1-12`).
  - Únicamente colores de `docs/brand/tokens.oak.v1.json`; `0` de los `7` pares prohibidos; `border.control.* >= 3:1` en bordes funcionales y `oak.color.line` solo como separador decorativo; `muted.700` sobre `sand.300` evitado en texto denso.
  - `0` glifos Unicode empleados como iconos; todos los iconos utilizan `<svg viewBox="0 0 24 24" aria-hidden="true">` y `aria-label` en botones solo-icono.
  - Etiquetado explícito `PENDING_D1_APPROVAL` para `D1-01..D1-14`; `0` funcionalidades fuera de alcance `D0` y `0` campos de entrada `blocked_by_D1_09` (`DNI`/`NIE`/pasaporte/salud).

## 3. Resultados observados de verificación

- **Chrome headless (`@playwright/test` + `@axe-core/playwright` -> `playwright-a11y-report.json`):**
  - Viewports (`320x568`, `390x844`, `768x1024`, `1200x800`, `1440x900`): `40` comprobaciones, `maxOverflowPx = 0`, `touchTargetFailuresCount = 0`.
  - Zoom `200 %` (`600x400`, `720x450`): `3` comprobaciones, `maxOverflowPx = 0`.
  - `axe-core` (`wcag2a`, `wcag2aa`, `wcag21aa`, `wcag22aa`): `28` auditorías en `14` vistas (`320x568` y `1440x900`), `737` comprobaciones superadas, `0` violaciones totales (`0` `critical`/`serious`).
  - Red y consola: `externalRequestsCount = 0`, `consoleErrorsCount = 0`, `pageErrorsCount = 0`.
  - `prefers-reduced-motion: reduce`: `matchMediaMatches = true`, `skeletonAnimDuration = 0s`, `buttonTransitionDuration = 0s`.
  - Teclado y diálogo móvil (`*bottom sheet*`): foco atrapado con `Tab`, cierre con `Escape` y retorno de foco al disparador verificado (`true` en los `4` indicadores).
  - Interacciones `F1..F7`: `18/18` aserciones en verde.
- **Línea base e invariantes locales:** `prettier --check`, `format:check`, `lint` (`0` errores, `0` warnings incl. `prototype.js`), `typecheck`, `test:unit`, `test:coverage`, `build`, `security:sca`, `security:secrets`, `assertNoBannedMockData()`, verificación de tokens/Unicode/URLs/correos `.invalid`/controles `D0`-`D1-09`/LF sin BOM y `sites/**` (`19/19 MATCH` frente a `docs/evidence/W01/P0-001/sha256-sites.txt`).
- **PR / CI remoto:** `PENDIENTE DE EJECUCIÓN EN PR` (se ejecuta tras commit y push de `feat/p1-007-responsive-prototype` hacia `master`, sin fusionar).
