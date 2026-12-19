import { emitStructuredLog } from "@/modules/audit-observability";
import {
  hashRateLimitIdentifier,
  type AuthRateLimiter,
  type RateLimitPolicy,
} from "@/modules/identity";
import type { ActiveOrganizationContext, ActorContext } from "@/modules/identity/domain/actor";
import {
  OrganizationIdParamSchema,
  ProPaginationQuerySchema,
  type OrganizationMemberListResponse,
} from "@/shared/contracts/organization";
import { parseSchemaOrThrow } from "@/shared/contracts/http-errors";
import type { PublicOrganizationSummary } from "../domain/organization";
import { orgRateLimitExceededError } from "../domain/organization-errors";
import { assertProSpaceEligibleActor } from "../domain/rbac-policy";
import type { OrganizationRepository } from "../infrastructure/organization-repository";
import { requireOrgMembership } from "./require-org-membership";

export const PRO_READ_RATE_LIMIT: RateLimitPolicy = {
  policyId: "pro-read-60rpm",
  maxRequests: 60,
  windowMs: 60_000,
};

export interface ListActiveOrganizationsDependencies {
  readonly organizationRepository: OrganizationRepository;
}

export async function listActiveOrganizations(
  actor: ActorContext,
  deps: ListActiveOrganizationsDependencies,
): Promise<readonly ActiveOrganizationContext[]> {
  const authenticated = assertProSpaceEligibleActor(actor);
  return deps.organizationRepository.listActiveOrganizationsForUser(authenticated.userId);
}

export async function getPublicOrganizationSummary(
  organizationId: string,
  deps: ListActiveOrganizationsDependencies,
): Promise<PublicOrganizationSummary | null> {
  const validOrgId = parseSchemaOrThrow(OrganizationIdParamSchema, organizationId);
  return deps.organizationRepository.findPublicOrganizationSummary(validOrgId);
}

export interface ListOrganizationMembersDependencies {
  readonly actor: ActorContext;
  readonly organizationRepository: OrganizationRepository;
  readonly rateLimiter: AuthRateLimiter;
  readonly correlationId: string;
}

export async function listOrganizationMembers(
  organizationId: string,
  rawQuery: unknown,
  deps: ListOrganizationMembersDependencies,
): Promise<OrganizationMemberListResponse> {
  const validOrgId = parseSchemaOrThrow(OrganizationIdParamSchema, organizationId);
  const actor = assertProSpaceEligibleActor(deps.actor);

  const rlKey = hashRateLimitIdentifier(`pro-read:${actor.userId}`);
  const rlResult = deps.rateLimiter.consume(rlKey, PRO_READ_RATE_LIMIT);
  if (!rlResult.allowed) {
    throw orgRateLimitExceededError(rlResult.retryAfterSeconds);
  }

  await requireOrgMembership(actor, validOrgId, "org:members:read", {
    organizationRepository: deps.organizationRepository,
  });

  const pagination = parseSchemaOrThrow(ProPaginationQuerySchema, rawQuery);
  const page = await deps.organizationRepository.listOrganizationMembers({
    actorUserId: actor.userId,
    organizationId: validOrgId,
    pagina: pagination.pagina,
    pageSize: pagination.pageSize,
  });

  emitStructuredLog({
    level: "info",
    event: "organization.members.listed",
    correlationId: deps.correlationId,
    metadataSafe: {
      organizationId: validOrgId,
      pagina: pagination.pagina,
      pageSize: pagination.pageSize,
      itemCount: page.items.length,
    },
  });

  return {
    items: page.items.map((item) => ({
      id: item.id,
      organizationId: item.organizationId,
      userId: item.userId,
      orgRole: item.orgRole,
      status: item.status,
      invitedEmail: item.invitedEmail,
      invitationExpiresAtUtc: item.invitationExpiresAtUtc,
      acceptedAtUtc: item.acceptedAtUtc,
      revokedAtUtc: item.revokedAtUtc,
    })),
    pagina: pagination.pagina,
    pageSize: pagination.pageSize,
    totalItems: page.totalItems,
  };
}
