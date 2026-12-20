import type { EventMediaDto, PublicEventSummary } from "@/shared/contracts/catalog";
import { withRlsContext, type DbExecutor, type RlsActorContext } from "@/shared/infrastructure/db";
import {
  sortUniqueEventLevels,
  type Discipline,
  type EventLevel,
  type EventMediaMimeType,
  type EventStatus,
} from "../domain/catalog";

export interface CatalogRepositoryActor {
  readonly role: "ANONYMOUS" | "AUTHENTICATED";
  readonly userId: string | null;
}

export interface ListPublishedEventsRepoInput {
  readonly actor: CatalogRepositoryActor;
  readonly referenceNowUtc: Date;
  readonly limit: number;
  readonly offset: number;
}

export interface PublishedEventsPage {
  readonly items: readonly PublicEventSummary[];
  readonly totalItems: number;
}

export interface CatalogRepository {
  listPublishedEvents(input: ListPublishedEventsRepoInput): Promise<PublishedEventsPage>;
}

interface PublishedEventCountRow {
  readonly total_items: number | string;
}

interface PublishedEventSummaryRow {
  readonly id: string;
  readonly slug: string;
  readonly title: string;
  readonly discipline: Discipline;
  readonly status: EventStatus;
  readonly region: "Comunidad de Madrid";
  readonly municipality: string;
  readonly location_name: string;
  readonly starts_at_utc: Date | string;
  readonly registration_closes_at_utc: Date | string;
  readonly timezone: "Europe/Madrid";
  readonly min_total_cents: number | string;
  readonly currency: "EUR";
  readonly min_distance_meters: number | string;
  readonly max_distance_meters: number | string;
  readonly levels: readonly EventLevel[];
  readonly total_remaining_spots: number | string;
  readonly organization_display_name: string;
  readonly is_favourite: boolean;
  readonly tm_id: string | null;
  readonly tm_sort_order: number | string | null;
  readonly tm_storage_path: string | null;
  readonly tm_mime_type: EventMediaMimeType | null;
  readonly tm_size_bytes: number | string | null;
  readonly tm_width_px: number | string | null;
  readonly tm_height_px: number | string | null;
  readonly tm_exif_stripped: boolean | null;
  readonly tm_is_decorative: boolean | null;
  readonly tm_alt_text: string | null;
  readonly tm_rights_owner: string | null;
  readonly tm_provenance_note: string | null;
}

const ELIGIBILITY_FROM_CLAUSE = `
FROM public.events e
INNER JOIN public.organizations o
  ON o.id = e.organization_id
INNER JOIN LATERAL (
  SELECT
    MIN(em.distance_meters)::int AS min_distance_meters,
    MAX(em.distance_meters)::int AS max_distance_meters,
    ARRAY_AGG(DISTINCT em.level)::text[] AS levels,
    COALESCE(SUM(GREATEST(em.capacity_limit - em.reserved_count, 0)), 0)::int AS total_remaining_spots
  FROM public.event_modalities em
  WHERE em.event_id = e.id
) mod_agg ON mod_agg.min_distance_meters IS NOT NULL
INNER JOIN LATERAL (
  SELECT
    MIN(pt.total_cents) FILTER (
      WHERE pt.valid_from_utc <= $1::timestamptz
        AND pt.valid_until_utc >= $1::timestamptz
    )::int AS active_min_total_cents,
    MIN(pt.total_cents)::int AS any_min_total_cents
  FROM public.event_modalities em_pt
  INNER JOIN public.price_tiers pt
    ON pt.event_modality_id = em_pt.id
  WHERE em_pt.event_id = e.id
    AND pt.currency = 'EUR'
) price_agg ON price_agg.any_min_total_cents IS NOT NULL
`;

const ELIGIBILITY_WHERE_CLAUSE = `
WHERE e.status = 'PUBLISHED'
  AND e.registration_closes_at_utc > $1::timestamptz
  AND o.status = 'ACTIVE'
`;

const COUNT_PUBLISHED_EVENTS_SQL = `
SELECT COUNT(*)::int AS total_items
${ELIGIBILITY_FROM_CLAUSE}
${ELIGIBILITY_WHERE_CLAUSE}
`;

const LIST_PUBLISHED_EVENTS_SELECT_COLUMNS = `
SELECT
  e.id,
  e.slug,
  e.title,
  e.discipline,
  e.status,
  e.region,
  e.municipality,
  e.location_name,
  e.starts_at_utc,
  e.registration_closes_at_utc,
  e.timezone,
  COALESCE(price_agg.active_min_total_cents, price_agg.any_min_total_cents)::int AS min_total_cents,
  'EUR'::text AS currency,
  mod_agg.min_distance_meters,
  mod_agg.max_distance_meters,
  mod_agg.levels,
  mod_agg.total_remaining_spots,
  o.display_name AS organization_display_name,
`;

