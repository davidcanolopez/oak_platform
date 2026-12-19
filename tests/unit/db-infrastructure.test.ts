import { afterEach, describe, expect, it, vi } from "vitest";
import * as dbPublicIndex from "@/shared/infrastructure/db";
import {
  closeRuntimeDbExecutor,
  createPgDbExecutor,
  createPgliteDbExecutor,
  createPgPoolConfig,
  DEFAULT_PG_CONNECTION_TIMEOUT_MS,
  DEFAULT_PG_IDLE_TIMEOUT_MS,
  DEFAULT_PG_POOL_MAX,
  DEFAULT_PG_QUERY_TIMEOUT_MS,
  DEFAULT_PG_STATEMENT_TIMEOUT_MS,
  getRuntimeDbExecutor,
  normalizeValidatedUuid,
  withRlsContext,
  type PgPoolClientLike,
  type PgPoolLike,
  type PgliteLike,
} from "@/shared/infrastructure/db";
import {
  closeAdminDbExecutor,
  getAdminDbExecutor,
  SYSTEM_BYPASS_SCOPES,
  withSystemBypassTx,
} from "@/shared/infrastructure/db/admin-client";

const VALID_ENV = {
  APP_ENV: "test",
  DATABASE_URL: "postgresql://oak_app@127.0.0.1:5432/oak_test",
  MIGRATION_DATABASE_URL: "postgresql://postgres@127.0.0.1:5432/oak_test",
  NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321",
  NEXT_PUBLIC_SUPABASE_ANON_KEY: "synthetic-anon-key",
} as const;

afterEach(async () => {
  await closeRuntimeDbExecutor();
  await closeAdminDbExecutor();
  vi.restoreAllMocks();
});

