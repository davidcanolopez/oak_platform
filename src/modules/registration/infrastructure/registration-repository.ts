import { formatPgDateToIso, upsertAthleteProfileInTx } from "@/modules/athlete";
import { assertAuditMetadataSafe, scrubAuditMetadata } from "@/modules/audit-observability";
import type {
  RegistrationDetailResponse,
  RegistrationParticipantDto,
  SaveParticipantStepRequest,
} from "@/shared/contracts/registration";
import { withRlsContext, type DbExecutor, type DbTransaction } from "@/shared/infrastructure/db";
import { recomputePricingBreakdown } from "../domain/pricing";
import {
  CURRENCY_EUR,
  EVENT_TIMEZONE_MADRID,
  REGISTRATION_CODE_MAX_RETRIES,
  REGISTRATION_CONSENT_PURPOSES,
  REGISTRATION_DRAFT_CANCEL_REASON,
  REGISTRATION_EXPIRED_DRAFT_CANCEL_REASON,
  REGISTRATION_FREE_CONFIRMED_CANCEL_REASON,
  REGISTRATION_HOLD_EXPIRED_RELEASE_REASON,
  REGISTRATION_PENDING_CANCEL_REASON,
  computeCompletedStage,
  computeDraftExpiresAtUtc,
  hasPriceTierChanged,
  isDraftExpired,
  type RegistrationConsentPurpose,
  type RegistrationStatus,
} from "../domain/registration";
import {
  extractPgErrorDetails,
  isUniqueConstraintViolation,
  mapDraftModalityRpcError,
  mapSlotRpcError,
  registrationNotDraftError,
} from "../domain/registration-errors";
import { generateRegistrationCode } from "./registration-code";

export interface StartOrResumeDraftRepoInput {
  readonly userId: string;
  readonly eventId: string;
  readonly eventModalityId: string;
  readonly correlationId: string;
  readonly nowUtc: Date;
}

export type StartOrResumeDraftRepoResult =
  | {
      readonly kind: "created";
      readonly detail: RegistrationDetailResponse;
      readonly recycledExpiredDraft: boolean;
    }
  | { readonly kind: "resumed"; readonly detail: RegistrationDetailResponse }
  | { readonly kind: "event_not_found" }
  | { readonly kind: "modality_not_found" }
  | { readonly kind: "event_not_open" }
  | { readonly kind: "deadline_passed" }
  | { readonly kind: "capacity_exhausted" }
  | { readonly kind: "no_active_price_tier" }
  | { readonly kind: "duplicate_active" }
  | { readonly kind: "duplicate_draft" };

export interface GetRegistrationDetailRepoInput {
  readonly userId: string;
  readonly registrationId: string;
  readonly nowUtc: Date;
}

export type GetRegistrationDetailRepoResult =
  | { readonly kind: "found"; readonly detail: RegistrationDetailResponse }
  | { readonly kind: "not_found" }
  | { readonly kind: "forbidden" }
  | { readonly kind: "draft_expired" };

export interface UpdateDraftModalityRepoInput {
  readonly userId: string;
  readonly registrationId: string;
  readonly eventModalityId: string;
  readonly correlationId: string;
  readonly nowUtc: Date;
}

export interface UpdateDraftModalityRepoResult {
  readonly kind: "updated";
  readonly detail: RegistrationDetailResponse;
  readonly changed: boolean;
}

export interface RefreshDraftPricingRepoInput {
  readonly userId: string;
  readonly registrationId: string;
  readonly correlationId: string;
  readonly nowUtc: Date;
}

export type RefreshDraftPricingRepoResult =
  | {
      readonly kind: "refreshed";
      readonly detail: RegistrationDetailResponse;
      readonly changed: boolean;
      readonly previousPriceTierId: string;
      readonly previousTotalCents: number;
    }
  | { readonly kind: "not_found" }
  | { readonly kind: "forbidden" }
  | { readonly kind: "not_draft" }
  | { readonly kind: "draft_expired" };

export interface SaveParticipantStepRepoInput {
  readonly userId: string;
  readonly registrationId: string;
  readonly participant: SaveParticipantStepRequest;
  readonly correlationId: string;
  readonly nowUtc: Date;
}

export type SaveParticipantStepRepoResult =
  | { readonly kind: "saved"; readonly detail: RegistrationDetailResponse }
  | { readonly kind: "not_found" }
  | { readonly kind: "forbidden" }
  | { readonly kind: "not_draft" }
  | { readonly kind: "draft_expired" };

export interface SubmitReviewStepRepoInput {
  readonly userId: string;
  readonly registrationId: string;
  readonly regulationConsentVersion: string;
  readonly acceptEventCommunications: boolean;
  readonly communicationsConsentVersion: string | null;
  readonly knownPriceTierId: string | null;
  readonly evidenceContext: string;
  readonly correlationId: string;
  readonly nowUtc: Date;
}

export type SubmitReviewStepRepoResult =
  | {
      readonly kind: "reviewed";
      readonly detail: RegistrationDetailResponse;
      readonly consentsInsertedCount: number;
    }
  | { readonly kind: "not_found" }
  | { readonly kind: "forbidden" }
  | { readonly kind: "not_draft" }
  | { readonly kind: "draft_expired" }
  | { readonly kind: "stage_incomplete" }
  | { readonly kind: "event_not_open" }
  | { readonly kind: "deadline_passed" }
  | { readonly kind: "no_active_price_tier" }
  | { readonly kind: "price_tier_changed" };

export interface CancelDraftRegistrationRepoInput {
  readonly userId: string;
  readonly registrationId: string;
  readonly hasUserReason: boolean;
  readonly userReasonLength: number;
  readonly correlationId: string;
  readonly nowUtc: Date;
}

export type CancelDraftRegistrationRepoResult =
  | { readonly kind: "cancelled"; readonly detail: RegistrationDetailResponse }
  | { readonly kind: "not_found" }
  | { readonly kind: "forbidden" }
  | { readonly kind: "cancel_scope_conflict" };

export interface ReserveRegistrationSlotRepoInput {
  readonly userId: string;
  readonly registrationId: string;
  readonly knownPriceTierId: string | null;
  readonly correlationId: string;
  readonly nowUtc: Date;
}

export type ReserveRegistrationSlotRepoResult =
  | {
      readonly kind: "reserved";
      readonly detail: RegistrationDetailResponse;
      readonly alreadyReserved: boolean;
      readonly slotReserved: boolean;
    }
  | { readonly kind: "not_found" }
  | { readonly kind: "forbidden" };

export interface ConfirmFreeRegistrationRepoInput {
  readonly userId: string;
  readonly registrationId: string;
  readonly knownPriceTierId: string;
  readonly hasClientIdempotencyKey: boolean;
  readonly correlationId: string;
  readonly nowUtc: Date;
}

export type ConfirmFreeRegistrationRepoResult =
  | {
      readonly kind: "confirmed";
      readonly detail: RegistrationDetailResponse;
      readonly alreadyConfirmed: boolean;
      readonly slotConsumed: boolean;
      readonly outboxEnqueued: boolean;
    }
  | { readonly kind: "not_found" }
  | { readonly kind: "forbidden" }
  | { readonly kind: "payment_required" }
  | { readonly kind: "price_tier_changed" };

export interface ReleaseOwnExpiredHoldRepoInput {
  readonly userId: string;
  readonly registrationId: string;
  readonly correlationId: string;
  readonly nowUtc: Date;
}

export type ReleaseOwnExpiredHoldRepoResult =
  | {
      readonly kind: "released";
      readonly detail: RegistrationDetailResponse;
      readonly released: boolean;
      readonly failedPaymentsCount: number;
    }
  | { readonly kind: "not_found" }
  | { readonly kind: "forbidden" };

export interface CancelRegistrationRepoInput {
  readonly userId: string;
  readonly registrationId: string;
  readonly hasUserReason: boolean;
  readonly userReasonLength: number;
  readonly correlationId: string;
  readonly nowUtc: Date;
}

export type CancelRegistrationRepoResult =
  | {
      readonly kind: "cancelled";
      readonly detail: RegistrationDetailResponse;
      readonly previousStatus: RegistrationStatus;
      readonly releasedSlot: boolean;
      readonly failedPaymentsCount: number;
    }
  | { readonly kind: "not_found" }
  | { readonly kind: "forbidden" };

