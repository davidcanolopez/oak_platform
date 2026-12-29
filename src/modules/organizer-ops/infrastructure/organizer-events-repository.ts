import { randomUUID } from "node:crypto";
import { assertAuditMetadataSafe, scrubAuditMetadata } from "@/modules/audit-observability";
import {
  CURRENCY_EUR,
  isPriceTierActiveAt,
  resolveModalityAvailabilityState,
  type Discipline,
  type EventLevel,
  type EventMediaMimeType,
  type EventStatus,
} from "@/modules/catalog/domain/catalog";
import type { OrgRole } from "@/modules/identity/domain/actor";
import type {
  EventMediaDto,
  PublicModalityDto,
  PublicPriceTierDto,
} from "@/shared/contracts/catalog";
import {
  EventLifecycleTransitionResponseSchema,
  OrganizerEventListResponseSchema,
  OrganizerEventPreviewSchema,
  OrganizerEventPrivateDetailSchema,
  type CreateEventDraftRequest,
  type EventLifecycleTransitionResponse,
  type EventPrivateOpsDto,
  type EventPrivateOpsInput,
  type ModalityInput,
  type OrganizerEventListItem,
  type OrganizerEventListResponse,
  type OrganizerEventPreview,
  type OrganizerEventPrivateDetail,
  type PriceTierInput,
  type UpdateEventDraftRequest,
} from "@/shared/contracts/organizer-ops";
import { withRlsContext, type DbExecutor, type DbTransaction } from "@/shared/infrastructure/db";
import {
  assertEventCanUnpublish,
  assertEventLifecycleTransition,
  buildCancelEventAuditMetadata,
  buildLifecycleTransitionAuditMetadata,
  type EventLifecycleAuditAction,
} from "../domain/event-lifecycle";
import {
  planModalitiesAndTiersSync,
  requireValidPriceTierTotalCents,
  type ExistingModalityState,
  type ExistingPriceTierState,
} from "../domain/modalities-sync";
import {
  buildEventPreviewFromProjection,
  canonicalizeMadridMunicipality,
  collectPatchedFieldKeys,
  evaluatePublishChecklist,
  EVENT_TIMEZONE,
  REGION_MADRID,
  resolveEffectivePublicContactEmail,
  toNullableTrimmedText,
  validateEventScheduleWindow,
  type PublishChecklistResult,
} from "../domain/organizer-events";
import {
  eventEditIncompatibleWithRegistrationsError,
  eventModalityOrTierConflictError,
  eventNotFoundError,
  eventOrganizationInactiveError,
  eventOrganizationMissingContactEmailError,
  eventPublishChecklistIncompleteError,
  eventSlugConflictError,
  eventTerminalStateEditConflictError,
  organizerOpsValidationError,
} from "../domain/organizer-ops-errors";

export type EventOwnershipLookupResult =
  | { readonly kind: "no_active_org" }
  | { readonly kind: "not_found" }
  | {
      readonly kind: "found";
      readonly event: {
        readonly id: string;
        readonly organizationId: string;
        readonly status: EventStatus;
      };
    };

export interface ListOrganizationEventsRepoInput {
  readonly actorUserId: string;
  readonly organizationId: string;
  readonly status?: EventStatus;
  readonly pagina: number;
  readonly pageSize: number;
  readonly limit: number;
  readonly offset: number;
}

export interface CreateEventDraftRepoInput {
  readonly actorUserId: string;
  readonly actorRole: Extract<OrgRole, "ORG_OWNER" | "ORG_MANAGER">;
  readonly organizationId: string;
  readonly payload: CreateEventDraftRequest;
  readonly correlationId: string;
  readonly nowUtc: Date;
}

export interface FindEventOwnershipInput {
  readonly actorUserId: string;
  readonly eventId: string;
}

export interface GetOrganizerEventDetailRepoInput {
  readonly actorUserId: string;
  readonly eventId: string;
  readonly organizationId: string;
  readonly nowUtc: Date;
}

export interface UpdateEventEditableFieldsRepoInput {
  readonly actorUserId: string;
  readonly actorRole: Extract<OrgRole, "ORG_OWNER" | "ORG_MANAGER">;
  readonly eventId: string;
  readonly organizationId: string;
  readonly payload: UpdateEventDraftRequest;
  readonly correlationId: string;
  readonly nowUtc: Date;
}

export interface GetOrganizerEventPreviewRepoInput {
  readonly actorUserId: string;
  readonly eventId: string;
  readonly organizationId: string;
  readonly nowUtc: Date;
}

export interface EventLifecycleTransitionRepoInput {
  readonly actorUserId: string;
  readonly actorRole: Extract<OrgRole, "ORG_OWNER" | "ORG_MANAGER">;
  readonly eventId: string;
  readonly organizationId: string;
  readonly correlationId: string;
  readonly nowUtc: Date;
}

export interface CancelEventRepoInput extends EventLifecycleTransitionRepoInput {
  readonly reason: string;
}

export interface OrganizerEventsRepository {
  listOrganizationEvents(
    input: ListOrganizationEventsRepoInput,
  ): Promise<OrganizerEventListResponse>;
  createEventDraft(input: CreateEventDraftRepoInput): Promise<OrganizerEventPrivateDetail>;
  findEventOwnershipHeader(input: FindEventOwnershipInput): Promise<EventOwnershipLookupResult>;
  getOrganizerEventPrivateDetail(
    input: GetOrganizerEventDetailRepoInput,
  ): Promise<OrganizerEventPrivateDetail | null>;
  updateEventEditableFields(
    input: UpdateEventEditableFieldsRepoInput,
  ): Promise<OrganizerEventPrivateDetail>;
  getOrganizerEventPreview(
    input: GetOrganizerEventPreviewRepoInput,
  ): Promise<OrganizerEventPreview | null>;
}

export interface OrganizerEventLifecycleRepository {
  publishEvent(input: EventLifecycleTransitionRepoInput): Promise<EventLifecycleTransitionResponse>;
  unpublishEvent(
    input: EventLifecycleTransitionRepoInput,
  ): Promise<EventLifecycleTransitionResponse>;
  closeEventRegistrations(
    input: EventLifecycleTransitionRepoInput,
  ): Promise<EventLifecycleTransitionResponse>;
  cancelEvent(input: CancelEventRepoInput): Promise<EventLifecycleTransitionResponse>;
}

interface EventListRow {
  readonly id: string;
  readonly slug: string;
  readonly title: string;
  readonly discipline: Discipline;
  readonly status: EventStatus;
  readonly municipality: string;
  readonly starts_at_utc: Date | string;
  readonly timezone: typeof EVENT_TIMEZONE;
  readonly total_capacity_limit: number | string;
  readonly total_reserved_count: number | string;
  readonly confirmed_count: number | string;
}

interface EventRow {
  readonly id: string;
  readonly organization_id: string;
  readonly slug: string;
  readonly title: string;
  readonly discipline: Discipline;
  readonly status: EventStatus;
  readonly region: typeof REGION_MADRID;
  readonly municipality: string;
  readonly location_name: string;
  readonly starts_at_utc: Date | string;
  readonly registration_closes_at_utc: Date | string;
  readonly timezone: typeof EVENT_TIMEZONE;
  readonly regulation_summary: string;
  readonly cancellation_policy_summary: string;
  readonly public_contact_email: string;
}

interface EventWithOrgRow extends EventRow {
  readonly org_id: string;
  readonly org_slug: string;
  readonly org_display_name: string;
  readonly org_municipality: string;
}

interface EventPrivateOpsRow {
  readonly event_id: string;
  readonly organization_id: string;
  readonly internal_notes: string;
  readonly private_ops_contact_email: string | null;
  readonly private_ops_phone: string | null;
  readonly commercial_notes: string;
  readonly updated_at_utc: Date | string;
}

