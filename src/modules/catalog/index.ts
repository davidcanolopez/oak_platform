import {
  CORRELATION_ID_ALIAS_HEADER,
  CORRELATION_ID_HEADER,
  emitStructuredLog,
  resolveCorrelationId,
} from "@/modules/audit-observability";
import {
  assertNonAdminActor,
  assertSameOriginMutation,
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
import { getPublicEnv } from "@/shared/public-env";
import { addFavourite } from "./application/add-favourite";
import { getPublicEventDetail } from "./application/get-public-event-detail";
import { listMyFavourites } from "./application/list-my-favourites";
import { removeFavourite } from "./application/remove-favourite";
import { searchPublishedEvents } from "./application/search-published-events";
import {
  CATALOG_ALLOWED_QUERY_PARAMS,
  CATALOG_FAVOURITES_ALLOWED_QUERY_PARAMS,
  MAX_CATALOG_PAGE,
  MAX_CATALOG_PAGE_SIZE,
} from "./domain/catalog";
import {
  CatalogDomainError,
  catalogValidationError,
  type CatalogFieldError,
} from "./domain/catalog-errors";
import {
  assertAthleteReadRateLimit,
  assertAthleteWriteRateLimit,
  assertPublicCatalogSearchRateLimit,
  getDefaultCatalogRateLimiter,
} from "./infrastructure/catalog-rate-limiter";
import {
  createPgCatalogRepository,
  type CatalogRepository,
} from "./infrastructure/catalog-repository";

export {
  buildDefaultAppliedFilters,
  CATALOG_ALLOWED_QUERY_PARAMS,
  CATALOG_DATE_RANGE_INVERTED_ISSUE,
  CATALOG_DISTANCE_BUCKETS,
  CATALOG_DISTANCE_RANGE_INVERTED_ISSUE,
  CATALOG_FAVOURITES_ALLOWED_QUERY_PARAMS,
  CATALOG_MAX_DISTANCE_KM,
  CATALOG_MIN_DISTANCE_KM,
  CATALOG_QUERY_MAX_LENGTH,
  CATALOG_SORT_ORDERS,
  computePaginationOffset,
  computeTotalPages,
  CURRENCY_EUR,
  DEFAULT_CATALOG_PAGE,
  DEFAULT_CATALOG_PAGE_SIZE,
  DEFAULT_CATALOG_SORT_ORDER,
  DISCIPLINES,
  escapeSqlLikePattern,
  evaluateEventRegistrationAvailability,
  EVENT_LEVELS,
  EVENT_MEDIA_MAX_BYTES,
  EVENT_MEDIA_MIME_TYPES,
  EVENT_STATUSES,
  EVENT_TIMEZONE,
  getDistanceBucketBoundsMeters,
  getMadridDateUpperBoundUtc,
  isEventEligibleForPublicCatalog,
  isPriceTierActiveAt,
  isStrictUtcTimestamp,
  isValidIsoCalendarDate,
  isValidKebabSlug,
  isValidMadridMunicipality,
  MADRID_MUNICIPALITIES_NORMALIZED,
  madridLocalDateStartToUtcIso,
  MAX_CATALOG_PAGE,
  MAX_CATALOG_PAGE_SIZE,
  MODALITY_AVAILABILITY_STATES,
  normalizeCatalogMunicipality,
  normalizeCatalogSearchQuery,
  normalizeCatalogText,
  parseStrictPositiveInteger,
  PUBLIC_EVENT_DETAIL_STATUSES,
  REGION_MADRID,
  REGISTRATION_BLOCKED_REASONS,
  resolveModalityAvailabilityState,
  sortUniqueEventLevels,
  type CatalogAllowedQueryParam,
  type CatalogAppliedFiltersState,
  type CatalogDistanceBucket,
  type CatalogFavouritesAllowedQueryParam,
  type CatalogSortOrder,
  type Discipline,
  type DistanceBucketBoundsMeters,
  type EventLevel,
  type EventMediaMimeType,
  type EventRegistrationAvailability,
  type EventRegistrationAvailabilityInput,
  type EventStatus,
  type MadridDateUpperBoundUtc,
  type ModalityAvailabilityState,
  type PublicCatalogEligibilityInput,
  type PublicEventDetailStatus,
  type RegistrationBlockedReason,
} from "./domain/catalog";
export {
  CatalogDomainError,
  catalogEventNotFoundError,
  catalogRateLimitExceededError,
  catalogValidationError,
  type CatalogDomainErrorOptions,
  type CatalogFieldError,
} from "./domain/catalog-errors";
export { addFavourite, type MutateFavouriteDependencies } from "./application/add-favourite";
export {
  getPublicEventDetail,
  type GetPublicEventDetailDependencies,
} from "./application/get-public-event-detail";
export {
  getPublicEventDetailById,
  type GetPublicEventDetailByIdDependencies,
} from "./application/get-public-event-detail-by-id";
export {
  listMyFavourites,
  type ListMyFavouritesDependencies,
} from "./application/list-my-favourites";
export { removeFavourite } from "./application/remove-favourite";
export {
  searchPublishedEvents,
  type SearchPublishedEventsDependencies,
} from "./application/search-published-events";
export {
  assertAthleteReadRateLimit,
  assertAthleteWriteRateLimit,
  assertPublicCatalogSearchRateLimit,
  CATALOG_RATE_LIMIT_POLICIES,
  getDefaultCatalogRateLimiter,
  resetCatalogRateLimiterForTests,
} from "./infrastructure/catalog-rate-limiter";
export {
  createPgCatalogRepository,
  type AddFavouriteRepoResult,
  type CatalogRepository,
  type CatalogRepositoryActor,
  type CatalogSearchFilters,
  type GetPublicEventDetailByIdRepoInput,
  type GetPublicEventDetailRepoInput,
  type ListMyFavouritesRepoInput,
  type ListPublishedEventsRepoInput,
  type MutateFavouriteRepoInput,
  type PublishedEventsPage,
  type RemoveFavouriteRepoResult,
} from "./infrastructure/catalog-repository";

export interface CatalogRuntimeOverrides {
  readonly actor?: ActorContext;
  readonly identityOverrides?: IdentityRuntimeOverrides;
  readonly catalogRepository?: CatalogRepository;
  readonly rateLimiter?: AuthRateLimiter;
  readonly appUrl?: string;
  readonly appEnv?: string;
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

const ALLOWED_QUERY_PARAMS_SET = new Set<string>(CATALOG_ALLOWED_QUERY_PARAMS);
const ALLOWED_FAVOURITE_QUERY_PARAMS_SET = new Set<string>(CATALOG_FAVOURITES_ALLOWED_QUERY_PARAMS);

function buildDuplicateParamError(key: string): CatalogFieldError {
  if (key === "pageSize") {
    return {
      field: "pageSize",
      code: "INVALID_PAGE_SIZE",
      messageKey: "oak.errors.fields.invalidPageSize",
      userMessageEs: `Indica un único valor entero de tamaño de página entre 1 y ${MAX_CATALOG_PAGE_SIZE}.`,
    };
  }
  if (key === "pagina") {
    return {
      field: "pagina",
      code: "INVALID_PAGE",
      messageKey: "oak.errors.fields.invalidPage",
      userMessageEs: `Indica un único valor entero de página entre 1 y ${MAX_CATALOG_PAGE}.`,
    };
  }
  return {
    field: key,
    code: "DUPLICATE_PARAMETER",
    messageKey: "oak.errors.fields.duplicateParameter",
    userMessageEs: "Indica un único valor para este parámetro de consulta.",
  };
}

function extractAllowedQueryParams(
  url: URL,
  allowedParams: ReadonlySet<string>,
): Record<string, string> {
  const fieldErrors: CatalogFieldError[] = [];
  const entries: Array<[string, string]> = [];
  const seenKeys = new Set<string>();
  let hasUnknownParam = false;

  for (const key of url.searchParams.keys()) {
    if (seenKeys.has(key)) {
      continue;
    }
    seenKeys.add(key);

    if (!allowedParams.has(key)) {
      hasUnknownParam = true;
      continue;
    }

    const values = url.searchParams.getAll(key);
    if (values.length > 1) {
      fieldErrors.push(buildDuplicateParamError(key));
    } else if (values.length === 1 && values[0] !== undefined) {
      entries.push([key, values[0]]);
    }
  }

  if (hasUnknownParam) {
    fieldErrors.push({
      field: "query",
      code: "INVALID_FIELD",
      messageKey: "oak.errors.fields.invalid",
      userMessageEs: "La consulta incluye parámetros no permitidos.",
    });
  }

  if (fieldErrors.length > 0) {
    throw catalogValidationError(fieldErrors);
  }

  return Object.fromEntries(entries);
}

export function extractCatalogSearchQuery(url: URL): Record<string, string> {
  return extractAllowedQueryParams(url, ALLOWED_QUERY_PARAMS_SET);
}

export function extractCatalogPaginationQuery(url: URL): Record<string, string> {
  return extractAllowedQueryParams(url, ALLOWED_QUERY_PARAMS_SET);
}

export function extractFavouriteListQuery(url: URL): Record<string, string> {
  return extractAllowedQueryParams(url, ALLOWED_FAVOURITE_QUERY_PARAMS_SET);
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

function buildBaseHeaders(correlationId: string): Record<string, string> {
  return {
    "Cache-Control": "no-store",
    Vary: "Cookie",
    [CORRELATION_ID_HEADER]: correlationId,
    [CORRELATION_ID_ALIAS_HEADER]: correlationId,
  };
}

function buildPrivateBaseHeaders(correlationId: string): Record<string, string> {
  return {
    ...buildBaseHeaders(correlationId),
    "Cache-Control": "private, no-store",
  };
}

async function resolveRequiredActor(
  request: Request,
  overrides?: CatalogRuntimeOverrides,
): Promise<ActorContext> {
  if (overrides?.actor) {
    return overrides.actor;
  }
  if (!overrides?.identityOverrides && !hasSupabaseAuthCookie(request.headers.get("cookie"))) {
    return createAnonymousActorContext();
  }
  return getActorContextFromRequest(request, overrides?.identityOverrides);
}

function resolveFavouriteRateLimitKey(
  prefix: "fav-read" | "fav-write",
  actor: ActorContext,
  clientIp: string,
): string {
  if (actor.authenticated && actor.userId) {
    return hashRateLimitIdentifier(`${prefix}:${actor.userId}`);
  }
  return hashRateLimitIdentifier(`${prefix}-ip:${clientIp}`);
}

function buildErrorResult(
  error: unknown,
  correlationId: string,
  baseHeaders: Record<string, string>,
): CatalogRouteResult {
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

export async function executeCatalogSearchRoute(
  request: Request,
  overrides?: CatalogRuntimeOverrides,
): Promise<CatalogRouteResult> {
  const correlationId = resolveCorrelationId(request.headers);
  const baseHeaders = buildBaseHeaders(correlationId);

  try {
    const rateLimiter = overrides?.rateLimiter ?? getDefaultCatalogRateLimiter();
    const clientIp = extractClientIp(request.headers);
    assertPublicCatalogSearchRateLimit(rateLimiter, hashRateLimitIdentifier(`catalog:${clientIp}`));

    const rawQuery = extractCatalogSearchQuery(new URL(request.url));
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
    return buildErrorResult(error, correlationId, baseHeaders);
  }
}

export async function executeCatalogEventDetailRoute(
  request: Request,
  rawEventSlug: string,
  overrides?: CatalogRuntimeOverrides,
): Promise<CatalogRouteResult> {
  const correlationId = resolveCorrelationId(request.headers);
  const baseHeaders = buildBaseHeaders(correlationId);

  try {
    const rateLimiter = overrides?.rateLimiter ?? getDefaultCatalogRateLimiter();
    const clientIp = extractClientIp(request.headers);
    assertPublicCatalogSearchRateLimit(rateLimiter, hashRateLimitIdentifier(`catalog:${clientIp}`));

    const actor = await resolveOptionalActor(request, correlationId, overrides);
    const catalogRepository = overrides?.catalogRepository ?? createPgCatalogRepository();
    const nowUtc = overrides?.nowUtc ?? new Date();

    const responseBody = await getPublicEventDetail(rawEventSlug, {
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
    return buildErrorResult(error, correlationId, baseHeaders);
  }
}

export async function executeListFavouritesRoute(
  request: Request,
  overrides?: CatalogRuntimeOverrides,
): Promise<CatalogRouteResult> {
  const correlationId = resolveCorrelationId(request.headers);
  const baseHeaders = buildPrivateBaseHeaders(correlationId);

  try {
    const actor = await resolveRequiredActor(request, overrides);
    const rateLimiter = overrides?.rateLimiter ?? getDefaultCatalogRateLimiter();
    const clientIp = extractClientIp(request.headers);
    assertAthleteReadRateLimit(
      rateLimiter,
      resolveFavouriteRateLimitKey("fav-read", actor, clientIp),
    );
    const authenticatedActor = assertNonAdminActor(actor);

    const rawQuery = extractFavouriteListQuery(new URL(request.url));
    const catalogRepository = overrides?.catalogRepository ?? createPgCatalogRepository();
    const nowUtc = overrides?.nowUtc ?? new Date();

    const responseBody = await listMyFavourites(rawQuery, {
      actor: authenticatedActor,
      catalogRepository,
      rateLimiter,
      correlationId,
      nowUtc,
      enforceRateLimit: false,
    });

    return {
      status: 200,
      body: responseBody,
      headers: baseHeaders,
    };
  } catch (error) {
    return buildErrorResult(error, correlationId, baseHeaders);
  }
}

export async function executeAddFavouriteRoute(
  request: Request,
  rawEventId: string,
  overrides?: CatalogRuntimeOverrides,
): Promise<CatalogRouteResult> {
  const correlationId = resolveCorrelationId(request.headers);
  const baseHeaders = buildPrivateBaseHeaders(correlationId);

  try {
    const allowedOrigin = overrides?.appUrl ?? getPublicEnv().NEXT_PUBLIC_APP_URL;
    assertSameOriginMutation(request, {
      allowedOrigin,
      appEnv: overrides?.appEnv,
    });

    const actor = await resolveRequiredActor(request, overrides);
    const rateLimiter = overrides?.rateLimiter ?? getDefaultCatalogRateLimiter();
    const clientIp = extractClientIp(request.headers);
    assertAthleteWriteRateLimit(
      rateLimiter,
      resolveFavouriteRateLimitKey("fav-write", actor, clientIp),
    );
    const authenticatedActor = assertNonAdminActor(actor);

    const catalogRepository = overrides?.catalogRepository ?? createPgCatalogRepository();
    const responseBody = await addFavourite(rawEventId, {
      actor: authenticatedActor,
      catalogRepository,
      rateLimiter,
      correlationId,
      enforceRateLimit: false,
    });

    return {
      status: 200,
      body: responseBody,
      headers: baseHeaders,
    };
  } catch (error) {
    return buildErrorResult(error, correlationId, baseHeaders);
  }
}

export async function executeRemoveFavouriteRoute(
  request: Request,
  rawEventId: string,
  overrides?: CatalogRuntimeOverrides,
): Promise<CatalogRouteResult> {
  const correlationId = resolveCorrelationId(request.headers);
  const baseHeaders = buildPrivateBaseHeaders(correlationId);

  try {
    const allowedOrigin = overrides?.appUrl ?? getPublicEnv().NEXT_PUBLIC_APP_URL;
    assertSameOriginMutation(request, {
      allowedOrigin,
      appEnv: overrides?.appEnv,
    });

    const actor = await resolveRequiredActor(request, overrides);
    const rateLimiter = overrides?.rateLimiter ?? getDefaultCatalogRateLimiter();
    const clientIp = extractClientIp(request.headers);
    assertAthleteWriteRateLimit(
      rateLimiter,
      resolveFavouriteRateLimitKey("fav-write", actor, clientIp),
    );
    const authenticatedActor = assertNonAdminActor(actor);

    const catalogRepository = overrides?.catalogRepository ?? createPgCatalogRepository();
    const responseBody = await removeFavourite(rawEventId, {
      actor: authenticatedActor,
      catalogRepository,
      rateLimiter,
      correlationId,
      enforceRateLimit: false,
    });

    return {
      status: 200,
      body: responseBody,
      headers: baseHeaders,
    };
  } catch (error) {
    return buildErrorResult(error, correlationId, baseHeaders);
  }
}
