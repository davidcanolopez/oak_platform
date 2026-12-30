/**
 * Pure domain policy, validators, sanitizer and ports for Stripe webhooks (UC-PAY-03 / P4-006).
 * ZERO imports from stripe, DB drivers, framework packages or environment modules.
 */

export const STRIPE_WEBHOOK_MAX_BODY_BYTES = 262_144;
export const STRIPE_WEBHOOK_TOLERANCE_SECONDS = 300;
export const STRIPE_WEBHOOK_TIMEOUT_MS = 5_000;
export const STRIPE_WEBHOOK_SECRET_REGEX = /^whsec_[A-Za-z0-9_]+$/;
export const STRIPE_PROVIDER_EVENT_ID_REGEX = /^evt_[A-Za-z0-9_]{6,120}$/;

export const STRIPE_SUPPORTED_EVENT_TYPES = [
  "checkout.session.completed",
  "checkout.session.expired",
  "payment_intent.payment_failed",
  "charge.refunded",
] as const;

export type StripeSupportedEventType = (typeof STRIPE_SUPPORTED_EVENT_TYPES)[number];

export const STRIPE_WEBHOOK_ACK_STATUSES = [
  "PROCESSED",
  "DUPLICATE_IGNORED",
  "IGNORED_OUT_OF_ORDER",
  "LATE_SETTLEMENT_CONFLICT",
  "LATE_SETTLEMENT_REFUND_INITIATED",
] as const;

export type StripeWebhookAckStatus = (typeof STRIPE_WEBHOOK_ACK_STATUSES)[number];

export const LATE_SETTLEMENT_CONFLICT_REASONS = [
  "CAPACITY_EXHAUSTED",
  "EVENT_CLOSED_OR_CANCELLED",
  "REGISTRATION_DEADLINE_PASSED",
  "DUPLICATE_ACTIVE_REGISTRATION",
] as const;

export type LateSettlementConflictReason = (typeof LATE_SETTLEMENT_CONFLICT_REASONS)[number];

export const LATE_SETTLEMENT_COMPENSATION_STATUSES = [
  "REFUND_PENDING",
  "REFUND_INITIATED",
  "REFUNDED",
  "MANUAL_INTERVENTION_REQUIRED",
] as const;

export type LateSettlementCompensationStatus =
  (typeof LATE_SETTLEMENT_COMPENSATION_STATUSES)[number];

export interface VerifiedStripeWebhookEvent {
  readonly id: string;
  readonly type: string;
  readonly livemode: boolean;
  readonly data: {
    readonly object: Readonly<Record<string, unknown>>;
  };
}

export interface VerifyStripeWebhookInput {
  readonly rawBody: string;
  readonly signatureHeader: string;
  readonly webhookSecret: string;
  readonly toleranceSeconds?: number;
  readonly receivedAtUnixSeconds?: number;
}

export interface CreateStripeRefundInput {
  readonly paymentIntentId: string;
  readonly amountCents: number;
  readonly idempotencyKey: string;
  readonly signal?: AbortSignal;
}

export interface CreateStripeRefundResult {
  readonly id: string;
  readonly status: string | null;
}

export interface StripeWebhookGateway {
  verifyAndConstructEvent(input: VerifyStripeWebhookInput): VerifiedStripeWebhookEvent;
  createRefund(input: CreateStripeRefundInput): Promise<CreateStripeRefundResult>;
}

export interface StripeWebhookRawConfig {
  readonly enableLivePayments: string | undefined;
  readonly stripeSecretKey: string | undefined;
  readonly stripePublishableKey: string | undefined;
  readonly stripeWebhookSecret: string | undefined;
  readonly migrationDatabaseUrl: string | undefined;
  readonly isLiveStripeKey: (value: string) => boolean;
}

export type StripeWebhookConfigFailureReason =
  | "live_payments_enabled"
  | "live_key_detected"
  | "missing_or_invalid_webhook_secret"
  | "missing_or_invalid_secret_key"
  | "missing_migration_database_url";

