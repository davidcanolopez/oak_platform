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
  createPgParticipantsCsvRepository,
  CSV_CRLF,
  CSV_EXPORT_HEADERS,
  executeExportEventParticipantsCsvRoute,
  MAX_CSV_EXPORT_ROWS,
  type OrganizerOpsCsvRouteResult,
} from "@/modules/organizer-ops";
import {
  createPgliteDbExecutor,
  type DbExecutor,
  type DbTransaction,
  type QueryResultRow,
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
const REFERENCE_NOW = new Date("2026-12-30T10:00:00.000Z");

const CORR = {
  ownerExport: "d5080000-0000-4000-8000-000000000001",
  managerExport: "d5080000-0000-4000-8000-000000000002",
  filteredConfirmed: "d5080000-0000-4000-8000-000000000003",
  filteredMod2: "d5080000-0000-4000-8000-000000000004",
  filteredOtherMod: "d5080000-0000-4000-8000-000000000005",
  filteredMissingMod: "d5080000-0000-4000-8000-000000000006",
  deniedBatch: "d5080000-0000-4000-8000-000000000007",
  rateLimit: "d5080000-0000-4000-8000-000000000008",
  limitExceeded: "d5080000-0000-4000-8000-000000000009",
  auditFail: "d5080000-0000-4000-8000-000000000010",
  validationFail: "d5080000-0000-4000-8000-000000000011",
} as const;

const IDS = {
  org1: "10000000-0000-4000-8000-000000000001",
  org2: "10000000-0000-4000-8000-000000000002",
  orgSuspended: "10000000-0000-4000-8000-000000000508",
  athleteA: "20000000-0000-4000-8000-000000000001",
  org1Owner: "20000000-0000-4000-8000-000000000003",
  org2Owner: "20000000-0000-4000-8000-000000000004",
  org1Invited: "20000000-0000-4000-8000-000000000005",
  org1Revoked: "20000000-0000-4000-8000-000000000006",
  org2Viewer: "20000000-0000-4000-8000-000000000007",
  adminMfa: "20000000-0000-4000-8000-000000000008",
  org1Manager: "20000000-0000-4000-8000-000000000601",
  org1Viewer: "20000000-0000-4000-8000-000000000602",
  org2Manager: "20000000-0000-4000-8000-000000000603",
  org1RevokedAndOrg2Active: "20000000-0000-4000-8000-000000000604",
  suspendedOrgOwner: "20000000-0000-4000-8000-000000000605",
  suspendedAndOrg2Active: "20000000-0000-4000-8000-000000000606",
  athleteFormula: "20000000-0000-4000-8000-000000000611",
  athleteSummer: "20000000-0000-4000-8000-000000000612",
  athletePending: "20000000-0000-4000-8000-000000000613",
  athleteCancelled: "20000000-0000-4000-8000-000000000614",
  athleteDraft: "20000000-0000-4000-8000-000000000615",
  athleteOrphan: "20000000-0000-4000-8000-000000000616",
  athleteAnonymized: "20000000-0000-4000-8000-000000000617",
  org1PublishedEvent: "40000000-0000-4000-8000-000000000001",
  org1DraftEvent: "40000000-0000-4000-8000-000000000004",
  suspendedEvent: "40000000-0000-4000-8000-000000000508",
  missingEvent: "49999999-9999-4999-8999-999999999999",
  mod1Short: "50000000-0000-4000-8000-000000000001",
  mod2Long: "50000000-0000-4000-8000-000000000002",
  modOtherEvent: "50000000-0000-4000-8000-000000000008",
  modMissing: "59999999-9999-4999-8999-999999999999",
  tier1: "60000000-0000-4000-8000-000000000001",
  tier2: "60000000-0000-4000-8000-000000000002",
  regSeedConfirmed: "70000000-0000-4000-8000-000000000003",
  regFormula: "70000000-0000-4000-8000-000000000611",
  regSummer: "70000000-0000-4000-8000-000000000612",
  regPending: "70000000-0000-4000-8000-000000000613",
  regTieBreakA: "70000000-0000-4000-8000-000000000614",
  regTieBreakB: "70000000-0000-4000-8000-000000000615",
  regDraft: "70000000-0000-4000-8000-000000000616",
  regOrphan: "70000000-0000-4000-8000-000000000617",
  regAnonymized: "70000000-0000-4000-8000-000000000618",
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

function getReq(reqPath: string, correlationId: string): Request {
  return new Request(`${APP_URL}${reqPath}`, {
    method: "GET",
    headers: { "x-correlation-id": correlationId },
  });
}

function overridesFor(
  actor: AuthenticatedActorContext | ReturnType<typeof createAnonymousActorContext>,
  rateLimiter = createInMemoryRateLimiter(),
  executorOverride?: DbExecutor,
) {
  const executor = executorOverride ?? sharedExecutor!;
  return {
    actor,
    organizationRepository: createPgOrganizationRepository(sharedExecutor!),
    organizerEventsRepository: createPgOrganizerEventsRepository(sharedExecutor!),
    participantsCsvRepository: createPgParticipantsCsvRepository(executor),
    rateLimiter,
    appUrl: APP_URL,
    appEnv: "test",
    nowUtc: REFERENCE_NOW,
  };
}

async function readCsvResult(result: OrganizerOpsCsvRouteResult): Promise<{
  readonly bytes: Uint8Array;
  readonly text: string;
  readonly rows: string[][];
}> {
  if (result.kind !== "csv") {
    throw new Error(`Expected CSV response, received error ${result.status}`);
  }
  const reader = result.stream.getReader();
  const chunks: Uint8Array[] = [];
  while (true) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    chunks.push(value);
  }
  const totalLen = chunks.reduce((acc, c) => acc + c.byteLength, 0);
  const bytes = new Uint8Array(totalLen);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  return { bytes, text, rows: parseRfc4180Csv(text) };
}

function parseRfc4180Csv(input: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;

  for (let i = 0; i < input.length; i += 1) {
    const ch = input.charAt(i);
    if (inQuotes) {
      if (ch === '"') {
        if (input.charAt(i + 1) === '"') {
          cell += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\r" && input.charAt(i + 1) === "\n") {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
      i += 1;
    } else {
      cell += ch;
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

async function fetchAuditLogsByCorrelation(correlationId: string): Promise<
  readonly {
    readonly action: string;
    readonly resource_type: string;
    readonly resource_id: string;
    readonly organization_id: string;
    readonly actor_id: string;
    readonly actor_role: string;
    readonly metadata_safe: Record<string, unknown>;
  }[]
> {
  return withSystemBypassTx(
    {
      scope: "MIGRATION_OR_SEED",
      correlationId,
      reason: "Verify audit_logs state for P5-008 CSV export integration test.",
    },
    async (tx) => {
      const res = await tx.query<{
        readonly action: string;
        readonly resource_type: string;
        readonly resource_id: string;
        readonly organization_id: string;
        readonly actor_id: string;
        readonly actor_role: string;
        readonly metadata_safe: Record<string, unknown>;
      }>(
        `SELECT action, resource_type, resource_id, organization_id, actor_id, actor_role, metadata_safe
           FROM public.audit_logs
          WHERE correlation_id = $1::uuid
          ORDER BY created_at_utc ASC, id ASC`,
        [correlationId],
      );
      return res.rows;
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
      correlationId: "d5080000-0000-4000-8000-000000000099",
      reason: "Seed synthetic P5-008 CSV export rows (BR-01, NT-08, DST, RBAC, suspended org).",
    },
    async (tx) => {
      const nowIso = REFERENCE_NOW.toISOString();

      await tx.query(
        `INSERT INTO public.organizations
           (id, slug, display_name, region, municipality, public_description, public_contact_email, status)
         VALUES
           ($1::uuid, 'club-suspendido-p508', 'Club Suspendido Demo', 'Comunidad de Madrid', 'Madrid', 'Organización sintética suspendida.', 'suspendido.p508@oak-demo.invalid', 'SUSPENDED')`,
        [IDS.orgSuspended],
      );

      await tx.query(
        `INSERT INTO public.events
           (id, organization_id, slug, title, discipline, status, region, municipality, location_name, starts_at_utc, registration_closes_at_utc, timezone, regulation_summary, cancellation_policy_summary, public_contact_email)
         VALUES
           ($1::uuid, $2::uuid, 'evento-suspendido-p508', 'Evento Suspendido P508', 'running', 'PUBLISHED', 'Comunidad de Madrid', 'Madrid', 'Parque Sintético', '2027-07-01T08:00:00Z', '2027-06-28T21:59:59Z', 'Europe/Madrid', 'Reglamento.', 'Cancelación.', 'evento.susp.p508@oak-demo.invalid')`,
        [IDS.suspendedEvent, IDS.orgSuspended],
      );

      const users: readonly [string, string][] = [
        [IDS.org1Manager, "org1.manager.p508@oak-demo.invalid"],
        [IDS.org1Viewer, "org1.viewer.p508@oak-demo.invalid"],
        [IDS.org2Manager, "org2.manager.p508@oak-demo.invalid"],
        [IDS.org1RevokedAndOrg2Active, "org1.revoked.org2.active.p508@oak-demo.invalid"],
        [IDS.suspendedOrgOwner, "susp.owner.p508@oak-demo.invalid"],
        [IDS.suspendedAndOrg2Active, "susp.org2.p508@oak-demo.invalid"],
        [IDS.athleteFormula, "corredor.formula.p508@oak-demo.invalid"],
        [IDS.athleteSummer, "corredor.verano.p508@oak-demo.invalid"],
        [IDS.athletePending, "corredor.pendiente.p508@oak-demo.invalid"],
        [IDS.athleteCancelled, "corredor.cancelado.p508@oak-demo.invalid"],
        [IDS.athleteDraft, "corredor.borrador.p508@oak-demo.invalid"],
        [IDS.athleteOrphan, "corredor.huerfano.p508@oak-demo.invalid"],
        [IDS.athleteAnonymized, "real.not.leaked.p508@oak-demo.invalid"],
      ];
      for (const [id, email] of users) {
        await tx.query(
          `INSERT INTO public.users (id, email, platform_role, email_verified_at_utc, mfa_enabled)
           VALUES ($1::uuid, $2, 'ATHLETE', $3::timestamptz, false)`,
          [id, email, nowIso],
        );
      }

      await tx.query(
        `INSERT INTO public.organization_memberships
           (id, organization_id, user_id, org_role, status, accepted_at_utc, revoked_at_utc)
         VALUES
           ('30000000-0000-4000-8000-000000000601'::uuid, $1::uuid, $3::uuid, 'ORG_MANAGER', 'ACTIVE', $9::timestamptz, NULL),
           ('30000000-0000-4000-8000-000000000602'::uuid, $1::uuid, $4::uuid, 'ORG_VIEWER', 'ACTIVE', $9::timestamptz, NULL),
           ('30000000-0000-4000-8000-000000000603'::uuid, $2::uuid, $5::uuid, 'ORG_MANAGER', 'ACTIVE', $9::timestamptz, NULL),
           ('30000000-0000-4000-8000-000000000604'::uuid, $1::uuid, $6::uuid, 'ORG_MANAGER', 'REVOKED', $9::timestamptz, $9::timestamptz),
           ('30000000-0000-4000-8000-000000000605'::uuid, $2::uuid, $6::uuid, 'ORG_OWNER', 'ACTIVE', $9::timestamptz, NULL),
           ('30000000-0000-4000-8000-000000000606'::uuid, $10::uuid, $7::uuid, 'ORG_OWNER', 'ACTIVE', $9::timestamptz, NULL),
           ('30000000-0000-4000-8000-000000000607'::uuid, $10::uuid, $8::uuid, 'ORG_OWNER', 'ACTIVE', $9::timestamptz, NULL),
           ('30000000-0000-4000-8000-000000000608'::uuid, $2::uuid, $8::uuid, 'ORG_OWNER', 'ACTIVE', $9::timestamptz, NULL)`,
        [
          IDS.org1,
          IDS.org2,
          IDS.org1Manager,
          IDS.org1Viewer,
          IDS.org2Manager,
          IDS.org1RevokedAndOrg2Active,
          IDS.suspendedOrgOwner,
          IDS.suspendedAndOrg2Active,
          nowIso,
          IDS.orgSuspended,
        ],
      );

      // Summer confirmed row (oldest confirmed_at_utc, DST +02:00)
      await tx.query(
        `INSERT INTO public.registrations
           (id, registration_code, user_id, event_id, event_modality_id, price_tier_id, status, unit_amount_cents, fee_cents, total_cents, currency, confirmed_at_utc, created_at_utc, updated_at_utc)
         VALUES
           ($1::uuid, 'OAK-P508-SUMM', $2::uuid, $3::uuid, $4::uuid, $5::uuid, 'CONFIRMED', 2800, 200, 3000, 'EUR', '2026-07-15T10:30:00Z', '2026-07-15T10:20:00Z', '2026-07-15T10:30:00Z')`,
        [IDS.regSummer, IDS.athleteSummer, IDS.org1PublishedEvent, IDS.mod2Long, IDS.tier2],
      );
      await tx.query(
        `INSERT INTO public.registration_participants
           (id, registration_id, full_name, email, birth_date, phone, emergency_contact, club_or_team)
         VALUES
           ('90000000-0000-4000-8000-000000000612'::uuid, $1::uuid, 'Lucía Peñalara, "Demo"', 'lucia.verano@oak-demo.invalid', '1991-04-12', '+34611000612', 'Ana +34611000912', 'Club Guadarrama')`,
        [IDS.regSummer],
      );
      await tx.query(
        `INSERT INTO public.payments
           (id, registration_id, provider, mode, status, amount_cents, currency, idempotency_key, provider_checkout_session_id, provider_payment_intent_id, created_at_utc, succeeded_at_utc)
         VALUES
           ('80000000-0000-4000-8000-000000000612'::uuid, $1::uuid, 'stripe_test', 'test', 'SUCCEEDED', 3000, 'EUR', 'reg:p508:summ:attempt:1', 'cs_test_secret_p508', 'pi_test_secret_p508', '2026-07-15T10:25:00Z', '2026-07-15T10:30:00Z')`,
        [IDS.regSummer],
      );

      // Winter confirmed row with NT-08 formula injection vectors in participant fields
      await tx.query(
        `INSERT INTO public.registrations
           (id, registration_code, user_id, event_id, event_modality_id, price_tier_id, status, unit_amount_cents, fee_cents, total_cents, currency, confirmed_at_utc, created_at_utc, updated_at_utc)
         VALUES
           ($1::uuid, 'OAK-P508-FORM', $2::uuid, $3::uuid, $4::uuid, $5::uuid, 'CONFIRMED', 2200, 150, 2350, 'EUR', '2026-12-22T10:00:00Z', '2026-12-22T09:50:00Z', '2026-12-22T10:00:00Z')`,
        [IDS.regFormula, IDS.athleteFormula, IDS.org1PublishedEvent, IDS.mod1Short, IDS.tier1],
      );
      await tx.query(
        `INSERT INTO public.registration_participants
           (id, registration_id, full_name, email, birth_date, phone, emergency_contact, club_or_team)
         VALUES
           ('90000000-0000-4000-8000-000000000611'::uuid, $1::uuid, '=HYPERLINK("https://evil.invalid","X")', 'formula.p508@oak-demo.invalid', '1989-01-05', '+34600000000', E'\\t=CMD|calc', E'\\u00A0+CLUB-INJ')`,
        [IDS.regFormula],
      );

      // Anonymized BR-01 row (intentionally contains stale PII text to verify defensive masking!)
      await tx.query(
        `INSERT INTO public.registrations
           (id, registration_code, user_id, event_id, event_modality_id, price_tier_id, status, unit_amount_cents, fee_cents, total_cents, currency, confirmed_at_utc, created_at_utc, updated_at_utc)
         VALUES
           ($1::uuid, 'OAK-P508-ANON', $2::uuid, $3::uuid, $4::uuid, $5::uuid, 'CONFIRMED', 2200, 150, 2350, 'EUR', '2026-12-25T10:00:00Z', '2026-12-25T09:40:00Z', '2026-12-26T10:00:00Z')`,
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
           (id, registration_id, full_name, email, phone, emergency_contact, club_or_team, anonymized_at_utc)
         VALUES
           ('90000000-0000-4000-8000-000000000618'::uuid, $1::uuid, 'Stale Nombre Anon', 'stale.anon@oak-demo.invalid', '+34699000000', 'Stale Emergencia', 'Stale Club', '2026-12-26T10:00:00Z')`,
        [IDS.regAnonymized],
      );

      // PENDING_PAYMENT and tie-break CANCELLED (confirmed_at_utc NULL -> sorted LAST, created_at ASC, id ASC)
      await tx.query(
        `INSERT INTO public.registrations
           (id, registration_code, user_id, event_id, event_modality_id, price_tier_id, status, unit_amount_cents, fee_cents, total_cents, currency, reserved_until_utc, confirmed_at_utc, created_at_utc, updated_at_utc)
         VALUES
           ($1::uuid, 'OAK-P508-PEND', $2::uuid, $3::uuid, $4::uuid, $5::uuid, 'PENDING_PAYMENT', 2200, 150, 2350, 'EUR', '2026-12-30T10:15:00Z', NULL, '2026-12-28T10:00:00Z', '2026-12-28T10:00:00Z'),
           ($6::uuid, 'OAK-P508-TB02', $7::uuid, $3::uuid, $4::uuid, $5::uuid, 'CANCELLED', 2200, 150, 2350, 'EUR', NULL, NULL, '2026-12-19T08:00:00Z', '2026-12-19T08:05:00Z'),
           ($8::uuid, 'OAK-P508-TB01', $7::uuid, $3::uuid, $4::uuid, $5::uuid, 'CANCELLED', 2200, 150, 2350, 'EUR', NULL, NULL, '2026-12-19T08:00:00Z', '2026-12-19T08:05:00Z')`,
        [
          IDS.regPending,
          IDS.athletePending,
          IDS.org1PublishedEvent,
          IDS.mod1Short,
          IDS.tier1,
          IDS.regTieBreakB,
          IDS.athleteCancelled,
          IDS.regTieBreakA,
        ],
      );
      await tx.query(
        `INSERT INTO public.registration_participants
           (id, registration_id, full_name, email, phone, emergency_contact, club_or_team)
         VALUES
           ('90000000-0000-4000-8000-000000000613'::uuid, $1::uuid, '  =1', 'pend.p508@oak-demo.invalid', NULL, E'\\r@foo', E'\\n-1'),
           ('90000000-0000-4000-8000-000000000614'::uuid, $2::uuid, 'TieBreak A', 'tiea.p508@oak-demo.invalid', NULL, NULL, NULL),
           ('90000000-0000-4000-8000-000000000615'::uuid, $3::uuid, 'TieBreak B', 'tieb.p508@oak-demo.invalid', NULL, NULL, NULL)`,
        [IDS.regPending, IDS.regTieBreakA, IDS.regTieBreakB],
      );

      // DRAFT with participant row -> MUST be excluded
      await tx.query(
        `INSERT INTO public.registrations
           (id, registration_code, user_id, event_id, event_modality_id, price_tier_id, status, unit_amount_cents, fee_cents, total_cents, currency, draft_expires_at_utc, created_at_utc, updated_at_utc)
         VALUES
           ($1::uuid, 'OAK-P508-DRFT', $2::uuid, $3::uuid, $4::uuid, $5::uuid, 'DRAFT', 2200, 150, 2350, 'EUR', '2027-01-06T10:00:00Z', '2026-12-29T10:00:00Z', '2026-12-29T10:00:00Z')`,
        [IDS.regDraft, IDS.athleteDraft, IDS.org1PublishedEvent, IDS.mod1Short, IDS.tier1],
      );
      await tx.query(
        `INSERT INTO public.registration_participants (id, registration_id, full_name, email)
         VALUES ('90000000-0000-4000-8000-000000000616'::uuid, $1::uuid, 'Borrador Excluido', 'borrador.excl.p508@oak-demo.invalid')`,
        [IDS.regDraft],
      );

      // Orphan CONFIRMED without participant row -> MUST be excluded
      await tx.query(
        `INSERT INTO public.registrations
           (id, registration_code, user_id, event_id, event_modality_id, price_tier_id, status, unit_amount_cents, fee_cents, total_cents, currency, confirmed_at_utc, created_at_utc, updated_at_utc)
         VALUES
           ($1::uuid, 'OAK-P508-ORPH', $2::uuid, $3::uuid, $4::uuid, $5::uuid, 'CONFIRMED', 2200, 150, 2350, 'EUR', '2026-12-29T11:00:00Z', '2026-12-29T10:50:00Z', '2026-12-29T11:00:00Z')`,
        [IDS.regOrphan, IDS.athleteOrphan, IDS.org1PublishedEvent, IDS.mod1Short, IDS.tier1],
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

describe("organizer-csv-export integration (PGlite FORCE RLS)", () => {
  it("contains zero bypass, SELECT *, users join, privateOps, payments or forbidden PII columns in P5-008 source", () => {
    const files = [
      fs.readFileSync("src/modules/organizer-ops/domain/participants-csv.ts", "utf8"),
      fs.readFileSync("src/modules/organizer-ops/application/export-participants-csv.ts", "utf8"),
      fs.readFileSync(
        "src/modules/organizer-ops/infrastructure/participants-csv-repository.ts",
        "utf8",
      ),
      fs.readFileSync(
        "src/app/api/v1/pro/events/[eventId]/participants/export.csv/route.ts",
        "utf8",
      ),
    ];
    for (const content of files) {
      expect(content).not.toContain("admin-client");
      expect(content).not.toContain("withSystemBypassTx");
      expect(content).not.toContain("SELECT *");
      expect(content).not.toContain("public.users");
      expect(content).not.toContain("event_private_ops");
      expect(content).not.toContain("public.payments");
      expect(content).not.toContain("birth_date");
      expect(content).not.toContain("document_type");
      expect(content).not.toContain("document_number");
      expect(content).not.toContain("r.user_id");
    }
  });

  it("exports strict RFC 4180 UTF-8 CSV (no BOM, CRLF), NT-08 neutralization, BR-01 projection, DST offsets and exactly 1 AuditLog", async () => {
    const stdoutSpy = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    const owner = actorFor(IDS.org1Owner, [{ organizationId: IDS.org1, orgRole: "ORG_OWNER" }]);
    const manager = actorFor(IDS.org1Manager, [
      { organizationId: IDS.org1, orgRole: "ORG_MANAGER" },
    ]);

    const res = await executeExportEventParticipantsCsvRoute(
      getReq(
        `/api/v1/pro/events/${IDS.org1PublishedEvent}/participants/export.csv`,
        CORR.ownerExport,
      ),
      IDS.org1PublishedEvent,
      overridesFor(owner),
    );
    expect(res.kind).toBe("csv");
    expect(res.status).toBe(200);
    expect(res.headers["Content-Type"]).toBe("text/csv; charset=utf-8");
    expect(res.headers["Content-Disposition"]).toMatch(
      /^attachment; filename="participantes-[a-z0-9-]+\.csv"$/,
    );
    expect(res.headers["Cache-Control"]).toBe("no-store");
    expect(res.headers["X-Content-Type-Options"]).toBe("nosniff");
    expect(res.headers.Vary).toBe("Cookie");
    expect(res.headers["x-correlation-id"]).toBe(CORR.ownerExport);
    expect(res.headers["x-oak-correlation-id"]).toBe(CORR.ownerExport);

    const parsed = await readCsvResult(res);
    // UTF-8 without BOM
    expect(parsed.bytes.slice(0, 3)).not.toEqual(new Uint8Array([0xef, 0xbb, 0xbf]));
    expect(parsed.text.includes("\uFEFF")).toBe(false);
    expect(parsed.text.endsWith(CSV_CRLF)).toBe(true);
    expect(parsed.rows[0]).toEqual([...CSV_EXPORT_HEADERS]);
    // 1 header + 7 non-DRAFT joined rows (seed + summer + formula + anonymized + tieA + tieB + pending)
    expect(parsed.rows).toHaveLength(8);

    const codes = parsed.rows.slice(1).map((r) => r[0]);
    expect(codes).toEqual([
      "OAK-P508-SUMM",
      "OAK-DEMO-2027-0003",
      "OAK-P508-FORM",
      "OAK-P508-ANON",
      "OAK-P508-TB01",
      "OAK-P508-TB02",
      "OAK-P508-PEND",
    ]);

    // Summer row DST +02:00 and RFC 4180 quotes/commas/Unicode
    const summerRow = parsed.rows[1]!;
    expect(summerRow[3]).toBe('Lucía Peñalara, "Demo"');
    expect(summerRow[6]).toBe("'+34611000612");
    expect(summerRow[8]).toBe("3000");
    expect(summerRow[9]).toBe("EUR");
    expect(summerRow[10]).toBe("2026-07-15T12:30:00+02:00");
    expect(summerRow[11]).toBe("");

    // NT-08 formula vectors
    const formulaRow = parsed.rows[3]!;
    expect(formulaRow[3]).toBe(`'=HYPERLINK("https://evil.invalid","X")`);
    expect(formulaRow[5]).toBe("'\u00A0+CLUB-INJ");
    expect(formulaRow[6]).toBe("'+34600000000");
    expect(formulaRow[7]).toBe("'\t=CMD|calc");
    expect(formulaRow[10]).toBe("2026-12-22T11:00:00+01:00");

    // BR-01 defensive anonymized projection
    const anonRow = parsed.rows[4]!;
    expect(anonRow[3]).toBe("Participante Anonimizado");
    expect(anonRow[4]).toBe(`deleted-${IDS.regAnonymized}@anon.oak.invalid`);
    expect(anonRow[5]).toBe("");
    expect(anonRow[6]).toBe("");
    expect(anonRow[7]).toBe("");
    expect(anonRow[10]).toBe("2026-12-25T11:00:00+01:00");
    expect(anonRow[11]).toBe("2026-12-26T11:00:00+01:00");

    // Leading spaces / \r / \n formula vectors
    const pendingRow = parsed.rows[7]!;
    expect(pendingRow[3]).toBe("'  =1");
    expect(pendingRow[5]).toBe("'\n-1");
    expect(pendingRow[7]).toBe("'\r@foo");
    expect(pendingRow[10]).toBe("");

    // Zero sensitive leakage
    expect(parsed.text).not.toContain("real.not.leaked.p508@oak-demo.invalid");
    expect(parsed.text).not.toContain("stale.anon@oak-demo.invalid");
    expect(parsed.text).not.toContain("Stale Nombre Anon");
    expect(parsed.text).not.toContain("1991-04-12");
    expect(parsed.text).not.toContain("cs_test_secret_p508");
    expect(parsed.text).not.toContain("pi_test_secret_p508");
    expect(parsed.text).not.toContain("borrador.excl.p508@oak-demo.invalid");
    expect(parsed.text).not.toContain("OAK-P508-ORPH");

    // Zero PII in logs
    const logs = stdoutSpy.mock.calls.map(([chunk]) => String(chunk)).join("\n");
    expect(logs).toContain("organizer_ops.participants.exported_csv");
    expect(logs).not.toContain("lucia.verano@oak-demo.invalid");
    expect(logs).not.toContain("formula.p508@oak-demo.invalid");
    expect(logs).not.toContain("+34611000612");

    // Exactly 1 AuditLog for ORG_OWNER
    const ownerAudits = await fetchAuditLogsByCorrelation(CORR.ownerExport);
    expect(ownerAudits).toHaveLength(1);
    expect(ownerAudits[0]).toMatchObject({
      action: "PARTICIPANTS_EXPORTED_CSV",
      resource_type: "Event",
      resource_id: IDS.org1PublishedEvent,
      organization_id: IDS.org1,
      actor_id: IDS.org1Owner,
      actor_role: "ORG_OWNER",
      metadata_safe: {
        flow: "participants_csv_export",
        rowCount: 7,
        hasModalityFilter: false,
        statusFilter: "ALL_NON_DRAFT",
        format: "rfc4180_utf8",
      },
    });

    // ORG_MANAGER parity + separate AuditLog
    const managerRes = await executeExportEventParticipantsCsvRoute(
      getReq(
        `/api/v1/pro/events/${IDS.org1PublishedEvent}/participants/export.csv`,
        CORR.managerExport,
      ),
      IDS.org1PublishedEvent,
      overridesFor(manager),
    );
    expect(managerRes.status).toBe(200);
    const managerParsed = await readCsvResult(managerRes);
    expect(managerParsed.text).toBe(parsed.text);
    const managerAudits = await fetchAuditLogsByCorrelation(CORR.managerExport);
    expect(managerAudits).toHaveLength(1);
    expect(managerAudits[0]?.actor_role).toBe("ORG_MANAGER");
  });

  it("supports estado/modalidadId filters, anti-enumeration 200 header-only + AuditLog, and strict 422/400 validation with 0 AuditLog", async () => {
    const owner = actorFor(IDS.org1Owner, [{ organizationId: IDS.org1, orgRole: "ORG_OWNER" }]);

    const confirmedRes = await executeExportEventParticipantsCsvRoute(
      getReq(
        `/api/v1/pro/events/${IDS.org1PublishedEvent}/participants/export.csv?estado=CONFIRMED`,
        CORR.filteredConfirmed,
      ),
      IDS.org1PublishedEvent,
      overridesFor(owner),
    );
    expect(confirmedRes.status).toBe(200);
    const confirmedCsv = await readCsvResult(confirmedRes);
    expect(confirmedCsv.rows).toHaveLength(5);
    expect((await fetchAuditLogsByCorrelation(CORR.filteredConfirmed))[0]?.metadata_safe).toEqual({
      flow: "participants_csv_export",
      rowCount: 4,
      hasModalityFilter: false,
      statusFilter: "CONFIRMED",
      format: "rfc4180_utf8",
    });

    const mod2Res = await executeExportEventParticipantsCsvRoute(
      getReq(
        `/api/v1/pro/events/${IDS.org1PublishedEvent}/participants/export.csv?modalidadId=${IDS.mod2Long}`,
        CORR.filteredMod2,
      ),
      IDS.org1PublishedEvent,
      overridesFor(owner),
    );
    const mod2Csv = await readCsvResult(mod2Res);
    expect(mod2Csv.rows).toHaveLength(2);
    expect(mod2Csv.rows[1]?.[0]).toBe("OAK-P508-SUMM");
    expect((await fetchAuditLogsByCorrelation(CORR.filteredMod2))[0]?.metadata_safe).toEqual({
      flow: "participants_csv_export",
      rowCount: 1,
      hasModalityFilter: true,
      statusFilter: "ALL_NON_DRAFT",
      format: "rfc4180_utf8",
    });

    for (const [modId, corrId] of [
      [IDS.modOtherEvent, CORR.filteredOtherMod],
      [IDS.modMissing, CORR.filteredMissingMod],
    ] as const) {
      const emptyRes = await executeExportEventParticipantsCsvRoute(
        getReq(
          `/api/v1/pro/events/${IDS.org1PublishedEvent}/participants/export.csv?modalidadId=${modId}`,
          corrId,
        ),
        IDS.org1PublishedEvent,
        overridesFor(owner),
      );
      expect(emptyRes.status).toBe(200);
      const emptyCsv = await readCsvResult(emptyRes);
      expect(emptyCsv.rows).toEqual([[...CSV_EXPORT_HEADERS]]);
      const audits = await fetchAuditLogsByCorrelation(corrId);
      expect(audits).toHaveLength(1);
      expect(audits[0]?.metadata_safe).toEqual({
        flow: "participants_csv_export",
        rowCount: 0,
        hasModalityFilter: true,
        statusFilter: "ALL_NON_DRAFT",
        format: "rfc4180_utf8",
      });
    }

    const badCases: readonly [string, number][] = [
      ["?estado=DRAFT", 422],
      ["?estado=INVALID", 422],
      ["?unknown=1", 422],
      ["?estado=CONFIRMED&estado=REFUNDED", 422],
      ["?modalidadId=not-a-uuid", 422],
      ["?__proto__=1", 400],
      ["?constructor=1", 400],
      ["?prototype=1", 400],
    ];
    for (const [qs, expectedStatus] of badCases) {
      const badRes = await executeExportEventParticipantsCsvRoute(
        getReq(
          `/api/v1/pro/events/${IDS.org1PublishedEvent}/participants/export.csv${qs}`,
          CORR.validationFail,
        ),
        IDS.org1PublishedEvent,
        overridesFor(owner),
      );
      expect(badRes.kind).toBe("error");
      expect(badRes.status).toBe(expectedStatus);
    }
    expect(await fetchAuditLogsByCorrelation(CORR.validationFail)).toHaveLength(0);
  });

  it("enforces NT-01/NT-03/NT-14/D1-10 RBAC denials with 0 AuditLog, rate limit 429, >10_000 422 and AuditLog fail-closed rollback", async () => {
    const anon = await executeExportEventParticipantsCsvRoute(
      getReq(
        `/api/v1/pro/events/${IDS.org1PublishedEvent}/participants/export.csv`,
        CORR.deniedBatch,
      ),
      IDS.org1PublishedEvent,
      overridesFor(createAnonymousActorContext()),
    );
    expect(anon.status).toBe(401);

    const denied403: readonly AuthenticatedActorContext[] = [
      actorFor(IDS.org1Viewer, [{ organizationId: IDS.org1, orgRole: "ORG_VIEWER" }]),
      actorFor(IDS.adminMfa, [], "ADMIN"),
      actorFor(IDS.athleteA),
      actorFor(IDS.org1Invited),
      actorFor(IDS.org1Revoked),
      actorFor(IDS.org1RevokedAndOrg2Active, [{ organizationId: IDS.org2, orgRole: "ORG_OWNER" }]),
      actorFor(IDS.org2Owner, [{ organizationId: IDS.org2, orgRole: "ORG_OWNER" }]),
      actorFor(IDS.org2Manager, [{ organizationId: IDS.org2, orgRole: "ORG_MANAGER" }]),
      actorFor(IDS.org2Viewer, [{ organizationId: IDS.org2, orgRole: "ORG_VIEWER" }]),
      actorFor(IDS.suspendedOrgOwner, [{ organizationId: IDS.orgSuspended, orgRole: "ORG_OWNER" }]),
      actorFor(IDS.suspendedAndOrg2Active, [
        { organizationId: IDS.orgSuspended, orgRole: "ORG_OWNER" },
        { organizationId: IDS.org2, orgRole: "ORG_OWNER" },
      ]),
    ];

    for (const actor of denied403) {
      const targetEvent =
        actor.userId === IDS.suspendedOrgOwner || actor.userId === IDS.suspendedAndOrg2Active
          ? IDS.suspendedEvent
          : IDS.org1PublishedEvent;
      const res = await executeExportEventParticipantsCsvRoute(
        getReq(`/api/v1/pro/events/${targetEvent}/participants/export.csv`, CORR.deniedBatch),
        targetEvent,
        overridesFor(actor),
      );
      expect(res.kind).toBe("error");
      expect(res.status).toBe(403);
    }

    const org2Owner = actorFor(IDS.org2Owner, [{ organizationId: IDS.org2, orgRole: "ORG_OWNER" }]);
    const crossTenantDraft = await executeExportEventParticipantsCsvRoute(
      getReq(`/api/v1/pro/events/${IDS.org1DraftEvent}/participants/export.csv`, CORR.deniedBatch),
      IDS.org1DraftEvent,
      overridesFor(org2Owner),
    );
    expect(crossTenantDraft.status).toBe(404);

    const org1Owner = actorFor(IDS.org1Owner, [{ organizationId: IDS.org1, orgRole: "ORG_OWNER" }]);
    const missing = await executeExportEventParticipantsCsvRoute(
      getReq(`/api/v1/pro/events/${IDS.missingEvent}/participants/export.csv`, CORR.deniedBatch),
      IDS.missingEvent,
      overridesFor(org1Owner),
    );
    expect(missing.status).toBe(404);

    const malformed = await executeExportEventParticipantsCsvRoute(
      getReq(`/api/v1/pro/events/not-a-uuid/participants/export.csv`, CORR.deniedBatch),
      "not-a-uuid",
      overridesFor(org1Owner),
    );
    expect(malformed.status).toBe(400);

    const suspendedRepo = await createPgParticipantsCsvRepository(
      sharedExecutor!,
    ).exportEventParticipantsCsv({
      actorUserId: IDS.suspendedOrgOwner,
      actorRole: "ORG_OWNER",
      organizationId: IDS.orgSuspended,
      eventId: IDS.suspendedEvent,
      correlationId: CORR.deniedBatch,
      nowUtc: REFERENCE_NOW,
    });
    expect(suspendedRepo).toBeNull();
    expect(await fetchAuditLogsByCorrelation(CORR.deniedBatch)).toHaveLength(0);

    // Rate limit pro-csv-export-10per5m: ORG_VIEWER 403 must NOT consume ORG_OWNER quota
    const rl = createInMemoryRateLimiter();
    const viewer = actorFor(IDS.org1Viewer, [{ organizationId: IDS.org1, orgRole: "ORG_VIEWER" }]);
    const viewerDenied = await executeExportEventParticipantsCsvRoute(
      getReq(
        `/api/v1/pro/events/${IDS.org1PublishedEvent}/participants/export.csv`,
        CORR.rateLimit,
      ),
      IDS.org1PublishedEvent,
      overridesFor(viewer, rl),
    );
    expect(viewerDenied.status).toBe(403);

    for (let i = 0; i < 10; i += 1) {
      const ok = await executeExportEventParticipantsCsvRoute(
        getReq(
          `/api/v1/pro/events/${IDS.org1PublishedEvent}/participants/export.csv`,
          CORR.rateLimit,
        ),
        IDS.org1PublishedEvent,
        overridesFor(org1Owner, rl),
      );
      expect(ok.status).toBe(200);
    }
    const limited = await executeExportEventParticipantsCsvRoute(
      getReq(
        `/api/v1/pro/events/${IDS.org1PublishedEvent}/participants/export.csv`,
        CORR.rateLimit,
      ),
      IDS.org1PublishedEvent,
      overridesFor(org1Owner, rl),
    );
    expect(limited.kind).toBe("error");
    expect(limited.status).toBe(429);
    expect(Number(limited.headers["Retry-After"])).toBeGreaterThanOrEqual(1);
    expect(limited.headers["Cache-Control"]).toBe("no-store");
    expect(await fetchAuditLogsByCorrelation(CORR.rateLimit)).toHaveLength(10);

    // > 10_000 boundary via wrapping real executor
    const overflowExecutor: DbExecutor = {
      driver: "pglite",
      query: (sql, params) => sharedExecutor!.query(sql, params),
      close: () => sharedExecutor!.close(),
      transaction: async <T>(fn: (tx: DbTransaction) => Promise<T>): Promise<T> =>
        sharedExecutor!.transaction(async (realTx) =>
          fn({
            async query<R extends QueryResultRow = QueryResultRow>(
              sql: string,
              params?: readonly unknown[],
            ) {
              if (sql.includes("FROM public.registrations r")) {
                const fakeRows = Array.from({ length: MAX_CSV_EXPORT_ROWS + 1 }, (_, idx) => ({
                  registration_id: IDS.regSummer,
                  registration_code: `OAK-OVER-${idx}`,
                  modality_name: "Trail 21K",
                  status: "CONFIRMED",
                  full_name: "Synth",
                  email: "synth@oak-demo.invalid",
                  club_or_team: null,
                  phone: null,
                  emergency_contact: null,
                  total_cents: 1000,
                  currency: "EUR",
                  confirmed_at_utc: REFERENCE_NOW,
                  anonymized_at_utc: null,
                }));
                return { rows: fakeRows as unknown as R[], rowCount: fakeRows.length };
              }
              return realTx.query<R>(sql, params);
            },
          }),
        ),
    };
    const overflowRes = await executeExportEventParticipantsCsvRoute(
      getReq(
        `/api/v1/pro/events/${IDS.org1PublishedEvent}/participants/export.csv`,
        CORR.limitExceeded,
      ),
      IDS.org1PublishedEvent,
      overridesFor(org1Owner, createInMemoryRateLimiter(), overflowExecutor),
    );
    expect(overflowRes.kind).toBe("error");
    expect(overflowRes.status).toBe(422);
    if (overflowRes.kind === "error") {
      expect((overflowRes.body as { readonly code: string }).code).toBe(
        "CSV_EXPORT_LIMIT_EXCEEDED",
      );
    }
    expect(await fetchAuditLogsByCorrelation(CORR.limitExceeded)).toHaveLength(0);

    // Fail-closed AuditLog failure rollback: no CSV delivered, 0 AuditLog persisted
    const failingAuditExecutor: DbExecutor = {
      driver: "pglite",
      query: (sql, params) => sharedExecutor!.query(sql, params),
      close: () => sharedExecutor!.close(),
      transaction: async <T>(fn: (tx: DbTransaction) => Promise<T>): Promise<T> =>
        sharedExecutor!.transaction(async (realTx) =>
          fn({
            async query<R extends QueryResultRow = QueryResultRow>(
              sql: string,
              params?: readonly unknown[],
            ) {
              if (sql.includes("INSERT INTO public.audit_logs")) {
                throw new Error("Simulated audit_logs write failure");
              }
              return realTx.query<R>(sql, params);
            },
          }),
        ),
    };
    const auditFailRes = await executeExportEventParticipantsCsvRoute(
      getReq(
        `/api/v1/pro/events/${IDS.org1PublishedEvent}/participants/export.csv`,
        CORR.auditFail,
      ),
      IDS.org1PublishedEvent,
      overridesFor(org1Owner, createInMemoryRateLimiter(), failingAuditExecutor),
    );
    expect(auditFailRes.kind).toBe("error");
    expect(auditFailRes.status).toBe(500);
    expect(await fetchAuditLogsByCorrelation(CORR.auditFail)).toHaveLength(0);
  });
});
