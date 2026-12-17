import path from "node:path";
import { pathToFileURL } from "node:url";
import type { RawEnvInput } from "../../src/shared/env";
import { withSystemBypassTx } from "../../src/shared/infrastructure/db/admin-client";
import type { DbExecutor } from "../../src/shared/infrastructure/db/pool";
import {
  assertSeedEnvironmentAllowed,
  collectDatabaseSeedSnapshot,
  loadAndValidateSeedDataset,
  seedDeterministicDataset,
  type BusinessTableName,
  type SeedFinancialTotals,
} from "./seed";
import {
  applyMigrations,
  EXPECTED_BUSINESS_TABLES,
  verifySchemaBaseline,
  withEphemeralPg,
  writeReportFile,
  type EphemeralDbMode,
} from "./with-ephemeral-pg";

const CHECK_CORRELATION_ID = "a2000000-0000-4000-8000-000000000001";

export interface SeedIdempotencyReport {
  readonly token: "SEED_IDEMPOTENCY_CHECK";
  readonly status: "PASS" | "FAIL";
  readonly mode: EphemeralDbMode;
  readonly appliedMigrations: readonly string[];
  readonly datasetId: string;
  readonly schemaVersion: string;
  readonly businessTableCount: number;
  readonly forceRlsTableCount: number;
  readonly firstRunCounts: Record<BusinessTableName, number>;
  readonly secondRunCounts: Record<BusinessTableName, number>;
  readonly exactCountEquality: boolean;
  readonly firstRunTotals: SeedFinancialTotals;
  readonly secondRunTotals: SeedFinancialTotals;
  readonly exactTotalsEquality: boolean;
  readonly duplicateCount: number;
  readonly d109Violations: number;
  readonly nonInvalidEmails: number;
  readonly capacityViolations: number;
  readonly timestampUtc: string;
}

interface PersistedInvariantsSummary {
  readonly duplicateCount: number;
  readonly d109Violations: number;
  readonly nonInvalidEmails: number;
  readonly capacityViolations: number;
}

function parseReportArg(argv: string[], defaultPath: string): string {
  let reportPath = defaultPath;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv.at(i);
    if (arg === "--report") {
      const value = argv.at(i + 1);
      if (!value) {
        throw new Error("Missing value after --report.");
      }
      reportPath = value;
      i += 1;
    } else if (arg?.startsWith("--report=")) {
      const value = arg.slice("--report=".length);
      if (!value) {
        throw new Error("Missing value after --report=.");
      }
      reportPath = value;
    } else {
      throw new Error(`Invalid argument: ${String(arg)}`);
    }
  }
  return reportPath;
}

function buildEphemeralSeedEnv(baseEnv: RawEnvInput = process.env): RawEnvInput {
  const rawAppEnv = baseEnv.APP_ENV?.trim();
  if (rawAppEnv === "production") {
    throw new Error(
      "FATAL: SEED_IDEMPOTENCY_CHECK aborted (fail-closed): APP_ENV=production is forbidden.",
    );
  }

  const rawAllowDemoSeed = baseEnv.OAK_ALLOW_DEMO_SEED?.trim();
  return {
    ...baseEnv,
    APP_ENV: rawAppEnv && rawAppEnv.length > 0 ? rawAppEnv : "test",
    DATABASE_URL: baseEnv.DATABASE_URL?.trim() || "postgresql://oak_app@127.0.0.1:5432/oak_test",
    NEXT_PUBLIC_SUPABASE_URL: baseEnv.NEXT_PUBLIC_SUPABASE_URL?.trim() || "http://127.0.0.1:54321",
    NEXT_PUBLIC_SUPABASE_ANON_KEY:
      baseEnv.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim() || "synthetic-anon-key-test",
    OAK_ALLOW_DEMO_SEED:
      rawAllowDemoSeed && rawAllowDemoSeed.length > 0 ? rawAllowDemoSeed : "true",
  };
}

