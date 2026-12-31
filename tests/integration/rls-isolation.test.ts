import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { EXPECTED_BUSINESS_TABLES, listMigrationFiles } from "../../scripts/db/with-ephemeral-pg";
import {
  createPgliteDbExecutor,
  withRlsContext,
  type DbExecutor,
} from "@/shared/infrastructure/db";
import { withSystemBypassTx } from "@/shared/infrastructure/db/admin-client";

const openExecutors: DbExecutor[] = [];

// Note: the frozen schema enum for organization_memberships.org_role is
// 'ORG_OWNER' | 'ORG_MANAGER' | 'ORG_VIEWER' (ADR-003 §2.2).
// 'ORG_MANAGER' corresponds to the editor role ('ORG_EDITOR') referenced in planning briefs.
const IDS = {
  org1: "14000000-0000-4000-8000-000000000001",
  org2: "14000000-0000-4000-8000-000000000002",
  orgSuspended: "14000000-0000-4000-8000-000000000003",

  owner1: "24000000-0000-4000-8000-000000000001",
  manager1: "24000000-0000-4000-8000-000000000002",
  viewer1: "24000000-0000-4000-8000-000000000003",
  owner2: "24000000-0000-4000-8000-000000000004",
  invitedUser: "24000000-0000-4000-8000-000000000005",
  revokedUser: "24000000-0000-4000-8000-000000000006",
  athleteA: "24000000-0000-4000-8000-000000000007",
  athleteB: "24000000-0000-4000-8000-000000000008",
  adminMfa: "24000000-0000-4000-8000-000000000009",
  invitedAcceptUser: "24000000-0000-4000-8000-000000000010",

  memOwner1: "34000000-0000-4000-8000-000000000001",
  memManager1: "34000000-0000-4000-8000-000000000002",
  memViewer1: "34000000-0000-4000-8000-000000000003",
  memInvited1: "34000000-0000-4000-8000-000000000004",
  memRevoked1: "34000000-0000-4000-8000-000000000005",
  memOwner2: "34000000-0000-4000-8000-000000000006",
  memInvitedAccept: "34000000-0000-4000-8000-000000000007",

  evOrg1Pub: "44000000-0000-4000-8000-000000000001",
  evOrg1Draft: "44000000-0000-4000-8000-000000000002",
  evOrg2Pub: "44000000-0000-4000-8000-000000000003",
  evOrg2Draft: "44000000-0000-4000-8000-000000000004",
  evOrg2Closed: "44000000-0000-4000-8000-000000000005",
  evOrgSuspPub: "44000000-0000-4000-8000-000000000006",

  modOrg1Pub: "54000000-0000-4000-8000-000000000001",
  modOrg1Draft: "54000000-0000-4000-8000-000000000002",
  modOrg2Closed: "54000000-0000-4000-8000-000000000003",
  modOrg2Draft: "54000000-0000-4000-8000-000000000004",
  modOrg1PaidDraft: "54000000-0000-4000-8000-000000000005",
  modOrg1Pending: "54000000-0000-4000-8000-000000000006",
  modOrg1Confirmed: "54000000-0000-4000-8000-000000000007",
  modOrg1Cancelled: "54000000-0000-4000-8000-000000000008",
  modOrg1Refunded: "54000000-0000-4000-8000-000000000009",

  tierFreeA: "64000000-0000-4000-8000-000000000001",
  tierFreeB: "64000000-0000-4000-8000-000000000002",
  tierPaid: "64000000-0000-4000-8000-000000000003",
  tierOrg1Draft: "64000000-0000-4000-8000-000000000004",
  tierOrg2Closed: "64000000-0000-4000-8000-000000000005",
  tierOrg2Draft: "64000000-0000-4000-8000-000000000006",
  tierPaidDraft: "64000000-0000-4000-8000-000000000007",
  tierPending: "64000000-0000-4000-8000-000000000008",
  tierConfirmed: "64000000-0000-4000-8000-000000000009",
  tierCancelled: "64000000-0000-4000-8000-000000000010",
  tierRefunded: "64000000-0000-4000-8000-000000000011",

  mediaOrg1Pub: "74000000-0000-4000-8000-000000000001",
  mediaOrg1Draft: "74000000-0000-4000-8000-000000000002",
  mediaOrg2Draft: "74000000-0000-4000-8000-000000000003",

  regADraftFree: "84000000-0000-4000-8000-000000000001",
  regADraftPaid: "84000000-0000-4000-8000-000000000002",
  regAPending: "84000000-0000-4000-8000-000000000003",
  regAConfirmed: "84000000-0000-4000-8000-000000000004",
  regACancelled: "84000000-0000-4000-8000-000000000005",
  regARefunded: "84000000-0000-4000-8000-000000000006",
  regAClosedOrg2: "84000000-0000-4000-8000-000000000007",
  regBConfirmedOrg2: "84000000-0000-4000-8000-000000000008",
  nonExistentReg: "84000000-0000-4000-8000-000000009999",

  partADraftFree: "94000000-0000-4000-8000-000000000001",
  partAPending: "94000000-0000-4000-8000-000000000002",
  partAConfirmed: "94000000-0000-4000-8000-000000000003",
  partACancelled: "94000000-0000-4000-8000-000000000004",
  partARefunded: "94000000-0000-4000-8000-000000000005",
  partBConfirmed: "94000000-0000-4000-8000-000000000006",

  consentA: "a4000000-0000-4000-8000-000000000001",
  consentB: "a4000000-0000-4000-8000-000000000002",
  payAOrg1: "b4000000-0000-4000-8000-000000000001",
  payBOrg2: "b4000000-0000-4000-8000-000000000002",
  webhookEvt: "c4000000-0000-4000-8000-000000000001",
  commAOrg1: "d4000000-0000-4000-8000-000000000001",
  commBOrg2: "d4000000-0000-4000-8000-000000000002",
  auditOrg1: "e4000000-0000-4000-8000-000000000001",
  auditOrg2: "e4000000-0000-4000-8000-000000000002",
  correlationId: "f4000000-0000-4000-8000-000000000001",
} as const;

let sharedExecutor: DbExecutor;

