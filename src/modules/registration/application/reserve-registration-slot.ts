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
import {
  registrationForbiddenError,
  registrationMalformedRequestError,
  registrationNotFoundError,
} from "../domain/registration-errors";
import { assertRegistrationCheckoutRateLimit } from "../infrastructure/registration-rate-limiter";
import type { RegistrationRepository } from "../infrastructure/registration-repository";

export interface ReserveRegistrationSlotDependencies {
  readonly actor: ActorContext;
  readonly registrationRepository: RegistrationRepository;
  readonly rateLimiter: AuthRateLimiter;
  readonly correlationId: string;
  readonly nowUtc: Date;
  readonly knownPriceTierId?: string | null;
  readonly enforceRateLimit?: boolean;
}

export interface ReserveRegistrationSlotResult {
  readonly registration: RegistrationDetailResponse;
  readonly alreadyReserved: boolean;
  readonly slotReserved: boolean;
}

export async function reserveRegistrationSlot(
  rawRegistrationId: unknown,
  deps: ReserveRegistrationSlotDependencies,
): Promise<ReserveRegistrationSlotResult> {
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

  let normalizedKnownTierId: string | null = null;
  if (deps.knownPriceTierId !== undefined && deps.knownPriceTierId !== null) {
    const parsedTier = RegistrationIdParamSchema.safeParse(deps.knownPriceTierId);
    if (!parsedTier.success) {
      throw registrationMalformedRequestError(
        "El identificador de tarifa indicada no es un UUID válido.",
      );
    }
    normalizedKnownTierId = parsedTier.data;
  }

  if (!deps.registrationRepository.reserveRegistrationSlot) {
    throw new Error("Registration repository does not support reserveRegistrationSlot.");
  }

  const result = await deps.registrationRepository.reserveRegistrationSlot({
    userId: authenticated.userId,
    registrationId: parsedId.data,
    knownPriceTierId: normalizedKnownTierId,
    correlationId: deps.correlationId,
    nowUtc: deps.nowUtc,
  });

  switch (result.kind) {
    case "not_found":
      throw registrationNotFoundError();
    case "forbidden":
      throw registrationForbiddenError();
    case "reserved": {
      const responsePayload = RegistrationDetailResponseSchema.parse(result.detail);
      emitStructuredLog({
        level: "info",
        event: "registration.slot.reserved",
        correlationId: deps.correlationId,
        metadataSafe: {
          registrationId: responsePayload.id,
          status: responsePayload.status,
          alreadyReserved: result.alreadyReserved,
          slotReserved: result.slotReserved,
        },
      });
      return {
        registration: responsePayload,
        alreadyReserved: result.alreadyReserved,
        slotReserved: result.slotReserved,
      };
    }
  }
}
