import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST as confirmFreePost } from "@/app/api/v1/registrations/[registrationId]/confirm-free/route";
import {
  buildAuthenticatedActorContext,
  createAnonymousActorContext,
  createInMemoryRateLimiter,
  type AuthenticatedActorContext,
} from "@/modules/identity";
import {
  CONFIRM_FREE_OUTBOX_TEMPLATE_VERSION,
  HOLD_TTL_MINUTES,
  HOLD_TTL_MS,
  REGISTRATION_RATE_LIMIT_POLICIES,
  assertRegistrationCheckoutRateLimit,
  buildConfirmOutboxIdempotencyKey,
  cancelMyRegistration,
  confirmFreeRegistration,
  createPgRegistrationRepository,
  evaluateCancelTransition,
  evaluateConfirmFreeTransition,
  executeCancelRegistrationRoute,
  executeConfirmFreeRegistrationRoute,
  isHoldExpired,
  isValidOptionalIdempotencyKey,
  mapSlotRpcError,
  registrationCapacityUnderflowError,
  registrationFreeMustConfirmDirectlyError,
  registrationHoldExpiredError,
  registrationPaidCancelRequiresRefundError,
  registrationPaymentAlreadySettledError,
  registrationPaymentRequiredError,
  registrationTerminalOrInvalidTransitionError,
  releaseExpiredPendingRegistrationInTx,
  releaseOwnExpiredPendingRegistration,
  reserveRegistrationSlot,
  resetRegistrationRateLimiterForTests,
  type RegistrationRepository,
} from "@/modules/registration";
import { OakErrorEnvelopeSchema } from "@/shared/contracts/http-errors";
import {
  ConfirmFreeRegistrationRequestSchema,
  type RegistrationDetailResponse,
} from "@/shared/contracts/registration";
import type {
  DbExecutor,
  DbQueryResult,
  DbTransaction,
  QueryResultRow,
} from "@/shared/infrastructure/db";

const APP_URL = "http://localhost:3000";
const NOW = new Date("2026-12-29T10:00:00.000Z");
const CORRELATION_ID = "a5000000-0000-4000-8000-000000000001";
const USER_ID = "20000000-0000-4000-8000-000000000001";
const OTHER_USER_ID = "20000000-0000-4000-8000-000000000002";
const EVENT_ID = "40000000-0000-4000-8000-000000000001";
const MODALITY_ID = "50000000-0000-4000-8000-000000000001";
const TIER_ID = "60000000-0000-4000-8000-000000000001";
const REG_ID = "70000000-0000-4000-8000-000000000050";

function actorFor(platformRole: "ATHLETE" | "ADMIN" = "ATHLETE"): AuthenticatedActorContext {
  return buildAuthenticatedActorContext({
    userId: USER_ID,
    platformRole,
    mfaVerified: platformRole === "ADMIN",
    lastAuthAtUtc: NOW.toISOString(),
    activeOrganizations: [],
    nowUtc: NOW,
  });
}

function sampleDetail(overrides?: Partial<RegistrationDetailResponse>): RegistrationDetailResponse {
  return {
    id: REG_ID,
    registrationCode: "OAK-SLOT-2345",
    userId: USER_ID,
    eventId: EVENT_ID,
    eventSlug: "trail-puentes-viejas-lozoya",
    eventTitle: "Trail Puentes Viejas",
    eventStartsAtUtc: "2027-04-18T07:30:00.000Z",
    eventTimezone: "Europe/Madrid",
    eventModalityId: MODALITY_ID,
    modalityName: "Popular 5K",
    priceTierId: TIER_ID,
    status: "DRAFT",
    completedStage: 3,
    pricing: { unitAmountCents: 0, feeCents: 0, totalCents: 0, currency: "EUR" },
    priceChangedSinceDraft: false,
    draftExpiresAtUtc: "2027-01-05T10:00:00.000Z",
    reservedUntilUtc: null,
    confirmedAtUtc: null,
    createdAtUtc: NOW.toISOString(),
    updatedAtUtc: NOW.toISOString(),
    participant: null,
    ...overrides,
  };
}

function mutReq(
  urlPath: string,
  body: unknown,
  options?: { origin?: string; headers?: Record<string, string>; rawBody?: string },
): Request {
  const origin = options?.origin ?? APP_URL;
  return new Request(`${APP_URL}${urlPath}`, {
    method: "POST",
    headers: {
      Origin: origin,
      Host: "localhost:3000",
      "Sec-Fetch-Site": origin === APP_URL ? "same-origin" : "cross-site",
      "Content-Type": "application/json",
      "x-correlation-id": CORRELATION_ID,
      ...options?.headers,
    },
    body: options?.rawBody ?? (body === undefined ? "" : JSON.stringify(body)),
  });
}

function rows<T extends QueryResultRow>(data: readonly T[]): DbQueryResult<T> {
  return { rows: data, rowCount: data.length };
}

function fakeExec(
  handler: (sql: string, params?: readonly unknown[]) => DbQueryResult | Promise<DbQueryResult>,
): DbExecutor {
  return {
    driver: "pglite",
    query: async <TRow extends QueryResultRow>(text: string, params?: readonly unknown[]) =>
      (await handler(text, params)) as DbQueryResult<TRow>,
    transaction: async <T>(fn: (tx: DbTransaction) => Promise<T>): Promise<T> => {
      const tx: DbTransaction = {
        query: async <TRow extends QueryResultRow>(text: string, params?: readonly unknown[]) =>
          (await handler(text, params)) as DbQueryResult<TRow>,
      };
      return fn(tx);
    },
    close: async () => undefined,
  };
}

function fakeTx(
  handler: (sql: string, params?: readonly unknown[]) => DbQueryResult | Promise<DbQueryResult>,
): DbTransaction {
  return {
    query: async <TRow extends QueryResultRow>(text: string, params?: readonly unknown[]) =>
      (await handler(text, params)) as DbQueryResult<TRow>,
  };
}

