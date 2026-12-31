import {
  emitStructuredLog,
  isAllowedSyntheticEmail as defaultIsAllowedSyntheticEmail,
  type LogLineSink,
} from "@/modules/audit-observability";
import type { ActorContext, AuthRateLimiter } from "@/modules/identity";
import { assertProSpaceEligibleActor } from "@/modules/organization";
import {
  BRIEFING_OUTBOX_DEFAULT_LEASE_SECONDS,
  BRIEFING_OUTBOX_MAX_ATTEMPTS,
  BriefingBatchIdParamSchema,
  BriefingBatchStatusResponseSchema,
  BriefingEventIdParamSchema,
  briefingEmailServiceUnavailableError,
  briefingMalformedRequestError,
  type BriefingBatchStatusResponse,
  type BriefingEmailClient,
  type BriefingOutboxRepository,
  type ClaimedBriefingOutboxRow,
} from "../domain/briefing-outbox";
import {
  classifyEmailProviderError,
  computeRetryBackoffSeconds,
  normalizeOutboxErrorCode,
  type ConfirmationEmailConfigResult,
  type SendConfirmationEmailResponse,
} from "../domain/confirmation-outbox";
import { assertBriefingSendRateLimit } from "../infrastructure/briefing-rate-limiter";

export interface DispatchBriefingRowsOptions {
  readonly rows: readonly ClaimedBriefingOutboxRow[];
  readonly repository: BriefingOutboxRepository;
  readonly emailClient: BriefingEmailClient;
  readonly config: Extract<ConfirmationEmailConfigResult, { readonly ok: true }>;
  readonly isAllowedSyntheticEmail: (email: string) => boolean;
  readonly mode: "SEND" | "RETRY";
  readonly correlationId: string;
  readonly nowUtc: Date;
  readonly logSink?: LogLineSink;
}

export async function dispatchClaimedBriefingRows(
  options: DispatchBriefingRowsOptions,
): Promise<void> {
  const timestampUtc = options.nowUtc.toISOString();

  for (const row of options.rows) {
    // Non-production RFC 2606 recipient guard: NEVER call Resend for non-synthetic recipients.
    if (
      options.config.appEnv !== "production" &&
      !options.isAllowedSyntheticEmail(row.recipientEmail)
    ) {
      await options.repository.markBriefingOutboxFailed({
        communicationLogId: row.id,
        batchId: row.batchId,
        errorCode: "NON_SYNTHETIC_RECIPIENT_BLOCKED",
        permanent: true,
        backoffSeconds: 0,
        maxAttempts: Math.max(BRIEFING_OUTBOX_MAX_ATTEMPTS, row.attemptCount),
        nowUtc: options.nowUtc,
        correlationId: options.correlationId,
      });

      emitStructuredLog(
        {
          level: "warn",
          event: "communications.briefing.blocked_non_synthetic",
          correlationId: options.correlationId,
          timestampUtc,
          metadataSafe: {
            communicationLogId: row.id,
            batchId: row.batchId,
            eventId: row.eventId,
            errorCode: "NON_SYNTHETIC_RECIPIENT_BLOCKED",
            attemptCount: row.attemptCount,
            piiIncluded: false,
          },
        },
        options.logSink,
      );
      continue;
    }

    let sendResponse: SendConfirmationEmailResponse;
    try {
      sendResponse = await options.emailClient.sendBriefingEmail({
        from: options.config.from,
        to: row.recipientEmail,
        subjectText: row.subjectText,
        bodyText: row.bodyText,
        eventTitle: row.eventTitle,
        modalityName: row.modalityName,
        eventLocationName: row.eventLocationName,
        eventMunicipality: row.eventMunicipality,
        eventStartsAtUtc: row.eventStartsAtUtc,
        eventTimezone: row.eventTimezone,
        appUrl: options.config.appUrl,
        appEnv: options.config.appEnv,
        idempotencyKey: row.idempotencyKey,
      });
    } catch (error) {
      const errorName =
        error && typeof error === "object" && "name" in error && typeof error.name === "string"
          ? error.name
          : null;
      const classified = classifyEmailProviderError({
        name: errorName,
        timedOut: errorName === "TimeoutError" || errorName === "AbortError",
      });
      sendResponse = { ok: false, ...classified };
    }

    if (sendResponse.ok) {
      await options.repository.markBriefingOutboxSent({
        communicationLogId: row.id,
        batchId: row.batchId,
        providerMessageId: sendResponse.providerMessageId,
        nowUtc: options.nowUtc,
        correlationId: options.correlationId,
      });

      emitStructuredLog(
        {
          level: "info",
          event: "communications.briefing.recipient_sent",
          correlationId: options.correlationId,
          timestampUtc,
          metadataSafe: {
            communicationLogId: row.id,
            batchId: row.batchId,
            eventId: row.eventId,
            providerMessageId: sendResponse.providerMessageId,
            attemptCount: row.attemptCount,
            piiIncluded: false,
          },
        },
        options.logSink,
      );
      continue;
    }

    const errorCode = normalizeOutboxErrorCode(sendResponse.errorCode);
    const maxAttempts =
      options.mode === "RETRY"
        ? Math.max(BRIEFING_OUTBOX_MAX_ATTEMPTS, row.attemptCount)
        : BRIEFING_OUTBOX_MAX_ATTEMPTS;
    const willBePermanent = sendResponse.permanent || row.attemptCount >= maxAttempts;
    const backoffSeconds = willBePermanent ? 0 : computeRetryBackoffSeconds(row.attemptCount);

    await options.repository.markBriefingOutboxFailed({
      communicationLogId: row.id,
      batchId: row.batchId,
      errorCode,
      permanent: sendResponse.permanent,
      backoffSeconds,
      maxAttempts,
      nowUtc: options.nowUtc,
      correlationId: options.correlationId,
    });

    emitStructuredLog(
      {
        level: willBePermanent ? "error" : "warn",
        event: "communications.briefing.recipient_failed",
        correlationId: options.correlationId,
        timestampUtc,
        metadataSafe: {
          communicationLogId: row.id,
          batchId: row.batchId,
          eventId: row.eventId,
          errorCode,
          permanent: sendResponse.permanent,
          attemptCount: row.attemptCount,
          piiIncluded: false,
        },
      },
      options.logSink,
    );
  }
}

