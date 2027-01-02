import {
  CORRELATION_ID_ALIAS_HEADER,
  CORRELATION_ID_HEADER,
  emitStructuredLog,
  resolveCorrelationId,
} from "@/modules/audit-observability";
import {
  assertSameOriginMutation,
  getActorContextFromRequest,
  type ActorContext,
  type AuthRateLimiter,
  type AuthenticatedActorContext,
  type IdentityRuntimeOverrides,
} from "@/modules/identity";
import {
  assertProSpaceEligibleActor,
  createPgOrganizationRepository,
  OrganizationDomainError,
  type OrganizationRepository,
} from "@/modules/organization";
import { createOakErrorEnvelope, toOakErrorEnvelope } from "@/shared/contracts/http-errors";
import { getPublicEnv } from "@/shared/public-env";
import { listEventCommunications } from "./application/list-event-communications";
import { previewOrganizerBriefing } from "./application/preview-organizer-briefing";
import { retryBriefingBatch } from "./application/retry-briefing-batch";
import { sendOrganizerBriefing } from "./application/send-organizer-briefing";
import {
  BriefingDomainError,
  briefingMalformedRequestError,
  briefingUnsupportedMediaTypeError,
  briefingValidationError,
  type BriefingEmailClient,
  type BriefingOutboxRepository,
} from "./domain/briefing-outbox";
import type { ConfirmationEmailConfigResult } from "./domain/confirmation-outbox";
import {
  assertBriefingReadRateLimit,
  assertBriefingSendRateLimit,
  assertBriefingWriteRateLimit,
  getDefaultBriefingRateLimiter,
} from "./infrastructure/briefing-rate-limiter";
import { createPgBriefingOutboxRepository } from "./infrastructure/communication-outbox-repository";
import { createResendEmailClient } from "./infrastructure/resend-email-client";
import { resolveConfirmationEmailConfig } from "./infrastructure/resend-email-config";

