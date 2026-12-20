import { afterEach, describe, expect, it, vi } from "vitest";
import { getServerEnv, isLiveStripeKey, isReservedPreProdEmail, parseEnv } from "@/shared/env";
import { getPublicEnv, parsePublicEnv } from "@/shared/public-env";
import {
  isDirectCliRun,
  loadRawEnv,
  main as runEnvCheckMain,
  parseCliArgs,
  parseDotEnvContent,
  resolveEnvFilePath,
  runCli as runEnvCheckCli,
} from "../../scripts/ops/env-check";

const baseLocalEnv = {
  APP_ENV: "local",
  DATABASE_URL: "postgresql://oak_app@127.0.0.1:5432/oak_dev",
  NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321",
  NEXT_PUBLIC_SUPABASE_ANON_KEY: "synthetic-anon-key-local",
};

const baseTestEnv = {
  APP_ENV: "test",
  DATABASE_URL: "postgresql://oak_app@127.0.0.1:5432/oak_test",
  NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321",
  NEXT_PUBLIC_SUPABASE_ANON_KEY: "synthetic-anon-key-test",
  OAK_ALLOW_DEMO_SEED: "true",
  OAK_EMAIL_FROM: "avisos@test.oak.invalid",
};

const baseDeployedEnv = {
  ...baseLocalEnv,
  NEXT_PUBLIC_APP_URL: "https://staging.oak-platform.invalid",
  SUPABASE_SERVICE_ROLE_KEY: "synthetic-service-role-key",
  STRIPE_SECRET_KEY: "synthetic-stripe-test-key",
  NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY: "synthetic-stripe-pub-key",
  STRIPE_WEBHOOK_SECRET: "synthetic-stripe-webhook-key",
  RESEND_API_KEY: "synthetic-resend-sandbox-key",
  OAK_EMAIL_FROM: "avisos@test.oak.invalid",
  SENTRY_DSN: "https://synthetic@sentry.oak.invalid/1",
};

const syntheticLiveSecretKey = ["sk", "live", "oak_guard_check"].join("_");
const syntheticLivePublishableKey = ["pk", "live", "oak_guard_check"].join("_");
const syntheticLiveRestrictedKey = ["rk", "live", "oak_guard_check"].join("_");
const syntheticTestSecretKey = ["sk", "test", "oak_guard_check"].join("_");
const syntheticTestRestrictedKey = ["rk", "test", "oak_guard_check"].join("_");
const syntheticWebhookSecret = ["whsec", "oak_guard_check"].join("_");
const syntheticResendToken = ["re", "oak_guard_check_token"].join("_");
const syntheticSupabasePat = ["sbp", "oak_guard_check_token"].join("_");
const syntheticPemPrefix = ["-----BEGIN", "PRIVATE KEY-----"].join(" ");

