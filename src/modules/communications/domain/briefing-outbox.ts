/**
 * Pure domain contracts, validation, sanitization, digest payload builders,
 * error types and safe es-ES plaintext->HTML rendering for organizer briefings
 * (P5-011 / UC-COM-02, UC-COM-03, UC-COM-04 / EVT-COM-02).
 * ZERO imports from resend, DB drivers, framework packages or environment modules.
 */
import { z } from "zod";
import { detectSensitiveStringIssues } from "@/modules/audit-observability/domain/scrubber";
import {
  buildMisRetosUrl,
  escapeHtml,
  formatEventDateInTimezone,
  type SendConfirmationEmailResponse,
} from "./confirmation-outbox";

export const BRIEFING_TEMPLATE_VERSION = "briefing-es-v1.0.0" as const;
export const BRIEFING_EMAIL_PROVIDER = "resend_sandbox" as const;
export const BRIEFING_PREVIEW_TTL_MINUTES = 15 as const;
export const BRIEFING_PREVIEW_TTL_MS = BRIEFING_PREVIEW_TTL_MINUTES * 60 * 1000;
export const BRIEFING_SUBJECT_MIN_LENGTH = 3 as const;
export const BRIEFING_SUBJECT_MAX_LENGTH = 140 as const;
export const BRIEFING_BODY_MIN_LENGTH = 10 as const;
export const BRIEFING_BODY_MAX_LENGTH = 4000 as const;
export const BRIEFING_LIST_DEFAULT_PAGE = 1 as const;
export const BRIEFING_LIST_DEFAULT_PAGE_SIZE = 25 as const;
export const BRIEFING_LIST_MAX_PAGE = 1000 as const;
export const BRIEFING_LIST_MAX_PAGE_SIZE = 50 as const;
export const BRIEFING_MAX_MODALITY_IDS = 100 as const;
export const BRIEFING_MAX_REGISTRATION_IDS = 500 as const;
export const BRIEFING_IDEMPOTENCY_KEY_MIN_LENGTH = 8 as const;
export const BRIEFING_IDEMPOTENCY_KEY_MAX_LENGTH = 160 as const;
export const BRIEFING_OUTBOX_MAX_ATTEMPTS = 5 as const;
export const BRIEFING_OUTBOX_DEFAULT_LEASE_SECONDS = 60 as const;

export const BRIEFING_ENABLED_EVENT_STATUSES = [
  "PUBLISHED",
  "CLOSED",
  "COMPLETED",
  "CANCELLED",
] as const;

export const BRIEFING_NON_RETRYABLE_ERROR_CODES = [
  "NON_SYNTHETIC_RECIPIENT_BLOCKED",
  "SKIPPED_ANONYMIZED",
  "SKIPPED_NOT_CONFIRMED",
] as const;

export const BRIEFING_IDEMPOTENCY_KEY_REGEX = /^briefing:[0-9a-fA-F-]{36}:[0-9a-fA-F-]{36}$/;
export const BRIEFING_SHA256_HEX_REGEX = /^[0-9a-f]{64}$/;

const POSITIVE_INT_REGEX = /^[1-9]\d*$/;
const SUBJECT_CONTROL_CHAR_REGEX = /[\u0000-\u001F\u007F]/;
const BODY_CONTROL_CHAR_EXCEPT_LF_REGEX = /[\u0000-\u0009\u000B-\u001F\u007F]/;
const HEADER_FORBIDDEN_CHAR_REGEX = /[\s\u0000-\u001F\u007F<>@]/;
const UTC_TIMESTAMP_BASE_REGEX = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/;
const UTC_TIMESTAMP_MS_REGEX = /^\.\d{3}$/;

function isValidContractUtcTimestamp(value: string): boolean {
  if (!value.endsWith("Z") || !UTC_TIMESTAMP_BASE_REGEX.test(value)) {
    return false;
  }
  const tail = value.slice(19, -1);
  if (tail.length > 0 && !UTC_TIMESTAMP_MS_REGEX.test(tail)) {
    return false;
  }
  return !Number.isNaN(Date.parse(value));
}

