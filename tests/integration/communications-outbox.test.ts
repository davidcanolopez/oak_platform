import { PGlite } from "@electric-sql/pglite";
import { afterEach, describe, expect, it, vi } from "vitest";
import { seedDeterministicDataset } from "../../scripts/db/seed";
import { listMigrationFiles } from "../../scripts/db/with-ephemeral-pg";
import {
  ConfirmationEmailConfigError,
  createPgCommunicationOutboxRepository,
  dispatchConfirmationEmails,
  type ConfirmationEmailClient,
  type SendConfirmationEmailRequest,
} from "@/modules/communications";
import {
  createPgliteDbExecutor,
  withRlsContext,
  type DbExecutor,
} from "@/shared/infrastructure/db";
import { withSystemBypassTx } from "@/shared/infrastructure/db/admin-client";

const openExecutors: DbExecutor[] = [];

const VALID_TEST_SEED_ENV = {
  APP_ENV: "test",
  DATABASE_URL: "postgresql://oak_app@127.0.0.1:5432/oak_test",
  NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321",
  NEXT_PUBLIC_SUPABASE_ANON_KEY: "synthetic-anon-key-test",
  OAK_ALLOW_DEMO_SEED: "true",
} as const;

const SYNTHETIC_RESEND_KEY = ["re", "oak_int_comm_key_01"].join("_");
const NON_SYNTHETIC_EMAIL = ["corredor", ["oak", "mail", "com"].join(".")].join("@");
const CORR_ID = "99000000-0000-4000-8000-000000000010";
const T0 = new Date("2026-12-30T10:00:00.000Z");

const IDS = {
  org: "19000000-0000-4000-8000-000000000001",
  athleteFree: "29000000-0000-4000-8000-000000000001",
  athletePaid: "29000000-0000-4000-8000-000000000002",
  athleteAnonRp: "29000000-0000-4000-8000-000000000003",
  athleteDeletedUser: "29000000-0000-4000-8000-000000000004",
  athleteDeletedEmail: "29000000-0000-4000-8000-000000000005",
  athleteInvalidEmail: "29000000-0000-4000-8000-000000000006",
  athleteNonSynthetic: "29000000-0000-4000-8000-000000000007",
  athleteNoParticipant: "29000000-0000-4000-8000-000000000008",
  event: "39000000-0000-4000-8000-000000000001",
  modFree: "49000000-0000-4000-8000-000000000001",
  modPaid: "49000000-0000-4000-8000-000000000002",
  tierFree: "59000000-0000-4000-8000-000000000001",
  tierPaid: "59000000-0000-4000-8000-000000000002",
  regFree: "69000000-0000-4000-8000-000000000001",
  regPaid: "69000000-0000-4000-8000-000000000002",
  regDraft: "69000000-0000-4000-8000-000000000003",
  regAnonRp: "69000000-0000-4000-8000-000000000004",
  regDeletedUser: "69000000-0000-4000-8000-000000000005",
  regDeletedEmail: "69000000-0000-4000-8000-000000000006",
  regInvalidEmail: "69000000-0000-4000-8000-000000000007",
  regNonSynthetic: "69000000-0000-4000-8000-000000000008",
  regNoParticipant: "69000000-0000-4000-8000-000000000009",
  payPaid: "79000000-0000-4000-8000-000000000002",
  commBriefing: "89000000-0000-4000-8000-000000000001",
  commNullReg: "89000000-0000-4000-8000-000000000002",
  commDraft: "89000000-0000-4000-8000-000000000003",
  commMismatch: "89000000-0000-4000-8000-000000000004",
  commAnonRp: "89000000-0000-4000-8000-000000000005",
  commDeletedUser: "89000000-0000-4000-8000-000000000006",
  commDeletedEmail: "89000000-0000-4000-8000-000000000007",
  commInvalidEmail: "89000000-0000-4000-8000-000000000008",
  commNonSynthetic: "89000000-0000-4000-8000-000000000009",
  commNoParticipant: "89000000-0000-4000-8000-000000000010",
  commRetry: "89000000-0000-4000-8000-000000000011",
} as const;

