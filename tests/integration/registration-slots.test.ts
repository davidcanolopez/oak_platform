import { PGlite } from "@electric-sql/pglite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { listMigrationFiles } from "../../scripts/db/with-ephemeral-pg";
import { inspectAuditMetadataViolations } from "@/modules/audit-observability";
import {
  buildAuthenticatedActorContext,
  createAnonymousActorContext,
  createInMemoryRateLimiter,
  type AuthenticatedActorContext,
} from "@/modules/identity";
import {
  createPgRegistrationRepository,
  executeCancelRegistrationRoute,
  executeConfirmFreeRegistrationRoute,
  releaseExpiredPendingRegistrationInTx,
  releaseOwnExpiredPendingRegistration,
  reserveRegistrationSlot,
  resetRegistrationRateLimiterForTests,
} from "@/modules/registration";
import { OakErrorEnvelopeSchema } from "@/shared/contracts/http-errors";
import {
  RegistrationDetailResponseSchema,
  type RegistrationDetailResponse,
} from "@/shared/contracts/registration";
import {
  createPgliteDbExecutor,
  withRlsContext,
  type DbExecutor,
} from "@/shared/infrastructure/db";
import { withSystemBypassTx } from "@/shared/infrastructure/db/admin-client";

const APP_URL = "http://localhost:3000";

const IDS = {
  orgActive: "15000000-0000-4000-8000-000000000001",
  orgSuspended: "15000000-0000-4000-8000-000000000002",
  athleteA: "25000000-0000-4000-8000-000000000001",
  athleteB: "25000000-0000-4000-8000-000000000002",
  orgOwner: "25000000-0000-4000-8000-000000000003",
  adminUser: "25000000-0000-4000-8000-000000000004",
  deletedUser: "25000000-0000-4000-8000-000000000005",
  missingUser: "25999999-9999-4999-8999-999999999999",
  evOpen: "35000000-0000-4000-8000-000000000001",
  evClosed: "35000000-0000-4000-8000-000000000002",
  evCompleted: "35000000-0000-4000-8000-000000000003",
  evSuspended: "35000000-0000-4000-8000-000000000004",
  evPastDeadline: "35000000-0000-4000-8000-000000000005",
  modFree: "45000000-0000-4000-8000-000000000001",
  modPaid: "45000000-0000-4000-8000-000000000002",
  modFreeOne: "45000000-0000-4000-8000-000000000003",
  modPaidOne: "45000000-0000-4000-8000-000000000004",
  modFreeCompleted: "45000000-0000-4000-8000-000000000005",
  modFreeClosed: "45000000-0000-4000-8000-000000000006",
  modFreeSuspended: "45000000-0000-4000-8000-000000000007",
  modFreePastDeadline: "45000000-0000-4000-8000-000000000008",
  tierFree: "55000000-0000-4000-8000-000000000001",
  tierPaid: "55000000-0000-4000-8000-000000000002",
  tierPaidNext: "55000000-0000-4000-8000-000000000003",
  tierFreeOne: "55000000-0000-4000-8000-000000000004",
  tierPaidOne: "55000000-0000-4000-8000-000000000005",
  tierFreeCompleted: "55000000-0000-4000-8000-000000000006",
  tierFreeClosed: "55000000-0000-4000-8000-000000000007",
  tierFreeSuspended: "55000000-0000-4000-8000-000000000008",
  tierFreePastDeadline: "55000000-0000-4000-8000-000000000009",
} as const;

interface PgErrorLike {
  readonly code?: string;
  readonly message?: string;
  readonly cause?: { readonly code?: string; readonly message?: string };
}

function getPgError(error: unknown): { code: string; message: string } {
  const err = error as PgErrorLike;
  return {
    code: err?.code ?? err?.cause?.code ?? "",
    message: err?.message ?? err?.cause?.message ?? String(error),
  };
}

function actorFor(
  userId: string,
  platformRole: "ATHLETE" | "ADMIN" = "ATHLETE",
): AuthenticatedActorContext {
  return buildAuthenticatedActorContext({
    userId,
    platformRole,
    mfaVerified: platformRole === "ADMIN",
    lastAuthAtUtc: new Date().toISOString(),
    activeOrganizations: [],
    nowUtc: new Date(),
  });
}

function mutReq(
  urlPath: string,
  body: Record<string, unknown>,
  correlationId: string,
  extraHeaders?: Record<string, string>,
): Request {
  return new Request(`${APP_URL}${urlPath}`, {
    method: "POST",
    headers: {
      Origin: APP_URL,
      Host: "localhost:3000",
      "Sec-Fetch-Site": "same-origin",
      "Content-Type": "application/json",
      "x-correlation-id": correlationId,
      ...extraHeaders,
    },
    body: JSON.stringify(body),
  });
}

function isoOffsetMs(ms: number): string {
  return new Date(Date.now() + ms).toISOString();
}

function isoOffsetDays(days: number): string {
  return isoOffsetMs(days * 24 * 60 * 60 * 1000);
}

let pglite: PGlite;
let executor: DbExecutor;

async function seedFixtures(): Promise<void> {
  await withSystemBypassTx(
    {
      scope: "MIGRATION_OR_SEED",
      correlationId: "99000000-0000-4000-8000-000000000201",
      reason: "Seed P4-004 slot integration fixtures",
    },
    async (tx) => {
      await tx.query(
        `INSERT INTO public.users (id, email, platform_role, mfa_enabled, deleted_at_utc)
         VALUES
           ($1, 'slot.a@test.oak.invalid', 'ATHLETE', false, NULL),
           ($2, 'slot.b@test.oak.invalid', 'ATHLETE', false, NULL),
           ($3, 'slot.owner@test.oak.invalid', 'ATHLETE', false, NULL),
           ($4, 'slot.admin@test.oak.invalid', 'ADMIN', true, NULL),
           ($5, 'slot.deleted@test.oak.invalid', 'ATHLETE', false, $6::timestamptz)`,
        [
          IDS.athleteA,
          IDS.athleteB,
          IDS.orgOwner,
          IDS.adminUser,
          IDS.deletedUser,
          isoOffsetDays(-1),
        ],
      );

      await tx.query(
        `INSERT INTO public.organizations (id, slug, display_name, municipality, public_contact_email, status)
         VALUES
           ($1, 'club-slot-activo', 'Club Slot Activo', 'Cercedilla', 'slot.org@test.oak.invalid', 'ACTIVE'),
           ($2, 'club-slot-suspendido', 'Club Slot Suspendido', 'Getafe', 'slot.susp@test.oak.invalid', 'SUSPENDED')`,
        [IDS.orgActive, IDS.orgSuspended],
      );

      await tx.query(
        `INSERT INTO public.organization_memberships (id, organization_id, user_id, org_role, status, accepted_at_utc)
         VALUES ('25100000-0000-4000-8000-000000000001', $1, $2, 'ORG_OWNER', 'ACTIVE', $3::timestamptz)`,
        [IDS.orgActive, IDS.orgOwner, isoOffsetDays(-10)],
      );

      await tx.query(
        `INSERT INTO public.events
           (id, organization_id, slug, title, discipline, status, municipality, location_name, starts_at_utc, registration_closes_at_utc, public_contact_email, published_at_utc)
         VALUES
           ($1, $6, 'slot-open-event', 'Slot Open Event', 'trail', 'PUBLISHED', 'Cercedilla', 'Dehesas', $8::timestamptz, $9::timestamptz, 'ev1@test.oak.invalid', $10::timestamptz),
           ($2, $6, 'slot-closed-event', 'Slot Closed Event', 'trail', 'CLOSED', 'Cercedilla', 'Dehesas', $8::timestamptz, $9::timestamptz, 'ev2@test.oak.invalid', $10::timestamptz),
           ($3, $6, 'slot-completed-event', 'Slot Completed Event', 'trail', 'COMPLETED', 'Cercedilla', 'Dehesas', $11::timestamptz, $12::timestamptz, 'ev3@test.oak.invalid', $13::timestamptz),
           ($4, $7, 'slot-suspended-event', 'Slot Suspended Event', 'running', 'PUBLISHED', 'Getafe', 'Parque', $8::timestamptz, $9::timestamptz, 'ev4@test.oak.invalid', $10::timestamptz),
           ($5, $6, 'slot-deadline-event', 'Slot Deadline Event', 'running', 'PUBLISHED', 'Cercedilla', 'Plaza', $8::timestamptz, $14::timestamptz, 'ev5@test.oak.invalid', $10::timestamptz)`,
        [
          IDS.evOpen,
          IDS.evClosed,
          IDS.evCompleted,
          IDS.evSuspended,
          IDS.evPastDeadline,
          IDS.orgActive,
          IDS.orgSuspended,
          isoOffsetDays(30),
          isoOffsetDays(20),
          isoOffsetDays(-5),
          isoOffsetDays(-5),
          isoOffsetDays(-10),
          isoOffsetDays(-20),
          isoOffsetMs(-60_000),
        ],
      );

      await tx.query(
        `INSERT INTO public.event_modalities
           (id, event_id, name, distance_meters, elevation_gain_meters, level, time_limit_minutes, capacity_limit, reserved_count)
         VALUES
           ($1, $9, 'Gratis 5K', 5000, 50, 'INICIACION', 60, 10, 0),
           ($2, $9, 'Pago 15K', 15000, 400, 'MEDIO', 150, 10, 0),
           ($3, $9, 'Gratis 1 Plaza', 6000, 100, 'INICIACION', 70, 1, 0),
           ($4, $9, 'Pago 1 Plaza', 12000, 300, 'MEDIO', 120, 1, 0),
           ($5, $10, 'Gratis Completado', 5000, 50, 'INICIACION', 60, 10, 1),
           ($6, $11, 'Gratis Cerrado', 5000, 50, 'INICIACION', 60, 10, 0),
           ($7, $12, 'Gratis Suspendido', 5000, 50, 'INICIACION', 60, 10, 0),
           ($8, $13, 'Gratis Fuera Plazo', 5000, 50, 'INICIACION', 60, 10, 0)`,
        [
          IDS.modFree,
          IDS.modPaid,
          IDS.modFreeOne,
          IDS.modPaidOne,
          IDS.modFreeCompleted,
          IDS.modFreeClosed,
          IDS.modFreeSuspended,
          IDS.modFreePastDeadline,
          IDS.evOpen,
          IDS.evCompleted,
          IDS.evClosed,
          IDS.evSuspended,
          IDS.evPastDeadline,
        ],
      );

      await tx.query(
        `INSERT INTO public.price_tiers
           (id, event_modality_id, label, amount_cents, management_fee_cents, total_cents, currency, valid_from_utc, valid_until_utc, max_quantity)
         VALUES
           ($1, $10, 'Gratis', 0, 0, 0, 'EUR', $18::timestamptz, $19::timestamptz, 10),
           ($2, $11, 'Early', 2000, 150, 2150, 'EUR', $18::timestamptz, $19::timestamptz, 2),
           ($3, $11, 'General', 3000, 200, 3200, 'EUR', $18::timestamptz, $19::timestamptz, 10),
           ($4, $12, 'Gratis 1', 0, 0, 0, 'EUR', $18::timestamptz, $19::timestamptz, 10),
           ($5, $13, 'Pago 1', 1500, 100, 1600, 'EUR', $18::timestamptz, $19::timestamptz, 10),
           ($6, $14, 'Gratis Comp', 0, 0, 0, 'EUR', $20::timestamptz, $21::timestamptz, 10),
           ($7, $15, 'Gratis Cerr', 0, 0, 0, 'EUR', $18::timestamptz, $19::timestamptz, 10),
           ($8, $16, 'Gratis Susp', 0, 0, 0, 'EUR', $18::timestamptz, $19::timestamptz, 10),
           ($9, $17, 'Gratis Dead', 0, 0, 0, 'EUR', $18::timestamptz, $19::timestamptz, 10)`,
        [
          IDS.tierFree,
          IDS.tierPaid,
          IDS.tierPaidNext,
          IDS.tierFreeOne,
          IDS.tierPaidOne,
          IDS.tierFreeCompleted,
          IDS.tierFreeClosed,
          IDS.tierFreeSuspended,
          IDS.tierFreePastDeadline,
          IDS.modFree,
          IDS.modPaid,
          IDS.modFreeOne,
          IDS.modPaidOne,
          IDS.modFreeCompleted,
          IDS.modFreeClosed,
          IDS.modFreeSuspended,
          IDS.modFreePastDeadline,
          isoOffsetDays(-2),
          isoOffsetDays(15),
          isoOffsetDays(-20),
          isoOffsetDays(-10),
        ],
      );
    },
    executor,
  );
}