export interface WorkerReleaseExpiredHoldResult {
  readonly id: string;
  readonly userId: string;
  readonly eventId: string;
  readonly eventModalityId: string;
  readonly status: RegistrationStatus;
  readonly reservedUntilUtc: string | null;
  readonly draftExpiresAtUtc: string | null;
  readonly released: boolean;
  readonly failedPaymentsCount: number;
  readonly updatedAtUtc: string;
}

export interface RegistrationRepository {
  startOrResumeDraft(input: StartOrResumeDraftRepoInput): Promise<StartOrResumeDraftRepoResult>;
  getRegistrationDetail(
    input: GetRegistrationDetailRepoInput,
  ): Promise<GetRegistrationDetailRepoResult>;
  updateDraftModality(input: UpdateDraftModalityRepoInput): Promise<UpdateDraftModalityRepoResult>;
  refreshDraftPricing?(input: RefreshDraftPricingRepoInput): Promise<RefreshDraftPricingRepoResult>;
  saveParticipantStep(input: SaveParticipantStepRepoInput): Promise<SaveParticipantStepRepoResult>;
  submitReviewStep(input: SubmitReviewStepRepoInput): Promise<SubmitReviewStepRepoResult>;
  cancelDraftRegistration(
    input: CancelDraftRegistrationRepoInput,
  ): Promise<CancelDraftRegistrationRepoResult>;
  reserveRegistrationSlot?(
    input: ReserveRegistrationSlotRepoInput,
  ): Promise<ReserveRegistrationSlotRepoResult>;
  confirmFreeRegistration?(
    input: ConfirmFreeRegistrationRepoInput,
  ): Promise<ConfirmFreeRegistrationRepoResult>;
  releaseOwnExpiredPendingRegistration?(
    input: ReleaseOwnExpiredHoldRepoInput,
  ): Promise<ReleaseOwnExpiredHoldRepoResult>;
  cancelRegistration?(input: CancelRegistrationRepoInput): Promise<CancelRegistrationRepoResult>;
}

export interface RegistrationRepositoryOptions {
  readonly codeGenerator?: () => string;
}

interface ActivePriceTierRow {
  readonly id: string;
  readonly amount_cents: number;
  readonly management_fee_cents: number;
  readonly total_cents: number;
  readonly currency: string;
}

interface EventAvailabilityRow {
  readonly id: string;
  readonly event_status: string;
  readonly registration_closes_at_utc: Date | string;
  readonly org_status: string | null;
}

interface ModalityAvailabilityRow {
  readonly id: string;
  readonly event_id: string;
  readonly capacity_limit: number;
  readonly reserved_count: number;
}

interface ExistingRegistrationRow {
  readonly id: string;
  readonly user_id: string;
  readonly event_id: string;
  readonly event_modality_id: string;
  readonly price_tier_id: string;
  readonly status: string;
  readonly unit_amount_cents: number;
  readonly fee_cents: number;
  readonly total_cents: number;
  readonly currency: string;
  readonly draft_expires_at_utc: Date | string | null;
}

interface RegistrationDetailJoinedRow {
  readonly id: string;
  readonly registration_code: string;
  readonly user_id: string;
  readonly event_id: string;
  readonly event_slug: string;
  readonly event_title: string;
  readonly event_starts_at_utc: Date | string;
  readonly event_timezone: string;
  readonly event_modality_id: string;
  readonly modality_name: string;
  readonly price_tier_id: string;
  readonly status: string;
  readonly unit_amount_cents: number;
  readonly fee_cents: number;
  readonly total_cents: number;
  readonly currency: string;
  readonly draft_expires_at_utc: Date | string | null;
  readonly reserved_until_utc: Date | string | null;
  readonly confirmed_at_utc: Date | string | null;
  readonly created_at_utc: Date | string;
  readonly updated_at_utc: Date | string;
  readonly has_regulation_consent: boolean;
  readonly participant_id: string | null;
  readonly participant_full_name: string | null;
  readonly participant_email: string | null;
  readonly participant_birth_date: Date | string | null;
  readonly participant_phone: string | null;
  readonly participant_emergency_contact: string | null;
  readonly participant_club_or_team: string | null;
  readonly participant_document_type: string | null;
  readonly participant_document_number: string | null;
  readonly participant_anonymized_at_utc: Date | string | null;
}

interface DraftModalityRpcRow {
  readonly id: string;
  readonly previous_event_modality_id: string;
  readonly event_modality_id: string;
  readonly previous_price_tier_id: string;
  readonly price_tier_id: string;
  readonly previous_unit_amount_cents: number;
  readonly unit_amount_cents: number;
  readonly previous_fee_cents: number;
  readonly fee_cents: number;
  readonly previous_total_cents: number;
  readonly total_cents: number;
  readonly currency: string;
  readonly changed: boolean;
}

type RegistrationAuditAction =
  | "REGISTRATION_DRAFT_CREATED"
  | "REGISTRATION_EXPIRED_DRAFT_CANCELLED"
  | "REGISTRATION_MODALITY_UPDATED"
  | "REGISTRATION_SLOT_RESERVED"
  | "REGISTRATION_RESERVATION_RELEASED"
  | "REGISTRATION_CONFIRMED_FREE"
  | "REGISTRATION_CANCELLED"
  | "CONSENT_RECORDED"
  | "ATHLETE_PROFILE_UPDATED";

type RegistrationAuditResourceType = "Registration" | "ConsentRecord" | "AthleteProfile";

function toUtcIsoString(value: Date | string): string {
  if (value instanceof Date) {
    return value.toISOString();
  }
  const parsedMs = Date.parse(value);
  if (Number.isNaN(parsedMs)) {
    throw new Error("Invalid UTC timestamp returned by database.");
  }
  return new Date(parsedMs).toISOString();
}

function toNullableUtcIsoString(value: Date | string | null): string | null {
  return value === null ? null : toUtcIsoString(value);
}

async function insertRegistrationAuditLog(
  tx: DbTransaction,
  input: {
    readonly createdAtUtc: string;
    readonly correlationId: string;
    readonly userId: string;
    readonly action: RegistrationAuditAction;
    readonly resourceType: RegistrationAuditResourceType;
    readonly resourceId: string;
    readonly reason: string | null;
    readonly metadataSafe: Record<string, unknown>;
  },
): Promise<void> {
  assertAuditMetadataSafe(input.metadataSafe);
  const scrubbed = scrubAuditMetadata(input.metadataSafe);

  await tx.query(
    `INSERT INTO public.audit_logs
       (created_at_utc, correlation_id, actor_id, actor_role, organization_id, action, resource_type, resource_id, reason, metadata_safe)
     VALUES
       ($1::timestamptz, $2::uuid, $3::uuid, 'ATHLETE', NULL, $4, $5, $6::uuid, $7, $8::jsonb)`,
    [
      input.createdAtUtc,
      input.correlationId,
      input.userId,
      input.action,
      input.resourceType,
      input.resourceId,
      input.reason,
      JSON.stringify(scrubbed),
    ],
  );
}

async function selectActivePriceTier(
  tx: DbTransaction,
  eventModalityId: string,
): Promise<ActivePriceTierRow | null> {
  const result = await tx.query<Record<string, unknown>>(
    `SELECT
       pt.id,
       pt.amount_cents,
       pt.management_fee_cents,
       pt.total_cents,
       pt.currency,
       pt.max_quantity,
       pt.active_count,
       pt.remaining_quantity
     FROM public.oak_select_active_price_tier($1::uuid) AS pt`,
    [eventModalityId],
  );

  const row = result.rows[0];
  if (!row) {
    return null;
  }

  const remainingQuantity = row.remaining_quantity;
  if (
    remainingQuantity !== undefined &&
    (!Number.isSafeInteger(Number(remainingQuantity)) || Number(remainingQuantity) <= 0)
  ) {
    return null;
  }

  const breakdown = recomputePricingBreakdown({
    id: String(row.id),
    amountCents: Number(row.amount_cents),
    managementFeeCents: Number(row.management_fee_cents),
    totalCents: Number(row.total_cents),
    currency: String(row.currency),
  });

  return {
    id: breakdown.priceTierId,
    amount_cents: breakdown.unitAmountCents,
    management_fee_cents: breakdown.feeCents,
    total_cents: breakdown.totalCents,
    currency: breakdown.currency,
  };
}

