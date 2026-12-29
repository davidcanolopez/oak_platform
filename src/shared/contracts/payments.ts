import { z } from "zod";
import {
  PAYMENT_MODE_TEST,
  PAYMENT_STATUS_CREATED,
  isValidRequiredCheckoutIdempotencyKey,
  isValidStripeCheckoutUrl,
} from "@/modules/payments/domain/payments";
import { isValidStrictUtcTimestamp } from "@/modules/registration/domain/registration";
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

export { isValidRequiredCheckoutIdempotencyKey };
