import { emitStructuredLog } from "@/modules/audit-observability";
import type { ActorContext, AuthRateLimiter } from "@/modules/identity";
import {
  assertProSpaceEligibleActor,
  orgForbiddenError,
  requireOrgMembership,
  type OrganizationRepository,
} from "@/modules/organization";
import { parseSchemaOrThrow } from "@/shared/contracts/http-errors";
import {
  AnalyticsEventIdParamSchema,
  AnalyticsOrganizationIdParamSchema,
  EventAnalyticsQuerySchema,
  OrganizerSummaryQuerySchema,
  type EventAnalyticsResponse,
  type OrganizerWorkspaceSummaryResponse,
} from "../domain/organizer-analytics";
import {
  eventModalityNotFoundError,
  eventNotFoundError,
  eventOrganizationInactiveError,
  organizerOpsMalformedRequestError,
} from "../domain/organizer-ops-errors";
import type { OrganizerAnalyticsRepository } from "../infrastructure/organizer-analytics-repository";
import { assertOrganizerEventsReadRateLimit } from "../infrastructure/organizer-events-rate-limiter";
import type { OrganizerEventsRepository } from "../infrastructure/organizer-events-repository";

export interface OrganizerSummaryDependencies {
  readonly actor: ActorContext;
  readonly organizationRepository: OrganizationRepository;
  readonly organizerAnalyticsRepository: OrganizerAnalyticsRepository;
  readonly rateLimiter: AuthRateLimiter;
  readonly correlationId: string;
  readonly enforceRateLimit?: boolean;
}

export interface OrganizerEventAnalyticsDependencies extends OrganizerSummaryDependencies {
  readonly organizerEventsRepository: Pick<OrganizerEventsRepository, "findEventOwnershipHeader">;
}

export async function getOrganizerWorkspaceSummary(
  rawOrganizationId: string,
  rawQuery: unknown,
  deps: OrganizerSummaryDependencies,
): Promise<OrganizerWorkspaceSummaryResponse> {
  const actor = assertProSpaceEligibleActor(deps.actor);
  if (deps.enforceRateLimit !== false) {
    assertOrganizerEventsReadRateLimit(deps.rateLimiter, actor.userId);
  }

  const parsedOrgId = AnalyticsOrganizationIdParamSchema.safeParse(rawOrganizationId);
  if (!parsedOrgId.success) {
    throw organizerOpsMalformedRequestError();
  }
  const organizationId = parsedOrgId.data;

  await requireOrgMembership(
    actor,
    organizationId,
    "org:summary:read",
    { organizationRepository: deps.organizationRepository },
    { hideExistenceAsNotFound: false },
  );

  parseSchemaOrThrow(OrganizerSummaryQuerySchema, rawQuery);

  const summary = await deps.organizerAnalyticsRepository.getOrganizerWorkspaceSummary({
    actorUserId: actor.userId,
    organizationId,
  });
  if (summary === null) {
    throw eventOrganizationInactiveError();
  }

  emitStructuredLog({
    level: "info",
    event: "organizer_ops.summary.read",
    correlationId: deps.correlationId,
    metadataSafe: {
      organizationId,
      totalEventsCount: summary.totalEventsCount,
      confirmedRegistrationsCount: summary.confirmedRegistrationsCount,
    },
  });

  return summary;
}

export async function getEventAnalytics(
  rawEventId: string,
  rawQuery: unknown,
  deps: OrganizerEventAnalyticsDependencies,
): Promise<EventAnalyticsResponse> {
  const actor = assertProSpaceEligibleActor(deps.actor);
  if (deps.enforceRateLimit !== false) {
    assertOrganizerEventsReadRateLimit(deps.rateLimiter, actor.userId);
  }

  const parsedEventId = AnalyticsEventIdParamSchema.safeParse(rawEventId);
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
      "No dispones de una membresía activa para consultar la analítica de este evento.",
    );
  }
  if (ownership.kind === "not_found") {
    throw eventNotFoundError();
  }

  await requireOrgMembership(
    actor,
    ownership.event.organizationId,
    "org:analytics:read",
    { organizationRepository: deps.organizationRepository },
    { hideExistenceAsNotFound: false },
  );

  const query = parseSchemaOrThrow(EventAnalyticsQuerySchema, rawQuery);

  const result = await deps.organizerAnalyticsRepository.getEventAnalytics({
    actorUserId: actor.userId,
    organizationId: ownership.event.organizationId,
    eventId,
    modalityId: query.modalidadId,
  });

  if (result.kind === "event_not_found") {
    throw eventNotFoundError();
  }
  if (result.kind === "modality_not_found") {
    throw eventModalityNotFoundError("modalidadId");
  }

  emitStructuredLog({
    level: "info",
    event: "organizer_ops.analytics.read",
    correlationId: deps.correlationId,
    metadataSafe: {
      organizationId: ownership.event.organizationId,
      eventId,
      hasModalityFilter: query.modalidadId !== undefined,
      occupancyPercentage: result.analytics.occupancyPercentage,
    },
  });

  return result.analytics;
}
