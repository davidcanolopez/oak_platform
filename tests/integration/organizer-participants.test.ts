import fs from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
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
  createPgOrganizerParticipantsRepository,
  executeListEventParticipantsRoute,
  OrganizerParticipantsListResponseSchema,
  type OrganizerParticipantsListResponse,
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
const REFERENCE_NOW = new Date("2026-12-30T10:00:00.000Z");
const CORRELATION_ID = "d5070000-0000-4000-8000-000000000001";

const IDS = {
  org1: "10000000-0000-4000-8000-000000000001",
  org2: "10000000-0000-4000-8000-000000000002",
  orgSuspended: "10000000-0000-4000-8000-000000000507",
  athleteA: "20000000-0000-4000-8000-000000000001",
  org1Owner: "20000000-0000-4000-8000-000000000003",
  org2Owner: "20000000-0000-4000-8000-000000000004",
  org1Invited: "20000000-0000-4000-8000-000000000005",
  org1Revoked: "20000000-0000-4000-8000-000000000006",
  org2Viewer: "20000000-0000-4000-8000-000000000007",
  adminMfa: "20000000-0000-4000-8000-000000000008",
  org1Manager: "20000000-0000-4000-8000-000000000501",
  org1Viewer: "20000000-0000-4000-8000-000000000502",
  org1RevokedAndOrg2Active: "20000000-0000-4000-8000-000000000503",
  suspendedOrgOwner: "20000000-0000-4000-8000-000000000504",
  suspendedAndOrg2Active: "20000000-0000-4000-8000-000000000505",
  athleteConfirmedFull: "20000000-0000-4000-8000-000000000511",
  athletePending: "20000000-0000-4000-8000-000000000512",
  athleteCancelled: "20000000-0000-4000-8000-000000000513",
  athleteRefunded: "20000000-0000-4000-8000-000000000514",
  athleteDraftWithRow: "20000000-0000-4000-8000-000000000515",
  athleteOrphanNoRow: "20000000-0000-4000-8000-000000000516",
  athleteAnonymized: "20000000-0000-4000-8000-000000000517",
  org1PublishedEvent: "40000000-0000-4000-8000-000000000001",
  org1DraftEvent: "40000000-0000-4000-8000-000000000004",
  org1CancelledEvent: "40000000-0000-4000-8000-000000000005",
  org1CompletedEvent: "40000000-0000-4000-8000-000000000006",
  suspendedEvent: "40000000-0000-4000-8000-000000000507",
  missingEvent: "49999999-9999-4999-8999-999999999999",
  mod1Short: "50000000-0000-4000-8000-000000000001",
  mod2Long: "50000000-0000-4000-8000-000000000002",
  modOtherEvent: "50000000-0000-4000-8000-000000000008",
  modMissing: "59999999-9999-4999-8999-999999999999",
  tier1: "60000000-0000-4000-8000-000000000001",
  tier2: "60000000-0000-4000-8000-000000000002",
  regSeedConfirmed: "70000000-0000-4000-8000-000000000003",
  regConfirmedFull: "70000000-0000-4000-8000-000000000511",
  regPending: "70000000-0000-4000-8000-000000000512",
  regCancelled: "70000000-0000-4000-8000-000000000513",
  regRefunded: "70000000-0000-4000-8000-000000000514",
  regDraftWithParticipant: "70000000-0000-4000-8000-000000000515",
  regOrphanNoParticipant: "70000000-0000-4000-8000-000000000516",
  regAnonymized: "70000000-0000-4000-8000-000000000517",
  regTieBreakA: "70000000-0000-4000-8000-000000000518",
  regTieBreakB: "70000000-0000-4000-8000-000000000519",
} as const;

const EXPECTED_ROW_KEYS = [
  "anonymizedAtUtc",
  "clubOrTeam",
  "confirmedAtUtc",
  "currency",
  "documentNumber",
  "documentType",
  "email",
  "emergencyContact",
  "eventModalityId",
  "fullName",
  "modalityName",
  "phone",
  "registrationCode",
  "registrationId",
  "status",
  "totalCents",
];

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

function getReq(reqPath: string, correlationId = CORRELATION_ID): Request {
  return new Request(`${APP_URL}${reqPath}`, {
    method: "GET",
    headers: { "x-correlation-id": correlationId },
  });
}

