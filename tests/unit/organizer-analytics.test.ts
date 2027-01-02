import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildAuthenticatedActorContext,
  createAnonymousActorContext,
  createInMemoryRateLimiter,
  resetAuthRateLimiterForTests,
  type AuthenticatedActorContext,
  type OrgRole,
} from "@/modules/identity";
import type { OrganizationRepository } from "@/modules/organization";
import {
  analyticsEventHasNoCapacityError,
  AnalyticsEventIdParamSchema,
  analyticsNumericOverflowError,
  AnalyticsOrganizationIdParamSchema,
  buildEventAnalyticsResponse,
  buildOrganizerWorkspaceSummaryResponse,
  computeOccupancyPercentage,
  createPgOrganizerAnalyticsRepository,
  EventAnalyticsQuerySchema,
  executeGetEventAnalyticsRoute,
  executeGetOrganizerWorkspaceSummaryRoute,
  getEventAnalytics,
  getOrganizerWorkspaceSummary,
  OrganizerOpsDomainError,
  OrganizerSummaryQuerySchema,
  parsePgNonNegativeSafeInt,
  TEST_MODE_NOTICE_ES,
  type EventAnalyticsRepoResult,
  type OrganizerAnalyticsRepository,
  type OrganizerEventsRepository,
} from "@/modules/organizer-ops";
import { GET as summaryRouteGet } from "@/app/api/v1/pro/organizations/[organizationId]/summary/route";
import { GET as analyticsRouteGet } from "@/app/api/v1/pro/events/[eventId]/analytics/route";
import { OakHttpError } from "@/shared/contracts/http-errors";
import type { DbExecutor, DbTransaction } from "@/shared/infrastructure/db";

const IDS = {
  org1: "10000000-0000-4000-8000-000000000001",
  org2: "10000000-0000-4000-8000-000000000002",
  owner: "20000000-0000-4000-8000-000000000003",
  manager: "20000000-0000-4000-8000-000000000501",
  viewer: "20000000-0000-4000-8000-000000000502",
  admin: "20000000-0000-4000-8000-000000000008",
  event1: "40000000-0000-4000-8000-000000000001",
  mod1: "50000000-0000-4000-8000-000000000001",
  corr1: "d5090000-0000-4000-8000-000000000001",
} as const;

const NOW = new Date("2026-12-31T10:00:00.000Z");
const APP_URL = "http://localhost:3000";

function makeActor(
  userId: string,
  orgRole?: OrgRole,
  organizationId: string = IDS.org1,
  platformRole: "ATHLETE" | "ADMIN" = "ATHLETE",
): AuthenticatedActorContext {
  return buildAuthenticatedActorContext({
    userId,
    platformRole,
    mfaVerified: platformRole === "ADMIN",
    lastAuthAtUtc: NOW.toISOString(),
    activeOrganizations: orgRole
      ? [
          {
            organizationId,
            slug: "club-demo",
            displayName: "Club Demo",
            orgRole,
          },
        ]
      : [],
    nowUtc: NOW,
  });
}

function makeOrgRepo(role: OrgRole | null = "ORG_OWNER"): OrganizationRepository {
  return {
    getActorMembershipForOrganization: vi.fn(async (_userId, organizationId) =>
      role
        ? {
            organizationId,
            orgRole: role,
            status: "ACTIVE" as const,
            slug: "club-demo",
            displayName: "Club Demo",
          }
        : null,
    ),
  } as unknown as OrganizationRepository;
}

function makeEventsRepo(
  ownership: Awaited<ReturnType<OrganizerEventsRepository["findEventOwnershipHeader"]>> = {
    kind: "found",
    event: { id: IDS.event1, organizationId: IDS.org1, status: "PUBLISHED" },
  },
): Pick<OrganizerEventsRepository, "findEventOwnershipHeader"> {
  return {
    findEventOwnershipHeader: vi.fn(async () => ownership),
  };
}

