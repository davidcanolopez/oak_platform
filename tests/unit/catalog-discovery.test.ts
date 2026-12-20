import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { assertNoBannedMockData } from "../../data/fixtures/schema";
import { GET } from "@/app/api/v1/catalog/events/route";
import {
  buildDefaultAppliedFilters,
  CATALOG_RATE_LIMIT_POLICIES,
  CatalogDomainError,
  catalogRateLimitExceededError,
  catalogValidationError,
  computePaginationOffset,
  computeTotalPages,
  createPgCatalogRepository,
  executeCatalogSearchRoute,
  extractCatalogPaginationQuery,
  getDefaultCatalogRateLimiter,
  isEventEligibleForPublicCatalog,
  isStrictUtcTimestamp,
  isValidKebabSlug,
  isValidMadridMunicipality,
  MADRID_MUNICIPALITIES_NORMALIZED,
  normalizeCatalogText,
  parseStrictPositiveInteger,
  resetCatalogRateLimiterForTests,
  searchPublishedEvents,
  sortUniqueEventLevels,
  type CatalogRepository,
} from "@/modules/catalog";
import {
  buildAuthenticatedActorContext,
  createAnonymousActorContext,
  createInMemoryRateLimiter,
} from "@/modules/identity";
import {
  PublicCatalogPaginationQuerySchema,
  PublicCatalogSearchResponseSchema,
  PublicEventSummarySchema,
  type PublicEventSummary,
} from "@/shared/contracts/catalog";
import { OakHttpError } from "@/shared/contracts/http-errors";
import type { DbExecutor, DbTransaction } from "@/shared/infrastructure/db";

const FIXED_NOW = new Date("2026-12-20T12:00:00.000Z");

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

function createFakeRepo(
  items: readonly PublicEventSummary[] = [SAMPLE_EVENT],
  totalItems: number = items.length,
): CatalogRepository & { calls: unknown[] } {
  const calls: unknown[] = [];
  return {
    calls,
    async listPublishedEvents(input) {
      calls.push(input);
      return { items, totalItems };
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
