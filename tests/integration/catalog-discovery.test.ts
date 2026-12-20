import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { assertNoBannedMockData } from "../../data/fixtures/schema";
import { seedDeterministicDataset } from "../../scripts/db/seed";
import { listMigrationFiles } from "../../scripts/db/with-ephemeral-pg";
import {
  createPgCatalogRepository,
  executeCatalogSearchRoute,
  resetCatalogRateLimiterForTests,
} from "@/modules/catalog";
import {
  buildAuthenticatedActorContext,
  createAnonymousActorContext,
  createInMemoryRateLimiter,
} from "@/modules/identity";
import {
  PublicCatalogSearchResponseSchema,
  type PublicCatalogSearchResponse,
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