export const BriefingContractUtcTimestampSchema = z.string().refine(isValidContractUtcTimestamp, {
  message: "Must be a valid UTC ISO-8601 timestamp ending with Z.",
});

export interface BriefingFieldError {
  readonly field: string;
  readonly code: string;
  readonly messageKey: string;
  readonly userMessageEs: string;
}

export interface BriefingDomainErrorOptions {
  readonly code: string;
  readonly httpStatus: number;
  readonly messageKey: string;
  readonly userMessageEs: string;
  readonly fieldErrors?: readonly BriefingFieldError[];
  readonly retryAfterSeconds?: number;
}

export class BriefingDomainError extends Error {
  readonly code: string;
  readonly httpStatus: number;
  readonly messageKey: string;
  readonly userMessageEs: string;
  readonly fieldErrors?: readonly BriefingFieldError[];
  readonly retryAfterSeconds?: number;

  constructor(options: BriefingDomainErrorOptions) {
    super(options.userMessageEs);
    this.name = "BriefingDomainError";
    this.code = options.code;
    this.httpStatus = options.httpStatus;
    this.messageKey = options.messageKey;
    this.userMessageEs = options.userMessageEs;
    this.fieldErrors = options.fieldErrors;
    this.retryAfterSeconds = options.retryAfterSeconds;
  }
}

export function briefingUnauthorizedError(): BriefingDomainError {
  return new BriefingDomainError({
    code: "UNAUTHORIZED",
    httpStatus: 401,
    messageKey: "oak.errors.http.unauthorized",
    userMessageEs: "Inicia sesión para gestionar las comunicaciones de este evento.",
  });
}

export function briefingForbiddenError(
  userMessageEs = "No tienes permisos para realizar esta acción sobre las comunicaciones del evento.",
): BriefingDomainError {
  return new BriefingDomainError({
    code: "FORBIDDEN",
    httpStatus: 403,
    messageKey: "oak.errors.http.forbidden",
    userMessageEs,
  });
}

export function briefingOrganizationInactiveError(): BriefingDomainError {
  return new BriefingDomainError({
    code: "FORBIDDEN",
    httpStatus: 403,
    messageKey: "oak.errors.communications.organizationInactive",
    userMessageEs: "La organización está suspendida y no permite operaciones de comunicaciones.",
  });
}

export function briefingNotFoundError(
  userMessageEs = "No se ha encontrado el recurso de comunicaciones solicitado.",
): BriefingDomainError {
  return new BriefingDomainError({
    code: "NOT_FOUND",
    httpStatus: 404,
    messageKey: "oak.errors.http.notFound",
    userMessageEs,
  });
}

export function briefingEventDraftConflictError(): BriefingDomainError {
  return new BriefingDomainError({
    code: "CONFLICT",
    httpStatus: 409,
    messageKey: "oak.errors.communications.eventDraft",
    userMessageEs:
      "No se pueden previsualizar ni enviar briefings mientras el evento esté en borrador.",
  });
}

export function briefingConflictError(
  userMessageEs = "La solicitud entra en conflicto con el estado actual del lote o de la vista previa.",
): BriefingDomainError {
  return new BriefingDomainError({
    code: "CONFLICT",
    httpStatus: 409,
    messageKey: "oak.errors.http.conflict",
    userMessageEs,
  });
}

export function briefingMalformedRequestError(
  userMessageEs = "La solicitud no tiene un formato válido.",
): BriefingDomainError {
  return new BriefingDomainError({
    code: "MALFORMED_REQUEST",
    httpStatus: 400,
    messageKey: "oak.errors.http.malformedRequest",
    userMessageEs,
  });
}

