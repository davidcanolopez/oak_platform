# Paquete de trabajo P3-MNT-02

## 1. Cabecera exacta

    packet_version: "1.0"
    task_id: "P3-MNT-02"
    title: "Hotfix de doble parseo en /explorar (DEF-P3-009-01) y semántica <dl> en RetoDetailHero (DEF-P3-009-02)"
    type: "bug"
    priority: "P0"
    status: "DESARROLLO"
    requested_by: "orquestador-oak"
    owner_agent: "frontend"
    reviewer_agent: "qa-e2e"
    guardian_agent: "release-guardian"
    created_at_utc: "2026-12-21T08:09:03Z"
    due_at_utc: "NO_APLICA"
    repository: "https://github.com/davidcanolopez/oak_platform"
    branch: "fix/p3-mnt-02-hotfix"
    base_branch: "master"
    base_sha: "3937e3af9d763f5b99a081b9a3e5c2cf4d476551"
    candidate_sha: "VER_GIT_REV_PARSE_HEAD (informado en handoff y PR; un commit no puede autoreferenciar su propio SHA)"

## 2. Objetivo y valor

    objective: |
      Corregir en un diff mínimo los dos defectos bloqueantes detectados por `qa-e2e` en `P3-009`: (1) `DEF-P3-009-01` (`P0`), eliminando el fallo de doble parseo con valores `null` en `/explorar` mediante `toRawCatalogSearchInput` antes de llamar a `searchPublishedEvents`, y (2) `DEF-P3-009-02` (`P1 / G5`), corrigiendo la estructura HTML inválida de `<dl>` en `src/components/catalog/RetoDetailHero.tsx` para eliminar las violaciones `axe-core` `serious` `definition-list` y `dlitem`.

    user_value: |
      Las personas deportistas pueden abrir y filtrar `/explorar` sin caer en el estado de error `"No hemos podido cargar el catálogo de retos"` cuando omiten filtros opcionales, y las usuarias de lectores de pantalla reciben pares término/definición semánticamente válidos en `/retos/[slug]`.

    user_story: |
      Como deportista en OAK, quiero que `/explorar` cargue correctamente con cualquier subconjunto de filtros (incluidos cero filtros) y que los metadatos de `/retos/[slug]` sean accesibles y válidos para tecnologías de asistencia.

    success_signal: |
      `loadExplorarCatalog(parseExplorarSearchParams({}).query)`, `disciplina=trail` y la combinación de los 9 filtros pasan por `searchPublishedEvents` real sin errores Zod; los 5 grupos `<dl> > <div>` de `RetoDetailHero` contienen únicamente hijos directos `<dt>` y `<dd>`; cobertura `>= 90 %` L/B por archivo tocado; y los 10 checks prescritos en `PASS`.

## 3. Contexto y fuentes de verdad

    context:
      product_reference:
        - "docs/product/FUNCTIONAL_ACCEPTANCE_CRITERIA.md (AC-J02-01..03)"
      architecture_reference:
        - "src/shared/contracts/catalog.ts (PublicCatalogSearchQuerySchema)"
        - "src/modules/catalog/application/search-published-events.ts (searchPublishedEvents)"
      brand_ux_reference:
        - "docs/brand/BRAND_UX_CONTRACT.md (§11–§13 accesibilidad WCAG 2.2 AA y semántica HTML)"
      api_data_reference:
        - "P3-006 (2056611)"
        - "P3-007 (cf3c491)"
        - "P3-008 (3937e3a)"
        - "Hallazgos QA P3-009: DEF-P3-009-01 (P0) y DEF-P3-009-02 (P1/G5)"
      related_decisions:
        - "D0 = APPROVED (trail/running Madrid)"
        - "D1 = APPROVED (WCAG 2.2 AA, targets >= 48x48px, reflow 320px..1440px y zoom 200%)"

