export interface CatalogFieldError {
  readonly field: string;
  readonly code: string;
  readonly messageKey: string;
  readonly userMessageEs: string;
}

export interface CatalogDomainErrorOptions {
  readonly code: string;
  readonly httpStatus: number;
  readonly messageKey: string;
  readonly userMessageEs: string;
  readonly fieldErrors?: readonly CatalogFieldError[];
  readonly retryAfterSeconds?: number;
}

export class CatalogDomainError extends Error {
  readonly code: string;
  readonly httpStatus: number;
  readonly messageKey: string;
  readonly userMessageEs: string;
  readonly fieldErrors?: readonly CatalogFieldError[];
  readonly retryAfterSeconds?: number;

  constructor(options: CatalogDomainErrorOptions) {
    super(options.userMessageEs);
    this.name = "CatalogDomainError";
    this.code = options.code;
    this.httpStatus = options.httpStatus;
    this.messageKey = options.messageKey;
    this.userMessageEs = options.userMessageEs;
    this.fieldErrors = options.fieldErrors;
    this.retryAfterSeconds = options.retryAfterSeconds;
  }
}

export function catalogValidationError(
  fieldErrors: readonly CatalogFieldError[],
): CatalogDomainError {
  const hasDomainScopeViolation = fieldErrors.some(
    (item) => item.code === "DOMAIN_SCOPE_VIOLATION_D0",
  );
  if (hasDomainScopeViolation) {
    return new CatalogDomainError({
      code: "DOMAIN_SCOPE_VIOLATION_D0",
      httpStatus: 422,
      messageKey: "oak.errors.validation.domainScopeD0",
      userMessageEs:
        "El filtro indicado está fuera del alcance permitido (trail o running en la Comunidad de Madrid).",
      fieldErrors,
    });
  }

  const hasInvertedDateRange = fieldErrors.some((item) => item.code === "DATE_RANGE_INVERTED");
  if (hasInvertedDateRange) {
    return new CatalogDomainError({
      code: "DATE_RANGE_INVERTED",
      httpStatus: 422,
      messageKey: "oak.errors.fields.dateRangeInverted",
      userMessageEs: "La fecha de inicio no puede ser posterior a la fecha de fin.",
      fieldErrors,
    });
  }

  return new CatalogDomainError({
    code: "VALIDATION_ERROR",
    httpStatus: 422,
    messageKey: "oak.errors.validation.failed",
    userMessageEs: "Revisa los parámetros de consulta indicados antes de continuar.",
    fieldErrors,
  });
}

export function catalogEventNotFoundError(): CatalogDomainError {
  return new CatalogDomainError({
    code: "NOT_FOUND",
    httpStatus: 404,
    messageKey: "oak.errors.resource.notFound",
    userMessageEs: "No hemos encontrado el recurso solicitado o no está disponible.",
  });
}

export function catalogRateLimitExceededError(retryAfterSeconds: number): CatalogDomainError {
  return new CatalogDomainError({
    code: "TOO_MANY_REQUESTS",
    httpStatus: 429,
    messageKey: "oak.errors.rateLimit.exceeded",
    userMessageEs:
      "Has realizado demasiadas solicitudes seguidas. Espera unos segundos antes de volver a intentarlo.",
    retryAfterSeconds: Math.max(1, Math.ceil(retryAfterSeconds)),
  });
}
