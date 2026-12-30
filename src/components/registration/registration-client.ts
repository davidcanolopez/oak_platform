import type { EventCapacityState } from "@/components/ui/StatusBadge";
import { formatEurCents } from "@/components/ui/PriceSummary";
import type { StepItem } from "@/components/ui/StepperProgress";
import {
  hasControlOrHtmlChars,
  isAtLeastAgeUtc,
  isFutureCalendarDateUtc,
  isValidIsoCalendarDate,
  MINIMUM_ADULT_AGE_YEARS,
} from "@/modules/athlete/domain/athlete-profile";
import { validateSafeInternalReturnTo } from "@/modules/identity/domain/return-to";
import {
  hasForbiddenControlOrHtmlChars,
  isValidStrictUtcTimestamp,
  type RegistrationStatus,
} from "@/modules/registration/domain/registration";
import {
  REGISTRATION_D1_09_DEFAULT_MESSAGE_ES,
  REGISTRATION_D1_09_MINOR_MESSAGE_ES,
} from "@/modules/registration/domain/registration-errors";
import type {
  PublicEventDetail,
  PublicModalityDto,
  PublicPriceTierDto,
} from "@/shared/contracts/catalog";
import type {
  MoneyEurCentsBreakdown,
  RegistrationDetailResponse,
  RegistrationParticipantDto,
} from "@/shared/contracts/registration";

export const REGISTRATION_CONSENT_VERSION = "v1.0-synthetic" as const;
export const EMERGENCY_CONTACT_DRAFT_MIN_LENGTH = 5;
export const EMERGENCY_CONTACT_DRAFT_MAX_LENGTH = 160;
export const EMERGENCY_CONTACT_PROFILE_SYNC_MAX_LENGTH = 120;
export const STRIPE_CHECKOUT_ALLOWED_HOSTNAME = "checkout.stripe.com" as const;
export const CHECKOUT_URL_MAX_LENGTH = 2048;

export const REGISTRATION_WIZARD_STEPS = ["modalidad", "datos", "revision", "pago"] as const;
export type RegistrationWizardStep = (typeof REGISTRATION_WIZARD_STEPS)[number];

export const REGISTRATION_NETWORK_ERROR_ES =
  "No hemos podido conectar con el servidor. Revisa tu conexión e inténtalo de nuevo; tus datos escritos se conservan.";
export const REGISTRATION_UNEXPECTED_ERROR_ES =
  "No hemos podido completar esta operación en este momento. Inténtalo de nuevo en unos instantes.";

export const REGISTRATION_D1_09_HINT_ES = REGISTRATION_D1_09_DEFAULT_MESSAGE_ES;
export const REGISTRATION_PROFILE_SYNC_HINT_ES =
  "Si marcas esta opción, también guardaremos en tu perfil tu nombre completo, fecha de nacimiento, teléfono y este contacto de emergencia en el campo nombre de contacto de emergencia (máximo 120 caracteres). Tu teléfono de emergencia previo del perfil y tu municipio se conservan sin cambios.";

export interface WizardEventSummary {
  readonly id: string;
  readonly slug: string;
  readonly title: string;
  readonly municipality: string;
  readonly locationName: string;
  readonly startsAtUtc: string;
  readonly registrationClosesAtUtc: string;
  readonly timezone: "Europe/Madrid";
  readonly regulationSummary: string;
  readonly cancellationPolicySummary: string;
  readonly publicContactEmail: string;
  readonly organizationDisplayName: string;
  readonly canRegister: boolean;
  readonly registrationBlockedReason: PublicEventDetail["registrationBlockedReason"];
  readonly modalities: readonly PublicModalityDto[];
}

export interface WizardParticipantClientData {
  readonly fullName: string;
  readonly email: string;
  readonly birthDate: string | null;
  readonly phone: string | null;
  readonly emergencyContact: string | null;
  readonly clubOrTeam: string | null;
}

export interface WizardProfilePrefill {
  readonly fullName: string;
  readonly birthDate: string | null;
  readonly phone: string | null;
  readonly emergencyContactName: string | null;
  readonly emergencyContactPhone: string | null;
}

