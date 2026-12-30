/**
 * Confirmation email outbox worker use case (P4-010 / UC-COM-01 / EVT-COM-01 / AC-J04-08).
 * Fail-closed config check ALWAYS runs BEFORE claiming rows so missing secrets never burn
 * attempt_count and never revert a CONFIRMED registration.
 * Zero PII, recipient email, HTML body or API key in logs or thrown errors.
 */
import {
  emitStructuredLog,
  isAllowedSyntheticEmail as defaultIsAllowedSyntheticEmail,
  type LogLineSink,
} from "@/modules/audit-observability";
import {
  CONFIRMATION_OUTBOX_DEFAULT_BATCH_LIMIT,
  CONFIRMATION_OUTBOX_DEFAULT_LEASE_SECONDS,
  CONFIRMATION_OUTBOX_MAX_ATTEMPTS,
  ConfirmationEmailConfigError,
  DispatchResultSchema,
  buildConfirmationIdempotencyKey,
  classifyEmailProviderError,
  computeRetryBackoffSeconds,
  normalizeOutboxErrorCode,
  renderConfirmationEmailEs,
  type CommunicationOutboxRepository,
  type ConfirmationEmailClient,
  type ConfirmationEmailConfigResult,
  type DispatchItemOutcome,
  type DispatchResult,
  type SendConfirmationEmailResponse,
} from "../domain/confirmation-outbox";

export interface DispatchConfirmationEmailsDependencies {
  readonly repository: CommunicationOutboxRepository;
  readonly resolveConfig: () => ConfirmationEmailConfigResult;
  readonly createEmailClient?: (apiKey: string) => ConfirmationEmailClient;
  readonly emailClient?: ConfirmationEmailClient;
  readonly isAllowedSyntheticEmail?: (email: string) => boolean;
  readonly correlationId: string;
  readonly nowUtc?: Date;
  readonly limit?: number;
  readonly maxAttempts?: number;
  readonly leaseSeconds?: number;
  readonly communicationLogId?: string | null;
  readonly registrationId?: string | null;
  readonly logSink?: LogLineSink;
}

function assertIntegerBound(value: number, name: string, min: number, max: number): void {
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new Error(`${name} must be an integer between ${String(min)} and ${String(max)}.`);
  }
}

