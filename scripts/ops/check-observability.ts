import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import type { ErrorEvent } from "@sentry/nextjs";
import { GET as getHealth } from "../../src/app/api/health/route";
import {
  assertAuditMetadataSafe,
  beforeSendSentryEvent,
  beforeSendSentryTransaction,
  CORRELATION_ID_HEADER,
  emitStructuredLog,
  FORBIDDEN_AUDIT_METADATA_KEYS,
  isValidCorrelationId,
  PiiViolationError,
  resolveCorrelationId,
  resolveSentryRuntimeConfig,
  scrubAuditMetadata,
  type SentryTransactionEvent,
} from "../../src/modules/audit-observability";

interface CheckResult {
  readonly id: string;
  readonly status: "PASS" | "FAIL";
  readonly details: string;
}

function parseReportArg(argv: readonly string[]): string {
  let reportPath = "reports/ops/observability.json";
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv.at(i);
    if (!arg) {
      continue;
    }
    if (arg.startsWith("--report=")) {
      reportPath = arg.slice("--report=".length).trim();
    } else if (arg === "--report") {
      const next = argv.at(i + 1);
      if (!next) {
        throw new Error("Missing value after --report.");
      }
      reportPath = next.trim();
      i += 1;
    } else {
      throw new Error(`Invalid argument: ${arg}`);
    }
  }
  return reportPath;
}

function resolveReportPath(rawPath: string): string {
  const repoRoot = process.cwd();
  const resolved = path.resolve(repoRoot, rawPath);
  const reportsRoot = path.resolve(repoRoot, "reports");
  const relative = path.relative(reportsRoot, resolved);
  if (relative.startsWith("..") || path.isAbsolute(relative) || relative.length === 0) {
    throw new Error(`Report path must reside inside reports/: ${rawPath}`);
  }
  return resolved;
}

function buildSyntheticFixtures() {
  const nonReservedEmail = ["athlete", ["oak", "mail", "com"].join(".")].join("@");
  const secondNonReservedEmail = ["organizer", ["runner", "org"].join(".")].join("@");
  const syntheticLiveKey = ["sk", "live", "oak_obs_check_01"].join("_");
  const syntheticTestKey = ["sk", "test", "oak_obs_check_01"].join("_");
  const syntheticResendKey = ["re", "oak_obs_check_token_01"].join("_");
  const syntheticJwt = [
    ["eyJ", "hbGciOiJIUzI1NiJ9"].join(""),
    ["eyJ", "zdWIiOiJzeW50aGV0aWMifQ"].join(""),
    "c2lnbmF0dXJlX2NoZWNr",
  ].join(".");
  const syntheticPostgresUrl = [
    ["postgres", "ql://"].join(""),
    "oak_user:synthet1cPass@",
    ["db", "oak", "invalid:5432/oak"].join("."),
  ].join("");
  const syntheticDni = ["1234", "5678", "Z"].join("");

  return {
    nonReservedEmail,
    secondNonReservedEmail,
    syntheticLiveKey,
    syntheticTestKey,
    syntheticResendKey,
    syntheticJwt,
    syntheticPostgresUrl,
    syntheticDni,
  };
}

