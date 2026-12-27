import fs from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { DbExecutor, DbQueryResult, QueryResultRow } from "@/shared/infrastructure/db";
import type { ActorContext } from "@/modules/identity/domain/actor";

const mockState = vi.hoisted(() => ({
  routeActor: null as ActorContext | null,
  routeExecutor: null as DbExecutor | null,
}));

vi.mock("@/modules/identity", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/modules/identity")>();
  return {
    ...actual,
    getActorContextFromRequest: async (
      ...args: Parameters<typeof actual.getActorContextFromRequest>
    ) => {
      if (mockState.routeActor !== null) {
        return mockState.routeActor;
      }
      return actual.getActorContextFromRequest(...args);
    },
  };
});

vi.mock("@/shared/infrastructure/db/pool", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/shared/infrastructure/db/pool")>();
  return {
    ...actual,
    getRuntimeDbExecutor: (...args: Parameters<typeof actual.getRuntimeDbExecutor>) => {
      if (mockState.routeExecutor !== null) {
        return mockState.routeExecutor;
      }
      return actual.getRuntimeDbExecutor(...args);
    },
  };
});

vi.mock("@/shared/infrastructure/db/admin-client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/shared/infrastructure/db/admin-client")>();
  return {
    ...actual,
    withSystemBypassTx: async <T>(
      context: Parameters<typeof actual.withSystemBypassTx<T>>[0],
      fn: Parameters<typeof actual.withSystemBypassTx<T>>[1],
      executor?: Parameters<typeof actual.withSystemBypassTx<T>>[2],
    ) => actual.withSystemBypassTx(context, fn, executor ?? mockState.routeExecutor ?? undefined),
  };
});

import {
  buildAuthenticatedActorContext,
  createAnonymousActorContext,
  createInMemoryRateLimiter,
  forbiddenOriginError,
  resetAuthRateLimiterForTests,
} from "@/modules/identity";
import {
  acceptOrganizationInvitation,
  assertCanActivateMembershipDirectly,
  assertCanChangeOrgRole,
  assertCanAcceptInvitation,
  assertOrgPermission,
  assertProSpaceEligibleActor,
  authorizeOrgAction,
  computeInvitationExpiresAtUtc,
  constantTimeHexEqual,
  createInvitedMembership,
  createMethodNotAllowedPostOnlyResult,
  createPgOrganizationRepository,
  duplicateOpenInvitationError,
  executeOrganizationRoute,
  expireStaleInvitations,
  generateInvitationToken,
  getPublicOrganizationSummary,
  hashInvitationTokenSha256,
  hasOrgPermission,
  INVITATION_TTL_HOURS,
  INVITATION_TTL_MS,
  inviteOrganizationMember,
  isInvitationExpired,
  isOrganizationActive,
  isValidEmailFormat,
  isValidOrgRole,
  isValidSha256Hex,
  listActiveOrganizations,
  listOrganizationMembers,
  normalizeEmail,
  ORG_PERMISSIONS,
  OrganizationDomainError,
  orgForbiddenOriginError,
  reinviteRevokedMember,
  requireOrgMembership,
  revokeOrganizationMember,
  toMembershipSummary,
  toPublicOrganizationSummary,
  transitionAcceptInvitation,
  transitionReinviteRevokedMembership,
  transitionRevokeMembership,
  verifyInvitationTokenHashConstantTime,
  type OrganizationMembership,
  type OrganizationRepository,
} from "@/modules/organization";
import {
  GET as acceptInviteGet,
  POST as acceptInvitePost,
} from "@/app/api/v1/pro/invitations/accept/route";
import { GET as listMembersGet } from "@/app/api/v1/pro/organizations/[organizationId]/members/route";
import { POST as inviteMemberPost } from "@/app/api/v1/pro/organizations/[organizationId]/members/invite/route";
import { POST as revokeMemberPost } from "@/app/api/v1/pro/organizations/[organizationId]/members/[membershipId]/revoke/route";
import { POST as reinviteMemberPost } from "@/app/api/v1/pro/organizations/[organizationId]/members/[membershipId]/reinvite/route";

const IDS = {
  org1: "11000000-0000-4000-8000-000000000001",
  org2: "11000000-0000-4000-8000-000000000002",
  owner1: "21000000-0000-4000-8000-000000000001",
  manager1: "21000000-0000-4000-8000-000000000002",
  viewer1: "21000000-0000-4000-8000-000000000003",
  athlete: "21000000-0000-4000-8000-000000000004",
  admin: "21000000-0000-4000-8000-000000000005",
  mem1: "31000000-0000-4000-8000-000000000001",
  correlationId: "a1000000-0000-4000-8000-000000000001",
} as const;

const NOW = new Date("2026-12-19T12:00:00.000Z");
const SAMPLE_HASH = hashInvitationTokenSha256("a".repeat(43));
const OTHER_HASH = hashInvitationTokenSha256("b".repeat(43));

function makeActor(
  kind: "anon" | "athlete" | "owner1" | "manager1" | "viewer1" | "owner2" | "admin",
): ActorContext {
  switch (kind) {
    case "anon":
      return createAnonymousActorContext();
    case "athlete":
      return buildAuthenticatedActorContext({
        userId: IDS.athlete,
        platformRole: "ATHLETE",
        mfaVerified: false,
        lastAuthAtUtc: NOW.toISOString(),
        activeOrganizations: [],
        nowUtc: NOW,
      });
    case "owner1":
      return buildAuthenticatedActorContext({
        userId: IDS.owner1,
        platformRole: "ATHLETE",
        mfaVerified: false,
        lastAuthAtUtc: NOW.toISOString(),
        activeOrganizations: [
          {
            organizationId: IDS.org1,
            slug: "club-oak-1",
            displayName: "Club OAK 1",
            orgRole: "ORG_OWNER",
          },
        ],
        nowUtc: NOW,
      });
    case "manager1":
      return buildAuthenticatedActorContext({
        userId: IDS.manager1,
        platformRole: "ATHLETE",
        mfaVerified: false,
        lastAuthAtUtc: NOW.toISOString(),
        activeOrganizations: [
          {
            organizationId: IDS.org1,
            slug: "club-oak-1",
            displayName: "Club OAK 1",
            orgRole: "ORG_MANAGER",
          },
        ],
        nowUtc: NOW,
      });
    case "viewer1":
      return buildAuthenticatedActorContext({
        userId: IDS.viewer1,
        platformRole: "ATHLETE",
        mfaVerified: false,
        lastAuthAtUtc: NOW.toISOString(),
        activeOrganizations: [
          {
            organizationId: IDS.org1,
            slug: "club-oak-1",
            displayName: "Club OAK 1",
            orgRole: "ORG_VIEWER",
          },
        ],
        nowUtc: NOW,
      });
    case "owner2":
      return buildAuthenticatedActorContext({
        userId: IDS.athlete,
        platformRole: "ATHLETE",
        mfaVerified: false,
        lastAuthAtUtc: NOW.toISOString(),
        activeOrganizations: [
          {
            organizationId: IDS.org2,
            slug: "club-oak-2",
            displayName: "Club OAK 2",
            orgRole: "ORG_OWNER",
          },
        ],
        nowUtc: NOW,
      });
    case "admin":
      return buildAuthenticatedActorContext({
        userId: IDS.admin,
        platformRole: "ADMIN",
        mfaVerified: true,
        lastAuthAtUtc: NOW.toISOString(),
        activeOrganizations: [],
        nowUtc: NOW,
      });
  }
}

function makeMockRepo(overrides: Partial<OrganizationRepository> = {}): OrganizationRepository {
  return {
    listActiveOrganizationsForUser: vi.fn(async () => [
      {
        organizationId: IDS.org1,
        slug: "club-oak-1",
        displayName: "Club OAK 1",
        orgRole: "ORG_OWNER" as const,
      },
    ]),
    getActorMembershipForOrganization: vi.fn(async () => ({
      organizationId: IDS.org1,
      orgRole: "ORG_OWNER" as const,
      status: "ACTIVE" as const,
      slug: "club-oak-1",
      displayName: "Club OAK 1",
    })),
    findPublicOrganizationSummary: vi.fn(async () => ({
      id: IDS.org1,
      slug: "club-oak-1",
      displayName: "Club OAK 1",
      municipality: "Cercedilla",
    })),
    listOrganizationMembers: vi.fn(async () => ({
      items: [
        {
          id: IDS.mem1,
          organizationId: IDS.org1,
          userId: IDS.owner1,
          orgRole: "ORG_OWNER" as const,
          status: "ACTIVE" as const,
          invitedEmail: null,
          invitationExpiresAtUtc: null,
          acceptedAtUtc: NOW.toISOString(),
          revokedAtUtc: null,
        },
      ],
      totalItems: 1,
    })),
    createInvitation: vi.fn(async (input) => ({
      id: IDS.mem1,
      organizationId: input.organizationId,
      userId: null,
      orgRole: input.orgRole,
      status: "INVITED" as const,
      invitedEmail: input.invitedEmail.trim().toLowerCase(),
      invitationExpiresAtUtc: computeInvitationExpiresAtUtc(input.nowUtc),
      acceptedAtUtc: null,
      revokedAtUtc: null,
    })),
    acceptInvitation: vi.fn(async (input) => ({
      id: IDS.mem1,
      organizationId: IDS.org1,
      userId: input.actorUserId,
      orgRole: "ORG_MANAGER" as const,
      status: "ACTIVE" as const,
      invitedEmail: null,
      invitationExpiresAtUtc: null,
      acceptedAtUtc: input.nowUtc.toISOString(),
      revokedAtUtc: null,
    })),
    revokeMembership: vi.fn(async (input) => ({
      id: input.membershipId,
      organizationId: input.organizationId,
      userId: IDS.manager1,
      orgRole: "ORG_MANAGER" as const,
      status: "REVOKED" as const,
      invitedEmail: null,
      invitationExpiresAtUtc: null,
      acceptedAtUtc: NOW.toISOString(),
      revokedAtUtc: input.nowUtc.toISOString(),
    })),
    reinviteMembership: vi.fn(async (input) => ({
      id: input.membershipId,
      organizationId: input.organizationId,
      userId: null,
      orgRole: input.orgRole,
      status: "INVITED" as const,
      invitedEmail: input.invitedEmail.trim().toLowerCase(),
      invitationExpiresAtUtc: computeInvitationExpiresAtUtc(input.nowUtc),
      acceptedAtUtc: null,
      revokedAtUtc: null,
    })),
    expireStaleInvitations: vi.fn(async () => 2),
    ...overrides,
  };
}

