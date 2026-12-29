import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildAuthenticatedActorContext,
  createAnonymousActorContext,
  createInMemoryRateLimiter,
  type AuthenticatedActorContext,
} from "@/modules/identity";
import {
  assertValidEurMoneyBreakdown,
  assertValidNonNegativeSafeInt,
  compareActivePriceTiers,
  createPgRegistrationRepository,
  isFreeTier,
  isPriceTierValidCandidate,
  mapDraftModalityRpcError,
  recalculateDraftPricing,
  recomputePricingBreakdown,
  refreshDraftPricing,
  registrationConcurrentModificationError,
  resetRegistrationRateLimiterForTests,
  selectBestActivePriceTier,
  type PricingTierCandidate,
  type RegistrationRepository,
} from "@/modules/registration";
import {
  MoneyEurCentsBreakdownSchema,
  type RegistrationDetailResponse,
} from "@/shared/contracts/registration";
import type {
  DbExecutor,
  DbQueryResult,
  DbTransaction,
  QueryResultRow,
} from "@/shared/infrastructure/db";

const NOW = new Date("2026-12-28T10:00:00.000Z");
const CORRELATION_ID = "a4000000-0000-4000-8000-000000000001";
const USER_ID = "20000000-0000-4000-8000-000000000001";
const OTHER_USER_ID = "20000000-0000-4000-8000-000000000002";
const EVENT_ID = "40000000-0000-4000-8000-000000000001";
const MODALITY_ID = "50000000-0000-4000-8000-000000000001";
const TIER_1_ID = "60000000-0000-4000-8000-000000000001";
const TIER_2_ID = "60000000-0000-4000-8000-000000000002";
const REG_ID = "70000000-0000-4000-8000-000000000099";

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

function tierCandidate(overrides?: Partial<PricingTierCandidate>): PricingTierCandidate {
  return {
    id: TIER_1_ID,
    amountCents: 2000,
    managementFeeCents: 150,
    totalCents: 2150,
    currency: "EUR",
    validFromUtc: "2026-12-01T00:00:00.000Z",
    validUntilUtc: "2027-01-31T23:59:59.000Z",
    maxQuantity: 10,
    remainingQuantity: 5,
    ...overrides,
  };
}

