import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  createPgDbExecutor,
  createPgliteDbExecutor,
  type DbExecutor,
  type DbQueryResult,
  type DbTransaction,
  type PgliteLike,
  type QueryResultRow,
} from "../../src/shared/infrastructure/db/pool";

export type EphemeralDbMode = "pglite-dev" | "ephemeral-pg-url";

export const EXPECTED_BUSINESS_TABLES = [
  "users",
  "athlete_profiles",
  "consent_records",
  "organizations",
  "organization_memberships",
  "events",
  "event_private_ops",
  "event_modalities",
  "price_tiers",
  "event_media",
  "favourites",
  "registrations",
  "registration_participants",
  "payments",
  "payment_webhook_events",
  "communication_logs",
  "audit_logs",
] as const;

export interface MigrationFile {
  readonly version: string;
  readonly name: string;
  readonly filename: string;
  readonly absolutePath: string;
  readonly sql: string;
  readonly checksumSha256: string;
}

export interface AppliedMigrationSummary {
  readonly appliedVersions: readonly string[];
  readonly skippedVersions: readonly string[];
  readonly totalMigrationsOnDisk: number;
}

export interface SchemaBaselineVerification {
  readonly businessTableCount: number;
  readonly forceRlsTableCount: number;
  readonly missingTables: readonly string[];
  readonly tablesWithoutForceRls: readonly string[];
  readonly rolesVerified: readonly string[];
  readonly secCtrl04IndexesPresent: boolean;
  readonly appendOnlyRevocationsVerified: boolean;
  readonly d109ConstraintsVerified: boolean;
}

export interface EphemeralPgHandle {
  readonly mode: EphemeralDbMode;
  readonly executor: DbExecutor;
  execSql(sql: string): Promise<void>;
  runSqlInTransaction(sql: string, afterSql?: (tx: DbTransaction) => Promise<void>): Promise<void>;
}

const MIGRATION_FILENAME_REGEX = /^(\d{14})_([a-z0-9_]+)\.sql$/;

export function resolveInsideRepo(rawPath: string): string {
  const repoRoot = process.cwd();
  const resolved = path.resolve(repoRoot, rawPath);
  const relative = path.relative(repoRoot, resolved);
  if (relative.startsWith("..") || path.isAbsolute(relative)) {
    throw new Error(`Refusing path outside repository root: ${rawPath}`);
  }
  return resolved;
}

export function resolveInsideReports(rawPath: string): string {
  const repoRoot = process.cwd();
  const resolved = path.resolve(repoRoot, rawPath);
  const reportsRoot = path.resolve(repoRoot, "reports");
  const relative = path.relative(reportsRoot, resolved);
  if (relative.startsWith("..") || path.isAbsolute(relative)) {
    throw new Error(`Report path must reside inside reports/: ${rawPath}`);
  }
  return resolved;
}

export function writeReportFile(rawReportPath: string, payload: unknown): string {
  const resolved = resolveInsideReports(rawReportPath);
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- Path verified inside reports/ via resolveInsideReports().
  fs.mkdirSync(path.dirname(resolved), { recursive: true });
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- Path verified inside reports/ via resolveInsideReports().
  fs.writeFileSync(resolved, `${JSON.stringify(payload, null, 2)}\n`, "utf8");
  return resolved;
}

export function resolveEphemeralDbConfig(
  options: { mode?: string; databaseUrl?: string } = {},
  rawEnv: NodeJS.ProcessEnv = process.env,
): { mode: EphemeralDbMode; databaseUrl: string | null } {
  const rawMode = (options.mode ?? rawEnv.G3_DB_MODE ?? "pglite-dev").trim();
  if (rawMode !== "pglite-dev" && rawMode !== "ephemeral-pg-url") {
    throw new Error(
      `Unsupported G3_DB_MODE '${rawMode}'. Expected 'pglite-dev' or 'ephemeral-pg-url'.`,
    );
  }

  if (rawMode === "pglite-dev") {
    return { mode: "pglite-dev", databaseUrl: null };
  }

  const dbUrl = (options.databaseUrl ?? rawEnv.G3_TEST_DATABASE_URL ?? "").trim();
  if (dbUrl.length === 0) {
    throw new Error("G3_TEST_DATABASE_URL is required when G3_DB_MODE=ephemeral-pg-url.");
  }

  return { mode: "ephemeral-pg-url", databaseUrl: dbUrl };
}

