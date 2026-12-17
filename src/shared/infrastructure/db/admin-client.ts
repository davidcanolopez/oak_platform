import { getServerEnv, type RawEnvInput } from "@/shared/env";
import { createPgDbExecutor, type DbExecutor, type DbTransaction } from "./pool";
import { normalizeValidatedUuid } from "./rls-context";

export const SYSTEM_BYPASS_SCOPES = [
  "SYSTEM_WEBHOOK",
  "SYSTEM_COMPENSATION",
  "ADMIN_SUPPORT",
  "MIGRATION_OR_SEED",
] as const;

export type SystemBypassScope = (typeof SYSTEM_BYPASS_SCOPES)[number];

export interface SystemBypassContext {
  readonly scope: SystemBypassScope;
  readonly correlationId: string;
  readonly reason: string;
}

let cachedAdminDbUrl: string | null = null;
let cachedAdminExecutor: DbExecutor | null = null;

function isAllowedSystemBypassScope(scope: string): scope is SystemBypassScope {
  return (SYSTEM_BYPASS_SCOPES as readonly string[]).includes(scope);
}

export function getAdminDbExecutor(rawEnv: RawEnvInput = process.env): DbExecutor {
  const env = getServerEnv(rawEnv);
  const adminDbUrl = env.MIGRATION_DATABASE_URL?.trim();
  if (!adminDbUrl) {
    throw new Error(
      "MIGRATION_DATABASE_URL is required for privileged system bypass DB execution.",
    );
  }

  if (cachedAdminExecutor !== null && cachedAdminDbUrl === adminDbUrl) {
    return cachedAdminExecutor;
  }

  cachedAdminDbUrl = adminDbUrl;
  cachedAdminExecutor = createPgDbExecutor(adminDbUrl);
  return cachedAdminExecutor;
}

export async function closeAdminDbExecutor(): Promise<void> {
  if (cachedAdminExecutor !== null) {
    const toClose = cachedAdminExecutor;
    cachedAdminExecutor = null;
    cachedAdminDbUrl = null;
    await toClose.close();
  }
}

export async function withSystemBypassTx<T>(
  context: SystemBypassContext,
  fn: (tx: DbTransaction) => Promise<T>,
  executor?: DbExecutor,
): Promise<T> {
  if (!context || typeof context !== "object") {
    throw new Error("System bypass context is required.");
  }
  if (!isAllowedSystemBypassScope(context.scope)) {
    throw new Error("Unsupported system bypass scope.");
  }

  const correlationId = normalizeValidatedUuid(context.correlationId, "context.correlationId");
  const reason = context.reason.trim();
  if (reason.length === 0) {
    throw new Error("System bypass reason must be non-empty.");
  }

  const targetExecutor = executor ?? getAdminDbExecutor();

  return targetExecutor.transaction(async (tx) => {
    await tx.query(
      "SELECT set_config('request.jwt.claims', json_build_object('role', 'service_role', 'scope', $1::text, 'correlation_id', $2::text)::text, true)",
      [context.scope, correlationId],
    );

    return fn(tx);
  });
}
