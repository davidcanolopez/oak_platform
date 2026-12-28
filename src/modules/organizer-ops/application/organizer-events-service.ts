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
  CreateEventDraftRequestSchema,
  ProEventIdParamSchema,
  ProEventListQuerySchema,
  ProOrganizationIdParamSchema,
  UpdateEventDraftRequestSchema,
  type OrganizerEventListResponse,
  type OrganizerEventPreview,
  type OrganizerEventPrivateDetail,
} from "@/shared/contracts/organizer-ops";
import {
  assertPatchPayloadDoesNotMutateModalities,
  assertPatchPayloadDoesNotMutateStatus,
  collectPatchedFieldKeys,
} from "../domain/organizer-events";
import { eventNotFoundError, organizerOpsValidationError } from "../domain/organizer-ops-errors";
import {
  assertOrganizerEventsReadRateLimit,
  assertOrganizerEventsWriteRateLimit,
} from "../infrastructure/organizer-events-rate-limiter";
import type { OrganizerEventsRepository } from "../infrastructure/organizer-events-repository";

export interface OrganizerEventsBaseDependencies {
  readonly actor: ActorContext;
  readonly organizationRepository: OrganizationRepository;
  readonly organizerEventsRepository: OrganizerEventsRepository;
  readonly rateLimiter: AuthRateLimiter;
  readonly correlationId: string;
  readonly enforceRateLimit?: boolean;
}

export interface OrganizerEventsWriteDependencies extends OrganizerEventsBaseDependencies {
  readonly nowUtc: Date;
}

export interface OrganizerEventsReadWithNowDependencies extends OrganizerEventsBaseDependencies {
  readonly nowUtc: Date;
}

export async function listOrganizationEvents(
  rawOrganizationId: string,
  rawQuery: unknown,
  deps: OrganizerEventsBaseDependencies,
): Promise<OrganizerEventListResponse> {
  const actor = assertProSpaceEligibleActor(deps.actor);
  if (deps.enforceRateLimit !== false) {
    assertOrganizerEventsReadRateLimit(deps.rateLimiter, actor.userId);
  }

  const organizationId = parseSchemaOrThrow(ProOrganizationIdParamSchema, rawOrganizationId);
  const query = parseSchemaOrThrow(ProEventListQuerySchema, rawQuery);

  await requireOrgMembership(
    actor,
    organizationId,
    "org:events:read",
    { organizationRepository: deps.organizationRepository },
    { hideExistenceAsNotFound: false },
  );

  const response = await deps.organizerEventsRepository.listOrganizationEvents({
    actorUserId: actor.userId,
    organizationId,
    status: query.estado,
    pagina: query.pagina,
    pageSize: query.pageSize,
    limit: query.pageSize,
    offset: computePaginationOffset(query.pagina, query.pageSize),
  });

  emitStructuredLog({
    level: "info",
    event: "organizer_ops.events.listed",
    correlationId: deps.correlationId,
    metadataSafe: {
      organizationId,
      pagina: query.pagina,
      pageSize: query.pageSize,
      itemCount: response.items.length,
    },
  });

  return response;
}

export async function createEventDraft(
  rawOrganizationId: string,
  rawBody: unknown,
  deps: OrganizerEventsWriteDependencies,
): Promise<OrganizerEventPrivateDetail> {
  const actor = assertProSpaceEligibleActor(deps.actor);
  if (deps.enforceRateLimit !== false) {
    assertOrganizerEventsWriteRateLimit(deps.rateLimiter, actor.userId);
  }

  const organizationId = parseSchemaOrThrow(ProOrganizationIdParamSchema, rawOrganizationId);
  const orgContext = await requireOrgMembership(
    actor,
    organizationId,
    "org:events:write",
    { organizationRepository: deps.organizationRepository },
    { hideExistenceAsNotFound: false },
  );

  const payload = parseSchemaOrThrow(CreateEventDraftRequestSchema, rawBody);
  const created = await deps.organizerEventsRepository.createEventDraft({
    actorUserId: actor.userId,
    actorRole: orgContext.orgRole as "ORG_OWNER" | "ORG_MANAGER",
    organizationId,
    payload,
    correlationId: deps.correlationId,
    nowUtc: deps.nowUtc,
  });

  emitStructuredLog({
    level: "info",
    event: "organizer_ops.event_draft.created",
    correlationId: deps.correlationId,
    metadataSafe: {
      organizationId,
      eventId: created.id,
      status: created.status,
      modalityCount: created.modalities.length,
    },
  });

  return created;
}