const THUMBNAIL_JOIN_AND_ORDER_CLAUSE = `
  tm.id AS tm_id,
  tm.sort_order AS tm_sort_order,
  tm.storage_path AS tm_storage_path,
  tm.mime_type AS tm_mime_type,
  tm.size_bytes AS tm_size_bytes,
  tm.width_px AS tm_width_px,
  tm.height_px AS tm_height_px,
  tm.exif_stripped AS tm_exif_stripped,
  tm.is_decorative AS tm_is_decorative,
  tm.alt_text AS tm_alt_text,
  tm.rights_owner AS tm_rights_owner,
  tm.provenance_note AS tm_provenance_note
${ELIGIBILITY_FROM_CLAUSE}
LEFT JOIN LATERAL (
  SELECT
    m.id,
    m.sort_order,
    m.storage_path,
    m.mime_type,
    m.size_bytes,
    m.width_px,
    m.height_px,
    m.exif_stripped,
    m.is_decorative,
    m.alt_text,
    m.rights_owner,
    m.provenance_note
  FROM public.event_media m
  WHERE m.event_id = e.id
  ORDER BY m.sort_order ASC, m.id ASC
  LIMIT 1
) tm ON true
${ELIGIBILITY_WHERE_CLAUSE}
ORDER BY e.starts_at_utc ASC, e.id ASC
LIMIT $2::int OFFSET $3::int
`;

const LIST_PUBLISHED_EVENTS_ANON_SQL = `
${LIST_PUBLISHED_EVENTS_SELECT_COLUMNS}
  false AS is_favourite,
${THUMBNAIL_JOIN_AND_ORDER_CLAUSE}
`;

const LIST_PUBLISHED_EVENTS_AUTHENTICATED_SQL = `
${LIST_PUBLISHED_EVENTS_SELECT_COLUMNS}
  EXISTS (
    SELECT 1
    FROM public.favourites f
    WHERE f.event_id = e.id
      AND f.user_id = $4::uuid
  ) AS is_favourite,
${THUMBNAIL_JOIN_AND_ORDER_CLAUSE}
`;

function toUtcIsoString(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function mapThumbnailMedia(row: PublishedEventSummaryRow): EventMediaDto | null {
  if (
    row.tm_id === null ||
    row.tm_sort_order === null ||
    row.tm_storage_path === null ||
    row.tm_mime_type === null ||
    row.tm_size_bytes === null ||
    row.tm_width_px === null ||
    row.tm_height_px === null ||
    row.tm_exif_stripped !== true ||
    row.tm_is_decorative === null ||
    row.tm_alt_text === null ||
    row.tm_rights_owner === null ||
    row.tm_provenance_note === null
  ) {
    return null;
  }

  return {
    id: row.tm_id,
    sortOrder: Number(row.tm_sort_order),
    storagePath: row.tm_storage_path,
    mimeType: row.tm_mime_type,
    sizeBytes: Number(row.tm_size_bytes),
    widthPx: Number(row.tm_width_px),
    heightPx: Number(row.tm_height_px),
    exifStripped: true,
    isDecorative: Boolean(row.tm_is_decorative),
    altText: row.tm_alt_text,
    rightsOwner: row.tm_rights_owner,
    provenanceNote: row.tm_provenance_note,
  };
}

function mapPublishedEventSummary(row: PublishedEventSummaryRow): PublicEventSummary {
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    discipline: row.discipline,
    status: row.status,
    region: row.region,
    municipality: row.municipality,
    locationName: row.location_name,
    startsAtUtc: toUtcIsoString(row.starts_at_utc),
    registrationClosesAtUtc: toUtcIsoString(row.registration_closes_at_utc),
    timezone: row.timezone,
    minTotalCents: Number(row.min_total_cents),
    currency: row.currency,
    minDistanceMeters: Number(row.min_distance_meters),
    maxDistanceMeters: Number(row.max_distance_meters),
    levels: sortUniqueEventLevels(row.levels),
    totalRemainingSpots: Number(row.total_remaining_spots),
    thumbnailMedia: mapThumbnailMedia(row),
    organizationDisplayName: row.organization_display_name,
    isFavourite: Boolean(row.is_favourite),
  };
}

function toRlsActorContext(actor: CatalogRepositoryActor): RlsActorContext {
  if (actor.role === "AUTHENTICATED" && actor.userId) {
    return { kind: "authenticated", userId: actor.userId };
  }
  return { kind: "anonymous" };
}

export function createPgCatalogRepository(executor?: DbExecutor): CatalogRepository {
  return {
    async listPublishedEvents(input: ListPublishedEventsRepoInput): Promise<PublishedEventsPage> {
      const rlsActor = toRlsActorContext(input.actor);
      const referenceNowIso = input.referenceNowUtc.toISOString();

      return withRlsContext(
        rlsActor,
        async (tx) => {
          const countResult = await tx.query<Record<string, unknown>>(COUNT_PUBLISHED_EVENTS_SQL, [
            referenceNowIso,
          ]);
          const countRow = countResult.rows[0] as unknown as PublishedEventCountRow | undefined;
          const totalItems = Number(countRow?.total_items ?? 0);

          const isAuthenticated = rlsActor.kind === "authenticated";
          const listResult = isAuthenticated
            ? await tx.query<Record<string, unknown>>(LIST_PUBLISHED_EVENTS_AUTHENTICATED_SQL, [
                referenceNowIso,
                input.limit,
                input.offset,
                rlsActor.userId,
              ])
            : await tx.query<Record<string, unknown>>(LIST_PUBLISHED_EVENTS_ANON_SQL, [
                referenceNowIso,
                input.limit,
                input.offset,
              ]);

          return {
            items: listResult.rows.map((raw) =>
              mapPublishedEventSummary(raw as unknown as PublishedEventSummaryRow),
            ),
            totalItems,
          };
        },
        executor,
      );
    },
  };
}
