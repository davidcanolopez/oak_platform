import { PGlite } from "@electric-sql/pglite";
import { afterEach, describe, expect, it } from "vitest";
import { listMigrationFiles } from "../../scripts/db/with-ephemeral-pg";
import { createInMemoryRateLimiter, type ActorContext } from "@/modules/identity";
import { createPgPaymentRepository, executeGetCheckoutOutcomeRoute } from "@/modules/payments";
import { createPgliteDbExecutor, type DbExecutor } from "@/shared/infrastructure/db";
import { withSystemBypassTx } from "@/shared/infrastructure/db/admin-client";

const openExecutors: DbExecutor[] = [];

const IDS = {
  org1: "18000000-0000-4000-8000-000000000001",
  orgSusp: "18000000-0000-4000-8000-000000000002",
  athleteA: "28000000-0000-4000-8000-000000000001",
  athleteB: "28000000-0000-4000-8000-000000000002",
  orgOwner1: "28000000-0000-4000-8000-000000000003",
  adminUser: "28000000-0000-4000-8000-000000000004",
  evPub: "38000000-0000-4000-8000-000000000001",
  evSusp: "38000000-0000-4000-8000-000000000002",
  modPub: "48000000-0000-4000-8000-000000000001",
  modSusp: "48000000-0000-4000-8000-000000000002",
  tierPub: "58000000-0000-4000-8000-000000000001",
  tierSusp: "58000000-0000-4000-8000-000000000002",
  regPending: "68000000-0000-4000-8000-000000000001",
  regConfirmed: "68000000-0000-4000-8000-000000000002",
  regSusp: "68000000-0000-4000-8000-000000000003",
  nonExistentReg: "68000000-0000-4000-8000-000000009999",
  payPending: "78000000-0000-4000-8000-000000000001",
  payConfirmed: "78000000-0000-4000-8000-000000000002",
  corrId: "98000000-0000-4000-8000-000000000001",
} as const;

const NOW = new Date("2026-12-29T12:00:00.000Z");

const actor = (userId: string, platformRole: "ATHLETE" | "ADMIN" = "ATHLETE"): ActorContext => ({
  authenticated: true,
  userId,
  platformRole,
  mfaVerified: platformRole === "ADMIN",
  lastAuthAtUtc: "2026-12-29T11:55:00.000Z",
  recentAuthValid: true,
  showProSwitcher: userId === IDS.orgOwner1,
  activeOrganizations:
    userId === IDS.orgOwner1
      ? [
          {
            organizationId: IDS.org1,
            slug: "club-outcome-test",
            displayName: "Club Outcome Test",
            orgRole: "ORG_OWNER",
          },
        ]
      : [],
});

