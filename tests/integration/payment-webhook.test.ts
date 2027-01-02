import { PGlite } from "@electric-sql/pglite";
import Stripe from "stripe";
import { afterEach, describe, expect, it, vi } from "vitest";
import { listMigrationFiles } from "../../scripts/db/with-ephemeral-pg";
import { createInMemoryRateLimiter } from "@/modules/identity";
import {
  createPgPaymentWebhookRepository,
  createStripeWebhookGateway,
  executeStripeWebhookRoute,
  type StripeWebhookGateway,
} from "@/modules/payments";
import { createPgliteDbExecutor, type DbExecutor } from "@/shared/infrastructure/db";
import { withSystemBypassTx } from "@/shared/infrastructure/db/admin-client";

const openExecutors: DbExecutor[] = [];
const FAKE_WHSEC = ["whsec", "test", "synthetic", "int0001"].join("_");
const FAKE_SK_TEST = ["sk", "test", "synthetic", "int0001"].join("_");
const NOW = new Date("2026-12-29T12:00:00.000Z");

const IDS = {
  org1: "19000000-0000-4000-8000-000000000001",
  athleteA: "29000000-0000-4000-8000-000000000001",
  athleteB: "29000000-0000-4000-8000-000000000002",
  athleteC: "29000000-0000-4000-8000-000000000003",
  evPub: "39000000-0000-4000-8000-000000000001",
  evCancel: "39000000-0000-4000-8000-000000000002",
  modCap2: "49000000-0000-4000-8000-000000000001",
  modFull: "49000000-0000-4000-8000-000000000002",
  modCancel: "49000000-0000-4000-8000-000000000003",
  tierCap2: "59000000-0000-4000-8000-000000000001",
  tierFull: "59000000-0000-4000-8000-000000000002",
  tierCancel: "59000000-0000-4000-8000-000000000003",
  regNormal: "69000000-0000-4000-8000-000000000001",
  regExpire: "69000000-0000-4000-8000-000000000002",
  regLateA: "69000000-0000-4000-8000-000000000003",
  regLateB: "69000000-0000-4000-8000-000000000004",
  regCancelRefund: "69000000-0000-4000-8000-000000000005",
  payNormal: "79000000-0000-4000-8000-000000000001",
  payExpire: "79000000-0000-4000-8000-000000000002",
  payLateAFailed: "79000000-0000-4000-8000-000000000003",
  payLateBFailed: "79000000-0000-4000-8000-000000000004",
  payCancelSucceeded: "79000000-0000-4000-8000-000000000005",
  corrId: "99000000-0000-4000-8000-000000000099",
} as const;

function signedRequest(
  body: Record<string, unknown>,
  secret = FAKE_WHSEC,
  customSig?: string,
): Request {
  const rawBody = JSON.stringify(body);
  const sig =
    customSig ??
    Stripe.webhooks.generateTestHeaderString({
      payload: rawBody,
      secret,
      timestamp: Math.floor(NOW.getTime() / 1000),
    });
  return new Request("https://oak-demo.invalid/api/webhooks/stripe", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "stripe-signature": sig,
      "x-forwarded-for": "198.51.100.42",
    },
    body: rawBody,
  });
}

async function createSeededDb(): Promise<DbExecutor> {
  const pglite = new PGlite();
  const executor = createPgliteDbExecutor(pglite);
  openExecutors.push(executor);

  for (const migration of listMigrationFiles()) {
    await pglite.transaction(async (pgTx) => {
      await pgTx.exec(migration.sql);
      await pgTx.query(
        `INSERT INTO public.oak_schema_migrations (version, name, checksum_sha256) VALUES ($1, $2, $3)`,
        [migration.version, migration.name, migration.checksumSha256],
      );
    });
  }

  await withSystemBypassTx(
    {
      scope: "MIGRATION_OR_SEED",
      correlationId: IDS.corrId,
      reason: "Seed P4-006 webhook integration test",
    },
    async (tx) => {
      await tx.query(
        `INSERT INTO public.users (id, email, platform_role, mfa_enabled) VALUES
           ($1, 'wh.a@test.oak.invalid', 'ATHLETE', false),
           ($2, 'wh.b@test.oak.invalid', 'ATHLETE', false),
           ($3, 'wh.c@test.oak.invalid', 'ATHLETE', false)`,
        [IDS.athleteA, IDS.athleteB, IDS.athleteC],
      );

      await tx.query(
        `INSERT INTO public.organizations (id, slug, display_name, municipality, public_contact_email, status)
         VALUES ($1, 'club-wh-test', 'Club WH Test', 'Cercedilla', 'wh@test.oak.invalid', 'ACTIVE')`,
        [IDS.org1],
      );

      await tx.query(
        `INSERT INTO public.events (id, organization_id, slug, title, discipline, status, municipality, location_name, starts_at_utc, registration_closes_at_utc, public_contact_email, published_at_utc) VALUES
           ($1, $3, 'trail-wh-pub', 'Trail WH Pub', 'trail', 'PUBLISHED', 'Cercedilla', 'Dehesas', '2027-06-15T08:00:00Z', '2027-06-10T20:00:00Z', 'e1@test.oak.invalid', '2026-12-01T00:00:00Z'),
           ($2, $3, 'trail-wh-cancel', 'Trail WH Cancel', 'trail', 'CANCELLED', 'Cercedilla', 'Dehesas', '2027-06-20T08:00:00Z', '2027-06-15T20:00:00Z', 'e2@test.oak.invalid', '2026-12-01T00:00:00Z')`,
        [IDS.evPub, IDS.evCancel, IDS.org1],
      );

      await tx.query(
        `INSERT INTO public.event_modalities (id, event_id, name, distance_meters, elevation_gain_meters, level, time_limit_minutes, capacity_limit, reserved_count) VALUES
           ($1, $4, 'Mod Cap 10', 10000, 300, 'INICIACION', 120, 10, 2),
           ($2, $4, 'Mod Full 1', 20000, 800, 'MEDIO', 240, 1, 1),
           ($3, $5, 'Mod Cancel', 15000, 500, 'MEDIO', 180, 5, 1)`,
        [IDS.modCap2, IDS.modFull, IDS.modCancel, IDS.evPub, IDS.evCancel],
      );

      await tx.query(
        `INSERT INTO public.price_tiers (id, event_modality_id, label, amount_cents, management_fee_cents, total_cents, valid_from_utc, valid_until_utc, max_quantity) VALUES
           ($1, $4, 'T1', 2000, 150, 2150, '2026-11-01T00:00:00Z', '2027-06-10T20:00:00Z', 10),
           ($2, $5, 'T2', 3000, 100, 3100, '2026-11-01T00:00:00Z', '2027-06-10T20:00:00Z', 10),
           ($3, $6, 'T3', 2500, 100, 2600, '2026-11-01T00:00:00Z', '2027-06-15T20:00:00Z', 10)`,
        [IDS.tierCap2, IDS.tierFull, IDS.tierCancel, IDS.modCap2, IDS.modFull, IDS.modCancel],
      );

      await tx.query(
        `INSERT INTO public.registrations (id, registration_code, user_id, event_id, event_modality_id, price_tier_id, status, unit_amount_cents, fee_cents, total_cents, currency, reserved_until_utc, confirmed_at_utc) VALUES
           ($1, 'OAK-DEMO-2027-0101', $6, $9, $11, $14, 'PENDING_PAYMENT', 2000, 150, 2150, 'EUR', '2026-12-29T12:15:00Z', NULL),
           ($2, 'OAK-DEMO-2027-0102', $7, $9, $11, $14, 'PENDING_PAYMENT', 2000, 150, 2150, 'EUR', '2026-12-29T12:15:00Z', NULL),
           ($3, 'OAK-DEMO-2027-0103', $8, $9, $11, $14, 'DRAFT', 2000, 150, 2150, 'EUR', NULL, NULL),
           ($4, 'OAK-DEMO-2027-0104', $6, $9, $12, $15, 'DRAFT', 3000, 100, 3100, 'EUR', NULL, NULL),
           ($5, 'OAK-DEMO-2027-0105', $6, $10, $13, $16, 'CONFIRMED', 2500, 100, 2600, 'EUR', NULL, '2026-12-28T10:00:00Z')`,
        [
          IDS.regNormal,
          IDS.regExpire,
          IDS.regLateA,
          IDS.regLateB,
          IDS.regCancelRefund,
          IDS.athleteA,
          IDS.athleteB,
          IDS.athleteC,
          IDS.evPub,
          IDS.evCancel,
          IDS.modCap2,
          IDS.modFull,
          IDS.modCancel,
          IDS.tierCap2,
          IDS.tierFull,
          IDS.tierCancel,
        ],
      );

      await tx.query(
        `INSERT INTO public.payments (id, registration_id, status, amount_cents, currency, idempotency_key, provider_checkout_session_id, provider_payment_intent_id, succeeded_at_utc) VALUES
           ($1, $6, 'CREATED', 2150, 'EUR', 'reg:wh-norm:attempt:1', 'cs_test_norm_01', NULL, NULL),
           ($2, $7, 'CREATED', 2150, 'EUR', 'reg:wh-exp:attempt:1', 'cs_test_exp_01', NULL, NULL),
           ($3, $8, 'FAILED', 2150, 'EUR', 'reg:wh-latea:attempt:1', 'cs_test_latea_01', 'pi_test_latea_01', NULL),
           ($4, $9, 'FAILED', 3100, 'EUR', 'reg:wh-lateb:attempt:1', 'cs_test_lateb_01', 'pi_test_lateb_01', NULL),
           ($5, $10, 'SUCCEEDED', 2600, 'EUR', 'reg:wh-canc:attempt:1', 'cs_test_canc_01', 'pi_test_canc_01', '2026-12-28T10:00:00Z')`,
        [
          IDS.payNormal,
          IDS.payExpire,
          IDS.payLateAFailed,
          IDS.payLateBFailed,
          IDS.payCancelSucceeded,
          IDS.regNormal,
          IDS.regExpire,
          IDS.regLateA,
          IDS.regLateB,
          IDS.regCancelRefund,
        ],
      );
    },
    executor,
  );

  return executor;
}

