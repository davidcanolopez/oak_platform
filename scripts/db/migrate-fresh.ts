import path from "node:path";
import { pathToFileURL } from "node:url";
import { withRlsContext } from "../../src/shared/infrastructure/db";
import {
  applyMigrations,
  verifySchemaBaseline,
  withEphemeralPg,
  writeReportFile,
  type EphemeralDbMode,
} from "./with-ephemeral-pg";

export interface MigrateFreshReport {
  readonly token: "DB_MIGRATE_FRESH";
  readonly status: "PASS" | "FAIL";
  readonly mode: EphemeralDbMode;
  readonly appliedVersions: readonly string[];
  readonly skippedVersionsOnIdempotentRetry: readonly string[];
  readonly businessTableCount: number;
  readonly forceRlsTableCount: number;
  readonly rolesVerified: readonly string[];
  readonly secCtrl04IndexesPresent: boolean;
  readonly appendOnlyRevocationsVerified: boolean;
  readonly d109ConstraintsVerified: boolean;
  readonly rlsContextSanityCheck: "PASS";
  readonly timestampUtc: string;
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

export async function runMigrateFresh(
  options: { mode?: string; databaseUrl?: string; reportPath?: string } = {},
): Promise<MigrateFreshReport> {
  const report = await withEphemeralPg(async (handle) => {
    const firstPass = await applyMigrations(handle);
    const idempotentRetry = await applyMigrations(handle);
    if (idempotentRetry.appliedVersions.length !== 0) {
      throw new Error("Idempotent migration retry unexpectedly re-applied migrations.");
    }

    const verification = await verifySchemaBaseline(handle.executor);

    // Smoke-check anonymous RLS context executes cleanly as non-privileged role.
    await withRlsContext(
      { kind: "anonymous" },
      async (tx) => {
        const res = await tx.query<{ id: string }>(
          "SELECT id FROM public.events WHERE status = 'PUBLISHED'",
        );
        if (res.rows.length !== 0) {
          throw new Error("Fresh DB must contain 0 events before seeding.");
        }
      },
      handle.executor,
    );

    return {
      token: "DB_MIGRATE_FRESH" as const,
      status: "PASS" as const,
      mode: handle.mode,
      appliedVersions: firstPass.appliedVersions,
      skippedVersionsOnIdempotentRetry: idempotentRetry.skippedVersions,
      businessTableCount: verification.businessTableCount,
      forceRlsTableCount: verification.forceRlsTableCount,
      rolesVerified: verification.rolesVerified,
      secCtrl04IndexesPresent: verification.secCtrl04IndexesPresent,
      appendOnlyRevocationsVerified: verification.appendOnlyRevocationsVerified,
      d109ConstraintsVerified: verification.d109ConstraintsVerified,
      rlsContextSanityCheck: "PASS" as const,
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
  const reportPath = parseReportArg(process.argv.slice(2), "reports/db/migrate-fresh.json");
  try {
    const report = await runMigrateFresh({ reportPath });
    process.stdout.write(
      `[DB_MIGRATE_FRESH] PASS (mode=${report.mode}, tables=${report.businessTableCount}/17, forceRls=${report.forceRlsTableCount}/17) -> ${reportPath}\n`,
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    writeReportFile(reportPath, {
      token: "DB_MIGRATE_FRESH",
      status: "FAIL",
      error: message,
      timestampUtc: new Date().toISOString(),
    });
    process.stderr.write(`[DB_MIGRATE_FRESH] FAIL error=${message}\n`);
    process.exit(1);
  }
}

if (isDirectCliRun()) {
  void main();
}
