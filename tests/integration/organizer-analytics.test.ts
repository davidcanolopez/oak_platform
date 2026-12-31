import fs from "node:fs";
import path from "node:path";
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
  createPgOrganizerAnalyticsRepository,
  createPgOrganizerEventsRepository,
  executeGetEventAnalyticsRoute,
  executeGetOrganizerWorkspaceSummaryRoute,
  TEST_MODE_NOTICE_ES,
} from "@/modules/organizer-ops";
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
const REFERENCE_NOW = new Date("2026-12-31T10:00:00.000Z");

const IDS = {
  org1: "10000000-0000-4000-8000-000000000001",
  org2: "10000000-0000-4000-8000-000000000002",
  orgEmpty: "10000000-0000-4000-8000-000000000901",
  orgFive: "10000000-0000-4000-8000-000000000902",
  orgSuspended: "10000000-0000-4000-8000-000000000903",
  athleteA: "20000000-0000-4000-8000-000000000001",
  org1Owner: "20000000-0000-4000-8000-000000000003",
  org2Owner: "20000000-0000-4000-8000-000000000004",
  org1Invited: "20000000-0000-4000-8000-000000000005",
  org1Revoked: "20000000-0000-4000-8000-000000000006",
  adminMfa: "20000000-0000-4000-8000-000000000008",
  org1Manager: "20000000-0000-4000-8000-000000000911",
  org1Viewer: "20000000-0000-4000-8000-000000000912",
  orgEmptyOwner: "20000000-0000-4000-8000-000000000913",
  orgFiveOwner: "20000000-0000-4000-8000-000000000914",
  orgFiveManager: "20000000-0000-4000-8000-000000000915",
  orgFiveViewer: "20000000-0000-4000-8000-000000000916",
  orgSuspendedOwner: "20000000-0000-4000-8000-000000000917",
  athleteFree: "20000000-0000-4000-8000-000000000921",
  athletePaid: "20000000-0000-4000-8000-000000000922",
  athleteRefund: "20000000-0000-4000-8000-000000000923",
  athleteCancelPaid: "20000000-0000-4000-8000-000000000924",
  athleteRamaB: "20000000-0000-4000-8000-000000000925",
  athletePending: "20000000-0000-4000-8000-000000000926",
  athleteDraft: "20000000-0000-4000-8000-000000000927",
  org1PublishedEvent: "40000000-0000-4000-8000-000000000001",
  org1DraftEvent: "40000000-0000-4000-8000-000000000004",
  org1Mod2: "50000000-0000-4000-8000-000000000002",
  org1OtherEventMod: "50000000-0000-4000-8000-000000000003",
  org2Mod: "50000000-0000-4000-8000-000000000008",
  modMissing: "59999999-9999-4999-8999-999999999999",
  missingEvent: "49999999-9999-4999-8999-999999999999",
  evFiveDraft: "40000000-0000-4000-8000-000000000901",
  evFivePublished: "40000000-0000-4000-8000-000000000902",
  evFiveClosed: "40000000-0000-4000-8000-000000000903",
  evFiveCancelled: "40000000-0000-4000-8000-000000000904",
  evFiveCompleted: "40000000-0000-4000-8000-000000000905",
  evZeroCap: "40000000-0000-4000-8000-000000000906",
  evSuspended: "40000000-0000-4000-8000-000000000907",
  modFiveA: "50000000-0000-4000-8000-000000000901",
  modFiveB: "50000000-0000-4000-8000-000000000902",
  modFiveDraft: "50000000-0000-4000-8000-000000000903",
  modFiveClosed: "50000000-0000-4000-8000-000000000904",
  modFiveCancelled: "50000000-0000-4000-8000-000000000905",
  modFiveCompleted: "50000000-0000-4000-8000-000000000906",
  tierFiveA: "60000000-0000-4000-8000-000000000901",
  tierFiveB: "60000000-0000-4000-8000-000000000902",
  tierFiveFree: "60000000-0000-4000-8000-000000000903",
  tierFiveDraft: "60000000-0000-4000-8000-000000000904",
  tierFiveClosed: "60000000-0000-4000-8000-000000000905",
  tierFiveCancelled: "60000000-0000-4000-8000-000000000906",
  tierFiveCompleted: "60000000-0000-4000-8000-000000000907",
  regFree: "70000000-0000-4000-8000-000000000901",
  regPaidMultiFail: "70000000-0000-4000-8000-000000000902",
  regRefunded: "70000000-0000-4000-8000-000000000903",
  regCancelPaid: "70000000-0000-4000-8000-000000000904",
  regRamaB: "70000000-0000-4000-8000-000000000905",
  regPending: "70000000-0000-4000-8000-000000000906",
  regDraft: "70000000-0000-4000-8000-000000000907",
  regOtherDraftEv: "70000000-0000-4000-8000-000000000908",
  regOtherClosedEv: "70000000-0000-4000-8000-000000000909",
  regOtherCancelledEv: "70000000-0000-4000-8000-000000000910",
  regOtherCompletedEv: "70000000-0000-4000-8000-000000000911",
  payFail1: "80000000-0000-4000-8000-000000000901",
  payFail2: "80000000-0000-4000-8000-000000000902",
  paySucceeded: "80000000-0000-4000-8000-000000000903",
  payRefunded: "80000000-0000-4000-8000-000000000904",
  payCancelSucceeded: "80000000-0000-4000-8000-000000000905",
  payRamaBFailed: "80000000-0000-4000-8000-000000000906",
  payPending: "80000000-0000-4000-8000-000000000907",
  payDraft: "80000000-0000-4000-8000-000000000908",
  payOtherClosed: "80000000-0000-4000-8000-000000000909",
  payOtherCompleted: "80000000-0000-4000-8000-000000000910",
  corr: "d5090000-0000-4000-8000-000000000099",
} as const;

