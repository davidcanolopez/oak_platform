import { z } from "zod";
import { parseStrictPositiveInteger } from "@/modules/catalog/domain/catalog";
import {
  computePriceTierTotalCents,
  hasDisallowedMultilineControlChars,
  hasSingleLineControlOrHtmlChars,
  PG_INT32_MAX,
  PRO_EVENTS_DEFAULT_PAGE,
  PRO_EVENTS_DEFAULT_PAGE_SIZE,
  PRO_EVENTS_MAX_PAGE,
  PRO_EVENTS_MAX_PAGE_SIZE,
  validateEventScheduleWindow,
} from "@/modules/organizer-ops/domain/organizer-events";
import {
  CurrencyEurSchema,
  DisciplineSchema,
  EventLevelSchema,
  EventMediaDtoSchema,
  EventStatusSchema,
  EventTimezoneSchema,
  KebabSlugSchema,
  MadridMunicipalitySchema,
  NonNegativeCentsSchema,
  PublicModalityDtoSchema,
  PublicOrganizationDtoSchema,
  RegionMadridSchema,
  ReservedOrValidEmailSchema,
  UtcTimestampSchema,
} from "@/shared/contracts/catalog";
import { MissingChecklistItemSchema } from "@/shared/contracts/http-errors";

export const ProOrganizationIdParamSchema = z
  .string()
  .pipe(z.uuid())
  .transform((value) => value.toLowerCase());

export const ProEventIdParamSchema = z
  .string()
  .pipe(z.uuid())
  .transform((value) => value.toLowerCase());

function strictPositiveIntQueryField(max: number, defaultValue: number) {
  return z
    .unknown()
    .optional()
    .transform((value, ctx) => {
      if (value === undefined) {
        return defaultValue;
      }
      const parsed = parseStrictPositiveInteger(value);
      if (parsed === null || parsed > max) {
        ctx.addIssue({
          code: "custom",
          message: `Expected an integer between 1 and ${max}.`,
        });
        return z.NEVER;
      }
      return parsed;
    });
}

export const ProEventListQuerySchema = z.strictObject({
  estado: EventStatusSchema.optional(),
  pagina: strictPositiveIntQueryField(PRO_EVENTS_MAX_PAGE, PRO_EVENTS_DEFAULT_PAGE),
  pageSize: strictPositiveIntQueryField(PRO_EVENTS_MAX_PAGE_SIZE, PRO_EVENTS_DEFAULT_PAGE_SIZE),
});

export type ProEventListQuery = z.infer<typeof ProEventListQuerySchema>;

function singleLineTextSchema(min: number, max: number, label: string) {
  return z
    .string()
    .trim()
    .min(min)
    .max(max)
    .refine(
      (value) => !hasSingleLineControlOrHtmlChars(value),
      `${label} contains forbidden characters.`,
    );
}

function multiLineTextSchema(max: number, label: string) {
  return z
    .string()
    .max(max)
    .refine(
      (value) => !hasDisallowedMultilineControlChars(value),
      `${label} contains forbidden control characters.`,
    );
}

export const EventPrivateOpsDtoSchema = z.strictObject({
  eventId: z.uuid(),
  organizationId: z.uuid(),
  internalNotes: z.string().max(2000).nullable(),
  privateOpsContactEmail: ReservedOrValidEmailSchema.nullable(),
  privateOpsPhone: z.string().max(30).nullable(),
  commercialNotes: z.string().max(2000).nullable(),
  updatedAtUtc: UtcTimestampSchema,
});

export type EventPrivateOpsDto = z.infer<typeof EventPrivateOpsDtoSchema>;

export const EventPrivateOpsInputSchema = z.strictObject({
  internalNotes: multiLineTextSchema(2000, "internalNotes").nullable().optional(),
  privateOpsContactEmail: ReservedOrValidEmailSchema.nullable().optional(),
  privateOpsPhone: z
    .string()
    .trim()
    .max(30)
    .refine(
      (value) => !hasSingleLineControlOrHtmlChars(value),
      "privateOpsPhone contains forbidden characters.",
    )
    .nullable()
    .optional(),
  commercialNotes: multiLineTextSchema(2000, "commercialNotes").nullable().optional(),
});

export type EventPrivateOpsInput = z.infer<typeof EventPrivateOpsInputSchema>;

export const PriceTierInputSchema = z
  .strictObject({
    id: z
      .uuid()
      .transform((value) => value.toLowerCase())
      .optional(),
    label: singleLineTextSchema(1, 80, "label"),
    amountCents: NonNegativeCentsSchema.max(PG_INT32_MAX),
    managementFeeCents: NonNegativeCentsSchema.max(PG_INT32_MAX),
    currency: CurrencyEurSchema,
    validFromUtc: UtcTimestampSchema,
    validUntilUtc: UtcTimestampSchema,
    maxQuantity: z.number().int().min(1).max(PG_INT32_MAX),
  })
  .superRefine((tier, ctx) => {
    if (computePriceTierTotalCents(tier.amountCents, tier.managementFeeCents) === null) {
      ctx.addIssue({
        code: "custom",
        path: ["managementFeeCents"],
        message: "Sum of amountCents and managementFeeCents exceeds supported integer range.",
      });
    }
    if (!validateEventScheduleWindow(tier.validFromUtc, tier.validUntilUtc)) {
      ctx.addIssue({
        code: "custom",
        path: ["validUntilUtc"],
        message: "validFromUtc must be earlier than or equal to validUntilUtc.",
      });
    }
  });

