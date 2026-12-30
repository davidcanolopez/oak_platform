import { assertAuditMetadataSafe, scrubAuditMetadata } from "@/modules/audit-observability";
import type { OrgRole } from "@/modules/identity/domain/actor";
import { withRlsContext, type DbExecutor, type DbTransaction } from "@/shared/infrastructure/db";
import type { ParticipantRosterStatus } from "../domain/organizer-participants";
import {
  buildParticipantsCsvExportAuditMetadata,
  csvExportLimitExceededError,
  MAX_CSV_EXPORT_ROWS,
  type ParticipantCsvDbInput,
} from "../domain/participants-csv";

export interface ExportEventParticipantsCsvRepoInput {
  readonly actorUserId: string;
  readonly actorRole: Extract<OrgRole, "ORG_OWNER" | "ORG_MANAGER">;
  readonly organizationId: string;
  readonly eventId: string;
  readonly modalityId?: string;
  readonly status?: ParticipantRosterStatus;
  readonly correlationId: string;
  readonly nowUtc: Date;
}

export interface ExportEventParticipantsCsvRepoOutput {
  readonly eventSlug: string;
  readonly rows: readonly ParticipantCsvDbInput[];
  readonly auditLogId: string;
}

export interface ParticipantsCsvRepository {
  exportEventParticipantsCsv(
    input: ExportEventParticipantsCsvRepoInput,
  ): Promise<ExportEventParticipantsCsvRepoOutput | null>;
}

interface ParticipantCsvDbRow {
  readonly registration_id: string;
  readonly registration_code: string;
  readonly modality_name: string;
  readonly status: ParticipantRosterStatus;
  readonly full_name: string;
  readonly email: string;
  readonly club_or_team: string | null;
  readonly phone: string | null;
  readonly emergency_contact: string | null;
  readonly total_cents: number | string;
  readonly currency: string;
  readonly confirmed_at_utc: Date | string | null;
  readonly anonymized_at_utc: Date | string | null;
}

export interface InsertParticipantsExportAuditLogInput {
  readonly createdAtUtc: string;
  readonly correlationId: string;
  readonly actorId: string;
  readonly actorRole: Extract<OrgRole, "ORG_OWNER" | "ORG_MANAGER">;
  readonly organizationId: string;
  readonly eventId: string;
  readonly metadataSafe: Record<string, unknown>;
}

