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
import {
  cancelEvent,
  closeEventRegistrations,
  createEventDraft,
  getOrganizerEventDetail,
  getOrganizerEventPublicPreview,
  listOrganizationEvents,
  publishEvent,
  unpublishEvent,
  updateEventDraftOrEditableFields,
} from "./application/organizer-events-service";
import { exportParticipantsCsv } from "./application/export-participants-csv";
import {
  getEventAnalytics,
  getOrganizerWorkspaceSummary,
} from "./application/organizer-analytics-service";
import { listEventParticipants } from "./application/organizer-participants-service";
import {
  OrganizerOpsDomainError,
  organizerOpsMalformedRequestError,
  organizerOpsUnsupportedMediaTypeError,
  organizerOpsValidationError,
} from "./domain/organizer-ops-errors";
import {
  assertOrganizerEventsReadRateLimit,
  assertOrganizerEventsWriteRateLimit,
  getDefaultOrganizerEventsRateLimiter,
} from "./infrastructure/organizer-events-rate-limiter";
import {
  createPgOrganizerAnalyticsRepository,
  type OrganizerAnalyticsRepository,
} from "./infrastructure/organizer-analytics-repository";
import {
  createPgOrganizerEventsRepository,
  type OrganizerEventLifecycleRepository,
  type OrganizerEventsRepository,
} from "./infrastructure/organizer-events-repository";
import {
  createPgOrganizerParticipantsRepository,
  type OrganizerParticipantsRepository,
} from "./infrastructure/organizer-participants-repository";
import {
  createPgParticipantsCsvRepository,
  type ParticipantsCsvRepository,
} from "./infrastructure/participants-csv-repository";

