import type { ErrorEvent } from "@sentry/nextjs";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  assertAuditMetadataSafe,
  beforeSendSentryEvent,
  beforeSendSentryTransaction,
  CIRCULAR_REF_MARKER,
  CORRELATION_ID_ALIAS_HEADER,
  CORRELATION_ID_HEADER,
  createSentryInitOptions,
  createStructuredLogEntry,
  detectSensitiveStringIssues,
  emitStructuredLog,
  FORBIDDEN_AUDIT_METADATA_KEYS,
  generateCorrelationId,
  initializeSentryRuntime,
  inspectAuditMetadataViolations,
  isAllowedSyntheticEmail,
  isValidCorrelationId,
  MAX_DEPTH_MARKER,
  PiiViolationError,
  REDACTED_EMAIL,
  REDACTED_POSTGRES_URL,
  REDACTED_SECRET,
  REDACTED_VALUE,
  resolveAppEnvLabel,
  resolveCorrelationId,
  resolveSentryRuntimeConfig,
  sanitizeRequestHeaders,
  scrubAuditMetadata,
  scrubString,
  scrubUnknown,
  type SentryTransactionEvent,
} from "@/modules/audit-observability";

const mockSentryInit = vi.fn();
const mockCaptureRequestError = vi.fn();

vi.mock("@sentry/nextjs", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@sentry/nextjs")>();
  return {
    ...actual,
    init: (...args: unknown[]) => mockSentryInit(...args),
    captureRequestError: (...args: unknown[]) => mockCaptureRequestError(...args),
  };
});

// Constructed dynamically so secret-scan does not flag test literals.
const nonReservedEmail = ["corredor", ["oak", "mail", "com"].join(".")].join("@");
const nonReservedExampleCom = ["runner", ["example", "com"].join(".")].join("@");
const syntheticLiveStripe = ["sk", "live", "oak_unit_obs_01"].join("_");
const syntheticTestStripe = ["sk", "test", "oak_unit_obs_01"].join("_");
const syntheticWebhook = ["whsec", "oak_unit_obs_01"].join("_");
const syntheticResend = ["re", "oak_unit_obs_secret_01"].join("_");
const syntheticSupabasePat = ["sbp", "oak_unit_obs_pat_01"].join("_");
const syntheticSentryToken = ["sntrys", "oak_unit_obs_token_01"].join("_");
const syntheticJwt = [
  ["eyJ", "hbGciOiJIUzI1NiJ9"].join(""),
  ["eyJ", "zdWIiOiJhdGhsZXRlIn0"].join(""),
  "c2lnbmF0dXJlX3VuaXQ",
].join(".");
const syntheticPem = [
  ["-----BEGIN", "PRIVATE KEY-----"].join(" "),
  "SYNTHETIC_KEY_BODY",
  ["-----END", "PRIVATE KEY-----"].join(" "),
].join("\n");
const syntheticPostgresUrl = [
  ["postgres", "ql://"].join(""),
  "oak_app:synthet1cSecret@",
  ["db", "oak", "invalid:5432/oak"].join("."),
].join("");
const syntheticDni = ["1234", "5678", "Z"].join("");
const syntheticNie = ["X", "1234567", "L"].join("");

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  mockSentryInit.mockReset();
  mockCaptureRequestError.mockReset();
});

