export interface RegistrationFieldError {
  readonly field: string;
  readonly code: string;
  readonly messageKey: string;
  readonly userMessageEs: string;
}

export interface RegistrationDomainErrorOptions {
  readonly code: string;
  readonly httpStatus: number;
  readonly messageKey: string;
  readonly userMessageEs: string;
  readonly fieldErrors?: readonly RegistrationFieldError[];
  readonly retryAfterSeconds?: number;
}

export class RegistrationDomainError extends Error {
  readonly code: string;
  readonly httpStatus: number;
  readonly messageKey: string;
  readonly userMessageEs: string;
  readonly fieldErrors?: readonly RegistrationFieldError[];
  readonly retryAfterSeconds?: number;

  constructor(options: RegistrationDomainErrorOptions) {
    super(options.userMessageEs);
    this.name = "RegistrationDomainError";
    this.code = options.code;
    this.httpStatus = options.httpStatus;
    this.messageKey = options.messageKey;
    this.userMessageEs = options.userMessageEs;
    this.fieldErrors = options.fieldErrors;
    this.retryAfterSeconds = options.retryAfterSeconds;
  }
}

export const REGISTRATION_D1_09_DEFAULT_MESSAGE_ES =
  "La recogida de documentos de identidad y datos de salud está deshabilitada en esta versión hasta validación de privacidad D1-09.";

export const REGISTRATION_D1_09_MINOR_MESSAGE_ES =
  "Los perfiles de menores de 18 años están deshabilitados en esta versión hasta validación de privacidad D1-09.";

export const REGISTRATION_CANCEL_SCOPE_MESSAGE_ES =
  "En esta fase solo se pueden cancelar borradores en estado DRAFT. La cancelación de inscripciones pendientes o confirmadas se habilitará en P4-004.";

export function registrationMalformedRequestError(
  userMessageEs: string = "No hemos podido interpretar la solicitud enviada. Revisa los datos e inténtalo de nuevo.",
): RegistrationDomainError {
  return new RegistrationDomainError({
    code: "MALFORMED_REQUEST",
    httpStatus: 400,
    messageKey: "oak.errors.http.badRequest",
    userMessageEs,
  });
}

export function registrationUnauthorizedError(): RegistrationDomainError {
  return new RegistrationDomainError({
    code: "UNAUTHORIZED",
    httpStatus: 401,
    messageKey: "oak.errors.auth.unauthorized",
    userMessageEs: "Inicia sesión para acceder o gestionar tu inscripción.",
  });
}

export function registrationForbiddenError(
  userMessageEs: string = "No tienes permisos para acceder o modificar esta inscripción.",
): RegistrationDomainError {
  return new RegistrationDomainError({
    code: "FORBIDDEN",
    httpStatus: 403,
    messageKey: "oak.errors.authz.forbidden",
    userMessageEs,
  });
}

export function registrationNotFoundError(): RegistrationDomainError {
  return new RegistrationDomainError({
    code: "REGISTRATION_NOT_FOUND",
    httpStatus: 404,
    messageKey: "oak.errors.registration.notFound",
    userMessageEs: "No se ha encontrado la inscripción solicitada.",
  });
}

export function registrationEventNotFoundError(): RegistrationDomainError {
  return new RegistrationDomainError({
    code: "EVENT_NOT_FOUND",
    httpStatus: 404,
    messageKey: "oak.errors.registration.eventNotFound",
    userMessageEs: "No se ha encontrado el evento solicitado.",
  });
}

export function registrationModalityNotFoundError(): RegistrationDomainError {
  return new RegistrationDomainError({
    code: "MODALITY_NOT_FOUND",
    httpStatus: 404,
    messageKey: "oak.errors.registration.modalityNotFound",
    userMessageEs: "No se ha encontrado la modalidad indicada para este evento.",
  });
}

export function registrationDraftExpiredError(): RegistrationDomainError {
  return new RegistrationDomainError({
    code: "REGISTRATION_DRAFT_EXPIRED",
    httpStatus: 410,
    messageKey: "oak.errors.registration.draftExpired",
    userMessageEs:
      "Tu borrador guardado ha caducado tras 7 días. Puedes iniciar una nueva inscripción.",
  });
}

export function registrationNotDraftError(): RegistrationDomainError {
  return new RegistrationDomainError({
    code: "REGISTRATION_NOT_DRAFT",
    httpStatus: 409,
    messageKey: "oak.errors.registration.notDraft",
    userMessageEs: "Solo se pueden modificar inscripciones en estado de borrador (DRAFT).",
  });
}

