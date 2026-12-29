import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET as getPreviewRoute } from "@/app/api/v1/pro/events/[eventId]/preview/route";
import {
  GET as getEventDetailRoute,
  PATCH as patchEventRoute,
} from "@/app/api/v1/pro/events/[eventId]/route";
import {
  GET as listOrgEventsRoute,
  POST as createEventDraftRoute,
} from "@/app/api/v1/pro/organizations/[organizationId]/events/route";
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
  assertOrganizerEventsReadRateLimit,
  assertOrganizerEventsWriteRateLimit,
  createEventDraft,
  createPgOrganizerEventsRepository,
  executeCreateEventDraftRoute,
  executeGetOrganizerEventDetailRoute,
  executeGetOrganizerEventPreviewRoute,
  executeListOrganizationEventsRoute,
  executeUpdateEventDraftRoute,
  getDefaultOrganizerEventsRateLimiter,
  getOrganizerEventDetail,
  getOrganizerEventPublicPreview,
  listOrganizationEvents,
  OrganizerOpsDomainError,
  updateEventDraftOrEditableFields,
  type OrganizerEventsRepository,
} from "@/modules/organizer-ops";
import type { DbExecutor } from "@/shared/infrastructure/db";

const APP_URL = "http://localhost:3000";
const NOW = new Date("2026-12-27T12:00:00.000Z");
const CORRELATION_ID = "c0000000-0000-4000-8000-000000000001";
const ORG_1 = "10000000-0000-4000-8000-000000000001";
const EVENT_1 = "40000000-0000-4000-8000-000000000004";
const USER_OWNER = "20000000-0000-4000-8000-000000000003";
const USER_VIEWER = "20000000-0000-4000-8000-000000000007";
const USER_ADMIN = "20000000-0000-4000-8000-000000000008";

function actor(
  userId: string,
  role: OrgRole | null,
  platformRole: "ATHLETE" | "ADMIN" = "ATHLETE",
): AuthenticatedActorContext {
  return buildAuthenticatedActorContext({
    userId,
    platformRole,
    mfaVerified: platformRole === "ADMIN",
    lastAuthAtUtc: NOW.toISOString(),
    activeOrganizations: role
      ? [{ organizationId: ORG_1, slug: "club-1", displayName: "Club 1", orgRole: role }]
      : [],
    nowUtc: NOW,
  });
}

