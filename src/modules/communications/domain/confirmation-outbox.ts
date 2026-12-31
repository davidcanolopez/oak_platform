/**
 * Pure domain contracts, config validation, backoff/error classification and safe es-ES
 * confirmation email template rendering for UC-COM-01 / EVT-COM-01 (P4-010 / AC-J04-08).
 * ZERO imports from resend, DB drivers, framework packages or environment modules.
 */
import { z } from "zod";

export const CONFIRMATION_TEMPLATE_VERSION = "confirm-es-v1.0.0" as const;
export const CONFIRMATION_EMAIL_PROVIDER = "resend_sandbox" as const;
export const CONFIRMATION_EMAIL_LOCALE = "es-ES" as const;
export const CONFIRMATION_EMAIL_TIMEOUT_MS = 5_000;
export const CONFIRMATION_OUTBOX_MAX_ATTEMPTS = 5;
export const CONFIRMATION_OUTBOX_DEFAULT_LEASE_SECONDS = 60;
export const CONFIRMATION_OUTBOX_DEFAULT_BATCH_LIMIT = 10;
export const CONFIRMATION_RETRY_BACKOFF_SECONDS = [60, 300, 900, 3600] as const;

export const OUTBOX_ERROR_CODE_REGEX = /^[A-Z0-9_]{1,64}$/;
export const OUTBOX_IDEMPOTENCY_KEY_REGEX =
  /^(confirm:[0-9a-fA-F-]{36}|briefing:[0-9a-fA-F-]{36}:[0-9a-fA-F-]{36})$/;
export const CONFIRMATION_IDEMPOTENCY_KEY_REGEX = /^confirm:[0-9a-f-]{36}$/;
export const REGISTRATION_CODE_REGEX = /^OAK-(?:DEMO-)?[A-Z0-9]{4}-[A-Z0-9]{4}$/;

const UTC_TIMESTAMP_BASE_REGEX = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/;
const UTC_FRACTIONAL_REGEX = /^\.\d{1,6}$/;
const CONTROL_CHAR_REGEX = /[\u0000-\u001F\u007F]/;
const CONTROL_CHAR_GLOBAL_REGEX = /[\u0000-\u001F\u007F]+/g;

function isUtcIsoTimestamp(value: string): boolean {
  if (!value.endsWith("Z") || !UTC_TIMESTAMP_BASE_REGEX.test(value)) {
    return false;
  }
  const tail = value.slice(19, -1);
  if (tail.length > 0 && !UTC_FRACTIONAL_REGEX.test(tail)) {
    return false;
  }
  return !Number.isNaN(Date.parse(value));
}

const UtcTimestampSchema = z.string().refine(isUtcIsoTimestamp, {
  message: "Must be a valid UTC ISO-8601 timestamp ending with Z.",
});

export const CommunicationOutboxSafeTemplateDataSchema = z.strictObject({
  registrationCode: z.string().regex(REGISTRATION_CODE_REGEX).optional(),
  totalCents: z.number().int().nonnegative().optional(),
  currency: z.literal("EUR").optional(),
  batchId: z.uuid().optional(),
  subjectCode: z.string().max(120).optional(),
});

/**
 * Mirrors docs/architecture/contracts/oak-events.v1.json#/$defs/CommunicationOutboxRecord.
 * Strictly excludes internal queue columns (attempt_count, claimed_until_utc,
 * next_retry_at_utc, last_error_code, updated_at_utc).
 */
export const CommunicationOutboxRecordSchema = z.strictObject({
  contractVersion: z.literal("1.0.0"),
  category: z.literal("COMMUNICATION_OUTBOX"),
  id: z.uuid(),
  idempotencyKey: z.string().regex(OUTBOX_IDEMPOTENCY_KEY_REGEX),
  registrationId: z.uuid().nullable().optional(),
  eventId: z.uuid(),
  recipientUserId: z.uuid(),
  communicationType: z.enum(["REGISTRATION_CONFIRMATION", "ORGANIZER_BRIEFING"]),
  provider: z.literal("resend_sandbox"),
  providerMessageId: z.string().max(128).nullable().optional(),
  status: z.enum(["PENDING", "SENT", "FAILED"]),
  templateVersion: z.string().min(2).max(40),
  locale: z.literal("es-ES").optional(),
  createdAtUtc: UtcTimestampSchema,
  sentAtUtc: UtcTimestampSchema.nullable().optional(),
  safeTemplateData: CommunicationOutboxSafeTemplateDataSchema.optional(),
});