let sharedExecutor: DbExecutor | null = null;

function actorFor(
  userId: string,
  orgs: readonly { readonly organizationId: string; readonly orgRole: OrgRole }[] = [],
  platformRole: "ATHLETE" | "ADMIN" = "ATHLETE",
): AuthenticatedActorContext {
  return buildAuthenticatedActorContext({
    userId,
    platformRole,
    mfaVerified: platformRole === "ADMIN",
    lastAuthAtUtc: REFERENCE_NOW.toISOString(),
    activeOrganizations: orgs.map((entry) => ({
      organizationId: entry.organizationId,
      slug: "synthetic-org",
      displayName: "Synthetic Org",
      orgRole: entry.orgRole,
    })),
    nowUtc: REFERENCE_NOW,
  });
}

function getReq(reqPath: string): Request {
  return new Request(`${APP_URL}${reqPath}`, {
    method: "GET",
    headers: { "x-correlation-id": IDS.corr },
  });
}

function overridesFor(
  actor: AuthenticatedActorContext | ReturnType<typeof createAnonymousActorContext>,
  rateLimiter = createInMemoryRateLimiter(),
) {
  return {
    actor,
    organizationRepository: createPgOrganizationRepository(sharedExecutor!),
    organizerEventsRepository: createPgOrganizerEventsRepository(sharedExecutor!),
    organizerAnalyticsRepository: createPgOrganizerAnalyticsRepository(sharedExecutor!),
    rateLimiter,
    appUrl: APP_URL,
    appEnv: "test",
    nowUtc: REFERENCE_NOW,
  };
}

async function countAuditLogs(): Promise<number> {
  return withSystemBypassTx(
    {
      scope: "SYSTEM_COMPENSATION",
      correlationId: IDS.corr,
      reason: "Verify read-only analytics emits zero audit_logs rows (P5-009).",
    },
    async (tx) => {
      const res = await tx.query<{ readonly total: string }>(
        "SELECT COUNT(*)::bigint::text AS total FROM public.audit_logs",
      );
      return Number(res.rows[0]?.total ?? "0");
    },
    sharedExecutor!,
  );
}