function toNullableUtcIsoString(value: Date | string | null): string | null {
  if (value === null) {
    return null;
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  return new Date(value).toISOString();
}

export async function insertParticipantsExportAuditLog(
  tx: DbTransaction,
  input: InsertParticipantsExportAuditLogInput,
): Promise<string> {
  assertAuditMetadataSafe(input.metadataSafe);
  const scrubbed = scrubAuditMetadata(input.metadataSafe);

  const result = await tx.query<{ readonly id: string }>(
    `INSERT INTO public.audit_logs
       (created_at_utc, correlation_id, actor_id, actor_role, organization_id, action, resource_type, resource_id, reason, metadata_safe)
     VALUES
       ($1::timestamptz, $2::uuid, $3::uuid, $4, $5::uuid, 'PARTICIPANTS_EXPORTED_CSV', 'Event', $6::uuid, NULL, $7::jsonb)
     RETURNING id`,
    [
      input.createdAtUtc,
      input.correlationId,
      input.actorId,
      input.actorRole,
      input.organizationId,
      input.eventId,
      JSON.stringify(scrubbed),
    ],
  );

  const auditLogId = result.rows[0]?.id;
  if (!auditLogId) {
    throw new Error("Audit log insert did not return an identifier.");
  }
  return String(auditLogId);
}

export function createPgParticipantsCsvRepository(
  executor?: DbExecutor,
): ParticipantsCsvRepository {
  return {
    async exportEventParticipantsCsv(
      input: ExportEventParticipantsCsvRepoInput,
    ): Promise<ExportEventParticipantsCsvRepoOutput | null> {
      return withRlsContext(
        { kind: "authenticated", userId: input.actorUserId },
        async (tx) => {
          const eventResult = await tx.query<{ readonly slug: string }>(
            `SELECT e.slug
               FROM public.events e
               INNER JOIN public.organizations o
                 ON o.id = e.organization_id
                AND o.status = 'ACTIVE'
              WHERE e.id = $1::uuid
                AND e.organization_id = $2::uuid
              LIMIT 1`,
            [input.eventId, input.organizationId],
          );
          const eventRow = eventResult.rows[0];
          if (!eventRow) {
            return null;
          }

          const params: unknown[] = [input.eventId, input.organizationId];
          let statusClause: string;
          if (input.status !== undefined) {
            params.push(input.status);
            statusClause = `AND r.status = $${params.length}`;
          } else {
            statusClause =
              "AND r.status IN ('CONFIRMED', 'PENDING_PAYMENT', 'CANCELLED', 'REFUNDED')";
          }

          let modalityClause = "";
          if (input.modalityId !== undefined) {
            params.push(input.modalityId);
            modalityClause = `AND r.event_modality_id = $${params.length}::uuid`;
          }

          const queryParams = [...params, MAX_CSV_EXPORT_ROWS + 1];
          const limitIdx = params.length + 1;

          const listResult = await tx.query<Record<string, unknown>>(
            `SELECT
               r.id AS registration_id,
               r.registration_code,
               em.name AS modality_name,
               r.status,
               rp.full_name,
               rp.email,
               rp.club_or_team,
               rp.phone,
               rp.emergency_contact,
               r.total_cents,
               r.currency,
               r.confirmed_at_utc,
               rp.anonymized_at_utc
              FROM public.registrations r
              INNER JOIN public.registration_participants rp
                ON rp.registration_id = r.id
              INNER JOIN public.events e
                ON e.id = r.event_id
              INNER JOIN public.organizations o
                ON o.id = e.organization_id
               AND o.status = 'ACTIVE'
              INNER JOIN public.event_modalities em
                ON em.id = r.event_modality_id
               AND em.event_id = e.id
             WHERE e.id = $1::uuid
               AND e.organization_id = $2::uuid
               ${statusClause}
               ${modalityClause}
             ORDER BY r.confirmed_at_utc ASC NULLS LAST, r.created_at_utc ASC, r.id ASC
             LIMIT $${limitIdx}`,
            queryParams,
          );

          const rawRows = listResult.rows as unknown as readonly ParticipantCsvDbRow[];
          if (rawRows.length > MAX_CSV_EXPORT_ROWS) {
            throw csvExportLimitExceededError();
          }

          const rows: ParticipantCsvDbInput[] = rawRows.map((row) => ({
            registrationId: row.registration_id,
            registrationCode: row.registration_code,
            status: row.status,
            modalityName: row.modality_name,
            totalCents: Number(row.total_cents),
            currency: row.currency,
            confirmedAtUtc: toNullableUtcIsoString(row.confirmed_at_utc),
            fullName: row.full_name,
            email: row.email,
            phone: row.phone,
            emergencyContact: row.emergency_contact,
            clubOrTeam: row.club_or_team,
            anonymizedAtUtc: toNullableUtcIsoString(row.anonymized_at_utc),
          }));

          const metadataSafe = buildParticipantsCsvExportAuditMetadata({
            rowCount: rows.length,
            hasModalityFilter: input.modalityId !== undefined,
            statusFilter: input.status ?? "ALL_NON_DRAFT",
          });

          const auditLogId = await insertParticipantsExportAuditLog(tx, {
            createdAtUtc: input.nowUtc.toISOString(),
            correlationId: input.correlationId,
            actorId: input.actorUserId,
            actorRole: input.actorRole,
            organizationId: input.organizationId,
            eventId: input.eventId,
            metadataSafe: { ...metadataSafe },
          });

          return {
            eventSlug: eventRow.slug,
            rows,
            auditLogId,
          };
        },
        executor,
      );
    },
  };
}
