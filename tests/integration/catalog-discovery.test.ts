import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { assertNoBannedMockData } from "../../data/fixtures/schema";
import { seedDeterministicDataset } from "../../scripts/db/seed";
import { listMigrationFiles } from "../../scripts/db/with-ephemeral-pg";
import {
  createPgCatalogRepository,
  executeAddFavouriteRoute,
  executeCatalogEventDetailRoute,
  executeCatalogSearchRoute,
  executeListFavouritesRoute,
  executeRemoveFavouriteRoute,
  getPublicEventDetailById,
  resetCatalogRateLimiterForTests,
} from "@/modules/catalog";
import {
  buildAuthenticatedActorContext,
  createAnonymousActorContext,
  createInMemoryRateLimiter,
  type ActorContext,
} from "@/modules/identity";
import {
  FavouriteListResponseSchema,
  FavouriteToggleResponseSchema,
  PublicCatalogSearchResponseSchema,
  PublicEventDetailSchema,
  type PublicCatalogSearchResponse,
  type PublicEventDetail,
} from "@/shared/contracts/catalog";
import { createPgliteDbExecutor, type DbExecutor } from "@/shared/infrastructure/db";
import { withSystemBypassTx } from "@/shared/infrastructure/db/admin-client";

const VALID_TEST_SEED_ENV = {
  APP_ENV: "test",
  DATABASE_URL: "postgresql://oak_app@127.0.0.1:5432/oak_test",
  NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321",
  NEXT_PUBLIC_SUPABASE_ANON_KEY: "synthetic-anon-key-test",
  OAK_ALLOW_DEMO_SEED: "true",
} as const;

const REFERENCE_NOW = new Date("2026-12-20T12:00:00.000Z");

const EXTRA_IDS = {
  suspendedOrg: "19000000-0000-4000-8000-000000000001",
  eventSuspendedOrg: "49000000-0000-4000-8000-000000000001",
  modSuspendedOrg: "59000000-0000-4000-8000-000000000001",
  tierSuspendedOrg: "69000000-0000-4000-8000-000000000001",
  eventExpiredDeadline: "49000000-0000-4000-8000-000000000002",
  modExpiredDeadline: "59000000-0000-4000-8000-000000000002",
  tierExpiredDeadline: "69000000-0000-4000-8000-000000000002",
  eventFutureTier: "49000000-0000-4000-8000-000000000003",
  modFutureTier: "59000000-0000-4000-8000-000000000003",
  tierFutureA: "69000000-0000-4000-8000-000000000003",
  tierFutureB: "69000000-0000-4000-8000-000000000004",
  eventNoModality: "49000000-0000-4000-8000-000000000004",
  mediaPrimary: "a9000000-0000-4000-8000-000000000001",
  mediaSecondary: "a9000000-0000-4000-8000-000000000002",
  correlationId: "b9000000-0000-4000-8000-000000000001",
} as const;

const SEED_IDS = {
  org1: "10000000-0000-4000-8000-000000000001",
  athleteHistory: "20000000-0000-4000-8000-000000000001",
  athleteNew: "20000000-0000-4000-8000-000000000002",
  org1Owner: "20000000-0000-4000-8000-000000000003",
  adminMfa: "20000000-0000-4000-8000-000000000008",
  event1PuentesViejas: "40000000-0000-4000-8000-000000000001",
  event2Najarra: "40000000-0000-4000-8000-000000000002",
  event3AbantosFull: "40000000-0000-4000-8000-000000000003",
  event4Draft: "40000000-0000-4000-8000-000000000004",
  event5Cancelled: "40000000-0000-4000-8000-000000000005",
  event6Completed: "40000000-0000-4000-8000-000000000006",
  event7Alhondiga: "40000000-0000-4000-8000-000000000007",
  event8HenaresFree: "40000000-0000-4000-8000-000000000008",
  event9Polvoranca: "40000000-0000-4000-8000-000000000009",
  event10Draft: "40000000-0000-4000-8000-000000000010",
  event11Closed: "40000000-0000-4000-8000-000000000011",
  event12Completed: "40000000-0000-4000-8000-000000000012",
} as const;

let sharedExecutor: DbExecutor | null = null;

async function setupSeededCatalogDb(): Promise<DbExecutor> {
  const pglite = new PGlite();
  const executor = createPgliteDbExecutor(pglite);

  for (const migration of listMigrationFiles()) {
    await pglite.transaction(async (pgTx) => {
      await pgTx.exec(migration.sql);
      await pgTx.query(
        `INSERT INTO public.oak_schema_migrations (version, name, checksum_sha256)
         VALUES ($1, $2, $3)`,
        [migration.version, migration.name, migration.checksumSha256],
      );
    });
  }

  await seedDeterministicDataset({
    executor,
    rawEnv: VALID_TEST_SEED_ENV,
  });

  await withSystemBypassTx(
    {
      scope: "MIGRATION_OR_SEED",
      correlationId: EXTRA_IDS.correlationId,
      reason:
        "Seed P3-001 edge cases: suspended org, expired deadline, private ops, media, athlete B favourite",
    },
    async (tx) => {
      await tx.query(
        `INSERT INTO public.event_private_ops (
           event_id, organization_id, internal_notes, private_ops_contact_email, private_ops_phone, commercial_notes
         ) VALUES ($1, $2, 'SECRET_INTERNAL_NOTE_XYZ', 'ops-secret@oak-demo.invalid', '+340000000999', 'COMMERCIAL_SECRET_ABC')
         ON CONFLICT (event_id) DO UPDATE SET
           internal_notes = EXCLUDED.internal_notes,
           private_ops_contact_email = EXCLUDED.private_ops_contact_email,
           private_ops_phone = EXCLUDED.private_ops_phone,
           commercial_notes = EXCLUDED.commercial_notes`,
        [SEED_IDS.event1PuentesViejas, SEED_IDS.org1],
      );

      await tx.query(`DELETE FROM public.event_media WHERE event_id = $1`, [
        SEED_IDS.event1PuentesViejas,
      ]);

      await tx.query(
        `INSERT INTO public.event_media (
           id, event_id, sort_order, storage_path, mime_type, size_bytes, width_px, height_px,
           exif_stripped, is_decorative, alt_text, rights_owner, provenance_note
         ) VALUES
           ($1, $3, 1, 'events/puentes-viejas/galeria-1.webp', 'image/webp', 98000, 1200, 800, true, false, 'Avituallamiento en ruta', 'Club Deportivo Senderos del Lozoya', 'Imagen sintética secundaria'),
           ($2, $3, 0, 'events/puentes-viejas/portada-0.webp', 'image/webp', 124000, 1600, 900, true, false, 'Salida de montaña en Buitrago del Lozoya', 'Club Deportivo Senderos del Lozoya', 'Imagen sintética principal')`,
        [EXTRA_IDS.mediaSecondary, EXTRA_IDS.mediaPrimary, SEED_IDS.event1PuentesViejas],
      );

      await tx.query(
        `INSERT INTO public.organizations (
           id, slug, display_name, region, municipality, public_description, public_contact_email, status
         ) VALUES ($1, 'club-suspendido-demo', 'Club Suspendido Demo', 'Comunidad de Madrid', 'Madrid', 'Organización suspendida de prueba', 'suspendido@oak-demo.invalid', 'SUSPENDED')`,
        [EXTRA_IDS.suspendedOrg],
      );

      await tx.query(
        `INSERT INTO public.events (
           id, organization_id, slug, title, discipline, status, region, municipality,
           location_name, starts_at_utc, registration_closes_at_utc, timezone,
           regulation_summary, cancellation_policy_summary, public_contact_email
         ) VALUES
           ($1, $2, 'evento-org-suspendida', 'Evento Org Suspendida', 'trail', 'PUBLISHED', 'Comunidad de Madrid', 'Madrid',
            'Casa de Campo', '2027-04-20T08:00:00Z', '2027-04-18T21:59:59Z', 'Europe/Madrid',
            'Reglamento demo', 'Cancelación demo', 'org-susp@oak-demo.invalid'),
           ($3, $4, 'evento-plazo-expirado', 'Evento Plazo Expirado', 'running', 'PUBLISHED', 'Comunidad de Madrid', 'Getafe',
            'Parque Lorenzo Azofra', '2027-01-10T08:00:00Z', '2026-12-20T12:00:00Z', 'Europe/Madrid',
            'Reglamento demo', 'Cancelación demo', 'expirado@oak-demo.invalid'),
           ($5, $4, 'evento-tarifa-futura', 'Evento Tarifa Futura', 'running', 'PUBLISHED', 'Comunidad de Madrid', 'Madrid',
            'Madrid Río Sur', '2027-08-01T07:00:00Z', '2027-07-28T21:59:59Z', 'Europe/Madrid',
            'Reglamento demo', 'Cancelación demo', 'futura@oak-demo.invalid'),
           ($6, $4, 'evento-sin-modalidad', 'Evento Sin Modalidad', 'trail', 'PUBLISHED', 'Comunidad de Madrid', 'Cercedilla',
            'Las Dehesas', '2027-07-15T07:00:00Z', '2027-07-10T21:59:59Z', 'Europe/Madrid',
            'Reglamento demo', 'Cancelación demo', 'sinmod@oak-demo.invalid')`,
        [
          EXTRA_IDS.eventSuspendedOrg,
          EXTRA_IDS.suspendedOrg,
          EXTRA_IDS.eventExpiredDeadline,
          SEED_IDS.org1,
          EXTRA_IDS.eventFutureTier,
          EXTRA_IDS.eventNoModality,
        ],
      );

      await tx.query(
        `INSERT INTO public.event_modalities (
           id, event_id, name, distance_meters, elevation_gain_meters, level, time_limit_minutes, capacity_limit, reserved_count
         ) VALUES
           ($1, $4, '10K Suspendida', 10000, 100, 'INICIACION', 90, 100, 10),
           ($2, $5, '10K Expirada', 10000, 50, 'INICIACION', 90, 100, 20),
           ($3, $6, '15K Futura', 15000, 200, 'MEDIO', 120, 150, 0)`,
        [
          EXTRA_IDS.modSuspendedOrg,
          EXTRA_IDS.modExpiredDeadline,
          EXTRA_IDS.modFutureTier,
          EXTRA_IDS.eventSuspendedOrg,
          EXTRA_IDS.eventExpiredDeadline,
          EXTRA_IDS.eventFutureTier,
        ],
      );

      await tx.query(
        `INSERT INTO public.price_tiers (
           id, event_modality_id, label, amount_cents, management_fee_cents, total_cents, currency,
           valid_from_utc, valid_until_utc, max_quantity
         ) VALUES
           ($1, $5, 'General', 1500, 100, 1600, 'EUR', '2026-11-01T00:00:00Z', '2027-04-18T21:59:59Z', 100),
           ($2, $6, 'General', 1200, 100, 1300, 'EUR', '2026-11-01T00:00:00Z', '2026-12-20T12:00:00Z', 100),
           ($3, $7, 'Futura Alta', 2500, 200, 2700, 'EUR', '2027-03-01T00:00:00Z', '2027-07-28T21:59:59Z', 75),
           ($4, $7, 'Futura Baja', 1900, 100, 2000, 'EUR', '2027-01-15T00:00:00Z', '2027-02-28T22:59:59Z', 75)`,
        [
          EXTRA_IDS.tierSuspendedOrg,
          EXTRA_IDS.tierExpiredDeadline,
          EXTRA_IDS.tierFutureA,
          EXTRA_IDS.tierFutureB,
          EXTRA_IDS.modSuspendedOrg,
          EXTRA_IDS.modExpiredDeadline,
          EXTRA_IDS.modFutureTier,
        ],
      );

      await tx.query(`INSERT INTO public.favourites (user_id, event_id) VALUES ($1, $2)`, [
        SEED_IDS.athleteNew,
        SEED_IDS.event1PuentesViejas,
      ]);
    },
    executor,
  );

  return executor;
}

