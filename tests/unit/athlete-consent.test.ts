import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  GET as routeGetConsents,
  POST as routePostConsent,
} from "@/app/api/v1/athlete/consents/route";
import {
  ATHLETE_RATE_LIMIT_POLICIES,
  buildConsentEvidenceContext,
  createPgAthleteRepository,
  executeListMyConsentsRoute,
  executeRecordMyConsentRoute,
  isStrictUtcTimestamp,
  listMyConsents,
  recordMyConsent,
  resetAthleteRateLimiterForTests,
  type AthleteRepository,
} from "@/modules/athlete";
import {
  buildAuthenticatedActorContext,
  createAnonymousActorContext,
  createInMemoryRateLimiter,
  type AuthenticatedActorContext,
} from "@/modules/identity";
import {
  ConsentListResponseSchema,
  ConsentRecordDtoSchema,
  type ConsentRecordDto,
} from "@/shared/contracts/athlete";
import { OakErrorEnvelopeSchema } from "@/shared/contracts/http-errors";
import type { DbExecutor, DbQueryResult, DbTransaction } from "@/shared/infrastructure/db";

const FIXED_NOW = new Date("2026-12-27T12:00:00.000Z");
const APP_URL = "http://localhost:3000";
const CORRELATION_ID = "c2000000-0000-4000-8000-000000000001";
const ATHLETE_ID = "20000000-0000-4000-8000-000000000001";
const ADMIN_ID = "20000000-0000-4000-8000-000000000008";
const REG_ID = "70000000-0000-4000-8000-000000000001";
const CONSENT_ID = "90000000-0000-4000-8000-000000000001";

const SAMPLE_CONSENT: ConsentRecordDto = {
  id: CONSENT_ID,
  userId: ATHLETE_ID,
  registrationId: REG_ID,
  purpose: "EVENT_COMMUNICATIONS",
  consentVersion: "v1.0-synthetic",
  granted: true,
  actedAtUtc: FIXED_NOW.toISOString(),
  evidenceContext: `consent:web:correlation=${CORRELATION_ID}`,
};

function createAthleteActor(): AuthenticatedActorContext {
  return buildAuthenticatedActorContext({
    userId: ATHLETE_ID,
    platformRole: "ATHLETE",
    mfaVerified: false,
    lastAuthAtUtc: FIXED_NOW.toISOString(),
    activeOrganizations: [],
    nowUtc: FIXED_NOW,
  });
}

function createAdminActor(): AuthenticatedActorContext {
  return buildAuthenticatedActorContext({
    userId: ADMIN_ID,
    platformRole: "ADMIN",
    mfaVerified: true,
    lastAuthAtUtc: FIXED_NOW.toISOString(),
    activeOrganizations: [],
    nowUtc: FIXED_NOW,
  });
}

function createMockRepo(overrides?: Partial<AthleteRepository>): AthleteRepository {
  return {
    getProfileByUserId: vi.fn(async () => null),
    upsertProfile: vi.fn(async () => {
      throw new Error("unused");
    }),
    listConsentsByUserId: vi.fn(async () => [SAMPLE_CONSENT]),
    insertConsent: vi.fn(async (input) => ({
      kind: "created" as const,
      record: {
        id: CONSENT_ID,
        userId: input.userId,
        registrationId: input.registrationId,
        purpose: input.purpose,
        consentVersion: input.consentVersion,
        granted: input.granted,
        actedAtUtc: input.actedAtUtc,
        evidenceContext: input.evidenceContext,
      },
    })),
    ...overrides,
  };
}

function createFakeDbExecutor(
  handler: (sql: string, params?: readonly unknown[]) => DbQueryResult<Record<string, unknown>>,
): DbExecutor {
  const tx: DbTransaction = {
    async query<T extends Record<string, unknown> = Record<string, unknown>>(
      sql: string,
      params?: readonly unknown[],
    ): Promise<DbQueryResult<T>> {
      return handler(sql, params) as DbQueryResult<T>;
    },
  };
  return {
    driver: "pg",
    async query<T extends Record<string, unknown> = Record<string, unknown>>(
      sql: string,
      params?: readonly unknown[],
    ): Promise<DbQueryResult<T>> {
      return tx.query<T>(sql, params);
    },
    async transaction<T>(fn: (transaction: DbTransaction) => Promise<T>): Promise<T> {
      return fn(tx);
    },
    async close(): Promise<void> {
      return undefined;
    },
  };
}

function createGetConsentsRequest(): Request {
  return new Request(`${APP_URL}/api/v1/athlete/consents`, {
    method: "GET",
    headers: { "x-correlation-id": CORRELATION_ID },
  });
}