/**
 * Client-safe projection of RegistrationDetailResponse omitting userId and internal document columns.
 */
export interface WizardRegistrationClientData {
  readonly id: string;
  readonly registrationCode: string;
  readonly eventId: string;
  readonly eventSlug: string;
  readonly eventTitle: string;
  readonly eventStartsAtUtc: string;
  readonly eventTimezone: "Europe/Madrid";
  readonly eventModalityId: string;
  readonly modalityName: string;
  readonly priceTierId: string;
  readonly status: RegistrationStatus;
  readonly completedStage: number;
  readonly pricing: MoneyEurCentsBreakdown;
  readonly priceChangedSinceDraft: boolean;
  readonly draftExpiresAtUtc: string | null;
  readonly reservedUntilUtc: string | null;
  readonly confirmedAtUtc: string | null;
  readonly participant: WizardParticipantClientData | null;
}

export interface WizardNotice {
  readonly tone: "info" | "warning" | "success" | "danger";
  readonly title: string;
  readonly description: string;
}

export interface WizardApiFieldError {
  readonly field: string;
  readonly message: string;
}

export interface ParsedWizardApiError {
  readonly code: string;
  readonly status: number;
  readonly title: string;
  readonly description: string;
  readonly fieldErrors: readonly WizardApiFieldError[];
  readonly retryAfterSeconds?: number;
  readonly requiresLogin: boolean;
  readonly isDraftExpired: boolean;
  readonly isPriceChanged: boolean;
  readonly isStageIncomplete: boolean;
}

export interface ParticipantFormValues {
  readonly fullName: string;
  readonly email: string;
  readonly birthDate: string;
  readonly phone: string;
  readonly emergencyContact: string;
  readonly clubOrTeam: string;
  readonly alsoSaveToProfile: boolean;
}

export interface ParticipantFormErrors {
  fullName?: string;
  email?: string;
  birthDate?: string;
  phone?: string;
  emergencyContact?: string;
  clubOrTeam?: string;
}

export interface ParsedCheckoutSessionResponse {
  readonly registrationId: string;
  readonly paymentId: string;
  readonly status: "PENDING_PAYMENT";
  readonly mode: "test";
  readonly checkoutUrl: string;
  readonly reservedUntilUtc: string;
  readonly pricing: MoneyEurCentsBreakdown;
}

