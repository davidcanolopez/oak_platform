import { describe, expect, it, vi } from "vitest";
import { GET as getOutcomeRoute } from "@/app/api/v1/registrations/[registrationId]/outcome/route";
import { createInMemoryRateLimiter, type ActorContext } from "@/modules/identity";
import {
  checkoutOutcomeNotFoundError,
  evaluateCheckoutOutcome,
  executeGetCheckoutOutcomeRoute,
  getCheckoutOutcome,
  normalizeOutcomeCommunicationStatus,
  type CheckoutOutcomeRecord,
  type CheckoutOutcomeRepository,
} from "@/modules/payments";
import { CheckoutOutcomeResponseSchema } from "@/shared/contracts/payments";

const REG_ID = "67000000-0000-4000-8000-000000000001";
const USER_ID = "27000000-0000-4000-8000-000000000001";
const NOW = new Date("2026-12-29T12:00:00.000Z");

const ATHLETE_ACTOR: ActorContext = {
  authenticated: true,
  userId: USER_ID,
  platformRole: "ATHLETE",
  mfaVerified: false,
  lastAuthAtUtc: "2026-12-29T11:55:00.000Z",
  recentAuthValid: true,
  showProSwitcher: false,
  activeOrganizations: [],
};

const ADMIN_ACTOR: ActorContext = {
  authenticated: true,
  userId: "27000000-0000-4000-8000-000000000099",
  platformRole: "ADMIN",
  mfaVerified: true,
  lastAuthAtUtc: "2026-12-29T11:55:00.000Z",
  recentAuthValid: true,
  showProSwitcher: false,
  activeOrganizations: [],
};

function makeRecord(overrides: Partial<CheckoutOutcomeRecord> = {}): CheckoutOutcomeRecord {
  return {
    registrationId: REG_ID,
    registrationCode: "OAK-DEMO-2027-0001",
    registrationStatus: "PENDING_PAYMENT",
    paymentStatus: "CREATED",
    communicationStatus: null,
    unitAmountCents: 2000,
    feeCents: 150,
    totalCents: 2150,
    currency: "EUR",
    reservedUntilUtc: "2026-12-29T12:15:00.000Z",
    eventStatus: "PUBLISHED",
    registrationClosesAtUtc: "2027-05-01T12:00:00.000Z",
    orgStatus: "ACTIVE",
    ...overrides,
  };
}

function makeOutcomeRepo(record: CheckoutOutcomeRecord | null): CheckoutOutcomeRepository {
  return {
    getCheckoutOutcome: vi.fn().mockResolvedValue(record),
  };
}

