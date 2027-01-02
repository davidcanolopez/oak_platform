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
  eventNotFoundError,
  organizerOpsMalformedRequestError,
} from "../domain/organizer-ops-errors";
import {
  buildCsvContentDisposition,
  createParticipantsCsvReadableStream,
  CSV_EXPORT_FORMAT,
  CsvExportEventIdParamSchema,
  ParticipantsCsvExportQuerySchema,
} from "../domain/participants-csv";
import { assertOrganizerParticipantsCsvExportRateLimit } from "../infrastructure/organizer-events-rate-limiter";
import type { OrganizerEventsRepository } from "../infrastructure/organizer-events-repository";
import type { ParticipantsCsvRepository } from "../infrastructure/participants-csv-repository";

export interface ExportParticipantsCsvDependencies {
  readonly actor: ActorContext;
  readonly organizationRepository: OrganizationRepository;
  readonly organizerEventsRepository: Pick<OrganizerEventsRepository, "findEventOwnershipHeader">;
  readonly participantsCsvRepository: ParticipantsCsvRepository;
  readonly rateLimiter: AuthRateLimiter;
  readonly correlationId: string;
  readonly nowUtc: Date;
  readonly enforceRateLimit?: boolean;
}

export interface ExportParticipantsCsvResult {
  readonly stream: ReadableStream<Uint8Array>;
  readonly contentDisposition: string;
  readonly rowCount: number;
  readonly auditLogId: string;
}

export async function exportParticipantsCsv(
  rawEventId: string,
  rawQuery: unknown,
  deps: ExportParticipantsCsvDependencies,
): Promise<ExportParticipantsCsvResult> {
  const actor = assertProSpaceEligibleActor(deps.actor);

  const parsedEventId = CsvExportEventIdParamSchema.safeParse(rawEventId);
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
      "No dispones de una membresía activa para exportar los participantes de este evento.",
    );
  }
  if (ownership.kind === "not_found") {
    throw eventNotFoundError();
  }

  const orgContext = await requireOrgMembership(
    actor,
    ownership.event.organizationId,
    "org:participants:export_csv",
    { organizationRepository: deps.organizationRepository },
    { hideExistenceAsNotFound: false },
  );

  if (deps.enforceRateLimit !== false) {
    assertOrganizerParticipantsCsvExportRateLimit(deps.rateLimiter, actor.userId);
  }

  const query = parseSchemaOrThrow(ParticipantsCsvExportQuerySchema, rawQuery);
  const exported = await deps.participantsCsvRepository.exportEventParticipantsCsv({
    actorUserId: actor.userId,
    actorRole: orgContext.orgRole as "ORG_OWNER" | "ORG_MANAGER",
    organizationId: ownership.event.organizationId,
    eventId,
    modalityId: query.modalidadId,
    status: query.estado,
    correlationId: deps.correlationId,
    nowUtc: deps.nowUtc,
  });

  if (exported === null) {
    throw eventNotFoundError();
  }

  emitStructuredLog({
    level: "info",
    event: "organizer_ops.participants.exported_csv",
    correlationId: deps.correlationId,
    metadataSafe: {
      organizationId: ownership.event.organizationId,
      eventId,
      hasModalityFilter: query.modalidadId !== undefined,
      statusFilter: query.estado ?? "ALL_NON_DRAFT",
      rowCount: exported.rows.length,
      format: CSV_EXPORT_FORMAT,
    },
  });

  return {
    stream: createParticipantsCsvReadableStream(exported.rows),
    contentDisposition: buildCsvContentDisposition(exported.eventSlug),
    rowCount: exported.rows.length,
    auditLogId: exported.auditLogId,
  };
}
