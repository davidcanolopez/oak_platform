import Stripe from "stripe";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST as postWebhookRoute } from "@/app/api/webhooks/stripe/route";
import { createInMemoryRateLimiter } from "@/modules/identity";
import {
  STRIPE_WEBHOOK_MAX_BODY_BYTES,
  assertStripeWebhookIngressRateLimit,
  assertStripeWebhookInvalidSignatureRateLimit,
  buildLateSettlementRefundIdempotencyKey,
  buildOperationalAlert,
  classifyRefundProviderError,
  createStripeWebhookGateway,
  executeStripeWebhookRoute,
  extractStripeWebhookPayload,
  getDefaultWebhookRateLimiter,
  isSupportedStripeEventType,
  isValidStripeWebhookSecret,
  processStripeWebhook,
  resetWebhookRateLimiterForTests,
  resolveStripeWebhookConfig,
  validateStripeWebhookConfig,
  type PaymentWebhookRepository,
  type ProcessWebhookEventRepoResult,
  type StripeWebhookGateway,
} from "@/modules/payments";
import { isLiveStripeKey } from "@/shared/env";

const FAKE_WHSEC = ["whsec", "test", "synthetic", "unit0001"].join("_");
const FAKE_SK_TEST = ["sk", "test", "synthetic", "unit0001"].join("_");
const FAKE_SK_LIVE = ["sk", "live", "synthetic", "unit0001"].join("_");
const FAKE_PK_LIVE = ["pk", "live", "synthetic", "unit0001"].join("_");
const FAKE_MIGRATION_URL = ["postgres", "://localhost:5432/oak_test"].join("");
const REG_ID = "67000000-0000-4000-8000-000000000001";
const PAY_ID = "77000000-0000-4000-8000-000000000001";
const EVT_ROW_ID = "87000000-0000-4000-8000-000000000001";
const CORR_ID = "97000000-0000-4000-8000-000000000001";
const NOW = new Date("2026-12-29T12:00:00.000Z");

function signPayload(
  rawBody: string,
  secret = FAKE_WHSEC,
  timestamp = Math.floor(NOW.getTime() / 1000),
): string {
  return Stripe.webhooks.generateTestHeaderString({
    payload: rawBody,
    secret,
    timestamp,
  });
}

function makeTxResult(
  overrides: Partial<ProcessWebhookEventRepoResult> = {},
): ProcessWebhookEventRepoResult {
  return {
    webhookEventId: EVT_ROW_ID,
    providerEventId: "evt_unit_completed_0001",
    processingStatus: "PROCESSED",
    ackStatus: "PROCESSED",
    idempotentReplay: false,
    paymentId: PAY_ID,
    registrationId: REG_ID,
    reconciledFromPaymentId: null,
    conflictReason: null,
    compensationStatus: null,
    providerPaymentIntentId: "pi_test_unit_0001",
    amountCents: 2150,
    currency: "EUR",
    alertId: null,
    alertSummaryCode: null,
    httpStatus: 200,
    shouldTriggerRefund: false,
    shouldRetryRefund: false,
    refundIdempotencyKey: null,
    outboxCreated: true,
    ...overrides,
  };
}

function makeWebhookRepo(
  txResult: ProcessWebhookEventRepoResult = makeTxResult(),
): PaymentWebhookRepository {
  return {
    processStripeWebhookEvent: vi.fn().mockResolvedValue(txResult),
    markLateSettlementRefundInitiated: vi.fn().mockResolvedValue({
      webhookEventId: EVT_ROW_ID,
      processingStatus: "LATE_SETTLEMENT_REFUND_INITIATED",
      compensationStatus: "REFUND_INITIATED",
      providerRefundId: "re_test_0001",
      refundAttemptCount: 1,
      transitioned: true,
    }),
    recordWebhookCompensationFailure: vi.fn().mockResolvedValue({
      webhookEventId: EVT_ROW_ID,
      processingStatus: "LATE_SETTLEMENT_CONFLICT",
      compensationStatus: "REFUND_PENDING",
      refundAttemptCount: 1,
      lastErrorCode: "api_connection_error",
      updated: true,
    }),
  };
}

function makeCompletedEventBody(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({
    id: "evt_unit_completed_0001",
    object: "event",
    type: "checkout.session.completed",
    livemode: false,
    data: {
      object: {
        id: "cs_test_unit_0001",
        payment_intent: "pi_test_unit_0001",
        payment_status: "paid",
        amount_total: 2150,
        currency: "eur",
        metadata: {
          oak_registration_id: REG_ID,
          oak_attempt_key: `reg:${REG_ID}:attempt:1`,
        },
        customer_details: {
          email: "hidden@test.oak.invalid",
          name: "Do Not Store",
        },
      },
    },
    ...overrides,
  });
}

