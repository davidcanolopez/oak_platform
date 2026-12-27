import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { assertAuditMetadataSafe, scrubAuditMetadata } from "@/modules/audit-observability";
import type { ActiveOrganizationContext, OrgRole } from "@/modules/identity/domain/actor";
import { withRlsContext, type DbExecutor, type DbTransaction } from "@/shared/infrastructure/db";
import { withSystemBypassTx } from "@/shared/infrastructure/db/admin-client";
import {
  canVerifiedActorAcceptInvitedEmail,
  createInvitedMembership,
  toMembershipSummary,
  transitionAcceptInvitation,
  transitionReinviteRevokedMembership,
  transitionRevokeMembership,
  type MembershipStatus,
  type OrganizationMembership,
  type OrganizationMembershipSummary,
} from "../domain/membership";
import {
  toPublicOrganizationSummary,
  type PublicOrganizationSummary,
} from "../domain/organization";
import {
  alreadyActiveOrgMemberError,
  duplicateOpenInvitationError,
  invitationEmailMismatchForbiddenError,
  invitationExpiredOrConsumedError,
  orgForbiddenError,
  orgNotFoundError,
} from "../domain/organization-errors";
import type { ExplicitMembershipSnapshot } from "../domain/rbac-policy";

const ZERO_SHA256_HEX = "0".repeat(64);
const INVITATION_TOKEN_BYTES = 32;

export function generateInvitationToken(): string {
  return randomBytes(INVITATION_TOKEN_BYTES).toString("base64url");
}

export function hashInvitationTokenSha256(rawToken: string): string {
  return createHash("sha256").update(rawToken, "utf8").digest("hex");
}

export function verifyInvitationTokenHashConstantTime(
  computedHex: string,
  storedHex: string,
): boolean {
  const computedBuf = Buffer.from(computedHex, "utf8");
  const storedBuf = Buffer.from(storedHex, "utf8");
  const dummyBuf = Buffer.from(ZERO_SHA256_HEX, "utf8");

  if (computedBuf.length !== dummyBuf.length || storedBuf.length !== dummyBuf.length) {
    timingSafeEqual(dummyBuf, dummyBuf);
    return false;
  }

  return timingSafeEqual(computedBuf, storedBuf);
}

export interface CreateInvitationInput {
  readonly id?: string;
  readonly organizationId: string;
  readonly actorUserId: string;
  readonly orgRole: OrgRole;
  readonly invitedEmail: string;
  readonly invitationTokenHash: string;
  readonly correlationId: string;
  readonly nowUtc: Date;
}

export interface AcceptInvitationInput {
  readonly rawToken: string;
  readonly actorUserId: string;
  readonly correlationId: string;
  readonly nowUtc: Date;
}

export interface RevokeMembershipInput {
  readonly organizationId: string;
  readonly membershipId: string;
  readonly actorUserId: string;
  readonly correlationId: string;
  readonly nowUtc: Date;
}

export interface ReinviteMembershipInput {
  readonly organizationId: string;
  readonly membershipId: string;
  readonly actorUserId: string;
  readonly orgRole: OrgRole;
  readonly invitedEmail: string;
  readonly invitationTokenHash: string;
  readonly correlationId: string;
  readonly nowUtc: Date;
}

export interface ExpireStaleInvitationsInput {
  readonly correlationId: string;
  readonly nowUtc: Date;
}

export interface OrganizationMemberPage {
  readonly items: readonly OrganizationMembershipSummary[];
  readonly totalItems: number;
}

export interface OrganizationRepository {
  listActiveOrganizationsForUser(userId: string): Promise<readonly ActiveOrganizationContext[]>;
  getActorMembershipForOrganization(
    userId: string,
    organizationId: string,
  ): Promise<ExplicitMembershipSnapshot | null>;
  findPublicOrganizationSummary(organizationId: string): Promise<PublicOrganizationSummary | null>;
  listOrganizationMembers(input: {
    readonly actorUserId: string;
    readonly organizationId: string;
    readonly pagina: number;
    readonly pageSize: number;
  }): Promise<OrganizationMemberPage>;
  createInvitation(input: CreateInvitationInput): Promise<OrganizationMembershipSummary>;
  acceptInvitation(input: AcceptInvitationInput): Promise<OrganizationMembershipSummary>;
  revokeMembership(input: RevokeMembershipInput): Promise<OrganizationMembershipSummary>;
  reinviteMembership(input: ReinviteMembershipInput): Promise<OrganizationMembershipSummary>;
  expireStaleInvitations(input: ExpireStaleInvitationsInput): Promise<number>;
}

