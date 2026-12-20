import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import {
  CORRELATION_ID_ALIAS_HEADER,
  CORRELATION_ID_HEADER,
  isValidCorrelationId,
} from "@/modules/audit-observability";

const mockState = vi.hoisted(() => ({
  createServerClientCalls: [] as Array<{
    cookieOptions: Record<string, unknown>;
  }>,
  authImpl: {
    getUser: vi.fn(),
    signUp: vi.fn(),
    signInWithPassword: vi.fn(),
    resetPasswordForEmail: vi.fn(),
    signOut: vi.fn(),
    mfa: {
      getAuthenticatorAssuranceLevel: vi.fn(),
    },
  },
  dbQueryImpl: vi.fn(),
}));

vi.mock("@supabase/ssr", () => ({
  createServerClient: vi.fn((_url: string, _key: string, options: Record<string, unknown>) => {
    mockState.createServerClientCalls.push({
      cookieOptions: (options.cookieOptions as Record<string, unknown>) ?? {},
    });
    const cookies = options.cookies as {
      setAll?: (
        items: Array<{ name: string; value: string; options: Record<string, unknown> }>,
      ) => void;
    };

    return {
      auth: {
        getUser: (...args: unknown[]) => mockState.authImpl.getUser(...args),
        signUp: (...args: unknown[]) => mockState.authImpl.signUp(...args),
        signInWithPassword: async (...args: unknown[]) => {
          const result = (await mockState.authImpl.signInWithPassword(...args)) as {
            data: { user: Record<string, unknown> | null; session?: unknown };
            error: unknown;
          };
          if (result.data?.user && !result.error && cookies?.setAll) {
            cookies.setAll([
              {
                name: "sb-oak-auth-token",
                value: "synthetic-ssr-cookie-payload",
                options: { path: "/", httpOnly: false, sameSite: "lax", maxAge: 3600 },
              },
            ]);
          }
          return result;
        },
        resetPasswordForEmail: (...args: unknown[]) =>
          mockState.authImpl.resetPasswordForEmail(...args),
        signOut: async (...args: unknown[]) => {
          const result = await mockState.authImpl.signOut(...args);
          if (cookies?.setAll) {
            cookies.setAll([
              {
                name: "sb-oak-auth-token",
                value: "",
                options: { path: "/", maxAge: 0 },
              },
            ]);
          }
          return result;
        },
        mfa: {
          getAuthenticatorAssuranceLevel: (...args: unknown[]) =>
            mockState.authImpl.mfa.getAuthenticatorAssuranceLevel(...args),
        },
      },
    };
  }),
}));

vi.mock("@/shared/infrastructure/db", () => ({
  withRlsContext: vi.fn(
    async (
      _actor: unknown,
      fn: (tx: {
        query: (text: string, params?: readonly unknown[]) => Promise<unknown>;
      }) => Promise<unknown>,
    ) => fn({ query: mockState.dbQueryImpl }),
  ),
}));

import { POST as loginPost } from "@/app/api/v1/auth/login/route";
import { POST as logoutPost } from "@/app/api/v1/auth/logout/route";
import { POST as reauthPost } from "@/app/api/v1/auth/reauth/route";
import { POST as recoverPost } from "@/app/api/v1/auth/recover/route";
import { POST as registerPost } from "@/app/api/v1/auth/register/route";
import { GET as sessionGet } from "@/app/api/v1/auth/session/route";
import {
  assertSameOriginMutation,
  buildAuthenticatedActorContext,
  createAnonymousActorContext,
  createInMemoryRateLimiter,
  createPgUserRepository,
  createRequestCookieJar,
  createSupabaseSsrAuthGateway,
  DEFAULT_SAFE_RETURN_TO,
  extractClientIp,
  getActorContextFromRequest,
  hashRateLimitIdentifier,
  isRecentAuthValid,
  isSafeInternalReturnTo,
  parseCookieHeader,
  requireActorFromRequest,
  requireAdminMfaActorFromRequest,
  requireNonAdminActorFromRequest,
  requireRecentReauth,
  resetAuthRateLimiterForTests,
  resolveSafeInternalReturnTo,
  shouldUseSecureCookie,
  toActorSessionProjection,
  validateSafeInternalReturnTo,
} from "@/modules/identity";
import { SafeInternalReturnToSchema } from "@/shared/contracts/auth";
import {
  createOakErrorEnvelope,
  OAK_ERROR_CODES,
  OakHttpError,
  toOakErrorEnvelope,
  zodIssuesToFieldErrors,
} from "@/shared/contracts/http-errors";

const APP_ORIGIN = "http://127.0.0.1:3000";
const USER_ID_A = "20000000-0000-4000-8000-000000000001";
const USER_ID_ADMIN = "20000000-0000-4000-8000-000000000008";
const ORG_ID_1 = "10000000-0000-4000-8000-000000000001";
const EVENT_ID_1 = "40000000-0000-4000-8000-000000000001";
const CORRELATION_ID = "a0000000-0000-4000-8000-000000000301";
const SYNTHETIC_PASS = "ClaveSinteticaLarga2026!";

const insecureHttpEvil = ["http", "://evil.invalid/steal"].join("");
const insecureHttpLocalhost = ["http", "://localhost:3000/"].join("");

function stubStandardEnv(overrides?: Record<string, string>): void {
  vi.stubEnv("APP_ENV", "test");
  vi.stubEnv("NEXT_PUBLIC_APP_URL", APP_ORIGIN);
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:54321");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "synthetic-anon-key-unit");
  if (overrides) {
    for (const [k, v] of Object.entries(overrides)) {
      vi.stubEnv(k, v);
    }
  }
}

