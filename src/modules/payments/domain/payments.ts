/**
 * Pure domain constants, validators, builders and provider port for P4-005 (UC-PAY-01).
 * ZERO imports from stripe, DB drivers, framework packages or environment modules.
 */
import { detectSensitiveStringIssues } from "@/modules/audit-observability/domain/scrubber";

export const PAYMENT_MODE_TEST = "test" as const;
export const PAYMENT_PROVIDER_STRIPE_TEST = "stripe_test" as const;
export const PAYMENT_STATUS_CREATED = "CREATED" as const;
export const PAYMENT_CURRENCY_EUR = "EUR" as const;

export const CHECKOUT_IDEMPOTENCY_KEY_MIN_LENGTH = 8;
export const CHECKOUT_IDEMPOTENCY_KEY_MAX_LENGTH = 160;
export const CHECKOUT_SESSION_TTL_SECONDS = 1800;
export const CHECKOUT_PROVIDER_TIMEOUT_MS = 5_000;
export const STRIPE_CHECKOUT_HOSTNAME = "checkout.stripe.com" as const;
export const STRIPE_CHECKOUT_SESSION_ID_REGEX = /^cs_test_[A-Za-z0-9_]+$/;
export const STRIPE_CHECKOUT_SESSION_ID_MAX_LENGTH = 128;

export interface StripeCheckoutLineItem {
  readonly name: string;
  readonly unitAmountCents: number;
  readonly quantity: 1;
  readonly currency: "eur";
}

export interface StripeCheckoutOpaqueMetadata {
  readonly oak_registration_id: string;
  readonly oak_payment_id: string;
  readonly oak_event_id: string;
  readonly oak_event_modality_id: string;
  readonly oak_price_tier_id: string;
  readonly oak_attempt_key: string;
  readonly oak_mode: "test";
}

export interface CreateStripeCheckoutSessionInput {
  readonly idempotencyKey: string;
  readonly lineItems: readonly StripeCheckoutLineItem[];
  readonly metadata: StripeCheckoutOpaqueMetadata;
  readonly successUrl: string;
  readonly cancelUrl: string;
  readonly expiresAtUnixSeconds: number;
  readonly signal?: AbortSignal;
}

export interface RetrieveStripeCheckoutSessionInput {
  readonly sessionId: string;
  readonly signal?: AbortSignal;
}

export interface ExpireStripeCheckoutSessionInput {
  readonly sessionId: string;
  readonly signal?: AbortSignal;
}

export interface StripeCheckoutSessionSnapshot {
  readonly id: string;
  readonly status: string | null;
  readonly mode: string;
  readonly livemode: boolean;
  readonly currency: string | null;
  readonly amountTotal: number | null;
  readonly url: string | null;
}

export interface StripeCheckoutGateway {
  createCheckoutSession(
    input: CreateStripeCheckoutSessionInput,
  ): Promise<StripeCheckoutSessionSnapshot>;
  retrieveCheckoutSession(
    input: RetrieveStripeCheckoutSessionInput,
  ): Promise<StripeCheckoutSessionSnapshot>;
  expireCheckoutSession(input: ExpireStripeCheckoutSessionInput): Promise<void>;
}

export interface StripeCheckoutRawConfig {
  readonly appEnv: string | undefined;
  readonly enableLivePayments: string | undefined;
  readonly stripeSecretKey: string | undefined;
  readonly stripePublishableKey: string | undefined;
  readonly stripeWebhookSecret: string | undefined;
  readonly appUrl: string | undefined;
  readonly isLiveStripeKey: (value: string) => boolean;
}

export type StripeCheckoutConfigFailureReason =
  | "live_payments_enabled"
  | "live_key_detected"
  | "missing_or_invalid_secret_key"
  | "invalid_app_url";

export type StripeCheckoutConfigValidationResult =
  | {
      readonly ok: true;
      readonly secretKey: string;
      readonly appOrigin: string;
    }
  | {
      readonly ok: false;
      readonly reason: StripeCheckoutConfigFailureReason;
    };

