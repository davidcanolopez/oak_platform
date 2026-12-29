export const REGISTRATION_STATUSES = [
  "DRAFT",
  "PENDING_PAYMENT",
  "CONFIRMED",
  "CANCELLED",
  "REFUNDED",
] as const;

export type RegistrationStatus = (typeof REGISTRATION_STATUSES)[number];

export const REGISTRATION_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const REGISTRATION_CODE_SEGMENT_LENGTH = 4;
export const REGISTRATION_CODE_MAX_RETRIES = 5;
export const REGISTRATION_CODE_RESPONSE_REGEX = /^OAK-(?:DEMO-)?[A-Z0-9]{4}-[A-Z0-9]{4}$/;

export const DRAFT_TTL_DAYS = 7;
export const DRAFT_TTL_MS = DRAFT_TTL_DAYS * 24 * 60 * 60 * 1000;

export const HOLD_TTL_MINUTES = 15;
export const HOLD_TTL_MS = HOLD_TTL_MINUTES * 60 * 1000;

export const REGISTRATION_IDEMPOTENCY_KEY_MIN_LENGTH = 8;
export const REGISTRATION_IDEMPOTENCY_KEY_MAX_LENGTH = 160;
export const CONFIRM_FREE_OUTBOX_TEMPLATE_VERSION = "confirm-es-v1.0.0" as const;

export const EVENT_TIMEZONE_MADRID = "Europe/Madrid" as const;
export const CURRENCY_EUR = "EUR" as const;

export function isValidRegistrationEventSlug(value: string): boolean {
  if (value.length < 3 || value.length > 100) {
    return false;
  }
  if (value.startsWith("-") || value.endsWith("-") || value.includes("--")) {
    return false;
  }
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    const isLower = code >= 0x61 && code <= 0x7a;
    const isDigit = code >= 0x30 && code <= 0x39;
    const isHyphen = code === 0x2d;
    if (!isLower && !isDigit && !isHyphen) {
      return false;
    }
  }
  return true;
}

export const REGISTRATION_CONSENT_PURPOSES = {
  EVENT_REGULATION_ACCEPTANCE: "EVENT_REGULATION_ACCEPTANCE",
  EVENT_COMMUNICATIONS: "EVENT_COMMUNICATIONS",
} as const;

export type RegistrationConsentPurpose =
  (typeof REGISTRATION_CONSENT_PURPOSES)[keyof typeof REGISTRATION_CONSENT_PURPOSES];

export const REGISTRATION_CONSENT_VERSION_MIN_LENGTH = 2;
export const REGISTRATION_CONSENT_VERSION_MAX_LENGTH = 40;

export const REGISTRATION_EXPIRED_DRAFT_CANCEL_REASON =
  "Expiración automática de borrador tras 7 días al iniciar nueva inscripción.";

export const REGISTRATION_DRAFT_CANCEL_REASON =
  "Cancelación explícita del borrador solicitada por el deportista.";

export const REGISTRATION_PENDING_CANCEL_REASON =
  "Cancelación explícita de inscripción pendiente solicitada por el deportista.";

export const REGISTRATION_FREE_CONFIRMED_CANCEL_REASON =
  "Cancelación explícita de inscripción gratuita confirmada solicitada por el deportista.";

export const REGISTRATION_HOLD_EXPIRED_RELEASE_REASON =
  "Liberación automática de plaza reservada tras expirar el plazo de 15 minutos.";

const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const STRICT_UTC_NO_MS_REGEX = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;
const STRICT_UTC_WITH_MS_REGEX = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

export function hasForbiddenControlOrHtmlChars(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f || code === 0x3c || code === 0x3e) {
      return true;
    }
  }
  return false;
}

export function isValidRegistrationCalendarDate(value: string): boolean {
  if (!ISO_DATE_REGEX.test(value)) {
    return false;
  }
  const [year, month, day] = value.split("-").map(Number);
  if (
    year === undefined ||
    month === undefined ||
    day === undefined ||
    year < 1000 ||
    year > 9999 ||
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31
  ) {
    return false;
  }
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return (
    parsed.getUTCFullYear() === year &&
    parsed.getUTCMonth() === month - 1 &&
    parsed.getUTCDate() === day
  );
}

export function isValidStrictUtcTimestamp(value: string): boolean {
  if (!STRICT_UTC_NO_MS_REGEX.test(value) && !STRICT_UTC_WITH_MS_REGEX.test(value)) {
    return false;
  }
  return !Number.isNaN(Date.parse(value));
}

export function computeDraftExpiresAtUtc(nowUtc: Date): string {
  return new Date(nowUtc.getTime() + DRAFT_TTL_MS).toISOString();
}