interface MembershipRow {
  readonly id: string;
  readonly organization_id: string;
  readonly user_id: string | null;
  readonly org_role: OrgRole;
  readonly status: MembershipStatus;
  readonly invited_email: string | null;
  readonly invitation_token_hash: string | null;
  readonly invitation_expires_at_utc: string | Date | null;
  readonly accepted_at_utc: string | Date | null;
  readonly revoked_at_utc: string | Date | null;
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

function mapMembershipRow(
  raw: Record<string, unknown>,
  includeTokenHash: boolean,
): OrganizationMembership {
  const row = raw as unknown as MembershipRow;
  return {
    id: String(row.id),
    organizationId: String(row.organization_id),
    userId: row.user_id ? String(row.user_id) : null,
    orgRole: row.org_role,
    status: row.status,
    invitedEmail: row.invited_email ? String(row.invited_email) : null,
    invitationTokenHash:
      includeTokenHash && row.invitation_token_hash ? String(row.invitation_token_hash) : null,
    invitationExpiresAtUtc: toIsoOrNull(row.invitation_expires_at_utc),
    acceptedAtUtc: toIsoOrNull(row.accepted_at_utc),
    revokedAtUtc: toIsoOrNull(row.revoked_at_utc),
  };
}

function isPgUniqueViolation(error: unknown): boolean {
  if (!error || typeof error !== "object") {
    return false;
  }
  return (error as { readonly code?: unknown }).code === "23505";
}

async function insertOrgAuditLog(
  tx: DbTransaction,
  input: {
    readonly createdAtUtc: string;
    readonly correlationId: string;
    readonly actorId: string | null;
    readonly actorRole: OrgRole | "SYSTEM_COMPENSATION";
    readonly organizationId: string;
    readonly action:
      "MEMBERSHIP_INVITED" | "MEMBERSHIP_ACCEPTED" | "MEMBERSHIP_REVOKED" | "MEMBERSHIP_REINVITED";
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
       ($1::timestamptz, $2::uuid, $3::uuid, $4, $5::uuid, $6, 'OrganizationMembership', $7::uuid, NULL, $8::jsonb)`,
    [
      input.createdAtUtc,
      input.correlationId,
      input.actorId,
      input.actorRole,
      input.organizationId,
      input.action,
      input.resourceId,
      JSON.stringify(scrubbed),
    ],
  );
}

async function assertOrganizationActive(tx: DbTransaction, organizationId: string): Promise<void> {
  const result = await tx.query<{ readonly status: string }>(
    `SELECT status
     FROM public.organizations
     WHERE id = $1::uuid
     LIMIT 1`,
    [organizationId],
  );
  const row = result.rows[0];
  if (!row || row.status !== "ACTIVE") {
    throw orgForbiddenError("La organización no está activa o no permite esta operación.");
  }
}

export function createPgOrganizationRepository(executor?: DbExecutor): OrganizationRepository {
  return {
    async listActiveOrganizationsForUser(
      userId: string,
    ): Promise<readonly ActiveOrganizationContext[]> {
      return withRlsContext(
        { kind: "authenticated", userId },
        async (tx) => {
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

          return result.rows.map((row) => ({
            organizationId: String(row.organization_id),
            slug: String(row.slug),
            displayName: String(row.display_name),
            orgRole: row.org_role as OrgRole,
          }));
        },
        executor,
      );
    },

    async getActorMembershipForOrganization(
      userId: string,
      organizationId: string,
    ): Promise<ExplicitMembershipSnapshot | null> {
      return withRlsContext(
        { kind: "authenticated", userId },
        async (tx) => {
          const result = await tx.query<Record<string, unknown>>(
            `SELECT m.organization_id, m.org_role, m.status, o.slug, o.display_name
             FROM public.organization_memberships m
             JOIN public.organizations o ON o.id = m.organization_id
             WHERE m.user_id = $1::uuid
               AND m.organization_id = $2::uuid
               AND o.status = 'ACTIVE'
             ORDER BY CASE m.status WHEN 'ACTIVE' THEN 0 WHEN 'INVITED' THEN 1 ELSE 2 END
             LIMIT 1`,
            [userId, organizationId],
          );
          const row = result.rows[0];
          if (!row) {
            return null;
          }
          return {
            organizationId: String(row.organization_id),
            orgRole: row.org_role as OrgRole,
            status: row.status as MembershipStatus,
            slug: String(row.slug),
            displayName: String(row.display_name),
          };
        },
        executor,
      );
    },

    async findPublicOrganizationSummary(
      organizationId: string,
    ): Promise<PublicOrganizationSummary | null> {
      return withRlsContext(
        { kind: "anonymous" },
        async (tx) => {
          const result = await tx.query<Record<string, unknown>>(
            `SELECT id, slug, display_name, municipality
             FROM public.organizations
             WHERE id = $1::uuid
               AND status = 'ACTIVE'
             LIMIT 1`,
            [organizationId],
          );
          const row = result.rows[0];
          if (!row) {
            return null;
          }
          return toPublicOrganizationSummary({
            id: String(row.id),
            slug: String(row.slug),
            displayName: String(row.display_name),
            municipality: String(row.municipality),
          });
        },
        executor,
      );
    },

    async listOrganizationMembers(input): Promise<OrganizationMemberPage> {
      const offset = (input.pagina - 1) * input.pageSize;
      return withRlsContext(
        { kind: "authenticated", userId: input.actorUserId },
        async (tx) => {
          const countRes = await tx.query<{ readonly total: string | number }>(
            `SELECT COUNT(*)::int AS total
             FROM public.organization_memberships
             WHERE organization_id = $1::uuid`,
            [input.organizationId],
          );
          const totalItems = Number(countRes.rows[0]?.total ?? 0);

          const listRes = await tx.query<Record<string, unknown>>(
            `SELECT id, organization_id, user_id, org_role, status,
                    invited_email, invitation_expires_at_utc, accepted_at_utc, revoked_at_utc
             FROM public.organization_memberships
             WHERE organization_id = $1::uuid
             ORDER BY
               CASE status WHEN 'ACTIVE' THEN 0 WHEN 'INVITED' THEN 1 ELSE 2 END ASC,
               created_at_utc ASC,
               id ASC
             LIMIT $2::int
             OFFSET $3::int`,
            [input.organizationId, input.pageSize, offset],
          );

          return {
            items: listRes.rows.map((row) => toMembershipSummary(mapMembershipRow(row, false))),
            totalItems,
          };
        },
        executor,
      );
    },

    async createInvitation(input: CreateInvitationInput): Promise<OrganizationMembershipSummary> {
      const draft = createInvitedMembership({
        id: input.id ?? "00000000-0000-4000-8000-000000000000",
        organizationId: input.organizationId,
        orgRole: input.orgRole,
        invitedEmail: input.invitedEmail,
        invitationTokenHash: input.invitationTokenHash,
        nowUtc: input.nowUtc,
      });
      const nowIso = input.nowUtc.toISOString();

      return withRlsContext(
        { kind: "authenticated", userId: input.actorUserId },
        async (tx) => {
          await assertOrganizationActive(tx, input.organizationId);

          const existing = await tx.query<{ readonly id: string }>(
            `SELECT id
             FROM public.organization_memberships
             WHERE organization_id = $1::uuid
               AND status = 'INVITED'
               AND lower(invited_email) = lower($2)
             LIMIT 1`,
            [draft.organizationId, draft.invitedEmail],
          );
          if (existing.rows.length > 0) {
            throw duplicateOpenInvitationError();
          }

          let insertedRow: Record<string, unknown>;
          try {
            const inserted = await tx.query<Record<string, unknown>>(
              `INSERT INTO public.organization_memberships
                 (organization_id, user_id, org_role, status, invited_email, invitation_token_hash, invitation_expires_at_utc, accepted_at_utc, revoked_at_utc, created_at_utc, updated_at_utc)
               VALUES
                 ($1::uuid, NULL, $2, 'INVITED', $3, $4, $5::timestamptz, NULL, NULL, $6::timestamptz, $6::timestamptz)
               RETURNING id, organization_id, user_id, org_role, status,
                         invited_email, invitation_expires_at_utc, accepted_at_utc, revoked_at_utc`,
              [
                draft.organizationId,
                draft.orgRole,
                draft.invitedEmail,
                draft.invitationTokenHash,
                draft.invitationExpiresAtUtc,
                nowIso,
              ],
            );
            insertedRow = inserted.rows[0] as Record<string, unknown>;
          } catch (error) {
            if (isPgUniqueViolation(error)) {
              throw duplicateOpenInvitationError();
            }
            throw error;
          }

          const created = mapMembershipRow(insertedRow, false);

          await insertOrgAuditLog(tx, {
            createdAtUtc: nowIso,
            correlationId: input.correlationId,
            actorId: input.actorUserId,
            actorRole: "ORG_OWNER",
            organizationId: created.organizationId,
            action: "MEMBERSHIP_INVITED",
            resourceId: created.id,
            metadataSafe: {
              flow: "org_invite",
              orgRole: created.orgRole,
              expiresAtUtc: created.invitationExpiresAtUtc,
            },
          });

          return toMembershipSummary(created);
        },
        executor,
      );
    },

    async acceptInvitation(input: AcceptInvitationInput): Promise<OrganizationMembershipSummary> {
      const computedHash = hashInvitationTokenSha256(input.rawToken);
      const nowIso = input.nowUtc.toISOString();

      return withSystemBypassTx(
        {
          scope: "SYSTEM_COMPENSATION",
          correlationId: input.correlationId,
          reason: "Accept closed organization invitation by SHA-256 token hash",
        },
        async (tx) => {
          const lookup = await tx.query<Record<string, unknown>>(
            `SELECT id, organization_id, user_id, org_role, status,
                    invited_email, invitation_token_hash, invitation_expires_at_utc, accepted_at_utc, revoked_at_utc
             FROM public.organization_memberships
             WHERE invitation_token_hash = $1
             LIMIT 1
             FOR UPDATE`,
            [computedHash],
          );

          const rawRow = lookup.rows[0];
          if (!rawRow) {
            verifyInvitationTokenHashConstantTime(computedHash, ZERO_SHA256_HEX);
            throw invitationExpiredOrConsumedError();
          }

          const current = mapMembershipRow(rawRow, true);
          const tokenHashMatches = current.invitationTokenHash
            ? verifyInvitationTokenHashConstantTime(computedHash, current.invitationTokenHash)
            : verifyInvitationTokenHashConstantTime(computedHash, ZERO_SHA256_HEX);
          if (!tokenHashMatches) {
            throw invitationExpiredOrConsumedError();
          }

          await assertOrganizationActive(tx, current.organizationId);

          const activeCheck = await tx.query<{ readonly id: string }>(
            `SELECT id
             FROM public.organization_memberships
             WHERE organization_id = $1::uuid
               AND user_id = $2::uuid
               AND status = 'ACTIVE'
             LIMIT 1`,
            [current.organizationId, input.actorUserId],
          );

          const next = transitionAcceptInvitation(current, {
            actorUserId: input.actorUserId,
            tokenHashMatches,
            actorAlreadyActiveInOrg: activeCheck.rows.length > 0,
            nowUtc: input.nowUtc,
          });

          // AMB-P5-02 fail-closed: require verified, non-deleted account matching invited_email
          // without consuming the token or disclosing invited_email on mismatch.
          const userRes = await tx.query<{
            readonly email: string | null;
            readonly email_verified_at_utc: string | Date | null;
            readonly deleted_at_utc: string | Date | null;
          }>(
            `SELECT email, email_verified_at_utc, deleted_at_utc
             FROM public.users
             WHERE id = $1::uuid
             LIMIT 1`,
            [input.actorUserId],
          );
          const userRow = userRes.rows[0];
          const actorEmailSnapshot = userRow
            ? {
                email: userRow.email ? String(userRow.email) : null,
                emailVerifiedAtUtc: toIsoOrNull(userRow.email_verified_at_utc),
                deletedAtUtc: toIsoOrNull(userRow.deleted_at_utc),
              }
            : null;
          if (!canVerifiedActorAcceptInvitedEmail(actorEmailSnapshot, current.invitedEmail)) {
            throw invitationEmailMismatchForbiddenError();
          }

          try {
            await tx.query(
              `UPDATE public.organization_memberships
               SET user_id = $2::uuid,
                   status = 'ACTIVE',
                   invited_email = NULL,
                   invitation_token_hash = NULL,
                   invitation_expires_at_utc = NULL,
                   accepted_at_utc = $3::timestamptz,
                   revoked_at_utc = NULL,
                   updated_at_utc = $3::timestamptz
               WHERE id = $1::uuid
                 AND status = 'INVITED'`,
              [next.id, next.userId, nowIso],
            );
          } catch (error) {
            if (isPgUniqueViolation(error)) {
              throw alreadyActiveOrgMemberError();
            }
            throw error;
          }

          await insertOrgAuditLog(tx, {
            createdAtUtc: nowIso,
            correlationId: input.correlationId,
            actorId: input.actorUserId,
            actorRole: next.orgRole,
            organizationId: next.organizationId,
            action: "MEMBERSHIP_ACCEPTED",
            resourceId: next.id,
            metadataSafe: {
              flow: "org_invite_accept",
              orgRole: next.orgRole,
            },
          });

          return toMembershipSummary(next);
        },
        executor,
      );
    },

    async revokeMembership(input: RevokeMembershipInput): Promise<OrganizationMembershipSummary> {
      const nowIso = input.nowUtc.toISOString();

      return withRlsContext(
        { kind: "authenticated", userId: input.actorUserId },
        async (tx) => {
          const lockedRowsRes = await tx.query<Record<string, unknown>>(
            `SELECT id, organization_id, user_id, org_role, status,
                    invited_email, invitation_expires_at_utc, accepted_at_utc, revoked_at_utc
             FROM public.organization_memberships
             WHERE organization_id = $1::uuid
             ORDER BY id ASC
             FOR UPDATE`,
            [input.organizationId],
          );

          const lockedMemberships = lockedRowsRes.rows.map((row) => mapMembershipRow(row, false));
          const target = lockedMemberships.find((row) => row.id === input.membershipId);
          if (!target) {
            throw orgNotFoundError(
              "No se ha encontrado la membresía solicitada en esta organización.",
            );
          }

          const activeOrgOwnerCount = lockedMemberships.filter(
            (row) => row.status === "ACTIVE" && row.orgRole === "ORG_OWNER",
          ).length;

          const next = transitionRevokeMembership(target, {
            activeOrgOwnerCount,
            nowUtc: input.nowUtc,
          });

          // Insert AuditLog prior to UPDATE so self-revocation (with >= 2 owners) still satisfies RLS.
          await insertOrgAuditLog(tx, {
            createdAtUtc: nowIso,
            correlationId: input.correlationId,
            actorId: input.actorUserId,
            actorRole: "ORG_OWNER",
            organizationId: next.organizationId,
            action: "MEMBERSHIP_REVOKED",
            resourceId: next.id,
            metadataSafe: {
              flow: "org_revoke",
              previousStatus: target.status,
              orgRole: next.orgRole,
            },
          });

          await tx.query(
            `UPDATE public.organization_memberships
             SET user_id = $2::uuid,
                 status = 'REVOKED',
                 invited_email = NULL,
                 invitation_token_hash = NULL,
                 invitation_expires_at_utc = NULL,
                 revoked_at_utc = $3::timestamptz,
                 updated_at_utc = $3::timestamptz
             WHERE id = $1::uuid
               AND organization_id = $4::uuid`,
            [next.id, next.userId, nowIso, next.organizationId],
          );

          return toMembershipSummary(next);
        },
        executor,
      );
    },

    async reinviteMembership(
      input: ReinviteMembershipInput,
    ): Promise<OrganizationMembershipSummary> {
      const nowIso = input.nowUtc.toISOString();

      return withRlsContext(
        { kind: "authenticated", userId: input.actorUserId },
        async (tx) => {
          await assertOrganizationActive(tx, input.organizationId);

          const targetRes = await tx.query<Record<string, unknown>>(
            `SELECT id, organization_id, user_id, org_role, status,
                    invited_email, invitation_expires_at_utc, accepted_at_utc, revoked_at_utc
             FROM public.organization_memberships
             WHERE id = $1::uuid
               AND organization_id = $2::uuid
             LIMIT 1
             FOR UPDATE`,
            [input.membershipId, input.organizationId],
          );

          const rawTarget = targetRes.rows[0];
          if (!rawTarget) {
            throw orgNotFoundError(
              "No se ha encontrado la membresía solicitada en esta organización.",
            );
          }

          const current = mapMembershipRow(rawTarget, false);
          const next = transitionReinviteRevokedMembership(current, {
            orgRole: input.orgRole,
            invitedEmail: input.invitedEmail,
            invitationTokenHash: input.invitationTokenHash,
            nowUtc: input.nowUtc,
          });

          const existing = await tx.query<{ readonly id: string }>(
            `SELECT id
             FROM public.organization_memberships
             WHERE organization_id = $1::uuid
               AND status = 'INVITED'
               AND lower(invited_email) = lower($2)
               AND id <> $3::uuid
             LIMIT 1`,
            [next.organizationId, next.invitedEmail, next.id],
          );
          if (existing.rows.length > 0) {
            throw duplicateOpenInvitationError();
          }

          try {
            await tx.query(
              `UPDATE public.organization_memberships
               SET user_id = NULL,
                   org_role = $2,
                   status = 'INVITED',
                   invited_email = $3,
                   invitation_token_hash = $4,
                   invitation_expires_at_utc = $5::timestamptz,
                   accepted_at_utc = NULL,
                   revoked_at_utc = NULL,
                   updated_at_utc = $6::timestamptz
               WHERE id = $1::uuid
                 AND organization_id = $7::uuid`,
              [
                next.id,
                next.orgRole,
                next.invitedEmail,
                next.invitationTokenHash,
                next.invitationExpiresAtUtc,
                nowIso,
                next.organizationId,
              ],
            );
          } catch (error) {
            if (isPgUniqueViolation(error)) {
              throw duplicateOpenInvitationError();
            }
            throw error;
          }

          await insertOrgAuditLog(tx, {
            createdAtUtc: nowIso,
            correlationId: input.correlationId,
            actorId: input.actorUserId,
            actorRole: "ORG_OWNER",
            organizationId: next.organizationId,
            action: "MEMBERSHIP_REINVITED",
            resourceId: next.id,
            metadataSafe: {
              flow: "org_reinvite",
              orgRole: next.orgRole,
              expiresAtUtc: next.invitationExpiresAtUtc,
            },
          });

          return toMembershipSummary(next);
        },
        executor,
      );
    },

    async expireStaleInvitations(input: ExpireStaleInvitationsInput): Promise<number> {
      const nowIso = input.nowUtc.toISOString();

      return withSystemBypassTx(
        {
          scope: "SYSTEM_COMPENSATION",
          correlationId: input.correlationId,
          reason: "Expire stale INVITED organization memberships older than 72 hours",
        },
        async (tx) => {
          const staleRes = await tx.query<Record<string, unknown>>(
            `SELECT id, organization_id, user_id, org_role, status,
                    invited_email, invitation_expires_at_utc, accepted_at_utc, revoked_at_utc
             FROM public.organization_memberships
             WHERE status = 'INVITED'
               AND invitation_expires_at_utc <= $1::timestamptz
             ORDER BY id ASC
             FOR UPDATE SKIP LOCKED`,
            [nowIso],
          );

          let expiredCount = 0;
          for (const rawRow of staleRes.rows) {
            const current = mapMembershipRow(rawRow, false);
            const next = transitionRevokeMembership(current, {
              activeOrgOwnerCount: 0,
              nowUtc: input.nowUtc,
            });

            await tx.query(
              `UPDATE public.organization_memberships
               SET user_id = NULL,
                   status = 'REVOKED',
                   invited_email = NULL,
                   invitation_token_hash = NULL,
                   invitation_expires_at_utc = NULL,
                   revoked_at_utc = $2::timestamptz,
                   updated_at_utc = $2::timestamptz
               WHERE id = $1::uuid`,
              [next.id, nowIso],
            );

            await insertOrgAuditLog(tx, {
              createdAtUtc: nowIso,
              correlationId: input.correlationId,
              actorId: null,
              actorRole: "SYSTEM_COMPENSATION",
              organizationId: next.organizationId,
              action: "MEMBERSHIP_REVOKED",
              resourceId: next.id,
              metadataSafe: {
                flow: "org_invite_expire",
                previousStatus: "INVITED",
                orgRole: next.orgRole,
              },
            });

            expiredCount += 1;
          }

          return expiredCount;
        },
        executor,
      );
    },
  };
}
