import fs from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { seedDeterministicDataset } from "../../scripts/db/seed";
import { listMigrationFiles } from "../../scripts/db/with-ephemeral-pg";
import {
  buildAuthenticatedActorContext,
  createAnonymousActorContext,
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
  executeGetOrganizerEventPreviewRoute,
  executeListOrganizationEventsRoute,
  executeUpdateEventDraftRoute,
} from "@/modules/organizer-ops";
import {
  OrganizerEventListResponseSchema,
  OrganizerEventPreviewSchema,
  OrganizerEventPrivateDetailSchema,
} from "@/shared/contracts/organizer-ops";
import {
  createPgliteDbExecutor,
  withRlsContext,
  type DbExecutor,
} from "@/shared/infrastructure/db";
import { withSystemBypassTx } from "@/shared/infrastructure/db/admin-client";

const VALID_TEST_SEED_ENV = {
  APP_ENV: "test",
  DATABASE_URL: "postgresql://oak_app@127.0.0.1:5432/oak_test",
  NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321",
  NEXT_PUBLIC_SUPABASE_ANON_KEY: "synthetic-anon-key-test",
  OAK_ALLOW_DEMO_SEED: "true",
} as const;

const APP_URL = "http://localhost:3000";
const REFERENCE_NOW = new Date("2026-12-27T12:00:00.000Z");

const IDS = {
  org1: "10000000-0000-4000-8000-000000000001",
  org2: "10000000-0000-4000-8000-000000000002",
  athleteA: "20000000-0000-4000-8000-000000000001",
  org1Owner: "20000000-0000-4000-8000-000000000003",
  org2Owner: "20000000-0000-4000-8000-000000000004",
  org1Invited: "20000000-0000-4000-8000-000000000005",
  org1Revoked: "20000000-0000-4000-8000-000000000006",
  org2Viewer: "20000000-0000-4000-8000-000000000007",
  adminMfa: "20000000-0000-4000-8000-000000000008",
  org1ManagerSynthetic: "20000000-0000-4000-8000-000000000099",
  org1PublishedEvent: "40000000-0000-4000-8000-000000000001",
  org1DraftEvent: "40000000-0000-4000-8000-000000000004",
  org1CancelledEvent: "40000000-0000-4000-8000-000000000005",
  org1CompletedEvent: "40000000-0000-4000-8000-000000000006",
  org2DraftEvent: "40000000-0000-4000-8000-000000000010",
  missingEvent: "49999999-9999-4999-8999-999999999999",
} as const;

let sharedExecutor: DbExecutor | null = null;

