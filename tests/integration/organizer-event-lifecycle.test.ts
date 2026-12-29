import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { seedDeterministicDataset } from "../../scripts/db/seed";
import { listMigrationFiles } from "../../scripts/db/with-ephemeral-pg";
import { FORBIDDEN_AUDIT_METADATA_KEYS } from "@/modules/audit-observability";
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
  executeCancelEventRoute,
  executeCloseEventRegistrationsRoute,
  executePublishEventRoute,
  executeUnpublishEventRoute,
} from "@/modules/organizer-ops";
import { EventLifecycleTransitionResponseSchema } from "@/shared/contracts/organizer-ops";
import {
  createPgliteDbExecutor,
  withRlsContext,
  type DbExecutor,
} from "@/shared/infrastructure/db";
import { withSystemBypassTx } from "@/shared/infrastructure/db/admin-client";

const VALID_TEST_SEED_ENV = {
  APP_ENV: "test",
  DATABASE_URL: "postgresql://oak_app@127.0.0.1:5432/oak_test",
  NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321",
  NEXT_PUBLIC_SUPABASE_ANON_KEY: "synthetic-anon-key-test",
  OAK_ALLOW_DEMO_SEED: "true",
} as const;

const APP_URL = "http://localhost:3000";
const REFERENCE_NOW = new Date("2026-12-29T10:00:00.000Z");

const IDS = {
  org1: "10000000-0000-4000-8000-000000000001",
  org2: "10000000-0000-4000-8000-000000000002",
  suspendedOrg: "15040000-0000-4000-8000-000000000099",
  athleteA: "20000000-0000-4000-8000-000000000001",
  athleteB: "20000000-0000-4000-8000-000000000002",
  org1Owner: "20000000-0000-4000-8000-000000000003",
  org2Owner: "20000000-0000-4000-8000-000000000004",
  org1Invited: "20000000-0000-4000-8000-000000000005",
  org1Revoked: "20000000-0000-4000-8000-000000000006",
  org2Viewer: "20000000-0000-4000-8000-000000000007",
  adminMfa: "20000000-0000-4000-8000-000000000008",
  org1Manager: "20000000-0000-4000-8000-000000000504",
  suspendedOwner: "20000000-0000-4000-8000-000000000505",
  org1ViewerUser: "20000000-0000-4000-8000-000000000506",
  org1CancelledEvent: "40000000-0000-4000-8000-000000000005",
  org1CompletedEvent: "40000000-0000-4000-8000-000000000006",
  org2DraftEvent: "40000000-0000-4000-8000-000000000010",
  missingEvent: "49999999-9999-4999-8999-999999999998",
  incompleteDraft: "45040000-0000-4000-8000-000000000001",
  readyDraft: "45040000-0000-4000-8000-000000000002",
  draftToCancel: "45040000-0000-4000-8000-000000000003",
  pubNonActiveRegs: "45040000-0000-4000-8000-000000000004",
  pubPendingZeroReserved: "45040000-0000-4000-8000-000000000005",
  pubConfirmed: "45040000-0000-4000-8000-000000000006",
  pubReservedOnly: "45040000-0000-4000-8000-000000000007",
  pubToCloseAndCancel: "45040000-0000-4000-8000-000000000008",
  pubWithRegsToCancel: "45040000-0000-4000-8000-000000000009",
  suspendedOrgEvent: "45040000-0000-4000-8000-000000000010",
  org1ViewerTestEvent: "45040000-0000-4000-8000-000000000011",
  modIncomplete: "55040000-0000-4000-8000-000000000001",
  tierIncompleteExpired: "65040000-0000-4000-8000-000000000001",
  modReady: "55040000-0000-4000-8000-000000000002",
  tierReady: "65040000-0000-4000-8000-000000000002",
  modNonActive: "55040000-0000-4000-8000-000000000004",
  tierNonActive: "65040000-0000-4000-8000-000000000004",
  modPendingZero: "55040000-0000-4000-8000-000000000005",
  tierPendingZero: "65040000-0000-4000-8000-000000000005",
  modConfirmed: "55040000-0000-4000-8000-000000000006",
  tierConfirmed: "65040000-0000-4000-8000-000000000006",
  modReservedOnly: "55040000-0000-4000-8000-000000000007",
  modCancelWithRegs: "55040000-0000-4000-8000-000000000009",
  tierCancelWithRegs: "65040000-0000-4000-8000-000000000009",
  regConfirmedCancel: "75040000-0000-4000-8000-000000000001",
  regPendingCancel: "75040000-0000-4000-8000-000000000002",
  commLogCancel: "85040000-0000-4000-8000-000000000001",
} as const;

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

function emptyPost(reqPath: string, origin = APP_URL): Request {
  return new Request(`${APP_URL}${reqPath}`, {
    method: "POST",
    headers: {
      Origin: origin,
      Host: "localhost:3000",
      "x-correlation-id": "d5040000-0000-4000-8000-000000000001",
    },
  });
}

