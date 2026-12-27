import {
  createInMemoryRateLimiter,
  type AuthRateLimiter,
  type RateLimitPolicy,
} from "@/modules/identity";
import { athleteRateLimitExceededError } from "../domain/athlete-errors";

export const ATHLETE_RATE_LIMIT_POLICIES = {
  READ: {
    policyId: "athlete-read-60rpm",
    maxRequests: 60,
    windowMs: 60_000,
  },
  WRITE: {
    policyId: "athlete-write-20rpm",
    maxRequests: 20,
    windowMs: 60_000,
  },
} as const satisfies Record<string, RateLimitPolicy>;

const defaultAthleteRateLimiter = createInMemoryRateLimiter();

export function getDefaultAthleteRateLimiter(): AuthRateLimiter {
  return defaultAthleteRateLimiter;
}

export function resetAthleteRateLimiterForTests(): void {
  defaultAthleteRateLimiter.reset();
}

export function assertAthleteReadRateLimit(
  rateLimiter: AuthRateLimiter,
  hashedUserKey: string,
): void {
  const result = rateLimiter.consume(hashedUserKey, ATHLETE_RATE_LIMIT_POLICIES.READ);
  if (!result.allowed) {
    throw athleteRateLimitExceededError(result.retryAfterSeconds);
  }
}

export function assertAthleteWriteRateLimit(
  rateLimiter: AuthRateLimiter,
  hashedUserKey: string,
): void {
  const result = rateLimiter.consume(hashedUserKey, ATHLETE_RATE_LIMIT_POLICIES.WRITE);
  if (!result.allowed) {
    throw athleteRateLimitExceededError(result.retryAfterSeconds);
  }
}
