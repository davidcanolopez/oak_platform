/**
 * ONLY file in src/modules/communications/** permitted to import withSystemBypassTx (SEC-CTRL-12).
 * Always executes under scope = "SYSTEM_COMPENSATION" calling the SECURITY DEFINER outbox RPCs
 * (P4-010 confirmation outbox + P5-011 organizer briefing outbox).
 */
import type { DbExecutor } from "@/shared/infrastructure/db";
import { withSystemBypassTx } from "@/shared/infrastructure/db/admin-client";
import {
  briefingConflictError,
  briefingEventDraftConflictError,
  briefingForbiddenError,
  briefingInvalidSelectionError,
  briefingMalformedRequestError,
  briefingNoRecipientsError,
  briefingNotFoundError,
  briefingOrganizationInactiveError,
  type BriefingBatchStatusResponse,
  type BriefingCommitBatchResult,
  type BriefingOutboxRepository,
  type BriefingResolvedAudience,
  type ClaimedBriefingOutboxRow,
} from "../domain/briefing-outbox";
import type {
  ClaimedConfirmationOutboxRow,
  ClaimPendingConfirmationsInput,
  CommunicationOutboxRepository,
  MarkConfirmationFailedInput,
  MarkConfirmationFailedResult,
  MarkConfirmationSentInput,
  MarkConfirmationSentResult,
} from "../domain/confirmation-outbox";

function toUtcIsoString(value: unknown): string {
  if (value instanceof Date) {
    return value.toISOString();
  }
  const parsed = new Date(String(value));
  if (Number.isNaN(parsed.getTime())) {
    throw new Error("Invalid timestamp returned by communication outbox RPC.");
  }
  return parsed.toISOString();
}

function toNullableUtcIsoString(value: unknown): string | null {
  return value === null || value === undefined ? null : toUtcIsoString(value);
}

function toNullableString(value: unknown): string | null {
  return value === null || value === undefined ? null : String(value);
}

function mapClaimedRow(row: Record<string, unknown>): ClaimedConfirmationOutboxRow {
  return {
    id: String(row.id).toLowerCase(),
    idempotencyKey: String(row.idempotency_key),
    registrationId: String(row.registration_id).toLowerCase(),
    eventId: String(row.event_id).toLowerCase(),
    recipientUserId: String(row.recipient_user_id).toLowerCase(),
    communicationType: "REGISTRATION_CONFIRMATION",
    provider: "resend_sandbox",
    status: "PENDING",
    templateVersion: String(row.template_version),
    createdAtUtc: toUtcIsoString(row.created_at_utc),
    attemptCount: Number(row.attempt_count),
    claimedUntilUtc: toUtcIsoString(row.claimed_until_utc),
    recipientEmail: String(row.recipient_email),
    registrationCode: String(row.registration_code),
    unitAmountCents: Number(row.unit_amount_cents),
    feeCents: Number(row.fee_cents),
    totalCents: Number(row.total_cents),
    currency: "EUR",
    confirmedAtUtc: toUtcIsoString(row.confirmed_at_utc),
    eventTitle: String(row.event_title),
    eventStartsAtUtc: toUtcIsoString(row.event_starts_at_utc),
    eventTimezone: String(row.event_timezone),
    eventLocationName: String(row.event_location_name),
    eventMunicipality: String(row.event_municipality),
    modalityName: String(row.modality_name),
  };
}

