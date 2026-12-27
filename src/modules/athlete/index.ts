import {
  CORRELATION_ID_ALIAS_HEADER,
  CORRELATION_ID_HEADER,
  emitStructuredLog,
  resolveCorrelationId,
} from "@/modules/audit-observability";
import {
  assertNonAdminActor,
  assertSameOriginMutation,
  hashRateLimitIdentifier,
  requireNonAdminActorFromRequest,
  type ActorContext,
  type AuthRateLimiter,
  type AuthenticatedActorContext,
  type IdentityRuntimeOverrides,
} from "@/modules/identity";
import { createOakErrorEnvelope, toOakErrorEnvelope } from "@/shared/contracts/http-errors";
import { getPublicEnv } from "@/shared/public-env";
import { getMyProfile } from "./application/get-my-profile";
import { listMyConsents } from "./application/list-my-consents";
import { recordMyConsent } from "./application/record-my-consent";
import { updateMyProfile } from "./application/update-my-profile";
import { AthleteDomainError, athleteMalformedRequestError } from "./domain/athlete-errors";
import {
  assertAthleteReadRateLimit,
  assertAthleteWriteRateLimit,
  getDefaultAthleteRateLimiter,
} from "./infrastructure/athlete-rate-limiter";
import {
  createPgAthleteRepository,
  type AthleteRepository,
} from "./infrastructure/athlete-repository";

export {
  AthleteDomainError,
  athleteForbiddenError,
  athleteMalformedRequestError,
  athletePolicyLockedByD109Error,
  athleteProfileNotFoundError,
  athleteRateLimitExceededError,
  athleteValidationError,
  D1_09_DEFAULT_MESSAGE_ES,
  D1_09_MINOR_PROFILE_MESSAGE_ES,
  type AthleteDomainErrorOptions,
  type AthleteFieldError,
} from "./domain/athlete-errors";
export {
  ATHLETE_DISCIPLINES,
  ATHLETE_LEVELS,
  D1_09_BLOCKED_PROFILE_KEYS,
  D1_09_LOCK_STATUS,
  dedupeDisciplines,
  DEFAULT_PREFERRED_DISCIPLINES,
  findBlockedD109Keys,
  formatPgDateToIso,
  hasControlOrHtmlChars,
  isAtLeastAgeUtc,
  isFutureCalendarDateUtc,
  isPlainJsonObject,
  isValidIsoCalendarDate,
  isValidMadridMunicipality,
  MADRID_MUNICIPALITIES_NORMALIZED,
  MINIMUM_ADULT_AGE_YEARS,
  normalizeAthleteText,
  type AthleteDiscipline,
  type AthleteLevel,
  type D109BlockedProfileKey,
  type D109LockStatus,
} from "./domain/athlete-profile";
export {
  buildConsentEvidenceContext,
  CONSENT_PURPOSES,
  CONSENT_VERSION_MAX_LENGTH,
  CONSENT_VERSION_MIN_LENGTH,
  isStrictUtcTimestamp,
  type ConsentPurpose,
} from "./domain/consent";
export { getMyProfile, type GetMyProfileDependencies } from "./application/get-my-profile";
export { listMyConsents, type ListMyConsentsDependencies } from "./application/list-my-consents";
export { recordMyConsent, type RecordMyConsentDependencies } from "./application/record-my-consent";
export { updateMyProfile, type UpdateMyProfileDependencies } from "./application/update-my-profile";
export {
  assertAthleteReadRateLimit,
  assertAthleteWriteRateLimit,
  ATHLETE_RATE_LIMIT_POLICIES,
  getDefaultAthleteRateLimiter,
  resetAthleteRateLimiterForTests,
} from "./infrastructure/athlete-rate-limiter";
export {
  createPgAthleteRepository,
  upsertAthleteProfileInTx,
  type AthleteRepository,
  type InsertConsentRepoInput,
  type InsertConsentRepoResult,
  type UpsertAthleteProfileInTxInput,
  type UpsertAthleteProfileInTxProfileInput,
  type UpsertAthleteProfileRepoInput,
} from "./infrastructure/athlete-repository";

export interface AthleteRuntimeOverrides {
  readonly actor?: ActorContext;
  readonly identityOverrides?: IdentityRuntimeOverrides;
  readonly athleteRepository?: AthleteRepository;
  readonly rateLimiter?: AuthRateLimiter;
  readonly appUrl?: string;
  readonly appEnv?: string;
  readonly nowUtc?: Date;
}

export interface AthleteRouteResult {
  readonly status: number;
  readonly body: unknown;
  readonly headers: Record<string, string>;
}

function buildBaseHeaders(correlationId: string): Record<string, string> {
  return {
    "Cache-Control": "no-store",
    Vary: "Cookie",
    [CORRELATION_ID_HEADER]: correlationId,
    [CORRELATION_ID_ALIAS_HEADER]: correlationId,
  };
}