export function registrationCancelScopeConflictError(): RegistrationDomainError {
  return new RegistrationDomainError({
    code: "CONFLICT",
    httpStatus: 409,
    messageKey: "oak.errors.registration.cancelScopeLimited",
    userMessageEs: REGISTRATION_CANCEL_SCOPE_MESSAGE_ES,
  });
}

export function registrationEventNotOpenError(): RegistrationDomainError {
  return new RegistrationDomainError({
    code: "EVENT_NOT_OPEN_FOR_REGISTRATION",
    httpStatus: 409,
    messageKey: "oak.errors.registration.eventNotOpen",
    userMessageEs: "Este evento no está abierto para inscripciones en este momento.",
  });
}

export function registrationDeadlinePassedError(): RegistrationDomainError {
  return new RegistrationDomainError({
    code: "REGISTRATION_DEADLINE_PASSED",
    httpStatus: 409,
    messageKey: "oak.errors.registration.deadlinePassed",
    userMessageEs: "El plazo de inscripción para este evento ya ha finalizado.",
  });
}

export function registrationCapacityExhaustedError(): RegistrationDomainError {
  return new RegistrationDomainError({
    code: "CAPACITY_EXHAUSTED",
    httpStatus: 409,
    messageKey: "oak.errors.registration.capacityExhausted",
    userMessageEs: "La modalidad seleccionada no dispone de plazas disponibles en este momento.",
  });
}

export function registrationNoActivePriceTierError(): RegistrationDomainError {
  return new RegistrationDomainError({
    code: "NO_ACTIVE_PRICE_TIER",
    httpStatus: 409,
    messageKey: "oak.errors.registration.noActivePriceTier",
    userMessageEs: "La modalidad seleccionada no tiene una tarifa activa en este momento.",
  });
}

export function registrationDuplicateActiveError(): RegistrationDomainError {
  return new RegistrationDomainError({
    code: "DUPLICATE_ACTIVE_REGISTRATION",
    httpStatus: 409,
    messageKey: "oak.errors.registration.duplicateActive",
    userMessageEs: "Ya tienes una inscripción activa o pendiente de pago en esta modalidad.",
  });
}

export function registrationDuplicateDraftError(): RegistrationDomainError {
  return new RegistrationDomainError({
    code: "DUPLICATE_DRAFT_MODALITY",
    httpStatus: 409,
    messageKey: "oak.errors.registration.duplicateDraft",
    userMessageEs: "Ya tienes otro borrador abierto para esta misma modalidad.",
  });
}

export function registrationPriceTierChangedError(): RegistrationDomainError {
  return new RegistrationDomainError({
    code: "PRICE_TIER_CHANGED",
    httpStatus: 409,
    messageKey: "oak.errors.registration.priceTierChanged",
    userMessageEs:
      "La tarifa activa ha cambiado desde que iniciaste el borrador. Revisa el importe actualizado antes de continuar.",
  });
}

export function registrationConcurrentModificationError(): RegistrationDomainError {
  return new RegistrationDomainError({
    code: "CONFLICT",
    httpStatus: 409,
    messageKey: "oak.errors.registration.concurrentModification",
    userMessageEs: "Tu borrador ha cambiado en paralelo. Actualiza los datos e inténtalo de nuevo.",
  });
}

export function registrationStageIncompleteError(
  fieldErrors?: readonly RegistrationFieldError[],
): RegistrationDomainError {
  return new RegistrationDomainError({
    code: "REGISTRATION_STAGE_INCOMPLETE",
    httpStatus: 422,
    messageKey: "oak.errors.registration.stageIncomplete",
    userMessageEs:
      "Debes completar los datos del participante antes de revisar y aceptar el reglamento.",
    fieldErrors,
  });
}

export function registrationPolicyLockedByD109Error(
  fieldErrors: readonly RegistrationFieldError[],
  userMessageEs: string = REGISTRATION_D1_09_DEFAULT_MESSAGE_ES,
): RegistrationDomainError {
  return new RegistrationDomainError({
    code: "POLICY_LOCKED_BY_D1_09",
    httpStatus: 422,
    messageKey: "oak.errors.privacy.policyLockedByD109",
    userMessageEs,
    fieldErrors,
  });
}

export function registrationValidationError(
  fieldErrors: readonly RegistrationFieldError[],
): RegistrationDomainError {
  return new RegistrationDomainError({
    code: "VALIDATION_ERROR",
    httpStatus: 422,
    messageKey: "oak.errors.validation.failed",
    userMessageEs: "Revisa los campos marcados antes de continuar.",
    fieldErrors,
  });
}

