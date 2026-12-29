import { describe, expect, it } from "vitest";
import {
  buildCheckoutLineItems,
  buildCheckoutReturnUrls,
  buildStripeCheckoutMetadata,
  computeCheckoutSessionExpiresAtUnix,
  evaluateCheckoutSessionSnapshot,
  hasForbiddenControlChars,
  hasForbiddenControlOrHtmlChars,
  isInFlightIdempotencyError,
  isValidRequiredCheckoutIdempotencyKey,
  isValidStripeCheckoutSessionId,
  isValidStripeCheckoutUrl,
  validateStripeCheckoutConfig,
} from "@/modules/payments/domain/payments";
import {
  CHECKOUT_PROVIDER_UNAVAILABLE_MESSAGE_ES,
  PaymentDomainError,
  checkoutProviderUnavailableError,
  mapPaymentRpcError,
  paymentConflictError,
  paymentMalformedRequestError,
  paymentNotFoundError,
  paymentSessionMismatchError,
  paymentValidationError,
} from "@/modules/payments/domain/payment-errors";
import {
  InitiateCheckoutRequestSchema,
  InitiateCheckoutResponseSchema,
} from "@/shared/contracts/payments";

const REG_ID = "70000000-0000-4000-8000-000000000010";
const PAY_ID = "80000000-0000-4000-8000-000000000010";
const EVENT_ID = "40000000-0000-4000-8000-000000000010";
const MOD_ID = "50000000-0000-4000-8000-000000000010";
const TIER_ID = "60000000-0000-4000-8000-000000000010";

const FAKE_TEST_SECRET = ["sk", "test", "synthetic", "domain01"].join("_");
const FAKE_LIVE_SECRET = ["sk", "live", "synthetic", "blocked1"].join("_");
const FAKE_LIVE_PUB = ["pk", "live", "synthetic", "blocked1"].join("_");
const FAKE_LIVE_WH = ["rk", "live", "synthetic", "blocked1"].join("_");
const FAKE_SHORT_SECRET = ["sk", "test", ""].join("_");
const isLiveMock = (v: string) =>
  ["sk_live_", "pk_live_", "rk_live_"].some((prefix) => v.trim().startsWith(prefix));

