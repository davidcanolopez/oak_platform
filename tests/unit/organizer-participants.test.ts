import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET as listEventParticipantsRoute } from "@/app/api/v1/pro/events/[eventId]/participants/route";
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
  buildOrganizerParticipantsListResponse,
  createPgOrganizerParticipantsRepository,
  EventParticipantsQuerySchema,
  executeListEventParticipantsRoute,
  listEventParticipants,
  OrganizerParticipantRowDtoSchema,
  OrganizerParticipantsListResponseSchema,
  type OrganizerEventsRepository,
  type OrganizerParticipantsRepository,
} from "@/modules/organizer-ops";
import type { DbExecutor, DbQueryResult, DbTransaction } from "@/shared/infrastructure/db";

const APP_URL = "http://localhost:3000";
const NOW = new Date("2026-12-30T10:00:00.000Z");
const CORRELATION_ID = "c0000000-0000-4000-8000-000000000507";
const ORG_1 = "10000000-0000-4000-8000-000000000001";
const ORG_2 = "10000000-0000-4000-8000-000000000002";
const EVENT_1 = "40000000-0000-4000-8000-000000000001";
const MOD_1 = "50000000-0000-4000-8000-000000000001";
const REG_1 = "70000000-0000-4000-8000-000000000501";
const USER_OWNER = "20000000-0000-4000-8000-000000000003";
const USER_VIEWER = "20000000-0000-4000-8000-000000000007";
const USER_ADMIN = "20000000-0000-4000-8000-000000000008";

function actorFor(
  userId: string,
  role: OrgRole | null,
  orgId = ORG_1,
  platformRole: "ATHLETE" | "ADMIN" = "ATHLETE",
): AuthenticatedActorContext {
  return buildAuthenticatedActorContext({
    userId,
    platformRole,
    mfaVerified: platformRole === "ADMIN",
    lastAuthAtUtc: NOW.toISOString(),
    activeOrganizations: role
      ? [{ organizationId: orgId, slug: "club-1", displayName: "Club 1", orgRole: role }]
      : [],
    nowUtc: NOW,
  });
}

function makeOrgRepo(role: OrgRole | null = "ORG_OWNER", orgId = ORG_1): OrganizationRepository {
  return {
    listActiveOrganizationsForUser: vi.fn().mockResolvedValue([]),
    getActorMembershipForOrganization: vi.fn().mockResolvedValue(
      role
        ? {
            organizationId: orgId,
            orgRole: role,
            status: "ACTIVE",
            slug: "club-1",
            displayName: "Club 1",
          }
        : null,
    ),
    findPublicOrganizationSummary: vi.fn().mockResolvedValue(null),
    listOrganizationMembers: vi.fn().mockResolvedValue({ items: [], totalItems: 0 }),
    createInvitation: vi.fn(),
    acceptInvitation: vi.fn(),
    revokeMembership: vi.fn(),
    reinviteMembership: vi.fn(),
    expireStaleInvitations: vi.fn(),
  };
}

function makeEventsHeaderRepo(
  result:
    | { readonly kind: "no_active_org" }
    | { readonly kind: "not_found" }
    | {
        readonly kind: "found";
        readonly event: {
          readonly id: string;
          readonly organizationId: string;
          readonly status: "DRAFT" | "PUBLISHED" | "CLOSED" | "CANCELLED" | "COMPLETED";
        };
      } = {
    kind: "found",
    event: { id: EVENT_1, organizationId: ORG_1, status: "PUBLISHED" },
  },
): Pick<OrganizerEventsRepository, "findEventOwnershipHeader"> & OrganizerEventsRepository {
  return {
    listOrganizationEvents: vi.fn(),
    createEventDraft: vi.fn(),
    findEventOwnershipHeader: vi.fn().mockResolvedValue(result),
    getOrganizerEventPrivateDetail: vi.fn(),
    updateEventEditableFields: vi.fn(),
    getOrganizerEventPreview: vi.fn(),
  };
}