describe("SEC-CTRL-07 deep recursive PII & secret scrubber", () => {
  it("contains all 23 forbidden metadataSafe keys from oak-events.v1.json", () => {
    expect(FORBIDDEN_AUDIT_METADATA_KEYS).toHaveLength(23);
    for (const requiredAlias of [
      "email",
      "fullName",
      "full_name",
      "phone",
      "birthDate",
      "birth_date",
      "emergencyContact",
      "emergency_contact",
      "documentNumber",
      "document_number",
      "password",
      "password_hash",
      "invited_email",
      "invitation_token",
      "access_token",
      "refresh_token",
      "stripeSignature",
      "stripe_signature",
      "token",
      "dni",
      "athleteEmail",
      "participantEmail",
      "participantName",
    ]) {
      expect(FORBIDDEN_AUDIT_METADATA_KEYS).toContain(requiredAlias);
    }
  });

  it("blocks every one of the 23 forbidden keys in nested objects and arrays without echoing PII", () => {
    for (const forbiddenKey of FORBIDDEN_AUDIT_METADATA_KEYS) {
      const secretSample = `sensitive-${forbiddenKey}-${nonReservedEmail}`;
      const nestedPayload = {
        safeOperation: "REGISTRATION_CREATED",
        nested: {
          items: [Object.fromEntries([[forbiddenKey, secretSample]])],
        },
      };

      expect(() => assertAuditMetadataSafe(nestedPayload)).toThrow(PiiViolationError);

      try {
        assertAuditMetadataSafe(nestedPayload);
      } catch (error) {
        expect(error).toBeInstanceOf(PiiViolationError);
        const piiErr = error as PiiViolationError;
        expect(piiErr.code).toBe("PII_VIOLATION");
        expect(piiErr.message).not.toContain(secretSample);
        expect(piiErr.message).not.toContain(nonReservedEmail);
        expect(piiErr.violations.some((v) => v.includes(forbiddenKey))).toBe(true);
      }
    }

    const caseAliasPayload = {
      nested: {
        DNI: syntheticDni,
        Athlete_Email: nonReservedEmail,
      },
    };
    expect(() => assertAuditMetadataSafe(caseAliasPayload)).toThrow(PiiViolationError);
  });

  it("removes all 23 forbidden keys recursively and handles circular references and shared nodes", () => {
    const sharedSafeNode = { modality: "21K Trail", status: "ACTIVE" };
    const cyclicNode: Record<string, unknown> = {
      safeLabel: "cycle-check",
      participantEmail: nonReservedEmail,
    };
    cyclicNode.self = cyclicNode;

    const all23Nested = Object.fromEntries(
      FORBIDDEN_AUDIT_METADATA_KEYS.map((key, idx) => [
        key,
        `secret-${String(idx)}-${nonReservedEmail}`,
      ]),
    );

    const dirtyInput = {
      lookupType: "registration_code",
      firstShared: sharedSafeNode,
      secondShared: sharedSafeNode,
      nested: {
        ...all23Nested,
        arrayItem: [{ emergency_contact: "910000000", okCount: 4 }],
        cyclicNode,
        mapValue: new Map<string, unknown>([
          ["dni", syntheticDni],
          ["safeCode", "OAK-2026"],
        ]),
        setValue: new Set([nonReservedEmail, "runner@oak.invalid"]),
      },
    };

    const scrubbed = scrubAuditMetadata(dirtyInput);
    const serialized = JSON.stringify(scrubbed);
    const serializedLower = serialized.toLowerCase();

    for (const key of FORBIDDEN_AUDIT_METADATA_KEYS) {
      expect(serializedLower).not.toContain(`"${key.toLowerCase()}"`);
    }

    expect(serialized).not.toContain(nonReservedEmail);
    expect(serialized).not.toContain(syntheticDni);
    expect(serialized).toContain(CIRCULAR_REF_MARKER);
    expect(serialized).toContain("runner@oak.invalid");
    expect(scrubbed.lookupType).toBe("registration_code");
    expect(scrubbed.firstShared).toEqual(sharedSafeNode);
    expect(scrubbed.secondShared).toEqual(sharedSafeNode);
  });

  it("redacts non-reserved emails, secrets, Bearer tokens, JWTs, Postgres URLs and DNI/NIE while preserving synthetic domains and UUIDs", () => {
    expect(isAllowedSyntheticEmail("atleta@oak.invalid")).toBe(true);
    expect(isAllowedSyntheticEmail("atleta@sub.oak.example")).toBe(true);
    expect(isAllowedSyntheticEmail("atleta@oak.test")).toBe(true);
    expect(isAllowedSyntheticEmail(nonReservedEmail)).toBe(false);
    expect(isAllowedSyntheticEmail(nonReservedExampleCom)).toBe(false);
    expect(isAllowedSyntheticEmail("no-at-symbol")).toBe(false);

    const uuidV4 = "a0000000-0000-4000-8000-000000000201";
    const sampleText = [
      `uuid=${uuidV4}`,
      `duration=12345678ms`,
      `safe=runner@oak.invalid`,
      `safe2=org@oak.example`,
      `safe3=qa@oak.test`,
      `bad=${nonReservedEmail}`,
      `bad2=${nonReservedExampleCom}`,
      `stripe=${syntheticLiveStripe}`,
      `stripeTest=${syntheticTestStripe}`,
      `wh=${syntheticWebhook}`,
      `resend=${syntheticResend}`,
      `pat=${syntheticSupabasePat}`,
      `sentry=${syntheticSentryToken}`,
      `auth=Bearer ${syntheticJwt}`,
      `jwt=${syntheticJwt}`,
      `db=${syntheticPostgresUrl}`,
      `dni=${syntheticDni}`,
      `nie=${syntheticNie}`,
      `url=https://oak.invalid/reset?token=secret123&email=${nonReservedEmail}`,
      syntheticPem,
    ].join(" | ");

    const cleaned = scrubString(sampleText);

    expect(cleaned).toContain(uuidV4);
    expect(cleaned).toContain("12345678ms");
    expect(cleaned).toContain("runner@oak.invalid");
    expect(cleaned).toContain("org@oak.example");
    expect(cleaned).toContain("qa@oak.test");
    expect(cleaned).toContain(REDACTED_EMAIL);
    expect(cleaned).toContain(REDACTED_SECRET);
    expect(cleaned).toContain(REDACTED_POSTGRES_URL);
    expect(cleaned).toContain(REDACTED_VALUE);

    for (const secret of [
      nonReservedEmail,
      nonReservedExampleCom,
      syntheticLiveStripe,
      syntheticTestStripe,
      syntheticWebhook,
      syntheticResend,
      syntheticSupabasePat,
      syntheticSentryToken,
      syntheticJwt,
      syntheticPostgresUrl,
      syntheticDni,
      syntheticNie,
      "secret123",
      "SYNTHETIC_KEY_BODY",
    ]) {
      expect(cleaned).not.toContain(secret);
    }

    expect(scrubString("")).toBe("");
    expect(detectSensitiveStringIssues("")).toEqual([]);
    expect(detectSensitiveStringIssues("safe=runner@oak.invalid")).toEqual([]);
    expect(detectSensitiveStringIssues(`bad=${nonReservedEmail}`)).toContain("non_reserved_email");
  });

  it("handles edge types, max depth, prototype pollution keys and non-object inputs safely", () => {
    const validDate = new Date("2026-12-13T10:00:00Z");
    const invalidDate = new Date("invalid-date");
    const err = Object.assign(new Error(`Failed for ${nonReservedEmail}`), {
      dni: syntheticDni,
      code: "E_SAFE",
    });
    class CustomPayload {
      readonly safeField = "custom-ok";
      readonly dni = syntheticDni;
    }
    const objWithProto = JSON.parse('{"__proto__":{"polluted":true},"safe":"ok"}') as Record<
      string,
      unknown
    >;

    const scrubbed = scrubUnknown({
      num: 42,
      bool: true,
      big: BigInt(99),
      fn: () => "ignored",
      sym: Symbol("ignored"),
      date: validDate,
      badDate: invalidDate,
      regex: /oak/i,
      url: new URL(`https://oak.invalid/cb?token=secret999`),
      error: err,
      custom: new CustomPayload(),
      protoPayload: objWithProto,
    }) as Record<string, unknown>;

    expect(scrubbed.num).toBe(42);
    expect(scrubbed.bool).toBe(true);
    expect(scrubbed.big).toBe("99");
    expect(scrubbed.fn).toBeUndefined();
    expect(scrubbed.sym).toBeUndefined();
    expect(scrubbed.date).toBe("2026-12-13T10:00:00.000Z");
    expect(scrubbed.badDate).toBeNull();
    expect(scrubbed.regex).toBe("/oak/i");
    expect(String(scrubbed.url)).not.toContain("secret999");
    expect((scrubbed.error as Record<string, unknown>).message).not.toContain(nonReservedEmail);
    expect((scrubbed.error as Record<string, unknown>).code).toBe("E_SAFE");
    expect((scrubbed.error as Record<string, unknown>).dni).toBeUndefined();
    expect(scrubbed.custom).toEqual({ safeField: "custom-ok" });
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();

    const deep = { a: { b: { c: "too-deep" } } };
    expect(scrubUnknown(deep, { maxDepth: 2 })).toEqual({ a: { b: MAX_DEPTH_MARKER } });

    expect(scrubAuditMetadata(null)).toEqual({});
    expect(scrubAuditMetadata(["not-an-object"])).toEqual({});
    expect(scrubAuditMetadata(validDate)).toEqual({});
    expect(inspectAuditMetadataViolations("not-an-object")).toEqual([
      "invalid_metadata_object:metadataSafe",
    ]);

    const cleanResult = assertAuditMetadataSafe({
      lookupType: "registration_code",
      safeEmail: "runner@oak.invalid",
      when: validDate,
      pattern: /safe/i,
      count: 3,
      emptyNote: null,
      link: new URL("https://oak.invalid/events/trail-madrid"),
      tags: ["trail", "madrid"],
      tagSet: new Set(["trail", "madrid"]),
      tagMap: new Map<string, unknown>([["region", "Madrid"]]),
    });
    expect(cleanResult.lookupType).toBe("registration_code");

    expect(() =>
      assertAuditMetadataSafe({
        unsafeUrl: new URL(`https://oak.invalid/cb?token=${syntheticJwt}`),
      }),
    ).toThrow(PiiViolationError);

    expect(() =>
      assertAuditMetadataSafe({
        unsafeSet: new Set([nonReservedEmail]),
      }),
    ).toThrow(PiiViolationError);

    expect(() =>
      assertAuditMetadataSafe({
        unsafeMap: new Map<string, unknown>([["safeKey", syntheticLiveStripe]]),
      }),
    ).toThrow(PiiViolationError);

    expect(() =>
      assertAuditMetadataSafe({
        unsafeDniText: `doc=${syntheticDni}`,
      }),
    ).toThrow(PiiViolationError);

    expect(() =>
      assertAuditMetadataSafe({
        unsafeQueryText: "https://oak.invalid/reset?secret=mysecret123",
      }),
    ).toThrow(PiiViolationError);

    expect(() =>
      assertAuditMetadataSafe({
        failure: new Error(`Auth failed for ${nonReservedEmail}`),
      }),
    ).toThrow(PiiViolationError);

    expect(() =>
      assertAuditMetadataSafe({
        failureWithCause: new Error("outer", { cause: new Error(syntheticLiveStripe) }),
      }),
    ).toThrow(PiiViolationError);

    expect(() => assertAuditMetadataSafe(Object.fromEntries([[nonReservedEmail, "ok"]]))).toThrow(
      PiiViolationError,
    );

    const scrubbedObjectKey = scrubAuditMetadata(
      Object.fromEntries([
        [nonReservedEmail, "dropped-context"],
        [syntheticLiveStripe, "secret-key-name"],
        ["safeCount", 1],
      ]),
    );
    expect(JSON.stringify(scrubbedObjectKey)).not.toContain(nonReservedEmail);
    expect(JSON.stringify(scrubbedObjectKey)).not.toContain(syntheticLiveStripe);
    expect(scrubbedObjectKey.safeCount).toBe(1);

    const circularCheck: Record<string, unknown> = {};
    circularCheck.self = circularCheck;
    expect(() => assertAuditMetadataSafe(circularCheck)).toThrow(PiiViolationError);

    let veryDeep: Record<string, unknown> = { leaf: "ok" };
    for (let i = 0; i < 25; i += 1) {
      veryDeep = { child: veryDeep };
    }
    expect(() => assertAuditMetadataSafe(veryDeep)).toThrow(PiiViolationError);
  });
});

