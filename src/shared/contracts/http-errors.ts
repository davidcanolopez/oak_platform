import { z } from "zod";
import { IdentityDomainError } from "@/modules/identity/domain/auth-errors";

export const OAK_ERROR_CODES = {
  MALFORMED_REQUEST: "MALFORMED_REQUEST",
  UNAUTHORIZED: "UNAUTHORIZED",
  AUTH_INVALID_CREDENTIALS: "AUTH_INVALID_CREDENTIALS",
  FORBIDDEN: "FORBIDDEN",
  ADMIN_MFA_REQUIRED: "ADMIN_MFA_REQUIRED",
  IMPERSONATION_FORBIDDEN: "IMPERSONATION_FORBIDDEN",
  RECENT_REAUTH_REQUIRED: "RECENT_REAUTH_REQUIRED",
  NOT_FOUND: "NOT_FOUND",
  CONFLICT: "CONFLICT",
  VALIDATION_ERROR: "VALIDATION_ERROR",
  TOO_MANY_REQUESTS: "TOO_MANY_REQUESTS",
  INTERNAL_ERROR: "INTERNAL_ERROR",
  SERVICE_UNAVAILABLE: "SERVICE_UNAVAILABLE",
} as const;

export const FieldValidationErrorSchema = z.strictObject({
  field: z.string().min(1).max(80),
  code: z.string().min(2).max(80),
  messageKey: z.string().min(3).max(120),
  userMessageEs: z.string().min(3).max(300),
});

export type FieldValidationError = z.infer<typeof FieldValidationErrorSchema>;

export const MissingChecklistItemSchema = z.strictObject({
  itemKey: z.string().min(2).max(80),
  section: z.string().min(2).max(80),
  userMessageEs: z.string().min(3).max(300),
});

export type MissingChecklistItem = z.infer<typeof MissingChecklistItemSchema>;

export const OakErrorEnvelopeSchema = z.strictObject({
  code: z.string().min(3).max(80),
  httpStatus: z.number().int().min(400).max(599),
  messageKey: z.string().min(3).max(120),
  userMessageEs: z.string().min(3).max(400),
  fieldErrors: z.array(FieldValidationErrorSchema).optional(),
  missingChecklistItems: z.array(MissingChecklistItemSchema).optional(),
  correlationId: z.uuid(),
});

export type OakErrorEnvelope = z.infer<typeof OakErrorEnvelopeSchema>;

export interface OakHttpErrorOptions {
  readonly code: string;
  readonly httpStatus: number;
  readonly messageKey: string;
  readonly userMessageEs: string;
  readonly fieldErrors?: readonly FieldValidationError[];
  readonly missingChecklistItems?: readonly MissingChecklistItem[];
  readonly retryAfterSeconds?: number;
}

export class OakHttpError extends Error {
  readonly code: string;
  readonly httpStatus: number;
  readonly messageKey: string;
  readonly userMessageEs: string;
  readonly fieldErrors?: readonly FieldValidationError[];
  readonly missingChecklistItems?: readonly MissingChecklistItem[];
  readonly retryAfterSeconds?: number;

  constructor(options: OakHttpErrorOptions) {
    super(options.userMessageEs);
    this.name = "OakHttpError";
    this.code = options.code;
    this.httpStatus = options.httpStatus;
    this.messageKey = options.messageKey;
    this.userMessageEs = options.userMessageEs;
    this.fieldErrors = options.fieldErrors;
    this.missingChecklistItems = options.missingChecklistItems;
    this.retryAfterSeconds = options.retryAfterSeconds;
  }
}

export interface CreateOakErrorEnvelopeInput {
  readonly code: string;
  readonly httpStatus: number;
  readonly messageKey: string;
  readonly userMessageEs: string;
  readonly correlationId: string;
  readonly fieldErrors?: readonly FieldValidationError[];
  readonly missingChecklistItems?: readonly MissingChecklistItem[];
}