describe("organizer-analytics PGlite FORCE RLS integration (P5-009)", () => {
  beforeAll(async () => {
    const pglite = new PGlite();
    await pglite.waitReady;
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
        correlationId: IDS.corr,
        reason:
          "Seed synthetic P5-009 analytics scenarios (5 event statuses, Rama B, zero fan-out).",
      },
      async (tx) => {
        const users: readonly (readonly [string, string])[] = [
          [IDS.org1Manager, "org1.mgr.p509@oak-demo.invalid"],
          [IDS.org1Viewer, "org1.view.p509@oak-demo.invalid"],
          [IDS.orgEmptyOwner, "empty.owner.p509@oak-demo.invalid"],
          [IDS.orgFiveOwner, "five.owner.p509@oak-demo.invalid"],
          [IDS.orgFiveManager, "five.mgr.p509@oak-demo.invalid"],
          [IDS.orgFiveViewer, "five.view.p509@oak-demo.invalid"],
          [IDS.orgSuspendedOwner, "susp.owner.p509@oak-demo.invalid"],
          [IDS.athleteFree, "free.p509@oak-demo.invalid"],
          [IDS.athletePaid, "paid.p509@oak-demo.invalid"],
          [IDS.athleteRefund, "refund.p509@oak-demo.invalid"],
          [IDS.athleteCancelPaid, "cancelpaid.p509@oak-demo.invalid"],
          [IDS.athleteRamaB, "ramab.p509@oak-demo.invalid"],
          [IDS.athletePending, "pending.p509@oak-demo.invalid"],
          [IDS.athleteDraft, "draft.p509@oak-demo.invalid"],
        ];
        for (const [id, email] of users) {
          await tx.query(
            `INSERT INTO public.users (id, email, platform_role, mfa_enabled)
             VALUES ($1::uuid, $2, 'ATHLETE', false)`,
            [id, email],
          );
        }

        await tx.query(
          `INSERT INTO public.organizations (id, slug, display_name, region, municipality, public_contact_email, status)
           VALUES
             ($1::uuid, 'club-vacio-p509', 'Club Vacio Demo', 'Comunidad de Madrid', 'Madrid', 'vacio@oak-demo.invalid', 'ACTIVE'),
             ($2::uuid, 'club-cinco-p509', 'Club Cinco Estados Demo', 'Comunidad de Madrid', 'Guadarrama', 'cinco@oak-demo.invalid', 'ACTIVE'),
             ($3::uuid, 'club-susp-p509', 'Club Suspendido Demo', 'Comunidad de Madrid', 'Madrid', 'susp@oak-demo.invalid', 'SUSPENDED')`,
          [IDS.orgEmpty, IDS.orgFive, IDS.orgSuspended],
        );

        await tx.query(
          `INSERT INTO public.organization_memberships (organization_id, user_id, org_role, status, accepted_at_utc)
           VALUES
             ($1::uuid, $2::uuid, 'ORG_MANAGER', 'ACTIVE', '2026-11-01T10:00:00Z'),
             ($1::uuid, $3::uuid, 'ORG_VIEWER', 'ACTIVE', '2026-11-01T10:00:00Z'),
             ($4::uuid, $5::uuid, 'ORG_OWNER', 'ACTIVE', '2026-11-01T10:00:00Z'),
             ($6::uuid, $7::uuid, 'ORG_OWNER', 'ACTIVE', '2026-11-01T10:00:00Z'),
             ($6::uuid, $8::uuid, 'ORG_MANAGER', 'ACTIVE', '2026-11-01T10:00:00Z'),
             ($6::uuid, $9::uuid, 'ORG_VIEWER', 'ACTIVE', '2026-11-01T10:00:00Z'),
             ($10::uuid, $11::uuid, 'ORG_OWNER', 'ACTIVE', '2026-11-01T10:00:00Z')`,
          [
            IDS.org1,
            IDS.org1Manager,
            IDS.org1Viewer,
            IDS.orgEmpty,
            IDS.orgEmptyOwner,
            IDS.orgFive,
            IDS.orgFiveOwner,
            IDS.orgFiveManager,
            IDS.orgFiveViewer,
            IDS.orgSuspended,
            IDS.orgSuspendedOwner,
          ],
        );

        await tx.query(
          `INSERT INTO public.events
             (id, organization_id, slug, title, discipline, status, region, municipality, location_name, starts_at_utc, registration_closes_at_utc, timezone, public_contact_email, published_at_utc)
           VALUES
             ($1::uuid, $8::uuid, 'p509-draft', 'Evento Draft P509', 'trail', 'DRAFT', 'Comunidad de Madrid', 'Madrid', 'Salida', '2027-06-01T08:00:00Z', '2027-05-30T20:00:00Z', 'Europe/Madrid', 'cinco@oak-demo.invalid', NULL),
             ($2::uuid, $8::uuid, 'p509-pub', 'Evento Published P509', 'trail', 'PUBLISHED', 'Comunidad de Madrid', 'Madrid', 'Salida', '2027-06-02T08:00:00Z', '2027-05-31T20:00:00Z', 'Europe/Madrid', 'cinco@oak-demo.invalid', '2026-11-10T08:00:00Z'),
             ($3::uuid, $8::uuid, 'p509-closed', 'Evento Closed P509', 'running', 'CLOSED', 'Comunidad de Madrid', 'Madrid', 'Salida', '2027-06-03T08:00:00Z', '2027-06-01T20:00:00Z', 'Europe/Madrid', 'cinco@oak-demo.invalid', '2026-11-10T08:00:00Z'),
             ($4::uuid, $8::uuid, 'p509-cancelled', 'Evento Cancelled P509', 'running', 'CANCELLED', 'Comunidad de Madrid', 'Madrid', 'Salida', '2027-06-04T08:00:00Z', '2027-06-02T20:00:00Z', 'Europe/Madrid', 'cinco@oak-demo.invalid', '2026-11-10T08:00:00Z'),
             ($5::uuid, $8::uuid, 'p509-completed', 'Evento Completed P509', 'trail', 'COMPLETED', 'Comunidad de Madrid', 'Madrid', 'Salida', '2026-10-01T08:00:00Z', '2026-09-28T20:00:00Z', 'Europe/Madrid', 'cinco@oak-demo.invalid', '2026-09-01T08:00:00Z'),
             ($6::uuid, $8::uuid, 'p509-zero-cap', 'Evento Sin Modalidades', 'trail', 'DRAFT', 'Comunidad de Madrid', 'Madrid', 'Salida', '2027-07-01T08:00:00Z', '2027-06-28T20:00:00Z', 'Europe/Madrid', 'cinco@oak-demo.invalid', NULL),
             ($7::uuid, $9::uuid, 'p509-susp-ev', 'Evento Org Suspendida', 'trail', 'PUBLISHED', 'Comunidad de Madrid', 'Madrid', 'Salida', '2027-07-02T08:00:00Z', '2027-06-29T20:00:00Z', 'Europe/Madrid', 'susp@oak-demo.invalid', '2026-11-10T08:00:00Z')`,
          [
            IDS.evFiveDraft,
            IDS.evFivePublished,
            IDS.evFiveClosed,
            IDS.evFiveCancelled,
            IDS.evFiveCompleted,
            IDS.evZeroCap,
            IDS.evSuspended,
            IDS.orgFive,
            IDS.orgSuspended,
          ],
        );

        await tx.query(
          `INSERT INTO public.event_modalities
             (id, event_id, name, distance_meters, elevation_gain_meters, level, time_limit_minutes, capacity_limit, reserved_count)
           VALUES
             ($1::uuid, $7::uuid, 'Modalidad A', 10000, 300, 'MEDIO', 120, 20, 7),
             ($2::uuid, $7::uuid, 'Modalidad B', 21000, 800, 'AVANZADO', 240, 10, 10),
             ($3::uuid, $8::uuid, 'Draft Mod', 5000, 100, 'INICIACION', 60, 50, 1),
             ($4::uuid, $9::uuid, 'Closed Mod', 10000, 200, 'MEDIO', 90, 50, 1),
             ($5::uuid, $10::uuid, 'Cancelled Mod', 10000, 200, 'MEDIO', 90, 50, 1),
             ($6::uuid, $11::uuid, 'Completed Mod', 15000, 400, 'MEDIO', 150, 50, 1)`,
          [
            IDS.modFiveA,
            IDS.modFiveB,
            IDS.modFiveDraft,
            IDS.modFiveClosed,
            IDS.modFiveCancelled,
            IDS.modFiveCompleted,
            IDS.evFivePublished,
            IDS.evFiveDraft,
            IDS.evFiveClosed,
            IDS.evFiveCancelled,
            IDS.evFiveCompleted,
          ],
        );

        await tx.query(
          `INSERT INTO public.price_tiers
             (id, event_modality_id, label, amount_cents, management_fee_cents, total_cents, currency, valid_from_utc, valid_until_utc, max_quantity)
           VALUES
             ($1::uuid, $8::uuid, 'General', 3300, 200, 3500, 'EUR', '2026-10-01T00:00:00Z', '2027-06-01T00:00:00Z', 20),
             ($2::uuid, $9::uuid, 'General', 2000, 200, 2200, 'EUR', '2026-10-01T00:00:00Z', '2027-06-01T00:00:00Z', 10),
             ($3::uuid, $8::uuid, 'Gratuita', 0, 0, 0, 'EUR', '2026-10-01T00:00:00Z', '2027-06-01T00:00:00Z', 20),
             ($4::uuid, $10::uuid, 'General', 1000, 0, 1000, 'EUR', '2026-10-01T00:00:00Z', '2027-06-01T00:00:00Z', 50),
             ($5::uuid, $11::uuid, 'General', 1400, 100, 1500, 'EUR', '2026-10-01T00:00:00Z', '2027-06-01T00:00:00Z', 50),
             ($6::uuid, $12::uuid, 'General', 1000, 0, 1000, 'EUR', '2026-10-01T00:00:00Z', '2027-06-01T00:00:00Z', 50),
             ($7::uuid, $13::uuid, 'General', 4000, 200, 4200, 'EUR', '2026-08-01T00:00:00Z', '2026-09-28T00:00:00Z', 50)`,
          [
            IDS.tierFiveA,
            IDS.tierFiveB,
            IDS.tierFiveFree,
            IDS.tierFiveDraft,
            IDS.tierFiveClosed,
            IDS.tierFiveCancelled,
            IDS.tierFiveCompleted,
            IDS.modFiveA,
            IDS.modFiveB,
            IDS.modFiveDraft,
            IDS.modFiveClosed,
            IDS.modFiveCancelled,
            IDS.modFiveCompleted,
          ],
        );

        await tx.query(
          `INSERT INTO public.registrations
             (id, registration_code, user_id, event_id, event_modality_id, price_tier_id, status, unit_amount_cents, fee_cents, total_cents, currency, reserved_until_utc, confirmed_at_utc)
           VALUES
             ($1::uuid, 'OAK-P509-0001', $12::uuid, $19::uuid, $24::uuid, $28::uuid, 'CONFIRMED', 0, 0, 0, 'EUR', NULL, '2026-12-01T10:00:00Z'),
             ($2::uuid, 'OAK-P509-0002', $13::uuid, $19::uuid, $24::uuid, $29::uuid, 'CONFIRMED', 3300, 200, 3500, 'EUR', NULL, '2026-12-02T10:00:00Z'),
             ($3::uuid, 'OAK-P509-0003', $14::uuid, $19::uuid, $25::uuid, $30::uuid, 'REFUNDED', 2000, 200, 2200, 'EUR', NULL, '2026-12-03T10:00:00Z'),
             ($4::uuid, 'OAK-P509-0004', $15::uuid, $19::uuid, $24::uuid, $29::uuid, 'CANCELLED', 1800, 0, 1800, 'EUR', NULL, NULL),
             ($5::uuid, 'OAK-P509-0005', $16::uuid, $19::uuid, $25::uuid, $30::uuid, 'CANCELLED', 2000, 200, 2200, 'EUR', NULL, NULL),
             ($6::uuid, 'OAK-P509-0006', $17::uuid, $19::uuid, $24::uuid, $29::uuid, 'PENDING_PAYMENT', 1400, 100, 1500, 'EUR', '2026-12-31T10:15:00Z', NULL),
             ($7::uuid, 'OAK-P509-0007', $18::uuid, $19::uuid, $24::uuid, $29::uuid, 'DRAFT', 1200, 0, 1200, 'EUR', NULL, NULL),
             ($8::uuid, 'OAK-P509-0008', $12::uuid, $20::uuid, $26::uuid, $31::uuid, 'CONFIRMED', 1000, 0, 1000, 'EUR', NULL, '2026-12-04T10:00:00Z'),
             ($9::uuid, 'OAK-P509-0009', $12::uuid, $21::uuid, $27::uuid, $32::uuid, 'CONFIRMED', 1400, 100, 1500, 'EUR', NULL, '2026-12-05T10:00:00Z'),
             ($10::uuid, 'OAK-P509-0010', $12::uuid, $22::uuid, $33::uuid, $34::uuid, 'CONFIRMED', 1000, 0, 1000, 'EUR', NULL, '2026-12-06T10:00:00Z'),
             ($11::uuid, 'OAK-P509-0011', $12::uuid, $23::uuid, $35::uuid, $36::uuid, 'CONFIRMED', 4000, 200, 4200, 'EUR', NULL, '2026-09-10T10:00:00Z')`,
          [
            IDS.regFree,
            IDS.regPaidMultiFail,
            IDS.regRefunded,
            IDS.regCancelPaid,
            IDS.regRamaB,
            IDS.regPending,
            IDS.regDraft,
            IDS.regOtherDraftEv,
            IDS.regOtherClosedEv,
            IDS.regOtherCancelledEv,
            IDS.regOtherCompletedEv,
            IDS.athleteFree,
            IDS.athletePaid,
            IDS.athleteRefund,
            IDS.athleteCancelPaid,
            IDS.athleteRamaB,
            IDS.athletePending,
            IDS.athleteDraft,
            IDS.evFivePublished,
            IDS.evFiveDraft,
            IDS.evFiveClosed,
            IDS.evFiveCancelled,
            IDS.evFiveCompleted,
            IDS.modFiveA,
            IDS.modFiveB,
            IDS.modFiveDraft,
            IDS.modFiveClosed,
            IDS.tierFiveFree,
            IDS.tierFiveA,
            IDS.tierFiveB,
            IDS.tierFiveDraft,
            IDS.tierFiveClosed,
            IDS.modFiveCancelled,
            IDS.tierFiveCancelled,
            IDS.modFiveCompleted,
            IDS.tierFiveCompleted,
          ],
        );

        await tx.query(
          `INSERT INTO public.payments
             (id, registration_id, status, amount_cents, currency, idempotency_key, succeeded_at_utc, refunded_at_utc)
           VALUES
             ($1::uuid, $11::uuid, 'FAILED', 3500, 'EUR', 'p509-fail-1', NULL, NULL),
             ($2::uuid, $11::uuid, 'FAILED', 3500, 'EUR', 'p509-fail-2', NULL, NULL),
             ($3::uuid, $11::uuid, 'SUCCEEDED', 3500, 'EUR', 'p509-ok-1', '2026-12-02T10:00:00Z', NULL),
             ($4::uuid, $12::uuid, 'REFUNDED', 2200, 'EUR', 'p509-ref-1', '2026-12-03T10:00:00Z', '2026-12-04T10:00:00Z'),
             ($5::uuid, $13::uuid, 'SUCCEEDED', 1800, 'EUR', 'p509-cancel-ok-1', '2026-12-03T11:00:00Z', NULL),
             ($6::uuid, $14::uuid, 'FAILED', 2200, 'EUR', 'p509-ramab-fail-1', NULL, NULL),
             ($7::uuid, $15::uuid, 'REQUIRES_ACTION', 1500, 'EUR', 'p509-pending-1', NULL, NULL),
             ($8::uuid, $16::uuid, 'CREATED', 1200, 'EUR', 'p509-draft-1', NULL, NULL),
             ($9::uuid, $17::uuid, 'SUCCEEDED', 1500, 'EUR', 'p509-closed-ok-1', '2026-12-05T10:00:00Z', NULL),
             ($10::uuid, $18::uuid, 'SUCCEEDED', 4200, 'EUR', 'p509-completed-ok-1', '2026-09-10T10:00:00Z', NULL)`,
          [
            IDS.payFail1,
            IDS.payFail2,
            IDS.paySucceeded,
            IDS.payRefunded,
            IDS.payCancelSucceeded,
            IDS.payRamaBFailed,
            IDS.payPending,
            IDS.payDraft,
            IDS.payOtherClosed,
            IDS.payOtherCompleted,
            IDS.regPaidMultiFail,
            IDS.regRefunded,
            IDS.regCancelPaid,
            IDS.regRamaB,
            IDS.regPending,
            IDS.regDraft,
            IDS.regOtherClosedEv,
            IDS.regOtherCompletedEv,
          ],
        );

        await tx.query(
          `INSERT INTO public.payment_webhook_events
             (provider, provider_event_id, event_type, processing_status, payment_id, compensation_metadata)
           VALUES
             ('stripe', 'evt_p509_ramab_conflict', 'checkout.session.completed', 'LATE_SETTLEMENT_CONFLICT', $1::uuid, $2::jsonb)`,
          [
            IDS.payRamaBFailed,
            JSON.stringify({
              compensationStatus: "REFUNDED",
              conflictReason: "CAPACITY_EXHAUSTED",
              reconciledFromPaymentId: IDS.payRamaBFailed,
              providerPaymentIntentId: "pi_p509_ramab_demo_001",
              providerRefundId: "refund-ref-p509-ramab-001",
              idempotencyKey: "refund:late_settlement:evt_p509_ramab_conflict",
              registrationId: IDS.regRamaB,
              providerEventId: "evt_p509_ramab_conflict",
              amountCents: 2200,
              currency: "EUR",
              alertId: "AL-04",
              refundAttemptCount: 1,
              updatedAtUtc: "2026-12-05T12:00:00Z",
            }),
          ],
        );
      },
      executor,
    );

    sharedExecutor = executor;
  }, 60_000);

  afterAll(() => {
    sharedExecutor = null;
  });

  beforeEach(() => {
    resetAuthRateLimiterForTests();
  });

  it("keeps repository strictly read-only with zero bypass and zero payment_webhook_events access", () => {
    const repoPath = path.resolve(
      process.cwd(),
      "src/modules/organizer-ops/infrastructure/organizer-analytics-repository.ts",
    );
    const repoSource = fs.readFileSync(repoPath, "utf8");
    expect(repoSource).not.toContain("payment_webhook_events");
    expect(repoSource).not.toContain("withSystemBypassTx");
    expect(repoSource).not.toContain("admin-client");
    expect(repoSource).not.toContain("audit_logs");
    expect(repoSource).not.toContain("SELECT *");
  });

  it("reconciles event analytics without fan-out, excludes Rama B and DRAFT, filters modalidadId, and emits 0 audit_logs", async () => {
    const auditBefore = await countAuditLogs();
    const owner = actorFor(IDS.orgFiveOwner, [
      { organizationId: IDS.orgFive, orgRole: "ORG_OWNER" },
    ]);
    const manager = actorFor(IDS.orgFiveManager, [
      { organizationId: IDS.orgFive, orgRole: "ORG_MANAGER" },
    ]);
    const viewer = actorFor(IDS.orgFiveViewer, [
      { organizationId: IDS.orgFive, orgRole: "ORG_VIEWER" },
    ]);

    for (const actor of [owner, manager, viewer]) {
      const res = await executeGetEventAnalyticsRoute(
        getReq(`/api/v1/pro/events/${IDS.evFivePublished}/analytics`),
        IDS.evFivePublished,
        overridesFor(actor),
      );
      expect(res.status).toBe(200);
      expect(res.headers["Cache-Control"]).toBe("no-store");
      expect(res.headers.Vary).toBe("Cookie");
      expect(res.headers["x-correlation-id"]).toBe(IDS.corr);
      expect(res.headers["x-oak-correlation-id"]).toBe(IDS.corr);

      const body = res.body as Record<string, unknown>;
      expect(Object.keys(body).sort()).toEqual([
        "cancelledCount",
        "capacityLimit",
        "confirmedCount",
        "currency",
        "eventId",
        "grossTestRevenueCents",
        "occupancyPercentage",
        "pendingPaymentCount",
        "refundedCount",
        "refundedTestRevenueCents",
        "reservedCount",
        "testModeNoticeEs",
      ]);
      expect(body).toEqual({
        eventId: IDS.evFivePublished,
        confirmedCount: 2,
        pendingPaymentCount: 1,
        cancelledCount: 2,
        refundedCount: 1,
        capacityLimit: 30,
        reservedCount: 17,
        occupancyPercentage: 57,
        grossTestRevenueCents: 7500,
        refundedTestRevenueCents: 2200,
        currency: "EUR",
        testModeNoticeEs: TEST_MODE_NOTICE_ES,
      });
    }

    const modARes = await executeGetEventAnalyticsRoute(
      getReq(`/api/v1/pro/events/${IDS.evFivePublished}/analytics?modalidadId=${IDS.modFiveA}`),
      IDS.evFivePublished,
      overridesFor(owner),
    );
    expect(modARes.status).toBe(200);
    expect(modARes.body).toEqual({
      eventId: IDS.evFivePublished,
      confirmedCount: 2,
      pendingPaymentCount: 1,
      cancelledCount: 1,
      refundedCount: 0,
      capacityLimit: 20,
      reservedCount: 7,
      occupancyPercentage: 35,
      grossTestRevenueCents: 5300,
      refundedTestRevenueCents: 0,
      currency: "EUR",
      testModeNoticeEs: TEST_MODE_NOTICE_ES,
    });

    const modBRes = await executeGetEventAnalyticsRoute(
      getReq(`/api/v1/pro/events/${IDS.evFivePublished}/analytics?modalidadId=${IDS.modFiveB}`),
      IDS.evFivePublished,
      overridesFor(owner),
    );
    expect(modBRes.status).toBe(200);
    expect(modBRes.body).toEqual({
      eventId: IDS.evFivePublished,
      confirmedCount: 0,
      pendingPaymentCount: 0,
      cancelledCount: 1,
      refundedCount: 1,
      capacityLimit: 10,
      reservedCount: 10,
      occupancyPercentage: 100,
      grossTestRevenueCents: 2200,
      refundedTestRevenueCents: 2200,
      currency: "EUR",
      testModeNoticeEs: TEST_MODE_NOTICE_ES,
    });

    const zeroCapRes = await executeGetEventAnalyticsRoute(
      getReq(`/api/v1/pro/events/${IDS.evZeroCap}/analytics`),
      IDS.evZeroCap,
      overridesFor(owner),
    );
    expect(zeroCapRes.status).toBe(422);
    expect((zeroCapRes.body as { code: string }).code).toBe("ANALYTICS_EVENT_HAS_NO_CAPACITY");

    expect(await countAuditLogs()).toBe(auditBefore);
  });

  it("reconciles workspace summary across 0 events, all 5 event statuses, and seeded org1", async () => {
    const emptyOwner = actorFor(IDS.orgEmptyOwner, [
      { organizationId: IDS.orgEmpty, orgRole: "ORG_OWNER" },
    ]);
    const emptyRes = await executeGetOrganizerWorkspaceSummaryRoute(
      getReq(`/api/v1/pro/organizations/${IDS.orgEmpty}/summary`),
      IDS.orgEmpty,
      overridesFor(emptyOwner),
    );
    expect(emptyRes.status).toBe(200);
    expect(emptyRes.body).toEqual({
      organizationId: IDS.orgEmpty,
      displayName: "Club Vacio Demo",
      totalEventsCount: 0,
      publishedEventsCount: 0,
      draftEventsCount: 0,
      confirmedRegistrationsCount: 0,
      grossTestRevenueCents: 0,
      refundedTestRevenueCents: 0,
      currency: "EUR",
      testModeNoticeEs: TEST_MODE_NOTICE_ES,
    });

    const fiveOwner = actorFor(IDS.orgFiveOwner, [
      { organizationId: IDS.orgFive, orgRole: "ORG_OWNER" },
    ]);
    const fiveRes = await executeGetOrganizerWorkspaceSummaryRoute(
      getReq(`/api/v1/pro/organizations/${IDS.orgFive}/summary`),
      IDS.orgFive,
      overridesFor(fiveOwner),
    );
    expect(fiveRes.status).toBe(200);
    expect(fiveRes.body).toEqual({
      organizationId: IDS.orgFive,
      displayName: "Club Cinco Estados Demo",
      totalEventsCount: 6,
      publishedEventsCount: 1,
      draftEventsCount: 2,
      confirmedRegistrationsCount: 6,
      grossTestRevenueCents: 13200,
      refundedTestRevenueCents: 2200,
      currency: "EUR",
      testModeNoticeEs: TEST_MODE_NOTICE_ES,
    });

    for (const [userId, role] of [
      [IDS.org1Owner, "ORG_OWNER"],
      [IDS.org1Manager, "ORG_MANAGER"],
      [IDS.org1Viewer, "ORG_VIEWER"],
    ] as const) {
      const actor = actorFor(userId, [{ organizationId: IDS.org1, orgRole: role }]);
      const org1Summary = await executeGetOrganizerWorkspaceSummaryRoute(
        getReq(`/api/v1/pro/organizations/${IDS.org1}/summary`),
        IDS.org1,
        overridesFor(actor),
      );
      expect(org1Summary.status).toBe(200);
      expect(org1Summary.body).toMatchObject({
        organizationId: IDS.org1,
        totalEventsCount: 6,
        publishedEventsCount: 3,
        draftEventsCount: 1,
        confirmedRegistrationsCount: 2,
        grossTestRevenueCents: 7850,
        refundedTestRevenueCents: 2650,
        currency: "EUR",
        testModeNoticeEs: TEST_MODE_NOTICE_ES,
      });

      const org1Analytics = await executeGetEventAnalyticsRoute(
        getReq(`/api/v1/pro/events/${IDS.org1PublishedEvent}/analytics`),
        IDS.org1PublishedEvent,
        overridesFor(actor),
      );
      expect(org1Analytics.status).toBe(200);
      expect(org1Analytics.body).toEqual({
        eventId: IDS.org1PublishedEvent,
        confirmedCount: 1,
        pendingPaymentCount: 0,
        cancelledCount: 0,
        refundedCount: 0,
        capacityLimit: 300,
        reservedCount: 109,
        occupancyPercentage: 36,
        grossTestRevenueCents: 2350,
        refundedTestRevenueCents: 0,
        currency: "EUR",
        testModeNoticeEs: TEST_MODE_NOTICE_ES,
      });
    }

    const org1Owner = actorFor(IDS.org1Owner, [{ organizationId: IDS.org1, orgRole: "ORG_OWNER" }]);
    const mod2Res = await executeGetEventAnalyticsRoute(
      getReq(`/api/v1/pro/events/${IDS.org1PublishedEvent}/analytics?modalidadId=${IDS.org1Mod2}`),
      IDS.org1PublishedEvent,
      overridesFor(org1Owner),
    );
    expect(mod2Res.status).toBe(200);
    expect(mod2Res.body).toMatchObject({
      capacityLimit: 120,
      reservedCount: 45,
      occupancyPercentage: 38,
    });
  });

  it("enforces negative RBAC, cross-tenant 403/404, strict query validation, and 429 pro-read-60rpm", async () => {
    const auditBefore = await countAuditLogs();
    const org1Owner = actorFor(IDS.org1Owner, [{ organizationId: IDS.org1, orgRole: "ORG_OWNER" }]);
    const org2Owner = actorFor(IDS.org2Owner, [{ organizationId: IDS.org2, orgRole: "ORG_OWNER" }]);
    const athlete = actorFor(IDS.athleteA);
    const admin = actorFor(IDS.adminMfa, [], "ADMIN");
    const invited = actorFor(IDS.org1Invited);
    const revoked = actorFor(IDS.org1Revoked);
    const suspendedOwner = actorFor(IDS.orgSuspendedOwner, [
      { organizationId: IDS.orgSuspended, orgRole: "ORG_OWNER" },
    ]);

    expect(
      (
        await executeGetOrganizerWorkspaceSummaryRoute(
          getReq(`/api/v1/pro/organizations/${IDS.org1}/summary`),
          IDS.org1,
          overridesFor(createAnonymousActorContext()),
        )
      ).status,
    ).toBe(401);
    expect(
      (
        await executeGetEventAnalyticsRoute(
          getReq(`/api/v1/pro/events/${IDS.org1PublishedEvent}/analytics`),
          IDS.org1PublishedEvent,
          overridesFor(createAnonymousActorContext()),
        )
      ).status,
    ).toBe(401);

    for (const denied of [athlete, admin, invited, revoked, suspendedOwner]) {
      const sumTarget = denied === suspendedOwner ? IDS.orgSuspended : IDS.org1;
      const evTarget = denied === suspendedOwner ? IDS.evSuspended : IDS.org1PublishedEvent;
      expect(
        (
          await executeGetOrganizerWorkspaceSummaryRoute(
            getReq(`/api/v1/pro/organizations/${sumTarget}/summary`),
            sumTarget,
            overridesFor(denied),
          )
        ).status,
      ).toBe(403);
      expect(
        (
          await executeGetEventAnalyticsRoute(
            getReq(`/api/v1/pro/events/${evTarget}/analytics`),
            evTarget,
            overridesFor(denied),
          )
        ).status,
      ).toBe(403);
    }

    expect(
      (
        await executeGetOrganizerWorkspaceSummaryRoute(
          getReq(`/api/v1/pro/organizations/${IDS.org1}/summary`),
          IDS.org1,
          overridesFor(org2Owner),
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await executeGetEventAnalyticsRoute(
          getReq(`/api/v1/pro/events/${IDS.org1PublishedEvent}/analytics`),
          IDS.org1PublishedEvent,
          overridesFor(org2Owner),
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await executeGetEventAnalyticsRoute(
          getReq(`/api/v1/pro/events/${IDS.org1DraftEvent}/analytics`),
          IDS.org1DraftEvent,
          overridesFor(org2Owner),
        )
      ).status,
    ).toBe(404);
    expect(
      (
        await executeGetEventAnalyticsRoute(
          getReq(`/api/v1/pro/events/${IDS.missingEvent}/analytics`),
          IDS.missingEvent,
          overridesFor(org1Owner),
        )
      ).status,
    ).toBe(404);

    for (const badMod of [IDS.modMissing, IDS.org1OtherEventMod, IDS.org2Mod]) {
      expect(
        (
          await executeGetEventAnalyticsRoute(
            getReq(`/api/v1/pro/events/${IDS.org1PublishedEvent}/analytics?modalidadId=${badMod}`),
            IDS.org1PublishedEvent,
            overridesFor(org1Owner),
          )
        ).status,
      ).toBe(404);
    }

    expect(
      (
        await executeGetEventAnalyticsRoute(
          getReq("/api/v1/pro/events/not-a-uuid/analytics"),
          "not-a-uuid",
          overridesFor(org1Owner),
        )
      ).status,
    ).toBe(400);
    expect(
      (
        await executeGetOrganizerWorkspaceSummaryRoute(
          getReq("/api/v1/pro/organizations/not-a-uuid/summary"),
          "not-a-uuid",
          overridesFor(org1Owner),
        )
      ).status,
    ).toBe(400);
    for (const protoKey of ["__proto__", "constructor", "prototype"]) {
      expect(
        (
          await executeGetEventAnalyticsRoute(
            getReq(`/api/v1/pro/events/${IDS.org1PublishedEvent}/analytics?${protoKey}=1`),
            IDS.org1PublishedEvent,
            overridesFor(org1Owner),
          )
        ).status,
      ).toBe(400);
      expect(
        (
          await executeGetOrganizerWorkspaceSummaryRoute(
            getReq(`/api/v1/pro/organizations/${IDS.org1}/summary?${protoKey}=1`),
            IDS.org1,
            overridesFor(org1Owner),
          )
        ).status,
      ).toBe(400);
    }
    expect(
      (
        await executeGetOrganizerWorkspaceSummaryRoute(
          getReq(`/api/v1/pro/organizations/${IDS.org1}/summary?foo=bar`),
          IDS.org1,
          overridesFor(org1Owner),
        )
      ).status,
    ).toBe(422);
    expect(
      (
        await executeGetOrganizerWorkspaceSummaryRoute(
          getReq(`/api/v1/pro/organizations/${IDS.org1}/summary?a=1&a=2`),
          IDS.org1,
          overridesFor(org1Owner),
        )
      ).status,
    ).toBe(422);
    expect(
      (
        await executeGetEventAnalyticsRoute(
          getReq(`/api/v1/pro/events/${IDS.org1PublishedEvent}/analytics?foo=bar`),
          IDS.org1PublishedEvent,
          overridesFor(org1Owner),
        )
      ).status,
    ).toBe(422);
    expect(
      (
        await executeGetEventAnalyticsRoute(
          getReq(`/api/v1/pro/events/${IDS.org1PublishedEvent}/analytics?modalidadId=bad`),
          IDS.org1PublishedEvent,
          overridesFor(org1Owner),
        )
      ).status,
    ).toBe(422);
    expect(
      (
        await executeGetEventAnalyticsRoute(
          getReq(
            `/api/v1/pro/events/${IDS.org1PublishedEvent}/analytics?modalidadId=${IDS.org1Mod2}&modalidadId=${IDS.org1Mod2}`,
          ),
          IDS.org1PublishedEvent,
          overridesFor(org1Owner),
        )
      ).status,
    ).toBe(422);

    const limiter = createInMemoryRateLimiter();
    for (let i = 0; i < 60; i += 1) {
      const ok = await executeGetEventAnalyticsRoute(
        getReq(`/api/v1/pro/events/${IDS.org1PublishedEvent}/analytics`),
        IDS.org1PublishedEvent,
        overridesFor(org1Owner, limiter),
      );
      expect(ok.status).toBe(200);
    }
    const throttled = await executeGetEventAnalyticsRoute(
      getReq(`/api/v1/pro/events/${IDS.org1PublishedEvent}/analytics`),
      IDS.org1PublishedEvent,
      overridesFor(org1Owner, limiter),
    );
    expect(throttled.status).toBe(429);
    expect(Number(throttled.headers["Retry-After"])).toBeGreaterThanOrEqual(1);
    expect(throttled.headers["Cache-Control"]).toBe("no-store");

    expect(await countAuditLogs()).toBe(auditBefore);
  });
});
