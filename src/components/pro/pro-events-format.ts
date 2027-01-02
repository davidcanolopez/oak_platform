import type { SelectOption } from "@/components/ui/FormFields";
import { formatEurCents } from "@/components/ui/PriceSummary";
import type { EventCapacityState, StatusTone } from "@/components/ui/StatusBadge";
import {
  formatMadridMunicipalityLabel,
  MADRID_MUNICIPALITY_OPTIONS,
  normalizeMadridMunicipality,
} from "@/shared/contracts/madrid-municipalities";
import type { OrganizationMembershipSummaryDto } from "@/shared/contracts/organization";
import type {
  EventPrivateOpsDto,
  OrganizerEventListItem,
  OrganizerEventPreview,
  OrganizerEventPrivateDetail,
  PublishChecklistDto,
} from "@/shared/contracts/organizer-ops";

export {
  formatEurCents,
  formatMadridMunicipalityLabel,
  MADRID_MUNICIPALITY_OPTIONS,
  normalizeMadridMunicipality,
};

export type ProDiscipline = OrganizerEventPrivateDetail["discipline"];
export type ProEventStatus = OrganizerEventPrivateDetail["status"];
export type ProEventLevel = OrganizerEventPrivateDetail["modalities"][number]["level"];
export type ProOrgRole = OrganizationMembershipSummaryDto["orgRole"];
export type ProEventModalityClient = OrganizerEventPrivateDetail["modalities"][number];
export type ProEventPriceTierClient = ProEventModalityClient["priceTiers"][number];
export type ProEventMediaClient = OrganizerEventPrivateDetail["media"][number];

export const PRO_EVENTS_PATH = "/pro/eventos";
export const PRO_EVENTS_NEW_PATH = "/pro/eventos/nuevo";
export const PRO_EVENTS_PAGE_SIZE = 12;
export const PRO_EVENT_TIMEZONE = "Europe/Madrid" as const;
export const PRO_EVENT_CURRENCY = "EUR" as const;
export const PG_INT32_MAX = 2_147_483_647;

export const PRO_EVENT_STATUSES = [
  "DRAFT",
  "PUBLISHED",
  "CLOSED",
  "CANCELLED",
  "COMPLETED",
] as const satisfies readonly ProEventStatus[];

export const PRO_EVENT_VIEWS = ["edicion", "modalidades", "publicacion", "vista-previa"] as const;

export type ProEventView = (typeof PRO_EVENT_VIEWS)[number];

export const PRO_EVENTS_SIGUIENTE_SECTIONS = [
  "participantes",
  "comunicaciones",
  "analitica",
] as const;

export type ProEventsSiguienteSection = (typeof PRO_EVENTS_SIGUIENTE_SECTIONS)[number];

export const PRO_EVENTS_PAGE_TITLE = "Eventos de organización | OAK Pro";
export const PRO_EVENTS_PAGE_DESCRIPTION =
  "Gestiona los borradores y eventos de tu organización en la Comunidad de Madrid con aislamiento multi-tenant, horarios en Europe/Madrid e importes en EUR.";

export const PRO_EVENTS_NEW_TITLE = "Crear borrador de evento | OAK Pro";
export const PRO_EVENTS_NEW_DESCRIPTION =
  "Crea un nuevo borrador de prueba de trail o running en la Comunidad de Madrid con modalidades, tramos de tarifa en EUR y notas internas privadas.";

export const PRO_EVENT_DETAIL_FALLBACK_TITLE = "Gestión de evento | OAK Pro";
export const PRO_EVENT_DETAIL_DESCRIPTION =
  "Edita los datos generales y notas internas de tu evento, revisa modalidades en solo lectura, comprueba la lista de publicación y previsualiza la ficha pública.";

export const PRO_NETWORK_ERROR_ES =
  "No hemos podido conectar con el servidor. Revisa tu conexión e inténtalo de nuevo; los cambios que has escrito se conservan.";

export const PRO_UNEXPECTED_ERROR_ES =
  "No hemos podido completar la operación en este momento. Inténtalo de nuevo en unos instantes.";

