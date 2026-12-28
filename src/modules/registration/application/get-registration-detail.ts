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
  registrationDraftExpiredError,
  registrationForbiddenError,
  registrationMalformedRequestError,
  registrationNotFoundError,
} from "../domain/registration-errors";
import { assertRegistrationReadRateLimit } from "../infrastructure/registration-rate-limiter";
import type { RegistrationRepository } from "../infrastructure/registration-repository";

export interface GetRegistrationDetailDependencies {
  readonly actor: ActorContext;
  readonly registrationRepository: RegistrationRepository;
  readonly rateLimiter: AuthRateLimiter;
  readonly correlationId: string;
  readonly nowUtc: Date;
  readonly enforceRateLimit?: boolean;
}

export async function getRegistrationDetail(
  rawRegistrationId: unknown,
  deps: GetRegistrationDetailDependencies,
): Promise<RegistrationDetailResponse> {
  const authenticated = assertNonAdminActor(deps.actor);

  if (deps.enforceRateLimit !== false) {
    assertRegistrationReadRateLimit(
      deps.rateLimiter,
      hashRateLimitIdentifier(`athlete-read:${authenticated.userId}`),
    );
  }

  const parsedId = RegistrationIdParamSchema.safeParse(rawRegistrationId);
  if (!parsedId.success) {
    throw registrationMalformedRequestError(
      "El identificador de inscripción no es un UUID válido.",
    );
  }

  const result = await deps.registrationRepository.getRegistrationDetail({
    userId: authenticated.userId,
    registrationId: parsedId.data,
    nowUtc: deps.nowUtc,
  });

  switch (result.kind) {
    case "not_found":
      throw registrationNotFoundError();
    case "forbidden":
      throw registrationForbiddenError();
    case "draft_expired":
      throw registrationDraftExpiredError();
    case "found": {
      const responsePayload = RegistrationDetailResponseSchema.parse(result.detail);
      emitStructuredLog({
        level: "info",
        event: "registration.detail.read",
        correlationId: deps.correlationId,
        metadataSafe: {
          registrationId: responsePayload.id,
          status: responsePayload.status,
          completedStage: responsePayload.completedStage,
          priceChangedSinceDraft: responsePayload.priceChangedSinceDraft,
        },
      });
      return responsePayload;
    }
  }
}
