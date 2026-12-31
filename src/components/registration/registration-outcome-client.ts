import {
  isValidStrictUtcTimestamp,
  type RegistrationStatus,
} from "@/modules/registration/domain/registration";
import type {
  MoneyEurCentsBreakdown,
  RegistrationDetailResponse,
} from "@/shared/contracts/registration";
import {
  isStrictUuid,
  parseRegistrationApiError,
  type ParsedWizardApiError,
} from "./registration-client";

/**
 * Exact bounded automatic polling backoff sequence (total 60 s across 6 ticks).
 */
export const OUTCOME_POLLING_DELAYS_MS = [2000, 4000, 8000, 15000, 15000, 16000] as const;
export const OUTCOME_MANUAL_COOLDOWN_MS = 5000;
export const OUTCOME_RETRY_AFTER_FALLBACK_SECONDS = 60;
export const OUTCOME_RETRY_AFTER_MAX_SECONDS = 86_400;
export const OUTCOME_MAX_CONSECUTIVE_SERVER_ERRORS = 2;

export const OUTCOME_VALID_PAYMENT_STATUSES = [
  "CREATED",
  "REQUIRES_ACTION",
  "SUCCEEDED",
  "FAILED",
  "REFUNDED",
] as const;
export type OutcomePaymentStatus = (typeof OUTCOME_VALID_PAYMENT_STATUSES)[number];

export const OUTCOME_VALID_COMMUNICATION_STATUSES = ["NONE", "PENDING", "SENT", "FAILED"] as const;
export type OutcomeCommunicationStatus = (typeof OUTCOME_VALID_COMMUNICATION_STATUSES)[number];

export const OUTCOME_VALID_REGISTRATION_STATUSES = [
  "DRAFT",
  "PENDING_PAYMENT",
  "CONFIRMED",
  "CANCELLED",
  "REFUNDED",
] as const;

export interface OutcomeClientData {
  readonly registrationId: string;
  readonly registrationCode: string;
  readonly registrationStatus: RegistrationStatus;
  readonly paymentStatus: OutcomePaymentStatus | null;
  readonly communicationStatus: OutcomeCommunicationStatus;
  readonly pricing: MoneyEurCentsBreakdown;
  readonly reservedUntilUtc: string | null;
  readonly canRetryPayment: boolean;
  readonly userStatusMessageEs: string;
}

/**
 * Client-safe detail projection omitting userId, participant PII and internal document columns.
 */
export interface OutcomeContextClientData {
  readonly id: string;
  readonly registrationCode: string;
  readonly eventId: string;
  readonly eventSlug: string;
  readonly eventTitle: string;
  readonly eventStartsAtUtc: string;
  readonly eventTimezone: "Europe/Madrid";
  readonly modalityName: string;
  readonly priceTierId: string;
  readonly pricing: MoneyEurCentsBreakdown;
  readonly priceChangedSinceDraft: boolean;
  readonly confirmedAtUtc: string | null;
}

export type OutcomeDerivedKind =
  | "confirmed"
  | "pending_active"
  | "pending_expired"
  | "draft_failed_retryable"
  | "draft_pending_or_unpaid"
  | "cancelled"
  | "refunded";

export interface OutcomeCommunicationDisplay {
  readonly tone: "success" | "info" | "warning" | "disabled";
  readonly badgeLabel: string;
  readonly title: string;
  readonly description: string;
}