## 4. Alcance

    scope:
      in:
        - "Añadir interfaz `RawCatalogSearchInput` y helper puro `toRawCatalogSearchInput(query)` en `src/components/catalog/catalog-format.ts` (re-exportado automáticamente por `export * from \"./catalog-format\"` en `src/components/catalog/index.ts`)."
        - "Invocar `searchPublishedEvents(toRawCatalogSearchInput(query), ...)` en `loadExplorarCatalog` dentro de `src/app/explorar/page.tsx`."
        - "Corregir los 5 bloques `<dl>` de `src/components/catalog/RetoDetailHero.tsx` colocando `<OakIcon size={16} className=\"shrink-0 text-[var(--oak-text-brand)]\" />` dentro de `<dt>` y dejando `<dd>` como hermanos directos del `<div>` de grupo (sin `<div>` anidado ni `<svg>` directo)."
        - "Añadir tests anti-regresión en `tests/unit/explorar-catalog.test.tsx` (ejecutando `searchPublishedEvents` real vía `vi.importActual` y validando `PublicCatalogSearchQuerySchema.safeParse`) y en `tests/unit/reto-detail.test.tsx` (estructura estricta `<dl> > div > (dt | dd)`)."
        - "Registrar `docs/agentic/packets/P3-MNT-02.md` y `docs/evidence/W04/P3-MNT-02/{summary.md,approvals.md,commands.txt}`."
      out:
        - "Cualquier cambio en `src/app/globals.css`, `src/components/catalog/HomeSearchForm.tsx`, `src/components/ui/**`, `tests/e2e/**`, `scripts/**`, `src/modules/**`, `src/shared/**`, `CONTRACT_FREEZE_V1` o `sites/**`."
      allowed_paths:
        - "src/app/explorar/page.tsx"
        - "src/components/catalog/catalog-format.ts"
        - "src/components/catalog/index.ts"
        - "src/components/catalog/RetoDetailHero.tsx"
        - "tests/unit/explorar-catalog.test.tsx"
        - "tests/unit/reto-detail.test.tsx"
        - "docs/agentic/packets/P3-MNT-02.md"
        - "docs/evidence/W04/P3-MNT-02/{summary.md,approvals.md,commands.txt}"
      forbidden_paths:
        - "src/app/globals.css"
        - "src/components/catalog/HomeSearchForm.tsx"
        - "src/components/ui/**"
        - "tests/e2e/**"
        - "scripts/**"
        - "src/modules/**"
        - "src/shared/**"
        - "docs/agentic/CONTRACT_FREEZE_V1.md"
        - "sites/**"

## 5. Criterios de aceptación

| ID | Criterio | Estado |
| --- | --- | --- |
| AC-01 | `toRawCatalogSearchInput(query)` omite las claves opcionales con valor `null` y emite únicamente `string \| number` válidos (`orden`, `pagina`, `pageSize` y filtros activos), logrando `PublicCatalogSearchQuerySchema.safeParse(rawInput).success === true` | Verificado (`tests/unit/explorar-catalog.test.tsx`) |
| AC-02 | `loadExplorarCatalog(parseExplorarSearchParams({}).query)`, `loadExplorarCatalog(parseExplorarSearchParams({ disciplina: "trail" }).query)` y el caso con los 9 filtros activos ejecutan el `searchPublishedEvents` real sin errores de validación y devuelven `status: "ready"` | Verificado (`tests/unit/explorar-catalog.test.tsx`) |
| AC-03 | En `RetoDetailHero`, cada hijo directo del `<dl>` es un `<div>` cuyos únicos hijos directos son `<dt>` (con `<OakIcon>` y etiqueta `<span>`) y `<dd>` (`0` `<svg>` ni `<div>` directos dentro de `<dl>` o del grupo `<div>`) en los 5 bloques (`Inicio del reto`, `Cierre de inscripciones`, `Ubicación`, `Organización`, `Correo de contacto público`) | Verificado (`tests/unit/reto-detail.test.tsx`) |
| AC-04 | `format:check`, `lint`, `typecheck`, `test:unit`, `test:coverage` (`>= 90 %` L/B por archivo tocado), `build`, `test:a11y`, `test:e2e:critical`, `security:sast` y `security:secrets` en `PASS` | Verificado (`99.63 %` L / `97.63 %` B diff, `BELOW_90_COUNT=0`) |
| AC-05 | Diff acotado a `allowed_paths`, PR abierto hacia `master` sin merge y sin autoaprobación | Verificado (PR pendiente de `qa-e2e` y `release-guardian`) |

## 6. Riesgo y rollback

- **Nivel de riesgo:** `MEDIUM` (corrección de ruta pública crítica `/explorar` y semántica WCAG en `/retos/[slug]`).
- **Migraciones SQL / cambios de contrato / PII:** `NINGUNA`.
- **Rollback:** Cerrar la PR sin fusionar o revertir el commit con `git revert`; `0` impacto en BD, contratos API ni módulos backend.

## 7. Informe de entrega

- **Estado:** `DESARROLLO` (`reviewer_agent: qa-e2e`, `Release Guardian: PENDIENTE`). Prohibida la autoaprobación y sin merge.