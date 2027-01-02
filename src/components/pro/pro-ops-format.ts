import type { SelectOption } from "@/components/ui/FormFields";
import type {
  AnalyticsSeriesRow,
  ParticipantRegistrationStatus,
  ParticipantRow,
} from "@/components/ui/ParticipantTable";
import type { StatusTone } from "@/components/ui/StatusBadge";
import type {
  EventAnalyticsResponse,
  OrganizerParticipantRowDto,
  OrganizerWorkspaceSummaryResponse,
} from "@/modules/organizer-ops";
import { formatEventDateMadrid, isValidUuid, PRO_EVENTS_PATH } from "./pro-events-format";

export const PRO_DASHBOARD_PATH = "/pro";
export const PRO_PARTICIPANTS_DEFAULT_PAGE_SIZE = 25;
export const PRO_PARTICIPANTS_MAX_PAGE_SIZE = 50;
export const PRO_ANALYTICS_MAX_MODALITIES_SSR = 12;

export const PRO_DASHBOARD_TITLE = "Resumen de organización | OAK Pro";
export const PRO_DASHBOARD_DESCRIPTION =
  "Consulta los indicadores agregados de tu organización, el estado de tus eventos y los importes simulados en modo de prueba (EUR).";

export const PRO_PARTICIPANTS_FALLBACK_TITLE = "Participantes del evento | OAK Pro";
export const PRO_PARTICIPANTS_DESCRIPTION =
  "Consulta el listado operativo de participantes con filtros por modalidad y estado, inspección de detalle y descarga CSV auditada.";

export const PRO_ANALYTICS_FALLBACK_TITLE = "Analítica del evento | OAK Pro";
export const PRO_ANALYTICS_DESCRIPTION =
  "Consulta la ocupación, estados de inscripción e ingresos simulados en modo de prueba (EUR) desglosados por modalidad.";

export const PRO_OPS_TEST_MODE_NOTICE_ES =
  "Importes simulados en modo de prueba (EUR). No representan cobros reales ni incluyen reembolsos automáticos por conflicto tardío de Stripe." as const;

export const PRO_ANONYMIZED_FULL_NAME = "Participante Anonimizado" as const;

export const PRO_CSV_AUDIT_NOTICE_ES = "La descarga queda registrada en el historial de auditoría.";

export const PRO_VIEWER_CSV_READONLY_NOTICE_ES =
  "Tu rol en esta organización es de solo lectura. Puedes consultar los participantes y su detalle, pero la descarga CSV está reservada a Propietario/a y Gestor/a.";

export const PRO_VIEWER_DASHBOARD_READONLY_NOTICE_ES =
  "Tu rol en esta organización es de solo lectura. Puedes consultar el resumen, los eventos, los participantes y la analítica, pero no crear borradores ni descargar CSV.";

export const PRO_ANALYTICS_TRUNCATED_MODALITIES_NOTICE_ES =
  "Este evento tiene más de 12 modalidades. La tabla muestra el desglose de las 12 primeras; usa el selector superior para consultar una modalidad concreta.";

export const PRO_PARTICIPANT_STATUSES = [
  "CONFIRMED",
  "PENDING_PAYMENT",
  "CANCELLED",
  "REFUNDED",
] as const satisfies readonly ParticipantRegistrationStatus[];

export const PRO_PARTICIPANT_STATUS_FILTER_OPTIONS: readonly SelectOption[] = [
  { value: "CONFIRMED", label: "Confirmada" },
  { value: "PENDING_PAYMENT", label: "Pendiente de pago" },
  { value: "CANCELLED", label: "Cancelada" },
  { value: "REFUNDED", label: "Reembolsada" },
];

export interface ProWorkspaceSummaryClient {
  readonly organizationId: string;
  readonly displayName: string;
  readonly totalEventsCount: number;
  readonly publishedEventsCount: number;
  readonly draftEventsCount: number;
  readonly confirmedRegistrationsCount: number;
  readonly grossTestRevenueCents: number;
  readonly refundedTestRevenueCents: number;
  readonly currency: "EUR";
  readonly testModeNoticeEs: string;
}

