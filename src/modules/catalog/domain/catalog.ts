export const DISCIPLINES = ["trail", "running"] as const;
export type Discipline = (typeof DISCIPLINES)[number];

export const EVENT_STATUSES = ["DRAFT", "PUBLISHED", "CLOSED", "CANCELLED", "COMPLETED"] as const;
export type EventStatus = (typeof EVENT_STATUSES)[number];

export const PUBLIC_EVENT_DETAIL_STATUSES = [
  "PUBLISHED",
  "CLOSED",
  "CANCELLED",
  "COMPLETED",
] as const;
export type PublicEventDetailStatus = (typeof PUBLIC_EVENT_DETAIL_STATUSES)[number];

export const MODALITY_AVAILABILITY_STATES = ["AVAILABLE", "LAST_SPOT", "SOLD_OUT"] as const;
export type ModalityAvailabilityState = (typeof MODALITY_AVAILABILITY_STATES)[number];

export const REGISTRATION_BLOCKED_REASONS = [
  "EVENT_CLOSED",
  "EVENT_CANCELLED",
  "EVENT_COMPLETED",
  "REGISTRATION_DEADLINE_PASSED",
  "CAPACITY_EXHAUSTED",
] as const;
export type RegistrationBlockedReason = (typeof REGISTRATION_BLOCKED_REASONS)[number];

export const EVENT_LEVELS = ["INICIACION", "MEDIO", "AVANZADO"] as const;
export type EventLevel = (typeof EVENT_LEVELS)[number];

export const EVENT_MEDIA_MIME_TYPES = [
  "image/webp",
  "image/avif",
  "image/jpeg",
  "image/png",
] as const;
export type EventMediaMimeType = (typeof EVENT_MEDIA_MIME_TYPES)[number];

export const CATALOG_SORT_ORDERS = ["fecha_asc", "precio_asc", "distancia_asc"] as const;
export type CatalogSortOrder = (typeof CATALOG_SORT_ORDERS)[number];

export const CATALOG_DISTANCE_BUCKETS = ["hasta-10k", "10k-25k", "mas-25k"] as const;
export type CatalogDistanceBucket = (typeof CATALOG_DISTANCE_BUCKETS)[number];

export const CATALOG_ALLOWED_QUERY_PARAMS = [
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
  "pageSize",
] as const;
export type CatalogAllowedQueryParam = (typeof CATALOG_ALLOWED_QUERY_PARAMS)[number];

export const CATALOG_FAVOURITES_ALLOWED_QUERY_PARAMS = ["pagina", "pageSize"] as const;
export type CatalogFavouritesAllowedQueryParam =
  (typeof CATALOG_FAVOURITES_ALLOWED_QUERY_PARAMS)[number];

export const REGION_MADRID = "Comunidad de Madrid" as const;
export const EVENT_TIMEZONE = "Europe/Madrid" as const;
export const CURRENCY_EUR = "EUR" as const;

export const EVENT_MEDIA_MAX_BYTES = 5_242_880;
export const CATALOG_QUERY_MAX_LENGTH = 80;
export const CATALOG_MIN_DISTANCE_KM = 1;
export const CATALOG_MAX_DISTANCE_KM = 500;
export const DEFAULT_CATALOG_SORT_ORDER: CatalogSortOrder = "fecha_asc";
export const DEFAULT_CATALOG_PAGE = 1;
export const DEFAULT_CATALOG_PAGE_SIZE = 12;
export const MAX_CATALOG_PAGE_SIZE = 24;
export const MAX_CATALOG_PAGE = 1_000_000;

export const CATALOG_DATE_RANGE_INVERTED_ISSUE = "DATE_RANGE_INVERTED";
export const CATALOG_DISTANCE_RANGE_INVERTED_ISSUE = "DISTANCE_RANGE_INVERTED";

export const MADRID_MUNICIPALITIES_NORMALIZED = [
  "alcala de henares",
  "alcobendas",
  "alcorcon",
  "alpedrete",
  "aranjuez",
  "arganda del rey",
  "becerril de la sierra",
  "boadilla del monte",
  "buitrago del lozoya",
  "bustarviejo",
  "cercedilla",
  "chinchon",
  "ciempozuelos",
  "collado mediano",
  "collado villalba",
  "colmenar viejo",
  "coslada",
  "el boalo",
  "el escorial",
  "fuenlabrada",
  "galapagar",
  "getafe",
  "guadarrama",
  "hoyo de manzanares",
  "las rozas de madrid",
  "leganes",
  "los molinos",
  "lozoya",
  "madrid",
  "majadahonda",
  "manzanares el real",
  "mejorada del campo",
  "miraflores de la sierra",
  "moralzarzal",
  "mostoles",
  "navacerrada",
  "navalcarnero",
  "paracuellos de jarama",
  "parla",
  "patones",
  "pinto",
  "pozuelo de alarcon",
  "rascafria",
  "rivas-vaciamadrid",
  "san lorenzo de el escorial",
  "san martin de valdeiglesias",
  "san sebastian de los reyes",
  "soto del real",
  "torrejon de ardoz",
  "torrelodones",
  "tres cantos",
  "valdemorillo",
  "valdemoro",
  "villanueva de la canada",
  "villaviciosa de odon",
] as const;

