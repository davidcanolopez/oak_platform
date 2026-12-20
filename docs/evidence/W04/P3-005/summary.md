# Resumen de evidencia — P3-005 (Home con búsqueda y selección editorial)

## 1. Alcance implementado

- **Rama:** `feat/p3-005-home-discovery` sobre `master @ 5b9c676`.
- **Owner:** `frontend` · **Reviewer independiente:** `qa-e2e` (`PENDIENTE`) · **Release Guardian:** `release-guardian` (`PENDIENTE`).
- **Archivos creados (11):**
  - `src/components/catalog/catalog-format.ts`
  - `src/components/catalog/HomeHeader.tsx`
  - `src/components/catalog/HomeSearchForm.tsx`
  - `src/components/catalog/HomeEditorialGrid.tsx`
  - `src/components/catalog/HomeFooter.tsx`
  - `src/components/catalog/index.ts`
  - `tests/unit/home-catalog.test.tsx`
  - `docs/agentic/packets/P3-005.md`
  - `docs/evidence/W04/P3-005/summary.md`
  - `docs/evidence/W04/P3-005/approvals.md`
  - `docs/evidence/W04/P3-005/commands.txt`
- **Archivos modificados (3):**
  - `src/app/page.tsx` (portada pública `force-dynamic` con hero `D1-06`, búsqueda `GET /explorar`, selección editorial determinista `searchPublishedEvents({ pagina: 1, pageSize: 6 })` y `StateShell asPageShell={false}`)
  - `tests/unit/page.test.tsx` (actualizado para cobertura de `ready`, `empty`, `error`, `metadata` y `RootLayout`)
  - `tests/e2e/foundation-auth.spec.ts` (exclusivamente línea 30, autorizado por el orquestador para alinear la aserción del `<h1>` con `"Your next challenge starts here."`)
- **Archivos prohibidos intactos:** `0` cambios en `src/modules/**`, `src/shared/**`, `src/app/api/**`, `src/components/ui/**`, `src/components/auth/**`, `scripts/**`, `package.json`, `sites/**`, `CONTRACT_FREEZE_V1`, `TASK_BOARD.md`, `GATE_STATUS.md`.

## 2. Decisiones técnicas y cumplimiento `D1` / `SEC-CTRL-12`