export const PRO_FALLBACK_EMAIL_NOTICE_ES =
  "Si lo dejas vacío, se aplicará automáticamente el correo electrónico de contacto público configurado en tu organización.";

export const PRO_MODALITIES_READONLY_NOTICE_ES =
  "La edición de modalidades, cupos y tramos de tarifa tras crear el borrador se activará en la siguiente entrega (P5-003). En esta versión puedes consultar la configuración guardada en modo solo lectura.";

export const PRO_VIEWER_LIFECYCLE_READONLY_NOTICE_ES =
  "Tu rol en esta organización es de solo lectura. Puedes consultar el estado del evento y su lista de comprobación, pero no publicar, devolver a borrador, cerrar ni cancelar.";

export const PRO_TERMINAL_LIFECYCLE_NOTICE_ES =
  "Este evento se encuentra en estado terminal y no admite nuevas transiciones ni reapertura.";

export const PRO_CANCEL_IRREVERSIBLE_WARNING_ES =
  "Cancelar el evento es definitivo y no se puede deshacer. Esta operación no cancela automáticamente las inscripciones existentes ni ejecuta reembolsos automáticos: deberás gestionarlos aparte.";

export const PRO_CLOSED_LIFECYCLE_NOTICE_ES =
  "Las inscripciones están cerradas y el evento permanece visible en modo consulta en su ficha pública. Puedes cancelarlo con motivo obligatorio si fuera necesario; el marcado como finalizado se habilitará en una entrega posterior (P6-002).";

export const PRO_VIEWER_READONLY_NOTICE_ES =
  "Tu rol en esta organización es de solo lectura. Puedes consultar los eventos, modalidades, lista de publicación y vista previa, pero no crear ni editar datos.";

export const PRO_TERMINAL_STATE_NOTICE_ES =
  "Este evento está cancelado o finalizado: sus datos públicos son de solo lectura. Puedes seguir actualizando únicamente las notas internas privadas.";

export const PRO_DISCIPLINE_OPTIONS: readonly SelectOption[] = [
  { value: "trail", label: "Trail" },
  { value: "running", label: "Running" },
];

export const PRO_LEVEL_OPTIONS: readonly SelectOption[] = [
  { value: "INICIACION", label: "Iniciación" },
  { value: "MEDIO", label: "Medio" },
  { value: "AVANZADO", label: "Avanzado" },
];

export const PRO_STATUS_FILTER_OPTIONS: readonly SelectOption[] = [
  { value: "DRAFT", label: "Borrador" },
  { value: "PUBLISHED", label: "Publicada" },
  { value: "CLOSED", label: "Cerrada" },
  { value: "CANCELLED", label: "Cancelada" },
  { value: "COMPLETED", label: "Finalizada" },
];

export interface ProOrgSummaryClient {
  readonly organizationId: string;
  readonly slug: string;
  readonly displayName: string;
  readonly orgRole: ProOrgRole;
}

export interface ProEventListItemClient {
  readonly id: string;
  readonly slug: string;
  readonly title: string;
  readonly discipline: ProDiscipline;
  readonly status: ProEventStatus;
  readonly municipality: string;
  readonly startsAtUtc: string;
  readonly timezone: "Europe/Madrid";
  readonly totalCapacityLimit: number;
  readonly totalReservedCount: number;
  readonly confirmedCount: number;
}

export interface ProEventPrivateOpsClient {
  readonly internalNotes: string | null;
  readonly privateOpsContactEmail: string | null;
  readonly privateOpsPhone: string | null;
  readonly commercialNotes: string | null;
  readonly updatedAtUtc: string;
}

export interface ProEventEditorDataClient {
  readonly id: string;
  readonly slug: string;
  readonly title: string;
  readonly discipline: ProDiscipline;
  readonly status: ProEventStatus;
  readonly region: "Comunidad de Madrid";
  readonly municipality: string;
  readonly locationName: string;
  readonly startsAtUtc: string;
  readonly registrationClosesAtUtc: string;
  readonly timezone: "Europe/Madrid";
  readonly regulationSummary: string | null;
  readonly cancellationPolicySummary: string | null;
  readonly publicContactEmail: string | null;
  readonly modalities: readonly ProEventModalityClient[];
  readonly media: readonly ProEventMediaClient[];
  readonly privateOps: ProEventPrivateOpsClient;
  readonly publishChecklist: PublishChecklistDto;
}