export type StripeWebhookConfigValidationResult =
  | {
      readonly ok: true;
      readonly webhookSecret: string;
      readonly stripeSecretKey: string | null;
    }
  | {
      readonly ok: false;
      readonly reason: StripeWebhookConfigFailureReason;
      readonly alertId: "AL-01" | "AL-06";
    };

export type StripeSanitizedSummary =
  | {
      readonly providerEventId: string;
      readonly eventType: string;
      readonly livemode: false;
      readonly ignoredUnsupportedEventType: true;
    }
  | {
      readonly providerEventId: string;
      readonly eventType: StripeSupportedEventType;
      readonly livemode: false;
      readonly providerCheckoutSessionId: string | null;
      readonly providerPaymentIntentId: string | null;
      readonly providerChargeId: string | null;
      readonly amountCents: number;
      readonly currency: string;
      readonly registrationId: string | null;
      readonly paymentAttemptIdempotencyKey: string | null;
    };

export interface ExtractedStripeWebhookEvent {
  readonly providerEventId: string;
  readonly eventType: string;
  readonly isSupportedEventType: boolean;
  readonly sanitizedSummary: StripeSanitizedSummary;
  readonly registrationId: string | null;
  readonly providerCheckoutSessionId: string | null;
  readonly providerPaymentIntentId: string | null;
  readonly providerChargeId: string | null;
  readonly amountCents: number | null;
  readonly amountRefundedCents: number | null;
  readonly currency: string | null;
  readonly paymentStatus: string | null;
  readonly failureReasonCode: string | null;
}

export type ExtractStripeWebhookResult =
  | { readonly ok: true; readonly event: ExtractedStripeWebhookEvent }
  | { readonly ok: false; readonly kind: "livemode_violation" | "malformed_event" };

export interface OperationalAlertPayload {
  readonly contractVersion: "1.0.0";
  readonly category: "OPERATIONAL_SECURITY_ALERT";
  readonly alertId: "AL-01" | "AL-04" | "AL-06";
  readonly severity: "CRITICAL" | "HIGH" | "MEDIUM";
  readonly emittedAtUtc: string;
  readonly correlationId: string;
  readonly module: "payments";
  readonly summaryCode: string;
  readonly piiIncluded: false;
  readonly opaqueContext: Readonly<Record<string, string | number | boolean | null>>;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SAFE_CODE_REGEX = /^[A-Za-z0-9_.-]{1,80}$/;
const SAFE_ID_REGEX = /^[A-Za-z0-9_-]{1,128}$/;
const SAFE_ATTEMPT_KEY_REGEX = /^reg:[0-9a-fA-F-]+:attempt:[0-9]{1,9}$/;

function hasControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) {
      return true;
    }
  }
  return false;
}

export function isSupportedStripeEventType(value: string): value is StripeSupportedEventType {
  return (STRIPE_SUPPORTED_EVENT_TYPES as readonly string[]).includes(value);
}

export function isValidStripeWebhookSecret(rawValue: string | undefined): rawValue is string {
  if (typeof rawValue !== "string") {
    return false;
  }
  if (hasControlChars(rawValue) || /\s/.test(rawValue)) {
    return false;
  }
  return STRIPE_WEBHOOK_SECRET_REGEX.test(rawValue);
}

export function validateStripeWebhookConfig(
  input: StripeWebhookRawConfig,
): StripeWebhookConfigValidationResult {
  if (input.enableLivePayments?.trim() === "true") {
    return { ok: false, reason: "live_payments_enabled", alertId: "AL-06" };
  }

  const secretRaw = input.stripeSecretKey ?? "";
  const publishableRaw = input.stripePublishableKey ?? "";
  const webhookRaw = input.stripeWebhookSecret ?? "";

  if (
    input.isLiveStripeKey(secretRaw) ||
    input.isLiveStripeKey(publishableRaw) ||
    input.isLiveStripeKey(webhookRaw)
  ) {
    return { ok: false, reason: "live_key_detected", alertId: "AL-06" };
  }

  if (!isValidStripeWebhookSecret(webhookRaw)) {
    return { ok: false, reason: "missing_or_invalid_webhook_secret", alertId: "AL-01" };
  }

  let normalizedTestSecret: string | null = null;
  if (secretRaw.length > 0) {
    if (
      !secretRaw.startsWith("sk_test_") ||
      secretRaw.length <= 8 ||
      /\s/.test(secretRaw) ||
      hasControlChars(secretRaw)
    ) {
      return { ok: false, reason: "missing_or_invalid_secret_key", alertId: "AL-01" };
    }
    normalizedTestSecret = secretRaw;
  }

  if ((input.migrationDatabaseUrl ?? "").trim().length === 0) {
    return { ok: false, reason: "missing_migration_database_url", alertId: "AL-01" };
  }

  return {
    ok: true,
    webhookSecret: webhookRaw,
    stripeSecretKey: normalizedTestSecret,
  };
}