export type CommunicationOutboxRecord = z.infer<typeof CommunicationOutboxRecordSchema>;

export const EnqueueConfirmationInputSchema = z.strictObject({
  registrationId: z.uuid(),
  eventId: z.uuid(),
  recipientUserId: z.uuid(),
  templateVersion: z.string().min(2).max(40).default(CONFIRMATION_TEMPLATE_VERSION),
  registrationCode: z.string().regex(REGISTRATION_CODE_REGEX),
  totalCents: z.number().int().nonnegative(),
  currency: z.literal("EUR"),
});

export type EnqueueConfirmationInput = z.infer<typeof EnqueueConfirmationInputSchema>;

export const DispatchItemOutcomeSchema = z.strictObject({
  communicationLogId: z.uuid(),
  registrationId: z.uuid(),
  status: z.enum(["SENT", "PENDING", "FAILED", "UNCHANGED"]),
  attemptCount: z.number().int().nonnegative(),
  providerMessageId: z.string().max(128).nullable(),
  errorCode: z.string().regex(OUTBOX_ERROR_CODE_REGEX).nullable(),
  nextRetryAtUtc: UtcTimestampSchema.nullable(),
});

export type DispatchItemOutcome = z.infer<typeof DispatchItemOutcomeSchema>;

export const DispatchResultSchema = z.strictObject({
  claimed: z.number().int().nonnegative(),
  sent: z.number().int().nonnegative(),
  retried: z.number().int().nonnegative(),
  failedPermanent: z.number().int().nonnegative(),
  blockedNonSynthetic: z.number().int().nonnegative(),
  unchanged: z.number().int().nonnegative(),
  items: z.array(DispatchItemOutcomeSchema),
});

export type DispatchResult = z.infer<typeof DispatchResultSchema>;

export interface ClaimedConfirmationOutboxRow {
  readonly id: string;
  readonly idempotencyKey: string;
  readonly registrationId: string;
  readonly eventId: string;
  readonly recipientUserId: string;
  readonly communicationType: "REGISTRATION_CONFIRMATION";
  readonly provider: "resend_sandbox";
  readonly status: "PENDING";
  readonly templateVersion: string;
  readonly createdAtUtc: string;
  readonly attemptCount: number;
  readonly claimedUntilUtc: string;
  readonly recipientEmail: string;
  readonly registrationCode: string;
  readonly unitAmountCents: number;
  readonly feeCents: number;
  readonly totalCents: number;
  readonly currency: "EUR";
  readonly confirmedAtUtc: string;
  readonly eventTitle: string;
  readonly eventStartsAtUtc: string;
  readonly eventTimezone: string;
  readonly eventLocationName: string;
  readonly eventMunicipality: string;
  readonly modalityName: string;
}

export interface ClaimPendingConfirmationsInput {
  readonly limit: number;
  readonly maxAttempts: number;
  readonly leaseSeconds: number;
  readonly communicationLogId?: string | null;
  readonly registrationId?: string | null;
  readonly nowUtc?: Date;
  readonly correlationId: string;
}

export interface MarkConfirmationSentInput {
  readonly communicationLogId: string;
  readonly providerMessageId: string;
  readonly nowUtc?: Date;
  readonly correlationId: string;
}

export interface MarkConfirmationSentResult {
  readonly id: string;
  readonly status: "PENDING" | "SENT" | "FAILED";
  readonly providerMessageId: string | null;
  readonly sentAtUtc: string | null;
  readonly updated: boolean;
}

export interface MarkConfirmationFailedInput {
  readonly communicationLogId: string;
  readonly errorCode: string;
  readonly permanent: boolean;
  readonly backoffSeconds: number;
  readonly maxAttempts: number;
  readonly nowUtc?: Date;
  readonly correlationId: string;
}