export {
  dispatchConfirmationEmails,
  type DispatchConfirmationEmailsDependencies,
} from "./application/dispatch-confirmation-emails";
export {
  listEventCommunications,
  type ListEventCommunicationsDependencies,
} from "./application/list-event-communications";
export {
  previewOrganizerBriefing,
  type PreviewOrganizerBriefingDependencies,
} from "./application/preview-organizer-briefing";
export {
  dispatchClaimedBriefingRows,
  retryBriefingBatch,
  type DispatchBriefingRowsOptions,
  type RetryBriefingBatchDependencies,
} from "./application/retry-briefing-batch";
export {
  sendOrganizerBriefing,
  type SendOrganizerBriefingDependencies,
} from "./application/send-organizer-briefing";
export {
  BRIEFING_BODY_MAX_LENGTH,
  BRIEFING_BODY_MIN_LENGTH,
  BRIEFING_EMAIL_PROVIDER,
  BRIEFING_ENABLED_EVENT_STATUSES,
  BRIEFING_IDEMPOTENCY_KEY_MAX_LENGTH,
  BRIEFING_IDEMPOTENCY_KEY_MIN_LENGTH,
  BRIEFING_IDEMPOTENCY_KEY_REGEX,
  BRIEFING_LIST_DEFAULT_PAGE,
  BRIEFING_LIST_DEFAULT_PAGE_SIZE,
  BRIEFING_LIST_MAX_PAGE,
  BRIEFING_LIST_MAX_PAGE_SIZE,
  BRIEFING_MAX_MODALITY_IDS,
  BRIEFING_MAX_REGISTRATION_IDS,
  BRIEFING_NON_RETRYABLE_ERROR_CODES,
  BRIEFING_OUTBOX_DEFAULT_LEASE_SECONDS,
  BRIEFING_OUTBOX_MAX_ATTEMPTS,
  BRIEFING_PREVIEW_TTL_MINUTES,
  BRIEFING_PREVIEW_TTL_MS,
  BRIEFING_SHA256_HEX_REGEX,
  BRIEFING_SUBJECT_MAX_LENGTH,
  BRIEFING_SUBJECT_MIN_LENGTH,
  BRIEFING_TEMPLATE_VERSION,
  BriefingBatchIdParamSchema,
  BriefingBatchStatusResponseSchema,
  BriefingContractUtcTimestampSchema,
  BriefingDomainError,
  BriefingEventIdParamSchema,
  BriefingPreviewRequestSchema,
  BriefingPreviewResponseSchema,
  BriefingSendRequestSchema,
  EventCommunicationsListResponseSchema,
  EventCommunicationsQuerySchema,
  briefingConflictError,
  briefingEmailServiceUnavailableError,
  briefingEventDraftConflictError,
  briefingForbiddenError,
  briefingInvalidSelectionError,
  briefingMalformedRequestError,
  briefingNoRecipientsError,
  briefingNotFoundError,
  briefingOrganizationInactiveError,
  briefingRateLimitExceededError,
  briefingUnauthorizedError,
  briefingUnsupportedMediaTypeError,
  briefingValidationError,
  buildBriefingOutboxIdempotencyKey,
  buildBriefingPreviewDigestCanonicalJson,
  buildBriefingSelectionCanonicalJson,
  computeBriefingPreviewExpiresAtUtc,
  isRetryableBriefingFailureCode,
  isValidBriefingIdempotencyKeyHeader,
  normalizeSortedUniqueUuids,
  renderBriefingEmailEs,
  sanitizeBriefingBodyText,
  sanitizeBriefingSubject,
  type BriefingBatchStatusResponse,
  type BriefingCommitBatchResult,
  type BriefingDomainErrorOptions,
  type BriefingEmailClient,
  type BriefingFieldError,
  type BriefingOutboxRepository,
  type BriefingPreviewRequest,
  type BriefingPreviewResponse,
  type BriefingRecipientPair,
  type BriefingResolvedAudience,
  type BriefingSendRequest,
  type ClaimedBriefingOutboxRow,
  type EventCommunicationsListResponse,
  type EventCommunicationsQuery,
  type RenderBriefingEmailInput,
  type RenderedBriefingEmail,
  type SanitizeTextResult,
  type SendBriefingEmailRequest,
} from "./domain/briefing-outbox";
export {
  assertBriefingReadRateLimit,
  assertBriefingSendRateLimit,
  assertBriefingWriteRateLimit,
  BRIEFING_RATE_LIMIT_POLICIES,
  getDefaultBriefingRateLimiter,
} from "./infrastructure/briefing-rate-limiter";
export {
  CONFIRMATION_EMAIL_LOCALE,
  CONFIRMATION_EMAIL_PROVIDER,
  CONFIRMATION_EMAIL_TIMEOUT_MS,
  CONFIRMATION_IDEMPOTENCY_KEY_REGEX,
  CONFIRMATION_OUTBOX_DEFAULT_BATCH_LIMIT,
  CONFIRMATION_OUTBOX_DEFAULT_LEASE_SECONDS,
  CONFIRMATION_OUTBOX_MAX_ATTEMPTS,
  CONFIRMATION_RETRY_BACKOFF_SECONDS,
  CONFIRMATION_TEMPLATE_VERSION,
  CommunicationOutboxRecordSchema,
  CommunicationOutboxSafeTemplateDataSchema,
  ConfirmationEmailConfigError,
  DispatchItemOutcomeSchema,
  DispatchResultSchema,
  EnqueueConfirmationInputSchema,
  OUTBOX_ERROR_CODE_REGEX,
  OUTBOX_IDEMPOTENCY_KEY_REGEX,
  REGISTRATION_CODE_REGEX,
  buildConfirmationIdempotencyKey,
  buildMisRetosUrl,
  classifyEmailProviderError,
  computeRetryBackoffSeconds,
  escapeHtml,
  extractEmailAddress,
  formatEurMinorUnits,
  formatEventDateInTimezone,
  isValidEmailAddress,
  normalizeOutboxErrorCode,
  renderConfirmationEmailEs,
  validateAppBaseUrl,
  validateConfirmationEmailConfig,
  type ClaimPendingConfirmationsInput,
  type ClaimedConfirmationOutboxRow,
  type ClassifiedDispatchError,
  type CommunicationOutboxRecord,
  type CommunicationOutboxRepository,
  type ConfirmationEmailClient,
  type ConfirmationEmailConfigFailureReason,
  type ConfirmationEmailConfigResult,
  type ConfirmationEmailRawConfig,
  type DispatchItemOutcome,
  type DispatchResult,
  type EnqueueConfirmationInput,
  type MarkConfirmationFailedInput,
  type MarkConfirmationFailedResult,
  type MarkConfirmationSentInput,
  type MarkConfirmationSentResult,
  type RenderConfirmationEmailInput,
  type RenderedConfirmationEmail,
  type SendConfirmationEmailRequest,
  type SendConfirmationEmailResponse,
} from "./domain/confirmation-outbox";
export {
  createPgBriefingOutboxRepository,
  createPgCommunicationOutboxRepository,
} from "./infrastructure/communication-outbox-repository";
export {
  RESEND_MAX_RETRIES,
  createResendEmailClient,
  type CreateResendEmailClientOptions,
  type ResendEmailsSendResult,
  type ResendSdkLike,
} from "./infrastructure/resend-email-client";
export { resolveConfirmationEmailConfig } from "./infrastructure/resend-email-config";

