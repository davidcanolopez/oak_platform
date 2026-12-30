import {
  AthleteDomainError,
  createPgAthleteRepository,
  getDefaultAthleteRateLimiter,
  getMyProfile,
} from "@/modules/athlete";
import {
  CatalogDomainError,
  createPgCatalogRepository,
  getDefaultCatalogRateLimiter,
  getPublicEventDetailById,
} from "@/modules/catalog";
import { resolveCatalogSsrActor } from "@/components/catalog/catalog-ssr-actor";
import {
  createPgRegistrationRepository,
  getDefaultRegistrationRateLimiter,
  getRegistrationDetail,
  RegistrationDomainError,
} from "@/modules/registration";
import {
  buildWizardLoginHref,
  buildWizardStepHref,
  isStrictUuid,
  toWizardEventSummary,
  toWizardRegistrationClientData,
  type RegistrationWizardStep,
  type WizardEventSummary,
  type WizardProfilePrefill,
  type WizardRegistrationClientData,
} from "./registration-client";

export type WizardSsrResolution =
  | { readonly status: "redirect_login"; readonly href: string }
  | { readonly status: "redirect_step"; readonly href: string }
  | { readonly status: "forbidden_admin" }
  | { readonly status: "forbidden_registration"; readonly hasActiveOrganizerMembership: boolean }
  | { readonly status: "not_found" }
  | { readonly status: "error"; readonly hasActiveOrganizerMembership: boolean }
  | {
      readonly status: "ready";
      readonly event: WizardEventSummary;
      readonly draft: WizardRegistrationClientData | null;
      readonly profilePrefill: WizardProfilePrefill | null;
      readonly draftExpiredNotice: boolean;
      readonly hasActiveOrganizerMembership: boolean;
    };