beforeAll(async () => {
  sharedExecutor = await setupSeededCatalogDb();
}, 30_000);

afterAll(async () => {
  resetCatalogRateLimiterForTests();
  if (sharedExecutor) {
    await sharedExecutor.close();
    sharedExecutor = null;
  }
});

describe("P3-001 Integration: PGlite FORCE RLS published events catalog", () => {
  it("returns only PUBLISHED open events from ACTIVE orgs ordered by starts_at_utc ASC, id ASC with zero EventPrivateOps", async () => {
    vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    const repo = createPgCatalogRepository(sharedExecutor!);
    const rateLimiter = createInMemoryRateLimiter();

    const result = await executeCatalogSearchRoute(
      new Request("http://127.0.0.1:3000/api/v1/catalog/events", {
        headers: { "x-forwarded-for": "198.51.100.100" },
      }),
      {
        actor: createAnonymousActorContext(),
        catalogRepository: repo,
        rateLimiter,
        nowUtc: REFERENCE_NOW,
      },
    );

    expect(result.status).toBe(200);
    expect(result.headers["Cache-Control"]).toBe("no-store");
    expect(result.headers.Vary).toBe("Cookie");

    const parsed: PublicCatalogSearchResponse = PublicCatalogSearchResponseSchema.parse(
      result.body,
    );
    assertNoBannedMockData(parsed);

    const ids = parsed.items.map((item) => item.id);
    expect(ids).toEqual([
      SEED_IDS.event7Alhondiga,
      SEED_IDS.event1PuentesViejas,
      SEED_IDS.event2Najarra,
      SEED_IDS.event8HenaresFree,
      SEED_IDS.event3AbantosFull,
      SEED_IDS.event9Polvoranca,
      EXTRA_IDS.eventFutureTier,
    ]);
    expect(parsed.totalItems).toBe(7);
    expect(parsed.totalPages).toBe(1);
    expect(parsed.appliedFilters).toEqual({
      q: null,
      disciplina: null,
      municipio: null,
      fechaDesde: null,
      fechaHasta: null,
      distancia: null,
      distMinKm: null,
      distMaxKm: null,
      nivel: null,
      orden: "fecha_asc",
    });

    for (const excludedId of [
      SEED_IDS.event4Draft,
      SEED_IDS.event5Cancelled,
      SEED_IDS.event6Completed,
      SEED_IDS.event10Draft,
      SEED_IDS.event11Closed,
      SEED_IDS.event12Completed,
      EXTRA_IDS.eventSuspendedOrg,
      EXTRA_IDS.eventExpiredDeadline,
      EXTRA_IDS.eventNoModality,
    ]) {
      expect(ids).not.toContain(excludedId);
    }

    const puentes = parsed.items.find((item) => item.id === SEED_IDS.event1PuentesViejas);
    expect(puentes).toMatchObject({
      slug: "trail-puentes-viejas-lozoya",
      minTotalCents: 2350,
      currency: "EUR",
      minDistanceMeters: 14000,
      maxDistanceMeters: 28000,
      levels: ["MEDIO", "AVANZADO"],
      totalRemainingSpots: 191,
      organizationDisplayName: "Club Deportivo Senderos del Lozoya",
      isFavourite: false,
      thumbnailMedia: {
        id: EXTRA_IDS.mediaPrimary,
        sortOrder: 0,
        storagePath: "events/puentes-viejas/portada-0.webp",
      },
    });

    expect(parsed.items.find((item) => item.id === SEED_IDS.event8HenaresFree)?.minTotalCents).toBe(
      0,
    );
    expect(
      parsed.items.find((item) => item.id === SEED_IDS.event3AbantosFull)?.totalRemainingSpots,
    ).toBe(0);
    expect(parsed.items.find((item) => item.id === EXTRA_IDS.eventFutureTier)?.minTotalCents).toBe(
      2000,
    );
    expect(
      parsed.items.find((item) => item.id === EXTRA_IDS.eventFutureTier)?.thumbnailMedia,
    ).toBeNull();

    const serialized = JSON.stringify(parsed);
    expect(serialized).not.toContain("SECRET_INTERNAL_NOTE_XYZ");
    expect(serialized).not.toContain("ops-secret@oak-demo.invalid");
    expect(serialized).not.toContain("+340000000999");
    expect(serialized).not.toContain("COMMERCIAL_SECRET_ABC");
    expect(serialized).not.toContain("@oak-demo.invalid");
  });

  it("isolates isFavourite strictly per authenticated user and excludes DRAFT for ORG_OWNER and ADMIN", async () => {
    vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    const repo = createPgCatalogRepository(sharedExecutor!);
    const rateLimiter = createInMemoryRateLimiter();

    const athleteA = buildAuthenticatedActorContext({
      userId: SEED_IDS.athleteHistory,
      platformRole: "ATHLETE",
      mfaVerified: false,
      lastAuthAtUtc: REFERENCE_NOW.toISOString(),
      activeOrganizations: [],
      nowUtc: REFERENCE_NOW,
    });
    const athleteB = buildAuthenticatedActorContext({
      userId: SEED_IDS.athleteNew,
      platformRole: "ATHLETE",
      mfaVerified: false,
      lastAuthAtUtc: REFERENCE_NOW.toISOString(),
      activeOrganizations: [],
      nowUtc: REFERENCE_NOW,
    });
    const org1Owner = buildAuthenticatedActorContext({
      userId: SEED_IDS.org1Owner,
      platformRole: "ATHLETE",
      mfaVerified: false,
      lastAuthAtUtc: REFERENCE_NOW.toISOString(),
      activeOrganizations: [
        {
          organizationId: SEED_IDS.org1,
          slug: "club-senderos-del-lozoya",
          displayName: "Club Deportivo Senderos del Lozoya",
          orgRole: "ORG_OWNER",
        },
      ],
      nowUtc: REFERENCE_NOW,
    });
    const adminMfa = buildAuthenticatedActorContext({
      userId: SEED_IDS.adminMfa,
      platformRole: "ADMIN",
      mfaVerified: true,
      lastAuthAtUtc: REFERENCE_NOW.toISOString(),
      activeOrganizations: [],
      nowUtc: REFERENCE_NOW,
    });

    const resA = await executeCatalogSearchRoute(
      new Request("http://127.0.0.1:3000/api/v1/catalog/events"),
      { actor: athleteA, catalogRepository: repo, rateLimiter, nowUtc: REFERENCE_NOW },
    );
    expect(resA.status).toBe(200);
    expect(resA.headers["Cache-Control"]).toBe("private, no-store");
    const bodyA = PublicCatalogSearchResponseSchema.parse(resA.body);
    expect(
      bodyA.items
        .filter((i) => i.isFavourite)
        .map((i) => i.id)
        .sort(),
    ).toEqual([SEED_IDS.event2Najarra, SEED_IDS.event7Alhondiga]);

    const resB = await executeCatalogSearchRoute(
      new Request("http://127.0.0.1:3000/api/v1/catalog/events"),
      { actor: athleteB, catalogRepository: repo, rateLimiter, nowUtc: REFERENCE_NOW },
    );
    const bodyB = PublicCatalogSearchResponseSchema.parse(resB.body);
    expect(bodyB.items.filter((i) => i.isFavourite).map((i) => i.id)).toEqual([
      SEED_IDS.event1PuentesViejas,
    ]);

    const resOwner = await executeCatalogSearchRoute(
      new Request("http://127.0.0.1:3000/api/v1/catalog/events"),
      { actor: org1Owner, catalogRepository: repo, rateLimiter, nowUtc: REFERENCE_NOW },
    );
    const bodyOwner = PublicCatalogSearchResponseSchema.parse(resOwner.body);
    expect(bodyOwner.totalItems).toBe(7);
    expect(bodyOwner.items.map((i) => i.id)).not.toContain(SEED_IDS.event4Draft);
    expect(bodyOwner.items.map((i) => i.id)).not.toContain(SEED_IDS.event5Cancelled);
    expect(bodyOwner.items.every((i) => !i.isFavourite)).toBe(true);

    const resAdmin = await executeCatalogSearchRoute(
      new Request("http://127.0.0.1:3000/api/v1/catalog/events"),
      { actor: adminMfa, catalogRepository: repo, rateLimiter, nowUtc: REFERENCE_NOW },
    );
    expect(resAdmin.status).toBe(200);
    const bodyAdmin = PublicCatalogSearchResponseSchema.parse(resAdmin.body);
    expect(bodyAdmin.totalItems).toBe(7);
    expect(bodyAdmin.items.every((i) => !i.isFavourite)).toBe(true);
  });

  it("paginates deterministically without duplicates/gaps and rejects pageSize > 24 with 422", async () => {
    vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    const repo = createPgCatalogRepository(sharedExecutor!);
    const rateLimiter = createInMemoryRateLimiter();
    const collectedIds: string[] = [];

    for (let page = 1; page <= 4; page += 1) {
      const res = await executeCatalogSearchRoute(
        new Request(`http://127.0.0.1:3000/api/v1/catalog/events?pagina=${page}&pageSize=2`),
        {
          actor: createAnonymousActorContext(),
          catalogRepository: repo,
          rateLimiter,
          nowUtc: REFERENCE_NOW,
        },
      );
      expect(res.status).toBe(200);
      const body = PublicCatalogSearchResponseSchema.parse(res.body);
      expect(body.totalItems).toBe(7);
      expect(body.totalPages).toBe(4);
      collectedIds.push(...body.items.map((i) => i.id));
    }

    expect(collectedIds).toHaveLength(7);
    expect(new Set(collectedIds).size).toBe(7);

    const pastEnd = await executeCatalogSearchRoute(
      new Request("http://127.0.0.1:3000/api/v1/catalog/events?pagina=99&pageSize=2"),
      {
        actor: createAnonymousActorContext(),
        catalogRepository: repo,
        rateLimiter,
        nowUtc: REFERENCE_NOW,
      },
    );
    const pastEndBody = PublicCatalogSearchResponseSchema.parse(pastEnd.body);
    expect(pastEndBody.items).toEqual([]);
    expect(pastEndBody.totalItems).toBe(7);
    expect(pastEndBody.totalPages).toBe(4);

    const invalid = await executeCatalogSearchRoute(
      new Request("http://127.0.0.1:3000/api/v1/catalog/events?pageSize=25"),
      {
        actor: createAnonymousActorContext(),
        catalogRepository: repo,
        rateLimiter,
        nowUtc: REFERENCE_NOW,
      },
    );
    expect(invalid.status).toBe(422);
    expect(invalid.body).toMatchObject({ code: "VALIDATION_ERROR", httpStatus: 422 });
  });
});

