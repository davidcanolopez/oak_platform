import type { DbExecutor } from "@/shared/infrastructure/db";
import { withSystemBypassTx } from "@/shared/infrastructure/db/admin-client";
import type { ExtractedStripeWebhookEvent } from "../domain/webhook-policy";

export interface ProcessWebhookEventRepoInput {
  readonly event: ExtractedStripeWebhookEvent;
  readonly correlationId: string;
}

export interface ProcessWebhookEventRepoResult {
  readonly webhookEventId: string;
  readonly providerEventId: string;
  readonly processingStatus: string;
  readonly ackStatus: string;
  readonly idempotentReplay: boolean;
  readonly paymentId: string | null;
  readonly registrationId: string | null;
  readonly reconciledFromPaymentId: string | null;
  readonly conflictReason: string | null;
  readonly compensationStatus: string | null;
  readonly providerPaymentIntentId: string | null;
  readonly amountCents: number | null;
  readonly currency: string | null;
  readonly alertId: string | null;
  readonly alertSummaryCode: string | null;
  readonly httpStatus: number;
  readonly shouldTriggerRefund: boolean;
  readonly shouldRetryRefund: boolean;
  readonly refundIdempotencyKey: string | null;
  readonly outboxCreated: boolean;
}

export interface MarkRefundInitiatedRepoInput {
  readonly webhookEventId: string;
  readonly providerRefundId: string;
  readonly correlationId: string;
}

export interface MarkRefundInitiatedRepoResult {
  readonly webhookEventId: string;
  readonly processingStatus: string;
  readonly compensationStatus: string | null;
  readonly providerRefundId: string | null;
  readonly refundAttemptCount: number;
  readonly transitioned: boolean;
}

export interface RecordCompensationFailureRepoInput {
  readonly webhookEventId: string;
  readonly errorCode: string;
  readonly permanent: boolean;
  readonly correlationId: string;
}

export interface RecordCompensationFailureRepoResult {
  readonly webhookEventId: string;
  readonly processingStatus: string;
  readonly compensationStatus: string | null;
  readonly refundAttemptCount: number;
  readonly lastErrorCode: string | null;
  readonly updated: boolean;
}

export interface PaymentWebhookRepository {
  processStripeWebhookEvent(
    input: ProcessWebhookEventRepoInput,
  ): Promise<ProcessWebhookEventRepoResult>;
  markLateSettlementRefundInitiated(
    input: MarkRefundInitiatedRepoInput,
  ): Promise<MarkRefundInitiatedRepoResult>;
  recordWebhookCompensationFailure(
    input: RecordCompensationFailureRepoInput,
  ): Promise<RecordCompensationFailureRepoResult>;
}

function nullableString(value: unknown): string | null {
  return value === null || value === undefined ? null : String(value);
}

function nullableLowerUuid(value: unknown): string | null {
  return value === null || value === undefined ? null : String(value).toLowerCase();
}

function nullableNumber(value: unknown): number | null {
  return value === null || value === undefined ? null : Number(value);
}