export function briefingUnsupportedMediaTypeError(): BriefingDomainError {
  return new BriefingDomainError({
    code: "MALFORMED_REQUEST",
    httpStatus: 415,
    messageKey: "oak.errors.http.unsupportedMediaType",
    userMessageEs: "El cuerpo de la petición debe enviarse en formato JSON.",
  });
}

export function briefingValidationError(
  fieldErrors: readonly BriefingFieldError[],
  userMessageEs = "Revisa los campos marcados antes de continuar.",
): BriefingDomainError {
  return new BriefingDomainError({
    code: "VALIDATION_ERROR",
    httpStatus: 422,
    messageKey: "oak.errors.validation.failed",
    userMessageEs,
    fieldErrors,
  });
}

export function briefingInvalidSelectionError(): BriefingDomainError {
  return new BriefingDomainError({
    code: "VALIDATION_ERROR",
    httpStatus: 422,
    messageKey: "oak.errors.communications.invalidSelection",
    userMessageEs:
      "Alguno de los filtros de modalidad o inscripción indicados no es válido o no corresponde a participantes confirmados elegibles.",
  });
}

export function briefingNoRecipientsError(): BriefingDomainError {
  return new BriefingDomainError({
    code: "VALIDATION_ERROR",
    httpStatus: 422,
    messageKey: "oak.errors.communications.noRecipients",
    userMessageEs: "No hay participantes confirmados elegibles para recibir este briefing.",
  });
}

export function briefingRateLimitExceededError(retryAfterSeconds: number): BriefingDomainError {
  return new BriefingDomainError({
    code: "TOO_MANY_REQUESTS",
    httpStatus: 429,
    messageKey: "oak.errors.http.tooManyRequests",
    userMessageEs:
      "Has superado el límite temporal de peticiones de comunicaciones. Espera unos instantes antes de reintentar.",
    retryAfterSeconds,
  });
}

export function briefingEmailServiceUnavailableError(): BriefingDomainError {
  return new BriefingDomainError({
    code: "SERVICE_UNAVAILABLE",
    httpStatus: 503,
    messageKey: "oak.errors.communications.emailUnavailable",
    userMessageEs:
      "El servicio de envío de correos en entorno de pruebas no está configurado correctamente.",
  });
}

export const BriefingEventIdParamSchema = z
  .string()
  .pipe(z.uuid())
  .transform((value) => value.toLowerCase());

export const BriefingBatchIdParamSchema = z
  .string()
  .pipe(z.uuid())
  .transform((value) => value.toLowerCase());

function parsePositiveQueryInt(raw: unknown): number | null {
  if (typeof raw === "number") {
    return Number.isSafeInteger(raw) && raw >= 1 ? raw : null;
  }
  if (typeof raw !== "string" || !POSITIVE_INT_REGEX.test(raw)) {
    return null;
  }
  const parsed = Number(raw);
  return Number.isSafeInteger(parsed) && parsed >= 1 ? parsed : null;
}

function strictPositiveIntField(max: number, defaultValue: number) {
  return z
    .unknown()
    .optional()
    .transform((value, ctx) => {
      if (value === undefined) {
        return defaultValue;
      }
      const parsed = parsePositiveQueryInt(value);
      if (parsed === null || parsed > max) {
        ctx.addIssue({
          code: "custom",
          message: `Expected an integer between 1 and ${String(max)}.`,
        });
        return z.NEVER;
      }
      return parsed;
    });
}

export const EventCommunicationsQuerySchema = z.strictObject({
  pagina: strictPositiveIntField(BRIEFING_LIST_MAX_PAGE, BRIEFING_LIST_DEFAULT_PAGE),
  pageSize: strictPositiveIntField(BRIEFING_LIST_MAX_PAGE_SIZE, BRIEFING_LIST_DEFAULT_PAGE_SIZE),
});

export type EventCommunicationsQuery = z.infer<typeof EventCommunicationsQuerySchema>;

