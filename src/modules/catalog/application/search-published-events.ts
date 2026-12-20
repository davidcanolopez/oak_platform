import { emitStructuredLog } from "@/modules/audit-observability";
import {
  hashRateLimitIdentifier,
  type ActorContext,
  type AuthRateLimiter,
} from "@/modules/identity";
import {
  PublicCatalogSearchQuerySchema,
  PublicCatalogSearchResponseSchema,
  type PublicCatalogSearchResponse,
} from "@/shared/contracts/catalog";
import {
  CATALOG_DATE_RANGE_INVERTED_ISSUE,
  CATALOG_DISTANCE_RANGE_INVERTED_ISSUE,
  CATALOG_MAX_DISTANCE_KM,
  CATALOG_MIN_DISTANCE_KM,
  CATALOG_QUERY_MAX_LENGTH,
  computePaginationOffset,
  computeTotalPages,
  MAX_CATALOG_PAGE,
  MAX_CATALOG_PAGE_SIZE,
} from "../domain/catalog";
import { catalogValidationError, type CatalogFieldError } from "../domain/catalog-errors";
import { assertPublicCatalogSearchRateLimit } from "../infrastructure/catalog-rate-limiter";
import type {
  CatalogRepository,
  CatalogRepositoryActor,
} from "../infrastructure/catalog-repository";

export interface SearchPublishedEventsDependencies {
  readonly actor: ActorContext;
  readonly catalogRepository: CatalogRepository;
  readonly rateLimiter: AuthRateLimiter;
  readonly clientIp: string;
  readonly correlationId: string;
  readonly nowUtc: Date;
  readonly enforceRateLimit?: boolean;
}

function mapCatalogQueryFieldError(field: string, issueMessage: string): CatalogFieldError {
  if (field === "q") {
    return {
      field: "q",
      code: "INVALID_SEARCH_QUERY",
      messageKey: "oak.errors.fields.invalidSearchQuery",
      userMessageEs: `El texto de búsqueda debe tener como máximo ${CATALOG_QUERY_MAX_LENGTH} caracteres y no contener caracteres de control ni HTML.`,
    };
  }
  if (field === "disciplina") {
    return {
      field: "disciplina",
      code: "DOMAIN_SCOPE_VIOLATION_D0",
      messageKey: "oak.errors.fields.domainScopeD0",
      userMessageEs: "La disciplina indicada está fuera del alcance permitido (trail o running).",
    };
  }
  if (field === "municipio") {
    return {
      field: "municipio",
      code: "DOMAIN_SCOPE_VIOLATION_D0",
      messageKey: "oak.errors.fields.domainScopeD0",
      userMessageEs:
        "El municipio indicado no pertenece a la lista permitida de la Comunidad de Madrid.",
    };
  }
  if (field === "fechaHasta" && issueMessage === CATALOG_DATE_RANGE_INVERTED_ISSUE) {
    return {
      field: "fechaHasta",
      code: "DATE_RANGE_INVERTED",
      messageKey: "oak.errors.fields.dateRangeInverted",
      userMessageEs: "La fecha de inicio no puede ser posterior a la fecha de fin.",
    };
  }
  if (field === "fechaDesde" || field === "fechaHasta") {
    return {
      field,
      code: "INVALID_DATE",
      messageKey: "oak.errors.fields.invalidDate",
      userMessageEs: "Introduce una fecha de calendario válida en formato AAAA-MM-DD.",
    };
  }
  if (field === "distancia") {
    return {
      field: "distancia",
      code: "INVALID_DISTANCE_BUCKET",
      messageKey: "oak.errors.fields.invalidDistanceBucket",
      userMessageEs: "El rango de distancia debe ser hasta-10k, 10k-25k o mas-25k.",
    };
  }
  if (field === "distMaxKm" && issueMessage === CATALOG_DISTANCE_RANGE_INVERTED_ISSUE) {
    return {
      field: "distMaxKm",
      code: "DISTANCE_RANGE_INVERTED",
      messageKey: "oak.errors.fields.distanceRangeInverted",
      userMessageEs: "La distancia mínima no puede ser mayor que la distancia máxima.",
    };
  }
  if (field === "distMinKm" || field === "distMaxKm") {
    return {
      field,
      code: "INVALID_DISTANCE_KM",
      messageKey: "oak.errors.fields.invalidDistanceKm",
      userMessageEs: `La distancia en kilómetros debe ser un entero entre ${CATALOG_MIN_DISTANCE_KM} y ${CATALOG_MAX_DISTANCE_KM}.`,
    };
  }
  if (field === "nivel") {
    return {
      field: "nivel",
      code: "INVALID_LEVEL",
      messageKey: "oak.errors.fields.invalidLevel",
      userMessageEs: "El nivel indicado debe ser INICIACION, MEDIO o AVANZADO.",
    };
  }
  if (field === "orden") {
    return {
      field: "orden",
      code: "INVALID_SORT_ORDER",
      messageKey: "oak.errors.fields.invalidSortOrder",
      userMessageEs: "El criterio de ordenación debe ser fecha_asc, precio_asc o distancia_asc.",
    };
  }
  if (field === "pageSize") {
    return {
      field: "pageSize",
      code: "INVALID_PAGE_SIZE",
      messageKey: "oak.errors.fields.invalidPageSize",
      userMessageEs: `El tamaño de página debe ser un entero entre 1 y ${MAX_CATALOG_PAGE_SIZE}.`,
    };
  }
  if (field === "pagina") {
    return {
      field: "pagina",
      code: "INVALID_PAGE",
      messageKey: "oak.errors.fields.invalidPage",
      userMessageEs: `La página indicada debe ser un entero entre 1 y ${MAX_CATALOG_PAGE}.`,
    };
  }
  return {
    field,
    code: "INVALID_FIELD",
    messageKey: "oak.errors.fields.invalid",
    userMessageEs: "El parámetro de consulta indicado no es válido.",
  };
}

