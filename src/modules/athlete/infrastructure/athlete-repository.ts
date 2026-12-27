import { assertAuditMetadataSafe, scrubAuditMetadata } from "@/modules/audit-observability";
import type {
  AthleteProfileResponse,
  ConsentRecordDto,
  UpdateAthleteProfileRequest,
} from "@/shared/contracts/athlete";
import { withRlsContext, type DbExecutor, type DbTransaction } from "@/shared/infrastructure/db";
import {
  D1_09_LOCK_STATUS,
  DEFAULT_PREFERRED_DISCIPLINES,
  formatPgDateToIso,
  type AthleteDiscipline,
  type AthleteLevel,
} from "../domain/athlete-profile";
import type { ConsentPurpose } from "../domain/consent";

export interface UpsertAthleteProfileInTxProfileInput {
  readonly fullName: string;
  readonly birthDate?: string | null;
  readonly phone?: string | null;
  readonly municipality?: string | null;
  readonly emergencyContactName?: string | null;
  readonly emergencyContactPhone?: string | null;
  readonly preferredDisciplines?: readonly AthleteDiscipline[];
  readonly preferredLevel?: AthleteLevel | null;
}

export interface UpsertAthleteProfileInTxInput {
  readonly userId: string;
  readonly profile: UpsertAthleteProfileInTxProfileInput;
  readonly nowUtc: string;
}

export interface UpsertAthleteProfileRepoInput {
  readonly userId: string;
  readonly profile: UpdateAthleteProfileRequest;
  readonly correlationId: string;
  readonly nowUtc: string;
}

export interface InsertConsentRepoInput {
  readonly userId: string;
  readonly registrationId: string | null;
  readonly purpose: ConsentPurpose;
  readonly consentVersion: string;
  readonly granted: boolean;
  readonly actedAtUtc: string;
  readonly evidenceContext: string;
  readonly correlationId: string;
}

export type InsertConsentRepoResult =
  | { readonly kind: "created"; readonly record: ConsentRecordDto }
  | { readonly kind: "forbidden_registration" };

export interface AthleteRepository {
  getProfileByUserId(userId: string): Promise<AthleteProfileResponse | null>;
  upsertProfile(input: UpsertAthleteProfileRepoInput): Promise<AthleteProfileResponse>;
  listConsentsByUserId(userId: string): Promise<readonly ConsentRecordDto[]>;
  insertConsent(input: InsertConsentRepoInput): Promise<InsertConsentRepoResult>;
}

interface AthleteProfileRow {
  readonly user_id: string;
  readonly full_name: string;
  readonly birth_date: Date | string | null;
  readonly phone: string | null;
  readonly municipality: string | null;
  readonly emergency_contact_name: string | null;
  readonly emergency_contact_phone: string | null;
  readonly preferred_disciplines: readonly string[];
  readonly preferred_level: string | null;
  readonly document_type: string | null;
  readonly document_number: string | null;
}

interface ConsentRecordRow {
  readonly id: string;
  readonly user_id: string;
  readonly registration_id: string | null;
  readonly purpose: string;
  readonly consent_version: string;
  readonly granted: boolean;
  readonly acted_at_utc: Date | string;
  readonly evidence_context: string | null;
}

function toUtcIsoString(value: Date | string): string {
  if (value instanceof Date) {
    return value.toISOString();
  }
  const parsedMs = Date.parse(value);
  if (Number.isNaN(parsedMs)) {
    throw new Error("Invalid UTC timestamp returned by database.");
  }
  return new Date(parsedMs).toISOString();
}

function extractPgErrorCode(error: unknown): string | null {
  if (typeof error !== "object" || error === null) {
    return null;
  }
  const directCode = (error as { code?: unknown }).code;
  if (typeof directCode === "string") {
    return directCode;
  }
  const cause = (error as { cause?: unknown }).cause;
  if (typeof cause === "object" && cause !== null) {
    const causeCode = (cause as { code?: unknown }).code;
    if (typeof causeCode === "string") {
      return causeCode;
    }
  }
  return null;
}