describe("Structured JSON logger & correlationId helpers", () => {
  it("validates, normalizes and generates UUID v4 correlation IDs safely", () => {
    const validUpper = "A0000000-0000-4000-8000-000000000201";
    expect(isValidCorrelationId(validUpper)).toBe(true);
    expect(isValidCorrelationId("a0000000-0000-1000-8000-000000000201")).toBe(false);
    expect(isValidCorrelationId(null)).toBe(false);

    const generated = generateCorrelationId();
    expect(isValidCorrelationId(generated)).toBe(true);

    expect(resolveCorrelationId(validUpper)).toBe(validUpper.toLowerCase());
    expect(resolveCorrelationId("malformed\r\nheader")).not.toBe("malformed\r\nheader");
    expect(isValidCorrelationId(resolveCorrelationId("malformed"))).toBe(true);

    const headersPrimary = new Headers({ [CORRELATION_ID_HEADER]: validUpper });
    expect(resolveCorrelationId(headersPrimary)).toBe(validUpper.toLowerCase());

    const headersAlias = new Headers({ [CORRELATION_ID_ALIAS_HEADER]: validUpper });
    expect(resolveCorrelationId(headersAlias)).toBe(validUpper.toLowerCase());

    expect(
      resolveCorrelationId({
        "X-Oak-Correlation-Id": [validUpper],
      }),
    ).toBe(validUpper.toLowerCase());

    expect(
      isValidCorrelationId(
        resolveCorrelationId({
          "x-other-header": "ignored",
          "x-oak-correlation-id": [],
        }),
      ),
    ).toBe(true);
  });

  it("resolves appEnv label cleanly and emits scrubbed JSON logs to stdout", () => {
    expect(resolveAppEnvLabel({ APP_ENV: "staging" })).toBe("staging");
    expect(resolveAppEnvLabel({ NODE_ENV: "test" })).toBe("test");
    expect(resolveAppEnvLabel({ NODE_ENV: "production" })).toBe("production");
    expect(resolveAppEnvLabel({})).toBe("local");

    const stdoutSpy = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    const entry = emitStructuredLog({
      level: "warn",
      event: `webhook.signature.invalid email=${nonReservedEmail}`,
      correlationId: "a0000000-0000-4000-8000-000000000201",
      appEnv: "staging",
      metadataSafe: {
        provider: "stripe",
        stripeSignature: "t=1,v1=deadbeef",
        nested: {
          dni: syntheticDni,
          authorization: `Bearer ${syntheticJwt}`,
          status: "REJECTED",
        },
      },
    });

    expect(stdoutSpy).toHaveBeenCalledTimes(1);
    const written = String(stdoutSpy.mock.calls[0]?.[0] ?? "");
    const parsed = JSON.parse(written.trim()) as Record<string, unknown>;

    expect(parsed.timestampUtc).toBe(entry.timestampUtc);
    expect(parsed.level).toBe("warn");
    expect(parsed.correlationId).toBe("a0000000-0000-4000-8000-000000000201");
    expect(parsed.appEnv).toBe("staging");
    expect(written).not.toContain(nonReservedEmail);
    expect(written).not.toContain(syntheticDni);
    expect(written).not.toContain(syntheticJwt);
    expect(written).not.toContain("stripeSignature");
    expect((parsed.metadataSafe as Record<string, unknown>).provider).toBe("stripe");

    const fallbackEntry = createStructuredLogEntry({
      event: "system.tick",
      timestampUtc: "not-a-date",
    });
    expect(Number.isNaN(Date.parse(fallbackEntry.timestampUtc))).toBe(false);
    expect(fallbackEntry.level).toBe("info");
  });
});