const STRICT_UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BASIC_EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const MADRID_DATETIME_FORMATTER = new Intl.DateTimeFormat("es-ES", {
  timeZone: "Europe/Madrid",
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

const DISTANCE_FORMATTER = new Intl.NumberFormat("es-ES", {
  minimumFractionDigits: 0,
  maximumFractionDigits: 1,
});

export function isStrictUuid(value: string | null | undefined): value is string {
  if (typeof value !== "string") {
    return false;
  }
  return STRICT_UUID_PATTERN.test(value.trim());
}

export function generateIdempotencyKey(): string {
  return globalThis.crypto.randomUUID();
}

/**
 * Local strict validator for Stripe Hosted Checkout URLs without importing @/modules/payments
 * or @/shared/contracts/payments.
 */
export function isSafeStripeCheckoutUrl(rawUrl: unknown): rawUrl is string {
  if (
    typeof rawUrl !== "string" ||
    rawUrl.length === 0 ||
    rawUrl.length > CHECKOUT_URL_MAX_LENGTH
  ) {
    return false;
  }
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return false;
  }
  return (
    parsed.protocol === "https:" &&
    parsed.hostname.toLowerCase() === STRIPE_CHECKOUT_ALLOWED_HOSTNAME &&
    parsed.port === "" &&
    parsed.username === "" &&
    parsed.password === ""
  );
}

export function buildRetoPublicHref(eventSlug: string): string {
  return `/retos/${encodeURIComponent(eventSlug)}`;
}

export function buildWizardStepHref(
  eventId: string,
  step: RegistrationWizardStep,
  draftId?: string | null,
): string {
  const basePath = `/inscripciones/${encodeURIComponent(eventId)}/${step}`;
  if (draftId && isStrictUuid(draftId)) {
    return `${basePath}?draftId=${encodeURIComponent(draftId.toLowerCase())}`;
  }
  return basePath;
}

export function buildWizardLoginHref(returnPath: string, motivo?: "sesion-expirada"): string {
  const checked = validateSafeInternalReturnTo(returnPath);
  const safeTarget = checked.valid ? checked.value : "/explorar";
  const base = `/entrar?returnTo=${encodeURIComponent(safeTarget)}`;
  return motivo ? `${base}&motivo=${motivo}` : base;
}

export function buildWizardSteps(input: {
  readonly eventId: string;
  readonly currentStep: RegistrationWizardStep;
  readonly completedStage: number;
  readonly draftId?: string | null;
  readonly canNavigateBack: boolean;
}): readonly StepItem[] {
  const labels: readonly { readonly id: RegistrationWizardStep; readonly label: string }[] = [
    { id: "modalidad", label: "Modalidad" },
    { id: "datos", label: "Datos" },
    { id: "revision", label: "Revisión" },
    { id: "pago", label: "Pago" },
  ];
  const currentIdx = REGISTRATION_WIZARD_STEPS.indexOf(input.currentStep);

  return labels.map((entry, idx) => {
    const stepNumber = idx + 1;
    let status: StepItem["status"];
    if (idx === currentIdx) {
      status = "current";
    } else if (idx < currentIdx || stepNumber <= input.completedStage) {
      status = "completed";
    } else {
      status = "upcoming";
    }

    const allowHref = status === "completed" && input.canNavigateBack && idx < currentIdx;

    return {
      id: entry.id,
      label: entry.label,
      status,
      ...(allowHref ? { href: buildWizardStepHref(input.eventId, entry.id, input.draftId) } : {}),
    };
  });
}

export function toWizardEventSummary(detail: PublicEventDetail): WizardEventSummary {
  return {
    id: detail.id,
    slug: detail.slug,
    title: detail.title,
    municipality: detail.municipality,
    locationName: detail.locationName,
    startsAtUtc: detail.startsAtUtc,
    registrationClosesAtUtc: detail.registrationClosesAtUtc,
    timezone: detail.timezone,
    regulationSummary: detail.regulationSummary,
    cancellationPolicySummary: detail.cancellationPolicySummary,
    publicContactEmail: detail.publicContactEmail,
    organizationDisplayName: detail.organization.displayName,
    canRegister: detail.canRegister,
    registrationBlockedReason: detail.registrationBlockedReason,
    modalities: detail.modalities,
  };
}

function toWizardParticipant(
  participant: RegistrationParticipantDto | null,
): WizardParticipantClientData | null {
  if (!participant) {
    return null;
  }
  return {
    fullName: participant.fullName,
    email: participant.email,
    birthDate: participant.birthDate,
    phone: participant.phone,
    emergencyContact: participant.emergencyContact,
    clubOrTeam: participant.clubOrTeam,
  };
}

export function toWizardRegistrationClientData(
  detail: RegistrationDetailResponse,
): WizardRegistrationClientData {
  return {
    id: detail.id,
    registrationCode: detail.registrationCode,
    eventId: detail.eventId,
    eventSlug: detail.eventSlug,
    eventTitle: detail.eventTitle,
    eventStartsAtUtc: detail.eventStartsAtUtc,
    eventTimezone: detail.eventTimezone,
    eventModalityId: detail.eventModalityId,
    modalityName: detail.modalityName,
    priceTierId: detail.priceTierId,
    status: detail.status,
    completedStage: detail.completedStage,
    pricing: {
      unitAmountCents: detail.pricing.unitAmountCents,
      feeCents: detail.pricing.feeCents,
      totalCents: detail.pricing.totalCents,
      currency: detail.pricing.currency,
    },
    priceChangedSinceDraft: detail.priceChangedSinceDraft,
    draftExpiresAtUtc: detail.draftExpiresAtUtc,
    reservedUntilUtc: detail.reservedUntilUtc,
    confirmedAtUtc: detail.confirmedAtUtc,
    participant: toWizardParticipant(detail.participant),
  };
}

export function formatMadridTimestamp(isoUtc: string | null | undefined): string {
  if (!isoUtc) {
    return "No disponible (Europe/Madrid)";
  }
  const parsed = new Date(isoUtc);
  if (Number.isNaN(parsed.getTime())) {
    return "No disponible (Europe/Madrid)";
  }
  return `${MADRID_DATETIME_FORMATTER.format(parsed)} (Europe/Madrid)`;
}

export function formatPriceLabel(totalCents: number): string {
  return totalCents === 0 ? "Gratuita (0,00 EUR)" : formatEurCents(totalCents);
}

export function formatModalityDistance(distanceMeters: number): string {
  return `${DISTANCE_FORMATTER.format(Math.max(0, distanceMeters) / 1000)} km`;
}

export function formatModalityLevel(level: PublicModalityDto["level"]): string {
  switch (level) {
    case "INICIACION":
      return "Iniciación";
    case "MEDIO":
      return "Medio";
    case "AVANZADO":
      return "Avanzado";
  }
}

export function formatModalityTimeLimit(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) {
    return `${String(rest)} min`;
  }
  if (rest === 0) {
    return `${String(hours)} h`;
  }
  return `${String(hours)} h ${String(rest)} min`;
}

