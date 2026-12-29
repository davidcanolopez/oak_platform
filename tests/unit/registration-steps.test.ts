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
  registrationPaidCancelRequiresRefundError,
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
    cancelRegistration: vi.fn(async () => ({
      kind: "cancelled" as const,
      detail: sampleDetail({ status: "CANCELLED" }),
      previousStatus: "DRAFT" as const,
      releasedSlot: false,
      failedPaymentsCount: 0,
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
          cancelRegistration: vi.fn(async () => {
            throw registrationPaidCancelRequiresRefundError();
          }),
        }),
        rateLimiter: createInMemoryRateLimiter(),
        appUrl: APP_URL,
        nowUtc: NOW,
      },
    );
    expect(conflict.status).toBe(409);
    const conflictEnv = OakErrorEnvelopeSchema.parse(conflict.body);
    expect(conflictEnv.code).toBe("REGISTRATION_PAID_CANCEL_REQUIRES_REFUND");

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
            cancelRegistration: vi.fn(async () => ({ kind })),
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

import { POST as draftsPost } from "@/app/api/v1/registrations/drafts/route";
import { GET as detailGet } from "@/app/api/v1/registrations/[registrationId]/route";
import { PATCH as modalityPatch } from "@/app/api/v1/registrations/[registrationId]/modality/route";
import { PUT as participantPut } from "@/app/api/v1/registrations/[registrationId]/participant/route";
import { POST as reviewPost } from "@/app/api/v1/registrations/[registrationId]/review/route";
import { POST as cancelPost } from "@/app/api/v1/registrations/[registrationId]/cancel/route";
import {
  executeGetRegistrationDetailRoute,
  executeStartRegistrationDraftRoute,
  executeUpdateDraftModalityRoute,
} from "@/modules/registration";
import { SaveParticipantStepRequestSchema } from "@/shared/contracts/registration";

