import { emitStructuredLog } from "@/modules/audit-observability";
import { LoginPasswordRequestSchema, type LoginSuccessResponse } from "@/shared/contracts/auth";
import { parseSchemaOrThrow } from "@/shared/contracts/http-errors";
import { invalidCredentialsError } from "../domain/auth-errors";
import { DEFAULT_SAFE_RETURN_TO, resolveSafeInternalReturnTo } from "../domain/return-to";
import {
  assertAuthRateLimit,
  AUTH_RATE_LIMIT_POLICIES,
  type AuthRateLimiter,
  hashRateLimitIdentifier,
} from "../infrastructure/rate-limiter";
import type { AuthGateway } from "../infrastructure/supabase-ssr-auth-gateway";
import type { IdentityUserRepository } from "../infrastructure/user-repository";

export interface LoginPasswordDependencies {
  readonly authGateway: AuthGateway;
  readonly userRepository: IdentityUserRepository;
  readonly rateLimiter: AuthRateLimiter;
  readonly clientIp: string;
  readonly correlationId: string;
  readonly nowUtc?: Date;
}

export async function loginWithPassword(
  rawInput: unknown,
  deps: LoginPasswordDependencies,
): Promise<LoginSuccessResponse> {
  const nowUtc = deps.nowUtc ?? new Date();
  const nowIso = nowUtc.toISOString();

  const input = parseSchemaOrThrow(LoginPasswordRequestSchema, rawInput);
  const normalizedEmail = input.email.trim().toLowerCase();
  const rateLimitKey = `${deps.clientIp}:${hashRateLimitIdentifier(normalizedEmail)}`;

  assertAuthRateLimit(deps.rateLimiter, rateLimitKey, AUTH_RATE_LIMIT_POLICIES.LOGIN);

  const signInResult = await deps.authGateway.signInWithPassword({
    email: normalizedEmail,
    password: input.password,
  });

  if (!signInResult.ok) {
    emitStructuredLog({
      level: "warn",
      event: "auth.login.denied",
      correlationId: deps.correlationId,
      timestampUtc: nowIso,
      metadataSafe: {
        route: "/api/v1/auth/login",
        statusCode: 401,
      },
    });
    throw invalidCredentialsError();
  }

  const storedProfile = await deps.userRepository.recordSuccessfulLogin({
    userId: signInResult.userId,
    emailVerifiedAtUtc: signInResult.emailVerifiedAtUtc,
    nowUtc: nowIso,
    correlationId: deps.correlationId,
    aal2Verified: signInResult.aal2Verified,
    isReauth: false,
  });

  if (!storedProfile) {
    await deps.authGateway.signOut();
    throw invalidCredentialsError();
  }

  let favouriteIntentApplied = false;
  if (input.pendingIntent?.type === "FAVOURITE_SAVE" && storedProfile.platformRole !== "ADMIN") {
    favouriteIntentApplied = await deps.userRepository.applyFavouriteSaveIntent(
      storedProfile.userId,
      input.pendingIntent.eventId,
    );
  }

  const redirectTo = resolveSafeInternalReturnTo(input.returnTo, DEFAULT_SAFE_RETURN_TO);

  emitStructuredLog({
    level: "info",
    event: "auth.login.succeeded",
    correlationId: deps.correlationId,
    timestampUtc: nowIso,
    metadataSafe: {
      route: "/api/v1/auth/login",
      statusCode: 200,
      platformRole: storedProfile.platformRole,
      favouriteIntentApplied,
    },
  });

  return {
    authenticated: true,
    redirectTo,
    favouriteIntentApplied,
  };
}
