import {
  createInMemoryRateLimiter,
  type AuthRateLimiter,
  type RateLimitPolicy,
} from "@/modules/identity";
import { catalogRateLimitExceededError } from "../domain/catalog-errors";

export const CATALOG_RATE_LIMIT_POLICIES = {
  PUBLIC_SEARCH_SUSTAINED: {
    policyId: "public-catalog-60rpm",
    maxRequests: 60,
    windowMs: 60_000,
  },
  PUBLIC_SEARCH_BURST: {
    policyId: "public-catalog-120per5m",
    maxRequests: 120,
    windowMs: 300_000,
  },
  ATHLETE_FAVOURITES_READ: {
    policyId: "athlete-read-60rpm",
    maxRequests: 60,
    windowMs: 60_000,
  },
  ATHLETE_FAVOURITES_WRITE: {
    policyId: "athlete-write-30rpm",
    maxRequests: 30,
    windowMs: 60_000,
  },
} as const satisfies Record<string, RateLimitPolicy>;

const defaultCatalogRateLimiter = createInMemoryRateLimiter();

export function getDefaultCatalogRateLimiter(): AuthRateLimiter {
  return defaultCatalogRateLimiter;
}

export function resetCatalogRateLimiterForTests(): void {
  defaultCatalogRateLimiter.reset();
}

export function assertPublicCatalogSearchRateLimit(
  rateLimiter: AuthRateLimiter,
  hashedClientKey: string,
): void {
  const sustained = rateLimiter.consume(
    hashedClientKey,
    CATALOG_RATE_LIMIT_POLICIES.PUBLIC_SEARCH_SUSTAINED,
  );
  if (!sustained.allowed) {
    throw catalogRateLimitExceededError(sustained.retryAfterSeconds);
  }

  const burst = rateLimiter.consume(
    hashedClientKey,
    CATALOG_RATE_LIMIT_POLICIES.PUBLIC_SEARCH_BURST,
  );
  if (!burst.allowed) {
    throw catalogRateLimitExceededError(burst.retryAfterSeconds);
  }
}

export function assertAthleteReadRateLimit(
  rateLimiter: AuthRateLimiter,
  hashedActorOrClientKey: string,
): void {
  const result = rateLimiter.consume(
    hashedActorOrClientKey,
    CATALOG_RATE_LIMIT_POLICIES.ATHLETE_FAVOURITES_READ,
  );
  if (!result.allowed) {
    throw catalogRateLimitExceededError(result.retryAfterSeconds);
  }
}

export function assertAthleteWriteRateLimit(
  rateLimiter: AuthRateLimiter,
  hashedActorOrClientKey: string,
): void {
  const result = rateLimiter.consume(
    hashedActorOrClientKey,
    CATALOG_RATE_LIMIT_POLICIES.ATHLETE_FAVOURITES_WRITE,
  );
  if (!result.allowed) {
    throw catalogRateLimitExceededError(result.retryAfterSeconds);
  }
}