export interface ProParticipantDetailClient {
  readonly registrationId: string;
  readonly registrationCode: string;
  readonly status: ParticipantRegistrationStatus;
  readonly eventModalityId: string;
  readonly modalityName: string;
  readonly totalCents: number;
  readonly currency: "EUR";
  readonly confirmedAtUtc: string | null;
  readonly fullName: string;
  readonly email: string;
  readonly phone: string | null;
  readonly emergencyContact: string | null;
  readonly clubOrTeam: string | null;
  readonly documentType: null;
  readonly documentNumber: null;
  readonly anonymizedAtUtc: string | null;
}

export interface ProEventModalityOptionClient {
  readonly id: string;
  readonly name: string;
}

export interface ProEventAnalyticsClient {
  readonly eventId: string;
  readonly confirmedCount: number;
  readonly pendingPaymentCount: number;
  readonly cancelledCount: number;
  readonly refundedCount: number;
  readonly capacityLimit: number;
  readonly reservedCount: number;
  readonly occupancyPercentage: number;
  readonly grossTestRevenueCents: number;
  readonly refundedTestRevenueCents: number;
  readonly currency: "EUR";
  readonly testModeNoticeEs: string;
}

export interface ProAnalyticsBreakdownRowClient extends AnalyticsSeriesRow {
  readonly modalityId: string;
}

const INTEGER_ES_FORMATTER = new Intl.NumberFormat("es-ES", {
  maximumFractionDigits: 0,
});

export function formatIntegerEs(value: number): string {
  const safeValue = Number.isFinite(value) ? Math.trunc(value) : 0;
  return INTEGER_ES_FORMATTER.format(safeValue);
}

export function formatParticipantTimestampMadrid(isoUtc: string | null): string {
  if (isoUtc === null || isoUtc.trim().length === 0) {
    return "Sin confirmar";
  }
  return formatEventDateMadrid(isoUtc);
}

export function formatParticipantStatusBadge(status: ParticipantRegistrationStatus): {
  readonly tone: StatusTone;
  readonly label: string;
} {
  switch (status) {
    case "CONFIRMED":
      return { tone: "success", label: "Confirmada" };
    case "PENDING_PAYMENT":
      return { tone: "warning", label: "Pendiente de pago" };
    case "CANCELLED":
      return { tone: "danger", label: "Cancelada" };
    case "REFUNDED":
      return { tone: "disabled", label: "Reembolsada" };
  }
}

export function buildProDashboardHref(orgId?: string | null): string {
  if (orgId && isValidUuid(orgId)) {
    return `${PRO_DASHBOARD_PATH}?org=${encodeURIComponent(orgId.toLowerCase())}`;
  }
  return PRO_DASHBOARD_PATH;
}

export function buildProParticipantsHref(
  eventId: string,
  filters: {
    readonly modalidadId?: string | null;
    readonly estado?: ParticipantRegistrationStatus | null;
    readonly pagina?: number;
    readonly pageSize?: number;
  } = {},
): string {
  const base = `${PRO_EVENTS_PATH}/${encodeURIComponent(eventId)}/participantes`;
  const params = new URLSearchParams();
  if (filters.modalidadId && isValidUuid(filters.modalidadId)) {
    params.set("modalidadId", filters.modalidadId.toLowerCase());
  }
  if (filters.estado) {
    params.set("estado", filters.estado);
  }
  if (filters.pagina !== undefined && filters.pagina > 1) {
    params.set("pagina", String(Math.floor(filters.pagina)));
  }
  if (
    filters.pageSize !== undefined &&
    filters.pageSize >= 1 &&
    filters.pageSize <= PRO_PARTICIPANTS_MAX_PAGE_SIZE &&
    filters.pageSize !== PRO_PARTICIPANTS_DEFAULT_PAGE_SIZE
  ) {
    params.set("pageSize", String(Math.floor(filters.pageSize)));
  }
  const query = params.toString();
  return query.length > 0 ? `${base}?${query}` : base;
}

