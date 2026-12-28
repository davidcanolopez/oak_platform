import { isPlainJsonObject } from "@/modules/athlete";
import { emitStructuredLog } from "@/modules/audit-observability";
import {
  assertNonAdminActor,
  hashRateLimitIdentifier,
  type ActorContext,
  type AuthRateLimiter,
} from "@/modules/identity";
import {
  RegistrationDetailResponseSchema,
  StartRegistrationDraftRequestSchema,
  type RegistrationDetailResponse,
} from "@/shared/contracts/registration";
import {
  registrationCapacityExhaustedError,
  registrationDeadlinePassedError,
  registrationDuplicateActiveError,
  registrationDuplicateDraftError,
  registrationEventNotFoundError,
  registrationEventNotOpenError,
  registrationMalformedRequestError,
  registrationModalityNotFoundError,
  registrationNoActivePriceTierError,
  registrationValidationError,
  type RegistrationFieldError,
} from "../domain/registration-errors";
import { assertRegistrationWriteRateLimit } from "../infrastructure/registration-rate-limiter";
import type { RegistrationRepository } from "../infrastructure/registration-repository";

export interface StartOrResumeDraftDependencies {
  readonly actor: ActorContext;
  readonly registrationRepository: RegistrationRepository;
  readonly rateLimiter: AuthRateLimiter;
  readonly correlationId: string;
  readonly nowUtc: Date;
  readonly enforceRateLimit?: boolean;
}

function mapStartDraftFieldErrors(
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
            userMessageEs: "El campo indicado no está permitido en la solicitud de borrador.",
          });
        }
      }
      continue;
    }

    const field = (issue.path.length > 0 ? issue.path.join(".") : "payload").slice(0, 80);
    if (!seen.has(field)) {
      seen.add(field);
      errors.push({
        field,
        code:
          field === "eventId"
            ? "INVALID_EVENT_ID"
            : field === "eventModalityId"
              ? "INVALID_EVENT_MODALITY_ID"
              : "INVALID_FIELD",
        messageKey: "oak.errors.fields.invalid",
        userMessageEs: "El identificador indicado no tiene formato UUID válido.",
      });
    }
  }

  return errors;
}

export async function startOrResumeRegistrationDraft(
  rawInput: unknown,
  deps: StartOrResumeDraftDependencies,
): Promise<RegistrationDetailResponse> {
  const authenticated = assertNonAdminActor(deps.actor);

  if (deps.enforceRateLimit !== false) {
    assertRegistrationWriteRateLimit(
      deps.rateLimiter,
      hashRateLimitIdentifier(`registration-write:${authenticated.userId}`),
    );
  }

  if (!isPlainJsonObject(rawInput)) {
    throw registrationMalformedRequestError();
  }

  const parsed = StartRegistrationDraftRequestSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw registrationValidationError(
      mapStartDraftFieldErrors(
        parsed.error.issues as readonly {
          code: string;
          path: readonly PropertyKey[];
          keys?: readonly string[];
        }[],
      ),
    );
  }

  const result = await deps.registrationRepository.startOrResumeDraft({
    userId: authenticated.userId,
    eventId: parsed.data.eventId,
    eventModalityId: parsed.data.eventModalityId,
    correlationId: deps.correlationId,
    nowUtc: deps.nowUtc,
  });

  switch (result.kind) {
    case "event_not_found":
      throw registrationEventNotFoundError();
    case "modality_not_found":
      throw registrationModalityNotFoundError();
    case "event_not_open":
      throw registrationEventNotOpenError();
    case "deadline_passed":
      throw registrationDeadlinePassedError();
    case "capacity_exhausted":
      throw registrationCapacityExhaustedError();
    case "no_active_price_tier":
      throw registrationNoActivePriceTierError();
    case "duplicate_active":
      throw registrationDuplicateActiveError();
    case "duplicate_draft":
      throw registrationDuplicateDraftError();
    case "resumed":
    case "created": {
      const responsePayload = RegistrationDetailResponseSchema.parse(result.detail);
      emitStructuredLog({
        level: "info",
        event:
          result.kind === "created" ? "registration.draft.created" : "registration.draft.resumed",
        correlationId: deps.correlationId,
        metadataSafe: {
          registrationId: responsePayload.id,
          eventId: responsePayload.eventId,
          eventModalityId: responsePayload.eventModalityId,
          status: responsePayload.status,
          recycledExpiredDraft: result.kind === "created" ? result.recycledExpiredDraft : false,
        },
      });
      return responsePayload;
    }
  }
}
