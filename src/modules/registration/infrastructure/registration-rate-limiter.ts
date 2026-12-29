import {
  createInMemoryRateLimiter,
  type AuthRateLimiter,
  type RateLimitPolicy,
} from "@/modules/identity";
import { registrationRateLimitExceededError } from "../domain/registration-errors";

export const REGISTRATION_RATE_LIMIT_POLICIES = {
  READ: {
    policyId: "athlete-read-60rpm",
    maxRequests: 60,
    windowMs: 60_000,
  },
  WRITE: {
    policyId: "registration-write-20rpm",
    maxRequests: 20,
    windowMs: 60_000,
  },
  CHECKOUT: {
    policyId: "checkout-10rpm-user",
    maxRequests: 10,
    windowMs: 60_000,
  },
} as const satisfies Record<string, RateLimitPolicy>;

const defaultRegistrationRateLimiter = createInMemoryRateLimiter();

export function getDefaultRegistrationRateLimiter(): AuthRateLimiter {
  return defaultRegistrationRateLimiter;
}

export function resetRegistrationRateLimiterForTests(): void {
  defaultRegistrationRateLimiter.reset();
}

export function assertRegistrationReadRateLimit(
  rateLimiter: AuthRateLimiter,
  hashedUserKey: string,
): void {
  const result = rateLimiter.consume(hashedUserKey, REGISTRATION_RATE_LIMIT_POLICIES.READ);
  if (!result.allowed) {
    throw registrationRateLimitExceededError(result.retryAfterSeconds);
  }
}

export function assertRegistrationWriteRateLimit(
  rateLimiter: AuthRateLimiter,
  hashedUserKey: string,
): void {
  const result = rateLimiter.consume(hashedUserKey, REGISTRATION_RATE_LIMIT_POLICIES.WRITE);
  if (!result.allowed) {
    throw registrationRateLimitExceededError(result.retryAfterSeconds);
  }
}

export function assertRegistrationCheckoutRateLimit(
  rateLimiter: AuthRateLimiter,
  hashedUserKey: string,
): void {
  const result = rateLimiter.consume(hashedUserKey, REGISTRATION_RATE_LIMIT_POLICIES.CHECKOUT);
  if (!result.allowed) {
    throw registrationRateLimitExceededError(result.retryAfterSeconds);
  }
}
