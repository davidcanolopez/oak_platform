import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { seedDeterministicDataset } from "../../scripts/db/seed";
import { listMigrationFiles } from "../../scripts/db/with-ephemeral-pg";
import {
  createPgAthleteRepository,
  executeGetMyProfileRoute,
  executeListMyConsentsRoute,
  executeRecordMyConsentRoute,
  executeUpdateMyProfileRoute,
  resetAthleteRateLimiterForTests,
} from "@/modules/athlete";
import {
  buildAuthenticatedActorContext,
  createAnonymousActorContext,
  createInMemoryRateLimiter,
  type AuthenticatedActorContext,
} from "@/modules/identity";
import {
  AthleteProfileResponseSchema,
  ConsentListResponseSchema,
  ConsentRecordDtoSchema,
} from "@/shared/contracts/athlete";
import { OakErrorEnvelopeSchema } from "@/shared/contracts/http-errors";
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

const SEED_IDS = {
  athleteA: "20000000-0000-4000-8000-000000000001",
  athleteB: "20000000-0000-4000-8000-000000000002",
  org1Owner: "20000000-0000-4000-8000-000000000003",
  adminMfa: "20000000-0000-4000-8000-000000000008",
  athleteARegistration: "70000000-0000-4000-8000-000000000001",
  nonExistentRegistration: "79999999-9999-4999-8999-999999999999",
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
    lastAuthAtUtc: REFERENCE_NOW.toISOString(),
    activeOrganizations: [],
    nowUtc: REFERENCE_NOW,
  });
}

function getRequest(path: string, correlationId: string): Request {
  return new Request(`${APP_URL}${path}`, {
    method: "GET",
    headers: { "x-correlation-id": correlationId },
  });
}

function mutationRequest(
  path: string,
  method: "PUT" | "POST",
  body: Record<string, unknown>,
  correlationId: string,
): Request {
  return new Request(`${APP_URL}${path}`, {
    method: method,
    headers: {
      Origin: APP_URL,
      Host: "localhost:3000",
      "Sec-Fetch-Site": "same-origin",
      "Content-Type": "application/json",
      "x-correlation-id": correlationId,
      "x-forwarded-for": "198.51.100.77",
      "user-agent": "IntegrationTestUA/1.0",
    },
    body: JSON.stringify(body),
  });
}

async function setupSeededAthleteDb(): Promise<{ executor: DbExecutor; pglite: PGlite }> {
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

  return { executor, pglite };
}

beforeAll(async () => {
  const setup = await setupSeededAthleteDb();
  sharedExecutor = setup.executor;
  sharedPglite = setup.pglite;
});

beforeEach(() => {
  resetAthleteRateLimiterForTests();
});

afterAll(async () => {
  await sharedExecutor?.close();
  sharedExecutor = null;
  sharedPglite = null;
});