interface ModalityRow {
  readonly id: string;
  readonly name: string;
  readonly distance_meters: number | string;
  readonly elevation_gain_meters: number | string;
  readonly level: EventLevel;
  readonly time_limit_minutes: number | string;
  readonly capacity_limit: number | string;
  readonly reserved_count: number | string;
}

interface PriceTierRow {
  readonly id: string;
  readonly event_modality_id: string;
  readonly label: string;
  readonly amount_cents: number | string;
  readonly management_fee_cents: number | string;
  readonly total_cents: number | string;
  readonly currency: typeof CURRENCY_EUR;
  readonly valid_from_utc: Date | string;
  readonly valid_until_utc: Date | string;
  readonly max_quantity: number | string;
}

interface EventMediaRow {
  readonly id: string;
  readonly sort_order: number | string;
  readonly storage_path: string;
  readonly mime_type: EventMediaMimeType;
  readonly size_bytes: number | string;
  readonly width_px: number | string;
  readonly height_px: number | string;
  readonly exif_stripped: boolean;
  readonly is_decorative: boolean;
  readonly alt_text: string;
  readonly rights_owner: string;
  readonly provenance_note: string;
}

function toUtcIsoString(value: Date | string): string {
  if (value instanceof Date) {
    return value.toISOString();
  }
  return new Date(value).toISOString();
}

function getPgErrorCode(error: unknown): string | undefined {
  if (!error || typeof error !== "object") {
    return undefined;
  }
  const code = (error as { readonly code?: unknown }).code;
  return typeof code === "string" ? code : undefined;
}

function isPgUniqueViolation(error: unknown): boolean {
  return getPgErrorCode(error) === "23505";
}

function isPgForeignKeyViolation(error: unknown): boolean {
  const code = getPgErrorCode(error);
  return code === "23503" || code === "23001";
}

interface ModalitiesSyncAuditSummary {
  readonly createdModalityIds: string[];
  readonly updatedModalityIds: string[];
  readonly deletedModalityIds: string[];
  readonly createdPriceTierCount: number;
  readonly updatedPriceTierCount: number;
  readonly deletedPriceTierCount: number;
  readonly totalCapacityBefore: number;
  readonly totalCapacityAfter: number;
}

async function insertModalityRow(
  tx: DbTransaction,
  eventId: string,
  modality: ModalityInput,
  nowIso: string,
): Promise<string> {
  const modInsert = await tx.query<{ readonly id: string }>(
    `INSERT INTO public.event_modalities (
       event_id,
       name,
       distance_meters,
       elevation_gain_meters,
       level,
       time_limit_minutes,
       capacity_limit,
       reserved_count,
       created_at_utc,
       updated_at_utc
     )
     VALUES ($1::uuid, $2, $3, $4, $5, $6, $7, 0, $8::timestamptz, $8::timestamptz)
     RETURNING id`,
    [
      eventId,
      modality.name,
      modality.distanceMeters,
      modality.elevationGainMeters,
      modality.level,
      modality.timeLimitMinutes,
      modality.capacityLimit,
      nowIso,
    ],
  );
  return String(modInsert.rows[0]!.id);
}

async function insertPriceTierRow(
  tx: DbTransaction,
  modalityId: string,
  tier: PriceTierInput,
  totalCents: number,
  nowIso: string,
): Promise<void> {
  await tx.query(
    `INSERT INTO public.price_tiers (
       event_modality_id,
       label,
       amount_cents,
       management_fee_cents,
       total_cents,
       currency,
       valid_from_utc,
       valid_until_utc,
       max_quantity,
       created_at_utc,
       updated_at_utc
     )
     VALUES ($1::uuid, $2, $3, $4, $5, 'EUR', $6::timestamptz, $7::timestamptz, $8, $9::timestamptz, $9::timestamptz)`,
    [
      modalityId,
      tier.label,
      tier.amountCents,
      tier.managementFeeCents,
      totalCents,
      tier.validFromUtc,
      tier.validUntilUtc,
      tier.maxQuantity,
      nowIso,
    ],
  );
}

async function insertEventAuditLog(
  tx: DbTransaction,
  input: {
    readonly createdAtUtc: string;
    readonly correlationId: string;
    readonly actorId: string;
    readonly actorRole: Extract<OrgRole, "ORG_OWNER" | "ORG_MANAGER">;
    readonly organizationId: string;
    readonly action:
      | "EVENT_DRAFT_CREATED"
      | "EVENT_UPDATED"
      | "EVENT_CAPACITY_UPDATED"
      | EventLifecycleAuditAction;
    readonly resourceId: string;
    readonly reason?: string | null;
    readonly metadataSafe: Record<string, unknown>;
  },
): Promise<string> {
  assertAuditMetadataSafe(input.metadataSafe);
  const scrubbed = scrubAuditMetadata(input.metadataSafe);

  const result = await tx.query<{ readonly id: string }>(
    `INSERT INTO public.audit_logs
       (created_at_utc, correlation_id, actor_id, actor_role, organization_id, action, resource_type, resource_id, reason, metadata_safe)
     VALUES
       ($1::timestamptz, $2::uuid, $3::uuid, $4, $5::uuid, $6, 'Event', $7::uuid, $8, $9::jsonb)
     RETURNING id`,
    [
      input.createdAtUtc,
      input.correlationId,
      input.actorId,
      input.actorRole,
      input.organizationId,
      input.action,
      input.resourceId,
      input.reason ?? null,
      JSON.stringify(scrubbed),
    ],
  );
  return String(result.rows[0]?.id ?? "");
}

function evaluateChecklistForEventRow(
  eventRow: EventRow,
  startsAtUtc: string,
  registrationClosesAtUtc: string,
  regulationSummary: string | null,
  cancellationPolicySummary: string | null,
  publicContactEmail: string | null,
  modalities: readonly PublicModalityDto[],
  media: readonly EventMediaDto[],
  nowUtc: Date,
): PublishChecklistResult {
  return evaluatePublishChecklist(
    {
      title: eventRow.title,
      slug: eventRow.slug,
      municipality: eventRow.municipality,
      locationName: eventRow.location_name,
      startsAtUtc,
      registrationClosesAtUtc,
      regulationSummary,
      cancellationPolicySummary,
      publicContactEmail,
      modalities: modalities.map((mod) => ({
        capacityLimit: mod.capacityLimit,
        priceTiers: mod.priceTiers.map((tier) => ({
          currency: tier.currency,
          validFromUtc: tier.validFromUtc,
          validUntilUtc: tier.validUntilUtc,
          amountCents: tier.amountCents,
          managementFeeCents: tier.managementFeeCents,
          totalCents: tier.totalCents,
        })),
      })),
      media: media.map((item) => ({
        isDecorative: item.isDecorative,
        altText: item.altText,
      })),
    },
    nowUtc,
  );
}

async function lockActiveOrgAndEvent(
  tx: DbTransaction,
  eventId: string,
  organizationId: string,
): Promise<EventRow> {
  const orgResult = await tx.query<{ readonly status: string }>(
    `SELECT status
       FROM public.organizations
      WHERE id = $1::uuid
      LIMIT 1`,
    [organizationId],
  );
  const orgRow = orgResult.rows[0];
  if (!orgRow || orgRow.status !== "ACTIVE") {
    throw eventOrganizationInactiveError();
  }

  const existingResult = await tx.query<Record<string, unknown>>(
    `SELECT
       e.id,
       e.organization_id,
       e.slug,
       e.title,
       e.discipline,
       e.status,
       e.region,
       e.municipality,
       e.location_name,
       e.starts_at_utc,
       e.registration_closes_at_utc,
       e.timezone,
       e.regulation_summary,
       e.cancellation_policy_summary,
       e.public_contact_email
     FROM public.events e
     WHERE e.id = $1::uuid
       AND e.organization_id = $2::uuid
     FOR UPDATE`,
    [eventId, organizationId],
  );
  const existing = existingResult.rows[0] as unknown as EventRow | undefined;
  if (!existing) {
    throw eventNotFoundError();
  }
  return existing;
}

