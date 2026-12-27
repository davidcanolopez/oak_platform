export const CONSENT_PURPOSES = [
  "ACCOUNT_PRIVACY_POLICY",
  "EVENT_REGULATION_ACCEPTANCE",
  "EVENT_COMMUNICATIONS",
] as const;

export type ConsentPurpose = (typeof CONSENT_PURPOSES)[number];

export const CONSENT_VERSION_MIN_LENGTH = 2;
export const CONSENT_VERSION_MAX_LENGTH = 40;

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const UTC_ISO_SECONDS_REGEX = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;
const UTC_ISO_MILLIS_REGEX = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

export function isStrictUtcTimestamp(value: string): boolean {
  if (!UTC_ISO_SECONDS_REGEX.test(value) && !UTC_ISO_MILLIS_REGEX.test(value)) {
    return false;
  }
  const parsedMs = Date.parse(value);
  if (Number.isNaN(parsedMs)) {
    return false;
  }
  return value.slice(0, 19) === new Date(parsedMs).toISOString().slice(0, 19);
}

export function buildConsentEvidenceContext(correlationId: string): string {
  const normalized = correlationId.trim().toLowerCase();
  if (!UUID_REGEX.test(normalized)) {
    throw new Error("Invalid correlationId UUID for consent evidence context.");
  }
  return `consent:web:correlation=${normalized}`;
}
