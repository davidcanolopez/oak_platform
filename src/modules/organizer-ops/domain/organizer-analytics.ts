import { z } from "zod";
import { CURRENCY_EUR } from "@/modules/catalog/domain/catalog";
import { CurrencyEurSchema, NonNegativeCentsSchema } from "@/shared/contracts/catalog";
import { OrganizerOpsDomainError } from "./organizer-ops-errors";

export const TEST_MODE_NOTICE_ES =
  "Importes simulados en modo de prueba (EUR). No representan cobros reales ni incluyen reembolsos automáticos por conflicto tardío de Stripe.";

const STRICT_NON_NEGATIVE_DIGITS_RE = /^[0-9]+$/;
const MAX_SAFE_INTEGER_BIGINT = BigInt(Number.MAX_SAFE_INTEGER);

export const AnalyticsOrganizationIdParamSchema = z
  .string()
  .pipe(z.uuid())
  .transform((value) => value.toLowerCase());

export const AnalyticsEventIdParamSchema = z
  .string()
  .pipe(z.uuid())
  .transform((value) => value.toLowerCase());

export const OrganizerSummaryQuerySchema = z.strictObject({});

export type OrganizerSummaryQuery = z.infer<typeof OrganizerSummaryQuerySchema>;

export const EventAnalyticsQuerySchema = z.strictObject({
  modalidadId: z
    .string()
    .pipe(z.uuid())
    .transform((value) => value.toLowerCase())
    .optional(),
});

export type EventAnalyticsQuery = z.infer<typeof EventAnalyticsQuerySchema>;

export const OrganizerWorkspaceSummaryResponseSchema = z.strictObject({
  organizationId: z.uuid(),
  displayName: z.string().min(1),
  totalEventsCount: z.number().int().min(0),
  publishedEventsCount: z.number().int().min(0),
  draftEventsCount: z.number().int().min(0),
  confirmedRegistrationsCount: z.number().int().min(0),
  grossTestRevenueCents: NonNegativeCentsSchema,
  refundedTestRevenueCents: NonNegativeCentsSchema,
  currency: CurrencyEurSchema,
  testModeNoticeEs: z.literal(TEST_MODE_NOTICE_ES),
});

export type OrganizerWorkspaceSummaryResponse = z.infer<
  typeof OrganizerWorkspaceSummaryResponseSchema
>;

export const EventAnalyticsResponseSchema = z.strictObject({
  eventId: z.uuid(),
  confirmedCount: z.number().int().min(0),
  pendingPaymentCount: z.number().int().min(0),
  cancelledCount: z.number().int().min(0),
  refundedCount: z.number().int().min(0),
  capacityLimit: z.number().int().min(1),
  reservedCount: z.number().int().min(0),
  occupancyPercentage: z.number().int().min(0).max(100),
  grossTestRevenueCents: NonNegativeCentsSchema,
  refundedTestRevenueCents: NonNegativeCentsSchema,
  currency: CurrencyEurSchema,
  testModeNoticeEs: z.literal(TEST_MODE_NOTICE_ES),
});

export type EventAnalyticsResponse = z.infer<typeof EventAnalyticsResponseSchema>;

export function analyticsEventHasNoCapacityError(): OrganizerOpsDomainError {
  return new OrganizerOpsDomainError({
    code: "ANALYTICS_EVENT_HAS_NO_CAPACITY",
    httpStatus: 422,
    messageKey: "oak.errors.organizer.analyticsEventHasNoCapacity",
    userMessageEs:
      "No es posible calcular la ocupación porque el evento o la modalidad no dispone de plazas configuradas.",
  });
}

export function analyticsNumericOverflowError(): OrganizerOpsDomainError {
  return new OrganizerOpsDomainError({
    code: "INTERNAL_ERROR",
    httpStatus: 500,
    messageKey: "oak.errors.http.internal",
    userMessageEs:
      "No hemos podido calcular las métricas solicitadas de forma segura. Conserva el identificador de referencia si necesitas soporte.",
  });
}