function ownRegRow(overrides?: Record<string, unknown>): QueryResultRow {
  return {
    id: REG_ID,
    user_id: USER_ID,
    event_id: EVENT_ID,
    event_modality_id: MODALITY_ID,
    price_tier_id: TIER_ID,
    status: "DRAFT",
    unit_amount_cents: 0,
    fee_cents: 0,
    total_cents: 0,
    currency: "EUR",
    draft_expires_at_utc: "2027-01-05T10:00:00.000Z",
    ...overrides,
  };
}

function detailRow(overrides?: Record<string, unknown>): QueryResultRow {
  return {
    id: REG_ID,
    registration_code: "OAK-SLOT-2345",
    user_id: USER_ID,
    event_id: EVENT_ID,
    event_slug: "trail-puentes-viejas-lozoya",
    event_title: "Trail Puentes Viejas",
    event_starts_at_utc: new Date("2027-04-18T07:30:00.000Z"),
    event_timezone: "Europe/Madrid",
    event_modality_id: MODALITY_ID,
    modality_name: "Popular 5K",
    price_tier_id: TIER_ID,
    status: "CONFIRMED",
    unit_amount_cents: 0,
    fee_cents: 0,
    total_cents: 0,
    currency: "EUR",
    draft_expires_at_utc: null,
    reserved_until_utc: null,
    confirmed_at_utc: NOW.toISOString(),
    created_at_utc: NOW.toISOString(),
    updated_at_utc: NOW.toISOString(),
    has_regulation_consent: true,
    participant_id: null,
    participant_full_name: null,
    participant_email: null,
    participant_birth_date: null,
    participant_phone: null,
    participant_emergency_contact: null,
    participant_club_or_team: null,
    participant_document_type: null,
    participant_document_number: null,
    participant_anonymized_at_utc: null,
    ...overrides,
  };
}

function createRepoMock(overrides?: Partial<RegistrationRepository>): RegistrationRepository {
  return {
    startOrResumeDraft: vi.fn(),
    getRegistrationDetail: vi.fn(),
    updateDraftModality: vi.fn(),
    saveParticipantStep: vi.fn(),
    submitReviewStep: vi.fn(),
    cancelDraftRegistration: vi.fn(),
    reserveRegistrationSlot: vi.fn(async () => ({
      kind: "reserved" as const,
      detail: sampleDetail({
        status: "PENDING_PAYMENT",
        pricing: { unitAmountCents: 2000, feeCents: 150, totalCents: 2150, currency: "EUR" },
        reservedUntilUtc: new Date(NOW.getTime() + HOLD_TTL_MS).toISOString(),
      }),
      alreadyReserved: false,
      slotReserved: true,
    })),
    confirmFreeRegistration: vi.fn(async () => ({
      kind: "confirmed" as const,
      detail: sampleDetail({
        status: "CONFIRMED",
        completedStage: 4,
        confirmedAtUtc: NOW.toISOString(),
      }),
      alreadyConfirmed: false,
      slotConsumed: true,
      outboxEnqueued: true,
    })),
    releaseOwnExpiredPendingRegistration: vi.fn(async () => ({
      kind: "released" as const,
      detail: sampleDetail({ status: "DRAFT" }),
      released: true,
      failedPaymentsCount: 1,
    })),
    cancelRegistration: vi.fn(async () => ({
      kind: "cancelled" as const,
      detail: sampleDetail({ status: "CANCELLED" }),
      previousStatus: "DRAFT" as const,
      releasedSlot: false,
      failedPaymentsCount: 0,
    })),
    ...overrides,
  };
}

