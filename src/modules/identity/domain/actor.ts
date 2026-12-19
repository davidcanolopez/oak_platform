import {
  forbiddenAdminMfaRequiredError,
  forbiddenRoleError,
  recentReauthRequiredError,
  unauthorizedError,
} from "./auth-errors";

export const PLATFORM_ROLES = ["ATHLETE", "ADMIN"] as const;
export type PlatformRole = (typeof PLATFORM_ROLES)[number];

export const ORG_ROLES = ["ORG_OWNER", "ORG_MANAGER", "ORG_VIEWER"] as const;
export type OrgRole = (typeof ORG_ROLES)[number];

export const DEFAULT_RECENT_REAUTH_WINDOW_MINUTES = 15;
const ALLOWED_FUTURE_CLOCK_SKEW_MS = 5_000;

export interface ActiveOrganizationContext {
  readonly organizationId: string;
  readonly slug: string;
  readonly displayName: string;
  readonly orgRole: OrgRole;
}

export interface AnonymousActorContext {
  readonly authenticated: false;
  readonly userId: null;
  readonly platformRole: null;
  readonly mfaVerified: false;
  readonly lastAuthAtUtc: null;
  readonly recentAuthValid: false;
  readonly showProSwitcher: false;
  readonly activeOrganizations: readonly [];
}

export interface AuthenticatedActorContext {
  readonly authenticated: true;
  readonly userId: string;
  readonly platformRole: PlatformRole;
  readonly mfaVerified: boolean;
  readonly lastAuthAtUtc: string | null;
  readonly recentAuthValid: boolean;
  readonly showProSwitcher: boolean;
  readonly activeOrganizations: readonly ActiveOrganizationContext[];
}

export type ActorContext = AnonymousActorContext | AuthenticatedActorContext;

export interface ActorSessionProjection {
  readonly authenticated: boolean;
  readonly userId: string | null;
  readonly platformRole: PlatformRole | null;
  readonly mfaVerified: boolean;
  readonly recentAuthValid: boolean;
  readonly showProSwitcher: boolean;
  readonly activeOrganizations: readonly ActiveOrganizationContext[];
}

export function createAnonymousActorContext(): AnonymousActorContext {
  return {
    authenticated: false,
    userId: null,
    platformRole: null,
    mfaVerified: false,
    lastAuthAtUtc: null,
    recentAuthValid: false,
    showProSwitcher: false,
    activeOrganizations: [],
  };
}

export function isRecentAuthValid(
  lastAuthAtUtc: Date | string | null | undefined,
  nowUtc: Date = new Date(),
  maxAgeMinutes: number = DEFAULT_RECENT_REAUTH_WINDOW_MINUTES,
): boolean {
  if (!lastAuthAtUtc || maxAgeMinutes <= 0) {
    return false;
  }

  const parsedMs =
    lastAuthAtUtc instanceof Date ? lastAuthAtUtc.getTime() : Date.parse(lastAuthAtUtc);
  if (Number.isNaN(parsedMs)) {
    return false;
  }

  const nowMs = nowUtc.getTime();
  if (Number.isNaN(nowMs)) {
    return false;
  }

  const elapsedMs = nowMs - parsedMs;
  const maxAgeMs = maxAgeMinutes * 60_000;
  return elapsedMs >= -ALLOWED_FUTURE_CLOCK_SKEW_MS && elapsedMs <= maxAgeMs;
}

export interface BuildAuthenticatedActorInput {
  readonly userId: string;
  readonly platformRole: PlatformRole;
  readonly mfaVerified: boolean;
  readonly lastAuthAtUtc: string | null;
  readonly activeOrganizations: readonly ActiveOrganizationContext[];
  readonly nowUtc?: Date;
  readonly maxReauthMinutes?: number;
}

export function buildAuthenticatedActorContext(
  input: BuildAuthenticatedActorInput,
): AuthenticatedActorContext {
  const nowUtc = input.nowUtc ?? new Date();
  const maxReauthMinutes = input.maxReauthMinutes ?? DEFAULT_RECENT_REAUTH_WINDOW_MINUTES;
  const scopedOrganizations = input.platformRole === "ADMIN" ? [] : [...input.activeOrganizations];

  return {
    authenticated: true,
    userId: input.userId,
    platformRole: input.platformRole,
    mfaVerified: input.mfaVerified,
    lastAuthAtUtc: input.lastAuthAtUtc,
    recentAuthValid: isRecentAuthValid(input.lastAuthAtUtc, nowUtc, maxReauthMinutes),
    showProSwitcher: input.platformRole !== "ADMIN" && scopedOrganizations.length > 0,
    activeOrganizations: scopedOrganizations,
  };
}

export function assertAuthenticatedActor(actor: ActorContext): AuthenticatedActorContext {
  if (!actor.authenticated) {
    throw unauthorizedError();
  }
  return actor;
}

export function assertNonAdminActor(actor: ActorContext): AuthenticatedActorContext {
  const authenticated = assertAuthenticatedActor(actor);
  if (authenticated.platformRole === "ADMIN") {
    throw forbiddenRoleError();
  }
  return authenticated;
}

export function assertAdminMfaActor(actor: ActorContext): AuthenticatedActorContext {
  const authenticated = assertAuthenticatedActor(actor);
  if (authenticated.platformRole !== "ADMIN") {
    throw forbiddenRoleError();
  }
  if (!authenticated.mfaVerified) {
    throw forbiddenAdminMfaRequiredError();
  }
  return authenticated;
}

export function assertRecentReauth(
  actor: ActorContext,
  maxAgeMinutes: number = DEFAULT_RECENT_REAUTH_WINDOW_MINUTES,
  nowUtc: Date = new Date(),
): AuthenticatedActorContext {
  const authenticated = assertAuthenticatedActor(actor);
  if (!isRecentAuthValid(authenticated.lastAuthAtUtc, nowUtc, maxAgeMinutes)) {
    throw recentReauthRequiredError();
  }
  return authenticated;
}

export function toActorSessionProjection(actor: ActorContext): ActorSessionProjection {
  return {
    authenticated: actor.authenticated,
    userId: actor.userId,
    platformRole: actor.platformRole,
    mfaVerified: actor.mfaVerified,
    recentAuthValid: actor.recentAuthValid,
    showProSwitcher: actor.showProSwitcher,
    activeOrganizations: [...actor.activeOrganizations],
  };
}