const INTEGER_SECONDS_PATTERN = /^[0-9]+$/;
const IMF_FIXDATE_PATTERN =
  /^(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun), \d{2} (?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d{4} \d{2}:\d{2}:\d{2} GMT$/;
const RFC850_DATE_PATTERN =
  /^(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday), \d{2}-(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)-\d{2} \d{2}:\d{2}:\d{2} GMT$/;
const ASCTIME_DATE_PATTERN =
  /^(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun) (?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) (?:\d{2}| \d) \d{2}:\d{2}:\d{2} \d{4}$/;

export function extractSingleQueryParam(value: string | string[] | undefined): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * Builds a clean internal outcome route preserving only validated registrationId (drops untrusted query parameters).
 */
export function buildOutcomePath(eventId: string, registrationId?: string | null): string {
  const basePath = `/inscripciones/${encodeURIComponent(eventId.trim().toLowerCase())}/resultado`;
  if (registrationId && isStrictUuid(registrationId)) {
    return `${basePath}?registrationId=${encodeURIComponent(registrationId.trim().toLowerCase())}`;
  }
  return basePath;
}

/**
 * Fail-closed Retry-After parser supporting integer seconds and RFC 9110 HTTP-date values.
 * Returns OUTCOME_RETRY_AFTER_FALLBACK_SECONDS (60) whenever missing, invalid, zero or past.
 */
export function parseOutcomeRetryAfterSeconds(
  headerValue: string | null | undefined,
  nowMs: number = Date.now(),
): number {
  if (typeof headerValue !== "string") {
    return OUTCOME_RETRY_AFTER_FALLBACK_SECONDS;
  }
  const trimmed = headerValue.trim();
  if (trimmed.length === 0) {
    return OUTCOME_RETRY_AFTER_FALLBACK_SECONDS;
  }

  if (INTEGER_SECONDS_PATTERN.test(trimmed)) {
    const parsed = Number.parseInt(trimmed, 10);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      return OUTCOME_RETRY_AFTER_FALLBACK_SECONDS;
    }
    return Math.min(parsed, OUTCOME_RETRY_AFTER_MAX_SECONDS);
  }

  let parsedDateMs = Number.NaN;
  if (IMF_FIXDATE_PATTERN.test(trimmed) || RFC850_DATE_PATTERN.test(trimmed)) {
    parsedDateMs = Date.parse(trimmed);
  } else if (ASCTIME_DATE_PATTERN.test(trimmed)) {
    parsedDateMs = Date.parse(`${trimmed} GMT`);
  } else {
    return OUTCOME_RETRY_AFTER_FALLBACK_SECONDS;
  }

  if (Number.isNaN(parsedDateMs)) {
    return OUTCOME_RETRY_AFTER_FALLBACK_SECONDS;
  }

  const diffMs = parsedDateMs - nowMs;
  if (diffMs <= 0) {
    return OUTCOME_RETRY_AFTER_FALLBACK_SECONDS;
  }

  const seconds = Math.ceil(diffMs / 1000);
  return Math.min(seconds, OUTCOME_RETRY_AFTER_MAX_SECONDS);
}

/**
 * Determines whether a PENDING_PAYMENT hold timestamp is missing, malformed or already elapsed.
 */
export function isPendingHoldExpired(reservedUntilUtc: string | null, nowMs: number): boolean {
  if (!reservedUntilUtc) {
    return true;
  }
  const expiresMs = Date.parse(reservedUntilUtc);
  if (Number.isNaN(expiresMs)) {
    return true;
  }
  return expiresMs <= nowMs;
}

/**
 * Strict payment-retry guard (AMB-P409-03): only DRAFT + paymentStatus=FAILED + canRetryPayment=true.
 * PENDING_PAYMENT (active or expired) never exposes POST /checkout retry from /resultado.
 */
export function canOfferPaymentRetry(outcome: OutcomeClientData): boolean {
  return (
    outcome.registrationStatus === "DRAFT" &&
    outcome.paymentStatus === "FAILED" &&
    outcome.canRetryPayment === true
  );
}

/**
 * Derives UI presentation state strictly from server outcome + current clock (no invented EXPIRED enum).
 */
export function deriveOutcomeKind(outcome: OutcomeClientData, nowMs: number): OutcomeDerivedKind {
  switch (outcome.registrationStatus) {
    case "CONFIRMED":
      return "confirmed";
    case "CANCELLED":
      return "cancelled";
    case "REFUNDED":
      return "refunded";
    case "PENDING_PAYMENT":
      return isPendingHoldExpired(outcome.reservedUntilUtc, nowMs)
        ? "pending_expired"
        : "pending_active";
    case "DRAFT":
      return canOfferPaymentRetry(outcome) ? "draft_failed_retryable" : "draft_pending_or_unpaid";
  }
}