function verifyScrubber23AndNested(
  fixtures: ReturnType<typeof buildSyntheticFixtures>,
): CheckResult {
  assert.equal(FORBIDDEN_AUDIT_METADATA_KEYS.length, 23);

  const nestedByForbiddenKey: Record<string, unknown> = Object.fromEntries(
    FORBIDDEN_AUDIT_METADATA_KEYS.map((key, idx) => [
      key,
      idx % 2 === 0 ? fixtures.nonReservedEmail : `synthetic-val-${String(idx)}`,
    ]),
  );

  const circularObj: Record<string, unknown> = {
    safeTag: "nested-circular-check",
    dni: fixtures.syntheticDni,
  };
  circularObj.self = circularObj;

  const dirtyMetadata: Record<string, unknown> = {
    registrationStatus: "PENDING_PAYMENT",
    safeContact: "runner@oak.invalid",
    nested: {
      ...nestedByForbiddenKey,
      deepArray: [
        {
          athleteEmail: fixtures.nonReservedEmail,
          participantName: "Corredor Sintetico",
          note: `Contact ${fixtures.secondNonReservedEmail} key=${fixtures.syntheticLiveKey} test=${fixtures.syntheticTestKey} resend=${fixtures.syntheticResendKey}`,
        },
        {
          bearerHeader: `Bearer ${fixtures.syntheticJwt}`,
          dbUri: fixtures.syntheticPostgresUrl,
        },
      ],
      circularObj,
    },
  };

  assert.throws(() => assertAuditMetadataSafe(dirtyMetadata), PiiViolationError);

  assert.throws(
    () =>
      assertAuditMetadataSafe({
        failure: new Error(`Audit error for ${fixtures.nonReservedEmail}`),
      }),
    PiiViolationError,
  );
  assert.throws(
    () => assertAuditMetadataSafe(Object.fromEntries([[fixtures.nonReservedEmail, "val"]])),
    PiiViolationError,
  );

  const scrubbed = scrubAuditMetadata(dirtyMetadata);
  const serialized = JSON.stringify(scrubbed);
  const serializedLower = serialized.toLowerCase();

  for (const key of FORBIDDEN_AUDIT_METADATA_KEYS) {
    assert.equal(
      serializedLower.includes(`"${key.toLowerCase()}"`),
      false,
      `Forbidden key ${key} leaked after scrub`,
    );
  }

  for (const secretOrPii of [
    fixtures.nonReservedEmail,
    fixtures.secondNonReservedEmail,
    fixtures.syntheticLiveKey,
    fixtures.syntheticTestKey,
    fixtures.syntheticResendKey,
    fixtures.syntheticJwt,
    fixtures.syntheticPostgresUrl,
    fixtures.syntheticDni,
    "Corredor Sintetico",
  ]) {
    assert.equal(serialized.includes(secretOrPii), false, "Sensitive value leaked after scrub");
  }

  assert.equal(scrubbed.registrationStatus, "PENDING_PAYMENT");
  assert.equal(scrubbed.safeContact, "runner@oak.invalid");
  assert.equal(serialized.includes("[CIRCULAR]"), true);

  return {
    id: "scrubber_23_forbidden_keys_and_nested",
    status: "PASS",
    details:
      "Verified 23 forbidden keys, nested objects/arrays, circular refs, non-reserved emails and secret redaction.",
  };
}

function verifyStructuredLoggerAndCorrelation(
  fixtures: ReturnType<typeof buildSyntheticFixtures>,
): CheckResult {
  const lines: string[] = [];
  const providedUuid = "a0000000-0000-4000-8000-000000000201";
  const resolvedValid = resolveCorrelationId(providedUuid);
  assert.equal(resolvedValid, providedUuid);

  const generatedFromInvalid = resolveCorrelationId("invalid-header\r\nX-Injected: true");
  assert.equal(isValidCorrelationId(generatedFromInvalid), true);
  assert.notEqual(generatedFromInvalid, "invalid-header\r\nX-Injected: true");

  emitStructuredLog(
    {
      level: "info",
      event: `obs.check email=${fixtures.nonReservedEmail}`,
      correlationId: providedUuid,
      metadataSafe: {
        action: "CHECK",
        email: fixtures.nonReservedEmail,
        nested: {
          dni: fixtures.syntheticDni,
          token: fixtures.syntheticJwt,
          safeRef: "ref-oak-01",
        },
      },
    },
    (line) => lines.push(line),
  );

  assert.equal(lines.length, 1);
  const rawLine = lines[0] ?? "";
  const parsed = JSON.parse(rawLine) as Record<string, unknown>;
  assert.equal(typeof parsed.timestampUtc, "string");
  assert.equal(parsed.level, "info");
  assert.equal(parsed.correlationId, providedUuid);
  assert.equal(typeof parsed.appEnv, "string");
  assert.equal(rawLine.includes(fixtures.nonReservedEmail), false);
  assert.equal(rawLine.includes(fixtures.syntheticDni), false);
  assert.equal(rawLine.includes(fixtures.syntheticJwt), false);

  return {
    id: "structured_logger_and_correlation_id",
    status: "PASS",
    details:
      "Verified UUID v4 correlationId validation/generation and PII-free JSON stdout emission.",
  };
}

