import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { listMigrationFiles } from "../../scripts/db/with-ephemeral-pg";
import { upsertAthleteProfileInTx } from "@/modules/athlete";
import { MADRID_MUNICIPALITIES } from "@/shared/contracts/madrid-municipalities";
import {
  createPgliteDbExecutor,
  withRlsContext,
  type DbExecutor,
} from "@/shared/infrastructure/db";
import { withSystemBypassTx } from "@/shared/infrastructure/db/admin-client";

const IDS = {
  orgActive: "12000000-0000-4000-8000-000000000001",
  orgSuspended: "12000000-0000-4000-8000-000000000002",
  athleteA: "22000000-0000-4000-8000-000000000001",
  athleteB: "22000000-0000-4000-8000-000000000002",
  orgOwner: "22000000-0000-4000-8000-000000000003",
  adminUser: "22000000-0000-4000-8000-000000000004",
  deletedUser: "22000000-0000-4000-8000-000000000005",
  missingUser: "22999999-9999-4999-8999-999999999999",
  evOpen: "32000000-0000-4000-8000-000000000001",
  evClosed: "32000000-0000-4000-8000-000000000002",
  evDeadlinePassed: "32000000-0000-4000-8000-000000000003",
  evSuspendedOrg: "32000000-0000-4000-8000-000000000004",
  evDraft: "32000000-0000-4000-8000-000000000005",
  modOpenA: "42000000-0000-4000-8000-000000000001",
  modOpenB: "42000000-0000-4000-8000-000000000002",
  modOpenFull: "42000000-0000-4000-8000-000000000003",
  modOpenNoTier: "42000000-0000-4000-8000-000000000004",
  modOpenDupActive: "42000000-0000-4000-8000-000000000005",
  modOpenDupDraft: "42000000-0000-4000-8000-000000000006",
  modOtherEvent: "42000000-0000-4000-8000-000000000007",
  modDeadlinePassed: "42000000-0000-4000-8000-000000000008",
  modSuspendedOrg: "42000000-0000-4000-8000-000000000009",
  modTieBreak: "42000000-0000-4000-8000-000000000010",
  modDraftEvent: "42000000-0000-4000-8000-000000000011",
  modExpiredHolder: "42000000-0000-4000-8000-000000000012",
  tierOpenA: "52000000-0000-4000-8000-000000000001",
  tierOpenBExpensive: "52000000-0000-4000-8000-000000000002",
  tierOpenBCheapLate: "52000000-0000-4000-8000-000000000003",
  tierOpenBCheapEarly: "52000000-0000-4000-8000-000000000004",
  tierOpenFull: "52000000-0000-4000-8000-000000000005",
  tierOpenExpiredOnly: "52000000-0000-4000-8000-000000000006",
  tierOpenDupActive: "52000000-0000-4000-8000-000000000007",
  tierOpenDupDraft: "52000000-0000-4000-8000-000000000008",
  tierOtherEvent: "52000000-0000-4000-8000-000000000009",
  tierDeadlinePassed: "52000000-0000-4000-8000-000000000010",
  tierSuspendedOrg: "52000000-0000-4000-8000-000000000011",
  tierDraftEvent: "52000000-0000-4000-8000-000000000012",
  tierTieIdLow: "52000000-0000-4000-8000-000000000020",
  tierTieIdHigh: "52000000-0000-4000-8000-000000000021",
  tierOpenAExpired: "52000000-0000-4000-8000-000000000022",
  tierExpiredHolder: "52000000-0000-4000-8000-000000000023",
  regDraftA: "62000000-0000-4000-8000-000000000001",
  regDraftAExpired: "62000000-0000-4000-8000-000000000002",
  regDraftANullExpiry: "62000000-0000-4000-8000-000000000003",
  regConfirmedA: "62000000-0000-4000-8000-000000000004",
  regPendingDupA: "62000000-0000-4000-8000-000000000005",
  regOtherDraftA: "62000000-0000-4000-8000-000000000006",
  regDraftClosedEvent: "62000000-0000-4000-8000-000000000007",
  regDraftDeadlinePassed: "62000000-0000-4000-8000-000000000008",
  regDraftSuspendedOrg: "62000000-0000-4000-8000-000000000009",
  regDraftOrgOwner: "62000000-0000-4000-8000-000000000010",
  regDraftStaleTier: "62000000-0000-4000-8000-000000000011",
  regDraftEvent: "62000000-0000-4000-8000-000000000012",
  regMissing: "62999999-9999-4999-8999-999999999999",
  modMissing: "42999999-9999-4999-8999-999999999999",
} as const;

interface PgErrorLike {
  readonly code?: string;
  readonly message?: string;
  readonly cause?: { readonly code?: string; readonly message?: string };
}

interface DraftModalityRpcRow extends Record<string, unknown> {
  readonly id: string;
  readonly registration_code: string;
  readonly user_id: string;
  readonly event_id: string;
  readonly event_modality_id: string;
  readonly price_tier_id: string;
  readonly status: string;
  readonly unit_amount_cents: number;
  readonly fee_cents: number;
  readonly total_cents: number;
  readonly currency: string;
  readonly draft_expires_at_utc: Date | string | null;
  readonly reserved_until_utc: Date | string | null;
  readonly confirmed_at_utc: Date | string | null;
  readonly created_at_utc: Date | string;
  readonly updated_at_utc: Date | string;
  readonly previous_event_modality_id: string;
  readonly previous_price_tier_id: string;
  readonly previous_unit_amount_cents: number;
  readonly previous_fee_cents: number;
  readonly previous_total_cents: number;
  readonly changed: boolean;
}

