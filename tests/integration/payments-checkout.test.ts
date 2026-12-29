import { PGlite } from "@electric-sql/pglite";
import { afterEach, describe, expect, it, vi } from "vitest";
import { listMigrationFiles } from "../../scripts/db/with-ephemeral-pg";
import { createInMemoryRateLimiter, type ActorContext } from "@/modules/identity";
import {
  createPgPaymentRepository,
  executeInitiateCheckoutRoute,
  type StripeCheckoutGateway,
} from "@/modules/payments";
import { createPgRegistrationRepository } from "@/modules/registration";
import {
  createPgliteDbExecutor,
  withRlsContext,
  type DbExecutor,
} from "@/shared/infrastructure/db";
import { withSystemBypassTx } from "@/shared/infrastructure/db/admin-client";

const openExecutors: DbExecutor[] = [];

const IDS = {
  org1: "17000000-0000-4000-8000-000000000001",
  athleteA: "27000000-0000-4000-8000-000000000001",
  athleteB: "27000000-0000-4000-8000-000000000002",
  adminUser: "27000000-0000-4000-8000-000000000003",
  deletedAthlete: "27000000-0000-4000-8000-000000000004",
  eventOpen: "37000000-0000-4000-8000-000000000001",
  eventClosed: "37000000-0000-4000-8000-000000000002",
  modPaid: "47000000-0000-4000-8000-000000000001",
  modFree: "47000000-0000-4000-8000-000000000002",
  modClosed: "47000000-0000-4000-8000-000000000003",
  tierPaid: "57000000-0000-4000-8000-000000000001",
  tierFree: "57000000-0000-4000-8000-000000000002",
  tierClosed: "57000000-0000-4000-8000-000000000003",
  regDraftPaid: "67000000-0000-4000-8000-000000000001",
  regPendingFree: "67000000-0000-4000-8000-000000000002",
  regPendingClosed: "67000000-0000-4000-8000-000000000003",
  regPendingExpired: "67000000-0000-4000-8000-000000000004",
  corrId: "97000000-0000-4000-8000-000000000001",
} as const;

const APP_URL = "https://oak-demo.invalid";
const FAKE_TEST_SECRET = ["sk", "test", "synthetic", "int0001"].join("_");
const CLIENT_KEY = "client-int-idemp-key-0001";

const ACTOR_A: ActorContext = {
  authenticated: true,
  userId: IDS.athleteA,
  platformRole: "ATHLETE",
  mfaVerified: false,
  lastAuthAtUtc: "2026-12-29T12:00:00.000Z",
  recentAuthValid: true,
  showProSwitcher: false,
  activeOrganizations: [],
};

const ACTOR_B: ActorContext = {
  authenticated: true,
  userId: IDS.athleteB,
  platformRole: "ATHLETE",
  mfaVerified: false,
  lastAuthAtUtc: "2026-12-29T12:00:00.000Z",
  recentAuthValid: true,
  showProSwitcher: false,
  activeOrganizations: [],
};

