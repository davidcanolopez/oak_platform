import { resolveCatalogSsrActor } from "@/components/catalog/catalog-ssr-actor";
import {
  createPgPaymentRepository,
  getCheckoutOutcome,
  PaymentDomainError,
} from "@/modules/payments";
import {
  createPgRegistrationRepository,
  getDefaultRegistrationRateLimiter,
  getRegistrationDetail,
  RegistrationDomainError,
} from "@/modules/registration";
import { buildWizardLoginHref, isStrictUuid } from "./registration-client";
import {
  buildOutcomePath,
  extractSingleQueryParam,
  toOutcomeContextClientData,
  type OutcomeClientData,
  type OutcomeContextClientData,
} from "./registration-outcome-client";

export type OutcomeSsrResolution =
  | { readonly status: "redirect_login"; readonly href: string }
  | { readonly status: "forbidden_admin" }
  | { readonly status: "forbidden_registration"; readonly hasActiveOrganizerMembership: boolean }
  | { readonly status: "not_found" }
  | { readonly status: "invalid_registration_id"; readonly hasActiveOrganizerMembership: boolean }
  | { readonly status: "draft_expired"; readonly hasActiveOrganizerMembership: boolean }
  | { readonly status: "error"; readonly hasActiveOrganizerMembership: boolean }
  | {
      readonly status: "ready";
      readonly eventId: string;
      readonly initialOutcome: OutcomeClientData;
      readonly initialDetail: OutcomeContextClientData;
      readonly initialNowIsoUtc: string;
      readonly hasActiveOrganizerMembership: boolean;
    };

function toOutcomeClientData(
  outcome: Awaited<ReturnType<typeof getCheckoutOutcome>>,
): OutcomeClientData {
  return {
    registrationId: outcome.registrationId.toLowerCase(),
    registrationCode: outcome.registrationCode,
    registrationStatus: outcome.registrationStatus,
    paymentStatus: outcome.paymentStatus,
    communicationStatus: outcome.communicationStatus,
    pricing: {
      unitAmountCents: outcome.pricing.unitAmountCents,
      feeCents: outcome.pricing.feeCents,
      totalCents: outcome.pricing.totalCents,
      currency: outcome.pricing.currency,
    },
    reservedUntilUtc: outcome.reservedUntilUtc,
    canRetryPayment: outcome.canRetryPayment,
    userStatusMessageEs: outcome.userStatusMessageEs,
  };
}

function getErrorHttpStatus(error: unknown): number | null {
  if (error instanceof PaymentDomainError || error instanceof RegistrationDomainError) {
    return error.httpStatus;
  }
  if (
    error !== null &&
    typeof error === "object" &&
    "httpStatus" in error &&
    typeof (error as { httpStatus: unknown }).httpStatus === "number"
  ) {
    return (error as { httpStatus: number }).httpStatus;
  }
  return null;
}

function isDraftExpiredError(error: unknown): boolean {
  if (error instanceof RegistrationDomainError) {
    return error.httpStatus === 410 || error.code === "REGISTRATION_DRAFT_EXPIRED";
  }
  return getErrorHttpStatus(error) === 410;
}

/**
 * Resolves SSR state for /inscripciones/[eventId]/resultado (AMB-P409-01, AMB-P409-08, NT-16).
 * Ignores untrusted payment-return query parameters and strips them from login returnTo.
 */
export async function resolveOutcomeSsrContext(input: {
  readonly eventId: string;
  readonly rawRegistrationId?: string | string[];
  readonly nowUtc?: Date;
}): Promise<OutcomeSsrResolution> {
  const nowUtc = input.nowUtc ?? new Date();
  const rawRegId = extractSingleQueryParam(input.rawRegistrationId);
  const eventIdIsValid = isStrictUuid(input.eventId);
  const regIdIsValid = rawRegId !== null && isStrictUuid(rawRegId);

  const cleanReturnTo = eventIdIsValid
    ? buildOutcomePath(input.eventId, regIdIsValid ? rawRegId : undefined)
    : "/explorar";

  const actor = await resolveCatalogSsrActor();
  if (!actor.authenticated) {
    return {
      status: "redirect_login",
      href: buildWizardLoginHref(cleanReturnTo),
    };
  }

  if (actor.platformRole === "ADMIN") {
    return { status: "forbidden_admin" };
  }

  if (!eventIdIsValid) {
    return { status: "not_found" };
  }

  if (!regIdIsValid || rawRegId === null) {
    return {
      status: "invalid_registration_id",
      hasActiveOrganizerMembership: actor.showProSwitcher,
    };
  }

  const normalizedEventId = input.eventId.toLowerCase();
  const normalizedRegistrationId = rawRegId.toLowerCase();
  const rateLimiter = getDefaultRegistrationRateLimiter();

  const [outcomeResult, detailResult] = await Promise.allSettled([
    getCheckoutOutcome(normalizedRegistrationId, {
      actor,
      paymentRepository: createPgPaymentRepository(),
      rateLimiter,
      nowUtc,
      enforceRateLimit: false,
    }),
    getRegistrationDetail(normalizedRegistrationId, {
      actor,
      registrationRepository: createPgRegistrationRepository(),
      rateLimiter,
      correlationId: globalThis.crypto.randomUUID(),
      nowUtc,
      enforceRateLimit: false,
    }),
  ]);

  const errors: unknown[] = [];
  if (outcomeResult.status === "rejected") {
    errors.push(outcomeResult.reason);
  }
  if (detailResult.status === "rejected") {
    errors.push(detailResult.reason);
  }

  if (errors.length > 0) {
    if (errors.some((err) => getErrorHttpStatus(err) === 401)) {
      return {
        status: "redirect_login",
        href: buildWizardLoginHref(cleanReturnTo, "sesion-expirada"),
      };
    }
    if (errors.some((err) => getErrorHttpStatus(err) === 403)) {
      return {
        status: "forbidden_registration",
        hasActiveOrganizerMembership: actor.showProSwitcher,
      };
    }
    if (errors.some((err) => getErrorHttpStatus(err) === 404)) {
      return { status: "not_found" };
    }
    // AMB-P409-08: detail 410 overrides outcome 200 without passing eventId to UI.
    if (detailResult.status === "rejected" && isDraftExpiredError(detailResult.reason)) {
      return {
        status: "draft_expired",
        hasActiveOrganizerMembership: actor.showProSwitcher,
      };
    }
    return {
      status: "error",
      hasActiveOrganizerMembership: actor.showProSwitcher,
    };
  }

  if (outcomeResult.status !== "fulfilled" || detailResult.status !== "fulfilled") {
    return {
      status: "error",
      hasActiveOrganizerMembership: actor.showProSwitcher,
    };
  }

  const outcome = outcomeResult.value;
  const detail = detailResult.value;

  // AMB-P409-01: strict cross-verification before exposing any registration data.
  if (
    outcome.registrationId.toLowerCase() !== detail.id.toLowerCase() ||
    detail.eventId.toLowerCase() !== normalizedEventId
  ) {
    return { status: "not_found" };
  }

  return {
    status: "ready",
    eventId: normalizedEventId,
    initialOutcome: toOutcomeClientData(outcome),
    initialDetail: toOutcomeContextClientData(detail),
    initialNowIsoUtc: nowUtc.toISOString(),
    hasActiveOrganizerMembership: actor.showProSwitcher,
  };
}
