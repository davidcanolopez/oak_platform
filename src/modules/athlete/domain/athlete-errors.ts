export interface AthleteFieldError {
  readonly field: string;
  readonly code: string;
  readonly messageKey: string;
  readonly userMessageEs: string;
}

export interface AthleteDomainErrorOptions {
  readonly code: string;
  readonly httpStatus: number;
  readonly messageKey: string;
  readonly userMessageEs: string;
  readonly fieldErrors?: readonly AthleteFieldError[];
  readonly retryAfterSeconds?: number;
}

export class AthleteDomainError extends Error {
  readonly code: string;
  readonly httpStatus: number;
  readonly messageKey: string;
  readonly userMessageEs: string;
  readonly fieldErrors?: readonly AthleteFieldError[];
  readonly retryAfterSeconds?: number;

  constructor(options: AthleteDomainErrorOptions) {
    super(options.userMessageEs);
    this.name = "AthleteDomainError";
    this.code = options.code;
    this.httpStatus = options.httpStatus;
    this.messageKey = options.messageKey;
    this.userMessageEs = options.userMessageEs;
    this.fieldErrors = options.fieldErrors;
    this.retryAfterSeconds = options.retryAfterSeconds;
  }
}

export const D1_09_DEFAULT_MESSAGE_ES =
  "La recogida de documentos de identidad y datos de salud está deshabilitada en esta versión hasta validación de privacidad D1-09.";

export const D1_09_MINOR_PROFILE_MESSAGE_ES =
  "Los perfiles de menores de 18 años están deshabilitados en esta versión hasta validación de privacidad D1-09.";

export function athleteMalformedRequestError(): AthleteDomainError {
  return new AthleteDomainError({
    code: "MALFORMED_REQUEST",
    httpStatus: 400,
    messageKey: "oak.errors.http.badRequest",
    userMessageEs:
      "No hemos podido interpretar la solicitud enviada. Revisa los datos e inténtalo de nuevo.",
  });
}

export function athleteProfileNotFoundError(): AthleteDomainError {
  return new AthleteDomainError({
    code: "PROFILE_NOT_FOUND",
    httpStatus: 404,
    messageKey: "oak.errors.athlete.profileNotFound",
    userMessageEs: "Aún no has completado tu perfil de deportista.",
  });
}

export function athleteForbiddenError(
  userMessageEs: string = "No tienes permisos para realizar esta acción.",
): AthleteDomainError {
  return new AthleteDomainError({
    code: "FORBIDDEN",
    httpStatus: 403,
    messageKey: "oak.errors.authz.forbidden",
    userMessageEs,
  });
}

export function athletePolicyLockedByD109Error(
  fieldErrors: readonly AthleteFieldError[],
  userMessageEs: string = D1_09_DEFAULT_MESSAGE_ES,
): AthleteDomainError {
  return new AthleteDomainError({
    code: "POLICY_LOCKED_BY_D1_09",
    httpStatus: 422,
    messageKey: "oak.errors.privacy.policyLockedByD109",
    userMessageEs,
    fieldErrors,
  });
}

export function athleteValidationError(
  fieldErrors: readonly AthleteFieldError[],
): AthleteDomainError {
  return new AthleteDomainError({
    code: "VALIDATION_ERROR",
    httpStatus: 422,
    messageKey: "oak.errors.validation.failed",
    userMessageEs: "Revisa los campos marcados antes de continuar.",
    fieldErrors,
  });
}

export function athleteRateLimitExceededError(retryAfterSeconds: number): AthleteDomainError {
  return new AthleteDomainError({
    code: "TOO_MANY_REQUESTS",
    httpStatus: 429,
    messageKey: "oak.errors.rateLimit.exceeded",
    userMessageEs:
      "Has realizado demasiadas solicitudes seguidas. Espera unos segundos antes de volver a intentarlo.",
    retryAfterSeconds: Math.max(1, Math.ceil(retryAfterSeconds)),
  });
}