function sampleSummary(
  overrides: Partial<Parameters<typeof buildOrganizerWorkspaceSummaryResponse>[0]> = {},
) {
  return buildOrganizerWorkspaceSummaryResponse({
    organizationId: IDS.org1,
    displayName: "Club Sierra Demo",
    totalEventsCount: 6,
    publishedEventsCount: 3,
    draftEventsCount: 1,
    confirmedRegistrationsCount: 2,
    grossTestRevenueCents: 7850,
    refundedTestRevenueCents: 2650,
    ...overrides,
  });
}

function sampleAnalytics(
  overrides: Partial<Parameters<typeof buildEventAnalyticsResponse>[0]> = {},
) {
  return buildEventAnalyticsResponse({
    eventId: IDS.event1,
    confirmedCount: 1,
    pendingPaymentCount: 2,
    cancelledCount: 1,
    refundedCount: 1,
    capacityLimit: 120,
    reservedCount: 45,
    grossTestRevenueCents: 5700,
    refundedTestRevenueCents: 2200,
    ...overrides,
  });
}

function makeAnalyticsRepo(
  options: {
    readonly summary?: ReturnType<typeof sampleSummary> | null;
    readonly analytics?: EventAnalyticsRepoResult;
  } = {},
): OrganizerAnalyticsRepository {
  return {
    getOrganizerWorkspaceSummary: vi.fn(async () =>
      "summary" in options ? (options.summary ?? null) : sampleSummary(),
    ),
    getEventAnalytics: vi.fn(
      async (): Promise<EventAnalyticsRepoResult> =>
        options.analytics ?? { kind: "ok", analytics: sampleAnalytics() },
    ),
  };
}

function makeMockDbExecutor(
  handler: (sql: string, params?: readonly unknown[]) => { rows: Record<string, unknown>[] },
): DbExecutor {
  const tx: DbTransaction = {
    async query<T>(sql: string, params?: readonly unknown[]) {
      const res = handler(sql, params);
      return { rows: res.rows as T[], rowCount: res.rows.length };
    },
  };
  return {
    driver: "pglite",
    query: tx.query,
    async transaction<T>(fn: (transaction: DbTransaction) => Promise<T>): Promise<T> {
      return fn(tx);
    },
    async close(): Promise<void> {
      return undefined;
    },
  };
}

function getReq(reqPath: string, correlationId: string = IDS.corr1): Request {
  return new Request(`${APP_URL}${reqPath}`, {
    method: "GET",
    headers: { "x-correlation-id": correlationId },
  });
}

