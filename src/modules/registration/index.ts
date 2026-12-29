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
import { cancelMyRegistrationDraft } from "./application/cancel-registration-draft";
import { getRegistrationDetail } from "./application/get-registration-detail";
import { saveParticipantStep } from "./application/save-participant-step";
import { startOrResumeRegistrationDraft } from "./application/start-or-resume-draft";
import { submitReviewAndConsentsStep } from "./application/submit-review-step";
import { updateDraftModality } from "./application/update-draft-modality";
import {
  RegistrationDomainError,
  registrationMalformedRequestError,
} from "./domain/registration-errors";
import {
  assertRegistrationReadRateLimit,
  assertRegistrationWriteRateLimit,
  getDefaultRegistrationRateLimiter,
} from "./infrastructure/registration-rate-limiter";
import {
  createPgRegistrationRepository,
  type RegistrationRepository,
} from "./infrastructure/registration-repository";

export {
  assertValidEurMoneyBreakdown,
  assertValidNonNegativeSafeInt,
  compareActivePriceTiers,
  isFreeTier,
  isPriceTierValidCandidate,
  recomputePricingBreakdown,
  selectBestActivePriceTier,
  type MoneyMinorInput,
  type PricingBreakdown,
  type PricingTierCandidate,
} from "./domain/pricing";
export {
  RegistrationDomainError,
  REGISTRATION_CANCEL_SCOPE_MESSAGE_ES,
  REGISTRATION_D1_09_DEFAULT_MESSAGE_ES,
  REGISTRATION_D1_09_MINOR_MESSAGE_ES,
  extractOakErrorToken,
  extractPgErrorDetails,
  isUniqueConstraintViolation,
  mapDraftModalityRpcError,
  registrationCancelScopeConflictError,
  registrationCapacityExhaustedError,
  registrationConcurrentModificationError,
  registrationDeadlinePassedError,
  registrationDraftExpiredError,
  registrationDuplicateActiveError,
  registrationDuplicateDraftError,
  registrationEventNotFoundError,
  registrationEventNotOpenError,
  registrationForbiddenError,
  registrationMalformedRequestError,
  registrationModalityNotFoundError,
  registrationNoActivePriceTierError,
  registrationNotDraftError,
  registrationNotFoundError,
  registrationPolicyLockedByD109Error,
  registrationPriceTierChangedError,
  registrationRateLimitExceededError,
  registrationStageIncompleteError,
  registrationUnauthorizedError,
  registrationValidationError,
  type PgErrorDetails,
  type RegistrationDomainErrorOptions,
  type RegistrationFieldError,
} from "./domain/registration-errors";
export {
  CURRENCY_EUR,
  DRAFT_TTL_DAYS,
  DRAFT_TTL_MS,
  EVENT_TIMEZONE_MADRID,
  REGISTRATION_CODE_ALPHABET,
  REGISTRATION_CODE_MAX_RETRIES,
  REGISTRATION_CODE_RESPONSE_REGEX,
  REGISTRATION_CODE_SEGMENT_LENGTH,
  REGISTRATION_CONSENT_PURPOSES,
  REGISTRATION_CONSENT_VERSION_MAX_LENGTH,
  REGISTRATION_CONSENT_VERSION_MIN_LENGTH,
  REGISTRATION_DRAFT_CANCEL_REASON,
  REGISTRATION_EXPIRED_DRAFT_CANCEL_REASON,
  REGISTRATION_STATUSES,
  computeCompletedStage,
  computeDraftExpiresAtUtc,
  hasForbiddenControlOrHtmlChars,
  hasPriceTierChanged,
  isDraftExpired,
  isValidRegistrationCalendarDate,
  isValidRegistrationEventSlug,
  isValidStrictUtcTimestamp,
  type RegistrationConsentPurpose,
  type RegistrationStatus,
} from "./domain/registration";
export {
  cancelMyRegistrationDraft,
  type CancelRegistrationDraftDependencies,
} from "./application/cancel-registration-draft";
export {
  getRegistrationDetail,
  type GetRegistrationDetailDependencies,
} from "./application/get-registration-detail";
export {
  recalculateDraftPricing,
  refreshDraftPricing,
  type RecalculateDraftPricingDependencies,
  type RecalculateDraftPricingResult,
} from "./application/recalculate-draft-pricing";
export {
  saveParticipantStep,
  type SaveParticipantStepDependencies,
} from "./application/save-participant-step";
export {
  startOrResumeRegistrationDraft,
  type StartOrResumeDraftDependencies,
} from "./application/start-or-resume-draft";
export {
  submitReviewAndConsentsStep,
  type SubmitReviewStepDependencies,
} from "./application/submit-review-step";
export {
  updateDraftModality,
  type UpdateDraftModalityDependencies,
} from "./application/update-draft-modality";
export { generateRegistrationCode } from "./infrastructure/registration-code";
export {
  REGISTRATION_RATE_LIMIT_POLICIES,
  assertRegistrationReadRateLimit,
  assertRegistrationWriteRateLimit,
  getDefaultRegistrationRateLimiter,
  resetRegistrationRateLimiterForTests,
} from "./infrastructure/registration-rate-limiter";
export {
  createPgRegistrationRepository,
  type CancelDraftRegistrationRepoInput,
  type CancelDraftRegistrationRepoResult,
  type GetRegistrationDetailRepoInput,
  type GetRegistrationDetailRepoResult,
  type RefreshDraftPricingRepoInput,
  type RefreshDraftPricingRepoResult,
  type RegistrationRepository,
  type RegistrationRepositoryOptions,
  type SaveParticipantStepRepoInput,
  type SaveParticipantStepRepoResult,
  type StartOrResumeDraftRepoInput,
  type StartOrResumeDraftRepoResult,
  type SubmitReviewStepRepoInput,
  type SubmitReviewStepRepoResult,
  type UpdateDraftModalityRepoInput,
  type UpdateDraftModalityRepoResult,
} from "./infrastructure/registration-repository";