async function inspectPersistedInvariants(executor: DbExecutor): Promise<{
  snapshot: Awaited<ReturnType<typeof collectDatabaseSeedSnapshot>>;
  invariants: PersistedInvariantsSummary;
}> {
  return withSystemBypassTx(
    {
      scope: "MIGRATION_OR_SEED",
      correlationId: CHECK_CORRELATION_ID,
      reason: "Verify seeded 17-table counts, totals, duplicates, D1-09 and capacity coherence",
    },
    async (tx) => {
      const snapshot = await collectDatabaseSeedSnapshot(tx);

      const duplicateChecksRes = await tx.query<{ dup_count: number }>(
        `SELECT (
           (SELECT COUNT(*) FROM (SELECT slug FROM public.organizations GROUP BY slug HAVING COUNT(*) > 1) d1) +
           (SELECT COUNT(*) FROM (SELECT lower(email) FROM public.users GROUP BY lower(email) HAVING COUNT(*) > 1) d2) +
           (SELECT COUNT(*) FROM (SELECT slug FROM public.events GROUP BY slug HAVING COUNT(*) > 1) d3) +
           (SELECT COUNT(*) FROM (SELECT registration_code FROM public.registrations GROUP BY registration_code HAVING COUNT(*) > 1) d4) +
           (SELECT COUNT(*) FROM (SELECT idempotency_key FROM public.payments GROUP BY idempotency_key HAVING COUNT(*) > 1) d5) +
           (SELECT COUNT(*) FROM (SELECT provider_event_id FROM public.payment_webhook_events GROUP BY provider_event_id HAVING COUNT(*) > 1) d6) +
           (SELECT COUNT(*) FROM (SELECT idempotency_key FROM public.communication_logs GROUP BY idempotency_key HAVING COUNT(*) > 1) d7)
         )::int AS dup_count`,
      );

      const d109Res = await tx.query<{ violation_count: number }>(
        `SELECT (
           (SELECT COUNT(*) FROM public.athlete_profiles WHERE document_type IS NOT NULL OR document_number IS NOT NULL) +
           (SELECT COUNT(*) FROM public.registration_participants WHERE document_type IS NOT NULL OR document_number IS NOT NULL)
         )::int AS violation_count`,
      );

      const emailRes = await tx.query<{ bad_email_count: number }>(
        `SELECT (
           (SELECT COUNT(*) FROM public.users WHERE lower(email) NOT LIKE '%.invalid') +
           (SELECT COUNT(*) FROM public.organizations WHERE lower(public_contact_email) NOT LIKE '%.invalid') +
           (SELECT COUNT(*) FROM public.organization_memberships WHERE invited_email IS NOT NULL AND lower(invited_email) NOT LIKE '%.invalid') +
           (SELECT COUNT(*) FROM public.events WHERE lower(public_contact_email) NOT LIKE '%.invalid') +
           (SELECT COUNT(*) FROM public.event_private_ops WHERE private_ops_contact_email IS NOT NULL AND lower(private_ops_contact_email) NOT LIKE '%.invalid') +
           (SELECT COUNT(*) FROM public.registration_participants WHERE lower(email) NOT LIKE '%.invalid')
         )::int AS bad_email_count`,
      );

      const capacityRes = await tx.query<{ cap_violations: number }>(
        `SELECT COUNT(*)::int AS cap_violations
         FROM public.event_modalities em
         WHERE em.reserved_count < 0
            OR em.reserved_count > em.capacity_limit
            OR em.reserved_count < (
              SELECT COUNT(*)
              FROM public.registrations r
              WHERE r.event_modality_id = em.id
                AND r.status IN ('PENDING_PAYMENT', 'CONFIRMED')
            )`,
      );

      return {
        snapshot,
        invariants: {
          duplicateCount: Number(duplicateChecksRes.rows[0]?.dup_count ?? 0),
          d109Violations: Number(d109Res.rows[0]?.violation_count ?? 0),
          nonInvalidEmails: Number(emailRes.rows[0]?.bad_email_count ?? 0),
          capacityViolations: Number(capacityRes.rows[0]?.cap_violations ?? 0),
        },
      };
    },
    executor,
  );
}

