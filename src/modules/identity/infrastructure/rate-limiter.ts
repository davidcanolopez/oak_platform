import { createHash } from "node:crypto";
import { rateLimitExceededError } from "../domain/auth-errors";

export interface RateLimitPolicy {
  readonly policyId: string;
  readonly maxRequests: number;
  readonly windowMs: number;
}

export const AUTH_RATE_LIMIT_POLICIES = {
  REGISTER: { policyId: "auth-10rpm-ip", maxRequests: 10, windowMs: 60_000 },
  LOGIN: { policyId: "auth-10rpm-ip-id", maxRequests: 10, windowMs: 60_000 },
  RECOVER: { policyId: "auth-5rpm-ip-id", maxRequests: 5, windowMs: 60_000 },
  LOGOUT: { policyId: "auth-30rpm-user", maxRequests: 30, windowMs: 60_000 },
  SESSION: { policyId: "session-read-60rpm", maxRequests: 60, windowMs: 60_000 },
  REAUTH: { policyId: "auth-10rpm-ip-id", maxRequests: 10, windowMs: 60_000 },
} as const satisfies Record<string, RateLimitPolicy>;

export interface RateLimitResult {
  readonly allowed: boolean;
  readonly remaining: number;
  readonly retryAfterSeconds: number;
  readonly policyId: string;
}

export interface AuthRateLimiter {
  consume(key: string, policy: RateLimitPolicy): RateLimitResult;
  reset(): void;
}

interface RateLimitBucket {
  count: number;
  resetAtMs: number;
}

const DEFAULT_MAX_BUCKETS = 10_000;

export function hashRateLimitIdentifier(rawIdentifier: string): string {
  return createHash("sha256").update(rawIdentifier.trim().toLowerCase(), "utf8").digest("hex");
}

export function extractClientIp(headers?: Headers | null): string {
  if (!headers) {
    return "127.0.0.1";
  }

  const forwardedFor = headers.get("x-forwarded-for");
  if (forwardedFor) {
    const firstHop = forwardedFor.split(",")[0]?.trim();
    if (firstHop && firstHop.length > 0 && firstHop.length <= 64) {
      return firstHop;
    }
  }

  const realIp = headers.get("x-real-ip")?.trim();
  if (realIp && realIp.length > 0 && realIp.length <= 64) {
    return realIp;
  }

  return "127.0.0.1";
}

export function createInMemoryRateLimiter(options?: {
  readonly now?: () => number;
  readonly maxEntries?: number;
}): AuthRateLimiter {
  const nowFn = options?.now ?? (() => Date.now());
  const maxEntries = options?.maxEntries ?? DEFAULT_MAX_BUCKETS;
  const buckets = new Map<string, RateLimitBucket>();

  function evictIfNeeded(nowMs: number): void {
    if (buckets.size < maxEntries) {
      return;
    }
    for (const [entryKey, bucket] of buckets.entries()) {
      if (bucket.resetAtMs <= nowMs) {
        buckets.delete(entryKey);
      }
    }
    if (buckets.size >= maxEntries) {
      const oldestKey = buckets.keys().next().value;
      if (oldestKey !== undefined) {
        buckets.delete(oldestKey);
      }
    }
  }

  return {
    consume(key: string, policy: RateLimitPolicy): RateLimitResult {
      const nowMs = nowFn();
      const bucketKey = `${policy.policyId}:${key}`;
      const existing = buckets.get(bucketKey);

      if (!existing || existing.resetAtMs <= nowMs) {
        evictIfNeeded(nowMs);
        const resetAtMs = nowMs + policy.windowMs;
        buckets.set(bucketKey, { count: 1, resetAtMs });
        return {
          allowed: true,
          remaining: Math.max(0, policy.maxRequests - 1),
          retryAfterSeconds: Math.max(1, Math.ceil(policy.windowMs / 1000)),
          policyId: policy.policyId,
        };
      }

      if (existing.count >= policy.maxRequests) {
        const retryAfterSeconds = Math.max(1, Math.ceil((existing.resetAtMs - nowMs) / 1000));
        return {
          allowed: false,
          remaining: 0,
          retryAfterSeconds,
          policyId: policy.policyId,
        };
      }

      existing.count += 1;
      return {
        allowed: true,
        remaining: Math.max(0, policy.maxRequests - existing.count),
        retryAfterSeconds: Math.max(1, Math.ceil((existing.resetAtMs - nowMs) / 1000)),
        policyId: policy.policyId,
      };
    },
    reset(): void {
      buckets.clear();
    },
  };
}

const defaultAuthRateLimiter = createInMemoryRateLimiter();

export function getDefaultAuthRateLimiter(): AuthRateLimiter {
  return defaultAuthRateLimiter;
}

export function resetAuthRateLimiterForTests(): void {
  defaultAuthRateLimiter.reset();
}

export function assertAuthRateLimit(
  rateLimiter: AuthRateLimiter,
  key: string,
  policy: RateLimitPolicy,
): void {
  const result = rateLimiter.consume(key, policy);
  if (!result.allowed) {
    throw rateLimitExceededError(result.retryAfterSeconds);
  }
}
