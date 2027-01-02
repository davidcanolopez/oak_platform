import { emitStructuredLog, type LogLineSink } from "@/modules/audit-observability";
import { computePaginationOffset } from "@/modules/catalog/domain/catalog";
import type { ActorContext, AuthRateLimiter } from "@/modules/identity";
import { assertProSpaceEligibleActor } from "@/modules/organization";
import {
  BriefingEventIdParamSchema,
  EventCommunicationsListResponseSchema,
  EventCommunicationsQuerySchema,
  briefingMalformedRequestError,
  briefingValidationError,
  type BriefingOutboxRepository,
  type EventCommunicationsListResponse,
} from "../domain/briefing-outbox";
import { assertBriefingReadRateLimit } from "../infrastructure/briefing-rate-limiter";

export interface ListEventCommunicationsDependencies {
  readonly actor: ActorContext;
  readonly briefingRepository: BriefingOutboxRepository;
  readonly rateLimiter: AuthRateLimiter;
  readonly correlationId: string;
  readonly enforceRateLimit?: boolean;
  readonly logSink?: LogLineSink;
}

export async function listEventCommunications(
  rawEventId: string,
  rawQuery: unknown,
  deps: ListEventCommunicationsDependencies,
): Promise<EventCommunicationsListResponse> {
  const actor = assertProSpaceEligibleActor(deps.actor);
  if (deps.enforceRateLimit !== false) {
    assertBriefingReadRateLimit(deps.rateLimiter, actor.userId);
  }

  const parsedEventId = BriefingEventIdParamSchema.safeParse(rawEventId);
  if (!parsedEventId.success) {
    throw briefingMalformedRequestError("El identificador de evento no es un UUID válido.");
  }

  const parsedQuery = EventCommunicationsQuerySchema.safeParse(rawQuery);
  if (!parsedQuery.success) {
    throw briefingValidationError(
      parsedQuery.error.issues.map((issue) => ({
        field: (issue.path.join(".") || "query").slice(0, 80),
        code: "INVALID_PAGINATION",
        messageKey: "oak.errors.fields.invalidPagination",
        userMessageEs: "Indica una página >= 1 y un tamaño de página entre 1 y 50.",
      })),
    );
  }

  const eventId = parsedEventId.data;
  const { pagina, pageSize } = parsedQuery.data;
  const offset = computePaginationOffset(pagina, pageSize);

  const page = await deps.briefingRepository.listBriefingBatches({
    actorUserId: actor.userId,
    eventId,
    limit: pageSize,
    offset,
    correlationId: deps.correlationId,
  });

  const response = EventCommunicationsListResponseSchema.parse({
    items: page.items,
    pagina,
    pageSize,
    totalItems: page.totalItems,
  });

  emitStructuredLog(
    {
      level: "info",
      event: "communications.briefing.listed",
      correlationId: deps.correlationId,
      metadataSafe: {
        eventId,
        pagina,
        pageSize,
        itemCount: response.items.length,
        totalItems: response.totalItems,
        piiIncluded: false,
      },
    },
    deps.logSink,
  );

  return response;
}
