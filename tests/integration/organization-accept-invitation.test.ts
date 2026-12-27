import { PGlite } from "@electric-sql/pglite";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import seedData from "../../data/fixtures/oak-seed.v1.json";
import { listMigrationFiles } from "../../scripts/db/with-ephemeral-pg";
import type { ActorContext } from "@/modules/identity/domain/actor";
import {
  createPgliteDbExecutor,
  withRlsContext,
  type DbExecutor,
} from "@/shared/infrastructure/db";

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
  resetAuthRateLimiterForTests,
} from "@/modules/identity";
import {
  acceptOrganizationInvitation,
  createPgOrganizationRepository,
  hashInvitationTokenSha256,
  INVITATION_TTL_MS,
  inviteOrganizationMember,
  type OrganizationRepository,
} from "@/modules/organization";
import { withSystemBypassTx } from "@/shared/infrastructure/db/admin-client";
import { GET as proInvitacionGet, POST as proInvitacionPost } from "@/app/pro/invitacion/route";
import { GET as apiAcceptGet } from "@/app/api/v1/pro/invitations/accept/route";

const IDS = {
  orgActive: "16000000-0000-4000-8000-000000000001",
  orgSuspended: "16000000-0000-4000-8000-000000000002",
  owner: "26000000-0000-4000-8000-000000000001",
  targetVerified: "26000000-0000-4000-8000-000000000002",
  otherVerified: "26000000-0000-4000-8000-000000000003",
  targetUnverified: "26000000-0000-4000-8000-000000000004",
  targetDeleted: "26000000-0000-4000-8000-000000000005",
  adminMfa: "26000000-0000-4000-8000-000000000006",
  raceVerified: "26000000-0000-4000-8000-000000000007",
  formVerified: "26000000-0000-4000-8000-000000000008",
  ttlVerified: "26000000-0000-4000-8000-000000000009",
  memOwner: "36000000-0000-4000-8000-000000000001",
  memRevoked: "36000000-0000-4000-8000-000000000002",
  seedInvited: "30000000-0000-4000-8000-000000000002",
  correlationId: "a6000000-0000-4000-8000-000000000001",
} as const;

const SAME_ORIGIN_HEADERS = {
  origin: "http://127.0.0.1:3000",
  host: "127.0.0.1:3000",
};

let sharedExecutor: DbExecutor;
let sharedRepo: OrganizationRepository;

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

async function seedUser(
  id: string,
  email: string,
  options?: {
    readonly platformRole?: "ATHLETE" | "ADMIN";
    readonly mfaEnabled?: boolean;
    readonly verified?: boolean;
    readonly deleted?: boolean;
  },
): Promise<void> {
  await withSystemBypassTx(
    {
      scope: "MIGRATION_OR_SEED",
      correlationId: IDS.correlationId,
      reason: "Seed P5-001 synthetic test user",
    },
    async (tx) => {
      await tx.query(
        `INSERT INTO public.users (id, email, platform_role, mfa_enabled, email_verified_at_utc, deleted_at_utc)
         VALUES ($1::uuid, $2, $3, $4, $5::timestamptz, $6::timestamptz)`,
        [
          id,
          email,
          options?.platformRole ?? "ATHLETE",
          options?.mfaEnabled ?? false,
          options?.verified === false ? null : "2026-12-01T08:00:00Z",
          options?.deleted ? "2026-12-15T08:00:00Z" : null,
        ],
      );
    },
    sharedExecutor,
  );
}

