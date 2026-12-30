import { AsyncLocalStorage } from "node:async_hooks";
import Stripe from "stripe";
import {
  STRIPE_WEBHOOK_TIMEOUT_MS,
  STRIPE_WEBHOOK_TOLERANCE_SECONDS,
  type CreateStripeRefundInput,
  type CreateStripeRefundResult,
  type StripeWebhookGateway,
  type VerifiedStripeWebhookEvent,
  type VerifyStripeWebhookInput,
} from "../domain/webhook-policy";

export interface CreateStripeWebhookGatewayOptions {
  readonly secretKey?: string | null;
  readonly fetchFn?: typeof fetch;
  readonly timeoutMs?: number;
}

function buildTimeoutError(timeoutMs: number): Error {
  const err = new Error(`Stripe refund request timed out after ${String(timeoutMs)}ms.`);
  err.name = "TimeoutError";
  return err;
}

export function createStripeWebhookGateway(
  options: CreateStripeWebhookGatewayOptions = {},
): StripeWebhookGateway {
  const timeoutMs = options.timeoutMs ?? STRIPE_WEBHOOK_TIMEOUT_MS;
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

  const stripe = options.secretKey
    ? new Stripe(options.secretKey, {
        timeout: timeoutMs,
        maxNetworkRetries: 0,
        httpClient: Stripe.createFetchHttpClient(wrappedFetch),
      })
    : null;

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
    verifyAndConstructEvent(input: VerifyStripeWebhookInput): VerifiedStripeWebhookEvent {
      const event = Stripe.webhooks.constructEvent(
        input.rawBody,
        input.signatureHeader,
        input.webhookSecret,
        input.toleranceSeconds ?? STRIPE_WEBHOOK_TOLERANCE_SECONDS,
        undefined,
        input.receivedAtUnixSeconds,
      );
      return {
        id: event.id,
        type: event.type,
        livemode: event.livemode,
        data: {
          object: event.data.object as unknown as Record<string, unknown>,
        },
      };
    },

    async createRefund(input: CreateStripeRefundInput): Promise<CreateStripeRefundResult> {
      if (!stripe) {
        const missingKeyError = new Error("Stripe test secret key is not configured for refunds.");
        missingKeyError.name = "STRIPE_REFUND_KEY_MISSING";
        throw missingKeyError;
      }

      const refund = await runWithAbortBudget(input.signal, () =>
        stripe.refunds.create(
          {
            payment_intent: input.paymentIntentId,
            amount: input.amountCents,
          },
          {
            idempotencyKey: input.idempotencyKey,
            timeout: timeoutMs,
            maxNetworkRetries: 0,
          },
        ),
      );
      return {
        id: refund.id,
        status: refund.status,
      };
    },
  };
}