describe("organizer-analytics domain", () => {
  beforeEach(() => {
    resetAuthRateLimiterForTests();
  });

  it("exposes exact Spanish testModeNoticeEs literal (AMB-P509-06)", () => {
    expect(TEST_MODE_NOTICE_ES).toBe(
      "Importes simulados en modo de prueba (EUR). No representan cobros reales ni incluyen reembolsos automáticos por conflicto tardío de Stripe.",
    );
  });

  it("validates UUID path and strict query schemas", () => {
    expect(AnalyticsOrganizationIdParamSchema.parse(IDS.org1.toUpperCase())).toBe(IDS.org1);
    expect(AnalyticsEventIdParamSchema.parse(IDS.event1.toUpperCase())).toBe(IDS.event1);
    expect(AnalyticsOrganizationIdParamSchema.safeParse("not-a-uuid").success).toBe(false);
    expect(AnalyticsEventIdParamSchema.safeParse("not-a-uuid").success).toBe(false);

    expect(OrganizerSummaryQuerySchema.safeParse({}).success).toBe(true);
    expect(OrganizerSummaryQuerySchema.safeParse({ extra: "1" }).success).toBe(false);

    expect(EventAnalyticsQuerySchema.parse({})).toEqual({});
    expect(EventAnalyticsQuerySchema.parse({ modalidadId: IDS.mod1.toUpperCase() })).toEqual({
      modalidadId: IDS.mod1,
    });
    expect(EventAnalyticsQuerySchema.safeParse({ modalidadId: "bad" }).success).toBe(false);
    expect(EventAnalyticsQuerySchema.safeParse({ modalidadId: "" }).success).toBe(false);
    expect(EventAnalyticsQuerySchema.safeParse({ extra: "1" }).success).toBe(false);
  });

  it("parses non-negative safe integers strictly before Number() conversion (AMB-P509-07)", () => {
    expect(parsePgNonNegativeSafeInt("0")).toBe(0);
    expect(parsePgNonNegativeSafeInt("2350")).toBe(2350);
    expect(parsePgNonNegativeSafeInt(String(Number.MAX_SAFE_INTEGER))).toBe(
      Number.MAX_SAFE_INTEGER,
    );
    expect(parsePgNonNegativeSafeInt(BigInt(0))).toBe(0);
    expect(parsePgNonNegativeSafeInt(BigInt(Number.MAX_SAFE_INTEGER))).toBe(
      Number.MAX_SAFE_INTEGER,
    );
    expect(parsePgNonNegativeSafeInt(0)).toBe(0);
    expect(parsePgNonNegativeSafeInt(42)).toBe(42);
    expect(parsePgNonNegativeSafeInt(Number.MAX_SAFE_INTEGER)).toBe(Number.MAX_SAFE_INTEGER);

    const invalidInputs: unknown[] = [
      "-1",
      "12.3",
      "1e5",
      " 1",
      "1 ",
      "",
      "abc",
      "9007199254740992",
      "999999999999999999999999",
      BigInt(-1),
      BigInt(Number.MAX_SAFE_INTEGER) + BigInt(1),
      -1,
      1.5,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.MAX_SAFE_INTEGER + 1,
      null,
      undefined,
      true,
      {},
      [],
    ];

    for (const bad of invalidInputs) {
      expect(() => parsePgNonNegativeSafeInt(bad)).toThrow(OrganizerOpsDomainError);
      try {
        parsePgNonNegativeSafeInt(bad);
      } catch (err) {
        const domainErr = err as OrganizerOpsDomainError;
        expect(domainErr.httpStatus).toBe(500);
        expect(domainErr.code).toBe("INTERNAL_ERROR");
        expect(domainErr.userMessageEs).not.toContain("9007199254740992");
      }
    }
  });

  it("computes clamped rounded occupancy percentage and rejects zero capacity (AMB-P509-04)", () => {
    expect(computeOccupancyPercentage(0, 100)).toBe(0);
    expect(computeOccupancyPercentage(1, 3)).toBe(33);
    expect(computeOccupancyPercentage(2, 3)).toBe(67);
    expect(computeOccupancyPercentage(45, 120)).toBe(38);
    expect(computeOccupancyPercentage(120, 120)).toBe(100);
    expect(computeOccupancyPercentage(150, 120)).toBe(100);

    for (const badCapacity of [0, -5, 1.5, Number.NaN]) {
      expect(() => computeOccupancyPercentage(0, badCapacity)).toThrow(OrganizerOpsDomainError);
      try {
        computeOccupancyPercentage(0, badCapacity);
      } catch (err) {
        const domainErr = err as OrganizerOpsDomainError;
        expect(domainErr.httpStatus).toBe(422);
        expect(domainErr.code).toBe("ANALYTICS_EVENT_HAS_NO_CAPACITY");
      }
    }

    for (const badReserved of [-1, 1.5, Number.NaN]) {
      expect(() => computeOccupancyPercentage(badReserved, 10)).toThrow(OrganizerOpsDomainError);
      try {
        computeOccupancyPercentage(badReserved, 10);
      } catch (err) {
        expect((err as OrganizerOpsDomainError).httpStatus).toBe(500);
      }
    }

    expect(analyticsEventHasNoCapacityError().code).toBe("ANALYTICS_EVENT_HAS_NO_CAPACITY");
    expect(analyticsNumericOverflowError().httpStatus).toBe(500);
  });

  it("builds strict summary and analytics DTOs with exact contract keys", () => {
    const summary = sampleSummary();
    expect(Object.keys(summary).sort()).toEqual([
      "confirmedRegistrationsCount",
      "currency",
      "displayName",
      "draftEventsCount",
      "grossTestRevenueCents",
      "organizationId",
      "publishedEventsCount",
      "refundedTestRevenueCents",
      "testModeNoticeEs",
      "totalEventsCount",
    ]);
    expect(summary.currency).toBe("EUR");
    expect(summary.testModeNoticeEs).toBe(TEST_MODE_NOTICE_ES);

    const analytics = sampleAnalytics();
    expect(Object.keys(analytics).sort()).toEqual([
      "cancelledCount",
      "capacityLimit",
      "confirmedCount",
      "currency",
      "eventId",
      "grossTestRevenueCents",
      "occupancyPercentage",
      "pendingPaymentCount",
      "refundedCount",
      "refundedTestRevenueCents",
      "reservedCount",
      "testModeNoticeEs",
    ]);
    expect(analytics.occupancyPercentage).toBe(38);
    expect(analytics.currency).toBe("EUR");
    expect(analytics.testModeNoticeEs).toBe(TEST_MODE_NOTICE_ES);
  });
});

