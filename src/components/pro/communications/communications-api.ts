import {
  BriefingBatchClientSchema,
  BriefingPreviewClientSchema,
  COMMUNICATIONS_UNEXPECTED_ERROR_ES,
  isValidCommunicationsUuid,
  type BriefingBatchClient,
  type BriefingPreviewClient,
} from "./communications-format";

export interface CommunicationsApiFieldError {
  readonly field: string;
  readonly code: string;
  readonly message: string;
}

export interface ParsedCommunicationsApiError {
  readonly code: string;
  readonly status: number;
  readonly title: string;
  readonly description: string;
  readonly fieldErrors: readonly CommunicationsApiFieldError[];
  readonly retryAfterSeconds?: number;
  readonly requiresLogin: boolean;
  readonly requiresNewPreview: boolean;
}

const FIELD_META_MAP = new Map<string, { readonly id: string; readonly label: string }>([
  ["subject", { id: "briefing-subject", label: "Asunto" }],
  ["bodyText", { id: "briefing-body", label: "Mensaje en texto plano" }],
]);

export function mapCommunicationsFieldId(field: string): string {
  return FIELD_META_MAP.get(field)?.id ?? "";
}

export function mapCommunicationsFieldLabel(field: string): string {
  return FIELD_META_MAP.get(field)?.label ?? "Campo del briefing";
}

