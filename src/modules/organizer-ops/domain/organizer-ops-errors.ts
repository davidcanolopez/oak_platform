import type { EventStatus } from "@/modules/catalog/domain/catalog";
import type { MissingChecklistItem } from "@/shared/contracts/http-errors";

export interface OrganizerOpsFieldError {
  readonly field: string;
  readonly code: string;
  readonly messageKey: string;
  readonly userMessageEs: string;
}

export interface OrganizerOpsDomainErrorOptions {
  readonly code: string;
  readonly httpStatus: number;
  readonly messageKey: string;
  readonly userMessageEs: string;
  readonly fieldErrors?: readonly OrganizerOpsFieldError[];
  readonly missingChecklistItems?: readonly MissingChecklistItem[];
  readonly retryAfterSeconds?: number;
}

export class OrganizerOpsDomainError extends Error {
  readonly code: string;
  readonly httpStatus: number;
  readonly messageKey: string;
  readonly userMessageEs: string;
  readonly fieldErrors?: readonly OrganizerOpsFieldError[];
  readonly missingChecklistItems?: readonly MissingChecklistItem[];
  readonly retryAfterSeconds?: number;

  constructor(options: OrganizerOpsDomainErrorOptions) {
    super(options.userMessageEs);
    this.name = "OrganizerOpsDomainError";
    this.code = options.code;
    this.httpStatus = options.httpStatus;
    this.messageKey = options.messageKey;
    this.userMessageEs = options.userMessageEs;
    this.fieldErrors = options.fieldErrors;
    this.missingChecklistItems = options.missingChecklistItems;
    this.retryAfterSeconds = options.retryAfterSeconds;
  }
}

export function organizerOpsMalformedRequestError(): OrganizerOpsDomainError {
  return new OrganizerOpsDomainError({
    code: "MALFORMED_REQUEST",
    httpStatus: 400,
    messageKey: "oak.errors.http.badRequest",
    userMessageEs:
      "No hemos podido interpretar la solicitud enviada. Revisa los datos e inténtalo de nuevo.",
  });
}

export function organizerOpsUnsupportedMediaTypeError(): OrganizerOpsDomainError {
  return new OrganizerOpsDomainError({
    code: "UNSUPPORTED_MEDIA_TYPE",
    httpStatus: 415,
    messageKey: "oak.errors.http.unsupportedMediaType",
    userMessageEs: "El formato del contenido enviado no es compatible. Envía JSON válido.",
  });
}

export function organizerOpsValidationError(
  fieldErrors: readonly OrganizerOpsFieldError[],
  userMessageEs = "Revisa los campos marcados antes de continuar.",
): OrganizerOpsDomainError {
  return new OrganizerOpsDomainError({
    code: "VALIDATION_ERROR",
    httpStatus: 422,
    messageKey: "oak.errors.validation.failed",
    userMessageEs,
    fieldErrors,
  });
}

export function eventStatusMutationRequiresTransitionCommandError(): OrganizerOpsDomainError {
  return new OrganizerOpsDomainError({
    code: "EVENT_STATUS_MUTATION_REQUIRES_TRANSITION_COMMAND",
    httpStatus: 422,
    messageKey: "oak.errors.organizer.statusMutationForbiddenInPatch",
    userMessageEs:
      "No puedes cambiar el estado del evento desde esta edición. Usa las acciones de publicación, cierre o cancelación.",
    fieldErrors: [
      {
        field: "status",
        code: "STATUS_MUTATION_FORBIDDEN",
        messageKey: "oak.errors.fields.statusMutationForbidden",
        userMessageEs: "El campo de estado no se admite en la edición del borrador.",
      },
    ],
  });
}

export function eventSlugConflictError(): OrganizerOpsDomainError {
  return new OrganizerOpsDomainError({
    code: "CONFLICT",
    httpStatus: 409,
    messageKey: "oak.errors.organizer.eventSlugConflict",
    userMessageEs: "Ya existe un evento con ese identificador web (slug). Elige uno diferente.",
    fieldErrors: [
      {
        field: "slug",
        code: "SLUG_ALREADY_EXISTS",
        messageKey: "oak.errors.fields.slugAlreadyExists",
        userMessageEs: "Este identificador web (slug) ya está en uso.",
      },
    ],
  });
}

export function eventEditIncompatibleWithRegistrationsError(
  userMessageEs: string,
  fieldErrors?: readonly OrganizerOpsFieldError[],
): OrganizerOpsDomainError {
  return new OrganizerOpsDomainError({
    code: "EVENT_EDIT_INCOMPATIBLE_WITH_REGISTRATIONS",
    httpStatus: 409,
    messageKey: "oak.errors.organizer.eventEditIncompatibleWithRegistrations",
    userMessageEs,
    fieldErrors,
  });
}

export function eventModalityOrTierConflictError(): OrganizerOpsDomainError {
  return new OrganizerOpsDomainError({
    code: "CONFLICT",
    httpStatus: 409,
    messageKey: "oak.errors.organizer.modalityOrTierConflict",
    userMessageEs:
      "Ya existe una modalidad o un tramo de precio con el mismo nombre o etiqueta en este evento.",
  });
}

export function eventModalityNotFoundError(field: string): OrganizerOpsDomainError {
  return new OrganizerOpsDomainError({
    code: "NOT_FOUND",
    httpStatus: 404,
    messageKey: "oak.errors.organizer.modalityNotFound",
    userMessageEs: "La modalidad indicada no existe en este evento.",
    fieldErrors: [
      {
        field,
        code: "MODALITY_NOT_FOUND",
        messageKey: "oak.errors.fields.modalityNotFound",
        userMessageEs: "Indica una modalidad válida perteneciente a este evento.",
      },
    ],
  });
}