describe("P4-004 pure domain helpers & error mappings", () => {
  it("covers hold expiry, idempotency keys, outbox keys, confirm-free and cancel evaluators", () => {
    expect(HOLD_TTL_MINUTES).toBe(15);
    expect(HOLD_TTL_MS).toBe(900_000);
    expect(CONFIRM_FREE_OUTBOX_TEMPLATE_VERSION).toBe("confirm-es-v1.0.0");

    expect(isHoldExpired(null, NOW)).toBe(true);
    expect(isHoldExpired("not-a-date", NOW)).toBe(true);
    expect(isHoldExpired(NOW.toISOString(), NOW)).toBe(true);
    expect(isHoldExpired(new Date(NOW.getTime() - 1000).toISOString(), NOW)).toBe(true);
    expect(isHoldExpired(new Date(NOW.getTime() + 1000).toISOString(), NOW)).toBe(false);

    expect(isValidOptionalIdempotencyKey(null)).toBe(true);
    expect(isValidOptionalIdempotencyKey("short")).toBe(false);
    expect(isValidOptionalIdempotencyKey("x".repeat(161))).toBe(false);
    expect(isValidOptionalIdempotencyKey("valid-key-123456\n")).toBe(false);
    expect(isValidOptionalIdempotencyKey("valid-key-123456<script>")).toBe(false);
    expect(isValidOptionalIdempotencyKey("  confirm-key-12345678  ")).toBe(true);

    expect(buildConfirmOutboxIdempotencyKey(`  ${REG_ID.toUpperCase()} `)).toBe(
      `confirm:${REG_ID}`,
    );

    expect(evaluateConfirmFreeTransition("DRAFT", -1)).toBe("terminal_or_invalid");
    expect(evaluateConfirmFreeTransition("DRAFT", 1.5)).toBe("terminal_or_invalid");
    expect(evaluateConfirmFreeTransition("DRAFT", 100)).toBe("payment_required");
    expect(evaluateConfirmFreeTransition("CONFIRMED", 0)).toBe("already_confirmed");
    expect(evaluateConfirmFreeTransition("DRAFT", 0)).toBe("confirm_from_draft");
    expect(evaluateConfirmFreeTransition("PENDING_PAYMENT", 0)).toBe("confirm_from_pending");
    expect(evaluateConfirmFreeTransition("CANCELLED", 0)).toBe("terminal_or_invalid");
    expect(evaluateConfirmFreeTransition("REFUNDED", 0)).toBe("terminal_or_invalid");

    expect(evaluateCancelTransition("DRAFT", -1)).toBe("terminal_or_invalid");
    expect(evaluateCancelTransition("DRAFT", 2000)).toBe("cancel_draft");
    expect(evaluateCancelTransition("PENDING_PAYMENT", 2000)).toBe("cancel_pending_release_slot");
    expect(evaluateCancelTransition("CONFIRMED", 2000)).toBe("paid_cancel_requires_refund");
    expect(evaluateCancelTransition("CONFIRMED", 0, "COMPLETED")).toBe("terminal_or_invalid");
    expect(evaluateCancelTransition("CONFIRMED", 0, "PUBLISHED")).toBe(
      "cancel_free_confirmed_release_slot",
    );
    expect(evaluateCancelTransition("CANCELLED", 0)).toBe("terminal_or_invalid");
    expect(evaluateCancelTransition("REFUNDED", 0)).toBe("terminal_or_invalid");

    expect(
      ConfirmFreeRegistrationRequestSchema.safeParse({
        knownPriceTierId: TIER_ID,
        totalCents: 0,
      }).success,
    ).toBe(false);
    expect(
      ConfirmFreeRegistrationRequestSchema.safeParse({
        knownPriceTierId: TIER_ID.toUpperCase(),
      }),
    ).toEqual({ success: true, data: { knownPriceTierId: TIER_ID } });
  });

  it("maps every P4-004 RPC error token and delegates unknown tokens cleanly", () => {
    expect(registrationPaymentRequiredError().code).toBe("REGISTRATION_PAYMENT_REQUIRED");
    expect(registrationPaidCancelRequiresRefundError().code).toBe(
      "REGISTRATION_PAID_CANCEL_REQUIRES_REFUND",
    );
    expect(registrationTerminalOrInvalidTransitionError().code).toBe(
      "REGISTRATION_TERMINAL_OR_INVALID_TRANSITION",
    );
    expect(registrationHoldExpiredError().code).toBe("REGISTRATION_HOLD_EXPIRED");
    expect(registrationFreeMustConfirmDirectlyError().code).toBe(
      "REGISTRATION_FREE_MUST_CONFIRM_DIRECTLY",
    );
    expect(registrationPaymentAlreadySettledError().code).toBe("PAYMENT_ALREADY_SETTLED");
    expect(registrationCapacityUnderflowError().code).toBe("CAPACITY_UNDERFLOW");

    const cases: ReadonlyArray<readonly [string, string, number, string]> = [
      ["23514", "OAK_STAGE_INCOMPLETE: missing", 422, "REGISTRATION_STAGE_INCOMPLETE"],
      ["23514", "OAK_PAYMENT_REQUIRED: paid", 409, "REGISTRATION_PAYMENT_REQUIRED"],
      [
        "23514",
        "OAK_PAID_CANCEL_REQUIRES_REFUND: paid",
        409,
        "REGISTRATION_PAID_CANCEL_REQUIRES_REFUND",
      ],
      [
        "23514",
        "OAK_TERMINAL_OR_INVALID_TRANSITION: bad",
        409,
        "REGISTRATION_TERMINAL_OR_INVALID_TRANSITION",
      ],
      [
        "23514",
        "OAK_FREE_MUST_CONFIRM_DIRECTLY: free",
        409,
        "REGISTRATION_FREE_MUST_CONFIRM_DIRECTLY",
      ],
      ["23514", "OAK_PAYMENT_ALREADY_SETTLED: settled", 409, "PAYMENT_ALREADY_SETTLED"],
      ["23514", "OAK_CAPACITY_UNDERFLOW: negative", 409, "CAPACITY_UNDERFLOW"],
      ["P0001", "OAK_PRICE_TIER_CHANGED: changed", 409, "PRICE_TIER_CHANGED"],
      ["P0001", "OAK_HOLD_EXPIRED: expired", 409, "REGISTRATION_HOLD_EXPIRED"],
      ["P0001", "OAK_CAPACITY_EXHAUSTED: full", 409, "CAPACITY_EXHAUSTED"],
      ["40001", "OAK_CONCURRENT_MODIFICATION: retry", 409, "CONFLICT"],
    ];

    for (const [code, message, status, expectedCode] of cases) {
      const mapped = mapSlotRpcError({ code, message });
      expect(mapped?.httpStatus).toBe(status);
      expect(mapped?.code).toBe(expectedCode);
    }
    expect(mapSlotRpcError(new Error("unmapped"))).toBeNull();
  });

  it("enforces checkout 10rpm rate limit policy", () => {
    expect(REGISTRATION_RATE_LIMIT_POLICIES.CHECKOUT).toEqual({
      policyId: "checkout-10rpm-user",
      maxRequests: 10,
      windowMs: 60_000,
    });
    const rl = createInMemoryRateLimiter();
    for (let i = 0; i < 10; i += 1) {
      assertRegistrationCheckoutRateLimit(rl, "user-key");
    }
    expect(() => assertRegistrationCheckoutRateLimit(rl, "user-key")).toThrow(
      /demasiadas solicitudes/i,
    );
  });
});

