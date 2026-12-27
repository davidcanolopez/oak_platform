import fs from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET as routeGetProfile, PUT as routePutProfile } from "@/app/api/v1/athlete/profile/route";
import {
  athleteForbiddenError,
  athleteMalformedRequestError,
  athletePolicyLockedByD109Error,
  athleteProfileNotFoundError,
  athleteRateLimitExceededError,
  athleteValidationError,
  ATHLETE_RATE_LIMIT_POLICIES,
  createPgAthleteRepository,
  D1_09_BLOCKED_PROFILE_KEYS,
  D1_09_LOCK_STATUS,
  dedupeDisciplines,
  executeGetMyProfileRoute,
  executeUpdateMyProfileRoute,
  findBlockedD109Keys,
  formatPgDateToIso,
  getDefaultAthleteRateLimiter,
  getMyProfile,
  hasControlOrHtmlChars,
  isAtLeastAgeUtc,
  isFutureCalendarDateUtc,
  isPlainJsonObject,
  isValidIsoCalendarDate,
  isValidMadridMunicipality,
  MADRID_MUNICIPALITIES_NORMALIZED,
  normalizeAthleteText,
  resetAthleteRateLimiterForTests,
  updateMyProfile,
  type AthleteRepository,
} from "@/modules/athlete";
import {
  buildAuthenticatedActorContext,
  createAnonymousActorContext,
  createInMemoryRateLimiter,
  type AuthenticatedActorContext,
} from "@/modules/identity";
import {
  AthleteProfileResponseSchema,
  type AthleteProfileResponse,
} from "@/shared/contracts/athlete";
import { OakErrorEnvelopeSchema } from "@/shared/contracts/http-errors";
import type { DbExecutor, DbQueryResult, DbTransaction } from "@/shared/infrastructure/db";

const FIXED_NOW = new Date("2026-12-27T12:00:00.000Z");
const APP_URL = "http://localhost:3000";
const CORRELATION_ID = "c1000000-0000-4000-8000-000000000001";
const ATHLETE_ID = "20000000-0000-4000-8000-000000000001";
const ORG_OWNER_ID = "20000000-0000-4000-8000-000000000003";
const ADMIN_ID = "20000000-0000-4000-8000-000000000008";

const SYNTHETIC_PROFILE: AthleteProfileResponse = {
  userId: ATHLETE_ID,
  fullName: "Sofía Molina (Demo)",
  birthDate: "1992-04-15",
  phone: "+34600000101",
  municipality: "Buitrago del Lozoya",
  emergencyContactName: "Carlos Molina (Demo)",
  emergencyContactPhone: "+34600000102",
  preferredDisciplines: ["trail", "running"],
  preferredLevel: "MEDIO",
  documentType: null,
  documentNumber: null,
  d109LockStatus: D1_09_LOCK_STATUS,
};

function createAthleteActor(userId: string = ATHLETE_ID): AuthenticatedActorContext {
  return buildAuthenticatedActorContext({
    userId,
    platformRole: "ATHLETE",
    mfaVerified: false,
    lastAuthAtUtc: FIXED_NOW.toISOString(),
    activeOrganizations: [],
    nowUtc: FIXED_NOW,
  });
}