function mapAthleteProfileRow(row: AthleteProfileRow): AthleteProfileResponse {
  if (row.document_type !== null || row.document_number !== null) {
    throw new Error("D1-09 invariant violation: identity document columns must remain NULL.");
  }

  return {
    userId: String(row.user_id).toLowerCase(),
    fullName: String(row.full_name),
    birthDate: formatPgDateToIso(row.birth_date),
    phone: row.phone === null ? null : String(row.phone),
    municipality: row.municipality === null ? null : String(row.municipality),
    emergencyContactName:
      row.emergency_contact_name === null ? null : String(row.emergency_contact_name),
    emergencyContactPhone:
      row.emergency_contact_phone === null ? null : String(row.emergency_contact_phone),
    preferredDisciplines: row.preferred_disciplines.map((item) => item as AthleteDiscipline),
    preferredLevel: row.preferred_level === null ? null : (row.preferred_level as AthleteLevel),
    documentType: null,
    documentNumber: null,
    d109LockStatus: D1_09_LOCK_STATUS,
  };
}

function mapConsentRecordRow(row: ConsentRecordRow): ConsentRecordDto {
  return {
    id: String(row.id).toLowerCase(),
    userId: String(row.user_id).toLowerCase(),
    registrationId: row.registration_id === null ? null : String(row.registration_id).toLowerCase(),
    purpose: row.purpose as ConsentPurpose,
    consentVersion: String(row.consent_version),
    granted: Boolean(row.granted),
    actedAtUtc: toUtcIsoString(row.acted_at_utc),
    evidenceContext: row.evidence_context === null ? "" : String(row.evidence_context),
  };
}

async function insertAthleteAuditLog(
  tx: DbTransaction,
  input: {
    readonly createdAtUtc: string;
    readonly correlationId: string;
    readonly userId: string;
    readonly action: "ATHLETE_PROFILE_UPDATED" | "CONSENT_RECORDED";
    readonly resourceType: "AthleteProfile" | "ConsentRecord";
    readonly resourceId: string;
    readonly metadataSafe: Record<string, unknown>;
  },
): Promise<void> {
  assertAuditMetadataSafe(input.metadataSafe);
  const scrubbed = scrubAuditMetadata(input.metadataSafe);

  await tx.query(
    `INSERT INTO public.audit_logs
       (created_at_utc, correlation_id, actor_id, actor_role, organization_id, action, resource_type, resource_id, reason, metadata_safe)
     VALUES
       ($1::timestamptz, $2::uuid, $3::uuid, 'ATHLETE', NULL, $4, $5, $6::uuid, NULL, $7::jsonb)`,
    [
      input.createdAtUtc,
      input.correlationId,
      input.userId,
      input.action,
      input.resourceType,
      input.resourceId,
      JSON.stringify(scrubbed),
    ],
  );
}

