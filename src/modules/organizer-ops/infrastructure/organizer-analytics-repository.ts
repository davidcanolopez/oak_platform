import { withRlsContext, type DbExecutor } from "@/shared/infrastructure/db";
import {
  buildEventAnalyticsResponse,
  buildOrganizerWorkspaceSummaryResponse,
  parsePgNonNegativeSafeInt,
  type EventAnalyticsResponse,
  type OrganizerWorkspaceSummaryResponse,
} from "../domain/organizer-analytics";

export interface GetOrganizerWorkspaceSummaryRepoInput {
  readonly actorUserId: string;
  readonly organizationId: string;
}

export interface GetEventAnalyticsRepoInput {
  readonly actorUserId: string;
  readonly organizationId: string;
  readonly eventId: string;
  readonly modalityId?: string;
}

export type EventAnalyticsRepoResult =
  | { readonly kind: "ok"; readonly analytics: EventAnalyticsResponse }
  | { readonly kind: "event_not_found" }
  | { readonly kind: "modality_not_found" };

export interface OrganizerAnalyticsRepository {
  getOrganizerWorkspaceSummary(
    input: GetOrganizerWorkspaceSummaryRepoInput,
  ): Promise<OrganizerWorkspaceSummaryResponse | null>;
  getEventAnalytics(input: GetEventAnalyticsRepoInput): Promise<EventAnalyticsRepoResult>;
}

interface SummaryAggregateDbRow {
  readonly organization_id: string;
  readonly display_name: string;
  readonly total_events_count: unknown;
  readonly published_events_count: unknown;
  readonly draft_events_count: unknown;
  readonly confirmed_registrations_count: unknown;
  readonly gross_test_revenue_cents: unknown;
  readonly refunded_test_revenue_cents: unknown;
}

interface EventAnalyticsAggregateDbRow {
  readonly capacity_limit: unknown;
  readonly reserved_count: unknown;
  readonly confirmed_count: unknown;
  readonly pending_payment_count: unknown;
  readonly cancelled_count: unknown;
  readonly refunded_count: unknown;
  readonly gross_test_revenue_cents: unknown;
  readonly refunded_test_revenue_cents: unknown;
}

