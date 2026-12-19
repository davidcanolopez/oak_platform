import { assertAuditMetadataSafe, scrubAuditMetadata } from "@/modules/audit-observability";
import { withRlsContext, type DbExecutor, type DbTransaction } from "@/shared/infrastructure/db";
import type { ActiveOrganizationContext, OrgRole, PlatformRole } from "../domain/actor";

export interface StoredActorProfile {
  readonly userId: string;
  readonly platformRole: PlatformRole;
  readonly mfaEnabled: boolean;
  readonly emailVerifiedAtUtc: string | null;
  readonly lastAuthAtUtc: string | null;
  readonly activeOrganizations: readonly ActiveOrganizationContext[];
}

export interface RecordRegistrationInput {
  readonly userId: string;
  readonly email: string;
  readonly emailVerifiedAtUtc: string | null;
  readonly privacyConsentVersion: string;
  readonly evidenceContext: string;
  readonly correlationId: string;
  readonly nowUtc: string;
}

export interface RecordLoginInput {
  readonly userId: string;
  readonly emailVerifiedAtUtc: string | null;
  readonly nowUtc: string;
  readonly correlationId: string;
  readonly aal2Verified: boolean;
  readonly isReauth?: boolean;
}

export interface RecordLogoutAuditInput {
  readonly userId: string;
  readonly platformRole: PlatformRole;
  readonly correlationId: string;
  readonly nowUtc: string;
}

export interface RecordRecoveryAuditInput {
  readonly userId: string;
  readonly platformRole: PlatformRole;
  readonly correlationId: string;
  readonly nowUtc: string;
}

export interface IdentityUserRepository {
  findActorProfileByUserId(userId: string): Promise<StoredActorProfile | null>;
  recordUserRegistrationAndConsent(input: RecordRegistrationInput): Promise<void>;
  recordSuccessfulLogin(input: RecordLoginInput): Promise<StoredActorProfile | null>;
  recordLogoutAudit(input: RecordLogoutAuditInput): Promise<void>;
  recordRecoveryAudit(input: RecordRecoveryAuditInput): Promise<void>;
  applyFavouriteSaveIntent(userId: string, eventId: string): Promise<boolean>;
}

interface UserRow {
  readonly id: string;
  readonly platform_role: PlatformRole;
  readonly mfa_enabled: boolean;
  readonly email_verified_at_utc: string | Date | null;
  readonly last_auth_at_utc: string | Date | null;
  readonly deleted_at_utc: string | Date | null;
}

interface OrgMembershipRow {
  readonly organization_id: string;
  readonly slug: string;
  readonly display_name: string;
  readonly org_role: OrgRole;
}

