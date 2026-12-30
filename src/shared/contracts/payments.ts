import { z } from "zod";
import {
  PAYMENT_MODE_TEST,
  PAYMENT_STATUS_CREATED,
  isValidRequiredCheckoutIdempotencyKey,
  isValidStripeCheckoutUrl,
} from "@/modules/payments/domain/payments";
import {
  CHECKOUT_OUTCOME_COMMUNICATION_STATUSES,
  PAYMENT_STATUSES,
} from "@/modules/payments/domain/checkout-outcome";
import {
  STRIPE_PROVIDER_EVENT_ID_REGEX,
  STRIPE_WEBHOOK_ACK_STATUSES,
} from "@/modules/payments/domain/webhook-policy";
import {
  isValidStrictUtcTimestamp,
  REGISTRATION_STATUSES,
} from "@/modules/registration/domain/registration";
import { MoneyEurCentsBreakdownSchema } from "@/shared/contracts/registration";

const UuidLowerSchema = z
  .string()
  .pipe(z.uuid())
  .transform((value) => value.toLowerCase());

export const InitiateCheckoutRequestSchema = z.strictObject({
  knownPriceTierId: UuidLowerSchema,
});

export type InitiateCheckoutRequest = z.infer<typeof InitiateCheckoutRequestSchema>;

export const InitiateCheckoutResponseSchema = z.strictObject({
  registrationId: UuidLowerSchema,
  paymentId: UuidLowerSchema,
  status: z.literal("PENDING_PAYMENT"),
  paymentStatus: z.literal(PAYMENT_STATUS_CREATED),
  mode: z.literal(PAYMENT_MODE_TEST),
  checkoutUrl: z
    .string()
    .min(1)
    .max(2048)
    .refine(
      isValidStripeCheckoutUrl,
      "checkoutUrl must be an HTTPS URL on exact host checkout.stripe.com.",
    ),
  reservedUntilUtc: z
    .string()
    .refine(isValidStrictUtcTimestamp, "Timestamp must be valid ISO 8601 UTC ending with 'Z'."),
  pricing: MoneyEurCentsBreakdownSchema,
});

export type InitiateCheckoutResponse = z.infer<typeof InitiateCheckoutResponseSchema>;

export const StripeWebhookAckResponseSchema = z.strictObject({
  received: z.literal(true),
  providerEventId: z.string().regex(STRIPE_PROVIDER_EVENT_ID_REGEX),
  processingStatus: z.enum(STRIPE_WEBHOOK_ACK_STATUSES),
  idempotentReplay: z.boolean(),
});

export type StripeWebhookAckResponse = z.infer<typeof StripeWebhookAckResponseSchema>;

export const CheckoutOutcomeResponseSchema = z.strictObject({
  registrationId: UuidLowerSchema,
  registrationCode: z.string().min(1).max(64),
  registrationStatus: z.enum(REGISTRATION_STATUSES),
  paymentStatus: z.enum(PAYMENT_STATUSES).nullable(),
  communicationStatus: z.enum(CHECKOUT_OUTCOME_COMMUNICATION_STATUSES),
  pricing: MoneyEurCentsBreakdownSchema,
  reservedUntilUtc: z
    .string()
    .refine(isValidStrictUtcTimestamp, "Timestamp must be valid ISO 8601 UTC ending with 'Z'.")
    .nullable(),
  canRetryPayment: z.boolean(),
  userStatusMessageEs: z.string().min(1).max(400),
});

export type CheckoutOutcomeResponse = z.infer<typeof CheckoutOutcomeResponseSchema>;

export { isValidRequiredCheckoutIdempotencyKey };
