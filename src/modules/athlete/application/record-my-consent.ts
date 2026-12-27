import { z } from "zod";
import { emitStructuredLog } from "@/modules/audit-observability";
import {
  assertNonAdminActor,
  hashRateLimitIdentifier,
  type ActorContext,
  type AuthRateLimiter,
} from "@/modules/identity";
import {
  ConsentRecordDtoSchema,
  RecordConsentRequestSchema,
  type ConsentRecordDto,
} from "@/shared/contracts/athlete";
import {
  athleteForbiddenError,
  athleteMalformedRequestError,
  athleteValidationError,
  type AthleteFieldError,
} from "../domain/athlete-errors";
import { isPlainJsonObject } from "../domain/athlete-profile";
import { buildConsentEvidenceContext } from "../domain/consent";
import { assertAthleteWriteRateLimit } from "../infrastructure/athlete-rate-limiter";
import type { AthleteRepository } from "../infrastructure/athlete-repository";

export interface RecordMyConsentDependencies {
  readonly actor: ActorContext;
  readonly athleteRepository: AthleteRepository;
  readonly rateLimiter: AuthRateLimiter;
  readonly correlationId: string;
  readonly nowUtc: Date;
  readonly enforceRateLimit?: boolean;
}

function mapConsentFieldError(field: string): AthleteFieldError {
  switch (field) {
    case "purpose":
      return {
        field: "purpose",
        code: "INVALID_CONSENT_PURPOSE",
        messageKey: "oak.errors.fields.invalidConsentPurpose",
        userMessageEs: "La finalidad del consentimiento indicada no es válida.",
      };
    case "consentVersion":
      return {
        field: "consentVersion",
        code: "INVALID_CONSENT_VERSION",
        messageKey: "oak.errors.fields.invalidConsentVersion",
        userMessageEs: "La versión de consentimiento debe tener entre 2 y 40 caracteres válidos.",
      };
    case "granted":
      return {
        field: "granted",
        code: "INVALID_CONSENT_GRANTED",
        messageKey: "oak.errors.fields.invalidConsentGranted",
        userMessageEs: "Debes indicar si otorgas o revocas el consentimiento.",
      };
    case "registrationId":
      return {
        field: "registrationId",
        code: "INVALID_REGISTRATION_ID",
        messageKey: "oak.errors.fields.invalidRegistrationId",
        userMessageEs: "El identificador de inscripción indicado no es válido.",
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

function mapZodIssuesToConsentFieldErrors(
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
    errors.push(mapConsentFieldError(field));
  }

  return errors;
}

export async function recordMyConsent(
  rawInput: unknown,
  deps: RecordMyConsentDependencies,
): Promise<ConsentRecordDto> {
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

  const parsed = RecordConsentRequestSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw athleteValidationError(mapZodIssuesToConsentFieldErrors(parsed.error.issues));
  }

  const evidenceContext = buildConsentEvidenceContext(deps.correlationId);
  const result = await deps.athleteRepository.insertConsent({
    userId: authenticated.userId,
    registrationId: parsed.data.registrationId,
    purpose: parsed.data.purpose,
    consentVersion: parsed.data.consentVersion,
    granted: parsed.data.granted,
    actedAtUtc: deps.nowUtc.toISOString(),
    evidenceContext,
    correlationId: deps.correlationId,
  });

  if (result.kind === "forbidden_registration") {
    throw athleteForbiddenError(
      "No tienes permisos para asociar un consentimiento a la inscripción indicada.",
    );
  }

  const responsePayload = ConsentRecordDtoSchema.parse(result.record);

  emitStructuredLog({
    level: "info",
    event: "athlete.consent.recorded",
    correlationId: deps.correlationId,
    metadataSafe: {
      actorScope: "AUTHENTICATED",
      purpose: responsePayload.purpose,
      consentVersion: responsePayload.consentVersion,
      granted: responsePayload.granted,
      hasRegistrationId: responsePayload.registrationId !== null,
    },
  });

  return responsePayload;
}
