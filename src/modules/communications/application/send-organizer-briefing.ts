import { createHash } from "node:crypto";
import {
  emitStructuredLog,
  isAllowedSyntheticEmail as defaultIsAllowedSyntheticEmail,
  type LogLineSink,
} from "@/modules/audit-observability";
import type { ActorContext, AuthRateLimiter } from "@/modules/identity";
import {
  assertProSpaceEligibleActor,
  requireOrgMembership,
  type OrganizationRepository,
} from "@/modules/organization";
import {
  BRIEFING_OUTBOX_DEFAULT_LEASE_SECONDS,
  BRIEFING_OUTBOX_MAX_ATTEMPTS,
  BRIEFING_TEMPLATE_VERSION,
  BriefingBatchStatusResponseSchema,
  BriefingDomainError,
  BriefingEventIdParamSchema,
  BriefingSendRequestSchema,
  briefingConflictError,
  briefingEmailServiceUnavailableError,
  briefingMalformedRequestError,
  briefingValidationError,
  buildBriefingPreviewDigestCanonicalJson,
  buildBriefingSelectionCanonicalJson,
  isValidBriefingIdempotencyKeyHeader,
  normalizeSortedUniqueUuids,
  sanitizeBriefingBodyText,
  sanitizeBriefingSubject,
  type BriefingBatchStatusResponse,
  type BriefingEmailClient,
  type BriefingOutboxRepository,
} from "../domain/briefing-outbox";
import type { ConfirmationEmailConfigResult } from "../domain/confirmation-outbox";
import { assertBriefingSendRateLimit } from "../infrastructure/briefing-rate-limiter";
import { dispatchClaimedBriefingRows } from "./retry-briefing-batch";

export interface SendOrganizerBriefingDependencies {
  readonly actor: ActorContext;
  readonly organizationRepository: OrganizationRepository;
  readonly briefingRepository: BriefingOutboxRepository;
  readonly idempotencyKey: string | null | undefined;
  readonly resolveConfig: () => ConfirmationEmailConfigResult;
  readonly createEmailClient?: (apiKey: string) => BriefingEmailClient;
  readonly emailClient?: BriefingEmailClient;
  readonly isAllowedSyntheticEmail?: (email: string) => boolean;
  readonly rateLimiter: AuthRateLimiter;
  readonly correlationId: string;
  readonly nowUtc?: Date;
  readonly enforceRateLimit?: boolean;
  readonly logSink?: LogLineSink;
}