const SAMPLE_ROW_INPUT = {
  registrationId: REG_1,
  registrationCode: "OAK-DEMO-2027-0501",
  status: "CONFIRMED" as const,
  eventModalityId: MOD_1,
  modalityName: "Trail Largo 25K",
  totalCents: 2350,
  currency: "EUR",
  confirmedAtUtc: "2026-12-20T10:15:00.000Z",
  fullName: "Participante Sintetico",
  email: "participante.p507@oak-demo.invalid",
  phone: "+34600000507",
  emergencyContact: "Contacto Sintetico +34600000999",
  clubOrTeam: "Club Sierra Demo",
  anonymizedAtUtc: null,
};

function makeParticipantsRepo(
  response = buildOrganizerParticipantsListResponse([SAMPLE_ROW_INPUT], 1, 25, 1),
): OrganizerParticipantsRepository {
  return {
    listEventParticipants: vi.fn().mockResolvedValue(response),
  };
}

beforeEach(() => {
  resetAuthRateLimiterForTests();
  vi.restoreAllMocks();
});

describe("organizer-participants domain schemas and helpers", () => {
  it("parses valid query params with defaults and lowercase UUID normalization", () => {
    expect(EventParticipantsQuerySchema.parse({})).toEqual({
      pagina: 1,
      pageSize: 25,
    });

    const parsed = EventParticipantsQuerySchema.parse({
      modalidadId: "50000000-0000-4000-8000-0000000000AB",
      estado: "PENDING_PAYMENT",
      pagina: "3",
      pageSize: "50",
    });
    expect(parsed).toEqual({
      modalidadId: "50000000-0000-4000-8000-0000000000ab",
      estado: "PENDING_PAYMENT",
      pagina: 3,
      pageSize: 50,
    });
  });

  it("rejects DRAFT, invalid enums, invalid UUIDs, pageSize > 50, non-positive pagina and unknown params", () => {
    const invalidCases: unknown[] = [
      { estado: "DRAFT" },
      { estado: "INVALID" },
      { estado: "" },
      { modalidadId: "not-a-uuid" },
      { modalidadId: "" },
      { pageSize: "51" },
      { pageSize: "999" },
      { pageSize: "0" },
      { pageSize: "-5" },
      { pageSize: "1.5" },
      { pageSize: "abc" },
      { pagina: "0" },
      { pagina: "-1" },
      { pagina: "1000001" },
      { extra: "forbidden" },
    ];
    for (const candidate of invalidCases) {
      expect(EventParticipantsQuerySchema.safeParse(candidate).success).toBe(false);
    }
  });

  it("enforces strict DTO contract, null DNI fields, anonymized rows and rejects forbidden fields", () => {
    const valid = buildOrganizerParticipantsListResponse([SAMPLE_ROW_INPUT], 1, 25, 26);
    expect(valid.totalPages).toBe(2);
    expect(valid.items[0]?.documentType).toBeNull();
    expect(valid.items[0]?.documentNumber).toBeNull();

    const empty = buildOrganizerParticipantsListResponse([], 1, 25, 0);
    expect(empty.totalPages).toBe(0);

    const anonymized = OrganizerParticipantRowDtoSchema.parse({
      ...SAMPLE_ROW_INPUT,
      fullName: "Participante anonimizado",
      email: "anon-p507@anonymized.invalid",
      phone: null,
      emergencyContact: null,
      clubOrTeam: null,
      documentType: null,
      documentNumber: null,
      anonymizedAtUtc: "2026-12-25T08:00:00Z",
    });
    expect(anonymized.anonymizedAtUtc).toBe("2026-12-25T08:00:00Z");

    const row = valid.items[0]!;
    for (const forbidden of [
      { status: "DRAFT" },
      { documentType: "DNI" },
      { documentNumber: "00000000T" },
      { birthDate: "1990-01-01" },
      { userId: USER_OWNER },
      { internalNotes: "secret" },
      { privateOpsContactEmail: "ops@oak-demo.invalid" },
      { paymentStatus: "SUCCEEDED" },
    ]) {
      expect(OrganizerParticipantRowDtoSchema.safeParse({ ...row, ...forbidden }).success).toBe(
        false,
      );
    }

    expect(
      OrganizerParticipantsListResponseSchema.safeParse({
        ...valid,
        pageSize: 51,
      }).success,
    ).toBe(false);
    expect(
      OrganizerParticipantsListResponseSchema.safeParse({
        ...valid,
        items: Array.from({ length: 51 }, () => row),
      }).success,
    ).toBe(false);
  });
});

