import {
  D1_09_DEFAULT_MESSAGE_ES,
  D1_09_MINOR_PROFILE_MESSAGE_ES,
} from "@/modules/athlete/domain/athlete-errors";
import {
  ATHLETE_DISCIPLINES,
  ATHLETE_LEVELS,
  D1_09_LOCK_STATUS,
  hasControlOrHtmlChars,
  isAtLeastAgeUtc,
  isFutureCalendarDateUtc,
  isValidIsoCalendarDate,
  MINIMUM_ADULT_AGE_YEARS,
  type AthleteDiscipline,
  type AthleteLevel,
} from "@/modules/athlete/domain/athlete-profile";
import type { ConsentPurpose } from "@/modules/athlete/domain/consent";
import type {
  AthleteProfileResponse,
  ConsentRecordDto,
  UpdateAthleteProfileRequest,
} from "@/shared/contracts/athlete";
import {
  MADRID_MUNICIPALITY_OPTIONS,
  normalizeMadridMunicipality,
} from "@/shared/contracts/madrid-municipalities";

export {
  ATHLETE_DISCIPLINES,
  ATHLETE_LEVELS,
  D1_09_DEFAULT_MESSAGE_ES,
  D1_09_LOCK_STATUS,
  D1_09_MINOR_PROFILE_MESSAGE_ES,
  MADRID_MUNICIPALITY_OPTIONS,
  MINIMUM_ADULT_AGE_YEARS,
  normalizeMadridMunicipality,
};
export type { AthleteDiscipline, AthleteLevel, ConsentPurpose };

export const PROFILE_PATH = "/perfil";
export const PROFILE_LOGIN_REQUIRED_HREF = "/entrar?returnTo=/perfil";
export const PROFILE_SESSION_EXPIRED_HREF = "/entrar?returnTo=/perfil&motivo=sesion-expirada";
export const PROFILE_PAGE_TITLE = "Perfil y privacidad | OAK";
export const PROFILE_PAGE_DESCRIPTION =
  "Gestiona tus datos reutilizables de deportista, preferencias de disciplina y nivel, historial de consentimientos y garantías de privacidad D1-09 en OAK.";

export const PROFILE_MISSING_INFO_ES =
  "Aún no has completado tu perfil de deportista. Completa tus datos para reutilizarlos en tus próximas inscripciones.";

export const PROFILE_CURRENT_CONSENT_PURPOSE: ConsentPurpose = "EVENT_COMMUNICATIONS";
export const PROFILE_CURRENT_CONSENT_VERSION = "v1.0-synthetic";

export const PROFILE_CURRENT_CONSENT_POLICY_SUMMARY_ES =
  "Resumen informativo vigente (versión v1.0-synthetic, entorno beta): si otorgas tu consentimiento, OAK podrá enviarte avisos informativos sobre pruebas de trail y running en la Comunidad de Madrid y novedades del servicio. No compartimos datos de salud ni documentos de identidad. Puedes revocar esta autorización en cualquier momento añadiendo una nueva entrada de revocación en este historial inmutable.";

export const PROFILE_GDPR_PHASE_NOTICE_ES =
  "La exportación JSON de tus datos personales y la solicitud de borrado RGPD (con reautenticación reciente en menos de 15 minutos) estarán disponibles en una fase posterior (P7-007).";

export const PROFILE_NETWORK_ERROR_ES =
  "No hemos podido conectar con el servidor. Revisa tu conexión e inténtalo de nuevo; los cambios que has escrito se conservan.";

export const PROFILE_UNEXPECTED_ERROR_ES =
  "No hemos podido guardar tus cambios en este momento. Inténtalo de nuevo en unos instantes.";

export const PROFILE_SECTIONS = ["datos", "preferencias", "privacidad"] as const;
export type ProfileSection = (typeof PROFILE_SECTIONS)[number];

export interface ProfileClientData {
  readonly fullName: string;
  readonly birthDate: string | null;
  readonly phone: string | null;
  readonly municipality: string | null;
  readonly emergencyContactName: string | null;
  readonly emergencyContactPhone: string | null;
  readonly preferredDisciplines: readonly AthleteDiscipline[];
  readonly preferredLevel: AthleteLevel | null;
  readonly d109LockStatus: typeof D1_09_LOCK_STATUS;
}

export interface ConsentClientItem {
  readonly id: string;
  readonly registrationId: string | null;
  readonly purpose: ConsentPurpose;
  readonly consentVersion: string;
  readonly granted: boolean;
  readonly actedAtUtc: string;
  readonly evidenceContext: string;
}

