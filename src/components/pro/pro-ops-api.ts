import type { ParticipantRegistrationStatus } from "@/components/ui/ParticipantTable";
import { isBrowserOffline, parseProApiError, readSafeJson } from "./pro-events-api";
import { PRO_NETWORK_ERROR_ES } from "./pro-events-format";
import { buildParticipantsCsvExportUrl, sanitizeCsvDownloadFilename } from "./pro-ops-format";

export type CsvDownloadResult =
  | {
      readonly ok: true;
      readonly filename: string;
    }
  | {
      readonly ok: false;
      readonly status: number;
      readonly code: string;
      readonly title: string;
      readonly description: string;
      readonly requiresLogin: boolean;
      readonly retryAfterSeconds?: number;
    };

export function isCsvContentType(contentTypeHeader: string | null): boolean {
  if (!contentTypeHeader) {
    return false;
  }
  const mediaType = contentTypeHeader.split(";")[0]?.trim().toLowerCase() ?? "";
  return mediaType === "text/csv";
}

function mapCsvErrorResult(
  status: number,
  payload: Record<string, unknown> | null,
  retryAfterHeader: string | null,
): Exclude<CsvDownloadResult, { readonly ok: true }> {
  const parsed = parseProApiError(
    status,
    payload,
    retryAfterHeader,
    "No hemos podido descargar el archivo CSV",
  );

  if (parsed.requiresLogin) {
    return {
      ok: false,
      status: 401,
      code: "UNAUTHORIZED",
      title: parsed.title,
      description: parsed.description,
      requiresLogin: true,
    };
  }

  if (status === 403 || parsed.code === "FORBIDDEN") {
    return {
      ok: false,
      status: 403,
      code: "FORBIDDEN",
      title: "Descarga CSV no permitida",
      description:
        "Tu rol en esta organización no permite exportar el listado de participantes en CSV.",
      requiresLogin: false,
    };
  }

  if (parsed.code === "CSV_EXPORT_LIMIT_EXCEEDED") {
    return {
      ok: false,
      status: 422,
      code: "CSV_EXPORT_LIMIT_EXCEEDED",
      title: "Límite de exportación superado",
      description: parsed.description,
      requiresLogin: false,
    };
  }

  return {
    ok: false,
    status: parsed.status,
    code: parsed.code,
    title: parsed.title,
    description: parsed.description,
    requiresLogin: false,
    retryAfterSeconds: parsed.retryAfterSeconds,
  };
}

/**
 * Downloads participants CSV via same-origin fetch, validates text/csv content-type,
 * sanitizes Content-Disposition filename and triggers Blob download with URL.revokeObjectURL.
 */
export async function downloadParticipantsCsv(input: {
  readonly eventId: string;
  readonly modalidadId?: string | null;
  readonly estado?: ParticipantRegistrationStatus | null;
  readonly fetchImpl?: typeof fetch;
}): Promise<CsvDownloadResult> {
  if (isBrowserOffline()) {
    return {
      ok: false,
      status: 0,
      code: "OFFLINE",
      title: "Sin conexión para descargar el CSV",
      description: PRO_NETWORK_ERROR_ES,
      requiresLogin: false,
    };
  }

  const url = buildParticipantsCsvExportUrl(input.eventId, {
    modalidadId: input.modalidadId,
    estado: input.estado,
  });
  const fetchFn = input.fetchImpl ?? fetch;

  let response: Response;
  try {
    response = await fetchFn(url, {
      method: "GET",
      credentials: "same-origin",
      headers: {
        Accept: "text/csv, application/json",
      },
    });
  } catch {
    return {
      ok: false,
      status: 0,
      code: "NETWORK_ERROR",
      title: "Sin conexión con el servidor",
      description: PRO_NETWORK_ERROR_ES,
      requiresLogin: false,
    };
  }

  if (!response.ok) {
    const payload = await readSafeJson(response);
    return mapCsvErrorResult(response.status, payload, response.headers.get("Retry-After"));
  }

  if (!isCsvContentType(response.headers.get("Content-Type"))) {
    return {
      ok: false,
      status: response.status,
      code: "INVALID_CONTENT_TYPE",
      title: "Formato de archivo inesperado",
      description:
        "El servidor no ha devuelto un archivo CSV válido. Inténtalo de nuevo más tarde.",
      requiresLogin: false,
    };
  }

  const filename = sanitizeCsvDownloadFilename(
    response.headers.get("Content-Disposition"),
    input.eventId,
  );

  const blob = await response.blob();
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = filename;
  anchor.hidden = true;
  document.body.appendChild(anchor);
  try {
    anchor.click();
  } finally {
    anchor.remove();
    globalThis.setTimeout(() => {
      URL.revokeObjectURL(objectUrl);
    }, 0);
  }

  return { ok: true, filename };
}
