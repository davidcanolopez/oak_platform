import { emitStructuredLog } from "@/modules/audit-observability";
import {
  assertNonAdminActor,
  hashRateLimitIdentifier,
  type ActorContext,
  type AuthRateLimiter,
} from "@/modules/identity";
import {
  AthleteProfileResponseSchema,
  type AthleteProfileResponse,
} from "@/shared/contracts/athlete";
import { athleteProfileNotFoundError } from "../domain/athlete-errors";
import { assertAthleteReadRateLimit } from "../infrastructure/athlete-rate-limiter";
import type { AthleteRepository } from "../infrastructure/athlete-repository";

export interface GetMyProfileDependencies {
  readonly actor: ActorContext;
  readonly athleteRepository: AthleteRepository;
  readonly rateLimiter: AuthRateLimiter;
  readonly correlationId: string;
  readonly enforceRateLimit?: boolean;
}

export async function getMyProfile(
  deps: GetMyProfileDependencies,
): Promise<AthleteProfileResponse> {
  const authenticated = assertNonAdminActor(deps.actor);

  if (deps.enforceRateLimit !== false) {
    assertAthleteReadRateLimit(
      deps.rateLimiter,
      hashRateLimitIdentifier(`athlete-read:${authenticated.userId}`),
    );
  }

  const profile = await deps.athleteRepository.getProfileByUserId(authenticated.userId);
  if (!profile) {
    throw athleteProfileNotFoundError();
  }

  const responsePayload = AthleteProfileResponseSchema.parse(profile);

  emitStructuredLog({
    level: "info",
    event: "athlete.profile.read",
    correlationId: deps.correlationId,
    metadataSafe: {
      actorScope: "AUTHENTICATED",
      d109LockStatus: responsePayload.d109LockStatus,
    },
  });

  return responsePayload;
}