describe("P3-002 Integration: PGlite FORCE RLS catalog filters, sorting and pagination", () => {
  const P3002_IDS = {
    eventMidnightMadrid: "48000000-0000-4000-8000-000000000001",
    modMidnightMadrid: "58000000-0000-4000-8000-000000000001",
    tierMidnightMadrid: "68000000-0000-4000-8000-000000000001",
    eventWildcard: "48000000-0000-4000-8000-000000000002",
    modWildcard: "58000000-0000-4000-8000-000000000002",
    tierWildcard: "68000000-0000-4000-8000-000000000002",
    eventTieLow: "48000000-0000-4000-8000-000000000003",
    modTieLow: "58000000-0000-4000-8000-000000000003",
    tierTieLow: "68000000-0000-4000-8000-000000000003",
    eventTieHigh: "48000000-0000-4000-8000-000000000004",
    modTieHigh: "58000000-0000-4000-8000-000000000004",
    tierTieHigh: "68000000-0000-4000-8000-000000000004",
    correlationId: "b8000000-0000-4000-8000-000000000001",
  } as const;

  let filterExecutor: DbExecutor | null = null;

  beforeAll(async () => {
    filterExecutor = await setupSeededCatalogDb();
    await withSystemBypassTx(
      {
        scope: "MIGRATION_OR_SEED",
        correlationId: P3002_IDS.correlationId,
        reason:
          "Seed P3-002 edge cases: Madrid midnight DST boundary, literal %_\\ text and price/distance tie events",
      },
      async (tx) => {
        await tx.query(
          `INSERT INTO public.events (
             id, organization_id, slug, title, discipline, status, region, municipality,
             location_name, starts_at_utc, registration_closes_at_utc, timezone,
             regulation_summary, cancellation_policy_summary, public_contact_email
           ) VALUES
             ($1, $5, 'carrera-madrugada-madrid-cest', 'Carrera Madrugada CEST', 'running', 'PUBLISHED', 'Comunidad de Madrid', 'Madrid',
              'Parque del Retiro', '2027-04-17T23:00:00Z', '2027-04-16T21:59:59Z', 'Europe/Madrid',
              'Reglamento demo', 'Cancelación demo', 'madrugada@oak-demo.invalid'),
             ($2, $5, 'trail-literal-comodines-cercedilla', 'Trail 100% Ruta_A\\B', 'trail', 'PUBLISHED', 'Comunidad de Madrid', 'Cercedilla',
              'Puerto de la Fuenfría', '2027-07-10T07:00:00Z', '2027-07-08T21:59:59Z', 'Europe/Madrid',
              'Reglamento demo', 'Cancelación demo', 'comodines@oak-demo.invalid'),
             ($3, $5, 'trail-desempate-a-patones', 'Trail Desempate A', 'trail', 'PUBLISHED', 'Comunidad de Madrid', 'Patones',
              'Presa del Atazar', '2027-09-05T07:00:00Z', '2027-09-02T21:59:59Z', 'Europe/Madrid',
              'Reglamento demo', 'Cancelación demo', 'desempate-a@oak-demo.invalid'),
             ($4, $5, 'trail-desempate-b-patones', 'Trail Desempate B', 'trail', 'PUBLISHED', 'Comunidad de Madrid', 'Patones',
              'Presa del Atazar', '2027-09-05T07:00:00Z', '2027-09-02T21:59:59Z', 'Europe/Madrid',
              'Reglamento demo', 'Cancelación demo', 'desempate-b@oak-demo.invalid')`,
          [
            P3002_IDS.eventMidnightMadrid,
            P3002_IDS.eventWildcard,
            P3002_IDS.eventTieLow,
            P3002_IDS.eventTieHigh,
            SEED_IDS.org1,
          ],
        );

        await tx.query(
          `INSERT INTO public.event_modalities (
             id, event_id, name, distance_meters, elevation_gain_meters, level, time_limit_minutes, capacity_limit, reserved_count
           ) VALUES
             ($1, $5, '10K Exacto', 10000, 40, 'INICIACION', 90, 100, 10),
             ($2, $6, '25K Exacto', 25000, 950, 'AVANZADO', 270, 120, 20),
             ($3, $7, '18K Empate', 18000, 600, 'MEDIO', 200, 100, 5),
             ($4, $8, '18K Empate', 18000, 600, 'MEDIO', 200, 100, 5)`,
          [
            P3002_IDS.modMidnightMadrid,
            P3002_IDS.modWildcard,
            P3002_IDS.modTieLow,
            P3002_IDS.modTieHigh,
            P3002_IDS.eventMidnightMadrid,
            P3002_IDS.eventWildcard,
            P3002_IDS.eventTieLow,
            P3002_IDS.eventTieHigh,
          ],
        );

        await tx.query(
          `INSERT INTO public.price_tiers (
             id, event_modality_id, label, amount_cents, management_fee_cents, total_cents, currency,
             valid_from_utc, valid_until_utc, max_quantity
           ) VALUES
             ($1, $5, 'General', 1700, 100, 1800, 'EUR', '2026-11-01T00:00:00Z', '2027-04-16T21:59:59Z', 100),
             ($2, $6, 'General', 3900, 100, 4000, 'EUR', '2026-11-01T00:00:00Z', '2027-07-08T21:59:59Z', 120),
             ($3, $7, 'General', 2500, 200, 2700, 'EUR', '2026-11-01T00:00:00Z', '2027-09-02T21:59:59Z', 100),
             ($4, $8, 'General', 2500, 200, 2700, 'EUR', '2026-11-01T00:00:00Z', '2027-09-02T21:59:59Z', 100)`,
          [
            P3002_IDS.tierMidnightMadrid,
            P3002_IDS.tierWildcard,
            P3002_IDS.tierTieLow,
            P3002_IDS.tierTieHigh,
            P3002_IDS.modMidnightMadrid,
            P3002_IDS.modWildcard,
            P3002_IDS.modTieLow,
            P3002_IDS.modTieHigh,
          ],
        );
      },
      filterExecutor,
    );
  }, 30_000);

  afterAll(async () => {
    if (filterExecutor) {
      await filterExecutor.close();
      filterExecutor = null;
    }
  });

  async function queryCatalog(queryString: string) {
    vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    const repo = createPgCatalogRepository(filterExecutor!);
    const rateLimiter = createInMemoryRateLimiter();
    return executeCatalogSearchRoute(
      new Request(`http://127.0.0.1:3000/api/v1/catalog/events${queryString}`),
      {
        actor: createAnonymousActorContext(),
        catalogRepository: repo,
        rateLimiter,
        nowUtc: REFERENCE_NOW,
      },
    );
  }

  it("filters by q (accents, apostrophe, org name, literal wildcards %_\\, SQLi and private notes)", async () => {
    const accented = PublicCatalogSearchResponseSchema.parse(
      (await queryCatalog("?q=alhondiga")).body,
    );
    expect(accented.items.map((item) => item.id)).toEqual([SEED_IDS.event7Alhondiga]);
    expect(accented.appliedFilters.q).toBe("alhondiga");

    const apostrophe = PublicCatalogSearchResponseSchema.parse(
      (await queryCatalog("?q=O'Donnell")).body,
    );
    expect(apostrophe.items.map((item) => item.id)).toEqual([SEED_IDS.event8HenaresFree]);

    const collapsed = PublicCatalogSearchResponseSchema.parse(
      (await queryCatalog("?q=%20%20Puentes%20%20%20Viejas%20")).body,
    );
    expect(collapsed.items.map((item) => item.id)).toEqual([SEED_IDS.event1PuentesViejas]);
    expect(collapsed.appliedFilters.q).toBe("Puentes Viejas");

    const orgMatch = PublicCatalogSearchResponseSchema.parse(
      (await queryCatalog("?q=senderos")).body,
    );
    expect(orgMatch.totalItems).toBe(8);

    const pct = PublicCatalogSearchResponseSchema.parse((await queryCatalog("?q=%25")).body);
    expect(pct.items.map((item) => item.id)).toEqual([P3002_IDS.eventWildcard]);

    const underscore = PublicCatalogSearchResponseSchema.parse((await queryCatalog("?q=_")).body);
    expect(underscore.items.map((item) => item.id)).toEqual([P3002_IDS.eventWildcard]);

    const backslash = PublicCatalogSearchResponseSchema.parse((await queryCatalog("?q=%5C")).body);
    expect(backslash.items.map((item) => item.id)).toEqual([P3002_IDS.eventWildcard]);

    const sqli = PublicCatalogSearchResponseSchema.parse(
      (await queryCatalog("?q=%27%20OR%20%271%27%3D%271")).body,
    );
    expect(sqli.items).toEqual([]);
    expect(sqli.totalItems).toBe(0);
    expect(sqli.totalPages).toBe(0);

    const privateNote = PublicCatalogSearchResponseSchema.parse(
      (await queryCatalog("?q=SECRET_INTERNAL_NOTE_XYZ")).body,
    );
    expect(privateNote.items).toEqual([]);
  });

  it("filters by disciplina and municipio with D0 allowlist enforcement", async () => {
    const trails = PublicCatalogSearchResponseSchema.parse(
      (await queryCatalog("?disciplina=trail")).body,
    );
    expect(trails.items.every((item) => item.discipline === "trail")).toBe(true);
    expect(trails.totalItems).toBe(6);
    expect(trails.appliedFilters.disciplina).toBe("trail");

    const running = PublicCatalogSearchResponseSchema.parse(
      (await queryCatalog("?disciplina=running")).body,
    );
    expect(running.items.every((item) => item.discipline === "running")).toBe(true);
    expect(running.totalItems).toBe(5);

    const alcala = PublicCatalogSearchResponseSchema.parse(
      (await queryCatalog("?municipio=Alcal%C3%A1%20de%20Henares")).body,
    );
    expect(alcala.items.map((item) => item.id)).toEqual([SEED_IDS.event8HenaresFree]);
    expect(alcala.appliedFilters.municipio).toBe("alcala de henares");

    const badDisc = await queryCatalog("?disciplina=ciclismo");
    expect(badDisc.status).toBe(422);
    expect(badDisc.body).toMatchObject({ code: "DOMAIN_SCOPE_VIOLATION_D0" });

    const badMuni = await queryCatalog("?municipio=Segovia");
    expect(badMuni.status).toBe(422);
    expect(badMuni.body).toMatchObject({ code: "DOMAIN_SCOPE_VIOLATION_D0" });
  });

  it("filters fechaDesde/fechaHasta using Europe/Madrid day boundaries and rejects invalid/inverted ranges", async () => {
    const april18 = PublicCatalogSearchResponseSchema.parse(
      (await queryCatalog("?fechaDesde=2027-04-18&fechaHasta=2027-04-18")).body,
    );
    expect(april18.items.map((item) => item.id)).toEqual([
      P3002_IDS.eventMidnightMadrid,
      SEED_IDS.event1PuentesViejas,
    ]);

    const april17 = PublicCatalogSearchResponseSchema.parse(
      (await queryCatalog("?fechaDesde=2027-04-17&fechaHasta=2027-04-17")).body,
    );
    expect(april17.items).toEqual([]);

    const pastRange = PublicCatalogSearchResponseSchema.parse(
      (await queryCatalog("?fechaDesde=2026-01-01&fechaHasta=2026-12-31")).body,
    );
    expect(pastRange.items).toEqual([]);

    const inverted = await queryCatalog("?fechaDesde=2027-06-01&fechaHasta=2027-05-01");
    expect(inverted.status).toBe(422);
    expect(inverted.body).toMatchObject({
      code: "DATE_RANGE_INVERTED",
      fieldErrors: [expect.objectContaining({ field: "fechaHasta", code: "DATE_RANGE_INVERTED" })],
    });

    const invalidCal = await queryCatalog("?fechaDesde=2026-02-30");
    expect(invalidCal.status).toBe(422);
    expect(invalidCal.body).toMatchObject({ code: "VALIDATION_ERROR" });
  });

  it("filters distancia buckets, distMinKm/MaxKm and nivel via EXISTS without duplicating multi-modality events", async () => {
    const upto10 = PublicCatalogSearchResponseSchema.parse(
      (await queryCatalog("?distancia=hasta-10k")).body,
    );
    expect(upto10.items.map((item) => item.id)).toEqual([
      SEED_IDS.event7Alhondiga,
      P3002_IDS.eventMidnightMadrid,
      SEED_IDS.event8HenaresFree,
      SEED_IDS.event9Polvoranca,
    ]);

    const mid = PublicCatalogSearchResponseSchema.parse(
      (await queryCatalog("?distancia=10k-25k")).body,
    );
    const midIds = mid.items.map((item) => item.id);
    expect(midIds).toContain(SEED_IDS.event7Alhondiga);
    expect(midIds).toContain(SEED_IDS.event1PuentesViejas);
    expect(midIds).toContain(P3002_IDS.eventWildcard);
    expect(midIds).not.toContain(P3002_IDS.eventMidnightMadrid);
    expect(new Set(midIds).size).toBe(midIds.length);

    const long = PublicCatalogSearchResponseSchema.parse(
      (await queryCatalog("?distancia=mas-25k")).body,
    );
    expect(long.items.map((item) => item.id)).toEqual([SEED_IDS.event1PuentesViejas]);

    const kmRange = PublicCatalogSearchResponseSchema.parse(
      (await queryCatalog("?distMinKm=15&distMaxKm=22")).body,
    );
    expect(kmRange.items.map((item) => item.id)).toEqual([
      SEED_IDS.event7Alhondiga,
      SEED_IDS.event2Najarra,
      SEED_IDS.event3AbantosFull,
      EXTRA_IDS.eventFutureTier,
      P3002_IDS.eventTieLow,
      P3002_IDS.eventTieHigh,
    ]);

    const sameModMismatch = PublicCatalogSearchResponseSchema.parse(
      (await queryCatalog("?nivel=MEDIO&distancia=mas-25k")).body,
    );
    expect(sameModMismatch.items).toEqual([]);

    const sameModMismatch2 = PublicCatalogSearchResponseSchema.parse(
      (await queryCatalog("?nivel=INICIACION&distancia=10k-25k")).body,
    );
    expect(sameModMismatch2.items).toEqual([]);

    const multiCombo = PublicCatalogSearchResponseSchema.parse(
      (
        await queryCatalog(
          "?disciplina=trail&municipio=Buitrago%20del%20Lozoya&nivel=AVANZADO&distancia=mas-25k",
        )
      ).body,
    );
    expect(multiCombo.items.map((item) => item.id)).toEqual([SEED_IDS.event1PuentesViejas]);
    expect(multiCombo.totalItems).toBe(1);
    expect(multiCombo.appliedFilters).toMatchObject({
      disciplina: "trail",
      municipio: "buitrago del lozoya",
      nivel: "AVANZADO",
      distancia: "mas-25k",
    });

    const badKm = await queryCatalog("?distMinKm=25&distMaxKm=10");
    expect(badKm.status).toBe(422);
    expect(badKm.body).toMatchObject({ code: "VALIDATION_ERROR" });
  });

  it("sorts deterministically by fecha_asc, precio_asc and distancia_asc with id ASC tie-break and consistent filtered pagination", async () => {
    const byPrice = PublicCatalogSearchResponseSchema.parse(
      (await queryCatalog("?orden=precio_asc")).body,
    );
    expect(byPrice.appliedFilters.orden).toBe("precio_asc");
    expect(byPrice.items[0]?.id).toBe(SEED_IDS.event8HenaresFree);
    expect(byPrice.items[0]?.minTotalCents).toBe(0);
    const prices = byPrice.items.map((item) => item.minTotalCents);
    expect(prices).toEqual([...prices].sort((a, b) => a - b));

    const tiePriceIds = byPrice.items
      .filter((item) => item.minTotalCents === 2700)
      .map((item) => item.id);
    expect(tiePriceIds).toEqual([P3002_IDS.eventTieLow, P3002_IDS.eventTieHigh]);

    const byDistance = PublicCatalogSearchResponseSchema.parse(
      (await queryCatalog("?orden=distancia_asc")).body,
    );
    expect(byDistance.appliedFilters.orden).toBe("distancia_asc");
    expect(byDistance.items[0]?.id).toBe(SEED_IDS.event8HenaresFree);
    const distances = byDistance.items.map((item) => item.minDistanceMeters);
    expect(distances).toEqual([...distances].sort((a, b) => a - b));

    const tieDistIds = byDistance.items
      .filter((item) => item.minDistanceMeters === 18000)
      .map((item) => item.id);
    expect(tieDistIds).toEqual([P3002_IDS.eventTieLow, P3002_IDS.eventTieHigh]);

    const page1 = PublicCatalogSearchResponseSchema.parse(
      (await queryCatalog("?disciplina=trail&orden=precio_asc&pagina=1&pageSize=2")).body,
    );
    const page2 = PublicCatalogSearchResponseSchema.parse(
      (await queryCatalog("?disciplina=trail&orden=precio_asc&pagina=2&pageSize=2")).body,
    );
    const page3 = PublicCatalogSearchResponseSchema.parse(
      (await queryCatalog("?disciplina=trail&orden=precio_asc&pagina=3&pageSize=2")).body,
    );
    expect(page1.totalItems).toBe(6);
    expect(page1.totalPages).toBe(3);
    const allTrailIds = [...page1.items, ...page2.items, ...page3.items].map((i) => i.id);
    expect(allTrailIds).toHaveLength(6);
    expect(new Set(allTrailIds).size).toBe(6);

    const dupParam = await queryCatalog("?disciplina=trail&disciplina=running");
    expect(dupParam.status).toBe(422);

    const unknownPii = await queryCatalog("?email=leaked@oak-demo.invalid");
    expect(unknownPii.status).toBe(422);
    expect(JSON.stringify(unknownPii.body)).not.toContain("leaked@oak-demo.invalid");
  });
});