function readSafeProviderId(value: unknown): string | null {
  if (typeof value === "string") {
    const trimmed = value.trim();
    return SAFE_ID_REGEX.test(trimmed) ? trimmed : null;
  }
  if (value && typeof value === "object" && "id" in value) {
    const nested = (value as { id?: unknown }).id;
    if (typeof nested === "string") {
      const trimmed = nested.trim();
      return SAFE_ID_REGEX.test(trimmed) ? trimmed : null;
    }
  }
  return null;
}

function readSafeInteger(value: unknown): number | null {
  if (typeof value === "number" && Number.isSafeInteger(value) && value >= 0) {
    return value;
  }
  return null;
}

function readMetadataString(obj: Readonly<Record<string, unknown>>, key: string): string | null {
  const metadata = obj.metadata;
  if (!metadata || typeof metadata !== "object") {
    return null;
  }
  const descriptor = Object.getOwnPropertyDescriptor(metadata, key);
  const value: unknown = descriptor?.value;
  return typeof value === "string" ? value.trim() : null;
}

function readSafeFailureCode(obj: Readonly<Record<string, unknown>>): string | null {
  const lastErr = obj.last_payment_error;
  if (!lastErr || typeof lastErr !== "object") {
    return null;
  }
  const rawCode = (lastErr as Record<string, unknown>).code;
  if (typeof rawCode === "string" && SAFE_CODE_REGEX.test(rawCode.trim())) {
    return rawCode.trim();
  }
  return null;
}

