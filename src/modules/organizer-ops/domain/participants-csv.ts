import { z } from "zod";
import {
  ParticipantRosterStatusSchema,
  type ParticipantRosterStatus,
} from "./organizer-participants";
import { OrganizerOpsDomainError } from "./organizer-ops-errors";

export const CSV_EXPORT_HEADERS = [
  "codigo_inscripcion",
  "modalidad",
  "estado",
  "nombre_completo",
  "email",
  "club_equipo",
  "telefono",
  "contacto_emergencia",
  "importe_centimos",
  "moneda",
  "fecha_confirmacion_madrid",
  "anonimizado_en_madrid",
] as const;

export const MAX_CSV_EXPORT_ROWS = 10_000;
export const CSV_EXPORT_STREAM_BATCH_SIZE = 500;
export const CSV_EXPORT_FORMAT = "rfc4180_utf8" as const;
export const CSV_EXPORT_EVENT_TIMEZONE = "Europe/Madrid" as const;
export const CSV_CRLF = "\r\n";
export const ANONYMIZED_FULL_NAME = "Participante Anonimizado";
export const CSV_FILENAME_FALLBACK_SLUG = "evento";
export const CSV_FILENAME_MAX_SLUG_LENGTH = 64;

const LEADING_TRIM_REGEX = /^[\s\uFEFF\u200B-\u200D\u00A0]+/u;
const DANGEROUS_RAW_PREFIX_REGEX = /^[\t\r\n]/;
const DANGEROUS_TRIMMED_PREFIX_REGEX = /^[=+\-@]/;
const RFC4180_NEEDS_QUOTING_REGEX = /[",\r\n]/;

const MADRID_PARTS_FORMATTER = new Intl.DateTimeFormat("en-GB", {
  timeZone: CSV_EXPORT_EVENT_TIMEZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

export const CsvExportEventIdParamSchema = z
  .string()
  .pipe(z.uuid())
  .transform((value) => value.toLowerCase());

export const ParticipantsCsvExportQuerySchema = z.strictObject({
  modalidadId: z
    .string()
    .pipe(z.uuid())
    .transform((value) => value.toLowerCase())
    .optional(),
  estado: ParticipantRosterStatusSchema.optional(),
});

export type ParticipantsCsvExportQuery = z.infer<typeof ParticipantsCsvExportQuerySchema>;

export interface ParticipantCsvDbInput {
  readonly registrationId: string;
  readonly registrationCode: string;
  readonly status: ParticipantRosterStatus;
  readonly modalityName: string;
  readonly totalCents: number;
  readonly currency: string;
  readonly confirmedAtUtc: string | null;
  readonly fullName: string;
  readonly email: string;
  readonly phone: string | null;
  readonly emergencyContact: string | null;
  readonly clubOrTeam: string | null;
  readonly anonymizedAtUtc: string | null;
}

export type ParticipantCsvCells = readonly [
  string,
  string,
  string,
  string,
  string,
  string,
  string,
  string,
  string,
  string,
  string,
  string,
];

export interface ParticipantsCsvExportAuditMetadataInput {
  readonly rowCount: number;
  readonly hasModalityFilter: boolean;
  readonly statusFilter: ParticipantRosterStatus | "ALL_NON_DRAFT";
}

export interface ParticipantsCsvExportAuditMetadata {
  readonly flow: "participants_csv_export";
  readonly rowCount: number;
  readonly hasModalityFilter: boolean;
  readonly statusFilter: ParticipantRosterStatus | "ALL_NON_DRAFT";
  readonly format: typeof CSV_EXPORT_FORMAT;
}

export function csvExportLimitExceededError(): OrganizerOpsDomainError {
  return new OrganizerOpsDomainError({
    code: "CSV_EXPORT_LIMIT_EXCEEDED",
    httpStatus: 422,
    messageKey: "oak.errors.organizer.csvExportLimitExceeded",
    userMessageEs:
      "La exportación supera el límite de 10.000 participantes por archivo. Filtra por modalidad o estado para reducir el resultado.",
  });
}

export function neutralizeCsvFormulaCell(value: string): string {
  const trimmedLead = value.replace(LEADING_TRIM_REGEX, "");
  if (DANGEROUS_RAW_PREFIX_REGEX.test(value) || DANGEROUS_TRIMMED_PREFIX_REGEX.test(trimmedLead)) {
    return `'${value}`;
  }
  return value;
}

export function escapeRfc4180Field(value: string): string {
  if (RFC4180_NEEDS_QUOTING_REGEX.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

export function formatCsvCell(value: string): string {
  return escapeRfc4180Field(neutralizeCsvFormulaCell(value));
}

export function formatCsvHeaderRow(): string {
  return `${CSV_EXPORT_HEADERS.join(",")}${CSV_CRLF}`;
}

export function formatCsvRow(cells: readonly string[]): string {
  return `${cells.map(formatCsvCell).join(",")}${CSV_CRLF}`;
}

export function formatNonNegativeCentsForCsv(cents: number): string {
  if (!Number.isSafeInteger(cents) || cents < 0) {
    throw new RangeError("CSV amount cents must be a non-negative safe integer.");
  }
  return String(cents);
}

export function formatUtcOffsetMinutes(offsetMinutes: number): string {
  const sign = offsetMinutes < 0 ? "-" : "+";
  const absMinutes = Math.abs(offsetMinutes);
  const hours = String(Math.floor(absMinutes / 60)).padStart(2, "0");
  const minutes = String(absMinutes % 60).padStart(2, "0");
  return `${sign}${hours}:${minutes}`;
}

export function formatUtcToMadridIso(utcIso: string | null): string {
  if (utcIso === null) {
    return "";
  }
  const date = new Date(utcIso);
  const epochMs = date.getTime();
  if (!Number.isFinite(epochMs)) {
    throw new RangeError("Invalid UTC timestamp for Europe/Madrid formatting.");
  }

  const partValues = new Map<string, string>();
  for (const part of MADRID_PARTS_FORMATTER.formatToParts(date)) {
    partValues.set(part.type, part.value);
  }

  const year = partValues.get("year")!;
  const month = partValues.get("month")!;
  const day = partValues.get("day")!;
  const hour = partValues.get("hour")!;
  const minute = partValues.get("minute")!;
  const second = partValues.get("second")!;

  const localAsUtcMs = Date.UTC(
    Number(year),
    Number(month) - 1,
    Number(day),
    Number(hour),
    Number(minute),
    Number(second),
  );
  const truncatedUtcMs = Math.floor(epochMs / 1000) * 1000;
  const offsetMinutes = Math.round((localAsUtcMs - truncatedUtcMs) / 60_000);
  const offset = formatUtcOffsetMinutes(offsetMinutes);

  return `${year}-${month}-${day}T${hour}:${minute}:${second}${offset}`;
}

export function sanitizeCsvExportSlug(rawSlug: string): string {
  const ascii = rawSlug
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
  const collapsed = ascii
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, CSV_FILENAME_MAX_SLUG_LENGTH)
    .replace(/-+$/g, "");
  return collapsed.length > 0 ? collapsed : CSV_FILENAME_FALLBACK_SLUG;
}

export function buildCsvContentDisposition(rawSlug: string): string {
  return `attachment; filename="participantes-${sanitizeCsvExportSlug(rawSlug)}.csv"`;
}

export function projectParticipantCsvRow(row: ParticipantCsvDbInput): ParticipantCsvCells {
  const isAnonymized = row.anonymizedAtUtc !== null;
  const fullName = isAnonymized ? ANONYMIZED_FULL_NAME : row.fullName;
  const email = isAnonymized ? `deleted-${row.registrationId}@anon.oak.invalid` : row.email;
  const clubOrTeam = isAnonymized ? "" : (row.clubOrTeam ?? "");
  const phone = isAnonymized ? "" : (row.phone ?? "");
  const emergencyContact = isAnonymized ? "" : (row.emergencyContact ?? "");

  return [
    row.registrationCode,
    row.modalityName,
    row.status,
    fullName,
    email,
    clubOrTeam,
    phone,
    emergencyContact,
    formatNonNegativeCentsForCsv(row.totalCents),
    row.currency,
    formatUtcToMadridIso(row.confirmedAtUtc),
    formatUtcToMadridIso(row.anonymizedAtUtc),
  ];
}

export function buildParticipantsCsvExportAuditMetadata(
  input: ParticipantsCsvExportAuditMetadataInput,
): ParticipantsCsvExportAuditMetadata {
  return {
    flow: "participants_csv_export",
    rowCount: input.rowCount,
    hasModalityFilter: input.hasModalityFilter,
    statusFilter: input.statusFilter,
    format: CSV_EXPORT_FORMAT,
  };
}

export function createParticipantsCsvReadableStream(
  rows: readonly ParticipantCsvDbInput[],
  batchSize: number = CSV_EXPORT_STREAM_BATCH_SIZE,
): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  const effectiveBatchSize = Math.max(1, Math.trunc(batchSize));
  let index = 0;
  let headerSent = false;

  return new ReadableStream<Uint8Array>({
    pull(controller) {
      if (!headerSent) {
        headerSent = true;
        controller.enqueue(encoder.encode(formatCsvHeaderRow()));
        if (rows.length === 0) {
          controller.close();
        }
        return;
      }

      const end = Math.min(index + effectiveBatchSize, rows.length);
      let chunk = "";
      for (; index < end; index += 1) {
        chunk += formatCsvRow(projectParticipantCsvRow(rows.at(index)!));
      }
      controller.enqueue(encoder.encode(chunk));

      if (index >= rows.length) {
        controller.close();
      }
    },
  });
}
