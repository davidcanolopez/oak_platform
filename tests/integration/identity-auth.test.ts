import { timingSafeEqual } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { afterEach, describe, expect, it, vi } from "vitest";
import { listMigrationFiles } from "../../scripts/db/with-ephemeral-pg";
import {
  createInMemoryRateLimiter,
  createPgUserRepository,
  getCurrentActorSession,
  loginWithPassword,
  logoutSession,
  reauthenticateSession,
  registerAthleteAccount,
  requestPasswordRecovery,
  requireAdminMfaActor,
  requireNonAdminActor,
  requireRecentReauth,
  type AuthGateway,
  type GatewaySessionUser,
} from "@/modules/identity";
import {
  createPgliteDbExecutor,
  withRlsContext,
  type DbExecutor,
} from "@/shared/infrastructure/db";
import { withSystemBypassTx } from "@/shared/infrastructure/db/admin-client";

const openExecutors: DbExecutor[] = [];

const IDS = {
  org1: "12000000-0000-4000-8000-000000000001",
  athleteNew: "22000000-0000-4000-8000-000000000001",
  athleteB: "22000000-0000-4000-8000-000000000002",
  revokedMember: "22000000-0000-4000-8000-000000000003",
  adminUser: "22000000-0000-4000-8000-000000000004",
  publishedEvent: "42000000-0000-4000-8000-000000000001",
  draftEvent: "42000000-0000-4000-8000-000000000002",
  correlationId: "a2000000-0000-4000-8000-000000000001",
} as const;

const SYNTHETIC_PASS = "ClaveSinteticaPglite2026!";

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

