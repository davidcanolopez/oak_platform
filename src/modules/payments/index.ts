import {
  CORRELATION_ID_ALIAS_HEADER,
  CORRELATION_ID_HEADER,
  emitStructuredLog,
  resolveCorrelationId,
} from "@/modules/audit-observability";
import {
  assertNonAdminActor,
  assertSameOriginMutation,
  extractClientIp,
  hashRateLimitIdentifier,
  requireNonAdminActorFromRequest,
  type ActorContext,
  type AuthRateLimiter,
  type AuthenticatedActorContext,
  type IdentityRuntimeOverrides,
} from "@/modules/identity";
import {
  RegistrationDomainError,
  assertRegistrationCheckoutRateLimit,
  assertRegistrationReadRateLimit,
  createPgRegistrationRepository,
  getDefaultRegistrationRateLimiter,
  type RegistrationRepository,
} from "@/modules/registration";
import { createOakErrorEnvelope, toOakErrorEnvelope } from "@/shared/contracts/http-errors";
import { getPublicEnv } from "@/shared/public-env";
import { getCheckoutOutcome } from "./application/get-checkout-outcome";
import { initiateCheckout } from "./application/initiate-checkout";
import { processStripeWebhook } from "./application/process-stripe-webhook";
import { PaymentDomainError, paymentMalformedRequestError } from "./domain/payment-errors";
import {
  isValidRequiredCheckoutIdempotencyKey,
  type StripeCheckoutConfigValidationResult,
  type StripeCheckoutGateway,
} from "./domain/payments";
import type {
  StripeWebhookConfigValidationResult,
  StripeWebhookGateway,
} from "./domain/webhook-policy";
import {
  createPgPaymentRepository,
  type CheckoutOutcomeRepository,
  type PaymentRepository,
} from "./infrastructure/payment-repository";
import {
  createPgPaymentWebhookRepository,
  type PaymentWebhookRepository,
} from "./infrastructure/payment-webhook-repository";
import { resolveStripeCheckoutConfig } from "./infrastructure/stripe-checkout-config";
import { createStripeCheckoutGateway } from "./infrastructure/stripe-checkout-gateway";
import { resolveStripeWebhookConfig } from "./infrastructure/stripe-webhook-config";
import { createStripeWebhookGateway } from "./infrastructure/stripe-webhook-gateway";
import {
  assertStripeWebhookIngressRateLimit,
  getDefaultWebhookRateLimiter,
} from "./infrastructure/webhook-rate-limit";

