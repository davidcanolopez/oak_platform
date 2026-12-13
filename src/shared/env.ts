import { z } from "zod";

export const APP_ENVS = ["local", "test", "preview", "staging", "production"] as const;
export type AppEnv = (typeof APP_ENVS)[number];

export const PRE_PROD_EMAIL_SUFFIXES = [".invalid", ".example", ".test"] as const;
export const LIVE_STRIPE_KEY_PREFIXES = ["sk_live_", "pk_live_", "rk_live_"] as const;

const booleanFlagSchema = z.enum(["true", "false"]);
const nonEmptyString = z.string().trim().min(1);
const urlString = z.url({ protocol: /^https?$/ });

function emptyToUndefined(value: unknown): unknown {
  if (typeof value === "string" && value.trim().length === 0) {
    return undefined;
  }
  return value;
}

function optionalSchema<T extends z.ZodTypeAny>(schema: T) {
  return z.preprocess(emptyToUndefined, schema.optional());
}

function extractEmailAddress(rawValue: string): string {
  const trimmed = rawValue.trim();
  const bracketMatch = /^[^<>]+<\s*([^<>]+?)\s*>$/.exec(trimmed);
  return bracketMatch?.[1]?.trim() ?? trimmed;
}

function isValidEmailFormat(rawValue: string): boolean {
  const address = extractEmailAddress(rawValue);
  return z.email().safeParse(address).success;
}

export function isReservedPreProdEmail(rawValue: string): boolean {
  const address = extractEmailAddress(rawValue).toLowerCase();
  const atIndex = address.lastIndexOf("@");
  if (atIndex === -1) {
    return false;
  }
  const domain = address.slice(atIndex + 1);
  return PRE_PROD_EMAIL_SUFFIXES.some((suffix) => domain.endsWith(suffix));
}

const validEmailString = nonEmptyString.refine(isValidEmailFormat, {
  message: "Must be a valid email address.",
});

const preProdEmailString = validEmailString.refine(isReservedPreProdEmail, {
  message:
    "Pre-production OAK_EMAIL_FROM must use a reserved RFC 2606 domain (.invalid, .example, .test).",
});

const commonOptionalFields = {
  MIGRATION_DATABASE_URL: optionalSchema(nonEmptyString),
  G3_DB_MODE: optionalSchema(z.enum(["pglite-dev", "ephemeral-pg-url"])),
  G3_TEST_DATABASE_URL: optionalSchema(nonEmptyString),
  SENTRY_AUTH_TOKEN: optionalSchema(nonEmptyString),
  DAST_TARGET_URL: optionalSchema(urlString),
  PLAYWRIGHT_BASE_URL: optionalSchema(urlString),
};

const nonProdSandboxFields = {
  NEXT_PUBLIC_APP_URL: z.preprocess(
    emptyToUndefined,
    urlString.optional().default("http://127.0.0.1:3000"),
  ),
  DATABASE_URL: nonEmptyString,
  NEXT_PUBLIC_SUPABASE_URL: urlString,
  NEXT_PUBLIC_SUPABASE_ANON_KEY: nonEmptyString,
  SUPABASE_SERVICE_ROLE_KEY: optionalSchema(nonEmptyString),
  STRIPE_SECRET_KEY: optionalSchema(nonEmptyString),
  NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY: optionalSchema(nonEmptyString),
  STRIPE_WEBHOOK_SECRET: optionalSchema(nonEmptyString),
  OAK_ENABLE_LIVE_PAYMENTS: z.preprocess(
    emptyToUndefined,
    booleanFlagSchema.optional().default("false"),
  ),
  OAK_ALLOW_DEMO_SEED: z.preprocess(
    emptyToUndefined,
    booleanFlagSchema.optional().default("false"),
  ),
  RESEND_API_KEY: optionalSchema(nonEmptyString),
  OAK_EMAIL_FROM: optionalSchema(preProdEmailString),
  SENTRY_DSN: optionalSchema(urlString),
  ...commonOptionalFields,
};

const localEnvSchema = z.object({
  APP_ENV: z.literal("local"),
  ...nonProdSandboxFields,
});

const testEnvSchema = z.object({
  APP_ENV: z.literal("test"),
  ...nonProdSandboxFields,
});

