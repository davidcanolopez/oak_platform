import fs from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { seedDeterministicDataset } from "../../scripts/db/seed";
import { listMigrationFiles } from "../../scripts/db/with-ephemeral-pg";
import {
  buildAuthenticatedActorContext,
  createInMemoryRateLimiter,
  resetAuthRateLimiterForTests,
  type AuthenticatedActorContext,
  type OrgRole,
} from "@/modules/identity";
import { createPgOrganizationRepository } from "@/modules/organization";
import {
  createPgOrganizerEventsRepository,
  executeCreateEventDraftRoute,
  executeGetOrganizerEventDetailRoute,
  executeUpdateEventDraftRoute,
} from "@/modules/organizer-ops";
import {
  OrganizerEventPrivateDetailSchema,
  type ModalityInput,
} from "@/shared/contracts/organizer-ops";
import { createPgliteDbExecutor, type DbExecutor } from "@/shared/infrastructure/db";
import { withSystemBypassTx } from "@/shared/infrastructure/db/admin-client";

const VALID_TEST_SEED_ENV = {
  APP_ENV: "test",
  DATABASE_URL: "postgresql://oak_app@127.0.0.1:5432/oak_test",
  NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321",
  NEXT_PUBLIC_SUPABASE_ANON_KEY: "synthetic-anon-key-test",
  OAK_ALLOW_DEMO_SEED: "true",
} as const;

const APP_URL = "http://localhost:3000";
const REFERENCE_NOW = new Date("2026-12-28T10:00:00.000Z");

const IDS = {
  org1: "10000000-0000-4000-8000-000000000001",
  org2: "10000000-0000-4000-8000-000000000002",
  athleteA: "20000000-0000-4000-8000-000000000001",
  athleteB: "20000000-0000-4000-8000-000000000002",
  org1Owner: "20000000-0000-4000-8000-000000000003",
  org2Owner: "20000000-0000-4000-8000-000000000004",
  org2Viewer: "20000000-0000-4000-8000-000000000007",
  org1CancelledEvent: "40000000-0000-4000-8000-000000000005",
  org1CompletedEvent: "40000000-0000-4000-8000-000000000006",
  org1DraftEvent: "40000000-0000-4000-8000-000000000004",
  org2DraftEvent: "40000000-0000-4000-8000-000000000010",
  org1ManagerP503: "20000000-0000-4000-8000-000000000503",
  pubEvent: "45030000-0000-4000-8000-000000000001",
  pubModActive: "55030000-0000-4000-8000-000000000001",
  pubModDraftOnly: "55030000-0000-4000-8000-000000000002",
  pubModCancelledTierOnly: "55030000-0000-4000-8000-000000000003",
  pubTierConfirmed: "65030000-0000-4000-8000-000000000001",
  pubTierPending: "65030000-0000-4000-8000-000000000002",
  pubTierDraftOnly: "65030000-0000-4000-8000-000000000003",
  pubTierRefundedOnly: "65030000-0000-4000-8000-000000000004",
  pubTierUnused: "65030000-0000-4000-8000-000000000005",
  org2Mod: "55030000-0000-4000-8000-000000000099",
  org2Tier: "65030000-0000-4000-8000-000000000099",
} as const;

let sharedExecutor: DbExecutor | null = null;

function actorFor(
  userId: string,
  orgEntries: readonly { readonly organizationId: string; readonly orgRole: OrgRole }[],
): AuthenticatedActorContext {
  return buildAuthenticatedActorContext({
    userId,
    platformRole: "ATHLETE",
    mfaVerified: false,
    lastAuthAtUtc: REFERENCE_NOW.toISOString(),
    activeOrganizations: orgEntries.map((entry) => ({
      organizationId: entry.organizationId,
      slug: "synthetic-org",
      displayName: "Synthetic Org",
      orgRole: entry.orgRole,
    })),
    nowUtc: REFERENCE_NOW,
  });
}

function mutReq(
  reqPath: string,
  method: "POST" | "PATCH",
  body: Record<string, unknown>,
  correlationId = "e5030000-0000-4000-8000-000000000001",
): Request {
  return new Request(`${APP_URL}${reqPath}`, {
    method,
    headers: {
      Origin: APP_URL,
      Host: "localhost:3000",
      "Content-Type": "application/json",
      "x-correlation-id": correlationId,
    },
    body: JSON.stringify(body),
  });
}

function overridesFor(actor: AuthenticatedActorContext) {
  const executor = sharedExecutor!;
  return {
    actor,
    organizationRepository: createPgOrganizationRepository(executor),
    organizerEventsRepository: createPgOrganizerEventsRepository(executor),
    rateLimiter: createInMemoryRateLimiter(),
    appUrl: APP_URL,
    appEnv: "test",
    nowUtc: REFERENCE_NOW,
  };
}

