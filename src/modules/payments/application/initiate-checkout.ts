import { isPlainJsonObject } from "@/modules/athlete";
import { emitStructuredLog } from "@/modules/audit-observability";
import {
  assertNonAdminActor,
  hashRateLimitIdentifier,
  type ActorContext,
  type AuthRateLimiter,
} from "@/modules/identity";
import {
  assertRegistrationCheckoutRateLimit,
  reserveRegistrationSlot,
  type RegistrationRepository,
} from "@/modules/registration";
import {
  InitiateCheckoutRequestSchema,
  InitiateCheckoutResponseSchema,
  type InitiateCheckoutResponse,
} from "@/shared/contracts/payments";
import { RegistrationIdParamSchema } from "@/shared/contracts/registration";
import {
  checkoutProviderUnavailableError,
  paymentConflictError,
  paymentMalformedRequestError,
  paymentValidationError,
  type PaymentFieldError,
} from "../domain/payment-errors";
import {
  CHECKOUT_PROVIDER_TIMEOUT_MS,
  PAYMENT_MODE_TEST,
  PAYMENT_STATUS_CREATED,
  buildCheckoutLineItems,
  buildCheckoutReturnUrls,
  buildStripeCheckoutMetadata,
  computeCheckoutSessionExpiresAtUnix,
  evaluateCheckoutSessionSnapshot,
  isInFlightIdempotencyError,
  isValidRequiredCheckoutIdempotencyKey,
  isValidStripeCheckoutSessionId,
  type StripeCheckoutConfigValidationResult,
  type StripeCheckoutGateway,
} from "../domain/payments";
import type { PaymentAttemptRecord, PaymentRepository } from "../infrastructure/payment-repository";

export interface InitiateCheckoutDependencies {
  readonly actor: ActorContext;
  readonly registrationRepository: RegistrationRepository;
  readonly paymentRepository: PaymentRepository;
  readonly rateLimiter: AuthRateLimiter;
  readonly resolveConfig: () => StripeCheckoutConfigValidationResult;
  readonly createGateway: (secretKey: string) => StripeCheckoutGateway;
  readonly gateway?: StripeCheckoutGateway;
  readonly correlationId: string;
  readonly nowUtc: Date;
  readonly idempotencyKey: string | null;
  readonly enforceRateLimit?: boolean;
  readonly providerTimeoutMs?: number;
}

function mapCheckoutFieldErrors(
  issues: readonly { code: string; path: readonly PropertyKey[]; keys?: readonly string[] }[],
): PaymentFieldError[] {
  const byField = new Map<string, PaymentFieldError>();

  for (const issue of issues) {
    if (issue.code === "unrecognized_keys" && issue.keys) {
      for (const rawKey of issue.keys) {
        const key = rawKey.slice(0, 80);
        byField.set(key, {
          field: key,
          code: "UNKNOWN_FIELD",
          messageKey: "oak.errors.fields.unknown",
          userMessageEs: "El campo indicado no está permitido al iniciar el checkout.",
        });
      }
      continue;
    }

    const field = issue.path.join(".").slice(0, 80);
    byField.set(field, {
      field,
      code: "INVALID_PRICE_TIER_ID",
      messageKey: "oak.errors.fields.invalid",
      userMessageEs: "El identificador de tarifa indicado no es un UUID válido.",
    });
  }

  return [...byField.values()];
}

function buildCheckoutResponse(
  attempt: PaymentAttemptRecord,
  checkoutUrl: string,
): InitiateCheckoutResponse {
  return InitiateCheckoutResponseSchema.parse({
    registrationId: attempt.registrationId,
    paymentId: attempt.paymentId,
    status: "PENDING_PAYMENT",
    paymentStatus: PAYMENT_STATUS_CREATED,
    mode: PAYMENT_MODE_TEST,
    checkoutUrl,
    reservedUntilUtc: attempt.reservedUntilUtc,
    pricing: {
      unitAmountCents: attempt.unitAmountCents,
      feeCents: attempt.feeCents,
      totalCents: attempt.amountCents,
      currency: attempt.currency,
    },
  });
}