function sha256Hex(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

function toBatchStatusResponse(result: {
  readonly batchId: string;
  readonly eventId: string;
  readonly totalRecipients: number;
  readonly sentCount: number;
  readonly pendingCount: number;
  readonly failedCount: number;
  readonly createdAtUtc: string;
}): BriefingBatchStatusResponse {
  return BriefingBatchStatusResponseSchema.parse({
    batchId: result.batchId,
    eventId: result.eventId,
    provider: "resend_sandbox",
    totalRecipients: result.totalRecipients,
    sentCount: result.sentCount,
    pendingCount: result.pendingCount,
    failedCount: result.failedCount,
    createdAtUtc: result.createdAtUtc,
  });
}

export async function sendOrganizerBriefing(
  rawEventId: string,
  rawBody: unknown,
  deps: SendOrganizerBriefingDependencies,
): Promise<BriefingBatchStatusResponse> {
  const actor = assertProSpaceEligibleActor(deps.actor);
  if (deps.enforceRateLimit !== false) {
    assertBriefingSendRateLimit(deps.rateLimiter, actor.userId);
  }

  const parsedEventId = BriefingEventIdParamSchema.safeParse(rawEventId);
  if (!parsedEventId.success) {
    throw briefingMalformedRequestError("El identificador de evento no es un UUID válido.");
  }

  if (!isValidBriefingIdempotencyKeyHeader(deps.idempotencyKey)) {
    throw briefingMalformedRequestError(
      "La cabecera Idempotency-Key es obligatoria y debe tener entre 8 y 160 caracteres válidos sin espacios, HTML ni datos sensibles.",
    );
  }

  const parsedBody = BriefingSendRequestSchema.safeParse(rawBody);
  if (!parsedBody.success) {
    throw briefingValidationError(
      parsedBody.error.issues.map((issue) => ({
        field: (issue.path.join(".") || "payload").slice(0, 80),
        code: "INVALID_FIELD",
        messageKey: "oak.errors.fields.invalid",
        userMessageEs: "El valor indicado en este campo no es válido.",
      })),
    );
  }

  const subjectResult = sanitizeBriefingSubject(parsedBody.data.subject);
  const bodyResult = sanitizeBriefingBodyText(parsedBody.data.bodyText);
  if (!subjectResult.ok || !bodyResult.ok) {
    const fieldErrors = [];
    if (!subjectResult.ok) {
      fieldErrors.push({
        field: "subject",
        code: subjectResult.code,
        messageKey: "oak.errors.communications.invalidSubject",
        userMessageEs: subjectResult.userMessageEs,
      });
    }
    if (!bodyResult.ok) {
      fieldErrors.push({
        field: "bodyText",
        code: bodyResult.code,
        messageKey: "oak.errors.communications.invalidBody",
        userMessageEs: bodyResult.userMessageEs,
      });
    }
    throw briefingValidationError(fieldErrors);
  }

  const nowUtc = deps.nowUtc ?? new Date();

  // Fail-closed config check BEFORE persisting batch or enqueueing outbox rows.
  const config = deps.resolveConfig();
  if (!config.ok) {
    emitStructuredLog(
      {
        level: "error",
        event: "communications.briefing.config_unavailable",
        correlationId: deps.correlationId,
        timestampUtc: nowUtc.toISOString(),
        metadataSafe: { reason: config.reason, piiIncluded: false },
      },
      deps.logSink,
    );
    throw briefingEmailServiceUnavailableError();
  }

  const emailClient = deps.emailClient ?? deps.createEmailClient?.(config.apiKey);
  if (!emailClient) {
    emitStructuredLog(
      {
        level: "error",
        event: "communications.briefing.config_unavailable",
        correlationId: deps.correlationId,
        timestampUtc: nowUtc.toISOString(),
        metadataSafe: { reason: "missing_email_client", piiIncluded: false },
      },
      deps.logSink,
    );
    throw briefingEmailServiceUnavailableError();
  }

  const eventId = parsedEventId.data;
  const batchId = parsedBody.data.batchId.toLowerCase();
  const previewDigest = parsedBody.data.previewDigest;
  const modalityIds = normalizeSortedUniqueUuids(parsedBody.data.modalityIds);
  const registrationIds = normalizeSortedUniqueUuids(parsedBody.data.registrationIds);
  const idempotencyKeyHash = sha256Hex(deps.idempotencyKey);
  const selectionHash = sha256Hex(
    buildBriefingSelectionCanonicalJson(eventId, modalityIds, registrationIds),
  );

  const attemptReplayOnly = async (fallbackError: BriefingDomainError) => {
    try {
      return await deps.briefingRepository.commitBriefingBatch({
        actorUserId: actor.userId,
        eventId,
        batchId,
        previewDigest,
        idempotencyKeyHash,
        selectionHash,
        subjectText: subjectResult.value,
        bodyText: bodyResult.value,
        recipients: [],
        correlationId: deps.correlationId,
        templateVersion: BRIEFING_TEMPLATE_VERSION,
        nowUtc,
      });
    } catch (replayError) {
      if (replayError instanceof BriefingDomainError && replayError.httpStatus === 409) {
        throw replayError;
      }
      throw fallbackError;
    }
  };

  let commitResult;
  try {
    const audience = await deps.briefingRepository.resolveBriefingRecipients({
      actorUserId: actor.userId,
      eventId,
      modalityIds,
      registrationIds,
      allowedRoles: ["ORG_OWNER", "ORG_MANAGER"],
      correlationId: deps.correlationId,
    });

    // Explicit app-layer check verifying active membership AND active organization status (20261217000001:805-825).
    await requireOrgMembership(
      actor,
      audience.organizationId,
      "org:communications:send",
      { organizationRepository: deps.organizationRepository },
      { hideExistenceAsNotFound: false },
    );

    const computedPreviewDigest = sha256Hex(
      buildBriefingPreviewDigestCanonicalJson({
        eventId,
        organizationId: audience.organizationId,
        selectionHash,
        sanitizedSubject: subjectResult.value,
        sanitizedBodyText: bodyResult.value,
        recipients: audience.recipients,
      }),
    );

    if (computedPreviewDigest !== previewDigest) {
      commitResult = await attemptReplayOnly(
        briefingConflictError(
          "El contenido o la lista de destinatarios ha cambiado desde la vista previa. Genera una nueva vista previa.",
        ),
      );
    } else {
      commitResult = await deps.briefingRepository.commitBriefingBatch({
        actorUserId: actor.userId,
        eventId,
        batchId,
        previewDigest,
        idempotencyKeyHash,
        selectionHash,
        subjectText: subjectResult.value,
        bodyText: bodyResult.value,
        recipients: audience.recipients,
        correlationId: deps.correlationId,
        templateVersion: BRIEFING_TEMPLATE_VERSION,
        nowUtc,
      });
    }
  } catch (error) {
    if (error instanceof BriefingDomainError && error.httpStatus === 422) {
      commitResult = await attemptReplayOnly(error);
    } else {
      throw error;
    }
  }

  if (commitResult.idempotentReplay) {
    emitStructuredLog(
      {
        level: "info",
        event: "communications.briefing.idempotent_replay",
        correlationId: deps.correlationId,
        timestampUtc: nowUtc.toISOString(),
        metadataSafe: {
          organizationId: commitResult.organizationId,
          eventId,
          batchId,
          totalRecipients: commitResult.totalRecipients,
          idempotencyHashPrefix: idempotencyKeyHash.slice(0, 12),
          piiIncluded: false,
        },
      },
      deps.logSink,
    );
    return toBatchStatusResponse(commitResult);
  }

  const claimedRows = await deps.briefingRepository.claimBriefingBatchOutbox({
    actorUserId: actor.userId,
    eventId,
    batchId,
    mode: "SEND",
    maxAttempts: BRIEFING_OUTBOX_MAX_ATTEMPTS,
    leaseSeconds: BRIEFING_OUTBOX_DEFAULT_LEASE_SECONDS,
    nowUtc,
    correlationId: deps.correlationId,
  });

  await dispatchClaimedBriefingRows({
    rows: claimedRows,
    repository: deps.briefingRepository,
    emailClient,
    config,
    isAllowedSyntheticEmail: deps.isAllowedSyntheticEmail ?? defaultIsAllowedSyntheticEmail,
    mode: "SEND",
    correlationId: deps.correlationId,
    nowUtc,
    logSink: deps.logSink,
  });

  const finalStatus = await deps.briefingRepository.getBriefingBatchStatus({
    actorUserId: actor.userId,
    eventId,
    batchId,
    allowedRoles: ["ORG_OWNER", "ORG_MANAGER"],
    correlationId: deps.correlationId,
  });

  emitStructuredLog(
    {
      level: "info",
      event: "communications.briefing.dispatched",
      correlationId: deps.correlationId,
      timestampUtc: nowUtc.toISOString(),
      metadataSafe: {
        organizationId: commitResult.organizationId,
        eventId,
        batchId,
        totalRecipients: finalStatus.totalRecipients,
        sentCount: finalStatus.sentCount,
        pendingCount: finalStatus.pendingCount,
        failedCount: finalStatus.failedCount,
        idempotencyHashPrefix: idempotencyKeyHash.slice(0, 12),
        piiIncluded: false,
      },
    },
    deps.logSink,
  );

  return toBatchStatusResponse(finalStatus);
}