export type PriceTierInput = z.infer<typeof PriceTierInputSchema>;

export const ModalityInputSchema = z
  .strictObject({
    id: z
      .uuid()
      .transform((value) => value.toLowerCase())
      .optional(),
    name: singleLineTextSchema(2, 120, "name"),
    distanceMeters: z.number().int().min(1).max(PG_INT32_MAX),
    elevationGainMeters: z.number().int().min(0).max(PG_INT32_MAX),
    level: EventLevelSchema,
    timeLimitMinutes: z.number().int().min(1).max(PG_INT32_MAX),
    capacityLimit: z.number().int().min(1).max(PG_INT32_MAX),
    priceTiers: z.array(PriceTierInputSchema).min(1),
  })
  .superRefine((modality, ctx) => {
    const seenLabels = new Set<string>();
    modality.priceTiers.forEach((tier, index) => {
      const normalizedLabel = tier.label.trim().toLowerCase();
      if (seenLabels.has(normalizedLabel)) {
        ctx.addIssue({
          code: "custom",
          path: ["priceTiers", index, "label"],
          message: "Price tier label must be unique within the modality.",
        });
      }
      seenLabels.add(normalizedLabel);
      if (tier.maxQuantity > modality.capacityLimit) {
        ctx.addIssue({
          code: "custom",
          path: ["priceTiers", index, "maxQuantity"],
          message: "Price tier maxQuantity cannot exceed modality capacityLimit.",
        });
      }
    });
  });

export type ModalityInput = z.infer<typeof ModalityInputSchema>;

function validateModalitiesCollection(
  modalities: readonly ModalityInput[],
  ctx: z.RefinementCtx,
): void {
  const seenNames = new Set<string>();
  const seenModalityIds = new Set<string>();
  const seenPriceTierIds = new Set<string>();

  modalities.forEach((modality, modIndex) => {
    const normalizedName = modality.name.trim().toLowerCase();
    if (seenNames.has(normalizedName)) {
      ctx.addIssue({
        code: "custom",
        path: ["modalities", modIndex, "name"],
        message: "Modality name must be unique within the event.",
      });
    }
    seenNames.add(normalizedName);

    if (modality.id !== undefined) {
      if (seenModalityIds.has(modality.id)) {
        ctx.addIssue({
          code: "custom",
          path: ["modalities", modIndex, "id"],
          message: "Modality id must be unique within the payload.",
        });
      }
      seenModalityIds.add(modality.id);
    }

    modality.priceTiers.forEach((tier, tierIndex) => {
      if (tier.id !== undefined) {
        if (seenPriceTierIds.has(tier.id)) {
          ctx.addIssue({
            code: "custom",
            path: ["modalities", modIndex, "priceTiers", tierIndex, "id"],
            message: "Price tier id must be unique within the payload.",
          });
        }
        seenPriceTierIds.add(tier.id);
      }
    });
  });
}

export const CreateEventDraftRequestSchema = z
  .strictObject({
    slug: KebabSlugSchema,
    title: singleLineTextSchema(3, 160, "title"),
    discipline: DisciplineSchema,
    municipality: MadridMunicipalitySchema,
    locationName: singleLineTextSchema(2, 160, "locationName"),
    startsAtUtc: UtcTimestampSchema,
    registrationClosesAtUtc: UtcTimestampSchema,
    regulationSummary: multiLineTextSchema(4000, "regulationSummary").optional(),
    cancellationPolicySummary: multiLineTextSchema(2000, "cancellationPolicySummary").optional(),
    publicContactEmail: ReservedOrValidEmailSchema.optional(),
    modalities: z.array(ModalityInputSchema).min(1),
    privateOps: EventPrivateOpsInputSchema.optional(),
  })
  .superRefine((payload, ctx) => {
    if (!validateEventScheduleWindow(payload.registrationClosesAtUtc, payload.startsAtUtc)) {
      ctx.addIssue({
        code: "custom",
        path: ["registrationClosesAtUtc"],
        message: "registrationClosesAtUtc must be earlier than or equal to startsAtUtc.",
      });
    }
    validateModalitiesCollection(payload.modalities, ctx);
  });

export type CreateEventDraftRequest = z.infer<typeof CreateEventDraftRequestSchema>;

