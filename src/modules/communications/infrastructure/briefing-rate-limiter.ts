import {
  getDefaultAuthRateLimiter,
  hashRateLimitIdentifier,
  type AuthRateLimiter,
  type RateLimitPolicy,
} from "@/modules/identity";
import { briefingRateLimitExceededError } from "../domain/briefing-outbox";

export const BRIEFING_RATE_LIMIT_POLICIES = {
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
  SEND: {
    policyId: "pro-briefing-send-10per5m",
    maxRequests: 10,
    windowMs: 300_000,
  },
} as const satisfies Record<string, RateLimitPolicy>;

export function getDefaultBriefingRateLimiter(): AuthRateLimiter {
  return getDefaultAuthRateLimiter();
}

export function assertBriefingReadRateLimit(rateLimiter: AuthRateLimiter, userId: string): void {
  const key = hashRateLimitIdentifier(`pro-read:${userId}`);
  const result = rateLimiter.consume(key, BRIEFING_RATE_LIMIT_POLICIES.READ);
  if (!result.allowed) {
    throw briefingRateLimitExceededError(result.retryAfterSeconds);
  }
}

export function assertBriefingWriteRateLimit(rateLimiter: AuthRateLimiter, userId: string): void {
  const key = hashRateLimitIdentifier(`pro-write:${userId}`);
  const result = rateLimiter.consume(key, BRIEFING_RATE_LIMIT_POLICIES.WRITE);
  if (!result.allowed) {
    throw briefingRateLimitExceededError(result.retryAfterSeconds);
  }
}

/**
 * Shared 10 req / 5 min bucket between POST .../send and POST .../batches/{batchId}/retry (AMB-P511-10).
 */
export function assertBriefingSendRateLimit(rateLimiter: AuthRateLimiter, userId: string): void {
  const key = hashRateLimitIdentifier(`pro-briefing-send:${userId}`);
  const result = rateLimiter.consume(key, BRIEFING_RATE_LIMIT_POLICIES.SEND);
  if (!result.allowed) {
    throw briefingRateLimitExceededError(result.retryAfterSeconds);
  }
}
