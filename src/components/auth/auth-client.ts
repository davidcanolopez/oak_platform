import { validateSafeInternalReturnTo } from "@/modules/identity/domain/return-to";

export const PRIVACY_CONSENT_VERSION = "v1.0-synthetic";

export const NEUTRAL_REGISTER_NOTICE_ES =
  "Si el correo cumple los requisitos, recibirás un enlace para verificar y activar tu cuenta en unos minutos.";

export const NEUTRAL_RECOVER_NOTICE_ES =
  "Si el correo está registrado, recibirás instrucciones en unos minutos.";

export const INVALID_CREDENTIALS_FALLBACK_ES =
  "El correo o la contraseña no son válidos, o la cuenta todavía no ha sido verificada.";

export const NETWORK_ERROR_ES =
  "No hemos podido conectar con el servidor. Revisa tu conexión e inténtalo de nuevo.";

export const UNEXPECTED_SERVER_ERROR_ES =
  "No hemos podido completar la solicitud en este momento. Inténtalo de nuevo en unos instantes.";

const UUID_PATTERN =
  /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

export interface PendingFavouriteIntent {
  readonly type: "FAVOURITE_SAVE";
  readonly eventId: string;
}

export interface AuthFieldError {
  readonly field: string;
  readonly message: string;
}

export interface ParsedAuthError {
  readonly code: string;
  readonly title: string;
  readonly description: string;
  readonly fieldErrors: readonly AuthFieldError[];
  readonly retryAfterSeconds?: number;
}

export interface AuthNotice {
  readonly tone: "info" | "warning" | "success" | "danger";
  readonly title: string;
  readonly description: string;
}

export function sanitizeOptionalReturnTo(raw: string | undefined): string | undefined {
  if (!raw) {
    return undefined;
  }
  const result = validateSafeInternalReturnTo(raw);
  return result.valid ? result.value : undefined;
}

export function buildAuthRouteHref(
  basePath: "/entrar" | "/registro" | "/recuperar-acceso",
  safeReturnTo?: string,
): string {
  const validated = sanitizeOptionalReturnTo(safeReturnTo);
  if (!validated || basePath === "/recuperar-acceso") {
    return basePath;
  }
  return `${basePath}?returnTo=${encodeURIComponent(validated)}`;
}

export function extractPendingFavouriteIntent(
  safeReturnTo: string | undefined,
): PendingFavouriteIntent | undefined {
  const validated = sanitizeOptionalReturnTo(safeReturnTo);
  if (!validated) {
    return undefined;
  }
  const queryIndex = validated.indexOf("?");
  if (queryIndex === -1) {
    return undefined;
  }
  if (validated.slice(0, queryIndex) !== "/explorar") {
    return undefined;
  }
  const params = new URLSearchParams(validated.slice(queryIndex + 1));
  const intent = params.get("intent");
  const eventId = params.get("eventId");
  if (intent !== "fav" || !eventId || !UUID_PATTERN.test(eventId)) {
    return undefined;
  }
  return { type: "FAVOURITE_SAVE", eventId };
}

export function isValidEmailAddress(rawValue: string): boolean {
  const email = rawValue.trim();
  if (email.length < 3 || email.length > 254) {
    return false;
  }
  for (let i = 0; i < email.length; i += 1) {
    const code = email.charCodeAt(i);
    if (code <= 32 || code === 127) {
      return false;
    }
  }
  const atIndex = email.indexOf("@");
  if (atIndex <= 0 || atIndex !== email.lastIndexOf("@")) {
    return false;
  }
  const local = email.slice(0, atIndex);
  const domain = email.slice(atIndex + 1);
  if (local.length > 64 || domain.length < 3 || !domain.includes(".")) {
    return false;
  }
  const labels = domain.split(".");
  return labels.every(
    (label) => label.length > 0 && !label.startsWith("-") && !label.endsWith("-"),
  );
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
    case "messageEs":
      raw = payload.messageEs;
      break;
    case "redirectTo":
      raw = payload.redirectTo;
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

function extractFieldErrors(payload: Record<string, unknown> | null): AuthFieldError[] {
  if (!payload || !Array.isArray(payload.fieldErrors)) {
    return [];
  }
  const collected: AuthFieldError[] = [];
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

export function extractNeutralMessage(
  payload: Record<string, unknown> | null,
  fallbackEs: string,
): string {
  return readSafeString(payload, "messageEs") ?? fallbackEs;
}

export function extractSafeRedirectTo(payload: Record<string, unknown> | null): string | undefined {
  return sanitizeOptionalReturnTo(readSafeString(payload, "redirectTo"));
}

export function parseAuthApiError(
  status: number,
  payload: Record<string, unknown> | null,
  retryAfterHeader: string | null,
  defaultTitle: string,
): ParsedAuthError {
  const code = readSafeString(payload, "code") ?? "HTTP_ERROR";
  const serverMessage = readSafeString(payload, "userMessageEs");
  const correlationId = readSafeString(payload, "correlationId");
  const fieldErrors = extractFieldErrors(payload);

  if (status === 429 || code === "TOO_MANY_REQUESTS") {
    const retryAfterSeconds = parseRetryAfterSeconds(retryAfterHeader);
    const waitHint =
      retryAfterSeconds !== undefined
        ? ` Espera ${String(retryAfterSeconds)} segundos antes de volver a intentarlo.`
        : "";
    const description =
      serverMessage && retryAfterSeconds === undefined
        ? serverMessage
        : `Has realizado demasiadas solicitudes seguidas.${waitHint || " Espera unos segundos antes de volver a intentarlo."}`;
    return {
      code: "TOO_MANY_REQUESTS",
      title: "Demasiados intentos en poco tiempo",
      description,
      fieldErrors: [],
      retryAfterSeconds,
    };
  }

  if (status === 401 || code === "AUTH_INVALID_CREDENTIALS") {
    return {
      code: "AUTH_INVALID_CREDENTIALS",
      title: "No hemos podido iniciar sesión",
      description: serverMessage ?? INVALID_CREDENTIALS_FALLBACK_ES,
      fieldErrors: [],
    };
  }

  if (status === 422 || code === "VALIDATION_ERROR") {
    return {
      code: "VALIDATION_ERROR",
      title: "Revisa los datos del formulario",
      description:
        serverMessage ?? "Corrige los campos indicados antes de volver a enviar la solicitud.",
      fieldErrors,
    };
  }

  if (status === 403 || code === "FORBIDDEN") {
    return {
      code: "FORBIDDEN",
      title: "Acción no permitida",
      description:
        serverMessage ?? "No hemos podido completar la acción con el estado actual de tu sesión.",
      fieldErrors: [],
    };
  }

  const safeRef =
    status >= 500 && correlationId && UUID_PATTERN.test(correlationId)
      ? ` Referencia de soporte: ${correlationId}.`
      : "";

  return {
    code,
    title: defaultTitle,
    description: `${serverMessage ?? UNEXPECTED_SERVER_ERROR_ES}${safeRef}`,
    fieldErrors,
  };
}