// Constructed dynamically so secret-scan does not flag non-RFC2606 test input literals.
const nonReservedEmail = ["avisos", ["oak", "mail", "com"].join(".")].join("@");
const nonReservedDisplayEmail = `OAK <${nonReservedEmail}>`;

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("parseEnv fail-closed validation", () => {
  it("accepts valid local and test configurations with safe defaults", () => {
    const local = parseEnv(baseLocalEnv);
    expect(local.APP_ENV).toBe("local");
    expect(local.NEXT_PUBLIC_APP_URL).toBe("http://127.0.0.1:3000");
    expect(local.OAK_ENABLE_LIVE_PAYMENTS).toBe("false");
    expect(local.OAK_ALLOW_DEMO_SEED).toBe("false");

    const localBlankOptionals = parseEnv({
      ...baseLocalEnv,
      NEXT_PUBLIC_APP_URL: "",
      SENTRY_DSN: "   ",
      STRIPE_SECRET_KEY: "",
      OAK_EMAIL_FROM: "",
    });
    expect(localBlankOptionals.NEXT_PUBLIC_APP_URL).toBe("http://127.0.0.1:3000");
    expect(localBlankOptionals.SENTRY_DSN).toBeUndefined();
    expect(localBlankOptionals.STRIPE_SECRET_KEY).toBeUndefined();
    expect(localBlankOptionals.OAK_EMAIL_FROM).toBeUndefined();

    const testEnv = parseEnv({
      ...baseTestEnv,
      G3_DB_MODE: "ephemeral-pg-url",
      G3_TEST_DATABASE_URL: "postgresql://oak_app@127.0.0.1:5432/oak_g3_ephemeral",
      PLAYWRIGHT_BASE_URL: "http://127.0.0.1:3000",
    });
    expect(testEnv.APP_ENV).toBe("test");
    expect(testEnv.NEXT_PUBLIC_APP_URL).toBe("http://127.0.0.1:3000");
    expect(testEnv.OAK_ALLOW_DEMO_SEED).toBe("true");
    expect(testEnv.OAK_ENABLE_LIVE_PAYMENTS).toBe("false");
    expect(testEnv.G3_DB_MODE).toBe("ephemeral-pg-url");
  });

  it("accepts valid preview, staging and safe production configurations", () => {
    const preview = parseEnv({
      ...baseDeployedEnv,
      APP_ENV: "preview",
      OAK_EMAIL_FROM: "OAK Preview <avisos@preview.oak.example>",
    });
    const staging = parseEnv({
      ...baseDeployedEnv,
      APP_ENV: "staging",
      OAK_EMAIL_FROM: "avisos@staging.oak.test",
    });
    const prod = getServerEnv({
      ...baseDeployedEnv,
      APP_ENV: "production",
      OAK_ALLOW_DEMO_SEED: "false",
      OAK_EMAIL_FROM: nonReservedEmail,
    });

    expect(preview.APP_ENV).toBe("preview");
    expect(staging.APP_ENV).toBe("staging");
    expect(prod.APP_ENV).toBe("production");
    expect(prod.OAK_ALLOW_DEMO_SEED).toBe("false");
  });

  it("fails closed when APP_ENV is missing or unknown", () => {
    expect(() => parseEnv()).toThrow(/APP_ENV/);
    expect(() => parseEnv({})).toThrow(/APP_ENV/);
    expect(() => parseEnv(null as unknown as Record<string, string | undefined>)).toThrow(
      /APP_ENV/,
    );
    expect(() => parseEnv({ ...baseLocalEnv, APP_ENV: "qa-unknown" })).toThrow(/APP_ENV/);
  });

  it("fails closed when mandatory local or test variables are missing or URLs are unsafe", () => {
    expect(() =>
      parseEnv({
        APP_ENV: "local",
        NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321",
        NEXT_PUBLIC_SUPABASE_ANON_KEY: "synthetic-anon-key-local",
      }),
    ).toThrow(/DATABASE_URL/);

    expect(() =>
      parseEnv({
        APP_ENV: "test",
        NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321",
        NEXT_PUBLIC_SUPABASE_ANON_KEY: "synthetic-anon-key-test",
      }),
    ).toThrow(/DATABASE_URL/);

    expect(() =>
      parseEnv({
        ...baseLocalEnv,
        NEXT_PUBLIC_APP_URL: "javascript:alert(1)",
      }),
    ).toThrow(/NEXT_PUBLIC_APP_URL/);

    expect(() =>
      parseEnv({
        ...baseTestEnv,
        G3_DB_MODE: "ephemeral-pg-url",
      }),
    ).toThrow(/G3_TEST_DATABASE_URL/);
  });

  it("fails closed when mandatory secrets are missing in preview, staging or production", () => {
    const { STRIPE_WEBHOOK_SECRET: _omitted, ...missingWebhook } = baseDeployedEnv;
    void _omitted;
    expect(() => parseEnv({ ...missingWebhook, APP_ENV: "preview" })).toThrow(
      /STRIPE_WEBHOOK_SECRET/,
    );
    expect(() => parseEnv({ ...missingWebhook, APP_ENV: "staging" })).toThrow(
      /STRIPE_WEBHOOK_SECRET/,
    );
    expect(() => parseEnv({ ...missingWebhook, APP_ENV: "production" })).toThrow(
      /STRIPE_WEBHOOK_SECRET/,
    );
  });

  it("blocks demo seed flag in production", () => {
    expect(() =>
      parseEnv({
        ...baseDeployedEnv,
        APP_ENV: "production",
        OAK_ALLOW_DEMO_SEED: "true",
      }),
    ).toThrow(/OAK_ALLOW_DEMO_SEED/);
  });

  it("rejects non-reserved email domains in OAK_EMAIL_FROM for local, test, preview and staging", () => {
    expect(isReservedPreProdEmail("not-an-email")).toBe(false);
    expect(isReservedPreProdEmail("avisos@local.oak.invalid")).toBe(true);
    expect(isReservedPreProdEmail("OAK <avisos@oak.example>")).toBe(true);
    expect(isReservedPreProdEmail("avisos@oak.test")).toBe(true);
    expect(isReservedPreProdEmail(nonReservedEmail)).toBe(false);

    for (const preProdEnv of ["local", "test", "preview", "staging"] as const) {
      expect(() =>
        parseEnv({
          ...baseDeployedEnv,
          APP_ENV: preProdEnv,
          OAK_EMAIL_FROM: nonReservedEmail,
        }),
      ).toThrow(/OAK_EMAIL_FROM/);

      expect(() =>
        parseEnv({
          ...baseDeployedEnv,
          APP_ENV: preProdEnv,
          OAK_EMAIL_FROM: nonReservedDisplayEmail,
        }),
      ).toThrow(/OAK_EMAIL_FROM/);
    }

    expect(() =>
      parseEnv({
        ...baseDeployedEnv,
        APP_ENV: "production",
        OAK_EMAIL_FROM: "invalid-email-format",
      }),
    ).toThrow(/OAK_EMAIL_FROM/);
  });

  it("fails fatally when OAK_ENABLE_LIVE_PAYMENTS=true outside production", () => {
    for (const nonProdEnv of ["local", "test", "preview", "staging"] as const) {
      expect(() =>
        parseEnv({
          ...baseDeployedEnv,
          APP_ENV: nonProdEnv,
          OAK_ENABLE_LIVE_PAYMENTS: "true",
        }),
      ).toThrow(/FATAL/);
    }
  });

  it("fails fatally when sk_live_, pk_live_ or rk_live_ is used outside authorized production", () => {
    expect(isLiveStripeKey(` ${syntheticLiveSecretKey} `)).toBe(true);
    expect(isLiveStripeKey("synthetic-stripe-test-key")).toBe(false);

    for (const nonProdEnv of ["local", "test", "preview", "staging"] as const) {
      expect(() =>
        parseEnv({
          ...baseDeployedEnv,
          APP_ENV: nonProdEnv,
          STRIPE_SECRET_KEY: syntheticLiveSecretKey,
        }),
      ).toThrow(/FATAL/);

      expect(() =>
        parseEnv({
          ...baseDeployedEnv,
          APP_ENV: nonProdEnv,
          NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY: ` ${syntheticLivePublishableKey}`,
        }),
      ).toThrow(/FATAL/);

      expect(() =>
        parseEnv({
          ...baseDeployedEnv,
          APP_ENV: nonProdEnv,
          STRIPE_WEBHOOK_SECRET: syntheticLiveRestrictedKey,
        }),
      ).toThrow(/FATAL/);
    }

    expect(() =>
      parseEnv({
        ...baseDeployedEnv,
        APP_ENV: "production",
        OAK_ENABLE_LIVE_PAYMENTS: "false",
        STRIPE_SECRET_KEY: syntheticLiveSecretKey,
      }),
    ).toThrow(/FATAL/);

    expect(() =>
      parseEnv({
        ...baseDeployedEnv,
        APP_ENV: "production",
        OAK_ENABLE_LIVE_PAYMENTS: "false",
        STRIPE_SECRET_KEY: syntheticLiveRestrictedKey,
      }),
    ).toThrow(/FATAL/);
  });

  it("permits live Stripe keys only when APP_ENV=production and OAK_ENABLE_LIVE_PAYMENTS=true", () => {
    const liveProd = parseEnv({
      ...baseDeployedEnv,
      APP_ENV: "production",
      OAK_ENABLE_LIVE_PAYMENTS: "true",
      STRIPE_SECRET_KEY: syntheticLiveSecretKey,
      NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY: syntheticLivePublishableKey,
    });

    expect(liveProd.APP_ENV).toBe("production");
    expect(liveProd.OAK_ENABLE_LIVE_PAYMENTS).toBe("true");
  });

  it("never leaks secret values in validation error messages", () => {
    const secretCanary = "canary_secret_never_echo_value";
    let capturedMessage = "";
    try {
      parseEnv({
        APP_ENV: "staging",
        DATABASE_URL: secretCanary,
        NEXT_PUBLIC_APP_URL: "not-a-url",
      });
    } catch (error) {
      capturedMessage = error instanceof Error ? error.message : String(error);
    }

    expect(capturedMessage).toContain("NEXT_PUBLIC_APP_URL");
    expect(capturedMessage).not.toContain(secretCanary);
  });
});

