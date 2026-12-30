import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { assertNoBannedMockData } from "../../data/fixtures/schema";
import { GET } from "@/app/api/v1/catalog/events/route";
import { GET as GET_EVENT_DETAIL } from "@/app/api/v1/catalog/events/[eventSlug]/route";
import { GET as GET_FAVOURITES } from "@/app/api/v1/catalog/favourites/route";
import {
  DELETE as DELETE_FAVOURITE,
  PUT as PUT_FAVOURITE,
} from "@/app/api/v1/catalog/favourites/[eventId]/route";
import {
  addFavourite,
  assertAthleteReadRateLimit,
  assertAthleteWriteRateLimit,
  buildDefaultAppliedFilters,
  CATALOG_RATE_LIMIT_POLICIES,
  CatalogDomainError,
  catalogEventNotFoundError,
  catalogRateLimitExceededError,
  catalogValidationError,
  computePaginationOffset,
  computeTotalPages,
  createPgCatalogRepository,
  escapeSqlLikePattern,
  evaluateEventRegistrationAvailability,
  executeAddFavouriteRoute,
  executeCatalogEventDetailRoute,
  executeCatalogSearchRoute,
  executeListFavouritesRoute,
  executeRemoveFavouriteRoute,
  extractCatalogPaginationQuery,
  extractCatalogSearchQuery,
  extractFavouriteListQuery,
  getDefaultCatalogRateLimiter,
  getDistanceBucketBoundsMeters,
  getMadridDateUpperBoundUtc,
  getPublicEventDetail,
  getPublicEventDetailById,
  isEventEligibleForPublicCatalog,
  isPriceTierActiveAt,
  isStrictUtcTimestamp,
  isValidIsoCalendarDate,
  isValidKebabSlug,
  isValidMadridMunicipality,
  listMyFavourites,
  MADRID_MUNICIPALITIES_NORMALIZED,
  madridLocalDateStartToUtcIso,
  normalizeCatalogMunicipality,
  normalizeCatalogSearchQuery,
  normalizeCatalogText,
  parseStrictPositiveInteger,
  removeFavourite,
  resetCatalogRateLimiterForTests,
  resolveModalityAvailabilityState,
  searchPublishedEvents,
  sortUniqueEventLevels,
  type CatalogRepository,
  type CatalogSearchFilters,
} from "@/modules/catalog";
import {
  buildAuthenticatedActorContext,
  createAnonymousActorContext,
  createInMemoryRateLimiter,
} from "@/modules/identity";
import {
  FavouriteEventIdPathParamSchema,
  FavouriteListQuerySchema,
  FavouriteListResponseSchema,
  FavouriteToggleResponseSchema,
  PublicCatalogPaginationQuerySchema,
  PublicCatalogSearchQuerySchema,
  PublicCatalogSearchResponseSchema,
  PublicEventDetailSchema,
  PublicEventSummarySchema,
  type PublicEventDetail,
  type PublicEventSummary,
} from "@/shared/contracts/catalog";
import { OakHttpError } from "@/shared/contracts/http-errors";
import type { DbExecutor, DbTransaction } from "@/shared/infrastructure/db";

const FIXED_NOW = new Date("2026-12-20T12:00:00.000Z");

const EMPTY_FILTERS: CatalogSearchFilters = {
  q: null,
  disciplina: null,
  municipio: null,
  fechaDesde: null,
  fechaHasta: null,
  distancia: null,
  distMinKm: null,
  distMaxKm: null,
  nivel: null,
};

const SAMPLE_MEDIA = {
  id: "a1000000-0000-4000-8000-000000000001",
  sortOrder: 0,
  storagePath: "events/trail-puentes-viejas/portada.webp",
  mimeType: "image/webp" as const,
  sizeBytes: 124_000,
  widthPx: 1200,
  heightPx: 800,
  exifStripped: true as const,
  isDecorative: false,
  altText: "Corredores ascendiendo por pista de montaña en Lozoya",
  rightsOwner: "Club Deportivo Senderos del Lozoya",
  provenanceNote: "Imagen sintética de catálogo P3-001",
};

const SAMPLE_EVENT: PublicEventSummary = {
  id: "40000000-0000-4000-8000-000000000001",
  slug: "trail-puentes-viejas-lozoya",
  title: "Trail Puentes Viejas",
  discipline: "trail",
  status: "PUBLISHED",
  region: "Comunidad de Madrid",
  municipality: "Buitrago del Lozoya",
  locationName: "Área recreativa de Puentes Viejas",
  startsAtUtc: "2027-04-18T07:30:00Z",
  registrationClosesAtUtc: "2027-04-15T21:59:59Z",
  timezone: "Europe/Madrid",
  minTotalCents: 2350,
  currency: "EUR",
  minDistanceMeters: 14000,
  maxDistanceMeters: 28000,
  levels: ["MEDIO", "AVANZADO"],
  totalRemainingSpots: 191,
  thumbnailMedia: null,
  organizationDisplayName: "Club Deportivo Senderos del Lozoya",
  isFavourite: false,
};

const SAMPLE_DETAIL: PublicEventDetail = {
  id: "40000000-0000-4000-8000-000000000001",
  slug: "trail-puentes-viejas-lozoya",
  title: "Trail Puentes Viejas",
  discipline: "trail",
  status: "PUBLISHED",
  region: "Comunidad de Madrid",
  municipality: "Buitrago del Lozoya",
  locationName: "Área recreativa de Puentes Viejas",
  startsAtUtc: "2027-04-18T07:30:00Z",
  registrationClosesAtUtc: "2027-04-15T21:59:59Z",
  timezone: "Europe/Madrid",
  regulationSummary: "Material obligatorio sintético.",
  cancellationPolicySummary: "Devolución sintética hasta 14 días antes.",
  publicContactEmail: "puentes-viejas@oak-demo.invalid",
  organization: {
    id: "10000000-0000-4000-8000-000000000001",
    slug: "club-senderos-del-lozoya",
    displayName: "Club Deportivo Senderos del Lozoya",
    municipality: "Buitrago del Lozoya",
  },
  modalities: [
    {
      id: "50000000-0000-4000-8000-000000000001",
      name: "Trail Corto 14K",
      distanceMeters: 14000,
      elevationGainMeters: 420,
      level: "MEDIO",
      timeLimitMinutes: 180,
      capacityLimit: 180,
      reservedCount: 64,
      remainingSpots: 116,
      availabilityState: "AVAILABLE",
      activePriceTier: {
        id: "60000000-0000-4000-8000-000000000001",
        label: "General",
        amountCents: 2200,
        managementFeeCents: 150,
        totalCents: 2350,
        currency: "EUR",
        validFromUtc: "2026-11-01T00:00:00Z",
        validUntilUtc: "2027-04-15T21:59:59Z",
        maxQuantity: 180,
        isCurrentlyActive: true,
      },
      priceTiers: [
        {
          id: "60000000-0000-4000-8000-000000000001",
          label: "General",
          amountCents: 2200,
          managementFeeCents: 150,
          totalCents: 2350,
          currency: "EUR",
          validFromUtc: "2026-11-01T00:00:00Z",
          validUntilUtc: "2027-04-15T21:59:59Z",
          maxQuantity: 180,
          isCurrentlyActive: true,
        },
      ],
    },
  ],
  media: [SAMPLE_MEDIA],
  canRegister: true,
  registrationBlockedReason: null,
  isFavourite: false,
};

function createFakeRepo(
  items: readonly PublicEventSummary[] = [SAMPLE_EVENT],
  totalItems: number = items.length,
  detail: PublicEventDetail | null = SAMPLE_DETAIL,
  options?: {
    readonly addResult?: { readonly eventEligible: boolean; readonly created: boolean };
    readonly removeResult?: { readonly removed: boolean };
  },
): CatalogRepository & { calls: unknown[] } {
  const calls: unknown[] = [];
  return {
    calls,
    async listPublishedEvents(input) {
      calls.push(input);
      return { items, totalItems };
    },
    async getPublicEventDetailBySlug(input) {
      calls.push(input);
      return detail;
    },
    async getPublicEventDetailById(input) {
      calls.push(input);
      return detail;
    },
    async listMyFavourites(input) {
      calls.push(input);
      return { items, totalItems };
    },
    async addFavourite(input) {
      calls.push(input);
      return options?.addResult ?? { eventEligible: true, created: true };
    },
    async removeFavourite(input) {
      calls.push(input);
      return options?.removeResult ?? { removed: true };
    },
  };
}

function createFakeDbExecutor(options: {
  readonly countRows: Array<{ total_items: number | string }>;
  readonly listRows: Array<Record<string, unknown>>;
}): { executor: DbExecutor; queries: Array<{ sql: string; params: readonly unknown[] }> } {
  const queries: Array<{ sql: string; params: readonly unknown[] }> = [];
  const fakeTx: DbTransaction = {
    async query(sql: string, params: readonly unknown[] = []) {
      queries.push({ sql, params });
      if (sql.includes("COUNT(*)")) {
        return { rows: options.countRows as never[], rowCount: options.countRows.length };
      }
      return { rows: options.listRows as never[], rowCount: options.listRows.length };
    },
  };
  const executor: DbExecutor = {
    driver: "pg",
    async query(sql: string, params: readonly unknown[] = []) {
      return fakeTx.query(sql, params);
    },
    async transaction<T>(fn: (tx: DbTransaction) => Promise<T>): Promise<T> {
      return fn(fakeTx);
    },
    async close(): Promise<void> {
      return undefined;
    },
  };
  return { executor, queries };
}

