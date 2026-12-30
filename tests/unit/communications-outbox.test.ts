import { describe, expect, it, vi } from "vitest";
import { isAllowedSyntheticEmail } from "@/modules/audit-observability";
import type { DbExecutor } from "@/shared/infrastructure/db";
import {
  CONFIRMATION_EMAIL_TIMEOUT_MS,
  CONFIRMATION_OUTBOX_MAX_ATTEMPTS,
  CONFIRMATION_RETRY_BACKOFF_SECONDS,
  CONFIRMATION_TEMPLATE_VERSION,
  CommunicationOutboxRecordSchema,
  ConfirmationEmailConfigError,
  EnqueueConfirmationInputSchema,
  RESEND_MAX_RETRIES,
  buildConfirmationIdempotencyKey,
  buildMisRetosUrl,
  classifyEmailProviderError,
  computeRetryBackoffSeconds,
  createPgCommunicationOutboxRepository,
  createResendEmailClient,
  dispatchConfirmationEmails,
  escapeHtml,
  extractEmailAddress,
  formatEurMinorUnits,
  formatEventDateInTimezone,
  isValidEmailAddress,
  normalizeOutboxErrorCode,
  renderConfirmationEmailEs,
  resolveConfirmationEmailConfig,
  validateAppBaseUrl,
  validateConfirmationEmailConfig,
  type ClaimedConfirmationOutboxRow,
  type CommunicationOutboxRepository,
  type ConfirmationEmailClient,
  type ResendSdkLike,
} from "@/modules/communications";

const REG_ID = "70000000-0000-4000-8000-000000000003";
const COMM_ID = "b0000000-0000-4000-8000-000000000003";
const EVENT_ID = "40000000-0000-4000-8000-000000000001";
const USER_ID = "20000000-0000-4000-8000-000000000001";
const CORR_ID = "90000000-0000-4000-8000-000000000001";
const NOW = new Date("2026-12-30T10:00:00.000Z");

// Constructed dynamically so secret-scan does not flag literals.
const SYNTHETIC_RESEND_KEY = ["re", "oak_unit_comm_key_01"].join("_");
const NON_SYNTHETIC_EMAIL = ["corredor", ["oak", "mail", "com"].join(".")].join("@");
const NON_SYNTHETIC_FROM = ["avisos", ["oak", "mail", "com"].join(".")].join("@");
const LOCAL_HTTP_APP_URL = ["http:", "", "127.0.0.1:3000"].join("/");
const LOCALHOST_HTTP_APP_URL = ["http:", "", "localhost:3000"].join("/");
const INSECURE_REMOTE_URL = ["http:", "", "oak.example"].join("/");
const CREDENTIAL_URL = ["https:", "", "user:pass@oak.example"].join("/");

function makeClaimedRow(
  overrides: Partial<ClaimedConfirmationOutboxRow> = {},
): ClaimedConfirmationOutboxRow {
  return {
    id: COMM_ID,
    idempotencyKey: `confirm:${REG_ID}`,
    registrationId: REG_ID,
    eventId: EVENT_ID,
    recipientUserId: USER_ID,
    communicationType: "REGISTRATION_CONFIRMATION",
    provider: "resend_sandbox",
    status: "PENDING",
    templateVersion: CONFIRMATION_TEMPLATE_VERSION,
    createdAtUtc: "2026-12-30T09:59:00.000Z",
    attemptCount: 1,
    claimedUntilUtc: "2026-12-30T10:01:00.000Z",
    recipientEmail: "atleta.demo@oak-demo.invalid",
    registrationCode: "OAK-DEMO-2027-0003",
    unitAmountCents: 2200,
    feeCents: 150,
    totalCents: 2350,
    currency: "EUR",
    confirmedAtUtc: "2026-12-30T09:59:00.000Z",
    eventTitle: "Trail Sierra de Guadarrama",
    eventStartsAtUtc: "2027-05-16T07:00:00.000Z",
    eventTimezone: "Europe/Madrid",
    eventLocationName: "Plaza Mayor",
    eventMunicipality: "Cercedilla",
    modalityName: "Trail 21K",
    ...overrides,
  };
}

