import { PGlite } from "@electric-sql/pglite";
import Stripe from "stripe";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  applyMigrations,
  listMigrationFiles,
  resolveEphemeralDbConfig,
  type EphemeralPgHandle,
} from "../../scripts/db/with-ephemeral-pg";
import { inspectAuditMetadataViolations } from "@/modules/audit-observability";
import {
  createPgCommunicationOutboxRepository,
  dispatchConfirmationEmails,
  type ConfirmationEmailClient,
  type SendConfirmationEmailRequest,
} from "@/modules/communications";
import { createInMemoryRateLimiter, type ActorContext } from "@/modules/identity";
import {
  createPgPaymentRepository,
  createPgPaymentWebhookRepository,
  createStripeWebhookGateway,
  executeGetCheckoutOutcomeRoute,
  executeInitiateCheckoutRoute,
  executeStripeWebhookRoute,
  type StripeCheckoutGateway,
  type StripeWebhookGateway,
} from "@/modules/payments";
import {
  createPgRegistrationRepository,
  executeConfirmFreeRegistrationRoute,
  releaseExpiredPendingRegistrationInTx,
  reserveRegistrationSlot,
} from "@/modules/registration";
import { OakErrorEnvelopeSchema } from "@/shared/contracts/http-errors";
import {
  createPgDbExecutor,
  createPgliteDbExecutor,
  type DbExecutor,
  type PgliteLike,
} from "@/shared/infrastructure/db";
import { withSystemBypassTx } from "@/shared/infrastructure/db/admin-client";

const openExecutors: DbExecutor[] = [];

const APP_URL = "https://oak-demo.invalid";
const FAKE_SK_TEST = ["sk", "test", "synthetic", "p411lc01"].join("_");
const FAKE_WHSEC = ["whsec", "test", "synthetic", "p411lc01"].join("_");
const FAKE_RESEND_KEY = ["re", "oak_p411_lifecycle_key_01"].join("_");
const CORR_BASE = "9a000000-0000-4000-8000-00000000";

const IDS = {
  org1: "1a000000-0000-4000-8000-000000000001",
  owner1: "2a000000-0000-4000-8000-000000000001",
  admin1: "2a000000-0000-4000-8000-000000000002",
  athleteA: "2a000000-0000-4000-8000-000000000011",
  athleteB: "2a000000-0000-4000-8000-000000000012",
  evOpen: "3a000000-0000-4000-8000-000000000001",
  modPaid: "4a000000-0000-4000-8000-000000000001",
  modFreeOne: "4a000000-0000-4000-8000-000000000002",
  modPaidOne: "4a000000-0000-4000-8000-000000000003",
  modTtlA: "4a000000-0000-4000-8000-000000000004",
  modTtlB: "4a000000-0000-4000-8000-000000000005",
  tierPaid: "5a000000-0000-4000-8000-000000000001",
  tierFreeOne: "5a000000-0000-4000-8000-000000000002",
  tierPaidOne: "5a000000-0000-4000-8000-000000000003",
  tierTtlA: "5a000000-0000-4000-8000-000000000004",
  tierTtlB: "5a000000-0000-4000-8000-000000000005",
  regChainPaid: "6a000000-0000-4000-8000-000000000001",
  regChainFree: "6a000000-0000-4000-8000-000000000002",
  regTtlBranchA: "6a000000-0000-4000-8000-000000000003",
  regTtlBranchBA: "6a000000-0000-4000-8000-000000000004",
  regTtlBranchBB: "6a000000-0000-4000-8000-000000000005",
  corrSeed: `${CORR_BASE}0001`,
} as const;

const dbConfig = resolveEphemeralDbConfig();
const DB_ENGINE_LABEL =
  dbConfig.mode === "ephemeral-pg-url" ? "ephemeral-pg-url" : "pglite-mono-session";

function actorFor(
  userId: string,
  role: "ATHLETE" | "ADMIN" = "ATHLETE",
  orgOwner = false,
): ActorContext {
  return {
    authenticated: true,
    userId,
    platformRole: role,
    mfaVerified: role === "ADMIN",
    lastAuthAtUtc: new Date().toISOString(),
    recentAuthValid: true,
    showProSwitcher: orgOwner,
    activeOrganizations: orgOwner
      ? [
          {
            organizationId: IDS.org1,
            slug: "club-p411-lc",
            displayName: "Club P4-011",
            orgRole: "ORG_OWNER",
          },
        ]
      : [],
  };
}

function signedWebhookRequest(body: Record<string, unknown>, nowSec: number): Request {
  const rawBody = JSON.stringify(body);
  const sig = Stripe.webhooks.generateTestHeaderString({
    payload: rawBody,
    secret: FAKE_WHSEC,
    timestamp: nowSec,
  });
  return new Request(`${APP_URL}/api/webhooks/stripe`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "stripe-signature": sig,
      "x-forwarded-for": "198.51.100.55",
    },
    body: rawBody,
  });
}

function makeMutRequest(
  routePath: string,
  body: Record<string, unknown>,
  idemKey: string,
  corr: string,
): Request {
  return new Request(`${APP_URL}${routePath}`, {
    method: "POST",
    headers: {
      origin: APP_URL,
      "content-type": "application/json",
      "idempotency-key": idemKey,
      "x-correlation-id": corr,
    },
    body: JSON.stringify(body),
  });
}