export function registrationRateLimitExceededError(
  retryAfterSeconds: number,
): RegistrationDomainError {
  return new RegistrationDomainError({
    code: "TOO_MANY_REQUESTS",
    httpStatus: 429,
    messageKey: "oak.errors.rateLimit.exceeded",
    userMessageEs:
      "Has realizado demasiadas solicitudes seguidas. Espera unos segundos antes de volver a intentarlo.",
    retryAfterSeconds: Math.max(1, Math.ceil(retryAfterSeconds)),
  });
}

export function registrationPaymentRequiredError(): RegistrationDomainError {
  return new RegistrationDomainError({
    code: "REGISTRATION_PAYMENT_REQUIRED",
    httpStatus: 409,
    messageKey: "oak.errors.registration.paymentRequired",
    userMessageEs:
      "Esta inscripción tiene un importe mayor que 0 EUR y solo puede confirmarse tras un pago verificado.",
  });
}

export function registrationPaidCancelRequiresRefundError(): RegistrationDomainError {
  return new RegistrationDomainError({
    code: "REGISTRATION_PAID_CANCEL_REQUIRES_REFUND",
    httpStatus: 409,
    messageKey: "oak.errors.registration.paidCancelRequiresRefund",
    userMessageEs:
      "Una inscripción confirmada de pago requiere gestionar el reembolso y no puede cancelarse directamente desde este flujo.",
  });
}

export function registrationTerminalOrInvalidTransitionError(): RegistrationDomainError {
  return new RegistrationDomainError({
    code: "REGISTRATION_TERMINAL_OR_INVALID_TRANSITION",
    httpStatus: 409,
    messageKey: "oak.errors.registration.terminalOrInvalidTransition",
    userMessageEs: "La inscripción no permite esta transición desde su estado actual.",
  });
}

export function registrationHoldExpiredError(): RegistrationDomainError {
  return new RegistrationDomainError({
    code: "REGISTRATION_HOLD_EXPIRED",
    httpStatus: 409,
    messageKey: "oak.errors.registration.holdExpired",
    userMessageEs:
      "La reserva temporal de 15 minutos ha caducado. Libera el intento anterior para volver a reservar plaza.",
  });
}

export function registrationFreeMustConfirmDirectlyError(): RegistrationDomainError {
  return new RegistrationDomainError({
    code: "REGISTRATION_FREE_MUST_CONFIRM_DIRECTLY",
    httpStatus: 409,
    messageKey: "oak.errors.registration.freeMustConfirmDirectly",
    userMessageEs:
      "Las inscripciones gratuitas (0 EUR) se confirman directamente sin reservar pago previo.",
  });
}

export function registrationPaymentAlreadySettledError(): RegistrationDomainError {
  return new RegistrationDomainError({
    code: "PAYMENT_ALREADY_SETTLED",
    httpStatus: 409,
    messageKey: "oak.errors.registration.paymentAlreadySettled",
    userMessageEs:
      "No se puede liberar una inscripción que ya dispone de un pago liquidado o reembolsado.",
  });
}

export function registrationCapacityUnderflowError(): RegistrationDomainError {
  return new RegistrationDomainError({
    code: "CAPACITY_UNDERFLOW",
    httpStatus: 409,
    messageKey: "oak.errors.registration.capacityUnderflow",
    userMessageEs: "No ha sido posible liberar la plaza por inconsistencia en el aforo.",
  });
}

export interface PgErrorDetails {
  readonly code: string | null;
  readonly message: string;
  readonly constraint: string | null;
}

export function extractPgErrorDetails(error: unknown): PgErrorDetails {
  if (typeof error !== "object" || error === null) {
    return { code: null, message: "", constraint: null };
  }

  const record = error as {
    code?: unknown;
    message?: unknown;
    constraint?: unknown;
    cause?: unknown;
  };
  const cause =
    typeof record.cause === "object" && record.cause !== null
      ? (record.cause as { code?: unknown; message?: unknown; constraint?: unknown })
      : null;

  const code =
    typeof record.code === "string"
      ? record.code
      : typeof cause?.code === "string"
        ? cause.code
        : null;

  const message =
    typeof record.message === "string"
      ? record.message
      : typeof cause?.message === "string"
        ? cause.message
        : "";

  const constraint =
    typeof record.constraint === "string"
      ? record.constraint
      : typeof cause?.constraint === "string"
        ? cause.constraint
        : null;

  return { code, message, constraint };
}

const OAK_TOKEN_REGEX = /\b(OAK_[A-Z0-9_]+)\b/;

export function extractOakErrorToken(message: string): string | null {
  const match = OAK_TOKEN_REGEX.exec(message);
  return match?.[1] ?? null;
}