describe("P4-005 payments domain helpers", () => {
  it("validates control/html chars and required Idempotency-Key strictly", () => {
    expect(hasForbiddenControlChars("ok-value")).toBe(false);
    expect(hasForbiddenControlChars("bad\nvalue")).toBe(true);
    expect(hasForbiddenControlChars("bad\x7fvalue")).toBe(true);
    expect(hasForbiddenControlOrHtmlChars("ok-value")).toBe(false);
    expect(hasForbiddenControlOrHtmlChars("bad<tag>")).toBe(true);
    expect(hasForbiddenControlOrHtmlChars("bad>tag")).toBe(true);
    expect(hasForbiddenControlOrHtmlChars("bad\tvalue")).toBe(true);
    expect(hasForbiddenControlOrHtmlChars("bad\x7f")).toBe(true);

    expect(isValidRequiredCheckoutIdempotencyKey("  oak-checkout-key-0001  ")).toBe(true);
    expect(isValidRequiredCheckoutIdempotencyKey(null)).toBe(false);
    expect(isValidRequiredCheckoutIdempotencyKey("short")).toBe(false);
    expect(isValidRequiredCheckoutIdempotencyKey("a".repeat(161))).toBe(false);
    expect(isValidRequiredCheckoutIdempotencyKey("key\r\nheader-inject")).toBe(false);
    expect(isValidRequiredCheckoutIdempotencyKey("key<script>01")).toBe(false);
    expect(isValidRequiredCheckoutIdempotencyKey("key with spaces")).toBe(false);
    expect(isValidRequiredCheckoutIdempotencyKey("user@oak-demo.invalid")).toBe(false);
    expect(isValidRequiredCheckoutIdempotencyKey(["sk", "test", "secret1234"].join("_"))).toBe(
      false,
    );
  });

  it("validates Stripe test session IDs and exact checkout.stripe.com HTTPS URLs", () => {
    expect(isValidStripeCheckoutSessionId("cs_test_abc123_XYZ")).toBe(true);
    expect(isValidStripeCheckoutSessionId("cs_live_abc123")).toBe(false);
    expect(isValidStripeCheckoutSessionId("cs_test_bad-char")).toBe(false);
    expect(isValidStripeCheckoutSessionId(`cs_test_${"a".repeat(125)}`)).toBe(false);

    expect(isValidStripeCheckoutUrl("https://checkout.stripe.com/c/pay/cs_test_123")).toBe(true);
    expect(isValidStripeCheckoutUrl(null)).toBe(false);
    expect(isValidStripeCheckoutUrl("")).toBe(false);
    expect(isValidStripeCheckoutUrl("not-a-url")).toBe(false);
    expect(
      isValidStripeCheckoutUrl(["http", "://checkout.stripe.com/c/pay/cs_test_123"].join("")),
    ).toBe(false);
    expect(isValidStripeCheckoutUrl("https://checkout.stripe.com.evil.invalid/pay")).toBe(false);
    expect(isValidStripeCheckoutUrl("https://sub.checkout.stripe.com/pay")).toBe(false);
    expect(isValidStripeCheckoutUrl("https://checkout.stripe.com:8443/pay")).toBe(false);
    const checkoutUrlObj = new URL("https://checkout.stripe.com/pay");
    checkoutUrlObj.username = "demo";
    checkoutUrlObj.password = "tok";
    expect(checkoutUrlObj.username).toBe("demo");
    expect(checkoutUrlObj.password).toBe("tok");
    expect(isValidStripeCheckoutUrl(checkoutUrlObj.toString())).toBe(false);
    expect(isValidStripeCheckoutUrl(`https://checkout.stripe.com/${"a".repeat(2040)}`)).toBe(false);
  });

  it("validates Stripe checkout configuration fail-closed", () => {
    expect(
      validateStripeCheckoutConfig({
        appEnv: "local",
        enableLivePayments: "false",
        stripeSecretKey: FAKE_TEST_SECRET,
        stripePublishableKey: undefined,
        stripeWebhookSecret: undefined,
        appUrl: "http://127.0.0.1:3000",
        isLiveStripeKey: isLiveMock,
      }),
    ).toEqual({ ok: true, secretKey: FAKE_TEST_SECRET, appOrigin: "http://127.0.0.1:3000" });

    expect(
      validateStripeCheckoutConfig({
        appEnv: "staging",
        enableLivePayments: "false",
        stripeSecretKey: FAKE_TEST_SECRET,
        stripePublishableKey: "",
        stripeWebhookSecret: "",
        appUrl: "https://staging.oak-demo.invalid",
        isLiveStripeKey: isLiveMock,
      }),
    ).toEqual({
      ok: true,
      secretKey: FAKE_TEST_SECRET,
      appOrigin: "https://staging.oak-demo.invalid",
    });

    expect(
      validateStripeCheckoutConfig({
        appEnv: "production",
        enableLivePayments: "true",
        stripeSecretKey: FAKE_TEST_SECRET,
        stripePublishableKey: undefined,
        stripeWebhookSecret: undefined,
        appUrl: "https://oak-demo.invalid",
        isLiveStripeKey: isLiveMock,
      }),
    ).toEqual({ ok: false, reason: "live_payments_enabled" });

    for (const livePatch of [
      { stripeSecretKey: FAKE_LIVE_SECRET },
      { stripePublishableKey: FAKE_LIVE_PUB },
      { stripeWebhookSecret: FAKE_LIVE_WH },
    ]) {
      expect(
        validateStripeCheckoutConfig({
          appEnv: "test",
          enableLivePayments: "false",
          stripeSecretKey: FAKE_TEST_SECRET,
          stripePublishableKey: undefined,
          stripeWebhookSecret: undefined,
          appUrl: "http://127.0.0.1:3000",
          isLiveStripeKey: isLiveMock,
          ...livePatch,
        }),
      ).toEqual({ ok: false, reason: "live_key_detected" });
    }

    for (const badSecret of [
      undefined,
      FAKE_SHORT_SECRET,
      `${FAKE_TEST_SECRET} extra`,
      `${FAKE_TEST_SECRET}\n`,
      "invalid_prefix_12345",
    ]) {
      expect(
        validateStripeCheckoutConfig({
          appEnv: "test",
          enableLivePayments: "false",
          stripeSecretKey: badSecret,
          stripePublishableKey: undefined,
          stripeWebhookSecret: undefined,
          appUrl: "http://127.0.0.1:3000",
          isLiveStripeKey: isLiveMock,
        }),
      ).toEqual({ ok: false, reason: "missing_or_invalid_secret_key" });
    }

    const insecureStagingUrl = ["http", "://staging.oak-demo.invalid"].join("");
    const appUrlObj = new URL("https://oak-demo.invalid");
    appUrlObj.username = "demo";
    appUrlObj.password = "tok";
    expect(appUrlObj.username).toBe("demo");
    expect(appUrlObj.password).toBe("tok");
    const appUrlWithCreds = appUrlObj.toString();
    for (const badUrl of [
      undefined,
      "not-url",
      insecureStagingUrl,
      appUrlWithCreds,
      "https://oak-demo.invalid?foo=bar",
      "https://oak-demo.invalid#hash",
    ]) {
      expect(
        validateStripeCheckoutConfig({
          appEnv: badUrl === insecureStagingUrl ? "staging" : undefined,
          enableLivePayments: "false",
          stripeSecretKey: FAKE_TEST_SECRET,
          stripePublishableKey: undefined,
          stripeWebhookSecret: undefined,
          appUrl: badUrl,
          isLiveStripeKey: isLiveMock,
        }),
      ).toEqual({ ok: false, reason: "invalid_app_url" });
    }
  });

  it("builds exact EUR line items, return URLs, opaque metadata and expires_at", () => {
    expect(
      buildCheckoutLineItems({
        eventTitle: "Trail Cercedilla",
        modalityName: "15K",
        unitAmountCents: 2000,
        feeCents: 150,
        totalCents: 2150,
        currency: "EUR",
      }),
    ).toEqual([
      { name: "Trail Cercedilla — 15K", unitAmountCents: 2000, quantity: 1, currency: "eur" },
      { name: "Gastos de gestión OAK", unitAmountCents: 150, quantity: 1, currency: "eur" },
    ]);

    expect(
      buildCheckoutLineItems({
        eventTitle: "Trail",
        modalityName: "10K",
        unitAmountCents: 1500,
        feeCents: 0,
        totalCents: 1500,
        currency: "EUR",
      }),
    ).toHaveLength(1);

    expect(
      buildCheckoutLineItems({
        eventTitle: "Trail",
        modalityName: "10K",
        unitAmountCents: 0,
        feeCents: 100,
        totalCents: 100,
        currency: "EUR",
      }),
    ).toEqual([
      { name: "Gastos de gestión OAK", unitAmountCents: 100, quantity: 1, currency: "eur" },
    ]);

    expect(() =>
      buildCheckoutLineItems({
        eventTitle: "Trail",
        modalityName: "10K",
        unitAmountCents: 0,
        feeCents: 0,
        totalCents: 0,
        currency: "EUR",
      }),
    ).toThrow(/Invalid EUR checkout pricing/);

    expect(() =>
      buildCheckoutLineItems({
        eventTitle: "Trail",
        modalityName: "10K",
        unitAmountCents: 1000,
        feeCents: 100,
        totalCents: 1200,
        currency: "EUR",
      }),
    ).toThrow(/Invalid EUR checkout pricing/);

    expect(
      buildCheckoutReturnUrls({
        appOrigin: "https://oak-demo.invalid",
        eventId: EVENT_ID,
        registrationId: REG_ID,
      }),
    ).toEqual({
      successUrl: `https://oak-demo.invalid/inscripciones/${EVENT_ID}/resultado?registrationId=${REG_ID}&session_id={CHECKOUT_SESSION_ID}`,
      cancelUrl: `https://oak-demo.invalid/inscripciones/${EVENT_ID}/pago?draftId=${REG_ID}&checkout=cancelled`,
    });

    expect(
      buildStripeCheckoutMetadata({
        registrationId: REG_ID,
        paymentId: PAY_ID,
        eventId: EVENT_ID,
        eventModalityId: MOD_ID,
        priceTierId: TIER_ID,
        attemptIdempotencyKey: `reg:${REG_ID}:attempt:1`,
      }),
    ).toEqual({
      oak_registration_id: REG_ID,
      oak_payment_id: PAY_ID,
      oak_event_id: EVENT_ID,
      oak_event_modality_id: MOD_ID,
      oak_price_tier_id: TIER_ID,
      oak_attempt_key: `reg:${REG_ID}:attempt:1`,
      oak_mode: "test",
    });

    const now = new Date("2026-12-29T12:00:00.000Z");
    expect(computeCheckoutSessionExpiresAtUnix(now)).toBe(Math.floor(now.getTime() / 1000) + 1800);
  });

  it("evaluates Stripe session snapshots and in-flight idempotency errors", () => {
    const base = {
      id: "cs_test_session_01",
      status: "open",
      mode: "payment",
      livemode: false,
      currency: "eur",
      amountTotal: 2150,
      url: "https://checkout.stripe.com/c/pay/cs_test_session_01",
    };

    expect(
      evaluateCheckoutSessionSnapshot(base, { sessionId: base.id, amountCents: 2150 }),
    ).toEqual({
      kind: "open",
      checkoutUrl: base.url,
    });
    expect(evaluateCheckoutSessionSnapshot(base, { amountCents: 2150 })).toEqual({
      kind: "open",
      checkoutUrl: base.url,
    });
    expect(
      evaluateCheckoutSessionSnapshot({ ...base, status: "complete" }, { amountCents: 2150 }),
    ).toEqual({ kind: "complete" });
    expect(
      evaluateCheckoutSessionSnapshot({ ...base, status: "expired" }, { amountCents: 2150 }),
    ).toEqual({ kind: "invalid" });
    expect(
      evaluateCheckoutSessionSnapshot(
        { ...base, url: "https://evil.invalid" },
        { amountCents: 2150 },
      ),
    ).toEqual({ kind: "invalid" });
    expect(
      evaluateCheckoutSessionSnapshot({ ...base, livemode: true }, { amountCents: 2150 }),
    ).toEqual({ kind: "invalid" });
    expect(
      evaluateCheckoutSessionSnapshot({ ...base, amountTotal: 999 }, { amountCents: 2150 }),
    ).toEqual({ kind: "invalid" });
    expect(
      evaluateCheckoutSessionSnapshot(base, { sessionId: "cs_test_other", amountCents: 2150 }),
    ).toEqual({ kind: "invalid" });
    expect(
      evaluateCheckoutSessionSnapshot({ ...base, currency: null }, { amountCents: 2150 }),
    ).toEqual({ kind: "invalid" });

    expect(isInFlightIdempotencyError(null)).toBe(false);
    expect(isInFlightIdempotencyError("oops")).toBe(false);
    expect(isInFlightIdempotencyError({ type: "StripeIdempotencyError" })).toBe(true);
    expect(isInFlightIdempotencyError({ rawType: "idempotency_error" })).toBe(true);
    expect(isInFlightIdempotencyError({ code: "idempotency_error" })).toBe(true);
    expect(isInFlightIdempotencyError({ statusCode: 409 })).toBe(true);
    expect(isInFlightIdempotencyError({ statusCode: 500, type: "StripeAPIError" })).toBe(false);
  });

  it("maps payment errors, RPC errors and Zod contracts strictly", () => {
    expect(paymentMalformedRequestError()).toBeInstanceOf(PaymentDomainError);
    expect(paymentValidationError([])).toMatchObject({ httpStatus: 422, code: "VALIDATION_ERROR" });
    expect(paymentConflictError()).toMatchObject({ httpStatus: 409, code: "CONFLICT" });
    expect(paymentNotFoundError()).toMatchObject({ httpStatus: 404, code: "PAYMENT_NOT_FOUND" });
    expect(paymentSessionMismatchError()).toMatchObject({
      httpStatus: 409,
      code: "PAYMENT_SESSION_MISMATCH",
    });
    expect(checkoutProviderUnavailableError()).toMatchObject({
      httpStatus: 503,
      code: "CHECKOUT_PROVIDER_UNAVAILABLE",
      userMessageEs: CHECKOUT_PROVIDER_UNAVAILABLE_MESSAGE_ES,
    });

    expect(
      mapPaymentRpcError({ code: "23505", message: "OAK_PAYMENT_REQUIRES_ACTION: active" }),
    ).toMatchObject({ httpStatus: 409, code: "CONFLICT" });
    expect(
      mapPaymentRpcError({ code: "23505", message: "OAK_PAYMENT_SESSION_MISMATCH: diff" }),
    ).toMatchObject({ httpStatus: 409, code: "PAYMENT_SESSION_MISMATCH" });
    expect(
      mapPaymentRpcError({ code: "P0002", message: "OAK_PAYMENT_NOT_FOUND: missing" }),
    ).toMatchObject({ httpStatus: 404, code: "PAYMENT_NOT_FOUND" });
    expect(
      mapPaymentRpcError({
        code: "23505",
        constraint: "payments_checkout_session_active_uidx",
        message: "duplicate key",
      }),
    ).toMatchObject({ httpStatus: 409, code: "PAYMENT_SESSION_MISMATCH" });
    expect(
      mapPaymentRpcError({
        code: "23505",
        constraint: "payments_active_registration_uidx",
        message: "duplicate key",
      }),
    ).toMatchObject({ httpStatus: 409, code: "CONFLICT" });
    expect(
      mapPaymentRpcError({ code: "23514", message: "OAK_PAYMENT_ALREADY_SETTLED: paid" }),
    ).toMatchObject({ httpStatus: 409, code: "PAYMENT_ALREADY_SETTLED" });
    expect(mapPaymentRpcError({ code: "XX000", message: "unknown" })).toBeNull();

    expect(
      InitiateCheckoutRequestSchema.parse({ knownPriceTierId: TIER_ID.toUpperCase() }),
    ).toEqual({ knownPriceTierId: TIER_ID });
    expect(
      InitiateCheckoutRequestSchema.safeParse({ knownPriceTierId: TIER_ID, amountCents: 1 })
        .success,
    ).toBe(false);

    expect(
      InitiateCheckoutResponseSchema.parse({
        registrationId: REG_ID.toUpperCase(),
        paymentId: PAY_ID.toUpperCase(),
        status: "PENDING_PAYMENT",
        paymentStatus: "CREATED",
        mode: "test",
        checkoutUrl: "https://checkout.stripe.com/c/pay/cs_test_123",
        reservedUntilUtc: "2026-12-29T12:15:00.000Z",
        pricing: { unitAmountCents: 2000, feeCents: 150, totalCents: 2150, currency: "EUR" },
      }).registrationId,
    ).toBe(REG_ID);
  });
});