describe("P4-010 Communications domain (UC-COM-01 / EVT-COM-01 / AC-J04-08)", () => {
  it("enforces strict CommunicationOutboxRecord without queue columns and validates EnqueueConfirmationInput", () => {
    const validRecord = {
      contractVersion: "1.0.0" as const,
      category: "COMMUNICATION_OUTBOX" as const,
      id: COMM_ID,
      idempotencyKey: `confirm:${REG_ID}`,
      registrationId: REG_ID,
      eventId: EVENT_ID,
      recipientUserId: USER_ID,
      communicationType: "REGISTRATION_CONFIRMATION" as const,
      provider: "resend_sandbox" as const,
      providerMessageId: "resend-msg-demo-0003",
      status: "SENT" as const,
      templateVersion: CONFIRMATION_TEMPLATE_VERSION,
      locale: "es-ES" as const,
      createdAtUtc: "2026-12-30T09:59:00Z",
      sentAtUtc: "2026-12-30T09:59:02Z",
      safeTemplateData: {
        registrationCode: "OAK-DEMO-2027-0003",
        totalCents: 2350,
        currency: "EUR" as const,
      },
    };
    expect(CommunicationOutboxRecordSchema.safeParse(validRecord).success).toBe(true);
    expect(
      CommunicationOutboxRecordSchema.safeParse({
        ...validRecord,
        createdAtUtc: "2026-12-30T09:59:00.123456Z",
      }).success,
    ).toBe(true);
    for (const badTs of [
      "2026-12-30T09:59:00",
      "not-a-timestampZ",
      "2026-12-30T09:59:00.1234567Z",
      "2026-99-99T09:59:00Z",
    ]) {
      expect(
        CommunicationOutboxRecordSchema.safeParse({ ...validRecord, createdAtUtc: badTs }).success,
      ).toBe(false);
    }
    for (const forbiddenQueueCol of [
      "attempt_count",
      "claimed_until_utc",
      "next_retry_at_utc",
      "last_error_code",
      "updated_at_utc",
    ]) {
      expect(
        CommunicationOutboxRecordSchema.safeParse({ ...validRecord, [forbiddenQueueCol]: 1 })
          .success,
      ).toBe(false);
    }

    expect(
      EnqueueConfirmationInputSchema.parse({
        registrationId: REG_ID,
        eventId: EVENT_ID,
        recipientUserId: USER_ID,
        registrationCode: "OAK-DEMO-2027-0003",
        totalCents: 0,
        currency: "EUR",
      }).templateVersion,
    ).toBe(CONFIRMATION_TEMPLATE_VERSION);
  });

  it("builds idempotency keys and validates email addresses and URLs", () => {
    expect(buildConfirmationIdempotencyKey(`  ${REG_ID.toUpperCase()} `)).toBe(`confirm:${REG_ID}`);
    expect(() => buildConfirmationIdempotencyKey("not-a-uuid")).toThrow(/Invalid registrationId/);

    expect(extractEmailAddress("OAK Pruebas <avisos@oak-demo.invalid>")).toBe(
      "avisos@oak-demo.invalid",
    );
    expect(extractEmailAddress("avisos@oak-demo.invalid")).toBe("avisos@oak-demo.invalid");
    expect(isValidEmailAddress("avisos@oak-demo.invalid")).toBe(true);
    expect(isValidEmailAddress("OAK <avisos@oak-demo.invalid>")).toBe(true);
    expect(isValidEmailAddress("")).toBe(false);
    expect(isValidEmailAddress("bad email@oak-demo.invalid")).toBe(false);
    expect(isValidEmailAddress("a..b@oak-demo.invalid")).toBe(false);
    expect(isValidEmailAddress("bad\r\n@oak-demo.invalid")).toBe(false);
    expect(isValidEmailAddress(`${"a".repeat(250)}@oak.invalid`)).toBe(false);

    expect(validateAppBaseUrl("https://staging.oak.example/path?a=1", "staging")).toBe(
      "https://staging.oak.example",
    );
    expect(validateAppBaseUrl(LOCAL_HTTP_APP_URL, "test")).toBe(LOCAL_HTTP_APP_URL);
    expect(validateAppBaseUrl(LOCALHOST_HTTP_APP_URL, undefined)).toBe(LOCALHOST_HTTP_APP_URL);
    expect(validateAppBaseUrl(INSECURE_REMOTE_URL, "test")).toBeNull();
    expect(validateAppBaseUrl(LOCAL_HTTP_APP_URL, "staging")).toBeNull();
    expect(validateAppBaseUrl(CREDENTIAL_URL, "production")).toBeNull();
    expect(validateAppBaseUrl("", "production")).toBeNull();
    expect(validateAppBaseUrl(undefined, "production")).toBeNull();
    expect(validateAppBaseUrl("not-a-url", "production")).toBeNull();
    expect(validateAppBaseUrl("https://oak.example\n", "production")).toBeNull();
    expect(validateAppBaseUrl("javascript:alert(1)", "production")).toBeNull();
    expect(buildMisRetosUrl("https://oak.example", "staging")).toBe(
      "https://oak.example/mis-retos",
    );
    expect(() => buildMisRetosUrl("javascript:alert(1)", "staging")).toThrow(
      /Invalid NEXT_PUBLIC_APP_URL/,
    );
  });

  it("validates confirmation email configuration fail-closed including RFC 2606 guard", () => {
    expect(
      validateConfirmationEmailConfig({
        appEnv: "test",
        resendApiKey: undefined,
        emailFrom: "avisos@oak-demo.invalid",
        appUrl: "https://staging.oak.example",
        isAllowedSyntheticEmail,
      }),
    ).toEqual({ ok: false, reason: "missing_resend_api_key" });

    expect(
      validateConfirmationEmailConfig({
        appEnv: "test",
        resendApiKey: "bad key with space",
        emailFrom: "avisos@oak-demo.invalid",
        appUrl: "https://staging.oak.example",
        isAllowedSyntheticEmail,
      }),
    ).toEqual({ ok: false, reason: "invalid_resend_api_key" });

    expect(
      validateConfirmationEmailConfig({
        appEnv: "test",
        resendApiKey: SYNTHETIC_RESEND_KEY,
        emailFrom: undefined,
        appUrl: "https://staging.oak.example",
        isAllowedSyntheticEmail,
      }),
    ).toEqual({ ok: false, reason: "missing_email_from" });

    expect(
      validateConfirmationEmailConfig({
        appEnv: "test",
        resendApiKey: SYNTHETIC_RESEND_KEY,
        emailFrom: "   ",
        appUrl: "https://staging.oak.example",
        isAllowedSyntheticEmail,
      }),
    ).toEqual({ ok: false, reason: "missing_email_from" });

    expect(
      validateConfirmationEmailConfig({
        appEnv: "test",
        resendApiKey: SYNTHETIC_RESEND_KEY,
        emailFrom: "not-an-email\r\n",
        appUrl: "https://staging.oak.example",
        isAllowedSyntheticEmail,
      }),
    ).toEqual({ ok: false, reason: "invalid_email_from" });

    expect(
      validateConfirmationEmailConfig({
        appEnv: "staging",
        resendApiKey: SYNTHETIC_RESEND_KEY,
        emailFrom: `OAK <${NON_SYNTHETIC_FROM}>`,
        appUrl: "https://staging.oak.example",
        isAllowedSyntheticEmail,
      }),
    ).toEqual({ ok: false, reason: "non_synthetic_email_from" });

    expect(
      validateConfirmationEmailConfig({
        appEnv: "test",
        resendApiKey: SYNTHETIC_RESEND_KEY,
        emailFrom: "avisos@oak-demo.invalid",
        appUrl: INSECURE_REMOTE_URL,
        isAllowedSyntheticEmail,
      }),
    ).toEqual({ ok: false, reason: "missing_or_invalid_app_url" });

    expect(
      validateConfirmationEmailConfig({
        appEnv: "production",
        resendApiKey: SYNTHETIC_RESEND_KEY,
        emailFrom: `OAK <${NON_SYNTHETIC_FROM}>`,
        appUrl: "https://oak.example",
        isAllowedSyntheticEmail,
      }),
    ).toEqual({
      ok: true,
      appEnv: "production",
      apiKey: SYNTHETIC_RESEND_KEY,
      from: `OAK <${NON_SYNTHETIC_FROM}>`,
      appUrl: "https://oak.example",
    });

    expect(
      resolveConfirmationEmailConfig({
        APP_ENV: "test",
        RESEND_API_KEY: SYNTHETIC_RESEND_KEY,
        OAK_EMAIL_FROM: "avisos@oak-demo.invalid",
        NEXT_PUBLIC_APP_URL: LOCAL_HTTP_APP_URL,
      }),
    ).toEqual({
      ok: true,
      appEnv: "test",
      apiKey: SYNTHETIC_RESEND_KEY,
      from: "avisos@oak-demo.invalid",
      appUrl: LOCAL_HTTP_APP_URL,
    });

    expect(
      validateConfirmationEmailConfig({
        appEnv: "",
        resendApiKey: SYNTHETIC_RESEND_KEY,
        emailFrom: "avisos@oak-demo.invalid",
        appUrl: LOCAL_HTTP_APP_URL,
        isAllowedSyntheticEmail,
      }).ok,
    ).toBe(true);
  });

  it("computes retry backoff schedule and classifies transient vs permanent provider errors", () => {
    expect(CONFIRMATION_RETRY_BACKOFF_SECONDS).toEqual([60, 300, 900, 3600]);
    expect(CONFIRMATION_OUTBOX_MAX_ATTEMPTS).toBe(5);
    expect(computeRetryBackoffSeconds(0)).toBe(60);
    expect(computeRetryBackoffSeconds(1)).toBe(60);
    expect(computeRetryBackoffSeconds(2)).toBe(300);
    expect(computeRetryBackoffSeconds(3)).toBe(900);
    expect(computeRetryBackoffSeconds(4)).toBe(3600);
    expect(computeRetryBackoffSeconds(10)).toBe(3600);

    expect(normalizeOutboxErrorCode("provider_timeout")).toBe("PROVIDER_TIMEOUT");
    expect(normalizeOutboxErrorCode("bad error\nwith email")).toBe("PROVIDER_NETWORK_ERROR");

    expect(classifyEmailProviderError({ timedOut: true })).toEqual({
      errorCode: "PROVIDER_TIMEOUT",
      permanent: false,
    });
    expect(classifyEmailProviderError({ name: "AbortError" })).toEqual({
      errorCode: "PROVIDER_TIMEOUT",
      permanent: false,
    });
    expect(classifyEmailProviderError({ statusCode: 429 })).toEqual({
      errorCode: "PROVIDER_RATE_LIMITED",
      permanent: false,
    });
    expect(classifyEmailProviderError({ name: "daily_quota_exceeded" })).toEqual({
      errorCode: "PROVIDER_RATE_LIMITED",
      permanent: false,
    });
    expect(classifyEmailProviderError({ statusCode: 408 })).toEqual({
      errorCode: "PROVIDER_REQUEST_TIMEOUT",
      permanent: false,
    });
    expect(classifyEmailProviderError({ statusCode: 503 })).toEqual({
      errorCode: "PROVIDER_SERVER_ERROR",
      permanent: false,
    });
    expect(classifyEmailProviderError({ statusCode: 401 })).toEqual({
      errorCode: "PROVIDER_AUTH_ERROR",
      permanent: true,
    });
    expect(classifyEmailProviderError({ statusCode: 403 })).toEqual({
      errorCode: "PROVIDER_AUTH_ERROR",
      permanent: true,
    });
    expect(classifyEmailProviderError({ statusCode: 422 })).toEqual({
      errorCode: "PROVIDER_REJECTED_4XX",
      permanent: true,
    });
    expect(classifyEmailProviderError({ name: "validation_error" })).toEqual({
      errorCode: "PROVIDER_REJECTED_4XX",
      permanent: true,
    });
    expect(classifyEmailProviderError({ statusCode: null, name: "application_error" })).toEqual({
      errorCode: "PROVIDER_NETWORK_ERROR",
      permanent: false,
    });
    expect(classifyEmailProviderError({})).toEqual({
      errorCode: "PROVIDER_NETWORK_ERROR",
      permanent: false,
    });
  });

  it("renders safe escaped es-ES HTML/text template with test notice, EUR, timezone and zero sensitive PII", () => {
    expect(escapeHtml(`<img src=x onerror="alert('1')">&`)).toBe(
      "&lt;img src=x onerror=&quot;alert(&#39;1&#39;)&quot;&gt;&amp;",
    );
    expect(formatEurMinorUnits(2350)).toContain("23,50");
    expect(formatEventDateInTimezone("2027-05-16T07:00:00Z", "Europe/Madrid")).toContain(
      "Europe/Madrid",
    );
    expect(() => formatEventDateInTimezone("invalid-date", "Europe/Madrid")).toThrow(
      /Invalid event start timestamp/,
    );

    const rendered = renderConfirmationEmailEs({
      registrationCode: "OAK-DEMO-2027-0003",
      eventTitle: 'Trail <script>alert("xss")</script>\r\nSierra',
      modalityName: "<b>21K</b> & 'Pro'",
      eventLocationName: "Plaza <Mayor>",
      eventMunicipality: "Cercedilla",
      eventStartsAtUtc: "2027-05-16T07:00:00.000Z",
      eventTimezone: "Europe/Madrid",
      unitAmountCents: 2200,
      feeCents: 150,
      totalCents: 2350,
      currency: "EUR",
      appUrl: "https://staging.oak.example",
      appEnv: "staging",
    });

    expect(rendered.subject).not.toMatch(/[\r\n]/);
    expect(rendered.misRetosUrl).toBe("https://staging.oak.example/mis-retos");
    expect(rendered.html).toContain("&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;");
    expect(rendered.html).not.toContain("<script>");
    expect(rendered.html).toContain("&lt;b&gt;21K&lt;/b&gt; &amp; &#39;Pro&#39;");
    expect(rendered.html).toContain("Aviso de entorno de pruebas");
    expect(rendered.html).toContain("OAK-DEMO-2027-0003");
    expect(rendered.html).toContain("Europe/Madrid");
    expect(rendered.html).toContain('href="https://staging.oak.example/mis-retos"');
    expect(rendered.html).toContain("23,50");
    expect(rendered.text).toContain("AVISO DE ENTORNO DE PRUEBAS");
    expect(rendered.text).toContain("https://staging.oak.example/mis-retos");
    for (const forbidden of ["DNI", "NIE", "birthDate", "telefono", "emergencia", "salud"]) {
      expect(rendered.html.toLowerCase()).not.toContain(forbidden.toLowerCase());
    }
  });
});