async function seedReadyRegistration(input: {
  id: string;
  code: string;
  userId: string;
  eventId: string;
  modalityId: string;
  tierId: string;
  unitCents: number;
  feeCents: number;
  status?: "DRAFT" | "PENDING_PAYMENT" | "CONFIRMED" | "CANCELLED" | "REFUNDED";
  draftExpiresAtUtc?: string | null;
  reservedUntilUtc?: string | null;
  confirmedAtUtc?: string | null;
  withParticipant?: boolean;
  withConsent?: boolean;
}): Promise<void> {
  const total = input.unitCents + input.feeCents;
  const status = input.status ?? "DRAFT";
  await withSystemBypassTx(
    {
      scope: "MIGRATION_OR_SEED",
      correlationId: "99000000-0000-4000-8000-000000000202",
      reason: "Seed synthetic registration for P4-004 slot test",
    },
    async (tx) => {
      await tx.query(
        `INSERT INTO public.registrations
           (id, registration_code, user_id, event_id, event_modality_id, price_tier_id, status, unit_amount_cents, fee_cents, total_cents, currency, draft_expires_at_utc, reserved_until_utc, confirmed_at_utc)
         VALUES
           ($1::uuid, $2, $3::uuid, $4::uuid, $5::uuid, $6::uuid, $7, $8, $9, $10, 'EUR', $11::timestamptz, $12::timestamptz, $13::timestamptz)`,
        [
          input.id,
          input.code,
          input.userId,
          input.eventId,
          input.modalityId,
          input.tierId,
          status,
          input.unitCents,
          input.feeCents,
          total,
          status === "DRAFT"
            ? input.draftExpiresAtUtc === undefined
              ? isoOffsetDays(5)
              : input.draftExpiresAtUtc
            : null,
          input.reservedUntilUtc ?? null,
          input.confirmedAtUtc ?? null,
        ],
      );
      if (input.withParticipant !== false) {
        await tx.query(
          `INSERT INTO public.registration_participants (registration_id, full_name, email, emergency_contact)
           VALUES ($1::uuid, 'Atleta Demo Slot', 'slot.demo@test.oak.invalid', 'Contacto 600111222')`,
          [input.id],
        );
      }
      if (input.withConsent !== false) {
        await tx.query(
          `INSERT INTO public.consent_records (user_id, registration_id, purpose, consent_version, granted, actor_id)
           VALUES ($1::uuid, $2::uuid, 'EVENT_REGULATION_ACCEPTANCE', 'reg-v1', true, $1::uuid)`,
          [input.userId, input.id],
        );
      }
    },
    executor,
  );
}

beforeEach(async () => {
  resetRegistrationRateLimiterForTests();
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
  await seedFixtures();
});

afterEach(async () => {
  await executor.close();
});

