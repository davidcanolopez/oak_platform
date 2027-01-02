import { PGlite } from "@electric-sql/pglite";
import { afterEach, describe, expect, it, vi } from "vitest";
import { listMigrationFiles } from "../../scripts/db/with-ephemeral-pg";
import {
  createPgBriefingOutboxRepository,
  createPgCommunicationOutboxRepository,
  createResendEmailClient,
  dispatchConfirmationEmails,
  executeListEventCommunicationsRoute,
  executePreviewOrganizerBriefingRoute,
  executeRetryBriefingBatchRoute,
  executeSendOrganizerBriefingRoute,
  type BriefingEmailClient,
  type ResendSdkLike,
} from "@/modules/communications";
import {
  buildAuthenticatedActorContext,
  createAnonymousActorContext,
  createInMemoryRateLimiter,
} from "@/modules/identity";
import { createPgOrganizationRepository } from "@/modules/organization";
import { createPgPaymentRepository } from "@/modules/payments";
import { createPgliteDbExecutor, type DbExecutor } from "@/shared/infrastructure/db";
import { withSystemBypassTx } from "@/shared/infrastructure/db/admin-client";

const openExecutors: DbExecutor[] = [];
const APP_URL = "http://127.0.0.1:3000";
const T0 = new Date("2026-12-31T10:00:00.000Z");
const CORR_ID = "99000000-0000-4000-8000-000000000111";
const SYNTHETIC_RESEND_KEY = ["re", "oak_int_briefing_01"].join("_");
const NON_SYNTHETIC_EMAIL = ["externo", ["oakmail", "org"].join(".")].join("@");
const RAW_IDEM_1 = "briefing-raw-idem-secret-0001";
const RAW_IDEM_2 = "briefing-raw-idem-secret-0002";

const IDS = {
  org1: "15000000-0000-4000-8000-000000000001",
  org2: "15000000-0000-4000-8000-000000000002",
  orgSusp: "15000000-0000-4000-8000-000000000003",

  owner1: "25000000-0000-4000-8000-000000000001",
  manager1: "25000000-0000-4000-8000-000000000002",
  viewer1: "25000000-0000-4000-8000-000000000003",
  revoked1: "25000000-0000-4000-8000-000000000004",
  owner2: "25000000-0000-4000-8000-000000000005",
  ownerSusp: "25000000-0000-4000-8000-000000000006",
  adminMfa: "25000000-0000-4000-8000-000000000007",

  athDup: "25000000-0000-4000-8000-000000000011",
  athNoConsent: "25000000-0000-4000-8000-000000000012",
  athAnonRp: "25000000-0000-4000-8000-000000000013",
  athDeletedUser: "25000000-0000-4000-8000-000000000014",
  athNonSynth: "25000000-0000-4000-8000-000000000015",
  athDraftOnly: "25000000-0000-4000-8000-000000000016",
  athLateJoin: "25000000-0000-4000-8000-000000000017",
  athOrg2: "25000000-0000-4000-8000-000000000018",

  evOrg1Pub: "35000000-0000-4000-8000-000000000001",
  evOrg1Draft: "35000000-0000-4000-8000-000000000002",
  evOrg1Closed: "35000000-0000-4000-8000-000000000003",
  evOrg1Completed: "35000000-0000-4000-8000-000000000004",
  evOrg1Cancelled: "35000000-0000-4000-8000-000000000005",
  evOrg2Draft: "35000000-0000-4000-8000-000000000006",
  evOrg2Pub: "35000000-0000-4000-8000-000000000007",
  evSuspPub: "35000000-0000-4000-8000-000000000008",

  modA: "45000000-0000-4000-8000-000000000001",
  modB: "45000000-0000-4000-8000-000000000002",
  modEmpty: "45000000-0000-4000-8000-000000000003",
  modClosed: "45000000-0000-4000-8000-000000000004",
  modCompleted: "45000000-0000-4000-8000-000000000005",
  modCancelled: "45000000-0000-4000-8000-000000000006",
  modOrg2: "45000000-0000-4000-8000-000000000007",

  tierA: "55000000-0000-4000-8000-000000000001",
  tierB: "55000000-0000-4000-8000-000000000002",
  tierEmpty: "55000000-0000-4000-8000-000000000003",
  tierClosed: "55000000-0000-4000-8000-000000000004",
  tierCompleted: "55000000-0000-4000-8000-000000000005",
  tierCancelled: "55000000-0000-4000-8000-000000000006",
  tierOrg2: "55000000-0000-4000-8000-000000000007",

  regDupOld: "65000000-0000-4000-8000-000000000001",
  regDupNew: "65000000-0000-4000-8000-000000000002",
  regNoConsent: "65000000-0000-4000-8000-000000000003",
  regAnonRp: "65000000-0000-4000-8000-000000000004",
  regDeletedUser: "65000000-0000-4000-8000-000000000005",
  regNonSynth: "65000000-0000-4000-8000-000000000006",
  regDraft: "65000000-0000-4000-8000-000000000007",
  regClosed: "65000000-0000-4000-8000-000000000008",
  regCompleted: "65000000-0000-4000-8000-000000000009",
  regCancelled: "65000000-0000-4000-8000-000000000010",
  regOrg2: "65000000-0000-4000-8000-000000000011",
  regLateJoin: "65000000-0000-4000-8000-000000000012",

  batch1: "d5000000-0000-4000-8000-000000000001",
  batch2: "d5000000-0000-4000-8000-000000000002",
  batchOrg2: "d5000000-0000-4000-8000-000000000003",
  missingUuid: "d5000000-0000-4000-8000-000000009999",
} as const;

