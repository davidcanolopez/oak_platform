import { beforeEach, describe, expect, it, vi } from "vitest";
import { D1_09_BLOCKED_PROFILE_KEYS } from "@/modules/athlete";
import {
  buildAuthenticatedActorContext,
  createAnonymousActorContext,
  createInMemoryRateLimiter,
  type AuthenticatedActorContext,
} from "@/modules/identity";
import {
  cancelMyRegistrationDraft,
  executeCancelRegistrationDraftRoute,
  executeSaveParticipantStepRoute,
  executeSubmitReviewStepRoute,
  getRegistrationDetail,
  resetRegistrationRateLimiterForTests,
  saveParticipantStep,
  startOrResumeRegistrationDraft,
  submitReviewAndConsentsStep,
  updateDraftModality,
  type RegistrationRepository,
} from "@/modules/registration";
import { OakErrorEnvelopeSchema } from "@/shared/contracts/http-errors";
import type { RegistrationDetailResponse } from "@/shared/contracts/registration";

const APP_URL = "http://localhost:3000";
const NOW = new Date("2026-12-27T12:00:00.000Z");
const CORRELATION_ID = "a2000000-0000-4000-8000-000000000001";
const USER_ID = "20000000-0000-4000-8000-000000000001";
const EVENT_ID = "40000000-0000-4000-8000-000000000001";
const MODALITY_ID = "50000000-0000-4000-8000-000000000001";
const TIER_ID = "60000000-0000-4000-8000-000000000001";
const REG_ID = "70000000-0000-4000-8000-000000000099";

function actorFor(platformRole: "ATHLETE" | "ADMIN" = "ATHLETE"): AuthenticatedActorContext {
  return buildAuthenticatedActorContext({
    userId: USER_ID,
    platformRole,
    mfaVerified: platformRole === "ADMIN",
    lastAuthAtUtc: NOW.toISOString(),
    activeOrganizations: [],
    nowUtc: NOW,
  });
}

function sampleDetail(overrides?: Partial<RegistrationDetailResponse>): RegistrationDetailResponse {
  return {
    id: REG_ID,
    registrationCode: "OAK-ABCD-2345",
    userId: USER_ID,
    eventId: EVENT_ID,
    eventSlug: "trail-puentes-viejas-lozoya",
    eventTitle: "Trail Puentes Viejas",
    eventStartsAtUtc: "2027-04-18T07:30:00.000Z",
    eventTimezone: "Europe/Madrid",
    eventModalityId: MODALITY_ID,
    modalityName: "Trail Corto 14K",
    priceTierId: TIER_ID,
    status: "DRAFT",
    completedStage: 2,
    pricing: { unitAmountCents: 2200, feeCents: 150, totalCents: 2350, currency: "EUR" },
    priceChangedSinceDraft: false,
    draftExpiresAtUtc: "2027-01-03T12:00:00.000Z",
    reservedUntilUtc: null,
    confirmedAtUtc: null,
    createdAtUtc: NOW.toISOString(),
    updatedAtUtc: NOW.toISOString(),
    participant: {
      id: "90000000-0000-4000-8000-000000000099",
      fullName: "Atleta Sintético Demo",
      email: "atleta.demo@oak-demo.invalid",
      birthDate: "1995-04-10",
      phone: "+34600111222",
      emergencyContact: "Contacto Demo 600111999",
      clubOrTeam: null,
      documentType: null,
      documentNumber: null,
      anonymizedAtUtc: null,
    },
    ...overrides,
  };
}

function createRepoMock(overrides?: Partial<RegistrationRepository>): RegistrationRepository {
  return {
    startOrResumeDraft: vi.fn(async () => ({
      kind: "created" as const,
      detail: sampleDetail({ completedStage: 1, participant: null }),
      recycledExpiredDraft: false,
    })),
    getRegistrationDetail: vi.fn(async () => ({ kind: "found" as const, detail: sampleDetail() })),
    updateDraftModality: vi.fn(async () => ({
      kind: "updated" as const,
      detail: sampleDetail(),
      changed: true,
    })),
    saveParticipantStep: vi.fn(async () => ({
      kind: "saved" as const,
      detail: sampleDetail({ completedStage: 2 }),
    })),
    submitReviewStep: vi.fn(async () => ({
      kind: "reviewed" as const,
      detail: sampleDetail({ completedStage: 3 }),
      consentsInsertedCount: 1,
    })),
    cancelDraftRegistration: vi.fn(async () => ({
      kind: "cancelled" as const,
      detail: sampleDetail({ status: "CANCELLED" }),
    })),
    ...overrides,
  };
}

