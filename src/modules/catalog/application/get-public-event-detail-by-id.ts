import { emitStructuredLog } from "@/modules/audit-observability";
import {
  hashRateLimitIdentifier,
  type ActorContext,
  type AuthRateLimiter,
} from "@/modules/identity";
import {
  FavouriteEventIdPathParamSchema,
  PublicEventDetailSchema,
  type PublicEventDetail,
} from "@/shared/contracts/catalog";
import { catalogEventNotFoundError } from "../domain/catalog-errors";
import { assertPublicCatalogSearchRateLimit } from "../infrastructure/catalog-rate-limiter";
import type {
  CatalogRepository,
  CatalogRepositoryActor,
} from "../infrastructure/catalog-repository";

export interface GetPublicEventDetailByIdDependencies {
  readonly actor: ActorContext;
  readonly catalogRepository: CatalogRepository;
  readonly rateLimiter: AuthRateLimiter;
  readonly clientIp: string;
  readonly correlationId: string;
  readonly nowUtc: Date;
  readonly enforceRateLimit?: boolean;
}

function toRepositoryActor(actor: ActorContext): CatalogRepositoryActor {
  if (actor.authenticated && actor.userId) {
    return { role: "AUTHENTICATED", userId: actor.userId };
  }
  return { role: "ANONYMOUS", userId: null };
}

export async function getPublicEventDetailById(
  rawEventId: unknown,
  deps: GetPublicEventDetailByIdDependencies,
): Promise<PublicEventDetail> {
  if (deps.enforceRateLimit !== false) {
    const hashedIpKey = hashRateLimitIdentifier(`catalog:${deps.clientIp}`);
    assertPublicCatalogSearchRateLimit(deps.rateLimiter, hashedIpKey);
  }

  const parsedEventId = FavouriteEventIdPathParamSchema.safeParse(rawEventId);
  if (!parsedEventId.success) {
    throw catalogEventNotFoundError();
  }

  if (!deps.catalogRepository.getPublicEventDetailById) {
    throw new Error("Catalog repository does not support getPublicEventDetailById.");
  }

  const repositoryActor = toRepositoryActor(deps.actor);
  const detail = await deps.catalogRepository.getPublicEventDetailById({
    actor: repositoryActor,
    eventId: parsedEventId.data,
    referenceNowUtc: deps.nowUtc,
  });

  if (!detail) {
    throw catalogEventNotFoundError();
  }

  const responsePayload = PublicEventDetailSchema.parse(detail);

  emitStructuredLog({
    level: "info",
    event: "catalog.event_detail.viewed",
    correlationId: deps.correlationId,
    metadataSafe: {
      actorScope: repositoryActor.role,
      lookupMode: "id",
      eventId: responsePayload.id,
      status: responsePayload.status,
      canRegister: responsePayload.canRegister,
      registrationBlockedReason: responsePayload.registrationBlockedReason,
      modalityCount: responsePayload.modalities.length,
    },
  });

  return responsePayload;
}