function toRepositoryActor(actor: ActorContext): CatalogRepositoryActor {
  if (actor.authenticated && actor.userId) {
    return { role: "AUTHENTICATED", userId: actor.userId };
  }
  return { role: "ANONYMOUS", userId: null };
}

function countActiveFilters(filters: {
  readonly q: string | null;
  readonly disciplina: string | null;
  readonly municipio: string | null;
  readonly fechaDesde: string | null;
  readonly fechaHasta: string | null;
  readonly distancia: string | null;
  readonly distMinKm: number | null;
  readonly distMaxKm: number | null;
  readonly nivel: string | null;
}): number {
  let count = 0;
  if (filters.q !== null) count += 1;
  if (filters.disciplina !== null) count += 1;
  if (filters.municipio !== null) count += 1;
  if (filters.fechaDesde !== null) count += 1;
  if (filters.fechaHasta !== null) count += 1;
  if (filters.distancia !== null) count += 1;
  if (filters.distMinKm !== null) count += 1;
  if (filters.distMaxKm !== null) count += 1;
  if (filters.nivel !== null) count += 1;
  return count;
}

export async function searchPublishedEvents(
  rawQuery: unknown,
  deps: SearchPublishedEventsDependencies,
): Promise<PublicCatalogSearchResponse> {
  if (deps.enforceRateLimit !== false) {
    const hashedIpKey = hashRateLimitIdentifier(`catalog:${deps.clientIp}`);
    assertPublicCatalogSearchRateLimit(deps.rateLimiter, hashedIpKey);
  }

  const parsedQuery = PublicCatalogSearchQuerySchema.safeParse(rawQuery);
  if (!parsedQuery.success) {
    const seen = new Set<string>();
    const fieldErrors: CatalogFieldError[] = [];
    for (const issue of parsedQuery.error.issues) {
      const field = (issue.path.length > 0 ? issue.path.join(".") : "query").slice(0, 80);
      if (seen.has(field)) {
        continue;
      }
      seen.add(field);
      fieldErrors.push(mapCatalogQueryFieldError(field, issue.message));
    }
    throw catalogValidationError(fieldErrors);
  }

  const {
    q,
    disciplina,
    municipio,
    fechaDesde,
    fechaHasta,
    distancia,
    distMinKm,
    distMaxKm,
    nivel,
    orden,
    pagina,
    pageSize,
  } = parsedQuery.data;

  const filters = {
    q,
    disciplina,
    municipio,
    fechaDesde,
    fechaHasta,
    distancia,
    distMinKm,
    distMaxKm,
    nivel,
  };

  const offset = computePaginationOffset(pagina, pageSize);
  const repositoryActor = toRepositoryActor(deps.actor);

  const page = await deps.catalogRepository.listPublishedEvents({
    actor: repositoryActor,
    referenceNowUtc: deps.nowUtc,
    filters,
    sort: orden,
    limit: pageSize,
    offset,
  });

  const responsePayload = PublicCatalogSearchResponseSchema.parse({
    items: page.items,
    pagina,
    pageSize,
    totalItems: page.totalItems,
    totalPages: computeTotalPages(page.totalItems, pageSize),
    appliedFilters: {
      ...filters,
      orden,
    },
  });

  emitStructuredLog({
    level: "info",
    event: "catalog.events.listed",
    correlationId: deps.correlationId,
    metadataSafe: {
      actorScope: repositoryActor.role,
      pagina: responsePayload.pagina,
      pageSize: responsePayload.pageSize,
      totalItems: responsePayload.totalItems,
      itemCount: responsePayload.items.length,
      sort: orden,
      activeFilterCount: countActiveFilters(filters),
      hasSearchQuery: filters.q !== null,
    },
  });

  return responsePayload;
}