export {
  assertPatchPayloadDoesNotMutateStatus,
  buildEventPreviewFromProjection,
  canonicalizeMadridMunicipality,
  collectPatchedFieldKeys,
  computePriceTierTotalCents,
  CURRENCY_EUR,
  evaluatePublishChecklist,
  EVENT_TIMEZONE,
  hasDisallowedMultilineControlChars,
  hasSingleLineControlOrHtmlChars,
  isPlainJsonObject,
  PG_INT32_MAX,
  PRO_EVENTS_DEFAULT_PAGE,
  PRO_EVENTS_DEFAULT_PAGE_SIZE,
  PRO_EVENTS_MAX_PAGE,
  PRO_EVENTS_MAX_PAGE_SIZE,
  REGION_MADRID,
  resolveEffectivePublicContactEmail,
  toNullableTrimmedText,
  validateEventScheduleWindow,
  type EventEditableFieldPatchFlags,
  type OrganizerEventPreviewProjectionInput,
  type PublishChecklistEvaluationInput,
  type PublishChecklistMediaInput,
  type PublishChecklistModalityInput,
  type PublishChecklistPriceTierInput,
  type PublishChecklistResult,
} from "./domain/organizer-events";
export {
  assertEventCanUnpublish,
  assertEventLifecycleTransition,
  buildCancelEventAuditMetadata,
  buildLifecycleTransitionAuditMetadata,
  isTerminalEventStatus,
  type CancelEventAuditMetadataInput,
  type EventLifecycleAuditAction,
  type EventLifecycleTargetStatus,
  type UnpublishModalityGuardInput,
} from "./domain/event-lifecycle";
export {
  planModalitiesAndTiersSync,
  requireValidPriceTierTotalCents,
  type ExistingModalityState,
  type ExistingPriceTierState,
  type ModalitiesSyncPlan,
  type PlannedModalityCreate,
  type PlannedModalityUpdate,
  type PlannedPriceTierCreate,
  type PlannedPriceTierUpdate,
  type PlanModalitiesSyncInput,
} from "./domain/modalities-sync";
export {
  eventCancelReasonRequiredError,
  eventEditIncompatibleWithRegistrationsError,
  eventInvalidStateTransitionError,
  eventModalityNotFoundError,
  eventModalityOrTierConflictError,
  eventNotFoundError,
  eventOrganizationInactiveError,
  eventOrganizationMissingContactEmailError,
  eventPriceTierNotFoundError,
  eventPublishChecklistIncompleteError,
  eventSlugConflictError,
  eventStatusMutationRequiresTransitionCommandError,
  eventTerminalStateEditConflictError,
  eventTerminalStateImmutableError,
  eventUnpublishHasActiveOrConfirmedRegistrationsError,
  OrganizerOpsDomainError,
  organizerOpsMalformedRequestError,
  organizerOpsRateLimitExceededError,
  organizerOpsUnsupportedMediaTypeError,
  organizerOpsValidationError,
  type OrganizerOpsDomainErrorOptions,
  type OrganizerOpsFieldError,
} from "./domain/organizer-ops-errors";
export {
  cancelEvent,
  closeEventRegistrations,
  createEventDraft,
  getOrganizerEventDetail,
  getOrganizerEventPublicPreview,
  listOrganizationEvents,
  parseCancelEventRequest,
  publishEvent,
  unpublishEvent,
  updateEventDraftOrEditableFields,
  type OrganizerEventLifecycleDependencies,
  type OrganizerEventsBaseDependencies,
  type OrganizerEventsReadWithNowDependencies,
  type OrganizerEventsWriteDependencies,
} from "./application/organizer-events-service";
export {
  assertOrganizerEventsReadRateLimit,
  assertOrganizerEventsWriteRateLimit,
  assertOrganizerParticipantsCsvExportRateLimit,
  getDefaultOrganizerEventsRateLimiter,
  ORGANIZER_EVENTS_RATE_LIMIT_POLICIES,
} from "./infrastructure/organizer-events-rate-limiter";
export {
  createPgOrganizerEventsRepository,
  type CancelEventRepoInput,
  type CreateEventDraftRepoInput,
  type EventLifecycleTransitionRepoInput,
  type EventOwnershipLookupResult,
  type FindEventOwnershipInput,
  type GetOrganizerEventDetailRepoInput,
  type GetOrganizerEventPreviewRepoInput,
  type ListOrganizationEventsRepoInput,
  type OrganizerEventLifecycleRepository,
  type OrganizerEventsRepository,
  type UpdateEventEditableFieldsRepoInput,
} from "./infrastructure/organizer-events-repository";
export {
  buildOrganizerParticipantsListResponse,
  EventParticipantsQuerySchema,
  OrganizerParticipantRowDtoSchema,
  OrganizerParticipantsListResponseSchema,
  PARTICIPANT_ROSTER_STATUSES,
  ParticipantEventIdParamSchema,
  ParticipantRosterStatusSchema,
  type EventParticipantsQuery,
  type OrganizerParticipantRowDto,
  type OrganizerParticipantRowInput,
  type OrganizerParticipantsListResponse,
  type ParticipantRosterStatus,
} from "./domain/organizer-participants";
export {
  listEventParticipants,
  type OrganizerParticipantsDependencies,
} from "./application/organizer-participants-service";
export {
  createPgOrganizerParticipantsRepository,
  type ListEventParticipantsRepoInput,
  type OrganizerParticipantsRepository,
} from "./infrastructure/organizer-participants-repository";
export {
  ANONYMIZED_FULL_NAME,
  buildCsvContentDisposition,
  buildParticipantsCsvExportAuditMetadata,
  createParticipantsCsvReadableStream,
  CSV_CRLF,
  CSV_EXPORT_EVENT_TIMEZONE,
  CSV_EXPORT_FORMAT,
  CSV_EXPORT_HEADERS,
  CSV_EXPORT_STREAM_BATCH_SIZE,
  CSV_FILENAME_FALLBACK_SLUG,
  CSV_FILENAME_MAX_SLUG_LENGTH,
  CsvExportEventIdParamSchema,
  csvExportLimitExceededError,
  escapeRfc4180Field,
  formatCsvCell,
  formatCsvHeaderRow,
  formatCsvRow,
  formatNonNegativeCentsForCsv,
  formatUtcOffsetMinutes,
  formatUtcToMadridIso,
  MAX_CSV_EXPORT_ROWS,
  neutralizeCsvFormulaCell,
  ParticipantsCsvExportQuerySchema,
  projectParticipantCsvRow,
  sanitizeCsvExportSlug,
  type ParticipantCsvCells,
  type ParticipantCsvDbInput,
  type ParticipantsCsvExportAuditMetadata,
  type ParticipantsCsvExportAuditMetadataInput,
  type ParticipantsCsvExportQuery,
} from "./domain/participants-csv";
export {
  exportParticipantsCsv,
  type ExportParticipantsCsvDependencies,
  type ExportParticipantsCsvResult,
} from "./application/export-participants-csv";
export {
  createPgParticipantsCsvRepository,
  insertParticipantsExportAuditLog,
  type ExportEventParticipantsCsvRepoInput,
  type ExportEventParticipantsCsvRepoOutput,
  type InsertParticipantsExportAuditLogInput,
  type ParticipantsCsvRepository,
} from "./infrastructure/participants-csv-repository";
export {
  analyticsEventHasNoCapacityError,
  AnalyticsEventIdParamSchema,
  analyticsNumericOverflowError,
  AnalyticsOrganizationIdParamSchema,
  buildEventAnalyticsResponse,
  buildOrganizerWorkspaceSummaryResponse,
  computeOccupancyPercentage,
  EventAnalyticsQuerySchema,
  EventAnalyticsResponseSchema,
  OrganizerSummaryQuerySchema,
  OrganizerWorkspaceSummaryResponseSchema,
  parsePgNonNegativeSafeInt,
  TEST_MODE_NOTICE_ES,
  type EventAnalyticsInput,
  type EventAnalyticsQuery,
  type EventAnalyticsResponse,
  type OrganizerSummaryQuery,
  type OrganizerWorkspaceSummaryInput,
  type OrganizerWorkspaceSummaryResponse,
} from "./domain/organizer-analytics";
export {
  getEventAnalytics,
  getOrganizerWorkspaceSummary,
  type OrganizerEventAnalyticsDependencies,
  type OrganizerSummaryDependencies,
} from "./application/organizer-analytics-service";
export {
  createPgOrganizerAnalyticsRepository,
  type EventAnalyticsRepoResult,
  type GetEventAnalyticsRepoInput,
  type GetOrganizerWorkspaceSummaryRepoInput,
  type OrganizerAnalyticsRepository,
} from "./infrastructure/organizer-analytics-repository";