export const BriefingPreviewRequestSchema = z.strictObject({
  modalityIds: z.array(z.uuid()).max(BRIEFING_MAX_MODALITY_IDS).optional(),
  registrationIds: z.array(z.uuid()).max(BRIEFING_MAX_REGISTRATION_IDS).optional(),
  subject: z.string().min(BRIEFING_SUBJECT_MIN_LENGTH).max(BRIEFING_SUBJECT_MAX_LENGTH),
  bodyText: z.string().min(BRIEFING_BODY_MIN_LENGTH).max(BRIEFING_BODY_MAX_LENGTH),
});

export type BriefingPreviewRequest = z.infer<typeof BriefingPreviewRequestSchema>;

export const BriefingPreviewResponseSchema = z.strictObject({
  recipientCount: z.number().int().min(1),
  sanitizedSubject: z.string().min(BRIEFING_SUBJECT_MIN_LENGTH).max(BRIEFING_SUBJECT_MAX_LENGTH),
  sanitizedBodyText: z.string().min(BRIEFING_BODY_MIN_LENGTH).max(BRIEFING_BODY_MAX_LENGTH),
  previewDigest: z.string().regex(BRIEFING_SHA256_HEX_REGEX),
  expiresAtUtc: BriefingContractUtcTimestampSchema,
});

export type BriefingPreviewResponse = z.infer<typeof BriefingPreviewResponseSchema>;

export const BriefingSendRequestSchema = z.strictObject({
  batchId: z.uuid(),
  previewDigest: z.string().regex(BRIEFING_SHA256_HEX_REGEX),
  confirmSend: z.literal(true),
  modalityIds: z.array(z.uuid()).max(BRIEFING_MAX_MODALITY_IDS).optional(),
  registrationIds: z.array(z.uuid()).max(BRIEFING_MAX_REGISTRATION_IDS).optional(),
  subject: z.string().min(BRIEFING_SUBJECT_MIN_LENGTH).max(BRIEFING_SUBJECT_MAX_LENGTH),
  bodyText: z.string().min(BRIEFING_BODY_MIN_LENGTH).max(BRIEFING_BODY_MAX_LENGTH),
});

export type BriefingSendRequest = z.infer<typeof BriefingSendRequestSchema>;

export const BriefingBatchStatusResponseSchema = z.strictObject({
  batchId: z.uuid(),
  eventId: z.uuid(),
  provider: z.literal(BRIEFING_EMAIL_PROVIDER),
  totalRecipients: z.number().int().min(1),
  sentCount: z.number().int().min(0),
  pendingCount: z.number().int().min(0),
  failedCount: z.number().int().min(0),
  createdAtUtc: BriefingContractUtcTimestampSchema,
});

export type BriefingBatchStatusResponse = z.infer<typeof BriefingBatchStatusResponseSchema>;

export const EventCommunicationsListResponseSchema = z.strictObject({
  items: z.array(BriefingBatchStatusResponseSchema).max(BRIEFING_LIST_MAX_PAGE_SIZE),
  pagina: z.number().int().min(1),
  pageSize: z.number().int().min(1).max(BRIEFING_LIST_MAX_PAGE_SIZE),
  totalItems: z.number().int().min(0),
});

export type EventCommunicationsListResponse = z.infer<typeof EventCommunicationsListResponseSchema>;

export type SanitizeTextResult =
  | { readonly ok: true; readonly value: string }
  | { readonly ok: false; readonly code: string; readonly userMessageEs: string };