export interface RegistrationRuntimeOverrides {
  readonly actor?: ActorContext;
  readonly identityOverrides?: IdentityRuntimeOverrides;
  readonly registrationRepository?: RegistrationRepository;
  readonly rateLimiter?: AuthRateLimiter;
  readonly appUrl?: string;
  readonly appEnv?: string;
  readonly nowUtc?: Date;
}

export interface RegistrationRouteResult {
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

function mapRegistrationError(
  error: unknown,
  correlationId: string,
): {
  readonly httpStatus: number;
  readonly envelope: ReturnType<typeof createOakErrorEnvelope>;
  readonly retryAfterSeconds?: number;
} {
  if (error instanceof RegistrationDomainError) {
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
): RegistrationRouteResult {
  const mapped = mapRegistrationError(error, correlationId);
  if (mapped.httpStatus >= 500) {
    emitStructuredLog({
      level: "error",
      event: "registration.route.internal_error",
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
  overrides?: RegistrationRuntimeOverrides,
): Promise<AuthenticatedActorContext> {
  if (overrides?.actor) {
    return assertNonAdminActor(overrides.actor);
  }
  return requireNonAdminActorFromRequest(request, overrides?.identityOverrides);
}

async function parseJsonPayload(request: Request, allowEmpty: boolean): Promise<unknown> {
  let rawText: string;
  try {
    rawText = await request.text();
  } catch {
    throw registrationMalformedRequestError();
  }

  if (rawText.trim().length === 0) {
    if (allowEmpty) {
      return undefined;
    }
    throw registrationMalformedRequestError();
  }

  try {
    return JSON.parse(rawText) as unknown;
  } catch {
    throw registrationMalformedRequestError();
  }
}

export async function executeStartRegistrationDraftRoute(
  request: Request,
  overrides?: RegistrationRuntimeOverrides,
): Promise<RegistrationRouteResult> {
  const correlationId = resolveCorrelationId(request.headers);
  const baseHeaders = buildBaseHeaders(correlationId);

  try {
    const allowedOrigin = overrides?.appUrl ?? getPublicEnv().NEXT_PUBLIC_APP_URL;
    assertSameOriginMutation(request, {
      allowedOrigin,
      appEnv: overrides?.appEnv,
    });

    const authenticatedActor = await resolveAuthenticatedNonAdminActor(request, overrides);
    const rateLimiter = overrides?.rateLimiter ?? getDefaultRegistrationRateLimiter();
    assertRegistrationWriteRateLimit(
      rateLimiter,
      hashRateLimitIdentifier(`registration-write:${authenticatedActor.userId}`),
    );

    const rawBody = await parseJsonPayload(request, false);
    const registrationRepository =
      overrides?.registrationRepository ?? createPgRegistrationRepository();
    const nowUtc = overrides?.nowUtc ?? new Date();
    const responseBody = await startOrResumeRegistrationDraft(rawBody, {
      actor: authenticatedActor,
      registrationRepository,
      rateLimiter,
      correlationId,
      nowUtc,
      enforceRateLimit: false,
    });

    return { status: 200, body: responseBody, headers: baseHeaders };
  } catch (error) {
    return buildErrorResult(error, correlationId, baseHeaders);
  }
}

export async function executeGetRegistrationDetailRoute(
  request: Request,
  registrationId: string,
  overrides?: RegistrationRuntimeOverrides,
): Promise<RegistrationRouteResult> {
  const correlationId = resolveCorrelationId(request.headers);
  const baseHeaders = buildBaseHeaders(correlationId);

  try {
    const authenticatedActor = await resolveAuthenticatedNonAdminActor(request, overrides);
    const rateLimiter = overrides?.rateLimiter ?? getDefaultRegistrationRateLimiter();
    assertRegistrationReadRateLimit(
      rateLimiter,
      hashRateLimitIdentifier(`athlete-read:${authenticatedActor.userId}`),
    );

    const registrationRepository =
      overrides?.registrationRepository ?? createPgRegistrationRepository();
    const nowUtc = overrides?.nowUtc ?? new Date();
    const responseBody = await getRegistrationDetail(registrationId, {
      actor: authenticatedActor,
      registrationRepository,
      rateLimiter,
      correlationId,
      nowUtc,
      enforceRateLimit: false,
    });

    return { status: 200, body: responseBody, headers: baseHeaders };
  } catch (error) {
    return buildErrorResult(error, correlationId, baseHeaders);
  }
}

export async function executeUpdateDraftModalityRoute(
  request: Request,
  registrationId: string,
  overrides?: RegistrationRuntimeOverrides,
): Promise<RegistrationRouteResult> {
  const correlationId = resolveCorrelationId(request.headers);
  const baseHeaders = buildBaseHeaders(correlationId);

  try {
    const allowedOrigin = overrides?.appUrl ?? getPublicEnv().NEXT_PUBLIC_APP_URL;
    assertSameOriginMutation(request, {
      allowedOrigin,
      appEnv: overrides?.appEnv,
    });

    const authenticatedActor = await resolveAuthenticatedNonAdminActor(request, overrides);
    const rateLimiter = overrides?.rateLimiter ?? getDefaultRegistrationRateLimiter();
    assertRegistrationWriteRateLimit(
      rateLimiter,
      hashRateLimitIdentifier(`registration-write:${authenticatedActor.userId}`),
    );

    const rawBody = await parseJsonPayload(request, false);
    const registrationRepository =
      overrides?.registrationRepository ?? createPgRegistrationRepository();
    const nowUtc = overrides?.nowUtc ?? new Date();
    const responseBody = await updateDraftModality(registrationId, rawBody, {
      actor: authenticatedActor,
      registrationRepository,
      rateLimiter,
      correlationId,
      nowUtc,
      enforceRateLimit: false,
    });

    return { status: 200, body: responseBody, headers: baseHeaders };
  } catch (error) {
    return buildErrorResult(error, correlationId, baseHeaders);
  }
}

export async function executeSaveParticipantStepRoute(
  request: Request,
  registrationId: string,
  overrides?: RegistrationRuntimeOverrides,
): Promise<RegistrationRouteResult> {
  const correlationId = resolveCorrelationId(request.headers);
  const baseHeaders = buildBaseHeaders(correlationId);

  try {
    const allowedOrigin = overrides?.appUrl ?? getPublicEnv().NEXT_PUBLIC_APP_URL;
    assertSameOriginMutation(request, {
      allowedOrigin,
      appEnv: overrides?.appEnv,
    });

    const authenticatedActor = await resolveAuthenticatedNonAdminActor(request, overrides);
    const rateLimiter = overrides?.rateLimiter ?? getDefaultRegistrationRateLimiter();
    assertRegistrationWriteRateLimit(
      rateLimiter,
      hashRateLimitIdentifier(`registration-write:${authenticatedActor.userId}`),
    );

    const rawBody = await parseJsonPayload(request, false);
    const registrationRepository =
      overrides?.registrationRepository ?? createPgRegistrationRepository();
    const nowUtc = overrides?.nowUtc ?? new Date();
    const responseBody = await saveParticipantStep(registrationId, rawBody, {
      actor: authenticatedActor,
      registrationRepository,
      rateLimiter,
      correlationId,
      nowUtc,
      enforceRateLimit: false,
    });

    return { status: 200, body: responseBody, headers: baseHeaders };
  } catch (error) {
    return buildErrorResult(error, correlationId, baseHeaders);
  }
}

export async function executeSubmitReviewStepRoute(
  request: Request,
  registrationId: string,
  overrides?: RegistrationRuntimeOverrides,
): Promise<RegistrationRouteResult> {
  const correlationId = resolveCorrelationId(request.headers);
  const baseHeaders = buildBaseHeaders(correlationId);

  try {
    const allowedOrigin = overrides?.appUrl ?? getPublicEnv().NEXT_PUBLIC_APP_URL;
    assertSameOriginMutation(request, {
      allowedOrigin,
      appEnv: overrides?.appEnv,
    });

    const authenticatedActor = await resolveAuthenticatedNonAdminActor(request, overrides);
    const rateLimiter = overrides?.rateLimiter ?? getDefaultRegistrationRateLimiter();
    assertRegistrationWriteRateLimit(
      rateLimiter,
      hashRateLimitIdentifier(`registration-write:${authenticatedActor.userId}`),
    );

    const rawBody = await parseJsonPayload(request, false);
    const registrationRepository =
      overrides?.registrationRepository ?? createPgRegistrationRepository();
    const nowUtc = overrides?.nowUtc ?? new Date();
    const responseBody = await submitReviewAndConsentsStep(registrationId, rawBody, {
      actor: authenticatedActor,
      registrationRepository,
      rateLimiter,
      correlationId,
      nowUtc,
      enforceRateLimit: false,
    });

    return { status: 200, body: responseBody, headers: baseHeaders };
  } catch (error) {
    return buildErrorResult(error, correlationId, baseHeaders);
  }
}

export async function executeCancelRegistrationDraftRoute(
  request: Request,
  registrationId: string,
  overrides?: RegistrationRuntimeOverrides,
): Promise<RegistrationRouteResult> {
  const correlationId = resolveCorrelationId(request.headers);
  const baseHeaders = buildBaseHeaders(correlationId);

  try {
    const allowedOrigin = overrides?.appUrl ?? getPublicEnv().NEXT_PUBLIC_APP_URL;
    assertSameOriginMutation(request, {
      allowedOrigin,
      appEnv: overrides?.appEnv,
    });

    const authenticatedActor = await resolveAuthenticatedNonAdminActor(request, overrides);
    const rateLimiter = overrides?.rateLimiter ?? getDefaultRegistrationRateLimiter();
    assertRegistrationWriteRateLimit(
      rateLimiter,
      hashRateLimitIdentifier(`registration-write:${authenticatedActor.userId}`),
    );

    const rawBody = await parseJsonPayload(request, true);
    const registrationRepository =
      overrides?.registrationRepository ?? createPgRegistrationRepository();
    const nowUtc = overrides?.nowUtc ?? new Date();
    const responseBody = await cancelMyRegistrationDraft(registrationId, rawBody, {
      actor: authenticatedActor,
      registrationRepository,
      rateLimiter,
      correlationId,
      nowUtc,
      enforceRateLimit: false,
    });

    return { status: 200, body: responseBody, headers: baseHeaders };
  } catch (error) {
    return buildErrorResult(error, correlationId, baseHeaders);
  }
}
