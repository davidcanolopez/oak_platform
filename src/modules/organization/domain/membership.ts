import { ORG_ROLES, type OrgRole } from "@/modules/identity/domain/actor";
import {
  alreadyActiveOrgMemberError,
  invitationExpiredOrConsumedError,
  lastOrgOwnerCannotBeRemovedError,
  membershipReinviteRequiredError,
  membershipStateConflictError,
  orgValidationFailedError,
} from "./organization-errors";

export const MEMBERSHIP_STATUSES = ["INVITED", "ACTIVE", "REVOKED"] as const;
export type MembershipStatus = (typeof MEMBERSHIP_STATUSES)[number];

export const INVITATION_TTL_HOURS = 72;
export const INVITATION_TTL_MS = INVITATION_TTL_HOURS * 60 * 60 * 1000;
export const SHA256_HEX_REGEX = /^[0-9a-f]{64}$/;
const SIMPLE_EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface OrganizationMembership {
  readonly id: string;
  readonly organizationId: string;
  readonly userId: string | null;
  readonly orgRole: OrgRole;
  readonly status: MembershipStatus;
  readonly invitedEmail: string | null;
  readonly invitationTokenHash: string | null;
  readonly invitationExpiresAtUtc: string | null;
  readonly acceptedAtUtc: string | null;
  readonly revokedAtUtc: string | null;
}

export interface OrganizationMembershipSummary {
  readonly id: string;
  readonly organizationId: string;
  readonly userId: string | null;
  readonly orgRole: OrgRole;
  readonly status: MembershipStatus;
  readonly invitedEmail: string | null;
  readonly invitationExpiresAtUtc: string | null;
  readonly acceptedAtUtc: string | null;
  readonly revokedAtUtc: string | null;
}

export function isValidOrgRole(role: string): role is OrgRole {
  return (ORG_ROLES as readonly string[]).includes(role);
}

export function isValidSha256Hex(value: string): boolean {
  return SHA256_HEX_REGEX.test(value);
}

export function normalizeEmail(rawEmail: string): string {
  return rawEmail.trim().toLowerCase();
}

export function isValidEmailFormat(rawEmail: string): boolean {
  const normalized = normalizeEmail(rawEmail);
  return normalized.length >= 3 && normalized.length <= 254 && SIMPLE_EMAIL_REGEX.test(normalized);
}

export function computeInvitationExpiresAtUtc(
  nowUtc: Date,
  ttlHours: number = INVITATION_TTL_HOURS,
): string {
  if (Number.isNaN(nowUtc.getTime()) || ttlHours <= 0) {
    throw orgValidationFailedError([
      {
        field: "invitationExpiresAtUtc",
        code: "INVALID_EXPIRATION",
        messageKey: "oak.errors.fields.invalidExpiration",
        userMessageEs: "La ventana de validez de la invitación no es válida.",
      },
    ]);
  }
  return new Date(nowUtc.getTime() + ttlHours * 60 * 60 * 1000).toISOString();
}

export function isInvitationExpired(expiresAtUtc: string | null, nowUtc: Date): boolean {
  if (!expiresAtUtc) {
    return true;
  }
  const expiresMs = Date.parse(expiresAtUtc);
  const nowMs = nowUtc.getTime();
  if (Number.isNaN(expiresMs) || Number.isNaN(nowMs)) {
    return true;
  }
  return expiresMs <= nowMs;
}

export function constantTimeHexEqual(left: string, right: string): boolean {
  const expectedLen = Math.max(left.length, right.length);
  let mismatch = left.length ^ right.length;
  for (let i = 0; i < expectedLen; i += 1) {
    const a = i < left.length ? left.charCodeAt(i) : 0;
    const b = i < right.length ? right.charCodeAt(i) : 0;
    mismatch |= a ^ b;
  }
  return mismatch === 0;
}

