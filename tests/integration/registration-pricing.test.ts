import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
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
  executeGetRegistrationDetailRoute,
  executeStartRegistrationDraftRoute,
  executeSubmitReviewStepRoute,
  executeUpdateDraftModalityRoute,
  recalculateDraftPricing,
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
} from "@/shared/infrastructure/db";
import { withSystemBypassTx } from "@/shared/infrastructure/db/admin-client";

const APP_URL = "http://localhost:3000";

const IDS = {
  orgActive: "13000000-0000-4000-8000-000000000001",
  athleteA: "23000000-0000-4000-8000-000000000001",
  athleteB: "23000000-0000-4000-8000-000000000002",
  athleteC: "23000000-0000-4000-8000-000000000003",
  athleteD: "23000000-0000-4000-8000-000000000004",
  orgOwner: "23000000-0000-4000-8000-000000000005",
  adminUser: "23000000-0000-4000-8000-000000000006",
  deletedUser: "23000000-0000-4000-8000-000000000007",
  missingUser: "23999999-9999-4999-8999-999999999999",
  evOpen: "33000000-0000-4000-8000-000000000001",
  evDraft: "33000000-0000-4000-8000-000000000002",
  modQuota: "43000000-0000-4000-8000-000000000001",
  modDraftIgnore: "43000000-0000-4000-8000-000000000002",
  modAllExhausted: "43000000-0000-4000-8000-000000000003",
  modFree: "43000000-0000-4000-8000-000000000004",
  modDraftEvent: "43000000-0000-4000-8000-000000000005",
  tierQuotaLow: "53000000-0000-4000-8000-000000000001",
  tierQuotaNext: "53000000-0000-4000-8000-000000000002",
  tierDraftIgnore: "53000000-0000-4000-8000-000000000003",
  tierAllExhausted: "53000000-0000-4000-8000-000000000004",
  tierFree: "53000000-0000-4000-8000-000000000005",
  tierDraftEvent: "53000000-0000-4000-8000-000000000006",
  modMissing: "43999999-9999-4999-8999-999999999999",
} as const;

interface ActiveTierRpcRow extends Record<string, unknown> {
  readonly id: string;
  readonly event_modality_id: string;
  readonly label: string;
  readonly amount_cents: number;
  readonly management_fee_cents: number;
  readonly total_cents: number;
  readonly currency: string;
  readonly max_quantity: number;
  readonly active_count: number;
  readonly remaining_quantity: number;
}

interface PgErrorLike {
  readonly code?: string;
  readonly message?: string;
  readonly cause?: { readonly code?: string; readonly message?: string };
}

function getPgError(error: unknown): { code: string; message: string } {
  const err = error as PgErrorLike;
  return {
    code: err?.code ?? err?.cause?.code ?? "",
    message: err?.message ?? err?.cause?.message ?? String(error),
  };
}

function actorFor(
  userId: string,
  platformRole: "ATHLETE" | "ADMIN" = "ATHLETE",
): AuthenticatedActorContext {
  return buildAuthenticatedActorContext({
    userId,
    platformRole,
    mfaVerified: platformRole === "ADMIN",
    lastAuthAtUtc: new Date().toISOString(),
    activeOrganizations: [],
    nowUtc: new Date(),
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
  body: Record<string, unknown>,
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
    },
    body: JSON.stringify(body),
  });
}

let pglite: PGlite;
let executor: DbExecutor;

