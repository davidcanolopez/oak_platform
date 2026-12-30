import {
  extractOakErrorToken,
  extractPgErrorDetails,
  isUniqueConstraintViolation,
  mapSlotRpcError,
  type RegistrationDomainError,
} from "@/modules/registration/domain/registration-errors";

export interface PaymentFieldError {
  readonly field: string;
  readonly code: string;
  readonly messageKey: string;
  readonly userMessageEs: string;
}

export interface PaymentDomainErrorOptions {
  readonly code: string;
  readonly httpStatus: number;
  readonly messageKey: string;
  readonly userMessageEs: string;
  readonly fieldErrors?: readonly PaymentFieldError[];
}

export class PaymentDomainError extends Error {
  readonly code: string;
  readonly httpStatus: number;
  readonly messageKey: string;
  readonly userMessageEs: string;
  readonly fieldErrors?: readonly PaymentFieldError[];

  constructor(options: PaymentDomainErrorOptions) {
    super(options.userMessageEs);
    this.name = "PaymentDomainError";
    this.code = options.code;
    this.httpStatus = options.httpStatus;
    this.messageKey = options.messageKey;
    this.userMessageEs = options.userMessageEs;
    this.fieldErrors = options.fieldErrors;
  }
}

export const CHECKOUT_PROVIDER_UNAVAILABLE_MESSAGE_ES =
  "No hemos podido abrir la pasarela de pago en este momento. No se ha realizado ningún cobro y tu borrador sigue guardado.";

export function paymentMalformedRequestError(
  userMessageEs: string = "No hemos podido interpretar la solicitud de pago enviada. Revisa los datos e inténtalo de nuevo.",
): PaymentDomainError {
  return new PaymentDomainError({
    code: "MALFORMED_REQUEST",
    httpStatus: 400,
    messageKey: "oak.errors.http.badRequest",
    userMessageEs,
  });
}

export function paymentValidationError(
  fieldErrors: readonly PaymentFieldError[],
): PaymentDomainError {
  return new PaymentDomainError({
    code: "VALIDATION_ERROR",
    httpStatus: 422,
    messageKey: "oak.errors.validation.failed",
    userMessageEs: "Revisa los campos marcados antes de continuar.",
    fieldErrors,
  });
}

export function paymentConflictError(
  userMessageEs: string = "No ha sido posible continuar con el pago porque existe un conflicto con el estado actual.",
): PaymentDomainError {
  return new PaymentDomainError({
    code: "CONFLICT",
    httpStatus: 409,
    messageKey: "oak.errors.http.conflict",
    userMessageEs,
  });
}

export function paymentNotFoundError(): PaymentDomainError {
  return new PaymentDomainError({
    code: "PAYMENT_NOT_FOUND",
    httpStatus: 404,
    messageKey: "oak.errors.payments.notFound",
    userMessageEs: "No se ha encontrado el intento de pago solicitado.",
  });
}

export function paymentSessionMismatchError(): PaymentDomainError {
  return new PaymentDomainError({
    code: "PAYMENT_SESSION_MISMATCH",
    httpStatus: 409,
    messageKey: "oak.errors.payments.sessionMismatch",
    userMessageEs: "El intento de pago ya está asociado a otra sesión de pasarela.",
  });
}

export function checkoutProviderUnavailableError(): PaymentDomainError {
  return new PaymentDomainError({
    code: "CHECKOUT_PROVIDER_UNAVAILABLE",
    httpStatus: 503,
    messageKey: "oak.errors.payments.providerUnavailable",
    userMessageEs: CHECKOUT_PROVIDER_UNAVAILABLE_MESSAGE_ES,
  });
}

export function webhookConfigUnavailableError(): PaymentDomainError {
  return new PaymentDomainError({
    code: "WEBHOOK_CONFIG_UNAVAILABLE",
    httpStatus: 500,
    messageKey: "oak.errors.payments.webhookConfigUnavailable",
    userMessageEs: "No es posible procesar la notificación de pago en este momento.",
  });
}

export function webhookSignatureInvalidError(): PaymentDomainError {
  return new PaymentDomainError({
    code: "WEBHOOK_SIGNATURE_INVALID",
    httpStatus: 401,
    messageKey: "oak.errors.payments.webhookSignatureInvalid",
    userMessageEs: "La firma del webhook no es válida o ha expirado.",
  });
}

export function webhookUnprocessableError(
  userMessageEs: string = "No se ha podido reconciliar el evento de pago recibido.",
): PaymentDomainError {
  return new PaymentDomainError({
    code: "UNPROCESSABLE_ENTITY",
    httpStatus: 422,
    messageKey: "oak.errors.payments.webhookUnprocessable",
    userMessageEs,
  });
}

export function checkoutOutcomeNotFoundError(): PaymentDomainError {
  return new PaymentDomainError({
    code: "NOT_FOUND",
    httpStatus: 404,
    messageKey: "oak.errors.http.notFound",
    userMessageEs: "No se ha encontrado la inscripción solicitada.",
  });
}

export function mapPaymentRpcError(
  error: unknown,
): PaymentDomainError | RegistrationDomainError | null {
  const details = extractPgErrorDetails(error);
  const token = extractOakErrorToken(details.message);

  if (details.code === "23505" && token === "OAK_PAYMENT_REQUIRES_ACTION") {
    return paymentConflictError(
      "Ya existe un intento de pago en curso que requiere acción antes de iniciar uno nuevo.",
    );
  }
  if (details.code === "23505" && token === "OAK_PAYMENT_SESSION_MISMATCH") {
    return paymentSessionMismatchError();
  }
  if (details.code === "P0002" && token === "OAK_PAYMENT_NOT_FOUND") {
    return paymentNotFoundError();
  }
  if (isUniqueConstraintViolation(details, "payments_checkout_session_active_uidx")) {
    return paymentSessionMismatchError();
  }
  if (isUniqueConstraintViolation(details, "payments_active_registration_uidx")) {
    return paymentConflictError("Ya existe un intento de pago activo para esta inscripción.");
  }

  return mapSlotRpcError(error);
}
