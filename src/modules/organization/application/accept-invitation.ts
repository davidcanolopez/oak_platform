import { emitStructuredLog } from "@/modules/audit-observability";
import {
  hashRateLimitIdentifier,
  type AuthRateLimiter,
  type RateLimitPolicy,
} from "@/modules/identity";
import type { ActorContext } from "@/modules/identity/domain/actor";
import { parseSchemaOrThrow } from "@/shared/contracts/http-errors";
import {
  AcceptInvitationRequestSchema,
  type AcceptInvitationResponse,
} from "@/shared/contracts/organization";
import { orgRateLimitExceededError } from "../domain/organization-errors";
import { assertCanAcceptInvitation } from "../domain/rbac-policy";
import type { OrganizationRepository } from "../infrastructure/organization-repository";

export const INVITE_ACCEPT_RATE_LIMIT: RateLimitPolicy = {
  policyId: "invite-accept-10rpm-ip",
  maxRequests: 10,
  windowMs: 60_000,
};

export function consumeInviteAcceptIpRateLimit(
  rateLimiter: AuthRateLimiter,
  clientIp: string,
): void {
  const ipKey = hashRateLimitIdentifier(`invite-accept-ip:${clientIp}`);
  const rlResult = rateLimiter.consume(ipKey, INVITE_ACCEPT_RATE_LIMIT);
  if (!rlResult.allowed) {
    throw orgRateLimitExceededError(rlResult.retryAfterSeconds);
  }
}

export interface AcceptInvitationDependencies {
  readonly actor: ActorContext;
  readonly organizationRepository: OrganizationRepository;
  readonly rateLimiter: AuthRateLimiter;
  readonly clientIp: string;
  readonly correlationId: string;
  readonly nowUtc?: Date;
}

export async function acceptOrganizationInvitation(
  rawInput: unknown,
  deps: AcceptInvitationDependencies,
): Promise<AcceptInvitationResponse> {
  const actor = assertCanAcceptInvitation(deps.actor);

  const rlKey = hashRateLimitIdentifier(`invite-accept:${deps.clientIp}:${actor.userId}`);
  const rlResult = deps.rateLimiter.consume(rlKey, INVITE_ACCEPT_RATE_LIMIT);
  if (!rlResult.allowed) {
    throw orgRateLimitExceededError(rlResult.retryAfterSeconds);
  }

  const payload = parseSchemaOrThrow(AcceptInvitationRequestSchema, rawInput);
  const nowUtc = deps.nowUtc ?? new Date();

  const activated = await deps.organizationRepository.acceptInvitation({
    rawToken: payload.token,
    actorUserId: actor.userId,
    correlationId: deps.correlationId,
    nowUtc,
  });

  emitStructuredLog({
    level: "info",
    event: "organization.membership.accepted",
    correlationId: deps.correlationId,
    metadataSafe: {
      organizationId: activated.organizationId,
      membershipId: activated.id,
      orgRole: activated.orgRole,
    },
  });

  return {
    membershipId: activated.id,
    organizationId: activated.organizationId,
    orgRole: activated.orgRole,
    status: "ACTIVE",
    acceptedAtUtc: activated.acceptedAtUtc ?? nowUtc.toISOString(),
    redirectTo: "/pro",
  };
}