export async function upsertAthleteProfileInTx(
  tx: DbTransaction,
  input: UpsertAthleteProfileInTxInput,
): Promise<AthleteProfileResponse> {
  const { profile } = input;
  const hasBirthDate = profile.birthDate !== undefined;
  const hasPhone = profile.phone !== undefined;
  const hasMunicipality = profile.municipality !== undefined;
  const hasEmergencyContactName = profile.emergencyContactName !== undefined;
  const hasEmergencyContactPhone = profile.emergencyContactPhone !== undefined;
  const hasPreferredDisciplines = profile.preferredDisciplines !== undefined;
  const hasPreferredLevel = profile.preferredLevel !== undefined;

  const insertPreferredDisciplines =
    profile.preferredDisciplines === undefined
      ? [...DEFAULT_PREFERRED_DISCIPLINES]
      : [...profile.preferredDisciplines];

  const result = await tx.query<Record<string, unknown>>(
    `INSERT INTO public.athlete_profiles (
       user_id,
       full_name,
       birth_date,
       phone,
       municipality,
       emergency_contact_name,
       emergency_contact_phone,
       preferred_disciplines,
       preferred_level,
       document_type,
       document_number,
       created_at_utc,
       updated_at_utc
     )
     VALUES (
       $1::uuid,
       $2,
       $3::date,
       $4,
       $5,
       $6,
       $7,
       $8::text[],
       $9,
       NULL,
       NULL,
       $10::timestamptz,
       $10::timestamptz
     )
     ON CONFLICT (user_id) DO UPDATE SET
       full_name = EXCLUDED.full_name,
       birth_date = CASE WHEN $11::boolean THEN EXCLUDED.birth_date ELSE public.athlete_profiles.birth_date END,
       phone = CASE WHEN $12::boolean THEN EXCLUDED.phone ELSE public.athlete_profiles.phone END,
       municipality = CASE WHEN $13::boolean THEN EXCLUDED.municipality ELSE public.athlete_profiles.municipality END,
       emergency_contact_name = CASE WHEN $14::boolean THEN EXCLUDED.emergency_contact_name ELSE public.athlete_profiles.emergency_contact_name END,
       emergency_contact_phone = CASE WHEN $15::boolean THEN EXCLUDED.emergency_contact_phone ELSE public.athlete_profiles.emergency_contact_phone END,
       preferred_disciplines = CASE WHEN $16::boolean THEN EXCLUDED.preferred_disciplines ELSE public.athlete_profiles.preferred_disciplines END,
       preferred_level = CASE WHEN $17::boolean THEN EXCLUDED.preferred_level ELSE public.athlete_profiles.preferred_level END,
       document_type = NULL,
       document_number = NULL,
       updated_at_utc = EXCLUDED.updated_at_utc
     RETURNING
       user_id,
       full_name,
       to_char(birth_date, 'YYYY-MM-DD') AS birth_date,
       phone,
       municipality,
       emergency_contact_name,
       emergency_contact_phone,
       preferred_disciplines,
       preferred_level,
       document_type,
       document_number`,
    [
      input.userId,
      profile.fullName,
      profile.birthDate ?? null,
      profile.phone ?? null,
      profile.municipality ?? null,
      profile.emergencyContactName ?? null,
      profile.emergencyContactPhone ?? null,
      insertPreferredDisciplines,
      profile.preferredLevel ?? null,
      input.nowUtc,
      hasBirthDate,
      hasPhone,
      hasMunicipality,
      hasEmergencyContactName,
      hasEmergencyContactPhone,
      hasPreferredDisciplines,
      hasPreferredLevel,
    ],
  );

  const row = result.rows[0];
  if (!row) {
    throw new Error("Athlete profile upsert returned no row.");
  }

  return mapAthleteProfileRow(row as unknown as AthleteProfileRow);
}

