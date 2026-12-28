import {
  findBlockedD109Keys,
  isAtLeastAgeUtc,
  isFutureCalendarDateUtc,
  isPlainJsonObject,
  MINIMUM_ADULT_AGE_YEARS,
} from "@/modules/athlete";
import { emitStructuredLog } from "@/modules/audit-observability";
import {
  assertNonAdminActor,
  hashRateLimitIdentifier,
  type ActorContext,
  type AuthRateLimiter,
} from "@/modules/identity";
import {
  RegistrationDetailResponseSchema,
  RegistrationIdParamSchema,
  SaveParticipantStepRequestSchema,
  type RegistrationDetailResponse,
} from "@/shared/contracts/registration";
import {
  REGISTRATION_D1_09_MINOR_MESSAGE_ES,
  registrationDraftExpiredError,
  registrationForbiddenError,
  registrationMalformedRequestError,
  registrationNotDraftError,
  registrationNotFoundError,
  registrationPolicyLockedByD109Error,
  registrationValidationError,
  type RegistrationFieldError,
} from "../domain/registration-errors";
import { assertRegistrationWriteRateLimit } from "../infrastructure/registration-rate-limiter";
import type { RegistrationRepository } from "../infrastructure/registration-repository";

export interface SaveParticipantStepDependencies {
  readonly actor: ActorContext;
  readonly registrationRepository: RegistrationRepository;
  readonly rateLimiter: AuthRateLimiter;
  readonly correlationId: string;
  readonly nowUtc: Date;
  readonly enforceRateLimit?: boolean;
}

function mapParticipantFieldError(field: string): RegistrationFieldError {
  switch (field) {
    case "fullName":
      return {
        field: "fullName",
        code: "INVALID_FULL_NAME",
        messageKey: "oak.errors.fields.invalidFullName",
        userMessageEs: "El nombre completo debe tener entre 2 y 120 caracteres válidos.",
      };
    case "email":
      return {
        field: "email",
        code: "INVALID_EMAIL",
        messageKey: "oak.errors.fields.invalidEmail",
        userMessageEs: "Introduce un correo electrónico con formato válido.",
      };
    case "birthDate":
      return {
        field: "birthDate",
        code: "INVALID_BIRTH_DATE",
        messageKey: "oak.errors.fields.invalidBirthDate",
        userMessageEs: "Introduce una fecha de nacimiento válida en formato AAAA-MM-DD.",
      };
    case "phone":
      return {
        field: "phone",
        code: "INVALID_PHONE",
        messageKey: "oak.errors.fields.invalidPhone",
        userMessageEs: "El teléfono debe tener entre 6 y 30 caracteres válidos.",
      };
    case "emergencyContact":
      return {
        field: "emergencyContact",
        code: "INVALID_EMERGENCY_CONTACT",
        messageKey: "oak.errors.fields.invalidEmergencyContact",
        userMessageEs: "El contacto de emergencia debe tener entre 5 y 160 caracteres válidos.",
      };
    case "clubOrTeam":
      return {
        field: "clubOrTeam",
        code: "INVALID_CLUB_OR_TEAM",
        messageKey: "oak.errors.fields.invalidClubOrTeam",
        userMessageEs: "El club o equipo no puede superar los 120 caracteres válidos.",
      };
    case "alsoSaveToProfile":
      return {
        field: "alsoSaveToProfile",
        code: "INVALID_FLAG",
        messageKey: "oak.errors.fields.invalid",
        userMessageEs: "El indicador de guardado en perfil debe ser booleano.",
      };
    default:
      return {
        field,
        code: "INVALID_FIELD",
        messageKey: "oak.errors.fields.invalid",
        userMessageEs: "El campo indicado no es válido o no está permitido.",
      };
  }
}

function mapZodIssuesToParticipantFieldErrors(
  issues: readonly { code: string; path: readonly PropertyKey[]; keys?: readonly string[] }[],
): RegistrationFieldError[] {
  const seen = new Set<string>();
  const errors: RegistrationFieldError[] = [];

  for (const issue of issues) {
    if (issue.code === "unrecognized_keys" && issue.keys) {
      for (const rawKey of issue.keys) {
        const key = rawKey.slice(0, 80);
        if (!seen.has(key)) {
          seen.add(key);
          errors.push({
            field: key,
            code: "UNKNOWN_FIELD",
            messageKey: "oak.errors.fields.unknown",
            userMessageEs: "El campo indicado no está permitido.",
          });
        }
      }
      continue;
    }

    const field = (issue.path.length > 0 ? issue.path.join(".") : "payload").slice(0, 80);
    if (seen.has(field)) {
      continue;
    }
    seen.add(field);
    errors.push(mapParticipantFieldError(field));
  }

  return errors;
}

