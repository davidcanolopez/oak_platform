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
  RegistrationIdParamSchema,
  UpdateDraftModalityRequestSchema,
  type RegistrationDetailResponse,
} from "@/shared/contracts/registration";
import {
  registrationMalformedRequestError,
  registrationValidationError,
  type RegistrationFieldError,
} from "../domain/registration-errors";
import { assertRegistrationWriteRateLimit } from "../infrastructure/registration-rate-limiter";
import type { RegistrationRepository } from "../infrastructure/registration-repository";

export interface UpdateDraftModalityDependencies {
  readonly actor: ActorContext;
  readonly registrationRepository: RegistrationRepository;
  readonly rateLimiter: AuthRateLimiter;
  readonly correlationId: string;
  readonly nowUtc: Date;
  readonly enforceRateLimit?: boolean;
}

function mapModalityFieldErrors(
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
            userMessageEs: "El campo indicado no está permitido al cambiar la modalidad.",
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
        code: field === "eventModalityId" ? "INVALID_EVENT_MODALITY_ID" : "INVALID_FIELD",
        messageKey: "oak.errors.fields.invalid",
        userMessageEs: "El identificador de modalidad no tiene formato UUID válido.",
      });
    }
  }

  return errors;
}

export async function updateDraftModality(
  rawRegistrationId: unknown,
  rawInput: unknown,
  deps: UpdateDraftModalityDependencies,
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

  const parsedBody = UpdateDraftModalityRequestSchema.safeParse(rawInput);
  if (!parsedBody.success) {
    throw registrationValidationError(
      mapModalityFieldErrors(
        parsedBody.error.issues as readonly {
          code: string;
          path: readonly PropertyKey[];
          keys?: readonly string[];
        }[],
      ),
    );
  }

  const result = await deps.registrationRepository.updateDraftModality({
    userId: authenticated.userId,
    registrationId: parsedId.data,
    eventModalityId: parsedBody.data.eventModalityId,
    correlationId: deps.correlationId,
    nowUtc: deps.nowUtc,
  });

  const responsePayload = RegistrationDetailResponseSchema.parse(result.detail);
  emitStructuredLog({
    level: "info",
    event: "registration.draft.modality_updated",
    correlationId: deps.correlationId,
    metadataSafe: {
      registrationId: responsePayload.id,
      eventModalityId: responsePayload.eventModalityId,
      priceTierId: responsePayload.priceTierId,
      changed: result.changed,
    },
  });

  return responsePayload;
}