describe("P4-006 Checkout outcome domain & use case (UC-PAY-02)", () => {
  it("normalizes communication status values strictly", () => {
    expect(normalizeOutcomeCommunicationStatus("PENDING")).toBe("PENDING");
    expect(normalizeOutcomeCommunicationStatus("SENT")).toBe("SENT");
    expect(normalizeOutcomeCommunicationStatus("FAILED")).toBe("FAILED");
    expect(normalizeOutcomeCommunicationStatus(null)).toBe("NONE");
    expect(normalizeOutcomeCommunicationStatus(undefined)).toBe("NONE");
    expect(normalizeOutcomeCommunicationStatus("UNKNOWN")).toBe("NONE");
  });

  it("covers all evaluateCheckoutOutcome branches", () => {
    expect(
      evaluateCheckoutOutcome({
        registrationStatus: "CONFIRMED",
        paymentStatus: "SUCCEEDED",
        totalCents: 2150,
        reservedUntilUtc: null,
        eventOpenForRetry: true,
        nowUtc: NOW,
      }),
    ).toEqual({
      canRetryPayment: false,
      userStatusMessageEs:
        "Tu inscripción está confirmada y el pago se ha registrado correctamente.",
    });

    expect(
      evaluateCheckoutOutcome({
        registrationStatus: "CONFIRMED",
        paymentStatus: null,
        totalCents: 0,
        reservedUntilUtc: null,
        eventOpenForRetry: false,
        nowUtc: NOW,
      }).userStatusMessageEs,
    ).toContain("gratuita");

    expect(
      evaluateCheckoutOutcome({
        registrationStatus: "CONFIRMED",
        paymentStatus: null,
        totalCents: 1500,
        reservedUntilUtc: null,
        eventOpenForRetry: false,
        nowUtc: NOW,
      }).userStatusMessageEs,
    ).toBe("Tu inscripción está confirmada.");

    expect(
      evaluateCheckoutOutcome({
        registrationStatus: "REFUNDED",
        paymentStatus: "REFUNDED",
        totalCents: 2150,
        reservedUntilUtc: null,
        eventOpenForRetry: true,
        nowUtc: NOW,
      }).canRetryPayment,
    ).toBe(false);

    expect(
      evaluateCheckoutOutcome({
        registrationStatus: "CANCELLED",
        paymentStatus: "FAILED",
        totalCents: 2150,
        reservedUntilUtc: null,
        eventOpenForRetry: true,
        nowUtc: NOW,
      }).canRetryPayment,
    ).toBe(false);

    expect(
      evaluateCheckoutOutcome({
        registrationStatus: "PENDING_PAYMENT",
        paymentStatus: "REQUIRES_ACTION",
        totalCents: 2150,
        reservedUntilUtc: "2026-12-29T12:15:00.000Z",
        eventOpenForRetry: true,
        nowUtc: NOW,
      }),
    ).toEqual({
      canRetryPayment: false,
      userStatusMessageEs: "Tu pago está pendiente de validación adicional en la pasarela.",
    });

    expect(
      evaluateCheckoutOutcome({
        registrationStatus: "DRAFT",
        paymentStatus: "SUCCEEDED",
        totalCents: 2150,
        reservedUntilUtc: null,
        eventOpenForRetry: true,
        nowUtc: NOW,
      }).canRetryPayment,
    ).toBe(false);

    expect(
      evaluateCheckoutOutcome({
        registrationStatus: "DRAFT",
        paymentStatus: "REFUNDED",
        totalCents: 2150,
        reservedUntilUtc: null,
        eventOpenForRetry: true,
        nowUtc: NOW,
      }).canRetryPayment,
    ).toBe(false);

    expect(
      evaluateCheckoutOutcome({
        registrationStatus: "PENDING_PAYMENT",
        paymentStatus: "CREATED",
        totalCents: 2150,
        reservedUntilUtc: "2026-12-29T11:59:00.000Z",
        eventOpenForRetry: true,
        nowUtc: NOW,
      }).userStatusMessageEs,
    ).toContain("expirado");

    expect(
      evaluateCheckoutOutcome({
        registrationStatus: "PENDING_PAYMENT",
        paymentStatus: "CREATED",
        totalCents: 2150,
        reservedUntilUtc: "2026-12-29T12:15:00.000Z",
        eventOpenForRetry: true,
        nowUtc: NOW,
      }).userStatusMessageEs,
    ).toContain("esperando");

    expect(
      evaluateCheckoutOutcome({
        registrationStatus: "DRAFT",
        paymentStatus: "FAILED",
        totalCents: 2150,
        reservedUntilUtc: null,
        eventOpenForRetry: true,
        nowUtc: NOW,
      }),
    ).toEqual({
      canRetryPayment: true,
      userStatusMessageEs:
        "El último intento de pago no se completó. Tu borrador sigue guardado y puedes reintentar el pago.",
    });

    expect(
      evaluateCheckoutOutcome({
        registrationStatus: "DRAFT",
        paymentStatus: null,
        totalCents: 2150,
        reservedUntilUtc: null,
        eventOpenForRetry: false,
        nowUtc: NOW,
      }).canRetryPayment,
    ).toBe(false);
  });

  it("validates input, rate limits, not found and ignores spoofed query params", async () => {
    const repo = makeOutcomeRepo(
      makeRecord({ registrationStatus: "DRAFT", paymentStatus: "FAILED" }),
    );
    const rl = createInMemoryRateLimiter();

    await expect(
      getCheckoutOutcome("not-a-uuid", {
        actor: ATHLETE_ACTOR,
        paymentRepository: repo,
        rateLimiter: rl,
        nowUtc: NOW,
      }),
    ).rejects.toMatchObject({ code: "MALFORMED_REQUEST", httpStatus: 400 });

    const out = await getCheckoutOutcome(REG_ID, {
      actor: ATHLETE_ACTOR,
      paymentRepository: repo,
      rateLimiter: rl,
      nowUtc: NOW,
    });
    expect(CheckoutOutcomeResponseSchema.parse(out)).toMatchObject({
      registrationId: REG_ID,
      registrationStatus: "DRAFT",
      paymentStatus: "FAILED",
      communicationStatus: "NONE",
      canRetryPayment: true,
    });

    const missingRepo = makeOutcomeRepo(null);
    await expect(
      getCheckoutOutcome(REG_ID, {
        actor: ATHLETE_ACTOR,
        paymentRepository: missingRepo,
        rateLimiter: rl,
        nowUtc: NOW,
      }),
    ).rejects.toEqual(checkoutOutcomeNotFoundError());
  });

  it("executes route handler with no-store, Vary: Cookie, ADMIN 403, invalid UUID 400 and 429", async () => {
    const repo = makeOutcomeRepo(makeRecord({ registrationStatus: "PENDING_PAYMENT" }));
    const rl = createInMemoryRateLimiter();
    const req = new Request(
      `https://oak-demo.invalid/api/v1/registrations/${REG_ID}/outcome?status=success`,
      {
        method: "GET",
      },
    );

    const res = await executeGetCheckoutOutcomeRoute(req, REG_ID, {
      actor: ATHLETE_ACTOR,
      checkoutOutcomeRepository: repo,
      rateLimiter: rl,
      nowUtc: NOW,
    });
    expect(res.status).toBe(200);
    expect(res.headers["Cache-Control"]).toBe("no-store");
    expect(res.headers.Vary).toBe("Cookie");
    expect((res.body as { registrationStatus: string }).registrationStatus).toBe("PENDING_PAYMENT");

    const adminRes = await executeGetCheckoutOutcomeRoute(req, REG_ID, {
      actor: ADMIN_ACTOR,
      checkoutOutcomeRepository: repo,
      rateLimiter: rl,
      nowUtc: NOW,
    });
    expect(adminRes.status).toBe(403);

    const badUuidRes = await executeGetCheckoutOutcomeRoute(req, "invalid-id", {
      actor: ATHLETE_ACTOR,
      checkoutOutcomeRepository: repo,
      rateLimiter: rl,
      nowUtc: NOW,
    });
    expect(badUuidRes.status).toBe(400);

    // Exhaust 60 rpm limit
    const tightRl = createInMemoryRateLimiter();
    for (let i = 0; i < 60; i += 1) {
      const ok = await executeGetCheckoutOutcomeRoute(req, REG_ID, {
        actor: ATHLETE_ACTOR,
        checkoutOutcomeRepository: repo,
        rateLimiter: tightRl,
        nowUtc: NOW,
      });
      expect(ok.status).toBe(200);
    }
    const limited = await executeGetCheckoutOutcomeRoute(req, REG_ID, {
      actor: ATHLETE_ACTOR,
      checkoutOutcomeRepository: repo,
      rateLimiter: tightRl,
      nowUtc: NOW,
    });
    expect(limited.status).toBe(429);
    expect(limited.headers["Retry-After"]).toBeDefined();

    // Verify Next route wrapper delegates cleanly (anonymous -> 401 when unconfigured/no cookie)
    const anonNext = await getOutcomeRoute(req, {
      params: Promise.resolve({ registrationId: "bad" }),
    });
    expect([401, 500]).toContain(anonNext.status);
  });
});

