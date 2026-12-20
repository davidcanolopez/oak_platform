import { emitStructuredLog } from "@/modules/audit-observability";
import {
  hashRateLimitIdentifier,
  type ActorContext,
  type AuthRateLimiter,
} from "@/modules/identity";
import {
  PublicCatalogPaginationQuerySchema,
  PublicCatalogSearchResponseSchema,
  type PublicCatalogSearchResponse,
} from "@/shared/contracts/catalog";
import {
  buildDefaultAppliedFilters,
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

function mapPaginationFieldError(field: string): CatalogFieldError {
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

export async function searchPublishedEvents(
  rawQuery: unknown,
  deps: SearchPublishedEventsDependencies,
): Promise<PublicCatalogSearchResponse> {
  if (deps.enforceRateLimit !== false) {
    const hashedIpKey = hashRateLimitIdentifier(`catalog:${deps.clientIp}`);
    assertPublicCatalogSearchRateLimit(deps.rateLimiter, hashedIpKey);
  }

  const parsedQuery = PublicCatalogPaginationQuerySchema.safeParse(rawQuery);
  if (!parsedQuery.success) {
    const seen = new Set<string>();
    const fieldErrors: CatalogFieldError[] = [];
    for (const issue of parsedQuery.error.issues) {
      const field = (issue.path.length > 0 ? issue.path.join(".") : "query").slice(0, 80);
      if (seen.has(field)) {
        continue;
      }
      seen.add(field);
      fieldErrors.push(mapPaginationFieldError(field));
    }
    throw catalogValidationError(fieldErrors);
  }

  const { pagina, pageSize } = parsedQuery.data;
  const offset = computePaginationOffset(pagina, pageSize);
  const repositoryActor = toRepositoryActor(deps.actor);

  const page = await deps.catalogRepository.listPublishedEvents({
    actor: repositoryActor,
    referenceNowUtc: deps.nowUtc,
    limit: pageSize,
    offset,
  });

  const responsePayload = PublicCatalogSearchResponseSchema.parse({
    items: page.items,
    pagina,
    pageSize,
    totalItems: page.totalItems,
    totalPages: computeTotalPages(page.totalItems, pageSize),
    appliedFilters: buildDefaultAppliedFilters(),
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
    },
  });

  return responsePayload;
}
