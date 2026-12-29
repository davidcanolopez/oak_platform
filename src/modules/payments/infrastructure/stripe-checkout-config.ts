import { isLiveStripeKey } from "@/shared/env";
import {
  validateStripeCheckoutConfig,
  type StripeCheckoutConfigValidationResult,
} from "../domain/payments";

export interface StripeCheckoutEnvInput {
  readonly APP_ENV?: string;
  readonly OAK_ENABLE_LIVE_PAYMENTS?: string;
  readonly STRIPE_SECRET_KEY?: string;
  readonly NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY?: string;
  readonly STRIPE_WEBHOOK_SECRET?: string;
  readonly NEXT_PUBLIC_APP_URL?: string;
}

export function resolveStripeCheckoutConfig(
  rawEnv: Readonly<Record<string, string | undefined>> = process.env,
): StripeCheckoutConfigValidationResult {
  return validateStripeCheckoutConfig({
    appEnv: rawEnv.APP_ENV,
    enableLivePayments: rawEnv.OAK_ENABLE_LIVE_PAYMENTS,
    stripeSecretKey: rawEnv.STRIPE_SECRET_KEY,
    stripePublishableKey: rawEnv.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY,
    stripeWebhookSecret: rawEnv.STRIPE_WEBHOOK_SECRET,
    appUrl: rawEnv.NEXT_PUBLIC_APP_URL,
    isLiveStripeKey,
  });
}