export function sanitizeBriefingSubject(rawSubject: string): SanitizeTextResult {
  if (SUBJECT_CONTROL_CHAR_REGEX.test(rawSubject)) {
    return {
      ok: false,
      code: "INVALID_SUBJECT_CONTROL_CHARS",
      userMessageEs: "El asunto no puede contener saltos de línea ni caracteres de control.",
    };
  }

  const normalized = rawSubject.replace(/\s+/g, " ").trim();
  if (
    normalized.length < BRIEFING_SUBJECT_MIN_LENGTH ||
    normalized.length > BRIEFING_SUBJECT_MAX_LENGTH
  ) {
    return {
      ok: false,
      code: "INVALID_SUBJECT_LENGTH",
      userMessageEs: "El asunto debe tener entre 3 y 140 caracteres.",
    };
  }

  if (detectSensitiveStringIssues(normalized).length > 0) {
    return {
      ok: false,
      code: "SENSITIVE_DATA_FORBIDDEN",
      userMessageEs:
        "El asunto no puede incluir datos personales sensibles, correos no reservados ni credenciales.",
    };
  }

  return { ok: true, value: normalized };
}

export function sanitizeBriefingBodyText(rawBody: string): SanitizeTextResult {
  const normalizedLineEndings = rawBody.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  if (BODY_CONTROL_CHAR_EXCEPT_LF_REGEX.test(normalizedLineEndings)) {
    return {
      ok: false,
      code: "INVALID_BODY_CONTROL_CHARS",
      userMessageEs: "El mensaje no puede contener caracteres de control no imprimibles.",
    };
  }

  const trimmed = normalizedLineEndings.trim();
  if (trimmed.length < BRIEFING_BODY_MIN_LENGTH || trimmed.length > BRIEFING_BODY_MAX_LENGTH) {
    return {
      ok: false,
      code: "INVALID_BODY_LENGTH",
      userMessageEs: "El mensaje debe tener entre 10 y 4000 caracteres.",
    };
  }

  if (detectSensitiveStringIssues(trimmed).length > 0) {
    return {
      ok: false,
      code: "SENSITIVE_DATA_FORBIDDEN",
      userMessageEs:
        "El mensaje no puede incluir datos personales sensibles, correos no reservados ni credenciales.",
    };
  }

  return { ok: true, value: trimmed };
}

export function isValidBriefingIdempotencyKeyHeader(
  rawValue: string | null | undefined,
): rawValue is string {
  if (typeof rawValue !== "string") {
    return false;
  }
  if (
    rawValue.length < BRIEFING_IDEMPOTENCY_KEY_MIN_LENGTH ||
    rawValue.length > BRIEFING_IDEMPOTENCY_KEY_MAX_LENGTH
  ) {
    return false;
  }
  if (HEADER_FORBIDDEN_CHAR_REGEX.test(rawValue)) {
    return false;
  }
  return (
    detectSensitiveStringIssues(rawValue).length === 0 &&
    detectSensitiveStringIssues(rawValue.replaceAll("-", " ")).length === 0
  );
}

export function normalizeSortedUniqueUuids(ids?: readonly string[]): string[] {
  if (!ids || ids.length === 0) {
    return [];
  }
  return Array.from(new Set(ids.map((id) => id.trim().toLowerCase()))).sort();
}

export interface BriefingRecipientPair {
  readonly recipientUserId: string;
  readonly registrationId: string;
}

export function buildBriefingSelectionCanonicalJson(
  eventId: string,
  modalityIds?: readonly string[],
  registrationIds?: readonly string[],
): string {
  return JSON.stringify({
    eventId: eventId.trim().toLowerCase(),
    modalityIds: normalizeSortedUniqueUuids(modalityIds),
    registrationIds: normalizeSortedUniqueUuids(registrationIds),
  });
}