export function createOakErrorEnvelope(input: CreateOakErrorEnvelopeInput): OakErrorEnvelope {
  const base: OakErrorEnvelope = {
    code: input.code,
    httpStatus: input.httpStatus,
    messageKey: input.messageKey,
    userMessageEs: input.userMessageEs,
    correlationId: input.correlationId,
    ...(input.fieldErrors && input.fieldErrors.length > 0
      ? { fieldErrors: [...input.fieldErrors] }
      : {}),
    ...(input.missingChecklistItems && input.missingChecklistItems.length > 0
      ? { missingChecklistItems: [...input.missingChecklistItems] }
      : {}),
  };

  return OakErrorEnvelopeSchema.parse(base);
}

export function toOakErrorEnvelope(
  error: unknown,
  correlationId: string,
): {
  readonly httpStatus: number;
  readonly envelope: OakErrorEnvelope;
  readonly retryAfterSeconds?: number;
} {
  if (error instanceof OakHttpError || error instanceof IdentityDomainError) {
    const envelope = createOakErrorEnvelope({
      code: error.code,
      httpStatus: error.httpStatus,
      messageKey: error.messageKey,
      userMessageEs: error.userMessageEs,
      correlationId,
      fieldErrors: error.fieldErrors,
      missingChecklistItems:
        error instanceof OakHttpError ? error.missingChecklistItems : undefined,
    });

    return {
      httpStatus: error.httpStatus,
      envelope,
      retryAfterSeconds: error.retryAfterSeconds,
    };
  }

  return {
    httpStatus: 500,
    envelope: createOakErrorEnvelope({
      code: OAK_ERROR_CODES.INTERNAL_ERROR,
      httpStatus: 500,
      messageKey: "oak.errors.http.internal",
      userMessageEs:
        "Ha ocurrido un error inesperado. Conserva el identificador de referencia si necesitas soporte.",
      correlationId,
    }),
  };
}

function mapFieldIssueMessage(field: string): FieldValidationError {
  switch (field) {
    case "email":
      return {
        field: "email",
        code: "INVALID_EMAIL",
        messageKey: "oak.errors.fields.invalidEmail",
        userMessageEs: "Introduce un correo electrónico con formato válido.",
      };
    case "password":
      return {
        field: "password",
        code: "INVALID_PASSWORD",
        messageKey: "oak.errors.fields.invalidPassword",
        userMessageEs: "La contraseña debe tener al menos 12 caracteres y un máximo de 128.",
      };
    case "acceptPrivacyPolicy":
      return {
        field: "acceptPrivacyPolicy",
        code: "PRIVACY_CONSENT_REQUIRED",
        messageKey: "oak.errors.fields.privacyConsentRequired",
        userMessageEs: "Debes aceptar la política de privacidad para continuar.",
      };
    case "privacyConsentVersion":
      return {
        field: "privacyConsentVersion",
        code: "INVALID_CONSENT_VERSION",
        messageKey: "oak.errors.fields.invalidConsentVersion",
        userMessageEs: "La versión de consentimiento indicada no es válida.",
      };
    case "returnTo":
      return {
        field: "returnTo",
        code: "INVALID_RETURN_TO",
        messageKey: "oak.errors.fields.invalidReturnTo",
        userMessageEs: "La ruta de retorno indicada no es una ruta interna válida.",
      };
    default:
      return {
        field,
        code: "INVALID_FIELD",
        messageKey: "oak.errors.fields.invalid",
        userMessageEs: "El valor indicado en este campo no es válido.",
      };
  }
}

export function zodIssuesToFieldErrors(
  issues: readonly z.core.$ZodIssue[],
): FieldValidationError[] {
  const seenFields = new Set<string>();
  const result: FieldValidationError[] = [];

  for (const issue of issues) {
    const rawField = issue.path.length > 0 ? issue.path.join(".") : "payload";
    const field = rawField.slice(0, 80);
    if (seenFields.has(field)) {
      continue;
    }
    seenFields.add(field);
    result.push(mapFieldIssueMessage(field));
  }

  return result;
}

export function parseSchemaOrThrow<TSchema extends z.ZodTypeAny>(
  schema: TSchema,
  input: unknown,
): z.infer<TSchema> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    throw new OakHttpError({
      code: OAK_ERROR_CODES.VALIDATION_ERROR,
      httpStatus: 422,
      messageKey: "oak.errors.validation.failed",
      userMessageEs: "Revisa los campos marcados antes de continuar.",
      fieldErrors: zodIssuesToFieldErrors(parsed.error.issues),
    });
  }
  return parsed.data;
}
