import { emitStructuredLog } from "@/modules/audit-observability";
import {
  ReauthenticateSessionRequestSchema,
  type ReauthenticateSessionResponse,
} from "@/shared/contracts/auth";
import { parseSchemaOrThrow } from "@/shared/contracts/http-errors";
import { DEFAULT_RECENT_REAUTH_WINDOW_MINUTES } from "../domain/actor";
import { invalidCredentialsError, unauthorizedError } from "../domain/auth-errors";
import {
  assertAuthRateLimit,
  AUTH_RATE_LIMIT_POLICIES,
  type AuthRateLimiter,
} from "../infrastructure/rate-limiter";
import type { AuthGateway } from "../infrastructure/supabase-ssr-auth-gateway";
import type { IdentityUserRepository } from "../infrastructure/user-repository";

export interface ReauthenticateSessionDependencies {
  readonly authGateway: AuthGateway;
  readonly userRepository: IdentityUserRepository;
  readonly rateLimiter: AuthRateLimiter;
  readonly clientIp: string;
  readonly correlationId: string;
  readonly nowUtc?: Date;
}

export async function reauthenticateSession(
  rawInput: unknown,
  deps: ReauthenticateSessionDependencies,
): Promise<ReauthenticateSessionResponse> {
  const nowUtc = deps.nowUtc ?? new Date();
  const nowIso = nowUtc.toISOString();

  const sessionUser = await deps.authGateway.getSessionUser();
  if (!sessionUser || !sessionUser.email) {
    throw unauthorizedError();
  }

  assertAuthRateLimit(
    deps.rateLimiter,
    `${deps.clientIp}:${sessionUser.userId}`,
    AUTH_RATE_LIMIT_POLICIES.REAUTH,
  );

  const input = parseSchemaOrThrow(ReauthenticateSessionRequestSchema, rawInput);

  const verifyResult = await deps.authGateway.signInWithPassword({
    email: sessionUser.email,
    password: input.password,
  });

  if (!verifyResult.ok || verifyResult.userId !== sessionUser.userId) {
    emitStructuredLog({
      level: "warn",
      event: "auth.reauth.denied",
      correlationId: deps.correlationId,
      timestampUtc: nowIso,
      metadataSafe: {
        route: "/api/v1/auth/reauth",
        statusCode: 401,
      },
    });
    throw invalidCredentialsError();
  }

  const updatedProfile = await deps.userRepository.recordSuccessfulLogin({
    userId: sessionUser.userId,
    emailVerifiedAtUtc: verifyResult.emailVerifiedAtUtc,
    nowUtc: nowIso,
    correlationId: deps.correlationId,
    aal2Verified: verifyResult.aal2Verified,
    isReauth: true,
  });

  if (!updatedProfile) {
    throw unauthorizedError();
  }

  const expiresAtIso = new Date(
    nowUtc.getTime() + DEFAULT_RECENT_REAUTH_WINDOW_MINUTES * 60_000,
  ).toISOString();

  emitStructuredLog({
    level: "info",
    event: "auth.reauth.succeeded",
    correlationId: deps.correlationId,
    timestampUtc: nowIso,
    metadataSafe: {
      route: "/api/v1/auth/reauth",
      statusCode: 200,
      platformRole: updatedProfile.platformRole,
    },
  });

  return {
    reauthenticated: true,
    lastAuthAtUtc: nowIso,
    recentAuthValid: true,
    recentAuthExpiresAtUtc: expiresAtIso,
  };
}
