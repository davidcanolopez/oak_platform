import { APP_ENVS, type AppEnv } from "@/shared/env";
import { scrubAuditMetadata, scrubString } from "../domain/scrubber";

export const CORRELATION_ID_HEADER = "x-oak-correlation-id";
export const CORRELATION_ID_ALIAS_HEADER = "x-correlation-id";

const UUID_V4_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type LogLevel = "debug" | "info" | "warn" | "error";

export interface StructuredLogEntry {
  readonly timestampUtc: string;
  readonly level: LogLevel;
  readonly event: string;
  readonly correlationId: string;
  readonly appEnv: AppEnv;
  readonly metadataSafe: Record<string, unknown>;
}

export interface EmitStructuredLogInput {
  readonly level?: LogLevel;
  readonly event: string;
  readonly correlationId?: string | null;
  readonly appEnv?: AppEnv;
  readonly metadataSafe?: Record<string, unknown>;
  readonly timestampUtc?: string;
}

export type HeaderBag =
  | Headers
  | Readonly<Record<string, string | readonly string[] | undefined>>
  | string
  | null
  | undefined;

export function isValidCorrelationId(value: unknown): value is string {
  return typeof value === "string" && UUID_V4_REGEX.test(value.trim());
}

export function generateCorrelationId(): string {
  return globalThis.crypto.randomUUID().toLowerCase();
}

function readHeaderValue(headers: HeaderBag, targetName: string): string | undefined {
  if (!headers || typeof headers === "string") {
    return undefined;
  }

  if (typeof (headers as Headers).get === "function") {
    return (headers as Headers).get(targetName) ?? undefined;
  }

  const normalizedTarget = targetName.toLowerCase();
  for (const [key, rawValue] of Object.entries(headers)) {
    if (key.toLowerCase() !== normalizedTarget) {
      continue;
    }
    if (typeof rawValue === "string") {
      return rawValue;
    }
    if (Array.isArray(rawValue) && typeof rawValue[0] === "string") {
      return rawValue[0];
    }
  }

  return undefined;
}

export function resolveCorrelationId(source?: HeaderBag): string {
  if (typeof source === "string") {
    return isValidCorrelationId(source) ? source.trim().toLowerCase() : generateCorrelationId();
  }

  const primary = readHeaderValue(source, CORRELATION_ID_HEADER);
  if (isValidCorrelationId(primary)) {
    return primary.trim().toLowerCase();
  }

  const alias = readHeaderValue(source, CORRELATION_ID_ALIAS_HEADER);
  if (isValidCorrelationId(alias)) {
    return alias.trim().toLowerCase();
  }

  return generateCorrelationId();
}

export function resolveAppEnvLabel(
  rawEnv: Record<string, string | undefined> = process.env,
): AppEnv {
  const candidate = rawEnv.APP_ENV?.trim();
  if (candidate && (APP_ENVS as readonly string[]).includes(candidate)) {
    return candidate as AppEnv;
  }
  const nodeEnv = rawEnv.NODE_ENV?.trim();
  if (nodeEnv === "test") {
    return "test";
  }
  if (nodeEnv === "production") {
    return "production";
  }
  return "local";
}

export function createStructuredLogEntry(input: EmitStructuredLogInput): StructuredLogEntry {
  const correlationId = resolveCorrelationId(input.correlationId);
  const appEnv = input.appEnv ?? resolveAppEnvLabel();
  const timestampUtc =
    input.timestampUtc && !Number.isNaN(Date.parse(input.timestampUtc))
      ? input.timestampUtc
      : new Date().toISOString();

  return {
    timestampUtc,
    level: input.level ?? "info",
    event: scrubString(input.event),
    correlationId,
    appEnv,
    metadataSafe: scrubAuditMetadata(input.metadataSafe ?? {}, { redactAllTelemetryKeys: true }),
  };
}

export type LogLineSink = (line: string) => void;

interface WritableLike {
  write?: (chunk: string) => unknown;
}

function defaultStdoutSink(line: string): void {
  if (typeof process !== "undefined") {
    const stdout = Reflect.get(process, "stdout") as WritableLike | undefined;
    if (stdout && typeof stdout.write === "function") {
      stdout.write(`${line}\n`);
      return;
    }
  }
  console.info(line);
}

export function emitStructuredLog(
  input: EmitStructuredLogInput,
  sink: LogLineSink = defaultStdoutSink,
): StructuredLogEntry {
  const entry = createStructuredLogEntry(input);
  sink(JSON.stringify(entry));
  return entry;
}