function mapAthleteError(
  error: unknown,
  correlationId: string,
): {
  readonly httpStatus: number;
  readonly envelope: ReturnType<typeof createOakErrorEnvelope>;
  readonly retryAfterSeconds?: number;
} {
  if (error instanceof AthleteDomainError) {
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

function buildErrorResult(
  error: unknown,
  correlationId: string,
  baseHeaders: Record<string, string>,
): AthleteRouteResult {
  const mapped = mapAthleteError(error, correlationId);
  if (mapped.httpStatus >= 500) {
    emitStructuredLog({
      level: "error",
      event: "athlete.route.internal_error",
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

async function resolveAuthenticatedNonAdminActor(
  request: Request,
  overrides?: AthleteRuntimeOverrides,
): Promise<AuthenticatedActorContext> {
  if (overrides?.actor) {
    return assertNonAdminActor(overrides.actor);
  }
  return requireNonAdminActorFromRequest(request, overrides?.identityOverrides);
}

async function parseJsonPayload(request: Request): Promise<unknown> {
  let rawText: string;
  try {
    rawText = await request.text();
  } catch {
    throw athleteMalformedRequestError();
  }

  if (rawText.trim().length === 0) {
    throw athleteMalformedRequestError();
  }

  try {
    return JSON.parse(rawText) as unknown;
  } catch {
    throw athleteMalformedRequestError();
  }
}

export async function executeGetMyProfileRoute(
  request: Request,
  overrides?: AthleteRuntimeOverrides,
): Promise<AthleteRouteResult> {
  const correlationId = resolveCorrelationId(request.headers);
  const baseHeaders = buildBaseHeaders(correlationId);

  try {
    const authenticatedActor = await resolveAuthenticatedNonAdminActor(request, overrides);
    const rateLimiter = overrides?.rateLimiter ?? getDefaultAthleteRateLimiter();
    assertAthleteReadRateLimit(
      rateLimiter,
      hashRateLimitIdentifier(`athlete-read:${authenticatedActor.userId}`),
    );

    const athleteRepository = overrides?.athleteRepository ?? createPgAthleteRepository();
    const responseBody = await getMyProfile({
      actor: authenticatedActor,
      athleteRepository,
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

export async function executeUpdateMyProfileRoute(
  request: Request,
  overrides?: AthleteRuntimeOverrides,
): Promise<AthleteRouteResult> {
  const correlationId = resolveCorrelationId(request.headers);
  const baseHeaders = buildBaseHeaders(correlationId);

  try {
    const allowedOrigin = overrides?.appUrl ?? getPublicEnv().NEXT_PUBLIC_APP_URL;
    assertSameOriginMutation(request, {
      allowedOrigin,
      appEnv: overrides?.appEnv,
    });

    const authenticatedActor = await resolveAuthenticatedNonAdminActor(request, overrides);
    const rateLimiter = overrides?.rateLimiter ?? getDefaultAthleteRateLimiter();
    assertAthleteWriteRateLimit(
      rateLimiter,
      hashRateLimitIdentifier(`athlete-write:${authenticatedActor.userId}`),
    );

    const rawBody = await parseJsonPayload(request);
    const athleteRepository = overrides?.athleteRepository ?? createPgAthleteRepository();
    const nowUtc = overrides?.nowUtc ?? new Date();
    const responseBody = await updateMyProfile(rawBody, {
      actor: authenticatedActor,
      athleteRepository,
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

export async function executeListMyConsentsRoute(
  request: Request,
  overrides?: AthleteRuntimeOverrides,
): Promise<AthleteRouteResult> {
  const correlationId = resolveCorrelationId(request.headers);
  const baseHeaders = buildBaseHeaders(correlationId);

  try {
    const authenticatedActor = await resolveAuthenticatedNonAdminActor(request, overrides);
    const rateLimiter = overrides?.rateLimiter ?? getDefaultAthleteRateLimiter();
    assertAthleteReadRateLimit(
      rateLimiter,
      hashRateLimitIdentifier(`athlete-read:${authenticatedActor.userId}`),
    );

    const athleteRepository = overrides?.athleteRepository ?? createPgAthleteRepository();
    const responseBody = await listMyConsents({
      actor: authenticatedActor,
      athleteRepository,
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

export async function executeRecordMyConsentRoute(
  request: Request,
  overrides?: AthleteRuntimeOverrides,
): Promise<AthleteRouteResult> {
  const correlationId = resolveCorrelationId(request.headers);
  const baseHeaders = buildBaseHeaders(correlationId);

  try {
    const allowedOrigin = overrides?.appUrl ?? getPublicEnv().NEXT_PUBLIC_APP_URL;
    assertSameOriginMutation(request, {
      allowedOrigin,
      appEnv: overrides?.appEnv,
    });

    const authenticatedActor = await resolveAuthenticatedNonAdminActor(request, overrides);
    const rateLimiter = overrides?.rateLimiter ?? getDefaultAthleteRateLimiter();
    assertAthleteWriteRateLimit(
      rateLimiter,
      hashRateLimitIdentifier(`athlete-write:${authenticatedActor.userId}`),
    );

    const rawBody = await parseJsonPayload(request);
    const athleteRepository = overrides?.athleteRepository ?? createPgAthleteRepository();
    const nowUtc = overrides?.nowUtc ?? new Date();
    const responseBody = await recordMyConsent(rawBody, {
      actor: authenticatedActor,
      athleteRepository,
      rateLimiter,
      correlationId,
      nowUtc,
      enforceRateLimit: false,
    });

    return {
      status: 201,
      body: responseBody,
      headers: baseHeaders,
    };
  } catch (error) {
    return buildErrorResult(error, correlationId, baseHeaders);
  }
}
