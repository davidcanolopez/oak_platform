import type {
  ActiveOrganizationContext,
  ActorContext,
  AuthenticatedActorContext,
  OrgRole,
} from "@/modules/identity/domain/actor";
import type { MembershipStatus } from "./membership";
import { orgForbiddenError, orgNotFoundError, orgUnauthorizedError } from "./organization-errors";

export const ORG_PERMISSIONS = [
  "org:members:read",
  "org:members:invite",
  "org:members:revoke",
  "org:members:reinvite",
  "org:summary:read",
  "org:events:read",
  "org:events:write",
  "org:participants:read",
  "org:participants:export_csv",
  "org:analytics:read",
  "org:audit:read",
  "org:communications:read",
  "org:communications:send",
] as const;

export type OrgPermission = (typeof ORG_PERMISSIONS)[number];

const OWNER_ONLY: readonly OrgRole[] = ["ORG_OWNER"];
const OWNER_AND_MANAGER: readonly OrgRole[] = ["ORG_OWNER", "ORG_MANAGER"];
const ALL_ACTIVE_ROLES: readonly OrgRole[] = ["ORG_OWNER", "ORG_MANAGER", "ORG_VIEWER"];

const PERMISSION_ALLOWLIST = new Map<OrgPermission, readonly OrgRole[]>([
  ["org:members:read", ALL_ACTIVE_ROLES],
  ["org:members:invite", OWNER_ONLY],
  ["org:members:revoke", OWNER_ONLY],
  ["org:members:reinvite", OWNER_ONLY],
  ["org:summary:read", ALL_ACTIVE_ROLES],
  ["org:events:read", ALL_ACTIVE_ROLES],
  ["org:events:write", OWNER_AND_MANAGER],
  ["org:participants:read", ALL_ACTIVE_ROLES],
  ["org:participants:export_csv", OWNER_AND_MANAGER],
  ["org:analytics:read", ALL_ACTIVE_ROLES],
  ["org:audit:read", ALL_ACTIVE_ROLES],
  ["org:communications:read", ALL_ACTIVE_ROLES],
  ["org:communications:send", OWNER_AND_MANAGER],
]);

export function hasOrgPermission(role: OrgRole, permission: OrgPermission): boolean {
  const allowedRoles = PERMISSION_ALLOWLIST.get(permission);
  if (!allowedRoles) {
    return false;
  }
  return allowedRoles.includes(role);
}

export interface ExplicitMembershipSnapshot {
  readonly organizationId: string;
  readonly orgRole: OrgRole;
  readonly status: MembershipStatus;
  readonly slug?: string;
  readonly displayName?: string;
}

export interface AuthorizeOrgActionOptions {
  readonly hideExistenceAsNotFound?: boolean;
  readonly explicitMembership?: ExplicitMembershipSnapshot | null;
}

function denyTenantAccess(hideExistenceAsNotFound: boolean): never {
  if (hideExistenceAsNotFound) {
    throw orgNotFoundError();
  }
  throw orgForbiddenError("No dispones de una membresía activa para acceder a esta organización.");
}

export function assertCanAcceptInvitation(actor: ActorContext): AuthenticatedActorContext {
  if (!actor.authenticated) {
    throw orgUnauthorizedError();
  }
  if (actor.platformRole === "ADMIN") {
    throw orgForbiddenError(
      "Las cuentas administrativas no pueden aceptar invitaciones de organización.",
    );
  }
  return actor;
}

export function assertProSpaceEligibleActor(actor: ActorContext): AuthenticatedActorContext {
  if (!actor.authenticated) {
    throw orgUnauthorizedError();
  }
  if (actor.platformRole === "ADMIN") {
    throw orgForbiddenError("Las cuentas administrativas no pueden operar en el espacio /pro.");
  }
  return actor;
}

export function authorizeOrgAction(
  actor: ActorContext,
  organizationId: string,
  permission: OrgPermission,
  options: AuthorizeOrgActionOptions = {},
): ActiveOrganizationContext {
  const authenticated = assertProSpaceEligibleActor(actor);
  const hideAsNotFound = Boolean(options.hideExistenceAsNotFound);

  if (options.explicitMembership !== undefined) {
    const snap = options.explicitMembership;
    if (!snap || snap.organizationId !== organizationId || snap.status !== "ACTIVE") {
      denyTenantAccess(hideAsNotFound);
    }
    if (!hasOrgPermission(snap.orgRole, permission)) {
      throw orgForbiddenError("Tu rol en la organización no permite ejecutar esta acción.");
    }
    const existingCtx = authenticated.activeOrganizations.find(
      (org) => org.organizationId === organizationId,
    );
    return {
      organizationId,
      slug: snap.slug ?? existingCtx?.slug ?? "",
      displayName: snap.displayName ?? existingCtx?.displayName ?? "",
      orgRole: snap.orgRole,
    };
  }

  const membership = authenticated.activeOrganizations.find(
    (org) => org.organizationId === organizationId,
  );
  if (!membership) {
    denyTenantAccess(hideAsNotFound);
  }
  if (!hasOrgPermission(membership.orgRole, permission)) {
    throw orgForbiddenError("Tu rol en la organización no permite ejecutar esta acción.");
  }
  return membership;
}
