import fs from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { DbExecutor, DbQueryResult, QueryResultRow } from "@/shared/infrastructure/db";
import type { ActorContext } from "@/modules/identity/domain/actor";

const mockState = vi.hoisted(() => ({
  routeActor: null as ActorContext | null,
  routeExecutor: null as DbExecutor | null,
  getActorCalls: 0,
}));

vi.mock("@/modules/identity", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/modules/identity")>();
  return {
    ...actual,
    getActorContextFromRequest: async (
      ...args: Parameters<typeof actual.getActorContextFromRequest>
    ) => {
      mockState.getActorCalls += 1;
      if (mockState.routeActor !== null) {
        return mockState.routeActor;
      }
      return actual.getActorContextFromRequest(...args);
    },
  };
});

vi.mock("@/modules/organization/infrastructure/organization-repository", async (importOriginal) => {
  const actual =
    await importOriginal<
      typeof import("@/modules/organization/infrastructure/organization-repository")
    >();
  return {
    ...actual,
    createPgOrganizationRepository: (executor?: DbExecutor) =>
      actual.createPgOrganizationRepository(executor ?? mockState.routeExecutor ?? undefined),
  };
});

import {
  buildAuthenticatedActorContext,
  createAnonymousActorContext,
  createInMemoryRateLimiter,
  hashRateLimitIdentifier,
  resetAuthRateLimiterForTests,
} from "@/modules/identity";
import {
  canVerifiedActorAcceptInvitedEmail,
  computeInvitationExpiresAtUtc,
  consumeInviteAcceptIpRateLimit,
  createPgOrganizationRepository,
  hashInvitationTokenSha256,
  INVITATION_TTL_MS,
  INVITE_ACCEPT_RATE_LIMIT,
  invitationEmailMismatchForbiddenError,
  orgUnsupportedMediaTypeError,
} from "@/modules/organization";
import { GET as proInvitacionGet, POST as proInvitacionPost } from "@/app/pro/invitacion/route";
import {
  GET as apiAcceptGet,
  POST as apiAcceptPost,
} from "@/app/api/v1/pro/invitations/accept/route";

const IDS = {
  org1: "15000000-0000-4000-8000-000000000001",
  athlete: "25000000-0000-4000-8000-000000000001",
  mem1: "35000000-0000-4000-8000-000000000001",
  correlationId: "a5000000-0000-4000-8000-000000000001",
} as const;

const NOW = new Date("2026-12-27T12:00:00.000Z");
const RAW_TOKEN = "k".repeat(43);
const TOKEN_HASH = hashInvitationTokenSha256(RAW_TOKEN);
const INVITED_EMAIL = "invitado.cerrado@test.oak.invalid";

function createFakeDbExecutor(
  handler: (sql: string, params?: readonly unknown[]) => DbQueryResult<QueryResultRow>,
): DbExecutor {
  return {
    driver: "pg",
    async query<TRow extends QueryResultRow = QueryResultRow>(
      text: string,
      params?: readonly unknown[],
    ): Promise<DbQueryResult<TRow>> {
      if (text.startsWith("SET LOCAL ROLE") || text.startsWith("SELECT set_config")) {
        return { rows: [], rowCount: 0 };
      }
      return handler(text, params) as DbQueryResult<TRow>;
    },
    async transaction<T>(fn: (tx: DbExecutor) => Promise<T>): Promise<T> {
      return fn(this);
    },
    async close(): Promise<void> {
      return;
    },
  };
}

function makeActor(kind: "anon" | "athlete" | "admin"): ActorContext {
  if (kind === "anon") {
    return createAnonymousActorContext();
  }
  return buildAuthenticatedActorContext({
    userId: IDS.athlete,
    platformRole: kind === "admin" ? "ADMIN" : "ATHLETE",
    mfaVerified: kind === "admin",
    lastAuthAtUtc: NOW.toISOString(),
    activeOrganizations: [],
    nowUtc: NOW,
  });
}