export function resolveWizardCapacityState(modality: PublicModalityDto): EventCapacityState {
  switch (modality.availabilityState) {
    case "AVAILABLE":
      return "available";
    case "LAST_SPOT":
      return "last_spot";
    case "SOLD_OUT":
      return "sold_out";
  }
}

export function resolveActiveTierLabel(activePriceTier: PublicPriceTierDto | null): string {
  if (!activePriceTier) {
    return "Sin tramo de tarifa activo";
  }
  return formatPriceLabel(activePriceTier.totalCents);
}

export function isModalitySelectable(
  eventCanRegister: boolean,
  modality: PublicModalityDto,
): boolean {
  return eventCanRegister && modality.remainingSpots > 0 && modality.activePriceTier !== null;
}

export function composeInitialEmergencyContact(
  participant: WizardParticipantClientData | null,
  profile: WizardProfilePrefill | null,
): string {
  if (participant?.emergencyContact) {
    return participant.emergencyContact;
  }
  if (!profile) {
    return "";
  }
  const parts = [
    profile.emergencyContactName?.trim() ?? "",
    profile.emergencyContactPhone?.trim() ?? "",
  ].filter((part) => part.length > 0);
  return parts.join(" — ");
}

/**
 * Computes initial step-2 form values from draft.participant or reusable profile.
 * Email intentionally remains empty until the user enters it or saves step 2.
 */
export function buildInitialParticipantValues(
  participant: WizardParticipantClientData | null,
  profile: WizardProfilePrefill | null,
): ParticipantFormValues {
  if (participant) {
    return {
      fullName: participant.fullName,
      email: participant.email,
      birthDate: participant.birthDate ?? "",
      phone: participant.phone ?? "",
      emergencyContact: participant.emergencyContact ?? "",
      clubOrTeam: participant.clubOrTeam ?? "",
      alsoSaveToProfile: false,
    };
  }
  return {
    fullName: profile?.fullName ?? "",
    email: "",
    birthDate: profile?.birthDate ?? "",
    phone: profile?.phone ?? "",
    emergencyContact: composeInitialEmergencyContact(null, profile),
    clubOrTeam: "",
    alsoSaveToProfile: false,
  };
}

