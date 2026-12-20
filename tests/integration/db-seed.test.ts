import { spawnSync } from "node:child_process";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { assertNoBannedMockData } from "../../data/fixtures/schema";
import {
  assertSeedEnvironmentAllowed,
  loadAndValidateSeedDataset,
  seedDeterministicDataset,
} from "../../scripts/db/seed";
import { runSeedIdempotencyCheck } from "../../scripts/db/seed-idempotency-check";
import { EXPECTED_BUSINESS_TABLES, listMigrationFiles } from "../../scripts/db/with-ephemeral-pg";
import {
  createPgliteDbExecutor,
  withRlsContext,
  type DbExecutor,
} from "@/shared/infrastructure/db";
import { withSystemBypassTx } from "@/shared/infrastructure/db/admin-client";

const VALID_TEST_SEED_ENV = {
  APP_ENV: "test",
  DATABASE_URL: "postgresql://oak_app@127.0.0.1:5432/oak_test",
  NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321",
  NEXT_PUBLIC_SUPABASE_ANON_KEY: "synthetic-anon-key-test",
  OAK_ALLOW_DEMO_SEED: "true",
} as const;

const VALID_PROD_ENV = {
  APP_ENV: "production",
  NEXT_PUBLIC_APP_URL: "https://oak-platform.invalid",
  DATABASE_URL: "postgresql://oak_app@127.0.0.1:5432/oak_prod",
  NEXT_PUBLIC_SUPABASE_URL: "https://supabase.oak-platform.invalid",
  NEXT_PUBLIC_SUPABASE_ANON_KEY: "synthetic-prod-anon-key",
  SUPABASE_SERVICE_ROLE_KEY: "synthetic-prod-service-role-key",
  STRIPE_SECRET_KEY: "synthetic-stripe-placeholder-prod",
  NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY: "synthetic-stripe-pub-placeholder",
  STRIPE_WEBHOOK_SECRET: "synthetic-stripe-webhook-placeholder",
  OAK_ENABLE_LIVE_PAYMENTS: "false",
  OAK_ALLOW_DEMO_SEED: "false",
  RESEND_API_KEY: "synthetic-resend-placeholder",
  OAK_EMAIL_FROM: "avisos@oak-platform.invalid",
  SENTRY_DSN: "https://synthetic@sentry.oak.invalid/1",
} as const;

const openExecutors: DbExecutor[] = [];

let sharedMigratedExecutor: DbExecutor | null = null;

async function getSharedMigratedTestDb(): Promise<DbExecutor> {
  if (sharedMigratedExecutor) {
    return sharedMigratedExecutor;
  }

  const pglite = new PGlite();
  const executor = createPgliteDbExecutor(pglite);
  openExecutors.push(executor);

  const migrations = listMigrationFiles();
  for (const migration of migrations) {
    await pglite.transaction(async (pgTx) => {
      await pgTx.exec(migration.sql);
      await pgTx.query(
        `INSERT INTO public.oak_schema_migrations (version, name, checksum_sha256)
         VALUES ($1, $2, $3)`,
        [migration.version, migration.name, migration.checksumSha256],
      );
    });
  }

  sharedMigratedExecutor = executor;
  return executor;
}

beforeAll(async () => {
  await getSharedMigratedTestDb();
}, 20_000);

afterAll(async () => {
  sharedMigratedExecutor = null;
  while (openExecutors.length > 0) {
    const exec = openExecutors.pop();
    if (exec) {
      await exec.close();
    }
  }
});