const MAX_BRIEFING_BODY_BYTES = 65_536;

export interface BriefingRouteRuntimeOverrides {
  readonly actor?: ActorContext;
  readonly identityOverrides?: IdentityRuntimeOverrides;
  readonly organizationRepository?: OrganizationRepository;
  readonly briefingRepository?: BriefingOutboxRepository;
  readonly resolveConfig?: () => ConfirmationEmailConfigResult;
  readonly createEmailClient?: (apiKey: string) => BriefingEmailClient;
  readonly emailClient?: BriefingEmailClient;
  readonly isAllowedSyntheticEmail?: (email: string) => boolean;
  readonly rateLimiter?: AuthRateLimiter;
  readonly appUrl?: string;
  readonly appEnv?: string;
  readonly nowUtc?: Date;
}

export interface BriefingRouteResult {
  readonly status: number;
  readonly body: unknown;
  readonly headers: Record<string, string>;
}

function buildBriefingBaseHeaders(correlationId: string): Record<string, string> {
  return {
    "Cache-Control": "no-store",
    Vary: "Cookie",
    [CORRELATION_ID_HEADER]: correlationId,
    [CORRELATION_ID_ALIAS_HEADER]: correlationId,
  };
}

function mapBriefingRouteError(
  error: unknown,
  correlationId: string,
): {
  readonly httpStatus: number;
  readonly envelope: ReturnType<typeof createOakErrorEnvelope>;
  readonly retryAfterSeconds?: number;
} {
  if (error instanceof BriefingDomainError || error instanceof OrganizationDomainError) {
    return {
      httpStatus: error.httpStatus,
      envelope: createOakErrorEnvelope({
        code: error.code,
        httpStatus: error.httpStatus,
        messageKey: error.messageKey,
        userMessageEs: error.userMessageEs,
        correlationId,
        fieldErrors: error.fieldErrors,
      }),
      retryAfterSeconds: error.retryAfterSeconds,
    };
  }
  return toOakErrorEnvelope(error, correlationId);
}