async function loadModalitiesAndMedia(
  tx: DbTransaction,
  eventId: string,
  nowUtc: Date,
): Promise<{
  readonly modalities: PublicModalityDto[];
  readonly media: EventMediaDto[];
}> {
  const modalitiesResult = await tx.query<Record<string, unknown>>(
    `SELECT
       em.id,
       em.name,
       em.distance_meters,
       em.elevation_gain_meters,
       em.level,
       em.time_limit_minutes,
       em.capacity_limit,
       em.reserved_count
     FROM public.event_modalities em
     WHERE em.event_id = $1::uuid
     ORDER BY em.distance_meters ASC, em.id ASC`,
    [eventId],
  );
  const modalityRows = modalitiesResult.rows as unknown as readonly ModalityRow[];

  const tiersByModality = new Map<string, PublicPriceTierDto[]>();
  if (modalityRows.length > 0) {
    const modalityIds = modalityRows.map((row) => row.id);
    const tiersResult = await tx.query<Record<string, unknown>>(
      `SELECT
         pt.id,
         pt.event_modality_id,
         pt.label,
         pt.amount_cents,
         pt.management_fee_cents,
         pt.total_cents,
         pt.currency,
         pt.valid_from_utc,
         pt.valid_until_utc,
         pt.max_quantity
       FROM public.price_tiers pt
       WHERE pt.event_modality_id = ANY($1::uuid[])
       ORDER BY pt.valid_from_utc ASC, pt.total_cents ASC, pt.id ASC`,
      [modalityIds],
    );

    for (const rawTier of tiersResult.rows as unknown as readonly PriceTierRow[]) {
      const validFromUtc = toUtcIsoString(rawTier.valid_from_utc);
      const validUntilUtc = toUtcIsoString(rawTier.valid_until_utc);
      const dto: PublicPriceTierDto = {
        id: rawTier.id,
        label: rawTier.label,
        amountCents: Number(rawTier.amount_cents),
        managementFeeCents: Number(rawTier.management_fee_cents),
        totalCents: Number(rawTier.total_cents),
        currency: rawTier.currency,
        validFromUtc,
        validUntilUtc,
        maxQuantity: Number(rawTier.max_quantity),
        isCurrentlyActive: isPriceTierActiveAt({ validFromUtc, validUntilUtc }, nowUtc),
      };
      const existing = tiersByModality.get(rawTier.event_modality_id);
      if (existing) {
        existing.push(dto);
      } else {
        tiersByModality.set(rawTier.event_modality_id, [dto]);
      }
    }
  }

  const modalities: PublicModalityDto[] = modalityRows.map((modRow) => {
    const priceTiers = tiersByModality.get(modRow.id) ?? [];
    const capacityLimit = Number(modRow.capacity_limit);
    const reservedCount = Number(modRow.reserved_count);
    const remainingSpots = Math.max(capacityLimit - reservedCount, 0);
    let activePriceTier: PublicPriceTierDto | null = null;
    for (const tier of priceTiers) {
      if (!tier.isCurrentlyActive) {
        continue;
      }
      if (activePriceTier === null || tier.totalCents < activePriceTier.totalCents) {
        activePriceTier = tier;
      }
    }
    return {
      id: modRow.id,
      name: modRow.name,
      distanceMeters: Number(modRow.distance_meters),
      elevationGainMeters: Number(modRow.elevation_gain_meters),
      level: modRow.level,
      timeLimitMinutes: Number(modRow.time_limit_minutes),
      capacityLimit,
      reservedCount,
      remainingSpots,
      availabilityState: resolveModalityAvailabilityState(remainingSpots),
      activePriceTier,
      priceTiers,
    };
  });

  const mediaResult = await tx.query<Record<string, unknown>>(
    `SELECT
       m.id,
       m.sort_order,
       m.storage_path,
       m.mime_type,
       m.size_bytes,
       m.width_px,
       m.height_px,
       m.exif_stripped,
       m.is_decorative,
       m.alt_text,
       m.rights_owner,
       m.provenance_note
     FROM public.event_media m
     WHERE m.event_id = $1::uuid
       AND m.exif_stripped = true
     ORDER BY m.sort_order ASC, m.id ASC`,
    [eventId],
  );

  const media: EventMediaDto[] = (mediaResult.rows as unknown as readonly EventMediaRow[]).map(
    (row) => ({
      id: row.id,
      sortOrder: Number(row.sort_order),
      storagePath: row.storage_path,
      mimeType: row.mime_type,
      sizeBytes: Number(row.size_bytes),
      widthPx: Number(row.width_px),
      heightPx: Number(row.height_px),
      exifStripped: true,
      isDecorative: Boolean(row.is_decorative),
      altText: row.alt_text,
      rightsOwner: row.rights_owner,
      provenanceNote: row.provenance_note,
    }),
  );

  return { modalities, media };
}

function mapPrivateOpsRow(row: EventPrivateOpsRow): EventPrivateOpsDto {
  return {
    eventId: row.event_id,
    organizationId: row.organization_id,
    internalNotes: toNullableTrimmedText(row.internal_notes),
    privateOpsContactEmail: row.private_ops_contact_email,
    privateOpsPhone: row.private_ops_phone,
    commercialNotes: toNullableTrimmedText(row.commercial_notes),
    updatedAtUtc: toUtcIsoString(row.updated_at_utc),
  };
}
async function loadOrganizerEventPrivateDetailInTx(
  tx: DbTransaction,
  eventId: string,
  organizationId: string,
  nowUtc: Date,
): Promise<OrganizerEventPrivateDetail | null> {
  const eventResult = await tx.query<Record<string, unknown>>(
    `SELECT
       e.id,
       e.organization_id,
       e.slug,
       e.title,
       e.discipline,
       e.status,
       e.region,
       e.municipality,
       e.location_name,
       e.starts_at_utc,
       e.registration_closes_at_utc,
       e.timezone,
       e.regulation_summary,
       e.cancellation_policy_summary,
       e.public_contact_email
     FROM public.events e
     WHERE e.id = $1::uuid
       AND e.organization_id = $2::uuid
     LIMIT 1`,
    [eventId, organizationId],
  );
  const eventRow = eventResult.rows[0] as unknown as EventRow | undefined;
  if (!eventRow) {
    return null;
  }

  const privateOpsResult = await tx.query<Record<string, unknown>>(
    `SELECT
       po.event_id,
       po.organization_id,
       po.internal_notes,
       po.private_ops_contact_email,
       po.private_ops_phone,
       po.commercial_notes,
       po.updated_at_utc
     FROM public.event_private_ops po
     WHERE po.event_id = $1::uuid
       AND po.organization_id = $2::uuid
     LIMIT 1`,
    [eventId, organizationId],
  );
  const privateOpsRow = privateOpsResult.rows[0] as unknown as EventPrivateOpsRow | undefined;
  if (!privateOpsRow) {
    return null;
  }

  const { modalities, media } = await loadModalitiesAndMedia(tx, eventRow.id, nowUtc);
  const startsAtUtc = toUtcIsoString(eventRow.starts_at_utc);
  const registrationClosesAtUtc = toUtcIsoString(eventRow.registration_closes_at_utc);
  const regulationSummary = toNullableTrimmedText(eventRow.regulation_summary);
  const cancellationPolicySummary = toNullableTrimmedText(eventRow.cancellation_policy_summary);
  const publicContactEmail = toNullableTrimmedText(eventRow.public_contact_email);

  const publishChecklist = evaluateChecklistForEventRow(
    eventRow,
    startsAtUtc,
    registrationClosesAtUtc,
    regulationSummary,
    cancellationPolicySummary,
    publicContactEmail,
    modalities,
    media,
    nowUtc,
  );

  return OrganizerEventPrivateDetailSchema.parse({
    id: eventRow.id,
    organizationId: eventRow.organization_id,
    slug: eventRow.slug,
    title: eventRow.title,
    discipline: eventRow.discipline,
    status: eventRow.status,
    region: REGION_MADRID,
    municipality: eventRow.municipality,
    locationName: eventRow.location_name,
    startsAtUtc,
    registrationClosesAtUtc,
    timezone: EVENT_TIMEZONE,
    regulationSummary,
    cancellationPolicySummary,
    publicContactEmail,
    modalities,
    media,
    privateOps: mapPrivateOpsRow(privateOpsRow),
    publishChecklist,
  });
}