describe("organizer-participants service and repository", () => {
  it("enforces path UUID 400, authz 403/404, query 422, rate limit 429 and PII-free structured logging", async () => {
    const stdoutSpy = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    const repo = makeParticipantsRepo();

    await expect(
      listEventParticipants(
        "not-a-uuid",
        {},
        {
          actor: actorFor(USER_OWNER, "ORG_OWNER"),
          organizationRepository: makeOrgRepo("ORG_OWNER"),
          organizerEventsRepository: makeEventsHeaderRepo(),
          organizerParticipantsRepository: repo,
          rateLimiter: createInMemoryRateLimiter(),
          correlationId: CORRELATION_ID,
        },
      ),
    ).rejects.toMatchObject({ httpStatus: 400, code: "MALFORMED_REQUEST" });

    await expect(
      listEventParticipants(
        EVENT_1,
        {},
        {
          actor: actorFor(USER_OWNER, null),
          organizationRepository: makeOrgRepo(null),
          organizerEventsRepository: makeEventsHeaderRepo({ kind: "no_active_org" }),
          organizerParticipantsRepository: repo,
          rateLimiter: createInMemoryRateLimiter(),
          correlationId: CORRELATION_ID,
        },
      ),
    ).rejects.toMatchObject({ httpStatus: 403 });

    await expect(
      listEventParticipants(
        EVENT_1,
        {},
        {
          actor: actorFor(USER_OWNER, "ORG_OWNER"),
          organizationRepository: makeOrgRepo("ORG_OWNER"),
          organizerEventsRepository: makeEventsHeaderRepo({ kind: "not_found" }),
          organizerParticipantsRepository: repo,
          rateLimiter: createInMemoryRateLimiter(),
          correlationId: CORRELATION_ID,
        },
      ),
    ).rejects.toMatchObject({ httpStatus: 404 });

    await expect(
      listEventParticipants(
        EVENT_1,
        { pageSize: "999" },
        {
          actor: actorFor(USER_VIEWER, "ORG_VIEWER", ORG_2),
          organizationRepository: makeOrgRepo(null, ORG_1),
          organizerEventsRepository: makeEventsHeaderRepo(),
          organizerParticipantsRepository: repo,
          rateLimiter: createInMemoryRateLimiter(),
          correlationId: CORRELATION_ID,
        },
      ),
    ).rejects.toMatchObject({ httpStatus: 403 });

    const rl = createInMemoryRateLimiter();
    for (let i = 0; i < 60; i += 1) {
      await listEventParticipants(
        EVENT_1.toUpperCase(),
        { modalidadId: MOD_1, estado: "CONFIRMED", pagina: "2", pageSize: "10" },
        {
          actor: actorFor(USER_VIEWER, "ORG_VIEWER"),
          organizationRepository: makeOrgRepo("ORG_VIEWER"),
          organizerEventsRepository: makeEventsHeaderRepo(),
          organizerParticipantsRepository: repo,
          rateLimiter: rl,
          correlationId: CORRELATION_ID,
        },
      );
    }

    expect(repo.listEventParticipants).toHaveBeenCalledWith({
      actorUserId: USER_VIEWER,
      organizationId: ORG_1,
      eventId: EVENT_1,
      modalityId: MOD_1,
      status: "CONFIRMED",
      pagina: 2,
      pageSize: 10,
      limit: 10,
      offset: 10,
    });

    await expect(
      listEventParticipants(
        EVENT_1,
        {},
        {
          actor: actorFor(USER_VIEWER, "ORG_VIEWER"),
          organizationRepository: makeOrgRepo("ORG_VIEWER"),
          organizerEventsRepository: makeEventsHeaderRepo(),
          organizerParticipantsRepository: repo,
          rateLimiter: rl,
          correlationId: CORRELATION_ID,
        },
      ),
    ).rejects.toMatchObject({ httpStatus: 429 });

    await listEventParticipants(
      EVENT_1,
      {},
      {
        actor: actorFor(USER_OWNER, "ORG_OWNER"),
        organizationRepository: makeOrgRepo("ORG_OWNER"),
        organizerEventsRepository: makeEventsHeaderRepo(),
        organizerParticipantsRepository: repo,
        rateLimiter: createInMemoryRateLimiter(),
        correlationId: CORRELATION_ID,
        enforceRateLimit: false,
      },
    );

    const loggedOutput = stdoutSpy.mock.calls.map(([chunk]) => String(chunk)).join("\n");
    expect(loggedOutput).toContain("organizer_ops.participants.listed");
    expect(loggedOutput).not.toContain(SAMPLE_ROW_INPUT.fullName);
    expect(loggedOutput).not.toContain(SAMPLE_ROW_INPUT.email);
    expect(loggedOutput).not.toContain(SAMPLE_ROW_INPUT.phone);
    expect(loggedOutput).not.toContain(SAMPLE_ROW_INPUT.emergencyContact);
    expect(loggedOutput).not.toContain(SAMPLE_ROW_INPUT.clubOrTeam);
    expect(loggedOutput).not.toContain(SAMPLE_ROW_INPUT.registrationCode);
  });

  it("executes repository queries under authenticated RLS without users/privateOps/payments joins", async () => {
    const queryCalls: { sql: string; params: readonly unknown[] }[] = [];
    const mockQuery: DbTransaction["query"] = async <
      TRow extends Record<string, unknown> = Record<string, unknown>,
    >(
      sql: string,
      params: readonly unknown[] = [],
    ): Promise<DbQueryResult<TRow>> => {
      queryCalls.push({ sql, params });
      if (sql.includes("SELECT COUNT(*)")) {
        if (params.includes("PENDING_PAYMENT")) {
          return { rows: [], rowCount: 0 };
        }
        return { rows: [{ total_items: "2" }] as unknown as readonly TRow[], rowCount: 1 };
      }
      if (!sql.includes("registration_code")) {
        return { rows: [], rowCount: 0 };
      }
      const sampleRows = [
        {
          registration_id: REG_1,
          registration_code: "OAK-DEMO-2027-0501",
          status: "CONFIRMED",
          event_modality_id: MOD_1,
          modality_name: "Trail Largo 25K",
          total_cents: "2350",
          currency: "EUR",
          confirmed_at_utc: new Date("2026-12-20T10:15:00.000Z"),
          full_name: "Participante Sintetico",
          email: "participante.p507@oak-demo.invalid",
          phone: null,
          emergency_contact: null,
          club_or_team: null,
          anonymized_at_utc: "2026-12-25T08:00:00.000Z",
        },
        {
          registration_id: "70000000-0000-4000-8000-000000000502",
          registration_code: "OAK-DEMO-2027-0502",
          status: "PENDING_PAYMENT",
          event_modality_id: MOD_1,
          modality_name: "Trail Largo 25K",
          total_cents: "2350",
          currency: "EUR",
          confirmed_at_utc: null,
          full_name: "Participante Pendiente",
          email: "pendiente.p507@oak-demo.invalid",
          phone: null,
          emergency_contact: null,
          club_or_team: null,
          anonymized_at_utc: null,
        },
      ];
      return {
        rows: sampleRows as unknown as readonly TRow[],
        rowCount: sampleRows.length,
      };
    };
    const mockTx: DbTransaction = {
      query: mockQuery,
    };
    const mockExecutor: DbExecutor = {
      driver: "pg",
      query: mockQuery,
      transaction: async (fn) => fn(mockTx),
      close: async () => undefined,
    };

    const pgRepo = createPgOrganizerParticipantsRepository(mockExecutor);
    const defaultResult = await pgRepo.listEventParticipants({
      actorUserId: USER_OWNER,
      organizationId: ORG_1,
      eventId: EVENT_1,
      pagina: 1,
      pageSize: 25,
      limit: 25,
      offset: 0,
    });
    expect(defaultResult.totalItems).toBe(2);
    expect(defaultResult.totalPages).toBe(1);
    expect(defaultResult.items[0]?.confirmedAtUtc).toBe("2026-12-20T10:15:00.000Z");
    expect(defaultResult.items[0]?.anonymizedAtUtc).toBe("2026-12-25T08:00:00.000Z");
    expect(defaultResult.items[1]?.confirmedAtUtc).toBeNull();
    expect(defaultResult.items[1]?.anonymizedAtUtc).toBeNull();

    const countSql = queryCalls.find((c) => c.sql.includes("SELECT COUNT(*)"))!.sql;
    const listSql = queryCalls.find((c) => c.sql.includes("registration_code"))!.sql;
    for (const sql of [countSql, listSql]) {
      expect(sql).toContain("INNER JOIN public.registration_participants rp");
      expect(sql).toContain("INNER JOIN public.organizations o");
      expect(sql).toContain("o.status = 'ACTIVE'");
      expect(sql).toContain("e.organization_id = $2::uuid");
      expect(sql).toContain(
        "r.status IN ('CONFIRMED', 'PENDING_PAYMENT', 'CANCELLED', 'REFUNDED')",
      );
      expect(sql).not.toContain("public.users");
      expect(sql).not.toContain("event_private_ops");
      expect(sql).not.toContain("public.payments");
      expect(sql).not.toContain("birth_date");
      expect(sql).not.toContain("user_id");
    }
    expect(listSql).toContain(
      "ORDER BY r.confirmed_at_utc DESC NULLS LAST, r.created_at_utc DESC, r.id ASC",
    );

    queryCalls.length = 0;
    const filteredEmpty = await pgRepo.listEventParticipants({
      actorUserId: USER_OWNER,
      organizationId: ORG_1,
      eventId: EVENT_1,
      modalityId: MOD_1,
      status: "PENDING_PAYMENT",
      pagina: 1,
      pageSize: 25,
      limit: 25,
      offset: 0,
    });
    expect(filteredEmpty).toEqual({
      items: [],
      pagina: 1,
      pageSize: 25,
      totalItems: 0,
      totalPages: 0,
    });
    expect(queryCalls.some((c) => c.sql.includes("SELECT COUNT(*)"))).toBe(true);
    expect(queryCalls.some((c) => c.sql.includes("registration_code"))).toBe(false);
    const filteredCount = queryCalls.find((c) => c.sql.includes("SELECT COUNT(*)"))!;
    expect(filteredCount.params).toEqual([EVENT_1, ORG_1, "PENDING_PAYMENT", MOD_1]);
  });
});