export function createPgCommunicationOutboxRepository(
  executor?: DbExecutor,
): CommunicationOutboxRepository {
  return {
    async claimPendingConfirmations(
      input: ClaimPendingConfirmationsInput,
    ): Promise<readonly ClaimedConfirmationOutboxRow[]> {
      return withSystemBypassTx(
        {
          scope: "SYSTEM_COMPENSATION",
          correlationId: input.correlationId,
          reason: "Claim pending registration confirmation outbox rows with SKIP LOCKED",
        },
        async (tx) => {
          const result = await tx.query<Record<string, unknown>>(
            `SELECT * FROM public.oak_claim_pending_confirmation_outbox(
               $1::integer, $2::integer, $3::integer, $4::uuid, $5::uuid, $6::timestamptz
             )`,
            [
              input.limit,
              input.maxAttempts,
              input.leaseSeconds,
              input.communicationLogId ?? null,
              input.registrationId ?? null,
              input.nowUtc ? input.nowUtc.toISOString() : null,
            ],
          );
          return result.rows.map(mapClaimedRow);
        },
        executor,
      );
    },

    async markConfirmationSent(
      input: MarkConfirmationSentInput,
    ): Promise<MarkConfirmationSentResult | null> {
      return withSystemBypassTx(
        {
          scope: "SYSTEM_COMPENSATION",
          correlationId: input.correlationId,
          reason: "Mark registration confirmation outbox row as SENT idempotently",
        },
        async (tx) => {
          const result = await tx.query<Record<string, unknown>>(
            `SELECT * FROM public.oak_mark_confirmation_outbox_sent(
               $1::uuid, $2::text, $3::timestamptz
             )`,
            [
              input.communicationLogId,
              input.providerMessageId,
              input.nowUtc ? input.nowUtc.toISOString() : null,
            ],
          );
          const row = result.rows[0];
          if (!row) {
            return null;
          }
          return {
            id: String(row.id).toLowerCase(),
            status: String(row.status) as "PENDING" | "SENT" | "FAILED",
            providerMessageId: toNullableString(row.provider_message_id),
            sentAtUtc: toNullableUtcIsoString(row.sent_at_utc),
            updated: Boolean(row.updated),
          };
        },
        executor,
      );
    },

    async markConfirmationFailed(
      input: MarkConfirmationFailedInput,
    ): Promise<MarkConfirmationFailedResult | null> {
      return withSystemBypassTx(
        {
          scope: "SYSTEM_COMPENSATION",
          correlationId: input.correlationId,
          reason: "Record registration confirmation outbox failure or retry backoff",
        },
        async (tx) => {
          const result = await tx.query<Record<string, unknown>>(
            `SELECT * FROM public.oak_mark_confirmation_outbox_failed(
               $1::uuid, $2::text, $3::boolean, $4::integer, $5::integer, $6::timestamptz
             )`,
            [
              input.communicationLogId,
              input.errorCode,
              input.permanent,
              input.backoffSeconds,
              input.maxAttempts,
              input.nowUtc ? input.nowUtc.toISOString() : null,
            ],
          );
          const row = result.rows[0];
          if (!row) {
            return null;
          }
          return {
            id: String(row.id).toLowerCase(),
            status: String(row.status) as "PENDING" | "SENT" | "FAILED",
            attemptCount: Number(row.attempt_count),
            nextRetryAtUtc: toNullableUtcIsoString(row.next_retry_at_utc),
            lastErrorCode: toNullableString(row.last_error_code),
            updated: Boolean(row.updated),
          };
        },
        executor,
      );
    },
  };
}

function mapBriefingRpcError(error: unknown): never {
  const message =
    error && typeof error === "object" && "message" in error && typeof error.message === "string"
      ? error.message
      : "";

  if (message.includes("OAK_NOT_FOUND")) {
    throw briefingNotFoundError();
  }
  if (message.includes("OAK_FORBIDDEN_ORG_INACTIVE")) {
    throw briefingOrganizationInactiveError();
  }
  if (message.includes("OAK_FORBIDDEN")) {
    throw briefingForbiddenError();
  }
  if (message.includes("OAK_EVENT_DRAFT")) {
    throw briefingEventDraftConflictError();
  }
  if (message.includes("OAK_INVALID_SELECTION")) {
    throw briefingInvalidSelectionError();
  }
  if (message.includes("OAK_NO_ELIGIBLE_RECIPIENTS")) {
    throw briefingNoRecipientsError();
  }
  if (message.includes("OAK_CONFLICT")) {
    if (message.includes("expired")) {
      throw briefingConflictError(
        "La vista previa ha caducado (15 min). Genera una nueva vista previa antes de enviar.",
      );
    }
    if (message.includes("Idempotency key hash")) {
      throw briefingConflictError(
        "La cabecera Idempotency-Key ya se ha utilizado en otro lote de este evento.",
      );
    }
    if (message.includes("Batch identifier conflicts")) {
      throw briefingConflictError(
        "El identificador de lote ya existe con una configuración o contenido diferente.",
      );
    }
    throw briefingConflictError(
      "No se encontró una vista previa vigente que coincida con el contenido y los destinatarios actuales.",
    );
  }
  if (message.includes("OAK_INVALID_ARGUMENT")) {
    throw briefingMalformedRequestError();
  }
  throw error;
}

