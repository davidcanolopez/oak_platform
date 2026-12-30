import {
  assertNonAdminActor,
  hashRateLimitIdentifier,
  type ActorContext,
  type AuthRateLimiter,
} from "@/modules/identity";
import { assertRegistrationReadRateLimit } from "@/modules/registration";
import {
  CheckoutOutcomeResponseSchema,
  type CheckoutOutcomeResponse,
} from "@/shared/contracts/payments";
import { RegistrationIdParamSchema } from "@/shared/contracts/registration";
import {
  evaluateCheckoutOutcome,
  normalizeOutcomeCommunicationStatus,
} from "../domain/checkout-outcome";
import {
  checkoutOutcomeNotFoundError,
  paymentMalformedRequestError,
} from "../domain/payment-errors";
import type { CheckoutOutcomeRepository } from "../infrastructure/payment-repository";

export interface GetCheckoutOutcomeDependencies {
  readonly actor: ActorContext;
  readonly paymentRepository: CheckoutOutcomeRepository;
  readonly rateLimiter: AuthRateLimiter;
  readonly nowUtc: Date;
  readonly enforceRateLimit?: boolean;
}

export async function getCheckoutOutcome(
  rawRegistrationId: unknown,
  deps: GetCheckoutOutcomeDependencies,
): Promise<CheckoutOutcomeResponse> {
  const authenticated = assertNonAdminActor(deps.actor);

  if (deps.enforceRateLimit !== false) {
    assertRegistrationReadRateLimit(
      deps.rateLimiter,
      hashRateLimitIdentifier(`athlete-read:${authenticated.userId}`),
    );
  }

  const parsedId = RegistrationIdParamSchema.safeParse(rawRegistrationId);
  if (!parsedId.success) {
    throw paymentMalformedRequestError("El identificador de inscripción no es un UUID válido.");
  }

  const record = await deps.paymentRepository.getCheckoutOutcome({
    actorUserId: authenticated.userId,
    registrationId: parsedId.data,
  });

  if (!record) {
    throw checkoutOutcomeNotFoundError();
  }

  const eventOpenForRetry =
    record.orgStatus === "ACTIVE" &&
    record.eventStatus === "PUBLISHED" &&
    record.registrationClosesAtUtc !== null &&
    Date.parse(record.registrationClosesAtUtc) > deps.nowUtc.getTime();

  const evaluated = evaluateCheckoutOutcome({
    registrationStatus: record.registrationStatus,
    paymentStatus: record.paymentStatus,
    totalCents: record.totalCents,
    reservedUntilUtc: record.reservedUntilUtc,
    eventOpenForRetry,
    nowUtc: deps.nowUtc,
  });

  return CheckoutOutcomeResponseSchema.parse({
    registrationId: record.registrationId,
    registrationCode: record.registrationCode,
    registrationStatus: record.registrationStatus,
    paymentStatus: record.paymentStatus,
    communicationStatus: normalizeOutcomeCommunicationStatus(record.communicationStatus),
    pricing: {
      unitAmountCents: record.unitAmountCents,
      feeCents: record.feeCents,
      totalCents: record.totalCents,
      currency: record.currency,
    },
    reservedUntilUtc: record.reservedUntilUtc,
    canRetryPayment: evaluated.canRetryPayment,
    userStatusMessageEs: evaluated.userStatusMessageEs,
  });
}