export async function resolveWizardSsrContext(input: {
  readonly eventId: string;
  readonly rawDraftId?: string | string[];
  readonly currentStep: RegistrationWizardStep;
  readonly checkoutCancelled?: boolean;
}): Promise<WizardSsrResolution> {
  const rawDraftIdValue = Array.isArray(input.rawDraftId)
    ? null
    : typeof input.rawDraftId === "string" && input.rawDraftId.trim().length > 0
      ? input.rawDraftId.trim()
      : undefined;

  const basePath =
    rawDraftIdValue && isStrictUuid(rawDraftIdValue)
      ? buildWizardStepHref(input.eventId, input.currentStep, rawDraftIdValue)
      : buildWizardStepHref(input.eventId, input.currentStep);
  const currentPathWithState =
    input.currentStep === "pago" && input.checkoutCancelled
      ? `${basePath}${basePath.includes("?") ? "&" : "?"}checkout=cancelled`
      : basePath;

  const actor = await resolveCatalogSsrActor();
  if (!actor.authenticated) {
    return {
      status: "redirect_login",
      href: buildWizardLoginHref(currentPathWithState),
    };
  }

  if (actor.platformRole === "ADMIN") {
    return { status: "forbidden_admin" };
  }

  if (!isStrictUuid(input.eventId)) {
    return { status: "not_found" };
  }

  if (
    rawDraftIdValue === null ||
    (rawDraftIdValue !== undefined && !isStrictUuid(rawDraftIdValue))
  ) {
    return { status: "not_found" };
  }

  const normalizedEventId = input.eventId.toLowerCase();
  let eventSummary: WizardEventSummary;

  try {
    const detail = await getPublicEventDetailById(normalizedEventId, {
      actor,
      catalogRepository: createPgCatalogRepository(),
      rateLimiter: getDefaultCatalogRateLimiter(),
      clientIp: "ssr-registration-wizard",
      correlationId: globalThis.crypto.randomUUID(),
      nowUtc: new Date(),
      enforceRateLimit: false,
    });
    eventSummary = toWizardEventSummary(detail);
  } catch (error) {
    if (error instanceof CatalogDomainError && error.httpStatus === 404) {
      return { status: "not_found" };
    }
    return { status: "error", hasActiveOrganizerMembership: actor.showProSwitcher };
  }

  let draft: WizardRegistrationClientData | null = null;
  let draftExpiredNotice = false;

  if (rawDraftIdValue !== undefined) {
    try {
      const regDetail = await getRegistrationDetail(rawDraftIdValue.toLowerCase(), {
        actor,
        registrationRepository: createPgRegistrationRepository(),
        rateLimiter: getDefaultRegistrationRateLimiter(),
        correlationId: globalThis.crypto.randomUUID(),
        nowUtc: new Date(),
        enforceRateLimit: false,
      });

      if (regDetail.eventId.toLowerCase() !== eventSummary.id.toLowerCase()) {
        return { status: "not_found" };
      }
      draft = toWizardRegistrationClientData(regDetail);
    } catch (error) {
      if (error instanceof RegistrationDomainError && error.httpStatus === 404) {
        return { status: "not_found" };
      }
      if (error instanceof RegistrationDomainError && error.httpStatus === 403) {
        return {
          status: "forbidden_registration",
          hasActiveOrganizerMembership: actor.showProSwitcher,
        };
      }
      if (error instanceof RegistrationDomainError && error.httpStatus === 410) {
        draft = null;
        draftExpiredNotice = true;
      } else {
        return { status: "error", hasActiveOrganizerMembership: actor.showProSwitcher };
      }
    }
  }

  if (draftExpiredNotice && input.currentStep !== "modalidad") {
    return {
      status: "redirect_step",
      href: buildWizardStepHref(eventSummary.id, "modalidad"),
    };
  }

  if (draft) {
    if (draft.status === "CONFIRMED" || draft.status === "PENDING_PAYMENT") {
      if (input.currentStep !== "pago") {
        return {
          status: "redirect_step",
          href: buildWizardStepHref(eventSummary.id, "pago", draft.id),
        };
      }
    } else if (draft.status === "CANCELLED" || draft.status === "REFUNDED") {
      if (input.currentStep !== "modalidad" && input.currentStep !== "pago") {
        return {
          status: "redirect_step",
          href: buildWizardStepHref(eventSummary.id, "modalidad"),
        };
      }
    } else if (draft.status === "DRAFT") {
      if (input.currentStep === "revision" && draft.completedStage < 2) {
        return {
          status: "redirect_step",
          href: buildWizardStepHref(eventSummary.id, "datos", draft.id),
        };
      }
      if (input.currentStep === "pago") {
        if (draft.completedStage < 2) {
          return {
            status: "redirect_step",
            href: buildWizardStepHref(eventSummary.id, "datos", draft.id),
          };
        }
        if (draft.completedStage < 3) {
          return {
            status: "redirect_step",
            href: buildWizardStepHref(eventSummary.id, "revision", draft.id),
          };
        }
      }
    }
  } else if (input.currentStep !== "modalidad") {
    return {
      status: "redirect_step",
      href: buildWizardStepHref(eventSummary.id, "modalidad"),
    };
  }

  let profilePrefill: WizardProfilePrefill | null = null;
  if (input.currentStep === "datos" && (!draft || draft.participant === null)) {
    try {
      const profile = await getMyProfile({
        actor,
        athleteRepository: createPgAthleteRepository(),
        rateLimiter: getDefaultAthleteRateLimiter(),
        correlationId: globalThis.crypto.randomUUID(),
        enforceRateLimit: false,
      });
      profilePrefill = {
        fullName: profile.fullName,
        birthDate: profile.birthDate,
        phone: profile.phone,
        emergencyContactName: profile.emergencyContactName,
        emergencyContactPhone: profile.emergencyContactPhone,
      };
    } catch (error) {
      if (error instanceof AthleteDomainError && error.code === "PROFILE_NOT_FOUND") {
        profilePrefill = null;
      } else {
        profilePrefill = null;
      }
    }
  }

  return {
    status: "ready",
    event: eventSummary,
    draft,
    profilePrefill,
    draftExpiredNotice,
    hasActiveOrganizerMembership: actor.showProSwitcher,
  };
}
