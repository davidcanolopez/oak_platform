import { isPlainJsonObject } from "@/modules/athlete";
import { emitStructuredLog } from "@/modules/audit-observability";
import {
  assertNonAdminActor,
  hashRateLimitIdentifier,
  type ActorContext,
  type AuthRateLimiter,
} from "@/modules/identity";
import {
  CancelRegistrationRequestSchema,
  RegistrationDetailResponseSchema,
  RegistrationIdParamSchema,
  type RegistrationDetailResponse,
} from "@/shared/contracts/registration";
import {
  registrationCancelScopeConflictError,
  registrationForbiddenError,
  registrationMalformedRequestError,
  registrationNotFoundError,
  registrationValidationError,
  type RegistrationFieldError,
} from "../domain/registration-errors";
import { assertRegistrationWriteRateLimit } from "../infrastructure/registration-rate-limiter";
import type { RegistrationRepository } from "../infrastructure/registration-repository";

export interface CancelRegistrationDraftDependencies {
  readonly actor: ActorContext;
  readonly registrationRepository: RegistrationRepository;
  readonly rateLimiter: AuthRateLimiter;
  readonly correlationId: string;
  readonly nowUtc: Date;
  readonly enforceRateLimit?: boolean;
}

function mapCancelFieldErrors(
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
            userMessageEs: "El campo indicado no está permitido en la cancelación.",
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
        code: field === "reason" ? "INVALID_REASON" : "INVALID_FIELD",
        messageKey: "oak.errors.fields.invalid",
        userMessageEs: "El motivo de cancelación debe tener entre 3 y 300 caracteres válidos.",
      });
    }
  }

  return errors;
}

export async function cancelMyRegistrationDraft(
  rawRegistrationId: unknown,
  rawInput: unknown,
  deps: CancelRegistrationDraftDependencies,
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

  const candidateBody = rawInput === undefined ? {} : rawInput;
  if (!isPlainJsonObject(candidateBody)) {
    throw registrationMalformedRequestError();
  }

  const parsedBody = CancelRegistrationRequestSchema.safeParse(candidateBody);
  if (!parsedBody.success) {
    throw registrationValidationError(
      mapCancelFieldErrors(
        parsedBody.error.issues as readonly {
          code: string;
          path: readonly PropertyKey[];
          keys?: readonly string[];
        }[],
      ),
    );
  }

  const result = await deps.registrationRepository.cancelDraftRegistration({
    userId: authenticated.userId,
    registrationId: parsedId.data,
    hasUserReason: parsedBody.data.reason !== undefined,
    userReasonLength: parsedBody.data.reason?.length ?? 0,
    correlationId: deps.correlationId,
    nowUtc: deps.nowUtc,
  });

  switch (result.kind) {
    case "not_found":
      throw registrationNotFoundError();
    case "forbidden":
      throw registrationForbiddenError();
    case "cancel_scope_conflict":
      throw registrationCancelScopeConflictError();
    case "cancelled": {
      const responsePayload = RegistrationDetailResponseSchema.parse(result.detail);
      emitStructuredLog({
        level: "info",
        event: "registration.draft.cancelled",
        correlationId: deps.correlationId,
        metadataSafe: {
          registrationId: responsePayload.id,
          status: responsePayload.status,
          hasUserReason: parsedBody.data.reason !== undefined,
        },
      });
      return responsePayload;
    }
  }
}