describe("P4-010 Resend email client adapter", () => {
  it("validates timeout bounds, apiKey requirement, and maxRetries=0", () => {
    expect(RESEND_MAX_RETRIES).toBe(0);
    expect(CONFIRMATION_EMAIL_TIMEOUT_MS).toBe(5_000);
    expect(() => createResendEmailClient({ timeoutMs: 0 })).toThrow(/between 1 and 5000/);
    expect(() => createResendEmailClient({ timeoutMs: 5_001 })).toThrow(/between 1 and 5000/);
    expect(() => createResendEmailClient({})).toThrow(/RESEND_API_KEY is required/);
    const realClient = createResendEmailClient({ apiKey: SYNTHETIC_RESEND_KEY });
    expect(typeof realClient.sendConfirmationEmail).toBe("function");
  });

  it("sends once with idempotencyKey and handles provider errors, invalid IDs, exceptions and timeouts without leaking messages", async () => {
    const sendMock = vi.fn<ResendSdkLike["emails"]["send"]>();
    const sdkClient: ResendSdkLike = { emails: { send: sendMock } };
    const client = createResendEmailClient({ sdkClient, timeoutMs: 50 });

    sendMock.mockResolvedValueOnce({ data: { id: "msg-ok-01" }, error: null });
    const okRes = await client.sendConfirmationEmail({
      from: "avisos@oak-demo.invalid",
      to: "atleta.demo@oak-demo.invalid",
      subject: "Confirmación",
      html: "<p>Ok</p>",
      text: "Ok",
      idempotencyKey: `confirm:${REG_ID}`,
    });
    expect(okRes).toEqual({ ok: true, providerMessageId: "msg-ok-01" });
    expect(sendMock).toHaveBeenCalledTimes(1);
    expect(sendMock.mock.calls[0]?.[1].idempotencyKey).toBe(`confirm:${REG_ID}`);

    sendMock.mockResolvedValueOnce({
      data: null,
      error: { statusCode: 422, name: "validation_error" },
    });
    expect(
      await client.sendConfirmationEmail({
        from: "avisos@oak-demo.invalid",
        to: "atleta.demo@oak-demo.invalid",
        subject: "Confirmación",
        html: "<p>Ok</p>",
        text: "Ok",
        idempotencyKey: `confirm:${REG_ID}`,
      }),
    ).toEqual({ ok: false, errorCode: "PROVIDER_REJECTED_4XX", permanent: true });

    sendMock.mockResolvedValueOnce({ data: { id: "   " }, error: null });
    expect(
      await client.sendConfirmationEmail({
        from: "avisos@oak-demo.invalid",
        to: "atleta.demo@oak-demo.invalid",
        subject: "Confirmación",
        html: "<p>Ok</p>",
        text: "Ok",
        idempotencyKey: `confirm:${REG_ID}`,
      }),
    ).toEqual({ ok: false, errorCode: "PROVIDER_INVALID_RESPONSE", permanent: false });

    sendMock.mockRejectedValueOnce(
      Object.assign(new Error(`Leaked ${NON_SYNTHETIC_EMAIL} ${SYNTHETIC_RESEND_KEY}`), {
        statusCode: 502,
      }),
    );
    const thrownRes = await client.sendConfirmationEmail({
      from: "avisos@oak-demo.invalid",
      to: "atleta.demo@oak-demo.invalid",
      subject: "Confirmación",
      html: "<p>Ok</p>",
      text: "Ok",
      idempotencyKey: `confirm:${REG_ID}`,
    });
    expect(thrownRes).toEqual({ ok: false, errorCode: "PROVIDER_SERVER_ERROR", permanent: false });
    expect(JSON.stringify(thrownRes)).not.toContain(NON_SYNTHETIC_EMAIL);
    expect(JSON.stringify(thrownRes)).not.toContain(SYNTHETIC_RESEND_KEY);

    // Timeout via slow promise exceeding 50ms budget
    sendMock.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          setTimeout(() => resolve({ data: { id: "late" }, error: null }), 120);
        }),
    );
    expect(
      await client.sendConfirmationEmail({
        from: "avisos@oak-demo.invalid",
        to: "atleta.demo@oak-demo.invalid",
        subject: "Confirmación",
        html: "<p>Ok</p>",
        text: "Ok",
        idempotencyKey: `confirm:${REG_ID}`,
      }),
    ).toEqual({ ok: false, errorCode: "PROVIDER_TIMEOUT", permanent: false });

    // Resend catches abort and resolves with error after abort signal fired
    sendMock.mockImplementationOnce(async (_payload, opts) => {
      await new Promise((resolve) => {
        opts.signal.addEventListener("abort", resolve, { once: true });
      });
      return { data: null, error: { name: "application_error", statusCode: null } };
    });
    expect(
      await client.sendConfirmationEmail({
        from: "avisos@oak-demo.invalid",
        to: "atleta.demo@oak-demo.invalid",
        subject: "Confirmación",
        html: "<p>Ok</p>",
        text: "Ok",
        idempotencyKey: `confirm:${REG_ID}`,
      }),
    ).toEqual({ ok: false, errorCode: "PROVIDER_TIMEOUT", permanent: false });

    // Already aborted caller signal
    const abortedController = new AbortController();
    abortedController.abort();
    expect(
      await client.sendConfirmationEmail({
        from: "avisos@oak-demo.invalid",
        to: "atleta.demo@oak-demo.invalid",
        subject: "Confirmación",
        html: "<p>Ok</p>",
        text: "Ok",
        idempotencyKey: `confirm:${REG_ID}`,
        signal: abortedController.signal,
      }),
    ).toEqual({ ok: false, errorCode: "PROVIDER_TIMEOUT", permanent: false });
  });
});