afterEach(() => {
  mockState.routeActor = null;
  mockState.routeExecutor = null;
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  resetAuthRateLimiterForTests();
});

describe("P2-005 layer purity and route boundary guards", () => {
  it("keeps src/modules/organization/domain/** strictly pure TypeScript", () => {
    const files = fs.readdirSync("src/modules/organization/domain");
    expect(files.sort()).toEqual([
      "membership.ts",
      "organization-errors.ts",
      "organization.ts",
      "rbac-policy.ts",
    ]);
    const domainSources = [
      fs.readFileSync("src/modules/organization/domain/membership.ts", "utf8"),
      fs.readFileSync("src/modules/organization/domain/organization-errors.ts", "utf8"),
      fs.readFileSync("src/modules/organization/domain/organization.ts", "utf8"),
      fs.readFileSync("src/modules/organization/domain/rbac-policy.ts", "utf8"),
    ];
    for (const content of domainSources) {
      expect(content).not.toMatch(/from\s+["'](next|@supabase|pg|node:|@electric-sql|zod)/);
      expect(content).not.toContain("process.env");
    }
  });

  it("ensures /api/v1/pro/** route handlers only import next/server and @/modules/organization", () => {
    const routeSources = [
      fs.readFileSync("src/app/api/v1/pro/invitations/accept/route.ts", "utf8"),
      fs.readFileSync("src/app/api/v1/pro/organizations/[organizationId]/members/route.ts", "utf8"),
      fs.readFileSync(
        "src/app/api/v1/pro/organizations/[organizationId]/members/invite/route.ts",
        "utf8",
      ),
      fs.readFileSync(
        "src/app/api/v1/pro/organizations/[organizationId]/members/[membershipId]/revoke/route.ts",
        "utf8",
      ),
      fs.readFileSync(
        "src/app/api/v1/pro/organizations/[organizationId]/members/[membershipId]/reinvite/route.ts",
        "utf8",
      ),
    ];
    for (const content of routeSources) {
      const matches = [...content.matchAll(/from\s+["']([^"']+)["']/g)].map((m) => m[1]);
      for (const spec of matches) {
        expect(["next/server", "@/modules/organization"]).toContain(spec);
      }
    }
  });
});

describe("P2-005 domain: organization, membership state machine, and constant-time checks", () => {
  it("projects public organization summary and validates roles, emails, hashes, TTL 72h", () => {
    expect(isOrganizationActive({ status: "ACTIVE" })).toBe(true);
    expect(isOrganizationActive({ status: "SUSPENDED" })).toBe(false);
    expect(
      toPublicOrganizationSummary({
        id: IDS.org1,
        slug: "club-oak",
        displayName: "Club OAK",
        municipality: "Cercedilla",
      }),
    ).toEqual({
      id: IDS.org1,
      slug: "club-oak",
      displayName: "Club OAK",
      municipality: "Cercedilla",
    });

    expect(INVITATION_TTL_HOURS).toBe(72);
    expect(INVITATION_TTL_MS).toBe(72 * 60 * 60 * 1000);
    expect(isValidOrgRole("ORG_OWNER")).toBe(true);
    expect(isValidOrgRole("ADMIN")).toBe(false);
    expect(normalizeEmail("  Test@Oak.INVALID  ")).toBe("test@oak.invalid");
    expect(isValidEmailFormat("ok@test.oak.invalid")).toBe(true);
    expect(isValidEmailFormat("bad-email")).toBe(false);
    expect(isValidSha256Hex(SAMPLE_HASH)).toBe(true);
    expect(isValidSha256Hex("not-hex")).toBe(false);

    const expires = computeInvitationExpiresAtUtc(NOW);
    expect(Date.parse(expires) - NOW.getTime()).toBe(INVITATION_TTL_MS);
    expect(() => computeInvitationExpiresAtUtc(new Date("invalid"))).toThrow(
      OrganizationDomainError,
    );
    expect(() => computeInvitationExpiresAtUtc(NOW, 0)).toThrow(OrganizationDomainError);

    expect(isInvitationExpired(null, NOW)).toBe(true);
    expect(isInvitationExpired("not-a-date", NOW)).toBe(true);
    expect(isInvitationExpired(expires, new Date("invalid"))).toBe(true);
    expect(isInvitationExpired(expires, new Date(NOW.getTime() + INVITATION_TTL_MS - 1))).toBe(
      false,
    );
    expect(isInvitationExpired(expires, new Date(NOW.getTime() + INVITATION_TTL_MS))).toBe(true);

    expect(constantTimeHexEqual(SAMPLE_HASH, SAMPLE_HASH)).toBe(true);
    expect(constantTimeHexEqual(SAMPLE_HASH, OTHER_HASH)).toBe(false);
    expect(constantTimeHexEqual(SAMPLE_HASH, SAMPLE_HASH.slice(0, 32))).toBe(false);
    expect(constantTimeHexEqual(SAMPLE_HASH.slice(0, 32), SAMPLE_HASH)).toBe(false);
    expect(orgForbiddenOriginError().httpStatus).toBe(403);
    expect(duplicateOpenInvitationError().httpStatus).toBe(409);
    expect(verifyInvitationTokenHashConstantTime(SAMPLE_HASH, SAMPLE_HASH)).toBe(true);
    expect(verifyInvitationTokenHashConstantTime(SAMPLE_HASH, OTHER_HASH)).toBe(false);
    expect(verifyInvitationTokenHashConstantTime(SAMPLE_HASH, "short")).toBe(false);

    const token = generateInvitationToken();
    expect(token.length).toBeGreaterThanOrEqual(32);
    expect(hashInvitationTokenSha256(token)).toMatch(/^[0-9a-f]{64}$/);
  });

  it("enforces full INVITED -> ACTIVE -> REVOKED -> INVITED lifecycle and rejects invalid transitions", () => {
    const invited = createInvitedMembership({
      id: IDS.mem1,
      organizationId: IDS.org1,
      orgRole: "ORG_OWNER",
      invitedEmail: " Owner.New@Test.Oak.Invalid ",
      invitationTokenHash: SAMPLE_HASH,
      nowUtc: NOW,
    });
    expect(invited.status).toBe("INVITED");
    expect(invited.userId).toBeNull();
    expect(invited.invitedEmail).toBe("owner.new@test.oak.invalid");
    expect(toMembershipSummary(invited)).not.toHaveProperty("invitationTokenHash");
    expect(toMembershipSummary(invited).invitedEmail).toBe("owner.new@test.oak.invalid");

    expect(() =>
      createInvitedMembership({
        id: IDS.mem1,
        organizationId: IDS.org1,
        orgRole: "SUPERUSER" as never,
        invitedEmail: "a@test.oak.invalid",
        invitationTokenHash: SAMPLE_HASH,
        nowUtc: NOW,
      }),
    ).toThrowError(expect.objectContaining({ httpStatus: 422, code: "VALIDATION_ERROR" }));
    expect(() =>
      createInvitedMembership({
        id: IDS.mem1,
        organizationId: IDS.org1,
        orgRole: "ORG_VIEWER",
        invitedEmail: "invalid",
        invitationTokenHash: SAMPLE_HASH,
        nowUtc: NOW,
      }),
    ).toThrowError(expect.objectContaining({ httpStatus: 422, code: "VALIDATION_ERROR" }));
    expect(() =>
      createInvitedMembership({
        id: IDS.mem1,
        organizationId: IDS.org1,
        orgRole: "ORG_VIEWER",
        invitedEmail: "ok@test.oak.invalid",
        invitationTokenHash: "BAD",
        nowUtc: NOW,
      }),
    ).toThrowError(expect.objectContaining({ httpStatus: 422, code: "VALIDATION_ERROR" }));

    expect(() => assertCanActivateMembershipDirectly(invited)).not.toThrow();
    expect(() =>
      transitionAcceptInvitation(
        { ...invited, invitationTokenHash: null },
        {
          actorUserId: IDS.owner1,
          tokenHashMatches: true,
          actorAlreadyActiveInOrg: false,
          nowUtc: NOW,
        },
      ),
    ).toThrowError(
      expect.objectContaining({ httpStatus: 410, code: "INVITATION_EXPIRED_OR_CONSUMED" }),
    );
    expect(() =>
      transitionAcceptInvitation(invited, {
        actorUserId: IDS.owner1,
        tokenHashMatches: false,
        actorAlreadyActiveInOrg: false,
        nowUtc: NOW,
      }),
    ).toThrowError(
      expect.objectContaining({ httpStatus: 410, code: "INVITATION_EXPIRED_OR_CONSUMED" }),
    );
    expect(() =>
      transitionAcceptInvitation(invited, {
        actorUserId: IDS.owner1,
        tokenHashMatches: true,
        actorAlreadyActiveInOrg: false,
        nowUtc: new Date(NOW.getTime() + INVITATION_TTL_MS),
      }),
    ).toThrowError(
      expect.objectContaining({ httpStatus: 410, code: "INVITATION_EXPIRED_OR_CONSUMED" }),
    );
    expect(() =>
      transitionAcceptInvitation(invited, {
        actorUserId: IDS.owner1,
        tokenHashMatches: true,
        actorAlreadyActiveInOrg: true,
        nowUtc: NOW,
      }),
    ).toThrowError(expect.objectContaining({ httpStatus: 409, code: "CONFLICT" }));

    const active = transitionAcceptInvitation(invited, {
      actorUserId: IDS.owner1,
      tokenHashMatches: true,
      actorAlreadyActiveInOrg: false,
      nowUtc: new Date(NOW.getTime() + 60_000),
    });
    expect(active.status).toBe("ACTIVE");
    expect(active.userId).toBe(IDS.owner1);
    expect(active.invitedEmail).toBeNull();
    expect(active.invitationTokenHash).toBeNull();
    expect(active.invitationExpiresAtUtc).toBeNull();
    expect(toMembershipSummary(active).invitedEmail).toBeNull();
    expect(toMembershipSummary(active).invitationExpiresAtUtc).toBeNull();

    expect(() => assertCanActivateMembershipDirectly(active)).toThrowError(
      expect.objectContaining({ httpStatus: 410, code: "INVITATION_EXPIRED_OR_CONSUMED" }),
    );
    expect(() =>
      transitionAcceptInvitation(active, {
        actorUserId: IDS.athlete,
        tokenHashMatches: true,
        actorAlreadyActiveInOrg: false,
        nowUtc: NOW,
      }),
    ).toThrowError(
      expect.objectContaining({ httpStatus: 410, code: "INVITATION_EXPIRED_OR_CONSUMED" }),
    );
    expect(() =>
      transitionReinviteRevokedMembership(active, {
        orgRole: "ORG_MANAGER",
        invitedEmail: "re@test.oak.invalid",
        invitationTokenHash: OTHER_HASH,
        nowUtc: NOW,
      }),
    ).toThrowError(expect.objectContaining({ httpStatus: 409, code: "CONFLICT" }));

    expect(() =>
      transitionRevokeMembership(active, { activeOrgOwnerCount: 1, nowUtc: NOW }),
    ).toThrowError(
      expect.objectContaining({ httpStatus: 409, code: "LAST_ORG_OWNER_CANNOT_BE_REMOVED" }),
    );
    expect(() => assertCanChangeOrgRole(active, "ORG_MANAGER", 1)).toThrowError(
      expect.objectContaining({ httpStatus: 409, code: "LAST_ORG_OWNER_CANNOT_BE_REMOVED" }),
    );
    expect(() => assertCanChangeOrgRole(active, "ORG_MANAGER", 2)).not.toThrow();
    expect(() => assertCanChangeOrgRole(active, "ORG_OWNER", 1)).not.toThrow();

    const revokedFromInvite = transitionRevokeMembership(invited, {
      activeOrgOwnerCount: 0,
      nowUtc: NOW,
    });
    expect(revokedFromInvite.status).toBe("REVOKED");
    expect(revokedFromInvite.userId).toBeNull();
    expect(revokedFromInvite.invitedEmail).toBeNull();
    expect(revokedFromInvite.invitationTokenHash).toBeNull();

    const revokedFromActive = transitionRevokeMembership(active, {
      activeOrgOwnerCount: 2,
      nowUtc: NOW,
    });
    expect(revokedFromActive.status).toBe("REVOKED");
    expect(revokedFromActive.userId).toBe(IDS.owner1);
    expect(revokedFromActive.invitedEmail).toBeNull();
    expect(revokedFromActive.invitationTokenHash).toBeNull();

    expect(() =>
      transitionRevokeMembership(revokedFromActive, { activeOrgOwnerCount: 2, nowUtc: NOW }),
    ).toThrowError(expect.objectContaining({ httpStatus: 409, code: "CONFLICT" }));
    expect(() => assertCanActivateMembershipDirectly(revokedFromActive)).toThrowError(
      expect.objectContaining({ httpStatus: 409, code: "MEMBERSHIP_REINVITE_REQUIRED" }),
    );
    expect(() =>
      transitionAcceptInvitation(revokedFromActive, {
        actorUserId: IDS.owner1,
        tokenHashMatches: true,
        actorAlreadyActiveInOrg: false,
        nowUtc: NOW,
      }),
    ).toThrowError(
      expect.objectContaining({ httpStatus: 409, code: "MEMBERSHIP_REINVITE_REQUIRED" }),
    );

    const reinvited: OrganizationMembership = transitionReinviteRevokedMembership(
      revokedFromActive,
      {
        orgRole: "ORG_MANAGER",
        invitedEmail: "back@test.oak.invalid",
        invitationTokenHash: OTHER_HASH,
        nowUtc: NOW,
      },
    );
    expect(reinvited.status).toBe("INVITED");
    expect(reinvited.userId).toBeNull();
    expect(reinvited.orgRole).toBe("ORG_MANAGER");
    expect(reinvited.invitedEmail).toBe("back@test.oak.invalid");
    expect(reinvited.invitationTokenHash).toBe(OTHER_HASH);
    expect(reinvited.acceptedAtUtc).toBeNull();
    expect(reinvited.revokedAtUtc).toBeNull();
  });
});

describe("P2-005 RBAC deny-by-default matrix", () => {
  it("enforces ORG_OWNER, ORG_MANAGER, ORG_VIEWER permissions and denies unknown/cross-tenant/non-active", async () => {
    for (const perm of ORG_PERMISSIONS) {
      expect(hasOrgPermission("ORG_OWNER", perm)).toBe(true);
    }
    expect(hasOrgPermission("ORG_MANAGER", "org:events:write")).toBe(true);
    expect(hasOrgPermission("ORG_MANAGER", "org:participants:export_csv")).toBe(true);
    expect(hasOrgPermission("ORG_MANAGER", "org:communications:send")).toBe(true);
    expect(hasOrgPermission("ORG_MANAGER", "org:members:invite")).toBe(false);
    expect(hasOrgPermission("ORG_MANAGER", "org:members:revoke")).toBe(false);
    expect(hasOrgPermission("ORG_MANAGER", "org:members:reinvite")).toBe(false);

    expect(hasOrgPermission("ORG_VIEWER", "org:members:read")).toBe(true);
    expect(hasOrgPermission("ORG_VIEWER", "org:events:write")).toBe(false);
    expect(hasOrgPermission("ORG_VIEWER", "org:participants:export_csv")).toBe(false);
    expect(hasOrgPermission("ORG_VIEWER", "org:communications:send")).toBe(false);
    expect(hasOrgPermission("ORG_OWNER", "org:unknown:perm" as never)).toBe(false);

    expect(() => assertCanAcceptInvitation(makeActor("anon"))).toThrowError(
      expect.objectContaining({ httpStatus: 401 }),
    );
    expect(() => assertCanAcceptInvitation(makeActor("admin"))).toThrowError(
      expect.objectContaining({ httpStatus: 403 }),
    );
    expect(assertCanAcceptInvitation(makeActor("athlete")).userId).toBe(IDS.athlete);
    expect(() => assertProSpaceEligibleActor(makeActor("anon"))).toThrowError(
      expect.objectContaining({ httpStatus: 401 }),
    );
    expect(() => assertProSpaceEligibleActor(makeActor("admin"))).toThrowError(
      expect.objectContaining({ httpStatus: 403 }),
    );

    expect(() =>
      assertOrgPermission(makeActor("owner1"), IDS.org1, "org:members:invite"),
    ).not.toThrow();
    expect(() =>
      assertOrgPermission(makeActor("manager1"), IDS.org1, "org:members:invite"),
    ).toThrowError(expect.objectContaining({ httpStatus: 403 }));
    expect(() =>
      assertOrgPermission(makeActor("viewer1"), IDS.org1, "org:participants:export_csv"),
    ).toThrowError(expect.objectContaining({ httpStatus: 403 }));
    expect(() =>
      assertOrgPermission(makeActor("owner2"), IDS.org1, "org:members:read"),
    ).toThrowError(expect.objectContaining({ httpStatus: 403 }));
    expect(() =>
      authorizeOrgAction(makeActor("owner2"), IDS.org1, "org:events:read", {
        hideExistenceAsNotFound: true,
      }),
    ).toThrowError(expect.objectContaining({ httpStatus: 404 }));

    for (const status of ["INVITED", "REVOKED"] as const) {
      expect(() =>
        authorizeOrgAction(makeActor("owner1"), IDS.org1, "org:members:read", {
          explicitMembership: { organizationId: IDS.org1, orgRole: "ORG_OWNER", status },
        }),
      ).toThrowError(expect.objectContaining({ httpStatus: 403 }));
    }
    expect(
      authorizeOrgAction(makeActor("owner1"), IDS.org1, "org:members:read", {
        explicitMembership: { organizationId: IDS.org1, orgRole: "ORG_VIEWER", status: "ACTIVE" },
      }),
    ).toEqual({
      organizationId: IDS.org1,
      slug: "club-oak-1",
      displayName: "Club OAK 1",
      orgRole: "ORG_VIEWER",
    });
    expect(
      authorizeOrgAction(makeActor("athlete"), IDS.org1, "org:members:read", {
        explicitMembership: { organizationId: IDS.org1, orgRole: "ORG_VIEWER", status: "ACTIVE" },
      }),
    ).toEqual({
      organizationId: IDS.org1,
      slug: "",
      displayName: "",
      orgRole: "ORG_VIEWER",
    });
    expect(
      authorizeOrgAction(makeActor("athlete"), IDS.org1, "org:members:read", {
        explicitMembership: {
          organizationId: IDS.org1,
          orgRole: "ORG_OWNER",
          status: "ACTIVE",
          slug: "club-direct",
          displayName: "Club Direct",
        },
      }),
    ).toEqual({
      organizationId: IDS.org1,
      slug: "club-direct",
      displayName: "Club Direct",
      orgRole: "ORG_OWNER",
    });
    expect(() =>
      authorizeOrgAction(makeActor("owner1"), IDS.org1, "org:members:invite", {
        explicitMembership: { organizationId: IDS.org1, orgRole: "ORG_VIEWER", status: "ACTIVE" },
      }),
    ).toThrowError(expect.objectContaining({ httpStatus: 403 }));
    expect(() =>
      authorizeOrgAction(makeActor("owner1"), IDS.org1, "org:members:read", {
        explicitMembership: null,
        hideExistenceAsNotFound: true,
      }),
    ).toThrowError(expect.objectContaining({ httpStatus: 404 }));

    const repo = makeMockRepo();
    await expect(
      requireOrgMembership(makeActor("anon"), IDS.org1, "org:members:read", {
        organizationRepository: repo,
      }),
    ).rejects.toMatchObject({ httpStatus: 401 });
    expect(repo.getActorMembershipForOrganization).not.toHaveBeenCalled();

    const revokedRepo = makeMockRepo({
      getActorMembershipForOrganization: vi.fn(async () => ({
        organizationId: IDS.org1,
        orgRole: "ORG_OWNER" as const,
        status: "REVOKED" as const,
      })),
    });
    await expect(
      requireOrgMembership(makeActor("owner1"), IDS.org1, "org:members:read", {
        organizationRepository: revokedRepo,
      }),
    ).rejects.toMatchObject({ httpStatus: 403 });
  });
});

describe("P2-005 application use cases, route facade, and Route Handlers", () => {
  it("executes use cases with zero token exposure, rate limits (429), and structured logs", async () => {
    vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    const repo = makeMockRepo();
    const rateLimiter = createInMemoryRateLimiter();
    let dispatchedToken: string | null = null;

    expect(
      await listActiveOrganizations(makeActor("owner1"), { organizationRepository: repo }),
    ).toHaveLength(1);
    expect(
      await getPublicOrganizationSummary(IDS.org1, { organizationRepository: repo }),
    ).toMatchObject({ slug: "club-oak-1" });
    expect(
      (
        await listOrganizationMembers(
          IDS.org1,
          { pagina: "1", pageSize: "25" },
          {
            actor: makeActor("owner1"),
            organizationRepository: repo,
            rateLimiter,
            correlationId: IDS.correlationId,
          },
        )
      ).totalItems,
    ).toBe(1);
    await expect(
      listOrganizationMembers(
        IDS.org1,
        { pageSize: "5000" },
        {
          actor: makeActor("owner1"),
          organizationRepository: repo,
          rateLimiter,
          correlationId: IDS.correlationId,
        },
      ),
    ).rejects.toMatchObject({ httpStatus: 422 });

    const invited = await inviteOrganizationMember(
      IDS.org1,
      { invitedEmail: "coach@test.oak.invalid", orgRole: "ORG_MANAGER" },
      {
        actor: makeActor("owner1"),
        organizationRepository: repo,
        rateLimiter,
        correlationId: IDS.correlationId,
        nowUtc: NOW,
        invitationDispatcher: async (payload) => {
          dispatchedToken = payload.rawToken;
        },
      },
    );
    expect(invited.status).toBe("INVITED");
    expect(dispatchedToken).toBeTruthy();
    expect(JSON.stringify(invited)).not.toContain(String(dispatchedToken));

    expect(
      await acceptOrganizationInvitation(
        { token: String(dispatchedToken) },
        {
          actor: makeActor("athlete"),
          organizationRepository: repo,
          rateLimiter,
          clientIp: "127.0.0.1",
          correlationId: IDS.correlationId,
          nowUtc: NOW,
        },
      ),
    ).toMatchObject({ status: "ACTIVE", redirectTo: "/pro" });
    expect(
      (
        await revokeOrganizationMember(IDS.org1, IDS.mem1, {
          actor: makeActor("owner1"),
          organizationRepository: repo,
          rateLimiter,
          correlationId: IDS.correlationId,
          nowUtc: NOW,
        })
      ).status,
    ).toBe("REVOKED");
    expect(
      (
        await reinviteRevokedMember(
          IDS.org1,
          IDS.mem1,
          { invitedEmail: "coach2@test.oak.invalid", orgRole: "ORG_VIEWER" },
          {
            actor: makeActor("owner1"),
            organizationRepository: repo,
            rateLimiter,
            correlationId: IDS.correlationId,
            nowUtc: NOW,
            invitationDispatcher: async () => undefined,
          },
        )
      ).userId,
    ).toBeNull();
    expect(
      await expireStaleInvitations({
        organizationRepository: repo,
        correlationId: IDS.correlationId,
        nowUtc: NOW,
      }),
    ).toEqual({ expiredCount: 2 });

    const tight = createInMemoryRateLimiter();
    for (let i = 0; i < 10; i += 1) {
      await acceptOrganizationInvitation(
        { token: "x".repeat(40) },
        {
          actor: makeActor("athlete"),
          organizationRepository: repo,
          rateLimiter: tight,
          clientIp: "127.0.0.1",
          correlationId: IDS.correlationId,
        },
      );
    }
    await expect(
      acceptOrganizationInvitation(
        { token: "x".repeat(40) },
        {
          actor: makeActor("athlete"),
          organizationRepository: repo,
          rateLimiter: tight,
          clientIp: "127.0.0.1",
          correlationId: IDS.correlationId,
        },
      ),
    ).rejects.toMatchObject({ httpStatus: 429 });

    for (let i = 0; i < 20; i += 1) {
      await inviteOrganizationMember(
        IDS.org1,
        { invitedEmail: "m@test.oak.invalid", orgRole: "ORG_VIEWER" },
        {
          actor: makeActor("owner1"),
          organizationRepository: repo,
          rateLimiter: tight,
          correlationId: IDS.correlationId,
        },
      );
    }
    await expect(
      revokeOrganizationMember(IDS.org1, IDS.mem1, {
        actor: makeActor("owner1"),
        organizationRepository: repo,
        rateLimiter: tight,
        correlationId: IDS.correlationId,
      }),
    ).rejects.toMatchObject({ httpStatus: 429 });
    await expect(
      reinviteRevokedMember(
        IDS.org1,
        IDS.mem1,
        { invitedEmail: "m@test.oak.invalid", orgRole: "ORG_VIEWER" },
        {
          actor: makeActor("owner1"),
          organizationRepository: repo,
          rateLimiter: tight,
          correlationId: IDS.correlationId,
        },
      ),
    ).rejects.toMatchObject({ httpStatus: 429 });

    for (let i = 0; i < 60; i += 1) {
      await listOrganizationMembers(
        IDS.org1,
        {},
        {
          actor: makeActor("owner1"),
          organizationRepository: repo,
          rateLimiter: tight,
          correlationId: IDS.correlationId,
        },
      );
    }
    await expect(
      listOrganizationMembers(
        IDS.org1,
        {},
        {
          actor: makeActor("owner1"),
          organizationRepository: repo,
          rateLimiter: tight,
          correlationId: IDS.correlationId,
        },
      ),
    ).rejects.toMatchObject({ httpStatus: 429 });
  });

  it("validates GET 405 POST-only, Origin/Host CSRF, malformed JSON, correlationId, and no-store", async () => {
    vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    vi.stubEnv("APP_ENV", "test");
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "http://127.0.0.1:3000");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:54321");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "synthetic-anon-key");
    const repo = makeMockRepo();

    const getRes = await acceptInviteGet(
      new Request("http://127.0.0.1:3000/api/v1/pro/invitations/accept?token=abcdef"),
    );
    expect(getRes.status).toBe(405);
    expect(getRes.headers.get("allow")).toBe("POST");
    expect(getRes.headers.get("cache-control")).toBe("no-store");
    expect(getRes.headers.get("x-oak-correlation-id")).toBeTruthy();
    expect(
      createMethodNotAllowedPostOnlyResult(
        new Request("http://127.0.0.1:3000/api/v1/pro/invitations/accept"),
      ).status,
    ).toBe(405);

    const evilHeaders = {
      origin: "https://evil.example.invalid",
      host: "127.0.0.1:3000",
      "content-type": "application/json",
    };
    expect(
      (
        await inviteMemberPost(
          new Request(`http://127.0.0.1:3000/api/v1/pro/organizations/${IDS.org1}/members/invite`, {
            method: "POST",
            headers: evilHeaders,
            body: "{}",
          }),
          { params: Promise.resolve({ organizationId: IDS.org1 }) },
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await acceptInvitePost(
          new Request("http://127.0.0.1:3000/api/v1/pro/invitations/accept", {
            method: "POST",
            headers: evilHeaders,
            body: "{}",
          }),
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await revokeMemberPost(
          new Request(
            `http://127.0.0.1:3000/api/v1/pro/organizations/${IDS.org1}/members/${IDS.mem1}/revoke`,
            { method: "POST", headers: evilHeaders },
          ),
          { params: Promise.resolve({ organizationId: IDS.org1, membershipId: IDS.mem1 }) },
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await reinviteMemberPost(
          new Request(
            `http://127.0.0.1:3000/api/v1/pro/organizations/${IDS.org1}/members/${IDS.mem1}/reinvite`,
            { method: "POST", headers: evilHeaders, body: "{}" },
          ),
          { params: Promise.resolve({ organizationId: IDS.org1, membershipId: IDS.mem1 }) },
        )
      ).status,
    ).toBe(403);

    const sameOriginHeaders = { origin: "http://127.0.0.1:3000", host: "127.0.0.1:3000" };
    expect(
      (
        await executeOrganizationRoute(
          new Request(`http://127.0.0.1:3000/api/v1/pro/organizations/${IDS.org1}/members`),
          {
            requireSameOrigin: false,
            parseJsonBody: false,
            successStatus: 200,
            overrides: {
              actor: makeActor("anon"),
              organizationRepository: repo,
              rateLimiter: createInMemoryRateLimiter(),
              appUrl: "http://127.0.0.1:3000",
            },
            run: (ctx) => listOrganizationMembers(IDS.org1, {}, ctx),
          },
        )
      ).status,
    ).toBe(401);

    expect(
      (
        await executeOrganizationRoute(
          new Request("http://127.0.0.1:3000/api/v1/pro/invitations/accept", {
            method: "POST",
            headers: sameOriginHeaders,
            body: "   ",
          }),
          {
            requireSameOrigin: true,
            parseJsonBody: true,
            successStatus: 200,
            overrides: {
              actor: makeActor("athlete"),
              organizationRepository: repo,
              appUrl: "http://127.0.0.1:3000",
            },
            run: (ctx, body) => acceptOrganizationInvitation(body, ctx),
          },
        )
      ).status,
    ).toBe(400);

    expect(
      (
        await executeOrganizationRoute(
          new Request("http://127.0.0.1:3000/api/v1/pro/invitations/accept", {
            method: "POST",
            headers: sameOriginHeaders,
            body: "{bad",
          }),
          {
            requireSameOrigin: true,
            parseJsonBody: true,
            successStatus: 200,
            overrides: {
              actor: makeActor("athlete"),
              organizationRepository: repo,
              appUrl: "http://127.0.0.1:3000",
            },
            run: (ctx, body) => acceptOrganizationInvitation(body, ctx),
          },
        )
      ).status,
    ).toBe(400);

    const rlRes = await executeOrganizationRoute(
      new Request("http://127.0.0.1:3000/api/v1/pro/organizations/x/members"),
      {
        requireSameOrigin: false,
        parseJsonBody: false,
        successStatus: 200,
        overrides: {
          actor: makeActor("owner1"),
          organizationRepository: repo,
          appUrl: "http://127.0.0.1:3000",
        },
        run: async () => {
          throw new OrganizationDomainError({
            code: "TOO_MANY_REQUESTS",
            httpStatus: 429,
            messageKey: "oak.errors.rateLimit.exceeded",
            userMessageEs: "Espera unos segundos.",
            retryAfterSeconds: 42,
          });
        },
      },
    );
    expect(rlRes.status).toBe(429);
    expect(rlRes.headers["Retry-After"]).toBe("42");

    expect(
      (
        await executeOrganizationRoute(
          new Request("http://127.0.0.1:3000/api/v1/pro/organizations/x/members"),
          {
            requireSameOrigin: false,
            parseJsonBody: false,
            successStatus: 200,
            overrides: {
              actor: makeActor("owner1"),
              organizationRepository: repo,
              appUrl: "http://127.0.0.1:3000",
            },
            run: async () => {
              throw forbiddenOriginError();
            },
          },
        )
      ).status,
    ).toBe(403);

    const internalRes = await executeOrganizationRoute(
      new Request("http://127.0.0.1:3000/api/v1/pro/organizations/x/members"),
      {
        requireSameOrigin: false,
        parseJsonBody: false,
        successStatus: 200,
        overrides: {
          actor: makeActor("owner1"),
          organizationRepository: repo,
          appUrl: "http://127.0.0.1:3000",
        },
        run: async () => {
          throw new Error("db secret boom");
        },
      },
    );
    expect(internalRes.status).toBe(500);
    expect(JSON.stringify(internalRes.body)).not.toContain("db secret boom");

    const directGet = await listMembersGet(
      new Request(
        `http://127.0.0.1:3000/api/v1/pro/organizations/${IDS.org1}/members?pagina=1&pageSize=25`,
      ),
      { params: Promise.resolve({ organizationId: IDS.org1 }) },
    );
    expect(directGet.headers.get("cache-control")).toBe("no-store");
    expect(directGet.headers.get("x-oak-correlation-id")).toBeTruthy();
    expect(directGet.status).toBeGreaterThanOrEqual(400);
  });
});

function createFakeDbExecutor(
  handler: (sql: string, params?: readonly unknown[]) => DbQueryResult<QueryResultRow>,
): DbExecutor {
  return {
    driver: "pg",
    async query<TRow extends QueryResultRow = QueryResultRow>(
      text: string,
      params?: readonly unknown[],
    ): Promise<DbQueryResult<TRow>> {
      if (text.startsWith("SET LOCAL ROLE") || text.startsWith("SELECT set_config")) {
        return { rows: [], rowCount: 0 };
      }
      return handler(text, params) as DbQueryResult<TRow>;
    },
    async transaction<T>(fn: (tx: DbExecutor) => Promise<T>): Promise<T> {
      return fn(this);
    },
    async close(): Promise<void> {
      return;
    },
  };
}

describe("P2-005 infrastructure: createPgOrganizationRepository SQL & error branches", () => {
  it("covers list/find/getActorMembership, date mapping, null rows, and empty results", async () => {
    const expiryDate = new Date(NOW.getTime() + INVITATION_TTL_MS);
    const repo = createPgOrganizationRepository(
      createFakeDbExecutor((sql) => {
        if (
          sql.includes("JOIN public.organizations o ON o.id = m.organization_id") &&
          sql.includes("ORDER BY o.slug")
        ) {
          return {
            rows: [
              {
                organization_id: IDS.org1,
                slug: "club-oak-1",
                display_name: "Club OAK 1",
                org_role: "ORG_OWNER",
              },
            ],
            rowCount: 1,
          };
        }
        if (sql.includes("CASE m.status WHEN 'ACTIVE'")) {
          return {
            rows: [
              {
                organization_id: IDS.org1,
                org_role: "ORG_OWNER",
                status: "ACTIVE",
                slug: "club-oak-1",
                display_name: "Club OAK 1",
              },
            ],
            rowCount: 1,
          };
        }
        if (sql.includes("SELECT id, slug, display_name, municipality")) {
          return {
            rows: [
              {
                id: IDS.org1,
                slug: "club-oak-1",
                display_name: "Club OAK 1",
                municipality: "Cercedilla",
              },
            ],
            rowCount: 1,
          };
        }
        if (sql.includes("SELECT COUNT(*)::int AS total")) {
          return { rows: [{ total: 3 }], rowCount: 1 };
        }
        if (sql.includes("FROM public.organization_memberships") && sql.includes("OFFSET")) {
          return {
            rows: [
              {
                id: IDS.mem1,
                organization_id: IDS.org1,
                user_id: IDS.owner1,
                org_role: "ORG_OWNER",
                status: "ACTIVE",
                invited_email: null,
                invitation_expires_at_utc: null,
                accepted_at_utc: NOW,
                revoked_at_utc: null,
              },
              {
                id: IDS.org2,
                organization_id: IDS.org1,
                user_id: null,
                org_role: "ORG_VIEWER",
                status: "INVITED",
                invited_email: "inv@test.oak.invalid",
                invitation_expires_at_utc: expiryDate.toISOString(),
                accepted_at_utc: null,
                revoked_at_utc: null,
              },
              {
                id: IDS.manager1,
                organization_id: IDS.org1,
                user_id: IDS.manager1,
                org_role: "ORG_MANAGER",
                status: "REVOKED",
                invited_email: null,
                invitation_expires_at_utc: "not-a-valid-date",
                accepted_at_utc: NOW.toISOString(),
                revoked_at_utc: NOW.toISOString(),
              },
            ],
            rowCount: 3,
          };
        }
        return { rows: [], rowCount: 0 };
      }),
    );

    expect(await repo.listActiveOrganizationsForUser(IDS.owner1)).toHaveLength(1);
    expect(await repo.getActorMembershipForOrganization(IDS.owner1, IDS.org1)).toMatchObject({
      status: "ACTIVE",
      orgRole: "ORG_OWNER",
    });
    expect(await repo.findPublicOrganizationSummary(IDS.org1)).toMatchObject({
      municipality: "Cercedilla",
    });
    const page = await repo.listOrganizationMembers({
      actorUserId: IDS.owner1,
      organizationId: IDS.org1,
      pagina: 1,
      pageSize: 25,
    });
    expect(page.totalItems).toBe(3);
    expect(page.items[0]?.acceptedAtUtc).toBe(NOW.toISOString());
    expect(page.items[1]?.invitedEmail).toBe("inv@test.oak.invalid");
    expect(page.items[2]?.invitationExpiresAtUtc).toBeNull();

    const emptyRepo = createPgOrganizationRepository(
      createFakeDbExecutor(() => ({ rows: [], rowCount: 0 })),
    );
    expect(await emptyRepo.getActorMembershipForOrganization(IDS.owner1, IDS.org1)).toBeNull();
    expect(await emptyRepo.findPublicOrganizationSummary(IDS.org1)).toBeNull();
    expect(
      await emptyRepo.listOrganizationMembers({
        actorUserId: IDS.owner1,
        organizationId: IDS.org1,
        pagina: 1,
        pageSize: 25,
      }),
    ).toEqual({ items: [], totalItems: 0 });
  });

  it("covers createInvitation, acceptInvitation, revokeMembership, reinviteMembership, and expireStaleInvitations branches", async () => {
    const rawCandidate = "m".repeat(43);
    const candidateHash = hashInvitationTokenSha256(rawCandidate);
    const expiryIso = computeInvitationExpiresAtUtc(NOW);
    const auditActions: string[] = [];

    // 1. Happy createInvitation + suspended org + duplicate check + PG 23505 + unknown error
    const createHappy = createPgOrganizationRepository(
      createFakeDbExecutor((sql) => {
        if (sql.includes("SELECT status")) {
          return { rows: [{ status: "ACTIVE" }], rowCount: 1 };
        }
        if (sql.includes("lower(invited_email)")) {
          return { rows: [], rowCount: 0 };
        }
        if (sql.includes("INSERT INTO public.organization_memberships")) {
          return {
            rows: [
              {
                id: IDS.mem1,
                organization_id: IDS.org1,
                user_id: null,
                org_role: "ORG_MANAGER",
                status: "INVITED",
                invited_email: "new@test.oak.invalid",
                invitation_expires_at_utc: expiryIso,
                accepted_at_utc: null,
                revoked_at_utc: null,
              },
            ],
            rowCount: 1,
          };
        }
        if (sql.includes("INSERT INTO public.audit_logs")) {
          auditActions.push("INVITED");
          return { rows: [], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      }),
    );
    const created = await createHappy.createInvitation({
      organizationId: IDS.org1,
      actorUserId: IDS.owner1,
      orgRole: "ORG_MANAGER",
      invitedEmail: "new@test.oak.invalid",
      invitationTokenHash: candidateHash,
      correlationId: IDS.correlationId,
      nowUtc: NOW,
    });
    expect(created.status).toBe("INVITED");

    const createSuspended = createPgOrganizationRepository(
      createFakeDbExecutor((sql) =>
        sql.includes("SELECT status")
          ? { rows: [{ status: "SUSPENDED" }], rowCount: 1 }
          : { rows: [], rowCount: 0 },
      ),
    );
    await expect(
      createSuspended.createInvitation({
        organizationId: IDS.org1,
        actorUserId: IDS.owner1,
        orgRole: "ORG_MANAGER",
        invitedEmail: "new@test.oak.invalid",
        invitationTokenHash: candidateHash,
        correlationId: IDS.correlationId,
        nowUtc: NOW,
      }),
    ).rejects.toMatchObject({ httpStatus: 403 });

    const createDuplicatePrecheck = createPgOrganizationRepository(
      createFakeDbExecutor((sql) => {
        if (sql.includes("SELECT status")) return { rows: [{ status: "ACTIVE" }], rowCount: 1 };
        if (sql.includes("lower(invited_email)")) return { rows: [{ id: IDS.mem1 }], rowCount: 1 };
        return { rows: [], rowCount: 0 };
      }),
    );
    await expect(
      createDuplicatePrecheck.createInvitation({
        organizationId: IDS.org1,
        actorUserId: IDS.owner1,
        orgRole: "ORG_MANAGER",
        invitedEmail: "dup@test.oak.invalid",
        invitationTokenHash: candidateHash,
        correlationId: IDS.correlationId,
        nowUtc: NOW,
      }),
    ).rejects.toMatchObject({ httpStatus: 409, code: "CONFLICT" });

    for (const thrown of [
      Object.assign(new Error("unique"), { code: "23505" }),
      new Error("boom"),
    ]) {
      const createErrRepo = createPgOrganizationRepository(
        createFakeDbExecutor((sql) => {
          if (sql.includes("SELECT status")) return { rows: [{ status: "ACTIVE" }], rowCount: 1 };
          if (sql.includes("INSERT INTO public.organization_memberships")) throw thrown;
          return { rows: [], rowCount: 0 };
        }),
      );
      await expect(
        createErrRepo.createInvitation({
          organizationId: IDS.org1,
          actorUserId: IDS.owner1,
          orgRole: "ORG_MANAGER",
          invitedEmail: "race@test.oak.invalid",
          invitationTokenHash: candidateHash,
          correlationId: IDS.correlationId,
          nowUtc: NOW,
        }),
      ).rejects.toThrow();
    }

    // 2. acceptInvitation happy, missing row, null hash, suspended org, already active, PG 23505, unknown error
    const acceptMissing = createPgOrganizationRepository(
      createFakeDbExecutor(() => ({ rows: [], rowCount: 0 })),
    );
    await expect(
      acceptMissing.acceptInvitation({
        rawToken: rawCandidate,
        actorUserId: IDS.athlete,
        correlationId: IDS.correlationId,
        nowUtc: NOW,
      }),
    ).rejects.toMatchObject({ httpStatus: 410 });

    const acceptNullHash = createPgOrganizationRepository(
      createFakeDbExecutor((sql) => {
        if (sql.includes("WHERE invitation_token_hash = $1")) {
          return {
            rows: [
              {
                id: IDS.mem1,
                organization_id: IDS.org1,
                user_id: null,
                org_role: "ORG_VIEWER",
                status: "INVITED",
                invited_email: "inv@test.oak.invalid",
                invitation_token_hash: null,
                invitation_expires_at_utc: expiryIso,
                accepted_at_utc: null,
                revoked_at_utc: null,
              },
            ],
            rowCount: 1,
          };
        }
        if (sql.includes("SELECT status")) return { rows: [{ status: "ACTIVE" }], rowCount: 1 };
        return { rows: [], rowCount: 0 };
      }),
    );
    await expect(
      acceptNullHash.acceptInvitation({
        rawToken: rawCandidate,
        actorUserId: IDS.athlete,
        correlationId: IDS.correlationId,
        nowUtc: NOW,
      }),
    ).rejects.toMatchObject({ httpStatus: 410 });

    const makeAcceptRepo = (opts: {
      updateError?: unknown;
      alreadyActive?: boolean;
      orgStatus?: string;
    }) =>
      createPgOrganizationRepository(
        createFakeDbExecutor((sql) => {
          if (sql.includes("WHERE invitation_token_hash = $1")) {
            return {
              rows: [
                {
                  id: IDS.mem1,
                  organization_id: IDS.org1,
                  user_id: null,
                  org_role: "ORG_MANAGER",
                  status: "INVITED",
                  invited_email: "inv@test.oak.invalid",
                  invitation_token_hash: candidateHash,
                  invitation_expires_at_utc: expiryIso,
                  accepted_at_utc: null,
                  revoked_at_utc: null,
                },
              ],
              rowCount: 1,
            };
          }
          if (sql.includes("SELECT status")) {
            return { rows: [{ status: opts.orgStatus ?? "ACTIVE" }], rowCount: 1 };
          }
          if (sql.includes("AND status = 'ACTIVE'")) {
            return opts.alreadyActive
              ? { rows: [{ id: IDS.mem1 }], rowCount: 1 }
              : { rows: [], rowCount: 0 };
          }
          if (sql.includes("FROM public.users")) {
            return {
              rows: [
                {
                  email: "inv@test.oak.invalid",
                  email_verified_at_utc: NOW.toISOString(),
                  deleted_at_utc: null,
                },
              ],
              rowCount: 1,
            };
          }
          if (sql.includes("UPDATE public.organization_memberships") && opts.updateError) {
            throw opts.updateError;
          }
          if (sql.includes("INSERT INTO public.audit_logs")) {
            auditActions.push("ACCEPTED");
          }
          return { rows: [], rowCount: 1 };
        }),
      );

    expect(
      (
        await makeAcceptRepo({}).acceptInvitation({
          rawToken: rawCandidate,
          actorUserId: IDS.athlete,
          correlationId: IDS.correlationId,
          nowUtc: NOW,
        })
      ).status,
    ).toBe("ACTIVE");
    await expect(
      makeAcceptRepo({ orgStatus: "SUSPENDED" }).acceptInvitation({
        rawToken: rawCandidate,
        actorUserId: IDS.athlete,
        correlationId: IDS.correlationId,
        nowUtc: NOW,
      }),
    ).rejects.toMatchObject({ httpStatus: 403 });
    await expect(
      makeAcceptRepo({ alreadyActive: true }).acceptInvitation({
        rawToken: rawCandidate,
        actorUserId: IDS.athlete,
        correlationId: IDS.correlationId,
        nowUtc: NOW,
      }),
    ).rejects.toMatchObject({ httpStatus: 409 });
    await expect(
      makeAcceptRepo({
        updateError: Object.assign(new Error("dup"), { code: "23505" }),
      }).acceptInvitation({
        rawToken: rawCandidate,
        actorUserId: IDS.athlete,
        correlationId: IDS.correlationId,
        nowUtc: NOW,
      }),
    ).rejects.toMatchObject({ httpStatus: 409 });
    await expect(
      makeAcceptRepo({ updateError: new Error("pg fail") }).acceptInvitation({
        rawToken: rawCandidate,
        actorUserId: IDS.athlete,
        correlationId: IDS.correlationId,
        nowUtc: NOW,
      }),
    ).rejects.toThrow("pg fail");

    // 3. revokeMembership happy (2 owners) + not found
    const revokeRepo = createPgOrganizationRepository(
      createFakeDbExecutor((sql) => {
        if (sql.includes("ORDER BY id ASC")) {
          return {
            rows: [
              {
                id: IDS.mem1,
                organization_id: IDS.org1,
                user_id: IDS.owner1,
                org_role: "ORG_OWNER",
                status: "ACTIVE",
                invited_email: null,
                invitation_expires_at_utc: null,
                accepted_at_utc: NOW.toISOString(),
                revoked_at_utc: null,
              },
              {
                id: IDS.manager1,
                organization_id: IDS.org1,
                user_id: IDS.manager1,
                org_role: "ORG_OWNER",
                status: "ACTIVE",
                invited_email: null,
                invitation_expires_at_utc: null,
                accepted_at_utc: NOW.toISOString(),
                revoked_at_utc: null,
              },
            ],
            rowCount: 2,
          };
        }
        return { rows: [], rowCount: 1 };
      }),
    );
    expect(
      (
        await revokeRepo.revokeMembership({
          organizationId: IDS.org1,
          membershipId: IDS.mem1,
          actorUserId: IDS.owner1,
          correlationId: IDS.correlationId,
          nowUtc: NOW,
        })
      ).status,
    ).toBe("REVOKED");
    await expect(
      revokeRepo.revokeMembership({
        organizationId: IDS.org1,
        membershipId: IDS.viewer1,
        actorUserId: IDS.owner1,
        correlationId: IDS.correlationId,
        nowUtc: NOW,
      }),
    ).rejects.toMatchObject({ httpStatus: 404 });

    // 4. reinviteMembership happy, missing, duplicate precheck, PG 23505, unknown error
    const makeReinviteRepo = (opts: { found?: boolean; dup?: boolean; updateError?: unknown }) =>
      createPgOrganizationRepository(
        createFakeDbExecutor((sql) => {
          if (sql.includes("SELECT status")) return { rows: [{ status: "ACTIVE" }], rowCount: 1 };
          if (sql.includes("WHERE id = $1::uuid") && sql.includes("FOR UPDATE")) {
            if (opts.found === false) return { rows: [], rowCount: 0 };
            return {
              rows: [
                {
                  id: IDS.mem1,
                  organization_id: IDS.org1,
                  user_id: IDS.manager1,
                  org_role: "ORG_MANAGER",
                  status: "REVOKED",
                  invited_email: null,
                  invitation_expires_at_utc: null,
                  accepted_at_utc: NOW.toISOString(),
                  revoked_at_utc: NOW.toISOString(),
                },
              ],
              rowCount: 1,
            };
          }
          if (sql.includes("lower(invited_email)")) {
            return opts.dup
              ? { rows: [{ id: IDS.viewer1 }], rowCount: 1 }
              : { rows: [], rowCount: 0 };
          }
          if (sql.includes("UPDATE public.organization_memberships") && opts.updateError) {
            throw opts.updateError;
          }
          return { rows: [], rowCount: 1 };
        }),
      );

    expect(
      (
        await makeReinviteRepo({}).reinviteMembership({
          organizationId: IDS.org1,
          membershipId: IDS.mem1,
          actorUserId: IDS.owner1,
          orgRole: "ORG_VIEWER",
          invitedEmail: "re@test.oak.invalid",
          invitationTokenHash: OTHER_HASH,
          correlationId: IDS.correlationId,
          nowUtc: NOW,
        })
      ).userId,
    ).toBeNull();
    await expect(
      makeReinviteRepo({ found: false }).reinviteMembership({
        organizationId: IDS.org1,
        membershipId: IDS.mem1,
        actorUserId: IDS.owner1,
        orgRole: "ORG_VIEWER",
        invitedEmail: "re@test.oak.invalid",
        invitationTokenHash: OTHER_HASH,
        correlationId: IDS.correlationId,
        nowUtc: NOW,
      }),
    ).rejects.toMatchObject({ httpStatus: 404 });
    await expect(
      makeReinviteRepo({ dup: true }).reinviteMembership({
        organizationId: IDS.org1,
        membershipId: IDS.mem1,
        actorUserId: IDS.owner1,
        orgRole: "ORG_VIEWER",
        invitedEmail: "re@test.oak.invalid",
        invitationTokenHash: OTHER_HASH,
        correlationId: IDS.correlationId,
        nowUtc: NOW,
      }),
    ).rejects.toMatchObject({ httpStatus: 409 });
    await expect(
      makeReinviteRepo({
        updateError: Object.assign(new Error("dup"), { code: "23505" }),
      }).reinviteMembership({
        organizationId: IDS.org1,
        membershipId: IDS.mem1,
        actorUserId: IDS.owner1,
        orgRole: "ORG_VIEWER",
        invitedEmail: "re@test.oak.invalid",
        invitationTokenHash: OTHER_HASH,
        correlationId: IDS.correlationId,
        nowUtc: NOW,
      }),
    ).rejects.toMatchObject({ httpStatus: 409 });
    await expect(
      makeReinviteRepo({ updateError: new Error("pg reinvite fail") }).reinviteMembership({
        organizationId: IDS.org1,
        membershipId: IDS.mem1,
        actorUserId: IDS.owner1,
        orgRole: "ORG_VIEWER",
        invitedEmail: "re@test.oak.invalid",
        invitationTokenHash: OTHER_HASH,
        correlationId: IDS.correlationId,
        nowUtc: NOW,
      }),
    ).rejects.toThrow("pg reinvite fail");

    // 5. expireStaleInvitations loop
    const expireRepo = createPgOrganizationRepository(
      createFakeDbExecutor((sql) => {
        if (sql.includes("FOR UPDATE SKIP LOCKED")) {
          return {
            rows: [
              {
                id: IDS.mem1,
                organization_id: IDS.org1,
                user_id: null,
                org_role: "ORG_VIEWER",
                status: "INVITED",
                invited_email: "stale@test.oak.invalid",
                invitation_expires_at_utc: NOW.toISOString(),
                accepted_at_utc: null,
                revoked_at_utc: null,
              },
            ],
            rowCount: 1,
          };
        }
        return { rows: [], rowCount: 1 };
      }),
    );
    expect(
      await expireRepo.expireStaleInvitations({
        correlationId: IDS.correlationId,
        nowUtc: NOW,
      }),
    ).toBe(1);
    expect(auditActions).toContain("INVITED");
    expect(auditActions).toContain("ACCEPTED");
  });
});

describe("P2-005 Route Handlers end-to-end run: callbacks & remaining edge branches", () => {
  it("executes all 5 /api/v1/pro/** route handler callbacks plus invite 429, accept null timestamp, and request.text failure", async () => {
    vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    vi.stubEnv("APP_ENV", "test");
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "http://127.0.0.1:3000");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:54321");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "synthetic-anon-key");

    const syntheticInput = "p".repeat(43);
    const syntheticHash = hashInvitationTokenSha256(syntheticInput);
    const futureExpiry = new Date(Date.now() + INVITATION_TTL_MS).toISOString();
    const sameOriginHeaders = {
      origin: "http://127.0.0.1:3000",
      host: "127.0.0.1:3000",
      "content-type": "application/json",
    };

    mockState.routeExecutor = createFakeDbExecutor((sql) => {
      if (sql.includes("CASE m.status WHEN 'ACTIVE'")) {
        return {
          rows: [
            {
              organization_id: IDS.org1,
              org_role: "ORG_OWNER",
              status: "ACTIVE",
              slug: "club-oak-1",
              display_name: "Club OAK 1",
            },
          ],
          rowCount: 1,
        };
      }
      if (sql.includes("SELECT status")) {
        return { rows: [{ status: "ACTIVE" }], rowCount: 1 };
      }
      if (sql.includes("SELECT COUNT(*)::int AS total")) {
        return { rows: [{ total: 1 }], rowCount: 1 };
      }
      if (sql.includes("OFFSET")) {
        return {
          rows: [
            {
              id: IDS.mem1,
              organization_id: IDS.org1,
              user_id: IDS.owner1,
              org_role: "ORG_OWNER",
              status: "ACTIVE",
              invited_email: null,
              invitation_expires_at_utc: null,
              accepted_at_utc: NOW.toISOString(),
              revoked_at_utc: null,
            },
          ],
          rowCount: 1,
        };
      }
      if (sql.includes("WHERE invitation_token_hash = $1")) {
        return {
          rows: [
            {
              id: IDS.mem1,
              organization_id: IDS.org1,
              user_id: null,
              org_role: "ORG_VIEWER",
              status: "INVITED",
              invited_email: "inv@test.oak.invalid",
              invitation_token_hash: syntheticHash,
              invitation_expires_at_utc: futureExpiry,
              accepted_at_utc: null,
              revoked_at_utc: null,
            },
          ],
          rowCount: 1,
        };
      }
      if (sql.includes("FROM public.users")) {
        return {
          rows: [
            {
              email: "inv@test.oak.invalid",
              email_verified_at_utc: NOW.toISOString(),
              deleted_at_utc: null,
            },
          ],
          rowCount: 1,
        };
      }
      if (sql.includes("INSERT INTO public.organization_memberships")) {
        return {
          rows: [
            {
              id: IDS.mem1,
              organization_id: IDS.org1,
              user_id: null,
              org_role: "ORG_VIEWER",
              status: "INVITED",
              invited_email: "inv@test.oak.invalid",
              invitation_expires_at_utc: futureExpiry,
              accepted_at_utc: null,
              revoked_at_utc: null,
            },
          ],
          rowCount: 1,
        };
      }
      if (sql.includes("ORDER BY id ASC")) {
        return {
          rows: [
            {
              id: IDS.mem1,
              organization_id: IDS.org1,
              user_id: IDS.manager1,
              org_role: "ORG_MANAGER",
              status: "ACTIVE",
              invited_email: null,
              invitation_expires_at_utc: null,
              accepted_at_utc: NOW.toISOString(),
              revoked_at_utc: null,
            },
          ],
          rowCount: 1,
        };
      }
      if (sql.includes("WHERE id = $1::uuid") && sql.includes("FOR UPDATE")) {
        return {
          rows: [
            {
              id: IDS.mem1,
              organization_id: IDS.org1,
              user_id: IDS.manager1,
              org_role: "ORG_MANAGER",
              status: "REVOKED",
              invited_email: null,
              invitation_expires_at_utc: null,
              accepted_at_utc: NOW.toISOString(),
              revoked_at_utc: NOW.toISOString(),
            },
          ],
          rowCount: 1,
        };
      }
      return { rows: [], rowCount: 0 };
    });

    // 1. GET members with and without query params
    mockState.routeActor = makeActor("owner1");
    expect(
      (
        await listMembersGet(
          new Request(`http://127.0.0.1:3000/api/v1/pro/organizations/${IDS.org1}/members`),
          { params: Promise.resolve({ organizationId: IDS.org1 }) },
        )
      ).status,
    ).toBe(200);
    expect(
      (
        await listMembersGet(
          new Request(
            `http://127.0.0.1:3000/api/v1/pro/organizations/${IDS.org1}/members?pagina=1&pageSize=10`,
          ),
          { params: Promise.resolve({ organizationId: IDS.org1 }) },
        )
      ).status,
    ).toBe(200);

    // 2. POST invite (201)
    expect(
      (
        await inviteMemberPost(
          new Request(`http://127.0.0.1:3000/api/v1/pro/organizations/${IDS.org1}/members/invite`, {
            method: "POST",
            headers: sameOriginHeaders,
            body: JSON.stringify({ invitedEmail: "inv@test.oak.invalid", orgRole: "ORG_VIEWER" }),
          }),
          { params: Promise.resolve({ organizationId: IDS.org1 }) },
        )
      ).status,
    ).toBe(201);

    // 3. POST revoke (200)
    expect(
      (
        await revokeMemberPost(
          new Request(
            `http://127.0.0.1:3000/api/v1/pro/organizations/${IDS.org1}/members/${IDS.mem1}/revoke`,
            { method: "POST", headers: sameOriginHeaders },
          ),
          { params: Promise.resolve({ organizationId: IDS.org1, membershipId: IDS.mem1 }) },
        )
      ).status,
    ).toBe(200);

    // 4. POST reinvite (200)
    expect(
      (
        await reinviteMemberPost(
          new Request(
            `http://127.0.0.1:3000/api/v1/pro/organizations/${IDS.org1}/members/${IDS.mem1}/reinvite`,
            {
              method: "POST",
              headers: sameOriginHeaders,
              body: JSON.stringify({ invitedEmail: "re@test.oak.invalid", orgRole: "ORG_VIEWER" }),
            },
          ),
          { params: Promise.resolve({ organizationId: IDS.org1, membershipId: IDS.mem1 }) },
        )
      ).status,
    ).toBe(200);

    // 5. POST accept invitation (200)
    mockState.routeActor = makeActor("athlete");
    expect(
      (
        await acceptInvitePost(
          new Request("http://127.0.0.1:3000/api/v1/pro/invitations/accept", {
            method: "POST",
            headers: sameOriginHeaders,
            body: JSON.stringify({ token: syntheticInput }),
          }),
        )
      ).status,
    ).toBe(200);

    // Remaining application & facade branches (request.text throw, invite 429, accept null timestamp, default nowUtc)
    const unreadableReq = new Request("http://127.0.0.1:3000/api/v1/pro/invitations/accept", {
      method: "POST",
      headers: sameOriginHeaders,
      body: "{}",
    });
    vi.spyOn(unreadableReq, "text").mockRejectedValueOnce(new Error("stream failure"));
    expect(
      (
        await executeOrganizationRoute(unreadableReq, {
          requireSameOrigin: true,
          parseJsonBody: true,
          successStatus: 200,
          overrides: {
            actor: makeActor("athlete"),
            organizationRepository: makeMockRepo(),
            appUrl: "http://127.0.0.1:3000",
          },
          run: (ctx, body) => acceptOrganizationInvitation(body, ctx),
        })
      ).status,
    ).toBe(400);

    const nullTsRepo = makeMockRepo({
      acceptInvitation: vi.fn(async () => ({
        id: IDS.mem1,
        organizationId: IDS.org1,
        userId: IDS.athlete,
        orgRole: "ORG_VIEWER" as const,
        status: "ACTIVE" as const,
        invitedEmail: null,
        invitationExpiresAtUtc: null,
        acceptedAtUtc: null,
        revokedAtUtc: null,
      })),
    });
    const acceptedFallback = await acceptOrganizationInvitation(
      { token: syntheticInput },
      {
        actor: makeActor("athlete"),
        organizationRepository: nullTsRepo,
        rateLimiter: createInMemoryRateLimiter(),
        clientIp: "127.0.0.1",
        correlationId: IDS.correlationId,
      },
    );
    expect(acceptedFallback.acceptedAtUtc).toBeTruthy();

    const tightLimiter = createInMemoryRateLimiter();
    const simpleRepo = makeMockRepo();
    for (let i = 0; i < 20; i += 1) {
      await reinviteRevokedMember(
        IDS.org1,
        IDS.mem1,
        { invitedEmail: "m@test.oak.invalid", orgRole: "ORG_VIEWER" },
        {
          actor: makeActor("owner1"),
          organizationRepository: simpleRepo,
          rateLimiter: tightLimiter,
          correlationId: IDS.correlationId,
        },
      );
    }
    await expect(
      inviteOrganizationMember(
        IDS.org1,
        { invitedEmail: "m@test.oak.invalid", orgRole: "ORG_VIEWER" },
        {
          actor: makeActor("owner1"),
          organizationRepository: simpleRepo,
          rateLimiter: tightLimiter,
          correlationId: IDS.correlationId,
        },
      ),
    ).rejects.toMatchObject({ httpStatus: 429 });

    expect(
      (
        await revokeOrganizationMember(IDS.org1, IDS.mem1, {
          actor: makeActor("owner1"),
          organizationRepository: simpleRepo,
          rateLimiter: createInMemoryRateLimiter(),
          correlationId: IDS.correlationId,
        })
      ).status,
    ).toBe("REVOKED");
    expect(
      await expireStaleInvitations({
        organizationRepository: simpleRepo,
        correlationId: IDS.correlationId,
      }),
    ).toEqual({ expiredCount: 2 });
  });
});
