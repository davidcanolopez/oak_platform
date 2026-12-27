export interface OrganizationFieldError {
  readonly field: string;
  readonly code: string;
  readonly messageKey: string;
  readonly userMessageEs: string;
}

export interface OrganizationDomainErrorOptions {
  readonly code: string;
  readonly httpStatus: number;
  readonly messageKey: string;
  readonly userMessageEs: string;
  readonly fieldErrors?: readonly OrganizationFieldError[];
  readonly retryAfterSeconds?: number;
}

export class OrganizationDomainError extends Error {
  readonly code: string;
  readonly httpStatus: number;
  readonly messageKey: string;
  readonly userMessageEs: string;
  readonly fieldErrors?: readonly OrganizationFieldError[];
  readonly retryAfterSeconds?: number;

  constructor(options: OrganizationDomainErrorOptions) {
    super(options.userMessageEs);
    this.name = "OrganizationDomainError";
    this.code = options.code;
    this.httpStatus = options.httpStatus;
    this.messageKey = options.messageKey;
    this.userMessageEs = options.userMessageEs;
    this.fieldErrors = options.fieldErrors;
    this.retryAfterSeconds = options.retryAfterSeconds;
  }
}

export function orgMalformedRequestError(): OrganizationDomainError {
  return new OrganizationDomainError({
    code: "MALFORMED_REQUEST",
    httpStatus: 400,
    messageKey: "oak.errors.http.badRequest",
    userMessageEs:
      "No hemos podido interpretar la solicitud enviada. Revisa los datos e inténtalo de nuevo.",
  });
}

export function orgValidationFailedError(
  fieldErrors: readonly OrganizationFieldError[],
): OrganizationDomainError {
  return new OrganizationDomainError({
    code: "VALIDATION_ERROR",
    httpStatus: 422,
    messageKey: "oak.errors.validation.failed",
    userMessageEs: "Revisa los campos marcados antes de continuar.",
    fieldErrors,
  });
}

export function orgUnauthorizedError(): OrganizationDomainError {
  return new OrganizationDomainError({
    code: "UNAUTHORIZED",
    httpStatus: 401,
    messageKey: "oak.errors.auth.unauthorized",
    userMessageEs: "Necesitas iniciar sesión para continuar.",
  });
}

export function orgForbiddenError(
  userMessageEs: string = "No tienes permisos para realizar esta acción en la organización.",
): OrganizationDomainError {
  return new OrganizationDomainError({
    code: "FORBIDDEN",
    httpStatus: 403,
    messageKey: "oak.errors.authz.forbidden",
    userMessageEs,
  });
}

export function orgForbiddenOriginError(): OrganizationDomainError {
  return new OrganizationDomainError({
    code: "FORBIDDEN",
    httpStatus: 403,
    messageKey: "oak.errors.authz.csrfOriginForbidden",
    userMessageEs: "La solicitud procede de un origen no autorizado.",
  });
}

export function orgNotFoundError(
  userMessageEs: string = "No se ha encontrado el recurso solicitado.",
): OrganizationDomainError {
  return new OrganizationDomainError({
    code: "NOT_FOUND",
    httpStatus: 404,
    messageKey: "oak.errors.resource.notFound",
    userMessageEs,
  });
}

export function orgMethodNotAllowedError(
  userMessageEs: string = "Esta operación solo está disponible mediante una solicitud POST explícita.",
): OrganizationDomainError {
  return new OrganizationDomainError({
    code: "METHOD_NOT_ALLOWED",
    httpStatus: 405,
    messageKey: "oak.errors.http.methodNotAllowed",
    userMessageEs,
  });
}

export function orgUnsupportedMediaTypeError(
  userMessageEs: string = "El formato de la solicitud no es compatible. Envía JSON o un formulario estándar.",
): OrganizationDomainError {
  return new OrganizationDomainError({
    code: "UNSUPPORTED_MEDIA_TYPE",
    httpStatus: 415,
    messageKey: "oak.errors.http.unsupportedMediaType",
    userMessageEs,
  });
}

export function invitationEmailMismatchForbiddenError(): OrganizationDomainError {
  return orgForbiddenError(
    "Tu cuenta no puede aceptar esta invitación. Inicia sesión con el correo verificado al que fue enviada.",
  );
}

export function invitationExpiredOrConsumedError(): OrganizationDomainError {
  return new OrganizationDomainError({
    code: "INVITATION_EXPIRED_OR_CONSUMED",
    httpStatus: 410,
    messageKey: "oak.errors.lifecycle.gone",
    userMessageEs:
      "La invitación no es válida, ha caducado tras 72 horas o ya ha sido utilizada. Solicita una nueva invitación al propietario de la organización.",
  });
}

export function lastOrgOwnerCannotBeRemovedError(): OrganizationDomainError {
  return new OrganizationDomainError({
    code: "LAST_ORG_OWNER_CANNOT_BE_REMOVED",
    httpStatus: 409,
    messageKey: "oak.errors.organization.lastOwnerCannotBeRemoved",
    userMessageEs:
      "No puedes revocar ni degradar al último propietario activo de la organización. Asigna otro propietario antes de continuar.",
  });
}

export function membershipReinviteRequiredError(): OrganizationDomainError {
  return new OrganizationDomainError({
    code: "MEMBERSHIP_REINVITE_REQUIRED",
    httpStatus: 409,
    messageKey: "oak.errors.organization.membershipReinviteRequired",
    userMessageEs:
      "Una membresía revocada no puede reactivarse directamente. Envía una nueva invitación cerrada.",
  });
}

export function duplicateOpenInvitationError(): OrganizationDomainError {
  return new OrganizationDomainError({
    code: "CONFLICT",
    httpStatus: 409,
    messageKey: "oak.errors.organization.duplicateOpenInvitation",
    userMessageEs: "Ya existe una invitación pendiente para ese correo en esta organización.",
  });
}

export function alreadyActiveOrgMemberError(): OrganizationDomainError {
  return new OrganizationDomainError({
    code: "CONFLICT",
    httpStatus: 409,
    messageKey: "oak.errors.organization.alreadyActiveMember",
    userMessageEs: "Tu cuenta ya dispone de una membresía activa en esta organización.",
  });
}

export function membershipStateConflictError(userMessageEs: string): OrganizationDomainError {
  return new OrganizationDomainError({
    code: "CONFLICT",
    httpStatus: 409,
    messageKey: "oak.errors.organization.membershipStateConflict",
    userMessageEs,
  });
}

export function orgRateLimitExceededError(retryAfterSeconds: number): OrganizationDomainError {
  const safeSeconds = Math.max(1, Math.ceil(retryAfterSeconds));
  return new OrganizationDomainError({
    code: "TOO_MANY_REQUESTS",
    httpStatus: 429,
    messageKey: "oak.errors.rateLimit.exceeded",
    userMessageEs:
      "Has realizado demasiadas solicitudes seguidas. Espera unos segundos antes de volver a intentarlo.",
    retryAfterSeconds: safeSeconds,
  });
}
