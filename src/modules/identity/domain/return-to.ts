export const DEFAULT_SAFE_RETURN_TO = "/mis-retos";
export const SAFE_RETURN_TO_MAX_LENGTH = 512;

export type SafeReturnToRejectionReason =
  | "INVALID_TYPE_OR_LENGTH"
  | "CONTROL_CHARACTERS_FORBIDDEN"
  | "UNSAFE_CHARACTERS_OR_SEQUENCE"
  | "DOUBLE_ENCODING_FORBIDDEN"
  | "MALFORMED_URI_ENCODING"
  | "FORBIDDEN_SCHEME"
  | "AUTH_LOOP_OR_API_ROUTE_FORBIDDEN"
  | "FORBIDDEN_PII_QUERY_PARAM"
  | "ROUTE_NOT_IN_ALLOWLIST";

export type SafeReturnToValidationResult =
  | {
      readonly valid: true;
      readonly value: string;
    }
  | {
      readonly valid: false;
      readonly reason: SafeReturnToRejectionReason;
    };

const FORBIDDEN_PII_QUERY_PARAMS = new Set([
  "email",
  "dni",
  "phone",
  "telefono",
  "token",
  "password",
  "access_token",
  "refresh_token",
  "invitation_token",
  "secret",
  "api_key",
  "apikey",
]);

const FORBIDDEN_SCHEME_PATTERN = /(?:https?|javascript|data|vbscript|mailto)(?::|%3a)/;
const CONTROL_PERCENT_PATTERN = /%(?:0[0-9a-f]|1[0-9a-f]|7f)/;
const FORBIDDEN_LOOP_PATH_PATTERN = /^\/(?:entrar|registro|recuperar-acceso|api)(?:\/|$)/;

const UUID_SEGMENT_PATTERN =
  "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}";
const SLUG_SEGMENT_PATTERN = "[a-z0-9]+(?:-[a-z0-9]+)*";

const ALLOWED_PATH_PATTERNS: readonly RegExp[] = [
  /^\/explorar$/,
  new RegExp(`^\\/retos\\/${SLUG_SEGMENT_PATTERN}$`),
  new RegExp(
    `^\\/inscripciones\\/${UUID_SEGMENT_PATTERN}\\/(?:modalidad|datos|revision|pago|resultado)$`,
  ),
  /^\/mis-retos(?:\/favoritos)?$/,
  /^\/trayectoria$/,
  /^\/perfil$/,
  new RegExp(
    `^\\/pro(?:\\/eventos(?:\\/nuevo|\\/${UUID_SEGMENT_PATTERN}(?:\\/(?:participantes|comunicaciones|analitica))?)?)?$`,
  ),
  /^\/soporte$/,
];

function hasControlCharacters(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) {
      return true;
    }
  }
  return false;
}

function splitPathAndQuery(value: string): {
  readonly pathPart: string;
  readonly queryPart: string | null;
} {
  const questionIndex = value.indexOf("?");
  if (questionIndex === -1) {
    return { pathPart: value, queryPart: null };
  }
  return {
    pathPart: value.slice(0, questionIndex),
    queryPart: value.slice(questionIndex + 1),
  };
}

function hasForbiddenQueryParams(queryPartLower: string | null): boolean {
  if (queryPartLower === null || queryPartLower.length === 0) {
    return false;
  }

  for (const segment of queryPartLower.split("&")) {
    if (segment.length === 0) {
      continue;
    }
    const equalsIdx = segment.indexOf("=");
    const encodedEqualsIdx = segment.indexOf("%3d");
    let keyEnd = segment.length;
    if (equalsIdx !== -1 && (encodedEqualsIdx === -1 || equalsIdx < encodedEqualsIdx)) {
      keyEnd = equalsIdx;
    } else if (encodedEqualsIdx !== -1) {
      keyEnd = encodedEqualsIdx;
    }

    const keyName = segment.slice(0, keyEnd).trim();
    if (FORBIDDEN_PII_QUERY_PARAMS.has(keyName)) {
      return true;
    }
  }

  return false;
}

function hasUnsafeSequences(value: string, valueLower: string): boolean {
  return (
    value.includes("\\") ||
    value.includes("//") ||
    value.includes("..") ||
    value.includes("@") ||
    value.includes("#") ||
    valueLower.includes("%2f%2f") ||
    valueLower.includes("%5c") ||
    CONTROL_PERCENT_PATTERN.test(valueLower)
  );
}