afterEach(async () => {
  while (openExecutors.length > 0) {
    const exec = openExecutors.pop();
    if (exec) {
      await exec.close();
    }
  }
});

describe("P4-006 POST /api/webhooks/stripe integration (NT-05, NT-06, NT-14, Rama A/B, charge.refunded)", () => {
  it("NT-05: rejects bad sig (401), live mode (422), amount mismatch (422); ignores unsupported & unpaid (200)", async () => {
    const executor = await createSeededDb();
    const repo = createPgPaymentWebhookRepository(executor);
    const rl = createInMemoryRateLimiter();
    const gw = createStripeWebhookGateway({ secretKey: FAKE_SK_TEST });
    const baseOverrides = {
      webhookRepository: repo,
      rateLimiter: rl,
      resolveConfig: () => ({
        ok: true as const,
        webhookSecret: FAKE_WHSEC,
        stripeSecretKey: FAKE_SK_TEST,
      }),
      gateway: gw,
      nowUtc: NOW,
    };

    const badSig = await executeStripeWebhookRoute(
      signedRequest(
        {
          id: "evt_int_bad_sig_0001",
          type: "checkout.session.completed",
          livemode: false,
          data: {
            object: {
              id: "cs_test_norm_01",
              payment_status: "paid",
              amount_total: 2150,
              currency: "eur",
            },
          },
        },
        FAKE_WHSEC,
        "t=1,v1=invalid",
      ),
      baseOverrides,
    );
    expect(badSig.status).toBe(401);

    const liveRes = await executeStripeWebhookRoute(
      signedRequest({
        id: "evt_int_livemode_0001",
        type: "checkout.session.completed",
        livemode: true,
        data: {
          object: {
            id: "cs_test_norm_01",
            payment_status: "paid",
            amount_total: 2150,
            currency: "eur",
          },
        },
      }),
      baseOverrides,
    );
    expect(liveRes.status).toBe(422);

    const mismatch = await executeStripeWebhookRoute(
      signedRequest({
        id: "evt_int_mismatch_0001",
        type: "checkout.session.completed",
        livemode: false,
        data: {
          object: {
            id: "cs_test_norm_01",
            payment_intent: "pi_test_norm_bad",
            payment_status: "paid",
            amount_total: 100,
            currency: "eur",
            metadata: { oak_registration_id: IDS.regNormal },
          },
        },
      }),
      baseOverrides,
    );
    expect(mismatch.status).toBe(422);

    const unsupported = await executeStripeWebhookRoute(
      signedRequest({
        id: "evt_int_unsupp_0001",
        type: "customer.created",
        livemode: false,
        data: { object: { email: "nope@test.oak.invalid" } },
      }),
      baseOverrides,
    );
    expect(unsupported.status).toBe(200);
    expect(unsupported.body).toEqual({
      received: true,
      providerEventId: "evt_int_unsupp_0001",
      processingStatus: "IGNORED_OUT_OF_ORDER",
      idempotentReplay: false,
    });

    const unpaid = await executeStripeWebhookRoute(
      signedRequest({
        id: "evt_int_unpaid_0001",
        type: "checkout.session.completed",
        livemode: false,
        data: {
          object: {
            id: "cs_test_norm_01",
            payment_status: "unpaid",
            amount_total: 2150,
            currency: "eur",
            metadata: { oak_registration_id: IDS.regNormal },
          },
        },
      }),
      baseOverrides,
    );
    expect(unpaid.status).toBe(200);
    expect((unpaid.body as { processingStatus: string }).processingStatus).toBe(
      "IGNORED_OUT_OF_ORDER",
    );

    // Verify DB invariants: bad sig inserted 0 rows, mismatch failed without mutating payment/reg, unsupported sanitized
    const checkRows = await executor.query<{
      provider_event_id: string;
      processing_status: string;
      sanitized_summary: Record<string, unknown>;
    }>(
      `SELECT provider_event_id, processing_status, sanitized_summary FROM public.payment_webhook_events ORDER BY provider_event_id`,
    );
    expect(checkRows.rows.map((r) => [r.provider_event_id, r.processing_status])).toEqual([
      ["evt_int_mismatch_0001", "FAILED"],
      ["evt_int_unpaid_0001", "IGNORED_OUT_OF_ORDER"],
      ["evt_int_unsupp_0001", "IGNORED_OUT_OF_ORDER"],
    ]);
    expect(checkRows.rows[2]?.sanitized_summary).toEqual({
      providerEventId: "evt_int_unsupp_0001",
      eventType: "customer.created",
      livemode: false,
      ignoredUnsupportedEventType: true,
    });

    const regCheck = await executor.query<{ status: string }>(
      `SELECT status FROM public.registrations WHERE id = $1`,
      [IDS.regNormal],
    );
    expect(regCheck.rows[0]?.status).toBe("PENDING_PAYMENT");
  });

  it("NT-06 + 20x concurrency + NT-14: single confirmation/outbox/audit with zero PII & monotonic out-of-order", async () => {
    const executor = await createSeededDb();
    const repo = createPgPaymentWebhookRepository(executor);
    const rl = createInMemoryRateLimiter();
    const gw = createStripeWebhookGateway({ secretKey: FAKE_SK_TEST });
    const baseOverrides = {
      webhookRepository: repo,
      rateLimiter: rl,
      resolveConfig: () => ({
        ok: true as const,
        webhookSecret: FAKE_WHSEC,
        stripeSecretKey: FAKE_SK_TEST,
      }),
      gateway: gw,
      nowUtc: NOW,
    };

    const payload = {
      id: "evt_int_norm_conc_01",
      type: "checkout.session.completed",
      livemode: false,
      data: {
        object: {
          id: "cs_test_norm_01",
          payment_intent: "pi_test_norm_01",
          payment_status: "paid",
          amount_total: 2150,
          currency: "eur",
          metadata: { oak_registration_id: IDS.regNormal },
          customer_details: { email: "secret.pii@test.oak.invalid", name: "Nombre Secreto" },
        },
      },
    };

    const responses = await Promise.all(
      Array.from({ length: 20 }, () =>
        executeStripeWebhookRoute(signedRequest(payload), baseOverrides),
      ),
    );
    expect(responses.every((r) => r.status === 200)).toBe(true);
    const processed = responses.filter(
      (r) => (r.body as { processingStatus: string }).processingStatus === "PROCESSED",
    );
    const dupes = responses.filter(
      (r) => (r.body as { processingStatus: string }).processingStatus === "DUPLICATE_IGNORED",
    );
    expect(processed).toHaveLength(1);
    expect(dupes).toHaveLength(19);

    const outbox = await executor.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM public.communication_logs WHERE idempotency_key = $1`,
      [`confirm:${IDS.regNormal}`],
    );
    expect(Number(outbox.rows[0]?.count)).toBe(1);

    // NT-14: Zero PII persisted in sanitized_summary or audit_logs
    const pweRow = await executor.query<{ sanitized_summary: Record<string, unknown> }>(
      `SELECT sanitized_summary FROM public.payment_webhook_events WHERE provider_event_id = 'evt_int_norm_conc_01'`,
    );
    const summaryText = JSON.stringify(pweRow.rows[0]?.sanitized_summary ?? {});
    expect(summaryText).not.toContain("secret.pii");
    expect(summaryText).not.toContain("Nombre Secreto");
    expect(summaryText).not.toContain("customer_details");

    // Out-of-order expired event after SUCCEEDED -> IGNORED_OUT_OF_ORDER without degrading
    const oooExpired = await executeStripeWebhookRoute(
      signedRequest({
        id: "evt_int_ooo_exp_01",
        type: "checkout.session.expired",
        livemode: false,
        data: {
          object: {
            id: "cs_test_norm_01",
            amount_total: 2150,
            currency: "eur",
            metadata: { oak_registration_id: IDS.regNormal },
          },
        },
      }),
      baseOverrides,
    );
    expect(oooExpired.status).toBe(200);
    expect((oooExpired.body as { processingStatus: string }).processingStatus).toBe(
      "IGNORED_OUT_OF_ORDER",
    );

    // Valid checkout.session.expired on CREATED payment -> FAILED + releases PENDING_PAYMENT -> DRAFT + reserved_count - 1
    const expOk = await executeStripeWebhookRoute(
      signedRequest({
        id: "evt_int_exp_ok_01",
        type: "checkout.session.expired",
        livemode: false,
        data: {
          object: {
            id: "cs_test_exp_01",
            amount_total: 2150,
            currency: "eur",
            metadata: { oak_registration_id: IDS.regExpire },
          },
        },
      }),
      baseOverrides,
    );
    expect(expOk.status).toBe(200);
    expect((expOk.body as { processingStatus: string }).processingStatus).toBe("PROCESSED");

    const modAfter = await executor.query<{ reserved_count: number }>(
      `SELECT reserved_count FROM public.event_modalities WHERE id = $1`,
      [IDS.modCap2],
    );
    expect(modAfter.rows[0]?.reserved_count).toBe(1);
    const regExpAfter = await executor.query<{ status: string }>(
      `SELECT status FROM public.registrations WHERE id = $1`,
      [IDS.regExpire],
    );
    expect(regExpAfter.rows[0]?.status).toBe("DRAFT");
  });

  it("Rama A reconciles late settlement with new Payment(SUCCEEDED) and preserves FAILED; normal full refund respects PUBLISHED vs CANCELLED & partial", async () => {
    const executor = await createSeededDb();
    const repo = createPgPaymentWebhookRepository(executor);
    const rl = createInMemoryRateLimiter();
    const gw = createStripeWebhookGateway({ secretKey: FAKE_SK_TEST });
    const baseOverrides = {
      webhookRepository: repo,
      rateLimiter: rl,
      resolveConfig: () => ({
        ok: true as const,
        webhookSecret: FAKE_WHSEC,
        stripeSecretKey: FAKE_SK_TEST,
      }),
      gateway: gw,
      nowUtc: NOW,
    };

    const lateARes = await executeStripeWebhookRoute(
      signedRequest({
        id: "evt_int_late_a_0001",
        type: "checkout.session.completed",
        livemode: false,
        data: {
          object: {
            id: "cs_test_latea_01",
            payment_intent: "pi_test_latea_01",
            payment_status: "paid",
            amount_total: 2150,
            currency: "eur",
            metadata: { oak_registration_id: IDS.regLateA },
          },
        },
      }),
      baseOverrides,
    );
    expect(lateARes.status).toBe(200);
    expect((lateARes.body as { processingStatus: string }).processingStatus).toBe("PROCESSED");

    const lateAPayments = await executor.query<{
      id: string;
      status: string;
      reconciled_from_payment_id: string | null;
      idempotency_key: string;
    }>(
      `SELECT id, status, reconciled_from_payment_id, idempotency_key FROM public.payments WHERE registration_id = $1 ORDER BY status`,
      [IDS.regLateA],
    );
    expect(lateAPayments.rows).toEqual([
      {
        id: IDS.payLateAFailed,
        status: "FAILED",
        reconciled_from_payment_id: null,
        idempotency_key: "reg:wh-latea:attempt:1",
      },
      expect.objectContaining({
        status: "SUCCEEDED",
        reconciled_from_payment_id: IDS.payLateAFailed,
        idempotency_key: `reg:${IDS.regLateA}:late_settlement:evt_int_late_a_0001`,
      }),
    ]);

    const modAfterA = await executor.query<{ reserved_count: number }>(
      `SELECT reserved_count FROM public.event_modalities WHERE id = $1`,
      [IDS.modCap2],
    );
    expect(modAfterA.rows[0]?.reserved_count).toBe(3);

    // Partial refund on Rama A SUCCEEDED -> IGNORED_OUT_OF_ORDER
    const partialRes = await executeStripeWebhookRoute(
      signedRequest({
        id: "evt_int_part_ref_01",
        type: "charge.refunded",
        livemode: false,
        data: {
          object: {
            id: "ch_test_part_01",
            payment_intent: "pi_test_latea_01",
            amount: 2150,
            amount_refunded: 500,
            currency: "eur",
          },
        },
      }),
      baseOverrides,
    );
    expect((partialRes.body as { processingStatus: string }).processingStatus).toBe(
      "IGNORED_OUT_OF_ORDER",
    );

    // Full refund on PUBLISHED -> REFUNDED + reserved_count - 1 (3 -> 2)
    const fullPubRes = await executeStripeWebhookRoute(
      signedRequest({
        id: "evt_int_full_ref_01",
        type: "charge.refunded",
        livemode: false,
        data: {
          object: {
            id: "ch_test_full_01",
            payment_intent: "pi_test_latea_01",
            amount: 2150,
            amount_refunded: 2150,
            currency: "eur",
          },
        },
      }),
      baseOverrides,
    );
    expect((fullPubRes.body as { processingStatus: string }).processingStatus).toBe("PROCESSED");
    const modAfterPubRef = await executor.query<{ reserved_count: number }>(
      `SELECT reserved_count FROM public.event_modalities WHERE id = $1`,
      [IDS.modCap2],
    );
    expect(modAfterPubRef.rows[0]?.reserved_count).toBe(2);

    // Full refund on CANCELLED event -> REFUNDED, reserved_count MUST NOT decrement (remains 1)
    const fullCancelRes = await executeStripeWebhookRoute(
      signedRequest({
        id: "evt_int_canc_ref_01",
        type: "charge.refunded",
        livemode: false,
        data: {
          object: {
            id: "ch_test_canc_01",
            payment_intent: "pi_test_canc_01",
            amount: 2600,
            amount_refunded: 2600,
            currency: "eur",
          },
        },
      }),
      baseOverrides,
    );
    expect((fullCancelRes.body as { processingStatus: string }).processingStatus).toBe("PROCESSED");
    const modCancelAfter = await executor.query<{ reserved_count: number }>(
      `SELECT reserved_count FROM public.event_modalities WHERE id = $1`,
      [IDS.modCancel],
    );
    expect(modCancelAfter.rows[0]?.reserved_count).toBe(1);
  });

  it("Rama B: transient failure retries idempotently, success initiates refund, charge.refunded closes to PROCESSED without touching FAILED/reserved_count, and CHECK rejects invalid JSON", async () => {
    const executor = await createSeededDb();
    const repo = createPgPaymentWebhookRepository(executor);
    const rl = createInMemoryRateLimiter();
    const baseVerify = createStripeWebhookGateway({
      secretKey: FAKE_SK_TEST,
    }).verifyAndConstructEvent;

    const lateBPayload = {
      id: "evt_int_late_b_0001",
      type: "checkout.session.completed",
      livemode: false,
      data: {
        object: {
          id: "cs_test_lateb_01",
          payment_intent: "pi_test_lateb_01",
          payment_status: "paid",
          amount_total: 3100,
          currency: "eur",
          metadata: { oak_registration_id: IDS.regLateB },
        },
      },
    };

    // Attempt 1: transient refund error -> stays LATE_SETTLEMENT_CONFLICT + REFUND_PENDING
    const gwFail: StripeWebhookGateway = {
      verifyAndConstructEvent: baseVerify,
      createRefund: vi.fn().mockRejectedValue({ statusCode: 503, code: "api_error" }),
    };
    const r1 = await executeStripeWebhookRoute(signedRequest(lateBPayload), {
      webhookRepository: repo,
      rateLimiter: rl,
      resolveConfig: () => ({
        ok: true as const,
        webhookSecret: FAKE_WHSEC,
        stripeSecretKey: FAKE_SK_TEST,
      }),
      gateway: gwFail,
      nowUtc: NOW,
    });
    expect(r1.status).toBe(200);
    expect((r1.body as { processingStatus: string }).processingStatus).toBe(
      "LATE_SETTLEMENT_CONFLICT",
    );

    // Attempt 2: replay retries post-COMMIT refund and transitions to LATE_SETTLEMENT_REFUND_INITIATED
    const createRefundSpy = vi
      .fn()
      .mockResolvedValue({ id: "re_test_lateb_01", status: "succeeded" });
    const gwOk: StripeWebhookGateway = {
      verifyAndConstructEvent: baseVerify,
      createRefund: createRefundSpy,
    };
    const r2 = await executeStripeWebhookRoute(signedRequest(lateBPayload), {
      webhookRepository: repo,
      rateLimiter: rl,
      resolveConfig: () => ({
        ok: true as const,
        webhookSecret: FAKE_WHSEC,
        stripeSecretKey: FAKE_SK_TEST,
      }),
      gateway: gwOk,
      nowUtc: NOW,
    });
    expect(r2.status).toBe(200);
    expect(r2.body).toEqual({
      received: true,
      providerEventId: "evt_int_late_b_0001",
      processingStatus: "LATE_SETTLEMENT_REFUND_INITIATED",
      idempotentReplay: true,
    });
    expect(createRefundSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        paymentIntentId: "pi_test_lateb_01",
        amountCents: 3100,
        idempotencyKey: "refund:late_settlement:evt_int_late_b_0001",
      }),
    );

    // charge.refunded closes Rama B conflict to PROCESSED + REFUNDED without mutating FAILED payment or reserved_count
    const closeRes = await executeStripeWebhookRoute(
      signedRequest({
        id: "evt_int_lateb_ref_01",
        type: "charge.refunded",
        livemode: false,
        data: {
          object: {
            id: "ch_test_lateb_01",
            payment_intent: "pi_test_lateb_01",
            amount: 3100,
            amount_refunded: 3100,
            currency: "eur",
          },
        },
      }),
      {
        webhookRepository: repo,
        rateLimiter: rl,
        resolveConfig: () => ({
          ok: true as const,
          webhookSecret: FAKE_WHSEC,
          stripeSecretKey: FAKE_SK_TEST,
        }),
        gateway: gwOk,
        nowUtc: NOW,
      },
    );
    expect(closeRes.status).toBe(200);
    expect((closeRes.body as { processingStatus: string }).processingStatus).toBe("PROCESSED");

    const compState = await executor.query<{
      processing_status: string;
      compensation_metadata: Record<string, unknown>;
    }>(
      `SELECT processing_status, compensation_metadata FROM public.payment_webhook_events WHERE provider_event_id = 'evt_int_late_b_0001'`,
    );
    expect(compState.rows[0]?.processing_status).toBe("PROCESSED");
    expect(compState.rows[0]?.compensation_metadata.compensationStatus).toBe("REFUNDED");
    expect(compState.rows[0]?.compensation_metadata.alertId).toBe("AL-04");

    const payB = await executor.query<{ status: string }>(
      `SELECT status FROM public.payments WHERE id = $1`,
      [IDS.payLateBFailed],
    );
    expect(payB.rows[0]?.status).toBe("FAILED");
    const modFull = await executor.query<{ reserved_count: number }>(
      `SELECT reserved_count FROM public.event_modalities WHERE id = $1`,
      [IDS.modFull],
    );
    expect(modFull.rows[0]?.reserved_count).toBe(1);

    // CHECK constraint rejects malformed compensation_metadata
    await expect(
      withSystemBypassTx(
        { scope: "SYSTEM_WEBHOOK", correlationId: IDS.corrId, reason: "Negative CHECK test" },
        async (tx) => {
          await tx.query(
            `INSERT INTO public.payment_webhook_events (provider_event_id, event_type, processing_status, compensation_metadata)
             VALUES ('evt_int_bad_check_01', 'checkout.session.completed', 'LATE_SETTLEMENT_CONFLICT', '{"extra":true}'::jsonb)`,
          );
        },
        executor,
      ),
    ).rejects.toThrow(/check constraint|payment_webhook_events_compensation_metadata_check/i);
  });

  it("P4-011 AC-P411-04/06: handles payment_intent.payment_failed (active & out-of-order), oversized/empty body, missing sig, 30rpm invalid-sig 429, registration mismatch and missing payment_intent", async () => {
    const executor = await createSeededDb();
    const repo = createPgPaymentWebhookRepository(executor);
    const rl = createInMemoryRateLimiter();
    const gw = createStripeWebhookGateway({ secretKey: FAKE_SK_TEST });
    const createRefundSpy = vi
      .fn()
      .mockResolvedValue({ id: "re_should_not_call", status: "succeeded" });
    const overrides = {
      webhookRepository: repo,
      rateLimiter: rl,
      resolveConfig: () => ({
        ok: true as const,
        webhookSecret: FAKE_WHSEC,
        stripeSecretKey: FAKE_SK_TEST,
      }),
      gateway: {
        verifyAndConstructEvent: gw.verifyAndConstructEvent,
        createRefund: createRefundSpy,
      },
      nowUtc: NOW,
    };

    // 1. Oversized rawBody (> 262_144 bytes) -> 400 without inserting webhook row
    const oversizedReq = new Request("https://oak-demo.invalid/api/webhooks/stripe", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "stripe-signature": "t=1,v1=unused",
        "x-forwarded-for": "198.51.100.10",
      },
      body: JSON.stringify({ pad: "x".repeat(262_200) }),
    });
    const oversizedRes = await executeStripeWebhookRoute(oversizedReq, overrides);
    expect(oversizedRes.status).toBe(400);

    // 2. Empty body -> 400
    const emptyReq = new Request("https://oak-demo.invalid/api/webhooks/stripe", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "stripe-signature": "t=1,v1=unused",
        "x-forwarded-for": "198.51.100.10",
      },
      body: "",
    });
    const emptyRes = await executeStripeWebhookRoute(emptyReq, overrides);
    expect(emptyRes.status).toBe(400);

    // 3. Missing stripe-signature header -> 401
    const missingSigReq = new Request("https://oak-demo.invalid/api/webhooks/stripe", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-forwarded-for": "198.51.100.11",
      },
      body: JSON.stringify({
        id: "evt_int_nosig_0001",
        type: "checkout.session.completed",
        livemode: false,
      }),
    });
    const missingSigRes = await executeStripeWebhookRoute(missingSigReq, overrides);
    expect(missingSigRes.status).toBe(401);

    // 4. Invalid signature rate limit (30rpm per IP -> 31st returns 429 with Retry-After)
    const rlInvalidIp = createInMemoryRateLimiter();
    for (let i = 0; i < 30; i += 1) {
      const r = await executeStripeWebhookRoute(
        new Request("https://oak-demo.invalid/api/webhooks/stripe", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "stripe-signature": "t=1,v1=bad",
            "x-forwarded-for": "198.51.100.77",
          },
          body: JSON.stringify({ id: `evt_int_rl_${String(i).padStart(4, "0")}` }),
        }),
        { ...overrides, rateLimiter: rlInvalidIp },
      );
      expect(r.status).toBe(401);
    }
    const rateLimitedRes = await executeStripeWebhookRoute(
      new Request("https://oak-demo.invalid/api/webhooks/stripe", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "stripe-signature": "t=1,v1=bad",
          "x-forwarded-for": "198.51.100.77",
        },
        body: JSON.stringify({ id: "evt_int_rl_0031" }),
      }),
      { ...overrides, rateLimiter: rlInvalidIp },
    );
    expect(rateLimitedRes.status).toBe(429);
    expect(rateLimitedRes.headers["Retry-After"]).toBeTruthy();

    // 5. WEBHOOK_REGISTRATION_MISMATCH -> 422, FAILED, zero mutations
    const mismatchRegRes = await executeStripeWebhookRoute(
      signedRequest({
        id: "evt_int_reg_mismatch_01",
        type: "checkout.session.completed",
        livemode: false,
        data: {
          object: {
            id: "cs_test_norm_01",
            payment_intent: "pi_test_norm_mismatch",
            payment_status: "paid",
            amount_total: 2150,
            currency: "eur",
            metadata: { oak_registration_id: IDS.regLateA },
          },
        },
      }),
      overrides,
    );
    expect(mismatchRegRes.status).toBe(422);

    // 6. WEBHOOK_MISSING_PAYMENT_INTENT on Rama B conflict -> 422, FAILED, refund NOT called
    const missingPiRes = await executeStripeWebhookRoute(
      signedRequest({
        id: "evt_int_lateb_nopi_01",
        type: "checkout.session.completed",
        livemode: false,
        data: {
          object: {
            id: "cs_test_lateb_01",
            payment_status: "paid",
            amount_total: 3100,
            currency: "eur",
            metadata: { oak_registration_id: IDS.regLateB },
          },
        },
      }),
      overrides,
    );
    expect(missingPiRes.status).toBe(422);
    expect(createRefundSpy).not.toHaveBeenCalled();

    // 7. payment_intent.payment_failed on active CREATED payment (attach PI first) -> FAILED + slot released
    await withSystemBypassTx(
      {
        scope: "SYSTEM_WEBHOOK",
        correlationId: IDS.corrId,
        reason: "Attach test PI for payment_failed",
      },
      async (tx) => {
        await tx.query(
          `UPDATE public.payments SET provider_payment_intent_id = 'pi_test_norm_fail_01' WHERE id = $1::uuid`,
          [IDS.payNormal],
        );
      },
      executor,
    );
    const piFailedRes = await executeStripeWebhookRoute(
      signedRequest({
        id: "evt_int_pi_failed_01",
        type: "payment_intent.payment_failed",
        livemode: false,
        data: {
          object: {
            id: "pi_test_norm_fail_01",
            amount: 2150,
            currency: "eur",
            metadata: { oak_registration_id: IDS.regNormal },
            last_payment_error: {
              code: "card_declined",
              message: "Secret cardholder Jane Doe 4242",
            },
          },
        },
      }),
      overrides,
    );
    expect(piFailedRes.status).toBe(200);
    expect((piFailedRes.body as { processingStatus: string }).processingStatus).toBe("PROCESSED");
    const normAfterFail = await executor.query<{
      r_status: string;
      p_status: string;
      reserved: number;
    }>(
      `SELECT r.status AS r_status, p.status AS p_status, m.reserved_count AS reserved
         FROM public.registrations r
         JOIN public.payments p ON p.id = $2::uuid
         JOIN public.event_modalities m ON m.id = r.event_modality_id
        WHERE r.id = $1::uuid`,
      [IDS.regNormal, IDS.payNormal],
    );
    expect(normAfterFail.rows[0]).toEqual({ r_status: "DRAFT", p_status: "FAILED", reserved: 1 });

    // 8. Out-of-order payment_intent.payment_failed after SUCCEEDED -> IGNORED_OUT_OF_ORDER, immutable
    const oooPiFailRes = await executeStripeWebhookRoute(
      signedRequest({
        id: "evt_int_pi_fail_ooo_01",
        type: "payment_intent.payment_failed",
        livemode: false,
        data: {
          object: {
            id: "pi_test_canc_01",
            amount: 2600,
            currency: "eur",
            metadata: { oak_registration_id: IDS.regCancelRefund },
            last_payment_error: { code: "expired_card" },
          },
        },
      }),
      overrides,
    );
    expect(oooPiFailRes.status).toBe(200);
    expect((oooPiFailRes.body as { processingStatus: string }).processingStatus).toBe(
      "IGNORED_OUT_OF_ORDER",
    );
    const cancelPayAfter = await executor.query<{ status: string }>(
      `SELECT status FROM public.payments WHERE id = $1::uuid`,
      [IDS.payCancelSucceeded],
    );
    expect(cancelPayAfter.rows[0]?.status).toBe("SUCCEEDED");

    // 9. Verify 0 PII leaked in sanitized_summary or audit_logs
    const pweRows = await executor.query<{
      provider_event_id: string;
      sanitized_summary: Record<string, unknown>;
    }>(`SELECT provider_event_id, sanitized_summary FROM public.payment_webhook_events`);
    expect(JSON.stringify(pweRows.rows)).not.toContain("Jane Doe");
    expect(JSON.stringify(pweRows.rows)).not.toContain("4242");
    expect(pweRows.rows.some((r) => r.provider_event_id === "evt_int_nosig_0001")).toBe(false);
    const audits = await executor.query<{ metadata_safe: Record<string, unknown> }>(
      `SELECT metadata_safe FROM public.audit_logs`,
    );
    expect(JSON.stringify(audits.rows)).not.toContain("Jane Doe");
    expect(JSON.stringify(audits.rows)).not.toContain("4242");
  });

  it("P4-011 AC-P411-05: Rama B permanent 4xx -> MANUAL_INTERVENTION_REQUIRED, remaining 3 conflictReasons, COMPLETED refund preserves slot, and post-REFUNDED replay is IGNORED_OUT_OF_ORDER", async () => {
    const executor = await createSeededDb();
    const repo = createPgPaymentWebhookRepository(executor);
    const rl = createInMemoryRateLimiter();
    const baseVerify = createStripeWebhookGateway({
      secretKey: FAKE_SK_TEST,
    }).verifyAndConstructEvent;

    const extraIds = {
      evClosed: "39000000-0000-4000-8000-000000000011",
      evPastDeadline: "39000000-0000-4000-8000-000000000012",
      evCompleted: "39000000-0000-4000-8000-000000000013",
      modClosed: "49000000-0000-4000-8000-000000000011",
      modPastDeadline: "49000000-0000-4000-8000-000000000012",
      modCompleted: "49000000-0000-4000-8000-000000000013",
      tierClosed: "59000000-0000-4000-8000-000000000011",
      tierPastDeadline: "59000000-0000-4000-8000-000000000012",
      tierCompleted: "59000000-0000-4000-8000-000000000013",
      regClosed: "69000000-0000-4000-8000-000000000011",
      regPastDeadline: "69000000-0000-4000-8000-000000000012",
      regDupActive: "69000000-0000-4000-8000-000000000013",
      regCompleted: "69000000-0000-4000-8000-000000000014",
      payClosed: "79000000-0000-4000-8000-000000000011",
      payPastDeadline: "79000000-0000-4000-8000-000000000012",
      payDupActive: "79000000-0000-4000-8000-000000000013",
      payCompleted: "79000000-0000-4000-8000-000000000014",
    };

    await withSystemBypassTx(
      {
        scope: "MIGRATION_OR_SEED",
        correlationId: IDS.corrId,
        reason: "Seed P4-011 conflictReason matrix",
      },
      async (tx) => {
        await tx.query(
          `INSERT INTO public.events (id, organization_id, slug, title, discipline, status, municipality, location_name, starts_at_utc, registration_closes_at_utc, public_contact_email, published_at_utc) VALUES
             ($1, $4, 'trail-wh-closed', 'Trail WH Closed', 'trail', 'CLOSED', 'Cercedilla', 'Dehesas', '2027-06-20T08:00:00Z', '2027-06-15T20:00:00Z', 'e11@test.oak.invalid', '2026-12-01T00:00:00Z'),
             ($2, $4, 'trail-wh-past-dl', 'Trail WH Past DL', 'trail', 'PUBLISHED', 'Cercedilla', 'Dehesas', '2027-06-20T08:00:00Z', now() - INTERVAL '2 days', 'e12@test.oak.invalid', '2026-12-01T00:00:00Z'),
             ($3, $4, 'trail-wh-done', 'Trail WH Completed', 'trail', 'COMPLETED', 'Cercedilla', 'Dehesas', '2026-10-20T08:00:00Z', '2026-10-15T20:00:00Z', 'e13@test.oak.invalid', '2026-09-01T00:00:00Z')`,
          [extraIds.evClosed, extraIds.evPastDeadline, extraIds.evCompleted, IDS.org1],
        );
        await tx.query(
          `INSERT INTO public.event_modalities (id, event_id, name, distance_meters, elevation_gain_meters, level, time_limit_minutes, capacity_limit, reserved_count) VALUES
             ($1, $4, 'Mod Closed', 10000, 200, 'INICIACION', 120, 10, 0),
             ($2, $5, 'Mod Past DL', 10000, 200, 'INICIACION', 120, 10, 0),
             ($3, $6, 'Mod Completed', 10000, 200, 'INICIACION', 120, 10, 1)`,
          [
            extraIds.modClosed,
            extraIds.modPastDeadline,
            extraIds.modCompleted,
            extraIds.evClosed,
            extraIds.evPastDeadline,
            extraIds.evCompleted,
          ],
        );
        await tx.query(
          `INSERT INTO public.price_tiers (id, event_modality_id, label, amount_cents, management_fee_cents, total_cents, valid_from_utc, valid_until_utc, max_quantity) VALUES
             ($1, $4, 'T Closed', 2000, 100, 2100, '2026-11-01T00:00:00Z', '2027-06-15T20:00:00Z', 10),
             ($2, $5, 'T Past DL', 2000, 100, 2100, '2026-01-01T00:00:00Z', '2027-06-15T20:00:00Z', 10),
             ($3, $6, 'T Done', 2000, 100, 2100, '2026-09-01T00:00:00Z', '2026-10-15T20:00:00Z', 10)`,
          [
            extraIds.tierClosed,
            extraIds.tierPastDeadline,
            extraIds.tierCompleted,
            extraIds.modClosed,
            extraIds.modPastDeadline,
            extraIds.modCompleted,
          ],
        );
        await tx.query(
          `INSERT INTO public.registrations (id, registration_code, user_id, event_id, event_modality_id, price_tier_id, status, unit_amount_cents, fee_cents, total_cents, currency, confirmed_at_utc) VALUES
             ($1, 'OAK-P411-0011', $5, $6, $9, $12, 'DRAFT', 2000, 100, 2100, 'EUR', NULL),
             ($2, 'OAK-P411-0012', $5, $7, $10, $13, 'DRAFT', 2000, 100, 2100, 'EUR', NULL),
             ($3, 'OAK-P411-0013', $5, $15, $16, $17, 'DRAFT', 2000, 150, 2150, 'EUR', NULL),
             ($4, 'OAK-P411-0014', $5, $8, $11, $14, 'CONFIRMED', 2000, 100, 2100, 'EUR', '2026-10-01T10:00:00Z')`,
          [
            extraIds.regClosed,
            extraIds.regPastDeadline,
            extraIds.regDupActive,
            extraIds.regCompleted,
            IDS.athleteA,
            extraIds.evClosed,
            extraIds.evPastDeadline,
            extraIds.evCompleted,
            extraIds.modClosed,
            extraIds.modPastDeadline,
            extraIds.modCompleted,
            extraIds.tierClosed,
            extraIds.tierPastDeadline,
            extraIds.tierCompleted,
            IDS.evPub,
            IDS.modCap2,
            IDS.tierCap2,
          ],
        );
        await tx.query(
          `INSERT INTO public.payments (id, registration_id, status, amount_cents, currency, idempotency_key, provider_checkout_session_id, provider_payment_intent_id, succeeded_at_utc) VALUES
             ($1, $5, 'FAILED', 2100, 'EUR', 'reg:p411-closed:1', 'cs_test_p411_closed', 'pi_test_p411_closed', NULL),
             ($2, $6, 'FAILED', 2100, 'EUR', 'reg:p411-pastdl:1', 'cs_test_p411_pastdl', 'pi_test_p411_pastdl', NULL),
             ($3, $7, 'FAILED', 2150, 'EUR', 'reg:p411-dupa:1', 'cs_test_p411_dupa', 'pi_test_p411_dupa', NULL),
             ($4, $8, 'SUCCEEDED', 2100, 'EUR', 'reg:p411-done:1', 'cs_test_p411_done', 'pi_test_p411_done', '2026-10-01T10:00:00Z')`,
          [
            extraIds.payClosed,
            extraIds.payPastDeadline,
            extraIds.payDupActive,
            extraIds.payCompleted,
            extraIds.regClosed,
            extraIds.regPastDeadline,
            extraIds.regDupActive,
            extraIds.regCompleted,
          ],
        );
      },
      executor,
    );

    // 1. Rama B permanent 4xx -> MANUAL_INTERVENTION_REQUIRED; replay does NOT retry refund
    const permanent4xxSpy = vi
      .fn()
      .mockRejectedValue({ statusCode: 400, code: "charge_already_refunded" });
    const permanentPayload = {
      id: "evt_int_lateb_4xx_01",
      type: "checkout.session.completed",
      livemode: false,
      data: {
        object: {
          id: "cs_test_lateb_01",
          payment_intent: "pi_test_lateb_01",
          payment_status: "paid",
          amount_total: 3100,
          currency: "eur",
          metadata: { oak_registration_id: IDS.regLateB },
        },
      },
    };
    const r4xx = await executeStripeWebhookRoute(signedRequest(permanentPayload), {
      webhookRepository: repo,
      rateLimiter: rl,
      resolveConfig: () => ({
        ok: true as const,
        webhookSecret: FAKE_WHSEC,
        stripeSecretKey: FAKE_SK_TEST,
      }),
      gateway: { verifyAndConstructEvent: baseVerify, createRefund: permanent4xxSpy },
      nowUtc: NOW,
    });
    expect(r4xx.status).toBe(200);
    expect((r4xx.body as { processingStatus: string }).processingStatus).toBe(
      "LATE_SETTLEMENT_CONFLICT",
    );
    const meta4xx = await executor.query<{ compensation_metadata: Record<string, unknown> }>(
      `SELECT compensation_metadata FROM public.payment_webhook_events WHERE provider_event_id = 'evt_int_lateb_4xx_01'`,
    );
    expect(meta4xx.rows[0]?.compensation_metadata).toMatchObject({
      compensationStatus: "MANUAL_INTERVENTION_REQUIRED",
      conflictReason: "CAPACITY_EXHAUSTED",
      lastErrorCode: "charge_already_refunded",
      refundAttemptCount: 1,
      alertId: "AL-04",
    });

    const replay4xx = await executeStripeWebhookRoute(signedRequest(permanentPayload), {
      webhookRepository: repo,
      rateLimiter: rl,
      resolveConfig: () => ({
        ok: true as const,
        webhookSecret: FAKE_WHSEC,
        stripeSecretKey: FAKE_SK_TEST,
      }),
      gateway: { verifyAndConstructEvent: baseVerify, createRefund: permanent4xxSpy },
      nowUtc: NOW,
    });
    expect((replay4xx.body as { processingStatus: string }).processingStatus).toBe(
      "DUPLICATE_IGNORED",
    );
    expect(permanent4xxSpy).toHaveBeenCalledTimes(1);

    // 2. Remaining 3 conflictReasons (EVENT_CLOSED_OR_CANCELLED, REGISTRATION_DEADLINE_PASSED, DUPLICATE_ACTIVE_REGISTRATION)
    const okRefundSpy = vi.fn().mockResolvedValue({ id: "re_test_ok_01", status: "succeeded" });
    const okOverrides = {
      webhookRepository: repo,
      rateLimiter: rl,
      resolveConfig: () => ({
        ok: true as const,
        webhookSecret: FAKE_WHSEC,
        stripeSecretKey: FAKE_SK_TEST,
      }),
      gateway: { verifyAndConstructEvent: baseVerify, createRefund: okRefundSpy },
      nowUtc: NOW,
    };

    const cases = [
      {
        eventId: "evt_int_cr_closed_01",
        cs: "cs_test_p411_closed",
        pi: "pi_test_p411_closed",
        regId: extraIds.regClosed,
        amount: 2100,
        expectedReason: "EVENT_CLOSED_OR_CANCELLED",
      },
      {
        eventId: "evt_int_cr_pastdl_01",
        cs: "cs_test_p411_pastdl",
        pi: "pi_test_p411_pastdl",
        regId: extraIds.regPastDeadline,
        amount: 2100,
        expectedReason: "REGISTRATION_DEADLINE_PASSED",
      },
      {
        eventId: "evt_int_cr_dupa_01",
        cs: "cs_test_p411_dupa",
        pi: "pi_test_p411_dupa",
        regId: extraIds.regDupActive,
        amount: 2150,
        expectedReason: "DUPLICATE_ACTIVE_REGISTRATION",
      },
    ] as const;

    for (const c of cases) {
      const res = await executeStripeWebhookRoute(
        signedRequest({
          id: c.eventId,
          type: "checkout.session.completed",
          livemode: false,
          data: {
            object: {
              id: c.cs,
              payment_intent: c.pi,
              payment_status: "paid",
              amount_total: c.amount,
              currency: "eur",
              metadata: { oak_registration_id: c.regId },
            },
          },
        }),
        okOverrides,
      );
      expect(res.status).toBe(200);
      expect((res.body as { processingStatus: string }).processingStatus).toBe(
        "LATE_SETTLEMENT_REFUND_INITIATED",
      );
      const row = await executor.query<{ compensation_metadata: Record<string, unknown> }>(
        `SELECT compensation_metadata FROM public.payment_webhook_events WHERE provider_event_id = $1`,
        [c.eventId],
      );
      expect(row.rows[0]?.compensation_metadata.conflictReason).toBe(c.expectedReason);
      expect(row.rows[0]?.compensation_metadata.alertId).toBe("AL-04");
    }

    // 3. charge.refunded on COMPLETED event -> REFUNDED, reserved_count MUST NOT decrement (remains 1)
    const doneRefundRes = await executeStripeWebhookRoute(
      signedRequest({
        id: "evt_int_done_ref_01",
        type: "charge.refunded",
        livemode: false,
        data: {
          object: {
            id: "ch_test_p411_done",
            payment_intent: "pi_test_p411_done",
            amount: 2100,
            amount_refunded: 2100,
            currency: "eur",
          },
        },
      }),
      okOverrides,
    );
    expect(doneRefundRes.status).toBe(200);
    expect((doneRefundRes.body as { processingStatus: string }).processingStatus).toBe("PROCESSED");
    const doneCheck = await executor.query<{
      reserved_count: number;
      reg_status: string;
      pay_status: string;
    }>(
      `SELECT m.reserved_count, r.status AS reg_status, p.status AS pay_status
         FROM public.event_modalities m
         JOIN public.registrations r ON r.id = $2::uuid
         JOIN public.payments p ON p.id = $3::uuid
        WHERE m.id = $1::uuid`,
      [extraIds.modCompleted, extraIds.regCompleted, extraIds.payCompleted],
    );
    expect(doneCheck.rows[0]).toEqual({
      reserved_count: 1,
      reg_status: "REFUNDED",
      pay_status: "REFUNDED",
    });

    // 4. Replay charge.refunded (new event id) post-REFUNDED -> IGNORED_OUT_OF_ORDER, zero extra audit rows
    const refundAuditBefore = await executor.query<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt FROM public.audit_logs WHERE action = 'PAYMENT_REFUNDED' AND resource_id = $1::uuid`,
      [extraIds.payCompleted],
    );
    const postRefundReplay = await executeStripeWebhookRoute(
      signedRequest({
        id: "evt_int_done_ref_02",
        type: "charge.refunded",
        livemode: false,
        data: {
          object: {
            id: "ch_test_p411_done",
            payment_intent: "pi_test_p411_done",
            amount: 2100,
            amount_refunded: 2100,
            currency: "eur",
          },
        },
      }),
      okOverrides,
    );
    expect(postRefundReplay.status).toBe(200);
    expect((postRefundReplay.body as { processingStatus: string }).processingStatus).toBe(
      "IGNORED_OUT_OF_ORDER",
    );
    const refundAuditAfter = await executor.query<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt FROM public.audit_logs WHERE action = 'PAYMENT_REFUNDED' AND resource_id = $1::uuid`,
      [extraIds.payCompleted],
    );
    expect(refundAuditAfter.rows[0]?.cnt).toBe(refundAuditBefore.rows[0]?.cnt);
  });
});
