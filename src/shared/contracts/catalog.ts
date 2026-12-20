import { z } from "zod";
import {
  CATALOG_DATE_RANGE_INVERTED_ISSUE,
  CATALOG_DISTANCE_BUCKETS,
  CATALOG_DISTANCE_RANGE_INVERTED_ISSUE,
  CATALOG_MAX_DISTANCE_KM,
  CATALOG_MIN_DISTANCE_KM,
  CATALOG_QUERY_MAX_LENGTH,
  CATALOG_SORT_ORDERS,
  CURRENCY_EUR,
  DEFAULT_CATALOG_PAGE,
  DEFAULT_CATALOG_PAGE_SIZE,
  DEFAULT_CATALOG_SORT_ORDER,
  DISCIPLINES,
  EVENT_LEVELS,
  EVENT_MEDIA_MAX_BYTES,
  EVENT_MEDIA_MIME_TYPES,
  EVENT_STATUSES,
  EVENT_TIMEZONE,
  isStrictUtcTimestamp,
  isValidIsoCalendarDate,
  isValidKebabSlug,
  isValidMadridMunicipality,
  MAX_CATALOG_PAGE,
  MAX_CATALOG_PAGE_SIZE,
  MODALITY_AVAILABILITY_STATES,
  normalizeCatalogMunicipality,
  normalizeCatalogSearchQuery,
  parseStrictPositiveInteger,
  PUBLIC_EVENT_DETAIL_STATUSES,
  REGION_MADRID,
  REGISTRATION_BLOCKED_REASONS,
} from "@/modules/catalog/domain/catalog";

export const DisciplineSchema = z.enum(DISCIPLINES);
export const EventLevelSchema = z.enum(EVENT_LEVELS);
export const EventStatusSchema = z.enum(EVENT_STATUSES);
export const PublicEventDetailStatusSchema = z.enum(PUBLIC_EVENT_DETAIL_STATUSES);
export const ModalityAvailabilityStateSchema = z.enum(MODALITY_AVAILABILITY_STATES);
export const RegistrationBlockedReasonSchema = z.enum(REGISTRATION_BLOCKED_REASONS);
export const EventMediaMimeTypeSchema = z.enum(EVENT_MEDIA_MIME_TYPES);
export const CatalogSortOrderSchema = z.enum(CATALOG_SORT_ORDERS);
export const CatalogDistanceBucketSchema = z.enum(CATALOG_DISTANCE_BUCKETS);

export const RegionMadridSchema = z.literal(REGION_MADRID);
export const EventTimezoneSchema = z.literal(EVENT_TIMEZONE);
export const CurrencyEurSchema = z.literal(CURRENCY_EUR);

export const UtcTimestampSchema = z
  .string()
  .refine(isStrictUtcTimestamp, "Timestamp must be valid ISO 8601 UTC ending with 'Z'.");

export const IsoCalendarDateSchema = z
  .string()
  .refine(isValidIsoCalendarDate, "Date must be a valid calendar date in YYYY-MM-DD format.");

export const KebabSlugSchema = z
  .string()
  .min(3)
  .max(100)
  .refine(isValidKebabSlug, "Slug must be lowercase kebab-case.");

export const MadridMunicipalitySchema = z
  .string()
  .min(3)
  .max(60)
  .refine(
    isValidMadridMunicipality,
    "Municipality must belong to the Community of Madrid allowlist.",
  );

export const NonNegativeCentsSchema = z.number().int().min(0);

export const EventMediaDtoSchema = z.strictObject({
  id: z.uuid(),
  sortOrder: z.number().int().min(0),
  storagePath: z.string().min(5).max(300),
  mimeType: EventMediaMimeTypeSchema,
  sizeBytes: z.number().int().min(1).max(EVENT_MEDIA_MAX_BYTES),
  widthPx: z.number().int().min(1),
  heightPx: z.number().int().min(1),
  exifStripped: z.literal(true),
  isDecorative: z.boolean(),
  altText: z.string().max(240),
  rightsOwner: z.string().min(2).max(160),
  provenanceNote: z.string().min(2).max(240),
});