1. **Promesa `D1-06`, voz `es-ES` y jerarquía semántica:** `<title>` `"Inicio — Retos de trail y running en Madrid | OAK"`, `<html lang="es">` y `<SkipLink />` heredados de `RootLayout`, único `<h1>` `"Your next challenge starts here."`, firma `"Overcome. Achieve. Keep going."` y copy `es-ES` orientado a trail y running en la Comunidad de Madrid. `0` `BANNED_DECK_TERMS`, `0` `/soporte`, `0` etiquetas IA (`Para ti`) ni mapa.
2. **Búsqueda progresiva sin tocar `src/components/ui/**`:** `SearchInput` envuelve internamente `<form onSubmit={preventDefault}>` sin `action`, `method` ni `name="q"`; `HomeSearchForm.tsx` compone `OakIcon`, `SelectField`, `Button` y `OakLink` en `<form role="search" action="/explorar" method="get">` con label persistente (`name="q"`), `Disciplina` (`trail`/`running`) y accesos rápidos `>= 48x48 px`.
3. **Cabecera, pie y navegación móvil `D1-07`:** `HomeHeader.tsx` reutiliza `OakLogo` y `OakLink` con los 4 ítems canónicos (`Inicio`, `Explorar`, `Mis retos`, `Trayectoria`), `Entrar` -> `/entrar?returnTo=%2F` y `Crear cuenta` -> `/registro`, junto con `MobileBottomNav` (`< 768 px`) y despeje `pb-24 md:pb-0` en `HomeFooter.tsx`.
4. **Frontera `SEC-CTRL-12` y degradación segura:** `src/app/page.tsx` consume únicamente las fachadas `@/modules/catalog` y `@/modules/identity` (`0` imports directos de `pg`, `@supabase/*`, `admin-client` ni `infrastructure/*`), envolviendo `searchPublishedEvents` en `try/catch` para degradar con `StateShell` (`asPageShell={false}`, `h1Count === 1`) sin filtrar trazas internas ni errores de BD.
5. **Favoritos anónimos y media `D1-12`:** Antes de `P3-004`/`P3-008`, pulsar o activar con teclado el toggle de favoritos en `HomeEditorialGrid.tsx` redirige de forma segura a `/entrar?returnTo=%2Fexplorar%3Fintent%3Dfav%26eventId%3D<id>` (compatible con `P2-008`). `resolveSafeEventImageSrc` solo admite rutas relativas seguras del mismo origen (`/...` sin `//`, `..` ni `\`), usando el respaldo topográfico SVG de `EventCard` cuando falta fotografía local aprobada.
6. **Contraste y marca `D1`:** `0` `#FFFFFF`/`#000000`, `0` glifos Unicode UI (`OakIcons` SVG), `0` `fonts.googleapis`, `text-[var(--oak-text-secondary)]` (`muted.700`) restringido exclusivamente a `surface.raised` (`cream.100`). Sobre `sand.300` solo se usan `forest.700` y `ground.900`.

## 3. Verificación reproducible

- `format:check`: `PASS` (`0` problemas)
- `lint --max-warnings=0`: `PASS` (`0` errores, `0` warnings, `146` archivos)
- `typecheck`: `PASS` (`tsc --noEmit`)
- `test:unit`: `PASS` (`14/14` suites, `141/141` tests)
- `test:coverage`: `PASS` — Diff `P3-005` (`7` archivos `src/`): **`100.00 %` líneas (`71/71`), `100.00 %` ramas (`34/34`), `100.00 %` funciones (`19/19`), `100.00 %` sentencias (`71/71`)**. Global: `98.27 %` L / `94.22 %` B / `98.72 %` F / `98.15 %` S.
- `build`: `PASS` (`Next.js 16.4.6 Turbopack`, `ƒ /` dinámica)
- `test:e2e:critical`: `PASS` (`14/14`, `0` unexpected, `0` flaky, `0` skipped, `system-chrome`)
- `test:a11y`: `PASS` (`8/8`, matriz `20/20`, `blockingCriticalSerious=0`, zoom `200 %` y `prefers-reduced-motion`; ruta `/`: `0` violaciones totales `axe-core`, `h1=1`, `overflow=false` en los `5` viewports `320x568..1440x900`)
- `security:sast`: `PASS (6/6)` (`ESLint files=146 errors=0 warnings=0`, `0` bypass violations, `0` UI DB/storage leaks)
- `security:secrets`: `PASS` (`files=436, findings=0`; `gitleaks` no instalado en `PATH` local, obligatorio en CI Linux)
- `sites/**` SHA-256: `19/19 MATCH`
- Higiene LF / sin BOM / `.invalid` / D1 color-font-glyph / `BANNED_DECK_TERMS`: `11/11 PASS`

## 4. Rollback y limitaciones conocidas

- **Rollback:** Cerrar la PR sin fusionar o revertir el commit con `git revert`; `0` cambios DDL ni de semillas.
- **Limitaciones honestas:**
  - `local-stack.ts` ejecuta E2E/a11y con `0` eventos sembrados, por lo que en vivo `/` audita la rama `empty` (`StateShell`) — la rama `ready` con tarjetas `EventCard` queda cubierta con tests unitarios (`page.test.tsx`, `home-catalog.test.tsx`) y se integrará E2E con seed en `P3-009`.
  - Solo Chromium (`system-chrome`) está disponible en local Windows; `firefox`/`webkit` y `gitleaks` permanecen en CI / fases posteriores.
  - `D1-12` (fotografía definitiva y rights log) sigue pendiente; se emplea el respaldo topográfico SVG canónico.
  - La revisión de `qa-e2e` y el veredicto de `Release Guardian` quedan `PENDIENTE` (prohibida la autoaprobación).
