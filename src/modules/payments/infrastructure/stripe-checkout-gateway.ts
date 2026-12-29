import { AsyncLocalStorage } from "node:async_hooks";
import Stripe from "stripe";
import {
  CHECKOUT_PROVIDER_TIMEOUT_MS,
  type CreateStripeCheckoutSessionInput,
  type ExpireStripeCheckoutSessionInput,
  type RetrieveStripeCheckoutSessionInput,
  type StripeCheckoutGateway,
  type StripeCheckoutSessionSnapshot,
} from "../domain/payments";

export interface CreateStripeCheckoutGatewayOptions {
  readonly secretKey: string;
  readonly fetchFn?: typeof fetch;
  readonly timeoutMs?: number;
}

function toSessionSnapshot(session: Stripe.Checkout.Session): StripeCheckoutSessionSnapshot {
  return {
    id: session.id,
    status: session.status,
    mode: session.mode,
    livemode: session.livemode,
    currency: session.currency,
    amountTotal: session.amount_total,
    url: session.url,
  };
}

function buildTimeoutError(timeoutMs: number): Error {
  const err = new Error(`Stripe checkout request timed out after ${String(timeoutMs)}ms.`);
  err.name = "TimeoutError";
  return err;
}

export function createStripeCheckoutGateway(
  options: CreateStripeCheckoutGatewayOptions,
): StripeCheckoutGateway {
  const timeoutMs = options.timeoutMs ?? CHECKOUT_PROVIDER_TIMEOUT_MS;
  const baseFetch = options.fetchFn ?? globalThis.fetch;
  const signalStore = new AsyncLocalStorage<AbortSignal>();

  const wrappedFetch: typeof fetch = (url, init) => {
    const externalSignal = signalStore.getStore();
    let combinedSignal: AbortSignal | null | undefined = init?.signal;
    if (externalSignal && init?.signal) {
      combinedSignal = AbortSignal.any([init.signal, externalSignal]);
    } else if (externalSignal) {
      combinedSignal = externalSignal;
    }
    return baseFetch(url, {
      ...init,
      ...(combinedSignal ? { signal: combinedSignal } : {}),
    });
  };

  const stripe = new Stripe(options.secretKey, {
    timeout: timeoutMs,
    maxNetworkRetries: 0,
    httpClient: Stripe.createFetchHttpClient(wrappedFetch),
  });

  async function runWithAbortBudget<T>(
    callerSignal: AbortSignal | undefined,
    fn: () => Promise<T>,
  ): Promise<T> {
    if (callerSignal?.aborted) {
      throw callerSignal.reason ?? buildTimeoutError(timeoutMs);
    }

    const timeoutController = new AbortController();
    const timerId = setTimeout(() => {
      timeoutController.abort(buildTimeoutError(timeoutMs));
    }, timeoutMs);

    const combinedSignal = callerSignal
      ? AbortSignal.any([callerSignal, timeoutController.signal])
      : timeoutController.signal;

    try {
      return await signalStore.run(combinedSignal, fn);
    } finally {
      clearTimeout(timerId);
    }
  }

  return {
    async createCheckoutSession(
      input: CreateStripeCheckoutSessionInput,
    ): Promise<StripeCheckoutSessionSnapshot> {
      const session = await runWithAbortBudget(input.signal, () =>
        stripe.checkout.sessions.create(
          {
            mode: "payment",
            line_items: input.lineItems.map((item) => ({
              quantity: item.quantity,
              price_data: {
                currency: item.currency,
                unit_amount: item.unitAmountCents,
                product_data: {
                  name: item.name,
                },
              },
            })),
            metadata: {
              oak_registration_id: input.metadata.oak_registration_id,
              oak_payment_id: input.metadata.oak_payment_id,
              oak_event_id: input.metadata.oak_event_id,
              oak_event_modality_id: input.metadata.oak_event_modality_id,
              oak_price_tier_id: input.metadata.oak_price_tier_id,
              oak_attempt_key: input.metadata.oak_attempt_key,
              oak_mode: input.metadata.oak_mode,
            },
            success_url: input.successUrl,
            cancel_url: input.cancelUrl,
            expires_at: input.expiresAtUnixSeconds,
          },
          {
            idempotencyKey: input.idempotencyKey,
            timeout: timeoutMs,
            maxNetworkRetries: 0,
          },
        ),
      );
      return toSessionSnapshot(session);
    },

    async retrieveCheckoutSession(
      input: RetrieveStripeCheckoutSessionInput,
    ): Promise<StripeCheckoutSessionSnapshot> {
      const session = await runWithAbortBudget(input.signal, () =>
        stripe.checkout.sessions.retrieve(
          input.sessionId,
          {},
          {
            timeout: timeoutMs,
            maxNetworkRetries: 0,
          },
        ),
      );
      return toSessionSnapshot(session);
    },

    async expireCheckoutSession(input: ExpireStripeCheckoutSessionInput): Promise<void> {
      await runWithAbortBudget(input.signal, () =>
        stripe.checkout.sessions.expire(
          input.sessionId,
          {},
          {
            timeout: timeoutMs,
            maxNetworkRetries: 0,
          },
        ),
      );
    },
  };
}