describe("Sentry sanitizers, sampling config and instrumentation", () => {
  it("applies controlled sampling and stays disabled in local/test or when SENTRY_DSN is missing", () => {
    expect(resolveSentryRuntimeConfig({ APP_ENV: "local" })).toEqual({
      enabled: false,
      dsn: undefined,
      environment: "local",
      tracesSampleRate: 0,
      sendDefaultPii: false,
    });

    expect(
      resolveSentryRuntimeConfig({
        APP_ENV: "local",
        SENTRY_DSN: "https://synthetic@sentry.oak.invalid/1",
      }).enabled,
    ).toBe(false);

    expect(
      resolveSentryRuntimeConfig({
        APP_ENV: "test",
        SENTRY_DSN: "https://synthetic@sentry.oak.invalid/1",
      }).enabled,
    ).toBe(false);

    expect(resolveSentryRuntimeConfig({ APP_ENV: "production" })).toEqual({
      enabled: false,
      dsn: undefined,
      environment: "production",
      tracesSampleRate: 0,
      sendDefaultPii: false,
    });

    const stagingOpts = createSentryInitOptions({
      APP_ENV: "staging",
      SENTRY_DSN: "https://synthetic@sentry.oak.invalid/1",
    });
    expect(stagingOpts.enabled).toBe(true);
    expect(stagingOpts.tracesSampleRate).toBe(1.0);
    expect(stagingOpts.sendDefaultPii).toBe(false);

    const prodOpts = createSentryInitOptions({
      APP_ENV: "production",
      SENTRY_DSN: "https://synthetic@sentry.oak.invalid/1",
    });
    expect(prodOpts.enabled).toBe(true);
    expect(prodOpts.tracesSampleRate).toBe(0.1);
    expect(prodOpts.sendDefaultPii).toBe(false);

    const disabledInit = vi.fn();
    expect(initializeSentryRuntime(disabledInit, { APP_ENV: "local" })).toBe(false);
    expect(disabledInit).not.toHaveBeenCalled();

    const workingInit = vi.fn();
    expect(
      initializeSentryRuntime(workingInit, {
        APP_ENV: "staging",
        SENTRY_DSN: "https://synthetic@sentry.oak.invalid/1",
      }),
    ).toBe(true);
    expect(workingInit).toHaveBeenCalledTimes(1);

    const throwingInit = vi.fn(() => {
      throw new Error("Sentry init failed");
    });
    expect(
      initializeSentryRuntime(throwingInit, {
        APP_ENV: "production",
        SENTRY_DSN: "https://synthetic@sentry.oak.invalid/1",
      }),
    ).toBe(false);
  });

  it("strips sensitive headers, body, cookies, user PII, emails, names, documents and tokens in beforeSend & beforeSendTransaction", () => {
    const dirtyHeaders = sanitizeRequestHeaders({
      authorization: `Bearer ${syntheticJwt}`,
      cookie: "sb-access=secret-cookie",
      "Stripe-Signature": "t=1,v1=sig",
      "x-api-key": syntheticResend,
      [CORRELATION_ID_HEADER]: "a0000000-0000-4000-8000-000000000201",
      accept: ["application/json", `email=${nonReservedEmail}`],
      ignored: undefined,
    });

    expect(dirtyHeaders.authorization).toBeUndefined();
    expect(dirtyHeaders.cookie).toBeUndefined();
    expect(dirtyHeaders["Stripe-Signature"]).toBeUndefined();
    expect(dirtyHeaders["x-api-key"]).toBeUndefined();
    expect(dirtyHeaders["x-oak-correlation-id"]).toBe("a0000000-0000-4000-8000-000000000201");
    expect(JSON.stringify(dirtyHeaders)).not.toContain(nonReservedEmail);

    const errorEvent: ErrorEvent = {
      type: undefined,
      message: `Checkout failed for ${nonReservedEmail} token=${syntheticLiveStripe}`,
      request: {
        url: `https://staging.oak.invalid/api/pay?access_token=${syntheticJwt}&email=${nonReservedEmail}`,
        query_string: { token: syntheticJwt, modality: "10k" },
        headers: {
          authorization: `Bearer ${syntheticJwt}`,
          cookie: "session=secret-cookie",
          "stripe-signature": "t=10,v1=deadbeef",
          [CORRELATION_ID_HEADER]: "a0000000-0000-4000-8000-000000000201",
        },
        cookies: { sid: "secret-cookie" },
        data: { fullName: "Nombre Real", dni: syntheticDni, password: "pw" },
        env: { REMOTE_ADDR: "198.51.100.1" },
      },
      user: {
        id: "20000000-0000-4000-8000-000000000008",
        email: nonReservedEmail,
        username: "atleta_real",
        ip_address: "198.51.100.1",
      },
      exception: {
        values: [
          {
            type: "PaymentError",
            value: `Error DB ${syntheticPostgresUrl} DNI ${syntheticDni}`,
          },
        ],
      },
      breadcrumbs: [
        {
          message: `User ${nonReservedEmail}`,
          data: {
            participantName: "Nombre Participante",
            athleteEmail: nonReservedEmail,
            step: "checkout",
          },
        },
      ],
      tags: {
        correlationId: "a0000000-0000-4000-8000-000000000201",
        dni: syntheticDni,
      },
      extra: {
        emergency_contact: "600123123",
        safeCount: 3,
      },
      contexts: {
        trace: {
          trace_id: "1234567890abcdef1234567890abcdef",
          span_id: "1234567890abcdef",
        },
      },
    };

    const scrubbedError = beforeSendSentryEvent(errorEvent);
    expect(scrubbedError).not.toBeNull();
    expect(scrubbedError?.request?.data).toBeUndefined();
    expect(scrubbedError?.request?.cookies).toBeUndefined();
    expect(scrubbedError?.request?.env).toBeUndefined();
    expect(scrubbedError?.request?.headers?.authorization).toBeUndefined();
    expect(scrubbedError?.request?.headers?.cookie).toBeUndefined();
    expect(scrubbedError?.request?.headers?.["stripe-signature"]).toBeUndefined();
    expect(scrubbedError?.request?.headers?.["x-oak-correlation-id"]).toBe(
      "a0000000-0000-4000-8000-000000000201",
    );
    expect(scrubbedError?.user).toEqual({ id: "20000000-0000-4000-8000-000000000008" });

    const errorWithPiiUserId = beforeSendSentryEvent({
      type: undefined,
      user: { id: nonReservedEmail },
    });
    expect(errorWithPiiUserId?.user).toBeUndefined();

    expect(sanitizeRequestHeaders(undefined)).toEqual({});
    const errorWithMinimalRequest = beforeSendSentryEvent({
      type: undefined,
      request: {
        method: "GET",
        headers: undefined,
        url: `https://staging.oak.invalid/api/test?athleteEmail=${encodeURIComponent(nonReservedEmail)}&modality=10k`,
        query_string: "token=secret123&modality=10k&note=" + encodeURIComponent(nonReservedEmail),
      },
      user: { email: nonReservedEmail },
      logentry: undefined,
    });
    expect(errorWithMinimalRequest?.user).toBeUndefined();
    expect(errorWithMinimalRequest?.request?.headers).toEqual({});
    expect(errorWithMinimalRequest?.request?.url).toBe(
      `https://staging.oak.invalid/api/test?athleteEmail=${REDACTED_VALUE}&modality=10k`,
    );
    expect(errorWithMinimalRequest?.request?.query_string).toBe(
      `token=${REDACTED_VALUE}&modality=10k&note=${REDACTED_EMAIL}`,
    );

    const errorWithTupleQuery = beforeSendSentryEvent({
      type: undefined,
      request: {
        url: "https://staging.oak.invalid/api/events",
        query_string: [
          ["token", "secret123"],
          ["modality", "21k"],
          [nonReservedEmail, "val"],
        ] as unknown as Record<string, string>,
      },
    });
    expect(errorWithTupleQuery?.request?.query_string).toEqual([
      ["token", REDACTED_VALUE],
      ["modality", "21k"],
      [REDACTED_EMAIL, "val"],
    ]);
    expect(JSON.stringify(errorWithTupleQuery)).not.toContain("secret123");
    expect(JSON.stringify(errorWithTupleQuery)).not.toContain(nonReservedEmail);

    const errorWithStringQueryEdge = beforeSendSentryEvent({
      type: undefined,
      request: {
        query_string: "?token=abc&dni&&%ZZ",
      },
    });
    expect(errorWithStringQueryEdge?.request?.query_string).toBe(
      `?token=${REDACTED_VALUE}&${REDACTED_VALUE}&&%ZZ`,
    );

    const errorWithEmptyQuery = beforeSendSentryEvent({
      type: undefined,
      request: {
        query_string: "",
      },
    });
    expect(errorWithEmptyQuery?.request?.query_string).toBe("");

    const errorWithNumericUserId = beforeSendSentryEvent({
      type: undefined,
      user: { id: 42 },
    });
    expect(errorWithNumericUserId?.user).toEqual({ id: "42" });

    const txEvent: SentryTransactionEvent = {
      type: "transaction",
      transaction: `/api/events?token=${syntheticJwt}`,
      request: {
        headers: {
          authorization: `Bearer ${syntheticJwt}`,
          cookie: "session=abc",
          "stripe-signature": "t=1,v1=sig",
        },
        data: { participantEmail: nonReservedEmail },
      },
      spans: [
        {
          span_id: "sp1",
          trace_id: "tr1",
          start_timestamp: 1,
          status: "ok",
          description: `SELECT * FROM registrations WHERE db=${syntheticPostgresUrl}`,
          data: {
            "db.url": syntheticPostgresUrl,
            email: nonReservedEmail,
            safeKey: "ok",
          },
        },
      ],
      extra: {
        athleteEmail: nonReservedEmail,
        latencyMs: 18,
      },
    };

    const scrubbedTx = beforeSendSentryTransaction(txEvent);
    expect(scrubbedTx).not.toBeNull();

    const combinedSerialized = JSON.stringify({ scrubbedError, scrubbedTx });
    for (const secret of [
      nonReservedEmail,
      syntheticLiveStripe,
      syntheticJwt,
      syntheticDni,
      syntheticPostgresUrl,
      "secret-cookie",
      "deadbeef",
      "Nombre Real",
      "Nombre Participante",
      "atleta_real",
      "198.51.100.1",
      "600123123",
    ]) {
      expect(combinedSerialized).not.toContain(secret);
    }
  });

  it("wires Next.js instrumentation register() and onRequestError() without failing when disabled", async () => {
    const instrumentation = await import("@/instrumentation");

    vi.stubEnv("APP_ENV", "local");
    vi.stubEnv("SENTRY_DSN", "");
    await instrumentation.register();
    expect(mockSentryInit).not.toHaveBeenCalled();

    instrumentation.onRequestError(
      new Error("ignored"),
      { path: "/api/health", method: "GET", headers: {} },
      { routerKind: "App Router", routePath: "/api/health", routeType: "route" },
    );
    expect(mockCaptureRequestError).not.toHaveBeenCalled();

    vi.stubEnv("APP_ENV", "staging");
    vi.stubEnv("SENTRY_DSN", "https://synthetic@sentry.oak.invalid/1");

    vi.stubEnv("NEXT_RUNTIME", "nodejs");
    await instrumentation.register();
    expect(mockSentryInit).toHaveBeenCalledTimes(1);

    vi.stubEnv("NEXT_RUNTIME", "edge");
    await instrumentation.register();
    expect(mockSentryInit).toHaveBeenCalledTimes(2);

    instrumentation.onRequestError(
      new Error("boom"),
      {
        path: "/api/health",
        method: "GET",
        headers: {
          authorization: `Bearer ${syntheticJwt}`,
          cookie: "session=abc",
          "stripe-signature": "t=1,v1=sig",
          [CORRELATION_ID_HEADER]: "a0000000-0000-4000-8000-000000000201",
        },
      },
      { routerKind: "App Router", routePath: "/api/health", routeType: "route" },
    );

    expect(mockCaptureRequestError).toHaveBeenCalledTimes(1);
    const passedRequest = mockCaptureRequestError.mock.calls[0]?.[1] as {
      headers: Record<string, string | string[]>;
    };
    expect(passedRequest.headers.authorization).toBeUndefined();
    expect(passedRequest.headers.cookie).toBeUndefined();
    expect(passedRequest.headers["stripe-signature"]).toBeUndefined();
    expect(passedRequest.headers["x-oak-correlation-id"]).toBe(
      "a0000000-0000-4000-8000-000000000201",
    );

    mockCaptureRequestError.mockImplementationOnce(() => {
      throw new Error("network down");
    });
    expect(() =>
      instrumentation.onRequestError(
        new Error("boom"),
        { path: "/api/health", method: "GET", headers: {} },
        { routerKind: "App Router", routePath: "/api/health", routeType: "route" },
      ),
    ).not.toThrow();
  }, 15000);
});

