import { emitStructuredLog } from "@/modules/audit-observability";
import { hashRateLimitIdentifier, type AuthRateLimiter } from "@/modules/identity";
import {
  StripeWebhookAckResponseSchema,
  type StripeWebhookAckResponse,
} from "@/shared/contracts/payments";
import {
  paymentMalformedRequestError,
  webhookConfigUnavailableError,
  webhookSignatureInvalidError,
  webhookUnprocessableError,
} from "../domain/payment-errors";
import {
  STRIPE_WEBHOOK_MAX_BODY_BYTES,
  STRIPE_WEBHOOK_TIMEOUT_MS,
  STRIPE_WEBHOOK_TOLERANCE_SECONDS,
  buildOperationalAlert,
  classifyRefundProviderError,
  extractStripeWebhookPayload,
  type StripeWebhookConfigValidationResult,
  type StripeWebhookGateway,
} from "../domain/webhook-policy";
import type { PaymentWebhookRepository } from "../infrastructure/payment-webhook-repository";
import { assertStripeWebhookInvalidSignatureRateLimit } from "../infrastructure/webhook-rate-limit";

export interface ProcessStripeWebhookDependencies {
  readonly rawBody: string;
  readonly signatureHeader: string | null;
  readonly hashedClientIp: string;
  readonly rateLimiter: AuthRateLimiter;
  readonly webhookRepository: PaymentWebhookRepository;
  readonly resolveConfig: () => StripeWebhookConfigValidationResult;
  readonly createGateway: (secretKey: string | null) => StripeWebhookGateway;
  readonly gateway?: StripeWebhookGateway;
  readonly correlationId: string;
  readonly nowUtc: Date;
  readonly providerTimeoutMs?: number;
  readonly toleranceSeconds?: number;
}

function emitOperationalAlert(
  input: Parameters<typeof buildOperationalAlert>[0],
  level: "warn" | "error",
): void {
  const alert = buildOperationalAlert(input);
  emitStructuredLog({
    level,
    event: `payments.alert.${alert.alertId.toLowerCase()}`,
    correlationId: alert.correlationId,
    timestampUtc: alert.emittedAtUtc,
    metadataSafe: {
      contractVersion: alert.contractVersion,
      category: alert.category,
      alertId: alert.alertId,
      severity: alert.severity,
      module: alert.module,
      summaryCode: alert.summaryCode,
      piiIncluded: alert.piiIncluded,
      opaqueContext: alert.opaqueContext,
    },
  });
}

async function runRefundWithTimeout<T>(
  timeoutMs: number,
  fn: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const controller = new AbortController();
  let timerId: ReturnType<typeof setTimeout> | undefined;

  const timeoutPromise = new Promise<never>((_resolve, reject) => {
    timerId = setTimeout(() => {
      const timeoutError = new Error(`Stripe refund timed out after ${String(timeoutMs)}ms.`);
      timeoutError.name = "TimeoutError";
      controller.abort(timeoutError);
      reject(timeoutError);
    }, timeoutMs);
  });

  try {
    return await Promise.race([fn(controller.signal), timeoutPromise]);
  } finally {
    if (timerId !== undefined) {
      clearTimeout(timerId);
    }
  }
}