async function selectEventAvailability(
  tx: DbTransaction,
  eventId: string,
): Promise<EventAvailabilityRow | null> {
  const result = await tx.query<Record<string, unknown>>(
    `SELECT
       e.id,
       e.status AS event_status,
       e.registration_closes_at_utc,
       o.status AS org_status
     FROM public.events AS e
     LEFT JOIN public.organizations AS o
       ON o.id = e.organization_id
     WHERE e.id = $1::uuid
     LIMIT 1`,
    [eventId],
  );

  const row = result.rows[0];
  if (!row) {
    return null;
  }
  return row as unknown as EventAvailabilityRow;
}

async function selectModalityAvailability(
  tx: DbTransaction,
  eventId: string,
  eventModalityId: string,
): Promise<ModalityAvailabilityRow | null> {
  const result = await tx.query<Record<string, unknown>>(
    `SELECT
       em.id,
       em.event_id,
       em.capacity_limit,
       em.reserved_count
     FROM public.event_modalities AS em
     WHERE em.id = $1::uuid
       AND em.event_id = $2::uuid
     LIMIT 1`,
    [eventModalityId, eventId],
  );

  const row = result.rows[0];
  if (!row) {
    return null;
  }
  return {
    id: String(row.id).toLowerCase(),
    event_id: String(row.event_id).toLowerCase(),
    capacity_limit: Number(row.capacity_limit),
    reserved_count: Number(row.reserved_count),
  };
}

async function selectRegistrationForOwnershipCheck(
  tx: DbTransaction,
  registrationId: string,
): Promise<ExistingRegistrationRow | null> {
  const result = await tx.query<Record<string, unknown>>(
    `SELECT
       r.id,
       r.user_id,
       r.event_id,
       r.event_modality_id,
       r.price_tier_id,
       r.status,
       r.unit_amount_cents,
       r.fee_cents,
       r.total_cents,
       r.currency,
       r.draft_expires_at_utc
     FROM public.registrations AS r
     WHERE r.id = $1::uuid
     LIMIT 1`,
    [registrationId],
  );

  const row = result.rows[0];
  if (!row) {
    return null;
  }
  return {
    id: String(row.id).toLowerCase(),
    user_id: String(row.user_id).toLowerCase(),
    event_id: String(row.event_id).toLowerCase(),
    event_modality_id: String(row.event_modality_id).toLowerCase(),
    price_tier_id: String(row.price_tier_id).toLowerCase(),
    status: String(row.status),
    unit_amount_cents: Number(row.unit_amount_cents),
    fee_cents: Number(row.fee_cents),
    total_cents: Number(row.total_cents),
    currency: String(row.currency),
    draft_expires_at_utc: row.draft_expires_at_utc as Date | string | null,
  };
}

function mapParticipantFromRow(
  row: RegistrationDetailJoinedRow,
): RegistrationParticipantDto | null {
  if (row.participant_id === null) {
    return null;
  }
  if (row.participant_document_type !== null || row.participant_document_number !== null) {
    throw new Error("D1-09 invariant violation: participant document columns must remain NULL.");
  }

  return {
    id: String(row.participant_id).toLowerCase(),
    fullName: String(row.participant_full_name),
    email: String(row.participant_email).toLowerCase(),
    birthDate: formatPgDateToIso(row.participant_birth_date),
    phone: row.participant_phone === null ? null : String(row.participant_phone),
    emergencyContact:
      row.participant_emergency_contact === null ? null : String(row.participant_emergency_contact),
    clubOrTeam: row.participant_club_or_team === null ? null : String(row.participant_club_or_team),
    documentType: null,
    documentNumber: null,
    anonymizedAtUtc: toNullableUtcIsoString(row.participant_anonymized_at_utc),
  };
}

async function loadRegistrationDetailInTx(
  tx: DbTransaction,
  registrationId: string,
  actorUserId: string,
): Promise<
  | { readonly kind: "found"; readonly detail: RegistrationDetailResponse }
  | { readonly kind: "not_found" }
  | { readonly kind: "forbidden" }
> {
  const result = await tx.query<Record<string, unknown>>(
    `SELECT
       r.id,
       r.registration_code,
       r.user_id,
       r.event_id,
       e.slug AS event_slug,
       e.title AS event_title,
       e.starts_at_utc AS event_starts_at_utc,
       e.timezone AS event_timezone,
       r.event_modality_id,
       em.name AS modality_name,
       r.price_tier_id,
       r.status,
       r.unit_amount_cents,
       r.fee_cents,
       r.total_cents,
       r.currency,
       r.draft_expires_at_utc,
       r.reserved_until_utc,
       r.confirmed_at_utc,
       r.created_at_utc,
       r.updated_at_utc,
       EXISTS (
         SELECT 1
         FROM public.consent_records AS cr
         WHERE cr.registration_id = r.id
           AND cr.user_id = r.user_id
           AND cr.purpose = 'EVENT_REGULATION_ACCEPTANCE'
           AND cr.granted = TRUE
       ) AS has_regulation_consent,
       rp.id AS participant_id,
       rp.full_name AS participant_full_name,
       rp.email AS participant_email,
       to_char(rp.birth_date, 'YYYY-MM-DD') AS participant_birth_date,
       rp.phone AS participant_phone,
       rp.emergency_contact AS participant_emergency_contact,
       rp.club_or_team AS participant_club_or_team,
       rp.document_type AS participant_document_type,
       rp.document_number AS participant_document_number,
       rp.anonymized_at_utc AS participant_anonymized_at_utc
     FROM public.registrations AS r
     JOIN public.events AS e
       ON e.id = r.event_id
     JOIN public.event_modalities AS em
       ON em.id = r.event_modality_id
      AND em.event_id = r.event_id
     LEFT JOIN public.registration_participants AS rp
       ON rp.registration_id = r.id
     WHERE r.id = $1::uuid
     LIMIT 1`,
    [registrationId],
  );

  const rawRow = result.rows[0];
  if (!rawRow) {
    return { kind: "not_found" };
  }

  const row = rawRow as unknown as RegistrationDetailJoinedRow;
  if (String(row.user_id).toLowerCase() !== actorUserId.toLowerCase()) {
    return { kind: "forbidden" };
  }

  const status = String(row.status) as RegistrationStatus;
  const activeTier =
    status === "DRAFT" ? await selectActivePriceTier(tx, String(row.event_modality_id)) : null;

  const participant = mapParticipantFromRow(row);
  const priceChangedSinceDraft = hasPriceTierChanged({
    status,
    registrationPriceTierId: String(row.price_tier_id),
    registrationUnitAmountCents: Number(row.unit_amount_cents),
    registrationFeeCents: Number(row.fee_cents),
    registrationTotalCents: Number(row.total_cents),
    registrationCurrency: String(row.currency),
    activeTier: activeTier
      ? {
          id: activeTier.id,
          amountCents: activeTier.amount_cents,
          managementFeeCents: activeTier.management_fee_cents,
          totalCents: activeTier.total_cents,
          currency: activeTier.currency,
        }
      : null,
  });

  const detail: RegistrationDetailResponse = {
    id: String(row.id).toLowerCase(),
    registrationCode: String(row.registration_code),
    userId: String(row.user_id).toLowerCase(),
    eventId: String(row.event_id).toLowerCase(),
    eventSlug: String(row.event_slug),
    eventTitle: String(row.event_title),
    eventStartsAtUtc: toUtcIsoString(row.event_starts_at_utc),
    eventTimezone: EVENT_TIMEZONE_MADRID,
    eventModalityId: String(row.event_modality_id).toLowerCase(),
    modalityName: String(row.modality_name),
    priceTierId: String(row.price_tier_id).toLowerCase(),
    status,
    completedStage: computeCompletedStage({
      status,
      hasParticipant: participant !== null,
      hasRegulationConsent: Boolean(row.has_regulation_consent),
    }),
    pricing: {
      unitAmountCents: Number(row.unit_amount_cents),
      feeCents: Number(row.fee_cents),
      totalCents: Number(row.total_cents),
      currency: CURRENCY_EUR,
    },
    priceChangedSinceDraft,
    draftExpiresAtUtc: toNullableUtcIsoString(row.draft_expires_at_utc),
    reservedUntilUtc: toNullableUtcIsoString(row.reserved_until_utc),
    confirmedAtUtc: toNullableUtcIsoString(row.confirmed_at_utc),
    createdAtUtc: toUtcIsoString(row.created_at_utc),
    updatedAtUtc: toUtcIsoString(row.updated_at_utc),
    participant,
  };

  return { kind: "found", detail };
}

