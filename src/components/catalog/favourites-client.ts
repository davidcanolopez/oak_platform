import { validateSafeInternalReturnTo } from "@/modules/identity/domain/return-to";
import { FavouriteToggleResponseSchema } from "@/shared/contracts/catalog";

export const FAVOURITES_PATH = "/mis-retos/favoritos";
export const FAVOURITES_PAGE_TITLE = "Mis retos favoritos | OAK";
export const FAVOURITES_PAGE_DESCRIPTION =
  "Consulta y gestiona tus retos guardados de trail y running en la Comunidad de Madrid.";
export const FAVOURITES_LOGIN_REQUIRED_HREF =
  "/entrar?returnTo=%2Fmis-retos%2Ffavoritos&motivo=requiere-acceso";

export const FAVOURITE_SAVED_MESSAGE_ES = "Reto guardado en tus favoritos";
export const FAVOURITE_REMOVED_MESSAGE_ES = "Reto retirado de tus favoritos";
export const FAVOURITE_ADMIN_NOTICE_ES =
  "Los favoritos personales están reservados para deportistas y organizadores.";
export const FAVOURITE_CLOSED_EVENT_NOTE_ES =
  "Este reto ya no está abierto y no admite nuevos favoritos.";
export const FAVOURITE_CLOSED_REMOVE_NOTE_ES =
  "Este reto ya no admite nuevos favoritos, pero puedes quitarlo de tu lista cuando quieras.";

const STRICT_UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SAFE_RETURN_TO_MAX_LENGTH = 512;
const MAX_SAFE_ERROR_MESSAGE_LENGTH = 300;

export interface FavouriteFeedbackNotice {
  readonly tone: "success" | "info" | "warning" | "danger";
  readonly title: string;
  readonly description?: string;
  readonly showFavouritesLink?: boolean;
}

export type FavouriteMutationResult =
  | {
      readonly ok: true;
      readonly eventId: string;
      readonly isFavourite: boolean;
    }
  | {
      readonly ok: false;
      readonly kind: "unauthorized";
    }
  | {
      readonly ok: false;
      readonly kind: "error";
      readonly status: number;
      readonly title: string;
      readonly description: string;
    };

export function isStrictUuid(value: string): boolean {
  return STRICT_UUID_PATTERN.test(value.trim());
}

export function buildFavouritesPageHref(pagina: number): string {
  return pagina > 1 ? `${FAVOURITES_PATH}?pagina=${String(pagina)}` : FAVOURITES_PATH;
}

export function buildCurrentExploreReturnPath(queryString: string): string {
  if (!queryString) {
    return "/explorar";
  }
  const candidate = `/explorar?${queryString}`;
  return candidate.length <= SAFE_RETURN_TO_MAX_LENGTH ? candidate : "/explorar";
}

export function buildSessionExpiredLoginHref(returnPath: string): string {
  const checked = validateSafeInternalReturnTo(returnPath);
  const safeTarget = checked.valid ? checked.value : "/explorar";
  return `/entrar?returnTo=${encodeURIComponent(safeTarget)}&motivo=sesion-expirada`;
}

export function readPendingFavouriteEventIdFromSearch(search: string): string | null {
  const params = new URLSearchParams(search);
  if (params.get("intent") !== "fav") {
    return null;
  }
  const rawEventId = params.get("eventId")?.trim() ?? "";
  return isStrictUuid(rawEventId) ? rawEventId.toLowerCase() : null;
}

export function hasPendingFavouriteIntentFlag(search: string): boolean {
  const params = new URLSearchParams(search);
  return params.get("intent") === "fav";
}

export function stripFavouriteIntentFromSearch(search: string): string {
  const params = new URLSearchParams(search);
  params.delete("intent");
  params.delete("eventId");
  const serialized = params.toString();
  return serialized.length > 0 ? `?${serialized}` : "";
}

/**
 * Removes intent/eventId query params from the active browser URL while preserving other filters and Next.js history state.
 */
