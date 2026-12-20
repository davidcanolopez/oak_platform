# Resumen de evidencia — P3-002 (Filtros, ordenación y paridad contractual de catálogo)

## 1. Alcance implementado

- **Rama:** `feat/p3-002-catalog-filters` sobre `master @ 5b9c676232b850f8a5272dd80d720671c9f2786d`.
- **Owner:** `backend-datos` · **Reviewer independiente:** `arquitecto-seguridad` (`PENDIENTE`) · **Release Guardian:** `release-guardian` (`PENDIENTE`).
- **Archivos modificados (9):**
  - `src/shared/contracts/catalog.ts`
  - `src/modules/catalog/domain/catalog.ts`
  - `src/modules/catalog/domain/catalog-errors.ts`
  - `src/modules/catalog/application/search-published-events.ts`
  - `src/modules/catalog/infrastructure/catalog-repository.ts`
  - `src/modules/catalog/index.ts`
  - `scripts/ci/run-contract-checks.ts` (cierra `P3-001-P3-03`)
  - `tests/unit/catalog-discovery.test.ts`
  - `tests/integration/catalog-discovery.test.ts`
- **Archivos creados (4):**
  - `docs/agentic/packets/P3-002.md`
  - `docs/evidence/W04/P3-002/summary.md`
  - `docs/evidence/W04/P3-002/approvals.md`
  - `docs/evidence/W04/P3-002/commands.txt`
- **Prohibiciones respetadas:** `0` cambios en `src/app/page.tsx`, `src/components/**`, `CONTRACT_FREEZE_V1`, `supabase/migrations/**`, `sites/**`, `package.json`, `pnpm-lock.yaml`, `TASK_BOARD.md`, `GATE_STATUS.md`.

## 2. Garantías funcionales, contractuales y de seguridad

1. **Los 11 parámetros canónicos + `pageSize`:** `extractCatalogSearchQuery` y `PublicCatalogSearchQuerySchema` validan estrictamente `q`, `disciplina`, `municipio`, `fechaDesde`, `fechaHasta`, `distancia`, `distMinKm`, `distMaxKm`, `nivel`, `orden`, `pagina` y `pageSize`, rechazando duplicados y desconocidos con `422` sin reflejar valores PII.
2. **Búsqueda `q` segura y sin PII en logs:** Normaliza Unicode NFC, colapsa espacios y exige `<= 80` chars sin caracteres de control ni `<`/`>` (sin regex de riesgo ReDoS). Escapa `\`, `%` y `_` mediante `escapeSqlLikePattern` y consulta con `LIKE $n ESCAPE E'\\'` parametrizado sobre `oak_normalize_text` de `title`, `municipality`, `location_name` y `o.display_name` (nunca `event_private_ops` ni `public_contact_email`). Los logs registran únicamente `hasSearchQuery` y `activeFilterCount`, nunca el texto crudo de `q`.
3. **Alcance `D0` fail-closed:** `disciplina` fuera de `['trail', 'running']` o `municipio` fuera de la allowlist de 55 municipios de Madrid devuelven `422 DOMAIN_SCOPE_VIOLATION_D0`. Un municipio válido devuelve su forma canónica normalizada en `appliedFilters.municipio`.
4. **Fechas `Europe/Madrid` -> UTC (incl. DST):** `isValidIsoCalendarDate` rechaza fechas de calendario imposibles (`2026-02-29`, `2026-02-30`, `2027-04-31`) y admite bisiestos (`2028-02-29`). `fechaDesde > fechaHasta` devuelve `422 DATE_RANGE_INVERTED`. Los límites de día se calculan en `Europe/Madrid` con `Intl.DateTimeFormat` (probado en invierno CET, verano CEST, cambio de primavera/otoño y frontera `2027-04-17T23:00:00Z`).
5. **Distancia y nivel vía `EXISTS` unificado:** Partición disjunta de `distancia` (`hasta-10k`: `1..10000 m`, `10k-25k`: `10001..25000 m`, `mas-25k`: `>= 25001 m`), rango `distMinKm`/`distMaxKm` (`1..500`, `distMinKm <= distMaxKm`) y `nivel` evaluados sobre la misma modalidad dentro de un único `EXISTS`, evitando multiplicar filas de evento y falsos positivos entre modalidades.
6. **Ordenación determinista y paginación:** `fecha_asc`, `precio_asc` (tarifa mínima `EUR`, con `0` primero) y `distancia_asc` (menor `distance_meters`), todas con desempate determinista `e.id ASC`. `totalItems` y `totalPages` se calculan con la misma cláusula `WHERE` filtrada.
7. **Cierre `P3-001-P3-03`:** `scripts/ci/run-contract-checks.ts` añade `zod_catalog_openapi_parity`, verificando parámetros, enums, allowlist de 55 municipios, límites numéricos y el `example` congelado de `PublicCatalogSearchResponse` en `oak-api.v1.json`.

## 3. Verificación reproducible

- `format:check`: `PASS` (Prettier)
- `lint --max-warnings=0`: `PASS` (`0` errores, `0` warnings, `139` archivos)
- `typecheck`: `PASS` (`tsc --noEmit`)
- `test:unit`: `PASS` (`13/13` suites, `136/136` tests)
- `test:coverage`: `PASS` — Archivos `catalog` modificados (`6` archivos): **`99.76 %` líneas (`420/421`), `98.66 %` ramas (`295/299`), `100.00 %` funciones (`64/64`), `99.77 %` sentencias (`432/433`)**. Global: `98.36 %` líneas / `94.09 %` ramas.
- `test:contract`: `PASS (11/11)` (incluye `zod_catalog_openapi_parity`)
- `security:sast`: `PASS (6/6)`
- `test:integration`: `PASS` (`6/6` suites, `31/31` tests en PGlite real `FORCE RLS`; `8/8` en `catalog-discovery.test.ts`)
- `build`: `PASS` (Next.js 16.4.6 Turbopack; ruta dinámica `/api/v1/catalog/events`)
- `security:secrets`: `PASS` (`files=428, findings=0`; `gitleaks` se verifica en CI Linux)
- `sites/**` SHA-256: `19/19 MATCH`
- Higiene LF / sin BOM / `.invalid` / `assertNoBannedMockData()`: `9/9 PASS`

## 4. Rollback y limitaciones conocidas

- **Rollback:** Cerrar la PR sin fusionar o aplicar `git revert` sobre el commit de fusión en `master`; `0` cambios DDL ni de semillas.
- **Limitación conocida:** El rate limiter en memoria es por instancia (igual que en `P3-001`). La nota de `Zod v4` donde `.superRefine` solo corre cuando todos los campos individuales son válidos queda reflejada en los tests unitarios (`distMinKm > distMaxKm` y `fechaDesde > fechaHasta` verificados de forma dedicada).
- **Nota de gobernanza:** `PEER_REVIEW` — prohibida la autoaprobación; `arquitecto-seguridad` y `Release Guardian` pendientes.