const MADRID_MUNICIPALITIES_SET = new Set<string>(MADRID_MUNICIPALITIES_NORMALIZED);

const EVENT_LEVEL_ORDER = new Map<EventLevel, number>(
  EVENT_LEVELS.map((level, index) => [level, index]),
);

const UTC_ISO_SECONDS_REGEX = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;
const UTC_ISO_MILLIS_REGEX = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const ISO_CALENDAR_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const KEBAB_CHARSET_REGEX = /^[a-z0-9-]+$/;
const POSITIVE_INTEGER_REGEX = /^[0-9]+$/;

const MADRID_OFFSET_FORMATTER = new Intl.DateTimeFormat("en-GB", {
  timeZone: EVENT_TIMEZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

export interface CatalogAppliedFiltersState {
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
}

export interface DistanceBucketBoundsMeters {
  readonly minMeters: number;
  readonly maxMeters: number | null;
}

export interface MadridDateUpperBoundUtc {
  readonly operator: "<" | "<=";
  readonly boundUtcIso: string;
}

export interface PublicCatalogEligibilityInput {
  readonly status: EventStatus;
  readonly registrationClosesAtUtc: string;
  readonly organizationStatus: "ACTIVE" | "SUSPENDED";
}

export function normalizeCatalogText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

export function isValidMadridMunicipality(value: string): boolean {
  const normalized = normalizeCatalogText(value);
  return (
    normalized.length >= 3 && normalized.length <= 60 && MADRID_MUNICIPALITIES_SET.has(normalized)
  );
}

export function normalizeCatalogMunicipality(value: string): string | null {
  const normalized = normalizeCatalogText(value);
  if (
    normalized.length < 3 ||
    normalized.length > 60 ||
    !MADRID_MUNICIPALITIES_SET.has(normalized)
  ) {
    return null;
  }
  return normalized;
}

function hasControlOrHtmlChars(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f || code === 0x3c || code === 0x3e) {
      return true;
    }
  }
  return false;
}

export function normalizeCatalogSearchQuery(
  raw: string,
): { readonly ok: true; readonly value: string | null } | { readonly ok: false } {
  if (hasControlOrHtmlChars(raw)) {
    return { ok: false };
  }
  const normalized = raw.normalize("NFC").replace(/\s+/g, " ").trim();
  if (normalized.length === 0) {
    return { ok: true, value: null };
  }
  if (normalized.length > CATALOG_QUERY_MAX_LENGTH) {
    return { ok: false };
  }
  return { ok: true, value: normalized };
}

export function escapeSqlLikePattern(value: string): string {
  return value.replaceAll("\\", "\\\\").replaceAll("%", "\\%").replaceAll("_", "\\_");
}