async function applyPrivateOpsPatch(
  tx: DbTransaction,
  eventId: string,
  organizationId: string,
  patch: EventPrivateOpsInput,
  nowIso: string,
): Promise<void> {
  const existingResult = await tx.query<Record<string, unknown>>(
    `SELECT
       event_id,
       organization_id,
       internal_notes,
       private_ops_contact_email,
       private_ops_phone,
       commercial_notes,
       updated_at_utc
     FROM public.event_private_ops
     WHERE event_id = $1::uuid
       AND organization_id = $2::uuid
     FOR UPDATE`,
    [eventId, organizationId],
  );
  const existing = existingResult.rows[0] as unknown as EventPrivateOpsRow | undefined;
  if (!existing) {
    throw eventNotFoundError();
  }

  const nextInternalNotes =
    patch.internalNotes !== undefined ? (patch.internalNotes ?? "") : existing.internal_notes;
  const nextPrivateOpsEmail =
    patch.privateOpsContactEmail !== undefined
      ? patch.privateOpsContactEmail
      : existing.private_ops_contact_email;
  const nextPrivateOpsPhone =
    patch.privateOpsPhone !== undefined ? patch.privateOpsPhone : existing.private_ops_phone;
  const nextCommercialNotes =
    patch.commercialNotes !== undefined ? (patch.commercialNotes ?? "") : existing.commercial_notes;

  await tx.query(
    `UPDATE public.event_private_ops
        SET internal_notes = $3,
            private_ops_contact_email = $4,
            private_ops_phone = $5,
            commercial_notes = $6,
            updated_at_utc = $7::timestamptz
      WHERE event_id = $1::uuid
        AND organization_id = $2::uuid`,
    [
      eventId,
      organizationId,
      nextInternalNotes,
      nextPrivateOpsEmail,
      nextPrivateOpsPhone,
      nextCommercialNotes,
      nowIso,
    ],
  );
}

async function applyModalitiesAndTiersSync(
  tx: DbTransaction,
  eventId: string,
  incomingModalities: readonly ModalityInput[],
  nowIso: string,
): Promise<ModalitiesSyncAuditSummary> {
  // Deadlock-free lock order (events FOR UPDATE is already held by caller):
  // 1) event_modalities FOR UPDATE ORDER BY id ASC
  // 2) price_tiers FOR UPDATE ORDER BY id ASC
  const modLockResult = await tx.query<Record<string, unknown>>(
    `SELECT
       id,
       name,
       distance_meters,
       elevation_gain_meters,
       level,
       time_limit_minutes,
       capacity_limit,
       reserved_count
     FROM public.event_modalities
     WHERE event_id = $1::uuid
     ORDER BY id ASC
     FOR UPDATE`,
    [eventId],
  );
  const existingModalities: ExistingModalityState[] = (
    modLockResult.rows as unknown as readonly ModalityRow[]
  ).map((row) => ({
    id: row.id,
    name: row.name,
    distanceMeters: Number(row.distance_meters),
    elevationGainMeters: Number(row.elevation_gain_meters),
    level: row.level,
    timeLimitMinutes: Number(row.time_limit_minutes),
    capacityLimit: Number(row.capacity_limit),
    reservedCount: Number(row.reserved_count),
  }));

  const existingPriceTiers: ExistingPriceTierState[] = [];
  const activeByModality = new Map<string, number>();
  const activeByTier = new Map<string, number>();

  if (existingModalities.length > 0) {
    const existingModalityIds = existingModalities.map((row) => row.id);
    const tierLockResult = await tx.query<Record<string, unknown>>(
      `SELECT
         id,
         event_modality_id,
         label,
         amount_cents,
         management_fee_cents,
         total_cents,
         currency,
         valid_from_utc,
         valid_until_utc,
         max_quantity
       FROM public.price_tiers
       WHERE event_modality_id = ANY($1::uuid[])
       ORDER BY id ASC
       FOR UPDATE`,
      [existingModalityIds],
    );
    for (const rawTier of tierLockResult.rows as unknown as readonly PriceTierRow[]) {
      existingPriceTiers.push({
        id: rawTier.id,
        eventModalityId: rawTier.event_modality_id,
        label: rawTier.label,
        amountCents: Number(rawTier.amount_cents),
        managementFeeCents: Number(rawTier.management_fee_cents),
        totalCents: Number(rawTier.total_cents),
        currency: rawTier.currency,
        validFromUtc: toUtcIsoString(rawTier.valid_from_utc),
        validUntilUtc: toUtcIsoString(rawTier.valid_until_utc),
        maxQuantity: Number(rawTier.max_quantity),
      });
    }

    const activeCountsResult = await tx.query<{
      readonly event_modality_id: string;
      readonly price_tier_id: string;
      readonly active_count: number | string;
    }>(
      `SELECT
         event_modality_id,
         price_tier_id,
         COUNT(*)::int AS active_count
       FROM public.registrations
       WHERE event_id = $1::uuid
         AND status IN ('PENDING_PAYMENT', 'CONFIRMED')
       GROUP BY event_modality_id, price_tier_id`,
      [eventId],
    );
    for (const row of activeCountsResult.rows) {
      const count = Number(row.active_count);
      activeByModality.set(
        row.event_modality_id,
        (activeByModality.get(row.event_modality_id) ?? 0) + count,
      );
      activeByTier.set(row.price_tier_id, (activeByTier.get(row.price_tier_id) ?? 0) + count);
    }
  }

  const plan = planModalitiesAndTiersSync({
    existingModalities,
    existingPriceTiers,
    activeRegistrationCountsByModality: activeByModality,
    activeRegistrationCountsByTier: activeByTier,
    incomingModalities,
  });

  let deletedPriceTierCount = 0;
  try {
    for (const modUpdate of plan.modalitiesToUpdate) {
      if (modUpdate.priceTiersToDeleteIds.length > 0) {
        await tx.query(
          `DELETE FROM public.price_tiers
            WHERE event_modality_id = $1::uuid
              AND id = ANY($2::uuid[])`,
          [modUpdate.existing.id, modUpdate.priceTiersToDeleteIds],
        );
        deletedPriceTierCount += modUpdate.priceTiersToDeleteIds.length;
      }
    }

    if (plan.modalitiesToDeleteIds.length > 0) {
      await tx.query(
        `DELETE FROM public.price_tiers
          WHERE event_modality_id = ANY($1::uuid[])`,
        [plan.modalitiesToDeleteIds],
      );
      deletedPriceTierCount += existingPriceTiers.filter((tier) =>
        plan.modalitiesToDeleteIds.includes(tier.eventModalityId),
      ).length;
      await tx.query(
        `DELETE FROM public.event_modalities
          WHERE event_id = $1::uuid
            AND id = ANY($2::uuid[])`,
        [eventId, plan.modalitiesToDeleteIds],
      );
    }
  } catch (error) {
    if (isPgForeignKeyViolation(error)) {
      throw eventEditIncompatibleWithRegistrationsError(
        "No puedes eliminar una modalidad o un tramo de precio vinculado a inscripciones existentes.",
      );
    }
    throw error;
  }

  const createdModalityIds: string[] = [];
  const updatedModalityIds: string[] = [];
  let createdPriceTierCount = 0;
  let updatedPriceTierCount = 0;

  try {
    const survivingOldModNames = new Set(plan.modalitiesToUpdate.map((item) => item.existing.name));
    for (const modUpdate of plan.modalitiesToUpdate) {
      if (
        modUpdate.input.name !== modUpdate.existing.name &&
        survivingOldModNames.has(modUpdate.input.name)
      ) {
        await tx.query(
          `UPDATE public.event_modalities
              SET name = $3
            WHERE id = $1::uuid
              AND event_id = $2::uuid`,
          [modUpdate.existing.id, eventId, `__oak_tmp_${randomUUID()}`],
        );
      }
    }

    for (const modUpdate of plan.modalitiesToUpdate) {
      await tx.query(
        `UPDATE public.event_modalities
            SET name = $3,
                distance_meters = $4,
                elevation_gain_meters = $5,
                level = $6,
                time_limit_minutes = $7,
                capacity_limit = $8,
                updated_at_utc = $9::timestamptz
          WHERE id = $1::uuid
            AND event_id = $2::uuid`,
        [
          modUpdate.existing.id,
          eventId,
          modUpdate.input.name,
          modUpdate.input.distanceMeters,
          modUpdate.input.elevationGainMeters,
          modUpdate.input.level,
          modUpdate.input.timeLimitMinutes,
          modUpdate.input.capacityLimit,
          nowIso,
        ],
      );
      updatedModalityIds.push(modUpdate.existing.id);

      const survivingOldTierLabels = new Set(
        modUpdate.priceTiersToUpdate.map((item) => item.existing.label),
      );
      for (const tierUpdate of modUpdate.priceTiersToUpdate) {
        if (
          tierUpdate.input.label !== tierUpdate.existing.label &&
          survivingOldTierLabels.has(tierUpdate.input.label)
        ) {
          await tx.query(
            `UPDATE public.price_tiers
                SET label = $3
              WHERE id = $1::uuid
                AND event_modality_id = $2::uuid`,
            [tierUpdate.existing.id, modUpdate.existing.id, `__oak_tmp_${randomUUID()}`],
          );
        }
      }

      for (const tierUpdate of modUpdate.priceTiersToUpdate) {
        await tx.query(
          `UPDATE public.price_tiers
              SET label = $3,
                  amount_cents = $4,
                  management_fee_cents = $5,
                  total_cents = $6,
                  currency = 'EUR',
                  valid_from_utc = $7::timestamptz,
                  valid_until_utc = $8::timestamptz,
                  max_quantity = $9,
                  updated_at_utc = $10::timestamptz
            WHERE id = $1::uuid
              AND event_modality_id = $2::uuid`,
          [
            tierUpdate.existing.id,
            modUpdate.existing.id,
            tierUpdate.input.label,
            tierUpdate.input.amountCents,
            tierUpdate.input.managementFeeCents,
            tierUpdate.totalCents,
            tierUpdate.input.validFromUtc,
            tierUpdate.input.validUntilUtc,
            tierUpdate.input.maxQuantity,
            nowIso,
          ],
        );
        updatedPriceTierCount += 1;
      }

      for (const tierCreate of modUpdate.priceTiersToCreate) {
        await insertPriceTierRow(
          tx,
          modUpdate.existing.id,
          tierCreate.input,
          tierCreate.totalCents,
          nowIso,
        );
        createdPriceTierCount += 1;
      }
    }

    for (const modCreate of plan.modalitiesToCreate) {
      const modalityId = await insertModalityRow(tx, eventId, modCreate.input, nowIso);
      createdModalityIds.push(modalityId);
      for (const tierCreate of modCreate.priceTiers) {
        await insertPriceTierRow(tx, modalityId, tierCreate.input, tierCreate.totalCents, nowIso);
        createdPriceTierCount += 1;
      }
    }
  } catch (error) {
    if (isPgUniqueViolation(error)) {
      throw eventModalityOrTierConflictError();
    }
    throw error;
  }

  return {
    createdModalityIds,
    updatedModalityIds,
    deletedModalityIds: [...plan.modalitiesToDeleteIds],
    createdPriceTierCount,
    updatedPriceTierCount,
    deletedPriceTierCount,
    totalCapacityBefore: plan.totalCapacityBefore,
    totalCapacityAfter: plan.totalCapacityAfter,
  };
}

