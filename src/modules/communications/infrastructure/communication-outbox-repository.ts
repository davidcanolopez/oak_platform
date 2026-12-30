/**
 * ONLY file in src/modules/communications/** permitted to import withSystemBypassTx (SEC-CTRL-12).
 * Always executes under scope = "SYSTEM_COMPENSATION" calling the 3 SECURITY DEFINER outbox RPCs.
 */
import type { DbExecutor } from "@/shared/infrastructure/db";
import { withSystemBypassTx } from "@/shared/infrastructure/db/admin-client";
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