describe("organizer-participants route executor and Next.js GET handler", () => {
  it("handles 401, 403, 400 prototype pollution, 422 duplicates, 429 rate limit and 200 headers", async () => {
    const anon = await executeListEventParticipantsRoute(
      new Request(`${APP_URL}/api/v1/pro/events/${EVENT_1}/participants`),
      EVENT_1,
      { actor: createAnonymousActorContext(), rateLimiter: createInMemoryRateLimiter() },
    );
    expect(anon.status).toBe(401);
    expect(anon.headers["Cache-Control"]).toBe("no-store");
    expect(anon.headers.Vary).toBe("Cookie");

    const admin = await executeListEventParticipantsRoute(
      new Request(`${APP_URL}/api/v1/pro/events/${EVENT_1}/participants`),
      EVENT_1,
      {
        actor: actorFor(USER_ADMIN, null, ORG_1, "ADMIN"),
        rateLimiter: createInMemoryRateLimiter(),
      },
    );
    expect(admin.status).toBe(403);

    for (const badKey of ["__proto__", "constructor", "prototype"]) {
      const proto = await executeListEventParticipantsRoute(
        new Request(`${APP_URL}/api/v1/pro/events/${EVENT_1}/participants?${badKey}=1`),
        EVENT_1,
        { actor: actorFor(USER_OWNER, "ORG_OWNER"), rateLimiter: createInMemoryRateLimiter() },
      );
      expect(proto.status).toBe(400);
    }

    const dup = await executeListEventParticipantsRoute(
      new Request(
        `${APP_URL}/api/v1/pro/events/${EVENT_1}/participants?estado=CONFIRMED&estado=CANCELLED`,
      ),
      EVENT_1,
      { actor: actorFor(USER_OWNER, "ORG_OWNER"), rateLimiter: createInMemoryRateLimiter() },
    );
    expect(dup.status).toBe(422);

    const repo = makeParticipantsRepo();
    const ok = await executeListEventParticipantsRoute(
      new Request(`${APP_URL}/api/v1/pro/events/${EVENT_1}/participants?pagina=1&pageSize=25`, {
        headers: { "x-correlation-id": CORRELATION_ID },
      }),
      EVENT_1,
      {
        actor: actorFor(USER_OWNER, "ORG_OWNER"),
        organizationRepository: makeOrgRepo("ORG_OWNER"),
        organizerEventsRepository: makeEventsHeaderRepo(),
        organizerParticipantsRepository: repo,
        rateLimiter: createInMemoryRateLimiter(),
      },
    );
    expect(ok.status).toBe(200);
    expect(ok.headers["Cache-Control"]).toBe("no-store");
    expect(ok.headers.Vary).toBe("Cookie");
    expect(ok.headers["x-oak-correlation-id"]).toBe(CORRELATION_ID);
    expect(ok.headers["x-correlation-id"]).toBe(CORRELATION_ID);

    const defaultRepoCall = await executeListEventParticipantsRoute(
      new Request(`${APP_URL}/api/v1/pro/events/${EVENT_1}/participants`),
      EVENT_1,
      {
        actor: actorFor(USER_OWNER, "ORG_OWNER"),
        organizationRepository: makeOrgRepo("ORG_OWNER"),
        organizerEventsRepository: makeEventsHeaderRepo({ kind: "not_found" }),
        rateLimiter: createInMemoryRateLimiter(),
      },
    );
    expect(defaultRepoCall.status).toBe(404);

    const rl = createInMemoryRateLimiter();
    for (let i = 0; i < 60; i += 1) {
      await executeListEventParticipantsRoute(
        new Request(`${APP_URL}/api/v1/pro/events/${EVENT_1}/participants`),
        EVENT_1,
        {
          actor: actorFor(USER_OWNER, "ORG_OWNER"),
          organizationRepository: makeOrgRepo("ORG_OWNER"),
          organizerEventsRepository: makeEventsHeaderRepo(),
          organizerParticipantsRepository: repo,
          rateLimiter: rl,
        },
      );
    }
    const limited = await executeListEventParticipantsRoute(
      new Request(`${APP_URL}/api/v1/pro/events/${EVENT_1}/participants`),
      EVENT_1,
      {
        actor: actorFor(USER_OWNER, "ORG_OWNER"),
        organizationRepository: makeOrgRepo("ORG_OWNER"),
        organizerEventsRepository: makeEventsHeaderRepo(),
        organizerParticipantsRepository: repo,
        rateLimiter: rl,
      },
    );
    expect(limited.status).toBe(429);
    expect(Number(limited.headers["Retry-After"])).toBeGreaterThanOrEqual(1);
    expect(repo.listEventParticipants).toHaveBeenCalledTimes(61);
  });

  it("wires the Next.js App Router GET handler with dynamic no-store headers", async () => {
    vi.stubEnv("APP_ENV", "test");
    vi.stubEnv("NEXT_PUBLIC_APP_URL", APP_URL);
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:54321");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "synthetic-anon-key-test");
    try {
      const response = await listEventParticipantsRoute(
        new Request(`${APP_URL}/api/v1/pro/events/${EVENT_1}/participants`, {
          headers: { "x-correlation-id": CORRELATION_ID },
        }),
        { params: Promise.resolve({ eventId: EVENT_1 }) },
      );
      expect(response.status).toBe(401);
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect(response.headers.get("vary")).toBe("Cookie");
      expect(response.headers.get("x-oak-correlation-id")).toBe(CORRELATION_ID);
      expect(response.headers.get("x-correlation-id")).toBe(CORRELATION_ID);
      const body = (await response.json()) as { code?: string };
      expect(body.code).toBe("UNAUTHORIZED");
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
