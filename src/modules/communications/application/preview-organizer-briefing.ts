import { createHash } from "node:crypto";
import { emitStructuredLog, type LogLineSink } from "@/modules/audit-observability";
import type { ActorContext, AuthRateLimiter } from "@/modules/identity";
import {
  assertProSpaceEligibleActor,
  requireOrgMembership,
  type OrganizationRepository,
} from "@/modules/organization";
import {
  BriefingEventIdParamSchema,
  BriefingPreviewRequestSchema,
  BriefingPreviewResponseSchema,
  briefingMalformedRequestError,
  briefingValidationError,
  buildBriefingPreviewDigestCanonicalJson,
  buildBriefingSelectionCanonicalJson,
  computeBriefingPreviewExpiresAtUtc,
  normalizeSortedUniqueUuids,
  sanitizeBriefingBodyText,
  sanitizeBriefingSubject,
  type BriefingOutboxRepository,
  type BriefingPreviewResponse,
} from "../domain/briefing-outbox";
import { assertBriefingWriteRateLimit } from "../infrastructure/briefing-rate-limiter";

export interface PreviewOrganizerBriefingDependencies {
  readonly actor: ActorContext;
  readonly organizationRepository: OrganizationRepository;
  readonly briefingRepository: BriefingOutboxRepository;
  readonly rateLimiter: AuthRateLimiter;
  readonly correlationId: string;
  readonly nowUtc?: Date;
  readonly enforceRateLimit?: boolean;
  readonly logSink?: LogLineSink;
}

function sha256Hex(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

export async function previewOrganizerBriefing(
  rawEventId: string,
  rawBody: unknown,
  deps: PreviewOrganizerBriefingDependencies,
): Promise<BriefingPreviewResponse> {
  const actor = assertProSpaceEligibleActor(deps.actor);
  if (deps.enforceRateLimit !== false) {
    assertBriefingWriteRateLimit(deps.rateLimiter, actor.userId);
  }

  const parsedEventId = BriefingEventIdParamSchema.safeParse(rawEventId);
  if (!parsedEventId.success) {
    throw briefingMalformedRequestError("El identificador de evento no es un UUID válido.");
  }

  const parsedBody = BriefingPreviewRequestSchema.safeParse(rawBody);
  if (!parsedBody.success) {
    throw briefingValidationError(
      parsedBody.error.issues.map((issue) => ({
        field: (issue.path.join(".") || "payload").slice(0, 80),
        code: "INVALID_FIELD",
        messageKey: "oak.errors.fields.invalid",
        userMessageEs: "El valor indicado en este campo no es válido.",
      })),
    );
  }

  const subjectResult = sanitizeBriefingSubject(parsedBody.data.subject);
  const bodyResult = sanitizeBriefingBodyText(parsedBody.data.bodyText);
  if (!subjectResult.ok || !bodyResult.ok) {
    const fieldErrors = [];
    if (!subjectResult.ok) {
      fieldErrors.push({
        field: "subject",
        code: subjectResult.code,
        messageKey: "oak.errors.communications.invalidSubject",
        userMessageEs: subjectResult.userMessageEs,
      });
    }
    if (!bodyResult.ok) {
      fieldErrors.push({
        field: "bodyText",
        code: bodyResult.code,
        messageKey: "oak.errors.communications.invalidBody",
        userMessageEs: bodyResult.userMessageEs,
      });
    }
    throw briefingValidationError(fieldErrors);
  }

  const eventId = parsedEventId.data;
  const modalityIds = normalizeSortedUniqueUuids(parsedBody.data.modalityIds);
  const registrationIds = normalizeSortedUniqueUuids(parsedBody.data.registrationIds);
  const nowUtc = deps.nowUtc ?? new Date();
  const expiresAtUtc = computeBriefingPreviewExpiresAtUtc(nowUtc);

  const audience = await deps.briefingRepository.resolveBriefingRecipients({
    actorUserId: actor.userId,
    eventId,
    modalityIds,
    registrationIds,
    allowedRoles: ["ORG_OWNER", "ORG_MANAGER"],
    correlationId: deps.correlationId,
  });

  // Explicit app-layer check verifying active membership AND active organization status (20261217000001:805-825).
  await requireOrgMembership(
    actor,
    audience.organizationId,
    "org:communications:send",
    { organizationRepository: deps.organizationRepository },
    { hideExistenceAsNotFound: false },
  );

  const selectionHash = sha256Hex(
    buildBriefingSelectionCanonicalJson(eventId, modalityIds, registrationIds),
  );
  const previewDigest = sha256Hex(
    buildBriefingPreviewDigestCanonicalJson({
      eventId,
      organizationId: audience.organizationId,
      selectionHash,
      sanitizedSubject: subjectResult.value,
      sanitizedBodyText: bodyResult.value,
      recipients: audience.recipients,
    }),
  );

  const stored = await deps.briefingRepository.storeBriefingPreview({
    actorUserId: actor.userId,
    eventId,
    previewDigest,
    expiresAtUtc,
    selectionHash,
    subjectText: subjectResult.value,
    bodyText: bodyResult.value,
    recipientCount: audience.recipients.length,
    nowUtc,
    correlationId: deps.correlationId,
  });

  emitStructuredLog(
    {
      level: "info",
      event: "communications.briefing.previewed",
      correlationId: deps.correlationId,
      timestampUtc: nowUtc.toISOString(),
      metadataSafe: {
        organizationId: audience.organizationId,
        eventId,
        recipientCount: audience.recipients.length,
        selectionHash,
        previewDigestPrefix: previewDigest.slice(0, 12),
        piiIncluded: false,
      },
    },
    deps.logSink,
  );

  return BriefingPreviewResponseSchema.parse({
    recipientCount: audience.recipients.length,
    sanitizedSubject: subjectResult.value,
    sanitizedBodyText: bodyResult.value,
    previewDigest,
    expiresAtUtc: stored.expiresAtUtc,
  });
}
