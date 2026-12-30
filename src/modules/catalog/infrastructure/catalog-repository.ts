import { unauthorizedError } from "@/modules/identity";
import type {
  EventMediaDto,
  PublicEventDetail,
  PublicEventSummary,
  PublicModalityDto,
  PublicPriceTierDto,
} from "@/shared/contracts/catalog";
import { withRlsContext, type DbExecutor, type RlsActorContext } from "@/shared/infrastructure/db";
import {
  escapeSqlLikePattern,
  evaluateEventRegistrationAvailability,
  getDistanceBucketBoundsMeters,
  getMadridDateUpperBoundUtc,
  isPriceTierActiveAt,
  madridLocalDateStartToUtcIso,
  normalizeCatalogText,
  resolveModalityAvailabilityState,
  sortUniqueEventLevels,
  type CatalogDistanceBucket,
  type CatalogSortOrder,
  type Discipline,
  type EventLevel,
  type EventMediaMimeType,
  type EventStatus,
  type PublicEventDetailStatus,
} from "../domain/catalog";

export interface CatalogRepositoryActor {
  readonly role: "ANONYMOUS" | "AUTHENTICATED";
  readonly userId: string | null;
}

export interface CatalogSearchFilters {
  readonly q: string | null;
  readonly disciplina: Discipline | null;
  readonly municipio: string | null;
  readonly fechaDesde: string | null;
  readonly fechaHasta: string | null;
  readonly distancia: CatalogDistanceBucket | null;
  readonly distMinKm: number | null;
  readonly distMaxKm: number | null;
  readonly nivel: EventLevel | null;
}

export interface ListPublishedEventsRepoInput {
  readonly actor: CatalogRepositoryActor;
  readonly referenceNowUtc: Date;
  readonly filters: CatalogSearchFilters;
  readonly sort: CatalogSortOrder;
  readonly limit: number;
  readonly offset: number;
}

export interface PublishedEventsPage {
  readonly items: readonly PublicEventSummary[];
  readonly totalItems: number;
}

export interface GetPublicEventDetailRepoInput {
  readonly actor: CatalogRepositoryActor;
  readonly slug: string;
  readonly referenceNowUtc: Date;
}

export interface GetPublicEventDetailByIdRepoInput {
  readonly actor: CatalogRepositoryActor;
  readonly eventId: string;
  readonly referenceNowUtc: Date;
}

export interface ListMyFavouritesRepoInput {
  readonly actor: CatalogRepositoryActor;
  readonly referenceNowUtc: Date;
  readonly limit: number;
  readonly offset: number;
}

export interface MutateFavouriteRepoInput {
  readonly actor: CatalogRepositoryActor;
  readonly eventId: string;
}

export interface AddFavouriteRepoResult {
  readonly eventEligible: boolean;
  readonly created: boolean;
}

export interface RemoveFavouriteRepoResult {
  readonly removed: boolean;
}

export interface CatalogRepository {
  listPublishedEvents(input: ListPublishedEventsRepoInput): Promise<PublishedEventsPage>;
  getPublicEventDetailBySlug(
    input: GetPublicEventDetailRepoInput,
  ): Promise<PublicEventDetail | null>;
  getPublicEventDetailById?(
    input: GetPublicEventDetailByIdRepoInput,
  ): Promise<PublicEventDetail | null>;
  listMyFavourites(input: ListMyFavouritesRepoInput): Promise<PublishedEventsPage>;
  addFavourite(input: MutateFavouriteRepoInput): Promise<AddFavouriteRepoResult>;
  removeFavourite(input: MutateFavouriteRepoInput): Promise<RemoveFavouriteRepoResult>;
}

interface PublicEventDetailRow {
  readonly id: string;
  readonly slug: string;
  readonly title: string;
  readonly discipline: Discipline;
  readonly status: PublicEventDetailStatus;
  readonly region: "Comunidad de Madrid";
  readonly municipality: string;
  readonly location_name: string;
  readonly starts_at_utc: Date | string;
  readonly registration_closes_at_utc: Date | string;
  readonly timezone: "Europe/Madrid";
  readonly regulation_summary: string;
  readonly cancellation_policy_summary: string;
  readonly public_contact_email: string;
  readonly org_id: string;
  readonly org_slug: string;
  readonly org_display_name: string;
  readonly org_municipality: string;
  readonly is_favourite: boolean;
}