function jsonPost(reqPath: string, body: unknown, headers?: Record<string, string>): Request {
  return new Request(`${APP_URL}${reqPath}`, {
    method: "POST",
    headers: {
      Origin: APP_URL,
      Host: "localhost:3000",
      "Content-Type": "application/json",
      "x-correlation-id": "d5040000-0000-4000-8000-000000000002",
      ...headers,
    },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

function overridesFor(
  actor: AuthenticatedActorContext | ReturnType<typeof createAnonymousActorContext>,
  rateLimiter = createInMemoryRateLimiter(),
) {
  const executor = sharedExecutor!;
  const repo = createPgOrganizerEventsRepository(executor);
  return {
    actor,
    organizationRepository: createPgOrganizationRepository(executor),
    organizerEventsRepository: repo,
    organizerEventLifecycleRepository: repo,
    rateLimiter,
    appUrl: APP_URL,
    appEnv: "test",
    nowUtc: REFERENCE_NOW,
  };
}

async function readEventAsSystem(eventId: string) {
  return withSystemBypassTx(
    {
      scope: "MIGRATION_OR_SEED",
      correlationId: "d5040000-0000-4000-8000-000000000090",
      reason: "Inspect event state after P5-004 lifecycle test.",
    },
    async (tx) => {
      const res = await tx.query<{
        readonly status: string;
        readonly published_at_utc: Date | string | null;
      }>(`SELECT status, published_at_utc FROM public.events WHERE id = $1::uuid`, [eventId]);
      return res.rows[0] ?? null;
    },
    sharedExecutor!,
  );
}

async function readAuditRowsAsSystem(eventId: string) {
  return withSystemBypassTx(
    {
      scope: "MIGRATION_OR_SEED",
      correlationId: "d5040000-0000-4000-8000-000000000091",
      reason: "Inspect audit_logs rows after P5-004 lifecycle test.",
    },
    async (tx) => {
      const res = await tx.query<{
        readonly id: string;
        readonly action: string;
        readonly actor_id: string;
        readonly actor_role: string;
        readonly organization_id: string;
        readonly resource_type: string;
        readonly resource_id: string;
        readonly reason: string | null;
        readonly metadata_safe: Record<string, unknown>;
      }>(
        `SELECT id, action, actor_id, actor_role, organization_id, resource_type, resource_id, reason, metadata_safe
           FROM public.audit_logs
          WHERE resource_id = $1::uuid
          ORDER BY created_at_utc ASC, id ASC`,
        [eventId],
      );
      return res.rows;
    },
    sharedExecutor!,
  );
}

async function canAnonReadEvent(eventId: string): Promise<boolean> {
  return withRlsContext(
    { kind: "anonymous" },
    async (tx) => {
      const res = await tx.query<{ readonly id: string }>(
        `SELECT id FROM public.events WHERE id = $1::uuid`,
        [eventId],
      );
      return res.rows.length === 1;
    },
    sharedExecutor!,
  );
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
      correlationId: "d5040000-0000-4000-8000-000000000099",
      reason: "Seed synthetic fixtures for P5-004 event lifecycle integration tests.",
    },
    async (tx) => {
      await tx.query(
        `INSERT INTO public.organizations
           (id, slug, display_name, region, municipality, public_contact_email, status)
         VALUES
           ($1::uuid, 'club-suspendido-p504', 'Club Suspendido P504', 'Comunidad de Madrid', 'Madrid', 'suspendido@oak-demo.invalid', 'SUSPENDED')`,
        [IDS.suspendedOrg],
      );

      await tx.query(
        `INSERT INTO public.users (id, email, platform_role, email_verified_at_utc, mfa_enabled)
         VALUES
           ($1::uuid, 'org1.manager.p504@oak-demo.invalid', 'ATHLETE', $4::timestamptz, false),
           ($2::uuid, 'suspended.owner.p504@oak-demo.invalid', 'ATHLETE', $4::timestamptz, false),
           ($3::uuid, 'org1.viewer.p504@oak-demo.invalid', 'ATHLETE', $4::timestamptz, false)`,
        [IDS.org1Manager, IDS.suspendedOwner, IDS.org1ViewerUser, REFERENCE_NOW.toISOString()],
      );

      await tx.query(
        `INSERT INTO public.organization_memberships
           (id, organization_id, user_id, org_role, status, accepted_at_utc)
         VALUES
           ('35040000-0000-4000-8000-000000000001'::uuid, $1::uuid, $4::uuid, 'ORG_MANAGER', 'ACTIVE', $7::timestamptz),
           ('35040000-0000-4000-8000-000000000002'::uuid, $2::uuid, $5::uuid, 'ORG_OWNER', 'ACTIVE', $7::timestamptz),
           ('35040000-0000-4000-8000-000000000003'::uuid, $3::uuid, $6::uuid, 'ORG_VIEWER', 'ACTIVE', $7::timestamptz)`,
        [
          IDS.org1,
          IDS.suspendedOrg,
          IDS.org1,
          IDS.org1Manager,
          IDS.suspendedOwner,
          IDS.org1ViewerUser,
          REFERENCE_NOW.toISOString(),
        ],
      );

      const insertEvent = async (
        id: string,
        orgId: string,
        slug: string,
        status: string,
        opts?: {
          publishedAt?: string | null;
          closesAt?: string;
          startsAt?: string;
          regulation?: string;
          cancellation?: string;
        },
      ) => {
        await tx.query(
          `INSERT INTO public.events (
             id, organization_id, slug, title, discipline, status, published_at_utc,
             region, municipality, location_name, starts_at_utc, registration_closes_at_utc,
             timezone, regulation_summary, cancellation_policy_summary, public_contact_email
           ) VALUES (
             $1::uuid, $2::uuid, $3, $4, 'trail', $5, $6::timestamptz,
             'Comunidad de Madrid', 'Navacerrada', 'La Barranca', $7::timestamptz, $8::timestamptz,
             'Europe/Madrid', $9, $10, 'contacto-p504@oak-demo.invalid'
           )`,
          [
            id,
            orgId,
            slug,
            `Evento ${slug}`,
            status,
            opts?.publishedAt ?? null,
            opts?.startsAt ?? "2027-07-01T08:00:00Z",
            opts?.closesAt ?? "2027-06-28T21:59:59Z",
            opts?.regulation ?? "Reglamento sintético P5-004.",
            opts?.cancellation ?? "Política de cancelación sintética P5-004.",
          ],
        );
      };

      await insertEvent(IDS.incompleteDraft, IDS.org1, "draft-incompleto-p504", "DRAFT", {
        closesAt: "2026-12-20T00:00:00Z",
        regulation: "",
        cancellation: "",
      });
      await insertEvent(IDS.readyDraft, IDS.org1, "draft-listo-p504", "DRAFT");
      await insertEvent(IDS.draftToCancel, IDS.org1, "draft-cancelar-p504", "DRAFT");
      await insertEvent(IDS.pubNonActiveRegs, IDS.org1, "pub-no-activas-p504", "PUBLISHED", {
        publishedAt: "2026-12-20T00:00:00Z",
      });
      await insertEvent(
        IDS.pubPendingZeroReserved,
        IDS.org1,
        "pub-pending-cero-p504",
        "PUBLISHED",
        {
          publishedAt: "2026-12-20T00:00:00Z",
        },
      );
      await insertEvent(IDS.pubConfirmed, IDS.org1, "pub-confirmed-p504", "PUBLISHED", {
        publishedAt: "2026-12-20T00:00:00Z",
      });
      await insertEvent(IDS.pubReservedOnly, IDS.org1, "pub-reserved-only-p504", "PUBLISHED", {
        publishedAt: "2026-12-20T00:00:00Z",
      });
      await insertEvent(IDS.pubToCloseAndCancel, IDS.org1, "pub-close-cancel-p504", "PUBLISHED", {
        publishedAt: "2026-12-20T00:00:00Z",
      });
      await insertEvent(IDS.pubWithRegsToCancel, IDS.org1, "pub-regs-cancel-p504", "PUBLISHED", {
        publishedAt: "2026-12-20T00:00:00Z",
      });
      await insertEvent(
        IDS.suspendedOrgEvent,
        IDS.suspendedOrg,
        "suspendido-evento-p504",
        "PUBLISHED",
        {
          publishedAt: "2026-12-20T00:00:00Z",
        },
      );
      await insertEvent(IDS.org1ViewerTestEvent, IDS.org1, "viewer-test-p504", "PUBLISHED", {
        publishedAt: "2026-12-20T00:00:00Z",
      });

      const insertModAndTier = async (
        modId: string,
        eventId: string,
        tierId: string | null,
        reservedCount = 0,
        tierValidFrom = "2026-12-01T00:00:00Z",
        tierValidUntil = "2027-06-28T21:59:59Z",
      ) => {
        await tx.query(
          `INSERT INTO public.event_modalities (
             id, event_id, name, distance_meters, elevation_gain_meters, level,
             time_limit_minutes, capacity_limit, reserved_count
           ) VALUES (
             $1::uuid, $2::uuid, 'Trail 15K', 15000, 600, 'MEDIO', 180, 100, $3
           )`,
          [modId, eventId, reservedCount],
        );
        if (tierId) {
          await tx.query(
            `INSERT INTO public.price_tiers (
               id, event_modality_id, label, amount_cents, management_fee_cents, total_cents,
               currency, valid_from_utc, valid_until_utc, max_quantity
             ) VALUES (
               $1::uuid, $2::uuid, 'General', 2500, 150, 2650,
               'EUR', $3::timestamptz, $4::timestamptz, 100
             )`,
            [tierId, modId, tierValidFrom, tierValidUntil],
          );
        }
      };

      await insertModAndTier(
        IDS.modIncomplete,
        IDS.incompleteDraft,
        IDS.tierIncompleteExpired,
        0,
        "2026-10-01T00:00:00Z",
        "2026-11-01T00:00:00Z",
      );
      await insertModAndTier(IDS.modReady, IDS.readyDraft, IDS.tierReady);
      await insertModAndTier(IDS.modNonActive, IDS.pubNonActiveRegs, IDS.tierNonActive, 0);
      await insertModAndTier(
        IDS.modPendingZero,
        IDS.pubPendingZeroReserved,
        IDS.tierPendingZero,
        0,
      );
      await insertModAndTier(IDS.modConfirmed, IDS.pubConfirmed, IDS.tierConfirmed, 1);
      await insertModAndTier(IDS.modReservedOnly, IDS.pubReservedOnly, null, 1);
      await insertModAndTier(
        IDS.modCancelWithRegs,
        IDS.pubWithRegsToCancel,
        IDS.tierCancelWithRegs,
        2,
      );

      await tx.query(
        `INSERT INTO public.registrations (
           id, registration_code, user_id, event_id, event_modality_id, price_tier_id,
           status, unit_amount_cents, fee_cents, total_cents, currency, draft_expires_at_utc
         ) VALUES
           ('75040000-0000-4000-8000-000000000011'::uuid, 'OAK-P504-0011', $1::uuid, $2::uuid, $3::uuid, $4::uuid, 'DRAFT', 2500, 150, 2650, 'EUR', '2027-01-01T00:00:00Z'),
           ('75040000-0000-4000-8000-000000000012'::uuid, 'OAK-P504-0012', $5::uuid, $2::uuid, $3::uuid, $4::uuid, 'CANCELLED', 2500, 150, 2650, 'EUR', NULL),
           ('75040000-0000-4000-8000-000000000013'::uuid, 'OAK-P504-0013', $1::uuid, $2::uuid, $3::uuid, $4::uuid, 'REFUNDED', 2500, 150, 2650, 'EUR', NULL)`,
        [IDS.athleteA, IDS.pubNonActiveRegs, IDS.modNonActive, IDS.tierNonActive, IDS.athleteB],
      );

      await tx.query(
        `INSERT INTO public.registrations (
           id, registration_code, user_id, event_id, event_modality_id, price_tier_id,
           status, unit_amount_cents, fee_cents, total_cents, currency, reserved_until_utc
         ) VALUES
           ('75040000-0000-4000-8000-000000000021'::uuid, 'OAK-P504-0021', $1::uuid, $2::uuid, $3::uuid, $4::uuid, 'PENDING_PAYMENT', 2500, 150, 2650, 'EUR', '2027-01-01T00:00:00Z')`,
        [IDS.athleteA, IDS.pubPendingZeroReserved, IDS.modPendingZero, IDS.tierPendingZero],
      );

      await tx.query(
        `INSERT INTO public.registrations (
           id, registration_code, user_id, event_id, event_modality_id, price_tier_id,
           status, unit_amount_cents, fee_cents, total_cents, currency, confirmed_at_utc
         ) VALUES
           ('75040000-0000-4000-8000-000000000031'::uuid, 'OAK-P504-0031', $1::uuid, $2::uuid, $3::uuid, $4::uuid, 'CONFIRMED', 2500, 150, 2650, 'EUR', '2026-12-25T10:00:00Z')`,
        [IDS.athleteA, IDS.pubConfirmed, IDS.modConfirmed, IDS.tierConfirmed],
      );

      await tx.query(
        `INSERT INTO public.registrations (
           id, registration_code, user_id, event_id, event_modality_id, price_tier_id,
           status, unit_amount_cents, fee_cents, total_cents, currency, reserved_until_utc, confirmed_at_utc
         ) VALUES
           ($1::uuid, 'OAK-P504-0001', $3::uuid, $5::uuid, $6::uuid, $7::uuid, 'CONFIRMED', 2500, 150, 2650, 'EUR', NULL, '2026-12-25T10:00:00Z'),
           ($2::uuid, 'OAK-P504-0002', $4::uuid, $5::uuid, $6::uuid, $7::uuid, 'PENDING_PAYMENT', 2500, 150, 2650, 'EUR', '2027-01-01T00:00:00Z', NULL)`,
        [
          IDS.regConfirmedCancel,
          IDS.regPendingCancel,
          IDS.athleteA,
          IDS.athleteB,
          IDS.pubWithRegsToCancel,
          IDS.modCancelWithRegs,
          IDS.tierCancelWithRegs,
        ],
      );

      await tx.query(
        `INSERT INTO public.communication_logs (
           id, idempotency_key, registration_id, event_id, recipient_user_id,
           communication_type, provider, status, template_version
         ) VALUES (
           $1::uuid, 'comm-p504-cancel-001', $2::uuid, $3::uuid, $4::uuid,
           'REGISTRATION_CONFIRMATION', 'resend_sandbox', 'SENT', 'v1'
         )`,
        [IDS.commLogCancel, IDS.regConfirmedCancel, IDS.pubWithRegsToCancel, IDS.athleteA],
      );
    },
    executor,
  );

  sharedExecutor = executor;
});

