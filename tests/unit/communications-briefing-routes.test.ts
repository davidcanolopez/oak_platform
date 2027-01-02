import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { GET as listRouteGet } from "@/app/api/v1/pro/events/[eventId]/communications/route";
import { POST as previewRoutePost } from "@/app/api/v1/pro/events/[eventId]/communications/preview/route";
import { POST as sendRoutePost } from "@/app/api/v1/pro/events/[eventId]/communications/send/route";
import { POST as retryRoutePost } from "@/app/api/v1/pro/events/[eventId]/communications/batches/[batchId]/retry/route";
import {
  briefingConflictError,
  briefingEmailServiceUnavailableError,
  briefingEventDraftConflictError,
  briefingForbiddenError,
  briefingInvalidSelectionError,
  briefingNoRecipientsError,
  briefingNotFoundError,
  briefingOrganizationInactiveError,
  briefingUnauthorizedError,
  buildBriefingPreviewDigestCanonicalJson,
  buildBriefingSelectionCanonicalJson,
  executeListEventCommunicationsRoute,
  executePreviewOrganizerBriefingRoute,
  executeRetryBriefingBatchRoute,
  executeSendOrganizerBriefingRoute,
  listEventCommunications,
  previewOrganizerBriefing,
  retryBriefingBatch,
  sendOrganizerBriefing,
  type BriefingEmailClient,
  type BriefingOutboxRepository,
  type ClaimedBriefingOutboxRow,
} from "@/modules/communications";
import {
  buildAuthenticatedActorContext,
  createAnonymousActorContext,
  createInMemoryRateLimiter,
} from "@/modules/identity";
import type { OrganizationRepository } from "@/modules/organization";

const ORG_ID = "10000000-0000-4000-8000-000000000001";
const OWNER_ID = "20000000-0000-4000-8000-000000000001";
const ADMIN_ID = "20000000-0000-4000-8000-000000000099";
const USER_A = "20000000-0000-4000-8000-000000000010";
const EVENT_ID = "40000000-0000-4000-8000-000000000001";
const BATCH_ID = "d0000000-0000-4000-8000-000000000001";
const REG_A = "70000000-0000-4000-8000-000000000010";
const COMM_A = "b0000000-0000-4000-8000-000000000010";
const CORR_ID = "99000000-0000-4000-8000-000000000011";
const NOW = new Date("2026-12-31T10:00:00.000Z");
const APP_URL = "http://127.0.0.1:3000";
const VALID_IDEM = "briefing-idem-20261231-0001";
const SYNTHETIC_KEY = ["re", "oak_route_briefing_01"].join("_");
const NON_SYNTHETIC_EMAIL = ["external", ["oakmail", "org"].join(".")].join("@");
const FAKE_DNI = ["12345678", "Z"].join("");

const sha256 = (s: string) => createHash("sha256").update(s, "utf8").digest("hex");

function ownerActor() {
  return buildAuthenticatedActorContext({
    userId: OWNER_ID,
    platformRole: "ATHLETE",
    mfaVerified: false,
    lastAuthAtUtc: NOW.toISOString(),
    activeOrganizations: [
      { organizationId: ORG_ID, slug: "club-oak", displayName: "Club OAK", orgRole: "ORG_OWNER" },
    ],
  });
}

function adminActor() {
  return buildAuthenticatedActorContext({
    userId: ADMIN_ID,
    platformRole: "ADMIN",
    mfaVerified: true,
    lastAuthAtUtc: NOW.toISOString(),
    activeOrganizations: [],
  });
}

function validConfig() {
  return {
    ok: true as const,
    appEnv: "test",
    apiKey: SYNTHETIC_KEY,
    from: "avisos@test.oak.invalid",
    appUrl: APP_URL,
  };
}

function makeOrgRepo(orgRole: "ORG_OWNER" | "ORG_MANAGER" | "ORG_VIEWER" | null = "ORG_OWNER") {
  return {
    getActorMembershipForOrganization: vi.fn().mockResolvedValue(
      orgRole
        ? {
            organizationId: ORG_ID,
            orgRole,
            status: "ACTIVE",
            slug: "club-oak",
            displayName: "Club OAK",
          }
        : null,
    ),
  } as unknown as OrganizationRepository;
}

function computeDigest(
  subject: string,
  bodyText: string,
  recipients = [{ recipientUserId: USER_A, registrationId: REG_A }],
) {
  const selectionHash = sha256(buildBriefingSelectionCanonicalJson(EVENT_ID, [], []));
  return sha256(
    buildBriefingPreviewDigestCanonicalJson({
      eventId: EVENT_ID,
      organizationId: ORG_ID,
      selectionHash,
      sanitizedSubject: subject,
      sanitizedBodyText: bodyText,
      recipients,
    }),
  );
}