describe("public-env strict client boundary", () => {
  const validPublicInput = {
    NEXT_PUBLIC_APP_URL: "http://127.0.0.1:3000",
    NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321",
    NEXT_PUBLIC_SUPABASE_ANON_KEY: "synthetic-anon-key-local",
    NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY: "synthetic-stripe-pub-key",
  };

  it("returns only the four allowlisted NEXT_PUBLIC_* fields and strips server keys", () => {
    const parsed = parsePublicEnv({
      ...validPublicInput,
      DATABASE_URL: "postgresql://oak_app@127.0.0.1:5432/oak_dev",
      SUPABASE_SERVICE_ROLE_KEY: "synthetic-service-role-key",
      STRIPE_SECRET_KEY: "synthetic-stripe-test-key",
      RESEND_API_KEY: "synthetic-resend-sandbox-key",
    });

    expect(Object.keys(parsed).sort()).toEqual([
      "NEXT_PUBLIC_APP_URL",
      "NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY",
      "NEXT_PUBLIC_SUPABASE_ANON_KEY",
      "NEXT_PUBLIC_SUPABASE_URL",
    ]);
    expect(parsed.NEXT_PUBLIC_APP_URL).toBe("http://127.0.0.1:3000");

    const withoutOptionalStripe = parsePublicEnv({
      ...validPublicInput,
      NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY: "  ",
    });
    expect(withoutOptionalStripe.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY).toBeUndefined();
  });

  it("reads strictly from process.env NEXT_PUBLIC_* variables in getPublicEnv", () => {
    vi.stubEnv("NEXT_PUBLIC_APP_URL", validPublicInput.NEXT_PUBLIC_APP_URL);
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", validPublicInput.NEXT_PUBLIC_SUPABASE_URL);
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", validPublicInput.NEXT_PUBLIC_SUPABASE_ANON_KEY);
    vi.stubEnv(
      "NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY",
      validPublicInput.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY,
    );

    const env = getPublicEnv();
    expect(env).toEqual(validPublicInput);
    expect(getPublicEnv(validPublicInput)).toEqual(validPublicInput);
  });

  it("fails closed when required public variables are missing or invalid", () => {
    expect(() => parsePublicEnv(null as unknown as Record<string, string | undefined>)).toThrow(
      /NEXT_PUBLIC_APP_URL/,
    );
    expect(() =>
      parsePublicEnv({
        NEXT_PUBLIC_APP_URL: ["ftp", "invalid.oak.invalid"].join("://"),
        NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321",
      }),
    ).toThrow(/NEXT_PUBLIC_APP_URL/);
  });

  it("blocks unauthorized NEXT_PUBLIC_* keys, live Stripe keys and server secrets", () => {
    expect(() =>
      parsePublicEnv({
        ...validPublicInput,
        NEXT_PUBLIC_STRIPE_SECRET_KEY: "synthetic-leak",
      }),
    ).toThrow(/FATAL/);

    expect(() =>
      parsePublicEnv({
        ...validPublicInput,
        NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY: syntheticLivePublishableKey,
      }),
    ).toThrow(/FATAL/);

    expect(() =>
      parsePublicEnv({
        ...validPublicInput,
        NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY: syntheticLiveSecretKey,
      }),
    ).toThrow(/FATAL/);

    expect(() =>
      parsePublicEnv({
        ...validPublicInput,
        NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY: syntheticLiveRestrictedKey,
      }),
    ).toThrow(/FATAL/);

    for (const secretLeak of [
      syntheticTestSecretKey,
      syntheticTestRestrictedKey,
      syntheticWebhookSecret,
      syntheticResendToken,
      syntheticSupabasePat,
      "postgresql://oak_app@127.0.0.1:5432/oak_dev",
      syntheticPemPrefix,
    ]) {
      expect(() =>
        parsePublicEnv({
          ...validPublicInput,
          NEXT_PUBLIC_SUPABASE_ANON_KEY: secretLeak,
        }),
      ).toThrow(/FATAL/);
    }

    expect(() =>
      parsePublicEnv({
        ...validPublicInput,
        SUPABASE_SERVICE_ROLE_KEY: "synthetic-service-role-secret",
        NEXT_PUBLIC_SUPABASE_ANON_KEY: "synthetic-service-role-secret",
      }),
    ).toThrow(/FATAL/);
  });
});

