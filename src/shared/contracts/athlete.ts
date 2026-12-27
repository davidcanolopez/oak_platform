import { z } from "zod";
import {
  ATHLETE_DISCIPLINES,
  ATHLETE_LEVELS,
  D1_09_LOCK_STATUS,
  dedupeDisciplines,
  DEFAULT_PREFERRED_DISCIPLINES,
  hasControlOrHtmlChars,
  isValidIsoCalendarDate,
  isValidMadridMunicipality,
} from "@/modules/athlete/domain/athlete-profile";
import {
  CONSENT_PURPOSES,
  CONSENT_VERSION_MAX_LENGTH,
  CONSENT_VERSION_MIN_LENGTH,
  isStrictUtcTimestamp,
} from "@/modules/athlete/domain/consent";

export const AthleteDisciplineSchema = z.enum(ATHLETE_DISCIPLINES);
export const AthleteLevelSchema = z.enum(ATHLETE_LEVELS);
export const ConsentPurposeSchema = z.enum(CONSENT_PURPOSES);

export const AthleteMadridMunicipalitySchema = z
  .string()
  .min(3)
  .max(60)
  .refine(
    isValidMadridMunicipality,
    "Municipality must belong to the Community of Madrid allowlist.",
  );

export const AthleteIsoCalendarDateSchema = z
  .string()
  .refine(isValidIsoCalendarDate, "Date must be a valid calendar date in YYYY-MM-DD format.");

export const AthleteUtcTimestampSchema = z
  .string()
  .refine(isStrictUtcTimestamp, "Timestamp must be valid ISO 8601 UTC ending with 'Z'.");

const SafeFullNameSchema = z
  .string()
  .transform((value) => value.trim())
  .pipe(
    z
      .string()
      .min(2)
      .max(120)
      .refine((value) => !hasControlOrHtmlChars(value), "Full name contains forbidden characters."),
  );

const OptionalPhoneSchema = z
  .union([
    z
      .string()
      .transform((value) => value.trim())
      .pipe(
        z
          .string()
          .min(6)
          .max(30)
          .refine((value) => !hasControlOrHtmlChars(value), "Phone contains forbidden characters."),
      ),
    z.null(),
  ])
  .optional()
  .transform((value) => value ?? null);

const OptionalMunicipalitySchema = z
  .union([
    z
      .string()
      .transform((value) => value.trim())
      .pipe(AthleteMadridMunicipalitySchema),
    z.null(),
  ])
  .optional()
  .transform((value) => value ?? null);

const OptionalEmergencyContactNameSchema = z
  .union([
    z
      .string()
      .transform((value) => value.trim())
      .pipe(
        z
          .string()
          .max(120)
          .refine(
            (value) => !hasControlOrHtmlChars(value),
            "Emergency contact name contains forbidden characters.",
          ),
      )
      .transform((value) => (value.length === 0 ? null : value)),
    z.null(),
  ])
  .optional()
  .transform((value) => value ?? null);

const OptionalEmergencyContactPhoneSchema = z
  .union([
    z
      .string()
      .transform((value) => value.trim())
      .pipe(
        z
          .string()
          .max(30)
          .refine(
            (value) => !hasControlOrHtmlChars(value),
            "Emergency contact phone contains forbidden characters.",
          ),
      )
      .transform((value) => (value.length === 0 ? null : value)),
    z.null(),
  ])
  .optional()
  .transform((value) => value ?? null);

const OptionalBirthDateSchema = z
  .union([AthleteIsoCalendarDateSchema, z.null()])
  .optional()
  .transform((value) => value ?? null);

const OptionalPreferredDisciplinesSchema = z
  .array(AthleteDisciplineSchema)
  .min(1)
  .max(2)
  .optional()
  .transform((value) =>
    value === undefined ? [...DEFAULT_PREFERRED_DISCIPLINES] : dedupeDisciplines(value),
  );

const OptionalPreferredLevelSchema = z
  .union([AthleteLevelSchema, z.null()])
  .optional()
  .transform((value) => value ?? null);

export const UpdateAthleteProfileRequestSchema = z.strictObject({
  fullName: SafeFullNameSchema,
  birthDate: OptionalBirthDateSchema,
  phone: OptionalPhoneSchema,
  municipality: OptionalMunicipalitySchema,
  emergencyContactName: OptionalEmergencyContactNameSchema,
  emergencyContactPhone: OptionalEmergencyContactPhoneSchema,
  preferredDisciplines: OptionalPreferredDisciplinesSchema,
  preferredLevel: OptionalPreferredLevelSchema,
});

export type UpdateAthleteProfileRequest = z.infer<typeof UpdateAthleteProfileRequestSchema>;

export const AthleteProfileResponseSchema = z.strictObject({
  userId: z.uuid(),
  fullName: z.string().min(1).max(120),
  birthDate: AthleteIsoCalendarDateSchema.nullable(),
  phone: z.string().max(30).nullable(),
  municipality: AthleteMadridMunicipalitySchema.nullable(),
  emergencyContactName: z.string().max(120).nullable(),
  emergencyContactPhone: z.string().max(30).nullable(),
  preferredDisciplines: z.array(AthleteDisciplineSchema).min(1).max(2),
  preferredLevel: AthleteLevelSchema.nullable(),
  documentType: z.null(),
  documentNumber: z.null(),
  d109LockStatus: z.literal(D1_09_LOCK_STATUS),
});

export type AthleteProfileResponse = z.infer<typeof AthleteProfileResponseSchema>;

export const RecordConsentRequestSchema = z.strictObject({
  purpose: ConsentPurposeSchema,
  consentVersion: z
    .string()
    .transform((value) => value.trim())
    .pipe(
      z
        .string()
        .min(CONSENT_VERSION_MIN_LENGTH)
        .max(CONSENT_VERSION_MAX_LENGTH)
        .refine(
          (value) => !hasControlOrHtmlChars(value),
          "Consent version contains forbidden characters.",
        ),
    ),
  granted: z.boolean(),
  registrationId: z
    .union([
      z
        .string()
        .pipe(z.uuid())
        .transform((value) => value.toLowerCase()),
      z.null(),
    ])
    .optional()
    .transform((value) => value ?? null),
});

export type RecordConsentRequest = z.infer<typeof RecordConsentRequestSchema>;

export const ConsentRecordDtoSchema = z.strictObject({
  id: z.uuid(),
  userId: z.uuid(),
  registrationId: z.uuid().nullable(),
  purpose: ConsentPurposeSchema,
  consentVersion: z.string().min(1),
  granted: z.boolean(),
  actedAtUtc: AthleteUtcTimestampSchema,
  evidenceContext: z.string(),
});

export type ConsentRecordDto = z.infer<typeof ConsentRecordDtoSchema>;

export const ConsentListResponseSchema = z.strictObject({
  items: z.array(ConsentRecordDtoSchema),
});

export type ConsentListResponse = z.infer<typeof ConsentListResponseSchema>;