describe("P4-004 application use cases & HTTP route handlers (unit)", () => {
  beforeEach(() => resetRegistrationRateLimiterForTests());

  it("covers confirmFreeRegistration and executeConfirmFreeRegistrationRoute completely", async () => {
    const repo = createRepoMock();
    const baseDeps = {
      actor: actorFor(),
      registrationRepository: repo,
      rateLimiter: createInMemoryRateLimiter(),
      correlationId: CORRELATION_ID,
      nowUtc: NOW,
    };

    await expect(
      confirmFreeRegistration(
        REG_ID,
        { knownPriceTierId: TIER_ID },
        { ...baseDeps, actor: createAnonymousActorContext() },
      ),
    ).rejects.toMatchObject({ httpStatus: 401 });
    await expect(
      confirmFreeRegistration(
        REG_ID,
        { knownPriceTierId: TIER_ID },
        { ...baseDeps, actor: actorFor("ADMIN") },
      ),
    ).rejects.toMatchObject({ httpStatus: 403 });
    await expect(
      confirmFreeRegistration("bad-uuid", { knownPriceTierId: TIER_ID }, baseDeps),
    ).rejects.toMatchObject({ httpStatus: 400, code: "MALFORMED_REQUEST" });
    await expect(
      confirmFreeRegistration(
        REG_ID,
        { knownPriceTierId: TIER_ID },
        { ...baseDeps, idempotencyKey: "short" },
      ),
    ).rejects.toMatchObject({ httpStatus: 400, code: "MALFORMED_REQUEST" });
    await expect(confirmFreeRegistration(REG_ID, [], baseDeps)).rejects.toMatchObject({
      httpStatus: 400,
      code: "MALFORMED_REQUEST",
    });
    await expect(
      confirmFreeRegistration(REG_ID, { knownPriceTierId: "bad", totalCents: 0 }, baseDeps),
    ).rejects.toMatchObject({ httpStatus: 422, code: "VALIDATION_ERROR" });
    await expect(
      confirmFreeRegistration(REG_ID, { knownPriceTierId: TIER_ID, totalCents: 0 }, baseDeps),
    ).rejects.toMatchObject({ httpStatus: 422, code: "VALIDATION_ERROR" });
    await expect(confirmFreeRegistration(REG_ID, {}, baseDeps)).rejects.toMatchObject({
      httpStatus: 422,
      code: "VALIDATION_ERROR",
    });

    vi.stubEnv("NEXT_PUBLIC_APP_URL", APP_URL);
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:54321");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "synthetic-anon-key-test");
    const routeRes = await confirmFreePost(
      mutReq(
        `/api/v1/registrations/${REG_ID}/confirm-free`,
        { knownPriceTierId: TIER_ID },
        { origin: "https://evil.invalid" },
      ),
      { params: Promise.resolve({ registrationId: REG_ID }) },
    );
    expect(routeRes.status).toBe(403);
    vi.unstubAllEnvs();
    await expect(
      confirmFreeRegistration(
        REG_ID,
        { knownPriceTierId: TIER_ID },
        {
          ...baseDeps,
          registrationRepository: createRepoMock({ confirmFreeRegistration: undefined }),
        },
      ),
    ).rejects.toThrow(/does not support confirmFreeRegistration/);

    for (const [kind, status, code] of [
      ["not_found", 404, "REGISTRATION_NOT_FOUND"],
      ["forbidden", 403, "FORBIDDEN"],
      ["payment_required", 409, "REGISTRATION_PAYMENT_REQUIRED"],
      ["price_tier_changed", 409, "PRICE_TIER_CHANGED"],
    ] as const) {
      await expect(
        confirmFreeRegistration(
          REG_ID,
          { knownPriceTierId: TIER_ID },
          {
            ...baseDeps,
            rateLimiter: createInMemoryRateLimiter(),
            registrationRepository: createRepoMock({
              confirmFreeRegistration: vi.fn(async () => ({ kind })),
            }),
          },
        ),
      ).rejects.toMatchObject({ httpStatus: status, code });
    }

    const ok = await executeConfirmFreeRegistrationRoute(
      mutReq(
        `/api/v1/registrations/${REG_ID}/confirm-free`,
        { knownPriceTierId: TIER_ID },
        { headers: { "Idempotency-Key": "confirm-free-key-0001" } },
      ),
      REG_ID,
      {
        actor: actorFor(),
        registrationRepository: repo,
        rateLimiter: createInMemoryRateLimiter(),
        appUrl: APP_URL,
        nowUtc: NOW,
      },
    );
    expect(ok.status).toBe(200);
    expect(ok.headers["Cache-Control"]).toBe("no-store");
    expect(ok.headers["x-correlation-id"]).toBe(CORRELATION_ID);
    expect(new Headers(ok.headers).get("X-Correlation-Id")).toBe(CORRELATION_ID);

    // CSRF rejection
    const csrf = await executeConfirmFreeRegistrationRoute(
      mutReq(
        `/api/v1/registrations/${REG_ID}/confirm-free`,
        { knownPriceTierId: TIER_ID },
        { origin: "https://evil.invalid" },
      ),
      REG_ID,
      {
        actor: actorFor(),
        registrationRepository: repo,
        rateLimiter: createInMemoryRateLimiter(),
        appUrl: APP_URL,
        nowUtc: NOW,
      },
    );
    expect(csrf.status).toBe(403);

    // Rate limit 429 + Retry-After header
    const rl = createInMemoryRateLimiter();
    for (let i = 0; i < 10; i += 1) {
      const res = await executeConfirmFreeRegistrationRoute(
        mutReq(`/api/v1/registrations/${REG_ID}/confirm-free`, { knownPriceTierId: TIER_ID }),
        REG_ID,
        {
          actor: actorFor(),
          registrationRepository: repo,
          rateLimiter: rl,
          appUrl: APP_URL,
          nowUtc: NOW,
        },
      );
      expect(res.status).toBe(200);
    }
    const limited = await executeConfirmFreeRegistrationRoute(
      mutReq(`/api/v1/registrations/${REG_ID}/confirm-free`, { knownPriceTierId: TIER_ID }),
      REG_ID,
      {
        actor: actorFor(),
        registrationRepository: repo,
        rateLimiter: rl,
        appUrl: APP_URL,
        nowUtc: NOW,
      },
    );
    expect(limited.status).toBe(429);
    expect(limited.headers["Retry-After"]).toBeDefined();
    expect(OakErrorEnvelopeSchema.parse(limited.body).code).toBe("TOO_MANY_REQUESTS");

    // Malformed empty JSON & enforceRateLimit=true direct call
    const empty = await executeConfirmFreeRegistrationRoute(
      mutReq(`/api/v1/registrations/${REG_ID}/confirm-free`, undefined, { rawBody: "" }),
      REG_ID,
      {
        actor: actorFor(),
        registrationRepository: repo,
        rateLimiter: createInMemoryRateLimiter(),
        appUrl: APP_URL,
        nowUtc: NOW,
      },
    );
    expect(empty.status).toBe(400);
  });

  it("covers cancelMyRegistration, executeCancelRegistrationRoute, reserveRegistrationSlot, and releaseOwnExpiredPendingRegistration", async () => {
    const repo = createRepoMock();
    const baseDeps = {
      actor: actorFor(),
      registrationRepository: repo,
      rateLimiter: createInMemoryRateLimiter(),
      correlationId: CORRELATION_ID,
      nowUtc: NOW,
    };

    // cancelMyRegistration
    await expect(cancelMyRegistration("bad", {}, baseDeps)).rejects.toMatchObject({
      httpStatus: 400,
    });
    await expect(cancelMyRegistration(REG_ID, [], baseDeps)).rejects.toMatchObject({
      httpStatus: 400,
    });
    await expect(
      cancelMyRegistration(REG_ID, { reason: "x", extra: 1 }, baseDeps),
    ).rejects.toMatchObject({ httpStatus: 422 });
    await expect(cancelMyRegistration(REG_ID, { extra: 1 }, baseDeps)).rejects.toMatchObject({
      httpStatus: 422,
    });
    await expect(cancelMyRegistration(REG_ID, { reason: "x" }, baseDeps)).rejects.toMatchObject({
      httpStatus: 422,
    });
    await expect(
      cancelMyRegistration(
        REG_ID,
        { reason: "ok reason" },
        {
          ...baseDeps,
          registrationRepository: createRepoMock({ cancelRegistration: undefined }),
        },
      ),
    ).rejects.toThrow(/does not support cancelRegistration/);
    for (const [kind, status, code] of [
      ["not_found", 404, "REGISTRATION_NOT_FOUND"],
      ["forbidden", 403, "FORBIDDEN"],
    ] as const) {
      await expect(
        cancelMyRegistration(REG_ID, undefined, {
          ...baseDeps,
          rateLimiter: createInMemoryRateLimiter(),
          registrationRepository: createRepoMock({
            cancelRegistration: vi.fn(async () => ({ kind })),
          }),
        }),
      ).rejects.toMatchObject({ httpStatus: status, code });
    }
    expect((await cancelMyRegistration(REG_ID, { reason: "Cambio planes" }, baseDeps)).status).toBe(
      "CANCELLED",
    );
    const cancelRouteOk = await executeCancelRegistrationRoute(
      mutReq(`/api/v1/registrations/${REG_ID}/cancel`, undefined, { rawBody: "" }),
      REG_ID,
      {
        actor: actorFor(),
        registrationRepository: repo,
        rateLimiter: createInMemoryRateLimiter(),
        appUrl: APP_URL,
        nowUtc: NOW,
      },
    );
    expect(cancelRouteOk.status).toBe(200);
    const cancelRouteCsrf = await executeCancelRegistrationRoute(
      mutReq(`/api/v1/registrations/${REG_ID}/cancel`, {}, { origin: "https://evil.invalid" }),
      REG_ID,
      {
        actor: actorFor(),
        registrationRepository: repo,
        rateLimiter: createInMemoryRateLimiter(),
        appUrl: APP_URL,
        nowUtc: NOW,
      },
    );
    expect(cancelRouteCsrf.status).toBe(403);

    // reserveRegistrationSlot
    await expect(reserveRegistrationSlot("bad", baseDeps)).rejects.toMatchObject({
      httpStatus: 400,
    });
    await expect(
      reserveRegistrationSlot(REG_ID, { ...baseDeps, knownPriceTierId: "bad" }),
    ).rejects.toMatchObject({ httpStatus: 400 });
    await expect(
      reserveRegistrationSlot(REG_ID, {
        ...baseDeps,
        registrationRepository: createRepoMock({ reserveRegistrationSlot: undefined }),
      }),
    ).rejects.toThrow(/does not support reserveRegistrationSlot/);
    for (const [kind, status, code] of [
      ["not_found", 404, "REGISTRATION_NOT_FOUND"],
      ["forbidden", 403, "FORBIDDEN"],
    ] as const) {
      await expect(
        reserveRegistrationSlot(REG_ID, {
          ...baseDeps,
          rateLimiter: createInMemoryRateLimiter(),
          registrationRepository: createRepoMock({
            reserveRegistrationSlot: vi.fn(async () => ({ kind })),
          }),
        }),
      ).rejects.toMatchObject({ httpStatus: status, code });
    }
    const reserved = await reserveRegistrationSlot(REG_ID, {
      ...baseDeps,
      knownPriceTierId: TIER_ID,
      enforceRateLimit: false,
    });
    expect(reserved.slotReserved).toBe(true);
    expect(reserved.alreadyReserved).toBe(false);

    // releaseOwnExpiredPendingRegistration
    await expect(releaseOwnExpiredPendingRegistration("bad", baseDeps)).rejects.toMatchObject({
      httpStatus: 400,
    });
    await expect(
      releaseOwnExpiredPendingRegistration(REG_ID, {
        ...baseDeps,
        registrationRepository: createRepoMock({
          releaseOwnExpiredPendingRegistration: undefined,
        }),
      }),
    ).rejects.toThrow(/does not support releaseOwnExpiredPendingRegistration/);
    for (const [kind, status, code] of [
      ["not_found", 404, "REGISTRATION_NOT_FOUND"],
      ["forbidden", 403, "FORBIDDEN"],
    ] as const) {
      await expect(
        releaseOwnExpiredPendingRegistration(REG_ID, {
          ...baseDeps,
          rateLimiter: createInMemoryRateLimiter(),
          registrationRepository: createRepoMock({
            releaseOwnExpiredPendingRegistration: vi.fn(async () => ({ kind })),
          }),
        }),
      ).rejects.toMatchObject({ httpStatus: status, code });
    }
    const released = await releaseOwnExpiredPendingRegistration(REG_ID, {
      ...baseDeps,
      enforceRateLimit: false,
    });
    expect(released.released).toBe(true);
    expect(released.failedPaymentsCount).toBe(1);
  });

  it("covers repository slot RPC wrappers and releaseExpiredPendingRegistrationInTx branches", async () => {
    const reserveIn = {
      userId: USER_ID,
      registrationId: REG_ID,
      knownPriceTierId: TIER_ID,
      correlationId: CORRELATION_ID,
      nowUtc: NOW,
    };
    const confirmIn = {
      userId: USER_ID,
      registrationId: REG_ID,
      knownPriceTierId: TIER_ID,
      hasClientIdempotencyKey: true,
      correlationId: CORRELATION_ID,
      nowUtc: NOW,
    };
    const releaseIn = {
      userId: USER_ID,
      registrationId: REG_ID,
      correlationId: CORRELATION_ID,
      nowUtc: NOW,
    };
    const cancelIn = {
      userId: USER_ID,
      registrationId: REG_ID,
      hasUserReason: false,
      userReasonLength: 0,
      correlationId: CORRELATION_ID,
      nowUtc: NOW,
    };

    const reserveRow = (slotReserved: boolean) => ({
      id: REG_ID,
      price_tier_id: TIER_ID,
      unit_amount_cents: 2000,
      fee_cents: 150,
      total_cents: 2150,
      currency: "EUR",
      already_reserved: !slotReserved,
      slot_reserved: slotReserved,
    });

    const confirmRow = (alreadyConfirmed: boolean, previousStatus = "DRAFT") => ({
      id: REG_ID,
      price_tier_id: TIER_ID,
      previous_status: previousStatus,
      unit_amount_cents: 0,
      fee_cents: 0,
      total_cents: 0,
      currency: "EUR",
      already_confirmed: alreadyConfirmed,
      slot_consumed: !alreadyConfirmed,
      outbox_enqueued: !alreadyConfirmed,
    });

    // reserveRegistrationSlot branches
    expect(
      (
        await createPgRegistrationRepository(fakeExec(() => rows([]))).reserveRegistrationSlot?.(
          reserveIn,
        )
      )?.kind,
    ).toBe("not_found");
    expect(
      (
        await createPgRegistrationRepository(
          fakeExec(() => rows([ownRegRow({ user_id: OTHER_USER_ID })])),
        ).reserveRegistrationSlot?.(reserveIn)
      )?.kind,
    ).toBe("forbidden");
    await expect(
      createPgRegistrationRepository(
        fakeExec((s) => (s.includes("WHERE r.id = $1::uuid") ? rows([ownRegRow()]) : rows([]))),
      ).reserveRegistrationSlot?.(reserveIn),
    ).rejects.toThrow(/returned no row/);
    await expect(
      createPgRegistrationRepository(
        fakeExec((s) => {
          if (s.includes("WHERE r.id = $1::uuid")) return rows([ownRegRow()]);
          throw Object.assign(new Error("OAK_CAPACITY_EXHAUSTED: full"), { code: "P0001" });
        }),
      ).reserveRegistrationSlot?.(reserveIn),
    ).rejects.toMatchObject({ code: "CAPACITY_EXHAUSTED" });
    await expect(
      createPgRegistrationRepository(
        fakeExec((s) => {
          if (s.includes("WHERE r.id = $1::uuid")) return rows([ownRegRow()]);
          throw new Error("raw reserve failure");
        }),
      ).reserveRegistrationSlot?.(reserveIn),
    ).rejects.toThrow("raw reserve failure");
    await expect(
      createPgRegistrationRepository(
        fakeExec((s) => {
          if (s.includes("oak_reserve_registration_slot")) return rows([reserveRow(false)]);
          if (s.includes("WHERE r.id = $1::uuid") && !s.includes("event_slug")) {
            return rows([ownRegRow()]);
          }
          return rows([]);
        }),
      ).reserveRegistrationSlot?.(reserveIn),
    ).rejects.toThrow(/could not be reloaded/);
    const reserveAudits: string[] = [];
    const reserveOk = await createPgRegistrationRepository(
      fakeExec((s) => {
        if (s.includes("INSERT INTO public.audit_logs")) {
          reserveAudits.push(s);
          return rows([]);
        }
        if (s.includes("oak_reserve_registration_slot")) return rows([reserveRow(true)]);
        if (s.includes("event_slug"))
          return rows([
            detailRow({
              status: "PENDING_PAYMENT",
              unit_amount_cents: 2000,
              fee_cents: 150,
              total_cents: 2150,
              confirmed_at_utc: null,
              reserved_until_utc: new Date(NOW.getTime() + HOLD_TTL_MS).toISOString(),
            }),
          ]);
        if (s.includes("WHERE r.id = $1::uuid")) return rows([ownRegRow()]);
        return rows([]);
      }),
    ).reserveRegistrationSlot?.(reserveIn);
    expect(reserveOk?.kind).toBe("reserved");
    expect(reserveAudits).toHaveLength(1);

    // confirmFreeRegistration branches
    expect(
      (
        await createPgRegistrationRepository(fakeExec(() => rows([]))).confirmFreeRegistration?.(
          confirmIn,
        )
      )?.kind,
    ).toBe("not_found");
    expect(
      (
        await createPgRegistrationRepository(
          fakeExec(() => rows([ownRegRow({ user_id: OTHER_USER_ID })])),
        ).confirmFreeRegistration?.(confirmIn)
      )?.kind,
    ).toBe("forbidden");
    expect(
      (
        await createPgRegistrationRepository(
          fakeExec(() => rows([ownRegRow({ total_cents: 1000 })])),
        ).confirmFreeRegistration?.(confirmIn)
      )?.kind,
    ).toBe("payment_required");
    expect(
      (
        await createPgRegistrationRepository(
          fakeExec(() =>
            rows([ownRegRow({ price_tier_id: "60000000-0000-4000-8000-000000000099" })]),
          ),
        ).confirmFreeRegistration?.(confirmIn)
      )?.kind,
    ).toBe("price_tier_changed");
    await expect(
      createPgRegistrationRepository(
        fakeExec((s) => (s.includes("WHERE r.id = $1::uuid") ? rows([ownRegRow()]) : rows([]))),
      ).confirmFreeRegistration?.(confirmIn),
    ).rejects.toThrow(/returned no row/);
    await expect(
      createPgRegistrationRepository(
        fakeExec((s) => {
          if (s.includes("WHERE r.id = $1::uuid")) return rows([ownRegRow()]);
          throw Object.assign(new Error("OAK_HOLD_EXPIRED: exp"), { code: "P0001" });
        }),
      ).confirmFreeRegistration?.(confirmIn),
    ).rejects.toMatchObject({ code: "REGISTRATION_HOLD_EXPIRED" });
    await expect(
      createPgRegistrationRepository(
        fakeExec((s) => {
          if (s.includes("WHERE r.id = $1::uuid")) return rows([ownRegRow()]);
          throw new Error("raw confirm failure");
        }),
      ).confirmFreeRegistration?.(confirmIn),
    ).rejects.toThrow("raw confirm failure");
    await expect(
      createPgRegistrationRepository(
        fakeExec((s) => {
          if (s.includes("oak_confirm_free_registration")) return rows([confirmRow(true)]);
          if (s.includes("WHERE r.id = $1::uuid") && !s.includes("event_slug")) {
            return rows([ownRegRow({ status: "CONFIRMED" })]);
          }
          return rows([]);
        }),
      ).confirmFreeRegistration?.(confirmIn),
    ).rejects.toThrow(/could not be reloaded/);
    const confirmAudits: Array<{ sql: string; params?: readonly unknown[] }> = [];
    const confirmCalls: Array<{ sql: string; params?: readonly unknown[] }> = [];
    const confirmOk = await createPgRegistrationRepository(
      fakeExec((s, params) => {
        if (s.includes("INSERT INTO public.audit_logs")) {
          confirmAudits.push({ sql: s, params });
          return rows([]);
        }
        if (s.includes("oak_confirm_free_registration")) {
          confirmCalls.push({ sql: s, params });
          // Simulate concurrent status transition between unlocked peek (DRAFT) and FOR UPDATE (PENDING_PAYMENT).
          return rows([confirmRow(false, "PENDING_PAYMENT")]);
        }
        if (s.includes("event_slug")) return rows([detailRow()]);
        if (s.includes("WHERE r.id = $1::uuid")) return rows([ownRegRow({ status: "DRAFT" })]);
        return rows([]);
      }),
    ).confirmFreeRegistration?.(confirmIn);
    expect(confirmOk?.kind).toBe("confirmed");
    expect(confirmCalls).toHaveLength(1);
    expect(confirmCalls[0]?.sql).toContain("oak_confirm_free_registration($1::uuid, $2::uuid)");
    expect(confirmCalls[0]?.params).toEqual([REG_ID, TIER_ID]);
    expect(confirmAudits).toHaveLength(1);
    expect(JSON.parse(String(confirmAudits[0]?.params?.[7]))).toMatchObject({
      previousStatus: "PENDING_PAYMENT",
      newStatus: "CONFIRMED",
    });

    // P1: 40001 OAK_CONCURRENT_MODIFICATION (stale peek status/fields) maps to 409 CONFLICT
    for (const op of [
      () =>
        createPgRegistrationRepository(
          fakeExec((s) => {
            if (s.includes("WHERE r.id = $1::uuid"))
              return rows([ownRegRow({ total_cents: 2150 })]);
            throw Object.assign(
              new Error("OAK_CONCURRENT_MODIFICATION: Registration changed concurrently."),
              { code: "40001" },
            );
          }),
        ).reserveRegistrationSlot?.(reserveIn),
      () =>
        createPgRegistrationRepository(
          fakeExec((s) => {
            if (s.includes("WHERE r.id = $1::uuid")) return rows([ownRegRow()]);
            throw Object.assign(
              new Error("OAK_CONCURRENT_MODIFICATION: Registration changed concurrently."),
              { code: "40001" },
            );
          }),
        ).confirmFreeRegistration?.(confirmIn),
    ]) {
      await expect(op()).rejects.toMatchObject({ httpStatus: 409, code: "CONFLICT" });
    }

    // releaseOwnExpiredPendingRegistration branches
    expect(
      (
        await createPgRegistrationRepository(
          fakeExec(() => rows([])),
        ).releaseOwnExpiredPendingRegistration?.(releaseIn)
      )?.kind,
    ).toBe("not_found");
    expect(
      (
        await createPgRegistrationRepository(
          fakeExec(() => rows([ownRegRow({ user_id: OTHER_USER_ID })])),
        ).releaseOwnExpiredPendingRegistration?.(releaseIn)
      )?.kind,
    ).toBe("forbidden");
    await expect(
      createPgRegistrationRepository(
        fakeExec((s) => (s.includes("WHERE r.id = $1::uuid") ? rows([ownRegRow()]) : rows([]))),
      ).releaseOwnExpiredPendingRegistration?.(releaseIn),
    ).rejects.toThrow(/returned no row/);
    await expect(
      createPgRegistrationRepository(
        fakeExec((s) => {
          if (s.includes("WHERE r.id = $1::uuid")) return rows([ownRegRow()]);
          throw Object.assign(new Error("OAK_PAYMENT_ALREADY_SETTLED: paid"), { code: "23514" });
        }),
      ).releaseOwnExpiredPendingRegistration?.(releaseIn),
    ).rejects.toMatchObject({ code: "PAYMENT_ALREADY_SETTLED" });
    await expect(
      createPgRegistrationRepository(
        fakeExec((s) => {
          if (s.includes("WHERE r.id = $1::uuid")) return rows([ownRegRow()]);
          throw new Error("raw release failure");
        }),
      ).releaseOwnExpiredPendingRegistration?.(releaseIn),
    ).rejects.toThrow("raw release failure");
    await expect(
      createPgRegistrationRepository(
        fakeExec((s) => {
          if (s.includes("oak_release_own_expired_pending_registration")) {
            return rows([{ id: REG_ID, released: false, failed_payments_count: 0 }]);
          }
          if (s.includes("WHERE r.id = $1::uuid") && !s.includes("event_slug")) {
            return rows([ownRegRow({ status: "PENDING_PAYMENT" })]);
          }
          return rows([]);
        }),
      ).releaseOwnExpiredPendingRegistration?.(releaseIn),
    ).rejects.toThrow(/could not be reloaded/);
    const relAudits: string[] = [];
    const relOk = await createPgRegistrationRepository(
      fakeExec((s) => {
        if (s.includes("INSERT INTO public.audit_logs")) {
          relAudits.push(s);
          return rows([]);
        }
        if (s.includes("oak_release_own_expired_pending_registration")) {
          return rows([{ id: REG_ID, released: true, failed_payments_count: 1 }]);
        }
        if (s.includes("event_slug"))
          return rows([detailRow({ status: "DRAFT", confirmed_at_utc: null })]);
        if (s.includes("WHERE r.id = $1::uuid"))
          return rows([ownRegRow({ status: "PENDING_PAYMENT" })]);
        return rows([]);
      }),
    ).releaseOwnExpiredPendingRegistration?.(releaseIn);
    expect(relOk?.kind).toBe("released");
    expect(relAudits).toHaveLength(1);

    // cancelRegistration branches (including DRAFT, PENDING_PAYMENT, CONFIRMED reason paths)
    expect(
      (
        await createPgRegistrationRepository(fakeExec(() => rows([]))).cancelRegistration?.(
          cancelIn,
        )
      )?.kind,
    ).toBe("not_found");
    expect(
      (
        await createPgRegistrationRepository(
          fakeExec(() => rows([ownRegRow({ user_id: OTHER_USER_ID })])),
        ).cancelRegistration?.(cancelIn)
      )?.kind,
    ).toBe("forbidden");
    await expect(
      createPgRegistrationRepository(
        fakeExec((s) => (s.includes("WHERE r.id = $1::uuid") ? rows([ownRegRow()]) : rows([]))),
      ).cancelRegistration?.(cancelIn),
    ).rejects.toThrow(/returned no row/);
    await expect(
      createPgRegistrationRepository(
        fakeExec((s) => {
          if (s.includes("WHERE r.id = $1::uuid")) return rows([ownRegRow()]);
          throw Object.assign(new Error("OAK_PAID_CANCEL_REQUIRES_REFUND: paid"), {
            code: "23514",
          });
        }),
      ).cancelRegistration?.(cancelIn),
    ).rejects.toMatchObject({ code: "REGISTRATION_PAID_CANCEL_REQUIRES_REFUND" });
    await expect(
      createPgRegistrationRepository(
        fakeExec((s) => {
          if (s.includes("WHERE r.id = $1::uuid")) return rows([ownRegRow()]);
          throw new Error("raw cancel failure");
        }),
      ).cancelRegistration?.(cancelIn),
    ).rejects.toThrow("raw cancel failure");
    await expect(
      createPgRegistrationRepository(
        fakeExec((s) => {
          if (s.includes("oak_cancel_registration")) {
            return rows([
              {
                id: REG_ID,
                previous_status: "DRAFT",
                released_slot: false,
                failed_payments_count: 0,
              },
            ]);
          }
          if (s.includes("WHERE r.id = $1::uuid") && !s.includes("event_slug")) {
            return rows([ownRegRow()]);
          }
          return rows([]);
        }),
      ).cancelRegistration?.(cancelIn),
    ).rejects.toThrow(/could not be reloaded/);
    for (const previousStatus of ["DRAFT", "PENDING_PAYMENT", "CONFIRMED"] as const) {
      const res = await createPgRegistrationRepository(
        fakeExec((s) => {
          if (s.includes("oak_cancel_registration")) {
            return rows([
              {
                id: REG_ID,
                previous_status: previousStatus,
                released_slot: previousStatus !== "DRAFT",
                failed_payments_count: previousStatus === "PENDING_PAYMENT" ? 1 : 0,
              },
            ]);
          }
          if (s.includes("event_slug")) return rows([detailRow({ status: "CANCELLED" })]);
          if (s.includes("WHERE r.id = $1::uuid"))
            return rows([ownRegRow({ status: previousStatus })]);
          return rows([]);
        }),
      ).cancelRegistration?.(cancelIn);
      expect(res?.kind).toBe("cancelled");
    }

    // releaseExpiredPendingRegistrationInTx branches
    await expect(
      releaseExpiredPendingRegistrationInTx(
        fakeTx(() => rows([])),
        { registrationId: REG_ID },
      ),
    ).rejects.toThrow(/returned no row/);
    await expect(
      releaseExpiredPendingRegistrationInTx(
        fakeTx(() => {
          throw Object.assign(new Error("OAK_FORBIDDEN: worker"), { code: "42501" });
        }),
        { registrationId: REG_ID },
      ),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      releaseExpiredPendingRegistrationInTx(
        fakeTx(() => {
          throw new Error("raw worker error");
        }),
        { registrationId: REG_ID },
      ),
    ).rejects.toThrow("raw worker error");
    const workerOk = await releaseExpiredPendingRegistrationInTx(
      fakeTx(() =>
        rows([
          {
            id: REG_ID,
            user_id: USER_ID,
            event_id: EVENT_ID,
            event_modality_id: MODALITY_ID,
            status: "DRAFT",
            reserved_until_utc: null,
            draft_expires_at_utc: "2027-01-05T10:00:00.000Z",
            released: true,
            failed_payments_count: 1,
            updated_at_utc: NOW.toISOString(),
          },
        ]),
      ),
      { registrationId: REG_ID, correlationId: CORRELATION_ID },
    );
    expect(workerOk.released).toBe(true);
    expect(workerOk.failedPaymentsCount).toBe(1);
  });
});