async function createSeededDb(): Promise<DbExecutor> {
  const pglite = new PGlite();
  const executor = createPgliteDbExecutor(pglite);
  openExecutors.push(executor);

  for (const migration of listMigrationFiles()) {
    await pglite.transaction(async (pgTx) => {
      await pgTx.exec(migration.sql);
      await pgTx.query(
        `INSERT INTO public.oak_schema_migrations (version, name, checksum_sha256) VALUES ($1, $2, $3)`,
        [migration.version, migration.name, migration.checksumSha256],
      );
    });
  }

  await withSystemBypassTx(
    {
      scope: "MIGRATION_OR_SEED",
      correlationId: IDS.corrId,
      reason: "Seed P4-006 outcome integration test",
    },
    async (tx) => {
      await tx.query(
        `INSERT INTO public.users (id, email, platform_role, mfa_enabled) VALUES
           ($1, 'atleta.a.out@test.oak.invalid', 'ATHLETE', false),
           ($2, 'atleta.b.out@test.oak.invalid', 'ATHLETE', false),
           ($3, 'owner.out@test.oak.invalid', 'ATHLETE', false),
           ($4, 'admin.out@test.oak.invalid', 'ADMIN', true)`,
        [IDS.athleteA, IDS.athleteB, IDS.orgOwner1, IDS.adminUser],
      );

      await tx.query(
        `INSERT INTO public.organizations (id, slug, display_name, municipality, public_contact_email, status) VALUES
           ($1, 'club-outcome-test', 'Club Outcome Test', 'Cercedilla', 'out1@test.oak.invalid', 'ACTIVE'),
           ($2, 'club-outcome-susp', 'Club Outcome Susp', 'Getafe', 'out2@test.oak.invalid', 'SUSPENDED')`,
        [IDS.org1, IDS.orgSusp],
      );

      await tx.query(
        `INSERT INTO public.organization_memberships (organization_id, user_id, org_role, status, accepted_at_utc) VALUES
           ($1, $2, 'ORG_OWNER', 'ACTIVE', '2026-12-01T00:00:00Z')`,
        [IDS.org1, IDS.orgOwner1],
      );

      await tx.query(
        `INSERT INTO public.events (id, organization_id, slug, title, discipline, status, municipality, location_name, starts_at_utc, registration_closes_at_utc, public_contact_email, published_at_utc) VALUES
           ($1, $3, 'trail-outcome-pub', 'Trail Outcome Pub', 'trail', 'PUBLISHED', 'Cercedilla', 'Dehesas', '2027-06-15T08:00:00Z', '2027-06-10T20:00:00Z', 'ev1@test.oak.invalid', '2026-12-01T00:00:00Z'),
           ($2, $4, 'trail-outcome-susp', 'Trail Outcome Susp', 'trail', 'PUBLISHED', 'Getafe', 'Cerro', '2027-06-15T08:00:00Z', '2027-06-10T20:00:00Z', 'ev2@test.oak.invalid', '2026-12-01T00:00:00Z')`,
        [IDS.evPub, IDS.evSusp, IDS.org1, IDS.orgSusp],
      );

      await tx.query(
        `INSERT INTO public.event_modalities (id, event_id, name, distance_meters, elevation_gain_meters, level, time_limit_minutes, capacity_limit, reserved_count) VALUES
           ($1, $3, 'Trail 20K', 20000, 900, 'MEDIO', 240, 10, 2),
           ($2, $4, 'Trail 10K', 10000, 300, 'INICIACION', 120, 10, 1)`,
        [IDS.modPub, IDS.modSusp, IDS.evPub, IDS.evSusp],
      );

      await tx.query(
        `INSERT INTO public.price_tiers (id, event_modality_id, label, amount_cents, management_fee_cents, total_cents, valid_from_utc, valid_until_utc, max_quantity) VALUES
           ($1, $3, 'General 20K', 2000, 150, 2150, '2026-11-01T00:00:00Z', '2027-06-10T20:00:00Z', 10),
           ($2, $4, 'General 10K', 1500, 100, 1600, '2026-11-01T00:00:00Z', '2027-06-10T20:00:00Z', 10)`,
        [IDS.tierPub, IDS.tierSusp, IDS.modPub, IDS.modSusp],
      );

      await tx.query(
        `INSERT INTO public.registrations (id, registration_code, user_id, event_id, event_modality_id, price_tier_id, status, unit_amount_cents, fee_cents, total_cents, currency, reserved_until_utc, confirmed_at_utc) VALUES
           ($1, 'OAK-DEMO-2027-0011', $4, $5, $7, $9, 'PENDING_PAYMENT', 2000, 150, 2150, 'EUR', '2026-12-29T12:15:00Z', NULL),
           ($2, 'OAK-DEMO-2027-0012', $10, $5, $7, $9, 'CONFIRMED', 2000, 150, 2150, 'EUR', NULL, '2026-12-29T11:00:00Z'),
           ($3, 'OAK-DEMO-2027-0013', $4, $6, $8, $11, 'CONFIRMED', 1500, 100, 1600, 'EUR', NULL, '2026-12-29T10:00:00Z')`,
        [
          IDS.regPending,
          IDS.regConfirmed,
          IDS.regSusp,
          IDS.athleteA,
          IDS.evPub,
          IDS.evSusp,
          IDS.modPub,
          IDS.modSusp,
          IDS.tierPub,
          IDS.athleteB,
          IDS.tierSusp,
        ],
      );

      await tx.query(
        `INSERT INTO public.payments (id, registration_id, status, amount_cents, currency, idempotency_key, succeeded_at_utc) VALUES
           ($1, $3, 'CREATED', 2150, 'EUR', 'reg:out-pend:attempt:1', NULL),
           ($2, $4, 'SUCCEEDED', 2150, 'EUR', 'reg:out-conf:attempt:1', '2026-12-29T11:00:00Z')`,
        [IDS.payPending, IDS.payConfirmed, IDS.regPending, IDS.regConfirmed],
      );

      await tx.query(
        `INSERT INTO public.communication_logs (idempotency_key, registration_id, event_id, recipient_user_id, communication_type, provider, status, template_version, created_at_utc) VALUES
           ('confirm:' || $1, $2::uuid, $3::uuid, $4::uuid, 'REGISTRATION_CONFIRMATION', 'resend_sandbox', 'PENDING', 'confirm-es-v1.0.0', '2026-12-29T11:00:01Z'),
           ('briefing:other:' || $1, $2::uuid, $3::uuid, $5::uuid, 'ORGANIZER_BRIEFING', 'resend_sandbox', 'SENT', 'briefing-es-v1.0.0', '2026-12-29T11:05:00Z')`,
        [IDS.regConfirmed, IDS.regConfirmed, IDS.evPub, IDS.athleteB, IDS.athleteA],
      );
    },
    executor,
  );

  return executor;
}

afterEach(async () => {
  while (openExecutors.length > 0) {
    const exec = openExecutors.pop();
    if (exec) {
      await exec.close();
    }
  }
});