export function buildBriefingPreviewDigestCanonicalJson(input: {
  readonly eventId: string;
  readonly organizationId: string;
  readonly selectionHash: string;
  readonly sanitizedSubject: string;
  readonly sanitizedBodyText: string;
  readonly recipients: readonly BriefingRecipientPair[];
}): string {
  const sortedRecipients = input.recipients
    .map((pair) => ({
      recipientUserId: pair.recipientUserId.trim().toLowerCase(),
      registrationId: pair.registrationId.trim().toLowerCase(),
    }))
    .sort((left, right) => {
      if (left.recipientUserId !== right.recipientUserId) {
        return left.recipientUserId.localeCompare(right.recipientUserId);
      }
      return left.registrationId.localeCompare(right.registrationId);
    });

  return JSON.stringify({
    v: 1,
    eventId: input.eventId.trim().toLowerCase(),
    organizationId: input.organizationId.trim().toLowerCase(),
    selectionHash: input.selectionHash,
    subject: input.sanitizedSubject,
    bodyText: input.sanitizedBodyText,
    recipients: sortedRecipients,
  });
}

export function buildBriefingOutboxIdempotencyKey(
  batchId: string,
  recipientUserId: string,
): string {
  const normalizedBatchId = batchId.trim().toLowerCase();
  const normalizedUserId = recipientUserId.trim().toLowerCase();
  if (
    !z.uuid().safeParse(normalizedBatchId).success ||
    !z.uuid().safeParse(normalizedUserId).success
  ) {
    throw new Error("Invalid UUID for briefing outbox idempotency key.");
  }
  return `briefing:${normalizedBatchId}:${normalizedUserId}`;
}

export function isRetryableBriefingFailureCode(errorCode: string | null): boolean {
  if (errorCode === null) {
    return true;
  }
  return !(BRIEFING_NON_RETRYABLE_ERROR_CODES as readonly string[]).includes(errorCode);
}

export function computeBriefingPreviewExpiresAtUtc(nowUtc: Date): Date {
  return new Date(nowUtc.getTime() + BRIEFING_PREVIEW_TTL_MS);
}

export interface RenderBriefingEmailInput {
  readonly subjectText: string;
  readonly bodyText: string;
  readonly eventTitle: string;
  readonly modalityName: string;
  readonly eventLocationName: string;
  readonly eventMunicipality: string;
  readonly eventStartsAtUtc: string;
  readonly eventTimezone: string;
  readonly appUrl: string;
  readonly appEnv?: string;
}

export interface RenderedBriefingEmail {
  readonly subject: string;
  readonly html: string;
  readonly text: string;
  readonly misRetosUrl: string;
}

function sanitizeSingleLineHeader(value: string, maxLength: number): string {
  return value
    .replace(/[\u0000-\u001F\u007F]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLength);
}

/**
 * Renders HTML strictly in memory on the fly, escaping < > & " ' on every dynamic field.
 * Zero HTML is persisted in the database.
 */
