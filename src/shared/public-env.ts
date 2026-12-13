import { z } from "zod";

export const PUBLIC_ENV_KEYS = [
  "NEXT_PUBLIC_APP_URL",
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_ANON_KEY",
  "NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY",
] as const;

const PUBLIC_ENV_KEY_SET = new Set<string>(PUBLIC_ENV_KEYS);

const SERVER_SECRET_KEYS = [
  "DATABASE_URL",
  "MIGRATION_DATABASE_URL",
  "SUPABASE_SERVICE_ROLE_KEY",
  "STRIPE_SECRET_KEY",
  "STRIPE_WEBHOOK_SECRET",
  "RESEND_API_KEY",
  "SENTRY_AUTH_TOKEN",
] as const;

const SERVER_SECRET_KEY_SET = new Set<string>(SERVER_SECRET_KEYS);
const LIVE_STRIPE_KEY_PREFIXES = ["sk_live_", "pk_live_", "rk_live_"] as const;

const SERVER_SECRET_PATTERNS = [
  /^(?:sk|rk)_test_/i,
  /^whsec_/i,
  /^re_[A-Za-z0-9_-]{8,}/,
  /^sbp_[A-Za-z0-9_-]{8,}/,
  /^postgres(?:ql)?:\/\//i,
] as const;

function isPemPrivateKey(value: string): boolean {
  return value.startsWith("-----BEGIN ") && value.includes("PRIVATE KEY-----");
}

const nonEmptyString = z.string().trim().min(1);
const urlString = z.url({ protocol: /^https?$/ });

function emptyToUndefined(value: unknown): unknown {
  if (typeof value === "string" && value.trim().length === 0) {
    return undefined;
  }
  return value;
}

export const publicEnvSchema = z.strictObject({
  NEXT_PUBLIC_APP_URL: urlString,
  NEXT_PUBLIC_SUPABASE_URL: urlString,
  NEXT_PUBLIC_SUPABASE_ANON_KEY: nonEmptyString,
  NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY: z.preprocess(emptyToUndefined, nonEmptyString.optional()),
});

export type PublicOakEnv = z.infer<typeof publicEnvSchema>;
export type RawPublicEnvInput = Record<string, string | undefined>;

function assertNoSecretsInPublicEnv(rawEnv: RawPublicEnvInput): void {
  const serverSecretValues = new Set<string>();
  for (const [key, value] of Object.entries(rawEnv)) {
    if (SERVER_SECRET_KEY_SET.has(key) && typeof value === "string") {
      const trimmed = value.trim();
      if (trimmed.length > 0) {
        serverSecretValues.add(trimmed);
      }
    }
  }

  for (const [key, value] of Object.entries(rawEnv)) {
    if (!key.startsWith("NEXT_PUBLIC_")) {
      continue;
    }

    if (!PUBLIC_ENV_KEY_SET.has(key)) {
      throw new Error(`FATAL: Unauthorized NEXT_PUBLIC_* variable detected: ${key}.`);
    }

    if (typeof value !== "string") {
      continue;
    }

    const trimmed = value.trim();
    if (trimmed.length === 0) {
      continue;
    }

    if (LIVE_STRIPE_KEY_PREFIXES.some((prefix) => trimmed.startsWith(prefix))) {
      throw new Error(
        "FATAL: Live Stripe keys (sk_live_/pk_live_/rk_live_) are forbidden in public client configuration.",
      );
    }

    if (
      isPemPrivateKey(trimmed) ||
      SERVER_SECRET_PATTERNS.some((pattern) => pattern.test(trimmed))
    ) {
      throw new Error(
        `FATAL: Server-only secret pattern detected in public client variable ${key}.`,
      );
    }

    if (serverSecretValues.has(trimmed)) {
      throw new Error(`FATAL: Server-only secret value cannot be exposed via ${key}.`);
    }
  }
}

export function parsePublicEnv(rawEnv: RawPublicEnvInput): PublicOakEnv {
  if (!rawEnv || typeof rawEnv !== "object") {
    throw new Error(
      "Invalid or missing public environment configuration for fields: NEXT_PUBLIC_APP_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY, NEXT_PUBLIC_SUPABASE_URL",
    );
  }

  assertNoSecretsInPublicEnv(rawEnv);

  const result = publicEnvSchema.safeParse({
    NEXT_PUBLIC_APP_URL: rawEnv.NEXT_PUBLIC_APP_URL,
    NEXT_PUBLIC_SUPABASE_URL: rawEnv.NEXT_PUBLIC_SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: rawEnv.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY: rawEnv.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY,
  });

  if (!result.success) {
    const invalidFields = Array.from(
      new Set(result.error.issues.map((issue) => issue.path.join("."))),
    ).sort();
    throw new Error(
      `Invalid or missing public environment configuration for fields: ${invalidFields.join(", ")}`,
    );
  }

  return result.data;
}

export function getPublicEnv(rawEnv?: RawPublicEnvInput): PublicOakEnv {
  const source: RawPublicEnvInput = rawEnv ?? {
    NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL,
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY: process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY,
  };

  return parsePublicEnv(source);
}