/**
 * Automatic polling runs strictly for active PENDING_PAYMENT holds with future reservedUntilUtc.
 */
export function shouldPollOutcome(outcome: OutcomeClientData, nowMs: number): boolean {
  return deriveOutcomeKind(outcome, nowMs) === "pending_active";
}

export function getCommunicationStatusDisplay(
  status: OutcomeCommunicationStatus,
): OutcomeCommunicationDisplay {
  switch (status) {
    case "SENT":
      return {
        tone: "success",
        badgeLabel: "Correo enviado",
        title: "Hemos enviado tu confirmación por correo",
        description:
          "Revisa tu bandeja de entrada y la carpeta de correo no deseado para consultar tu justificante con el código de referencia.",
      };
    case "PENDING":
      return {
        tone: "info",
        badgeLabel: "Envío en curso",
        title: "Tu correo de confirmación está en camino",
        description:
          "Tu inscripción sigue confirmada mientras completamos el envío del correo. Conserva este código de referencia.",
      };
    case "FAILED":
      return {
        tone: "warning",
        badgeLabel: "Correo pendiente de reenvío",
        title: "No hemos podido entregar el correo de confirmación",
        description:
          "Tu inscripción sigue confirmada y tu plaza está garantizada. Conserva este código de referencia mientras se reintenta la entrega.",
      };
    case "NONE":
      return {
        tone: "disabled",
        badgeLabel: "Sin correo registrado",
        title: "Sin notificación por correo registrada",
        description:
          "Tu inscripción sigue confirmada y tu plaza es válida. Conserva tu código de referencia como justificante.",
      };
  }
}

export function formatPaymentStatusLabel(
  outcome: Pick<OutcomeClientData, "registrationStatus" | "paymentStatus" | "pricing">,
): string {
  if (outcome.pricing.totalCents === 0 && outcome.paymentStatus === null) {
    return "Gratuita (sin cobro en pasarela)";
  }
  switch (outcome.paymentStatus) {
    case "SUCCEEDED":
      return "Pago registrado";
    case "REQUIRES_ACTION":
      return "Validación adicional pendiente";
    case "CREATED":
      return "Pendiente de confirmación";
    case "FAILED":
      return "Pago no completado";
    case "REFUNDED":
      return "Pago reembolsado";
    case null:
      return outcome.registrationStatus === "CONFIRMED" ? "Confirmada" : "Sin intento registrado";
  }
}

export function toOutcomeContextClientData(
  detail: RegistrationDetailResponse,
): OutcomeContextClientData {
  return {
    id: detail.id.toLowerCase(),
    registrationCode: detail.registrationCode,
    eventId: detail.eventId.toLowerCase(),
    eventSlug: detail.eventSlug,
    eventTitle: detail.eventTitle,
    eventStartsAtUtc: detail.eventStartsAtUtc,
    eventTimezone: detail.eventTimezone,
    modalityName: detail.modalityName,
    priceTierId: detail.priceTierId.toLowerCase(),
    pricing: {
      unitAmountCents: detail.pricing.unitAmountCents,
      feeCents: detail.pricing.feeCents,
      totalCents: detail.pricing.totalCents,
      currency: detail.pricing.currency,
    },
    priceChangedSinceDraft: detail.priceChangedSinceDraft,
    confirmedAtUtc: detail.confirmedAtUtc,
  };
}

/**
 * Local strict validator for GET /api/v1/registrations/[id]/outcome payloads without importing
 * @/modules/payments or @/shared/contracts/payments in client bundles.
 */