async function insertDraftWithCodeRetry(
  tx: DbTransaction,
  input: {
    readonly userId: string;
    readonly eventId: string;
    readonly eventModalityId: string;
    readonly tier: ActivePriceTierRow;
    readonly draftExpiresAtUtc: string;
    readonly nowUtcIso: string;
  },
  codeGenerator: () => string,
): Promise<string> {
  const maxAttempts = REGISTRATION_CODE_MAX_RETRIES + 1;

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const registrationCode = codeGenerator();
    await tx.query("SAVEPOINT oak_reg_code_insert");
    try {
      const insertResult = await tx.query<{ id: string }>(
        `INSERT INTO public.registrations (
           registration_code,
           user_id,
           event_id,
           event_modality_id,
           price_tier_id,
           status,
           unit_amount_cents,
           fee_cents,
           total_cents,
           currency,
           draft_expires_at_utc,
           reserved_until_utc,
           confirmed_at_utc,
           created_at_utc,
           updated_at_utc
         )
         VALUES (
           $1,
           $2::uuid,
           $3::uuid,
           $4::uuid,
           $5::uuid,
           'DRAFT',
           $6::integer,
           $7::integer,
           $8::integer,
           $9,
           $10::timestamptz,
           NULL,
           NULL,
           $11::timestamptz,
           $11::timestamptz
         )
         RETURNING id`,
        [
          registrationCode,
          input.userId,
          input.eventId,
          input.eventModalityId,
          input.tier.id,
          input.tier.amount_cents,
          input.tier.management_fee_cents,
          input.tier.total_cents,
          input.tier.currency,
          input.draftExpiresAtUtc,
          input.nowUtcIso,
        ],
      );

      await tx.query("RELEASE SAVEPOINT oak_reg_code_insert");
      const insertedId = insertResult.rows[0]?.id;
      if (!insertedId) {
        throw new Error("Registration draft insert returned no id.");
      }
      return String(insertedId).toLowerCase();
    } catch (error) {
      const details = extractPgErrorDetails(error);
      if (isUniqueConstraintViolation(details, "registrations_code_key")) {
        await tx.query("ROLLBACK TO SAVEPOINT oak_reg_code_insert");
        await tx.query("RELEASE SAVEPOINT oak_reg_code_insert");
        if (attempt < maxAttempts - 1) {
          continue;
        }
      }
      throw error;
    }
  }

  throw new Error("Exceeded maximum registration code generation retries.");
}

async function insertConsentIfAbsentInTx(
  tx: DbTransaction,
  input: {
    readonly userId: string;
    readonly registrationId: string;
    readonly purpose: RegistrationConsentPurpose;
    readonly consentVersion: string;
    readonly granted: boolean;
    readonly evidenceContext: string;
    readonly correlationId: string;
    readonly nowUtcIso: string;
  },
): Promise<boolean> {
  const existing = await tx.query<{ id: string }>(
    `SELECT id
     FROM public.consent_records
     WHERE registration_id = $1::uuid
       AND user_id = $2::uuid
       AND purpose = $3
       AND consent_version = $4
       AND granted = $5
     LIMIT 1`,
    [input.registrationId, input.userId, input.purpose, input.consentVersion, input.granted],
  );

  if (existing.rows.length > 0) {
    return false;
  }

  const inserted = await tx.query<{ id: string }>(
    `INSERT INTO public.consent_records (
       user_id,
       registration_id,
       purpose,
       consent_version,
       granted,
       acted_at_utc,
       actor_id,
       evidence_context
     )
     VALUES (
       $1::uuid,
       $2::uuid,
       $3,
       $4,
       $5,
       $6::timestamptz,
       $1::uuid,
       $7
     )
     RETURNING id`,
    [
      input.userId,
      input.registrationId,
      input.purpose,
      input.consentVersion,
      input.granted,
      input.nowUtcIso,
      input.evidenceContext,
    ],
  );

  const insertedId = inserted.rows[0]?.id;
  if (!insertedId) {
    throw new Error("Consent record insert returned no id.");
  }

  await insertRegistrationAuditLog(tx, {
    createdAtUtc: input.nowUtcIso,
    correlationId: input.correlationId,
    userId: input.userId,
    action: "CONSENT_RECORDED",
    resourceType: "ConsentRecord",
    resourceId: String(insertedId).toLowerCase(),
    reason: null,
    metadataSafe: {
      flow: "registration_review_consent",
      purpose: input.purpose,
      consentVersion: input.consentVersion,
      granted: input.granted,
      hasRegistrationId: true,
    },
  });

  return true;
}