export {
  CHECKOUT_IDEMPOTENCY_KEY_MAX_LENGTH,
  CHECKOUT_IDEMPOTENCY_KEY_MIN_LENGTH,
  CHECKOUT_PROVIDER_TIMEOUT_MS,
  CHECKOUT_SESSION_TTL_SECONDS,
  PAYMENT_CURRENCY_EUR,
  PAYMENT_MODE_TEST,
  PAYMENT_PROVIDER_STRIPE_TEST,
  PAYMENT_STATUS_CREATED,
  STRIPE_CHECKOUT_HOSTNAME,
  STRIPE_CHECKOUT_SESSION_ID_MAX_LENGTH,
  STRIPE_CHECKOUT_SESSION_ID_REGEX,
  buildCheckoutLineItems,
  buildCheckoutReturnUrls,
  buildStripeCheckoutMetadata,
  computeCheckoutSessionExpiresAtUnix,
  evaluateCheckoutSessionSnapshot,
  hasForbiddenControlChars,
  hasForbiddenControlOrHtmlChars,
  isInFlightIdempotencyError,
  isValidRequiredCheckoutIdempotencyKey,
  isValidStripeCheckoutSessionId,
  isValidStripeCheckoutUrl,
  validateStripeCheckoutConfig,
  type CreateStripeCheckoutSessionInput,
  type ExpireStripeCheckoutSessionInput,
  type RetrieveStripeCheckoutSessionInput,
  type RetrievedCheckoutSessionEvaluation,
  type StripeCheckoutConfigFailureReason,
  type StripeCheckoutConfigValidationResult,
  type StripeCheckoutGateway,
  type StripeCheckoutLineItem,
  type StripeCheckoutOpaqueMetadata,
  type StripeCheckoutRawConfig,
  type StripeCheckoutSessionSnapshot,
} from "./domain/payments";
export {
  CHECKOUT_PROVIDER_UNAVAILABLE_MESSAGE_ES,
  PaymentDomainError,
  checkoutOutcomeNotFoundError,
  checkoutProviderUnavailableError,
  mapPaymentRpcError,
  paymentConflictError,
  paymentMalformedRequestError,
  paymentNotFoundError,
  paymentSessionMismatchError,
  paymentValidationError,
  webhookConfigUnavailableError,
  webhookSignatureInvalidError,
  webhookUnprocessableError,
  type PaymentDomainErrorOptions,
  type PaymentFieldError,
} from "./domain/payment-errors";
export {
  CHECKOUT_OUTCOME_COMMUNICATION_STATUSES,
  PAYMENT_STATUSES,
  evaluateCheckoutOutcome,
  normalizeOutcomeCommunicationStatus,
  type CheckoutOutcomeCommunicationStatus,
  type CheckoutOutcomeEvaluation,
  type CheckoutOutcomeEvaluationInput,
  type PaymentStatus,
} from "./domain/checkout-outcome";
export {
  LATE_SETTLEMENT_COMPENSATION_STATUSES,
  LATE_SETTLEMENT_CONFLICT_REASONS,
  STRIPE_PROVIDER_EVENT_ID_REGEX,
  STRIPE_SUPPORTED_EVENT_TYPES,
  STRIPE_WEBHOOK_ACK_STATUSES,
  STRIPE_WEBHOOK_MAX_BODY_BYTES,
  STRIPE_WEBHOOK_SECRET_REGEX,
  STRIPE_WEBHOOK_TIMEOUT_MS,
  STRIPE_WEBHOOK_TOLERANCE_SECONDS,
  buildLateSettlementRefundIdempotencyKey,
  buildOperationalAlert,
  classifyRefundProviderError,
  extractStripeWebhookPayload,
  isSupportedStripeEventType,
  isValidStripeWebhookSecret,
  validateStripeWebhookConfig,
  type CreateStripeRefundInput,
  type CreateStripeRefundResult,
  type ExtractStripeWebhookResult,
  type ExtractedStripeWebhookEvent,
  type LateSettlementCompensationStatus,
  type LateSettlementConflictReason,
  type OperationalAlertPayload,
  type StripeSanitizedSummary,
  type StripeSupportedEventType,
  type StripeWebhookAckStatus,
  type StripeWebhookConfigFailureReason,
  type StripeWebhookConfigValidationResult,
  type StripeWebhookGateway,
  type StripeWebhookRawConfig,
  type VerifiedStripeWebhookEvent,
  type VerifyStripeWebhookInput,
} from "./domain/webhook-policy";
export {
  getCheckoutOutcome,
  type GetCheckoutOutcomeDependencies,
} from "./application/get-checkout-outcome";
export {
  initiateCheckout,
  type InitiateCheckoutDependencies,
} from "./application/initiate-checkout";
export {
  processStripeWebhook,
  type ProcessStripeWebhookDependencies,
} from "./application/process-stripe-webhook";
export {
  createPgPaymentRepository,
  type AttachCheckoutSessionInput,
  type AttachCheckoutSessionResult,
  type CheckoutOutcomeRecord,
  type CheckoutOutcomeRepository,
  type CreateOrReusePaymentAttemptInput,
  type FailPaymentAndReleaseHoldInput,
  type FailPaymentAndReleaseHoldResult,
  type GetCheckoutOutcomeInput,
  type PaymentAndOutcomeRepository,
  type PaymentAttemptRecord,
  type PaymentRepository,
} from "./infrastructure/payment-repository";
export {
  createPgPaymentWebhookRepository,
  type MarkRefundInitiatedRepoInput,
  type MarkRefundInitiatedRepoResult,
  type PaymentWebhookRepository,
  type ProcessWebhookEventRepoInput,
  type ProcessWebhookEventRepoResult,
  type RecordCompensationFailureRepoInput,
  type RecordCompensationFailureRepoResult,
} from "./infrastructure/payment-webhook-repository";
export {
  resolveStripeCheckoutConfig,
  type StripeCheckoutEnvInput,
} from "./infrastructure/stripe-checkout-config";
export {
  createStripeCheckoutGateway,
  type CreateStripeCheckoutGatewayOptions,
} from "./infrastructure/stripe-checkout-gateway";
export { resolveStripeWebhookConfig } from "./infrastructure/stripe-webhook-config";
export {
  createStripeWebhookGateway,
  type CreateStripeWebhookGatewayOptions,
} from "./infrastructure/stripe-webhook-gateway";
export {
  STRIPE_WEBHOOK_RATE_LIMIT_POLICIES,
  assertStripeWebhookIngressRateLimit,
  assertStripeWebhookInvalidSignatureRateLimit,
  getDefaultWebhookRateLimiter,
  resetWebhookRateLimiterForTests,
} from "./infrastructure/webhook-rate-limit";