describe("P2-002 DB infrastructure ports (pool, rls-context, admin-client)", () => {
  it("confines withSystemBypassTx strictly to admin-client.ts and excludes it from db/index.ts", () => {
    expect("withSystemBypassTx" in dbPublicIndex).toBe(false);
    expect("getAdminDbExecutor" in dbPublicIndex).toBe(false);
    expect(typeof dbPublicIndex.withRlsContext).toBe("function");
    expect(typeof withSystemBypassTx).toBe("function");
  });

  it("builds bounded pg pool configuration and rejects empty connectionString fail-closed", () => {
    expect(() => createPgPoolConfig("   ")).toThrow(/non-empty string/i);

    const cfg = createPgPoolConfig("  postgresql://oak_app@127.0.0.1:5432/oak_test  ");
    expect(cfg).toEqual({
      connectionString: "postgresql://oak_app@127.0.0.1:5432/oak_test",
      max: DEFAULT_PG_POOL_MAX,
      connectionTimeoutMillis: DEFAULT_PG_CONNECTION_TIMEOUT_MS,
      statement_timeout: DEFAULT_PG_STATEMENT_TIMEOUT_MS,
      query_timeout: DEFAULT_PG_QUERY_TIMEOUT_MS,
      idleTimeoutMillis: DEFAULT_PG_IDLE_TIMEOUT_MS,
    });

    const customCfg = createPgPoolConfig("postgresql://oak_app@127.0.0.1:5432/oak_test", {
      max: 4,
      connectionTimeoutMillis: 2_000,
      statementTimeoutMs: 10_000,
      queryTimeoutMs: 12_000,
      idleTimeoutMillis: 3_000,
    });
    expect(customCfg.max).toBe(4);
    expect(customCfg.connectionTimeoutMillis).toBe(2_000);
    expect(customCfg.statement_timeout).toBe(10_000);
    expect(customCfg.query_timeout).toBe(12_000);
    expect(customCfg.idleTimeoutMillis).toBe(3_000);
  });

  it("executes pg queries and transactions with BEGIN/COMMIT/ROLLBACK and destroys dirty sockets on rollback failure (P2-002 P3-3)", async () => {
    const queries: string[] = [];
    const releaseArgs: Array<Error | boolean | undefined> = [];
    let endCount = 0;
    let rollbackFailure: unknown = null;

    const fakeClient: PgPoolClientLike = {
      async query(text) {
        queries.push(text);
        if (text === "ROLLBACK" && rollbackFailure !== null) {
          throw rollbackFailure;
        }
        if (text === "SELECT boom()") {
          throw new Error("boom");
        }
        return { rows: [{ ok: 1 }] as never[], rowCount: null };
      },
      release(err) {
        releaseArgs.push(err);
      },
    };

    const fakePool: PgPoolLike = {
      async query(text) {
        queries.push(text);
        return { rows: [{ ping: true }] as never[], rowCount: 1 };
      },
      async connect() {
        return fakeClient;
      },
      async end() {
        endCount += 1;
      },
    };

    const executor = createPgDbExecutor("postgresql://oak_app@127.0.0.1:5432/oak_test", {
      poolFactory: () => fakePool,
    });

    expect(executor.driver).toBe("pg");
    const ping = await executor.query("SELECT 1", ["a"]);
    expect(ping).toEqual({ rows: [{ ping: true }], rowCount: 1 });

    const txRes = await executor.transaction(async (tx) => tx.query("SELECT 2"));
    expect(txRes).toEqual({ rows: [{ ok: 1 }], rowCount: 1 });

    await expect(executor.transaction(async (tx) => tx.query("SELECT boom()"))).rejects.toThrow(
      "boom",
    );

    const rollbackError = new Error("socket closed during rollback");
    rollbackFailure = rollbackError;
    await expect(executor.transaction(async (tx) => tx.query("SELECT boom()"))).rejects.toThrow(
      "boom",
    );

    rollbackFailure = "non-error rollback disconnect";
    await expect(executor.transaction(async (tx) => tx.query("SELECT boom()"))).rejects.toThrow(
      "boom",
    );

    await executor.close();
    expect(releaseArgs).toHaveLength(4);
    expect(releaseArgs[0]).toBeUndefined();
    expect(releaseArgs[1]).toBeUndefined();
    expect(releaseArgs[2]).toBe(rollbackError);
    expect(releaseArgs[3]).toBeInstanceOf(Error);
    expect((releaseArgs[3] as Error).message).toBe("non-error rollback disconnect");
    expect(endCount).toBe(1);
    expect(queries).toContain("BEGIN");
    expect(queries).toContain("COMMIT");
    expect(queries).toContain("ROLLBACK");
  });

  it("caches runtime and admin pg executors by URL and fails closed when env vars are invalid or absent", async () => {
    expect(() => getRuntimeDbExecutor({})).toThrow(/Invalid or missing environment configuration/i);
    expect(() =>
      getAdminDbExecutor({
        APP_ENV: "test",
        DATABASE_URL: VALID_ENV.DATABASE_URL,
        NEXT_PUBLIC_SUPABASE_URL: VALID_ENV.NEXT_PUBLIC_SUPABASE_URL,
        NEXT_PUBLIC_SUPABASE_ANON_KEY: VALID_ENV.NEXT_PUBLIC_SUPABASE_ANON_KEY,
      }),
    ).toThrow(/MIGRATION_DATABASE_URL is required/i);

    const runtime1 = getRuntimeDbExecutor(VALID_ENV);
    const runtime2 = getRuntimeDbExecutor(VALID_ENV);
    expect(runtime1).toBe(runtime2);
    expect(runtime1.driver).toBe("pg");

    const admin1 = getAdminDbExecutor(VALID_ENV);
    const admin2 = getAdminDbExecutor(VALID_ENV);
    expect(admin1).toBe(admin2);
    expect(admin1.driver).toBe("pg");
  });

  it("executes PGlite queries/transactions and fails closed on invalid PGlite handle", async () => {
    expect(() => createPgliteDbExecutor(null as unknown as PgliteLike)).toThrow(/valid PGlite/i);

    let closed = false;
    const calls: Array<{ query: string; params: unknown[] | undefined }> = [];
    const fakePglite: PgliteLike = {
      async query<T = Record<string, unknown>>(query: string, params?: unknown[]) {
        calls.push({ query, params });
        if (query.startsWith("INSERT")) {
          return { rows: [] as T[], affectedRows: 1 };
        }
        return { rows: [{ id: 1 }] as T[] };
      },
      async transaction(callback) {
        return callback({
          async query<T = Record<string, unknown>>(query: string, params?: unknown[]) {
            calls.push({ query, params });
            return { rows: [{ id: 2 }] as T[] };
          },
        });
      },
      async close() {
        closed = true;
      },
    };

    const executor = createPgliteDbExecutor(fakePglite);
    expect(executor.driver).toBe("pglite");

    const inserted = await executor.query("INSERT INTO tmp_test (id) VALUES ($1)", [1]);
    expect(inserted).toEqual({ rows: [], rowCount: 1 });

    const directNoParams = await executor.query<{ id: number }>("SELECT id FROM tmp_test");
    expect(directNoParams).toEqual({ rows: [{ id: 1 }], rowCount: 1 });

    const selected = await executor.transaction(async (tx) =>
      tx.query<{ id: number }>("SELECT id FROM tmp_test WHERE id = $1", [2]),
    );
    expect(selected).toEqual({ rows: [{ id: 2 }], rowCount: 1 });

    await executor.close();
    expect(closed).toBe(true);
    expect(calls).toHaveLength(3);
  });

  it("enforces fail-closed validation and exact SQL session context in withRlsContext", async () => {
    expect(() => normalizeValidatedUuid("not-a-uuid", "actor.userId")).toThrow(/Invalid UUID/i);
    expect(normalizeValidatedUuid("  AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA  ", "actor.userId")).toBe(
      "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    );

    const recordedQueries: Array<{ sql: string; params: readonly unknown[] | undefined }> = [];
    const mockExecutor: dbPublicIndex.DbExecutor = {
      driver: "pglite",
      async query() {
        return { rows: [], rowCount: 0 };
      },
      async transaction(fn) {
        return fn({
          async query(text, params) {
            recordedQueries.push({ sql: text, params });
            return { rows: [], rowCount: 0 };
          },
        });
      },
      async close() {},
    };

    await withRlsContext({ kind: "anonymous" }, async () => "ok", mockExecutor);
    expect(recordedQueries.slice(0, 3)).toEqual([
      { sql: "SET LOCAL ROLE oak_app_runtime", params: undefined },
      { sql: "SET LOCAL ROLE anon", params: undefined },
      {
        sql: "SELECT set_config('request.jwt.claims', json_build_object('sub', $1::text, 'role', $2::text)::text, true)",
        params: [null, "anon"],
      },
    ]);

    recordedQueries.length = 0;
    const pgMockExecutor: dbPublicIndex.DbExecutor = {
      ...mockExecutor,
      driver: "pg",
    };

    await withRlsContext(
      { kind: "authenticated", userId: "BBBBBBBB-BBBB-4BBB-8BBB-BBBBBBBBBBBB" },
      async () => "ok",
      pgMockExecutor,
    );
    expect(recordedQueries).toEqual([
      { sql: "SET LOCAL ROLE authenticated", params: undefined },
      {
        sql: "SELECT set_config('request.jwt.claims', json_build_object('sub', $1::text, 'role', $2::text)::text, true)",
        params: ["bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", "authenticated"],
      },
    ]);

    await expect(
      withRlsContext(
        null as unknown as dbPublicIndex.RlsActorContext,
        async () => "ok",
        pgMockExecutor,
      ),
    ).rejects.toThrow(/required/i);

    await expect(
      withRlsContext(
        { kind: "invalid" } as unknown as dbPublicIndex.RlsActorContext,
        async () => "ok",
        pgMockExecutor,
      ),
    ).rejects.toThrow(/Unsupported RLS actor context/i);

    await expect(
      withRlsContext({ kind: "authenticated", userId: "bad-id" }, async () => "ok", pgMockExecutor),
    ).rejects.toThrow(/Invalid UUID/i);
  });

  it("enforces scope, correlationId and non-empty reason in withSystemBypassTx", async () => {
    const recorded: Array<{ sql: string; params: readonly unknown[] | undefined }> = [];
    const mockExecutor: dbPublicIndex.DbExecutor = {
      driver: "pglite",
      async query() {
        return { rows: [], rowCount: 0 };
      },
      async transaction(fn) {
        return fn({
          async query(text, params) {
            recorded.push({ sql: text, params });
            return { rows: [], rowCount: 0 };
          },
        });
      },
      async close() {},
    };

    for (const scope of SYSTEM_BYPASS_SCOPES) {
      await withSystemBypassTx(
        {
          scope,
          correlationId: "CCCCCCCC-CCCC-4CCC-8CCC-CCCCCCCCCCCC",
          reason: "Verified operational run",
        },
        async () => true,
        mockExecutor,
      );
    }

    expect(recorded[0]).toEqual({
      sql: "SELECT set_config('request.jwt.claims', json_build_object('role', 'service_role', 'scope', $1::text, 'correlation_id', $2::text)::text, true)",
      params: ["SYSTEM_WEBHOOK", "cccccccc-cccc-4ccc-8ccc-cccccccccccc"],
    });

    await expect(withSystemBypassTx(null as never, async () => true, mockExecutor)).rejects.toThrow(
      /required/i,
    );

    await expect(
      withSystemBypassTx(
        {
          scope: "UNSAFE_SCOPE" as never,
          correlationId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
          reason: "test",
        },
        async () => true,
        mockExecutor,
      ),
    ).rejects.toThrow(/Unsupported system bypass scope/i);

    await expect(
      withSystemBypassTx(
        {
          scope: "ADMIN_SUPPORT",
          correlationId: "not-uuid",
          reason: "test",
        },
        async () => true,
        mockExecutor,
      ),
    ).rejects.toThrow(/Invalid UUID/i);

    await expect(
      withSystemBypassTx(
        {
          scope: "ADMIN_SUPPORT",
          correlationId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
          reason: "   ",
        },
        async () => true,
        mockExecutor,
      ),
    ).rejects.toThrow(/non-empty/i);
  });
});
