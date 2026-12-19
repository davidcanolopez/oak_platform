import { Pool, type PoolConfig } from "pg";
import { getServerEnv, type RawEnvInput } from "@/shared/env";

export type QueryResultRow = Record<string, unknown>;

export interface DbQueryResult<TRow extends QueryResultRow = QueryResultRow> {
  readonly rows: readonly TRow[];
  readonly rowCount: number;
}

export interface DbQueryClient {
  query<TRow extends QueryResultRow = QueryResultRow>(
    text: string,
    params?: readonly unknown[],
  ): Promise<DbQueryResult<TRow>>;
}

export interface DbTransaction extends DbQueryClient {
  readonly __txBrand?: never;
}

export interface DbExecutor extends DbQueryClient {
  readonly driver: "pg" | "pglite";
  transaction<T>(fn: (tx: DbTransaction) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

export interface PgliteTxLike {
  query<T = Record<string, unknown>>(
    query: string,
    params?: unknown[],
  ): Promise<{ rows: T[]; affectedRows?: number }>;
}

export interface PgliteLike extends PgliteTxLike {
  transaction<T>(callback: (tx: PgliteTxLike) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

export interface PgPoolClientLike {
  query<TRow extends QueryResultRow = QueryResultRow>(
    text: string,
    values?: unknown[],
  ): Promise<{ rows: TRow[]; rowCount: number | null }>;
  release(err?: Error | boolean): void;
}

export interface PgPoolLike {
  query<TRow extends QueryResultRow = QueryResultRow>(
    text: string,
    values?: unknown[],
  ): Promise<{ rows: TRow[]; rowCount: number | null }>;
  connect(): Promise<PgPoolClientLike>;
  end(): Promise<void>;
}

export interface CreatePgDbExecutorOptions {
  readonly max?: number;
  readonly connectionTimeoutMillis?: number;
  readonly statementTimeoutMs?: number;
  readonly queryTimeoutMs?: number;
  readonly idleTimeoutMillis?: number;
  readonly poolFactory?: (config: PoolConfig) => PgPoolLike;
}

export const DEFAULT_PG_POOL_MAX = 10;
export const DEFAULT_PG_CONNECTION_TIMEOUT_MS = 5_000;
export const DEFAULT_PG_STATEMENT_TIMEOUT_MS = 30_000;
export const DEFAULT_PG_QUERY_TIMEOUT_MS = 30_000;
export const DEFAULT_PG_IDLE_TIMEOUT_MS = 10_000;

export function createPgPoolConfig(
  connectionString: string,
  options: CreatePgDbExecutorOptions = {},
): PoolConfig {
  const normalizedUrl = connectionString.trim();
  if (normalizedUrl.length === 0) {
    throw new Error("PostgreSQL connectionString must be a non-empty string.");
  }

  return {
    connectionString: normalizedUrl,
    max: options.max ?? DEFAULT_PG_POOL_MAX,
    connectionTimeoutMillis: options.connectionTimeoutMillis ?? DEFAULT_PG_CONNECTION_TIMEOUT_MS,
    statement_timeout: options.statementTimeoutMs ?? DEFAULT_PG_STATEMENT_TIMEOUT_MS,
    query_timeout: options.queryTimeoutMs ?? DEFAULT_PG_QUERY_TIMEOUT_MS,
    idleTimeoutMillis: options.idleTimeoutMillis ?? DEFAULT_PG_IDLE_TIMEOUT_MS,
  };
}

export function createPgDbExecutor(
  connectionString: string,
  options: CreatePgDbExecutorOptions = {},
): DbExecutor {
  const poolConfig = createPgPoolConfig(connectionString, options);
  const pool: PgPoolLike = options.poolFactory
    ? options.poolFactory(poolConfig)
    : (new Pool(poolConfig) as unknown as PgPoolLike);

  return {
    driver: "pg",
    async query<TRow extends QueryResultRow = QueryResultRow>(
      text: string,
      params?: readonly unknown[],
    ): Promise<DbQueryResult<TRow>> {
      const result = await pool.query<TRow>(text, params ? [...params] : undefined);
      return {
        rows: result.rows,
        rowCount: result.rowCount ?? result.rows.length,
      };
    },
    async transaction<T>(fn: (tx: DbTransaction) => Promise<T>): Promise<T> {
      const client = await pool.connect();
      let releaseError: Error | boolean | undefined;
      try {
        await client.query("BEGIN");
        const tx: DbTransaction = {
          async query<TRow extends QueryResultRow = QueryResultRow>(
            text: string,
            params?: readonly unknown[],
          ): Promise<DbQueryResult<TRow>> {
            const result = await client.query<TRow>(text, params ? [...params] : undefined);
            return {
              rows: result.rows,
              rowCount: result.rowCount ?? result.rows.length,
            };
          },
        };
        const value = await fn(tx);
        await client.query("COMMIT");
        return value;
      } catch (error) {
        try {
          await client.query("ROLLBACK");
        } catch (rollbackError) {
          releaseError =
            rollbackError instanceof Error ? rollbackError : new Error(String(rollbackError));
        }
        throw error;
      } finally {
        client.release(releaseError);
      }
    },
    async close(): Promise<void> {
      await pool.end();
    },
  };
}

function normalizePgliteResult<TRow extends QueryResultRow>(result: {
  rows: TRow[];
  affectedRows?: number;
}): DbQueryResult<TRow> {
  return {
    rows: result.rows,
    rowCount: result.affectedRows ?? result.rows.length,
  };
}

export function createPgliteDbExecutor(pglite: PgliteLike): DbExecutor {
  if (!pglite || typeof pglite.query !== "function" || typeof pglite.transaction !== "function") {
    throw new Error("A valid PGlite instance is required to create PGlite DbExecutor.");
  }

  return {
    driver: "pglite",
    async query<TRow extends QueryResultRow = QueryResultRow>(
      text: string,
      params?: readonly unknown[],
    ): Promise<DbQueryResult<TRow>> {
      const result = await pglite.query<TRow>(text, params ? [...params] : undefined);
      return normalizePgliteResult(result);
    },
    async transaction<T>(fn: (tx: DbTransaction) => Promise<T>): Promise<T> {
      return pglite.transaction(async (pgTx) => {
        const tx: DbTransaction = {
          async query<TRow extends QueryResultRow = QueryResultRow>(
            text: string,
            params?: readonly unknown[],
          ): Promise<DbQueryResult<TRow>> {
            const result = await pgTx.query<TRow>(text, params ? [...params] : undefined);
            return normalizePgliteResult(result);
          },
        };
        return fn(tx);
      });
    },
    async close(): Promise<void> {
      await pglite.close();
    },
  };
}

let cachedRuntimeDbUrl: string | null = null;
let cachedRuntimeExecutor: DbExecutor | null = null;

export function getRuntimeDbExecutor(rawEnv: RawEnvInput = process.env): DbExecutor {
  const env = getServerEnv(rawEnv);
  if (cachedRuntimeExecutor !== null && cachedRuntimeDbUrl === env.DATABASE_URL) {
    return cachedRuntimeExecutor;
  }

  cachedRuntimeDbUrl = env.DATABASE_URL;
  cachedRuntimeExecutor = createPgDbExecutor(env.DATABASE_URL);
  return cachedRuntimeExecutor;
}

export async function closeRuntimeDbExecutor(): Promise<void> {
  if (cachedRuntimeExecutor !== null) {
    const toClose = cachedRuntimeExecutor;
    cachedRuntimeExecutor = null;
    cachedRuntimeDbUrl = null;
    await toClose.close();
  }
}