export interface MarkConfirmationFailedResult {
  readonly id: string;
  readonly status: "PENDING" | "SENT" | "FAILED";
  readonly attemptCount: number;
  readonly nextRetryAtUtc: string | null;
  readonly lastErrorCode: string | null;
  readonly updated: boolean;
}

export interface CommunicationOutboxRepository {
  claimPendingConfirmations(
    input: ClaimPendingConfirmationsInput,
  ): Promise<readonly ClaimedConfirmationOutboxRow[]>;
  markConfirmationSent(
    input: MarkConfirmationSentInput,
  ): Promise<MarkConfirmationSentResult | null>;
  markConfirmationFailed(
    input: MarkConfirmationFailedInput,
  ): Promise<MarkConfirmationFailedResult | null>;
}

export interface SendConfirmationEmailRequest {
  readonly from: string;
  readonly to: string;
  readonly subject: string;
  readonly html: string;
  readonly text: string;
  readonly idempotencyKey: string;
  readonly signal?: AbortSignal;
}

export type SendConfirmationEmailResponse =
  | {
      readonly ok: true;
      readonly providerMessageId: string;
    }
  | {
      readonly ok: false;
      readonly errorCode: string;
      readonly permanent: boolean;
    };

export interface ConfirmationEmailClient {
  sendConfirmationEmail(
    request: SendConfirmationEmailRequest,
  ): Promise<SendConfirmationEmailResponse>;
}

export type ConfirmationEmailConfigFailureReason =
  | "missing_resend_api_key"
  | "invalid_resend_api_key"
  | "missing_email_from"
  | "invalid_email_from"
  | "non_synthetic_email_from"
  | "missing_or_invalid_app_url";

export interface ConfirmationEmailRawConfig {
  readonly appEnv: string | undefined;
  readonly resendApiKey: string | undefined;
  readonly emailFrom: string | undefined;
  readonly appUrl: string | undefined;
  readonly isAllowedSyntheticEmail: (email: string) => boolean;
}

export type ConfirmationEmailConfigResult =
  | {
      readonly ok: true;
      readonly appEnv: string;
      readonly apiKey: string;
      readonly from: string;
      readonly appUrl: string;
    }
  | {
      readonly ok: false;
      readonly reason: ConfirmationEmailConfigFailureReason;
    };

export interface ClassifiedDispatchError {
  readonly errorCode: string;
  readonly permanent: boolean;
}

export interface RenderConfirmationEmailInput {
  readonly registrationCode: string;
  readonly eventTitle: string;
  readonly modalityName: string;
  readonly eventLocationName: string;
  readonly eventMunicipality: string;
  readonly eventStartsAtUtc: string;
  readonly eventTimezone: string;
  readonly unitAmountCents: number;
  readonly feeCents: number;
  readonly totalCents: number;
  readonly currency: "EUR";
  readonly appUrl: string;
  readonly appEnv?: string;
}

export interface RenderedConfirmationEmail {
  readonly subject: string;
  readonly html: string;
  readonly text: string;
  readonly misRetosUrl: string;
}

export class ConfirmationEmailConfigError extends Error {
  readonly code = "CONFIRMATION_EMAIL_CONFIG_UNAVAILABLE";
  readonly reason: ConfirmationEmailConfigFailureReason | "missing_email_client";

  constructor(reason: ConfirmationEmailConfigFailureReason | "missing_email_client") {
    super(`Confirmation email dispatcher is unavailable (${reason}).`);
    this.name = "ConfirmationEmailConfigError";
    this.reason = reason;
  }
}

export function buildConfirmationIdempotencyKey(registrationId: string): string {
  const normalized = registrationId.trim().toLowerCase();
  const parsed = z.uuid().safeParse(normalized);
  if (!parsed.success) {
    throw new Error("Invalid registrationId UUID for confirmation idempotency key.");
  }
  return `confirm:${normalized}`;
}

export function extractEmailAddress(rawValue: string): string {
  const trimmed = rawValue.trim();
  const bracketMatch = /^[^<>]+<\s*([^<>]+?)\s*>$/.exec(trimmed);
  return bracketMatch?.[1]?.trim() ?? trimmed;
}