function buildBriefingErrorResult(
  error: unknown,
  correlationId: string,
  baseHeaders: Record<string, string>,
): BriefingRouteResult {
  const mapped = mapBriefingRouteError(error, correlationId);
  if (mapped.httpStatus >= 500) {
    emitStructuredLog({
      level: "error",
      event: "communications.briefing.route_error",
      correlationId,
      metadataSafe: {
        statusCode: mapped.httpStatus,
        code: mapped.envelope.code,
        piiIncluded: false,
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

async function resolveBriefingActor(
  request: Request,
  overrides?: BriefingRouteRuntimeOverrides,
): Promise<AuthenticatedActorContext> {
  const actor =
    overrides?.actor ?? (await getActorContextFromRequest(request, overrides?.identityOverrides));
  return assertProSpaceEligibleActor(actor);
}

async function parseBriefingJsonBody(request: Request): Promise<unknown> {
  const rawContentType = request.headers.get("content-type") ?? "";
  const mediaType = rawContentType.split(";")[0]?.trim().toLowerCase() ?? "";
  if (mediaType !== "" && mediaType !== "application/json" && mediaType !== "text/plain") {
    throw briefingUnsupportedMediaTypeError();
  }

  const declaredLength = request.headers.get("content-length");
  if (declaredLength !== null) {
    const parsedLength = Number(declaredLength.trim());
    if (!Number.isNaN(parsedLength) && parsedLength > MAX_BRIEFING_BODY_BYTES) {
      throw briefingMalformedRequestError();
    }
  }

  let rawText: string;
  try {
    rawText = await request.text();
  } catch {
    throw briefingMalformedRequestError();
  }

  if (Buffer.byteLength(rawText, "utf8") > MAX_BRIEFING_BODY_BYTES || rawText.trim().length === 0) {
    throw briefingMalformedRequestError();
  }

  try {
    return JSON.parse(rawText) as unknown;
  } catch {
    throw briefingMalformedRequestError();
  }
}

function extractBriefingListQuery(requestUrl: string): Record<string, string> {
  const url = new URL(requestUrl);
  const query: Record<string, string> = {};
  const seenKeys = new Set<string>();

  for (const [key, value] of url.searchParams.entries()) {
    if (key === "__proto__" || key === "constructor" || key === "prototype") {
      throw briefingMalformedRequestError();
    }
    if (seenKeys.has(key)) {
      throw briefingValidationError([
        {
          field: key.slice(0, 80),
          code: "DUPLICATE_QUERY_PARAM",
          messageKey: "oak.errors.fields.duplicateQueryParam",
          userMessageEs: "No repitas el mismo parámetro de consulta.",
        },
      ]);
    }
    seenKeys.add(key);
    Object.defineProperty(query, key, {
      value,
      enumerable: true,
      configurable: true,
      writable: true,
    });
  }

  return query;
}

export async function executeListEventCommunicationsRoute(
  request: Request,
  eventId: string,
  overrides?: BriefingRouteRuntimeOverrides,
): Promise<BriefingRouteResult> {
  const correlationId = resolveCorrelationId(request.headers);
  const baseHeaders = buildBriefingBaseHeaders(correlationId);

  try {
    const actor = await resolveBriefingActor(request, overrides);
    const rateLimiter = overrides?.rateLimiter ?? getDefaultBriefingRateLimiter();
    assertBriefingReadRateLimit(rateLimiter, actor.userId);

    const rawQuery = extractBriefingListQuery(request.url);
    const briefingRepository = overrides?.briefingRepository ?? createPgBriefingOutboxRepository();

    const responseBody = await listEventCommunications(eventId, rawQuery, {
      actor,
      briefingRepository,
      rateLimiter,
      correlationId,
      enforceRateLimit: false,
    });

    return { status: 200, body: responseBody, headers: baseHeaders };
  } catch (error) {
    return buildBriefingErrorResult(error, correlationId, baseHeaders);
  }
}

export async function executePreviewOrganizerBriefingRoute(
  request: Request,
  eventId: string,
  overrides?: BriefingRouteRuntimeOverrides,
): Promise<BriefingRouteResult> {
  const correlationId = resolveCorrelationId(request.headers);
  const baseHeaders = buildBriefingBaseHeaders(correlationId);

  try {
    const allowedOrigin = overrides?.appUrl ?? getPublicEnv().NEXT_PUBLIC_APP_URL;
    assertSameOriginMutation(request, {
      allowedOrigin,
      appEnv: overrides?.appEnv,
    });

    const actor = await resolveBriefingActor(request, overrides);
    const rateLimiter = overrides?.rateLimiter ?? getDefaultBriefingRateLimiter();
    assertBriefingWriteRateLimit(rateLimiter, actor.userId);

    const rawBody = await parseBriefingJsonBody(request);
    const organizationRepository =
      overrides?.organizationRepository ?? createPgOrganizationRepository();
    const briefingRepository = overrides?.briefingRepository ?? createPgBriefingOutboxRepository();
    const nowUtc = overrides?.nowUtc ?? new Date();

    const responseBody = await previewOrganizerBriefing(eventId, rawBody, {
      actor,
      organizationRepository,
      briefingRepository,
      rateLimiter,
      correlationId,
      nowUtc,
      enforceRateLimit: false,
    });

    return { status: 200, body: responseBody, headers: baseHeaders };
  } catch (error) {
    return buildBriefingErrorResult(error, correlationId, baseHeaders);
  }
}

export async function executeSendOrganizerBriefingRoute(
  request: Request,
  eventId: string,
  overrides?: BriefingRouteRuntimeOverrides,
): Promise<BriefingRouteResult> {
  const correlationId = resolveCorrelationId(request.headers);
  const baseHeaders = buildBriefingBaseHeaders(correlationId);

  try {
    const allowedOrigin = overrides?.appUrl ?? getPublicEnv().NEXT_PUBLIC_APP_URL;
    assertSameOriginMutation(request, {
      allowedOrigin,
      appEnv: overrides?.appEnv,
    });

    const actor = await resolveBriefingActor(request, overrides);
    const rateLimiter = overrides?.rateLimiter ?? getDefaultBriefingRateLimiter();
    assertBriefingSendRateLimit(rateLimiter, actor.userId);

    const rawBody = await parseBriefingJsonBody(request);
    const idempotencyKey = request.headers.get("idempotency-key");
    const organizationRepository =
      overrides?.organizationRepository ?? createPgOrganizationRepository();
    const briefingRepository = overrides?.briefingRepository ?? createPgBriefingOutboxRepository();
    const resolveConfig = overrides?.resolveConfig ?? (() => resolveConfirmationEmailConfig());
    const createEmailClient =
      overrides?.createEmailClient ?? ((apiKey: string) => createResendEmailClient({ apiKey }));
    const nowUtc = overrides?.nowUtc ?? new Date();

    const responseBody = await sendOrganizerBriefing(eventId, rawBody, {
      actor,
      organizationRepository,
      briefingRepository,
      idempotencyKey,
      resolveConfig,
      createEmailClient,
      emailClient: overrides?.emailClient,
      isAllowedSyntheticEmail: overrides?.isAllowedSyntheticEmail,
      rateLimiter,
      correlationId,
      nowUtc,
      enforceRateLimit: false,
    });

    return { status: 202, body: responseBody, headers: baseHeaders };
  } catch (error) {
    return buildBriefingErrorResult(error, correlationId, baseHeaders);
  }
}

export async function executeRetryBriefingBatchRoute(
  request: Request,
  eventId: string,
  batchId: string,
  overrides?: BriefingRouteRuntimeOverrides,
): Promise<BriefingRouteResult> {
  const correlationId = resolveCorrelationId(request.headers);
  const baseHeaders = buildBriefingBaseHeaders(correlationId);

  try {
    const allowedOrigin = overrides?.appUrl ?? getPublicEnv().NEXT_PUBLIC_APP_URL;
    assertSameOriginMutation(request, {
      allowedOrigin,
      appEnv: overrides?.appEnv,
    });

    const actor = await resolveBriefingActor(request, overrides);
    const rateLimiter = overrides?.rateLimiter ?? getDefaultBriefingRateLimiter();
    assertBriefingSendRateLimit(rateLimiter, actor.userId);

    const briefingRepository = overrides?.briefingRepository ?? createPgBriefingOutboxRepository();
    const resolveConfig = overrides?.resolveConfig ?? (() => resolveConfirmationEmailConfig());
    const createEmailClient =
      overrides?.createEmailClient ?? ((apiKey: string) => createResendEmailClient({ apiKey }));
    const nowUtc = overrides?.nowUtc ?? new Date();

    const responseBody = await retryBriefingBatch(eventId, batchId, {
      actor,
      briefingRepository,
      resolveConfig,
      createEmailClient,
      emailClient: overrides?.emailClient,
      isAllowedSyntheticEmail: overrides?.isAllowedSyntheticEmail,
      rateLimiter,
      correlationId,
      nowUtc,
      enforceRateLimit: false,
    });

    return { status: 200, body: responseBody, headers: baseHeaders };
  } catch (error) {
    return buildBriefingErrorResult(error, correlationId, baseHeaders);
  }
}