export function parsePgNonNegativeSafeInt(raw: unknown): number {
  if (typeof raw === "bigint") {
    if (raw < BigInt(0) || raw > MAX_SAFE_INTEGER_BIGINT) {
      throw analyticsNumericOverflowError();
    }
    return Number(raw);
  }
  if (typeof raw === "number") {
    if (!Number.isSafeInteger(raw) || raw < 0) {
      throw analyticsNumericOverflowError();
    }
    return raw;
  }
  if (typeof raw === "string") {
    if (!STRICT_NON_NEGATIVE_DIGITS_RE.test(raw)) {
      throw analyticsNumericOverflowError();
    }
    const parsed = BigInt(raw);
    if (parsed > MAX_SAFE_INTEGER_BIGINT) {
      throw analyticsNumericOverflowError();
    }
    return Number(parsed);
  }
  throw analyticsNumericOverflowError();
}

export function computeOccupancyPercentage(reservedCount: number, capacityLimit: number): number {
  if (!Number.isSafeInteger(capacityLimit) || capacityLimit <= 0) {
    throw analyticsEventHasNoCapacityError();
  }
  if (!Number.isSafeInteger(reservedCount) || reservedCount < 0) {
    throw analyticsNumericOverflowError();
  }
  const rounded = Math.round((reservedCount / capacityLimit) * 100);
  return Math.min(100, Math.max(0, rounded));
}

export interface OrganizerWorkspaceSummaryInput {
  readonly organizationId: string;
  readonly displayName: string;
  readonly totalEventsCount: number;
  readonly publishedEventsCount: number;
  readonly draftEventsCount: number;
  readonly confirmedRegistrationsCount: number;
  readonly grossTestRevenueCents: number;
  readonly refundedTestRevenueCents: number;
}

export function buildOrganizerWorkspaceSummaryResponse(
  input: OrganizerWorkspaceSummaryInput,
): OrganizerWorkspaceSummaryResponse {
  return OrganizerWorkspaceSummaryResponseSchema.parse({
    organizationId: input.organizationId,
    displayName: input.displayName,
    totalEventsCount: input.totalEventsCount,
    publishedEventsCount: input.publishedEventsCount,
    draftEventsCount: input.draftEventsCount,
    confirmedRegistrationsCount: input.confirmedRegistrationsCount,
    grossTestRevenueCents: input.grossTestRevenueCents,
    refundedTestRevenueCents: input.refundedTestRevenueCents,
    currency: CURRENCY_EUR,
    testModeNoticeEs: TEST_MODE_NOTICE_ES,
  });
}

export interface EventAnalyticsInput {
  readonly eventId: string;
  readonly confirmedCount: number;
  readonly pendingPaymentCount: number;
  readonly cancelledCount: number;
  readonly refundedCount: number;
  readonly capacityLimit: number;
  readonly reservedCount: number;
  readonly grossTestRevenueCents: number;
  readonly refundedTestRevenueCents: number;
}

export function buildEventAnalyticsResponse(input: EventAnalyticsInput): EventAnalyticsResponse {
  const occupancyPercentage = computeOccupancyPercentage(input.reservedCount, input.capacityLimit);
  return EventAnalyticsResponseSchema.parse({
    eventId: input.eventId,
    confirmedCount: input.confirmedCount,
    pendingPaymentCount: input.pendingPaymentCount,
    cancelledCount: input.cancelledCount,
    refundedCount: input.refundedCount,
    capacityLimit: input.capacityLimit,
    reservedCount: input.reservedCount,
    occupancyPercentage,
    grossTestRevenueCents: input.grossTestRevenueCents,
    refundedTestRevenueCents: input.refundedTestRevenueCents,
    currency: CURRENCY_EUR,
    testModeNoticeEs: TEST_MODE_NOTICE_ES,
  });
}