beforeEach(() => {
  resetCatalogRateLimiterForTests();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("P3-001 Catalog domain (pure TypeScript)", () => {
  it("matches the 55 Madrid municipalities frozen in oak-api.v1.json 1:1", () => {
    const raw = fs.readFileSync(
      path.resolve(process.cwd(), "docs/architecture/contracts/oak-api.v1.json"),
      "utf8",
    );
    const parsed = JSON.parse(raw) as {
      components: {
        schemas: {
          MadridMunicipality: { "x-oak-allowlist-normalized": string[] };
        };
      };
    };
    const contractList = parsed.components.schemas.MadridMunicipality["x-oak-allowlist-normalized"];
    expect(MADRID_MUNICIPALITIES_NORMALIZED).toHaveLength(55);
    expect([...MADRID_MUNICIPALITIES_NORMALIZED]).toEqual(contractList);
  });

  it("normalizes text and validates municipalities, UTC timestamps and kebab slugs", () => {
    expect(normalizeCatalogText("  Alcalá de Henáres ")).toBe("alcala de henares");
    expect(isValidMadridMunicipality("San Sebastián de los Reyes")).toBe(true);
    expect(isValidMadridMunicipality("Segovia")).toBe(false);
    expect(isValidMadridMunicipality("ab")).toBe(false);
    expect(isValidMadridMunicipality("a".repeat(61))).toBe(false);

    expect(isStrictUtcTimestamp("2027-04-18T07:30:00Z")).toBe(true);
    expect(isStrictUtcTimestamp("2027-04-18T07:30:00.123Z")).toBe(true);
    expect(isStrictUtcTimestamp("2027-04-18T07:30:00+02:00")).toBe(false);
    expect(isStrictUtcTimestamp("2027-13-01T00:00:00Z")).toBe(false);
    expect(isStrictUtcTimestamp("2027-02-30T10:00:00Z")).toBe(false);

    expect(isValidKebabSlug("trail-puentes-viejas-lozoya")).toBe(true);
    expect(isValidKebabSlug("ab")).toBe(false);
    expect(isValidKebabSlug("Trail-Bad")).toBe(false);
    expect(isValidKebabSlug("bad--slug")).toBe(false);
    expect(isValidKebabSlug("a".repeat(101))).toBe(false);
  });

  it("parses strict positive integers without JS coercion quirks", () => {
    expect(parseStrictPositiveInteger(1)).toBe(1);
    expect(parseStrictPositiveInteger("24")).toBe(24);
    expect(parseStrictPositiveInteger(0)).toBeNull();
    expect(parseStrictPositiveInteger(1.5)).toBeNull();
    expect(parseStrictPositiveInteger(null)).toBeNull();
    expect(parseStrictPositiveInteger("")).toBeNull();
    expect(parseStrictPositiveInteger("0")).toBeNull();
    expect(parseStrictPositiveInteger("-2")).toBeNull();
    expect(parseStrictPositiveInteger("1e2")).toBeNull();
    expect(parseStrictPositiveInteger(" 12 ")).toBeNull();
    expect(parseStrictPositiveInteger("99999999999999999999")).toBeNull();
  });

  it("sorts unique event levels deterministically and computes pagination math", () => {
    expect(sortUniqueEventLevels(["AVANZADO", "INICIACION", "MEDIO", "AVANZADO"])).toEqual([
      "INICIACION",
      "MEDIO",
      "AVANZADO",
    ]);
    expect(sortUniqueEventLevels(["UNKNOWN" as "MEDIO", "INICIACION"])).toEqual([
      "INICIACION",
      "UNKNOWN",
    ]);
    expect(computeTotalPages(0, 12)).toBe(0);
    expect(computeTotalPages(10, 0)).toBe(0);
    expect(computeTotalPages(12, 12)).toBe(1);
    expect(computeTotalPages(13, 12)).toBe(2);
    expect(computePaginationOffset(1, 12)).toBe(0);
    expect(computePaginationOffset(3, 12)).toBe(24);
  });

  it("checks public catalog eligibility and builds default appliedFilters", () => {
    expect(
      isEventEligibleForPublicCatalog(
        {
          status: "PUBLISHED",
          registrationClosesAtUtc: "2027-04-15T21:59:59Z",
          organizationStatus: "ACTIVE",
        },
        FIXED_NOW,
      ),
    ).toBe(true);
    expect(
      isEventEligibleForPublicCatalog(
        {
          status: "DRAFT",
          registrationClosesAtUtc: "2027-04-15T21:59:59Z",
          organizationStatus: "ACTIVE",
        },
        FIXED_NOW,
      ),
    ).toBe(false);
    expect(
      isEventEligibleForPublicCatalog(
        {
          status: "PUBLISHED",
          registrationClosesAtUtc: "2027-04-15T21:59:59Z",
          organizationStatus: "SUSPENDED",
        },
        FIXED_NOW,
      ),
    ).toBe(false);
    expect(
      isEventEligibleForPublicCatalog(
        {
          status: "PUBLISHED",
          registrationClosesAtUtc: "not-a-timestamp",
          organizationStatus: "ACTIVE",
        },
        FIXED_NOW,
      ),
    ).toBe(false);
    expect(
      isEventEligibleForPublicCatalog(
        {
          status: "PUBLISHED",
          registrationClosesAtUtc: "2026-12-20T12:00:00Z",
          organizationStatus: "ACTIVE",
        },
        FIXED_NOW,
      ),
    ).toBe(false);

    expect(buildDefaultAppliedFilters()).toEqual({
      q: null,
      disciplina: null,
      municipio: null,
      fechaDesde: null,
      fechaHasta: null,
      distancia: null,
      distMinKm: null,
      distMaxKm: null,
      nivel: null,
      orden: "fecha_asc",
    });

    const valErr = catalogValidationError([
      {
        field: "pageSize",
        code: "INVALID_PAGE_SIZE",
        messageKey: "oak.errors.fields.invalidPageSize",
        userMessageEs: "Tamaño inválido.",
      },
    ]);
    expect(valErr).toBeInstanceOf(CatalogDomainError);
    expect(valErr.httpStatus).toBe(422);
    expect(catalogRateLimitExceededError(0).retryAfterSeconds).toBe(1);
    expect(catalogRateLimitExceededError(12.2).retryAfterSeconds).toBe(13);
  });
});

describe("P3-001 Catalog Zod contracts", () => {
  it("accepts valid PublicEventSummary and PublicCatalogSearchResponse payloads", () => {
    expect(PublicEventSummarySchema.parse(SAMPLE_EVENT)).toEqual(SAMPLE_EVENT);
    expect(
      PublicEventSummarySchema.parse({ ...SAMPLE_EVENT, thumbnailMedia: SAMPLE_MEDIA }),
    ).toMatchObject({ thumbnailMedia: SAMPLE_MEDIA });

    const { thumbnailMedia: _omitted, ...withoutThumbnail } = SAMPLE_EVENT;
    expect(PublicEventSummarySchema.parse(withoutThumbnail)).toEqual(withoutThumbnail);

    const response = PublicCatalogSearchResponseSchema.parse({
      items: [SAMPLE_EVENT],
      pagina: 1,
      pageSize: 12,
      totalItems: 1,
      totalPages: 1,
      appliedFilters: buildDefaultAppliedFilters(),
    });
    expect(response.totalPages).toBe(1);
    assertNoBannedMockData(response);
  });

  it("rejects EventPrivateOps, PII and extra fields strictly", () => {
    for (const forbidden of [
      { internalNotes: "secret" },
      { privateOpsContactEmail: "ops@oak-demo.invalid" },
      { privateOpsPhone: "+34000000001" },
      { commercialNotes: "margin" },
      { publicContactEmail: "pub@oak-demo.invalid" },
      { documentNumber: "blocked" },
    ]) {
      expect(() => PublicEventSummarySchema.parse({ ...SAMPLE_EVENT, ...forbidden })).toThrow();
    }

    expect(() =>
      PublicCatalogSearchResponseSchema.parse({
        items: Array.from({ length: 25 }, () => SAMPLE_EVENT),
        pagina: 1,
        pageSize: 24,
        totalItems: 25,
        totalPages: 2,
        appliedFilters: buildDefaultAppliedFilters(),
      }),
    ).toThrow();
  });

  it("validates pagination bounds strictly", () => {
    expect(PublicCatalogPaginationQuerySchema.parse({})).toEqual({ pagina: 1, pageSize: 12 });
    expect(PublicCatalogPaginationQuerySchema.parse({ pagina: "2", pageSize: "24" })).toEqual({
      pagina: 2,
      pageSize: 24,
    });
    expect(() => PublicCatalogPaginationQuerySchema.parse({ pageSize: "25" })).toThrow();
    expect(() => PublicCatalogPaginationQuerySchema.parse({ pageSize: "0" })).toThrow();
    expect(() => PublicCatalogPaginationQuerySchema.parse({ pagina: "0" })).toThrow();
    expect(() => PublicCatalogPaginationQuerySchema.parse({ pagina: "-1" })).toThrow();
    expect(() => PublicCatalogPaginationQuerySchema.parse({ pagina: "1.5" })).toThrow();
    expect(() => PublicCatalogPaginationQuerySchema.parse({ pagina: "1000001" })).toThrow();
    expect(() => PublicCatalogPaginationQuerySchema.parse({ extra: "1" })).toThrow();
  });
});

describe("P3-001 Catalog application use case & repository mapper", () => {
  it("lists published events with anonymous and authenticated actors and enforces schema integrity", async () => {
    vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    const repo = createFakeRepo([SAMPLE_EVENT], 25);
    const rateLimiter = createInMemoryRateLimiter();

    const anonResult = await searchPublishedEvents(
      { pagina: "2", pageSize: "12" },
      {
        actor: createAnonymousActorContext(),
        catalogRepository: repo,
        rateLimiter,
        clientIp: "198.51.100.1",
        correlationId: "a0000000-0000-4000-8000-000000000010",
        nowUtc: FIXED_NOW,
      },
    );
    expect(anonResult.pagina).toBe(2);
    expect(anonResult.totalPages).toBe(3);
    expect(repo.calls[0]).toEqual({
      actor: { role: "ANONYMOUS", userId: null },
      referenceNowUtc: FIXED_NOW,
      filters: EMPTY_FILTERS,
      sort: "fecha_asc",
      limit: 12,
      offset: 12,
    });

    const authActor = buildAuthenticatedActorContext({
      userId: "20000000-0000-4000-8000-000000000001",
      platformRole: "ATHLETE",
      mfaVerified: false,
      lastAuthAtUtc: FIXED_NOW.toISOString(),
      activeOrganizations: [],
      nowUtc: FIXED_NOW,
    });

    await searchPublishedEvents(
      {},
      {
        actor: authActor,
        catalogRepository: repo,
        rateLimiter,
        clientIp: "198.51.100.2",
        correlationId: "a0000000-0000-4000-8000-000000000011",
        nowUtc: FIXED_NOW,
        enforceRateLimit: false,
      },
    );
    expect(repo.calls[1]).toEqual({
      actor: { role: "AUTHENTICATED", userId: "20000000-0000-4000-8000-000000000001" },
      referenceNowUtc: FIXED_NOW,
      filters: EMPTY_FILTERS,
      sort: "fecha_asc",
      limit: 12,
      offset: 0,
    });
  });

  it("maps validation errors with accessible es-ES fieldErrors and rejects leaked private ops", async () => {
    const repo = createFakeRepo();
    const rateLimiter = createInMemoryRateLimiter();

    await expect(
      searchPublishedEvents(
        { pagina: "0", pageSize: "25", unexpectedA: "x", unexpectedB: "y" },
        {
          actor: createAnonymousActorContext(),
          catalogRepository: repo,
          rateLimiter,
          clientIp: "198.51.100.3",
          correlationId: "a0000000-0000-4000-8000-000000000012",
          nowUtc: FIXED_NOW,
        },
      ),
    ).rejects.toMatchObject({
      httpStatus: 422,
      code: "VALIDATION_ERROR",
      fieldErrors: expect.arrayContaining([
        expect.objectContaining({ field: "pagina", code: "INVALID_PAGE" }),
        expect.objectContaining({ field: "pageSize", code: "INVALID_PAGE_SIZE" }),
        expect.objectContaining({ field: "query", code: "INVALID_FIELD" }),
      ]),
    });

    const leakyRepo = createFakeRepo([
      { ...SAMPLE_EVENT, internalNotes: "must-never-leak" } as PublicEventSummary,
    ]);
    await expect(
      searchPublishedEvents(
        {},
        {
          actor: createAnonymousActorContext(),
          catalogRepository: leakyRepo,
          rateLimiter,
          clientIp: "198.51.100.4",
          correlationId: "a0000000-0000-4000-8000-000000000013",
          nowUtc: FIXED_NOW,
        },
      ),
    ).rejects.toThrow();
  });

  it("enforces sustained 60/min and burst 120/5min catalog rate limits", async () => {
    vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    let clockMs = 1_000_000;
    const rateLimiter = createInMemoryRateLimiter({ now: () => clockMs });
    const repo = createFakeRepo();
    expect(CATALOG_RATE_LIMIT_POLICIES.PUBLIC_SEARCH_SUSTAINED.maxRequests).toBe(60);
    expect(CATALOG_RATE_LIMIT_POLICIES.PUBLIC_SEARCH_BURST.maxRequests).toBe(120);

    for (let i = 0; i < 60; i += 1) {
      await searchPublishedEvents(
        {},
        {
          actor: createAnonymousActorContext(),
          catalogRepository: repo,
          rateLimiter,
          clientIp: "203.0.113.9",
          correlationId: "a0000000-0000-4000-8000-000000000015",
          nowUtc: FIXED_NOW,
        },
      );
    }

    await expect(
      searchPublishedEvents(
        {},
        {
          actor: createAnonymousActorContext(),
          catalogRepository: repo,
          rateLimiter,
          clientIp: "203.0.113.9",
          correlationId: "a0000000-0000-4000-8000-000000000015",
          nowUtc: FIXED_NOW,
        },
      ),
    ).rejects.toMatchObject({ httpStatus: 429, code: "TOO_MANY_REQUESTS" });

    clockMs += 61_000;
    for (let i = 0; i < 60; i += 1) {
      await searchPublishedEvents(
        {},
        {
          actor: createAnonymousActorContext(),
          catalogRepository: repo,
          rateLimiter,
          clientIp: "203.0.113.9",
          correlationId: "a0000000-0000-4000-8000-000000000016",
          nowUtc: FIXED_NOW,
        },
      );
    }

    clockMs += 61_000;
    await expect(
      searchPublishedEvents(
        {},
        {
          actor: createAnonymousActorContext(),
          catalogRepository: repo,
          rateLimiter,
          clientIp: "203.0.113.9",
          correlationId: "a0000000-0000-4000-8000-000000000017",
          nowUtc: FIXED_NOW,
        },
      ),
    ).rejects.toMatchObject({ httpStatus: 429, code: "TOO_MANY_REQUESTS" });
    expect(getDefaultCatalogRateLimiter()).toBeDefined();
  });

  it("maps anonymous and authenticated SQL queries via withRlsContext without touching event_private_ops", async () => {
    const baseRow = {
      id: SAMPLE_EVENT.id,
      slug: SAMPLE_EVENT.slug,
      title: SAMPLE_EVENT.title,
      discipline: SAMPLE_EVENT.discipline,
      status: SAMPLE_EVENT.status,
      region: SAMPLE_EVENT.region,
      municipality: SAMPLE_EVENT.municipality,
      location_name: SAMPLE_EVENT.locationName,
      starts_at_utc: new Date(SAMPLE_EVENT.startsAtUtc),
      registration_closes_at_utc: SAMPLE_EVENT.registrationClosesAtUtc,
      timezone: SAMPLE_EVENT.timezone,
      min_total_cents: "2350",
      currency: "EUR",
      min_distance_meters: "14000",
      max_distance_meters: 28000,
      levels: ["AVANZADO", "MEDIO"],
      total_remaining_spots: "191",
      organization_display_name: SAMPLE_EVENT.organizationDisplayName,
      is_favourite: false,
      tm_id: SAMPLE_MEDIA.id,
      tm_sort_order: "0",
      tm_storage_path: SAMPLE_MEDIA.storagePath,
      tm_mime_type: SAMPLE_MEDIA.mimeType,
      tm_size_bytes: String(SAMPLE_MEDIA.sizeBytes),
      tm_width_px: String(SAMPLE_MEDIA.widthPx),
      tm_height_px: String(SAMPLE_MEDIA.heightPx),
      tm_exif_stripped: true,
      tm_is_decorative: false,
      tm_alt_text: SAMPLE_MEDIA.altText,
      tm_rights_owner: SAMPLE_MEDIA.rightsOwner,
      tm_provenance_note: SAMPLE_MEDIA.provenanceNote,
    };

    const anonDb = createFakeDbExecutor({ countRows: [], listRows: [baseRow] });
    const anonRepo = createPgCatalogRepository(anonDb.executor);
    const anonPage = await anonRepo.listPublishedEvents({
      actor: { role: "ANONYMOUS", userId: null },
      referenceNowUtc: FIXED_NOW,
      filters: EMPTY_FILTERS,
      sort: "fecha_asc",
      limit: 12,
      offset: 0,
    });
    expect(anonPage.totalItems).toBe(0);
    expect(anonPage.items[0]?.thumbnailMedia).toEqual(SAMPLE_MEDIA);
    expect(anonPage.items[0]?.levels).toEqual(["MEDIO", "AVANZADO"]);
    const anonSql = anonDb.queries.map((q) => q.sql).join("\n");
    expect(anonSql).toContain("SET LOCAL ROLE anon");
    expect(anonSql).not.toContain("public.favourites");
    expect(anonSql).not.toContain("event_private_ops");

    const authDb = createFakeDbExecutor({
      countRows: [{ total_items: "1" }],
      listRows: [{ ...baseRow, is_favourite: true, tm_id: null }],
    });
    const authRepo = createPgCatalogRepository(authDb.executor);
    const authPage = await authRepo.listPublishedEvents({
      actor: { role: "AUTHENTICATED", userId: "20000000-0000-4000-8000-000000000001" },
      referenceNowUtc: FIXED_NOW,
      filters: EMPTY_FILTERS,
      sort: "fecha_asc",
      limit: 12,
      offset: 0,
    });
    expect(authPage.totalItems).toBe(1);
    expect(authPage.items[0]?.isFavourite).toBe(true);
    expect(authPage.items[0]?.thumbnailMedia).toBeNull();
    const authSql = authDb.queries.map((q) => q.sql).join("\n");
    expect(authSql).toContain("SET LOCAL ROLE authenticated");
    expect(authSql).toContain("public.favourites");
    expect(authSql).not.toContain("event_private_ops");
  });
});

describe("P3-001 Route execution and HTTP headers", () => {
  it("handles anonymous, authenticated, cookie fallback, duplicate params, 422, 429 and 500 cleanly", async () => {
    const logSpy = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    const repo = createFakeRepo([SAMPLE_EVENT], 1);
    const rateLimiter = createInMemoryRateLimiter();

    const anonRes = await executeCatalogSearchRoute(
      new Request("http://127.0.0.1:3000/api/v1/catalog/events?pagina=1&pageSize=12", {
        headers: { "x-forwarded-for": "198.51.100.20", cookie: "theme=dark; sb-empty=" },
      }),
      { catalogRepository: repo, rateLimiter, nowUtc: FIXED_NOW },
    );
    expect(anonRes.status).toBe(200);
    expect(anonRes.headers["Cache-Control"]).toBe("no-store");
    expect(anonRes.headers.Vary).toBe("Cookie");
    expect(anonRes.headers["x-correlation-id"]).toBeTruthy();
    expect(anonRes.headers["x-oak-correlation-id"]).toBe(anonRes.headers["x-correlation-id"]);

    const authActor = buildAuthenticatedActorContext({
      userId: "20000000-0000-4000-8000-000000000001",
      platformRole: "ATHLETE",
      mfaVerified: false,
      lastAuthAtUtc: FIXED_NOW.toISOString(),
      activeOrganizations: [],
      nowUtc: FIXED_NOW,
    });
    const authRes = await executeCatalogSearchRoute(
      new Request("http://127.0.0.1:3000/api/v1/catalog/events", {
        headers: { "x-forwarded-for": "198.51.100.21" },
      }),
      { actor: authActor, catalogRepository: repo, rateLimiter, nowUtc: FIXED_NOW },
    );
    expect(authRes.status).toBe(200);
    expect(authRes.headers["Cache-Control"]).toBe("private, no-store");

    const fallbackRes = await executeCatalogSearchRoute(
      new Request("http://127.0.0.1:3000/api/v1/catalog/events", {
        headers: {
          "x-forwarded-for": "198.51.100.22",
          cookie: "sb-oak-auth-token=broken-jwt-secret-value",
        },
      }),
      {
        catalogRepository: repo,
        rateLimiter,
        nowUtc: FIXED_NOW,
        identityOverrides: {
          appUrl: "http://127.0.0.1:3000",
          appEnv: "test",
          authGateway: {
            async getSessionUser() {
              throw new Error("invalid cookie");
            },
            async signUp() {
              throw new Error("unused");
            },
            async signInWithPassword() {
              throw new Error("unused");
            },
            async resetPasswordForEmail() {
              throw new Error("unused");
            },
            async signOut() {
              throw new Error("unused");
            },
          },
        },
      },
    );
    expect(fallbackRes.status).toBe(200);
    expect(fallbackRes.headers["Cache-Control"]).toBe("no-store");
    const logged = logSpy.mock.calls.map((c) => String(c[0])).join("");
    expect(logged).toContain("catalog.actor_resolution_fallback");
    expect(logged).not.toContain("broken-jwt-secret-value");

    expect(() =>
      extractCatalogPaginationQuery(
        new URL(
          "http://127.0.0.1:3000/api/v1/catalog/events?pagina=1&pagina=2&pageSize=1&pageSize=2",
        ),
      ),
    ).toThrow(CatalogDomainError);

    const dupRes = await executeCatalogSearchRoute(
      new Request("http://127.0.0.1:3000/api/v1/catalog/events?pageSize=25", {
        headers: { "x-forwarded-for": "198.51.100.23" },
      }),
      { catalogRepository: repo, rateLimiter, nowUtc: FIXED_NOW },
    );
    expect(dupRes.status).toBe(422);

    const spamLimiter = createInMemoryRateLimiter();
    const getSessionSpy = vi.fn(async () => null);
    for (let i = 0; i < 60; i += 1) {
      await executeCatalogSearchRoute(
        new Request("http://127.0.0.1:3000/api/v1/catalog/events", {
          headers: { "x-forwarded-for": "198.51.100.24" },
        }),
        { catalogRepository: repo, rateLimiter: spamLimiter, nowUtc: FIXED_NOW },
      );
    }
    const blockedRes = await executeCatalogSearchRoute(
      new Request("http://127.0.0.1:3000/api/v1/catalog/events", {
        headers: { "x-forwarded-for": "198.51.100.24", cookie: "sb-oak-auth-token=flood" },
      }),
      {
        catalogRepository: repo,
        rateLimiter: spamLimiter,
        nowUtc: FIXED_NOW,
        identityOverrides: {
          appUrl: "http://127.0.0.1:3000",
          appEnv: "test",
          authGateway: {
            getSessionUser: getSessionSpy,
            async signUp() {
              throw new Error("unused");
            },
            async signInWithPassword() {
              throw new Error("unused");
            },
            async resetPasswordForEmail() {
              throw new Error("unused");
            },
            async signOut() {
              throw new Error("unused");
            },
          },
        },
      },
    );
    expect(blockedRes.status).toBe(429);
    expect(Number(blockedRes.headers["Retry-After"])).toBeGreaterThanOrEqual(1);
    expect(getSessionSpy).not.toHaveBeenCalled();

    const oakHttpRes = await executeCatalogSearchRoute(
      new Request("http://127.0.0.1:3000/api/v1/catalog/events", {
        headers: { "x-forwarded-for": "198.51.100.25" },
      }),
      {
        rateLimiter,
        nowUtc: FIXED_NOW,
        catalogRepository: {
          async listPublishedEvents() {
            throw new OakHttpError({
              code: "SERVICE_UNAVAILABLE",
              httpStatus: 503,
              messageKey: "oak.errors.http.unavailable",
              userMessageEs: "Servicio temporalmente no disponible.",
            });
          },
          async getPublicEventDetailBySlug() {
            return null;
          },
          async listMyFavourites() {
            return { items: [], totalItems: 0 };
          },
          async addFavourite() {
            return { eventEligible: false, created: false };
          },
          async removeFavourite() {
            return { removed: false };
          },
        },
      },
    );
    expect(oakHttpRes.status).toBe(503);

    const errRes = await executeCatalogSearchRoute(
      new Request("http://127.0.0.1:3000/api/v1/catalog/events", {
        headers: { "x-forwarded-for": "198.51.100.26" },
      }),
      {
        rateLimiter,
        nowUtc: FIXED_NOW,
        catalogRepository: {
          async listPublishedEvents() {
            throw new Error("postgres password leak");
          },
          async getPublicEventDetailBySlug() {
            return null;
          },
          async listMyFavourites() {
            return { items: [], totalItems: 0 };
          },
          async addFavourite() {
            return { eventEligible: false, created: false };
          },
          async removeFavourite() {
            return { removed: false };
          },
        },
      },
    );
    expect(errRes.status).toBe(500);
    expect(JSON.stringify(errRes.body)).not.toContain("postgres password leak");
  });

  it("exposes Next.js GET route handler returning 422 on invalid pageSize without hitting DB", async () => {
    const response = await GET(
      new Request("http://127.0.0.1:3000/api/v1/catalog/events?pageSize=25", {
        headers: { "x-forwarded-for": "198.51.100.30" },
      }),
    );
    expect(response.status).toBe(422);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(response.headers.get("Vary")).toBe("Cookie");
    expect(response.headers.get("X-Correlation-Id")).toBeTruthy();
    const body = (await response.json()) as { code: string; httpStatus: number };
    expect(body.code).toBe("VALIDATION_ERROR");
    expect(body.httpStatus).toBe(422);
  });
});

describe("P3-002 Catalog filters domain, contracts and SQL builder", () => {
  it("normalizes municipalities, q search text and escapes LIKE wildcards safely", () => {
    expect(normalizeCatalogMunicipality("  Alcalá de Henares ")).toBe("alcala de henares");
    expect(normalizeCatalogMunicipality("Rivas-Vaciamadrid")).toBe("rivas-vaciamadrid");
    expect(normalizeCatalogMunicipality("Segovia")).toBeNull();
    expect(normalizeCatalogMunicipality("ab")).toBeNull();
    expect(normalizeCatalogMunicipality("a".repeat(61))).toBeNull();

    expect(normalizeCatalogSearchQuery("   ")).toEqual({ ok: true, value: null });
    expect(normalizeCatalogSearchQuery("  Trail   Puentes  Viejas ")).toEqual({
      ok: true,
      value: "Trail Puentes Viejas",
    });
    expect(normalizeCatalogSearchQuery("O'Donnell 100%_test\\ok")).toEqual({
      ok: true,
      value: "O'Donnell 100%_test\\ok",
    });
    expect(normalizeCatalogSearchQuery("a".repeat(80))).toEqual({
      ok: true,
      value: "a".repeat(80),
    });
    expect(normalizeCatalogSearchQuery("a".repeat(81))).toEqual({ ok: false });
    expect(normalizeCatalogSearchQuery("bad\u0000query")).toEqual({ ok: false });
    expect(normalizeCatalogSearchQuery("bad\nquery")).toEqual({ ok: false });
    expect(normalizeCatalogSearchQuery("bad\u007fquery")).toEqual({ ok: false });
    expect(normalizeCatalogSearchQuery("<script>alert(1)</script>")).toEqual({ ok: false });

    expect(escapeSqlLikePattern("100%_a\\b")).toBe("100\\%\\_a\\\\b");
    expect(escapeSqlLikePattern("Trail Madrid")).toBe("Trail Madrid");
  });

  it("validates ISO calendar dates, leap years, Europe/Madrid DST bounds and distance buckets", () => {
    expect(isValidIsoCalendarDate("2028-02-29")).toBe(true);
    expect(isValidIsoCalendarDate("2027-04-18")).toBe(true);
    expect(isValidIsoCalendarDate("2026-02-29")).toBe(false);
    expect(isValidIsoCalendarDate("2026-02-30")).toBe(false);
    expect(isValidIsoCalendarDate("2027-04-31")).toBe(false);
    expect(isValidIsoCalendarDate("2027-13-01")).toBe(false);
    expect(isValidIsoCalendarDate("2027-00-10")).toBe(false);
    expect(isValidIsoCalendarDate("0999-01-01")).toBe(false);
    expect(isValidIsoCalendarDate("2027-4-1")).toBe(false);
    expect(isValidIsoCalendarDate("2027-04-18T00:00:00Z")).toBe(false);

    expect(madridLocalDateStartToUtcIso("2027-01-15")).toBe("2027-01-14T23:00:00.000Z");
    expect(madridLocalDateStartToUtcIso("2027-04-18")).toBe("2027-04-17T22:00:00.000Z");
    expect(madridLocalDateStartToUtcIso("2027-03-28")).toBe("2027-03-27T23:00:00.000Z");
    expect(getMadridDateUpperBoundUtc("2027-03-28")).toEqual({
      operator: "<",
      boundUtcIso: "2027-03-28T22:00:00.000Z",
    });
    expect(madridLocalDateStartToUtcIso("2027-10-31")).toBe("2027-10-30T22:00:00.000Z");
    expect(getMadridDateUpperBoundUtc("2027-10-31")).toEqual({
      operator: "<",
      boundUtcIso: "2027-10-31T23:00:00.000Z",
    });
    expect(getMadridDateUpperBoundUtc("9999-12-31")).toEqual({
      operator: "<=",
      boundUtcIso: "9999-12-31T23:59:59.999Z",
    });

    expect(() => madridLocalDateStartToUtcIso("2026-02-30")).toThrow(RangeError);
    expect(() => getMadridDateUpperBoundUtc("2026-02-30")).toThrow(RangeError);

    expect(getDistanceBucketBoundsMeters("hasta-10k")).toEqual({ minMeters: 1, maxMeters: 10_000 });
    expect(getDistanceBucketBoundsMeters("10k-25k")).toEqual({
      minMeters: 10_001,
      maxMeters: 25_000,
    });
    expect(getDistanceBucketBoundsMeters("mas-25k")).toEqual({
      minMeters: 25_001,
      maxMeters: null,
    });

    expect(
      catalogValidationError([
        {
          field: "fechaHasta",
          code: "DATE_RANGE_INVERTED",
          messageKey: "oak.errors.fields.dateRangeInverted",
          userMessageEs: "Invertido.",
        },
        {
          field: "disciplina",
          code: "DOMAIN_SCOPE_VIOLATION_D0",
          messageKey: "oak.errors.fields.domainScopeD0",
          userMessageEs: "Fuera D0.",
        },
      ]).code,
    ).toBe("DOMAIN_SCOPE_VIOLATION_D0");

    expect(
      catalogValidationError([
        {
          field: "fechaHasta",
          code: "DATE_RANGE_INVERTED",
          messageKey: "oak.errors.fields.dateRangeInverted",
          userMessageEs: "Invertido.",
        },
      ]).code,
    ).toBe("DATE_RANGE_INVERTED");
  });

  it("validates PublicCatalogSearchQuerySchema strictly across all 12 parameters", () => {
    expect(
      PublicCatalogSearchQuerySchema.parse({
        q: "  Alhóndiga   10K ",
        disciplina: "running",
        municipio: "Alcalá de Henares",
        fechaDesde: "2027-04-01",
        fechaHasta: "2027-04-30",
        distancia: "10k-25k",
        distMinKm: "5",
        distMaxKm: "25",
        nivel: "MEDIO",
        orden: "distancia_asc",
        pagina: "2",
        pageSize: "24",
      }),
    ).toEqual({
      q: "Alhóndiga 10K",
      disciplina: "running",
      municipio: "alcala de henares",
      fechaDesde: "2027-04-01",
      fechaHasta: "2027-04-30",
      distancia: "10k-25k",
      distMinKm: 5,
      distMaxKm: 25,
      nivel: "MEDIO",
      orden: "distancia_asc",
      pagina: 2,
      pageSize: 24,
    });

    expect(PublicCatalogSearchQuerySchema.parse({ q: "   " }).q).toBeNull();
    expect(PublicCatalogSearchQuerySchema.parse({}).orden).toBe("fecha_asc");

    for (const invalid of [
      { q: 123 },
      { q: "a".repeat(81) },
      { q: "<b>xss</b>" },
      { disciplina: "ciclismo" },
      { municipio: 42 },
      { municipio: "Segovia" },
      { fechaDesde: "2026-02-30" },
      { fechaDesde: 20270418 },
      { fechaDesde: "2027-06-01", fechaHasta: "2027-05-01" },
      { distancia: "ultra" },
      { distMinKm: "0" },
      { distMinKm: "-3" },
      { distMaxKm: "501" },
      { distMinKm: "25", distMaxKm: "10" },
      { nivel: "EXPERT" },
      { orden: "ia_magic" },
      { pageSize: "25" },
      { unknownParam: "x" },
    ]) {
      expect(() => PublicCatalogSearchQuerySchema.parse(invalid)).toThrow();
    }
  });

  it("maps D0, inverted date, inverted distance, validation errors and omits raw q from logs", async () => {
    const logSpy = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    const repo = createFakeRepo([SAMPLE_EVENT], 1);
    const rateLimiter = createInMemoryRateLimiter();

    const response = await searchPublishedEvents(
      {
        q: "  Puentes  Viejas ",
        disciplina: "trail",
        municipio: "Buitrago del Lozoya",
        fechaDesde: "2027-04-01",
        fechaHasta: "2027-04-30",
        distancia: "10k-25k",
        distMinKm: "10",
        distMaxKm: "25",
        nivel: "MEDIO",
        orden: "precio_asc",
      },
      {
        actor: createAnonymousActorContext(),
        catalogRepository: repo,
        rateLimiter,
        clientIp: "198.51.100.40",
        correlationId: "a0000000-0000-4000-8000-000000000040",
        nowUtc: FIXED_NOW,
      },
    );

    expect(response.appliedFilters).toEqual({
      q: "Puentes Viejas",
      disciplina: "trail",
      municipio: "buitrago del lozoya",
      fechaDesde: "2027-04-01",
      fechaHasta: "2027-04-30",
      distancia: "10k-25k",
      distMinKm: 10,
      distMaxKm: 25,
      nivel: "MEDIO",
      orden: "precio_asc",
    });
    expect(repo.calls[0]).toMatchObject({
      sort: "precio_asc",
      filters: {
        q: "Puentes Viejas",
        disciplina: "trail",
        municipio: "buitrago del lozoya",
        fechaDesde: "2027-04-01",
        fechaHasta: "2027-04-30",
        distancia: "10k-25k",
        distMinKm: 10,
        distMaxKm: 25,
        nivel: "MEDIO",
      },
    });
    const logged = logSpy.mock.calls.map((c) => String(c[0])).join("");
    expect(logged).toContain('"hasSearchQuery":true');
    expect(logged).toContain('"activeFilterCount":9');
    expect(logged).not.toContain("Puentes Viejas");

    await expect(
      searchPublishedEvents(
        { disciplina: "ciclismo", municipio: "Segovia" },
        {
          actor: createAnonymousActorContext(),
          catalogRepository: repo,
          rateLimiter,
          clientIp: "198.51.100.41",
          correlationId: "a0000000-0000-4000-8000-000000000041",
          nowUtc: FIXED_NOW,
          enforceRateLimit: false,
        },
      ),
    ).rejects.toMatchObject({
      httpStatus: 422,
      code: "DOMAIN_SCOPE_VIOLATION_D0",
      fieldErrors: expect.arrayContaining([
        expect.objectContaining({ field: "disciplina", code: "DOMAIN_SCOPE_VIOLATION_D0" }),
        expect.objectContaining({ field: "municipio", code: "DOMAIN_SCOPE_VIOLATION_D0" }),
      ]),
    });

    await expect(
      searchPublishedEvents(
        { fechaDesde: "2027-06-01", fechaHasta: "2027-05-01" },
        {
          actor: createAnonymousActorContext(),
          catalogRepository: repo,
          rateLimiter,
          clientIp: "198.51.100.42",
          correlationId: "a0000000-0000-4000-8000-000000000042",
          nowUtc: FIXED_NOW,
          enforceRateLimit: false,
        },
      ),
    ).rejects.toMatchObject({
      httpStatus: 422,
      code: "DATE_RANGE_INVERTED",
      fieldErrors: [expect.objectContaining({ field: "fechaHasta", code: "DATE_RANGE_INVERTED" })],
    });

    await expect(
      searchPublishedEvents(
        {
          q: "a".repeat(81),
          fechaDesde: "2026-02-30",
          distancia: "ultra",
          nivel: "PRO",
          orden: "random",
        },
        {
          actor: createAnonymousActorContext(),
          catalogRepository: repo,
          rateLimiter,
          clientIp: "198.51.100.43",
          correlationId: "a0000000-0000-4000-8000-000000000043",
          nowUtc: FIXED_NOW,
          enforceRateLimit: false,
        },
      ),
    ).rejects.toMatchObject({
      httpStatus: 422,
      code: "VALIDATION_ERROR",
      fieldErrors: expect.arrayContaining([
        expect.objectContaining({ field: "q", code: "INVALID_SEARCH_QUERY" }),
        expect.objectContaining({ field: "fechaDesde", code: "INVALID_DATE" }),
        expect.objectContaining({ field: "distancia", code: "INVALID_DISTANCE_BUCKET" }),
        expect.objectContaining({ field: "nivel", code: "INVALID_LEVEL" }),
        expect.objectContaining({ field: "orden", code: "INVALID_SORT_ORDER" }),
      ]),
    });

    await expect(
      searchPublishedEvents(
        { distMinKm: "30", distMaxKm: "10" },
        {
          actor: createAnonymousActorContext(),
          catalogRepository: repo,
          rateLimiter,
          clientIp: "198.51.100.45",
          correlationId: "a0000000-0000-4000-8000-000000000045",
          nowUtc: FIXED_NOW,
          enforceRateLimit: false,
        },
      ),
    ).rejects.toMatchObject({
      httpStatus: 422,
      code: "VALIDATION_ERROR",
      fieldErrors: [
        expect.objectContaining({ field: "distMaxKm", code: "DISTANCE_RANGE_INVERTED" }),
      ],
    });

    await expect(
      searchPublishedEvents(
        { distMinKm: "0", distMaxKm: "501" },
        {
          actor: createAnonymousActorContext(),
          catalogRepository: repo,
          rateLimiter,
          clientIp: "198.51.100.44",
          correlationId: "a0000000-0000-4000-8000-000000000044",
          nowUtc: FIXED_NOW,
          enforceRateLimit: false,
        },
      ),
    ).rejects.toMatchObject({
      httpStatus: 422,
      code: "VALIDATION_ERROR",
      fieldErrors: expect.arrayContaining([
        expect.objectContaining({ field: "distMinKm", code: "INVALID_DISTANCE_KM" }),
        expect.objectContaining({ field: "distMaxKm", code: "INVALID_DISTANCE_KM" }),
      ]),
    });
  });

  it("rejects duplicate and unknown HTTP query parameters without echoing PII values", async () => {
    expect(
      extractCatalogSearchQuery(
        new URL("http://127.0.0.1:3000/api/v1/catalog/events?disciplina=trail&orden=precio_asc"),
      ),
    ).toEqual({ disciplina: "trail", orden: "precio_asc" });

    expect(() =>
      extractCatalogSearchQuery(
        new URL(
          "http://127.0.0.1:3000/api/v1/catalog/events?disciplina=trail&disciplina=running&email=pii@oak.invalid",
        ),
      ),
    ).toThrow(CatalogDomainError);

    const repo = createFakeRepo([SAMPLE_EVENT], 1);
    const rateLimiter = createInMemoryRateLimiter();

    const dupRes = await executeCatalogSearchRoute(
      new Request(
        "http://127.0.0.1:3000/api/v1/catalog/events?disciplina=trail&disciplina=running",
        { headers: { "x-forwarded-for": "198.51.100.50" } },
      ),
      { catalogRepository: repo, rateLimiter, nowUtc: FIXED_NOW },
    );
    expect(dupRes.status).toBe(422);
    expect(dupRes.body).toMatchObject({
      code: "VALIDATION_ERROR",
      fieldErrors: [expect.objectContaining({ field: "disciplina", code: "DUPLICATE_PARAMETER" })],
    });

    const unknownRes = await executeCatalogSearchRoute(
      new Request("http://127.0.0.1:3000/api/v1/catalog/events?email=secret-pii@oak.invalid", {
        headers: { "x-forwarded-for": "198.51.100.51" },
      }),
      { catalogRepository: repo, rateLimiter, nowUtc: FIXED_NOW },
    );
    expect(unknownRes.status).toBe(422);
    expect(JSON.stringify(unknownRes.body)).not.toContain("secret-pii@oak.invalid");
    expect(unknownRes.body).toMatchObject({
      fieldErrors: [expect.objectContaining({ field: "query", code: "INVALID_FIELD" })],
    });

    const d0Res = await executeCatalogSearchRoute(
      new Request("http://127.0.0.1:3000/api/v1/catalog/events?disciplina=ciclismo", {
        headers: { "x-forwarded-for": "198.51.100.52" },
      }),
      { catalogRepository: repo, rateLimiter, nowUtc: FIXED_NOW },
    );
    expect(d0Res.status).toBe(422);
    expect(d0Res.body).toMatchObject({ code: "DOMAIN_SCOPE_VIOLATION_D0" });

    const invDateRes = await executeCatalogSearchRoute(
      new Request(
        "http://127.0.0.1:3000/api/v1/catalog/events?fechaDesde=2027-06-01&fechaHasta=2027-05-01",
        { headers: { "x-forwarded-for": "198.51.100.53" } },
      ),
      { catalogRepository: repo, rateLimiter, nowUtc: FIXED_NOW },
    );
    expect(invDateRes.status).toBe(422);
    expect(invDateRes.body).toMatchObject({ code: "DATE_RANGE_INVERTED" });
  });

  it("builds fully parameterized SQL for all filters and all 3 deterministic sort orders", async () => {
    const db = createFakeDbExecutor({ countRows: [{ total_items: "0" }], listRows: [] });
    const repo = createPgCatalogRepository(db.executor);

    await repo.listPublishedEvents({
      actor: { role: "ANONYMOUS", userId: null },
      referenceNowUtc: FIXED_NOW,
      filters: {
        q: "100%_test\\ok",
        disciplina: "trail",
        municipio: "buitrago del lozoya",
        fechaDesde: "2027-04-18",
        fechaHasta: "2027-04-18",
        distancia: "10k-25k",
        distMinKm: 12,
        distMaxKm: 24,
        nivel: "MEDIO",
      },
      sort: "precio_asc",
      limit: 12,
      offset: 0,
    });

    const listQuery = db.queries.find((item) => item.sql.includes("ORDER BY"));
    expect(listQuery).toBeDefined();
    expect(listQuery!.sql).toContain("ESCAPE E'\\\\'");
    expect(listQuery!.sql).toContain("EXISTS (");
    expect(listQuery!.sql).toContain("FROM public.event_modalities em_f");
    expect(listQuery!.sql).toContain(
      "ORDER BY COALESCE(price_agg.active_min_total_cents, price_agg.any_min_total_cents) ASC, e.id ASC",
    );
    expect(listQuery!.sql).not.toContain("100%_test");
    expect(listQuery!.sql).not.toContain("event_private_ops");
    expect(listQuery!.params).toContain("%100\\%\\_test\\\\ok%");
    expect(listQuery!.params).toContain("2027-04-17T22:00:00.000Z");
    expect(listQuery!.params).toContain("2027-04-18T22:00:00.000Z");
    expect(listQuery!.params).toContain(10_001);
    expect(listQuery!.params).toContain(25_000);
    expect(listQuery!.params).toContain(12_000);
    expect(listQuery!.params).toContain(24_000);

    await repo.listPublishedEvents({
      actor: { role: "ANONYMOUS", userId: null },
      referenceNowUtc: FIXED_NOW,
      filters: { ...EMPTY_FILTERS, distancia: "mas-25k" },
      sort: "distancia_asc",
      limit: 12,
      offset: 0,
    });
    const distQuery = [...db.queries].reverse().find((item) => item.sql.includes("ORDER BY"));
    expect(distQuery!.sql).toContain("ORDER BY mod_agg.min_distance_meters ASC, e.id ASC");
    expect(distQuery!.params).toContain(25_001);
  });
});

function createDetailFakeExecutor(handler: (sql: string, params: unknown[]) => unknown[]) {
  const queries: Array<{ sql: string; params: unknown[] }> = [];
  const tx: DbTransaction = {
    async query<TRow = Record<string, unknown>>(sql: string, params?: readonly unknown[]) {
      const bound = params ? [...params] : [];
      queries.push({ sql, params: bound });
      const rows = handler(sql, bound) as TRow[];
      return { rows, rowCount: rows.length };
    },
  };
  const executor: DbExecutor = {
    driver: "pglite",
    async query<TRow extends Record<string, unknown> = Record<string, unknown>>(
      sql: string,
      params?: readonly unknown[],
    ) {
      return tx.query<TRow>(sql, params);
    },
    async transaction<T>(fn: (t: DbTransaction) => Promise<T>) {
      return fn(tx);
    },
    async close() {
      return undefined;
    },
  };
  return { executor, queries };
}

describe("P3-003 Public event detail domain, contracts, use case, repository and route", () => {
  it("computes availabilityState, price tier activity and all registrationBlockedReason branches (100%)", () => {
    expect(resolveModalityAvailabilityState(-1)).toBe("SOLD_OUT");
    expect(resolveModalityAvailabilityState(0)).toBe("SOLD_OUT");
    expect(resolveModalityAvailabilityState(1)).toBe("LAST_SPOT");
    expect(resolveModalityAvailabilityState(2)).toBe("AVAILABLE");

    const tierWindow = {
      validFromUtc: "2026-12-01T00:00:00Z",
      validUntilUtc: "2026-12-31T23:59:59Z",
    };
    expect(isPriceTierActiveAt(tierWindow, new Date("2026-11-30T23:59:59Z"))).toBe(false);
    expect(isPriceTierActiveAt(tierWindow, new Date("2026-12-01T00:00:00Z"))).toBe(true);
    expect(isPriceTierActiveAt(tierWindow, new Date("2026-12-20T12:00:00Z"))).toBe(true);
    expect(isPriceTierActiveAt(tierWindow, new Date("2026-12-31T23:59:59Z"))).toBe(true);
    expect(isPriceTierActiveAt(tierWindow, new Date("2027-01-01T00:00:00Z"))).toBe(false);

    expect(
      evaluateEventRegistrationAvailability(
        {
          status: "CANCELLED",
          registrationClosesAtUtc: "2027-04-15T21:59:59Z",
          modalityRemainingSpots: [10],
        },
        FIXED_NOW,
      ),
    ).toEqual({ canRegister: false, registrationBlockedReason: "EVENT_CANCELLED" });

    expect(
      evaluateEventRegistrationAvailability(
        {
          status: "COMPLETED",
          registrationClosesAtUtc: "2027-04-15T21:59:59Z",
          modalityRemainingSpots: [10],
        },
        FIXED_NOW,
      ),
    ).toEqual({ canRegister: false, registrationBlockedReason: "EVENT_COMPLETED" });

    expect(
      evaluateEventRegistrationAvailability(
        {
          status: "CLOSED",
          registrationClosesAtUtc: "2027-04-15T21:59:59Z",
          modalityRemainingSpots: [10],
        },
        FIXED_NOW,
      ),
    ).toEqual({ canRegister: false, registrationBlockedReason: "EVENT_CLOSED" });

    expect(
      evaluateEventRegistrationAvailability(
        {
          status: "PUBLISHED",
          registrationClosesAtUtc: FIXED_NOW.toISOString(),
          modalityRemainingSpots: [10],
        },
        FIXED_NOW,
      ),
    ).toEqual({ canRegister: false, registrationBlockedReason: "REGISTRATION_DEADLINE_PASSED" });

    expect(
      evaluateEventRegistrationAvailability(
        {
          status: "PUBLISHED",
          registrationClosesAtUtc: "2027-04-15T21:59:59Z",
          modalityRemainingSpots: [0, 0],
        },
        FIXED_NOW,
      ),
    ).toEqual({ canRegister: false, registrationBlockedReason: "CAPACITY_EXHAUSTED" });

    expect(
      evaluateEventRegistrationAvailability(
        {
          status: "PUBLISHED",
          registrationClosesAtUtc: "2027-04-15T21:59:59Z",
          modalityRemainingSpots: [0, 1],
        },
        FIXED_NOW,
      ),
    ).toEqual({ canRegister: true, registrationBlockedReason: null });
  });

  it("validates PublicEventDetailSchema strictly and rejects DRAFT, EventPrivateOps and empty modalities", () => {
    expect(PublicEventDetailSchema.safeParse(SAMPLE_DETAIL).success).toBe(true);
    expect(PublicEventDetailSchema.safeParse({ ...SAMPLE_DETAIL, status: "DRAFT" }).success).toBe(
      false,
    );
    expect(PublicEventDetailSchema.safeParse({ ...SAMPLE_DETAIL, modalities: [] }).success).toBe(
      false,
    );
    expect(
      PublicEventDetailSchema.safeParse({
        ...SAMPLE_DETAIL,
        media: [{ ...SAMPLE_MEDIA, exifStripped: false }],
      }).success,
    ).toBe(false);
    for (const key of [
      "internalNotes",
      "privateOpsContactEmail",
      "privateOpsPhone",
      "commercialNotes",
    ]) {
      expect(PublicEventDetailSchema.safeParse({ ...SAMPLE_DETAIL, [key]: "secret" }).success).toBe(
        false,
      );
    }

    const notFoundErr = catalogEventNotFoundError();
    expect(notFoundErr.httpStatus).toBe(404);
    expect(notFoundErr.code).toBe("NOT_FOUND");
    expect(notFoundErr.messageKey).toBe("oak.errors.resource.notFound");
  });

  it("executes getPublicEventDetail use case with 404 anti-enumeration, rate limit and authenticated scope", async () => {
    const logSpy = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    const repo = createFakeRepo();
    const rateLimiter = createInMemoryRateLimiter();

    await expect(
      getPublicEventDetail("Invalid_Slug!!", {
        actor: createAnonymousActorContext(),
        catalogRepository: repo,
        rateLimiter,
        clientIp: "198.51.100.70",
        correlationId: "a0000000-0000-4000-8000-000000000701",
        nowUtc: FIXED_NOW,
      }),
    ).rejects.toMatchObject({ httpStatus: 404, code: "NOT_FOUND" });

    const missingRepo = createFakeRepo([SAMPLE_EVENT], 1, null);
    await expect(
      getPublicEventDetail("evento-inexistente-demo", {
        actor: createAnonymousActorContext(),
        catalogRepository: missingRepo,
        rateLimiter,
        clientIp: "198.51.100.71",
        correlationId: "a0000000-0000-4000-8000-000000000702",
        nowUtc: FIXED_NOW,
      }),
    ).rejects.toMatchObject({ httpStatus: 404, code: "NOT_FOUND" });

    const authActor = buildAuthenticatedActorContext({
      userId: "20000000-0000-4000-8000-000000000001",
      platformRole: "ATHLETE",
      mfaVerified: false,
      lastAuthAtUtc: FIXED_NOW.toISOString(),
      activeOrganizations: [],
      nowUtc: FIXED_NOW,
    });
    const okDetail = await getPublicEventDetail("trail-puentes-viejas-lozoya", {
      actor: authActor,
      catalogRepository: repo,
      rateLimiter,
      clientIp: "198.51.100.72",
      correlationId: "a0000000-0000-4000-8000-000000000703",
      nowUtc: FIXED_NOW,
    });
    expect(okDetail.id).toBe(SAMPLE_DETAIL.id);
    assertNoBannedMockData(okDetail);
    const logs = logSpy.mock.calls.map((c) => String(c[0])).join("");
    expect(logs).toContain("catalog.event_detail.viewed");
    expect(logs).not.toContain("puentes-viejas@oak-demo.invalid");
  });

  it("maps repository edge cases: missing event, empty modalities, skipped tierless modality, overlapping tiers and anon vs auth SQL", async () => {
    const baseEventRow = {
      id: "40000000-0000-4000-8000-000000000001",
      slug: "trail-puentes-viejas-lozoya",
      title: "Trail Puentes Viejas",
      discipline: "trail",
      status: "PUBLISHED",
      region: "Comunidad de Madrid",
      municipality: "Buitrago del Lozoya",
      location_name: "Puentes Viejas",
      starts_at_utc: new Date("2027-04-18T07:30:00Z"),
      registration_closes_at_utc: new Date("2027-04-15T21:59:59Z"),
      timezone: "Europe/Madrid",
      regulation_summary: "Reglamento sintético",
      cancellation_policy_summary: "Cancelación sintética",
      public_contact_email: "puentes-viejas@oak-demo.invalid",
      org_id: "10000000-0000-4000-8000-000000000001",
      org_slug: "club-senderos-del-lozoya",
      org_display_name: "Club Deportivo Senderos del Lozoya",
      org_municipality: "Buitrago del Lozoya",
      is_favourite: false,
    };

    const emptyEventDb = createDetailFakeExecutor(() => []);
    expect(
      await createPgCatalogRepository(emptyEventDb.executor).getPublicEventDetailBySlug({
        actor: { role: "ANONYMOUS", userId: null },
        slug: "no-existe",
        referenceNowUtc: FIXED_NOW,
      }),
    ).toBeNull();

    const noModDb = createDetailFakeExecutor((sql) =>
      sql.includes("FROM public.events e") ? [baseEventRow] : [],
    );
    expect(
      await createPgCatalogRepository(noModDb.executor).getPublicEventDetailBySlug({
        actor: { role: "ANONYMOUS", userId: null },
        slug: baseEventRow.slug,
        referenceNowUtc: FIXED_NOW,
      }),
    ).toBeNull();

    const noTierModDb = createDetailFakeExecutor((sql) => {
      if (sql.includes("FROM public.events e")) return [baseEventRow];
      if (sql.includes("FROM public.event_modalities em")) {
        return [
          {
            id: "50000000-0000-4000-8000-000000000099",
            name: "Sin tarifa",
            distance_meters: 10000,
            elevation_gain_meters: 100,
            level: "INICIACION",
            time_limit_minutes: 90,
            capacity_limit: 50,
            reserved_count: 0,
          },
        ];
      }
      return [];
    });
    expect(
      await createPgCatalogRepository(noTierModDb.executor).getPublicEventDetailBySlug({
        actor: { role: "ANONYMOUS", userId: null },
        slug: baseEventRow.slug,
        referenceNowUtc: FIXED_NOW,
      }),
    ).toBeNull();

    const richDb = createDetailFakeExecutor((sql) => {
      if (sql.includes("FROM public.events e")) return [{ ...baseEventRow, is_favourite: true }];
      if (sql.includes("FROM public.event_modalities em")) {
        return [
          {
            id: "50000000-0000-4000-8000-000000000001",
            name: "Mod Con Tarifa",
            distance_meters: 14000,
            elevation_gain_meters: 420,
            level: "MEDIO",
            time_limit_minutes: 180,
            capacity_limit: 100,
            reserved_count: 99,
          },
          {
            id: "50000000-0000-4000-8000-000000000002",
            name: "Mod Sin Tarifa",
            distance_meters: 28000,
            elevation_gain_meters: 900,
            level: "AVANZADO",
            time_limit_minutes: 300,
            capacity_limit: 50,
            reserved_count: 50,
          },
        ];
      }
      if (sql.includes("FROM public.price_tiers pt")) {
        return [
          {
            id: "60000000-0000-4000-8000-000000000001",
            event_modality_id: "50000000-0000-4000-8000-000000000001",
            label: "Activa Cara",
            amount_cents: 2500,
            management_fee_cents: 200,
            total_cents: 2700,
            currency: "EUR",
            valid_from_utc: "2026-11-01T00:00:00Z",
            valid_until_utc: "2027-04-01T00:00:00Z",
            max_quantity: 100,
          },
          {
            id: "60000000-0000-4000-8000-000000000002",
            event_modality_id: "50000000-0000-4000-8000-000000000001",
            label: "Activa Barata",
            amount_cents: 2000,
            management_fee_cents: 150,
            total_cents: 2150,
            currency: "EUR",
            valid_from_utc: "2026-12-01T00:00:00Z",
            valid_until_utc: "2027-04-01T00:00:00Z",
            max_quantity: 100,
          },
          {
            id: "60000000-0000-4000-8000-000000000003",
            event_modality_id: "50000000-0000-4000-8000-000000000001",
            label: "Futura",
            amount_cents: 3000,
            management_fee_cents: 200,
            total_cents: 3200,
            currency: "EUR",
            valid_from_utc: "2027-04-02T00:00:00Z",
            valid_until_utc: "2027-04-15T21:59:59Z",
            max_quantity: 100,
          },
        ];
      }
      if (sql.includes("FROM public.event_media m")) {
        return [
          {
            id: "a1000000-0000-4000-8000-000000000001",
            sort_order: 0,
            storage_path: "events/puentes-viejas/cover.webp",
            mime_type: "image/webp",
            size_bytes: 120000,
            width_px: 1600,
            height_px: 900,
            exif_stripped: true,
            is_decorative: false,
            alt_text: "Salida sintética",
            rights_owner: "Club Deportivo Senderos del Lozoya",
            provenance_note: "Imagen sintética",
          },
        ];
      }
      return [];
    });
    const richDetail = await createPgCatalogRepository(richDb.executor).getPublicEventDetailBySlug({
      actor: { role: "AUTHENTICATED", userId: "20000000-0000-4000-8000-000000000001" },
      slug: baseEventRow.slug,
      referenceNowUtc: FIXED_NOW,
    });
    expect(richDetail?.modalities).toHaveLength(1);
    expect(richDetail?.modalities[0]?.availabilityState).toBe("LAST_SPOT");
    expect(richDetail?.modalities[0]?.activePriceTier?.label).toBe("Activa Barata");
    expect(richDetail?.modalities[0]?.priceTiers).toHaveLength(3);
    expect(richDetail?.media).toHaveLength(1);
    expect(richDetail?.isFavourite).toBe(true);
    const richSql = richDb.queries.map((q) => q.sql).join("\n");
    expect(richSql).toContain("SET LOCAL ROLE authenticated");
    expect(richSql).toContain("public.favourites");
    expect(richSql).toContain("e.published_at_utc IS NOT NULL");
    expect(richSql).not.toContain("event_private_ops");

    const anonDb = createDetailFakeExecutor((sql) => {
      if (sql.includes("FROM public.events e")) return [baseEventRow];
      if (sql.includes("FROM public.event_modalities em")) {
        return [
          {
            id: "50000000-0000-4000-8000-000000000001",
            name: "Mod Futura",
            distance_meters: 14000,
            elevation_gain_meters: 420,
            level: "MEDIO",
            time_limit_minutes: 180,
            capacity_limit: 100,
            reserved_count: 100,
          },
        ];
      }
      if (sql.includes("FROM public.price_tiers pt")) {
        return [
          {
            id: "60000000-0000-4000-8000-000000000003",
            event_modality_id: "50000000-0000-4000-8000-000000000001",
            label: "Futura",
            amount_cents: 3000,
            management_fee_cents: 200,
            total_cents: 3200,
            currency: "EUR",
            valid_from_utc: "2027-04-02T00:00:00Z",
            valid_until_utc: "2027-04-15T21:59:59Z",
            max_quantity: 100,
          },
        ];
      }
      return [];
    });
    const anonDetail = await createPgCatalogRepository(anonDb.executor).getPublicEventDetailBySlug({
      actor: { role: "ANONYMOUS", userId: null },
      slug: baseEventRow.slug,
      referenceNowUtc: FIXED_NOW,
    });
    expect(anonDetail?.modalities[0]?.activePriceTier).toBeNull();
    expect(anonDetail?.canRegister).toBe(false);
    expect(anonDetail?.registrationBlockedReason).toBe("CAPACITY_EXHAUSTED");
    const anonSql = anonDb.queries.map((q) => q.sql).join("\n");
    expect(anonSql).toContain("SET LOCAL ROLE anon");
    expect(anonSql).not.toContain("public.favourites");
    expect(anonSql).not.toContain("event_private_ops");
  });

  it("handles route headers, 404 anti-enumeration, 429 before session lookup and Next.js GET handler", async () => {
    const repo = createFakeRepo();
    const rateLimiter = createInMemoryRateLimiter();

    const anonRes = await executeCatalogEventDetailRoute(
      new Request("http://127.0.0.1:3000/api/v1/catalog/events/trail-puentes-viejas-lozoya", {
        headers: { "x-forwarded-for": "198.51.100.80" },
      }),
      "trail-puentes-viejas-lozoya",
      { catalogRepository: repo, rateLimiter, nowUtc: FIXED_NOW },
    );
    expect(anonRes.status).toBe(200);
    expect(anonRes.headers["Cache-Control"]).toBe("no-store");
    expect(anonRes.headers.Vary).toBe("Cookie");

    const authActor = buildAuthenticatedActorContext({
      userId: "20000000-0000-4000-8000-000000000001",
      platformRole: "ATHLETE",
      mfaVerified: false,
      lastAuthAtUtc: FIXED_NOW.toISOString(),
      activeOrganizations: [],
      nowUtc: FIXED_NOW,
    });
    const authRes = await executeCatalogEventDetailRoute(
      new Request("http://127.0.0.1:3000/api/v1/catalog/events/trail-puentes-viejas-lozoya", {
        headers: { "x-forwarded-for": "198.51.100.81" },
      }),
      "trail-puentes-viejas-lozoya",
      { actor: authActor, catalogRepository: repo, rateLimiter, nowUtc: FIXED_NOW },
    );
    expect(authRes.status).toBe(200);
    expect(authRes.headers["Cache-Control"]).toBe("private, no-store");

    const invalidSlugRes = await GET_EVENT_DETAIL(
      new Request("http://127.0.0.1:3000/api/v1/catalog/events/INVALID_SLUG", {
        headers: { "x-forwarded-for": "198.51.100.82" },
      }),
      { params: Promise.resolve({ eventSlug: "INVALID_SLUG" }) },
    );
    expect(invalidSlugRes.status).toBe(404);
    expect(invalidSlugRes.headers.get("Cache-Control")).toBe("no-store");
    expect(invalidSlugRes.headers.get("Vary")).toBe("Cookie");
    expect(invalidSlugRes.headers.get("X-Correlation-Id")).toBeTruthy();
    const invalidBody = (await invalidSlugRes.json()) as {
      code: string;
      messageKey: string;
    };
    expect(invalidBody.code).toBe("NOT_FOUND");
    expect(invalidBody.messageKey).toBe("oak.errors.resource.notFound");

    const spamLimiter = createInMemoryRateLimiter();
    const getSessionSpy = vi.fn(async () => null);
    for (let i = 0; i < 60; i += 1) {
      await executeCatalogEventDetailRoute(
        new Request("http://127.0.0.1:3000/api/v1/catalog/events/trail-puentes-viejas-lozoya", {
          headers: { "x-forwarded-for": "198.51.100.83" },
        }),
        "trail-puentes-viejas-lozoya",
        { catalogRepository: repo, rateLimiter: spamLimiter, nowUtc: FIXED_NOW },
      );
    }
    const blockedRes = await executeCatalogEventDetailRoute(
      new Request("http://127.0.0.1:3000/api/v1/catalog/events/trail-puentes-viejas-lozoya", {
        headers: { "x-forwarded-for": "198.51.100.83", cookie: "sb-oak-auth-token=flood" },
      }),
      "trail-puentes-viejas-lozoya",
      {
        catalogRepository: repo,
        rateLimiter: spamLimiter,
        nowUtc: FIXED_NOW,
        identityOverrides: {
          appUrl: "http://127.0.0.1:3000",
          appEnv: "test",
          authGateway: {
            getSessionUser: getSessionSpy,
            async signUp() {
              throw new Error("unused");
            },
            async signInWithPassword() {
              throw new Error("unused");
            },
            async resetPasswordForEmail() {
              throw new Error("unused");
            },
            async signOut() {
              throw new Error("unused");
            },
          },
        },
      },
    );
    expect(blockedRes.status).toBe(429);
    expect(Number(blockedRes.headers["Retry-After"])).toBeGreaterThanOrEqual(1);
    expect(getSessionSpy).not.toHaveBeenCalled();

    const routeSource = fs.readFileSync(
      path.resolve(process.cwd(), "src/app/api/v1/catalog/events/[eventSlug]/route.ts"),
      "utf8",
    );
    const useCaseSource = fs.readFileSync(
      path.resolve(process.cwd(), "src/modules/catalog/application/get-public-event-detail.ts"),
      "utf8",
    );
    const bypassToken = ["withSystem", "BypassTx"].join("");
    const adminClientToken = ["admin", "client"].join("-");
    expect(routeSource).not.toContain(bypassToken);
    expect(routeSource).not.toContain(adminClientToken);
    expect(useCaseSource).not.toContain(bypassToken);
  });
});

describe("P3-004: Idempotent favourites unit & route checks (UC-CAT-03..05)", () => {
  const VALID_EVENT_ID = "40000000-0000-4000-8000-000000000001";
  const ATHLETE_ID = "20000000-0000-4000-8000-000000000001";
  const ADMIN_ID = "20000000-0000-4000-8000-000000000008";
  const CORR_ID = "b0000000-0000-4000-8000-000000000004";
  const APP_URL = "http://127.0.0.1:3000";

  const makeAthleteActor = (
    userId: string = ATHLETE_ID,
    orgRole?: "ORG_OWNER" | "ORG_MANAGER" | "ORG_VIEWER",
  ) =>
    buildAuthenticatedActorContext({
      userId,
      platformRole: "ATHLETE",
      mfaVerified: false,
      lastAuthAtUtc: FIXED_NOW.toISOString(),
      activeOrganizations: orgRole
        ? [
            {
              organizationId: "10000000-0000-4000-8000-000000000001",
              slug: "club-senderos-del-lozoya",
              displayName: "Club Deportivo Senderos del Lozoya",
              orgRole,
            },
          ]
        : [],
      nowUtc: FIXED_NOW,
    });

  const makeAdminActor = () =>
    buildAuthenticatedActorContext({
      userId: ADMIN_ID,
      platformRole: "ADMIN",
      mfaVerified: true,
      lastAuthAtUtc: FIXED_NOW.toISOString(),
      activeOrganizations: [],
      nowUtc: FIXED_NOW,
    });

  const makeMutationReq = (
    method: "PUT" | "DELETE",
    eventId: string,
    extraHeaders?: Record<string, string>,
  ) =>
    new Request(`${APP_URL}/api/v1/catalog/favourites/${eventId}`, {
      method,
      headers: {
        origin: APP_URL,
        "sec-fetch-site": "same-origin",
        "x-correlation-id": CORR_ID,
        ...extraHeaders,
      },
    });

  beforeEach(() => {
    resetCatalogRateLimiterForTests();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    resetCatalogRateLimiterForTests();
  });

  it("validates favourite Zod schemas, uppercase UUID normalization and strict query extraction", () => {
    expect(FavouriteEventIdPathParamSchema.parse(VALID_EVENT_ID.toUpperCase())).toBe(
      VALID_EVENT_ID,
    );
    expect(FavouriteEventIdPathParamSchema.safeParse("not-a-uuid").success).toBe(false);

    expect(FavouriteListQuerySchema.parse({})).toEqual({ pagina: 1, pageSize: 12 });
    expect(FavouriteListQuerySchema.safeParse({ pagina: "0" }).success).toBe(false);
    expect(FavouriteListQuerySchema.safeParse({ pageSize: "25" }).success).toBe(false);
    expect(FavouriteListQuerySchema.safeParse({ user_id: ATHLETE_ID }).success).toBe(false);

    expect(
      FavouriteToggleResponseSchema.parse({ eventId: VALID_EVENT_ID, isFavourite: true }),
    ).toEqual({ eventId: VALID_EVENT_ID, isFavourite: true });
    expect(
      FavouriteToggleResponseSchema.safeParse({
        eventId: VALID_EVENT_ID,
        isFavourite: true,
        userId: ATHLETE_ID,
      }).success,
    ).toBe(false);
    expect(
      FavouriteListResponseSchema.parse({
        items: [{ ...SAMPLE_EVENT, isFavourite: true }],
        pagina: 1,
        pageSize: 12,
        totalItems: 1,
        totalPages: 1,
      }).totalItems,
    ).toBe(1);

    expect(
      extractFavouriteListQuery(
        new URL(`${APP_URL}/api/v1/catalog/favourites?pagina=2&pageSize=6`),
      ),
    ).toEqual({ pagina: "2", pageSize: "6" });
    expect(() =>
      extractFavouriteListQuery(new URL(`${APP_URL}/api/v1/catalog/favourites?q=trail`)),
    ).toThrow(CatalogDomainError);
    expect(() =>
      extractFavouriteListQuery(new URL(`${APP_URL}/api/v1/catalog/favourites?pagina=1&pagina=2`)),
    ).toThrow(CatalogDomainError);
  });

  it("enforces RBAC, idempotency, rate limits and zero-PII logging in addFavourite and removeFavourite", async () => {
    const logSpy = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    const repo = createFakeRepo();
    const rateLimiter = createInMemoryRateLimiter();

    await expect(
      addFavourite(VALID_EVENT_ID, {
        actor: createAnonymousActorContext(),
        catalogRepository: repo,
        rateLimiter,
        correlationId: CORR_ID,
      }),
    ).rejects.toMatchObject({ httpStatus: 401, code: "UNAUTHORIZED" });

    await expect(
      addFavourite(VALID_EVENT_ID, {
        actor: makeAdminActor(),
        catalogRepository: repo,
        rateLimiter,
        correlationId: CORR_ID,
      }),
    ).rejects.toMatchObject({ httpStatus: 403, code: "FORBIDDEN" });

    for (const orgRole of [undefined, "ORG_OWNER", "ORG_MANAGER", "ORG_VIEWER"] as const) {
      const res = await addFavourite(VALID_EVENT_ID, {
        actor: makeAthleteActor(ATHLETE_ID, orgRole),
        catalogRepository: repo,
        rateLimiter,
        correlationId: CORR_ID,
      });
      expect(res).toEqual({ eventId: VALID_EVENT_ID, isFavourite: true });
    }

    const replayRepo = createFakeRepo([SAMPLE_EVENT], 1, SAMPLE_DETAIL, {
      addResult: { eventEligible: true, created: false },
    });
    expect(
      await addFavourite(VALID_EVENT_ID, {
        actor: makeAthleteActor(),
        catalogRepository: replayRepo,
        rateLimiter,
        correlationId: CORR_ID,
      }),
    ).toEqual({ eventId: VALID_EVENT_ID, isFavourite: true });

    await expect(
      addFavourite("bad-uuid", {
        actor: makeAthleteActor(),
        catalogRepository: repo,
        rateLimiter,
        correlationId: CORR_ID,
      }),
    ).rejects.toMatchObject({
      httpStatus: 404,
      code: "NOT_FOUND",
      messageKey: "oak.errors.resource.notFound",
    });

    const ineligibleRepo = createFakeRepo([SAMPLE_EVENT], 1, SAMPLE_DETAIL, {
      addResult: { eventEligible: false, created: false },
    });
    await expect(
      addFavourite(VALID_EVENT_ID, {
        actor: makeAthleteActor(),
        catalogRepository: ineligibleRepo,
        rateLimiter,
        correlationId: CORR_ID,
      }),
    ).rejects.toMatchObject({
      httpStatus: 404,
      code: "NOT_FOUND",
      messageKey: "oak.errors.resource.notFound",
    });

    await expect(
      removeFavourite(VALID_EVENT_ID, {
        actor: createAnonymousActorContext(),
        catalogRepository: repo,
        rateLimiter,
        correlationId: CORR_ID,
      }),
    ).rejects.toMatchObject({ httpStatus: 401, code: "UNAUTHORIZED" });

    await expect(
      removeFavourite(VALID_EVENT_ID, {
        actor: makeAdminActor(),
        catalogRepository: repo,
        rateLimiter,
        correlationId: CORR_ID,
      }),
    ).rejects.toMatchObject({ httpStatus: 403, code: "FORBIDDEN" });

    const absentRepo = createFakeRepo([SAMPLE_EVENT], 1, SAMPLE_DETAIL, {
      removeResult: { removed: false },
    });
    expect(
      await removeFavourite(VALID_EVENT_ID, {
        actor: makeAthleteActor(),
        catalogRepository: absentRepo,
        rateLimiter,
        correlationId: CORR_ID,
      }),
    ).toEqual({ eventId: VALID_EVENT_ID, isFavourite: false });

    await expect(
      removeFavourite("not-a-uuid", {
        actor: makeAthleteActor(),
        catalogRepository: repo,
        rateLimiter,
        correlationId: CORR_ID,
      }),
    ).rejects.toMatchObject({
      httpStatus: 422,
      code: "VALIDATION_ERROR",
      fieldErrors: [expect.objectContaining({ field: "eventId", code: "INVALID_EVENT_ID" })],
    });

    const writeLimiter = createInMemoryRateLimiter();
    for (let i = 0; i < 30; i += 1) {
      assertAthleteWriteRateLimit(writeLimiter, "hashed-user");
    }
    expect(() => assertAthleteWriteRateLimit(writeLimiter, "hashed-user")).toThrow(
      CatalogDomainError,
    );

    const limitedWrite = createInMemoryRateLimiter();
    for (let i = 0; i < 30; i += 1) {
      await addFavourite(VALID_EVENT_ID, {
        actor: makeAthleteActor(),
        catalogRepository: repo,
        rateLimiter: limitedWrite,
        correlationId: CORR_ID,
      });
    }
    await expect(
      removeFavourite(VALID_EVENT_ID, {
        actor: makeAthleteActor(),
        catalogRepository: repo,
        rateLimiter: limitedWrite,
        correlationId: CORR_ID,
      }),
    ).rejects.toMatchObject({ httpStatus: 429, code: "TOO_MANY_REQUESTS" });

    const logged = logSpy.mock.calls.map((c) => String(c[0])).join("");
    expect(logged).toContain("catalog.favourite.added");
    expect(logged).toContain("catalog.favourite.removed");
    expect(logged).not.toContain(ATHLETE_ID);
    expect(logged).not.toContain("@");
  });

  it("enforces RBAC, validation, strict DTO, rate limits and zero-PII logging in listMyFavourites", async () => {
    const logSpy = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    const favItem: PublicEventSummary = { ...SAMPLE_EVENT, isFavourite: true };
    const repo = createFakeRepo([favItem], 3);
    const rateLimiter = createInMemoryRateLimiter();

    await expect(
      listMyFavourites(
        {},
        {
          actor: createAnonymousActorContext(),
          catalogRepository: repo,
          rateLimiter,
          correlationId: CORR_ID,
          nowUtc: FIXED_NOW,
        },
      ),
    ).rejects.toMatchObject({ httpStatus: 401, code: "UNAUTHORIZED" });

    await expect(
      listMyFavourites(
        {},
        {
          actor: makeAdminActor(),
          catalogRepository: repo,
          rateLimiter,
          correlationId: CORR_ID,
          nowUtc: FIXED_NOW,
        },
      ),
    ).rejects.toMatchObject({ httpStatus: 403, code: "FORBIDDEN" });

    const listResult = await listMyFavourites(
      { pagina: "2", pageSize: "2" },
      {
        actor: makeAthleteActor(),
        catalogRepository: repo,
        rateLimiter,
        correlationId: CORR_ID,
        nowUtc: FIXED_NOW,
      },
    );
    expect(listResult).toEqual({
      items: [favItem],
      pagina: 2,
      pageSize: 2,
      totalItems: 3,
      totalPages: 2,
    });

    await expect(
      listMyFavourites(
        { pagina: "0", pageSize: "25", user_id: ATHLETE_ID },
        {
          actor: makeAthleteActor(),
          catalogRepository: repo,
          rateLimiter,
          correlationId: CORR_ID,
          nowUtc: FIXED_NOW,
        },
      ),
    ).rejects.toMatchObject({
      httpStatus: 422,
      code: "VALIDATION_ERROR",
      fieldErrors: expect.arrayContaining([
        expect.objectContaining({ field: "pagina", code: "INVALID_PAGE" }),
        expect.objectContaining({ field: "pageSize", code: "INVALID_PAGE_SIZE" }),
        expect.objectContaining({ field: "query", code: "INVALID_FIELD" }),
      ]),
    });

    await expect(
      listMyFavourites(
        { pagina: "1" },
        {
          actor: makeAthleteActor(),
          catalogRepository: createFakeRepo([
            { ...favItem, internalNotes: "forbidden" } as PublicEventSummary,
          ]),
          rateLimiter,
          correlationId: CORR_ID,
          nowUtc: FIXED_NOW,
        },
      ),
    ).rejects.toThrow();

    await expect(
      listMyFavourites(
        { pagina: "1" },
        {
          actor: makeAthleteActor(),
          catalogRepository: repo,
          rateLimiter,
          correlationId: CORR_ID,
          nowUtc: FIXED_NOW,
        },
      ),
    ).resolves.toMatchObject({ pagina: 1 });

    const readLimiter = createInMemoryRateLimiter();
    for (let i = 0; i < 60; i += 1) {
      assertAthleteReadRateLimit(readLimiter, "hashed-reader");
    }
    expect(() => assertAthleteReadRateLimit(readLimiter, "hashed-reader")).toThrow(
      CatalogDomainError,
    );

    const logged = logSpy.mock.calls.map((c) => String(c[0])).join("");
    expect(logged).toContain("catalog.favourites.listed");
    expect(logged).not.toContain(ATHLETE_ID);
    expect(logged).not.toContain("@");
  });

  it("executes favourite repository SQL with strict RLS actor checks, deterministic ordering and exif filtering", async () => {
    const emptyQueries: Array<{ sql: string; params: readonly unknown[] }> = [];
    const emptyExecutor: DbExecutor = {
      driver: "pg",
      async query<R extends Record<string, unknown>>() {
        return { rows: [] as R[], rowCount: 0 };
      },
      async transaction<T>(fn: (tx: DbTransaction) => Promise<T>): Promise<T> {
        return fn({
          async query<R extends Record<string, unknown>>() {
            return { rows: [] as R[], rowCount: 0 };
          },
        });
      },
      async close(): Promise<void> {
        return undefined;
      },
    };
    const emptyRepo = createPgCatalogRepository(emptyExecutor);
    await expect(
      emptyRepo.listMyFavourites({
        actor: { role: "ANONYMOUS", userId: null },
        referenceNowUtc: FIXED_NOW,
        limit: 12,
        offset: 0,
      }),
    ).rejects.toMatchObject({ httpStatus: 401, code: "UNAUTHORIZED" });
    await expect(
      emptyRepo.addFavourite({
        actor: { role: "ANONYMOUS", userId: null },
        eventId: VALID_EVENT_ID,
      }),
    ).rejects.toMatchObject({ httpStatus: 401, code: "UNAUTHORIZED" });
    await expect(
      emptyRepo.removeFavourite({
        actor: { role: "ANONYMOUS", userId: null },
        eventId: VALID_EVENT_ID,
      }),
    ).rejects.toMatchObject({ httpStatus: 401, code: "UNAUTHORIZED" });

    expect(
      await emptyRepo.listMyFavourites({
        actor: { role: "AUTHENTICATED", userId: ATHLETE_ID },
        referenceNowUtc: FIXED_NOW,
        limit: 12,
        offset: 0,
      }),
    ).toEqual({ items: [], totalItems: 0 });
    expect(
      await emptyRepo.addFavourite({
        actor: { role: "AUTHENTICATED", userId: ATHLETE_ID },
        eventId: VALID_EVENT_ID,
      }),
    ).toEqual({ eventEligible: false, created: false });
    expect(
      await emptyRepo.removeFavourite({
        actor: { role: "AUTHENTICATED", userId: ATHLETE_ID },
        eventId: VALID_EVENT_ID,
      }),
    ).toEqual({ removed: false });

    const fakeTx: DbTransaction = {
      async query<R extends Record<string, unknown>>(sql: string, params: readonly unknown[] = []) {
        emptyQueries.push({ sql, params });
        if (sql.includes("COUNT(*)")) {
          return { rows: [{ total_items: "1" }] as unknown as R[], rowCount: 1 };
        }
        if (sql.includes("true AS is_favourite")) {
          return {
            rows: [
              {
                id: SAMPLE_EVENT.id,
                slug: SAMPLE_EVENT.slug,
                title: SAMPLE_EVENT.title,
                discipline: SAMPLE_EVENT.discipline,
                status: SAMPLE_EVENT.status,
                region: SAMPLE_EVENT.region,
                municipality: SAMPLE_EVENT.municipality,
                location_name: SAMPLE_EVENT.locationName,
                starts_at_utc: SAMPLE_EVENT.startsAtUtc,
                registration_closes_at_utc: SAMPLE_EVENT.registrationClosesAtUtc,
                timezone: SAMPLE_EVENT.timezone,
                min_total_cents: "2350",
                currency: "EUR",
                min_distance_meters: "14000",
                max_distance_meters: "28000",
                levels: ["AVANZADO", "MEDIO"],
                total_remaining_spots: "191",
                organization_display_name: SAMPLE_EVENT.organizationDisplayName,
                is_favourite: true,
                tm_id: null,
                tm_sort_order: null,
                tm_storage_path: null,
                tm_mime_type: null,
                tm_size_bytes: null,
                tm_width_px: null,
                tm_height_px: null,
                tm_exif_stripped: null,
                tm_is_decorative: null,
                tm_alt_text: null,
                tm_rights_owner: null,
                tm_provenance_note: null,
              },
            ] as unknown as R[],
            rowCount: 1,
          };
        }
        if (sql.includes("ON CONFLICT (user_id, event_id) DO NOTHING")) {
          return {
            rows: [{ is_eligible: true, was_inserted: true }] as unknown as R[],
            rowCount: 1,
          };
        }
        if (sql.includes("DELETE FROM public.favourites")) {
          return { rows: [{ event_id: VALID_EVENT_ID }] as unknown as R[], rowCount: 1 };
        }
        return { rows: [] as R[], rowCount: 0 };
      },
    };
    const fakeDb: DbExecutor = {
      driver: "pg",
      async query<R extends Record<string, unknown>>(sql: string, params: readonly unknown[] = []) {
        return fakeTx.query<R>(sql, params);
      },
      async transaction<T>(fn: (tx: DbTransaction) => Promise<T>): Promise<T> {
        return fn(fakeTx);
      },
      async close(): Promise<void> {
        return undefined;
      },
    };
    const repo = createPgCatalogRepository(fakeDb);
    const listPage = await repo.listMyFavourites({
      actor: { role: "AUTHENTICATED", userId: ATHLETE_ID },
      referenceNowUtc: FIXED_NOW,
      limit: 12,
      offset: 0,
    });
    expect(listPage.totalItems).toBe(1);
    expect(listPage.items[0]?.isFavourite).toBe(true);
    expect(
      await repo.addFavourite({
        actor: { role: "AUTHENTICATED", userId: ATHLETE_ID },
        eventId: VALID_EVENT_ID,
      }),
    ).toEqual({ eventEligible: true, created: true });
    expect(
      await repo.removeFavourite({
        actor: { role: "AUTHENTICATED", userId: ATHLETE_ID },
        eventId: VALID_EVENT_ID,
      }),
    ).toEqual({ removed: true });

    const allSql = emptyQueries.map((q) => q.sql).join("\n");
    expect(allSql).toContain("ORDER BY f.created_at_utc DESC, e.starts_at_utc ASC, e.id ASC");
    expect(allSql).toContain("m.exif_stripped = true");
    expect(allSql).toContain("o.status = 'ACTIVE'");
    expect(allSql).toContain("e.status = 'PUBLISHED'");
    expect(allSql).toContain("ON CONFLICT (user_id, event_id) DO NOTHING");
    expect(allSql).not.toContain("event_private_ops");
  });

  it("enforces same-origin CSRF, fail-closed actor resolution, private headers, rate limits and route handlers", async () => {
    vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    const repo = createFakeRepo([{ ...SAMPLE_EVENT, isFavourite: true }]);
    const rateLimiter = createInMemoryRateLimiter();
    const actor = makeAthleteActor();

    const listOk = await executeListFavouritesRoute(
      new Request(`${APP_URL}/api/v1/catalog/favourites?pagina=1&pageSize=12`, {
        headers: { "x-correlation-id": CORR_ID },
      }),
      { actor, catalogRepository: repo, rateLimiter, nowUtc: FIXED_NOW },
    );
    expect(listOk.status).toBe(200);
    expect(listOk.headers["Cache-Control"]).toBe("private, no-store");
    expect(listOk.headers.Vary).toBe("Cookie");
    expect(listOk.headers["x-correlation-id"]).toBe(CORR_ID);
    expect(listOk.headers["x-oak-correlation-id"]).toBe(CORR_ID);

    const putOk = await executeAddFavouriteRoute(
      makeMutationReq("PUT", VALID_EVENT_ID),
      VALID_EVENT_ID,
      {
        actor,
        catalogRepository: repo,
        rateLimiter,
        appUrl: APP_URL,
        appEnv: "test",
      },
    );
    expect(putOk.status).toBe(200);
    expect(putOk.body).toEqual({ eventId: VALID_EVENT_ID, isFavourite: true });
    expect(putOk.headers["Cache-Control"]).toBe("private, no-store");
    expect(putOk.headers.Vary).toBe("Cookie");

    const delOk = await executeRemoveFavouriteRoute(
      makeMutationReq("DELETE", VALID_EVENT_ID),
      VALID_EVENT_ID,
      {
        actor,
        catalogRepository: repo,
        rateLimiter,
        appUrl: APP_URL,
        appEnv: "test",
      },
    );
    expect(delOk.status).toBe(200);
    expect(delOk.body).toEqual({ eventId: VALID_EVENT_ID, isFavourite: false });

    const csrfPut = await executeAddFavouriteRoute(
      makeMutationReq("PUT", VALID_EVENT_ID, {
        origin: "https://evil.invalid",
        "sec-fetch-site": "cross-site",
      }),
      VALID_EVENT_ID,
      {
        actor,
        catalogRepository: repo,
        rateLimiter,
        appUrl: APP_URL,
        appEnv: "test",
      },
    );
    expect(csrfPut.status).toBe(403);
    expect(csrfPut.headers["Cache-Control"]).toBe("private, no-store");

    const csrfDel = await executeRemoveFavouriteRoute(
      makeMutationReq("DELETE", VALID_EVENT_ID, { origin: "null" }),
      VALID_EVENT_ID,
      {
        actor,
        catalogRepository: repo,
        rateLimiter,
        appUrl: APP_URL,
        appEnv: "test",
      },
    );
    expect(csrfDel.status).toBe(403);

    const anonList = await executeListFavouritesRoute(
      new Request(`${APP_URL}/api/v1/catalog/favourites`),
      { catalogRepository: repo, rateLimiter },
    );
    expect(anonList.status).toBe(401);

    const adminList = await executeListFavouritesRoute(
      new Request(`${APP_URL}/api/v1/catalog/favourites`),
      { actor: makeAdminActor(), catalogRepository: repo, rateLimiter },
    );
    expect(adminList.status).toBe(403);

    const throwingAuthGateway = {
      async getSessionUser() {
        throw new Error("auth down");
      },
      async signUp() {
        throw new Error("unused");
      },
      async signInWithPassword() {
        throw new Error("unused");
      },
      async resetPasswordForEmail() {
        throw new Error("unused");
      },
      async signOut() {
        throw new Error("unused");
      },
    };
    const failedClosed = await executeListFavouritesRoute(
      new Request(`${APP_URL}/api/v1/catalog/favourites`, {
        headers: { cookie: "sb-oak-auth-token=synthetic" },
      }),
      {
        catalogRepository: repo,
        rateLimiter,
        identityOverrides: { appUrl: APP_URL, appEnv: "test", authGateway: throwingAuthGateway },
      },
    );
    expect(failedClosed.status).toBe(500);

    const anonWriteLimiter = createInMemoryRateLimiter();
    for (let i = 0; i < 30; i += 1) {
      await executeAddFavouriteRoute(
        makeMutationReq("PUT", VALID_EVENT_ID, { "x-forwarded-for": "198.51.100.200" }),
        VALID_EVENT_ID,
        {
          catalogRepository: repo,
          rateLimiter: anonWriteLimiter,
          appUrl: APP_URL,
          appEnv: "test",
        },
      );
    }
    const anonWrite429 = await executeAddFavouriteRoute(
      makeMutationReq("PUT", VALID_EVENT_ID, { "x-forwarded-for": "198.51.100.200" }),
      VALID_EVENT_ID,
      {
        catalogRepository: repo,
        rateLimiter: anonWriteLimiter,
        appUrl: APP_URL,
        appEnv: "test",
      },
    );
    expect(anonWrite429.status).toBe(429);
    expect(Number(anonWrite429.headers["Retry-After"])).toBeGreaterThanOrEqual(1);

    vi.stubEnv("NEXT_PUBLIC_APP_URL", APP_URL);
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:54321");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "synthetic-anon-key");

    const nextGet = await GET_FAVOURITES(new Request(`${APP_URL}/api/v1/catalog/favourites`));
    expect(nextGet.status).toBe(401);
    expect(nextGet.headers.get("Cache-Control")).toBe("private, no-store");
    expect(nextGet.headers.get("Vary")).toBe("Cookie");

    const nextPut = await PUT_FAVOURITE(makeMutationReq("PUT", VALID_EVENT_ID), {
      params: Promise.resolve({ eventId: VALID_EVENT_ID }),
    });
    expect(nextPut.status).toBe(401);

    const nextDel = await DELETE_FAVOURITE(makeMutationReq("DELETE", VALID_EVENT_ID), {
      params: Promise.resolve({ eventId: VALID_EVENT_ID }),
    });
    expect(nextDel.status).toBe(401);

    const bypassToken = ["withSystem", "BypassTx"].join("");
    const adminClientToken = ["admin", "client"].join("-");
    const favSources = [
      fs.readFileSync(
        path.resolve(process.cwd(), "src/app/api/v1/catalog/favourites/route.ts"),
        "utf8",
      ),
      fs.readFileSync(
        path.resolve(process.cwd(), "src/app/api/v1/catalog/favourites/[eventId]/route.ts"),
        "utf8",
      ),
      fs.readFileSync(
        path.resolve(process.cwd(), "src/modules/catalog/application/list-my-favourites.ts"),
        "utf8",
      ),
      fs.readFileSync(
        path.resolve(process.cwd(), "src/modules/catalog/application/add-favourite.ts"),
        "utf8",
      ),
      fs.readFileSync(
        path.resolve(process.cwd(), "src/modules/catalog/application/remove-favourite.ts"),
        "utf8",
      ),
    ];
    for (const source of favSources) {
      expect(source).not.toContain(bypassToken);
      expect(source).not.toContain(adminClientToken);
      expect(source).not.toContain("event_private_ops");
    }
  });

  it("supports getPublicEventDetailById with UUID validation, rate limiting, optional repo guard and SQL parity (AMB-P408-01)", async () => {
    vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    const repo = createFakeRepo([SAMPLE_EVENT], 1, SAMPLE_DETAIL);
    const rateLimiter = createInMemoryRateLimiter();
    const validId = SAMPLE_DETAIL.id.toUpperCase();

    const detail = await getPublicEventDetailById(validId, {
      actor: createAnonymousActorContext(),
      catalogRepository: repo,
      rateLimiter,
      clientIp: "198.51.100.77",
      correlationId: "b1000000-0000-4000-8000-000000000099",
      nowUtc: FIXED_NOW,
    });
    expect(detail.id).toBe(SAMPLE_DETAIL.id);
    expect(repo.calls[0]).toMatchObject({ eventId: SAMPLE_DETAIL.id });

    await expect(
      getPublicEventDetailById("not-a-uuid", {
        actor: createAnonymousActorContext(),
        catalogRepository: repo,
        rateLimiter,
        clientIp: "198.51.100.77",
        correlationId: "b1000000-0000-4000-8000-000000000099",
        nowUtc: FIXED_NOW,
      }),
    ).rejects.toMatchObject({ httpStatus: 404, code: "NOT_FOUND" });

    const missingRepo = createFakeRepo([SAMPLE_EVENT], 1, null);
    await expect(
      getPublicEventDetailById(SAMPLE_DETAIL.id, {
        actor: buildAuthenticatedActorContext({
          userId: "20000000-0000-4000-8000-000000000001",
          platformRole: "ATHLETE",
          mfaVerified: false,
          lastAuthAtUtc: FIXED_NOW.toISOString(),
          activeOrganizations: [],
        }),
        catalogRepository: missingRepo,
        rateLimiter,
        clientIp: "198.51.100.77",
        correlationId: "b1000000-0000-4000-8000-000000000099",
        nowUtc: FIXED_NOW,
        enforceRateLimit: false,
      }),
    ).rejects.toMatchObject({ httpStatus: 404, code: "NOT_FOUND" });

    const repoWithoutOptionalMethod: CatalogRepository = {
      listPublishedEvents: repo.listPublishedEvents,
      getPublicEventDetailBySlug: repo.getPublicEventDetailBySlug,
      listMyFavourites: repo.listMyFavourites,
      addFavourite: repo.addFavourite,
      removeFavourite: repo.removeFavourite,
    };
    await expect(
      getPublicEventDetailById(SAMPLE_DETAIL.id, {
        actor: createAnonymousActorContext(),
        catalogRepository: repoWithoutOptionalMethod,
        rateLimiter,
        clientIp: "198.51.100.77",
        correlationId: "b1000000-0000-4000-8000-000000000099",
        nowUtc: FIXED_NOW,
        enforceRateLimit: false,
      }),
    ).rejects.toThrow("getPublicEventDetailById");

    const { executor, queries } = createFakeDbExecutor({ countRows: [], listRows: [] });
    const pgRepo = createPgCatalogRepository(executor);
    const notFoundFromDb = await pgRepo.getPublicEventDetailById?.({
      actor: { role: "ANONYMOUS", userId: null },
      eventId: SAMPLE_DETAIL.id,
      referenceNowUtc: FIXED_NOW,
    });
    expect(notFoundFromDb).toBeNull();
    const selectQuery = queries.find((q) => q.sql.includes("FROM public.events"));
    expect(selectQuery?.sql).toContain("e.id = $1::uuid");
    expect(selectQuery?.sql).toContain("o.status = 'ACTIVE'");
  });
});