describe("P3-003 Integration: PGlite FORCE RLS public event detail (UC-CAT-02)", () => {
  const P3003_IDS = {
    orgSuspendedOwner: "29000000-0000-4000-8000-000000000091",
    memSuspendedOwner: "39000000-0000-4000-8000-000000000091",
    orgOnlyClosed: "19000000-0000-4000-8000-000000000092",
    evOnlyClosed: "49000000-0000-4000-8000-000000000092",
    modOnlyClosed: "59000000-0000-4000-8000-000000000092",
    tierOnlyClosed: "69000000-0000-4000-8000-000000000092",
    evDraftCancelled: "49000000-0000-4000-8000-000000000093",
    modDraftCancelled: "59000000-0000-4000-8000-000000000093",
    tierDraftCancelled: "69000000-0000-4000-8000-000000000093",
    evPubDraftCancelled: "49000000-0000-4000-8000-000000000094",
    modPubDraftCancelled: "59000000-0000-4000-8000-000000000094",
    tierPubDraftCancelled: "69000000-0000-4000-8000-000000000094",
  } as const;

  beforeAll(async () => {
    await withSystemBypassTx(
      {
        scope: "MIGRATION_OR_SEED",
        correlationId: "b9000000-0000-4000-8000-000000000003",
        reason:
          "Seed P3-003 edge cases: suspended org owner, closed-only org, draft->cancelled, published->draft->cancelled",
      },
      async (tx) => {
        await tx.query(
          `INSERT INTO public.users (id, email, platform_role, mfa_enabled)
           VALUES ($1, 'owner-susp@oak-demo.invalid', 'ATHLETE', false)
           ON CONFLICT (id) DO NOTHING`,
          [P3003_IDS.orgSuspendedOwner],
        );
        await tx.query(
          `INSERT INTO public.organization_memberships (id, organization_id, user_id, org_role, status, accepted_at_utc)
           VALUES ($1, $2, $3, 'ORG_OWNER', 'ACTIVE', '2026-12-01T08:00:00Z')
           ON CONFLICT (id) DO NOTHING`,
          [P3003_IDS.memSuspendedOwner, EXTRA_IDS.suspendedOrg, P3003_IDS.orgSuspendedOwner],
        );
        await tx.query(
          `INSERT INTO public.organizations (
             id, slug, display_name, region, municipality, public_description, public_contact_email, status
           ) VALUES ($1, 'club-solo-cerrado-demo', 'Club Solo Cerrado Demo', 'Comunidad de Madrid', 'Alcobendas', 'Org activa solo con evento cerrado', 'solo-cerrado@oak-demo.invalid', 'ACTIVE')
           ON CONFLICT (id) DO NOTHING`,
          [P3003_IDS.orgOnlyClosed],
        );
        await tx.query(
          `INSERT INTO public.events (
             id, organization_id, slug, title, discipline, status, region, municipality,
             location_name, starts_at_utc, registration_closes_at_utc, timezone,
             regulation_summary, cancellation_policy_summary, public_contact_email, published_at_utc
           ) VALUES
             ($1, $2, 'evento-org-solo-cerrada', 'Evento Org Solo Cerrada', 'running', 'CLOSED', 'Comunidad de Madrid', 'Alcobendas',
              'Parque de Andalucía', '2027-02-20T08:00:00Z', '2027-02-18T21:59:59Z', 'Europe/Madrid',
              'Reglamento demo', 'Cancelación demo', 'solo-cerrada@oak-demo.invalid', '2026-11-10T00:00:00Z'),
             ($3, $4, 'borrador-cancelado-demo', 'Borrador Cancelado Demo', 'trail', 'DRAFT', 'Comunidad de Madrid', 'Cercedilla',
              'Dehesas', '2027-09-10T08:00:00Z', '2027-09-08T21:59:59Z', 'Europe/Madrid',
              'Reglamento demo', 'Cancelación demo', 'draft-cancel@oak-demo.invalid', NULL),
             ($5, $4, 'publicado-borrador-cancelado-demo', 'Publicado Borrador Cancelado Demo', 'trail', 'PUBLISHED', 'Comunidad de Madrid', 'Cercedilla',
              'Dehesas', '2027-09-15T08:00:00Z', '2027-09-13T21:59:59Z', 'Europe/Madrid',
              'Reglamento demo', 'Cancelación demo', 'pub-draft-cancel@oak-demo.invalid', '2026-11-15T00:00:00Z')
           ON CONFLICT (id) DO NOTHING`,
          [
            P3003_IDS.evOnlyClosed,
            P3003_IDS.orgOnlyClosed,
            P3003_IDS.evDraftCancelled,
            SEED_IDS.org1,
            P3003_IDS.evPubDraftCancelled,
          ],
        );

        await tx.query(`UPDATE public.events SET status = 'CANCELLED' WHERE id = $1`, [
          P3003_IDS.evDraftCancelled,
        ]);
        await tx.query(`UPDATE public.events SET status = 'DRAFT' WHERE id = $1`, [
          P3003_IDS.evPubDraftCancelled,
        ]);
        await tx.query(`UPDATE public.events SET status = 'CANCELLED' WHERE id = $1`, [
          P3003_IDS.evPubDraftCancelled,
        ]);

        await tx.query(
          `INSERT INTO public.event_modalities (
             id, event_id, name, distance_meters, elevation_gain_meters, level, time_limit_minutes, capacity_limit, reserved_count
           ) VALUES
             ($1, $4, '10K Solo Cerrada', 10000, 50, 'INICIACION', 90, 100, 100),
             ($2, $5, '12K Borrador Cancelado', 12000, 200, 'MEDIO', 120, 100, 0),
             ($3, $6, '12K Pub Draft Cancelado', 12000, 200, 'MEDIO', 120, 100, 0)
           ON CONFLICT (id) DO NOTHING`,
          [
            P3003_IDS.modOnlyClosed,
            P3003_IDS.modDraftCancelled,
            P3003_IDS.modPubDraftCancelled,
            P3003_IDS.evOnlyClosed,
            P3003_IDS.evDraftCancelled,
            P3003_IDS.evPubDraftCancelled,
          ],
        );

        await tx.query(
          `INSERT INTO public.price_tiers (
             id, event_modality_id, label, amount_cents, management_fee_cents, total_cents, currency,
             valid_from_utc, valid_until_utc, max_quantity
           ) VALUES
             ($1, $4, 'General', 1500, 100, 1600, 'EUR', '2026-11-01T00:00:00Z', '2027-02-18T21:59:59Z', 100),
             ($2, $5, 'General', 1500, 100, 1600, 'EUR', '2026-11-01T00:00:00Z', '2027-09-08T21:59:59Z', 100),
             ($3, $6, 'General', 1500, 100, 1600, 'EUR', '2026-11-01T00:00:00Z', '2027-09-13T21:59:59Z', 100)
           ON CONFLICT (id) DO NOTHING`,
          [
            P3003_IDS.tierOnlyClosed,
            P3003_IDS.tierDraftCancelled,
            P3003_IDS.tierPubDraftCancelled,
            P3003_IDS.modOnlyClosed,
            P3003_IDS.modDraftCancelled,
            P3003_IDS.modPubDraftCancelled,
          ],
        );
      },
      sharedExecutor!,
    );
  });

  async function queryDetail(
    slug: string,
    actor: ActorContext = createAnonymousActorContext(),
    ip = "198.51.100.210",
  ) {
    const repo = createPgCatalogRepository(sharedExecutor!);
    const rateLimiter = createInMemoryRateLimiter();
    return executeCatalogEventDetailRoute(
      new Request(`http://127.0.0.1:3000/api/v1/catalog/events/${slug}`, {
        headers: { "x-forwarded-for": ip },
      }),
      slug,
      {
        actor,
        catalogRepository: repo,
        rateLimiter,
        nowUtc: REFERENCE_NOW,
      },
    );
  }

  function makeActor(userId: string, platformRole: "ATHLETE" | "ADMIN" = "ATHLETE") {
    return buildAuthenticatedActorContext({
      userId,
      platformRole,
      mfaVerified: platformRole === "ADMIN",
      lastAuthAtUtc: REFERENCE_NOW.toISOString(),
      activeOrganizations: [],
      nowUtc: REFERENCE_NOW,
    });
  }

  it("returns 200 with full ordered modalities/media, zero EventPrivateOps and isolated isFavourite", async () => {
    vi.spyOn(process.stdout, "write").mockImplementation(() => true);

    const anonRes = await queryDetail("trail-puentes-viejas-lozoya", createAnonymousActorContext());
    expect(anonRes.status).toBe(200);
    expect(anonRes.headers["Cache-Control"]).toBe("no-store");
    expect(anonRes.headers.Vary).toBe("Cookie");
    const anonBody: PublicEventDetail = PublicEventDetailSchema.parse(anonRes.body);
    assertNoBannedMockData(anonBody);
    expect(anonBody.canRegister).toBe(true);
    expect(anonBody.registrationBlockedReason).toBeNull();
    expect(anonBody.isFavourite).toBe(false);
    expect(anonBody.modalities.map((m) => m.distanceMeters)).toEqual([14000, 28000]);
    expect(anonBody.media.map((m) => m.id)).toEqual([
      EXTRA_IDS.mediaPrimary,
      EXTRA_IDS.mediaSecondary,
    ]);

    const rawJson = JSON.stringify(anonBody);
    expect(rawJson).not.toContain("SECRET_INTERNAL_NOTE_XYZ");
    expect(rawJson).not.toContain("ops-secret@oak-demo.invalid");
    expect(rawJson).not.toContain("COMMERCIAL_SECRET_ABC");
    expect(rawJson).not.toContain("+340000000999");

    const athleteFavRes = await queryDetail(
      "trail-puentes-viejas-lozoya",
      makeActor(SEED_IDS.athleteNew),
    );
    expect(athleteFavRes.status).toBe(200);
    expect(athleteFavRes.headers["Cache-Control"]).toBe("private, no-store");
    expect(athleteFavRes.headers.Vary).toBe("Cookie");
    expect(PublicEventDetailSchema.parse(athleteFavRes.body).isFavourite).toBe(true);

    const athleteOtherRes = await queryDetail(
      "trail-puentes-viejas-lozoya",
      makeActor(SEED_IDS.athleteHistory),
    );
    expect(athleteOtherRes.status).toBe(200);
    expect(PublicEventDetailSchema.parse(athleteOtherRes.body).isFavourite).toBe(false);
  });

  it("returns 200 for CLOSED, CANCELLED, COMPLETED, sold-out, expired deadline and closed-only active org for anon & unregistered athletes", async () => {
    const cases: Array<[string, string, string]> = [
      ["circular-monte-abantos-escorial", "PUBLISHED", "CAPACITY_EXHAUSTED"],
      ["evento-plazo-expirado", "PUBLISHED", "REGISTRATION_DEADLINE_PASSED"],
      ["10k-parque-central-tres-cantos", "CLOSED", "EVENT_CLOSED"],
      ["senda-carcavas-patones", "CANCELLED", "EVENT_CANCELLED"],
      ["trail-pedriza-sur-manzanares", "COMPLETED", "EVENT_COMPLETED"],
      ["carrera-camino-santiago-colmenar", "COMPLETED", "EVENT_COMPLETED"],
      ["evento-org-solo-cerrada", "CLOSED", "EVENT_CLOSED"],
    ];

    for (const actor of [
      createAnonymousActorContext(),
      makeActor(SEED_IDS.athleteNew),
      makeActor(SEED_IDS.adminMfa, "ADMIN"),
    ]) {
      for (const [slug, expectedStatus, expectedReason] of cases) {
        const res = await queryDetail(slug, actor);
        expect(res.status, `${slug} failed for ${actor.platformRole}`).toBe(200);
        const detail = PublicEventDetailSchema.parse(res.body);
        expect(detail.status).toBe(expectedStatus);
        expect(detail.canRegister).toBe(false);
        expect(detail.registrationBlockedReason).toBe(expectedReason);
      }
    }
  });

  it("returns identical 404 NOT_FOUND for invalid slug, missing slug, DRAFT (even ORG_OWNER), DRAFT->CANCELLED, PUBLISHED->DRAFT->CANCELLED and SUSPENDED org", async () => {
    const hiddenSlugs = [
      "INVALID_SLUG",
      "evento-que-no-existe-madrid",
      "kilometro-vertical-barranca-navacerrada", // DRAFT owned by org1
      "carrera-jardines-tajo-aranjuez", // DRAFT owned by org2
      "borrador-cancelado-demo", // DRAFT -> CANCELLED (published_at_utc NULL)
      "publicado-borrador-cancelado-demo", // PUBLISHED -> DRAFT -> CANCELLED (published_at_utc NULL)
      "evento-org-suspendida", // org SUSPENDED
    ];

    const actors = [
      createAnonymousActorContext(),
      makeActor(SEED_IDS.athleteHistory),
      makeActor(SEED_IDS.org1Owner),
      makeActor(P3003_IDS.orgSuspendedOwner),
      makeActor(SEED_IDS.adminMfa, "ADMIN"),
    ];

    for (const actor of actors) {
      for (const slug of hiddenSlugs) {
        const res = await queryDetail(slug, actor);
        expect(res.status, `${slug} must be 404 for actor ${actor.userId ?? "anon"}`).toBe(404);
        expect(res.body).toMatchObject({
          code: "NOT_FOUND",
          httpStatus: 404,
          messageKey: "oak.errors.resource.notFound",
        });
      }
    }
  });
});