async function createMigratedDb(): Promise<DbExecutor> {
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
  return executor;
}

afterEach(async () => {
  while (openExecutors.length > 0) {
    const ex = openExecutors.pop();
    if (ex) {
      await ex.close();
    }
  }
});

describe("P4-010 Confirmation email outbox integration (UC-COM-01 / EVT-COM-01 / AC-J04-08)", () => {
  it("verifies additive columns, CHECK constraints, partial worker index, and leaves seeded SENT rows untouched", async () => {
    const executor = await createMigratedDb();
    await seedDeterministicDataset({ executor, rawEnv: VALID_TEST_SEED_ENV });

    const cols = await executor.query<{ column_name: string }>(
      `SELECT column_name
         FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'communication_logs'
          AND column_name = ANY($1::text[])
        ORDER BY column_name`,
      [
        [
          "attempt_count",
          "claimed_until_utc",
          "last_error_code",
          "next_retry_at_utc",
          "updated_at_utc",
        ],
      ],
    );
    expect(cols.rows.map((r) => r.column_name)).toEqual([
      "attempt_count",
      "claimed_until_utc",
      "last_error_code",
      "next_retry_at_utc",
      "updated_at_utc",
    ]);

    const idx = await executor.query<{ indexname: string }>(
      `SELECT indexname
         FROM pg_indexes
        WHERE schemaname = 'public'
          AND tablename = 'communication_logs'
          AND indexname = 'communication_logs_confirm_pending_worker_idx'`,
    );
    expect(idx.rows).toHaveLength(1);

    const repo = createPgCommunicationOutboxRepository(executor);
    const sendMock = vi.fn<ConfirmationEmailClient["sendConfirmationEmail"]>();
    const result = await dispatchConfirmationEmails({
      repository: repo,
      resolveConfig: () => ({
        ok: true,
        appEnv: "test",
        apiKey: SYNTHETIC_RESEND_KEY,
        from: "avisos@oak-demo.invalid",
        appUrl: "https://staging.oak.example",
      }),
      emailClient: { sendConfirmationEmail: sendMock },
      correlationId: CORR_ID,
      nowUtc: T0,
    });
    expect(result.claimed).toBe(0);
    expect(sendMock).not.toHaveBeenCalled();

    // CHECK constraint blocks invalid last_error_code and negative attempt_count.
    await expect(
      withSystemBypassTx(
        { scope: "MIGRATION_OR_SEED", correlationId: CORR_ID, reason: "CHECK negative test" },
        async (tx) => {
          await tx.query(`UPDATE public.communication_logs SET last_error_code = 'lowercase-bad'`);
        },
        executor,
      ),
    ).rejects.toThrow();

    await expect(
      withSystemBypassTx(
        { scope: "MIGRATION_OR_SEED", correlationId: CORR_ID, reason: "CHECK negative test" },
        async (tx) => {
          await tx.query(`UPDATE public.communication_logs SET attempt_count = -1`);
        },
        executor,
      ),
    ).rejects.toThrow();
  });

  it("dispatches rows created by oak_confirm_free_registration and oak_process_stripe_webhook_event, enforces strict skip order, lease, backoff, CAS immutability, and fail-closed config", async () => {
    const executor = await createMigratedDb();

    await withSystemBypassTx(
      { scope: "MIGRATION_OR_SEED", correlationId: CORR_ID, reason: "Seed P4-010 integration" },
      async (tx) => {
        await tx.query(
          `INSERT INTO public.users (id, email, platform_role, mfa_enabled, deleted_at_utc) VALUES
             ($1, 'free@oak-demo.invalid', 'ATHLETE', false, NULL),
             ($2, 'paid@oak-demo.invalid', 'ATHLETE', false, NULL),
             ($3, 'anon.rp@oak-demo.invalid', 'ATHLETE', false, NULL),
             ($4, 'del.user@oak-demo.invalid', 'ATHLETE', false, '2026-12-20T00:00:00Z'),
             ($5, 'deleted-1234@anon.oak.invalid', 'ATHLETE', false, NULL),
             ($6, 'bad_email@no_tld', 'ATHLETE', false, NULL),
             ($7, $9, 'ATHLETE', false, NULL),
             ($8, 'fallback@oak-demo.invalid', 'ATHLETE', false, NULL)`,
          [
            IDS.athleteFree,
            IDS.athletePaid,
            IDS.athleteAnonRp,
            IDS.athleteDeletedUser,
            IDS.athleteDeletedEmail,
            IDS.athleteInvalidEmail,
            IDS.athleteNonSynthetic,
            IDS.athleteNoParticipant,
            NON_SYNTHETIC_EMAIL,
          ],
        );

        await tx.query(
          `INSERT INTO public.organizations (id, slug, display_name, municipality, public_contact_email, status) VALUES
             ($1, 'club-comm-test', 'Club Comm Test', 'Cercedilla', 'club@oak-demo.invalid', 'ACTIVE')`,
          [IDS.org],
        );

        await tx.query(
          `INSERT INTO public.events (id, organization_id, slug, title, discipline, status, municipality, location_name, starts_at_utc, registration_closes_at_utc, public_contact_email, published_at_utc) VALUES
             ($1, $2, 'trail-comm-test', 'Trail <script>alert(1)</script> Sierra', 'trail', 'PUBLISHED', 'Cercedilla', 'Plaza Mayor', '2027-06-15T08:00:00Z', '2027-06-10T20:00:00Z', 'ev@oak-demo.invalid', '2026-12-01T00:00:00Z')`,
          [IDS.event, IDS.org],
        );

        await tx.query(
          `INSERT INTO public.event_modalities (id, event_id, name, distance_meters, elevation_gain_meters, level, time_limit_minutes, capacity_limit, reserved_count) VALUES
             ($1, $3, 'Promo 5K', 5000, 120, 'INICIACION', 90, 10, 0),
             ($2, $3, 'Trail 21K', 21000, 950, 'MEDIO', 240, 20, 6)`,
          [IDS.modFree, IDS.modPaid, IDS.event],
        );

        await tx.query(
          `INSERT INTO public.price_tiers (id, event_modality_id, label, amount_cents, management_fee_cents, total_cents, valid_from_utc, valid_until_utc, max_quantity) VALUES
             ($1, $3, 'Gratuita 5K', 0, 0, 0, '2026-01-01T00:00:00Z', '2027-06-10T20:00:00Z', 10),
             ($2, $4, 'General 21K', 2000, 150, 2150, '2026-01-01T00:00:00Z', '2027-06-10T20:00:00Z', 20)`,
          [IDS.tierFree, IDS.tierPaid, IDS.modFree, IDS.modPaid],
        );

        await tx.query(
          `INSERT INTO public.registrations (id, registration_code, user_id, event_id, event_modality_id, price_tier_id, status, unit_amount_cents, fee_cents, total_cents, draft_expires_at_utc, reserved_until_utc, confirmed_at_utc) VALUES
             ($1, 'OAK-DEMO-2027-0101', $10, $18, $19, $21, 'DRAFT', 0, 0, 0, '2027-06-01T00:00:00Z', NULL, NULL),
             ($2, 'OAK-DEMO-2027-0102', $11, $18, $20, $22, 'PENDING_PAYMENT', 2000, 150, 2150, NULL, '2027-01-01T00:00:00Z', NULL),
             ($3, 'OAK-DEMO-2027-0103', $11, $18, $19, $21, 'DRAFT', 0, 0, 0, '2027-06-01T00:00:00Z', NULL, NULL),
             ($4, 'OAK-DEMO-2027-0104', $12, $18, $20, $22, 'CONFIRMED', 2000, 150, 2150, NULL, NULL, '2026-12-30T09:00:00Z'),
             ($5, 'OAK-DEMO-2027-0105', $13, $18, $20, $22, 'CONFIRMED', 2000, 150, 2150, NULL, NULL, '2026-12-30T09:00:00Z'),
             ($6, 'OAK-DEMO-2027-0106', $14, $18, $20, $22, 'CONFIRMED', 2000, 150, 2150, NULL, NULL, '2026-12-30T09:00:00Z'),
             ($7, 'OAK-DEMO-2027-0107', $15, $18, $20, $22, 'CONFIRMED', 2000, 150, 2150, NULL, NULL, '2026-12-30T09:00:00Z'),
             ($8, 'OAK-DEMO-2027-0108', $16, $18, $20, $22, 'CONFIRMED', 2000, 150, 2150, NULL, NULL, '2026-12-30T09:00:00Z'),
             ($9, 'OAK-DEMO-2027-0109', $17, $18, $20, $22, 'CONFIRMED', 2000, 150, 2150, NULL, NULL, '2026-12-30T09:00:00Z')`,
          [
            IDS.regFree,
            IDS.regPaid,
            IDS.regDraft,
            IDS.regAnonRp,
            IDS.regDeletedUser,
            IDS.regDeletedEmail,
            IDS.regInvalidEmail,
            IDS.regNonSynthetic,
            IDS.regNoParticipant,
            IDS.athleteFree,
            IDS.athletePaid,
            IDS.athleteAnonRp,
            IDS.athleteDeletedUser,
            IDS.athleteDeletedEmail,
            IDS.athleteInvalidEmail,
            IDS.athleteNonSynthetic,
            IDS.athleteNoParticipant,
            IDS.event,
            IDS.modFree,
            IDS.modPaid,
            IDS.tierFree,
            IDS.tierPaid,
          ],
        );

        await tx.query(
          `INSERT INTO public.registration_participants (registration_id, full_name, email, anonymized_at_utc) VALUES
             ($1, 'Atleta Libre', 'free.participant@oak-demo.invalid', NULL),
             ($2, 'Atleta Pago', 'paid.participant@oak-demo.invalid', NULL),
             ($3, 'Anon Participante', 'bad@no_tld', '2026-12-25T00:00:00Z'),
             ($4, 'Deleted User', 'ok.participant@oak-demo.invalid', NULL),
             ($5, 'Deleted Email', 'deleted-999@anon.oak.invalid', NULL),
             ($6, 'Invalid Email', 'not valid@oak-demo.invalid', NULL),
             ($7, 'No Synth', $8, NULL)`,
          [
            IDS.regFree,
            IDS.regPaid,
            IDS.regAnonRp,
            IDS.regDeletedUser,
            IDS.regDeletedEmail,
            IDS.regInvalidEmail,
            IDS.regNonSynthetic,
            NON_SYNTHETIC_EMAIL,
          ],
        );

        await tx.query(
          `INSERT INTO public.consent_records (user_id, registration_id, purpose, consent_version, granted, actor_id) VALUES
             ($1, $2, 'EVENT_REGULATION_ACCEPTANCE', 'v1.0.0', true, $1)`,
          [IDS.athleteFree, IDS.regFree],
        );

        await tx.query(
          `INSERT INTO public.payments (id, registration_id, status, amount_cents, currency, idempotency_key, provider_checkout_session_id) VALUES
             ($1, $2, 'REQUIRES_ACTION', 2150, 'EUR', 'pay_comm_01', 'cs_test_comm_01')`,
          [IDS.payPaid, IDS.regPaid],
        );

        // Enqueue edge-case rows directly (plus ORGANIZER_BRIEFING that must NEVER be touched).
        await tx.query(
          `INSERT INTO public.communication_logs (id, idempotency_key, registration_id, event_id, recipient_user_id, communication_type, status, template_version, created_at_utc) VALUES
             ($1, 'briefing:batch1:u1', NULL, $10, $11, 'ORGANIZER_BRIEFING', 'PENDING', 'briefing-es-v1.0.0', '2026-12-30T08:00:00Z'),
             ($2, 'confirm:nullreg:01', NULL, $10, $11, 'REGISTRATION_CONFIRMATION', 'PENDING', 'confirm-es-v1.0.0', '2026-12-30T08:01:00Z'),
             ($3, 'confirm:draft:01', $12, $10, $11, 'REGISTRATION_CONFIRMATION', 'PENDING', 'confirm-es-v1.0.0', '2026-12-30T08:02:00Z'),
             ($4, 'confirm:mismatch:01', $13, $10, $11, 'REGISTRATION_CONFIRMATION', 'PENDING', 'confirm-es-v1.0.0', '2026-12-30T08:03:00Z'),
             ($5, 'confirm:anonrp:01', $14, $10, $18, 'REGISTRATION_CONFIRMATION', 'PENDING', 'confirm-es-v1.0.0', '2026-12-30T08:04:00Z'),
             ($6, 'confirm:deluser:01', $15, $10, $19, 'REGISTRATION_CONFIRMATION', 'PENDING', 'confirm-es-v1.0.0', '2026-12-30T08:05:00Z'),
             ($7, 'confirm:delemail:01', $16, $10, $20, 'REGISTRATION_CONFIRMATION', 'PENDING', 'confirm-es-v1.0.0', '2026-12-30T08:06:00Z'),
             ($8, 'confirm:invalidemail:01', $17, $10, $21, 'REGISTRATION_CONFIRMATION', 'PENDING', 'confirm-es-v1.0.0', '2026-12-30T08:07:00Z'),
             ($9, 'confirm:nonsynth:01', $22, $10, $23, 'REGISTRATION_CONFIRMATION', 'PENDING', 'confirm-es-v1.0.0', '2026-12-30T08:08:00Z'),
             ($24, 'confirm:noparticipant:01', $25, $10, $26, 'REGISTRATION_CONFIRMATION', 'PENDING', 'confirm-es-v1.0.0', '2026-12-30T08:09:00Z')`,
          [
            IDS.commBriefing,
            IDS.commNullReg,
            IDS.commDraft,
            IDS.commMismatch,
            IDS.commAnonRp,
            IDS.commDeletedUser,
            IDS.commDeletedEmail,
            IDS.commInvalidEmail,
            IDS.commNonSynthetic,
            IDS.event,
            IDS.athletePaid,
            IDS.regDraft,
            IDS.regAnonRp,
            IDS.regAnonRp,
            IDS.regDeletedUser,
            IDS.regDeletedEmail,
            IDS.regInvalidEmail,
            IDS.athleteAnonRp,
            IDS.athleteDeletedUser,
            IDS.athleteDeletedEmail,
            IDS.athleteInvalidEmail,
            IDS.regNonSynthetic,
            IDS.athleteNonSynthetic,
            IDS.commNoParticipant,
            IDS.regNoParticipant,
            IDS.athleteNoParticipant,
          ],
        );
      },
      executor,
    );

    // 1. Enqueue real confirmation rows via oak_confirm_free_registration & oak_process_stripe_webhook_event.
    await withRlsContext(
      { kind: "authenticated", userId: IDS.athleteFree },
      async (tx) => {
        await tx.query("SELECT * FROM public.oak_confirm_free_registration($1::uuid, $2::uuid)", [
          IDS.regFree,
          IDS.tierFree,
        ]);
      },
      executor,
    );

    await withSystemBypassTx(
      {
        scope: "SYSTEM_WEBHOOK",
        correlationId: CORR_ID,
        reason: "Confirm paid registration via Stripe webhook RPC for P4-010 test",
      },
      async (tx) => {
        await tx.query(
          `SELECT * FROM public.oak_process_stripe_webhook_event(
             'evt_comm_test_0001', 'checkout.session.completed', $1::uuid, $2::jsonb,
             $3::uuid, 'cs_test_comm_01', 'pi_test_comm_01', NULL, 2150, NULL, 'EUR', 'paid', NULL
           )`,
          [
            CORR_ID,
            JSON.stringify({
              providerEventId: "evt_comm_test_0001",
              eventType: "checkout.session.completed",
              livemode: false,
              providerCheckoutSessionId: "cs_test_comm_01",
              providerPaymentIntentId: "pi_test_comm_01",
              providerChargeId: null,
              amountCents: 2150,
              currency: "EUR",
              registrationId: IDS.regPaid,
              paymentAttemptIdempotencyKey: "pay_comm_01",
            }),
            IDS.regPaid,
          ],
        );
      },
      executor,
    );

    const repo = createPgCommunicationOutboxRepository(executor);

    // 2. Fail-closed config check BEFORE claiming: attempt_count must remain 0 and CONFIRMED untouched.
    await expect(
      dispatchConfirmationEmails({
        repository: repo,
        resolveConfig: () => ({ ok: false, reason: "missing_resend_api_key" }),
        correlationId: CORR_ID,
        nowUtc: T0,
      }),
    ).rejects.toBeInstanceOf(ConfirmationEmailConfigError);

    const untouchedCheck = await withSystemBypassTx(
      { scope: "MIGRATION_OR_SEED", correlationId: CORR_ID, reason: "Verify 0 attempts burned" },
      async (tx) =>
        tx.query<{ attempt_count: number; status: string }>(
          `SELECT attempt_count, status FROM public.communication_logs WHERE registration_id = $1::uuid`,
          [IDS.regFree],
        ),
      executor,
    );
    expect(untouchedCheck.rows[0]).toEqual({ attempt_count: 0, status: "PENDING" });

    // 3. First dispatch run: processes edge cases + free + paid + fallback email; blocks non-synthetic without calling Resend.
    const capturedRequests: SendConfirmationEmailRequest[] = [];
    const logs: string[] = [];
    const mockClient: ConfirmationEmailClient = {
      async sendConfirmationEmail(req) {
        capturedRequests.push(req);
        if (req.to === "paid.participant@oak-demo.invalid") {
          return { ok: false, errorCode: "PROVIDER_TIMEOUT", permanent: false };
        }
        return { ok: true, providerMessageId: `resend-ok-${String(capturedRequests.length)}` };
      },
    };

    const run1 = await dispatchConfirmationEmails({
      repository: repo,
      resolveConfig: () => ({
        ok: true,
        appEnv: "test",
        apiKey: SYNTHETIC_RESEND_KEY,
        from: "avisos@oak-demo.invalid",
        appUrl: "https://staging.oak.example",
      }),
      emailClient: mockClient,
      correlationId: CORR_ID,
      nowUtc: T0,
      limit: 20,
      logSink: (line) => logs.push(line),
    });

    // Only fallback, free, paid, non-synthetic were returned from claim (4 eligible rows).
    expect(run1.claimed).toBe(4);
    expect(run1.sent).toBe(2); // fallback + free
    expect(run1.blockedNonSynthetic).toBe(1);
    expect(run1.retried).toBe(1); // paid -> PENDING with backoff 60s
    expect(run1.failedPermanent).toBe(1);
    // Resend was NEVER called for non-synthetic or skipped rows.
    expect(capturedRequests.map((r) => r.to).sort()).toEqual([
      "fallback@oak-demo.invalid",
      "free.participant@oak-demo.invalid",
      "paid.participant@oak-demo.invalid",
    ]);
    // HTML XSS escaped & idempotency key confirm:<reg_id>.
    const freeReq = capturedRequests.find((r) => r.to === "free.participant@oak-demo.invalid");
    expect(freeReq?.idempotencyKey).toBe(`confirm:${IDS.regFree}`);
    expect(freeReq?.html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(freeReq?.html).not.toContain("<script>");

    // Verify strict skip error codes in DB and ORGANIZER_BRIEFING untouched.
    const statusRows = await withSystemBypassTx(
      { scope: "MIGRATION_OR_SEED", correlationId: CORR_ID, reason: "Inspect outbox outcomes" },
      async (tx) =>
        tx.query<{
          id: string;
          status: string;
          last_error_code: string | null;
          attempt_count: number;
        }>(
          `SELECT id, status, last_error_code, attempt_count FROM public.communication_logs ORDER BY created_at_utc, id`,
        ),
      executor,
    );
    const byId = new Map(statusRows.rows.map((r) => [r.id.toLowerCase(), r]));
    expect(byId.get(IDS.commBriefing)?.status).toBe("PENDING");
    expect(byId.get(IDS.commBriefing)?.attempt_count).toBe(0);
    expect(byId.get(IDS.commNullReg)).toMatchObject({
      status: "FAILED",
      last_error_code: "SKIPPED_NOT_CONFIRMED",
    });
    expect(byId.get(IDS.commDraft)).toMatchObject({
      status: "FAILED",
      last_error_code: "SKIPPED_NOT_CONFIRMED",
    });
    expect(byId.get(IDS.commMismatch)).toMatchObject({
      status: "FAILED",
      last_error_code: "SKIPPED_NOT_CONFIRMED",
    });
    expect(byId.get(IDS.commAnonRp)).toMatchObject({
      status: "FAILED",
      last_error_code: "SKIPPED_ANONYMIZED",
    });
    expect(byId.get(IDS.commDeletedUser)).toMatchObject({
      status: "FAILED",
      last_error_code: "SKIPPED_ANONYMIZED",
    });
    expect(byId.get(IDS.commDeletedEmail)).toMatchObject({
      status: "FAILED",
      last_error_code: "SKIPPED_ANONYMIZED",
    });
    expect(byId.get(IDS.commInvalidEmail)).toMatchObject({
      status: "FAILED",
      last_error_code: "INVALID_RECIPIENT_EMAIL",
    });
    expect(byId.get(IDS.commNonSynthetic)).toMatchObject({
      status: "FAILED",
      last_error_code: "NON_SYNTHETIC_RECIPIENT_BLOCKED",
    });

    // Resend failure MUST NEVER revert registration CONFIRMED or payment SUCCEEDED.
    const regPaidRow = await withSystemBypassTx(
      { scope: "MIGRATION_OR_SEED", correlationId: CORR_ID, reason: "Verify CONFIRMED intact" },
      async (tx) =>
        tx.query<{ reg_status: string; pay_status: string }>(
          `SELECT r.status AS reg_status, p.status AS pay_status
             FROM public.registrations r
             JOIN public.payments p ON p.registration_id = r.id
            WHERE r.id = $1::uuid`,
          [IDS.regPaid],
        ),
      executor,
    );
    expect(regPaidRow.rows[0]).toEqual({ reg_status: "CONFIRMED", pay_status: "SUCCEEDED" });

    // 4. Retry backoff respected: before +60s returns 0 rows; at +60s re-claims attempt 2; test lease blocking & CAS terminal immutability.
    const paidCommId = (
      await withSystemBypassTx(
        { scope: "MIGRATION_OR_SEED", correlationId: CORR_ID, reason: "Get paid comm id" },
        async (tx) =>
          tx.query<{ id: string }>(
            `SELECT id FROM public.communication_logs WHERE registration_id = $1::uuid`,
            [IDS.regPaid],
          ),
        executor,
      )
    ).rows[0]!.id;

    const tooEarly = await repo.claimPendingConfirmations({
      limit: 10,
      maxAttempts: 5,
      leaseSeconds: 60,
      nowUtc: new Date(T0.getTime() + 59_000),
      correlationId: CORR_ID,
    });
    expect(tooEarly).toHaveLength(0);

    const tPlus60 = new Date(T0.getTime() + 60_000);
    const leased = await repo.claimPendingConfirmations({
      limit: 10,
      maxAttempts: 5,
      leaseSeconds: 60,
      nowUtc: tPlus60,
      correlationId: CORR_ID,
    });
    expect(leased).toHaveLength(1);
    expect(leased[0]?.attemptCount).toBe(2);

    // Active lease blocks a second concurrent claim.
    const blockedByLease = await repo.claimPendingConfirmations({
      limit: 10,
      maxAttempts: 5,
      leaseSeconds: 60,
      nowUtc: new Date(tPlus60.getTime() + 30_000),
      correlationId: CORR_ID,
    });
    expect(blockedByLease).toHaveLength(0);

    // After lease expires (+61s), reclaim reaches attempt 3..5; attempt 5 transitions permanently to FAILED.
    const t3 = new Date(tPlus60.getTime() + 61_000);
    for (const [idx, expectedStatus] of [
      [3, "PENDING"],
      [4, "PENDING"],
      [5, "FAILED"],
    ] as const) {
      const claimNow = new Date(t3.getTime() + (idx - 3) * 100_000);
      const claimed = await repo.claimPendingConfirmations({
        limit: 10,
        maxAttempts: 5,
        leaseSeconds: 60,
        nowUtc: claimNow,
        correlationId: CORR_ID,
      });
      expect(claimed).toHaveLength(1);
      expect(claimed[0]?.attemptCount).toBe(idx);
      const failed = await repo.markConfirmationFailed({
        communicationLogId: paidCommId,
        errorCode: "PROVIDER_SERVER_ERROR",
        permanent: false,
        backoffSeconds: 60,
        maxAttempts: 5,
        nowUtc: claimNow,
        correlationId: CORR_ID,
      });
      expect(failed?.status).toBe(expectedStatus);
    }

    // CAS terminal immutability: FAILED cannot be overwritten by mark_sent or mark_failed.
    expect(
      await repo.markConfirmationSent({
        communicationLogId: paidCommId,
        providerMessageId: "should-not-overwrite",
        nowUtc: new Date(t3.getTime() + 500_000),
        correlationId: CORR_ID,
      }),
    ).toMatchObject({ status: "FAILED", updated: false });

    expect(
      await repo.markConfirmationFailed({
        communicationLogId: paidCommId,
        errorCode: "OTHER_ERROR",
        permanent: false,
        backoffSeconds: 60,
        maxAttempts: 5,
        nowUtc: new Date(t3.getTime() + 500_000),
        correlationId: CORR_ID,
      }),
    ).toMatchObject({ status: "FAILED", lastErrorCode: "PROVIDER_SERVER_ERROR", updated: false });

    // CAS terminal immutability: SENT cannot be overwritten by mark_sent or mark_failed.
    const freeCommId = (
      await withSystemBypassTx(
        { scope: "MIGRATION_OR_SEED", correlationId: CORR_ID, reason: "Get free comm id" },
        async (tx) =>
          tx.query<{ id: string }>(
            `SELECT id FROM public.communication_logs WHERE registration_id = $1::uuid`,
            [IDS.regFree],
          ),
        executor,
      )
    ).rows[0]!.id;

    expect(
      await repo.markConfirmationFailed({
        communicationLogId: freeCommId,
        errorCode: "SHOULD_NOT_OVERWRITE",
        permanent: true,
        backoffSeconds: 0,
        maxAttempts: 5,
        nowUtc: t3,
        correlationId: CORR_ID,
      }),
    ).toMatchObject({ status: "SENT", updated: false });

    // ORGANIZER_BRIEFING cannot be mutated by mark_sent or mark_failed either.
    expect(
      await repo.markConfirmationSent({
        communicationLogId: IDS.commBriefing,
        providerMessageId: "should-not-touch-briefing",
        nowUtc: t3,
        correlationId: CORR_ID,
      }),
    ).toBeNull();

    // Zero PII/email/HTML/API key in emitted structured logs.
    const allLogs = logs.join("\n");
    expect(allLogs).not.toContain("free.participant@oak-demo.invalid");
    expect(allLogs).not.toContain("paid.participant@oak-demo.invalid");
    expect(allLogs).not.toContain(NON_SYNTHETIC_EMAIL);
    expect(allLogs).not.toContain(SYNTHETIC_RESEND_KEY);
    expect(allLogs).not.toContain("<script>");

    // Parameter validation bounds reject invalid inputs (ERRCODE 22023).
    await expect(
      repo.claimPendingConfirmations({
        limit: 101,
        maxAttempts: 5,
        leaseSeconds: 60,
        correlationId: CORR_ID,
      }),
    ).rejects.toThrow(/OAK_INVALID_ARGUMENT/);
    await expect(
      repo.markConfirmationFailed({
        communicationLogId: IDS.commBriefing,
        errorCode: "bad-lowercase",
        permanent: true,
        backoffSeconds: 0,
        maxAttempts: 5,
        correlationId: CORR_ID,
      }),
    ).rejects.toThrow(/OAK_INVALID_ARGUMENT/);
    await expect(
      repo.markConfirmationFailed({
        communicationLogId: IDS.commBriefing,
        errorCode: "OK_CODE",
        permanent: false,
        backoffSeconds: 90000,
        maxAttempts: 5,
        correlationId: CORR_ID,
      }),
    ).rejects.toThrow(/OAK_INVALID_ARGUMENT/);
  });
});