function isAllowedInternalRoute(pathPart: string, queryPart: string | null): boolean {
  if (pathPart === "/soporte") {
    return queryPart === null;
  }
  if (pathPart.startsWith("/retos/")) {
    const matchesSlug = ALLOWED_PATH_PATTERNS[1]!.test(pathPart);
    return matchesSlug && (queryPart === null || queryPart === "intent=fav");
  }
  return ALLOWED_PATH_PATTERNS.some((pattern) => pattern.test(pathPart));
}

/**
 * SEC-CTRL-10 runtime validator for SafeInternalReturnTo.
 * Pure TypeScript: pre-normalizes lowercase inspection copies without mutating
 * valid query values, enforces single-pass strict decodeURIComponent, preserves
 * exact '/', and rejects open redirects, double encoding, CRLF, loops, and PII params.
 */
export function validateSafeInternalReturnTo(raw: unknown): SafeReturnToValidationResult {
  if (typeof raw !== "string" || raw.length === 0 || raw.length > SAFE_RETURN_TO_MAX_LENGTH) {
    return { valid: false, reason: "INVALID_TYPE_OR_LENGTH" };
  }

  if (raw === "/") {
    return { valid: true, value: "/" };
  }

  if (hasControlCharacters(raw)) {
    return { valid: false, reason: "CONTROL_CHARACTERS_FORBIDDEN" };
  }

  const rawLower = raw.toLowerCase();
  if (rawLower.includes("%25")) {
    return { valid: false, reason: "DOUBLE_ENCODING_FORBIDDEN" };
  }

  if (hasUnsafeSequences(raw, rawLower)) {
    return { valid: false, reason: "UNSAFE_CHARACTERS_OR_SEQUENCE" };
  }

  if (FORBIDDEN_SCHEME_PATTERN.test(rawLower)) {
    return { valid: false, reason: "FORBIDDEN_SCHEME" };
  }

  let decoded: string;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    return { valid: false, reason: "MALFORMED_URI_ENCODING" };
  }

  try {
    const secondPass = decodeURIComponent(decoded);
    if (secondPass !== decoded) {
      return { valid: false, reason: "DOUBLE_ENCODING_FORBIDDEN" };
    }
  } catch {
    return { valid: false, reason: "DOUBLE_ENCODING_FORBIDDEN" };
  }

  if (hasControlCharacters(decoded)) {
    return { valid: false, reason: "CONTROL_CHARACTERS_FORBIDDEN" };
  }

  const decodedLower = decoded.toLowerCase();
  if (hasUnsafeSequences(decoded, decodedLower)) {
    return { valid: false, reason: "UNSAFE_CHARACTERS_OR_SEQUENCE" };
  }

  if (FORBIDDEN_SCHEME_PATTERN.test(decodedLower)) {
    return { valid: false, reason: "FORBIDDEN_SCHEME" };
  }

  const rawParts = splitPathAndQuery(raw);
  const rawLowerParts = splitPathAndQuery(rawLower);
  const decodedParts = splitPathAndQuery(decoded);
  const decodedLowerParts = splitPathAndQuery(decodedLower);

  if (rawLowerParts.pathPart.includes(":") || decodedLowerParts.pathPart.includes(":")) {
    return { valid: false, reason: "FORBIDDEN_SCHEME" };
  }

  if (
    FORBIDDEN_LOOP_PATH_PATTERN.test(rawLowerParts.pathPart) ||
    FORBIDDEN_LOOP_PATH_PATTERN.test(decodedLowerParts.pathPart)
  ) {
    return { valid: false, reason: "AUTH_LOOP_OR_API_ROUTE_FORBIDDEN" };
  }

  if (
    hasForbiddenQueryParams(rawLowerParts.queryPart) ||
    hasForbiddenQueryParams(decodedLowerParts.queryPart)
  ) {
    return { valid: false, reason: "FORBIDDEN_PII_QUERY_PARAM" };
  }

  if (
    rawParts.pathPart !== decodedParts.pathPart ||
    !isAllowedInternalRoute(rawParts.pathPart, rawParts.queryPart)
  ) {
    return { valid: false, reason: "ROUTE_NOT_IN_ALLOWLIST" };
  }

  return { valid: true, value: raw };
}

export function isSafeInternalReturnTo(raw: unknown): raw is string {
  return validateSafeInternalReturnTo(raw).valid;
}

export function resolveSafeInternalReturnTo(
  raw: unknown,
  fallback: string = DEFAULT_SAFE_RETURN_TO,
): string {
  const result = validateSafeInternalReturnTo(raw);
  if (result.valid) {
    return result.value;
  }
  const fallbackCheck = validateSafeInternalReturnTo(fallback);
  return fallbackCheck.valid ? fallbackCheck.value : DEFAULT_SAFE_RETURN_TO;
}
