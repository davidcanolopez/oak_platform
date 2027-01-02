import { PGlite } from "@electric-sql/pglite";
import { afterEach, describe, expect, it } from "vitest";
import { runMigrateFresh } from "../../scripts/db/migrate-fresh";
import { runMigrateFromPrevious } from "../../scripts/db/migrate-from-previous";
import {
  applyMigrations,
  EXPECTED_BUSINESS_TABLES,
  listMigrationFiles,
  verifySchemaBaseline,
  withEphemeralPg,
} from "../../scripts/db/with-ephemeral-pg";
import {
  createPgliteDbExecutor,
  withRlsContext,
  type DbExecutor,
} from "@/shared/infrastructure/db";
import { withSystemBypassTx } from "@/shared/infrastructure/db/admin-client";

const openExecutors: DbExecutor[] = [];

async function createMigratedTestDb(): Promise<DbExecutor> {
  const pglite = new PGlite();
  const executor = createPgliteDbExecutor(pglite);
  openExecutors.push(executor);

  const migrations = listMigrationFiles();
  for (const migration of migrations) {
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

async function seedRlsScenario(executor: DbExecutor): Promise<{
  org1Id: string;
  org2Id: string;
  org1OwnerId: string;
  org1InvitedEmail: string;
  org1RevokedUserId: string;
  org2ViewerId: string;
  athleteAId: string;
  athleteBId: string;
  org1PublishedEventId: string;
  org1DraftEventId: string;
  org2DraftEventId: string;
  org2ClosedEventId: string;
  org1ModalityId: string;
  org1TierId: string;
  org2ClosedModalityId: string;
  org2ClosedTierId: string;
  regAthleteAId: string;
  regAthleteAClosedId: string;
  paymentAId: string;
  consentAId: string;
  auditOrg1Id: string;
}> {
  const ids = {
    org1Id: "11000000-0000-4000-8000-000000000001",
    org2Id: "11000000-0000-4000-8000-000000000002",
    org1OwnerId: "21000000-0000-4000-8000-000000000001",
    org1InvitedEmail: "invitado.rls@test.oak.invalid",
    org1RevokedUserId: "21000000-0000-4000-8000-000000000002",
    org2ViewerId: "21000000-0000-4000-8000-000000000003",
    athleteAId: "21000000-0000-4000-8000-000000000004",
    athleteBId: "21000000-0000-4000-8000-000000000005",
    org1PublishedEventId: "31000000-0000-4000-8000-000000000001",
    org1DraftEventId: "31000000-0000-4000-8000-000000000002",
    org2DraftEventId: "31000000-0000-4000-8000-000000000003",
    org2ClosedEventId: "31000000-0000-4000-8000-000000000004",
    org1ModalityId: "41000000-0000-4000-8000-000000000001",
    org1TierId: "51000000-0000-4000-8000-000000000001",
    org2ClosedModalityId: "41000000-0000-4000-8000-000000000002",
    org2ClosedTierId: "51000000-0000-4000-8000-000000000002",
    regAthleteAId: "61000000-0000-4000-8000-000000000001",
    regAthleteAClosedId: "61000000-0000-4000-8000-000000000002",
    paymentAId: "71000000-0000-4000-8000-000000000001",
    consentAId: "81000000-0000-4000-8000-000000000001",
    auditOrg1Id: "91000000-0000-4000-8000-000000000001",
  };

  await withSystemBypassTx(
    {
      scope: "MIGRATION_OR_SEED",
      correlationId: "99000000-0000-4000-8000-000000000001",
      reason: "Seed isolated RLS verification scenario",
    },
    async (tx) => {
      await tx.query(
        `INSERT INTO public.users (id, email, platform_role, mfa_enabled)
         VALUES
           ($1, 'owner1@test.oak.invalid', 'ATHLETE', false),
           ($2, 'revoked1@test.oak.invalid', 'ATHLETE', false),
           ($3, 'viewer2@test.oak.invalid', 'ATHLETE', false),
           ($4, 'athlete.a@test.oak.invalid', 'ATHLETE', false),
           ($5, 'athlete.b@test.oak.invalid', 'ATHLETE', false)`,
        [ids.org1OwnerId, ids.org1RevokedUserId, ids.org2ViewerId, ids.athleteAId, ids.athleteBId],
      );

      await tx.query(
        `INSERT INTO public.athlete_profiles (user_id, full_name, municipality, preferred_disciplines, preferred_level)
         VALUES
           ($1, 'Atleta Sintetico A', 'Madrid', ARRAY['trail']::text[], 'MEDIO'),
           ($2, 'Atleta Sintetico B', 'Getafe', ARRAY['running']::text[], 'INICIACION')`,
        [ids.athleteAId, ids.athleteBId],
      );

      await tx.query(
        `INSERT INTO public.organizations (id, slug, display_name, municipality, public_contact_email)
         VALUES
           ($1, 'org-sierra-test', 'Club Sierra Test', 'Cercedilla', 'sierra@test.oak.invalid'),
           ($2, 'org-valle-test', 'Club Valle Test', 'Getafe', 'valle@test.oak.invalid')`,
        [ids.org1Id, ids.org2Id],
      );

      await tx.query(
        `INSERT INTO public.organization_memberships
           (id, organization_id, user_id, org_role, status, invited_email, invitation_token_hash, invitation_expires_at_utc, accepted_at_utc, revoked_at_utc)
         VALUES
           ('22000000-0000-4000-8000-000000000001', $1, $2, 'ORG_OWNER', 'ACTIVE', NULL, NULL, NULL, '2026-12-01T10:00:00Z', NULL),
           ('22000000-0000-4000-8000-000000000002', $1, NULL, 'ORG_MANAGER', 'INVITED', $3, 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb', '2026-12-25T10:00:00Z', NULL, NULL),
           ('22000000-0000-4000-8000-000000000003', $1, $4, 'ORG_MANAGER', 'REVOKED', NULL, NULL, NULL, '2026-12-01T10:00:00Z', '2026-12-10T10:00:00Z'),
           ('22000000-0000-4000-8000-000000000004', $5, $6, 'ORG_VIEWER', 'ACTIVE', NULL, NULL, NULL, '2026-12-01T10:00:00Z', NULL)`,
        [
          ids.org1Id,
          ids.org1OwnerId,
          ids.org1InvitedEmail,
          ids.org1RevokedUserId,
          ids.org2Id,
          ids.org2ViewerId,
        ],
      );

      await tx.query(
        `INSERT INTO public.events
           (id, organization_id, slug, title, discipline, status, municipality, location_name, starts_at_utc, registration_closes_at_utc, public_contact_email, published_at_utc)
         VALUES
           ($1, $5, 'carrera-publicada-org1', 'Carrera Publicada Org 1', 'trail', 'PUBLISHED', 'Cercedilla', 'Dehesas', '2027-05-10T08:00:00Z', '2027-05-08T20:00:00Z', 'ev1@test.oak.invalid', '2026-12-01T09:00:00Z'),
           ($2, $5, 'borrador-org1', 'Borrador Org 1', 'trail', 'DRAFT', 'Navacerrada', 'Puerto', '2027-06-10T08:00:00Z', '2027-06-08T20:00:00Z', 'ev2@test.oak.invalid', NULL),
           ($3, $6, 'borrador-org2', 'Borrador Org 2', 'running', 'DRAFT', 'Getafe', 'Parque Sur', '2027-07-10T08:00:00Z', '2027-07-08T20:00:00Z', 'ev3@test.oak.invalid', NULL),
           ($4, $6, 'cerrada-org2', 'Carrera Cerrada Org 2', 'running', 'CLOSED', 'Getafe', 'Estadio', '2027-03-10T08:00:00Z', '2027-03-08T20:00:00Z', 'ev4@test.oak.invalid', '2026-12-01T09:00:00Z')`,
        [
          ids.org1PublishedEventId,
          ids.org1DraftEventId,
          ids.org2DraftEventId,
          ids.org2ClosedEventId,
          ids.org1Id,
          ids.org2Id,
        ],
      );

      await tx.query(
        `INSERT INTO public.event_private_ops (event_id, organization_id, internal_notes, private_ops_contact_email)
         VALUES
           ($1, $3, 'Notas privadas Org 1', 'priv1@test.oak.invalid'),
           ($2, $4, 'Notas privadas Org 2', 'priv2@test.oak.invalid')`,
        [ids.org1PublishedEventId, ids.org2DraftEventId, ids.org1Id, ids.org2Id],
      );

      await tx.query(
        `INSERT INTO public.event_modalities
           (id, event_id, name, distance_meters, elevation_gain_meters, level, time_limit_minutes, capacity_limit, reserved_count)
         VALUES
           ($1, $3, 'Modalidad Trail 15K', 15000, 450, 'MEDIO', 180, 10, 1),
           ($2, $4, 'Modalidad Cerrada 10K', 10000, 40, 'INICIACION', 90, 50, 1)`,
        [
          ids.org1ModalityId,
          ids.org2ClosedModalityId,
          ids.org1PublishedEventId,
          ids.org2ClosedEventId,
        ],
      );

      await tx.query(
        `INSERT INTO public.price_tiers
           (id, event_modality_id, label, amount_cents, management_fee_cents, total_cents, valid_from_utc, valid_until_utc, max_quantity)
         VALUES
           ($1, $3, 'General', 2000, 150, 2150, '2026-12-01T00:00:00Z', '2027-05-08T20:00:00Z', 10),
           ($2, $4, 'General Cerrada', 1500, 100, 1600, '2026-12-01T00:00:00Z', '2027-03-08T20:00:00Z', 50)`,
        [ids.org1TierId, ids.org2ClosedTierId, ids.org1ModalityId, ids.org2ClosedModalityId],
      );

      await tx.query(
        `INSERT INTO public.registrations
           (id, registration_code, user_id, event_id, event_modality_id, price_tier_id, status, unit_amount_cents, fee_cents, total_cents, confirmed_at_utc)
         VALUES
           ($1, 'OAK-TEST-0001', $3, $4, $5, $6, 'CONFIRMED', 2000, 150, 2150, '2026-12-10T10:00:00Z'),
           ($2, 'OAK-TEST-0002', $3, $7, $8, $9, 'CONFIRMED', 1500, 100, 1600, '2026-12-10T10:05:00Z')`,
        [
          ids.regAthleteAId,
          ids.regAthleteAClosedId,
          ids.athleteAId,
          ids.org1PublishedEventId,
          ids.org1ModalityId,
          ids.org1TierId,
          ids.org2ClosedEventId,
          ids.org2ClosedModalityId,
          ids.org2ClosedTierId,
        ],
      );

      await tx.query(
        `INSERT INTO public.registration_participants (id, registration_id, full_name, email)
         VALUES ('66000000-0000-4000-8000-000000000001', $1, 'Atleta Sintetico A', 'athlete.a@test.oak.invalid')`,
        [ids.regAthleteAId],
      );

      await tx.query(
        `INSERT INTO public.consent_records (id, user_id, registration_id, purpose, consent_version, granted, actor_id)
         VALUES ($1, $2, $3, 'EVENT_REGULATION_ACCEPTANCE', 'v1.0', true, $2)`,
        [ids.consentAId, ids.athleteAId, ids.regAthleteAId],
      );

      await tx.query(
        `INSERT INTO public.payments
           (id, registration_id, status, amount_cents, idempotency_key, provider_checkout_session_id, provider_payment_intent_id, succeeded_at_utc)
         VALUES ($1, $2, 'SUCCEEDED', 2150, 'reg:a:attempt:1', 'cs_test_a_1', 'pi_test_a_1', '2026-12-10T10:00:00Z')`,
        [ids.paymentAId, ids.regAthleteAId],
      );

      await tx.query(
        `INSERT INTO public.audit_logs
           (id, correlation_id, actor_id, actor_role, organization_id, action, resource_type, resource_id)
         VALUES ($1, '99000000-0000-4000-8000-000000000002', $2, 'ORG_OWNER', $3, 'EVENT_PUBLISHED', 'event', $4)`,
        [ids.auditOrg1Id, ids.org1OwnerId, ids.org1Id, ids.org1PublishedEventId],
      );
    },
    executor,
  );

  return ids;
}

afterEach(async () => {
  while (openExecutors.length > 0) {
    const ex = openExecutors.pop();
    if (ex) {
      await ex.close();
    }
  }
});

describe("P2-002 Initial Schema, Migrations, FORCE RLS & Security Controls", () => {
  it("executes <DB_MIGRATE_FRESH> and verifies 17/17 business tables with FORCE RLS and non-privileged roles", async () => {
    const report = await runMigrateFresh({ mode: "pglite-dev" });
    expect(report.token).toBe("DB_MIGRATE_FRESH");
    expect(report.status).toBe("PASS");
    expect(report.appliedVersions).toContain("20261217000001");
    expect(report.skippedVersionsOnIdempotentRetry).toContain("20261217000001");
    expect(report.businessTableCount).toBe(17);
    expect(report.forceRlsTableCount).toBe(17);
    expect(report.rolesVerified).toEqual(["anon", "authenticated", "oak_app_runtime"]);
    expect(report.secCtrl04IndexesPresent).toBe(true);
    expect(report.appendOnlyRevocationsVerified).toBe(true);
    expect(report.d109ConstraintsVerified).toBe(true);
  });

  it("executes <DB_MIGRATE_FROM_PREVIOUS> from N-1 baseline to N with 0 referential integrity errors", async () => {
    const report = await runMigrateFromPrevious({ mode: "pglite-dev" });
    expect(report.token).toBe("DB_MIGRATE_FROM_PREVIOUS");
    expect(report.status).toBe("PASS");
    expect(report.baselineMarkerCount).toBe(1);
    expect(report.appliedFromPreviousVersions).toEqual(expect.arrayContaining(["20270101000001"]));
    expect(report.idempotentRetrySkippedVersions).toEqual(
      expect.arrayContaining([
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
      ]),
    );
    expect(report.referentialIntegrityErrors).toBe(0);
    expect(report.forceRlsTableCount).toBe(17);
    expect(Object.keys(report.tableCounts).sort()).toEqual([...EXPECTED_BUSINESS_TABLES].sort());
  });

  it("fails closed if an already-applied migration checksum is tampered", async () => {
    await withEphemeralPg(async (handle) => {
      await applyMigrations(handle);
      await handle.executor.query(
        "UPDATE public.oak_schema_migrations SET checksum_sha256 = repeat('0', 64) WHERE version = '20261217000001'",
      );
      await expect(applyMigrations(handle)).rejects.toThrow(/checksum mismatch/i);
    });
  });

  it("denies raw oak_app_runtime queries without withRlsContext and enforces anonymous vs authenticated isolation", async () => {
    const executor = await createMigratedTestDb();
    const ids = await seedRlsScenario(executor);

    // 1. Direct oak_app_runtime without SET LOCAL ROLE anon/authenticated is denied (NOINHERIT + REVOKE ALL)
    await expect(
      executor.transaction(async (tx) => {
        await tx.query("SET LOCAL ROLE oak_app_runtime");
        await tx.query("SELECT id FROM public.events");
      }),
    ).rejects.toThrow(/permission denied/i);

    // 2. Anonymous sees PUBLIC_NON_DRAFT events (PUBLISHED or non-draft with published_at_utc) and cannot read DRAFT or event_private_ops/PII tables
    await withRlsContext(
      { kind: "anonymous" },
      async (tx) => {
        const eventsRes = await tx.query<{ id: string; status: string }>(
          "SELECT id, status FROM public.events ORDER BY id",
        );
        expect(eventsRes.rows).toEqual([
          { id: ids.org1PublishedEventId, status: "PUBLISHED" },
          { id: ids.org2ClosedEventId, status: "CLOSED" },
        ]);
      },
      executor,
    );

    await expect(
      withRlsContext(
        { kind: "anonymous" },
        async (tx) => tx.query("SELECT * FROM public.event_private_ops"),
        executor,
      ),
    ).rejects.toThrow(/permission denied/i);

    await expect(
      withRlsContext(
        { kind: "anonymous" },
        async (tx) => tx.query("SELECT * FROM public.registrations"),
        executor,
      ),
    ).rejects.toThrow(/permission denied/i);
  });

  it("enforces cross-tenant isolation across Org1, Org2, INVITED, REVOKED, ORG_VIEWER and Athletes A/B", async () => {
    const executor = await createMigratedTestDb();
    const ids = await seedRlsScenario(executor);

    // Org1 ACTIVE owner can read Org1 DRAFT + Org1 event_private_ops + Org1 audit_logs, NEVER Org2
    await withRlsContext(
      { kind: "authenticated", userId: ids.org1OwnerId },
      async (tx) => {
        const visibleEvents = await tx.query<{ id: string }>(
          "SELECT id FROM public.events ORDER BY id",
        );
        expect(visibleEvents.rows.map((r) => r.id)).toEqual([
          ids.org1PublishedEventId,
          ids.org1DraftEventId,
          ids.org2ClosedEventId,
        ]);

        const privOps = await tx.query<{ event_id: string; organization_id: string }>(
          "SELECT event_id, organization_id FROM public.event_private_ops",
        );
        expect(privOps.rows).toEqual([
          { event_id: ids.org1PublishedEventId, organization_id: ids.org1Id },
        ]);

        const audits = await tx.query<{ id: string }>("SELECT id FROM public.audit_logs");
        expect(audits.rows).toEqual([{ id: ids.auditOrg1Id }]);
      },
      executor,
    );

    // Org1 owner attempting to write a DRAFT inside Org2 is rejected by RLS
    await expect(
      withRlsContext(
        { kind: "authenticated", userId: ids.org1OwnerId },
        async (tx) => {
          await tx.query(
            `INSERT INTO public.events
               (organization_id, slug, title, discipline, status, municipality, location_name, starts_at_utc, registration_closes_at_utc, public_contact_email)
             VALUES ($1, 'cross-tenant-hack', 'Cross Tenant', 'trail', 'DRAFT', 'Getafe', 'Parque', '2027-08-10T08:00:00Z', '2027-08-08T08:00:00Z', 'hack@test.oak.invalid')`,
            [ids.org2Id],
          );
        },
        executor,
      ),
    ).rejects.toThrow(/row-level security/i);

    // REVOKED member of Org1 cannot read Org1 DRAFT, event_private_ops, registrations or audit_logs
    await withRlsContext(
      { kind: "authenticated", userId: ids.org1RevokedUserId },
      async (tx) => {
        const events = await tx.query<{ id: string }>("SELECT id FROM public.events ORDER BY id");
        expect(events.rows).toEqual([
          { id: ids.org1PublishedEventId },
          { id: ids.org2ClosedEventId },
        ]);

        const privOps = await tx.query("SELECT event_id FROM public.event_private_ops");
        expect(privOps.rows).toHaveLength(0);

        const regs = await tx.query("SELECT id FROM public.registrations");
        expect(regs.rows).toHaveLength(0);

        const audits = await tx.query("SELECT id FROM public.audit_logs");
        expect(audits.rows).toHaveLength(0);
      },
      executor,
    );

    // ORG_VIEWER of Org2 can read Org2 private ops & DRAFT, CANNOT mutate or create Org2 events
    await withRlsContext(
      { kind: "authenticated", userId: ids.org2ViewerId },
      async (tx) => {
        const privOps = await tx.query<{ event_id: string }>(
          "SELECT event_id FROM public.event_private_ops",
        );
        expect(privOps.rows).toEqual([{ event_id: ids.org2DraftEventId }]);

        const updateRes = await tx.query(
          `UPDATE public.events SET status = 'PUBLISHED' WHERE id = $1`,
          [ids.org2DraftEventId],
        );
        expect(updateRes.rowCount).toBe(0);

        const deleteRes = await tx.query(`DELETE FROM public.events WHERE id = $1`, [
          ids.org2DraftEventId,
        ]);
        expect(deleteRes.rowCount).toBe(0);

        const checkStillDraft = await tx.query<{ status: string }>(
          "SELECT status FROM public.events WHERE id = $1",
          [ids.org2DraftEventId],
        );
        expect(checkStillDraft.rows).toEqual([{ status: "DRAFT" }]);
      },
      executor,
    );

    await expect(
      withRlsContext(
        { kind: "authenticated", userId: ids.org2ViewerId },
        async (tx) => {
          await tx.query(
            `INSERT INTO public.events
               (organization_id, slug, title, discipline, status, municipality, location_name, starts_at_utc, registration_closes_at_utc, public_contact_email)
             VALUES ($1, 'viewer-insert-forbidden', 'Viewer Hack', 'running', 'DRAFT', 'Getafe', 'Parque', '2027-08-10T08:00:00Z', '2027-08-08T08:00:00Z', 'viewer-hack@test.oak.invalid')`,
            [ids.org2Id],
          );
        },
        executor,
      ),
    ).rejects.toThrow(/row-level security/i);

    // Athlete A sees own registration & CLOSED event they registered for, NEVER event_private_ops
    await withRlsContext(
      { kind: "authenticated", userId: ids.athleteAId },
      async (tx) => {
        const visibleEvents = await tx.query<{ id: string }>(
          "SELECT id FROM public.events ORDER BY id",
        );
        expect(visibleEvents.rows.map((r) => r.id)).toEqual([
          ids.org1PublishedEventId,
          ids.org2ClosedEventId,
        ]);

        const privOps = await tx.query("SELECT event_id FROM public.event_private_ops");
        expect(privOps.rows).toHaveLength(0);

        const regs = await tx.query<{ id: string }>(
          "SELECT id FROM public.registrations ORDER BY id",
        );
        expect(regs.rows.map((r) => r.id)).toEqual([ids.regAthleteAId, ids.regAthleteAClosedId]);
      },
      executor,
    );

    // Athlete B cannot read Athlete A's profile, consents, registrations, participants or payments
    await withRlsContext(
      { kind: "authenticated", userId: ids.athleteBId },
      async (tx) => {
        expect((await tx.query("SELECT user_id FROM public.athlete_profiles")).rows).toEqual([
          { user_id: ids.athleteBId },
        ]);
        expect((await tx.query("SELECT id FROM public.consent_records")).rows).toHaveLength(0);
        expect((await tx.query("SELECT id FROM public.registrations")).rows).toHaveLength(0);
        expect(
          (await tx.query("SELECT id FROM public.registration_participants")).rows,
        ).toHaveLength(0);
        expect((await tx.query("SELECT id FROM public.payments")).rows).toHaveLength(0);
      },
      executor,
    );

    // Athlete B cannot self-confirm a paid registration via RLS WITH CHECK (INV-06)
    await expect(
      withRlsContext(
        { kind: "authenticated", userId: ids.athleteBId },
        async (tx) => {
          await tx.query(
            `INSERT INTO public.registrations
               (registration_code, user_id, event_id, event_modality_id, price_tier_id, status, unit_amount_cents, fee_cents, total_cents, confirmed_at_utc)
             VALUES ('OAK-HACK-0001', $1, $2, $3, $4, 'CONFIRMED', 2000, 150, 2150, '2026-12-10T12:00:00Z')`,
            [ids.athleteBId, ids.org1PublishedEventId, ids.org1ModalityId, ids.org1TierId],
          );
        },
        executor,
      ),
    ).rejects.toThrow(/row-level security/i);
  });

  it("enforces composite FK on event_private_ops and append-only immutability on audit_logs & consent_records (SEC-CTRL-11)", async () => {
    const executor = await createMigratedTestDb();
    const ids = await seedRlsScenario(executor);

    // Composite FK rejects mismatched (event_id, organization_id)
    await expect(
      withSystemBypassTx(
        {
          scope: "MIGRATION_OR_SEED",
          correlationId: "99000000-0000-4000-8000-000000000003",
          reason: "Negative test for composite FK",
        },
        async (tx) => {
          await tx.query(
            `INSERT INTO public.event_private_ops (event_id, organization_id, internal_notes)
             VALUES ($1, $2, 'Cross-org leak attempt')`,
            [ids.org1DraftEventId, ids.org2Id],
          );
        },
        executor,
      ),
    ).rejects.toThrow(/foreign key/i);

    // UPDATE/DELETE rejected for authenticated/oak_app_runtime via REVOKE
    await expect(
      withRlsContext(
        { kind: "authenticated", userId: ids.org1OwnerId },
        async (tx) => {
          await tx.query("UPDATE public.audit_logs SET action = 'TAMPERED' WHERE id = $1", [
            ids.auditOrg1Id,
          ]);
        },
        executor,
      ),
    ).rejects.toThrow(/permission denied/i);

    await expect(
      withRlsContext(
        { kind: "authenticated", userId: ids.athleteAId },
        async (tx) => {
          await tx.query("DELETE FROM public.consent_records WHERE id = $1", [ids.consentAId]);
        },
        executor,
      ),
    ).rejects.toThrow(/permission denied/i);

    // Even privileged bypass tx is stopped by append-only immutability trigger
    await expect(
      withSystemBypassTx(
        {
          scope: "ADMIN_SUPPORT",
          correlationId: "99000000-0000-4000-8000-000000000004",
          reason: "Verify trigger defense in depth on audit_logs",
        },
        async (tx) => {
          await tx.query("DELETE FROM public.audit_logs WHERE id = $1", [ids.auditOrg1Id]);
        },
        executor,
      ),
    ).rejects.toThrow(/immutable/i);
  });

  it("rejects DNI/document capture (blocked_by_D1_09), clinical columns, oversold capacity and D0 violations", async () => {
    const executor = await createMigratedTestDb();
    const ids = await seedRlsScenario(executor);

    // 1. blocked_by_D1_09 on athlete_profiles
    await expect(
      withRlsContext(
        { kind: "authenticated", userId: ids.athleteAId },
        async (tx) => {
          await tx.query(
            `UPDATE public.athlete_profiles
             SET document_type = 'DNI', document_number = '00000000T'
             WHERE user_id = $1`,
            [ids.athleteAId],
          );
        },
        executor,
      ),
    ).rejects.toThrow(/athlete_profiles_blocked_by_d1_09_check/i);

    // 2. blocked_by_D1_09 on registration_participants
    await expect(
      withSystemBypassTx(
        {
          scope: "MIGRATION_OR_SEED",
          correlationId: "99000000-0000-4000-8000-000000000005",
          reason: "Negative test for registration_participants blocked_by_D1_09",
        },
        async (tx) => {
          await tx.query(
            `UPDATE public.registration_participants
             SET document_number = '00000000T'
             WHERE registration_id = $1`,
            [ids.regAthleteAId],
          );
        },
        executor,
      ),
    ).rejects.toThrow(/registration_participants_blocked_by_d1_09_check/i);

    // 3. Zero clinical/health/biometric columns exist in schema
    const clinicalColRes = await executor.query<{ column_name: string }>(
      `SELECT column_name
       FROM information_schema.columns
       WHERE table_schema = 'public'
         AND column_name ~* '(allerg|blood|medic|clinic|health|heart|vo2|biometric|injur|lesion)'`,
    );
    expect(clinicalColRes.rows).toHaveLength(0);

    // 4. reserved_count > capacity_limit rejected
    await expect(
      withSystemBypassTx(
        {
          scope: "SYSTEM_COMPENSATION",
          correlationId: "99000000-0000-4000-8000-000000000006",
          reason: "Negative test for capacity_guard_check",
        },
        async (tx) => {
          await tx.query(
            `UPDATE public.event_modalities
             SET reserved_count = capacity_limit + 1
             WHERE id = $1`,
            [ids.org1ModalityId],
          );
        },
        executor,
      ),
    ).rejects.toThrow(/event_modalities_capacity_guard_check/i);

    // 5. D0 violations: non-Madrid municipality, SVG upload, invalid membership state
    await expect(
      withRlsContext(
        { kind: "authenticated", userId: ids.org1OwnerId },
        async (tx) => {
          await tx.query(
            `INSERT INTO public.events
               (organization_id, slug, title, discipline, status, municipality, location_name, starts_at_utc, registration_closes_at_utc, public_contact_email)
             VALUES ($1, 'fuera-de-madrid', 'Trail Segovia', 'trail', 'DRAFT', 'Segovia', 'Sierra', '2027-08-10T08:00:00Z', '2027-08-08T08:00:00Z', 'bad@test.oak.invalid')`,
            [ids.org1Id],
          );
        },
        executor,
      ),
    ).rejects.toThrow(/events_municipality_check/i);

    await expect(
      withRlsContext(
        { kind: "authenticated", userId: ids.org1OwnerId },
        async (tx) => {
          await tx.query(
            `INSERT INTO public.event_media
               (event_id, storage_path, mime_type, size_bytes, width_px, height_px, exif_stripped, is_decorative, alt_text, rights_owner)
             VALUES ($1, 'events/bad.svg', 'image/svg+xml', 500, 100, 100, true, false, 'SVG prohibido', 'Club Sierra Test')`,
            [ids.org1DraftEventId],
          );
        },
        executor,
      ),
    ).rejects.toThrow(/event_media_mime_type_check/i);

    await expect(
      withSystemBypassTx(
        {
          scope: "MIGRATION_OR_SEED",
          correlationId: "99000000-0000-4000-8000-000000000007",
          reason: "Verify OrganizationMembership residual email rejection on ACTIVE",
        },
        async (tx) => {
          await tx.query(
            `INSERT INTO public.organization_memberships
               (organization_id, user_id, org_role, status, invited_email, accepted_at_utc)
             VALUES ($1, $2, 'ORG_VIEWER', 'ACTIVE', 'residual@test.oak.invalid', '2026-12-10T10:00:00Z')`,
            [ids.org1Id, ids.athleteBId],
          );
        },
        executor,
      ),
    ).rejects.toThrow(/organization_memberships_state_invariants_check/i);
  });

  it("enforces SEC-CTRL-04: allows FAILED + late SUCCEEDED with same payment_intent while rejecting double active/SUCCEEDED", async () => {
    const executor = await createMigratedTestDb();
    const ids = await seedRlsScenario(executor);

    const lateRegId = "61000000-0000-4000-8000-000000000099";
    const failedPaymentId = "71000000-0000-4000-8000-000000000098";
    const reconciledPaymentId = "71000000-0000-4000-8000-000000000099";
    const sharedIntentId = "pi_late_settlement_shared_001";

    await withSystemBypassTx(
      {
        scope: "SYSTEM_WEBHOOK",
        correlationId: "99000000-0000-4000-8000-000000000008",
        reason: "SEC-CTRL-04 Rama A late settlement verification",
      },
      async (tx) => {
        await tx.query(
          `INSERT INTO public.registrations
             (id, registration_code, user_id, event_id, event_modality_id, price_tier_id, status, unit_amount_cents, fee_cents, total_cents)
           VALUES ($1, 'OAK-TEST-0099', $2, $3, $4, $5, 'DRAFT', 2000, 150, 2150)`,
          [lateRegId, ids.athleteBId, ids.org1PublishedEventId, ids.org1ModalityId, ids.org1TierId],
        );

        // Attempt 1 expires and becomes FAILED while preserving provider_payment_intent_id
        await tx.query(
          `INSERT INTO public.payments
             (id, registration_id, status, amount_cents, idempotency_key, provider_checkout_session_id, provider_payment_intent_id)
           VALUES ($1, $2, 'FAILED', 2150, 'reg:late:attempt:1', 'cs_late_1', $3)`,
          [failedPaymentId, lateRegId, sharedIntentId],
        );

        // Rama A inserts NEW SUCCEEDED payment referencing reconciled_from_payment_id with SAME payment_intent -> ALLOWED
        await tx.query(
          `INSERT INTO public.payments
             (id, registration_id, reconciled_from_payment_id, status, amount_cents, idempotency_key, provider_checkout_session_id, provider_payment_intent_id, succeeded_at_utc)
           VALUES ($1, $2, $3, 'SUCCEEDED', 2150, 'reg:late:late_settlement:evt_1', 'cs_late_1', $4, '2026-12-10T10:20:00Z')`,
          [reconciledPaymentId, lateRegId, failedPaymentId, sharedIntentId],
        );
      },
      executor,
    );

    // Mutating the terminal FAILED attempt is rejected
    await expect(
      withSystemBypassTx(
        {
          scope: "SYSTEM_WEBHOOK",
          correlationId: "99000000-0000-4000-8000-000000000009",
          reason: "Ensure terminal FAILED row cannot be mutated",
        },
        async (tx) => {
          await tx.query(
            "UPDATE public.payments SET status = 'SUCCEEDED', succeeded_at_utc = NOW() WHERE id = $1",
            [failedPaymentId],
          );
        },
        executor,
      ),
    ).rejects.toThrow(/terminal FAILED state/i);

    // Inserting a second SUCCEEDED payment with the same payment_intent on a different registration is rejected
    const anotherRegId = "61000000-0000-4000-8000-000000000100";
    await withSystemBypassTx(
      {
        scope: "MIGRATION_OR_SEED",
        correlationId: "99000000-0000-4000-8000-000000000010",
        reason: "Create second registration for duplicate payment_intent test",
      },
      async (tx) => {
        await tx.query(
          `INSERT INTO public.registrations
             (id, registration_code, user_id, event_id, event_modality_id, price_tier_id, status, unit_amount_cents, fee_cents, total_cents)
           VALUES ($1, 'OAK-TEST-0100', $2, $3, $4, $5, 'DRAFT', 1500, 100, 1600)`,
          [
            anotherRegId,
            ids.athleteBId,
            ids.org2ClosedEventId,
            ids.org2ClosedModalityId,
            ids.org2ClosedTierId,
          ],
        );
      },
      executor,
    );

    await expect(
      withSystemBypassTx(
        {
          scope: "SYSTEM_WEBHOOK",
          correlationId: "99000000-0000-4000-8000-000000000011",
          reason: "Duplicate SUCCEEDED payment_intent must be rejected by partial unique index",
        },
        async (tx) => {
          await tx.query(
            `INSERT INTO public.payments
               (id, registration_id, status, amount_cents, idempotency_key, provider_payment_intent_id, succeeded_at_utc)
             VALUES ('71000000-0000-4000-8000-000000000100', $1, 'SUCCEEDED', 1600, 'reg:dup:attempt:1', $2, '2026-12-10T10:25:00Z')`,
            [anotherRegId, sharedIntentId],
          );
        },
        executor,
      ),
    ).rejects.toThrow(/duplicate key|payments_payment_intent_active_uidx/i);

    // Inserting a second active payment for the same registration is rejected by payments_active_registration_uidx
    await expect(
      withSystemBypassTx(
        {
          scope: "SYSTEM_WEBHOOK",
          correlationId: "99000000-0000-4000-8000-000000000012",
          reason: "Double active payment for same registration must be rejected",
        },
        async (tx) => {
          await tx.query(
            `INSERT INTO public.payments
               (id, registration_id, status, amount_cents, idempotency_key, provider_payment_intent_id, succeeded_at_utc)
             VALUES ('71000000-0000-4000-8000-000000000101', $1, 'SUCCEEDED', 2150, 'reg:late:attempt:2', 'pi_distinct_002', '2026-12-10T10:30:00Z')`,
            [lateRegId],
          );
        },
        executor,
      ),
    ).rejects.toThrow(/duplicate key|payments_active_registration_uidx/i);

    const verification = await verifySchemaBaseline(executor);
    expect(verification.forceRlsTableCount).toBe(17);
  });

  it("enforces P3-003 published_at_utc trigger/constraint and hides DRAFT -> CANCELLED and PUBLISHED -> DRAFT -> CANCELLED", async () => {
    const executor = await createMigratedTestDb();
    const ids = await seedRlsScenario(executor);

    const draftCancelId = "31000000-0000-4000-8000-000000000090";
    const pubDraftCancelId = "31000000-0000-4000-8000-000000000091";

    await withRlsContext(
      { kind: "authenticated", userId: ids.org1OwnerId },
      async (tx) => {
        // Attempted published_at_utc on DRAFT is cleared to NULL by trigger.
        await tx.query(
          `INSERT INTO public.events
             (id, organization_id, slug, title, discipline, status, municipality, location_name, starts_at_utc, registration_closes_at_utc, public_contact_email, published_at_utc)
           VALUES
             ($1, $3, 'draft-cancel-directo', 'Draft Cancelado Directo', 'trail', 'DRAFT', 'Cercedilla', 'Dehesas', '2027-09-10T08:00:00Z', '2027-09-08T20:00:00Z', 'dc1@test.oak.invalid', '2026-12-01T00:00:00Z'),
             ($2, $3, 'pub-draft-cancelado', 'Publicado Vuelto Borrador', 'trail', 'PUBLISHED', 'Cercedilla', 'Dehesas', '2027-09-15T08:00:00Z', '2027-09-13T20:00:00Z', 'dc2@test.oak.invalid', '2026-12-02T00:00:00Z')`,
          [draftCancelId, pubDraftCancelId, ids.org1Id],
        );

        // DRAFT -> CANCELLED keeps published_at_utc NULL even if caller tries to forge it.
        await tx.query(
          `UPDATE public.events
              SET status = 'CANCELLED', published_at_utc = '2026-12-05T00:00:00Z'
            WHERE id = $1`,
          [draftCancelId],
        );

        // PUBLISHED -> DRAFT clears published_at_utc to NULL; subsequent CANCELLED keeps it NULL.
        await tx.query(`UPDATE public.events SET status = 'DRAFT' WHERE id = $1`, [
          pubDraftCancelId,
        ]);
        await tx.query(`UPDATE public.events SET status = 'CANCELLED' WHERE id = $1`, [
          pubDraftCancelId,
        ]);

        const rows = await tx.query<{ id: string; published_at_utc: Date | null }>(
          `SELECT id, published_at_utc
             FROM public.events
            WHERE id = ANY($1::uuid[])
            ORDER BY id`,
          [[draftCancelId, pubDraftCancelId]],
        );
        expect(rows.rows).toEqual([
          { id: draftCancelId, published_at_utc: null },
          { id: pubDraftCancelId, published_at_utc: null },
        ]);
      },
      executor,
    );

    // Neither DRAFT -> CANCELLED nor PUBLISHED -> DRAFT -> CANCELLED is visible to anon or athleteB.
    for (const actor of [
      { kind: "anonymous" as const },
      { kind: "authenticated" as const, userId: ids.athleteBId },
    ]) {
      await withRlsContext(
        actor,
        async (tx) => {
          const res = await tx.query(`SELECT id FROM public.events WHERE id = ANY($1::uuid[])`, [
            [draftCancelId, pubDraftCancelId],
          ]);
          expect(res.rows).toHaveLength(0);
        },
        executor,
      );
    }
  });

  it("verifies P5-011 auxiliary briefing_batches FORCE RLS, zero policies, and additive communication_logs columns", async () => {
    const executor = await createMigratedTestDb();

    const rlsRes = await executor.query<{ relrowsecurity: boolean; relforcerowsecurity: boolean }>(
      `SELECT c.relrowsecurity, c.relforcerowsecurity
         FROM pg_class c
         JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public' AND c.relname = 'briefing_batches'`,
    );
    expect(rlsRes.rows).toEqual([{ relrowsecurity: true, relforcerowsecurity: true }]);

    const policyRes = await executor.query<{ count: string }>(
      `SELECT count(*)::text AS count
         FROM pg_policies
        WHERE schemaname = 'public' AND tablename = 'briefing_batches'`,
    );
    expect(Number(policyRes.rows[0]?.count ?? -1)).toBe(0);

    const colRes = await executor.query<{ column_name: string; is_nullable: string }>(
      `SELECT column_name, is_nullable
         FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'communication_logs'
          AND column_name = ANY($1::text[])
        ORDER BY column_name`,
      [["batch_id", "subject_code"]],
    );
    expect(colRes.rows).toEqual([
      { column_name: "batch_id", is_nullable: "YES" },
      { column_name: "subject_code", is_nullable: "YES" },
    ]);

    const idxRes = await executor.query<{ indexname: string }>(
      `SELECT indexname
         FROM pg_indexes
        WHERE schemaname = 'public'
          AND tablename = 'communication_logs'
          AND indexname = 'communication_logs_briefing_batch_idx'`,
    );
    expect(idxRes.rows).toHaveLength(1);
  });
});
