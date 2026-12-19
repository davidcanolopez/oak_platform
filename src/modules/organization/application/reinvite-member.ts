import { emitStructuredLog } from "@/modules/audit-observability";
import { hashRateLimitIdentifier, type AuthRateLimiter } from "@/modules/identity";
import type { ActorContext } from "@/modules/identity/domain/actor";
import { parseSchemaOrThrow } from "@/shared/contracts/http-errors";
import {
  InviteMemberRequestSchema,
  MembershipIdParamSchema,
  OrganizationIdParamSchema,
  type OrganizationMembershipSummaryDto,
} from "@/shared/contracts/organization";
import { orgRateLimitExceededError } from "../domain/organization-errors";
import { assertProSpaceEligibleActor } from "../domain/rbac-policy";
import {
  generateInvitationToken,
  hashInvitationTokenSha256,
  type OrganizationRepository,
} from "../infrastructure/organization-repository";
import { PRO_WRITE_RATE_LIMIT, type InvitationDispatcher } from "./invite-member";
import { requireOrgMembership } from "./require-org-membership";

export interface ReinviteMemberDependencies {
  readonly actor: ActorContext;
  readonly organizationRepository: OrganizationRepository;
  readonly rateLimiter: AuthRateLimiter;
  readonly correlationId: string;
  readonly nowUtc?: Date;
  readonly invitationDispatcher?: InvitationDispatcher;
}

export async function reinviteRevokedMember(
  organizationId: string,
  membershipId: string,
  rawInput: unknown,
  deps: ReinviteMemberDependencies,
): Promise<OrganizationMembershipSummaryDto> {
  const validOrgId = parseSchemaOrThrow(OrganizationIdParamSchema, organizationId);
  const validMembershipId = parseSchemaOrThrow(MembershipIdParamSchema, membershipId);
  const actor = assertProSpaceEligibleActor(deps.actor);

  const rlKey = hashRateLimitIdentifier(`pro-write:${actor.userId}`);
  const rlResult = deps.rateLimiter.consume(rlKey, PRO_WRITE_RATE_LIMIT);
  if (!rlResult.allowed) {
    throw orgRateLimitExceededError(rlResult.retryAfterSeconds);
  }

  await requireOrgMembership(actor, validOrgId, "org:members:reinvite", {
    organizationRepository: deps.organizationRepository,
  });

  const payload = parseSchemaOrThrow(InviteMemberRequestSchema, rawInput);
  const nowUtc = deps.nowUtc ?? new Date();
  const rawToken = generateInvitationToken();
  const tokenHash = hashInvitationTokenSha256(rawToken);

  const reinvited = await deps.organizationRepository.reinviteMembership({
    organizationId: validOrgId,
    membershipId: validMembershipId,
    actorUserId: actor.userId,
    orgRole: payload.orgRole,
    invitedEmail: payload.invitedEmail,
    invitationTokenHash: tokenHash,
    correlationId: deps.correlationId,
    nowUtc,
  });

  if (deps.invitationDispatcher && reinvited.invitationExpiresAtUtc) {
    await deps.invitationDispatcher({
      membershipId: reinvited.id,
      organizationId: reinvited.organizationId,
      orgRole: reinvited.orgRole,
      invitedEmail: payload.invitedEmail.trim().toLowerCase(),
      rawToken,
      expiresAtUtc: reinvited.invitationExpiresAtUtc,
      correlationId: deps.correlationId,
    });
  }

  emitStructuredLog({
    level: "info",
    event: "organization.membership.reinvited",
    correlationId: deps.correlationId,
    metadataSafe: {
      organizationId: reinvited.organizationId,
      membershipId: reinvited.id,
      orgRole: reinvited.orgRole,
    },
  });

  return {
    id: reinvited.id,
    organizationId: reinvited.organizationId,
    userId: reinvited.userId,
    orgRole: reinvited.orgRole,
    status: reinvited.status,
    invitedEmail: reinvited.invitedEmail,
    invitationExpiresAtUtc: reinvited.invitationExpiresAtUtc,
    acceptedAtUtc: reinvited.acceptedAtUtc,
    revokedAtUtc: reinvited.revokedAtUtc,
  };
}