describe("P4-004 slot RPC metadata, grants, revocations & auth guards", () => {
  it("enforces SECURITY DEFINER, search_path, worker-only revocation, and caller authz across all 5 RPCs", async () => {
    const meta = await executor.query<{
      proname: string;
      prosecdef: boolean;
      proconfig: string[] | null;
      nargs: number;
    }>(
      `SELECT p.proname, p.prosecdef, p.proconfig, p.pronargs AS nargs
       FROM pg_proc p
       JOIN pg_namespace n ON n.oid = p.pronamespace
       WHERE n.nspname = 'public'
         AND p.proname = ANY($1::text[])
       ORDER BY p.proname`,
      [
        [
          "oak_cancel_registration",
          "oak_confirm_free_registration",
          "oak_release_expired_pending_registration",
          "oak_release_own_expired_pending_registration",
          "oak_reserve_registration_slot",
        ],
      ],
    );
    expect(meta.rows).toEqual([
      {
        proname: "oak_cancel_registration",
        prosecdef: true,
        proconfig: ["search_path=public, pg_temp"],
        nargs: 1,
      },
      {
        proname: "oak_confirm_free_registration",
        prosecdef: true,
        proconfig: ["search_path=public, pg_temp"],
        nargs: 2,
      },
      {
        proname: "oak_release_expired_pending_registration",
        prosecdef: true,
        proconfig: ["search_path=public, pg_temp"],
        nargs: 2,
      },
      {
        proname: "oak_release_own_expired_pending_registration",
        prosecdef: true,
        proconfig: ["search_path=public, pg_temp"],
        nargs: 1,
      },
      {
        proname: "oak_reserve_registration_slot",
        prosecdef: true,
        proconfig: ["search_path=public, pg_temp"],
        nargs: 2,
      },
    ]);

    // P1: verify stale-peek status guard (40001 OAK_CONCURRENT_MODIFICATION) is present in both RPCs
    // (real multi-session interleaving between peek and FOR UPDATE requires G3_DB_MODE=ephemeral-pg-url in staging/G6).
    const fnDefs = await executor.query<{ proname: string; def: string }>(
      `SELECT p.proname, pg_get_functiondef(p.oid) AS def
       FROM pg_proc p
       JOIN pg_namespace n ON n.oid = p.pronamespace
       WHERE n.nspname = 'public'
         AND p.proname = ANY($1::text[])
       ORDER BY p.proname`,
      [["oak_confirm_free_registration", "oak_reserve_registration_slot"]],
    );
    expect(fnDefs.rows).toHaveLength(2);
    for (const row of fnDefs.rows) {
      expect(row.def).toContain("v_reg.status <> v_peek.status");
      expect(row.def).toContain("OAK_CONCURRENT_MODIFICATION");
      expect(row.def).toContain("40001");
    }

    const regId = "65000000-0000-4000-8000-000000000001";
    await seedReadyRegistration({
      id: regId,
      code: "OAK-META-0001",
      userId: IDS.athleteA,
      eventId: IDS.evOpen,
      modalityId: IDS.modFree,
      tierId: IDS.tierFree,
      unitCents: 0,
      feeCents: 0,
    });

    // anon & oak_app_runtime denied on ALL 5 RPCs
    const rpcCalls = [
      `SELECT * FROM public.oak_reserve_registration_slot('${regId}'::uuid, NULL::uuid)`,
      `SELECT * FROM public.oak_confirm_free_registration('${regId}'::uuid)`,
      `SELECT * FROM public.oak_release_expired_pending_registration('${regId}'::uuid, NULL::uuid)`,
      `SELECT * FROM public.oak_release_own_expired_pending_registration('${regId}'::uuid)`,
      `SELECT * FROM public.oak_cancel_registration('${regId}'::uuid)`,
    ];
    for (const sql of rpcCalls) {
      await expect(
        withRlsContext({ kind: "anonymous" }, (tx) => tx.query(sql), executor),
      ).rejects.toThrow(/permission denied/i);
      await expect(
        executor.transaction(async (tx) => {
          await tx.query("SET LOCAL ROLE oak_app_runtime");
          await tx.query(sql);
        }),
      ).rejects.toThrow(/permission denied/i);
    }

    // Worker-only RPC strictly denied to authenticated role too
    await expect(
      withRlsContext(
        { kind: "authenticated", userId: IDS.athleteA },
        (tx) =>
          tx.query("SELECT * FROM public.oak_release_expired_pending_registration($1::uuid)", [
            regId,
          ]),
        executor,
      ),
    ).rejects.toThrow(/permission denied/i);

    // Worker-only RPC denies MIGRATION_OR_SEED scope (requires SYSTEM_COMPENSATION)
    let badScopeErr = { code: "", message: "" };
    try {
      await withSystemBypassTx(
        {
          scope: "MIGRATION_OR_SEED",
          correlationId: "99000000-0000-4000-8000-000000000203",
          reason: "Negative scope check on worker RPC",
        },
        (tx) => releaseExpiredPendingRegistrationInTx(tx, { registrationId: regId }),
        executor,
      );
    } catch (error) {
      badScopeErr = getPgError(error);
    }
    expect(badScopeErr.code).toBe("FORBIDDEN");

    // NULL arg -> 22023, missing sub -> 42501, ADMIN/deleted/missing/cross-user -> 42501, missing reg -> P0002
    const authRpcs = [
      "SELECT * FROM public.oak_reserve_registration_slot($1::uuid)",
      "SELECT * FROM public.oak_confirm_free_registration($1::uuid)",
      "SELECT * FROM public.oak_release_own_expired_pending_registration($1::uuid)",
      "SELECT * FROM public.oak_cancel_registration($1::uuid)",
    ];
    for (const sql of authRpcs) {
      let nullErr = { code: "", message: "" };
      try {
        await withRlsContext(
          { kind: "authenticated", userId: IDS.athleteA },
          (tx) => tx.query(sql, [null]),
          executor,
        );
      } catch (error) {
        nullErr = getPgError(error);
      }
      expect(nullErr.code).toBe("22023");

      let noSubErr = { code: "", message: "" };
      try {
        await executor.transaction(async (tx) => {
          await tx.query("SET LOCAL ROLE oak_app_runtime");
          await tx.query("SET LOCAL ROLE authenticated");
          await tx.query("SELECT set_config('request.jwt.claims', '{}', true)");
          await tx.query(sql, [regId]);
        });
      } catch (error) {
        noSubErr = getPgError(error);
      }
      expect(noSubErr.code).toBe("42501");
      expect(noSubErr.message).toContain("OAK_UNAUTHORIZED");

      for (const badUser of [IDS.adminUser, IDS.deletedUser, IDS.missingUser, IDS.athleteB]) {
        let denied = { code: "", message: "" };
        try {
          await withRlsContext(
            { kind: "authenticated", userId: badUser },
            (tx) => tx.query(sql, [regId]),
            executor,
          );
        } catch (error) {
          denied = getPgError(error);
        }
        expect(denied.code).toBe("42501");
        expect(denied.message).toContain("OAK_FORBIDDEN");
      }

      let notFound = { code: "", message: "" };
      try {
        await withRlsContext(
          { kind: "authenticated", userId: IDS.athleteA },
          (tx) => tx.query(sql, ["65999999-9999-4999-8999-999999999999"]),
          executor,
        );
      } catch (error) {
        notFound = getPgError(error);
      }
      expect(notFound.code).toBe("P0002");
    }
  });
});