export async function dispatchConfirmationEmails(
  deps: DispatchConfirmationEmailsDependencies,
): Promise<DispatchResult> {
  const limit = deps.limit ?? CONFIRMATION_OUTBOX_DEFAULT_BATCH_LIMIT;
  const maxAttempts = deps.maxAttempts ?? CONFIRMATION_OUTBOX_MAX_ATTEMPTS;
  const leaseSeconds = deps.leaseSeconds ?? CONFIRMATION_OUTBOX_DEFAULT_LEASE_SECONDS;
  const nowUtc = deps.nowUtc ?? new Date();
  const timestampUtc = nowUtc.toISOString();
  const isAllowedSynthetic = deps.isAllowedSyntheticEmail ?? defaultIsAllowedSyntheticEmail;

  assertIntegerBound(limit, "limit", 1, 100);
  assertIntegerBound(maxAttempts, "maxAttempts", 1, 20);
  assertIntegerBound(leaseSeconds, "leaseSeconds", 5, 3600);

  // Fail-closed BEFORE claiming any outbox row (never burns attempt_count or reverts CONFIRMED).
  const config = deps.resolveConfig();
  if (!config.ok) {
    emitStructuredLog(
      {
        level: "error",
        event: "communications.confirmation.config_unavailable",
        correlationId: deps.correlationId,
        timestampUtc,
        metadataSafe: {
          reason: config.reason,
          piiIncluded: false,
        },
      },
      deps.logSink,
    );
    throw new ConfirmationEmailConfigError(config.reason);
  }

  const emailClient = deps.emailClient ?? deps.createEmailClient?.(config.apiKey);
  if (!emailClient) {
    emitStructuredLog(
      {
        level: "error",
        event: "communications.confirmation.config_unavailable",
        correlationId: deps.correlationId,
        timestampUtc,
        metadataSafe: {
          reason: "missing_email_client",
          piiIncluded: false,
        },
      },
      deps.logSink,
    );
    throw new ConfirmationEmailConfigError("missing_email_client");
  }

  const claimedRows = await deps.repository.claimPendingConfirmations({
    limit,
    maxAttempts,
    leaseSeconds,
    communicationLogId: deps.communicationLogId ?? null,
    registrationId: deps.registrationId ?? null,
    nowUtc,
    correlationId: deps.correlationId,
  });

  let sent = 0;
  let retried = 0;
  let failedPermanent = 0;
  let blockedNonSynthetic = 0;
  let unchanged = 0;
  const items: DispatchItemOutcome[] = [];

  for (const row of claimedRows) {
    // Non-production RFC 2606 recipient guard: NEVER call Resend for non-synthetic recipients.
    if (config.appEnv !== "production" && !isAllowedSynthetic(row.recipientEmail)) {
      const failResult = await deps.repository.markConfirmationFailed({
        communicationLogId: row.id,
        errorCode: "NON_SYNTHETIC_RECIPIENT_BLOCKED",
        permanent: true,
        backoffSeconds: 0,
        maxAttempts,
        nowUtc,
        correlationId: deps.correlationId,
      });

      if (failResult?.updated && failResult.status === "FAILED") {
        blockedNonSynthetic += 1;
        failedPermanent += 1;
        items.push({
          communicationLogId: row.id,
          registrationId: row.registrationId,
          status: "FAILED",
          attemptCount: failResult.attemptCount,
          providerMessageId: null,
          errorCode: failResult.lastErrorCode,
          nextRetryAtUtc: failResult.nextRetryAtUtc,
        });
      } else {
        unchanged += 1;
        items.push({
          communicationLogId: row.id,
          registrationId: row.registrationId,
          status: "UNCHANGED",
          attemptCount: failResult?.attemptCount ?? row.attemptCount,
          providerMessageId: null,
          errorCode: failResult?.lastErrorCode ?? null,
          nextRetryAtUtc: failResult?.nextRetryAtUtc ?? null,
        });
      }

      emitStructuredLog(
        {
          level: "warn",
          event: "communications.confirmation.blocked_non_synthetic",
          correlationId: deps.correlationId,
          timestampUtc,
          metadataSafe: {
            communicationLogId: row.id,
            registrationId: row.registrationId,
            eventId: row.eventId,
            errorCode: "NON_SYNTHETIC_RECIPIENT_BLOCKED",
            attemptCount: row.attemptCount,
            piiIncluded: false,
          },
        },
        deps.logSink,
      );
      continue;
    }

    let sendResponse: SendConfirmationEmailResponse;
    try {
      const rendered = renderConfirmationEmailEs({
        registrationCode: row.registrationCode,
        eventTitle: row.eventTitle,
        modalityName: row.modalityName,
        eventLocationName: row.eventLocationName,
        eventMunicipality: row.eventMunicipality,
        eventStartsAtUtc: row.eventStartsAtUtc,
        eventTimezone: row.eventTimezone,
        unitAmountCents: row.unitAmountCents,
        feeCents: row.feeCents,
        totalCents: row.totalCents,
        currency: row.currency,
        appUrl: config.appUrl,
        appEnv: config.appEnv,
      });
      const idempotencyKey = buildConfirmationIdempotencyKey(row.registrationId);

      sendResponse = await emailClient.sendConfirmationEmail({
        from: config.from,
        to: row.recipientEmail,
        subject: rendered.subject,
        html: rendered.html,
        text: rendered.text,
        idempotencyKey,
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
      sendResponse = {
        ok: false,
        ...classified,
      };
    }

    if (sendResponse.ok) {
      const sentResult = await deps.repository.markConfirmationSent({
        communicationLogId: row.id,
        providerMessageId: sendResponse.providerMessageId,
        nowUtc,
        correlationId: deps.correlationId,
      });

      if (sentResult?.updated && sentResult.status === "SENT") {
        sent += 1;
        items.push({
          communicationLogId: row.id,
          registrationId: row.registrationId,
          status: "SENT",
          attemptCount: row.attemptCount,
          providerMessageId: sentResult.providerMessageId,
          errorCode: null,
          nextRetryAtUtc: null,
        });
      } else {
        unchanged += 1;
        items.push({
          communicationLogId: row.id,
          registrationId: row.registrationId,
          status: "UNCHANGED",
          attemptCount: row.attemptCount,
          providerMessageId: sentResult?.providerMessageId ?? null,
          errorCode: null,
          nextRetryAtUtc: null,
        });
      }

      emitStructuredLog(
        {
          level: "info",
          event: "communications.confirmation.sent",
          correlationId: deps.correlationId,
          timestampUtc,
          metadataSafe: {
            communicationLogId: row.id,
            registrationId: row.registrationId,
            eventId: row.eventId,
            providerMessageId: sentResult?.providerMessageId ?? sendResponse.providerMessageId,
            attemptCount: row.attemptCount,
            piiIncluded: false,
          },
        },
        deps.logSink,
      );
      continue;
    }

    const errorCode = normalizeOutboxErrorCode(sendResponse.errorCode);
    const willBePermanent = sendResponse.permanent || row.attemptCount >= maxAttempts;
    const backoffSeconds = willBePermanent ? 0 : computeRetryBackoffSeconds(row.attemptCount);

    const failResult = await deps.repository.markConfirmationFailed({
      communicationLogId: row.id,
      errorCode,
      permanent: sendResponse.permanent,
      backoffSeconds,
      maxAttempts,
      nowUtc,
      correlationId: deps.correlationId,
    });

    if (failResult?.updated && failResult.status === "FAILED") {
      failedPermanent += 1;
      items.push({
        communicationLogId: row.id,
        registrationId: row.registrationId,
        status: "FAILED",
        attemptCount: failResult.attemptCount,
        providerMessageId: null,
        errorCode: failResult.lastErrorCode,
        nextRetryAtUtc: null,
      });
    } else if (failResult?.updated && failResult.status === "PENDING") {
      retried += 1;
      items.push({
        communicationLogId: row.id,
        registrationId: row.registrationId,
        status: "PENDING",
        attemptCount: failResult.attemptCount,
        providerMessageId: null,
        errorCode: failResult.lastErrorCode,
        nextRetryAtUtc: failResult.nextRetryAtUtc,
      });
    } else {
      unchanged += 1;
      items.push({
        communicationLogId: row.id,
        registrationId: row.registrationId,
        status: "UNCHANGED",
        attemptCount: failResult?.attemptCount ?? row.attemptCount,
        providerMessageId: null,
        errorCode: failResult?.lastErrorCode ?? null,
        nextRetryAtUtc: failResult?.nextRetryAtUtc ?? null,
      });
    }

    emitStructuredLog(
      {
        level: failResult?.status === "FAILED" ? "error" : "warn",
        event: "communications.confirmation.failed",
        correlationId: deps.correlationId,
        timestampUtc,
        metadataSafe: {
          communicationLogId: row.id,
          registrationId: row.registrationId,
          eventId: row.eventId,
          errorCode,
          permanent: sendResponse.permanent,
          finalStatus: failResult?.status ?? "UNCHANGED",
          attemptCount: failResult?.attemptCount ?? row.attemptCount,
          nextRetryAtUtc: failResult?.nextRetryAtUtc ?? null,
          piiIncluded: false,
        },
      },
      deps.logSink,
    );
  }

  return DispatchResultSchema.parse({
    claimed: claimedRows.length,
    sent,
    retried,
    failedPermanent,
    blockedNonSynthetic,
    unchanged,
    items,
  });
}