function createFakeAuthGateway(initialUser: GatewaySessionUser | null = null): {
  gateway: AuthGateway;
  setSessionUser(user: GatewaySessionUser | null): void;
} {
  let currentSession = initialUser;
  const knownEmails = new Set<string>();
  let aal2Override = false;

  return {
    setSessionUser(user) {
      currentSession = user;
      aal2Override = Boolean(user?.aal2Verified);
    },
    gateway: {
      async getSessionUser() {
        return currentSession;
      },
      async signUp({ email }) {
        const lower = email.toLowerCase();
        if (knownEmails.has(lower)) {
          return { kind: "existing_obfuscated" };
        }
        knownEmails.add(lower);
        return {
          kind: "created",
          userId: IDS.athleteNew,
          emailVerifiedAtUtc: null,
        };
      },
      async signInWithPassword({ email, password }) {
        const expectedBuf = Buffer.from(SYNTHETIC_PASS, "utf8");
        const providedBuf = Buffer.from(password, "utf8");
        const validSecret =
          expectedBuf.length === providedBuf.length && timingSafeEqual(expectedBuf, providedBuf);
        if (!validSecret) {
          return { ok: false, reason: "INVALID_CREDENTIALS" };
        }
        const lower = email.toLowerCase();
        if (lower === "atleta.nuevo@test.oak.invalid") {
          const user: GatewaySessionUser = {
            userId: IDS.athleteNew,
            email: lower,
            emailVerifiedAtUtc: "2026-12-17T10:05:00.000Z",
            aal2Verified: false,
          };
          currentSession = user;
          return {
            ok: true,
            userId: user.userId,
            email: lower,
            emailVerifiedAtUtc: "2026-12-17T10:05:00.000Z",
            aal2Verified: false,
          };
        }
        if (lower === "admin.soporte@test.oak.invalid") {
          const user: GatewaySessionUser = {
            userId: IDS.adminUser,
            email: lower,
            emailVerifiedAtUtc: "2026-12-17T08:00:00.000Z",
            aal2Verified: aal2Override,
          };
          currentSession = user;
          return {
            ok: true,
            userId: user.userId,
            email: lower,
            emailVerifiedAtUtc: "2026-12-17T08:00:00.000Z",
            aal2Verified: aal2Override,
          };
        }
        return { ok: false, reason: "INVALID_CREDENTIALS" };
      },
      async resetPasswordForEmail() {
        return;
      },
      async signOut() {
        currentSession = null;
      },
    },
  };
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

describe("P2-004 Integration: PGlite RLS persistence for identity, consent, audit, reauth, and cross-actor isolation", () => {
  it("persists registration, consent, login last_auth_at_utc, favourites intent, 15m reauth window, logout, and RLS isolation", async () => {
    vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    const executor = await createMigratedDb();

    await withSystemBypassTx(
      {
        scope: "MIGRATION_OR_SEED",
        correlationId: IDS.correlationId,
        reason: "Seed baseline org, events, and comparison users for P2-004 integration test",
      },
      async (tx) => {
        await tx.query(
          `INSERT INTO public.users (id, email, platform_role, mfa_enabled, email_verified_at_utc)
           VALUES
             ($1, 'atleta.b@test.oak.invalid', 'ATHLETE', false, '2026-12-17T08:00:00Z'),
             ($2, 'revoked.member@test.oak.invalid', 'ATHLETE', false, '2026-12-17T08:00:00Z'),
             ($3, 'admin.soporte@test.oak.invalid', 'ADMIN', true, '2026-12-17T08:00:00Z')`,
          [IDS.athleteB, IDS.revokedMember, IDS.adminUser],
        );

        await tx.query(
          `INSERT INTO public.organizations (id, slug, display_name, municipality, public_contact_email)
           VALUES ($1, 'club-p2004-test', 'Club P2004 Test', 'Cercedilla', 'club@test.oak.invalid')`,
          [IDS.org1],
        );

        await tx.query(
          `INSERT INTO public.events
             (id, organization_id, slug, title, discipline, status, municipality, location_name, starts_at_utc, registration_closes_at_utc, public_contact_email)
           VALUES
             ($1, $3, 'carrera-pub-p2004', 'Carrera Pub P2004', 'trail', 'PUBLISHED', 'Cercedilla', 'Plaza', '2027-06-10T08:00:00Z', '2027-06-08T20:00:00Z', 'ev1@test.oak.invalid'),
             ($2, $3, 'carrera-draft-p2004', 'Carrera Draft P2004', 'trail', 'DRAFT', 'Cercedilla', 'Plaza', '2027-06-15T08:00:00Z', '2027-06-13T20:00:00Z', 'ev2@test.oak.invalid')`,
          [IDS.publishedEvent, IDS.draftEvent, IDS.org1],
        );

        await tx.query(
          `INSERT INTO public.organization_memberships
             (id, organization_id, user_id, org_role, status, accepted_at_utc, revoked_at_utc)
           VALUES
             ('32000000-0000-4000-8000-000000000001', $1, $2, 'ORG_MANAGER', 'REVOKED', '2026-12-01T10:00:00Z', '2026-12-10T10:00:00Z')`,
          [IDS.org1, IDS.revokedMember],
        );
      },
      executor,
    );

    const userRepository = createPgUserRepository(executor);
    const rateLimiter = createInMemoryRateLimiter();
    const { gateway, setSessionUser } = createFakeAuthGateway(null);

    const t0 = new Date("2026-12-17T10:00:00.000Z");
    const reg1 = await registerAthleteAccount(
      {
        email: "atleta.nuevo@test.oak.invalid",
        password: SYNTHETIC_PASS,
        acceptPrivacyPolicy: true,
        privacyConsentVersion: "v1.0-synthetic",
        returnTo: "/explorar?disciplina=trail",
      },
      {
        authGateway: gateway,
        userRepository,
        rateLimiter,
        clientIp: "127.0.0.1",
        correlationId: IDS.correlationId,
        appUrl: "http://127.0.0.1:3000",
        nowUtc: t0,
      },
    );
    expect(reg1.status).toBe("ACCEPTED_NEUTRAL");

    const reg2 = await registerAthleteAccount(
      {
        email: "atleta.nuevo@test.oak.invalid",
        password: SYNTHETIC_PASS,
        acceptPrivacyPolicy: true,
        privacyConsentVersion: "v1.0-synthetic",
        returnTo: "/explorar?disciplina=trail",
      },
      {
        authGateway: gateway,
        userRepository,
        rateLimiter,
        clientIp: "127.0.0.1",
        correlationId: IDS.correlationId,
        appUrl: "http://127.0.0.1:3000",
        nowUtc: t0,
      },
    );
    expect(reg2).toEqual(reg1);

    await withRlsContext(
      { kind: "authenticated", userId: IDS.athleteNew },
      async (tx) => {
        const usersRes = await tx.query<{ last_auth_at_utc: unknown; platform_role: string }>(
          "SELECT last_auth_at_utc, platform_role FROM public.users WHERE id = $1::uuid",
          [IDS.athleteNew],
        );
        expect(usersRes.rows).toHaveLength(1);
        expect(usersRes.rows[0]?.platform_role).toBe("ATHLETE");
        expect(usersRes.rows[0]?.last_auth_at_utc).toBeNull();

        const consentRes = await tx.query<{
          purpose: string;
          granted: boolean;
          evidence_context: string;
        }>(
          "SELECT purpose, granted, evidence_context FROM public.consent_records WHERE user_id = $1::uuid",
          [IDS.athleteNew],
        );
        expect(consentRes.rows).toHaveLength(1);
        expect(consentRes.rows[0]?.purpose).toBe("ACCOUNT_PRIVACY_POLICY");
        expect(consentRes.rows[0]?.granted).toBe(true);
        expect(consentRes.rows[0]?.evidence_context).not.toContain("@");
      },
      executor,
    );

    await withRlsContext(
      { kind: "authenticated", userId: IDS.athleteB },
      async (tx) => {
        const crossUser = await tx.query("SELECT id FROM public.users WHERE id = $1::uuid", [
          IDS.athleteNew,
        ]);
        const crossConsent = await tx.query(
          "SELECT id FROM public.consent_records WHERE user_id = $1::uuid",
          [IDS.athleteNew],
        );
        expect(crossUser.rows).toHaveLength(0);
        expect(crossConsent.rows).toHaveLength(0);
      },
      executor,
    );

    const tLogin = new Date("2026-12-17T10:10:00.000Z");
    const loginDraftIntent = await loginWithPassword(
      {
        email: "atleta.nuevo@test.oak.invalid",
        password: SYNTHETIC_PASS,
        returnTo: "/retos/carrera-pub-p2004?intent=fav",
        pendingIntent: { type: "FAVOURITE_SAVE", eventId: IDS.draftEvent },
      },
      {
        authGateway: gateway,
        userRepository,
        rateLimiter,
        clientIp: "127.0.0.1",
        correlationId: IDS.correlationId,
        nowUtc: tLogin,
      },
    );
    expect(loginDraftIntent.favouriteIntentApplied).toBe(false);

    const loginPublishedIntent = await loginWithPassword(
      {
        email: "atleta.nuevo@test.oak.invalid",
        password: SYNTHETIC_PASS,
        returnTo: "/",
        pendingIntent: { type: "FAVOURITE_SAVE", eventId: IDS.publishedEvent },
      },
      {
        authGateway: gateway,
        userRepository,
        rateLimiter,
        clientIp: "127.0.0.1",
        correlationId: IDS.correlationId,
        nowUtc: tLogin,
      },
    );
    expect(loginPublishedIntent.favouriteIntentApplied).toBe(true);
    expect(loginPublishedIntent.redirectTo).toBe("/");

    const actorWithin15m = await getCurrentActorSession({
      authGateway: gateway,
      userRepository,
      nowUtc: new Date("2026-12-17T10:25:00.000Z"),
    });
    expect(actorWithin15m.authenticated).toBe(true);
    expect(actorWithin15m.recentAuthValid).toBe(true);
    expect(() =>
      requireRecentReauth(actorWithin15m, 15, new Date("2026-12-17T10:25:00.000Z")),
    ).not.toThrow();

    const actorExpired = await getCurrentActorSession({
      authGateway: gateway,
      userRepository,
      nowUtc: new Date("2026-12-17T10:25:01.000Z"),
    });
    expect(actorExpired.recentAuthValid).toBe(false);
    expect(() =>
      requireRecentReauth(actorExpired, 15, new Date("2026-12-17T10:25:01.000Z")),
    ).toThrowError(/confirma de nuevo tu contraseña/i);

    const tReauth = new Date("2026-12-17T10:30:00.000Z");
    const reauthRes = await reauthenticateSession(
      { password: SYNTHETIC_PASS },
      {
        authGateway: gateway,
        userRepository,
        rateLimiter,
        clientIp: "127.0.0.1",
        correlationId: IDS.correlationId,
        nowUtc: tReauth,
      },
    );
    expect(reauthRes.reauthenticated).toBe(true);
    expect(reauthRes.lastAuthAtUtc).toBe(tReauth.toISOString());

    const actorRefreshed = await getCurrentActorSession({
      authGateway: gateway,
      userRepository,
      nowUtc: new Date("2026-12-17T10:40:00.000Z"),
    });
    expect(actorRefreshed.recentAuthValid).toBe(true);

    const recoverRes = await requestPasswordRecovery(
      { email: "atleta.nuevo@test.oak.invalid" },
      {
        authGateway: gateway,
        userRepository,
        rateLimiter,
        clientIp: "127.0.0.1",
        correlationId: IDS.correlationId,
        appUrl: "http://127.0.0.1:3000",
        nowUtc: tReauth,
      },
    );
    expect(recoverRes.status).toBe("ACCEPTED_NEUTRAL");

    const logoutRes = await logoutSession({
      authGateway: gateway,
      userRepository,
      rateLimiter,
      correlationId: IDS.correlationId,
      nowUtc: tReauth,
    });
    expect(logoutRes).toEqual({ authenticated: false, redirectTo: "/" });

    await withSystemBypassTx(
      {
        scope: "ADMIN_SUPPORT",
        correlationId: IDS.correlationId,
        reason: "Inspect audit logs in P2-004 integration test",
      },
      async (tx) => {
        const auditRes = await tx.query<{ action: string; metadata_safe: Record<string, unknown> }>(
          "SELECT action, metadata_safe FROM public.audit_logs WHERE actor_id = $1::uuid ORDER BY created_at_utc ASC",
          [IDS.athleteNew],
        );
        const actions = auditRes.rows.map((r) => r.action);
        expect(actions).toEqual([
          "USER_REGISTERED",
          "USER_LOGGED_IN",
          "USER_LOGGED_IN",
          "USER_LOGGED_IN",
          "USER_PASSWORD_RECOVERY_REQUESTED",
          "USER_LOGGED_OUT",
        ]);
        expect(JSON.stringify(auditRes.rows)).not.toContain("@test.oak.invalid");
      },
      executor,
    );

    setSessionUser({
      userId: IDS.revokedMember,
      email: "revoked.member@test.oak.invalid",
      emailVerifiedAtUtc: "2026-12-17T08:00:00Z",
      aal2Verified: false,
    });
    const revokedActor = await getCurrentActorSession({
      authGateway: gateway,
      userRepository,
    });
    expect(revokedActor.authenticated).toBe(true);
    expect(revokedActor.showProSwitcher).toBe(false);
    expect(revokedActor.activeOrganizations).toEqual([]);

    await withSystemBypassTx(
      {
        scope: "MIGRATION_OR_SEED",
        correlationId: IDS.correlationId,
        reason: "Promote athleteNew to active ORG_OWNER for switcher assertion",
      },
      async (tx) => {
        await tx.query(
          `INSERT INTO public.organization_memberships
             (id, organization_id, user_id, org_role, status, accepted_at_utc)
           VALUES
             ('32000000-0000-4000-8000-000000000002', $1, $2, 'ORG_OWNER', 'ACTIVE', '2026-12-17T09:00:00Z')`,
          [IDS.org1, IDS.athleteNew],
        );
      },
      executor,
    );
    setSessionUser({
      userId: IDS.athleteNew,
      email: "atleta.nuevo@test.oak.invalid",
      emailVerifiedAtUtc: "2026-12-17T10:05:00Z",
      aal2Verified: false,
    });
    const ownerActor = await getCurrentActorSession({
      authGateway: gateway,
      userRepository,
    });
    expect(ownerActor.authenticated).toBe(true);
    expect(ownerActor.showProSwitcher).toBe(true);
    expect(ownerActor.activeOrganizations).toHaveLength(1);
    expect(ownerActor.activeOrganizations[0]?.orgRole).toBe("ORG_OWNER");

    setSessionUser({
      userId: IDS.adminUser,
      email: "admin.soporte@test.oak.invalid",
      emailVerifiedAtUtc: "2026-12-17T08:00:00Z",
      aal2Verified: false,
    });
    await expect(
      requireNonAdminActor({ authGateway: gateway, userRepository }),
    ).rejects.toMatchObject({ httpStatus: 403, code: "FORBIDDEN" });
    await expect(
      requireAdminMfaActor({ authGateway: gateway, userRepository }),
    ).rejects.toMatchObject({ httpStatus: 403, code: "ADMIN_MFA_REQUIRED" });

    setSessionUser({
      userId: IDS.adminUser,
      email: "admin.soporte@test.oak.invalid",
      emailVerifiedAtUtc: "2026-12-17T08:00:00Z",
      aal2Verified: true,
    });
    const verifiedAdmin = await requireAdminMfaActor({ authGateway: gateway, userRepository });
    expect(verifiedAdmin.platformRole).toBe("ADMIN");
    expect(verifiedAdmin.mfaVerified).toBe(true);
    expect(verifiedAdmin.showProSwitcher).toBe(false);
  }, 30_000);
});