async function runProviderCallWithTimeout<T>(
  timeoutMs: number,
  fn: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const controller = new AbortController();
  let timerId: ReturnType<typeof setTimeout> | undefined;

  const timeoutPromise = new Promise<never>((_resolve, reject) => {
    timerId = setTimeout(() => {
      const timeoutError = new Error(`Checkout provider timed out after ${String(timeoutMs)}ms.`);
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

async function bestEffortExpireSession(
  gateway: StripeCheckoutGateway,
  sessionId: string,
  timeoutMs: number,
  correlationId: string,
): Promise<void> {
  if (!isValidStripeCheckoutSessionId(sessionId)) {
    return;
  }
  try {
    await runProviderCallWithTimeout(timeoutMs, (signal) =>
      gateway.expireCheckoutSession({ sessionId, signal }),
    );
  } catch {
    emitStructuredLog({
      level: "warn",
      event: "payments.checkout.session_expire_failed",
      correlationId,
      metadataSafe: {
        sessionId,
      },
    });
  }
}

async function safeCompensateHold(
  deps: InitiateCheckoutDependencies,
  userId: string,
  registrationId: string,
  paymentId: string,
): Promise<void> {
  try {
    await deps.paymentRepository.failPaymentAndReleaseHold({
      userId,
      registrationId,
      paymentId,
      correlationId: deps.correlationId,
    });
  } catch {
    emitStructuredLog({
      level: "error",
      event: "payments.checkout.tx_comp_failed",
      correlationId: deps.correlationId,
      metadataSafe: {
        registrationId,
        paymentId,
      },
    });
  }
}

export async function initiateCheckout(
  rawRegistrationId: unknown,
  rawInput: unknown,
  deps: InitiateCheckoutDependencies,
): Promise<InitiateCheckoutResponse> {
  const authenticated = assertNonAdminActor(deps.actor);

  if (deps.enforceRateLimit !== false) {
    assertRegistrationCheckoutRateLimit(
      deps.rateLimiter,
      hashRateLimitIdentifier(`checkout:${authenticated.userId}`),
    );
  }

  const parsedId = RegistrationIdParamSchema.safeParse(rawRegistrationId);
  if (!parsedId.success) {
    throw paymentMalformedRequestError("El identificador de inscripción no es un UUID válido.");
  }

  if (!isValidRequiredCheckoutIdempotencyKey(deps.idempotencyKey)) {
    throw paymentMalformedRequestError(
      "La cabecera Idempotency-Key es obligatoria y debe tener entre 8 y 160 caracteres válidos sin espacios ni datos sensibles.",
    );
  }

  if (!isPlainJsonObject(rawInput)) {
    throw paymentMalformedRequestError();
  }

  const parsedBody = InitiateCheckoutRequestSchema.safeParse(rawInput);
  if (!parsedBody.success) {
    throw paymentValidationError(
      mapCheckoutFieldErrors(
        parsedBody.error.issues as readonly {
          code: string;
          path: readonly PropertyKey[];
          keys?: readonly string[];
        }[],
      ),
    );
  }

  // Fail-closed Stripe test configuration validation strictly BEFORE TX1 slot reservation.
  const configResult = deps.resolveConfig();
  if (!configResult.ok) {
    emitStructuredLog({
      level: "error",
      event: "payments.checkout.config_unavailable",
      correlationId: deps.correlationId,
      metadataSafe: {
        registrationId: parsedId.data,
        reason: configResult.reason,
      },
    });
    throw checkoutProviderUnavailableError();
  }

  const timeoutMs = deps.providerTimeoutMs ?? CHECKOUT_PROVIDER_TIMEOUT_MS;
  const gateway = deps.gateway ?? deps.createGateway(configResult.secretKey);

  // TX1: Atomic slot hold (reuses P4-004 reserveRegistrationSlot without modifying registration module).
  await reserveRegistrationSlot(parsedId.data, {
    actor: authenticated,
    registrationRepository: deps.registrationRepository,
    rateLimiter: deps.rateLimiter,
    correlationId: deps.correlationId,
    nowUtc: deps.nowUtc,
    knownPriceTierId: parsedBody.data.knownPriceTierId,
    enforceRateLimit: false,
  });

  // Create or reuse Payment(CREATED) attempt under canonical lock order.
  const attempt = await deps.paymentRepository.createOrReusePaymentAttempt({
    userId: authenticated.userId,
    registrationId: parsedId.data,
    knownPriceTierId: parsedBody.data.knownPriceTierId,
    correlationId: deps.correlationId,
    nowUtc: deps.nowUtc,
  });

  // Replay path when provider_checkout_session_id is already attached.
  if (attempt.providerCheckoutSessionId !== null) {
    const existingSessionId = attempt.providerCheckoutSessionId;
    let retrieved;
    try {
      retrieved = await runProviderCallWithTimeout(timeoutMs, (signal) =>
        gateway.retrieveCheckoutSession({ sessionId: existingSessionId, signal }),
      );
    } catch {
      emitStructuredLog({
        level: "warn",
        event: "payments.checkout.replay_retrieve_failed",
        correlationId: deps.correlationId,
        metadataSafe: {
          registrationId: attempt.registrationId,
          paymentId: attempt.paymentId,
        },
      });
      throw checkoutProviderUnavailableError();
    }

    const replayEval = evaluateCheckoutSessionSnapshot(retrieved, {
      sessionId: existingSessionId,
      amountCents: attempt.amountCents,
    });

    if (replayEval.kind === "complete") {
      emitStructuredLog({
        level: "info",
        event: "payments.checkout.replay_already_complete",
        correlationId: deps.correlationId,
        metadataSafe: {
          registrationId: attempt.registrationId,
          paymentId: attempt.paymentId,
        },
      });
      throw paymentConflictError(
        "El pago de esta inscripción ya se ha completado y está pendiente de confirmación.",
      );
    }

    if (replayEval.kind !== "open") {
      emitStructuredLog({
        level: "warn",
        event: "payments.checkout.replay_invalid_session",
        correlationId: deps.correlationId,
        metadataSafe: {
          registrationId: attempt.registrationId,
          paymentId: attempt.paymentId,
        },
      });
      throw checkoutProviderUnavailableError();
    }

    return buildCheckoutResponse(attempt, replayEval.checkoutUrl);
  }

  // Create new Stripe Checkout session (test mode, zero PII, monotonic server idempotency key).
  const lineItems = buildCheckoutLineItems({
    eventTitle: attempt.eventTitle,
    modalityName: attempt.modalityName,
    unitAmountCents: attempt.unitAmountCents,
    feeCents: attempt.feeCents,
    totalCents: attempt.amountCents,
    currency: attempt.currency,
  });
  const returnUrls = buildCheckoutReturnUrls({
    appOrigin: configResult.appOrigin,
    eventId: attempt.eventId,
    registrationId: attempt.registrationId,
  });
  const metadata = buildStripeCheckoutMetadata({
    registrationId: attempt.registrationId,
    paymentId: attempt.paymentId,
    eventId: attempt.eventId,
    eventModalityId: attempt.eventModalityId,
    priceTierId: attempt.priceTierId,
    attemptIdempotencyKey: attempt.idempotencyKey,
  });
  const expiresAtUnixSeconds = computeCheckoutSessionExpiresAtUnix(deps.nowUtc);

  let created;
  try {
    created = await runProviderCallWithTimeout(timeoutMs, (signal) =>
      gateway.createCheckoutSession({
        idempotencyKey: attempt.idempotencyKey,
        lineItems,
        metadata,
        successUrl: returnUrls.successUrl,
        cancelUrl: returnUrls.cancelUrl,
        expiresAtUnixSeconds,
        signal,
      }),
    );
  } catch (error) {
    if (isInFlightIdempotencyError(error)) {
      emitStructuredLog({
        level: "warn",
        event: "payments.checkout.in_flight_idempotency_conflict",
        correlationId: deps.correlationId,
        metadataSafe: {
          registrationId: attempt.registrationId,
          paymentId: attempt.paymentId,
        },
      });
      throw checkoutProviderUnavailableError();
    }

    await safeCompensateHold(deps, authenticated.userId, attempt.registrationId, attempt.paymentId);
    emitStructuredLog({
      level: "error",
      event: "payments.checkout.provider_failed_compensated",
      correlationId: deps.correlationId,
      metadataSafe: {
        registrationId: attempt.registrationId,
        paymentId: attempt.paymentId,
      },
    });
    throw checkoutProviderUnavailableError();
  }

  const createdEval = evaluateCheckoutSessionSnapshot(created, {
    amountCents: attempt.amountCents,
  });

  if (createdEval.kind === "complete") {
    throw paymentConflictError(
      "El pago de esta inscripción ya se ha completado y está pendiente de confirmación.",
    );
  }

  if (createdEval.kind !== "open") {
    await bestEffortExpireSession(gateway, created.id, timeoutMs, deps.correlationId);
    await safeCompensateHold(deps, authenticated.userId, attempt.registrationId, attempt.paymentId);
    emitStructuredLog({
      level: "error",
      event: "payments.checkout.invalid_session_compensated",
      correlationId: deps.correlationId,
      metadataSafe: {
        registrationId: attempt.registrationId,
        paymentId: attempt.paymentId,
      },
    });
    throw checkoutProviderUnavailableError();
  }

  try {
    await deps.paymentRepository.attachCheckoutSession({
      userId: authenticated.userId,
      registrationId: attempt.registrationId,
      paymentId: attempt.paymentId,
      providerCheckoutSessionId: created.id,
    });
  } catch {
    await bestEffortExpireSession(gateway, created.id, timeoutMs, deps.correlationId);
    await safeCompensateHold(deps, authenticated.userId, attempt.registrationId, attempt.paymentId);
    emitStructuredLog({
      level: "error",
      event: "payments.checkout.attach_failed_compensated",
      correlationId: deps.correlationId,
      metadataSafe: {
        registrationId: attempt.registrationId,
        paymentId: attempt.paymentId,
      },
    });
    throw checkoutProviderUnavailableError();
  }

  emitStructuredLog({
    level: "info",
    event: "payments.checkout.session_ready",
    correlationId: deps.correlationId,
    metadataSafe: {
      registrationId: attempt.registrationId,
      paymentId: attempt.paymentId,
      mode: PAYMENT_MODE_TEST,
      reusedAttempt: attempt.reusedAttempt,
      createdAttempt: attempt.createdAttempt,
    },
  });

  return buildCheckoutResponse(attempt, createdEval.checkoutUrl);
}