interface PublicModalityRow {
  readonly id: string;
  readonly name: string;
  readonly distance_meters: number | string;
  readonly elevation_gain_meters: number | string;
  readonly level: EventLevel;
  readonly time_limit_minutes: number | string;
  readonly capacity_limit: number | string;
  readonly reserved_count: number | string;
}

interface PublicPriceTierRow {
  readonly id: string;
  readonly event_modality_id: string;
  readonly label: string;
  readonly amount_cents: number | string;
  readonly management_fee_cents: number | string;
  readonly total_cents: number | string;
  readonly currency: "EUR";
  readonly valid_from_utc: Date | string;
  readonly valid_until_utc: Date | string;
  readonly max_quantity: number | string;
}

interface EventMediaRow {
  readonly id: string;
  readonly sort_order: number | string;
  readonly storage_path: string;
  readonly mime_type: EventMediaMimeType;
  readonly size_bytes: number | string;
  readonly width_px: number | string;
  readonly height_px: number | string;
  readonly exif_stripped: boolean;
  readonly is_decorative: boolean;
  readonly alt_text: string;
  readonly rights_owner: string;
  readonly provenance_note: string;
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

const THUMBNAIL_JOIN_CLAUSE = `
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
`;

interface CompiledFilterClause {
  readonly sql: string;
  readonly params: readonly unknown[];
}

function buildOrderByClause(sort: CatalogSortOrder): string {
  switch (sort) {
    case "fecha_asc":
      return "ORDER BY e.starts_at_utc ASC, e.id ASC";
    case "precio_asc":
      return "ORDER BY COALESCE(price_agg.active_min_total_cents, price_agg.any_min_total_cents) ASC, e.id ASC";
    case "distancia_asc":
      return "ORDER BY mod_agg.min_distance_meters ASC, e.id ASC";
  }
}

function buildCatalogFilterClause(filters: CatalogSearchFilters): CompiledFilterClause {
  const conditions: string[] = [];
  const params: unknown[] = [];
  const bind = (value: unknown): string => {
    params.push(value);
    return `$${String(params.length + 1)}`;
  };

  if (filters.q !== null) {
    const likePattern = `%${escapeSqlLikePattern(normalizeCatalogText(filters.q))}%`;
    const placeholder = bind(likePattern);
    conditions.push(
      `(public.oak_normalize_text(e.title) LIKE ${placeholder} ESCAPE E'\\\\'
        OR public.oak_normalize_text(e.municipality) LIKE ${placeholder} ESCAPE E'\\\\'
        OR public.oak_normalize_text(e.location_name) LIKE ${placeholder} ESCAPE E'\\\\'
        OR public.oak_normalize_text(o.display_name) LIKE ${placeholder} ESCAPE E'\\\\')`,
    );
  }

  if (filters.disciplina !== null) {
    const placeholder = bind(filters.disciplina);
    conditions.push(`e.discipline = ${placeholder}`);
  }

  if (filters.municipio !== null) {
    const placeholder = bind(filters.municipio);
    conditions.push(`public.oak_normalize_text(e.municipality) = ${placeholder}`);
  }

  if (filters.fechaDesde !== null) {
    const placeholder = bind(madridLocalDateStartToUtcIso(filters.fechaDesde));
    conditions.push(`e.starts_at_utc >= ${placeholder}::timestamptz`);
  }

  if (filters.fechaHasta !== null) {
    const upperBound = getMadridDateUpperBoundUtc(filters.fechaHasta);
    const placeholder = bind(upperBound.boundUtcIso);
    conditions.push(`e.starts_at_utc ${upperBound.operator} ${placeholder}::timestamptz`);
  }

  const modalityConditions: string[] = [];
  if (filters.distancia !== null) {
    const bounds = getDistanceBucketBoundsMeters(filters.distancia);
    const minPlaceholder = bind(bounds.minMeters);
    modalityConditions.push(`em_f.distance_meters >= ${minPlaceholder}::int`);
    if (bounds.maxMeters !== null) {
      const maxPlaceholder = bind(bounds.maxMeters);
      modalityConditions.push(`em_f.distance_meters <= ${maxPlaceholder}::int`);
    }
  }

  if (filters.distMinKm !== null) {
    const placeholder = bind(filters.distMinKm * 1000);
    modalityConditions.push(`em_f.distance_meters >= ${placeholder}::int`);
  }

  if (filters.distMaxKm !== null) {
    const placeholder = bind(filters.distMaxKm * 1000);
    modalityConditions.push(`em_f.distance_meters <= ${placeholder}::int`);
  }

  if (filters.nivel !== null) {
    const placeholder = bind(filters.nivel);
    modalityConditions.push(`em_f.level = ${placeholder}`);
  }

  if (modalityConditions.length > 0) {
    conditions.push(
      `EXISTS (
        SELECT 1
        FROM public.event_modalities em_f
        WHERE em_f.event_id = e.id
          AND ${modalityConditions.join("\n          AND ")}
      )`,
    );
  }

  if (conditions.length === 0) {
    return { sql: "", params: [] };
  }

  return {
    sql: `AND ${conditions.join("\n  AND ")}\n`,
    params,
  };
}

function buildCountSql(filterSql: string): string {
  return `
SELECT COUNT(*)::int AS total_items
${ELIGIBILITY_FROM_CLAUSE}
${ELIGIBILITY_WHERE_CLAUSE}
${filterSql}
`;
}

function buildListSql(options: {
  readonly filterSql: string;
  readonly sort: CatalogSortOrder;
  readonly limitParamIndex: number;
  readonly offsetParamIndex: number;
  readonly userIdParamIndex: number | null;
}): string {
  const favColumn =
    options.userIdParamIndex !== null
      ? `  EXISTS (
    SELECT 1
    FROM public.favourites f
    WHERE f.event_id = e.id
      AND f.user_id = $${String(options.userIdParamIndex)}::uuid
  ) AS is_favourite,`
      : `  false AS is_favourite,`;

  return `
${LIST_PUBLISHED_EVENTS_SELECT_COLUMNS}
${favColumn}
${THUMBNAIL_JOIN_CLAUSE}
${options.filterSql}
${buildOrderByClause(options.sort)}
LIMIT $${String(options.limitParamIndex)}::int OFFSET $${String(options.offsetParamIndex)}::int
`;
}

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

const FAVOURITES_FROM_CLAUSE = `
FROM public.favourites f
INNER JOIN public.events e
  ON e.id = f.event_id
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

const FAVOURITES_WHERE_CLAUSE = `
WHERE f.user_id = $2::uuid
  AND o.status = 'ACTIVE'
  AND (
    e.status = 'PUBLISHED'
    OR (
      e.status IN ('CLOSED', 'CANCELLED', 'COMPLETED')
      AND e.published_at_utc IS NOT NULL
    )
  )
`;

const FAVOURITES_COUNT_SQL = `
SELECT COUNT(*)::int AS total_items
${FAVOURITES_FROM_CLAUSE}
${FAVOURITES_WHERE_CLAUSE}
`;

const FAVOURITES_LIST_SQL = `
${LIST_PUBLISHED_EVENTS_SELECT_COLUMNS}
  true AS is_favourite,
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
${FAVOURITES_FROM_CLAUSE}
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
    AND m.exif_stripped = true
  ORDER BY m.sort_order ASC, m.id ASC
  LIMIT 1
) tm ON true
${FAVOURITES_WHERE_CLAUSE}
ORDER BY f.created_at_utc DESC, e.starts_at_utc ASC, e.id ASC
LIMIT $3::int OFFSET $4::int
`;

interface AddFavouriteQueryRow {
  readonly is_eligible: boolean;
  readonly was_inserted: boolean;
}

function requireAuthenticatedRlsActor(actor: CatalogRepositoryActor): {
  readonly kind: "authenticated";
  readonly userId: string;
} {
  if (actor.role !== "AUTHENTICATED" || !actor.userId) {
    throw unauthorizedError();
  }
  return { kind: "authenticated", userId: actor.userId };
}

function toRlsActorContext(actor: CatalogRepositoryActor): RlsActorContext {
  if (actor.role === "AUTHENTICATED" && actor.userId) {
    return { kind: "authenticated", userId: actor.userId };
  }
  return { kind: "anonymous" };
}

type PublicEventDetailLookup =
  | { readonly kind: "slug"; readonly value: string }
  | { readonly kind: "id"; readonly value: string };

async function loadPublicEventDetail(
  executor: DbExecutor | undefined,
  input: {
    readonly actor: CatalogRepositoryActor;
    readonly referenceNowUtc: Date;
    readonly lookup: PublicEventDetailLookup;
  },
): Promise<PublicEventDetail | null> {
  const rlsActor = toRlsActorContext(input.actor);
  const isAuthenticated = rlsActor.kind === "authenticated";
  const favColumn = isAuthenticated
    ? `EXISTS (
            SELECT 1
            FROM public.favourites f
            WHERE f.event_id = e.id
              AND f.user_id = $2::uuid
          ) AS is_favourite`
    : `false AS is_favourite`;
  const wherePredicate = input.lookup.kind === "id" ? "e.id = $1::uuid" : "e.slug = $1";

  const eventSql = `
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
  e.regulation_summary,
  e.cancellation_policy_summary,
  e.public_contact_email,
  o.id AS org_id,
  o.slug AS org_slug,
  o.display_name AS org_display_name,
  o.municipality AS org_municipality,
  ${favColumn}
