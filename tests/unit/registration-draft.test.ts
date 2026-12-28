import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildAuthenticatedActorContext,
  createAnonymousActorContext,
  createInMemoryRateLimiter,
  type AuthenticatedActorContext,
} from "@/modules/identity";
import {
  computeCompletedStage,
  computeDraftExpiresAtUtc,
  executeGetRegistrationDetailRoute,
  executeStartRegistrationDraftRoute,
  executeUpdateDraftModalityRoute,
  extractOakErrorToken,
  extractPgErrorDetails,
  generateRegistrationCode,
  getDefaultRegistrationRateLimiter,
  hasForbiddenControlOrHtmlChars,
  hasPriceTierChanged,
  isDraftExpired,
  isUniqueConstraintViolation,
  isValidRegistrationCalendarDate,
  isValidRegistrationEventSlug,
  isValidStrictUtcTimestamp,
  mapDraftModalityRpcError,
  REGISTRATION_CODE_ALPHABET,
  resetRegistrationRateLimiterForTests,
  type RegistrationRepository,
} from "@/modules/registration";
import { OakErrorEnvelopeSchema } from "@/shared/contracts/http-errors";
import {
  MoneyEurCentsBreakdownSchema,
  RegistrationDetailResponseSchema,
  type RegistrationDetailResponse,
} from "@/shared/contracts/registration";

const APP_URL = "http://localhost:3000";
const NOW = new Date("2026-12-27T12:00:00.000Z");
const CORRELATION_ID = "a1000000-0000-4000-8000-000000000001";
const USER_ID = "20000000-0000-4000-8000-000000000001";
const EVENT_ID = "40000000-0000-4000-8000-000000000001";
const MODALITY_ID = "50000000-0000-4000-8000-000000000001";
const MODALITY_2_ID = "50000000-0000-4000-8000-000000000002";
const TIER_ID = "60000000-0000-4000-8000-000000000001";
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
    priceTierId: TIER_ID,
    status: "DRAFT",
    completedStage: 1,
    pricing: { unitAmountCents: 2200, feeCents: 150, totalCents: 2350, currency: "EUR" },
    priceChangedSinceDraft: false,
    draftExpiresAtUtc: "2027-01-03T12:00:00.000Z",
    reservedUntilUtc: null,
    confirmedAtUtc: null,
    createdAtUtc: NOW.toISOString(),
    updatedAtUtc: NOW.toISOString(),
    participant: null,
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
    getRegistrationDetail: vi.fn(async () => ({ kind: "found" as const, detail: sampleDetail() })),
    updateDraftModality: vi.fn(async () => ({
      kind: "updated" as const,
      detail: sampleDetail({ eventModalityId: MODALITY_2_ID }),
      changed: true,
    })),
    saveParticipantStep: vi.fn(async () => ({
      kind: "saved" as const,
      detail: sampleDetail({ completedStage: 2 }),
    })),
    submitReviewStep: vi.fn(async () => ({
      kind: "reviewed" as const,
      detail: sampleDetail({ completedStage: 3 }),
      consentsInsertedCount: 1,
    })),
    cancelDraftRegistration: vi.fn(async () => ({
      kind: "cancelled" as const,
      detail: sampleDetail({ status: "CANCELLED" }),
    })),
    ...overrides,
  };
}