function mutReq(urlPath: string, method: "PUT" | "POST", body: unknown, origin = APP_URL): Request {
  return new Request(`${APP_URL}${urlPath}`, {
    method,
    headers: {
      Origin: origin,
      Host: "localhost:3000",
      "Sec-Fetch-Site": origin === APP_URL ? "same-origin" : "cross-site",
      "Content-Type": "application/json",
      "x-correlation-id": CORRELATION_ID,
    },
    body: body === undefined ? "" : typeof body === "string" ? body : JSON.stringify(body),
  });
}

const VALID_PARTICIPANT = {
  fullName: "Atleta Sintético Demo",
  email: "atleta.demo@oak-demo.invalid",
  birthDate: "2008-12-27",
  phone: "+34600111222",
  emergencyContact: "Contacto Demo 600111999",
  clubOrTeam: "  ",
  alsoSaveToProfile: false,
};

describe("UC-REG-04 participant step (D1-09 & validation)", () => {
  beforeEach(() => resetRegistrationRateLimiterForTests());

  it("blocks all 13 D1-09 keys with null, empty string, and value before strictObject", async () => {
    expect(D1_09_BLOCKED_PROFILE_KEYS).toHaveLength(13);
    const repo = createRepoMock();
    for (const key of D1_09_BLOCKED_PROFILE_KEYS) {
      for (const value of [null, "", "synthetic-value"]) {
        const res = await executeSaveParticipantStepRoute(
          mutReq(`/api/v1/registrations/${REG_ID}/participant`, "PUT", {
            ...VALID_PARTICIPANT,
            [key]: value,
          }),
          REG_ID,
          {
            actor: actorFor(),
            registrationRepository: repo,
            rateLimiter: createInMemoryRateLimiter(),
            appUrl: APP_URL,
            nowUtc: NOW,
          },
        );
        expect(res.status).toBe(422);
        const env = OakErrorEnvelopeSchema.parse(res.body);
        expect(env.code).toBe("POLICY_LOCKED_BY_D1_09");
        expect(env.fieldErrors?.[0]?.field).toBe(key);
      }
    }
    expect(repo.saveParticipantStep).not.toHaveBeenCalled();
  });

  it("blocks minors (<18 UTC), rejects future dates, validates fields and maps repo outcomes", async () => {
    const repo = createRepoMock();
    const minor = await executeSaveParticipantStepRoute(
      mutReq(`/api/v1/registrations/${REG_ID}/participant`, "PUT", {
        ...VALID_PARTICIPANT,
        birthDate: "2008-12-28",
      }),
      REG_ID,
      {
        actor: actorFor(),
        registrationRepository: repo,
        rateLimiter: createInMemoryRateLimiter(),
        appUrl: APP_URL,
        nowUtc: NOW,
      },
    );
    expect(minor.status).toBe(422);
    expect(OakErrorEnvelopeSchema.parse(minor.body).code).toBe("POLICY_LOCKED_BY_D1_09");

    const future = await executeSaveParticipantStepRoute(
      mutReq(`/api/v1/registrations/${REG_ID}/participant`, "PUT", {
        ...VALID_PARTICIPANT,
        birthDate: "2026-12-28",
      }),
      REG_ID,
      {
        actor: actorFor(),
        registrationRepository: repo,
        rateLimiter: createInMemoryRateLimiter(),
        appUrl: APP_URL,
        nowUtc: NOW,
      },
    );
    expect(future.status).toBe(422);
    expect(OakErrorEnvelopeSchema.parse(future.body).fieldErrors?.[0]?.code).toBe(
      "FUTURE_BIRTH_DATE",
    );

    const badFields = await executeSaveParticipantStepRoute(
      mutReq(`/api/v1/registrations/${REG_ID}/participant`, "PUT", {
        fullName: "A",
        email: "bad",
        birthDate: "2025-02-29",
        phone: "123",
        emergencyContact: "ab",
        clubOrTeam: "<bad>",
        alsoSaveToProfile: "yes",
        extraField: "nope",
      }),
      REG_ID,
      {
        actor: actorFor(),
        registrationRepository: repo,
        rateLimiter: createInMemoryRateLimiter(),
        appUrl: APP_URL,
        nowUtc: NOW,
      },
    );
    expect(badFields.status).toBe(422);
    expect(OakErrorEnvelopeSchema.parse(badFields.body).code).toBe("VALIDATION_ERROR");

    expect(
      (
        await executeSaveParticipantStepRoute(
          mutReq(`/api/v1/registrations/${REG_ID}/participant`, "PUT", VALID_PARTICIPANT),
          REG_ID,
          {
            actor: actorFor(),
            registrationRepository: repo,
            rateLimiter: createInMemoryRateLimiter(),
            appUrl: APP_URL,
            nowUtc: NOW,
          },
        )
      ).status,
    ).toBe(200);
    expect(
      (
        await executeSaveParticipantStepRoute(
          mutReq("/api/v1/registrations/bad/participant", "PUT", VALID_PARTICIPANT),
          "bad",
          {
            actor: actorFor(),
            registrationRepository: repo,
            rateLimiter: createInMemoryRateLimiter(),
            appUrl: APP_URL,
            nowUtc: NOW,
          },
        )
      ).status,
    ).toBe(400);
    expect(
      (
        await executeSaveParticipantStepRoute(
          mutReq(`/api/v1/registrations/${REG_ID}/participant`, "PUT", "[]"),
          REG_ID,
          {
            actor: actorFor(),
            registrationRepository: repo,
            rateLimiter: createInMemoryRateLimiter(),
            appUrl: APP_URL,
            nowUtc: NOW,
          },
        )
      ).status,
    ).toBe(400);
    expect(
      (
        await executeSaveParticipantStepRoute(
          mutReq(`/api/v1/registrations/${REG_ID}/participant`, "PUT", VALID_PARTICIPANT),
          REG_ID,
          {
            actor: createAnonymousActorContext(),
            registrationRepository: repo,
            rateLimiter: createInMemoryRateLimiter(),
            appUrl: APP_URL,
            nowUtc: NOW,
          },
        )
      ).status,
    ).toBe(401);
    expect(
      (
        await executeSaveParticipantStepRoute(
          mutReq(`/api/v1/registrations/${REG_ID}/participant`, "PUT", VALID_PARTICIPANT),
          REG_ID,
          {
            actor: actorFor("ADMIN"),
            registrationRepository: repo,
            rateLimiter: createInMemoryRateLimiter(),
            appUrl: APP_URL,
            nowUtc: NOW,
          },
        )
      ).status,
    ).toBe(403);

    for (const [kind, status, code] of [
      ["not_found", 404, "REGISTRATION_NOT_FOUND"],
      ["forbidden", 403, "FORBIDDEN"],
      ["not_draft", 409, "REGISTRATION_NOT_DRAFT"],
      ["draft_expired", 410, "REGISTRATION_DRAFT_EXPIRED"],
    ] as const) {
      const r = await executeSaveParticipantStepRoute(
        mutReq(`/api/v1/registrations/${REG_ID}/participant`, "PUT", VALID_PARTICIPANT),
        REG_ID,
        {
          actor: actorFor(),
          registrationRepository: createRepoMock({
            saveParticipantStep: vi.fn(async () => ({ kind })),
          }),
          rateLimiter: createInMemoryRateLimiter(),
          appUrl: APP_URL,
          nowUtc: NOW,
        },
      );
      expect(r.status).toBe(status);
      expect(OakErrorEnvelopeSchema.parse(r.body).code).toBe(code);
    }
  });
});