describe("DEF-P4-011-01 Stripe refund ID exemption (hardened Option A)", () => {
  // Dynamically constructed so scripts/security/secret-scan.mjs never sees long re_* literals.
  const stripeRefund14 = ["re", "1234567890abcd"].join("_");
  const stripeRefund17 = ["re", "3P411TtlBranchB01"].join("_");
  const stripeRefund24 = ["re", "3P411TtlBranchB012345678"].join("_");
  const stripeRefund28 = ["re", "3P411TtlBranchB0123456789012"].join("_");
  const stripeRefund7 = ["re", "1234567"].join("_");
  const stripeRefund13 = ["re", "1234567890abc"].join("_");
  const stripeRefund29 = ["re", "3P411TtlBranchB01234567890123"].join("_");
  const resendStyleUnderscore = ["re", "12345678", "AbCdEfGhIjKlMnOpQrStUvWx"].join("_");
  const resendStyleDash = ["re", "3P411Ttl-BranchB01"].join("_");
  const shortUnderscoreRefund = ["re", "p411", "ttl", "b", "01"].join("_");

  it("AC-01: symmetrically preserves strict Stripe refund IDs for exact keys in plain/null-proto objects, Maps, logs and Sentry", () => {
    const nullProtoPayload = Object.create(null) as Record<string, unknown>;
    nullProtoPayload.provider_refund_id = stripeRefund14;

    const payload: Record<string, unknown> = {
      providerRefundId: stripeRefund17,
      provider_refund_id: stripeRefund24,
      nested: {
        providerRefundId: stripeRefund28,
        nullProto: nullProtoPayload,
        refundMap: new Map<string, unknown>([
          ["providerRefundId", stripeRefund17],
          ["provider_refund_id", stripeRefund24],
        ]),
      },
      nullableRefund: {
        providerRefundId: null,
      },
    };

    expect(inspectAuditMetadataViolations(payload)).toEqual([]);
    expect(assertAuditMetadataSafe(payload)).toEqual({
      providerRefundId: stripeRefund17,
      provider_refund_id: stripeRefund24,
      nested: {
        providerRefundId: stripeRefund28,
        nullProto: { provider_refund_id: stripeRefund14 },
        refundMap: {
          providerRefundId: stripeRefund17,
          provider_refund_id: stripeRefund24,
        },
      },
      nullableRefund: {
        providerRefundId: null,
      },
    });

    for (const redactAllTelemetryKeys of [false, true]) {
      const scrubbed = scrubAuditMetadata(payload, { redactAllTelemetryKeys });
      expect(scrubbed.providerRefundId).toBe(stripeRefund17);
      expect(scrubbed.provider_refund_id).toBe(stripeRefund24);
      const nested = scrubbed.nested as Record<string, unknown>;
      expect(nested.providerRefundId).toBe(stripeRefund28);
      expect((nested.nullProto as Record<string, unknown>).provider_refund_id).toBe(stripeRefund14);
      expect(nested.refundMap).toEqual({
        providerRefundId: stripeRefund17,
        provider_refund_id: stripeRefund24,
      });
    }

    const lines: string[] = [];
    const logEntry = emitStructuredLog(
      {
        level: "info",
        event: "payment.refund.recorded",
        metadataSafe: {
          providerRefundId: stripeRefund17,
          provider_refund_id: stripeRefund24,
        },
      },
      (line) => lines.push(line),
    );
    expect(logEntry.metadataSafe).toEqual({
      providerRefundId: stripeRefund17,
      provider_refund_id: stripeRefund24,
    });
    expect(lines[0]).toContain(stripeRefund17);
    expect(lines[0]).toContain(stripeRefund24);

    const sentryEvent = beforeSendSentryEvent({
      type: undefined,
      extra: {
        providerRefundId: stripeRefund17,
        provider_refund_id: stripeRefund24,
      },
      tags: {
        providerRefundId: stripeRefund17,
      },
    });
    expect(sentryEvent?.extra).toEqual({
      providerRefundId: stripeRefund17,
      provider_refund_id: stripeRefund24,
    });
    expect(sentryEvent?.tags).toEqual({
      providerRefundId: stripeRefund17,
    });
  });

  it("AC-02.1: blocks and redacts underscores or hyphens after re_ even under exact refund keys", () => {
    const invalidTokens = [
      syntheticResend,
      resendStyleUnderscore,
      resendStyleDash,
      shortUnderscoreRefund,
    ];

    for (const key of ["providerRefundId", "provider_refund_id"] as const) {
      for (const badValue of invalidTokens) {
        const candidate = Object.fromEntries([[key, badValue]]);
        const violations = inspectAuditMetadataViolations(candidate);
        expect(violations.some((v) => v.startsWith("resend_api_key:"))).toBe(true);
        expect(() => assertAuditMetadataSafe(candidate)).toThrow(PiiViolationError);

        const scrubbed = scrubAuditMetadata(candidate, { redactAllTelemetryKeys: false });
        expect(Reflect.get(scrubbed, key)).toBe(REDACTED_SECRET);
        expect(JSON.stringify(scrubbed)).not.toContain(badValue);
      }
    }
  });

  it("AC-02.2: blocks and redacts out-of-range lengths, extra text, Arrays, Sets, URLs, Errors and class instances", () => {
    class RefundRecord {
      readonly providerRefundId = stripeRefund17;
    }

    const errorWithProp = Object.assign(new Error(stripeRefund17), {
      name: stripeRefund17,
      providerRefundId: stripeRefund17,
      cause: new Error(stripeRefund24),
    });

    const cases: Array<{ label: string; payload: Record<string, unknown>; leak: string }> = [
      { label: "len 7", payload: { providerRefundId: stripeRefund7 }, leak: stripeRefund7 },
      { label: "len 13", payload: { providerRefundId: stripeRefund13 }, leak: stripeRefund13 },
      { label: "len 29", payload: { providerRefundId: stripeRefund29 }, leak: stripeRefund29 },
      {
        label: "extra prefix",
        payload: { providerRefundId: `ref=${stripeRefund17}` },
        leak: stripeRefund17,
      },
      {
        label: "array value",
        payload: { providerRefundId: [stripeRefund17] },
        leak: stripeRefund17,
      },
      {
        label: "set value",
        payload: { providerRefundId: new Set([stripeRefund17]) },
        leak: stripeRefund17,
      },
      {
        label: "url value",
        payload: { providerRefundId: new URL(`https://oak.invalid/refunds/${stripeRefund17}`) },
        leak: stripeRefund17,
      },
      {
        label: "error name/message/cause/ownProp",
        payload: { providerRefundId: errorWithProp },
        leak: stripeRefund17,
      },
      {
        label: "class instance",
        payload: { refund: new RefundRecord() },
        leak: stripeRefund17,
      },
    ];

    for (const testCase of cases) {
      const violations = inspectAuditMetadataViolations(testCase.payload);
      expect(violations.length, testCase.label).toBeGreaterThan(0);
      expect(
        violations.some((v) => v.startsWith("resend_api_key:")),
        testCase.label,
      ).toBe(true);
      expect(() => assertAuditMetadataSafe(testCase.payload), testCase.label).toThrow(
        PiiViolationError,
      );

      for (const redactAllTelemetryKeys of [false, true]) {
        const scrubbed = scrubAuditMetadata(testCase.payload, { redactAllTelemetryKeys });
        const serialized = JSON.stringify(scrubbed);
        expect(serialized, testCase.label).not.toContain(testCase.leak);
        expect(serialized, testCase.label).toContain(REDACTED_SECRET);
      }
    }
  });

  it("AC-02.3: still runs every other secret and PII rule on exact refund keys", () => {
    const cases: Array<{ value: string; expectedIssue: string; forbiddenSubstr: string }> = [
      {
        value: syntheticLiveStripe,
        expectedIssue: "stripe_key",
        forbiddenSubstr: syntheticLiveStripe,
      },
      {
        value: syntheticWebhook,
        expectedIssue: "stripe_webhook_secret",
        forbiddenSubstr: syntheticWebhook,
      },
      {
        value: nonReservedEmail,
        expectedIssue: "non_reserved_email",
        forbiddenSubstr: nonReservedEmail,
      },
      { value: syntheticDni, expectedIssue: "dni_or_nie_pattern", forbiddenSubstr: syntheticDni },
      { value: syntheticNie, expectedIssue: "dni_or_nie_pattern", forbiddenSubstr: syntheticNie },
      {
        value: `https://oak.invalid/cb?token=${syntheticJwt}`,
        expectedIssue: "sensitive_query_param",
        forbiddenSubstr: syntheticJwt,
      },
      {
        value: syntheticJwt,
        expectedIssue: "jwt_token",
        forbiddenSubstr: syntheticJwt,
      },
      {
        value: `${stripeRefund17} ${nonReservedEmail}`,
        expectedIssue: "non_reserved_email",
        forbiddenSubstr: stripeRefund17,
      },
    ];

    for (const testCase of cases) {
      const payload = { providerRefundId: testCase.value };
      const violations = inspectAuditMetadataViolations(payload);
      expect(violations.some((v) => v.startsWith(`${testCase.expectedIssue}:`))).toBe(true);
      expect(() => assertAuditMetadataSafe(payload)).toThrow(PiiViolationError);

      const scrubbed = scrubAuditMetadata(payload, { redactAllTelemetryKeys: false });
      expect(String(scrubbed.providerRefundId)).not.toContain(testCase.forbiddenSubstr);
    }

    const combinedPayload = { providerRefundId: `${stripeRefund17} ${nonReservedEmail}` };
    const combinedViolations = inspectAuditMetadataViolations(combinedPayload);
    expect(combinedViolations.some((v) => v.startsWith("resend_api_key:"))).toBe(true);
    expect(combinedViolations.some((v) => v.startsWith("non_reserved_email:"))).toBe(true);
    expect(scrubAuditMetadata(combinedPayload).providerRefundId).toBe(
      `${REDACTED_SECRET} ${REDACTED_EMAIL}`,
    );
  });

  it("AC-02.4: blocks and redacts non-allowlisted keys, casing variants, hyphenated keys and non-string Map keys", () => {
    for (const key of [
      "otherKey",
      "note",
      "PROVIDER_REFUND_ID",
      "provider-refund-id",
      "providerrefundid",
      "ProviderRefundId",
    ]) {
      const payload = Object.fromEntries([[key, stripeRefund17]]);
      const violations = inspectAuditMetadataViolations(payload);
      expect(violations.some((v) => v.startsWith("resend_api_key:"))).toBe(true);
      expect(() => assertAuditMetadataSafe(payload)).toThrow(PiiViolationError);
      expect(Reflect.get(scrubAuditMetadata(payload, { redactAllTelemetryKeys: false }), key)).toBe(
        REDACTED_SECRET,
      );
    }

    const spoofedMapKey = { toString: () => "providerRefundId" };
    const mapPayload = { refundMap: new Map<unknown, unknown>([[spoofedMapKey, stripeRefund17]]) };
    expect(
      inspectAuditMetadataViolations(mapPayload).some((v) => v.startsWith("resend_api_key:")),
    ).toBe(true);
    expect(JSON.stringify(scrubAuditMetadata(mapPayload))).not.toContain(stripeRefund17);
  });

  it("AC-02.5: fails closed for keyless helpers and when a Stripe refund ID is used as an object or Map key", () => {
    expect(detectSensitiveStringIssues(stripeRefund17)).toContain("resend_api_key");
    expect(scrubString(stripeRefund17)).toBe(REDACTED_SECRET);

    const objKeyPayload = Object.fromEntries([[stripeRefund17, "ok"]]);
    expect(
      inspectAuditMetadataViolations(objKeyPayload).some((v) =>
        v.startsWith("sensitive_key_resend_api_key:"),
      ),
    ).toBe(true);
    expect(() => assertAuditMetadataSafe(objKeyPayload)).toThrow(PiiViolationError);
    const scrubbedObjKey = scrubAuditMetadata(objKeyPayload, { redactAllTelemetryKeys: false });
    expect(JSON.stringify(scrubbedObjKey)).not.toContain(stripeRefund17);
    expect(Reflect.get(scrubbedObjKey, REDACTED_SECRET)).toBe("ok");

    const mapKeyPayload = { refundMap: new Map<string, unknown>([[stripeRefund17, "ok"]]) };
    expect(
      inspectAuditMetadataViolations(mapKeyPayload).some((v) =>
        v.startsWith("sensitive_key_resend_api_key:"),
      ),
    ).toBe(true);
    const scrubbedMapKey = scrubAuditMetadata(mapKeyPayload, { redactAllTelemetryKeys: false });
    expect(JSON.stringify(scrubbedMapKey)).not.toContain(stripeRefund17);
  });
});
