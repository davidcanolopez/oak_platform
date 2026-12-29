import type { MissingChecklistItem } from "@/shared/contracts/http-errors";
import {
  EventLifecycleTransitionResponseSchema,
  type CreateEventDraftRequest,
  type EventLifecycleTransitionResponse,
  type UpdateEventDraftRequest,
} from "@/shared/contracts/organizer-ops";
import {
  isValidUuid,
  madridDateTimeLocalToUtcIso,
  normalizeMadridMunicipality,
  parseEurToCents,
  parseStrictPositiveIntClient,
  PRO_EVENT_CURRENCY,
  PRO_UNEXPECTED_ERROR_ES,
  utcIsoToMadridDateTimeLocal,
  type ProDiscipline,
  type ProEventEditorDataClient,
} from "./pro-events-format";
import type { ProCreateEventFormValues, ProEditEventFormValues } from "./pro-events-client";

export interface ProApiFieldError {
  readonly field: string;
  readonly message: string;
}

export interface ParsedProApiError {
  readonly code: string;
  readonly status: number;
  readonly title: string;
  readonly description: string;
  readonly fieldErrors: readonly ProApiFieldError[];
  readonly missingChecklistItems: readonly MissingChecklistItem[];
  readonly retryAfterSeconds?: number;
  readonly requiresLogin: boolean;
}

export function buildCreateEventDraftPayload(
  values: ProCreateEventFormValues,
): CreateEventDraftRequest {
  const municipality = normalizeMadridMunicipality(values.municipality);
  const startsAtUtc = madridDateTimeLocalToUtcIso(values.startsAtLocal);
  const registrationClosesAtUtc = madridDateTimeLocalToUtcIso(values.registrationClosesAtLocal);
  if (!municipality || !startsAtUtc || !registrationClosesAtUtc) {
    throw new Error("Invalid create event form values.");
  }

  const publicContactEmail = values.publicContactEmail.trim();
  const internalNotes = values.internalNotes.trim();
  const opsEmail = values.privateOpsContactEmail.trim();
  const opsPhone = values.privateOpsPhone.trim();
  const commercialNotes = values.commercialNotes.trim();
  const hasPrivateOps =
    internalNotes.length > 0 ||
    opsEmail.length > 0 ||
    opsPhone.length > 0 ||
    commercialNotes.length > 0;

  return {
    slug: values.slug.trim(),
    title: values.title.trim(),
    discipline: values.discipline,
    municipality,
    locationName: values.locationName.trim(),
    startsAtUtc,
    registrationClosesAtUtc,
    ...(values.regulationSummary.trim().length > 0
      ? { regulationSummary: values.regulationSummary }
      : {}),
    ...(values.cancellationPolicySummary.trim().length > 0
      ? { cancellationPolicySummary: values.cancellationPolicySummary }
      : {}),
    ...(publicContactEmail.length > 0 ? { publicContactEmail } : {}),
    modalities: values.modalities.map((mod) => ({
      name: mod.name.trim(),
      distanceMeters: parseStrictPositiveIntClient(mod.distanceMeters, 1) ?? 1,
      elevationGainMeters: parseStrictPositiveIntClient(mod.elevationGainMeters, 0) ?? 0,
      level: mod.level,
      timeLimitMinutes: parseStrictPositiveIntClient(mod.timeLimitMinutes, 1) ?? 1,
      capacityLimit: parseStrictPositiveIntClient(mod.capacityLimit, 1) ?? 1,
      priceTiers: mod.priceTiers.map((tier) => ({
        label: tier.label.trim(),
        amountCents: parseEurToCents(tier.amountEur) ?? 0,
        managementFeeCents: parseEurToCents(tier.managementFeeEur) ?? 0,
        currency: PRO_EVENT_CURRENCY,
        validFromUtc: madridDateTimeLocalToUtcIso(tier.validFromLocal) ?? startsAtUtc,
        validUntilUtc: madridDateTimeLocalToUtcIso(tier.validUntilLocal) ?? startsAtUtc,
        maxQuantity: parseStrictPositiveIntClient(tier.maxQuantity, 1) ?? 1,
      })),
    })),
    ...(hasPrivateOps
      ? {
          privateOps: {
            internalNotes: internalNotes.length > 0 ? values.internalNotes : null,
            privateOpsContactEmail: opsEmail.length > 0 ? opsEmail : null,
            privateOpsPhone: opsPhone.length > 0 ? opsPhone : null,
            commercialNotes: commercialNotes.length > 0 ? values.commercialNotes : null,
          },
        }
      : {}),
  };
}

