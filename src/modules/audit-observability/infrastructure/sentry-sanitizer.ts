import type * as Sentry from "@sentry/nextjs";
import type { ErrorEvent, EventHint } from "@sentry/nextjs";
import type { AppEnv } from "@/shared/env";

type SentryInitInput = Parameters<typeof Sentry.init>[0];
export type SentryTransactionEvent = Parameters<
  NonNullable<SentryInitInput["beforeSendTransaction"]>
>[0];
import {
  isSensitiveTelemetryKey,
  REDACTED_EMAIL,
  REDACTED_POSTGRES_URL,
  REDACTED_SECRET,
  REDACTED_VALUE,
  scrubAuditMetadata,
  scrubString,
  scrubUnknown,
} from "../domain/scrubber";
import { resolveAppEnvLabel } from "./logger";

const STRIPPED_SENTRY_HEADERS = new Set([
  "authorization",
  "cookie",
  "setcookie",
  "stripesignature",
  "xapikey",
  "xsupabaseauth",
  "xforwardedfor",
  "xrealip",
]);

function normalizeHeaderName(name: string): string {
  return name.replace(/[_-]/g, "").toLowerCase();
}

export function sanitizeRequestHeaders(
  headers: Record<string, string | string[] | undefined> | undefined,
): Record<string, string | string[]> {
  if (!headers || typeof headers !== "object") {
    return {};
  }

  const sanitizedEntries: Array<[string, string | string[]]> = [];
  for (const [key, value] of Object.entries(headers)) {
    if (value === undefined) {
      continue;
    }
    const normalized = normalizeHeaderName(key);
    if (STRIPPED_SENTRY_HEADERS.has(normalized) || isSensitiveTelemetryKey(key)) {
      continue;
    }

    if (Array.isArray(value)) {
      sanitizedEntries.push([key, value.map((item) => scrubString(item))]);
    } else if (typeof value === "string") {
      sanitizedEntries.push([key, scrubString(value)]);
    }
  }

  return Object.fromEntries(sanitizedEntries);
}

function isRedactedMarker(value: string): boolean {
  return (
    value.includes(REDACTED_VALUE) ||
    value.includes(REDACTED_EMAIL) ||
    value.includes(REDACTED_SECRET) ||
    value.includes(REDACTED_POSTGRES_URL)
  );
}

function sanitizeSentryRequest(request: ErrorEvent["request"]): ErrorEvent["request"] {
  if (!request || typeof request !== "object") {
    return undefined;
  }

  const cleanEntries: Array<[string, unknown]> = [];
  for (const [key, value] of Object.entries(request)) {
    if (key === "data" || key === "cookies" || key === "env") {
      continue;
    }
    if (key === "headers") {
      cleanEntries.push([
        "headers",
        sanitizeRequestHeaders(value as Record<string, string | string[] | undefined> | undefined),
      ]);
      continue;
    }
    if (key === "url" && typeof value === "string") {
      cleanEntries.push(["url", scrubString(value)]);
      continue;
    }
    if (key === "query_string") {
      cleanEntries.push(["query_string", scrubUnknown(value)]);
      continue;
    }
    cleanEntries.push([key, scrubUnknown(value)]);
  }

  return Object.fromEntries(cleanEntries) as ErrorEvent["request"];
}

function sanitizeSentryUser(user: ErrorEvent["user"]): ErrorEvent["user"] {
  if (!user || typeof user !== "object") {
    return undefined;
  }

  const rawId = user.id;
  if (rawId === undefined || rawId === null) {
    return undefined;
  }

  const scrubbedId = typeof rawId === "string" ? scrubString(rawId) : String(rawId);
  if (scrubbedId.length === 0 || isRedactedMarker(scrubbedId)) {
    return undefined;
  }

  return { id: scrubbedId };
}

