import { emitStructuredLog } from "@/modules/audit-observability";
import {
  assertNonAdminActor,
  hashRateLimitIdentifier,
  type ActorContext,
  type AuthRateLimiter,
} from "@/modules/identity";
import { ConsentListResponseSchema, type ConsentListResponse } from "@/shared/contracts/athlete";
import { assertAthleteReadRateLimit } from "../infrastructure/athlete-rate-limiter";
import type { AthleteRepository } from "../infrastructure/athlete-repository";

export interface ListMyConsentsDependencies {
  readonly actor: ActorContext;
  readonly athleteRepository: AthleteRepository;
  readonly rateLimiter: AuthRateLimiter;
  readonly correlationId: string;
  readonly enforceRateLimit?: boolean;
}

export async function listMyConsents(
  deps: ListMyConsentsDependencies,
): Promise<ConsentListResponse> {
  const authenticated = assertNonAdminActor(deps.actor);

  if (deps.enforceRateLimit !== false) {
    assertAthleteReadRateLimit(
      deps.rateLimiter,
      hashRateLimitIdentifier(`athlete-read:${authenticated.userId}`),
    );
  }

  const items = await deps.athleteRepository.listConsentsByUserId(authenticated.userId);
  const responsePayload = ConsentListResponseSchema.parse({ items });

  emitStructuredLog({
    level: "info",
    event: "athlete.consents.listed",
    correlationId: deps.correlationId,
    metadataSafe: {
      actorScope: "AUTHENTICATED",
      itemCount: responsePayload.items.length,
    },
  });

  return responsePayload;
}
