import {
  createInMemoryRateLimiter,
  type AuthRateLimiter,
  type RateLimitPolicy,
} from "@/modules/identity";
import { registrationRateLimitExceededError } from "@/modules/registration/domain/registration-errors";

export const STRIPE_WEBHOOK_RATE_LIMIT_POLICIES = {
  INGRESS: {
    policyId: "stripe-webhook-300rpm",
    maxRequests: 300,
    windowMs: 60_000,
  },
  INVALID_SIGNATURE: {
    policyId: "stripe-webhook-invalid-sig-30rpm",
    maxRequests: 30,
    windowMs: 60_000,
  },
} as const satisfies Record<string, RateLimitPolicy>;

const defaultWebhookRateLimiter = createInMemoryRateLimiter();

export function getDefaultWebhookRateLimiter(): AuthRateLimiter {
  return defaultWebhookRateLimiter;
}

export function resetWebhookRateLimiterForTests(): void {
  defaultWebhookRateLimiter.reset();
}

export function assertStripeWebhookIngressRateLimit(
  rateLimiter: AuthRateLimiter,
  hashedIpKey: string,
): void {
  const result = rateLimiter.consume(hashedIpKey, STRIPE_WEBHOOK_RATE_LIMIT_POLICIES.INGRESS);
  if (!result.allowed) {
    throw registrationRateLimitExceededError(result.retryAfterSeconds);
  }
}

export function assertStripeWebhookInvalidSignatureRateLimit(
  rateLimiter: AuthRateLimiter,
  hashedIpKey: string,
): void {
  const result = rateLimiter.consume(
    hashedIpKey,
    STRIPE_WEBHOOK_RATE_LIMIT_POLICIES.INVALID_SIGNATURE,
  );
  if (!result.allowed) {
    throw registrationRateLimitExceededError(result.retryAfterSeconds);
  }
}