describe("P4-006 Stripe webhook domain policy & config (UC-PAY-03)", () => {
  beforeEach(() => {
    resetWebhookRateLimiterForTests();
  });

  it("validates webhook secret, supported event types and config fail-closed rules", () => {
    expect(isSupportedStripeEventType("checkout.session.completed")).toBe(true);
    expect(isSupportedStripeEventType("checkout.session.expired")).toBe(true);
    expect(isSupportedStripeEventType("payment_intent.payment_failed")).toBe(true);
    expect(isSupportedStripeEventType("charge.refunded")).toBe(true);
    expect(isSupportedStripeEventType("customer.created")).toBe(false);

    expect(isValidStripeWebhookSecret(FAKE_WHSEC)).toBe(true);
    expect(isValidStripeWebhookSecret(undefined)).toBe(false);
    expect(isValidStripeWebhookSecret("whsec_bad value")).toBe(false);
    expect(isValidStripeWebhookSecret(`${FAKE_WHSEC}\n`)).toBe(false);
    expect(isValidStripeWebhookSecret("not_a_whsec")).toBe(false);

    expect(
      validateStripeWebhookConfig({
        enableLivePayments: "true",
        stripeSecretKey: FAKE_SK_TEST,
        stripePublishableKey: undefined,
        stripeWebhookSecret: FAKE_WHSEC,
        migrationDatabaseUrl: FAKE_MIGRATION_URL,
        isLiveStripeKey,
      }),
    ).toEqual({ ok: false, reason: "live_payments_enabled", alertId: "AL-06" });

    expect(
      validateStripeWebhookConfig({
        enableLivePayments: "false",
        stripeSecretKey: FAKE_SK_LIVE,
        stripePublishableKey: undefined,
        stripeWebhookSecret: FAKE_WHSEC,
        migrationDatabaseUrl: FAKE_MIGRATION_URL,
        isLiveStripeKey,
      }),
    ).toEqual({ ok: false, reason: "live_key_detected", alertId: "AL-06" });

    expect(
      validateStripeWebhookConfig({
        enableLivePayments: "false",
        stripeSecretKey: FAKE_SK_TEST,
        stripePublishableKey: FAKE_PK_LIVE,
        stripeWebhookSecret: FAKE_WHSEC,
        migrationDatabaseUrl: FAKE_MIGRATION_URL,
        isLiveStripeKey,
      }),
    ).toEqual({ ok: false, reason: "live_key_detected", alertId: "AL-06" });

    expect(
      validateStripeWebhookConfig({
        enableLivePayments: "false",
        stripeSecretKey: FAKE_SK_TEST,
        stripePublishableKey: undefined,
        stripeWebhookSecret: undefined,
        migrationDatabaseUrl: FAKE_MIGRATION_URL,
        isLiveStripeKey,
      }),
    ).toEqual({ ok: false, reason: "missing_or_invalid_webhook_secret", alertId: "AL-01" });

    expect(
      validateStripeWebhookConfig({
        enableLivePayments: "false",
        stripeSecretKey: "bad_key_format",
        stripePublishableKey: undefined,
        stripeWebhookSecret: FAKE_WHSEC,
        migrationDatabaseUrl: FAKE_MIGRATION_URL,
        isLiveStripeKey,
      }),
    ).toEqual({ ok: false, reason: "missing_or_invalid_secret_key", alertId: "AL-01" });

    expect(
      validateStripeWebhookConfig({
        enableLivePayments: "false",
        stripeSecretKey: undefined,
        stripePublishableKey: undefined,
        stripeWebhookSecret: FAKE_WHSEC,
        migrationDatabaseUrl: undefined,
        isLiveStripeKey,
      }),
    ).toEqual({ ok: false, reason: "missing_migration_database_url", alertId: "AL-01" });

    expect(
      validateStripeWebhookConfig({
        enableLivePayments: "false",
        stripeSecretKey: undefined,
        stripePublishableKey: undefined,
        stripeWebhookSecret: FAKE_WHSEC,
        migrationDatabaseUrl: "   ",
        isLiveStripeKey,
      }),
    ).toEqual({ ok: false, reason: "missing_migration_database_url", alertId: "AL-01" });

    expect(
      resolveStripeWebhookConfig({
        OAK_ENABLE_LIVE_PAYMENTS: "false",
        STRIPE_SECRET_KEY: FAKE_SK_TEST,
        STRIPE_WEBHOOK_SECRET: FAKE_WHSEC,
        MIGRATION_DATABASE_URL: FAKE_MIGRATION_URL,
      }),
    ).toEqual({ ok: true, webhookSecret: FAKE_WHSEC, stripeSecretKey: FAKE_SK_TEST });

    expect(
      resolveStripeWebhookConfig({
        OAK_ENABLE_LIVE_PAYMENTS: "false",
        STRIPE_WEBHOOK_SECRET: FAKE_WHSEC,
        MIGRATION_DATABASE_URL: FAKE_MIGRATION_URL,
      }),
    ).toEqual({ ok: true, webhookSecret: FAKE_WHSEC, stripeSecretKey: null });
  });

  it("extracts strict sanitized summaries for all 4 supported types + unsupported + invalid", () => {
    expect(extractStripeWebhookPayload(null as never)).toEqual({
      ok: false,
      kind: "malformed_event",
    });

    expect(
      extractStripeWebhookPayload({
        id: "evt_live_violation_001",
        type: "checkout.session.completed",
        livemode: true,
        data: { object: {} },
      }),
    ).toEqual({ ok: false, kind: "livemode_violation" });

    expect(
      extractStripeWebhookPayload({
        id: "bad-id",
        type: "checkout.session.completed",
        livemode: false,
        data: { object: {} },
      }),
    ).toEqual({ ok: false, kind: "malformed_event" });

    const unsupported = extractStripeWebhookPayload({
      id: "evt_unsupported_0001",
      type: "customer.created",
      livemode: false,
      data: { object: { email: "nope@test.oak.invalid" } },
    });
    expect(unsupported).toEqual({
      ok: true,
      event: expect.objectContaining({
        isSupportedEventType: false,
        sanitizedSummary: {
          providerEventId: "evt_unsupported_0001",
          eventType: "customer.created",
          livemode: false,
          ignoredUnsupportedEventType: true,
        },
      }),
    });

    const completed = extractStripeWebhookPayload({
      id: "evt_completed_0001",
      type: "checkout.session.completed",
      livemode: false,
      data: {
        object: {
          id: "cs_test_1234",
          payment_intent: { id: "pi_test_1234" },
          payment_status: "paid",
          amount_total: 2500,
          currency: "eur",
          metadata: {
            oak_registration_id: REG_ID.toUpperCase(),
            oak_attempt_key: `reg:${REG_ID}:attempt:2`,
          },
          customer_details: { email: "pii@test.oak.invalid" },
        },
      },
    });
    expect(completed.ok).toBe(true);
    if (completed.ok) {
      expect(completed.event.registrationId).toBe(REG_ID);
      expect(completed.event.providerPaymentIntentId).toBe("pi_test_1234");
      expect(completed.event.currency).toBe("EUR");
      expect(completed.event.amountCents).toBe(2500);
      expect(JSON.stringify(completed.event.sanitizedSummary)).not.toContain("customer_details");
      expect(JSON.stringify(completed.event.sanitizedSummary)).not.toContain("pii@");
    }

    const failedPi = extractStripeWebhookPayload({
      id: "evt_pi_failed_0001",
      type: "payment_intent.payment_failed",
      livemode: false,
      data: {
        object: {
          id: "pi_test_9999",
          amount: 2150,
          currency: "eur",
          last_payment_error: { code: "card_declined", message: "raw sensitive message" },
          metadata: { oak_registration_id: "not-a-uuid", oak_attempt_key: "bad-key" },
        },
      },
    });
    expect(failedPi.ok).toBe(true);
    if (failedPi.ok) {
      expect(failedPi.event.failureReasonCode).toBe("card_declined");
      expect(failedPi.event.registrationId).toBeNull();
      expect(JSON.stringify(failedPi.event.sanitizedSummary)).not.toContain("raw sensitive");
    }

    const refunded = extractStripeWebhookPayload({
      id: "evt_charge_refund_0001",
      type: "charge.refunded",
      livemode: false,
      data: {
        object: {
          id: "ch_test_0001",
          payment_intent: "pi_test_0001",
          amount: 2150,
          amount_refunded: 1000,
          currency: "eur",
          metadata: "invalid-metadata",
        },
      },
    });
    expect(refunded.ok).toBe(true);
    if (refunded.ok) {
      expect(refunded.event.providerChargeId).toBe("ch_test_0001");
      expect(refunded.event.amountRefundedCents).toBe(1000);
    }

    // Invalid last_payment_error & id types
    const edgeFailed = extractStripeWebhookPayload({
      id: "evt_pi_failed_0002",
      type: "payment_intent.payment_failed",
      livemode: false,
      data: {
        object: {
          id: "bad id with spaces",
          amount: -10,
          currency: "invalid",
          last_payment_error: { code: "bad code!" },
        },
      },
    });
    expect(edgeFailed.ok).toBe(true);
    if (edgeFailed.ok) {
      expect(edgeFailed.event.providerPaymentIntentId).toBeNull();
      expect(edgeFailed.event.amountCents).toBeNull();
      expect(edgeFailed.event.currency).toBeNull();
      expect(edgeFailed.event.failureReasonCode).toBeNull();
    }
  });

  it("classifies refund errors, builds idempotency keys and operational alerts safely", () => {
    expect(buildLateSettlementRefundIdempotencyKey("evt_demo_0001")).toBe(
      "refund:late_settlement:evt_demo_0001",
    );
    expect(
      classifyRefundProviderError({ statusCode: 400, code: "charge_already_refunded" }),
    ).toEqual({
      permanent: true,
      errorCode: "charge_already_refunded",
    });
    expect(classifyRefundProviderError({ statusCode: 429, code: "rate_limit" })).toEqual({
      permanent: false,
      errorCode: "rate_limit",
    });
    expect(classifyRefundProviderError({ statusCode: 500, name: "bad name!" })).toEqual({
      permanent: false,
      errorCode: "REFUND_REQUEST_FAILED",
    });
    expect(classifyRefundProviderError({ statusCode: 500 })).toEqual({
      permanent: false,
      errorCode: "REFUND_REQUEST_FAILED",
    });
    expect(classifyRefundProviderError("non-object-error")).toEqual({
      permanent: false,
      errorCode: "REFUND_REQUEST_FAILED",
    });
    expect(
      buildOperationalAlert({
        alertId: "AL-01",
        severity: "HIGH",
        correlationId: CORR_ID,
        summaryCode: "CONFIG_ERR",
        nowUtc: NOW,
      }).opaqueContext,
    ).toEqual({});
    expect(
      buildOperationalAlert({
        alertId: "AL-04",
        severity: "HIGH",
        correlationId: CORR_ID,
        summaryCode: "LATE_SETTLEMENT_CONFLICT",
        nowUtc: NOW,
        opaqueContext: { registrationId: REG_ID },
      }),
    ).toMatchObject({
      contractVersion: "1.0.0",
      category: "OPERATIONAL_SECURITY_ALERT",
      alertId: "AL-04",
      module: "payments",
      piiIncluded: false,
    });
  });

  it("verifies HMAC via real Stripe SDK and sends idempotent refund via stubbed fetchFn", async () => {
    const fetchFn = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({ id: "re_test_gw_001", object: "refund", status: "succeeded" }),
        {
          status: 200,
          headers: { "Content-Type": "application/json" },
        },
      ),
    );
    const gateway = createStripeWebhookGateway({
      secretKey: FAKE_SK_TEST,
      fetchFn,
      timeoutMs: 2_000,
    });
    const rawBody = makeCompletedEventBody();
    const sig = signPayload(rawBody);
    const verified = gateway.verifyAndConstructEvent({
      rawBody,
      signatureHeader: sig,
      webhookSecret: FAKE_WHSEC,
      receivedAtUnixSeconds: Math.floor(NOW.getTime() / 1000),
    });
    expect(verified.id).toBe("evt_unit_completed_0001");

    const refund = await gateway.createRefund({
      paymentIntentId: "pi_test_unit_0001",
      amountCents: 2150,
      idempotencyKey: "refund:late_settlement:evt_unit_completed_0001",
    });
    expect(refund).toEqual({ id: "re_test_gw_001", status: "succeeded" });
    expect(fetchFn).toHaveBeenCalledTimes(1);

    const noKeyGw = createStripeWebhookGateway({ secretKey: null });
    await expect(
      noKeyGw.createRefund({
        paymentIntentId: "pi_test_unit_0001",
        amountCents: 2150,
        idempotencyKey: "refund:late_settlement:evt_unit_completed_0001",
      }),
    ).rejects.toMatchObject({ name: "STRIPE_REFUND_KEY_MISSING" });

    // Pre-aborted signal short-circuits without network call
    const aborted = new AbortController();
    aborted.abort(new Error("aborted"));
    await expect(
      gateway.createRefund({
        paymentIntentId: "pi_test_unit_0001",
        amountCents: 2150,
        idempotencyKey: "refund:late_settlement:evt_unit_completed_0001",
        signal: aborted.signal,
      }),
    ).rejects.toThrow("aborted");
  });

  it("enforces separate ingress (300 rpm) and invalid signature (30 rpm) rate limits", () => {
    const rl = createInMemoryRateLimiter();
    for (let i = 0; i < 30; i += 1) {
      assertStripeWebhookInvalidSignatureRateLimit(rl, "iphash-a");
    }
    expect(() => assertStripeWebhookInvalidSignatureRateLimit(rl, "iphash-a")).toThrow();
    // Ingress bucket remains separate and allows requests
    assertStripeWebhookIngressRateLimit(rl, "iphash-a");
    expect(getDefaultWebhookRateLimiter()).toBeDefined();
  });
});