export function hasForbiddenControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) {
      return true;
    }
  }
  return false;
}

export function hasForbiddenControlOrHtmlChars(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f || code === 0x3c || code === 0x3e) {
      return true;
    }
  }
  return false;
}

export function isValidRequiredCheckoutIdempotencyKey(rawValue: string | null): boolean {
  if (rawValue === null || hasForbiddenControlChars(rawValue)) {
    return false;
  }
  const trimmed = rawValue.trim();
  if (
    trimmed.length < CHECKOUT_IDEMPOTENCY_KEY_MIN_LENGTH ||
    trimmed.length > CHECKOUT_IDEMPOTENCY_KEY_MAX_LENGTH
  ) {
    return false;
  }
  if (hasForbiddenControlOrHtmlChars(trimmed) || /\s/.test(trimmed) || trimmed.includes("@")) {
    return false;
  }
  return detectSensitiveStringIssues(trimmed).length === 0;
}

export function isValidStripeCheckoutSessionId(value: string): boolean {
  return (
    value.length <= STRIPE_CHECKOUT_SESSION_ID_MAX_LENGTH &&
    STRIPE_CHECKOUT_SESSION_ID_REGEX.test(value)
  );
}

export function isValidStripeCheckoutUrl(rawUrl: string | null | undefined): rawUrl is string {
  if (typeof rawUrl !== "string" || rawUrl.length === 0 || rawUrl.length > 2048) {
    return false;
  }
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return false;
  }
  return (
    parsed.protocol === "https:" &&
    parsed.hostname.toLowerCase() === STRIPE_CHECKOUT_HOSTNAME &&
    parsed.port === "" &&
    parsed.username === "" &&
    parsed.password === ""
  );
}

export function validateStripeCheckoutConfig(
  input: StripeCheckoutRawConfig,
): StripeCheckoutConfigValidationResult {
  if (input.enableLivePayments?.trim() === "true") {
    return { ok: false, reason: "live_payments_enabled" };
  }

  const secretRaw = input.stripeSecretKey ?? "";
  const publishableRaw = input.stripePublishableKey ?? "";
  const webhookRaw = input.stripeWebhookSecret ?? "";

  if (
    input.isLiveStripeKey(secretRaw) ||
    input.isLiveStripeKey(publishableRaw) ||
    input.isLiveStripeKey(webhookRaw)
  ) {
    return { ok: false, reason: "live_key_detected" };
  }

  if (
    !secretRaw.startsWith("sk_test_") ||
    secretRaw.length <= 8 ||
    /\s/.test(secretRaw) ||
    hasForbiddenControlChars(secretRaw)
  ) {
    return { ok: false, reason: "missing_or_invalid_secret_key" };
  }

  const appUrlRaw = (input.appUrl ?? "").trim();
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(appUrlRaw);
  } catch {
    return { ok: false, reason: "invalid_app_url" };
  }

  const normalizedEnv = (input.appEnv ?? "").trim();
  const allowsHttp = normalizedEnv === "local" || normalizedEnv === "test";
  const protocolAllowed =
    parsedUrl.protocol === "https:" || (allowsHttp && parsedUrl.protocol === "http:");

  if (
    !protocolAllowed ||
    parsedUrl.username !== "" ||
    parsedUrl.password !== "" ||
    parsedUrl.search !== "" ||
    parsedUrl.hash !== ""
  ) {
    return { ok: false, reason: "invalid_app_url" };
  }

  return {
    ok: true,
    secretKey: secretRaw,
    appOrigin: parsedUrl.origin,
  };
}