function verifySentrySanitizersAndSampling(
  fixtures: ReturnType<typeof buildSyntheticFixtures>,
): CheckResult {
  const localDisabled = resolveSentryRuntimeConfig({ APP_ENV: "local" });
  assert.equal(localDisabled.enabled, false);
  assert.equal(localDisabled.tracesSampleRate, 0);

  const testDisabled = resolveSentryRuntimeConfig({ APP_ENV: "test" });
  assert.equal(testDisabled.enabled, false);
  assert.equal(testDisabled.tracesSampleRate, 0);

  const stagingConfig = resolveSentryRuntimeConfig({
    APP_ENV: "staging",
    SENTRY_DSN: "https://synthetic@sentry.oak.invalid/1",
  });
  assert.equal(stagingConfig.enabled, true);
  assert.equal(stagingConfig.tracesSampleRate, 1.0);
  assert.equal(stagingConfig.sendDefaultPii, false);

  const prodConfig = resolveSentryRuntimeConfig({
    APP_ENV: "production",
    SENTRY_DSN: "https://synthetic@sentry.oak.invalid/1",
  });
  assert.equal(prodConfig.enabled, true);
  assert.equal(prodConfig.tracesSampleRate, 0.1);
  assert.equal(prodConfig.sendDefaultPii, false);

  const syntheticErrorEvent: ErrorEvent = {
    type: undefined,
    event_id: "b0000000000040008000000000000001",
    message: `Error for ${fixtures.nonReservedEmail} with ${fixtures.syntheticResendKey}`,
    request: {
      url: `https://staging.oak.invalid/api/test?token=${fixtures.syntheticJwt}&email=${fixtures.nonReservedEmail}`,
      query_string: "token=secret-qs-123&modality=10k",
      headers: {
        authorization: `Bearer ${fixtures.syntheticJwt}`,
        cookie: "sb-access-token=secret-session-cookie",
        "stripe-signature": "t=123,v1=deadbeef",
        [CORRELATION_ID_HEADER]: "a0000000-0000-4000-8000-000000000201",
      },
      cookies: { session: "secret-cookie" },
      data: { password: "secret-password", dni: fixtures.syntheticDni },
    },
    user: {
      id: "20000000-0000-4000-8000-000000000008",
      email: fixtures.nonReservedEmail,
      username: "Atleta Real",
      ip_address: "203.0.113.10",
    },
    extra: {
      participantName: "Nombre Real",
      safeStatus: "FAILED",
      dbUrl: fixtures.syntheticPostgresUrl,
    },
  };

  const cleanError = beforeSendSentryEvent(syntheticErrorEvent);
  assert.ok(cleanError);
  assert.equal(cleanError.request?.data, undefined);
  assert.equal(cleanError.request?.cookies, undefined);
  assert.equal(cleanError.request?.query_string, "token=[REDACTED]&modality=10k");
  assert.equal(cleanError.request?.headers?.authorization, undefined);
  assert.equal(cleanError.request?.headers?.cookie, undefined);
  assert.equal(cleanError.request?.headers?.["stripe-signature"], undefined);
  assert.equal(
    cleanError.request?.headers?.["x-oak-correlation-id"],
    "a0000000-0000-4000-8000-000000000201",
  );
  assert.equal(cleanError.user?.email, undefined);
  assert.equal(cleanError.user?.username, undefined);
  assert.equal(cleanError.user?.ip_address, undefined);

  const syntheticTxEvent: SentryTransactionEvent = {
    type: "transaction",
    transaction: `/api/registrations?email=${fixtures.nonReservedEmail}`,
    request: {
      headers: {
        authorization: `Bearer ${fixtures.syntheticJwt}`,
        cookie: "session=abc",
        "stripe-signature": "t=1,v1=sig",
      },
      data: { athleteEmail: fixtures.nonReservedEmail },
    },
    extra: {
      dni: fixtures.syntheticDni,
      safeMetric: 42,
    },
  };

  const cleanTx = beforeSendSentryTransaction(syntheticTxEvent);
  assert.ok(cleanTx);
  const serializedSentry = JSON.stringify({ cleanError, cleanTx });
  for (const sensitive of [
    fixtures.nonReservedEmail,
    fixtures.syntheticResendKey,
    fixtures.syntheticJwt,
    fixtures.syntheticDni,
    fixtures.syntheticPostgresUrl,
    "secret-session-cookie",
    "secret-password",
    "Nombre Real",
    "Atleta Real",
    "deadbeef",
    "secret-qs-123",
  ]) {
    assert.equal(serializedSentry.includes(sensitive), false);
  }

  return {
    id: "sentry_before_send_and_sampling",
    status: "PASS",
    details:
      "Verified beforeSend/beforeSendTransaction header/body/PII stripping and env sampling (0.1 prod, 1.0 staging, disabled local/test).",
  };
}