beforeAll(async () => {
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

  await seedDeterministicDataset({ executor, rawEnv: VALID_TEST_SEED_ENV });

  await withSystemBypassTx(
    {
      scope: "MIGRATION_OR_SEED",
      correlationId: "e5030000-0000-4000-8000-000000000099",
      reason: "Seed synthetic fixtures for P5-003 modalities/tiers integration tests.",
    },
    async (tx) => {
      await tx.query(
        `INSERT INTO public.users (id, email, platform_role, email_verified_at_utc, mfa_enabled)
         VALUES ($1::uuid, 'org1.manager.p503@oak-demo.invalid', 'ATHLETE', $2::timestamptz, false)`,
        [IDS.org1ManagerP503, REFERENCE_NOW.toISOString()],
      );
      await tx.query(
        `INSERT INTO public.organization_memberships
           (id, organization_id, user_id, org_role, status, accepted_at_utc)
         VALUES
           ('35030000-0000-4000-8000-000000000099'::uuid, $1::uuid, $2::uuid, 'ORG_MANAGER', 'ACTIVE', $3::timestamptz)`,
        [IDS.org1, IDS.org1ManagerP503, REFERENCE_NOW.toISOString()],
      );
      await tx.query(
        `INSERT INTO public.events (
           id, organization_id, slug, title, discipline, status, published_at_utc,
           region, municipality, location_name, starts_at_utc, registration_closes_at_utc,
           timezone, regulation_summary, cancellation_policy_summary, public_contact_email
         ) VALUES (
           $1::uuid, $2::uuid, 'trail-p503-inv10-2027', 'Trail P503 INV-10', 'trail',
           'PUBLISHED', '2026-12-20T00:00:00Z', 'Comunidad de Madrid', 'Navacerrada',
           'La Barranca', '2027-07-01T08:00:00Z', '2027-06-28T21:59:59Z', 'Europe/Madrid',
           'Reglamento P503', 'Cancelación P503', 'p503@oak-demo.invalid'
         )`,
        [IDS.pubEvent, IDS.org1],
      );
      await tx.query(
        `INSERT INTO public.event_private_ops (event_id, organization_id, internal_notes, commercial_notes)
         VALUES ($1::uuid, $2::uuid, 'SECRETO_P503', '')`,
        [IDS.pubEvent, IDS.org1],
      );
      await tx.query(
        `INSERT INTO public.event_modalities (id, event_id, name, distance_meters, elevation_gain_meters, level, time_limit_minutes, capacity_limit, reserved_count)
         VALUES
           ($1::uuid, $4::uuid, 'Trail Activo 20K', 20000, 900, 'AVANZADO', 300, 10, 2),
           ($2::uuid, $4::uuid, 'Trail Solo Draft 10K', 10000, 350, 'INICIACION', 150, 30, 0),
           ($3::uuid, $4::uuid, 'Trail Solo Histórico 15K', 15000, 500, 'MEDIO', 210, 40, 0)`,
        [IDS.pubModActive, IDS.pubModDraftOnly, IDS.pubModCancelledTierOnly, IDS.pubEvent],
      );
      await tx.query(
        `INSERT INTO public.price_tiers (id, event_modality_id, label, amount_cents, management_fee_cents, total_cents, currency, valid_from_utc, valid_until_utc, max_quantity)
         VALUES
           ($1::uuid, $6::uuid, 'Confirmado', 2500, 150, 2650, 'EUR', '2026-12-01T00:00:00Z', '2027-03-01T23:59:59Z', 5),
           ($2::uuid, $6::uuid, 'Pendiente', 3000, 200, 3200, 'EUR', '2027-03-02T00:00:00Z', '2027-06-28T21:59:59Z', 5),
           ($3::uuid, $7::uuid, 'Borrador', 1800, 100, 1900, 'EUR', '2026-12-01T00:00:00Z', '2027-06-28T21:59:59Z', 30),
           ($4::uuid, $8::uuid, 'Histórico', 2200, 100, 2300, 'EUR', '2026-12-01T00:00:00Z', '2027-06-28T21:59:59Z', 40),
           ($5::uuid, $8::uuid, 'Libre', 2800, 100, 2900, 'EUR', '2026-12-01T00:00:00Z', '2027-06-28T21:59:59Z', 40)`,
        [
          IDS.pubTierConfirmed,
          IDS.pubTierPending,
          IDS.pubTierDraftOnly,
          IDS.pubTierRefundedOnly,
          IDS.pubTierUnused,
          IDS.pubModActive,
          IDS.pubModDraftOnly,
          IDS.pubModCancelledTierOnly,
        ],
      );
      await tx.query(
        `INSERT INTO public.registrations (
           id, registration_code, user_id, event_id, event_modality_id, price_tier_id,
           status, unit_amount_cents, fee_cents, total_cents, currency,
           draft_expires_at_utc, reserved_until_utc, confirmed_at_utc
         ) VALUES
           ('75030000-0000-4000-8000-000000000001'::uuid, 'OAK-DEMO-5031-0001', $1::uuid, $3::uuid, $4::uuid, $7::uuid, 'CONFIRMED', 2500, 150, 2650, 'EUR', NULL, NULL, '2026-12-22T10:00:00Z'),
           ('75030000-0000-4000-8000-000000000002'::uuid, 'OAK-DEMO-5032-0002', $2::uuid, $3::uuid, $4::uuid, $8::uuid, 'PENDING_PAYMENT', 3000, 200, 3200, 'EUR', NULL, '2026-12-28T10:15:00Z', NULL),
           ('75030000-0000-4000-8000-000000000003'::uuid, 'OAK-DEMO-5033-0003', $1::uuid, $3::uuid, $5::uuid, $9::uuid, 'DRAFT', 1800, 100, 1900, 'EUR', '2027-01-05T10:00:00Z', NULL, NULL),
           ('75030000-0000-4000-8000-000000000004'::uuid, 'OAK-DEMO-5034-0004', $1::uuid, $3::uuid, $6::uuid, $10::uuid, 'REFUNDED', 2200, 100, 2300, 'EUR', NULL, NULL, NULL)`,
        [
          IDS.athleteA,
          IDS.athleteB,
          IDS.pubEvent,
          IDS.pubModActive,
          IDS.pubModDraftOnly,
          IDS.pubModCancelledTierOnly,
          IDS.pubTierConfirmed,
          IDS.pubTierPending,
          IDS.pubTierDraftOnly,
          IDS.pubTierRefundedOnly,
        ],
      );
      await tx.query(
        `INSERT INTO public.event_modalities (id, event_id, name, distance_meters, elevation_gain_meters, level, time_limit_minutes, capacity_limit, reserved_count)
         VALUES ($1::uuid, $2::uuid, 'Org2 Modalidad Privada', 8000, 100, 'INICIACION', 90, 50, 0)`,
        [IDS.org2Mod, IDS.org2DraftEvent],
      );
      await tx.query(
        `INSERT INTO public.price_tiers (id, event_modality_id, label, amount_cents, management_fee_cents, total_cents, currency, valid_from_utc, valid_until_utc, max_quantity)
         VALUES ($1::uuid, $2::uuid, 'Org2 Tier', 1000, 100, 1100, 'EUR', '2026-12-01T00:00:00Z', '2027-06-28T21:59:59Z', 50)`,
        [IDS.org2Tier, IDS.org2Mod],
      );
    },
    executor,
  );

  sharedExecutor = executor;
});

