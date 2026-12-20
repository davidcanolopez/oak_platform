import { emitStructuredLog } from "@/modules/audit-observability";
import {
  assertNonAdminActor,
  hashRateLimitIdentifier,
  type ActorContext,
  type AuthRateLimiter,
} from "@/modules/identity";
import {
  FavouriteEventIdPathParamSchema,
  FavouriteToggleResponseSchema,
  type FavouriteToggleResponse,
} from "@/shared/contracts/catalog";
import { catalogEventNotFoundError } from "../domain/catalog-errors";
import { assertAthleteWriteRateLimit } from "../infrastructure/catalog-rate-limiter";
import type { CatalogRepository } from "../infrastructure/catalog-repository";

export interface MutateFavouriteDependencies {
  readonly actor: ActorContext;
  readonly catalogRepository: CatalogRepository;
  readonly rateLimiter: AuthRateLimiter;
  readonly correlationId: string;
  readonly enforceRateLimit?: boolean;
}

export async function addFavourite(
  rawEventId: unknown,
  deps: MutateFavouriteDependencies,
): Promise<FavouriteToggleResponse> {
  const authenticated = assertNonAdminActor(deps.actor);

  if (deps.enforceRateLimit !== false) {
    assertAthleteWriteRateLimit(
      deps.rateLimiter,
      hashRateLimitIdentifier(`fav-write:${authenticated.userId}`),
    );
  }

  const parsedEventId = FavouriteEventIdPathParamSchema.safeParse(rawEventId);
  if (!parsedEventId.success) {
    throw catalogEventNotFoundError();
  }

  const result = await deps.catalogRepository.addFavourite({
    actor: { role: "AUTHENTICATED", userId: authenticated.userId },
    eventId: parsedEventId.data,
  });

  if (!result.eventEligible) {
    throw catalogEventNotFoundError();
  }

  const responsePayload = FavouriteToggleResponseSchema.parse({
    eventId: parsedEventId.data,
    isFavourite: true,
  });

  emitStructuredLog({
    level: "info",
    event: "catalog.favourite.added",
    correlationId: deps.correlationId,
    metadataSafe: {
      actorScope: "AUTHENTICATED",
      eventId: responsePayload.eventId,
      created: result.created,
    },
  });

  return responsePayload;
}