function makeStandardAcceptExecutor(options?: {
  readonly storedHash?: string | null;
  readonly invitedEmail?: string | null;
  readonly orgStatus?: string;
  readonly userRow?: {
    readonly email: string | null;
    readonly email_verified_at_utc: string | null;
    readonly deleted_at_utc: string | null;
  } | null;
  readonly onUpdate?: () => void;
  readonly onAudit?: (params?: readonly unknown[]) => void;
  readonly expiresAtUtc?: string;
}): DbExecutor {
  return createFakeDbExecutor((sql, params) => {
    if (sql.includes("WHERE invitation_token_hash = $1")) {
      return {
        rows: [
          {
            id: IDS.mem1,
            organization_id: IDS.org1,
            user_id: null,
            org_role: "ORG_MANAGER",
            status: "INVITED",
            invited_email:
              options && "invitedEmail" in options ? options.invitedEmail : INVITED_EMAIL,
            invitation_token_hash:
              options && "storedHash" in options ? options.storedHash : TOKEN_HASH,
            invitation_expires_at_utc:
              options?.expiresAtUtc ?? new Date(Date.now() + INVITATION_TTL_MS).toISOString(),
            accepted_at_utc: null,
            revoked_at_utc: null,
          },
        ],
        rowCount: 1,
      };
    }
    if (sql.includes("SELECT status")) {
      return { rows: [{ status: options?.orgStatus ?? "ACTIVE" }], rowCount: 1 };
    }
    if (sql.includes("AND status = 'ACTIVE'")) {
      return { rows: [], rowCount: 0 };
    }
    if (sql.includes("FROM public.users")) {
      if (options && "userRow" in options) {
        return options.userRow
          ? { rows: [options.userRow], rowCount: 1 }
          : { rows: [], rowCount: 0 };
      }
      return {
        rows: [
          {
            email: INVITED_EMAIL,
            email_verified_at_utc: NOW.toISOString(),
            deleted_at_utc: null,
          },
        ],
        rowCount: 1,
      };
    }
    if (sql.includes("UPDATE public.organization_memberships")) {
      options?.onUpdate?.();
      return { rows: [], rowCount: 1 };
    }
    if (sql.includes("INSERT INTO public.audit_logs")) {
      options?.onAudit?.(params);
      return { rows: [], rowCount: 1 };
    }
    return { rows: [], rowCount: 0 };
  });
}