function makeClaimedRow(
  overrides: Partial<ClaimedBriefingOutboxRow> = {},
): ClaimedBriefingOutboxRow {
  return {
    id: COMM_A,
    idempotencyKey: `briefing:${BATCH_ID}:${USER_A}`,
    batchId: BATCH_ID,
    registrationId: REG_A,
    eventId: EVENT_ID,
    recipientUserId: USER_A,
    communicationType: "ORGANIZER_BRIEFING",
    provider: "resend_sandbox",
    status: "PENDING",
    templateVersion: "briefing-es-v1.0.0",
    createdAtUtc: NOW.toISOString(),
    attemptCount: 1,
    claimedUntilUtc: "2026-12-31T10:01:00.000Z",
    recipientEmail: "atleta@test.oak.invalid",
    subjectText: "Aviso importante",
    bodyText: "Recogida de dorsales en plaza a las 07:30.",
    eventTitle: "Trail Sierra",
    eventStartsAtUtc: "2027-05-10T08:00:00.000Z",
    eventTimezone: "Europe/Madrid",
    eventLocationName: "Dehesas",
    eventMunicipality: "Cercedilla",
    modalityName: "15K",
    ...overrides,
  };
}

function makeBriefingRepo(
  overrides: Partial<BriefingOutboxRepository> = {},
): BriefingOutboxRepository {
  return {
    resolveBriefingRecipients: vi.fn().mockResolvedValue({
      organizationId: ORG_ID,
      actorRole: "ORG_OWNER",
      eventStatus: "PUBLISHED",
      recipients: [{ recipientUserId: USER_A, registrationId: REG_A }],
    }),
    storeBriefingPreview: vi.fn().mockResolvedValue({
      id: "e0000000-0000-4000-8000-000000000001",
      expiresAtUtc: "2026-12-31T10:15:00.000Z",
    }),
    commitBriefingBatch: vi.fn().mockResolvedValue({
      batchId: BATCH_ID,
      eventId: EVENT_ID,
      organizationId: ORG_ID,
      totalRecipients: 1,
      sentCount: 0,
      pendingCount: 1,
      failedCount: 0,
      createdAtUtc: NOW.toISOString(),
      idempotentReplay: false,
    }),
    claimBriefingBatchOutbox: vi.fn().mockResolvedValue([makeClaimedRow()]),
    markBriefingOutboxSent: vi
      .fn()
      .mockResolvedValue({ id: COMM_A, status: "SENT", updated: true }),
    markBriefingOutboxFailed: vi
      .fn()
      .mockResolvedValue({ id: COMM_A, status: "FAILED", updated: true }),
    getBriefingBatchStatus: vi.fn().mockResolvedValue({
      batchId: BATCH_ID,
      eventId: EVENT_ID,
      provider: "resend_sandbox",
      totalRecipients: 1,
      sentCount: 1,
      pendingCount: 0,
      failedCount: 0,
      createdAtUtc: NOW.toISOString(),
    }),
    listBriefingBatches: vi.fn().mockResolvedValue({
      items: [
        {
          batchId: BATCH_ID,
          eventId: EVENT_ID,
          provider: "resend_sandbox",
          totalRecipients: 1,
          sentCount: 1,
          pendingCount: 0,
          failedCount: 0,
          createdAtUtc: NOW.toISOString(),
        },
      ],
      totalItems: 1,
    }),
    ...overrides,
  };
}

