import { z } from "zod";

export type CommunicationsOrgRole = "ORG_OWNER" | "ORG_MANAGER" | "ORG_VIEWER";

export type CommunicationsEventStatus =
  "DRAFT" | "PUBLISHED" | "CLOSED" | "CANCELLED" | "COMPLETED";

export type CommunicationsDiscipline = "trail" | "running";

export type CommunicationsTone = "success" | "warning" | "danger" | "disabled" | "info";

export interface CommunicationsNotice {
  readonly tone: Exclude<CommunicationsTone, "disabled">;
  readonly title: string;
  readonly description: string;
}

export interface BriefingModalityOptionClient {
  readonly id: string;
  readonly name: string;
  readonly distanceMeters: number;
  readonly level: "INICIACION" | "MEDIO" | "AVANZADO";
}

export interface BriefingParticipantOptionClient {
  readonly registrationId: string;
  readonly registrationCode: string;
  readonly eventModalityId: string;
  readonly modalityName: string;
  readonly displayName: string;
}

export interface BriefingEventSummaryClient {
  readonly id: string;
  readonly slug: string;
  readonly title: string;
  readonly discipline: CommunicationsDiscipline;
  readonly status: CommunicationsEventStatus;
  readonly municipality: string;
  readonly locationName: string;
  readonly startsAtUtc: string;
  readonly timezone: "Europe/Madrid";
  readonly modalities: readonly BriefingModalityOptionClient[];
}

export interface BriefingBatchClient {
  readonly batchId: string;
  readonly eventId: string;
  readonly provider: "resend_sandbox";
  readonly totalRecipients: number;
  readonly sentCount: number;
  readonly pendingCount: number;
  readonly failedCount: number;
  readonly createdAtUtc: string;
}

export interface BriefingHistoryClient {
  readonly items: readonly BriefingBatchClient[];
  readonly pagina: number;
  readonly pageSize: number;
  readonly totalItems: number;
}

export interface BriefingPreviewClient {
  readonly recipientCount: number;
  readonly sanitizedSubject: string;
  readonly sanitizedBodyText: string;
  readonly previewDigest: string;
  readonly expiresAtUtc: string;
}

export interface BriefingIdempotencyPair {
  readonly batchId: string;
  readonly idempotencyKey: string;
}

export interface BriefingClientFieldError {
  readonly fieldId: string;
  readonly field: "subject" | "bodyText";
  readonly label: string;
  readonly message: string;
}

export const COMMUNICATIONS_PAGE_SIZE = 25;
export const COMMUNICATIONS_PARTICIPANTS_PAGE_SIZE = 50;
export const COMMUNICATIONS_MAX_PAGE = 1000;
export const COMMUNICATIONS_SUBJECT_MIN = 3;
export const COMMUNICATIONS_SUBJECT_MAX = 140;
export const COMMUNICATIONS_BODY_MIN = 10;
export const COMMUNICATIONS_BODY_MAX = 4000;
export const COMMUNICATIONS_PREVIEW_TTL_MINUTES = 15;
export const COMMUNICATIONS_TIMEZONE = "Europe/Madrid" as const;
export const COMMUNICATIONS_PROVIDER_LABEL = "Resend sandbox";
export const ANONYMIZED_PARTICIPANT_LABEL = "Participante Anonimizado";

export const COMMUNICATIONS_NON_RETRYABLE_CODES_ES =
  "NON_SYNTHETIC_RECIPIENT_BLOCKED, SKIPPED_ANONYMIZED y SKIPPED_NOT_CONFIRMED";

export const COMMUNICATIONS_PAGE_TITLE = "Comunicaciones del evento | OAK Pro";
export const COMMUNICATIONS_PAGE_DESCRIPTION =
  "Envía briefings operativos en texto plano a participantes confirmados en modo sandbox con vista previa obligatoria, confirmación explícita e historial de lotes.";

export const COMMUNICATIONS_NETWORK_ERROR_ES =
  "No hemos podido conectar con el servidor. Revisa tu conexión e inténtalo de nuevo; el borrador escrito se conserva.";

