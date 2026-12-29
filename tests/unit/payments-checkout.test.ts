import { describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/v1/registrations/[registrationId]/checkout/route";
import { createInMemoryRateLimiter, type ActorContext } from "@/modules/identity";
import {
  createPgPaymentRepository,
  executeInitiateCheckoutRoute,
  initiateCheckout,
  type PaymentAttemptRecord,
  type PaymentRepository,
  type StripeCheckoutGateway,
} from "@/modules/payments";
import {
  registrationCapacityExhaustedError,
  type RegistrationRepository,
} from "@/modules/registration";
import type { RegistrationDetailResponse } from "@/shared/contracts/registration";
import type { DbExecutor, DbTransaction } from "@/shared/infrastructure/db";

const APP_URL = "https://oak-demo.invalid";
const USER_ID = "20000000-0000-4000-8000-000000000001";
const REG_ID = "70000000-0000-4000-8000-000000000001";
const PAY_ID = "80000000-0000-4000-8000-000000000001";
const EVENT_ID = "40000000-0000-4000-8000-000000000001";
const MOD_ID = "50000000-0000-4000-8000-000000000001";
const TIER_ID = "60000000-0000-4000-8000-000000000001";
const CORR_ID = "a0000000-0000-4000-8000-000000000001";
const NOW_UTC = new Date("2026-12-29T12:00:00.000Z");
const RESERVED_UNTIL = "2026-12-29T12:15:00.000Z";
const FAKE_TEST_SECRET = ["sk", "test", "synthetic", "unit0001"].join("_");
const CLIENT_IDEM_KEY = "client-checkout-key-0001";
const SERVER_ATTEMPT_KEY = `reg:${REG_ID}:attempt:1`;
const STRIPE_URL = "https://checkout.stripe.com/c/pay/cs_test_unit_001";

const ATHLETE_ACTOR: ActorContext = {
  authenticated: true,
  userId: USER_ID,
  platformRole: "ATHLETE",
  mfaVerified: false,
  lastAuthAtUtc: NOW_UTC.toISOString(),
  recentAuthValid: true,
  showProSwitcher: false,
  activeOrganizations: [],
};

const ADMIN_ACTOR: ActorContext = {
  authenticated: true,
  userId: "20000000-0000-4000-8000-000000000099",
  platformRole: "ADMIN",
  mfaVerified: true,
  lastAuthAtUtc: NOW_UTC.toISOString(),
  recentAuthValid: true,
  showProSwitcher: false,
  activeOrganizations: [],
};

function makeRegistrationDetail(): RegistrationDetailResponse {
  return {
    id: REG_ID,
    registrationCode: "OAK-DEMO-2027-0001",
    userId: USER_ID,
    eventId: EVENT_ID,
    eventSlug: "trail-cercedilla-test",
    eventTitle: "Trail Cercedilla Test",
    eventStartsAtUtc: "2027-05-10T08:00:00.000Z",
    eventTimezone: "Europe/Madrid",
    eventModalityId: MOD_ID,
    modalityName: "15K Trail",
    priceTierId: TIER_ID,
    status: "PENDING_PAYMENT",
    completedStage: 3,
    pricing: { unitAmountCents: 2000, feeCents: 150, totalCents: 2150, currency: "EUR" },
    priceChangedSinceDraft: false,
    draftExpiresAtUtc: "2027-01-05T12:00:00.000Z",
    reservedUntilUtc: RESERVED_UNTIL,
    confirmedAtUtc: null,
    createdAtUtc: "2026-12-29T11:50:00.000Z",
    updatedAtUtc: "2026-12-29T12:00:00.000Z",
    participant: null,
  };
}

function makeAttempt(overrides?: Partial<PaymentAttemptRecord>): PaymentAttemptRecord {
  return {
    paymentId: PAY_ID,
    registrationId: REG_ID,
    userId: USER_ID,
    eventId: EVENT_ID,
    eventModalityId: MOD_ID,
    priceTierId: TIER_ID,
    status: "CREATED",
    mode: "test",
    provider: "stripe_test",
    amountCents: 2150,
    unitAmountCents: 2000,
    feeCents: 150,
    currency: "EUR",
    idempotencyKey: SERVER_ATTEMPT_KEY,
    providerCheckoutSessionId: null,
    reservedUntilUtc: RESERVED_UNTIL,
    eventTitle: "Trail Cercedilla Test",
    modalityName: "15K Trail",
    reusedAttempt: false,
    createdAttempt: true,
    ...overrides,
  };
}

function makeRegistrationRepo(): RegistrationRepository {
  return {
    startOrResumeDraft: vi.fn(),
    getRegistrationDetail: vi.fn(),
    updateDraftModality: vi.fn(),
    saveParticipantStep: vi.fn(),
    submitReviewStep: vi.fn(),
    cancelDraftRegistration: vi.fn(),
    reserveRegistrationSlot: vi.fn(async () => ({
      kind: "reserved" as const,
      detail: makeRegistrationDetail(),
      alreadyReserved: false,
      slotReserved: true,
    })),
  };
}

function makePaymentRepo(attemptOverrides?: Partial<PaymentAttemptRecord>): PaymentRepository {
  return {
    createOrReusePaymentAttempt: vi.fn(async () => makeAttempt(attemptOverrides)),
    attachCheckoutSession: vi.fn(async () => ({
      paymentId: PAY_ID,
      registrationId: REG_ID,
      status: "CREATED",
      providerCheckoutSessionId: "cs_test_unit_001",
      attached: true,
      alreadyAttached: false,
    })),
    failPaymentAndReleaseHold: vi.fn(async () => ({
      paymentId: PAY_ID,
      registrationId: REG_ID,
      registrationStatus: "DRAFT",
      paymentStatus: "FAILED",
      reservedUntilUtc: null,
      draftExpiresAtUtc: "2027-01-05T12:00:00.000Z",
      paymentFailed: true,
      released: true,
      updatedAtUtc: NOW_UTC.toISOString(),
    })),
  };
}

function makeGateway(): StripeCheckoutGateway {
  return {
    createCheckoutSession: vi.fn(async () => ({
      id: "cs_test_unit_001",
      status: "open",
      mode: "payment",
      livemode: false,
      currency: "eur",
      amountTotal: 2150,
      url: STRIPE_URL,
    })),
    retrieveCheckoutSession: vi.fn(async () => ({
      id: "cs_test_unit_001",
      status: "open",
      mode: "payment",
      livemode: false,
      currency: "eur",
      amountTotal: 2150,
      url: STRIPE_URL,
    })),
    expireCheckoutSession: vi.fn(async () => undefined),
  };
}

function makeRequest(opts?: {
  origin?: string;
  idempotencyKey?: string | null;
  body?: string;
  correlationId?: string;
}): Request {
  const headers = new Headers({
    origin: opts?.origin ?? APP_URL,
    "content-type": "application/json",
    "x-correlation-id": opts?.correlationId ?? CORR_ID,
  });
  if (opts?.idempotencyKey !== null) {
    headers.set("idempotency-key", opts?.idempotencyKey ?? CLIENT_IDEM_KEY);
  }
  return new Request(`${APP_URL}/api/v1/registrations/${REG_ID}/checkout`, {
    method: "POST",
    headers,
    body: opts?.body ?? JSON.stringify({ knownPriceTierId: TIER_ID }),
  });
}

describe("P4-005 initiateCheckout & POST /api/v1/registrations/[registrationId]/checkout", () => {
  it("completes happy path with 201, no-store headers, server idempotencyKey and 0 PII", async () => {
    const registrationRepository = makeRegistrationRepo();
    const paymentRepository = makePaymentRepo();
    const gateway = makeGateway();

    const result = await executeInitiateCheckoutRoute(makeRequest(), REG_ID, {
      actor: ATHLETE_ACTOR,
      appUrl: APP_URL,
      appEnv: "staging",
      rateLimiter: createInMemoryRateLimiter(),
      registrationRepository,
      paymentRepository,
      resolveConfig: () => ({ ok: true, secretKey: FAKE_TEST_SECRET, appOrigin: APP_URL }),
      gateway,
      nowUtc: NOW_UTC,
    });

    expect(result.status).toBe(201);
    expect(result.headers["Cache-Control"]).toBe("no-store");
    expect(result.headers.Vary).toBe("Cookie");
    expect(result.headers["x-oak-correlation-id"]).toBe(CORR_ID);
    expect(result.headers["x-correlation-id"]).toBe(CORR_ID);
    expect(result.body).toEqual({
      registrationId: REG_ID,
      paymentId: PAY_ID,
      status: "PENDING_PAYMENT",
      paymentStatus: "CREATED",
      mode: "test",
      checkoutUrl: STRIPE_URL,
      reservedUntilUtc: RESERVED_UNTIL,
      pricing: { unitAmountCents: 2000, feeCents: 150, totalCents: 2150, currency: "EUR" },
    });

    expect(gateway.createCheckoutSession).toHaveBeenCalledTimes(1);
    const callArg = vi.mocked(gateway.createCheckoutSession).mock.calls[0]?.[0];
    expect(callArg?.idempotencyKey).toBe(SERVER_ATTEMPT_KEY);
    expect(callArg?.idempotencyKey).not.toBe(CLIENT_IDEM_KEY);
    expect(callArg?.metadata.oak_attempt_key).toBe(SERVER_ATTEMPT_KEY);
    expect(JSON.stringify(callArg)).not.toContain(CLIENT_IDEM_KEY);
    expect(JSON.stringify(callArg)).not.toContain("atleta.demo@test.oak.invalid");
    expect(paymentRepository.attachCheckoutSession).toHaveBeenCalledTimes(1);
  });

  it("enforces guard order: CSRF 403 -> ADMIN 403 -> rate limit 429 -> UUID/header/JSON 400 -> schema 422 -> config 503 BEFORE TX1", async () => {
    const registrationRepository = makeRegistrationRepo();
    const paymentRepository = makePaymentRepo();
    const gateway = makeGateway();
    const sharedOverrides = {
      appUrl: APP_URL,
      appEnv: "staging",
      registrationRepository,
      paymentRepository,
      resolveConfig: () => ({ ok: true as const, secretKey: FAKE_TEST_SECRET, appOrigin: APP_URL }),
      gateway,
      nowUtc: NOW_UTC,
    };

    const csrfRes = await executeInitiateCheckoutRoute(
      makeRequest({ origin: "https://evil.oak-demo.invalid" }),
      REG_ID,
      { ...sharedOverrides, actor: ATHLETE_ACTOR, rateLimiter: createInMemoryRateLimiter() },
    );
    expect(csrfRes.status).toBe(403);

    const adminRes = await executeInitiateCheckoutRoute(makeRequest(), REG_ID, {
      ...sharedOverrides,
      actor: ADMIN_ACTOR,
      rateLimiter: createInMemoryRateLimiter(),
    });
    expect(adminRes.status).toBe(403);

    const rl = createInMemoryRateLimiter();
    for (let i = 0; i < 10; i += 1) {
      await executeInitiateCheckoutRoute(makeRequest(), REG_ID, {
        ...sharedOverrides,
        actor: ATHLETE_ACTOR,
        rateLimiter: rl,
      });
    }
    const rlRes = await executeInitiateCheckoutRoute(makeRequest(), REG_ID, {
      ...sharedOverrides,
      actor: ATHLETE_ACTOR,
      rateLimiter: rl,
    });
    expect(rlRes.status).toBe(429);
    expect(rlRes.headers["Retry-After"]).toBeDefined();

    const badUuidRes = await executeInitiateCheckoutRoute(makeRequest(), "not-a-uuid", {
      ...sharedOverrides,
      actor: ATHLETE_ACTOR,
      rateLimiter: createInMemoryRateLimiter(),
    });
    expect(badUuidRes.status).toBe(400);

    const missingKeyRes = await executeInitiateCheckoutRoute(
      makeRequest({ idempotencyKey: null }),
      REG_ID,
      { ...sharedOverrides, actor: ATHLETE_ACTOR, rateLimiter: createInMemoryRateLimiter() },
    );
    expect(missingKeyRes.status).toBe(400);

    const emptyBodyRes = await executeInitiateCheckoutRoute(makeRequest({ body: "   " }), REG_ID, {
      ...sharedOverrides,
      actor: ATHLETE_ACTOR,
      rateLimiter: createInMemoryRateLimiter(),
    });
    expect(emptyBodyRes.status).toBe(400);

    const invalidJsonRes = await executeInitiateCheckoutRoute(
      makeRequest({ body: "{bad-json" }),
      REG_ID,
      { ...sharedOverrides, actor: ATHLETE_ACTOR, rateLimiter: createInMemoryRateLimiter() },
    );
    expect(invalidJsonRes.status).toBe(400);

    const bodyReadErrorReq = makeRequest();
    vi.spyOn(bodyReadErrorReq, "text").mockRejectedValueOnce(new Error("stream failure"));
    const bodyErrRes = await executeInitiateCheckoutRoute(bodyReadErrorReq, REG_ID, {
      ...sharedOverrides,
      actor: ATHLETE_ACTOR,
      rateLimiter: createInMemoryRateLimiter(),
    });
    expect(bodyErrRes.status).toBe(400);

    const extraFieldRes = await executeInitiateCheckoutRoute(
      makeRequest({ body: JSON.stringify({ knownPriceTierId: TIER_ID, amountCents: 1 }) }),
      REG_ID,
      { ...sharedOverrides, actor: ATHLETE_ACTOR, rateLimiter: createInMemoryRateLimiter() },
    );
    expect(extraFieldRes.status).toBe(422);

    const badTierRes = await executeInitiateCheckoutRoute(
      makeRequest({ body: JSON.stringify({ knownPriceTierId: "bad-tier" }) }),
      REG_ID,
      { ...sharedOverrides, actor: ATHLETE_ACTOR, rateLimiter: createInMemoryRateLimiter() },
    );
    expect(badTierRes.status).toBe(422);

    const configFailRegRepo = makeRegistrationRepo();
    const configFailRes = await executeInitiateCheckoutRoute(makeRequest(), REG_ID, {
      actor: ATHLETE_ACTOR,
      appUrl: APP_URL,
      appEnv: "staging",
      rateLimiter: createInMemoryRateLimiter(),
      registrationRepository: configFailRegRepo,
      paymentRepository,
      resolveConfig: () => ({ ok: false, reason: "missing_or_invalid_secret_key" }),
      gateway,
      nowUtc: NOW_UTC,
    });
    expect(configFailRes.status).toBe(503);
    expect(configFailRes.body).toMatchObject({ code: "CHECKOUT_PROVIDER_UNAVAILABLE" });
    expect(configFailRegRepo.reserveRegistrationSlot).not.toHaveBeenCalled();

    const conflictRegRepo = makeRegistrationRepo();
    vi.mocked(conflictRegRepo.reserveRegistrationSlot!).mockRejectedValueOnce(
      registrationCapacityExhaustedError(),
    );
    const tx1ErrRes = await executeInitiateCheckoutRoute(makeRequest(), REG_ID, {
      ...sharedOverrides,
      actor: ATHLETE_ACTOR,
      registrationRepository: conflictRegRepo,
      rateLimiter: createInMemoryRateLimiter(),
    });
    expect(tx1ErrRes.status).toBe(409);

    const unexpectedRepo = makeRegistrationRepo();
    vi.mocked(unexpectedRepo.reserveRegistrationSlot!).mockRejectedValueOnce(new Error("boom"));
    const internalRes = await executeInitiateCheckoutRoute(makeRequest(), REG_ID, {
      ...sharedOverrides,
      actor: ATHLETE_ACTOR,
      registrationRepository: unexpectedRepo,
      rateLimiter: createInMemoryRateLimiter(),
    });
    expect(internalRes.status).toBe(500);
  });

  it("covers replay open/complete/expired/error without releasing hold", async () => {
    const registrationRepository = makeRegistrationRepo();
    const paymentRepository = makePaymentRepo({ providerCheckoutSessionId: "cs_test_replay_01" });
    const gateway = makeGateway();

    vi.mocked(gateway.retrieveCheckoutSession).mockResolvedValueOnce({
      id: "cs_test_replay_01",
      status: "open",
      mode: "payment",
      livemode: false,
      currency: "eur",
      amountTotal: 2150,
      url: "https://checkout.stripe.com/c/pay/cs_test_replay_01",
    });
    const openRes = await initiateCheckout(
      REG_ID,
      { knownPriceTierId: TIER_ID },
      {
        actor: ATHLETE_ACTOR,
        registrationRepository,
        paymentRepository,
        rateLimiter: createInMemoryRateLimiter(),
        resolveConfig: () => ({ ok: true, secretKey: FAKE_TEST_SECRET, appOrigin: APP_URL }),
        createGateway: () => gateway,
        correlationId: CORR_ID,
        nowUtc: NOW_UTC,
        idempotencyKey: CLIENT_IDEM_KEY,
      },
    );
    expect(openRes.checkoutUrl).toBe("https://checkout.stripe.com/c/pay/cs_test_replay_01");

    vi.mocked(gateway.retrieveCheckoutSession).mockResolvedValueOnce({
      id: "cs_test_replay_01",
      status: "complete",
      mode: "payment",
      livemode: false,
      currency: "eur",
      amountTotal: 2150,
      url: null,
    });
    await expect(
      initiateCheckout(
        REG_ID,
        { knownPriceTierId: TIER_ID },
        {
          actor: ATHLETE_ACTOR,
          registrationRepository,
          paymentRepository,
          rateLimiter: createInMemoryRateLimiter(),
          resolveConfig: () => ({ ok: true, secretKey: FAKE_TEST_SECRET, appOrigin: APP_URL }),
          createGateway: () => gateway,
          correlationId: CORR_ID,
          nowUtc: NOW_UTC,
          idempotencyKey: CLIENT_IDEM_KEY,
          enforceRateLimit: false,
        },
      ),
    ).rejects.toMatchObject({ httpStatus: 409, code: "CONFLICT" });

    vi.mocked(gateway.retrieveCheckoutSession).mockResolvedValueOnce({
      id: "cs_test_replay_01",
      status: "expired",
      mode: "payment",
      livemode: false,
      currency: "eur",
      amountTotal: 2150,
      url: null,
    });
    await expect(
      initiateCheckout(
        REG_ID,
        { knownPriceTierId: TIER_ID },
        {
          actor: ATHLETE_ACTOR,
          registrationRepository,
          paymentRepository,
          rateLimiter: createInMemoryRateLimiter(),
          resolveConfig: () => ({ ok: true, secretKey: FAKE_TEST_SECRET, appOrigin: APP_URL }),
          createGateway: () => gateway,
          correlationId: CORR_ID,
          nowUtc: NOW_UTC,
          idempotencyKey: CLIENT_IDEM_KEY,
          enforceRateLimit: false,
        },
      ),
    ).rejects.toMatchObject({ httpStatus: 503, code: "CHECKOUT_PROVIDER_UNAVAILABLE" });

    vi.mocked(gateway.retrieveCheckoutSession).mockRejectedValueOnce(new Error("stripe down"));
    await expect(
      initiateCheckout(
        REG_ID,
        { knownPriceTierId: TIER_ID },
        {
          actor: ATHLETE_ACTOR,
          registrationRepository,
          paymentRepository,
          rateLimiter: createInMemoryRateLimiter(),
          resolveConfig: () => ({ ok: true, secretKey: FAKE_TEST_SECRET, appOrigin: APP_URL }),
          createGateway: () => gateway,
          correlationId: CORR_ID,
          nowUtc: NOW_UTC,
          idempotencyKey: CLIENT_IDEM_KEY,
          enforceRateLimit: false,
        },
      ),
    ).rejects.toMatchObject({ httpStatus: 503, code: "CHECKOUT_PROVIDER_UNAVAILABLE" });

    expect(paymentRepository.failPaymentAndReleaseHold).not.toHaveBeenCalled();
  });

  it("handles in-flight idempotency_error without TX_COMP, timeouts/invalid URLs/attach failures with TX_COMP, and direct validation errors", async () => {
    const registrationRepository = makeRegistrationRepo();

    const makeDeps = (
      paymentRepository: PaymentRepository,
      gateway: StripeCheckoutGateway,
      providerTimeoutMs?: number,
    ) => ({
      actor: ATHLETE_ACTOR,
      registrationRepository,
      paymentRepository,
      rateLimiter: createInMemoryRateLimiter(),
      resolveConfig: () => ({ ok: true as const, secretKey: FAKE_TEST_SECRET, appOrigin: APP_URL }),
      createGateway: () => gateway,
      gateway,
      correlationId: CORR_ID,
      nowUtc: NOW_UTC,
      idempotencyKey: CLIENT_IDEM_KEY,
      enforceRateLimit: false,
      providerTimeoutMs,
    });

    await expect(
      initiateCheckout(
        "bad-id",
        { knownPriceTierId: TIER_ID },
        makeDeps(makePaymentRepo(), makeGateway()),
      ),
    ).rejects.toMatchObject({ httpStatus: 400 });
    await expect(
      initiateCheckout(
        REG_ID,
        { knownPriceTierId: TIER_ID },
        {
          ...makeDeps(makePaymentRepo(), makeGateway()),
          idempotencyKey: "short",
        },
      ),
    ).rejects.toMatchObject({ httpStatus: 400 });
    await expect(
      initiateCheckout(REG_ID, ["not-object"], makeDeps(makePaymentRepo(), makeGateway())),
    ).rejects.toMatchObject({ httpStatus: 400 });

    const inFlightRepo = makePaymentRepo();
    const inFlightGw = makeGateway();
    vi.mocked(inFlightGw.createCheckoutSession).mockRejectedValueOnce({
      rawType: "idempotency_error",
      statusCode: 409,
    });
    await expect(
      initiateCheckout(REG_ID, { knownPriceTierId: TIER_ID }, makeDeps(inFlightRepo, inFlightGw)),
    ).rejects.toMatchObject({ httpStatus: 503 });
    expect(inFlightRepo.failPaymentAndReleaseHold).not.toHaveBeenCalled();

    const timeoutRepo = makePaymentRepo();
    const timeoutGw = makeGateway();
    vi.mocked(timeoutGw.createCheckoutSession).mockImplementationOnce(
      () => new Promise(() => undefined),
    );
    await expect(
      initiateCheckout(REG_ID, { knownPriceTierId: TIER_ID }, makeDeps(timeoutRepo, timeoutGw, 15)),
    ).rejects.toMatchObject({ httpStatus: 503 });
    expect(timeoutRepo.failPaymentAndReleaseHold).toHaveBeenCalledTimes(1);

    const completeGw = makeGateway();
    const completeRepo = makePaymentRepo();
    vi.mocked(completeGw.createCheckoutSession).mockResolvedValueOnce({
      id: "cs_test_unit_001",
      status: "complete",
      mode: "payment",
      livemode: false,
      currency: "eur",
      amountTotal: 2150,
      url: null,
    });
    await expect(
      initiateCheckout(REG_ID, { knownPriceTierId: TIER_ID }, makeDeps(completeRepo, completeGw)),
    ).rejects.toMatchObject({ httpStatus: 409 });
    expect(completeRepo.failPaymentAndReleaseHold).not.toHaveBeenCalled();

    const badUrlGw = makeGateway();
    const badUrlRepo = makePaymentRepo();
    vi.mocked(badUrlGw.createCheckoutSession).mockResolvedValueOnce({
      id: "bad_session_id",
      status: "open",
      mode: "payment",
      livemode: false,
      currency: "eur",
      amountTotal: 2150,
      url: "https://evil.oak-demo.invalid/pay",
    });
    await expect(
      initiateCheckout(REG_ID, { knownPriceTierId: TIER_ID }, makeDeps(badUrlRepo, badUrlGw)),
    ).rejects.toMatchObject({ httpStatus: 503 });
    expect(badUrlGw.expireCheckoutSession).not.toHaveBeenCalled();
    expect(badUrlRepo.failPaymentAndReleaseHold).toHaveBeenCalledTimes(1);

    const attachFailRepo = makePaymentRepo();
    const attachFailGw = makeGateway();
    vi.mocked(attachFailRepo.attachCheckoutSession).mockRejectedValueOnce(new Error("attach fail"));
    vi.mocked(attachFailGw.expireCheckoutSession).mockRejectedValueOnce(new Error("expire fail"));
    vi.mocked(attachFailRepo.failPaymentAndReleaseHold).mockRejectedValueOnce(
      new Error("tx_comp fail"),
    );
    await expect(
      initiateCheckout(
        REG_ID,
        { knownPriceTierId: TIER_ID },
        makeDeps(attachFailRepo, attachFailGw),
      ),
    ).rejects.toMatchObject({ httpStatus: 503 });
    expect(attachFailGw.expireCheckoutSession).toHaveBeenCalledTimes(1);
    expect(attachFailRepo.failPaymentAndReleaseHold).toHaveBeenCalledTimes(1);
  });

  it("covers Next.js POST route handler and repository empty-row/error fallbacks", async () => {
    vi.stubEnv("NEXT_PUBLIC_APP_URL", APP_URL);
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://supabase-demo.oak-demo.invalid");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon-synthetic-placeholder");
    try {
      const res = await POST(makeRequest({ origin: "https://evil.oak-demo.invalid" }), {
        params: Promise.resolve({ registrationId: REG_ID }),
      });
      expect(res.status).toBe(403);
      expect(res.headers.get("Cache-Control")).toBe("no-store");
    } finally {
      vi.unstubAllEnvs();
    }

    const stubTx = {
      query: vi.fn(async (sql: string) => {
        if (sql.includes("oak_")) {
          return { rows: [], rowCount: 0 };
        }
        return { rows: [], rowCount: 0 };
      }),
    } as unknown as DbTransaction;

    const stubExecutor: DbExecutor = {
      driver: "pg",
      query: stubTx.query,
      transaction: async (fn) => fn(stubTx),
      close: async () => undefined,
    };
    const repo = createPgPaymentRepository(stubExecutor);

    await expect(
      repo.createOrReusePaymentAttempt({
        userId: USER_ID,
        registrationId: REG_ID,
        knownPriceTierId: TIER_ID,
        correlationId: CORR_ID,
        nowUtc: NOW_UTC,
      }),
    ).rejects.toThrow(/returned no row/);
    await expect(
      repo.attachCheckoutSession({
        userId: USER_ID,
        registrationId: REG_ID,
        paymentId: PAY_ID,
        providerCheckoutSessionId: "cs_test_unit_001",
      }),
    ).rejects.toThrow(/returned no row/);
    await expect(
      repo.failPaymentAndReleaseHold({
        userId: USER_ID,
        registrationId: REG_ID,
        paymentId: PAY_ID,
        correlationId: CORR_ID,
      }),
    ).rejects.toThrow(/returned no row/);

    const errTx = {
      query: vi.fn(async (sql: string) => {
        if (sql.startsWith("SET ") || sql.startsWith("SELECT set_config")) {
          return { rows: [], rowCount: 0 };
        }
        throw Object.assign(new Error("OAK_PAYMENT_NOT_FOUND: missing"), { code: "P0002" });
      }),
    } as unknown as DbTransaction;
    const errRepo = createPgPaymentRepository({
      driver: "pg",
      query: errTx.query,
      transaction: async (fn) => fn(errTx),
      close: async () => undefined,
    });
    await expect(
      errRepo.attachCheckoutSession({
        userId: USER_ID,
        registrationId: REG_ID,
        paymentId: PAY_ID,
        providerCheckoutSessionId: "cs_test_unit_001",
      }),
    ).rejects.toMatchObject({ httpStatus: 404, code: "PAYMENT_NOT_FOUND" });
    await expect(
      errRepo.failPaymentAndReleaseHold({
        userId: USER_ID,
        registrationId: REG_ID,
        paymentId: PAY_ID,
        correlationId: CORR_ID,
      }),
    ).rejects.toMatchObject({ httpStatus: 404, code: "PAYMENT_NOT_FOUND" });

    // Happy-path mapping + audit insert + unmapped error rethrow for createPgPaymentRepository
    const queries: string[] = [];
    let attemptCallCount = 0;
    let compCallCount = 0;
    const okTx = {
      query: vi.fn(async (sql: string) => {
        queries.push(sql);
        if (sql.includes("oak_create_or_reuse_payment_attempt")) {
          attemptCallCount += 1;
          const isReuse = attemptCallCount > 1;
          return {
            rows: [
              {
                payment_id: PAY_ID,
                registration_id: REG_ID,
                user_id: USER_ID,
                event_id: EVENT_ID,
                event_modality_id: MOD_ID,
                price_tier_id: TIER_ID,
                amount_cents: 2150,
                unit_amount_cents: 2000,
                fee_cents: 150,
                idempotency_key: SERVER_ATTEMPT_KEY,
                provider_checkout_session_id: isReuse ? "cs_test_unit_001" : null,
                reserved_until_utc: isReuse ? RESERVED_UNTIL : new Date(RESERVED_UNTIL),
                event_title: "Trail",
                modality_name: "15K",
                reused_attempt: isReuse,
                created_attempt: !isReuse,
              },
            ],
            rowCount: 1,
          };
        }
        if (sql.includes("oak_attach_payment_checkout_session")) {
          return {
            rows: [
              {
                payment_id: PAY_ID,
                registration_id: REG_ID,
                status: "CREATED",
                provider_checkout_session_id: "cs_test_unit_001",
                attached: true,
                already_attached: false,
              },
            ],
            rowCount: 1,
          };
        }
        if (sql.includes("oak_fail_payment_and_release_checkout_hold")) {
          compCallCount += 1;
          const isSecond = compCallCount > 1;
          return {
            rows: [
              {
                payment_id: PAY_ID,
                registration_id: REG_ID,
                registration_status: "DRAFT",
                payment_status: isSecond ? null : "FAILED",
                reserved_until_utc: null,
                draft_expires_at_utc: isSecond ? null : new Date(RESERVED_UNTIL),
                payment_failed: true,
                released: true,
                updated_at_utc: NOW_UTC,
              },
            ],
            rowCount: 1,
          };
        }
        return { rows: [], rowCount: 1 };
      }),
    } as unknown as DbTransaction;
    const okRepo = createPgPaymentRepository({
      driver: "pg",
      query: okTx.query,
      transaction: async (fn) => fn(okTx),
      close: async () => undefined,
    });

    const createdAttempt = await okRepo.createOrReusePaymentAttempt({
      userId: USER_ID,
      registrationId: REG_ID,
      knownPriceTierId: TIER_ID,
      correlationId: CORR_ID,
      nowUtc: NOW_UTC,
    });
    expect(createdAttempt.createdAttempt).toBe(true);
    expect(queries.some((q) => q.includes("INSERT INTO public.audit_logs"))).toBe(true);

    const reusedAttempt = await okRepo.createOrReusePaymentAttempt({
      userId: USER_ID,
      registrationId: REG_ID,
      knownPriceTierId: TIER_ID,
      correlationId: CORR_ID,
      nowUtc: NOW_UTC,
    });
    expect(reusedAttempt.providerCheckoutSessionId).toBe("cs_test_unit_001");

    const attached = await okRepo.attachCheckoutSession({
      userId: USER_ID,
      registrationId: REG_ID,
      paymentId: PAY_ID,
      providerCheckoutSessionId: "cs_test_unit_001",
    });
    expect(attached.attached).toBe(true);

    const comp1 = await okRepo.failPaymentAndReleaseHold({
      userId: USER_ID,
      registrationId: REG_ID,
      paymentId: PAY_ID,
      correlationId: CORR_ID,
    });
    expect(comp1.paymentStatus).toBe("FAILED");
    const comp2 = await okRepo.failPaymentAndReleaseHold({
      userId: USER_ID,
      registrationId: REG_ID,
      paymentId: PAY_ID,
      correlationId: CORR_ID,
    });
    expect(comp2.paymentStatus).toBeNull();
    expect(comp2.draftExpiresAtUtc).toBeNull();

    const rawErrTx = {
      query: vi.fn(async (sql: string) => {
        if (sql.startsWith("SET ") || sql.startsWith("SELECT set_config")) {
          return { rows: [], rowCount: 0 };
        }
        throw new Error("socket reset");
      }),
    } as unknown as DbTransaction;
    const rawErrRepo = createPgPaymentRepository({
      driver: "pg",
      query: rawErrTx.query,
      transaction: async (fn) => fn(rawErrTx),
      close: async () => undefined,
    });
    await expect(
      rawErrRepo.createOrReusePaymentAttempt({
        userId: USER_ID,
        registrationId: REG_ID,
        knownPriceTierId: TIER_ID,
        correlationId: CORR_ID,
        nowUtc: NOW_UTC,
      }),
    ).rejects.toThrow(/socket reset/);
    await expect(
      rawErrRepo.attachCheckoutSession({
        userId: USER_ID,
        registrationId: REG_ID,
        paymentId: PAY_ID,
        providerCheckoutSessionId: "cs_test_unit_001",
      }),
    ).rejects.toThrow(/socket reset/);
    await expect(
      rawErrRepo.failPaymentAndReleaseHold({
        userId: USER_ID,
        registrationId: REG_ID,
        paymentId: PAY_ID,
        correlationId: CORR_ID,
      }),
    ).rejects.toThrow(/socket reset/);

    const anonRouteRes = await executeInitiateCheckoutRoute(makeRequest(), REG_ID, {
      appUrl: APP_URL,
      appEnv: "staging",
      identityOverrides: {
        authGateway: {
          getSessionUser: async () => null,
          signUp: vi.fn(),
          signInWithPassword: vi.fn(),
          resetPasswordForEmail: vi.fn(),
          signOut: vi.fn(),
        },
        userRepository: {
          findActorProfileByUserId: vi.fn(),
          recordUserRegistrationAndConsent: vi.fn(),
          recordSuccessfulLogin: vi.fn(),
          recordLogoutAudit: vi.fn(),
          recordRecoveryAudit: vi.fn(),
          applyFavouriteSaveIntent: vi.fn(),
        },
        appUrl: APP_URL,
        appEnv: "staging",
      },
      rateLimiter: createInMemoryRateLimiter(),
      registrationRepository: makeRegistrationRepo(),
      paymentRepository: makePaymentRepo(),
      resolveConfig: () => ({ ok: true, secretKey: FAKE_TEST_SECRET, appOrigin: APP_URL }),
      gateway: makeGateway(),
      nowUtc: NOW_UTC,
    });
    expect(anonRouteRes.status).toBe(401);

    const defaultFactoryRes = await executeInitiateCheckoutRoute(makeRequest(), REG_ID, {
      actor: ATHLETE_ACTOR,
      appUrl: APP_URL,
      appEnv: "staging",
      registrationRepository: makeRegistrationRepo(),
      paymentRepository: makePaymentRepo(),
      resolveConfig: () => ({ ok: false, reason: "missing_or_invalid_secret_key" }),
      rateLimiter: createInMemoryRateLimiter(),
    });
    expect(defaultFactoryRes.status).toBe(503);
  });
});
