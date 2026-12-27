import { describe, expect, it } from "vitest";
import { createPgRegistrationRepository } from "@/modules/registration";
import type {
  DbExecutor,
  DbQueryResult,
  DbTransaction,
  QueryResultRow,
} from "@/shared/infrastructure/db";

const NOW = new Date("2026-12-27T12:00:00.000Z");
const CORRELATION_ID = "a3000000-0000-4000-8000-000000000001";
const USER_ID = "20000000-0000-4000-8000-000000000001";
const EVENT_ID = "40000000-0000-4000-8000-000000000001";
const MODALITY_ID = "50000000-0000-4000-8000-000000000001";
const TIER_ID = "60000000-0000-4000-8000-000000000001";
const REG_ID = "70000000-0000-4000-8000-000000000099";

function makeRowResult<T extends QueryResultRow>(rows: readonly T[]): DbQueryResult<T> {
  return { rows, rowCount: rows.length };
}

function makeFakeExecutor(
  handler: (sql: string, params?: readonly unknown[]) => DbQueryResult | Promise<DbQueryResult>,
): DbExecutor {
  return {
    driver: "pglite",
    query: async <TRow extends QueryResultRow>(text: string, params?: readonly unknown[]) =>
      (await handler(text, params)) as DbQueryResult<TRow>,
    transaction: async <T>(fn: (tx: DbTransaction) => Promise<T>): Promise<T> => {
      const tx: DbTransaction = {
        query: async <TRow extends QueryResultRow>(text: string, params?: readonly unknown[]) =>
          (await handler(text, params)) as DbQueryResult<TRow>,
      };
      return fn(tx);
    },
    close: async () => undefined,
  };
}

function detailRow(overrides?: Record<string, unknown>): QueryResultRow {
  return {
    id: REG_ID,
    registration_code: "OAK-ABCD-2345",
    user_id: USER_ID,
    event_id: EVENT_ID,
    event_slug: "trail-puentes-viejas-lozoya",
    event_title: "Trail Puentes Viejas",
    event_starts_at_utc: "2027-04-18T07:30:00.000Z",
    event_timezone: "Europe/Madrid",
    event_modality_id: MODALITY_ID,
    modality_name: "Trail Corto 14K",
    price_tier_id: TIER_ID,
    status: "DRAFT",
    unit_amount_cents: 2200,
    fee_cents: 150,
    total_cents: 2350,
    currency: "EUR",
    draft_expires_at_utc: "2027-01-03T12:00:00.000Z",
    reserved_until_utc: null,
    confirmed_at_utc: null,
    created_at_utc: NOW.toISOString(),
    updated_at_utc: NOW.toISOString(),
    has_regulation_consent: false,
    participant_id: null,
    participant_full_name: null,
    participant_email: null,
    participant_birth_date: null,
    participant_phone: null,
    participant_emergency_contact: null,
    participant_club_or_team: null,
    participant_document_type: null,
    participant_document_number: null,
    participant_anonymized_at_utc: null,
    ...overrides,
  };
}