export function createPgRegistrationRepository(
  executor?: DbExecutor,
  options?: RegistrationRepositoryOptions,
): RegistrationRepository {
  const codeGenerator = options?.codeGenerator ?? generateRegistrationCode;

  return {
    async startOrResumeDraft(
      input: StartOrResumeDraftRepoInput,
    ): Promise<StartOrResumeDraftRepoResult> {
      const nowUtcIso = input.nowUtc.toISOString();

      try {
        return await withRlsContext(
          { kind: "authenticated", userId: input.userId },
          async (tx) => {
            const eventRow = await selectEventAvailability(tx, input.eventId);
            if (!eventRow) {
              return { kind: "event_not_found" } as const;
            }

            if (eventRow.org_status !== "ACTIVE" || eventRow.event_status !== "PUBLISHED") {
              return { kind: "event_not_open" } as const;
            }

            const closesMs = Date.parse(toUtcIsoString(eventRow.registration_closes_at_utc));
            if (closesMs <= input.nowUtc.getTime()) {
              return { kind: "deadline_passed" } as const;
            }

            const modalityRow = await selectModalityAvailability(
              tx,
              input.eventId,
              input.eventModalityId,
            );
            if (!modalityRow) {
              return { kind: "modality_not_found" } as const;
            }

            const existingRows = await tx.query<Record<string, unknown>>(
              `SELECT id, status, draft_expires_at_utc
               FROM public.registrations
               WHERE user_id = $1::uuid
                 AND event_modality_id = $2::uuid
                 AND status IN ('DRAFT', 'PENDING_PAYMENT', 'CONFIRMED')`,
              [input.userId, input.eventModalityId],
            );

            const hasActive = existingRows.rows.some((row) => {
              const status = String(row.status);
              return status === "PENDING_PAYMENT" || status === "CONFIRMED";
            });
            if (hasActive) {
              return { kind: "duplicate_active" } as const;
            }

            const existingDraft = existingRows.rows.find((row) => String(row.status) === "DRAFT");
            let recycledExpiredDraft = false;

            if (existingDraft) {
              const existingDraftId = String(existingDraft.id).toLowerCase();
              const existingExpiresAtUtc = toNullableUtcIsoString(
                existingDraft.draft_expires_at_utc as Date | string | null,
              );

              if (!isDraftExpired(existingExpiresAtUtc, input.nowUtc)) {
                const resumed = await loadRegistrationDetailInTx(tx, existingDraftId, input.userId);
                if (resumed.kind !== "found") {
                  return { kind: "duplicate_draft" } as const;
                }
                return { kind: "resumed", detail: resumed.detail } as const;
              }

              if (modalityRow.reserved_count >= modalityRow.capacity_limit) {
                return { kind: "capacity_exhausted" } as const;
              }

              const activeTierForRecycle = await selectActivePriceTier(tx, input.eventModalityId);
              if (!activeTierForRecycle) {
                return { kind: "no_active_price_tier" } as const;
              }

              const cancelled = await tx.query<{ id: string }>(
                `UPDATE public.registrations
                 SET status = 'CANCELLED',
                     updated_at_utc = $3::timestamptz
                 WHERE id = $1::uuid
                   AND user_id = $2::uuid
                   AND status = 'DRAFT'
                 RETURNING id`,
                [existingDraftId, input.userId, nowUtcIso],
              );

              if (cancelled.rows.length === 0) {
                return { kind: "duplicate_draft" } as const;
              }

              await insertRegistrationAuditLog(tx, {
                createdAtUtc: nowUtcIso,
                correlationId: input.correlationId,
                userId: input.userId,
                action: "REGISTRATION_EXPIRED_DRAFT_CANCELLED",
                resourceType: "Registration",
                resourceId: existingDraftId,
                reason: REGISTRATION_EXPIRED_DRAFT_CANCEL_REASON,
                metadataSafe: {
                  flow: "registration_expired_draft_recycle",
                  eventId: input.eventId,
                  eventModalityId: input.eventModalityId,
                  previousStatus: "DRAFT",
                  newStatus: "CANCELLED",
                },
              });

              recycledExpiredDraft = true;
            } else if (modalityRow.reserved_count >= modalityRow.capacity_limit) {
              return { kind: "capacity_exhausted" } as const;
            }

            const activeTier = await selectActivePriceTier(tx, input.eventModalityId);
            if (!activeTier) {
              return { kind: "no_active_price_tier" } as const;
            }

            const draftExpiresAtUtc = computeDraftExpiresAtUtc(input.nowUtc);
            const newDraftId = await insertDraftWithCodeRetry(
              tx,
              {
                userId: input.userId,
                eventId: input.eventId,
                eventModalityId: input.eventModalityId,
                tier: activeTier,
                draftExpiresAtUtc,
                nowUtcIso,
              },
              codeGenerator,
            );

            await insertRegistrationAuditLog(tx, {
              createdAtUtc: nowUtcIso,
              correlationId: input.correlationId,
              userId: input.userId,
              action: "REGISTRATION_DRAFT_CREATED",
              resourceType: "Registration",
              resourceId: newDraftId,
              reason: null,
              metadataSafe: {
                flow: "registration_draft_create",
                recycledExpiredDraft,
                eventId: input.eventId,
                eventModalityId: input.eventModalityId,
                priceTierId: activeTier.id,
                totalCents: activeTier.total_cents,
                currency: activeTier.currency,
              },
            });

            const loaded = await loadRegistrationDetailInTx(tx, newDraftId, input.userId);
            if (loaded.kind !== "found") {
              throw new Error("Created registration draft could not be reloaded.");
            }

            return {
              kind: "created",
              detail: loaded.detail,
              recycledExpiredDraft,
            } as const;
          },
          executor,
        );
      } catch (error) {
        const details = extractPgErrorDetails(error);

        if (isUniqueConstraintViolation(details, "registrations_active_user_modality_uidx")) {
          return { kind: "duplicate_active" };
        }

        if (isUniqueConstraintViolation(details, "registrations_draft_user_modality_uidx")) {
          const reloaded = await withRlsContext(
            { kind: "authenticated", userId: input.userId },
            async (tx) => {
              const winner = await tx.query<{
                id: string;
                draft_expires_at_utc: Date | string | null;
              }>(
                `SELECT id, draft_expires_at_utc
                 FROM public.registrations
                 WHERE user_id = $1::uuid
                   AND event_modality_id = $2::uuid
                   AND status = 'DRAFT'
                 LIMIT 1`,
                [input.userId, input.eventModalityId],
              );

              const row = winner.rows[0];
              if (!row) {
                return null;
              }
              const expiresAtUtc = toNullableUtcIsoString(row.draft_expires_at_utc);
              if (isDraftExpired(expiresAtUtc, input.nowUtc)) {
                return null;
              }
              const detailResult = await loadRegistrationDetailInTx(
                tx,
                String(row.id).toLowerCase(),
                input.userId,
              );
              return detailResult.kind === "found" ? detailResult.detail : null;
            },
            executor,
          );

          if (reloaded) {
            return { kind: "resumed", detail: reloaded };
          }
          return { kind: "duplicate_draft" };
        }

        throw error;
      }
    },

    async getRegistrationDetail(
      input: GetRegistrationDetailRepoInput,
    ): Promise<GetRegistrationDetailRepoResult> {
      return withRlsContext(
        { kind: "authenticated", userId: input.userId },
        async (tx) => {
          const loaded = await loadRegistrationDetailInTx(tx, input.registrationId, input.userId);

          if (loaded.kind !== "found") {
            return loaded;
          }

          if (
            loaded.detail.status === "DRAFT" &&
            isDraftExpired(loaded.detail.draftExpiresAtUtc, input.nowUtc)
          ) {
            return { kind: "draft_expired" } as const;
          }

          return loaded;
        },
        executor,
      );
    },

    async updateDraftModality(
      input: UpdateDraftModalityRepoInput,
    ): Promise<UpdateDraftModalityRepoResult> {
      const nowUtcIso = input.nowUtc.toISOString();

      try {
        return await withRlsContext(
          { kind: "authenticated", userId: input.userId },
          async (tx) => {
            const rpcResult = await tx.query<Record<string, unknown>>(
              `SELECT * FROM public.oak_change_draft_modality($1::uuid, $2::uuid)`,
              [input.registrationId, input.eventModalityId],
            );

            const rawRow = rpcResult.rows[0];
            if (!rawRow) {
              throw new Error("oak_change_draft_modality returned no row.");
            }
            const rpcRow = rawRow as unknown as DraftModalityRpcRow;
            const changed = Boolean(rpcRow.changed);
            const registrationId = String(rpcRow.id).toLowerCase();
            const validatedPricing = recomputePricingBreakdown({
              id: String(rpcRow.price_tier_id),
              amountCents: Number(rpcRow.unit_amount_cents),
              managementFeeCents: Number(rpcRow.fee_cents),
              totalCents: Number(rpcRow.total_cents),
              currency: String(rpcRow.currency),
            });

            if (changed) {
              await insertRegistrationAuditLog(tx, {
                createdAtUtc: nowUtcIso,
                correlationId: input.correlationId,
                userId: input.userId,
                action: "REGISTRATION_MODALITY_UPDATED",
                resourceType: "Registration",
                resourceId: registrationId,
                reason: null,
                metadataSafe: {
                  flow: "registration_draft_modality_update",
                  previousEventModalityId: String(rpcRow.previous_event_modality_id).toLowerCase(),
                  newEventModalityId: String(rpcRow.event_modality_id).toLowerCase(),
                  previousPriceTierId: String(rpcRow.previous_price_tier_id).toLowerCase(),
                  newPriceTierId: validatedPricing.priceTierId,
                  previousTotalCents: Number(rpcRow.previous_total_cents),
                  newTotalCents: validatedPricing.totalCents,
                  currency: validatedPricing.currency,
                },
              });
            }

            const loaded = await loadRegistrationDetailInTx(tx, registrationId, input.userId);
            if (loaded.kind !== "found") {
              throw new Error("Updated draft registration could not be reloaded.");
            }

            return {
              kind: "updated",
              detail: loaded.detail,
              changed,
            } as const;
          },
          executor,
        );
      } catch (error) {
        const mapped = mapDraftModalityRpcError(error);
        if (mapped) {
          throw mapped;
        }
        throw error;
      }
    },

    async refreshDraftPricing(
      input: RefreshDraftPricingRepoInput,
    ): Promise<RefreshDraftPricingRepoResult> {
      const nowUtcIso = input.nowUtc.toISOString();

      try {
        return await withRlsContext(
          { kind: "authenticated", userId: input.userId },
          async (tx) => {
            const existing = await selectRegistrationForOwnershipCheck(tx, input.registrationId);
            if (!existing) {
              return { kind: "not_found" } as const;
            }
            if (existing.user_id !== input.userId.toLowerCase()) {
              return { kind: "forbidden" } as const;
            }
            if (existing.status !== "DRAFT") {
              return { kind: "not_draft" } as const;
            }
            const expiresAtUtc = toNullableUtcIsoString(existing.draft_expires_at_utc);
            if (isDraftExpired(expiresAtUtc, input.nowUtc)) {
              return { kind: "draft_expired" } as const;
            }

            const rpcResult = await tx.query<Record<string, unknown>>(
              `SELECT * FROM public.oak_change_draft_modality($1::uuid, $2::uuid)`,
              [input.registrationId, existing.event_modality_id],
            );

            const rawRow = rpcResult.rows[0];
            if (!rawRow) {
              throw new Error("oak_change_draft_modality returned no row.");
            }
            const rpcRow = rawRow as unknown as DraftModalityRpcRow;
            const changed = Boolean(rpcRow.changed);
            const registrationId = String(rpcRow.id).toLowerCase();
            const previousPriceTierId = String(rpcRow.previous_price_tier_id).toLowerCase();
            const previousTotalCents = Number(rpcRow.previous_total_cents);
            const validatedPricing = recomputePricingBreakdown({
              id: String(rpcRow.price_tier_id),
              amountCents: Number(rpcRow.unit_amount_cents),
              managementFeeCents: Number(rpcRow.fee_cents),
              totalCents: Number(rpcRow.total_cents),
              currency: String(rpcRow.currency),
            });

            if (changed) {
              await insertRegistrationAuditLog(tx, {
                createdAtUtc: nowUtcIso,
                correlationId: input.correlationId,
                userId: input.userId,
                action: "REGISTRATION_MODALITY_UPDATED",
                resourceType: "Registration",
                resourceId: registrationId,
                reason: null,
                metadataSafe: {
                  flow: "registration_draft_pricing_refresh",
                  previousEventModalityId: String(rpcRow.previous_event_modality_id).toLowerCase(),
                  newEventModalityId: String(rpcRow.event_modality_id).toLowerCase(),
                  previousPriceTierId,
                  newPriceTierId: validatedPricing.priceTierId,
                  previousTotalCents,
                  newTotalCents: validatedPricing.totalCents,
                  currency: validatedPricing.currency,
                },
              });
            }

            const loaded = await loadRegistrationDetailInTx(tx, registrationId, input.userId);
            if (loaded.kind !== "found") {
              throw new Error("Recalculated draft registration could not be reloaded.");
            }

            return {
              kind: "refreshed",
              detail: loaded.detail,
              changed,
              previousPriceTierId,
              previousTotalCents,
            } as const;
          },
          executor,
        );
      } catch (error) {
        const mapped = mapDraftModalityRpcError(error);
        if (mapped) {
          throw mapped;
        }
        throw error;
      }
    },

    async saveParticipantStep(
      input: SaveParticipantStepRepoInput,
    ): Promise<SaveParticipantStepRepoResult> {
      const nowUtcIso = input.nowUtc.toISOString();

      return withRlsContext(
        { kind: "authenticated", userId: input.userId },
        async (tx) => {
          const existing = await selectRegistrationForOwnershipCheck(tx, input.registrationId);
          if (!existing) {
            return { kind: "not_found" } as const;
          }
          if (existing.user_id !== input.userId.toLowerCase()) {
            return { kind: "forbidden" } as const;
          }
          if (existing.status !== "DRAFT") {
            return { kind: "not_draft" } as const;
          }
          const expiresAtUtc = toNullableUtcIsoString(existing.draft_expires_at_utc);
          if (isDraftExpired(expiresAtUtc, input.nowUtc)) {
            return { kind: "draft_expired" } as const;
          }

          try {
            await tx.query(
              `INSERT INTO public.registration_participants (
                 registration_id,
                 full_name,
                 email,
                 birth_date,
                 phone,
                 emergency_contact,
                 club_or_team,
                 document_type,
                 document_number,
                 created_at_utc,
                 updated_at_utc
               )
               VALUES (
                 $1::uuid,
                 $2,
                 $3,
                 $4::date,
                 $5,
                 $6,
                 $7,
                 NULL,
                 NULL,
                 $8::timestamptz,
                 $8::timestamptz
               )
               ON CONFLICT (registration_id) DO UPDATE SET
                 full_name = EXCLUDED.full_name,
                 email = EXCLUDED.email,
                 birth_date = EXCLUDED.birth_date,
                 phone = EXCLUDED.phone,
                 emergency_contact = EXCLUDED.emergency_contact,
                 club_or_team = EXCLUDED.club_or_team,
                 document_type = NULL,
                 document_number = NULL,
                 updated_at_utc = EXCLUDED.updated_at_utc`,
              [
                input.registrationId,
                input.participant.fullName,
                input.participant.email,
                input.participant.birthDate,
                input.participant.phone,
                input.participant.emergencyContact,
                input.participant.clubOrTeam,
                nowUtcIso,
              ],
            );
          } catch (error) {
            if (extractPgErrorDetails(error).code === "42501") {
              throw registrationNotDraftError();
            }
            throw error;
          }

          const touched = await tx.query<{ id: string }>(
            `UPDATE public.registrations
             SET updated_at_utc = $3::timestamptz
             WHERE id = $1::uuid
               AND user_id = $2::uuid
               AND status = 'DRAFT'
             RETURNING id`,
            [input.registrationId, input.userId, nowUtcIso],
          );
          if (touched.rows.length === 0) {
            throw registrationNotDraftError();
          }

          if (input.participant.alsoSaveToProfile) {
            const savedProfile = await upsertAthleteProfileInTx(tx, {
              userId: input.userId,
              profile: {
                fullName: input.participant.fullName,
                birthDate:
                  input.participant.birthDate === null ? undefined : input.participant.birthDate,
                phone: input.participant.phone === null ? undefined : input.participant.phone,
                emergencyContactName: input.participant.emergencyContact,
              },
              nowUtc: nowUtcIso,
            });

            await insertRegistrationAuditLog(tx, {
              createdAtUtc: nowUtcIso,
              correlationId: input.correlationId,
              userId: input.userId,
              action: "ATHLETE_PROFILE_UPDATED",
              resourceType: "AthleteProfile",
              resourceId: input.userId,
              reason: null,
              metadataSafe: {
                flow: "registration_participant_sync_profile",
                disciplinesCount: savedProfile.preferredDisciplines.length,
                levelSet: savedProfile.preferredLevel !== null,
                municipalitySet: savedProfile.municipality !== null,
                birthDateSet: savedProfile.birthDate !== null,
                contactSet: savedProfile.phone !== null,
                emergencyContactSet:
                  savedProfile.emergencyContactName !== null ||
                  savedProfile.emergencyContactPhone !== null,
                d109LockStatus: savedProfile.d109LockStatus,
              },
            });
          }

          const loaded = await loadRegistrationDetailInTx(tx, input.registrationId, input.userId);
          if (loaded.kind !== "found") {
            throw new Error("Updated registration draft could not be reloaded.");
          }

          return { kind: "saved", detail: loaded.detail } as const;
        },
        executor,
      );
    },

    async submitReviewStep(input: SubmitReviewStepRepoInput): Promise<SubmitReviewStepRepoResult> {
      const nowUtcIso = input.nowUtc.toISOString();

      return withRlsContext(
        { kind: "authenticated", userId: input.userId },
        async (tx) => {
          const existing = await selectRegistrationForOwnershipCheck(tx, input.registrationId);
          if (!existing) {
            return { kind: "not_found" } as const;
          }
          if (existing.user_id !== input.userId.toLowerCase()) {
            return { kind: "forbidden" } as const;
          }
          if (existing.status !== "DRAFT") {
            return { kind: "not_draft" } as const;
          }
          const expiresAtUtc = toNullableUtcIsoString(existing.draft_expires_at_utc);
          if (isDraftExpired(expiresAtUtc, input.nowUtc)) {
            return { kind: "draft_expired" } as const;
          }

          const participantExists = await tx.query<{ id: string }>(
            `SELECT id
             FROM public.registration_participants
             WHERE registration_id = $1::uuid
             LIMIT 1`,
            [input.registrationId],
          );
          if (participantExists.rows.length === 0) {
            return { kind: "stage_incomplete" } as const;
          }

          const eventRow = await selectEventAvailability(tx, existing.event_id);
          if (
            !eventRow ||
            eventRow.org_status !== "ACTIVE" ||
            eventRow.event_status !== "PUBLISHED"
          ) {
            return { kind: "event_not_open" } as const;
          }

          const closesMs = Date.parse(toUtcIsoString(eventRow.registration_closes_at_utc));
          if (closesMs <= input.nowUtc.getTime()) {
            return { kind: "deadline_passed" } as const;
          }

          const activeTier = await selectActivePriceTier(tx, existing.event_modality_id);
          if (!activeTier) {
            return { kind: "no_active_price_tier" } as const;
          }

          if (
            (input.knownPriceTierId !== null &&
              input.knownPriceTierId.toLowerCase() !== existing.price_tier_id) ||
            hasPriceTierChanged({
              status: "DRAFT",
              registrationPriceTierId: existing.price_tier_id,
              registrationUnitAmountCents: existing.unit_amount_cents,
              registrationFeeCents: existing.fee_cents,
              registrationTotalCents: existing.total_cents,
              registrationCurrency: existing.currency,
              activeTier: {
                id: activeTier.id,
                amountCents: activeTier.amount_cents,
                managementFeeCents: activeTier.management_fee_cents,
                totalCents: activeTier.total_cents,
                currency: activeTier.currency,
              },
            })
          ) {
            return { kind: "price_tier_changed" } as const;
          }

          let consentsInsertedCount = 0;
          const insertedRegulation = await insertConsentIfAbsentInTx(tx, {
            userId: input.userId,
            registrationId: input.registrationId,
            purpose: REGISTRATION_CONSENT_PURPOSES.EVENT_REGULATION_ACCEPTANCE,
            consentVersion: input.regulationConsentVersion,
            granted: true,
            evidenceContext: input.evidenceContext,
            correlationId: input.correlationId,
            nowUtcIso,
          });
          if (insertedRegulation) {
            consentsInsertedCount += 1;
          }

          if (input.communicationsConsentVersion !== null) {
            const insertedCommunications = await insertConsentIfAbsentInTx(tx, {
              userId: input.userId,
              registrationId: input.registrationId,
              purpose: REGISTRATION_CONSENT_PURPOSES.EVENT_COMMUNICATIONS,
              consentVersion: input.communicationsConsentVersion,
              granted: input.acceptEventCommunications,
              evidenceContext: input.evidenceContext,
              correlationId: input.correlationId,
              nowUtcIso,
            });
            if (insertedCommunications) {
              consentsInsertedCount += 1;
            }
          }

          const touched = await tx.query<{ id: string }>(
            `UPDATE public.registrations
             SET updated_at_utc = $3::timestamptz
             WHERE id = $1::uuid
               AND user_id = $2::uuid
               AND status = 'DRAFT'
             RETURNING id`,
            [input.registrationId, input.userId, nowUtcIso],
          );
          if (touched.rows.length === 0) {
            throw registrationNotDraftError();
          }

          const loaded = await loadRegistrationDetailInTx(tx, input.registrationId, input.userId);
          if (loaded.kind !== "found") {
            throw new Error("Reviewed registration draft could not be reloaded.");
          }

          return {
            kind: "reviewed",
            detail: loaded.detail,
            consentsInsertedCount,
          } as const;
        },
        executor,
      );
    },

    async cancelDraftRegistration(
      input: CancelDraftRegistrationRepoInput,
    ): Promise<CancelDraftRegistrationRepoResult> {
      const nowUtcIso = input.nowUtc.toISOString();

      return withRlsContext(
        { kind: "authenticated", userId: input.userId },
        async (tx) => {
          const existing = await selectRegistrationForOwnershipCheck(tx, input.registrationId);
          if (!existing) {
            return { kind: "not_found" } as const;
          }
          if (existing.user_id !== input.userId.toLowerCase()) {
            return { kind: "forbidden" } as const;
          }
          if (existing.status !== "DRAFT") {
            return { kind: "cancel_scope_conflict" } as const;
          }

          const updated = await tx.query<{ id: string }>(
            `UPDATE public.registrations
             SET status = 'CANCELLED',
                 updated_at_utc = $3::timestamptz
             WHERE id = $1::uuid
               AND user_id = $2::uuid
               AND status = 'DRAFT'
             RETURNING id`,
            [input.registrationId, input.userId, nowUtcIso],
          );

          if (updated.rows.length === 0) {
            return { kind: "cancel_scope_conflict" } as const;
          }

          await insertRegistrationAuditLog(tx, {
            createdAtUtc: nowUtcIso,
            correlationId: input.correlationId,
            userId: input.userId,
            action: "REGISTRATION_CANCELLED",
            resourceType: "Registration",
            resourceId: input.registrationId,
            reason: REGISTRATION_DRAFT_CANCEL_REASON,
            metadataSafe: {
              flow: "registration_draft_cancel",
              previousStatus: "DRAFT",
              newStatus: "CANCELLED",
              hasUserReason: input.hasUserReason,
              userReasonLength: input.userReasonLength,
            },
          });

          const loaded = await loadRegistrationDetailInTx(tx, input.registrationId, input.userId);
          if (loaded.kind !== "found") {
            throw new Error("Cancelled registration draft could not be reloaded.");
          }

          return { kind: "cancelled", detail: loaded.detail } as const;
        },
        executor,
      );
    },

    async reserveRegistrationSlot(
      input: ReserveRegistrationSlotRepoInput,
    ): Promise<ReserveRegistrationSlotRepoResult> {
      const nowUtcIso = input.nowUtc.toISOString();

      try {
        return await withRlsContext(
          { kind: "authenticated", userId: input.userId },
          async (tx) => {
            const existing = await selectRegistrationForOwnershipCheck(tx, input.registrationId);
            if (!existing) {
              return { kind: "not_found" } as const;
            }
            if (existing.user_id !== input.userId.toLowerCase()) {
              return { kind: "forbidden" } as const;
            }

            const rpcResult = await tx.query<Record<string, unknown>>(
              `SELECT * FROM public.oak_reserve_registration_slot($1::uuid, $2::uuid)`,
              [input.registrationId, input.knownPriceTierId],
            );
            const rawRow = rpcResult.rows[0];
            if (!rawRow) {
              throw new Error("oak_reserve_registration_slot returned no row.");
            }

            const alreadyReserved = Boolean(rawRow.already_reserved);
            const slotReserved = Boolean(rawRow.slot_reserved);
            const registrationId = String(rawRow.id).toLowerCase();
            const validatedPricing = recomputePricingBreakdown({
              id: String(rawRow.price_tier_id),
              amountCents: Number(rawRow.unit_amount_cents),
              managementFeeCents: Number(rawRow.fee_cents),
              totalCents: Number(rawRow.total_cents),
              currency: String(rawRow.currency),
            });

            if (slotReserved) {
              await insertRegistrationAuditLog(tx, {
                createdAtUtc: nowUtcIso,
                correlationId: input.correlationId,
                userId: input.userId,
                action: "REGISTRATION_SLOT_RESERVED",
                resourceType: "Registration",
                resourceId: registrationId,
                reason: null,
                metadataSafe: {
                  flow: "registration_slot_reserve",
                  previousStatus: "DRAFT",
                  newStatus: "PENDING_PAYMENT",
                  priceTierId: validatedPricing.priceTierId,
                  totalCents: validatedPricing.totalCents,
                  currency: validatedPricing.currency,
                },
              });
            }

            const loaded = await loadRegistrationDetailInTx(tx, registrationId, input.userId);
            if (loaded.kind !== "found") {
              throw new Error("Reserved registration could not be reloaded.");
            }

            return {
              kind: "reserved",
              detail: loaded.detail,
              alreadyReserved,
              slotReserved,
            } as const;
          },
          executor,
        );
      } catch (error) {
        const mapped = mapSlotRpcError(error);
        if (mapped) {
          throw mapped;
        }
        throw error;
      }
    },

    async confirmFreeRegistration(
      input: ConfirmFreeRegistrationRepoInput,
    ): Promise<ConfirmFreeRegistrationRepoResult> {
      const nowUtcIso = input.nowUtc.toISOString();

      try {
        return await withRlsContext(
          { kind: "authenticated", userId: input.userId },
          async (tx) => {
            const existing = await selectRegistrationForOwnershipCheck(tx, input.registrationId);
            if (!existing) {
              return { kind: "not_found" } as const;
            }
            if (existing.user_id !== input.userId.toLowerCase()) {
              return { kind: "forbidden" } as const;
            }
            if (existing.total_cents > 0) {
              return { kind: "payment_required" } as const;
            }
            if (
              (existing.status === "DRAFT" || existing.status === "PENDING_PAYMENT") &&
              existing.price_tier_id !== input.knownPriceTierId.toLowerCase()
            ) {
              return { kind: "price_tier_changed" } as const;
            }

            const rpcResult = await tx.query<Record<string, unknown>>(
              `SELECT * FROM public.oak_confirm_free_registration($1::uuid, $2::uuid)`,
              [input.registrationId, input.knownPriceTierId],
            );
            const rawRow = rpcResult.rows[0];
            if (!rawRow) {
              throw new Error("oak_confirm_free_registration returned no row.");
            }

            const alreadyConfirmed = Boolean(rawRow.already_confirmed);
            const slotConsumed = Boolean(rawRow.slot_consumed);
            const outboxEnqueued = Boolean(rawRow.outbox_enqueued);
            const previousStatus = String(rawRow.previous_status);
            const registrationId = String(rawRow.id).toLowerCase();
            const validatedPricing = recomputePricingBreakdown({
              id: String(rawRow.price_tier_id),
              amountCents: Number(rawRow.unit_amount_cents),
              managementFeeCents: Number(rawRow.fee_cents),
              totalCents: Number(rawRow.total_cents),
              currency: String(rawRow.currency),
            });

            if (!alreadyConfirmed) {
              await insertRegistrationAuditLog(tx, {
                createdAtUtc: nowUtcIso,
                correlationId: input.correlationId,
                userId: input.userId,
                action: "REGISTRATION_CONFIRMED_FREE",
                resourceType: "Registration",
                resourceId: registrationId,
                reason: null,
                metadataSafe: {
                  flow: "registration_confirm_free",
                  previousStatus,
                  newStatus: "CONFIRMED",
                  priceTierId: validatedPricing.priceTierId,
                  totalCents: validatedPricing.totalCents,
                  currency: validatedPricing.currency,
                  slotConsumed,
                  outboxEnqueued,
                  hasClientIdempotencyKey: input.hasClientIdempotencyKey,
                },
              });
            }

            const loaded = await loadRegistrationDetailInTx(tx, registrationId, input.userId);
            if (loaded.kind !== "found") {
              throw new Error("Confirmed free registration could not be reloaded.");
            }

            return {
              kind: "confirmed",
              detail: loaded.detail,
              alreadyConfirmed,
              slotConsumed,
              outboxEnqueued,
            } as const;
          },
          executor,
        );
      } catch (error) {
        const mapped = mapSlotRpcError(error);
        if (mapped) {
          throw mapped;
        }
        throw error;
      }
    },

    async releaseOwnExpiredPendingRegistration(
      input: ReleaseOwnExpiredHoldRepoInput,
    ): Promise<ReleaseOwnExpiredHoldRepoResult> {
      const nowUtcIso = input.nowUtc.toISOString();

      try {
        return await withRlsContext(
          { kind: "authenticated", userId: input.userId },
          async (tx) => {
            const existing = await selectRegistrationForOwnershipCheck(tx, input.registrationId);
            if (!existing) {
              return { kind: "not_found" } as const;
            }
            if (existing.user_id !== input.userId.toLowerCase()) {
              return { kind: "forbidden" } as const;
            }

            const rpcResult = await tx.query<Record<string, unknown>>(
              `SELECT * FROM public.oak_release_own_expired_pending_registration($1::uuid)`,
              [input.registrationId],
            );
            const rawRow = rpcResult.rows[0];
            if (!rawRow) {
              throw new Error("oak_release_own_expired_pending_registration returned no row.");
            }

            const released = Boolean(rawRow.released);
            const failedPaymentsCount = Number(rawRow.failed_payments_count);
            const registrationId = String(rawRow.id).toLowerCase();

            if (released) {
              await insertRegistrationAuditLog(tx, {
                createdAtUtc: nowUtcIso,
                correlationId: input.correlationId,
                userId: input.userId,
                action: "REGISTRATION_RESERVATION_RELEASED",
                resourceType: "Registration",
                resourceId: registrationId,
                reason: REGISTRATION_HOLD_EXPIRED_RELEASE_REASON,
                metadataSafe: {
                  flow: "registration_hold_ttl_15m_self",
                  previousStatus: "PENDING_PAYMENT",
                  newStatus: "DRAFT",
                  releasedSlot: true,
                  failedPaymentsCount,
                },
              });
            }

            const loaded = await loadRegistrationDetailInTx(tx, registrationId, input.userId);
            if (loaded.kind !== "found") {
              throw new Error("Released registration could not be reloaded.");
            }

            return {
              kind: "released",
              detail: loaded.detail,
              released,
              failedPaymentsCount,
            } as const;
          },
          executor,
        );
      } catch (error) {
        const mapped = mapSlotRpcError(error);
        if (mapped) {
          throw mapped;
        }
        throw error;
      }
    },

    async cancelRegistration(
      input: CancelRegistrationRepoInput,
    ): Promise<CancelRegistrationRepoResult> {
      const nowUtcIso = input.nowUtc.toISOString();

      try {
        return await withRlsContext(
          { kind: "authenticated", userId: input.userId },
          async (tx) => {
            const existing = await selectRegistrationForOwnershipCheck(tx, input.registrationId);
            if (!existing) {
              return { kind: "not_found" } as const;
            }
            if (existing.user_id !== input.userId.toLowerCase()) {
              return { kind: "forbidden" } as const;
            }

            const rpcResult = await tx.query<Record<string, unknown>>(
              `SELECT * FROM public.oak_cancel_registration($1::uuid)`,
              [input.registrationId],
            );
            const rawRow = rpcResult.rows[0];
            if (!rawRow) {
              throw new Error("oak_cancel_registration returned no row.");
            }

            const registrationId = String(rawRow.id).toLowerCase();
            const previousStatus = String(rawRow.previous_status) as RegistrationStatus;
            const releasedSlot = Boolean(rawRow.released_slot);
            const failedPaymentsCount = Number(rawRow.failed_payments_count);

            const reason =
              previousStatus === "PENDING_PAYMENT"
                ? REGISTRATION_PENDING_CANCEL_REASON
                : previousStatus === "CONFIRMED"
                  ? REGISTRATION_FREE_CONFIRMED_CANCEL_REASON
                  : REGISTRATION_DRAFT_CANCEL_REASON;

            await insertRegistrationAuditLog(tx, {
              createdAtUtc: nowUtcIso,
              correlationId: input.correlationId,
              userId: input.userId,
              action: "REGISTRATION_CANCELLED",
              resourceType: "Registration",
              resourceId: registrationId,
              reason,
              metadataSafe: {
                flow: "registration_cancel",
                previousStatus,
                newStatus: "CANCELLED",
                releasedSlot,
                failedPaymentsCount,
                hasUserReason: input.hasUserReason,
                userReasonLength: input.userReasonLength,
              },
            });

            const loaded = await loadRegistrationDetailInTx(tx, registrationId, input.userId);
            if (loaded.kind !== "found") {
              throw new Error("Cancelled registration could not be reloaded.");
            }

            return {
              kind: "cancelled",
              detail: loaded.detail,
              previousStatus,
              releasedSlot,
              failedPaymentsCount,
            } as const;
          },
          executor,
        );
      } catch (error) {
        const mapped = mapSlotRpcError(error);
        if (mapped) {
          throw mapped;
        }
        throw error;
      }
    },
  };
}