export function createPgOrganizerEventsRepository(
  executor?: DbExecutor,
): OrganizerEventsRepository & OrganizerEventLifecycleRepository {
  return {
    async listOrganizationEvents(
      input: ListOrganizationEventsRepoInput,
    ): Promise<OrganizerEventListResponse> {
      return withRlsContext(
        { kind: "authenticated", userId: input.actorUserId },
        async (tx) => {
          const params: unknown[] = [input.organizationId];
          let statusClause = "";
          if (input.status !== undefined) {
            params.push(input.status);
            statusClause = ` AND e.status = $${params.length}`;
          }

          const countResult = await tx.query<{ readonly total_items: number | string }>(
            `SELECT COUNT(*)::int AS total_items
               FROM public.events e
              WHERE e.organization_id = $1::uuid${statusClause}`,
            params,
          );
          const totalItems = Number(countResult.rows[0]?.total_items ?? 0);

          const listParams = [...params, input.limit, input.offset];
          const limitIdx = params.length + 1;
          const offsetIdx = params.length + 2;

          const listResult = await tx.query<Record<string, unknown>>(
            `SELECT
               e.id,
               e.slug,
               e.title,
               e.discipline,
               e.status,
               e.municipality,
               e.starts_at_utc,
               e.timezone,
               COALESCE(mod_agg.total_capacity_limit, 0)::int AS total_capacity_limit,
               COALESCE(mod_agg.total_reserved_count, 0)::int AS total_reserved_count,
               COALESCE(reg_agg.confirmed_count, 0)::int AS confirmed_count
             FROM public.events e
             LEFT JOIN (
               SELECT
                 event_id,
                 SUM(capacity_limit)::int AS total_capacity_limit,
                 SUM(reserved_count)::int AS total_reserved_count
               FROM public.event_modalities
               GROUP BY event_id
             ) mod_agg ON mod_agg.event_id = e.id
             LEFT JOIN (
               SELECT
                 event_id,
                 COUNT(*)::int AS confirmed_count
               FROM public.registrations
               WHERE status = 'CONFIRMED'
               GROUP BY event_id
             ) reg_agg ON reg_agg.event_id = e.id
             WHERE e.organization_id = $1::uuid${statusClause}
             ORDER BY e.starts_at_utc DESC, e.id ASC
             LIMIT $${limitIdx}
             OFFSET $${offsetIdx}`,
            listParams,
          );

          const items: OrganizerEventListItem[] = (
            listResult.rows as unknown as readonly EventListRow[]
          ).map((row) => ({
            id: row.id,
            slug: row.slug,
            title: row.title,
            discipline: row.discipline,
            status: row.status,
            municipality: row.municipality,
            startsAtUtc: toUtcIsoString(row.starts_at_utc),
            timezone: EVENT_TIMEZONE,
            totalCapacityLimit: Number(row.total_capacity_limit),
            totalReservedCount: Number(row.total_reserved_count),
            confirmedCount: Number(row.confirmed_count),
          }));

          const totalPages = totalItems <= 0 ? 0 : Math.ceil(totalItems / input.pageSize);
          return OrganizerEventListResponseSchema.parse({
            items,
            pagina: input.pagina,
            pageSize: input.pageSize,
            totalItems,
            totalPages,
          });
        },
        executor,
      );
    },

    async createEventDraft(input: CreateEventDraftRepoInput): Promise<OrganizerEventPrivateDetail> {
      const nowIso = input.nowUtc.toISOString();
      const canonicalMunicipality = canonicalizeMadridMunicipality(input.payload.municipality);
      if (canonicalMunicipality === null) {
        throw organizerOpsValidationError([
          {
            field: "municipality",
            code: "INVALID_FIELD",
            messageKey: "oak.errors.fields.invalid",
            userMessageEs: "Selecciona un municipio válido de la Comunidad de Madrid.",
          },
        ]);
      }

      return withRlsContext(
        { kind: "authenticated", userId: input.actorUserId },
        async (tx) => {
          const orgResult = await tx.query<{
            readonly status: string;
            readonly public_contact_email: string | null;
          }>(
            `SELECT status, public_contact_email
               FROM public.organizations
              WHERE id = $1::uuid
              LIMIT 1`,
            [input.organizationId],
          );
          const orgRow = orgResult.rows[0];
          if (!orgRow || orgRow.status !== "ACTIVE") {
            throw eventOrganizationInactiveError();
          }

          const effectivePublicContactEmail = resolveEffectivePublicContactEmail(
            input.payload.publicContactEmail,
            orgRow.public_contact_email,
          );
          if (effectivePublicContactEmail === null) {
            throw eventOrganizationMissingContactEmailError();
          }

          let insertedEventId: string;
          try {
            const eventInsert = await tx.query<{ readonly id: string }>(
              `INSERT INTO public.events (
                 organization_id,
                 slug,
                 title,
                 discipline,
                 status,
                 published_at_utc,
                 region,
                 municipality,
                 location_name,
                 starts_at_utc,
                 registration_closes_at_utc,
                 timezone,
                 regulation_summary,
                 cancellation_policy_summary,
                 public_contact_email,
                 created_at_utc,
                 updated_at_utc
               )
               VALUES (
                 $1::uuid,
                 $2,
                 $3,
                 $4,
                 'DRAFT',
                 NULL,
                 'Comunidad de Madrid',
                 $5,
                 $6,
                 $7::timestamptz,
                 $8::timestamptz,
                 'Europe/Madrid',
                 $9,
                 $10,
                 $11,
                 $12::timestamptz,
                 $12::timestamptz
               )
               RETURNING id`,
              [
                input.organizationId,
                input.payload.slug,
                input.payload.title,
                input.payload.discipline,
                canonicalMunicipality,
                input.payload.locationName,
                input.payload.startsAtUtc,
                input.payload.registrationClosesAtUtc,
                input.payload.regulationSummary ?? "",
                input.payload.cancellationPolicySummary ?? "",
                effectivePublicContactEmail,
                nowIso,
              ],
            );
            insertedEventId = String(eventInsert.rows[0]!.id);
          } catch (error) {
            if (isPgUniqueViolation(error)) {
              throw eventSlugConflictError();
            }
            throw error;
          }

          await tx.query(
            `INSERT INTO public.event_private_ops (
               event_id,
               organization_id,
               internal_notes,
               private_ops_contact_email,
               private_ops_phone,
               commercial_notes,
               updated_at_utc
             )
             VALUES ($1::uuid, $2::uuid, $3, $4, $5, $6, $7::timestamptz)`,
            [
              insertedEventId,
              input.organizationId,
              input.payload.privateOps?.internalNotes ?? "",
              input.payload.privateOps?.privateOpsContactEmail ?? null,
              input.payload.privateOps?.privateOpsPhone ?? null,
              input.payload.privateOps?.commercialNotes ?? "",
              nowIso,
            ],
          );

          let priceTierCount = 0;
          for (const modality of input.payload.modalities) {
            const modalityId = await insertModalityRow(tx, insertedEventId, modality, nowIso);

            for (const tier of modality.priceTiers) {
              const totalCents = requireValidPriceTierTotalCents(
                tier.amountCents,
                tier.managementFeeCents,
              );
              await insertPriceTierRow(tx, modalityId, tier, totalCents, nowIso);
              priceTierCount += 1;
            }
          }

          await insertEventAuditLog(tx, {
            createdAtUtc: nowIso,
            correlationId: input.correlationId,
            actorId: input.actorUserId,
            actorRole: input.actorRole,
            organizationId: input.organizationId,
            action: "EVENT_DRAFT_CREATED",
            resourceId: insertedEventId,
            metadataSafe: {
              status: "DRAFT",
              discipline: input.payload.discipline,
              municipality: canonicalMunicipality,
              modalityCount: input.payload.modalities.length,
              priceTierCount,
              usedOrgContactEmailFallback: input.payload.publicContactEmail === undefined,
            },
          });

          const detail = await loadOrganizerEventPrivateDetailInTx(
            tx,
            insertedEventId,
            input.organizationId,
            input.nowUtc,
          );
          if (!detail) {
            throw eventNotFoundError();
          }
          return detail;
        },
        executor,
      );
    },
    async findEventOwnershipHeader(
      input: FindEventOwnershipInput,
    ): Promise<EventOwnershipLookupResult> {
      return withRlsContext(
        { kind: "authenticated", userId: input.actorUserId },
        async (tx) => {
          const membershipCheck = await tx.query<{ readonly has_org: number }>(
            `SELECT 1 AS has_org
               FROM public.organization_memberships m
               JOIN public.organizations o ON o.id = m.organization_id
              WHERE m.user_id = $1::uuid
                AND m.status = 'ACTIVE'
                AND o.status = 'ACTIVE'
              LIMIT 1`,
            [input.actorUserId],
          );
          if (membershipCheck.rows.length === 0) {
            return { kind: "no_active_org" };
          }

          const eventResult = await tx.query<{
            readonly id: string;
            readonly organization_id: string;
            readonly status: EventStatus;
          }>(
            `SELECT id, organization_id, status
               FROM public.events
              WHERE id = $1::uuid
              LIMIT 1`,
            [input.eventId],
          );
          const row = eventResult.rows[0];
          if (!row) {
            return { kind: "not_found" };
          }

          return {
            kind: "found",
            event: {
              id: row.id,
              organizationId: row.organization_id,
              status: row.status,
            },
          };
        },
        executor,
      );
    },

    async getOrganizerEventPrivateDetail(
      input: GetOrganizerEventDetailRepoInput,
    ): Promise<OrganizerEventPrivateDetail | null> {
      return withRlsContext(
        { kind: "authenticated", userId: input.actorUserId },
        (tx) =>
          loadOrganizerEventPrivateDetailInTx(
            tx,
            input.eventId,
            input.organizationId,
            input.nowUtc,
          ),
        executor,
      );
    },

    async updateEventEditableFields(
      input: UpdateEventEditableFieldsRepoInput,
    ): Promise<OrganizerEventPrivateDetail> {
      const nowIso = input.nowUtc.toISOString();
      const patchFlags = collectPatchedFieldKeys(input.payload);
      const canonicalMunicipality =
        input.payload.municipality !== undefined
          ? canonicalizeMadridMunicipality(input.payload.municipality)
          : undefined;
      if (canonicalMunicipality === null) {
        throw organizerOpsValidationError([
          {
            field: "municipality",
            code: "INVALID_FIELD",
            messageKey: "oak.errors.fields.invalid",
            userMessageEs: "Selecciona un municipio válido de la Comunidad de Madrid.",
          },
        ]);
      }

      return withRlsContext(
        { kind: "authenticated", userId: input.actorUserId },
        async (tx) => {
          const orgResult = await tx.query<{ readonly status: string }>(
            `SELECT status
               FROM public.organizations
              WHERE id = $1::uuid
              LIMIT 1`,
            [input.organizationId],
          );
          const orgRow = orgResult.rows[0];
          if (!orgRow || orgRow.status !== "ACTIVE") {
            throw eventOrganizationInactiveError();
          }

          const existingResult = await tx.query<Record<string, unknown>>(
            `SELECT
               e.id,
               e.organization_id,
               e.slug,
               e.title,
               e.discipline,
               e.status,
               e.region,
               e.municipality,
               e.location_name,
               e.starts_at_utc,
               e.registration_closes_at_utc,
               e.timezone,
               e.regulation_summary,
               e.cancellation_policy_summary,
               e.public_contact_email
             FROM public.events e
             WHERE e.id = $1::uuid
               AND e.organization_id = $2::uuid
             FOR UPDATE`,
            [input.eventId, input.organizationId],
          );
          const existing = existingResult.rows[0] as unknown as EventRow | undefined;
          if (!existing) {
            throw eventNotFoundError();
          }

          if (
            (patchFlags.hasPublicEventFields || patchFlags.hasModalitiesField) &&
            (existing.status === "CANCELLED" || existing.status === "COMPLETED")
          ) {
            throw eventTerminalStateEditConflictError();
          }

          const nextStartsAtUtc =
            input.payload.startsAtUtc ?? toUtcIsoString(existing.starts_at_utc);
          const nextRegistrationClosesAtUtc =
            input.payload.registrationClosesAtUtc ??
            toUtcIsoString(existing.registration_closes_at_utc);

          if (!validateEventScheduleWindow(nextRegistrationClosesAtUtc, nextStartsAtUtc)) {
            throw organizerOpsValidationError([
              {
                field: "registrationClosesAtUtc",
                code: "INVALID_DATE_WINDOW",
                messageKey: "oak.errors.fields.invalidDateWindow",
                userMessageEs:
                  "El cierre de inscripciones debe ser anterior o igual a la fecha de inicio.",
              },
            ]);
          }

          let modalitiesAuditSummary: ModalitiesSyncAuditSummary | null = null;
          if (patchFlags.hasModalitiesField && input.payload.modalities !== undefined) {
            modalitiesAuditSummary = await applyModalitiesAndTiersSync(
              tx,
              input.eventId,
              input.payload.modalities,
              nowIso,
            );
          }

          if (patchFlags.hasPublicEventFields) {
            await tx.query(
              `UPDATE public.events
                  SET title = $3,
                      discipline = $4,
                      municipality = $5,
                      location_name = $6,
                      starts_at_utc = $7::timestamptz,
                      registration_closes_at_utc = $8::timestamptz,
                      regulation_summary = $9,
                      cancellation_policy_summary = $10,
                      public_contact_email = $11,
                      updated_at_utc = $12::timestamptz
                WHERE id = $1::uuid
                  AND organization_id = $2::uuid`,
              [
                input.eventId,
                input.organizationId,
                input.payload.title ?? existing.title,
                input.payload.discipline ?? existing.discipline,
                canonicalMunicipality ?? existing.municipality,
                input.payload.locationName ?? existing.location_name,
                nextStartsAtUtc,
                nextRegistrationClosesAtUtc,
                input.payload.regulationSummary ?? existing.regulation_summary,
                input.payload.cancellationPolicySummary ?? existing.cancellation_policy_summary,
                input.payload.publicContactEmail ?? existing.public_contact_email,
                nowIso,
              ],
            );
          } else if (patchFlags.hasModalitiesField) {
            await tx.query(
              `UPDATE public.events
                  SET updated_at_utc = $3::timestamptz
                WHERE id = $1::uuid
                  AND organization_id = $2::uuid`,
              [input.eventId, input.organizationId, nowIso],
            );
          }

          if (patchFlags.hasPrivateOpsFields && input.payload.privateOps !== undefined) {
            await applyPrivateOpsPatch(
              tx,
              input.eventId,
              input.organizationId,
              input.payload.privateOps,
              nowIso,
            );
          }

          if (patchFlags.hasPublicEventFields || patchFlags.hasPrivateOpsFields) {
            await insertEventAuditLog(tx, {
              createdAtUtc: nowIso,
              correlationId: input.correlationId,
              actorId: input.actorUserId,
              actorRole: input.actorRole,
              organizationId: input.organizationId,
              action: "EVENT_UPDATED",
              resourceId: input.eventId,
              metadataSafe: {
                status: existing.status,
                changedFields: patchFlags.changedFieldKeys,
              },
            });
          }

          if (modalitiesAuditSummary !== null) {
            await insertEventAuditLog(tx, {
              createdAtUtc: nowIso,
              correlationId: input.correlationId,
              actorId: input.actorUserId,
              actorRole: input.actorRole,
              organizationId: input.organizationId,
              action: "EVENT_CAPACITY_UPDATED",
              resourceId: input.eventId,
              metadataSafe: {
                status: existing.status,
                createdModalityIds: modalitiesAuditSummary.createdModalityIds,
                updatedModalityIds: modalitiesAuditSummary.updatedModalityIds,
                deletedModalityIds: modalitiesAuditSummary.deletedModalityIds,
                createdModalityCount: modalitiesAuditSummary.createdModalityIds.length,
                updatedModalityCount: modalitiesAuditSummary.updatedModalityIds.length,
                deletedModalityCount: modalitiesAuditSummary.deletedModalityIds.length,
                createdPriceTierCount: modalitiesAuditSummary.createdPriceTierCount,
                updatedPriceTierCount: modalitiesAuditSummary.updatedPriceTierCount,
                deletedPriceTierCount: modalitiesAuditSummary.deletedPriceTierCount,
                totalCapacityBefore: modalitiesAuditSummary.totalCapacityBefore,
                totalCapacityAfter: modalitiesAuditSummary.totalCapacityAfter,
              },
            });
          }

          const detail = await loadOrganizerEventPrivateDetailInTx(
            tx,
            input.eventId,
            input.organizationId,
            input.nowUtc,
          );
          if (!detail) {
            throw eventNotFoundError();
          }
          return detail;
        },
        executor,
      );
    },

    async getOrganizerEventPreview(
      input: GetOrganizerEventPreviewRepoInput,
    ): Promise<OrganizerEventPreview | null> {
      return withRlsContext(
        { kind: "authenticated", userId: input.actorUserId },
        async (tx) => {
          const eventResult = await tx.query<Record<string, unknown>>(
            `SELECT
               e.id,
               e.organization_id,
               e.slug,
               e.title,
               e.discipline,
               e.status,
               e.region,
               e.municipality,
               e.location_name,
               e.starts_at_utc,
               e.registration_closes_at_utc,
               e.timezone,
               e.regulation_summary,
               e.cancellation_policy_summary,
               e.public_contact_email,
               o.id AS org_id,
               o.slug AS org_slug,
               o.display_name AS org_display_name,
               o.municipality AS org_municipality
             FROM public.events e
             INNER JOIN public.organizations o
               ON o.id = e.organization_id
             WHERE e.id = $1::uuid
               AND e.organization_id = $2::uuid
             LIMIT 1`,
            [input.eventId, input.organizationId],
          );
          const eventRow = eventResult.rows[0] as unknown as EventWithOrgRow | undefined;
          if (!eventRow) {
            return null;
          }

          const { modalities, media } = await loadModalitiesAndMedia(tx, eventRow.id, input.nowUtc);

          const preview = buildEventPreviewFromProjection({
            id: eventRow.id,
            slug: eventRow.slug,
            title: eventRow.title,
            discipline: eventRow.discipline,
            status: eventRow.status,
            region: REGION_MADRID,
            municipality: eventRow.municipality,
            locationName: eventRow.location_name,
            startsAtUtc: toUtcIsoString(eventRow.starts_at_utc),
            registrationClosesAtUtc: toUtcIsoString(eventRow.registration_closes_at_utc),
            timezone: EVENT_TIMEZONE,
            regulationSummary: toNullableTrimmedText(eventRow.regulation_summary),
            cancellationPolicySummary: toNullableTrimmedText(eventRow.cancellation_policy_summary),
            publicContactEmail: toNullableTrimmedText(eventRow.public_contact_email),
            organization: {
              id: eventRow.org_id,
              slug: eventRow.org_slug,
              displayName: eventRow.org_display_name,
              municipality: eventRow.org_municipality,
            },
            modalities,
            media,
          });

          return OrganizerEventPreviewSchema.parse(preview);
        },
        executor,
      );
    },

    async publishEvent(
      input: EventLifecycleTransitionRepoInput,
    ): Promise<EventLifecycleTransitionResponse> {
      const nowIso = input.nowUtc.toISOString();
      return withRlsContext(
        { kind: "authenticated", userId: input.actorUserId },
        async (tx) => {
          const existing = await lockActiveOrgAndEvent(tx, input.eventId, input.organizationId);
          assertEventLifecycleTransition(existing.status, "PUBLISHED");

          const { modalities, media } = await loadModalitiesAndMedia(
            tx,
            input.eventId,
            input.nowUtc,
          );
          const checklist = evaluateChecklistForEventRow(
            existing,
            toUtcIsoString(existing.starts_at_utc),
            toUtcIsoString(existing.registration_closes_at_utc),
            toNullableTrimmedText(existing.regulation_summary),
            toNullableTrimmedText(existing.cancellation_policy_summary),
            toNullableTrimmedText(existing.public_contact_email),
            modalities,
            media,
            input.nowUtc,
          );
          if (!checklist.isReadyToPublish) {
            throw eventPublishChecklistIncompleteError(checklist.missingChecklistItems);
          }

          await tx.query(
            `UPDATE public.events
                SET status = 'PUBLISHED',
                    published_at_utc = $3::timestamptz,
                    updated_at_utc = $3::timestamptz
              WHERE id = $1::uuid
                AND organization_id = $2::uuid`,
            [input.eventId, input.organizationId, nowIso],
          );

          const auditLogId = await insertEventAuditLog(tx, {
            createdAtUtc: nowIso,
            correlationId: input.correlationId,
            actorId: input.actorUserId,
            actorRole: input.actorRole,
            organizationId: input.organizationId,
            action: "EVENT_PUBLISHED",
            resourceId: input.eventId,
            reason: null,
            metadataSafe: buildLifecycleTransitionAuditMetadata(existing.status, "PUBLISHED"),
          });

          return EventLifecycleTransitionResponseSchema.parse({
            eventId: input.eventId,
            previousStatus: existing.status,
            status: "PUBLISHED",
            auditLogId,
            transitionedAtUtc: nowIso,
          });
        },
        executor,
      );
    },

    async unpublishEvent(
      input: EventLifecycleTransitionRepoInput,
    ): Promise<EventLifecycleTransitionResponse> {
      const nowIso = input.nowUtc.toISOString();
      return withRlsContext(
        { kind: "authenticated", userId: input.actorUserId },
        async (tx) => {
          // Canonical lock order: events FOR UPDATE -> event_modalities ORDER BY id ASC FOR UPDATE.
          const existing = await lockActiveOrgAndEvent(tx, input.eventId, input.organizationId);
          assertEventLifecycleTransition(existing.status, "DRAFT");

          const modalitiesResult = await tx.query<{
            readonly id: string;
            readonly reserved_count: number | string;
          }>(
            `SELECT id, reserved_count
               FROM public.event_modalities
              WHERE event_id = $1::uuid
              ORDER BY id ASC
              FOR UPDATE`,
            [input.eventId],
          );

          const activeRegsResult = await tx.query<{
            readonly active_count: number | string;
          }>(
            `SELECT COUNT(*)::int AS active_count
               FROM public.registrations
              WHERE event_id = $1::uuid
                AND status IN ('PENDING_PAYMENT', 'CONFIRMED')`,
            [input.eventId],
          );

          assertEventCanUnpublish(
            modalitiesResult.rows.map((row) => ({ reservedCount: Number(row.reserved_count) })),
            Number(activeRegsResult.rows[0]?.active_count ?? 0),
          );

          await tx.query(
            `UPDATE public.events
                SET status = 'DRAFT',
                    published_at_utc = NULL,
                    updated_at_utc = $3::timestamptz
              WHERE id = $1::uuid
                AND organization_id = $2::uuid`,
            [input.eventId, input.organizationId, nowIso],
          );

          const auditLogId = await insertEventAuditLog(tx, {
            createdAtUtc: nowIso,
            correlationId: input.correlationId,
            actorId: input.actorUserId,
            actorRole: input.actorRole,
            organizationId: input.organizationId,
            action: "EVENT_UNPUBLISHED_TO_DRAFT",
            resourceId: input.eventId,
            reason: null,
            metadataSafe: buildLifecycleTransitionAuditMetadata(existing.status, "DRAFT"),
          });

          return EventLifecycleTransitionResponseSchema.parse({
            eventId: input.eventId,
            previousStatus: existing.status,
            status: "DRAFT",
            auditLogId,
            transitionedAtUtc: nowIso,
          });
        },
        executor,
      );
    },

    async closeEventRegistrations(
      input: EventLifecycleTransitionRepoInput,
    ): Promise<EventLifecycleTransitionResponse> {
      const nowIso = input.nowUtc.toISOString();
      return withRlsContext(
        { kind: "authenticated", userId: input.actorUserId },
        async (tx) => {
          const existing = await lockActiveOrgAndEvent(tx, input.eventId, input.organizationId);
          assertEventLifecycleTransition(existing.status, "CLOSED");

          await tx.query(
            `UPDATE public.events
                SET status = 'CLOSED',
                    updated_at_utc = $3::timestamptz
              WHERE id = $1::uuid
                AND organization_id = $2::uuid`,
            [input.eventId, input.organizationId, nowIso],
          );

          const auditLogId = await insertEventAuditLog(tx, {
            createdAtUtc: nowIso,
            correlationId: input.correlationId,
            actorId: input.actorUserId,
            actorRole: input.actorRole,
            organizationId: input.organizationId,
            action: "EVENT_CLOSED",
            resourceId: input.eventId,
            reason: null,
            metadataSafe: buildLifecycleTransitionAuditMetadata(existing.status, "CLOSED"),
          });

          return EventLifecycleTransitionResponseSchema.parse({
            eventId: input.eventId,
            previousStatus: existing.status,
            status: "CLOSED",
            auditLogId,
            transitionedAtUtc: nowIso,
          });
        },
        executor,
      );
    },

    async cancelEvent(input: CancelEventRepoInput): Promise<EventLifecycleTransitionResponse> {
      const nowIso = input.nowUtc.toISOString();
      return withRlsContext(
        { kind: "authenticated", userId: input.actorUserId },
        async (tx) => {
          const existing = await lockActiveOrgAndEvent(tx, input.eventId, input.organizationId);
          assertEventLifecycleTransition(existing.status, "CANCELLED");

          const countsResult = await tx.query<{
            readonly confirmed_count: number | string;
            readonly pending_payment_count: number | string;
          }>(
            `SELECT
               COUNT(*) FILTER (WHERE status = 'CONFIRMED')::int AS confirmed_count,
               COUNT(*) FILTER (WHERE status = 'PENDING_PAYMENT')::int AS pending_payment_count
             FROM public.registrations
             WHERE event_id = $1::uuid
               AND status IN ('CONFIRMED', 'PENDING_PAYMENT')`,
            [input.eventId],
          );

          const confirmedCountAtCancel = Number(countsResult.rows[0]?.confirmed_count ?? 0);
          const pendingPaymentCountAtCancel = Number(
            countsResult.rows[0]?.pending_payment_count ?? 0,
          );

          await tx.query(
            `UPDATE public.events
                SET status = 'CANCELLED',
                    updated_at_utc = $3::timestamptz
              WHERE id = $1::uuid
                AND organization_id = $2::uuid`,
            [input.eventId, input.organizationId, nowIso],
          );

          const auditLogId = await insertEventAuditLog(tx, {
            createdAtUtc: nowIso,
            correlationId: input.correlationId,
            actorId: input.actorUserId,
            actorRole: input.actorRole,
            organizationId: input.organizationId,
            action: "EVENT_CANCELLED",
            resourceId: input.eventId,
            reason: input.reason,
            metadataSafe: buildCancelEventAuditMetadata({
              previousStatus: existing.status,
              confirmedCountAtCancel,
              pendingPaymentCountAtCancel,
              reasonLength: input.reason.length,
            }),
          });

          return EventLifecycleTransitionResponseSchema.parse({
            eventId: input.eventId,
            previousStatus: existing.status,
            status: "CANCELLED",
            auditLogId,
            transitionedAtUtc: nowIso,
          });
        },
        executor,
      );
    },
  };
}
