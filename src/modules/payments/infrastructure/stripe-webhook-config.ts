import { isLiveStripeKey } from "@/shared/env";
import {
  validateStripeWebhookConfig,
  type StripeWebhookConfigValidationResult,
} from "../domain/webhook-policy";

export function resolveStripeWebhookConfig(
  rawEnv: Readonly<Record<string, string | undefined>> = process.env,
): StripeWebhookConfigValidationResult {
  return validateStripeWebhookConfig({
    enableLivePayments: rawEnv.OAK_ENABLE_LIVE_PAYMENTS,
    stripeSecretKey: rawEnv.STRIPE_SECRET_KEY,
    stripePublishableKey: rawEnv.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY,
    stripeWebhookSecret: rawEnv.STRIPE_WEBHOOK_SECRET,
    migrationDatabaseUrl: rawEnv.MIGRATION_DATABASE_URL,
    isLiveStripeKey,
  });
}
