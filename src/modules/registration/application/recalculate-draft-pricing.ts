import { emitStructuredLog } from "@/modules/audit-observability";
import {
  assertNonAdminActor,
  hashRateLimitIdentifier,
  type ActorContext,
  type AuthRateLimiter,
} from "@/modules/identity";
import {
  RegistrationDetailResponseSchema,
  RegistrationIdParamSchema,
  type RegistrationDetailResponse,
} from "@/shared/contracts/registration";
import { recomputePricingBreakdown } from "../domain/pricing";
import {
  registrationDraftExpiredError,
  registrationForbiddenError,
  registrationMalformedRequestError,
  registrationNotDraftError,
  registrationNotFoundError,
} from "../domain/registration-errors";
import { assertRegistrationWriteRateLimit } from "../infrastructure/registration-rate-limiter";
import type { RegistrationRepository } from "../infrastructure/registration-repository";

export interface RecalculateDraftPricingDependencies {
  readonly actor: ActorContext;
  readonly registrationRepository: RegistrationRepository;
  readonly rateLimiter: AuthRateLimiter;
  readonly correlationId: string;
  readonly nowUtc: Date;
  readonly enforceRateLimit?: boolean;
}

export interface RecalculateDraftPricingResult {
  readonly registration: RegistrationDetailResponse;
  readonly changed: boolean;
  readonly previousPriceTierId: string;
  readonly previousTotalCents: number;
  readonly isFree: boolean;
}

export async function recalculateDraftPricing(
  rawRegistrationId: unknown,
  deps: RecalculateDraftPricingDependencies,
): Promise<RecalculateDraftPricingResult> {
  const authenticated = assertNonAdminActor(deps.actor);

  if (deps.enforceRateLimit !== false) {
    assertRegistrationWriteRateLimit(
      deps.rateLimiter,
      hashRateLimitIdentifier(`registration-write:${authenticated.userId}`),
    );
  }

  const parsedId = RegistrationIdParamSchema.safeParse(rawRegistrationId);
  if (!parsedId.success) {
    throw registrationMalformedRequestError(
      "El identificador de inscripción no es un UUID válido.",
    );
  }

  let detail: RegistrationDetailResponse;
  let changed: boolean;
  let previousPriceTierId: string;
  let previousTotalCents: number;

  if (deps.registrationRepository.refreshDraftPricing) {
    const repoResult = await deps.registrationRepository.refreshDraftPricing({
      userId: authenticated.userId,
      registrationId: parsedId.data,
      correlationId: deps.correlationId,
      nowUtc: deps.nowUtc,
    });

    switch (repoResult.kind) {
      case "not_found":
        throw registrationNotFoundError();
      case "forbidden":
        throw registrationForbiddenError();
      case "not_draft":
        throw registrationNotDraftError();
      case "draft_expired":
        throw registrationDraftExpiredError();
      case "refreshed":
        detail = repoResult.detail;
        changed = repoResult.changed;
        previousPriceTierId = repoResult.previousPriceTierId;
        previousTotalCents = repoResult.previousTotalCents;
        break;
    }
  } else {
    const current = await deps.registrationRepository.getRegistrationDetail({
      userId: authenticated.userId,
      registrationId: parsedId.data,
      nowUtc: deps.nowUtc,
    });

    switch (current.kind) {
      case "not_found":
        throw registrationNotFoundError();
      case "forbidden":
        throw registrationForbiddenError();
      case "draft_expired":
        throw registrationDraftExpiredError();
      case "found":
        break;
    }

    if (current.detail.status !== "DRAFT") {
      throw registrationNotDraftError();
    }

    const updated = await deps.registrationRepository.updateDraftModality({
      userId: authenticated.userId,
      registrationId: parsedId.data,
      eventModalityId: current.detail.eventModalityId,
      correlationId: deps.correlationId,
      nowUtc: deps.nowUtc,
    });

    detail = updated.detail;
    changed = updated.changed;
    previousPriceTierId = current.detail.priceTierId;
    previousTotalCents = current.detail.pricing.totalCents;
  }

  const responsePayload = RegistrationDetailResponseSchema.parse(detail);
  const breakdown = recomputePricingBreakdown({
    id: responsePayload.priceTierId,
    amountCents: responsePayload.pricing.unitAmountCents,
    managementFeeCents: responsePayload.pricing.feeCents,
    totalCents: responsePayload.pricing.totalCents,
    currency: responsePayload.pricing.currency,
  });

  emitStructuredLog({
    level: "info",
    event: "registration.draft.pricing_recalculated",
    correlationId: deps.correlationId,
    metadataSafe: {
      registrationId: responsePayload.id,
      eventModalityId: responsePayload.eventModalityId,
      previousPriceTierId,
      priceTierId: responsePayload.priceTierId,
      previousTotalCents,
      totalCents: responsePayload.pricing.totalCents,
      changed,
      isFree: breakdown.isFree,
    },
  });

  return {
    registration: responsePayload,
    changed,
    previousPriceTierId,
    previousTotalCents,
    isFree: breakdown.isFree,
  };
}

export const refreshDraftPricing = recalculateDraftPricing;