function createPostConsentRequest(rawBody: string, extraHeaders?: Record<string, string>): Request {
  return new Request(`${APP_URL}/api/v1/athlete/consents`, {
    method: "POST",
    headers: {
      Origin: APP_URL,
      Host: "localhost:3000",
      "Sec-Fetch-Site": "same-origin",
      "Content-Type": "application/json",
      "x-correlation-id": CORRELATION_ID,
      "x-forwarded-for": "203.0.113.42",
      "user-agent": "SensitiveBrowserAgent/1.0",
      ...extraHeaders,
    },
    body: rawBody,
  });
}

beforeEach(() => {
  resetAthleteRateLimiterForTests();
  vi.restoreAllMocks();
});

describe("consent domain helpers", () => {
  it("validates strict UTC timestamps and builds PII-free evidenceContext", () => {
    expect(isStrictUtcTimestamp("2026-12-27T12:00:00Z")).toBe(true);
    expect(isStrictUtcTimestamp("2026-12-27T12:00:00.123Z")).toBe(true);
    expect(isStrictUtcTimestamp("2026-12-27T12:00:00+01:00")).toBe(false);
    expect(isStrictUtcTimestamp("2026-02-30T12:00:00Z")).toBe(false);
    expect(isStrictUtcTimestamp("invalid")).toBe(false);

    expect(buildConsentEvidenceContext(CORRELATION_ID.toUpperCase())).toBe(
      `consent:web:correlation=${CORRELATION_ID}`,
    );
    expect(() => buildConsentEvidenceContext("not-a-uuid")).toThrow("Invalid correlationId");
  });
});

describe("GET /api/v1/athlete/consents (UC-ATH-03)", () => {
  it("returns ordered consent list with no-store headers and enforces RBAC + rate limit", async () => {
    const repo = createMockRepo();
    const ok = await executeListMyConsentsRoute(createGetConsentsRequest(), {
      actor: createAthleteActor(),
      athleteRepository: repo,
      rateLimiter: createInMemoryRateLimiter(),
    });
    expect(ok.status).toBe(200);
    expect(ConsentListResponseSchema.parse(ok.body)).toEqual({ items: [SAMPLE_CONSENT] });
    expect(ok.headers["Cache-Control"]).toBe("no-store");
    expect(ok.headers.Vary).toBe("Cookie");
    expect(ok.headers["x-oak-correlation-id"]).toBe(CORRELATION_ID);
    expect(ok.headers["x-correlation-id"]).toBe(CORRELATION_ID);

    expect(
      (
        await executeListMyConsentsRoute(createGetConsentsRequest(), {
          actor: createAnonymousActorContext(),
          athleteRepository: repo,
          rateLimiter: createInMemoryRateLimiter(),
        })
      ).status,
    ).toBe(401);

    expect(
      (
        await executeListMyConsentsRoute(createGetConsentsRequest(), {
          actor: createAdminActor(),
          athleteRepository: repo,
          rateLimiter: createInMemoryRateLimiter(),
        })
      ).status,
    ).toBe(403);

    const limiter = createInMemoryRateLimiter();
    for (let i = 0; i < ATHLETE_RATE_LIMIT_POLICIES.READ.maxRequests; i += 1) {
      await listMyConsents({
        actor: createAthleteActor(),
        athleteRepository: repo,
        rateLimiter: limiter,
        correlationId: CORRELATION_ID,
      });
    }
    const blocked = await executeListMyConsentsRoute(createGetConsentsRequest(), {
      actor: createAthleteActor(),
      athleteRepository: repo,
      rateLimiter: limiter,
    });
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers["Retry-After"])).toBeGreaterThanOrEqual(1);
  });
});