export interface ProfileDatosFormValues {
  readonly fullName: string;
  readonly birthDate: string;
  readonly phone: string;
  readonly municipality: string;
  readonly emergencyContactName: string;
  readonly emergencyContactPhone: string;
}

export interface ProfileDatosFieldErrors {
  fullName?: string;
  birthDate?: string;
  phone?: string;
  municipality?: string;
  emergencyContactName?: string;
  emergencyContactPhone?: string;
}

export interface ProfilePreferencesFieldErrors {
  preferredDisciplines?: string;
  preferredLevel?: string;
}

export interface ProfileNotice {
  readonly tone: "info" | "warning" | "success" | "danger";
  readonly title: string;
  readonly description: string;
}

export interface ProfileApiFieldError {
  readonly field: string;
  readonly message: string;
}

export interface ParsedProfileApiError {
  readonly code: string;
  readonly status: number;
  readonly title: string;
  readonly description: string;
  readonly fieldErrors: readonly ProfileApiFieldError[];
  readonly retryAfterSeconds?: number;
  readonly requiresLogin: boolean;
}

const UUID_PATTERN =
  /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

const MADRID_CONSENT_FORMATTER = new Intl.DateTimeFormat("es-ES", {
  timeZone: "Europe/Madrid",
  day: "2-digit",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hour12: false,
});

export function parseProfileSectionParam(rawValue: string | string[] | undefined): {
  readonly section: ProfileSection;
  readonly hadInvalidSection: boolean;
} {
  if (rawValue === undefined) {
    return { section: "datos", hadInvalidSection: false };
  }
  if (Array.isArray(rawValue)) {
    return { section: "datos", hadInvalidSection: true };
  }
  const normalized = rawValue.trim().toLowerCase();
  if (normalized.length === 0) {
    return { section: "datos", hadInvalidSection: false };
  }
  if (normalized === "datos" || normalized === "preferencias" || normalized === "privacidad") {
    return { section: normalized, hadInvalidSection: false };
  }
  return { section: "datos", hadInvalidSection: true };
}

export function buildProfileSectionHref(section: ProfileSection): string {
  return `${PROFILE_PATH}?seccion=${section}`;
}

/**
 * Projects server AthleteProfileResponse into client-safe state without userId or identity document fields.
 */
export function toProfileClientData(profile: AthleteProfileResponse): ProfileClientData {
  return {
    fullName: profile.fullName,
    birthDate: profile.birthDate,
    phone: profile.phone,
    municipality: profile.municipality ? normalizeMadridMunicipality(profile.municipality) : null,
    emergencyContactName: profile.emergencyContactName,
    emergencyContactPhone: profile.emergencyContactPhone,
    preferredDisciplines: [...profile.preferredDisciplines],
    preferredLevel: profile.preferredLevel,
    d109LockStatus: D1_09_LOCK_STATUS,
  };
}

/**
 * Projects server ConsentRecordDto into client-safe history state without userId.
 */
export function toConsentClientItem(record: ConsentRecordDto): ConsentClientItem {
  return {
    id: record.id,
    registrationId: record.registrationId,
    purpose: record.purpose,
    consentVersion: record.consentVersion,
    granted: record.granted,
    actedAtUtc: record.actedAtUtc,
    evidenceContext: record.evidenceContext,
  };
}

export function sortConsentHistoryDescending(
  items: readonly ConsentClientItem[],
): ConsentClientItem[] {
  return [...items].sort((a, b) => {
    const timeDiff = Date.parse(b.actedAtUtc) - Date.parse(a.actedAtUtc);
    if (!Number.isNaN(timeDiff) && timeDiff !== 0) {
      return timeDiff;
    }
    return b.id.localeCompare(a.id);
  });
}

export function getLatestConsentForPurpose(
  items: readonly ConsentClientItem[],
  purpose: ConsentPurpose,
): ConsentClientItem | null {
  const sorted = sortConsentHistoryDescending(items);
  return sorted.find((item) => item.purpose === purpose) ?? null;
}

export function formatConsentDateMadrid(actedAtUtc: string): string {
  const parsed = new Date(actedAtUtc);
  if (Number.isNaN(parsed.getTime())) {
    return "Fecha no disponible (Europe/Madrid)";
  }
  return `${MADRID_CONSENT_FORMATTER.format(parsed)} (Europe/Madrid)`;
}