describe("organizer-analytics application service", () => {
  beforeEach(() => {
    resetAuthRateLimiterForTests();
  });

  it.each(["ORG_OWNER", "ORG_MANAGER", "ORG_VIEWER"] as const)(
    "allows %s to read workspace summary and event analytics",
    async (role) => {
      const actor = makeActor(IDS.owner, role);
      const summary = await getOrganizerWorkspaceSummary(
        IDS.org1,
        {},
        {
          actor,
          organizationRepository: makeOrgRepo(role),
          organizerAnalyticsRepository: makeAnalyticsRepo(),
          rateLimiter: createInMemoryRateLimiter(),
          correlationId: IDS.corr1,
        },
      );
      expect(summary.organizationId).toBe(IDS.org1);

      const analytics = await getEventAnalytics(
        IDS.event1,
        { modalidadId: IDS.mod1 },
        {
          actor,
          organizationRepository: makeOrgRepo(role),
          organizerEventsRepository: makeEventsRepo(),
          organizerAnalyticsRepository: makeAnalyticsRepo(),
          rateLimiter: createInMemoryRateLimiter(),
          correlationId: IDS.corr1,
        },
      );
      expect(analytics.eventId).toBe(IDS.event1);
    },
  );

  it("enforces auth, RBAC, invalid params, repo error branches, and internal rate limit", async () => {
    await expect(
      getOrganizerWorkspaceSummary(
        IDS.org1,
        {},
        {
          actor: createAnonymousActorContext(),
          organizationRepository: makeOrgRepo(),
          organizerAnalyticsRepository: makeAnalyticsRepo(),
          rateLimiter: createInMemoryRateLimiter(),
          correlationId: IDS.corr1,
        },
      ),
    ).rejects.toMatchObject({ httpStatus: 401 });

    await expect(
      getOrganizerWorkspaceSummary(
        "invalid-uuid",
        {},
        {
          actor: makeActor(IDS.owner, "ORG_OWNER"),
          organizationRepository: makeOrgRepo(),
          organizerAnalyticsRepository: makeAnalyticsRepo(),
          rateLimiter: createInMemoryRateLimiter(),
          correlationId: IDS.corr1,
          enforceRateLimit: false,
        },
      ),
    ).rejects.toMatchObject({ httpStatus: 400, code: "MALFORMED_REQUEST" });

    await expect(
      getOrganizerWorkspaceSummary(
        IDS.org1,
        {},
        {
          actor: makeActor(IDS.owner, "ORG_OWNER"),
          organizationRepository: makeOrgRepo(),
          organizerAnalyticsRepository: makeAnalyticsRepo({ summary: null }),
          rateLimiter: createInMemoryRateLimiter(),
          correlationId: IDS.corr1,
        },
      ),
    ).rejects.toMatchObject({ httpStatus: 403 });

    await expect(
      getOrganizerWorkspaceSummary(
        IDS.org1,
        { any: "1" },
        {
          actor: makeActor(IDS.owner, "ORG_OWNER"),
          organizationRepository: makeOrgRepo(),
          organizerAnalyticsRepository: makeAnalyticsRepo(),
          rateLimiter: createInMemoryRateLimiter(),
          correlationId: IDS.corr1,
        },
      ),
    ).rejects.toBeInstanceOf(OakHttpError);

    await expect(
      getEventAnalytics(
        "invalid-uuid",
        {},
        {
          actor: makeActor(IDS.owner, "ORG_OWNER"),
          organizationRepository: makeOrgRepo(),
          organizerEventsRepository: makeEventsRepo(),
          organizerAnalyticsRepository: makeAnalyticsRepo(),
          rateLimiter: createInMemoryRateLimiter(),
          correlationId: IDS.corr1,
          enforceRateLimit: false,
        },
      ),
    ).rejects.toMatchObject({ httpStatus: 400, code: "MALFORMED_REQUEST" });

    await expect(
      getEventAnalytics(
        IDS.event1,
        {},
        {
          actor: makeActor(IDS.owner, "ORG_OWNER"),
          organizationRepository: makeOrgRepo(),
          organizerEventsRepository: makeEventsRepo({ kind: "no_active_org" }),
          organizerAnalyticsRepository: makeAnalyticsRepo(),
          rateLimiter: createInMemoryRateLimiter(),
          correlationId: IDS.corr1,
        },
      ),
    ).rejects.toMatchObject({ httpStatus: 403 });

    await expect(
      getEventAnalytics(
        IDS.event1,
        {},
        {
          actor: makeActor(IDS.owner, "ORG_OWNER"),
          organizationRepository: makeOrgRepo(),
          organizerEventsRepository: makeEventsRepo({ kind: "not_found" }),
          organizerAnalyticsRepository: makeAnalyticsRepo(),
          rateLimiter: createInMemoryRateLimiter(),
          correlationId: IDS.corr1,
        },
      ),
    ).rejects.toMatchObject({ httpStatus: 404 });

    await expect(
      getEventAnalytics(
        IDS.event1,
        {},
        {
          actor: makeActor(IDS.owner, "ORG_OWNER"),
          organizationRepository: makeOrgRepo(),
          organizerEventsRepository: makeEventsRepo(),
          organizerAnalyticsRepository: makeAnalyticsRepo({
            analytics: { kind: "event_not_found" },
          }),
          rateLimiter: createInMemoryRateLimiter(),
          correlationId: IDS.corr1,
        },
      ),
    ).rejects.toMatchObject({ httpStatus: 404 });

    await expect(
      getEventAnalytics(
        IDS.event1,
        { modalidadId: IDS.mod1 },
        {
          actor: makeActor(IDS.owner, "ORG_OWNER"),
          organizationRepository: makeOrgRepo(),
          organizerEventsRepository: makeEventsRepo(),
          organizerAnalyticsRepository: makeAnalyticsRepo({
            analytics: { kind: "modality_not_found" },
          }),
          rateLimiter: createInMemoryRateLimiter(),
          correlationId: IDS.corr1,
        },
      ),
    ).rejects.toMatchObject({ httpStatus: 404 });

    await expect(
      getEventAnalytics(
        IDS.event1,
        {},
        {
          actor: makeActor(IDS.admin, undefined, IDS.org1, "ADMIN"),
          organizationRepository: makeOrgRepo(null),
          organizerEventsRepository: makeEventsRepo(),
          organizerAnalyticsRepository: makeAnalyticsRepo(),
          rateLimiter: createInMemoryRateLimiter(),
          correlationId: IDS.corr1,
        },
      ),
    ).rejects.toMatchObject({ httpStatus: 403 });

    const limiter = createInMemoryRateLimiter();
    for (let i = 0; i < 60; i += 1) {
      await getEventAnalytics(
        IDS.event1,
        {},
        {
          actor: makeActor(IDS.owner, "ORG_OWNER"),
          organizationRepository: makeOrgRepo(),
          organizerEventsRepository: makeEventsRepo(),
          organizerAnalyticsRepository: makeAnalyticsRepo(),
          rateLimiter: limiter,
          correlationId: IDS.corr1,
        },
      );
    }
    await expect(
      getOrganizerWorkspaceSummary(
        IDS.org1,
        {},
        {
          actor: makeActor(IDS.owner, "ORG_OWNER"),
          organizationRepository: makeOrgRepo(),
          organizerAnalyticsRepository: makeAnalyticsRepo(),
          rateLimiter: limiter,
          correlationId: IDS.corr1,
        },
      ),
    ).rejects.toMatchObject({ httpStatus: 429, code: "TOO_MANY_REQUESTS" });
  });
});

