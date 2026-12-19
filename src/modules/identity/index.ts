import {
  CORRELATION_ID_ALIAS_HEADER,
  CORRELATION_ID_HEADER,
  emitStructuredLog,
  resolveAppEnvLabel,
  resolveCorrelationId,
} from "@/modules/audit-observability";
import { toOakErrorEnvelope } from "@/shared/contracts/http-errors";
import { getPublicEnv } from "@/shared/public-env";
import { getCurrentActorSession } from "./application/get-current-session";
import {
  requireActor,
  requireAdminMfaActor,
  requireNonAdminActor,
} from "./application/require-actor";
import type { ActorContext, AuthenticatedActorContext } from "./domain/actor";
import { malformedRequestError } from "./domain/auth-errors";
import {
  type AuthRateLimiter,
  extractClientIp,
  getDefaultAuthRateLimiter,
} from "./infrastructure/rate-limiter";
import {
  assertSameOriginMutation,
  type AuthGateway,
  createRequestCookieJar,
  createSupabaseSsrAuthGateway,
  type RequestCookieJar,
  shouldUseSecureCookie,
} from "./infrastructure/supabase-ssr-auth-gateway";
import {
  createPgUserRepository,
  type IdentityUserRepository,
} from "./infrastructure/user-repository";

export {
  assertAdminMfaActor,
  assertAuthenticatedActor,
  assertNonAdminActor,
  assertRecentReauth,
  buildAuthenticatedActorContext,
  createAnonymousActorContext,
  DEFAULT_RECENT_REAUTH_WINDOW_MINUTES,
  isRecentAuthValid,
  ORG_ROLES,
  PLATFORM_ROLES,
  toActorSessionProjection,
  type ActiveOrganizationContext,
  type ActorContext,
  type ActorSessionProjection,
  type AnonymousActorContext,
  type AuthenticatedActorContext,
  type OrgRole,
  type PlatformRole,
} from "./domain/actor";
export {
  forbiddenAdminMfaRequiredError,
  forbiddenAlreadyAuthenticatedError,
  forbiddenOriginError,
  forbiddenRoleError,
  IdentityDomainError,
  invalidCredentialsError,
  malformedRequestError,
  NEUTRAL_RECOVER_NOTICE_ES,
  NEUTRAL_REGISTER_NOTICE_ES,
  rateLimitExceededError,
  recentReauthRequiredError,
  unauthorizedError,
  validationFailedError,
  type DomainFieldError,
} from "./domain/auth-errors";
export {
  DEFAULT_SAFE_RETURN_TO,
  isSafeInternalReturnTo,
  resolveSafeInternalReturnTo,
  SAFE_RETURN_TO_MAX_LENGTH,
  validateSafeInternalReturnTo,
  type SafeReturnToRejectionReason,
  type SafeReturnToValidationResult,
} from "./domain/return-to";
export {
  getCurrentActorSession,
  type GetCurrentSessionDependencies,
} from "./application/get-current-session";
export { loginWithPassword, type LoginPasswordDependencies } from "./application/login-password";
export { logoutSession, type LogoutSessionDependencies } from "./application/logout-session";
export {
  reauthenticateSession,
  type ReauthenticateSessionDependencies,
} from "./application/reauthenticate-session";
export {
  requestPasswordRecovery,
  type RecoverAccessDependencies,
} from "./application/recover-access";
export {
  registerAthleteAccount,
  type RegisterAthleteDependencies,
} from "./application/register-athlete";
export {
  requireActor,
  requireAdminMfaActor,
  requireNonAdminActor,
  requireRecentReauth,
} from "./application/require-actor";
export {
  assertAuthRateLimit,
  AUTH_RATE_LIMIT_POLICIES,
  createInMemoryRateLimiter,
  extractClientIp,
  getDefaultAuthRateLimiter,
  hashRateLimitIdentifier,
  resetAuthRateLimiterForTests,
  type AuthRateLimiter,
  type RateLimitPolicy,
  type RateLimitResult,
} from "./infrastructure/rate-limiter";
export {
  assertSameOriginMutation,
  createRequestCookieJar,
  createSupabaseSsrAuthGateway,
  OAK_AUTH_COOKIE_NAME,
  parseCookieHeader,
  shouldUseSecureCookie,
  type AuthGateway,
  type CookieEntry,
  type CookieToSet,
  type GatewaySessionUser,
  type GatewaySignInResult,
  type GatewaySignUpResult,
  type RequestCookieJar,
  type SupabaseServerClientFactory,
} from "./infrastructure/supabase-ssr-auth-gateway";
export {
  createPgUserRepository,
  type IdentityUserRepository,
  type RecordLoginInput,
  type RecordLogoutAuditInput,
  type RecordRecoveryAuditInput,
  type RecordRegistrationInput,
  type StoredActorProfile,
} from "./infrastructure/user-repository";

export interface IdentityRuntimeOverrides {
  readonly authGateway?: AuthGateway;
  readonly userRepository?: IdentityUserRepository;
  readonly rateLimiter?: AuthRateLimiter;
  readonly appUrl?: string;
  readonly appEnv?: string;
  readonly nowUtc?: Date;
}

export interface IdentityRouteContext {
  readonly authGateway: AuthGateway;
  readonly userRepository: IdentityUserRepository;
  readonly rateLimiter: AuthRateLimiter;
  readonly cookieJar: RequestCookieJar;
  readonly clientIp: string;
  readonly correlationId: string;
  readonly appUrl: string;
  readonly nowUtc: Date;
}

export interface IdentityRouteResult {
  readonly status: number;
  readonly body: unknown;
  readonly headers: Record<string, string>;
  readonly applyCookies: (response: {
    cookies: { set(name: string, value: string, options?: Record<string, unknown>): unknown };
  }) => void;
}