export function formatConsentPurposeLabel(purpose: ConsentPurpose): string {
  switch (purpose) {
    case "ACCOUNT_PRIVACY_POLICY":
      return "Política de privacidad de la cuenta";
    case "EVENT_REGULATION_ACCEPTANCE":
      return "Aceptación de reglamento de prueba";
    case "EVENT_COMMUNICATIONS":
      return "Comunicaciones sobre eventos";
  }
}

export function formatDisciplineLabel(discipline: AthleteDiscipline): string {
  return discipline === "trail" ? "Trail" : "Running";
}

export function formatLevelLabel(level: AthleteLevel): string {
  switch (level) {
    case "INICIACION":
      return "Iniciación";
    case "MEDIO":
      return "Medio";
    case "AVANZADO":
      return "Avanzado";
  }
}

export function getInitialDatosFormValues(
  profile: ProfileClientData | null,
): ProfileDatosFormValues {
  return {
    fullName: profile?.fullName ?? "",
    birthDate: profile?.birthDate ?? "",
    phone: profile?.phone ?? "",
    municipality: normalizeMadridMunicipality(profile?.municipality ?? "") ?? "",
    emergencyContactName: profile?.emergencyContactName ?? "",
    emergencyContactPhone: profile?.emergencyContactPhone ?? "",
  };
}

export function validateProfileDatosClient(
  values: ProfileDatosFormValues,
  nowUtc: Date = new Date(),
): ProfileDatosFieldErrors {
  const errors: ProfileDatosFieldErrors = {};
  const fullName = values.fullName.trim();
  const birthDate = values.birthDate.trim();
  const phone = values.phone.trim();
  const municipality = values.municipality.trim();
  const emergencyName = values.emergencyContactName.trim();
  const emergencyPhone = values.emergencyContactPhone.trim();

  if (fullName.length < 2 || fullName.length > 120 || hasControlOrHtmlChars(fullName)) {
    errors.fullName = "Introduce tu nombre completo (entre 2 y 120 caracteres válidos).";
  }

  if (birthDate.length > 0) {
    if (!isValidIsoCalendarDate(birthDate)) {
      errors.birthDate = "Introduce una fecha de nacimiento válida (AAAA-MM-DD).";
    } else if (isFutureCalendarDateUtc(birthDate, nowUtc)) {
      errors.birthDate = "La fecha de nacimiento no puede ser futura.";
    } else if (!isAtLeastAgeUtc(birthDate, nowUtc, MINIMUM_ADULT_AGE_YEARS)) {
      errors.birthDate = D1_09_MINOR_PROFILE_MESSAGE_ES;
    }
  }

  if (phone.length > 0 && (phone.length < 6 || phone.length > 30 || hasControlOrHtmlChars(phone))) {
    errors.phone = "Introduce un teléfono válido de entre 6 y 30 caracteres.";
  }

  if (municipality.length > 0 && normalizeMadridMunicipality(municipality) === null) {
    errors.municipality = "Selecciona un municipio permitido de la Comunidad de Madrid.";
  }

  if (
    emergencyName.length > 0 &&
    (emergencyName.length > 120 || hasControlOrHtmlChars(emergencyName))
  ) {
    errors.emergencyContactName =
      "El nombre de contacto de emergencia admite hasta 120 caracteres válidos.";
  }

  if (
    emergencyPhone.length > 0 &&
    (emergencyPhone.length > 30 || hasControlOrHtmlChars(emergencyPhone))
  ) {
    errors.emergencyContactPhone =
      "El teléfono de contacto de emergencia admite hasta 30 caracteres válidos.";
  }

  return errors;
}

export function validateProfilePreferencesClient(
  disciplines: readonly AthleteDiscipline[],
  level: AthleteLevel | null,
): ProfilePreferencesFieldErrors {
  const errors: ProfilePreferencesFieldErrors = {};
  const uniqueDisciplines = Array.from(new Set(disciplines));
  if (uniqueDisciplines.length < 1 || uniqueDisciplines.length > 2) {
    errors.preferredDisciplines = "Selecciona entre 1 y 2 disciplinas (trail o running).";
  }
  if (level !== null && !ATHLETE_LEVELS.includes(level)) {
    errors.preferredLevel = "Selecciona un nivel orientativo válido.";
  }
  return errors;
}

/**
 * Builds strict UpdateAthleteProfileRequest payload omitting all D1-09 blocked keys.
 */
