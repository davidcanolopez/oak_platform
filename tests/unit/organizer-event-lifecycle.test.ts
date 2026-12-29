import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST as cancelEventRoute } from "@/app/api/v1/pro/events/[eventId]/cancel/route";
import { POST as closeEventRoute } from "@/app/api/v1/pro/events/[eventId]/close/route";
import { POST as publishEventRoute } from "@/app/api/v1/pro/events/[eventId]/publish/route";
import { POST as unpublishEventRoute } from "@/app/api/v1/pro/events/[eventId]/unpublish/route";
import type { EventStatus } from "@/modules/catalog/domain/catalog";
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
  assertEventCanUnpublish,
  assertEventLifecycleTransition,
  buildCancelEventAuditMetadata,
  buildLifecycleTransitionAuditMetadata,
  cancelEvent,
  closeEventRegistrations,
  createPgOrganizerEventsRepository,
  eventCancelReasonRequiredError,
  eventInvalidStateTransitionError,
  eventPublishChecklistIncompleteError,
  eventTerminalStateImmutableError,
  eventUnpublishHasActiveOrConfirmedRegistrationsError,
  executeCancelEventRoute,
  executeCloseEventRegistrationsRoute,
  executePublishEventRoute,
  executeUnpublishEventRoute,
  isTerminalEventStatus,
  OrganizerOpsDomainError,
  parseCancelEventRequest,
  publishEvent,
  unpublishEvent,
  type OrganizerEventLifecycleRepository,
  type OrganizerEventsRepository,
} from "@/modules/organizer-ops";
import {
  CancelEventRequestSchema,
  EventLifecycleTransitionResponseSchema,
} from "@/shared/contracts/organizer-ops";
import type { DbExecutor } from "@/shared/infrastructure/db";

const APP_URL = "http://localhost:3000";
const NOW = new Date("2026-12-29T10:00:00.000Z");
const CORRELATION_ID = "c5040000-0000-4000-8000-000000000001";
const ORG_1 = "10000000-0000-4000-8000-000000000001";
const EVENT_1 = "45040000-0000-4000-8000-000000000001";
const AUDIT_1 = "95040000-0000-4000-8000-000000000001";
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

function makeEventsRepo(overrides?: Partial<OrganizerEventsRepository>): OrganizerEventsRepository {
  return {
    listOrganizationEvents: vi.fn(),
    createEventDraft: vi.fn(),
    findEventOwnershipHeader: vi.fn().mockResolvedValue({
      kind: "found",
      event: { id: EVENT_1, organizationId: ORG_1, status: "DRAFT" },
    }),
    getOrganizerEventPrivateDetail: vi.fn(),
    updateEventEditableFields: vi.fn(),
    getOrganizerEventPreview: vi.fn(),
    ...overrides,
  };
}

function makeLifecycleRepo(
  overrides?: Partial<OrganizerEventLifecycleRepository>,
): OrganizerEventLifecycleRepository {
  return {
    publishEvent: vi.fn().mockResolvedValue({
      eventId: EVENT_1,
      previousStatus: "DRAFT",
      status: "PUBLISHED",
      auditLogId: AUDIT_1,
      transitionedAtUtc: NOW.toISOString(),
    }),
    unpublishEvent: vi.fn().mockResolvedValue({
      eventId: EVENT_1,
      previousStatus: "PUBLISHED",
      status: "DRAFT",
      auditLogId: AUDIT_1,
      transitionedAtUtc: NOW.toISOString(),
    }),
    closeEventRegistrations: vi.fn().mockResolvedValue({
      eventId: EVENT_1,
      previousStatus: "PUBLISHED",
      status: "CLOSED",
      auditLogId: AUDIT_1,
      transitionedAtUtc: NOW.toISOString(),
    }),
    cancelEvent: vi.fn().mockResolvedValue({
      eventId: EVENT_1,
      previousStatus: "PUBLISHED",
      status: "CANCELLED",
      auditLogId: AUDIT_1,
      transitionedAtUtc: NOW.toISOString(),
    }),
    ...overrides,
  };
}

function emptyPost(url: string, headers?: Record<string, string>): Request {
  return new Request(url, {
    method: "POST",
    headers: {
      Origin: APP_URL,
      Host: "localhost:3000",
      "x-correlation-id": CORRELATION_ID,
      ...headers,
    },
  });
}

