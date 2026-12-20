import {
  CORRELATION_ID_ALIAS_HEADER,
  CORRELATION_ID_HEADER,
  emitStructuredLog,
  resolveCorrelationId,
} from "@/modules/audit-observability";
import {
  createAnonymousActorContext,
  extractClientIp,
  getActorContextFromRequest,
  hashRateLimitIdentifier,
  parseCookieHeader,
  type ActorContext,
  type AuthRateLimiter,
  type IdentityRuntimeOverrides,
} from "@/modules/identity";
import { createOakErrorEnvelope, toOakErrorEnvelope } from "@/shared/contracts/http-errors";
import { searchPublishedEvents } from "./application/search-published-events";
import { MAX_CATALOG_PAGE, MAX_CATALOG_PAGE_SIZE } from "./domain/catalog";
import {
  CatalogDomainError,
  catalogValidationError,
  type CatalogFieldError,
} from "./domain/catalog-errors";
import {
  assertPublicCatalogSearchRateLimit,
  getDefaultCatalogRateLimiter,
} from "./infrastructure/catalog-rate-limiter";
import {
  createPgCatalogRepository,
  type CatalogRepository,
} from "./infrastructure/catalog-repository";

export {
  buildDefaultAppliedFilters,
  CATALOG_SORT_ORDERS,
  computePaginationOffset,
  computeTotalPages,
  CURRENCY_EUR,
  DEFAULT_CATALOG_PAGE,
  DEFAULT_CATALOG_PAGE_SIZE,
  DEFAULT_CATALOG_SORT_ORDER,
  DISCIPLINES,
  EVENT_LEVELS,
  EVENT_MEDIA_MAX_BYTES,
  EVENT_MEDIA_MIME_TYPES,
  EVENT_STATUSES,
  EVENT_TIMEZONE,
  isEventEligibleForPublicCatalog,
  isStrictUtcTimestamp,
  isValidKebabSlug,
  isValidMadridMunicipality,
  MADRID_MUNICIPALITIES_NORMALIZED,
  MAX_CATALOG_PAGE,
  MAX_CATALOG_PAGE_SIZE,
  normalizeCatalogText,
  parseStrictPositiveInteger,
  REGION_MADRID,
  sortUniqueEventLevels,
  type CatalogAppliedFiltersState,
  type CatalogSortOrder,
  type Discipline,
  type EventLevel,
  type EventMediaMimeType,
  type EventStatus,
  type PublicCatalogEligibilityInput,
} from "./domain/catalog";
export {
  CatalogDomainError,
  catalogRateLimitExceededError,
  catalogValidationError,
  type CatalogDomainErrorOptions,
  type CatalogFieldError,
} from "./domain/catalog-errors";
export {
  searchPublishedEvents,
  type SearchPublishedEventsDependencies,
} from "./application/search-published-events";
export {
  assertPublicCatalogSearchRateLimit,
  CATALOG_RATE_LIMIT_POLICIES,
  getDefaultCatalogRateLimiter,
  resetCatalogRateLimiterForTests,
} from "./infrastructure/catalog-rate-limiter";
export {
  createPgCatalogRepository,
  type CatalogRepository,
  type CatalogRepositoryActor,
  type ListPublishedEventsRepoInput,
  type PublishedEventsPage,
} from "./infrastructure/catalog-repository";

export interface CatalogRuntimeOverrides {
  readonly actor?: ActorContext;
  readonly identityOverrides?: IdentityRuntimeOverrides;
  readonly catalogRepository?: CatalogRepository;
  readonly rateLimiter?: AuthRateLimiter;
  readonly nowUtc?: Date;
}

export interface CatalogRouteResult {
  readonly status: number;
  readonly body: unknown;
  readonly headers: Record<string, string>;
}

function hasSupabaseAuthCookie(cookieHeader: string | null): boolean {
  if (!cookieHeader) {
    return false;
  }
  return parseCookieHeader(cookieHeader).some(
    (entry) => entry.name.startsWith("sb-") && entry.value.length > 0,
  );
}

async function resolveOptionalActor(
  request: Request,
  correlationId: string,
  overrides?: CatalogRuntimeOverrides,
): Promise<ActorContext> {
  if (overrides?.actor) {
    return overrides.actor;
  }
  if (!overrides?.identityOverrides && !hasSupabaseAuthCookie(request.headers.get("cookie"))) {
    return createAnonymousActorContext();
  }
  try {
    return await getActorContextFromRequest(request, overrides?.identityOverrides);
  } catch {
    emitStructuredLog({
      level: "warn",
      event: "catalog.actor_resolution_fallback",
      correlationId,
      metadataSafe: {
        fallbackRole: "ANONYMOUS",
      },
    });
    return createAnonymousActorContext();
  }
}