export async function processStripeWebhook(
  deps: ProcessStripeWebhookDependencies,
): Promise<StripeWebhookAckResponse> {
  // 1) Strict raw body size cap strictly BEFORE JSON parsing or HMAC verification.
  const byteLength = Buffer.byteLength(deps.rawBody, "utf8");
  if (byteLength === 0 || byteLength > STRIPE_WEBHOOK_MAX_BODY_BYTES) {
    throw paymentMalformedRequestError(
      "El cuerpo del webhook está vacío o excede el tamaño máximo.",
    );
  }

  // 2) Fail-closed config check (500 WEBHOOK_CONFIG_UNAVAILABLE + AL-01/AL-06, never 503).
  const configResult = deps.resolveConfig();
  if (!configResult.ok) {
    emitOperationalAlert(
      {
        alertId: configResult.alertId,
        severity: configResult.alertId === "AL-06" ? "CRITICAL" : "HIGH",
        correlationId: deps.correlationId,
        summaryCode:
          configResult.alertId === "AL-06"
            ? "WEBHOOK_LIVE_MODE_GUARD_TRIGGERED"
            : "WEBHOOK_CONFIG_UNAVAILABLE",
        nowUtc: deps.nowUtc,
        opaqueContext: { reason: configResult.reason },
      },
      "error",
    );
    throw webhookConfigUnavailableError();
  }

  // 3) Require stripe-signature header & verify HMAC over exact rawBody.
  const signatureHeader = deps.signatureHeader?.trim() ?? "";
  if (signatureHeader.length === 0) {
    assertStripeWebhookInvalidSignatureRateLimit(
      deps.rateLimiter,
      hashRateLimitIdentifier(`invalid-sig:${deps.hashedClientIp}`),
    );
    emitOperationalAlert(
      {
        alertId: "AL-01",
        severity: "HIGH",
        correlationId: deps.correlationId,
        summaryCode: "WEBHOOK_SIGNATURE_MISSING",
        nowUtc: deps.nowUtc,
        opaqueContext: { ipHashPrefix: deps.hashedClientIp.slice(0, 12) },
      },
      "warn",
    );
    throw webhookSignatureInvalidError();
  }

  const gateway = deps.gateway ?? deps.createGateway(configResult.stripeSecretKey);
  let verifiedEvent;
  try {
    verifiedEvent = gateway.verifyAndConstructEvent({
      rawBody: deps.rawBody,
      signatureHeader,
      webhookSecret: configResult.webhookSecret,
      toleranceSeconds: deps.toleranceSeconds ?? STRIPE_WEBHOOK_TOLERANCE_SECONDS,
      receivedAtUnixSeconds: Math.floor(deps.nowUtc.getTime() / 1000),
    });
  } catch {
    assertStripeWebhookInvalidSignatureRateLimit(
      deps.rateLimiter,
      hashRateLimitIdentifier(`invalid-sig:${deps.hashedClientIp}`),
    );
    emitOperationalAlert(
      {
        alertId: "AL-01",
        severity: "HIGH",
        correlationId: deps.correlationId,
        summaryCode: "WEBHOOK_SIGNATURE_INVALID",
        nowUtc: deps.nowUtc,
        opaqueContext: { ipHashPrefix: deps.hashedClientIp.slice(0, 12) },
      },
      "warn",
    );
    throw webhookSignatureInvalidError();
  }

  // 4) Enforce livemode === false and sanitize summary with zero PII.
  const extracted = extractStripeWebhookPayload(verifiedEvent);
  if (!extracted.ok) {
    if (extracted.kind === "livemode_violation") {
      emitOperationalAlert(
        {
          alertId: "AL-06",
          severity: "CRITICAL",
          correlationId: deps.correlationId,
          summaryCode: "WEBHOOK_LIVEMODE_VIOLATION",
          nowUtc: deps.nowUtc,
          opaqueContext: { livemode: true },
        },
        "error",
      );
      throw webhookUnprocessableError(
        "Los eventos de pago en modo live no están permitidos en este entorno.",
      );
    }
    throw paymentMalformedRequestError("El formato del evento webhook no es válido.");
  }

  // 5) Atomic transactional processing (TX_WEBHOOK).
  const txResult = await deps.webhookRepository.processStripeWebhookEvent({
    event: extracted.event,
    correlationId: deps.correlationId,
  });

  if (txResult.alertId === "AL-04") {
    emitOperationalAlert(
      {
        alertId: "AL-04",
        severity: "HIGH",
        correlationId: deps.correlationId,
        summaryCode: txResult.alertSummaryCode ?? "LATE_SETTLEMENT_CONFLICT",
        nowUtc: deps.nowUtc,
        opaqueContext: {
          providerEventId: txResult.providerEventId,
          registrationId: txResult.registrationId,
          reconciledFromPaymentId: txResult.reconciledFromPaymentId,
          conflictReason: txResult.conflictReason,
          compensationStatus: txResult.compensationStatus,
        },
      },
      "error",
    );
  } else if (txResult.alertId === "AL-01") {
    emitOperationalAlert(
      {
        alertId: "AL-01",
        severity: "HIGH",
        correlationId: deps.correlationId,
        summaryCode: txResult.alertSummaryCode ?? "WEBHOOK_RECONCILIATION_FAILED",
        nowUtc: deps.nowUtc,
        opaqueContext: {
          providerEventId: txResult.providerEventId,
          registrationId: txResult.registrationId,
          paymentId: txResult.paymentId,
        },
      },
      "error",
    );
  }

  if (txResult.httpStatus >= 400) {
    throw webhookUnprocessableError();
  }

  // 6) Post-COMMIT Rama B automatic refund with server-derived idempotency key.
  let responseStatus = txResult.ackStatus;
  if (
    txResult.shouldTriggerRefund &&
    txResult.providerPaymentIntentId !== null &&
    txResult.amountCents !== null &&
    txResult.refundIdempotencyKey !== null
  ) {
    const timeoutMs = deps.providerTimeoutMs ?? STRIPE_WEBHOOK_TIMEOUT_MS;
    try {
      const refund = await runRefundWithTimeout(timeoutMs, (signal) =>
        gateway.createRefund({
          paymentIntentId: txResult.providerPaymentIntentId as string,
          amountCents: txResult.amountCents as number,
          idempotencyKey: txResult.refundIdempotencyKey as string,
          signal,
        }),
      );
      const marked = await deps.webhookRepository.markLateSettlementRefundInitiated({
        webhookEventId: txResult.webhookEventId,
        providerRefundId: refund.id,
        correlationId: deps.correlationId,
      });
      if (marked.processingStatus === "LATE_SETTLEMENT_REFUND_INITIATED") {
        responseStatus = "LATE_SETTLEMENT_REFUND_INITIATED";
      }
    } catch (error) {
      const classified = classifyRefundProviderError(error);
      try {
        await deps.webhookRepository.recordWebhookCompensationFailure({
          webhookEventId: txResult.webhookEventId,
          errorCode: classified.errorCode,
          permanent: classified.permanent,
          correlationId: deps.correlationId,
        });
      } catch {
        emitStructuredLog({
          level: "error",
          event: "payments.webhook.record_comp_failure_failed",
          correlationId: deps.correlationId,
          metadataSafe: {
            webhookEventId: txResult.webhookEventId,
            providerEventId: txResult.providerEventId,
          },
        });
      }

      emitOperationalAlert(
        {
          alertId: "AL-04",
          severity: "HIGH",
          correlationId: deps.correlationId,
          summaryCode: "LATE_SETTLEMENT_REFUND_FAILED",
          nowUtc: deps.nowUtc,
          opaqueContext: {
            providerEventId: txResult.providerEventId,
            registrationId: txResult.registrationId,
            permanent: classified.permanent,
            errorCode: classified.errorCode,
          },
        },
        "error",
      );
      responseStatus = "LATE_SETTLEMENT_CONFLICT";
    }
  }

  return StripeWebhookAckResponseSchema.parse({
    received: true,
    providerEventId: txResult.providerEventId,
    processingStatus: responseStatus,
    idempotentReplay: txResult.idempotentReplay,
  });
}