FROM public.events e
INNER JOIN public.organizations o
  ON o.id = e.organization_id
WHERE ${wherePredicate}
  AND o.status = 'ACTIVE'
  AND (
    e.status = 'PUBLISHED'
    OR (
      e.status IN ('CLOSED', 'CANCELLED', 'COMPLETED')
      AND e.published_at_utc IS NOT NULL
    )
  )
LIMIT 1
`;
  const eventParams: unknown[] = isAuthenticated
    ? [input.lookup.value, rlsActor.userId]
    : [input.lookup.value];

  return withRlsContext(
    rlsActor,
    async (tx) => {
      const eventResult = await tx.query<Record<string, unknown>>(eventSql, eventParams);
      const eventRow = eventResult.rows[0] as unknown as PublicEventDetailRow | undefined;
      if (!eventRow) {
        return null;
      }

      const modalitiesResult = await tx.query<Record<string, unknown>>(
        `SELECT
           em.id,
           em.name,
           em.distance_meters,
           em.elevation_gain_meters,
           em.level,
           em.time_limit_minutes,
           em.capacity_limit,
           em.reserved_count
         FROM public.event_modalities em
         WHERE em.event_id = $1::uuid
         ORDER BY em.distance_meters ASC, em.id ASC`,
        [eventRow.id],
      );
      const modalityRows = modalitiesResult.rows as unknown as readonly PublicModalityRow[];
      if (modalityRows.length === 0) {
        return null;
      }

      const modalityIds = modalityRows.map((row) => row.id);
      const tiersResult = await tx.query<Record<string, unknown>>(
        `SELECT
           pt.id,
           pt.event_modality_id,
           pt.label,
           pt.amount_cents,
           pt.management_fee_cents,
           pt.total_cents,
           pt.currency,
           pt.valid_from_utc,
           pt.valid_until_utc,
           pt.max_quantity
         FROM public.price_tiers pt
         WHERE pt.event_modality_id = ANY($1::uuid[])
           AND pt.currency = 'EUR'
         ORDER BY pt.valid_from_utc ASC, pt.total_cents ASC, pt.id ASC`,
        [modalityIds],
      );

      const tiersByModality = new Map<string, PublicPriceTierDto[]>();
      for (const rawTier of tiersResult.rows as unknown as readonly PublicPriceTierRow[]) {
        const validFromUtc = toUtcIsoString(rawTier.valid_from_utc);
        const validUntilUtc = toUtcIsoString(rawTier.valid_until_utc);
        const dto: PublicPriceTierDto = {
          id: rawTier.id,
          label: rawTier.label,
          amountCents: Number(rawTier.amount_cents),
          managementFeeCents: Number(rawTier.management_fee_cents),
          totalCents: Number(rawTier.total_cents),
          currency: rawTier.currency,
          validFromUtc,
          validUntilUtc,
          maxQuantity: Number(rawTier.max_quantity),
          isCurrentlyActive: isPriceTierActiveAt(
            { validFromUtc, validUntilUtc },
            input.referenceNowUtc,
          ),
        };
        const list = tiersByModality.get(rawTier.event_modality_id);
        if (list) {
          list.push(dto);
        } else {
          tiersByModality.set(rawTier.event_modality_id, [dto]);
        }
      }

      const modalities: PublicModalityDto[] = [];
      for (const modRow of modalityRows) {
        const priceTiers = tiersByModality.get(modRow.id);
        if (!priceTiers || priceTiers.length === 0) {
          continue;
        }
        const capacityLimit = Number(modRow.capacity_limit);
        const reservedCount = Number(modRow.reserved_count);
        const remainingSpots = Math.max(capacityLimit - reservedCount, 0);
        let activePriceTier: PublicPriceTierDto | null = null;
        for (const tier of priceTiers) {
          if (!tier.isCurrentlyActive) {
            continue;
          }
          if (activePriceTier === null || tier.totalCents < activePriceTier.totalCents) {
            activePriceTier = tier;
          }
        }
        modalities.push({
          id: modRow.id,
          name: modRow.name,
          distanceMeters: Number(modRow.distance_meters),
          elevationGainMeters: Number(modRow.elevation_gain_meters),
          level: modRow.level,
          timeLimitMinutes: Number(modRow.time_limit_minutes),
          capacityLimit,
          reservedCount,
          remainingSpots,
          availabilityState: resolveModalityAvailabilityState(remainingSpots),
          activePriceTier,
          priceTiers,
        });
      }

      if (modalities.length === 0) {
        return null;
      }

      const mediaResult = await tx.query<Record<string, unknown>>(
        `SELECT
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
         WHERE m.event_id = $1::uuid
           AND m.exif_stripped = true
         ORDER BY m.sort_order ASC, m.id ASC`,
        [eventRow.id],
      );

      const media: EventMediaDto[] = (mediaResult.rows as unknown as readonly EventMediaRow[]).map(
        (row) => ({
          id: row.id,
          sortOrder: Number(row.sort_order),
          storagePath: row.storage_path,
          mimeType: row.mime_type,
          sizeBytes: Number(row.size_bytes),
          widthPx: Number(row.width_px),
          heightPx: Number(row.height_px),
          exifStripped: true,
          isDecorative: Boolean(row.is_decorative),
          altText: row.alt_text,
          rightsOwner: row.rights_owner,
          provenanceNote: row.provenance_note,
        }),
      );

      const registrationClosesAtUtc = toUtcIsoString(eventRow.registration_closes_at_utc);
      const availability = evaluateEventRegistrationAvailability(
        {
          status: eventRow.status,
          registrationClosesAtUtc,
          modalityRemainingSpots: modalities.map((mod) => mod.remainingSpots),
        },
        input.referenceNowUtc,
      );

      return {
        id: eventRow.id,
        slug: eventRow.slug,
        title: eventRow.title,
        discipline: eventRow.discipline,
        status: eventRow.status,
        region: eventRow.region,
        municipality: eventRow.municipality,
        locationName: eventRow.location_name,
        startsAtUtc: toUtcIsoString(eventRow.starts_at_utc),
        registrationClosesAtUtc,
        timezone: eventRow.timezone,
        regulationSummary: eventRow.regulation_summary,
        cancellationPolicySummary: eventRow.cancellation_policy_summary,
        publicContactEmail: eventRow.public_contact_email,
        organization: {
          id: eventRow.org_id,
          slug: eventRow.org_slug,
          displayName: eventRow.org_display_name,
          municipality: eventRow.org_municipality,
        },
        modalities,
        media,
        canRegister: availability.canRegister,
        registrationBlockedReason: availability.registrationBlockedReason,
        isFavourite: Boolean(eventRow.is_favourite),
      };
    },
    executor,
  );
}

export function createPgCatalogRepository(executor?: DbExecutor): CatalogRepository {
  return {
    async listPublishedEvents(input: ListPublishedEventsRepoInput): Promise<PublishedEventsPage> {
      const rlsActor = toRlsActorContext(input.actor);
      const referenceNowIso = input.referenceNowUtc.toISOString();
      const filterClause = buildCatalogFilterClause(input.filters);
      const countSql = buildCountSql(filterClause.sql);
      const baseParams: unknown[] = [referenceNowIso, ...filterClause.params];
      const limitParamIndex = baseParams.length + 1;
      const offsetParamIndex = baseParams.length + 2;
      const isAuthenticated = rlsActor.kind === "authenticated";
      const userIdParamIndex = isAuthenticated ? baseParams.length + 3 : null;
      const listSql = buildListSql({
        filterSql: filterClause.sql,
        sort: input.sort,
        limitParamIndex,
        offsetParamIndex,
        userIdParamIndex,
      });
      const listParams: unknown[] = isAuthenticated
        ? [...baseParams, input.limit, input.offset, rlsActor.userId]
        : [...baseParams, input.limit, input.offset];

      return withRlsContext(
        rlsActor,
        async (tx) => {
          const countResult = await tx.query<Record<string, unknown>>(countSql, baseParams);
          const countRow = countResult.rows[0] as unknown as PublishedEventCountRow | undefined;
          const totalItems = Number(countRow?.total_items ?? 0);

          const listResult = await tx.query<Record<string, unknown>>(listSql, listParams);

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

    async getPublicEventDetailBySlug(
      input: GetPublicEventDetailRepoInput,
    ): Promise<PublicEventDetail | null> {
      return loadPublicEventDetail(executor, {
        actor: input.actor,
        referenceNowUtc: input.referenceNowUtc,
        lookup: { kind: "slug", value: input.slug },
      });
    },

    async getPublicEventDetailById(
      input: GetPublicEventDetailByIdRepoInput,
    ): Promise<PublicEventDetail | null> {
      return loadPublicEventDetail(executor, {
        actor: input.actor,
        referenceNowUtc: input.referenceNowUtc,
        lookup: { kind: "id", value: input.eventId },
      });
    },

    async listMyFavourites(input: ListMyFavouritesRepoInput): Promise<PublishedEventsPage> {
      const rlsActor = requireAuthenticatedRlsActor(input.actor);
      const referenceNowIso = input.referenceNowUtc.toISOString();

      return withRlsContext(
        rlsActor,
        async (tx) => {
          const countResult = await tx.query<Record<string, unknown>>(FAVOURITES_COUNT_SQL, [
            referenceNowIso,
            rlsActor.userId,
          ]);
          const countRow = countResult.rows[0] as unknown as PublishedEventCountRow | undefined;
          const totalItems = Number(countRow?.total_items ?? 0);

          const listResult = await tx.query<Record<string, unknown>>(FAVOURITES_LIST_SQL, [
            referenceNowIso,
            rlsActor.userId,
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

    async addFavourite(input: MutateFavouriteRepoInput): Promise<AddFavouriteRepoResult> {
      const rlsActor = requireAuthenticatedRlsActor(input.actor);

      return withRlsContext(
        rlsActor,
        async (tx) => {
          const result = await tx.query<Record<string, unknown>>(
            `WITH eligible_event AS (
               SELECT e.id
               FROM public.events e
               INNER JOIN public.organizations o
                 ON o.id = e.organization_id
               WHERE e.id = $2::uuid
                 AND e.status = 'PUBLISHED'
                 AND o.status = 'ACTIVE'
               LIMIT 1
             ),
             inserted AS (
               INSERT INTO public.favourites (user_id, event_id)
               SELECT $1::uuid, ee.id
               FROM eligible_event ee
               ON CONFLICT (user_id, event_id) DO NOTHING
               RETURNING event_id
             )
             SELECT
               EXISTS (SELECT 1 FROM eligible_event) AS is_eligible,
               EXISTS (SELECT 1 FROM inserted) AS was_inserted`,
            [rlsActor.userId, input.eventId],
          );
          const row = result.rows[0] as unknown as AddFavouriteQueryRow | undefined;
          return {
            eventEligible: Boolean(row?.is_eligible),
            created: Boolean(row?.was_inserted),
          };
        },
        executor,
      );
    },

    async removeFavourite(input: MutateFavouriteRepoInput): Promise<RemoveFavouriteRepoResult> {
      const rlsActor = requireAuthenticatedRlsActor(input.actor);

      return withRlsContext(
        rlsActor,
        async (tx) => {
          const result = await tx.query<Record<string, unknown>>(
            `DELETE FROM public.favourites
             WHERE user_id = $1::uuid
               AND event_id = $2::uuid
             RETURNING event_id`,
            [rlsActor.userId, input.eventId],
          );
          return {
            removed: result.rows.length > 0,
          };
        },
        executor,
      );
    },
  };
}