/**
 * Builds PATCH payload containing ONLY changed editable fields and privateOps.
 * Never includes 'status' or 'modalities' (guarded by server P5-002 contract).
 */
export function buildUpdateEventDraftPatchPayload(
  initial: ProEventEditorDataClient,
  values: ProEditEventFormValues,
  isTerminal: boolean,
): UpdateEventDraftRequest | null {
  const payload: {
    title?: string;
    discipline?: ProDiscipline;
    municipality?: string;
    locationName?: string;
    startsAtUtc?: string;
    registrationClosesAtUtc?: string;
    regulationSummary?: string;
    cancellationPolicySummary?: string;
    publicContactEmail?: string;
    privateOps?: {
      internalNotes?: string | null;
      privateOpsContactEmail?: string | null;
      privateOpsPhone?: string | null;
      commercialNotes?: string | null;
    };
  } = {};

  if (!isTerminal) {
    const nextTitle = values.title.trim();
    if (nextTitle !== initial.title) {
      payload.title = nextTitle;
    }
    if (values.discipline !== initial.discipline) {
      payload.discipline = values.discipline;
    }
    const initialMun = normalizeMadridMunicipality(initial.municipality);
    const nextMun = normalizeMadridMunicipality(values.municipality);
    if (nextMun && nextMun !== initialMun) {
      payload.municipality = nextMun;
    }
    const nextLocation = values.locationName.trim();
    if (nextLocation !== initial.locationName) {
      payload.locationName = nextLocation;
    }
    const initialStartsLocal = utcIsoToMadridDateTimeLocal(initial.startsAtUtc);
    const initialClosesLocal = utcIsoToMadridDateTimeLocal(initial.registrationClosesAtUtc);
    const nextStartsUtc = madridDateTimeLocalToUtcIso(values.startsAtLocal);
    const nextClosesUtc = madridDateTimeLocalToUtcIso(values.registrationClosesAtLocal);
    if (
      nextStartsUtc &&
      nextClosesUtc &&
      (values.startsAtLocal !== initialStartsLocal ||
        values.registrationClosesAtLocal !== initialClosesLocal)
    ) {
      payload.startsAtUtc = nextStartsUtc;
      payload.registrationClosesAtUtc = nextClosesUtc;
    }
    if (values.regulationSummary !== (initial.regulationSummary ?? "")) {
      payload.regulationSummary = values.regulationSummary;
    }
    if (values.cancellationPolicySummary !== (initial.cancellationPolicySummary ?? "")) {
      payload.cancellationPolicySummary = values.cancellationPolicySummary;
    }
    const nextPublicEmail = values.publicContactEmail.trim();
    if (nextPublicEmail.length > 0 && nextPublicEmail !== (initial.publicContactEmail ?? "")) {
      payload.publicContactEmail = nextPublicEmail;
    }
  }

  const privateOpsPatch: {
    internalNotes?: string | null;
    privateOpsContactEmail?: string | null;
    privateOpsPhone?: string | null;
    commercialNotes?: string | null;
  } = {};

  if (values.internalNotes !== (initial.privateOps.internalNotes ?? "")) {
    privateOpsPatch.internalNotes =
      values.internalNotes.trim().length > 0 ? values.internalNotes : null;
  }

  const nextOpsEmail = values.privateOpsContactEmail.trim();
  if (nextOpsEmail !== (initial.privateOps.privateOpsContactEmail ?? "")) {
    privateOpsPatch.privateOpsContactEmail = nextOpsEmail.length > 0 ? nextOpsEmail : null;
  }

  const nextOpsPhone = values.privateOpsPhone.trim();
  if (nextOpsPhone !== (initial.privateOps.privateOpsPhone ?? "")) {
    privateOpsPatch.privateOpsPhone = nextOpsPhone.length > 0 ? nextOpsPhone : null;
  }

  if (values.commercialNotes !== (initial.privateOps.commercialNotes ?? "")) {
    privateOpsPatch.commercialNotes =
      values.commercialNotes.trim().length > 0 ? values.commercialNotes : null;
  }

  if (Object.keys(privateOpsPatch).length > 0) {
    payload.privateOps = privateOpsPatch;
  }

  return Object.keys(payload).length > 0 ? payload : null;
}