export function buildUpdateProfilePayloadFromDatos(
  values: ProfileDatosFormValues,
  existingProfile: ProfileClientData | null,
): UpdateAthleteProfileRequest {
  const trimmedMunicipality = values.municipality.trim();
  const normalizedMunicipality =
    trimmedMunicipality.length > 0 ? normalizeMadridMunicipality(trimmedMunicipality) : null;

  return {
    fullName: values.fullName.trim(),
    birthDate: values.birthDate.trim().length > 0 ? values.birthDate.trim() : null,
    phone: values.phone.trim().length > 0 ? values.phone.trim() : null,
    municipality: normalizedMunicipality,
    emergencyContactName:
      values.emergencyContactName.trim().length > 0 ? values.emergencyContactName.trim() : null,
    emergencyContactPhone:
      values.emergencyContactPhone.trim().length > 0 ? values.emergencyContactPhone.trim() : null,
    preferredDisciplines: existingProfile?.preferredDisciplines
      ? [...existingProfile.preferredDisciplines]
      : ["trail"],
    preferredLevel: existingProfile?.preferredLevel ?? null,
  };
}

export function buildUpdateProfilePayloadFromPreferences(
  existingProfile: ProfileClientData,
  preferredDisciplines: readonly AthleteDiscipline[],
  preferredLevel: AthleteLevel | null,
): UpdateAthleteProfileRequest {
  return {
    fullName: existingProfile.fullName,
    birthDate: existingProfile.birthDate,
    phone: existingProfile.phone,
    municipality: existingProfile.municipality
      ? normalizeMadridMunicipality(existingProfile.municipality)
      : null,
    emergencyContactName: existingProfile.emergencyContactName,
    emergencyContactPhone: existingProfile.emergencyContactPhone,
    preferredDisciplines: Array.from(new Set(preferredDisciplines)),
    preferredLevel,
  };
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

function readSafeString(payload: Record<string, unknown> | null, key: string): string | undefined {
  if (!payload) {
    return undefined;
  }
  let raw: unknown;
  switch (key) {
    case "code":
      raw = payload.code;
      break;
    case "userMessageEs":
      raw = payload.userMessageEs;
      break;
    case "correlationId":
      raw = payload.correlationId;
      break;
    default:
      return undefined;
  }
  if (typeof raw !== "string") {
    return undefined;
  }
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function extractFieldErrors(payload: Record<string, unknown> | null): ProfileApiFieldError[] {
  if (!payload || !Array.isArray(payload.fieldErrors)) {
    return [];
  }
  const collected: ProfileApiFieldError[] = [];
  for (const item of payload.fieldErrors) {
    if (item === null || typeof item !== "object" || Array.isArray(item)) {
      continue;
    }
    const record = item as Record<string, unknown>;
    const field = typeof record.field === "string" ? record.field.trim() : "";
    const message = typeof record.userMessageEs === "string" ? record.userMessageEs.trim() : "";
    if (field.length > 0 && message.length > 0) {
      collected.push({ field, message });
    }
  }
  return collected;
}

export function parseProfileApiError(
  status: number,
  payload: Record<string, unknown> | null,
  retryAfterHeader: string | null,
  defaultTitle: string,
): ParsedProfileApiError {
  const code = readSafeString(payload, "code") ?? "HTTP_ERROR";
  const serverMessage = readSafeString(payload, "userMessageEs");
  const correlationId = readSafeString(payload, "correlationId");
  const fieldErrors = extractFieldErrors(payload);

  if (status === 401 || code === "UNAUTHORIZED") {
    return {
      code: "UNAUTHORIZED",
      status: 401,
      title: "Tu sesión ha caducado",
      description:
        serverMessage ??
        "Vuelve a iniciar sesión para seguir gestionando tu perfil y consentimientos.",
      fieldErrors: [],
      requiresLogin: true,
    };
  }

  if (status === 429 || code === "TOO_MANY_REQUESTS") {
    const retryAfterSeconds = parseRetryAfterSeconds(retryAfterHeader);
    const waitHint =
      retryAfterSeconds !== undefined
        ? ` Espera ${String(retryAfterSeconds)} segundos antes de volver a intentarlo.`
        : " Espera unos segundos antes de volver a intentarlo.";
    return {
      code: "TOO_MANY_REQUESTS",
      status: 429,
      title: "Demasiadas solicitudes seguidas",
      description: `Has alcanzado temporalmente el límite de cambios permitidos.${waitHint}`,
      fieldErrors: [],
      retryAfterSeconds,
      requiresLogin: false,
    };
  }

  if (code === "POLICY_LOCKED_BY_D1_09") {
    return {
      code: "POLICY_LOCKED_BY_D1_09",
      status,
      title: "Restricción de privacidad vigente (D1-09)",
      description: serverMessage ?? D1_09_DEFAULT_MESSAGE_ES,
      fieldErrors,
      requiresLogin: false,
    };
  }

  if (status === 422 || code === "VALIDATION_ERROR") {
    return {
      code: "VALIDATION_ERROR",
      status: 422,
      title: "Revisa los datos del formulario",
      description:
        serverMessage ?? "Corrige los campos indicados antes de volver a guardar tus cambios.",
      fieldErrors,
      requiresLogin: false,
    };
  }

  if (status === 403 || code === "FORBIDDEN") {
    return {
      code: "FORBIDDEN",
      status: 403,
      title: "Acción no permitida",
      description:
        serverMessage ?? "Tu sesión o rol actual no permite modificar este perfil desde aquí.",
      fieldErrors: [],
      requiresLogin: false,
    };
  }

  const safeRef =
    status >= 500 && correlationId && UUID_PATTERN.test(correlationId)
      ? ` Referencia de soporte: ${correlationId}.`
      : "";

  return {
    code,
    status,
    title: defaultTitle,
    description: `${serverMessage ?? PROFILE_UNEXPECTED_ERROR_ES}${safeRef}`,
    fieldErrors,
    requiresLogin: false,
  };
}

export function isBrowserOffline(): boolean {
  return typeof navigator !== "undefined" && navigator.onLine === false;
}

export function extractProfileClientDataFromResponse(
  payload: Record<string, unknown> | null,
): ProfileClientData | null {
  if (!payload || typeof payload.fullName !== "string") {
    return null;
  }
  const rawDisciplines = Array.isArray(payload.preferredDisciplines)
    ? payload.preferredDisciplines.filter(
        (item): item is AthleteDiscipline => item === "trail" || item === "running",
      )
    : ["trail" as AthleteDiscipline];
  const preferredLevel =
    payload.preferredLevel === "INICIACION" ||
    payload.preferredLevel === "MEDIO" ||
    payload.preferredLevel === "AVANZADO"
      ? payload.preferredLevel
      : null;

  return {
    fullName: payload.fullName,
    birthDate: typeof payload.birthDate === "string" ? payload.birthDate : null,
    phone: typeof payload.phone === "string" ? payload.phone : null,
    municipality:
      typeof payload.municipality === "string"
        ? normalizeMadridMunicipality(payload.municipality)
        : null,
    emergencyContactName:
      typeof payload.emergencyContactName === "string" ? payload.emergencyContactName : null,
    emergencyContactPhone:
      typeof payload.emergencyContactPhone === "string" ? payload.emergencyContactPhone : null,
    preferredDisciplines: rawDisciplines.length > 0 ? rawDisciplines : ["trail"],
    preferredLevel,
    d109LockStatus: D1_09_LOCK_STATUS,
  };
}

export function extractConsentClientItemFromResponse(
  payload: Record<string, unknown> | null,
): ConsentClientItem | null {
  if (
    !payload ||
    typeof payload.id !== "string" ||
    typeof payload.purpose !== "string" ||
    typeof payload.consentVersion !== "string" ||
    typeof payload.granted !== "boolean" ||
    typeof payload.actedAtUtc !== "string"
  ) {
    return null;
  }
  if (
    payload.purpose !== "ACCOUNT_PRIVACY_POLICY" &&
    payload.purpose !== "EVENT_REGULATION_ACCEPTANCE" &&
    payload.purpose !== "EVENT_COMMUNICATIONS"
  ) {
    return null;
  }

  return {
    id: payload.id,
    registrationId: typeof payload.registrationId === "string" ? payload.registrationId : null,
    purpose: payload.purpose,
    consentVersion: payload.consentVersion,
    granted: payload.granted,
    actedAtUtc: payload.actedAtUtc,
    evidenceContext: typeof payload.evidenceContext === "string" ? payload.evidenceContext : "",
  };
}

export function extractConsentListFromResponse(
  payload: Record<string, unknown> | null,
): ConsentClientItem[] | null {
  if (!payload || !Array.isArray(payload.items)) {
    return null;
  }
  const items: ConsentClientItem[] = [];
  for (const entry of payload.items) {
    if (entry !== null && typeof entry === "object" && !Array.isArray(entry)) {
      const mapped = extractConsentClientItemFromResponse(entry as Record<string, unknown>);
      if (mapped) {
        items.push(mapped);
      }
    }
  }
  return sortConsentHistoryDescending(items);
}
