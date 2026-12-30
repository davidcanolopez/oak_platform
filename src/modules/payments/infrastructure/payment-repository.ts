import { assertAuditMetadataSafe, scrubAuditMetadata } from "@/modules/audit-observability";
import type { RegistrationStatus } from "@/modules/registration/domain/registration";
import { withRlsContext, type DbExecutor, type DbTransaction } from "@/shared/infrastructure/db";
import type { PaymentStatus } from "../domain/checkout-outcome";
import { mapPaymentRpcError } from "../domain/payment-errors";
import { PAYMENT_MODE_TEST, PAYMENT_PROVIDER_STRIPE_TEST } from "../domain/payments";

export interface PaymentAttemptRecord {
  readonly paymentId: string;
  readonly registrationId: string;
  readonly userId: string;
  readonly eventId: string;
  readonly eventModalityId: string;
  readonly priceTierId: string;
  readonly status: "CREATED";
  readonly mode: typeof PAYMENT_MODE_TEST;
  readonly provider: typeof PAYMENT_PROVIDER_STRIPE_TEST;
  readonly amountCents: number;
  readonly unitAmountCents: number;
  readonly feeCents: number;
  readonly currency: "EUR";
  readonly idempotencyKey: string;
  readonly providerCheckoutSessionId: string | null;
  readonly reservedUntilUtc: string;
  readonly eventTitle: string;
  readonly modalityName: string;
  readonly reusedAttempt: boolean;
  readonly createdAttempt: boolean;
}

export interface CreateOrReusePaymentAttemptInput {
  readonly userId: string;
  readonly registrationId: string;
  readonly knownPriceTierId: string;
  readonly correlationId: string;
  readonly nowUtc: Date;
}

export interface AttachCheckoutSessionInput {
  readonly userId: string;
  readonly registrationId: string;
  readonly paymentId: string;
  readonly providerCheckoutSessionId: string;
}

export interface AttachCheckoutSessionResult {
  readonly paymentId: string;
  readonly registrationId: string;
  readonly status: string;
  readonly providerCheckoutSessionId: string;
  readonly attached: boolean;
  readonly alreadyAttached: boolean;
}

export interface FailPaymentAndReleaseHoldInput {
  readonly userId: string;
  readonly registrationId: string;
  readonly paymentId: string;
  readonly correlationId: string;
}

export interface FailPaymentAndReleaseHoldResult {
  readonly paymentId: string;
  readonly registrationId: string;
  readonly registrationStatus: string;
  readonly paymentStatus: string | null;
  readonly reservedUntilUtc: string | null;
  readonly draftExpiresAtUtc: string | null;
  readonly paymentFailed: boolean;
  readonly released: boolean;
  readonly updatedAtUtc: string;
}

export interface GetCheckoutOutcomeInput {
  readonly actorUserId: string;
  readonly registrationId: string;
}

export interface CheckoutOutcomeRecord {
  readonly registrationId: string;
  readonly registrationCode: string;
  readonly registrationStatus: RegistrationStatus;
  readonly paymentStatus: PaymentStatus | null;
  readonly communicationStatus: string | null;
  readonly unitAmountCents: number;
  readonly feeCents: number;
  readonly totalCents: number;
  readonly currency: "EUR";
  readonly reservedUntilUtc: string | null;
  readonly eventStatus: string | null;
  readonly registrationClosesAtUtc: string | null;
  readonly orgStatus: string | null;
}

export interface CheckoutOutcomeRepository {
  getCheckoutOutcome(input: GetCheckoutOutcomeInput): Promise<CheckoutOutcomeRecord | null>;
}

export interface PaymentRepository {
  createOrReusePaymentAttempt(
    input: CreateOrReusePaymentAttemptInput,
  ): Promise<PaymentAttemptRecord>;
  attachCheckoutSession(input: AttachCheckoutSessionInput): Promise<AttachCheckoutSessionResult>;
  failPaymentAndReleaseHold(
    input: FailPaymentAndReleaseHoldInput,
  ): Promise<FailPaymentAndReleaseHoldResult>;
}

export type PaymentAndOutcomeRepository = PaymentRepository & CheckoutOutcomeRepository;

function toUtcIsoString(value: Date | string): string {
  const date = value instanceof Date ? value : new Date(value);
  return date.toISOString();
}

function toNullableUtcIsoString(value: Date | string | null): string | null {
  if (value === null) {
    return null;
  }
  return toUtcIsoString(value);
}

