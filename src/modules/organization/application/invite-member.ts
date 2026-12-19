import { emitStructuredLog } from "@/modules/audit-observability";
import {
  hashRateLimitIdentifier,
  type AuthRateLimiter,
  type RateLimitPolicy,
} from "@/modules/identity";
import type { ActorContext, OrgRole } from "@/modules/identity/domain/actor";
import { parseSchemaOrThrow } from "@/shared/contracts/http-errors";
import {
  InviteMemberRequestSchema,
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
import { requireOrgMembership } from "./require-org-membership";

export const PRO_WRITE_RATE_LIMIT: RateLimitPolicy = {
  policyId: "pro-write-20rpm",
  maxRequests: 20,
  windowMs: 60_000,
};

export interface InvitationDispatchPayload {
  readonly membershipId: string;
  readonly organizationId: string;
  readonly orgRole: OrgRole;
  readonly invitedEmail: string;
  readonly rawToken: string;
  readonly expiresAtUtc: string;
  readonly correlationId: string;
}

export type InvitationDispatcher = (payload: InvitationDispatchPayload) => Promise<void>;

export interface InviteMemberDependencies {
  readonly actor: ActorContext;
  readonly organizationRepository: OrganizationRepository;
  readonly rateLimiter: AuthRateLimiter;
  readonly correlationId: string;
  readonly nowUtc?: Date;
  readonly invitationDispatcher?: InvitationDispatcher;
}

export async function inviteOrganizationMember(
  organizationId: string,
  rawInput: unknown,
  deps: InviteMemberDependencies,
): Promise<OrganizationMembershipSummaryDto> {
  const validOrgId = parseSchemaOrThrow(OrganizationIdParamSchema, organizationId);
  const actor = assertProSpaceEligibleActor(deps.actor);

  const rlKey = hashRateLimitIdentifier(`pro-write:${actor.userId}`);
  const rlResult = deps.rateLimiter.consume(rlKey, PRO_WRITE_RATE_LIMIT);
  if (!rlResult.allowed) {
    throw orgRateLimitExceededError(rlResult.retryAfterSeconds);
  }

  await requireOrgMembership(actor, validOrgId, "org:members:invite", {
    organizationRepository: deps.organizationRepository,
  });

  const payload = parseSchemaOrThrow(InviteMemberRequestSchema, rawInput);
  const nowUtc = deps.nowUtc ?? new Date();
  const rawToken = generateInvitationToken();
  const tokenHash = hashInvitationTokenSha256(rawToken);

  const created = await deps.organizationRepository.createInvitation({
    organizationId: validOrgId,
    actorUserId: actor.userId,
    orgRole: payload.orgRole,
    invitedEmail: payload.invitedEmail,
    invitationTokenHash: tokenHash,
    correlationId: deps.correlationId,
    nowUtc,
  });

  if (deps.invitationDispatcher && created.invitationExpiresAtUtc) {
    await deps.invitationDispatcher({
      membershipId: created.id,
      organizationId: created.organizationId,
      orgRole: created.orgRole,
      invitedEmail: payload.invitedEmail.trim().toLowerCase(),
      rawToken,
      expiresAtUtc: created.invitationExpiresAtUtc,
      correlationId: deps.correlationId,
    });
  }

  emitStructuredLog({
    level: "info",
    event: "organization.membership.invited",
    correlationId: deps.correlationId,
    metadataSafe: {
      organizationId: created.organizationId,
      membershipId: created.id,
      orgRole: created.orgRole,
    },
  });

  return {
    id: created.id,
    organizationId: created.organizationId,
    userId: created.userId,
    orgRole: created.orgRole,
    status: created.status,
    invitedEmail: created.invitedEmail,
    invitationExpiresAtUtc: created.invitationExpiresAtUtc,
    acceptedAtUtc: created.acceptedAtUtc,
    revokedAtUtc: created.revokedAtUtc,
  };
}