describe("POST /api/v1/athlete/consents (UC-ATH-03)", () => {
  it("records grant and revocation (201) with server-controlled userId, actedAtUtc and PII-free evidenceContext", async () => {
    const logSpy = vi.spyOn(console, "info").mockImplementation(() => undefined);
    const repo = createMockRepo();

    for (const granted of [true, false]) {
      const res = await executeRecordMyConsentRoute(
        createPostConsentRequest(
          JSON.stringify({
            purpose: "EVENT_COMMUNICATIONS",
            consentVersion: "v2.0-synthetic",
            granted,
            registrationId: REG_ID.toUpperCase(),
          }),
        ),
        {
          actor: createAthleteActor(),
          athleteRepository: repo,
          rateLimiter: createInMemoryRateLimiter(),
          appUrl: APP_URL,
          appEnv: "test",
          nowUtc: FIXED_NOW,
        },
      );
      expect(res.status).toBe(201);
      const dto = ConsentRecordDtoSchema.parse(res.body);
      expect(dto.userId).toBe(ATHLETE_ID);
      expect(dto.registrationId).toBe(REG_ID);
      expect(dto.granted).toBe(granted);
      expect(dto.actedAtUtc).toBe(FIXED_NOW.toISOString());
      expect(dto.evidenceContext).toBe(`consent:web:correlation=${CORRELATION_ID}`);
      expect(dto.evidenceContext).not.toContain("203.0.113.42");
      expect(dto.evidenceContext).not.toContain("SensitiveBrowserAgent");
      expect(res.headers["Cache-Control"]).toBe("no-store");
    }

    expect(logSpy.mock.calls.flat().join(" ")).not.toContain("203.0.113.42");
    expect(logSpy.mock.calls.flat().join(" ")).not.toContain("SensitiveBrowserAgent");
  });

  it("enforces CSRF, RBAC, athlete-write-20rpm, validation, 403 RLS mapping and repo edge cases", async () => {
    const repo = createMockRepo();
    expect(
      (
        await executeRecordMyConsentRoute(
          createPostConsentRequest(
            JSON.stringify({
              purpose: "ACCOUNT_PRIVACY_POLICY",
              consentVersion: "v1.0",
              granted: true,
            }),
            { Origin: "https://evil.example", "Sec-Fetch-Site": "cross-site" },
          ),
          {
            actor: createAthleteActor(),
            athleteRepository: repo,
            rateLimiter: createInMemoryRateLimiter(),
            appUrl: APP_URL,
            appEnv: "test",
          },
        )
      ).status,
    ).toBe(403);

    expect(
      (
        await executeRecordMyConsentRoute(
          createPostConsentRequest(
            JSON.stringify({
              purpose: "ACCOUNT_PRIVACY_POLICY",
              consentVersion: "v1.0",
              granted: true,
            }),
          ),
          {
            actor: createAnonymousActorContext(),
            athleteRepository: repo,
            rateLimiter: createInMemoryRateLimiter(),
            appUrl: APP_URL,
            appEnv: "test",
          },
        )
      ).status,
    ).toBe(401);

    expect(
      (
        await executeRecordMyConsentRoute(
          createPostConsentRequest(
            JSON.stringify({
              purpose: "ACCOUNT_PRIVACY_POLICY",
              consentVersion: "v1.0",
              granted: true,
            }),
          ),
          {
            actor: createAdminActor(),
            athleteRepository: repo,
            rateLimiter: createInMemoryRateLimiter(),
            appUrl: APP_URL,
            appEnv: "test",
          },
        )
      ).status,
    ).toBe(403);

    const limiter = createInMemoryRateLimiter();
    for (let i = 0; i < ATHLETE_RATE_LIMIT_POLICIES.WRITE.maxRequests; i += 1) {
      await recordMyConsent(
        { purpose: "ACCOUNT_PRIVACY_POLICY", consentVersion: "v1.0", granted: true },
        {
          actor: createAthleteActor(),
          athleteRepository: repo,
          rateLimiter: limiter,
          correlationId: CORRELATION_ID,
          nowUtc: FIXED_NOW,
        },
      );
    }
    const blocked = await executeRecordMyConsentRoute(
      createPostConsentRequest(
        JSON.stringify({
          purpose: "ACCOUNT_PRIVACY_POLICY",
          consentVersion: "v1.0",
          granted: true,
        }),
      ),
      {
        actor: createAthleteActor(),
        athleteRepository: repo,
        rateLimiter: limiter,
        appUrl: APP_URL,
        appEnv: "test",
        nowUtc: FIXED_NOW,
      },
    );
    expect(blocked.status).toBe(429);

    for (const badBody of ["", "{bad", "[]", "null"]) {
      expect(
        (
          await executeRecordMyConsentRoute(createPostConsentRequest(badBody), {
            actor: createAthleteActor(),
            athleteRepository: repo,
            rateLimiter: createInMemoryRateLimiter(),
            appUrl: APP_URL,
            appEnv: "test",
            nowUtc: FIXED_NOW,
          })
        ).status,
      ).toBe(400);
    }

    const validationRes = await executeRecordMyConsentRoute(
      createPostConsentRequest(
        JSON.stringify({
          purpose: "UNKNOWN_PURPOSE",
          consentVersion: "x",
          granted: "yes",
          registrationId: "not-a-uuid",
          userId: ATHLETE_ID,
          evidenceContext: "spoofed",
        }),
      ),
      {
        actor: createAthleteActor(),
        athleteRepository: repo,
        rateLimiter: createInMemoryRateLimiter(),
        appUrl: APP_URL,
        appEnv: "test",
        nowUtc: FIXED_NOW,
      },
    );
    expect(validationRes.status).toBe(422);
    expect(
      OakErrorEnvelopeSchema.parse(validationRes.body).fieldErrors?.map((i) => i.field),
    ).toEqual(
      expect.arrayContaining([
        "purpose",
        "consentVersion",
        "granted",
        "registrationId",
        "userId",
        "evidenceContext",
      ]),
    );

    const forbiddenRepo = createMockRepo({
      insertConsent: vi.fn(async () => ({ kind: "forbidden_registration" as const })),
    });
    const forbiddenRes = await executeRecordMyConsentRoute(
      createPostConsentRequest(
        JSON.stringify({
          purpose: "EVENT_REGULATION_ACCEPTANCE",
          consentVersion: "v1.0-synthetic",
          granted: true,
          registrationId: REG_ID,
        }),
      ),
      {
        actor: createAthleteActor(),
        athleteRepository: forbiddenRepo,
        rateLimiter: createInMemoryRateLimiter(),
        appUrl: APP_URL,
        appEnv: "test",
        nowUtc: FIXED_NOW,
      },
    );
    expect(forbiddenRes.status).toBe(403);

    const dbWithDateAndNulls = createFakeDbExecutor((sql) => {
      if (sql.includes("FROM public.consent_records")) {
        return {
          rows: [
            {
              id: CONSENT_ID,
              user_id: ATHLETE_ID,
              registration_id: null,
              purpose: "ACCOUNT_PRIVACY_POLICY",
              consent_version: "v1.0",
              granted: true,
              acted_at_utc: FIXED_NOW,
              evidence_context: null,
            },
          ],
          rowCount: 1,
        };
      }
      return { rows: [], rowCount: 0 };
    });
    const list =
      await createPgAthleteRepository(dbWithDateAndNulls).listConsentsByUserId(ATHLETE_ID);
    expect(list[0]?.actedAtUtc).toBe(FIXED_NOW.toISOString());
    expect(list[0]?.evidenceContext).toBe("");

    const emptyInsertDb = createFakeDbExecutor(() => ({ rows: [], rowCount: 0 }));
    await expect(
      createPgAthleteRepository(emptyInsertDb).insertConsent({
        userId: ATHLETE_ID,
        registrationId: null,
        purpose: "ACCOUNT_PRIVACY_POLICY",
        consentVersion: "v1.0",
        granted: true,
        actedAtUtc: FIXED_NOW.toISOString(),
        evidenceContext: `consent:web:correlation=${CORRELATION_ID}`,
        correlationId: CORRELATION_ID,
      }),
    ).rejects.toThrow("no row");

    const wrapped42501Db = createFakeDbExecutor((sql) => {
      if (sql.includes("INSERT INTO public.consent_records")) {
        throw new Error("wrapped", { cause: { code: "42501" } });
      }
      return { rows: [], rowCount: 0 };
    });
    expect(
      await createPgAthleteRepository(wrapped42501Db).insertConsent({
        userId: ATHLETE_ID,
        registrationId: REG_ID,
        purpose: "EVENT_COMMUNICATIONS",
        consentVersion: "v1.0",
        granted: true,
        actedAtUtc: FIXED_NOW.toISOString(),
        evidenceContext: `consent:web:correlation=${CORRELATION_ID}`,
        correlationId: CORRELATION_ID,
      }),
    ).toEqual({ kind: "forbidden_registration" });

    const invalidDateDb = createFakeDbExecutor((sql) => {
      if (sql.includes("FROM public.consent_records")) {
        return {
          rows: [
            {
              id: CONSENT_ID,
              user_id: ATHLETE_ID,
              registration_id: null,
              purpose: "ACCOUNT_PRIVACY_POLICY",
              consent_version: "v1.0",
              granted: true,
              acted_at_utc: "not-a-timestamp",
              evidence_context: "ctx",
            },
          ],
          rowCount: 1,
        };
      }
      return { rows: [], rowCount: 0 };
    });
    await expect(
      createPgAthleteRepository(invalidDateDb).listConsentsByUserId(ATHLETE_ID),
    ).rejects.toThrow("Invalid UTC timestamp");

    const happyInsertDb = createFakeDbExecutor((sql) => {
      if (sql.includes("INSERT INTO public.consent_records")) {
        return {
          rows: [
            {
              id: CONSENT_ID,
              user_id: ATHLETE_ID,
              registration_id: REG_ID,
              purpose: "EVENT_COMMUNICATIONS",
              consent_version: "v1.0",
              granted: true,
              acted_at_utc: FIXED_NOW.toISOString(),
              evidence_context: `consent:web:correlation=${CORRELATION_ID}`,
            },
          ],
          rowCount: 1,
        };
      }
      return { rows: [], rowCount: 1 };
    });
    expect(
      await createPgAthleteRepository(happyInsertDb).insertConsent({
        userId: ATHLETE_ID,
        registrationId: REG_ID,
        purpose: "EVENT_COMMUNICATIONS",
        consentVersion: "v1.0",
        granted: true,
        actedAtUtc: FIXED_NOW.toISOString(),
        evidenceContext: `consent:web:correlation=${CORRELATION_ID}`,
        correlationId: CORRELATION_ID,
      }),
    ).toMatchObject({ kind: "created" });

    const direct42501Db = createFakeDbExecutor((sql) => {
      if (sql.includes("INSERT INTO public.consent_records")) {
        const err = Object.assign(new Error("rls denied"), { code: "42501" });
        throw err;
      }
      return { rows: [], rowCount: 0 };
    });
    expect(
      await createPgAthleteRepository(direct42501Db).insertConsent({
        userId: ATHLETE_ID,
        registrationId: REG_ID,
        purpose: "EVENT_COMMUNICATIONS",
        consentVersion: "v1.0",
        granted: true,
        actedAtUtc: FIXED_NOW.toISOString(),
        evidenceContext: `consent:web:correlation=${CORRELATION_ID}`,
        correlationId: CORRELATION_ID,
      }),
    ).toEqual({ kind: "forbidden_registration" });

    const otherPgErrDb = createFakeDbExecutor((sql) => {
      if (sql.includes("INSERT INTO public.consent_records")) {
        throw Object.assign(new Error("conn reset"), { cause: { code: 500 } });
      }
      return { rows: [], rowCount: 0 };
    });
    await expect(
      createPgAthleteRepository(otherPgErrDb).insertConsent({
        userId: ATHLETE_ID,
        registrationId: null,
        purpose: "ACCOUNT_PRIVACY_POLICY",
        consentVersion: "v1.0",
        granted: true,
        actedAtUtc: FIXED_NOW.toISOString(),
        evidenceContext: `consent:web:correlation=${CORRELATION_ID}`,
        correlationId: CORRELATION_ID,
      }),
    ).rejects.toThrow("conn reset");

    const nonObjectErrDb = createFakeDbExecutor((sql) => {
      if (sql.includes("INSERT INTO public.consent_records")) {
        throw "raw-string-error";
      }
      return { rows: [], rowCount: 0 };
    });
    await expect(
      createPgAthleteRepository(nonObjectErrDb).insertConsent({
        userId: ATHLETE_ID,
        registrationId: null,
        purpose: "ACCOUNT_PRIVACY_POLICY",
        consentVersion: "v1.0",
        granted: true,
        actedAtUtc: FIXED_NOW.toISOString(),
        evidenceContext: `consent:web:correlation=${CORRELATION_ID}`,
        correlationId: CORRELATION_ID,
      }),
    ).rejects.toBe("raw-string-error");
  });

  it("handles anonymous request through Next.js route handler smoke check", async () => {
    const prevUrl = process.env.NEXT_PUBLIC_APP_URL;
    const prevSbUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const prevSbKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    process.env.NEXT_PUBLIC_APP_URL = APP_URL;
    process.env.NEXT_PUBLIC_SUPABASE_URL = "http://127.0.0.1:54321";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "synthetic-anon-key";
    try {
      const getRes = await routeGetConsents(createGetConsentsRequest());
      expect(getRes.status).toBe(401);
      expect(getRes.headers.get("Cache-Control")).toBe("no-store");
      const postRes = await routePostConsent(
        createPostConsentRequest(
          JSON.stringify({
            purpose: "ACCOUNT_PRIVACY_POLICY",
            consentVersion: "v1.0",
            granted: true,
          }),
          { Origin: "https://evil.example", "Sec-Fetch-Site": "cross-site" },
        ),
      );
      expect(postRes.status).toBe(403);
    } finally {
      process.env.NEXT_PUBLIC_APP_URL = prevUrl;
      process.env.NEXT_PUBLIC_SUPABASE_URL = prevSbUrl;
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = prevSbKey;
    }
  });
});