export async function withEphemeralPg<T>(
  fn: (handle: EphemeralPgHandle) => Promise<T>,
  options: { mode?: string; databaseUrl?: string } = {},
): Promise<T> {
  const config = resolveEphemeralDbConfig(options);

  if (config.mode === "pglite-dev") {
    const { PGlite } = await import("@electric-sql/pglite");
    const pglite = new PGlite();
    const executor = createPgliteDbExecutor(pglite as unknown as PgliteLike);

    const handle: EphemeralPgHandle = {
      mode: "pglite-dev",
      executor,
      async execSql(sql: string): Promise<void> {
        await pglite.exec(sql);
      },
      async runSqlInTransaction(
        sql: string,
        afterSql?: (tx: DbTransaction) => Promise<void>,
      ): Promise<void> {
        await pglite.transaction(async (pgTx) => {
          await pgTx.exec(sql);
          if (afterSql) {
            const tx: DbTransaction = {
              async query<TRow extends QueryResultRow = QueryResultRow>(
                text: string,
                params?: readonly unknown[],
              ): Promise<DbQueryResult<TRow>> {
                const res = await pgTx.query<TRow>(text, params ? [...params] : undefined);
                return {
                  rows: res.rows,
                  rowCount: res.affectedRows ?? res.rows.length,
                };
              },
            };
            await afterSql(tx);
          }
        });
      },
    };

    try {
      return await fn(handle);
    } finally {
      await executor.close();
    }
  }

  const pgExecutor = createPgDbExecutor(config.databaseUrl ?? "", { max: 5 });

  const handle: EphemeralPgHandle = {
    mode: "ephemeral-pg-url",
    executor: pgExecutor,
    async execSql(sql: string): Promise<void> {
      await pgExecutor.query(sql);
    },
    async runSqlInTransaction(
      sql: string,
      afterSql?: (tx: DbTransaction) => Promise<void>,
    ): Promise<void> {
      await pgExecutor.transaction(async (tx) => {
        await tx.query(sql);
        if (afterSql) {
          await afterSql(tx);
        }
      });
    },
  };

  try {
    return await fn(handle);
  } finally {
    await pgExecutor.close();
  }
}

export function listMigrationFiles(rawDir = "supabase/migrations"): MigrationFile[] {
  const resolvedDir = resolveInsideRepo(rawDir);
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- Path verified inside repository root via resolveInsideRepo().
  if (!fs.existsSync(resolvedDir)) {
    throw new Error(`Migrations directory does not exist: ${rawDir}`);
  }

  // eslint-disable-next-line security/detect-non-literal-fs-filename -- Path verified inside repository root via resolveInsideRepo().
  const entries = fs
    .readdirSync(resolvedDir)
    .filter((entry) => entry.endsWith(".sql"))
    .sort();
  if (entries.length === 0) {
    throw new Error(`No SQL migrations found in ${rawDir}`);
  }

  return entries.map((filename) => {
    const match = MIGRATION_FILENAME_REGEX.exec(filename);
    if (!match || !match[1] || !match[2]) {
      throw new Error(
        `Invalid migration filename '${filename}'. Expected YYYYMMDDHHMMSS_<description>.sql`,
      );
    }

    const absolutePath = resolveInsideRepo(path.join(rawDir, filename));
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- Path verified inside repository root via resolveInsideRepo().
    const rawSql = fs.readFileSync(absolutePath, "utf8").replace(/\r\n/g, "\n");
    const checksumSha256 = crypto.createHash("sha256").update(rawSql, "utf8").digest("hex");

    return {
      version: match[1],
      name: match[2],
      filename,
      absolutePath,
      sql: rawSql,
      checksumSha256,
    };
  });
}

async function loadAppliedMigrationChecksums(executor: DbExecutor): Promise<Map<string, string>> {
  const existsResult = await executor.query<{ reg: string | null }>(
    "SELECT to_regclass('public.oak_schema_migrations')::text AS reg",
  );
  if (!existsResult.rows[0]?.reg) {
    return new Map<string, string>();
  }

  const rowsResult = await executor.query<{ version: string; checksum_sha256: string }>(
    "SELECT version, checksum_sha256 FROM public.oak_schema_migrations ORDER BY version",
  );
  const applied = new Map<string, string>();
  for (const row of rowsResult.rows) {
    applied.set(row.version, row.checksum_sha256);
  }
  return applied;
}

export async function applyMigrations(
  handle: EphemeralPgHandle,
  options: { migrationsDir?: string; maxCount?: number } = {},
): Promise<AppliedMigrationSummary> {
  const allMigrations = listMigrationFiles(options.migrationsDir);
  const targetMigrations =
    options.maxCount !== undefined ? allMigrations.slice(0, options.maxCount) : allMigrations;

  const appliedMap = await loadAppliedMigrationChecksums(handle.executor);
  const appliedVersions: string[] = [];
  const skippedVersions: string[] = [];

  for (const migration of targetMigrations) {
    const existingChecksum = appliedMap.get(migration.version);
    if (existingChecksum !== undefined) {
      if (existingChecksum !== migration.checksumSha256) {
        throw new Error(
          `Migration checksum mismatch for version ${migration.version} (${migration.filename}).`,
        );
      }
      skippedVersions.push(migration.version);
      continue;
    }

    await handle.runSqlInTransaction(migration.sql, async (tx) => {
      await tx.query(
        `INSERT INTO public.oak_schema_migrations (version, name, checksum_sha256)
         VALUES ($1, $2, $3)`,
        [migration.version, migration.name, migration.checksumSha256],
      );
    });
    appliedVersions.push(migration.version);
  }

  return {
    appliedVersions,
    skippedVersions,
    totalMigrationsOnDisk: allMigrations.length,
  };
}