export interface ProEventPreviewOrgClient {
  readonly slug: string;
  readonly displayName: string;
  readonly municipality: string;
}

export interface ProEventPreviewDataClient {
  readonly id: string;
  readonly slug: string;
  readonly title: string;
  readonly discipline: ProDiscipline;
  readonly status: ProEventStatus;
  readonly region: "Comunidad de Madrid";
  readonly municipality: string;
  readonly locationName: string;
  readonly startsAtUtc: string;
  readonly registrationClosesAtUtc: string;
  readonly timezone: "Europe/Madrid";
  readonly regulationSummary: string | null;
  readonly cancellationPolicySummary: string | null;
  readonly publicContactEmail: string | null;
  readonly organization: ProEventPreviewOrgClient;
  readonly modalities: readonly ProEventModalityClient[];
  readonly media: readonly ProEventMediaClient[];
  readonly isDraftPreviewBanner: boolean;
  readonly interactiveCtaDisabledInPreview: true;
}

export interface ProNotice {
  readonly tone: "info" | "warning" | "success" | "danger";
  readonly title: string;
  readonly description: string;
}

const UUID_PATTERN =
  /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
const DATETIME_LOCAL_PATTERN = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;
const STRICT_NON_NEGATIVE_INT_PATTERN = /^\d+$/;
const FRACTION_CENTS_PATTERN = /^\d{1,2}$/;