afterAll(async () => {
  if (sharedExecutor) {
    await sharedExecutor.close();
  }
});

beforeEach(() => {
  resetAuthRateLimiterForTests();
});
describe("P5-004 organizer event lifecycle integration (PGlite + FORCE RLS)", () => {
  it("blocks publishing incomplete draft with 422 missingChecklistItems[] and no audit row", async () => {
    const owner = actorFor(IDS.org1Owner, [{ organizationId: IDS.org1, orgRole: "ORG_OWNER" }]);
    const res = await executePublishEventRoute(
      emptyPost(`/api/v1/pro/events/${IDS.incompleteDraft}/publish`),
      IDS.incompleteDraft,
      overridesFor(owner),
    );
    expect(res.status).toBe(422);
    expect(res.body).toMatchObject({
      code: "EVENT_PUBLISH_CHECKLIST_INCOMPLETE",
      httpStatus: 422,
      messageKey: "oak.errors.organizer.publishChecklistIncomplete",
    });
    const keys = (
      res.body as { missingChecklistItems: { itemKey: string }[] }
    ).missingChecklistItems.map((item) => item.itemKey);
    expect(keys).toEqual([
      "registration_window",
      "regulation_summary",
      "cancellation_policy_summary",
      "price_tiers_required",
    ]);

    expect((await readEventAsSystem(IDS.incompleteDraft))?.status).toBe("DRAFT");
    expect(await canAnonReadEvent(IDS.incompleteDraft)).toBe(false);
    expect(await readAuditRowsAsSystem(IDS.incompleteDraft)).toHaveLength(0);
  });

  it("publishes complete draft with ORG_MANAGER, writes EVENT_PUBLISHED audit, makes it public, and rejects invalid re-publish", async () => {
    const manager = actorFor(IDS.org1Manager, [
      { organizationId: IDS.org1, orgRole: "ORG_MANAGER" },
    ]);
    expect(await canAnonReadEvent(IDS.readyDraft)).toBe(false);

    const res = await executePublishEventRoute(
      emptyPost(`/api/v1/pro/events/${IDS.readyDraft}/publish`),
      IDS.readyDraft,
      overridesFor(manager),
    );
    expect(res.status).toBe(200);
    expect(res.headers["Cache-Control"]).toBe("no-store");
    expect(res.headers.Vary).toBe("Cookie");
    const parsed = EventLifecycleTransitionResponseSchema.parse(res.body);
    expect(parsed).toMatchObject({
      eventId: IDS.readyDraft,
      previousStatus: "DRAFT",
      status: "PUBLISHED",
      transitionedAtUtc: REFERENCE_NOW.toISOString(),
    });

    const eventRow = await readEventAsSystem(IDS.readyDraft);
    expect(eventRow?.status).toBe("PUBLISHED");
    expect(eventRow?.published_at_utc).not.toBeNull();
    expect(await canAnonReadEvent(IDS.readyDraft)).toBe(true);

    const audits = await readAuditRowsAsSystem(IDS.readyDraft);
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({
      id: parsed.auditLogId,
      action: "EVENT_PUBLISHED",
      actor_id: IDS.org1Manager,
      actor_role: "ORG_MANAGER",
      organization_id: IDS.org1,
      resource_type: "Event",
      resource_id: IDS.readyDraft,
      reason: null,
      metadata_safe: { from_status: "DRAFT", to_status: "PUBLISHED" },
    });

    const duplicatePub = await executePublishEventRoute(
      emptyPost(`/api/v1/pro/events/${IDS.readyDraft}/publish`),
      IDS.readyDraft,
      overridesFor(manager),
    );
    expect(duplicatePub.status).toBe(409);
    expect((duplicatePub.body as { code: string }).code).toBe("EVENT_INVALID_STATE_TRANSITION");
  });

  it("enforces unpublish double guard and keeps PUBLISHED -> DRAFT -> CANCELLED hidden from anon", async () => {
    const owner = actorFor(IDS.org1Owner, [{ organizationId: IDS.org1, orgRole: "ORG_OWNER" }]);

    const blockedPending = await executeUnpublishEventRoute(
      emptyPost(`/api/v1/pro/events/${IDS.pubPendingZeroReserved}/unpublish`),
      IDS.pubPendingZeroReserved,
      overridesFor(owner),
    );
    expect(blockedPending.status).toBe(409);
    expect((blockedPending.body as { code: string }).code).toBe(
      "EVENT_UNPUBLISH_HAS_ACTIVE_OR_CONFIRMED_REGISTRATIONS",
    );
    expect((await readEventAsSystem(IDS.pubPendingZeroReserved))?.status).toBe("PUBLISHED");

    const blockedConfirmed = await executeUnpublishEventRoute(
      emptyPost(`/api/v1/pro/events/${IDS.pubConfirmed}/unpublish`),
      IDS.pubConfirmed,
      overridesFor(owner),
    );
    expect(blockedConfirmed.status).toBe(409);
    expect((blockedConfirmed.body as { code: string }).code).toBe(
      "EVENT_UNPUBLISH_HAS_ACTIVE_OR_CONFIRMED_REGISTRATIONS",
    );

    const blockedReserved = await executeUnpublishEventRoute(
      emptyPost(`/api/v1/pro/events/${IDS.pubReservedOnly}/unpublish`),
      IDS.pubReservedOnly,
      overridesFor(owner),
    );
    expect(blockedReserved.status).toBe(409);
    expect((blockedReserved.body as { code: string }).code).toBe(
      "EVENT_UNPUBLISH_HAS_ACTIVE_OR_CONFIRMED_REGISTRATIONS",
    );

    const unpubOk = await executeUnpublishEventRoute(
      emptyPost(`/api/v1/pro/events/${IDS.pubNonActiveRegs}/unpublish`),
      IDS.pubNonActiveRegs,
      overridesFor(owner),
    );
    expect(unpubOk.status).toBe(200);
    const parsedUnpub = EventLifecycleTransitionResponseSchema.parse(unpubOk.body);
    expect(parsedUnpub.previousStatus).toBe("PUBLISHED");
    expect(parsedUnpub.status).toBe("DRAFT");

    const afterUnpub = await readEventAsSystem(IDS.pubNonActiveRegs);
    expect(afterUnpub?.status).toBe("DRAFT");
    expect(afterUnpub?.published_at_utc).toBeNull();
    expect(await canAnonReadEvent(IDS.pubNonActiveRegs)).toBe(false);

    const auditsUnpub = await readAuditRowsAsSystem(IDS.pubNonActiveRegs);
    expect(auditsUnpub[0]).toMatchObject({
      id: parsedUnpub.auditLogId,
      action: "EVENT_UNPUBLISHED_TO_DRAFT",
      reason: null,
      metadata_safe: { from_status: "PUBLISHED", to_status: "DRAFT" },
    });

    const cancelReason = "Anulación de prueba tras despublicar";
    const cancelAfterUnpub = await executeCancelEventRoute(
      jsonPost(`/api/v1/pro/events/${IDS.pubNonActiveRegs}/cancel`, { reason: cancelReason }),
      IDS.pubNonActiveRegs,
      overridesFor(owner),
    );
    expect(cancelAfterUnpub.status).toBe(200);
    const afterCancel = await readEventAsSystem(IDS.pubNonActiveRegs);
    expect(afterCancel?.status).toBe("CANCELLED");
    expect(afterCancel?.published_at_utc).toBeNull();
    expect(await canAnonReadEvent(IDS.pubNonActiveRegs)).toBe(false);
  });

  it("closes PUBLISHED -> CLOSED, rejects invalid transitions, then cancels CLOSED -> CANCELLED preserving public visibility", async () => {
    const owner = actorFor(IDS.org1Owner, [{ organizationId: IDS.org1, orgRole: "ORG_OWNER" }]);

    const draftClose = await executeCloseEventRegistrationsRoute(
      emptyPost(`/api/v1/pro/events/${IDS.draftToCancel}/close`),
      IDS.draftToCancel,
      overridesFor(owner),
    );
    expect(draftClose.status).toBe(409);
    expect((draftClose.body as { code: string }).code).toBe("EVENT_INVALID_STATE_TRANSITION");

    const closeOk = await executeCloseEventRegistrationsRoute(
      emptyPost(`/api/v1/pro/events/${IDS.pubToCloseAndCancel}/close`),
      IDS.pubToCloseAndCancel,
      overridesFor(owner),
    );
    expect(closeOk.status).toBe(200);
    const parsedClose = EventLifecycleTransitionResponseSchema.parse(closeOk.body);
    expect(parsedClose).toMatchObject({
      eventId: IDS.pubToCloseAndCancel,
      previousStatus: "PUBLISHED",
      status: "CLOSED",
    });
    expect(await canAnonReadEvent(IDS.pubToCloseAndCancel)).toBe(true);

    expect(
      (
        await executeUnpublishEventRoute(
          emptyPost(`/api/v1/pro/events/${IDS.pubToCloseAndCancel}/unpublish`),
          IDS.pubToCloseAndCancel,
          overridesFor(owner),
        )
      ).status,
    ).toBe(409);
    expect(
      (
        await executePublishEventRoute(
          emptyPost(`/api/v1/pro/events/${IDS.pubToCloseAndCancel}/publish`),
          IDS.pubToCloseAndCancel,
          overridesFor(owner),
        )
      ).status,
    ).toBe(409);

    const cancelReason = "Cierre definitivo por permisos municipales";
    const cancelClosed = await executeCancelEventRoute(
      jsonPost(`/api/v1/pro/events/${IDS.pubToCloseAndCancel}/cancel`, { reason: cancelReason }),
      IDS.pubToCloseAndCancel,
      {
        ...overridesFor(owner),
        nowUtc: new Date(REFERENCE_NOW.getTime() + 1000),
      },
    );
    expect(cancelClosed.status).toBe(200);
    expect(await canAnonReadEvent(IDS.pubToCloseAndCancel)).toBe(true);

    const audits = await readAuditRowsAsSystem(IDS.pubToCloseAndCancel);
    expect(audits.map((a) => a.action)).toEqual(["EVENT_CLOSED", "EVENT_CANCELLED"]);
    expect(audits[1]?.reason).toBe(cancelReason);
    expect(JSON.stringify(audits[1]?.metadata_safe)).not.toContain(cancelReason);
  });

  it("cancels PUBLISHED with active/confirmed registrations without mutating registrations, reserved_count or communication_logs", async () => {
    const owner = actorFor(IDS.org1Owner, [{ organizationId: IDS.org1, orgRole: "ORG_OWNER" }]);
    const reason = "Temporal severo confirmado en la sierra";

    const res = await executeCancelEventRoute(
      jsonPost(`/api/v1/pro/events/${IDS.pubWithRegsToCancel}/cancel`, {
        reason: `  ${reason}  `,
      }),
      IDS.pubWithRegsToCancel,
      overridesFor(owner),
    );
    expect(res.status).toBe(200);
    const parsed = EventLifecycleTransitionResponseSchema.parse(res.body);
    expect(parsed).toMatchObject({
      eventId: IDS.pubWithRegsToCancel,
      previousStatus: "PUBLISHED",
      status: "CANCELLED",
    });

    const sideEffectsCheck = await withSystemBypassTx(
      {
        scope: "MIGRATION_OR_SEED",
        correlationId: "d5040000-0000-4000-8000-000000000092",
        reason: "Verify registrations, reserved_count and communication_logs remained untouched.",
      },
      async (tx) => {
        const mod = await tx.query<{ readonly reserved_count: number }>(
          `SELECT reserved_count FROM public.event_modalities WHERE id = $1::uuid`,
          [IDS.modCancelWithRegs],
        );
        const regs = await tx.query<{ readonly id: string; readonly status: string }>(
          `SELECT id, status FROM public.registrations WHERE event_id = $1::uuid ORDER BY registration_code ASC`,
          [IDS.pubWithRegsToCancel],
        );
        const comms = await tx.query<{ readonly id: string; readonly status: string }>(
          `SELECT id, status FROM public.communication_logs WHERE event_id = $1::uuid`,
          [IDS.pubWithRegsToCancel],
        );
        return { mod: mod.rows[0], regs: regs.rows, comms: comms.rows };
      },
      sharedExecutor!,
    );

    expect(sideEffectsCheck.mod?.reserved_count).toBe(2);
    expect(sideEffectsCheck.regs).toEqual([
      { id: IDS.regConfirmedCancel, status: "CONFIRMED" },
      { id: IDS.regPendingCancel, status: "PENDING_PAYMENT" },
    ]);
    expect(sideEffectsCheck.comms).toEqual([{ id: IDS.commLogCancel, status: "SENT" }]);

    const audits = await readAuditRowsAsSystem(IDS.pubWithRegsToCancel);
    expect(audits).toHaveLength(1);
    expect(audits[0]?.reason).toBe(reason);
    expect(audits[0]?.metadata_safe).toEqual({
      from_status: "PUBLISHED",
      to_status: "CANCELLED",
      confirmedCountAtCancel: 1,
      pendingPaymentCountAtCancel: 1,
      refundsPendingExternalReconciliation: true,
      reasonLength: reason.length,
    });
    expect(JSON.stringify(audits[0]?.metadata_safe)).not.toContain(reason);

    for (const forbiddenKey of FORBIDDEN_AUDIT_METADATA_KEYS) {
      expect(forbiddenKey in (audits[0]?.metadata_safe ?? {})).toBe(false);
    }

    const draftReason = "Evento cancelado en fase de borrador";
    const draftCancel = await executeCancelEventRoute(
      jsonPost(`/api/v1/pro/events/${IDS.draftToCancel}/cancel`, { reason: draftReason }),
      IDS.draftToCancel,
      overridesFor(owner),
    );
    expect(draftCancel.status).toBe(200);
    expect(await canAnonReadEvent(IDS.draftToCancel)).toBe(false);
    const draftAudits = await readAuditRowsAsSystem(IDS.draftToCancel);
    expect(draftAudits[0]?.metadata_safe).toEqual({
      from_status: "DRAFT",
      to_status: "CANCELLED",
      confirmedCountAtCancel: 0,
      pendingPaymentCountAtCancel: 0,
      refundsPendingExternalReconciliation: false,
      reasonLength: draftReason.length,
    });
  });

  it("blocks terminal events (CANCELLED and COMPLETED) with 409 EVENT_TERMINAL_STATE_IMMUTABLE", async () => {
    const owner = actorFor(IDS.org1Owner, [{ organizationId: IDS.org1, orgRole: "ORG_OWNER" }]);
    for (const eventId of [IDS.org1CancelledEvent, IDS.org1CompletedEvent]) {
      for (const action of ["publish", "unpublish", "close"] as const) {
        const res =
          action === "publish"
            ? await executePublishEventRoute(
                emptyPost(`/api/v1/pro/events/${eventId}/publish`),
                eventId,
                overridesFor(owner),
              )
            : action === "unpublish"
              ? await executeUnpublishEventRoute(
                  emptyPost(`/api/v1/pro/events/${eventId}/unpublish`),
                  eventId,
                  overridesFor(owner),
                )
              : await executeCloseEventRegistrationsRoute(
                  emptyPost(`/api/v1/pro/events/${eventId}/close`),
                  eventId,
                  overridesFor(owner),
                );
        expect(res.status).toBe(409);
        expect((res.body as { code: string }).code).toBe("EVENT_TERMINAL_STATE_IMMUTABLE");
      }

      const cancelRes = await executeCancelEventRoute(
        jsonPost(`/api/v1/pro/events/${eventId}/cancel`, { reason: "Intento sobre terminal" }),
        eventId,
        overridesFor(owner),
      );
      expect(cancelRes.status).toBe(409);
      expect((cancelRes.body as { code: string }).code).toBe("EVENT_TERMINAL_STATE_IMMUTABLE");
    }
  });

  it("enforces full RBAC, org status, CSRF, rate limit and cross-tenant anti-IDOR matrix", async () => {
    expect(
      (
        await executePublishEventRoute(
          emptyPost(`/api/v1/pro/events/${IDS.org1ViewerTestEvent}/publish`),
          IDS.org1ViewerTestEvent,
          overridesFor(createAnonymousActorContext()),
        )
      ).status,
    ).toBe(401);

    const deniedActors = [
      actorFor(IDS.athleteA),
      actorFor(IDS.adminMfa, [], "ADMIN"),
      actorFor(IDS.org1Invited),
      actorFor(IDS.org1Revoked),
      actorFor(IDS.org1ViewerUser, [{ organizationId: IDS.org1, orgRole: "ORG_VIEWER" }]),
      actorFor(IDS.suspendedOwner, [{ organizationId: IDS.suspendedOrg, orgRole: "ORG_OWNER" }]),
    ];
    for (const deniedActor of deniedActors) {
      const targetEvent =
        deniedActor.userId === IDS.suspendedOwner ? IDS.suspendedOrgEvent : IDS.org1ViewerTestEvent;
      expect(
        (
          await executeCloseEventRegistrationsRoute(
            emptyPost(`/api/v1/pro/events/${targetEvent}/close`),
            targetEvent,
            overridesFor(deniedActor),
          )
        ).status,
      ).toBe(403);
    }

    const org1Owner = actorFor(IDS.org1Owner, [{ organizationId: IDS.org1, orgRole: "ORG_OWNER" }]);
    const crossTenantDraft = await executePublishEventRoute(
      emptyPost(`/api/v1/pro/events/${IDS.org2DraftEvent}/publish`),
      IDS.org2DraftEvent,
      overridesFor(org1Owner),
    );
    expect(crossTenantDraft.status).toBe(404);

    const org2Owner = actorFor(IDS.org2Owner, [{ organizationId: IDS.org2, orgRole: "ORG_OWNER" }]);
    const crossTenantPublished = await executeCloseEventRegistrationsRoute(
      emptyPost(`/api/v1/pro/events/${IDS.org1ViewerTestEvent}/close`),
      IDS.org1ViewerTestEvent,
      overridesFor(org2Owner),
    );
    expect(crossTenantPublished.status).toBe(403);

    const org2Viewer = actorFor(IDS.org2Viewer, [
      { organizationId: IDS.org2, orgRole: "ORG_VIEWER" },
    ]);
    expect(
      (
        await executeCancelEventRoute(
          jsonPost(`/api/v1/pro/events/${IDS.org1ViewerTestEvent}/cancel`, {
            reason: "Intento cross-tenant",
          }),
          IDS.org1ViewerTestEvent,
          overridesFor(org2Viewer),
        )
      ).status,
    ).toBe(403);

    expect(
      (
        await executeCloseEventRegistrationsRoute(
          emptyPost(`/api/v1/pro/events/${IDS.missingEvent}/close`),
          IDS.missingEvent,
          overridesFor(org1Owner),
        )
      ).status,
    ).toBe(404);

    expect(
      (
        await executePublishEventRoute(
          emptyPost(
            `/api/v1/pro/events/${IDS.org1ViewerTestEvent}/publish`,
            "https://evil.invalid",
          ),
          IDS.org1ViewerTestEvent,
          overridesFor(org1Owner),
        )
      ).status,
    ).toBe(403);

    const sharedRl = createInMemoryRateLimiter();
    for (let i = 0; i < 20; i += 1) {
      await executeCloseEventRegistrationsRoute(
        emptyPost(`/api/v1/pro/events/${IDS.org1CompletedEvent}/close`),
        IDS.org1CompletedEvent,
        overridesFor(org1Owner, sharedRl),
      );
    }
    const limited = await executeCloseEventRegistrationsRoute(
      emptyPost(`/api/v1/pro/events/${IDS.org1CompletedEvent}/close`),
      IDS.org1CompletedEvent,
      overridesFor(org1Owner, sharedRl),
    );
    expect(limited.status).toBe(429);
    expect(Number(limited.headers["Retry-After"])).toBeGreaterThanOrEqual(1);
  });
});
