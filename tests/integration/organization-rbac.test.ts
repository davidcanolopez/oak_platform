import { PGlite } from "@electric-sql/pglite";
import { afterEach, describe, expect, it, vi } from "vitest";
import { listMigrationFiles } from "../../scripts/db/with-ephemeral-pg";
import {
  buildAuthenticatedActorContext,
  createInMemoryRateLimiter,
  type ActorContext,
} from "@/modules/identity";
import {
  acceptOrganizationInvitation,
  createPgOrganizationRepository,
  expireStaleInvitations,
  getPublicOrganizationSummary,
  hashInvitationTokenSha256,
  inviteOrganizationMember,
  listActiveOrganizations,
  listOrganizationMembers,
  reinviteRevokedMember,
  revokeOrganizationMember,
} from "@/modules/organization";
import {
  createPgliteDbExecutor,
  withRlsContext,
  type DbExecutor,
} from "@/shared/infrastructure/db";
import { withSystemBypassTx } from "@/shared/infrastructure/db/admin-client";

const openExecutors: DbExecutor[] = [];

const IDS = {
  org1: "13000000-0000-4000-8000-000000000001",
  org2: "13000000-0000-4000-8000-000000000002",
  orgSuspended: "13000000-0000-4000-8000-000000000003",
  owner1: "23000000-0000-4000-8000-000000000001",
  manager1: "23000000-0000-4000-8000-000000000002",
  viewer1: "23000000-0000-4000-8000-000000000003",
  owner2: "23000000-0000-4000-8000-000000000004",
  athleteNew: "23000000-0000-4000-8000-000000000005",
  athleteSecondOwner: "23000000-0000-4000-8000-000000000006",
  adminMfa: "23000000-0000-4000-8000-000000000007",
  memOwner1: "33000000-0000-4000-8000-000000000001",
  memManager1: "33000000-0000-4000-8000-000000000002",
  memViewer1: "33000000-0000-4000-8000-000000000003",
  memOwner2: "33000000-0000-4000-8000-000000000004",
  eventOrg1Pub: "43000000-0000-4000-8000-000000000001",
  correlationId: "a3000000-0000-4000-8000-000000000001",
} as const;

async function createMigratedDb(): Promise<DbExecutor> {
  const pglite = new PGlite();
  const executor = createPgliteDbExecutor(pglite);
  openExecutors.push(executor);

  for (const migration of listMigrationFiles()) {
    await pglite.transaction(async (pgTx) => {
      await pgTx.exec(migration.sql);
      await pgTx.query(
        `INSERT INTO public.oak_schema_migrations (version, name, checksum_sha256)
         VALUES ($1, $2, $3)`,
        [migration.version, migration.name, migration.checksumSha256],
      );
    });
  }

  return executor;
}

function actorFor(
  userId: string,
  platformRole: "ATHLETE" | "ADMIN",
  orgs: Array<{
    organizationId: string;
    slug: string;
    displayName: string;
    orgRole: "ORG_OWNER" | "ORG_MANAGER" | "ORG_VIEWER";
  }>,
  nowUtc: Date,
): ActorContext {
  return buildAuthenticatedActorContext({
    userId,
    platformRole,
    mfaVerified: platformRole === "ADMIN",
    lastAuthAtUtc: nowUtc.toISOString(),
    activeOrganizations: orgs,
    nowUtc,
  });
}

afterEach(async () => {
  vi.restoreAllMocks();
  while (openExecutors.length > 0) {
    const exec = openExecutors.pop();
    if (exec) {
      await exec.close();
    }
  }
});