const MADRID_DISPLAY_FORMATTER = new Intl.DateTimeFormat("es-ES", {
  timeZone: PRO_EVENT_TIMEZONE,
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

const MADRID_PARTS_FORMATTER = new Intl.DateTimeFormat("en-GB", {
  timeZone: PRO_EVENT_TIMEZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

const DISTANCE_KM_FORMATTER = new Intl.NumberFormat("es-ES", {
  minimumFractionDigits: 0,
  maximumFractionDigits: 1,
});

const INTEGER_ES_FORMATTER = new Intl.NumberFormat("es-ES", {
  maximumFractionDigits: 0,
});

export function isValidUuid(value: string): boolean {
  return UUID_PATTERN.test(value.trim());
}

export function hasOrgWriteRole(role: ProOrgRole): boolean {
  return role === "ORG_OWNER" || role === "ORG_MANAGER";
}

export function isTerminalEventStatus(status: ProEventStatus): boolean {
  return status === "CANCELLED" || status === "COMPLETED";
}

export function buildProLoginHref(returnTo: string): string {
  const safePath = returnTo.startsWith("/pro") ? returnTo : PRO_EVENTS_PATH;
  return `/entrar?returnTo=${encodeURIComponent(safePath)}`;
}

export function buildProSessionExpiredHref(returnTo: string): string {
  const safePath = returnTo.startsWith("/pro") ? returnTo : PRO_EVENTS_PATH;
  return `/entrar?returnTo=${encodeURIComponent(safePath)}&motivo=sesion-expirada`;
}

export function buildProEventsListHref(input: {
  readonly orgId?: string | null;
  readonly estado?: ProEventStatus | null;
  readonly pagina?: number;
  readonly siguiente?: ProEventsSiguienteSection | null;
}): string {
  const params = new URLSearchParams();
  if (input.orgId && isValidUuid(input.orgId)) {
    params.set("org", input.orgId.toLowerCase());
  }
  if (input.estado) {
    params.set("estado", input.estado);
  }
  if (input.pagina !== undefined && input.pagina > 1) {
    params.set("pagina", String(Math.floor(input.pagina)));
  }
  if (input.siguiente) {
    params.set("siguiente", input.siguiente);
  }
  const query = params.toString();
  return query.length > 0 ? `${PRO_EVENTS_PATH}?${query}` : PRO_EVENTS_PATH;
}

export function buildProEventDetailHref(eventId: string, view: ProEventView = "edicion"): string {
  const base = `${PRO_EVENTS_PATH}/${encodeURIComponent(eventId)}`;
  return view === "edicion" ? base : `${base}?vista=${view}`;
}

export function buildProEventSectionHref(
  eventId: string,
  section: ProEventsSiguienteSection,
): string {
  return `${PRO_EVENTS_PATH}/${encodeURIComponent(eventId)}/${section}`;
}

export function formatProEventsSiguienteLabel(section: ProEventsSiguienteSection): string {
  switch (section) {
    case "participantes":
      return "Participantes";
    case "comunicaciones":
      return "Comunicaciones";
    case "analitica":
      return "Analítica";
  }
}

export function parseProEventsSiguienteParam(rawValue: string | string[] | undefined): {
  readonly siguiente: ProEventsSiguienteSection | null;
  readonly hadInvalidSiguiente: boolean;
} {
  if (rawValue === undefined) {
    return { siguiente: null, hadInvalidSiguiente: false };
  }
  if (Array.isArray(rawValue)) {
    return { siguiente: null, hadInvalidSiguiente: true };
  }
  const normalized = rawValue.trim().toLowerCase();
  if (normalized.length === 0) {
    return { siguiente: null, hadInvalidSiguiente: false };
  }
  if (
    normalized === "participantes" ||
    normalized === "comunicaciones" ||
    normalized === "analitica"
  ) {
    return { siguiente: normalized, hadInvalidSiguiente: false };
  }
  return { siguiente: null, hadInvalidSiguiente: true };
}

export function buildProEventsNewHref(orgId?: string | null): string {
  if (orgId && isValidUuid(orgId)) {
    return `${PRO_EVENTS_NEW_PATH}?org=${encodeURIComponent(orgId.toLowerCase())}`;
  }
  return PRO_EVENTS_NEW_PATH;
}

export function parseProEventsListParams(
  raw: Readonly<Record<string, string | string[] | undefined>>,
): {
  readonly orgId: string | null;
  readonly estado: ProEventStatus | null;
  readonly pagina: number;
  readonly hadInvalidParams: boolean;
} {
  let orgId: string | null = null;
  let estado: ProEventStatus | null = null;
  let pagina = 1;
  let hadInvalidParams = false;

  const rawOrg = raw.org;
  if (rawOrg !== undefined) {
    if (typeof rawOrg === "string" && isValidUuid(rawOrg)) {
      orgId = rawOrg.trim().toLowerCase();
    } else if (typeof rawOrg !== "string" || rawOrg.trim().length > 0) {
      hadInvalidParams = true;
    }
  }

  const rawStatus = raw.estado;
  if (rawStatus !== undefined) {
    if (
      typeof rawStatus === "string" &&
      (PRO_EVENT_STATUSES as readonly string[]).includes(rawStatus.trim().toUpperCase())
    ) {
      estado = rawStatus.trim().toUpperCase() as ProEventStatus;
    } else if (typeof rawStatus !== "string" || rawStatus.trim().length > 0) {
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

  return { orgId, estado, pagina, hadInvalidParams };
}

export function parseProEventViewParam(rawValue: string | string[] | undefined): {
  readonly view: ProEventView;
  readonly hadInvalidView: boolean;
} {
  if (rawValue === undefined) {
    return { view: "edicion", hadInvalidView: false };
  }
  if (Array.isArray(rawValue)) {
    return { view: "edicion", hadInvalidView: true };
  }
  const normalized = rawValue.trim().toLowerCase();
  if (normalized.length === 0) {
    return { view: "edicion", hadInvalidView: false };
  }
  if (
    normalized === "edicion" ||
    normalized === "modalidades" ||
    normalized === "publicacion" ||
    normalized === "vista-previa"
  ) {
    return { view: normalized, hadInvalidView: false };
  }
  return { view: "edicion", hadInvalidView: true };
}

export function toProEventListItem(item: OrganizerEventListItem): ProEventListItemClient {
  return {
    id: item.id,
    slug: item.slug,
    title: item.title,
    discipline: item.discipline,
    status: item.status,
    municipality: item.municipality,
    startsAtUtc: item.startsAtUtc,
    timezone: PRO_EVENT_TIMEZONE,
    totalCapacityLimit: item.totalCapacityLimit,
    totalReservedCount: item.totalReservedCount,
    confirmedCount: item.confirmedCount,
  };
}

function toProPrivateOpsClient(privateOps: EventPrivateOpsDto): ProEventPrivateOpsClient {
  return {
    internalNotes: privateOps.internalNotes,
    privateOpsContactEmail: privateOps.privateOpsContactEmail,
    privateOpsPhone: privateOps.privateOpsPhone,
    commercialNotes: privateOps.commercialNotes,
    updatedAtUtc: privateOps.updatedAtUtc,
  };
}

export function toProEventEditorData(
  detail: OrganizerEventPrivateDetail,
): ProEventEditorDataClient {
  return {
    id: detail.id,
    slug: detail.slug,
    title: detail.title,
    discipline: detail.discipline,
    status: detail.status,
    region: detail.region,
    municipality: detail.municipality,
    locationName: detail.locationName,
    startsAtUtc: detail.startsAtUtc,
    registrationClosesAtUtc: detail.registrationClosesAtUtc,
    timezone: PRO_EVENT_TIMEZONE,
    regulationSummary: detail.regulationSummary,
    cancellationPolicySummary: detail.cancellationPolicySummary,
    publicContactEmail: detail.publicContactEmail,
    modalities: detail.modalities.map((mod) => ({
      ...mod,
      priceTiers: mod.priceTiers.map((tier) => ({ ...tier })),
    })),
    media: detail.media.map((item) => ({ ...item })),
    privateOps: toProPrivateOpsClient(detail.privateOps),
    publishChecklist: {
      isReadyToPublish: detail.publishChecklist.isReadyToPublish,
      missingChecklistItems: detail.publishChecklist.missingChecklistItems.map((item) => ({
        ...item,
      })),
    },
  };
}

/**
 * Strictly projects OrganizerEventPreview into athlete-safe client props omitting
 * privateOps, organizationId, organization.id and publishChecklist.
 */
export function toProEventPreviewData(preview: OrganizerEventPreview): ProEventPreviewDataClient {
  return {
    id: preview.id,
    slug: preview.slug,
    title: preview.title,
    discipline: preview.discipline,
    status: preview.status,
    region: preview.region,
    municipality: preview.municipality,
    locationName: preview.locationName,
    startsAtUtc: preview.startsAtUtc,
    registrationClosesAtUtc: preview.registrationClosesAtUtc,
    timezone: PRO_EVENT_TIMEZONE,
    regulationSummary: preview.regulationSummary,
    cancellationPolicySummary: preview.cancellationPolicySummary,
    publicContactEmail: preview.publicContactEmail,
    organization: {
      slug: preview.organization.slug,
      displayName: preview.organization.displayName,
      municipality: preview.organization.municipality,
    },
    modalities: preview.modalities.map((mod) => ({
      ...mod,
      priceTiers: mod.priceTiers.map((tier) => ({ ...tier })),
    })),
    media: preview.media.map((item) => ({ ...item })),
    isDraftPreviewBanner: preview.isDraftPreviewBanner,
    interactiveCtaDisabledInPreview: true,
  };
}

export function formatEventDateMadrid(isoUtc: string): string {
  const parsed = new Date(isoUtc);
  if (Number.isNaN(parsed.getTime())) {
    return "Fecha por confirmar (Europe/Madrid)";
  }
  return `${MADRID_DISPLAY_FORMATTER.format(parsed)} (Europe/Madrid)`;
}

export function formatDistanceKm(distanceMeters: number): string {
  return `${DISTANCE_KM_FORMATTER.format(Math.max(0, distanceMeters) / 1000)} km`;
}

export function formatElevationGain(elevationGainMeters: number): string {
  if (elevationGainMeters <= 0) {
    return "0 m";
  }
  return `+${INTEGER_ES_FORMATTER.format(elevationGainMeters)} m`;
}

export function formatTimeLimitMinutes(timeLimitMinutes: number): string {
  const hours = Math.floor(timeLimitMinutes / 60);
  const mins = timeLimitMinutes % 60;
  if (hours === 0) {
    return `${String(mins)} min`;
  }
  if (mins === 0) {
    return `${String(hours)} h`;
  }
  return `${String(hours)} h ${String(mins)} min`;
}

export function formatTotalPriceLabel(totalCents: number): string {
  return totalCents === 0 ? "Gratuita (0,00 EUR)" : formatEurCents(totalCents);
}

export function formatDisciplineLabel(discipline: ProDiscipline): string {
  return discipline === "trail" ? "Trail" : "Running";
}

export function formatLevelLabel(level: ProEventLevel): string {
  switch (level) {
    case "INICIACION":
      return "Iniciación";
    case "MEDIO":
      return "Medio";
    case "AVANZADO":
      return "Avanzado";
  }
}

export function formatOrgRoleLabel(role: ProOrgRole): string {
  switch (role) {
    case "ORG_OWNER":
      return "Propietario/a";
    case "ORG_MANAGER":
      return "Gestor/a";
    case "ORG_VIEWER":
      return "Solo lectura";
  }
}

export function formatEventStatusBadge(status: ProEventStatus): {
  readonly tone: StatusTone;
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

/**
 * Athlete-facing status badge parity for /pro/eventos/[eventId]?vista=vista-previa (AMB-P506-03).
 */
export function formatPreviewEventStatusBadge(status: ProEventStatus): {
  readonly tone: StatusTone;
  readonly label: string;
} {
  switch (status) {
    case "DRAFT":
      return { tone: "warning", label: "Borrador" };
    case "PUBLISHED":
      return { tone: "success", label: "Publicada" };
    case "CLOSED":
      return { tone: "disabled", label: "Inscripciones cerradas" };
    case "CANCELLED":
      return { tone: "danger", label: "Prueba cancelada" };
    case "COMPLETED":
      return { tone: "info", label: "Prueba finalizada" };
  }
}

export function resolvePreviewModalityCapacityBadgeState(
  eventStatus: ProEventStatus,
  availabilityState: ProEventModalityClient["availabilityState"],
): EventCapacityState {
  if (eventStatus === "CANCELLED") {
    return "cancelled";
  }
  if (eventStatus === "CLOSED" || eventStatus === "COMPLETED") {
    return "closed";
  }
  switch (availabilityState) {
    case "AVAILABLE":
      return "available";
    case "LAST_SPOT":
      return "last_spot";
    case "SOLD_OUT":
      return "sold_out";
  }
}

/**
 * Computes minimum starting price strictly from activePriceTier.totalCents (never falls back to priceTiers[0]).
 */
export function getPreviewStartingActivePriceCents(
  modalities: readonly ProEventModalityClient[],
): number | null {
  let minCents: number | null = null;
  for (const modality of modalities) {
    if (!modality.activePriceTier) {
      continue;
    }
    const tierTotal = modality.activePriceTier.totalCents;
    if (minCents === null || tierTotal < minCents) {
      minCents = tierTotal;
    }
  }
  return minCents;
}

export function formatPreviewPriceHeadline(startingCents: number | null): string {
  if (startingCents === null) {
    return "Sin tramo activo";
  }
  if (startingCents === 0) {
    return "Gratuita (0,00 EUR)";
  }
  return `Desde ${formatEurCents(startingCents)}`;
}

export function formatPreviewCtaBlockedCopy(status: ProEventStatus): {
  readonly tone: "warning" | "danger" | "info";
  readonly title: string;
  readonly description: string;
} {
  switch (status) {
    case "DRAFT":
      return {
        tone: "warning",
        title: "Borrador no publicado",
        description:
          "Este evento sigue en borrador y todavía no es visible ni admite inscripciones públicas.",
      };
    case "CLOSED":
      return {
        tone: "warning",
        title: "Inscripciones cerradas",
        description:
          "La organización ha cerrado el periodo de inscripciones para este reto. La ficha sigue visible solo para consulta.",
      };
    case "CANCELLED":
      return {
        tone: "danger",
        title: "Prueba cancelada",
        description:
          "Este reto ha sido cancelado por la organización y no admite nuevas inscripciones.",
      };
    case "COMPLETED":
      return {
        tone: "info",
        title: "Prueba finalizada",
        description: "Esta prueba ya se ha celebrado y no admite nuevas inscripciones.",
      };
    case "PUBLISHED":
      return {
        tone: "info",
        title: "Inscripción deshabilitada en vista previa",
        description:
          "En la ficha pública el deportista podrá iniciar su inscripción si hay plazas y plazo vigentes; en vista previa permanece bloqueada.",
      };
  }
}

export interface SafePreviewMediaItem {
  readonly id: string;
  readonly src: string;
  readonly alt: string;
  readonly widthPx: number;
  readonly heightPx: number;
}

/**
 * Returns same-origin-verified event media ordered strictly by sortOrder respecting decorative alt semantics.
 */
export function resolveSortedSafePreviewMediaList(
  media: readonly ProEventMediaClient[],
): readonly SafePreviewMediaItem[] {
  const ordered = [...media].sort((a, b) => a.sortOrder - b.sortOrder);
  const safeItems: SafePreviewMediaItem[] = [];
  for (const item of ordered) {
    const src = resolveSafeMediaSrc(item.storagePath);
    if (!src) {
      continue;
    }
    safeItems.push({
      id: item.id,
      src,
      alt: item.isDecorative ? "" : item.altText,
      widthPx: item.widthPx,
      heightPx: item.heightPx,
    });
  }
  return safeItems;
}

/**
 * Mirrors server CancelEventRequestSchema: trimmed 5..500 chars with no '<', '>' or ASCII control chars.
 */
export function validateCancelReasonClient(raw: string): string | null {
  const trimmed = raw.trim();
  if (trimmed.length < 5 || trimmed.length > 500) {
    return "Indica un motivo explícito de cancelación de entre 5 y 500 caracteres.";
  }
  for (let i = 0; i < trimmed.length; i += 1) {
    const code = trimmed.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f || code === 0x3c || code === 0x3e) {
      return "El motivo no puede contener etiquetas (< o >), saltos de línea ni caracteres de control.";
    }
  }
  return null;
}

export function formatChecklistSectionLabel(section: string): string {
  switch (section) {
    case "general":
      return "Datos generales";
    case "fechas":
      return "Fechas y cierre";
    case "reglamento":
      return "Reglamento y cancelación";
    case "contacto":
      return "Contacto público";
    case "modalidades":
      return "Modalidades";
    case "tarifas":
      return "Tarifas EUR";
    case "medios":
      return "Imágenes";
    default:
      return section;
  }
}

export function resolveChecklistSectionHref(eventId: string, section: string): string {
  if (section === "modalidades" || section === "tarifas") {
    return buildProEventDetailHref(eventId, "modalidades");
  }
  return buildProEventDetailHref(eventId, "edicion");
}

export function resolveSafeMediaSrc(storagePath: string | null | undefined): string | undefined {
  if (!storagePath) {
    return undefined;
  }
  const trimmed = storagePath.trim();
  if (
    !trimmed.startsWith("/") ||
    trimmed.startsWith("//") ||
    trimmed.includes("..") ||
    trimmed.includes("\\")
  ) {
    return undefined;
  }
  return trimmed;
}

export function slugifyEventTitle(title: string): string {
  return title
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 100)
    .replace(/-+$/g, "");
}

/**
 * Converts a decimal EUR string (supporting ',' or '.') to integer cents without floating-point arithmetic.
 */
export function parseEurToCents(raw: string): number | null {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return null;
  }
  const normalized = trimmed.replace(",", ".");
  const dotIndex = normalized.indexOf(".");
  if (dotIndex !== -1 && normalized.indexOf(".", dotIndex + 1) !== -1) {
    return null;
  }
  const wholeText = dotIndex === -1 ? normalized : normalized.slice(0, dotIndex);
  const fractionText = dotIndex === -1 ? "" : normalized.slice(dotIndex + 1);
  if (
    wholeText.length === 0 ||
    wholeText.length > 10 ||
    !STRICT_NON_NEGATIVE_INT_PATTERN.test(wholeText) ||
    (fractionText.length > 0 && !FRACTION_CENTS_PATTERN.test(fractionText))
  ) {
    return null;
  }
  const whole = Number.parseInt(wholeText, 10);
  const centsFraction =
    fractionText.length === 0
      ? 0
      : fractionText.length === 1
        ? Number.parseInt(fractionText, 10) * 10
        : Number.parseInt(fractionText, 10);
  if (!Number.isSafeInteger(whole) || !Number.isSafeInteger(centsFraction)) {
    return null;
  }
  const total = whole * 100 + centsFraction;
  if (!Number.isSafeInteger(total) || total < 0 || total > PG_INT32_MAX) {
    return null;
  }
  return total;
}

export function parseStrictPositiveIntClient(
  raw: string,
  min = 1,
  max = PG_INT32_MAX,
): number | null {
  const trimmed = raw.trim();
  if (!STRICT_NON_NEGATIVE_INT_PATTERN.test(trimmed)) {
    return null;
  }
  const parsed = Number.parseInt(trimmed, 10);
  if (!Number.isSafeInteger(parsed) || parsed < min || parsed > max) {
    return null;
  }
  return parsed;
}

function getMadridOffsetMs(utcMs: number): number {
  const parts = MADRID_PARTS_FORMATTER.formatToParts(new Date(utcMs));
  const read = (type: Intl.DateTimeFormatPartTypes): number =>
    Number(parts.find((part) => part.type === type)?.value ?? "0");
  const asUtcMs = Date.UTC(
    read("year"),
    read("month") - 1,
    read("day"),
    read("hour"),
    read("minute"),
    read("second"),
  );
  return asUtcMs - utcMs;
}

/**
 * Formats a UTC ISO timestamp as YYYY-MM-DDTHH:mm in Europe/Madrid local time for datetime-local inputs.
 */
export function utcIsoToMadridDateTimeLocal(utcIso: string): string {
  const parsed = new Date(utcIso);
  if (Number.isNaN(parsed.getTime())) {
    return "";
  }
  const parts = MADRID_PARTS_FORMATTER.formatToParts(parsed);
  const read = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((part) => part.type === type)?.value ?? "00";
  return `${read("year")}-${read("month")}-${read("day")}T${read("hour")}:${read("minute")}`;
}

/**
 * Converts a Europe/Madrid datetime-local string (YYYY-MM-DDTHH:mm) into strict ISO UTC ending with 'Z'.
 */
export function madridDateTimeLocalToUtcIso(localValue: string): string | null {
  const trimmed = localValue.trim();
  const match = DATETIME_LOCAL_PATTERN.exec(trimmed);
  if (!match) {
    return null;
  }
  const year = Number.parseInt(match[1] ?? "", 10);
  const month = Number.parseInt(match[2] ?? "", 10);
  const day = Number.parseInt(match[3] ?? "", 10);
  const hour = Number.parseInt(match[4] ?? "", 10);
  const minute = Number.parseInt(match[5] ?? "", 10);

  if (
    year < 2000 ||
    year > 2100 ||
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31 ||
    hour < 0 ||
    hour > 23 ||
    minute < 0 ||
    minute > 59
  ) {
    return null;
  }

  const checkDate = new Date(Date.UTC(year, month - 1, day, hour, minute, 0));
  if (
    checkDate.getUTCFullYear() !== year ||
    checkDate.getUTCMonth() !== month - 1 ||
    checkDate.getUTCDate() !== day
  ) {
    return null;
  }

  const nominalUtcMs = checkDate.getTime();
  const firstOffsetMs = getMadridOffsetMs(nominalUtcMs);
  const candidateMs = nominalUtcMs - firstOffsetMs;
  const refinedOffsetMs = getMadridOffsetMs(candidateMs);
  const resolved = new Date(nominalUtcMs - refinedOffsetMs);
  const roundTripped = utcIsoToMadridDateTimeLocal(resolved.toISOString());
  if (roundTripped !== trimmed) {
    return null;
  }
  return `${resolved.toISOString().slice(0, 19)}Z`;
}