describe("P4-004 confirm-free, slot reserve, outbox idempotency & claims restoration", () => {
  it("confirms 0 EUR DRAFT and PENDING_PAYMENT idempotently with confirm:<id> outbox and 0 PII", async () => {
    const repo = createPgRegistrationRepository(executor);
    const nowUtc = new Date();
    const actorA = actorFor(IDS.athleteA);
    const regFreeDraft = "65000000-0000-4000-8000-000000000010";
    const regFreePending = "65000000-0000-4000-8000-000000000011";
    const regPaid = "65000000-0000-4000-8000-000000000012";
    const regNoParticipant = "65000000-0000-4000-8000-000000000013";
    const regExpiredDraft = "65000000-0000-4000-8000-000000000014";
    const regExpiredHoldFree = "65000000-0000-4000-8000-000000000015";
    const regClosed = "65000000-0000-4000-8000-000000000016";
    const regSuspended = "65000000-0000-4000-8000-000000000017";
    const regPastDeadline = "65000000-0000-4000-8000-000000000018";

    await seedReadyRegistration({
      id: regFreeDraft,
      code: "OAK-FREE-0010",
      userId: IDS.athleteA,
      eventId: IDS.evOpen,
      modalityId: IDS.modFree,
      tierId: IDS.tierFree,
      unitCents: 0,
      feeCents: 0,
    });
    await seedReadyRegistration({
      id: regFreePending,
      code: "OAK-FREE-0011",
      userId: IDS.athleteB,
      eventId: IDS.evOpen,
      modalityId: IDS.modFree,
      tierId: IDS.tierFree,
      unitCents: 0,
      feeCents: 0,
      status: "PENDING_PAYMENT",
      reservedUntilUtc: isoOffsetMs(15 * 60_000),
    });
    await withSystemBypassTx(
      {
        scope: "MIGRATION_OR_SEED",
        correlationId: "99000000-0000-4000-8000-000000000204",
        reason: "Account for seeded PENDING_PAYMENT free slot",
      },
      (tx) =>
        tx.query("UPDATE public.event_modalities SET reserved_count = 1 WHERE id = $1::uuid", [
          IDS.modFree,
        ]),
      executor,
    );

    // 1. Client-supplied amountCents/status rejected 422
    const tampered = await executeConfirmFreeRegistrationRoute(
      mutReq(
        `/api/v1/registrations/${regFreeDraft}/confirm-free`,
        { knownPriceTierId: IDS.tierFree, totalCents: 0, status: "CONFIRMED" },
        "e1000000-0000-4000-8000-000000000001",
      ),
      regFreeDraft,
      {
        actor: actorA,
        registrationRepository: repo,
        rateLimiter: createInMemoryRateLimiter(),
        appUrl: APP_URL,
        nowUtc,
      },
    );
    expect(tampered.status).toBe(422);

    // 2. Cross-user 404, org-member non-owner 403, anonymous 401, ADMIN 403
    expect(
      (
        await executeConfirmFreeRegistrationRoute(
          mutReq(
            `/api/v1/registrations/${regFreeDraft}/confirm-free`,
            { knownPriceTierId: IDS.tierFree },
            "e1000000-0000-4000-8000-000000000002",
          ),
          regFreeDraft,
          {
            actor: actorFor(IDS.athleteB),
            registrationRepository: repo,
            rateLimiter: createInMemoryRateLimiter(),
            appUrl: APP_URL,
            nowUtc,
          },
        )
      ).status,
    ).toBe(404);
    expect(
      (
        await executeConfirmFreeRegistrationRoute(
          mutReq(
            `/api/v1/registrations/${regFreeDraft}/confirm-free`,
            { knownPriceTierId: IDS.tierFree },
            "e1000000-0000-4000-8000-000000000003",
          ),
          regFreeDraft,
          {
            actor: actorFor(IDS.orgOwner),
            registrationRepository: repo,
            rateLimiter: createInMemoryRateLimiter(),
            appUrl: APP_URL,
            nowUtc,
          },
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await executeConfirmFreeRegistrationRoute(
          mutReq(
            `/api/v1/registrations/${regFreeDraft}/confirm-free`,
            { knownPriceTierId: IDS.tierFree },
            "e1000000-0000-4000-8000-000000000004",
          ),
          regFreeDraft,
          {
            actor: createAnonymousActorContext(),
            registrationRepository: repo,
            rateLimiter: createInMemoryRateLimiter(),
            appUrl: APP_URL,
            nowUtc,
          },
        )
      ).status,
    ).toBe(401);
    expect(
      (
        await executeConfirmFreeRegistrationRoute(
          mutReq(
            `/api/v1/registrations/${regFreeDraft}/confirm-free`,
            { knownPriceTierId: IDS.tierFree },
            "e1000000-0000-4000-8000-000000000005",
          ),
          regFreeDraft,
          {
            actor: actorFor(IDS.adminUser, "ADMIN"),
            registrationRepository: repo,
            rateLimiter: createInMemoryRateLimiter(),
            appUrl: APP_URL,
            nowUtc,
          },
        )
      ).status,
    ).toBe(403);

    // 3. Mismatched knownPriceTierId -> 409 PRICE_TIER_CHANGED
    const mismatch = await executeConfirmFreeRegistrationRoute(
      mutReq(
        `/api/v1/registrations/${regFreeDraft}/confirm-free`,
        { knownPriceTierId: IDS.tierPaid },
        "e1000000-0000-4000-8000-000000000006",
      ),
      regFreeDraft,
      {
        actor: actorA,
        registrationRepository: repo,
        rateLimiter: createInMemoryRateLimiter(),
        appUrl: APP_URL,
        nowUtc,
      },
    );
    expect(mismatch.status).toBe(409);
    expect(OakErrorEnvelopeSchema.parse(mismatch.body).code).toBe("PRICE_TIER_CHANGED");

    // P2: direct RPC rejects stale knownPriceTierId on DRAFT and PENDING_PAYMENT (under FOR UPDATE)
    for (const [uid, rid] of [
      [IDS.athleteA, regFreeDraft],
      [IDS.athleteB, regFreePending],
    ] as const) {
      let tierErr = { code: "", message: "" };
      try {
        await withRlsContext(
          { kind: "authenticated", userId: uid },
          (tx) =>
            tx.query("SELECT * FROM public.oak_confirm_free_registration($1::uuid, $2::uuid)", [
              rid,
              IDS.tierPaid,
            ]),
          executor,
        );
      } catch (error) {
        tierErr = getPgError(error);
      }
      expect(tierErr.code).toBe("P0001");
      expect(tierErr.message).toContain("OAK_PRICE_TIER_CHANGED");
    }

    // 4. Confirm DRAFT (0 EUR) -> CONFIRMED + reserved_count 1->2 + outbox confirm:<id>
    const ok1 = await executeConfirmFreeRegistrationRoute(
      mutReq(
        `/api/v1/registrations/${regFreeDraft}/confirm-free`,
        { knownPriceTierId: IDS.tierFree },
        "e1000000-0000-4000-8000-000000000007",
        { "Idempotency-Key": "secret-client-idem-key-01" },
      ),
      regFreeDraft,
      {
        actor: actorA,
        registrationRepository: repo,
        rateLimiter: createInMemoryRateLimiter(),
        appUrl: APP_URL,
        nowUtc,
      },
    );
    expect(ok1.status).toBe(200);
    expect(ok1.headers["Cache-Control"]).toBe("no-store");
    const confirmed1: RegistrationDetailResponse = RegistrationDetailResponseSchema.parse(ok1.body);
    expect(confirmed1.status).toBe("CONFIRMED");
    expect(confirmed1.confirmedAtUtc).not.toBeNull();
    expect(confirmed1.completedStage).toBe(4);

    // 5. Idempotent replay (different Idempotency-Key) -> 200, no extra outbox/slot/audit
    const ok2 = await executeConfirmFreeRegistrationRoute(
      mutReq(
        `/api/v1/registrations/${regFreeDraft}/confirm-free`,
        { knownPriceTierId: IDS.tierFree },
        "e1000000-0000-4000-8000-000000000008",
        { "Idempotency-Key": "secret-client-idem-key-02" },
      ),
      regFreeDraft,
      {
        actor: actorA,
        registrationRepository: repo,
        rateLimiter: createInMemoryRateLimiter(),
        appUrl: APP_URL,
        nowUtc,
      },
    );
    expect(ok2.status).toBe(200);

    // P2: direct idempotent replay returns previous_status = 'CONFIRMED' even with a different knownPriceTierId
    const replayRow = await withRlsContext(
      { kind: "authenticated", userId: IDS.athleteA },
      (tx) =>
        tx.query<{ previous_status: string; status: string; already_confirmed: boolean }>(
          "SELECT previous_status, status, already_confirmed FROM public.oak_confirm_free_registration($1::uuid, $2::uuid)",
          [regFreeDraft, IDS.tierPaid],
        ),
      executor,
    );
    expect(replayRow.rows[0]).toEqual({
      previous_status: "CONFIRMED",
      status: "CONFIRMED",
      already_confirmed: true,
    });

    // 6. Confirm PENDING_PAYMENT (0 EUR, valid hold) -> CONFIRMED WITHOUT double-incrementing reserved_count
    const pendingOk = await executeConfirmFreeRegistrationRoute(
      mutReq(
        `/api/v1/registrations/${regFreePending}/confirm-free`,
        { knownPriceTierId: IDS.tierFree },
        "e1000000-0000-4000-8000-000000000009",
      ),
      regFreePending,
      {
        actor: actorFor(IDS.athleteB),
        registrationRepository: repo,
        rateLimiter: createInMemoryRateLimiter(),
        appUrl: APP_URL,
        nowUtc,
      },
    );
    expect(pendingOk.status).toBe(200);

    const modAndOutbox = await withSystemBypassTx(
      {
        scope: "MIGRATION_OR_SEED",
        correlationId: "99000000-0000-4000-8000-000000000205",
        reason: "Verify reserved_count & outbox",
      },
      async (tx) => {
        const mod = await tx.query<{ reserved_count: number }>(
          "SELECT reserved_count FROM public.event_modalities WHERE id = $1::uuid",
          [IDS.modFree],
        );
        const outbox = await tx.query<{
          idempotency_key: string;
          communication_type: string;
          provider: string;
          status: string;
          template_version: string;
        }>(
          "SELECT idempotency_key, communication_type, provider, status, template_version FROM public.communication_logs WHERE registration_id = $1::uuid",
          [regFreeDraft],
        );
        const audits = await tx.query<{ action: string; metadata_safe: Record<string, unknown> }>(
          "SELECT action, metadata_safe FROM public.audit_logs WHERE resource_id = $1::uuid",
          [regFreeDraft],
        );
        const pendingAudits = await tx.query<{ metadata_safe: Record<string, unknown> }>(
          "SELECT metadata_safe FROM public.audit_logs WHERE resource_id = $1::uuid",
          [regFreePending],
        );
        return {
          mod: mod.rows[0],
          outbox: outbox.rows,
          audits: audits.rows,
          pendingAudits: pendingAudits.rows,
        };
      },
      executor,
    );
    expect(modAndOutbox.mod?.reserved_count).toBe(2);
    expect(modAndOutbox.outbox).toEqual([
      {
        idempotency_key: `confirm:${regFreeDraft}`,
        communication_type: "REGISTRATION_CONFIRMATION",
        provider: "resend_sandbox",
        status: "PENDING",
        template_version: "confirm-es-v1.0.0",
      },
    ]);
    expect(modAndOutbox.audits).toHaveLength(1);
    expect(modAndOutbox.audits[0]?.action).toBe("REGISTRATION_CONFIRMED_FREE");
    expect(modAndOutbox.audits[0]?.metadata_safe.previousStatus).toBe("DRAFT");
    expect(modAndOutbox.pendingAudits).toHaveLength(1);
    expect(modAndOutbox.pendingAudits[0]?.metadata_safe.previousStatus).toBe("PENDING_PAYMENT");
    expect(JSON.stringify(modAndOutbox.audits[0]?.metadata_safe)).not.toContain(
      "secret-client-idem-key",
    );
    expect(inspectAuditMetadataViolations(modAndOutbox.audits[0]?.metadata_safe)).toHaveLength(0);

    // 7. Negative cases: paid, incomplete, expired draft, expired hold, closed/suspended/deadline
    await seedReadyRegistration({
      id: regPaid,
      code: "OAK-PAID-0012",
      userId: IDS.athleteA,
      eventId: IDS.evOpen,
      modalityId: IDS.modPaid,
      tierId: IDS.tierPaid,
      unitCents: 2000,
      feeCents: 150,
    });
    await seedReadyRegistration({
      id: regNoParticipant,
      code: "OAK-NOPA-0013",
      userId: IDS.athleteA,
      eventId: IDS.evOpen,
      modalityId: IDS.modFreeOne,
      tierId: IDS.tierFreeOne,
      unitCents: 0,
      feeCents: 0,
      withParticipant: false,
    });
    await seedReadyRegistration({
      id: regExpiredDraft,
      code: "OAK-EXPD-0014",
      userId: IDS.athleteB,
      eventId: IDS.evOpen,
      modalityId: IDS.modFreeOne,
      tierId: IDS.tierFreeOne,
      unitCents: 0,
      feeCents: 0,
      draftExpiresAtUtc: isoOffsetMs(-60_000),
    });
    await seedReadyRegistration({
      id: regExpiredHoldFree,
      code: "OAK-EXPH-0015",
      userId: IDS.athleteA,
      eventId: IDS.evOpen,
      modalityId: IDS.modFreeOne,
      tierId: IDS.tierFreeOne,
      unitCents: 0,
      feeCents: 0,
      status: "PENDING_PAYMENT",
      reservedUntilUtc: isoOffsetMs(-60_000),
    });
    await seedReadyRegistration({
      id: regClosed,
      code: "OAK-CLSD-0016",
      userId: IDS.athleteB,
      eventId: IDS.evClosed,
      modalityId: IDS.modFreeClosed,
      tierId: IDS.tierFreeClosed,
      unitCents: 0,
      feeCents: 0,
    });
    await seedReadyRegistration({
      id: regSuspended,
      code: "OAK-SUSP-0017",
      userId: IDS.athleteA,
      eventId: IDS.evSuspended,
      modalityId: IDS.modFreeSuspended,
      tierId: IDS.tierFreeSuspended,
      unitCents: 0,
      feeCents: 0,
    });
    await seedReadyRegistration({
      id: regPastDeadline,
      code: "OAK-DEAD-0018",
      userId: IDS.athleteA,
      eventId: IDS.evPastDeadline,
      modalityId: IDS.modFreePastDeadline,
      tierId: IDS.tierFreePastDeadline,
      unitCents: 0,
      feeCents: 0,
    });

    const negCases: ReadonlyArray<readonly [string, string, string, number, string]> = [
      [regPaid, IDS.tierPaid, IDS.athleteA, 409, "REGISTRATION_PAYMENT_REQUIRED"],
      [regNoParticipant, IDS.tierFreeOne, IDS.athleteA, 422, "REGISTRATION_STAGE_INCOMPLETE"],
      [regExpiredDraft, IDS.tierFreeOne, IDS.athleteB, 410, "REGISTRATION_DRAFT_EXPIRED"],
      [regExpiredHoldFree, IDS.tierFreeOne, IDS.athleteA, 409, "REGISTRATION_HOLD_EXPIRED"],
      [regClosed, IDS.tierFreeClosed, IDS.athleteB, 409, "EVENT_NOT_OPEN_FOR_REGISTRATION"],
      [regSuspended, IDS.tierFreeSuspended, IDS.athleteA, 409, "EVENT_NOT_OPEN_FOR_REGISTRATION"],
      [
        regPastDeadline,
        IDS.tierFreePastDeadline,
        IDS.athleteA,
        409,
        "REGISTRATION_DEADLINE_PASSED",
      ],
    ];
    for (const [id, tierId, userId, status, code] of negCases) {
      const r = await executeConfirmFreeRegistrationRoute(
        mutReq(
          `/api/v1/registrations/${id}/confirm-free`,
          { knownPriceTierId: tierId },
          "e1000000-0000-4000-8000-000000000010",
        ),
        id,
        {
          actor: actorFor(userId),
          registrationRepository: repo,
          rateLimiter: createInMemoryRateLimiter(),
          appUrl: APP_URL,
          nowUtc,
        },
      );
      expect(r.status).toBe(status);
      expect(OakErrorEnvelopeSchema.parse(r.body).code).toBe(code);
    }

    // 8. Reserve paid slot (DRAFT -> PENDING_PAYMENT) + replay + reject free
    const resPaid = await reserveRegistrationSlot(regPaid, {
      actor: actorA,
      registrationRepository: repo,
      rateLimiter: createInMemoryRateLimiter(),
      correlationId: "e1000000-0000-4000-8000-000000000011",
      knownPriceTierId: IDS.tierPaid,
      nowUtc,
    });
    expect(resPaid.slotReserved).toBe(true);
    expect(resPaid.alreadyReserved).toBe(false);
    expect(resPaid.registration.status).toBe("PENDING_PAYMENT");
    expect(resPaid.registration.reservedUntilUtc).not.toBeNull();

    const resPaidReplay = await reserveRegistrationSlot(regPaid, {
      actor: actorA,
      registrationRepository: repo,
      rateLimiter: createInMemoryRateLimiter(),
      correlationId: "e1000000-0000-4000-8000-000000000012",
      nowUtc,
    });
    expect(resPaidReplay.slotReserved).toBe(false);
    expect(resPaidReplay.alreadyReserved).toBe(true);

    const athleteC = "25000000-0000-4000-8000-000000000099";
    await withSystemBypassTx(
      {
        scope: "MIGRATION_OR_SEED",
        correlationId: "99000000-0000-4000-8000-000000000205",
        reason: "Seed extra athlete for free reserve guard",
      },
      (tx) =>
        tx.query(
          "INSERT INTO public.users (id, email, platform_role, mfa_enabled) VALUES ($1::uuid, 'slot.c@test.oak.invalid', 'ATHLETE', false)",
          [athleteC],
        ),
      executor,
    );
    const regFreeForReserveErr = "65000000-0000-4000-8000-000000000019";
    await seedReadyRegistration({
      id: regFreeForReserveErr,
      code: "OAK-FRER-0019",
      userId: athleteC,
      eventId: IDS.evOpen,
      modalityId: IDS.modFreeOne,
      tierId: IDS.tierFreeOne,
      unitCents: 0,
      feeCents: 0,
    });
    await expect(
      reserveRegistrationSlot(regFreeForReserveErr, {
        actor: actorFor(athleteC),
        registrationRepository: repo,
        rateLimiter: createInMemoryRateLimiter(),
        correlationId: "e1000000-0000-4000-8000-000000000013",
        nowUtc,
      }),
    ).rejects.toMatchObject({ httpStatus: 409, code: "REGISTRATION_FREE_MUST_CONFIRM_DIRECTLY" });

    // 9. Claims restoration + rollback on forced trigger failure during communication_logs INSERT
    await withSystemBypassTx(
      {
        scope: "MIGRATION_OR_SEED",
        correlationId: "99000000-0000-4000-8000-000000000206",
        reason: "Install outbox failure trigger",
      },
      async (tx) => {
        await tx.query(`
          CREATE OR REPLACE FUNCTION public.test_fail_slot_comm_insert()
          RETURNS TRIGGER LANGUAGE plpgsql AS $$
          BEGIN
            RAISE EXCEPTION 'TEST_INDUCED_OUTBOX_FAILURE' USING ERRCODE = 'P0001';
          END;
          $$;
        `);
        await tx.query(`
          CREATE TRIGGER test_fail_slot_comm_insert_trg
            BEFORE INSERT ON public.communication_logs
            FOR EACH ROW EXECUTE FUNCTION public.test_fail_slot_comm_insert();
        `);
      },
      executor,
    );

    await withRlsContext(
      { kind: "authenticated", userId: athleteC },
      async (tx) => {
        const before = await tx.query<{ claims: string | null }>(
          "SELECT current_setting('request.jwt.claims', true) AS claims",
        );
        await tx.query("SAVEPOINT sp_outbox_fail");
        let caught = "";
        try {
          await tx.query("SELECT * FROM public.oak_confirm_free_registration($1::uuid)", [
            regFreeForReserveErr,
          ]);
        } catch (error) {
          caught = getPgError(error).message;
          await tx.query("ROLLBACK TO SAVEPOINT sp_outbox_fail");
        }
        expect(caught).toContain("TEST_INDUCED_OUTBOX_FAILURE");
        const after = await tx.query<{ claims: string | null }>(
          "SELECT current_setting('request.jwt.claims', true) AS claims",
        );
        expect(after.rows[0]?.claims).toBe(before.rows[0]?.claims);
      },
      executor,
    );
  });
});

describe("P4-004 NT-04 25x oversell contention, hold expiration separation & D1-08 cancel matrix", () => {
  // Note: @electric-sql/pglite@0.5.16 executes queries in a single WASM session
  // (internally serialized). Real multi-session PostgreSQL lock contention
  // (FOR SHARE / FOR UPDATE / 40001) remains mandatory in staging/G6 (G3_DB_MODE=ephemeral-pg-url).
  it("prevents oversell under 25x parallel confirm-free and 25x parallel paid reserveSlot on capacity_limit=1 (NT-04)", async () => {
    const repo = createPgRegistrationRepository(executor);
    const nowUtc = new Date();
    const athletes: string[] = [];
    const freeRegIds: string[] = [];
    const paidRegIds: string[] = [];

    await withSystemBypassTx(
      {
        scope: "MIGRATION_OR_SEED",
        correlationId: "99000000-0000-4000-8000-000000000210",
        reason: "Seed 25 athletes for NT-04 contention",
      },
      async (tx) => {
        for (let i = 1; i <= 25; i += 1) {
          const suffix = String(i).padStart(4, "0");
          const uid = `26000000-0000-4000-8000-00000000${suffix}`;
          const fRegId = `66000000-0000-4000-8000-00000000${suffix}`;
          const pRegId = `67000000-0000-4000-8000-00000000${suffix}`;
          athletes.push(uid);
          freeRegIds.push(fRegId);
          paidRegIds.push(pRegId);

          await tx.query(
            `INSERT INTO public.users (id, email, platform_role, mfa_enabled)
             VALUES ($1::uuid, $2, 'ATHLETE', false)`,
            [uid, `nt04.${i}@test.oak.invalid`],
          );
          await tx.query(
            `INSERT INTO public.registrations
               (id, registration_code, user_id, event_id, event_modality_id, price_tier_id, status, unit_amount_cents, fee_cents, total_cents, currency, draft_expires_at_utc)
             VALUES
               ($1::uuid, $3, $5::uuid, $6::uuid, $7::uuid, $8::uuid, 'DRAFT', 0, 0, 0, 'EUR', $11::timestamptz),
               ($2::uuid, $4, $5::uuid, $6::uuid, $9::uuid, $10::uuid, 'DRAFT', 1500, 100, 1600, 'EUR', $11::timestamptz)`,
            [
              fRegId,
              pRegId,
              `OAK-NF${String(i).padStart(2, "0")}-2027`,
              `OAK-NP${String(i).padStart(2, "0")}-2027`,
              uid,
              IDS.evOpen,
              IDS.modFreeOne,
              IDS.tierFreeOne,
              IDS.modPaidOne,
              IDS.tierPaidOne,
              isoOffsetDays(5),
            ],
          );
          await tx.query(
            `INSERT INTO public.registration_participants (registration_id, full_name, email, emergency_contact)
             VALUES
               ($1::uuid, 'Atleta NT04 Free', $3, 'Emergencia 600000001'),
               ($2::uuid, 'Atleta NT04 Paid', $3, 'Emergencia 600000001')`,
            [fRegId, pRegId, `nt04.${i}@test.oak.invalid`],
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

    // 25x parallel confirm-free against capacity_limit = 1
    const freeResults = await Promise.allSettled(
      freeRegIds.map((regId, idx) =>
        executeConfirmFreeRegistrationRoute(
          mutReq(
            `/api/v1/registrations/${regId}/confirm-free`,
            { knownPriceTierId: IDS.tierFreeOne },
            `e2000000-0000-4000-8000-00000000${String(idx + 1).padStart(4, "0")}`,
          ),
          regId,
          {
            actor: actorFor(athletes.at(idx)!),
            registrationRepository: repo,
            rateLimiter: createInMemoryRateLimiter(),
            appUrl: APP_URL,
            nowUtc,
          },
        ),
      ),
    );
    const freeStatuses = freeResults.map((r) => (r.status === "fulfilled" ? r.value.status : -1));
    expect(freeStatuses.filter((s) => s === 200)).toHaveLength(1);
    expect(freeStatuses.filter((s) => s === 409)).toHaveLength(24);
    for (const r of freeResults) {
      if (r.status === "fulfilled" && r.value.status === 409) {
        expect(["CAPACITY_EXHAUSTED", "CONFLICT"]).toContain(
          OakErrorEnvelopeSchema.parse(r.value.body).code,
        );
      }
    }

    // 25x parallel paid reserveRegistrationSlot against capacity_limit = 1
    const paidResults = await Promise.allSettled(
      paidRegIds.map((regId, idx) =>
        reserveRegistrationSlot(regId, {
          actor: actorFor(athletes.at(idx)!),
          registrationRepository: repo,
          rateLimiter: createInMemoryRateLimiter(),
          correlationId: `e3000000-0000-4000-8000-00000000${String(idx + 1).padStart(4, "0")}`,
          knownPriceTierId: IDS.tierPaidOne,
          nowUtc,
        }),
      ),
    );
    expect(paidResults.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(paidResults.filter((r) => r.status === "rejected")).toHaveLength(24);
    for (const r of paidResults) {
      if (r.status === "rejected") {
        expect(["CAPACITY_EXHAUSTED", "CONFLICT"]).toContain((r.reason as { code?: string }).code);
      }
    }

    // Verify zero oversell in DB and exactly 1 outbox record for free winner
    const check = await withSystemBypassTx(
      {
        scope: "MIGRATION_OR_SEED",
        correlationId: "99000000-0000-4000-8000-000000000211",
        reason: "Verify zero oversell invariants",
      },
      async (tx) => {
        const mods = await tx.query<{ id: string; reserved_count: number; capacity_limit: number }>(
          "SELECT id, reserved_count, capacity_limit FROM public.event_modalities WHERE id = ANY($1::uuid[]) ORDER BY id",
          [[IDS.modFreeOne, IDS.modPaidOne]],
        );
        const freeActive = await tx.query<{ cnt: string }>(
          "SELECT COUNT(*)::text AS cnt FROM public.registrations WHERE event_modality_id = $1::uuid AND status IN ('PENDING_PAYMENT', 'CONFIRMED')",
          [IDS.modFreeOne],
        );
        const paidActive = await tx.query<{ cnt: string }>(
          "SELECT COUNT(*)::text AS cnt FROM public.registrations WHERE event_modality_id = $1::uuid AND status IN ('PENDING_PAYMENT', 'CONFIRMED')",
          [IDS.modPaidOne],
        );
        const outboxCnt = await tx.query<{ cnt: string }>(
          "SELECT COUNT(*)::text AS cnt FROM public.communication_logs WHERE event_id = $1::uuid",
          [IDS.evOpen],
        );
        return {
          mods: mods.rows,
          freeActive: freeActive.rows[0]?.cnt,
          paidActive: paidActive.rows[0]?.cnt,
          outboxCnt: outboxCnt.rows[0]?.cnt,
        };
      },
      executor,
    );
    expect(check.mods).toEqual([
      { id: IDS.modFreeOne, reserved_count: 1, capacity_limit: 1 },
      { id: IDS.modPaidOne, reserved_count: 1, capacity_limit: 1 },
    ]);
    expect(check.freeActive).toBe("1");
    expect(check.paidActive).toBe("1");
    expect(check.outboxCnt).toBe("1");
  });

  it("enforces worker vs self expired hold release separation and D1-08 cancel matrix with 0 PII in audit_logs", async () => {
    const repo = createPgRegistrationRepository(executor);
    const nowUtc = new Date();
    const actorA = actorFor(IDS.athleteA);
    const actorB = actorFor(IDS.athleteB);

    const regSelfExpired = "68000000-0000-4000-8000-000000000001";
    const regWorkerExpired = "68000000-0000-4000-8000-000000000002";
    const regActiveHold = "68000000-0000-4000-8000-000000000003";
    const regSettledPending = "68000000-0000-4000-8000-000000000004";
    const regFreeConfirmed = "68000000-0000-4000-8000-000000000005";
    const regFreeCompleted = "68000000-0000-4000-8000-000000000006";
    const regPaidConfirmed = "68000000-0000-4000-8000-000000000007";
    const regDraft = "68000000-0000-4000-8000-000000000008";

    await seedReadyRegistration({
      id: regSelfExpired,
      code: "OAK-SELF-0001",
      userId: IDS.athleteA,
      eventId: IDS.evOpen,
      modalityId: IDS.modPaid,
      tierId: IDS.tierPaid,
      unitCents: 2000,
      feeCents: 150,
      status: "PENDING_PAYMENT",
      reservedUntilUtc: isoOffsetMs(-60_000),
    });
    await seedReadyRegistration({
      id: regWorkerExpired,
      code: "OAK-WORK-0002",
      userId: IDS.athleteB,
      eventId: IDS.evOpen,
      modalityId: IDS.modPaidOne,
      tierId: IDS.tierPaidOne,
      unitCents: 1500,
      feeCents: 100,
      status: "PENDING_PAYMENT",
      reservedUntilUtc: isoOffsetMs(-60_000),
    });
    await seedReadyRegistration({
      id: regActiveHold,
      code: "OAK-ACTH-0003",
      userId: IDS.athleteA,
      eventId: IDS.evOpen,
      modalityId: IDS.modPaidOne,
      tierId: IDS.tierPaidOne,
      unitCents: 1500,
      feeCents: 100,
      status: "PENDING_PAYMENT",
      reservedUntilUtc: isoOffsetMs(15 * 60_000),
    });
    await seedReadyRegistration({
      id: regSettledPending,
      code: "OAK-SETP-0004",
      userId: IDS.athleteB,
      eventId: IDS.evOpen,
      modalityId: IDS.modPaid,
      tierId: IDS.tierPaid,
      unitCents: 2000,
      feeCents: 150,
      status: "PENDING_PAYMENT",
      reservedUntilUtc: isoOffsetMs(-60_000),
    });
    await seedReadyRegistration({
      id: regFreeConfirmed,
      code: "OAK-FCNF-0005",
      userId: IDS.athleteA,
      eventId: IDS.evOpen,
      modalityId: IDS.modFree,
      tierId: IDS.tierFree,
      unitCents: 0,
      feeCents: 0,
      status: "CONFIRMED",
      confirmedAtUtc: isoOffsetMs(-60_000),
    });
    await seedReadyRegistration({
      id: regFreeCompleted,
      code: "OAK-FCMP-0006",
      userId: IDS.athleteA,
      eventId: IDS.evCompleted,
      modalityId: IDS.modFreeCompleted,
      tierId: IDS.tierFreeCompleted,
      unitCents: 0,
      feeCents: 0,
      status: "CONFIRMED",
      confirmedAtUtc: isoOffsetDays(-12),
    });
    await seedReadyRegistration({
      id: regPaidConfirmed,
      code: "OAK-PCNF-0007",
      userId: IDS.athleteA,
      eventId: IDS.evOpen,
      modalityId: IDS.modFreeOne,
      tierId: IDS.tierFreeOne,
      unitCents: 1500,
      feeCents: 100,
      status: "CONFIRMED",
      confirmedAtUtc: isoOffsetMs(-60_000),
    });
    await seedReadyRegistration({
      id: regDraft,
      code: "OAK-DRFT-0008",
      userId: IDS.athleteB,
      eventId: IDS.evOpen,
      modalityId: IDS.modFree,
      tierId: IDS.tierFree,
      unitCents: 0,
      feeCents: 0,
      status: "DRAFT",
    });

    await withSystemBypassTx(
      {
        scope: "MIGRATION_OR_SEED",
        correlationId: "99000000-0000-4000-8000-000000000212",
        reason: "Seed payments and reserved counts for cancel/release matrix",
      },
      async (tx) => {
        await tx.query(
          "UPDATE public.event_modalities SET capacity_limit = 2, reserved_count = 2 WHERE id = $1::uuid",
          [IDS.modPaidOne],
        );
        await tx.query(
          "UPDATE public.event_modalities SET reserved_count = 2 WHERE id = $1::uuid",
          [IDS.modPaid],
        );
        await tx.query(
          "UPDATE public.event_modalities SET reserved_count = 1 WHERE id = ANY($1::uuid[])",
          [[IDS.modFree, IDS.modFreeOne]],
        );
        await tx.query(
          `INSERT INTO public.payments (registration_id, status, amount_cents, idempotency_key, provider_checkout_session_id, provider_payment_intent_id, succeeded_at_utc)
           VALUES
             ($1::uuid, 'CREATED', 2150, 'reg:self:1', 'cs_self_1', 'pi_self_1', NULL),
             ($2::uuid, 'REQUIRES_ACTION', 1600, 'reg:worker:1', 'cs_worker_1', 'pi_worker_1', NULL),
             ($3::uuid, 'CREATED', 1600, 'reg:active:1', 'cs_active_1', 'pi_active_1', NULL),
             ($4::uuid, 'SUCCEEDED', 2150, 'reg:setp:1', 'cs_setp_1', 'pi_setp_1', $6::timestamptz),
             ($5::uuid, 'SUCCEEDED', 1600, 'reg:pcnf:1', 'cs_pcnf_1', 'pi_pcnf_1', $6::timestamptz)`,
          [
            regSelfExpired,
            regWorkerExpired,
            regActiveHold,
            regSettledPending,
            regPaidConfirmed,
            isoOffsetMs(-60_000),
          ],
        );
      },
      executor,
    );

    // 1. Self release on active hold -> released = false (no mutation)
    const activeNoop = await releaseOwnExpiredPendingRegistration(regActiveHold, {
      actor: actorA,
      registrationRepository: repo,
      rateLimiter: createInMemoryRateLimiter(),
      correlationId: "e4000000-0000-4000-8000-000000000001",
      nowUtc,
    });
    expect(activeNoop.released).toBe(false);
    expect(activeNoop.registration.status).toBe("PENDING_PAYMENT");

    // 2. Self release on another user's expired hold -> 404 repo (and 42501 direct RPC tested above)
    await expect(
      releaseOwnExpiredPendingRegistration(regWorkerExpired, {
        actor: actorA,
        registrationRepository: repo,
        rateLimiter: createInMemoryRateLimiter(),
        correlationId: "e4000000-0000-4000-8000-000000000002",
        nowUtc,
      }),
    ).rejects.toMatchObject({ httpStatus: 404 });

    // 3. Self release on settled payment -> 409 PAYMENT_ALREADY_SETTLED
    await expect(
      releaseOwnExpiredPendingRegistration(regSettledPending, {
        actor: actorB,
        registrationRepository: repo,
        rateLimiter: createInMemoryRateLimiter(),
        correlationId: "e4000000-0000-4000-8000-000000000003",
        nowUtc,
      }),
    ).rejects.toMatchObject({ httpStatus: 409, code: "PAYMENT_ALREADY_SETTLED" });

    // 4. Self release on own expired hold -> DRAFT + 7d expiry + payment FAILED (session/intent kept) + reserved_count 2->1
    const selfReleased = await releaseOwnExpiredPendingRegistration(regSelfExpired, {
      actor: actorA,
      registrationRepository: repo,
      rateLimiter: createInMemoryRateLimiter(),
      correlationId: "e4000000-0000-4000-8000-000000000004",
      nowUtc,
    });
    expect(selfReleased.released).toBe(true);
    expect(selfReleased.failedPaymentsCount).toBe(1);
    expect(selfReleased.registration.status).toBe("DRAFT");
    expect(selfReleased.registration.reservedUntilUtc).toBeNull();
    expect(selfReleased.registration.draftExpiresAtUtc).not.toBeNull();

    // 5. Worker release on expired hold -> DRAFT + payment FAILED + SYSTEM_COMPENSATION audit log + idempotent replay
    const workerReleased = await withSystemBypassTx(
      {
        scope: "SYSTEM_COMPENSATION",
        correlationId: "e4000000-0000-4000-8000-000000000005",
        reason: "Worker TTL 15m release",
      },
      (tx) =>
        releaseExpiredPendingRegistrationInTx(tx, {
          registrationId: regWorkerExpired,
          correlationId: "e4000000-0000-4000-8000-000000000005",
        }),
      executor,
    );
    expect(workerReleased.released).toBe(true);
    expect(workerReleased.failedPaymentsCount).toBe(1);
    expect(workerReleased.status).toBe("DRAFT");

    const workerReplay = await withSystemBypassTx(
      {
        scope: "SYSTEM_COMPENSATION",
        correlationId: "e4000000-0000-4000-8000-000000000006",
        reason: "Worker replay no-op",
      },
      (tx) => releaseExpiredPendingRegistrationInTx(tx, { registrationId: regWorkerExpired }),
      executor,
    );
    expect(workerReplay.released).toBe(false);

    // Worker release on CONFIRMED -> no-op (never reverts CONFIRMED!)
    const workerConfNoop = await withSystemBypassTx(
      {
        scope: "SYSTEM_COMPENSATION",
        correlationId: "e4000000-0000-4000-8000-000000000007",
        reason: "Ensure CONFIRMED never released",
      },
      (tx) => releaseExpiredPendingRegistrationInTx(tx, { registrationId: regPaidConfirmed }),
      executor,
    );
    expect(workerConfNoop.released).toBe(false);
    expect(workerConfNoop.status).toBe("CONFIRMED");

    // 6. Cancel matrix (D1-08)
    // 6a. DRAFT -> CANCELLED (no slot change)
    expect(
      (
        await executeCancelRegistrationRoute(
          mutReq(
            `/api/v1/registrations/${regDraft}/cancel`,
            {},
            "e4000000-0000-4000-8000-000000000008",
          ),
          regDraft,
          {
            actor: actorB,
            registrationRepository: repo,
            rateLimiter: createInMemoryRateLimiter(),
            appUrl: APP_URL,
            nowUtc,
          },
        )
      ).status,
    ).toBe(200);

    // 6b. PENDING_PAYMENT -> CANCELLED (slot released + open payment FAILED)
    const cancelPending = await executeCancelRegistrationRoute(
      mutReq(
        `/api/v1/registrations/${regActiveHold}/cancel`,
        { reason: "No puedo asistir, slot.a@test.oak.invalid" },
        "e4000000-0000-4000-8000-000000000009",
      ),
      regActiveHold,
      {
        actor: actorA,
        registrationRepository: repo,
        rateLimiter: createInMemoryRateLimiter(),
        appUrl: APP_URL,
        nowUtc,
      },
    );
    expect(cancelPending.status).toBe(200);
    expect(RegistrationDetailResponseSchema.parse(cancelPending.body).status).toBe("CANCELLED");

    // 6c. PENDING_PAYMENT with SUCCEEDED payment -> 409 REGISTRATION_PAID_CANCEL_REQUIRES_REFUND
    const cancelSettledPending = await executeCancelRegistrationRoute(
      mutReq(
        `/api/v1/registrations/${regSettledPending}/cancel`,
        {},
        "e4000000-0000-4000-8000-000000000010",
      ),
      regSettledPending,
      {
        actor: actorB,
        registrationRepository: repo,
        rateLimiter: createInMemoryRateLimiter(),
        appUrl: APP_URL,
        nowUtc,
      },
    );
    expect(cancelSettledPending.status).toBe(409);
    expect(OakErrorEnvelopeSchema.parse(cancelSettledPending.body).code).toBe(
      "REGISTRATION_PAID_CANCEL_REQUIRES_REFUND",
    );

    // 6d. Free CONFIRMED -> CANCELLED (releases slot, keeps confirmed_at_utc historically)
    const cancelFreeConf = await executeCancelRegistrationRoute(
      mutReq(
        `/api/v1/registrations/${regFreeConfirmed}/cancel`,
        {},
        "e4000000-0000-4000-8000-000000000011",
      ),
      regFreeConfirmed,
      {
        actor: actorA,
        registrationRepository: repo,
        rateLimiter: createInMemoryRateLimiter(),
        appUrl: APP_URL,
        nowUtc,
      },
    );
    expect(cancelFreeConf.status).toBe(200);
    const cancelledFree = RegistrationDetailResponseSchema.parse(cancelFreeConf.body);
    expect(cancelledFree.status).toBe("CANCELLED");
    expect(cancelledFree.confirmedAtUtc).not.toBeNull();

    // 6e. Free CONFIRMED on COMPLETED event -> 409 REGISTRATION_TERMINAL_OR_INVALID_TRANSITION
    const cancelCompleted = await executeCancelRegistrationRoute(
      mutReq(
        `/api/v1/registrations/${regFreeCompleted}/cancel`,
        {},
        "e4000000-0000-4000-8000-000000000012",
      ),
      regFreeCompleted,
      {
        actor: actorA,
        registrationRepository: repo,
        rateLimiter: createInMemoryRateLimiter(),
        appUrl: APP_URL,
        nowUtc,
      },
    );
    expect(cancelCompleted.status).toBe(409);
    expect(OakErrorEnvelopeSchema.parse(cancelCompleted.body).code).toBe(
      "REGISTRATION_TERMINAL_OR_INVALID_TRANSITION",
    );

    // 6e-bis (P3). Free CONFIRMED with a REFUNDED payment row -> 409 REGISTRATION_PAID_CANCEL_REQUIRES_REFUND
    await withSystemBypassTx(
      {
        scope: "MIGRATION_OR_SEED",
        correlationId: "99000000-0000-4000-8000-000000000214",
        reason: "Seed REFUNDED payment on free CONFIRMED registration for P3 check",
      },
      (tx) =>
        tx.query(
          `INSERT INTO public.payments
             (registration_id, status, amount_cents, idempotency_key, provider_payment_intent_id, refunded_at_utc)
           VALUES ($1::uuid, 'REFUNDED', 0, 'slot:test:fcmp-ref', 'pi_fcmp_ref_1', $2::timestamptz)`,
          [regFreeCompleted, isoOffsetMs(-30_000)],
        ),
      executor,
    );
    const cancelFreeRefunded = await executeCancelRegistrationRoute(
      mutReq(
        `/api/v1/registrations/${regFreeCompleted}/cancel`,
        {},
        "e4000000-0000-4000-8000-000000000015",
      ),
      regFreeCompleted,
      {
        actor: actorA,
        registrationRepository: repo,
        rateLimiter: createInMemoryRateLimiter(),
        appUrl: APP_URL,
        nowUtc,
      },
    );
    expect(cancelFreeRefunded.status).toBe(409);
    expect(OakErrorEnvelopeSchema.parse(cancelFreeRefunded.body).code).toBe(
      "REGISTRATION_PAID_CANCEL_REQUIRES_REFUND",
    );

    // 6f. Paid CONFIRMED -> 409 REGISTRATION_PAID_CANCEL_REQUIRES_REFUND (no mutation to registration/slot/payment!)
    const cancelPaidConf = await executeCancelRegistrationRoute(
      mutReq(
        `/api/v1/registrations/${regPaidConfirmed}/cancel`,
        {},
        "e4000000-0000-4000-8000-000000000013",
      ),
      regPaidConfirmed,
      {
        actor: actorA,
        registrationRepository: repo,
        rateLimiter: createInMemoryRateLimiter(),
        appUrl: APP_URL,
        nowUtc,
      },
    );
    expect(cancelPaidConf.status).toBe(409);
    expect(OakErrorEnvelopeSchema.parse(cancelPaidConf.body).code).toBe(
      "REGISTRATION_PAID_CANCEL_REQUIRES_REFUND",
    );

    // 6g. Double-cancel on CANCELLED -> 409 REGISTRATION_TERMINAL_OR_INVALID_TRANSITION
    const doubleCancel = await executeCancelRegistrationRoute(
      mutReq(
        `/api/v1/registrations/${regDraft}/cancel`,
        {},
        "e4000000-0000-4000-8000-000000000014",
      ),
      regDraft,
      {
        actor: actorB,
        registrationRepository: repo,
        rateLimiter: createInMemoryRateLimiter(),
        appUrl: APP_URL,
        nowUtc,
      },
    );
    expect(doubleCancel.status).toBe(409);
    expect(OakErrorEnvelopeSchema.parse(doubleCancel.body).code).toBe(
      "REGISTRATION_TERMINAL_OR_INVALID_TRANSITION",
    );

    // Verify exact DB state: reserved_counts, preserved payment references, zero mutations on paid CONFIRMED, 0 PII in audit_logs
    const finalState = await withSystemBypassTx(
      {
        scope: "MIGRATION_OR_SEED",
        correlationId: "99000000-0000-4000-8000-000000000213",
        reason: "Verify post-matrix DB invariants",
      },
      async (tx) => {
        const mods = await tx.query<{ id: string; reserved_count: number }>(
          "SELECT id, reserved_count FROM public.event_modalities WHERE id = ANY($1::uuid[]) ORDER BY id",
          [[IDS.modFree, IDS.modPaid, IDS.modFreeOne, IDS.modPaidOne]],
        );
        const payments = await tx.query<{
          registration_id: string;
          status: string;
          provider_payment_intent_id: string | null;
        }>(
          "SELECT registration_id, status, provider_payment_intent_id FROM public.payments ORDER BY registration_id",
        );
        const audits = await tx.query<{
          actor_role: string;
          action: string;
          reason: string | null;
          metadata_safe: Record<string, unknown>;
        }>("SELECT actor_role, action, reason, metadata_safe FROM public.audit_logs");
        return { mods: mods.rows, payments: payments.rows, audits: audits.rows };
      },
      executor,
    );
    expect(finalState.mods).toEqual([
      { id: IDS.modFree, reserved_count: 0 },
      { id: IDS.modPaid, reserved_count: 1 },
      { id: IDS.modFreeOne, reserved_count: 1 },
      { id: IDS.modPaidOne, reserved_count: 0 },
    ]);
    expect(finalState.payments).toEqual([
      {
        registration_id: regSelfExpired,
        status: "FAILED",
        provider_payment_intent_id: "pi_self_1",
      },
      {
        registration_id: regWorkerExpired,
        status: "FAILED",
        provider_payment_intent_id: "pi_worker_1",
      },
      {
        registration_id: regActiveHold,
        status: "FAILED",
        provider_payment_intent_id: "pi_active_1",
      },
      {
        registration_id: regSettledPending,
        status: "SUCCEEDED",
        provider_payment_intent_id: "pi_setp_1",
      },
      {
        registration_id: regFreeCompleted,
        status: "REFUNDED",
        provider_payment_intent_id: "pi_fcmp_ref_1",
      },
      {
        registration_id: regPaidConfirmed,
        status: "SUCCEEDED",
        provider_payment_intent_id: "pi_pcnf_1",
      },
    ]);
    expect(
      finalState.audits.some(
        (a) =>
          a.actor_role === "SYSTEM_COMPENSATION" &&
          a.action === "REGISTRATION_RESERVATION_RELEASED",
      ),
    ).toBe(true);
    for (const a of finalState.audits) {
      expect(inspectAuditMetadataViolations(a.metadata_safe)).toHaveLength(0);
      expect(JSON.stringify({ reason: a.reason, metadata: a.metadata_safe })).not.toContain(
        "slot.a@test.oak.invalid",
      );
    }
  });
});