export const COMMUNICATIONS_UNEXPECTED_ERROR_ES =
  "No hemos podido completar la operación en este momento. Inténtalo de nuevo en unos instantes.";

export const COMMUNICATIONS_VIEWER_READONLY_NOTICE_ES =
  "Tu rol en esta organización es de solo lectura. Puedes consultar el historial agregado de lotes enviados, pero no previsualizar, enviar ni reintentar briefings.";

export const COMMUNICATIONS_DRAFT_BLOCKED_NOTICE_ES =
  "No se pueden previsualizar ni enviar briefings mientras el evento esté en borrador (409 OAK_EVENT_DRAFT). Publica el evento desde la pestaña Publicación para habilitar las comunicaciones operativas.";

export const COMMUNICATIONS_EMPTY_SELECTION_NOTICE_ES =
  "Selección vacía: este briefing se enviará a todos los participantes confirmados y no anonimizados del evento.";

export const COMMUNICATIONS_SANDBOX_NOTICE_ES =
  "Los correos se generan en texto plano (HTML escapado en servidor) y solo se envían desde el remitente sandbox configurado (OAK_EMAIL_FROM en dominio .invalid, .test o .example en entornos no productivos).";

export const COMMUNICATIONS_EMAIL_UNAVAILABLE_NOTICE_ES =
  "El servicio de envío sandbox (RESEND_API_KEY / OAK_EMAIL_FROM) no está configurado en este entorno. Puedes generar vistas previas reales, pero el envío y el reintento devolverán 503 hasta completar la configuración.";

export const COMMUNICATIONS_RETRY_PERMANENT_NOTE_ES =
  "Los fallos permanentes (NON_SYNTHETIC_RECIPIENT_BLOCKED, SKIPPED_ANONYMIZED y SKIPPED_NOT_CONFIRMED) no se reenvían aunque el servidor responda 200 OK.";

export const COMMUNICATIONS_RATE_LIMIT_NOTE_ES =
  "El envío y el reintento comparten el límite temporal de 10 operaciones cada 5 minutos (pro-briefing-send-10per5m).";

const UUID_PATTERN =
  /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
const SHA256_HEX_PATTERN = /^[0-9a-f]{64}$/;
const SUBJECT_CONTROL_CHAR_REGEX = /[\u0000-\u001F\u007F]/;
const BODY_CONTROL_CHAR_EXCEPT_LF_REGEX = /[\u0000-\u0009\u000B-\u001F\u007F]/;
const POSITIVE_INT_PATTERN = /^[1-9]\d*$/;
const UTC_TIMESTAMP_BASE_REGEX = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/;
const UTC_TIMESTAMP_MS_REGEX = /^\.\d{3}$/;

function isValidUtcIso(value: string): boolean {
  if (!value.endsWith("Z") || !UTC_TIMESTAMP_BASE_REGEX.test(value)) {
    return false;
  }
  const tail = value.slice(19, -1);
  if (tail.length > 0 && !UTC_TIMESTAMP_MS_REGEX.test(tail)) {
    return false;
  }
  return !Number.isNaN(Date.parse(value));
}

const UtcIsoSchema = z.string().refine(isValidUtcIso, {
  message: "Timestamp UTC ISO-8601 inválido.",
});

export const BriefingPreviewClientSchema = z.strictObject({
  recipientCount: z.number().int().min(1),
  sanitizedSubject: z.string().min(COMMUNICATIONS_SUBJECT_MIN).max(COMMUNICATIONS_SUBJECT_MAX),
  sanitizedBodyText: z.string().min(COMMUNICATIONS_BODY_MIN).max(COMMUNICATIONS_BODY_MAX),
  previewDigest: z.string().regex(SHA256_HEX_PATTERN),
  expiresAtUtc: UtcIsoSchema,
});

export const BriefingBatchClientSchema = z.strictObject({
  batchId: z.uuid(),
  eventId: z.uuid(),
  provider: z.literal("resend_sandbox"),
  totalRecipients: z.number().int().min(1),
  sentCount: z.number().int().min(0),
  pendingCount: z.number().int().min(0),
  failedCount: z.number().int().min(0),
  createdAtUtc: UtcIsoSchema,
});