export function replaceCurrentUrlWithoutFavouriteIntent(): void {
  if (typeof window === "undefined") {
    return;
  }
  const nextSearch = stripFavouriteIntentFromSearch(window.location.search);
  const nextUrl = `${window.location.pathname}${nextSearch}${window.location.hash}`;
  const currentUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;
  if (nextUrl !== currentUrl) {
    window.history.replaceState(window.history.state, "", nextUrl);
  }
}

function readSafeUserMessage(payload: Record<string, unknown> | null): string | undefined {
  if (!payload || typeof payload.userMessageEs !== "string") {
    return undefined;
  }
  const trimmed = payload.userMessageEs.trim();
  if (trimmed.length === 0 || trimmed.length > MAX_SAFE_ERROR_MESSAGE_LENGTH) {
    return undefined;
  }
  return trimmed;
}

function parseRetryAfterSeconds(headerValue: string | null): number | undefined {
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

async function readSafeJsonObject(response: Response): Promise<Record<string, unknown> | null> {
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

function mapFavouriteError(
  status: number,
  payload: Record<string, unknown> | null,
  retryAfterHeader: string | null,
): { readonly title: string; readonly description: string } {
  const serverMessage = readSafeUserMessage(payload);

  if (status === 403) {
    return {
      title: "Acción no permitida",
      description:
        serverMessage ??
        "Los favoritos personales no están disponibles para tu tipo de cuenta o sesión actual.",
    };
  }

  if (status === 404) {
    return {
      title: "No se pudo guardar el reto",
      description: serverMessage ?? FAVOURITE_CLOSED_EVENT_NOTE_ES,
    };
  }

  if (status === 429) {
    const retryAfterSeconds = parseRetryAfterSeconds(retryAfterHeader);
    return {
      title: "Demasiados intentos en poco tiempo",
      description:
        retryAfterSeconds !== undefined
          ? `Espera ${String(retryAfterSeconds)} segundos antes de volver a actualizar tus favoritos.`
          : (serverMessage ?? "Espera unos segundos antes de volver a actualizar tus favoritos."),
    };
  }

  return {
    title: "No hemos podido actualizar tus favoritos",
    description: serverMessage ?? "Inténtalo de nuevo en unos momentos.",
  };
}

/**
 * Executes an idempotent PUT/DELETE request against /api/v1/catalog/favourites/[eventId]
 * with same-origin credentials and strict response parsing.
 */
export async function toggleFavouriteRequest(
  eventId: string,
  nextFavourite: boolean,
  fetchImpl: typeof fetch = fetch,
): Promise<FavouriteMutationResult> {
  const normalizedId = eventId.trim().toLowerCase();
  if (!isStrictUuid(normalizedId)) {
    return {
      ok: false,
      kind: "error",
      status: 422,
      title: "No hemos podido actualizar tus favoritos",
      description: "El identificador del reto no es válido.",
    };
  }

  try {
    const response = await fetchImpl(
      `/api/v1/catalog/favourites/${encodeURIComponent(normalizedId)}`,
      {
        method: nextFavourite ? "PUT" : "DELETE",
        credentials: "same-origin",
        headers: {
          Accept: "application/json",
        },
      },
    );

    if (response.status === 401) {
      return { ok: false, kind: "unauthorized" };
    }

    const payload = await readSafeJsonObject(response);

    if (!response.ok) {
      const mapped = mapFavouriteError(
        response.status,
        payload,
        response.headers.get("Retry-After"),
      );
      return {
        ok: false,
        kind: "error",
        status: response.status,
        title: mapped.title,
        description: mapped.description,
      };
    }

    const parsed = FavouriteToggleResponseSchema.safeParse(payload);
    if (!parsed.success) {
      return {
        ok: false,
        kind: "error",
        status: response.status,
        title: "No hemos podido confirmar el cambio",
        description: "Recarga la página para comprobar el estado actualizado de tus favoritos.",
      };
    }

    return {
      ok: true,
      eventId: parsed.data.eventId,
      isFavourite: parsed.data.isFavourite,
    };
  } catch {
    return {
      ok: false,
      kind: "error",
      status: 0,
      title: "Sin conexión con el servidor",
      description:
        "No hemos podido conectar con el servidor. Revisa tu conexión e inténtalo de nuevo.",
    };
  }
}