describe("P4-006 processStripeWebhook application & route handler", () => {
  beforeEach(() => {
    resetWebhookRateLimiterForTests();
  });

  it("rejects empty/oversize body (400), config error (500), live key (500), missing/bad sig (401), livemode (422)", async () => {
    const rl = createInMemoryRateLimiter();
    const repo = makeWebhookRepo();
    const realGw = createStripeWebhookGateway({ secretKey: FAKE_SK_TEST });

    await expect(
      processStripeWebhook({
        rawBody: "",
        signatureHeader: "t=1,v1=abc",
        hashedClientIp: "hash1",
        rateLimiter: rl,
        webhookRepository: repo,
        resolveConfig: () => ({
          ok: true,
          webhookSecret: FAKE_WHSEC,
          stripeSecretKey: FAKE_SK_TEST,
        }),
        createGateway: () => realGw,
        correlationId: CORR_ID,
        nowUtc: NOW,
      }),
    ).rejects.toMatchObject({ httpStatus: 400 });

    await expect(
      processStripeWebhook({
        rawBody: "x".repeat(STRIPE_WEBHOOK_MAX_BODY_BYTES + 1),
        signatureHeader: "t=1,v1=abc",
        hashedClientIp: "hash1",
        rateLimiter: rl,
        webhookRepository: repo,
        resolveConfig: () => ({
          ok: true,
          webhookSecret: FAKE_WHSEC,
          stripeSecretKey: FAKE_SK_TEST,
        }),
        createGateway: () => realGw,
        correlationId: CORR_ID,
        nowUtc: NOW,
      }),
    ).rejects.toMatchObject({ httpStatus: 400 });

    await expect(
      processStripeWebhook({
        rawBody: makeCompletedEventBody(),
        signatureHeader: "t=1,v1=abc",
        hashedClientIp: "hash1",
        rateLimiter: rl,
        webhookRepository: repo,
        resolveConfig: () => ({
          ok: false,
          reason: "missing_or_invalid_webhook_secret",
          alertId: "AL-01",
        }),
        createGateway: () => realGw,
        correlationId: CORR_ID,
        nowUtc: NOW,
      }),
    ).rejects.toMatchObject({ code: "WEBHOOK_CONFIG_UNAVAILABLE", httpStatus: 500 });

    await expect(
      processStripeWebhook({
        rawBody: makeCompletedEventBody(),
        signatureHeader: "t=1,v1=abc",
        hashedClientIp: "hash1",
        rateLimiter: rl,
        webhookRepository: repo,
        resolveConfig: () => ({ ok: false, reason: "live_key_detected", alertId: "AL-06" }),
        createGateway: () => realGw,
        correlationId: CORR_ID,
        nowUtc: NOW,
      }),
    ).rejects.toMatchObject({ code: "WEBHOOK_CONFIG_UNAVAILABLE", httpStatus: 500 });

    await expect(
      processStripeWebhook({
        rawBody: makeCompletedEventBody(),
        signatureHeader: null,
        hashedClientIp: "hash1",
        rateLimiter: rl,
        webhookRepository: repo,
        resolveConfig: () => ({
          ok: true,
          webhookSecret: FAKE_WHSEC,
          stripeSecretKey: FAKE_SK_TEST,
        }),
        createGateway: () => realGw,
        correlationId: CORR_ID,
        nowUtc: NOW,
      }),
    ).rejects.toMatchObject({ code: "WEBHOOK_SIGNATURE_INVALID", httpStatus: 401 });

    await expect(
      processStripeWebhook({
        rawBody: makeCompletedEventBody(),
        signatureHeader: "t=1,v1=bad",
        hashedClientIp: "hash1",
        rateLimiter: rl,
        webhookRepository: repo,
        resolveConfig: () => ({
          ok: true,
          webhookSecret: FAKE_WHSEC,
          stripeSecretKey: FAKE_SK_TEST,
        }),
        createGateway: () => realGw,
        correlationId: CORR_ID,
        nowUtc: NOW,
      }),
    ).rejects.toMatchObject({ code: "WEBHOOK_SIGNATURE_INVALID", httpStatus: 401 });

    const liveBody = makeCompletedEventBody({ livemode: true });
    await expect(
      processStripeWebhook({
        rawBody: liveBody,
        signatureHeader: signPayload(liveBody),
        hashedClientIp: "hash1",
        rateLimiter: rl,
        webhookRepository: repo,
        resolveConfig: () => ({
          ok: true,
          webhookSecret: FAKE_WHSEC,
          stripeSecretKey: FAKE_SK_TEST,
        }),
        createGateway: () => realGw,
        correlationId: CORR_ID,
        nowUtc: NOW,
      }),
    ).rejects.toMatchObject({ httpStatus: 422 });
  });

  it("handles Rama B refund success, transient failure and AL-01 422 mismatch without mutating to 500", async () => {
    const rawBody = makeCompletedEventBody();
    const sig = signPayload(rawBody);
    const conflictTx = makeTxResult({
      processingStatus: "LATE_SETTLEMENT_CONFLICT",
      ackStatus: "LATE_SETTLEMENT_CONFLICT",
      reconciledFromPaymentId: PAY_ID,
      conflictReason: "CAPACITY_EXHAUSTED",
      compensationStatus: "REFUND_PENDING",
      alertId: "AL-04",
      alertSummaryCode: "LATE_SETTLEMENT_CONFLICT",
      shouldTriggerRefund: true,
      refundIdempotencyKey: "refund:late_settlement:evt_unit_completed_0001",
    });

    const repoOk = makeWebhookRepo(conflictTx);
    const gwOk: StripeWebhookGateway = {
      verifyAndConstructEvent: createStripeWebhookGateway({ secretKey: FAKE_SK_TEST })
        .verifyAndConstructEvent,
      createRefund: vi.fn().mockResolvedValue({ id: "re_test_ok_01", status: "succeeded" }),
    };

    const resOk = await executeStripeWebhookRoute(
      new Request("https://oak-demo.invalid/api/webhooks/stripe", {
        method: "POST",
        headers: { "stripe-signature": sig, "x-forwarded-for": "198.51.100.10" },
        body: rawBody,
      }),
      {
        webhookRepository: repoOk,
        rateLimiter: createInMemoryRateLimiter(),
        resolveConfig: () => ({
          ok: true,
          webhookSecret: FAKE_WHSEC,
          stripeSecretKey: FAKE_SK_TEST,
        }),
        gateway: gwOk,
        nowUtc: NOW,
      },
    );
    expect(resOk.status).toBe(200);
    expect(resOk.body).toEqual({
      received: true,
      providerEventId: "evt_unit_completed_0001",
      processingStatus: "LATE_SETTLEMENT_REFUND_INITIATED",
      idempotentReplay: false,
    });
    expect(resOk.headers["Cache-Control"]).toBe("no-store");

    // Transient failure preserves LATE_SETTLEMENT_CONFLICT (200) and calls recordWebhookCompensationFailure
    const repoFail = makeWebhookRepo(conflictTx);
    const gwFail: StripeWebhookGateway = {
      verifyAndConstructEvent: createStripeWebhookGateway({ secretKey: FAKE_SK_TEST })
        .verifyAndConstructEvent,
      createRefund: vi.fn().mockRejectedValue({ statusCode: 503, code: "service_unavailable" }),
    };
    const resFail = await processStripeWebhook({
      rawBody,
      signatureHeader: sig,
      hashedClientIp: "hash2",
      rateLimiter: createInMemoryRateLimiter(),
      webhookRepository: repoFail,
      resolveConfig: () => ({ ok: true, webhookSecret: FAKE_WHSEC, stripeSecretKey: FAKE_SK_TEST }),
      createGateway: () => gwFail,
      correlationId: CORR_ID,
      nowUtc: NOW,
    });
    expect(resFail.processingStatus).toBe("LATE_SETTLEMENT_CONFLICT");
    expect(repoFail.recordWebhookCompensationFailure).toHaveBeenCalledWith(
      expect.objectContaining({ permanent: false, errorCode: "service_unavailable" }),
    );

    // AL-01 422 from RPC
    const repo422 = makeWebhookRepo(
      makeTxResult({
        processingStatus: "FAILED",
        ackStatus: "FAILED",
        alertId: "AL-01",
        alertSummaryCode: "WEBHOOK_AMOUNT_OR_CURRENCY_MISMATCH",
        httpStatus: 422,
      }),
    );
    await expect(
      processStripeWebhook({
        rawBody,
        signatureHeader: sig,
        hashedClientIp: "hash3",
        rateLimiter: createInMemoryRateLimiter(),
        webhookRepository: repo422,
        resolveConfig: () => ({
          ok: true,
          webhookSecret: FAKE_WHSEC,
          stripeSecretKey: FAKE_SK_TEST,
        }),
        createGateway: () => gwOk,
        correlationId: CORR_ID,
        nowUtc: NOW,
      }),
    ).rejects.toMatchObject({ httpStatus: 422 });

    // Direct Next route wrapper fails closed 500 when STRIPE_WEBHOOK_SECRET is absent
    const nextRes = await postWebhookRoute(
      new Request("https://oak-demo.invalid/api/webhooks/stripe", {
        method: "POST",
        body: rawBody,
      }),
    );
    expect([500, 401]).toContain(nextRes.status);
  });
});