function jsonPost(url: string, body: unknown, headers?: Record<string, string>): Request {
  return new Request(url, {
    method: "POST",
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

function makeMockExecutor(
  handler: (
    sql: string,
    params?: readonly unknown[],
  ) => Promise<{ rows: Record<string, unknown>[] }>,
): DbExecutor {
  return {
    query: vi.fn((sql: string, params?: readonly unknown[]) => handler(sql, params)),
    transaction: async <T>(
      fn: (tx: {
        query: (
          sql: string,
          params?: readonly unknown[],
        ) => Promise<{ rows: Record<string, unknown>[] }>;
      }) => Promise<T>,
    ): Promise<T> =>
      fn({ query: (sql: string, params?: readonly unknown[]) => handler(sql, params) }),
    close: async () => undefined,
  } as unknown as DbExecutor;
}

function makeEventRow(
  status: EventStatus,
  overrides?: Record<string, unknown>,
): Record<string, unknown> {
  return {
    id: EVENT_1,
    organization_id: ORG_1,
    slug: "trail-lifecycle-2027",
    title: "Trail Lifecycle 2027",
    discipline: "trail",
    status,
    region: "Comunidad de Madrid",
    municipality: "Navacerrada",
    location_name: "La Barranca",
    starts_at_utc: "2027-06-15T08:00:00.000Z",
    registration_closes_at_utc: "2027-06-12T21:59:59.000Z",
    timezone: "Europe/Madrid",
    regulation_summary: "Reglamento completo.",
    cancellation_policy_summary: "Política completa.",
    public_contact_email: "contacto@oak-demo.invalid",
    ...overrides,
  };
}

beforeEach(() => {
  resetAuthRateLimiterForTests();
});

describe("P5-004 event-lifecycle domain rules and contracts", () => {
  it("validates CancelEventRequestSchema and EventLifecycleTransitionResponseSchema strictly", () => {
    expect(CancelEventRequestSchema.parse({ reason: "  Causa meteorológica  " })).toEqual({
      reason: "Causa meteorológica",
    });
    expect(CancelEventRequestSchema.safeParse({ reason: "abcd" }).success).toBe(false);
    expect(CancelEventRequestSchema.safeParse({ reason: "a".repeat(501) }).success).toBe(false);
    expect(CancelEventRequestSchema.safeParse({ reason: "Motivo <script>" }).success).toBe(false);
    expect(CancelEventRequestSchema.safeParse({ reason: "Motivo\x00malo" }).success).toBe(false);
    expect(CancelEventRequestSchema.safeParse({ reason: "Motivo\nsalto" }).success).toBe(false);
    expect(
      CancelEventRequestSchema.safeParse({ reason: "Motivo válido", extra: true }).success,
    ).toBe(false);

    expect(
      EventLifecycleTransitionResponseSchema.safeParse({
        eventId: EVENT_1,
        previousStatus: "DRAFT",
        status: "PUBLISHED",
        auditLogId: AUDIT_1,
        transitionedAtUtc: NOW.toISOString(),
      }).success,
    ).toBe(true);
    expect(
      EventLifecycleTransitionResponseSchema.safeParse({
        eventId: EVENT_1,
        previousStatus: "DRAFT",
        status: "PUBLISHED",
        auditLogId: AUDIT_1,
        transitionedAtUtc: NOW.toISOString(),
        extra: "nope",
      }).success,
    ).toBe(false);
  });

  it("enforces full 5x4 event lifecycle transition matrix (AC-J06-06 / NT-16)", () => {
    expect(isTerminalEventStatus("DRAFT")).toBe(false);
    expect(isTerminalEventStatus("PUBLISHED")).toBe(false);
    expect(isTerminalEventStatus("CLOSED")).toBe(false);
    expect(isTerminalEventStatus("CANCELLED")).toBe(true);
    expect(isTerminalEventStatus("COMPLETED")).toBe(true);

    const matrix: readonly (readonly [
      EventStatus,
      "PUBLISHED" | "DRAFT" | "CLOSED" | "CANCELLED",
      "OK" | "EVENT_INVALID_STATE_TRANSITION" | "EVENT_TERMINAL_STATE_IMMUTABLE",
    ])[] = [
      ["DRAFT", "PUBLISHED", "OK"],
      ["DRAFT", "DRAFT", "EVENT_INVALID_STATE_TRANSITION"],
      ["DRAFT", "CLOSED", "EVENT_INVALID_STATE_TRANSITION"],
      ["DRAFT", "CANCELLED", "OK"],
      ["PUBLISHED", "PUBLISHED", "EVENT_INVALID_STATE_TRANSITION"],
      ["PUBLISHED", "DRAFT", "OK"],
      ["PUBLISHED", "CLOSED", "OK"],
      ["PUBLISHED", "CANCELLED", "OK"],
      ["CLOSED", "PUBLISHED", "EVENT_INVALID_STATE_TRANSITION"],
      ["CLOSED", "DRAFT", "EVENT_INVALID_STATE_TRANSITION"],
      ["CLOSED", "CLOSED", "EVENT_INVALID_STATE_TRANSITION"],
      ["CLOSED", "CANCELLED", "OK"],
      ["CANCELLED", "PUBLISHED", "EVENT_TERMINAL_STATE_IMMUTABLE"],
      ["CANCELLED", "DRAFT", "EVENT_TERMINAL_STATE_IMMUTABLE"],
      ["CANCELLED", "CLOSED", "EVENT_TERMINAL_STATE_IMMUTABLE"],
      ["CANCELLED", "CANCELLED", "EVENT_TERMINAL_STATE_IMMUTABLE"],
      ["COMPLETED", "PUBLISHED", "EVENT_TERMINAL_STATE_IMMUTABLE"],
      ["COMPLETED", "DRAFT", "EVENT_TERMINAL_STATE_IMMUTABLE"],
      ["COMPLETED", "CLOSED", "EVENT_TERMINAL_STATE_IMMUTABLE"],
      ["COMPLETED", "CANCELLED", "EVENT_TERMINAL_STATE_IMMUTABLE"],
    ];

    for (const [from, to, expected] of matrix) {
      if (expected === "OK") {
        expect(() => assertEventLifecycleTransition(from, to)).not.toThrow();
      } else {
        expect(() => assertEventLifecycleTransition(from, to)).toThrowError(
          expect.objectContaining({
            httpStatus: 409,
            code: expected,
          }),
        );
      }
    }
  });

  it("enforces unpublish double guard and builds PII-free audit metadata", () => {
    expect(() => assertEventCanUnpublish([], 0)).not.toThrow();
    expect(() =>
      assertEventCanUnpublish([{ reservedCount: 0 }, { reservedCount: 0 }], 0),
    ).not.toThrow();
    expect(() => assertEventCanUnpublish([{ reservedCount: 1 }], 0)).toThrowError(
      expect.objectContaining({
        httpStatus: 409,
        code: "EVENT_UNPUBLISH_HAS_ACTIVE_OR_CONFIRMED_REGISTRATIONS",
      }),
    );
    expect(() => assertEventCanUnpublish([{ reservedCount: 0 }], 1)).toThrowError(
      expect.objectContaining({
        httpStatus: 409,
        code: "EVENT_UNPUBLISH_HAS_ACTIVE_OR_CONFIRMED_REGISTRATIONS",
      }),
    );

    expect(buildLifecycleTransitionAuditMetadata("DRAFT", "PUBLISHED")).toEqual({
      from_status: "DRAFT",
      to_status: "PUBLISHED",
    });
    expect(
      buildCancelEventAuditMetadata({
        previousStatus: "DRAFT",
        confirmedCountAtCancel: 0,
        pendingPaymentCountAtCancel: 0,
        reasonLength: 18,
      }),
    ).toEqual({
      from_status: "DRAFT",
      to_status: "CANCELLED",
      confirmedCountAtCancel: 0,
      pendingPaymentCountAtCancel: 0,
      refundsPendingExternalReconciliation: false,
      reasonLength: 18,
    });
    expect(
      buildCancelEventAuditMetadata({
        previousStatus: "PUBLISHED",
        confirmedCountAtCancel: 2,
        pendingPaymentCountAtCancel: 0,
        reasonLength: 24,
      }),
    ).toEqual({
      from_status: "PUBLISHED",
      to_status: "CANCELLED",
      confirmedCountAtCancel: 2,
      pendingPaymentCountAtCancel: 0,
      refundsPendingExternalReconciliation: true,
      reasonLength: 24,
    });
    expect(
      buildCancelEventAuditMetadata({
        previousStatus: "CLOSED",
        confirmedCountAtCancel: 0,
        pendingPaymentCountAtCancel: 1,
        reasonLength: 12,
      }).refundsPendingExternalReconciliation,
    ).toBe(true);
  });

  it("exposes exact error codes from organizer-ops-errors factories", () => {
    const checklistErr = eventPublishChecklistIncompleteError([
      {
        itemKey: "regulation_summary",
        section: "reglamento",
        userMessageEs: "Añade un resumen del reglamento de la prueba.",
      },
    ]);
    expect(checklistErr.httpStatus).toBe(422);
    expect(checklistErr.code).toBe("EVENT_PUBLISH_CHECKLIST_INCOMPLETE");
    expect(checklistErr.missingChecklistItems).toHaveLength(1);

    expect(eventCancelReasonRequiredError()).toMatchObject({
      httpStatus: 422,
      code: "EVENT_CANCEL_REASON_REQUIRED",
    });
    expect(eventUnpublishHasActiveOrConfirmedRegistrationsError()).toMatchObject({
      httpStatus: 409,
      code: "EVENT_UNPUBLISH_HAS_ACTIVE_OR_CONFIRMED_REGISTRATIONS",
    });
    expect(eventTerminalStateImmutableError()).toMatchObject({
      httpStatus: 409,
      code: "EVENT_TERMINAL_STATE_IMMUTABLE",
    });
    expect(eventInvalidStateTransitionError("DRAFT", "CLOSED")).toMatchObject({
      httpStatus: 409,
      code: "EVENT_INVALID_STATE_TRANSITION",
    });
  });

  it("parses CancelEventRequest distinguishing EVENT_CANCEL_REASON_REQUIRED from VALIDATION_ERROR", () => {
    expect(parseCancelEventRequest({ reason: "  Motivo válido  " })).toEqual({
      reason: "Motivo válido",
    });

    for (const missingReason of [
      {},
      { reason: null },
      { reason: "" },
      { reason: "    " },
      { reason: undefined },
    ]) {
      expect(() => parseCancelEventRequest(missingReason)).toThrowError(
        expect.objectContaining({
          httpStatus: 422,
          code: "EVENT_CANCEL_REASON_REQUIRED",
        }),
      );
    }

    for (const invalidPayload of [
      null,
      [],
      "texto",
      { reason: 12345 },
      { reason: "abcd" },
      { reason: "x".repeat(501) },
      { reason: "<b>hola</b>" },
      { reason: "hola\x00mundo" },
      { reason: "Motivo válido", extra: true },
      { reason: "   ", extra: true },
    ]) {
      expect(() => parseCancelEventRequest(invalidPayload)).toThrowError(
        expect.objectContaining({
          httpStatus: 422,
          code: "VALIDATION_ERROR",
        }),
      );
    }
  });
});

describe("P5-004 lifecycle service, route executors and Next handlers", () => {
  it("allows empty body without Content-Type for publish/unpublish/close and propagates missingChecklistItems", async () => {
    const base = {
      actor: actor(USER_OWNER, "ORG_OWNER"),
      organizationRepository: makeOrgRepo("ORG_OWNER"),
      organizerEventsRepository: makeEventsRepo(),
      organizerEventLifecycleRepository: makeLifecycleRepo(),
      appUrl: APP_URL,
      appEnv: "test",
      nowUtc: NOW,
    };

    const pub = await executePublishEventRoute(
      emptyPost(`${APP_URL}/api/v1/pro/events/${EVENT_1}/publish`),
      EVENT_1,
      { ...base, rateLimiter: createInMemoryRateLimiter() },
    );
    expect(pub.status).toBe(200);
    expect(pub.headers["Cache-Control"]).toBe("no-store");
    expect(pub.headers.Vary).toBe("Cookie");
    expect(pub.headers["x-correlation-id"]).toBe(CORRELATION_ID);

    const unpub = await executeUnpublishEventRoute(
      emptyPost(`${APP_URL}/api/v1/pro/events/${EVENT_1}/unpublish`),
      EVENT_1,
      { ...base, rateLimiter: createInMemoryRateLimiter() },
    );
    expect(unpub.status).toBe(200);

    const closed = await executeCloseEventRegistrationsRoute(
      emptyPost(`${APP_URL}/api/v1/pro/events/${EVENT_1}/close`),
      EVENT_1,
      { ...base, rateLimiter: createInMemoryRateLimiter() },
    );
    expect(closed.status).toBe(200);

    const incompletePub = await executePublishEventRoute(
      emptyPost(`${APP_URL}/api/v1/pro/events/${EVENT_1}/publish`),
      EVENT_1,
      {
        ...base,
        organizerEventLifecycleRepository: makeLifecycleRepo({
          publishEvent: vi.fn().mockRejectedValue(
            eventPublishChecklistIncompleteError([
              {
                itemKey: "registration_window",
                section: "fechas",
                userMessageEs:
                  "El cierre de inscripciones debe estar en el futuro y ser anterior o igual al inicio del evento.",
              },
            ]),
          ),
        }),
        rateLimiter: createInMemoryRateLimiter(),
      },
    );
    expect(incompletePub.status).toBe(422);
    expect(incompletePub.body).toMatchObject({
      code: "EVENT_PUBLISH_CHECKLIST_INCOMPLETE",
      missingChecklistItems: [
        {
          itemKey: "registration_window",
          section: "fechas",
        },
      ],
    });
  });

  it("handles cancel body parsing, CSRF, authz, rate limits, ownership and service direct calls", async () => {
    const base = {
      actor: actor(USER_OWNER, "ORG_OWNER"),
      organizationRepository: makeOrgRepo("ORG_OWNER"),
      organizerEventsRepository: makeEventsRepo(),
      organizerEventLifecycleRepository: makeLifecycleRepo(),
      appUrl: APP_URL,
      appEnv: "test",
      nowUtc: NOW,
    };

    const cancelUrl = `${APP_URL}/api/v1/pro/events/${EVENT_1}/cancel`;
    const csrf = await executeCancelEventRoute(
      jsonPost(cancelUrl, { reason: "Motivo válido" }, { Origin: "https://evil.invalid" }),
      EVENT_1,
      { ...base, rateLimiter: createInMemoryRateLimiter() },
    );
    expect(csrf.status).toBe(403);

    const xml = await executeCancelEventRoute(
      jsonPost(cancelUrl, "<reason/>", { "Content-Type": "application/xml" }),
      EVENT_1,
      { ...base, rateLimiter: createInMemoryRateLimiter() },
    );
    expect(xml.status).toBe(415);

    const emptyBody = await executeCancelEventRoute(emptyPost(cancelUrl), EVENT_1, {
      ...base,
      rateLimiter: createInMemoryRateLimiter(),
    });
    expect(emptyBody.status).toBe(400);

    const badJson = await executeCancelEventRoute(jsonPost(cancelUrl, "{invalid"), EVENT_1, {
      ...base,
      rateLimiter: createInMemoryRateLimiter(),
    });
    expect(badJson.status).toBe(400);

    const missingReason = await executeCancelEventRoute(
      jsonPost(cancelUrl, { reason: "   " }),
      EVENT_1,
      { ...base, rateLimiter: createInMemoryRateLimiter() },
    );
    expect(missingReason.status).toBe(422);
    expect((missingReason.body as { code: string }).code).toBe("EVENT_CANCEL_REASON_REQUIRED");

    const viewer = await executeCancelEventRoute(
      jsonPost(cancelUrl, { reason: "Motivo válido" }),
      EVENT_1,
      {
        ...base,
        actor: actor(USER_VIEWER, "ORG_VIEWER"),
        organizationRepository: makeOrgRepo("ORG_VIEWER"),
        rateLimiter: createInMemoryRateLimiter(),
      },
    );
    expect(viewer.status).toBe(403);

    const admin = await executePublishEventRoute(
      emptyPost(`${APP_URL}/api/v1/pro/events/${EVENT_1}/publish`),
      EVENT_1,
      {
        ...base,
        actor: actor(USER_ADMIN, null, "ADMIN"),
        rateLimiter: createInMemoryRateLimiter(),
      },
    );
    expect(admin.status).toBe(403);

    const anon = await executeCloseEventRegistrationsRoute(
      emptyPost(`${APP_URL}/api/v1/pro/events/${EVENT_1}/close`),
      EVENT_1,
      { ...base, actor: createAnonymousActorContext(), rateLimiter: createInMemoryRateLimiter() },
    );
    expect(anon.status).toBe(401);

    const noOrg = await executeUnpublishEventRoute(
      emptyPost(`${APP_URL}/api/v1/pro/events/${EVENT_1}/unpublish`),
      EVENT_1,
      {
        ...base,
        organizerEventsRepository: makeEventsRepo({
          findEventOwnershipHeader: vi.fn().mockResolvedValue({ kind: "no_active_org" }),
        }),
        rateLimiter: createInMemoryRateLimiter(),
      },
    );
    expect(noOrg.status).toBe(403);

    const notFound = await executeCancelEventRoute(
      jsonPost(cancelUrl, { reason: "Motivo válido" }),
      EVENT_1,
      {
        ...base,
        organizerEventsRepository: makeEventsRepo({
          findEventOwnershipHeader: vi.fn().mockResolvedValue({ kind: "not_found" }),
        }),
        rateLimiter: createInMemoryRateLimiter(),
      },
    );
    expect(notFound.status).toBe(404);

    const cancelledOk = await executeCancelEventRoute(
      jsonPost(cancelUrl, { reason: "Tormenta eléctrica prevista" }),
      EVENT_1,
      { ...base, rateLimiter: createInMemoryRateLimiter() },
    );
    expect(cancelledOk.status).toBe(200);

    const rl = createInMemoryRateLimiter();
    for (let i = 0; i < 20; i += 1) {
      const ok = await executePublishEventRoute(
        emptyPost(`${APP_URL}/api/v1/pro/events/${EVENT_1}/publish`),
        EVENT_1,
        { ...base, rateLimiter: rl },
      );
      expect(ok.status).toBe(200);
    }
    const limited = await executePublishEventRoute(
      emptyPost(`${APP_URL}/api/v1/pro/events/${EVENT_1}/publish`),
      EVENT_1,
      { ...base, rateLimiter: rl },
    );
    expect(limited.status).toBe(429);
    expect(Number(limited.headers["Retry-After"])).toBeGreaterThanOrEqual(1);

    const directDeps = {
      actor: actor(USER_OWNER, "ORG_OWNER"),
      organizationRepository: makeOrgRepo("ORG_OWNER"),
      organizerEventsRepository: makeEventsRepo(),
      organizerEventLifecycleRepository: makeLifecycleRepo(),
      rateLimiter: createInMemoryRateLimiter(),
      correlationId: CORRELATION_ID,
      nowUtc: NOW,
    };
    expect((await publishEvent(EVENT_1, directDeps)).status).toBe("PUBLISHED");
    expect((await unpublishEvent(EVENT_1, directDeps)).status).toBe("DRAFT");
    expect((await closeEventRegistrations(EVENT_1, directDeps)).status).toBe("CLOSED");
    expect((await cancelEvent(EVENT_1, { reason: "Motivo directo" }, directDeps)).status).toBe(
      "CANCELLED",
    );

    const directRl = createInMemoryRateLimiter();
    for (let i = 0; i < 20; i += 1) {
      await publishEvent(EVENT_1, { ...directDeps, rateLimiter: directRl });
    }
    await expect(publishEvent(EVENT_1, { ...directDeps, rateLimiter: directRl })).rejects.toThrow(
      OrganizerOpsDomainError,
    );
  });

  it("wires the 4 Next.js lifecycle route handlers fail-closed (401 unauthenticated)", async () => {
    vi.stubEnv("APP_ENV", "test");
    vi.stubEnv("NEXT_PUBLIC_APP_URL", APP_URL);
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:54321");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "synthetic-anon-key-test");
    try {
      const ctx = { params: Promise.resolve({ eventId: EVENT_1 }) };
      expect(
        (await publishEventRoute(emptyPost(`${APP_URL}/api/v1/pro/events/${EVENT_1}/publish`), ctx))
          .status,
      ).toBe(401);
      expect(
        (
          await unpublishEventRoute(
            emptyPost(`${APP_URL}/api/v1/pro/events/${EVENT_1}/unpublish`),
            ctx,
          )
        ).status,
      ).toBe(401);
      expect(
        (await closeEventRoute(emptyPost(`${APP_URL}/api/v1/pro/events/${EVENT_1}/close`), ctx))
          .status,
      ).toBe(401);
      expect(
        (
          await cancelEventRoute(
            jsonPost(`${APP_URL}/api/v1/pro/events/${EVENT_1}/cancel`, {
              reason: "Motivo válido",
            }),
            ctx,
          )
        ).status,
      ).toBe(401);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("covers defensive branches in createPgOrganizerEventsRepository lifecycle methods", async () => {
    const suspendedRepo = createPgOrganizerEventsRepository(
      makeMockExecutor(async (sql) => {
        if (sql.includes("FROM public.organizations")) {
          return { rows: [{ status: "SUSPENDED" }] };
        }
        return { rows: [] };
      }),
    );
    await expect(
      suspendedRepo.publishEvent({
        actorUserId: USER_OWNER,
        actorRole: "ORG_OWNER",
        eventId: EVENT_1,
        organizationId: ORG_1,
        correlationId: CORRELATION_ID,
        nowUtc: NOW,
      }),
    ).rejects.toMatchObject({ httpStatus: 403 });

    const missingEventRepo = createPgOrganizerEventsRepository(
      makeMockExecutor(async (sql) => {
        if (sql.includes("FROM public.organizations")) {
          return { rows: [{ status: "ACTIVE" }] };
        }
        return { rows: [] };
      }),
    );
    await expect(
      missingEventRepo.closeEventRegistrations({
        actorUserId: USER_OWNER,
        actorRole: "ORG_OWNER",
        eventId: EVENT_1,
        organizationId: ORG_1,
        correlationId: CORRELATION_ID,
        nowUtc: NOW,
      }),
    ).rejects.toMatchObject({ httpStatus: 404 });

    const emptyAggregateFallbackRepo = createPgOrganizerEventsRepository(
      makeMockExecutor(async (sql) => {
        if (sql.includes("FROM public.organizations")) {
          return { rows: [{ status: "ACTIVE" }] };
        }
        if (sql.includes("FROM public.events e")) {
          return { rows: [makeEventRow("PUBLISHED")] };
        }
        if (sql.includes("FROM public.event_modalities")) {
          return { rows: [{ id: "55040000-0000-4000-8000-000000000001", reserved_count: 0 }] };
        }
        if (sql.includes("INSERT INTO public.audit_logs")) {
          return { rows: [{ id: AUDIT_1 }] };
        }
        return { rows: [] };
      }),
    );
    expect(
      await emptyAggregateFallbackRepo.unpublishEvent({
        actorUserId: USER_OWNER,
        actorRole: "ORG_OWNER",
        eventId: EVENT_1,
        organizationId: ORG_1,
        correlationId: CORRELATION_ID,
        nowUtc: NOW,
      }),
    ).toMatchObject({ status: "DRAFT", auditLogId: AUDIT_1 });

    expect(
      await emptyAggregateFallbackRepo.cancelEvent({
        actorUserId: USER_OWNER,
        actorRole: "ORG_OWNER",
        eventId: EVENT_1,
        organizationId: ORG_1,
        reason: "Motivo de prueba sintético",
        correlationId: CORRELATION_ID,
        nowUtc: NOW,
      }),
    ).toMatchObject({ status: "CANCELLED", auditLogId: AUDIT_1 });

    const missingAuditIdRepo = createPgOrganizerEventsRepository(
      makeMockExecutor(async (sql) => {
        if (sql.includes("FROM public.organizations")) {
          return { rows: [{ status: "ACTIVE" }] };
        }
        if (sql.includes("FROM public.events e")) {
          return { rows: [makeEventRow("PUBLISHED")] };
        }
        return { rows: [] };
      }),
    );
    await expect(
      missingAuditIdRepo.closeEventRegistrations({
        actorUserId: USER_OWNER,
        actorRole: "ORG_OWNER",
        eventId: EVENT_1,
        organizationId: ORG_1,
        correlationId: CORRELATION_ID,
        nowUtc: NOW,
      }),
    ).rejects.toThrow();

    const publishUnitRepo = createPgOrganizerEventsRepository(
      makeMockExecutor(async (sql) => {
        if (sql.includes("FROM public.organizations")) {
          return { rows: [{ status: "ACTIVE" }] };
        }
        if (sql.includes("FROM public.events e")) {
          return { rows: [makeEventRow("DRAFT")] };
        }
        if (sql.includes("FROM public.event_modalities em")) {
          return {
            rows: [
              {
                id: "55040000-0000-4000-8000-000000000001",
                name: "Trail 12K",
                distance_meters: 12000,
                elevation_gain_meters: 400,
                level: "MEDIO",
                time_limit_minutes: 180,
                capacity_limit: 100,
                reserved_count: 0,
              },
            ],
          };
        }
        if (sql.includes("FROM public.price_tiers pt")) {
          return {
            rows: [
              {
                id: "65040000-0000-4000-8000-000000000001",
                event_modality_id: "55040000-0000-4000-8000-000000000001",
                label: "General",
                amount_cents: 2000,
                management_fee_cents: 150,
                total_cents: 2150,
                currency: "EUR",
                valid_from_utc: "2026-12-01T00:00:00.000Z",
                valid_until_utc: "2027-06-12T21:59:59.000Z",
                max_quantity: 100,
              },
            ],
          };
        }
        if (sql.includes("INSERT INTO public.audit_logs")) {
          return { rows: [{ id: AUDIT_1 }] };
        }
        return { rows: [] };
      }),
    );
    expect(
      await publishUnitRepo.publishEvent({
        actorUserId: USER_OWNER,
        actorRole: "ORG_OWNER",
        eventId: EVENT_1,
        organizationId: ORG_1,
        correlationId: CORRELATION_ID,
        nowUtc: NOW,
      }),
    ).toEqual({
      eventId: EVENT_1,
      previousStatus: "DRAFT",
      status: "PUBLISHED",
      auditLogId: AUDIT_1,
      transitionedAtUtc: NOW.toISOString(),
    });

    const publishIncompleteRepo = createPgOrganizerEventsRepository(
      makeMockExecutor(async (sql) => {
        if (sql.includes("FROM public.organizations")) {
          return { rows: [{ status: "ACTIVE" }] };
        }
        if (sql.includes("FROM public.events e")) {
          return { rows: [makeEventRow("DRAFT", { regulation_summary: "" })] };
        }
        return { rows: [] };
      }),
    );
    await expect(
      publishIncompleteRepo.publishEvent({
        actorUserId: USER_OWNER,
        actorRole: "ORG_OWNER",
        eventId: EVENT_1,
        organizationId: ORG_1,
        correlationId: CORRELATION_ID,
        nowUtc: NOW,
      }),
    ).rejects.toMatchObject({
      httpStatus: 422,
      code: "EVENT_PUBLISH_CHECKLIST_INCOMPLETE",
    });

    vi.stubEnv("APP_ENV", "test");
    vi.stubEnv("NEXT_PUBLIC_APP_URL", APP_URL);
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:54321");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "synthetic-anon-key-test");
    try {
      const defaultOverrides = {
        actor: actor(USER_OWNER, "ORG_OWNER"),
        appEnv: "test",
      };
      expect(
        (
          await executePublishEventRoute(
            emptyPost(`${APP_URL}/api/v1/pro/events/not-a-uuid/publish`),
            "not-a-uuid",
            defaultOverrides,
          )
        ).status,
      ).toBe(422);
      expect(
        (
          await executeUnpublishEventRoute(
            emptyPost(`${APP_URL}/api/v1/pro/events/not-a-uuid/unpublish`),
            "not-a-uuid",
            defaultOverrides,
          )
        ).status,
      ).toBe(422);
      expect(
        (
          await executeCloseEventRegistrationsRoute(
            emptyPost(`${APP_URL}/api/v1/pro/events/not-a-uuid/close`),
            "not-a-uuid",
            defaultOverrides,
          )
        ).status,
      ).toBe(422);
      expect(
        (
          await executeCancelEventRoute(
            jsonPost(`${APP_URL}/api/v1/pro/events/not-a-uuid/cancel`, {
              reason: "Motivo válido",
            }),
            "not-a-uuid",
            defaultOverrides,
          )
        ).status,
      ).toBe(422);
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