describe("P4-010 dispatchConfirmationEmails application use case", () => {
  it("fails closed before claiming rows when config or email client is missing", async () => {
    const logs: string[] = [];
    const repo: CommunicationOutboxRepository = {
      claimPendingConfirmations: vi.fn(),
      markConfirmationSent: vi.fn(),
      markConfirmationFailed: vi.fn(),
    };

    await expect(
      dispatchConfirmationEmails({
        repository: repo,
        resolveConfig: () => ({ ok: false, reason: "missing_resend_api_key" }),
        correlationId: CORR_ID,
        nowUtc: NOW,
        logSink: (line) => logs.push(line),
      }),
    ).rejects.toBeInstanceOf(ConfirmationEmailConfigError);
    expect(repo.claimPendingConfirmations).not.toHaveBeenCalled();

    await expect(
      dispatchConfirmationEmails({
        repository: repo,
        resolveConfig: () => ({
          ok: true,
          appEnv: "test",
          apiKey: SYNTHETIC_RESEND_KEY,
          from: "avisos@oak-demo.invalid",
          appUrl: "https://staging.oak.example",
        }),
        correlationId: CORR_ID,
        nowUtc: NOW,
        logSink: (line) => logs.push(line),
      }),
    ).rejects.toBeInstanceOf(ConfirmationEmailConfigError);
    expect(repo.claimPendingConfirmations).not.toHaveBeenCalled();

    await expect(
      dispatchConfirmationEmails({
        repository: repo,
        resolveConfig: () => ({
          ok: true,
          appEnv: "test",
          apiKey: SYNTHETIC_RESEND_KEY,
          from: "avisos@oak-demo.invalid",
          appUrl: "https://staging.oak.example",
        }),
        limit: 0,
        correlationId: CORR_ID,
      }),
    ).rejects.toThrow(/limit must be an integer/);

    expect(logs.join("\n")).not.toContain(SYNTHETIC_RESEND_KEY);
  });

  it("handles sent, non-synthetic block, transient retry, permanent failure, thrown error, CAS unchanged, and logs 0 PII", async () => {
    const logs: string[] = [];
    const rows = [
      makeClaimedRow({ id: "b0000000-0000-4000-8000-000000000011" }),
      makeClaimedRow({
        id: "b0000000-0000-4000-8000-000000000012",
        recipientEmail: NON_SYNTHETIC_EMAIL,
      }),
      makeClaimedRow({ id: "b0000000-0000-4000-8000-000000000013", attemptCount: 2 }),
      makeClaimedRow({ id: "b0000000-0000-4000-8000-000000000014", attemptCount: 5 }),
      makeClaimedRow({ id: "b0000000-0000-4000-8000-000000000015", attemptCount: 1 }),
      makeClaimedRow({ id: "b0000000-0000-4000-8000-000000000016", attemptCount: 1 }),
    ];

    const emailClient: ConfirmationEmailClient = {
      sendConfirmationEmail: vi
        .fn()
        .mockResolvedValueOnce({ ok: true, providerMessageId: "resend-msg-11" })
        .mockResolvedValueOnce({ ok: false, errorCode: "PROVIDER_RATE_LIMITED", permanent: false })
        .mockResolvedValueOnce({ ok: false, errorCode: "PROVIDER_SERVER_ERROR", permanent: false })
        .mockRejectedValueOnce(Object.assign(new Error("boom"), { name: "TimeoutError" }))
        .mockResolvedValueOnce({ ok: true, providerMessageId: "resend-msg-16" }),
    };

    const repo: CommunicationOutboxRepository = {
      claimPendingConfirmations: vi.fn().mockResolvedValue(rows),
      markConfirmationSent: vi
        .fn()
        .mockResolvedValueOnce({
          id: rows[0]!.id,
          status: "SENT",
          providerMessageId: "resend-msg-11",
          sentAtUtc: NOW.toISOString(),
          updated: true,
        })
        .mockResolvedValueOnce({
          id: rows[5]!.id,
          status: "SENT",
          providerMessageId: "resend-msg-existing",
          sentAtUtc: NOW.toISOString(),
          updated: false,
        }),
      markConfirmationFailed: vi
        .fn()
        .mockResolvedValueOnce({
          id: rows[1]!.id,
          status: "FAILED",
          attemptCount: 1,
          nextRetryAtUtc: null,
          lastErrorCode: "NON_SYNTHETIC_RECIPIENT_BLOCKED",
          updated: true,
        })
        .mockResolvedValueOnce({
          id: rows[2]!.id,
          status: "PENDING",
          attemptCount: 2,
          nextRetryAtUtc: "2026-12-30T10:05:00.000Z",
          lastErrorCode: "PROVIDER_RATE_LIMITED",
          updated: true,
        })
        .mockResolvedValueOnce({
          id: rows[3]!.id,
          status: "FAILED",
          attemptCount: 5,
          nextRetryAtUtc: null,
          lastErrorCode: "PROVIDER_SERVER_ERROR",
          updated: true,
        })
        .mockResolvedValueOnce(null),
    };

    const result = await dispatchConfirmationEmails({
      repository: repo,
      resolveConfig: () => ({
        ok: true,
        appEnv: "staging",
        apiKey: SYNTHETIC_RESEND_KEY,
        from: "avisos@oak-demo.invalid",
        appUrl: "https://staging.oak.example",
      }),
      emailClient,
      correlationId: CORR_ID,
      nowUtc: NOW,
      logSink: (line) => logs.push(line),
    });

    expect(result.claimed).toBe(6);
    expect(result.sent).toBe(1);
    expect(result.blockedNonSynthetic).toBe(1);
    expect(result.retried).toBe(1);
    expect(result.failedPermanent).toBe(2);
    expect(result.unchanged).toBe(2);
    expect(emailClient.sendConfirmationEmail).toHaveBeenCalledTimes(5);

    const allLogs = logs.join("\n");
    expect(allLogs).not.toContain("atleta.demo@oak-demo.invalid");
    expect(allLogs).not.toContain(NON_SYNTHETIC_EMAIL);
    expect(allLogs).not.toContain(SYNTHETIC_RESEND_KEY);
    expect(allLogs).not.toContain("<html");

    // Non-synthetic row where markConfirmationFailed returns updated=false + non-Error throw
    const edgeRows = [
      makeClaimedRow({
        id: "b0000000-0000-4000-8000-000000000021",
        recipientEmail: NON_SYNTHETIC_EMAIL,
      }),
      makeClaimedRow({
        id: "b0000000-0000-4000-8000-000000000022",
      }),
    ];
    const edgeClient: ConfirmationEmailClient = {
      sendConfirmationEmail: vi.fn().mockRejectedValueOnce("non-error-throw"),
    };
    const edgeRepo: CommunicationOutboxRepository = {
      claimPendingConfirmations: vi.fn().mockResolvedValue(edgeRows),
      markConfirmationSent: vi.fn(),
      markConfirmationFailed: vi
        .fn()
        .mockResolvedValueOnce({
          id: edgeRows[0]!.id,
          status: "SENT",
          attemptCount: 1,
          nextRetryAtUtc: null,
          lastErrorCode: null,
          updated: false,
        })
        .mockResolvedValueOnce({
          id: edgeRows[1]!.id,
          status: "PENDING",
          attemptCount: 1,
          nextRetryAtUtc: "2026-12-30T10:01:00.000Z",
          lastErrorCode: "PROVIDER_NETWORK_ERROR",
          updated: true,
        }),
    };
    const edgeResult = await dispatchConfirmationEmails({
      repository: edgeRepo,
      resolveConfig: () => ({
        ok: true,
        appEnv: "test",
        apiKey: SYNTHETIC_RESEND_KEY,
        from: "avisos@oak-demo.invalid",
        appUrl: "https://staging.oak.example",
      }),
      emailClient: edgeClient,
      correlationId: CORR_ID,
      nowUtc: NOW,
      logSink: () => {},
    });
    expect(edgeResult.unchanged).toBe(1);
    expect(edgeResult.retried).toBe(1);
  });
});