describe("athlete profile and consent integration under FORCE RLS (PGlite)", () => {
  it("reads own profile, returns 404 PROFILE_NOT_FOUND when missing, and isolates A vs B", async () => {
    const repo = createPgAthleteRepository(sharedExecutor!);

    const resA = await executeGetMyProfileRoute(
      getRequest("/api/v1/athlete/profile", "d1000000-0000-4000-8000-000000000001"),
      {
        actor: actorFor(SEED_IDS.athleteA),
        athleteRepository: repo,
        rateLimiter: createInMemoryRateLimiter(),
      },
    );
    expect(resA.status).toBe(200);
    const profileA = AthleteProfileResponseSchema.parse(resA.body);
    expect(profileA.userId).toBe(SEED_IDS.athleteA);
    expect(profileA.documentType).toBeNull();
    expect(profileA.documentNumber).toBeNull();
    expect(profileA.d109LockStatus).toBe("blocked_by_D1_09");
    expect(resA.headers["Cache-Control"]).toBe("no-store");
    expect(resA.headers.Vary).toBe("Cookie");

    const resMissing = await executeGetMyProfileRoute(
      getRequest("/api/v1/athlete/profile", "d1000000-0000-4000-8000-000000000002"),
      {
        actor: actorFor(SEED_IDS.org1Owner),
        athleteRepository: repo,
        rateLimiter: createInMemoryRateLimiter(),
      },
    );
    expect(resMissing.status).toBe(404);
    expect(OakErrorEnvelopeSchema.parse(resMissing.body).code).toBe("PROFILE_NOT_FOUND");

    // Cross-tenant SQL read under FORCE RLS yields zero rows for athlete B querying athlete A.
    const crossReadRows = await withRlsContext(
      { kind: "authenticated", userId: SEED_IDS.athleteB },
      async (tx) => {
        const res = await tx.query<{ user_id: string }>(
          "SELECT user_id FROM public.athlete_profiles WHERE user_id = $1::uuid",
          [SEED_IDS.athleteA],
        );
        return res.rows;
      },
      sharedExecutor!,
    );
    expect(crossReadRows).toHaveLength(0);

    // RBAC denial checks
    expect(
      (
        await executeGetMyProfileRoute(
          getRequest("/api/v1/athlete/profile", "d1000000-0000-4000-8000-000000000003"),
          {
            actor: createAnonymousActorContext(),
            athleteRepository: repo,
            rateLimiter: createInMemoryRateLimiter(),
          },
        )
      ).status,
    ).toBe(401);
    expect(
      (
        await executeGetMyProfileRoute(
          getRequest("/api/v1/athlete/profile", "d1000000-0000-4000-8000-000000000004"),
          {
            actor: actorFor(SEED_IDS.adminMfa, "ADMIN"),
            athleteRepository: repo,
            rateLimiter: createInMemoryRateLimiter(),
          },
        )
      ).status,
    ).toBe(403);
  });

  it("upserts profile idempotently, preserves D1-09 NULLs, writes PII-free AuditLog and enforces CHECK 23514", async () => {
    const repo = createPgAthleteRepository(sharedExecutor!);
    const corrCreate = "d2000000-0000-4000-8000-000000000001";
    const corrUpdate = "d2000000-0000-4000-8000-000000000002";

    const createRes = await executeUpdateMyProfileRoute(
      mutationRequest(
        "/api/v1/athlete/profile",
        "PUT",
        {
          fullName: "Carmen Ortega Sintética",
          birthDate: "2008-12-27",
          phone: "+34600999888",
          municipality: "Alcalá de Henares",
          emergencyContactName: "Contacto Emergencia Sintético",
          emergencyContactPhone: "+34600999777",
          preferredDisciplines: ["trail", "running"],
          preferredLevel: "AVANZADO",
        },
        corrCreate,
      ),
      {
        actor: actorFor(SEED_IDS.org1Owner),
        athleteRepository: repo,
        rateLimiter: createInMemoryRateLimiter(),
        appUrl: APP_URL,
        appEnv: "test",
        nowUtc: REFERENCE_NOW,
      },
    );
    expect(createRes.status).toBe(200);
    const createdProfile = AthleteProfileResponseSchema.parse(createRes.body);
    expect(createdProfile.birthDate).toBe("2008-12-27");
    expect(createdProfile.documentType).toBeNull();
    expect(createdProfile.documentNumber).toBeNull();

    // Idempotent second update modifies fields without creating duplicate row or touching athlete A.
    const updateRes = await executeUpdateMyProfileRoute(
      mutationRequest(
        "/api/v1/athlete/profile",
        "PUT",
        {
          fullName: "Carmen Ortega Actualizada",
          municipality: "Madrid",
          preferredDisciplines: ["running"],
          preferredLevel: "MEDIO",
        },
        corrUpdate,
      ),
      {
        actor: actorFor(SEED_IDS.org1Owner),
        athleteRepository: repo,
        rateLimiter: createInMemoryRateLimiter(),
        appUrl: APP_URL,
        appEnv: "test",
        nowUtc: new Date("2026-12-27T12:05:00.000Z"),
      },
    );
    expect(updateRes.status).toBe(200);

    // D1-09 rejection does not mutate DB.
    const blockedRes = await executeUpdateMyProfileRoute(
      mutationRequest(
        "/api/v1/athlete/profile",
        "PUT",
        {
          fullName: "No Debe Persistir",
          document_number: null,
        },
        "d2000000-0000-4000-8000-000000000003",
      ),
      {
        actor: actorFor(SEED_IDS.org1Owner),
        athleteRepository: repo,
        rateLimiter: createInMemoryRateLimiter(),
        appUrl: APP_URL,
        appEnv: "test",
        nowUtc: REFERENCE_NOW,
      },
    );
    expect(blockedRes.status).toBe(422);
    expect(OakErrorEnvelopeSchema.parse(blockedRes.body).code).toBe("POLICY_LOCKED_BY_D1_09");

    const afterRead = await repo.getProfileByUserId(SEED_IDS.org1Owner);
    expect(afterRead?.fullName).toBe("Carmen Ortega Actualizada");
    expect(afterRead?.birthDate).toBeNull();

    // Verify AuditLog rows contain ZERO PII values.
    const auditRows = await withSystemBypassTx(
      {
        scope: "MIGRATION_OR_SEED",
        correlationId: "d2000000-0000-4000-8000-000000000099",
        reason: "Verify PII-free AuditLog rows for P4-001 profile updates",
      },
      async (tx) => {
        const res = await tx.query<{
          actor_id: string;
          actor_role: string;
          organization_id: string | null;
          action: string;
          resource_type: string;
          resource_id: string;
          metadata_safe: Record<string, unknown>;
        }>(
          `SELECT actor_id, actor_role, organization_id, action, resource_type, resource_id, metadata_safe
           FROM public.audit_logs
           WHERE correlation_id = ANY($1::uuid[])
           ORDER BY created_at_utc ASC`,
          [[corrCreate, corrUpdate]],
        );
        return res.rows;
      },
      sharedExecutor!,
    );
    expect(auditRows).toHaveLength(2);
    for (const row of auditRows) {
      expect(row.actor_id).toBe(SEED_IDS.org1Owner);
      expect(row.actor_role).toBe("ATHLETE");
      expect(row.organization_id).toBeNull();
      expect(row.action).toBe("ATHLETE_PROFILE_UPDATED");
      expect(row.resource_type).toBe("AthleteProfile");
      expect(row.resource_id).toBe(SEED_IDS.org1Owner);
      const serialized = JSON.stringify(row.metadata_safe);
      expect(serialized).not.toContain("Carmen Ortega");
      expect(serialized).not.toContain("+34600999888");
      expect(serialized).not.toContain("2008-12-27");
      expect(serialized).not.toContain("Contacto Emergencia");
      expect(serialized).not.toContain("+34600999777");
      expect(serialized).not.toContain("Alcalá");
    }

    // Direct SQL setting document_number != NULL must fail CHECK constraint 23514.
    let checkErrorCode: string | null = null;
    try {
      await sharedPglite!.query(
        `UPDATE public.athlete_profiles SET document_number = '00000000X' WHERE user_id = $1::uuid`,
        [SEED_IDS.org1Owner],
      );
    } catch (error) {
      checkErrorCode = (error as { code?: string }).code ?? null;
    }
    expect(checkErrorCode).toBe("23514");
  });

  it("enforces append-only ConsentRecord, ownership RLS (42501 -> 403), revocation ordering and SQL immutability", async () => {
    const repo = createPgAthleteRepository(sharedExecutor!);
    const corrGrant = "d3000000-0000-4000-8000-000000000001";
    const corrRevoke = "d3000000-0000-4000-8000-000000000002";
    const corrForeign = "d3000000-0000-4000-8000-000000000003";
    const corrMissing = "d3000000-0000-4000-8000-000000000004";

    const grantRes = await executeRecordMyConsentRoute(
      mutationRequest(
        "/api/v1/athlete/consents",
        "POST",
        {
          purpose: "EVENT_COMMUNICATIONS",
          consentVersion: "v2.0-synthetic",
          granted: true,
          registrationId: SEED_IDS.athleteARegistration,
        },
        corrGrant,
      ),
      {
        actor: actorFor(SEED_IDS.athleteA),
        athleteRepository: repo,
        rateLimiter: createInMemoryRateLimiter(),
        appUrl: APP_URL,
        appEnv: "test",
        nowUtc: new Date("2026-12-27T12:10:00.000Z"),
      },
    );
    expect(grantRes.status).toBe(201);
    const grantDto = ConsentRecordDtoSchema.parse(grantRes.body);
    expect(grantDto.evidenceContext).toBe(`consent:web:correlation=${corrGrant}`);
    expect(grantDto.evidenceContext).not.toContain("198.51.100.77");
    expect(grantDto.evidenceContext).not.toContain("IntegrationTestUA");

    const revokeRes = await executeRecordMyConsentRoute(
      mutationRequest(
        "/api/v1/athlete/consents",
        "POST",
        {
          purpose: "EVENT_COMMUNICATIONS",
          consentVersion: "v2.0-synthetic",
          granted: false,
          registrationId: SEED_IDS.athleteARegistration,
        },
        corrRevoke,
      ),
      {
        actor: actorFor(SEED_IDS.athleteA),
        athleteRepository: repo,
        rateLimiter: createInMemoryRateLimiter(),
        appUrl: APP_URL,
        appEnv: "test",
        nowUtc: new Date("2026-12-27T12:11:00.000Z"),
      },
    );
    expect(revokeRes.status).toBe(201);
    const revokeDto = ConsentRecordDtoSchema.parse(revokeRes.body);
    expect(revokeDto.id).not.toBe(grantDto.id);
    expect(revokeDto.granted).toBe(false);

    // Athlete B trying to bind Athlete A's registrationId OR a non-existent one -> 403 FORBIDDEN (RLS 42501).
    for (const [regId, corrId] of [
      [SEED_IDS.athleteARegistration, corrForeign],
      [SEED_IDS.nonExistentRegistration, corrMissing],
    ] as const) {
      const forbiddenRes = await executeRecordMyConsentRoute(
        mutationRequest(
          "/api/v1/athlete/consents",
          "POST",
          {
            purpose: "EVENT_REGULATION_ACCEPTANCE",
            consentVersion: "v2.0-synthetic",
            granted: true,
            registrationId: regId,
          },
          corrId,
        ),
        {
          actor: actorFor(SEED_IDS.athleteB),
          athleteRepository: repo,
          rateLimiter: createInMemoryRateLimiter(),
          appUrl: APP_URL,
          appEnv: "test",
          nowUtc: REFERENCE_NOW,
        },
      );
      expect(forbiddenRes.status).toBe(403);
      expect(OakErrorEnvelopeSchema.parse(forbiddenRes.body).code).toBe("FORBIDDEN");
    }

    // Ordering check: newest first (acted_at_utc DESC, id DESC) and strict isolation A vs B.
    const listARes = await executeListMyConsentsRoute(
      getRequest("/api/v1/athlete/consents", "d3000000-0000-4000-8000-000000000010"),
      {
        actor: actorFor(SEED_IDS.athleteA),
        athleteRepository: repo,
        rateLimiter: createInMemoryRateLimiter(),
      },
    );
    expect(listARes.status).toBe(200);
    const listA = ConsentListResponseSchema.parse(listARes.body);
    expect(listA.items[0]?.id).toBe(revokeDto.id);
    expect(listA.items[1]?.id).toBe(grantDto.id);
    expect(listA.items.every((item) => item.userId === SEED_IDS.athleteA)).toBe(true);

    const listBRes = await executeListMyConsentsRoute(
      getRequest("/api/v1/athlete/consents", "d3000000-0000-4000-8000-000000000011"),
      {
        actor: actorFor(SEED_IDS.athleteB),
        athleteRepository: repo,
        rateLimiter: createInMemoryRateLimiter(),
      },
    );
    expect(listBRes.status).toBe(200);
    const listB = ConsentListResponseSchema.parse(listBRes.body);
    expect(listB.items.every((item) => item.userId === SEED_IDS.athleteB)).toBe(true);
    expect(listB.items.some((item) => item.id === grantDto.id)).toBe(false);

    // Direct SQL UPDATE and DELETE on consent_records must fail with SQLSTATE 42501 (both RLS role and trigger).
    let authUpdateErr: string | null = null;
    try {
      await withRlsContext(
        { kind: "authenticated", userId: SEED_IDS.athleteA },
        async (tx) => {
          await tx.query("UPDATE public.consent_records SET granted = false WHERE id = $1::uuid", [
            grantDto.id,
          ]);
        },
        sharedExecutor!,
      );
    } catch (error) {
      authUpdateErr = (error as { code?: string }).code ?? null;
    }
    expect(authUpdateErr).toBe("42501");

    let triggerUpdateErr: string | null = null;
    try {
      await sharedPglite!.query(
        "UPDATE public.consent_records SET granted = false WHERE id = $1::uuid",
        [grantDto.id],
      );
    } catch (error) {
      triggerUpdateErr = (error as { code?: string }).code ?? null;
    }
    expect(triggerUpdateErr).toBe("42501");

    let triggerDeleteErr: string | null = null;
    try {
      await sharedPglite!.query("DELETE FROM public.consent_records WHERE id = $1::uuid", [
        grantDto.id,
      ]);
    } catch (error) {
      triggerDeleteErr = (error as { code?: string }).code ?? null;
    }
    expect(triggerDeleteErr).toBe("42501");

    // Verify AuditLog only recorded the 2 valid mutations (0 rows for rejected 403 attempts) and 0 PII.
    const consentAuditRows = await withSystemBypassTx(
      {
        scope: "MIGRATION_OR_SEED",
        correlationId: "d3000000-0000-4000-8000-000000000099",
        reason: "Verify PII-free AuditLog rows for P4-001 consent operations",
      },
      async (tx) => {
        const res = await tx.query<{
          actor_role: string;
          organization_id: string | null;
          action: string;
          resource_type: string;
          resource_id: string;
          metadata_safe: Record<string, unknown>;
        }>(
          `SELECT actor_role, organization_id, action, resource_type, resource_id, metadata_safe
           FROM public.audit_logs
           WHERE correlation_id = ANY($1::uuid[])
           ORDER BY created_at_utc ASC`,
          [[corrGrant, corrRevoke, corrForeign, corrMissing]],
        );
        return res.rows;
      },
      sharedExecutor!,
    );
    expect(consentAuditRows).toHaveLength(2);
    expect(consentAuditRows[0]?.resource_id).toBe(grantDto.id);
    expect(consentAuditRows[1]?.resource_id).toBe(revokeDto.id);
    for (const row of consentAuditRows) {
      expect(row.actor_role).toBe("ATHLETE");
      expect(row.organization_id).toBeNull();
      expect(row.action).toBe("CONSENT_RECORDED");
      expect(row.resource_type).toBe("ConsentRecord");
      const serialized = JSON.stringify(row.metadata_safe);
      expect(serialized).not.toContain("198.51.100.77");
      expect(serialized).not.toContain("IntegrationTestUA");
    }
  });
});