export function isDraftExpired(draftExpiresAtUtc: string | null, nowUtc: Date): boolean {
  if (draftExpiresAtUtc === null) {
    return true;
  }
  const expiresMs = Date.parse(draftExpiresAtUtc);
  if (Number.isNaN(expiresMs)) {
    return true;
  }
  return expiresMs <= nowUtc.getTime();
}

export function computeCompletedStage(input: {
  readonly status: RegistrationStatus;
  readonly hasParticipant: boolean;
  readonly hasRegulationConsent: boolean;
}): 1 | 2 | 3 | 4 {
  if (input.status === "CONFIRMED" || input.status === "REFUNDED") {
    return 4;
  }
  if (input.status === "PENDING_PAYMENT") {
    return 3;
  }
  if (input.hasParticipant && input.hasRegulationConsent) {
    return 3;
  }
  if (input.hasParticipant) {
    return 2;
  }
  return 1;
}

export function hasPriceTierChanged(input: {
  readonly status: RegistrationStatus;
  readonly registrationPriceTierId: string;
  readonly registrationUnitAmountCents: number;
  readonly registrationFeeCents: number;
  readonly registrationTotalCents: number;
  readonly registrationCurrency: string;
  readonly activeTier: {
    readonly id: string;
    readonly amountCents: number;
    readonly managementFeeCents: number;
    readonly totalCents: number;
    readonly currency: string;
  } | null;
}): boolean {
  if (input.status !== "DRAFT" || input.activeTier === null) {
    return false;
  }
  return (
    input.activeTier.id.toLowerCase() !== input.registrationPriceTierId.toLowerCase() ||
    input.activeTier.amountCents !== input.registrationUnitAmountCents ||
    input.activeTier.managementFeeCents !== input.registrationFeeCents ||
    input.activeTier.totalCents !== input.registrationTotalCents ||
    input.activeTier.currency !== input.registrationCurrency
  );
}

export function isHoldExpired(reservedUntilUtc: string | null, nowUtc: Date): boolean {
  if (reservedUntilUtc === null) {
    return true;
  }
  const expiresMs = Date.parse(reservedUntilUtc);
  if (Number.isNaN(expiresMs)) {
    return true;
  }
  return expiresMs <= nowUtc.getTime();
}

export function isValidOptionalIdempotencyKey(value: string | null): boolean {
  if (value === null) {
    return true;
  }
  if (hasForbiddenControlOrHtmlChars(value)) {
    return false;
  }
  const trimmed = value.trim();
  return (
    trimmed.length >= REGISTRATION_IDEMPOTENCY_KEY_MIN_LENGTH &&
    trimmed.length <= REGISTRATION_IDEMPOTENCY_KEY_MAX_LENGTH
  );
}

export function buildConfirmOutboxIdempotencyKey(registrationId: string): string {
  return `confirm:${registrationId.trim().toLowerCase()}`;
}

export type ConfirmFreeDecision =
  | "confirm_from_draft"
  | "confirm_from_pending"
  | "already_confirmed"
  | "payment_required"
  | "terminal_or_invalid";

export function evaluateConfirmFreeTransition(
  status: RegistrationStatus,
  totalCents: number,
): ConfirmFreeDecision {
  if (!Number.isSafeInteger(totalCents) || totalCents < 0) {
    return "terminal_or_invalid";
  }
  if (totalCents > 0) {
    return "payment_required";
  }
  if (status === "CONFIRMED") {
    return "already_confirmed";
  }
  if (status === "DRAFT") {
    return "confirm_from_draft";
  }
  if (status === "PENDING_PAYMENT") {
    return "confirm_from_pending";
  }
  return "terminal_or_invalid";
}

export type CancelDecision =
  | "cancel_draft"
  | "cancel_pending_release_slot"
  | "cancel_free_confirmed_release_slot"
  | "paid_cancel_requires_refund"
  | "terminal_or_invalid";

export function evaluateCancelTransition(
  status: RegistrationStatus,
  totalCents: number,
  eventStatus?: string,
): CancelDecision {
  if (!Number.isSafeInteger(totalCents) || totalCents < 0) {
    return "terminal_or_invalid";
  }
  if (status === "DRAFT") {
    return "cancel_draft";
  }
  if (status === "PENDING_PAYMENT") {
    return "cancel_pending_release_slot";
  }
  if (status === "CONFIRMED") {
    if (totalCents > 0) {
      return "paid_cancel_requires_refund";
    }
    if (eventStatus === "COMPLETED") {
      return "terminal_or_invalid";
    }
    return "cancel_free_confirmed_release_slot";
  }
  return "terminal_or_invalid";
}