export function extractCatalogPaginationQuery(url: URL): Record<string, string> {
  const duplicateFieldErrors: CatalogFieldError[] = [];
  const rawQuery: Record<string, string> = {};

  for (const key of ["pagina", "pageSize"] as const) {
    const values = url.searchParams.getAll(key);
    if (values.length > 1) {
      duplicateFieldErrors.push({
        field: key,
        code: key === "pageSize" ? "INVALID_PAGE_SIZE" : "INVALID_PAGE",
        messageKey:
          key === "pageSize"
            ? "oak.errors.fields.invalidPageSize"
            : "oak.errors.fields.invalidPage",
        userMessageEs:
          key === "pageSize"
            ? `Indica un único valor entero de tamaño de página entre 1 y ${MAX_CATALOG_PAGE_SIZE}.`
            : `Indica un único valor entero de página entre 1 y ${MAX_CATALOG_PAGE}.`,
      });
    } else if (values.length === 1 && values[0] !== undefined) {
      if (key === "pagina") {
        rawQuery.pagina = values[0];
      } else {
        rawQuery.pageSize = values[0];
      }
    }
  }

  if (duplicateFieldErrors.length > 0) {
    throw catalogValidationError(duplicateFieldErrors);
  }

  return rawQuery;
}

function mapCatalogError(
  error: unknown,
  correlationId: string,
): {
  readonly httpStatus: number;
  readonly envelope: ReturnType<typeof createOakErrorEnvelope>;
  readonly retryAfterSeconds?: number;
} {
  if (error instanceof CatalogDomainError) {
    const envelope = createOakErrorEnvelope({
      code: error.code,
      httpStatus: error.httpStatus,
      messageKey: error.messageKey,
      userMessageEs: error.userMessageEs,
      correlationId,
      fieldErrors: error.fieldErrors,
    });
    return {
      httpStatus: error.httpStatus,
      envelope,
      retryAfterSeconds: error.retryAfterSeconds,
    };
  }
  return toOakErrorEnvelope(error, correlationId);
}

export async function executeCatalogSearchRoute(
  request: Request,
  overrides?: CatalogRuntimeOverrides,
): Promise<CatalogRouteResult> {
  const correlationId = resolveCorrelationId(request.headers);
  const baseHeaders: Record<string, string> = {
    "Cache-Control": "no-store",
    Vary: "Cookie",
    [CORRELATION_ID_HEADER]: correlationId,
    [CORRELATION_ID_ALIAS_HEADER]: correlationId,
  };

  try {
    const rateLimiter = overrides?.rateLimiter ?? getDefaultCatalogRateLimiter();
    const clientIp = extractClientIp(request.headers);
    assertPublicCatalogSearchRateLimit(rateLimiter, hashRateLimitIdentifier(`catalog:${clientIp}`));

    const rawQuery = extractCatalogPaginationQuery(new URL(request.url));
    const actor = await resolveOptionalActor(request, correlationId, overrides);
    const catalogRepository = overrides?.catalogRepository ?? createPgCatalogRepository();
    const nowUtc = overrides?.nowUtc ?? new Date();

    const responseBody = await searchPublishedEvents(rawQuery, {
      actor,
      catalogRepository,
      rateLimiter,
      clientIp,
      correlationId,
      nowUtc,
      enforceRateLimit: false,
    });

    return {
      status: 200,
      body: responseBody,
      headers: {
        ...baseHeaders,
        "Cache-Control": actor.authenticated ? "private, no-store" : "no-store",
      },
    };
  } catch (error) {
    const mapped = mapCatalogError(error, correlationId);
    if (mapped.httpStatus >= 500) {
      emitStructuredLog({
        level: "error",
        event: "catalog.route.internal_error",
        correlationId,
        metadataSafe: {
          statusCode: mapped.httpStatus,
          code: mapped.envelope.code,
        },
      });
    }

    return {
      status: mapped.httpStatus,
      body: mapped.envelope,
      headers: {
        ...baseHeaders,
        ...(mapped.retryAfterSeconds !== undefined
          ? { "Retry-After": String(mapped.retryAfterSeconds) }
          : {}),
      },
    };
  }
}