function getPgError(error: unknown): { code: string; message: string } {
  const err = error as PgErrorLike;
  return {
    code: err?.code ?? err?.cause?.code ?? "",
    message: err?.message ?? err?.cause?.message ?? String(error),
  };
}

let pglite: PGlite;
let executor: DbExecutor;

async function resetFixtures(): Promise<void> {
  const nowMs = Date.now();
  const isoOffset = (days: number): string =>
    new Date(nowMs + days * 24 * 60 * 60 * 1000).toISOString();
  const tieFrom = isoOffset(-5);
  const tieUntil = isoOffset(10);

  await withSystemBypassTx(
    {
      scope: "MIGRATION_OR_SEED",
      correlationId: "99000000-0000-4000-8000-000000000099",
      reason: "Reset P4-MNT-01 integration scenario",
    },
    async (tx) => {
      await tx.query(
        "DROP TRIGGER IF EXISTS test_fail_registrations_update_trg ON public.registrations",
      );
      await tx.query("DROP FUNCTION IF EXISTS public.test_fail_registrations_update()");
      await tx.query("DELETE FROM public.audit_logs");
      await tx.query("DELETE FROM public.athlete_profiles");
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
           ($1, 'athlete.a@test.oak.invalid', 'ATHLETE', false, NULL),
           ($2, 'athlete.b@test.oak.invalid', 'ATHLETE', false, NULL),
           ($3, 'org.owner@test.oak.invalid', 'ATHLETE', false, NULL),
           ($4, 'admin@test.oak.invalid', 'ADMIN', true, NULL),
           ($5, 'deleted@test.oak.invalid', 'ATHLETE', false, $6::timestamptz)`,
        [IDS.athleteA, IDS.athleteB, IDS.orgOwner, IDS.adminUser, IDS.deletedUser, isoOffset(-1)],
      );

      await tx.query(
        `INSERT INTO public.organizations (id, slug, display_name, municipality, public_contact_email, status)
         VALUES
           ($1, 'club-abierto-test', 'Club Abierto Test', 'Cercedilla', 'open@test.oak.invalid', 'ACTIVE'),
           ($2, 'club-suspendido-test', 'Club Suspendido Test', 'Getafe', 'susp@test.oak.invalid', 'SUSPENDED')`,
        [IDS.orgActive, IDS.orgSuspended],
      );

      await tx.query(
        `INSERT INTO public.organization_memberships (id, organization_id, user_id, org_role, status, accepted_at_utc)
         VALUES ('23000000-0000-4000-8000-000000000001', $1, $2, 'ORG_OWNER', 'ACTIVE', $3::timestamptz)`,
        [IDS.orgActive, IDS.orgOwner, isoOffset(-10)],
      );

      const events = [
        [
          IDS.evOpen,
          IDS.orgActive,
          "ev-open-test",
          "Evento Abierto Test",
          "trail",
          "PUBLISHED",
          "Cercedilla",
          isoOffset(30),
          isoOffset(20),
          isoOffset(-5),
        ],
        [
          IDS.evClosed,
          IDS.orgActive,
          "ev-closed-test",
          "Evento Cerrado Test",
          "trail",
          "CLOSED",
          "Navacerrada",
          isoOffset(30),
          isoOffset(20),
          isoOffset(-5),
        ],
        [
          IDS.evDeadlinePassed,
          IDS.orgActive,
          "ev-deadline-test",
          "Evento Plazo Pasado",
          "running",
          "PUBLISHED",
          "Madrid",
          isoOffset(10),
          isoOffset(-0.01),
          isoOffset(-5),
        ],
        [
          IDS.evSuspendedOrg,
          IDS.orgSuspended,
          "ev-susp-test",
          "Evento Org Suspendida",
          "running",
          "PUBLISHED",
          "Getafe",
          isoOffset(30),
          isoOffset(20),
          isoOffset(-5),
        ],
        [
          IDS.evDraft,
          IDS.orgActive,
          "ev-draft-test",
          "Evento Borrador",
          "trail",
          "DRAFT",
          "Guadarrama",
          isoOffset(30),
          isoOffset(20),
          null,
        ],
      ] as const;
      for (const ev of events) {
        await tx.query(
          `INSERT INTO public.events
             (id, organization_id, slug, title, discipline, status, municipality, location_name, starts_at_utc, registration_closes_at_utc, public_contact_email, published_at_utc)
           VALUES ($1, $2, $3, $4, $5, $6, $7, 'Salida Demo', $8::timestamptz, $9::timestamptz, 'ev@test.oak.invalid', $10::timestamptz)`,
          [...ev],
        );
      }

      const modalities = [
        [IDS.modOpenA, IDS.evOpen, "Mod A 10K", 10000, 150, "INICIACION", 90, 20, 1],
        [IDS.modOpenB, IDS.evOpen, "Mod B 21K", 21000, 700, "MEDIO", 210, 20, 2],
        [IDS.modOpenFull, IDS.evOpen, "Mod Full 30K", 30000, 1200, "AVANZADO", 300, 5, 5],
        [IDS.modOpenNoTier, IDS.evOpen, "Mod No Tier", 12000, 300, "MEDIO", 120, 20, 0],
        [IDS.modOpenDupActive, IDS.evOpen, "Mod Dup Active", 14000, 350, "MEDIO", 150, 20, 1],
        [IDS.modOpenDupDraft, IDS.evOpen, "Mod Dup Draft", 16000, 400, "MEDIO", 180, 20, 0],
        [IDS.modOtherEvent, IDS.evClosed, "Mod Other Event", 10000, 50, "INICIACION", 90, 20, 0],
        [
          IDS.modDeadlinePassed,
          IDS.evDeadlinePassed,
          "Mod Deadline",
          10000,
          50,
          "INICIACION",
          90,
          20,
          0,
        ],
        [
          IDS.modSuspendedOrg,
          IDS.evSuspendedOrg,
          "Mod Suspended",
          10000,
          50,
          "INICIACION",
          90,
          20,
          0,
        ],
        [IDS.modTieBreak, IDS.evOpen, "Mod Tie Break", 18000, 500, "MEDIO", 190, 20, 0],
        [IDS.modDraftEvent, IDS.evDraft, "Mod Draft Event", 10000, 50, "INICIACION", 90, 20, 0],
        [
          IDS.modExpiredHolder,
          IDS.evOpen,
          "Mod Expired Holder",
          11000,
          100,
          "INICIACION",
          90,
          20,
          0,
        ],
      ] as const;
      for (const mod of modalities) {
        await tx.query(
          `INSERT INTO public.event_modalities
             (id, event_id, name, distance_meters, elevation_gain_meters, level, time_limit_minutes, capacity_limit, reserved_count)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
          [...mod],
        );
      }

      const tiers = [
        [IDS.tierOpenA, IDS.modOpenA, "A Activa", 2000, 150, 2150, isoOffset(-2), isoOffset(10)],
        [
          IDS.tierOpenAExpired,
          IDS.modOpenA,
          "A Expirada",
          1500,
          100,
          1600,
          isoOffset(-20),
          isoOffset(-3),
        ],
        [
          IDS.tierOpenBExpensive,
          IDS.modOpenB,
          "B Cara",
          3500,
          200,
          3700,
          isoOffset(-10),
          isoOffset(10),
        ],
        [
          IDS.tierOpenBCheapLate,
          IDS.modOpenB,
          "B Barata Tardia",
          2800,
          200,
          3000,
          isoOffset(-2),
          isoOffset(10),
        ],
        [
          IDS.tierOpenBCheapEarly,
          IDS.modOpenB,
          "B Barata Temprana",
          2800,
          200,
          3000,
          isoOffset(-5),
          isoOffset(10),
        ],
        [
          IDS.tierOpenFull,
          IDS.modOpenFull,
          "Full Activa",
          4000,
          200,
          4200,
          isoOffset(-2),
          isoOffset(10),
        ],
        [
          IDS.tierOpenExpiredOnly,
          IDS.modOpenNoTier,
          "Solo Expirada",
          2000,
          100,
          2100,
          isoOffset(-10),
          isoOffset(-1),
        ],
        [
          IDS.tierOpenDupActive,
          IDS.modOpenDupActive,
          "Dup Active Activa",
          2500,
          150,
          2650,
          isoOffset(-2),
          isoOffset(10),
        ],
        [
          IDS.tierOpenDupDraft,
          IDS.modOpenDupDraft,
          "Dup Draft Activa",
          2600,
          150,
          2750,
          isoOffset(-2),
          isoOffset(10),
        ],
        [
          IDS.tierOtherEvent,
          IDS.modOtherEvent,
          "Otro Evento",
          1900,
          100,
          2000,
          isoOffset(-2),
          isoOffset(10),
        ],
        [
          IDS.tierDeadlinePassed,
          IDS.modDeadlinePassed,
          "Deadline",
          1800,
          100,
          1900,
          isoOffset(-10),
          isoOffset(10),
        ],
        [
          IDS.tierSuspendedOrg,
          IDS.modSuspendedOrg,
          "Suspended",
          1800,
          100,
          1900,
          isoOffset(-10),
          isoOffset(10),
        ],
        [
          IDS.tierDraftEvent,
          IDS.modDraftEvent,
          "Draft Ev",
          1800,
          100,
          1900,
          isoOffset(-2),
          isoOffset(10),
        ],
        [IDS.tierTieIdHigh, IDS.modTieBreak, "Tie High UUID", 2200, 100, 2300, tieFrom, tieUntil],
        [IDS.tierTieIdLow, IDS.modTieBreak, "Tie Low UUID", 2200, 100, 2300, tieFrom, tieUntil],
        [
          IDS.tierExpiredHolder,
          IDS.modExpiredHolder,
          "Expired Holder Activa",
          2100,
          100,
          2200,
          isoOffset(-2),
          isoOffset(10),
        ],
      ] as const;
      for (const tier of tiers) {
        await tx.query(
          `INSERT INTO public.price_tiers
             (id, event_modality_id, label, amount_cents, management_fee_cents, total_cents, valid_from_utc, valid_until_utc, max_quantity)
           VALUES ($1, $2, $3, $4, $5, $6, $7::timestamptz, $8::timestamptz, 20)`,
          [...tier],
        );
      }

      const registrations = [
        [
          IDS.regDraftA,
          "OAK-AAAA-0001",
          IDS.athleteA,
          IDS.evOpen,
          IDS.modOpenA,
          IDS.tierOpenA,
          "DRAFT",
          2000,
          150,
          2150,
          isoOffset(1),
          null,
          null,
          isoOffset(-1),
        ],
        [
          IDS.regDraftAExpired,
          "OAK-AAAA-0002",
          IDS.athleteA,
          IDS.evOpen,
          IDS.modExpiredHolder,
          IDS.tierExpiredHolder,
          "DRAFT",
          2100,
          100,
          2200,
          isoOffset(-0.01),
          null,
          null,
          isoOffset(-1),
        ],
        [
          IDS.regDraftANullExpiry,
          "OAK-AAAA-0003",
          IDS.athleteA,
          IDS.evOpen,
          IDS.modOpenNoTier,
          IDS.tierOpenExpiredOnly,
          "DRAFT",
          2000,
          100,
          2100,
          null,
          null,
          null,
          isoOffset(-1),
        ],
        [
          IDS.regConfirmedA,
          "OAK-AAAA-0004",
          IDS.athleteA,
          IDS.evOpen,
          IDS.modOpenA,
          IDS.tierOpenA,
          "CONFIRMED",
          2000,
          150,
          2150,
          null,
          null,
          isoOffset(-1),
          isoOffset(-1),
        ],
        [
          IDS.regPendingDupA,
          "OAK-AAAA-0005",
          IDS.athleteA,
          IDS.evOpen,
          IDS.modOpenDupActive,
          IDS.tierOpenDupActive,
          "PENDING_PAYMENT",
          2500,
          150,
          2650,
          null,
          isoOffset(0.1),
          null,
          isoOffset(-1),
        ],
        [
          IDS.regOtherDraftA,
          "OAK-AAAA-0006",
          IDS.athleteA,
          IDS.evOpen,
          IDS.modOpenDupDraft,
          IDS.tierOpenDupDraft,
          "DRAFT",
          2600,
          150,
          2750,
          isoOffset(1),
          null,
          null,
          isoOffset(-1),
        ],
        [
          IDS.regDraftClosedEvent,
          "OAK-AAAA-0007",
          IDS.athleteA,
          IDS.evClosed,
          IDS.modOtherEvent,
          IDS.tierOtherEvent,
          "DRAFT",
          1900,
          100,
          2000,
          isoOffset(1),
          null,
          null,
          isoOffset(-1),
        ],
        [
          IDS.regDraftDeadlinePassed,
          "OAK-AAAA-0008",
          IDS.athleteA,
          IDS.evDeadlinePassed,
          IDS.modDeadlinePassed,
          IDS.tierDeadlinePassed,
          "DRAFT",
          1800,
          100,
          1900,
          isoOffset(1),
          null,
          null,
          isoOffset(-1),
        ],
        [
          IDS.regDraftSuspendedOrg,
          "OAK-AAAA-0009",
          IDS.athleteA,
          IDS.evSuspendedOrg,
          IDS.modSuspendedOrg,
          IDS.tierSuspendedOrg,
          "DRAFT",
          1800,
          100,
          1900,
          isoOffset(1),
          null,
          null,
          isoOffset(-1),
        ],
        [
          IDS.regDraftOrgOwner,
          "OAK-AAAA-0010",
          IDS.orgOwner,
          IDS.evOpen,
          IDS.modOpenA,
          IDS.tierOpenA,
          "DRAFT",
          2000,
          150,
          2150,
          isoOffset(1),
          null,
          null,
          isoOffset(-1),
        ],
        [
          IDS.regDraftStaleTier,
          "OAK-AAAA-0011",
          IDS.athleteB,
          IDS.evOpen,
          IDS.modOpenA,
          IDS.tierOpenAExpired,
          "DRAFT",
          1500,
          100,
          1600,
          isoOffset(1),
          null,
          null,
          isoOffset(-2),
        ],
        [
          IDS.regDraftEvent,
          "OAK-AAAA-0012",
          IDS.athleteA,
          IDS.evDraft,
          IDS.modDraftEvent,
          IDS.tierDraftEvent,
          "DRAFT",
          1800,
          100,
          1900,
          isoOffset(1),
          null,
          null,
          isoOffset(-1),
        ],
      ] as const;
      for (const reg of registrations) {
        await tx.query(
          `INSERT INTO public.registrations
             (id, registration_code, user_id, event_id, event_modality_id, price_tier_id, status, unit_amount_cents, fee_cents, total_cents, draft_expires_at_utc, reserved_until_utc, confirmed_at_utc, updated_at_utc)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::timestamptz, $12::timestamptz, $13::timestamptz, $14::timestamptz)`,
          [...reg],
        );
      }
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
  await resetFixtures();
});