async function verifyHealthEndpointCorrelation(): Promise<CheckResult> {
  const capturedLines: string[] = [];
  const originalWrite = process.stdout.write.bind(process.stdout);

  process.stdout.write = ((chunk: string | Uint8Array) => {
    const text = typeof chunk === "string" ? chunk : Buffer.from(chunk).toString("utf8");
    capturedLines.push(text);
    return true;
  }) as typeof process.stdout.write;

  try {
    const expectedCorrelationId = "c0000000-0000-4000-8000-000000000301";
    const req = new Request("http://127.0.0.1:3000/api/health", {
      headers: { [CORRELATION_ID_HEADER]: expectedCorrelationId },
    });
    const resPropagated = await getHealth(req);
    assert.equal(resPropagated.status, 200);
    assert.equal(resPropagated.headers.get(CORRELATION_ID_HEADER), expectedCorrelationId);
    assert.equal(resPropagated.headers.get("cache-control"), "no-store");

    const bodyPropagated = (await resPropagated.json()) as Record<string, unknown>;
    assert.deepEqual(Object.keys(bodyPropagated).sort(), ["service", "status", "timestampUtc"]);

    const resGenerated = await getHealth();
    const generatedId = resGenerated.headers.get(CORRELATION_ID_HEADER);
    assert.equal(isValidCorrelationId(generatedId), true);
  } finally {
    process.stdout.write = originalWrite;
  }

  const parsedLog = JSON.parse(capturedLines[0]?.trim() ?? "{}") as Record<string, unknown>;
  assert.equal(parsedLog.event, "health.check.ok");
  assert.equal(parsedLog.correlationId, "c0000000-0000-4000-8000-000000000301");

  return {
    id: "health_endpoint_correlation_and_log",
    status: "PASS",
    details:
      "Verified GET /api/health propagates/generates x-oak-correlation-id and emits PII-free structured JSON logs.",
  };
}

async function main(): Promise<void> {
  const reportArg = parseReportArg(process.argv.slice(2));
  const resolvedReport = resolveReportPath(reportArg);
  const fixtures = buildSyntheticFixtures();

  const checks: CheckResult[] = [
    verifyScrubber23AndNested(fixtures),
    verifyStructuredLoggerAndCorrelation(fixtures),
    verifySentrySanitizersAndSampling(fixtures),
    await verifyHealthEndpointCorrelation(),
  ];

  const report = {
    tool: "oak-observability-check",
    timestampUtc: new Date().toISOString(),
    status: checks.every((check) => check.status === "PASS") ? "PASS" : "FAIL",
    summary: {
      passed: checks.filter((check) => check.status === "PASS").length,
      total: checks.length,
    },
    checks,
  };

  // eslint-disable-next-line security/detect-non-literal-fs-filename -- Path verified inside reports/ via resolveReportPath().
  fs.mkdirSync(path.dirname(resolvedReport), { recursive: true });
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- Path verified inside reports/ via resolveReportPath().
  fs.writeFileSync(resolvedReport, `${JSON.stringify(report, null, 2)}\n`, "utf8");

  process.stdout.write(
    `[OBSERVABILITY_CHECK] PASS (${String(report.summary.passed)}/${String(report.summary.total)}) -> ${reportArg}\n`,
  );
}

main().catch((error) => {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`[OBSERVABILITY_CHECK] FAIL ${message}\n`);
  process.exit(1);
});