describe("registration route.ts wrappers, index.ts default branches, and contract/app edge branches", () => {
  beforeEach(() => {
    resetRegistrationRateLimiterForTests();
    vi.stubEnv("NEXT_PUBLIC_APP_URL", APP_URL);
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:54321");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "synthetic-anon-key-test");
  });

  it("invokes all 6 Next.js route.ts handlers directly (fail-closed 403/401) and covers index.ts branches", async () => {
    const crossPost = (p: string, method: "POST" | "PATCH" | "PUT") =>
      new Request(`${APP_URL}${p}`, {
        method,
        headers: {
          Origin: "https://evil.invalid",
          Host: "localhost:3000",
          "Sec-Fetch-Site": "cross-site",
          "Content-Type": "application/json",
          "x-correlation-id": CORRELATION_ID,
        },
        body: "{}",
      });

    const params = { params: Promise.resolve({ registrationId: REG_ID }) };

    expect((await draftsPost(crossPost("/api/v1/registrations/drafts", "POST"))).status).toBe(403);
    expect(
      (await modalityPatch(crossPost(`/api/v1/registrations/${REG_ID}/modality`, "PATCH"), params))
        .status,
    ).toBe(403);
    expect(
      (
        await participantPut(
          crossPost(`/api/v1/registrations/${REG_ID}/participant`, "PUT"),
          params,
        )
      ).status,
    ).toBe(403);
    expect(
      (await reviewPost(crossPost(`/api/v1/registrations/${REG_ID}/review`, "POST"), params))
        .status,
    ).toBe(403);
    expect(
      (await cancelPost(crossPost(`/api/v1/registrations/${REG_ID}/cancel`, "POST"), params))
        .status,
    ).toBe(403);

    const getRes = await detailGet(
      new Request(`${APP_URL}/api/v1/registrations/${REG_ID}`, {
        method: "GET",
        headers: { "x-correlation-id": CORRELATION_ID },
      }),
      params,
    );
    expect([401, 500]).toContain(getRes.status);

    // Cover parseJsonPayload request.text() rejection + executeUpdateDraftModalityRoute 200 success + default env/limiter/nowUtc fallbacks
    const failingTextReq = new Request(`${APP_URL}/api/v1/registrations/drafts`, {
      method: "POST",
      headers: {
        Origin: APP_URL,
        Host: "localhost:3000",
        "Sec-Fetch-Site": "same-origin",
        "x-correlation-id": CORRELATION_ID,
      },
      body: "{}",
    });
    vi.spyOn(failingTextReq, "text").mockRejectedValueOnce(new Error("stream aborted"));
    expect(
      (
        await executeStartRegistrationDraftRoute(failingTextReq, {
          actor: actorFor(),
          registrationRepository: createRepoMock(),
        })
      ).status,
    ).toBe(400);

    const okMod = await executeUpdateDraftModalityRoute(
      new Request(`${APP_URL}/api/v1/registrations/${REG_ID}/modality`, {
        method: "PATCH",
        headers: {
          Origin: APP_URL,
          Host: "localhost:3000",
          "Sec-Fetch-Site": "same-origin",
          "Content-Type": "application/json",
          "x-correlation-id": CORRELATION_ID,
        },
        body: JSON.stringify({ eventModalityId: MODALITY_ID }),
      }),
      REG_ID,
      { actor: actorFor(), registrationRepository: createRepoMock() },
    );
    expect(okMod.status).toBe(200);

    // Exercise default rateLimiter/nowUtc/appUrl fallback on remaining executors (hitting validation/auth before DB)
    expect(
      (
        await executeGetRegistrationDetailRoute(
          new Request(`${APP_URL}/api/v1/registrations/bad`, { method: "GET" }),
          "bad",
          { actor: actorFor(), registrationRepository: createRepoMock() },
        )
      ).status,
    ).toBe(400);
    expect(
      (
        await executeSaveParticipantStepRoute(
          mutReq(`/api/v1/registrations/bad/participant`, "PUT", {}),
          "bad",
          { actor: actorFor(), registrationRepository: createRepoMock() },
        )
      ).status,
    ).toBe(400);
    expect(
      (
        await executeSubmitReviewStepRoute(
          mutReq(`/api/v1/registrations/bad/review`, "POST", {}),
          "bad",
          { actor: actorFor(), registrationRepository: createRepoMock() },
        )
      ).status,
    ).toBe(400);
    expect(
      (
        await executeCancelRegistrationDraftRoute(
          mutReq(`/api/v1/registrations/bad/cancel`, "POST", {}),
          "bad",
          { actor: actorFor(), registrationRepository: createRepoMock() },
        )
      ).status,
    ).toBe(400);

    // Exercise default repository factory fallback paths via invalid UUID / missing DB env (caught cleanly as 500 or 400)
    expect(
      (
        await executeStartRegistrationDraftRoute(
          mutReq("/api/v1/registrations/drafts", "POST", {
            eventId: "bad",
            eventModalityId: "bad",
          }),
          { actor: actorFor() },
        )
      ).status,
    ).toBe(422);
    expect(
      (
        await executeGetRegistrationDetailRoute(
          new Request(`${APP_URL}/api/v1/registrations/bad`, { method: "GET" }),
          "bad",
          { actor: actorFor() },
        )
      ).status,
    ).toBe(400);
    expect(
      (
        await executeUpdateDraftModalityRoute(
          new Request(`${APP_URL}/api/v1/registrations/bad/modality`, {
            method: "PATCH",
            headers: { Origin: APP_URL, Host: "localhost:3000", "Sec-Fetch-Site": "same-origin" },
            body: "{}",
          }),
          "bad",
          { actor: actorFor() },
        )
      ).status,
    ).toBe(400);
    expect(
      (
        await executeSaveParticipantStepRoute(
          mutReq("/api/v1/registrations/bad/participant", "PUT", {}),
          "bad",
          { actor: actorFor() },
        )
      ).status,
    ).toBe(400);
    expect(
      (
        await executeSubmitReviewStepRoute(
          mutReq("/api/v1/registrations/bad/review", "POST", {}),
          "bad",
          { actor: actorFor() },
        )
      ).status,
    ).toBe(400);
    expect(
      (
        await executeCancelRegistrationDraftRoute(
          mutReq("/api/v1/registrations/bad/cancel", "POST", {}),
          "bad",
          { actor: actorFor() },
        )
      ).status,
    ).toBe(400);
  });

  it("covers optional contract transforms and duplicate/root field error mapping branches", async () => {
    const parsedOmitted = SaveParticipantStepRequestSchema.parse({
      fullName: "Atleta Opcional",
      email: "opt@oak-demo.invalid",
      emergencyContact: "Emergencia 600111222",
      clubOrTeam: "Club Sierra",
    });
    expect(parsedOmitted.birthDate).toBeNull();
    expect(parsedOmitted.phone).toBeNull();
    expect(parsedOmitted.clubOrTeam).toBe("Club Sierra");

    const parsedNulls = SaveParticipantStepRequestSchema.parse({
      fullName: "Atleta Opcional",
      email: "opt@oak-demo.invalid",
      birthDate: null,
      phone: null,
      emergencyContact: "Emergencia 600111222",
      clubOrTeam: null,
    });
    expect(parsedNulls.birthDate).toBeNull();
    expect(parsedNulls.phone).toBeNull();
    expect(parsedNulls.clubOrTeam).toBeNull();

    const repo = createRepoMock();
    const deps = {
      actor: actorFor(),
      registrationRepository: repo,
      rateLimiter: createInMemoryRateLimiter(),
      correlationId: CORRELATION_ID,
      nowUtc: NOW,
    };

    // Trigger unrecognized_keys duplicates and default field cases
    await expect(
      startOrResumeRegistrationDraft({ eventId: "x", extra1: 1, extra2: 2 }, deps),
    ).rejects.toMatchObject({ httpStatus: 422 });
    await expect(updateDraftModality(REG_ID, { extra1: 1, extra2: 2 }, deps)).rejects.toMatchObject(
      { httpStatus: 422 },
    );
    await expect(
      saveParticipantStep(
        REG_ID,
        {
          fullName: "A",
          email: "x",
          birthDate: "bad",
          phone: "1",
          emergencyContact: "x",
          clubOrTeam: "<x>",
          alsoSaveToProfile: 1,
          extra1: 1,
        },
        deps,
      ),
    ).rejects.toMatchObject({ httpStatus: 422 });
    await expect(
      submitReviewAndConsentsStep(
        REG_ID,
        {
          acceptEventRegulation: false,
          regulationConsentVersion: "x",
          knownPriceTierId: "bad",
          extra1: 1,
        },
        deps,
      ),
    ).rejects.toMatchObject({ httpStatus: 422 });
    await expect(
      cancelMyRegistrationDraft(REG_ID, { reason: "x", extra1: 1 }, deps),
    ).rejects.toMatchObject({ httpStatus: 422 });
  });
});
