import type { EventCapacityState, StatusTone } from "@/components/ui/StatusBadge";
import type { SelectOption } from "@/components/ui/FormFields";
import { formatEurCents } from "@/components/ui/PriceSummary";
import {
  CATALOG_DATE_RANGE_INVERTED_ISSUE,
  CATALOG_DISTANCE_BUCKETS,
  CATALOG_DISTANCE_RANGE_INVERTED_ISSUE,
  CATALOG_SORT_ORDERS,
  DEFAULT_CATALOG_PAGE,
  DEFAULT_CATALOG_PAGE_SIZE,
  DEFAULT_CATALOG_SORT_ORDER,
  DISCIPLINES,
  EVENT_LEVELS,
  MADRID_MUNICIPALITIES_NORMALIZED,
  type CatalogDistanceBucket,
  type CatalogSortOrder,
  type Discipline,
  type EventLevel,
  type ModalityAvailabilityState,
  type PublicEventDetailStatus,
  type RegistrationBlockedReason,
} from "@/modules/catalog/domain/catalog";
import {
  PublicCatalogSearchQuerySchema,
  type EventMediaDto,
  type PublicCatalogSearchQuery,
  type PublicModalityDto,
} from "@/shared/contracts/catalog";

export const HOME_EDITORIAL_PAGE_SIZE = 6;
export const HOME_PAGE_TITLE = "Inicio — Retos de trail y running en Madrid | OAK";
export const HOME_PAGE_DESCRIPTION =
  "Descubre retos de trail y running abiertos en la Comunidad de Madrid. Consulta fechas en Europe/Madrid, distancias, plazas disponibles e importe total en euros.";
export const HOME_MASTER_PROMISE = "Your next challenge starts here.";
export const HOME_BRAND_SIGNATURE = "Overcome. Achieve. Keep going.";
export const HOME_LOGIN_HREF = "/entrar?returnTo=%2F";
export const HOME_REGISTER_HREF = "/registro";

export const EXPLORAR_PAGE_SIZE = DEFAULT_CATALOG_PAGE_SIZE;
export const EXPLORAR_PAGE_TITLE = "Explorar retos en la Comunidad de Madrid | OAK";
export const EXPLORAR_PAGE_DESCRIPTION =
  "Filtra y ordena retos de trail y running con inscripciones abiertas en la Comunidad de Madrid por municipio, fecha, distancia y nivel. Horarios en Europe/Madrid e importes en EUR.";
export const EXPLORAR_LOGIN_HREF = "/entrar?returnTo=%2Fexplorar";

const SAFE_RETURN_TO_MAX_LENGTH = 512;

export const EXPLORAR_FILTER_PARAM_KEYS = [
  "q",
  "disciplina",
  "municipio",
  "fechaDesde",
  "fechaHasta",
  "distancia",
  "distMinKm",
  "distMaxKm",
  "nivel",
  "orden",
  "pagina",
] as const;

export type ExplorarFilterParamKey = (typeof EXPLORAR_FILTER_PARAM_KEYS)[number];

export interface DisciplineQuickLink {
  readonly discipline: Discipline;
  readonly label: string;
  readonly href: string;
  readonly icon: "meta-route" | "nav-trajectory";
}

export const HOME_DISCIPLINE_QUICK_LINKS: readonly DisciplineQuickLink[] = [
  {
    discipline: "trail",
    label: "Trail",
    href: "/explorar?disciplina=trail",
    icon: "meta-route",
  },
  {
    discipline: "running",
    label: "Running",
    href: "/explorar?disciplina=running",
    icon: "nav-trajectory",
  },
];