export interface PaymentsRuntimeOverrides {
  readonly actor?: ActorContext;
  readonly identityOverrides?: IdentityRuntimeOverrides;
  readonly registrationRepository?: RegistrationRepository;
  readonly paymentRepository?: PaymentRepository;
  readonly checkoutOutcomeRepository?: CheckoutOutcomeRepository;
  readonly rateLimiter?: AuthRateLimiter;
  readonly resolveConfig?: () => StripeCheckoutConfigValidationResult;
  readonly createGateway?: (secretKey: string) => StripeCheckoutGateway;
  readonly gateway?: StripeCheckoutGateway;
  readonly appUrl?: string;
  readonly appEnv?: string;
  readonly nowUtc?: Date;
  readonly providerTimeoutMs?: number;
}

export interface StripeWebhookRuntimeOverrides {
  readonly webhookRepository?: PaymentWebhookRepository;
  readonly rateLimiter?: AuthRateLimiter;
  readonly resolveConfig?: () => StripeWebhookConfigValidationResult;
  readonly createGateway?: (secretKey: string | null) => StripeWebhookGateway;
  readonly gateway?: StripeWebhookGateway;
  readonly nowUtc?: Date;
  readonly providerTimeoutMs?: number;
  readonly toleranceSeconds?: number;
}

export interface PaymentsRouteResult {
  readonly status: number;
  readonly body: unknown;
  readonly headers: Record<string, string>;
}

const UUID_PARAM_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function buildBaseHeaders(correlationId: string): Record<string, string> {
  return {
    "Cache-Control": "no-store",
    Vary: "Cookie",
    [CORRELATION_ID_HEADER]: correlationId,
    [CORRELATION_ID_ALIAS_HEADER]: correlationId,
  };
}

function buildWebhookHeaders(correlationId: string): Record<string, string> {
  return {
    "Cache-Control": "no-store",
    [CORRELATION_ID_HEADER]: correlationId,
    [CORRELATION_ID_ALIAS_HEADER]: correlationId,
  };
}

