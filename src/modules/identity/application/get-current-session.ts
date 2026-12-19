import {
  type ActorContext,
  buildAuthenticatedActorContext,
  createAnonymousActorContext,
} from "../domain/actor";
import {
  assertAuthRateLimit,
  AUTH_RATE_LIMIT_POLICIES,
  type AuthRateLimiter,
} from "../infrastructure/rate-limiter";
import type { AuthGateway } from "../infrastructure/supabase-ssr-auth-gateway";
import type { IdentityUserRepository } from "../infrastructure/user-repository";

export interface GetCurrentSessionDependencies {
  readonly authGateway: AuthGateway;
  readonly userRepository: IdentityUserRepository;
  readonly rateLimiter?: AuthRateLimiter;
  readonly clientIp?: string;
  readonly enforceRateLimit?: boolean;
  readonly nowUtc?: Date;
}

export async function getCurrentActorSession(
  deps: GetCurrentSessionDependencies,
): Promise<ActorContext> {
  const nowUtc = deps.nowUtc ?? new Date();
  const sessionUser = await deps.authGateway.getSessionUser();

  if (deps.enforceRateLimit && deps.rateLimiter) {
    const key = sessionUser?.userId ?? deps.clientIp ?? "127.0.0.1";
    assertAuthRateLimit(deps.rateLimiter, key, AUTH_RATE_LIMIT_POLICIES.SESSION);
  }

  if (!sessionUser) {
    return createAnonymousActorContext();
  }

  const storedProfile = await deps.userRepository.findActorProfileByUserId(sessionUser.userId);
  if (!storedProfile) {
    return createAnonymousActorContext();
  }

  return buildAuthenticatedActorContext({
    userId: storedProfile.userId,
    platformRole: storedProfile.platformRole,
    mfaVerified: storedProfile.mfaEnabled && sessionUser.aal2Verified,
    lastAuthAtUtc: storedProfile.lastAuthAtUtc,
    activeOrganizations: storedProfile.activeOrganizations,
    nowUtc,
  });
}