export function validateParticipantFormClient(
  values: ParticipantFormValues,
  nowUtc: Date = new Date(),
): ParticipantFormErrors {
  const errors: ParticipantFormErrors = {};
  const fullName = values.fullName.trim();
  const email = values.email.trim();
  const birthDate = values.birthDate.trim();
  const phone = values.phone.trim();
  const emergencyContact = values.emergencyContact.trim();
  const clubOrTeam = values.clubOrTeam.trim();

  if (
    fullName.length < 2 ||
    fullName.length > 120 ||
    hasControlOrHtmlChars(fullName) ||
    hasForbiddenControlOrHtmlChars(fullName)
  ) {
    errors.fullName = "Introduce tu nombre completo (entre 2 y 120 caracteres válidos).";
  }

  if (email.length < 3 || email.length > 254 || !BASIC_EMAIL_PATTERN.test(email)) {
    errors.email = "Introduce un correo electrónico de contacto válido.";
  }

  if (birthDate.length > 0) {
    if (!isValidIsoCalendarDate(birthDate)) {
      errors.birthDate = "Introduce una fecha de nacimiento válida (AAAA-MM-DD).";
    } else if (isFutureCalendarDateUtc(birthDate, nowUtc)) {
      errors.birthDate = "La fecha de nacimiento no puede ser futura.";
    } else if (!isAtLeastAgeUtc(birthDate, nowUtc, MINIMUM_ADULT_AGE_YEARS)) {
      errors.birthDate = REGISTRATION_D1_09_MINOR_MESSAGE_ES;
    }
  }

  if (
    phone.length > 0 &&
    (phone.length < 6 || phone.length > 30 || hasForbiddenControlOrHtmlChars(phone))
  ) {
    errors.phone = "Introduce un teléfono válido de entre 6 y 30 caracteres.";
  }

  if (
    emergencyContact.length < EMERGENCY_CONTACT_DRAFT_MIN_LENGTH ||
    emergencyContact.length > EMERGENCY_CONTACT_DRAFT_MAX_LENGTH ||
    hasForbiddenControlOrHtmlChars(emergencyContact)
  ) {
    errors.emergencyContact =
      "Indica un contacto de emergencia de entre 5 y 160 caracteres válidos.";
  } else if (
    values.alsoSaveToProfile &&
    emergencyContact.length > EMERGENCY_CONTACT_PROFILE_SYNC_MAX_LENGTH
  ) {
    errors.emergencyContact =
      "Para guardar también estos datos en tu perfil, el contacto de emergencia no puede superar los 120 caracteres. Acórtalo o desmarca la opción de guardar en perfil.";
  }

  if (
    clubOrTeam.length > 120 ||
    (clubOrTeam.length > 0 && hasForbiddenControlOrHtmlChars(clubOrTeam))
  ) {
    errors.clubOrTeam = "El club o equipo admite hasta 120 caracteres válidos.";
  }

  return errors;
}