describe("organizer-analytics repository (mock executor)", () => {
  it("executes read-only non-fan-out SQL and handles empty, modality, capacity=0, and overflow", async () => {
    const executedSql: string[] = [];
    const emptyRepo = createPgOrganizerAnalyticsRepository(
      makeMockDbExecutor((sql) => {
        executedSql.push(sql);
        return { rows: [] };
      }),
    );

    expect(
      await emptyRepo.getOrganizerWorkspaceSummary({
        actorUserId: IDS.owner,
        organizationId: IDS.org1,
      }),
    ).toBeNull();

    expect(
      await emptyRepo.getEventAnalytics({
        actorUserId: IDS.owner,
        organizationId: IDS.org1,
        eventId: IDS.event1,
      }),
    ).toEqual({ kind: "event_not_found" });

    for (const sql of executedSql) {
      expect(sql).not.toContain("payment_webhook_events");
      expect(sql).not.toContain("audit_logs");
      expect(sql).not.toContain("SELECT *");
    }

    const missingModRepo = createPgOrganizerAnalyticsRepository(
      makeMockDbExecutor((sql) => {
        if (sql.includes("FROM public.event_modalities em")) {
          return { rows: [] };
        }
        return { rows: [{ id: IDS.event1 }] };
      }),
    );
    expect(
      await missingModRepo.getEventAnalytics({
        actorUserId: IDS.owner,
        organizationId: IDS.org1,
        eventId: IDS.event1,
        modalityId: IDS.mod1,
      }),
    ).toEqual({ kind: "modality_not_found" });

    const emptyAggRepo = createPgOrganizerAnalyticsRepository(
      makeMockDbExecutor((sql) => {
        if (sql.includes("CROSS JOIN payment_totals")) {
          return { rows: [] };
        }
        return { rows: [{ id: IDS.event1 }] };
      }),
    );
    expect(
      await emptyAggRepo.getEventAnalytics({
        actorUserId: IDS.owner,
        organizationId: IDS.org1,
        eventId: IDS.event1,
      }),
    ).toEqual({ kind: "event_not_found" });

    const zeroCapRepo = createPgOrganizerAnalyticsRepository(
      makeMockDbExecutor((sql) => {
        if (sql.includes("CROSS JOIN payment_totals")) {
          return {
            rows: [
              {
                capacity_limit: "0",
                reserved_count: "0",
                confirmed_count: "0",
                pending_payment_count: "0",
                cancelled_count: "0",
                refunded_count: "0",
                gross_test_revenue_cents: "0",
                refunded_test_revenue_cents: "0",
              },
            ],
          };
        }
        return { rows: [{ id: IDS.event1 }] };
      }),
    );
    await expect(
      zeroCapRepo.getEventAnalytics({
        actorUserId: IDS.owner,
        organizationId: IDS.org1,
        eventId: IDS.event1,
      }),
    ).rejects.toMatchObject({ httpStatus: 422, code: "ANALYTICS_EVENT_HAS_NO_CAPACITY" });

    const overflowRepo = createPgOrganizerAnalyticsRepository(
      makeMockDbExecutor(() => ({
        rows: [
          {
            organization_id: IDS.org1,
            display_name: "Club Sierra",
            total_events_count: "1",
            published_events_count: "1",
            draft_events_count: "0",
            confirmed_registrations_count: "1",
            gross_test_revenue_cents: "9007199254740992",
            refunded_test_revenue_cents: "0",
          },
        ],
      })),
    );
    await expect(
      overflowRepo.getOrganizerWorkspaceSummary({
        actorUserId: IDS.owner,
        organizationId: IDS.org1,
      }),
    ).rejects.toMatchObject({ httpStatus: 500, code: "INTERNAL_ERROR" });

    const validModRepo = createPgOrganizerAnalyticsRepository(
      makeMockDbExecutor((sql) => {
        if (sql.includes("CROSS JOIN payment_totals")) {
          return {
            rows: [
              {
                capacity_limit: "100",
                reserved_count: "25",
                confirmed_count: "20",
                pending_payment_count: "5",
                cancelled_count: "1",
                refunded_count: "2",
                gross_test_revenue_cents: "50000",
                refunded_test_revenue_cents: "4000",
              },
            ],
          };
        }
        return { rows: [{ id: IDS.mod1 }] };
      }),
    );
    const okRes = await validModRepo.getEventAnalytics({
      actorUserId: IDS.owner,
      organizationId: IDS.org1,
      eventId: IDS.event1,
      modalityId: IDS.mod1,
    });
    expect(okRes).toEqual({
      kind: "ok",
      analytics: {
        eventId: IDS.event1,
        capacityLimit: 100,
        reservedCount: 25,
        occupancyPercentage: 25,
        confirmedCount: 20,
        pendingPaymentCount: 5,
        cancelledCount: 1,
        refundedCount: 2,
        grossTestRevenueCents: 50000,
        refundedTestRevenueCents: 4000,
        currency: "EUR",
        testModeNoticeEs: TEST_MODE_NOTICE_ES,
      },
    });
  });
});