export function isUniqueConstraintViolation(
  details: PgErrorDetails,
  constraintName: string,
): boolean {
  if (details.code !== "23505") {
    return false;
  }
  return details.constraint === constraintName || details.message.includes(constraintName);
}

export function mapDraftModalityRpcError(error: unknown): RegistrationDomainError | null {
  const details = extractPgErrorDetails(error);
  const token = extractOakErrorToken(details.message);

  if (details.code === "22023" && token === "OAK_INVALID_ARGUMENT") {
    return registrationMalformedRequestError();
  }
  if (details.code === "42501" && token === "OAK_UNAUTHORIZED") {
    return registrationUnauthorizedError();
  }
  if (details.code === "42501" && token === "OAK_FORBIDDEN") {
    return registrationForbiddenError();
  }
  if (details.code === "P0002" && token === "OAK_REGISTRATION_NOT_FOUND") {
    return registrationNotFoundError();
  }
  if (details.code === "P0002" && token === "OAK_MODALITY_NOT_FOUND") {
    return registrationModalityNotFoundError();
  }
  if (details.code === "P0001" && token === "OAK_REGISTRATION_DRAFT_EXPIRED") {
    return registrationDraftExpiredError();
  }
  if (details.code === "23514" && token === "OAK_REGISTRATION_NOT_DRAFT") {
    return registrationNotDraftError();
  }
  if (details.code === "P0001" && token === "OAK_EVENT_NOT_OPEN") {
    return registrationEventNotOpenError();
  }
  if (details.code === "P0001" && token === "OAK_REGISTRATION_DEADLINE_PASSED") {
    return registrationDeadlinePassedError();
  }
  if (details.code === "P0001" && token === "OAK_CAPACITY_EXHAUSTED") {
    return registrationCapacityExhaustedError();
  }
  if (details.code === "P0001" && token === "OAK_NO_ACTIVE_PRICE_TIER") {
    return registrationNoActivePriceTierError();
  }
  if (details.code === "23505" && token === "OAK_DUPLICATE_ACTIVE_REGISTRATION") {
    return registrationDuplicateActiveError();
  }
  if (details.code === "23505" && token === "OAK_DUPLICATE_DRAFT_MODALITY") {
    return registrationDuplicateDraftError();
  }
  if (details.code === "40001" && token === "OAK_CONCURRENT_MODIFICATION") {
    return registrationConcurrentModificationError();
  }
  if (isUniqueConstraintViolation(details, "registrations_draft_user_modality_uidx")) {
    return registrationDuplicateDraftError();
  }
  if (isUniqueConstraintViolation(details, "registrations_active_user_modality_uidx")) {
    return registrationDuplicateActiveError();
  }

  return null;
}

export function mapSlotRpcError(error: unknown): RegistrationDomainError | null {
  const details = extractPgErrorDetails(error);
  const token = extractOakErrorToken(details.message);

  if (details.code === "23514" && token === "OAK_STAGE_INCOMPLETE") {
    return registrationStageIncompleteError([
      {
        field: "registration",
        code: "STAGE_INCOMPLETE",
        messageKey: "oak.errors.registration.stageIncomplete",
        userMessageEs:
          "Completa los datos del participante y acepta el reglamento antes de continuar.",
      },
    ]);
  }
  if (details.code === "23514" && token === "OAK_PAYMENT_REQUIRED") {
    return registrationPaymentRequiredError();
  }
  if (details.code === "23514" && token === "OAK_PAID_CANCEL_REQUIRES_REFUND") {
    return registrationPaidCancelRequiresRefundError();
  }
  if (details.code === "23514" && token === "OAK_TERMINAL_OR_INVALID_TRANSITION") {
    return registrationTerminalOrInvalidTransitionError();
  }
  if (details.code === "23514" && token === "OAK_FREE_MUST_CONFIRM_DIRECTLY") {
    return registrationFreeMustConfirmDirectlyError();
  }
  if (details.code === "23514" && token === "OAK_PAYMENT_ALREADY_SETTLED") {
    return registrationPaymentAlreadySettledError();
  }
  if (details.code === "23514" && token === "OAK_CAPACITY_UNDERFLOW") {
    return registrationCapacityUnderflowError();
  }
  if (details.code === "P0001" && token === "OAK_PRICE_TIER_CHANGED") {
    return registrationPriceTierChangedError();
  }
  if (details.code === "P0001" && token === "OAK_HOLD_EXPIRED") {
    return registrationHoldExpiredError();
  }

  return mapDraftModalityRpcError(error);
}
