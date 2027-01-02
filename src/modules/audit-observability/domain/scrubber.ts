/**
 * SEC-CTRL-07: Deep recursive PII and secret scrubber for AuditLogEntry.metadataSafe,
 * structured logs and telemetry payloads. Pure domain TypeScript (no env/framework imports).
 */

export const FORBIDDEN_AUDIT_METADATA_KEYS = [
  "email",
  "fullName",
  "full_name",
  "phone",
  "birthDate",
  "birth_date",
  "emergencyContact",
  "documentNumber",
  "document_number",
  "password",
  "password_hash",
  "invited_email",
  "invitation_token",
  "access_token",
  "refresh_token",
  "stripeSignature",
  "stripe_signature",
  "token",
  "dni",
  "athleteEmail",
  "participantEmail",
  "participantName",
  "emergency_contact",
] as const;

const EXTRA_SENSITIVE_TELEMETRY_KEYS = [
  "authorization",
  "cookie",
  "cookies",
  "set_cookie",
  "x_api_key",
  "api_key",
  "secret",
  "client_secret",
  "private_key",
  "service_role_key",
  "stripe_secret_key",
  "stripe_webhook_secret",
  "resend_api_key",
  "sentry_auth_token",
  "database_url",
  "migration_database_url",
  "dsn",
  "bearer",
  "jwt",
  "session",
  "session_id",
  "csrf_token",
  "ssn",
  "nie",
  "passport",
  "name",
  "first_name",
  "last_name",
  "surname",
  "user_name",
  "display_name",
  "athlete_name",
  "runner_name",
  "contact_name",
  "nombre",
  "apellidos",
  "telefono",
  "fecha_nacimiento",
  "document_type",
  "identity_document",
  "ip_address",
  "client_ip",
  "x_forwarded_for",
  "x_real_ip",
] as const;

export const ALLOWED_SYNTHETIC_EMAIL_SUFFIXES = [".invalid", ".example", ".test"] as const;

export const REDACTED_VALUE = "[REDACTED]";
export const REDACTED_EMAIL = "[REDACTED_EMAIL]";
export const REDACTED_SECRET = "[REDACTED_SECRET]";
export const REDACTED_POSTGRES_URL = "[REDACTED_POSTGRES_URL]";
export const CIRCULAR_REF_MARKER = "[CIRCULAR]";
export const MAX_DEPTH_MARKER = "[MAX_DEPTH]";

const PROTOTYPE_POLLUTION_KEYS = new Set(["__proto__", "constructor", "prototype"]);

export function normalizeSensitiveKey(key: string): string {
  return key.replace(/[_-]/g, "").toLowerCase();
}

const FORBIDDEN_AUDIT_KEY_SET = new Set(
  FORBIDDEN_AUDIT_METADATA_KEYS.map((key) => normalizeSensitiveKey(key)),
);

const SENSITIVE_TELEMETRY_KEY_SET = new Set([
  ...FORBIDDEN_AUDIT_KEY_SET,
  ...EXTRA_SENSITIVE_TELEMETRY_KEYS.map((key) => normalizeSensitiveKey(key)),
]);

export function isForbiddenAuditKey(key: string): boolean {
  return FORBIDDEN_AUDIT_KEY_SET.has(normalizeSensitiveKey(key));
}

export function isSensitiveTelemetryKey(key: string): boolean {
  return SENSITIVE_TELEMETRY_KEY_SET.has(normalizeSensitiveKey(key));
}

export function isAllowedSyntheticEmail(email: string): boolean {
  const atIndex = email.lastIndexOf("@");
  if (atIndex === -1) {
    return false;
  }
  const domain = email
    .slice(atIndex + 1)
    .trim()
    .toLowerCase();
  return ALLOWED_SYNTHETIC_EMAIL_SUFFIXES.some((suffix) => domain.endsWith(suffix));
}