describe("env-check CLI argument parsing (Node 24 --file support)", () => {
  it("parses --target and --file / --env-file in both equals and separated forms", () => {
    expect(parseCliArgs(["--target=staging"])).toEqual({
      target: "staging",
      envFile: null,
    });
    expect(parseCliArgs(["--target", "test", "--file=.env.test.example"])).toEqual({
      target: "test",
      envFile: ".env.test.example",
    });
    expect(parseCliArgs(["--target=local", "--file", ".env.local.example"])).toEqual({
      target: "local",
      envFile: ".env.local.example",
    });
    expect(parseCliArgs(["", "--target=test", "--env-file=.env.test.example"])).toEqual({
      target: "test",
      envFile: ".env.test.example",
    });
    expect(parseCliArgs(["--target=local", "--env-file", ".env.local.example"])).toEqual({
      target: "local",
      envFile: ".env.local.example",
    });
  });

  it("fails closed on missing, empty, duplicate, conflicting or unknown CLI flags", () => {
    expect(() => parseCliArgs([])).toThrow(/--target/);
    expect(() => parseCliArgs(["--target=invalid"])).toThrow(/--target/);
    expect(() => parseCliArgs(["--target"])).toThrow(/Missing value after --target/);
    expect(() => parseCliArgs(["--target=test", "--file"])).toThrow(/Missing value after --file/);
    expect(() => parseCliArgs(["--target=test", "--env-file"])).toThrow(
      /Missing value after --env-file/,
    );
    expect(() => parseCliArgs(["--target=test", "--file="])).toThrow(
      /--file path must be non-empty/,
    );
    expect(() => parseCliArgs(["--target=test", "--env-file=   "])).toThrow(
      /--env-file path must be non-empty/,
    );
    expect(() =>
      parseCliArgs(["--target=test", "--file=.env.test.example", "--env-file=.env.local.example"]),
    ).toThrow(/Specify only one of --file or --env-file/);
    expect(() =>
      parseCliArgs([
        "--target=test",
        "--env-file=.env.test.example",
        "--file",
        ".env.test.example",
      ]),
    ).toThrow(/Specify only one of --file or --env-file/);
    expect(() => parseCliArgs(["--target=test", "--unknown=1"])).toThrow(/Invalid argument/);
  });

  it("validates path confinement, dotenv parsing, entrypoint guard and main() execution", () => {
    expect(resolveEnvFilePath(".env.test.example")).toContain(".env.test.example");
    expect(() => resolveEnvFilePath("../outside.env")).toThrow(/outside repository root/);

    expect(
      parseDotEnvContent(
        [
          "# comment line",
          "",
          'export APP_ENV="test"',
          "SINGLE_QUOTED='value-one'",
          "UNQUOTED=value-two",
        ].join("\n"),
      ),
    ).toEqual({
      APP_ENV: "test",
      SINGLE_QUOTED: "value-one",
      UNQUOTED: "value-two",
    });
    expect(() => parseDotEnvContent("BROKEN_LINE")).toThrow(/Malformed line/);
    expect(() => parseDotEnvContent("bad-key=value")).toThrow(/Invalid environment variable name/);

    expect(loadRawEnv(null)).toBe(process.env);
    expect(() => loadRawEnv(".env.missing-fixture")).toThrow(/Environment file not found/);

    expect(isDirectCliRun("")).toBe(false);
    expect(isDirectCliRun("tests/unit/env.test.ts")).toBe(false);
    expect(isDirectCliRun("scripts/ops/env-check.ts")).toBe(true);

    const writeSpy = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    try {
      runEnvCheckMain(["--target=test", "--file=.env.test.example"]);
      expect(writeSpy).toHaveBeenCalledWith(
        expect.stringContaining("[ENV_CHECK] PASS target=test"),
      );

      runEnvCheckMain(["--target=local", "--file", ".env.local.example"]);
      expect(writeSpy).toHaveBeenCalledWith(
        expect.stringContaining("[ENV_CHECK] PASS target=local"),
      );
    } finally {
      writeSpy.mockRestore();
    }

    expect(() => runEnvCheckMain(["--target=staging", "--file=.env.test.example"])).toThrow(
      /mismatched APP_ENV/,
    );
    vi.stubEnv("APP_ENV", "");
    expect(() => runEnvCheckMain(["--target=staging"])).toThrow(/missing APP_ENV/);

    const stdoutSpy = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    const stderrSpy = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    const exitSpy = vi.spyOn(process, "exit").mockImplementation((() => undefined) as never);
    try {
      runEnvCheckCli(["--target=test", "--file=.env.test.example"]);
      expect(stdoutSpy).toHaveBeenCalledWith(
        expect.stringContaining("[ENV_CHECK] PASS target=test"),
      );
      runEnvCheckCli(["--target=invalid"]);
      expect(stderrSpy).toHaveBeenCalledWith(expect.stringContaining("[ENV_CHECK] FAIL"));
      expect(exitSpy).toHaveBeenCalledWith(1);
    } finally {
      stdoutSpy.mockRestore();
      stderrSpy.mockRestore();
      exitSpy.mockRestore();
    }
  });
});
