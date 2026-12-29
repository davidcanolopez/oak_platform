import { z } from "zod";
import {
  CURRENCY_EUR,
  EVENT_TIMEZONE_MADRID,
  hasForbiddenControlOrHtmlChars,
  isValidRegistrationCalendarDate,
  isValidRegistrationEventSlug,
  isValidStrictUtcTimestamp,
  REGISTRATION_CODE_RESPONSE_REGEX,
  REGISTRATION_CONSENT_VERSION_MAX_LENGTH,
  REGISTRATION_CONSENT_VERSION_MIN_LENGTH,
  REGISTRATION_STATUSES,
} from "@/modules/registration/domain/registration";

const UuidLowerSchema = z
  .string()
  .pipe(z.uuid())
  .transform((value) => value.toLowerCase());

export const RegistrationIdParamSchema = UuidLowerSchema;
export const RegistrationStatusSchema = z.enum(REGISTRATION_STATUSES);

const RegistrationEmailSchema = z
  .string()
  .transform((value) => value.trim().toLowerCase())
  .pipe(z.string().min(3).max(254).pipe(z.email()));

const RegistrationCalendarDateSchema = z
  .string()
  .refine(
    isValidRegistrationCalendarDate,
    "Date must be a valid calendar date in YYYY-MM-DD format.",
  );

const RegistrationUtcTimestampSchema = z
  .string()
  .refine(isValidStrictUtcTimestamp, "Timestamp must be valid ISO 8601 UTC ending with 'Z'.");

export const MoneyEurCentsBreakdownSchema = z
  .strictObject({
    unitAmountCents: z.number().int().min(0),
    feeCents: z.number().int().min(0),
    totalCents: z.number().int().min(0),
    currency: z.literal(CURRENCY_EUR),
  })
  .refine(
    (value) =>
      Number.isSafeInteger(value.unitAmountCents) &&
      Number.isSafeInteger(value.feeCents) &&
      Number.isSafeInteger(value.totalCents) &&
      Number.isSafeInteger(value.unitAmountCents + value.feeCents) &&
      value.totalCents === value.unitAmountCents + value.feeCents,
    "totalCents must equal unitAmountCents + feeCents within safe integer range.",
  );

export type MoneyEurCentsBreakdown = z.infer<typeof MoneyEurCentsBreakdownSchema>;

export const RegistrationParticipantDtoSchema = z.strictObject({
  id: UuidLowerSchema,
  fullName: z.string().min(1).max(120),
  email: RegistrationEmailSchema,
  birthDate: RegistrationCalendarDateSchema.nullable(),
  phone: z.string().max(30).nullable(),
  emergencyContact: z.string().max(160).nullable(),
  clubOrTeam: z.string().max(120).nullable(),
  documentType: z.null(),
  documentNumber: z.null(),
  anonymizedAtUtc: RegistrationUtcTimestampSchema.nullable(),
});

export type RegistrationParticipantDto = z.infer<typeof RegistrationParticipantDtoSchema>;

export const StartRegistrationDraftRequestSchema = z.strictObject({
  eventId: UuidLowerSchema,
  eventModalityId: UuidLowerSchema,
});

export type StartRegistrationDraftRequest = z.infer<typeof StartRegistrationDraftRequestSchema>;

export const UpdateDraftModalityRequestSchema = z.strictObject({
  eventModalityId: UuidLowerSchema,
});

export type UpdateDraftModalityRequest = z.infer<typeof UpdateDraftModalityRequestSchema>;

const SafeParticipantFullNameSchema = z
  .string()
  .transform((value) => value.trim())
  .pipe(
    z
      .string()
      .min(2)
      .max(120)
      .refine(
        (value) => !hasForbiddenControlOrHtmlChars(value),
        "Full name contains forbidden characters.",
      ),
  );

const OptionalParticipantBirthDateSchema = z
  .union([RegistrationCalendarDateSchema, z.null()])
  .optional()
  .transform((value) => value ?? null);

const OptionalParticipantPhoneSchema = z
  .union([
    z
      .string()
      .transform((value) => value.trim())
      .pipe(
        z
          .string()
          .min(6)
          .max(30)
          .refine(
            (value) => !hasForbiddenControlOrHtmlChars(value),
            "Phone contains forbidden characters.",
          ),
      ),
    z.null(),
  ])
  .optional()
  .transform((value) => value ?? null);

const SafeEmergencyContactSchema = z
  .string()
  .transform((value) => value.trim())
  .pipe(
    z
      .string()
      .min(5)
      .max(160)
      .refine(
        (value) => !hasForbiddenControlOrHtmlChars(value),
        "Emergency contact contains forbidden characters.",
      ),
  );

const OptionalClubOrTeamSchema = z
  .union([
    z
      .string()
      .transform((value) => value.trim())
      .pipe(
        z
          .string()
          .max(120)
          .refine(
            (value) => !hasForbiddenControlOrHtmlChars(value),
            "Club or team contains forbidden characters.",
          ),
      )
      .transform((value) => (value.length === 0 ? null : value)),
    z.null(),
  ])
  .optional()
  .transform((value) => value ?? null);