export function createPgAthleteRepository(executor?: DbExecutor): AthleteRepository {
  return {
    async getProfileByUserId(userId: string): Promise<AthleteProfileResponse | null> {
      return withRlsContext(
        { kind: "authenticated", userId },
        async (tx) => {
          const result = await tx.query<Record<string, unknown>>(
            `SELECT
               user_id,
               full_name,
               to_char(birth_date, 'YYYY-MM-DD') AS birth_date,
               phone,
               municipality,
               emergency_contact_name,
               emergency_contact_phone,
               preferred_disciplines,
               preferred_level,
               document_type,
               document_number
             FROM public.athlete_profiles
             WHERE user_id = $1::uuid
             LIMIT 1`,
            [userId],
          );

          const row = result.rows[0];
          if (!row) {
            return null;
          }

          return mapAthleteProfileRow(row as unknown as AthleteProfileRow);
        },
        executor,
      );
    },

    async upsertProfile(input: UpsertAthleteProfileRepoInput): Promise<AthleteProfileResponse> {
      return withRlsContext(
        { kind: "authenticated", userId: input.userId },
        async (tx) => {
          const mapped = await upsertAthleteProfileInTx(tx, {
            userId: input.userId,
            profile: input.profile,
            nowUtc: input.nowUtc,
          });

          await insertAthleteAuditLog(tx, {
            createdAtUtc: input.nowUtc,
            correlationId: input.correlationId,
            userId: input.userId,
            action: "ATHLETE_PROFILE_UPDATED",
            resourceType: "AthleteProfile",
            resourceId: input.userId,
            metadataSafe: {
              flow: "athlete_profile_update",
              disciplinesCount: mapped.preferredDisciplines.length,
              levelSet: mapped.preferredLevel !== null,
              municipalitySet: mapped.municipality !== null,
              birthDateSet: mapped.birthDate !== null,
              contactSet: mapped.phone !== null,
              emergencyContactSet:
                mapped.emergencyContactName !== null || mapped.emergencyContactPhone !== null,
              d109LockStatus: D1_09_LOCK_STATUS,
            },
          });

          return mapped;
        },
        executor,
      );
    },

    async listConsentsByUserId(userId: string): Promise<readonly ConsentRecordDto[]> {
      return withRlsContext(
        { kind: "authenticated", userId },
        async (tx) => {
          const result = await tx.query<Record<string, unknown>>(
            `SELECT
               id,
               user_id,
               registration_id,
               purpose,
               consent_version,
               granted,
               acted_at_utc,
               evidence_context
             FROM public.consent_records
             WHERE user_id = $1::uuid
             ORDER BY acted_at_utc DESC, id DESC`,
            [userId],
          );

          return result.rows.map((row) => mapConsentRecordRow(row as unknown as ConsentRecordRow));
        },
        executor,
      );
    },

    async insertConsent(input: InsertConsentRepoInput): Promise<InsertConsentRepoResult> {
      try {
        const record = await withRlsContext(
          { kind: "authenticated", userId: input.userId },
          async (tx) => {
            const result = await tx.query<Record<string, unknown>>(
              `INSERT INTO public.consent_records (
                 user_id,
                 registration_id,
                 purpose,
                 consent_version,
                 granted,
                 acted_at_utc,
                 actor_id,
                 evidence_context
               )
               VALUES (
                 $1::uuid,
                 $2::uuid,
                 $3,
                 $4,
                 $5,
                 $6::timestamptz,
                 $1::uuid,
                 $7
               )
               RETURNING
                 id,
                 user_id,
                 registration_id,
                 purpose,
                 consent_version,
                 granted,
                 acted_at_utc,
                 evidence_context`,
              [
                input.userId,
                input.registrationId,
                input.purpose,
                input.consentVersion,
                input.granted,
                input.actedAtUtc,
                input.evidenceContext,
              ],
            );

            const row = result.rows[0];
            if (!row) {
              throw new Error("Consent record insert returned no row.");
            }

            const mapped = mapConsentRecordRow(row as unknown as ConsentRecordRow);

            await insertAthleteAuditLog(tx, {
              createdAtUtc: input.actedAtUtc,
              correlationId: input.correlationId,
              userId: input.userId,
              action: "CONSENT_RECORDED",
              resourceType: "ConsentRecord",
              resourceId: mapped.id,
              metadataSafe: {
                flow: "athlete_consent_record",
                purpose: mapped.purpose,
                consentVersion: mapped.consentVersion,
                granted: mapped.granted,
                hasRegistrationId: mapped.registrationId !== null,
              },
            });

            return mapped;
          },
          executor,
        );

        return { kind: "created", record };
      } catch (error) {
        if (extractPgErrorCode(error) === "42501") {
          return { kind: "forbidden_registration" };
        }
        throw error;
      }
    },
  };
}