async function createSeededLifecycleDb(): Promise<DbExecutor> {
  let executor: DbExecutor;

  if (dbConfig.mode === "ephemeral-pg-url") {
    executor = createPgDbExecutor(dbConfig.databaseUrl ?? "", { max: 30 });
    openExecutors.push(executor);

    const handle: EphemeralPgHandle = {
      mode: "ephemeral-pg-url",
      executor,
      async execSql(sql: string) {
        await executor.query(sql);
      },
      async runSqlInTransaction(sql, afterSql) {
        await executor.transaction(async (tx) => {
          await tx.query(sql);
          if (afterSql) {
            await afterSql(tx);
          }
        });
      },
    };
    await applyMigrations(handle);
    await executor.query(
      `TRUNCATE TABLE
         public.audit_logs,
         public.communication_logs,
         public.payment_webhook_events,
         public.payments,
         public.registration_participants,
         public.consent_records,
         public.registrations,
         public.price_tiers,
         public.event_modalities,
         public.event_private_ops,
         public.event_media,
         public.favourites,
         public.events,
         public.organization_memberships,
         public.organizations,
         public.athlete_profiles,
         public.users
       RESTART IDENTITY CASCADE`,
    );
  } else {
    const pglite = new PGlite();
    await pglite.waitReady;
    executor = createPgliteDbExecutor(pglite as unknown as PgliteLike);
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
  }

  await withSystemBypassTx(
    {
      scope: "MIGRATION_OR_SEED",
      correlationId: IDS.corrSeed,
      reason: `Seed P4-011 lifecycle test (${DB_ENGINE_LABEL})`,
    },
    async (tx) => {
      await tx.query(
        `INSERT INTO public.users (id, email, platform_role, mfa_enabled) VALUES
           ($1, 'owner.p411@test.oak.invalid', 'ATHLETE', false),
           ($2, 'admin.p411@test.oak.invalid', 'ADMIN', true),
           ($3, 'atleta.a.p411@test.oak.invalid', 'ATHLETE', false),
           ($4, 'atleta.b.p411@test.oak.invalid', 'ATHLETE', false)`,
        [IDS.owner1, IDS.admin1, IDS.athleteA, IDS.athleteB],
      );
      await tx.query(
        `INSERT INTO public.organizations (id, slug, display_name, municipality, public_contact_email, status)
         VALUES ($1, 'club-p411-lc', 'Club P4-011', 'Cercedilla', 'club.p411@test.oak.invalid', 'ACTIVE')`,
        [IDS.org1],
      );
      await tx.query(
        `INSERT INTO public.organization_memberships (organization_id, user_id, org_role, status, accepted_at_utc)
         VALUES ($1, $2, 'ORG_OWNER', 'ACTIVE', now() - INTERVAL '1 day')`,
        [IDS.org1, IDS.owner1],
      );
      await tx.query(
        `INSERT INTO public.events
           (id, organization_id, slug, title, discipline, status, municipality, location_name, starts_at_utc, registration_closes_at_utc, public_contact_email, published_at_utc)
         VALUES
           ($1, $2, 'trail-p411-lc', 'Trail P4-011 Lifecycle', 'trail', 'PUBLISHED', 'Cercedilla', 'Puerto Navacerrada', '2027-07-10T08:00:00Z', '2027-07-05T20:00:00Z', 'ev.p411@test.oak.invalid', '2026-12-01T00:00:00Z')`,
        [IDS.evOpen, IDS.org1],
      );
      await tx.query(
        `INSERT INTO public.event_modalities
           (id, event_id, name, distance_meters, elevation_gain_meters, level, time_limit_minutes, capacity_limit, reserved_count)
         VALUES
           ($1, $6, 'Paid 21K', 21000, 900, 'MEDIO', 240, 10, 0),
           ($2, $6, 'Free Last Slot 5K', 5000, 150, 'INICIACION', 90, 1, 0),
           ($3, $6, 'Paid Last Slot 15K', 15000, 500, 'MEDIO', 180, 1, 0),
           ($4, $6, 'TTL Branch A 10K', 10000, 300, 'INICIACION', 120, 1, 0),
           ($5, $6, 'TTL Branch B 12K', 12000, 350, 'MEDIO', 150, 1, 0)`,
        [IDS.modPaid, IDS.modFreeOne, IDS.modPaidOne, IDS.modTtlA, IDS.modTtlB, IDS.evOpen],
      );
      await tx.query(
        `INSERT INTO public.price_tiers
           (id, event_modality_id, label, amount_cents, management_fee_cents, total_cents, valid_from_utc, valid_until_utc, max_quantity)
         VALUES
           ($1, $6, 'General 21K', 2000, 150, 2150, '2026-01-01T00:00:00Z', '2027-07-05T20:00:00Z', 10),
           ($2, $7, 'Gratis 5K', 0, 0, 0, '2026-01-01T00:00:00Z', '2027-07-05T20:00:00Z', 10),
           ($3, $8, 'Last Slot 15K', 1500, 100, 1600, '2026-01-01T00:00:00Z', '2027-07-05T20:00:00Z', 10),
           ($4, $9, 'TTL A 10K', 1800, 100, 1900, '2026-01-01T00:00:00Z', '2027-07-05T20:00:00Z', 10),
           ($5, $10, 'TTL B 12K', 2200, 150, 2350, '2026-01-01T00:00:00Z', '2027-07-05T20:00:00Z', 10)`,
        [
          IDS.tierPaid,
          IDS.tierFreeOne,
          IDS.tierPaidOne,
          IDS.tierTtlA,
          IDS.tierTtlB,
          IDS.modPaid,
          IDS.modFreeOne,
          IDS.modPaidOne,
          IDS.modTtlA,
          IDS.modTtlB,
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

describe(`P4-011 Registration & Payment Lifecycle Integration [dbEngine=${DB_ENGINE_LABEL}]`, () => {
  it(`AC-P411-01 [${DB_ENGINE_LABEL}]: prevents oversell under 25x parallel confirm-free and paid reserveSlot, enforces single expired hold release and SKIP LOCKED email dispatch`, async () => {
    process.stdout.write(`[P4-011] Running contention suite with dbEngine=${DB_ENGINE_LABEL}\n`);
    const executor = await createSeededLifecycleDb();
    const regRepo = createPgRegistrationRepository(executor);
    const commRepo = createPgCommunicationOutboxRepository(executor);
    const nowUtc = new Date();
    const athleteIds: string[] = [];
    const freeRegIds: string[] = [];
    const paidRegIds: string[] = [];

    await withSystemBypassTx(
      {
        scope: "MIGRATION_OR_SEED",
        correlationId: `${CORR_BASE}0010`,
        reason: "Seed 25 athletes for P4-011 contention",
      },
      async (tx) => {
        for (let i = 1; i <= 25; i += 1) {
          const suffix = String(i).padStart(4, "0");
          const uid = `2b000000-0000-4000-8000-00000000${suffix}`;
          const fRegId = `6b000000-0000-4000-8000-00000000${suffix}`;
          const pRegId = `6c000000-0000-4000-8000-00000000${suffix}`;
          athleteIds.push(uid);
          freeRegIds.push(fRegId);
          paidRegIds.push(pRegId);

          await tx.query(
            `INSERT INTO public.users (id, email, platform_role, mfa_enabled) VALUES ($1::uuid, $2, 'ATHLETE', false)`,
            [uid, `p411.c${i}@test.oak.invalid`],
          );
          await tx.query(
            `INSERT INTO public.registrations
               (id, registration_code, user_id, event_id, event_modality_id, price_tier_id, status, unit_amount_cents, fee_cents, total_cents, currency, draft_expires_at_utc)
             VALUES
               ($1::uuid, $3, $5::uuid, $6::uuid, $7::uuid, $8::uuid, 'DRAFT', 0, 0, 0, 'EUR', now() + INTERVAL '5 days'),
               ($2::uuid, $4, $5::uuid, $6::uuid, $9::uuid, $10::uuid, 'DRAFT', 1500, 100, 1600, 'EUR', now() + INTERVAL '5 days')`,
            [
              fRegId,
              pRegId,
              `OAK-PF${String(i).padStart(2, "0")}-0011`,
              `OAK-PP${String(i).padStart(2, "0")}-0011`,
              uid,
              IDS.evOpen,
              IDS.modFreeOne,
              IDS.tierFreeOne,
              IDS.modPaidOne,
              IDS.tierPaidOne,
            ],
          );
          await tx.query(
            `INSERT INTO public.registration_participants (registration_id, full_name, email, emergency_contact)
             VALUES
               ($1::uuid, 'Atleta Cont Free', $3, 'Contacto 600000001'),
               ($2::uuid, 'Atleta Cont Paid', $3, 'Contacto 600000001')`,
            [fRegId, pRegId, `p411.c${i}@test.oak.invalid`],
          );
          await tx.query(
            `INSERT INTO public.consent_records (user_id, registration_id, purpose, consent_version, granted, actor_id)
             VALUES
               ($1::uuid, $2::uuid, 'EVENT_REGULATION_ACCEPTANCE', 'reg-v1', true, $1::uuid),
               ($1::uuid, $3::uuid, 'EVENT_REGULATION_ACCEPTANCE', 'reg-v1', true, $1::uuid)`,
            [uid, fRegId, pRegId],
          );
        }
      },
      executor,
    );

    const freeOutcomes = await Promise.allSettled(
      freeRegIds.map((regId, idx) =>
        executeConfirmFreeRegistrationRoute(
          makeMutRequest(
            `/api/v1/registrations/${regId}/confirm-free`,
            { knownPriceTierId: IDS.tierFreeOne },
            `p411-free-${String(idx + 1).padStart(4, "0")}`,
            `${CORR_BASE}1${String(idx + 1).padStart(3, "0")}`,
          ),
          regId,
          {
            actor: actorFor(athleteIds.at(idx)!),
            registrationRepository: regRepo,
            rateLimiter: createInMemoryRateLimiter(),
            appUrl: APP_URL,
            nowUtc,
          },
        ),
      ),
    );
    const freeStatuses = freeOutcomes.map((r) => (r.status === "fulfilled" ? r.value.status : -1));
    expect(freeStatuses.filter((s) => s === 200)).toHaveLength(1);
    expect(freeStatuses.filter((s) => s === 409)).toHaveLength(24);
    for (const r of freeOutcomes) {
      if (r.status === "fulfilled" && r.value.status === 409) {
        expect(["CAPACITY_EXHAUSTED", "CONFLICT"]).toContain(
          OakErrorEnvelopeSchema.parse(r.value.body).code,
        );
      }
    }

    const paidOutcomes = await Promise.allSettled(
      paidRegIds.map((regId, idx) =>
        reserveRegistrationSlot(regId, {
          actor: actorFor(athleteIds.at(idx)!),
          registrationRepository: regRepo,
          rateLimiter: createInMemoryRateLimiter(),
          correlationId: `${CORR_BASE}2${String(idx + 1).padStart(3, "0")}`,
          knownPriceTierId: IDS.tierPaidOne,
          nowUtc,
        }),
      ),
    );
    expect(paidOutcomes.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(paidOutcomes.filter((r) => r.status === "rejected")).toHaveLength(24);

    // Concurrent worker expiration release on the single paid winner (exactly 1 release!)
    const paidWinnerId = paidRegIds.find((_, idx) => paidOutcomes.at(idx)?.status === "fulfilled")!;
    await withSystemBypassTx(
      {
        scope: "MIGRATION_OR_SEED",
        correlationId: `${CORR_BASE}0011`,
        reason: "Expire winner hold for concurrent worker check",
      },
      async (tx) => {
        await tx.query(
          `UPDATE public.registrations SET reserved_until_utc = now() - INTERVAL '2 minutes' WHERE id = $1::uuid`,
          [paidWinnerId],
        );
        await tx.query(
          `INSERT INTO public.payments (registration_id, status, amount_cents, currency, idempotency_key, provider_checkout_session_id)
           VALUES ($1::uuid, 'CREATED', 1600, 'EUR', $2, 'cs_test_p411_exp_race')`,
          [paidWinnerId, `reg:${paidWinnerId}:attempt:1`],
        );
      },
      executor,
    );
    const workerRaces = await Promise.all([
      withSystemBypassTx(
        {
          scope: "SYSTEM_COMPENSATION",
          correlationId: `${CORR_BASE}0012`,
          reason: "Worker A release",
        },
        (tx) =>
          releaseExpiredPendingRegistrationInTx(tx, {
            registrationId: paidWinnerId,
            correlationId: `${CORR_BASE}0012`,
          }),
        executor,
      ),
      withSystemBypassTx(
        {
          scope: "SYSTEM_COMPENSATION",
          correlationId: `${CORR_BASE}0013`,
          reason: "Worker B release",
        },
        (tx) =>
          releaseExpiredPendingRegistrationInTx(tx, {
            registrationId: paidWinnerId,
            correlationId: `${CORR_BASE}0013`,
          }),
        executor,
      ),
    ]);
    expect(workerRaces.filter((r) => r.released)).toHaveLength(1);
    expect(workerRaces.reduce((sum, r) => sum + r.failedPaymentsCount, 0)).toBe(1);

    // SKIP LOCKED concurrent dispatchConfirmationEmails workers against pending outbox rows (1 free winner)
    const sentKeys: string[] = [];
    const mockEmailClient: ConfirmationEmailClient = {
      async sendConfirmationEmail(req) {
        sentKeys.push(req.idempotencyKey);
        return { ok: true, providerMessageId: `re-msg-${String(sentKeys.length)}` };
      },
    };
    const [w1, w2] = await Promise.all([
      dispatchConfirmationEmails({
        repository: commRepo,
        resolveConfig: () => ({
          ok: true,
          appEnv: "test",
          apiKey: FAKE_RESEND_KEY,
          from: "avisos@test.oak.invalid",
          appUrl: APP_URL,
        }),
        emailClient: mockEmailClient,
        correlationId: `${CORR_BASE}0014`,
        nowUtc,
      }),
      dispatchConfirmationEmails({
        repository: commRepo,
        resolveConfig: () => ({
          ok: true,
          appEnv: "test",
          apiKey: FAKE_RESEND_KEY,
          from: "avisos@test.oak.invalid",
          appUrl: APP_URL,
        }),
        emailClient: mockEmailClient,
        correlationId: `${CORR_BASE}0015`,
        nowUtc,
      }),
    ]);
    expect(w1.sent + w2.sent).toBe(1);
    expect(new Set(sentKeys).size).toBe(1);

    const modCheck = await executor.query<{ id: string; reserved_count: number }>(
      `SELECT id, reserved_count FROM public.event_modalities WHERE id = ANY($1::uuid[]) ORDER BY id`,
      [[IDS.modFreeOne, IDS.modPaidOne]],
    );
    expect(modCheck.rows).toEqual([
      { id: IDS.modFreeOne, reserved_count: 1 },
      { id: IDS.modPaidOne, reserved_count: 0 },
    ]);
  });

  it(`AC-P411-02 [${DB_ENGINE_LABEL}]: chains DRAFT -> TX_COMP -> attempt:2 -> signed webhook -> GET /outcome -> dispatchConfirmationEmails -> replay with 1 SUCCEEDED payment and 1 SENT email`, async () => {
    const executor = await createSeededLifecycleDb();
    const regRepo = createPgRegistrationRepository(executor);
    const payRepo = createPgPaymentRepository(executor);
    const whRepo = createPgPaymentWebhookRepository(executor);
    const commRepo = createPgCommunicationOutboxRepository(executor);
    const rl = createInMemoryRateLimiter();
    const nowUtc = new Date();
    const nowSec = Math.floor(nowUtc.getTime() / 1000);

    await withSystemBypassTx(
      {
        scope: "MIGRATION_OR_SEED",
        correlationId: `${CORR_BASE}0020`,
        reason: "Seed DRAFT paid & free regs for chain",
      },
      async (tx) => {
        await tx.query(
          `INSERT INTO public.registrations
             (id, registration_code, user_id, event_id, event_modality_id, price_tier_id, status, unit_amount_cents, fee_cents, total_cents, currency, draft_expires_at_utc)
           VALUES
             ($1::uuid, 'OAK-LCP1-0001', $3::uuid, $4::uuid, $5::uuid, $6::uuid, 'DRAFT', 2000, 150, 2150, 'EUR', now() + INTERVAL '7 days'),
             ($2::uuid, 'OAK-LCF1-0001', $3::uuid, $4::uuid, $7::uuid, $8::uuid, 'DRAFT', 0, 0, 0, 'EUR', now() + INTERVAL '7 days')`,
          [
            IDS.regChainPaid,
            IDS.regChainFree,
            IDS.athleteA,
            IDS.evOpen,
            IDS.modPaid,
            IDS.tierPaid,
            IDS.modFreeOne,
            IDS.tierFreeOne,
          ],
        );
        await tx.query(
          `INSERT INTO public.registration_participants (registration_id, full_name, email, emergency_contact)
           VALUES
             ($1::uuid, 'Atleta Chain Paid', 'atleta.a.p411@test.oak.invalid', 'Contacto 600000111'),
             ($2::uuid, 'Atleta Chain Free', 'atleta.a.p411@test.oak.invalid', 'Contacto 600000111')`,
          [IDS.regChainPaid, IDS.regChainFree],
        );
        await tx.query(
          `INSERT INTO public.consent_records (user_id, registration_id, purpose, consent_version, granted, actor_id)
           VALUES
             ($1::uuid, $2::uuid, 'EVENT_REGULATION_ACCEPTANCE', 'reg-v1', true, $1::uuid),
             ($1::uuid, $3::uuid, 'EVENT_REGULATION_ACCEPTANCE', 'reg-v1', true, $1::uuid)`,
          [IDS.athleteA, IDS.regChainPaid, IDS.regChainFree],
        );
      },
      executor,
    );

    // Step 1: Checkout attempt 1 fails at gateway -> TX_COMP releases hold back to DRAFT & Payment(1) FAILED
    const failingGateway: StripeCheckoutGateway = {
      createCheckoutSession: vi.fn().mockRejectedValue({ statusCode: 503, code: "api_error" }),
      retrieveCheckoutSession: vi.fn(),
      expireCheckoutSession: vi.fn(),
    };
    const attempt1 = await executeInitiateCheckoutRoute(
      makeMutRequest(
        `/api/v1/registrations/${IDS.regChainPaid}/checkout`,
        { knownPriceTierId: IDS.tierPaid },
        "idem-p411-chain-01",
        `${CORR_BASE}0021`,
      ),
      IDS.regChainPaid,
      {
        actor: actorFor(IDS.athleteA),
        registrationRepository: regRepo,
        paymentRepository: payRepo,
        rateLimiter: rl,
        resolveConfig: () => ({ ok: true, secretKey: FAKE_SK_TEST, appOrigin: APP_URL }),
        gateway: failingGateway,
        appUrl: APP_URL,
        appEnv: "test",
        nowUtc,
      },
    );
    expect([502, 503]).toContain(attempt1.status);
    const afterTxComp = await executor.query<{
      r_status: string;
      reserved_count: number;
      p_status: string;
    }>(
      `SELECT r.status AS r_status, m.reserved_count, p.status AS p_status
         FROM public.registrations r
         JOIN public.event_modalities m ON m.id = r.event_modality_id
         JOIN public.payments p ON p.registration_id = r.id
        WHERE r.id = $1::uuid`,
      [IDS.regChainPaid],
    );
    expect(afterTxComp.rows).toEqual([
      { r_status: "DRAFT", reserved_count: 0, p_status: "FAILED" },
    ]);

    // Step 2: Retry checkout attempt 2 succeeds -> PENDING_PAYMENT + Payment(2) CREATED
    const okGateway: StripeCheckoutGateway = {
      createCheckoutSession: vi.fn().mockResolvedValue({
        id: "cs_test_p411_chain_02",
        status: "open",
        mode: "payment",
        livemode: false,
        currency: "eur",
        amountTotal: 2150,
        url: "https://checkout.stripe.com/c/pay/cs_test_p411_chain_02",
      }),
      retrieveCheckoutSession: vi.fn(),
      expireCheckoutSession: vi.fn(),
    };
    const attempt2 = await executeInitiateCheckoutRoute(
      makeMutRequest(
        `/api/v1/registrations/${IDS.regChainPaid}/checkout`,
        { knownPriceTierId: IDS.tierPaid },
        "idem-p411-chain-02",
        `${CORR_BASE}0022`,
      ),
      IDS.regChainPaid,
      {
        actor: actorFor(IDS.athleteA),
        registrationRepository: regRepo,
        paymentRepository: payRepo,
        rateLimiter: rl,
        resolveConfig: () => ({ ok: true, secretKey: FAKE_SK_TEST, appOrigin: APP_URL }),
        gateway: okGateway,
        appUrl: APP_URL,
        appEnv: "test",
        nowUtc,
      },
    );
    expect(attempt2.status).toBe(201);

    // Step 3: GET /outcome with ?status=success spoof MUST stay PENDING_PAYMENT + cross-role negative authz
    const spoofOutcome = await executeGetCheckoutOutcomeRoute(
      new Request(
        `${APP_URL}/api/v1/registrations/${IDS.regChainPaid}/outcome?status=success&paid=true`,
      ),
      IDS.regChainPaid,
      {
        actor: actorFor(IDS.athleteA),
        checkoutOutcomeRepository: payRepo,
        rateLimiter: rl,
        nowUtc,
      },
    );
    expect(spoofOutcome.status).toBe(200);
    expect(spoofOutcome.body).toMatchObject({
      registrationStatus: "PENDING_PAYMENT",
      paymentStatus: "CREATED",
      communicationStatus: "NONE",
      canRetryPayment: true,
    });
    const crossAthlete = await executeGetCheckoutOutcomeRoute(
      new Request(`${APP_URL}/api/v1/registrations/${IDS.regChainPaid}/outcome`),
      IDS.regChainPaid,
      {
        actor: actorFor(IDS.athleteB),
        checkoutOutcomeRepository: payRepo,
        rateLimiter: rl,
        nowUtc,
      },
    );
    const sameEventOwner = await executeGetCheckoutOutcomeRoute(
      new Request(`${APP_URL}/api/v1/registrations/${IDS.regChainPaid}/outcome`),
      IDS.regChainPaid,
      {
        actor: actorFor(IDS.owner1, "ATHLETE", true),
        checkoutOutcomeRepository: payRepo,
        rateLimiter: rl,
        nowUtc,
      },
    );
    const adminDenied = await executeGetCheckoutOutcomeRoute(
      new Request(`${APP_URL}/api/v1/registrations/${IDS.regChainPaid}/outcome`),
      IDS.regChainPaid,
      {
        actor: actorFor(IDS.admin1, "ADMIN"),
        checkoutOutcomeRepository: payRepo,
        rateLimiter: rl,
        nowUtc,
      },
    );
    expect(crossAthlete.status).toBe(404);
    expect(sameEventOwner.status).toBe(404);
    expect(adminDenied.status).toBe(403);

    // Step 4: Deliver real HMAC-signed webhook checkout.session.completed
    const whGateway = createStripeWebhookGateway({ secretKey: FAKE_SK_TEST });
    const whOverrides = {
      webhookRepository: whRepo,
      rateLimiter: rl,
      resolveConfig: () => ({
        ok: true as const,
        webhookSecret: FAKE_WHSEC,
        stripeSecretKey: FAKE_SK_TEST,
      }),
      gateway: whGateway,
      nowUtc,
    };
    const completedPayload = {
      id: "evt_p411_chain_ok_01",
      type: "checkout.session.completed",
      livemode: false,
      data: {
        object: {
          id: "cs_test_p411_chain_02",
          payment_intent: "pi_test_p411_chain_02",
          payment_status: "paid",
          amount_total: 2150,
          currency: "eur",
          metadata: { oak_registration_id: IDS.regChainPaid },
        },
      },
    };
    const whRes = await executeStripeWebhookRoute(
      signedWebhookRequest(completedPayload, nowSec),
      whOverrides,
    );
    expect(whRes.status).toBe(200);
    expect((whRes.body as { processingStatus: string }).processingStatus).toBe("PROCESSED");

    // Step 5: GET /outcome now reflects CONFIRMED + SUCCEEDED + PENDING email
    const preEmailOutcome = await executeGetCheckoutOutcomeRoute(
      new Request(`${APP_URL}/api/v1/registrations/${IDS.regChainPaid}/outcome`),
      IDS.regChainPaid,
      {
        actor: actorFor(IDS.athleteA),
        checkoutOutcomeRepository: payRepo,
        rateLimiter: rl,
        nowUtc,
      },
    );
    expect(preEmailOutcome.body).toMatchObject({
      registrationStatus: "CONFIRMED",
      paymentStatus: "SUCCEEDED",
      communicationStatus: "PENDING",
      canRetryPayment: false,
    });

    // Step 6: Direct dispatchConfirmationEmails invocation with double (AMB-P411-06)
    const sentEmails: SendConfirmationEmailRequest[] = [];
    const emailDouble: ConfirmationEmailClient = {
      async sendConfirmationEmail(req) {
        sentEmails.push(req);
        return { ok: true, providerMessageId: `resend-p411-${String(sentEmails.length)}` };
      },
    };
    const dispatch1 = await dispatchConfirmationEmails({
      repository: commRepo,
      resolveConfig: () => ({
        ok: true,
        appEnv: "test",
        apiKey: FAKE_RESEND_KEY,
        from: "avisos@test.oak.invalid",
        appUrl: APP_URL,
      }),
      emailClient: emailDouble,
      correlationId: `${CORR_BASE}0023`,
      nowUtc,
    });
    expect(dispatch1.claimed).toBe(1);
    expect(dispatch1.sent).toBe(1);
    expect(sentEmails[0]?.to).toBe("atleta.a.p411@test.oak.invalid");
    expect(sentEmails[0]?.idempotencyKey).toBe(`confirm:${IDS.regChainPaid}`);

    // Step 7: GET /outcome reflects SENT
    const postEmailOutcome = await executeGetCheckoutOutcomeRoute(
      new Request(`${APP_URL}/api/v1/registrations/${IDS.regChainPaid}/outcome`),
      IDS.regChainPaid,
      {
        actor: actorFor(IDS.athleteA),
        checkoutOutcomeRepository: payRepo,
        rateLimiter: rl,
        nowUtc,
      },
    );
    expect(postEmailOutcome.body).toMatchObject({
      registrationStatus: "CONFIRMED",
      paymentStatus: "SUCCEEDED",
      communicationStatus: "SENT",
      canRetryPayment: false,
    });

    // Step 8: Replay webhook (same + new evt_id) and re-run dispatch -> 0 extra emails, 1 SUCCEEDED payment
    const replaySame = await executeStripeWebhookRoute(
      signedWebhookRequest(completedPayload, nowSec),
      whOverrides,
    );
    const replayNew = await executeStripeWebhookRoute(
      signedWebhookRequest({ ...completedPayload, id: "evt_p411_chain_ok_02" }, nowSec),
      whOverrides,
    );
    expect((replaySame.body as { processingStatus: string }).processingStatus).toBe(
      "DUPLICATE_IGNORED",
    );
    expect((replayNew.body as { processingStatus: string }).processingStatus).toBe(
      "IGNORED_OUT_OF_ORDER",
    );
    const dispatch2 = await dispatchConfirmationEmails({
      repository: commRepo,
      resolveConfig: () => ({
        ok: true,
        appEnv: "test",
        apiKey: FAKE_RESEND_KEY,
        from: "avisos@test.oak.invalid",
        appUrl: APP_URL,
      }),
      emailClient: emailDouble,
      correlationId: `${CORR_BASE}0024`,
      nowUtc,
    });
    expect(dispatch2.claimed).toBe(0);
    expect(dispatch2.sent).toBe(0);
    expect(sentEmails).toHaveLength(1);

    const payments = await executor.query<{ status: string }>(
      `SELECT status FROM public.payments WHERE registration_id = $1::uuid ORDER BY created_at_utc, id`,
      [IDS.regChainPaid],
    );
    expect(payments.rows.map((p) => p.status)).toEqual(["FAILED", "SUCCEEDED"]);

    // Step 9: confirm-free -> dispatchConfirmationEmails -> second dispatch sends exactly 1 email
    const freeRes = await executeConfirmFreeRegistrationRoute(
      makeMutRequest(
        `/api/v1/registrations/${IDS.regChainFree}/confirm-free`,
        { knownPriceTierId: IDS.tierFreeOne },
        "idem-p411-free-01",
        `${CORR_BASE}0025`,
      ),
      IDS.regChainFree,
      {
        actor: actorFor(IDS.athleteA),
        registrationRepository: regRepo,
        rateLimiter: rl,
        appUrl: APP_URL,
        nowUtc,
      },
    );
    expect(freeRes.status).toBe(200);
    const freeDispatch1 = await dispatchConfirmationEmails({
      repository: commRepo,
      resolveConfig: () => ({
        ok: true,
        appEnv: "test",
        apiKey: FAKE_RESEND_KEY,
        from: "avisos@test.oak.invalid",
        appUrl: APP_URL,
      }),
      emailClient: emailDouble,
      correlationId: `${CORR_BASE}0026`,
      nowUtc,
    });
    const freeDispatch2 = await dispatchConfirmationEmails({
      repository: commRepo,
      resolveConfig: () => ({
        ok: true,
        appEnv: "test",
        apiKey: FAKE_RESEND_KEY,
        from: "avisos@test.oak.invalid",
        appUrl: APP_URL,
      }),
      emailClient: emailDouble,
      correlationId: `${CORR_BASE}0027`,
      nowUtc,
    });
    expect(freeDispatch1.sent).toBe(1);
    expect(freeDispatch2.sent).toBe(0);
    expect(sentEmails).toHaveLength(2);
  });

  it(`AC-P411-03 [${DB_ENGINE_LABEL}]: single TTL 15m expiration sequence enters Branch A when slot stays free and Branch B (refund + charge.refunded) when Athlete B takes the last slot`, async () => {
    const executor = await createSeededLifecycleDb();
    const regRepo = createPgRegistrationRepository(executor);
    const whRepo = createPgPaymentWebhookRepository(executor);
    const commRepo = createPgCommunicationOutboxRepository(executor);
    const rl = createInMemoryRateLimiter();
    const nowUtc = new Date();
    const nowSec = Math.floor(nowUtc.getTime() / 1000);
    const baseVerify = createStripeWebhookGateway({
      secretKey: FAKE_SK_TEST,
    }).verifyAndConstructEvent;
    const refundSpy = vi
      .fn()
      .mockResolvedValue({ id: ["re", "3P411TtlBranchB01"].join("_"), status: "succeeded" });
    const whGateway: StripeWebhookGateway = {
      verifyAndConstructEvent: baseVerify,
      createRefund: refundSpy,
    };
    const whOverrides = {
      webhookRepository: whRepo,
      rateLimiter: rl,
      resolveConfig: () => ({
        ok: true as const,
        webhookSecret: FAKE_WHSEC,
        stripeSecretKey: FAKE_SK_TEST,
      }),
      gateway: whGateway,
      nowUtc,
    };

    await withSystemBypassTx(
      {
        scope: "MIGRATION_OR_SEED",
        correlationId: `${CORR_BASE}0030`,
        reason: "Seed TTL 15m Branch A & Branch B scenarios",
      },
      async (tx) => {
        await tx.query(
          `UPDATE public.event_modalities SET reserved_count = 1 WHERE id = ANY($1::uuid[])`,
          [[IDS.modTtlA, IDS.modTtlB]],
        );
        await tx.query(
          `INSERT INTO public.registrations
             (id, registration_code, user_id, event_id, event_modality_id, price_tier_id, status, unit_amount_cents, fee_cents, total_cents, currency, reserved_until_utc, draft_expires_at_utc)
           VALUES
             ($1::uuid, 'OAK-TTLA-0001', $4::uuid, $6::uuid, $7::uuid, $9::uuid, 'PENDING_PAYMENT', 1800, 100, 1900, 'EUR', now() - INTERVAL '1 minute', NULL),
             ($2::uuid, 'OAK-TTLB-0001', $4::uuid, $6::uuid, $8::uuid, $10::uuid, 'PENDING_PAYMENT', 2200, 150, 2350, 'EUR', now() - INTERVAL '1 minute', NULL),
             ($3::uuid, 'OAK-TTLC-0001', $5::uuid, $6::uuid, $8::uuid, $10::uuid, 'DRAFT', 2200, 150, 2350, 'EUR', NULL, now() + INTERVAL '5 days')`,
          [
            IDS.regTtlBranchA,
            IDS.regTtlBranchBA,
            IDS.regTtlBranchBB,
            IDS.athleteA,
            IDS.athleteB,
            IDS.evOpen,
            IDS.modTtlA,
            IDS.modTtlB,
            IDS.tierTtlA,
            IDS.tierTtlB,
          ],
        );
        await tx.query(
          `INSERT INTO public.registration_participants (registration_id, full_name, email, emergency_contact)
           VALUES
             ($1::uuid, 'Atleta TTL A', 'atleta.a.p411@test.oak.invalid', 'Contacto 600000222'),
             ($2::uuid, 'Atleta TTL BA', 'atleta.a.p411@test.oak.invalid', 'Contacto 600000222'),
             ($3::uuid, 'Atleta TTL BB', 'atleta.b.p411@test.oak.invalid', 'Contacto 600000333')`,
          [IDS.regTtlBranchA, IDS.regTtlBranchBA, IDS.regTtlBranchBB],
        );
        await tx.query(
          `INSERT INTO public.consent_records (user_id, registration_id, purpose, consent_version, granted, actor_id)
           VALUES
             ($1::uuid, $3::uuid, 'EVENT_REGULATION_ACCEPTANCE', 'reg-v1', true, $1::uuid),
             ($1::uuid, $4::uuid, 'EVENT_REGULATION_ACCEPTANCE', 'reg-v1', true, $1::uuid),
             ($2::uuid, $5::uuid, 'EVENT_REGULATION_ACCEPTANCE', 'reg-v1', true, $2::uuid)`,
          [IDS.athleteA, IDS.athleteB, IDS.regTtlBranchA, IDS.regTtlBranchBA, IDS.regTtlBranchBB],
        );
        await tx.query(
          `INSERT INTO public.payments (registration_id, status, amount_cents, currency, idempotency_key, provider_checkout_session_id, provider_payment_intent_id)
           VALUES
             ($1::uuid, 'CREATED', 1900, 'EUR', 'reg:ttl-a:attempt:1', 'cs_test_ttl_a_01', 'pi_test_ttl_a_01'),
             ($2::uuid, 'CREATED', 2350, 'EUR', 'reg:ttl-ba:attempt:1', 'cs_test_ttl_ba_01', 'pi_test_ttl_ba_01')`,
          [IDS.regTtlBranchA, IDS.regTtlBranchBA],
        );
      },
      executor,
    );

    // Worker releases BOTH expired holds
    const relA = await withSystemBypassTx(
      { scope: "SYSTEM_COMPENSATION", correlationId: `${CORR_BASE}0031`, reason: "Expire TTL A" },
      (tx) =>
        releaseExpiredPendingRegistrationInTx(tx, {
          registrationId: IDS.regTtlBranchA,
          correlationId: `${CORR_BASE}0031`,
        }),
      executor,
    );
    const relBA = await withSystemBypassTx(
      { scope: "SYSTEM_COMPENSATION", correlationId: `${CORR_BASE}0032`, reason: "Expire TTL BA" },
      (tx) =>
        releaseExpiredPendingRegistrationInTx(tx, {
          registrationId: IDS.regTtlBranchBA,
          correlationId: `${CORR_BASE}0032`,
        }),
      executor,
    );
    expect(relA.released).toBe(true);
    expect(relBA.released).toBe(true);

    // Scenario (a) Branch A: slot remains free -> late webhook reconciles to new Payment(SUCCEEDED) + CONFIRMED + 1 email
    const lateA = await executeStripeWebhookRoute(
      signedWebhookRequest(
        {
          id: "evt_p411_ttl_branch_a",
          type: "checkout.session.completed",
          livemode: false,
          data: {
            object: {
              id: "cs_test_ttl_a_01",
              payment_intent: "pi_test_ttl_a_01",
              payment_status: "paid",
              amount_total: 1900,
              currency: "eur",
              metadata: { oak_registration_id: IDS.regTtlBranchA },
            },
          },
        },
        nowSec,
      ),
      whOverrides,
    );
    expect(lateA.status).toBe(200);
    expect((lateA.body as { processingStatus: string }).processingStatus).toBe("PROCESSED");

    const branchAPayments = await executor.query<{
      status: string;
      reconciled_from_payment_id: string | null;
    }>(
      `SELECT status, reconciled_from_payment_id FROM public.payments WHERE registration_id = $1::uuid ORDER BY status`,
      [IDS.regTtlBranchA],
    );
    expect(branchAPayments.rows).toHaveLength(2);
    expect(branchAPayments.rows[0]?.status).toBe("FAILED");
    expect(branchAPayments.rows[1]?.status).toBe("SUCCEEDED");
    expect(branchAPayments.rows[1]?.reconciled_from_payment_id).not.toBeNull();

    // Scenario (b) Branch B: Athlete B grabs the last place -> Athlete A's late webhook triggers LATE_SETTLEMENT_CONFLICT + refund + charge.refunded
    await reserveRegistrationSlot(IDS.regTtlBranchBB, {
      actor: actorFor(IDS.athleteB),
      registrationRepository: regRepo,
      rateLimiter: rl,
      correlationId: `${CORR_BASE}0033`,
      knownPriceTierId: IDS.tierTtlB,
      nowUtc,
    });

    const lateBA = await executeStripeWebhookRoute(
      signedWebhookRequest(
        {
          id: "evt_p411_ttl_branch_b",
          type: "checkout.session.completed",
          livemode: false,
          data: {
            object: {
              id: "cs_test_ttl_ba_01",
              payment_intent: "pi_test_ttl_ba_01",
              payment_status: "paid",
              amount_total: 2350,
              currency: "eur",
              metadata: { oak_registration_id: IDS.regTtlBranchBA },
            },
          },
        },
        nowSec,
      ),
      whOverrides,
    );
    expect(lateBA.status).toBe(200);
    expect((lateBA.body as { processingStatus: string }).processingStatus).toBe(
      "LATE_SETTLEMENT_REFUND_INITIATED",
    );
    expect(refundSpy).toHaveBeenCalledTimes(1);

    const refundedBA = await executeStripeWebhookRoute(
      signedWebhookRequest(
        {
          id: "evt_p411_ttl_branch_b_ref",
          type: "charge.refunded",
          livemode: false,
          data: {
            object: {
              id: "ch_test_ttl_ba_01",
              payment_intent: "pi_test_ttl_ba_01",
              amount: 2350,
              amount_refunded: 2350,
              currency: "eur",
            },
          },
        },
        nowSec,
      ),
      whOverrides,
    );
    expect(refundedBA.status).toBe(200);
    expect((refundedBA.body as { processingStatus: string }).processingStatus).toBe("PROCESSED");

    // Verify exact final state: A confirmed on modTtlA; B untouched on modTtlB; A gets ONLY 1 email (Branch A, 0 for Branch B)
    const sent: string[] = [];
    const dispatchRes = await dispatchConfirmationEmails({
      repository: commRepo,
      resolveConfig: () => ({
        ok: true,
        appEnv: "test",
        apiKey: FAKE_RESEND_KEY,
        from: "avisos@test.oak.invalid",
        appUrl: APP_URL,
      }),
      emailClient: {
        async sendConfirmationEmail(req) {
          sent.push(req.idempotencyKey);
          return { ok: true, providerMessageId: `re-ttl-${String(sent.length)}` };
        },
      },
      correlationId: `${CORR_BASE}0034`,
      nowUtc,
    });
    expect(dispatchRes.sent).toBe(1);
    expect(sent).toEqual([`confirm:${IDS.regTtlBranchA}`]);

    const finalState = await executor.query<{ id: string; status: string }>(
      `SELECT id, status FROM public.registrations WHERE id = ANY($1::uuid[]) ORDER BY id`,
      [[IDS.regTtlBranchA, IDS.regTtlBranchBA, IDS.regTtlBranchBB]],
    );
    expect(finalState.rows).toEqual([
      { id: IDS.regTtlBranchA, status: "CONFIRMED" },
      { id: IDS.regTtlBranchBA, status: "DRAFT" },
      { id: IDS.regTtlBranchBB, status: "PENDING_PAYMENT" },
    ]);

    const mods = await executor.query<{ id: string; reserved_count: number }>(
      `SELECT id, reserved_count FROM public.event_modalities WHERE id = ANY($1::uuid[]) ORDER BY id`,
      [[IDS.modTtlA, IDS.modTtlB]],
    );
    expect(mods.rows).toEqual([
      { id: IDS.modTtlA, reserved_count: 1 },
      { id: IDS.modTtlB, reserved_count: 1 },
    ]);

    // Zero PII in audit_logs across full lifecycle
    const audits = await executor.query<{ action: string; metadata_safe: Record<string, unknown> }>(
      `SELECT action, metadata_safe FROM public.audit_logs`,
    );
    for (const a of audits.rows) {
      expect(inspectAuditMetadataViolations(a.metadata_safe), `action=${a.action}`).toEqual([]);
    }
  });
});
