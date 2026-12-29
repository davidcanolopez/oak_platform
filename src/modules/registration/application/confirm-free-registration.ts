import { isPlainJsonObject } from "@/modules/athlete";
import { emitStructuredLog } from "@/modules/audit-observability";
import {
  assertNonAdminActor,
  hashRateLimitIdentifier,
  type ActorContext,
  type AuthRateLimiter,
} from "@/modules/identity";
import {
  ConfirmFreeRegistrationRequestSchema,
  RegistrationDetailResponseSchema,
  RegistrationIdParamSchema,
  type RegistrationDetailResponse,
} from "@/shared/contracts/registration";
import { isValidOptionalIdempotencyKey } from "../domain/registration";
import {
  registrationForbiddenError,
  registrationMalformedRequestError,
  registrationNotFoundError,
  registrationPaymentRequiredError,
  registrationPriceTierChangedError,
  registrationValidationError,
  type RegistrationFieldError,
} from "../domain/registration-errors";
import { assertRegistrationCheckoutRateLimit } from "../infrastructure/registration-rate-limiter";
import type { RegistrationRepository } from "../infrastructure/registration-repository";

export interface ConfirmFreeRegistrationDependencies {
  readonly actor: ActorContext;
  readonly registrationRepository: RegistrationRepository;
  readonly rateLimiter: AuthRateLimiter;
  readonly correlationId: string;
  readonly nowUtc: Date;
  readonly idempotencyKey?: string | null;
  readonly enforceRateLimit?: boolean;
}

function mapConfirmFreeFieldErrors(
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
          userMessageEs: "El campo indicado no está permitido en la confirmación gratuita.",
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

export async function confirmFreeRegistration(
  rawRegistrationId: unknown,
  rawInput: unknown,
  deps: ConfirmFreeRegistrationDependencies,
): Promise<RegistrationDetailResponse> {
  const authenticated = assertNonAdminActor(deps.actor);

  if (deps.enforceRateLimit !== false) {
    assertRegistrationCheckoutRateLimit(
      deps.rateLimiter,
      hashRateLimitIdentifier(`checkout:${authenticated.userId}`),
    );
  }

  const parsedId = RegistrationIdParamSchema.safeParse(rawRegistrationId);
  if (!parsedId.success) {
    throw registrationMalformedRequestError(
      "El identificador de inscripción no es un UUID válido.",
    );
  }

  const rawIdempotencyKey = deps.idempotencyKey ?? null;
  if (!isValidOptionalIdempotencyKey(rawIdempotencyKey)) {
    throw registrationMalformedRequestError(
      "La cabecera Idempotency-Key debe tener entre 8 y 160 caracteres válidos.",
    );
  }

  if (!isPlainJsonObject(rawInput)) {
    throw registrationMalformedRequestError();
  }

  const parsedBody = ConfirmFreeRegistrationRequestSchema.safeParse(rawInput);
  if (!parsedBody.success) {
    throw registrationValidationError(
      mapConfirmFreeFieldErrors(
        parsedBody.error.issues as readonly {
          code: string;
          path: readonly PropertyKey[];
          keys?: readonly string[];
        }[],
      ),
    );
  }

  if (!deps.registrationRepository.confirmFreeRegistration) {
    throw new Error("Registration repository does not support confirmFreeRegistration.");
  }

  const result = await deps.registrationRepository.confirmFreeRegistration({
    userId: authenticated.userId,
    registrationId: parsedId.data,
    knownPriceTierId: parsedBody.data.knownPriceTierId,
    hasClientIdempotencyKey: rawIdempotencyKey !== null,
    correlationId: deps.correlationId,
    nowUtc: deps.nowUtc,
  });

  switch (result.kind) {
    case "not_found":
      throw registrationNotFoundError();
    case "forbidden":
      throw registrationForbiddenError();
    case "payment_required":
      throw registrationPaymentRequiredError();
    case "price_tier_changed":
      throw registrationPriceTierChangedError();
    case "confirmed": {
      const responsePayload = RegistrationDetailResponseSchema.parse(result.detail);
      emitStructuredLog({
        level: "info",
        event: "registration.free.confirmed",
        correlationId: deps.correlationId,
        metadataSafe: {
          registrationId: responsePayload.id,
          status: responsePayload.status,
          alreadyConfirmed: result.alreadyConfirmed,
          slotConsumed: result.slotConsumed,
          outboxEnqueued: result.outboxEnqueued,
        },
      });
      return responsePayload;
    }
  }
}