export const SaveParticipantStepRequestSchema = z.strictObject({
  fullName: SafeParticipantFullNameSchema,
  email: RegistrationEmailSchema,
  birthDate: OptionalParticipantBirthDateSchema,
  phone: OptionalParticipantPhoneSchema,
  emergencyContact: SafeEmergencyContactSchema,
  clubOrTeam: OptionalClubOrTeamSchema,
  alsoSaveToProfile: z.boolean().optional().default(false),
});

export type SaveParticipantStepRequest = z.infer<typeof SaveParticipantStepRequestSchema>;

const ConsentVersionSchema = z
  .string()
  .transform((value) => value.trim())
  .pipe(
    z
      .string()
      .min(REGISTRATION_CONSENT_VERSION_MIN_LENGTH)
      .max(REGISTRATION_CONSENT_VERSION_MAX_LENGTH)
      .refine(
        (value) => !hasForbiddenControlOrHtmlChars(value),
        "Consent version contains forbidden characters.",
      ),
  );

const OptionalConsentVersionSchema = z
  .union([
    z
      .string()
      .transform((value) => value.trim())
      .pipe(
        z
          .string()
          .max(REGISTRATION_CONSENT_VERSION_MAX_LENGTH)
          .refine(
            (value) => !hasForbiddenControlOrHtmlChars(value),
            "Consent version contains forbidden characters.",
          ),
      )
      .transform((value) => (value.length === 0 ? null : value)),
    z.null(),
  ])
  .optional()
  .transform((value) => value ?? null);

export const SubmitReviewStepRequestSchema = z
  .strictObject({
    acceptEventRegulation: z.literal(true),
    regulationConsentVersion: ConsentVersionSchema,
    acceptEventCommunications: z.boolean().optional().default(false),
    communicationsConsentVersion: OptionalConsentVersionSchema,
    knownPriceTierId: z
      .union([UuidLowerSchema, z.null()])
      .optional()
      .transform((value) => value ?? null),
  })
  .superRefine((value, ctx) => {
    if (
      value.acceptEventCommunications &&
      (value.communicationsConsentVersion === null ||
        value.communicationsConsentVersion.length < REGISTRATION_CONSENT_VERSION_MIN_LENGTH)
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["communicationsConsentVersion"],
        message: "Communications consent version is required when accepting communications.",
      });
      return;
    }

    if (
      value.communicationsConsentVersion !== null &&
      value.communicationsConsentVersion.length < REGISTRATION_CONSENT_VERSION_MIN_LENGTH
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["communicationsConsentVersion"],
        message: "Communications consent version must be at least 2 characters.",
      });
    }
  });

export type SubmitReviewStepRequest = z.infer<typeof SubmitReviewStepRequestSchema>;

export const CancelRegistrationRequestSchema = z.strictObject({
  reason: z
    .string()
    .transform((value) => value.trim())
    .pipe(
      z
        .string()
        .min(3)
        .max(300)
        .refine(
          (value) => !hasForbiddenControlOrHtmlChars(value),
          "Cancel reason contains forbidden characters.",
        ),
    )
    .optional(),
});

export type CancelRegistrationRequest = z.infer<typeof CancelRegistrationRequestSchema>;

export const ConfirmFreeRegistrationRequestSchema = z.strictObject({
  knownPriceTierId: UuidLowerSchema,
});

export type ConfirmFreeRegistrationRequest = z.infer<typeof ConfirmFreeRegistrationRequestSchema>;

export const RegistrationDetailResponseSchema = z.strictObject({
  id: UuidLowerSchema,
  registrationCode: z.string().regex(REGISTRATION_CODE_RESPONSE_REGEX),
  userId: UuidLowerSchema,
  eventId: UuidLowerSchema,
  eventSlug: z
    .string()
    .min(3)
    .max(100)
    .refine(isValidRegistrationEventSlug, "Event slug must be valid kebab-case."),
  eventTitle: z.string().min(1),
  eventStartsAtUtc: RegistrationUtcTimestampSchema,
  eventTimezone: z.literal(EVENT_TIMEZONE_MADRID),
  eventModalityId: UuidLowerSchema,
  modalityName: z.string().min(1),
  priceTierId: UuidLowerSchema,
  status: RegistrationStatusSchema,
  completedStage: z.number().int().min(1).max(4),
  pricing: MoneyEurCentsBreakdownSchema,
  priceChangedSinceDraft: z.boolean(),
  draftExpiresAtUtc: RegistrationUtcTimestampSchema.nullable(),
  reservedUntilUtc: RegistrationUtcTimestampSchema.nullable(),
  confirmedAtUtc: RegistrationUtcTimestampSchema.nullable(),
  createdAtUtc: RegistrationUtcTimestampSchema,
  updatedAtUtc: RegistrationUtcTimestampSchema,
  participant: RegistrationParticipantDtoSchema.nullable(),
});

export type RegistrationDetailResponse = z.infer<typeof RegistrationDetailResponseSchema>;