async function issueInvitation(
  organizationId: string,
  invitedEmail: string,
  orgRole: "ORG_OWNER" | "ORG_MANAGER" | "ORG_VIEWER",
  nowUtc: Date,
): Promise<{ readonly membershipId: string; readonly rawToken: string }> {
  let rawToken = "";
  const ownerActor = actorFor(
    IDS.owner,
    "ATHLETE",
    [
      {
        organizationId: IDS.orgActive,
        slug: "club-oak-p5",
        displayName: "Club OAK P5",
        orgRole: "ORG_OWNER",
      },
    ],
    nowUtc,
  );

  if (organizationId === IDS.orgSuspended) {
    const token = "s".repeat(43);
    const tokenHash = hashInvitationTokenSha256(token);
    const expiresIso = new Date(nowUtc.getTime() + INVITATION_TTL_MS).toISOString();
    let membershipId = "";
    await withSystemBypassTx(
      {
        scope: "MIGRATION_OR_SEED",
        correlationId: IDS.correlationId,
        reason: "Seed invitation for suspended org test",
      },
      async (tx) => {
        const inserted = await tx.query<{ readonly id: string }>(
          `INSERT INTO public.organization_memberships
             (organization_id, user_id, org_role, status, invited_email, invitation_token_hash, invitation_expires_at_utc)
           VALUES ($1::uuid, NULL, $2, 'INVITED', $3, $4, $5::timestamptz)
           RETURNING id`,
          [organizationId, orgRole, invitedEmail, tokenHash, expiresIso],
        );
        membershipId = String(inserted.rows[0]?.id);
      },
      sharedExecutor,
    );
    return { membershipId, rawToken: token };
  }

  const created = await inviteOrganizationMember(
    organizationId,
    { invitedEmail, orgRole },
    {
      actor: ownerActor,
      organizationRepository: sharedRepo,
      rateLimiter: createInMemoryRateLimiter(),
      correlationId: IDS.correlationId,
      nowUtc,
      invitationDispatcher: async (payload) => {
        rawToken = payload.rawToken;
      },
    },
  );
  return { membershipId: created.id, rawToken };
}

beforeAll(async () => {
  const pglite = new PGlite();
  sharedExecutor = createPgliteDbExecutor(pglite);
  sharedRepo = createPgOrganizationRepository(sharedExecutor);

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

  await withSystemBypassTx(
    {
      scope: "MIGRATION_OR_SEED",
      correlationId: IDS.correlationId,
      reason: "Seed P5-001 test organizations, memberships, and users",
    },
    async (tx) => {
      await tx.query(
        `INSERT INTO public.organizations (id, slug, display_name, municipality, public_contact_email, status) VALUES
           ($1::uuid, 'club-oak-p5', 'Club OAK P5', 'Cercedilla', 'clubp5@test.oak.invalid', 'ACTIVE'),
           ($2::uuid, 'club-oak-p5-susp', 'Club OAK P5 Susp', 'Navacerrada', 'susp5@test.oak.invalid', 'SUSPENDED')`,
        [IDS.orgActive, IDS.orgSuspended],
      );
    },
    sharedExecutor,
  );

  await seedUser(IDS.owner, "owner.p5@test.oak.invalid");
  await seedUser(IDS.targetVerified, "invitado.ok@test.oak.invalid");
  await seedUser(IDS.otherVerified, "intruso.verificado@test.oak.invalid");
  await seedUser(IDS.targetUnverified, "sin.verificar@test.oak.invalid", { verified: false });
  await seedUser(IDS.targetDeleted, "borrado.p5@test.oak.invalid", { deleted: true });
  await seedUser(IDS.adminMfa, "admin.p5@test.oak.invalid", {
    platformRole: "ADMIN",
    mfaEnabled: true,
  });
  await seedUser(IDS.raceVerified, "carrera.p5@test.oak.invalid");
  await seedUser(IDS.formVerified, "formulario.p5@test.oak.invalid");
  await seedUser(IDS.ttlVerified, "ttl.p5@test.oak.invalid");

  await withSystemBypassTx(
    {
      scope: "MIGRATION_OR_SEED",
      correlationId: IDS.correlationId,
      reason: "Seed active ORG_OWNER and revoked membership for P5-001",
    },
    async (tx) => {
      await tx.query(
        `INSERT INTO public.organization_memberships
           (id, organization_id, user_id, org_role, status, accepted_at_utc)
         VALUES ($1::uuid, $2::uuid, $3::uuid, 'ORG_OWNER', 'ACTIVE', '2026-12-01T08:00:00Z')`,
        [IDS.memOwner, IDS.orgActive, IDS.owner],
      );
      await tx.query(
        `INSERT INTO public.organization_memberships
           (id, organization_id, user_id, org_role, status, accepted_at_utc, revoked_at_utc)
         VALUES ($1::uuid, $2::uuid, $3::uuid, 'ORG_VIEWER', 'REVOKED', '2026-12-01T08:00:00Z', '2026-12-05T08:00:00Z')`,
        [IDS.memRevoked, IDS.orgActive, IDS.otherVerified],
      );
    },
    sharedExecutor,
  );
}, 30_000);

