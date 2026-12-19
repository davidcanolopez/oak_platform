export interface DomainFieldError {
  readonly field: string;
  readonly code: string;
  readonly messageKey: string;
  readonly userMessageEs: string;
}

export interface IdentityDomainErrorOptions {
  readonly code: string;
  readonly httpStatus: number;
  readonly messageKey: string;
  readonly userMessageEs: string;
  readonly fieldErrors?: readonly DomainFieldError[];
  readonly retryAfterSeconds?: number;
}

export const NEUTRAL_REGISTER_NOTICE_ES =
  "Si el correo cumple los requisitos, recibirás un enlace para verificar y activar tu cuenta en unos minutos.";

export const NEUTRAL_RECOVER_NOTICE_ES =
  "Si el correo está registrado, recibirás instrucciones en unos minutos.";

export class IdentityDomainError extends Error {
  readonly code: string;
  readonly httpStatus: number;
  readonly messageKey: string;
  readonly userMessageEs: string;
  readonly fieldErrors?: readonly DomainFieldError[];
  readonly retryAfterSeconds?: number;

  constructor(options: IdentityDomainErrorOptions) {
    super(options.userMessageEs);
    this.name = "IdentityDomainError";
    this.code = options.code;
    this.httpStatus = options.httpStatus;
    this.messageKey = options.messageKey;
    this.userMessageEs = options.userMessageEs;
    this.fieldErrors = options.fieldErrors;
    this.retryAfterSeconds = options.retryAfterSeconds;
  }
}

export function malformedRequestError(): IdentityDomainError {
  return new IdentityDomainError({
    code: "MALFORMED_REQUEST",
    httpStatus: 400,
    messageKey: "oak.errors.http.badRequest",
    userMessageEs:
      "No hemos podido interpretar la solicitud enviada. Revisa los datos e inténtalo de nuevo.",
  });
}

export function validationFailedError(
  fieldErrors: readonly DomainFieldError[],
): IdentityDomainError {
  return new IdentityDomainError({
    code: "VALIDATION_ERROR",
    httpStatus: 422,
    messageKey: "oak.errors.validation.failed",
    userMessageEs: "Revisa los campos marcados antes de continuar.",
    fieldErrors,
  });
}

export function invalidCredentialsError(): IdentityDomainError {
  return new IdentityDomainError({
    code: "AUTH_INVALID_CREDENTIALS",
    httpStatus: 401,
    messageKey: "oak.errors.auth.invalidCredentials",
    userMessageEs:
      "El correo o la contraseña no son válidos, o la cuenta todavía no ha sido verificada.",
  });
}

export function unauthorizedError(): IdentityDomainError {
  return new IdentityDomainError({
    code: "UNAUTHORIZED",
    httpStatus: 401,
    messageKey: "oak.errors.auth.unauthorized",
    userMessageEs: "Necesitas iniciar sesión para continuar.",
  });
}

export function forbiddenOriginError(): IdentityDomainError {
  return new IdentityDomainError({
    code: "FORBIDDEN",
    httpStatus: 403,
    messageKey: "oak.errors.authz.csrfOriginForbidden",
    userMessageEs: "La solicitud procede de un origen no autorizado.",
  });
}

export function forbiddenAlreadyAuthenticatedError(): IdentityDomainError {
  return new IdentityDomainError({
    code: "FORBIDDEN",
    httpStatus: 403,
    messageKey: "oak.errors.authz.alreadyAuthenticated",
    userMessageEs: "Cierra tu sesión actual antes de registrar una cuenta nueva.",
  });
}

export function forbiddenRoleError(): IdentityDomainError {
  return new IdentityDomainError({
    code: "FORBIDDEN",
    httpStatus: 403,
    messageKey: "oak.errors.authz.forbidden",
    userMessageEs: "No tienes permisos para realizar esta acción.",
  });
}

export function forbiddenAdminMfaRequiredError(): IdentityDomainError {
  return new IdentityDomainError({
    code: "ADMIN_MFA_REQUIRED",
    httpStatus: 403,
    messageKey: "oak.errors.authz.adminMfaRequired",
    userMessageEs: "El acceso administrativo requiere verificación MFA activa.",
  });
}

export function recentReauthRequiredError(): IdentityDomainError {
  return new IdentityDomainError({
    code: "RECENT_REAUTH_REQUIRED",
    httpStatus: 403,
    messageKey: "oak.errors.auth.recentReauthRequired",
    userMessageEs:
      "Por seguridad, confirma de nuevo tu contraseña para completar esta acción de privacidad.",
  });
}

export function rateLimitExceededError(retryAfterSeconds: number): IdentityDomainError {
  const safeSeconds = Math.max(1, Math.ceil(retryAfterSeconds));
  return new IdentityDomainError({
    code: "TOO_MANY_REQUESTS",
    httpStatus: 429,
    messageKey: "oak.errors.rateLimit.exceeded",
    userMessageEs:
      "Has realizado demasiadas solicitudes seguidas. Espera unos segundos antes de volver a intentarlo.",
    retryAfterSeconds: safeSeconds,
  });
}
