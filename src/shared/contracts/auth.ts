import { z } from "zod";
import { ORG_ROLES, PLATFORM_ROLES } from "@/modules/identity/domain/actor";
import {
  SAFE_RETURN_TO_MAX_LENGTH,
  validateSafeInternalReturnTo,
} from "@/modules/identity/domain/return-to";

export const PlatformRoleSchema = z.enum(PLATFORM_ROLES);
export const OrgRoleSchema = z.enum(ORG_ROLES);

export const SafeInternalReturnToSchema = z
  .string()
  .min(1)
  .max(SAFE_RETURN_TO_MAX_LENGTH)
  .superRefine((value, ctx) => {
    const validation = validateSafeInternalReturnTo(value);
    if (!validation.valid) {
      ctx.addIssue({
        code: "custom",
        message: "Invalid internal returnTo path.",
      });
    }
  });

const EmailInputSchema = z.string().trim().min(3).max(254).pipe(z.email());

export const RegisterAthleteRequestSchema = z.strictObject({
  email: EmailInputSchema,
  password: z.string().min(12).max(128),
  acceptPrivacyPolicy: z.literal(true),
  privacyConsentVersion: z.string().trim().min(2).max(40),
  returnTo: SafeInternalReturnToSchema.optional(),
});

export type RegisterAthleteRequest = z.infer<typeof RegisterAthleteRequestSchema>;

export const PendingFavouriteIntentSchema = z.strictObject({
  type: z.literal("FAVOURITE_SAVE"),
  eventId: z.uuid(),
});

export const LoginPasswordRequestSchema = z.strictObject({
  email: EmailInputSchema,
  password: z.string().min(1).max(128),
  returnTo: SafeInternalReturnToSchema.optional(),
  pendingIntent: PendingFavouriteIntentSchema.optional(),
});

export type LoginPasswordRequest = z.infer<typeof LoginPasswordRequestSchema>;

export const PasswordRecoveryRequestSchema = z.strictObject({
  email: EmailInputSchema,
});

export type PasswordRecoveryRequest = z.infer<typeof PasswordRecoveryRequestSchema>;

export const ReauthenticateSessionRequestSchema = z.strictObject({
  password: z.string().min(1).max(128),
});

export type ReauthenticateSessionRequest = z.infer<typeof ReauthenticateSessionRequestSchema>;

export const NeutralAuthNoticeResponseSchema = z.strictObject({
  status: z.literal("ACCEPTED_NEUTRAL"),
  messageEs: z.string().min(3).max(400),
  safeReturnTo: SafeInternalReturnToSchema.optional(),
});

export type NeutralAuthNoticeResponse = z.infer<typeof NeutralAuthNoticeResponseSchema>;

export const LoginSuccessResponseSchema = z.strictObject({
  authenticated: z.literal(true),
  redirectTo: SafeInternalReturnToSchema,
  favouriteIntentApplied: z.boolean(),
});

export type LoginSuccessResponse = z.infer<typeof LoginSuccessResponseSchema>;

export const LogoutResponseSchema = z.strictObject({
  authenticated: z.literal(false),
  redirectTo: z.literal("/"),
});

export type LogoutResponse = z.infer<typeof LogoutResponseSchema>;

export const ActiveOrganizationContextDtoSchema = z.strictObject({
  organizationId: z.uuid(),
  slug: z.string().min(3).max(100),
  displayName: z.string().min(1).max(200),
  orgRole: OrgRoleSchema,
});

export type ActiveOrganizationContextDto = z.infer<typeof ActiveOrganizationContextDtoSchema>;

export const ActorSessionResponseSchema = z.strictObject({
  authenticated: z.boolean(),
  userId: z.uuid().nullable(),
  platformRole: PlatformRoleSchema.nullable(),
  mfaVerified: z.boolean(),
  recentAuthValid: z.boolean(),
  showProSwitcher: z.boolean(),
  activeOrganizations: z.array(ActiveOrganizationContextDtoSchema),
});

export type ActorSessionResponse = z.infer<typeof ActorSessionResponseSchema>;

export const ReauthenticateSessionResponseSchema = z.strictObject({
  reauthenticated: z.literal(true),
  lastAuthAtUtc: z.string(),
  recentAuthValid: z.literal(true),
  recentAuthExpiresAtUtc: z.string(),
});

export type ReauthenticateSessionResponse = z.infer<typeof ReauthenticateSessionResponseSchema>;