async function resetFixtures(): Promise<void> {
  const nowMs = Date.now();
  const isoOffset = (days: number): string =>
    new Date(nowMs + days * 24 * 60 * 60 * 1000).toISOString();

  await withSystemBypassTx(
    {
      scope: "MIGRATION_OR_SEED",
      correlationId: "99000000-0000-4000-8000-000000000101",
      reason: "Reset P4-003 pricing integration fixtures",
    },
    async (tx) => {
      await tx.query(
        "DROP TRIGGER IF EXISTS test_fail_pricing_reg_update_trg ON public.registrations",
      );
      await tx.query("DROP FUNCTION IF EXISTS public.test_fail_pricing_reg_update()");
      await tx.query("DELETE FROM public.audit_logs");
      await tx.query("DELETE FROM public.consent_records");
      await tx.query("DELETE FROM public.registration_participants");
      await tx.query("DELETE FROM public.registrations");
      await tx.query("DELETE FROM public.price_tiers");
      await tx.query("DELETE FROM public.event_modalities");
      await tx.query("DELETE FROM public.events");
      await tx.query("DELETE FROM public.organization_memberships");
      await tx.query("DELETE FROM public.organizations");
      await tx.query("DELETE FROM public.users");

      await tx.query(
        `INSERT INTO public.users (id, email, platform_role, mfa_enabled, deleted_at_utc)
         VALUES
           ($1, 'pricing.a@test.oak.invalid', 'ATHLETE', false, NULL),
           ($2, 'pricing.b@test.oak.invalid', 'ATHLETE', false, NULL),
           ($3, 'pricing.c@test.oak.invalid', 'ATHLETE', false, NULL),
           ($4, 'pricing.d@test.oak.invalid', 'ATHLETE', false, NULL),
           ($5, 'pricing.owner@test.oak.invalid', 'ATHLETE', false, NULL),
           ($6, 'pricing.admin@test.oak.invalid', 'ADMIN', true, NULL),
           ($7, 'pricing.deleted@test.oak.invalid', 'ATHLETE', false, $8::timestamptz)`,
        [
          IDS.athleteA,
          IDS.athleteB,
          IDS.athleteC,
          IDS.athleteD,
          IDS.orgOwner,
          IDS.adminUser,
          IDS.deletedUser,
          isoOffset(-1),
        ],
      );

      await tx.query(
        `INSERT INTO public.organizations (id, slug, display_name, municipality, public_contact_email, status)
         VALUES ($1, 'club-pricing-test', 'Club Pricing Test', 'Cercedilla', 'pricing@test.oak.invalid', 'ACTIVE')`,
        [IDS.orgActive],
      );

      await tx.query(
        `INSERT INTO public.organization_memberships (id, organization_id, user_id, org_role, status, accepted_at_utc)
         VALUES ('23100000-0000-4000-8000-000000000001', $1, $2, 'ORG_OWNER', 'ACTIVE', $3::timestamptz)`,
        [IDS.orgActive, IDS.orgOwner, isoOffset(-10)],
      );

      await tx.query(
        `INSERT INTO public.events
           (id, organization_id, slug, title, discipline, status, municipality, location_name, starts_at_utc, registration_closes_at_utc, public_contact_email, published_at_utc)
         VALUES
           ($1, $3, 'pricing-open-test', 'Pricing Open Test', 'trail', 'PUBLISHED', 'Cercedilla', 'Salida Demo', $4::timestamptz, $5::timestamptz, 'ev@test.oak.invalid', $6::timestamptz),
           ($2, $3, 'pricing-draft-test', 'Pricing Draft Test', 'trail', 'DRAFT', 'Guadarrama', 'Salida Draft', $4::timestamptz, $5::timestamptz, 'draft@test.oak.invalid', NULL)`,
        [IDS.evOpen, IDS.evDraft, IDS.orgActive, isoOffset(30), isoOffset(20), isoOffset(-5)],
      );

      await tx.query(
        `INSERT INTO public.event_modalities
           (id, event_id, name, distance_meters, elevation_gain_meters, level, time_limit_minutes, capacity_limit, reserved_count)
         VALUES
           ($1, $6, 'Mod Quota', 14000, 400, 'MEDIO', 150, 20, 0),
           ($2, $6, 'Mod Draft Ignore', 10000, 200, 'INICIACION', 90, 20, 0),
           ($3, $6, 'Mod Exhausted Tiers', 21000, 900, 'AVANZADO', 240, 20, 1),
           ($4, $6, 'Mod Free', 5000, 50, 'INICIACION', 60, 20, 0),
           ($5, $7, 'Mod Draft Event', 8000, 100, 'INICIACION', 80, 20, 0)`,
        [
          IDS.modQuota,
          IDS.modDraftIgnore,
          IDS.modAllExhausted,
          IDS.modFree,
          IDS.modDraftEvent,
          IDS.evOpen,
          IDS.evDraft,
        ],
      );

      await tx.query(
        `INSERT INTO public.price_tiers
           (id, event_modality_id, label, amount_cents, management_fee_cents, total_cents, currency, valid_from_utc, valid_until_utc, max_quantity)
         VALUES
           ($1, $7, 'Quota Low', 2000, 150, 2150, 'EUR', $12::timestamptz, $13::timestamptz, 2),
           ($2, $7, 'Quota Next', 3000, 200, 3200, 'EUR', $12::timestamptz, $13::timestamptz, 10),
           ($3, $8, 'Draft Ignore Tier', 1800, 100, 1900, 'EUR', $12::timestamptz, $13::timestamptz, 1),
           ($4, $9, 'Exhausted Only', 2500, 150, 2650, 'EUR', $12::timestamptz, $13::timestamptz, 1),
           ($5, $10, 'Free Tier', 0, 0, 0, 'EUR', $12::timestamptz, $13::timestamptz, 5),
           ($6, $11, 'Draft Private Tier', 1500, 100, 1600, 'EUR', $12::timestamptz, $13::timestamptz, 10)`,
        [
          IDS.tierQuotaLow,
          IDS.tierQuotaNext,
          IDS.tierDraftIgnore,
          IDS.tierAllExhausted,
          IDS.tierFree,
          IDS.tierDraftEvent,
          IDS.modQuota,
          IDS.modDraftIgnore,
          IDS.modAllExhausted,
          IDS.modFree,
          IDS.modDraftEvent,
          isoOffset(-2),
          isoOffset(15),
        ],
      );

      // Seed OTHER users' DRAFT / CANCELLED / REFUNDED on modDraftIgnore (must NOT consume max_quantity = 1)
      await tx.query(
        `INSERT INTO public.registrations
           (id, registration_code, user_id, event_id, event_modality_id, price_tier_id, status, unit_amount_cents, fee_cents, total_cents, draft_expires_at_utc, updated_at_utc)
         VALUES
           ('63000000-0000-4000-8000-000000000001', 'OAK-DRFT-0001', $1, $4, $5, $6, 'DRAFT', 1800, 100, 1900, $7::timestamptz, $8::timestamptz),
           ('63000000-0000-4000-8000-000000000002', 'OAK-CANC-0002', $2, $4, $5, $6, 'CANCELLED', 1800, 100, 1900, NULL, $8::timestamptz),
           ('63000000-0000-4000-8000-000000000003', 'OAK-REFD-0003', $3, $4, $5, $6, 'REFUNDED', 1800, 100, 1900, NULL, $8::timestamptz)`,
        [
          IDS.athleteB,
          IDS.athleteC,
          IDS.athleteD,
          IDS.evOpen,
          IDS.modDraftIgnore,
          IDS.tierDraftIgnore,
          isoOffset(2),
          isoOffset(-1),
        ],
      );

      // Exhaust modAllExhausted's single tier (max_quantity = 1) while modality capacity_limit = 20
      await tx.query(
        `INSERT INTO public.registrations
           (id, registration_code, user_id, event_id, event_modality_id, price_tier_id, status, unit_amount_cents, fee_cents, total_cents, confirmed_at_utc, updated_at_utc)
         VALUES
           ('63000000-0000-4000-8000-000000000010', 'OAK-EXHS-0001', $1, $2, $3, $4, 'CONFIRMED', 2500, 150, 2650, $5::timestamptz, $5::timestamptz)`,
        [IDS.athleteB, IDS.evOpen, IDS.modAllExhausted, IDS.tierAllExhausted, isoOffset(-1)],
      );
    },
    executor,
  );
}