describe("createPgRegistrationRepository edge branches (unit)", () => {
  it("recovers from concurrent 23505 draft unique conflict and surfaces duplicate_active / duplicate_draft", async () => {
    let phase = 0;
    const exec = makeFakeExecutor((sql) => {
      if (sql.includes("set_config")) return makeRowResult([]);
      if (sql.includes("FROM public.events AS e")) {
        return makeRowResult([
          {
            id: EVENT_ID,
            event_status: "PUBLISHED",
            registration_closes_at_utc: "2027-04-15T21:59:59Z",
            org_status: "ACTIVE",
          },
        ]);
      }
      if (sql.includes("FROM public.event_modalities AS em")) {
        return makeRowResult([
          { id: MODALITY_ID, event_id: EVENT_ID, capacity_limit: 100, reserved_count: 10 },
        ]);
      }
      if (sql.includes("status IN ('DRAFT', 'PENDING_PAYMENT', 'CONFIRMED')")) {
        return makeRowResult([]);
      }
      if (sql.includes("FROM public.price_tiers AS pt")) {
        return makeRowResult([
          {
            id: TIER_ID,
            amount_cents: 2200,
            management_fee_cents: 150,
            total_cents: 2350,
            currency: "EUR",
          },
        ]);
      }
      if (sql.includes("INSERT INTO public.registrations")) {
        phase += 1;
        if (phase === 1) {
          throw Object.assign(new Error("dup"), {
            code: "23505",
            constraint: "registrations_draft_user_modality_uidx",
          });
        }
        throw Object.assign(new Error("dup"), {
          code: "23505",
          constraint: "registrations_active_user_modality_uidx",
        });
      }
      if (sql.includes("SELECT id, draft_expires_at_utc")) {
        return makeRowResult([{ id: REG_ID, draft_expires_at_utc: "2027-01-03T12:00:00.000Z" }]);
      }
      if (sql.includes("FROM public.registrations AS r")) {
        return makeRowResult([detailRow()]);
      }
      return makeRowResult([]);
    });

    const repo = createPgRegistrationRepository(exec);
    const resumed = await repo.startOrResumeDraft({
      userId: USER_ID,
      eventId: EVENT_ID,
      eventModalityId: MODALITY_ID,
      correlationId: CORRELATION_ID,
      nowUtc: NOW,
    });
    expect(resumed.kind).toBe("resumed");

    const dupActive = await repo.startOrResumeDraft({
      userId: USER_ID,
      eventId: EVENT_ID,
      eventModalityId: MODALITY_ID,
      correlationId: CORRELATION_ID,
      nowUtc: NOW,
    });
    expect(dupActive.kind).toBe("duplicate_active");

    const execExpiredWinner = makeFakeExecutor((sql) => {
      if (sql.includes("set_config")) return makeRowResult([]);
      if (sql.includes("FROM public.events AS e")) {
        return makeRowResult([
          {
            id: EVENT_ID,
            event_status: "PUBLISHED",
            registration_closes_at_utc: "2027-04-15T21:59:59Z",
            org_status: "ACTIVE",
          },
        ]);
      }
      if (sql.includes("FROM public.event_modalities AS em")) {
        return makeRowResult([
          { id: MODALITY_ID, event_id: EVENT_ID, capacity_limit: 100, reserved_count: 10 },
        ]);
      }
      if (sql.includes("status IN ('DRAFT', 'PENDING_PAYMENT', 'CONFIRMED')"))
        return makeRowResult([]);
      if (sql.includes("FROM public.price_tiers AS pt")) {
        return makeRowResult([
          {
            id: TIER_ID,
            amount_cents: 2200,
            management_fee_cents: 150,
            total_cents: 2350,
            currency: "EUR",
          },
        ]);
      }
      if (sql.includes("INSERT INTO public.registrations")) {
        throw Object.assign(new Error("dup"), {
          code: "23505",
          constraint: "registrations_draft_user_modality_uidx",
        });
      }
      if (sql.includes("SELECT id, draft_expires_at_utc")) return makeRowResult([]);
      return makeRowResult([]);
    });
    const dupDraft = await createPgRegistrationRepository(execExpiredWinner).startOrResumeDraft({
      userId: USER_ID,
      eventId: EVENT_ID,
      eventModalityId: MODALITY_ID,
      correlationId: CORRELATION_ID,
      nowUtc: NOW,
    });
    expect(dupDraft.kind).toBe("duplicate_draft");
  });

  it("handles code retry exhaustion, missing price tier, D1-09 row invariant, and concurrent 42501/0-row updates", async () => {
    const execNoTier = makeFakeExecutor((sql) => {
      if (sql.includes("FROM public.events AS e")) {
        return makeRowResult([
          {
            id: EVENT_ID,
            event_status: "PUBLISHED",
            registration_closes_at_utc: "2027-04-15T21:59:59Z",
            org_status: "ACTIVE",
          },
        ]);
      }
      if (sql.includes("FROM public.event_modalities AS em")) {
        return makeRowResult([
          { id: MODALITY_ID, event_id: EVENT_ID, capacity_limit: 100, reserved_count: 10 },
        ]);
      }
      return makeRowResult([]);
    });
    expect(
      (
        await createPgRegistrationRepository(execNoTier).startOrResumeDraft({
          userId: USER_ID,
          eventId: EVENT_ID,
          eventModalityId: MODALITY_ID,
          correlationId: CORRELATION_ID,
          nowUtc: NOW,
        })
      ).kind,
    ).toBe("no_active_price_tier");

    const execBadCode = makeFakeExecutor((sql) => {
      if (sql.includes("FROM public.events AS e")) {
        return makeRowResult([
          {
            id: EVENT_ID,
            event_status: "PUBLISHED",
            registration_closes_at_utc: "2027-04-15T21:59:59Z",
            org_status: "ACTIVE",
          },
        ]);
      }
      if (sql.includes("FROM public.event_modalities AS em")) {
        return makeRowResult([
          { id: MODALITY_ID, event_id: EVENT_ID, capacity_limit: 100, reserved_count: 10 },
        ]);
      }
      if (sql.includes("FROM public.price_tiers AS pt")) {
        return makeRowResult([
          {
            id: TIER_ID,
            amount_cents: 2200,
            management_fee_cents: 150,
            total_cents: 2350,
            currency: "EUR",
          },
        ]);
      }
      if (sql.includes("INSERT INTO public.registrations")) {
        throw Object.assign(new Error("code collision"), {
          code: "23505",
          constraint: "registrations_code_key",
        });
      }
      return makeRowResult([]);
    });
    await expect(
      createPgRegistrationRepository(execBadCode, {
        codeGenerator: () => "OAK-SAME-CODE",
      }).startOrResumeDraft({
        userId: USER_ID,
        eventId: EVENT_ID,
        eventModalityId: MODALITY_ID,
        correlationId: CORRELATION_ID,
        nowUtc: NOW,
      }),
    ).rejects.toThrow();

    const execD109Row = makeFakeExecutor((sql) => {
      if (sql.includes("FROM public.registrations AS r")) {
        return makeRowResult([
          detailRow({
            participant_id: "90000000-0000-4000-8000-000000000001",
            participant_full_name: "X",
            participant_email: "x@oak-demo.invalid",
            participant_document_number: "BAD",
          }),
        ]);
      }
      return makeRowResult([]);
    });
    await expect(
      createPgRegistrationRepository(execD109Row).getRegistrationDetail({
        userId: USER_ID,
        registrationId: REG_ID,
        nowUtc: NOW,
      }),
    ).rejects.toThrow(/D1-09 invariant violation/);

    const execParticipant42501 = makeFakeExecutor((sql) => {
      if (sql.includes("FROM public.registrations AS r")) {
        return makeRowResult([
          {
            id: REG_ID,
            user_id: USER_ID,
            event_id: EVENT_ID,
            event_modality_id: MODALITY_ID,
            price_tier_id: TIER_ID,
            status: "DRAFT",
            unit_amount_cents: 2200,
            fee_cents: 150,
            total_cents: 2350,
            currency: "EUR",
            draft_expires_at_utc: "2027-01-03T12:00:00.000Z",
          },
        ]);
      }
      if (sql.includes("INSERT INTO public.registration_participants")) {
        throw Object.assign(new Error("rls denied"), { code: "42501" });
      }
      return makeRowResult([]);
    });
    await expect(
      createPgRegistrationRepository(execParticipant42501).saveParticipantStep({
        userId: USER_ID,
        registrationId: REG_ID,
        participant: {
          fullName: "Test User",
          email: "t@oak-demo.invalid",
          birthDate: null,
          phone: null,
          emergencyContact: "Emergencia 600111222",
          clubOrTeam: null,
          alsoSaveToProfile: false,
        },
        correlationId: CORRELATION_ID,
        nowUtc: NOW,
      }),
    ).rejects.toMatchObject({ httpStatus: 409, code: "REGISTRATION_NOT_DRAFT" });

    const execCancelRace = makeFakeExecutor((sql) => {
      if (sql.includes("FROM public.registrations AS r")) {
        return makeRowResult([
          {
            id: REG_ID,
            user_id: USER_ID,
            event_id: EVENT_ID,
            event_modality_id: MODALITY_ID,
            price_tier_id: TIER_ID,
            status: "DRAFT",
            unit_amount_cents: 2200,
            fee_cents: 150,
            total_cents: 2350,
            currency: "EUR",
            draft_expires_at_utc: "2027-01-03T12:00:00.000Z",
          },
        ]);
      }
      if (sql.includes("UPDATE public.registrations")) {
        return makeRowResult([]);
      }
      return makeRowResult([]);
    });
    expect(
      (
        await createPgRegistrationRepository(execCancelRace).cancelDraftRegistration({
          userId: USER_ID,
          registrationId: REG_ID,
          hasUserReason: false,
          userReasonLength: 0,
          correlationId: CORRELATION_ID,
          nowUtc: NOW,
        })
      ).kind,
    ).toBe("cancel_scope_conflict");

    const execRpcEmpty = makeFakeExecutor(() => makeRowResult([]));
    await expect(
      createPgRegistrationRepository(execRpcEmpty).updateDraftModality({
        userId: USER_ID,
        registrationId: REG_ID,
        eventModalityId: MODALITY_ID,
        correlationId: CORRELATION_ID,
        nowUtc: NOW,
      }),
    ).rejects.toThrow(/returned no row/);
  });
});