function overridesFor(
  actor: AuthenticatedActorContext | ReturnType<typeof createAnonymousActorContext>,
  rateLimiter = createInMemoryRateLimiter(),
) {
  const executor = sharedExecutor!;
  return {
    actor,
    organizationRepository: createPgOrganizationRepository(executor),
    organizerEventsRepository: createPgOrganizerEventsRepository(executor),
    organizerParticipantsRepository: createPgOrganizerParticipantsRepository(executor),
    rateLimiter,
    appUrl: APP_URL,
    appEnv: "test",
    nowUtc: REFERENCE_NOW,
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
      correlationId: "d5070000-0000-4000-8000-000000000099",
      reason:
        "Seed synthetic roster, RBAC, suspended org, orphan and anonymized BR-01 rows for P5-007.",
    },
    async (tx) => {
      const nowIso = REFERENCE_NOW.toISOString();

      await tx.query(
        `INSERT INTO public.organizations
           (id, slug, display_name, region, municipality, public_description, public_contact_email, status)
         VALUES
           ($1::uuid, 'club-suspendido-p507', 'Club Suspendido Demo', 'Comunidad de Madrid', 'Madrid', 'Organización sintética suspendida.', 'suspendido.p507@oak-demo.invalid', 'SUSPENDED')`,
        [IDS.orgSuspended],
      );

      await tx.query(
        `INSERT INTO public.events
           (id, organization_id, slug, title, discipline, status, region, municipality, location_name, starts_at_utc, registration_closes_at_utc, timezone, regulation_summary, cancellation_policy_summary, public_contact_email)
         VALUES
           ($1::uuid, $2::uuid, 'evento-suspendido-p507', 'Evento Suspendido P507', 'running', 'PUBLISHED', 'Comunidad de Madrid', 'Madrid', 'Parque Sintético', '2027-07-01T08:00:00Z', '2027-06-28T21:59:59Z', 'Europe/Madrid', 'Reglamento.', 'Cancelación.', 'evento.susp.p507@oak-demo.invalid')`,
        [IDS.suspendedEvent, IDS.orgSuspended],
      );

      const syntheticUsers: readonly [string, string][] = [
        [IDS.org1Manager, "org1.manager.p507@oak-demo.invalid"],
        [IDS.org1Viewer, "org1.viewer.p507@oak-demo.invalid"],
        [IDS.org1RevokedAndOrg2Active, "org1.revoked.org2.active.p507@oak-demo.invalid"],
        [IDS.suspendedOrgOwner, "susp.owner.p507@oak-demo.invalid"],
        [IDS.suspendedAndOrg2Active, "susp.org2.p507@oak-demo.invalid"],
        [IDS.athleteConfirmedFull, "corredor.confirmado.p507@oak-demo.invalid"],
        [IDS.athletePending, "corredor.pendiente.p507@oak-demo.invalid"],
        [IDS.athleteCancelled, "corredor.cancelado.p507@oak-demo.invalid"],
        [IDS.athleteRefunded, "corredor.reembolsado.p507@oak-demo.invalid"],
        [IDS.athleteDraftWithRow, "corredor.borrador.p507@oak-demo.invalid"],
        [IDS.athleteOrphanNoRow, "corredor.huerfano.p507@oak-demo.invalid"],
        [IDS.athleteAnonymized, "real.not.leaked@oak-demo.invalid"],
      ];
      for (const [userId, email] of syntheticUsers) {
        await tx.query(
          `INSERT INTO public.users (id, email, platform_role, email_verified_at_utc, mfa_enabled)
           VALUES ($1::uuid, $2, 'ATHLETE', $3::timestamptz, false)`,
          [userId, email, nowIso],
        );
      }

      await tx.query(
        `INSERT INTO public.organization_memberships
           (id, organization_id, user_id, org_role, status, accepted_at_utc, revoked_at_utc)
         VALUES
           ('30000000-0000-4000-8000-000000000501'::uuid, $1::uuid, $3::uuid, 'ORG_MANAGER', 'ACTIVE', $8::timestamptz, NULL),
           ('30000000-0000-4000-8000-000000000502'::uuid, $1::uuid, $4::uuid, 'ORG_VIEWER', 'ACTIVE', $8::timestamptz, NULL),
           ('30000000-0000-4000-8000-000000000503'::uuid, $1::uuid, $5::uuid, 'ORG_MANAGER', 'REVOKED', $8::timestamptz, $8::timestamptz),
           ('30000000-0000-4000-8000-000000000504'::uuid, $2::uuid, $5::uuid, 'ORG_VIEWER', 'ACTIVE', $8::timestamptz, NULL),
           ('30000000-0000-4000-8000-000000000505'::uuid, $9::uuid, $6::uuid, 'ORG_OWNER', 'ACTIVE', $8::timestamptz, NULL),
           ('30000000-0000-4000-8000-000000000506'::uuid, $9::uuid, $7::uuid, 'ORG_OWNER', 'ACTIVE', $8::timestamptz, NULL),
           ('30000000-0000-4000-8000-000000000507'::uuid, $2::uuid, $7::uuid, 'ORG_VIEWER', 'ACTIVE', $8::timestamptz, NULL)`,
        [
          IDS.org1,
          IDS.org2,
          IDS.org1Manager,
          IDS.org1Viewer,
          IDS.org1RevokedAndOrg2Active,
          IDS.suspendedOrgOwner,
          IDS.suspendedAndOrg2Active,
          nowIso,
          IDS.orgSuspended,
        ],
      );
      // Confirmed row with full optional contact fields, birth_date (must NOT leak), and payment row (must NOT leak)
      await tx.query(
        `INSERT INTO public.registrations
           (id, registration_code, user_id, event_id, event_modality_id, price_tier_id, status, unit_amount_cents, fee_cents, total_cents, currency, confirmed_at_utc, created_at_utc, updated_at_utc)
         VALUES
           ($1::uuid, 'OAK-P507-CONF', $2::uuid, $3::uuid, $4::uuid, $5::uuid, 'CONFIRMED', 2800, 200, 3000, 'EUR', '2026-12-22T10:00:00Z', '2026-12-22T09:50:00Z', '2026-12-22T10:00:00Z')`,
        [
          IDS.regConfirmedFull,
          IDS.athleteConfirmedFull,
          IDS.org1PublishedEvent,
          IDS.mod2Long,
          IDS.tier2,
        ],
      );
      await tx.query(
        `INSERT INTO public.registration_participants
           (id, registration_id, full_name, email, birth_date, phone, emergency_contact, club_or_team, document_type, document_number, anonymized_at_utc)
         VALUES
           ('90000000-0000-4000-8000-000000000511'::uuid, $1::uuid, 'Carlos Demo P507', 'carlos.p507@oak-demo.invalid', '1991-04-12', '+34611000511', 'Ana Demo +34611000911', 'Club Guadarrama Demo', NULL, NULL, NULL)`,
        [IDS.regConfirmedFull],
      );
      await tx.query(
        `INSERT INTO public.payments
           (id, registration_id, provider, mode, status, amount_cents, currency, idempotency_key, provider_checkout_session_id, provider_payment_intent_id, created_at_utc, succeeded_at_utc)
         VALUES
           ('80000000-0000-4000-8000-000000000511'::uuid, $1::uuid, 'stripe_test', 'test', 'SUCCEEDED', 3000, 'EUR', 'reg:p507:conf:attempt:1', 'cs_test_secret_p507', 'pi_test_secret_p507', '2026-12-22T09:55:00Z', '2026-12-22T10:00:00Z')`,
        [IDS.regConfirmedFull],
      );

      // Refunded row (older confirmed_at_utc than regConfirmedFull, newer than seed)
      await tx.query(
        `INSERT INTO public.registrations
           (id, registration_code, user_id, event_id, event_modality_id, price_tier_id, status, unit_amount_cents, fee_cents, total_cents, currency, confirmed_at_utc, created_at_utc, updated_at_utc)
         VALUES
           ($1::uuid, 'OAK-P507-REFD', $2::uuid, $3::uuid, $4::uuid, $5::uuid, 'REFUNDED', 2200, 150, 2350, 'EUR', '2026-12-15T12:00:00Z', '2026-12-15T11:50:00Z', '2026-12-18T12:00:00Z')`,
        [IDS.regRefunded, IDS.athleteRefunded, IDS.org1PublishedEvent, IDS.mod1Short, IDS.tier1],
      );
      await tx.query(
        `INSERT INTO public.registration_participants
           (id, registration_id, full_name, email, birth_date, phone, emergency_contact, club_or_team)
         VALUES
           ('90000000-0000-4000-8000-000000000514'::uuid, $1::uuid, 'Elena Reembolso Demo', 'elena.reembolso@oak-demo.invalid', '1988-09-21', '+34611000514', 'Luis Demo +34611000914', 'Club Jarama Demo')`,
        [IDS.regRefunded],
      );

      // Anonymized BR-01 CONFIRMED row (must NOT join public.users or expose real.not.leaked@oak-demo.invalid)
      await tx.query(
        `INSERT INTO public.registrations
           (id, registration_code, user_id, event_id, event_modality_id, price_tier_id, status, unit_amount_cents, fee_cents, total_cents, currency, confirmed_at_utc, created_at_utc, updated_at_utc)
         VALUES
           ($1::uuid, 'OAK-P507-ANON', $2::uuid, $3::uuid, $4::uuid, $5::uuid, 'CONFIRMED', 2200, 150, 2350, 'EUR', '2026-12-25T10:00:00Z', '2026-12-25T09:40:00Z', '2026-12-26T10:00:00Z')`,
        [
          IDS.regAnonymized,
          IDS.athleteAnonymized,
          IDS.org1PublishedEvent,
          IDS.mod1Short,
          IDS.tier1,
        ],
      );
      await tx.query(
        `INSERT INTO public.registration_participants
           (id, registration_id, full_name, email, birth_date, phone, emergency_contact, club_or_team, anonymized_at_utc)
         VALUES
           ('90000000-0000-4000-8000-000000000517'::uuid, $1::uuid, 'Participante anonimizado', 'anon-p507@anonymized.invalid', NULL, NULL, NULL, NULL, '2026-12-26T10:00:00Z')`,
        [IDS.regAnonymized],
      );

      // PENDING_PAYMENT (confirmed_at_utc NULL; created_at_utc newer than CANCELLED)
      await tx.query(
        `INSERT INTO public.registrations
           (id, registration_code, user_id, event_id, event_modality_id, price_tier_id, status, unit_amount_cents, fee_cents, total_cents, currency, reserved_until_utc, confirmed_at_utc, created_at_utc, updated_at_utc)
         VALUES
           ($1::uuid, 'OAK-P507-PEND', $2::uuid, $3::uuid, $4::uuid, $5::uuid, 'PENDING_PAYMENT', 2200, 150, 2350, 'EUR', '2026-12-30T10:15:00Z', NULL, '2026-12-28T10:00:00Z', '2026-12-28T10:00:00Z')`,
        [IDS.regPending, IDS.athletePending, IDS.org1PublishedEvent, IDS.mod1Short, IDS.tier1],
      );
      await tx.query(
        `INSERT INTO public.registration_participants
           (id, registration_id, full_name, email, birth_date, phone, emergency_contact, club_or_team)
         VALUES
           ('90000000-0000-4000-8000-000000000512'::uuid, $1::uuid, 'Marcos Pendiente Demo', 'marcos.pend@oak-demo.invalid', '1995-02-02', NULL, 'Marta Demo +34611000912', NULL)`,
        [IDS.regPending],
      );

      // CANCELLED (confirmed_at_utc NULL; tie-break test sorted by r.id ASC)
      await tx.query(
        `INSERT INTO public.registrations
           (id, registration_code, user_id, event_id, event_modality_id, price_tier_id, status, unit_amount_cents, fee_cents, total_cents, currency, confirmed_at_utc, created_at_utc, updated_at_utc)
         VALUES
           ($1::uuid, 'OAK-P507-CAN1', $2::uuid, $3::uuid, $4::uuid, $5::uuid, 'CANCELLED', 2200, 150, 2350, 'EUR', NULL, '2026-12-20T08:00:00Z', '2026-12-20T08:05:00Z'),
           ($6::uuid, 'OAK-P507-TB02', $2::uuid, $3::uuid, $4::uuid, $5::uuid, 'CANCELLED', 2200, 150, 2350, 'EUR', NULL, '2026-12-19T08:00:00Z', '2026-12-19T08:05:00Z'),
           ($7::uuid, 'OAK-P507-TB01', $2::uuid, $3::uuid, $4::uuid, $5::uuid, 'CANCELLED', 2200, 150, 2350, 'EUR', NULL, '2026-12-19T08:00:00Z', '2026-12-19T08:05:00Z')`,
        [
          IDS.regCancelled,
          IDS.athleteCancelled,
          IDS.org1PublishedEvent,
          IDS.mod1Short,
          IDS.tier1,
          IDS.regTieBreakB,
          IDS.regTieBreakA,
        ],
      );
      await tx.query(
        `INSERT INTO public.registration_participants
           (id, registration_id, full_name, email)
         VALUES
           ('90000000-0000-4000-8000-000000000513'::uuid, $1::uuid, 'Lucía Cancelada Demo', 'lucia.canc@oak-demo.invalid'),
           ('90000000-0000-4000-8000-000000000518'::uuid, $2::uuid, 'TieBreak A Demo', 'tiea@oak-demo.invalid'),
           ('90000000-0000-4000-8000-000000000519'::uuid, $3::uuid, 'TieBreak B Demo', 'tieb@oak-demo.invalid')`,
        [IDS.regCancelled, IDS.regTieBreakA, IDS.regTieBreakB],
      );

      // DRAFT WITH participant row -> MUST be excluded
      await tx.query(
        `INSERT INTO public.registrations
           (id, registration_code, user_id, event_id, event_modality_id, price_tier_id, status, unit_amount_cents, fee_cents, total_cents, currency, draft_expires_at_utc, created_at_utc, updated_at_utc)
         VALUES
           ($1::uuid, 'OAK-P507-DRFT', $2::uuid, $3::uuid, $4::uuid, $5::uuid, 'DRAFT', 2200, 150, 2350, 'EUR', '2027-01-06T10:00:00Z', '2026-12-29T10:00:00Z', '2026-12-29T10:00:00Z')`,
        [
          IDS.regDraftWithParticipant,
          IDS.athleteDraftWithRow,
          IDS.org1PublishedEvent,
          IDS.mod1Short,
          IDS.tier1,
        ],
      );
      await tx.query(
        `INSERT INTO public.registration_participants
           (id, registration_id, full_name, email)
         VALUES
           ('90000000-0000-4000-8000-000000000515'::uuid, $1::uuid, 'Borrador Excluido Demo', 'borrador.excl@oak-demo.invalid')`,
        [IDS.regDraftWithParticipant],
      );

      // CONFIRMED WITHOUT participant row (orphan) -> MUST be excluded from BOTH COUNT(*) and items
      await tx.query(
        `INSERT INTO public.registrations
           (id, registration_code, user_id, event_id, event_modality_id, price_tier_id, status, unit_amount_cents, fee_cents, total_cents, currency, confirmed_at_utc, created_at_utc, updated_at_utc)
         VALUES
           ($1::uuid, 'OAK-P507-ORPH', $2::uuid, $3::uuid, $4::uuid, $5::uuid, 'CONFIRMED', 2200, 150, 2350, 'EUR', '2026-12-29T11:00:00Z', '2026-12-29T10:50:00Z', '2026-12-29T11:00:00Z')`,
        [
          IDS.regOrphanNoParticipant,
          IDS.athleteOrphanNoRow,
          IDS.org1PublishedEvent,
          IDS.mod1Short,
          IDS.tier1,
        ],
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
  vi.restoreAllMocks();
});
describe("organizer-participants integration (PGlite FORCE RLS)", () => {
  it("contains zero admin-client/bypass, users joins, privateOps or payments references in P5-007 source files", () => {
    const files = [
      fs.readFileSync("src/modules/organizer-ops/domain/organizer-participants.ts", "utf8"),
      fs.readFileSync(
        "src/modules/organizer-ops/application/organizer-participants-service.ts",
        "utf8",
      ),
      fs.readFileSync(
        "src/modules/organizer-ops/infrastructure/organizer-participants-repository.ts",
        "utf8",
      ),
      fs.readFileSync("src/app/api/v1/pro/events/[eventId]/participants/route.ts", "utf8"),
    ];
    for (const content of files) {
      expect(content).not.toContain("admin-client");
      expect(content).not.toContain("withSystemBypassTx");
      expect(content).not.toContain("public.users");
      expect(content).not.toContain("event_private_ops");
      expect(content).not.toContain("public.payments");
      expect(content).not.toContain("birth_date");
    }
  });

  it("returns exact non-DRAFT joined rows in deterministic order, BR-01 anonymized snapshot, role parity and zero PII logs/audits", async () => {
    const stdoutSpy = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    const owner = actorFor(IDS.org1Owner, [{ organizationId: IDS.org1, orgRole: "ORG_OWNER" }]);
    const manager = actorFor(IDS.org1Manager, [
      { organizationId: IDS.org1, orgRole: "ORG_MANAGER" },
    ]);
    const viewer = actorFor(IDS.org1Viewer, [{ organizationId: IDS.org1, orgRole: "ORG_VIEWER" }]);

    const ownerRes = await executeListEventParticipantsRoute(
      getReq(`/api/v1/pro/events/${IDS.org1PublishedEvent}/participants`),
      IDS.org1PublishedEvent,
      overridesFor(owner),
    );
    expect(ownerRes.status).toBe(200);
    expect(ownerRes.headers["Cache-Control"]).toBe("no-store");
    expect(ownerRes.headers.Vary).toBe("Cookie");
    expect(ownerRes.headers["x-oak-correlation-id"]).toBe(CORRELATION_ID);
    expect(ownerRes.headers["x-correlation-id"]).toBe(CORRELATION_ID);

    const parsed = OrganizerParticipantsListResponseSchema.parse(ownerRes.body);
    expect(parsed.totalItems).toBe(8);
    expect(parsed.items).toHaveLength(8);
    expect(parsed.pagina).toBe(1);
    expect(parsed.pageSize).toBe(25);
    expect(parsed.totalPages).toBe(1);
    expect(parsed.items.map((row) => row.registrationId)).toEqual([
      IDS.regAnonymized,
      IDS.regConfirmedFull,
      IDS.regRefunded,
      IDS.regSeedConfirmed,
      IDS.regPending,
      IDS.regCancelled,
      IDS.regTieBreakA,
      IDS.regTieBreakB,
    ]);

    for (const row of parsed.items) {
      expect(Object.keys(row).sort()).toEqual(EXPECTED_ROW_KEYS);
      expect(row.documentType).toBeNull();
      expect(row.documentNumber).toBeNull();
      expect(row.status).not.toBe("DRAFT");
    }

    const anonymizedRow = parsed.items[0]!;
    expect(anonymizedRow.fullName).toBe("Participante anonimizado");
    expect(anonymizedRow.email).toBe("anon-p507@anonymized.invalid");
    expect(anonymizedRow.phone).toBeNull();
    expect(anonymizedRow.emergencyContact).toBeNull();
    expect(anonymizedRow.clubOrTeam).toBeNull();
    expect(anonymizedRow.anonymizedAtUtc).toBe("2026-12-26T10:00:00.000Z");

    const fullRow = parsed.items[1]!;
    expect(fullRow.email).toBe("carlos.p507@oak-demo.invalid");
    expect(fullRow.phone).toBe("+34611000511");
    expect(fullRow.emergencyContact).toBe("Ana Demo +34611000911");
    expect(fullRow.clubOrTeam).toBe("Club Guadarrama Demo");
    expect(fullRow.totalCents).toBe(3000);
    expect(fullRow.currency).toBe("EUR");

    const rawSerialized = JSON.stringify(parsed);
    expect(rawSerialized).not.toContain("real.not.leaked@oak-demo.invalid");
    expect(rawSerialized).not.toContain("birthDate");
    expect(rawSerialized).not.toContain("1991-04-12");
    expect(rawSerialized).not.toContain("userId");
    expect(rawSerialized).not.toContain("cs_test_secret_p507");
    expect(rawSerialized).not.toContain("pi_test_secret_p507");
    expect(rawSerialized).not.toContain("internalNotes");
    expect(rawSerialized).not.toContain("borrador.excl@oak-demo.invalid");
    expect(rawSerialized).not.toContain("OAK-P507-ORPH");

    const managerRes = await executeListEventParticipantsRoute(
      getReq(`/api/v1/pro/events/${IDS.org1PublishedEvent}/participants`),
      IDS.org1PublishedEvent,
      overridesFor(manager),
    );
    const viewerRes = await executeListEventParticipantsRoute(
      getReq(`/api/v1/pro/events/${IDS.org1PublishedEvent}/participants`),
      IDS.org1PublishedEvent,
      overridesFor(viewer),
    );
    expect(managerRes.status).toBe(200);
    expect(viewerRes.status).toBe(200);
    expect(managerRes.body).toEqual(ownerRes.body);
    expect(viewerRes.body).toEqual(ownerRes.body);

    const logs = stdoutSpy.mock.calls.map(([chunk]) => String(chunk)).join("\n");
    expect(logs).toContain("organizer_ops.participants.listed");
    expect(logs).not.toContain("carlos.p507@oak-demo.invalid");
    expect(logs).not.toContain("Carlos Demo P507");
    expect(logs).not.toContain("+34611000511");
    expect(logs).not.toContain("Ana Demo +34611000911");

    const auditCount = await withSystemBypassTx(
      {
        scope: "MIGRATION_OR_SEED",
        correlationId: CORRELATION_ID,
        reason: "Verify read-only participants endpoint writes zero audit logs.",
      },
      async (tx) => {
        const res = await tx.query<{ readonly cnt: number | string }>(
          `SELECT COUNT(*)::int AS cnt
             FROM public.audit_logs
            WHERE correlation_id = $1::uuid`,
          [CORRELATION_ID],
        );
        return Number(res.rows[0]?.cnt ?? 0);
      },
      sharedExecutor!,
    );
    expect(auditCount).toBe(0);
  });

  it("supports estado/modalidadId filtering, anti-enumeration 200 empty, pagination and strict 422/400 validation", async () => {
    const owner = actorFor(IDS.org1Owner, [{ organizationId: IDS.org1, orgRole: "ORG_OWNER" }]);

    const confirmed = await executeListEventParticipantsRoute(
      getReq(`/api/v1/pro/events/${IDS.org1PublishedEvent}/participants?estado=CONFIRMED`),
      IDS.org1PublishedEvent,
      overridesFor(owner),
    );
    expect(confirmed.status).toBe(200);
    expect(
      (confirmed.body as OrganizerParticipantsListResponse).items.map((r) => r.registrationId),
    ).toEqual([IDS.regAnonymized, IDS.regConfirmedFull, IDS.regSeedConfirmed]);

    const mod2Only = await executeListEventParticipantsRoute(
      getReq(
        `/api/v1/pro/events/${IDS.org1PublishedEvent}/participants?modalidadId=${IDS.mod2Long}`,
      ),
      IDS.org1PublishedEvent,
      overridesFor(owner),
    );
    expect(mod2Only.status).toBe(200);
    expect((mod2Only.body as OrganizerParticipantsListResponse).totalItems).toBe(1);
    expect((mod2Only.body as OrganizerParticipantsListResponse).items[0]?.registrationId).toBe(
      IDS.regConfirmedFull,
    );

    for (const modId of [IDS.modOtherEvent, IDS.modMissing]) {
      const res = await executeListEventParticipantsRoute(
        getReq(`/api/v1/pro/events/${IDS.org1PublishedEvent}/participants?modalidadId=${modId}`),
        IDS.org1PublishedEvent,
        overridesFor(owner),
      );
      expect(res.status).toBe(200);
      expect(res.body).toEqual({
        items: [],
        pagina: 1,
        pageSize: 25,
        totalItems: 0,
        totalPages: 0,
      });
    }

    const page2 = await executeListEventParticipantsRoute(
      getReq(`/api/v1/pro/events/${IDS.org1PublishedEvent}/participants?pagina=2&pageSize=3`),
      IDS.org1PublishedEvent,
      overridesFor(owner),
    );
    expect(page2.status).toBe(200);
    const page2Body = page2.body as OrganizerParticipantsListResponse;
    expect(page2Body.totalItems).toBe(8);
    expect(page2Body.totalPages).toBe(3);
    expect(page2Body.items.map((r) => r.registrationId)).toEqual([
      IDS.regSeedConfirmed,
      IDS.regPending,
      IDS.regCancelled,
    ]);

    const beyondLast = await executeListEventParticipantsRoute(
      getReq(`/api/v1/pro/events/${IDS.org1PublishedEvent}/participants?pagina=10&pageSize=3`),
      IDS.org1PublishedEvent,
      overridesFor(owner),
    );
    expect(beyondLast.status).toBe(200);
    expect(beyondLast.body).toEqual({
      items: [],
      pagina: 10,
      pageSize: 3,
      totalItems: 8,
      totalPages: 3,
    });

    const badQueryCases: readonly [string, number][] = [
      ["?estado=DRAFT", 422],
      ["?pageSize=51", 422],
      ["?unknown=1", 422],
      ["?estado=CONFIRMED&estado=REFUNDED", 422],
      ["?pagina=0", 422],
      ["?modalidadId=not-a-uuid", 422],
      ["?__proto__=1", 400],
      ["?constructor=1", 400],
      ["?prototype=1", 400],
    ];
    for (const [qs, expectedStatus] of badQueryCases) {
      const res = await executeListEventParticipantsRoute(
        getReq(`/api/v1/pro/events/${IDS.org1PublishedEvent}/participants${qs}`),
        IDS.org1PublishedEvent,
        overridesFor(owner),
      );
      expect(res.status).toBe(expectedStatus);
    }

    const draftEventRes = await executeListEventParticipantsRoute(
      getReq(`/api/v1/pro/events/${IDS.org1DraftEvent}/participants`),
      IDS.org1DraftEvent,
      overridesFor(owner),
    );
    expect(draftEventRes.status).toBe(200);
    expect((draftEventRes.body as OrganizerParticipantsListResponse).totalItems).toBe(0);

    for (const [evId, expectedStatus] of [
      [IDS.org1CancelledEvent, "REFUNDED"],
      [IDS.org1CompletedEvent, "CONFIRMED"],
    ] as const) {
      const res = await executeListEventParticipantsRoute(
        getReq(`/api/v1/pro/events/${evId}/participants`),
        evId,
        overridesFor(owner),
      );
      expect(res.status).toBe(200);
      const body = res.body as OrganizerParticipantsListResponse;
      expect(body.totalItems).toBe(1);
      expect(body.items[0]?.status).toBe(expectedStatus);
    }
  });

  it("enforces AMB-P507-03 RBAC, cross-tenant isolation, suspended org denial and pro-read-60rpm rate limit", async () => {
    const anon = await executeListEventParticipantsRoute(
      getReq(`/api/v1/pro/events/${IDS.org1PublishedEvent}/participants`),
      IDS.org1PublishedEvent,
      overridesFor(createAnonymousActorContext()),
    );
    expect(anon.status).toBe(401);

    const denied403Actors: readonly AuthenticatedActorContext[] = [
      actorFor(IDS.adminMfa, [], "ADMIN"),
      actorFor(IDS.athleteA),
      actorFor(IDS.org1Invited),
      actorFor(IDS.org1Revoked),
      actorFor(IDS.org1RevokedAndOrg2Active, [{ organizationId: IDS.org2, orgRole: "ORG_VIEWER" }]),
      actorFor(IDS.org2Owner, [{ organizationId: IDS.org2, orgRole: "ORG_OWNER" }]),
      actorFor(IDS.org2Viewer, [{ organizationId: IDS.org2, orgRole: "ORG_VIEWER" }]),
      actorFor(IDS.suspendedOrgOwner, [{ organizationId: IDS.orgSuspended, orgRole: "ORG_OWNER" }]),
      actorFor(IDS.suspendedAndOrg2Active, [
        { organizationId: IDS.orgSuspended, orgRole: "ORG_OWNER" },
        { organizationId: IDS.org2, orgRole: "ORG_VIEWER" },
      ]),
    ];
    for (const denied of denied403Actors) {
      const targetEvent =
        denied.userId === IDS.suspendedOrgOwner || denied.userId === IDS.suspendedAndOrg2Active
          ? IDS.suspendedEvent
          : IDS.org1PublishedEvent;
      const res = await executeListEventParticipantsRoute(
        getReq(`/api/v1/pro/events/${targetEvent}/participants`),
        targetEvent,
        overridesFor(denied),
      );
      expect(res.status).toBe(403);
    }

    const org2Owner = actorFor(IDS.org2Owner, [{ organizationId: IDS.org2, orgRole: "ORG_OWNER" }]);
    const crossTenantDraft = await executeListEventParticipantsRoute(
      getReq(`/api/v1/pro/events/${IDS.org1DraftEvent}/participants`),
      IDS.org1DraftEvent,
      overridesFor(org2Owner),
    );
    expect(crossTenantDraft.status).toBe(404);

    const org1Owner = actorFor(IDS.org1Owner, [{ organizationId: IDS.org1, orgRole: "ORG_OWNER" }]);
    const missing = await executeListEventParticipantsRoute(
      getReq(`/api/v1/pro/events/${IDS.missingEvent}/participants`),
      IDS.missingEvent,
      overridesFor(org1Owner),
    );
    expect(missing.status).toBe(404);

    const malformed = await executeListEventParticipantsRoute(
      getReq(`/api/v1/pro/events/not-a-uuid/participants`),
      "not-a-uuid",
      overridesFor(org1Owner),
    );
    expect(malformed.status).toBe(400);

    const pgParticipantsRepo = createPgOrganizerParticipantsRepository(sharedExecutor!);
    const directSuspended = await pgParticipantsRepo.listEventParticipants({
      actorUserId: IDS.suspendedOrgOwner,
      organizationId: IDS.orgSuspended,
      eventId: IDS.suspendedEvent,
      pagina: 1,
      pageSize: 25,
      limit: 25,
      offset: 0,
    });
    expect(directSuspended.totalItems).toBe(0);
    expect(directSuspended.items).toEqual([]);

    const rl = createInMemoryRateLimiter();
    for (let i = 0; i < 60; i += 1) {
      const ok = await executeListEventParticipantsRoute(
        getReq(`/api/v1/pro/events/${IDS.org1PublishedEvent}/participants`),
        IDS.org1PublishedEvent,
        overridesFor(org1Owner, rl),
      );
      expect(ok.status).toBe(200);
    }
    const limited = await executeListEventParticipantsRoute(
      getReq(`/api/v1/pro/events/${IDS.org1PublishedEvent}/participants`),
      IDS.org1PublishedEvent,
      overridesFor(org1Owner, rl),
    );
    expect(limited.status).toBe(429);
    expect(Number(limited.headers["Retry-After"])).toBeGreaterThanOrEqual(1);
  });
});