export const UpdateEventDraftRequestSchema = z
  .strictObject({
    title: singleLineTextSchema(3, 160, "title").optional(),
    discipline: DisciplineSchema.optional(),
    municipality: MadridMunicipalitySchema.optional(),
    locationName: singleLineTextSchema(2, 160, "locationName").optional(),
    startsAtUtc: UtcTimestampSchema.optional(),
    registrationClosesAtUtc: UtcTimestampSchema.optional(),
    regulationSummary: multiLineTextSchema(4000, "regulationSummary").optional(),
    cancellationPolicySummary: multiLineTextSchema(2000, "cancellationPolicySummary").optional(),
    publicContactEmail: ReservedOrValidEmailSchema.optional(),
    modalities: z.array(ModalityInputSchema).min(1).optional(),
    privateOps: EventPrivateOpsInputSchema.optional(),
  })
  .superRefine((payload, ctx) => {
    if (
      payload.startsAtUtc !== undefined &&
      payload.registrationClosesAtUtc !== undefined &&
      !validateEventScheduleWindow(payload.registrationClosesAtUtc, payload.startsAtUtc)
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["registrationClosesAtUtc"],
        message: "registrationClosesAtUtc must be earlier than or equal to startsAtUtc.",
      });
    }
    if (payload.modalities !== undefined) {
      validateModalitiesCollection(payload.modalities, ctx);
    }
  });

export type UpdateEventDraftRequest = z.infer<typeof UpdateEventDraftRequestSchema>;

export const CancelEventRequestSchema = z.strictObject({
  reason: singleLineTextSchema(5, 500, "reason"),
});

export type CancelEventRequest = z.infer<typeof CancelEventRequestSchema>;

export const EventLifecycleTransitionResponseSchema = z.strictObject({
  eventId: z.uuid(),
  previousStatus: EventStatusSchema,
  status: EventStatusSchema,
  auditLogId: z.uuid(),
  transitionedAtUtc: UtcTimestampSchema,
});

export type EventLifecycleTransitionResponse = z.infer<
  typeof EventLifecycleTransitionResponseSchema
>;

export const PublishChecklistDtoSchema = z.strictObject({
  isReadyToPublish: z.boolean(),
  missingChecklistItems: z.array(MissingChecklistItemSchema),
});

export type PublishChecklistDto = z.infer<typeof PublishChecklistDtoSchema>;

export const OrganizerEventListItemSchema = z.strictObject({
  id: z.uuid(),
  slug: KebabSlugSchema,
  title: z.string().min(1),
  discipline: DisciplineSchema,
  status: EventStatusSchema,
  municipality: MadridMunicipalitySchema,
  startsAtUtc: UtcTimestampSchema,
  timezone: EventTimezoneSchema,
  totalCapacityLimit: z.number().int().min(1),
  totalReservedCount: z.number().int().min(0),
  confirmedCount: z.number().int().min(0),
});

export type OrganizerEventListItem = z.infer<typeof OrganizerEventListItemSchema>;

export const OrganizerEventListResponseSchema = z.strictObject({
  items: z.array(OrganizerEventListItemSchema).max(PRO_EVENTS_MAX_PAGE_SIZE),
  pagina: z.number().int().min(1),
  pageSize: z.number().int().min(1).max(PRO_EVENTS_MAX_PAGE_SIZE),
  totalItems: z.number().int().min(0),
  totalPages: z.number().int().min(0),
});

export type OrganizerEventListResponse = z.infer<typeof OrganizerEventListResponseSchema>;

export const OrganizerEventPrivateDetailSchema = z.strictObject({
  id: z.uuid(),
  organizationId: z.uuid(),
  slug: KebabSlugSchema,
  title: z.string().min(1),
  discipline: DisciplineSchema,
  status: EventStatusSchema,
  region: RegionMadridSchema,
  municipality: MadridMunicipalitySchema,
  locationName: z.string().min(1),
  startsAtUtc: UtcTimestampSchema,
  registrationClosesAtUtc: UtcTimestampSchema,
  timezone: EventTimezoneSchema,
  regulationSummary: z.string().nullable(),
  cancellationPolicySummary: z.string().nullable(),
  publicContactEmail: ReservedOrValidEmailSchema.nullable(),
  modalities: z.array(PublicModalityDtoSchema),
  media: z.array(EventMediaDtoSchema),
  privateOps: EventPrivateOpsDtoSchema,
  publishChecklist: PublishChecklistDtoSchema,
});

export type OrganizerEventPrivateDetail = z.infer<typeof OrganizerEventPrivateDetailSchema>;

export const OrganizerEventPreviewSchema = z.strictObject({
  id: z.uuid(),
  slug: KebabSlugSchema,
  title: z.string().min(1),
  discipline: DisciplineSchema,
  status: EventStatusSchema,
  region: RegionMadridSchema,
  municipality: MadridMunicipalitySchema,
  locationName: z.string().min(1),
  startsAtUtc: UtcTimestampSchema,
  registrationClosesAtUtc: UtcTimestampSchema,
  timezone: EventTimezoneSchema,
  regulationSummary: z.string().nullable(),
  cancellationPolicySummary: z.string().nullable(),
  publicContactEmail: ReservedOrValidEmailSchema.nullable(),
  organization: PublicOrganizationDtoSchema,
  modalities: z.array(PublicModalityDtoSchema),
  media: z.array(EventMediaDtoSchema),
  isDraftPreviewBanner: z.boolean(),
  interactiveCtaDisabledInPreview: z.literal(true),
});

export type OrganizerEventPreview = z.infer<typeof OrganizerEventPreviewSchema>;