const MAX_EVENT_BODY_BYTES = 65_536;

export interface OrganizerOpsRuntimeOverrides {
  readonly actor?: ActorContext;
  readonly identityOverrides?: IdentityRuntimeOverrides;
  readonly organizationRepository?: OrganizationRepository;
  readonly organizerEventsRepository?: OrganizerEventsRepository;
  readonly organizerEventLifecycleRepository?: OrganizerEventLifecycleRepository;
  readonly organizerParticipantsRepository?: OrganizerParticipantsRepository;
  readonly participantsCsvRepository?: ParticipantsCsvRepository;
  readonly organizerAnalyticsRepository?: OrganizerAnalyticsRepository;
  readonly rateLimiter?: AuthRateLimiter;
  readonly appUrl?: string;
  readonly appEnv?: string;
  readonly nowUtc?: Date;
}

export type OrganizerOpsCsvRouteResult =
  | {
      readonly kind: "csv";
      readonly status: 200;
      readonly stream: ReadableStream<Uint8Array>;
      readonly headers: Record<string, string>;
    }
  | {
      readonly kind: "error";
      readonly status: number;
      readonly body: unknown;
      readonly headers: Record<string, string>;
    };

export interface OrganizerOpsRouteResult {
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

function mapOrganizerOpsError(
  error: unknown,
  correlationId: string,
): {
  readonly httpStatus: number;
  readonly envelope: ReturnType<typeof createOakErrorEnvelope>;
  readonly retryAfterSeconds?: number;
} {
  if (error instanceof OrganizerOpsDomainError || error instanceof OrganizationDomainError) {
    const envelope = createOakErrorEnvelope({
      code: error.code,
      httpStatus: error.httpStatus,
      messageKey: error.messageKey,
      userMessageEs: error.userMessageEs,
      correlationId,
      fieldErrors: error.fieldErrors,
      missingChecklistItems:
        error instanceof OrganizerOpsDomainError ? error.missingChecklistItems : undefined,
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
): OrganizerOpsRouteResult {
  const mapped = mapOrganizerOpsError(error, correlationId);
  if (mapped.httpStatus >= 500) {
    emitStructuredLog({
      level: "error",
      event: "organizer_ops.route.internal_error",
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

async function resolveProActor(
  request: Request,
  overrides?: OrganizerOpsRuntimeOverrides,
): Promise<AuthenticatedActorContext> {
  const actor =
    overrides?.actor ?? (await getActorContextFromRequest(request, overrides?.identityOverrides));
  return assertProSpaceEligibleActor(actor);
}

async function parseJsonRequestBody(request: Request): Promise<unknown> {
  const rawContentType = request.headers.get("content-type") ?? "";
  const mediaType = rawContentType.split(";")[0]?.trim().toLowerCase() ?? "";
  if (mediaType !== "" && mediaType !== "application/json" && mediaType !== "text/plain") {
    throw organizerOpsUnsupportedMediaTypeError();
  }

  const declaredLength = request.headers.get("content-length");
  if (declaredLength !== null) {
    const parsedLength = Number(declaredLength.trim());
    if (!Number.isNaN(parsedLength) && parsedLength > MAX_EVENT_BODY_BYTES) {
      throw organizerOpsMalformedRequestError();
    }
  }

  let rawText: string;
  try {
    rawText = await request.text();
  } catch {
    throw organizerOpsMalformedRequestError();
  }

  if (Buffer.byteLength(rawText, "utf8") > MAX_EVENT_BODY_BYTES || rawText.trim().length === 0) {
    throw organizerOpsMalformedRequestError();
  }

  try {
    return JSON.parse(rawText) as unknown;
  } catch {
    throw organizerOpsMalformedRequestError();
  }
}

function extractListQueryObject(requestUrl: string): Record<string, string> {
  const url = new URL(requestUrl);
  const query: Record<string, string> = {};
  const seenKeys = new Set<string>();

  for (const [key, value] of url.searchParams.entries()) {
    if (key === "__proto__" || key === "constructor" || key === "prototype") {
      throw organizerOpsMalformedRequestError();
    }
    if (seenKeys.has(key)) {
      throw organizerOpsValidationError([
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

export async function executeListOrganizationEventsRoute(
  request: Request,
  organizationId: string,
  overrides?: OrganizerOpsRuntimeOverrides,
): Promise<OrganizerOpsRouteResult> {
  const correlationId = resolveCorrelationId(request.headers);
  const baseHeaders = buildBaseHeaders(correlationId);

  try {
    const actor = await resolveProActor(request, overrides);
    const rateLimiter = overrides?.rateLimiter ?? getDefaultOrganizerEventsRateLimiter();
    assertOrganizerEventsReadRateLimit(rateLimiter, actor.userId);

    const rawQuery = extractListQueryObject(request.url);
    const organizationRepository =
      overrides?.organizationRepository ?? createPgOrganizationRepository();
    const organizerEventsRepository =
      overrides?.organizerEventsRepository ?? createPgOrganizerEventsRepository();

    const responseBody = await listOrganizationEvents(organizationId, rawQuery, {
      actor,
      organizationRepository,
      organizerEventsRepository,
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

export async function executeCreateEventDraftRoute(
  request: Request,
  organizationId: string,
  overrides?: OrganizerOpsRuntimeOverrides,
): Promise<OrganizerOpsRouteResult> {
  const correlationId = resolveCorrelationId(request.headers);
  const baseHeaders = buildBaseHeaders(correlationId);

  try {
    const allowedOrigin = overrides?.appUrl ?? getPublicEnv().NEXT_PUBLIC_APP_URL;
    assertSameOriginMutation(request, {
      allowedOrigin,
      appEnv: overrides?.appEnv,
    });

    const actor = await resolveProActor(request, overrides);
    const rateLimiter = overrides?.rateLimiter ?? getDefaultOrganizerEventsRateLimiter();
    assertOrganizerEventsWriteRateLimit(rateLimiter, actor.userId);

    const rawBody = await parseJsonRequestBody(request);
    const organizationRepository =
      overrides?.organizationRepository ?? createPgOrganizationRepository();
    const organizerEventsRepository =
      overrides?.organizerEventsRepository ?? createPgOrganizerEventsRepository();
    const nowUtc = overrides?.nowUtc ?? new Date();

    const responseBody = await createEventDraft(organizationId, rawBody, {
      actor,
      organizationRepository,
      organizerEventsRepository,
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

export async function executeGetOrganizerEventDetailRoute(
  request: Request,
  eventId: string,
  overrides?: OrganizerOpsRuntimeOverrides,
): Promise<OrganizerOpsRouteResult> {
  const correlationId = resolveCorrelationId(request.headers);
  const baseHeaders = buildBaseHeaders(correlationId);

  try {
    const actor = await resolveProActor(request, overrides);
    const rateLimiter = overrides?.rateLimiter ?? getDefaultOrganizerEventsRateLimiter();
    assertOrganizerEventsReadRateLimit(rateLimiter, actor.userId);

    const organizationRepository =
      overrides?.organizationRepository ?? createPgOrganizationRepository();
    const organizerEventsRepository =
      overrides?.organizerEventsRepository ?? createPgOrganizerEventsRepository();
    const nowUtc = overrides?.nowUtc ?? new Date();

    const responseBody = await getOrganizerEventDetail(eventId, {
      actor,
      organizationRepository,
      organizerEventsRepository,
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

export async function executeUpdateEventDraftRoute(
  request: Request,
  eventId: string,
  overrides?: OrganizerOpsRuntimeOverrides,
): Promise<OrganizerOpsRouteResult> {
  const correlationId = resolveCorrelationId(request.headers);
  const baseHeaders = buildBaseHeaders(correlationId);

  try {
    const allowedOrigin = overrides?.appUrl ?? getPublicEnv().NEXT_PUBLIC_APP_URL;
    assertSameOriginMutation(request, {
      allowedOrigin,
      appEnv: overrides?.appEnv,
    });

    const actor = await resolveProActor(request, overrides);
    const rateLimiter = overrides?.rateLimiter ?? getDefaultOrganizerEventsRateLimiter();
    assertOrganizerEventsWriteRateLimit(rateLimiter, actor.userId);

    const rawBody = await parseJsonRequestBody(request);
    const organizationRepository =
      overrides?.organizationRepository ?? createPgOrganizationRepository();
    const organizerEventsRepository =
      overrides?.organizerEventsRepository ?? createPgOrganizerEventsRepository();
    const nowUtc = overrides?.nowUtc ?? new Date();

    const responseBody = await updateEventDraftOrEditableFields(eventId, rawBody, {
      actor,
      organizationRepository,
      organizerEventsRepository,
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

export async function executeGetOrganizerEventPreviewRoute(
  request: Request,
  eventId: string,
  overrides?: OrganizerOpsRuntimeOverrides,
): Promise<OrganizerOpsRouteResult> {
  const correlationId = resolveCorrelationId(request.headers);
  const baseHeaders = buildBaseHeaders(correlationId);

  try {
    const actor = await resolveProActor(request, overrides);
    const rateLimiter = overrides?.rateLimiter ?? getDefaultOrganizerEventsRateLimiter();
    assertOrganizerEventsReadRateLimit(rateLimiter, actor.userId);

    const organizationRepository =
      overrides?.organizationRepository ?? createPgOrganizationRepository();
    const organizerEventsRepository =
      overrides?.organizerEventsRepository ?? createPgOrganizerEventsRepository();
    const nowUtc = overrides?.nowUtc ?? new Date();

    const responseBody = await getOrganizerEventPublicPreview(eventId, {
      actor,
      organizationRepository,
      organizerEventsRepository,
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

function resolveLifecycleDependencies(overrides?: OrganizerOpsRuntimeOverrides): {
  readonly organizationRepository: OrganizationRepository;
  readonly organizerEventsRepository: OrganizerEventsRepository;
  readonly organizerEventLifecycleRepository: OrganizerEventLifecycleRepository;
} {
  const organizationRepository =
    overrides?.organizationRepository ?? createPgOrganizationRepository();
  const defaultPgRepo =
    !overrides?.organizerEventsRepository || !overrides?.organizerEventLifecycleRepository
      ? createPgOrganizerEventsRepository()
      : undefined;
  return {
    organizationRepository,
    organizerEventsRepository: overrides?.organizerEventsRepository ?? defaultPgRepo!,
    organizerEventLifecycleRepository:
      overrides?.organizerEventLifecycleRepository ?? defaultPgRepo!,
  };
}

export async function executePublishEventRoute(
  request: Request,
  eventId: string,
  overrides?: OrganizerOpsRuntimeOverrides,
): Promise<OrganizerOpsRouteResult> {
  const correlationId = resolveCorrelationId(request.headers);
  const baseHeaders = buildBaseHeaders(correlationId);

  try {
    const allowedOrigin = overrides?.appUrl ?? getPublicEnv().NEXT_PUBLIC_APP_URL;
    assertSameOriginMutation(request, {
      allowedOrigin,
      appEnv: overrides?.appEnv,
    });

    const actor = await resolveProActor(request, overrides);
    const rateLimiter = overrides?.rateLimiter ?? getDefaultOrganizerEventsRateLimiter();
    assertOrganizerEventsWriteRateLimit(rateLimiter, actor.userId);

    const { organizationRepository, organizerEventsRepository, organizerEventLifecycleRepository } =
      resolveLifecycleDependencies(overrides);
    const nowUtc = overrides?.nowUtc ?? new Date();

    const responseBody = await publishEvent(eventId, {
      actor,
      organizationRepository,
      organizerEventsRepository,
      organizerEventLifecycleRepository,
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

export async function executeUnpublishEventRoute(
  request: Request,
  eventId: string,
  overrides?: OrganizerOpsRuntimeOverrides,
): Promise<OrganizerOpsRouteResult> {
  const correlationId = resolveCorrelationId(request.headers);
  const baseHeaders = buildBaseHeaders(correlationId);

  try {
    const allowedOrigin = overrides?.appUrl ?? getPublicEnv().NEXT_PUBLIC_APP_URL;
    assertSameOriginMutation(request, {
      allowedOrigin,
      appEnv: overrides?.appEnv,
    });

    const actor = await resolveProActor(request, overrides);
    const rateLimiter = overrides?.rateLimiter ?? getDefaultOrganizerEventsRateLimiter();
    assertOrganizerEventsWriteRateLimit(rateLimiter, actor.userId);

    const { organizationRepository, organizerEventsRepository, organizerEventLifecycleRepository } =
      resolveLifecycleDependencies(overrides);
    const nowUtc = overrides?.nowUtc ?? new Date();

    const responseBody = await unpublishEvent(eventId, {
      actor,
      organizationRepository,
      organizerEventsRepository,
      organizerEventLifecycleRepository,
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

export async function executeCloseEventRegistrationsRoute(
  request: Request,
  eventId: string,
  overrides?: OrganizerOpsRuntimeOverrides,
): Promise<OrganizerOpsRouteResult> {
  const correlationId = resolveCorrelationId(request.headers);
  const baseHeaders = buildBaseHeaders(correlationId);

  try {
    const allowedOrigin = overrides?.appUrl ?? getPublicEnv().NEXT_PUBLIC_APP_URL;
    assertSameOriginMutation(request, {
      allowedOrigin,
      appEnv: overrides?.appEnv,
    });

    const actor = await resolveProActor(request, overrides);
    const rateLimiter = overrides?.rateLimiter ?? getDefaultOrganizerEventsRateLimiter();
    assertOrganizerEventsWriteRateLimit(rateLimiter, actor.userId);

    const { organizationRepository, organizerEventsRepository, organizerEventLifecycleRepository } =
      resolveLifecycleDependencies(overrides);
    const nowUtc = overrides?.nowUtc ?? new Date();

    const responseBody = await closeEventRegistrations(eventId, {
      actor,
      organizationRepository,
      organizerEventsRepository,
      organizerEventLifecycleRepository,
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

export async function executeCancelEventRoute(
  request: Request,
  eventId: string,
  overrides?: OrganizerOpsRuntimeOverrides,
): Promise<OrganizerOpsRouteResult> {
  const correlationId = resolveCorrelationId(request.headers);
  const baseHeaders = buildBaseHeaders(correlationId);

  try {
    const allowedOrigin = overrides?.appUrl ?? getPublicEnv().NEXT_PUBLIC_APP_URL;
    assertSameOriginMutation(request, {
      allowedOrigin,
      appEnv: overrides?.appEnv,
    });

    const actor = await resolveProActor(request, overrides);
    const rateLimiter = overrides?.rateLimiter ?? getDefaultOrganizerEventsRateLimiter();
    assertOrganizerEventsWriteRateLimit(rateLimiter, actor.userId);

    const rawBody = await parseJsonRequestBody(request);
    const { organizationRepository, organizerEventsRepository, organizerEventLifecycleRepository } =
      resolveLifecycleDependencies(overrides);
    const nowUtc = overrides?.nowUtc ?? new Date();

    const responseBody = await cancelEvent(eventId, rawBody, {
      actor,
      organizationRepository,
      organizerEventsRepository,
      organizerEventLifecycleRepository,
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

export async function executeListEventParticipantsRoute(
  request: Request,
  eventId: string,
  overrides?: OrganizerOpsRuntimeOverrides,
): Promise<OrganizerOpsRouteResult> {
  const correlationId = resolveCorrelationId(request.headers);
  const baseHeaders = buildBaseHeaders(correlationId);

  try {
    const actor = await resolveProActor(request, overrides);
    const rateLimiter = overrides?.rateLimiter ?? getDefaultOrganizerEventsRateLimiter();
    assertOrganizerEventsReadRateLimit(rateLimiter, actor.userId);

    const rawQuery = extractListQueryObject(request.url);
    const organizationRepository =
      overrides?.organizationRepository ?? createPgOrganizationRepository();
    const organizerEventsRepository =
      overrides?.organizerEventsRepository ?? createPgOrganizerEventsRepository();
    const organizerParticipantsRepository =
      overrides?.organizerParticipantsRepository ?? createPgOrganizerParticipantsRepository();

    const responseBody = await listEventParticipants(eventId, rawQuery, {
      actor,
      organizationRepository,
      organizerEventsRepository,
      organizerParticipantsRepository,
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

export async function executeExportEventParticipantsCsvRoute(
  request: Request,
  eventId: string,
  overrides?: OrganizerOpsRuntimeOverrides,
): Promise<OrganizerOpsCsvRouteResult> {
  const correlationId = resolveCorrelationId(request.headers);
  const baseHeaders = buildBaseHeaders(correlationId);

  try {
    const actor = await resolveProActor(request, overrides);
    const rawQuery = extractListQueryObject(request.url);
    const rateLimiter = overrides?.rateLimiter ?? getDefaultOrganizerEventsRateLimiter();
    const organizationRepository =
      overrides?.organizationRepository ?? createPgOrganizationRepository();
    const organizerEventsRepository =
      overrides?.organizerEventsRepository ?? createPgOrganizerEventsRepository();
    const participantsCsvRepository =
      overrides?.participantsCsvRepository ?? createPgParticipantsCsvRepository();
    const nowUtc = overrides?.nowUtc ?? new Date();

    const exported = await exportParticipantsCsv(eventId, rawQuery, {
      actor,
      organizationRepository,
      organizerEventsRepository,
      participantsCsvRepository,
      rateLimiter,
      correlationId,
      nowUtc,
      enforceRateLimit: true,
    });

    return {
      kind: "csv",
      status: 200,
      stream: exported.stream,
      headers: {
        ...baseHeaders,
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": exported.contentDisposition,
        "X-Content-Type-Options": "nosniff",
      },
    };
  } catch (error) {
    const errorResult = buildErrorResult(error, correlationId, baseHeaders);
    return {
      kind: "error",
      ...errorResult,
    };
  }
}

export async function executeGetOrganizerWorkspaceSummaryRoute(
  request: Request,
  organizationId: string,
  overrides?: OrganizerOpsRuntimeOverrides,
): Promise<OrganizerOpsRouteResult> {
  const correlationId = resolveCorrelationId(request.headers);
  const baseHeaders = buildBaseHeaders(correlationId);

  try {
    const actor = await resolveProActor(request, overrides);
    const rateLimiter = overrides?.rateLimiter ?? getDefaultOrganizerEventsRateLimiter();
    assertOrganizerEventsReadRateLimit(rateLimiter, actor.userId);

    const rawQuery = extractListQueryObject(request.url);
    const organizationRepository =
      overrides?.organizationRepository ?? createPgOrganizationRepository();
    const organizerAnalyticsRepository =
      overrides?.organizerAnalyticsRepository ?? createPgOrganizerAnalyticsRepository();

    const responseBody = await getOrganizerWorkspaceSummary(organizationId, rawQuery, {
      actor,
      organizationRepository,
      organizerAnalyticsRepository,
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

export async function executeGetEventAnalyticsRoute(
  request: Request,
  eventId: string,
  overrides?: OrganizerOpsRuntimeOverrides,
): Promise<OrganizerOpsRouteResult> {
  const correlationId = resolveCorrelationId(request.headers);
  const baseHeaders = buildBaseHeaders(correlationId);

  try {
    const actor = await resolveProActor(request, overrides);
    const rateLimiter = overrides?.rateLimiter ?? getDefaultOrganizerEventsRateLimiter();
    assertOrganizerEventsReadRateLimit(rateLimiter, actor.userId);

    const rawQuery = extractListQueryObject(request.url);
    const organizationRepository =
      overrides?.organizationRepository ?? createPgOrganizationRepository();
    const organizerEventsRepository =
      overrides?.organizerEventsRepository ?? createPgOrganizerEventsRepository();
    const organizerAnalyticsRepository =
      overrides?.organizerAnalyticsRepository ?? createPgOrganizerAnalyticsRepository();

    const responseBody = await getEventAnalytics(eventId, rawQuery, {
      actor,
      organizationRepository,
      organizerEventsRepository,
      organizerAnalyticsRepository,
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
