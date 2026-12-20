import { z } from "zod";
import {
  CATALOG_SORT_ORDERS,
  CURRENCY_EUR,
  DEFAULT_CATALOG_PAGE,
  DEFAULT_CATALOG_PAGE_SIZE,
  DISCIPLINES,
  EVENT_LEVELS,
  EVENT_MEDIA_MAX_BYTES,
  EVENT_MEDIA_MIME_TYPES,
  EVENT_STATUSES,
  EVENT_TIMEZONE,
  isStrictUtcTimestamp,
  isValidKebabSlug,
  isValidMadridMunicipality,
  MAX_CATALOG_PAGE,
  MAX_CATALOG_PAGE_SIZE,
  parseStrictPositiveInteger,
  REGION_MADRID,
} from "@/modules/catalog/domain/catalog";

export const DisciplineSchema = z.enum(DISCIPLINES);
export const EventLevelSchema = z.enum(EVENT_LEVELS);
export const EventStatusSchema = z.enum(EVENT_STATUSES);
export const EventMediaMimeTypeSchema = z.enum(EVENT_MEDIA_MIME_TYPES);
export const CatalogSortOrderSchema = z.enum(CATALOG_SORT_ORDERS);

export const RegionMadridSchema = z.literal(REGION_MADRID);
export const EventTimezoneSchema = z.literal(EVENT_TIMEZONE);
export const CurrencyEurSchema = z.literal(CURRENCY_EUR);

export const UtcTimestampSchema = z
  .string()
  .refine(isStrictUtcTimestamp, "Timestamp must be valid ISO 8601 UTC ending with 'Z'.");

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
  q: z.string().nullable().optional(),
  disciplina: DisciplineSchema.nullable().optional(),
  municipio: z.string().nullable().optional(),
  fechaDesde: z.string().nullable().optional(),
  fechaHasta: z.string().nullable().optional(),
  distancia: z.string().nullable().optional(),
  distMinKm: z.number().int().nullable().optional(),
  distMaxKm: z.number().int().nullable().optional(),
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

export const PublicCatalogPaginationQuerySchema = z.strictObject({
  pagina: strictPositiveIntField(MAX_CATALOG_PAGE, DEFAULT_CATALOG_PAGE),
  pageSize: strictPositiveIntField(MAX_CATALOG_PAGE_SIZE, DEFAULT_CATALOG_PAGE_SIZE),
});

export type PublicCatalogPaginationQuery = z.infer<typeof PublicCatalogPaginationQuerySchema>;