beforeAll(async () => {
  pglite = new PGlite();
  executor = createPgliteDbExecutor(pglite);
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
});

beforeEach(async () => {
  resetRegistrationRateLimiterForTests();
  await resetFixtures();
});

afterAll(async () => {
  await executor.close();
});

describe("P4-003 oak_select_active_price_tier RPC & security boundaries", () => {
  it("verifies SECURITY DEFINER metadata, least-privilege grants, auth checks, and DRAFT event isolation", async () => {
    const meta = await executor.query<{
      proname: string;
      prosecdef: boolean;
      provolatile: string;
      proconfig: string[] | null;
      nargs: number;
    }>(
      `SELECT p.proname, p.prosecdef, p.provolatile, p.proconfig, p.pronargs AS nargs
       FROM pg_proc p
       JOIN pg_namespace n ON n.oid = p.pronamespace
       WHERE n.nspname = 'public'
         AND p.proname IN ('oak_select_active_price_tier', 'oak_change_draft_modality', 'oak_guard_registrations_update')
       ORDER BY p.proname`,
    );
    expect(meta.rows).toEqual([
      {
        proname: "oak_change_draft_modality",
        prosecdef: true,
        provolatile: "v",
        proconfig: ["search_path=public, pg_temp"],
        nargs: 2,
      },
      {
        proname: "oak_guard_registrations_update",
        prosecdef: false,
        provolatile: "v",
        proconfig: ["search_path=public, pg_temp"],
        nargs: 0,
      },
      {
        proname: "oak_select_active_price_tier",
        prosecdef: true,
        provolatile: "s",
        proconfig: ["search_path=public, pg_temp"],
        nargs: 1,
      },
    ]);

    // anon & oak_app_runtime denied
    await expect(
      withRlsContext(
        { kind: "anonymous" },
        (tx) =>
          tx.query("SELECT * FROM public.oak_select_active_price_tier($1::uuid)", [IDS.modQuota]),
        executor,
      ),
    ).rejects.toThrow(/permission denied/i);

    await expect(
      executor.transaction(async (tx) => {
        await tx.query("SET LOCAL ROLE oak_app_runtime");
        await tx.query("SELECT * FROM public.oak_select_active_price_tier($1::uuid)", [
          IDS.modQuota,
        ]);
      }),
    ).rejects.toThrow(/permission denied/i);

    // NULL arg -> 22023 OAK_INVALID_ARGUMENT
    let nullErr = { code: "", message: "" };
    try {
      await withRlsContext(
        { kind: "authenticated", userId: IDS.athleteA },
        (tx) => tx.query("SELECT * FROM public.oak_select_active_price_tier(NULL::uuid)"),
        executor,
      );
    } catch (error) {
      nullErr = getPgError(error);
    }
    expect(nullErr.code).toBe("22023");
    expect(nullErr.message).toContain("OAK_INVALID_ARGUMENT");

    // Missing JWT sub -> 42501 OAK_UNAUTHORIZED
    let unauthErr = { code: "", message: "" };
    try {
      await executor.transaction(async (tx) => {
        await tx.query("SET LOCAL ROLE oak_app_runtime");
        await tx.query("SET LOCAL ROLE authenticated");
        await tx.query("SELECT set_config('request.jwt.claims', '{}', true)");
        await tx.query("SELECT * FROM public.oak_select_active_price_tier($1::uuid)", [
          IDS.modQuota,
        ]);
      });
    } catch (error) {
      unauthErr = getPgError(error);
    }
    expect(unauthErr.code).toBe("42501");
    expect(unauthErr.message).toContain("OAK_UNAUTHORIZED");

    // ADMIN / soft-deleted / missing user -> 42501 OAK_FORBIDDEN
    for (const userId of [IDS.adminUser, IDS.deletedUser, IDS.missingUser]) {
      let denied = { code: "", message: "" };
      try {
        await withRlsContext(
          { kind: "authenticated", userId },
          (tx) =>
            tx.query("SELECT * FROM public.oak_select_active_price_tier($1::uuid)", [IDS.modQuota]),
          executor,
        );
      } catch (error) {
        denied = getPgError(error);
      }
      expect(denied.code).toBe("42501");
      expect(denied.message).toContain("OAK_FORBIDDEN");
    }

    // ORG_OWNER (platform_role = 'ATHLETE') allowed; unrelated athlete sees 0 rows on DRAFT event
    const ownerFree = await withRlsContext(
      { kind: "authenticated", userId: IDS.orgOwner },
      (tx) =>
        tx.query<ActiveTierRpcRow>("SELECT * FROM public.oak_select_active_price_tier($1::uuid)", [
          IDS.modFree,
        ]),
      executor,
    );
    expect(ownerFree.rows[0]).toMatchObject({
      id: IDS.tierFree,
      amount_cents: 0,
      management_fee_cents: 0,
      total_cents: 0,
      currency: "EUR",
      active_count: 0,
      remaining_quantity: 5,
    });

    const draftLeak = await withRlsContext(
      { kind: "authenticated", userId: IDS.athleteA },
      (tx) =>
        tx.query("SELECT * FROM public.oak_select_active_price_tier($1::uuid)", [
          IDS.modDraftEvent,
        ]),
      executor,
    );
    expect(draftLeak.rows).toHaveLength(0);

    // Other users' DRAFT / CANCELLED / REFUNDED must NOT consume max_quantity = 1
    const ignoreDrafts = await withRlsContext(
      { kind: "authenticated", userId: IDS.athleteA },
      (tx) =>
        tx.query<ActiveTierRpcRow>("SELECT * FROM public.oak_select_active_price_tier($1::uuid)", [
          IDS.modDraftIgnore,
        ]),
      executor,
    );
    expect(ignoreDrafts.rows[0]).toMatchObject({
      id: IDS.tierDraftIgnore,
      active_count: 0,
      remaining_quantity: 1,
    });
    expect(Object.keys(ignoreDrafts.rows[0] ?? {})).not.toContain("user_id");
    expect(Object.keys(ignoreDrafts.rows[0] ?? {})).not.toContain("email");
  });

  it("enforces max_quantity across other users under RLS, preserves 409 PRICE_TIER_CHANGED on review, and recalculates explicitly", async () => {
    const repo = createPgRegistrationRepository(executor);
    const nowUtc = new Date();
    const actorA = actorFor(IDS.athleteA);
    const actorB = actorFor(IDS.athleteB);
    const actorOrgOwner = actorFor(IDS.orgOwner);

    // 1. athleteA starts a DRAFT on modQuota while tierQuotaLow (2150, max_quantity=2) is still open
    const draftA: RegistrationDetailResponse = RegistrationDetailResponseSchema.parse(
      (
        await executeStartRegistrationDraftRoute(
          mutReq(
            "/api/v1/registrations/drafts",
            "POST",
            { eventId: IDS.evOpen, eventModalityId: IDS.modQuota },
            "d1000000-0000-4000-8000-000000000001",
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
    expect(draftA.priceTierId).toBe(IDS.tierQuotaLow);
    expect(draftA.pricing.totalCents).toBe(2150);

    // 2. Other users exhaust tierQuotaLow: 1 PENDING_PAYMENT + 1 CONFIRMED (total active = 2 === max_quantity)
    const futureHold = new Date(nowUtc.getTime() + 15 * 60 * 1000).toISOString();
    await withSystemBypassTx(
      {
        scope: "MIGRATION_OR_SEED",
        correlationId: "99000000-0000-4000-8000-000000000102",
        reason: "Simulate other athletes exhausting PriceTier.max_quantity",
      },
      async (tx) => {
        await tx.query(
          `INSERT INTO public.registrations
             (id, registration_code, user_id, event_id, event_modality_id, price_tier_id, status, unit_amount_cents, fee_cents, total_cents, reserved_until_utc, confirmed_at_utc, updated_at_utc)
           VALUES
             ('63000000-0000-4000-8000-000000000020', 'OAK-PEND-0001', $1, $3, $4, $5, 'PENDING_PAYMENT', 2000, 150, 2150, $6::timestamptz, NULL, $7::timestamptz),
             ('63000000-0000-4000-8000-000000000021', 'OAK-CONF-0002', $2, $3, $4, $5, 'CONFIRMED', 2000, 150, 2150, NULL, $7::timestamptz, $7::timestamptz)`,
          [
            IDS.athleteB,
            IDS.athleteC,
            IDS.evOpen,
            IDS.modQuota,
            IDS.tierQuotaLow,
            futureHold,
            nowUtc.toISOString(),
          ],
        );
      },
      executor,
    );

    // 3. Under RLS ATHLETE, athleteA cannot see athleteB/athleteC rows directly, yet RPC skips exhausted tierQuotaLow -> tierQuotaNext!
    const visibleRegs = await withRlsContext(
      { kind: "authenticated", userId: IDS.athleteA },
      (tx) =>
        tx.query<{ id: string }>(
          "SELECT id FROM public.registrations WHERE event_modality_id = $1::uuid",
          [IDS.modQuota],
        ),
      executor,
    );
    expect(visibleRegs.rows).toHaveLength(1);

    const detailShifted = RegistrationDetailResponseSchema.parse(
      (
        await executeGetRegistrationDetailRoute(
          getReq(`/api/v1/registrations/${draftA.id}`, "d1000000-0000-4000-8000-000000000002"),
          draftA.id,
          {
            actor: actorA,
            registrationRepository: repo,
            rateLimiter: createInMemoryRateLimiter(),
            nowUtc,
          },
        )
      ).body,
    );
    expect(detailShifted.priceTierId).toBe(IDS.tierQuotaLow);
    expect(detailShifted.priceChangedSinceDraft).toBe(true);

    // 4. Add participant, then POST /review MUST return 409 PRICE_TIER_CHANGED (no silent refresh!)
    await withRlsContext(
      { kind: "authenticated", userId: IDS.athleteA },
      async (tx) => {
        await tx.query(
          `INSERT INTO public.registration_participants
             (registration_id, full_name, email, emergency_contact, document_type, document_number, created_at_utc, updated_at_utc)
           VALUES ($1::uuid, 'Atleta Pricing Demo', 'pricing.a@test.oak.invalid', 'Emergencia 600111222', NULL, NULL, $2::timestamptz, $2::timestamptz)`,
          [draftA.id, nowUtc.toISOString()],
        );
      },
      executor,
    );

    const reviewBlocked = await executeSubmitReviewStepRoute(
      mutReq(
        `/api/v1/registrations/${draftA.id}/review`,
        "POST",
        {
          acceptEventRegulation: true,
          regulationConsentVersion: "reg-v1",
          knownPriceTierId: IDS.tierQuotaLow,
        },
        "d1000000-0000-4000-8000-000000000003",
      ),
      draftA.id,
      {
        actor: actorA,
        registrationRepository: repo,
        rateLimiter: createInMemoryRateLimiter(),
        appUrl: APP_URL,
        nowUtc,
      },
    );
    expect(reviewBlocked.status).toBe(409);
    expect(OakErrorEnvelopeSchema.parse(reviewBlocked.body).code).toBe("PRICE_TIER_CHANGED");

    // 5. Explicit cross-user/role guards on recalculateDraftPricing
    await expect(
      recalculateDraftPricing(draftA.id, {
        actor: createAnonymousActorContext(),
        registrationRepository: repo,
        rateLimiter: createInMemoryRateLimiter(),
        correlationId: "d1000000-0000-4000-8000-000000000004",
        nowUtc,
      }),
    ).rejects.toMatchObject({ httpStatus: 401 });
    await expect(
      recalculateDraftPricing(draftA.id, {
        actor: actorFor(IDS.adminUser, "ADMIN"),
        registrationRepository: repo,
        rateLimiter: createInMemoryRateLimiter(),
        correlationId: "d1000000-0000-4000-8000-000000000005",
        nowUtc,
      }),
    ).rejects.toMatchObject({ httpStatus: 403 });
    await expect(
      recalculateDraftPricing(draftA.id, {
        actor: actorB,
        registrationRepository: repo,
        rateLimiter: createInMemoryRateLimiter(),
        correlationId: "d1000000-0000-4000-8000-000000000006",
        nowUtc,
      }),
    ).rejects.toMatchObject({ httpStatus: 404 });
    await expect(
      recalculateDraftPricing(draftA.id, {
        actor: actorOrgOwner,
        registrationRepository: repo,
        rateLimiter: createInMemoryRateLimiter(),
        correlationId: "d1000000-0000-4000-8000-000000000007",
        nowUtc,
      }),
    ).rejects.toMatchObject({ httpStatus: 403 });

    // 6. Explicit recalculateDraftPricing refreshes snapshot atomically to tierQuotaNext (3200), then no-op on repeat
    const refreshed = await recalculateDraftPricing(draftA.id, {
      actor: actorA,
      registrationRepository: repo,
      rateLimiter: createInMemoryRateLimiter(),
      correlationId: "d1000000-0000-4000-8000-000000000008",
      nowUtc,
    });
    expect(refreshed.changed).toBe(true);
    expect(refreshed.previousPriceTierId).toBe(IDS.tierQuotaLow);
    expect(refreshed.previousTotalCents).toBe(2150);
    expect(refreshed.isFree).toBe(false);
    expect(refreshed.registration.priceTierId).toBe(IDS.tierQuotaNext);
    expect(refreshed.registration.pricing).toEqual({
      unitAmountCents: 3000,
      feeCents: 200,
      totalCents: 3200,
      currency: "EUR",
    });
    expect(refreshed.registration.priceChangedSinceDraft).toBe(false);

    const refreshedNoop = await recalculateDraftPricing(draftA.id, {
      actor: actorA,
      registrationRepository: repo,
      rateLimiter: createInMemoryRateLimiter(),
      correlationId: "d1000000-0000-4000-8000-000000000009",
      nowUtc,
    });
    expect(refreshedNoop.changed).toBe(false);
    expect(refreshedNoop.registration.updatedAtUtc).toBe(refreshed.registration.updatedAtUtc);

    // 7. POST /review now passes with refreshed tierQuotaNext
    const reviewOk = await executeSubmitReviewStepRoute(
      mutReq(
        `/api/v1/registrations/${draftA.id}/review`,
        "POST",
        {
          acceptEventRegulation: true,
          regulationConsentVersion: "reg-v1",
          knownPriceTierId: IDS.tierQuotaNext,
        },
        "d1000000-0000-4000-8000-000000000010",
      ),
      draftA.id,
      {
        actor: actorA,
        registrationRepository: repo,
        rateLimiter: createInMemoryRateLimiter(),
        appUrl: APP_URL,
        nowUtc,
      },
    );
    expect(reviewOk.status).toBe(200);

    // 8. Exhausted modality tiers return 409 NO_ACTIVE_PRICE_TIER on both POST /drafts and PATCH /modality
    const startExhausted = await executeStartRegistrationDraftRoute(
      mutReq(
        "/api/v1/registrations/drafts",
        "POST",
        { eventId: IDS.evOpen, eventModalityId: IDS.modAllExhausted },
        "d1000000-0000-4000-8000-000000000011",
      ),
      {
        actor: actorA,
        registrationRepository: repo,
        rateLimiter: createInMemoryRateLimiter(),
        appUrl: APP_URL,
        nowUtc,
      },
    );
    expect(startExhausted.status).toBe(409);
    expect(OakErrorEnvelopeSchema.parse(startExhausted.body).code).toBe("NO_ACTIVE_PRICE_TIER");

    const patchExhausted = await executeUpdateDraftModalityRoute(
      mutReq(
        `/api/v1/registrations/${draftA.id}/modality`,
        "PATCH",
        { eventModalityId: IDS.modAllExhausted },
        "d1000000-0000-4000-8000-000000000012",
      ),
      draftA.id,
      {
        actor: actorA,
        registrationRepository: repo,
        rateLimiter: createInMemoryRateLimiter(),
        appUrl: APP_URL,
        nowUtc,
      },
    );
    expect(patchExhausted.status).toBe(409);
    expect(OakErrorEnvelopeSchema.parse(patchExhausted.body).code).toBe("NO_ACTIVE_PRICE_TIER");

    // 9. New draft created by athleteD directly gets tierQuotaNext (3200), skipping exhausted tierQuotaLow
    const draftD = RegistrationDetailResponseSchema.parse(
      (
        await executeStartRegistrationDraftRoute(
          mutReq(
            "/api/v1/registrations/drafts",
            "POST",
            { eventId: IDS.evOpen, eventModalityId: IDS.modQuota },
            "d1000000-0000-4000-8000-000000000013",
          ),
          {
            actor: actorFor(IDS.athleteD),
            registrationRepository: repo,
            rateLimiter: createInMemoryRateLimiter(),
            appUrl: APP_URL,
            nowUtc,
          },
        )
      ).body,
    );
    expect(draftD.priceTierId).toBe(IDS.tierQuotaNext);
    expect(draftD.pricing.totalCents).toBe(3200);

    // 10. Free tier refresh reports isFree = true
    const draftFree = RegistrationDetailResponseSchema.parse(
      (
        await executeStartRegistrationDraftRoute(
          mutReq(
            "/api/v1/registrations/drafts",
            "POST",
            { eventId: IDS.evOpen, eventModalityId: IDS.modFree },
            "d1000000-0000-4000-8000-000000000014",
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
    const refreshedFree = await recalculateDraftPricing(draftFree.id, {
      actor: actorA,
      registrationRepository: repo,
      rateLimiter: createInMemoryRateLimiter(),
      correlationId: "d1000000-0000-4000-8000-000000000015",
      nowUtc,
    });
    expect(refreshedFree.isFree).toBe(true);
    expect(refreshedFree.changed).toBe(false);

    // 11. Verify oak_change_draft_modality claims restoration on UPDATE failure & audit_logs have 0 PII
    await withSystemBypassTx(
      {
        scope: "MIGRATION_OR_SEED",
        correlationId: "99000000-0000-4000-8000-000000000103",
        reason: "Install temporary trigger for claim restoration verification",
      },
      async (tx) => {
        await tx.query(`
          CREATE OR REPLACE FUNCTION public.test_fail_pricing_reg_update()
          RETURNS TRIGGER LANGUAGE plpgsql AS $$
          BEGIN
            RAISE EXCEPTION 'TEST_INDUCED_PRICING_UPDATE_FAILURE' USING ERRCODE = 'P0001';
          END;
          $$;
        `);
        await tx.query(`
          CREATE TRIGGER test_fail_pricing_reg_update_trg
            BEFORE UPDATE ON public.registrations
            FOR EACH ROW
            EXECUTE FUNCTION public.test_fail_pricing_reg_update();
        `);
      },
      executor,
    );

    await withRlsContext(
      { kind: "authenticated", userId: IDS.athleteA },
      async (tx) => {
        const before = await tx.query<{ claims: string | null }>(
          "SELECT current_setting('request.jwt.claims', true) AS claims",
        );
        await tx.query("SAVEPOINT sp_pricing_fail");
        let caught = "";
        try {
          await tx.query("SELECT * FROM public.oak_change_draft_modality($1::uuid, $2::uuid)", [
            draftA.id,
            IDS.modDraftIgnore,
          ]);
        } catch (error) {
          caught = getPgError(error).message;
          await tx.query("ROLLBACK TO SAVEPOINT sp_pricing_fail");
        }
        await tx.query("RELEASE SAVEPOINT sp_pricing_fail");
        expect(caught).toContain("TEST_INDUCED_PRICING_UPDATE_FAILURE");

        const after = await tx.query<{ claims: string | null }>(
          "SELECT current_setting('request.jwt.claims', true) AS claims",
        );
        expect(after.rows[0]?.claims).toBe(before.rows[0]?.claims);
        expect(after.rows[0]?.claims).not.toContain("SYSTEM_COMPENSATION");
      },
      executor,
    );

    const audits = await withSystemBypassTx(
      {
        scope: "MIGRATION_OR_SEED",
        correlationId: "99000000-0000-4000-8000-000000000104",
        reason: "Verify 0 PII and single REGISTRATION_MODALITY_UPDATED on refresh + no-op",
      },
      (tx) =>
        tx.query<{ action: string; metadata_safe: Record<string, unknown> }>(
          "SELECT action, metadata_safe FROM public.audit_logs",
        ),
      executor,
    );
    expect(audits.rows.filter((r) => r.action === "REGISTRATION_MODALITY_UPDATED")).toHaveLength(1);
    for (const row of audits.rows) {
      expect(inspectAuditMetadataViolations(row.metadata_safe)).toHaveLength(0);
    }
  });
});