describe("UC-REG-05 review and UC-REG-07 cancel (unit)", () => {
  beforeEach(() => resetRegistrationRateLimiterForTests());

  it("validates review consents, handles unknown fields and maps all repo branches", async () => {
    const repo = createRepoMock();
    expect(
      (
        await executeSubmitReviewStepRoute(
          mutReq("/api/v1/registrations/bad/review", "POST", {
            acceptEventRegulation: true,
            regulationConsentVersion: "reg-v1",
          }),
          "bad",
          {
            actor: actorFor(),
            registrationRepository: repo,
            rateLimiter: createInMemoryRateLimiter(),
            appUrl: APP_URL,
            nowUtc: NOW,
          },
        )
      ).status,
    ).toBe(400);
    expect(
      (
        await executeSubmitReviewStepRoute(
          mutReq(`/api/v1/registrations/${REG_ID}/review`, "POST", "[]"),
          REG_ID,
          {
            actor: actorFor(),
            registrationRepository: repo,
            rateLimiter: createInMemoryRateLimiter(),
            appUrl: APP_URL,
            nowUtc: NOW,
          },
        )
      ).status,
    ).toBe(400);
    expect(
      (
        await executeSubmitReviewStepRoute(
          mutReq(`/api/v1/registrations/${REG_ID}/review`, "POST", {
            acceptEventRegulation: false,
            regulationConsentVersion: "x",
            acceptEventCommunications: true,
            communicationsConsentVersion: "",
            knownPriceTierId: "bad",
            totalCents: 0,
          }),
          REG_ID,
          {
            actor: actorFor(),
            registrationRepository: repo,
            rateLimiter: createInMemoryRateLimiter(),
            appUrl: APP_URL,
            nowUtc: NOW,
          },
        )
      ).status,
    ).toBe(422);
    expect(
      (
        await executeSubmitReviewStepRoute(
          mutReq(`/api/v1/registrations/${REG_ID}/review`, "POST", {
            acceptEventRegulation: true,
            regulationConsentVersion: "reg-v1",
            acceptEventCommunications: true,
            communicationsConsentVersion: null,
          }),
          REG_ID,
          {
            actor: actorFor(),
            registrationRepository: repo,
            rateLimiter: createInMemoryRateLimiter(),
            appUrl: APP_URL,
            nowUtc: NOW,
          },
        )
      ).status,
    ).toBe(422);
    expect(
      (
        await executeSubmitReviewStepRoute(
          mutReq(`/api/v1/registrations/${REG_ID}/review`, "POST", {
            acceptEventRegulation: true,
            regulationConsentVersion: "reg-v1",
            acceptEventCommunications: false,
            communicationsConsentVersion: "x",
          }),
          REG_ID,
          {
            actor: actorFor(),
            registrationRepository: repo,
            rateLimiter: createInMemoryRateLimiter(),
            appUrl: APP_URL,
            nowUtc: NOW,
          },
        )
      ).status,
    ).toBe(422);
    expect(
      (
        await executeSubmitReviewStepRoute(
          mutReq(`/api/v1/registrations/${REG_ID}/review`, "POST", {
            acceptEventRegulation: true,
            regulationConsentVersion: "reg-v1",
            acceptEventCommunications: true,
            communicationsConsentVersion: "com-v1",
            knownPriceTierId: TIER_ID,
          }),
          REG_ID,
          {
            actor: actorFor(),
            registrationRepository: repo,
            rateLimiter: createInMemoryRateLimiter(),
            appUrl: APP_URL,
            nowUtc: NOW,
          },
        )
      ).status,
    ).toBe(200);

    for (const [kind, status, code] of [
      ["not_found", 404, "REGISTRATION_NOT_FOUND"],
      ["forbidden", 403, "FORBIDDEN"],
      ["not_draft", 409, "REGISTRATION_NOT_DRAFT"],
      ["draft_expired", 410, "REGISTRATION_DRAFT_EXPIRED"],
      ["stage_incomplete", 422, "REGISTRATION_STAGE_INCOMPLETE"],
      ["event_not_open", 409, "EVENT_NOT_OPEN_FOR_REGISTRATION"],
      ["deadline_passed", 409, "REGISTRATION_DEADLINE_PASSED"],
      ["no_active_price_tier", 409, "NO_ACTIVE_PRICE_TIER"],
      ["price_tier_changed", 409, "PRICE_TIER_CHANGED"],
    ] as const) {
      const r = await executeSubmitReviewStepRoute(
        mutReq(`/api/v1/registrations/${REG_ID}/review`, "POST", {
          acceptEventRegulation: true,
          regulationConsentVersion: "reg-v1",
        }),
        REG_ID,
        {
          actor: actorFor(),
          registrationRepository: createRepoMock({
            submitReviewStep: vi.fn(async () => ({ kind })),
          }),
          rateLimiter: createInMemoryRateLimiter(),
          appUrl: APP_URL,
          nowUtc: NOW,
        },
      );
      expect(r.status).toBe(status);
      expect(OakErrorEnvelopeSchema.parse(r.body).code).toBe(code);
    }
  });

  it("handles optional body on POST /cancel, explicit P4-004 scope conflict, and direct use-case calls", async () => {
    const repo = createRepoMock();
    expect(
      (
        await executeCancelRegistrationDraftRoute(
          mutReq(`/api/v1/registrations/${REG_ID}/cancel`, "POST", undefined),
          REG_ID,
          {
            actor: actorFor(),
            registrationRepository: repo,
            rateLimiter: createInMemoryRateLimiter(),
            appUrl: APP_URL,
            nowUtc: NOW,
          },
        )
      ).status,
    ).toBe(200);
    expect(
      (
        await executeCancelRegistrationDraftRoute(
          mutReq("/api/v1/registrations/bad/cancel", "POST", {}),
          "bad",
          {
            actor: actorFor(),
            registrationRepository: repo,
            rateLimiter: createInMemoryRateLimiter(),
            appUrl: APP_URL,
            nowUtc: NOW,
          },
        )
      ).status,
    ).toBe(400);
    expect(
      (
        await executeCancelRegistrationDraftRoute(
          mutReq(`/api/v1/registrations/${REG_ID}/cancel`, "POST", "[]"),
          REG_ID,
          {
            actor: actorFor(),
            registrationRepository: repo,
            rateLimiter: createInMemoryRateLimiter(),
            appUrl: APP_URL,
            nowUtc: NOW,
          },
        )
      ).status,
    ).toBe(400);
    expect(
      (
        await executeCancelRegistrationDraftRoute(
          mutReq(`/api/v1/registrations/${REG_ID}/cancel`, "POST", { reason: "no", extra: true }),
          REG_ID,
          {
            actor: actorFor(),
            registrationRepository: repo,
            rateLimiter: createInMemoryRateLimiter(),
            appUrl: APP_URL,
            nowUtc: NOW,
          },
        )
      ).status,
    ).toBe(422);

    const conflict = await executeCancelRegistrationDraftRoute(
      mutReq(`/api/v1/registrations/${REG_ID}/cancel`, "POST", { reason: "Cambio de planes" }),
      REG_ID,
      {
        actor: actorFor(),
        registrationRepository: createRepoMock({
          cancelDraftRegistration: vi.fn(async () => ({ kind: "cancel_scope_conflict" as const })),
        }),
        rateLimiter: createInMemoryRateLimiter(),
        appUrl: APP_URL,
        nowUtc: NOW,
      },
    );
    expect(conflict.status).toBe(409);
    const conflictEnv = OakErrorEnvelopeSchema.parse(conflict.body);
    expect(conflictEnv.code).toBe("CONFLICT");
    expect(conflictEnv.userMessageEs).toContain("P4-004");

    for (const [kind, status, code] of [
      ["not_found", 404, "REGISTRATION_NOT_FOUND"],
      ["forbidden", 403, "FORBIDDEN"],
    ] as const) {
      const r = await executeCancelRegistrationDraftRoute(
        mutReq(`/api/v1/registrations/${REG_ID}/cancel`, "POST", {}),
        REG_ID,
        {
          actor: actorFor(),
          registrationRepository: createRepoMock({
            cancelDraftRegistration: vi.fn(async () => ({ kind })),
          }),
          rateLimiter: createInMemoryRateLimiter(),
          appUrl: APP_URL,
          nowUtc: NOW,
        },
      );
      expect(r.status).toBe(status);
      expect(OakErrorEnvelopeSchema.parse(r.body).code).toBe(code);
    }

    const deps = {
      actor: actorFor(),
      registrationRepository: repo,
      rateLimiter: createInMemoryRateLimiter(),
      correlationId: CORRELATION_ID,
      nowUtc: NOW,
    };
    await startOrResumeRegistrationDraft({ eventId: EVENT_ID, eventModalityId: MODALITY_ID }, deps);
    await getRegistrationDetail(REG_ID, deps);
    await updateDraftModality(REG_ID, { eventModalityId: MODALITY_ID }, deps);
    await saveParticipantStep(REG_ID, VALID_PARTICIPANT, deps);
    await submitReviewAndConsentsStep(
      REG_ID,
      { acceptEventRegulation: true, regulationConsentVersion: "reg-v1" },
      deps,
    );
    await cancelMyRegistrationDraft(REG_ID, undefined, deps);
  });
});