function createOrgActor(
  orgRole: "ORG_OWNER" | "ORG_MANAGER" | "ORG_VIEWER",
): AuthenticatedActorContext {
  return buildAuthenticatedActorContext({
    userId: ORG_OWNER_ID,
    platformRole: "ATHLETE",
    mfaVerified: false,
    lastAuthAtUtc: FIXED_NOW.toISOString(),
    activeOrganizations: [
      {
        organizationId: "10000000-0000-4000-8000-000000000001",
        slug: "club-senderos-del-lozoya",
        displayName: "Club Demo",
        orgRole,
      },
    ],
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

function createMockAthleteRepo(overrides?: Partial<AthleteRepository>): AthleteRepository {
  return {
    getProfileByUserId: vi.fn(async () => SYNTHETIC_PROFILE),
    upsertProfile: vi.fn(async (input) => ({
      userId: input.userId,
      fullName: input.profile.fullName,
      birthDate: input.profile.birthDate,
      phone: input.profile.phone,
      municipality: input.profile.municipality,
      emergencyContactName: input.profile.emergencyContactName,
      emergencyContactPhone: input.profile.emergencyContactPhone,
      preferredDisciplines: [...input.profile.preferredDisciplines],
      preferredLevel: input.profile.preferredLevel,
      documentType: null,
      documentNumber: null,
      d109LockStatus: D1_09_LOCK_STATUS,
    })),
    listConsentsByUserId: vi.fn(async () => []),
    insertConsent: vi.fn(async () => ({ kind: "forbidden_registration" as const })),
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

function createSameOriginPutRequest(
  rawBody: string,
  extraHeaders?: Record<string, string>,
): Request {
  return new Request(`${APP_URL}/api/v1/athlete/profile`, {
    method: "PUT",
    headers: {
      Origin: APP_URL,
      Host: "localhost:3000",
      "Sec-Fetch-Site": "same-origin",
      "Content-Type": "application/json",
      "x-correlation-id": CORRELATION_ID,
      ...extraHeaders,
    },
    body: rawBody,
  });
}

function createGetProfileRequest(extraHeaders?: Record<string, string>): Request {
  return new Request(`${APP_URL}/api/v1/athlete/profile`, {
    method: "GET",
    headers: { "x-correlation-id": CORRELATION_ID, ...extraHeaders },
  });
}

function walkTsFiles(dir: string, acc: string[]): void {
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- Static test scan scoped to repository src/modules/athlete and src/app/api/v1/athlete.
  if (!fs.existsSync(dir)) return;
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- Static test scan scoped to repository src/modules/athlete and src/app/api/v1/athlete.
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) walkTsFiles(fullPath, acc);
    else if (entry.isFile() && /\.(ts|tsx)$/.test(entry.name)) acc.push(fullPath);
  }
}

beforeEach(() => {
  resetAthleteRateLimiterForTests();
  vi.restoreAllMocks();
});

describe("athlete module DAG and OpenAPI allowlist parity", () => {
  it("matches MadridMunicipality x-oak-allowlist-normalized 1:1 with oak-api.v1.json (55 entries)", () => {
    const openApiPath = path.resolve(process.cwd(), "docs/architecture/contracts/oak-api.v1.json");
    const openApi = JSON.parse(fs.readFileSync(openApiPath, "utf8")) as {
      components: {
        schemas: {
          MadridMunicipality: {
            "x-oak-allowlist-count": number;
            "x-oak-allowlist-normalized": string[];
          };
        };
      };
    };
    const specList = openApi.components.schemas.MadridMunicipality["x-oak-allowlist-normalized"];
    expect(openApi.components.schemas.MadridMunicipality["x-oak-allowlist-count"]).toBe(55);
    expect(MADRID_MUNICIPALITIES_NORMALIZED).toHaveLength(55);
    expect([...MADRID_MUNICIPALITIES_NORMALIZED]).toEqual(specList);
  });

  it("never imports @/modules/catalog or the privileged bypass helper", () => {
    const files: string[] = [];
    walkTsFiles(path.resolve(process.cwd(), "src/modules/athlete"), files);
    walkTsFiles(path.resolve(process.cwd(), "src/app/api/v1/athlete"), files);
    expect(files.length).toBeGreaterThan(0);
    const forbiddenAdminFile = ["admin", "client"].join("-");
    const forbiddenBypassFn = ["withSystem", "BypassTx"].join("");
    for (const filePath of files) {
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- Static test scan over paths produced by walkTsFiles inside repo root.
      const content = fs.readFileSync(filePath, "utf8");
      expect(content).not.toMatch(/@\/modules\/catalog/);
      expect(content).not.toContain(forbiddenAdminFile);
      expect(content).not.toContain(forbiddenBypassFn);
    }
  });
});

describe("athlete domain helpers and error factories", () => {
  it("validates municipalities, control chars, plain objects and D1-09 blocked keys", () => {
    expect(normalizeAthleteText("  Alcalá de Henares ")).toBe("alcala de henares");
    expect(isValidMadridMunicipality("Alcalá de Henares")).toBe(true);
    expect(isValidMadridMunicipality("Rivas-Vaciamadrid")).toBe(true);
    expect(isValidMadridMunicipality("Barcelona")).toBe(false);
    expect(isValidMadridMunicipality("ab")).toBe(false);

    expect(hasControlOrHtmlChars("Nombre válido")).toBe(false);
    expect(hasControlOrHtmlChars("<script>")).toBe(true);
    expect(hasControlOrHtmlChars("linea\nmal")).toBe(true);
    expect(hasControlOrHtmlChars("del\x7fchar")).toBe(true);

    expect(isPlainJsonObject({ ok: true })).toBe(true);
    expect(isPlainJsonObject(null)).toBe(false);
    expect(isPlainJsonObject([])).toBe(false);
    expect(isPlainJsonObject("str")).toBe(false);

    expect(D1_09_BLOCKED_PROFILE_KEYS).toHaveLength(13);
    for (const key of D1_09_BLOCKED_PROFILE_KEYS) {
      expect(findBlockedD109Keys({ [key]: null })).toEqual([key]);
      expect(findBlockedD109Keys({ [key]: "" })).toEqual([key]);
      expect(findBlockedD109Keys({ [key]: undefined })).toEqual([key]);
    }
    expect(findBlockedD109Keys({ fullName: "Sofía Molina (Demo)" })).toEqual([]);
  });

  it("validates ISO calendar dates, future dates, 18th birthday UTC, dedupe and PG dates", () => {
    expect(isValidIsoCalendarDate("2024-02-29")).toBe(true);
    expect(isValidIsoCalendarDate("2026-02-29")).toBe(false);
    expect(isValidIsoCalendarDate("2026-13-01")).toBe(false);
    expect(isValidIsoCalendarDate("0999-05-01")).toBe(false);
    expect(isValidIsoCalendarDate("1990-05-01T00:00:00Z")).toBe(false);

    expect(isFutureCalendarDateUtc("2026-12-28", FIXED_NOW)).toBe(true);
    expect(isFutureCalendarDateUtc("2026-12-27", FIXED_NOW)).toBe(false);
    expect(isFutureCalendarDateUtc("invalid", FIXED_NOW)).toBe(false);

    expect(isAtLeastAgeUtc("2008-12-27", FIXED_NOW)).toBe(true);
    expect(isAtLeastAgeUtc("2008-12-28", FIXED_NOW)).toBe(false);
    expect(isAtLeastAgeUtc("2008-12-26", FIXED_NOW)).toBe(true);
    expect(isAtLeastAgeUtc("2009-01-01", FIXED_NOW)).toBe(false);
    expect(isAtLeastAgeUtc("2008-02-29", new Date("2026-02-28T23:59:59.000Z"))).toBe(false);
    expect(isAtLeastAgeUtc("2008-02-29", new Date("2026-03-01T00:00:00.000Z"))).toBe(true);
    expect(isAtLeastAgeUtc("2026-02-29", FIXED_NOW)).toBe(false);

    expect(dedupeDisciplines(["trail", "trail"])).toEqual(["trail"]);
    expect(dedupeDisciplines(["running", "trail"])).toEqual(["running", "trail"]);
    expect(formatPgDateToIso(null)).toBeNull();
    expect(formatPgDateToIso(undefined)).toBeNull();
    expect(formatPgDateToIso(new Date("1992-04-15T00:00:00.000Z"))).toBe("1992-04-15");
    expect(formatPgDateToIso(new Date("invalid"))).toBeNull();
    expect(formatPgDateToIso("1992-04-15")).toBe("1992-04-15");
    expect(formatPgDateToIso("not-a-date")).toBeNull();

    expect(athleteMalformedRequestError().httpStatus).toBe(400);
    expect(athleteProfileNotFoundError().code).toBe("PROFILE_NOT_FOUND");
    expect(athleteForbiddenError().httpStatus).toBe(403);
    expect(athletePolicyLockedByD109Error([]).code).toBe("POLICY_LOCKED_BY_D1_09");
    expect(athleteValidationError([]).httpStatus).toBe(422);
    expect(athleteRateLimitExceededError(0.2).retryAfterSeconds).toBe(1);
    expect(getDefaultAthleteRateLimiter()).toBeDefined();
  });
});

describe("GET /api/v1/athlete/profile (UC-ATH-01)", () => {
  it("allows ATHLETE/ORG_*, denies ANONYMOUS/ADMIN, returns 404 when missing, and logs zero PII", async () => {
    const logSpy = vi.spyOn(console, "info").mockImplementation(() => undefined);
    const repo = createMockAthleteRepo();

    for (const actor of [
      createAthleteActor(),
      createOrgActor("ORG_OWNER"),
      createOrgActor("ORG_MANAGER"),
      createOrgActor("ORG_VIEWER"),
    ]) {
      const result = await executeGetMyProfileRoute(createGetProfileRequest(), {
        actor,
        athleteRepository: repo,
        rateLimiter: createInMemoryRateLimiter(),
      });
      expect(result.status).toBe(200);
      expect(AthleteProfileResponseSchema.parse(result.body)).toEqual(SYNTHETIC_PROFILE);
      expect(result.headers["Cache-Control"]).toBe("no-store");
      expect(result.headers.Vary).toBe("Cookie");
      expect(result.headers["x-oak-correlation-id"]).toBe(CORRELATION_ID);
      expect(result.headers["x-correlation-id"]).toBe(CORRELATION_ID);
    }

    const combinedLogs = logSpy.mock.calls.flat().join(" ");
    expect(combinedLogs).not.toContain(SYNTHETIC_PROFILE.fullName);
    expect(combinedLogs).not.toContain(SYNTHETIC_PROFILE.phone ?? "never");

    const anon = await executeGetMyProfileRoute(createGetProfileRequest(), {
      actor: createAnonymousActorContext(),
      athleteRepository: repo,
      rateLimiter: createInMemoryRateLimiter(),
    });
    expect(anon.status).toBe(401);

    const admin = await executeGetMyProfileRoute(createGetProfileRequest(), {
      actor: createAdminActor(),
      athleteRepository: repo,
      rateLimiter: createInMemoryRateLimiter(),
    });
    expect(admin.status).toBe(403);
    expect(repo.getProfileByUserId).toHaveBeenCalledTimes(4);

    const missingRepo = createMockAthleteRepo({ getProfileByUserId: vi.fn(async () => null) });
    const missing = await executeGetMyProfileRoute(createGetProfileRequest(), {
      actor: createAthleteActor(),
      athleteRepository: missingRepo,
      rateLimiter: createInMemoryRateLimiter(),
    });
    expect(missing.status).toBe(404);
    expect(OakErrorEnvelopeSchema.parse(missing.body).code).toBe("PROFILE_NOT_FOUND");
  });

  it("enforces athlete-read-60rpm, maps 500 safely and passes route handler smoke check", async () => {
    const repo = createMockAthleteRepo();
    const limiter = createInMemoryRateLimiter();
    for (let i = 0; i < ATHLETE_RATE_LIMIT_POLICIES.READ.maxRequests; i += 1) {
      expect(
        (
          await executeGetMyProfileRoute(createGetProfileRequest(), {
            actor: createAthleteActor(),
            athleteRepository: repo,
            rateLimiter: limiter,
          })
        ).status,
      ).toBe(200);
    }
    const blocked = await executeGetMyProfileRoute(createGetProfileRequest(), {
      actor: createAthleteActor(),
      athleteRepository: repo,
      rateLimiter: limiter,
    });
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers["Retry-After"])).toBeGreaterThanOrEqual(1);

    await expect(
      getMyProfile({
        actor: createAthleteActor(),
        athleteRepository: repo,
        rateLimiter: limiter,
        correlationId: CORRELATION_ID,
      }),
    ).rejects.toMatchObject({ httpStatus: 429, code: "TOO_MANY_REQUESTS" });

    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const failingRepo = createMockAthleteRepo({
      getProfileByUserId: vi.fn(async () => {
        throw new Error("DB error secret-name@real.test");
      }),
    });
    const internal = await executeGetMyProfileRoute(createGetProfileRequest(), {
      actor: createAthleteActor(),
      athleteRepository: failingRepo,
      rateLimiter: createInMemoryRateLimiter(),
    });
    expect(internal.status).toBe(500);
    expect(OakErrorEnvelopeSchema.parse(internal.body).code).toBe("INTERNAL_ERROR");
    expect(errorSpy.mock.calls.flat().join(" ")).not.toContain("secret-name@real.test");

    const prevUrl = process.env.NEXT_PUBLIC_APP_URL;
    const prevSbUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const prevSbKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    process.env.NEXT_PUBLIC_APP_URL = APP_URL;
    process.env.NEXT_PUBLIC_SUPABASE_URL = "http://127.0.0.1:54321";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "synthetic-anon-key";
    try {
      const getRes = await routeGetProfile(createGetProfileRequest());
      expect(getRes.status).toBe(401);
      expect(getRes.headers.get("Cache-Control")).toBe("no-store");
      const putRes = await routePutProfile(
        createSameOriginPutRequest(JSON.stringify({ fullName: "Sofía Molina" }), {
          Origin: "https://evil.example",
          "Sec-Fetch-Site": "cross-site",
        }),
      );
      expect(putRes.status).toBe(403);
    } finally {
      process.env.NEXT_PUBLIC_APP_URL = prevUrl;
      process.env.NEXT_PUBLIC_SUPABASE_URL = prevSbUrl;
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = prevSbKey;
    }
  });
});

describe("PUT /api/v1/athlete/profile (UC-ATH-02)", () => {
  it("enforces CSRF, RBAC, athlete-write-20rpm and 400 MALFORMED_REQUEST", async () => {
    const repo = createMockAthleteRepo();
    expect(
      (
        await executeUpdateMyProfileRoute(
          createSameOriginPutRequest(JSON.stringify({ fullName: "Sofía Molina" }), {
            Origin: "https://attacker.example",
            "Sec-Fetch-Site": "cross-site",
          }),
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
        await executeUpdateMyProfileRoute(
          createSameOriginPutRequest(JSON.stringify({ fullName: "Sofía Molina" })),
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
        await executeUpdateMyProfileRoute(
          createSameOriginPutRequest(JSON.stringify({ fullName: "Sofía Molina" })),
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
      expect(
        (
          await executeUpdateMyProfileRoute(
            createSameOriginPutRequest(JSON.stringify({ fullName: "Sofía Molina (Demo)" })),
            {
              actor: createAthleteActor(),
              athleteRepository: repo,
              rateLimiter: limiter,
              appUrl: APP_URL,
              appEnv: "test",
              nowUtc: FIXED_NOW,
            },
          )
        ).status,
      ).toBe(200);
    }
    const blocked = await executeUpdateMyProfileRoute(createSameOriginPutRequest("{invalid json"), {
      actor: createAthleteActor(),
      athleteRepository: repo,
      rateLimiter: limiter,
      appUrl: APP_URL,
      appEnv: "test",
      nowUtc: FIXED_NOW,
    });
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers["Retry-After"])).toBeGreaterThanOrEqual(1);

    await expect(
      updateMyProfile(
        { fullName: "Sofía Molina (Demo)" },
        {
          actor: createAthleteActor(),
          athleteRepository: repo,
          rateLimiter: limiter,
          correlationId: CORRELATION_ID,
          nowUtc: FIXED_NOW,
        },
      ),
    ).rejects.toMatchObject({ httpStatus: 429 });

    for (const rawBody of ["", "   ", "{bad", "[]", "null", '"string"']) {
      const res = await executeUpdateMyProfileRoute(createSameOriginPutRequest(rawBody), {
        actor: createAthleteActor(),
        athleteRepository: repo,
        rateLimiter: createInMemoryRateLimiter(),
        appUrl: APP_URL,
        appEnv: "test",
        nowUtc: FIXED_NOW,
      });
      expect(res.status).toBe(400);
    }

    const unreadableRequest = createSameOriginPutRequest("{}");
    vi.spyOn(unreadableRequest, "text").mockRejectedValueOnce(new Error("stream aborted"));
    expect(
      (
        await executeUpdateMyProfileRoute(unreadableRequest, {
          actor: createAthleteActor(),
          athleteRepository: repo,
          rateLimiter: createInMemoryRateLimiter(),
          appUrl: APP_URL,
          appEnv: "test",
          nowUtc: FIXED_NOW,
        })
      ).status,
    ).toBe(400);
  });

  it("rejects ALL 13 D1-09 blocked keys (null/empty/value) and validates birthDate & profile fields", async () => {
    const repo = createMockAthleteRepo();
    for (const blockedKey of D1_09_BLOCKED_PROFILE_KEYS) {
      for (const value of ["sensitive", null, ""]) {
        const res = await executeUpdateMyProfileRoute(
          createSameOriginPutRequest(
            JSON.stringify({
              fullName: "Sofía Molina (Demo)",
              [blockedKey]: value,
              unrelatedUnknown: true,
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
        expect(res.status).toBe(422);
        const envelope = OakErrorEnvelopeSchema.parse(res.body);
        expect(envelope.code).toBe("POLICY_LOCKED_BY_D1_09");
        expect(envelope.fieldErrors?.[0]?.field).toBe(blockedKey);
      }
    }

    expect(
      (
        await executeUpdateMyProfileRoute(
          createSameOriginPutRequest(
            JSON.stringify({ fullName: "Sofía Molina (Demo)", birthDate: "2008-12-27" }),
          ),
          {
            actor: createAthleteActor(),
            athleteRepository: repo,
            rateLimiter: createInMemoryRateLimiter(),
            appUrl: APP_URL,
            appEnv: "test",
            nowUtc: FIXED_NOW,
          },
        )
      ).status,
    ).toBe(200);

    const minor = await executeUpdateMyProfileRoute(
      createSameOriginPutRequest(
        JSON.stringify({ fullName: "Sofía Molina (Demo)", birthDate: "2008-12-28" }),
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
    expect(minor.status).toBe(422);
    expect(OakErrorEnvelopeSchema.parse(minor.body).code).toBe("POLICY_LOCKED_BY_D1_09");

    const future = await executeUpdateMyProfileRoute(
      createSameOriginPutRequest(
        JSON.stringify({ fullName: "Sofía Molina (Demo)", birthDate: "2026-12-28" }),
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
    expect(future.status).toBe(422);
    expect(OakErrorEnvelopeSchema.parse(future.body).fieldErrors?.[0]?.code).toBe(
      "FUTURE_BIRTH_DATE",
    );

    const defaults = await executeUpdateMyProfileRoute(
      createSameOriginPutRequest(
        JSON.stringify({
          fullName: "  Sofía Molina (Demo)  ",
          emergencyContactName: "   ",
          emergencyContactPhone: "",
        }),
      ),
      {
        actor: createOrgActor("ORG_MANAGER"),
        athleteRepository: repo,
        rateLimiter: createInMemoryRateLimiter(),
        appUrl: APP_URL,
        appEnv: "test",
        nowUtc: FIXED_NOW,
      },
    );
    expect(defaults.status).toBe(200);
    expect(AthleteProfileResponseSchema.parse(defaults.body).preferredDisciplines).toEqual([
      "trail",
    ]);

    const invalidAll = await executeUpdateMyProfileRoute(
      createSameOriginPutRequest(
        JSON.stringify({
          fullName: "<b>A</b>",
          birthDate: "2026-02-29",
          phone: "123",
          municipality: "Barcelona",
          emergencyContactName: "x".repeat(121),
          emergencyContactPhone: "y".repeat(31),
          preferredDisciplines: [],
          preferredLevel: "EXPERTO",
          extraField: "nope",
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
    expect(invalidAll.status).toBe(422);
    expect(OakErrorEnvelopeSchema.parse(invalidAll.body).fieldErrors?.map((i) => i.field)).toEqual(
      expect.arrayContaining([
        "fullName",
        "birthDate",
        "phone",
        "municipality",
        "emergencyContactName",
        "emergencyContactPhone",
        "preferredDisciplines",
        "preferredLevel",
        "extraField",
      ]),
    );

    expect(
      (
        await executeUpdateMyProfileRoute(
          createSameOriginPutRequest(
            JSON.stringify({
              fullName: "Sofía Molina (Demo)",
              phone: "+34<600>",
              emergencyContactName: "<tag>",
              emergencyContactPhone: "<123>",
              preferredDisciplines: ["trail", "trail", "running"],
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
        )
      ).status,
    ).toBe(422);

    const nullDocDb = createFakeDbExecutor(() => ({
      rows: [
        {
          user_id: ATHLETE_ID,
          full_name: "Sofía",
          birth_date: null,
          phone: null,
          municipality: null,
          emergency_contact_name: null,
          emergency_contact_phone: null,
          preferred_disciplines: ["trail"],
          preferred_level: null,
          document_type: "DNI",
          document_number: "00000000X",
        },
      ],
      rowCount: 1,
    }));
    await expect(
      createPgAthleteRepository(nullDocDb).getProfileByUserId(ATHLETE_ID),
    ).rejects.toThrow("D1-09 invariant violation");

    const emptyUpsertDb = createFakeDbExecutor(() => ({ rows: [], rowCount: 0 }));
    await expect(
      createPgAthleteRepository(emptyUpsertDb).upsertProfile({
        userId: ATHLETE_ID,
        profile: {
          fullName: "Sofía Molina (Demo)",
          birthDate: null,
          phone: null,
          municipality: null,
          emergencyContactName: null,
          emergencyContactPhone: null,
          preferredDisciplines: ["trail"],
          preferredLevel: null,
        },
        correlationId: CORRELATION_ID,
        nowUtc: FIXED_NOW.toISOString(),
      }),
    ).rejects.toThrow("no row");

    const nullProfileDb = createFakeDbExecutor(() => ({ rows: [], rowCount: 0 }));
    expect(
      await createPgAthleteRepository(nullProfileDb).getProfileByUserId(ATHLETE_ID),
    ).toBeNull();

    const populatedProfileDb = createFakeDbExecutor((sql) => {
      if (
        sql.includes("INSERT INTO public.athlete_profiles") ||
        sql.includes("FROM public.athlete_profiles")
      ) {
        return {
          rows: [
            {
              user_id: ATHLETE_ID,
              full_name: "Sofía Molina (Demo)",
              birth_date: "1992-04-15",
              phone: "+34600000101",
              municipality: "Madrid",
              emergency_contact_name: "Contacto Demo",
              emergency_contact_phone: "+34600000102",
              preferred_disciplines: ["trail", "running"],
              preferred_level: "MEDIO",
              document_type: null,
              document_number: null,
            },
          ],
          rowCount: 1,
        };
      }
      return { rows: [], rowCount: 1 };
    });
    const populatedRepo = createPgAthleteRepository(populatedProfileDb);
    expect(await populatedRepo.getProfileByUserId(ATHLETE_ID)).toMatchObject({
      municipality: "Madrid",
      preferredLevel: "MEDIO",
    });
    expect(
      await populatedRepo.upsertProfile({
        userId: ATHLETE_ID,
        profile: {
          fullName: "Sofía Molina (Demo)",
          birthDate: "1992-04-15",
          phone: "+34600000101",
          municipality: "Madrid",
          emergencyContactName: "Contacto Demo",
          emergencyContactPhone: "+34600000102",
          preferredDisciplines: ["trail", "running"],
          preferredLevel: "MEDIO",
        },
        correlationId: CORRELATION_ID,
        nowUtc: FIXED_NOW.toISOString(),
      }),
    ).toMatchObject({ documentType: null, documentNumber: null });

    const minimalUpsertDb = createFakeDbExecutor((sql) => {
      if (sql.includes("INSERT INTO public.athlete_profiles")) {
        return {
          rows: [
            {
              user_id: ATHLETE_ID,
              full_name: "Sofía Molina (Demo)",
              birth_date: null,
              phone: null,
              municipality: null,
              emergency_contact_name: null,
              emergency_contact_phone: null,
              preferred_disciplines: ["trail"],
              preferred_level: null,
              document_type: null,
              document_number: null,
            },
          ],
          rowCount: 1,
        };
      }
      return { rows: [], rowCount: 1 };
    });
    expect(
      await createPgAthleteRepository(minimalUpsertDb).upsertProfile({
        userId: ATHLETE_ID,
        profile: {
          fullName: "Sofía Molina (Demo)",
          birthDate: null,
          phone: null,
          municipality: null,
          emergencyContactName: null,
          emergencyContactPhone: null,
          preferredDisciplines: ["trail"],
          preferredLevel: null,
        },
        correlationId: CORRELATION_ID,
        nowUtc: FIXED_NOW.toISOString(),
      }),
    ).toMatchObject({ municipality: null, preferredLevel: null });

    const nestedInvalid = await executeUpdateMyProfileRoute(
      createSameOriginPutRequest(
        JSON.stringify({
          fullName: "Sofía Molina (Demo)",
          emergencyContactName: "Contacto Demo",
          emergencyContactPhone: "+34600000102",
          preferredDisciplines: ["cycling", "swimming"],
          preferredLevel: "MEDIO",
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
    expect(nestedInvalid.status).toBe(422);

    const validFull = await executeUpdateMyProfileRoute(
      createSameOriginPutRequest(
        JSON.stringify({
          fullName: "Sofía Molina (Demo)",
          birthDate: null,
          phone: null,
          municipality: null,
          emergencyContactName: null,
          emergencyContactPhone: null,
          preferredDisciplines: ["trail"],
          preferredLevel: null,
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
    expect(validFull.status).toBe(200);
  });
});
