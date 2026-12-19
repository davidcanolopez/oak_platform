import { z } from "zod";
import { ActiveOrganizationContextDtoSchema, OrgRoleSchema } from "@/shared/contracts/auth";
import { MEMBERSHIP_STATUSES } from "@/modules/organization/domain/membership";

export const MembershipStatusSchema = z.enum(MEMBERSHIP_STATUSES);

const InvitationEmailSchema = z.string().trim().min(3).max(254).pipe(z.email());

export const OrganizationIdParamSchema = z.uuid();
export const MembershipIdParamSchema = z.uuid();

export const AcceptInvitationRequestSchema = z.strictObject({
  token: z.string().trim().min(32).max(256),
});

export type AcceptInvitationRequest = z.infer<typeof AcceptInvitationRequestSchema>;

export const AcceptInvitationResponseSchema = z.strictObject({
  membershipId: z.uuid(),
  organizationId: z.uuid(),
  orgRole: OrgRoleSchema,
  status: z.literal("ACTIVE"),
  acceptedAtUtc: z.string().min(10).max(40),
  redirectTo: z.literal("/pro"),
});

export type AcceptInvitationResponse = z.infer<typeof AcceptInvitationResponseSchema>;

export const InviteMemberRequestSchema = z.strictObject({
  invitedEmail: InvitationEmailSchema,
  orgRole: OrgRoleSchema,
});

export type InviteMemberRequest = z.infer<typeof InviteMemberRequestSchema>;

export const OrganizationMembershipSummarySchema = z.strictObject({
  id: z.uuid(),
  organizationId: z.uuid(),
  userId: z.uuid().nullable(),
  orgRole: OrgRoleSchema,
  status: MembershipStatusSchema,
  invitedEmail: InvitationEmailSchema.nullable().optional(),
  invitationExpiresAtUtc: z.string().nullable(),
  acceptedAtUtc: z.string().nullable(),
  revokedAtUtc: z.string().nullable(),
});

export type OrganizationMembershipSummaryDto = z.infer<typeof OrganizationMembershipSummarySchema>;

export const ProPaginationQuerySchema = z.strictObject({
  pagina: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(25),
});

export type ProPaginationQuery = z.infer<typeof ProPaginationQuerySchema>;

export const OrganizationMemberListResponseSchema = z.strictObject({
  items: z.array(OrganizationMembershipSummarySchema).max(50),
  pagina: z.number().int().min(1),
  pageSize: z.number().int().min(1).max(50),
  totalItems: z.number().int().min(0),
});

export type OrganizationMemberListResponse = z.infer<typeof OrganizationMemberListResponseSchema>;

export const PublicOrganizationSummarySchema = z.strictObject({
  id: z.uuid(),
  slug: z.string().min(3).max(100),
  displayName: z.string().min(1).max(200),
  municipality: z.string().min(1).max(120),
});

export type PublicOrganizationSummaryDto = z.infer<typeof PublicOrganizationSummarySchema>;

export const ActiveOrganizationListResponseSchema = z.strictObject({
  items: z.array(ActiveOrganizationContextDtoSchema),
});
