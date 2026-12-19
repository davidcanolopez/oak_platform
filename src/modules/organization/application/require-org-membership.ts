import type { ActiveOrganizationContext, ActorContext } from "@/modules/identity/domain/actor";
import {
  authorizeOrgAction,
  type AuthorizeOrgActionOptions,
  type OrgPermission,
} from "../domain/rbac-policy";
import type { OrganizationRepository } from "../infrastructure/organization-repository";

export function assertOrgPermission(
  actor: ActorContext,
  organizationId: string,
  permission: OrgPermission,
  options?: AuthorizeOrgActionOptions,
): ActiveOrganizationContext {
  return authorizeOrgAction(actor, organizationId, permission, options);
}

export interface RequireOrgMembershipDependencies {
  readonly organizationRepository: OrganizationRepository;
}

export async function requireOrgMembership(
  actor: ActorContext,
  organizationId: string,
  permission: OrgPermission,
  deps: RequireOrgMembershipDependencies,
  options?: Omit<AuthorizeOrgActionOptions, "explicitMembership">,
): Promise<ActiveOrganizationContext> {
  if (!actor.authenticated) {
    return authorizeOrgAction(actor, organizationId, permission, options);
  }

  const freshMembership = await deps.organizationRepository.getActorMembershipForOrganization(
    actor.userId,
    organizationId,
  );

  return authorizeOrgAction(actor, organizationId, permission, {
    ...options,
    explicitMembership: freshMembership,
  });
}