function mapClaimedBriefingRow(row: Record<string, unknown>): ClaimedBriefingOutboxRow {
  return {
    id: String(row.id).toLowerCase(),
    idempotencyKey: String(row.idempotency_key),
    batchId: String(row.batch_id).toLowerCase(),
    registrationId: String(row.registration_id).toLowerCase(),
    eventId: String(row.event_id).toLowerCase(),
    recipientUserId: String(row.recipient_user_id).toLowerCase(),
    communicationType: "ORGANIZER_BRIEFING",
    provider: "resend_sandbox",
    status: "PENDING",
    templateVersion: String(row.template_version),
    createdAtUtc: toUtcIsoString(row.created_at_utc),
    attemptCount: Number(row.attempt_count),
    claimedUntilUtc: toUtcIsoString(row.claimed_until_utc),
    recipientEmail: String(row.recipient_email),
    subjectText: String(row.subject_text),
    bodyText: String(row.body_text),
    eventTitle: String(row.event_title),
    eventStartsAtUtc: toUtcIsoString(row.event_starts_at_utc),
    eventTimezone: String(row.event_timezone),
    eventLocationName: String(row.event_location_name),
    eventMunicipality: String(row.event_municipality),
    modalityName: String(row.modality_name),
  };
}

export function createPgBriefingOutboxRepository(executor?: DbExecutor): BriefingOutboxRepository {
  return {
    async resolveBriefingRecipients(input): Promise<BriefingResolvedAudience> {
      try {
        return await withSystemBypassTx(
          {
            scope: "SYSTEM_COMPENSATION",
            correlationId: input.correlationId,
            reason:
              "Resolve eligible confirmed recipients for organizer briefing without returning emails",
          },
          async (tx) => {
            const result = await tx.query<Record<string, unknown>>(
              `SELECT * FROM public.oak_resolve_briefing_recipients(
                 $1::uuid, $2::uuid, $3::uuid[], $4::uuid[], $5::text[]
               )`,
              [
                input.actorUserId,
                input.eventId,
                input.modalityIds && input.modalityIds.length > 0 ? [...input.modalityIds] : null,
                input.registrationIds && input.registrationIds.length > 0
                  ? [...input.registrationIds]
                  : null,
                [...input.allowedRoles],
              ],
            );
            const first = result.rows[0];
            if (!first) {
              throw briefingNoRecipientsError();
            }
            return {
              organizationId: String(first.organization_id).toLowerCase(),
              actorRole: String(first.actor_role) as "ORG_OWNER" | "ORG_MANAGER",
              eventStatus: String(first.event_status),
              recipients: result.rows.map((row) => ({
                recipientUserId: String(row.recipient_user_id).toLowerCase(),
                registrationId: String(row.registration_id).toLowerCase(),
              })),
            };
          },
          executor,
        );
      } catch (error) {
        return mapBriefingRpcError(error);
      }
    },

    async storeBriefingPreview(
      input,
    ): Promise<{ readonly id: string; readonly expiresAtUtc: string }> {
      try {
        return await withSystemBypassTx(
          {
            scope: "SYSTEM_COMPENSATION",
            correlationId: input.correlationId,
            reason: "Persist organizer briefing preview snapshot with 15 min TTL",
          },
          async (tx) => {
            const result = await tx.query<Record<string, unknown>>(
              `SELECT * FROM public.oak_store_briefing_preview(
                 $1::uuid, $2::uuid, $3::text, $4::timestamptz, $5::text, $6::text, $7::text, $8::integer, $9::timestamptz
               )`,
              [
                input.actorUserId,
                input.eventId,
                input.previewDigest,
                input.expiresAtUtc.toISOString(),
                input.selectionHash,
                input.subjectText,
                input.bodyText,
                input.recipientCount,
                input.nowUtc.toISOString(),
              ],
            );
            const row = result.rows[0];
            if (!row) {
              throw new Error("Briefing preview RPC did not return a row.");
            }
            return {
              id: String(row.id).toLowerCase(),
              expiresAtUtc: toUtcIsoString(row.expires_at_utc),
            };
          },
          executor,
        );
      } catch (error) {
        return mapBriefingRpcError(error);
      }
    },

    async commitBriefingBatch(input): Promise<BriefingCommitBatchResult> {
      try {
        return await withSystemBypassTx(
          {
            scope: "SYSTEM_COMPENSATION",
            correlationId: input.correlationId,
            reason: "Commit organizer briefing batch idempotently with outbox rows and AuditLog",
          },
          async (tx) => {
            const result = await tx.query<Record<string, unknown>>(
              `SELECT * FROM public.oak_commit_briefing_batch(
                 $1::uuid, $2::uuid, $3::uuid, $4::text, $5::text, $6::text, $7::text, $8::text,
                 $9::uuid[], $10::uuid[], $11::uuid, $12::text, $13::timestamptz
               )`,
              [
                input.actorUserId,
                input.eventId,
                input.batchId,
                input.previewDigest,
                input.idempotencyKeyHash,
                input.selectionHash,
                input.subjectText,
                input.bodyText,
                input.recipients.map((pair) => pair.recipientUserId),
                input.recipients.map((pair) => pair.registrationId),
                input.correlationId,
                input.templateVersion,
                input.nowUtc.toISOString(),
              ],
            );
            const row = result.rows[0];
            if (!row) {
              throw new Error("Briefing commit RPC did not return a row.");
            }
            return {
              batchId: String(row.batch_id).toLowerCase(),
              eventId: String(row.event_id).toLowerCase(),
              organizationId: String(row.organization_id).toLowerCase(),
              totalRecipients: Number(row.total_recipients),
              sentCount: Number(row.sent_count),
              pendingCount: Number(row.pending_count),
              failedCount: Number(row.failed_count),
              createdAtUtc: toUtcIsoString(row.created_at_utc),
              idempotentReplay: Boolean(row.idempotent_replay),
            };
          },
          executor,
        );
      } catch (error) {
        return mapBriefingRpcError(error);
      }
    },

    async claimBriefingBatchOutbox(input): Promise<readonly ClaimedBriefingOutboxRow[]> {
      try {
        return await withSystemBypassTx(
          {
            scope: "SYSTEM_COMPENSATION",
            correlationId: input.correlationId,
            reason: "Claim organizer briefing outbox rows with SKIP LOCKED",
          },
          async (tx) => {
            const result = await tx.query<Record<string, unknown>>(
              `SELECT * FROM public.oak_claim_briefing_batch_outbox(
                 $1::uuid, $2::uuid, $3::uuid, $4::text, $5::integer, $6::integer, $7::timestamptz
               )`,
              [
                input.actorUserId,
                input.eventId,
                input.batchId,
                input.mode,
                input.maxAttempts,
                input.leaseSeconds,
                input.nowUtc.toISOString(),
              ],
            );
            return result.rows.map(mapClaimedBriefingRow);
          },
          executor,
        );
      } catch (error) {
        return mapBriefingRpcError(error);
      }
    },

    async markBriefingOutboxSent(input) {
      return withSystemBypassTx(
        {
          scope: "SYSTEM_COMPENSATION",
          correlationId: input.correlationId,
          reason: "Mark organizer briefing outbox row as SENT idempotently",
        },
        async (tx) => {
          const result = await tx.query<Record<string, unknown>>(
            `SELECT * FROM public.oak_mark_briefing_outbox_sent(
               $1::uuid, $2::uuid, $3::text, $4::timestamptz
             )`,
            [
              input.communicationLogId,
              input.batchId,
              input.providerMessageId,
              input.nowUtc.toISOString(),
            ],
          );
          const row = result.rows[0];
          if (!row) {
            return null;
          }
          return {
            id: String(row.id).toLowerCase(),
            status: String(row.status),
            updated: Boolean(row.updated),
          };
        },
        executor,
      );
    },

    async markBriefingOutboxFailed(input) {
      return withSystemBypassTx(
        {
          scope: "SYSTEM_COMPENSATION",
          correlationId: input.correlationId,
          reason: "Record organizer briefing outbox failure or retry backoff",
        },
        async (tx) => {
          const result = await tx.query<Record<string, unknown>>(
            `SELECT * FROM public.oak_mark_briefing_outbox_failed(
               $1::uuid, $2::uuid, $3::text, $4::boolean, $5::integer, $6::integer, $7::timestamptz
             )`,
            [
              input.communicationLogId,
              input.batchId,
              input.errorCode,
              input.permanent,
              input.backoffSeconds,
              input.maxAttempts,
              input.nowUtc.toISOString(),
            ],
          );
          const row = result.rows[0];
          if (!row) {
            return null;
          }
          return {
            id: String(row.id).toLowerCase(),
            status: String(row.status),
            updated: Boolean(row.updated),
          };
        },
        executor,
      );
    },

    async getBriefingBatchStatus(input): Promise<BriefingBatchStatusResponse> {
      try {
        return await withSystemBypassTx(
          {
            scope: "SYSTEM_COMPENSATION",
            correlationId: input.correlationId,
            reason: "Read aggregated organizer briefing batch status without PII",
          },
          async (tx) => {
            const result = await tx.query<Record<string, unknown>>(
              `SELECT * FROM public.oak_get_briefing_batch_status(
                 $1::uuid, $2::uuid, $3::uuid, $4::text[]
               )`,
              [input.actorUserId, input.eventId, input.batchId, [...input.allowedRoles]],
            );
            const row = result.rows[0];
            if (!row) {
              throw briefingNotFoundError();
            }
            return {
              batchId: String(row.batch_id).toLowerCase(),
              eventId: String(row.event_id).toLowerCase(),
              provider: "resend_sandbox",
              totalRecipients: Number(row.total_recipients),
              sentCount: Number(row.sent_count),
              pendingCount: Number(row.pending_count),
              failedCount: Number(row.failed_count),
              createdAtUtc: toUtcIsoString(row.created_at_utc),
            };
          },
          executor,
        );
      } catch (error) {
        return mapBriefingRpcError(error);
      }
    },

    async listBriefingBatches(input): Promise<{
      readonly items: readonly BriefingBatchStatusResponse[];
      readonly totalItems: number;
    }> {
      try {
        return await withSystemBypassTx(
          {
            scope: "SYSTEM_COMPENSATION",
            correlationId: input.correlationId,
            reason: "List aggregated confirmed organizer briefing batches without PII",
          },
          async (tx) => {
            const result = await tx.query<Record<string, unknown>>(
              `SELECT * FROM public.oak_list_briefing_batches(
                 $1::uuid, $2::uuid, $3::integer, $4::integer
               )`,
              [input.actorUserId, input.eventId, input.limit, input.offset],
            );
            const first = result.rows[0];
            const totalItems = first ? Number(first.total_items) : 0;
            const items = result.rows
              .filter((row) => row.batch_id !== null && row.batch_id !== undefined)
              .map((row) => ({
                batchId: String(row.batch_id).toLowerCase(),
                eventId: String(row.event_id).toLowerCase(),
                provider: "resend_sandbox" as const,
                totalRecipients: Number(row.total_recipients),
                sentCount: Number(row.sent_count),
                pendingCount: Number(row.pending_count),
                failedCount: Number(row.failed_count),
                createdAtUtc: toUtcIsoString(row.created_at_utc),
              }));
            return { items, totalItems };
          },
          executor,
        );
      } catch (error) {
        return mapBriefingRpcError(error);
      }
    },
  };
}