const deployedRequiredBase = {
  NEXT_PUBLIC_APP_URL: urlString,
  DATABASE_URL: nonEmptyString,
  NEXT_PUBLIC_SUPABASE_URL: urlString,
  NEXT_PUBLIC_SUPABASE_ANON_KEY: nonEmptyString,
  SUPABASE_SERVICE_ROLE_KEY: nonEmptyString,
  STRIPE_SECRET_KEY: nonEmptyString,
  NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY: nonEmptyString,
  STRIPE_WEBHOOK_SECRET: nonEmptyString,
  OAK_ENABLE_LIVE_PAYMENTS: z.preprocess(
    emptyToUndefined,
    booleanFlagSchema.optional().default("false"),
  ),
  RESEND_API_KEY: nonEmptyString,
  SENTRY_DSN: urlString,
  ...commonOptionalFields,
};

const previewEnvSchema = z.object({
  APP_ENV: z.literal("preview"),
  OAK_ALLOW_DEMO_SEED: z.preprocess(
    emptyToUndefined,
    booleanFlagSchema.optional().default("false"),
  ),
  OAK_EMAIL_FROM: preProdEmailString,
  ...deployedRequiredBase,
});

const stagingEnvSchema = z.object({
  APP_ENV: z.literal("staging"),
  OAK_ALLOW_DEMO_SEED: z.preprocess(
    emptyToUndefined,
    booleanFlagSchema.optional().default("false"),
  ),
  OAK_EMAIL_FROM: preProdEmailString,
  ...deployedRequiredBase,
});

const productionEnvSchema = z.object({
  APP_ENV: z.literal("production"),
  OAK_ALLOW_DEMO_SEED: z.preprocess(
    emptyToUndefined,
    z.literal("false").optional().default("false"),
  ),
  OAK_EMAIL_FROM: validEmailString,
  ...deployedRequiredBase,
});

export const oakEnvSchema = z
  .discriminatedUnion("APP_ENV", [
    localEnvSchema,
    testEnvSchema,
    previewEnvSchema,
    stagingEnvSchema,
    productionEnvSchema,
  ])
  .superRefine((env, ctx) => {
    if (env.G3_DB_MODE === "ephemeral-pg-url" && !env.G3_TEST_DATABASE_URL) {
      ctx.addIssue({
        code: "custom",
        path: ["G3_TEST_DATABASE_URL"],
        message: "G3_TEST_DATABASE_URL is required when G3_DB_MODE=ephemeral-pg-url.",
      });
    }
  });

export type OakEnv = z.infer<typeof oakEnvSchema>;
export type RawEnvInput = Record<string, string | undefined>;

export function isLiveStripeKey(value: string): boolean {
  const normalized = value.trim();
  return LIVE_STRIPE_KEY_PREFIXES.some((prefix) => normalized.startsWith(prefix));
}

function assertNoAccidentalLivePayments(rawEnv: RawEnvInput): void {
  const appEnv = rawEnv.APP_ENV;
  const livePaymentsFlag = rawEnv.OAK_ENABLE_LIVE_PAYMENTS?.trim();
  const stripeSecret = rawEnv.STRIPE_SECRET_KEY ?? "";
  const stripePublishable = rawEnv.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY ?? "";
  const stripeWebhook = rawEnv.STRIPE_WEBHOOK_SECRET ?? "";
  const isAuthorizedLiveProduction = appEnv === "production" && livePaymentsFlag === "true";

  if (livePaymentsFlag === "true" && appEnv !== "production") {
    throw new Error(
      "FATAL: OAK_ENABLE_LIVE_PAYMENTS=true is forbidden outside APP_ENV=production.",
    );
  }

  if (
    !isAuthorizedLiveProduction &&
    (isLiveStripeKey(stripeSecret) ||
      isLiveStripeKey(stripePublishable) ||
      isLiveStripeKey(stripeWebhook))
  ) {
    throw new Error(
      "FATAL: Live Stripe keys (sk_live_/pk_live_/rk_live_) are forbidden unless APP_ENV=production and OAK_ENABLE_LIVE_PAYMENTS=true.",
    );
  }
}

export function parseEnv(rawEnv: RawEnvInput = process.env): OakEnv {
  if (!rawEnv || typeof rawEnv !== "object") {
    throw new Error("Invalid or missing environment configuration for fields: APP_ENV");
  }

  assertNoAccidentalLivePayments(rawEnv);

  const result = oakEnvSchema.safeParse(rawEnv);
  if (!result.success) {
    const invalidFields = Array.from(
      new Set(result.error.issues.map((issue) => issue.path.join(".") || "APP_ENV")),
    ).sort();
    throw new Error(
      `Invalid or missing environment configuration for fields: ${invalidFields.join(", ")}`,
    );
  }

  return result.data;
}

export function getServerEnv(rawEnv: RawEnvInput = process.env): OakEnv {
  return parseEnv(rawEnv);
}