afterAll(async () => {
  await executor.close();
});

describe("P4-MNT-01 oak_change_draft_modality RPC & security invariants", () => {
  it("verifies SECURITY DEFINER metadata, 2-arg signature, least-privilege grants, and intact guard trigger", async () => {
    const fnMeta = await executor.query<{
      proname: string;
      prosecdef: boolean;
      proconfig: string[] | null;
      nargs: number;
    }>(
      `SELECT p.proname, p.prosecdef, p.proconfig, p.pronargs AS nargs
       FROM pg_proc p
       JOIN pg_namespace n ON n.oid = p.pronamespace
       WHERE n.nspname = 'public'
         AND p.proname IN ('oak_change_draft_modality', 'oak_guard_registrations_update')
       ORDER BY p.proname`,
    );
    expect(fnMeta.rows).toEqual([
      {
        proname: "oak_change_draft_modality",
        prosecdef: true,
        proconfig: ["search_path=public, pg_temp"],
        nargs: 2,
      },
      {
        proname: "oak_guard_registrations_update",
        prosecdef: false,
        proconfig: ["search_path=public, pg_temp"],
        nargs: 0,
      },
    ]);

    await expect(
      withRlsContext(
        { kind: "anonymous" },
        async (tx) =>
          tx.query("SELECT * FROM public.oak_change_draft_modality($1::uuid, $2::uuid)", [
            IDS.regDraftA,
            IDS.modOpenB,
          ]),
        executor,
      ),
    ).rejects.toThrow(/permission denied/i);

    await expect(
      executor.transaction(async (tx) => {
        await tx.query("SET LOCAL ROLE oak_app_runtime");
        await tx.query("SELECT * FROM public.oak_change_draft_modality($1::uuid, $2::uuid)", [
          IDS.regDraftA,
          IDS.modOpenB,
        ]);
      }),
    ).rejects.toThrow(/permission denied/i);

    await expect(
      withRlsContext(
        { kind: "authenticated", userId: IDS.athleteA },
        async (tx) =>
          tx.query(
            "UPDATE public.registrations SET event_modality_id = $2::uuid, total_cents = 0 WHERE id = $1::uuid",
            [IDS.regDraftA, IDS.modOpenB],
          ),
        executor,
      ),
    ).rejects.toThrow(/P2-002 P2/);
  });

  it("changes modality, selects deterministic active tier (total -> valid_from -> id), supports ORG_OWNER as athlete, and is idempotent", async () => {
    const updated = await withRlsContext(
      { kind: "authenticated", userId: IDS.athleteA },
      async (tx) => {
        const claimsBefore = await tx.query<{ claims: string | null }>(
          "SELECT current_setting('request.jwt.claims', true) AS claims",
        );
        const res = await tx.query<DraftModalityRpcRow>(
          "SELECT * FROM public.oak_change_draft_modality($1::uuid, $2::uuid)",
          [IDS.regDraftA, IDS.modOpenB],
        );
        const claimsAfter = await tx.query<{ claims: string | null }>(
          "SELECT current_setting('request.jwt.claims', true) AS claims",
        );
        expect(claimsAfter.rows[0]?.claims).toBe(claimsBefore.rows[0]?.claims);
        expect(claimsAfter.rows[0]?.claims).not.toContain("service_role");
        expect(claimsAfter.rows[0]?.claims).not.toContain("SYSTEM_COMPENSATION");

        await tx.query("SAVEPOINT sp_direct_update");
        let directUpdateError = "";
        try {
          await tx.query("UPDATE public.registrations SET total_cents = 0 WHERE id = $1::uuid", [
            IDS.regDraftA,
          ]);
        } catch (error) {
          directUpdateError = getPgError(error).message;
          await tx.query("ROLLBACK TO SAVEPOINT sp_direct_update");
        }
        await tx.query("RELEASE SAVEPOINT sp_direct_update");
        expect(directUpdateError).toContain("P2-002 P2");

        return res.rows[0];
      },
      executor,
    );

    expect(updated).toMatchObject({
      id: IDS.regDraftA,
      user_id: IDS.athleteA,
      event_id: IDS.evOpen,
      event_modality_id: IDS.modOpenB,
      price_tier_id: IDS.tierOpenBCheapEarly,
      unit_amount_cents: 2800,
      fee_cents: 200,
      total_cents: 3000,
      currency: "EUR",
      previous_event_modality_id: IDS.modOpenA,
      previous_price_tier_id: IDS.tierOpenA,
      previous_unit_amount_cents: 2000,
      previous_fee_cents: 150,
      previous_total_cents: 2150,
      changed: true,
    });

    const firstUpdatedAt = new Date(String(updated?.updated_at_utc)).toISOString();

    const idempotent = await withRlsContext(
      { kind: "authenticated", userId: IDS.athleteA },
      async (tx) =>
        (
          await tx.query<DraftModalityRpcRow>(
            "SELECT * FROM public.oak_change_draft_modality($1::uuid, $2::uuid)",
            [IDS.regDraftA, IDS.modOpenB],
          )
        ).rows[0],
      executor,
    );

    expect(idempotent).toMatchObject({
      event_modality_id: IDS.modOpenB,
      price_tier_id: IDS.tierOpenBCheapEarly,
      previous_event_modality_id: IDS.modOpenB,
      previous_price_tier_id: IDS.tierOpenBCheapEarly,
      changed: false,
    });
    expect(new Date(String(idempotent?.updated_at_utc)).toISOString()).toBe(firstUpdatedAt);

    const tieBroken = await withRlsContext(
      { kind: "authenticated", userId: IDS.athleteA },
      async (tx) =>
        (
          await tx.query<DraftModalityRpcRow>(
            "SELECT * FROM public.oak_change_draft_modality($1::uuid, $2::uuid)",
            [IDS.regDraftA, IDS.modTieBreak],
          )
        ).rows[0],
      executor,
    );
    expect(tieBroken?.price_tier_id).toBe(IDS.tierTieIdLow);
    expect(tieBroken?.changed).toBe(true);

    const orgOwnerAsAthlete = await withRlsContext(
      { kind: "authenticated", userId: IDS.orgOwner },
      async (tx) =>
        (
          await tx.query<DraftModalityRpcRow>(
            "SELECT * FROM public.oak_change_draft_modality($1::uuid, $2::uuid)",
            [IDS.regDraftOrgOwner, IDS.modOpenB],
          )
        ).rows[0],
      executor,
    );
    expect(orgOwnerAsAthlete?.event_modality_id).toBe(IDS.modOpenB);
    expect(orgOwnerAsAthlete?.changed).toBe(true);

    const repricedSameModality = await withRlsContext(
      { kind: "authenticated", userId: IDS.athleteB },
      async (tx) =>
        (
          await tx.query<DraftModalityRpcRow>(
            "SELECT * FROM public.oak_change_draft_modality($1::uuid, $2::uuid)",
            [IDS.regDraftStaleTier, IDS.modOpenA],
          )
        ).rows[0],
      executor,
    );
    expect(repricedSameModality).toMatchObject({
      event_modality_id: IDS.modOpenA,
      price_tier_id: IDS.tierOpenA,
      total_cents: 2150,
      previous_event_modality_id: IDS.modOpenA,
      previous_price_tier_id: IDS.tierOpenAExpired,
      previous_total_cents: 1600,
      changed: true,
    });
  });

  it("enforces all sequential negative validation cases with exact SQLSTATE and OAK_* prefixes", async () => {
    const expectRpcError = async (
      run: () => Promise<unknown>,
      expectedCode: string,
      expectedPrefix: string,
    ): Promise<void> => {
      try {
        await run();
        throw new Error(`Expected ${expectedCode} ${expectedPrefix} but RPC succeeded`);
      } catch (error) {
        const pgErr = getPgError(error);
        expect(pgErr.code).toBe(expectedCode);
        expect(pgErr.message).toContain(expectedPrefix);
      }
    };

    const callAs = (userId: string, regId: string, modId: string) =>
      withRlsContext(
        { kind: "authenticated", userId },
        (tx) =>
          tx.query("SELECT * FROM public.oak_change_draft_modality($1::uuid, $2::uuid)", [
            regId,
            modId,
          ]),
        executor,
      );

    // 1. NULL params -> 22023 OAK_INVALID_ARGUMENT
    await expectRpcError(
      () =>
        withRlsContext(
          { kind: "authenticated", userId: IDS.athleteA },
          (tx) =>
            tx.query("SELECT * FROM public.oak_change_draft_modality(NULL::uuid, $1::uuid)", [
              IDS.modOpenB,
            ]),
          executor,
        ),
      "22023",
      "OAK_INVALID_ARGUMENT",
    );
    await expectRpcError(
      () =>
        withRlsContext(
          { kind: "authenticated", userId: IDS.athleteA },
          (tx) =>
            tx.query("SELECT * FROM public.oak_change_draft_modality($1::uuid, NULL::uuid)", [
              IDS.regDraftA,
            ]),
          executor,
        ),
      "22023",
      "OAK_INVALID_ARGUMENT",
    );

    // 2. Missing sub claim -> 42501 OAK_UNAUTHORIZED
    await expectRpcError(
      () =>
        executor.transaction(async (tx) => {
          await tx.query("SET LOCAL ROLE oak_app_runtime");
          await tx.query("SET LOCAL ROLE authenticated");
          await tx.query("SELECT set_config('request.jwt.claims', '{}', true)");
          await tx.query("SELECT * FROM public.oak_change_draft_modality($1::uuid, $2::uuid)", [
            IDS.regDraftA,
            IDS.modOpenB,
          ]);
        }),
      "42501",
      "OAK_UNAUTHORIZED",
    );

    // 3. Missing user / soft-deleted user / ADMIN -> 42501 OAK_FORBIDDEN
    for (const actorId of [IDS.missingUser, IDS.deletedUser, IDS.adminUser]) {
      await expectRpcError(
        () => callAs(actorId, IDS.regDraftA, IDS.modOpenB),
        "42501",
        "OAK_FORBIDDEN",
      );
    }

    // 4. Registration not found -> P0002 OAK_REGISTRATION_NOT_FOUND
    await expectRpcError(
      () => callAs(IDS.athleteA, IDS.regMissing, IDS.modOpenB),
      "P0002",
      "OAK_REGISTRATION_NOT_FOUND",
    );

    // 5. Cross-user registration -> 42501 OAK_FORBIDDEN
    await expectRpcError(
      () => callAs(IDS.athleteB, IDS.regDraftA, IDS.modOpenB),
      "42501",
      "OAK_FORBIDDEN",
    );

    // 6. Non-DRAFT status -> 23514 OAK_REGISTRATION_NOT_DRAFT
    await expectRpcError(
      () => callAs(IDS.athleteA, IDS.regConfirmedA, IDS.modOpenB),
      "23514",
      "OAK_REGISTRATION_NOT_DRAFT",
    );

    // 7. Expired draft / NULL expiry -> P0001 OAK_REGISTRATION_DRAFT_EXPIRED
    for (const regId of [IDS.regDraftAExpired, IDS.regDraftANullExpiry]) {
      await expectRpcError(
        () => callAs(IDS.athleteA, regId, IDS.modOpenB),
        "P0001",
        "OAK_REGISTRATION_DRAFT_EXPIRED",
      );
    }

    // 8. Event CLOSED / DRAFT / Org SUSPENDED -> P0001 OAK_EVENT_NOT_OPEN
    for (const [regId, modId] of [
      [IDS.regDraftClosedEvent, IDS.modOtherEvent],
      [IDS.regDraftEvent, IDS.modDraftEvent],
      [IDS.regDraftSuspendedOrg, IDS.modSuspendedOrg],
    ] as const) {
      await expectRpcError(() => callAs(IDS.athleteA, regId, modId), "P0001", "OAK_EVENT_NOT_OPEN");
    }

    // 9. Deadline passed -> P0001 OAK_REGISTRATION_DEADLINE_PASSED
    await expectRpcError(
      () => callAs(IDS.athleteA, IDS.regDraftDeadlinePassed, IDS.modDeadlinePassed),
      "P0001",
      "OAK_REGISTRATION_DEADLINE_PASSED",
    );

    // 10. Modality missing or from another event -> P0002 OAK_MODALITY_NOT_FOUND
    for (const modId of [IDS.modMissing, IDS.modOtherEvent]) {
      await expectRpcError(
        () => callAs(IDS.athleteA, IDS.regDraftA, modId),
        "P0002",
        "OAK_MODALITY_NOT_FOUND",
      );
    }

    // 11. Capacity exhausted -> P0001 OAK_CAPACITY_EXHAUSTED
    await expectRpcError(
      () => callAs(IDS.athleteA, IDS.regDraftA, IDS.modOpenFull),
      "P0001",
      "OAK_CAPACITY_EXHAUSTED",
    );

    // 12. No active price tier -> P0001 OAK_NO_ACTIVE_PRICE_TIER
    await expectRpcError(
      () => callAs(IDS.athleteA, IDS.regDraftA, IDS.modOpenNoTier),
      "P0001",
      "OAK_NO_ACTIVE_PRICE_TIER",
    );

    // 13a. Duplicate active registration (PENDING_PAYMENT) -> 23505 OAK_DUPLICATE_ACTIVE_REGISTRATION
    await expectRpcError(
      () => callAs(IDS.athleteA, IDS.regDraftA, IDS.modOpenDupActive),
      "23505",
      "OAK_DUPLICATE_ACTIVE_REGISTRATION",
    );

    // 13b. Duplicate draft modality -> 23505 OAK_DUPLICATE_DRAFT_MODALITY (no internal DELETE)
    await expectRpcError(
      () => callAs(IDS.athleteA, IDS.regDraftA, IDS.modOpenDupDraft),
      "23505",
      "OAK_DUPLICATE_DRAFT_MODALITY",
    );

    const remainingDraft = await withSystemBypassTx(
      {
        scope: "MIGRATION_OR_SEED",
        correlationId: "99000000-0000-4000-8000-000000000098",
        reason: "Verify no internal DELETE on duplicate draft conflict",
      },
      (tx) =>
        tx.query("SELECT id FROM public.registrations WHERE id = $1::uuid", [IDS.regOtherDraftA]),
      executor,
    );
    expect(remainingDraft.rows).toHaveLength(1);
  });

  it("restores request.jwt.claims without leaking SYSTEM_COMPENSATION on UPDATE failure inside SAVEPOINT", async () => {
    await withSystemBypassTx(
      {
        scope: "MIGRATION_OR_SEED",
        correlationId: "99000000-0000-4000-8000-000000000097",
        reason: "Install temporary trigger to test EXCEPTION WHEN OTHERS claim restoration",
      },
      async (tx) => {
        await tx.query(`
          CREATE OR REPLACE FUNCTION public.test_fail_registrations_update()
          RETURNS TRIGGER LANGUAGE plpgsql AS $$
          BEGIN
            RAISE EXCEPTION 'TEST_INDUCED_UPDATE_FAILURE' USING ERRCODE = 'P0001';
          END;
          $$;
        `);
        await tx.query(`
          CREATE TRIGGER test_fail_registrations_update_trg
            BEFORE UPDATE ON public.registrations
            FOR EACH ROW
            EXECUTE FUNCTION public.test_fail_registrations_update();
        `);
      },
      executor,
    );

    await withRlsContext(
      { kind: "authenticated", userId: IDS.athleteA },
      async (tx) => {
        const claimsBefore = await tx.query<{ claims: string | null }>(
          "SELECT current_setting('request.jwt.claims', true) AS claims",
        );

        await tx.query("SAVEPOINT sp_rpc_fail");
        let caughtMessage = "";
        try {
          await tx.query("SELECT * FROM public.oak_change_draft_modality($1::uuid, $2::uuid)", [
            IDS.regDraftA,
            IDS.modOpenB,
          ]);
        } catch (error) {
          caughtMessage = getPgError(error).message;
          await tx.query("ROLLBACK TO SAVEPOINT sp_rpc_fail");
        }
        expect(caughtMessage).toContain("TEST_INDUCED_UPDATE_FAILURE");

        const claimsAfter = await tx.query<{ claims: string | null }>(
          "SELECT current_setting('request.jwt.claims', true) AS claims",
        );
        expect(claimsAfter.rows[0]?.claims).toBe(claimsBefore.rows[0]?.claims);
        expect(claimsAfter.rows[0]?.claims).not.toContain("service_role");
        expect(claimsAfter.rows[0]?.claims).not.toContain("SYSTEM_COMPENSATION");

        await tx.query("RELEASE SAVEPOINT sp_rpc_fail");
      },
      executor,
    );
  });

  it("maintains 55/55 Madrid municipality parity with SQL oak_is_valid_madrid_municipality", async () => {
    for (const entry of MADRID_MUNICIPALITIES) {
      const res = await executor.query<{ ok_norm: boolean; ok_label: boolean }>(
        `SELECT
           public.oak_is_valid_madrid_municipality($1) AS ok_norm,
           public.oak_is_valid_madrid_municipality($2) AS ok_label`,
        [entry.normalized, entry.label],
      );
      expect(res.rows[0]).toEqual({ ok_norm: true, ok_label: true });
    }
    const invalidRes = await executor.query<{ ok: boolean }>(
      "SELECT public.oak_is_valid_madrid_municipality('Barcelona') AS ok",
    );
    expect(invalidRes.rows[0]?.ok).toBe(false);
  });
});