const SERVER_FIELD_META_MAP = new Map<string, { readonly id: string; readonly label: string }>([
  ["title", { id: "pro-event-title", label: "Título del evento" }],
  ["slug", { id: "pro-event-slug", label: "Identificador web (slug)" }],
  ["discipline", { id: "pro-event-discipline", label: "Disciplina" }],
  ["municipality", { id: "pro-event-municipality", label: "Municipio" }],
  ["locationName", { id: "pro-event-location", label: "Punto de salida o ubicación" }],
  ["startsAtUtc", { id: "pro-event-starts-at", label: "Fecha y hora de inicio (Europe/Madrid)" }],
  [
    "registrationClosesAtUtc",
    { id: "pro-event-closes-at", label: "Cierre de inscripciones (Europe/Madrid)" },
  ],
  ["regulationSummary", { id: "pro-event-regulation", label: "Resumen del reglamento" }],
  ["cancellationPolicySummary", { id: "pro-event-cancellation", label: "Política de cancelación" }],
  ["publicContactEmail", { id: "pro-event-public-email", label: "Correo de contacto público" }],
  [
    "privateOps.internalNotes",
    { id: "pro-event-internal-notes", label: "Notas internas privadas" },
  ],
  [
    "privateOps.privateOpsContactEmail",
    { id: "pro-event-ops-email", label: "Correo interno de operativa" },
  ],
  [
    "privateOps.privateOpsPhone",
    { id: "pro-event-ops-phone", label: "Teléfono interno de operativa" },
  ],
  [
    "privateOps.commercialNotes",
    { id: "pro-event-commercial-notes", label: "Notas comerciales privadas" },
  ],
  ["reason", { id: "pro-event-cancel-reason", label: "Motivo de cancelación" }],
]);

export function mapServerFieldLabelEs(field: string): string {
  return SERVER_FIELD_META_MAP.get(field)?.label ?? "Campo del evento";
}

