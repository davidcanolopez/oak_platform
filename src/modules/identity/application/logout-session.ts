import { emitStructuredLog } from "@/modules/audit-observability";
import type { LogoutResponse } from "@/shared/contracts/auth";
import { unauthorizedError } from "../domain/auth-errors";
import {
  assertAuthRateLimit,
  AUTH_RATE_LIMIT_POLICIES,
  type AuthRateLimiter,
} from "../infrastructure/rate-limiter";
import type { AuthGateway } from "../infrastructure/supabase-ssr-auth-gateway";
import type { IdentityUserRepository } from "../infrastructure/user-repository";

export interface LogoutSessionDependencies {
  readonly authGateway: AuthGateway;
  readonly userRepository: IdentityUserRepository;
  readonly rateLimiter: AuthRateLimiter;
  readonly correlationId: string;
  readonly nowUtc?: Date;
}

export async function logoutSession(deps: LogoutSessionDependencies): Promise<LogoutResponse> {
  const nowUtc = deps.nowUtc ?? new Date();
  const nowIso = nowUtc.toISOString();

  const sessionUser = await deps.authGateway.getSessionUser();
  if (!sessionUser) {
    throw unauthorizedError();
  }

  assertAuthRateLimit(deps.rateLimiter, sessionUser.userId, AUTH_RATE_LIMIT_POLICIES.LOGOUT);

  const profile = await deps.userRepository.findActorProfileByUserId(sessionUser.userId);
  await deps.authGateway.signOut();

  if (profile) {
    await deps.userRepository.recordLogoutAudit({
      userId: profile.userId,
      platformRole: profile.platformRole,
      correlationId: deps.correlationId,
      nowUtc: nowIso,
    });
  }

  emitStructuredLog({
    level: "info",
    event: "auth.logout.succeeded",
    correlationId: deps.correlationId,
    timestampUtc: nowIso,
    metadataSafe: {
      route: "/api/v1/auth/logout",
      statusCode: 200,
    },
  });

  return {
    authenticated: false,
    redirectTo: "/",
  };
}