function makeJsonPostRequest(
  path: string,
  body: unknown,
  headers: Record<string, string> = {},
): Request {
  return new Request(`${APP_ORIGIN}${path}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: APP_ORIGIN,
      host: "127.0.0.1:3000",
      ...headers,
    },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  resetAuthRateLimiterForTests();
  mockState.createServerClientCalls.length = 0;
  mockState.authImpl.getUser.mockResolvedValue({ data: { user: null }, error: null });
  mockState.authImpl.signUp.mockResolvedValue({
    data: {
      user: {
        id: "20000000-0000-4000-8000-000000000099",
        identities: [],
        email_confirmed_at: null,
      },
    },
    error: null,
  });
  mockState.authImpl.mfa.getAuthenticatorAssuranceLevel.mockResolvedValue({
    data: { currentLevel: "aal1", nextLevel: "aal1" },
    error: null,
  });
  mockState.authImpl.signOut.mockResolvedValue({ error: null });
  mockState.authImpl.resetPasswordForEmail.mockResolvedValue({ data: {}, error: null });
  mockState.dbQueryImpl.mockResolvedValue({ rows: [], rowCount: 0 });
  vi.spyOn(process.stdout, "write").mockImplementation(() => true);
  stubStandardEnv();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("SEC-CTRL-10 SafeInternalReturnTo validator & Zod schema", () => {
  it("accepts exact '/' and valid internal routes preserving query casing", () => {
    const validTargets = [
      "/",
      "/explorar",
      "/explorar?disciplina=trail",
      "/explorar?disciplina=trail&municipio=buitrago-del-lozoya&nivel=MEDIO",
      "/explorar?q=Sierra%20Norte",
      "/retos/trail-puentes?intent=fav",
      "/retos/carrera-sierra-norte-2027",
      `/inscripciones/${EVENT_ID_1}/modalidad`,
      `/inscripciones/${EVENT_ID_1}/datos`,
      `/inscripciones/${EVENT_ID_1}/revision`,
      `/inscripciones/${EVENT_ID_1}/pago`,
      `/inscripciones/${EVENT_ID_1}/resultado`,
      "/mis-retos",
      "/mis-retos/favoritos",
      "/trayectoria",
      "/perfil",
      "/pro",
      "/pro/eventos",
      "/pro/eventos/nuevo",
      `/pro/eventos/${EVENT_ID_1}`,
      `/pro/eventos/${EVENT_ID_1}/participantes`,
      `/pro/eventos/${EVENT_ID_1}/comunicaciones`,
      `/pro/eventos/${EVENT_ID_1}/analitica`,
      "/soporte",
    ];

    for (const target of validTargets) {
      expect(SafeInternalReturnToSchema.safeParse(target).success).toBe(true);
      expect(isSafeInternalReturnTo(target)).toBe(true);
      expect(resolveSafeInternalReturnTo(target)).toBe(target);
    }

    const withCaps = "/explorar?disciplina=trail&nivel=MEDIO";
    expect(SafeInternalReturnToSchema.parse(withCaps)).toBe(withCaps);
  });

  it("rejects fuzzing bypasses (double encoding, mixed-case schemes, CRLF, loops, PII params)", () => {
    const invalidTargets: unknown[] = [
      "",
      null,
      123,
      "mis-retos",
      `/${"a".repeat(600)}`,
      "//evil.invalid",
      "/\\evil.invalid",
      "\\\\evil.invalid",
      "%2F%2Fevil.invalid",
      "/%2F%2Fevil.invalid",
      "%252f%252fevil.invalid",
      "/explorar?next=%252f%252fevil.invalid",
      "/explorar?q=100%25",
      "/explorar?q=%E0%A4%A",
      "/%5cevil.invalid",
      "HTTPS://evil.invalid",
      insecureHttpEvil,
      insecureHttpLocalhost,
      "JAVASCRIPT:alert(1)",
      "JaVaScRiPt%3Aalert(1)",
      "data:text/html,xss",
      "vbscript:msgbox(1)",
      "mailto:atleta@oak.invalid",
      "/explorar:8080",
      "/explorar\r\nSet-Cookie:a=b",
      "/explorar\n",
      "/explorar\t",
      "/explorar\0",
      "/explorar%0d%0a",
      "/explorar%0A",
      "/explorar%7F",
      "/explorar/../perfil",
      "/explorar/%2e%2e/perfil",
      "/explorar@evil.invalid",
      "/explorar%40evil.invalid",
      "/explorar#fragment",
      "/explorar?EMAIL=atleta@oak.invalid",
      "/explorar?email%3Da",
      "/explorar?foo=1&EMAIL%3Da",
      "/explorar?dni=00000000X",
      "/explorar?phone=600000000",
      "/explorar?telefono=600000000",
      "/explorar?token=abc",
      "/explorar?password=abc",
      "/entrar",
      "/ENTRAR",
      "/entrar?returnTo=/perfil",
      "/registro",
      "/Registro",
      "/recuperar-acceso",
      "/api",
      "/api/v1/auth/session",
      "/API/health",
      "/%65ntrar",
      "/pro/invitacion",
      "/retos/trail-puentes?other=1",
      "/soporte?foo=1",
      "/ruta-desconocida",
    ];

    for (const vector of invalidTargets) {
      expect(SafeInternalReturnToSchema.safeParse(vector).success).toBe(false);
      expect(validateSafeInternalReturnTo(vector).valid).toBe(false);
      expect(resolveSafeInternalReturnTo(vector)).toBe(DEFAULT_SAFE_RETURN_TO);
    }

    expect(resolveSafeInternalReturnTo("//bad.invalid", "//also-bad.invalid")).toBe(
      DEFAULT_SAFE_RETURN_TO,
    );
  });
});

describe("Actor context, RBAC guards, and 15-minute recent reauth window", () => {
  it("builds anonymous and authenticated actor contexts enforcing ADMIN segregation", () => {
    const anon = createAnonymousActorContext();
    expect(toActorSessionProjection(anon)).toEqual({
      authenticated: false,
      userId: null,
      platformRole: null,
      mfaVerified: false,
      recentAuthValid: false,
      showProSwitcher: false,
      activeOrganizations: [],
    });

    const now = new Date("2026-12-17T10:00:00.000Z");
    const athleteOrg = buildAuthenticatedActorContext({
      userId: USER_ID_A,
      platformRole: "ATHLETE",
      mfaVerified: false,
      lastAuthAtUtc: "2026-12-17T09:50:00.000Z",
      activeOrganizations: [
        {
          organizationId: ORG_ID_1,
          slug: "club-lozoya",
          displayName: "Club Lozoya",
          orgRole: "ORG_OWNER",
        },
      ],
      nowUtc: now,
    });
    expect(athleteOrg.showProSwitcher).toBe(true);
    expect(athleteOrg.recentAuthValid).toBe(true);

    const adminActor = buildAuthenticatedActorContext({
      userId: USER_ID_ADMIN,
      platformRole: "ADMIN",
      mfaVerified: true,
      lastAuthAtUtc: "2026-12-17T09:59:00.000Z",
      activeOrganizations: [
        {
          organizationId: ORG_ID_1,
          slug: "club-lozoya",
          displayName: "Club Lozoya",
          orgRole: "ORG_OWNER",
        },
      ],
      nowUtc: now,
    });
    expect(adminActor.showProSwitcher).toBe(false);
    expect(adminActor.activeOrganizations).toEqual([]);
  });

  it("enforces requireRecentReauth within 15m and throws 403 RECENT_REAUTH_REQUIRED when expired", () => {
    const baseTime = new Date("2026-12-17T10:00:00.000Z");
    expect(isRecentAuthValid(null, baseTime, 15)).toBe(false);
    expect(isRecentAuthValid("not-a-date", baseTime, 15)).toBe(false);
    expect(isRecentAuthValid(baseTime, new Date("invalid"), 15)).toBe(false);
    expect(isRecentAuthValid(baseTime, baseTime, 0)).toBe(false);
    expect(isRecentAuthValid("2026-12-17T10:01:00.000Z", baseTime, 15)).toBe(false);

    const actor = buildAuthenticatedActorContext({
      userId: USER_ID_A,
      platformRole: "ATHLETE",
      mfaVerified: false,
      lastAuthAtUtc: "2026-12-17T10:00:00.000Z",
      activeOrganizations: [],
      nowUtc: new Date("2026-12-17T10:15:00.000Z"),
    });

    expect(() =>
      requireRecentReauth(actor, 15, new Date("2026-12-17T10:15:00.000Z")),
    ).not.toThrow();

    try {
      requireRecentReauth(actor, 15, new Date("2026-12-17T10:15:00.001Z"));
      expect.fail("Expected RECENT_REAUTH_REQUIRED");
    } catch (error) {
      expect((error as { httpStatus: number; code: string }).httpStatus).toBe(403);
      expect((error as { httpStatus: number; code: string }).code).toBe("RECENT_REAUTH_REQUIRED");
    }

    expect(() => requireRecentReauth(createAnonymousActorContext(), 15, baseTime)).toThrow();
  });

  it("enforces request actor helpers for anonymous, athlete, and ADMIN+MFA", async () => {
    await expect(
      requireActorFromRequest(new Request(`${APP_ORIGIN}/api/v1/auth/session`)),
    ).rejects.toMatchObject({ httpStatus: 401, code: "UNAUTHORIZED" });

    mockState.authImpl.getUser.mockResolvedValue({
      data: {
        user: {
          id: USER_ID_ADMIN,
          email: "admin@oak.invalid",
          email_confirmed_at: "2026-12-17T09:00:00Z",
        },
      },
      error: null,
    });
    mockState.authImpl.mfa.getAuthenticatorAssuranceLevel.mockResolvedValue({
      data: { currentLevel: "aal1" },
      error: null,
    });
    mockState.dbQueryImpl.mockResolvedValueOnce({
      rows: [
        {
          id: USER_ID_ADMIN,
          platform_role: "ADMIN",
          mfa_enabled: true,
          email_verified_at_utc: "2026-12-17T09:00:00Z",
          last_auth_at_utc: "2026-12-17T09:50:00Z",
          deleted_at_utc: null,
        },
      ],
      rowCount: 1,
    });

    await expect(
      requireNonAdminActorFromRequest(new Request(`${APP_ORIGIN}/api/v1/auth/session`)),
    ).rejects.toMatchObject({ httpStatus: 403, code: "FORBIDDEN" });

    mockState.dbQueryImpl.mockResolvedValueOnce({
      rows: [
        {
          id: USER_ID_ADMIN,
          platform_role: "ADMIN",
          mfa_enabled: true,
          email_verified_at_utc: "2026-12-17T09:00:00Z",
          last_auth_at_utc: "2026-12-17T09:50:00Z",
          deleted_at_utc: null,
        },
      ],
      rowCount: 1,
    });

    await expect(
      requireAdminMfaActorFromRequest(new Request(`${APP_ORIGIN}/api/v1/auth/session`)),
    ).rejects.toMatchObject({ httpStatus: 403, code: "ADMIN_MFA_REQUIRED" });

    mockState.authImpl.mfa.getAuthenticatorAssuranceLevel.mockResolvedValue({
      data: { currentLevel: "aal2" },
      error: null,
    });
    mockState.dbQueryImpl.mockResolvedValueOnce({
      rows: [
        {
          id: USER_ID_ADMIN,
          platform_role: "ADMIN",
          mfa_enabled: true,
          email_verified_at_utc: "2026-12-17T09:00:00Z",
          last_auth_at_utc: "2026-12-17T09:50:00Z",
          deleted_at_utc: null,
        },
      ],
      rowCount: 1,
    });

    const admin = await requireAdminMfaActorFromRequest(
      new Request(`${APP_ORIGIN}/api/v1/auth/session`),
    );
    expect(admin.platformRole).toBe("ADMIN");
    expect(admin.mfaVerified).toBe(true);

    mockState.dbQueryImpl.mockResolvedValueOnce({ rows: [], rowCount: 0 });
    const missingDbActor = await getActorContextFromRequest(
      new Request(`${APP_ORIGIN}/api/v1/auth/session`),
    );
    expect(missingDbActor.authenticated).toBe(false);
  });
});
describe("Http errors, Cookie jar, CSRF Origin/Host, and Rate Limiter", () => {
  it("maps OakHttpError and unknown errors to safe OakErrorEnvelope without PII", () => {
    const customErr = new OakHttpError({
      code: OAK_ERROR_CODES.CONFLICT,
      httpStatus: 409,
      messageKey: "oak.errors.conflict",
      userMessageEs: "Conflicto controlado.",
      missingChecklistItems: [
        {
          itemKey: "regulation_summary",
          section: "reglamento",
          userMessageEs: "Añade un resumen.",
        },
      ],
    });
    const mappedCustom = toOakErrorEnvelope(customErr, CORRELATION_ID);
    expect(mappedCustom.httpStatus).toBe(409);
    expect(mappedCustom.envelope.missingChecklistItems).toHaveLength(1);

    const unknownMapped = toOakErrorEnvelope(new Error("Secret DB detail"), CORRELATION_ID);
    expect(unknownMapped.httpStatus).toBe(500);
    expect(unknownMapped.envelope.code).toBe("INTERNAL_ERROR");
    expect(JSON.stringify(unknownMapped.envelope)).not.toContain("Secret DB detail");

    const schema = z.object({
      email: z.string(),
      password: z.string(),
      acceptPrivacyPolicy: z.literal(true),
      privacyConsentVersion: z.string(),
      returnTo: z.string(),
      extraField: z.string(),
    });
    const parsed = schema.safeParse({});
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      const fieldErrors = zodIssuesToFieldErrors([...parsed.error.issues, parsed.error.issues[0]!]);
      expect(fieldErrors.map((f) => f.field)).toEqual([
        "email",
        "password",
        "acceptPrivacyPolicy",
        "privacyConsentVersion",
        "returnTo",
        "extraField",
      ]);
    }

    const env = createOakErrorEnvelope({
      code: "VALIDATION_ERROR",
      httpStatus: 422,
      messageKey: "oak.errors.validation.failed",
      userMessageEs: "Revisa los campos.",
      correlationId: CORRELATION_ID,
    });
    expect(env.correlationId).toBe(CORRELATION_ID);
  });

  it("hardens SSR cookies (HttpOnly, SameSite=Lax, Secure on HTTPS/prod) and parses headers", () => {
    expect(parseCookieHeader(null)).toEqual([]);
    expect(parseCookieHeader("sb-oak-auth-token=abc%3D123; badpart; =novalue")).toEqual([
      { name: "sb-oak-auth-token", value: "abc=123" },
    ]);

    expect(shouldUseSecureCookie("http://127.0.0.1:3000/api", undefined, APP_ORIGIN, "test")).toBe(
      false,
    );
    expect(
      shouldUseSecureCookie("http://127.0.0.1:3000/api", undefined, APP_ORIGIN, "production"),
    ).toBe(true);
    expect(
      shouldUseSecureCookie(
        "http://127.0.0.1:3000/api",
        undefined,
        "https://app.oak.invalid",
        "local",
      ),
    ).toBe(true);
    expect(
      shouldUseSecureCookie(
        "http://127.0.0.1:3000/api",
        new Headers({ "x-forwarded-proto": "https" }),
        APP_ORIGIN,
        "local",
      ),
    ).toBe(true);
    expect(shouldUseSecureCookie("https://app.oak.invalid/api")).toBe(true);

    const jar = createRequestCookieJar(
      new Request("https://app.oak.invalid/api/v1/auth/login", {
        headers: { cookie: "sb-oak-auth-token=old; other=keep" },
      }),
      { appUrl: "https://app.oak.invalid", appEnv: "production" },
    );
    expect(jar.getAll()).toHaveLength(2);
    jar.setAll([
      {
        name: "sb-oak-auth-token",
        value: "new-val",
        options: { httpOnly: false, sameSite: "none" },
      },
    ]);
    expect(jar.getPendingCookies()[0]?.options.httpOnly).toBe(true);
    expect(jar.getPendingCookies()[0]?.options.sameSite).toBe("lax");
    expect(jar.getPendingCookies()[0]?.options.secure).toBe(true);
    jar.clearAuthCookies();
    const cleared = jar.getPendingCookies().find((c) => c.name === "sb-oak-auth-token");
    expect(cleared?.options.maxAge).toBe(0);
    expect(jar.getAll().some((c) => c.name === "sb-oak-auth-token")).toBe(false);
  });

  it("validates CSRF Origin, Host, Referer, and Sec-Fetch-Site", () => {
    expect(() =>
      assertSameOriginMutation(
        makeJsonPostRequest("/api/v1/auth/login", {}, { origin: APP_ORIGIN }),
      ),
    ).not.toThrow();

    expect(() =>
      assertSameOriginMutation(
        new Request(insecureHttpLocalhost, {
          method: "POST",
          headers: { origin: "http://localhost:3000", host: "localhost:3000" },
        }),
        { allowedOrigin: APP_ORIGIN, appEnv: "local" },
      ),
    ).not.toThrow();

    const badRequests = [
      new Request(`${APP_ORIGIN}/api/v1/auth/login`, {
        method: "POST",
        headers: { origin: "https://evil.invalid", host: "127.0.0.1:3000" },
      }),
      new Request(`${APP_ORIGIN}/api/v1/auth/login`, {
        method: "POST",
        headers: { origin: "null", host: "127.0.0.1:3000" },
      }),
      new Request(`${APP_ORIGIN}/api/v1/auth/login`, {
        method: "POST",
        headers: { origin: "not-a-url", host: "127.0.0.1:3000" },
      }),
      new Request(`${APP_ORIGIN}/api/v1/auth/login`, {
        method: "POST",
        headers: { "sec-fetch-site": "cross-site", origin: APP_ORIGIN },
      }),
      new Request(`${APP_ORIGIN}/api/v1/auth/login`, {
        method: "POST",
        headers: { host: "evil.invalid" },
      }),
      new Request(`${APP_ORIGIN}/api/v1/auth/login`, {
        method: "POST",
        headers: { referer: "https://evil.invalid/page", host: "127.0.0.1:3000" },
      }),
    ];

    for (const req of badRequests) {
      expect(() => assertSameOriginMutation(req)).toThrowError(/origen no autorizado/i);
    }

    const deployedOrigin = "https://staging.oak-platform.invalid";
    for (const deployedEnv of ["preview", "staging", "production"] as const) {
      expect(() =>
        assertSameOriginMutation(
          new Request(`${deployedOrigin}/api/v1/auth/login`, {
            method: "POST",
            headers: { "sec-fetch-site": "same-origin", host: "staging.oak-platform.invalid" },
          }),
          { allowedOrigin: deployedOrigin, appEnv: deployedEnv },
        ),
      ).not.toThrow();

      expect(() =>
        assertSameOriginMutation(
          new Request(`${deployedOrigin}/api/v1/auth/login`, {
            method: "POST",
            headers: {
              referer: `${deployedOrigin}/entrar`,
              host: "staging.oak-platform.invalid",
            },
          }),
          { allowedOrigin: deployedOrigin, appEnv: deployedEnv },
        ),
      ).not.toThrow();

      const deployedBadRequests = [
        new Request(`${deployedOrigin}/api/v1/auth/login`, {
          method: "POST",
          headers: { host: "staging.oak-platform.invalid" },
        }),
        new Request(`${deployedOrigin}/api/v1/auth/login`, {
          method: "POST",
          headers: { "sec-fetch-site": "cross-site", host: "staging.oak-platform.invalid" },
        }),
        new Request(`${deployedOrigin}/api/v1/auth/login`, {
          method: "POST",
          headers: { "sec-fetch-site": "same-site", host: "staging.oak-platform.invalid" },
        }),
        new Request(`${deployedOrigin}/api/v1/auth/login`, {
          method: "POST",
          headers: { "sec-fetch-site": "none", host: "staging.oak-platform.invalid" },
        }),
        new Request(`${deployedOrigin}/api/v1/auth/login`, {
          method: "POST",
          headers: {
            "sec-fetch-site": "same-site",
            origin: deployedOrigin,
            host: "staging.oak-platform.invalid",
          },
        }),
        new Request(`${deployedOrigin}/api/v1/auth/login`, {
          method: "POST",
          headers: {
            "sec-fetch-site": "none",
            origin: deployedOrigin,
            host: "staging.oak-platform.invalid",
          },
        }),
        new Request(`${deployedOrigin}/api/v1/auth/login`, {
          method: "POST",
          headers: {
            "sec-fetch-site": "",
            host: "staging.oak-platform.invalid",
          },
        }),
        new Request(`${deployedOrigin}/api/v1/auth/login`, {
          method: "POST",
          headers: {
            referer: "not-a-valid-url",
            host: "staging.oak-platform.invalid",
          },
        }),
      ];

      for (const req of deployedBadRequests) {
        try {
          assertSameOriginMutation(req, { allowedOrigin: deployedOrigin, appEnv: deployedEnv });
          expect.fail("Expected forbiddenOriginError (403 FORBIDDEN)");
        } catch (error) {
          expect(error).toMatchObject({
            httpStatus: 403,
            code: "FORBIDDEN",
            messageKey: "oak.errors.authz.csrfOriginForbidden",
          });
        }
      }
    }

    expect(() =>
      assertSameOriginMutation(
        new Request(`${APP_ORIGIN}/api/v1/auth/login`, {
          method: "POST",
          headers: { host: "127.0.0.1:3000" },
        }),
        { allowedOrigin: APP_ORIGIN, appEnv: "test" },
      ),
    ).not.toThrow();
    expect(() =>
      assertSameOriginMutation(
        new Request(`${APP_ORIGIN}/api/v1/auth/login`, {
          method: "POST",
          headers: { "sec-fetch-site": "same-site", host: "127.0.0.1:3000" },
        }),
        { allowedOrigin: APP_ORIGIN, appEnv: "local" },
      ),
    ).toThrowError(/origen no autorizado/i);
  });

  it("rate-limits with hashed identifiers, window reset, and bounded buckets", () => {
    let fakeTime = 1_000_000;
    const limiter = createInMemoryRateLimiter({ now: () => fakeTime, maxEntries: 2 });
    const policy = { policyId: "test-2rpm", maxRequests: 2, windowMs: 60_000 };

    const hash = hashRateLimitIdentifier("Atleta@oak.invalid");
    expect(hash).not.toContain("atleta");
    expect(hash).toHaveLength(64);

    expect(limiter.consume("k1", policy).allowed).toBe(true);
    expect(limiter.consume("k1", policy).allowed).toBe(true);
    const blocked = limiter.consume("k1", policy);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBe(60);

    expect(limiter.consume("k2", policy).allowed).toBe(true);
    expect(limiter.consume("k3", policy).allowed).toBe(true);

    fakeTime += 61_000;
    expect(limiter.consume("k1", policy).allowed).toBe(true);

    expect(extractClientIp(new Headers({ "x-forwarded-for": "198.51.100.1, 10.0.0.1" }))).toBe(
      "198.51.100.1",
    );
    expect(extractClientIp(new Headers({ "x-real-ip": "198.51.100.2" }))).toBe("198.51.100.2");
    expect(extractClientIp(undefined)).toBe("127.0.0.1");
  });
});

describe("Auth Route Handlers (TM-07 parity, cookies HttpOnly, 429, CSRF, reauth)", () => {
  it("POST /api/v1/auth/register enforces TM-07 202 neutral parity without Set-Cookie and rejects authenticated callers", async () => {
    const newUserId = "20000000-0000-4000-8000-000000000099";
    mockState.authImpl.signUp
      .mockResolvedValueOnce({
        data: { user: { id: newUserId, identities: [{ id: "id-1" }], email_confirmed_at: null } },
        error: null,
      })
      .mockResolvedValueOnce({
        data: { user: { id: newUserId, identities: [], email_confirmed_at: null } },
        error: null,
      })
      .mockResolvedValueOnce({
        data: { user: null },
        error: { code: "user_already_exists", status: 422, message: "already exists" },
      });

    const payload = {
      email: "nuevo.atleta@oak.invalid",
      password: SYNTHETIC_PASS,
      acceptPrivacyPolicy: true,
      privacyConsentVersion: "v1.0-synthetic",
      returnTo: "/explorar?disciplina=trail",
    };

    const resNew = await registerPost(
      makeJsonPostRequest("/api/v1/auth/register", payload, {
        [CORRELATION_ID_HEADER]: CORRELATION_ID,
      }),
    );
    const resDupObfuscated = await registerPost(
      makeJsonPostRequest("/api/v1/auth/register", payload, {
        [CORRELATION_ID_HEADER]: CORRELATION_ID,
      }),
    );
    const resDupError = await registerPost(
      makeJsonPostRequest("/api/v1/auth/register", payload, {
        [CORRELATION_ID_HEADER]: CORRELATION_ID,
      }),
    );

    expect(resNew.status).toBe(202);
    expect(resDupObfuscated.status).toBe(202);
    expect(resDupError.status).toBe(202);

    const bodyNew = await resNew.json();
    const bodyDupObfuscated = await resDupObfuscated.json();
    const bodyDupError = await resDupError.json();
    expect(bodyNew).toEqual(bodyDupObfuscated);
    expect(bodyNew).toEqual(bodyDupError);
    expect(bodyNew.status).toBe("ACCEPTED_NEUTRAL");
    expect(bodyNew.safeReturnTo).toBe("/explorar?disciplina=trail");

    expect(resNew.headers.get("set-cookie")).toBeNull();
    expect(resDupObfuscated.headers.get("set-cookie")).toBeNull();
    expect(resNew.headers.get("cache-control")).toBe("no-store");
    expect(resNew.headers.get(CORRELATION_ID_HEADER)).toBe(CORRELATION_ID);
    expect(resNew.headers.get(CORRELATION_ID_ALIAS_HEADER)).toBe(CORRELATION_ID);

    mockState.authImpl.getUser.mockResolvedValueOnce({
      data: {
        user: {
          id: USER_ID_A,
          email: "atleta@oak.invalid",
          email_confirmed_at: "2026-12-17T09:00:00Z",
        },
      },
      error: null,
    });
    const resAlreadyAuth = await registerPost(
      makeJsonPostRequest("/api/v1/auth/register", payload),
    );
    expect(resAlreadyAuth.status).toBe(403);

    const resInvalid = await registerPost(
      makeJsonPostRequest("/api/v1/auth/register", { ...payload, acceptPrivacyPolicy: false }),
    );
    expect(resInvalid.status).toBe(422);

    const resMalformed = await registerPost(
      makeJsonPostRequest("/api/v1/auth/register", "{bad-json"),
    );
    expect(resMalformed.status).toBe(400);

    for (let i = 0; i < 5; i += 1) {
      await registerPost(makeJsonPostRequest("/api/v1/auth/register", payload));
    }
    const resRateLimited = await registerPost(
      makeJsonPostRequest("/api/v1/auth/register", payload),
    );
    expect(resRateLimited.status).toBe(429);
    expect(Number(resRateLimited.headers.get("retry-after"))).toBeGreaterThanOrEqual(1);
    const rateLimitedBody = (await resRateLimited.json()) as { code: string };
    expect(rateLimitedBody.code).toBe("TOO_MANY_REQUESTS");
  });

  it("POST /api/v1/auth/login returns identical 401 AUTH_INVALID_CREDENTIALS for unknown, wrong password, and unverified", async () => {
    mockState.authImpl.signInWithPassword.mockResolvedValueOnce({
      data: { user: null },
      error: { message: "Invalid login credentials" },
    });
    const resWrong = await loginPost(
      makeJsonPostRequest("/api/v1/auth/login", {
        email: "desconocido@oak.invalid",
        password: SYNTHETIC_PASS,
      }),
    );

    mockState.authImpl.signInWithPassword.mockResolvedValueOnce({
      data: {
        user: { id: USER_ID_A, email: "sin.verificar@oak.invalid", email_confirmed_at: null },
      },
      error: null,
    });
    const resUnverified = await loginPost(
      makeJsonPostRequest("/api/v1/auth/login", {
        email: "sin.verificar@oak.invalid",
        password: SYNTHETIC_PASS,
      }),
    );

    expect(resWrong.status).toBe(401);
    expect(resUnverified.status).toBe(401);
    const wrongJson = (await resWrong.json()) as Record<string, unknown>;
    const unverifiedJson = (await resUnverified.json()) as Record<string, unknown>;
    expect(wrongJson.code).toBe("AUTH_INVALID_CREDENTIALS");
    expect(unverifiedJson.code).toBe("AUTH_INVALID_CREDENTIALS");
    expect(wrongJson.userMessageEs).toBe(unverifiedJson.userMessageEs);
    expect(wrongJson.messageKey).toBe(unverifiedJson.messageKey);
  });

  it("POST /api/v1/auth/login sets HttpOnly SameSite=Lax cookies, zero tokens in body, applies FAVOURITE_SAVE, and enforces CSRF/429", async () => {
    mockState.authImpl.signInWithPassword.mockResolvedValue({
      data: {
        user: {
          id: USER_ID_A,
          email: "atleta@oak.invalid",
          email_confirmed_at: "2026-12-17T08:00:00Z",
        },
      },
      error: null,
    });
    mockState.dbQueryImpl.mockImplementation(async (sql: string) => {
      if (sql.includes("FROM public.users")) {
        return {
          rows: [
            {
              id: USER_ID_A,
              platform_role: "ATHLETE",
              mfa_enabled: false,
              email_verified_at_utc: "2026-12-17T08:00:00Z",
              last_auth_at_utc: null,
              deleted_at_utc: null,
            },
          ],
          rowCount: 1,
        };
      }
      if (sql.includes("INSERT INTO public.favourites")) {
        return { rows: [{ applied: true }], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    });

    const resOk = await loginPost(
      makeJsonPostRequest("/api/v1/auth/login", {
        email: "atleta@oak.invalid",
        password: SYNTHETIC_PASS,
        returnTo: "/",
        pendingIntent: { type: "FAVOURITE_SAVE", eventId: EVENT_ID_1 },
      }),
    );

    expect(resOk.status).toBe(200);
    expect(resOk.headers.get("cache-control")).toBe("no-store");
    const setCookie = resOk.headers.get("set-cookie") ?? "";
    expect(setCookie).toContain("HttpOnly");
    expect(setCookie.toLowerCase()).toContain("samesite=lax");

    const okBody = (await resOk.json()) as Record<string, unknown>;
    expect(okBody).toEqual({
      authenticated: true,
      redirectTo: "/",
      favouriteIntentApplied: true,
    });
    const serialized = JSON.stringify(okBody).toLowerCase();
    expect(serialized).not.toContain("access_token");
    expect(serialized).not.toContain("refresh_token");
    expect(serialized).not.toContain("atleta@oak.invalid");

    const resCsrf = await loginPost(
      makeJsonPostRequest(
        "/api/v1/auth/login",
        { email: "atleta@oak.invalid", password: SYNTHETIC_PASS },
        { origin: "https://attacker.invalid" },
      ),
    );
    expect(resCsrf.status).toBe(403);

    for (let i = 0; i < 9; i += 1) {
      await loginPost(
        makeJsonPostRequest("/api/v1/auth/login", {
          email: "atleta@oak.invalid",
          password: SYNTHETIC_PASS,
        }),
      );
    }
    const resRateLimit = await loginPost(
      makeJsonPostRequest("/api/v1/auth/login", {
        email: "atleta@oak.invalid",
        password: SYNTHETIC_PASS,
      }),
    );
    expect(resRateLimit.status).toBe(429);
    expect(Number(resRateLimit.headers.get("retry-after"))).toBeGreaterThanOrEqual(1);
  });

  it("POST /api/v1/auth/recover returns identical 202 neutral response and enforces 5rpm rate limit", async () => {
    const res1 = await recoverPost(
      makeJsonPostRequest("/api/v1/auth/recover", { email: "existe@oak.invalid" }),
    );
    const res2 = await recoverPost(
      makeJsonPostRequest("/api/v1/auth/recover", { email: "noexiste@oak.invalid" }),
    );
    expect(res1.status).toBe(202);
    expect(res2.status).toBe(202);
    expect(await res1.json()).toEqual(await res2.json());

    for (let i = 0; i < 4; i += 1) {
      await recoverPost(
        makeJsonPostRequest("/api/v1/auth/recover", { email: "existe@oak.invalid" }),
      );
    }
    const res429 = await recoverPost(
      makeJsonPostRequest("/api/v1/auth/recover", { email: "existe@oak.invalid" }),
    );
    expect(res429.status).toBe(429);
  });

  it("POST /api/v1/auth/logout, GET /api/v1/auth/session, and POST /api/v1/auth/reauth manage session lifecycle without leaking PII", async () => {
    const stdoutSpy = vi.spyOn(process.stdout, "write");

    const resAnonLogout = await logoutPost(makeJsonPostRequest("/api/v1/auth/logout", {}));
    expect(resAnonLogout.status).toBe(401);

    const resAnonSession = await sessionGet(new Request(`${APP_ORIGIN}/api/v1/auth/session`));
    expect(resAnonSession.status).toBe(200);
    expect(resAnonSession.headers.get("cache-control")).toBe("no-store");
    expect(await resAnonSession.json()).toEqual({
      authenticated: false,
      userId: null,
      platformRole: null,
      mfaVerified: false,
      recentAuthValid: false,
      showProSwitcher: false,
      activeOrganizations: [],
    });

    const resAnonReauth = await reauthPost(
      makeJsonPostRequest("/api/v1/auth/reauth", { password: SYNTHETIC_PASS }),
    );
    expect(resAnonReauth.status).toBe(401);

    mockState.authImpl.getUser.mockResolvedValue({
      data: {
        user: {
          id: USER_ID_A,
          email: "atleta.sesion@oak.invalid",
          email_confirmed_at: "2026-12-17T08:00:00Z",
        },
      },
      error: null,
    });
    mockState.dbQueryImpl.mockImplementation(async (sql: string) => {
      if (sql.includes("FROM public.users")) {
        return {
          rows: [
            {
              id: USER_ID_A,
              platform_role: "ATHLETE",
              mfa_enabled: false,
              email_verified_at_utc: "2026-12-17T08:00:00Z",
              last_auth_at_utc: new Date().toISOString(),
              deleted_at_utc: null,
            },
          ],
          rowCount: 1,
        };
      }
      if (sql.includes("FROM public.organization_memberships")) {
        return {
          rows: [
            {
              organization_id: ORG_ID_1,
              slug: "club-lozoya",
              display_name: "Club Lozoya",
              org_role: "ORG_OWNER",
            },
          ],
          rowCount: 1,
        };
      }
      return { rows: [], rowCount: 0 };
    });

    const resAuthSession = await sessionGet(new Request(`${APP_ORIGIN}/api/v1/auth/session`));
    expect(resAuthSession.status).toBe(200);
    const sessionBody = (await resAuthSession.json()) as Record<string, unknown>;
    expect(sessionBody.authenticated).toBe(true);
    expect(sessionBody.userId).toBe(USER_ID_A);
    expect(sessionBody.showProSwitcher).toBe(true);
    expect(sessionBody.recentAuthValid).toBe(true);

    mockState.authImpl.signInWithPassword.mockResolvedValueOnce({
      data: { user: null },
      error: { message: "bad password" },
    });
    const resReauthWrong = await reauthPost(
      makeJsonPostRequest("/api/v1/auth/reauth", { password: "WrongPassword123!" }),
    );
    expect(resReauthWrong.status).toBe(401);

    mockState.authImpl.signInWithPassword.mockResolvedValueOnce({
      data: {
        user: {
          id: USER_ID_A,
          email: "atleta.sesion@oak.invalid",
          email_confirmed_at: "2026-12-17T08:00:00Z",
        },
      },
      error: null,
    });
    const resReauthOk = await reauthPost(
      makeJsonPostRequest("/api/v1/auth/reauth", { password: SYNTHETIC_PASS }),
    );
    expect(resReauthOk.status).toBe(200);
    const reauthBody = (await resReauthOk.json()) as Record<string, unknown>;
    expect(reauthBody.reauthenticated).toBe(true);
    expect(reauthBody.recentAuthValid).toBe(true);
    expect(resReauthOk.headers.get("set-cookie")).toContain("HttpOnly");

    const resLogoutOk = await logoutPost(makeJsonPostRequest("/api/v1/auth/logout", {}));
    expect(resLogoutOk.status).toBe(200);
    expect(await resLogoutOk.json()).toEqual({ authenticated: false, redirectTo: "/" });
    expect(resLogoutOk.headers.get("set-cookie")).toContain("Max-Age=0");
    expect(isValidCorrelationId(resLogoutOk.headers.get(CORRELATION_ID_HEADER))).toBe(true);

    const allLogs = stdoutSpy.mock.calls.map((c) => String(c[0])).join("\n");
    expect(allLogs).not.toContain("atleta.sesion@oak.invalid");
    expect(allLogs).not.toContain(SYNTHETIC_PASS);
    expect(allLogs).not.toContain("synthetic-ssr-cookie-payload");
  });

  it("verifies createSupabaseSsrAuthGateway directly with clean mock client", async () => {
    const jar = createRequestCookieJar(new Request(`${APP_ORIGIN}/api/v1/auth/login`));
    const mockSignOut = vi
      .fn()
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValue({ error: null });
    const gateway = createSupabaseSsrAuthGateway({
      cookies: jar,
      supabaseUrl: "http://127.0.0.1:54321",
      supabaseAnonKey: "synthetic-anon",
      isSecureCookie: false,
      clientFactory: () =>
        ({
          auth: {
            getUser: async () => ({ data: { user: null }, error: { message: "no session" } }),
            signUp: async () => ({ data: { user: null }, error: { message: "rate limit" } }),
            signInWithPassword: async () => ({ data: { user: null }, error: { message: "bad" } }),
            resetPasswordForEmail: async () => {
              throw new Error("network");
            },
            signOut: mockSignOut,
            mfa: {
              getAuthenticatorAssuranceLevel: async () => {
                throw new Error("no mfa");
              },
            },
          },
        }) as unknown as ReturnType<
          NonNullable<Parameters<typeof createSupabaseSsrAuthGateway>[0]["clientFactory"]>
        >,
    });

    expect(await gateway.getSessionUser()).toBeNull();
    expect(await gateway.signUp({ email: "a@oak.invalid", password: SYNTHETIC_PASS })).toEqual({
      kind: "existing_obfuscated",
    });
    expect(
      await gateway.signInWithPassword({ email: "a@oak.invalid", password: SYNTHETIC_PASS }),
    ).toEqual({ ok: false, reason: "INVALID_CREDENTIALS" });
    await expect(
      gateway.resetPasswordForEmail({ email: "a@oak.invalid" }),
    ).resolves.toBeUndefined();
    await gateway.signOut();
    expect(mockSignOut).toHaveBeenCalledTimes(2);
  });

  it("exercises remaining application, repository, domain, and route error branches for >= 95% coverage", async () => {
    const fixedNow = new Date("2026-12-17T10:00:00.000Z");
    const repo = createPgUserRepository();
    const rateLimiter = createInMemoryRateLimiter();

    expect(validateSafeInternalReturnTo("/explorar?q=test%0a").valid).toBe(false);
    expect(validateSafeInternalReturnTo("/explorar?q=a%2f%2fb").valid).toBe(false);
    expect(validateSafeInternalReturnTo("/explorar?q=http%3Aevil").valid).toBe(false);
    expect(validateSafeInternalReturnTo("/%65xplorar").valid).toBe(false);

    const athleteActor = buildAuthenticatedActorContext({
      userId: USER_ID_A,
      platformRole: "ATHLETE",
      mfaVerified: false,
      lastAuthAtUtc: fixedNow.toISOString(),
      activeOrganizations: [],
      nowUtc: fixedNow,
    });
    const { assertAdminMfaActor } = await import("@/modules/identity");
    expect(() => assertAdminMfaActor(athleteActor)).toThrowError(/permisos/i);

    mockState.dbQueryImpl.mockResolvedValueOnce({
      rows: [
        {
          id: USER_ID_A,
          platform_role: "ATHLETE",
          mfa_enabled: false,
          email_verified_at_utc: new Date("2026-12-17T08:00:00.000Z"),
          last_auth_at_utc: "not-a-valid-date",
          deleted_at_utc: null,
        },
      ],
      rowCount: 1,
    });
    mockState.dbQueryImpl.mockResolvedValueOnce({ rows: [], rowCount: 0 });
    const profileWithDate = await repo.findActorProfileByUserId(USER_ID_A);
    expect(profileWithDate?.emailVerifiedAtUtc).toBe("2026-12-17T08:00:00.000Z");
    expect(profileWithDate?.lastAuthAtUtc).toBeNull();

    mockState.dbQueryImpl.mockResolvedValueOnce({
      rows: [
        {
          id: USER_ID_A,
          platform_role: "ATHLETE",
          mfa_enabled: false,
          email_verified_at_utc: null,
          last_auth_at_utc: null,
          deleted_at_utc: "2026-12-17T09:00:00Z",
        },
      ],
      rowCount: 1,
    });
    expect(await repo.findActorProfileByUserId(USER_ID_A)).toBeNull();

    await repo.recordLogoutAudit({
      userId: USER_ID_ADMIN,
      platformRole: "ADMIN",
      correlationId: CORRELATION_ID,
      nowUtc: fixedNow.toISOString(),
    });
    await repo.recordRecoveryAudit({
      userId: USER_ID_ADMIN,
      platformRole: "ADMIN",
      correlationId: CORRELATION_ID,
      nowUtc: fixedNow.toISOString(),
    });
    await repo.recordRecoveryAudit({
      userId: USER_ID_A,
      platformRole: "ATHLETE",
      correlationId: CORRELATION_ID,
      nowUtc: fixedNow.toISOString(),
    });

    const {
      loginWithPassword,
      logoutSession,
      reauthenticateSession,
      registerAthleteAccount,
      requestPasswordRecovery,
    } = await import("@/modules/identity");

    const fakeGateway = {
      getSessionUser: vi.fn().mockResolvedValue({
        userId: USER_ID_A,
        email: "atleta@oak.invalid",
        emailVerifiedAtUtc: "2026-12-17T08:00:00Z",
        aal2Verified: false,
      }),
      signUp: vi.fn().mockResolvedValue({ kind: "existing_obfuscated" as const }),
      signInWithPassword: vi.fn().mockResolvedValue({
        ok: true as const,
        userId: USER_ID_A,
        email: "atleta@oak.invalid",
        emailVerifiedAtUtc: "2026-12-17T08:00:00Z",
        aal2Verified: false,
      }),
      resetPasswordForEmail: vi.fn().mockResolvedValue(undefined),
      signOut: vi.fn().mockResolvedValue(undefined),
    };

    const fakeRepoNullProfile = {
      findActorProfileByUserId: vi.fn().mockResolvedValue(null),
      recordUserRegistrationAndConsent: vi.fn().mockResolvedValue(undefined),
      recordSuccessfulLogin: vi.fn().mockResolvedValue(null),
      recordLogoutAudit: vi.fn().mockResolvedValue(undefined),
      recordRecoveryAudit: vi.fn().mockResolvedValue(undefined),
      applyFavouriteSaveIntent: vi.fn().mockResolvedValue(false),
    };

    await expect(
      loginWithPassword(
        { email: "atleta@oak.invalid", password: SYNTHETIC_PASS },
        {
          authGateway: fakeGateway,
          userRepository: fakeRepoNullProfile,
          rateLimiter,
          clientIp: "127.0.0.1",
          correlationId: CORRELATION_ID,
          nowUtc: fixedNow,
        },
      ),
    ).rejects.toMatchObject({ httpStatus: 401, code: "AUTH_INVALID_CREDENTIALS" });
    expect(fakeGateway.signOut).toHaveBeenCalled();

    await expect(
      reauthenticateSession(
        { password: SYNTHETIC_PASS },
        {
          authGateway: fakeGateway,
          userRepository: fakeRepoNullProfile,
          rateLimiter,
          clientIp: "127.0.0.1",
          correlationId: CORRELATION_ID,
          nowUtc: fixedNow,
        },
      ),
    ).rejects.toMatchObject({ httpStatus: 401, code: "UNAUTHORIZED" });

    await expect(
      logoutSession({
        authGateway: fakeGateway,
        userRepository: fakeRepoNullProfile,
        rateLimiter,
        correlationId: CORRELATION_ID,
        nowUtc: fixedNow,
      }),
    ).resolves.toEqual({ authenticated: false, redirectTo: "/" });

    const fakeRepoAthlete = {
      ...fakeRepoNullProfile,
      findActorProfileByUserId: vi.fn().mockResolvedValue({
        userId: USER_ID_A,
        platformRole: "ATHLETE" as const,
        mfaEnabled: false,
        emailVerifiedAtUtc: "2026-12-17T08:00:00Z",
        lastAuthAtUtc: fixedNow.toISOString(),
        activeOrganizations: [],
      }),
    };
    await requestPasswordRecovery(
      { email: "atleta@oak.invalid" },
      {
        authGateway: fakeGateway,
        userRepository: fakeRepoAthlete,
        rateLimiter,
        clientIp: "127.0.0.1",
        correlationId: CORRELATION_ID,
        appUrl: APP_ORIGIN,
        nowUtc: fixedNow,
      },
    );
    expect(fakeRepoAthlete.recordRecoveryAudit).toHaveBeenCalledTimes(1);

    fakeRepoAthlete.findActorProfileByUserId.mockRejectedValueOnce(new Error("db read glitch"));
    await expect(
      requestPasswordRecovery(
        { email: "atleta2@oak.invalid" },
        {
          authGateway: fakeGateway,
          userRepository: fakeRepoAthlete,
          rateLimiter,
          clientIp: "127.0.0.1",
          correlationId: CORRELATION_ID,
          appUrl: APP_ORIGIN,
          nowUtc: fixedNow,
        },
      ),
    ).resolves.toMatchObject({ status: "ACCEPTED_NEUTRAL" });

    fakeRepoAthlete.recordRecoveryAudit.mockRejectedValueOnce(new Error("db audit glitch"));
    await expect(
      requestPasswordRecovery(
        { email: "atleta3@oak.invalid" },
        {
          authGateway: fakeGateway,
          userRepository: fakeRepoAthlete,
          rateLimiter,
          clientIp: "127.0.0.1",
          correlationId: CORRELATION_ID,
          appUrl: APP_ORIGIN,
          nowUtc: fixedNow,
        },
      ),
    ).resolves.toMatchObject({ status: "ACCEPTED_NEUTRAL" });

    fakeGateway.getSessionUser.mockResolvedValueOnce(null);
    await registerAthleteAccount(
      {
        email: "nuevo2@oak.invalid",
        password: SYNTHETIC_PASS,
        acceptPrivacyPolicy: true,
        privacyConsentVersion: "v1.0-synthetic",
      },
      {
        authGateway: fakeGateway,
        userRepository: fakeRepoAthlete,
        rateLimiter,
        clientIp: "127.0.0.1",
        correlationId: CORRELATION_ID,
        appUrl: APP_ORIGIN,
        nowUtc: fixedNow,
      },
    );

    const resEmptyBody = await loginPost(
      new Request(`${APP_ORIGIN}/api/v1/auth/login`, {
        method: "POST",
        headers: { origin: APP_ORIGIN, host: "127.0.0.1:3000" },
        body: "",
      }),
    );
    expect(resEmptyBody.status).toBe(400);

    const brokenTextReq = new Request(`${APP_ORIGIN}/api/v1/auth/login`, {
      method: "POST",
      headers: { origin: APP_ORIGIN, host: "127.0.0.1:3000" },
    });
    vi.spyOn(brokenTextReq, "text").mockRejectedValueOnce(new Error("stream closed"));
    const resBrokenStream = await loginPost(brokenTextReq);
    expect(resBrokenStream.status).toBe(400);

    mockState.authImpl.getUser.mockRejectedValueOnce(new Error("Unexpected Supabase outage"));
    const res500 = await sessionGet(new Request(`${APP_ORIGIN}/api/v1/auth/session`));
    expect(res500.status).toBe(500);
    expect((await res500.json()).code).toBe("INTERNAL_ERROR");
  });

  it("exercises user-repository deleted user guard directly", async () => {
    mockState.dbQueryImpl.mockResolvedValueOnce({
      rows: [
        {
          id: USER_ID_A,
          platform_role: "ATHLETE",
          mfa_enabled: false,
          email_verified_at_utc: "2026-12-17T08:00:00Z",
          last_auth_at_utc: "2026-12-17T08:00:00Z",
          deleted_at_utc: "2026-12-17T09:00:00Z",
        },
      ],
      rowCount: 1,
    });
    const repo = createPgUserRepository();
    const res = await repo.recordSuccessfulLogin({
      userId: USER_ID_A,
      emailVerifiedAtUtc: "2026-12-17T08:00:00Z",
      nowUtc: "2026-12-17T10:00:00Z",
      correlationId: CORRELATION_ID,
      aal2Verified: false,
    });
    expect(res).toBeNull();
  });
});