afterEach(() => {
  mockState.routeActor = null;
  mockState.routeExecutor = null;
  mockState.getActorCalls = 0;
  resetAuthRateLimiterForTests();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("P5-001 unit: domain guards, AMB-P5-01 routes, AMB-P5-02 fail-closed, AMB-P5-03 pre-auth RL", () => {
  it("keeps src/app/pro/invitacion/route.ts strictly confined to next/server and @/modules/organization", () => {
    const content = fs.readFileSync("src/app/pro/invitacion/route.ts", "utf8");
    const imports = [...content.matchAll(/from\s+["']([^"']+)["']/g)].map((m) => m[1]);
    for (const spec of imports) {
      expect(["next/server", "@/modules/organization"]).toContain(spec);
    }
    const forbiddenBypassFn = ["withSystem", "BypassTx"].join("");
    const forbiddenClientMod = ["admin", "-client"].join("");
    expect(content).not.toContain(forbiddenBypassFn);
    expect(content).not.toContain(forbiddenClientMod);
  });

  it("evaluates canVerifiedActorAcceptInvitedEmail fail-closed for every edge case", () => {
    expect(canVerifiedActorAcceptInvitedEmail(null, INVITED_EMAIL)).toBe(false);
    expect(
      canVerifiedActorAcceptInvitedEmail(
        {
          email: INVITED_EMAIL,
          emailVerifiedAtUtc: NOW.toISOString(),
          deletedAtUtc: NOW.toISOString(),
        },
        INVITED_EMAIL,
      ),
    ).toBe(false);
    expect(
      canVerifiedActorAcceptInvitedEmail(
        { email: null, emailVerifiedAtUtc: NOW.toISOString(), deletedAtUtc: null },
        INVITED_EMAIL,
      ),
    ).toBe(false);
    expect(
      canVerifiedActorAcceptInvitedEmail(
        { email: "   ", emailVerifiedAtUtc: NOW.toISOString(), deletedAtUtc: null },
        INVITED_EMAIL,
      ),
    ).toBe(false);
    expect(
      canVerifiedActorAcceptInvitedEmail(
        { email: INVITED_EMAIL, emailVerifiedAtUtc: null, deletedAtUtc: null },
        INVITED_EMAIL,
      ),
    ).toBe(false);
    expect(
      canVerifiedActorAcceptInvitedEmail(
        { email: INVITED_EMAIL, emailVerifiedAtUtc: "   ", deletedAtUtc: null },
        INVITED_EMAIL,
      ),
    ).toBe(false);
    expect(
      canVerifiedActorAcceptInvitedEmail(
        { email: INVITED_EMAIL, emailVerifiedAtUtc: NOW.toISOString(), deletedAtUtc: null },
        null,
      ),
    ).toBe(false);
    expect(
      canVerifiedActorAcceptInvitedEmail(
        { email: INVITED_EMAIL, emailVerifiedAtUtc: NOW.toISOString(), deletedAtUtc: null },
        "   ",
      ),
    ).toBe(false);
    expect(
      canVerifiedActorAcceptInvitedEmail(
        {
          email: "otro@test.oak.invalid",
          emailVerifiedAtUtc: NOW.toISOString(),
          deletedAtUtc: null,
        },
        INVITED_EMAIL,
      ),
    ).toBe(false);
    expect(
      canVerifiedActorAcceptInvitedEmail(
        {
          email: "  Invitado.Cerrado@Test.Oak.Invalid ",
          emailVerifiedAtUtc: NOW.toISOString(),
          deletedAtUtc: null,
        },
        `  ${INVITED_EMAIL} `,
      ),
    ).toBe(true);

    const mismatchErr = invitationEmailMismatchForbiddenError();
    expect(mismatchErr.httpStatus).toBe(403);
    expect(mismatchErr.code).toBe("FORBIDDEN");
    expect(mismatchErr.userMessageEs).not.toContain("@");

    const unsupportedErr = orgUnsupportedMediaTypeError();
    expect(unsupportedErr.httpStatus).toBe(415);
    expect(unsupportedErr.code).toBe("UNSUPPORTED_MEDIA_TYPE");
  });

  it("enforces consumeInviteAcceptIpRateLimit with SHA-256 hashed IP buckets (10rpm)", () => {
    const seenKeys: string[] = [];
    const baseLimiter = createInMemoryRateLimiter();
    const spyLimiter = {
      consume(key: string, policy: typeof INVITE_ACCEPT_RATE_LIMIT) {
        seenKeys.push(key);
        return baseLimiter.consume(key, policy);
      },
      reset() {
        baseLimiter.reset();
      },
    };

    for (let i = 0; i < 10; i += 1) {
      expect(() => consumeInviteAcceptIpRateLimit(spyLimiter, "203.0.113.10")).not.toThrow();
    }
    expect(seenKeys[0]).toBe(hashRateLimitIdentifier("invite-accept-ip:203.0.113.10"));
    expect(seenKeys[0]).not.toContain("203.0.113.10");

    expect(() => consumeInviteAcceptIpRateLimit(spyLimiter, "203.0.113.10")).toThrowError(
      expect.objectContaining({
        httpStatus: 429,
        code: "TOO_MANY_REQUESTS",
        retryAfterSeconds: expect.any(Number),
      }),
    );
    expect(() => consumeInviteAcceptIpRateLimit(spyLimiter, "203.0.113.11")).not.toThrow();
  });

  it("enforces AMB-P5-02 inside repository acceptInvitation without updating or leaking invited_email", async () => {
    let updateCalled = false;
    let auditCalled = false;
    const onUpdate = () => {
      updateCalled = true;
    };
    const onAudit = () => {
      auditCalled = true;
    };

    // Constant-time mismatch short-circuits with 410 BEFORE org status check
    let orgQueried = false;
    const hashMismatchRepo = createPgOrganizationRepository(
      createFakeDbExecutor((sql) => {
        if (sql.includes("WHERE invitation_token_hash = $1")) {
          return {
            rows: [
              {
                id: IDS.mem1,
                organization_id: IDS.org1,
                user_id: null,
                org_role: "ORG_MANAGER",
                status: "INVITED",
                invited_email: INVITED_EMAIL,
                invitation_token_hash: hashInvitationTokenSha256("z".repeat(43)),
                invitation_expires_at_utc: computeInvitationExpiresAtUtc(NOW),
                accepted_at_utc: null,
                revoked_at_utc: null,
              },
            ],
            rowCount: 1,
          };
        }
        if (sql.includes("SELECT status")) {
          orgQueried = true;
          return { rows: [{ status: "SUSPENDED" }], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      }),
    );
    await expect(
      hashMismatchRepo.acceptInvitation({
        rawToken: RAW_TOKEN,
        actorUserId: IDS.athlete,
        correlationId: IDS.correlationId,
        nowUtc: NOW,
      }),
    ).rejects.toMatchObject({ httpStatus: 410, code: "INVITATION_EXPIRED_OR_CONSUMED" });
    expect(orgQueried).toBe(false);

    const deniedCases = [
      { label: "missing user row", userRow: null },
      {
        label: "null email",
        userRow: { email: null, email_verified_at_utc: NOW.toISOString(), deleted_at_utc: null },
      },
      {
        label: "unverified email",
        userRow: { email: INVITED_EMAIL, email_verified_at_utc: null, deleted_at_utc: null },
      },
      {
        label: "deleted account",
        userRow: {
          email: INVITED_EMAIL,
          email_verified_at_utc: NOW.toISOString(),
          deleted_at_utc: NOW.toISOString(),
        },
      },
      {
        label: "different verified email",
        userRow: {
          email: "otro@test.oak.invalid",
          email_verified_at_utc: NOW.toISOString(),
          deleted_at_utc: null,
        },
      },
    ] as const;

    for (const item of deniedCases) {
      updateCalled = false;
      auditCalled = false;
      const repo = createPgOrganizationRepository(
        makeStandardAcceptExecutor({ userRow: item.userRow, onUpdate, onAudit }),
      );
      await expect(
        repo.acceptInvitation({
          rawToken: RAW_TOKEN,
          actorUserId: IDS.athlete,
          correlationId: IDS.correlationId,
          nowUtc: NOW,
        }),
        item.label,
      ).rejects.toSatisfy((err: unknown) => {
        const domainErr = err as { httpStatus: number; code: string; userMessageEs: string };
        return (
          domainErr.httpStatus === 403 &&
          domainErr.code === "FORBIDDEN" &&
          !domainErr.userMessageEs.includes(INVITED_EMAIL)
        );
      });
      expect(updateCalled).toBe(false);
      expect(auditCalled).toBe(false);
    }

    // Verified case/whitespace-normalized match succeeds and emits clean AuditLog
    let auditParams: readonly unknown[] | undefined;
    const happyRepo = createPgOrganizationRepository(
      makeStandardAcceptExecutor({
        userRow: {
          email: "  INVITADO.CERRADO@test.oak.invalid  ",
          email_verified_at_utc: NOW.toISOString(),
          deleted_at_utc: null,
        },
        onAudit: (params) => {
          auditParams = params;
        },
      }),
    );
    const result = await happyRepo.acceptInvitation({
      rawToken: RAW_TOKEN,
      actorUserId: IDS.athlete,
      correlationId: IDS.correlationId,
      nowUtc: NOW,
    });
    expect(result.status).toBe("ACTIVE");
    expect(result.invitedEmail).toBeNull();
    const serializedAudit = JSON.stringify(auditParams ?? []);
    expect(serializedAudit).not.toContain(INVITED_EMAIL);
    expect(serializedAudit).not.toContain(RAW_TOKEN);
    expect(serializedAudit).not.toContain(TOKEN_HASH);
  });

  it("validates GET 405, JSON and form-urlencoded parsing, strict schema 422, syntax 400, media type 415, CSRF 403, and pre-auth 429", async () => {
    vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    vi.stubEnv("APP_ENV", "test");
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "http://127.0.0.1:3000");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:54321");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "synthetic-anon-key");

    const baseHeaders = {
      origin: "http://127.0.0.1:3000",
      host: "127.0.0.1:3000",
      "x-forwarded-for": "198.51.100.20",
    };

    // GET -> 405 Allow: POST + no-store on both routes (zero actor/db calls)
    for (const handler of [proInvitacionGet, apiAcceptGet]) {
      const res = await handler(
        new Request(`http://127.0.0.1:3000/pro/invitacion?token=${RAW_TOKEN}`),
      );
      expect(res.status).toBe(405);
      expect(res.headers.get("allow")).toBe("POST");
      expect(res.headers.get("cache-control")).toBe("no-store");
      expect(res.headers.get("x-oak-correlation-id")).toBeTruthy();
    }
    expect(mockState.getActorCalls).toBe(0);

    mockState.routeActor = makeActor("athlete");
    mockState.routeExecutor = makeStandardAcceptExecutor();

    // JSON valid -> 200
    const jsonOk = await proInvitacionPost(
      new Request("http://127.0.0.1:3000/pro/invitacion", {
        method: "POST",
        headers: { ...baseHeaders, "content-type": "application/json; charset=utf-8" },
        body: JSON.stringify({ token: RAW_TOKEN }),
      }),
    );
    expect(jsonOk.status).toBe(200);
    expect(jsonOk.headers.get("cache-control")).toBe("no-store");
    expect(await jsonOk.json()).toMatchObject({ status: "ACTIVE", redirectTo: "/pro" });

    // x-www-form-urlencoded valid -> 200
    const formOk = await proInvitacionPost(
      new Request("http://127.0.0.1:3000/pro/invitacion", {
        method: "POST",
        headers: {
          ...baseHeaders,
          "content-type": "application/x-www-form-urlencoded; charset=UTF-8",
          "x-forwarded-for": "198.51.100.21",
        },
        body: `token=${encodeURIComponent(RAW_TOKEN)}`,
      }),
    );
    expect(formOk.status).toBe(200);
    expect(await formOk.json()).toMatchObject({ status: "ACTIVE", redirectTo: "/pro" });

    // Extra forbidden fields -> 422 in both JSON and form-urlencoded
    const extraPayloads = [
      {
        headers: {
          ...baseHeaders,
          "content-type": "application/json",
          "x-forwarded-for": "198.51.100.22",
        },
        body: JSON.stringify({ token: RAW_TOKEN, orgRole: "ORG_OWNER" }),
      },
      {
        headers: {
          ...baseHeaders,
          "content-type": "application/x-www-form-urlencoded",
          "x-forwarded-for": "198.51.100.23",
        },
        body: `token=${RAW_TOKEN}&organizationId=${IDS.org1}`,
      },
      {
        headers: {
          ...baseHeaders,
          "content-type": "application/x-www-form-urlencoded",
          "x-forwarded-for": "198.51.100.24",
        },
        body: `token=${RAW_TOKEN}&userId=${IDS.athlete}`,
      },
      {
        headers: {
          ...baseHeaders,
          "content-type": "application/json",
          "x-forwarded-for": "198.51.100.25",
        },
        body: JSON.stringify({ token: "short" }),
      },
      {
        headers: {
          ...baseHeaders,
          "content-type": "application/json",
          "x-forwarded-for": "198.51.100.26",
        },
        body: JSON.stringify({ token: "a".repeat(257) }),
      },
    ];
    for (const item of extraPayloads) {
      const res = await proInvitacionPost(
        new Request("http://127.0.0.1:3000/pro/invitacion", {
          method: "POST",
          headers: item.headers,
          body: item.body,
        }),
      );
      expect(res.status).toBe(422);
    }

    // Syntax / pollution / oversized -> 400
    const badSyntaxBodies: Array<{ contentType: string; body: string; contentLength?: string }> = [
      { contentType: "application/json", body: "{invalid" },
      { contentType: "application/json", body: "   " },
      { contentType: "application/x-www-form-urlencoded", body: "" },
      { contentType: "application/x-www-form-urlencoded", body: `token=${RAW_TOKEN}&` },
      { contentType: "application/x-www-form-urlencoded", body: "noequals" },
      { contentType: "application/x-www-form-urlencoded", body: "=onlyvalue" },
      { contentType: "application/x-www-form-urlencoded", body: "token=%E0%A4%A" },
      {
        contentType: "application/x-www-form-urlencoded",
        body: `token=${RAW_TOKEN}&token=${RAW_TOKEN}`,
      },
      {
        contentType: "application/x-www-form-urlencoded",
        body: `__proto__=pollute&token=${RAW_TOKEN}`,
      },
      {
        contentType: "application/x-www-form-urlencoded",
        body: `constructor=pollute&token=${RAW_TOKEN}`,
      },
      {
        contentType: "application/x-www-form-urlencoded",
        body: `prototype=pollute&token=${RAW_TOKEN}`,
      },
      { contentType: "application/x-www-form-urlencoded", body: `%20=blank&token=${RAW_TOKEN}` },
      {
        contentType: "application/x-www-form-urlencoded",
        body: Array.from({ length: 17 }, (_, i) => `k${String(i)}=v`).join("&"),
      },
      { contentType: "application/x-www-form-urlencoded", body: `token=${"a".repeat(9000)}` },
      { contentType: "application/json", body: "{}", contentLength: "99999" },
    ];
    for (const [i, sample] of badSyntaxBodies.entries()) {
      const res = await proInvitacionPost(
        new Request("http://127.0.0.1:3000/pro/invitacion", {
          method: "POST",
          headers: {
            ...baseHeaders,
            "content-type": sample.contentType,
            "x-forwarded-for": `198.51.101.${String(i + 1)}`,
            ...(sample.contentLength ? { "content-length": sample.contentLength } : {}),
          },
          body: sample.body,
        }),
      );
      expect(res.status, `syntax case #${String(i)}`).toBe(400);
    }

    // Unsupported Content-Type -> 415 without 500 on both routes
    const proUnsupportedTypes = [
      "multipart/form-data; boundary=---oak",
      "text/plain",
      "application/xml",
      "",
    ];
    for (const [i, ctype] of proUnsupportedTypes.entries()) {
      const headers: Record<string, string> = {
        ...baseHeaders,
        "x-forwarded-for": `198.51.102.${String(i + 1)}`,
      };
      if (ctype.length > 0) {
        headers["content-type"] = ctype;
      }
      const res = await proInvitacionPost(
        new Request("http://127.0.0.1:3000/pro/invitacion", {
          method: "POST",
          headers,
          body: ctype ? "x=1" : undefined,
        }),
      );
      expect(res.status, `pro ctype=${ctype}`).toBe(415);
    }
    const apiFormRejected = await apiAcceptPost(
      new Request("http://127.0.0.1:3000/api/v1/pro/invitations/accept", {
        method: "POST",
        headers: {
          ...baseHeaders,
          "content-type": "application/x-www-form-urlencoded",
          "x-forwarded-for": "198.51.102.50",
        },
        body: `token=${RAW_TOKEN}`,
      }),
    );
    expect(apiFormRejected.status).toBe(415);

    // CSRF 403 does NOT consume pre-auth IP rate limit bucket
    resetAuthRateLimiterForTests();
    const csrfRes = await proInvitacionPost(
      new Request("http://127.0.0.1:3000/pro/invitacion", {
        method: "POST",
        headers: {
          origin: "https://evil.test.invalid",
          host: "127.0.0.1:3000",
          "content-type": "application/json",
          "x-forwarded-for": "198.51.103.10",
        },
        body: JSON.stringify({ token: RAW_TOKEN }),
      }),
    );
    expect(csrfRes.status).toBe(403);

    // Authenticated user gets FULL 10 requests (no double-counting) before #11 returns 429
    for (let i = 0; i < 10; i += 1) {
      const res = await proInvitacionPost(
        new Request("http://127.0.0.1:3000/pro/invitacion", {
          method: "POST",
          headers: {
            ...baseHeaders,
            "content-type": "application/json",
            "x-forwarded-for": "198.51.103.10",
          },
          body: JSON.stringify({ token: RAW_TOKEN }),
        }),
      );
      expect(res.status, `auth req #${String(i + 1)}`).toBe(200);
    }
    const auth11 = await proInvitacionPost(
      new Request("http://127.0.0.1:3000/pro/invitacion", {
        method: "POST",
        headers: {
          ...baseHeaders,
          "content-type": "application/json",
          "x-forwarded-for": "198.51.103.10",
        },
        body: JSON.stringify({ token: RAW_TOKEN }),
      }),
    );
    expect(auth11.status).toBe(429);
    expect(Number(auth11.headers.get("retry-after"))).toBeGreaterThanOrEqual(1);

    // AMB-P5-03: Anonymous spam hits 429 + Retry-After >= 1 BEFORE getActorContextFromRequest
    for (const [label, handler, url] of [
      ["/pro/invitacion", proInvitacionPost, "http://127.0.0.1:3000/pro/invitacion"],
      [
        "/api/v1/pro/invitations/accept",
        apiAcceptPost,
        "http://127.0.0.1:3000/api/v1/pro/invitations/accept",
      ],
    ] as const) {
      resetAuthRateLimiterForTests();
      mockState.routeActor = makeActor("anon");
      mockState.getActorCalls = 0;
      const ip = "198.51.104.99";

      for (let i = 0; i < 10; i += 1) {
        const res = await handler(
          new Request(url, {
            method: "POST",
            headers: { ...baseHeaders, "content-type": "application/json", "x-forwarded-for": ip },
            body: JSON.stringify({ token: RAW_TOKEN }),
          }),
        );
        expect(res.status, `${label} anon #${String(i + 1)}`).toBe(401);
      }
      expect(mockState.getActorCalls).toBe(10);

      const blocked = await handler(
        new Request(url, {
          method: "POST",
          headers: { ...baseHeaders, "content-type": "application/json", "x-forwarded-for": ip },
          body: JSON.stringify({ token: RAW_TOKEN }),
        }),
      );
      expect(blocked.status, `${label} anon #11`).toBe(429);
      expect(Number(blocked.headers.get("retry-after"))).toBeGreaterThanOrEqual(1);
      expect(mockState.getActorCalls).toBe(10);
    }
  });
});
