import { emitStructuredLog } from "@/modules/audit-observability";
import {
  assertNonAdminActor,
  hashRateLimitIdentifier,
  type ActorContext,
  type AuthRateLimiter,
} from "@/modules/identity";
import {
  FavouriteListQuerySchema,
  FavouriteListResponseSchema,
  type FavouriteListResponse,
} from "@/shared/contracts/catalog";
import {
  computePaginationOffset,
  computeTotalPages,
  MAX_CATALOG_PAGE,
  MAX_CATALOG_PAGE_SIZE,
} from "../domain/catalog";
import { catalogValidationError, type CatalogFieldError } from "../domain/catalog-errors";
import { assertAthleteReadRateLimit } from "../infrastructure/catalog-rate-limiter";
import type { CatalogRepository } from "../infrastructure/catalog-repository";

export interface ListMyFavouritesDependencies {
  readonly actor: ActorContext;
  readonly catalogRepository: CatalogRepository;
  readonly rateLimiter: AuthRateLimiter;
  readonly correlationId: string;
  readonly nowUtc: Date;
  readonly enforceRateLimit?: boolean;
}

function mapFavouriteQueryFieldError(field: string): CatalogFieldError {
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

export async function listMyFavourites(
  rawQuery: unknown,
  deps: ListMyFavouritesDependencies,
): Promise<FavouriteListResponse> {
  const authenticated = assertNonAdminActor(deps.actor);

  if (deps.enforceRateLimit !== false) {
    assertAthleteReadRateLimit(
      deps.rateLimiter,
      hashRateLimitIdentifier(`fav-read:${authenticated.userId}`),
    );
  }

  const parsedQuery = FavouriteListQuerySchema.safeParse(rawQuery);
  if (!parsedQuery.success) {
    const seen = new Set<string>();
    const fieldErrors: CatalogFieldError[] = [];
    for (const issue of parsedQuery.error.issues) {
      const field = (issue.path.length > 0 ? issue.path.join(".") : "query").slice(0, 80);
      if (seen.has(field)) {
        continue;
      }
      seen.add(field);
      fieldErrors.push(mapFavouriteQueryFieldError(field));
    }
    throw catalogValidationError(fieldErrors);
  }

  const { pagina, pageSize } = parsedQuery.data;
  const offset = computePaginationOffset(pagina, pageSize);

  const page = await deps.catalogRepository.listMyFavourites({
    actor: { role: "AUTHENTICATED", userId: authenticated.userId },
    referenceNowUtc: deps.nowUtc,
    limit: pageSize,
    offset,
  });

  const responsePayload = FavouriteListResponseSchema.parse({
    items: page.items,
    pagina,
    pageSize,
    totalItems: page.totalItems,
    totalPages: computeTotalPages(page.totalItems, pageSize),
  });

  emitStructuredLog({
    level: "info",
    event: "catalog.favourites.listed",
    correlationId: deps.correlationId,
    metadataSafe: {
      actorScope: "AUTHENTICATED",
      pagina: responsePayload.pagina,
      pageSize: responsePayload.pageSize,
      totalItems: responsePayload.totalItems,
      itemCount: responsePayload.items.length,
    },
  });

  return responsePayload;
}
