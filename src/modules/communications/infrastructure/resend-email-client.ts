/**
 * ONLY module in OAK allowed to import the `resend` SDK (P4-010 / UC-COM-01, P5-011 / UC-COM-02..04).
 * Enforces single-attempt dispatch (maxRetries: 0), <= 5_000 ms timeout budget with AbortSignal,
 * Idempotency-Key header (`confirm:<registration_id>` or `briefing:<batch_id>:<recipient_user_id>`),
 * on-the-fly in-memory HTML escaping for briefings, and zero PII/key leakage in errors.
 */
import { Resend } from "resend";
import {
  renderBriefingEmailEs,
  type BriefingEmailClient,
  type SendBriefingEmailRequest,
} from "../domain/briefing-outbox";
import {
  CONFIRMATION_EMAIL_TIMEOUT_MS,
  classifyEmailProviderError,
  type ConfirmationEmailClient,
  type SendConfirmationEmailRequest,
  type SendConfirmationEmailResponse,
} from "../domain/confirmation-outbox";

export const RESEND_MAX_RETRIES = 0 as const;

export interface ResendEmailsSendResult {
  readonly data: { readonly id: string } | null;
  readonly error: {
    readonly name?: string | null;
    readonly statusCode?: number | null;
  } | null;
}

export interface ResendSdkLike {
  readonly emails: {
    send(
      payload: {
        readonly from: string;
        readonly to: string;
        readonly subject: string;
        readonly html: string;
        readonly text: string;
      },
      options: {
        readonly idempotencyKey: string;
        readonly signal: AbortSignal;
      },
    ): Promise<ResendEmailsSendResult>;
  };
}

export interface CreateResendEmailClientOptions {
  readonly apiKey?: string;
  readonly timeoutMs?: number;
  readonly sdkClient?: ResendSdkLike;
}

function buildTimeoutError(timeoutMs: number): Error {
  const error = new Error(`Resend request timed out after ${String(timeoutMs)}ms.`);
  error.name = "TimeoutError";
  return error;
}

function isAbortLikeError(error: unknown): boolean {
  if (!error || typeof error !== "object") {
    return false;
  }
  const errName = (error as { name?: unknown }).name;
  return errName === "TimeoutError" || errName === "AbortError";
}

function resolveStatusCode(error: unknown): number | null {
  if (!error || typeof error !== "object") {
    return null;
  }
  const raw = (error as { statusCode?: unknown }).statusCode;
  return typeof raw === "number" && Number.isInteger(raw) ? raw : null;
}

function resolveErrorName(error: unknown): string | null {
  if (!error || typeof error !== "object") {
    return null;
  }
  const raw = (error as { name?: unknown }).name;
  return typeof raw === "string" && raw.length > 0 ? raw : null;
}

export function createResendEmailClient(
  options: CreateResendEmailClientOptions,
): ConfirmationEmailClient & BriefingEmailClient {
  const timeoutMs = options.timeoutMs ?? CONFIRMATION_EMAIL_TIMEOUT_MS;
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > CONFIRMATION_EMAIL_TIMEOUT_MS) {
    throw new Error(
      `Resend client timeoutMs must be an integer between 1 and ${String(CONFIRMATION_EMAIL_TIMEOUT_MS)}.`,
    );
  }

  let sdk: ResendSdkLike;
  if (options.sdkClient) {
    sdk = options.sdkClient;
  } else {
    const apiKey = options.apiKey?.trim() ?? "";
    if (apiKey.length === 0) {
      throw new Error("RESEND_API_KEY is required to construct Resend email client.");
    }
    sdk = new Resend(apiKey);
  }

  async function dispatchSingleEmail(
    request: SendConfirmationEmailRequest,
  ): Promise<SendConfirmationEmailResponse> {
    const controller = new AbortController();
    let timerId: ReturnType<typeof setTimeout> | undefined;
    let timedOut = false;

    const onCallerAbort = (): void => {
      timedOut = true;
      controller.abort(request.signal?.reason ?? buildTimeoutError(timeoutMs));
    };

    if (request.signal?.aborted) {
      return {
        ok: false,
        ...classifyEmailProviderError({ timedOut: true }),
      };
    }
    request.signal?.addEventListener("abort", onCallerAbort, { once: true });

    const timeoutPromise = new Promise<never>((_resolve, reject) => {
      timerId = setTimeout(() => {
        timedOut = true;
        const timeoutError = buildTimeoutError(timeoutMs);
        controller.abort(timeoutError);
        reject(timeoutError);
      }, timeoutMs);
    });

    try {
      // resend@6.39.0 performs zero internal retries (RESEND_MAX_RETRIES === 0).
      const sendPromise = sdk.emails.send(
        {
          from: request.from,
          to: request.to,
          subject: request.subject,
          html: request.html,
          text: request.text,
        },
        {
          idempotencyKey: request.idempotencyKey,
          signal: controller.signal,
        },
      );

      const result = await Promise.race([sendPromise, timeoutPromise]);

      if (timedOut || controller.signal.aborted) {
        return {
          ok: false,
          ...classifyEmailProviderError({ timedOut: true }),
        };
      }

      if (result.error) {
        const classified = classifyEmailProviderError({
          statusCode: result.error.statusCode ?? null,
          name: result.error.name ?? null,
          timedOut: false,
        });
        return {
          ok: false,
          ...classified,
        };
      }

      const rawId = result.data?.id;
      const messageId = typeof rawId === "string" ? rawId.trim() : "";
      if (messageId.length === 0 || messageId.length > 128) {
        return {
          ok: false,
          errorCode: "PROVIDER_INVALID_RESPONSE",
          permanent: false,
        };
      }

      return {
        ok: true,
        providerMessageId: messageId,
      };
    } catch (error) {
      const classified = classifyEmailProviderError({
        statusCode: resolveStatusCode(error),
        name: resolveErrorName(error),
        timedOut: timedOut || controller.signal.aborted || isAbortLikeError(error),
      });
      return {
        ok: false,
        ...classified,
      };
    } finally {
      if (timerId !== undefined) {
        clearTimeout(timerId);
      }
      request.signal?.removeEventListener("abort", onCallerAbort);
    }
  }

  return {
    async sendConfirmationEmail(
      request: SendConfirmationEmailRequest,
    ): Promise<SendConfirmationEmailResponse> {
      return dispatchSingleEmail(request);
    },

    async sendBriefingEmail(
      request: SendBriefingEmailRequest,
    ): Promise<SendConfirmationEmailResponse> {
      // Renders escaped HTML strictly in memory on the fly; zero HTML persisted.
      const rendered = renderBriefingEmailEs({
        subjectText: request.subjectText,
        bodyText: request.bodyText,
        eventTitle: request.eventTitle,
        modalityName: request.modalityName,
        eventLocationName: request.eventLocationName,
        eventMunicipality: request.eventMunicipality,
        eventStartsAtUtc: request.eventStartsAtUtc,
        eventTimezone: request.eventTimezone,
        appUrl: request.appUrl,
        appEnv: request.appEnv,
      });

      return dispatchSingleEmail({
        from: request.from,
        to: request.to,
        subject: rendered.subject,
        html: rendered.html,
        text: rendered.text,
        idempotencyKey: request.idempotencyKey,
        signal: request.signal,
      });
    },
  };
}