afterAll(async () => {
  await sharedExecutor?.close();
  sharedExecutor = null;
});

beforeEach(() => {
  resetAuthRateLimiterForTests();
});
describe("P5-003 modalities, capacity & price tiers integration (PGlite FORCE RLS)", () => {
  it("contains zero admin-client or withSystemBypassTx imports across all src/modules/organizer-ops files", () => {
    const files = [
      fs.readFileSync("src/modules/organizer-ops/index.ts", "utf8"),
      fs.readFileSync("src/modules/organizer-ops/domain/organizer-events.ts", "utf8"),
      fs.readFileSync("src/modules/organizer-ops/domain/organizer-ops-errors.ts", "utf8"),
      fs.readFileSync("src/modules/organizer-ops/domain/modalities-sync.ts", "utf8"),
      fs.readFileSync("src/modules/organizer-ops/application/organizer-events-service.ts", "utf8"),
      fs.readFileSync(
        "src/modules/organizer-ops/infrastructure/organizer-events-rate-limiter.ts",
        "utf8",
      ),
      fs.readFileSync(
        "src/modules/organizer-ops/infrastructure/organizer-events-repository.ts",
        "utf8",
      ),
    ];
    for (const content of files) {
      expect(content).not.toContain("admin-client");
      expect(content).not.toContain("withSystemBypassTx");
    }
  });

  it("supports create/add/update/swap/delete on DRAFT and emits zero-PII AuditLog EVENT_CAPACITY_UPDATED", async () => {
    const owner = actorFor(IDS.org1Owner, [{ organizationId: IDS.org1, orgRole: "ORG_OWNER" }]);
    const manager = actorFor(IDS.org1ManagerP503, [
      { organizationId: IDS.org1, orgRole: "ORG_MANAGER" },
    ]);

    const createRes = await executeCreateEventDraftRoute(
      mutReq(`/api/v1/pro/organizations/${IDS.org1}/events`, "POST", {
        slug: "trail-p503-draft-crud-2027",
        title: "Trail P503 Draft CRUD",
        discipline: "trail",
        municipality: "Madrid",
        locationName: "Casa de Campo",
        startsAtUtc: "2027-07-10T08:00:00Z",
        registrationClosesAtUtc: "2027-07-08T21:59:59Z",
        modalities: [
          {
            name: "10K",
            distanceMeters: 10000,
            elevationGainMeters: 200,
            level: "INICIACION",
            timeLimitMinutes: 120,
            capacityLimit: 100,
            priceTiers: [
              {
                label: "Early",
                amountCents: 1500,
                managementFeeCents: 100,
                currency: "EUR",
                validFromUtc: "2026-12-01T00:00:00Z",
                validUntilUtc: "2027-02-01T23:59:59Z",
                maxQuantity: 40,
              },
              {
                label: "General",
                amountCents: 2000,
                managementFeeCents: 100,
                currency: "EUR",
                validFromUtc: "2027-02-02T00:00:00Z",
                validUntilUtc: "2027-07-08T21:59:59Z",
                maxQuantity: 100,
              },
            ],
          },
          {
            name: "20K",
            distanceMeters: 20000,
            elevationGainMeters: 600,
            level: "MEDIO",
            timeLimitMinutes: 240,
            capacityLimit: 80,
            priceTiers: [
              {
                label: "Única",
                amountCents: 2500,
                managementFeeCents: 150,
                currency: "EUR",
                validFromUtc: "2026-12-01T00:00:00Z",
                validUntilUtc: "2027-07-08T21:59:59Z",
                maxQuantity: 80,
              },
            ],
          },
        ],
      }),
      IDS.org1,
      overridesFor(owner),
    );
    expect(createRes.status).toBe(201);
    const created = OrganizerEventPrivateDetailSchema.parse(createRes.body);
    const mod10 = created.modalities.find((m) => m.name === "10K")!;
    const mod20 = created.modalities.find((m) => m.name === "20K")!;
    const tierEarly = mod10.priceTiers.find((t) => t.label === "Early")!;
    const tierGeneral = mod10.priceTiers.find((t) => t.label === "General")!;
    const tier20 = mod20.priceTiers[0]!;

    // Swap modality names (10K <-> 20K), swap tier labels (Early <-> General), update price on 0-reg tier, add new tier & new modality
    const corrSwap = "e5031000-0000-4000-8000-000000000001";
    const swapRes = await executeUpdateEventDraftRoute(
      mutReq(
        `/api/v1/pro/events/${created.id}`,
        "PATCH",
        {
          title: "Trail P503 Draft Renovado",
          modalities: [
            {
              id: mod10.id,
              name: "20K",
              distanceMeters: 10000,
              elevationGainMeters: 200,
              level: "INICIACION",
              timeLimitMinutes: 120,
              capacityLimit: 120,
              priceTiers: [
                {
                  id: tierEarly.id,
                  label: "General",
                  amountCents: 1600,
                  managementFeeCents: 100,
                  currency: "EUR",
                  validFromUtc: "2026-12-01T00:00:00Z",
                  validUntilUtc: "2027-02-01T23:59:59Z",
                  maxQuantity: 50,
                },
                {
                  id: tierGeneral.id,
                  label: "Early",
                  amountCents: 2100,
                  managementFeeCents: 100,
                  currency: "EUR",
                  validFromUtc: "2027-02-02T00:00:00Z",
                  validUntilUtc: "2027-07-08T21:59:59Z",
                  maxQuantity: 120,
                },
                {
                  label: "Última hora",
                  amountCents: 2800,
                  managementFeeCents: 150,
                  currency: "EUR",
                  validFromUtc: "2027-06-01T00:00:00Z",
                  validUntilUtc: "2027-07-08T21:59:59Z",
                  maxQuantity: 120,
                },
              ],
            },
            {
              id: mod20.id,
              name: "10K",
              distanceMeters: 20000,
              elevationGainMeters: 600,
              level: "MEDIO",
              timeLimitMinutes: 240,
              capacityLimit: 90,
              priceTiers: [
                {
                  id: tier20.id,
                  label: "Única",
                  amountCents: 2500,
                  managementFeeCents: 150,
                  currency: "EUR",
                  validFromUtc: "2026-12-01T00:00:00Z",
                  validUntilUtc: "2027-07-08T21:59:59Z",
                  maxQuantity: 90,
                },
              ],
            },
            {
              name: "Vertical 5K",
              distanceMeters: 5000,
              elevationGainMeters: 800,
              level: "AVANZADO",
              timeLimitMinutes: 90,
              capacityLimit: 50,
              priceTiers: [
                {
                  label: "Única",
                  amountCents: 1800,
                  managementFeeCents: 100,
                  currency: "EUR",
                  validFromUtc: "2026-12-01T00:00:00Z",
                  validUntilUtc: "2027-07-08T21:59:59Z",
                  maxQuantity: 50,
                },
              ],
            },
          ],
        },
        corrSwap,
      ),
      created.id,
      overridesFor(manager),
    );
    expect(swapRes.status).toBe(200);
    const swapped = OrganizerEventPrivateDetailSchema.parse(swapRes.body);
    expect(swapped.title).toBe("Trail P503 Draft Renovado");
    expect(swapped.modalities).toHaveLength(3);
    expect(swapped.modalities.find((m) => m.id === mod10.id)?.name).toBe("20K");
    expect(swapped.modalities.find((m) => m.id === mod10.id)?.priceTiers).toHaveLength(3);
    expect(swapped.modalities.find((m) => m.id === mod20.id)?.name).toBe("10K");

    const auditRows = await withSystemBypassTx(
      {
        scope: "ADMIN_SUPPORT",
        correlationId: corrSwap,
        reason: "Verify EVENT_UPDATED and EVENT_CAPACITY_UPDATED rows for P5-003.",
      },
      (tx) =>
        tx.query<{ readonly action: string; readonly metadata_safe: Record<string, unknown> }>(
          `SELECT action, metadata_safe
             FROM public.audit_logs
            WHERE resource_id = $1::uuid
              AND correlation_id = $2::uuid
            ORDER BY action ASC`,
          [created.id, corrSwap],
        ),
      sharedExecutor!,
    );
    expect(auditRows.rows.map((r) => r.action)).toEqual([
      "EVENT_CAPACITY_UPDATED",
      "EVENT_UPDATED",
    ]);
    const capAudit = auditRows.rows[0]!.metadata_safe;
    expect(capAudit.totalCapacityBefore).toBe(180);
    expect(capAudit.totalCapacityAfter).toBe(260);
    expect(capAudit.createdModalityCount).toBe(1);
    expect(capAudit.updatedModalityCount).toBe(2);
    expect(capAudit.deletedModalityCount).toBe(0);
    expect(capAudit.createdPriceTierCount).toBe(2);
    expect(capAudit.updatedPriceTierCount).toBe(3);
    expect(capAudit.deletedPriceTierCount).toBe(0);
    expect(JSON.stringify(capAudit)).not.toContain("oak-demo.invalid");
    expect(JSON.stringify(capAudit)).not.toContain("Trail P503 Draft Renovado");

    // Delete Vertical 5K and recreate a modality reusing the exact same name in one PATCH
    const vertical = swapped.modalities.find((m) => m.name === "Vertical 5K")!;
    const corrReplace = "e5031000-0000-4000-8000-000000000002";
    const replaceRes = await executeUpdateEventDraftRoute(
      mutReq(
        `/api/v1/pro/events/${created.id}`,
        "PATCH",
        {
          modalities: [
            {
              id: mod10.id,
              name: "20K",
              distanceMeters: 10000,
              elevationGainMeters: 200,
              level: "INICIACION",
              timeLimitMinutes: 120,
              capacityLimit: 120,
              priceTiers: [
                {
                  id: tierEarly.id,
                  label: "General",
                  amountCents: 1600,
                  managementFeeCents: 100,
                  currency: "EUR",
                  validFromUtc: "2026-12-01T00:00:00Z",
                  validUntilUtc: "2027-02-01T23:59:59Z",
                  maxQuantity: 50,
                },
              ],
            },
            {
              name: "Vertical 5K",
              distanceMeters: 5200,
              elevationGainMeters: 850,
              level: "AVANZADO",
              timeLimitMinutes: 95,
              capacityLimit: 60,
              priceTiers: [
                {
                  label: "Única",
                  amountCents: 1900,
                  managementFeeCents: 100,
                  currency: "EUR",
                  validFromUtc: "2026-12-01T00:00:00Z",
                  validUntilUtc: "2027-07-08T21:59:59Z",
                  maxQuantity: 60,
                },
              ],
            },
          ],
        },
        corrReplace,
      ),
      created.id,
      overridesFor(owner),
    );
    expect(replaceRes.status).toBe(200);
    const replaced = OrganizerEventPrivateDetailSchema.parse(replaceRes.body);
    expect(replaced.modalities).toHaveLength(2);
    expect(replaced.modalities.find((m) => m.name === "Vertical 5K")?.id).not.toBe(vertical.id);
    const replaceAudit = await withSystemBypassTx(
      {
        scope: "ADMIN_SUPPORT",
        correlationId: corrReplace,
        reason: "Verify modalities-only EVENT_CAPACITY_UPDATED count after delete/recreate.",
      },
      (tx) =>
        tx.query<{ readonly action: string; readonly metadata_safe: Record<string, unknown> }>(
          `SELECT action, metadata_safe
             FROM public.audit_logs
            WHERE resource_id = $1::uuid
              AND correlation_id = $2::uuid`,
          [created.id, corrReplace],
        ),
      sharedExecutor!,
    );
    expect(replaceAudit.rows).toHaveLength(1);
    expect(replaceAudit.rows[0]?.action).toBe("EVENT_CAPACITY_UPDATED");
    expect(replaceAudit.rows[0]?.metadata_safe.deletedModalityCount).toBe(2);
    expect(replaceAudit.rows[0]?.metadata_safe.deletedPriceTierCount).toBe(4);
  });

  it("enforces INV-10 / AC-J06-05 / NT-16 on PUBLISHED event with CONFIRMED, PENDING_PAYMENT, DRAFT, and REFUNDED registrations", async () => {
    const owner = actorFor(IDS.org1Owner, [{ organizationId: IDS.org1, orgRole: "ORG_OWNER" }]);
    const baseMods = (): ModalityInput[] => [
      {
        id: IDS.pubModActive,
        name: "Trail Activo 20K",
        distanceMeters: 20000,
        elevationGainMeters: 900,
        level: "AVANZADO",
        timeLimitMinutes: 300,
        capacityLimit: 10,
        priceTiers: [
          {
            id: IDS.pubTierConfirmed,
            label: "Confirmado",
            amountCents: 2500,
            managementFeeCents: 150,
            currency: "EUR",
            validFromUtc: "2026-12-01T00:00:00Z",
            validUntilUtc: "2027-03-01T23:59:59Z",
            maxQuantity: 5,
          },
          {
            id: IDS.pubTierPending,
            label: "Pendiente",
            amountCents: 3000,
            managementFeeCents: 200,
            currency: "EUR",
            validFromUtc: "2027-03-02T00:00:00Z",
            validUntilUtc: "2027-06-28T21:59:59Z",
            maxQuantity: 5,
          },
        ],
      },
      {
        id: IDS.pubModDraftOnly,
        name: "Trail Solo Draft 10K",
        distanceMeters: 10000,
        elevationGainMeters: 350,
        level: "INICIACION",
        timeLimitMinutes: 150,
        capacityLimit: 30,
        priceTiers: [
          {
            id: IDS.pubTierDraftOnly,
            label: "Borrador",
            amountCents: 1800,
            managementFeeCents: 100,
            currency: "EUR",
            validFromUtc: "2026-12-01T00:00:00Z",
            validUntilUtc: "2027-06-28T21:59:59Z",
            maxQuantity: 30,
          },
        ],
      },
      {
        id: IDS.pubModCancelledTierOnly,
        name: "Trail Solo Histórico 15K",
        distanceMeters: 15000,
        elevationGainMeters: 500,
        level: "MEDIO",
        timeLimitMinutes: 210,
        capacityLimit: 40,
        priceTiers: [
          {
            id: IDS.pubTierRefundedOnly,
            label: "Histórico",
            amountCents: 2200,
            managementFeeCents: 100,
            currency: "EUR",
            validFromUtc: "2026-12-01T00:00:00Z",
            validUntilUtc: "2027-06-28T21:59:59Z",
            maxQuantity: 40,
          },
          {
            id: IDS.pubTierUnused,
            label: "Libre",
            amountCents: 2800,
            managementFeeCents: 100,
            currency: "EUR",
            validFromUtc: "2026-12-01T00:00:00Z",
            validUntilUtc: "2027-06-28T21:59:59Z",
            maxQuantity: 40,
          },
        ],
      },
    ];

    // 1) capacityLimit < reserved_count (1 < 2) -> 409
    const lowerCap = baseMods();
    lowerCap[0]!.capacityLimit = 1;
    lowerCap[0]!.priceTiers[0]!.maxQuantity = 1;
    lowerCap[0]!.priceTiers[1]!.maxQuantity = 1;
    const lowerCapRes = await executeUpdateEventDraftRoute(
      mutReq(`/api/v1/pro/events/${IDS.pubEvent}`, "PATCH", { modalities: lowerCap }),
      IDS.pubEvent,
      overridesFor(owner),
    );
    expect(lowerCapRes.status).toBe(409);
    expect((lowerCapRes.body as { code: string }).code).toBe(
      "EVENT_EDIT_INCOMPATIBLE_WITH_REGISTRATIONS",
    );

    // 2) maxQuantity < activeCount(CONFIRMED) -> 409 (using 2 active? Insert second confirmed on tierConfirmed)
    await withSystemBypassTx(
      {
        scope: "MIGRATION_OR_SEED",
        correlationId: "e5032000-0000-4000-8000-000000000001",
        reason: "Add second confirmed registration to test maxQuantity < activeCount.",
      },
      async (tx) => {
        await tx.query(
          `INSERT INTO public.users (id, email, platform_role, email_verified_at_utc, mfa_enabled)
           VALUES ('25030000-0000-4000-8000-000000000001'::uuid, 'athlete3.p503@oak-demo.invalid', 'ATHLETE', $1::timestamptz, false)`,
          [REFERENCE_NOW.toISOString()],
        );
        await tx.query(
          `INSERT INTO public.registrations (
             id, registration_code, user_id, event_id, event_modality_id, price_tier_id,
             status, unit_amount_cents, fee_cents, total_cents, currency, confirmed_at_utc
           ) VALUES (
             '75030000-0000-4000-8000-000000000005'::uuid, 'OAK-DEMO-5035-0005',
             '25030000-0000-4000-8000-000000000001'::uuid, $1::uuid, $2::uuid, $3::uuid,
             'CONFIRMED', 2500, 150, 2650, 'EUR', '2026-12-23T10:00:00Z'
           )`,
          [IDS.pubEvent, IDS.pubModActive, IDS.pubTierConfirmed],
        );
        await tx.query(
          `UPDATE public.event_modalities SET reserved_count = 3 WHERE id = $1::uuid`,
          [IDS.pubModActive],
        );
      },
      sharedExecutor!,
    );

    const lowerMaxQty = baseMods();
    lowerMaxQty[0]!.priceTiers[0]!.maxQuantity = 1; // active count on pubTierConfirmed is 2
    const lowerMaxQtyRes = await executeUpdateEventDraftRoute(
      mutReq(`/api/v1/pro/events/${IDS.pubEvent}`, "PATCH", { modalities: lowerMaxQty }),
      IDS.pubEvent,
      overridesFor(owner),
    );
    expect(lowerMaxQtyRes.status).toBe(409);
    expect((lowerMaxQtyRes.body as { code: string }).code).toBe(
      "EVENT_EDIT_INCOMPATIBLE_WITH_REGISTRATIONS",
    );

    // 3) Mutating amountCents with CONFIRMED registration -> 409
    const mutateConfirmed = baseMods();
    mutateConfirmed[0]!.priceTiers[0]!.amountCents = 2900;
    const mutateConfirmedRes = await executeUpdateEventDraftRoute(
      mutReq(`/api/v1/pro/events/${IDS.pubEvent}`, "PATCH", { modalities: mutateConfirmed }),
      IDS.pubEvent,
      overridesFor(owner),
    );
    expect(mutateConfirmedRes.status).toBe(409);
    expect((mutateConfirmedRes.body as { code: string }).code).toBe(
      "EVENT_EDIT_INCOMPATIBLE_WITH_REGISTRATIONS",
    );

    // 4) Mutating managementFeeCents with PENDING_PAYMENT registration -> 409
    const mutatePending = baseMods();
    mutatePending[0]!.priceTiers[1]!.managementFeeCents = 300;
    const mutatePendingRes = await executeUpdateEventDraftRoute(
      mutReq(`/api/v1/pro/events/${IDS.pubEvent}`, "PATCH", { modalities: mutatePending }),
      IDS.pubEvent,
      overridesFor(owner),
    );
    expect(mutatePendingRes.status).toBe(409);

    // 5) Deleting active modality -> 409
    const dropActiveMod = baseMods().slice(1);
    const dropActiveModRes = await executeUpdateEventDraftRoute(
      mutReq(`/api/v1/pro/events/${IDS.pubEvent}`, "PATCH", { modalities: dropActiveMod }),
      IDS.pubEvent,
      overridesFor(owner),
    );
    expect(dropActiveModRes.status).toBe(409);

    // 6) Deleting tier with PENDING_PAYMENT -> 409
    const dropPendingTier = baseMods();
    dropPendingTier[0]!.priceTiers = [dropPendingTier[0]!.priceTiers[0]!];
    const dropPendingTierRes = await executeUpdateEventDraftRoute(
      mutReq(`/api/v1/pro/events/${IDS.pubEvent}`, "PATCH", { modalities: dropPendingTier }),
      IDS.pubEvent,
      overridesFor(owner),
    );
    expect(dropPendingTierRes.status).toBe(409);

    // 7) FK 23503: deleting modality with reserved_count=0 and DRAFT registration -> 409 clean & rolled back
    const dropDraftMod = baseMods().filter((m) => m.id !== IDS.pubModDraftOnly);
    const dropDraftModRes = await executeUpdateEventDraftRoute(
      mutReq(`/api/v1/pro/events/${IDS.pubEvent}`, "PATCH", { modalities: dropDraftMod }),
      IDS.pubEvent,
      overridesFor(owner),
    );
    expect(dropDraftModRes.status).toBe(409);
    expect((dropDraftModRes.body as { code: string }).code).toBe(
      "EVENT_EDIT_INCOMPATIBLE_WITH_REGISTRATIONS",
    );
    expect(JSON.stringify(dropDraftModRes.body)).not.toMatch(
      /foreign key|23503|23001|restrict|registrations_/i,
    );

    // 8) FK 23503: deleting REFUNDED-only tier (and simultaneously dropping unused tier) -> 409 and full rollback (unused tier still exists!)
    const dropRefundedTier = baseMods();
    dropRefundedTier[2]!.priceTiers = [
      {
        label: "Nuevo",
        amountCents: 3000,
        managementFeeCents: 100,
        currency: "EUR",
        validFromUtc: "2027-01-01T00:00:00Z",
        validUntilUtc: "2027-06-28T21:59:59Z",
        maxQuantity: 40,
      },
    ];
    const dropRefundedTierRes = await executeUpdateEventDraftRoute(
      mutReq(`/api/v1/pro/events/${IDS.pubEvent}`, "PATCH", { modalities: dropRefundedTier }),
      IDS.pubEvent,
      overridesFor(owner),
    );
    expect(dropRefundedTierRes.status).toBe(409);
    expect((dropRefundedTierRes.body as { code: string }).code).toBe(
      "EVENT_EDIT_INCOMPATIBLE_WITH_REGISTRATIONS",
    );
    const afterRollback = await executeGetOrganizerEventDetailRoute(
      new Request(`${APP_URL}/api/v1/pro/events/${IDS.pubEvent}`),
      IDS.pubEvent,
      overridesFor(owner),
    );
    const afterDetail = OrganizerEventPrivateDetailSchema.parse(afterRollback.body);
    expect(
      afterDetail.modalities
        .find((m) => m.id === IDS.pubModCancelledTierOnly)
        ?.priceTiers.map((t) => t.id),
    ).toContain(IDS.pubTierUnused);

    // 9) Safe increase of capacity + adding a new future tier + deleting unused tier -> 200
    const safeUpdate = baseMods();
    safeUpdate[0]!.capacityLimit = 25;
    safeUpdate[0]!.priceTiers.push({
      label: "Tardío",
      amountCents: 3500,
      managementFeeCents: 200,
      currency: "EUR",
      validFromUtc: "2027-06-01T00:00:00Z",
      validUntilUtc: "2027-06-28T21:59:59Z",
      maxQuantity: 25,
    });
    safeUpdate[2]!.priceTiers = [safeUpdate[2]!.priceTiers[0]!];
    const safeRes = await executeUpdateEventDraftRoute(
      mutReq(
        `/api/v1/pro/events/${IDS.pubEvent}`,
        "PATCH",
        { modalities: safeUpdate },
        "e5033000-0000-4000-8000-000000000001",
      ),
      IDS.pubEvent,
      overridesFor(owner),
    );
    expect(safeRes.status).toBe(200);
    const safeDetail = OrganizerEventPrivateDetailSchema.parse(safeRes.body);
    const activeMod = safeDetail.modalities.find((m) => m.id === IDS.pubModActive)!;
    expect(activeMod.capacityLimit).toBe(25);
    expect(activeMod.reservedCount).toBe(3);
    expect(activeMod.remainingSpots).toBe(22);
    expect(activeMod.priceTiers).toHaveLength(3);
    expect(
      safeDetail.modalities.find((m) => m.id === IDS.pubModCancelledTierOnly)?.priceTiers,
    ).toHaveLength(1);
  });

  it("blocks anti-IDOR foreign IDs, terminal states, ORG_VIEWER, cross-tenant, status mutation, and Zod duplicates", async () => {
    const owner = actorFor(IDS.org1Owner, [{ organizationId: IDS.org1, orgRole: "ORG_OWNER" }]);
    const viewer = actorFor(IDS.org2Viewer, [{ organizationId: IDS.org2, orgRole: "ORG_VIEWER" }]);
    const org2Owner = actorFor(IDS.org2Owner, [{ organizationId: IDS.org2, orgRole: "ORG_OWNER" }]);

    // Foreign modality.id from org2 -> 404
    const foreignModRes = await executeUpdateEventDraftRoute(
      mutReq(`/api/v1/pro/events/${IDS.pubEvent}`, "PATCH", {
        modalities: [
          {
            id: IDS.org2Mod,
            name: "Robada",
            distanceMeters: 8000,
            elevationGainMeters: 100,
            level: "INICIACION",
            timeLimitMinutes: 90,
            capacityLimit: 50,
            priceTiers: [
              {
                id: IDS.org2Tier,
                label: "Org2 Tier",
                amountCents: 1000,
                managementFeeCents: 100,
                currency: "EUR",
                validFromUtc: "2026-12-01T00:00:00Z",
                validUntilUtc: "2027-06-28T21:59:59Z",
                maxQuantity: 50,
              },
            ],
          },
        ],
      }),
      IDS.pubEvent,
      overridesFor(owner),
    );
    expect(foreignModRes.status).toBe(404);

    // Foreign priceTier.id inside valid org1 modality -> 404
    const foreignTierRes = await executeUpdateEventDraftRoute(
      mutReq(`/api/v1/pro/events/${IDS.pubEvent}`, "PATCH", {
        modalities: [
          {
            id: IDS.pubModActive,
            name: "Trail Activo 20K",
            distanceMeters: 20000,
            elevationGainMeters: 900,
            level: "AVANZADO",
            timeLimitMinutes: 300,
            capacityLimit: 25,
            priceTiers: [
              {
                id: IDS.org2Tier,
                label: "Robada",
                amountCents: 1000,
                managementFeeCents: 100,
                currency: "EUR",
                validFromUtc: "2026-12-01T00:00:00Z",
                validUntilUtc: "2027-06-28T21:59:59Z",
                maxQuantity: 25,
              },
            ],
          },
        ],
      }),
      IDS.pubEvent,
      overridesFor(owner),
    );
    expect(foreignTierRes.status).toBe(404);

    // Cross-modality tier within same event -> 404
    const crossModTierRes = await executeUpdateEventDraftRoute(
      mutReq(`/api/v1/pro/events/${IDS.pubEvent}`, "PATCH", {
        modalities: [
          {
            id: IDS.pubModActive,
            name: "Trail Activo 20K",
            distanceMeters: 20000,
            elevationGainMeters: 900,
            level: "AVANZADO",
            timeLimitMinutes: 300,
            capacityLimit: 25,
            priceTiers: [
              {
                id: IDS.pubTierDraftOnly,
                label: "Cruzada",
                amountCents: 1800,
                managementFeeCents: 100,
                currency: "EUR",
                validFromUtc: "2026-12-01T00:00:00Z",
                validUntilUtc: "2027-06-28T21:59:59Z",
                maxQuantity: 25,
              },
            ],
          },
        ],
      }),
      IDS.pubEvent,
      overridesFor(owner),
    );
    expect(crossModTierRes.status).toBe(404);

    // Terminal events reject modalities PATCH with 409
    const sampleMod = {
      name: "10K",
      distanceMeters: 10000,
      elevationGainMeters: 100,
      level: "INICIACION",
      timeLimitMinutes: 120,
      capacityLimit: 50,
      priceTiers: [
        {
          label: "General",
          amountCents: 1500,
          managementFeeCents: 100,
          currency: "EUR",
          validFromUtc: "2026-12-01T00:00:00Z",
          validUntilUtc: "2027-05-01T00:00:00Z",
          maxQuantity: 50,
        },
      ],
    };
    expect(
      (
        await executeUpdateEventDraftRoute(
          mutReq(`/api/v1/pro/events/${IDS.org1CancelledEvent}`, "PATCH", {
            modalities: [sampleMod],
          }),
          IDS.org1CancelledEvent,
          overridesFor(owner),
        )
      ).status,
    ).toBe(409);
    expect(
      (
        await executeUpdateEventDraftRoute(
          mutReq(`/api/v1/pro/events/${IDS.org1CompletedEvent}`, "PATCH", {
            modalities: [sampleMod],
          }),
          IDS.org1CompletedEvent,
          overridesFor(owner),
        )
      ).status,
    ).toBe(409);

    // ORG_VIEWER -> 403, cross-tenant DRAFT -> 404, cross-tenant PUBLISHED -> 403
    expect(
      (
        await executeUpdateEventDraftRoute(
          mutReq(`/api/v1/pro/events/${IDS.org2DraftEvent}`, "PATCH", { modalities: [sampleMod] }),
          IDS.org2DraftEvent,
          overridesFor(viewer),
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await executeUpdateEventDraftRoute(
          mutReq(`/api/v1/pro/events/${IDS.org1DraftEvent}`, "PATCH", { modalities: [sampleMod] }),
          IDS.org1DraftEvent,
          overridesFor(org2Owner),
        )
      ).status,
    ).toBe(404);
    expect(
      (
        await executeUpdateEventDraftRoute(
          mutReq(`/api/v1/pro/events/${IDS.pubEvent}`, "PATCH", { modalities: [sampleMod] }),
          IDS.pubEvent,
          overridesFor(org2Owner),
        )
      ).status,
    ).toBe(403);

    // status + modalities -> 422 EVENT_STATUS_MUTATION_REQUIRES_TRANSITION_COMMAND
    const statusAndMod = await executeUpdateEventDraftRoute(
      mutReq(`/api/v1/pro/events/${IDS.pubEvent}`, "PATCH", {
        status: "DRAFT",
        modalities: [sampleMod],
      }),
      IDS.pubEvent,
      overridesFor(owner),
    );
    expect(statusAndMod.status).toBe(422);
    expect((statusAndMod.body as { code: string }).code).toBe(
      "EVENT_STATUS_MUTATION_REQUIRES_TRANSITION_COMMAND",
    );

    // Duplicate case-insensitive name -> 422
    const dupRes = await executeUpdateEventDraftRoute(
      mutReq(`/api/v1/pro/events/${IDS.pubEvent}`, "PATCH", {
        modalities: [sampleMod, { ...sampleMod, name: "  10k  " }],
      }),
      IDS.pubEvent,
      overridesFor(owner),
    );
    expect(dupRes.status).toBe(422);

    // Verify org2 modality was untouched
    const org2Check = await withSystemBypassTx(
      {
        scope: "ADMIN_SUPPORT",
        correlationId: "e5034000-0000-4000-8000-000000000001",
        reason: "Confirm org2 modality remained intact after IDOR attempts.",
      },
      (tx) =>
        tx.query<{ readonly name: string }>(
          `SELECT name FROM public.event_modalities WHERE id = $1::uuid`,
          [IDS.org2Mod],
        ),
      sharedExecutor!,
    );
    expect(org2Check.rows[0]?.name).toBe("Org2 Modalidad Privada");
  });
});