export function isValidEmailAddress(rawValue: string): boolean {
  if (CONTROL_CHAR_REGEX.test(rawValue)) {
    return false;
  }
  const address = extractEmailAddress(rawValue);
  if (
    address.length === 0 ||
    address.length > 254 ||
    CONTROL_CHAR_REGEX.test(address) ||
    /\s/.test(address) ||
    address.includes("..")
  ) {
    return false;
  }
  return z.email().safeParse(address).success;
}

export function validateAppBaseUrl(
  rawUrl: string | undefined,
  appEnv: string | undefined,
): string | null {
  const raw = rawUrl ?? "";
  if (CONTROL_CHAR_REGEX.test(raw)) {
    return null;
  }
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return null;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.username !== "" || parsed.password !== "") {
    return null;
  }

  const normalizedEnv = appEnv?.trim().toLowerCase() ?? "local";
  const isLocalHttpAllowed = normalizedEnv === "local" || normalizedEnv === "test";
  const isLoopbackHost = parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1";

  if (parsed.protocol === "https:") {
    return parsed.origin;
  }

  if (parsed.protocol === "http:" && isLocalHttpAllowed && isLoopbackHost) {
    return parsed.origin;
  }

  return null;
}

export function buildMisRetosUrl(appUrl: string, appEnv?: string): string {
  const origin = validateAppBaseUrl(appUrl, appEnv);
  if (!origin) {
    throw new Error("Invalid NEXT_PUBLIC_APP_URL for confirmation email link.");
  }
  return `${origin}/mis-retos`;
}

export function validateConfirmationEmailConfig(
  raw: ConfirmationEmailRawConfig,
): ConfirmationEmailConfigResult {
  const rawApiKey = raw.resendApiKey ?? "";
  const apiKey = rawApiKey.trim();
  if (apiKey.length === 0) {
    return { ok: false, reason: "missing_resend_api_key" };
  }
  if (CONTROL_CHAR_REGEX.test(rawApiKey) || /\s/.test(apiKey)) {
    return { ok: false, reason: "invalid_resend_api_key" };
  }

  const rawEmailFrom = raw.emailFrom ?? "";
  const emailFrom = rawEmailFrom.trim();
  if (emailFrom.length === 0) {
    return { ok: false, reason: "missing_email_from" };
  }
  if (CONTROL_CHAR_REGEX.test(rawEmailFrom) || !isValidEmailAddress(emailFrom)) {
    return { ok: false, reason: "invalid_email_from" };
  }

  const appEnv = raw.appEnv?.trim() || "local";
  const extractedFrom = extractEmailAddress(emailFrom);
  if (appEnv !== "production" && !raw.isAllowedSyntheticEmail(extractedFrom)) {
    return { ok: false, reason: "non_synthetic_email_from" };
  }

  const appUrl = validateAppBaseUrl(raw.appUrl, appEnv);
  if (!appUrl) {
    return { ok: false, reason: "missing_or_invalid_app_url" };
  }

  return {
    ok: true,
    appEnv,
    apiKey,
    from: emailFrom,
    appUrl,
  };
}

export function computeRetryBackoffSeconds(attemptCount: number): number {
  if (attemptCount <= 1) {
    return CONFIRMATION_RETRY_BACKOFF_SECONDS[0];
  }
  if (attemptCount === 2) {
    return CONFIRMATION_RETRY_BACKOFF_SECONDS[1];
  }
  if (attemptCount === 3) {
    return CONFIRMATION_RETRY_BACKOFF_SECONDS[2];
  }
  return CONFIRMATION_RETRY_BACKOFF_SECONDS[3];
}

export function normalizeOutboxErrorCode(candidate: string): string {
  const cleaned = candidate.trim().toUpperCase();
  if (OUTBOX_ERROR_CODE_REGEX.test(cleaned)) {
    return cleaned;
  }
  return "PROVIDER_NETWORK_ERROR";
}

const PERMANENT_RESEND_ERROR_NAMES = new Set([
  "missing_api_key",
  "invalid_api_key",
  "restricted_api_key",
  "invalid_from_address",
  "invalid_idempotency_key",
  "invalid_idempotent_request",
  "invalid_attachment",
  "invalid_access",
  "invalid_parameter",
  "invalid_region",
  "missing_required_field",
  "validation_error",
  "security_error",
]);

