export const ATHLETE_DISCIPLINES = ["trail", "running"] as const;
export type AthleteDiscipline = (typeof ATHLETE_DISCIPLINES)[number];

export const ATHLETE_LEVELS = ["INICIACION", "MEDIO", "AVANZADO"] as const;
export type AthleteLevel = (typeof ATHLETE_LEVELS)[number];

export const D1_09_LOCK_STATUS = "blocked_by_D1_09" as const;
export type D109LockStatus = typeof D1_09_LOCK_STATUS;

export const MINIMUM_ADULT_AGE_YEARS = 18;
export const DEFAULT_PREFERRED_DISCIPLINES: readonly AthleteDiscipline[] = ["trail"];

export const D1_09_BLOCKED_PROFILE_KEYS = [
  "documentType",
  "documentNumber",
  "allergies",
  "bloodGroup",
  "medicalConditions",
  "heartRate",
  "vo2max",
  "injuries",
  "document_type",
  "document_number",
  "blood_group",
  "medical_conditions",
  "heart_rate",
] as const;

export type D109BlockedProfileKey = (typeof D1_09_BLOCKED_PROFILE_KEYS)[number];

const D1_09_BLOCKED_PROFILE_KEY_SET = new Set<string>(D1_09_BLOCKED_PROFILE_KEYS);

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

const ISO_CALENDAR_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

export function normalizeAthleteText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

export function isValidMadridMunicipality(value: string): boolean {
  const normalized = normalizeAthleteText(value);
  return (
    normalized.length >= 3 && normalized.length <= 60 && MADRID_MUNICIPALITIES_SET.has(normalized)
  );
}

export function hasControlOrHtmlChars(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f || code === 0x3c || code === 0x3e) {
      return true;
    }
  }
  return false;
}

export function isPlainJsonObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function findBlockedD109Keys(rawPayload: Record<string, unknown>): string[] {
  const matched: string[] = [];
  for (const key of Object.keys(rawPayload)) {
    if (D1_09_BLOCKED_PROFILE_KEY_SET.has(key)) {
      matched.push(key);
    }
  }
  return matched;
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

export function isFutureCalendarDateUtc(isoDate: string, nowUtc: Date): boolean {
  if (!isValidIsoCalendarDate(isoDate)) {
    return false;
  }
  const todayUtcIso = nowUtc.toISOString().slice(0, 10);
  return isoDate > todayUtcIso;
}

export function isAtLeastAgeUtc(
  isoDate: string,
  nowUtc: Date,
  minimumYears: number = MINIMUM_ADULT_AGE_YEARS,
): boolean {
  if (!isValidIsoCalendarDate(isoDate)) {
    return false;
  }
  const [birthYear, birthMonth, birthDay] = isoDate.split("-").map(Number) as [
    number,
    number,
    number,
  ];
  const currentYear = nowUtc.getUTCFullYear();
  const currentMonth = nowUtc.getUTCMonth() + 1;
  const currentDay = nowUtc.getUTCDate();

  let age = currentYear - birthYear;
  if (currentMonth < birthMonth || (currentMonth === birthMonth && currentDay < birthDay)) {
    age -= 1;
  }

  return age >= minimumYears;
}

export function dedupeDisciplines(values: readonly AthleteDiscipline[]): AthleteDiscipline[] {
  const seen = new Set<AthleteDiscipline>();
  const result: AthleteDiscipline[] = [];
  for (const value of values) {
    if (!seen.has(value)) {
      seen.add(value);
      result.push(value);
    }
  }
  return result;
}

export function formatPgDateToIso(value: Date | string | null | undefined): string | null {
  if (value === null || value === undefined) {
    return null;
  }
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) {
      return null;
    }
    const year = String(value.getUTCFullYear()).padStart(4, "0");
    const month = String(value.getUTCMonth() + 1).padStart(2, "0");
    const day = String(value.getUTCDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  }
  const candidate = value.trim().slice(0, 10);
  return isValidIsoCalendarDate(candidate) ? candidate : null;
}