const EMAIL_PATTERN = /(?<![/\w.-])[A-Za-z0-9._%+-]+@(?!\d+\.\d+)[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;
const QUERY_SECRET_PATTERN =
  /([?&](?:token|access_token|refresh_token|invitation_token|secret|password|api_key|apikey|stripe_signature|signature|email|dni|code)=)([^&#\s"']+)/gi;
const DNI_NIE_PATTERN =
  /(?<![0-9A-Za-z-])(?:\d{8}|[XYZxyz]\d{7})[- ]?[A-HJ-NP-TV-Za-hj-np-tv-z](?![0-9A-Za-z-])/g;

interface SecretReplacementRule {
  readonly tag: string;
  readonly regex: RegExp;
  readonly replace: () => string;
}

const SECRET_RULES: readonly SecretReplacementRule[] = [
  {
    tag: "pem_private_key",
    regex: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g,
    replace: () => REDACTED_SECRET,
  },
  {
    tag: "pem_private_key_header",
    regex: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/g,
    replace: () => REDACTED_SECRET,
  },
  {
    tag: "postgres_url",
    regex: /postgres(?:ql)?:\/\/[^\s"'<>]+/gi,
    replace: () => REDACTED_POSTGRES_URL,
  },
  {
    tag: "stripe_key",
    regex: /\b(?:sk|pk|rk)_(?:live|test)_[A-Za-z0-9_-]{4,}\b/gi,
    replace: () => REDACTED_SECRET,
  },
  {
    tag: "stripe_webhook_secret",
    regex: /\bwhsec_[A-Za-z0-9_-]{4,}\b/gi,
    replace: () => REDACTED_SECRET,
  },
  {
    tag: "resend_api_key",
    regex: /\bre_[A-Za-z0-9_-]{6,}\b/g,
    replace: () => REDACTED_SECRET,
  },
  {
    tag: "supabase_pat",
    regex: /\bsbp_[A-Za-z0-9_-]{6,}\b/g,
    replace: () => REDACTED_SECRET,
  },
  {
    tag: "sentry_token",
    regex: /\bsntrys_[A-Za-z0-9_=+/.-]{6,}\b/g,
    replace: () => REDACTED_SECRET,
  },
  {
    tag: "bearer_token",
    regex: /\bBearer\s+[A-Za-z0-9._~+/-]+=*/gi,
    replace: () => `Bearer ${REDACTED_SECRET}`,
  },
  {
    tag: "jwt_token",
    regex: /\beyJ[A-Za-z0-9_-]{4,}\.eyJ[A-Za-z0-9_-]{4,}\.[A-Za-z0-9_-]{4,}\b/g,
    replace: () => REDACTED_SECRET,
  },
];

const STRIPE_REFUND_ID_KEYS = new Set(["providerRefundId", "provider_refund_id"]);
const STRIPE_REFUND_ID_PATTERN = /^re_[A-Za-z0-9]{14,28}$/;

function isExemptStripeRefundId(entryKey: string | undefined, value: string): boolean {
  return (
    entryKey !== undefined &&
    STRIPE_REFUND_ID_KEYS.has(entryKey) &&
    STRIPE_REFUND_ID_PATTERN.test(value)
  );
}

function scrubStringInternal(input: string, exemptResendApiKey: boolean): string {
  if (input.length === 0) {
    return input;
  }

  let output = input;
  for (const rule of SECRET_RULES) {
    if (exemptResendApiKey && rule.tag === "resend_api_key") {
      continue;
    }
    rule.regex.lastIndex = 0;
    output = output.replace(rule.regex, rule.replace);
  }

  QUERY_SECRET_PATTERN.lastIndex = 0;
  output = output.replace(
    QUERY_SECRET_PATTERN,
    (_match, prefix: string) => `${prefix}${REDACTED_VALUE}`,
  );

  EMAIL_PATTERN.lastIndex = 0;
  output = output.replace(EMAIL_PATTERN, (email) =>
    isAllowedSyntheticEmail(email) ? email : REDACTED_EMAIL,
  );

  DNI_NIE_PATTERN.lastIndex = 0;
  output = output.replace(DNI_NIE_PATTERN, REDACTED_VALUE);

  return output;
}

export function scrubString(input: string): string {
  return scrubStringInternal(input, false);
}

function detectSensitiveStringIssuesInternal(input: string, exemptResendApiKey: boolean): string[] {
  if (input.length === 0) {
    return [];
  }

  const issues: string[] = [];
  for (const rule of SECRET_RULES) {
    if (exemptResendApiKey && rule.tag === "resend_api_key") {
      continue;
    }
    rule.regex.lastIndex = 0;
    if (rule.regex.test(input)) {
      issues.push(rule.tag);
    }
  }

  QUERY_SECRET_PATTERN.lastIndex = 0;
  if (QUERY_SECRET_PATTERN.test(input)) {
    issues.push("sensitive_query_param");
  }

  EMAIL_PATTERN.lastIndex = 0;
  const emails = input.match(EMAIL_PATTERN);
  if (emails && emails.some((email) => !isAllowedSyntheticEmail(email))) {
    issues.push("non_reserved_email");
  }

  DNI_NIE_PATTERN.lastIndex = 0;
  if (DNI_NIE_PATTERN.test(input)) {
    issues.push("dni_or_nie_pattern");
  }

  return issues;
}

export function detectSensitiveStringIssues(input: string): string[] {
  return detectSensitiveStringIssuesInternal(input, false);
}

export class PiiViolationError extends Error {
  readonly code = "PII_VIOLATION";
  readonly violations: readonly string[];

  constructor(violations: readonly string[]) {
    super(`Audit metadata failed SEC-CTRL-07 PII/secret validation (${violations.join(", ")})`);
    this.name = "PiiViolationError";
    this.violations = [...violations];
  }
}

export interface ScrubOptions {
  readonly maxDepth?: number;
  readonly redactAllTelemetryKeys?: boolean;
}

const DEFAULT_MAX_DEPTH = 20;

function isPlainOrRecordObject(value: object): boolean {
  const proto = Object.getPrototypeOf(value) as object | null;
  return proto === null || proto === Object.prototype;
}

function scrubNode(
  value: unknown,
  depth: number,
  ancestors: WeakSet<object>,
  shouldOmitKey: (key: string) => boolean,
  maxDepth: number,
  entryKey?: string,
): unknown {
  if (value === null || value === undefined) {
    return value;
  }

  if (typeof value === "string") {
    return scrubStringInternal(value, isExemptStripeRefundId(entryKey, value));
  }

  if (typeof value === "number" || typeof value === "boolean") {
    return value;
  }

  if (typeof value === "bigint") {
    return value.toString();
  }

  if (typeof value === "symbol" || typeof value === "function") {
    return undefined;
  }

  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.toISOString();
  }

  if (value instanceof RegExp) {
    return value.toString();
  }

  if (value instanceof URL) {
    return scrubString(value.toString());
  }

  if (depth >= maxDepth) {
    return MAX_DEPTH_MARKER;
  }

  if (typeof value !== "object") {
    return undefined;
  }

  if (ancestors.has(value)) {
    return CIRCULAR_REF_MARKER;
  }

  ancestors.add(value);
  try {
    if (Array.isArray(value)) {
      return value.map((item) => scrubNode(item, depth + 1, ancestors, shouldOmitKey, maxDepth));
    }

    if (value instanceof Set) {
      return Array.from(value, (item) =>
        scrubNode(item, depth + 1, ancestors, shouldOmitKey, maxDepth),
      );
    }

    if (value instanceof Map) {
      const entries: Array<[string, unknown]> = [];
      for (const [mapKey, mapVal] of value.entries()) {
        const keyStr = String(mapKey);
        if (PROTOTYPE_POLLUTION_KEYS.has(keyStr) || shouldOmitKey(keyStr)) {
          continue;
        }
        entries.push([
          scrubString(keyStr),
          scrubNode(
            mapVal,
            depth + 1,
            ancestors,
            shouldOmitKey,
            maxDepth,
            typeof mapKey === "string" ? mapKey : undefined,
          ),
        ]);
      }
      return Object.fromEntries(entries);
    }

    if (value instanceof Error) {
      const baseEntries: Array<[string, unknown]> = [
        ["name", scrubString(value.name)],
        ["message", scrubString(value.message)],
      ];
      for (const [k, v] of Object.entries(value)) {
        if (PROTOTYPE_POLLUTION_KEYS.has(k) || shouldOmitKey(k)) {
          continue;
        }
        const scrubbed = scrubNode(v, depth + 1, ancestors, shouldOmitKey, maxDepth);
        if (scrubbed !== undefined) {
          baseEntries.push([scrubString(k), scrubbed]);
        }
      }
      return Object.fromEntries(baseEntries);
    }

    const isPlain = isPlainOrRecordObject(value);
    const source = isPlain ? value : { ...value };
    const cleanEntries: Array<[string, unknown]> = [];

    for (const [key, entryValue] of Object.entries(source)) {
      if (PROTOTYPE_POLLUTION_KEYS.has(key) || shouldOmitKey(key)) {
        continue;
      }
      const scrubbed = scrubNode(
        entryValue,
        depth + 1,
        ancestors,
        shouldOmitKey,
        maxDepth,
        isPlain ? key : undefined,
      );
      if (scrubbed !== undefined) {
        cleanEntries.push([scrubString(key), scrubbed]);
      }
    }

    return Object.fromEntries(cleanEntries);
  } finally {
    ancestors.delete(value);
  }
}

export function scrubUnknown(value: unknown, options: ScrubOptions = {}): unknown {
  const maxDepth = options.maxDepth ?? DEFAULT_MAX_DEPTH;
  const shouldOmitKey =
    options.redactAllTelemetryKeys === false ? isForbiddenAuditKey : isSensitiveTelemetryKey;
  return scrubNode(value, 0, new WeakSet<object>(), shouldOmitKey, maxDepth);
}

export function scrubAuditMetadata(
  metadata: unknown,
  options: ScrubOptions = {},
): Record<string, unknown> {
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) {
    return {};
  }
  if (metadata instanceof Date || metadata instanceof RegExp || metadata instanceof URL) {
    return {};
  }
  const scrubbed = scrubUnknown(metadata, options);
  if (!scrubbed || typeof scrubbed !== "object" || Array.isArray(scrubbed)) {
    return {};
  }
  return scrubbed as Record<string, unknown>;
}

function inspectNode(
  value: unknown,
  pathPrefix: string,
  depth: number,
  ancestors: WeakSet<object>,
  violations: string[],
  entryKey?: string,
): void {
  if (value === null || value === undefined) {
    return;
  }

  if (typeof value === "string") {
    for (const issue of detectSensitiveStringIssuesInternal(
      value,
      isExemptStripeRefundId(entryKey, value),
    )) {
      violations.push(`${issue}:${pathPrefix}`);
    }
    return;
  }

  if (typeof value !== "object") {
    return;
  }

  if (value instanceof URL) {
    for (const issue of detectSensitiveStringIssues(value.toString())) {
      violations.push(`${issue}:${pathPrefix}`);
    }
    return;
  }

  if (value instanceof Date || value instanceof RegExp) {
    return;
  }

  if (depth >= DEFAULT_MAX_DEPTH) {
    violations.push(`max_depth_exceeded:${pathPrefix}`);
    return;
  }

  if (ancestors.has(value)) {
    violations.push(`circular_reference:${pathPrefix}`);
    return;
  }

  ancestors.add(value);
  try {
    if (Array.isArray(value)) {
      value.forEach((item, index) => {
        inspectNode(item, `${pathPrefix}[${String(index)}]`, depth + 1, ancestors, violations);
      });
      return;
    }

    if (value instanceof Set) {
      let idx = 0;
      for (const item of value) {
        inspectNode(item, `${pathPrefix}[${String(idx)}]`, depth + 1, ancestors, violations);
        idx += 1;
      }
      return;
    }

    if (value instanceof Error) {
      inspectNode(value.name, `${pathPrefix}.name`, depth + 1, ancestors, violations);
      inspectNode(value.message, `${pathPrefix}.message`, depth + 1, ancestors, violations);
      if ("cause" in value && value.cause !== undefined) {
        inspectNode(value.cause, `${pathPrefix}.cause`, depth + 1, ancestors, violations);
      }
    }

    const isMap = value instanceof Map;
    const isPlain = isPlainOrRecordObject(value);
    const entries: ReadonlyArray<readonly [string, unknown, string | undefined]> = isMap
      ? Array.from(value.entries(), ([k, v]) => [
          String(k),
          v,
          typeof k === "string" ? k : undefined,
        ])
      : Object.entries(value).map(([k, v]) => [k, v, isPlain ? k : undefined]);

    for (const [key, entryValue, exemptionKey] of entries) {
      const childPath = `${pathPrefix}.${key}`;
      if (isForbiddenAuditKey(key)) {
        violations.push(`forbidden_key:${childPath}`);
        continue;
      }
      for (const keyIssue of detectSensitiveStringIssues(key)) {
        violations.push(`sensitive_key_${keyIssue}:${pathPrefix}`);
      }
      inspectNode(entryValue, childPath, depth + 1, ancestors, violations, exemptionKey);
    }
  } finally {
    ancestors.delete(value);
  }
}

export function inspectAuditMetadataViolations(metadata: unknown): string[] {
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) {
    return ["invalid_metadata_object:metadataSafe"];
  }
  const violations: string[] = [];
  inspectNode(metadata, "metadataSafe", 0, new WeakSet<object>(), violations);
  return violations;
}

export function assertAuditMetadataSafe(
  metadata: Record<string, unknown>,
): Record<string, unknown> {
  const violations = inspectAuditMetadataViolations(metadata);
  if (violations.length > 0) {
    throw new PiiViolationError(violations);
  }
  return scrubAuditMetadata(metadata, { redactAllTelemetryKeys: false });
}