export function isValidIsoCalendarDate(value: string): boolean {
  if (!ISO_CALENDAR_DATE_REGEX.test(value)) {
    return false;
  }
  const parts = value.split("-").map(Number);
  const year = parts[0];
  const month = parts[1];
  const day = parts[2];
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

function getMadridOffsetMs(utcMs: number): number {
  const parts = MADRID_OFFSET_FORMATTER.formatToParts(new Date(utcMs));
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

export function madridLocalDateStartToUtcIso(isoDate: string): string {
  if (!isValidIsoCalendarDate(isoDate)) {
    throw new RangeError(`Invalid calendar date: ${isoDate}`);
  }
  const [year, month, day] = isoDate.split("-").map(Number) as [number, number, number];
  const nominalUtcMs = Date.UTC(year, month - 1, day, 0, 0, 0);
  const firstOffsetMs = getMadridOffsetMs(nominalUtcMs);
  const candidateMs = nominalUtcMs - firstOffsetMs;
  const refinedOffsetMs = getMadridOffsetMs(candidateMs);
  return new Date(nominalUtcMs - refinedOffsetMs).toISOString();
}

export function getMadridDateUpperBoundUtc(isoDate: string): MadridDateUpperBoundUtc {
  if (!isValidIsoCalendarDate(isoDate)) {
    throw new RangeError(`Invalid calendar date: ${isoDate}`);
  }
  if (isoDate === "9999-12-31") {
    return { operator: "<=", boundUtcIso: "9999-12-31T23:59:59.999Z" };
  }
  const [year, month, day] = isoDate.split("-").map(Number) as [number, number, number];
  const nextDateIso = new Date(Date.UTC(year, month - 1, day + 1)).toISOString().slice(0, 10);
  return {
    operator: "<",
    boundUtcIso: madridLocalDateStartToUtcIso(nextDateIso),
  };
}

export function getDistanceBucketBoundsMeters(
  bucket: CatalogDistanceBucket,
): DistanceBucketBoundsMeters {
  switch (bucket) {
    case "hasta-10k":
      return { minMeters: 1, maxMeters: 10_000 };
    case "10k-25k":
      return { minMeters: 10_001, maxMeters: 25_000 };
    case "mas-25k":
      return { minMeters: 25_001, maxMeters: null };
  }
}

export function isStrictUtcTimestamp(value: string): boolean {
  if (!UTC_ISO_SECONDS_REGEX.test(value) && !UTC_ISO_MILLIS_REGEX.test(value)) {
    return false;
  }
  const parsedMs = Date.parse(value);
  if (Number.isNaN(parsedMs)) {
    return false;
  }
  return value.slice(0, 19) === new Date(parsedMs).toISOString().slice(0, 19);
}

export function isValidKebabSlug(value: string): boolean {
  return (
    value.length >= 3 &&
    value.length <= 100 &&
    KEBAB_CHARSET_REGEX.test(value) &&
    !value.startsWith("-") &&
    !value.endsWith("-") &&
    !value.includes("--")
  );
}

export function parseStrictPositiveInteger(raw: unknown): number | null {
  if (typeof raw === "number") {
    return Number.isSafeInteger(raw) && raw >= 1 ? raw : null;
  }
  if (typeof raw !== "string") {
    return null;
  }
  if (!POSITIVE_INTEGER_REGEX.test(raw)) {
    return null;
  }
  const parsed = Number(raw);
  if (!Number.isSafeInteger(parsed) || parsed < 1) {
    return null;
  }
  return parsed;
}

export function sortUniqueEventLevels(levels: readonly EventLevel[]): EventLevel[] {
  const unique = new Set<EventLevel>(levels);
  return Array.from(unique).sort(
    (left, right) => (EVENT_LEVEL_ORDER.get(left) ?? 99) - (EVENT_LEVEL_ORDER.get(right) ?? 99),
  );
}

export function computeTotalPages(totalItems: number, pageSize: number): number {
  if (totalItems <= 0 || pageSize <= 0) {
    return 0;
  }
  return Math.ceil(totalItems / pageSize);
}

export function computePaginationOffset(pagina: number, pageSize: number): number {
  return (pagina - 1) * pageSize;
}

export function isEventEligibleForPublicCatalog(
  input: PublicCatalogEligibilityInput,
  referenceNowUtc: Date,
): boolean {
  if (input.status !== "PUBLISHED" || input.organizationStatus !== "ACTIVE") {
    return false;
  }
  if (!isStrictUtcTimestamp(input.registrationClosesAtUtc)) {
    return false;
  }
  return Date.parse(input.registrationClosesAtUtc) > referenceNowUtc.getTime();
}

export function buildDefaultAppliedFilters(): CatalogAppliedFiltersState {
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
  };
}

export interface EventRegistrationAvailabilityInput {
  readonly status: PublicEventDetailStatus;
  readonly registrationClosesAtUtc: string;
  readonly modalityRemainingSpots: readonly number[];
}

export interface EventRegistrationAvailability {
  readonly canRegister: boolean;
  readonly registrationBlockedReason: RegistrationBlockedReason | null;
}

export function resolveModalityAvailabilityState(
  remainingSpots: number,
): ModalityAvailabilityState {
  if (remainingSpots <= 0) {
    return "SOLD_OUT";
  }
  if (remainingSpots === 1) {
    return "LAST_SPOT";
  }
  return "AVAILABLE";
}

export function isPriceTierActiveAt(
  tier: { readonly validFromUtc: string; readonly validUntilUtc: string },
  referenceNowUtc: Date,
): boolean {
  const nowMs = referenceNowUtc.getTime();
  return nowMs >= Date.parse(tier.validFromUtc) && nowMs <= Date.parse(tier.validUntilUtc);
}

export function evaluateEventRegistrationAvailability(
  input: EventRegistrationAvailabilityInput,
  referenceNowUtc: Date,
): EventRegistrationAvailability {
  if (input.status === "CANCELLED") {
    return { canRegister: false, registrationBlockedReason: "EVENT_CANCELLED" };
  }
  if (input.status === "COMPLETED") {
    return { canRegister: false, registrationBlockedReason: "EVENT_COMPLETED" };
  }
  if (input.status === "CLOSED") {
    return { canRegister: false, registrationBlockedReason: "EVENT_CLOSED" };
  }
  if (Date.parse(input.registrationClosesAtUtc) <= referenceNowUtc.getTime()) {
    return { canRegister: false, registrationBlockedReason: "REGISTRATION_DEADLINE_PASSED" };
  }
  if (!input.modalityRemainingSpots.some((spots) => spots > 0)) {
    return { canRegister: false, registrationBlockedReason: "CAPACITY_EXHAUSTED" };
  }
  return { canRegister: true, registrationBlockedReason: null };
}