export function parseCheckoutOutcomeResponse(
  payload: Record<string, unknown> | null,
): OutcomeClientData | null {
  if (
    !payload ||
    !isStrictUuid(typeof payload.registrationId === "string" ? payload.registrationId : null) ||
    typeof payload.registrationCode !== "string" ||
    payload.registrationCode.trim().length === 0 ||
    payload.registrationCode.length > 64 ||
    typeof payload.registrationStatus !== "string" ||
    !OUTCOME_VALID_REGISTRATION_STATUSES.includes(
      payload.registrationStatus as RegistrationStatus,
    ) ||
    typeof payload.communicationStatus !== "string" ||
    !OUTCOME_VALID_COMMUNICATION_STATUSES.includes(
      payload.communicationStatus as OutcomeCommunicationStatus,
    ) ||
    typeof payload.canRetryPayment !== "boolean" ||
    typeof payload.userStatusMessageEs !== "string" ||
    payload.userStatusMessageEs.trim().length === 0 ||
    payload.userStatusMessageEs.length > 400
  ) {
    return null;
  }

  let paymentStatus: OutcomePaymentStatus | null = null;
  if (payload.paymentStatus !== null) {
    if (
      typeof payload.paymentStatus !== "string" ||
      !OUTCOME_VALID_PAYMENT_STATUSES.includes(payload.paymentStatus as OutcomePaymentStatus)
    ) {
      return null;
    }
    paymentStatus = payload.paymentStatus as OutcomePaymentStatus;
  }

  let reservedUntilUtc: string | null = null;
  if (payload.reservedUntilUtc !== null) {
    if (
      typeof payload.reservedUntilUtc !== "string" ||
      !isValidStrictUtcTimestamp(payload.reservedUntilUtc)
    ) {
      return null;
    }
    reservedUntilUtc = payload.reservedUntilUtc;
  }

  const pricingRaw = payload.pricing;
  if (pricingRaw === null || typeof pricingRaw !== "object" || Array.isArray(pricingRaw)) {
    return null;
  }
  const pricingRec = pricingRaw as Record<string, unknown>;
  if (
    typeof pricingRec.unitAmountCents !== "number" ||
    typeof pricingRec.feeCents !== "number" ||
    typeof pricingRec.totalCents !== "number" ||
    pricingRec.currency !== "EUR" ||
    !Number.isSafeInteger(pricingRec.unitAmountCents) ||
    !Number.isSafeInteger(pricingRec.feeCents) ||
    !Number.isSafeInteger(pricingRec.totalCents) ||
    pricingRec.unitAmountCents < 0 ||
    pricingRec.feeCents < 0 ||
    pricingRec.totalCents < 0 ||
    pricingRec.unitAmountCents + pricingRec.feeCents !== pricingRec.totalCents
  ) {
    return null;
  }

  return {
    registrationId: (payload.registrationId as string).toLowerCase(),
    registrationCode: payload.registrationCode,
    registrationStatus: payload.registrationStatus as RegistrationStatus,
    paymentStatus,
    communicationStatus: payload.communicationStatus as OutcomeCommunicationStatus,
    pricing: {
      unitAmountCents: pricingRec.unitAmountCents,
      feeCents: pricingRec.feeCents,
      totalCents: pricingRec.totalCents,
      currency: "EUR",
    },
    reservedUntilUtc,
    canRetryPayment: payload.canRetryPayment,
    userStatusMessageEs: payload.userStatusMessageEs,
  };
}

export function parseOutcomeApiError(
  status: number,
  payload: Record<string, unknown> | null,
  retryAfterHeader: string | null,
  fallbackTitle: string,
  nowMs: number = Date.now(),
): ParsedWizardApiError {
  const base = parseRegistrationApiError(status, payload, retryAfterHeader, fallbackTitle);
  if (status === 429 || base.code === "TOO_MANY_REQUESTS") {
    const retryAfterSeconds = parseOutcomeRetryAfterSeconds(retryAfterHeader, nowMs);
    return {
      ...base,
      retryAfterSeconds,
      description: `Has alcanzado temporalmente el límite de consultas. Espera ${String(retryAfterSeconds)} segundos antes de volver a intentarlo.`,
    };
  }
  return base;
}