async function createMigratedAndSeededDb(): Promise<DbExecutor> {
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
      correlationId: IDS.correlationId,
      reason: "Seed exhaustive 17-table RLS isolation scenario",
    },
    async (tx) => {
      const users: Array<[string, string, string, boolean]> = [
        [IDS.owner1, "owner1@test.oak.invalid", "ATHLETE", false],
        [IDS.manager1, "manager1@test.oak.invalid", "ATHLETE", false],
        [IDS.viewer1, "viewer1@test.oak.invalid", "ATHLETE", false],
        [IDS.owner2, "owner2@test.oak.invalid", "ATHLETE", false],
        [IDS.invitedUser, "invited1@test.oak.invalid", "ATHLETE", false],
        [IDS.revokedUser, "revoked1@test.oak.invalid", "ATHLETE", false],
        [IDS.athleteA, "athlete.a@test.oak.invalid", "ATHLETE", false],
        [IDS.athleteB, "athlete.b@test.oak.invalid", "ATHLETE", false],
        [IDS.adminMfa, "admin.mfa@test.oak.invalid", "ADMIN", true],
        [IDS.invitedAcceptUser, "accept1@test.oak.invalid", "ATHLETE", false],
      ];
      for (const [id, email, role, mfa] of users) {
        await tx.query(
          `INSERT INTO public.users (id, email, platform_role, mfa_enabled)
           VALUES ($1, $2, $3, $4)`,
          [id, email, role, mfa],
        );
      }

      await tx.query(
        `INSERT INTO public.athlete_profiles (user_id, full_name, municipality, preferred_disciplines, preferred_level)
         VALUES ($1, 'Atleta Sintetico A', 'Madrid', ARRAY['trail']::text[], 'MEDIO'),
                ($2, 'Atleta Sintetico B', 'Getafe', ARRAY['running']::text[], 'INICIACION')`,
        [IDS.athleteA, IDS.athleteB],
      );

      const orgs: Array<[string, string, string, string, string, string]> = [
        [IDS.org1, "club-rls-uno", "Club RLS Uno", "Cercedilla", "org1@test.oak.invalid", "ACTIVE"],
        [IDS.org2, "club-rls-dos", "Club RLS Dos", "Getafe", "org2@test.oak.invalid", "ACTIVE"],
        [
          IDS.orgSuspended,
          "club-rls-susp",
          "Club RLS Suspendido",
          "Navacerrada",
          "susp@test.oak.invalid",
          "SUSPENDED",
        ],
      ];
      for (const [id, slug, name, municipality, email, status] of orgs) {
        await tx.query(
          `INSERT INTO public.organizations (id, slug, display_name, municipality, public_contact_email, status)
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [id, slug, name, municipality, email, status],
        );
      }

      const memberships: Array<
        [
          string,
          string,
          string | null,
          string,
          string,
          string | null,
          string | null,
          string | null,
          string | null,
          string | null,
        ]
      > = [
        [
          IDS.memOwner1,
          IDS.org1,
          IDS.owner1,
          "ORG_OWNER",
          "ACTIVE",
          null,
          null,
          null,
          "2026-12-01T08:00:00Z",
          null,
        ],
        [
          IDS.memManager1,
          IDS.org1,
          IDS.manager1,
          "ORG_MANAGER",
          "ACTIVE",
          null,
          null,
          null,
          "2026-12-01T08:00:00Z",
          null,
        ],
        [
          IDS.memViewer1,
          IDS.org1,
          IDS.viewer1,
          "ORG_VIEWER",
          "ACTIVE",
          null,
          null,
          null,
          "2026-12-01T08:00:00Z",
          null,
        ],
        [
          IDS.memInvited1,
          IDS.org1,
          null,
          "ORG_MANAGER",
          "INVITED",
          "invited1@test.oak.invalid",
          "a".repeat(64),
          "2027-01-10T08:00:00Z",
          null,
          null,
        ],
        [
          IDS.memRevoked1,
          IDS.org1,
          IDS.revokedUser,
          "ORG_MANAGER",
          "REVOKED",
          null,
          null,
          null,
          "2026-12-01T08:00:00Z",
          "2026-12-10T08:00:00Z",
        ],
        [
          IDS.memOwner2,
          IDS.org2,
          IDS.owner2,
          "ORG_OWNER",
          "ACTIVE",
          null,
          null,
          null,
          "2026-12-01T08:00:00Z",
          null,
        ],
        [
          IDS.memInvitedAccept,
          IDS.org1,
          null,
          "ORG_VIEWER",
          "INVITED",
          "accept1@test.oak.invalid",
          "b".repeat(64),
          "2027-01-10T08:00:00Z",
          null,
          null,
        ],
      ];
      for (const row of memberships) {
        await tx.query(
          `INSERT INTO public.organization_memberships
             (id, organization_id, user_id, org_role, status, invited_email, invitation_token_hash, invitation_expires_at_utc, accepted_at_utc, revoked_at_utc)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
          row,
        );
      }

      const events: Array<[string, string, string, string, string, string, string]> = [
        [
          IDS.evOrg1Pub,
          IDS.org1,
          "rls-org1-pub",
          "RLS Org1 Pub",
          "trail",
          "PUBLISHED",
          "Cercedilla",
        ],
        [
          IDS.evOrg1Draft,
          IDS.org1,
          "rls-org1-draft",
          "RLS Org1 Draft",
          "trail",
          "DRAFT",
          "Navacerrada",
        ],
        [IDS.evOrg2Pub, IDS.org2, "rls-org2-pub", "RLS Org2 Pub", "running", "PUBLISHED", "Getafe"],
        [
          IDS.evOrg2Draft,
          IDS.org2,
          "rls-org2-draft",
          "RLS Org2 Draft",
          "running",
          "DRAFT",
          "Getafe",
        ],
        [
          IDS.evOrg2Closed,
          IDS.org2,
          "rls-org2-closed",
          "RLS Org2 Closed",
          "running",
          "CLOSED",
          "Getafe",
        ],
        [
          IDS.evOrgSuspPub,
          IDS.orgSuspended,
          "rls-susp-pub",
          "RLS Susp Pub",
          "trail",
          "PUBLISHED",
          "Guadarrama",
        ],
      ];
      for (const [id, orgId, slug, title, discipline, status, municipality] of events) {
        const publishedAtUtc = status === "DRAFT" ? null : "2026-12-01T09:00:00Z";
        await tx.query(
          `INSERT INTO public.events
             (id, organization_id, slug, title, discipline, status, municipality, location_name, starts_at_utc, registration_closes_at_utc, public_contact_email, published_at_utc)
           VALUES ($1, $2, $3, $4, $5, $6, $7, 'Plaza Central', '2027-06-10T08:00:00Z', '2027-06-08T20:00:00Z', 'ev@test.oak.invalid', $8)`,
          [id, orgId, slug, title, discipline, status, municipality, publishedAtUtc],
        );
      }

      const privOps: Array<[string, string, string, string]> = [
        [IDS.evOrg1Pub, IDS.org1, "Privado Org1 Pub", "priv1@test.oak.invalid"],
        [IDS.evOrg1Draft, IDS.org1, "Privado Org1 Draft", "priv1d@test.oak.invalid"],
        [IDS.evOrg2Draft, IDS.org2, "Privado Org2 Draft", "priv2d@test.oak.invalid"],
      ];
      for (const row of privOps) {
        await tx.query(
          `INSERT INTO public.event_private_ops (event_id, organization_id, internal_notes, private_ops_contact_email)
           VALUES ($1, $2, $3, $4)`,
          row,
        );
      }

      const modalities: Array<[string, string, string]> = [
        [IDS.modOrg1Pub, IDS.evOrg1Pub, "Mod1 FreePaid"],
        [IDS.modOrg1Draft, IDS.evOrg1Draft, "Mod1 Draft"],
        [IDS.modOrg2Closed, IDS.evOrg2Closed, "Mod2 Closed"],
        [IDS.modOrg2Draft, IDS.evOrg2Draft, "Mod2 Draft"],
        [IDS.modOrg1PaidDraft, IDS.evOrg1Pub, "Mod1 Paid Draft"],
        [IDS.modOrg1Pending, IDS.evOrg1Pub, "Mod1 Pending"],
        [IDS.modOrg1Confirmed, IDS.evOrg1Pub, "Mod1 Confirmed"],
        [IDS.modOrg1Cancelled, IDS.evOrg1Pub, "Mod1 Cancelled"],
        [IDS.modOrg1Refunded, IDS.evOrg1Pub, "Mod1 Refunded"],
      ];
      for (const [id, eventId, name] of modalities) {
        await tx.query(
          `INSERT INTO public.event_modalities
             (id, event_id, name, distance_meters, elevation_gain_meters, level, time_limit_minutes, capacity_limit, reserved_count)
           VALUES ($1, $2, $3, 12000, 350, 'MEDIO', 150, 50, 1)`,
          [id, eventId, name],
        );
      }

      const tiers: Array<[string, string, string, number, number, number]> = [
        [IDS.tierFreeA, IDS.modOrg1Pub, "Gratis A", 0, 0, 0],
        [IDS.tierFreeB, IDS.modOrg1Pub, "Gratis B", 0, 0, 0],
        [IDS.tierPaid, IDS.modOrg1Pub, "Pago 2150", 2000, 150, 2150],
        [IDS.tierOrg1Draft, IDS.modOrg1Draft, "Org1 Draft Tier", 1000, 100, 1100],
        [IDS.tierOrg2Closed, IDS.modOrg2Closed, "Org2 Closed Tier", 1500, 100, 1600],
        [IDS.tierOrg2Draft, IDS.modOrg2Draft, "Org2 Draft Tier", 1800, 120, 1920],
        [IDS.tierPaidDraft, IDS.modOrg1PaidDraft, "Pago Draft", 2000, 150, 2150],
        [IDS.tierPending, IDS.modOrg1Pending, "Pago Pending", 2000, 150, 2150],
        [IDS.tierConfirmed, IDS.modOrg1Confirmed, "Pago Confirmed", 2000, 150, 2150],
        [IDS.tierCancelled, IDS.modOrg1Cancelled, "Pago Cancelled", 2000, 150, 2150],
        [IDS.tierRefunded, IDS.modOrg1Refunded, "Pago Refunded", 2000, 150, 2150],
      ];
      for (const [id, modId, label, amount, fee, total] of tiers) {
        await tx.query(
          `INSERT INTO public.price_tiers
             (id, event_modality_id, label, amount_cents, management_fee_cents, total_cents, valid_from_utc, valid_until_utc, max_quantity)
           VALUES ($1, $2, $3, $4, $5, $6, '2026-12-01T00:00:00Z', '2027-06-08T20:00:00Z', 50)`,
          [id, modId, label, amount, fee, total],
        );
      }

      const media: Array<[string, string, string, string]> = [
        [IDS.mediaOrg1Pub, IDS.evOrg1Pub, "events/rls-org1-pub.webp", "Portada Org1 Pub"],
        [IDS.mediaOrg1Draft, IDS.evOrg1Draft, "events/rls-org1-draft.webp", "Portada Org1 Draft"],
        [IDS.mediaOrg2Draft, IDS.evOrg2Draft, "events/rls-org2-draft.webp", "Portada Org2 Draft"],
      ];
      for (const [id, evId, storagePath, alt] of media) {
        await tx.query(
          `INSERT INTO public.event_media
             (id, event_id, storage_path, mime_type, size_bytes, width_px, height_px, exif_stripped, is_decorative, alt_text, rights_owner)
           VALUES ($1, $2, $3, 'image/webp', 12000, 800, 600, true, false, $4, 'Club RLS')`,
          [id, evId, storagePath, alt],
        );
      }

      await tx.query(`INSERT INTO public.favourites (user_id, event_id) VALUES ($1, $2)`, [
        IDS.athleteA,
        IDS.evOrg1Pub,
      ]);

      const registrations: Array<
        [
          string,
          string,
          string,
          string,
          string,
          string,
          string,
          number,
          number,
          number,
          string | null,
          string | null,
        ]
      > = [
        [
          IDS.regADraftFree,
          "OAK-RLS1-0001",
          IDS.athleteA,
          IDS.evOrg1Pub,
          IDS.modOrg1Pub,
          IDS.tierFreeA,
          "DRAFT",
          0,
          0,
          0,
          null,
          null,
        ],
        [
          IDS.regADraftPaid,
          "OAK-RLS1-0002",
          IDS.athleteA,
          IDS.evOrg1Pub,
          IDS.modOrg1PaidDraft,
          IDS.tierPaidDraft,
          "DRAFT",
          2000,
          150,
          2150,
          null,
          null,
        ],
        [
          IDS.regAPending,
          "OAK-RLS1-0003",
          IDS.athleteA,
          IDS.evOrg1Pub,
          IDS.modOrg1Pending,
          IDS.tierPending,
          "PENDING_PAYMENT",
          2000,
          150,
          2150,
          "2026-12-20T12:00:00Z",
          null,
        ],
        [
          IDS.regAConfirmed,
          "OAK-RLS1-0004",
          IDS.athleteA,
          IDS.evOrg1Pub,
          IDS.modOrg1Confirmed,
          IDS.tierConfirmed,
          "CONFIRMED",
          2000,
          150,
          2150,
          null,
          "2026-12-10T10:00:00Z",
        ],
        [
          IDS.regACancelled,
          "OAK-RLS1-0005",
          IDS.athleteA,
          IDS.evOrg1Pub,
          IDS.modOrg1Cancelled,
          IDS.tierCancelled,
          "CANCELLED",
          2000,
          150,
          2150,
          null,
          null,
        ],
        [
          IDS.regARefunded,
          "OAK-RLS1-0006",
          IDS.athleteA,
          IDS.evOrg1Pub,
          IDS.modOrg1Refunded,
          IDS.tierRefunded,
          "REFUNDED",
          2000,
          150,
          2150,
          null,
          "2026-12-09T10:00:00Z",
        ],
        [
          IDS.regAClosedOrg2,
          "OAK-RLS1-0007",
          IDS.athleteA,
          IDS.evOrg2Closed,
          IDS.modOrg2Closed,
          IDS.tierOrg2Closed,
          "CONFIRMED",
          1500,
          100,
          1600,
          null,
          "2026-12-10T10:05:00Z",
        ],
        [
          IDS.regBConfirmedOrg2,
          "OAK-RLS2-0001",
          IDS.athleteB,
          IDS.evOrg2Closed,
          IDS.modOrg2Closed,
          IDS.tierOrg2Closed,
          "CONFIRMED",
          1500,
          100,
          1600,
          null,
          "2026-12-10T10:10:00Z",
        ],
      ];
      for (const row of registrations) {
        await tx.query(
          `INSERT INTO public.registrations
             (id, registration_code, user_id, event_id, event_modality_id, price_tier_id, status, unit_amount_cents, fee_cents, total_cents, reserved_until_utc, confirmed_at_utc)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
          row,
        );
      }

      const participants: Array<[string, string, string, string]> = [
        [IDS.partADraftFree, IDS.regADraftFree, "Atleta Sintetico A", "athlete.a@test.oak.invalid"],
        [IDS.partAPending, IDS.regAPending, "Atleta Sintetico A", "athlete.a@test.oak.invalid"],
        [IDS.partAConfirmed, IDS.regAConfirmed, "Atleta Sintetico A", "athlete.a@test.oak.invalid"],
        [IDS.partACancelled, IDS.regACancelled, "Atleta Sintetico A", "athlete.a@test.oak.invalid"],
        [IDS.partARefunded, IDS.regARefunded, "Atleta Sintetico A", "athlete.a@test.oak.invalid"],
        [
          IDS.partBConfirmed,
          IDS.regBConfirmedOrg2,
          "Atleta Sintetico B",
          "athlete.b@test.oak.invalid",
        ],
      ];
      for (const row of participants) {
        await tx.query(
          `INSERT INTO public.registration_participants (id, registration_id, full_name, email)
           VALUES ($1, $2, $3, $4)`,
          row,
        );
      }

      await tx.query(
        `INSERT INTO public.consent_records (id, user_id, registration_id, purpose, consent_version, granted, actor_id)
         VALUES ($1, $2, $3, 'EVENT_REGULATION_ACCEPTANCE', 'v1.0', true, $2),
                ($4, $5, $6, 'EVENT_REGULATION_ACCEPTANCE', 'v1.0', true, $5)`,
        [
          IDS.consentA,
          IDS.athleteA,
          IDS.regAConfirmed,
          IDS.consentB,
          IDS.athleteB,
          IDS.regBConfirmedOrg2,
        ],
      );

      await tx.query(
        `INSERT INTO public.payments
           (id, registration_id, status, amount_cents, idempotency_key, provider_checkout_session_id, provider_payment_intent_id, succeeded_at_utc)
         VALUES
           ($1, $2, 'SUCCEEDED', 2150, 'rls:a:org1', 'cs_rls_a_1', 'pi_rls_a_1', '2026-12-10T10:00:00Z'),
           ($3, $4, 'SUCCEEDED', 1600, 'rls:b:org2', 'cs_rls_b_2', 'pi_rls_b_2', '2026-12-10T10:10:00Z')`,
        [IDS.payAOrg1, IDS.regAConfirmed, IDS.payBOrg2, IDS.regBConfirmedOrg2],
      );

      await tx.query(
        `INSERT INTO public.payment_webhook_events
           (id, provider_event_id, event_type, processing_status, payment_id, processed_at_utc)
         VALUES ($1, 'evt_rls_001', 'checkout.session.completed', 'PROCESSED', $2, '2026-12-10T10:00:05Z')`,
        [IDS.webhookEvt, IDS.payAOrg1],
      );

      await tx.query(
        `INSERT INTO public.communication_logs
           (id, idempotency_key, registration_id, event_id, recipient_user_id, communication_type, status, template_version, sent_at_utc)
         VALUES
           ($1, 'confirm:rls:a', $2, $3, $4, 'REGISTRATION_CONFIRMATION', 'SENT', 'v1.0', '2026-12-10T10:00:10Z'),
           ($5, 'confirm:rls:b', $6, $7, $8, 'REGISTRATION_CONFIRMATION', 'SENT', 'v1.0', '2026-12-10T10:10:10Z')`,
        [
          IDS.commAOrg1,
          IDS.regAConfirmed,
          IDS.evOrg1Pub,
          IDS.athleteA,
          IDS.commBOrg2,
          IDS.regBConfirmedOrg2,
          IDS.evOrg2Closed,
          IDS.athleteB,
        ],
      );

      await tx.query(
        `INSERT INTO public.audit_logs
           (id, correlation_id, actor_id, actor_role, organization_id, action, resource_type, resource_id)
         VALUES
           ($1, $2, $3, 'ORG_OWNER', $4, 'EVENT_PUBLISHED', 'event', $5),
           ($6, $2, $7, 'ORG_OWNER', $8, 'EVENT_CREATED', 'event', $9)`,
        [
          IDS.auditOrg1,
          IDS.correlationId,
          IDS.owner1,
          IDS.org1,
          IDS.evOrg1Pub,
          IDS.auditOrg2,
          IDS.owner2,
          IDS.org2,
          IDS.evOrg2Draft,
        ],
      );
    },
    executor,
  );

  return executor;
}

beforeAll(async () => {
  sharedExecutor = await createMigratedAndSeededDb();
}, 30_000);

afterAll(async () => {
  while (openExecutors.length > 0) {
    const ex = openExecutors.pop();
    if (ex) {
      await ex.close();
    }
  }
});

describe("P2-006 Exhaustive RLS Isolation & Hardening Suite (17/17 business tables)", () => {
  it("verifies FORCE RLS on 17/17 tables, NOBYPASSRLS/NOINHERIT oak_app_runtime, migrations, and SECURITY INVOKER guards", async () => {
    const rlsRes = await sharedExecutor.query<{
      relname: string;
      relrowsecurity: boolean;
      relforcerowsecurity: boolean;
    }>(
      `SELECT c.relname, c.relrowsecurity, c.relforcerowsecurity
       FROM pg_class c
       JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relname = ANY($1::text[])
       ORDER BY c.relname`,
      [Array.from(EXPECTED_BUSINESS_TABLES)],
    );
    expect(rlsRes.rows).toHaveLength(17);
    for (const row of rlsRes.rows) {
      expect(row.relrowsecurity).toBe(true);
      expect(row.relforcerowsecurity).toBe(true);
    }

    const roleRes = await sharedExecutor.query<{
      rolname: string;
      rolsuper: boolean;
      rolbypassrls: boolean;
      rolinherit: boolean;
    }>(
      `SELECT rolname, rolsuper, rolbypassrls, rolinherit
       FROM pg_roles
       WHERE rolname = ANY($1::text[])
       ORDER BY rolname`,
      [["anon", "authenticated", "oak_app_runtime"]],
    );
    expect(roleRes.rows).toEqual([
      { rolname: "anon", rolsuper: false, rolbypassrls: false, rolinherit: true },
      { rolname: "authenticated", rolsuper: false, rolbypassrls: false, rolinherit: true },
      { rolname: "oak_app_runtime", rolsuper: false, rolbypassrls: false, rolinherit: false },
    ]);

    const migRes = await sharedExecutor.query<{ version: string }>(
      "SELECT version FROM public.oak_schema_migrations ORDER BY version",
    );
    expect(migRes.rows.map((r) => r.version)).toEqual([
      "20261217000001",
      "20261219000001",
      "20261220000001",
      "20261227000001",
      "20261228000001",
      "20261228000002",
      "20261229000001",
      "20261230000001",
      "20261231000001",
      "20270101000001",
    ]);

    const fnRes = await sharedExecutor.query<{ proname: string; prosecdef: boolean }>(
      `SELECT p.proname, p.prosecdef
       FROM pg_proc p
       JOIN pg_namespace n ON n.oid = p.pronamespace
       WHERE n.nspname = 'public'
         AND p.proname = ANY($1::text[])
       ORDER BY p.proname`,
      [
        [
          "oak_attach_payment_checkout_session",
          "oak_cancel_registration",
          "oak_change_draft_modality",
          "oak_claim_pending_confirmation_outbox",
          "oak_confirm_free_registration",
          "oak_create_or_reuse_payment_attempt",
          "oak_fail_payment_and_release_checkout_hold",
          "oak_guard_organization_memberships_update",
          "oak_guard_registrations_update",
          "oak_is_privileged_system_scope",
          "oak_mark_confirmation_outbox_failed",
          "oak_mark_confirmation_outbox_sent",
          "oak_mark_late_settlement_refund_initiated",
          "oak_process_stripe_webhook_event",
          "oak_record_webhook_compensation_failure",
          "oak_release_expired_pending_registration",
          "oak_release_own_expired_pending_registration",
          "oak_reserve_registration_slot",
          "oak_select_active_price_tier",
        ],
      ],
    );
    expect(fnRes.rows).toEqual([
      { proname: "oak_attach_payment_checkout_session", prosecdef: true },
      { proname: "oak_cancel_registration", prosecdef: true },
      { proname: "oak_change_draft_modality", prosecdef: true },
      { proname: "oak_claim_pending_confirmation_outbox", prosecdef: true },
      { proname: "oak_confirm_free_registration", prosecdef: true },
      { proname: "oak_create_or_reuse_payment_attempt", prosecdef: true },
      { proname: "oak_fail_payment_and_release_checkout_hold", prosecdef: true },
      { proname: "oak_guard_organization_memberships_update", prosecdef: false },
      { proname: "oak_guard_registrations_update", prosecdef: false },
      { proname: "oak_is_privileged_system_scope", prosecdef: false },
      { proname: "oak_mark_confirmation_outbox_failed", prosecdef: true },
      { proname: "oak_mark_confirmation_outbox_sent", prosecdef: true },
      { proname: "oak_mark_late_settlement_refund_initiated", prosecdef: true },
      { proname: "oak_process_stripe_webhook_event", prosecdef: true },
      { proname: "oak_record_webhook_compensation_failure", prosecdef: true },
      { proname: "oak_release_expired_pending_registration", prosecdef: true },
      { proname: "oak_release_own_expired_pending_registration", prosecdef: true },
      { proname: "oak_reserve_registration_slot", prosecdef: true },
      { proname: "oak_select_active_price_tier", prosecdef: true },
    ]);

    // P4-010 confirmation outbox RPCs must be revoked from anon, authenticated and oak_app_runtime,
    // reject non-SYSTEM_COMPENSATION scopes, and deny direct UPDATE/DELETE on communication_logs.
    for (const ctx of [
      { kind: "anonymous" as const },
      { kind: "authenticated" as const, userId: IDS.athleteA },
      { kind: "authenticated" as const, userId: IDS.owner1 },
      { kind: "authenticated" as const, userId: IDS.adminMfa },
    ]) {
      await expect(
        withRlsContext(
          ctx,
          async (tx) => tx.query("SELECT * FROM public.oak_claim_pending_confirmation_outbox()"),
          sharedExecutor,
        ),
      ).rejects.toThrow(/permission denied|OAK_FORBIDDEN/i);

      await expect(
        withRlsContext(
          ctx,
          async (tx) =>
            tx.query(
              "SELECT * FROM public.oak_mark_confirmation_outbox_sent($1::uuid, 'msg_rls_01')",
              [IDS.commAOrg1],
            ),
          sharedExecutor,
        ),
      ).rejects.toThrow(/permission denied|OAK_FORBIDDEN/i);

      await expect(
        withRlsContext(
          ctx,
          async (tx) =>
            tx.query(
              "SELECT * FROM public.oak_mark_confirmation_outbox_failed($1::uuid, 'ERR_TEST', false, 60, 5)",
              [IDS.commAOrg1],
            ),
          sharedExecutor,
        ),
      ).rejects.toThrow(/permission denied|OAK_FORBIDDEN/i);

      await expect(
        withRlsContext(
          ctx,
          async (tx) =>
            tx.query("UPDATE public.communication_logs SET status = 'FAILED' WHERE id = $1::uuid", [
              IDS.commAOrg1,
            ]),
          sharedExecutor,
        ),
      ).rejects.toThrow(/permission denied/i);

      await expect(
        withRlsContext(
          ctx,
          async (tx) =>
            tx.query("DELETE FROM public.communication_logs WHERE id = $1::uuid", [IDS.commAOrg1]),
          sharedExecutor,
        ),
      ).rejects.toThrow(/permission denied/i);
    }

    for (const sql of [
      "SELECT * FROM public.oak_claim_pending_confirmation_outbox()",
      `SELECT * FROM public.oak_mark_confirmation_outbox_sent('${IDS.commAOrg1}'::uuid, 'msg_rls_02')`,
      `SELECT * FROM public.oak_mark_confirmation_outbox_failed('${IDS.commAOrg1}'::uuid, 'ERR_TEST', false, 60, 5)`,
      `UPDATE public.communication_logs SET status = 'FAILED' WHERE id = '${IDS.commAOrg1}'::uuid`,
      `DELETE FROM public.communication_logs WHERE id = '${IDS.commAOrg1}'::uuid`,
    ]) {
      await expect(
        sharedExecutor.transaction(async (tx) => {
          await tx.query("SET LOCAL ROLE oak_app_runtime");
          await tx.query(sql);
        }),
      ).rejects.toThrow(/permission denied|OAK_FORBIDDEN/i);
    }

    for (const wrongScope of ["SYSTEM_WEBHOOK", "MIGRATION_OR_SEED", "ADMIN_SUPPORT"] as const) {
      for (const sql of [
        "SELECT * FROM public.oak_claim_pending_confirmation_outbox()",
        `SELECT * FROM public.oak_mark_confirmation_outbox_sent('${IDS.commAOrg1}'::uuid, 'msg_scope_01')`,
        `SELECT * FROM public.oak_mark_confirmation_outbox_failed('${IDS.commAOrg1}'::uuid, 'ERR_SCOPE', false, 60, 5)`,
      ]) {
        await expect(
          withSystemBypassTx(
            {
              scope: wrongScope,
              correlationId: IDS.correlationId,
              reason: `Negative test wrong scope ${wrongScope} on confirmation outbox RPC`,
            },
            async (tx) => tx.query(sql),
            sharedExecutor,
          ),
        ).rejects.toThrow(/OAK_FORBIDDEN/i);
      }
    }

    // P4-006 payment webhook RPCs must be revoked from anon, authenticated and oak_app_runtime
    const webhookRpcPolicies = await sharedExecutor.query<{ count: string }>(
      `SELECT count(*)::text AS count
         FROM pg_policies
        WHERE schemaname = 'public'
          AND tablename = 'payment_webhook_events'`,
    );
    expect(Number(webhookRpcPolicies.rows[0]?.count ?? -1)).toBe(0);

    for (const ctx of [
      { kind: "anonymous" as const },
      { kind: "authenticated" as const, userId: IDS.athleteA },
      { kind: "authenticated" as const, userId: IDS.adminMfa },
    ]) {
      await expect(
        withRlsContext(
          ctx,
          async (tx) =>
            tx.query(
              `SELECT * FROM public.oak_process_stripe_webhook_event(
                 'evt_rls_denied_0001', 'checkout.session.completed', $1::uuid, '{}'::jsonb
               )`,
              [IDS.correlationId],
            ),
          sharedExecutor,
        ),
      ).rejects.toThrow(/permission denied|OAK_FORBIDDEN/i);

      await expect(
        withRlsContext(
          ctx,
          async (tx) =>
            tx.query(
              `SELECT * FROM public.oak_mark_late_settlement_refund_initiated($1::uuid, 're_test_01', $2::uuid)`,
              [IDS.webhookEvt, IDS.correlationId],
            ),
          sharedExecutor,
        ),
      ).rejects.toThrow(/permission denied|OAK_FORBIDDEN/i);

      await expect(
        withRlsContext(
          ctx,
          async (tx) =>
            tx.query(
              `SELECT * FROM public.oak_record_webhook_compensation_failure($1::uuid, 'ERR', false, $2::uuid)`,
              [IDS.webhookEvt, IDS.correlationId],
            ),
          sharedExecutor,
        ),
      ).rejects.toThrow(/permission denied|OAK_FORBIDDEN/i);
    }

    await expect(
      sharedExecutor.transaction(async (tx) => {
        await tx.query("SET LOCAL ROLE oak_app_runtime");
        await tx.query(
          `SELECT * FROM public.oak_process_stripe_webhook_event(
             'evt_rls_denied_0002', 'checkout.session.completed', $1::uuid, '{}'::jsonb
           )`,
          [IDS.correlationId],
        );
      }),
    ).rejects.toThrow(/permission denied|OAK_FORBIDDEN/i);

    // P4-005 payment checkout RPCs must be revoked from anon/oak_app_runtime and deny cross-tenant athletes
    for (const sql of [
      `SELECT * FROM public.oak_create_or_reuse_payment_attempt('${IDS.regAPending}'::uuid, '${IDS.tierPending}'::uuid)`,
      `SELECT * FROM public.oak_attach_payment_checkout_session('${IDS.regAPending}'::uuid, '${IDS.payAOrg1}'::uuid, 'cs_test_rls_01')`,
      `SELECT * FROM public.oak_fail_payment_and_release_checkout_hold('${IDS.regAPending}'::uuid, '${IDS.payAOrg1}'::uuid, NULL)`,
    ]) {
      await expect(
        withRlsContext({ kind: "anonymous" }, async (tx) => tx.query(sql), sharedExecutor),
      ).rejects.toThrow(/permission denied/i);

      await expect(
        sharedExecutor.transaction(async (tx) => {
          await tx.query("SET LOCAL ROLE oak_app_runtime");
          await tx.query(sql);
        }),
      ).rejects.toThrow(/permission denied/i);

      await expect(
        withRlsContext(
          { kind: "authenticated", userId: IDS.athleteB },
          async (tx) => tx.query(sql),
          sharedExecutor,
        ),
      ).rejects.toThrow(/OAK_FORBIDDEN/);
    }

    // Worker-only expired hold RPC must be revoked from authenticated/anon/oak_app_runtime
    for (const actor of [
      { kind: "anonymous" as const },
      { kind: "authenticated" as const, userId: IDS.athleteA },
    ]) {
      await expect(
        withRlsContext(
          actor,
          async (tx) =>
            tx.query("SELECT * FROM public.oak_release_expired_pending_registration($1::uuid)", [
              IDS.regAPending,
            ]),
          sharedExecutor,
        ),
      ).rejects.toThrow(/permission denied/i);
    }
    await expect(
      sharedExecutor.transaction(async (tx) => {
        await tx.query("SET LOCAL ROLE oak_app_runtime");
        await tx.query("SELECT * FROM public.oak_release_expired_pending_registration($1::uuid)", [
          IDS.regAPending,
        ]);
      }),
    ).rejects.toThrow(/permission denied/i);

    await expect(
      sharedExecutor.transaction(async (tx) => {
        await tx.query("SET LOCAL ROLE oak_app_runtime");
        await tx.query("SELECT id FROM public.events");
      }),
    ).rejects.toThrow(/permission denied/i);

    await expect(
      withRlsContext(
        { kind: "anonymous" },
        async (tx) =>
          tx.query(
            "SELECT public.oak_is_privileged_system_scope(ARRAY['MIGRATION_OR_SEED']::text[])",
          ),
        sharedExecutor,
      ),
    ).rejects.toThrow(/permission denied/i);
  });

  it("enforces anon read-only PUBLISHED scope and denies all 12 private/PII tables plus writes on 5 public tables", async () => {
    await withRlsContext(
      { kind: "anonymous" },
      async (tx) => {
        expect(
          (
            await tx.query<{ id: string }>("SELECT id FROM public.organizations ORDER BY id")
          ).rows.map((r) => r.id),
        ).toEqual([IDS.org1, IDS.org2]);
        expect(
          (await tx.query<{ id: string }>("SELECT id FROM public.events ORDER BY id")).rows.map(
            (r) => r.id,
          ),
        ).toEqual([IDS.evOrg1Pub, IDS.evOrg2Pub, IDS.evOrg2Closed]);
        expect(
          (
            await tx.query<{ event_id: string }>(
              "SELECT DISTINCT event_id FROM public.event_modalities ORDER BY event_id",
            )
          ).rows,
        ).toEqual([{ event_id: IDS.evOrg1Pub }, { event_id: IDS.evOrg2Closed }]);
        expect(
          (await tx.query("SELECT id FROM public.price_tiers WHERE id = $1", [IDS.tierOrg1Draft]))
            .rows,
        ).toHaveLength(0);
        expect(
          (await tx.query<{ id: string }>("SELECT id FROM public.event_media")).rows.map(
            (r) => r.id,
          ),
        ).toEqual([IDS.mediaOrg1Pub]);
      },
      sharedExecutor,
    );

    const deniedTables = [
      "users",
      "athlete_profiles",
      "consent_records",
      "organization_memberships",
      "event_private_ops",
      "favourites",
      "registrations",
      "registration_participants",
      "payments",
      "payment_webhook_events",
      "communication_logs",
      "audit_logs",
    ] as const;

    for (const table of deniedTables) {
      await expect(
        withRlsContext(
          { kind: "anonymous" },
          async (tx) => tx.query(`SELECT * FROM public.${table}`),
          sharedExecutor,
        ),
      ).rejects.toThrow(/permission denied/i);
    }

    const writeDeniedSql = [
      `UPDATE public.organizations SET display_name = 'Hack' WHERE id = '${IDS.org1}'`,
      `DELETE FROM public.events WHERE id = '${IDS.evOrg1Pub}'`,
      `UPDATE public.event_modalities SET capacity_limit = 999 WHERE id = '${IDS.modOrg1Pub}'`,
      `UPDATE public.price_tiers SET total_cents = 0 WHERE id = '${IDS.tierPaid}'`,
      `DELETE FROM public.event_media WHERE id = '${IDS.mediaOrg1Pub}'`,
    ];
    for (const sql of writeDeniedSql) {
      await expect(
        withRlsContext({ kind: "anonymous" }, async (tx) => tx.query(sql), sharedExecutor),
      ).rejects.toThrow(/permission denied/i);
    }
  });

  it("enforces ATHLETE A vs ATHLETE B isolation across all 17 tables", async () => {
    await withRlsContext(
      { kind: "authenticated", userId: IDS.athleteA },
      async (tx) => {
        expect((await tx.query<{ id: string }>("SELECT id FROM public.users")).rows).toEqual([
          { id: IDS.athleteA },
        ]);
        expect(
          (await tx.query<{ user_id: string }>("SELECT user_id FROM public.athlete_profiles")).rows,
        ).toEqual([{ user_id: IDS.athleteA }]);
        expect(
          (await tx.query<{ id: string }>("SELECT id FROM public.consent_records")).rows,
        ).toEqual([{ id: IDS.consentA }]);
        expect(
          (
            await tx.query<{ id: string }>("SELECT id FROM public.organizations ORDER BY id")
          ).rows.map((r) => r.id),
        ).toEqual([IDS.org1, IDS.org2]);
        expect(
          (await tx.query("SELECT id FROM public.organization_memberships")).rows,
        ).toHaveLength(0);
        expect(
          (await tx.query<{ id: string }>("SELECT id FROM public.events ORDER BY id")).rows.map(
            (r) => r.id,
          ),
        ).toEqual([IDS.evOrg1Pub, IDS.evOrg2Pub, IDS.evOrg2Closed]);
        expect((await tx.query("SELECT event_id FROM public.event_private_ops")).rows).toHaveLength(
          0,
        );
        expect(
          (
            await tx.query("SELECT id FROM public.event_modalities WHERE id = $1", [
              IDS.modOrg2Closed,
            ])
          ).rows,
        ).toHaveLength(1);
        expect(
          (
            await tx.query("SELECT id FROM public.event_modalities WHERE id = $1", [
              IDS.modOrg1Draft,
            ])
          ).rows,
        ).toHaveLength(0);
        expect(
          (await tx.query("SELECT id FROM public.price_tiers WHERE id = $1", [IDS.tierOrg2Closed]))
            .rows,
        ).toHaveLength(1);
        expect(
          (await tx.query("SELECT id FROM public.price_tiers WHERE id = $1", [IDS.tierOrg1Draft]))
            .rows,
        ).toHaveLength(0);
        expect(
          (await tx.query<{ id: string }>("SELECT id FROM public.event_media")).rows.map(
            (r) => r.id,
          ),
        ).toEqual([IDS.mediaOrg1Pub]);
        expect(
          (await tx.query<{ event_id: string }>("SELECT event_id FROM public.favourites")).rows,
        ).toEqual([{ event_id: IDS.evOrg1Pub }]);
        const regsA = (
          await tx.query<{ user_id: string }>("SELECT user_id FROM public.registrations")
        ).rows;
        expect(regsA).toHaveLength(7);
        expect(regsA.every((r) => r.user_id === IDS.athleteA)).toBe(true);
        expect(
          (await tx.query("SELECT id FROM public.registration_participants")).rows,
        ).toHaveLength(5);
        expect((await tx.query<{ id: string }>("SELECT id FROM public.payments")).rows).toEqual([
          { id: IDS.payAOrg1 },
        ]);
        expect(
          (await tx.query<{ id: string }>("SELECT id FROM public.communication_logs")).rows,
        ).toEqual([{ id: IDS.commAOrg1 }]);
        expect((await tx.query("SELECT id FROM public.audit_logs")).rows).toHaveLength(0);
      },
      sharedExecutor,
    );

    await withRlsContext(
      { kind: "authenticated", userId: IDS.athleteB },
      async (tx) => {
        expect((await tx.query<{ id: string }>("SELECT id FROM public.users")).rows).toEqual([
          { id: IDS.athleteB },
        ]);
        expect(
          (await tx.query<{ user_id: string }>("SELECT user_id FROM public.athlete_profiles")).rows,
        ).toEqual([{ user_id: IDS.athleteB }]);
        expect(
          (await tx.query<{ id: string }>("SELECT id FROM public.consent_records")).rows,
        ).toEqual([{ id: IDS.consentB }]);
        expect((await tx.query("SELECT event_id FROM public.favourites")).rows).toHaveLength(0);
        expect(
          (await tx.query<{ id: string }>("SELECT id FROM public.registrations")).rows,
        ).toEqual([{ id: IDS.regBConfirmedOrg2 }]);
        expect(
          (await tx.query<{ id: string }>("SELECT id FROM public.registration_participants")).rows,
        ).toEqual([{ id: IDS.partBConfirmed }]);
        expect((await tx.query<{ id: string }>("SELECT id FROM public.payments")).rows).toEqual([
          { id: IDS.payBOrg2 },
        ]);
        expect(
          (await tx.query<{ id: string }>("SELECT id FROM public.communication_logs")).rows,
        ).toEqual([{ id: IDS.commBOrg2 }]);
        expect((await tx.query("SELECT id FROM public.audit_logs")).rows).toHaveLength(0);
      },
      sharedExecutor,
    );

    await expect(
      withRlsContext(
        { kind: "authenticated", userId: IDS.athleteB },
        async (tx) =>
          tx.query(
            "UPDATE public.users SET platform_role = 'ADMIN', mfa_enabled = true WHERE id = $1",
            [IDS.athleteB],
          ),
        sharedExecutor,
      ),
    ).rejects.toThrow(/row-level security/i);

    await expect(
      withRlsContext(
        { kind: "authenticated", userId: IDS.athleteB },
        async (tx) =>
          tx.query("INSERT INTO public.favourites (user_id, event_id) VALUES ($1, $2)", [
            IDS.athleteB,
            IDS.evOrg1Draft,
          ]),
        sharedExecutor,
      ),
    ).rejects.toThrow(/row-level security/i);

    await expect(
      withRlsContext(
        { kind: "authenticated", userId: IDS.athleteB },
        async (tx) => tx.query("SELECT * FROM public.payment_webhook_events"),
        sharedExecutor,
      ),
    ).rejects.toThrow(/permission denied/i);

    await expect(
      withRlsContext(
        { kind: "authenticated", userId: IDS.athleteB },
        async (tx) =>
          tx.query(
            `INSERT INTO public.payments (registration_id, status, amount_cents, idempotency_key)
             VALUES ($1, 'SUCCEEDED', 1600, 'hack:pay:1')`,
            [IDS.regBConfirmedOrg2],
          ),
        sharedExecutor,
      ),
    ).rejects.toThrow(/permission denied/i);

    await expect(
      withRlsContext(
        { kind: "authenticated", userId: IDS.athleteB },
        async (tx) =>
          tx.query(
            `INSERT INTO public.communication_logs (idempotency_key, event_id, recipient_user_id, communication_type, template_version)
             VALUES ('hack:comm:1', $1, $2, 'ORGANIZER_BRIEFING', 'v1.0')`,
            [IDS.evOrg1Pub, IDS.athleteA],
          ),
        sharedExecutor,
      ),
    ).rejects.toThrow(/row-level security/i);

    await expect(
      withRlsContext(
        { kind: "authenticated", userId: IDS.athleteB },
        async (tx) =>
          tx.query(
            `INSERT INTO public.audit_logs (correlation_id, actor_id, actor_role, organization_id, action, resource_type, reason)
             VALUES ($1, $2, 'ADMIN', $3, 'SPOOF', 'event', 'attack')`,
            [IDS.correlationId, IDS.athleteB, IDS.org1],
          ),
        sharedExecutor,
      ),
    ).rejects.toThrow(/row-level security/i);
  });

  it("enforces ORG1 (ORG_OWNER / ORG_MANAGER / ORG_VIEWER) vs ORG2, INVITED, REVOKED, and ORG_VIEWER write-deny", async () => {
    await withRlsContext(
      { kind: "authenticated", userId: IDS.owner1 },
      async (tx) => {
        expect(
          (await tx.query<{ id: string }>("SELECT id FROM public.events WHERE status = 'DRAFT'"))
            .rows,
        ).toEqual([{ id: IDS.evOrg1Draft }]);
        const ops = (
          await tx.query<{ organization_id: string }>(
            "SELECT organization_id FROM public.event_private_ops",
          )
        ).rows;
        expect(ops).toHaveLength(2);
        expect(ops.every((r) => r.organization_id === IDS.org1)).toBe(true);
        const mems = (
          await tx.query<{ organization_id: string }>(
            "SELECT organization_id FROM public.organization_memberships",
          )
        ).rows;
        expect(mems).toHaveLength(6);
        expect(mems.every((r) => r.organization_id === IDS.org1)).toBe(true);
        const regs = (
          await tx.query<{ event_id: string }>("SELECT event_id FROM public.registrations")
        ).rows;
        expect(regs).toHaveLength(6);
        expect(regs.every((r) => r.event_id === IDS.evOrg1Pub)).toBe(true);
        expect((await tx.query<{ id: string }>("SELECT id FROM public.payments")).rows).toEqual([
          { id: IDS.payAOrg1 },
        ]);
        expect(
          (await tx.query<{ id: string }>("SELECT id FROM public.communication_logs")).rows,
        ).toEqual([{ id: IDS.commAOrg1 }]);
        expect((await tx.query<{ id: string }>("SELECT id FROM public.audit_logs")).rows).toEqual([
          { id: IDS.auditOrg1 },
        ]);
        expect(
          (
            await tx.query(
              "UPDATE public.organizations SET display_name = 'Hijack' WHERE id = $1",
              [IDS.org2],
            )
          ).rowCount,
        ).toBe(0);
      },
      sharedExecutor,
    );

    await expect(
      withRlsContext(
        { kind: "authenticated", userId: IDS.owner1 },
        async (tx) =>
          tx.query(
            `INSERT INTO public.event_private_ops (event_id, organization_id, internal_notes)
             VALUES ($1, $2, 'Cross-tenant write')`,
            [IDS.evOrg2Draft, IDS.org2],
          ),
        sharedExecutor,
      ),
    ).rejects.toThrow(/row-level security/i);

    // ORG_MANAGER (equiv. ORG_EDITOR): manages ORG1 events/ops/briefings, denied org/memberships/ORG2
    await withRlsContext(
      { kind: "authenticated", userId: IDS.manager1 },
      async (tx) => {
        expect(
          (await tx.query("SELECT organization_id FROM public.event_private_ops")).rows,
        ).toHaveLength(2);
        expect(
          (
            await tx.query("UPDATE public.organizations SET display_name = 'No' WHERE id = $1", [
              IDS.org1,
            ])
          ).rowCount,
        ).toBe(0);
        expect(
          (
            await tx.query("UPDATE public.events SET title = 'RLS Org1 Draft Edit' WHERE id = $1", [
              IDS.evOrg1Draft,
            ])
          ).rowCount,
        ).toBe(1);
        await tx.query("UPDATE public.events SET title = 'RLS Org1 Draft' WHERE id = $1", [
          IDS.evOrg1Draft,
        ]);
        await tx.query(
          `INSERT INTO public.communication_logs (idempotency_key, event_id, recipient_user_id, communication_type, template_version)
           VALUES ('brief:mgr:ok', $1, $2, 'ORGANIZER_BRIEFING', 'v1.0')`,
          [IDS.evOrg1Pub, IDS.athleteA],
        );
      },
      sharedExecutor,
    );
    await expect(
      withRlsContext(
        { kind: "authenticated", userId: IDS.manager1 },
        async (tx) =>
          tx.query(
            `INSERT INTO public.organization_memberships
               (organization_id, org_role, status, invited_email, invitation_token_hash, invitation_expires_at_utc)
             VALUES ($1, 'ORG_VIEWER', 'INVITED', 'mgr.hack@test.oak.invalid', repeat('c', 64), '2027-01-10T08:00:00Z')`,
            [IDS.org1],
          ),
        sharedExecutor,
      ),
    ).rejects.toThrow(/row-level security/i);

    // ORG_VIEWER: read-only on ORG1, zero ORG2, write-deny on all mutation paths
    await withRlsContext(
      { kind: "authenticated", userId: IDS.viewer1 },
      async (tx) => {
        expect((await tx.query("SELECT event_id FROM public.event_private_ops")).rows).toHaveLength(
          2,
        );
        expect((await tx.query<{ id: string }>("SELECT id FROM public.audit_logs")).rows).toEqual([
          { id: IDS.auditOrg1 },
        ]);
        expect(
          (
            await tx.query("UPDATE public.organizations SET display_name = 'No' WHERE id = $1", [
              IDS.org1,
            ])
          ).rowCount,
        ).toBe(0);
        expect(
          (
            await tx.query("UPDATE public.events SET status = 'PUBLISHED' WHERE id = $1", [
              IDS.evOrg1Draft,
            ])
          ).rowCount,
        ).toBe(0);
        expect(
          (await tx.query("DELETE FROM public.events WHERE id = $1", [IDS.evOrg1Draft])).rowCount,
        ).toBe(0);
        expect(
          (
            await tx.query(
              "UPDATE public.event_private_ops SET internal_notes = 'No' WHERE event_id = $1",
              [IDS.evOrg1Draft],
            )
          ).rowCount,
        ).toBe(0);
        expect(
          (
            await tx.query("UPDATE public.event_modalities SET capacity_limit = 99 WHERE id = $1", [
              IDS.modOrg1Draft,
            ])
          ).rowCount,
        ).toBe(0);
        expect(
          (
            await tx.query("UPDATE public.price_tiers SET total_cents = 0 WHERE id = $1", [
              IDS.tierOrg1Draft,
            ])
          ).rowCount,
        ).toBe(0);
        expect(
          (
            await tx.query("UPDATE public.event_media SET alt_text = 'No' WHERE id = $1", [
              IDS.mediaOrg1Draft,
            ])
          ).rowCount,
        ).toBe(0);
        expect(
          (
            await tx.query(
              "UPDATE public.organization_memberships SET status = 'REVOKED', revoked_at_utc = NOW() WHERE id = $1",
              [IDS.memManager1],
            )
          ).rowCount,
        ).toBe(0);
      },
      sharedExecutor,
    );

    const viewerInserts = [
      `INSERT INTO public.events (organization_id, slug, title, discipline, status, municipality, location_name, starts_at_utc, registration_closes_at_utc, public_contact_email) VALUES ('${IDS.org1}', 'viewer-ev', 'No', 'trail', 'DRAFT', 'Cercedilla', 'Plaza', '2027-09-10T08:00:00Z', '2027-09-08T08:00:00Z', 'v@test.oak.invalid')`,
      `INSERT INTO public.communication_logs (idempotency_key, event_id, recipient_user_id, communication_type, template_version) VALUES ('brief:viewer:no', '${IDS.evOrg1Pub}', '${IDS.athleteA}', 'ORGANIZER_BRIEFING', 'v1.0')`,
      `INSERT INTO public.organization_memberships (organization_id, org_role, status, invited_email, invitation_token_hash, invitation_expires_at_utc) VALUES ('${IDS.org1}', 'ORG_VIEWER', 'INVITED', 'vhack@test.oak.invalid', repeat('d', 64), '2027-01-10T08:00:00Z')`,
    ];
    for (const sql of viewerInserts) {
      await expect(
        withRlsContext(
          { kind: "authenticated", userId: IDS.viewer1 },
          async (tx) => tx.query(sql),
          sharedExecutor,
        ),
      ).rejects.toThrow(/row-level security/i);
    }

    // INVITED and REVOKED have zero tenant read/write access
    for (const userId of [IDS.invitedUser, IDS.revokedUser]) {
      await withRlsContext(
        { kind: "authenticated", userId },
        async (tx) => {
          expect(
            (await tx.query("SELECT id FROM public.events WHERE status = 'DRAFT'")).rows,
          ).toHaveLength(0);
          expect(
            (await tx.query("SELECT event_id FROM public.event_private_ops")).rows,
          ).toHaveLength(0);
          expect((await tx.query("SELECT id FROM public.registrations")).rows).toHaveLength(0);
          expect(
            (await tx.query("SELECT id FROM public.registration_participants")).rows,
          ).toHaveLength(0);
          expect((await tx.query("SELECT id FROM public.payments")).rows).toHaveLength(0);
          expect((await tx.query("SELECT id FROM public.communication_logs")).rows).toHaveLength(0);
          expect((await tx.query("SELECT id FROM public.audit_logs")).rows).toHaveLength(0);
        },
        sharedExecutor,
      );
    }

    // ORG2 owner sees only ORG2 private rows, never ORG1
    await withRlsContext(
      { kind: "authenticated", userId: IDS.owner2 },
      async (tx) => {
        expect(
          (await tx.query<{ id: string }>("SELECT id FROM public.events WHERE status = 'DRAFT'"))
            .rows,
        ).toEqual([{ id: IDS.evOrg2Draft }]);
        expect(
          (
            await tx.query<{ organization_id: string }>(
              "SELECT organization_id FROM public.event_private_ops",
            )
          ).rows,
        ).toEqual([{ organization_id: IDS.org2 }]);
        expect((await tx.query<{ id: string }>("SELECT id FROM public.payments")).rows).toEqual([
          { id: IDS.payBOrg2 },
        ]);
        expect((await tx.query<{ id: string }>("SELECT id FROM public.audit_logs")).rows).toEqual([
          { id: IDS.auditOrg2 },
        ]);
      },
      sharedExecutor,
    );
  });

  it("enforces ADMIN scope isolation under RLS and least-privilege ADMIN_SUPPORT bypass scope", async () => {
    await withRlsContext(
      { kind: "authenticated", userId: IDS.adminMfa },
      async (tx) => {
        expect((await tx.query<{ id: string }>("SELECT id FROM public.users")).rows).toEqual([
          { id: IDS.adminMfa },
        ]);
        expect((await tx.query("SELECT user_id FROM public.athlete_profiles")).rows).toHaveLength(
          0,
        );
        expect((await tx.query("SELECT id FROM public.consent_records")).rows).toHaveLength(0);
        expect(
          (await tx.query("SELECT id FROM public.organization_memberships")).rows,
        ).toHaveLength(0);
        expect(
          (await tx.query("SELECT id FROM public.events WHERE status = 'DRAFT'")).rows,
        ).toHaveLength(0);
        expect((await tx.query("SELECT event_id FROM public.event_private_ops")).rows).toHaveLength(
          0,
        );
        expect((await tx.query("SELECT id FROM public.registrations")).rows).toHaveLength(0);
        expect(
          (await tx.query("SELECT id FROM public.registration_participants")).rows,
        ).toHaveLength(0);
        expect((await tx.query("SELECT id FROM public.payments")).rows).toHaveLength(0);
        expect((await tx.query("SELECT id FROM public.communication_logs")).rows).toHaveLength(0);
        expect((await tx.query("SELECT id FROM public.audit_logs")).rows).toHaveLength(0);
      },
      sharedExecutor,
    );

    await expect(
      withRlsContext(
        { kind: "authenticated", userId: IDS.adminMfa },
        async (tx) => tx.query("SELECT * FROM public.payment_webhook_events"),
        sharedExecutor,
      ),
    ).rejects.toThrow(/permission denied/i);

    await expect(
      withRlsContext(
        { kind: "authenticated", userId: IDS.adminMfa },
        async (tx) =>
          tx.query(
            `INSERT INTO public.audit_logs (correlation_id, actor_id, actor_role, action, resource_type, reason)
             VALUES ($1, $2, 'ADMIN', 'RLS_DIRECT_ADMIN', 'users', 'should fail')`,
            [IDS.correlationId, IDS.adminMfa],
          ),
        sharedExecutor,
      ),
    ).rejects.toThrow(/row-level security/i);

    await expect(
      withSystemBypassTx(
        {
          scope: "ADMIN_SUPPORT",
          correlationId: IDS.correlationId,
          reason: "Negative scope check on registrations",
        },
        async (tx) =>
          tx.query(
            "UPDATE public.registrations SET status = 'CONFIRMED', confirmed_at_utc = NOW() WHERE id = $1",
            [IDS.regADraftFree],
          ),
        sharedExecutor,
      ),
    ).rejects.toThrow(/cannot be mutated under RLS|forbidden/i);

    await expect(
      withSystemBypassTx(
        {
          scope: "ADMIN_SUPPORT",
          correlationId: IDS.correlationId,
          reason: "Negative scope check on memberships",
        },
        async (tx) =>
          tx.query(
            "UPDATE public.organization_memberships SET status = 'ACTIVE', user_id = $2, invited_email = NULL, invitation_token_hash = NULL, invitation_expires_at_utc = NULL, accepted_at_utc = NOW() WHERE id = $1",
            [IDS.memInvitedAccept, IDS.invitedAcceptUser],
          ),
        sharedExecutor,
      ),
    ).rejects.toThrow(/forbidden/i);
  });

  it("closes P2-002 P2: blocks tampered DRAFT insert, paid price_tier switch, pricing/identity mutations, direct CONFIRMED jump, JWT spoof, and non-DRAFT participant writes", async () => {
    await expect(
      withRlsContext(
        { kind: "authenticated", userId: IDS.athleteB },
        async (tx) =>
          tx.query(
            `INSERT INTO public.registrations
               (registration_code, user_id, event_id, event_modality_id, price_tier_id, status, unit_amount_cents, fee_cents, total_cents)
             VALUES ('OAK-ATK1-0001', $1, $2, $3, $4, 'DRAFT', 0, 0, 0)`,
            [IDS.athleteB, IDS.evOrg1Pub, IDS.modOrg1Pub, IDS.tierPaid],
          ),
        sharedExecutor,
      ),
    ).rejects.toThrow(/row-level security/i);

    await expect(
      withRlsContext(
        { kind: "authenticated", userId: IDS.athleteB },
        async (tx) =>
          tx.query(
            `INSERT INTO public.registrations
               (registration_code, user_id, event_id, event_modality_id, price_tier_id, status, unit_amount_cents, fee_cents, total_cents)
             VALUES ('OAK-ATK1-0002', $1, $2, $3, $4, 'DRAFT', 1000, 100, 1100)`,
            [IDS.athleteB, IDS.evOrg1Draft, IDS.modOrg1Draft, IDS.tierOrg1Draft],
          ),
        sharedExecutor,
      ),
    ).rejects.toThrow(/row-level security/i);

    await expect(
      withRlsContext(
        { kind: "authenticated", userId: IDS.athleteB },
        async (tx) =>
          tx.query(
            `INSERT INTO public.registrations
               (registration_code, user_id, event_id, event_modality_id, price_tier_id, status, unit_amount_cents, fee_cents, total_cents, confirmed_at_utc)
             VALUES ('OAK-ATK1-0003', $1, $2, $3, $4, 'DRAFT', 0, 0, 0, NOW())`,
            [IDS.athleteB, IDS.evOrg1Pub, IDS.modOrg1Pub, IDS.tierFreeA],
          ),
        sharedExecutor,
      ),
    ).rejects.toThrow(/row-level security/i);

    await withRlsContext(
      { kind: "authenticated", userId: IDS.athleteB },
      async (tx) => {
        const ins = await tx.query<{ id: string }>(
          `INSERT INTO public.registrations
             (registration_code, user_id, event_id, event_modality_id, price_tier_id, status, unit_amount_cents, fee_cents, total_cents)
           VALUES ('OAK-OK01-0001', $1, $2, $3, $4, 'DRAFT', 2000, 150, 2150)
           RETURNING id`,
          [IDS.athleteB, IDS.evOrg1Pub, IDS.modOrg1PaidDraft, IDS.tierPaidDraft],
        );
        expect(ins.rows).toHaveLength(1);
        await tx.query("DELETE FROM public.registrations WHERE id = $1", [ins.rows[0]?.id]);
      },
      sharedExecutor,
    );

    await expect(
      withRlsContext(
        { kind: "authenticated", userId: IDS.athleteA },
        async (tx) =>
          tx.query("UPDATE public.registrations SET price_tier_id = $1 WHERE id = $2", [
            IDS.tierPaid,
            IDS.regADraftFree,
          ]),
        sharedExecutor,
      ),
    ).rejects.toThrow(/paid or mismatched price_tier_id/i);

    await withRlsContext(
      { kind: "authenticated", userId: IDS.athleteA },
      async (tx) => {
        expect(
          (
            await tx.query("UPDATE public.registrations SET price_tier_id = $1 WHERE id = $2", [
              IDS.tierFreeB,
              IDS.regADraftFree,
            ])
          ).rowCount,
        ).toBe(1);
        await tx.query("UPDATE public.registrations SET price_tier_id = $1 WHERE id = $2", [
          IDS.tierFreeA,
          IDS.regADraftFree,
        ]);
      },
      sharedExecutor,
    );

    const immutableAttackUpdates: Array<[string, unknown[]]> = [
      [
        "UPDATE public.registrations SET total_cents = 0, unit_amount_cents = 0, fee_cents = 0 WHERE id = $1",
        [IDS.regADraftPaid],
      ],
      [
        "UPDATE public.registrations SET unit_amount_cents = 100, total_cents = 250 WHERE id = $1",
        [IDS.regADraftPaid],
      ],
      [
        "UPDATE public.registrations SET fee_cents = 0, total_cents = 2000 WHERE id = $1",
        [IDS.regADraftPaid],
      ],
      [
        "UPDATE public.registrations SET user_id = $2 WHERE id = $1",
        [IDS.regADraftFree, IDS.athleteB],
      ],
      [
        "UPDATE public.registrations SET event_id = $2 WHERE id = $1",
        [IDS.regADraftFree, IDS.evOrg2Closed],
      ],
      [
        "UPDATE public.registrations SET event_modality_id = $2 WHERE id = $1",
        [IDS.regADraftFree, IDS.modOrg1Draft],
      ],
      [
        "UPDATE public.registrations SET registration_code = 'OAK-SWAP-0001' WHERE id = $1",
        [IDS.regADraftFree],
      ],
      ["UPDATE public.registrations SET currency = 'USD' WHERE id = $1", [IDS.regADraftFree]],
      [
        "UPDATE public.registrations SET confirmed_at_utc = NOW() WHERE id = $1",
        [IDS.regADraftFree],
      ],
      [
        "UPDATE public.registrations SET reserved_until_utc = NOW() WHERE id = $1",
        [IDS.regADraftPaid],
      ],
      [
        "UPDATE public.registrations SET status = 'CONFIRMED', confirmed_at_utc = NOW() WHERE id = $1",
        [IDS.regADraftFree],
      ],
      [
        "UPDATE public.registrations SET status = 'CONFIRMED', confirmed_at_utc = NOW() WHERE id = $1",
        [IDS.regADraftPaid],
      ],
      [
        "UPDATE public.registrations SET status = 'PENDING_PAYMENT', reserved_until_utc = NOW() + INTERVAL '15 min' WHERE id = $1",
        [IDS.regADraftPaid],
      ],
      ["UPDATE public.registrations SET status = 'REFUNDED' WHERE id = $1", [IDS.regADraftPaid]],
    ];
    for (const [sql, params] of immutableAttackUpdates) {
      await expect(
        withRlsContext(
          { kind: "authenticated", userId: IDS.athleteA },
          async (tx) => tx.query(sql, params),
          sharedExecutor,
        ),
      ).rejects.toThrow(/forbidden|cannot be mutated|row-level security|check/i);
    }

    await expect(
      withRlsContext(
        { kind: "authenticated", userId: IDS.athleteA },
        async (tx) => {
          await tx.query(
            "SELECT set_config('request.jwt.claims', json_build_object('sub', $1::text, 'role', 'service_role', 'scope', 'SYSTEM_COMPENSATION')::text, true)",
            [IDS.athleteA],
          );
          await tx.query(
            "UPDATE public.registrations SET status = 'CONFIRMED', confirmed_at_utc = NOW() WHERE id = $1",
            [IDS.regADraftFree],
          );
        },
        sharedExecutor,
      ),
    ).rejects.toThrow(/cannot be mutated under RLS|forbidden/i);

    await withRlsContext(
      { kind: "authenticated", userId: IDS.athleteA },
      async (tx) => {
        for (const nonDraftId of [
          IDS.regAPending,
          IDS.regAConfirmed,
          IDS.regACancelled,
          IDS.regARefunded,
        ]) {
          expect(
            (
              await tx.query(
                "UPDATE public.registrations SET updated_at_utc = NOW() WHERE id = $1",
                [nonDraftId],
              )
            ).rowCount,
          ).toBe(0);
        }
        await tx.query(
          `INSERT INTO public.registration_participants (registration_id, full_name, email)
           VALUES ($1, 'Participante Draft Pago', 'draft.pago@test.oak.invalid')`,
          [IDS.regADraftPaid],
        );
        expect(
          (
            await tx.query(
              "UPDATE public.registration_participants SET full_name = 'Atleta Draft Editado' WHERE id = $1",
              [IDS.partADraftFree],
            )
          ).rowCount,
        ).toBe(1);
        await tx.query("DELETE FROM public.registration_participants WHERE registration_id = $1", [
          IDS.regADraftPaid,
        ]);

        for (const partId of [
          IDS.partAPending,
          IDS.partAConfirmed,
          IDS.partACancelled,
          IDS.partARefunded,
        ]) {
          expect(
            (
              await tx.query(
                "UPDATE public.registration_participants SET full_name = 'Tampered' WHERE id = $1",
                [partId],
              )
            ).rowCount,
          ).toBe(0);
          expect(
            (await tx.query("DELETE FROM public.registration_participants WHERE id = $1", [partId]))
              .rowCount,
          ).toBe(0);
        }
      },
      sharedExecutor,
    );

    const regNoPartId = "84000000-0000-4000-8000-000000000077";
    await withSystemBypassTx(
      {
        scope: "MIGRATION_OR_SEED",
        correlationId: IDS.correlationId,
        reason: "Create CONFIRMED reg without participant",
      },
      async (tx) => {
        await tx.query(
          `INSERT INTO public.registrations
             (id, registration_code, user_id, event_id, event_modality_id, price_tier_id, status, unit_amount_cents, fee_cents, total_cents, confirmed_at_utc)
           VALUES ($1, 'OAK-NOPA-0001', $2, $3, $4, $5, 'CONFIRMED', 0, 0, 0, NOW())`,
          [regNoPartId, IDS.athleteB, IDS.evOrg1Pub, IDS.modOrg1Pub, IDS.tierFreeA],
        );
      },
      sharedExecutor,
    );
    await expect(
      withRlsContext(
        { kind: "authenticated", userId: IDS.athleteB },
        async (tx) =>
          tx.query(
            `INSERT INTO public.registration_participants (registration_id, full_name, email)
             VALUES ($1, 'Post Confirm Hack', 'hack@test.oak.invalid')`,
            [regNoPartId],
          ),
        sharedExecutor,
      ),
    ).rejects.toThrow(/row-level security/i);

    await withSystemBypassTx(
      {
        scope: "SYSTEM_COMPENSATION",
        correlationId: IDS.correlationId,
        reason: "Verify free RPC confirmation allowed",
      },
      async (tx) => {
        const res = await tx.query(
          "UPDATE public.registrations SET status = 'CONFIRMED', confirmed_at_utc = NOW() WHERE id = $1",
          [IDS.regADraftFree],
        );
        expect(res.rowCount).toBe(1);
        await tx.query(
          "UPDATE public.registrations SET status = 'DRAFT', confirmed_at_utc = NULL WHERE id = $1",
          [IDS.regADraftFree],
        );
      },
      sharedExecutor,
    );
  });

  it("closes P2-002 P3-1: enforces consent_records registration_id ownership", async () => {
    await expect(
      withRlsContext(
        { kind: "authenticated", userId: IDS.athleteB },
        async (tx) =>
          tx.query(
            `INSERT INTO public.consent_records (user_id, registration_id, purpose, consent_version, granted, actor_id)
             VALUES ($1, $2, 'EVENT_REGULATION_ACCEPTANCE', 'v1.0', true, $1)`,
            [IDS.athleteB, IDS.regAConfirmed],
          ),
        sharedExecutor,
      ),
    ).rejects.toThrow(/row-level security/i);

    await expect(
      withRlsContext(
        { kind: "authenticated", userId: IDS.owner1 },
        async (tx) =>
          tx.query(
            `INSERT INTO public.consent_records (user_id, registration_id, purpose, consent_version, granted, actor_id)
             VALUES ($1, $2, 'EVENT_REGULATION_ACCEPTANCE', 'v1.0', true, $1)`,
            [IDS.owner1, IDS.regAConfirmed],
          ),
        sharedExecutor,
      ),
    ).rejects.toThrow(/row-level security/i);

    await expect(
      withRlsContext(
        { kind: "authenticated", userId: IDS.athleteA },
        async (tx) =>
          tx.query(
            `INSERT INTO public.consent_records (user_id, registration_id, purpose, consent_version, granted, actor_id)
             VALUES ($1, $2, 'EVENT_REGULATION_ACCEPTANCE', 'v1.0', true, $1)`,
            [IDS.athleteA, IDS.nonExistentReg],
          ),
        sharedExecutor,
      ),
    ).rejects.toThrow(/row-level security/i);

    await withRlsContext(
      { kind: "authenticated", userId: IDS.athleteA },
      async (tx) => {
        await tx.query(
          `INSERT INTO public.consent_records (user_id, registration_id, purpose, consent_version, granted, actor_id)
           VALUES ($1, NULL, 'ACCOUNT_PRIVACY_POLICY', 'v1.1', true, $1),
                  ($1, $2, 'EVENT_COMMUNICATIONS', 'v1.1', true, $1)`,
          [IDS.athleteA, IDS.regADraftPaid],
        );
      },
      sharedExecutor,
    );
  });

  it("closes P2-002 P3-2: blocks direct INVITED/REVOKED -> ACTIVE and JWT spoofing on organization_memberships", async () => {
    await expect(
      withRlsContext(
        { kind: "authenticated", userId: IDS.owner1 },
        async (tx) =>
          tx.query(
            `UPDATE public.organization_memberships
             SET user_id = $2, status = 'ACTIVE', invited_email = NULL, invitation_token_hash = NULL, invitation_expires_at_utc = NULL, accepted_at_utc = NOW()
             WHERE id = $1`,
            [IDS.memInvited1, IDS.invitedUser],
          ),
        sharedExecutor,
      ),
    ).rejects.toThrow(/forbidden/i);

    await expect(
      withRlsContext(
        { kind: "authenticated", userId: IDS.owner1 },
        async (tx) =>
          tx.query(
            `UPDATE public.organization_memberships
             SET status = 'ACTIVE', accepted_at_utc = NOW(), revoked_at_utc = NULL
             WHERE id = $1`,
            [IDS.memRevoked1],
          ),
        sharedExecutor,
      ),
    ).rejects.toThrow(/forbidden/i);

    await expect(
      withRlsContext(
        { kind: "authenticated", userId: IDS.owner1 },
        async (tx) =>
          tx.query(
            "UPDATE public.organization_memberships SET org_role = 'ORG_OWNER' WHERE id = $1",
            [IDS.memViewer1],
          ),
        sharedExecutor,
      ),
    ).rejects.toThrow(/Transition ACTIVE -> ACTIVE.*forbidden/i);

    await expect(
      withRlsContext(
        { kind: "authenticated", userId: IDS.owner1 },
        async (tx) =>
          tx.query(
            "UPDATE public.organization_memberships SET organization_id = $2 WHERE id = $1",
            [IDS.memViewer1, IDS.org2],
          ),
        sharedExecutor,
      ),
    ).rejects.toThrow(/cannot be mutated/i);

    await expect(
      withRlsContext(
        { kind: "authenticated", userId: IDS.owner1 },
        async (tx) => {
          await tx.query(
            "SELECT set_config('request.jwt.claims', json_build_object('sub', $1::text, 'role', 'service_role', 'scope', 'SYSTEM_COMPENSATION')::text, true)",
            [IDS.owner1],
          );
          await tx.query(
            `UPDATE public.organization_memberships
             SET user_id = $2, status = 'ACTIVE', invited_email = NULL, invitation_token_hash = NULL, invitation_expires_at_utc = NULL, accepted_at_utc = NOW()
             WHERE id = $1`,
            [IDS.memInvited1, IDS.invitedUser],
          );
        },
        sharedExecutor,
      ),
    ).rejects.toThrow(/forbidden/i);

    await expect(
      withSystemBypassTx(
        {
          scope: "SYSTEM_COMPENSATION",
          correlationId: IDS.correlationId,
          reason: "Negative direct REVOKED -> ACTIVE",
        },
        async (tx) =>
          tx.query(
            `UPDATE public.organization_memberships
             SET status = 'ACTIVE', accepted_at_utc = NOW(), revoked_at_utc = NULL
             WHERE id = $1`,
            [IDS.memRevoked1],
          ),
        sharedExecutor,
      ),
    ).rejects.toThrow(/reinvite required/i);

    await withRlsContext(
      { kind: "authenticated", userId: IDS.owner1 },
      async (tx) => {
        expect(
          (
            await tx.query(
              `UPDATE public.organization_memberships
               SET status = 'REVOKED', invited_email = NULL, invitation_token_hash = NULL, invitation_expires_at_utc = NULL, revoked_at_utc = NOW()
               WHERE id = $1`,
              [IDS.memInvited1],
            )
          ).rowCount,
        ).toBe(1);
        expect(
          (
            await tx.query(
              `UPDATE public.organization_memberships
               SET user_id = NULL, status = 'INVITED', invited_email = 'reinvite.rls@test.oak.invalid', invitation_token_hash = repeat('e', 64), invitation_expires_at_utc = '2027-01-15T08:00:00Z', accepted_at_utc = NULL, revoked_at_utc = NULL
               WHERE id = $1`,
              [IDS.memRevoked1],
            )
          ).rowCount,
        ).toBe(1);
        expect(
          (
            await tx.query(
              `UPDATE public.organization_memberships
               SET status = 'REVOKED', revoked_at_utc = NOW()
               WHERE id = $1`,
              [IDS.memViewer1],
            )
          ).rowCount,
        ).toBe(1);
      },
      sharedExecutor,
    );

    await withSystemBypassTx(
      {
        scope: "SYSTEM_COMPENSATION",
        correlationId: IDS.correlationId,
        reason: "Accept invitation positive check",
      },
      async (tx) => {
        const res = await tx.query(
          `UPDATE public.organization_memberships
           SET user_id = $2, status = 'ACTIVE', invited_email = NULL, invitation_token_hash = NULL, invitation_expires_at_utc = NULL, accepted_at_utc = NOW()
           WHERE id = $1`,
          [IDS.memInvitedAccept, IDS.invitedAcceptUser],
        );
        expect(res.rowCount).toBe(1);
      },
      sharedExecutor,
    );
  });

  it("enforces P3-003 PUBLIC_NON_DRAFT RLS: denies SUSPENDED org events and DRAFT -> CANCELLED to anon and athletes", async () => {
    const neverPublishedCancelledId = "44000000-0000-4000-8000-000000000099";
    await withSystemBypassTx(
      {
        scope: "MIGRATION_OR_SEED",
        correlationId: IDS.correlationId,
        reason: "Insert never-published CANCELLED event (published_at_utc NULL)",
      },
      async (tx) => {
        await tx.query(
          `INSERT INTO public.events
             (id, organization_id, slug, title, discipline, status, municipality, location_name, starts_at_utc, registration_closes_at_utc, public_contact_email, published_at_utc)
           VALUES ($1, $2, 'rls-draft-cancelled', 'RLS Draft Cancelled', 'trail', 'CANCELLED', 'Cercedilla', 'Plaza', '2027-07-10T08:00:00Z', '2027-07-08T20:00:00Z', 'ev@test.oak.invalid', NULL)`,
          [neverPublishedCancelledId, IDS.org1],
        );
      },
      sharedExecutor,
    );

    for (const actor of [
      { kind: "anonymous" as const },
      { kind: "authenticated" as const, userId: IDS.athleteB },
    ]) {
      await withRlsContext(
        actor,
        async (tx) => {
          const hidden = await tx.query<{ id: string }>(
            `SELECT id FROM public.events WHERE id = ANY($1::uuid[])`,
            [[IDS.evOrgSuspPub, neverPublishedCancelledId, IDS.evOrg1Draft, IDS.evOrg2Draft]],
          );
          expect(hidden.rows).toHaveLength(0);

          const closedRow = await tx.query<{ id: string }>(
            `SELECT id FROM public.events WHERE id = $1`,
            [IDS.evOrg2Closed],
          );
          expect(closedRow.rows).toEqual([{ id: IDS.evOrg2Closed }]);
        },
        sharedExecutor,
      );
    }
  });

  it("enforces P3-004 favourites isolation under FORCE RLS (no cross-user delete/insert, PUBLISHED only)", async () => {
    await expect(
      withRlsContext(
        { kind: "authenticated", userId: IDS.athleteB },
        async (tx) =>
          tx.query("INSERT INTO public.favourites (user_id, event_id) VALUES ($1, $2)", [
            IDS.athleteA,
            IDS.evOrg1Pub,
          ]),
        sharedExecutor,
      ),
    ).rejects.toThrow(/row-level security/i);

    await expect(
      withRlsContext(
        { kind: "authenticated", userId: IDS.athleteB },
        async (tx) =>
          tx.query("INSERT INTO public.favourites (user_id, event_id) VALUES ($1, $2)", [
            IDS.athleteB,
            IDS.evOrg2Closed,
          ]),
        sharedExecutor,
      ),
    ).rejects.toThrow(/row-level security/i);

    await withRlsContext(
      { kind: "authenticated", userId: IDS.athleteB },
      async (tx) => {
        const del = await tx.query(
          "DELETE FROM public.favourites WHERE user_id = $1 AND event_id = $2",
          [IDS.athleteA, IDS.evOrg1Pub],
        );
        expect(del.rowCount).toBe(0);
      },
      sharedExecutor,
    );

    await withRlsContext(
      { kind: "authenticated", userId: IDS.athleteA },
      async (tx) => {
        const rows = await tx.query<{ event_id: string }>(
          "SELECT event_id FROM public.favourites WHERE user_id = $1 AND event_id = $2",
          [IDS.athleteA, IDS.evOrg1Pub],
        );
        expect(rows.rows).toEqual([{ event_id: IDS.evOrg1Pub }]);
      },
      sharedExecutor,
    );
  });

  it("enforces P5-011 briefing_batches FORCE RLS (0 policies), ACLs and SYSTEM_COMPENSATION-only briefing RPCs", async () => {
    const rlsRes = await sharedExecutor.query<{
      relrowsecurity: boolean;
      relforcerowsecurity: boolean;
    }>(
      `SELECT c.relrowsecurity, c.relforcerowsecurity
         FROM pg_class c
         JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public' AND c.relname = 'briefing_batches'`,
    );
    expect(rlsRes.rows).toEqual([{ relrowsecurity: true, relforcerowsecurity: true }]);

    const policyCount = await sharedExecutor.query<{ count: string }>(
      `SELECT count(*)::text AS count
         FROM pg_policies
        WHERE schemaname = 'public' AND tablename = 'briefing_batches'`,
    );
    expect(Number(policyCount.rows[0]?.count ?? -1)).toBe(0);

    const briefingRpcs = [
      "oak_assert_briefing_event_access",
      "oak_resolve_briefing_recipients",
      "oak_store_briefing_preview",
      "oak_commit_briefing_batch",
      "oak_claim_briefing_batch_outbox",
      "oak_mark_briefing_outbox_sent",
      "oak_mark_briefing_outbox_failed",
      "oak_get_briefing_batch_status",
      "oak_list_briefing_batches",
    ];
    const fnRes = await sharedExecutor.query<{ proname: string; prosecdef: boolean }>(
      `SELECT p.proname, p.prosecdef
         FROM pg_proc p
         JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public' AND p.proname = ANY($1::text[])
        ORDER BY p.proname`,
      [briefingRpcs],
    );
    expect(fnRes.rows).toHaveLength(9);
    for (const row of fnRes.rows) {
      expect(row.prosecdef).toBe(true);
    }

    const deniedCalls = [
      `SELECT * FROM public.briefing_batches`,
      `SELECT * FROM public.oak_assert_briefing_event_access('${IDS.owner1}'::uuid, '${IDS.evOrg1Pub}'::uuid, ARRAY['ORG_OWNER']::text[], true)`,
      `SELECT * FROM public.oak_resolve_briefing_recipients('${IDS.owner1}'::uuid, '${IDS.evOrg1Pub}'::uuid, NULL, NULL, ARRAY['ORG_OWNER']::text[])`,
      `SELECT * FROM public.oak_store_briefing_preview('${IDS.owner1}'::uuid, '${IDS.evOrg1Pub}'::uuid, repeat('a', 64), '2026-12-31T10:15:00Z'::timestamptz, repeat('b', 64), 'Asunto', 'Mensaje de prueba', 1, '2026-12-31T10:00:00Z'::timestamptz)`,
      `SELECT * FROM public.oak_commit_briefing_batch('${IDS.owner1}'::uuid, '${IDS.evOrg1Pub}'::uuid, gen_random_uuid(), repeat('a', 64), repeat('c', 64), repeat('b', 64), 'Asunto', 'Mensaje de prueba', ARRAY['${IDS.athleteA}'::uuid], ARRAY['${IDS.regAConfirmed}'::uuid], gen_random_uuid())`,
      `SELECT * FROM public.oak_claim_briefing_batch_outbox('${IDS.owner1}'::uuid, '${IDS.evOrg1Pub}'::uuid, gen_random_uuid(), 'SEND')`,
      `SELECT * FROM public.oak_mark_briefing_outbox_sent('${IDS.commAOrg1}'::uuid, gen_random_uuid(), 'msg_denied')`,
      `SELECT * FROM public.oak_mark_briefing_outbox_failed('${IDS.commAOrg1}'::uuid, gen_random_uuid(), 'ERR', false, 60, 5)`,
      `SELECT * FROM public.oak_get_briefing_batch_status('${IDS.owner1}'::uuid, '${IDS.evOrg1Pub}'::uuid, gen_random_uuid())`,
      `SELECT * FROM public.oak_list_briefing_batches('${IDS.owner1}'::uuid, '${IDS.evOrg1Pub}'::uuid, 10, 0)`,
    ];

    for (const ctx of [
      { kind: "anonymous" as const },
      { kind: "authenticated" as const, userId: IDS.owner1 },
      { kind: "authenticated" as const, userId: IDS.adminMfa },
    ]) {
      for (const sql of deniedCalls) {
        await expect(
          withRlsContext(ctx, async (tx) => tx.query(sql), sharedExecutor),
        ).rejects.toThrow(/permission denied|OAK_FORBIDDEN/i);
      }
    }

    for (const sql of deniedCalls) {
      await expect(
        sharedExecutor.transaction(async (tx) => {
          await tx.query("SET LOCAL ROLE oak_app_runtime");
          await tx.query(sql);
        }),
      ).rejects.toThrow(/permission denied|OAK_FORBIDDEN/i);
    }

    for (const wrongScope of ["SYSTEM_WEBHOOK", "MIGRATION_OR_SEED", "ADMIN_SUPPORT"] as const) {
      await expect(
        withSystemBypassTx(
          {
            scope: wrongScope,
            correlationId: IDS.correlationId,
            reason: `Negative test wrong scope ${wrongScope} on briefing RPC`,
          },
          async (tx) =>
            tx.query(`SELECT * FROM public.oak_list_briefing_batches($1::uuid, $2::uuid, 10, 0)`, [
              IDS.owner1,
              IDS.evOrg1Pub,
            ]),
          sharedExecutor,
        ),
      ).rejects.toThrow(/OAK_FORBIDDEN/i);
    }

    // Direct call to RPC for SUSPENDED organization must be rejected even with SYSTEM_COMPENSATION.
    await expect(
      withSystemBypassTx(
        {
          scope: "SYSTEM_COMPENSATION",
          correlationId: IDS.correlationId,
          reason: "Ensure SUSPENDED organization is denied inside briefing RPC",
        },
        async (tx) =>
          tx.query(`SELECT * FROM public.oak_list_briefing_batches($1::uuid, $2::uuid, 10, 0)`, [
            IDS.owner1,
            IDS.evOrgSuspPub,
          ]),
        sharedExecutor,
      ),
    ).rejects.toThrow(/OAK_FORBIDDEN/i);
  });
});