export function eventPriceTierNotFoundError(field: string): OrganizerOpsDomainError {
  return new OrganizerOpsDomainError({
    code: "NOT_FOUND",
    httpStatus: 404,
    messageKey: "oak.errors.organizer.priceTierNotFound",
    userMessageEs: "El tramo de precio indicado no existe en la modalidad seleccionada.",
    fieldErrors: [
      {
        field,
        code: "PRICE_TIER_NOT_FOUND",
        messageKey: "oak.errors.fields.priceTierNotFound",
        userMessageEs: "Indica un tramo de precio válido perteneciente a esta modalidad.",
      },
    ],
  });
}

export function eventTerminalStateEditConflictError(): OrganizerOpsDomainError {
  return new OrganizerOpsDomainError({
    code: "CONFLICT",
    httpStatus: 409,
    messageKey: "oak.errors.organizer.eventTerminalStateReadOnly",
    userMessageEs: "No se pueden modificar los datos públicos de un evento cancelado o completado.",
  });
}

export function eventNotFoundError(): OrganizerOpsDomainError {
  return new OrganizerOpsDomainError({
    code: "NOT_FOUND",
    httpStatus: 404,
    messageKey: "oak.errors.organizer.eventNotFound",
    userMessageEs: "No hemos encontrado el evento solicitado.",
  });
}

export function eventOrganizationInactiveError(): OrganizerOpsDomainError {
  return new OrganizerOpsDomainError({
    code: "FORBIDDEN",
    httpStatus: 403,
    messageKey: "oak.errors.organization.inactive",
    userMessageEs: "La organización no está activa o no permite esta operación.",
  });
}

export function eventOrganizationMissingContactEmailError(): OrganizerOpsDomainError {
  return new OrganizerOpsDomainError({
    code: "VALIDATION_ERROR",
    httpStatus: 422,
    messageKey: "oak.errors.organizer.missingPublicContactEmail",
    userMessageEs:
      "Indica un correo de contacto público válido para el evento o configúralo en la organización.",
    fieldErrors: [
      {
        field: "publicContactEmail",
        code: "REQUIRED_PUBLIC_CONTACT_EMAIL",
        messageKey: "oak.errors.fields.requiredPublicContactEmail",
        userMessageEs: "Introduce un correo de contacto público válido.",
      },
    ],
  });
}

export function organizerOpsRateLimitExceededError(
  retryAfterSeconds: number,
): OrganizerOpsDomainError {
  return new OrganizerOpsDomainError({
    code: "TOO_MANY_REQUESTS",
    httpStatus: 429,
    messageKey: "oak.errors.rateLimit.exceeded",
    userMessageEs:
      "Has realizado demasiadas solicitudes seguidas. Espera unos segundos antes de volver a intentarlo.",
    retryAfterSeconds: Math.max(1, Math.ceil(retryAfterSeconds)),
  });
}

export function eventPublishChecklistIncompleteError(
  missingChecklistItems: readonly MissingChecklistItem[],
): OrganizerOpsDomainError {
  return new OrganizerOpsDomainError({
    code: "EVENT_PUBLISH_CHECKLIST_INCOMPLETE",
    httpStatus: 422,
    messageKey: "oak.errors.organizer.publishChecklistIncomplete",
    userMessageEs: "Faltan requisitos obligatorios antes de publicar este evento.",
    missingChecklistItems: [...missingChecklistItems],
  });
}

export function eventCancelReasonRequiredError(): OrganizerOpsDomainError {
  return new OrganizerOpsDomainError({
    code: "EVENT_CANCEL_REASON_REQUIRED",
    httpStatus: 422,
    messageKey: "oak.errors.organizer.cancelReasonRequired",
    userMessageEs: "Debes indicar un motivo explícito de cancelación de entre 5 y 500 caracteres.",
    fieldErrors: [
      {
        field: "reason",
        code: "CANCEL_REASON_REQUIRED",
        messageKey: "oak.errors.fields.cancelReasonRequired",
        userMessageEs: "Indica un motivo de cancelación de entre 5 y 500 caracteres.",
      },
    ],
  });
}

export function eventUnpublishHasActiveOrConfirmedRegistrationsError(): OrganizerOpsDomainError {
  return new OrganizerOpsDomainError({
    code: "EVENT_UNPUBLISH_HAS_ACTIVE_OR_CONFIRMED_REGISTRATIONS",
    httpStatus: 409,
    messageKey: "oak.errors.organizer.unpublishHasActiveOrConfirmedRegistrations",
    userMessageEs:
      "No puedes devolver a borrador un evento con plazas reservadas o inscripciones pendientes o confirmadas.",
  });
}

export function eventTerminalStateImmutableError(): OrganizerOpsDomainError {
  return new OrganizerOpsDomainError({
    code: "EVENT_TERMINAL_STATE_IMMUTABLE",
    httpStatus: 409,
    messageKey: "oak.errors.organizer.eventTerminalStateImmutable",
    userMessageEs: "No se puede cambiar el estado de un evento cancelado o completado.",
  });
}

export function eventInvalidStateTransitionError(
  fromStatus: EventStatus,
  toStatus: EventStatus,
): OrganizerOpsDomainError {
  return new OrganizerOpsDomainError({
    code: "EVENT_INVALID_STATE_TRANSITION",
    httpStatus: 409,
    messageKey: "oak.errors.organizer.invalidStateTransition",
    userMessageEs: `No se permite cambiar el estado del evento de ${fromStatus} a ${toStatus}.`,
  });
}