function actorFor(
  userId: string,
  orgEntries: readonly { readonly organizationId: string; readonly orgRole: OrgRole }[] = [],
  platformRole: "ATHLETE" | "ADMIN" = "ATHLETE",
): AuthenticatedActorContext {
  return buildAuthenticatedActorContext({
    userId,
    platformRole,
    mfaVerified: platformRole === "ADMIN",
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

function getReq(reqPath: string, correlationId = "d0000000-0000-4000-8000-000000000001"): Request {
  return new Request(`${APP_URL}${reqPath}`, {
    method: "GET",
    headers: { "x-correlation-id": correlationId },
  });
}

function mutReq(
  reqPath: string,
  method: "POST" | "PATCH",
  body: Record<string, unknown>,
  correlationId = "d0000000-0000-4000-8000-000000000002",
  origin = APP_URL,
): Request {
  return new Request(`${APP_URL}${reqPath}`, {
    method,
    headers: {
      Origin: origin,
      Host: "localhost:3000",
      "Content-Type": "application/json",
      "x-correlation-id": correlationId,
    },
    body: JSON.stringify(body),
  });
}

function overridesFor(
  actor: AuthenticatedActorContext | ReturnType<typeof createAnonymousActorContext>,
) {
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

function makeDraftBody(overrides?: Record<string, unknown>): Record<string, unknown> {
  return {
    slug: "trail-escudo-prueba-2027",
    title: "Trail Escudo de Prueba 2027",
    discipline: "trail",
    municipality: "san lorenzo de el escorial",
    locationName: "Área recreativa de Abantos",
    startsAtUtc: "2027-06-15T07:30:00Z",
    registrationClosesAtUtc: "2027-06-12T21:59:59Z",
    regulationSummary: "Reglamento sintético de prueba.",
    cancellationPolicySummary: "Devolución sintética hasta 14 días antes.",
    modalities: [
      {
        name: "Trail Corto 12K",
        distanceMeters: 12000,
        elevationGainMeters: 450,
        level: "INICIACION",
        timeLimitMinutes: 150,
        capacityLimit: 120,
        priceTiers: [
          {
            label: "General",
            amountCents: 1800,
            managementFeeCents: 120,
            currency: "EUR",
            validFromUtc: "2026-12-01T00:00:00Z",
            validUntilUtc: "2027-06-12T21:59:59Z",
            maxQuantity: 120,
          },
        ],
      },
    ],
    privateOps: {
      internalNotes: "NOTA_PRIVADA_SUPER_SECRETA_ORG1",
      privateOpsContactEmail: "privado-ops-org1@oak-demo.invalid",
      privateOpsPhone: "+34600111222",
      commercialNotes: "ACUERDO_COMERCIAL_PRIVADO_ORG1",
    },
    ...overrides,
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
      correlationId: "d0000000-0000-4000-8000-000000000099",
      reason: "Seed synthetic active ORG_MANAGER for P5-002 integration test.",
    },
    async (tx) => {
      await tx.query(
        `INSERT INTO public.users (id, email, platform_role, email_verified_at_utc, mfa_enabled)
         VALUES ($1::uuid, 'org1.manager.p502@oak-demo.invalid', 'ATHLETE', $2::timestamptz, false)`,
        [IDS.org1ManagerSynthetic, REFERENCE_NOW.toISOString()],
      );
      await tx.query(
        `INSERT INTO public.organization_memberships
           (id, organization_id, user_id, org_role, status, accepted_at_utc)
         VALUES
           ('30000000-0000-4000-8000-000000000099'::uuid, $1::uuid, $2::uuid, 'ORG_MANAGER', 'ACTIVE', $3::timestamptz)`,
        [IDS.org1, IDS.org1ManagerSynthetic, REFERENCE_NOW.toISOString()],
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

describe("organizer-ops event drafts integration (PGlite FORCE RLS)", () => {
  it("contains zero admin-client or withSystemBypassTx imports in src/modules/organizer-ops", () => {
    const files = [
      fs.readFileSync("src/modules/organizer-ops/index.ts", "utf8"),
      fs.readFileSync("src/modules/organizer-ops/domain/organizer-events.ts", "utf8"),
      fs.readFileSync("src/modules/organizer-ops/domain/organizer-ops-errors.ts", "utf8"),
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

  it("executes ORG_OWNER list, create (fallback & explicit email), detail, patch, preview, and audit logs", async () => {
    const owner = actorFor(IDS.org1Owner, [{ organizationId: IDS.org1, orgRole: "ORG_OWNER" }]);
    const listAll = await executeListOrganizationEventsRoute(
      getReq(`/api/v1/pro/organizations/${IDS.org1}/events`),
      IDS.org1,
      overridesFor(owner),
    );
    expect(listAll.status).toBe(200);
    const parsedList = OrganizerEventListResponseSchema.parse(listAll.body);
    expect(parsedList.totalItems).toBe(6);
    expect(parsedList.items.every((item) => item.timezone === "Europe/Madrid")).toBe(true);

    const listDrafts = await executeListOrganizationEventsRoute(
      getReq(`/api/v1/pro/organizations/${IDS.org1}/events?estado=DRAFT&pageSize=10`),
      IDS.org1,
      overridesFor(owner),
    );
    expect(listDrafts.status).toBe(200);
    const parsedDrafts = OrganizerEventListResponseSchema.parse(listDrafts.body);
    expect(parsedDrafts.items.every((item) => item.status === "DRAFT")).toBe(true);

    const badPageSize = await executeListOrganizationEventsRoute(
      getReq(`/api/v1/pro/organizations/${IDS.org1}/events?pageSize=51`),
      IDS.org1,
      overridesFor(owner),
    );
    expect(badPageSize.status).toBe(422);

    const corrCreate = "d1000000-0000-4000-8000-000000000001";
    const createdRes = await executeCreateEventDraftRoute(
      mutReq(
        `/api/v1/pro/organizations/${IDS.org1}/events`,
        "POST",
        makeDraftBody({
          slug: "trail-fallback-email-2027",
          regulationSummary: "",
          cancellationPolicySummary: "",
        }),
        corrCreate,
      ),
      IDS.org1,
      overridesFor(owner),
    );
    expect(createdRes.status).toBe(201);
    const created = OrganizerEventPrivateDetailSchema.parse(createdRes.body);
    expect(Object.keys(created)).toHaveLength(19);
    expect(created.status).toBe("DRAFT");
    expect(created.region).toBe("Comunidad de Madrid");
    expect(created.timezone).toBe("Europe/Madrid");
    expect(created.municipality).toBe("San Lorenzo de El Escorial");
    expect(created.publicContactEmail).toBe("contacto-lozoya@oak-demo.invalid");
    expect(created.modalities[0]?.priceTiers[0]?.totalCents).toBe(1920);
    expect(created.modalities[0]?.reservedCount).toBe(0);
    expect(created.publishChecklist.isReadyToPublish).toBe(false);
    expect(created.publishChecklist.missingChecklistItems.map((i) => i.itemKey)).toEqual([
      "regulation_summary",
      "cancellation_policy_summary",
    ]);

    const dbEventCheck = await withSystemBypassTx(
      {
        scope: "ADMIN_SUPPORT",
        correlationId: "d1000000-0000-4000-8000-000000000011",
        reason: "Verify draft status and published_at_utc NULL in P5-002 test.",
      },
      (tx) =>
        tx.query<{ readonly status: string; readonly published_at_utc: Date | null }>(
          `SELECT status, published_at_utc FROM public.events WHERE id = $1::uuid`,
          [created.id],
        ),
      sharedExecutor!,
    );
    expect(dbEventCheck.rows[0]?.status).toBe("DRAFT");
    expect(dbEventCheck.rows[0]?.published_at_utc).toBeNull();

    const anonCheck = await withRlsContext(
      { kind: "anonymous" },
      (tx) => tx.query(`SELECT id FROM public.events WHERE id = $1::uuid`, [created.id]),
      sharedExecutor!,
    );
    expect(anonCheck.rows).toHaveLength(0);

    const createAudit = await withSystemBypassTx(
      {
        scope: "ADMIN_SUPPORT",
        correlationId: corrCreate,
        reason: "Verify EVENT_DRAFT_CREATED audit row in P5-002 test.",
      },
      (tx) =>
        tx.query<{
          readonly action: string;
          readonly actor_role: string;
          readonly metadata_safe: Record<string, unknown>;
        }>(
          `SELECT action, actor_role, metadata_safe
             FROM public.audit_logs
            WHERE resource_id = $1::uuid
              AND correlation_id = $2::uuid`,
          [created.id, corrCreate],
        ),
      sharedExecutor!,
    );
    expect(createAudit.rows).toHaveLength(1);
    expect(createAudit.rows[0]?.action).toBe("EVENT_DRAFT_CREATED");
    expect(createAudit.rows[0]?.actor_role).toBe("ORG_OWNER");
    const serializedAudit = JSON.stringify(createAudit.rows[0]?.metadata_safe);
    expect(serializedAudit).not.toContain("oak-demo.invalid");
    expect(serializedAudit).not.toContain("NOTA_PRIVADA_SUPER_SECRETA_ORG1");

    const explicitEmailRes = await executeCreateEventDraftRoute(
      mutReq(
        `/api/v1/pro/organizations/${IDS.org1}/events`,
        "POST",
        makeDraftBody({
          slug: "trail-explicit-email-2027",
          publicContactEmail: "carrera-propia@oak-demo.invalid",
        }),
      ),
      IDS.org1,
      overridesFor(owner),
    );
    expect(explicitEmailRes.status).toBe(201);
    const explicitDetail = OrganizerEventPrivateDetailSchema.parse(explicitEmailRes.body);
    expect(explicitDetail.publicContactEmail).toBe("carrera-propia@oak-demo.invalid");

    const invalidEmailRes = await executeCreateEventDraftRoute(
      mutReq(
        `/api/v1/pro/organizations/${IDS.org1}/events`,
        "POST",
        makeDraftBody({ slug: "trail-bad-email-2027", publicContactEmail: "no-valido" }),
      ),
      IDS.org1,
      overridesFor(owner),
    );
    expect(invalidEmailRes.status).toBe(422);

    const dupSlugRes = await executeCreateEventDraftRoute(
      mutReq(
        `/api/v1/pro/organizations/${IDS.org1}/events`,
        "POST",
        makeDraftBody({ slug: "trail-fallback-email-2027" }),
      ),
      IDS.org1,
      overridesFor(owner),
    );
    expect(dupSlugRes.status).toBe(409);

    const corrPatch = "d1000000-0000-4000-8000-000000000002";
    const patchRes = await executeUpdateEventDraftRoute(
      mutReq(
        `/api/v1/pro/events/${created.id}`,
        "PATCH",
        {
          title: "Trail Sierra Editado 2027",
          municipality: "alcala de henares",
          regulationSummary: "Reglamento actualizado.",
          cancellationPolicySummary: "Política actualizada.",
          privateOps: {
            privateOpsPhone: null,
          },
        },
        corrPatch,
      ),
      created.id,
      overridesFor(owner),
    );
    expect(patchRes.status).toBe(200);
    const patched = OrganizerEventPrivateDetailSchema.parse(patchRes.body);
    expect(patched.title).toBe("Trail Sierra Editado 2027");
    expect(patched.municipality).toBe("Alcalá de Henares");
    expect(patched.privateOps.internalNotes).toBe("NOTA_PRIVADA_SUPER_SECRETA_ORG1");
    expect(patched.privateOps.privateOpsPhone).toBeNull();
    expect(patched.publishChecklist.isReadyToPublish).toBe(true);

    const patchStatusRes = await executeUpdateEventDraftRoute(
      mutReq(`/api/v1/pro/events/${created.id}`, "PATCH", { status: "PUBLISHED" }),
      created.id,
      overridesFor(owner),
    );
    expect(patchStatusRes.status).toBe(422);
    expect((patchStatusRes.body as { code: string }).code).toBe(
      "EVENT_STATUS_MUTATION_REQUIRES_TRANSITION_COMMAND",
    );

    const patchModalitiesRes = await executeUpdateEventDraftRoute(
      mutReq(`/api/v1/pro/events/${created.id}`, "PATCH", {
        modalities: [
          {
            id: created.modalities[0]!.id,
            name: "Trail Corto 12K",
            distanceMeters: 12000,
            elevationGainMeters: 450,
            level: "INICIACION",
            timeLimitMinutes: 150,
            capacityLimit: 140,
            priceTiers: [
              {
                id: created.modalities[0]!.priceTiers[0]!.id,
                label: "General",
                amountCents: 1800,
                managementFeeCents: 120,
                currency: "EUR",
                validFromUtc: "2026-12-01T00:00:00Z",
                validUntilUtc: "2027-06-12T21:59:59Z",
                maxQuantity: 140,
              },
            ],
          },
        ],
      }),
      created.id,
      overridesFor(owner),
    );
    expect(patchModalitiesRes.status).toBe(200);
    expect(
      OrganizerEventPrivateDetailSchema.parse(patchModalitiesRes.body).modalities[0]?.capacityLimit,
    ).toBe(140);

    const patchDateWindowRes = await executeUpdateEventDraftRoute(
      mutReq(`/api/v1/pro/events/${created.id}`, "PATCH", {
        startsAtUtc: "2027-06-01T00:00:00Z",
      }),
      created.id,
      overridesFor(owner),
    );
    expect(patchDateWindowRes.status).toBe(422);

    const patchAudit = await withSystemBypassTx(
      {
        scope: "ADMIN_SUPPORT",
        correlationId: corrPatch,
        reason: "Verify EVENT_UPDATED audit row in P5-002 test.",
      },
      (tx) =>
        tx.query<{ readonly action: string; readonly metadata_safe: Record<string, unknown> }>(
          `SELECT action, metadata_safe
             FROM public.audit_logs
            WHERE resource_id = $1::uuid
              AND correlation_id = $2::uuid`,
          [created.id, corrPatch],
        ),
      sharedExecutor!,
    );
    expect(patchAudit.rows).toHaveLength(1);
    expect(patchAudit.rows[0]?.action).toBe("EVENT_UPDATED");
    expect(JSON.stringify(patchAudit.rows[0]?.metadata_safe)).not.toContain("Trail Sierra Editado");

    const previewDraftRes = await executeGetOrganizerEventPreviewRoute(
      getReq(`/api/v1/pro/events/${created.id}/preview`),
      created.id,
      overridesFor(owner),
    );
    expect(previewDraftRes.status).toBe(200);
    const previewDraft = OrganizerEventPreviewSchema.parse(previewDraftRes.body);
    expect(Object.keys(previewDraft)).toHaveLength(19);
    expect(previewDraft.isDraftPreviewBanner).toBe(true);
    expect(previewDraft.interactiveCtaDisabledInPreview).toBe(true);
    const previewJson = JSON.stringify(previewDraft);
    expect(previewJson).not.toContain("organizationId");
    expect(previewJson).not.toContain("privateOps");
    expect(previewJson).not.toContain("publishChecklist");
    expect(previewJson).not.toContain("NOTA_PRIVADA_SUPER_SECRETA_ORG1");
    expect(previewJson).not.toContain("privado-ops-org1@oak-demo.invalid");
    expect(previewJson).not.toContain("ACUERDO_COMERCIAL_PRIVADO_ORG1");

    const previewPubRes = await executeGetOrganizerEventPreviewRoute(
      getReq(`/api/v1/pro/events/${IDS.org1PublishedEvent}/preview`),
      IDS.org1PublishedEvent,
      overridesFor(owner),
    );
    expect(previewPubRes.status).toBe(200);
    const previewPub = OrganizerEventPreviewSchema.parse(previewPubRes.body);
    expect(previewPub.isDraftPreviewBanner).toBe(false);
    expect(previewPub.interactiveCtaDisabledInPreview).toBe(true);

    const terminalPublicPatch = await executeUpdateEventDraftRoute(
      mutReq(`/api/v1/pro/events/${IDS.org1CancelledEvent}`, "PATCH", { title: "No permitido" }),
      IDS.org1CancelledEvent,
      overridesFor(owner),
    );
    expect(terminalPublicPatch.status).toBe(409);

    const terminalPrivatePatch = await executeUpdateEventDraftRoute(
      mutReq(`/api/v1/pro/events/${IDS.org1CancelledEvent}`, "PATCH", {
        privateOps: { internalNotes: "Nota interna post-cancelación." },
      }),
      IDS.org1CancelledEvent,
      overridesFor(owner),
    );
    expect(terminalPrivatePatch.status).toBe(200);

    // G2: 2 simultaneous active priceTiers select the cheapest active tier (order-independent)
    const multiTierRes = await executeCreateEventDraftRoute(
      mutReq(
        `/api/v1/pro/organizations/${IDS.org1}/events`,
        "POST",
        makeDraftBody({
          slug: "trail-two-active-tiers-2027",
          modalities: [
            {
              name: "Trail 15K",
              distanceMeters: 15000,
              elevationGainMeters: 500,
              level: "MEDIO",
              timeLimitMinutes: 180,
              capacityLimit: 150,
              priceTiers: [
                {
                  label: "Tarifa A",
                  amountCents: 2400,
                  managementFeeCents: 100,
                  currency: "EUR",
                  validFromUtc: "2026-12-01T00:00:00Z",
                  validUntilUtc: "2027-06-12T21:59:59Z",
                  maxQuantity: 150,
                },
                {
                  label: "Tarifa B",
                  amountCents: 1400,
                  managementFeeCents: 100,
                  currency: "EUR",
                  validFromUtc: "2026-12-01T00:00:00Z",
                  validUntilUtc: "2027-06-12T21:59:59Z",
                  maxQuantity: 50,
                },
                {
                  label: "Tarifa C",
                  amountCents: 3000,
                  managementFeeCents: 100,
                  currency: "EUR",
                  validFromUtc: "2026-12-01T00:00:00Z",
                  validUntilUtc: "2027-06-12T21:59:59Z",
                  maxQuantity: 150,
                },
              ],
            },
          ],
        }),
      ),
      IDS.org1,
      overridesFor(owner),
    );
    expect(multiTierRes.status).toBe(201);
    const multiTierDetail = OrganizerEventPrivateDetailSchema.parse(multiTierRes.body);
    expect(multiTierDetail.modalities[0]?.activePriceTier?.label).toBe("Tarifa B");
    expect(multiTierDetail.modalities[0]?.activePriceTier?.totalCents).toBe(1500);

    // G2: partial PATCH omitting title/municipality and privateOps preserves all existing fields
    const publicOnlyPatchRes = await executeUpdateEventDraftRoute(
      mutReq(`/api/v1/pro/events/${multiTierDetail.id}`, "PATCH", {
        locationName: "Salida Norte Actualizada",
      }),
      multiTierDetail.id,
      overridesFor(owner),
    );
    expect(publicOnlyPatchRes.status).toBe(200);
    const publicOnlyDetail = OrganizerEventPrivateDetailSchema.parse(publicOnlyPatchRes.body);
    expect(publicOnlyDetail.title).toBe("Trail Escudo de Prueba 2027");
    expect(publicOnlyDetail.municipality).toBe("San Lorenzo de El Escorial");
    expect(publicOnlyDetail.locationName).toBe("Salida Norte Actualizada");
    expect(publicOnlyDetail.privateOps.internalNotes).toBe("NOTA_PRIVADA_SUPER_SECRETA_ORG1");
    expect(publicOnlyDetail.privateOps.privateOpsContactEmail).toBe(
      "privado-ops-org1@oak-demo.invalid",
    );
    expect(publicOnlyDetail.privateOps.privateOpsPhone).toBe("+34600111222");
    expect(publicOnlyDetail.privateOps.commercialNotes).toBe("ACUERDO_COMERCIAL_PRIVADO_ORG1");

    // G2: partial privateOps PATCH updating email/phone preserves notes, then clearing with null
    const opsUpdateRes = await executeUpdateEventDraftRoute(
      mutReq(`/api/v1/pro/events/${multiTierDetail.id}`, "PATCH", {
        privateOps: {
          privateOpsContactEmail: "nuevo-ops-org1@oak-demo.invalid",
          privateOpsPhone: "+34600999888",
        },
      }),
      multiTierDetail.id,
      overridesFor(owner),
    );
    expect(opsUpdateRes.status).toBe(200);
    const opsUpdated = OrganizerEventPrivateDetailSchema.parse(opsUpdateRes.body);
    expect(opsUpdated.privateOps.internalNotes).toBe("NOTA_PRIVADA_SUPER_SECRETA_ORG1");
    expect(opsUpdated.privateOps.privateOpsContactEmail).toBe("nuevo-ops-org1@oak-demo.invalid");
    expect(opsUpdated.privateOps.privateOpsPhone).toBe("+34600999888");
    expect(opsUpdated.privateOps.commercialNotes).toBe("ACUERDO_COMERCIAL_PRIVADO_ORG1");

    const opsClearRes = await executeUpdateEventDraftRoute(
      mutReq(`/api/v1/pro/events/${multiTierDetail.id}`, "PATCH", {
        privateOps: {
          internalNotes: null,
          privateOpsContactEmail: null,
          privateOpsPhone: null,
          commercialNotes: null,
        },
      }),
      multiTierDetail.id,
      overridesFor(owner),
    );
    expect(opsClearRes.status).toBe(200);
    const opsCleared = OrganizerEventPrivateDetailSchema.parse(opsClearRes.body);
    expect(opsCleared.privateOps.internalNotes).toBeNull();
    expect(opsCleared.privateOps.privateOpsContactEmail).toBeNull();
    expect(opsCleared.privateOps.privateOpsPhone).toBeNull();
    expect(opsCleared.privateOps.commercialNotes).toBeNull();
  });

  it("enforces ORG_MANAGER write access, ORG_VIEWER read-only, cross-tenant 403/404, and denied roles", async () => {
    const manager = actorFor(IDS.org1ManagerSynthetic, [
      { organizationId: IDS.org1, orgRole: "ORG_MANAGER" },
    ]);
    const managerCreate = await executeCreateEventDraftRoute(
      mutReq(
        `/api/v1/pro/organizations/${IDS.org1}/events`,
        "POST",
        makeDraftBody({ slug: "trail-manager-draft-2027" }),
      ),
      IDS.org1,
      overridesFor(manager),
    );
    expect(managerCreate.status).toBe(201);

    const viewer = actorFor(IDS.org2Viewer, [{ organizationId: IDS.org2, orgRole: "ORG_VIEWER" }]);
    expect(
      (
        await executeListOrganizationEventsRoute(
          getReq(`/api/v1/pro/organizations/${IDS.org2}/events`),
          IDS.org2,
          overridesFor(viewer),
        )
      ).status,
    ).toBe(200);
    expect(
      (
        await executeGetOrganizerEventDetailRoute(
          getReq(`/api/v1/pro/events/${IDS.org2DraftEvent}`),
          IDS.org2DraftEvent,
          overridesFor(viewer),
        )
      ).status,
    ).toBe(200);
    expect(
      (
        await executeGetOrganizerEventPreviewRoute(
          getReq(`/api/v1/pro/events/${IDS.org2DraftEvent}/preview`),
          IDS.org2DraftEvent,
          overridesFor(viewer),
        )
      ).status,
    ).toBe(200);
    expect(
      (
        await executeCreateEventDraftRoute(
          mutReq(
            `/api/v1/pro/organizations/${IDS.org2}/events`,
            "POST",
            makeDraftBody({ slug: "trail-viewer-denied-2027" }),
          ),
          IDS.org2,
          overridesFor(viewer),
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await executeUpdateEventDraftRoute(
          mutReq(`/api/v1/pro/events/${IDS.org2DraftEvent}`, "PATCH", { title: "Bloqueado" }),
          IDS.org2DraftEvent,
          overridesFor(viewer),
        )
      ).status,
    ).toBe(403);

    const org2Owner = actorFor(IDS.org2Owner, [{ organizationId: IDS.org2, orgRole: "ORG_OWNER" }]);
    expect(
      (
        await executeListOrganizationEventsRoute(
          getReq(`/api/v1/pro/organizations/${IDS.org1}/events`),
          IDS.org1,
          overridesFor(org2Owner),
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await executeGetOrganizerEventDetailRoute(
          getReq(`/api/v1/pro/events/${IDS.org1DraftEvent}`),
          IDS.org1DraftEvent,
          overridesFor(org2Owner),
        )
      ).status,
    ).toBe(404);
    expect(
      (
        await executeUpdateEventDraftRoute(
          mutReq(`/api/v1/pro/events/${IDS.org1DraftEvent}`, "PATCH", { title: "Cross" }),
          IDS.org1DraftEvent,
          overridesFor(org2Owner),
        )
      ).status,
    ).toBe(404);
    expect(
      (
        await executeGetOrganizerEventPreviewRoute(
          getReq(`/api/v1/pro/events/${IDS.org1DraftEvent}/preview`),
          IDS.org1DraftEvent,
          overridesFor(org2Owner),
        )
      ).status,
    ).toBe(404);
    expect(
      (
        await executeGetOrganizerEventDetailRoute(
          getReq(`/api/v1/pro/events/${IDS.org1PublishedEvent}`),
          IDS.org1PublishedEvent,
          overridesFor(org2Owner),
        )
      ).status,
    ).toBe(403);

    const privateOpsLeak = await withRlsContext(
      { kind: "authenticated", userId: IDS.org2Owner },
      (tx) =>
        tx.query(`SELECT event_id FROM public.event_private_ops WHERE event_id = $1::uuid`, [
          IDS.org1PublishedEvent,
        ]),
      sharedExecutor!,
    );
    expect(privateOpsLeak.rows).toHaveLength(0);

    const anon = createAnonymousActorContext();
    expect(
      (
        await executeListOrganizationEventsRoute(
          getReq(`/api/v1/pro/organizations/${IDS.org1}/events`),
          IDS.org1,
          overridesFor(anon),
        )
      ).status,
    ).toBe(401);
    expect(
      (
        await executeCreateEventDraftRoute(
          mutReq(`/api/v1/pro/organizations/${IDS.org1}/events`, "POST", makeDraftBody()),
          IDS.org1,
          overridesFor(anon),
        )
      ).status,
    ).toBe(401);
    expect(
      (
        await executeGetOrganizerEventDetailRoute(
          getReq(`/api/v1/pro/events/${IDS.org1DraftEvent}`),
          IDS.org1DraftEvent,
          overridesFor(anon),
        )
      ).status,
    ).toBe(401);
    expect(
      (
        await executeUpdateEventDraftRoute(
          mutReq(`/api/v1/pro/events/${IDS.org1DraftEvent}`, "PATCH", { title: "Anon" }),
          IDS.org1DraftEvent,
          overridesFor(anon),
        )
      ).status,
    ).toBe(401);
    expect(
      (
        await executeGetOrganizerEventPreviewRoute(
          getReq(`/api/v1/pro/events/${IDS.org1DraftEvent}/preview`),
          IDS.org1DraftEvent,
          overridesFor(anon),
        )
      ).status,
    ).toBe(401);

    const deniedActors = [
      actorFor(IDS.athleteA),
      actorFor(IDS.org1Invited),
      actorFor(IDS.org1Revoked),
      actorFor(IDS.adminMfa, [], "ADMIN"),
    ];
    for (const denied of deniedActors) {
      expect(
        (
          await executeListOrganizationEventsRoute(
            getReq(`/api/v1/pro/organizations/${IDS.org1}/events`),
            IDS.org1,
            overridesFor(denied),
          )
        ).status,
      ).toBe(403);
      expect(
        (
          await executeCreateEventDraftRoute(
            mutReq(`/api/v1/pro/organizations/${IDS.org1}/events`, "POST", makeDraftBody()),
            IDS.org1,
            overridesFor(denied),
          )
        ).status,
      ).toBe(403);
      expect(
        (
          await executeGetOrganizerEventDetailRoute(
            getReq(`/api/v1/pro/events/${IDS.org1DraftEvent}`),
            IDS.org1DraftEvent,
            overridesFor(denied),
          )
        ).status,
      ).toBe(403);
      expect(
        (
          await executeUpdateEventDraftRoute(
            mutReq(`/api/v1/pro/events/${IDS.org1DraftEvent}`, "PATCH", { title: "Denied" }),
            IDS.org1DraftEvent,
            overridesFor(denied),
          )
        ).status,
      ).toBe(403);
      expect(
        (
          await executeGetOrganizerEventPreviewRoute(
            getReq(`/api/v1/pro/events/${IDS.org1DraftEvent}/preview`),
            IDS.org1DraftEvent,
            overridesFor(denied),
          )
        ).status,
      ).toBe(403);
    }

    const crossOrigin = await executeCreateEventDraftRoute(
      mutReq(
        `/api/v1/pro/organizations/${IDS.org1}/events`,
        "POST",
        makeDraftBody({ slug: "trail-csrf-blocked-2027" }),
        "d2000000-0000-4000-8000-000000000001",
        "https://attacker.invalid",
      ),
      IDS.org1,
      overridesFor(manager),
    );
    expect(crossOrigin.status).toBe(403);
  });
});