async function setupScenario(): Promise<DbExecutor> {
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
    { scope: "MIGRATION_OR_SEED", correlationId: CORR_ID, reason: "Seed P5-011 briefing scenario" },
    async (tx) => {
      const users: Array<[string, string, string, boolean, string | null]> = [
        [IDS.owner1, "owner1@test.oak.invalid", "ATHLETE", false, null],
        [IDS.manager1, "manager1@test.oak.invalid", "ATHLETE", false, null],
        [IDS.viewer1, "viewer1@test.oak.invalid", "ATHLETE", false, null],
        [IDS.revoked1, "revoked1@test.oak.invalid", "ATHLETE", false, null],
        [IDS.owner2, "owner2@test.oak.invalid", "ATHLETE", false, null],
        [IDS.ownerSusp, "ownersusp@test.oak.invalid", "ATHLETE", false, null],
        [IDS.adminMfa, "admin@test.oak.invalid", "ADMIN", true, null],
        [IDS.athDup, "dup@test.oak.invalid", "ATHLETE", false, null],
        [IDS.athNoConsent, "noconsent@test.oak.invalid", "ATHLETE", false, null],
        [IDS.athAnonRp, "anonrp@test.oak.invalid", "ATHLETE", false, null],
        [
          IDS.athDeletedUser,
          "deleted-u@anon.oak.invalid",
          "ATHLETE",
          false,
          "2026-12-20T00:00:00Z",
        ],
        [IDS.athNonSynth, NON_SYNTHETIC_EMAIL, "ATHLETE", false, null],
        [IDS.athDraftOnly, "draftonly@test.oak.invalid", "ATHLETE", false, null],
        [IDS.athLateJoin, "latejoin@test.oak.invalid", "ATHLETE", false, null],
        [IDS.athOrg2, "org2ath@test.oak.invalid", "ATHLETE", false, null],
      ];
      for (const [id, email, role, mfa, deletedAt] of users) {
        await tx.query(
          `INSERT INTO public.users (id, email, platform_role, mfa_enabled, deleted_at_utc)
           VALUES ($1, $2, $3, $4, $5::timestamptz)`,
          [id, email, role, mfa, deletedAt],
        );
      }

      await tx.query(
        `INSERT INTO public.organizations (id, slug, display_name, municipality, public_contact_email, status)
         VALUES
           ($1, 'brief-org-1', 'Club Briefing Uno', 'Cercedilla', 'org1@test.oak.invalid', 'ACTIVE'),
           ($2, 'brief-org-2', 'Club Briefing Dos', 'Getafe', 'org2@test.oak.invalid', 'ACTIVE'),
           ($3, 'brief-org-susp', 'Club Suspendido', 'Navacerrada', 'susp@test.oak.invalid', 'SUSPENDED')`,
        [IDS.org1, IDS.org2, IDS.orgSusp],
      );

      await tx.query(
        `INSERT INTO public.organization_memberships (organization_id, user_id, org_role, status, accepted_at_utc, revoked_at_utc)
         VALUES
           ($1, $4, 'ORG_OWNER', 'ACTIVE', '2026-12-01T08:00:00Z', NULL),
           ($1, $5, 'ORG_MANAGER', 'ACTIVE', '2026-12-01T08:00:00Z', NULL),
           ($1, $6, 'ORG_VIEWER', 'ACTIVE', '2026-12-01T08:00:00Z', NULL),
           ($1, $7, 'ORG_MANAGER', 'REVOKED', '2026-12-01T08:00:00Z', '2026-12-10T08:00:00Z'),
           ($2, $8, 'ORG_OWNER', 'ACTIVE', '2026-12-01T08:00:00Z', NULL),
           ($3, $9, 'ORG_OWNER', 'ACTIVE', '2026-12-01T08:00:00Z', NULL)`,
        [
          IDS.org1,
          IDS.org2,
          IDS.orgSusp,
          IDS.owner1,
          IDS.manager1,
          IDS.viewer1,
          IDS.revoked1,
          IDS.owner2,
          IDS.ownerSusp,
        ],
      );

      const events: Array<[string, string, string, string]> = [
        [IDS.evOrg1Pub, IDS.org1, "b-org1-pub", "PUBLISHED"],
        [IDS.evOrg1Draft, IDS.org1, "b-org1-draft", "DRAFT"],
        [IDS.evOrg1Closed, IDS.org1, "b-org1-closed", "CLOSED"],
        [IDS.evOrg1Completed, IDS.org1, "b-org1-completed", "COMPLETED"],
        [IDS.evOrg1Cancelled, IDS.org1, "b-org1-cancelled", "CANCELLED"],
        [IDS.evOrg2Draft, IDS.org2, "b-org2-draft", "DRAFT"],
        [IDS.evOrg2Pub, IDS.org2, "b-org2-pub", "PUBLISHED"],
        [IDS.evSuspPub, IDS.orgSusp, "b-susp-pub", "PUBLISHED"],
      ];
      for (const [id, orgId, slug, status] of events) {
        const pubAt = status === "DRAFT" ? null : "2026-12-01T09:00:00Z";
        await tx.query(
          `INSERT INTO public.events
             (id, organization_id, slug, title, discipline, status, municipality, location_name, starts_at_utc, registration_closes_at_utc, public_contact_email, published_at_utc)
           VALUES ($1, $2, $3, $4, 'trail', $5, 'Cercedilla', 'Plaza Mayor', '2027-05-10T08:00:00Z', '2027-05-08T20:00:00Z', 'ev@test.oak.invalid', $6::timestamptz)`,
          [id, orgId, slug, `Trail <${slug}> & "Test"`, status, pubAt],
        );
      }

      const mods: Array<[string, string, string]> = [
        [IDS.modA, IDS.evOrg1Pub, "Trail 15K"],
        [IDS.modB, IDS.evOrg1Pub, "Trail 25K"],
        [IDS.modEmpty, IDS.evOrg1Pub, "Trail Vacio"],
        [IDS.modClosed, IDS.evOrg1Closed, "Cerrada 10K"],
        [IDS.modCompleted, IDS.evOrg1Completed, "Completada 10K"],
        [IDS.modCancelled, IDS.evOrg1Cancelled, "Cancelada 10K"],
        [IDS.modOrg2, IDS.evOrg2Pub, "Org2 10K"],
      ];
      for (const [id, evId, name] of mods) {
        await tx.query(
          `INSERT INTO public.event_modalities (id, event_id, name, distance_meters, elevation_gain_meters, level, time_limit_minutes, capacity_limit, reserved_count)
           VALUES ($1, $2, $3, 15000, 400, 'MEDIO', 180, 100, 2)`,
          [id, evId, name],
        );
      }

      const tiers: Array<[string, string]> = [
        [IDS.tierA, IDS.modA],
        [IDS.tierB, IDS.modB],
        [IDS.tierEmpty, IDS.modEmpty],
        [IDS.tierClosed, IDS.modClosed],
        [IDS.tierCompleted, IDS.modCompleted],
        [IDS.tierCancelled, IDS.modCancelled],
        [IDS.tierOrg2, IDS.modOrg2],
      ];
      for (const [id, modId] of tiers) {
        await tx.query(
          `INSERT INTO public.price_tiers (id, event_modality_id, label, amount_cents, management_fee_cents, total_cents, valid_from_utc, valid_until_utc, max_quantity)
           VALUES ($1, $2, 'General', 2000, 150, 2150, '2026-12-01T00:00:00Z', '2027-05-08T20:00:00Z', 100)`,
          [id, modId],
        );
      }

      const regs: Array<[string, string, string, string, string, string, string, string | null]> = [
        [
          IDS.regDupOld,
          "OAK-BRF1-0001",
          IDS.athDup,
          IDS.evOrg1Pub,
          IDS.modA,
          IDS.tierA,
          "CONFIRMED",
          "2026-12-10T10:00:00Z",
        ],
        [
          IDS.regDupNew,
          "OAK-BRF1-0002",
          IDS.athDup,
          IDS.evOrg1Pub,
          IDS.modB,
          IDS.tierB,
          "CONFIRMED",
          "2026-12-11T10:00:00Z",
        ],
        [
          IDS.regNoConsent,
          "OAK-BRF1-0003",
          IDS.athNoConsent,
          IDS.evOrg1Pub,
          IDS.modA,
          IDS.tierA,
          "CONFIRMED",
          "2026-12-10T11:00:00Z",
        ],
        [
          IDS.regAnonRp,
          "OAK-BRF1-0004",
          IDS.athAnonRp,
          IDS.evOrg1Pub,
          IDS.modA,
          IDS.tierA,
          "CONFIRMED",
          "2026-12-10T12:00:00Z",
        ],
        [
          IDS.regDeletedUser,
          "OAK-BRF1-0005",
          IDS.athDeletedUser,
          IDS.evOrg1Pub,
          IDS.modA,
          IDS.tierA,
          "CONFIRMED",
          "2026-12-10T13:00:00Z",
        ],
        [
          IDS.regNonSynth,
          "OAK-BRF1-0006",
          IDS.athNonSynth,
          IDS.evOrg1Pub,
          IDS.modA,
          IDS.tierA,
          "CONFIRMED",
          "2026-12-10T14:00:00Z",
        ],
        [
          IDS.regDraft,
          "OAK-BRF1-0007",
          IDS.athDraftOnly,
          IDS.evOrg1Pub,
          IDS.modA,
          IDS.tierA,
          "DRAFT",
          null,
        ],
        [
          IDS.regClosed,
          "OAK-BRF1-0008",
          IDS.athNoConsent,
          IDS.evOrg1Closed,
          IDS.modClosed,
          IDS.tierClosed,
          "CONFIRMED",
          "2026-12-10T15:00:00Z",
        ],
        [
          IDS.regCompleted,
          "OAK-BRF1-0009",
          IDS.athNoConsent,
          IDS.evOrg1Completed,
          IDS.modCompleted,
          IDS.tierCompleted,
          "CONFIRMED",
          "2026-12-10T16:00:00Z",
        ],
        [
          IDS.regCancelled,
          "OAK-BRF1-0010",
          IDS.athNoConsent,
          IDS.evOrg1Cancelled,
          IDS.modCancelled,
          IDS.tierCancelled,
          "CONFIRMED",
          "2026-12-10T17:00:00Z",
        ],
        [
          IDS.regOrg2,
          "OAK-BRF1-0011",
          IDS.athOrg2,
          IDS.evOrg2Pub,
          IDS.modOrg2,
          IDS.tierOrg2,
          "CONFIRMED",
          "2026-12-10T18:00:00Z",
        ],
      ];
      for (const [id, code, uid, evId, modId, tierId, status, confirmedAt] of regs) {
        await tx.query(
          `INSERT INTO public.registrations (id, registration_code, user_id, event_id, event_modality_id, price_tier_id, status, unit_amount_cents, fee_cents, total_cents, confirmed_at_utc)
           VALUES ($1, $2, $3, $4, $5, $6, $7, 2000, 150, 2150, $8::timestamptz)`,
          [id, code, uid, evId, modId, tierId, status, confirmedAt],
        );
      }

      // Participant rows including BR-01 anonymized and EVENT_COMMUNICATIONS=false consent.
      await tx.query(
        `INSERT INTO public.registration_participants (registration_id, full_name, email, anonymized_at_utc)
         VALUES
           ($1, 'Atleta Dup', 'dup@test.oak.invalid', NULL),
           ($2, 'Atleta Dup', 'dup@test.oak.invalid', NULL),
           ($3, 'Atleta Sin Consentimiento', 'noconsent@test.oak.invalid', NULL),
           ($4, 'Participante Anonimizado', 'deleted-anon@anon.oak.invalid', '2026-12-20T00:00:00Z'),
           ($5, 'Atleta Externo', $6, NULL)`,
        [
          IDS.regDupOld,
          IDS.regDupNew,
          IDS.regNoConsent,
          IDS.regAnonRp,
          IDS.regNonSynth,
          NON_SYNTHETIC_EMAIL,
        ],
      );

      await tx.query(
        `INSERT INTO public.consent_records (user_id, registration_id, purpose, consent_version, granted, actor_id)
         VALUES ($1, $2, 'EVENT_COMMUNICATIONS', 'v1.0', false, $1)`,
        [IDS.athNoConsent, IDS.regNoConsent],
      );

      // Existing REGISTRATION_CONFIRMATION outbox row (must remain isolated!).
      await tx.query(
        `INSERT INTO public.communication_logs
           (idempotency_key, registration_id, event_id, recipient_user_id, communication_type, status, template_version, sent_at_utc)
         VALUES ('confirm:' || $1, $2::uuid, $3::uuid, $4::uuid, 'REGISTRATION_CONFIRMATION', 'SENT', 'confirm-es-v1.0.0', '2026-12-10T11:01:00Z')`,
        [IDS.regNoConsent, IDS.regNoConsent, IDS.evOrg1Pub, IDS.athNoConsent],
      );

      await tx.query(
        `INSERT INTO public.payments (registration_id, status, amount_cents, idempotency_key, succeeded_at_utc)
         VALUES ($1, 'SUCCEEDED', 2150, 'pay:brf:noconsent', '2026-12-10T11:00:00Z')`,
        [IDS.regNoConsent],
      );
    },
    executor,
  );

  return executor;
}