describe("P2-005 Integration: PGlite FORCE RLS for Organization, Membership state machine, and RBAC", () => {
  it("enforces closed SHA-256 invitations, TTL 72h, PII cleanup, last ORG_OWNER guard, reinvite, expiry job, and cross-tenant isolation", async () => {
    vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    const executor = await createMigratedDb();
    const repo = createPgOrganizationRepository(executor);
    const rateLimiter = createInMemoryRateLimiter();
    const t0 = new Date("2026-12-19T10:00:00.000Z");

    await withSystemBypassTx(
      {
        scope: "MIGRATION_OR_SEED",
        correlationId: IDS.correlationId,
        reason: "Seed P2-005 test orgs and users",
      },
      async (tx) => {
        await tx.query(
          `INSERT INTO public.users (id, email, platform_role, mfa_enabled, email_verified_at_utc) VALUES
             ($1, 'owner1@test.oak.invalid', 'ATHLETE', false, '2026-12-19T08:00:00Z'),
             ($2, 'manager1@test.oak.invalid', 'ATHLETE', false, '2026-12-19T08:00:00Z'),
             ($3, 'viewer1@test.oak.invalid', 'ATHLETE', false, '2026-12-19T08:00:00Z'),
             ($4, 'owner2@test.oak.invalid', 'ATHLETE', false, '2026-12-19T08:00:00Z'),
             ($5, 'atleta.nuevo@test.oak.invalid', 'ATHLETE', false, '2026-12-19T08:00:00Z'),
             ($6, 'segundo.owner@test.oak.invalid', 'ATHLETE', false, '2026-12-19T08:00:00Z'),
             ($7, 'admin.mfa@test.oak.invalid', 'ADMIN', true, '2026-12-19T08:00:00Z')`,
          [
            IDS.owner1,
            IDS.manager1,
            IDS.viewer1,
            IDS.owner2,
            IDS.athleteNew,
            IDS.athleteSecondOwner,
            IDS.adminMfa,
          ],
        );
        await tx.query(
          `INSERT INTO public.organizations (id, slug, display_name, municipality, public_contact_email, status) VALUES
             ($1, 'club-oak-uno', 'Club OAK Uno', 'Cercedilla', 'contacto1@test.oak.invalid', 'ACTIVE'),
             ($2, 'club-oak-dos', 'Club OAK Dos', 'Navacerrada', 'contacto2@test.oak.invalid', 'ACTIVE'),
             ($3, 'club-oak-susp', 'Club OAK Suspendido', 'Guadarrama', 'contacto3@test.oak.invalid', 'SUSPENDED')`,
          [IDS.org1, IDS.org2, IDS.orgSuspended],
        );
        await tx.query(
          `INSERT INTO public.events
             (id, organization_id, slug, title, discipline, status, municipality, location_name, starts_at_utc, registration_closes_at_utc, public_contact_email)
           VALUES
             ($1, $2, 'trail-pub-p2005', 'Trail Pub P2005', 'trail', 'PUBLISHED', 'Cercedilla', 'Plaza Mayor', '2027-06-10T08:00:00Z', '2027-06-08T20:00:00Z', 'ev@test.oak.invalid')`,
          [IDS.eventOrg1Pub, IDS.org1],
        );
        await tx.query(
          `INSERT INTO public.organization_memberships (id, organization_id, user_id, org_role, status, accepted_at_utc) VALUES
             ($1, $5, $6, 'ORG_OWNER', 'ACTIVE', '2026-12-19T08:00:00Z'),
             ($2, $5, $7, 'ORG_MANAGER', 'ACTIVE', '2026-12-19T08:00:00Z'),
             ($3, $5, $8, 'ORG_VIEWER', 'ACTIVE', '2026-12-19T08:00:00Z'),
             ($4, $9, $10, 'ORG_OWNER', 'ACTIVE', '2026-12-19T08:00:00Z')`,
          [
            IDS.memOwner1,
            IDS.memManager1,
            IDS.memViewer1,
            IDS.memOwner2,
            IDS.org1,
            IDS.owner1,
            IDS.manager1,
            IDS.viewer1,
            IDS.org2,
            IDS.owner2,
          ],
        );
      },
      executor,
    );

    const owner1Actor = actorFor(
      IDS.owner1,
      "ATHLETE",
      [
        {
          organizationId: IDS.org1,
          slug: "club-oak-uno",
          displayName: "Club OAK Uno",
          orgRole: "ORG_OWNER",
        },
      ],
      t0,
    );
    const manager1Actor = actorFor(
      IDS.manager1,
      "ATHLETE",
      [
        {
          organizationId: IDS.org1,
          slug: "club-oak-uno",
          displayName: "Club OAK Uno",
          orgRole: "ORG_MANAGER",
        },
      ],
      t0,
    );
    const viewer1Actor = actorFor(
      IDS.viewer1,
      "ATHLETE",
      [
        {
          organizationId: IDS.org1,
          slug: "club-oak-uno",
          displayName: "Club OAK Uno",
          orgRole: "ORG_VIEWER",
        },
      ],
      t0,
    );
    const owner2Actor = actorFor(
      IDS.owner2,
      "ATHLETE",
      [
        {
          organizationId: IDS.org2,
          slug: "club-oak-dos",
          displayName: "Club OAK Dos",
          orgRole: "ORG_OWNER",
        },
      ],
      t0,
    );
    const athleteNewActor = actorFor(IDS.athleteNew, "ATHLETE", [], t0);
    const secondOwnerActor = actorFor(IDS.athleteSecondOwner, "ATHLETE", [], t0);
    const adminActor = actorFor(IDS.adminMfa, "ADMIN", [], t0);

    expect(await getPublicOrganizationSummary(IDS.org1, { organizationRepository: repo })).toEqual({
      id: IDS.org1,
      slug: "club-oak-uno",
      displayName: "Club OAK Uno",
      municipality: "Cercedilla",
    });
    expect(
      await getPublicOrganizationSummary(IDS.org2, { organizationRepository: repo }),
    ).toBeNull();
    expect(
      await getPublicOrganizationSummary(IDS.orgSuspended, { organizationRepository: repo }),
    ).toBeNull();

    for (const denied of [manager1Actor, viewer1Actor, owner2Actor, athleteNewActor, adminActor]) {
      await expect(
        inviteOrganizationMember(
          IDS.org1,
          { invitedEmail: "denied@test.oak.invalid", orgRole: "ORG_VIEWER" },
          {
            actor: denied,
            organizationRepository: repo,
            rateLimiter,
            correlationId: IDS.correlationId,
            nowUtc: t0,
          },
        ),
      ).rejects.toMatchObject({ httpStatus: 403 });
    }

    await expect(
      listOrganizationMembers(
        IDS.org1,
        { pagina: 1, pageSize: 25 },
        {
          actor: owner2Actor,
          organizationRepository: repo,
          rateLimiter,
          correlationId: IDS.correlationId,
        },
      ),
    ).rejects.toMatchObject({ httpStatus: 403 });
    await withRlsContext(
      { kind: "authenticated", userId: IDS.owner2 },
      async (tx) => {
        const leak = await tx.query(
          "SELECT id FROM public.organization_memberships WHERE organization_id = $1::uuid",
          [IDS.org1],
        );
        expect(leak.rows).toHaveLength(0);
      },
      executor,
    );

    const capturedTokens: string[] = [];
    const inviteRes = await inviteOrganizationMember(
      IDS.org1,
      { invitedEmail: "Atleta.Nuevo@Test.Oak.Invalid", orgRole: "ORG_MANAGER" },
      {
        actor: owner1Actor,
        organizationRepository: repo,
        rateLimiter,
        correlationId: IDS.correlationId,
        nowUtc: t0,
        invitationDispatcher: async (payload) => {
          capturedTokens.push(payload.rawToken);
        },
      },
    );
    const managerInviteToken = capturedTokens[0]!;
    expect(inviteRes.status).toBe("INVITED");
    expect(inviteRes.userId).toBeNull();
    expect(inviteRes.invitedEmail).toBe("atleta.nuevo@test.oak.invalid");
    expect(JSON.stringify(inviteRes)).not.toContain(managerInviteToken);

    await expect(
      inviteOrganizationMember(
        IDS.org1,
        { invitedEmail: "atleta.nuevo@test.oak.invalid", orgRole: "ORG_VIEWER" },
        {
          actor: owner1Actor,
          organizationRepository: repo,
          rateLimiter,
          correlationId: IDS.correlationId,
          nowUtc: t0,
        },
      ),
    ).rejects.toMatchObject({ httpStatus: 409, code: "CONFLICT" });

    await withSystemBypassTx(
      {
        scope: "ADMIN_SUPPORT",
        correlationId: IDS.correlationId,
        reason: "Verify SHA-256 hash stored",
      },
      async (tx) => {
        const rowRes = await tx.query<{ invitation_token_hash: string }>(
          "SELECT invitation_token_hash FROM public.organization_memberships WHERE id = $1::uuid",
          [inviteRes.id],
        );
        expect(rowRes.rows[0]?.invitation_token_hash).toBe(
          hashInvitationTokenSha256(managerInviteToken),
        );
      },
      executor,
    );

    await expect(
      acceptOrganizationInvitation(
        { token: "z".repeat(43) },
        {
          actor: athleteNewActor,
          organizationRepository: repo,
          rateLimiter,
          clientIp: "127.0.0.1",
          correlationId: IDS.correlationId,
          nowUtc: t0,
        },
      ),
    ).rejects.toMatchObject({ httpStatus: 410, code: "INVITATION_EXPIRED_OR_CONSUMED" });
    await expect(
      acceptOrganizationInvitation(
        { token: managerInviteToken },
        {
          actor: adminActor,
          organizationRepository: repo,
          rateLimiter,
          clientIp: "127.0.0.1",
          correlationId: IDS.correlationId,
          nowUtc: t0,
        },
      ),
    ).rejects.toMatchObject({ httpStatus: 403 });
    await expect(
      acceptOrganizationInvitation(
        { token: managerInviteToken },
        {
          actor: athleteNewActor,
          organizationRepository: repo,
          rateLimiter,
          clientIp: "127.0.0.1",
          correlationId: IDS.correlationId,
          nowUtc: new Date(t0.getTime() + 72 * 60 * 60 * 1000 + 1),
        },
      ),
    ).rejects.toMatchObject({ httpStatus: 410, code: "INVITATION_EXPIRED_OR_CONSUMED" });

    const tAccept = new Date(t0.getTime() + 60_000);
    const acceptedRes = await acceptOrganizationInvitation(
      { token: managerInviteToken },
      {
        actor: athleteNewActor,
        organizationRepository: repo,
        rateLimiter,
        clientIp: "127.0.0.1",
        correlationId: IDS.correlationId,
        nowUtc: tAccept,
      },
    );
    expect(acceptedRes).toMatchObject({
      membershipId: inviteRes.id,
      organizationId: IDS.org1,
      orgRole: "ORG_MANAGER",
      status: "ACTIVE",
      redirectTo: "/pro",
    });

    await expect(
      acceptOrganizationInvitation(
        { token: managerInviteToken },
        {
          actor: secondOwnerActor,
          organizationRepository: repo,
          rateLimiter,
          clientIp: "127.0.0.1",
          correlationId: IDS.correlationId,
          nowUtc: tAccept,
        },
      ),
    ).rejects.toMatchObject({ httpStatus: 410, code: "INVITATION_EXPIRED_OR_CONSUMED" });

    await expect(
      revokeOrganizationMember(IDS.org1, IDS.memOwner1, {
        actor: owner1Actor,
        organizationRepository: repo,
        rateLimiter,
        correlationId: IDS.correlationId,
        nowUtc: tAccept,
      }),
    ).rejects.toMatchObject({ httpStatus: 409, code: "LAST_ORG_OWNER_CANNOT_BE_REMOVED" });
    await expect(
      revokeOrganizationMember(IDS.org1, IDS.memOwner2, {
        actor: owner1Actor,
        organizationRepository: repo,
        rateLimiter,
        correlationId: IDS.correlationId,
        nowUtc: tAccept,
      }),
    ).rejects.toMatchObject({ httpStatus: 404 });
    await expect(
      reinviteRevokedMember(
        IDS.org1,
        IDS.memOwner2,
        { invitedEmail: "x@test.oak.invalid", orgRole: "ORG_VIEWER" },
        {
          actor: owner1Actor,
          organizationRepository: repo,
          rateLimiter,
          correlationId: IDS.correlationId,
          nowUtc: tAccept,
        },
      ),
    ).rejects.toMatchObject({ httpStatus: 404 });

    const secondInvite = await inviteOrganizationMember(
      IDS.org1,
      { invitedEmail: "segundo.owner@test.oak.invalid", orgRole: "ORG_OWNER" },
      {
        actor: owner1Actor,
        organizationRepository: repo,
        rateLimiter,
        correlationId: IDS.correlationId,
        nowUtc: tAccept,
        invitationDispatcher: async (payload) => {
          capturedTokens.push(payload.rawToken);
        },
      },
    );
    await acceptOrganizationInvitation(
      { token: capturedTokens[1]! },
      {
        actor: secondOwnerActor,
        organizationRepository: repo,
        rateLimiter,
        clientIp: "127.0.0.1",
        correlationId: IDS.correlationId,
        nowUtc: new Date(tAccept.getTime() + 10_000),
      },
    );

    const revokedManager = await revokeOrganizationMember(IDS.org1, inviteRes.id, {
      actor: owner1Actor,
      organizationRepository: repo,
      rateLimiter,
      correlationId: IDS.correlationId,
      nowUtc: new Date(tAccept.getTime() + 20_000),
    });
    expect(revokedManager.status).toBe("REVOKED");
    expect(revokedManager.userId).toBe(IDS.athleteNew);
    expect(revokedManager.invitedEmail).toBeNull();
    expect(
      await listActiveOrganizations(athleteNewActor, { organizationRepository: repo }),
    ).toEqual([]);
    await expect(
      listOrganizationMembers(
        IDS.org1,
        {},
        {
          actor: athleteNewActor,
          organizationRepository: repo,
          rateLimiter,
          correlationId: IDS.correlationId,
        },
      ),
    ).rejects.toMatchObject({ httpStatus: 403 });

    // Owner1 self-revokes while secondOwner remains ACTIVE ORG_OWNER (AuditLog-before-UPDATE under FORCE RLS)
    const selfRevokedOwner1 = await revokeOrganizationMember(IDS.org1, IDS.memOwner1, {
      actor: owner1Actor,
      organizationRepository: repo,
      rateLimiter,
      correlationId: IDS.correlationId,
      nowUtc: new Date(tAccept.getTime() + 30_000),
    });
    expect(selfRevokedOwner1.status).toBe("REVOKED");

    const activeSecondOwner = actorFor(
      IDS.athleteSecondOwner,
      "ATHLETE",
      [
        {
          organizationId: IDS.org1,
          slug: "club-oak-uno",
          displayName: "Club OAK Uno",
          orgRole: "ORG_OWNER",
        },
      ],
      tAccept,
    );
    await expect(
      revokeOrganizationMember(IDS.org1, secondInvite.id, {
        actor: activeSecondOwner,
        organizationRepository: repo,
        rateLimiter,
        correlationId: IDS.correlationId,
        nowUtc: new Date(tAccept.getTime() + 40_000),
      }),
    ).rejects.toMatchObject({ httpStatus: 409, code: "LAST_ORG_OWNER_CANNOT_BE_REMOVED" });

    const reinvited = await reinviteRevokedMember(
      IDS.org1,
      inviteRes.id,
      { invitedEmail: "reingreso@test.oak.invalid", orgRole: "ORG_VIEWER" },
      {
        actor: activeSecondOwner,
        organizationRepository: repo,
        rateLimiter,
        correlationId: IDS.correlationId,
        nowUtc: new Date(tAccept.getTime() + 50_000),
        invitationDispatcher: async (payload) => {
          capturedTokens.push(payload.rawToken);
        },
      },
    );
    expect(reinvited.status).toBe("INVITED");
    expect(reinvited.userId).toBeNull();
    expect(reinvited.invitedEmail).toBe("reingreso@test.oak.invalid");
    expect(JSON.stringify(reinvited)).not.toContain(capturedTokens[2]!);

    await inviteOrganizationMember(
      IDS.org1,
      { invitedEmail: "dup.active@test.oak.invalid", orgRole: "ORG_VIEWER" },
      {
        actor: activeSecondOwner,
        organizationRepository: repo,
        rateLimiter,
        correlationId: IDS.correlationId,
        nowUtc: new Date(tAccept.getTime() + 60_000),
        invitationDispatcher: async (payload) => {
          capturedTokens.push(payload.rawToken);
        },
      },
    );
    await expect(
      acceptOrganizationInvitation(
        { token: capturedTokens[3]! },
        {
          actor: activeSecondOwner,
          organizationRepository: repo,
          rateLimiter,
          clientIp: "127.0.0.1",
          correlationId: IDS.correlationId,
          nowUtc: new Date(tAccept.getTime() + 70_000),
        },
      ),
    ).rejects.toMatchObject({ httpStatus: 409, code: "CONFLICT" });

    const expired = await expireStaleInvitations({
      organizationRepository: repo,
      correlationId: IDS.correlationId,
      nowUtc: new Date(t0.getTime() + 80 * 60 * 60 * 1000),
    });
    expect(expired.expiredCount).toBe(2);

    const listed = await listOrganizationMembers(
      IDS.org1,
      { pagina: 1, pageSize: 25 },
      {
        actor: activeSecondOwner,
        organizationRepository: repo,
        rateLimiter,
        correlationId: IDS.correlationId,
      },
    );
    expect(listed.totalItems).toBeGreaterThanOrEqual(5);
    expect(JSON.stringify(listed)).not.toContain("invitationTokenHash");
    for (const item of listed.items) {
      if (item.status !== "INVITED") {
        expect(item.invitedEmail).toBeNull();
        expect(item.invitationExpiresAtUtc).toBeNull();
      }
    }

    await withSystemBypassTx(
      {
        scope: "ADMIN_SUPPORT",
        correlationId: IDS.correlationId,
        reason: "Assert zero PII/tokens in audit_logs",
      },
      async (tx) => {
        const auditRes = await tx.query<{
          action: string;
          actor_role: string;
          metadata_safe: Record<string, unknown>;
        }>(
          "SELECT action, actor_role, metadata_safe FROM public.audit_logs ORDER BY created_at_utc ASC, id ASC",
        );
        expect(auditRes.rows.length).toBeGreaterThanOrEqual(9);
        const serialized = JSON.stringify(auditRes.rows);
        expect(serialized).not.toContain("@");
        expect(serialized).not.toContain(".invalid");
        for (const tok of capturedTokens) {
          expect(serialized).not.toContain(tok);
          expect(serialized).not.toContain(hashInvitationTokenSha256(tok));
        }
        expect(
          auditRes.rows.some(
            (r) => r.actor_role === "SYSTEM_COMPENSATION" && r.action === "MEMBERSHIP_REVOKED",
          ),
        ).toBe(true);
      },
      executor,
    );
  }, 30_000);
});