export async function verifySchemaBaseline(
  executor: DbExecutor,
): Promise<SchemaBaselineVerification> {
  const rlsResult = await executor.query<{
    tablename: string;
    relrowsecurity: boolean;
    relforcerowsecurity: boolean;
  }>(
    `SELECT c.relname AS tablename, c.relrowsecurity, c.relforcerowsecurity
     FROM pg_class c
     JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'public'
       AND c.relkind = 'r'
       AND c.relname = ANY($1::text[])
     ORDER BY c.relname`,
    [Array.from(EXPECTED_BUSINESS_TABLES)],
  );

  const foundMap = new Map<string, { rls: boolean; forceRls: boolean }>();
  for (const row of rlsResult.rows) {
    foundMap.set(row.tablename, {
      rls: row.relrowsecurity,
      forceRls: row.relforcerowsecurity,
    });
  }

  const missingTables: string[] = [];
  const tablesWithoutForceRls: string[] = [];
  let forceRlsTableCount = 0;

  for (const table of EXPECTED_BUSINESS_TABLES) {
    const entry = foundMap.get(table);
    if (!entry) {
      missingTables.push(table);
      continue;
    }
    if (entry.rls && entry.forceRls) {
      forceRlsTableCount += 1;
    } else {
      tablesWithoutForceRls.push(table);
    }
  }

  const rolesResult = await executor.query<{
    rolname: string;
    rolsuper: boolean;
    rolbypassrls: boolean;
    rolinherit: boolean;
  }>(
    `SELECT rolname, rolsuper, rolbypassrls, rolinherit
     FROM pg_roles
     WHERE rolname = ANY($1::text[])
     ORDER BY rolname`,
    [["anon", "authenticated", "oak_app_runtime"]],
  );

  const rolesVerified: string[] = [];
  for (const role of rolesResult.rows) {
    if (role.rolsuper || role.rolbypassrls) {
      throw new Error(`Role '${role.rolname}' must NOT have SUPERUSER or BYPASSRLS.`);
    }
    if (role.rolname === "oak_app_runtime" && role.rolinherit) {
      throw new Error("Role 'oak_app_runtime' must enforce NOINHERIT.");
    }
    rolesVerified.push(role.rolname);
  }

  const indexResult = await executor.query<{ indexname: string }>(
    `SELECT indexname
     FROM pg_indexes
     WHERE schemaname = 'public'
       AND tablename = 'payments'
       AND indexname = ANY($1::text[])`,
    [["payments_payment_intent_active_uidx", "payments_active_registration_uidx"]],
  );
  const secCtrl04IndexesPresent = indexResult.rows.length === 2;

  const privResult = await executor.query<{ privilege_count: string }>(
    `SELECT COUNT(*)::text AS privilege_count
     FROM information_schema.role_table_grants
     WHERE table_schema = 'public'
       AND table_name = ANY($1::text[])
       AND privilege_type IN ('UPDATE', 'DELETE')
       AND grantee = ANY($2::text[])`,
    [
      ["consent_records", "audit_logs"],
      ["PUBLIC", "oak_app_runtime", "anon", "authenticated"],
    ],
  );
  const appendOnlyRevocationsVerified = Number(privResult.rows[0]?.privilege_count ?? "1") === 0;

  const d109ConstraintResult = await executor.query<{ conname: string }>(
    `SELECT con.conname
     FROM pg_constraint con
     JOIN pg_class rel ON rel.oid = con.conrelid
     JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
     WHERE nsp.nspname = 'public'
       AND rel.relname = ANY($1::text[])
       AND con.conname = ANY($2::text[])`,
    [
      ["athlete_profiles", "registration_participants"],
      [
        "athlete_profiles_blocked_by_d1_09_check",
        "registration_participants_blocked_by_d1_09_check",
      ],
    ],
  );
  const d109ConstraintsVerified = d109ConstraintResult.rows.length === 2;

  if (missingTables.length > 0 || tablesWithoutForceRls.length > 0) {
    throw new Error(
      `Schema verification failed: missing=[${missingTables.join(",")}] noForceRls=[${tablesWithoutForceRls.join(",")}]`,
    );
  }
  if (rolesVerified.length !== 3) {
    throw new Error(`Missing required roles: found [${rolesVerified.join(",")}].`);
  }
  if (!secCtrl04IndexesPresent) {
    throw new Error("SEC-CTRL-04 partial unique indexes missing on payments.");
  }
  if (!appendOnlyRevocationsVerified) {
    throw new Error("SEC-CTRL-11 append-only revocations missing on consent_records/audit_logs.");
  }
  if (!d109ConstraintsVerified) {
    throw new Error("SEC-CTRL-11 blocked_by_D1_09 CHECK constraints missing.");
  }

  return {
    businessTableCount: foundMap.size,
    forceRlsTableCount,
    missingTables,
    tablesWithoutForceRls,
    rolesVerified,
    secCtrl04IndexesPresent,
    appendOnlyRevocationsVerified,
    d109ConstraintsVerified,
  };
}