export async function saveParticipantStep(
  rawRegistrationId: unknown,
  rawInput: unknown,
  deps: SaveParticipantStepDependencies,
): Promise<RegistrationDetailResponse> {
  const authenticated = assertNonAdminActor(deps.actor);

  if (deps.enforceRateLimit !== false) {
    assertRegistrationWriteRateLimit(
      deps.rateLimiter,
      hashRateLimitIdentifier(`registration-write:${authenticated.userId}`),
    );
  }

  const parsedId = RegistrationIdParamSchema.safeParse(rawRegistrationId);
  if (!parsedId.success) {
    throw registrationMalformedRequestError(
      "El identificador de inscripción no es un UUID válido.",
    );
  }

  if (!isPlainJsonObject(rawInput)) {
    throw registrationMalformedRequestError();
  }

  const blockedKeys = findBlockedD109Keys(rawInput);
  if (blockedKeys.length > 0) {
    throw registrationPolicyLockedByD109Error(
      blockedKeys.map((field) => ({
        field,
        code: "BLOCKED_BY_D1_09",
        messageKey: "oak.errors.fields.blockedByD109",
        userMessageEs: "No envíes DNI, NIE, pasaporte ni datos médicos.",
      })),
    );
  }

  const parsedBody = SaveParticipantStepRequestSchema.safeParse(rawInput);
  if (!parsedBody.success) {
    throw registrationValidationError(
      mapZodIssuesToParticipantFieldErrors(
        parsedBody.error.issues as readonly {
          code: string;
          path: readonly PropertyKey[];
          keys?: readonly string[];
        }[],
      ),
    );
  }

  if (parsedBody.data.birthDate !== null) {
    if (isFutureCalendarDateUtc(parsedBody.data.birthDate, deps.nowUtc)) {
      throw registrationValidationError([
        {
          field: "birthDate",
          code: "FUTURE_BIRTH_DATE",
          messageKey: "oak.errors.fields.futureBirthDate",
          userMessageEs: "La fecha de nacimiento no puede ser futura.",
        },
      ]);
    }

    if (!isAtLeastAgeUtc(parsedBody.data.birthDate, deps.nowUtc, MINIMUM_ADULT_AGE_YEARS)) {
      throw registrationPolicyLockedByD109Error(
        [
          {
            field: "birthDate",
            code: "BLOCKED_BY_D1_09",
            messageKey: "oak.errors.fields.minorBlockedByD109",
            userMessageEs: REGISTRATION_D1_09_MINOR_MESSAGE_ES,
          },
        ],
        REGISTRATION_D1_09_MINOR_MESSAGE_ES,
      );
    }
  }

  const result = await deps.registrationRepository.saveParticipantStep({
    userId: authenticated.userId,
    registrationId: parsedId.data,
    participant: parsedBody.data,
    correlationId: deps.correlationId,
    nowUtc: deps.nowUtc,
  });

  switch (result.kind) {
    case "not_found":
      throw registrationNotFoundError();
    case "forbidden":
      throw registrationForbiddenError();
    case "not_draft":
      throw registrationNotDraftError();
    case "draft_expired":
      throw registrationDraftExpiredError();
    case "saved": {
      const responsePayload = RegistrationDetailResponseSchema.parse(result.detail);
      emitStructuredLog({
        level: "info",
        event: "registration.participant.saved",
        correlationId: deps.correlationId,
        metadataSafe: {
          registrationId: responsePayload.id,
          completedStage: responsePayload.completedStage,
          alsoSaveToProfile: parsedBody.data.alsoSaveToProfile,
          hasBirthDate: parsedBody.data.birthDate !== null,
          hasPhone: parsedBody.data.phone !== null,
          hasClubOrTeam: parsedBody.data.clubOrTeam !== null,
        },
      });
      return responsePayload;
    }
  }
}