function makePostRequest(url: string, body: unknown, headers: Record<string, string> = {}) {
  return new Request(url, {
    method: "POST",
    headers: {
      origin: APP_URL,
      host: "127.0.0.1:3000",
      "content-type": "application/json",
      ...headers,
    },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

describe("P5-011 Briefing route executors & Next.js handlers", () => {
  it("handles list GET route: 200, 401 anon, 403 admin, 400 bad UUID, 422 pageSize/dup/__proto__", async () => {
    const repo = makeBriefingRepo();
    const okRes = await executeListEventCommunicationsRoute(
      new Request(`${APP_URL}/api/v1/pro/events/${EVENT_ID}/communications?pagina=1&pageSize=10`),
      EVENT_ID,
      {
        actor: ownerActor(),
        briefingRepository: repo,
        rateLimiter: createInMemoryRateLimiter(),
      },
    );
    expect(okRes.status).toBe(200);
    expect(okRes.headers["Cache-Control"]).toBe("no-store");
    expect(okRes.body).toMatchObject({ pagina: 1, pageSize: 10, totalItems: 1 });

    const anon = await executeListEventCommunicationsRoute(
      new Request(`${APP_URL}/api/v1/pro/events/${EVENT_ID}/communications`),
      EVENT_ID,
      { actor: createAnonymousActorContext(), briefingRepository: repo },
    );
    expect(anon.status).toBe(401);

    const adm = await executeListEventCommunicationsRoute(
      new Request(`${APP_URL}/api/v1/pro/events/${EVENT_ID}/communications`),
      EVENT_ID,
      { actor: adminActor(), briefingRepository: repo },
    );
    expect(adm.status).toBe(403);

    const badId = await executeListEventCommunicationsRoute(
      new Request(`${APP_URL}/api/v1/pro/events/bad/communications`),
      "bad",
      { actor: ownerActor(), briefingRepository: repo, rateLimiter: createInMemoryRateLimiter() },
    );
    expect(badId.status).toBe(400);

    const over50 = await executeListEventCommunicationsRoute(
      new Request(`${APP_URL}/api/v1/pro/events/${EVENT_ID}/communications?pageSize=51`),
      EVENT_ID,
      { actor: ownerActor(), briefingRepository: repo, rateLimiter: createInMemoryRateLimiter() },
    );
    expect(over50.status).toBe(422);

    const dup = await executeListEventCommunicationsRoute(
      new Request(`${APP_URL}/api/v1/pro/events/${EVENT_ID}/communications?pagina=1&pagina=2`),
      EVENT_ID,
      { actor: ownerActor(), briefingRepository: repo, rateLimiter: createInMemoryRateLimiter() },
    );
    expect(dup.status).toBe(422);

    const proto = await executeListEventCommunicationsRoute(
      new Request(`${APP_URL}/api/v1/pro/events/${EVENT_ID}/communications?__proto__=x`),
      EVENT_ID,
      { actor: ownerActor(), briefingRepository: repo, rateLimiter: createInMemoryRateLimiter() },
    );
    expect(proto.status).toBe(400);

    // Direct Next.js handler smoke (no session -> 401/500 fail-closed without real Supabase env).
    const handlerRes = await listRouteGet(
      new Request(`${APP_URL}/api/v1/pro/events/${EVENT_ID}/communications`),
      { params: Promise.resolve({ eventId: EVENT_ID }) },
    );
    expect([401, 500]).toContain(handlerRes.status);
  });

  it("handles preview POST route: 200, CSRF 403, 415, 400 malformed/oversized, 422 validation/sensitive", async () => {
    const repo = makeBriefingRepo();
    const orgRepo = makeOrgRepo("ORG_OWNER");
    const okRes = await executePreviewOrganizerBriefingRoute(
      makePostRequest(`${APP_URL}/api/v1/pro/events/${EVENT_ID}/communications/preview`, {
        subject: "Aviso importante",
        bodyText: "Recogida de dorsales en plaza a las 07:30.",
      }),
      EVENT_ID,
      {
        actor: ownerActor(),
        organizationRepository: orgRepo,
        briefingRepository: repo,
        rateLimiter: createInMemoryRateLimiter(),
        appUrl: APP_URL,
        appEnv: "test",
        nowUtc: NOW,
      },
    );
    expect(okRes.status).toBe(200);
    expect(okRes.body).toMatchObject({ recipientCount: 1 });

    const csrf = await executePreviewOrganizerBriefingRoute(
      makePostRequest(
        `${APP_URL}/api/v1/pro/events/${EVENT_ID}/communications/preview`,
        { subject: "Aviso", bodyText: "Texto válido de prueba." },
        { origin: "https://evil.example" },
      ),
      EVENT_ID,
      { actor: ownerActor(), appUrl: APP_URL, appEnv: "test" },
    );
    expect(csrf.status).toBe(403);

    const unsupported = await executePreviewOrganizerBriefingRoute(
      makePostRequest(
        `${APP_URL}/api/v1/pro/events/${EVENT_ID}/communications/preview`,
        "subject=a",
        { "content-type": "application/x-www-form-urlencoded" },
      ),
      EVENT_ID,
      {
        actor: ownerActor(),
        rateLimiter: createInMemoryRateLimiter(),
        appUrl: APP_URL,
        appEnv: "test",
      },
    );
    expect(unsupported.status).toBe(415);

    const empty = await executePreviewOrganizerBriefingRoute(
      makePostRequest(`${APP_URL}/api/v1/pro/events/${EVENT_ID}/communications/preview`, "   "),
      EVENT_ID,
      {
        actor: ownerActor(),
        rateLimiter: createInMemoryRateLimiter(),
        appUrl: APP_URL,
        appEnv: "test",
      },
    );
    expect(empty.status).toBe(400);

    const badJson = await executePreviewOrganizerBriefingRoute(
      makePostRequest(`${APP_URL}/api/v1/pro/events/${EVENT_ID}/communications/preview`, "{"),
      EVENT_ID,
      {
        actor: ownerActor(),
        rateLimiter: createInMemoryRateLimiter(),
        appUrl: APP_URL,
        appEnv: "test",
      },
    );
    expect(badJson.status).toBe(400);

    const tooBig = await executePreviewOrganizerBriefingRoute(
      makePostRequest(`${APP_URL}/api/v1/pro/events/${EVENT_ID}/communications/preview`, "{}", {
        "content-length": "999999",
      }),
      EVENT_ID,
      {
        actor: ownerActor(),
        rateLimiter: createInMemoryRateLimiter(),
        appUrl: APP_URL,
        appEnv: "test",
      },
    );
    expect(tooBig.status).toBe(400);

    const badField = await executePreviewOrganizerBriefingRoute(
      makePostRequest(`${APP_URL}/api/v1/pro/events/${EVENT_ID}/communications/preview`, {
        subject: "Aviso\nsalto",
        bodyText: `Mensaje con ${FAKE_DNI}`,
      }),
      EVENT_ID,
      {
        actor: ownerActor(),
        organizationRepository: orgRepo,
        briefingRepository: repo,
        rateLimiter: createInMemoryRateLimiter(),
        appUrl: APP_URL,
        appEnv: "test",
      },
    );
    expect(badField.status).toBe(422);

    const schemaBad = await executePreviewOrganizerBriefingRoute(
      makePostRequest(`${APP_URL}/api/v1/pro/events/${EVENT_ID}/communications/preview`, {
        subject: "ab",
        bodyText: "short",
      }),
      EVENT_ID,
      {
        actor: ownerActor(),
        rateLimiter: createInMemoryRateLimiter(),
        appUrl: APP_URL,
        appEnv: "test",
      },
    );
    expect(schemaBad.status).toBe(422);

    const badEventId = await executePreviewOrganizerBriefingRoute(
      makePostRequest(`${APP_URL}/api/v1/pro/events/bad/communications/preview`, {
        subject: "Aviso importante",
        bodyText: "Recogida de dorsales en plaza a las 07:30.",
      }),
      "bad",
      {
        actor: ownerActor(),
        organizationRepository: orgRepo,
        briefingRepository: repo,
        rateLimiter: createInMemoryRateLimiter(),
        appUrl: APP_URL,
        appEnv: "test",
      },
    );
    expect(badEventId.status).toBe(400);

    const nextPreview = await previewRoutePost(
      makePostRequest(
        `${APP_URL}/api/v1/pro/events/${EVENT_ID}/communications/preview`,
        { subject: "Aviso", bodyText: "Texto válido de prueba." },
        { origin: "https://evil.example" },
      ),
      { params: Promise.resolve({ eventId: EVENT_ID }) },
    );
    expect([403, 500]).toContain(nextPreview.status);
  });

  it("handles send POST route: 202, 503 fail-closed, 400 missing Idempotency-Key, replay, drift, RFC 2606 block, errors, shared 429", async () => {
    const subject = "Aviso importante";
    const bodyText = "Recogida de dorsales en plaza a las 07:30.";
    const digest = computeDigest(subject, bodyText);
    const sendEmail = vi.fn<BriefingEmailClient["sendBriefingEmail"]>().mockResolvedValue({
      ok: true,
      providerMessageId: "msg_ok_1",
    });
    const repo = makeBriefingRepo();
    const orgRepo = makeOrgRepo("ORG_OWNER");

    const missingKey = await executeSendOrganizerBriefingRoute(
      makePostRequest(`${APP_URL}/api/v1/pro/events/${EVENT_ID}/communications/send`, {
        batchId: BATCH_ID,
        previewDigest: digest,
        confirmSend: true,
        subject,
        bodyText,
      }),
      EVENT_ID,
      {
        actor: ownerActor(),
        organizationRepository: orgRepo,
        briefingRepository: repo,
        resolveConfig: validConfig,
        emailClient: { sendBriefingEmail: sendEmail },
        rateLimiter: createInMemoryRateLimiter(),
        appUrl: APP_URL,
        appEnv: "test",
        nowUtc: NOW,
      },
    );
    expect(missingKey.status).toBe(400);

    const failClosed = await executeSendOrganizerBriefingRoute(
      makePostRequest(
        `${APP_URL}/api/v1/pro/events/${EVENT_ID}/communications/send`,
        { batchId: BATCH_ID, previewDigest: digest, confirmSend: true, subject, bodyText },
        { "idempotency-key": VALID_IDEM },
      ),
      EVENT_ID,
      {
        actor: ownerActor(),
        organizationRepository: orgRepo,
        briefingRepository: repo,
        resolveConfig: () => ({ ok: false, reason: "missing_resend_api_key" }),
        rateLimiter: createInMemoryRateLimiter(),
        appUrl: APP_URL,
        appEnv: "test",
        nowUtc: NOW,
      },
    );
    expect(failClosed.status).toBe(503);
    expect(repo.commitBriefingBatch).not.toHaveBeenCalled();

    const noClient = await sendOrganizerBriefing(
      EVENT_ID,
      { batchId: BATCH_ID, previewDigest: digest, confirmSend: true, subject, bodyText },
      {
        actor: ownerActor(),
        organizationRepository: orgRepo,
        briefingRepository: repo,
        idempotencyKey: VALID_IDEM,
        resolveConfig: validConfig,
        rateLimiter: createInMemoryRateLimiter(),
        correlationId: CORR_ID,
        nowUtc: NOW,
      },
    ).catch((e: unknown) => e);
    expect(noClient).toMatchObject({ httpStatus: 503 });

    const okSend = await executeSendOrganizerBriefingRoute(
      makePostRequest(
        `${APP_URL}/api/v1/pro/events/${EVENT_ID}/communications/send`,
        { batchId: BATCH_ID, previewDigest: digest, confirmSend: true, subject, bodyText },
        { "idempotency-key": VALID_IDEM },
      ),
      EVENT_ID,
      {
        actor: ownerActor(),
        organizationRepository: orgRepo,
        briefingRepository: repo,
        resolveConfig: validConfig,
        emailClient: { sendBriefingEmail: sendEmail },
        rateLimiter: createInMemoryRateLimiter(),
        appUrl: APP_URL,
        appEnv: "test",
        nowUtc: NOW,
      },
    );
    expect(okSend.status).toBe(202);
    expect(sendEmail).toHaveBeenCalledTimes(1);

    // Idempotent replay skips claim and Resend.
    const replayRepo = makeBriefingRepo({
      commitBriefingBatch: vi.fn().mockResolvedValue({
        batchId: BATCH_ID,
        eventId: EVENT_ID,
        organizationId: ORG_ID,
        totalRecipients: 1,
        sentCount: 1,
        pendingCount: 0,
        failedCount: 0,
        createdAtUtc: NOW.toISOString(),
        idempotentReplay: true,
      }),
    });
    const replaySend = vi.fn<BriefingEmailClient["sendBriefingEmail"]>();
    const replayRes = await sendOrganizerBriefing(
      EVENT_ID,
      { batchId: BATCH_ID, previewDigest: digest, confirmSend: true, subject, bodyText },
      {
        actor: ownerActor(),
        organizationRepository: orgRepo,
        briefingRepository: replayRepo,
        idempotencyKey: VALID_IDEM,
        resolveConfig: validConfig,
        emailClient: { sendBriefingEmail: replaySend },
        rateLimiter: createInMemoryRateLimiter(),
        correlationId: CORR_ID,
        nowUtc: NOW,
      },
    );
    expect(replayRes.sentCount).toBe(1);
    expect(replayRepo.claimBriefingBatchOutbox).not.toHaveBeenCalled();
    expect(replaySend).not.toHaveBeenCalled();

    // Non-synthetic recipient blocked, transient error, thrown error, permanent error.
    const multiRepo = makeBriefingRepo({
      claimBriefingBatchOutbox: vi.fn().mockResolvedValue([
        makeClaimedRow({
          id: "b0000000-0000-4000-8000-000000000001",
          recipientEmail: NON_SYNTHETIC_EMAIL,
        }),
        makeClaimedRow({
          id: "b0000000-0000-4000-8000-000000000002",
          recipientEmail: "t1@test.oak.invalid",
        }),
        makeClaimedRow({
          id: "b0000000-0000-4000-8000-000000000003",
          recipientEmail: "t2@test.oak.invalid",
        }),
        makeClaimedRow({
          id: "b0000000-0000-4000-8000-000000000004",
          recipientEmail: "t3@test.oak.invalid",
        }),
      ]),
    });
    const multiClient = vi
      .fn<BriefingEmailClient["sendBriefingEmail"]>()
      .mockResolvedValueOnce({ ok: false, errorCode: "PROVIDER_SERVER_ERROR", permanent: false })
      .mockRejectedValueOnce(Object.assign(new Error("timeout"), { name: "TimeoutError" }))
      .mockResolvedValueOnce({ ok: false, errorCode: "PROVIDER_REJECTED_4XX", permanent: true });
    await sendOrganizerBriefing(
      EVENT_ID,
      { batchId: BATCH_ID, previewDigest: digest, confirmSend: true, subject, bodyText },
      {
        actor: ownerActor(),
        organizationRepository: orgRepo,
        briefingRepository: multiRepo,
        idempotencyKey: VALID_IDEM,
        resolveConfig: validConfig,
        emailClient: { sendBriefingEmail: multiClient },
        rateLimiter: createInMemoryRateLimiter(),
        correlationId: CORR_ID,
        nowUtc: NOW,
      },
    );
    expect(multiClient).toHaveBeenCalledTimes(3);
    expect(multiRepo.markBriefingOutboxFailed).toHaveBeenCalledTimes(4);

    // Drift -> 409; resolve 422 fallback to replay/conflict/422.
    const driftRepo = makeBriefingRepo({
      commitBriefingBatch: vi.fn().mockRejectedValue(briefingNoRecipientsError()),
    });
    await expect(
      sendOrganizerBriefing(
        EVENT_ID,
        { batchId: BATCH_ID, previewDigest: "f".repeat(64), confirmSend: true, subject, bodyText },
        {
          actor: ownerActor(),
          organizationRepository: orgRepo,
          briefingRepository: driftRepo,
          idempotencyKey: VALID_IDEM,
          resolveConfig: validConfig,
          emailClient: { sendBriefingEmail: sendEmail },
          rateLimiter: createInMemoryRateLimiter(),
          correlationId: CORR_ID,
          nowUtc: NOW,
        },
      ),
    ).rejects.toMatchObject({ httpStatus: 409 });

    const resolve422Repo = makeBriefingRepo({
      resolveBriefingRecipients: vi.fn().mockRejectedValue(briefingInvalidSelectionError()),
      commitBriefingBatch: vi.fn().mockRejectedValue(briefingNoRecipientsError()),
    });
    await expect(
      sendOrganizerBriefing(
        EVENT_ID,
        { batchId: BATCH_ID, previewDigest: digest, confirmSend: true, subject, bodyText },
        {
          actor: ownerActor(),
          organizationRepository: orgRepo,
          briefingRepository: resolve422Repo,
          idempotencyKey: VALID_IDEM,
          resolveConfig: validConfig,
          emailClient: { sendBriefingEmail: sendEmail },
          rateLimiter: createInMemoryRateLimiter(),
          correlationId: CORR_ID,
          nowUtc: NOW,
        },
      ),
    ).rejects.toMatchObject({ httpStatus: 422 });

    // Shared rate limit 10/5m between send & retry.
    const sharedLimiter = createInMemoryRateLimiter({ now: () => 5_000_000 });
    for (let i = 0; i < 6; i += 1) {
      const r = await executeSendOrganizerBriefingRoute(
        makePostRequest(
          `${APP_URL}/api/v1/pro/events/${EVENT_ID}/communications/send`,
          { batchId: BATCH_ID, previewDigest: digest, confirmSend: true, subject, bodyText },
          { "idempotency-key": VALID_IDEM },
        ),
        EVENT_ID,
        {
          actor: ownerActor(),
          organizationRepository: orgRepo,
          briefingRepository: repo,
          resolveConfig: validConfig,
          emailClient: { sendBriefingEmail: sendEmail },
          rateLimiter: sharedLimiter,
          appUrl: APP_URL,
          appEnv: "test",
          nowUtc: NOW,
        },
      );
      expect(r.status).toBe(202);
    }
    for (let i = 0; i < 4; i += 1) {
      const r = await executeRetryBriefingBatchRoute(
        makePostRequest(
          `${APP_URL}/api/v1/pro/events/${EVENT_ID}/communications/batches/${BATCH_ID}/retry`,
          {},
        ),
        EVENT_ID,
        BATCH_ID,
        {
          actor: ownerActor(),
          briefingRepository: repo,
          resolveConfig: validConfig,
          emailClient: { sendBriefingEmail: sendEmail },
          rateLimiter: sharedLimiter,
          appUrl: APP_URL,
          appEnv: "test",
          nowUtc: NOW,
        },
      );
      expect(r.status).toBe(200);
    }
    const eleventh = await executeRetryBriefingBatchRoute(
      makePostRequest(
        `${APP_URL}/api/v1/pro/events/${EVENT_ID}/communications/batches/${BATCH_ID}/retry`,
        {},
      ),
      EVENT_ID,
      BATCH_ID,
      {
        actor: ownerActor(),
        briefingRepository: repo,
        resolveConfig: validConfig,
        emailClient: { sendBriefingEmail: sendEmail },
        rateLimiter: sharedLimiter,
        appUrl: APP_URL,
        appEnv: "test",
        nowUtc: NOW,
      },
    );
    expect(eleventh.status).toBe(429);
    expect(eleventh.headers["Retry-After"]).toBeDefined();

    // Retry config unavailable, missing client, bad UUIDs, unexpected 500.
    await expect(
      retryBriefingBatch(EVENT_ID, BATCH_ID, {
        actor: ownerActor(),
        briefingRepository: repo,
        resolveConfig: () => ({ ok: false, reason: "missing_email_from" }),
        rateLimiter: createInMemoryRateLimiter(),
        correlationId: CORR_ID,
        nowUtc: NOW,
      }),
    ).rejects.toMatchObject({ httpStatus: 503 });

    await expect(
      retryBriefingBatch(EVENT_ID, BATCH_ID, {
        actor: ownerActor(),
        briefingRepository: repo,
        resolveConfig: validConfig,
        rateLimiter: createInMemoryRateLimiter(),
        correlationId: CORR_ID,
        nowUtc: NOW,
      }),
    ).rejects.toMatchObject({ httpStatus: 503 });

    await expect(
      retryBriefingBatch("bad", BATCH_ID, {
        actor: ownerActor(),
        briefingRepository: repo,
        resolveConfig: validConfig,
        emailClient: { sendBriefingEmail: sendEmail },
        rateLimiter: createInMemoryRateLimiter(),
        correlationId: CORR_ID,
      }),
    ).rejects.toMatchObject({ httpStatus: 400 });

    await expect(
      retryBriefingBatch(EVENT_ID, "bad", {
        actor: ownerActor(),
        briefingRepository: repo,
        resolveConfig: validConfig,
        emailClient: { sendBriefingEmail: sendEmail },
        rateLimiter: createInMemoryRateLimiter(),
        correlationId: CORR_ID,
      }),
    ).rejects.toMatchObject({ httpStatus: 400 });

    const crashRes = await executeListEventCommunicationsRoute(
      new Request(`${APP_URL}/api/v1/pro/events/${EVENT_ID}/communications`),
      EVENT_ID,
      {
        actor: ownerActor(),
        briefingRepository: makeBriefingRepo({
          listBriefingBatches: vi.fn().mockRejectedValue(new Error("boom")),
        }),
        rateLimiter: createInMemoryRateLimiter(),
      },
    );
    expect(crashRes.status).toBe(500);

    const nextSend = await sendRoutePost(
      makePostRequest(
        `${APP_URL}/api/v1/pro/events/${EVENT_ID}/communications/send`,
        {},
        { origin: "https://evil.example" },
      ),
      { params: Promise.resolve({ eventId: EVENT_ID }) },
    );
    expect([403, 500]).toContain(nextSend.status);

    const nextRetry = await retryRoutePost(
      makePostRequest(
        `${APP_URL}/api/v1/pro/events/${EVENT_ID}/communications/batches/${BATCH_ID}/retry`,
        {},
        { origin: "https://evil.example" },
      ),
      { params: Promise.resolve({ eventId: EVENT_ID, batchId: BATCH_ID }) },
    );
    expect([403, 500]).toContain(nextRetry.status);

    // Direct coverage for domain error constructors & preview/send validation edge branches.
    expect(briefingUnauthorizedError().httpStatus).toBe(401);
    expect(briefingForbiddenError().httpStatus).toBe(403);
    expect(briefingOrganizationInactiveError().httpStatus).toBe(403);
    expect(briefingNotFoundError().httpStatus).toBe(404);
    expect(briefingEventDraftConflictError().httpStatus).toBe(409);
    expect(briefingConflictError().httpStatus).toBe(409);
    expect(briefingEmailServiceUnavailableError().httpStatus).toBe(503);

    await expect(
      previewOrganizerBriefing(
        EVENT_ID,
        { subject: "Valid", bodyText: "Valid body text." },
        {
          actor: ownerActor(),
          organizationRepository: makeOrgRepo(null),
          briefingRepository: repo,
          rateLimiter: createInMemoryRateLimiter(),
          correlationId: CORR_ID,
        },
      ),
    ).rejects.toMatchObject({ httpStatus: 403 });

    await expect(
      sendOrganizerBriefing(
        EVENT_ID,
        { batchId: BATCH_ID, previewDigest: digest, confirmSend: false, subject, bodyText },
        {
          actor: ownerActor(),
          organizationRepository: orgRepo,
          briefingRepository: repo,
          idempotencyKey: VALID_IDEM,
          resolveConfig: validConfig,
          emailClient: { sendBriefingEmail: sendEmail },
          rateLimiter: createInMemoryRateLimiter(),
          correlationId: CORR_ID,
        },
      ),
    ).rejects.toMatchObject({ httpStatus: 422 });

    await expect(
      sendOrganizerBriefing(
        "bad-uuid",
        { batchId: BATCH_ID, previewDigest: digest, confirmSend: true, subject, bodyText },
        {
          actor: ownerActor(),
          organizationRepository: orgRepo,
          briefingRepository: repo,
          idempotencyKey: VALID_IDEM,
          resolveConfig: validConfig,
          emailClient: { sendBriefingEmail: sendEmail },
          rateLimiter: createInMemoryRateLimiter(),
          correlationId: CORR_ID,
        },
      ),
    ).rejects.toMatchObject({ httpStatus: 400 });

    await expect(
      sendOrganizerBriefing(
        EVENT_ID,
        {
          batchId: BATCH_ID,
          previewDigest: digest,
          confirmSend: true,
          subject: "Bad\nsubject",
          bodyText: `Sensitive ${FAKE_DNI} text`,
        },
        {
          actor: ownerActor(),
          organizationRepository: orgRepo,
          briefingRepository: repo,
          idempotencyKey: VALID_IDEM,
          resolveConfig: validConfig,
          emailClient: { sendBriefingEmail: sendEmail },
          rateLimiter: createInMemoryRateLimiter(),
          correlationId: CORR_ID,
        },
      ),
    ).rejects.toMatchObject({ httpStatus: 422 });

    // Non-Error throw inside dispatchClaimedBriefingRows + RETRY transient branch.
    const nonErrRetryRepo = makeBriefingRepo({
      claimBriefingBatchOutbox: vi.fn().mockResolvedValue([makeClaimedRow({ attemptCount: 1 })]),
    });
    const nonErrClient = vi
      .fn<BriefingEmailClient["sendBriefingEmail"]>()
      .mockRejectedValueOnce("non-object-throw");
    await retryBriefingBatch(EVENT_ID, BATCH_ID, {
      actor: ownerActor(),
      briefingRepository: nonErrRetryRepo,
      resolveConfig: validConfig,
      emailClient: { sendBriefingEmail: nonErrClient },
      rateLimiter: createInMemoryRateLimiter(),
      correlationId: CORR_ID,
      nowUtc: NOW,
    });
    expect(nonErrRetryRepo.markBriefingOutboxFailed).toHaveBeenCalledTimes(1);

    // Exhausted retry keeps permanent failure status when transient error repeats.
    const exhaustedRepo = makeBriefingRepo({
      claimBriefingBatchOutbox: vi.fn().mockResolvedValue([makeClaimedRow({ attemptCount: 6 })]),
    });
    const transClient = vi
      .fn<BriefingEmailClient["sendBriefingEmail"]>()
      .mockResolvedValueOnce({ ok: false, errorCode: "PROVIDER_SERVER_ERROR", permanent: false });
    await retryBriefingBatch(EVENT_ID, BATCH_ID, {
      actor: ownerActor(),
      briefingRepository: exhaustedRepo,
      resolveConfig: validConfig,
      emailClient: { sendBriefingEmail: transClient },
      rateLimiter: createInMemoryRateLimiter(),
      correlationId: CORR_ID,
      nowUtc: NOW,
    });
    expect(exhaustedRepo.markBriefingOutboxFailed).toHaveBeenCalledWith(
      expect.objectContaining({ maxAttempts: 6, backoffSeconds: 0 }),
    );

    // Direct listEventCommunications with default enforceRateLimit=true.
    const directList = await listEventCommunications(
      EVENT_ID,
      {},
      {
        actor: ownerActor(),
        briefingRepository: repo,
        rateLimiter: createInMemoryRateLimiter(),
        correlationId: CORR_ID,
      },
    );
    expect(directList.totalItems).toBe(1);

    // sendOrganizerBriefing when resolve returns 422 and replay check throws 409.
    const conflictReplayRepo = makeBriefingRepo({
      resolveBriefingRecipients: vi.fn().mockRejectedValue(briefingInvalidSelectionError()),
      commitBriefingBatch: vi.fn().mockRejectedValue(briefingConflictError()),
    });
    await expect(
      sendOrganizerBriefing(
        EVENT_ID,
        { batchId: BATCH_ID, previewDigest: digest, confirmSend: true, subject, bodyText },
        {
          actor: ownerActor(),
          organizationRepository: orgRepo,
          briefingRepository: conflictReplayRepo,
          idempotencyKey: VALID_IDEM,
          resolveConfig: validConfig,
          emailClient: { sendBriefingEmail: sendEmail },
          rateLimiter: createInMemoryRateLimiter(),
          correlationId: CORR_ID,
        },
      ),
    ).rejects.toMatchObject({ httpStatus: 409 });
  });
});