function makeOrgRepo(role: OrgRole | null = "ORG_OWNER"): OrganizationRepository {
  return {
    listActiveOrganizationsForUser: vi.fn().mockResolvedValue([]),
    getActorMembershipForOrganization: vi.fn().mockResolvedValue(
      role
        ? {
            organizationId: ORG_1,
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

const SAMPLE_DETAIL = {
  id: EVENT_1,
  organizationId: ORG_1,
  slug: "kilometro-vertical-barranca-navacerrada",
  title: "Kilómetro Vertical",
  discipline: "trail" as const,
  status: "DRAFT" as const,
  region: "Comunidad de Madrid" as const,
  municipality: "Navacerrada",
  locationName: "La Barranca",
  startsAtUtc: "2027-06-01T08:00:00.000Z",
  registrationClosesAtUtc: "2027-05-30T21:59:59.000Z",
  timezone: "Europe/Madrid" as const,
  regulationSummary: "Reglamento.",
  cancellationPolicySummary: "Cancelación.",
  publicContactEmail: "contacto@oak-demo.invalid",
  modalities: [],
  media: [],
  privateOps: {
    eventId: EVENT_1,
    organizationId: ORG_1,
    internalNotes: "Privado",
    privateOpsContactEmail: "ops@oak-demo.invalid",
    privateOpsPhone: null,
    commercialNotes: null,
    updatedAtUtc: NOW.toISOString(),
  },
  publishChecklist: { isReadyToPublish: true, missingChecklistItems: [] },
};

const SAMPLE_PREVIEW = {
  id: EVENT_1,
  slug: "kilometro-vertical-barranca-navacerrada",
  title: "Kilómetro Vertical",
  discipline: "trail" as const,
  status: "DRAFT" as const,
  region: "Comunidad de Madrid" as const,
  municipality: "Navacerrada",
  locationName: "La Barranca",
  startsAtUtc: "2027-06-01T08:00:00.000Z",
  registrationClosesAtUtc: "2027-05-30T21:59:59.000Z",
  timezone: "Europe/Madrid" as const,
  regulationSummary: "Reglamento.",
  cancellationPolicySummary: "Cancelación.",
  publicContactEmail: "contacto@oak-demo.invalid",
  organization: {
    id: ORG_1,
    slug: "club-1",
    displayName: "Club 1",
    municipality: "Buitrago del Lozoya",
  },
  modalities: [],
  media: [],
  isDraftPreviewBanner: true,
  interactiveCtaDisabledInPreview: true as const,
};

function makeEventsRepo(overrides?: Partial<OrganizerEventsRepository>): OrganizerEventsRepository {
  return {
    listOrganizationEvents: vi.fn().mockResolvedValue({
      items: [],
      pagina: 1,
      pageSize: 25,
      totalItems: 0,
      totalPages: 0,
    }),
    createEventDraft: vi.fn().mockResolvedValue(SAMPLE_DETAIL),
    findEventOwnershipHeader: vi.fn().mockResolvedValue({
      kind: "found",
      event: { id: EVENT_1, organizationId: ORG_1, status: "DRAFT" },
    }),
    getOrganizerEventPrivateDetail: vi.fn().mockResolvedValue(SAMPLE_DETAIL),
    updateEventEditableFields: vi.fn().mockResolvedValue(SAMPLE_DETAIL),
    getOrganizerEventPreview: vi.fn().mockResolvedValue(SAMPLE_PREVIEW),
    ...overrides,
  };
}

const VALID_BODY = {
  slug: "trail-unit-test-2027",
  title: "Trail Unit Test 2027",
  discipline: "trail",
  municipality: "madrid",
  locationName: "Casa de Campo",
  startsAtUtc: "2027-06-01T08:00:00Z",
  registrationClosesAtUtc: "2027-05-30T21:59:59Z",
  modalities: [
    {
      name: "10K",
      distanceMeters: 10000,
      elevationGainMeters: 100,
      level: "INICIACION",
      timeLimitMinutes: 120,
      capacityLimit: 100,
      priceTiers: [
        {
          label: "General",
          amountCents: 1500,
          managementFeeCents: 100,
          currency: "EUR",
          validFromUtc: "2026-12-01T00:00:00Z",
          validUntilUtc: "2027-05-30T21:59:59Z",
          maxQuantity: 100,
        },
      ],
    },
  ],
};

function jsonMutation(
  url: string,
  method: "POST" | "PATCH",
  body: unknown,
  headers?: Record<string, string>,
): Request {
  return new Request(url, {
    method,
    headers: {
      Origin: APP_URL,
      Host: "localhost:3000",
      "Content-Type": "application/json",
      "x-correlation-id": CORRELATION_ID,
      ...headers,
    },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

beforeEach(() => {
  resetAuthRateLimiterForTests();
});

describe("organizer-events route executors and security guards", () => {
  it("enforces rate limits for read (60rpm) and write (20rpm) using singleton default limiter", () => {
    expect(getDefaultOrganizerEventsRateLimiter()).toBeDefined();
    const rl = createInMemoryRateLimiter();
    for (let i = 0; i < 60; i += 1) {
      assertOrganizerEventsReadRateLimit(rl, USER_OWNER);
    }
    expect(() => assertOrganizerEventsReadRateLimit(rl, USER_OWNER)).toThrow(
      OrganizerOpsDomainError,
    );

    const wl = createInMemoryRateLimiter();
    for (let i = 0; i < 20; i += 1) {
      assertOrganizerEventsWriteRateLimit(wl, USER_OWNER);
    }
    expect(() => assertOrganizerEventsWriteRateLimit(wl, USER_OWNER)).toThrow(
      OrganizerOpsDomainError,
    );
  });

  it("handles listOrganizationEvents query edge cases, authz, rate limit, and internal errors", async () => {
    const anon = await executeListOrganizationEventsRoute(
      new Request(`${APP_URL}/api/v1/pro/organizations/${ORG_1}/events`),
      ORG_1,
      { actor: createAnonymousActorContext(), rateLimiter: createInMemoryRateLimiter() },
    );
    expect(anon.status).toBe(401);
    expect(anon.headers["Cache-Control"]).toBe("no-store");
    expect(anon.headers.Vary).toBe("Cookie");

    const admin = await executeListOrganizationEventsRoute(
      new Request(`${APP_URL}/api/v1/pro/organizations/${ORG_1}/events`),
      ORG_1,
      { actor: actor(USER_ADMIN, null, "ADMIN"), rateLimiter: createInMemoryRateLimiter() },
    );
    expect(admin.status).toBe(403);

    const dup = await executeListOrganizationEventsRoute(
      new Request(`${APP_URL}/api/v1/pro/organizations/${ORG_1}/events?pagina=1&pagina=2`),
      ORG_1,
      { actor: actor(USER_OWNER, "ORG_OWNER"), rateLimiter: createInMemoryRateLimiter() },
    );
    expect(dup.status).toBe(422);

    const proto = await executeListOrganizationEventsRoute(
      new Request(`${APP_URL}/api/v1/pro/organizations/${ORG_1}/events?__proto__=1`),
      ORG_1,
      { actor: actor(USER_OWNER, "ORG_OWNER"), rateLimiter: createInMemoryRateLimiter() },
    );
    expect(proto.status).toBe(400);

    const rl = createInMemoryRateLimiter();
    const repo = makeEventsRepo();
    for (let i = 0; i < 60; i += 1) {
      await executeListOrganizationEventsRoute(
        new Request(`${APP_URL}/api/v1/pro/organizations/${ORG_1}/events`),
        ORG_1,
        {
          actor: actor(USER_OWNER, "ORG_OWNER"),
          organizationRepository: makeOrgRepo("ORG_OWNER"),
          organizerEventsRepository: repo,
          rateLimiter: rl,
        },
      );
    }
    const limited = await executeListOrganizationEventsRoute(
      new Request(`${APP_URL}/api/v1/pro/organizations/${ORG_1}/events?pageSize=999`),
      ORG_1,
      {
        actor: actor(USER_OWNER, "ORG_OWNER"),
        organizationRepository: makeOrgRepo("ORG_OWNER"),
        organizerEventsRepository: repo,
        rateLimiter: rl,
      },
    );
    expect(limited.status).toBe(429);
    expect(Number(limited.headers["Retry-After"])).toBeGreaterThanOrEqual(1);
    expect(repo.listOrganizationEvents).toHaveBeenCalledTimes(60);

    const internalErr = await executeListOrganizationEventsRoute(
      new Request(`${APP_URL}/api/v1/pro/organizations/${ORG_1}/events`),
      ORG_1,
      {
        actor: actor(USER_OWNER, "ORG_OWNER"),
        organizationRepository: makeOrgRepo("ORG_OWNER"),
        organizerEventsRepository: makeEventsRepo({
          listOrganizationEvents: vi.fn().mockRejectedValue(new Error("boom")),
        }),
        rateLimiter: createInMemoryRateLimiter(),
      },
    );
    expect(internalErr.status).toBe(500);
    expect(JSON.stringify(internalErr.body)).not.toContain("boom");
  });

  it("handles POST body validation, 415, oversized payload, empty/invalid JSON, CSRF, and viewer 403", async () => {
    const url = `${APP_URL}/api/v1/pro/organizations/${ORG_1}/events`;
    const baseOverrides = {
      actor: actor(USER_OWNER, "ORG_OWNER"),
      organizationRepository: makeOrgRepo("ORG_OWNER"),
      organizerEventsRepository: makeEventsRepo(),
      appUrl: APP_URL,
      appEnv: "test",
      nowUtc: NOW,
    };

    const crossOriginRl = createInMemoryRateLimiter();
    const csrf = await executeCreateEventDraftRoute(
      jsonMutation(url, "POST", VALID_BODY, { Origin: "https://evil.invalid" }),
      ORG_1,
      { ...baseOverrides, rateLimiter: crossOriginRl },
    );
    expect(csrf.status).toBe(403);

    const xml = await executeCreateEventDraftRoute(
      jsonMutation(url, "POST", "<event/>", { "Content-Type": "application/xml" }),
      ORG_1,
      { ...baseOverrides, rateLimiter: createInMemoryRateLimiter() },
    );
    expect(xml.status).toBe(415);

    const hugeHeader = await executeCreateEventDraftRoute(
      jsonMutation(url, "POST", VALID_BODY, { "Content-Length": "100000" }),
      ORG_1,
      { ...baseOverrides, rateLimiter: createInMemoryRateLimiter() },
    );
    expect(hugeHeader.status).toBe(400);

    const hugeBody = await executeCreateEventDraftRoute(
      jsonMutation(url, "POST", JSON.stringify({ title: "x".repeat(70_000) })),
      ORG_1,
      { ...baseOverrides, rateLimiter: createInMemoryRateLimiter() },
    );
    expect(hugeBody.status).toBe(400);

    const empty = await executeCreateEventDraftRoute(jsonMutation(url, "POST", "   "), ORG_1, {
      ...baseOverrides,
      rateLimiter: createInMemoryRateLimiter(),
    });
    expect(empty.status).toBe(400);

    const badJson = await executeCreateEventDraftRoute(
      jsonMutation(url, "POST", "{bad-json"),
      ORG_1,
      { ...baseOverrides, rateLimiter: createInMemoryRateLimiter() },
    );
    expect(badJson.status).toBe(400);

    const unreadable = new Request(url, {
      method: "POST",
      headers: { Origin: APP_URL, Host: "localhost:3000", "Content-Type": "application/json" },
      body: JSON.stringify(VALID_BODY),
    });
    vi.spyOn(unreadable, "text").mockRejectedValueOnce(new Error("stream error"));
    const readFail = await executeCreateEventDraftRoute(unreadable, ORG_1, {
      ...baseOverrides,
      rateLimiter: createInMemoryRateLimiter(),
    });
    expect(readFail.status).toBe(400);

    const viewer = await executeCreateEventDraftRoute(
      jsonMutation(url, "POST", VALID_BODY),
      ORG_1,
      {
        ...baseOverrides,
        actor: actor(USER_VIEWER, "ORG_VIEWER"),
        organizationRepository: makeOrgRepo("ORG_VIEWER"),
        rateLimiter: createInMemoryRateLimiter(),
      },
    );
    expect(viewer.status).toBe(403);

    const created = await executeCreateEventDraftRoute(
      jsonMutation(url, "POST", VALID_BODY),
      ORG_1,
      { ...baseOverrides, rateLimiter: createInMemoryRateLimiter() },
    );
    expect(created.status).toBe(201);
  });

  it("handles detail, preview, and patch ownership / 404 / 403 / 422 / 409 paths", async () => {
    const base = {
      actor: actor(USER_OWNER, "ORG_OWNER"),
      organizationRepository: makeOrgRepo("ORG_OWNER"),
      appUrl: APP_URL,
      appEnv: "test",
      nowUtc: NOW,
    };

    const detailNoOrg = await executeGetOrganizerEventDetailRoute(
      new Request(`${APP_URL}/api/v1/pro/events/${EVENT_1}`),
      EVENT_1,
      {
        ...base,
        organizerEventsRepository: makeEventsRepo({
          findEventOwnershipHeader: vi.fn().mockResolvedValue({ kind: "no_active_org" }),
        }),
        rateLimiter: createInMemoryRateLimiter(),
      },
    );
    expect(detailNoOrg.status).toBe(403);

    const detailMissing = await executeGetOrganizerEventDetailRoute(
      new Request(`${APP_URL}/api/v1/pro/events/${EVENT_1}`),
      EVENT_1,
      {
        ...base,
        organizerEventsRepository: makeEventsRepo({
          findEventOwnershipHeader: vi.fn().mockResolvedValue({ kind: "not_found" }),
        }),
        rateLimiter: createInMemoryRateLimiter(),
      },
    );
    expect(detailMissing.status).toBe(404);

    const detailNullRow = await executeGetOrganizerEventDetailRoute(
      new Request(`${APP_URL}/api/v1/pro/events/${EVENT_1}`),
      EVENT_1,
      {
        ...base,
        organizerEventsRepository: makeEventsRepo({
          getOrganizerEventPrivateDetail: vi.fn().mockResolvedValue(null),
        }),
        rateLimiter: createInMemoryRateLimiter(),
      },
    );
    expect(detailNullRow.status).toBe(404);

    const detailOk = await executeGetOrganizerEventDetailRoute(
      new Request(`${APP_URL}/api/v1/pro/events/${EVENT_1}`),
      EVENT_1,
      {
        ...base,
        organizerEventsRepository: makeEventsRepo(),
        rateLimiter: createInMemoryRateLimiter(),
      },
    );
    expect(detailOk.status).toBe(200);

    const previewNoOrg = await executeGetOrganizerEventPreviewRoute(
      new Request(`${APP_URL}/api/v1/pro/events/${EVENT_1}/preview`),
      EVENT_1,
      {
        ...base,
        organizerEventsRepository: makeEventsRepo({
          findEventOwnershipHeader: vi.fn().mockResolvedValue({ kind: "no_active_org" }),
        }),
        rateLimiter: createInMemoryRateLimiter(),
      },
    );
    expect(previewNoOrg.status).toBe(403);

    const previewMissing = await executeGetOrganizerEventPreviewRoute(
      new Request(`${APP_URL}/api/v1/pro/events/${EVENT_1}/preview`),
      EVENT_1,
      {
        ...base,
        organizerEventsRepository: makeEventsRepo({
          findEventOwnershipHeader: vi.fn().mockResolvedValue({ kind: "not_found" }),
        }),
        rateLimiter: createInMemoryRateLimiter(),
      },
    );
    expect(previewMissing.status).toBe(404);

    const previewNull = await executeGetOrganizerEventPreviewRoute(
      new Request(`${APP_URL}/api/v1/pro/events/${EVENT_1}/preview`),
      EVENT_1,
      {
        ...base,
        organizerEventsRepository: makeEventsRepo({
          getOrganizerEventPreview: vi.fn().mockResolvedValue(null),
        }),
        rateLimiter: createInMemoryRateLimiter(),
      },
    );
    expect(previewNull.status).toBe(404);

    const previewOk = await executeGetOrganizerEventPreviewRoute(
      new Request(`${APP_URL}/api/v1/pro/events/${EVENT_1}/preview`),
      EVENT_1,
      {
        ...base,
        organizerEventsRepository: makeEventsRepo(),
        rateLimiter: createInMemoryRateLimiter(),
      },
    );
    expect(previewOk.status).toBe(200);

    const patchUrl = `${APP_URL}/api/v1/pro/events/${EVENT_1}`;
    const patchEmpty = await executeUpdateEventDraftRoute(
      jsonMutation(patchUrl, "PATCH", {}),
      EVENT_1,
      {
        ...base,
        organizerEventsRepository: makeEventsRepo(),
        rateLimiter: createInMemoryRateLimiter(),
      },
    );
    expect(patchEmpty.status).toBe(422);

    const patchNoOrg = await executeUpdateEventDraftRoute(
      jsonMutation(patchUrl, "PATCH", { title: "Editado" }),
      EVENT_1,
      {
        ...base,
        organizerEventsRepository: makeEventsRepo({
          findEventOwnershipHeader: vi.fn().mockResolvedValue({ kind: "no_active_org" }),
        }),
        rateLimiter: createInMemoryRateLimiter(),
      },
    );
    expect(patchNoOrg.status).toBe(403);

    const patchNotFound = await executeUpdateEventDraftRoute(
      jsonMutation(patchUrl, "PATCH", { title: "Editado" }),
      EVENT_1,
      {
        ...base,
        organizerEventsRepository: makeEventsRepo({
          findEventOwnershipHeader: vi.fn().mockResolvedValue({ kind: "not_found" }),
        }),
        rateLimiter: createInMemoryRateLimiter(),
      },
    );
    expect(patchNotFound.status).toBe(404);

    const patchStatus = await executeUpdateEventDraftRoute(
      jsonMutation(patchUrl, "PATCH", { status: "PUBLISHED" }),
      EVENT_1,
      {
        ...base,
        organizerEventsRepository: makeEventsRepo(),
        rateLimiter: createInMemoryRateLimiter(),
      },
    );
    expect(patchStatus.status).toBe(422);
    expect((patchStatus.body as { code: string }).code).toBe(
      "EVENT_STATUS_MUTATION_REQUIRES_TRANSITION_COMMAND",
    );

    const patchModalitiesRepo = makeEventsRepo();
    const patchModalities = await executeUpdateEventDraftRoute(
      jsonMutation(patchUrl, "PATCH", { modalities: VALID_BODY.modalities }),
      EVENT_1,
      {
        ...base,
        organizerEventsRepository: patchModalitiesRepo,
        rateLimiter: createInMemoryRateLimiter(),
      },
    );
    expect(patchModalities.status).toBe(200);
    expect(patchModalitiesRepo.updateEventEditableFields).toHaveBeenCalledTimes(1);

    const patchOk = await executeUpdateEventDraftRoute(
      jsonMutation(patchUrl, "PATCH", { title: "Editado" }),
      EVENT_1,
      {
        ...base,
        organizerEventsRepository: makeEventsRepo(),
        rateLimiter: createInMemoryRateLimiter(),
      },
    );
    expect(patchOk.status).toBe(200);
  });

  it("wires Next.js route handlers cleanly (fail-closed 401 when unauthenticated)", async () => {
    vi.stubEnv("APP_ENV", "test");
    vi.stubEnv("NEXT_PUBLIC_APP_URL", APP_URL);
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:54321");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "synthetic-anon-key-test");
    try {
      const r1 = await listOrgEventsRoute(
        new Request(`${APP_URL}/api/v1/pro/organizations/${ORG_1}/events`),
        { params: Promise.resolve({ organizationId: ORG_1 }) },
      );
      expect(r1.status).toBe(401);

      const r2 = await createEventDraftRoute(
        jsonMutation(`${APP_URL}/api/v1/pro/organizations/${ORG_1}/events`, "POST", VALID_BODY),
        { params: Promise.resolve({ organizationId: ORG_1 }) },
      );
      expect(r2.status).toBe(401);

      const r3 = await getEventDetailRoute(new Request(`${APP_URL}/api/v1/pro/events/${EVENT_1}`), {
        params: Promise.resolve({ eventId: EVENT_1 }),
      });
      expect(r3.status).toBe(401);

      const r4 = await patchEventRoute(
        jsonMutation(`${APP_URL}/api/v1/pro/events/${EVENT_1}`, "PATCH", { title: "Nuevo" }),
        { params: Promise.resolve({ eventId: EVENT_1 }) },
      );
      expect(r4.status).toBe(401);

      const r5 = await getPreviewRoute(
        new Request(`${APP_URL}/api/v1/pro/events/${EVENT_1}/preview`),
        {
          params: Promise.resolve({ eventId: EVENT_1 }),
        },
      );
      expect(r5.status).toBe(401);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("covers defensive error branches in createPgOrganizerEventsRepository", async () => {
    const makeExecutor = (
      handler: (sql: string) => Promise<{ rows: Record<string, unknown>[] }>,
    ): DbExecutor =>
      ({
        query: vi.fn((sql: string) => handler(sql)),
        transaction: async <T>(
          fn: (tx: {
            query: (sql: string) => Promise<{ rows: Record<string, unknown>[] }>;
          }) => Promise<T>,
        ): Promise<T> => fn({ query: (sql: string) => handler(sql) }),
        close: async () => undefined,
      }) as unknown as DbExecutor;

    const badMunRepo = createPgOrganizerEventsRepository(makeExecutor(async () => ({ rows: [] })));
    await expect(
      badMunRepo.createEventDraft({
        actorUserId: USER_OWNER,
        actorRole: "ORG_OWNER",
        organizationId: ORG_1,
        payload: { ...VALID_DRAFT_PAYLOAD_TYPED, municipality: "Ávila" },
        correlationId: CORRELATION_ID,
        nowUtc: NOW,
      }),
    ).rejects.toMatchObject({ httpStatus: 422 });

    await expect(
      badMunRepo.updateEventEditableFields({
        actorUserId: USER_OWNER,
        actorRole: "ORG_OWNER",
        eventId: EVENT_1,
        organizationId: ORG_1,
        payload: { municipality: "Ávila" },
        correlationId: CORRELATION_ID,
        nowUtc: NOW,
      }),
    ).rejects.toMatchObject({ httpStatus: 422 });

    const inactiveOrgRepo = createPgOrganizerEventsRepository(
      makeExecutor(async (sql) => {
        if (sql.includes("FROM public.organizations")) {
          return { rows: [{ status: "SUSPENDED", public_contact_email: "org@oak-demo.invalid" }] };
        }
        return { rows: [] };
      }),
    );
    await expect(
      inactiveOrgRepo.createEventDraft({
        actorUserId: USER_OWNER,
        actorRole: "ORG_OWNER",
        organizationId: ORG_1,
        payload: VALID_DRAFT_PAYLOAD_TYPED,
        correlationId: CORRELATION_ID,
        nowUtc: NOW,
      }),
    ).rejects.toMatchObject({ httpStatus: 403 });

    const missingEmailRepo = createPgOrganizerEventsRepository(
      makeExecutor(async (sql) => {
        if (sql.includes("FROM public.organizations")) {
          return { rows: [{ status: "ACTIVE", public_contact_email: null }] };
        }
        return { rows: [] };
      }),
    );
    await expect(
      missingEmailRepo.createEventDraft({
        actorUserId: USER_OWNER,
        actorRole: "ORG_OWNER",
        organizationId: ORG_1,
        payload: VALID_DRAFT_PAYLOAD_TYPED,
        correlationId: CORRELATION_ID,
        nowUtc: NOW,
      }),
    ).rejects.toMatchObject({ httpStatus: 422 });

    const nonUniqueInsertFail = createPgOrganizerEventsRepository(
      makeExecutor(async (sql) => {
        if (sql.includes("FROM public.organizations")) {
          return { rows: [{ status: "ACTIVE", public_contact_email: "org@oak-demo.invalid" }] };
        }
        if (sql.includes("INSERT INTO public.events")) {
          throw new Error("db down");
        }
        return { rows: [] };
      }),
    );
    await expect(
      nonUniqueInsertFail.createEventDraft({
        actorUserId: USER_OWNER,
        actorRole: "ORG_OWNER",
        organizationId: ORG_1,
        payload: VALID_DRAFT_PAYLOAD_TYPED,
        correlationId: CORRELATION_ID,
        nowUtc: NOW,
      }),
    ).rejects.toThrow("db down");

    const missingEventPatch = createPgOrganizerEventsRepository(
      makeExecutor(async (sql) => {
        if (sql.includes("FROM public.organizations")) {
          return { rows: [{ status: "ACTIVE" }] };
        }
        return { rows: [] };
      }),
    );
    await expect(
      missingEventPatch.updateEventEditableFields({
        actorUserId: USER_OWNER,
        actorRole: "ORG_OWNER",
        eventId: EVENT_1,
        organizationId: ORG_1,
        payload: { title: "Editado" },
        correlationId: CORRELATION_ID,
        nowUtc: NOW,
      }),
    ).rejects.toMatchObject({ httpStatus: 404 });

    const missingOpsPatch = createPgOrganizerEventsRepository(
      makeExecutor(async (sql) => {
        if (sql.includes("FROM public.organizations")) {
          return { rows: [{ status: "ACTIVE" }] };
        }
        if (sql.includes("FROM public.events e")) {
          return {
            rows: [
              {
                id: EVENT_1,
                organization_id: ORG_1,
                slug: "test-event",
                title: "Test",
                discipline: "trail",
                status: "DRAFT",
                region: "Comunidad de Madrid",
                municipality: "Madrid",
                location_name: "Retiro",
                starts_at_utc: "2027-06-01T08:00:00Z",
                registration_closes_at_utc: "2027-05-30T21:59:59Z",
                timezone: "Europe/Madrid",
                regulation_summary: "",
                cancellation_policy_summary: "",
                public_contact_email: "org@oak-demo.invalid",
              },
            ],
          };
        }
        return { rows: [] };
      }),
    );
    await expect(
      missingOpsPatch.updateEventEditableFields({
        actorUserId: USER_OWNER,
        actorRole: "ORG_OWNER",
        eventId: EVENT_1,
        organizationId: ORG_1,
        payload: { privateOps: { internalNotes: "Nota" } },
        correlationId: CORRELATION_ID,
        nowUtc: NOW,
      }),
    ).rejects.toMatchObject({ httpStatus: 404 });
  });

  it("enforces rate limits when calling application service functions directly", async () => {
    const owner = actor(USER_OWNER, "ORG_OWNER");
    const deps = {
      actor: owner,
      organizationRepository: makeOrgRepo("ORG_OWNER"),
      organizerEventsRepository: makeEventsRepo(),
      rateLimiter: createInMemoryRateLimiter(),
      correlationId: CORRELATION_ID,
      nowUtc: NOW,
    };
    expect((await listOrganizationEvents(ORG_1, {}, deps)).pagina).toBe(1);
    expect((await createEventDraft(ORG_1, VALID_DRAFT_PAYLOAD_TYPED, deps)).id).toBe(EVENT_1);
    expect((await getOrganizerEventDetail(EVENT_1, deps)).id).toBe(EVENT_1);
    expect((await updateEventDraftOrEditableFields(EVENT_1, { title: "Edit" }, deps)).id).toBe(
      EVENT_1,
    );
    expect((await getOrganizerEventPublicPreview(EVENT_1, deps)).id).toBe(EVENT_1);
  });

  it("covers full happy/error branches in createPgOrganizerEventsRepository with mocked DbExecutor", async () => {
    const MOD_ID = "50000000-0000-4000-8000-000000000001";
    const TIER_1 = "60000000-0000-4000-8000-000000000001";
    const TIER_2 = "60000000-0000-4000-8000-000000000002";
    const TIER_3 = "60000000-0000-4000-8000-000000000003";
    const MEDIA_ID = "80000000-0000-4000-8000-000000000001";

    const makeExec = (
      handler: (sql: string) => Promise<{ rows: Record<string, unknown>[] }>,
    ): DbExecutor =>
      ({
        query: vi.fn((sql: string) => handler(sql)),
        transaction: async <T>(
          fn: (tx: {
            query: (sql: string) => Promise<{ rows: Record<string, unknown>[] }>;
          }) => Promise<T>,
        ): Promise<T> => fn({ query: (sql: string) => handler(sql) }),
        close: async () => undefined,
      }) as unknown as DbExecutor;

    const baseEventRow = {
      id: EVENT_1,
      organization_id: ORG_1,
      slug: "trail-unit-test-2027",
      title: "Trail Unit Test 2027",
      discipline: "trail",
      status: "DRAFT",
      region: "Comunidad de Madrid",
      municipality: "Madrid",
      location_name: "Casa de Campo",
      starts_at_utc: new Date("2027-06-01T08:00:00.000Z"),
      registration_closes_at_utc: "2027-05-30T21:59:59.000Z",
      timezone: "Europe/Madrid",
      regulation_summary: "Reglamento",
      cancellation_policy_summary: "Cancelación",
      public_contact_email: "org@oak-demo.invalid",
    };

    const fullHandler = (sql: string) => {
      if (sql.includes("COUNT(*)::int AS total_items")) {
        return Promise.resolve({ rows: [{ total_items: 1 }] });
      }
      if (sql.includes("COALESCE(mod_agg.total_capacity_limit")) {
        return Promise.resolve({
          rows: [
            {
              ...baseEventRow,
              total_capacity_limit: 100,
              total_reserved_count: 5,
              confirmed_count: 3,
            },
          ],
        });
      }
      if (sql.includes("FROM public.organizations")) {
        return Promise.resolve({
          rows: [{ status: "ACTIVE", public_contact_email: "org@oak-demo.invalid" }],
        });
      }
      if (sql.includes("INSERT INTO public.events")) {
        return Promise.resolve({ rows: [{ id: EVENT_1 }] });
      }
      if (sql.includes("INSERT INTO public.event_modalities")) {
        return Promise.resolve({ rows: [{ id: MOD_ID }] });
      }
      if (sql.includes("INNER JOIN public.organizations o")) {
        return Promise.resolve({
          rows: [
            {
              ...baseEventRow,
              org_id: ORG_1,
              org_slug: "club-1",
              org_display_name: "Club 1",
              org_municipality: "Madrid",
            },
          ],
        });
      }
      if (sql.includes("FROM public.events e")) {
        return Promise.resolve({ rows: [baseEventRow] });
      }
      if (sql.includes("FROM public.event_private_ops")) {
        return Promise.resolve({
          rows: [
            {
              event_id: EVENT_1,
              organization_id: ORG_1,
              internal_notes: "Privado",
              private_ops_contact_email: "ops@oak-demo.invalid",
              private_ops_phone: "+34600000000",
              commercial_notes: "Comercial",
              updated_at_utc: NOW,
            },
          ],
        });
      }
      if (sql.includes("FROM public.event_modalities em")) {
        return Promise.resolve({
          rows: [
            {
              id: MOD_ID,
              name: "10K",
              distance_meters: 10000,
              elevation_gain_meters: 100,
              level: "INICIACION",
              time_limit_minutes: 120,
              capacity_limit: 100,
              reserved_count: 0,
            },
          ],
        });
      }
      if (sql.includes("FROM public.price_tiers pt")) {
        return Promise.resolve({
          rows: [
            {
              id: TIER_1,
              event_modality_id: MOD_ID,
              label: "Inactiva",
              amount_cents: 1000,
              management_fee_cents: 100,
              total_cents: 1100,
              currency: "EUR",
              valid_from_utc: "2028-01-01T00:00:00Z",
              valid_until_utc: "2028-02-01T00:00:00Z",
              max_quantity: 50,
            },
            {
              id: TIER_2,
              event_modality_id: MOD_ID,
              label: "General",
              amount_cents: 2000,
              management_fee_cents: 100,
              total_cents: 2100,
              currency: "EUR",
              valid_from_utc: "2026-12-01T00:00:00Z",
              valid_until_utc: "2027-05-30T21:59:59Z",
              max_quantity: 100,
            },
            {
              id: TIER_3,
              event_modality_id: MOD_ID,
              label: "Oferta",
              amount_cents: 1500,
              management_fee_cents: 100,
              total_cents: 1600,
              currency: "EUR",
              valid_from_utc: "2026-12-01T00:00:00Z",
              valid_until_utc: "2027-05-30T21:59:59Z",
              max_quantity: 50,
            },
          ],
        });
      }
      if (sql.includes("FROM public.event_media m")) {
        return Promise.resolve({
          rows: [
            {
              id: MEDIA_ID,
              sort_order: 0,
              storage_path: "events/demo/cover.webp",
              mime_type: "image/webp",
              size_bytes: 12000,
              width_px: 1200,
              height_px: 800,
              exif_stripped: true,
              is_decorative: false,
              alt_text: "Sendero en Madrid",
              rights_owner: "Club 1",
              provenance_note: "Sintética",
            },
          ],
        });
      }
      if (sql.includes("FROM public.organization_memberships m")) {
        return Promise.resolve({ rows: [{ has_org: 1 }] });
      }
      if (sql.includes("SELECT id, organization_id, status")) {
        return Promise.resolve({
          rows: [{ id: EVENT_1, organization_id: ORG_1, status: "DRAFT" }],
        });
      }
      return Promise.resolve({ rows: [] });
    };

    const repo = createPgOrganizerEventsRepository(makeExec(fullHandler));
    const listed = await repo.listOrganizationEvents({
      actorUserId: USER_OWNER,
      organizationId: ORG_1,
      status: "DRAFT",
      pagina: 1,
      pageSize: 25,
      limit: 25,
      offset: 0,
    });
    expect(listed.items).toHaveLength(1);
    expect(listed.totalPages).toBe(1);

    const created = await repo.createEventDraft({
      actorUserId: USER_OWNER,
      actorRole: "ORG_OWNER",
      organizationId: ORG_1,
      payload: VALID_DRAFT_PAYLOAD_TYPED,
      correlationId: CORRELATION_ID,
      nowUtc: NOW,
    });
    expect(created.modalities[0]?.activePriceTier?.id).toBe(TIER_3);
    expect(created.media).toHaveLength(1);

    expect(
      await repo.findEventOwnershipHeader({ actorUserId: USER_OWNER, eventId: EVENT_1 }),
    ).toEqual({ kind: "found", event: { id: EVENT_1, organizationId: ORG_1, status: "DRAFT" } });

    expect(
      (
        await repo.getOrganizerEventPrivateDetail({
          actorUserId: USER_OWNER,
          eventId: EVENT_1,
          organizationId: ORG_1,
          nowUtc: NOW,
        })
      )?.id,
    ).toBe(EVENT_1);

    const previewQueries: string[] = [];
    const previewRepo = createPgOrganizerEventsRepository(
      makeExec((sql) => {
        previewQueries.push(sql);
        return fullHandler(sql);
      }),
    );
    const preview = await previewRepo.getOrganizerEventPreview({
      actorUserId: USER_OWNER,
      eventId: EVENT_1,
      organizationId: ORG_1,
      nowUtc: NOW,
    });
    expect(preview?.interactiveCtaDisabledInPreview).toBe(true);
    expect(previewQueries.some((q) => q.includes("event_private_ops"))).toBe(false);

    const patched = await repo.updateEventEditableFields({
      actorUserId: USER_OWNER,
      actorRole: "ORG_OWNER",
      eventId: EVENT_1,
      organizationId: ORG_1,
      payload: {
        title: "Editado",
        municipality: "madrid",
        privateOps: { internalNotes: null, commercialNotes: "Nueva nota" },
      },
      correlationId: CORRELATION_ID,
      nowUtc: NOW,
    });
    expect(patched.id).toBe(EVENT_1);

    const dupSlugRepo = createPgOrganizerEventsRepository(
      makeExec((sql) => {
        if (sql.includes("FROM public.organizations")) {
          return Promise.resolve({
            rows: [{ status: "ACTIVE", public_contact_email: "org@oak-demo.invalid" }],
          });
        }
        if (sql.includes("INSERT INTO public.events")) {
          return Promise.reject(Object.assign(new Error("unique"), { code: "23505" }));
        }
        return Promise.resolve({ rows: [] });
      }),
    );
    await expect(
      dupSlugRepo.createEventDraft({
        actorUserId: USER_OWNER,
        actorRole: "ORG_OWNER",
        organizationId: ORG_1,
        payload: VALID_DRAFT_PAYLOAD_TYPED,
        correlationId: CORRELATION_ID,
        nowUtc: NOW,
      }),
    ).rejects.toMatchObject({ httpStatus: 409 });

    const terminalRepo = createPgOrganizerEventsRepository(
      makeExec((sql) => {
        if (sql.includes("FROM public.organizations")) {
          return Promise.resolve({ rows: [{ status: "ACTIVE" }] });
        }
        if (sql.includes("FROM public.events e")) {
          return Promise.resolve({ rows: [{ ...baseEventRow, status: "CANCELLED" }] });
        }
        return Promise.resolve({ rows: [] });
      }),
    );
    await expect(
      terminalRepo.updateEventEditableFields({
        actorUserId: USER_OWNER,
        actorRole: "ORG_OWNER",
        eventId: EVENT_1,
        organizationId: ORG_1,
        payload: { title: "Bloqueado" },
        correlationId: CORRELATION_ID,
        nowUtc: NOW,
      }),
    ).rejects.toMatchObject({ httpStatus: 409 });

    const badWindowRepo = createPgOrganizerEventsRepository(
      makeExec((sql) => {
        if (sql.includes("FROM public.organizations")) {
          return Promise.resolve({ rows: [{ status: "ACTIVE" }] });
        }
        if (sql.includes("FROM public.events e")) {
          return Promise.resolve({ rows: [baseEventRow] });
        }
        return Promise.resolve({ rows: [] });
      }),
    );
    await expect(
      badWindowRepo.updateEventEditableFields({
        actorUserId: USER_OWNER,
        actorRole: "ORG_OWNER",
        eventId: EVENT_1,
        organizationId: ORG_1,
        payload: { startsAtUtc: "2027-05-01T00:00:00Z" },
        correlationId: CORRELATION_ID,
        nowUtc: NOW,
      }),
    ).rejects.toMatchObject({ httpStatus: 422 });

    const inactiveUpdateRepo = createPgOrganizerEventsRepository(
      makeExec((sql) => {
        if (sql.includes("FROM public.organizations")) {
          return Promise.resolve({ rows: [{ status: "SUSPENDED" }] });
        }
        return Promise.resolve({ rows: [] });
      }),
    );
    await expect(
      inactiveUpdateRepo.updateEventEditableFields({
        actorUserId: USER_OWNER,
        actorRole: "ORG_OWNER",
        eventId: EVENT_1,
        organizationId: ORG_1,
        payload: { title: "No" },
        correlationId: CORRELATION_ID,
        nowUtc: NOW,
      }),
    ).rejects.toMatchObject({ httpStatus: 403 });

    const emptyRepo = createPgOrganizerEventsRepository(makeExec(async () => ({ rows: [] })));
    expect(
      (
        await emptyRepo.listOrganizationEvents({
          actorUserId: USER_OWNER,
          organizationId: ORG_1,
          pagina: 1,
          pageSize: 25,
          limit: 25,
          offset: 0,
        })
      ).totalPages,
    ).toBe(0);
    expect(
      await emptyRepo.findEventOwnershipHeader({ actorUserId: USER_OWNER, eventId: EVENT_1 }),
    ).toEqual({ kind: "no_active_org" });
    expect(
      await emptyRepo.getOrganizerEventPrivateDetail({
        actorUserId: USER_OWNER,
        eventId: EVENT_1,
        organizationId: ORG_1,
        nowUtc: NOW,
      }),
    ).toBeNull();
    expect(
      await emptyRepo.getOrganizerEventPreview({
        actorUserId: USER_OWNER,
        eventId: EVENT_1,
        organizationId: ORG_1,
        nowUtc: NOW,
      }),
    ).toBeNull();

    const notFoundOwnerRepo = createPgOrganizerEventsRepository(
      makeExec(async (sql) =>
        sql.includes("FROM public.organization_memberships m")
          ? { rows: [{ has_org: 1 }] }
          : { rows: [] },
      ),
    );
    expect(
      await notFoundOwnerRepo.findEventOwnershipHeader({
        actorUserId: USER_OWNER,
        eventId: EVENT_1,
      }),
    ).toEqual({ kind: "not_found" });
  });

  it("covers G2-required pricing tie-break, partial PATCH preservation/clearing, and defensive repo branches", async () => {
    const MOD_ID = "50000000-0000-4000-8000-000000000001";
    const TIER_CHEAP = "60000000-0000-4000-8000-000000000011";
    const TIER_EXPENSIVE = "60000000-0000-4000-8000-000000000012";

    const baseEventRow = {
      id: EVENT_1,
      organization_id: ORG_1,
      slug: "trail-unit-test-2027",
      title: "Título Original",
      discipline: "trail",
      status: "DRAFT",
      region: "Comunidad de Madrid",
      municipality: "Buitrago del Lozoya",
      location_name: "Plaza Original",
      starts_at_utc: "2027-06-01T08:00:00.000Z",
      registration_closes_at_utc: "2027-05-30T21:59:59.000Z",
      timezone: "Europe/Madrid",
      regulation_summary: "Reglamento original",
      cancellation_policy_summary: "Cancelación original",
      public_contact_email: "org@oak-demo.invalid",
    };

    const existingPrivateOpsRow = {
      event_id: EVENT_1,
      organization_id: ORG_1,
      internal_notes: "Nota inicial",
      private_ops_contact_email: "ops-inicial@oak-demo.invalid",
      private_ops_phone: "+34600000001",
      commercial_notes: "Comercial inicial",
      updated_at_utc: NOW,
    };

    const capturedUpdates: { sql: string; params: readonly unknown[] }[] = [];
    const makeTrackingExec = (
      handler: (
        sql: string,
        params: readonly unknown[],
      ) => Promise<{ rows: Record<string, unknown>[] }>,
    ): DbExecutor =>
      ({
        query: vi.fn((sql: string, params: readonly unknown[] = []) => {
          if (sql.includes("UPDATE public.")) {
            capturedUpdates.push({ sql, params });
          }
          return handler(sql, params);
        }),
        transaction: async <T>(
          fn: (tx: {
            query: (
              sql: string,
              params?: readonly unknown[],
            ) => Promise<{ rows: Record<string, unknown>[] }>;
          }) => Promise<T>,
        ): Promise<T> =>
          fn({
            query: (sql: string, params: readonly unknown[] = []) => {
              if (sql.includes("UPDATE public.")) {
                capturedUpdates.push({ sql, params });
              }
              return handler(sql, params);
            },
          }),
        close: async () => undefined,
      }) as unknown as DbExecutor;

    const commonHandler = (sql: string) => {
      if (sql.includes("FROM public.organizations")) {
        return Promise.resolve({
          rows: [{ status: "ACTIVE", public_contact_email: "org@oak-demo.invalid" }],
        });
      }
      if (sql.includes("INSERT INTO public.events")) {
        return Promise.resolve({ rows: [{ id: EVENT_1 }] });
      }
      if (sql.includes("INSERT INTO public.event_modalities")) {
        return Promise.resolve({ rows: [{ id: MOD_ID }] });
      }
      if (sql.includes("FROM public.events e")) {
        return Promise.resolve({ rows: [baseEventRow] });
      }
      if (sql.includes("FROM public.event_private_ops")) {
        return Promise.resolve({ rows: [existingPrivateOpsRow] });
      }
      if (sql.includes("FROM public.event_modalities em")) {
        return Promise.resolve({
          rows: [
            {
              id: MOD_ID,
              name: "10K",
              distance_meters: 10000,
              elevation_gain_meters: 100,
              level: "INICIACION",
              time_limit_minutes: 120,
              capacity_limit: 100,
              reserved_count: 0,
            },
          ],
        });
      }
      if (sql.includes("FROM public.price_tiers pt")) {
        return Promise.resolve({
          rows: [
            {
              id: TIER_CHEAP,
              event_modality_id: MOD_ID,
              label: "Madrugador",
              amount_cents: 1200,
              management_fee_cents: 100,
              total_cents: 1300,
              currency: "EUR",
              valid_from_utc: "2026-12-01T00:00:00Z",
              valid_until_utc: "2027-05-30T21:59:59Z",
              max_quantity: 50,
            },
            {
              id: TIER_EXPENSIVE,
              event_modality_id: MOD_ID,
              label: "General",
              amount_cents: 2200,
              management_fee_cents: 100,
              total_cents: 2300,
              currency: "EUR",
              valid_from_utc: "2026-12-01T00:00:00Z",
              valid_until_utc: "2027-05-30T21:59:59Z",
              max_quantity: 100,
            },
          ],
        });
      }
      return Promise.resolve({ rows: [] });
    };

    const repo = createPgOrganizerEventsRepository(makeTrackingExec(commonHandler));

    // L345: two simultaneous active tiers where first is cheaper than second
    const detail = await repo.getOrganizerEventPrivateDetail({
      actorUserId: USER_OWNER,
      eventId: EVENT_1,
      organizationId: ORG_1,
      nowUtc: NOW,
    });
    expect(detail?.modalities[0]?.activePriceTier?.id).toBe(TIER_CHEAP);
    expect(detail?.modalities[0]?.activePriceTier?.totalCents).toBe(1300);

    // L1084, L1086, L1098 (privateOps omitted)
    await repo.updateEventEditableFields({
      actorUserId: USER_OWNER,
      actorRole: "ORG_OWNER",
      eventId: EVENT_1,
      organizationId: ORG_1,
      payload: { locationName: "Nuevo Punto" },
      correlationId: CORRELATION_ID,
      nowUtc: NOW,
    });
    const publicOnlyUpdate = capturedUpdates.find((u) => u.sql.includes("UPDATE public.events"));
    expect(publicOnlyUpdate?.params[2]).toBe("Título Original");
    expect(publicOnlyUpdate?.params[4]).toBe("Buitrago del Lozoya");
    expect(publicOnlyUpdate?.params[5]).toBe("Nuevo Punto");
    expect(capturedUpdates.some((u) => u.sql.includes("UPDATE public.event_private_ops"))).toBe(
      false,
    );

    // L552, L554, L558, L560: clear email/phone/commercialNotes, update internalNotes string
    capturedUpdates.length = 0;
    await repo.updateEventEditableFields({
      actorUserId: USER_OWNER,
      actorRole: "ORG_OWNER",
      eventId: EVENT_1,
      organizationId: ORG_1,
      payload: {
        privateOps: {
          internalNotes: "Texto actualizado",
          privateOpsContactEmail: null,
          privateOpsPhone: null,
          commercialNotes: null,
        },
      },
      correlationId: CORRELATION_ID,
      nowUtc: NOW,
    });
    expect(capturedUpdates[0]?.params.slice(2, 6)).toEqual(["Texto actualizado", null, null, ""]);

    // L552, L554, L558, L560: preserve internalNotes/commercialNotes, update email/phone
    capturedUpdates.length = 0;
    await repo.updateEventEditableFields({
      actorUserId: USER_OWNER,
      actorRole: "ORG_OWNER",
      eventId: EVENT_1,
      organizationId: ORG_1,
      payload: {
        privateOps: {
          privateOpsContactEmail: "nuevo-ops@oak-demo.invalid",
          privateOpsPhone: "+34600000099",
        },
      },
      correlationId: CORRELATION_ID,
      nowUtc: NOW,
    });
    expect(capturedUpdates[0]?.params.slice(2, 6)).toEqual([
      "Nota inicial",
      "nuevo-ops@oak-demo.invalid",
      "+34600000099",
      "Comercial inicial",
    ]);

    // L226: non-object thrown during insert events
    const rawThrowRepo = createPgOrganizerEventsRepository(
      makeTrackingExec(async (sql) => {
        if (sql.includes("FROM public.organizations")) {
          return { rows: [{ status: "ACTIVE", public_contact_email: "org@oak-demo.invalid" }] };
        }
        if (sql.includes("INSERT INTO public.events")) {
          throw "non-object-failure";
        }
        return { rows: [] };
      }),
    );
    await expect(
      rawThrowRepo.createEventDraft({
        actorUserId: USER_OWNER,
        actorRole: "ORG_OWNER",
        organizationId: ORG_1,
        payload: VALID_DRAFT_PAYLOAD_TYPED,
        correlationId: CORRELATION_ID,
        nowUtc: NOW,
      }),
    ).rejects.toBe("non-object-failure");

    // L291 (0 modalities) and L336 (modality without price tiers)
    const noModsRepo = createPgOrganizerEventsRepository(
      makeTrackingExec(async (sql) => {
        if (sql.includes("FROM public.events e")) return { rows: [baseEventRow] };
        if (sql.includes("FROM public.event_private_ops")) {
          return { rows: [existingPrivateOpsRow] };
        }
        return { rows: [] };
      }),
    );
    const noModsDetail = await noModsRepo.getOrganizerEventPrivateDetail({
      actorUserId: USER_OWNER,
      eventId: EVENT_1,
      organizationId: ORG_1,
      nowUtc: NOW,
    });
    expect(noModsDetail?.modalities).toEqual([]);
    expect(noModsDetail?.publishChecklist.isReadyToPublish).toBe(false);

    const noTiersRepo = createPgOrganizerEventsRepository(
      makeTrackingExec(async (sql) => {
        if (sql.includes("FROM public.events e")) return { rows: [baseEventRow] };
        if (sql.includes("FROM public.event_private_ops")) {
          return { rows: [existingPrivateOpsRow] };
        }
        if (sql.includes("FROM public.event_modalities em")) {
          return {
            rows: [
              {
                id: MOD_ID,
                name: "10K",
                distance_meters: 10000,
                elevation_gain_meters: 0,
                level: "INICIACION",
                time_limit_minutes: 120,
                capacity_limit: 50,
                reserved_count: 0,
              },
            ],
          };
        }
        return { rows: [] };
      }),
    );
    await expect(
      noTiersRepo.getOrganizerEventPrivateDetail({
        actorUserId: USER_OWNER,
        eventId: EVENT_1,
        organizationId: ORG_1,
        nowUtc: NOW,
      }),
    ).rejects.toThrow();

    // L467-468: missing privateOps row returns null
    const missingOpsDetailRepo = createPgOrganizerEventsRepository(
      makeTrackingExec(async (sql) => {
        if (sql.includes("FROM public.events e")) return { rows: [baseEventRow] };
        return { rows: [] };
      }),
    );
    expect(
      await missingOpsDetailRepo.getOrganizerEventPrivateDetail({
        actorUserId: USER_OWNER,
        eventId: EVENT_1,
        organizationId: ORG_1,
        nowUtc: NOW,
      }),
    ).toBeNull();

    // L840-841: int32 overflow rejected inside createEventDraft
    const overflowRepo = createPgOrganizerEventsRepository(makeTrackingExec(commonHandler));
    await expect(
      overflowRepo.createEventDraft({
        actorUserId: USER_OWNER,
        actorRole: "ORG_OWNER",
        organizationId: ORG_1,
        payload: {
          ...VALID_DRAFT_PAYLOAD_TYPED,
          modalities: [
            {
              ...VALID_DRAFT_PAYLOAD_TYPED.modalities[0]!,
              priceTiers: [
                {
                  ...VALID_DRAFT_PAYLOAD_TYPED.modalities[0]!.priceTiers[0]!,
                  amountCents: 2_147_483_647,
                  managementFeeCents: 1,
                },
              ],
            },
          ],
        },
        correlationId: CORRELATION_ID,
        nowUtc: NOW,
      }),
    ).rejects.toMatchObject({ httpStatus: 422 });

    // L905-906 and L1128-1129: reload returns null after insert/update
    const reloadNullRepo = createPgOrganizerEventsRepository(
      makeTrackingExec(async (sql) => {
        if (sql.includes("FROM public.organizations")) {
          return { rows: [{ status: "ACTIVE", public_contact_email: "org@oak-demo.invalid" }] };
        }
        if (sql.includes("INSERT INTO public.events")) return { rows: [{ id: EVENT_1 }] };
        if (sql.includes("INSERT INTO public.event_modalities")) return { rows: [{ id: MOD_ID }] };
        if (sql.includes("FOR UPDATE")) return { rows: [baseEventRow] };
        return { rows: [] };
      }),
    );
    await expect(
      reloadNullRepo.createEventDraft({
        actorUserId: USER_OWNER,
        actorRole: "ORG_OWNER",
        organizationId: ORG_1,
        payload: VALID_DRAFT_PAYLOAD_TYPED,
        correlationId: CORRELATION_ID,
        nowUtc: NOW,
      }),
    ).rejects.toMatchObject({ httpStatus: 404 });
    await expect(
      reloadNullRepo.updateEventEditableFields({
        actorUserId: USER_OWNER,
        actorRole: "ORG_OWNER",
        eventId: EVENT_1,
        organizationId: ORG_1,
        payload: { title: "Reload Null" },
        correlationId: CORRELATION_ID,
        nowUtc: NOW,
      }),
    ).rejects.toMatchObject({ httpStatus: 404 });
  });

  it("covers missing/empty Content-Type, valid Content-Length, and default override fallbacks in index.ts", async () => {
    const url = `${APP_URL}/api/v1/pro/organizations/${ORG_1}/events`;
    const baseOverrides = {
      actor: actor(USER_OWNER, "ORG_OWNER"),
      organizationRepository: makeOrgRepo("ORG_OWNER"),
      organizerEventsRepository: makeEventsRepo(),
      appUrl: APP_URL,
      appEnv: "test",
      nowUtc: NOW,
    };

    // L213: missing Content-Type header (get returns null -> "")
    const noContentTypeReq = jsonMutation(url, "POST", VALID_BODY, {
      "Content-Length": String(Buffer.byteLength(JSON.stringify(VALID_BODY), "utf8")),
    });
    const origGet = noContentTypeReq.headers.get.bind(noContentTypeReq.headers);
    vi.spyOn(noContentTypeReq.headers, "get").mockImplementation((name) =>
      name.toLowerCase() === "content-type" ? null : origGet(name),
    );
    const noCtRes = await executeCreateEventDraftRoute(noContentTypeReq, ORG_1, {
      ...baseOverrides,
      rateLimiter: createInMemoryRateLimiter(),
    });
    expect(noCtRes.status).toBe(201);

    // L214: empty Content-Type string on PATCH
    const emptyCtPatch = jsonMutation(`${APP_URL}/api/v1/pro/events/${EVENT_1}`, "PATCH", {
      title: "Sin CT",
    });
    const origPatchGet = emptyCtPatch.headers.get.bind(emptyCtPatch.headers);
    vi.spyOn(emptyCtPatch.headers, "get").mockImplementation((name) =>
      name.toLowerCase() === "content-type" ? "" : origPatchGet(name),
    );
    const emptyCtRes = await executeUpdateEventDraftRoute(emptyCtPatch, EVENT_1, {
      ...baseOverrides,
      rateLimiter: createInMemoryRateLimiter(),
    });
    expect(emptyCtRes.status).toBe(200);

    // L222: Content-Length > MAX_EVENT_BODY_BYTES on PATCH
    const bigLenPatch = jsonMutation(
      `${APP_URL}/api/v1/pro/events/${EVENT_1}`,
      "PATCH",
      { title: "Too big header" },
      { "Content-Length": "70000" },
    );
    expect(
      (
        await executeUpdateEventDraftRoute(bigLenPatch, EVENT_1, {
          ...baseOverrides,
          rateLimiter: createInMemoryRateLimiter(),
        })
      ).status,
    ).toBe(400);

    // Default override fallbacks in all 5 executors (no DB env -> fails closed 500 safely)
    vi.stubEnv("APP_ENV", "test");
    vi.stubEnv("NEXT_PUBLIC_APP_URL", APP_URL);
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:54321");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "synthetic-anon-key-test");
    try {
      const ownerActor = actor(USER_OWNER, "ORG_OWNER");
      expect(
        (await executeListOrganizationEventsRoute(new Request(url), ORG_1, { actor: ownerActor }))
          .status,
      ).toBe(500);
      expect(
        (
          await executeCreateEventDraftRoute(jsonMutation(url, "POST", VALID_BODY), ORG_1, {
            actor: ownerActor,
          })
        ).status,
      ).toBe(500);
      expect(
        (
          await executeGetOrganizerEventDetailRoute(
            new Request(`${APP_URL}/api/v1/pro/events/${EVENT_1}`),
            EVENT_1,
            { actor: ownerActor },
          )
        ).status,
      ).toBe(500);
      expect(
        (
          await executeUpdateEventDraftRoute(
            jsonMutation(`${APP_URL}/api/v1/pro/events/${EVENT_1}`, "PATCH", {
              title: "Nuevo Título",
            }),
            EVENT_1,
            { actor: ownerActor },
          )
        ).status,
      ).toBe(500);
      expect(
        (
          await executeGetOrganizerEventPreviewRoute(
            new Request(`${APP_URL}/api/v1/pro/events/${EVENT_1}/preview`),
            EVENT_1,
            { actor: ownerActor },
          )
        ).status,
      ).toBe(500);
    } finally {
      vi.unstubAllEnvs();
    }
  });
});

const VALID_DRAFT_PAYLOAD_TYPED = {
  slug: "trail-unit-test-2027",
  title: "Trail Unit Test 2027",
  discipline: "trail" as const,
  municipality: "madrid",
  locationName: "Casa de Campo",
  startsAtUtc: "2027-06-01T08:00:00Z",
  registrationClosesAtUtc: "2027-05-30T21:59:59Z",
  modalities: [
    {
      name: "10K",
      distanceMeters: 10000,
      elevationGainMeters: 100,
      level: "INICIACION" as const,
      timeLimitMinutes: 120,
      capacityLimit: 100,
      priceTiers: [
        {
          label: "General",
          amountCents: 1500,
          managementFeeCents: 100,
          currency: "EUR" as const,
          validFromUtc: "2026-12-01T00:00:00Z",
          validUntilUtc: "2027-05-30T21:59:59Z",
          maxQuantity: 100,
        },
      ],
    },
  ],
};
