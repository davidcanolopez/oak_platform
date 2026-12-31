import { withRlsContext, type DbExecutor } from "@/shared/infrastructure/db";
import {
  buildOrganizerParticipantsListResponse,
  type OrganizerParticipantsListResponse,
  type ParticipantRosterStatus,
} from "../domain/organizer-participants";

export interface ListEventParticipantsRepoInput {
  readonly actorUserId: string;
  readonly organizationId: string;
  readonly eventId: string;
  readonly modalityId?: string;
  readonly status?: ParticipantRosterStatus;
  readonly pagina: number;
  readonly pageSize: number;
  readonly limit: number;
  readonly offset: number;
}

export interface OrganizerParticipantsRepository {
  listEventParticipants(
    input: ListEventParticipantsRepoInput,
  ): Promise<OrganizerParticipantsListResponse>;
}

interface ParticipantListDbRow {
  readonly registration_id: string;
  readonly registration_code: string;
  readonly status: ParticipantRosterStatus;
  readonly event_modality_id: string;
  readonly modality_name: string;
  readonly total_cents: number | string;
  readonly currency: string;
  readonly confirmed_at_utc: Date | string | null;
  readonly full_name: string;
  readonly email: string;
  readonly phone: string | null;
  readonly emergency_contact: string | null;
  readonly club_or_team: string | null;
  readonly anonymized_at_utc: Date | string | null;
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

export function createPgOrganizerParticipantsRepository(
  executor?: DbExecutor,
): OrganizerParticipantsRepository {
  return {
    async listEventParticipants(
      input: ListEventParticipantsRepoInput,
    ): Promise<OrganizerParticipantsListResponse> {
      return withRlsContext(
        { kind: "authenticated", userId: input.actorUserId },
        async (tx) => {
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

          const countResult = await tx.query<{ readonly total_items: number | string }>(
            `SELECT COUNT(*)::int AS total_items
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
                ${modalityClause}`,
            params,
          );
          const totalItems = Number(countResult.rows[0]?.total_items ?? 0);
          if (totalItems === 0) {
            return buildOrganizerParticipantsListResponse([], input.pagina, input.pageSize, 0);
          }

          const listParams = [...params, input.limit, input.offset];
          const limitIdx = params.length + 1;
          const offsetIdx = params.length + 2;

          const listResult = await tx.query<Record<string, unknown>>(
            `SELECT
               r.id AS registration_id,
               r.registration_code,
               r.status,
               r.event_modality_id,
               em.name AS modality_name,
               r.total_cents,
               r.currency,
               r.confirmed_at_utc,
               rp.full_name,
               rp.email,
               rp.phone,
               rp.emergency_contact,
               rp.club_or_team,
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
             ORDER BY r.confirmed_at_utc DESC NULLS LAST, r.created_at_utc DESC, r.id ASC
             LIMIT $${limitIdx} OFFSET $${offsetIdx}`,
            listParams,
          );

          const rows = (listResult.rows as unknown as readonly ParticipantListDbRow[]).map(
            (row) => ({
              registrationId: row.registration_id,
              registrationCode: row.registration_code,
              status: row.status,
              eventModalityId: row.event_modality_id,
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
            }),
          );

          return buildOrganizerParticipantsListResponse(
            rows,
            input.pagina,
            input.pageSize,
            totalItems,
          );
        },
        executor,
      );
    },
  };
}
