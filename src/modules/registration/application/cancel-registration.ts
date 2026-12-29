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
  registrationForbiddenError,
  registrationMalformedRequestError,
  registrationNotFoundError,
  registrationValidationError,
  type RegistrationFieldError,
} from "../domain/registration-errors";
import { assertRegistrationWriteRateLimit } from "../infrastructure/registration-rate-limiter";
import type { RegistrationRepository } from "../infrastructure/registration-repository";

export interface CancelRegistrationDependencies {
  readonly actor: ActorContext;
  readonly registrationRepository: RegistrationRepository;
  readonly rateLimiter: AuthRateLimiter;
  readonly correlationId: string;
  readonly nowUtc: Date;
  readonly enforceRateLimit?: boolean;
}

function mapCancelRegistrationFieldErrors(
  issues: readonly { code: string; path: readonly PropertyKey[]; keys?: readonly string[] }[],
): RegistrationFieldError[] {
  const byField = new Map<string, RegistrationFieldError>();

  for (const issue of issues) {
    if (issue.code === "unrecognized_keys" && issue.keys) {
      for (const rawKey of issue.keys) {
        const key = rawKey.slice(0, 80);
        byField.set(key, {
          field: key,
          code: "UNKNOWN_FIELD",
          messageKey: "oak.errors.fields.unknown",
          userMessageEs: "El campo indicado no está permitido en la cancelación.",
        });
      }
      continue;
    }

    const field = issue.path.join(".").slice(0, 80);
    byField.set(field, {
      field,
      code: "INVALID_REASON",
      messageKey: "oak.errors.fields.invalid",
      userMessageEs: "El motivo de cancelación debe tener entre 3 y 300 caracteres válidos.",
    });
  }

  return [...byField.values()];
}

export async function cancelMyRegistration(
  rawRegistrationId: unknown,
  rawInput: unknown,
  deps: CancelRegistrationDependencies,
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
      mapCancelRegistrationFieldErrors(
        parsedBody.error.issues as readonly {
          code: string;
          path: readonly PropertyKey[];
          keys?: readonly string[];
        }[],
      ),
    );
  }

  if (!deps.registrationRepository.cancelRegistration) {
    throw new Error("Registration repository does not support cancelRegistration.");
  }

  const result = await deps.registrationRepository.cancelRegistration({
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
    case "cancelled": {
      const responsePayload = RegistrationDetailResponseSchema.parse(result.detail);
      emitStructuredLog({
        level: "info",
        event: "registration.cancelled",
        correlationId: deps.correlationId,
        metadataSafe: {
          registrationId: responsePayload.id,
          previousStatus: result.previousStatus,
          status: responsePayload.status,
          releasedSlot: result.releasedSlot,
          failedPaymentsCount: result.failedPaymentsCount,
          hasUserReason: parsedBody.data.reason !== undefined,
        },
      });
      return responsePayload;
    }
  }
}