/** Runs fresh migrations and two consecutive deterministic seed executions to prove idempotency. */
export async function runSeedIdempotencyCheck(
  options: {
    mode?: string;
    databaseUrl?: string;
    reportPath?: string;
    rawEnv?: RawEnvInput;
  } = {},
): Promise<SeedIdempotencyReport> {
  const seedEnv = buildEphemeralSeedEnv(options.rawEnv ?? process.env);
  assertSeedEnvironmentAllowed(seedEnv);
  const expectedDataset = loadAndValidateSeedDataset();
  const expectedRegTotalCents = expectedDataset.registrations.reduce(
    (sum, reg) => sum + reg.totalCents,
    0,
  );
  const expectedPayAmountCents = expectedDataset.payments.reduce(
    (sum, payment) => sum + payment.amountCents,
    0,
  );
  const expectedTierTotalCents = expectedDataset.events
    .flatMap((ev) => ev.modalities)
    .flatMap((mod) => mod.priceTiers)
    .reduce((sum, tier) => sum + tier.totalCents, 0);

  const report = await withEphemeralPg(async (handle) => {
    const migrationSummary = await applyMigrations(handle);
    const baseline = await verifySchemaBaseline(handle.executor);

    const firstSeedResult = await seedDeterministicDataset({
      executor: handle.executor,
      rawEnv: seedEnv,
    });
    const firstInspection = await inspectPersistedInvariants(handle.executor);

    const secondSeedResult = await seedDeterministicDataset({
      executor: handle.executor,
      rawEnv: seedEnv,
    });
    const secondInspection = await inspectPersistedInvariants(handle.executor);

    const firstCountMap = new Map<string, number>(
      Object.entries(firstInspection.snapshot.tableCounts),
    );
    const secondCountMap = new Map<string, number>(
      Object.entries(secondInspection.snapshot.tableCounts),
    );

    const mismatchedTables: string[] = [];
    const emptyTables: string[] = [];
    for (const table of EXPECTED_BUSINESS_TABLES) {
      const firstCount = firstCountMap.get(table) ?? 0;
      const secondCount = secondCountMap.get(table) ?? 0;
      if (firstCount <= 0 || secondCount <= 0) {
        emptyTables.push(table);
      }
      if (firstCount !== secondCount) {
        mismatchedTables.push(`${table}:${String(firstCount)}!=${String(secondCount)}`);
      }
    }

    if (emptyTables.length > 0) {
      throw new Error(`Seed left empty tables: ${emptyTables.join(", ")}`);
    }
    if (mismatchedTables.length > 0) {
      throw new Error(
        `Seed idempotency count mismatch between run 1 and run 2: ${mismatchedTables.join(", ")}`,
      );
    }

    const t1 = firstInspection.snapshot.totals;
    const t2 = secondInspection.snapshot.totals;
    const exactTotalsEquality =
      t1.registrationsTotalCents === t2.registrationsTotalCents &&
      t1.paymentsAmountCents === t2.paymentsAmountCents &&
      t1.priceTiersTotalCents === t2.priceTiersTotalCents &&
      t1.registrationsTotalCents === expectedRegTotalCents &&
      t1.paymentsAmountCents === expectedPayAmountCents &&
      t1.priceTiersTotalCents === expectedTierTotalCents;

    if (!exactTotalsEquality) {
      throw new Error(
        `Seed totals mismatch: run1=${JSON.stringify(t1)} run2=${JSON.stringify(t2)}`,
      );
    }

    const inv = secondInspection.invariants;
    if (
      inv.duplicateCount !== 0 ||
      inv.d109Violations !== 0 ||
      inv.nonInvalidEmails !== 0 ||
      inv.capacityViolations !== 0
    ) {
      throw new Error(`Seed persisted invariant check failed: ${JSON.stringify(inv)}`);
    }

    return {
      token: "SEED_IDEMPOTENCY_CHECK" as const,
      status: "PASS" as const,
      mode: handle.mode,
      appliedMigrations: migrationSummary.appliedVersions,
      datasetId: secondSeedResult.datasetId,
      schemaVersion: firstSeedResult.schemaVersion,
      businessTableCount: baseline.businessTableCount,
      forceRlsTableCount: baseline.forceRlsTableCount,
      firstRunCounts: firstInspection.snapshot.tableCounts,
      secondRunCounts: secondInspection.snapshot.tableCounts,
      exactCountEquality: true,
      firstRunTotals: t1,
      secondRunTotals: t2,
      exactTotalsEquality: true,
      duplicateCount: inv.duplicateCount,
      d109Violations: inv.d109Violations,
      nonInvalidEmails: inv.nonInvalidEmails,
      capacityViolations: inv.capacityViolations,
      timestampUtc: new Date().toISOString(),
    };
  }, options);

  if (options.reportPath) {
    writeReportFile(options.reportPath, report);
  }

  return report;
}

function isDirectCliRun(): boolean {
  const entry = process.argv.at(1);
  if (!entry) {
    return false;
  }
  return pathToFileURL(path.resolve(entry)).href === import.meta.url;
}

async function main(): Promise<void> {
  const reportPath = parseReportArg(process.argv.slice(2), "reports/db/seed-check.json");
  try {
    const report = await runSeedIdempotencyCheck({ reportPath });
    process.stdout.write(
      `[SEED_IDEMPOTENCY_CHECK] PASS (mode=${report.mode}, tables=${String(report.businessTableCount)}/17, forceRls=${String(report.forceRlsTableCount)}/17, regCents=${String(report.secondRunTotals.registrationsTotalCents)}, payCents=${String(report.secondRunTotals.paymentsAmountCents)}) -> ${reportPath}\n`,
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    writeReportFile(reportPath, {
      token: "SEED_IDEMPOTENCY_CHECK",
      status: "FAIL",
      error: message,
      timestampUtc: new Date().toISOString(),
    });
    process.stderr.write(`[SEED_IDEMPOTENCY_CHECK] FAIL error=${message}\n`);
    process.exit(1);
  }
}

if (isDirectCliRun()) {
  void main();
}
