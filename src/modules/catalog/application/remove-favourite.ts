import { emitStructuredLog } from "@/modules/audit-observability";
import { assertNonAdminActor, hashRateLimitIdentifier } from "@/modules/identity";
import {
  FavouriteEventIdPathParamSchema,
  FavouriteToggleResponseSchema,
  type FavouriteToggleResponse,
} from "@/shared/contracts/catalog";
import { catalogValidationError } from "../domain/catalog-errors";
import { assertAthleteWriteRateLimit } from "../infrastructure/catalog-rate-limiter";
import type { MutateFavouriteDependencies } from "./add-favourite";

export async function removeFavourite(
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
    throw catalogValidationError([
      {
        field: "eventId",
        code: "INVALID_EVENT_ID",
        messageKey: "oak.errors.fields.invalidEventId",
        userMessageEs: "El identificador del evento no tiene un formato UUID válido.",
      },
    ]);
  }

  const result = await deps.catalogRepository.removeFavourite({
    actor: { role: "AUTHENTICATED", userId: authenticated.userId },
    eventId: parsedEventId.data,
  });

  const responsePayload = FavouriteToggleResponseSchema.parse({
    eventId: parsedEventId.data,
    isFavourite: false,
  });

  emitStructuredLog({
    level: "info",
    event: "catalog.favourite.removed",
    correlationId: deps.correlationId,
    metadataSafe: {
      actorScope: "AUTHENTICATED",
      eventId: responsePayload.eventId,
      removed: result.removed,
    },
  });

  return responsePayload;
}
