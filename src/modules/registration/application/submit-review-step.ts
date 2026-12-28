import { buildConsentEvidenceContext, isPlainJsonObject } from "@/modules/athlete";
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
  SubmitReviewStepRequestSchema,
  type RegistrationDetailResponse,
} from "@/shared/contracts/registration";
import {
  registrationDeadlinePassedError,
  registrationDraftExpiredError,
  registrationEventNotOpenError,
  registrationForbiddenError,
  registrationMalformedRequestError,
  registrationNoActivePriceTierError,
  registrationNotDraftError,
  registrationNotFoundError,
  registrationPriceTierChangedError,
  registrationStageIncompleteError,
  registrationValidationError,
  type RegistrationFieldError,
} from "../domain/registration-errors";
import { assertRegistrationWriteRateLimit } from "../infrastructure/registration-rate-limiter";
import type { RegistrationRepository } from "../infrastructure/registration-repository";

export interface SubmitReviewStepDependencies {
  readonly actor: ActorContext;
  readonly registrationRepository: RegistrationRepository;
  readonly rateLimiter: AuthRateLimiter;
  readonly correlationId: string;
  readonly nowUtc: Date;
  readonly enforceRateLimit?: boolean;
}

function mapReviewFieldError(field: string): RegistrationFieldError {
  switch (field) {
    case "acceptEventRegulation":
      return {
        field: "acceptEventRegulation",
        code: "REGULATION_CONSENT_REQUIRED",
        messageKey: "oak.errors.fields.regulationConsentRequired",
        userMessageEs: "Debes aceptar el reglamento del evento para continuar.",
      };
    case "regulationConsentVersion":
      return {
        field: "regulationConsentVersion",
        code: "INVALID_CONSENT_VERSION",
        messageKey: "oak.errors.fields.invalidConsentVersion",
        userMessageEs: "La versión del reglamento debe tener entre 2 y 40 caracteres válidos.",
      };
    case "communicationsConsentVersion":
      return {
        field: "communicationsConsentVersion",
        code: "INVALID_CONSENT_VERSION",
        messageKey: "oak.errors.fields.invalidConsentVersion",
        userMessageEs:
          "Indica una versión válida (2-40 caracteres) para comunicaciones del evento.",
      };
    case "knownPriceTierId":
      return {
        field: "knownPriceTierId",
        code: "INVALID_PRICE_TIER_ID",
        messageKey: "oak.errors.fields.invalid",
        userMessageEs: "El identificador de tarifa indicada no es un UUID válido.",
      };
    default:
      return {
        field,
        code: "INVALID_FIELD",
        messageKey: "oak.errors.fields.invalid",
        userMessageEs: "El campo indicado no es válido o no está permitido.",
      };
  }
}

function mapZodIssuesToReviewFieldErrors(
  issues: readonly { code: string; path: readonly PropertyKey[]; keys?: readonly string[] }[],
): RegistrationFieldError[] {
  const seen = new Set<string>();
  const errors: RegistrationFieldError[] = [];

  for (const issue of issues) {
    if (issue.code === "unrecognized_keys" && issue.keys) {
      for (const rawKey of issue.keys) {
        const key = rawKey.slice(0, 80);
        if (!seen.has(key)) {
          seen.add(key);
          errors.push({
            field: key,
            code: "UNKNOWN_FIELD",
            messageKey: "oak.errors.fields.unknown",
            userMessageEs: "El campo indicado no está permitido en la revisión.",
          });
        }
      }
      continue;
    }

    const field = (issue.path.length > 0 ? issue.path.join(".") : "payload").slice(0, 80);
    if (seen.has(field)) {
      continue;
    }
    seen.add(field);
    errors.push(mapReviewFieldError(field));
  }

  return errors;
}

export async function submitReviewAndConsentsStep(
  rawRegistrationId: unknown,
  rawInput: unknown,
  deps: SubmitReviewStepDependencies,
): Promise<RegistrationDetailResponse> {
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

  if (!isPlainJsonObject(rawInput)) {
    throw registrationMalformedRequestError();
  }

  const parsedBody = SubmitReviewStepRequestSchema.safeParse(rawInput);
  if (!parsedBody.success) {
    throw registrationValidationError(
      mapZodIssuesToReviewFieldErrors(
        parsedBody.error.issues as readonly {
          code: string;
          path: readonly PropertyKey[];
          keys?: readonly string[];
        }[],
      ),
    );
  }

  const evidenceContext = buildConsentEvidenceContext(deps.correlationId);
  const result = await deps.registrationRepository.submitReviewStep({
    userId: authenticated.userId,
    registrationId: parsedId.data,
    regulationConsentVersion: parsedBody.data.regulationConsentVersion,
    acceptEventCommunications: parsedBody.data.acceptEventCommunications,
    communicationsConsentVersion: parsedBody.data.communicationsConsentVersion,
    knownPriceTierId: parsedBody.data.knownPriceTierId,
    evidenceContext,
    correlationId: deps.correlationId,
    nowUtc: deps.nowUtc,
  });

  switch (result.kind) {
    case "not_found":
      throw registrationNotFoundError();
    case "forbidden":
      throw registrationForbiddenError();
    case "not_draft":
      throw registrationNotDraftError();
    case "draft_expired":
      throw registrationDraftExpiredError();
    case "stage_incomplete":
      throw registrationStageIncompleteError([
        {
          field: "participant",
          code: "STAGE_INCOMPLETE",
          messageKey: "oak.errors.registration.participantRequired",
          userMessageEs: "Guarda primero los datos del participante antes de continuar.",
        },
      ]);
    case "event_not_open":
      throw registrationEventNotOpenError();
    case "deadline_passed":
      throw registrationDeadlinePassedError();
    case "no_active_price_tier":
      throw registrationNoActivePriceTierError();
    case "price_tier_changed":
      throw registrationPriceTierChangedError();
    case "reviewed": {
      const responsePayload = RegistrationDetailResponseSchema.parse(result.detail);
      emitStructuredLog({
        level: "info",
        event: "registration.review.submitted",
        correlationId: deps.correlationId,
        metadataSafe: {
          registrationId: responsePayload.id,
          priceTierId: responsePayload.priceTierId,
          totalCents: responsePayload.pricing.totalCents,
          consentsInsertedCount: result.consentsInsertedCount,
        },
      });
      return responsePayload;
    }
  }
}