async function createSeededDb(): Promise<DbExecutor> {
  const pglite = new PGlite();
  const executor = createPgliteDbExecutor(pglite);
  openExecutors.push(executor);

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

  await withSystemBypassTx(
    {
      scope: "MIGRATION_OR_SEED",
      correlationId: IDS.corrId,
      reason: "Seed P4-005 checkout integration scenario",
    },
    async (tx) => {
      await tx.query(
        `INSERT INTO public.users (id, email, platform_role, mfa_enabled, deleted_at_utc)
         VALUES
           ($1, 'atleta.a@test.oak.invalid', 'ATHLETE', false, NULL),
           ($2, 'atleta.b@test.oak.invalid', 'ATHLETE', false, NULL),
           ($3, 'admin.pay@test.oak.invalid', 'ADMIN', true, NULL),
           ($4, 'deleted.pay@test.oak.invalid', 'ATHLETE', false, '2026-12-01T00:00:00Z')`,
        [IDS.athleteA, IDS.athleteB, IDS.adminUser, IDS.deletedAthlete],
      );

      await tx.query(
        `INSERT INTO public.organizations (id, slug, display_name, municipality, public_contact_email, status)
         VALUES ($1, 'club-sierra-pay', 'Club Sierra Pay', 'Cercedilla', 'club@test.oak.invalid', 'ACTIVE')`,
        [IDS.org1],
      );

      await tx.query(
        `INSERT INTO public.events
           (id, organization_id, slug, title, discipline, status, municipality, location_name, starts_at_utc, registration_closes_at_utc, public_contact_email, published_at_utc)
         VALUES
           ($1, $3, 'trail-pay-open', 'Trail Pago Abierto', 'trail', 'PUBLISHED', 'Cercedilla', 'Dehesas', '2027-06-15T08:00:00Z', '2027-06-10T20:00:00Z', 'ev1@test.oak.invalid', '2026-12-01T00:00:00Z'),
           ($2, $3, 'trail-pay-closed', 'Trail Pago Cerrado', 'trail', 'CLOSED', 'Cercedilla', 'Dehesas', '2027-06-20T08:00:00Z', '2027-06-15T20:00:00Z', 'ev2@test.oak.invalid', '2026-12-01T00:00:00Z')`,
        [IDS.eventOpen, IDS.eventClosed, IDS.org1],
      );

      await tx.query(
        `INSERT INTO public.event_modalities
           (id, event_id, name, distance_meters, elevation_gain_meters, level, time_limit_minutes, capacity_limit, reserved_count)
         VALUES
           ($1, $4, 'Trail 15K Pago', 15000, 450, 'MEDIO', 180, 5, 1),
           ($2, $4, 'Trail 5K Gratis', 5000, 100, 'INICIACION', 90, 5, 1),
           ($3, $5, 'Trail 20K Cerrado', 20000, 600, 'AVANZADO', 240, 5, 1)`,
        [IDS.modPaid, IDS.modFree, IDS.modClosed, IDS.eventOpen, IDS.eventClosed],
      );

      await tx.query(
        `INSERT INTO public.price_tiers
           (id, event_modality_id, label, amount_cents, management_fee_cents, total_cents, valid_from_utc, valid_until_utc, max_quantity)
         VALUES
           ($1, $4, 'General Pago', 2000, 150, 2150, '2026-01-01T00:00:00Z', '2027-06-10T20:00:00Z', 5),
           ($2, $5, 'Gratis', 0, 0, 0, '2026-01-01T00:00:00Z', '2027-06-10T20:00:00Z', 5),
           ($3, $6, 'Cerrado', 2500, 150, 2650, '2026-01-01T00:00:00Z', '2027-06-15T20:00:00Z', 5)`,
        [IDS.tierPaid, IDS.tierFree, IDS.tierClosed, IDS.modPaid, IDS.modFree, IDS.modClosed],
      );

      await tx.query(
        `INSERT INTO public.registrations
           (id, registration_code, user_id, event_id, event_modality_id, price_tier_id, status, unit_amount_cents, fee_cents, total_cents, draft_expires_at_utc, reserved_until_utc)
         VALUES
           ($1, 'OAK-TEST-1001', $5, $6, $7, $8, 'DRAFT', 2000, 150, 2150, now() + INTERVAL '7 days', NULL),
           ($2, 'OAK-TEST-1002', $5, $6, $9, $10, 'PENDING_PAYMENT', 0, 0, 0, now() + INTERVAL '7 days', now() + INTERVAL '15 minutes'),
           ($3, 'OAK-TEST-1003', $5, $11, $12, $13, 'PENDING_PAYMENT', 2500, 150, 2650, now() + INTERVAL '7 days', now() + INTERVAL '15 minutes'),
           ($4, 'OAK-TEST-1004', $14, $6, $7, $8, 'PENDING_PAYMENT', 2000, 150, 2150, now() + INTERVAL '7 days', now() - INTERVAL '1 minute')`,
        [
          IDS.regDraftPaid,
          IDS.regPendingFree,
          IDS.regPendingClosed,
          IDS.regPendingExpired,
          IDS.athleteA,
          IDS.eventOpen,
          IDS.modPaid,
          IDS.tierPaid,
          IDS.modFree,
          IDS.tierFree,
          IDS.eventClosed,
          IDS.modClosed,
          IDS.tierClosed,
          IDS.athleteB,
        ],
      );

      await tx.query(
        `INSERT INTO public.registration_participants (registration_id, full_name, email)
         VALUES ($1, 'Atleta Sintetico A', 'atleta.a@test.oak.invalid')`,
        [IDS.regDraftPaid],
      );

      await tx.query(
        `INSERT INTO public.consent_records (user_id, registration_id, purpose, consent_version, granted, actor_id)
         VALUES ($1, $2, 'EVENT_REGULATION_ACCEPTANCE', 'v1.0', true, $1)`,
        [IDS.athleteA, IDS.regDraftPaid],
      );
    },
    executor,
  );

  return executor;
}