const TRANSIENT_RESEND_ERROR_NAMES = new Set([
  "rate_limit_exceeded",
  "daily_quota_exceeded",
  "monthly_quota_exceeded",
  "concurrent_idempotent_requests",
]);

export function classifyEmailProviderError(input: {
  readonly statusCode?: number | null;
  readonly name?: string | null;
  readonly timedOut?: boolean;
}): ClassifiedDispatchError {
  if (input.timedOut === true || input.name === "TimeoutError" || input.name === "AbortError") {
    return { errorCode: "PROVIDER_TIMEOUT", permanent: false };
  }

  const statusCode = input.statusCode ?? null;
  const name = input.name ?? null;

  if (statusCode === 429 || (name !== null && TRANSIENT_RESEND_ERROR_NAMES.has(name))) {
    return { errorCode: "PROVIDER_RATE_LIMITED", permanent: false };
  }

  if (statusCode === 408) {
    return { errorCode: "PROVIDER_REQUEST_TIMEOUT", permanent: false };
  }

  if (statusCode !== null && statusCode >= 500) {
    return { errorCode: "PROVIDER_SERVER_ERROR", permanent: false };
  }

  if (statusCode === 401 || statusCode === 403) {
    return { errorCode: "PROVIDER_AUTH_ERROR", permanent: true };
  }

  if (
    (statusCode !== null && statusCode >= 400 && statusCode < 500) ||
    (name !== null && PERMANENT_RESEND_ERROR_NAMES.has(name))
  ) {
    return { errorCode: "PROVIDER_REJECTED_4XX", permanent: true };
  }

  return { errorCode: "PROVIDER_NETWORK_ERROR", permanent: false };
}

export function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function sanitizeSingleLineText(value: string, maxLength: number): string {
  return value
    .replace(CONTROL_CHAR_GLOBAL_REGEX, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLength);
}

export function formatEurMinorUnits(amountCents: number): string {
  return new Intl.NumberFormat("es-ES", {
    style: "currency",
    currency: "EUR",
  }).format(amountCents / 100);
}

export function formatEventDateInTimezone(isoUtc: string, timezone: string): string {
  const date = new Date(isoUtc);
  if (Number.isNaN(date.getTime())) {
    throw new Error("Invalid event start timestamp.");
  }
  const formatted = new Intl.DateTimeFormat("es-ES", {
    timeZone: timezone,
    dateStyle: "long",
    timeStyle: "short",
  }).format(date);
  return `${formatted} (${timezone})`;
}