export type EventMediaDto = z.infer<typeof EventMediaDtoSchema>;

export const PublicEventSummarySchema = z.strictObject({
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
  minTotalCents: NonNegativeCentsSchema,
  currency: CurrencyEurSchema,
  minDistanceMeters: z.number().int().min(1),
  maxDistanceMeters: z.number().int().min(1),
  levels: z.array(EventLevelSchema),
  totalRemainingSpots: z.number().int().min(0),
  thumbnailMedia: EventMediaDtoSchema.nullable().optional(),
  organizationDisplayName: z.string().min(1),
  isFavourite: z.boolean(),
});

export type PublicEventSummary = z.infer<typeof PublicEventSummarySchema>;

export const CatalogAppliedFiltersSchema = z.strictObject({
  q: z.string().max(CATALOG_QUERY_MAX_LENGTH).nullable().optional(),
  disciplina: DisciplineSchema.nullable().optional(),
  municipio: MadridMunicipalitySchema.nullable().optional(),
  fechaDesde: IsoCalendarDateSchema.nullable().optional(),
  fechaHasta: IsoCalendarDateSchema.nullable().optional(),
  distancia: CatalogDistanceBucketSchema.nullable().optional(),
  distMinKm: z
    .number()
    .int()
    .min(CATALOG_MIN_DISTANCE_KM)
    .max(CATALOG_MAX_DISTANCE_KM)
    .nullable()
    .optional(),
  distMaxKm: z
    .number()
    .int()
    .min(CATALOG_MIN_DISTANCE_KM)
    .max(CATALOG_MAX_DISTANCE_KM)
    .nullable()
    .optional(),
  nivel: EventLevelSchema.nullable().optional(),
  orden: CatalogSortOrderSchema,
});

export type CatalogAppliedFilters = z.infer<typeof CatalogAppliedFiltersSchema>;

export const PublicCatalogSearchResponseSchema = z.strictObject({
  items: z.array(PublicEventSummarySchema).max(MAX_CATALOG_PAGE_SIZE),
  pagina: z.number().int().min(1),
  pageSize: z.number().int().min(1).max(MAX_CATALOG_PAGE_SIZE),
  totalItems: z.number().int().min(0),
  totalPages: z.number().int().min(0),
  appliedFilters: CatalogAppliedFiltersSchema,
});

export type PublicCatalogSearchResponse = z.infer<typeof PublicCatalogSearchResponseSchema>;