export function buildProAnalyticsHref(eventId: string, modalidadId?: string | null): string {
  const base = `${PRO_EVENTS_PATH}/${encodeURIComponent(eventId)}/analitica`;
  if (modalidadId && isValidUuid(modalidadId)) {
    return `${base}?modalidadId=${encodeURIComponent(modalidadId.toLowerCase())}`;
  }
  return base;
}

export function buildParticipantsCsvExportUrl(
  eventId: string,
  filters: {
    readonly modalidadId?: string | null;
    readonly estado?: ParticipantRegistrationStatus | null;
  } = {},
): string {
  const base = `/api/v1/pro/events/${encodeURIComponent(eventId)}/participants/export.csv`;
  const params = new URLSearchParams();
  if (filters.modalidadId && isValidUuid(filters.modalidadId)) {
    params.set("modalidadId", filters.modalidadId.toLowerCase());
  }
  if (filters.estado) {
    params.set("estado", filters.estado);
  }
  const query = params.toString();
  return query.length > 0 ? `${base}?${query}` : base;
}

export function parseProDashboardOrgParam(
  raw: Readonly<Record<string, string | string[] | undefined>>,
): {
  readonly orgId: string | null;
  readonly hadInvalidParams: boolean;
} {
  const rawOrg = raw.org;
  if (rawOrg === undefined) {
    return { orgId: null, hadInvalidParams: false };
  }
  if (typeof rawOrg !== "string") {
    return { orgId: null, hadInvalidParams: true };
  }
  const trimmed = rawOrg.trim();
  if (trimmed.length === 0) {
    return { orgId: null, hadInvalidParams: false };
  }
  if (isValidUuid(trimmed)) {
    return { orgId: trimmed.toLowerCase(), hadInvalidParams: false };
  }
  return { orgId: null, hadInvalidParams: true };
}

/**
 * Parses URL filters for /participantes strictly excluding DRAFT from estado.
 */
export function parseProParticipantsParams(
  raw: Readonly<Record<string, string | string[] | undefined>>,
): {
  readonly modalidadId: string | null;
  readonly estado: ParticipantRegistrationStatus | null;
  readonly pagina: number;
  readonly pageSize: number;
  readonly hadInvalidParams: boolean;
} {
  let modalidadId: string | null = null;
  let estado: ParticipantRegistrationStatus | null = null;
  let pagina = 1;
  let pageSize = PRO_PARTICIPANTS_DEFAULT_PAGE_SIZE;
  let hadInvalidParams = false;

  const rawModality = raw.modalidadId;
  if (rawModality !== undefined) {
    if (typeof rawModality === "string" && isValidUuid(rawModality)) {
      modalidadId = rawModality.trim().toLowerCase();
    } else if (typeof rawModality !== "string" || rawModality.trim().length > 0) {
      hadInvalidParams = true;
    }
  }

  const rawStatus = raw.estado;
  if (rawStatus !== undefined) {
    if (typeof rawStatus === "string") {
      const normalized = rawStatus.trim().toUpperCase();
      if (normalized.length > 0) {
        if ((PRO_PARTICIPANT_STATUSES as readonly string[]).includes(normalized)) {
          estado = normalized as ParticipantRegistrationStatus;
        } else {
          hadInvalidParams = true;
        }
      }
    } else {
      hadInvalidParams = true;
    }
  }

  const rawPage = raw.pagina;
  if (rawPage !== undefined) {
    if (typeof rawPage === "string" && /^\d+$/.test(rawPage.trim())) {
      const parsed = Number.parseInt(rawPage.trim(), 10);
      if (Number.isSafeInteger(parsed) && parsed >= 1 && parsed <= 1_000_000) {
        pagina = parsed;
      } else {
        hadInvalidParams = true;
      }
    } else if (typeof rawPage !== "string" || rawPage.trim().length > 0) {
      hadInvalidParams = true;
    }
  }

  const rawPageSize = raw.pageSize;
  if (rawPageSize !== undefined) {
    if (typeof rawPageSize === "string" && /^\d+$/.test(rawPageSize.trim())) {
      const parsed = Number.parseInt(rawPageSize.trim(), 10);
      if (Number.isSafeInteger(parsed) && parsed >= 1 && parsed <= PRO_PARTICIPANTS_MAX_PAGE_SIZE) {
        pageSize = parsed;
      } else {
        hadInvalidParams = true;
      }
    } else if (typeof rawPageSize !== "string" || rawPageSize.trim().length > 0) {
      hadInvalidParams = true;
    }
  }

  return { modalidadId, estado, pagina, pageSize, hadInvalidParams };
}