function actorFor(
  userId: string,
  orgId: string | null,
  role: "ORG_OWNER" | "ORG_MANAGER" | "ORG_VIEWER" | null,
  isAdmin = false,
) {
  return buildAuthenticatedActorContext({
    userId,
    platformRole: isAdmin ? "ADMIN" : "ATHLETE",
    mfaVerified: isAdmin,
    lastAuthAtUtc: T0.toISOString(),
    activeOrganizations:
      orgId && role
        ? [{ organizationId: orgId, slug: "club", displayName: "Club", orgRole: role }]
        : [],
  });
}

function postReq(path: string, body: unknown, headers: Record<string, string> = {}) {
  return new Request(`${APP_URL}${path}`, {
    method: "POST",
    headers: {
      origin: APP_URL,
      host: "127.0.0.1:3000",
      "content-type": "application/json",
      ...headers,
    },
    body: JSON.stringify(body),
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

describe("P5-011 Organizer briefing integration (PGlite FORCE RLS, UC-COM-02..04 / EVT-COM-02)", () => {
  it("previews deterministically (dedup, BR-01 exclusion, EVENT_COMMUNICATIONS=false included, atomic 422, enabled statuses)", async () => {
    const ex = await setupScenario();
    const orgRepo = createPgOrganizationRepository(ex);
    const briefRepo = createPgBriefingOutboxRepository(ex);
    const owner1 = actorFor(IDS.owner1, IDS.org1, "ORG_OWNER");

    // Effective recipients on evOrg1Pub = athDup (deduped from 2 regs!), athNoConsent (despite consent=false), athNonSynth = 3.
    const prev = await executePreviewOrganizerBriefingRoute(
      postReq(`/api/v1/pro/events/${IDS.evOrg1Pub}/communications/preview`, {
        subject: `Briefing <script>alert(1)</script> & salida`,
        bodyText: "Salida adelantada a las 08:00 desde plaza mayor.\n\nLleva frontal.",
      }),
      IDS.evOrg1Pub,
      {
        actor: owner1,
        organizationRepository: orgRepo,
        briefingRepository: briefRepo,
        rateLimiter: createInMemoryRateLimiter(),
        appUrl: APP_URL,
        appEnv: "test",
        nowUtc: T0,
      },
    );
    expect(prev.status).toBe(200);
    const prevBody = prev.body as {
      recipientCount: number;
      previewDigest: string;
      expiresAtUtc: string;
    };
    expect(prevBody.recipientCount).toBe(3);
    expect(prevBody.previewDigest).toMatch(/^[0-9a-f]{64}$/);
    expect(prevBody.expiresAtUtc).toBe("2026-12-31T10:15:00.000Z");

    // DB stores plaintext (zero HTML document rendered), batch_id = NULL, idempotency_key_hash = NULL.
    const storedRows = await ex.query<{
      batch_id: string | null;
      idempotency_key_hash: string | null;
      subject_text: string;
    }>("SELECT batch_id, idempotency_key_hash, subject_text FROM public.briefing_batches");
    expect(storedRows.rows).toHaveLength(1);
    expect(storedRows.rows[0]?.batch_id).toBeNull();
    expect(storedRows.rows[0]?.idempotency_key_hash).toBeNull();
    expect(storedRows.rows[0]?.subject_text).not.toContain("<!DOCTYPE html>");

    // Enabled statuses: CLOSED, COMPLETED, CANCELLED all succeed.
    for (const evId of [IDS.evOrg1Closed, IDS.evOrg1Completed, IDS.evOrg1Cancelled]) {
      const r = await executePreviewOrganizerBriefingRoute(
        postReq(`/api/v1/pro/events/${evId}/communications/preview`, {
          subject: "Aviso operativo",
          bodyText: "Información operativa del evento para confirmados.",
        }),
        evId,
        {
          actor: owner1,
          organizationRepository: orgRepo,
          briefingRepository: briefRepo,
          rateLimiter: createInMemoryRateLimiter(),
          appUrl: APP_URL,
          appEnv: "test",
          nowUtc: T0,
        },
      );
      expect(r.status).toBe(200);
    }

    // Explicit registrationIds: foreign, DRAFT, BR-01 anonymized, non-existent, or foreign modality -> atomic 422 (0 new rows).
    for (const body of [
      { registrationIds: [IDS.regNoConsent, IDS.regOrg2] },
      { registrationIds: [IDS.regNoConsent, IDS.regDraft] },
      { registrationIds: [IDS.regNoConsent, IDS.regAnonRp] },
      { registrationIds: [IDS.regNoConsent, IDS.regDeletedUser] },
      { registrationIds: [IDS.missingUuid] },
      { modalityIds: [IDS.modOrg2] },
      { modalityIds: [IDS.modEmpty] },
    ]) {
      const fail = await executePreviewOrganizerBriefingRoute(
        postReq(`/api/v1/pro/events/${IDS.evOrg1Pub}/communications/preview`, {
          ...body,
          subject: "Aviso filtrado",
          bodyText: "Mensaje filtrado por modalidad o inscripción.",
        }),
        IDS.evOrg1Pub,
        {
          actor: owner1,
          organizationRepository: orgRepo,
          briefingRepository: briefRepo,
          rateLimiter: createInMemoryRateLimiter(),
          appUrl: APP_URL,
          appEnv: "test",
          nowUtc: T0,
        },
      );
      expect(fail.status).toBe(422);
      expect(JSON.stringify(fail.body)).not.toContain(IDS.regOrg2);
      expect(JSON.stringify(fail.body)).not.toContain(IDS.modOrg2);
    }

    const totalPreviews = await ex.query<{ count: string }>(
      "SELECT COUNT(*)::text AS count FROM public.briefing_batches",
    );
    expect(Number(totalPreviews.rows[0]?.count)).toBe(4);
  });

  it("sends idempotently with SHA-256 key hash, RFC 2606 block, escaped HTML, AuditLog, concurrency NT-17, collisions and drift", async () => {
    const ex = await setupScenario();
    const orgRepo = createPgOrganizationRepository(ex);
    const briefRepo = createPgBriefingOutboxRepository(ex);
    const owner1 = actorFor(IDS.owner1, IDS.org1, "ORG_OWNER");
    const subject = `Aviso <script>alert(1)</script> & salida`;
    const bodyText = `Recogida de dorsales <b>07:30</b> & "control".`;

    const prev = await executePreviewOrganizerBriefingRoute(
      postReq(`/api/v1/pro/events/${IDS.evOrg1Pub}/communications/preview`, { subject, bodyText }),
      IDS.evOrg1Pub,
      {
        actor: owner1,
        organizationRepository: orgRepo,
        briefingRepository: briefRepo,
        rateLimiter: createInMemoryRateLimiter(),
        appUrl: APP_URL,
        appEnv: "test",
        nowUtc: T0,
      },
    );
    const digest = (prev.body as { previewDigest: string }).previewDigest;

    // 1. Fail-closed without RESEND_API_KEY / OAK_EMAIL_FROM -> 503, 0 committed batches, 0 AuditLog.
    const fc = await executeSendOrganizerBriefingRoute(
      postReq(
        `/api/v1/pro/events/${IDS.evOrg1Pub}/communications/send`,
        { batchId: IDS.batch1, previewDigest: digest, confirmSend: true, subject, bodyText },
        { "idempotency-key": RAW_IDEM_1 },
      ),
      IDS.evOrg1Pub,
      {
        actor: owner1,
        organizationRepository: orgRepo,
        briefingRepository: briefRepo,
        resolveConfig: () => ({ ok: false, reason: "missing_resend_api_key" }),
        rateLimiter: createInMemoryRateLimiter(),
        appUrl: APP_URL,
        appEnv: "test",
        nowUtc: T0,
      },
    );
    expect(fc.status).toBe(503);
    expect(
      Number(
        (await ex.query<{ c: string }>("SELECT COUNT(*)::text AS c FROM public.audit_logs")).rows[0]
          ?.c,
      ),
    ).toBe(0);

    // 2. Concurrent NT-17 send with same batchId + Idempotency-Key + previewDigest -> both 202, 1 batch, 0 duplicate Resend calls.
    const sdkCalls: Array<{ to: string; html: string; idempotencyKey: string }> = [];
    const sendSdkMock = vi
      .fn<ResendSdkLike["emails"]["send"]>()
      .mockImplementation(async (payload, opts) => {
        sdkCalls.push({ to: payload.to, html: payload.html, idempotencyKey: opts.idempotencyKey });
        if (payload.to === "noconsent@test.oak.invalid") {
          return { data: null, error: { statusCode: 500, name: "internal_server_error" } };
        }
        return { data: { id: `resend_${sdkCalls.length}` }, error: null };
      });
    const realClient = createResendEmailClient({ sdkClient: { emails: { send: sendSdkMock } } });
    const sendOverrides = {
      actor: owner1,
      organizationRepository: orgRepo,
      briefingRepository: briefRepo,
      resolveConfig: () => ({
        ok: true as const,
        appEnv: "test",
        apiKey: SYNTHETIC_RESEND_KEY,
        from: "avisos@test.oak.invalid",
        appUrl: APP_URL,
      }),
      emailClient: realClient as BriefingEmailClient,
      rateLimiter: createInMemoryRateLimiter(),
      appUrl: APP_URL,
      appEnv: "test",
      nowUtc: T0,
    };

    const [s1, s2] = await Promise.all([
      executeSendOrganizerBriefingRoute(
        postReq(
          `/api/v1/pro/events/${IDS.evOrg1Pub}/communications/send`,
          { batchId: IDS.batch1, previewDigest: digest, confirmSend: true, subject, bodyText },
          { "idempotency-key": RAW_IDEM_1 },
        ),
        IDS.evOrg1Pub,
        sendOverrides,
      ),
      executeSendOrganizerBriefingRoute(
        postReq(
          `/api/v1/pro/events/${IDS.evOrg1Pub}/communications/send`,
          { batchId: IDS.batch1, previewDigest: digest, confirmSend: true, subject, bodyText },
          { "idempotency-key": RAW_IDEM_1 },
        ),
        IDS.evOrg1Pub,
        sendOverrides,
      ),
    ]);
    expect(s1.status).toBe(202);
    expect(s2.status).toBe(202);

    // Only 2 synthetic recipients called Resend (dup + noconsent); non-synthetic was blocked without calling Resend!
    expect(sdkCalls).toHaveLength(2);
    expect(sdkCalls.some((c) => c.to === NON_SYNTHETIC_EMAIL)).toBe(false);
    expect(sdkCalls[0]?.html).not.toContain("<script>");
    expect(sdkCalls[0]?.html).toContain("&lt;script&gt;");
    expect(sdkCalls.every((c) => c.idempotencyKey.startsWith(`briefing:${IDS.batch1}:`))).toBe(
      true,
    );

    // Deterministic dedup selected regDupNew (2026-12-11 > 2026-12-10) for athDup!
    const dupLog = await ex.query<{ registration_id: string }>(
      "SELECT registration_id FROM public.communication_logs WHERE batch_id = $1::uuid AND recipient_user_id = $2::uuid",
      [IDS.batch1, IDS.athDup],
    );
    expect(dupLog.rows[0]?.registration_id).toBe(IDS.regDupNew);

    // Verify ZERO raw Idempotency-Key and ZERO subject/body/email in briefing_batches hash & audit_logs.
    const bbRow = await ex.query<{ idempotency_key_hash: string }>(
      "SELECT idempotency_key_hash FROM public.briefing_batches WHERE batch_id = $1::uuid",
      [IDS.batch1],
    );
    expect(bbRow.rows[0]?.idempotency_key_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(bbRow.rows[0]?.idempotency_key_hash).not.toBe(RAW_IDEM_1);

    const audits = await ex.query<{
      action: string;
      resource_type: string;
      metadata_safe: Record<string, unknown>;
    }>("SELECT action, resource_type, metadata_safe FROM public.audit_logs");
    expect(audits.rows).toHaveLength(1);
    expect(audits.rows[0]?.action).toBe("BRIEFING_BATCH_SENT");
    expect(audits.rows[0]?.resource_type).toBe("CommunicationLog");
    const auditJson = JSON.stringify(audits.rows[0]?.metadata_safe);
    expect(auditJson).not.toContain(RAW_IDEM_1);
    expect(auditJson).not.toContain("Recogida");
    expect(auditJson).not.toContain("test.oak.invalid");

    // 3. Collisions -> 409 CONFLICT.
    const diffKey = await executeSendOrganizerBriefingRoute(
      postReq(
        `/api/v1/pro/events/${IDS.evOrg1Pub}/communications/send`,
        { batchId: IDS.batch1, previewDigest: digest, confirmSend: true, subject, bodyText },
        { "idempotency-key": RAW_IDEM_2 },
      ),
      IDS.evOrg1Pub,
      sendOverrides,
    );
    expect(diffKey.status).toBe(409);

    const diffDigest = await executeSendOrganizerBriefingRoute(
      postReq(
        `/api/v1/pro/events/${IDS.evOrg1Pub}/communications/send`,
        {
          batchId: IDS.batch1,
          previewDigest: "e".repeat(64),
          confirmSend: true,
          subject,
          bodyText,
        },
        { "idempotency-key": RAW_IDEM_1 },
      ),
      IDS.evOrg1Pub,
      sendOverrides,
    );
    expect(diffDigest.status).toBe(409);

    // Same Idempotency-Key with different batchId -> 409.
    const prev2 = await executePreviewOrganizerBriefingRoute(
      postReq(`/api/v1/pro/events/${IDS.evOrg1Pub}/communications/preview`, {
        subject: "Segundo aviso",
        bodyText: "Segundo mensaje operativo para participantes.",
      }),
      IDS.evOrg1Pub,
      {
        actor: owner1,
        organizationRepository: orgRepo,
        briefingRepository: briefRepo,
        rateLimiter: createInMemoryRateLimiter(),
        appUrl: APP_URL,
        appEnv: "test",
        nowUtc: T0,
      },
    );
    const digest2 = (prev2.body as { previewDigest: string }).previewDigest;
    const sameKeyDiffBatch = await executeSendOrganizerBriefingRoute(
      postReq(
        `/api/v1/pro/events/${IDS.evOrg1Pub}/communications/send`,
        {
          batchId: IDS.batch2,
          previewDigest: digest2,
          confirmSend: true,
          subject: "Segundo aviso",
          bodyText: "Segundo mensaje operativo para participantes.",
        },
        { "idempotency-key": RAW_IDEM_1 },
      ),
      IDS.evOrg1Pub,
      sendOverrides,
    );
    expect(sameKeyDiffBatch.status).toBe(409);

    // Expired preview (+16 min) -> 409.
    const expiredSend = await executeSendOrganizerBriefingRoute(
      postReq(
        `/api/v1/pro/events/${IDS.evOrg1Pub}/communications/send`,
        {
          batchId: IDS.batch2,
          previewDigest: digest2,
          confirmSend: true,
          subject: "Segundo aviso",
          bodyText: "Segundo mensaje operativo para participantes.",
        },
        { "idempotency-key": RAW_IDEM_2 },
      ),
      IDS.evOrg1Pub,
      { ...sendOverrides, nowUtc: new Date(T0.getTime() + 16 * 60 * 1000) },
    );
    expect(expiredSend.status).toBe(409);

    // Audience drift (new CONFIRMED registration after preview) -> 409 on new batch, 202 on replay of batch1!
    await withSystemBypassTx(
      { scope: "MIGRATION_OR_SEED", correlationId: CORR_ID, reason: "Add late confirmed athlete" },
      async (tx) => {
        await tx.query(
          `INSERT INTO public.registrations (id, registration_code, user_id, event_id, event_modality_id, price_tier_id, status, unit_amount_cents, fee_cents, total_cents, confirmed_at_utc)
           VALUES ($1, 'OAK-BRF1-0099', $2, $3, $4, $5, 'CONFIRMED', 2000, 150, 2150, '2026-12-31T10:05:00Z')`,
          [IDS.regLateJoin, IDS.athLateJoin, IDS.evOrg1Pub, IDS.modA, IDS.tierA],
        );
      },
      ex,
    );
    const drifted = await executeSendOrganizerBriefingRoute(
      postReq(
        `/api/v1/pro/events/${IDS.evOrg1Pub}/communications/send`,
        {
          batchId: IDS.batch2,
          previewDigest: digest2,
          confirmSend: true,
          subject: "Segundo aviso",
          bodyText: "Segundo mensaje operativo para participantes.",
        },
        { "idempotency-key": RAW_IDEM_2 },
      ),
      IDS.evOrg1Pub,
      sendOverrides,
    );
    expect(drifted.status).toBe(409);

    const replayAfterDrift = await executeSendOrganizerBriefingRoute(
      postReq(
        `/api/v1/pro/events/${IDS.evOrg1Pub}/communications/send`,
        { batchId: IDS.batch1, previewDigest: digest, confirmSend: true, subject, bodyText },
        { "idempotency-key": RAW_IDEM_1 },
      ),
      IDS.evOrg1Pub,
      sendOverrides,
    );
    expect(replayAfterDrift.status).toBe(202);
    expect(sdkCalls).toHaveLength(2);

    // 4. Retry (200): anonymize athNoConsent between send and retry -> marked FAILED SKIPPED_ANONYMIZED without calling Resend!
    await withSystemBypassTx(
      {
        scope: "MIGRATION_OR_SEED",
        correlationId: CORR_ID,
        reason: "Anonymize recipient between send and retry",
      },
      async (tx) => {
        await tx.query(
          `UPDATE public.registration_participants
              SET email = 'deleted-mid@anon.oak.invalid', anonymized_at_utc = '2026-12-31T10:06:00Z'
            WHERE registration_id = $1::uuid`,
          [IDS.regNoConsent],
        );
      },
      ex,
    );
    const retryRes = await executeRetryBriefingBatchRoute(
      postReq(`/api/v1/pro/events/${IDS.evOrg1Pub}/communications/batches/${IDS.batch1}/retry`, {}),
      IDS.evOrg1Pub,
      IDS.batch1,
      sendOverrides,
    );
    expect(retryRes.status).toBe(200);
    expect(sdkCalls).toHaveLength(2);
    const retryRows = await ex.query<{
      recipient_user_id: string;
      status: string;
      last_error_code: string | null;
    }>(
      "SELECT recipient_user_id, status, last_error_code FROM public.communication_logs WHERE batch_id = $1::uuid ORDER BY recipient_user_id",
      [IDS.batch1],
    );
    expect(retryRows.rows).toEqual([
      { recipient_user_id: IDS.athDup, status: "SENT", last_error_code: null },
      {
        recipient_user_id: IDS.athNoConsent,
        status: "FAILED",
        last_error_code: "SKIPPED_ANONYMIZED",
      },
      {
        recipient_user_id: IDS.athNonSynth,
        status: "FAILED",
        last_error_code: "NON_SYNTHETIC_RECIPIENT_BLOCKED",
      },
    ]);

    // 5. List hides unconfirmed previews (prev2), allows ORG_VIEWER, omits emails/body/HTML.
    const listViewer = await executeListEventCommunicationsRoute(
      new Request(
        `${APP_URL}/api/v1/pro/events/${IDS.evOrg1Pub}/communications?pagina=1&pageSize=10`,
      ),
      IDS.evOrg1Pub,
      {
        actor: actorFor(IDS.viewer1, IDS.org1, "ORG_VIEWER"),
        briefingRepository: briefRepo,
        rateLimiter: createInMemoryRateLimiter(),
      },
    );
    expect(listViewer.status).toBe(200);
    const listBody = listViewer.body as {
      items: Array<Record<string, unknown>>;
      totalItems: number;
    };
    expect(listBody.totalItems).toBe(1);
    expect(listBody.items[0]).toMatchObject({
      batchId: IDS.batch1,
      totalRecipients: 3,
      sentCount: 1,
      pendingCount: 0,
      failedCount: 2,
    });
    expect(JSON.stringify(listBody)).not.toContain("test.oak.invalid");
    expect(JSON.stringify(listBody)).not.toContain("Recogida");
    expect(JSON.stringify(listBody)).not.toContain("<script>");

    // 6. Isolation from REGISTRATION_CONFIRMATION and GET /outcome.
    const confRes = await dispatchConfirmationEmails({
      repository: createPgCommunicationOutboxRepository(ex),
      resolveConfig: () => ({
        ok: true,
        appEnv: "test",
        apiKey: SYNTHETIC_RESEND_KEY,
        from: "avisos@test.oak.invalid",
        appUrl: APP_URL,
      }),
      emailClient: { sendConfirmationEmail: vi.fn() },
      correlationId: CORR_ID,
      nowUtc: T0,
    });
    expect(confRes.claimed).toBe(0);

    const outcome = await createPgPaymentRepository(ex).getCheckoutOutcome({
      actorUserId: IDS.athNoConsent,
      registrationId: IDS.regNoConsent,
    });
    expect(outcome?.communicationStatus).toBe("SENT");
  });

  it("enforces RBAC, anti-IDOR DRAFT->404 / non-DRAFT->403, SUSPENDED->403, DRAFT->409, and DB CHECK constraints", async () => {
    const ex = await setupScenario();
    const orgRepo = createPgOrganizationRepository(ex);
    const briefRepo = createPgBriefingOutboxRepository(ex);

    const viewerPrev = await executePreviewOrganizerBriefingRoute(
      postReq(`/api/v1/pro/events/${IDS.evOrg1Pub}/communications/preview`, {
        subject: "Aviso viewer",
        bodyText: "Intento de vista previa por lector.",
      }),
      IDS.evOrg1Pub,
      {
        actor: actorFor(IDS.viewer1, IDS.org1, "ORG_VIEWER"),
        organizationRepository: orgRepo,
        briefingRepository: briefRepo,
        rateLimiter: createInMemoryRateLimiter(),
        appUrl: APP_URL,
        appEnv: "test",
      },
    );
    expect(viewerPrev.status).toBe(403);

    const managerPrev = await executePreviewOrganizerBriefingRoute(
      postReq(`/api/v1/pro/events/${IDS.evOrg1Pub}/communications/preview`, {
        subject: "Aviso manager",
        bodyText: "Vista previa válida por gestor.",
      }),
      IDS.evOrg1Pub,
      {
        actor: actorFor(IDS.manager1, IDS.org1, "ORG_MANAGER"),
        organizationRepository: orgRepo,
        briefingRepository: briefRepo,
        rateLimiter: createInMemoryRateLimiter(),
        appUrl: APP_URL,
        appEnv: "test",
        nowUtc: T0,
      },
    );
    expect(managerPrev.status).toBe(200);

    const draftOwn = await executePreviewOrganizerBriefingRoute(
      postReq(`/api/v1/pro/events/${IDS.evOrg1Draft}/communications/preview`, {
        subject: "Aviso draft",
        bodyText: "Intento de envío sobre borrador propio.",
      }),
      IDS.evOrg1Draft,
      {
        actor: actorFor(IDS.owner1, IDS.org1, "ORG_OWNER"),
        organizationRepository: orgRepo,
        briefingRepository: briefRepo,
        rateLimiter: createInMemoryRateLimiter(),
        appUrl: APP_URL,
        appEnv: "test",
      },
    );
    expect(draftOwn.status).toBe(409);

    const crossDraft = await executeListEventCommunicationsRoute(
      new Request(`${APP_URL}/api/v1/pro/events/${IDS.evOrg2Draft}/communications`),
      IDS.evOrg2Draft,
      {
        actor: actorFor(IDS.owner1, IDS.org1, "ORG_OWNER"),
        briefingRepository: briefRepo,
        rateLimiter: createInMemoryRateLimiter(),
      },
    );
    expect(crossDraft.status).toBe(404);

    const crossPub = await executeListEventCommunicationsRoute(
      new Request(`${APP_URL}/api/v1/pro/events/${IDS.evOrg2Pub}/communications`),
      IDS.evOrg2Pub,
      {
        actor: actorFor(IDS.owner1, IDS.org1, "ORG_OWNER"),
        briefingRepository: briefRepo,
        rateLimiter: createInMemoryRateLimiter(),
      },
    );
    expect(crossPub.status).toBe(403);

    const suspOrg = await executeListEventCommunicationsRoute(
      new Request(`${APP_URL}/api/v1/pro/events/${IDS.evSuspPub}/communications`),
      IDS.evSuspPub,
      {
        actor: actorFor(IDS.ownerSusp, IDS.orgSusp, "ORG_OWNER"),
        briefingRepository: briefRepo,
        rateLimiter: createInMemoryRateLimiter(),
      },
    );
    expect(suspOrg.status).toBe(403);

    const anonRes = await executeListEventCommunicationsRoute(
      new Request(`${APP_URL}/api/v1/pro/events/${IDS.evOrg1Pub}/communications`),
      IDS.evOrg1Pub,
      {
        actor: createAnonymousActorContext(),
        briefingRepository: briefRepo,
        rateLimiter: createInMemoryRateLimiter(),
      },
    );
    expect(anonRes.status).toBe(401);

    const adminRes = await executeListEventCommunicationsRoute(
      new Request(`${APP_URL}/api/v1/pro/events/${IDS.evOrg1Pub}/communications`),
      IDS.evOrg1Pub,
      {
        actor: actorFor(IDS.adminMfa, null, null, true),
        briefingRepository: briefRepo,
        rateLimiter: createInMemoryRateLimiter(),
      },
    );
    expect(adminRes.status).toBe(403);

    const revokedRes = await executeListEventCommunicationsRoute(
      new Request(`${APP_URL}/api/v1/pro/events/${IDS.evOrg1Pub}/communications`),
      IDS.evOrg1Pub,
      {
        actor: actorFor(IDS.revoked1, null, null),
        briefingRepository: briefRepo,
        rateLimiter: createInMemoryRateLimiter(),
      },
    );
    expect(revokedRes.status).toBe(403);

    // Composite FK & CHECK constraints on briefing_batches.
    await expect(
      withSystemBypassTx(
        { scope: "SYSTEM_COMPENSATION", correlationId: CORR_ID, reason: "Test composite FK" },
        async (tx) => {
          await tx.query(
            `INSERT INTO public.briefing_batches
               (event_id, organization_id, created_by_user_id, preview_digest, expires_at_utc, selection_hash, subject_text, body_text, recipient_count)
             VALUES ($1, $2, $3, repeat('a', 64), '2026-12-31T10:15:00Z', repeat('b', 64), 'Asunto', 'Cuerpo de prueba valido', 1)`,
            [IDS.evOrg1Pub, IDS.org2, IDS.owner1],
          );
        },
        ex,
      ),
    ).rejects.toThrow(/foreign key/i);

    await expect(
      withSystemBypassTx(
        {
          scope: "SYSTEM_COMPENSATION",
          correlationId: CORR_ID,
          reason: "Test raw idem hash rejected",
        },
        async (tx) => {
          await tx.query(
            `INSERT INTO public.briefing_batches
               (batch_id, event_id, organization_id, created_by_user_id, preview_digest, expires_at_utc, idempotency_key_hash, selection_hash, subject_text, body_text, recipient_count)
             VALUES ($1, $2, $3, $4, repeat('a', 64), '2026-12-31T10:15:00Z', 'raw-not-sha256', repeat('b', 64), 'Asunto', 'Cuerpo de prueba valido', 1)`,
            [IDS.batchOrg2, IDS.evOrg1Pub, IDS.org1, IDS.owner1],
          );
        },
        ex,
      ),
    ).rejects.toThrow(/briefing_batches_idempotency_key_hash_check/i);
  });
});