export function formatRemainingCountdown(
  reservedUntilUtc: string | null,
  nowMs: number,
): {
  readonly expired: boolean;
  readonly remainingMs: number;
  readonly label: string;
} {
  if (!reservedUntilUtc) {
    return { expired: true, remainingMs: 0, label: "00:00" };
  }
  const expiresMs = Date.parse(reservedUntilUtc);
  if (Number.isNaN(expiresMs) || expiresMs <= nowMs) {
    return { expired: true, remainingMs: 0, label: "00:00" };
  }
  const remainingMs = expiresMs - nowMs;
  const totalSeconds = Math.ceil(remainingMs / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return {
    expired: false,
    remainingMs,
    label: `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`,
  };
}

export function isBrowserOffline(): boolean {
  return typeof navigator !== "undefined" && navigator.onLine === false;
}

export async function readSafeJson(response: Response): Promise<Record<string, unknown> | null> {
  try {
    const parsed: unknown = await response.json();
    if (parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    return null;
  } catch {
    return null;
  }
}

export function parseRetryAfterSeconds(headerValue: string | null): number | undefined {
  if (!headerValue) {
    return undefined;
  }
  const trimmed = headerValue.trim();
  if (!/^[0-9]+$/.test(trimmed)) {
    return undefined;
  }
  const seconds = Number.parseInt(trimmed, 10);
  if (!Number.isFinite(seconds) || seconds <= 0 || seconds > 86400) {
    return undefined;
  }
  return seconds;
}

function readStringField(
  payload: Record<string, unknown> | null,
  field: "code" | "userMessageEs" | "correlationId",
): string | undefined {
  if (!payload) {
    return undefined;
  }
  let raw: unknown;
  switch (field) {
    case "code":
      raw = payload.code;
      break;
    case "userMessageEs":
      raw = payload.userMessageEs;
      break;
    case "correlationId":
      raw = payload.correlationId;
      break;
  }
  if (typeof raw !== "string") {
    return undefined;
  }
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function extractFieldErrors(payload: Record<string, unknown> | null): WizardApiFieldError[] {
  if (!payload || !Array.isArray(payload.fieldErrors)) {
    return [];
  }
  const list: WizardApiFieldError[] = [];
  for (const item of payload.fieldErrors) {
    if (item === null || typeof item !== "object" || Array.isArray(item)) {
      continue;
    }
    const rec = item as Record<string, unknown>;
    const field = typeof rec.field === "string" ? rec.field.trim() : "";
    const message = typeof rec.userMessageEs === "string" ? rec.userMessageEs.trim() : "";
    if (field.length > 0 && message.length > 0) {
      list.push({ field, message });
    }
  }
  return list;
}

export function extractRegistrationClientDataFromPayload(
  payload: Record<string, unknown> | null,
): WizardRegistrationClientData | null {
  if (
    !payload ||
    !isStrictUuid(typeof payload.id === "string" ? payload.id : null) ||
    typeof payload.registrationCode !== "string" ||
    !isStrictUuid(typeof payload.eventId === "string" ? payload.eventId : null) ||
    typeof payload.eventSlug !== "string" ||
    typeof payload.eventTitle !== "string" ||
    typeof payload.eventStartsAtUtc !== "string" ||
    payload.eventTimezone !== "Europe/Madrid" ||
    !isStrictUuid(typeof payload.eventModalityId === "string" ? payload.eventModalityId : null) ||
    typeof payload.modalityName !== "string" ||
    !isStrictUuid(typeof payload.priceTierId === "string" ? payload.priceTierId : null) ||
    typeof payload.status !== "string" ||
    typeof payload.completedStage !== "number" ||
    typeof payload.priceChangedSinceDraft !== "boolean"
  ) {
    return null;
  }

  const validStatuses: readonly RegistrationStatus[] = [
    "DRAFT",
    "PENDING_PAYMENT",
    "CONFIRMED",
    "CANCELLED",
    "REFUNDED",
  ];
  if (!validStatuses.includes(payload.status as RegistrationStatus)) {
    return null;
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
    pricingRec.unitAmountCents + pricingRec.feeCents !== pricingRec.totalCents
  ) {
    return null;
  }

  let participant: WizardParticipantClientData | null = null;
  if (
    payload.participant !== null &&
    payload.participant !== undefined &&
    typeof payload.participant === "object" &&
    !Array.isArray(payload.participant)
  ) {
    const pRec = payload.participant as Record<string, unknown>;
    if (typeof pRec.fullName === "string" && typeof pRec.email === "string") {
      participant = {
        fullName: pRec.fullName,
        email: pRec.email,
        birthDate: typeof pRec.birthDate === "string" ? pRec.birthDate : null,
        phone: typeof pRec.phone === "string" ? pRec.phone : null,
        emergencyContact: typeof pRec.emergencyContact === "string" ? pRec.emergencyContact : null,
        clubOrTeam: typeof pRec.clubOrTeam === "string" ? pRec.clubOrTeam : null,
      };
    }
  }

  return {
    id: (payload.id as string).toLowerCase(),
    registrationCode: payload.registrationCode,
    eventId: (payload.eventId as string).toLowerCase(),
    eventSlug: payload.eventSlug,
    eventTitle: payload.eventTitle,
    eventStartsAtUtc: payload.eventStartsAtUtc,
    eventTimezone: "Europe/Madrid",
    eventModalityId: (payload.eventModalityId as string).toLowerCase(),
    modalityName: payload.modalityName,
    priceTierId: (payload.priceTierId as string).toLowerCase(),
    status: payload.status as RegistrationStatus,
    completedStage: payload.completedStage,
    pricing: {
      unitAmountCents: pricingRec.unitAmountCents,
      feeCents: pricingRec.feeCents,
      totalCents: pricingRec.totalCents,
      currency: "EUR",
    },
    priceChangedSinceDraft: payload.priceChangedSinceDraft,
    draftExpiresAtUtc:
      typeof payload.draftExpiresAtUtc === "string" ? payload.draftExpiresAtUtc : null,
    reservedUntilUtc:
      typeof payload.reservedUntilUtc === "string" ? payload.reservedUntilUtc : null,
    confirmedAtUtc: typeof payload.confirmedAtUtc === "string" ? payload.confirmedAtUtc : null,
    participant,
  };
}

/**
 * Validates POST /api/v1/registrations/[id]/checkout response strictly using local URL guards.
 */
export function parseCheckoutSessionResponse(
  payload: Record<string, unknown> | null,
): ParsedCheckoutSessionResponse | null {
  if (
    !payload ||
    !isStrictUuid(typeof payload.registrationId === "string" ? payload.registrationId : null) ||
    !isStrictUuid(typeof payload.paymentId === "string" ? payload.paymentId : null) ||
    payload.status !== "PENDING_PAYMENT" ||
    payload.mode !== "test" ||
    !isSafeStripeCheckoutUrl(payload.checkoutUrl) ||
    typeof payload.reservedUntilUtc !== "string" ||
    !isValidStrictUtcTimestamp(payload.reservedUntilUtc)
  ) {
    return null;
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
    pricingRec.unitAmountCents + pricingRec.feeCents !== pricingRec.totalCents
  ) {
    return null;
  }

  return {
    registrationId: (payload.registrationId as string).toLowerCase(),
    paymentId: (payload.paymentId as string).toLowerCase(),
    status: "PENDING_PAYMENT",
    mode: "test",
    checkoutUrl: payload.checkoutUrl,
    reservedUntilUtc: payload.reservedUntilUtc,
    pricing: {
      unitAmountCents: pricingRec.unitAmountCents,
      feeCents: pricingRec.feeCents,
      totalCents: pricingRec.totalCents,
      currency: "EUR",
    },
  };
}

export function parseRegistrationApiError(
  status: number,
  payload: Record<string, unknown> | null,
  retryAfterHeader: string | null,
  fallbackTitle: string,
): ParsedWizardApiError {
  const code = readStringField(payload, "code") ?? "HTTP_ERROR";
  const serverMessage = readStringField(payload, "userMessageEs");
  const correlationId = readStringField(payload, "correlationId");
  const fieldErrors = extractFieldErrors(payload);
  const safeRef =
    status >= 500 && isStrictUuid(correlationId) ? ` Referencia de soporte: ${correlationId}.` : "";

  if (status === 401 || code === "UNAUTHORIZED") {
    return {
      code: "UNAUTHORIZED",
      status: 401,
      title: "Tu sesión ha caducado",
      description: serverMessage ?? "Vuelve a iniciar sesión para continuar con tu inscripción.",
      fieldErrors: [],
      requiresLogin: true,
      isDraftExpired: false,
      isPriceChanged: false,
      isStageIncomplete: false,
    };
  }

  if (status === 410 || code === "REGISTRATION_DRAFT_EXPIRED") {
    return {
      code: "REGISTRATION_DRAFT_EXPIRED",
      status: 410,
      title: "Tu borrador ha caducado",
      description:
        serverMessage ??
        "El borrador guardado ha superado los 7 días de validez. Elige modalidad para iniciar uno nuevo.",
      fieldErrors: [],
      requiresLogin: false,
      isDraftExpired: true,
      isPriceChanged: false,
      isStageIncomplete: false,
    };
  }

  if (code === "PRICE_TIER_CHANGED") {
    return {
      code: "PRICE_TIER_CHANGED",
      status,
      title: "La tarifa vigente ha cambiado",
      description:
        serverMessage ??
        "El importe de esta modalidad se ha actualizado desde que iniciaste el borrador. Actualiza el importe con la tarifa vigente antes de continuar.",
      fieldErrors: [],
      requiresLogin: false,
      isDraftExpired: false,
      isPriceChanged: true,
      isStageIncomplete: false,
    };
  }

  if (code === "REGISTRATION_STAGE_INCOMPLETE") {
    return {
      code: "REGISTRATION_STAGE_INCOMPLETE",
      status,
      title: "Falta completar el paso anterior",
      description:
        serverMessage ??
        "Guarda primero los datos del participante antes de continuar con la revisión.",
      fieldErrors,
      requiresLogin: false,
      isDraftExpired: false,
      isPriceChanged: false,
      isStageIncomplete: true,
    };
  }

  if (status === 429 || code === "TOO_MANY_REQUESTS") {
    const retryAfterSeconds = parseRetryAfterSeconds(retryAfterHeader);
    const waitHint =
      retryAfterSeconds !== undefined
        ? ` Espera ${String(retryAfterSeconds)} segundos antes de reintentar.`
        : " Espera unos segundos antes de reintentar.";
    return {
      code: "TOO_MANY_REQUESTS",
      status: 429,
      title: "Demasiadas solicitudes seguidas",
      description: `Has alcanzado temporalmente el límite de intentos.${waitHint}`,
      fieldErrors: [],
      retryAfterSeconds,
      requiresLogin: false,
      isDraftExpired: false,
      isPriceChanged: false,
      isStageIncomplete: false,
    };
  }

  if (
    status === 503 ||
    code === "SERVICE_UNAVAILABLE" ||
    code === "CHECKOUT_PROVIDER_UNAVAILABLE"
  ) {
    return {
      code,
      status: 503,
      title: "Pasarela de pago no disponible",
      description: `${
        serverMessage ??
        "No ha sido posible conectar con la pasarela de pago en modo test en este entorno. No se ha realizado ningún cobro y tu borrador sigue guardado."
      }${safeRef}`,
      fieldErrors: [],
      requiresLogin: false,
      isDraftExpired: false,
      isPriceChanged: false,
      isStageIncomplete: false,
    };
  }

  if (code === "POLICY_LOCKED_BY_D1_09") {
    return {
      code,
      status,
      title: "Restricción de privacidad vigente (D1-09)",
      description: serverMessage ?? REGISTRATION_D1_09_DEFAULT_MESSAGE_ES,
      fieldErrors,
      requiresLogin: false,
      isDraftExpired: false,
      isPriceChanged: false,
      isStageIncomplete: false,
    };
  }

  if (status === 409) {
    return {
      code,
      status: 409,
      title: fallbackTitle,
      description:
        serverMessage ??
        "El estado de la inscripción o del evento ha cambiado. Revisa la información actualizada antes de reintentar.",
      fieldErrors,
      requiresLogin: false,
      isDraftExpired: false,
      isPriceChanged: false,
      isStageIncomplete: false,
    };
  }

  if (status === 422 || code === "VALIDATION_ERROR") {
    return {
      code,
      status: 422,
      title: "Revisa los datos introducidos",
      description: serverMessage ?? "Corrige los campos marcados antes de continuar.",
      fieldErrors,
      requiresLogin: false,
      isDraftExpired: false,
      isPriceChanged: false,
      isStageIncomplete: false,
    };
  }

  if (status === 403 || code === "FORBIDDEN") {
    return {
      code,
      status: 403,
      title: "Acción no permitida",
      description: serverMessage ?? "Tu sesión actual no tiene permiso para realizar esta acción.",
      fieldErrors: [],
      requiresLogin: false,
      isDraftExpired: false,
      isPriceChanged: false,
      isStageIncomplete: false,
    };
  }

  return {
    code,
    status,
    title: fallbackTitle,
    description: `${serverMessage ?? REGISTRATION_UNEXPECTED_ERROR_ES}${safeRef}`,
    fieldErrors,
    requiresLogin: false,
    isDraftExpired: false,
    isPriceChanged: false,
    isStageIncomplete: false,
  };
}