async function insertPaymentAuditLog(
  tx: DbTransaction,
  input: {
    readonly createdAtUtc: string;
    readonly correlationId: string;
    readonly userId: string;
    readonly action: "PAYMENT_ATTEMPT_CREATED";
    readonly resourceId: string;
    readonly metadataSafe: Record<string, unknown>;
  },
): Promise<void> {
  const validated = assertAuditMetadataSafe(input.metadataSafe);
  const scrubbed = scrubAuditMetadata(validated, { redactAllTelemetryKeys: false });

  await tx.query(
    `INSERT INTO public.audit_logs (
       created_at_utc,
       correlation_id,
       actor_id,
       actor_role,
       organization_id,
       action,
       resource_type,
       resource_id,
       reason,
       metadata_safe
     )
     VALUES (
       $1::timestamptz,
       $2::uuid,
       $3::uuid,
       'ATHLETE',
       NULL,
       $4,
       'Payment',
       $5::uuid,
       NULL,
       $6::jsonb
     )`,
    [
      input.createdAtUtc,
      input.correlationId,
      input.userId,
      input.action,
      input.resourceId,
      JSON.stringify(scrubbed),
    ],
  );
}

export function createPgPaymentRepository(executor?: DbExecutor): PaymentAndOutcomeRepository {
  return {
    async createOrReusePaymentAttempt(
      input: CreateOrReusePaymentAttemptInput,
    ): Promise<PaymentAttemptRecord> {
      const nowUtcIso = input.nowUtc.toISOString();

      try {
        return await withRlsContext(
          { kind: "authenticated", userId: input.userId },
          async (tx) => {
            const rpcResult = await tx.query<Record<string, unknown>>(
              `SELECT * FROM public.oak_create_or_reuse_payment_attempt($1::uuid, $2::uuid)`,
              [input.registrationId, input.knownPriceTierId],
            );
            const row = rpcResult.rows[0];
            if (!row) {
              throw new Error("oak_create_or_reuse_payment_attempt returned no row.");
            }

            const attempt: PaymentAttemptRecord = {
              paymentId: String(row.payment_id).toLowerCase(),
              registrationId: String(row.registration_id).toLowerCase(),
              userId: String(row.user_id).toLowerCase(),
              eventId: String(row.event_id).toLowerCase(),
              eventModalityId: String(row.event_modality_id).toLowerCase(),
              priceTierId: String(row.price_tier_id).toLowerCase(),
              status: "CREATED",
              mode: PAYMENT_MODE_TEST,
              provider: PAYMENT_PROVIDER_STRIPE_TEST,
              amountCents: Number(row.amount_cents),
              unitAmountCents: Number(row.unit_amount_cents),
              feeCents: Number(row.fee_cents),
              currency: "EUR",
              idempotencyKey: String(row.idempotency_key),
              providerCheckoutSessionId:
                row.provider_checkout_session_id === null
                  ? null
                  : String(row.provider_checkout_session_id),
              reservedUntilUtc: toUtcIsoString(row.reserved_until_utc as Date | string),
              eventTitle: String(row.event_title),
              modalityName: String(row.modality_name),
              reusedAttempt: Boolean(row.reused_attempt),
              createdAttempt: Boolean(row.created_attempt),
            };

            if (attempt.createdAttempt) {
              await insertPaymentAuditLog(tx, {
                createdAtUtc: nowUtcIso,
                correlationId: input.correlationId,
                userId: input.userId,
                action: "PAYMENT_ATTEMPT_CREATED",
                resourceId: attempt.paymentId,
                metadataSafe: {
                  flow: "checkout_session_create",
                  registrationId: attempt.registrationId,
                  eventId: attempt.eventId,
                  eventModalityId: attempt.eventModalityId,
                  priceTierId: attempt.priceTierId,
                  amountCents: attempt.amountCents,
                  unitAmountCents: attempt.unitAmountCents,
                  feeCents: attempt.feeCents,
                  currency: attempt.currency,
                  provider: attempt.provider,
                  mode: attempt.mode,
                  attemptKey: attempt.idempotencyKey,
                  hasClientIdempotencyKey: true,
                },
              });
            }

            return attempt;
          },
          executor,
        );
      } catch (error) {
        const mapped = mapPaymentRpcError(error);
        if (mapped) {
          throw mapped;
        }
        throw error;
      }
    },

    async attachCheckoutSession(
      input: AttachCheckoutSessionInput,
    ): Promise<AttachCheckoutSessionResult> {
      try {
        return await withRlsContext(
          { kind: "authenticated", userId: input.userId },
          async (tx) => {
            const rpcResult = await tx.query<Record<string, unknown>>(
              `SELECT * FROM public.oak_attach_payment_checkout_session($1::uuid, $2::uuid, $3::text)`,
              [input.registrationId, input.paymentId, input.providerCheckoutSessionId],
            );
            const row = rpcResult.rows[0];
            if (!row) {
              throw new Error("oak_attach_payment_checkout_session returned no row.");
            }

            return {
              paymentId: String(row.payment_id).toLowerCase(),
              registrationId: String(row.registration_id).toLowerCase(),
              status: String(row.status),
              providerCheckoutSessionId: String(row.provider_checkout_session_id),
              attached: Boolean(row.attached),
              alreadyAttached: Boolean(row.already_attached),
            };
          },
          executor,
        );
      } catch (error) {
        const mapped = mapPaymentRpcError(error);
        if (mapped) {
          throw mapped;
        }
        throw error;
      }
    },

    async failPaymentAndReleaseHold(
      input: FailPaymentAndReleaseHoldInput,
    ): Promise<FailPaymentAndReleaseHoldResult> {
      try {
        return await withRlsContext(
          { kind: "authenticated", userId: input.userId },
          async (tx) => {
            const rpcResult = await tx.query<Record<string, unknown>>(
              `SELECT * FROM public.oak_fail_payment_and_release_checkout_hold($1::uuid, $2::uuid, $3::uuid)`,
              [input.registrationId, input.paymentId, input.correlationId],
            );
            const row = rpcResult.rows[0];
            if (!row) {
              throw new Error("oak_fail_payment_and_release_checkout_hold returned no row.");
            }

            return {
              paymentId: String(row.payment_id).toLowerCase(),
              registrationId: String(row.registration_id).toLowerCase(),
              registrationStatus: String(row.registration_status),
              paymentStatus: row.payment_status === null ? null : String(row.payment_status),
              reservedUntilUtc: toNullableUtcIsoString(
                row.reserved_until_utc as Date | string | null,
              ),
              draftExpiresAtUtc: toNullableUtcIsoString(
                row.draft_expires_at_utc as Date | string | null,
              ),
              paymentFailed: Boolean(row.payment_failed),
              released: Boolean(row.released),
              updatedAtUtc: toUtcIsoString(row.updated_at_utc as Date | string),
            };
          },
          executor,
        );
      } catch (error) {
        const mapped = mapPaymentRpcError(error);
        if (mapped) {
          throw mapped;
        }
        throw error;
      }
    },

    async getCheckoutOutcome(
      input: GetCheckoutOutcomeInput,
    ): Promise<CheckoutOutcomeRecord | null> {
      return withRlsContext(
        { kind: "authenticated", userId: input.actorUserId },
        async (tx) => {
          const result = await tx.query<Record<string, unknown>>(
            `SELECT
               r.id AS registration_id,
               r.registration_code,
               r.status AS registration_status,
               r.unit_amount_cents,
               r.fee_cents,
               r.total_cents,
               r.currency,
               r.reserved_until_utc,
               e.status AS event_status,
               e.registration_closes_at_utc,
               o.status AS org_status,
               (
                 SELECT p.status
                   FROM public.payments AS p
                  WHERE p.registration_id = r.id
                  ORDER BY p.created_at_utc DESC, p.id DESC
                  LIMIT 1
               ) AS payment_status,
               (
                 SELECT c.status
                   FROM public.communication_logs AS c
                  WHERE c.registration_id = r.id
                    AND c.recipient_user_id = $2::uuid
                    AND c.communication_type = 'REGISTRATION_CONFIRMATION'
                  ORDER BY c.created_at_utc DESC, c.id DESC
                  LIMIT 1
               ) AS communication_status
             FROM public.registrations AS r
             LEFT JOIN public.events AS e
               ON e.id = r.event_id
             LEFT JOIN public.organizations AS o
               ON o.id = e.organization_id
             WHERE r.id = $1::uuid
               AND r.user_id = $2::uuid`,
            [input.registrationId, input.actorUserId],
          );

          const row = result.rows[0];
          if (!row) {
            return null;
          }

          return {
            registrationId: String(row.registration_id).toLowerCase(),
            registrationCode: String(row.registration_code),
            registrationStatus: String(row.registration_status) as RegistrationStatus,
            paymentStatus:
              row.payment_status === null || row.payment_status === undefined
                ? null
                : (String(row.payment_status) as PaymentStatus),
            communicationStatus:
              row.communication_status === null || row.communication_status === undefined
                ? null
                : String(row.communication_status),
            unitAmountCents: Number(row.unit_amount_cents),
            feeCents: Number(row.fee_cents),
            totalCents: Number(row.total_cents),
            currency: "EUR",
            reservedUntilUtc: toNullableUtcIsoString(
              row.reserved_until_utc as Date | string | null,
            ),
            eventStatus:
              row.event_status === null || row.event_status === undefined
                ? null
                : String(row.event_status),
            registrationClosesAtUtc: toNullableUtcIsoString(
              row.registration_closes_at_utc as Date | string | null,
            ),
            orgStatus:
              row.org_status === null || row.org_status === undefined
                ? null
                : String(row.org_status),
          };
        },
        executor,
      );
    },
  };
}