export function renderBriefingEmailEs(input: RenderBriefingEmailInput): RenderedBriefingEmail {
  const misRetosUrl = buildMisRetosUrl(input.appUrl, input.appEnv);
  const safeSubjectText = sanitizeSingleLineHeader(input.subjectText, BRIEFING_SUBJECT_MAX_LENGTH);
  const safeTitle = sanitizeSingleLineHeader(input.eventTitle, 120);
  const safeModality = sanitizeSingleLineHeader(input.modalityName, 100);
  const safeLocation = sanitizeSingleLineHeader(input.eventLocationName, 120);
  const safeMunicipality = sanitizeSingleLineHeader(input.eventMunicipality, 80);
  const safeTimezone = sanitizeSingleLineHeader(input.eventTimezone, 64);
  const formattedStart = formatEventDateInTimezone(input.eventStartsAtUtc, safeTimezone);
  const normalizedBody = input.bodyText
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .replace(/[\u0000-\u0009\u000B-\u001F\u007F]/g, "")
    .trim();

  const subject = sanitizeSingleLineHeader(safeSubjectText, 160);
  const bodyParagraphsHtml = normalizedBody
    .split(/\n{2,}/)
    .map((paragraph) => {
      const escapedLines = paragraph
        .split("\n")
        .map((line) => escapeHtml(line))
        .join("<br />");
      return `<p style="margin:0 0 12px;">${escapedLines}</p>`;
    })
    .join("");

  const html = [
    '<!DOCTYPE html><html lang="es"><head><meta charset="utf-8" /></head>',
    '<body style="margin:0;padding:24px;background:#ffffff;color:#111827;font-family:system-ui,-apple-system,sans-serif;line-height:1.5;">',
    '<div style="max-width:600px;margin:0 auto;border:1px solid #d1d5db;border-radius:8px;padding:24px;">',
    '<p style="margin:0 0 16px;padding:10px 12px;background:#f3f4f6;border-left:4px solid #111827;font-size:13px;">',
    "<strong>Aviso de entorno de pruebas:</strong> este aviso operativo se ha generado desde el entorno de pruebas de OAK (Resend sandbox).",
    "</p>",
    `<h1 style="margin:0 0 12px;font-size:20px;">${escapeHtml(safeSubjectText)}</h1>`,
    `<p style="margin:0 0 16px;font-size:14px;color:#4b5563;"><strong>${escapeHtml(safeTitle)}</strong> · ${escapeHtml(safeModality)}<br />${escapeHtml(formattedStart)}<br />${escapeHtml(safeLocation)}, ${escapeHtml(safeMunicipality)}</p>`,
    '<div style="margin:0 0 20px;font-size:15px;">',
    bodyParagraphsHtml,
    "</div>",
    `<p style="margin:0 0 20px;"><a href="${escapeHtml(misRetosUrl)}" style="display:inline-block;padding:10px 18px;background:#111827;color:#ffffff;text-decoration:none;border-radius:6px;font-weight:600;">Ver mi inscripción en Mis retos</a></p>`,
    '<p style="margin:0;font-size:12px;color:#4b5563;">Comunicación operativa de servicio para participantes con inscripción confirmada.</p>',
    "</div></body></html>",
  ].join("");

  const text = [
    "AVISO DE ENTORNO DE PRUEBAS: este aviso operativo se ha generado desde el entorno de pruebas de OAK (Resend sandbox).",
    "",
    safeSubjectText,
    `Evento: ${safeTitle} (${safeModality})`,
    `Fecha y hora: ${formattedStart}`,
    `Ubicación: ${safeLocation}, ${safeMunicipality}`,
    "",
    normalizedBody,
    "",
    `Consultar en Mis retos: ${misRetosUrl}`,
    "",
    "Comunicación operativa de servicio para participantes con inscripción confirmada.",
  ].join("\n");

  return { subject, html, text, misRetosUrl };
}

export interface SendBriefingEmailRequest {
  readonly from: string;
  readonly to: string;
  readonly subjectText: string;
  readonly bodyText: string;
  readonly eventTitle: string;
  readonly modalityName: string;
  readonly eventLocationName: string;
  readonly eventMunicipality: string;
  readonly eventStartsAtUtc: string;
  readonly eventTimezone: string;
  readonly appUrl: string;
  readonly appEnv?: string;
  readonly idempotencyKey: string;
  readonly signal?: AbortSignal;
}

export interface BriefingEmailClient {
  sendBriefingEmail(request: SendBriefingEmailRequest): Promise<SendConfirmationEmailResponse>;
}

export interface BriefingResolvedAudience {
  readonly organizationId: string;
  readonly actorRole: "ORG_OWNER" | "ORG_MANAGER";
  readonly eventStatus: string;
  readonly recipients: readonly BriefingRecipientPair[];
}

export interface BriefingCommitBatchResult {
  readonly batchId: string;
  readonly eventId: string;
  readonly organizationId: string;
  readonly totalRecipients: number;
  readonly sentCount: number;
  readonly pendingCount: number;
  readonly failedCount: number;
  readonly createdAtUtc: string;
  readonly idempotentReplay: boolean;
}

