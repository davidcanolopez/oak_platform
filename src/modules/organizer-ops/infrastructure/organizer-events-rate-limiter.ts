import {
  getDefaultAuthRateLimiter,
  hashRateLimitIdentifier,
  type AuthRateLimiter,
  type RateLimitPolicy,
} from "@/modules/identity";
import { organizerOpsRateLimitExceededError } from "../domain/organizer-ops-errors";

export const ORGANIZER_EVENTS_RATE_LIMIT_POLICIES = {
  READ: {
    policyId: "pro-read-60rpm",
    maxRequests: 60,
    windowMs: 60_000,
  },
  WRITE: {
    policyId: "pro-write-20rpm",
    maxRequests: 20,
    windowMs: 60_000,
  },
} as const satisfies Record<string, RateLimitPolicy>;

export function getDefaultOrganizerEventsRateLimiter(): AuthRateLimiter {
  return getDefaultAuthRateLimiter();
}

export function assertOrganizerEventsReadRateLimit(
  rateLimiter: AuthRateLimiter,
  userId: string,
): void {
  const key = hashRateLimitIdentifier(`pro-read:${userId}`);
  const result = rateLimiter.consume(key, ORGANIZER_EVENTS_RATE_LIMIT_POLICIES.READ);
  if (!result.allowed) {
    throw organizerOpsRateLimitExceededError(result.retryAfterSeconds);
  }
}

export function assertOrganizerEventsWriteRateLimit(
  rateLimiter: AuthRateLimiter,
  userId: string,
): void {
  const key = hashRateLimitIdentifier(`pro-write:${userId}`);
  const result = rateLimiter.consume(key, ORGANIZER_EVENTS_RATE_LIMIT_POLICIES.WRITE);
  if (!result.allowed) {
    throw organizerOpsRateLimitExceededError(result.retryAfterSeconds);
  }
}
