import { emitStructuredLog } from "@/modules/audit-observability";
import { hashRateLimitIdentifier, type AuthRateLimiter } from "@/modules/identity";
import type { ActorContext } from "@/modules/identity/domain/actor";
import { parseSchemaOrThrow } from "@/shared/contracts/http-errors";
import {
  MembershipIdParamSchema,
  OrganizationIdParamSchema,
  type OrganizationMembershipSummaryDto,
} from "@/shared/contracts/organization";
import { orgRateLimitExceededError } from "../domain/organization-errors";
import { assertProSpaceEligibleActor } from "../domain/rbac-policy";
import type { OrganizationRepository } from "../infrastructure/organization-repository";
import { PRO_WRITE_RATE_LIMIT } from "./invite-member";
import { requireOrgMembership } from "./require-org-membership";

export interface RevokeMemberDependencies {
  readonly actor: ActorContext;
  readonly organizationRepository: OrganizationRepository;
  readonly rateLimiter: AuthRateLimiter;
  readonly correlationId: string;
  readonly nowUtc?: Date;
}

export async function revokeOrganizationMember(
  organizationId: string,
  membershipId: string,
  deps: RevokeMemberDependencies,
): Promise<OrganizationMembershipSummaryDto> {
  const validOrgId = parseSchemaOrThrow(OrganizationIdParamSchema, organizationId);
  const validMembershipId = parseSchemaOrThrow(MembershipIdParamSchema, membershipId);
  const actor = assertProSpaceEligibleActor(deps.actor);

  const rlKey = hashRateLimitIdentifier(`pro-write:${actor.userId}`);
  const rlResult = deps.rateLimiter.consume(rlKey, PRO_WRITE_RATE_LIMIT);
  if (!rlResult.allowed) {
    throw orgRateLimitExceededError(rlResult.retryAfterSeconds);
  }

  await requireOrgMembership(actor, validOrgId, "org:members:revoke", {
    organizationRepository: deps.organizationRepository,
  });

  const nowUtc = deps.nowUtc ?? new Date();
  const revoked = await deps.organizationRepository.revokeMembership({
    organizationId: validOrgId,
    membershipId: validMembershipId,
    actorUserId: actor.userId,
    correlationId: deps.correlationId,
    nowUtc,
  });

  emitStructuredLog({
    level: "info",
    event: "organization.membership.revoked",
    correlationId: deps.correlationId,
    metadataSafe: {
      organizationId: revoked.organizationId,
      membershipId: revoked.id,
      orgRole: revoked.orgRole,
    },
  });

  return {
    id: revoked.id,
    organizationId: revoked.organizationId,
    userId: revoked.userId,
    orgRole: revoked.orgRole,
    status: revoked.status,
    invitedEmail: null,
    invitationExpiresAtUtc: null,
    acceptedAtUtc: revoked.acceptedAtUtc,
    revokedAtUtc: revoked.revokedAtUtc,
  };
}

export interface ExpireInvitationsDependencies {
  readonly organizationRepository: OrganizationRepository;
  readonly correlationId: string;
  readonly nowUtc?: Date;
}

export async function expireStaleInvitations(
  deps: ExpireInvitationsDependencies,
): Promise<{ readonly expiredCount: number }> {
  const nowUtc = deps.nowUtc ?? new Date();
  const expiredCount = await deps.organizationRepository.expireStaleInvitations({
    correlationId: deps.correlationId,
    nowUtc,
  });

  emitStructuredLog({
    level: "info",
    event: "organization.invitations.expired",
    correlationId: deps.correlationId,
    metadataSafe: {
      expiredCount,
    },
  });

  return { expiredCount };
}