function makeCheckoutRequest(): Request {
  return new Request(`${APP_URL}/api/v1/registrations/${IDS.regDraftPaid}/checkout`, {
    method: "POST",
    headers: {
      origin: APP_URL,
      "content-type": "application/json",
      "idempotency-key": CLIENT_KEY,
      "x-correlation-id": IDS.corrId,
    },
    body: JSON.stringify({ knownPriceTierId: IDS.tierPaid }),
  });
}

afterEach(async () => {
  while (openExecutors.length > 0) {
    const ex = openExecutors.pop();
    if (ex) {
      await ex.close();
    }
  }
});

describe("P4-005 payment checkout RPCs & end-to-end checkout route", () => {
  it("enforces least-privilege grants, authz (no ADMIN/deleted/anon/runtime/cross-tenant) and validation guards across all 3 RPCs", async () => {
    const executor = await createSeededDb();

    for (const fn of [
      `SELECT * FROM public.oak_create_or_reuse_payment_attempt('${IDS.regDraftPaid}'::uuid, '${IDS.tierPaid}'::uuid)`,
      `SELECT * FROM public.oak_attach_payment_checkout_session('${IDS.regDraftPaid}'::uuid, '88000000-0000-4000-8000-000000000001'::uuid, 'cs_test_abc_123')`,
      `SELECT * FROM public.oak_fail_payment_and_release_checkout_hold('${IDS.regDraftPaid}'::uuid, '88000000-0000-4000-8000-000000000001'::uuid, NULL)`,
    ]) {
      await expect(
        withRlsContext({ kind: "anonymous" }, async (tx) => tx.query(fn), executor),
      ).rejects.toThrow(/permission denied/i);

      await expect(
        executor.transaction(async (tx) => {
          await tx.query("SET LOCAL ROLE oak_app_runtime");
          await tx.query(fn);
        }),
      ).rejects.toThrow(/permission denied/i);

      for (const deniedUser of [IDS.adminUser, IDS.deletedAthlete, IDS.athleteB]) {
        await expect(
          withRlsContext(
            { kind: "authenticated", userId: deniedUser },
            async (tx) => tx.query(fn),
            executor,
          ),
        ).rejects.toThrow(/OAK_FORBIDDEN/);
      }
    }

    await expect(
      withRlsContext(
        { kind: "authenticated", userId: IDS.athleteA },
        async (tx) =>
          tx.query(`SELECT * FROM public.oak_create_or_reuse_payment_attempt($1::uuid, $2::uuid)`, [
            IDS.regPendingFree,
            IDS.tierFree,
          ]),
        executor,
      ),
    ).rejects.toThrow(/OAK_FREE_MUST_CONFIRM_DIRECTLY/);

    await expect(
      withRlsContext(
        { kind: "authenticated", userId: IDS.athleteB },
        async (tx) =>
          tx.query(`SELECT * FROM public.oak_create_or_reuse_payment_attempt($1::uuid, $2::uuid)`, [
            IDS.regPendingExpired,
            IDS.tierPaid,
          ]),
        executor,
      ),
    ).rejects.toThrow(/OAK_HOLD_EXPIRED/);

    await expect(
      withRlsContext(
        { kind: "authenticated", userId: IDS.athleteA },
        async (tx) =>
          tx.query(`SELECT * FROM public.oak_create_or_reuse_payment_attempt($1::uuid, $2::uuid)`, [
            IDS.regDraftPaid,
            IDS.tierPaid,
          ]),
        executor,
      ),
    ).rejects.toThrow(/OAK_TERMINAL_OR_INVALID_TRANSITION/);

    await expect(
      withRlsContext(
        { kind: "authenticated", userId: IDS.athleteA },
        async (tx) =>
          tx.query(`SELECT * FROM public.oak_create_or_reuse_payment_attempt($1::uuid, $2::uuid)`, [
            IDS.regPendingClosed,
            IDS.tierClosed,
          ]),
        executor,
      ),
    ).rejects.toThrow(/OAK_EVENT_NOT_OPEN/);

    await expect(
      withRlsContext(
        { kind: "authenticated", userId: IDS.athleteA },
        async (tx) =>
          tx.query(`SELECT * FROM public.oak_create_or_reuse_payment_attempt($1::uuid, $2::uuid)`, [
            IDS.regPendingClosed,
            IDS.tierPaid,
          ]),
        executor,
      ),
    ).rejects.toThrow(/OAK_PRICE_TIER_CHANGED/);

    await expect(
      withRlsContext(
        { kind: "authenticated", userId: IDS.athleteA },
        async (tx) =>
          tx.query(
            `SELECT * FROM public.oak_attach_payment_checkout_session($1::uuid, '88000000-0000-4000-8000-000000000001'::uuid, 'cs_live_forbidden')`,
            [IDS.regPendingClosed],
          ),
        executor,
      ),
    ).rejects.toThrow(/OAK_INVALID_ARGUMENT/);
  });

  it("handles end-to-end 201 create -> replay -> config 503 before TX1 -> TX_COMP -> monotonic attempt:2 -> in-flight 503", async () => {
    const executor = await createSeededDb();
    const registrationRepository = createPgRegistrationRepository(executor);
    const paymentRepository = createPgPaymentRepository(executor);

    // 1. Fail-closed Stripe config BEFORE TX1 leaves registration in DRAFT with 0 payments.
    const configFailRes = await executeInitiateCheckoutRoute(
      makeCheckoutRequest(),
      IDS.regDraftPaid,
      {
        actor: ACTOR_A,
        appUrl: APP_URL,
        appEnv: "staging",
        rateLimiter: createInMemoryRateLimiter(),
        registrationRepository,
        paymentRepository,
        resolveConfig: () => ({ ok: false, reason: "missing_or_invalid_secret_key" }),
      },
    );
    expect(configFailRes.status).toBe(503);
    const draftAfterConfigFail = await executor.query<{ status: string }>(
      "SELECT status FROM public.registrations WHERE id = $1",
      [IDS.regDraftPaid],
    );
    expect(draftAfterConfigFail.rows[0]?.status).toBe("DRAFT");
    const payAfterConfigFail = await executor.query(
      "SELECT id FROM public.payments WHERE registration_id = $1",
      [IDS.regDraftPaid],
    );
    expect(payAfterConfigFail.rows).toHaveLength(0);

    // 2. Provider failure on attempt 1 executes TX_COMP, restores claims, emits 2 SYSTEM_COMPENSATION audits.
    const failingGw: StripeCheckoutGateway = {
      createCheckoutSession: vi.fn(async () => {
        throw new Error("network down");
      }),
      retrieveCheckoutSession: vi.fn(),
      expireCheckoutSession: vi.fn(),
    };
    const failRes = await executeInitiateCheckoutRoute(makeCheckoutRequest(), IDS.regDraftPaid, {
      actor: ACTOR_A,
      appUrl: APP_URL,
      appEnv: "staging",
      rateLimiter: createInMemoryRateLimiter(),
      registrationRepository,
      paymentRepository,
      resolveConfig: () => ({ ok: true, secretKey: FAKE_TEST_SECRET, appOrigin: APP_URL }),
      gateway: failingGw,
    });
    expect(failRes.status).toBe(503);

    const afterCompReg = await executor.query<{ status: string; reserved_until_utc: Date | null }>(
      "SELECT status, reserved_until_utc FROM public.registrations WHERE id = $1",
      [IDS.regDraftPaid],
    );
    expect(afterCompReg.rows[0]?.status).toBe("DRAFT");
    expect(afterCompReg.rows[0]?.reserved_until_utc).toBeNull();

    const afterCompMod = await executor.query<{ reserved_count: number }>(
      "SELECT reserved_count FROM public.event_modalities WHERE id = $1",
      [IDS.modPaid],
    );
    expect(afterCompMod.rows[0]?.reserved_count).toBe(1);

    const compAudits = await executor.query<{
      action: string;
      actor_role: string;
      actor_id: string | null;
      metadata_safe: Record<string, unknown>;
    }>(
      `SELECT action, actor_role, actor_id, metadata_safe
         FROM public.audit_logs
        WHERE action IN ('PAYMENT_ATTEMPT_CREATED', 'PAYMENT_FAILED', 'REGISTRATION_RESERVATION_RELEASED')
        ORDER BY created_at_utc ASC, action ASC`,
    );
    expect(compAudits.rows.map((r) => r.action)).toEqual([
      "PAYMENT_ATTEMPT_CREATED",
      "PAYMENT_FAILED",
      "REGISTRATION_RESERVATION_RELEASED",
    ]);
    expect(compAudits.rows[0]?.actor_role).toBe("ATHLETE");
    expect(compAudits.rows[1]?.actor_role).toBe("SYSTEM_COMPENSATION");
    expect(compAudits.rows[1]?.actor_id).toBeNull();
    expect(compAudits.rows[2]?.actor_role).toBe("SYSTEM_COMPENSATION");
    expect(compAudits.rows[2]?.actor_id).toBeNull();
    expect(JSON.stringify(compAudits.rows)).not.toContain(CLIENT_KEY);
    expect(JSON.stringify(compAudits.rows)).not.toContain("atleta.a@test.oak.invalid");

    // 3. Retry succeeds on attempt:2, attaches cs_test_int_002, idempotent replay returns 201, cross-tenant gets 403.
    const okGw: StripeCheckoutGateway = {
      createCheckoutSession: vi.fn(async () => ({
        id: "cs_test_int_002",
        status: "open",
        mode: "payment",
        livemode: false,
        currency: "eur",
        amountTotal: 2150,
        url: "https://checkout.stripe.com/c/pay/cs_test_int_002",
      })),
      retrieveCheckoutSession: vi.fn(async () => ({
        id: "cs_test_int_002",
        status: "open",
        mode: "payment",
        livemode: false,
        currency: "eur",
        amountTotal: 2150,
        url: "https://checkout.stripe.com/c/pay/cs_test_int_002",
      })),
      expireCheckoutSession: vi.fn(async () => undefined),
    };

    const okRes = await executeInitiateCheckoutRoute(makeCheckoutRequest(), IDS.regDraftPaid, {
      actor: ACTOR_A,
      appUrl: APP_URL,
      appEnv: "staging",
      rateLimiter: createInMemoryRateLimiter(),
      registrationRepository,
      paymentRepository,
      resolveConfig: () => ({ ok: true, secretKey: FAKE_TEST_SECRET, appOrigin: APP_URL }),
      gateway: okGw,
    });
    expect(okRes.status).toBe(201);
    const createdAttemptArg = vi.mocked(okGw.createCheckoutSession).mock.calls[0]?.[0];
    expect(createdAttemptArg?.idempotencyKey).toBe(`reg:${IDS.regDraftPaid}:attempt:2`);

    const replayRes = await executeInitiateCheckoutRoute(makeCheckoutRequest(), IDS.regDraftPaid, {
      actor: ACTOR_A,
      appUrl: APP_URL,
      appEnv: "staging",
      rateLimiter: createInMemoryRateLimiter(),
      registrationRepository,
      paymentRepository,
      resolveConfig: () => ({ ok: true, secretKey: FAKE_TEST_SECRET, appOrigin: APP_URL }),
      gateway: okGw,
    });
    expect(replayRes.status).toBe(201);
    expect(okGw.createCheckoutSession).toHaveBeenCalledTimes(1);
    expect(okGw.retrieveCheckoutSession).toHaveBeenCalledTimes(1);

    const crossTenantRes = await executeInitiateCheckoutRoute(
      makeCheckoutRequest(),
      IDS.regDraftPaid,
      {
        actor: ACTOR_B,
        appUrl: APP_URL,
        appEnv: "staging",
        rateLimiter: createInMemoryRateLimiter(),
        registrationRepository,
        paymentRepository,
        resolveConfig: () => ({ ok: true, secretKey: FAKE_TEST_SECRET, appOrigin: APP_URL }),
        gateway: okGw,
      },
    );
    // Cross-user Athlete B under FORCE RLS gets 404 anti-enumeration (direct RPC verified 42501 above).
    expect(crossTenantRes.status).toBe(404);

    // 4. Attach RPC is idempotent on same session and rejects mismatch with 23505 OAK_PAYMENT_SESSION_MISMATCH.
    const payRow = await executor.query<{ id: string }>(
      "SELECT id FROM public.payments WHERE registration_id = $1 AND status = 'CREATED'",
      [IDS.regDraftPaid],
    );
    const activePaymentId = payRow.rows[0]!.id;

    await withRlsContext(
      { kind: "authenticated", userId: IDS.athleteA },
      async (tx) => {
        const prevClaims = (
          await tx.query<{ claims: string | null }>(
            "SELECT current_setting('request.jwt.claims', true) AS claims",
          )
        ).rows[0]?.claims;

        const same = await tx.query<{ already_attached: boolean }>(
          `SELECT already_attached FROM public.oak_attach_payment_checkout_session($1::uuid, $2::uuid, 'cs_test_int_002')`,
          [IDS.regDraftPaid, activePaymentId],
        );
        expect(same.rows[0]?.already_attached).toBe(true);

        // TX_COMP is an idempotent no-op when provider_checkout_session_id IS NOT NULL.
        const noop = await tx.query<{ released: boolean; payment_failed: boolean }>(
          `SELECT released, payment_failed FROM public.oak_fail_payment_and_release_checkout_hold($1::uuid, $2::uuid, $3::uuid)`,
          [IDS.regDraftPaid, activePaymentId, IDS.corrId],
        );
        expect(noop.rows[0]).toEqual({ released: false, payment_failed: false });

        const afterClaims = (
          await tx.query<{ claims: string | null }>(
            "SELECT current_setting('request.jwt.claims', true) AS claims",
          )
        ).rows[0]?.claims;
        expect(afterClaims).toBe(prevClaims);
      },
      executor,
    );

    await expect(
      withRlsContext(
        { kind: "authenticated", userId: IDS.athleteA },
        async (tx) =>
          tx.query(
            `SELECT * FROM public.oak_attach_payment_checkout_session($1::uuid, $2::uuid, 'cs_test_different_999')`,
            [IDS.regDraftPaid, activePaymentId],
          ),
        executor,
      ),
    ).rejects.toThrow(/OAK_PAYMENT_SESSION_MISMATCH/);

    // 5. Event closed replay succeeds if CREATED exists; REQUIRES_ACTION / SUCCEEDED block new checkout.
    await withSystemBypassTx(
      {
        scope: "MIGRATION_OR_SEED",
        correlationId: IDS.corrId,
        reason: "Insert CREATED payment on closed event for replay check",
      },
      async (tx) => {
        await tx.query(
          `INSERT INTO public.payments
             (registration_id, status, amount_cents, currency, idempotency_key, provider_checkout_session_id)
           VALUES ($1, 'CREATED', 2650, 'EUR', $2, 'cs_test_closed_replay')`,
          [IDS.regPendingClosed, `reg:${IDS.regPendingClosed}:attempt:1`],
        );
      },
      executor,
    );
    const closedReplay = await withRlsContext(
      { kind: "authenticated", userId: IDS.athleteA },
      async (tx) =>
        tx.query<{ reused_attempt: boolean; provider_checkout_session_id: string }>(
          `SELECT reused_attempt, provider_checkout_session_id
             FROM public.oak_create_or_reuse_payment_attempt($1::uuid, $2::uuid)`,
          [IDS.regPendingClosed, IDS.tierClosed],
        ),
      executor,
    );
    expect(closedReplay.rows[0]).toEqual({
      reused_attempt: true,
      provider_checkout_session_id: "cs_test_closed_replay",
    });

    await withSystemBypassTx(
      {
        scope: "SYSTEM_WEBHOOK",
        correlationId: IDS.corrId,
        reason: "Verify REQUIRES_ACTION conflict and SUCCEEDED settlement block",
      },
      async (tx) => {
        await tx.query(
          `UPDATE public.payments SET status = 'REQUIRES_ACTION' WHERE registration_id = $1`,
          [IDS.regPendingClosed],
        );
      },
      executor,
    );
    await expect(
      withRlsContext(
        { kind: "authenticated", userId: IDS.athleteA },
        async (tx) =>
          tx.query(`SELECT * FROM public.oak_create_or_reuse_payment_attempt($1::uuid, $2::uuid)`, [
            IDS.regPendingClosed,
            IDS.tierClosed,
          ]),
        executor,
      ),
    ).rejects.toThrow(/OAK_PAYMENT_REQUIRES_ACTION/);

    await withSystemBypassTx(
      {
        scope: "SYSTEM_WEBHOOK",
        correlationId: IDS.corrId,
        reason: "Transition to SUCCEEDED to verify settled block",
      },
      async (tx) => {
        await tx.query(
          `UPDATE public.payments SET status = 'SUCCEEDED', succeeded_at_utc = now() WHERE registration_id = $1`,
          [IDS.regPendingClosed],
        );
      },
      executor,
    );
    await expect(
      withRlsContext(
        { kind: "authenticated", userId: IDS.athleteA },
        async (tx) =>
          tx.query(`SELECT * FROM public.oak_create_or_reuse_payment_attempt($1::uuid, $2::uuid)`, [
            IDS.regPendingClosed,
            IDS.tierClosed,
          ]),
        executor,
      ),
    ).rejects.toThrow(/OAK_PAYMENT_ALREADY_SETTLED/);
  });

  it("restores request.jwt.claims cleanly on TX_COMP and keeps TX_COMP no-op when another DRAFT exists or claims forged", async () => {
    const executor = await createSeededDb();
    let paymentId = "";

    await withSystemBypassTx(
      {
        scope: "MIGRATION_OR_SEED",
        correlationId: IDS.corrId,
        reason: "Seed unattached CREATED payment for TX_COMP claims & no-op check",
      },
      async (tx) => {
        const payRes = await tx.query<{ id: string }>(
          `INSERT INTO public.payments (registration_id, status, amount_cents, currency, idempotency_key)
           VALUES ($1, 'CREATED', 2650, 'EUR', $2)
           RETURNING id`,
          [IDS.regPendingClosed, `reg:${IDS.regPendingClosed}:attempt:1`],
        );
        paymentId = payRes.rows[0]!.id;

        // Insert another DRAFT for same (user_id, event_modality_id) -> TX_COMP must be a no-op!
        await tx.query(
          `INSERT INTO public.registrations
             (registration_code, user_id, event_id, event_modality_id, price_tier_id, status, unit_amount_cents, fee_cents, total_cents, draft_expires_at_utc)
           VALUES ('OAK-TEST-1999', $1, $2, $3, $4, 'DRAFT', 2500, 150, 2650, now() + INTERVAL '7 days')`,
          [IDS.athleteA, IDS.eventClosed, IDS.modClosed, IDS.tierClosed],
        );
      },
      executor,
    );

    await withRlsContext(
      { kind: "authenticated", userId: IDS.athleteA },
      async (tx) => {
        const res = await tx.query<{ released: boolean; payment_failed: boolean }>(
          `SELECT released, payment_failed
             FROM public.oak_fail_payment_and_release_checkout_hold($1::uuid, $2::uuid, $3::uuid)`,
          [IDS.regPendingClosed, paymentId, IDS.corrId],
        );
        expect(res.rows[0]).toEqual({ released: false, payment_failed: false });
      },
      executor,
    );

    // Forged SYSTEM_COMPENSATION claim still denied for cross-tenant athleteB
    await expect(
      withRlsContext(
        { kind: "authenticated", userId: IDS.athleteB },
        async (tx) => {
          await tx.query(
            `SELECT set_config('request.jwt.claims', json_build_object('sub', $1::text, 'role', 'service_role', 'scope', 'SYSTEM_COMPENSATION')::text, true)`,
            [IDS.athleteB],
          );
          await tx.query(
            `SELECT * FROM public.oak_fail_payment_and_release_checkout_hold($1::uuid, $2::uuid, $3::uuid)`,
            [IDS.regPendingClosed, paymentId, IDS.corrId],
          );
        },
        executor,
      ),
    ).rejects.toThrow(/OAK_FORBIDDEN/);
  });
});