export function parseProAnalyticsParams(
  raw: Readonly<Record<string, string | string[] | undefined>>,
): {
  readonly modalidadId: string | null;
  readonly hadInvalidParams: boolean;
} {
  const rawModality = raw.modalidadId;
  if (rawModality === undefined) {
    return { modalidadId: null, hadInvalidParams: false };
  }
  if (typeof rawModality !== "string") {
    return { modalidadId: null, hadInvalidParams: true };
  }
  const trimmed = rawModality.trim();
  if (trimmed.length === 0) {
    return { modalidadId: null, hadInvalidParams: false };
  }
  if (isValidUuid(trimmed)) {
    return { modalidadId: trimmed.toLowerCase(), hadInvalidParams: false };
  }
  return { modalidadId: null, hadInvalidParams: true };
}

/**
 * BR-01 defense in depth: enforces anonymized placeholders and clears personal/contact fields
 * whenever anonymizedAtUtc is non-null, and always nulls identity document columns (D1-09).
 */
export function sanitizeParticipantDetail(
  row: OrganizerParticipantRowDto,
): ProParticipantDetailClient {
  const isAnonymized = row.anonymizedAtUtc !== null;
  return {
    registrationId: row.registrationId,
    registrationCode: row.registrationCode,
    status: row.status,
    eventModalityId: row.eventModalityId,
    modalityName: row.modalityName,
    totalCents: row.totalCents,
    currency: "EUR",
    confirmedAtUtc: row.confirmedAtUtc,
    fullName: isAnonymized ? PRO_ANONYMIZED_FULL_NAME : row.fullName,
    email: isAnonymized ? `deleted-${row.registrationId}@anon.oak.invalid` : row.email,
    phone: isAnonymized ? null : row.phone,
    emergencyContact: isAnonymized ? null : row.emergencyContact,
    clubOrTeam: isAnonymized ? null : row.clubOrTeam,
    documentType: null,
    documentNumber: null,
    anonymizedAtUtc: row.anonymizedAtUtc,
  };
}

/**
 * Adapts a BR-01-sanitized participant DTO into the UI ParticipantTable row without editing ParticipantTable.tsx.
 */
export function toParticipantTableRow(detail: ProParticipantDetailClient): ParticipantRow {
  const isAnonymized = detail.anonymizedAtUtc !== null;
  return {
    id: detail.registrationId,
    registrationCode: detail.registrationCode,
    fullName: isAnonymized ? PRO_ANONYMIZED_FULL_NAME : detail.fullName,
    modalityName: detail.modalityName,
    status: detail.status,
    totalCents: detail.totalCents,
    createdAtLabel: formatParticipantTimestampMadrid(detail.confirmedAtUtc),
    clubOrTeam: isAnonymized ? null : detail.clubOrTeam,
  };
}

export function toProWorkspaceSummaryClient(
  summary: OrganizerWorkspaceSummaryResponse,
): ProWorkspaceSummaryClient {
  return {
    organizationId: summary.organizationId,
    displayName: summary.displayName,
    totalEventsCount: summary.totalEventsCount,
    publishedEventsCount: summary.publishedEventsCount,
    draftEventsCount: summary.draftEventsCount,
    confirmedRegistrationsCount: summary.confirmedRegistrationsCount,
    grossTestRevenueCents: summary.grossTestRevenueCents,
    refundedTestRevenueCents: summary.refundedTestRevenueCents,
    currency: "EUR",
    testModeNoticeEs: summary.testModeNoticeEs,
  };
}