describe("P4-MNT-01 upsertAthleteProfileInTx (AMB-P402-03)", () => {
  it("defaults preferred_disciplines on INSERT, preserves undefined on UPDATE, clears explicit null, enforces D1-09, and writes no AuditLog", async () => {
    const t1 = "2026-12-27T12:00:00.000Z";
    const t2 = "2026-12-27T12:05:00.000Z";
    const t3 = "2026-12-27T12:10:00.000Z";

    const inserted = await withRlsContext(
      { kind: "authenticated", userId: IDS.athleteA },
      (tx) =>
        upsertAthleteProfileInTx(tx, {
          userId: IDS.athleteA,
          profile: { fullName: "Atleta Prep Demo" },
          nowUtc: t1,
        }),
      executor,
    );
    expect(inserted).toEqual({
      userId: IDS.athleteA,
      fullName: "Atleta Prep Demo",
      birthDate: null,
      phone: null,
      municipality: null,
      emergencyContactName: null,
      emergencyContactPhone: null,
      preferredDisciplines: ["trail"],
      preferredLevel: null,
      documentType: null,
      documentNumber: null,
      d109LockStatus: "blocked_by_D1_09",
    });

    const populated = await withRlsContext(
      { kind: "authenticated", userId: IDS.athleteA },
      (tx) =>
        upsertAthleteProfileInTx(tx, {
          userId: IDS.athleteA,
          profile: {
            fullName: "Atleta Prep Demo 2",
            birthDate: "1990-05-10",
            phone: "+34600000011",
            municipality: "Cercedilla",
            emergencyContactName: "Contacto Demo",
            emergencyContactPhone: "+34600000012",
            preferredDisciplines: ["running"],
            preferredLevel: "AVANZADO",
          },
          nowUtc: t2,
        }),
      executor,
    );
    expect(populated).toMatchObject({
      fullName: "Atleta Prep Demo 2",
      birthDate: "1990-05-10",
      phone: "+34600000011",
      municipality: "Cercedilla",
      emergencyContactName: "Contacto Demo",
      emergencyContactPhone: "+34600000012",
      preferredDisciplines: ["running"],
      preferredLevel: "AVANZADO",
      documentType: null,
      documentNumber: null,
    });

    const preserved = await withRlsContext(
      { kind: "authenticated", userId: IDS.athleteA },
      (tx) =>
        upsertAthleteProfileInTx(tx, {
          userId: IDS.athleteA,
          profile: { fullName: "Atleta Prep Conservado" },
          nowUtc: t3,
        }),
      executor,
    );
    expect(preserved).toMatchObject({
      fullName: "Atleta Prep Conservado",
      birthDate: "1990-05-10",
      phone: "+34600000011",
      municipality: "Cercedilla",
      emergencyContactName: "Contacto Demo",
      emergencyContactPhone: "+34600000012",
      preferredDisciplines: ["running"],
      preferredLevel: "AVANZADO",
      documentType: null,
      documentNumber: null,
    });

    const cleared = await withRlsContext(
      { kind: "authenticated", userId: IDS.athleteA },
      (tx) =>
        upsertAthleteProfileInTx(tx, {
          userId: IDS.athleteA,
          profile: {
            fullName: "Atleta Prep Limpiado",
            birthDate: null,
            phone: null,
            municipality: null,
            emergencyContactName: null,
            emergencyContactPhone: null,
            preferredLevel: null,
          },
          nowUtc: t3,
        }),
      executor,
    );
    expect(cleared).toMatchObject({
      fullName: "Atleta Prep Limpiado",
      birthDate: null,
      phone: null,
      municipality: null,
      emergencyContactName: null,
      emergencyContactPhone: null,
      preferredDisciplines: ["running"],
      preferredLevel: null,
      documentType: null,
      documentNumber: null,
    });

    await expect(
      withRlsContext(
        { kind: "authenticated", userId: IDS.athleteB },
        (tx) =>
          upsertAthleteProfileInTx(tx, {
            userId: IDS.athleteA,
            profile: { fullName: "Intento Cruzado" },
            nowUtc: t3,
          }),
        executor,
      ),
    ).rejects.toThrow(/row-level security/i);

    const auditCount = await withSystemBypassTx(
      {
        scope: "MIGRATION_OR_SEED",
        correlationId: "99000000-0000-4000-8000-000000000096",
        reason: "Verify upsertAthleteProfileInTx emits zero hidden AuditLog rows",
      },
      (tx) => tx.query<{ cnt: string }>("SELECT COUNT(*)::text AS cnt FROM public.audit_logs"),
      executor,
    );
    expect(Number(auditCount.rows[0]?.cnt ?? "1")).toBe(0);
  });
});
