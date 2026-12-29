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
import { assertRegistrationWriteRateLimit } from "../infrastructure/registration-rate-limiter";
import type { RegistrationRepository } from "../infrastructure/registration-repository";

export interface ReleaseOwnExpiredHoldDependencies {
  readonly actor: ActorContext;
  readonly registrationRepository: RegistrationRepository;
  readonly rateLimiter: AuthRateLimiter;
  readonly correlationId: string;
  readonly nowUtc: Date;
  readonly enforceRateLimit?: boolean;
}

export interface ReleaseOwnExpiredHoldResult {
  readonly registration: RegistrationDetailResponse;
  readonly released: boolean;
  readonly failedPaymentsCount: number;
}

export async function releaseOwnExpiredPendingRegistration(
  rawRegistrationId: unknown,
  deps: ReleaseOwnExpiredHoldDependencies,
): Promise<ReleaseOwnExpiredHoldResult> {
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

  if (!deps.registrationRepository.releaseOwnExpiredPendingRegistration) {
    throw new Error(
      "Registration repository does not support releaseOwnExpiredPendingRegistration.",
    );
  }

  const result = await deps.registrationRepository.releaseOwnExpiredPendingRegistration({
    userId: authenticated.userId,
    registrationId: parsedId.data,
    correlationId: deps.correlationId,
    nowUtc: deps.nowUtc,
  });

  switch (result.kind) {
    case "not_found":
      throw registrationNotFoundError();
    case "forbidden":
      throw registrationForbiddenError();
    case "released": {
      const responsePayload = RegistrationDetailResponseSchema.parse(result.detail);
      emitStructuredLog({
        level: "info",
        event: "registration.hold.released_self",
        correlationId: deps.correlationId,
        metadataSafe: {
          registrationId: responsePayload.id,
          status: responsePayload.status,
          released: result.released,
          failedPaymentsCount: result.failedPaymentsCount,
        },
      });
      return {
        registration: responsePayload,
        released: result.released,
        failedPaymentsCount: result.failedPaymentsCount,
      };
    }
  }
}