describe("P4-006 GET /api/v1/registrations/[registrationId]/outcome integration (NT-02 / NT-16)", () => {
  it("ignores ?status=success, isolates cross-athlete and same-event ORG_OWNER with uniform 404, and survives suspended org", async () => {
    const executor = await createSeededDb();
    const repo = createPgPaymentRepository(executor);
    const rl = createInMemoryRateLimiter();

    // NT-16: Owner querying PENDING_PAYMENT with spoofed ?status=success gets real PENDING_PAYMENT
    const ownPending = await executeGetCheckoutOutcomeRoute(
      new Request(
        `https://oak-demo.invalid/api/v1/registrations/${IDS.regPending}/outcome?status=success`,
      ),
      IDS.regPending,
      { actor: actor(IDS.athleteA), checkoutOutcomeRepository: repo, rateLimiter: rl, nowUtc: NOW },
    );
    expect(ownPending.status).toBe(200);
    expect(ownPending.headers["Cache-Control"]).toBe("no-store");
    expect(ownPending.headers.Vary).toBe("Cookie");
    expect(ownPending.body).toMatchObject({
      registrationId: IDS.regPending,
      registrationStatus: "PENDING_PAYMENT",
      paymentStatus: "CREATED",
      communicationStatus: "NONE",
      canRetryPayment: true,
    });

    // Confirmed owner sees REGISTRATION_CONFIRMATION status (PENDING), NOT other user's SENT briefing
    const ownConfirmed = await executeGetCheckoutOutcomeRoute(
      new Request(`https://oak-demo.invalid/api/v1/registrations/${IDS.regConfirmed}/outcome`),
      IDS.regConfirmed,
      { actor: actor(IDS.athleteB), checkoutOutcomeRepository: repo, rateLimiter: rl, nowUtc: NOW },
    );
    expect(ownConfirmed.status).toBe(200);
    expect(ownConfirmed.body).toMatchObject({
      registrationStatus: "CONFIRMED",
      paymentStatus: "SUCCEEDED",
      communicationStatus: "PENDING",
      canRetryPayment: false,
    });

    // Owner still sees outcome when organization is SUSPENDED (LEFT JOIN preserves own row)
    const suspOutcome = await executeGetCheckoutOutcomeRoute(
      new Request(`https://oak-demo.invalid/api/v1/registrations/${IDS.regSusp}/outcome`),
      IDS.regSusp,
      { actor: actor(IDS.athleteA), checkoutOutcomeRepository: repo, rateLimiter: rl, nowUtc: NOW },
    );
    expect(suspOutcome.status).toBe(200);
    expect(suspOutcome.body).toMatchObject({
      registrationId: IDS.regSusp,
      registrationStatus: "CONFIRMED",
      paymentStatus: null,
      communicationStatus: "NONE",
      canRetryPayment: false,
    });

    // NT-02: Other athlete, SAME-EVENT ORG_OWNER, and non-existent registration ALL return uniform 404 NOT_FOUND
    const crossAthlete = await executeGetCheckoutOutcomeRoute(
      new Request(`https://oak-demo.invalid/api/v1/registrations/${IDS.regPending}/outcome`),
      IDS.regPending,
      { actor: actor(IDS.athleteB), checkoutOutcomeRepository: repo, rateLimiter: rl, nowUtc: NOW },
    );
    const sameEventOwner = await executeGetCheckoutOutcomeRoute(
      new Request(`https://oak-demo.invalid/api/v1/registrations/${IDS.regPending}/outcome`),
      IDS.regPending,
      {
        actor: actor(IDS.orgOwner1),
        checkoutOutcomeRepository: repo,
        rateLimiter: rl,
        nowUtc: NOW,
      },
    );
    const missing = await executeGetCheckoutOutcomeRoute(
      new Request(`https://oak-demo.invalid/api/v1/registrations/${IDS.nonExistentReg}/outcome`),
      IDS.nonExistentReg,
      { actor: actor(IDS.athleteA), checkoutOutcomeRepository: repo, rateLimiter: rl, nowUtc: NOW },
    );

    expect(crossAthlete.status).toBe(404);
    expect(sameEventOwner.status).toBe(404);
    expect(missing.status).toBe(404);
    expect((crossAthlete.body as { code: string }).code).toBe("NOT_FOUND");
    expect((sameEventOwner.body as { code: string }).code).toBe("NOT_FOUND");
    expect((missing.body as { code: string }).code).toBe("NOT_FOUND");

    // ADMIN -> 403
    const adminRes = await executeGetCheckoutOutcomeRoute(
      new Request(`https://oak-demo.invalid/api/v1/registrations/${IDS.regPending}/outcome`),
      IDS.regPending,
      {
        actor: actor(IDS.adminUser, "ADMIN"),
        checkoutOutcomeRepository: repo,
        rateLimiter: rl,
        nowUtc: NOW,
      },
    );
    expect(adminRes.status).toBe(403);
  });
});