describe("P4-010 Resend client edge cases & repository mapping", () => {
  it("handles non-object thrown errors, caller abort mid-flight, and missing error metadata", async () => {
    const sendMock = vi.fn<ResendSdkLike["emails"]["send"]>();
    const client = createResendEmailClient({
      sdkClient: { emails: { send: sendMock } },
      timeoutMs: 200,
    });

    sendMock.mockResolvedValueOnce({ data: null, error: {} });
    expect(
      await client.sendConfirmationEmail({
        from: "avisos@oak-demo.invalid",
        to: "atleta.demo@oak-demo.invalid",
        subject: "Confirmación",
        html: "<p>Ok</p>",
        text: "Ok",
        idempotencyKey: `confirm:${REG_ID}`,
      }),
    ).toEqual({ ok: false, errorCode: "PROVIDER_NETWORK_ERROR", permanent: false });

    sendMock.mockRejectedValueOnce("raw-string-error");
    expect(
      await client.sendConfirmationEmail({
        from: "avisos@oak-demo.invalid",
        to: "atleta.demo@oak-demo.invalid",
        subject: "Confirmación",
        html: "<p>Ok</p>",
        text: "Ok",
        idempotencyKey: `confirm:${REG_ID}`,
      }),
    ).toEqual({ ok: false, errorCode: "PROVIDER_NETWORK_ERROR", permanent: false });

    const callerAbort = new AbortController();
    sendMock.mockImplementationOnce(async (_payload, opts) => {
      await new Promise((resolve) => {
        opts.signal.addEventListener("abort", resolve, { once: true });
      });
      return { data: null, error: { name: "application_error", statusCode: null } };
    });
    const inFlight = client.sendConfirmationEmail({
      from: "avisos@oak-demo.invalid",
      to: "atleta.demo@oak-demo.invalid",
      subject: "Confirmación",
      html: "<p>Ok</p>",
      text: "Ok",
      idempotencyKey: `confirm:${REG_ID}`,
      signal: callerAbort.signal,
    });
    callerAbort.abort();
    expect(await inFlight).toEqual({ ok: false, errorCode: "PROVIDER_TIMEOUT", permanent: false });
  });

  it("maps Date/string timestamps, nulls, and invalid timestamps in communication-outbox-repository", async () => {
    const queryMock = vi.fn();
    const fakeExecutor: DbExecutor = {
      driver: "pglite",
      query: queryMock,
      async transaction(fn) {
        return fn({ query: queryMock });
      },
      async close() {},
    };
    const repo = createPgCommunicationOutboxRepository(fakeExecutor);

    // set_config + claim returning Date and ISO string timestamps
    queryMock.mockResolvedValueOnce({ rows: [], rowCount: 1 }).mockResolvedValueOnce({
      rows: [
        {
          id: COMM_ID.toUpperCase(),
          idempotency_key: `confirm:${REG_ID}`,
          registration_id: REG_ID.toUpperCase(),
          event_id: EVENT_ID.toUpperCase(),
          recipient_user_id: USER_ID.toUpperCase(),
          template_version: CONFIRMATION_TEMPLATE_VERSION,
          created_at_utc: NOW,
          attempt_count: 1,
          claimed_until_utc: "2026-12-30T10:01:00.000Z",
          recipient_email: "atleta.demo@oak-demo.invalid",
          registration_code: "OAK-DEMO-2027-0003",
          unit_amount_cents: 2200,
          fee_cents: 150,
          total_cents: 2350,
          confirmed_at_utc: NOW,
          event_title: "Trail Sierra",
          event_starts_at_utc: "2027-05-16T07:00:00.000Z",
          event_timezone: "Europe/Madrid",
          event_location_name: "Plaza Mayor",
          event_municipality: "Cercedilla",
          modality_name: "Trail 21K",
        },
      ],
      rowCount: 1,
    });
    const claimed = await repo.claimPendingConfirmations({
      limit: 5,
      maxAttempts: 5,
      leaseSeconds: 60,
      nowUtc: NOW,
      correlationId: CORR_ID,
    });
    expect(claimed[0]?.id).toBe(COMM_ID);
    expect(claimed[0]?.createdAtUtc).toBe(NOW.toISOString());

    // Invalid timestamp throws
    queryMock.mockResolvedValueOnce({ rows: [], rowCount: 1 }).mockResolvedValueOnce({
      rows: [
        {
          id: COMM_ID,
          idempotency_key: `confirm:${REG_ID}`,
          registration_id: REG_ID,
          event_id: EVENT_ID,
          recipient_user_id: USER_ID,
          template_version: CONFIRMATION_TEMPLATE_VERSION,
          created_at_utc: "invalid-ts",
          attempt_count: 1,
          claimed_until_utc: NOW,
          recipient_email: "atleta.demo@oak-demo.invalid",
          registration_code: "OAK-DEMO-2027-0003",
          unit_amount_cents: 0,
          fee_cents: 0,
          total_cents: 0,
          confirmed_at_utc: NOW,
          event_title: "Trail Sierra",
          event_starts_at_utc: NOW,
          event_timezone: "Europe/Madrid",
          event_location_name: "Plaza Mayor",
          event_municipality: "Cercedilla",
          modality_name: "Trail 21K",
        },
      ],
      rowCount: 1,
    });
    await expect(
      repo.claimPendingConfirmations({
        limit: 5,
        maxAttempts: 5,
        leaseSeconds: 60,
        correlationId: CORR_ID,
      }),
    ).rejects.toThrow(/Invalid timestamp/);

    // markConfirmationSent with row and null
    queryMock.mockResolvedValueOnce({ rows: [], rowCount: 1 }).mockResolvedValueOnce({
      rows: [
        {
          id: COMM_ID,
          status: "SENT",
          provider_message_id: null,
          sent_at_utc: null,
          updated: true,
        },
      ],
      rowCount: 1,
    });
    expect(
      await repo.markConfirmationSent({
        communicationLogId: COMM_ID,
        providerMessageId: "msg-1",
        correlationId: CORR_ID,
      }),
    ).toEqual({
      id: COMM_ID,
      status: "SENT",
      providerMessageId: null,
      sentAtUtc: null,
      updated: true,
    });

    queryMock.mockResolvedValueOnce({ rows: [], rowCount: 1 }).mockResolvedValueOnce({
      rows: [],
      rowCount: 0,
    });
    expect(
      await repo.markConfirmationSent({
        communicationLogId: COMM_ID,
        providerMessageId: "msg-1",
        nowUtc: NOW,
        correlationId: CORR_ID,
      }),
    ).toBeNull();

    // markConfirmationFailed with row and null
    queryMock.mockResolvedValueOnce({ rows: [], rowCount: 1 }).mockResolvedValueOnce({
      rows: [
        {
          id: COMM_ID,
          status: "PENDING",
          attempt_count: 1,
          next_retry_at_utc: NOW,
          last_error_code: "PROVIDER_TIMEOUT",
          updated: true,
        },
      ],
      rowCount: 1,
    });
    expect(
      await repo.markConfirmationFailed({
        communicationLogId: COMM_ID,
        errorCode: "PROVIDER_TIMEOUT",
        permanent: false,
        backoffSeconds: 60,
        maxAttempts: 5,
        correlationId: CORR_ID,
      }),
    ).toEqual({
      id: COMM_ID,
      status: "PENDING",
      attemptCount: 1,
      nextRetryAtUtc: NOW.toISOString(),
      lastErrorCode: "PROVIDER_TIMEOUT",
      updated: true,
    });

    queryMock.mockResolvedValueOnce({ rows: [], rowCount: 1 }).mockResolvedValueOnce({
      rows: [],
      rowCount: 0,
    });
    expect(
      await repo.markConfirmationFailed({
        communicationLogId: COMM_ID,
        errorCode: "PROVIDER_TIMEOUT",
        permanent: false,
        backoffSeconds: 60,
        maxAttempts: 5,
        nowUtc: NOW,
        correlationId: CORR_ID,
      }),
    ).toBeNull();
  });
});
