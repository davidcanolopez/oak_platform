import { describe, expect, it, vi } from "vitest";
import { resolveStripeCheckoutConfig } from "@/modules/payments/infrastructure/stripe-checkout-config";
import { createStripeCheckoutGateway } from "@/modules/payments/infrastructure/stripe-checkout-gateway";

const FAKE_TEST_SECRET = ["sk", "test", "synthetic", "gwtest01"].join("_");
const FAKE_LIVE_SECRET = ["sk", "live", "synthetic", "gwlive01"].join("_");

describe("P4-005 Stripe checkout config and SDK adapter", () => {
  it("delegates config validation with shared isLiveStripeKey", () => {
    expect(
      resolveStripeCheckoutConfig({
        APP_ENV: "test",
        OAK_ENABLE_LIVE_PAYMENTS: "false",
        STRIPE_SECRET_KEY: FAKE_TEST_SECRET,
        NEXT_PUBLIC_APP_URL: "http://127.0.0.1:3000",
      }),
    ).toEqual({ ok: true, secretKey: FAKE_TEST_SECRET, appOrigin: "http://127.0.0.1:3000" });

    expect(
      resolveStripeCheckoutConfig({
        APP_ENV: "test",
        OAK_ENABLE_LIVE_PAYMENTS: "false",
        STRIPE_SECRET_KEY: FAKE_LIVE_SECRET,
        NEXT_PUBLIC_APP_URL: "http://127.0.0.1:3000",
      }),
    ).toEqual({ ok: false, reason: "live_key_detected" });
  });

  it("serializes create/retrieve/expire via stripe@23.1.0 with 0 PII and idempotency key", async () => {
    const calls: Array<{ url: string; method: string; headers: Headers; body: string }> = [];

    const mockFetch: typeof fetch = vi.fn(async (url, init) => {
      const headers = new Headers(init?.headers);
      const body = typeof init?.body === "string" ? init.body : "";
      calls.push({ url: String(url), method: init?.method ?? "GET", headers, body });
      return new Response(
        JSON.stringify({
          id: "cs_test_adapter_01",
          object: "checkout.session",
          status: calls.length === 3 ? "expired" : "open",
          mode: "payment",
          livemode: false,
          currency: "eur",
          amount_total: 2150,
          url: "https://checkout.stripe.com/c/pay/cs_test_adapter_01",
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    });

    const gateway = createStripeCheckoutGateway({
      secretKey: FAKE_TEST_SECRET,
      fetchFn: mockFetch,
      timeoutMs: 2_000,
    });

    const created = await gateway.createCheckoutSession({
      idempotencyKey: "reg:70000000-0000-4000-8000-000000000001:attempt:1",
      lineItems: [
        { name: "Trail — 15K", unitAmountCents: 2000, quantity: 1, currency: "eur" },
        { name: "Gastos de gestión OAK", unitAmountCents: 150, quantity: 1, currency: "eur" },
      ],
      metadata: {
        oak_registration_id: "70000000-0000-4000-8000-000000000001",
        oak_payment_id: "80000000-0000-4000-8000-000000000001",
        oak_event_id: "40000000-0000-4000-8000-000000000001",
        oak_event_modality_id: "50000000-0000-4000-8000-000000000001",
        oak_price_tier_id: "60000000-0000-4000-8000-000000000001",
        oak_attempt_key: "reg:70000000-0000-4000-8000-000000000001:attempt:1",
        oak_mode: "test",
      },
      successUrl:
        "http://127.0.0.1:3000/inscripciones/40000000-0000-4000-8000-000000000001/resultado?registrationId=70000000-0000-4000-8000-000000000001&session_id={CHECKOUT_SESSION_ID}",
      cancelUrl:
        "http://127.0.0.1:3000/inscripciones/40000000-0000-4000-8000-000000000001/pago?draftId=70000000-0000-4000-8000-000000000001&checkout=cancelled",
      expiresAtUnixSeconds: 1800001800,
    });

    expect(created).toEqual({
      id: "cs_test_adapter_01",
      status: "open",
      mode: "payment",
      livemode: false,
      currency: "eur",
      amountTotal: 2150,
      url: "https://checkout.stripe.com/c/pay/cs_test_adapter_01",
    });

    const createCall = calls[0];
    expect(createCall?.url).toContain("/v1/checkout/sessions");
    expect(createCall?.headers.get("idempotency-key")).toBe(
      "reg:70000000-0000-4000-8000-000000000001:attempt:1",
    );
    expect(createCall?.body).toContain("mode=payment");
    expect(createCall?.body).toContain("[unit_amount]=2000");
    expect(createCall?.body).toContain("[unit_amount]=150");
    expect(createCall?.body).not.toContain("customer_email");
    expect(createCall?.body).not.toContain("customer=");
    expect(createCall?.body).not.toContain("billing_address_collection");

    const controller = new AbortController();
    const retrieved = await gateway.retrieveCheckoutSession({
      sessionId: "cs_test_adapter_01",
      signal: controller.signal,
    });
    expect(retrieved.id).toBe("cs_test_adapter_01");

    await expect(
      gateway.expireCheckoutSession({ sessionId: "cs_test_adapter_01" }),
    ).resolves.toBeUndefined();
    expect(calls).toHaveLength(3);
  });

  it("aborts immediately on pre-aborted signal and times out hung fetch calls", async () => {
    const gateway = createStripeCheckoutGateway({
      secretKey: FAKE_TEST_SECRET,
      fetchFn: vi.fn<typeof fetch>((_url, init) => {
        return new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            reject(init.signal?.reason ?? new Error("aborted"));
          });
        });
      }),
      timeoutMs: 30,
    });

    const aborted = new AbortController();
    aborted.abort(new Error("caller-aborted"));
    await expect(
      gateway.retrieveCheckoutSession({
        sessionId: "cs_test_aborted_01",
        signal: aborted.signal,
      }),
    ).rejects.toThrow(/caller-aborted/);

    const emptyAbort = new AbortController();
    emptyAbort.abort();
    await expect(
      gateway.retrieveCheckoutSession({
        sessionId: "cs_test_aborted_02",
        signal: emptyAbort.signal,
      }),
    ).rejects.toThrow();

    await expect(
      gateway.retrieveCheckoutSession({
        sessionId: "cs_test_timeout_01",
      }),
    ).rejects.toThrow();
  });
});