function validateInvitationInputs(input: {
  readonly orgRole: string;
  readonly invitedEmail: string;
  readonly invitationTokenHash: string;
}): { readonly orgRole: OrgRole; readonly invitedEmail: string; readonly tokenHash: string } {
  if (!isValidOrgRole(input.orgRole)) {
    throw orgValidationFailedError([
      {
        field: "orgRole",
        code: "INVALID_ORG_ROLE",
        messageKey: "oak.errors.fields.invalidOrgRole",
        userMessageEs: "El rol de organización indicado no es válido.",
      },
    ]);
  }
  if (!isValidEmailFormat(input.invitedEmail)) {
    throw orgValidationFailedError([
      {
        field: "invitedEmail",
        code: "INVALID_EMAIL",
        messageKey: "oak.errors.fields.invalidEmail",
        userMessageEs: "Introduce un correo electrónico con formato válido.",
      },
    ]);
  }
  if (!isValidSha256Hex(input.invitationTokenHash)) {
    throw orgValidationFailedError([
      {
        field: "invitationTokenHash",
        code: "INVALID_TOKEN_HASH",
        messageKey: "oak.errors.fields.invalidTokenHash",
        userMessageEs: "El resumen criptográfico de la invitación no es válido.",
      },
    ]);
  }
  return {
    orgRole: input.orgRole,
    invitedEmail: normalizeEmail(input.invitedEmail),
    tokenHash: input.invitationTokenHash,
  };
}

export interface CreateInvitedMembershipInput {
  readonly id: string;
  readonly organizationId: string;
  readonly orgRole: OrgRole;
  readonly invitedEmail: string;
  readonly invitationTokenHash: string;
  readonly nowUtc: Date;
}

export function createInvitedMembership(
  input: CreateInvitedMembershipInput,
): OrganizationMembership {
  const validated = validateInvitationInputs({
    orgRole: input.orgRole,
    invitedEmail: input.invitedEmail,
    invitationTokenHash: input.invitationTokenHash,
  });

  return {
    id: input.id,
    organizationId: input.organizationId,
    userId: null,
    orgRole: validated.orgRole,
    status: "INVITED",
    invitedEmail: validated.invitedEmail,
    invitationTokenHash: validated.tokenHash,
    invitationExpiresAtUtc: computeInvitationExpiresAtUtc(input.nowUtc),
    acceptedAtUtc: null,
    revokedAtUtc: null,
  };
}

export interface ActorEmailVerificationSnapshot {
  readonly email: string | null;
  readonly emailVerifiedAtUtc: string | null;
  readonly deletedAtUtc: string | null;
}

export function canVerifiedActorAcceptInvitedEmail(
  actor: ActorEmailVerificationSnapshot | null,
  invitedEmail: string | null,
): boolean {
  if (
    !actor ||
    actor.deletedAtUtc !== null ||
    !actor.email ||
    actor.email.trim().length === 0 ||
    !actor.emailVerifiedAtUtc ||
    actor.emailVerifiedAtUtc.trim().length === 0
  ) {
    return false;
  }
  if (!invitedEmail || invitedEmail.trim().length === 0) {
    return false;
  }
  return normalizeEmail(actor.email) === normalizeEmail(invitedEmail);
}

export interface AcceptInvitationTransitionInput {
  readonly actorUserId: string;
  readonly tokenHashMatches: boolean;
  readonly actorAlreadyActiveInOrg: boolean;
  readonly nowUtc: Date;
}

export function transitionAcceptInvitation(
  membership: OrganizationMembership,
  input: AcceptInvitationTransitionInput,
): OrganizationMembership {
  if (membership.status === "REVOKED") {
    throw membershipReinviteRequiredError();
  }
  if (membership.status !== "INVITED") {
    throw invitationExpiredOrConsumedError();
  }
  if (!membership.invitationTokenHash || !membership.invitationExpiresAtUtc) {
    throw invitationExpiredOrConsumedError();
  }
  if (!input.tokenHashMatches) {
    throw invitationExpiredOrConsumedError();
  }
  if (isInvitationExpired(membership.invitationExpiresAtUtc, input.nowUtc)) {
    throw invitationExpiredOrConsumedError();
  }
  if (input.actorAlreadyActiveInOrg) {
    throw alreadyActiveOrgMemberError();
  }

  return {
    ...membership,
    userId: input.actorUserId,
    status: "ACTIVE",
    invitedEmail: null,
    invitationTokenHash: null,
    invitationExpiresAtUtc: null,
    acceptedAtUtc: input.nowUtc.toISOString(),
    revokedAtUtc: null,
  };
}