function sampleDetail(overrides?: Partial<RegistrationDetailResponse>): RegistrationDetailResponse {
  return {
    id: REG_ID,
    registrationCode: "OAK-ABCD-2345",
    userId: USER_ID,
    eventId: EVENT_ID,
    eventSlug: "trail-puentes-viejas-lozoya",
    eventTitle: "Trail Puentes Viejas",
    eventStartsAtUtc: "2027-04-18T07:30:00.000Z",
    eventTimezone: "Europe/Madrid",
    eventModalityId: MODALITY_ID,
    modalityName: "Trail Corto 14K",
    priceTierId: TIER_2_ID,
    status: "DRAFT",
    completedStage: 1,
    pricing: { unitAmountCents: 2800, feeCents: 200, totalCents: 3000, currency: "EUR" },
    priceChangedSinceDraft: false,
    draftExpiresAtUtc: "2027-01-04T10:00:00.000Z",
    reservedUntilUtc: null,
    confirmedAtUtc: null,
    createdAtUtc: NOW.toISOString(),
    updatedAtUtc: NOW.toISOString(),
    participant: null,
    ...overrides,
  };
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

function ownRegRow(overrides?: Record<string, unknown>): QueryResultRow {
  return {
    id: REG_ID,
    user_id: USER_ID,
    event_id: EVENT_ID,
    event_modality_id: MODALITY_ID,
    price_tier_id: TIER_1_ID,
    status: "DRAFT",
    unit_amount_cents: 2000,
    fee_cents: 150,
    total_cents: 2150,
    currency: "EUR",
    draft_expires_at_utc: "2027-01-04T10:00:00.000Z",
    ...overrides,
  };
}

function detailRow(overrides?: Record<string, unknown>): QueryResultRow {
  return {
    id: REG_ID,
    registration_code: "OAK-ABCD-2345",
    user_id: USER_ID,
    event_id: EVENT_ID,
    event_slug: "trail-puentes-viejas-lozoya",
    event_title: "Trail Puentes Viejas",
    event_starts_at_utc: new Date("2027-04-18T07:30:00.000Z"),
    event_timezone: "Europe/Madrid",
    event_modality_id: MODALITY_ID,
    modality_name: "Trail Corto 14K",
    price_tier_id: TIER_2_ID,
    status: "DRAFT",
    unit_amount_cents: 2800,
    fee_cents: 200,
    total_cents: 3000,
    currency: "EUR",
    draft_expires_at_utc: "2027-01-04T10:00:00.000Z",
    reserved_until_utc: null,
    confirmed_at_utc: null,
    created_at_utc: NOW.toISOString(),
    updated_at_utc: NOW.toISOString(),
    has_regulation_consent: false,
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
    startOrResumeDraft: vi.fn(async () => ({
      kind: "created" as const,
      detail: sampleDetail(),
      recycledExpiredDraft: false,
    })),
    getRegistrationDetail: vi.fn(async () => ({
      kind: "found" as const,
      detail: sampleDetail({
        priceTierId: TIER_1_ID,
        pricing: { unitAmountCents: 2000, feeCents: 150, totalCents: 2150, currency: "EUR" },
      }),
    })),
    updateDraftModality: vi.fn(async () => ({
      kind: "updated" as const,
      detail: sampleDetail(),
      changed: true,
    })),
    refreshDraftPricing: vi.fn(async () => ({
      kind: "refreshed" as const,
      detail: sampleDetail(),
      changed: true,
      previousPriceTierId: TIER_1_ID,
      previousTotalCents: 2150,
    })),
    saveParticipantStep: vi.fn(async () => ({ kind: "saved" as const, detail: sampleDetail() })),
    submitReviewStep: vi.fn(async () => ({
      kind: "reviewed" as const,
      detail: sampleDetail(),
      consentsInsertedCount: 1,
    })),
    cancelDraftRegistration: vi.fn(async () => ({
      kind: "cancelled" as const,
      detail: sampleDetail({ status: "CANCELLED" }),
    })),
    ...overrides,
  };
}

describe("domain/pricing pure calculator (INV-04 / NT-07)", () => {
  it("validates non-negative safe integers, EUR breakdowns, overflow, and free tiers", () => {
    expect(assertValidNonNegativeSafeInt(0, "amount")).toBe(0);
    expect(assertValidNonNegativeSafeInt(2500, "amount")).toBe(2500);
    for (const invalid of [
      -1,
      1.5,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.MAX_SAFE_INTEGER + 1,
    ]) {
      expect(() => assertValidNonNegativeSafeInt(invalid, "amount")).toThrow(RangeError);
    }

    expect(
      assertValidEurMoneyBreakdown({
        unitAmountCents: 2000,
        feeCents: 150,
        totalCents: 2150,
        currency: "EUR",
      }),
    ).toEqual({
      unitAmountCents: 2000,
      feeCents: 150,
      totalCents: 2150,
      currency: "EUR",
    });
    expect(
      assertValidEurMoneyBreakdown({
        amountCents: 0,
        managementFeeCents: 0,
        totalCents: 0,
        currency: "EUR",
      }),
    ).toEqual({
      unitAmountCents: 0,
      feeCents: 0,
      totalCents: 0,
      currency: "EUR",
    });

    expect(() =>
      assertValidEurMoneyBreakdown({
        amountCents: 2000,
        managementFeeCents: 150,
        totalCents: 2150,
        currency: "USD",
      }),
    ).toThrow(/EUR/);
    expect(() =>
      assertValidEurMoneyBreakdown({
        amountCents: Number.MAX_SAFE_INTEGER,
        managementFeeCents: 1,
        totalCents: Number.MAX_SAFE_INTEGER,
        currency: "EUR",
      }),
    ).toThrow(/safe integer/);
    expect(() =>
      assertValidEurMoneyBreakdown({
        amountCents: 2000,
        managementFeeCents: 150,
        totalCents: 2100,
        currency: "EUR",
      }),
    ).toThrow(/totalCents must equal/);

    expect(isFreeTier({ unitAmountCents: 0, feeCents: 0, totalCents: 0, currency: "EUR" })).toBe(
      true,
    );
    expect(
      isFreeTier({ amountCents: 0, managementFeeCents: 100, totalCents: 100, currency: "EUR" }),
    ).toBe(false);
    expect(() =>
      isFreeTier({ amountCents: -1, managementFeeCents: 1, totalCents: 0, currency: "EUR" }),
    ).toThrow(RangeError);

    expect(
      recomputePricingBreakdown({
        id: `  ${TIER_1_ID.toUpperCase()}  `,
        amountCents: 0,
        managementFeeCents: 0,
        totalCents: 0,
        currency: "EUR",
      }),
    ).toEqual({
      priceTierId: TIER_1_ID,
      unitAmountCents: 0,
      feeCents: 0,
      totalCents: 0,
      currency: "EUR",
      isFree: true,
    });
    expect(
      recomputePricingBreakdown({
        id: TIER_2_ID,
        amountCents: 2800,
        managementFeeCents: 200,
        totalCents: 3000,
        currency: "EUR",
      }),
    ).toEqual({
      priceTierId: TIER_2_ID,
      unitAmountCents: 2800,
      feeCents: 200,
      totalCents: 3000,
      currency: "EUR",
      isFree: false,
    });
    expect(() =>
      recomputePricingBreakdown({
        id: "   ",
        amountCents: 0,
        managementFeeCents: 0,
        totalCents: 0,
        currency: "EUR",
      }),
    ).toThrow(RangeError);

    expect(
      MoneyEurCentsBreakdownSchema.safeParse({
        unitAmountCents: Number.MAX_SAFE_INTEGER,
        feeCents: 1,
        totalCents: Number.MAX_SAFE_INTEGER,
        currency: "EUR",
      }).success,
    ).toBe(false);
  });

  it("validates tier candidates, deterministic sorting, and best active tier selection", () => {
    const nowMs = NOW.getTime();
    expect(isPriceTierValidCandidate(tierCandidate(), nowMs)).toBe(true);
    expect(
      isPriceTierValidCandidate(tierCandidate({ validFromUtc: NOW.toISOString() }), nowMs),
    ).toBe(true);
    expect(
      isPriceTierValidCandidate(tierCandidate({ validUntilUtc: NOW.toISOString() }), nowMs),
    ).toBe(true);

    // Every invalid branch
    expect(isPriceTierValidCandidate(tierCandidate({ id: " " }), nowMs)).toBe(false);
    expect(isPriceTierValidCandidate(tierCandidate({ currency: "USD" }), nowMs)).toBe(false);
    expect(isPriceTierValidCandidate(tierCandidate({ amountCents: -1 }), nowMs)).toBe(false);
    expect(isPriceTierValidCandidate(tierCandidate({ managementFeeCents: 1.2 }), nowMs)).toBe(
      false,
    );
    expect(isPriceTierValidCandidate(tierCandidate({ totalCents: 9999 }), nowMs)).toBe(false);
    expect(
      isPriceTierValidCandidate(
        tierCandidate({
          amountCents: Number.MAX_SAFE_INTEGER,
          managementFeeCents: 1,
          totalCents: Number.MAX_SAFE_INTEGER,
        }),
        nowMs,
      ),
    ).toBe(false);
    expect(isPriceTierValidCandidate(tierCandidate({ maxQuantity: 0 }), nowMs)).toBe(false);
    expect(isPriceTierValidCandidate(tierCandidate({ remainingQuantity: 0 }), nowMs)).toBe(false);
    expect(isPriceTierValidCandidate(tierCandidate({ remainingQuantity: 11 }), nowMs)).toBe(false);
    expect(
      isPriceTierValidCandidate(
        tierCandidate({ validFromUtc: "2026-12-01T00:00:00+01:00" }),
        nowMs,
      ),
    ).toBe(false);
    expect(
      isPriceTierValidCandidate(
        tierCandidate({
          validFromUtc: "2027-02-01T00:00:00.000Z",
          validUntilUtc: "2027-01-01T00:00:00.000Z",
        }),
        nowMs,
      ),
    ).toBe(false);
    expect(
      isPriceTierValidCandidate(tierCandidate({ validFromUtc: "2026-12-29T00:00:00.000Z" }), nowMs),
    ).toBe(false);
    expect(
      isPriceTierValidCandidate(
        tierCandidate({ validUntilUtc: "2026-12-27T00:00:00.000Z" }),
        nowMs,
      ),
    ).toBe(false);

    // Ordering comparator branches: totalCents -> validFromUtc -> id -> equal
    const expensive = tierCandidate({
      id: "b",
      totalCents: 3000,
      amountCents: 2800,
      managementFeeCents: 200,
    });
    const cheapLate = tierCandidate({
      id: "a",
      totalCents: 2150,
      validFromUtc: "2026-12-10T00:00:00.000Z",
    });
    const cheapEarlyLow = tierCandidate({
      id: "60000000-0000-4000-8000-000000000001",
      totalCents: 2150,
      validFromUtc: "2026-12-01T00:00:00.000Z",
    });
    const cheapEarlyHigh = tierCandidate({
      id: "60000000-0000-4000-8000-000000000002",
      totalCents: 2150,
      validFromUtc: "2026-12-01T00:00:00.000Z",
    });

    expect(compareActivePriceTiers(cheapLate, expensive)).toBeLessThan(0);
    expect(compareActivePriceTiers(cheapEarlyLow, cheapLate)).toBeLessThan(0);
    expect(compareActivePriceTiers(cheapEarlyLow, cheapEarlyHigh)).toBeLessThan(0);
    expect(compareActivePriceTiers(cheapEarlyHigh, cheapEarlyLow)).toBeGreaterThan(0);
    expect(compareActivePriceTiers(cheapEarlyLow, cheapEarlyLow)).toBe(0);

    // selectBestActivePriceTier
    expect(() => selectBestActivePriceTier([], new Date("invalid"))).toThrow(RangeError);
    expect(selectBestActivePriceTier([], NOW)).toBeNull();
    expect(selectBestActivePriceTier([tierCandidate({ remainingQuantity: 0 })], NOW)).toBeNull();
    expect(
      selectBestActivePriceTier(
        [
          tierCandidate({
            id: "free-exhausted",
            amountCents: 0,
            managementFeeCents: 0,
            totalCents: 0,
            remainingQuantity: 0,
          }),
          expensive,
          cheapLate,
          cheapEarlyHigh,
          cheapEarlyLow,
        ],
        NOW,
      )?.id,
    ).toBe(cheapEarlyLow.id);
    expect(
      selectBestActivePriceTier(
        [
          expensive,
          tierCandidate({
            id: "free-active",
            amountCents: 0,
            managementFeeCents: 0,
            totalCents: 0,
            remainingQuantity: 1,
          }),
        ],
        NOW,
      )?.id,
    ).toBe("free-active");
    expect(selectBestActivePriceTier([cheapEarlyLow, expensive], NOW)?.id).toBe(cheapEarlyLow.id);
  });

  it("maps 40001 OAK_CONCURRENT_MODIFICATION cleanly to 409 CONFLICT", () => {
    const err = registrationConcurrentModificationError();
    expect(err.httpStatus).toBe(409);
    expect(err.code).toBe("CONFLICT");
    const mapped = mapDraftModalityRpcError({
      code: "40001",
      message: "OAK_CONCURRENT_MODIFICATION: retry",
    });
    expect(mapped?.httpStatus).toBe(409);
    expect(mapped?.code).toBe("CONFLICT");
    expect(mapped?.messageKey).toBe("oak.errors.registration.concurrentModification");
  });
});

describe("recalculateDraftPricing / refreshDraftPricing use-case & repository (unit)", () => {
  beforeEach(() => resetRegistrationRateLimiterForTests());

  it("enforces authz, validation, rate limit, single-tx repo path, and fallback path", async () => {
    expect(refreshDraftPricing).toBe(recalculateDraftPricing);
    const baseDeps = {
      actor: actorFor(),
      registrationRepository: createRepoMock(),
      rateLimiter: createInMemoryRateLimiter(),
      correlationId: CORRELATION_ID,
      nowUtc: NOW,
    };

    await expect(
      recalculateDraftPricing(REG_ID, { ...baseDeps, actor: createAnonymousActorContext() }),
    ).rejects.toMatchObject({ httpStatus: 401 });
    await expect(
      recalculateDraftPricing(REG_ID, { ...baseDeps, actor: actorFor("ADMIN") }),
    ).rejects.toMatchObject({ httpStatus: 403 });
    await expect(recalculateDraftPricing("not-a-uuid", baseDeps)).rejects.toMatchObject({
      httpStatus: 400,
      code: "MALFORMED_REQUEST",
    });

    const ok = await recalculateDraftPricing(REG_ID, baseDeps);
    expect(ok.changed).toBe(true);
    expect(ok.previousPriceTierId).toBe(TIER_1_ID);
    expect(ok.previousTotalCents).toBe(2150);
    expect(ok.isFree).toBe(false);
    expect(ok.registration.priceTierId).toBe(TIER_2_ID);

    const noop = await recalculateDraftPricing(REG_ID, {
      ...baseDeps,
      enforceRateLimit: false,
      registrationRepository: createRepoMock({
        refreshDraftPricing: vi.fn(async () => ({
          kind: "refreshed" as const,
          detail: sampleDetail({
            priceTierId: TIER_1_ID,
            pricing: { unitAmountCents: 0, feeCents: 0, totalCents: 0, currency: "EUR" },
          }),
          changed: false,
          previousPriceTierId: TIER_1_ID,
          previousTotalCents: 0,
        })),
      }),
    });
    expect(noop.changed).toBe(false);
    expect(noop.isFree).toBe(true);

    for (const [kind, status, code] of [
      ["not_found", 404, "REGISTRATION_NOT_FOUND"],
      ["forbidden", 403, "FORBIDDEN"],
      ["not_draft", 409, "REGISTRATION_NOT_DRAFT"],
      ["draft_expired", 410, "REGISTRATION_DRAFT_EXPIRED"],
    ] as const) {
      await expect(
        recalculateDraftPricing(REG_ID, {
          ...baseDeps,
          rateLimiter: createInMemoryRateLimiter(),
          registrationRepository: createRepoMock({
            refreshDraftPricing: vi.fn(async () => ({ kind })),
          }),
        }),
      ).rejects.toMatchObject({ httpStatus: status, code });
    }

    // Rate limit exhaustion (20 rpm)
    const rl = createInMemoryRateLimiter();
    for (let i = 0; i < 20; i += 1) {
      await recalculateDraftPricing(REG_ID, { ...baseDeps, rateLimiter: rl });
    }
    await expect(
      recalculateDraftPricing(REG_ID, { ...baseDeps, rateLimiter: rl }),
    ).rejects.toMatchObject({ httpStatus: 429, code: "TOO_MANY_REQUESTS" });

    // Fallback path (repo without refreshDraftPricing)
    const fallbackRepo = createRepoMock({ refreshDraftPricing: undefined });
    const fbOk = await recalculateDraftPricing(REG_ID, {
      ...baseDeps,
      rateLimiter: createInMemoryRateLimiter(),
      registrationRepository: fallbackRepo,
    });
    expect(fbOk.changed).toBe(true);
    expect(fbOk.previousPriceTierId).toBe(TIER_1_ID);
    expect(fallbackRepo.updateDraftModality).toHaveBeenCalledWith({
      userId: USER_ID,
      registrationId: REG_ID,
      eventModalityId: MODALITY_ID,
      correlationId: CORRELATION_ID,
      nowUtc: NOW,
    });

    await expect(
      recalculateDraftPricing(REG_ID, {
        ...baseDeps,
        rateLimiter: createInMemoryRateLimiter(),
        registrationRepository: createRepoMock({
          refreshDraftPricing: undefined,
          getRegistrationDetail: vi.fn(async () => ({
            kind: "found" as const,
            detail: sampleDetail({ status: "CONFIRMED", confirmedAtUtc: NOW.toISOString() }),
          })),
        }),
      }),
    ).rejects.toMatchObject({ httpStatus: 409, code: "REGISTRATION_NOT_DRAFT" });

    for (const [kind, status, code] of [
      ["not_found", 404, "REGISTRATION_NOT_FOUND"],
      ["forbidden", 403, "FORBIDDEN"],
      ["draft_expired", 410, "REGISTRATION_DRAFT_EXPIRED"],
    ] as const) {
      await expect(
        recalculateDraftPricing(REG_ID, {
          ...baseDeps,
          rateLimiter: createInMemoryRateLimiter(),
          registrationRepository: createRepoMock({
            refreshDraftPricing: undefined,
            getRegistrationDetail: vi.fn(async () => ({ kind })),
          }),
        }),
      ).rejects.toMatchObject({ httpStatus: status, code });
    }
  });

  it("covers repository refreshDraftPricing and selectActivePriceTier defense-in-depth guards", async () => {
    const base = {
      userId: USER_ID,
      registrationId: REG_ID,
      correlationId: CORRELATION_ID,
      nowUtc: NOW,
    };

    expect(
      (await createPgRegistrationRepository(fakeExec(() => rows([]))).refreshDraftPricing?.(base))
        ?.kind,
    ).toBe("not_found");
    expect(
      (
        await createPgRegistrationRepository(
          fakeExec(() => rows([ownRegRow({ user_id: OTHER_USER_ID })])),
        ).refreshDraftPricing?.(base)
      )?.kind,
    ).toBe("forbidden");
    expect(
      (
        await createPgRegistrationRepository(
          fakeExec(() => rows([ownRegRow({ status: "CONFIRMED" })])),
        ).refreshDraftPricing?.(base)
      )?.kind,
    ).toBe("not_draft");
    expect(
      (
        await createPgRegistrationRepository(
          fakeExec(() => rows([ownRegRow({ draft_expires_at_utc: "2026-12-20T00:00:00.000Z" })])),
        ).refreshDraftPricing?.(base)
      )?.kind,
    ).toBe("draft_expired");

    const rpcRow = (changed: boolean, overrides?: Record<string, unknown>) => ({
      id: REG_ID,
      previous_event_modality_id: MODALITY_ID,
      event_modality_id: MODALITY_ID,
      previous_price_tier_id: TIER_1_ID,
      price_tier_id: TIER_2_ID,
      previous_unit_amount_cents: 2000,
      unit_amount_cents: 2800,
      previous_fee_cents: 150,
      fee_cents: 200,
      previous_total_cents: 2150,
      total_cents: 3000,
      currency: "EUR",
      changed,
      ...overrides,
    });

    await expect(
      createPgRegistrationRepository(
        fakeExec((s) => (s.includes("WHERE r.id = $1::uuid") ? rows([ownRegRow()]) : rows([]))),
      ).refreshDraftPricing?.(base),
    ).rejects.toThrow(/returned no row/);

    await expect(
      createPgRegistrationRepository(
        fakeExec((s) => {
          if (s.includes("WHERE r.id = $1::uuid")) return rows([ownRegRow()]);
          throw Object.assign(new Error("OAK_NO_ACTIVE_PRICE_TIER: none"), { code: "P0001" });
        }),
      ).refreshDraftPricing?.(base),
    ).rejects.toMatchObject({ httpStatus: 409, code: "NO_ACTIVE_PRICE_TIER" });

    await expect(
      createPgRegistrationRepository(
        fakeExec((s) => {
          if (s.includes("WHERE r.id = $1::uuid")) return rows([ownRegRow()]);
          throw new Error("raw refresh error");
        }),
      ).refreshDraftPricing?.(base),
    ).rejects.toThrow("raw refresh error");

    await expect(
      createPgRegistrationRepository(
        fakeExec((s) => {
          if (s.includes("WHERE r.id = $1::uuid")) return rows([ownRegRow()]);
          if (s.includes("oak_change_draft_modality")) {
            return rows([rpcRow(true, { total_cents: 9999 })]);
          }
          return rows([]);
        }),
      ).refreshDraftPricing?.(base),
    ).rejects.toThrow(RangeError);

    const changedAuditQueries: string[] = [];
    const refreshed = await createPgRegistrationRepository(
      fakeExec((s) => {
        if (s.includes("INSERT INTO public.audit_logs")) {
          changedAuditQueries.push(s);
          return rows([]);
        }
        if (s.includes("event_slug")) return rows([detailRow()]);
        if (s.includes("oak_change_draft_modality")) return rows([rpcRow(true)]);
        if (s.includes("oak_select_active_price_tier")) {
          return rows([
            {
              id: TIER_2_ID,
              amount_cents: 2800,
              management_fee_cents: 200,
              total_cents: 3000,
              currency: "EUR",
              max_quantity: 10,
              active_count: 2,
              remaining_quantity: 8,
            },
          ]);
        }
        if (s.includes("WHERE r.id = $1::uuid")) return rows([ownRegRow()]);
        return rows([]);
      }),
    ).refreshDraftPricing?.(base);
    expect(refreshed?.kind).toBe("refreshed");
    expect(changedAuditQueries).toHaveLength(1);

    const noopAuditQueries: string[] = [];
    const noop = await createPgRegistrationRepository(
      fakeExec((s) => {
        if (s.includes("INSERT INTO public.audit_logs")) {
          noopAuditQueries.push(s);
          return rows([]);
        }
        if (s.includes("event_slug")) return rows([detailRow()]);
        if (s.includes("oak_change_draft_modality")) return rows([rpcRow(false)]);
        if (s.includes("WHERE r.id = $1::uuid")) return rows([ownRegRow()]);
        return rows([]);
      }),
    ).refreshDraftPricing?.(base);
    expect(noop?.kind).toBe("refreshed");
    expect(noopAuditQueries).toHaveLength(0);

    await expect(
      createPgRegistrationRepository(
        fakeExec((s) => {
          if (s.includes("oak_change_draft_modality")) return rows([rpcRow(false)]);
          if (s.includes("WHERE r.id = $1::uuid") && !s.includes("event_slug")) {
            return rows([ownRegRow()]);
          }
          return rows([]);
        }),
      ).refreshDraftPricing?.(base),
    ).rejects.toThrow(/could not be reloaded/);

    // selectActivePriceTier rejects exhausted remaining_quantity === 0 (defense-in-depth)
    const detailExhausted = await createPgRegistrationRepository(
      fakeExec((s) => {
        if (s.includes("oak_select_active_price_tier")) {
          return rows([
            {
              id: TIER_1_ID,
              amount_cents: 2000,
              management_fee_cents: 150,
              total_cents: 2150,
              currency: "EUR",
              max_quantity: 2,
              active_count: 2,
              remaining_quantity: 0,
            },
          ]);
        }
        if (s.includes("event_slug")) return rows([detailRow({ price_tier_id: TIER_1_ID })]);
        return rows([]);
      }),
    ).getRegistrationDetail({ userId: USER_ID, registrationId: REG_ID, nowUtc: NOW });
    expect(detailExhausted.kind).toBe("found");
    if (detailExhausted.kind === "found") {
      expect(detailExhausted.detail.priceChangedSinceDraft).toBe(false);
    }
  });
});