export function createPgPaymentWebhookRepository(executor?: DbExecutor): PaymentWebhookRepository {
  return {
    async processStripeWebhookEvent(
      input: ProcessWebhookEventRepoInput,
    ): Promise<ProcessWebhookEventRepoResult> {
      return withSystemBypassTx(
        {
          scope: "SYSTEM_WEBHOOK",
          correlationId: input.correlationId,
          reason: "Process verified Stripe webhook event atomically",
        },
        async (tx) => {
          const result = await tx.query<Record<string, unknown>>(
            `SELECT * FROM public.oak_process_stripe_webhook_event(
               $1::text, $2::text, $3::uuid, $4::jsonb, $5::uuid,
               $6::text, $7::text, $8::text, $9::integer, $10::integer,
               $11::text, $12::text, $13::text
             )`,
            [
              input.event.providerEventId,
              input.event.eventType,
              input.correlationId,
              JSON.stringify(input.event.sanitizedSummary),
              input.event.registrationId,
              input.event.providerCheckoutSessionId,
              input.event.providerPaymentIntentId,
              input.event.providerChargeId,
              input.event.amountCents,
              input.event.amountRefundedCents,
              input.event.currency,
              input.event.paymentStatus,
              input.event.failureReasonCode,
            ],
          );
          const row = result.rows[0];
          if (!row) {
            throw new Error("oak_process_stripe_webhook_event returned no row.");
          }
          return {
            webhookEventId: String(row.webhook_event_id).toLowerCase(),
            providerEventId: String(row.provider_event_id),
            processingStatus: String(row.processing_status),
            ackStatus: String(row.ack_status),
            idempotentReplay: Boolean(row.idempotent_replay),
            paymentId: nullableLowerUuid(row.payment_id),
            registrationId: nullableLowerUuid(row.registration_id),
            reconciledFromPaymentId: nullableLowerUuid(row.reconciled_from_payment_id),
            conflictReason: nullableString(row.conflict_reason),
            compensationStatus: nullableString(row.compensation_status),
            providerPaymentIntentId: nullableString(row.provider_payment_intent_id),
            amountCents: nullableNumber(row.amount_cents),
            currency: nullableString(row.currency),
            alertId: nullableString(row.alert_id),
            alertSummaryCode: nullableString(row.alert_summary_code),
            httpStatus: Number(row.http_status),
            shouldTriggerRefund: Boolean(row.should_trigger_refund),
            shouldRetryRefund: Boolean(row.should_retry_refund),
            refundIdempotencyKey: nullableString(row.refund_idempotency_key),
            outboxCreated: Boolean(row.outbox_created),
          };
        },
        executor,
      );
    },

    async markLateSettlementRefundInitiated(
      input: MarkRefundInitiatedRepoInput,
    ): Promise<MarkRefundInitiatedRepoResult> {
      return withSystemBypassTx(
        {
          scope: "SYSTEM_WEBHOOK",
          correlationId: input.correlationId,
          reason: "Mark late settlement conflict refund as initiated post-COMMIT",
        },
        async (tx) => {
          const result = await tx.query<Record<string, unknown>>(
            `SELECT * FROM public.oak_mark_late_settlement_refund_initiated($1::uuid, $2::text, $3::uuid)`,
            [input.webhookEventId, input.providerRefundId, input.correlationId],
          );
          const row = result.rows[0];
          if (!row) {
            throw new Error("oak_mark_late_settlement_refund_initiated returned no row.");
          }
          return {
            webhookEventId: String(row.webhook_event_id).toLowerCase(),
            processingStatus: String(row.processing_status),
            compensationStatus: nullableString(row.compensation_status),
            providerRefundId: nullableString(row.provider_refund_id),
            refundAttemptCount: Number(row.refund_attempt_count),
            transitioned: Boolean(row.transitioned),
          };
        },
        executor,
      );
    },

    async recordWebhookCompensationFailure(
      input: RecordCompensationFailureRepoInput,
    ): Promise<RecordCompensationFailureRepoResult> {
      return withSystemBypassTx(
        {
          scope: "SYSTEM_WEBHOOK",
          correlationId: input.correlationId,
          reason: "Record late settlement refund failure attempt post-COMMIT",
        },
        async (tx) => {
          const result = await tx.query<Record<string, unknown>>(
            `SELECT * FROM public.oak_record_webhook_compensation_failure($1::uuid, $2::text, $3::boolean, $4::uuid)`,
            [input.webhookEventId, input.errorCode, input.permanent, input.correlationId],
          );
          const row = result.rows[0];
          if (!row) {
            throw new Error("oak_record_webhook_compensation_failure returned no row.");
          }
          return {
            webhookEventId: String(row.webhook_event_id).toLowerCase(),
            processingStatus: String(row.processing_status),
            compensationStatus: nullableString(row.compensation_status),
            refundAttemptCount: Number(row.refund_attempt_count),
            lastErrorCode: nullableString(row.last_error_code),
            updated: Boolean(row.updated),
          };
        },
        executor,
      );
    },
  };
}