describe("P2-003 deterministic & idempotent synthetic seed", () => {
  it("rejects missing fixture paths and banned deck mock data fail-closed", () => {
    expect(() => loadAndValidateSeedDataset("data/fixtures/missing-seed.json")).toThrow(
      /not found/i,
    );
    expect(() => assertNoBannedMockData({ title: ["Trail", "del", "Robledal"].join(" ") })).toThrow(
      /Banned deck/i,
    );
  });

  it("aborts fail-closed when APP_ENV=production or OAK_ALLOW_DEMO_SEED !== 'true' without writing rows", async () => {
    const executor = await getSharedMigratedTestDb();

    await expect(
      seedDeterministicDataset({
        executor,
        rawEnv: VALID_PROD_ENV,
      }),
    ).rejects.toThrow(/APP_ENV=production/i);

    await expect(
      seedDeterministicDataset({
        executor,
        rawEnv: {
          ...VALID_PROD_ENV,
          OAK_ALLOW_DEMO_SEED: "true",
        },
      }),
    ).rejects.toThrow(/OAK_ALLOW_DEMO_SEED/i);

    await expect(
      seedDeterministicDataset({
        executor,
        rawEnv: {
          ...VALID_TEST_SEED_ENV,
          APP_ENV: "local",
          OAK_ALLOW_DEMO_SEED: "false",
        },
      }),
    ).rejects.toThrow(/OAK_ALLOW_DEMO_SEED must equal 'true'/i);

    await expect(
      seedDeterministicDataset({
        executor,
        rawEnv: {
          APP_ENV: "test",
          DATABASE_URL: VALID_TEST_SEED_ENV.DATABASE_URL,
          NEXT_PUBLIC_SUPABASE_URL: VALID_TEST_SEED_ENV.NEXT_PUBLIC_SUPABASE_URL,
          NEXT_PUBLIC_SUPABASE_ANON_KEY: VALID_TEST_SEED_ENV.NEXT_PUBLIC_SUPABASE_ANON_KEY,
        },
      }),
    ).rejects.toThrow(/OAK_ALLOW_DEMO_SEED must equal 'true'/i);

    expect(() =>
      assertSeedEnvironmentAllowed({
        ...VALID_TEST_SEED_ENV,
        APP_ENV: undefined,
      }),
    ).toThrow(/APP_ENV/i);

    await withSystemBypassTx(
      {
        scope: "MIGRATION_OR_SEED",
        correlationId: "a3000000-0000-4000-8000-000000000002",
        reason: "Verify aborted seeds left 0 rows in DB",
      },
      async (tx) => {
        const orgsRes = await tx.query<{ count: number }>(
          "SELECT COUNT(*)::int AS count FROM public.organizations",
        );
        const usersRes = await tx.query<{ count: number }>(
          "SELECT COUNT(*)::int AS count FROM public.users",
        );
        expect(orgsRes.rows[0]?.count).toBe(0);
        expect(usersRes.rows[0]?.count).toBe(0);
      },
      executor,
    );

    await expect(
      runSeedIdempotencyCheck({
        rawEnv: VALID_PROD_ENV,
      }),
    ).rejects.toThrow(/APP_ENV=production/i);

    await expect(
      runSeedIdempotencyCheck({
        rawEnv: {
          ...VALID_TEST_SEED_ENV,
          OAK_ALLOW_DEMO_SEED: "false",
        },
      }),
    ).rejects.toThrow(/OAK_ALLOW_DEMO_SEED/i);
  }, 20_000);

  it("exits non-zero when scripts/db/seed.ts CLI runs with APP_ENV=production or OAK_ALLOW_DEMO_SEED=false", () => {
    const tsxCliPath = path.resolve(process.cwd(), "node_modules/tsx/dist/cli.mjs");
    const seedScriptPath = path.resolve(process.cwd(), "scripts/db/seed.ts");

    const prodRun = spawnSync(process.execPath, [tsxCliPath, seedScriptPath], {
      env: {
        ...process.env,
        ...VALID_PROD_ENV,
      },
      encoding: "utf8",
    });
    expect(prodRun.status).not.toBe(0);
    expect(prodRun.stderr).toContain("[DB_SEED] FAIL");

    const disabledFlagRun = spawnSync(process.execPath, [tsxCliPath, seedScriptPath], {
      env: {
        ...process.env,
        ...VALID_TEST_SEED_ENV,
        APP_ENV: "local",
        OAK_ALLOW_DEMO_SEED: "false",
        MIGRATION_DATABASE_URL: "postgresql://postgres@127.0.0.1:5432/oak_test",
      },
      encoding: "utf8",
    });
    expect(disabledFlagRun.status).not.toBe(0);
    expect(disabledFlagRun.stderr).toContain("[DB_SEED] FAIL");
  }, 20_000);

  it("is strictly idempotent across two direct runs, preserves SEC-CTRL-04/D1-09/capacity and enforces RLS isolation", async () => {
    const executor = await getSharedMigratedTestDb();

    const first = await seedDeterministicDataset({
      executor,
      rawEnv: VALID_TEST_SEED_ENV,
    });
    const second = await seedDeterministicDataset({
      executor,
      rawEnv: VALID_TEST_SEED_ENV,
    });

    expect(first.snapshot.tableCounts).toEqual(second.snapshot.tableCounts);
    expect(first.snapshot.totals).toEqual(second.snapshot.totals);

    const secondCountsMap = new Map<string, number>(Object.entries(second.snapshot.tableCounts));
    for (const table of EXPECTED_BUSINESS_TABLES) {
      expect(secondCountsMap.get(table) ?? 0).toBeGreaterThan(0);
    }

    await withSystemBypassTx(
      {
        scope: "MIGRATION_OR_SEED",
        correlationId: "a3000000-0000-4000-8000-000000000001",
        reason: "Inspect seeded invariants after double seed",
      },
      async (tx) => {
        const failedPayment = await tx.query<{ status: string }>(
          "SELECT status FROM public.payments WHERE id = $1",
          ["80000000-0000-4000-8000-000000000006"],
        );
        expect(failedPayment.rows[0]?.status).toBe("FAILED");

        const membershipsRes = await tx.query<{ status: string; count: number }>(
          "SELECT status, COUNT(*)::int AS count FROM public.organization_memberships GROUP BY status ORDER BY status",
        );
        expect(membershipsRes.rows).toEqual([
          { status: "ACTIVE", count: 3 },
          { status: "INVITED", count: 1 },
          { status: "REVOKED", count: 1 },
        ]);

        const docCheck = await tx.query<{ non_null_docs: number }>(
          `SELECT (
             (SELECT COUNT(*) FROM public.athlete_profiles WHERE document_type IS NOT NULL OR document_number IS NOT NULL) +
             (SELECT COUNT(*) FROM public.registration_participants WHERE document_type IS NOT NULL OR document_number IS NOT NULL)
           )::int AS non_null_docs`,
        );
        expect(docCheck.rows[0]?.non_null_docs).toBe(0);

        const pendingCheck = await tx.query<{ missing_ttl: number }>(
          `SELECT COUNT(*)::int AS missing_ttl
           FROM public.registrations
           WHERE status = 'PENDING_PAYMENT' AND reserved_until_utc IS NULL`,
        );
        expect(pendingCheck.rows[0]?.missing_ttl).toBe(0);

        const soldOutMod = await tx.query<{ remaining: number }>(
          "SELECT (capacity_limit - reserved_count)::int AS remaining FROM public.event_modalities WHERE id = $1",
          ["50000000-0000-4000-8000-000000000004"],
        );
        expect(soldOutMod.rows[0]?.remaining).toBe(0);

        const lastSpotMod = await tx.query<{ remaining: number }>(
          "SELECT (capacity_limit - reserved_count)::int AS remaining FROM public.event_modalities WHERE id = $1",
          ["50000000-0000-4000-8000-000000000003"],
        );
        expect(lastSpotMod.rows[0]?.remaining).toBe(1);

        const publishedAtCheck = await tx.query<{ bad_count: number }>(
          `SELECT COUNT(*)::int AS bad_count
           FROM public.events
           WHERE (status = 'DRAFT' AND published_at_utc IS NOT NULL)
              OR (status IN ('PUBLISHED', 'CLOSED', 'CANCELLED', 'COMPLETED') AND published_at_utc IS NULL)`,
        );
        expect(publishedAtCheck.rows[0]?.bad_count).toBe(0);
      },
      executor,
    );

    await withRlsContext(
      { kind: "anonymous" },
      async (tx) => {
        const eventsRes = await tx.query<{ id: string }>("SELECT id FROM public.events");
        // P3-003 Option A (PUBLIC_NON_DRAFT): 6 PUBLISHED + 1 CLOSED + 1 CANCELLED + 2 COMPLETED = 10 (2 DRAFT hidden)
        expect(eventsRes.rows).toHaveLength(10);
      },
      executor,
    );

    await expect(
      withRlsContext(
        { kind: "anonymous" },
        async (tx) => tx.query("SELECT event_id FROM public.event_private_ops"),
        executor,
      ),
    ).rejects.toThrow();

    await withRlsContext(
      { kind: "authenticated", userId: "20000000-0000-4000-8000-000000000003" },
      async (tx) => {
        const privateOpsRes = await tx.query<{ organization_id: string }>(
          "SELECT organization_id FROM public.event_private_ops",
        );
        expect(privateOpsRes.rows).toHaveLength(6);
        for (const row of privateOpsRes.rows) {
          expect(row.organization_id).toBe("10000000-0000-4000-8000-000000000001");
        }
      },
      executor,
    );

    await withRlsContext(
      { kind: "authenticated", userId: "20000000-0000-4000-8000-000000000006" },
      async (tx) => {
        const revokedOpsRes = await tx.query<{ event_id: string }>(
          "SELECT event_id FROM public.event_private_ops",
        );
        expect(revokedOpsRes.rows).toHaveLength(0);
      },
      executor,
    );

    await withRlsContext(
      { kind: "authenticated", userId: "20000000-0000-4000-8000-000000000001" },
      async (tx) => {
        const regsRes = await tx.query<{ id: string }>("SELECT id FROM public.registrations");
        const favsRes = await tx.query<{ event_id: string }>(
          "SELECT event_id FROM public.favourites",
        );
        expect(regsRes.rows).toHaveLength(9);
        expect(favsRes.rows).toHaveLength(2);
      },
      executor,
    );

    await withRlsContext(
      { kind: "authenticated", userId: "20000000-0000-4000-8000-000000000002" },
      async (tx) => {
        const regsRes = await tx.query<{ id: string }>("SELECT id FROM public.registrations");
        const favsRes = await tx.query<{ event_id: string }>(
          "SELECT event_id FROM public.favourites",
        );
        expect(regsRes.rows).toHaveLength(0);
        expect(favsRes.rows).toHaveLength(0);
      },
      executor,
    );
  }, 20_000);

  it("runs <SEED_IDEMPOTENCY_CHECK> on fresh migrated DB with exact 17-table and financial equality", async () => {
    const dataset = loadAndValidateSeedDataset();
    const expectedTierSum = dataset.events
      .flatMap((ev) => ev.modalities)
      .flatMap((mod) => mod.priceTiers)
      .reduce((sum, tier) => sum + tier.totalCents, 0);

    const report = await runSeedIdempotencyCheck({
      rawEnv: VALID_TEST_SEED_ENV,
    });

    expect(report.token).toBe("SEED_IDEMPOTENCY_CHECK");
    expect(report.status).toBe("PASS");
    expect(report.businessTableCount).toBe(17);
    expect(report.forceRlsTableCount).toBe(17);
    expect(report.exactCountEquality).toBe(true);
    expect(report.exactTotalsEquality).toBe(true);
    expect(report.duplicateCount).toBe(0);
    expect(report.d109Violations).toBe(0);
    expect(report.nonInvalidEmails).toBe(0);
    expect(report.capacityViolations).toBe(0);

    expect(report.firstRunCounts).toEqual(report.secondRunCounts);
    expect(report.secondRunCounts).toEqual({
      users: 8,
      athlete_profiles: 2,
      consent_records: 16,
      organizations: 2,
      organization_memberships: 5,
      events: 12,
      event_private_ops: 12,
      event_modalities: 14,
      price_tiers: 16,
      event_media: 12,
      favourites: 2,
      registrations: 9,
      registration_participants: 9,
      payments: 7,
      payment_webhook_events: 5,
      communication_logs: 4,
      audit_logs: 5,
    });

    expect(report.secondRunTotals).toEqual({
      registrationsTotalCents: 18650,
      paymentsAmountCents: 17050,
      priceTiersTotalCents: expectedTierSum,
    });
  }, 20_000);
});