export function parseCommunicationsRetryAfterSeconds(
  headerValue: string | null,
): number | undefined {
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

export async function readCommunicationsSafeJson(
  response: Response,
): Promise<Record<string, unknown> | null> {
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

function readStringField(payload: Record<string, unknown> | null, key: string): string | undefined {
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

function extractCommunicationsFieldErrors(
  payload: Record<string, unknown> | null,
): CommunicationsApiFieldError[] {
  if (!payload || !Array.isArray(payload.fieldErrors)) {
    return [];
  }
  const result: CommunicationsApiFieldError[] = [];
  for (const item of payload.fieldErrors) {
    if (item === null || typeof item !== "object" || Array.isArray(item)) {
      continue;
    }
    const record = item as Record<string, unknown>;
    const field = typeof record.field === "string" ? record.field.trim() : "";
    const code = typeof record.code === "string" ? record.code.trim() : "INVALID_FIELD";
    const message = typeof record.userMessageEs === "string" ? record.userMessageEs.trim() : "";
    if (field.length > 0 && message.length > 0) {
      result.push({ field, code, message });
    }
  }
  return result;
}

export function parseBriefingPreviewResponse(
  payload: Record<string, unknown> | null,
): BriefingPreviewClient | null {
  if (!payload) {
    return null;
  }
  const parsed = BriefingPreviewClientSchema.safeParse(payload);
  return parsed.success ? parsed.data : null;
}

export function parseBriefingBatchStatusResponse(
  payload: Record<string, unknown> | null,
): BriefingBatchClient | null {
  if (!payload) {
    return null;
  }
  const parsed = BriefingBatchClientSchema.safeParse(payload);
  return parsed.success ? parsed.data : null;
}

export function parseCommunicationsApiError(
  status: number,
  payload: Record<string, unknown> | null,
  retryAfterHeader: string | null,
  defaultTitle: string,
): ParsedCommunicationsApiError {
  const code = readStringField(payload, "code") ?? "HTTP_ERROR";
  const serverMessage = readStringField(payload, "userMessageEs");
  const correlationId = readStringField(payload, "correlationId");
  const fieldErrors = extractCommunicationsFieldErrors(payload);

  if (status === 401 || code === "UNAUTHORIZED") {
    return {
      code: "UNAUTHORIZED",
      status: 401,
      title: "Tu sesión ha caducado",
      description:
        serverMessage ?? "Vuelve a iniciar sesión para gestionar las comunicaciones del evento.",
      fieldErrors: [],
      requiresLogin: true,
      requiresNewPreview: false,
    };
  }

  if (status === 429 || code === "TOO_MANY_REQUESTS") {
    const retryAfterSeconds = parseCommunicationsRetryAfterSeconds(retryAfterHeader);
    const waitHint =
      retryAfterSeconds !== undefined
        ? ` Espera ${String(retryAfterSeconds)} segundos antes de volver a intentarlo.`
        : " Espera unos segundos antes de volver a intentarlo.";
    return {
      code: "TOO_MANY_REQUESTS",
      status: 429,
      title: "Límite temporal alcanzado (pro-briefing-send-10per5m)",
      description: `Has superado temporalmente el límite de comunicaciones permitidas.${waitHint}`,
      fieldErrors: [],
      retryAfterSeconds,
      requiresLogin: false,
      requiresNewPreview: false,
    };
  }

  if (status === 503 || code === "SERVICE_UNAVAILABLE") {
    return {
      code: "SERVICE_UNAVAILABLE",
      status: 503,
      title: "Servicio de correo sandbox no disponible (503)",
      description:
        serverMessage ??
        "Falta la configuración de envío (RESEND_API_KEY / OAK_EMAIL_FROM) en este entorno. No se ha encolado ni enviado ningún correo.",
      fieldErrors: [],
      requiresLogin: false,
      requiresNewPreview: false,
    };
  }

  if (status === 409 || code === "CONFLICT") {
    return {
      code: code === "HTTP_ERROR" ? "CONFLICT" : code,
      status: 409,
      title: "No se pudo completar el envío por conflicto (409)",
      description:
        serverMessage ??
        "La vista previa ha caducado, el evento está en borrador o la audiencia ha cambiado. Genera una nueva vista previa antes de enviar.",
      fieldErrors: [],
      requiresLogin: false,
      requiresNewPreview: true,
    };
  }

  if (status === 422 || code === "VALIDATION_ERROR") {
    const hasSensitiveIssue = fieldErrors.some((err) => err.code === "SENSITIVE_DATA_FORBIDDEN");
    return {
      code: hasSensitiveIssue ? "SENSITIVE_DATA_FORBIDDEN" : "VALIDATION_ERROR",
      status: 422,
      title: hasSensitiveIssue
        ? "Datos sensibles detectados en el briefing"
        : "Revisa los campos del briefing",
      description:
        serverMessage ??
        (hasSensitiveIssue
          ? "Retira correos no reservados, DNI/NIE o credenciales antes de continuar."
          : "Corrige los campos marcados antes de generar la vista previa o enviar."),
      fieldErrors,
      requiresLogin: false,
      requiresNewPreview: false,
    };
  }

  if (status === 403 || code === "FORBIDDEN") {
    return {
      code: "FORBIDDEN",
      status: 403,
      title: "Acción no permitida (403)",
      description:
        serverMessage ?? "Tu rol o membresía actual no permite gestionar comunicaciones aquí.",
      fieldErrors: [],
      requiresLogin: false,
      requiresNewPreview: false,
    };
  }

  if (status === 404 || code === "NOT_FOUND") {
    return {
      code: "NOT_FOUND",
      status: 404,
      title: "Recurso no encontrado (404)",
      description:
        serverMessage ?? "No se ha encontrado el evento o lote solicitado en tu organización.",
      fieldErrors: [],
      requiresLogin: false,
      requiresNewPreview: false,
    };
  }

  const safeRef =
    status >= 500 && correlationId && isValidCommunicationsUuid(correlationId)
      ? ` Referencia de soporte: ${correlationId}.`
      : "";

  return {
    code,
    status,
    title: defaultTitle,
    description: `${serverMessage ?? COMMUNICATIONS_UNEXPECTED_ERROR_ES}${safeRef}`,
    fieldErrors,
    requiresLogin: false,
    requiresNewPreview: false,
  };
}

export function isCommunicationsBrowserOffline(): boolean {
  return typeof navigator !== "undefined" && navigator.onLine === false;
}