function toIsoOrNull(value: string | Date | null | undefined): string | null {
  if (!value) {
    return null;
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  const parsedMs = Date.parse(value);
  return Number.isNaN(parsedMs) ? null : new Date(parsedMs).toISOString();
}

async function queryUserRow(tx: DbTransaction, userId: string): Promise<UserRow | null> {
  const result = await tx.query<Record<string, unknown>>(
    `SELECT id, platform_role, mfa_enabled, email_verified_at_utc, last_auth_at_utc, deleted_at_utc
     FROM public.users
     WHERE id = $1::uuid
     LIMIT 1`,
    [userId],
  );
  const row = result.rows[0];
  if (!row) {
    return null;
  }
  return {
    id: String(row.id),
    platform_role: row.platform_role as PlatformRole,
    mfa_enabled: Boolean(row.mfa_enabled),
    email_verified_at_utc: row.email_verified_at_utc as string | Date | null,
    last_auth_at_utc: row.last_auth_at_utc as string | Date | null,
    deleted_at_utc: row.deleted_at_utc as string | Date | null,
  };
}

async function queryActiveOrganizations(
  tx: DbTransaction,
  userId: string,
  platformRole: PlatformRole,
): Promise<readonly ActiveOrganizationContext[]> {
  if (platformRole === "ADMIN") {
    return [];
  }

  const result = await tx.query<Record<string, unknown>>(
    `SELECT o.id AS organization_id, o.slug, o.display_name, m.org_role
     FROM public.organization_memberships m
     JOIN public.organizations o ON o.id = m.organization_id
     WHERE m.user_id = $1::uuid
       AND m.status = 'ACTIVE'
       AND o.status = 'ACTIVE'
     ORDER BY o.slug ASC`,
    [userId],
  );

  return result.rows.map((raw): ActiveOrganizationContext => {
    const row = raw as unknown as OrgMembershipRow;
    return {
      organizationId: String(row.organization_id),
      slug: String(row.slug),
      displayName: String(row.display_name),
      orgRole: row.org_role,
    };
  });
}

async function insertNonAdminAuditLog(
  tx: DbTransaction,
  input: {
    readonly createdAtUtc: string;
    readonly correlationId: string;
    readonly userId: string;
    readonly action: string;
    readonly metadataSafe: Record<string, unknown>;
  },
): Promise<void> {
  assertAuditMetadataSafe(input.metadataSafe);
  const scrubbed = scrubAuditMetadata(input.metadataSafe);

  await tx.query(
    `INSERT INTO public.audit_logs
       (created_at_utc, correlation_id, actor_id, actor_role, organization_id, action, resource_type, resource_id, reason, metadata_safe)
     VALUES
       ($1::timestamptz, $2::uuid, $3::uuid, 'ATHLETE', NULL, $4, 'User', $3::uuid, NULL, $5::jsonb)`,
    [input.createdAtUtc, input.correlationId, input.userId, input.action, JSON.stringify(scrubbed)],
  );
}

export function createPgUserRepository(executor?: DbExecutor): IdentityUserRepository {
  return {
    async findActorProfileByUserId(userId: string): Promise<StoredActorProfile | null> {
      return withRlsContext(
        { kind: "authenticated", userId },
        async (tx) => {
          const userRow = await queryUserRow(tx, userId);
          if (!userRow || userRow.deleted_at_utc !== null) {
            return null;
          }

          const activeOrganizations = await queryActiveOrganizations(
            tx,
            userId,
            userRow.platform_role,
          );

          return {
            userId: userRow.id,
            platformRole: userRow.platform_role,
            mfaEnabled: userRow.mfa_enabled,
            emailVerifiedAtUtc: toIsoOrNull(userRow.email_verified_at_utc),
            lastAuthAtUtc: toIsoOrNull(userRow.last_auth_at_utc),
            activeOrganizations,
          };
        },
        executor,
      );
    },

    async recordUserRegistrationAndConsent(input: RecordRegistrationInput): Promise<void> {
      await withRlsContext(
        { kind: "authenticated", userId: input.userId },
        async (tx) => {
          await tx.query(
            `INSERT INTO public.users
               (id, email, platform_role, mfa_enabled, email_verified_at_utc, last_auth_at_utc, created_at_utc, updated_at_utc)
             VALUES
               ($1::uuid, $2, 'ATHLETE', false, $3::timestamptz, NULL, $4::timestamptz, $4::timestamptz)
             ON CONFLICT (id) DO NOTHING`,
            [input.userId, input.email, input.emailVerifiedAtUtc, input.nowUtc],
          );

          await tx.query(
            `INSERT INTO public.consent_records
               (user_id, registration_id, purpose, consent_version, granted, acted_at_utc, actor_id, evidence_context)
             VALUES
               ($1::uuid, NULL, 'ACCOUNT_PRIVACY_POLICY', $2, true, $3::timestamptz, $1::uuid, $4)`,
            [input.userId, input.privacyConsentVersion, input.nowUtc, input.evidenceContext],
          );

          await insertNonAdminAuditLog(tx, {
            createdAtUtc: input.nowUtc,
            correlationId: input.correlationId,
            userId: input.userId,
            action: "USER_REGISTERED",
            metadataSafe: {
              flow: "athlete_register",
              consentPurpose: "ACCOUNT_PRIVACY_POLICY",
              consentVersion: input.privacyConsentVersion,
            },
          });
        },
        executor,
      );
    },

    async recordSuccessfulLogin(input: RecordLoginInput): Promise<StoredActorProfile | null> {
      return withRlsContext(
        { kind: "authenticated", userId: input.userId },
        async (tx) => {
          const userRow = await queryUserRow(tx, input.userId);
          if (!userRow || userRow.deleted_at_utc !== null) {
            return null;
          }

          await tx.query(
            `UPDATE public.users
             SET last_auth_at_utc = $2::timestamptz,
                 email_verified_at_utc = COALESCE(email_verified_at_utc, $3::timestamptz),
                 updated_at_utc = $2::timestamptz
             WHERE id = $1::uuid
               AND deleted_at_utc IS NULL`,
            [input.userId, input.nowUtc, input.emailVerifiedAtUtc],
          );

          if (userRow.platform_role !== "ADMIN") {
            await insertNonAdminAuditLog(tx, {
              createdAtUtc: input.nowUtc,
              correlationId: input.correlationId,
              userId: input.userId,
              action: "USER_LOGGED_IN",
              metadataSafe: {
                flow: input.isReauth ? "password_reauth" : "password_login",
                aal2Verified: input.aal2Verified,
              },
            });
          }

          const activeOrganizations = await queryActiveOrganizations(
            tx,
            input.userId,
            userRow.platform_role,
          );

          return {
            userId: userRow.id,
            platformRole: userRow.platform_role,
            mfaEnabled: userRow.mfa_enabled,
            emailVerifiedAtUtc:
              toIsoOrNull(userRow.email_verified_at_utc) ?? input.emailVerifiedAtUtc,
            lastAuthAtUtc: input.nowUtc,
            activeOrganizations,
          };
        },
        executor,
      );
    },

    async recordLogoutAudit(input: RecordLogoutAuditInput): Promise<void> {
      if (input.platformRole === "ADMIN") {
        return;
      }

      await withRlsContext(
        { kind: "authenticated", userId: input.userId },
        async (tx) => {
          await insertNonAdminAuditLog(tx, {
            createdAtUtc: input.nowUtc,
            correlationId: input.correlationId,
            userId: input.userId,
            action: "USER_LOGGED_OUT",
            metadataSafe: {
              flow: "logout",
            },
          });
        },
        executor,
      );
    },

    async recordRecoveryAudit(input: RecordRecoveryAuditInput): Promise<void> {
      if (input.platformRole === "ADMIN") {
        return;
      }

      await withRlsContext(
        { kind: "authenticated", userId: input.userId },
        async (tx) => {
          await insertNonAdminAuditLog(tx, {
            createdAtUtc: input.nowUtc,
            correlationId: input.correlationId,
            userId: input.userId,
            action: "USER_PASSWORD_RECOVERY_REQUESTED",
            metadataSafe: {
              flow: "password_recovery",
            },
          });
        },
        executor,
      );
    },

    async applyFavouriteSaveIntent(userId: string, eventId: string): Promise<boolean> {
      return withRlsContext(
        { kind: "authenticated", userId },
        async (tx) => {
          const result = await tx.query<{ readonly applied: boolean }>(
            `WITH target_event AS (
               SELECT id
               FROM public.events
               WHERE id = $2::uuid
                 AND status = 'PUBLISHED'
             ),
             inserted AS (
               INSERT INTO public.favourites (user_id, event_id)
               SELECT $1::uuid, id FROM target_event
               ON CONFLICT (user_id, event_id) DO NOTHING
               RETURNING event_id
             )
             SELECT EXISTS(SELECT 1 FROM target_event) AS applied`,
            [userId, eventId],
          );

          return Boolean(result.rows[0]?.applied);
        },
        executor,
      );
    },
  };
}