export interface RetryBriefingBatchDependencies {
  readonly actor: ActorContext;
  readonly briefingRepository: BriefingOutboxRepository;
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

export async function retryBriefingBatch(
  rawEventId: string,
  rawBatchId: string,
  deps: RetryBriefingBatchDependencies,
): Promise<BriefingBatchStatusResponse> {
  const actor = assertProSpaceEligibleActor(deps.actor);
  if (deps.enforceRateLimit !== false) {
    assertBriefingSendRateLimit(deps.rateLimiter, actor.userId);
  }

  const parsedEventId = BriefingEventIdParamSchema.safeParse(rawEventId);
  if (!parsedEventId.success) {
    throw briefingMalformedRequestError("El identificador de evento no es un UUID válido.");
  }
  const parsedBatchId = BriefingBatchIdParamSchema.safeParse(rawBatchId);
  if (!parsedBatchId.success) {
    throw briefingMalformedRequestError("El identificador de lote no es un UUID válido.");
  }

  const nowUtc = deps.nowUtc ?? new Date();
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
  const batchId = parsedBatchId.data;

  // Verify access, ACTIVE organization status and batch ownership before claiming rows.
  await deps.briefingRepository.getBriefingBatchStatus({
    actorUserId: actor.userId,
    eventId,
    batchId,
    allowedRoles: ["ORG_OWNER", "ORG_MANAGER"],
    correlationId: deps.correlationId,
  });

  // Note: RPC also re-checks org ACTIVE + role + event non-DRAFT + batch ownership atomically.
  const claimedRows = await deps.briefingRepository.claimBriefingBatchOutbox({
    actorUserId: actor.userId,
    eventId,
    batchId,
    mode: "RETRY",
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
    mode: "RETRY",
    correlationId: deps.correlationId,
    nowUtc,
    logSink: deps.logSink,
  });

  const updatedStatus = await deps.briefingRepository.getBriefingBatchStatus({
    actorUserId: actor.userId,
    eventId,
    batchId,
    allowedRoles: ["ORG_OWNER", "ORG_MANAGER"],
    correlationId: deps.correlationId,
  });

  emitStructuredLog(
    {
      level: "info",
      event: "communications.briefing.retried",
      correlationId: deps.correlationId,
      timestampUtc: nowUtc.toISOString(),
      metadataSafe: {
        eventId,
        batchId,
        claimedCount: claimedRows.length,
        sentCount: updatedStatus.sentCount,
        pendingCount: updatedStatus.pendingCount,
        failedCount: updatedStatus.failedCount,
        piiIncluded: false,
      },
    },
    deps.logSink,
  );

  return BriefingBatchStatusResponseSchema.parse(updatedStatus);
}