export function renderConfirmationEmailEs(
  input: RenderConfirmationEmailInput,
): RenderedConfirmationEmail {
  const misRetosUrl = buildMisRetosUrl(input.appUrl, input.appEnv);
  const safeCode = sanitizeSingleLineText(input.registrationCode, 32);
  const safeTitle = sanitizeSingleLineText(input.eventTitle, 120);
  const safeModality = sanitizeSingleLineText(input.modalityName, 100);
  const safeLocation = sanitizeSingleLineText(input.eventLocationName, 120);
  const safeMunicipality = sanitizeSingleLineText(input.eventMunicipality, 80);
  const safeTimezone = sanitizeSingleLineText(input.eventTimezone, 64);
  const formattedStart = formatEventDateInTimezone(input.eventStartsAtUtc, safeTimezone);
  const formattedUnit = formatEurMinorUnits(input.unitAmountCents);
  const formattedFee = formatEurMinorUnits(input.feeCents);
  const formattedTotal = formatEurMinorUnits(input.totalCents);

  const subject = sanitizeSingleLineText(
    `Confirmación de inscripción ${safeCode} — ${safeTitle}`,
    160,
  );

  const htmlTitle = escapeHtml(safeTitle);
  const htmlModality = escapeHtml(safeModality);
  const htmlLocation = escapeHtml(safeLocation);
  const htmlMunicipality = escapeHtml(safeMunicipality);
  const htmlCode = escapeHtml(safeCode);
  const htmlStart = escapeHtml(formattedStart);
  const htmlUnit = escapeHtml(formattedUnit);
  const htmlFee = escapeHtml(formattedFee);
  const htmlTotal = escapeHtml(formattedTotal);
  const htmlUrl = escapeHtml(misRetosUrl);

  const html = [
    '<!DOCTYPE html><html lang="es"><head><meta charset="utf-8" /></head>',
    '<body style="margin:0;padding:24px;background:#ffffff;color:#111827;font-family:system-ui,-apple-system,sans-serif;line-height:1.5;">',
    '<div style="max-width:600px;margin:0 auto;border:1px solid #d1d5db;border-radius:8px;padding:24px;">',
    '<p style="margin:0 0 16px;padding:10px 12px;background:#f3f4f6;border-left:4px solid #111827;font-size:13px;">',
    "<strong>Aviso de entorno de pruebas:</strong> este correo se ha generado desde el entorno de pruebas de OAK (Resend sandbox). No se ha realizado ningún cobro real.",
    "</p>",
    '<h1 style="margin:0 0 12px;font-size:22px;">Inscripción confirmada</h1>',
    `<p style="margin:0 0 16px;">Tu plaza para <strong>${htmlTitle}</strong> ya está confirmada.</p>`,
    '<table style="width:100%;border-collapse:collapse;margin:0 0 20px;font-size:14px;">',
    `<tr><td style="padding:6px 0;color:#4b5563;">Código de inscripción</td><td style="padding:6px 0;text-align:right;"><strong>${htmlCode}</strong></td></tr>`,
    `<tr><td style="padding:6px 0;color:#4b5563;">Modalidad</td><td style="padding:6px 0;text-align:right;">${htmlModality}</td></tr>`,
    `<tr><td style="padding:6px 0;color:#4b5563;">Fecha y hora</td><td style="padding:6px 0;text-align:right;">${htmlStart}</td></tr>`,
    `<tr><td style="padding:6px 0;color:#4b5563;">Ubicación</td><td style="padding:6px 0;text-align:right;">${htmlLocation}, ${htmlMunicipality}</td></tr>`,
    `<tr><td style="padding:6px 0;color:#4b5563;">Importe inscripción</td><td style="padding:6px 0;text-align:right;">${htmlUnit}</td></tr>`,
    `<tr><td style="padding:6px 0;color:#4b5563;">Gastos de gestión</td><td style="padding:6px 0;text-align:right;">${htmlFee}</td></tr>`,
    `<tr><td style="padding:8px 0 0;border-top:1px solid #d1d5db;"><strong>Total (${escapeHtml(input.currency)})</strong></td><td style="padding:8px 0 0;border-top:1px solid #d1d5db;text-align:right;"><strong>${htmlTotal}</strong></td></tr>`,
    "</table>",
    `<p style="margin:0 0 20px;"><a href="${htmlUrl}" style="display:inline-block;padding:10px 18px;background:#111827;color:#ffffff;text-decoration:none;border-radius:6px;font-weight:600;">Ver mi inscripción en Mis retos</a></p>`,
    '<p style="margin:0;font-size:12px;color:#4b5563;">Por privacidad, este correo muestra únicamente los datos básicos de tu inscripción.</p>',
    "</div></body></html>",
  ].join("");

  const text = [
    "AVISO DE ENTORNO DE PRUEBAS: este correo se ha generado desde el entorno de pruebas de OAK (Resend sandbox). No se ha realizado ningún cobro real.",
    "",
    "Inscripción confirmada",
    "",
    `Evento: ${safeTitle}`,
    `Código de inscripción: ${safeCode}`,
    `Modalidad: ${safeModality}`,
    `Fecha y hora: ${formattedStart}`,
    `Ubicación: ${safeLocation}, ${safeMunicipality}`,
    `Importe inscripción: ${formattedUnit}`,
    `Gastos de gestión: ${formattedFee}`,
    `Total (${input.currency}): ${formattedTotal}`,
    "",
    `Consultar en Mis retos: ${misRetosUrl}`,
    "",
    "Por privacidad, este correo muestra únicamente los datos básicos de tu inscripción.",
  ].join("\n");

  return { subject, html, text, misRetosUrl };
}