function mapPaymentsError(
  error: unknown,
  correlationId: string,
): {
  readonly httpStatus: number;
  readonly envelope: ReturnType<typeof createOakErrorEnvelope>;
  readonly retryAfterSeconds?: number;
} {
  if (error instanceof PaymentDomainError) {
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
    };
  }
  if (error instanceof RegistrationDomainError) {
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

function buildErrorResult(
  error: unknown,
  correlationId: string,
  baseHeaders: Record<string, string>,
): PaymentsRouteResult {
  const mapped = mapPaymentsError(error, correlationId);
  if (mapped.httpStatus >= 500) {
    emitStructuredLog({
      level: "error",
      event: "payments.route.error",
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
  overrides?: PaymentsRuntimeOverrides,
): Promise<AuthenticatedActorContext> {
  if (overrides?.actor) {
    return assertNonAdminActor(overrides.actor);
  }
  return requireNonAdminActorFromRequest(request, overrides?.identityOverrides);
}

async function parseRequiredJsonBody(request: Request): Promise<unknown> {
  let rawText: string;
  try {
    rawText = await request.text();
  } catch {
    throw paymentMalformedRequestError();
  }

  if (rawText.trim().length === 0) {
    throw paymentMalformedRequestError();
  }

  try {
    return JSON.parse(rawText) as unknown;
  } catch {
    throw paymentMalformedRequestError();
  }
}

export async function executeInitiateCheckoutRoute(
  request: Request,
  registrationId: string,
  overrides?: PaymentsRuntimeOverrides,
): Promise<PaymentsRouteResult> {
  const correlationId = resolveCorrelationId(request.headers);
  const baseHeaders = buildBaseHeaders(correlationId);

  try {
    // 1) Same-origin CSRF protection (403).
    const allowedOrigin = overrides?.appUrl ?? getPublicEnv().NEXT_PUBLIC_APP_URL;
    assertSameOriginMutation(request, {
      allowedOrigin,
      appEnv: overrides?.appEnv,
    });

    // 2) Authenticated non-ADMIN actor check (401/403).
    const authenticatedActor = await resolveAuthenticatedNonAdminActor(request, overrides);

    // 3) Per-user checkout rate limit (429 + Retry-After).
    const rateLimiter = overrides?.rateLimiter ?? getDefaultRegistrationRateLimiter();
    assertRegistrationCheckoutRateLimit(
      rateLimiter,
      hashRateLimitIdentifier(`checkout:${authenticatedActor.userId}`),
    );

    // 4) Path UUID + Idempotency-Key (400) + JSON body (400/422).
    if (!UUID_PARAM_REGEX.test(registrationId.trim())) {
      throw paymentMalformedRequestError("El identificador de inscripción no es un UUID válido.");
    }

    const idempotencyKey = request.headers.get("idempotency-key");
    if (!isValidRequiredCheckoutIdempotencyKey(idempotencyKey)) {
      throw paymentMalformedRequestError(
        "La cabecera Idempotency-Key es obligatoria y debe tener entre 8 y 160 caracteres válidos sin espacios ni datos sensibles.",
      );
    }

    const rawBody = await parseRequiredJsonBody(request);

    // 5) Fail-closed Stripe test config check (inside initiateCheckout before TX1) -> 503.
    const responseBody = await initiateCheckout(registrationId, rawBody, {
      actor: authenticatedActor,
      registrationRepository: overrides?.registrationRepository ?? createPgRegistrationRepository(),
      paymentRepository: overrides?.paymentRepository ?? createPgPaymentRepository(),
      rateLimiter,
      resolveConfig: overrides?.resolveConfig ?? (() => resolveStripeCheckoutConfig()),
      createGateway:
        overrides?.createGateway ??
        ((secretKey: string) => createStripeCheckoutGateway({ secretKey })),
      gateway: overrides?.gateway,
      correlationId,
      nowUtc: overrides?.nowUtc ?? new Date(),
      idempotencyKey,
      enforceRateLimit: false,
      providerTimeoutMs: overrides?.providerTimeoutMs,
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

export async function executeStripeWebhookRoute(
  request: Request,
  overrides?: StripeWebhookRuntimeOverrides,
): Promise<PaymentsRouteResult> {
  const correlationId = resolveCorrelationId(request.headers);
  const baseHeaders = buildWebhookHeaders(correlationId);

  try {
    // No Origin/CSRF or cookie check on signed Stripe webhook ingress.
    const rateLimiter = overrides?.rateLimiter ?? getDefaultWebhookRateLimiter();
    const clientIp = extractClientIp(request.headers);
    const hashedClientIp = hashRateLimitIdentifier(`stripe-webhook:${clientIp}`);
    assertStripeWebhookIngressRateLimit(rateLimiter, hashedClientIp);

    let rawBody: string;
    try {
      rawBody = await request.text();
    } catch {
      throw paymentMalformedRequestError("No se ha podido leer el cuerpo del webhook.");
    }

    const responseBody = await processStripeWebhook({
      rawBody,
      signatureHeader: request.headers.get("stripe-signature"),
      hashedClientIp,
      rateLimiter,
      webhookRepository: overrides?.webhookRepository ?? createPgPaymentWebhookRepository(),
      resolveConfig: overrides?.resolveConfig ?? (() => resolveStripeWebhookConfig()),
      createGateway:
        overrides?.createGateway ??
        ((secretKey: string | null) => createStripeWebhookGateway({ secretKey })),
      gateway: overrides?.gateway,
      correlationId,
      nowUtc: overrides?.nowUtc ?? new Date(),
      providerTimeoutMs: overrides?.providerTimeoutMs,
      toleranceSeconds: overrides?.toleranceSeconds,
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

export async function executeGetCheckoutOutcomeRoute(
  request: Request,
  registrationId: string,
  overrides?: PaymentsRuntimeOverrides,
): Promise<PaymentsRouteResult> {
  const correlationId = resolveCorrelationId(request.headers);
  const baseHeaders = buildBaseHeaders(correlationId);

  try {
    // 1) SSR auth mandatory (401 anon) and ADMIN denied (403).
    const authenticatedActor = await resolveAuthenticatedNonAdminActor(request, overrides);

    // 2) athlete-read-60rpm per hashed userId (429 + Retry-After).
    const rateLimiter = overrides?.rateLimiter ?? getDefaultRegistrationRateLimiter();
    assertRegistrationReadRateLimit(
      rateLimiter,
      hashRateLimitIdentifier(`athlete-read:${authenticatedActor.userId}`),
    );

    // 3) Strict UUID validation (400). All query params (?status=success, etc.) are ignored.
    if (!UUID_PARAM_REGEX.test(registrationId.trim())) {
      throw paymentMalformedRequestError("El identificador de inscripción no es un UUID válido.");
    }

    const responseBody = await getCheckoutOutcome(registrationId, {
      actor: authenticatedActor,
      paymentRepository: overrides?.checkoutOutcomeRepository ?? createPgPaymentRepository(),
      rateLimiter,
      nowUtc: overrides?.nowUtc ?? new Date(),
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