afterEach(() => {
  mockState.routeActor = null;
  mockState.routeExecutor = null;
  resetAuthRateLimiterForTests();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

afterAll(async () => {
  await sharedExecutor.close();
});

describe("P5-001 Integration: closed invitation acceptance under PGlite FORCE RLS", () => {
  it("keeps seeded invitation 30000000-...-0002 documented as expired after 2026-11-21T22:00:00Z", () => {
    const seeded = seedData.memberships.find((row) => row.id === IDS.seedInvited);
    expect(seeded).toBeDefined();
    expect(seeded?.status).toBe("INVITED");
    expect(seeded?.invitationExpiresAtUtc).toBe("2026-11-21T22:00:00Z");
  });

  it("enforces AMB-P5-02 (unverified 403, mismatched verified 403, deleted 403, GET 405) without leaking or consuming token, then accepts 200", async () => {
    const logChunks: string[] = [];
    vi.spyOn(process.stdout, "write").mockImplementation((chunk: unknown) => {
      logChunks.push(String(chunk));
      return true;
    });
    vi.stubEnv("APP_ENV", "test");
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "http://127.0.0.1:3000");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:54321");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "synthetic-anon-key");
    mockState.routeExecutor = sharedExecutor;

    const now = new Date();
    const { membershipId, rawToken } = await issueInvitation(
      IDS.orgActive,
      "  Invitado.OK@Test.Oak.Invalid ",
      "ORG_MANAGER",
      now,
    );

    // 1. GET on both routes returns 405 Allow: POST + Cache-Control: no-store without consuming token
    for (const handler of [proInvitacionGet, apiAcceptGet]) {
      const getRes = await handler(
        new Request(`http://127.0.0.1:3000/pro/invitacion?token=${rawToken}`),
      );
      expect(getRes.status).toBe(405);
      expect(getRes.headers.get("allow")).toBe("POST");
      expect(getRes.headers.get("cache-control")).toBe("no-store");
    }

    // 2. ANONYMOUS -> 401 without consuming
    mockState.routeActor = createAnonymousActorContext();
    expect(
      (
        await proInvitacionPost(
          new Request("http://127.0.0.1:3000/pro/invitacion", {
            method: "POST",
            headers: {
              ...SAME_ORIGIN_HEADERS,
              "content-type": "application/json",
              "x-forwarded-for": "198.51.100.1",
            },
            body: JSON.stringify({ token: rawToken }),
          }),
        )
      ).status,
    ).toBe(401);

    // 3. ADMIN -> 403 without consuming
    mockState.routeActor = actorFor(IDS.adminMfa, "ADMIN", [], now);
    expect(
      (
        await proInvitacionPost(
          new Request("http://127.0.0.1:3000/pro/invitacion", {
            method: "POST",
            headers: {
              ...SAME_ORIGIN_HEADERS,
              "content-type": "application/json",
              "x-forwarded-for": "198.51.100.2",
            },
            body: JSON.stringify({ token: rawToken }),
          }),
        )
      ).status,
    ).toBe(403);

    // 4. Verified user with DIFFERENT email -> 403 generic, no leak, no AuditLog, token NOT consumed
    mockState.routeActor = actorFor(IDS.otherVerified, "ATHLETE", [], now);
    const mismatchRes = await proInvitacionPost(
      new Request("http://127.0.0.1:3000/pro/invitacion", {
        method: "POST",
        headers: {
          ...SAME_ORIGIN_HEADERS,
          "content-type": "application/json",
          "x-forwarded-for": "198.51.100.3",
        },
        body: JSON.stringify({ token: rawToken }),
      }),
    );
    expect(mismatchRes.status).toBe(403);
    const mismatchBody = JSON.stringify(await mismatchRes.json());
    expect(mismatchBody).not.toContain("invitado.ok@test.oak.invalid");
    expect(mismatchBody).not.toContain(rawToken);

    // 5. Unverified matching email -> 403 without consuming, then verify -> 200 ACTIVE
    const unverifiedInvite = await issueInvitation(
      IDS.orgActive,
      "sin.verificar@test.oak.invalid",
      "ORG_VIEWER",
      now,
    );
    await expect(
      acceptOrganizationInvitation(
        { token: unverifiedInvite.rawToken },
        {
          actor: actorFor(IDS.targetUnverified, "ATHLETE", [], now),
          organizationRepository: sharedRepo,
          rateLimiter: createInMemoryRateLimiter(),
          clientIp: "198.51.100.4",
          correlationId: IDS.correlationId,
          nowUtc: now,
        },
      ),
    ).rejects.toMatchObject({ httpStatus: 403, code: "FORBIDDEN" });

    // Confirm unverified token stayed INVITED
    await withSystemBypassTx(
      {
        scope: "ADMIN_SUPPORT",
        correlationId: IDS.correlationId,
        reason: "Confirm unverified rejection did not consume token",
      },
      async (tx) => {
        const check = await tx.query<{ status: string; invitation_token_hash: string | null }>(
          "SELECT status, invitation_token_hash FROM public.organization_memberships WHERE id = $1::uuid",
          [unverifiedInvite.membershipId],
        );
        expect(check.rows[0]?.status).toBe("INVITED");
        expect(check.rows[0]?.invitation_token_hash).toBe(
          hashInvitationTokenSha256(unverifiedInvite.rawToken),
        );
        await tx.query(
          "UPDATE public.users SET email_verified_at_utc = $2::timestamptz WHERE id = $1::uuid",
          [IDS.targetUnverified, now.toISOString()],
        );
      },
      sharedExecutor,
    );

    const verifiedAfterRes = await acceptOrganizationInvitation(
      { token: unverifiedInvite.rawToken },
      {
        actor: actorFor(IDS.targetUnverified, "ATHLETE", [], now),
        organizationRepository: sharedRepo,
        rateLimiter: createInMemoryRateLimiter(),
        clientIp: "198.51.100.4",
        correlationId: IDS.correlationId,
        nowUtc: now,
      },
    );
    expect(verifiedAfterRes.status).toBe("ACTIVE");

    // 6. Soft-deleted matching verified email -> 403 without consuming
    const deletedInvite = await issueInvitation(
      IDS.orgActive,
      "borrado.p5@test.oak.invalid",
      "ORG_VIEWER",
      now,
    );
    await expect(
      acceptOrganizationInvitation(
        { token: deletedInvite.rawToken },
        {
          actor: actorFor(IDS.targetDeleted, "ATHLETE", [], now),
          organizationRepository: sharedRepo,
          rateLimiter: createInMemoryRateLimiter(),
          clientIp: "198.51.100.5",
          correlationId: IDS.correlationId,
          nowUtc: now,
        },
      ),
    ).rejects.toMatchObject({ httpStatus: 403, code: "FORBIDDEN" });

    // 7. Verified matching email (case/whitespace normalized) redeems original token -> 200 ACTIVE
    mockState.routeActor = actorFor(IDS.targetVerified, "ATHLETE", [], now);
    const acceptOkRes = await proInvitacionPost(
      new Request("http://127.0.0.1:3000/pro/invitacion", {
        method: "POST",
        headers: {
          ...SAME_ORIGIN_HEADERS,
          "content-type": "application/json",
          "x-forwarded-for": "198.51.100.6",
        },
        body: JSON.stringify({ token: rawToken }),
      }),
    );
    expect(acceptOkRes.status).toBe(200);
    expect(await acceptOkRes.json()).toMatchObject({
      membershipId,
      organizationId: IDS.orgActive,
      orgRole: "ORG_MANAGER",
      status: "ACTIVE",
      redirectTo: "/pro",
    });

    // Verify PII cleared and AuditLog inserted under withSystemBypassTx (AMB-P5-04)
    await withSystemBypassTx(
      {
        scope: "ADMIN_SUPPORT",
        correlationId: IDS.correlationId,
        reason: "Verify PII purge and MEMBERSHIP_ACCEPTED audit log",
      },
      async (tx) => {
        const memRow = await tx.query<{
          status: string;
          user_id: string | null;
          org_role: string;
          invited_email: string | null;
          invitation_token_hash: string | null;
          invitation_expires_at_utc: string | null;
          accepted_at_utc: string | null;
        }>(
          `SELECT status, user_id, org_role, invited_email, invitation_token_hash, invitation_expires_at_utc, accepted_at_utc
           FROM public.organization_memberships WHERE id = $1::uuid`,
          [membershipId],
        );
        expect(memRow.rows[0]).toMatchObject({
          status: "ACTIVE",
          user_id: IDS.targetVerified,
          org_role: "ORG_MANAGER",
          invited_email: null,
          invitation_token_hash: null,
          invitation_expires_at_utc: null,
        });
        expect(memRow.rows[0]?.accepted_at_utc).toBeTruthy();

        const audits = await tx.query<{
          action: string;
          actor_id: string;
          actor_role: string;
          metadata_safe: Record<string, unknown>;
        }>(
          `SELECT action, actor_id, actor_role, metadata_safe
           FROM public.audit_logs
           WHERE resource_id = $1::uuid AND action = 'MEMBERSHIP_ACCEPTED'`,
          [membershipId],
        );
        expect(audits.rows).toHaveLength(1);
        expect(audits.rows[0]).toMatchObject({
          action: "MEMBERSHIP_ACCEPTED",
          actor_id: IDS.targetVerified,
          actor_role: "ORG_MANAGER",
          metadata_safe: { flow: "org_invite_accept", orgRole: "ORG_MANAGER" },
        });
        const allAudits = await tx.query(
          "SELECT metadata_safe FROM public.audit_logs WHERE resource_id = $1::uuid",
          [membershipId],
        );
        const serializedAudits = JSON.stringify(allAudits.rows);
        expect(serializedAudits).not.toContain("invitado.ok@test.oak.invalid");
        expect(serializedAudits).not.toContain(rawToken);
        expect(serializedAudits).not.toContain(hashInvitationTokenSha256(rawToken));
      },
      sharedExecutor,
    );

    const allLogs = logChunks.join("\n");
    expect(allLogs).not.toContain("invitado.ok@test.oak.invalid");
    expect(allLogs).not.toContain(rawToken);
    expect(allLogs).not.toContain(hashInvitationTokenSha256(rawToken));
  }, 30_000);

  it("serializes 10 concurrent Promise.all requests on the same token -> exactly 1x 200, 9x 410, 0x 5xx, 1 AuditLog", async () => {
    vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    vi.stubEnv("APP_ENV", "test");
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "http://127.0.0.1:3000");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:54321");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "synthetic-anon-key");
    mockState.routeExecutor = sharedExecutor;

    const now = new Date();
    const { membershipId, rawToken } = await issueInvitation(
      IDS.orgActive,
      "carrera.p5@test.oak.invalid",
      "ORG_VIEWER",
      now,
    );
    mockState.routeActor = actorFor(IDS.raceVerified, "ATHLETE", [], now);

    const responses = await Promise.all(
      Array.from({ length: 10 }, (_, idx) =>
        proInvitacionPost(
          new Request("http://127.0.0.1:3000/pro/invitacion", {
            method: "POST",
            headers: {
              ...SAME_ORIGIN_HEADERS,
              "content-type": "application/x-www-form-urlencoded",
              "x-forwarded-for": `203.0.113.${String(idx + 1)}`,
            },
            body: `token=${encodeURIComponent(rawToken)}`,
          }),
        ),
      ),
    );

    const statuses = responses.map((r) => r.status);
    expect(statuses.filter((s) => s === 200)).toHaveLength(1);
    expect(statuses.filter((s) => s === 410)).toHaveLength(9);
    expect(statuses.filter((s) => s >= 500)).toHaveLength(0);

    await withSystemBypassTx(
      {
        scope: "ADMIN_SUPPORT",
        correlationId: IDS.correlationId,
        reason: "Assert exactly 1 MEMBERSHIP_ACCEPTED audit row after concurrent race",
      },
      async (tx) => {
        const audits = await tx.query<{ id: string }>(
          `SELECT id FROM public.audit_logs
           WHERE resource_id = $1::uuid AND action = 'MEMBERSHIP_ACCEPTED'`,
          [membershipId],
        );
        expect(audits.rows).toHaveLength(1);
      },
      sharedExecutor,
    );
  }, 30_000);

  it("handles form-urlencoded happy path, 72h exact boundary, suspended org 403, and already ACTIVE 409", async () => {
    vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    vi.stubEnv("APP_ENV", "test");
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "http://127.0.0.1:3000");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:54321");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "synthetic-anon-key");
    mockState.routeExecutor = sharedExecutor;

    const now = new Date();
    const formInvite = await issueInvitation(
      IDS.orgActive,
      "formulario.p5@test.oak.invalid",
      "ORG_MANAGER",
      now,
    );
    mockState.routeActor = actorFor(IDS.formVerified, "ATHLETE", [], now);
    const formRes = await proInvitacionPost(
      new Request("http://127.0.0.1:3000/pro/invitacion", {
        method: "POST",
        headers: {
          ...SAME_ORIGIN_HEADERS,
          "content-type": "application/x-www-form-urlencoded; charset=UTF-8",
          "x-forwarded-for": "198.51.100.40",
        },
        body: `token=${encodeURIComponent(formInvite.rawToken)}`,
      }),
    );
    expect(formRes.status).toBe(200);
    expect(await formRes.json()).toMatchObject({ orgRole: "ORG_MANAGER", status: "ACTIVE" });

    // Exact 72h boundary & +1ms -> 410; -1ms -> 200
    const t0 = new Date("2026-12-20T10:00:00.000Z");
    const ttlInvite = await issueInvitation(
      IDS.orgActive,
      "ttl.p5@test.oak.invalid",
      "ORG_VIEWER",
      t0,
    );
    const ttlActor = actorFor(IDS.ttlVerified, "ATHLETE", [], t0);
    await expect(
      acceptOrganizationInvitation(
        { token: ttlInvite.rawToken },
        {
          actor: ttlActor,
          organizationRepository: sharedRepo,
          rateLimiter: createInMemoryRateLimiter(),
          clientIp: "198.51.100.41",
          correlationId: IDS.correlationId,
          nowUtc: new Date(t0.getTime() + INVITATION_TTL_MS),
        },
      ),
    ).rejects.toMatchObject({ httpStatus: 410, code: "INVITATION_EXPIRED_OR_CONSUMED" });

    await expect(
      acceptOrganizationInvitation(
        { token: ttlInvite.rawToken },
        {
          actor: ttlActor,
          organizationRepository: sharedRepo,
          rateLimiter: createInMemoryRateLimiter(),
          clientIp: "198.51.100.41",
          correlationId: IDS.correlationId,
          nowUtc: new Date(t0.getTime() + INVITATION_TTL_MS + 1),
        },
      ),
    ).rejects.toMatchObject({ httpStatus: 410, code: "INVITATION_EXPIRED_OR_CONSUMED" });

    expect(
      (
        await acceptOrganizationInvitation(
          { token: ttlInvite.rawToken },
          {
            actor: ttlActor,
            organizationRepository: sharedRepo,
            rateLimiter: createInMemoryRateLimiter(),
            clientIp: "198.51.100.41",
            correlationId: IDS.correlationId,
            nowUtc: new Date(t0.getTime() + INVITATION_TTL_MS - 1),
          },
        )
      ).status,
    ).toBe("ACTIVE");

    // Suspended org -> 403
    const suspInvite = await issueInvitation(
      IDS.orgSuspended,
      "ttl.p5@test.oak.invalid",
      "ORG_VIEWER",
      t0,
    );
    await expect(
      acceptOrganizationInvitation(
        { token: suspInvite.rawToken },
        {
          actor: ttlActor,
          organizationRepository: sharedRepo,
          rateLimiter: createInMemoryRateLimiter(),
          clientIp: "198.51.100.42",
          correlationId: IDS.correlationId,
          nowUtc: new Date(t0.getTime() + 60_000),
        },
      ),
    ).rejects.toMatchObject({ httpStatus: 403, code: "FORBIDDEN" });

    // Already ACTIVE member in org -> 409 CONFLICT
    const dupActiveInvite = await issueInvitation(
      IDS.orgActive,
      "ya.activo.otro@test.oak.invalid",
      "ORG_VIEWER",
      t0,
    );
    const ownerActor = actorFor(
      IDS.owner,
      "ATHLETE",
      [
        {
          organizationId: IDS.orgActive,
          slug: "club-oak-p5",
          displayName: "Club OAK P5",
          orgRole: "ORG_OWNER",
        },
      ],
      t0,
    );
    await expect(
      acceptOrganizationInvitation(
        { token: dupActiveInvite.rawToken },
        {
          actor: ownerActor,
          organizationRepository: sharedRepo,
          rateLimiter: createInMemoryRateLimiter(),
          clientIp: "198.51.100.43",
          correlationId: IDS.correlationId,
          nowUtc: new Date(t0.getTime() + 60_000),
        },
      ),
    ).rejects.toMatchObject({ httpStatus: 409, code: "CONFLICT" });
  }, 30_000);

  it("blocks RLS claim spoofing on oak_is_privileged_system_scope (42501) and REVOKED -> ACTIVE (23514)", async () => {
    vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    const t0 = new Date("2026-12-27T10:00:00.000Z");
    const spoofInvite = await issueInvitation(
      IDS.orgActive,
      "spoof.target@test.oak.invalid",
      "ORG_VIEWER",
      t0,
    );

    // 1. authenticated forging service_role/SYSTEM_COMPENSATION claims
    await expect(
      withRlsContext(
        { kind: "authenticated", userId: IDS.owner },
        async (tx) => {
          await tx.query(
            "SELECT set_config('request.jwt.claims', json_build_object('sub', $1::text, 'role', 'service_role', 'scope', 'SYSTEM_COMPENSATION')::text, true)",
            [IDS.owner],
          );
          const check = await tx.query<{ allowed: boolean }>(
            "SELECT public.oak_is_privileged_system_scope(ARRAY['SYSTEM_COMPENSATION']::text[]) AS allowed",
          );
          expect(check.rows[0]?.allowed).toBe(false);
          await tx.query(
            `UPDATE public.organization_memberships
             SET user_id = $2::uuid, status = 'ACTIVE', invited_email = NULL, invitation_token_hash = NULL, invitation_expires_at_utc = NULL, accepted_at_utc = NOW()
             WHERE id = $1::uuid`,
            [spoofInvite.membershipId, IDS.owner],
          );
        },
        sharedExecutor,
      ),
    ).rejects.toSatisfy((err: unknown) => (err as { code?: string }).code === "42501");

    // 2. anon forging service_role/SYSTEM_COMPENSATION claims
    await expect(
      withRlsContext(
        { kind: "anonymous" },
        async (tx) => {
          await tx.query(
            "SELECT set_config('request.jwt.claims', json_build_object('role', 'service_role', 'scope', 'SYSTEM_COMPENSATION')::text, true)",
          );
          await tx.query(
            `UPDATE public.organization_memberships
             SET user_id = $2::uuid, status = 'ACTIVE', invited_email = NULL, invitation_token_hash = NULL, invitation_expires_at_utc = NULL, accepted_at_utc = NOW()
             WHERE id = $1::uuid`,
            [spoofInvite.membershipId, IDS.owner],
          );
        },
        sharedExecutor,
      ),
    ).rejects.toSatisfy((err: unknown) => (err as { code?: string }).code === "42501");

    // 3. Direct REVOKED -> ACTIVE even under SYSTEM_COMPENSATION is blocked with 23514
    await expect(
      withSystemBypassTx(
        {
          scope: "SYSTEM_COMPENSATION",
          correlationId: IDS.correlationId,
          reason: "Negative test: verify REVOKED -> ACTIVE blocked",
        },
        async (tx) => {
          await tx.query(
            `UPDATE public.organization_memberships
             SET status = 'ACTIVE', accepted_at_utc = NOW(), revoked_at_utc = NULL
             WHERE id = $1::uuid`,
            [IDS.memRevoked],
          );
        },
        sharedExecutor,
      ),
    ).rejects.toSatisfy((err: unknown) => (err as { code?: string }).code === "23514");
  }, 30_000);
});