export function toProEventAnalyticsClient(
  analytics: EventAnalyticsResponse,
): ProEventAnalyticsClient {
  return {
    eventId: analytics.eventId,
    confirmedCount: analytics.confirmedCount,
    pendingPaymentCount: analytics.pendingPaymentCount,
    cancelledCount: analytics.cancelledCount,
    refundedCount: analytics.refundedCount,
    capacityLimit: analytics.capacityLimit,
    reservedCount: analytics.reservedCount,
    occupancyPercentage: analytics.occupancyPercentage,
    grossTestRevenueCents: analytics.grossTestRevenueCents,
    refundedTestRevenueCents: analytics.refundedTestRevenueCents,
    currency: "EUR",
    testModeNoticeEs: analytics.testModeNoticeEs,
  };
}

export function disambiguateAnalyticsRowLabels(
  rows: readonly ProAnalyticsBreakdownRowClient[],
): readonly ProAnalyticsBreakdownRowClient[] {
  const labelCounts = new Map<string, number>();
  for (const row of rows) {
    labelCounts.set(row.label, (labelCounts.get(row.label) ?? 0) + 1);
  }
  return rows.map((row) =>
    (labelCounts.get(row.label) ?? 0) > 1
      ? { ...row, label: `${row.label} (${row.modalityId.slice(0, 4)})` }
      : row,
  );
}

function extractRawDispositionFilename(header: string): string | null {
  const lower = header.toLowerCase();
  const utf8Marker = "filename*=utf-8''";
  const utf8Idx = lower.indexOf(utf8Marker);
  if (utf8Idx !== -1) {
    const rest = header.slice(utf8Idx + utf8Marker.length);
    const semiIdx = rest.indexOf(";");
    const encoded = (semiIdx === -1 ? rest : rest.slice(0, semiIdx)).trim();
    try {
      return decodeURIComponent(encoded);
    } catch {
      return null;
    }
  }

  const filenameMarker = "filename=";
  const idx = lower.indexOf(filenameMarker);
  if (idx === -1) {
    return null;
  }
  const rest = header.slice(idx + filenameMarker.length).trim();
  if (rest.startsWith('"')) {
    const closingIdx = rest.indexOf('"', 1);
    return closingIdx === -1 ? null : rest.slice(1, closingIdx);
  }
  const semiIdx = rest.indexOf(";");
  return (semiIdx === -1 ? rest : rest.slice(0, semiIdx)).trim();
}

/**
 * Extracts and strictly sanitizes a CSV download filename from Content-Disposition (no traversal/control chars).
 */
export function sanitizeCsvDownloadFilename(
  contentDisposition: string | null,
  eventId: string,
): string {
  const safeId = isValidUuid(eventId) ? eventId.toLowerCase() : "evento";
  const fallback = `participantes-${safeId}.csv`;
  if (!contentDisposition || contentDisposition.trim().length === 0) {
    return fallback;
  }

  const raw = extractRawDispositionFilename(contentDisposition);
  if (!raw) {
    return fallback;
  }

  const trimmed = raw.trim();
  if (
    trimmed.length === 0 ||
    trimmed.includes("/") ||
    trimmed.includes("\\") ||
    trimmed.includes("..")
  ) {
    return fallback;
  }

  const withoutExt = trimmed.toLowerCase().endsWith(".csv") ? trimmed.slice(0, -4) : trimmed;

  const sanitizedStem = withoutExt
    .replace(/[^a-zA-Z0-9._-]/g, "-")
    .replace(/-+/g, "-")
    .replace(/^[._-]+/, "")
    .replace(/\.+$/, "")
    .slice(0, 76);

  if (sanitizedStem.length === 0) {
    return fallback;
  }

  return `${sanitizedStem}.csv`;
}