function strictPositiveIntField(max: number, defaultValue: number) {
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

function optionalStrictPositiveIntField(min: number, max: number) {
  return z
    .unknown()
    .optional()
    .transform((value, ctx) => {
      if (value === undefined) {
        return null;
      }
      const parsed = parseStrictPositiveInteger(value);
      if (parsed === null || parsed < min || parsed > max) {
        ctx.addIssue({
          code: "custom",
          message: `Expected an integer between ${min} and ${max}.`,
        });
        return z.NEVER;
      }
      return parsed;
    });
}

const OptionalCatalogQueryTextSchema = z
  .unknown()
  .optional()
  .transform((value, ctx) => {
    if (value === undefined) {
      return null;
    }
    if (typeof value !== "string") {
      ctx.addIssue({ code: "custom", message: "Expected search query string." });
      return z.NEVER;
    }
    const normalized = normalizeCatalogSearchQuery(value);
    if (!normalized.ok) {
      ctx.addIssue({ code: "custom", message: "Invalid search query." });
      return z.NEVER;
    }
    return normalized.value;
  });

const OptionalCatalogMunicipalitySchema = z
  .unknown()
  .optional()
  .transform((value, ctx) => {
    if (value === undefined) {
      return null;
    }
    if (typeof value !== "string") {
      ctx.addIssue({ code: "custom", message: "Expected municipality string." });
      return z.NEVER;
    }
    const canonical = normalizeCatalogMunicipality(value);
    if (canonical === null) {
      ctx.addIssue({
        code: "custom",
        message: "Municipality must belong to the Community of Madrid allowlist.",
      });
      return z.NEVER;
    }
    return canonical;
  });

const OptionalCatalogDateSchema = z
  .unknown()
  .optional()
  .transform((value, ctx) => {
    if (value === undefined) {
      return null;
    }
    if (typeof value !== "string" || !isValidIsoCalendarDate(value)) {
      ctx.addIssue({
        code: "custom",
        message: "Date must be a valid calendar date in YYYY-MM-DD format.",
      });
      return z.NEVER;
    }
    return value;
  });

function optionalEnumField<TOutput extends string>(schema: z.ZodType<TOutput>) {
  return z
    .unknown()
    .optional()
    .transform((value, ctx): TOutput | null => {
      if (value === undefined) {
        return null;
      }
      const parsed = schema.safeParse(value);
      if (!parsed.success) {
        ctx.addIssue({ code: "custom", message: "Value is not allowed." });
        return z.NEVER;
      }
      return parsed.data;
    });
}

const CatalogSortOrderQueryField = z
  .unknown()
  .optional()
  .transform((value, ctx) => {
    if (value === undefined) {
      return DEFAULT_CATALOG_SORT_ORDER;
    }
    const parsed = CatalogSortOrderSchema.safeParse(value);
    if (!parsed.success) {
      ctx.addIssue({ code: "custom", message: "Sort order is not allowed." });
      return z.NEVER;
    }
    return parsed.data;
  });

export const PublicCatalogSearchQuerySchema = z
  .strictObject({
    q: OptionalCatalogQueryTextSchema,
    disciplina: optionalEnumField(DisciplineSchema),
    municipio: OptionalCatalogMunicipalitySchema,
    fechaDesde: OptionalCatalogDateSchema,
    fechaHasta: OptionalCatalogDateSchema,
    distancia: optionalEnumField(CatalogDistanceBucketSchema),
    distMinKm: optionalStrictPositiveIntField(CATALOG_MIN_DISTANCE_KM, CATALOG_MAX_DISTANCE_KM),
    distMaxKm: optionalStrictPositiveIntField(CATALOG_MIN_DISTANCE_KM, CATALOG_MAX_DISTANCE_KM),
    nivel: optionalEnumField(EventLevelSchema),
    orden: CatalogSortOrderQueryField,
    pagina: strictPositiveIntField(MAX_CATALOG_PAGE, DEFAULT_CATALOG_PAGE),
    pageSize: strictPositiveIntField(MAX_CATALOG_PAGE_SIZE, DEFAULT_CATALOG_PAGE_SIZE),
  })
  .superRefine((data, ctx) => {
    if (data.fechaDesde !== null && data.fechaHasta !== null && data.fechaDesde > data.fechaHasta) {
      ctx.addIssue({
        code: "custom",
        path: ["fechaHasta"],
        message: CATALOG_DATE_RANGE_INVERTED_ISSUE,
      });
    }
    if (data.distMinKm !== null && data.distMaxKm !== null && data.distMinKm > data.distMaxKm) {
      ctx.addIssue({
        code: "custom",
        path: ["distMaxKm"],
        message: CATALOG_DISTANCE_RANGE_INVERTED_ISSUE,
      });
    }
  });

export type PublicCatalogSearchQuery = z.infer<typeof PublicCatalogSearchQuerySchema>;

export const PublicCatalogPaginationQuerySchema = z.strictObject({
  pagina: strictPositiveIntField(MAX_CATALOG_PAGE, DEFAULT_CATALOG_PAGE),
  pageSize: strictPositiveIntField(MAX_CATALOG_PAGE_SIZE, DEFAULT_CATALOG_PAGE_SIZE),
});

export type PublicCatalogPaginationQuery = z.infer<typeof PublicCatalogPaginationQuerySchema>;

export const EventSlugPathParamSchema = KebabSlugSchema;

export const ReservedOrValidEmailSchema = z.string().trim().min(3).max(254).pipe(z.email());

export const PublicPriceTierDtoSchema = z.strictObject({
  id: z.uuid(),
  label: z.string().min(1),
  amountCents: NonNegativeCentsSchema,
  managementFeeCents: NonNegativeCentsSchema,
  totalCents: NonNegativeCentsSchema,
  currency: CurrencyEurSchema,
  validFromUtc: UtcTimestampSchema,
  validUntilUtc: UtcTimestampSchema,
  maxQuantity: z.number().int().min(1),
  isCurrentlyActive: z.boolean(),
});

export type PublicPriceTierDto = z.infer<typeof PublicPriceTierDtoSchema>;

export const PublicModalityDtoSchema = z.strictObject({
  id: z.uuid(),
  name: z.string().min(1),
  distanceMeters: z.number().int().min(1),
  elevationGainMeters: z.number().int().min(0),
  level: EventLevelSchema,
  timeLimitMinutes: z.number().int().min(1),
  capacityLimit: z.number().int().min(1),
  reservedCount: z.number().int().min(0),
  remainingSpots: z.number().int().min(0),
  availabilityState: ModalityAvailabilityStateSchema,
  activePriceTier: PublicPriceTierDtoSchema.nullable(),
  priceTiers: z.array(PublicPriceTierDtoSchema).min(1),
});

export type PublicModalityDto = z.infer<typeof PublicModalityDtoSchema>;

export const PublicOrganizationDtoSchema = z.strictObject({
  id: z.uuid(),
  slug: KebabSlugSchema,
  displayName: z.string().min(1),
  municipality: MadridMunicipalitySchema,
});

export type PublicOrganizationDto = z.infer<typeof PublicOrganizationDtoSchema>;

export const PublicEventDetailSchema = z.strictObject({
  id: z.uuid(),
  slug: KebabSlugSchema,
  title: z.string().min(1),
  discipline: DisciplineSchema,
  status: PublicEventDetailStatusSchema,
  region: RegionMadridSchema,
  municipality: MadridMunicipalitySchema,
  locationName: z.string().min(1),
  startsAtUtc: UtcTimestampSchema,
  registrationClosesAtUtc: UtcTimestampSchema,
  timezone: EventTimezoneSchema,
  regulationSummary: z.string(),
  cancellationPolicySummary: z.string(),
  publicContactEmail: ReservedOrValidEmailSchema,
  organization: PublicOrganizationDtoSchema,
  modalities: z.array(PublicModalityDtoSchema).min(1),
  media: z.array(EventMediaDtoSchema),
  canRegister: z.boolean(),
  registrationBlockedReason: RegistrationBlockedReasonSchema.nullable(),
  isFavourite: z.boolean(),
});

export type PublicEventDetail = z.infer<typeof PublicEventDetailSchema>;

export const FavouriteListQuerySchema = PublicCatalogPaginationQuerySchema;

export type FavouriteListQuery = z.infer<typeof FavouriteListQuerySchema>;

export const FavouriteEventIdPathParamSchema = z
  .string()
  .pipe(z.uuid())
  .transform((value) => value.toLowerCase());

export type FavouriteEventIdPathParam = z.infer<typeof FavouriteEventIdPathParamSchema>;

export const FavouriteListResponseSchema = z.strictObject({
  items: z.array(PublicEventSummarySchema).max(MAX_CATALOG_PAGE_SIZE),
  pagina: z.number().int().min(1),
  pageSize: z.number().int().min(1).max(MAX_CATALOG_PAGE_SIZE),
  totalItems: z.number().int().min(0),
  totalPages: z.number().int().min(0),
});

export type FavouriteListResponse = z.infer<typeof FavouriteListResponseSchema>;

export const FavouriteToggleResponseSchema = z.strictObject({
  eventId: z.uuid(),
  isFavourite: z.boolean(),
});

export type FavouriteToggleResponse = z.infer<typeof FavouriteToggleResponseSchema>;