const MADRID_DATETIME_FORMATTER = new Intl.DateTimeFormat("es-ES", {
  timeZone: COMMUNICATIONS_TIMEZONE,
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

const DISTANCE_KM_FORMATTER = new Intl.NumberFormat("es-ES", {
  minimumFractionDigits: 0,
  maximumFractionDigits: 1,
});

export function isValidCommunicationsUuid(value: string): boolean {
  return UUID_PATTERN.test(value.trim());
}

export function canSendCommunications(role: CommunicationsOrgRole): boolean {
  return role === "ORG_OWNER" || role === "ORG_MANAGER";
}

export function buildCommunicationsPath(eventId: string): string {
  return `/pro/eventos/${encodeURIComponent(eventId.toLowerCase())}/comunicaciones`;
}

export function buildCommunicationsHref(eventId: string, pagina = 1): string {
  const base = buildCommunicationsPath(eventId);
  if (pagina > 1 && Number.isSafeInteger(pagina)) {
    return `${base}?pagina=${String(pagina)}`;
  }
  return base;
}

export function buildCommunicationsLoginHref(returnTo: string, sessionExpired = false): string {
  const safePath = returnTo.startsWith("/pro") ? returnTo : "/pro/eventos";
  const suffix = sessionExpired ? "&motivo=sesion-expirada" : "";
  return `/entrar?returnTo=${encodeURIComponent(safePath)}${suffix}`;
}

export function buildProEventTabHref(
  eventId: string,
  view: "edicion" | "modalidades" | "publicacion" | "vista-previa",
): string {
  const base = `/pro/eventos/${encodeURIComponent(eventId.toLowerCase())}`;
  return view === "edicion" ? base : `${base}?vista=${view}`;
}

export function parseCommunicationsPageParam(rawValue: string | string[] | undefined): {
  readonly pagina: number;
  readonly hadInvalidPage: boolean;
} {
  if (rawValue === undefined) {
    return { pagina: 1, hadInvalidPage: false };
  }
  if (Array.isArray(rawValue)) {
    return { pagina: 1, hadInvalidPage: true };
  }
  const trimmed = rawValue.trim();
  if (trimmed.length === 0) {
    return { pagina: 1, hadInvalidPage: false };
  }
  if (!POSITIVE_INT_PATTERN.test(trimmed)) {
    return { pagina: 1, hadInvalidPage: true };
  }
  const parsed = Number.parseInt(trimmed, 10);
  if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > COMMUNICATIONS_MAX_PAGE) {
    return { pagina: 1, hadInvalidPage: true };
  }
  return { pagina: parsed, hadInvalidPage: false };
}

/**
 * Strictly minimizes participant PII for RSC -> Client Component props (C-P5COM-02).
 * NEVER includes email, phone, emergencyContact, clubOrTeam, totalCents, confirmedAtUtc or anonymizedAtUtc.
 */
export function projectBriefingParticipantOption(row: {
  readonly registrationId: string;
  readonly registrationCode: string;
  readonly eventModalityId: string;
  readonly modalityName: string;
  readonly fullName: string;
  readonly anonymizedAtUtc: string | null;
}): BriefingParticipantOptionClient {
  return {
    registrationId: row.registrationId.toLowerCase(),
    registrationCode: row.registrationCode,
    eventModalityId: row.eventModalityId.toLowerCase(),
    modalityName: row.modalityName,
    displayName: row.anonymizedAtUtc !== null ? ANONYMIZED_PARTICIPANT_LABEL : row.fullName,
  };
}

export function formatBriefingTimestampMadrid(isoUtc: string): string {
  const parsed = new Date(isoUtc);
  if (Number.isNaN(parsed.getTime())) {
    return "Fecha no disponible (Europe/Madrid)";
  }
  return `${MADRID_DATETIME_FORMATTER.format(parsed)} (Europe/Madrid)`;
}

export function formatBriefingRemainingTime(
  expiresAtUtc: string,
  nowMs: number,
): {
  readonly expired: boolean;
  readonly label: string;
} {
  const expiresMs = Date.parse(expiresAtUtc);
  if (Number.isNaN(expiresMs)) {
    return { expired: true, label: "Vista previa caducada" };
  }
  const diffMs = expiresMs - nowMs;
  if (diffMs <= 0) {
    return { expired: true, label: "Vista previa caducada (15 min)" };
  }
  const totalSeconds = Math.ceil(diffMs / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return {
    expired: false,
    label: `Vigente durante ${String(minutes)}:${String(seconds).padStart(2, "0")}`,
  };
}

export function formatBriefingBatchStatusBadge(batch: {
  readonly totalRecipients: number;
  readonly sentCount: number;
  readonly pendingCount: number;
  readonly failedCount: number;
}): { readonly tone: CommunicationsTone; readonly label: string } {
  if (batch.totalRecipients <= 0) {
    return { tone: "disabled", label: "Sin destinatarios" };
  }
  if (batch.pendingCount > 0 && batch.sentCount === 0 && batch.failedCount === 0) {
    return { tone: "info", label: "Pendiente" };
  }
  if (batch.failedCount > 0 && batch.sentCount === 0 && batch.pendingCount === 0) {
    return { tone: "danger", label: "Fallido" };
  }
  if (batch.failedCount > 0 || batch.pendingCount > 0) {
    return { tone: "warning", label: "Parcial" };
  }
  return { tone: "success", label: "Enviado" };
}

export function formatBriefingEventStatusLabel(status: CommunicationsEventStatus): {
  readonly tone: CommunicationsTone;
  readonly label: string;
} {
  switch (status) {
    case "DRAFT":
      return { tone: "warning", label: "Borrador" };
    case "PUBLISHED":
      return { tone: "success", label: "Publicada" };
    case "CLOSED":
      return { tone: "disabled", label: "Cerrada" };
    case "CANCELLED":
      return { tone: "danger", label: "Cancelada" };
    case "COMPLETED":
      return { tone: "info", label: "Finalizada" };
  }
}

export function formatCommunicationsRoleLabel(role: CommunicationsOrgRole): string {
  switch (role) {
    case "ORG_OWNER":
      return "Propietario/a";
    case "ORG_MANAGER":
      return "Gestor/a";
    case "ORG_VIEWER":
      return "Solo lectura";
  }
}

export function formatModalityDistanceLabel(distanceMeters: number): string {
  return `${DISTANCE_KM_FORMATTER.format(Math.max(0, distanceMeters) / 1000)} km`;
}

export function generateBriefingUuidPair(): BriefingIdempotencyPair {
  return {
    batchId: globalThis.crypto.randomUUID().toLowerCase(),
    idempotencyKey: globalThis.crypto.randomUUID().toLowerCase(),
  };
}

export function buildBriefingDraftSnapshotKey(input: {
  readonly subject: string;
  readonly bodyText: string;
  readonly modalityIds: readonly string[];
  readonly registrationIds: readonly string[];
}): string {
  const sortedModalities = Array.from(
    new Set(input.modalityIds.map((id) => id.trim().toLowerCase())),
  ).sort();
  const sortedRegistrations = Array.from(
    new Set(input.registrationIds.map((id) => id.trim().toLowerCase())),
  ).sort();
  return JSON.stringify({
    subject: input.subject,
    bodyText: input.bodyText,
    modalityIds: sortedModalities,
    registrationIds: sortedRegistrations,
  });
}

export function validateBriefingDraftClient(input: {
  readonly subject: string;
  readonly bodyText: string;
}): {
  readonly valid: boolean;
  readonly normalizedSubject: string;
  readonly normalizedBodyText: string;
  readonly fieldErrors: readonly BriefingClientFieldError[];
} {
  const fieldErrors: BriefingClientFieldError[] = [];
  const rawSubject = input.subject;
  const normalizedSubject = rawSubject.replace(/\s+/g, " ").trim();

  if (SUBJECT_CONTROL_CHAR_REGEX.test(rawSubject)) {
    fieldErrors.push({
      fieldId: "briefing-subject",
      field: "subject",
      label: "Asunto",
      message: "El asunto no puede contener saltos de línea ni caracteres de control.",
    });
  } else if (
    normalizedSubject.length < COMMUNICATIONS_SUBJECT_MIN ||
    normalizedSubject.length > COMMUNICATIONS_SUBJECT_MAX
  ) {
    fieldErrors.push({
      fieldId: "briefing-subject",
      field: "subject",
      label: "Asunto",
      message: `El asunto debe tener entre ${String(COMMUNICATIONS_SUBJECT_MIN)} y ${String(COMMUNICATIONS_SUBJECT_MAX)} caracteres.`,
    });
  }

  const normalizedLineEndings = input.bodyText.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const normalizedBodyText = normalizedLineEndings.trim();

  if (BODY_CONTROL_CHAR_EXCEPT_LF_REGEX.test(normalizedLineEndings)) {
    fieldErrors.push({
      fieldId: "briefing-body",
      field: "bodyText",
      label: "Mensaje en texto plano",
      message: "El mensaje no puede contener caracteres de control no imprimibles.",
    });
  } else if (
    normalizedBodyText.length < COMMUNICATIONS_BODY_MIN ||
    normalizedBodyText.length > COMMUNICATIONS_BODY_MAX
  ) {
    fieldErrors.push({
      fieldId: "briefing-body",
      field: "bodyText",
      label: "Mensaje en texto plano",
      message: `El mensaje debe tener entre ${String(COMMUNICATIONS_BODY_MIN)} y ${String(COMMUNICATIONS_BODY_MAX)} caracteres.`,
    });
  }

  return {
    valid: fieldErrors.length === 0,
    normalizedSubject,
    normalizedBodyText,
    fieldErrors,
  };
}

export function canRetryBriefingBatch(batch: {
  readonly failedCount: number;
  readonly pendingCount: number;
}): boolean {
  return batch.failedCount > 0 || batch.pendingCount > 0;
}

export function formatBatchShortCode(batchId: string): string {
  const normalized = batchId.trim().toLowerCase();
  if (normalized.length <= 12) {
    return normalized;
  }
  return `${normalized.slice(0, 8)}-${normalized.slice(-4)}`;
}

export function buildBatchRetryOutcomeNotice(batch: BriefingBatchClient): CommunicationsNotice {
  const shortCode = formatBatchShortCode(batch.batchId);
  if (batch.failedCount > 0 || batch.pendingCount > 0) {
    return {
      tone: "warning",
      title: "Reintento procesado con incidencias pendientes",
      description: `Estado del lote ${shortCode}: ${String(batch.sentCount)} enviados, ${String(batch.pendingCount)} pendientes y ${String(batch.failedCount)} fallidos de ${String(batch.totalRecipients)}. ${COMMUNICATIONS_RETRY_PERMANENT_NOTE_ES}`,
    };
  }
  return {
    tone: "success",
    title: "Lote completado",
    description: `Todos los destinatarios del lote ${shortCode} (${String(batch.sentCount)} de ${String(batch.totalRecipients)}) constan como enviados.`,
  };
}

export function buildBatchSentOutcomeNotice(batch: BriefingBatchClient): CommunicationsNotice {
  const shortCode = formatBatchShortCode(batch.batchId);
  if (batch.failedCount > 0 || batch.pendingCount > 0) {
    return {
      tone: "warning",
      title: "Briefing registrado con envíos pendientes o fallidos",
      description: `Lote ${shortCode}: ${String(batch.sentCount)} enviados, ${String(batch.pendingCount)} pendientes y ${String(batch.failedCount)} fallidos de ${String(batch.totalRecipients)}. Puedes usar «Reintentar envíos fallidos» en el historial.`,
    };
  }
  return {
    tone: "success",
    title: "Briefing enviado al proveedor sandbox",
    description: `Lote ${shortCode} aceptado: ${String(batch.sentCount)} de ${String(batch.totalRecipients)} destinatarios enviados.`,
  };
}