export function buildCheckoutLineItems(input: {
  readonly eventTitle: string;
  readonly modalityName: string;
  readonly unitAmountCents: number;
  readonly feeCents: number;
  readonly totalCents: number;
  readonly currency: string;
}): StripeCheckoutLineItem[] {
  if (
    input.currency !== PAYMENT_CURRENCY_EUR ||
    !Number.isSafeInteger(input.unitAmountCents) ||
    !Number.isSafeInteger(input.feeCents) ||
    !Number.isSafeInteger(input.totalCents) ||
    input.unitAmountCents < 0 ||
    input.feeCents < 0 ||
    input.totalCents <= 0 ||
    input.unitAmountCents + input.feeCents !== input.totalCents
  ) {
    throw new Error("Invalid EUR checkout pricing breakdown.");
  }

  const items: StripeCheckoutLineItem[] = [];
  if (input.unitAmountCents > 0) {
    const cleanLabel = `${input.eventTitle} — ${input.modalityName}`.trim().slice(0, 200);
    items.push({
      name: cleanLabel,
      unitAmountCents: input.unitAmountCents,
      quantity: 1,
      currency: "eur",
    });
  }
  if (input.feeCents > 0) {
    items.push({
      name: "Gastos de gestión OAK",
      unitAmountCents: input.feeCents,
      quantity: 1,
      currency: "eur",
    });
  }
  return items;
}

export function buildCheckoutReturnUrls(input: {
  readonly appOrigin: string;
  readonly eventId: string;
  readonly registrationId: string;
}): {
  readonly successUrl: string;
  readonly cancelUrl: string;
} {
  return {
    successUrl: `${input.appOrigin}/inscripciones/${input.eventId}/resultado?registrationId=${input.registrationId}&session_id={CHECKOUT_SESSION_ID}`,
    cancelUrl: `${input.appOrigin}/inscripciones/${input.eventId}/pago?draftId=${input.registrationId}&checkout=cancelled`,
  };
}

export function buildStripeCheckoutMetadata(input: {
  readonly registrationId: string;
  readonly paymentId: string;
  readonly eventId: string;
  readonly eventModalityId: string;
  readonly priceTierId: string;
  readonly attemptIdempotencyKey: string;
}): StripeCheckoutOpaqueMetadata {
  return {
    oak_registration_id: input.registrationId,
    oak_payment_id: input.paymentId,
    oak_event_id: input.eventId,
    oak_event_modality_id: input.eventModalityId,
    oak_price_tier_id: input.priceTierId,
    oak_attempt_key: input.attemptIdempotencyKey,
    oak_mode: PAYMENT_MODE_TEST,
  };
}

export function computeCheckoutSessionExpiresAtUnix(nowUtc: Date): number {
  return Math.floor(nowUtc.getTime() / 1000) + CHECKOUT_SESSION_TTL_SECONDS;
}

export type RetrievedCheckoutSessionEvaluation =
  | { readonly kind: "open"; readonly checkoutUrl: string }
  | { readonly kind: "complete" }
  | { readonly kind: "invalid" };

export function evaluateCheckoutSessionSnapshot(
  session: StripeCheckoutSessionSnapshot,
  expected: {
    readonly sessionId?: string;
    readonly amountCents: number;
  },
): RetrievedCheckoutSessionEvaluation {
  const matchesId = expected.sessionId === undefined || session.id === expected.sessionId;
  if (
    !matchesId ||
    !isValidStripeCheckoutSessionId(session.id) ||
    session.livemode !== false ||
    session.mode !== "payment" ||
    session.currency?.toLowerCase() !== "eur" ||
    session.amountTotal !== expected.amountCents
  ) {
    return { kind: "invalid" };
  }

  if (session.status === "complete") {
    return { kind: "complete" };
  }
  if (session.status === "open" && isValidStripeCheckoutUrl(session.url)) {
    return { kind: "open", checkoutUrl: session.url };
  }
  return { kind: "invalid" };
}

export function isInFlightIdempotencyError(error: unknown): boolean {
  if (typeof error !== "object" || error === null) {
    return false;
  }
  const record = error as {
    type?: unknown;
    rawType?: unknown;
    code?: unknown;
    statusCode?: unknown;
  };
  return (
    record.type === "StripeIdempotencyError" ||
    record.rawType === "idempotency_error" ||
    record.code === "idempotency_error" ||
    record.statusCode === 409
  );
}