describe("P4-006 createPgPaymentRepository.getCheckoutOutcome unit coverage", () => {
  it("maps found rows (nullable and populated) and returns null when missing", async () => {
    const { createPgPaymentRepository } = await import("@/modules/payments");
    const mockQuery = vi.fn();
    const mockExecutor = {
      query: mockQuery,
      transaction: async <T>(fn: (tx: { query: typeof mockQuery }) => Promise<T>) =>
        fn({ query: mockQuery }),
      close: async () => undefined,
    };
    const repo = createPgPaymentRepository(mockExecutor as never);

    // Missing row -> null (withRlsContext issues SET LOCAL ROLE + set_config before SELECT)
    mockQuery.mockResolvedValueOnce({ rows: [], rowCount: 0 });
    mockQuery.mockResolvedValueOnce({ rows: [], rowCount: 0 });
    mockQuery.mockResolvedValueOnce({ rows: [], rowCount: 0 });
    expect(
      await repo.getCheckoutOutcome({ actorUserId: USER_ID, registrationId: REG_ID }),
    ).toBeNull();

    // Populated row
    mockQuery.mockResolvedValueOnce({ rows: [], rowCount: 0 });
    mockQuery.mockResolvedValueOnce({ rows: [], rowCount: 0 });
    mockQuery.mockResolvedValueOnce({
      rows: [
        {
          registration_id: REG_ID.toUpperCase(),
          registration_code: "OAK-DEMO-2027-0001",
          registration_status: "CONFIRMED",
          payment_status: "SUCCEEDED",
          communication_status: "SENT",
          unit_amount_cents: "2000",
          fee_cents: "150",
          total_cents: "2150",
          currency: "EUR",
          reserved_until_utc: new Date("2026-12-29T12:15:00.000Z"),
          event_status: "PUBLISHED",
          registration_closes_at_utc: "2027-05-01T12:00:00.000Z",
          org_status: "ACTIVE",
        },
      ],
      rowCount: 1,
    });
    const full = await repo.getCheckoutOutcome({ actorUserId: USER_ID, registrationId: REG_ID });
    expect(full).toMatchObject({
      registrationId: REG_ID,
      paymentStatus: "SUCCEEDED",
      communicationStatus: "SENT",
      eventStatus: "PUBLISHED",
      orgStatus: "ACTIVE",
    });

    // Nullable fields row
    mockQuery.mockResolvedValueOnce({ rows: [], rowCount: 0 });
    mockQuery.mockResolvedValueOnce({ rows: [], rowCount: 0 });
    mockQuery.mockResolvedValueOnce({
      rows: [
        {
          registration_id: REG_ID,
          registration_code: "OAK-DEMO-2027-0002",
          registration_status: "DRAFT",
          payment_status: null,
          communication_status: null,
          unit_amount_cents: 0,
          fee_cents: 0,
          total_cents: 0,
          currency: "EUR",
          reserved_until_utc: null,
          event_status: null,
          registration_closes_at_utc: null,
          org_status: null,
        },
      ],
      rowCount: 1,
    });
    const nullable = await repo.getCheckoutOutcome({
      actorUserId: USER_ID,
      registrationId: REG_ID,
    });
    expect(nullable).toMatchObject({
      paymentStatus: null,
      communicationStatus: null,
      reservedUntilUtc: null,
      eventStatus: null,
      registrationClosesAtUtc: null,
      orgStatus: null,
    });
  });
});
