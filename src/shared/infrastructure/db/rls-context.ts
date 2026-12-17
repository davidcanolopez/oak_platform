import { getRuntimeDbExecutor, type DbExecutor, type DbTransaction } from "./pool";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type RlsActorContext =
  | {
      readonly kind: "anonymous";
    }
  | {
      readonly kind: "authenticated";
      readonly userId: string;
    };

export function normalizeValidatedUuid(value: string, fieldLabel: string): string {
  const trimmed = value.trim();
  if (!UUID_REGEX.test(trimmed)) {
    throw new Error(`Invalid UUID for ${fieldLabel}.`);
  }
  return trimmed.toLowerCase();
}

export async function withRlsContext<T>(
  actor: RlsActorContext,
  fn: (tx: DbTransaction) => Promise<T>,
  executor?: DbExecutor,
): Promise<T> {
  if (!actor || typeof actor !== "object") {
    throw new Error("RLS actor context is required.");
  }

  let localRoleStatement: string;
  let jwtRole: "anon" | "authenticated";
  let jwtSub: string | null;

  if (actor.kind === "anonymous") {
    localRoleStatement = "SET LOCAL ROLE anon";
    jwtRole = "anon";
    jwtSub = null;
  } else if (actor.kind === "authenticated") {
    localRoleStatement = "SET LOCAL ROLE authenticated";
    jwtRole = "authenticated";
    jwtSub = normalizeValidatedUuid(actor.userId, "actor.userId");
  } else {
    throw new Error("Unsupported RLS actor context kind.");
  }

  const targetExecutor = executor ?? getRuntimeDbExecutor();

  return targetExecutor.transaction(async (tx) => {
    if (targetExecutor.driver === "pglite") {
      // Ephemeral PGlite runs as superuser; drop explicitly to non-privileged oak_app_runtime first.
      await tx.query("SET LOCAL ROLE oak_app_runtime");
    }

    await tx.query(localRoleStatement);
    await tx.query(
      "SELECT set_config('request.jwt.claims', json_build_object('sub', $1::text, 'role', $2::text)::text, true)",
      [jwtSub, jwtRole],
    );

    return fn(tx);
  });
}
