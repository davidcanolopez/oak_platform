import { emitStructuredLog } from "@/modules/audit-observability";
import { computePaginationOffset } from "@/modules/catalog/domain/catalog";
import type { ActorContext, AuthRateLimiter } from "@/modules/identity";
import {
  assertProSpaceEligibleActor,
  orgForbiddenError,
  requireOrgMembership,
  type OrganizationRepository,
} from "@/modules/organization";
import { parseSchemaOrThrow } from "@/shared/contracts/http-errors";
import {
  EventParticipantsQuerySchema,
  ParticipantEventIdParamSchema,
  type OrganizerParticipantsListResponse,
} from "../domain/organizer-participants";
import {
  eventNotFoundError,
  organizerOpsMalformedRequestError,
} from "../domain/organizer-ops-errors";
import { assertOrganizerEventsReadRateLimit } from "../infrastructure/organizer-events-rate-limiter";
import type { OrganizerEventsRepository } from "../infrastructure/organizer-events-repository";
import type { OrganizerParticipantsRepository } from "../infrastructure/organizer-participants-repository";

export interface OrganizerParticipantsDependencies {
  readonly actor: ActorContext;
  readonly organizationRepository: OrganizationRepository;
  readonly organizerEventsRepository: Pick<OrganizerEventsRepository, "findEventOwnershipHeader">;
  readonly organizerParticipantsRepository: OrganizerParticipantsRepository;
  readonly rateLimiter: AuthRateLimiter;
  readonly correlationId: string;
  readonly enforceRateLimit?: boolean;
}

export async function listEventParticipants(
  rawEventId: string,
  rawQuery: unknown,
  deps: OrganizerParticipantsDependencies,
): Promise<OrganizerParticipantsListResponse> {
  const actor = assertProSpaceEligibleActor(deps.actor);
  if (deps.enforceRateLimit !== false) {
    assertOrganizerEventsReadRateLimit(deps.rateLimiter, actor.userId);
  }

  const parsedEventId = ParticipantEventIdParamSchema.safeParse(rawEventId);
  if (!parsedEventId.success) {
    throw organizerOpsMalformedRequestError();
  }
  const eventId = parsedEventId.data;

  const ownership = await deps.organizerEventsRepository.findEventOwnershipHeader({
    actorUserId: actor.userId,
    eventId,
  });
  if (ownership.kind === "no_active_org") {
    throw orgForbiddenError(
      "No dispones de una membresía activa para consultar los participantes de este evento.",
    );
  }
  if (ownership.kind === "not_found") {
    throw eventNotFoundError();
  }

  await requireOrgMembership(
    actor,
    ownership.event.organizationId,
    "org:participants:read",
    { organizationRepository: deps.organizationRepository },
    { hideExistenceAsNotFound: false },
  );

  const query = parseSchemaOrThrow(EventParticipantsQuerySchema, rawQuery);
  const response = await deps.organizerParticipantsRepository.listEventParticipants({
    actorUserId: actor.userId,
    organizationId: ownership.event.organizationId,
    eventId,
    modalityId: query.modalidadId,
    status: query.estado,
    pagina: query.pagina,
    pageSize: query.pageSize,
    limit: query.pageSize,
    offset: computePaginationOffset(query.pagina, query.pageSize),
  });

  emitStructuredLog({
    level: "info",
    event: "organizer_ops.participants.listed",
    correlationId: deps.correlationId,
    metadataSafe: {
      organizationId: ownership.event.organizationId,
      eventId,
      hasModalityFilter: query.modalidadId !== undefined,
      statusFilter: query.estado ?? "ALL_NON_DRAFT",
      pagina: query.pagina,
      pageSize: query.pageSize,
      itemCount: response.items.length,
      totalItems: response.totalItems,
    },
  });

  return response;
}