function jsonReq(
  urlPath: string,
  method: "POST" | "PATCH",
  body: unknown,
  origin = APP_URL,
): Request {
  return new Request(`${APP_URL}${urlPath}`, {
    method,
    headers: {
      Origin: origin,
      Host: "localhost:3000",
      "Sec-Fetch-Site": origin === APP_URL ? "same-origin" : "cross-site",
      "Content-Type": "application/json",
      "x-correlation-id": CORRELATION_ID,
    },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

function getReq(urlPath: string): Request {
  return new Request(`${APP_URL}${urlPath}`, {
    method: "GET",
    headers: { "x-correlation-id": CORRELATION_ID },
  });
}

function listTsFiles(dirPath: string): string[] {
  const results: string[] = [];
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- Static test scan over fixed repo source folders.
  for (const entry of readdirSync(dirPath)) {
    const full = path.join(dirPath, entry);
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- Static test scan over fixed repo source folders.
    if (statSync(full).isDirectory()) {
      results.push(...listTsFiles(full));
    } else if (entry.endsWith(".ts") || entry.endsWith(".tsx")) {
      results.push(full);
    }
  }
  return results;
}

describe("registration architecture & domain invariants", () => {
  beforeEach(() => resetRegistrationRateLimiterForTests());

  it("never imports the privileged DB bypass helper and keeps domain pure", () => {
    const regFiles = [
      ...listTsFiles(path.resolve("src/modules/registration")),
      ...listTsFiles(path.resolve("src/app/api/v1/registrations")),
    ];
    expect(regFiles.length).toBeGreaterThanOrEqual(12);
    const forbiddenAdminFile = ["admin", "client"].join("-");
    const forbiddenBypassFn = ["withSystem", "BypassTx"].join("");
    for (const file of regFiles) {
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- Static test scan over fixed repo source folders.
      const content = readFileSync(file, "utf8");
      expect(content).not.toContain(forbiddenAdminFile);
      expect(content).not.toContain(forbiddenBypassFn);
    }
    for (const file of listTsFiles(path.resolve("src/modules/registration/domain"))) {
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- Static test scan over fixed repo source folders.
      const content = readFileSync(file, "utf8");
      expect(content).not.toMatch(/@\/modules\/athlete/);
      expect(content).not.toMatch(/@\/shared\/infrastructure/);
      expect(content).not.toMatch(/from\s+["']next/);
    }
  });

  it("generates CSPRNG registration codes and validates domain helpers", () => {
    const codes = new Set<string>();
    for (let i = 0; i < 40; i += 1) {
      const code = generateRegistrationCode();
      expect(code).toMatch(/^OAK-[A-Z0-9]{4}-[A-Z0-9]{4}$/);
      for (const ch of code.replace(/^OAK-/, "").replaceAll("-", "")) {
        expect(REGISTRATION_CODE_ALPHABET.includes(ch)).toBe(true);
      }
      codes.add(code);
    }
    expect(codes.size).toBe(40);
    expect(computeDraftExpiresAtUtc(NOW)).toBe("2027-01-03T12:00:00.000Z");
    expect(isDraftExpired(null, NOW)).toBe(true);
    expect(isDraftExpired("bad", NOW)).toBe(true);
    expect(isDraftExpired(NOW.toISOString(), NOW)).toBe(true);
    expect(isDraftExpired("2026-12-27T12:00:00.001Z", NOW)).toBe(false);
    expect(hasForbiddenControlOrHtmlChars("Trail Madrid")).toBe(false);
    expect(hasForbiddenControlOrHtmlChars("Trail <script>")).toBe(true);
    expect(hasForbiddenControlOrHtmlChars("Trail\nMadrid")).toBe(true);
    expect(isValidRegistrationCalendarDate("2024-02-29")).toBe(true);
    expect(isValidRegistrationCalendarDate("2025-02-29")).toBe(false);
    expect(isValidRegistrationCalendarDate("2025-13-01")).toBe(false);
    expect(isValidRegistrationCalendarDate("2025-2-9")).toBe(false);
    expect(isValidRegistrationEventSlug("trail-madrid-14k")).toBe(true);
    expect(isValidRegistrationEventSlug("ab")).toBe(false);
    expect(isValidRegistrationEventSlug("-bad")).toBe(false);
    expect(isValidRegistrationEventSlug("bad-")).toBe(false);
    expect(isValidRegistrationEventSlug("bad--slug")).toBe(false);
    expect(isValidRegistrationEventSlug("BadSlug")).toBe(false);
    expect(isValidStrictUtcTimestamp("2026-12-27T12:00:00Z")).toBe(true);
    expect(isValidStrictUtcTimestamp("2026-12-27T12:00:00+01:00")).toBe(false);
    expect(isValidStrictUtcTimestamp("2026-99-99T12:00:00Z")).toBe(false);
    expect(
      computeCompletedStage({
        status: "CONFIRMED",
        hasParticipant: false,
        hasRegulationConsent: false,
      }),
    ).toBe(4);
    expect(
      computeCompletedStage({
        status: "REFUNDED",
        hasParticipant: false,
        hasRegulationConsent: false,
      }),
    ).toBe(4);
    expect(
      computeCompletedStage({
        status: "PENDING_PAYMENT",
        hasParticipant: true,
        hasRegulationConsent: false,
      }),
    ).toBe(3);
    expect(
      computeCompletedStage({ status: "DRAFT", hasParticipant: true, hasRegulationConsent: true }),
    ).toBe(3);
    expect(
      computeCompletedStage({ status: "DRAFT", hasParticipant: true, hasRegulationConsent: false }),
    ).toBe(2);
    expect(
      computeCompletedStage({
        status: "DRAFT",
        hasParticipant: false,
        hasRegulationConsent: false,
      }),
    ).toBe(1);
    expect(
      hasPriceTierChanged({
        status: "CONFIRMED",
        registrationPriceTierId: TIER_ID,
        registrationUnitAmountCents: 2200,
        registrationFeeCents: 150,
        registrationTotalCents: 2350,
        registrationCurrency: "EUR",
        activeTier: {
          id: "60000000-0000-4000-8000-000000000002",
          amountCents: 2800,
          managementFeeCents: 200,
          totalCents: 3000,
          currency: "EUR",
        },
      }),
    ).toBe(false);
    expect(
      hasPriceTierChanged({
        status: "DRAFT",
        registrationPriceTierId: TIER_ID,
        registrationUnitAmountCents: 2200,
        registrationFeeCents: 150,
        registrationTotalCents: 2350,
        registrationCurrency: "EUR",
        activeTier: null,
      }),
    ).toBe(false);
    expect(
      hasPriceTierChanged({
        status: "DRAFT",
        registrationPriceTierId: TIER_ID,
        registrationUnitAmountCents: 2200,
        registrationFeeCents: 150,
        registrationTotalCents: 2350,
        registrationCurrency: "EUR",
        activeTier: {
          id: TIER_ID,
          amountCents: 2500,
          managementFeeCents: 150,
          totalCents: 2650,
          currency: "EUR",
        },
      }),
    ).toBe(true);
    expect(
      MoneyEurCentsBreakdownSchema.safeParse({
        unitAmountCents: 1000,
        feeCents: 100,
        totalCents: 999,
        currency: "EUR",
      }).success,
    ).toBe(false);
  });

  it("maps every oak_change_draft_modality RPC error code/token and rejects unknown errors", () => {
    const cases: Array<[unknown, number, string]> = [
      [{ code: "22023", message: "OAK_INVALID_ARGUMENT: bad" }, 400, "MALFORMED_REQUEST"],
      [{ code: "42501", message: "OAK_UNAUTHORIZED: missing" }, 401, "UNAUTHORIZED"],
      [{ cause: { code: "42501", message: "OAK_FORBIDDEN: denied" } }, 403, "FORBIDDEN"],
      [
        { code: "P0002", message: "OAK_REGISTRATION_NOT_FOUND: missing" },
        404,
        "REGISTRATION_NOT_FOUND",
      ],
      [{ code: "P0002", message: "OAK_MODALITY_NOT_FOUND: missing" }, 404, "MODALITY_NOT_FOUND"],
      [
        { code: "P0001", message: "OAK_REGISTRATION_DRAFT_EXPIRED: exp" },
        410,
        "REGISTRATION_DRAFT_EXPIRED",
      ],
      [
        { code: "23514", message: "OAK_REGISTRATION_NOT_DRAFT: nope" },
        409,
        "REGISTRATION_NOT_DRAFT",
      ],
      [
        { code: "P0001", message: "OAK_EVENT_NOT_OPEN: closed" },
        409,
        "EVENT_NOT_OPEN_FOR_REGISTRATION",
      ],
      [
        { code: "P0001", message: "OAK_REGISTRATION_DEADLINE_PASSED: late" },
        409,
        "REGISTRATION_DEADLINE_PASSED",
      ],
      [{ code: "P0001", message: "OAK_CAPACITY_EXHAUSTED: full" }, 409, "CAPACITY_EXHAUSTED"],
      [{ code: "P0001", message: "OAK_NO_ACTIVE_PRICE_TIER: none" }, 409, "NO_ACTIVE_PRICE_TIER"],
      [
        { code: "23505", message: "OAK_DUPLICATE_ACTIVE_REGISTRATION: dup" },
        409,
        "DUPLICATE_ACTIVE_REGISTRATION",
      ],
      [
        { code: "23505", message: "OAK_DUPLICATE_DRAFT_MODALITY: dup" },
        409,
        "DUPLICATE_DRAFT_MODALITY",
      ],
      [
        { code: "23505", constraint: "registrations_draft_user_modality_uidx", message: "dup" },
        409,
        "DUPLICATE_DRAFT_MODALITY",
      ],
      [
        { code: "23505", message: 'duplicate key "registrations_active_user_modality_uidx"' },
        409,
        "DUPLICATE_ACTIVE_REGISTRATION",
      ],
    ];
    for (const [err, status, code] of cases) {
      const mapped = mapDraftModalityRpcError(err);
      expect(mapped?.httpStatus).toBe(status);
      expect(mapped?.code).toBe(code);
    }
    expect(extractPgErrorDetails("x")).toEqual({ code: null, message: "", constraint: null });
    expect(extractPgErrorDetails({})).toEqual({ code: null, message: "", constraint: null });
    expect(
      extractPgErrorDetails({ cause: { code: "23505", constraint: "registrations_code_key" } }),
    ).toEqual({ code: "23505", message: "", constraint: "registrations_code_key" });
    expect(extractOakErrorToken("plain")).toBeNull();
    expect(
      isUniqueConstraintViolation({ code: "23514", message: "x", constraint: null }, "k"),
    ).toBe(false);
    expect(mapDraftModalityRpcError(new Error("secret postgres connection string"))).toBeNull();
  });
});

describe("UC-REG-01..03 route executors (unit)", () => {
  beforeEach(() => resetRegistrationRateLimiterForTests());

  it("enforces authz, CSRF, rate limits, strict schema and repo branches on POST /drafts", async () => {
    const repo = createRepoMock();
    const rl = createInMemoryRateLimiter();
    expect(
      (
        await executeStartRegistrationDraftRoute(
          jsonReq("/api/v1/registrations/drafts", "POST", {
            eventId: EVENT_ID,
            eventModalityId: MODALITY_ID,
          }),
          {
            actor: createAnonymousActorContext(),
            registrationRepository: repo,
            rateLimiter: rl,
            appUrl: APP_URL,
            nowUtc: NOW,
          },
        )
      ).status,
    ).toBe(401);
    expect(
      (
        await executeStartRegistrationDraftRoute(
          jsonReq("/api/v1/registrations/drafts", "POST", {
            eventId: EVENT_ID,
            eventModalityId: MODALITY_ID,
          }),
          {
            actor: actorFor("ADMIN"),
            registrationRepository: repo,
            rateLimiter: rl,
            appUrl: APP_URL,
            nowUtc: NOW,
          },
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await executeStartRegistrationDraftRoute(
          jsonReq(
            "/api/v1/registrations/drafts",
            "POST",
            { eventId: EVENT_ID, eventModalityId: MODALITY_ID },
            "https://evil.invalid",
          ),
          {
            actor: actorFor(),
            registrationRepository: repo,
            rateLimiter: rl,
            appUrl: APP_URL,
            nowUtc: NOW,
          },
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await executeStartRegistrationDraftRoute(
          jsonReq("/api/v1/registrations/drafts", "POST", "{bad"),
          {
            actor: actorFor(),
            registrationRepository: repo,
            rateLimiter: createInMemoryRateLimiter(),
            appUrl: APP_URL,
            nowUtc: NOW,
          },
        )
      ).status,
    ).toBe(400);
    expect(
      (
        await executeStartRegistrationDraftRoute(
          jsonReq("/api/v1/registrations/drafts", "POST", "   "),
          {
            actor: actorFor(),
            registrationRepository: repo,
            rateLimiter: createInMemoryRateLimiter(),
            appUrl: APP_URL,
            nowUtc: NOW,
          },
        )
      ).status,
    ).toBe(400);
    expect(
      (
        await executeStartRegistrationDraftRoute(
          jsonReq("/api/v1/registrations/drafts", "POST", []),
          {
            actor: actorFor(),
            registrationRepository: repo,
            rateLimiter: createInMemoryRateLimiter(),
            appUrl: APP_URL,
            nowUtc: NOW,
          },
        )
      ).status,
    ).toBe(400);
    expect(
      (
        await executeStartRegistrationDraftRoute(
          jsonReq("/api/v1/registrations/drafts", "POST", {
            eventId: EVENT_ID,
            eventModalityId: MODALITY_ID,
            totalCents: 0,
            status: "CONFIRMED",
          }),
          {
            actor: actorFor(),
            registrationRepository: repo,
            rateLimiter: createInMemoryRateLimiter(),
            appUrl: APP_URL,
            nowUtc: NOW,
          },
        )
      ).status,
    ).toBe(422);
    expect(
      (
        await executeStartRegistrationDraftRoute(
          jsonReq("/api/v1/registrations/drafts", "POST", {
            eventId: "bad",
            eventModalityId: "bad",
          }),
          {
            actor: actorFor(),
            registrationRepository: repo,
            rateLimiter: createInMemoryRateLimiter(),
            appUrl: APP_URL,
            nowUtc: NOW,
          },
        )
      ).status,
    ).toBe(422);

    const created = await executeStartRegistrationDraftRoute(
      jsonReq("/api/v1/registrations/drafts", "POST", {
        eventId: EVENT_ID,
        eventModalityId: MODALITY_ID,
      }),
      {
        actor: actorFor(),
        registrationRepository: repo,
        rateLimiter: createInMemoryRateLimiter(),
        appUrl: APP_URL,
        nowUtc: NOW,
      },
    );
    expect(created.status).toBe(200);
    expect(created.headers["Cache-Control"]).toBe("no-store");
    expect(created.headers.Vary).toBe("Cookie");
    expect(created.headers["x-correlation-id"]).toBe(CORRELATION_ID);
    RegistrationDetailResponseSchema.parse(created.body);

    const branches: Array<
      [Awaited<ReturnType<RegistrationRepository["startOrResumeDraft"]>>, number, string]
    > = [
      [{ kind: "resumed", detail: sampleDetail() }, 200, ""],
      [{ kind: "event_not_found" }, 404, "EVENT_NOT_FOUND"],
      [{ kind: "modality_not_found" }, 404, "MODALITY_NOT_FOUND"],
      [{ kind: "event_not_open" }, 409, "EVENT_NOT_OPEN_FOR_REGISTRATION"],
      [{ kind: "deadline_passed" }, 409, "REGISTRATION_DEADLINE_PASSED"],
      [{ kind: "capacity_exhausted" }, 409, "CAPACITY_EXHAUSTED"],
      [{ kind: "no_active_price_tier" }, 409, "NO_ACTIVE_PRICE_TIER"],
      [{ kind: "duplicate_active" }, 409, "DUPLICATE_ACTIVE_REGISTRATION"],
      [{ kind: "duplicate_draft" }, 409, "DUPLICATE_DRAFT_MODALITY"],
    ];
    for (const [res, status, code] of branches) {
      const r = await executeStartRegistrationDraftRoute(
        jsonReq("/api/v1/registrations/drafts", "POST", {
          eventId: EVENT_ID,
          eventModalityId: MODALITY_ID,
        }),
        {
          actor: actorFor(),
          registrationRepository: createRepoMock({ startOrResumeDraft: vi.fn(async () => res) }),
          rateLimiter: createInMemoryRateLimiter(),
          appUrl: APP_URL,
          nowUtc: NOW,
        },
      );
      expect(r.status).toBe(status);
      if (code) expect(OakErrorEnvelopeSchema.parse(r.body).code).toBe(code);
    }

    getDefaultRegistrationRateLimiter().reset();
    for (let i = 0; i < 20; i += 1) {
      expect(
        (
          await executeStartRegistrationDraftRoute(
            jsonReq("/api/v1/registrations/drafts", "POST", {
              eventId: EVENT_ID,
              eventModalityId: MODALITY_ID,
            }),
            { actor: actorFor(), registrationRepository: repo, appUrl: APP_URL, nowUtc: NOW },
          )
        ).status,
      ).toBe(200);
    }
    const limited = await executeStartRegistrationDraftRoute(
      jsonReq("/api/v1/registrations/drafts", "POST", "{bad"),
      { actor: actorFor(), registrationRepository: repo, appUrl: APP_URL, nowUtc: NOW },
    );
    expect(limited.status).toBe(429);
    expect(Number(limited.headers["Retry-After"])).toBeGreaterThanOrEqual(1);
  });

  it("handles GET /{id} and PATCH /{id}/modality including 400/403/404/410/429/500 sanitization", async () => {
    expect(
      (
        await executeGetRegistrationDetailRoute(getReq("/api/v1/registrations/bad"), "bad", {
          actor: actorFor(),
          registrationRepository: createRepoMock(),
          rateLimiter: createInMemoryRateLimiter(),
          nowUtc: NOW,
        })
      ).status,
    ).toBe(400);
    for (const [kind, status, code] of [
      ["not_found", 404, "REGISTRATION_NOT_FOUND"],
      ["forbidden", 403, "FORBIDDEN"],
      ["draft_expired", 410, "REGISTRATION_DRAFT_EXPIRED"],
    ] as const) {
      const r = await executeGetRegistrationDetailRoute(
        getReq(`/api/v1/registrations/${REG_ID}`),
        REG_ID,
        {
          actor: actorFor(),
          registrationRepository: createRepoMock({
            getRegistrationDetail: vi.fn(async () => ({ kind })),
          }),
          rateLimiter: createInMemoryRateLimiter(),
          nowUtc: NOW,
        },
      );
      expect(r.status).toBe(status);
      const env = OakErrorEnvelopeSchema.parse(r.body);
      expect(env.code).toBe(code);
      if (status === 410) expect(env.messageKey).toBe("oak.errors.registration.draftExpired");
    }
    const rl = createInMemoryRateLimiter();
    for (let i = 0; i < 60; i += 1) {
      expect(
        (
          await executeGetRegistrationDetailRoute(
            getReq(`/api/v1/registrations/${REG_ID}`),
            REG_ID,
            {
              actor: actorFor(),
              registrationRepository: createRepoMock(),
              rateLimiter: rl,
              nowUtc: NOW,
            },
          )
        ).status,
      ).toBe(200);
    }
    expect(
      (
        await executeGetRegistrationDetailRoute(getReq(`/api/v1/registrations/${REG_ID}`), REG_ID, {
          actor: actorFor(),
          registrationRepository: createRepoMock(),
          rateLimiter: rl,
          nowUtc: NOW,
        })
      ).status,
    ).toBe(429);

    expect(
      (
        await executeUpdateDraftModalityRoute(
          jsonReq(`/api/v1/registrations/${REG_ID}/modality`, "PATCH", {
            eventModalityId: MODALITY_2_ID,
            unitAmountCents: 0,
          }),
          REG_ID,
          {
            actor: actorFor(),
            registrationRepository: createRepoMock(),
            rateLimiter: createInMemoryRateLimiter(),
            appUrl: APP_URL,
            nowUtc: NOW,
          },
        )
      ).status,
    ).toBe(422);
    expect(
      (
        await executeUpdateDraftModalityRoute(
          jsonReq("/api/v1/registrations/bad/modality", "PATCH", {
            eventModalityId: MODALITY_2_ID,
          }),
          "bad",
          {
            actor: actorFor(),
            registrationRepository: createRepoMock(),
            rateLimiter: createInMemoryRateLimiter(),
            appUrl: APP_URL,
            nowUtc: NOW,
          },
        )
      ).status,
    ).toBe(400);
    expect(
      (
        await executeUpdateDraftModalityRoute(
          jsonReq(`/api/v1/registrations/${REG_ID}/modality`, "PATCH", "[]"),
          REG_ID,
          {
            actor: actorFor(),
            registrationRepository: createRepoMock(),
            rateLimiter: createInMemoryRateLimiter(),
            appUrl: APP_URL,
            nowUtc: NOW,
          },
        )
      ).status,
    ).toBe(400);
    expect(
      (
        await executeUpdateDraftModalityRoute(
          jsonReq(`/api/v1/registrations/${REG_ID}/modality`, "PATCH", { eventModalityId: "nope" }),
          REG_ID,
          {
            actor: actorFor(),
            registrationRepository: createRepoMock(),
            rateLimiter: createInMemoryRateLimiter(),
            appUrl: APP_URL,
            nowUtc: NOW,
          },
        )
      ).status,
    ).toBe(422);

    const sanitized500 = await executeUpdateDraftModalityRoute(
      jsonReq(`/api/v1/registrations/${REG_ID}/modality`, "PATCH", {
        eventModalityId: MODALITY_2_ID,
      }),
      REG_ID,
      {
        actor: actorFor(),
        registrationRepository: createRepoMock({
          updateDraftModality: vi.fn(async () => {
            throw new Error("FATAL: raw postgres secret host=10.0.0.1");
          }),
        }),
        rateLimiter: createInMemoryRateLimiter(),
        appUrl: APP_URL,
        nowUtc: NOW,
      },
    );
    expect(sanitized500.status).toBe(500);
    expect(JSON.stringify(sanitized500.body)).not.toContain("10.0.0.1");
    expect(OakErrorEnvelopeSchema.parse(sanitized500.body).code).toBe("INTERNAL_ERROR");
  });
});