describe("P3-004 Integration: PGlite FORCE RLS idempotent favourites (UC-CAT-03..05)", () => {
  const APP_URL = "http://127.0.0.1:3000";
  const FAV_USER_A = "29000000-0000-4000-8000-000000000101";
  const FAV_USER_B = "29000000-0000-4000-8000-000000000102";
  const FAV_ORG_SUSP_OWNER = "29000000-0000-4000-8000-000000000091";
  const FAV_CORR_ID = "b9000000-0000-4000-8000-000000000004";
  const MISSING_EVENT_ID = "49999999-0000-4000-8000-000000000999";

  const makeActor = (userId: string, platformRole: "ATHLETE" | "ADMIN" = "ATHLETE"): ActorContext =>
    buildAuthenticatedActorContext({
      userId,
      platformRole,
      mfaVerified: platformRole === "ADMIN",
      lastAuthAtUtc: REFERENCE_NOW.toISOString(),
      activeOrganizations: [],
      nowUtc: REFERENCE_NOW,
    });

  const makeFavReq = (
    method: "GET" | "PUT" | "DELETE",
    urlPath: string,
    extraHeaders?: Record<string, string>,
    body?: string,
  ) =>
    new Request(`${APP_URL}${urlPath}`, {
      method,
      headers: {
        ...(method === "GET" ? {} : { origin: APP_URL, "sec-fetch-site": "same-origin" }),
        "x-correlation-id": FAV_CORR_ID,
        ...extraHeaders,
      },
      ...(body !== undefined ? { body } : {}),
    });

  beforeAll(async () => {
    await withSystemBypassTx(
      {
        scope: "MIGRATION_OR_SEED",
        correlationId: FAV_CORR_ID,
        reason: "Seed isolated synthetic athletes A and B for P3-004 favourites integration tests",
      },
      async (tx) => {
        await tx.query(
          `INSERT INTO public.users (id, email, platform_role)
           VALUES
             ($1, 'fav-atleta-a@oak-demo.invalid', 'ATHLETE'),
             ($2, 'fav-atleta-b@oak-demo.invalid', 'ATHLETE')
           ON CONFLICT (id) DO NOTHING`,
          [FAV_USER_A, FAV_USER_B],
        );
        await tx.query(`DELETE FROM public.favourites WHERE user_id IN ($1, $2)`, [
          FAV_USER_A,
          FAV_USER_B,
        ]);
      },
      sharedExecutor!,
    );
  });

  async function countFavRows(userId: string, eventId?: string): Promise<number> {
    let count = 0;
    await withSystemBypassTx(
      {
        scope: "MIGRATION_OR_SEED",
        correlationId: FAV_CORR_ID,
        reason: "Verify exact persisted row count in public.favourites",
      },
      async (tx) => {
        const res = eventId
          ? await tx.query<{ cnt: string }>(
              `SELECT COUNT(*)::text AS cnt FROM public.favourites WHERE user_id = $1::uuid AND event_id = $2::uuid`,
              [userId, eventId],
            )
          : await tx.query<{ cnt: string }>(
              `SELECT COUNT(*)::text AS cnt FROM public.favourites WHERE user_id = $1::uuid`,
              [userId],
            );
        count = Number(res.rows[0]?.cnt ?? 0);
      },
      sharedExecutor!,
    );
    return count;
  }

  it("enforces idempotent PUT (sequential & concurrent), RBAC, CSRF and 404 anti-enumeration", async () => {
    vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    const repo = createPgCatalogRepository(sharedExecutor!);
    const rateLimiter = createInMemoryRateLimiter();
    const userA = makeActor(FAV_USER_A);

    const anonRes = await executeAddFavouriteRoute(
      makeFavReq("PUT", `/api/v1/catalog/favourites/${SEED_IDS.event1PuentesViejas}`),
      SEED_IDS.event1PuentesViejas,
      { catalogRepository: repo, rateLimiter, appUrl: APP_URL, appEnv: "test" },
    );
    expect(anonRes.status).toBe(401);

    const adminRes = await executeAddFavouriteRoute(
      makeFavReq("PUT", `/api/v1/catalog/favourites/${SEED_IDS.event1PuentesViejas}`),
      SEED_IDS.event1PuentesViejas,
      {
        actor: makeActor(SEED_IDS.adminMfa, "ADMIN"),
        catalogRepository: repo,
        rateLimiter,
        appUrl: APP_URL,
        appEnv: "test",
      },
    );
    expect(adminRes.status).toBe(403);

    const csrfRes = await executeAddFavouriteRoute(
      makeFavReq("PUT", `/api/v1/catalog/favourites/${SEED_IDS.event1PuentesViejas}`, {
        origin: "https://evil.invalid",
        "sec-fetch-site": "cross-site",
      }),
      SEED_IDS.event1PuentesViejas,
      { actor: userA, catalogRepository: repo, rateLimiter, appUrl: APP_URL, appEnv: "test" },
    );
    expect(csrfRes.status).toBe(403);
    expect(await countFavRows(FAV_USER_A, SEED_IDS.event1PuentesViejas)).toBe(0);

    const spoofRes = await executeAddFavouriteRoute(
      makeFavReq(
        "PUT",
        `/api/v1/catalog/favourites/${SEED_IDS.event1PuentesViejas}?user_id=${FAV_USER_B}`,
        { "content-type": "application/json" },
        JSON.stringify({ userId: FAV_USER_B, user_id: FAV_USER_B }),
      ),
      SEED_IDS.event1PuentesViejas,
      { actor: userA, catalogRepository: repo, rateLimiter, appUrl: APP_URL, appEnv: "test" },
    );
    expect(spoofRes.status).toBe(200);
    expect(FavouriteToggleResponseSchema.parse(spoofRes.body)).toEqual({
      eventId: SEED_IDS.event1PuentesViejas,
      isFavourite: true,
    });
    expect(await countFavRows(FAV_USER_A, SEED_IDS.event1PuentesViejas)).toBe(1);
    expect(await countFavRows(FAV_USER_B, SEED_IDS.event1PuentesViejas)).toBe(0);

    const concurrent = await Promise.all([
      executeAddFavouriteRoute(
        makeFavReq("PUT", `/api/v1/catalog/favourites/${SEED_IDS.event1PuentesViejas}`),
        SEED_IDS.event1PuentesViejas,
        { actor: userA, catalogRepository: repo, rateLimiter, appUrl: APP_URL, appEnv: "test" },
      ),
      executeAddFavouriteRoute(
        makeFavReq("PUT", `/api/v1/catalog/favourites/${SEED_IDS.event1PuentesViejas}`),
        SEED_IDS.event1PuentesViejas,
        { actor: userA, catalogRepository: repo, rateLimiter, appUrl: APP_URL, appEnv: "test" },
      ),
    ]);
    for (const res of concurrent) {
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ eventId: SEED_IDS.event1PuentesViejas, isFavourite: true });
      expect(res.headers["Cache-Control"]).toBe("private, no-store");
      expect(res.headers.Vary).toBe("Cookie");
    }
    expect(await countFavRows(FAV_USER_A, SEED_IDS.event1PuentesViejas)).toBe(1);

    const ownerRes = await executeAddFavouriteRoute(
      makeFavReq("PUT", `/api/v1/catalog/favourites/${SEED_IDS.event2Najarra}`),
      SEED_IDS.event2Najarra,
      {
        actor: makeActor(SEED_IDS.org1Owner),
        catalogRepository: repo,
        rateLimiter,
        appUrl: APP_URL,
        appEnv: "test",
      },
    );
    expect(ownerRes.status).toBe(200);
    expect(await countFavRows(SEED_IDS.org1Owner, SEED_IDS.event2Najarra)).toBe(1);

    const hiddenTargets: Array<[ActorContext, string]> = [
      [userA, "not-a-uuid"],
      [userA, MISSING_EVENT_ID],
      [userA, SEED_IDS.event4Draft],
      [makeActor(SEED_IDS.org1Owner), SEED_IDS.event4Draft],
      [userA, SEED_IDS.event11Closed],
      [userA, SEED_IDS.event5Cancelled],
      [userA, SEED_IDS.event6Completed],
      [userA, EXTRA_IDS.eventSuspendedOrg],
      [makeActor(FAV_ORG_SUSP_OWNER), EXTRA_IDS.eventSuspendedOrg],
    ];
    for (const [actor, targetId] of hiddenTargets) {
      const res = await executeAddFavouriteRoute(
        makeFavReq("PUT", `/api/v1/catalog/favourites/${targetId}`),
        targetId,
        { actor, catalogRepository: repo, rateLimiter, appUrl: APP_URL, appEnv: "test" },
      );
      expect(res.status, `expected 404 for ${targetId}`).toBe(404);
      expect(res.body).toMatchObject({
        code: "NOT_FOUND",
        httpStatus: 404,
        messageKey: "oak.errors.resource.notFound",
      });
    }
    expect(await countFavRows(FAV_USER_A)).toBe(1);
  });

  it("lists favourites in deterministic order respecting PUBLIC_NON_DRAFT and isolates A vs B", async () => {
    vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    const repo = createPgCatalogRepository(sharedExecutor!);
    const rateLimiter = createInMemoryRateLimiter();
    const userA = makeActor(FAV_USER_A);
    const userB = makeActor(FAV_USER_B);

    await withSystemBypassTx(
      {
        scope: "MIGRATION_OR_SEED",
        correlationId: FAV_CORR_ID,
        reason:
          "Seed deterministic timestamps for favourite ordering, PUBLIC_NON_DRAFT and isolation",
      },
      async (tx) => {
        await tx.query(`DELETE FROM public.favourites WHERE user_id IN ($1, $2)`, [
          FAV_USER_A,
          FAV_USER_B,
        ]);
        await tx.query(
          `INSERT INTO public.favourites (user_id, event_id, created_at_utc) VALUES
             ($1, $3, '2026-12-20T10:00:00Z'),
             ($1, $4, '2026-12-20T10:00:00Z'),
             ($1, $5, '2026-12-20T11:00:00Z'),
             ($1, $6, '2026-12-20T12:00:00Z'),
             ($1, $7, '2026-12-20T13:00:00Z'),
             ($1, $8, '2026-12-20T14:00:00Z'),
             ($2, $9, '2026-12-20T15:00:00Z')`,
          [
            FAV_USER_A,
            FAV_USER_B,
            SEED_IDS.event2Najarra, // 2027-05-09 (same created_at as event1, later start)
            SEED_IDS.event1PuentesViejas, // 2027-04-18 (same created_at as event2, earlier start)
            SEED_IDS.event11Closed, // CLOSED (published_at_utc NOT NULL -> visible)
            SEED_IDS.event5Cancelled, // CANCELLED (published_at_utc NOT NULL -> visible)
            SEED_IDS.event4Draft, // DRAFT -> MUST BE HIDDEN
            EXTRA_IDS.eventSuspendedOrg, // SUSPENDED org -> MUST BE HIDDEN
            SEED_IDS.event8HenaresFree, // Athlete B only
          ],
        );
      },
      sharedExecutor!,
    );

    const page1Res = await executeListFavouritesRoute(
      makeFavReq("GET", "/api/v1/catalog/favourites?pagina=1&pageSize=2"),
      { actor: userA, catalogRepository: repo, rateLimiter, nowUtc: REFERENCE_NOW },
    );
    expect(page1Res.status).toBe(200);
    expect(page1Res.headers["Cache-Control"]).toBe("private, no-store");
    expect(page1Res.headers.Vary).toBe("Cookie");
    expect(page1Res.headers["x-correlation-id"]).toBe(FAV_CORR_ID);
    expect(page1Res.headers["x-oak-correlation-id"]).toBe(FAV_CORR_ID);
    const page1 = FavouriteListResponseSchema.parse(page1Res.body);
    expect(page1.totalItems).toBe(4);
    expect(page1.totalPages).toBe(2);
    expect(page1.items.map((item) => item.id)).toEqual([
      SEED_IDS.event5Cancelled,
      SEED_IDS.event11Closed,
    ]);
    expect(page1.items.every((item) => item.isFavourite)).toBe(true);

    const page2Res = await executeListFavouritesRoute(
      makeFavReq("GET", "/api/v1/catalog/favourites?pagina=2&pageSize=2"),
      { actor: userA, catalogRepository: repo, rateLimiter, nowUtc: REFERENCE_NOW },
    );
    const page2 = FavouriteListResponseSchema.parse(page2Res.body);
    expect(page2.items.map((item) => item.id)).toEqual([
      SEED_IDS.event1PuentesViejas,
      SEED_IDS.event2Najarra,
    ]);
    expect(page2.items.every((item) => item.isFavourite)).toBe(true);

    const serialized = JSON.stringify([page1, page2]);
    assertNoBannedMockData(serialized);
    for (const secret of [
      "internalNotes",
      "privateOpsContactEmail",
      "privateOpsPhone",
      "commercialNotes",
      "SECRET_INTERNAL_NOTE_XYZ",
      "ops-secret@oak-demo.invalid",
      "COMMERCIAL_SECRET_ABC",
      SEED_IDS.event4Draft,
      EXTRA_IDS.eventSuspendedOrg,
      SEED_IDS.event8HenaresFree,
    ]) {
      expect(serialized).not.toContain(secret);
    }

    const userBRes = await executeListFavouritesRoute(
      makeFavReq("GET", "/api/v1/catalog/favourites"),
      { actor: userB, catalogRepository: repo, rateLimiter, nowUtc: REFERENCE_NOW },
    );
    const userBList = FavouriteListResponseSchema.parse(userBRes.body);
    expect(userBList.items.map((item) => item.id)).toEqual([SEED_IDS.event8HenaresFree]);

    const invalidPageSize = await executeListFavouritesRoute(
      makeFavReq("GET", "/api/v1/catalog/favourites?pageSize=25"),
      { actor: userA, catalogRepository: repo, rateLimiter, nowUtc: REFERENCE_NOW },
    );
    expect(invalidPageSize.status).toBe(422);

    const spoofQuery = await executeListFavouritesRoute(
      makeFavReq("GET", `/api/v1/catalog/favourites?user_id=${FAV_USER_B}`),
      { actor: userA, catalogRepository: repo, rateLimiter, nowUtc: REFERENCE_NOW },
    );
    expect(spoofQuery.status).toBe(422);

    const adminGet = await executeListFavouritesRoute(
      makeFavReq("GET", "/api/v1/catalog/favourites"),
      {
        actor: makeActor(SEED_IDS.adminMfa, "ADMIN"),
        catalogRepository: repo,
        rateLimiter,
        nowUtc: REFERENCE_NOW,
      },
    );
    expect(adminGet.status).toBe(403);
  });

  it("enforces idempotent DELETE, safe malformed UUID rejection, CSRF and cross-athlete isolation", async () => {
    vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    const repo = createPgCatalogRepository(sharedExecutor!);
    const rateLimiter = createInMemoryRateLimiter();
    const userA = makeActor(FAV_USER_A);

    const csrfDel = await executeRemoveFavouriteRoute(
      makeFavReq("DELETE", `/api/v1/catalog/favourites/${SEED_IDS.event8HenaresFree}`, {
        origin: "https://evil.invalid",
      }),
      SEED_IDS.event8HenaresFree,
      { actor: userA, catalogRepository: repo, rateLimiter, appUrl: APP_URL, appEnv: "test" },
    );
    expect(csrfDel.status).toBe(403);
    expect(await countFavRows(FAV_USER_B, SEED_IDS.event8HenaresFree)).toBe(1);

    const crossDelete = await executeRemoveFavouriteRoute(
      makeFavReq("DELETE", `/api/v1/catalog/favourites/${SEED_IDS.event8HenaresFree}`),
      SEED_IDS.event8HenaresFree,
      { actor: userA, catalogRepository: repo, rateLimiter, appUrl: APP_URL, appEnv: "test" },
    );
    expect(crossDelete.status).toBe(200);
    expect(crossDelete.body).toEqual({ eventId: SEED_IDS.event8HenaresFree, isFavourite: false });
    expect(await countFavRows(FAV_USER_B, SEED_IDS.event8HenaresFree)).toBe(1);

    const delOwn = await executeRemoveFavouriteRoute(
      makeFavReq("DELETE", `/api/v1/catalog/favourites/${SEED_IDS.event1PuentesViejas}`),
      SEED_IDS.event1PuentesViejas,
      { actor: userA, catalogRepository: repo, rateLimiter, appUrl: APP_URL, appEnv: "test" },
    );
    expect(delOwn.status).toBe(200);
    expect(delOwn.body).toEqual({ eventId: SEED_IDS.event1PuentesViejas, isFavourite: false });
    expect(await countFavRows(FAV_USER_A, SEED_IDS.event1PuentesViejas)).toBe(0);

    const delAgain = await executeRemoveFavouriteRoute(
      makeFavReq("DELETE", `/api/v1/catalog/favourites/${SEED_IDS.event1PuentesViejas}`),
      SEED_IDS.event1PuentesViejas,
      { actor: userA, catalogRepository: repo, rateLimiter, appUrl: APP_URL, appEnv: "test" },
    );
    expect(delAgain.status).toBe(200);
    expect(delAgain.body).toEqual({ eventId: SEED_IDS.event1PuentesViejas, isFavourite: false });

    const malformed = await executeRemoveFavouriteRoute(
      makeFavReq("DELETE", "/api/v1/catalog/favourites/not-a-uuid"),
      "not-a-uuid",
      { actor: userA, catalogRepository: repo, rateLimiter, appUrl: APP_URL, appEnv: "test" },
    );
    expect(malformed.status).toBe(422);
    expect(malformed.body).toMatchObject({ code: "VALIDATION_ERROR", httpStatus: 422 });
  });

  it("loads public event detail by UUID with identical eligibility/RLS rules to slug lookup (AMB-P408-01)", async () => {
    vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    const repo = createPgCatalogRepository(sharedExecutor!);
    const rateLimiter = createInMemoryRateLimiter();
    const anon = createAnonymousActorContext();

    const published = await getPublicEventDetailById(SEED_IDS.event1PuentesViejas, {
      actor: anon,
      catalogRepository: repo,
      rateLimiter,
      clientIp: "198.51.100.88",
      correlationId: EXTRA_IDS.correlationId,
      nowUtc: REFERENCE_NOW,
      enforceRateLimit: false,
    });
    expect(PublicEventDetailSchema.parse(published)).toMatchObject({
      id: SEED_IDS.event1PuentesViejas,
      status: "PUBLISHED",
      canRegister: true,
    });

    for (const nonOpenId of [
      SEED_IDS.event11Closed,
      SEED_IDS.event5Cancelled,
      SEED_IDS.event6Completed,
    ]) {
      const detail = await repo.getPublicEventDetailById!({
        actor: { role: "ANONYMOUS", userId: null },
        eventId: nonOpenId,
        referenceNowUtc: REFERENCE_NOW,
      });
      expect(detail).not.toBeNull();
      expect(detail!.canRegister).toBe(false);
    }

    const draftResult = await repo.getPublicEventDetailById!({
      actor: { role: "ANONYMOUS", userId: null },
      eventId: SEED_IDS.event4Draft,
      referenceNowUtc: REFERENCE_NOW,
    });
    expect(draftResult).toBeNull();

    const suspendedResult = await repo.getPublicEventDetailById!({
      actor: { role: "ANONYMOUS", userId: null },
      eventId: EXTRA_IDS.eventSuspendedOrg,
      referenceNowUtc: REFERENCE_NOW,
    });
    expect(suspendedResult).toBeNull();

    await expect(
      getPublicEventDetailById("invalid-event-id", {
        actor: anon,
        catalogRepository: repo,
        rateLimiter,
        clientIp: "198.51.100.88",
        correlationId: EXTRA_IDS.correlationId,
        nowUtc: REFERENCE_NOW,
        enforceRateLimit: false,
      }),
    ).rejects.toMatchObject({ httpStatus: 404, code: "NOT_FOUND" });
  });
});