export async function getOrganizerEventDetail(
  rawEventId: string,
  deps: OrganizerEventsReadWithNowDependencies,
): Promise<OrganizerEventPrivateDetail> {
  const actor = assertProSpaceEligibleActor(deps.actor);
  if (deps.enforceRateLimit !== false) {
    assertOrganizerEventsReadRateLimit(deps.rateLimiter, actor.userId);
  }

  const eventId = parseSchemaOrThrow(ProEventIdParamSchema, rawEventId);
  const ownership = await deps.organizerEventsRepository.findEventOwnershipHeader({
    actorUserId: actor.userId,
    eventId,
  });
  if (ownership.kind === "no_active_org") {
    throw orgForbiddenError("No dispones de una membresía activa para acceder a este evento.");
  }
  if (ownership.kind === "not_found") {
    throw eventNotFoundError();
  }

  await requireOrgMembership(
    actor,
    ownership.event.organizationId,
    "org:events:read",
    { organizationRepository: deps.organizationRepository },
    { hideExistenceAsNotFound: false },
  );

  const detail = await deps.organizerEventsRepository.getOrganizerEventPrivateDetail({
    actorUserId: actor.userId,
    eventId,
    organizationId: ownership.event.organizationId,
    nowUtc: deps.nowUtc,
  });
  if (!detail) {
    throw eventNotFoundError();
  }

  emitStructuredLog({
    level: "info",
    event: "organizer_ops.event_detail.viewed",
    correlationId: deps.correlationId,
    metadataSafe: {
      organizationId: detail.organizationId,
      eventId: detail.id,
      status: detail.status,
    },
  });

  return detail;
}

export async function updateEventDraftOrEditableFields(
  rawEventId: string,
  rawBody: unknown,
  deps: OrganizerEventsWriteDependencies,
): Promise<OrganizerEventPrivateDetail> {
  const actor = assertProSpaceEligibleActor(deps.actor);
  if (deps.enforceRateLimit !== false) {
    assertOrganizerEventsWriteRateLimit(deps.rateLimiter, actor.userId);
  }

  const eventId = parseSchemaOrThrow(ProEventIdParamSchema, rawEventId);
  assertPatchPayloadDoesNotMutateStatus(rawBody);
  const payload = parseSchemaOrThrow(UpdateEventDraftRequestSchema, rawBody);
  assertPatchPayloadDoesNotMutateModalities(payload);

  const patchFlags = collectPatchedFieldKeys(payload);
  if (!patchFlags.hasPublicEventFields && !patchFlags.hasPrivateOpsFields) {
    throw organizerOpsValidationError(
      [
        {
          field: "payload",
          code: "EMPTY_UPDATE_PAYLOAD",
          messageKey: "oak.errors.fields.emptyUpdatePayload",
          userMessageEs: "Indica al menos un campo editable para actualizar el evento.",
        },
      ],
      "Debes enviar al menos un campo editable para guardar cambios.",
    );
  }

  const ownership = await deps.organizerEventsRepository.findEventOwnershipHeader({
    actorUserId: actor.userId,
    eventId,
  });
  if (ownership.kind === "no_active_org") {
    throw orgForbiddenError("No dispones de una membresía activa para editar este evento.");
  }
  if (ownership.kind === "not_found") {
    throw eventNotFoundError();
  }

  const orgContext = await requireOrgMembership(
    actor,
    ownership.event.organizationId,
    "org:events:write",
    { organizationRepository: deps.organizationRepository },
    { hideExistenceAsNotFound: false },
  );

  const updated = await deps.organizerEventsRepository.updateEventEditableFields({
    actorUserId: actor.userId,
    actorRole: orgContext.orgRole as "ORG_OWNER" | "ORG_MANAGER",
    eventId,
    organizationId: ownership.event.organizationId,
    payload,
    correlationId: deps.correlationId,
    nowUtc: deps.nowUtc,
  });

  emitStructuredLog({
    level: "info",
    event: "organizer_ops.event_draft.updated",
    correlationId: deps.correlationId,
    metadataSafe: {
      organizationId: updated.organizationId,
      eventId: updated.id,
      status: updated.status,
      changedFieldCount: patchFlags.changedFieldKeys.length,
    },
  });

  return updated;
}

export async function getOrganizerEventPublicPreview(
  rawEventId: string,
  deps: OrganizerEventsReadWithNowDependencies,
): Promise<OrganizerEventPreview> {
  const actor = assertProSpaceEligibleActor(deps.actor);
  if (deps.enforceRateLimit !== false) {
    assertOrganizerEventsReadRateLimit(deps.rateLimiter, actor.userId);
  }

  const eventId = parseSchemaOrThrow(ProEventIdParamSchema, rawEventId);
  const ownership = await deps.organizerEventsRepository.findEventOwnershipHeader({
    actorUserId: actor.userId,
    eventId,
  });
  if (ownership.kind === "no_active_org") {
    throw orgForbiddenError("No dispones de una membresía activa para previsualizar este evento.");
  }
  if (ownership.kind === "not_found") {
    throw eventNotFoundError();
  }

  await requireOrgMembership(
    actor,
    ownership.event.organizationId,
    "org:events:read",
    { organizationRepository: deps.organizationRepository },
    { hideExistenceAsNotFound: false },
  );

  const preview = await deps.organizerEventsRepository.getOrganizerEventPreview({
    actorUserId: actor.userId,
    eventId,
    organizationId: ownership.event.organizationId,
    nowUtc: deps.nowUtc,
  });
  if (!preview) {
    throw eventNotFoundError();
  }

  emitStructuredLog({
    level: "info",
    event: "organizer_ops.event_preview.viewed",
    correlationId: deps.correlationId,
    metadataSafe: {
      eventId: preview.id,
      status: preview.status,
      isDraftPreviewBanner: preview.isDraftPreviewBanner,
    },
  });

  return preview;
}