export interface ExecuteIdentityRouteOptions {
  readonly requireSameOrigin: boolean;
  readonly parseJsonBody: boolean;
  readonly successStatus: number;
  readonly overrides?: IdentityRuntimeOverrides;
  readonly run: (ctx: IdentityRouteContext, body: unknown) => Promise<unknown>;
}

function buildRouteContext(
  request: Request,
  correlationId: string,
  overrides?: IdentityRuntimeOverrides,
): IdentityRouteContext {
  const appEnv = overrides?.appEnv ?? resolveAppEnvLabel();
  const appUrl = overrides?.appUrl ?? getPublicEnv().NEXT_PUBLIC_APP_URL;
  const cookieJar = createRequestCookieJar(request, { appUrl, appEnv });
  const isSecureCookie = shouldUseSecureCookie(request.url, request.headers, appUrl, appEnv);

  const authGateway =
    overrides?.authGateway ??
    createSupabaseSsrAuthGateway({
      cookies: cookieJar,
      isSecureCookie,
    });

  const userRepository = overrides?.userRepository ?? createPgUserRepository();
  const rateLimiter = overrides?.rateLimiter ?? getDefaultAuthRateLimiter();
  const clientIp = extractClientIp(request.headers);
  const nowUtc = overrides?.nowUtc ?? new Date();

  return {
    authGateway,
    userRepository,
    rateLimiter,
    cookieJar,
    clientIp,
    correlationId,
    appUrl,
    nowUtc,
  };
}

async function parseJsonPayload(request: Request): Promise<unknown> {
  let rawText: string;
  try {
    rawText = await request.text();
  } catch {
    throw malformedRequestError();
  }

  if (rawText.trim().length === 0) {
    throw malformedRequestError();
  }

  try {
    return JSON.parse(rawText) as unknown;
  } catch {
    throw malformedRequestError();
  }
}

export async function executeIdentityRoute(
  request: Request,
  options: ExecuteIdentityRouteOptions,
): Promise<IdentityRouteResult> {
  const correlationId = resolveCorrelationId(request.headers);
  const baseHeaders: Record<string, string> = {
    "Cache-Control": "no-store",
    [CORRELATION_ID_HEADER]: correlationId,
    [CORRELATION_ID_ALIAS_HEADER]: correlationId,
  };

  let cookieJar: RequestCookieJar | null = null;

  try {
    const ctx = buildRouteContext(request, correlationId, options.overrides);
    cookieJar = ctx.cookieJar;

    if (options.requireSameOrigin) {
      assertSameOriginMutation(request, {
        allowedOrigin: ctx.appUrl,
        appEnv: options.overrides?.appEnv,
      });
    }

    const parsedBody = options.parseJsonBody ? await parseJsonPayload(request) : undefined;
    const responseBody = await options.run(ctx, parsedBody);

    return {
      status: options.successStatus,
      body: responseBody,
      headers: baseHeaders,
      applyCookies: (response) => ctx.cookieJar.applyToResponse(response),
    };
  } catch (error) {
    const mapped = toOakErrorEnvelope(error, correlationId);
    if (mapped.httpStatus >= 500) {
      emitStructuredLog({
        level: "error",
        event: "auth.route.internal_error",
        correlationId,
        metadataSafe: {
          statusCode: mapped.httpStatus,
          code: mapped.envelope.code,
        },
      });
    }

    const errorHeaders: Record<string, string> = {
      ...baseHeaders,
      ...(mapped.retryAfterSeconds !== undefined
        ? { "Retry-After": String(mapped.retryAfterSeconds) }
        : {}),
    };

    return {
      status: mapped.httpStatus,
      body: mapped.envelope,
      headers: errorHeaders,
      applyCookies: (response) => {
        cookieJar?.applyToResponse(response);
      },
    };
  }
}

export async function getActorContextFromRequest(
  request: Request,
  overrides?: IdentityRuntimeOverrides,
): Promise<ActorContext> {
  const correlationId = resolveCorrelationId(request.headers);
  const ctx = buildRouteContext(request, correlationId, overrides);
  return getCurrentActorSession({
    authGateway: ctx.authGateway,
    userRepository: ctx.userRepository,
    nowUtc: ctx.nowUtc,
  });
}

export async function requireActorFromRequest(
  request: Request,
  overrides?: IdentityRuntimeOverrides,
): Promise<AuthenticatedActorContext> {
  const correlationId = resolveCorrelationId(request.headers);
  const ctx = buildRouteContext(request, correlationId, overrides);
  return requireActor({
    authGateway: ctx.authGateway,
    userRepository: ctx.userRepository,
    nowUtc: ctx.nowUtc,
  });
}

export async function requireNonAdminActorFromRequest(
  request: Request,
  overrides?: IdentityRuntimeOverrides,
): Promise<AuthenticatedActorContext> {
  const correlationId = resolveCorrelationId(request.headers);
  const ctx = buildRouteContext(request, correlationId, overrides);
  return requireNonAdminActor({
    authGateway: ctx.authGateway,
    userRepository: ctx.userRepository,
    nowUtc: ctx.nowUtc,
  });
}

export async function requireAdminMfaActorFromRequest(
  request: Request,
  overrides?: IdentityRuntimeOverrides,
): Promise<AuthenticatedActorContext> {
  const correlationId = resolveCorrelationId(request.headers);
  const ctx = buildRouteContext(request, correlationId, overrides);
  return requireAdminMfaActor({
    authGateway: ctx.authGateway,
    userRepository: ctx.userRepository,
    nowUtc: ctx.nowUtc,
  });
}