function sanitizeSentryEventCore<T extends ErrorEvent | SentryTransactionEvent>(event: T): T {
  const scrubbedEntries: Array<[string, unknown]> = [];

  for (const [key, value] of Object.entries(event)) {
    if (value === undefined) {
      continue;
    }

    if (key === "request") {
      const cleanRequest = sanitizeSentryRequest(value as ErrorEvent["request"]);
      if (cleanRequest) {
        scrubbedEntries.push(["request", cleanRequest]);
      }
      continue;
    }

    if (key === "user") {
      const cleanUser = sanitizeSentryUser(value as ErrorEvent["user"]);
      if (cleanUser) {
        scrubbedEntries.push(["user", cleanUser]);
      }
      continue;
    }

    if (key === "message" || key === "transaction" || key === "server_name") {
      scrubbedEntries.push([key, typeof value === "string" ? scrubString(value) : value]);
      continue;
    }

    if (key === "extra") {
      scrubbedEntries.push(["extra", scrubAuditMetadata(value, { redactAllTelemetryKeys: true })]);
      continue;
    }

    if (key === "tags" && value && typeof value === "object") {
      const cleanTags = scrubAuditMetadata(value, { redactAllTelemetryKeys: true });
      scrubbedEntries.push(["tags", cleanTags]);
      continue;
    }

    if (
      key === "contexts" ||
      key === "logentry" ||
      key === "breadcrumbs" ||
      key === "exception" ||
      key === "spans"
    ) {
      scrubbedEntries.push([key, scrubUnknown(value, { redactAllTelemetryKeys: true })]);
      continue;
    }

    scrubbedEntries.push([key, scrubUnknown(value, { redactAllTelemetryKeys: true })]);
  }

  return Object.fromEntries(scrubbedEntries) as unknown as T;
}

export function beforeSendSentryEvent(event: ErrorEvent, _hint?: EventHint): ErrorEvent | null {
  return sanitizeSentryEventCore(event);
}

export function beforeSendSentryTransaction(
  event: SentryTransactionEvent,
  _hint?: EventHint,
): SentryTransactionEvent | null {
  return sanitizeSentryEventCore(event);
}

export interface SentryRuntimeConfig {
  readonly enabled: boolean;
  readonly dsn: string | undefined;
  readonly environment: AppEnv;
  readonly tracesSampleRate: number;
  readonly sendDefaultPii: false;
}

export function resolveSentryRuntimeConfig(
  rawEnv: Record<string, string | undefined> = process.env,
): SentryRuntimeConfig {
  const environment = resolveAppEnvLabel(rawEnv);
  const rawDsn = rawEnv.SENTRY_DSN?.trim();
  const dsn = rawDsn && rawDsn.length > 0 ? rawDsn : undefined;

  if (!dsn || environment === "local" || environment === "test") {
    return {
      enabled: false,
      dsn: undefined,
      environment,
      tracesSampleRate: 0,
      sendDefaultPii: false,
    };
  }

  const tracesSampleRate = environment === "production" ? 0.1 : 1.0;

  return {
    enabled: true,
    dsn,
    environment,
    tracesSampleRate,
    sendDefaultPii: false,
  };
}

export interface OakSentryInitOptions extends SentryRuntimeConfig {
  readonly beforeSend: typeof beforeSendSentryEvent;
  readonly beforeSendTransaction: typeof beforeSendSentryTransaction;
}

export function createSentryInitOptions(
  rawEnv: Record<string, string | undefined> = process.env,
): OakSentryInitOptions {
  const config = resolveSentryRuntimeConfig(rawEnv);
  return {
    ...config,
    beforeSend: beforeSendSentryEvent,
    beforeSendTransaction: beforeSendSentryTransaction,
  };
}

export interface SentryInitSdkOptions {
  readonly dsn: string;
  readonly environment: AppEnv;
  readonly tracesSampleRate: number;
  readonly sendDefaultPii: false;
  readonly beforeSend: typeof beforeSendSentryEvent;
  readonly beforeSendTransaction: typeof beforeSendSentryTransaction;
}

export function initializeSentryRuntime(
  initFn: (options: SentryInitSdkOptions) => unknown,
  rawEnv: Record<string, string | undefined> = process.env,
): boolean {
  const options = createSentryInitOptions(rawEnv);
  if (!options.enabled || !options.dsn) {
    return false;
  }

  try {
    initFn({
      dsn: options.dsn,
      environment: options.environment,
      tracesSampleRate: options.tracesSampleRate,
      sendDefaultPii: options.sendDefaultPii,
      beforeSend: options.beforeSend,
      beforeSendTransaction: options.beforeSendTransaction,
    });
    return true;
  } catch {
    // Non-blocking graceful degradation when Sentry SDK fails or endpoint is unreachable.
    return false;
  }
}