export interface ClaimedBriefingOutboxRow {
  readonly id: string;
  readonly idempotencyKey: string;
  readonly batchId: string;
  readonly registrationId: string;
  readonly eventId: string;
  readonly recipientUserId: string;
  readonly communicationType: "ORGANIZER_BRIEFING";
  readonly provider: typeof BRIEFING_EMAIL_PROVIDER;
  readonly status: "PENDING";
  readonly templateVersion: string;
  readonly createdAtUtc: string;
  readonly attemptCount: number;
  readonly claimedUntilUtc: string;
  readonly recipientEmail: string;
  readonly subjectText: string;
  readonly bodyText: string;
  readonly eventTitle: string;
  readonly eventStartsAtUtc: string;
  readonly eventTimezone: string;
  readonly eventLocationName: string;
  readonly eventMunicipality: string;
  readonly modalityName: string;
}

export interface BriefingOutboxRepository {
  resolveBriefingRecipients(input: {
    readonly actorUserId: string;
    readonly eventId: string;
    readonly modalityIds?: readonly string[];
    readonly registrationIds?: readonly string[];
    readonly allowedRoles: readonly ("ORG_OWNER" | "ORG_MANAGER" | "ORG_VIEWER")[];
    readonly correlationId: string;
  }): Promise<BriefingResolvedAudience>;
  storeBriefingPreview(input: {
    readonly actorUserId: string;
    readonly eventId: string;
    readonly previewDigest: string;
    readonly expiresAtUtc: Date;
    readonly selectionHash: string;
    readonly subjectText: string;
    readonly bodyText: string;
    readonly recipientCount: number;
    readonly nowUtc: Date;
    readonly correlationId: string;
  }): Promise<{ readonly id: string; readonly expiresAtUtc: string }>;
  commitBriefingBatch(input: {
    readonly actorUserId: string;
    readonly eventId: string;
    readonly batchId: string;
    readonly previewDigest: string;
    readonly idempotencyKeyHash: string;
    readonly selectionHash: string;
    readonly subjectText: string;
    readonly bodyText: string;
    readonly recipients: readonly BriefingRecipientPair[];
    readonly correlationId: string;
    readonly templateVersion: string;
    readonly nowUtc: Date;
  }): Promise<BriefingCommitBatchResult>;
  claimBriefingBatchOutbox(input: {
    readonly actorUserId: string;
    readonly eventId: string;
    readonly batchId: string;
    readonly mode: "SEND" | "RETRY";
    readonly maxAttempts: number;
    readonly leaseSeconds: number;
    readonly nowUtc: Date;
    readonly correlationId: string;
  }): Promise<readonly ClaimedBriefingOutboxRow[]>;
  markBriefingOutboxSent(input: {
    readonly communicationLogId: string;
    readonly batchId: string;
    readonly providerMessageId: string;
    readonly nowUtc: Date;
    readonly correlationId: string;
  }): Promise<{ readonly id: string; readonly status: string; readonly updated: boolean } | null>;
  markBriefingOutboxFailed(input: {
    readonly communicationLogId: string;
    readonly batchId: string;
    readonly errorCode: string;
    readonly permanent: boolean;
    readonly backoffSeconds: number;
    readonly maxAttempts: number;
    readonly nowUtc: Date;
    readonly correlationId: string;
  }): Promise<{ readonly id: string; readonly status: string; readonly updated: boolean } | null>;
  getBriefingBatchStatus(input: {
    readonly actorUserId: string;
    readonly eventId: string;
    readonly batchId: string;
    readonly allowedRoles: readonly ("ORG_OWNER" | "ORG_MANAGER" | "ORG_VIEWER")[];
    readonly correlationId: string;
  }): Promise<BriefingBatchStatusResponse>;
  listBriefingBatches(input: {
    readonly actorUserId: string;
    readonly eventId: string;
    readonly limit: number;
    readonly offset: number;
    readonly correlationId: string;
  }): Promise<{
    readonly items: readonly BriefingBatchStatusResponse[];
    readonly totalItems: number;
  }>;
}
