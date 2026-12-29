import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { seedDeterministicDataset } from "../../scripts/db/seed";
import { listMigrationFiles } from "../../scripts/db/with-ephemeral-pg";
import { inspectAuditMetadataViolations } from "@/modules/audit-observability";
import {
  buildAuthenticatedActorContext,
  createAnonymousActorContext,
  createInMemoryRateLimiter,
  type AuthenticatedActorContext,
} from "@/modules/identity";
import {
  createPgRegistrationRepository,
  executeCancelRegistrationDraftRoute,
  executeGetRegistrationDetailRoute,
  executeSaveParticipantStepRoute,
  executeStartRegistrationDraftRoute,
  executeSubmitReviewStepRoute,
  executeUpdateDraftModalityRoute,
  resetRegistrationRateLimiterForTests,
} from "@/modules/registration";
import { OakErrorEnvelopeSchema } from "@/shared/contracts/http-errors";
import {
  RegistrationDetailResponseSchema,
  type RegistrationDetailResponse,
} from "@/shared/contracts/registration";
import {
  createPgliteDbExecutor,
  withRlsContext,
  type DbExecutor,
  type DbTransaction,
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
const SEED_NOW = new Date("2026-12-27T12:00:00.000Z");

const IDS = {
  athleteA: "20000000-0000-4000-8000-000000000001",
  athleteB: "20000000-0000-4000-8000-000000000002",
  org1Owner: "20000000-0000-4000-8000-000000000003",
  adminMfa: "20000000-0000-4000-8000-000000000008",
  event1Published: "40000000-0000-4000-8000-000000000001",
  event1Mod14k: "50000000-0000-4000-8000-000000000001",
  event1Mod14kTier: "60000000-0000-4000-8000-000000000001",
  event1Mod28k: "50000000-0000-4000-8000-000000000002",
  event1Mod28kTierEarly: "60000000-0000-4000-8000-000000000002",
  event1Mod28kTierRegular: "60000000-0000-4000-8000-000000000003",
  event2Published: "40000000-0000-4000-8000-000000000002",
  event2Mod19k: "50000000-0000-4000-8000-000000000003",
  event3Full: "40000000-0000-4000-8000-000000000003",
  event3ModFull: "50000000-0000-4000-8000-000000000004",
  event4Draft: "40000000-0000-4000-8000-000000000004",
  event4Mod: "50000000-0000-4000-8000-000000000005",
  event11Closed: "40000000-0000-4000-8000-000000000011",
  event11Mod: "50000000-0000-4000-8000-000000000013",
  regAConfirmed: "70000000-0000-4000-8000-000000000003",
  regAPending: "70000000-0000-4000-8000-000000000005",
  regAExpiredDraft: "70000000-0000-4000-8000-000000000006",
  regARefunded: "70000000-0000-4000-8000-000000000007",
  regACancelled: "70000000-0000-4000-8000-000000000008",
  event9Published: "40000000-0000-4000-8000-000000000009",
  event9Mod6k: "50000000-0000-4000-8000-000000000011",
} as const;

let sharedExecutor: DbExecutor | null = null;
let sharedPglite: PGlite | null = null;

function actorFor(
  userId: string,
  platformRole: "ATHLETE" | "ADMIN" = "ATHLETE",
): AuthenticatedActorContext {
  return buildAuthenticatedActorContext({
    userId,
    platformRole,
    mfaVerified: platformRole === "ADMIN",
    lastAuthAtUtc: SEED_NOW.toISOString(),
    activeOrganizations: [],
    nowUtc: SEED_NOW,
  });
}

function getReq(urlPath: string, correlationId: string): Request {
  return new Request(`${APP_URL}${urlPath}`, {
    method: "GET",
    headers: { "x-correlation-id": correlationId },
  });
}

function mutReq(
  urlPath: string,
  method: "POST" | "PATCH" | "PUT",
  body: Record<string, unknown> | undefined,
  correlationId: string,
): Request {
  return new Request(`${APP_URL}${urlPath}`, {
    method,
    headers: {
      Origin: APP_URL,
      Host: "localhost:3000",
      "Sec-Fetch-Site": "same-origin",
      "Content-Type": "application/json",
      "x-correlation-id": correlationId,
      "x-forwarded-for": "198.51.100.42",
      "user-agent": "RegistrationIntegrationUA/1.0",
    },
    body: body === undefined ? "" : JSON.stringify(body),
  });
}

async function setupSeededDb(): Promise<{ executor: DbExecutor; pglite: PGlite }> {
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
  return { executor, pglite };
}

beforeAll(async () => {
  const setup = await setupSeededDb();
  sharedExecutor = setup.executor;
  sharedPglite = setup.pglite;
});

beforeEach(() => {
  resetRegistrationRateLimiterForTests();
});

afterAll(async () => {
  await sharedExecutor?.close();
  sharedExecutor = null;
  sharedPglite = null;
});

describe("registration draft backend integration under FORCE RLS (PGlite)", () => {
  it("executes full lifecycle UC-REG-01..05 and UC-REG-07 with profile sync, append-only consents, and 0 PII audit logs", async () => {
    const repo = createPgRegistrationRepository(sharedExecutor!);
    const nowUtc = new Date();
    const actorB = actorFor(IDS.athleteB);

    await withRlsContext(
      { kind: "authenticated", userId: IDS.athleteB },
      async (tx) => {
        await tx.query(
          `INSERT INTO public.athlete_profiles (
             user_id, full_name, municipality, emergency_contact_phone,
             preferred_disciplines, preferred_level, document_type, document_number,
             created_at_utc, updated_at_utc
           ) VALUES (
             $1::uuid, 'Nombre Inicial Demo', 'Alcobendas', '+34600999888',
             ARRAY['running']::text[], 'AVANZADO', NULL, NULL,
             $2::timestamptz, $2::timestamptz
           ) ON CONFLICT (user_id) DO UPDATE SET
             municipality = EXCLUDED.municipality,
             emergency_contact_phone = EXCLUDED.emergency_contact_phone,
             preferred_disciplines = EXCLUDED.preferred_disciplines,
             preferred_level = EXCLUDED.preferred_level`,
          [IDS.athleteB, nowUtc.toISOString()],
        );
      },
      sharedExecutor!,
    );

    const beforeMod = await withSystemBypassTx(
      {
        scope: "MIGRATION_OR_SEED",
        correlationId: "c9000000-0000-4000-8000-000000000001",
        reason: "Integration test verification query",
      },
      async (tx) =>
        tx.query<{ reserved_count: number }>(
          "SELECT reserved_count FROM public.event_modalities WHERE id = $1::uuid",
          [IDS.event1Mod14k],
        ),
      sharedExecutor!,
    );

    const createRes = await executeStartRegistrationDraftRoute(
      mutReq(
        "/api/v1/registrations/drafts",
        "POST",
        { eventId: IDS.event1Published, eventModalityId: IDS.event1Mod14k },
        "c1000000-0000-4000-8000-000000000001",
      ),
      {
        actor: actorB,
        registrationRepository: repo,
        rateLimiter: createInMemoryRateLimiter(),
        appUrl: APP_URL,
        nowUtc,
      },
    );
    expect(createRes.status).toBe(200);
    const created: RegistrationDetailResponse = RegistrationDetailResponseSchema.parse(
      createRes.body,
    );
    expect(created.status).toBe("DRAFT");
    expect(created.completedStage).toBe(1);
    expect(created.registrationCode).toMatch(/^OAK-[A-Z0-9]{4}-[A-Z0-9]{4}$/);
    expect(created.pricing).toEqual({
      unitAmountCents: 2200,
      feeCents: 150,
      totalCents: 2350,
      currency: "EUR",
    });

    // Idempotent resume
    const resumeRes = await executeStartRegistrationDraftRoute(
      mutReq(
        "/api/v1/registrations/drafts",
        "POST",
        { eventId: IDS.event1Published, eventModalityId: IDS.event1Mod14k },
        "c1000000-0000-4000-8000-000000000002",
      ),
      {
        actor: actorB,
        registrationRepository: repo,
        rateLimiter: createInMemoryRateLimiter(),
        appUrl: APP_URL,
        nowUtc,
      },
    );
    expect(resumeRes.status).toBe(200);
    expect(RegistrationDetailResponseSchema.parse(resumeRes.body).id).toBe(created.id);

    // Paid -> paid modality change via SECURITY DEFINER RPC
    const patchRes = await executeUpdateDraftModalityRoute(
      mutReq(
        `/api/v1/registrations/${created.id}/modality`,
        "PATCH",
        { eventModalityId: IDS.event1Mod28k },
        "c1000000-0000-4000-8000-000000000003",
      ),
      created.id,
      {
        actor: actorB,
        registrationRepository: repo,
        rateLimiter: createInMemoryRateLimiter(),
        appUrl: APP_URL,
        nowUtc,
      },
    );
    expect(patchRes.status).toBe(200);
    const updatedMod = RegistrationDetailResponseSchema.parse(patchRes.body);
    expect(updatedMod.eventModalityId).toBe(IDS.event1Mod28k);
    expect(updatedMod.priceTierId).toBe(IDS.event1Mod28kTierEarly);
    expect(updatedMod.pricing.totalCents).toBe(3000);

    // Same-modality no-op
    expect(
      (
        await executeUpdateDraftModalityRoute(
          mutReq(
            `/api/v1/registrations/${created.id}/modality`,
            "PATCH",
            { eventModalityId: IDS.event1Mod28k },
            "c1000000-0000-4000-8000-000000000004",
          ),
          created.id,
          {
            actor: actorB,
            registrationRepository: repo,
            rateLimiter: createInMemoryRateLimiter(),
            appUrl: APP_URL,
            nowUtc,
          },
        )
      ).status,
    ).toBe(200);

    // Trigger oak_guard_registrations_update() remains intact (direct UPDATE blocked with 42501)
    let directUpdateErrorCode: string | null = null;
    try {
      await withRlsContext(
        { kind: "authenticated", userId: IDS.athleteB },
        async (tx) => {
          await tx.query(
            "UPDATE public.registrations SET event_modality_id = $1::uuid WHERE id = $2::uuid",
            [IDS.event1Mod14k, created.id],
          );
        },
        sharedExecutor!,
      );
    } catch (error) {
      directUpdateErrorCode =
        (error as { code?: string; cause?: { code?: string } }).code ??
        (error as { cause?: { code?: string } }).cause?.code ??
        null;
    }
    expect(directUpdateErrorCode).toBe("42501");

    // Duplicate draft modality conflict via RPC (23505 -> 409 DUPLICATE_DRAFT_MODALITY)
    const secondDraftB = RegistrationDetailResponseSchema.parse(
      (
        await executeStartRegistrationDraftRoute(
          mutReq(
            "/api/v1/registrations/drafts",
            "POST",
            { eventId: IDS.event1Published, eventModalityId: IDS.event1Mod14k },
            "c1000000-0000-4000-8000-000000000020",
          ),
          {
            actor: actorB,
            registrationRepository: repo,
            rateLimiter: createInMemoryRateLimiter(),
            appUrl: APP_URL,
            nowUtc,
          },
        )
      ).body,
    );
    const dupDraftMod = await executeUpdateDraftModalityRoute(
      mutReq(
        `/api/v1/registrations/${secondDraftB.id}/modality`,
        "PATCH",
        { eventModalityId: IDS.event1Mod28k },
        "c1000000-0000-4000-8000-000000000021",
      ),
      secondDraftB.id,
      {
        actor: actorB,
        registrationRepository: repo,
        rateLimiter: createInMemoryRateLimiter(),
        appUrl: APP_URL,
        nowUtc,
      },
    );
    expect(dupDraftMod.status).toBe(409);
    expect(OakErrorEnvelopeSchema.parse(dupDraftMod.body).code).toBe("DUPLICATE_DRAFT_MODALITY");
    await executeCancelRegistrationDraftRoute(
      mutReq(
        `/api/v1/registrations/${secondDraftB.id}/cancel`,
        "POST",
        {},
        "c1000000-0000-4000-8000-000000000022",
      ),
      secondDraftB.id,
      {
        actor: actorB,
        registrationRepository: repo,
        rateLimiter: createInMemoryRateLimiter(),
        appUrl: APP_URL,
        nowUtc,
      },
    );

    // Review before participant -> 422
    const reviewTooEarly = await executeSubmitReviewStepRoute(
      mutReq(
        `/api/v1/registrations/${created.id}/review`,
        "POST",
        { acceptEventRegulation: true, regulationConsentVersion: "reg-2027-v1" },
        "c1000000-0000-4000-8000-000000000005",
      ),
      created.id,
      {
        actor: actorB,
        registrationRepository: repo,
        rateLimiter: createInMemoryRateLimiter(),
        appUrl: APP_URL,
        nowUtc,
      },
    );
    expect(reviewTooEarly.status).toBe(422);
    expect(OakErrorEnvelopeSchema.parse(reviewTooEarly.body).code).toBe(
      "REGISTRATION_STAGE_INCOMPLETE",
    );

    // PUT /participant + alsoSaveToProfile: true preserves municipality/phone/disciplines/level
    const participantRes = await executeSaveParticipantStepRoute(
      mutReq(
        `/api/v1/registrations/${created.id}/participant`,
        "PUT",
        {
          fullName: "Carlos Demo Actualizado",
          email: "atleta.b@oak-demo.invalid",
          birthDate: "1991-06-15",
          phone: "+34600123456",
          emergencyContact: "Laura Emergencia Demo 600555444",
          clubOrTeam: "Club Sierra Demo",
          alsoSaveToProfile: true,
        },
        "c1000000-0000-4000-8000-000000000006",
      ),
      created.id,
      {
        actor: actorB,
        registrationRepository: repo,
        rateLimiter: createInMemoryRateLimiter(),
        appUrl: APP_URL,
        nowUtc,
      },
    );
    expect(participantRes.status).toBe(200);
    const withParticipant = RegistrationDetailResponseSchema.parse(participantRes.body);
    expect(withParticipant.completedStage).toBe(2);
    expect(withParticipant.participant?.documentType).toBeNull();
    expect(withParticipant.participant?.documentNumber).toBeNull();

    const syncedProfile = await withRlsContext(
      { kind: "authenticated", userId: IDS.athleteB },
      async (tx) =>
        tx.query<Record<string, unknown>>(
          `SELECT full_name, municipality, emergency_contact_name, emergency_contact_phone, preferred_disciplines, preferred_level
         FROM public.athlete_profiles WHERE user_id = $1::uuid`,
          [IDS.athleteB],
        ),
      sharedExecutor!,
    );
    expect(syncedProfile.rows[0]).toEqual({
      full_name: "Carlos Demo Actualizado",
      municipality: "Alcobendas",
      emergency_contact_name: "Laura Emergencia Demo 600555444",
      emergency_contact_phone: "+34600999888",
      preferred_disciplines: ["running"],
      preferred_level: "AVANZADO",
    });

    // knownPriceTierId mismatch -> 409
    const tierMismatch = await executeSubmitReviewStepRoute(
      mutReq(
        `/api/v1/registrations/${created.id}/review`,
        "POST",
        {
          acceptEventRegulation: true,
          regulationConsentVersion: "reg-2027-v1",
          knownPriceTierId: IDS.event1Mod14kTier,
        },
        "c1000000-0000-4000-8000-000000000007",
      ),
      created.id,
      {
        actor: actorB,
        registrationRepository: repo,
        rateLimiter: createInMemoryRateLimiter(),
        appUrl: APP_URL,
        nowUtc,
      },
    );
    expect(tierMismatch.status).toBe(409);
    expect(OakErrorEnvelopeSchema.parse(tierMismatch.body).code).toBe("PRICE_TIER_CHANGED");

    // Review x2 -> append-only, zero duplicates
    const r1 = await executeSubmitReviewStepRoute(
      mutReq(
        `/api/v1/registrations/${created.id}/review`,
        "POST",
        {
          acceptEventRegulation: true,
          regulationConsentVersion: "reg-2027-v1",
          acceptEventCommunications: true,
          communicationsConsentVersion: "com-2027-v1",
          knownPriceTierId: IDS.event1Mod28kTierEarly,
        },
        "c1000000-0000-4000-8000-000000000009",
      ),
      created.id,
      {
        actor: actorB,
        registrationRepository: repo,
        rateLimiter: createInMemoryRateLimiter(),
        appUrl: APP_URL,
        nowUtc,
      },
    );
    expect(r1.status).toBe(200);
    expect(RegistrationDetailResponseSchema.parse(r1.body).completedStage).toBe(3);
    const r2 = await executeSubmitReviewStepRoute(
      mutReq(
        `/api/v1/registrations/${created.id}/review`,
        "POST",
        {
          acceptEventRegulation: true,
          regulationConsentVersion: "reg-2027-v1",
          acceptEventCommunications: true,
          communicationsConsentVersion: "com-2027-v1",
          knownPriceTierId: IDS.event1Mod28kTierEarly,
        },
        "c1000000-0000-4000-8000-000000000010",
      ),
      created.id,
      {
        actor: actorB,
        registrationRepository: repo,
        rateLimiter: createInMemoryRateLimiter(),
        appUrl: APP_URL,
        nowUtc,
      },
    );
    expect(r2.status).toBe(200);

    const consentsCount = await withRlsContext(
      { kind: "authenticated", userId: IDS.athleteB },
      async (tx) =>
        tx.query<{ cnt: string }>(
          "SELECT COUNT(*)::text AS cnt FROM public.consent_records WHERE registration_id = $1::uuid",
          [created.id],
        ),
      sharedExecutor!,
    );
    expect(consentsCount.rows[0]?.cnt).toBe("2");

    // Cancel DRAFT with PII in free-text reason -> never persisted in audit_logs
    const cancelRes = await executeCancelRegistrationDraftRoute(
      mutReq(
        `/api/v1/registrations/${created.id}/cancel`,
        "POST",
        { reason: "Contactar con atleta.b@oak-demo.invalid o 600123456" },
        "c1000000-0000-4000-8000-000000000011",
      ),
      created.id,
      {
        actor: actorB,
        registrationRepository: repo,
        rateLimiter: createInMemoryRateLimiter(),
        appUrl: APP_URL,
        nowUtc,
      },
    );
    expect(cancelRes.status).toBe(200);
    expect(RegistrationDetailResponseSchema.parse(cancelRes.body).status).toBe("CANCELLED");

    const afterMod = await withSystemBypassTx(
      {
        scope: "MIGRATION_OR_SEED",
        correlationId: "c9000000-0000-4000-8000-000000000001",
        reason: "Integration test verification query",
      },
      async (tx) =>
        tx.query<{ reserved_count: number }>(
          "SELECT reserved_count FROM public.event_modalities WHERE id = $1::uuid",
          [IDS.event1Mod14k],
        ),
      sharedExecutor!,
    );
    expect(afterMod.rows[0]?.reserved_count).toBe(beforeMod.rows[0]?.reserved_count);

    const audits = await withSystemBypassTx(
      {
        scope: "MIGRATION_OR_SEED",
        correlationId: "c9000000-0000-4000-8000-000000000001",
        reason: "Integration test verification query",
      },
      async (tx) =>
        tx.query<{ action: string; reason: string | null; metadata_safe: Record<string, unknown> }>(
          "SELECT action, reason, metadata_safe FROM public.audit_logs WHERE actor_id = $1::uuid ORDER BY created_at_utc ASC, id ASC",
          [IDS.athleteB],
        ),
      sharedExecutor!,
    );
    const actions = audits.rows.map((r) => r.action);
    expect(actions).toContain("REGISTRATION_DRAFT_CREATED");
    expect(actions.filter((a) => a === "REGISTRATION_MODALITY_UPDATED")).toHaveLength(1);
    expect(actions).toContain("ATHLETE_PROFILE_UPDATED");
    expect(actions.filter((a) => a === "CONSENT_RECORDED")).toHaveLength(2);
    expect(actions).toContain("REGISTRATION_CANCELLED");
    for (const row of audits.rows) {
      expect(inspectAuditMetadataViolations(row.metadata_safe)).toHaveLength(0);
      const serialized = JSON.stringify({ reason: row.reason, metadata: row.metadata_safe });
      expect(serialized).not.toContain("atleta.b@oak-demo.invalid");
      expect(serialized).not.toContain("600123456");
      expect(serialized).not.toContain("Carlos Demo Actualizado");
      expect(serialized).not.toContain("Laura Emergencia");
    }
  });

  it("enforces cross-user isolation, org-member non-owner 403, ANONYMOUS 401, ADMIN 403, and non-DRAFT cancel 409", async () => {
    const repo = createPgRegistrationRepository(sharedExecutor!);
    const nowUtc = new Date();
    const actorA = actorFor(IDS.athleteA);
    const actorB = actorFor(IDS.athleteB);
    const actorOrgOwner = actorFor(IDS.org1Owner);
    const actorAdmin = actorFor(IDS.adminMfa, "ADMIN");

    const draftA = RegistrationDetailResponseSchema.parse(
      (
        await executeStartRegistrationDraftRoute(
          mutReq(
            "/api/v1/registrations/drafts",
            "POST",
            { eventId: IDS.event2Published, eventModalityId: IDS.event2Mod19k },
            "c2000000-0000-4000-8000-000000000001",
          ),
          {
            actor: actorA,
            registrationRepository: repo,
            rateLimiter: createInMemoryRateLimiter(),
            appUrl: APP_URL,
            nowUtc,
          },
        )
      ).body,
    );

    // athleteB (unrelated user) -> 404 under FORCE RLS, and 403 OAK_FORBIDDEN from SECURITY DEFINER PATCH /modality RPC
    expect(
      (
        await executeGetRegistrationDetailRoute(
          getReq(`/api/v1/registrations/${draftA.id}`, "c2000000-0000-4000-8000-000000000002"),
          draftA.id,
          {
            actor: actorB,
            registrationRepository: repo,
            rateLimiter: createInMemoryRateLimiter(),
            nowUtc,
          },
        )
      ).status,
    ).toBe(404);
    expect(
      (
        await executeUpdateDraftModalityRoute(
          mutReq(
            `/api/v1/registrations/${draftA.id}/modality`,
            "PATCH",
            { eventModalityId: IDS.event2Mod19k },
            "c2000000-0000-4000-8000-000000000003",
          ),
          draftA.id,
          {
            actor: actorB,
            registrationRepository: repo,
            rateLimiter: createInMemoryRateLimiter(),
            appUrl: APP_URL,
            nowUtc,
          },
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await executeSaveParticipantStepRoute(
          mutReq(
            `/api/v1/registrations/${draftA.id}/participant`,
            "PUT",
            {
              fullName: "Cross User",
              email: "cross@oak-demo.invalid",
              emergencyContact: "Emergencia 600000111",
            },
            "c2000000-0000-4000-8000-000000000004",
          ),
          draftA.id,
          {
            actor: actorB,
            registrationRepository: repo,
            rateLimiter: createInMemoryRateLimiter(),
            appUrl: APP_URL,
            nowUtc,
          },
        )
      ).status,
    ).toBe(404);
    expect(
      (
        await executeSubmitReviewStepRoute(
          mutReq(
            `/api/v1/registrations/${draftA.id}/review`,
            "POST",
            { acceptEventRegulation: true, regulationConsentVersion: "reg-v1" },
            "c2000000-0000-4000-8000-000000000005",
          ),
          draftA.id,
          {
            actor: actorB,
            registrationRepository: repo,
            rateLimiter: createInMemoryRateLimiter(),
            appUrl: APP_URL,
            nowUtc,
          },
        )
      ).status,
    ).toBe(404);
    expect(
      (
        await executeCancelRegistrationDraftRoute(
          mutReq(
            `/api/v1/registrations/${draftA.id}/cancel`,
            "POST",
            {},
            "c2000000-0000-4000-8000-000000000006",
          ),
          draftA.id,
          {
            actor: actorB,
            registrationRepository: repo,
            rateLimiter: createInMemoryRateLimiter(),
            appUrl: APP_URL,
            nowUtc,
          },
        )
      ).status,
    ).toBe(404);

    // org1Owner (member of event2 org, NOT owner of athleteA's registration) -> 403 FORBIDDEN on all 5 routes!
    expect(
      (
        await executeGetRegistrationDetailRoute(
          getReq(`/api/v1/registrations/${draftA.id}`, "c2000000-0000-4000-8000-000000000007"),
          draftA.id,
          {
            actor: actorOrgOwner,
            registrationRepository: repo,
            rateLimiter: createInMemoryRateLimiter(),
            nowUtc,
          },
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await executeUpdateDraftModalityRoute(
          mutReq(
            `/api/v1/registrations/${draftA.id}/modality`,
            "PATCH",
            { eventModalityId: IDS.event2Mod19k },
            "c2000000-0000-4000-8000-000000000008",
          ),
          draftA.id,
          {
            actor: actorOrgOwner,
            registrationRepository: repo,
            rateLimiter: createInMemoryRateLimiter(),
            appUrl: APP_URL,
            nowUtc,
          },
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await executeSaveParticipantStepRoute(
          mutReq(
            `/api/v1/registrations/${draftA.id}/participant`,
            "PUT",
            {
              fullName: "Org Spy",
              email: "spy@oak-demo.invalid",
              emergencyContact: "Emergencia 600000111",
            },
            "c2000000-0000-4000-8000-000000000009",
          ),
          draftA.id,
          {
            actor: actorOrgOwner,
            registrationRepository: repo,
            rateLimiter: createInMemoryRateLimiter(),
            appUrl: APP_URL,
            nowUtc,
          },
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await executeSubmitReviewStepRoute(
          mutReq(
            `/api/v1/registrations/${draftA.id}/review`,
            "POST",
            { acceptEventRegulation: true, regulationConsentVersion: "reg-v1" },
            "c2000000-0000-4000-8000-000000000010",
          ),
          draftA.id,
          {
            actor: actorOrgOwner,
            registrationRepository: repo,
            rateLimiter: createInMemoryRateLimiter(),
            appUrl: APP_URL,
            nowUtc,
          },
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await executeCancelRegistrationDraftRoute(
          mutReq(
            `/api/v1/registrations/${draftA.id}/cancel`,
            "POST",
            {},
            "c2000000-0000-4000-8000-000000000011",
          ),
          draftA.id,
          {
            actor: actorOrgOwner,
            registrationRepository: repo,
            rateLimiter: createInMemoryRateLimiter(),
            appUrl: APP_URL,
            nowUtc,
          },
        )
      ).status,
    ).toBe(403);

    // ANONYMOUS -> 401 and ADMIN -> 403
    expect(
      (
        await executeGetRegistrationDetailRoute(
          getReq(`/api/v1/registrations/${draftA.id}`, "c2000000-0000-4000-8000-000000000012"),
          draftA.id,
          {
            actor: createAnonymousActorContext(),
            registrationRepository: repo,
            rateLimiter: createInMemoryRateLimiter(),
            nowUtc,
          },
        )
      ).status,
    ).toBe(401);
    expect(
      (
        await executeGetRegistrationDetailRoute(
          getReq(`/api/v1/registrations/${draftA.id}`, "c2000000-0000-4000-8000-000000000013"),
          draftA.id,
          {
            actor: actorAdmin,
            registrationRepository: repo,
            rateLimiter: createInMemoryRateLimiter(),
            nowUtc,
          },
        )
      ).status,
    ).toBe(403);

    // Non-DRAFT cancel follows P4-004 D1-08 matrix:
    // paid CONFIRMED -> 409 REGISTRATION_PAID_CANCEL_REQUIRES_REFUND
    // REFUNDED/CANCELLED -> 409 REGISTRATION_TERMINAL_OR_INVALID_TRANSITION
    // PENDING_PAYMENT -> 200 CANCELLED (releases slot & fails open payment)
    const paidConfCancel = await executeCancelRegistrationDraftRoute(
      mutReq(
        `/api/v1/registrations/${IDS.regAConfirmed}/cancel`,
        "POST",
        {},
        "c2000000-0000-4000-8000-000000000014",
      ),
      IDS.regAConfirmed,
      {
        actor: actorA,
        registrationRepository: repo,
        rateLimiter: createInMemoryRateLimiter(),
        appUrl: APP_URL,
        nowUtc,
      },
    );
    expect(paidConfCancel.status).toBe(409);
    expect(OakErrorEnvelopeSchema.parse(paidConfCancel.body).code).toBe(
      "REGISTRATION_PAID_CANCEL_REQUIRES_REFUND",
    );

    for (const terminalId of [IDS.regARefunded, IDS.regACancelled]) {
      const res = await executeCancelRegistrationDraftRoute(
        mutReq(
          `/api/v1/registrations/${terminalId}/cancel`,
          "POST",
          {},
          "c2000000-0000-4000-8000-000000000014",
        ),
        terminalId,
        {
          actor: actorA,
          registrationRepository: repo,
          rateLimiter: createInMemoryRateLimiter(),
          appUrl: APP_URL,
          nowUtc,
        },
      );
      expect(res.status).toBe(409);
      expect(OakErrorEnvelopeSchema.parse(res.body).code).toBe(
        "REGISTRATION_TERMINAL_OR_INVALID_TRANSITION",
      );
    }

    const pendingCancel = await executeCancelRegistrationDraftRoute(
      mutReq(
        `/api/v1/registrations/${IDS.regAPending}/cancel`,
        "POST",
        {},
        "c2000000-0000-4000-8000-000000000014",
      ),
      IDS.regAPending,
      {
        actor: actorA,
        registrationRepository: repo,
        rateLimiter: createInMemoryRateLimiter(),
        appUrl: APP_URL,
        nowUtc,
      },
    );
    expect(pendingCancel.status).toBe(200);
    expect(RegistrationDetailResponseSchema.parse(pendingCancel.body).status).toBe("CANCELLED");

    // PATCH /modality on non-DRAFT -> 409
    const nonDraftMod = await executeUpdateDraftModalityRoute(
      mutReq(
        `/api/v1/registrations/${IDS.regAConfirmed}/modality`,
        "PATCH",
        { eventModalityId: IDS.event1Mod28k },
        "c2000000-0000-4000-8000-000000000015",
      ),
      IDS.regAConfirmed,
      {
        actor: actorA,
        registrationRepository: repo,
        rateLimiter: createInMemoryRateLimiter(),
        appUrl: APP_URL,
        nowUtc,
      },
    );
    expect(nonDraftMod.status).toBe(409);

    // Cleanup draftA
    expect(
      (
        await executeCancelRegistrationDraftRoute(
          mutReq(
            `/api/v1/registrations/${draftA.id}/cancel`,
            "POST",
            {},
            "c2000000-0000-4000-8000-000000000016",
          ),
          draftA.id,
          {
            actor: actorA,
            registrationRepository: repo,
            rateLimiter: createInMemoryRateLimiter(),
            appUrl: APP_URL,
            nowUtc,
          },
        )
      ).status,
    ).toBe(200);
  });

  it("returns 410 for expired DRAFT, atomically recycles on POST /drafts, and handles SAVEPOINT code collisions & guards", async () => {
    const repo = createPgRegistrationRepository(sharedExecutor!);
    const nowUtc = new Date();
    const actorA = actorFor(IDS.athleteA);

    // Seeded draft 7000...0006 expired on 2026-11-18T19:05:00Z.
    for (const op of [
      () =>
        executeGetRegistrationDetailRoute(
          getReq(
            `/api/v1/registrations/${IDS.regAExpiredDraft}`,
            "c3000000-0000-4000-8000-000000000001",
          ),
          IDS.regAExpiredDraft,
          {
            actor: actorA,
            registrationRepository: repo,
            rateLimiter: createInMemoryRateLimiter(),
            nowUtc,
          },
        ),
      () =>
        executeUpdateDraftModalityRoute(
          mutReq(
            `/api/v1/registrations/${IDS.regAExpiredDraft}/modality`,
            "PATCH",
            { eventModalityId: IDS.event9Mod6k },
            "c3000000-0000-4000-8000-000000000002",
          ),
          IDS.regAExpiredDraft,
          {
            actor: actorA,
            registrationRepository: repo,
            rateLimiter: createInMemoryRateLimiter(),
            appUrl: APP_URL,
            nowUtc,
          },
        ),
      () =>
        executeSaveParticipantStepRoute(
          mutReq(
            `/api/v1/registrations/${IDS.regAExpiredDraft}/participant`,
            "PUT",
            {
              fullName: "Sofia Demo",
              email: "atleta.historial@oak-demo.invalid",
              emergencyContact: "Contacto 600111222",
            },
            "c3000000-0000-4000-8000-000000000003",
          ),
          IDS.regAExpiredDraft,
          {
            actor: actorA,
            registrationRepository: repo,
            rateLimiter: createInMemoryRateLimiter(),
            appUrl: APP_URL,
            nowUtc,
          },
        ),
      () =>
        executeSubmitReviewStepRoute(
          mutReq(
            `/api/v1/registrations/${IDS.regAExpiredDraft}/review`,
            "POST",
            { acceptEventRegulation: true, regulationConsentVersion: "reg-v1" },
            "c3000000-0000-4000-8000-000000000004",
          ),
          IDS.regAExpiredDraft,
          {
            actor: actorA,
            registrationRepository: repo,
            rateLimiter: createInMemoryRateLimiter(),
            appUrl: APP_URL,
            nowUtc,
          },
        ),
    ]) {
      const r = await op();
      expect(r.status).toBe(410);
      expect(OakErrorEnvelopeSchema.parse(r.body).code).toBe("REGISTRATION_DRAFT_EXPIRED");
    }

    // Recycle expired draft with injected code generator that collides once on OAK-DEMO-2026-0001!
    const sequence = ["OAK-DEMO-2026-0001", "OAK-RTRY-7788"];
    let cursor = 0;
    const collisionRepo = createPgRegistrationRepository(sharedExecutor!, {
      codeGenerator: () => {
        const next = sequence.at(cursor) ?? "OAK-FBAK-9999";
        cursor += 1;
        return next;
      },
    });
    const recycledRes = await executeStartRegistrationDraftRoute(
      mutReq(
        "/api/v1/registrations/drafts",
        "POST",
        { eventId: IDS.event9Published, eventModalityId: IDS.event9Mod6k },
        "c3000000-0000-4000-8000-000000000005",
      ),
      {
        actor: actorA,
        registrationRepository: collisionRepo,
        rateLimiter: createInMemoryRateLimiter(),
        appUrl: APP_URL,
        nowUtc,
      },
    );
    expect(recycledRes.status).toBe(200);
    const recycled = RegistrationDetailResponseSchema.parse(recycledRes.body);
    expect(recycled.id).not.toBe(IDS.regAExpiredDraft);
    expect(recycled.registrationCode).toBe("OAK-RTRY-7788");
    expect(cursor).toBe(2);

    const oldDraftStatus = await withRlsContext(
      { kind: "authenticated", userId: IDS.athleteA },
      async (tx) =>
        tx.query<{ status: string }>(
          "SELECT status FROM public.registrations WHERE id = $1::uuid",
          [IDS.regAExpiredDraft],
        ),
      sharedExecutor!,
    );
    expect(oldDraftStatus.rows[0]?.status).toBe("CANCELLED");

    // POST /drafts guards
    expect(
      (
        await executeStartRegistrationDraftRoute(
          mutReq(
            "/api/v1/registrations/drafts",
            "POST",
            { eventId: IDS.event4Draft, eventModalityId: IDS.event4Mod },
            "c3000000-0000-4000-8000-000000000006",
          ),
          {
            actor: actorA,
            registrationRepository: repo,
            rateLimiter: createInMemoryRateLimiter(),
            appUrl: APP_URL,
            nowUtc,
          },
        )
      ).status,
    ).toBe(404);
    expect(
      (
        await executeStartRegistrationDraftRoute(
          mutReq(
            "/api/v1/registrations/drafts",
            "POST",
            { eventId: IDS.event11Closed, eventModalityId: IDS.event11Mod },
            "c3000000-0000-4000-8000-000000000007",
          ),
          {
            actor: actorA,
            registrationRepository: repo,
            rateLimiter: createInMemoryRateLimiter(),
            appUrl: APP_URL,
            nowUtc,
          },
        )
      ).status,
    ).toBe(409);
    expect(
      (
        await executeStartRegistrationDraftRoute(
          mutReq(
            "/api/v1/registrations/drafts",
            "POST",
            { eventId: IDS.event3Full, eventModalityId: IDS.event3ModFull },
            "c3000000-0000-4000-8000-000000000008",
          ),
          {
            actor: actorFor(IDS.athleteB),
            registrationRepository: repo,
            rateLimiter: createInMemoryRateLimiter(),
            appUrl: APP_URL,
            nowUtc,
          },
        )
      ).status,
    ).toBe(409);
    expect(
      (
        await executeStartRegistrationDraftRoute(
          mutReq(
            "/api/v1/registrations/drafts",
            "POST",
            { eventId: IDS.event1Published, eventModalityId: IDS.event2Mod19k },
            "c3000000-0000-4000-8000-000000000009",
          ),
          {
            actor: actorA,
            registrationRepository: repo,
            rateLimiter: createInMemoryRateLimiter(),
            appUrl: APP_URL,
            nowUtc,
          },
        )
      ).status,
    ).toBe(404);
    expect(
      (
        await executeStartRegistrationDraftRoute(
          mutReq(
            "/api/v1/registrations/drafts",
            "POST",
            { eventId: IDS.event1Published, eventModalityId: IDS.event1Mod14k },
            "c3000000-0000-4000-8000-000000000010",
          ),
          {
            actor: actorA,
            registrationRepository: repo,
            rateLimiter: createInMemoryRateLimiter(),
            appUrl: APP_URL,
            nowUtc,
          },
        )
      ).status,
    ).toBe(409);
    expect(
      (
        await executeStartRegistrationDraftRoute(
          mutReq(
            "/api/v1/registrations/drafts",
            "POST",
            { eventId: IDS.event1Published, eventModalityId: IDS.event1Mod14k },
            "c3000000-0000-4000-8000-000000000011",
          ),
          {
            actor: actorFor(IDS.athleteB),
            registrationRepository: repo,
            rateLimiter: createInMemoryRateLimiter(),
            appUrl: APP_URL,
            nowUtc: new Date("2027-04-16T00:00:00.000Z"),
          },
        )
      ).status,
    ).toBe(409);

    // PATCH /modality duplicate active (23505 OAK_DUPLICATE_ACTIVE_REGISTRATION -> 409)
    const draftA28k = RegistrationDetailResponseSchema.parse(
      (
        await executeStartRegistrationDraftRoute(
          mutReq(
            "/api/v1/registrations/drafts",
            "POST",
            { eventId: IDS.event1Published, eventModalityId: IDS.event1Mod28k },
            "c3000000-0000-4000-8000-000000000012",
          ),
          {
            actor: actorA,
            registrationRepository: repo,
            rateLimiter: createInMemoryRateLimiter(),
            appUrl: APP_URL,
            nowUtc,
          },
        )
      ).body,
    );
    const dupActivePatch = await executeUpdateDraftModalityRoute(
      mutReq(
        `/api/v1/registrations/${draftA28k.id}/modality`,
        "PATCH",
        { eventModalityId: IDS.event1Mod14k },
        "c3000000-0000-4000-8000-000000000013",
      ),
      draftA28k.id,
      {
        actor: actorA,
        registrationRepository: repo,
        rateLimiter: createInMemoryRateLimiter(),
        appUrl: APP_URL,
        nowUtc,
      },
    );
    expect(dupActivePatch.status).toBe(409);
    expect(OakErrorEnvelopeSchema.parse(dupActivePatch.body).code).toBe(
      "DUPLICATE_ACTIVE_REGISTRATION",
    );

    // Atomic rollback test: alsoSaveToProfile: true fails on athlete_profiles -> registration_participants NOT persisted!
    const failingExecutor: DbExecutor = {
      driver: "pglite",
      async query<R extends Record<string, unknown>>(text: string, params?: readonly unknown[]) {
        return sharedExecutor!.query<R>(text, params);
      },
      async transaction<T>(fn: (tx: DbTransaction) => Promise<T>): Promise<T> {
        return sharedExecutor!.transaction(async (innerTx) => {
          const wrappedTx: DbTransaction = {
            async query<R extends Record<string, unknown>>(
              text: string,
              values?: readonly unknown[],
            ) {
              if (text.includes("INSERT INTO public.athlete_profiles")) {
                throw new Error("Simulated profile persistence failure");
              }
              return innerTx.query<R>(text, values);
            },
          };
          return fn(wrappedTx);
        });
      },
      async close() {},
    };
    const failingRepo = createPgRegistrationRepository(failingExecutor);
    const rbRes = await executeSaveParticipantStepRoute(
      mutReq(
        `/api/v1/registrations/${draftA28k.id}/participant`,
        "PUT",
        {
          fullName: "No Debe Guardarse",
          email: "rollback@oak-demo.invalid",
          emergencyContact: "Rollback Demo 600111222",
          alsoSaveToProfile: true,
        },
        "c3000000-0000-4000-8000-000000000014",
      ),
      draftA28k.id,
      {
        actor: actorA,
        registrationRepository: failingRepo,
        rateLimiter: createInMemoryRateLimiter(),
        appUrl: APP_URL,
        nowUtc,
      },
    );
    expect(rbRes.status).toBe(500);

    const participantAfterRollback = await withRlsContext(
      { kind: "authenticated", userId: IDS.athleteA },
      async (tx) =>
        tx.query<{ id: string }>(
          "SELECT id FROM public.registration_participants WHERE registration_id = $1::uuid",
          [draftA28k.id],
        ),
      sharedExecutor!,
    );
    expect(participantAfterRollback.rows).toHaveLength(0);

    // D1-09 rejection writes 0 rows
    const d109Res = await executeSaveParticipantStepRoute(
      mutReq(
        `/api/v1/registrations/${draftA28k.id}/participant`,
        "PUT",
        {
          fullName: "Bloqueado D1-09",
          email: "d109@oak-demo.invalid",
          emergencyContact: "Contacto 600111222",
          documentNumber: null,
        },
        "c3000000-0000-4000-8000-000000000015",
      ),
      draftA28k.id,
      {
        actor: actorA,
        registrationRepository: repo,
        rateLimiter: createInMemoryRateLimiter(),
        appUrl: APP_URL,
        nowUtc,
      },
    );
    expect(d109Res.status).toBe(422);
    expect(OakErrorEnvelopeSchema.parse(d109Res.body).code).toBe("POLICY_LOCKED_BY_D1_09");

    // Price tier shift detection: extend draft expiry temporarily via system bypass to 2027-02-10, query at 2027-02-02.
    await executeSaveParticipantStepRoute(
      mutReq(
        `/api/v1/registrations/${draftA28k.id}/participant`,
        "PUT",
        {
          fullName: "Sofia Molina Demo",
          email: "atleta.historial@oak-demo.invalid",
          emergencyContact: "Contacto 600111222",
        },
        "c3000000-0000-4000-8000-000000000016",
      ),
      draftA28k.id,
      {
        actor: actorA,
        registrationRepository: repo,
        rateLimiter: createInMemoryRateLimiter(),
        appUrl: APP_URL,
        nowUtc,
      },
    );
    await withSystemBypassTx(
      {
        scope: "MIGRATION_OR_SEED",
        correlationId: "c9000000-0000-4000-8000-000000000001",
        reason: "Integration test setup or verification",
      },
      async (tx) => {
        await tx.query(
          "UPDATE public.registrations SET draft_expires_at_utc = '2027-02-10T00:00:00Z' WHERE id = $1::uuid",
          [draftA28k.id],
        );
        await tx.query(
          `UPDATE public.price_tiers
              SET valid_until_utc = timezone('utc', now()) - interval '1 hour'
            WHERE id = $1::uuid`,
          [IDS.event1Mod28kTierEarly],
        );
        await tx.query(
          `UPDATE public.price_tiers
              SET valid_from_utc = timezone('utc', now()) - interval '30 minutes'
            WHERE id = $1::uuid`,
          [IDS.event1Mod28kTierRegular],
        );
      },
      sharedExecutor!,
    );
    const feb2 = new Date("2027-02-02T12:00:00.000Z");
    const shiftedDetail = RegistrationDetailResponseSchema.parse(
      (
        await executeGetRegistrationDetailRoute(
          getReq(`/api/v1/registrations/${draftA28k.id}`, "c3000000-0000-4000-8000-000000000017"),
          draftA28k.id,
          {
            actor: actorA,
            registrationRepository: repo,
            rateLimiter: createInMemoryRateLimiter(),
            nowUtc: feb2,
          },
        )
      ).body,
    );
    expect(shiftedDetail.priceChangedSinceDraft).toBe(true);

    const shiftedReview = await executeSubmitReviewStepRoute(
      mutReq(
        `/api/v1/registrations/${draftA28k.id}/review`,
        "POST",
        {
          acceptEventRegulation: true,
          regulationConsentVersion: "reg-v1",
          knownPriceTierId: IDS.event1Mod28kTierEarly,
        },
        "c3000000-0000-4000-8000-000000000018",
      ),
      draftA28k.id,
      {
        actor: actorA,
        registrationRepository: repo,
        rateLimiter: createInMemoryRateLimiter(),
        appUrl: APP_URL,
        nowUtc: feb2,
      },
    );
    expect(shiftedReview.status).toBe(409);
    expect(OakErrorEnvelopeSchema.parse(shiftedReview.body).code).toBe("PRICE_TIER_CHANGED");

    // Verify all audit_logs rows across entire run have 0 PII violations.
    const allAudits = await withSystemBypassTx(
      {
        scope: "MIGRATION_OR_SEED",
        correlationId: "c9000000-0000-4000-8000-000000000001",
        reason: "Integration test verification query",
      },
      async (tx) =>
        tx.query<{ action: string; reason: string | null; metadata_safe: Record<string, unknown> }>(
          "SELECT action, reason, metadata_safe FROM public.audit_logs",
        ),
      sharedExecutor!,
    );
    for (const row of allAudits.rows) {
      expect(inspectAuditMetadataViolations(row.metadata_safe)).toHaveLength(0);
    }

    // Verify consent_records remains immutable under authenticated RLS.
    let consentMutErr: string | null = null;
    try {
      await withRlsContext(
        { kind: "authenticated", userId: IDS.athleteB },
        async (tx) => {
          await tx.query("DELETE FROM public.consent_records WHERE user_id = $1::uuid", [
            IDS.athleteB,
          ]);
        },
        sharedExecutor!,
      );
    } catch (error) {
      consentMutErr =
        (error as { code?: string; cause?: { code?: string } }).code ??
        (error as { cause?: { code?: string } }).cause?.code ??
        null;
    }
    expect(consentMutErr).toBe("42501");

    // Check sharedPglite is still alive & clean.
    expect(sharedPglite).not.toBeNull();
  });
});