export async function releaseExpiredPendingRegistrationInTx(
  tx: DbTransaction,
  input: {
    readonly registrationId: string;
    readonly correlationId?: string;
  },
): Promise<WorkerReleaseExpiredHoldResult> {
  try {
    const rpcResult = await tx.query<Record<string, unknown>>(
      `SELECT * FROM public.oak_release_expired_pending_registration($1::uuid, $2::uuid)`,
      [input.registrationId, input.correlationId ?? null],
    );
    const row = rpcResult.rows[0];
    if (!row) {
      throw new Error("oak_release_expired_pending_registration returned no row.");
    }

    return {
      id: String(row.id).toLowerCase(),
      userId: String(row.user_id).toLowerCase(),
      eventId: String(row.event_id).toLowerCase(),
      eventModalityId: String(row.event_modality_id).toLowerCase(),
      status: String(row.status) as RegistrationStatus,
      reservedUntilUtc: toNullableUtcIsoString(row.reserved_until_utc as Date | string | null),
      draftExpiresAtUtc: toNullableUtcIsoString(row.draft_expires_at_utc as Date | string | null),
      released: Boolean(row.released),
      failedPaymentsCount: Number(row.failed_payments_count),
      updatedAtUtc: toUtcIsoString(row.updated_at_utc as Date | string),
    };
  } catch (error) {
    const mapped = mapSlotRpcError(error);
    if (mapped) {
      throw mapped;
    }
    throw error;
  }
}