export function extractStripeWebhookPayload(
  event: VerifiedStripeWebhookEvent,
): ExtractStripeWebhookResult {
  if (!event || typeof event !== "object") {
    return { ok: false, kind: "malformed_event" };
  }
  if (event.livemode !== false) {
    return { ok: false, kind: "livemode_violation" };
  }
  if (
    typeof event.id !== "string" ||
    !STRIPE_PROVIDER_EVENT_ID_REGEX.test(event.id) ||
    typeof event.type !== "string" ||
    event.type.trim().length === 0 ||
    event.type.length > 100 ||
    hasControlChars(event.type) ||
    !event.data ||
    typeof event.data !== "object" ||
    !event.data.object ||
    typeof event.data.object !== "object"
  ) {
    return { ok: false, kind: "malformed_event" };
  }

  const eventType = event.type.trim();
  if (!isSupportedStripeEventType(eventType)) {
    return {
      ok: true,
      event: {
        providerEventId: event.id,
        eventType,
        isSupportedEventType: false,
        sanitizedSummary: {
          providerEventId: event.id,
          eventType,
          livemode: false,
          ignoredUnsupportedEventType: true,
        },
        registrationId: null,
        providerCheckoutSessionId: null,
        providerPaymentIntentId: null,
        providerChargeId: null,
        amountCents: null,
        amountRefundedCents: null,
        currency: null,
        paymentStatus: null,
        failureReasonCode: null,
      },
    };
  }

  const obj = event.data.object;
  const rawRegId = readMetadataString(obj, "oak_registration_id");
  const registrationId = rawRegId && UUID_REGEX.test(rawRegId) ? rawRegId.toLowerCase() : null;
  const rawAttemptKey = readMetadataString(obj, "oak_attempt_key");
  const paymentAttemptIdempotencyKey =
    rawAttemptKey && SAFE_ATTEMPT_KEY_REGEX.test(rawAttemptKey) ? rawAttemptKey : null;

  const rawCurrency = typeof obj.currency === "string" ? obj.currency.trim().toUpperCase() : null;
  const currency = rawCurrency && /^[A-Z]{3}$/.test(rawCurrency) ? rawCurrency : null;

  let providerCheckoutSessionId: string | null = null;
  let providerPaymentIntentId: string | null = null;
  let providerChargeId: string | null = null;
  let amountCents: number | null = null;
  let amountRefundedCents: number | null = null;
  let paymentStatus: string | null = null;
  let failureReasonCode: string | null = null;

  if (eventType === "checkout.session.completed" || eventType === "checkout.session.expired") {
    providerCheckoutSessionId = readSafeProviderId(obj.id);
    providerPaymentIntentId = readSafeProviderId(obj.payment_intent);
    amountCents = readSafeInteger(obj.amount_total);
    paymentStatus =
      typeof obj.payment_status === "string" ? obj.payment_status.trim().toLowerCase() : null;
  } else if (eventType === "payment_intent.payment_failed") {
    providerPaymentIntentId = readSafeProviderId(obj.id);
    amountCents = readSafeInteger(obj.amount);
    failureReasonCode = readSafeFailureCode(obj);
  } else {
    // charge.refunded
    providerChargeId = readSafeProviderId(obj.id);
    providerPaymentIntentId = readSafeProviderId(obj.payment_intent);
    amountCents = readSafeInteger(obj.amount);
    amountRefundedCents = readSafeInteger(obj.amount_refunded);
  }

  return {
    ok: true,
    event: {
      providerEventId: event.id,
      eventType,
      isSupportedEventType: true,
      sanitizedSummary: {
        providerEventId: event.id,
        eventType,
        livemode: false,
        providerCheckoutSessionId,
        providerPaymentIntentId,
        providerChargeId,
        amountCents: amountCents ?? 0,
        currency: currency ?? "EUR",
        registrationId,
        paymentAttemptIdempotencyKey,
      },
      registrationId,
      providerCheckoutSessionId,
      providerPaymentIntentId,
      providerChargeId,
      amountCents,
      amountRefundedCents,
      currency,
      paymentStatus,
      failureReasonCode,
    },
  };
}

export function classifyRefundProviderError(error: unknown): {
  readonly permanent: boolean;
  readonly errorCode: string;
} {
  if (typeof error === "object" && error !== null) {
    const rec = error as { statusCode?: unknown; code?: unknown; name?: unknown };
    const status = typeof rec.statusCode === "number" ? rec.statusCode : null;
    const rawCode =
      typeof rec.code === "string"
        ? rec.code.trim()
        : typeof rec.name === "string"
          ? rec.name.trim()
          : "";
    const errorCode = SAFE_CODE_REGEX.test(rawCode) ? rawCode : "REFUND_REQUEST_FAILED";

    if (
      status !== null &&
      status >= 400 &&
      status < 500 &&
      status !== 408 &&
      status !== 409 &&
      status !== 429
    ) {
      return { permanent: true, errorCode };
    }
    return { permanent: false, errorCode };
  }
  return { permanent: false, errorCode: "REFUND_REQUEST_FAILED" };
}

export function buildLateSettlementRefundIdempotencyKey(providerEventId: string): string {
  return `refund:late_settlement:${providerEventId}`;
}

export function buildOperationalAlert(input: {
  readonly alertId: "AL-01" | "AL-04" | "AL-06";
  readonly severity: "CRITICAL" | "HIGH" | "MEDIUM";
  readonly correlationId: string;
  readonly summaryCode: string;
  readonly nowUtc: Date;
  readonly opaqueContext?: Readonly<Record<string, string | number | boolean | null>>;
}): OperationalAlertPayload {
  return {
    contractVersion: "1.0.0",
    category: "OPERATIONAL_SECURITY_ALERT",
    alertId: input.alertId,
    severity: input.severity,
    emittedAtUtc: input.nowUtc.toISOString(),
    correlationId: input.correlationId,
    module: "payments",
    summaryCode: input.summaryCode.slice(0, 100),
    piiIncluded: false,
    opaqueContext: input.opaqueContext ?? {},
  };
}
