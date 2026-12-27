import { z } from "zod";
import { emitStructuredLog } from "@/modules/audit-observability";
import {
  assertNonAdminActor,
  hashRateLimitIdentifier,
  type ActorContext,
  type AuthRateLimiter,
} from "@/modules/identity";
import {
  AthleteProfileResponseSchema,
  UpdateAthleteProfileRequestSchema,
  type AthleteProfileResponse,
} from "@/shared/contracts/athlete";
import {
  athleteMalformedRequestError,
  athletePolicyLockedByD109Error,
  athleteValidationError,
  D1_09_MINOR_PROFILE_MESSAGE_ES,
  type AthleteFieldError,
} from "../domain/athlete-errors";
import {
  findBlockedD109Keys,
  isAtLeastAgeUtc,
  isFutureCalendarDateUtc,
  isPlainJsonObject,
  MINIMUM_ADULT_AGE_YEARS,
} from "../domain/athlete-profile";
import { assertAthleteWriteRateLimit } from "../infrastructure/athlete-rate-limiter";
import type { AthleteRepository } from "../infrastructure/athlete-repository";

export interface UpdateMyProfileDependencies {
  readonly actor: ActorContext;
  readonly athleteRepository: AthleteRepository;
  readonly rateLimiter: AuthRateLimiter;
  readonly correlationId: string;
  readonly nowUtc: Date;
  readonly enforceRateLimit?: boolean;
}

function mapProfileFieldError(field: string): AthleteFieldError {
  switch (field) {
    case "fullName":
      return {
        field: "fullName",
        code: "INVALID_FULL_NAME",
        messageKey: "oak.errors.fields.invalidFullName",
        userMessageEs: "El nombre completo debe tener entre 2 y 120 caracteres válidos.",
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
    case "municipality":
      return {
        field: "municipality",
        code: "INVALID_MUNICIPALITY",
        messageKey: "oak.errors.fields.invalidMunicipality",
        userMessageEs: "Selecciona un municipio permitido de la Comunidad de Madrid.",
      };
    case "emergencyContactName":
      return {
        field: "emergencyContactName",
        code: "INVALID_EMERGENCY_CONTACT_NAME",
        messageKey: "oak.errors.fields.invalidEmergencyContactName",
        userMessageEs: "El nombre de contacto de emergencia no es válido (máximo 120 caracteres).",
      };
    case "emergencyContactPhone":
      return {
        field: "emergencyContactPhone",
        code: "INVALID_EMERGENCY_CONTACT_PHONE",
        messageKey: "oak.errors.fields.invalidEmergencyContactPhone",
        userMessageEs: "El teléfono de contacto de emergencia no es válido (máximo 30 caracteres).",
      };
    case "preferredDisciplines":
      return {
        field: "preferredDisciplines",
        code: "INVALID_PREFERRED_DISCIPLINES",
        messageKey: "oak.errors.fields.invalidPreferredDisciplines",
        userMessageEs: "Selecciona entre 1 y 2 disciplinas válidas (trail o running).",
      };
    case "preferredLevel":
      return {
        field: "preferredLevel",
        code: "INVALID_PREFERRED_LEVEL",
        messageKey: "oak.errors.fields.invalidPreferredLevel",
        userMessageEs: "El nivel preferido debe ser INICIACION, MEDIO o AVANZADO.",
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

function mapZodIssuesToProfileFieldErrors(
  issues: readonly z.core.$ZodIssue[],
): AthleteFieldError[] {
  const seen = new Set<string>();
  const errors: AthleteFieldError[] = [];

  for (const issue of issues) {
    if (issue.code === "unrecognized_keys") {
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
    errors.push(mapProfileFieldError(field));
  }

  return errors;
}

export async function updateMyProfile(
  rawInput: unknown,
  deps: UpdateMyProfileDependencies,
): Promise<AthleteProfileResponse> {
  const authenticated = assertNonAdminActor(deps.actor);

  if (deps.enforceRateLimit !== false) {
    assertAthleteWriteRateLimit(
      deps.rateLimiter,
      hashRateLimitIdentifier(`athlete-write:${authenticated.userId}`),
    );
  }

  if (!isPlainJsonObject(rawInput)) {
    throw athleteMalformedRequestError();
  }

  const blockedKeys = findBlockedD109Keys(rawInput);
  if (blockedKeys.length > 0) {
    throw athletePolicyLockedByD109Error(
      blockedKeys.map((field) => ({
        field,
        code: "BLOCKED_BY_D1_09",
        messageKey: "oak.errors.fields.blockedByD109",
        userMessageEs: "No envíes DNI, NIE, pasaporte ni datos médicos.",
      })),
    );
  }

  const parsed = UpdateAthleteProfileRequestSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw athleteValidationError(mapZodIssuesToProfileFieldErrors(parsed.error.issues));
  }

  if (parsed.data.birthDate !== null) {
    if (isFutureCalendarDateUtc(parsed.data.birthDate, deps.nowUtc)) {
      throw athleteValidationError([
        {
          field: "birthDate",
          code: "FUTURE_BIRTH_DATE",
          messageKey: "oak.errors.fields.futureBirthDate",
          userMessageEs: "La fecha de nacimiento no puede ser futura.",
        },
      ]);
    }

    if (!isAtLeastAgeUtc(parsed.data.birthDate, deps.nowUtc, MINIMUM_ADULT_AGE_YEARS)) {
      throw athletePolicyLockedByD109Error(
        [
          {
            field: "birthDate",
            code: "BLOCKED_BY_D1_09",
            messageKey: "oak.errors.fields.minorBlockedByD109",
            userMessageEs: D1_09_MINOR_PROFILE_MESSAGE_ES,
          },
        ],
        D1_09_MINOR_PROFILE_MESSAGE_ES,
      );
    }
  }

  const saved = await deps.athleteRepository.upsertProfile({
    userId: authenticated.userId,
    profile: parsed.data,
    correlationId: deps.correlationId,
    nowUtc: deps.nowUtc.toISOString(),
  });

  const responsePayload = AthleteProfileResponseSchema.parse(saved);

  emitStructuredLog({
    level: "info",
    event: "athlete.profile.updated",
    correlationId: deps.correlationId,
    metadataSafe: {
      actorScope: "AUTHENTICATED",
      disciplinesCount: responsePayload.preferredDisciplines.length,
      hasLevel: responsePayload.preferredLevel !== null,
      hasMunicipality: responsePayload.municipality !== null,
      d109LockStatus: responsePayload.d109LockStatus,
    },
  });

  return responsePayload;
}