describe("P4-006 additional branch & repository unit coverage", () => {
  it("covers remaining webhook-policy, rate-limit, timeout and malformed event branches", async () => {
    // payment_intent missing/non-object & nested invalid id, plus missing last_payment_error
    const piEdge = extractStripeWebhookPayload({
      id: "evt_pi_edge_0001",
      type: "payment_intent.payment_failed",
      livemode: false,
      data: { object: { id: { id: "bad nested!" } } },
    });
    expect(piEdge.ok).toBe(true);
    if (piEdge.ok) {
      expect(piEdge.event.providerPaymentIntentId).toBeNull();
      expect(piEdge.event.failureReasonCode).toBeNull();
    }

    const csEdge = extractStripeWebhookPayload({
      id: "evt_cs_edge_0001",
      type: "checkout.session.expired",
      livemode: false,
      data: { object: { id: "cs_test_edge_01", payment_intent: null, payment_status: 123 } },
    });
    expect(csEdge.ok).toBe(true);
    if (csEdge.ok) {
      expect(csEdge.event.providerPaymentIntentId).toBeNull();
      expect(csEdge.event.paymentStatus).toBeNull();
    }

    const csBadNested = extractStripeWebhookPayload({
      id: "evt_cs_edge_0002",
      type: "checkout.session.completed",
      livemode: false,
      data: {
        object: {
          id: "cs_test_edge_02",
          payment_intent: { id: 99 },
          currency: "eur",
          amount_total: 100,
          payment_status: "paid",
        },
      },
    });
    expect(csBadNested.ok).toBe(true);
    if (csBadNested.ok) {
      expect(csBadNested.event.providerPaymentIntentId).toBeNull();
    }

    // Also test control char in event.type
    expect(
      extractStripeWebhookPayload({
        id: "evt_bad_type_0001",
        type: "bad\ntype",
        livemode: false,
        data: { object: {} },
      }),
    ).toEqual({ ok: false, kind: "malformed_event" });

    // Ingress rate limit throws 429 after 300 requests
    const rl = createInMemoryRateLimiter();
    for (let i = 0; i < 300; i += 1) {
      assertStripeWebhookIngressRateLimit(rl, "ip-flood");
    }
    expect(() => assertStripeWebhookIngressRateLimit(rl, "ip-flood")).toThrow();

    // Gateway timeout branch inside createStripeWebhookGateway
    const hangingFetch: typeof fetch = (_url, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () =>
          reject(init.signal?.reason ?? new Error("aborted")),
        );
      });
    const slowGw = createStripeWebhookGateway({
      secretKey: FAKE_SK_TEST,
      fetchFn: hangingFetch,
      timeoutMs: 25,
    });
    await expect(
      slowGw.createRefund({
        paymentIntentId: "pi_test_slow_001",
        amountCents: 2150,
        idempotencyKey: "refund:late_settlement:evt_unit_slow_0001",
      }),
    ).rejects.toThrow(/timed out|aborted|connection to Stripe/i);

    // processStripeWebhook timeout + recordWebhookCompensationFailure throw + malformed event after HMAC
    const conflictTx = makeTxResult({
      processingStatus: "LATE_SETTLEMENT_CONFLICT",
      ackStatus: "LATE_SETTLEMENT_CONFLICT",
      reconciledFromPaymentId: PAY_ID,
      conflictReason: "CAPACITY_EXHAUSTED",
      compensationStatus: "REFUND_PENDING",
      alertId: "AL-04",
      alertSummaryCode: "LATE_SETTLEMENT_CONFLICT",
      shouldTriggerRefund: true,
      refundIdempotencyKey: "refund:late_settlement:evt_unit_completed_0001",
    });
    const throwingRepo: PaymentWebhookRepository = {
      processStripeWebhookEvent: vi.fn().mockResolvedValue(conflictTx),
      markLateSettlementRefundInitiated: vi.fn(),
      recordWebhookCompensationFailure: vi.fn().mockRejectedValue(new Error("db down")),
    };
    const rawBody = makeCompletedEventBody();
    const sig = signPayload(rawBody);
    const timeoutGw: StripeWebhookGateway = {
      verifyAndConstructEvent: createStripeWebhookGateway({ secretKey: FAKE_SK_TEST })
        .verifyAndConstructEvent,
      createRefund: () => new Promise(() => undefined),
    };
    const resTimedOut = await processStripeWebhook({
      rawBody,
      signatureHeader: sig,
      hashedClientIp: "hash-timeout",
      rateLimiter: createInMemoryRateLimiter(),
      webhookRepository: throwingRepo,
      resolveConfig: () => ({ ok: true, webhookSecret: FAKE_WHSEC, stripeSecretKey: FAKE_SK_TEST }),
      createGateway: () => timeoutGw,
      correlationId: CORR_ID,
      nowUtc: NOW,
      providerTimeoutMs: 20,
    });
    expect(resTimedOut.processingStatus).toBe("LATE_SETTLEMENT_CONFLICT");
    expect(throwingRepo.recordWebhookCompensationFailure).toHaveBeenCalledTimes(1);

    const malformedGw: StripeWebhookGateway = {
      verifyAndConstructEvent: () => ({
        id: "invalid",
        type: "checkout.session.completed",
        livemode: false,
        data: { object: {} },
      }),
      createRefund: vi.fn(),
    };
    await expect(
      processStripeWebhook({
        rawBody,
        signatureHeader: sig,
        hashedClientIp: "hash-bad",
        rateLimiter: createInMemoryRateLimiter(),
        webhookRepository: throwingRepo,
        resolveConfig: () => ({
          ok: true,
          webhookSecret: FAKE_WHSEC,
          stripeSecretKey: FAKE_SK_TEST,
        }),
        createGateway: () => malformedGw,
        correlationId: CORR_ID,
        nowUtc: NOW,
      }),
    ).rejects.toMatchObject({ httpStatus: 400 });

    // request.text() rejection in executeStripeWebhookRoute -> 400
    const badStreamReq = {
      headers: new Headers({ "stripe-signature": sig }),
      text: () => Promise.reject(new Error("stream error")),
    } as unknown as Request;
    const streamRes = await executeStripeWebhookRoute(badStreamReq, {
      rateLimiter: createInMemoryRateLimiter(),
      webhookRepository: throwingRepo,
      resolveConfig: () => ({ ok: true, webhookSecret: FAKE_WHSEC, stripeSecretKey: FAKE_SK_TEST }),
      gateway: malformedGw,
      nowUtc: NOW,
    });
    expect(streamRes.status).toBe(400);
  });

  it("unit-tests createPgPaymentWebhookRepository with mock DbExecutor (all 3 RPCs + empty-row errors + nulls)", async () => {
    const { createPgPaymentWebhookRepository } = await import("@/modules/payments");
    const mockQuery = vi.fn();
    const mockExecutor = {
      query: mockQuery,
      transaction: async <T>(fn: (tx: { query: typeof mockQuery }) => Promise<T>) =>
        fn({ query: mockQuery }),
      close: async () => undefined,
    };
    const repo = createPgPaymentWebhookRepository(mockExecutor as never);
    const extracted = extractStripeWebhookPayload({
      id: "evt_repo_unit_0001",
      type: "checkout.session.completed",
      livemode: false,
      data: {
        object: {
          id: "cs_test_repo_01",
          payment_intent: "pi_test_repo_01",
          payment_status: "paid",
          amount_total: 2150,
          currency: "eur",
          metadata: { oak_registration_id: REG_ID },
        },
      },
    });
    expect(extracted.ok).toBe(true);
    if (!extracted.ok) return;

    // 1) processStripeWebhookEvent non-null row
    mockQuery.mockResolvedValueOnce({ rows: [], rowCount: 0 }); // set_config claims
    mockQuery.mockResolvedValueOnce({
      rows: [
        {
          webhook_event_id: EVT_ROW_ID.toUpperCase(),
          provider_event_id: "evt_repo_unit_0001",
          processing_status: "LATE_SETTLEMENT_CONFLICT",
          ack_status: "LATE_SETTLEMENT_CONFLICT",
          idempotent_replay: false,
          payment_id: PAY_ID.toUpperCase(),
          registration_id: REG_ID.toUpperCase(),
          reconciled_from_payment_id: PAY_ID.toUpperCase(),
          conflict_reason: "CAPACITY_EXHAUSTED",
          compensation_status: "REFUND_PENDING",
          provider_payment_intent_id: "pi_test_repo_01",
          amount_cents: "2150",
          currency: "EUR",
          alert_id: "AL-04",
          alert_summary_code: "LATE_SETTLEMENT_CONFLICT",
          http_status: 200,
          should_trigger_refund: true,
          should_retry_refund: false,
          refund_idempotency_key: "refund:late_settlement:evt_repo_unit_0001",
          outbox_created: false,
        },
      ],
      rowCount: 1,
    });
    const procRes = await repo.processStripeWebhookEvent({
      event: extracted.event,
      correlationId: CORR_ID,
    });
    expect(procRes.paymentId).toBe(PAY_ID);
    expect(procRes.amountCents).toBe(2150);

    // 2) processStripeWebhookEvent nullable fields + empty row throw
    mockQuery.mockResolvedValueOnce({ rows: [], rowCount: 0 });
    mockQuery.mockResolvedValueOnce({
      rows: [
        {
          webhook_event_id: EVT_ROW_ID,
          provider_event_id: "evt_repo_unit_0001",
          processing_status: "IGNORED_OUT_OF_ORDER",
          ack_status: "IGNORED_OUT_OF_ORDER",
          idempotent_replay: false,
          payment_id: null,
          registration_id: null,
          reconciled_from_payment_id: null,
          conflict_reason: null,
          compensation_status: null,
          provider_payment_intent_id: null,
          amount_cents: null,
          currency: null,
          alert_id: null,
          alert_summary_code: null,
          http_status: 200,
          should_trigger_refund: false,
          should_retry_refund: false,
          refund_idempotency_key: null,
          outbox_created: false,
        },
      ],
      rowCount: 1,
    });
    const procNull = await repo.processStripeWebhookEvent({
      event: extracted.event,
      correlationId: CORR_ID,
    });
    expect(procNull.paymentId).toBeNull();
    expect(procNull.amountCents).toBeNull();

    mockQuery.mockResolvedValueOnce({ rows: [], rowCount: 0 });
    mockQuery.mockResolvedValueOnce({ rows: [], rowCount: 0 });
    await expect(
      repo.processStripeWebhookEvent({ event: extracted.event, correlationId: CORR_ID }),
    ).rejects.toThrow("no row");

    // 3) markLateSettlementRefundInitiated non-null, null, and empty row
    mockQuery.mockResolvedValueOnce({ rows: [], rowCount: 0 });
    mockQuery.mockResolvedValueOnce({
      rows: [
        {
          webhook_event_id: EVT_ROW_ID,
          processing_status: "LATE_SETTLEMENT_REFUND_INITIATED",
          compensation_status: "REFUND_INITIATED",
          provider_refund_id: "re_1",
          refund_attempt_count: 1,
          transitioned: true,
        },
      ],
      rowCount: 1,
    });
    expect(
      (
        await repo.markLateSettlementRefundInitiated({
          webhookEventId: EVT_ROW_ID,
          providerRefundId: "re_1",
          correlationId: CORR_ID,
        })
      ).transitioned,
    ).toBe(true);

    mockQuery.mockResolvedValueOnce({ rows: [], rowCount: 0 });
    mockQuery.mockResolvedValueOnce({ rows: [], rowCount: 0 });
    await expect(
      repo.markLateSettlementRefundInitiated({
        webhookEventId: EVT_ROW_ID,
        providerRefundId: "re_1",
        correlationId: CORR_ID,
      }),
    ).rejects.toThrow("no row");

    // 4) recordWebhookCompensationFailure non-null and empty row
    mockQuery.mockResolvedValueOnce({ rows: [], rowCount: 0 });
    mockQuery.mockResolvedValueOnce({
      rows: [
        {
          webhook_event_id: EVT_ROW_ID,
          processing_status: "LATE_SETTLEMENT_CONFLICT",
          compensation_status: "MANUAL_INTERVENTION_REQUIRED",
          refund_attempt_count: 2,
          last_error_code: "charge_expired",
          updated: true,
        },
      ],
      rowCount: 1,
    });
    expect(
      (
        await repo.recordWebhookCompensationFailure({
          webhookEventId: EVT_ROW_ID,
          errorCode: "charge_expired",
          permanent: true,
          correlationId: CORR_ID,
        })
      ).compensationStatus,
    ).toBe("MANUAL_INTERVENTION_REQUIRED");

    mockQuery.mockResolvedValueOnce({ rows: [], rowCount: 0 });
    mockQuery.mockResolvedValueOnce({ rows: [], rowCount: 0 });
    await expect(
      repo.recordWebhookCompensationFailure({
        webhookEventId: EVT_ROW_ID,
        errorCode: "err",
        permanent: false,
        correlationId: CORR_ID,
      }),
    ).rejects.toThrow("no row");
  });
});