export function mapServerFieldId(field: string): string {
  return SERVER_FIELD_META_MAP.get(field)?.id ?? "";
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
    case "id":
      raw = payload.id;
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

function extractFieldErrors(payload: Record<string, unknown> | null): ProApiFieldError[] {
  if (!payload || !Array.isArray(payload.fieldErrors)) {
    return [];
  }
  const collected: ProApiFieldError[] = [];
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

function extractMissingChecklistItems(
  payload: Record<string, unknown> | null,
): MissingChecklistItem[] {
  if (!payload || !Array.isArray(payload.missingChecklistItems)) {
    return [];
  }
  const collected: MissingChecklistItem[] = [];
  for (const item of payload.missingChecklistItems) {
    if (item === null || typeof item !== "object" || Array.isArray(item)) {
      continue;
    }
    const record = item as Record<string, unknown>;
    const itemKey = typeof record.itemKey === "string" ? record.itemKey.trim() : "";
    const section = typeof record.section === "string" ? record.section.trim() : "";
    const userMessageEs =
      typeof record.userMessageEs === "string" ? record.userMessageEs.trim() : "";
    if (itemKey.length > 0 && section.length > 0 && userMessageEs.length > 0) {
      collected.push({ itemKey, section, userMessageEs });
    }
  }
  return collected;
}

export function extractCreatedEventId(payload: Record<string, unknown> | null): string | null {
  const id = readSafeString(payload, "id");
  return id && isValidUuid(id) ? id.toLowerCase() : null;
}

/**
 * Validates the 200 OK lifecycle transition payload strictly against the canonical Zod contract.
 */
export function parseEventLifecycleTransitionResponse(
  payload: Record<string, unknown> | null,
): EventLifecycleTransitionResponse | null {
  if (!payload) {
    return null;
  }
  const parsed = EventLifecycleTransitionResponseSchema.safeParse(payload);
  return parsed.success ? parsed.data : null;
}

export function parseProApiError(
  status: number,
  payload: Record<string, unknown> | null,
  retryAfterHeader: string | null,
  defaultTitle: string,
): ParsedProApiError {
  const code = readSafeString(payload, "code") ?? "HTTP_ERROR";
  const serverMessage = readSafeString(payload, "userMessageEs");
  const correlationId = readSafeString(payload, "correlationId");
  const fieldErrors = extractFieldErrors(payload);
  const missingChecklistItems = extractMissingChecklistItems(payload);

  if (status === 401 || code === "UNAUTHORIZED") {
    return {
      code: "UNAUTHORIZED",
      status: 401,
      title: "Tu sesión ha caducado",
      description:
        serverMessage ?? "Vuelve a iniciar sesión para seguir gestionando tus eventos en OAK Pro.",
      fieldErrors: [],
      missingChecklistItems: [],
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
      description: `Has alcanzado temporalmente el límite de operaciones permitidas.${waitHint}`,
      fieldErrors: [],
      missingChecklistItems: [],
      retryAfterSeconds,
      requiresLogin: false,
    };
  }

  if (
    status === 422 ||
    code === "VALIDATION_ERROR" ||
    code === "EVENT_PUBLISH_CHECKLIST_INCOMPLETE" ||
    code === "EVENT_CANCEL_REASON_REQUIRED"
  ) {
    const title =
      code === "EVENT_PUBLISH_CHECKLIST_INCOMPLETE"
        ? "Faltan requisitos para publicar"
        : code === "EVENT_CANCEL_REASON_REQUIRED"
          ? "Indica el motivo de cancelación"
          : "Revisa los datos del evento";
    return {
      code,
      status: 422,
      title,
      description:
        serverMessage ?? "Corrige los campos señalados antes de volver a guardar los cambios.",
      fieldErrors,
      missingChecklistItems,
      requiresLogin: false,
    };
  }

  if (
    status === 409 ||
    code === "CONFLICT" ||
    code === "EVENT_UNPUBLISH_HAS_ACTIVE_OR_CONFIRMED_REGISTRATIONS" ||
    code === "EVENT_TERMINAL_STATE_IMMUTABLE" ||
    code === "EVENT_INVALID_STATE_TRANSITION"
  ) {
    return {
      code: code === "HTTP_ERROR" ? "CONFLICT" : code,
      status: 409,
      title: "No se pudo aplicar el cambio",
      description:
        serverMessage ??
        "El estado actual o el identificador web (slug) entran en conflicto con la operación.",
      fieldErrors,
      missingChecklistItems: [],
      requiresLogin: false,
    };
  }

  if (status === 403 || code === "FORBIDDEN") {
    return {
      code: "FORBIDDEN",
      status: 403,
      title: "Acción no permitida",
      description: serverMessage ?? "Tu rol o membresía actual no permite modificar este evento.",
      fieldErrors: [],
      missingChecklistItems: [],
      requiresLogin: false,
    };
  }

  if (status === 404 || code === "NOT_FOUND") {
    return {
      code: "NOT_FOUND",
      status: 404,
      title: "Evento no encontrado",
      description:
        serverMessage ?? "No hemos encontrado el evento solicitado en tus organizaciones activas.",
      fieldErrors: [],
      missingChecklistItems: [],
      requiresLogin: false,
    };
  }

  const safeRef =
    status >= 500 && correlationId && isValidUuid(correlationId)
      ? ` Referencia de soporte: ${correlationId}.`
      : "";

  return {
    code,
    status,
    title: defaultTitle,
    description: `${serverMessage ?? PRO_UNEXPECTED_ERROR_ES}${safeRef}`,
    fieldErrors,
    missingChecklistItems: [],
    requiresLogin: false,
  };
}

export function isBrowserOffline(): boolean {
  return typeof navigator !== "undefined" && navigator.onLine === false;
}
