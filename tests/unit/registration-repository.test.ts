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
const OTHER_USER_ID = "20000000-0000-4000-8000-000000000002";
const EVENT_ID = "40000000-0000-4000-8000-000000000001";
const MODALITY_ID = "50000000-0000-4000-8000-000000000001";
const MODALITY_2_ID = "50000000-0000-4000-8000-000000000002";
const TIER_ID = "60000000-0000-4000-8000-000000000001";
const TIER_2_ID = "60000000-0000-4000-8000-000000000002";
const REG_ID = "70000000-0000-4000-8000-000000000099";
const EXPIRED_REG_ID = "70000000-0000-4000-8000-000000000088";
const CONSENT_ID = "91000000-0000-4000-8000-000000000001";

function rows<T extends QueryResultRow>(data: readonly T[]): DbQueryResult<T> {
  return { rows: data, rowCount: data.length };
}

function fakeExec(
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

function eventRow(overrides?: Record<string, unknown>): QueryResultRow {
  return {
    id: EVENT_ID,
    event_status: "PUBLISHED",
    registration_closes_at_utc: "2027-04-15T21:59:59Z",
    org_status: "ACTIVE",
    ...overrides,
  };
}

function modRow(overrides?: Record<string, unknown>): QueryResultRow {
  return {
    id: MODALITY_ID,
    event_id: EVENT_ID,
    capacity_limit: 100,
    reserved_count: 10,
    ...overrides,
  };
}

function tierRow(overrides?: Record<string, unknown>): QueryResultRow {
  return {
    id: TIER_ID,
    amount_cents: 2200,
    management_fee_cents: 150,
    total_cents: 2350,
    currency: "EUR",
    ...overrides,
  };
}

function ownRegRow(overrides?: Record<string, unknown>): QueryResultRow {
  return {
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
    ...overrides,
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
    event_starts_at_utc: new Date("2027-04-18T07:30:00.000Z"),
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

const PARTICIPANT_INPUT = {
  fullName: "Test User",
  email: "t@oak-demo.invalid",
  birthDate: null as string | null,
  phone: null as string | null,
  emergencyContact: "Emergencia 600111222",
  clubOrTeam: null as string | null,
  alsoSaveToProfile: false,
};

describe("createPgRegistrationRepository startOrResumeDraft (unit)", () => {
  it("covers availability, duplicates, resume, recycle, and insert guards", async () => {
    const base = {
      userId: USER_ID,
      eventId: EVENT_ID,
      eventModalityId: MODALITY_ID,
      correlationId: CORRELATION_ID,
      nowUtc: NOW,
    };

    expect(
      (await createPgRegistrationRepository(fakeExec(() => rows([]))).startOrResumeDraft(base))
        .kind,
    ).toBe("event_not_found");
    expect(
      (
        await createPgRegistrationRepository(
          fakeExec((s) =>
            s.includes("FROM public.events AS e")
              ? rows([eventRow({ org_status: "SUSPENDED" })])
              : rows([]),
          ),
        ).startOrResumeDraft(base)
      ).kind,
    ).toBe("event_not_open");
    expect(
      (
        await createPgRegistrationRepository(
          fakeExec((s) =>
            s.includes("FROM public.events AS e")
              ? rows([eventRow({ registration_closes_at_utc: "2026-12-27T11:00:00Z" })])
              : rows([]),
          ),
        ).startOrResumeDraft(base)
      ).kind,
    ).toBe("deadline_passed");
    expect(
      (
        await createPgRegistrationRepository(
          fakeExec((s) => (s.includes("FROM public.events AS e") ? rows([eventRow()]) : rows([]))),
        ).startOrResumeDraft(base)
      ).kind,
    ).toBe("modality_not_found");

    // Duplicate active
    expect(
      (
        await createPgRegistrationRepository(
          fakeExec((s) => {
            if (s.includes("FROM public.events AS e")) return rows([eventRow()]);
            if (s.includes("FROM public.event_modalities AS em")) return rows([modRow()]);
            if (s.includes("status IN ('DRAFT'"))
              return rows([{ id: REG_ID, status: "CONFIRMED", draft_expires_at_utc: null }]);
            return rows([]);
          }),
        ).startOrResumeDraft(base)
      ).kind,
    ).toBe("duplicate_active");

    // Unexpired draft resumed vs reload missing -> duplicate_draft
    expect(
      (
        await createPgRegistrationRepository(
          fakeExec((s) => {
            if (s.includes("FROM public.events AS e")) return rows([eventRow()]);
            if (s.includes("FROM public.event_modalities AS em")) return rows([modRow()]);
            if (s.includes("status IN ('DRAFT'"))
              return rows([
                { id: REG_ID, status: "DRAFT", draft_expires_at_utc: "2027-01-03T12:00:00.000Z" },
              ]);
            if (s.includes("FROM public.registrations AS r")) return rows([detailRow()]);
            return rows([]);
          }),
        ).startOrResumeDraft(base)
      ).kind,
    ).toBe("resumed");

    expect(
      (
        await createPgRegistrationRepository(
          fakeExec((s) => {
            if (s.includes("FROM public.events AS e")) return rows([eventRow()]);
            if (s.includes("FROM public.event_modalities AS em")) return rows([modRow()]);
            if (s.includes("status IN ('DRAFT'"))
              return rows([
                { id: REG_ID, status: "DRAFT", draft_expires_at_utc: "2027-01-03T12:00:00.000Z" },
              ]);
            return rows([]);
          }),
        ).startOrResumeDraft(base)
      ).kind,
    ).toBe("duplicate_draft");

    // Expired draft branches: capacity exhausted, no tier, concurrent cancel 0 rows, full recycle
    const expiredDraft = {
      id: EXPIRED_REG_ID,
      status: "DRAFT",
      draft_expires_at_utc: "2026-12-20T00:00:00.000Z",
    };
    expect(
      (
        await createPgRegistrationRepository(
          fakeExec((s) => {
            if (s.includes("FROM public.events AS e")) return rows([eventRow()]);
            if (s.includes("FROM public.event_modalities AS em"))
              return rows([modRow({ reserved_count: 100 })]);
            if (s.includes("status IN ('DRAFT'")) return rows([expiredDraft]);
            return rows([]);
          }),
        ).startOrResumeDraft(base)
      ).kind,
    ).toBe("capacity_exhausted");

    expect(
      (
        await createPgRegistrationRepository(
          fakeExec((s) => {
            if (s.includes("FROM public.events AS e")) return rows([eventRow()]);
            if (s.includes("FROM public.event_modalities AS em")) return rows([modRow()]);
            if (s.includes("status IN ('DRAFT'")) return rows([expiredDraft]);
            return rows([]);
          }),
        ).startOrResumeDraft(base)
      ).kind,
    ).toBe("no_active_price_tier");

    expect(
      (
        await createPgRegistrationRepository(
          fakeExec((s) => {
            if (s.includes("FROM public.events AS e")) return rows([eventRow()]);
            if (s.includes("FROM public.event_modalities AS em")) return rows([modRow()]);
            if (s.includes("status IN ('DRAFT'")) return rows([expiredDraft]);
            if (s.includes("oak_select_active_price_tier")) return rows([tierRow()]);
            if (s.includes("UPDATE public.registrations")) return rows([]);
            return rows([]);
          }),
        ).startOrResumeDraft(base)
      ).kind,
    ).toBe("duplicate_draft");

    const recycled = await createPgRegistrationRepository(
      fakeExec((s) => {
        if (s.includes("FROM public.events AS e")) return rows([eventRow()]);
        if (s.includes("FROM public.event_modalities AS em")) return rows([modRow()]);
        if (s.includes("status IN ('DRAFT'")) return rows([expiredDraft]);
        if (s.includes("oak_select_active_price_tier")) return rows([tierRow()]);
        if (s.includes("UPDATE public.registrations")) return rows([{ id: EXPIRED_REG_ID }]);
        if (s.includes("INSERT INTO public.registrations")) return rows([{ id: REG_ID }]);
        if (s.includes("FROM public.registrations AS r")) {
          return rows([
            detailRow({
              participant_id: "90000000-0000-4000-8000-000000000001",
              participant_full_name: "Ana Demo",
              participant_email: "ana@oak-demo.invalid",
              participant_birth_date: "1990-01-01",
              participant_phone: "+34600111222",
              participant_emergency_contact: "Emergencia 600111222",
              participant_club_or_team: "Club Madrid",
              participant_anonymized_at_utc: "2026-12-27T10:00:00.000Z",
            }),
          ]);
        }
        return rows([]);
      }),
    ).startOrResumeDraft(base);
    expect(recycled.kind).toBe("created");
    if (recycled.kind === "created") expect(recycled.recycledExpiredDraft).toBe(true);

    // New draft capacity exhausted, insert no id, reload missing, invalid timestamp, non-23505 error
    expect(
      (
        await createPgRegistrationRepository(
          fakeExec((s) => {
            if (s.includes("FROM public.events AS e")) return rows([eventRow()]);
            if (s.includes("FROM public.event_modalities AS em"))
              return rows([modRow({ reserved_count: 100 })]);
            return rows([]);
          }),
        ).startOrResumeDraft(base)
      ).kind,
    ).toBe("capacity_exhausted");

    expect(
      (
        await createPgRegistrationRepository(
          fakeExec((s) => {
            if (s.includes("FROM public.events AS e")) return rows([eventRow()]);
            if (s.includes("FROM public.event_modalities AS em")) return rows([modRow()]);
            return rows([]);
          }),
        ).startOrResumeDraft(base)
      ).kind,
    ).toBe("no_active_price_tier");

    await expect(
      createPgRegistrationRepository(
        fakeExec((s) => {
          if (s.includes("FROM public.events AS e")) return rows([eventRow()]);
          if (s.includes("FROM public.event_modalities AS em")) return rows([modRow()]);
          if (s.includes("oak_select_active_price_tier")) return rows([tierRow()]);
          return rows([]);
        }),
      ).startOrResumeDraft(base),
    ).rejects.toThrow(/returned no id/);

    await expect(
      createPgRegistrationRepository(
        fakeExec((s) => {
          if (s.includes("FROM public.events AS e")) return rows([eventRow()]);
          if (s.includes("FROM public.event_modalities AS em")) return rows([modRow()]);
          if (s.includes("oak_select_active_price_tier")) return rows([tierRow()]);
          if (s.includes("INSERT INTO public.registrations")) return rows([{ id: REG_ID }]);
          return rows([]);
        }),
      ).startOrResumeDraft(base),
    ).rejects.toThrow(/could not be reloaded/);

    // Code retry succeeds on attempt 2; concurrent 23505 resumed, expired winner, missing winner, generic rethrow
    let codeAttempts = 0;
    const retried = await createPgRegistrationRepository(
      fakeExec((s) => {
        if (s.includes("FROM public.events AS e")) return rows([eventRow()]);
        if (s.includes("FROM public.event_modalities AS em")) return rows([modRow()]);
        if (s.includes("oak_select_active_price_tier")) return rows([tierRow()]);
        if (s.includes("INSERT INTO public.registrations")) {
          codeAttempts += 1;
          if (codeAttempts === 1)
            throw Object.assign(new Error("dup"), {
              code: "23505",
              constraint: "registrations_code_key",
            });
          return rows([{ id: REG_ID }]);
        }
        if (s.includes("FROM public.registrations AS r"))
          return rows([detailRow({ status: "CONFIRMED", confirmed_at_utc: NOW.toISOString() })]);
        return rows([]);
      }),
      { codeGenerator: () => `OAK-TRY${codeAttempts}-ABCD` },
    ).startOrResumeDraft(base);
    expect(retried.kind).toBe("created");

    await expect(
      createPgRegistrationRepository(
        fakeExec((s) => {
          if (s.includes("FROM public.events AS e")) return rows([eventRow()]);
          if (s.includes("FROM public.event_modalities AS em")) return rows([modRow()]);
          if (s.includes("oak_select_active_price_tier")) return rows([tierRow()]);
          if (s.includes("INSERT INTO public.registrations")) {
            throw Object.assign(new Error("dup"), {
              code: "23505",
              constraint: "registrations_code_key",
            });
          }
          return rows([]);
        }),
        { codeGenerator: () => "OAK-SAME-CODE" },
      ).startOrResumeDraft(base),
    ).rejects.toThrow();

    await expect(
      createPgRegistrationRepository(
        fakeExec((s) => {
          if (s.includes("FROM public.events AS e")) return rows([eventRow()]);
          if (s.includes("FROM public.event_modalities AS em")) return rows([modRow()]);
          if (s.includes("oak_select_active_price_tier")) return rows([tierRow()]);
          if (s.includes("INSERT INTO public.registrations")) throw new Error("boom");
          return rows([]);
        }),
      ).startOrResumeDraft(base),
    ).rejects.toThrow("boom");

    const dupActiveErr = await createPgRegistrationRepository(
      fakeExec((s) => {
        if (s.includes("FROM public.events AS e")) return rows([eventRow()]);
        if (s.includes("FROM public.event_modalities AS em")) return rows([modRow()]);
        if (s.includes("oak_select_active_price_tier")) return rows([tierRow()]);
        if (s.includes("INSERT INTO public.registrations")) {
          throw Object.assign(new Error("dup"), {
            code: "23505",
            constraint: "registrations_active_user_modality_uidx",
          });
        }
        return rows([]);
      }),
    ).startOrResumeDraft(base);
    expect(dupActiveErr.kind).toBe("duplicate_active");

    for (const [winnerRows, expected] of [
      [[{ id: REG_ID, draft_expires_at_utc: "2027-01-03T12:00:00.000Z" }], "resumed"],
      [[{ id: REG_ID, draft_expires_at_utc: "2026-12-01T00:00:00.000Z" }], "duplicate_draft"],
      [[], "duplicate_draft"],
    ] as const) {
      const r = await createPgRegistrationRepository(
        fakeExec((s) => {
          if (s.includes("FROM public.events AS e")) return rows([eventRow()]);
          if (s.includes("FROM public.event_modalities AS em")) return rows([modRow()]);
          if (s.includes("oak_select_active_price_tier")) return rows([tierRow()]);
          if (s.includes("INSERT INTO public.registrations")) {
            throw Object.assign(new Error("dup"), {
              code: "23505",
              constraint: "registrations_draft_user_modality_uidx",
            });
          }
          if (s.includes("SELECT id, draft_expires_at_utc")) return rows([...winnerRows]);
          if (s.includes("FROM public.registrations AS r")) return rows([detailRow()]);
          return rows([]);
        }),
      ).startOrResumeDraft(base);
      expect(r.kind).toBe(expected);
    }

    const rWinnerForbidden = await createPgRegistrationRepository(
      fakeExec((s) => {
        if (s.includes("FROM public.events AS e")) return rows([eventRow()]);
        if (s.includes("FROM public.event_modalities AS em")) return rows([modRow()]);
        if (s.includes("oak_select_active_price_tier")) return rows([tierRow()]);
        if (s.includes("INSERT INTO public.registrations")) {
          throw Object.assign(new Error("dup"), {
            code: "23505",
            constraint: "registrations_draft_user_modality_uidx",
          });
        }
        if (s.includes("SELECT id, draft_expires_at_utc"))
          return rows([{ id: REG_ID, draft_expires_at_utc: "2027-01-03T12:00:00.000Z" }]);
        if (s.includes("FROM public.registrations AS r"))
          return rows([detailRow({ user_id: OTHER_USER_ID })]);
        return rows([]);
      }),
    ).startOrResumeDraft(base);
    expect(rWinnerForbidden.kind).toBe("duplicate_draft");
  });
});

describe("createPgRegistrationRepository detail, modality, participant, review, cancel (unit)", () => {
  it("covers getRegistrationDetail, updateDraftModality, and timestamp/D1-09 guards", async () => {
    const getBase = { userId: USER_ID, registrationId: REG_ID, nowUtc: NOW };

    expect(
      (
        await createPgRegistrationRepository(fakeExec(() => rows([]))).getRegistrationDetail(
          getBase,
        )
      ).kind,
    ).toBe("not_found");
    expect(
      (
        await createPgRegistrationRepository(
          fakeExec(() => rows([detailRow({ user_id: OTHER_USER_ID })])),
        ).getRegistrationDetail(getBase)
      ).kind,
    ).toBe("forbidden");
    expect(
      (
        await createPgRegistrationRepository(
          fakeExec((s) =>
            s.includes("oak_select_active_price_tier")
              ? rows([])
              : rows([detailRow({ draft_expires_at_utc: "2026-12-20T00:00:00.000Z" })]),
          ),
        ).getRegistrationDetail(getBase)
      ).kind,
    ).toBe("draft_expired");

    const foundWithTierShift = await createPgRegistrationRepository(
      fakeExec((s) => {
        if (s.includes("FROM public.registrations AS r")) return rows([detailRow()]);
        if (s.includes("oak_select_active_price_tier"))
          return rows([
            tierRow({
              id: TIER_2_ID,
              amount_cents: 2800,
              management_fee_cents: 200,
              total_cents: 3000,
            }),
          ]);
        return rows([]);
      }),
    ).getRegistrationDetail(getBase);
    expect(foundWithTierShift.kind).toBe("found");
    if (foundWithTierShift.kind === "found")
      expect(foundWithTierShift.detail.priceChangedSinceDraft).toBe(true);

    // Invalid UTC timestamp & D1-09 invariant
    await expect(
      createPgRegistrationRepository(
        fakeExec((s) =>
          s.includes("oak_select_active_price_tier")
            ? rows([])
            : rows([detailRow({ created_at_utc: "not-a-timestamp" })]),
        ),
      ).getRegistrationDetail(getBase),
    ).rejects.toThrow(/Invalid UTC timestamp/);
    await expect(
      createPgRegistrationRepository(
        fakeExec((s) =>
          s.includes("oak_select_active_price_tier")
            ? rows([])
            : rows([
                detailRow({
                  participant_id: "90000000-0000-4000-8000-000000000001",
                  participant_full_name: "X",
                  participant_email: "x@oak-demo.invalid",
                  participant_document_type: "DNI",
                }),
              ]),
        ),
      ).getRegistrationDetail(getBase),
    ).rejects.toThrow(/D1-09 invariant violation/);

    // updateDraftModality
    const modBase = {
      userId: USER_ID,
      registrationId: REG_ID,
      eventModalityId: MODALITY_2_ID,
      correlationId: CORRELATION_ID,
      nowUtc: NOW,
    };
    await expect(
      createPgRegistrationRepository(fakeExec(() => rows([]))).updateDraftModality(modBase),
    ).rejects.toThrow(/returned no row/);
    await expect(
      createPgRegistrationRepository(
        fakeExec(() => {
          throw Object.assign(new Error("OAK_CAPACITY_EXHAUSTED: full"), { code: "P0001" });
        }),
      ).updateDraftModality(modBase),
    ).rejects.toMatchObject({ httpStatus: 409, code: "CAPACITY_EXHAUSTED" });
    await expect(
      createPgRegistrationRepository(
        fakeExec(() => {
          throw new Error("raw unknown db error");
        }),
      ).updateDraftModality(modBase),
    ).rejects.toThrow("raw unknown db error");

    const rpcRow = (changed: boolean) => ({
      id: REG_ID,
      previous_event_modality_id: MODALITY_ID,
      event_modality_id: MODALITY_2_ID,
      previous_price_tier_id: TIER_ID,
      price_tier_id: TIER_2_ID,
      previous_unit_amount_cents: 2200,
      unit_amount_cents: 2800,
      previous_fee_cents: 150,
      fee_cents: 200,
      previous_total_cents: 2350,
      total_cents: 3000,
      currency: "EUR",
      changed,
    });
    const modChanged = await createPgRegistrationRepository(
      fakeExec((s) => {
        if (s.includes("oak_change_draft_modality")) return rows([rpcRow(true)]);
        if (s.includes("FROM public.registrations AS r"))
          return rows([detailRow({ event_modality_id: MODALITY_2_ID })]);
        return rows([]);
      }),
    ).updateDraftModality(modBase);
    expect(modChanged.changed).toBe(true);

    const modNoop = await createPgRegistrationRepository(
      fakeExec((s) => {
        if (s.includes("oak_change_draft_modality")) return rows([rpcRow(false)]);
        if (s.includes("FROM public.registrations AS r")) return rows([detailRow()]);
        return rows([]);
      }),
    ).updateDraftModality(modBase);
    expect(modNoop.changed).toBe(false);

    await expect(
      createPgRegistrationRepository(
        fakeExec((s) => {
          if (s.includes("oak_change_draft_modality")) return rows([rpcRow(false)]);
          return rows([]);
        }),
      ).updateDraftModality(modBase),
    ).rejects.toThrow(/could not be reloaded/);
  });

  it("covers saveParticipantStep including alsoSaveToProfile sync, 42501, 0-row rollback and reload error", async () => {
    const base = {
      userId: USER_ID,
      registrationId: REG_ID,
      participant: PARTICIPANT_INPUT,
      correlationId: CORRELATION_ID,
      nowUtc: NOW,
    };

    expect(
      (await createPgRegistrationRepository(fakeExec(() => rows([]))).saveParticipantStep(base))
        .kind,
    ).toBe("not_found");
    expect(
      (
        await createPgRegistrationRepository(
          fakeExec(() => rows([ownRegRow({ user_id: OTHER_USER_ID })])),
        ).saveParticipantStep(base)
      ).kind,
    ).toBe("forbidden");
    expect(
      (
        await createPgRegistrationRepository(
          fakeExec(() => rows([ownRegRow({ status: "CONFIRMED" })])),
        ).saveParticipantStep(base)
      ).kind,
    ).toBe("not_draft");
    expect(
      (
        await createPgRegistrationRepository(
          fakeExec(() => rows([ownRegRow({ draft_expires_at_utc: "2026-12-20T00:00:00.000Z" })])),
        ).saveParticipantStep(base)
      ).kind,
    ).toBe("draft_expired");

    // 42501 on participant upsert -> REGISTRATION_NOT_DRAFT; non-42501 rethrows
    await expect(
      createPgRegistrationRepository(
        fakeExec((s) => {
          if (s.includes("WHERE r.id = $1::uuid")) return rows([ownRegRow()]);
          if (s.includes("INSERT INTO public.registration_participants"))
            throw Object.assign(new Error("rls"), { code: "42501" });
          return rows([]);
        }),
      ).saveParticipantStep(base),
    ).rejects.toMatchObject({ httpStatus: 409, code: "REGISTRATION_NOT_DRAFT" });

    await expect(
      createPgRegistrationRepository(
        fakeExec((s) => {
          if (s.includes("WHERE r.id = $1::uuid")) return rows([ownRegRow()]);
          if (s.includes("INSERT INTO public.registration_participants"))
            throw new Error("disk full");
          return rows([]);
        }),
      ).saveParticipantStep(base),
    ).rejects.toThrow("disk full");

    // touched 0 rows -> REGISTRATION_NOT_DRAFT
    await expect(
      createPgRegistrationRepository(
        fakeExec((s) => {
          if (s.includes("WHERE r.id = $1::uuid")) return rows([ownRegRow()]);
          if (s.includes("UPDATE public.registrations")) return rows([]);
          return rows([]);
        }),
      ).saveParticipantStep(base),
    ).rejects.toMatchObject({ httpStatus: 409, code: "REGISTRATION_NOT_DRAFT" });

    // Reload missing
    await expect(
      createPgRegistrationRepository(
        fakeExec((s) => {
          if (
            s.includes("LIMIT 1") &&
            s.includes("r.draft_expires_at_utc") &&
            !s.includes("event_slug")
          )
            return rows([ownRegRow()]);
          if (s.includes("UPDATE public.registrations")) return rows([{ id: REG_ID }]);
          return rows([]);
        }),
      ).saveParticipantStep(base),
    ).rejects.toThrow(/could not be reloaded/);

    // alsoSaveToProfile: true with both populated and null birthDate/phone
    for (const p of [
      {
        ...PARTICIPANT_INPUT,
        alsoSaveToProfile: true,
        birthDate: "1992-03-04",
        phone: "+34600111222",
      },
      { ...PARTICIPANT_INPUT, alsoSaveToProfile: true, birthDate: null, phone: null },
    ]) {
      const saved = await createPgRegistrationRepository(
        fakeExec((s) => {
          if (
            s.includes("LIMIT 1") &&
            !s.includes("event_slug") &&
            s.includes("FROM public.registrations AS r")
          )
            return rows([ownRegRow()]);
          if (s.includes("UPDATE public.registrations")) return rows([{ id: REG_ID }]);
          if (s.includes("INSERT INTO public.athlete_profiles")) {
            return rows([
              {
                user_id: USER_ID,
                full_name: p.fullName,
                birth_date: p.birthDate,
                phone: p.phone,
                municipality: "Madrid",
                emergency_contact_name: p.emergencyContact,
                emergency_contact_phone: "+34600999888",
                preferred_disciplines: ["trail"],
                preferred_level: "MEDIO",
                document_type: null,
                document_number: null,
              },
            ]);
          }
          if (s.includes("event_slug")) return rows([detailRow()]);
          return rows([]);
        }),
      ).saveParticipantStep({ ...base, participant: p });
      expect(saved.kind).toBe("saved");
    }
  });

  it("covers submitReviewStep and cancelDraftRegistration branches completely", async () => {
    const revBase = {
      userId: USER_ID,
      registrationId: REG_ID,
      regulationConsentVersion: "reg-v1",
      acceptEventCommunications: true,
      communicationsConsentVersion: "com-v1" as string | null,
      knownPriceTierId: TIER_ID as string | null,
      evidenceContext: `consent:web:correlation=${CORRELATION_ID}`,
      correlationId: CORRELATION_ID,
      nowUtc: NOW,
    };

    expect(
      (await createPgRegistrationRepository(fakeExec(() => rows([]))).submitReviewStep(revBase))
        .kind,
    ).toBe("not_found");
    expect(
      (
        await createPgRegistrationRepository(
          fakeExec(() => rows([ownRegRow({ user_id: OTHER_USER_ID })])),
        ).submitReviewStep(revBase)
      ).kind,
    ).toBe("forbidden");
    expect(
      (
        await createPgRegistrationRepository(
          fakeExec(() => rows([ownRegRow({ status: "CANCELLED" })])),
        ).submitReviewStep(revBase)
      ).kind,
    ).toBe("not_draft");
    expect(
      (
        await createPgRegistrationRepository(
          fakeExec(() => rows([ownRegRow({ draft_expires_at_utc: "2026-12-20T00:00:00.000Z" })])),
        ).submitReviewStep(revBase)
      ).kind,
    ).toBe("draft_expired");

    expect(
      (
        await createPgRegistrationRepository(
          fakeExec((s) =>
            s.includes("FROM public.registrations AS r") ? rows([ownRegRow()]) : rows([]),
          ),
        ).submitReviewStep(revBase)
      ).kind,
    ).toBe("stage_incomplete");

    expect(
      (
        await createPgRegistrationRepository(
          fakeExec((s) => {
            if (s.includes("FROM public.registrations AS r")) return rows([ownRegRow()]);
            if (s.includes("FROM public.registration_participants")) return rows([{ id: "p1" }]);
            if (s.includes("FROM public.events AS e"))
              return rows([eventRow({ event_status: "CLOSED" })]);
            return rows([]);
          }),
        ).submitReviewStep(revBase)
      ).kind,
    ).toBe("event_not_open");

    expect(
      (
        await createPgRegistrationRepository(
          fakeExec((s) => {
            if (s.includes("FROM public.registrations AS r")) return rows([ownRegRow()]);
            if (s.includes("FROM public.registration_participants")) return rows([{ id: "p1" }]);
            if (s.includes("FROM public.events AS e"))
              return rows([eventRow({ registration_closes_at_utc: "2026-12-27T10:00:00Z" })]);
            return rows([]);
          }),
        ).submitReviewStep(revBase)
      ).kind,
    ).toBe("deadline_passed");

    expect(
      (
        await createPgRegistrationRepository(
          fakeExec((s) => {
            if (s.includes("FROM public.registrations AS r")) return rows([ownRegRow()]);
            if (s.includes("FROM public.registration_participants")) return rows([{ id: "p1" }]);
            if (s.includes("FROM public.events AS e")) return rows([eventRow()]);
            return rows([]);
          }),
        ).submitReviewStep(revBase)
      ).kind,
    ).toBe("no_active_price_tier");

    expect(
      (
        await createPgRegistrationRepository(
          fakeExec((s) => {
            if (s.includes("FROM public.registrations AS r")) return rows([ownRegRow()]);
            if (s.includes("FROM public.registration_participants")) return rows([{ id: "p1" }]);
            if (s.includes("FROM public.events AS e")) return rows([eventRow()]);
            if (s.includes("oak_select_active_price_tier"))
              return rows([tierRow({ id: TIER_2_ID })]);
            return rows([]);
          }),
        ).submitReviewStep({ ...revBase, knownPriceTierId: null })
      ).kind,
    ).toBe("price_tier_changed");

    // Consent insert returns no id
    await expect(
      createPgRegistrationRepository(
        fakeExec((s) => {
          if (s.includes("FROM public.registrations AS r")) return rows([ownRegRow()]);
          if (s.includes("FROM public.registration_participants")) return rows([{ id: "p1" }]);
          if (s.includes("FROM public.events AS e")) return rows([eventRow()]);
          if (s.includes("oak_select_active_price_tier")) return rows([tierRow()]);
          return rows([]);
        }),
      ).submitReviewStep(revBase),
    ).rejects.toThrow(/returned no id/);

    // Happy insert 2 consents, then repeat 0 consents, then touched 0 rows, then reload missing
    const revOk = await createPgRegistrationRepository(
      fakeExec((s) => {
        if (s.includes("event_slug")) return rows([detailRow({ has_regulation_consent: true })]);
        if (s.includes("FROM public.registrations AS r")) return rows([ownRegRow()]);
        if (s.includes("FROM public.registration_participants")) return rows([{ id: "p1" }]);
        if (s.includes("FROM public.events AS e")) return rows([eventRow()]);
        if (s.includes("oak_select_active_price_tier")) return rows([tierRow()]);
        if (s.includes("INSERT INTO public.consent_records")) return rows([{ id: CONSENT_ID }]);
        if (s.includes("UPDATE public.registrations")) return rows([{ id: REG_ID }]);
        return rows([]);
      }),
    ).submitReviewStep(revBase);
    expect(revOk.kind).toBe("reviewed");
    if (revOk.kind === "reviewed") expect(revOk.consentsInsertedCount).toBe(2);

    const revRepeat = await createPgRegistrationRepository(
      fakeExec((s) => {
        if (s.includes("event_slug")) return rows([detailRow({ has_regulation_consent: true })]);
        if (s.includes("FROM public.registrations AS r")) return rows([ownRegRow()]);
        if (s.includes("FROM public.registration_participants")) return rows([{ id: "p1" }]);
        if (s.includes("FROM public.events AS e")) return rows([eventRow()]);
        if (s.includes("oak_select_active_price_tier")) return rows([tierRow()]);
        if (s.includes("FROM public.consent_records")) return rows([{ id: CONSENT_ID }]);
        if (s.includes("UPDATE public.registrations")) return rows([{ id: REG_ID }]);
        return rows([]);
      }),
    ).submitReviewStep({ ...revBase, communicationsConsentVersion: null });
    expect(revRepeat.kind).toBe("reviewed");
    if (revRepeat.kind === "reviewed") expect(revRepeat.consentsInsertedCount).toBe(0);

    await expect(
      createPgRegistrationRepository(
        fakeExec((s) => {
          if (s.includes("FROM public.registrations AS r")) return rows([ownRegRow()]);
          if (s.includes("FROM public.registration_participants")) return rows([{ id: "p1" }]);
          if (s.includes("FROM public.events AS e")) return rows([eventRow()]);
          if (s.includes("oak_select_active_price_tier")) return rows([tierRow()]);
          if (s.includes("FROM public.consent_records")) return rows([{ id: CONSENT_ID }]);
          if (s.includes("UPDATE public.registrations")) return rows([]);
          return rows([]);
        }),
      ).submitReviewStep({ ...revBase, communicationsConsentVersion: null }),
    ).rejects.toMatchObject({ httpStatus: 409, code: "REGISTRATION_NOT_DRAFT" });

    await expect(
      createPgRegistrationRepository(
        fakeExec((s) => {
          if (s.includes("FROM public.registrations AS r") && !s.includes("event_slug"))
            return rows([ownRegRow()]);
          if (s.includes("FROM public.registration_participants")) return rows([{ id: "p1" }]);
          if (s.includes("FROM public.events AS e")) return rows([eventRow()]);
          if (s.includes("oak_select_active_price_tier")) return rows([tierRow()]);
          if (s.includes("FROM public.consent_records")) return rows([{ id: CONSENT_ID }]);
          if (s.includes("UPDATE public.registrations")) return rows([{ id: REG_ID }]);
          return rows([]);
        }),
      ).submitReviewStep({ ...revBase, communicationsConsentVersion: null }),
    ).rejects.toThrow(/could not be reloaded/);

    // cancelDraftRegistration
    const canBase = {
      userId: USER_ID,
      registrationId: REG_ID,
      hasUserReason: true,
      userReasonLength: 10,
      correlationId: CORRELATION_ID,
      nowUtc: NOW,
    };
    expect(
      (
        await createPgRegistrationRepository(fakeExec(() => rows([]))).cancelDraftRegistration(
          canBase,
        )
      ).kind,
    ).toBe("not_found");
    expect(
      (
        await createPgRegistrationRepository(
          fakeExec(() => rows([ownRegRow({ user_id: OTHER_USER_ID })])),
        ).cancelDraftRegistration(canBase)
      ).kind,
    ).toBe("forbidden");
    expect(
      (
        await createPgRegistrationRepository(
          fakeExec(() => rows([ownRegRow({ status: "CONFIRMED" })])),
        ).cancelDraftRegistration(canBase)
      ).kind,
    ).toBe("cancel_scope_conflict");
    expect(
      (
        await createPgRegistrationRepository(
          fakeExec((s) =>
            s.includes("FROM public.registrations AS r") ? rows([ownRegRow()]) : rows([]),
          ),
        ).cancelDraftRegistration(canBase)
      ).kind,
    ).toBe("cancel_scope_conflict");

    const canOk = await createPgRegistrationRepository(
      fakeExec((s) => {
        if (s.includes("FROM public.registrations AS r") && !s.includes("event_slug"))
          return rows([ownRegRow()]);
        if (s.includes("UPDATE public.registrations")) return rows([{ id: REG_ID }]);
        if (s.includes("event_slug")) return rows([detailRow({ status: "CANCELLED" })]);
        return rows([]);
      }),
    ).cancelDraftRegistration(canBase);
    expect(canOk.kind).toBe("cancelled");

    await expect(
      createPgRegistrationRepository(
        fakeExec((s) => {
          if (s.includes("FROM public.registrations AS r") && !s.includes("event_slug"))
            return rows([ownRegRow()]);
          if (s.includes("UPDATE public.registrations")) return rows([{ id: REG_ID }]);
          return rows([]);
        }),
      ).cancelDraftRegistration(canBase),
    ).rejects.toThrow(/could not be reloaded/);
  });
});