describe("organizer-analytics route executors and Next.js handlers", () => {
  beforeEach(() => {
    resetAuthRateLimiterForTests();
  });

  it("handles summary and analytics routes with headers, 400/422/429, and NextResponse GET handlers", async () => {
    const owner = makeActor(IDS.owner, "ORG_OWNER");
    const okSummary = await executeGetOrganizerWorkspaceSummaryRoute(
      getReq(`/api/v1/pro/organizations/${IDS.org1}/summary`),
      IDS.org1,
      {
        actor: owner,
        organizationRepository: makeOrgRepo("ORG_OWNER"),
        organizerAnalyticsRepository: makeAnalyticsRepo(),
        rateLimiter: createInMemoryRateLimiter(),
      },
    );
    expect(okSummary.status).toBe(200);
    expect(okSummary.headers["Cache-Control"]).toBe("no-store");
    expect(okSummary.headers.Vary).toBe("Cookie");
    expect(okSummary.headers["x-correlation-id"]).toBe(IDS.corr1);
    expect(okSummary.headers["x-oak-correlation-id"]).toBe(IDS.corr1);

    const unknownSummaryQuery = await executeGetOrganizerWorkspaceSummaryRoute(
      getReq(`/api/v1/pro/organizations/${IDS.org1}/summary?extra=1`),
      IDS.org1,
      {
        actor: owner,
        organizationRepository: makeOrgRepo("ORG_OWNER"),
        organizerAnalyticsRepository: makeAnalyticsRepo(),
        rateLimiter: createInMemoryRateLimiter(),
      },
    );
    expect(unknownSummaryQuery.status).toBe(422);

    const protoSummaryQuery = await executeGetOrganizerWorkspaceSummaryRoute(
      getReq(`/api/v1/pro/organizations/${IDS.org1}/summary?__proto__=polluted`),
      IDS.org1,
      {
        actor: owner,
        organizationRepository: makeOrgRepo("ORG_OWNER"),
        organizerAnalyticsRepository: makeAnalyticsRepo(),
        rateLimiter: createInMemoryRateLimiter(),
      },
    );
    expect(protoSummaryQuery.status).toBe(400);

    const dupAnalyticsQuery = await executeGetEventAnalyticsRoute(
      getReq(
        `/api/v1/pro/events/${IDS.event1}/analytics?modalidadId=${IDS.mod1}&modalidadId=${IDS.mod1}`,
      ),
      IDS.event1,
      {
        actor: owner,
        organizationRepository: makeOrgRepo("ORG_OWNER"),
        organizerEventsRepository: makeEventsRepo() as OrganizerEventsRepository,
        organizerAnalyticsRepository: makeAnalyticsRepo(),
        rateLimiter: createInMemoryRateLimiter(),
      },
    );
    expect(dupAnalyticsQuery.status).toBe(422);

    const okAnalytics = await executeGetEventAnalyticsRoute(
      getReq(`/api/v1/pro/events/${IDS.event1}/analytics?modalidadId=${IDS.mod1}`),
      IDS.event1,
      {
        actor: owner,
        organizationRepository: makeOrgRepo("ORG_OWNER"),
        organizerEventsRepository: makeEventsRepo() as OrganizerEventsRepository,
        organizerAnalyticsRepository: makeAnalyticsRepo(),
        rateLimiter: createInMemoryRateLimiter(),
      },
    );
    expect(okAnalytics.status).toBe(200);
    expect(okAnalytics.headers["Cache-Control"]).toBe("no-store");
    expect(okAnalytics.headers.Vary).toBe("Cookie");

    const limiter = createInMemoryRateLimiter();
    for (let i = 0; i < 60; i += 1) {
      const res = await executeGetEventAnalyticsRoute(
        getReq(`/api/v1/pro/events/${IDS.event1}/analytics`),
        IDS.event1,
        {
          actor: owner,
          organizationRepository: makeOrgRepo("ORG_OWNER"),
          organizerEventsRepository: makeEventsRepo() as OrganizerEventsRepository,
          organizerAnalyticsRepository: makeAnalyticsRepo(),
          rateLimiter: limiter,
        },
      );
      expect(res.status).toBe(200);
    }
    const limited = await executeGetOrganizerWorkspaceSummaryRoute(
      getReq(`/api/v1/pro/organizations/${IDS.org1}/summary`),
      IDS.org1,
      {
        actor: owner,
        organizationRepository: makeOrgRepo("ORG_OWNER"),
        organizerAnalyticsRepository: makeAnalyticsRepo(),
        rateLimiter: limiter,
      },
    );
    expect(limited.status).toBe(429);
    expect(Number(limited.headers["Retry-After"])).toBeGreaterThanOrEqual(1);
    expect(limited.headers["Cache-Control"]).toBe("no-store");

    const summaryNextRes = await summaryRouteGet(
      getReq(`/api/v1/pro/organizations/${IDS.org1}/summary`),
      { params: Promise.resolve({ organizationId: IDS.org1 }) },
    );
    expect([401, 500]).toContain(summaryNextRes.status);
    expect(summaryNextRes.headers.get("Cache-Control")).toBe("no-store");

    const analyticsNextRes = await analyticsRouteGet(
      getReq(`/api/v1/pro/events/${IDS.event1}/analytics`),
      { params: Promise.resolve({ eventId: IDS.event1 }) },
    );
    expect([401, 500]).toContain(analyticsNextRes.status);
    expect(analyticsNextRes.headers.get("Cache-Control")).toBe("no-store");

    const origDbUrl = process.env.DATABASE_URL;
    try {
      delete process.env.DATABASE_URL;
      const fallbackSummary = await executeGetOrganizerWorkspaceSummaryRoute(
        getReq(`/api/v1/pro/organizations/${IDS.org1}/summary`),
        IDS.org1,
        { actor: owner },
      );
      expect(fallbackSummary.status).toBe(500);

      const fallbackAnalytics = await executeGetEventAnalyticsRoute(
        getReq(`/api/v1/pro/events/${IDS.event1}/analytics`),
        IDS.event1,
        { actor: owner },
      );
      expect(fallbackAnalytics.status).toBe(500);
    } finally {
      if (origDbUrl !== undefined) {
        process.env.DATABASE_URL = origDbUrl;
      }
    }
  });
});