export function assertCanActivateMembershipDirectly(membership: OrganizationMembership): void {
  if (membership.status === "REVOKED") {
    throw membershipReinviteRequiredError();
  }
  if (membership.status !== "INVITED") {
    throw invitationExpiredOrConsumedError();
  }
}

export interface RevokeMembershipTransitionInput {
  readonly activeOrgOwnerCount: number;
  readonly nowUtc: Date;
}

export function transitionRevokeMembership(
  membership: OrganizationMembership,
  input: RevokeMembershipTransitionInput,
): OrganizationMembership {
  if (membership.status === "REVOKED") {
    throw membershipStateConflictError("Esta membresía o invitación ya se encuentra revocada.");
  }

  if (
    membership.status === "ACTIVE" &&
    membership.orgRole === "ORG_OWNER" &&
    input.activeOrgOwnerCount < 2
  ) {
    throw lastOrgOwnerCannotBeRemovedError();
  }

  return {
    ...membership,
    userId: membership.status === "INVITED" ? null : membership.userId,
    status: "REVOKED",
    invitedEmail: null,
    invitationTokenHash: null,
    invitationExpiresAtUtc: null,
    revokedAtUtc: input.nowUtc.toISOString(),
  };
}

export interface ReinviteMembershipTransitionInput {
  readonly orgRole: OrgRole;
  readonly invitedEmail: string;
  readonly invitationTokenHash: string;
  readonly nowUtc: Date;
}

export function transitionReinviteRevokedMembership(
  membership: OrganizationMembership,
  input: ReinviteMembershipTransitionInput,
): OrganizationMembership {
  if (membership.status !== "REVOKED") {
    throw membershipStateConflictError("Solo se pueden reinvitar membresías en estado revocado.");
  }

  const validated = validateInvitationInputs({
    orgRole: input.orgRole,
    invitedEmail: input.invitedEmail,
    invitationTokenHash: input.invitationTokenHash,
  });

  return {
    ...membership,
    userId: null,
    orgRole: validated.orgRole,
    status: "INVITED",
    invitedEmail: validated.invitedEmail,
    invitationTokenHash: validated.tokenHash,
    invitationExpiresAtUtc: computeInvitationExpiresAtUtc(input.nowUtc),
    acceptedAtUtc: null,
    revokedAtUtc: null,
  };
}

export function assertCanChangeOrgRole(
  membership: OrganizationMembership,
  nextRole: OrgRole,
  activeOrgOwnerCount: number,
): void {
  if (
    membership.status === "ACTIVE" &&
    membership.orgRole === "ORG_OWNER" &&
    nextRole !== "ORG_OWNER" &&
    activeOrgOwnerCount < 2
  ) {
    throw lastOrgOwnerCannotBeRemovedError();
  }
}

export function toMembershipSummary(
  membership: OrganizationMembership,
): OrganizationMembershipSummary {
  return {
    id: membership.id,
    organizationId: membership.organizationId,
    userId: membership.userId,
    orgRole: membership.orgRole,
    status: membership.status,
    invitedEmail: membership.status === "INVITED" ? membership.invitedEmail : null,
    invitationExpiresAtUtc:
      membership.status === "INVITED" ? membership.invitationExpiresAtUtc : null,
    acceptedAtUtc: membership.acceptedAtUtc,
    revokedAtUtc: membership.revokedAtUtc,
  };
}