const MADRID_DATE_FORMATTER = new Intl.DateTimeFormat("es-ES", {
  timeZone: "Europe/Madrid",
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

const LEVEL_LABELS: Readonly<Record<EventLevel, string>> = {
  INICIACION: "Iniciación",
  MEDIO: "Medio",
  AVANZADO: "Avanzado",
};

const DISCIPLINE_LABELS: Readonly<Record<Discipline, string>> = {
  trail: "Trail",
  running: "Running",
};

const MUNICIPALITY_DISPLAY_MAP: ReadonlyMap<string, string> = new Map<string, string>([
  ["alcala de henares", "Alcalá de Henares"],
  ["alcobendas", "Alcobendas"],
  ["alcorcon", "Alcorcón"],
  ["alpedrete", "Alpedrete"],
  ["aranjuez", "Aranjuez"],
  ["arganda del rey", "Arganda del Rey"],
  ["becerril de la sierra", "Becerril de la Sierra"],
  ["boadilla del monte", "Boadilla del Monte"],
  ["buitrago del lozoya", "Buitrago del Lozoya"],
  ["bustarviejo", "Bustarviejo"],
  ["cercedilla", "Cercedilla"],
  ["chinchon", "Chinchón"],
  ["ciempozuelos", "Ciempozuelos"],
  ["collado mediano", "Collado Mediano"],
  ["collado villalba", "Collado Villalba"],
  ["colmenar viejo", "Colmenar Viejo"],
  ["coslada", "Coslada"],
  ["el boalo", "El Boalo"],
  ["el escorial", "El Escorial"],
  ["fuenlabrada", "Fuenlabrada"],
  ["galapagar", "Galapagar"],
  ["getafe", "Getafe"],
  ["guadarrama", "Guadarrama"],
  ["hoyo de manzanares", "Hoyo de Manzanares"],
  ["las rozas de madrid", "Las Rozas de Madrid"],
  ["leganes", "Leganés"],
  ["los molinos", "Los Molinos"],
  ["lozoya", "Lozoya"],
  ["madrid", "Madrid"],
  ["majadahonda", "Majadahonda"],
  ["manzanares el real", "Manzanares el Real"],
  ["mejorada del campo", "Mejorada del Campo"],
  ["miraflores de la sierra", "Miraflores de la Sierra"],
  ["moralzarzal", "Moralzarzal"],
  ["mostoles", "Móstoles"],
  ["navacerrada", "Navacerrada"],
  ["navalcarnero", "Navalcarnero"],
  ["paracuellos de jarama", "Paracuellos de Jarama"],
  ["parla", "Parla"],
  ["patones", "Patones"],
  ["pinto", "Pinto"],
  ["pozuelo de alarcon", "Pozuelo de Alarcón"],
  ["rascafria", "Rascafría"],
  ["rivas-vaciamadrid", "Rivas-Vaciamadrid"],
  ["san lorenzo de el escorial", "San Lorenzo de El Escorial"],
  ["san martin de valdeiglesias", "San Martín de Valdeiglesias"],
  ["san sebastian de los reyes", "San Sebastián de los Reyes"],
  ["soto del real", "Soto del Real"],
  ["torrejon de ardoz", "Torrejón de Ardoz"],
  ["torrelodones", "Torrelodones"],
  ["tres cantos", "Tres Cantos"],
  ["valdemorillo", "Valdemorillo"],
  ["valdemoro", "Valdemoro"],
  ["villanueva de la canada", "Villanueva de la Cañada"],
  ["villaviciosa de odon", "Villaviciosa de Odón"],
]);

/**
 * Formats a UTC ISO timestamp explicitly in Europe/Madrid local time for Spanish UI cards.
 */
export function formatEventDateMadrid(startsAtUtc: string): string {
  const parsed = new Date(startsAtUtc);
  if (Number.isNaN(parsed.getTime())) {
    return "Fecha por confirmar (Europe/Madrid)";
  }
  return `${MADRID_DATE_FORMATTER.format(parsed)} (Europe/Madrid)`;
}

/**
 * Formats integer meter distances into a concise Spanish kilometer value or range.
 */
export function formatDistanceRangeLabel(minMeters: number, maxMeters: number): string {
  const safeMinKm = Math.max(0, minMeters) / 1000;
  const safeMaxKm = Math.max(safeMinKm, Math.max(0, maxMeters) / 1000);
  const minText = DISTANCE_KM_FORMATTER.format(safeMinKm);
  if (Math.abs(safeMaxKm - safeMinKm) < 0.05) {
    return `${minText} km`;
  }
  const maxText = DISTANCE_KM_FORMATTER.format(safeMaxKm);
  return `${minText}–${maxText} km`;
}

export function formatDisciplineLabel(discipline: Discipline): string {
  return discipline === "trail" ? DISCIPLINE_LABELS.trail : DISCIPLINE_LABELS.running;
}

export function formatLevelLabel(level: EventLevel): string {
  switch (level) {
    case "INICIACION":
      return LEVEL_LABELS.INICIACION;
    case "MEDIO":
      return LEVEL_LABELS.MEDIO;
    case "AVANZADO":
      return LEVEL_LABELS.AVANZADO;
  }
}

export function formatLevelsLabel(levels: readonly EventLevel[]): string {
  if (levels.length === 0) {
    return "Por definir";
  }
  return levels.map(formatLevelLabel).join(" / ");
}

export function formatDistanceBucketLabel(bucket: CatalogDistanceBucket): string {
  switch (bucket) {
    case "hasta-10k":
      return "Hasta 10 km";
    case "10k-25k":
      return "10–25 km";
    case "mas-25k":
      return "Más de 25 km";
  }
}

export function formatSortOrderLabel(order: CatalogSortOrder): string {
  switch (order) {
    case "fecha_asc":
      return "Fecha más próxima";
    case "precio_asc":
      return "Precio más bajo";
    case "distancia_asc":
      return "Menor distancia";
  }
}

export function formatMunicipalityLabel(normalized: string): string {
  return MUNICIPALITY_DISPLAY_MAP.get(normalized) ?? normalized;
}

export const EXPLORAR_DISCIPLINE_OPTIONS: readonly SelectOption[] = DISCIPLINES.map(
  (discipline) => ({
    value: discipline,
    label: formatDisciplineLabel(discipline),
  }),
);

export const EXPLORAR_MUNICIPALITY_OPTIONS: readonly SelectOption[] =
  MADRID_MUNICIPALITIES_NORMALIZED.map((municipality) => ({
    value: municipality,
    label: formatMunicipalityLabel(municipality),
  }));

export const EXPLORAR_DISTANCE_BUCKET_OPTIONS: readonly SelectOption[] =
  CATALOG_DISTANCE_BUCKETS.map((bucket) => ({
    value: bucket,
    label: formatDistanceBucketLabel(bucket),
  }));

export const EXPLORAR_LEVEL_OPTIONS: readonly SelectOption[] = EVENT_LEVELS.map((level) => ({
  value: level,
  label: formatLevelLabel(level),
}));

export const EXPLORAR_SORT_OPTIONS: readonly SelectOption[] = CATALOG_SORT_ORDERS.map((order) => ({
  value: order,
  label: formatSortOrderLabel(order),
}));

export function deriveCapacityState(totalRemainingSpots: number): EventCapacityState {
  if (totalRemainingSpots <= 0) {
    return "sold_out";
  }
  if (totalRemainingSpots === 1) {
    return "last_spot";
  }
  return "available";
}

/**
 * Returns a local same-origin image path only if it is safe for next/image rendering; otherwise undefined for SVG fallback.
 */
export function resolveSafeEventImageSrc(
  storagePath: string | null | undefined,
): string | undefined {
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

export function buildFavouriteAuthReturnHref(
  eventId: string,
  currentExploreQuery?: string,
): string {
  const params = new URLSearchParams(currentExploreQuery);
  params.set("intent", "fav");
  params.set("eventId", eventId);
  const candidate = `/explorar?${params.toString()}`;
  const target =
    candidate.length <= SAFE_RETURN_TO_MAX_LENGTH
      ? candidate
      : `/explorar?intent=fav&eventId=${encodeURIComponent(eventId)}`;
  return `/entrar?returnTo=${encodeURIComponent(target)}`;
}

export function buildExploreLoginHref(currentExploreQuery?: string): string {
  if (!currentExploreQuery) {
    return EXPLORAR_LOGIN_HREF;
  }
  const candidate = `/explorar?${currentExploreQuery}`;
  if (candidate.length > SAFE_RETURN_TO_MAX_LENGTH) {
    return EXPLORAR_LOGIN_HREF;
  }
  return `/entrar?returnTo=${encodeURIComponent(candidate)}`;
}

export type ExplorarRawSearchParams = Readonly<Record<string, string | string[] | undefined>>;

export interface ExplorarFiltersState {
  readonly q: string | null;
  readonly disciplina: Discipline | null;
  readonly municipio: string | null;
  readonly fechaDesde: string | null;
  readonly fechaHasta: string | null;
  readonly distancia: CatalogDistanceBucket | null;
  readonly distMinKm: number | null;
  readonly distMaxKm: number | null;
  readonly nivel: EventLevel | null;
  readonly orden: CatalogSortOrder;
  readonly pagina: number;
}

export interface ExplorarParsedQuery {
  readonly query: PublicCatalogSearchQuery;
  readonly filters: ExplorarFiltersState;
  readonly warningMessages: readonly string[];
  readonly hadInvalidFilters: boolean;
}

export interface ExplorarActiveFilterChip {
  readonly id: Exclude<ExplorarFilterParamKey, "orden" | "pagina">;
  readonly category: string;
  readonly valueLabel: string;
  readonly removeHref: string;
}

const PARAM_LABELS_MAP: ReadonlyMap<ExplorarFilterParamKey, string> = new Map<
  ExplorarFilterParamKey,
  string
>([
  ["q", "Búsqueda"],
  ["disciplina", "Disciplina"],
  ["municipio", "Municipio"],
  ["fechaDesde", "Fecha desde"],
  ["fechaHasta", "Fecha hasta"],
  ["distancia", "Rango de distancia"],
  ["distMinKm", "Distancia mínima"],
  ["distMaxKm", "Distancia máxima"],
  ["nivel", "Nivel"],
  ["orden", "Ordenación"],
  ["pagina", "Página"],
]);

function readRawParam(
  raw: ExplorarRawSearchParams,
  key: ExplorarFilterParamKey,
): string | string[] | undefined {
  switch (key) {
    case "q":
      return raw.q;
    case "disciplina":
      return raw.disciplina;
    case "municipio":
      return raw.municipio;
    case "fechaDesde":
      return raw.fechaDesde;
    case "fechaHasta":
      return raw.fechaHasta;
    case "distancia":
      return raw.distancia;
    case "distMinKm":
      return raw.distMinKm;
    case "distMaxKm":
      return raw.distMaxKm;
    case "nivel":
      return raw.nivel;
    case "orden":
      return raw.orden;
    case "pagina":
      return raw.pagina;
  }
}

function buildDefaultExplorarFilters(): ExplorarFiltersState {
  return {
    q: null,
    disciplina: null,
    municipio: null,
    fechaDesde: null,
    fechaHasta: null,
    distancia: null,
    distMinKm: null,
    distMaxKm: null,
    nivel: null,
    orden: DEFAULT_CATALOG_SORT_ORDER,
    pagina: DEFAULT_CATALOG_PAGE,
  };
}

function isExplorarFilterParamKey(value: string): value is ExplorarFilterParamKey {
  return (EXPLORAR_FILTER_PARAM_KEYS as readonly string[]).includes(value);
}

/**
 * Safely parses and sanitizes Next.js /explorar searchParams against PublicCatalogSearchQuerySchema,
 * ignoring unknown params and degrading invalid/contradictory filters with accessible Spanish notices.
 */
export function parseExplorarSearchParams(raw: ExplorarRawSearchParams): ExplorarParsedQuery {
  const candidate = new Map<string, string>();
  const resetLabels: string[] = [];
  const warningMessages: string[] = [];

  for (const key of EXPLORAR_FILTER_PARAM_KEYS) {
    const rawValue = readRawParam(raw, key);
    if (rawValue === undefined) {
      continue;
    }
    if (Array.isArray(rawValue)) {
      resetLabels.push(PARAM_LABELS_MAP.get(key) ?? key);
      continue;
    }
    const trimmed = rawValue.trim();
    if (trimmed.length === 0) {
      continue;
    }
    candidate.set(key, key === "q" ? rawValue : trimmed);
  }

  candidate.set("pageSize", String(EXPLORAR_PAGE_SIZE));

  const firstAttempt = PublicCatalogSearchQuerySchema.safeParse(Object.fromEntries(candidate));
  let resolvedQuery: PublicCatalogSearchQuery;

  if (firstAttempt.success) {
    resolvedQuery = firstAttempt.data;
  } else {
    for (const issue of firstAttempt.error.issues) {
      const field = issue.path.at(0);
      if (typeof field !== "string" || !isExplorarFilterParamKey(field)) {
        continue;
      }
      if (field === "fechaHasta" && issue.message === CATALOG_DATE_RANGE_INVERTED_ISSUE) {
        candidate.delete("fechaDesde");
        candidate.delete("fechaHasta");
        warningMessages.push(
          "El rango de fechas era contradictorio (la fecha inicial era posterior a la final) y se ha restablecido.",
        );
        continue;
      }
      if (field === "distMaxKm" && issue.message === CATALOG_DISTANCE_RANGE_INVERTED_ISSUE) {
        candidate.delete("distMinKm");
        candidate.delete("distMaxKm");
        warningMessages.push(
          "El rango de distancia era contradictorio (la mínima superaba la máxima) y se ha restablecido.",
        );
        continue;
      }
      candidate.delete(field);
      const label = PARAM_LABELS_MAP.get(field) ?? field;
      if (!resetLabels.includes(label)) {
        resetLabels.push(label);
      }
    }

    const secondAttempt = PublicCatalogSearchQuerySchema.safeParse(Object.fromEntries(candidate));
    if (secondAttempt.success) {
      resolvedQuery = secondAttempt.data;
    } else {
      const defaults = buildDefaultExplorarFilters();
      resolvedQuery = PublicCatalogSearchQuerySchema.parse({
        orden: defaults.orden,
        pagina: defaults.pagina,
        pageSize: EXPLORAR_PAGE_SIZE,
      });
    }
  }

  if (resetLabels.length > 0) {
    warningMessages.unshift(
      `Se han restablecido filtros no válidos en la dirección: ${resetLabels.join(", ")}.`,
    );
  }

  const filters: ExplorarFiltersState = {
    q: resolvedQuery.q,
    disciplina: resolvedQuery.disciplina,
    municipio: resolvedQuery.municipio,
    fechaDesde: resolvedQuery.fechaDesde,
    fechaHasta: resolvedQuery.fechaHasta,
    distancia: resolvedQuery.distancia,
    distMinKm: resolvedQuery.distMinKm,
    distMaxKm: resolvedQuery.distMaxKm,
    nivel: resolvedQuery.nivel,
    orden: resolvedQuery.orden,
    pagina: resolvedQuery.pagina,
  };

  return {
    query: resolvedQuery,
    filters,
    warningMessages,
    hadInvalidFilters: warningMessages.length > 0,
  };
}

export interface RawCatalogSearchInput {
  readonly q?: string;
  readonly disciplina?: Discipline;
  readonly municipio?: string;
  readonly fechaDesde?: string;
  readonly fechaHasta?: string;
  readonly distancia?: CatalogDistanceBucket;
  readonly distMinKm?: number;
  readonly distMaxKm?: number;
  readonly nivel?: EventLevel;
  readonly orden: CatalogSortOrder;
  readonly pagina: number;
  readonly pageSize: number;
}

/**
 * Maps a parsed PublicCatalogSearchQuery back to a raw input omitting null optional filters,
 * because PublicCatalogSearchQuerySchema accepts omitted/undefined keys instead of null.
 */
export function toRawCatalogSearchInput(query: PublicCatalogSearchQuery): RawCatalogSearchInput {
  return {
    ...(query.q !== null ? { q: query.q } : {}),
    ...(query.disciplina !== null ? { disciplina: query.disciplina } : {}),
    ...(query.municipio !== null ? { municipio: query.municipio } : {}),
    ...(query.fechaDesde !== null ? { fechaDesde: query.fechaDesde } : {}),
    ...(query.fechaHasta !== null ? { fechaHasta: query.fechaHasta } : {}),
    ...(query.distancia !== null ? { distancia: query.distancia } : {}),
    ...(query.distMinKm !== null ? { distMinKm: query.distMinKm } : {}),
    ...(query.distMaxKm !== null ? { distMaxKm: query.distMaxKm } : {}),
    ...(query.nivel !== null ? { nivel: query.nivel } : {}),
    orden: query.orden,
    pagina: query.pagina,
    pageSize: query.pageSize,
  };
}

export function buildExplorarSearchParams(
  filters: ExplorarFiltersState,
  pageOverride?: number,
): URLSearchParams {
  const params = new URLSearchParams();
  if (filters.q !== null && filters.q.length > 0) {
    params.set("q", filters.q);
  }
  if (filters.disciplina !== null) {
    params.set("disciplina", filters.disciplina);
  }
  if (filters.municipio !== null) {
    params.set("municipio", filters.municipio);
  }
  if (filters.fechaDesde !== null) {
    params.set("fechaDesde", filters.fechaDesde);
  }
  if (filters.fechaHasta !== null) {
    params.set("fechaHasta", filters.fechaHasta);
  }
  if (filters.distancia !== null) {
    params.set("distancia", filters.distancia);
  }
  if (filters.distMinKm !== null) {
    params.set("distMinKm", String(filters.distMinKm));
  }
  if (filters.distMaxKm !== null) {
    params.set("distMaxKm", String(filters.distMaxKm));
  }
  if (filters.nivel !== null) {
    params.set("nivel", filters.nivel);
  }
  if (filters.orden !== DEFAULT_CATALOG_SORT_ORDER) {
    params.set("orden", filters.orden);
  }
  const targetPage = pageOverride ?? filters.pagina;
  if (targetPage > DEFAULT_CATALOG_PAGE) {
    params.set("pagina", String(targetPage));
  }
  return params;
}

export function buildExplorarQueryString(
  filters: ExplorarFiltersState,
  pageOverride?: number,
): string {
  return buildExplorarSearchParams(filters, pageOverride).toString();
}

export function buildExplorarHref(filters: ExplorarFiltersState, pageOverride?: number): string {
  const queryString = buildExplorarQueryString(filters, pageOverride);
  return queryString.length > 0 ? `/explorar?${queryString}` : "/explorar";
}

export function buildActiveFilterChips(
  filters: ExplorarFiltersState,
): readonly ExplorarActiveFilterChip[] {
  const chips: ExplorarActiveFilterChip[] = [];

  if (filters.q !== null) {
    chips.push({
      id: "q",
      category: "Búsqueda",
      valueLabel: filters.q,
      removeHref: buildExplorarHref({ ...filters, q: null }, DEFAULT_CATALOG_PAGE),
    });
  }
  if (filters.disciplina !== null) {
    chips.push({
      id: "disciplina",
      category: "Disciplina",
      valueLabel: formatDisciplineLabel(filters.disciplina),
      removeHref: buildExplorarHref({ ...filters, disciplina: null }, DEFAULT_CATALOG_PAGE),
    });
  }
  if (filters.municipio !== null) {
    chips.push({
      id: "municipio",
      category: "Municipio",
      valueLabel: formatMunicipalityLabel(filters.municipio),
      removeHref: buildExplorarHref({ ...filters, municipio: null }, DEFAULT_CATALOG_PAGE),
    });
  }
  if (filters.fechaDesde !== null) {
    chips.push({
      id: "fechaDesde",
      category: "Desde",
      valueLabel: filters.fechaDesde,
      removeHref: buildExplorarHref({ ...filters, fechaDesde: null }, DEFAULT_CATALOG_PAGE),
    });
  }
  if (filters.fechaHasta !== null) {
    chips.push({
      id: "fechaHasta",
      category: "Hasta",
      valueLabel: filters.fechaHasta,
      removeHref: buildExplorarHref({ ...filters, fechaHasta: null }, DEFAULT_CATALOG_PAGE),
    });
  }
  if (filters.distancia !== null) {
    chips.push({
      id: "distancia",
      category: "Distancia",
      valueLabel: formatDistanceBucketLabel(filters.distancia),
      removeHref: buildExplorarHref({ ...filters, distancia: null }, DEFAULT_CATALOG_PAGE),
    });
  }
  if (filters.distMinKm !== null) {
    chips.push({
      id: "distMinKm",
      category: "Mínimo",
      valueLabel: `${String(filters.distMinKm)} km`,
      removeHref: buildExplorarHref({ ...filters, distMinKm: null }, DEFAULT_CATALOG_PAGE),
    });
  }
  if (filters.distMaxKm !== null) {
    chips.push({
      id: "distMaxKm",
      category: "Máximo",
      valueLabel: `${String(filters.distMaxKm)} km`,
      removeHref: buildExplorarHref({ ...filters, distMaxKm: null }, DEFAULT_CATALOG_PAGE),
    });
  }
  if (filters.nivel !== null) {
    chips.push({
      id: "nivel",
      category: "Nivel",
      valueLabel: formatLevelLabel(filters.nivel),
      removeHref: buildExplorarHref({ ...filters, nivel: null }, DEFAULT_CATALOG_PAGE),
    });
  }

  return chips;
}

export function formatResultsCountAnnouncement(totalItems: number): string {
  if (totalItems === 0) {
    return "0 retos encontrados";
  }
  if (totalItems === 1) {
    return "1 reto encontrado";
  }
  return `${String(totalItems)} retos encontrados`;
}

export const RETO_DETAIL_FALLBACK_TITLE = "Detalle del reto | OAK";
export const RETO_DETAIL_NOT_FOUND_TITLE = "Reto no disponible | OAK";
export const RETO_DETAIL_PAGE_DESCRIPTION =
  "Consulta modalidades, tarifas totales en EUR, plazas disponibles, horarios en Europe/Madrid, reglamento y política de cancelación antes de inscribirte en OAK.";

const INTEGER_ES_FORMATTER = new Intl.NumberFormat("es-ES", {
  maximumFractionDigits: 0,
});

export interface RetoStatusBadgeDescriptor {
  readonly tone: StatusTone;
  readonly label: string;
}

export interface RetoRegistrationBlockedCopy {
  readonly tone: Exclude<StatusTone, "disabled">;
  readonly title: string;
  readonly description: string;
}

export interface SafeDetailMediaItem {
  readonly id: string;
  readonly src: string;
  readonly alt: string;
  readonly widthPx: number;
  readonly heightPx: number;
}

export function buildRetoDetailPageTitle(title: string, municipality: string): string {
  return `${title} (${municipality}) | OAK`;
}

export function buildRetoLoginHref(slug: string): string {
  return `/entrar?returnTo=${encodeURIComponent(`/retos/${slug}`)}`;
}

export const REGISTRATION_ADMIN_NOTICE_ES =
  "Las inscripciones personales están reservadas para deportistas y organizadores.";

export function buildRetoRegisterHref(eventId: string, isAuthenticated = false): string {
  const target = `/inscripciones/${encodeURIComponent(eventId)}/modalidad`;
  if (isAuthenticated) {
    return target;
  }
  return `/entrar?returnTo=${encodeURIComponent(target)}`;
}

export function buildRetoFavouriteAuthReturnHref(slug: string): string {
  return `/entrar?returnTo=${encodeURIComponent(`/retos/${slug}?intent=fav`)}`;
}

export function formatDistanceKm(distanceMeters: number): string {
  const safeKm = Math.max(0, distanceMeters) / 1000;
  return `${DISTANCE_KM_FORMATTER.format(safeKm)} km`;
}

export function formatElevationGain(elevationGainMeters: number): string {
  if (elevationGainMeters <= 0) {
    return "0 m";
  }
  return `+${INTEGER_ES_FORMATTER.format(elevationGainMeters)} m`;
}

export function formatTimeLimitMinutes(timeLimitMinutes: number): string {
  const hours = Math.floor(timeLimitMinutes / 60);
  const remainingMinutes = timeLimitMinutes % 60;
  if (hours === 0) {
    return `${String(remainingMinutes)} min`;
  }
  if (remainingMinutes === 0) {
    return `${String(hours)} h`;
  }
  return `${String(hours)} h ${String(remainingMinutes)} min`;
}

export function formatTotalPriceLabel(totalCents: number): string {
  return totalCents === 0 ? "Gratuita (0,00 EUR)" : formatEurCents(totalCents);
}

export function formatEventStatusBadge(status: PublicEventDetailStatus): RetoStatusBadgeDescriptor {
  switch (status) {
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

export function resolveModalityCapacityBadgeState(
  eventStatus: PublicEventDetailStatus,
  availabilityState: ModalityAvailabilityState,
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

export function formatRegistrationBlockedCopy(
  reason: RegistrationBlockedReason | null,
): RetoRegistrationBlockedCopy {
  switch (reason) {
    case "EVENT_CLOSED":
      return {
        tone: "warning",
        title: "Inscripciones cerradas",
        description:
          "La organización ha cerrado el periodo de inscripciones para este reto. Puedes consultar otros retos abiertos en la Comunidad de Madrid.",
      };
    case "EVENT_CANCELLED":
      return {
        tone: "danger",
        title: "Prueba cancelada",
        description:
          "Este reto ha sido cancelado por la organización y no admite nuevas inscripciones. Consulta el correo de contacto público si necesitas más información.",
      };
    case "EVENT_COMPLETED":
      return {
        tone: "info",
        title: "Prueba finalizada",
        description:
          "Esta prueba ya se ha celebrado. Explora el catálogo para descubrir próximos retos con plazas disponibles.",
      };
    case "REGISTRATION_DEADLINE_PASSED":
      return {
        tone: "warning",
        title: "Plazo de inscripción finalizado",
        description:
          "La fecha límite de inscripción en horario Europe/Madrid ya ha pasado y no es posible iniciar una nueva inscripción.",
      };
    case "CAPACITY_EXHAUSTED":
      return {
        tone: "warning",
        title: "Plazas agotadas",
        description:
          "Todas las modalidades de este reto han completado su cupo disponible en este momento.",
      };
    case null:
      return {
        tone: "warning",
        title: "Inscripción no disponible",
        description:
          "Ahora mismo no es posible iniciar una inscripción para este reto. Puedes explorar otras pruebas abiertas.",
      };
  }
}

export function getStartingActivePriceCents(
  modalities: readonly PublicModalityDto[],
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

/**
 * Returns sorted, same-origin-verified event media items respecting decorative empty alt semantics.
 */
export function resolveSafeDetailMediaList(
  media: readonly EventMediaDto[],
): readonly SafeDetailMediaItem[] {
  const ordered = [...media].sort((a, b) => a.sortOrder - b.sortOrder);
  const safeItems: SafeDetailMediaItem[] = [];
  for (const item of ordered) {
    const src = resolveSafeEventImageSrc(item.storagePath);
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