export function createPgOrganizerAnalyticsRepository(
  executor?: DbExecutor,
): OrganizerAnalyticsRepository {
  return {
    async getOrganizerWorkspaceSummary(
      input: GetOrganizerWorkspaceSummaryRepoInput,
    ): Promise<OrganizerWorkspaceSummaryResponse | null> {
      return withRlsContext(
        { kind: "authenticated", userId: input.actorUserId },
        async (tx) => {
          const result = await tx.query<Record<string, unknown>>(
            `WITH org_row AS (
               SELECT o.id, o.display_name
                 FROM public.organizations o
                WHERE o.id = $1::uuid
                  AND o.status = 'ACTIVE'
             ),
             event_counts AS (
               SELECT
                 COUNT(*)::bigint AS total_events_count,
                 COUNT(*) FILTER (WHERE e.status = 'PUBLISHED')::bigint AS published_events_count,
                 COUNT(*) FILTER (WHERE e.status = 'DRAFT')::bigint AS draft_events_count
                 FROM public.events e
                 INNER JOIN org_row o ON o.id = e.organization_id
             ),
             reg_counts AS (
               SELECT
                 COUNT(*) FILTER (WHERE r.status = 'CONFIRMED')::bigint AS confirmed_registrations_count
                 FROM public.registrations r
                 INNER JOIN public.events e ON e.id = r.event_id
                 INNER JOIN org_row o ON o.id = e.organization_id
             ),
             payment_totals AS (
               SELECT
                 COALESCE(
                   SUM(p.amount_cents) FILTER (
                     WHERE p.status IN ('SUCCEEDED', 'REFUNDED')
                       AND p.mode = 'test'
                       AND p.currency = 'EUR'
                       AND r.currency = 'EUR'
                       AND r.status IN ('CONFIRMED', 'CANCELLED', 'REFUNDED')
                   ),
                   0
                 )::bigint AS gross_test_revenue_cents,
                 COALESCE(
                   SUM(p.amount_cents) FILTER (
                     WHERE p.status = 'REFUNDED'
                       AND p.mode = 'test'
                       AND p.currency = 'EUR'
                       AND r.currency = 'EUR'
                       AND r.status IN ('CONFIRMED', 'CANCELLED', 'REFUNDED')
                   ),
                   0
                 )::bigint AS refunded_test_revenue_cents
                 FROM public.payments p
                 INNER JOIN public.registrations r ON r.id = p.registration_id
                 INNER JOIN public.events e ON e.id = r.event_id
                 INNER JOIN org_row o ON o.id = e.organization_id
             )
             SELECT
               o.id AS organization_id,
               o.display_name,
               ec.total_events_count::text AS total_events_count,
               ec.published_events_count::text AS published_events_count,
               ec.draft_events_count::text AS draft_events_count,
               rc.confirmed_registrations_count::text AS confirmed_registrations_count,
               pt.gross_test_revenue_cents::text AS gross_test_revenue_cents,
               pt.refunded_test_revenue_cents::text AS refunded_test_revenue_cents
               FROM org_row o
              CROSS JOIN event_counts ec
              CROSS JOIN reg_counts rc
              CROSS JOIN payment_totals pt`,
            [input.organizationId],
          );

          const row = result.rows[0] as unknown as SummaryAggregateDbRow | undefined;
          if (!row) {
            return null;
          }

          return buildOrganizerWorkspaceSummaryResponse({
            organizationId: row.organization_id,
            displayName: row.display_name,
            totalEventsCount: parsePgNonNegativeSafeInt(row.total_events_count),
            publishedEventsCount: parsePgNonNegativeSafeInt(row.published_events_count),
            draftEventsCount: parsePgNonNegativeSafeInt(row.draft_events_count),
            confirmedRegistrationsCount: parsePgNonNegativeSafeInt(
              row.confirmed_registrations_count,
            ),
            grossTestRevenueCents: parsePgNonNegativeSafeInt(row.gross_test_revenue_cents),
            refundedTestRevenueCents: parsePgNonNegativeSafeInt(row.refunded_test_revenue_cents),
          });
        },
        executor,
      );
    },

    async getEventAnalytics(input: GetEventAnalyticsRepoInput): Promise<EventAnalyticsRepoResult> {
      return withRlsContext(
        { kind: "authenticated", userId: input.actorUserId },
        async (tx) => {
          const eventCheck = await tx.query<{ readonly id: string }>(
            `SELECT e.id
               FROM public.events e
               INNER JOIN public.organizations o
                 ON o.id = e.organization_id
                AND o.status = 'ACTIVE'
              WHERE e.id = $1::uuid
                AND e.organization_id = $2::uuid
              LIMIT 1`,
            [input.eventId, input.organizationId],
          );
          if (eventCheck.rows.length === 0) {
            return { kind: "event_not_found" };
          }

          const params: unknown[] = [input.eventId, input.organizationId];
          let modalityFilterEm = "";
          let modalityFilterR = "";
          if (input.modalityId !== undefined) {
            const modCheck = await tx.query<{ readonly id: string }>(
              `SELECT em.id
                 FROM public.event_modalities em
                WHERE em.id = $1::uuid
                  AND em.event_id = $2::uuid
                LIMIT 1`,
              [input.modalityId, input.eventId],
            );
            if (modCheck.rows.length === 0) {
              return { kind: "modality_not_found" };
            }
            params.push(input.modalityId);
            modalityFilterEm = "AND em.id = $3::uuid";
            modalityFilterR = "AND r.event_modality_id = $3::uuid";
          }

          const result = await tx.query<Record<string, unknown>>(
            `WITH capacity_totals AS (
               SELECT
                 COALESCE(SUM(em.capacity_limit), 0)::bigint AS capacity_limit,
                 COALESCE(SUM(em.reserved_count), 0)::bigint AS reserved_count
                 FROM public.event_modalities em
                 INNER JOIN public.events e ON e.id = em.event_id
                 INNER JOIN public.organizations o
                   ON o.id = e.organization_id
                  AND o.status = 'ACTIVE'
                WHERE e.id = $1::uuid
                  AND e.organization_id = $2::uuid
                  ${modalityFilterEm}
             ),
             reg_counts AS (
               SELECT
                 COUNT(*) FILTER (WHERE r.status = 'CONFIRMED')::bigint AS confirmed_count,
                 COUNT(*) FILTER (WHERE r.status = 'PENDING_PAYMENT')::bigint AS pending_payment_count,
                 COUNT(*) FILTER (WHERE r.status = 'CANCELLED')::bigint AS cancelled_count,
                 COUNT(*) FILTER (WHERE r.status = 'REFUNDED')::bigint AS refunded_count
                 FROM public.registrations r
                 INNER JOIN public.events e ON e.id = r.event_id
                 INNER JOIN public.organizations o
                   ON o.id = e.organization_id
                  AND o.status = 'ACTIVE'
                WHERE e.id = $1::uuid
                  AND e.organization_id = $2::uuid
                  ${modalityFilterR}
             ),
             payment_totals AS (
               SELECT
                 COALESCE(
                   SUM(p.amount_cents) FILTER (
                     WHERE p.status IN ('SUCCEEDED', 'REFUNDED')
                       AND p.mode = 'test'
                       AND p.currency = 'EUR'
                       AND r.currency = 'EUR'
                       AND r.status IN ('CONFIRMED', 'CANCELLED', 'REFUNDED')
                   ),
                   0
                 )::bigint AS gross_test_revenue_cents,
                 COALESCE(
                   SUM(p.amount_cents) FILTER (
                     WHERE p.status = 'REFUNDED'
                       AND p.mode = 'test'
                       AND p.currency = 'EUR'
                       AND r.currency = 'EUR'
                       AND r.status IN ('CONFIRMED', 'CANCELLED', 'REFUNDED')
                   ),
                   0
                 )::bigint AS refunded_test_revenue_cents
                 FROM public.payments p
                 INNER JOIN public.registrations r ON r.id = p.registration_id
                 INNER JOIN public.events e ON e.id = r.event_id
                 INNER JOIN public.organizations o
                   ON o.id = e.organization_id
                  AND o.status = 'ACTIVE'
                WHERE e.id = $1::uuid
                  AND e.organization_id = $2::uuid
                  ${modalityFilterR}
             )
             SELECT
               ct.capacity_limit::text AS capacity_limit,
               ct.reserved_count::text AS reserved_count,
               rc.confirmed_count::text AS confirmed_count,
               rc.pending_payment_count::text AS pending_payment_count,
               rc.cancelled_count::text AS cancelled_count,
               rc.refunded_count::text AS refunded_count,
               pt.gross_test_revenue_cents::text AS gross_test_revenue_cents,
               pt.refunded_test_revenue_cents::text AS refunded_test_revenue_cents
               FROM capacity_totals ct
              CROSS JOIN reg_counts rc
              CROSS JOIN payment_totals pt`,
            params,
          );

          const row = result.rows[0] as unknown as EventAnalyticsAggregateDbRow | undefined;
          if (!row) {
            return { kind: "event_not_found" };
          }

          return {
            kind: "ok",
            analytics: buildEventAnalyticsResponse({
              eventId: input.eventId,
              capacityLimit: parsePgNonNegativeSafeInt(row.capacity_limit),
              reservedCount: parsePgNonNegativeSafeInt(row.reserved_count),
              confirmedCount: parsePgNonNegativeSafeInt(row.confirmed_count),
              pendingPaymentCount: parsePgNonNegativeSafeInt(row.pending_payment_count),
              cancelledCount: parsePgNonNegativeSafeInt(row.cancelled_count),
              refundedCount: parsePgNonNegativeSafeInt(row.refunded_count),
              grossTestRevenueCents: parsePgNonNegativeSafeInt(row.gross_test_revenue_cents),
              refundedTestRevenueCents: parsePgNonNegativeSafeInt(row.refunded_test_revenue_cents),
            }),
          };
        },
        executor,
      );
    },
  };
}
