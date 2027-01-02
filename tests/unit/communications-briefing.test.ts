import { describe, expect, it, vi } from "vitest";
import {
  BRIEFING_BODY_MAX_LENGTH,
  BRIEFING_PREVIEW_TTL_MS,
  BRIEFING_RATE_LIMIT_POLICIES,
  BriefingBatchStatusResponseSchema,
  BriefingContractUtcTimestampSchema,
  BriefingPreviewRequestSchema,
  BriefingSendRequestSchema,
  EventCommunicationsListResponseSchema,
  EventCommunicationsQuerySchema,
  RESEND_MAX_RETRIES,
  assertBriefingReadRateLimit,
  assertBriefingSendRateLimit,
  assertBriefingWriteRateLimit,
  buildBriefingOutboxIdempotencyKey,
  buildBriefingPreviewDigestCanonicalJson,
  buildBriefingSelectionCanonicalJson,
  computeBriefingPreviewExpiresAtUtc,
  createPgBriefingOutboxRepository,
  createResendEmailClient,
  getDefaultBriefingRateLimiter,
  isRetryableBriefingFailureCode,
  isValidBriefingIdempotencyKeyHeader,
  normalizeSortedUniqueUuids,
  renderBriefingEmailEs,
  sanitizeBriefingBodyText,
  sanitizeBriefingSubject,
  type ResendSdkLike,
} from "@/modules/communications";
import { createInMemoryRateLimiter } from "@/modules/identity";
import type { DbExecutor } from "@/shared/infrastructure/db";

const EVENT_ID = "40000000-0000-4000-8000-000000000001";
const ORG_ID = "10000000-0000-4000-8000-000000000001";
const BATCH_ID = "d0000000-0000-4000-8000-000000000001";
const USER_A = "20000000-0000-4000-8000-000000000001";
const USER_B = "20000000-0000-4000-8000-000000000002";
const REG_A = "70000000-0000-4000-8000-000000000001";
const REG_B = "70000000-0000-4000-8000-000000000002";
const DIGEST = "a".repeat(64);
const SYNTHETIC_KEY = ["re", "oak_unit_briefing_01"].join("_");
const NON_RESERVED_EMAIL = ["corredor", ["oakmail", "org"].join(".")].join("@");
const FAKE_DNI = ["12345678", "Z"].join("");

describe("P5-011 Briefing domain contracts & sanitizers", () => {
  it("validates strict request/response schemas and rejects extra keys or pageSize > 50", () => {
    expect(
      BriefingPreviewRequestSchema.safeParse({
        subject: "Aviso operativo",
        bodyText: "Recogida de dorsales desde las 07:30 en plaza.",
      }).success,
    ).toBe(true);
    expect(
      BriefingPreviewRequestSchema.safeParse({
        subject: "Aviso operativo",
        bodyText: "Recogida de dorsales desde las 07:30 en plaza.",
        extra: "forbidden",
      }).success,
    ).toBe(false);

    expect(
      BriefingSendRequestSchema.safeParse({
        batchId: BATCH_ID,
        previewDigest: DIGEST,
        confirmSend: false,
        subject: "Aviso operativo",
        bodyText: "Recogida de dorsales desde las 07:30 en plaza.",
      }).success,
    ).toBe(false);

    expect(EventCommunicationsQuerySchema.parse({})).toEqual({ pagina: 1, pageSize: 25 });
    expect(EventCommunicationsQuerySchema.safeParse({ pagina: "0" }).success).toBe(false);
    expect(EventCommunicationsQuerySchema.safeParse({ pageSize: "51" }).success).toBe(false);
    expect(EventCommunicationsQuerySchema.safeParse({ pageSize: 50 }).success).toBe(true);

    const status = {
      batchId: BATCH_ID,
      eventId: EVENT_ID,
      provider: "resend_sandbox" as const,
      totalRecipients: 2,
      sentCount: 1,
      pendingCount: 1,
      failedCount: 0,
      createdAtUtc: "2026-12-31T10:00:00.000Z",
    };
    expect(BriefingBatchStatusResponseSchema.safeParse(status).success).toBe(true);
    expect(
      EventCommunicationsListResponseSchema.safeParse({
        items: [status],
        pagina: 1,
        pageSize: 25,
        totalItems: 1,
      }).success,
    ).toBe(true);
    expect(
      EventCommunicationsListResponseSchema.safeParse({
        items: [status],
        pagina: 1,
        pageSize: 25,
        totalItems: 1,
        totalPages: 1,
      }).success,
    ).toBe(false);
  });

  it("sanitizes plaintext subject/body and rejects control chars, bad lengths and sensitive data", () => {
    expect(sanitizeBriefingSubject("  Salida   adelantada  ")).toEqual({
      ok: true,
      value: "Salida adelantada",
    });
    expect(sanitizeBriefingSubject("Asunto\ncon salto")).toMatchObject({
      ok: false,
      code: "INVALID_SUBJECT_CONTROL_CHARS",
    });
    expect(sanitizeBriefingSubject("ab")).toMatchObject({
      ok: false,
      code: "INVALID_SUBJECT_LENGTH",
    });
    expect(sanitizeBriefingSubject(`Contacto ${NON_RESERVED_EMAIL}`)).toMatchObject({
      ok: false,
      code: "SENSITIVE_DATA_FORBIDDEN",
    });
    expect(sanitizeBriefingSubject(`Clave ${SYNTHETIC_KEY}`)).toMatchObject({
      ok: false,
      code: "SENSITIVE_DATA_FORBIDDEN",
    });

    expect(sanitizeBriefingBodyText("Línea 1\r\n\r\nLínea 2 con info@oak.invalid")).toEqual({
      ok: true,
      value: "Línea 1\n\nLínea 2 con info@oak.invalid",
    });
    expect(sanitizeBriefingBodyText("Texto\u0007inválido para prueba")).toMatchObject({
      ok: false,
      code: "INVALID_BODY_CONTROL_CHARS",
    });
    expect(sanitizeBriefingBodyText("corto")).toMatchObject({
      ok: false,
      code: "INVALID_BODY_LENGTH",
    });
    expect(sanitizeBriefingBodyText("x".repeat(BRIEFING_BODY_MAX_LENGTH + 1))).toMatchObject({
      ok: false,
      code: "INVALID_BODY_LENGTH",
    });
    expect(sanitizeBriefingBodyText(`Documento ${FAKE_DNI} no permitido`)).toMatchObject({
      ok: false,
      code: "SENSITIVE_DATA_FORBIDDEN",
    });
  });

  it("validates Idempotency-Key header strictly without allowing raw PII/HTML/whitespace/@", () => {
    expect(isValidBriefingIdempotencyKeyHeader("briefing-req-20261231-0001")).toBe(true);
    expect(isValidBriefingIdempotencyKeyHeader(null)).toBe(false);
    expect(isValidBriefingIdempotencyKeyHeader("short")).toBe(false);
    expect(isValidBriefingIdempotencyKeyHeader("k".repeat(161))).toBe(false);
    expect(isValidBriefingIdempotencyKeyHeader("bad key with space")).toBe(false);
    expect(isValidBriefingIdempotencyKeyHeader("bad<tag>key")).toBe(false);
    expect(isValidBriefingIdempotencyKeyHeader("user@oak.invalid")).toBe(false);
    expect(isValidBriefingIdempotencyKeyHeader(`bad-${FAKE_DNI}`)).toBe(false);
  });

  it("builds deterministic selection/digest payloads, outbox keys, TTL and retryability", () => {
    expect(normalizeSortedUniqueUuids([USER_B.toUpperCase(), USER_A, USER_A])).toEqual([
      USER_A,
      USER_B,
    ]);
    expect(normalizeSortedUniqueUuids(undefined)).toEqual([]);

    const sel1 = buildBriefingSelectionCanonicalJson(EVENT_ID, [USER_B, USER_A], [REG_B, REG_A]);
    const sel2 = buildBriefingSelectionCanonicalJson(EVENT_ID, [USER_A, USER_B], [REG_A, REG_B]);
    expect(sel1).toBe(sel2);

    const d1 = buildBriefingPreviewDigestCanonicalJson({
      eventId: EVENT_ID,
      organizationId: ORG_ID,
      selectionHash: DIGEST,
      sanitizedSubject: "Aviso",
      sanitizedBodyText: "Mensaje operativo para participantes.",
      recipients: [
        { recipientUserId: USER_B, registrationId: REG_B },
        { recipientUserId: USER_A, registrationId: REG_A },
      ],
    });
    const d2 = buildBriefingPreviewDigestCanonicalJson({
      eventId: EVENT_ID,
      organizationId: ORG_ID,
      selectionHash: DIGEST,
      sanitizedSubject: "Aviso",
      sanitizedBodyText: "Mensaje operativo para participantes.",
      recipients: [
        { recipientUserId: USER_A, registrationId: REG_A },
        { recipientUserId: USER_B, registrationId: REG_B },
      ],
    });
    expect(d1).toBe(d2);

    expect(buildBriefingOutboxIdempotencyKey(BATCH_ID.toUpperCase(), USER_A.toUpperCase())).toBe(
      `briefing:${BATCH_ID}:${USER_A}`,
    );
    expect(() => buildBriefingOutboxIdempotencyKey("not-a-uuid", USER_A)).toThrow();

    const now = new Date("2026-12-31T10:00:00.000Z");
    expect(computeBriefingPreviewExpiresAtUtc(now).getTime() - now.getTime()).toBe(
      BRIEFING_PREVIEW_TTL_MS,
    );

    expect(isRetryableBriefingFailureCode(null)).toBe(true);
    expect(isRetryableBriefingFailureCode("PROVIDER_SERVER_ERROR")).toBe(true);
    expect(isRetryableBriefingFailureCode("NON_SYNTHETIC_RECIPIENT_BLOCKED")).toBe(false);
    expect(isRetryableBriefingFailureCode("SKIPPED_ANONYMIZED")).toBe(false);
    expect(isRetryableBriefingFailureCode("SKIPPED_NOT_CONFIRMED")).toBe(false);
  });

  it("escapes < > & \" ' in briefing HTML strictly in memory and keeps sandbox banner", () => {
    const rendered = renderBriefingEmailEs({
      subjectText: `Aviso <script>alert("x")</script> & 'salida'`,
      bodyText: `Línea 1 <b>bold</b>\nLínea 2 & "comillas"\n\nPárrafo '2' > 1`,
      eventTitle: `Trail <img src=x onerror=alert(1)>`,
      modalityName: `15K & "Elite"`,
      eventLocationName: `Plaza 'Mayor'`,
      eventMunicipality: "Cercedilla",
      eventStartsAtUtc: "2027-05-10T08:00:00.000Z",
      eventTimezone: "Europe/Madrid",
      appUrl: "http://127.0.0.1:3000",
      appEnv: "test",
    });

    expect(rendered.html).toContain("Aviso de entorno de pruebas");
    expect(rendered.html).not.toContain("<script>");
    expect(rendered.html).not.toContain("<img ");
    expect(rendered.html).not.toContain("<b>bold</b>");
    expect(rendered.html).toContain("&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;");
    expect(rendered.html).toContain("&amp; &#39;salida&#39;");
    expect(rendered.html).toContain(
      "&lt;b&gt;bold&lt;/b&gt;<br />Línea 2 &amp; &quot;comillas&quot;",
    );
    expect(rendered.misRetosUrl).toBe("http://127.0.0.1:3000/mis-retos");
    expect(rendered.text).toContain("AVISO DE ENTORNO DE PRUEBAS");
  });

  it("dispatches briefing email through Resend client with escaped HTML, maxRetries=0 and AbortSignal", async () => {
    expect(RESEND_MAX_RETRIES).toBe(0);
    const sendMock = vi.fn<ResendSdkLike["emails"]["send"]>().mockResolvedValue({
      data: { id: "resend_msg_briefing_01" },
      error: null,
    });
    const client = createResendEmailClient({ sdkClient: { emails: { send: sendMock } } });

    const res = await client.sendBriefingEmail({
      from: "avisos@test.oak.invalid",
      to: "atleta@test.oak.invalid",
      subjectText: `Cambio <script> & "meta"`,
      bodyText: `Salida en plaza <a href="x">ver</a> a las 08:00`,
      eventTitle: "Trail Sierra",
      modalityName: "21K",
      eventLocationName: "Dehesas",
      eventMunicipality: "Cercedilla",
      eventStartsAtUtc: "2027-05-10T08:00:00.000Z",
      eventTimezone: "Europe/Madrid",
      appUrl: "http://127.0.0.1:3000",
      appEnv: "test",
      idempotencyKey: `briefing:${BATCH_ID}:${USER_A}`,
    });

    expect(res).toEqual({ ok: true, providerMessageId: "resend_msg_briefing_01" });
    expect(sendMock).toHaveBeenCalledTimes(1);
    const [payload, opts] = sendMock.mock.calls[0]!;
    expect(payload.html).not.toContain("<script>");
    expect(payload.html).not.toContain('<a href="x">');
    expect(payload.html).toContain("&lt;script&gt;");
    expect(opts.idempotencyKey).toBe(`briefing:${BATCH_ID}:${USER_A}`);
    expect(opts.signal).toBeInstanceOf(AbortSignal);
  });

  it("enforces read/write and shared pro-briefing-send-10per5m rate limit policies", () => {
    const limiter = createInMemoryRateLimiter({ now: () => 1_000_000 });
    expect(BRIEFING_RATE_LIMIT_POLICIES.SEND).toEqual({
      policyId: "pro-briefing-send-10per5m",
      maxRequests: 10,
      windowMs: 300_000,
    });

    for (let i = 0; i < 10; i += 1) {
      assertBriefingSendRateLimit(limiter, USER_A);
    }
    expect(() => assertBriefingSendRateLimit(limiter, USER_A)).toThrow(/límite/i);

    for (let i = 0; i < 60; i += 1) {
      assertBriefingReadRateLimit(limiter, USER_B);
    }
    expect(() => assertBriefingReadRateLimit(limiter, USER_B)).toThrow(/límite/i);

    for (let i = 0; i < 20; i += 1) {
      assertBriefingWriteRateLimit(limiter, USER_B);
    }
    expect(() => assertBriefingWriteRateLimit(limiter, USER_B)).toThrow(/límite/i);

    expect(typeof getDefaultBriefingRateLimiter().consume).toBe("function");
    expect(BriefingContractUtcTimestampSchema.safeParse("2026-12-31T10:00:00").success).toBe(false);
    expect(BriefingContractUtcTimestampSchema.safeParse("2026-12-31T10:00:00.12Z").success).toBe(
      false,
    );
    expect(BriefingContractUtcTimestampSchema.safeParse("2026-12-31T10:00:00Z").success).toBe(true);

    const sameUserOrdered = buildBriefingPreviewDigestCanonicalJson({
      eventId: EVENT_ID,
      organizationId: ORG_ID,
      selectionHash: DIGEST,
      sanitizedSubject: "Aviso",
      sanitizedBodyText: "Mensaje operativo para participantes.",
      recipients: [
        { recipientUserId: USER_A, registrationId: REG_B },
        { recipientUserId: USER_A, registrationId: REG_A },
      ],
    });
    expect(sameUserOrdered.indexOf(REG_A)).toBeLessThan(sameUserOrdered.indexOf(REG_B));
  });

  it("covers createPgBriefingOutboxRepository RPC wrappers and deterministic error mappings", async () => {
    const makeExecutor = (
      handler: (sql: string) => Promise<{ rows: Record<string, unknown>[]; rowCount: number }>,
    ): DbExecutor =>
      ({
        query: vi.fn(),
        close: vi.fn(),
        transaction: async (fn: (tx: { query: typeof handler }) => Promise<unknown>) =>
          fn({
            query: async (sql: string) => {
              if (sql.includes("set_config")) {
                return { rows: [], rowCount: 0 };
              }
              return handler(sql);
            },
          }),
      }) as unknown as DbExecutor;

    const okNow = new Date("2026-12-31T10:00:00.000Z");
    const repo = createPgBriefingOutboxRepository(
      makeExecutor(async (sql) => {
        if (sql.includes("oak_resolve_briefing_recipients")) {
          return {
            rows: [
              {
                organization_id: ORG_ID,
                actor_role: "ORG_OWNER",
                event_status: "PUBLISHED",
                recipient_user_id: USER_A,
                registration_id: REG_A,
              },
            ],
            rowCount: 1,
          };
        }
        if (sql.includes("oak_store_briefing_preview")) {
          return { rows: [{ id: BATCH_ID, expires_at_utc: okNow }], rowCount: 1 };
        }
        if (sql.includes("oak_commit_briefing_batch")) {
          return {
            rows: [
              {
                batch_id: BATCH_ID,
                event_id: EVENT_ID,
                organization_id: ORG_ID,
                total_recipients: 1,
                sent_count: 0,
                pending_count: 1,
                failed_count: 0,
                created_at_utc: okNow,
                idempotent_replay: false,
              },
            ],
            rowCount: 1,
          };
        }
        if (sql.includes("oak_claim_briefing_batch_outbox")) {
          return {
            rows: [
              {
                id: BATCH_ID,
                idempotency_key: `briefing:${BATCH_ID}:${USER_A}`,
                batch_id: BATCH_ID,
                registration_id: REG_A,
                event_id: EVENT_ID,
                recipient_user_id: USER_A,
                created_at_utc: okNow,
                attempt_count: 1,
                claimed_until_utc: okNow,
                recipient_email: "a@test.oak.invalid",
                subject_text: "Aviso",
                body_text: "Texto de prueba valido",
                event_title: "Trail",
                event_starts_at_utc: okNow,
                event_timezone: "Europe/Madrid",
                event_location_name: "Plaza",
                event_municipality: "Cercedilla",
                modality_name: "15K",
              },
            ],
            rowCount: 1,
          };
        }
        if (sql.includes("oak_mark_briefing_outbox_sent")) {
          return { rows: [{ id: BATCH_ID, status: "SENT", updated: true }], rowCount: 1 };
        }
        if (sql.includes("oak_mark_briefing_outbox_failed")) {
          return { rows: [{ id: BATCH_ID, status: "FAILED", updated: true }], rowCount: 1 };
        }
        if (sql.includes("oak_get_briefing_batch_status")) {
          return {
            rows: [
              {
                batch_id: BATCH_ID,
                event_id: EVENT_ID,
                total_recipients: 1,
                sent_count: 1,
                pending_count: 0,
                failed_count: 0,
                created_at_utc: okNow,
              },
            ],
            rowCount: 1,
          };
        }
        if (sql.includes("oak_list_briefing_batches")) {
          return {
            rows: [
              {
                batch_id: BATCH_ID,
                event_id: EVENT_ID,
                total_recipients: 1,
                sent_count: 1,
                pending_count: 0,
                failed_count: 0,
                created_at_utc: okNow,
                total_items: 1,
              },
            ],
            rowCount: 1,
          };
        }
        return { rows: [], rowCount: 0 };
      }),
    );

    const corr = "99000000-0000-4000-8000-000000000001";
    expect(
      (
        await repo.resolveBriefingRecipients({
          actorUserId: USER_A,
          eventId: EVENT_ID,
          modalityIds: [REG_A],
          registrationIds: [REG_B],
          allowedRoles: ["ORG_OWNER"],
          correlationId: corr,
        })
      ).recipients,
    ).toHaveLength(1);
    expect(
      (
        await repo.storeBriefingPreview({
          actorUserId: USER_A,
          eventId: EVENT_ID,
          previewDigest: DIGEST,
          expiresAtUtc: okNow,
          selectionHash: DIGEST,
          subjectText: "Aviso",
          bodyText: "Texto de prueba valido",
          recipientCount: 1,
          nowUtc: okNow,
          correlationId: corr,
        })
      ).id,
    ).toBe(BATCH_ID);
    expect(
      (
        await repo.commitBriefingBatch({
          actorUserId: USER_A,
          eventId: EVENT_ID,
          batchId: BATCH_ID,
          previewDigest: DIGEST,
          idempotencyKeyHash: DIGEST,
          selectionHash: DIGEST,
          subjectText: "Aviso",
          bodyText: "Texto de prueba valido",
          recipients: [{ recipientUserId: USER_A, registrationId: REG_A }],
          correlationId: corr,
          templateVersion: "briefing-es-v1.0.0",
          nowUtc: okNow,
        })
      ).batchId,
    ).toBe(BATCH_ID);
    expect(
      await repo.claimBriefingBatchOutbox({
        actorUserId: USER_A,
        eventId: EVENT_ID,
        batchId: BATCH_ID,
        mode: "SEND",
        maxAttempts: 5,
        leaseSeconds: 60,
        nowUtc: okNow,
        correlationId: corr,
      }),
    ).toHaveLength(1);
    expect(
      await repo.markBriefingOutboxSent({
        communicationLogId: BATCH_ID,
        batchId: BATCH_ID,
        providerMessageId: "msg_1",
        nowUtc: okNow,
        correlationId: corr,
      }),
    ).toMatchObject({ status: "SENT", updated: true });
    expect(
      await repo.markBriefingOutboxFailed({
        communicationLogId: BATCH_ID,
        batchId: BATCH_ID,
        errorCode: "PROVIDER_SERVER_ERROR",
        permanent: false,
        backoffSeconds: 60,
        maxAttempts: 5,
        nowUtc: okNow,
        correlationId: corr,
      }),
    ).toMatchObject({ status: "FAILED", updated: true });
    expect(
      await repo.getBriefingBatchStatus({
        actorUserId: USER_A,
        eventId: EVENT_ID,
        batchId: BATCH_ID,
        allowedRoles: ["ORG_VIEWER"],
        correlationId: corr,
      }),
    ).toMatchObject({ batchId: BATCH_ID, totalRecipients: 1 });
    expect(
      await repo.listBriefingBatches({
        actorUserId: USER_A,
        eventId: EVENT_ID,
        limit: 10,
        offset: 0,
        correlationId: corr,
      }),
    ).toMatchObject({ totalItems: 1 });

    // Empty rows handling.
    const emptyRepo = createPgBriefingOutboxRepository(
      makeExecutor(async () => ({ rows: [], rowCount: 0 })),
    );
    await expect(
      emptyRepo.resolveBriefingRecipients({
        actorUserId: USER_A,
        eventId: EVENT_ID,
        allowedRoles: ["ORG_OWNER"],
        correlationId: corr,
      }),
    ).rejects.toMatchObject({ httpStatus: 422 });
    await expect(
      emptyRepo.storeBriefingPreview({
        actorUserId: USER_A,
        eventId: EVENT_ID,
        previewDigest: DIGEST,
        expiresAtUtc: okNow,
        selectionHash: DIGEST,
        subjectText: "Aviso",
        bodyText: "Texto de prueba valido",
        recipientCount: 1,
        nowUtc: okNow,
        correlationId: corr,
      }),
    ).rejects.toThrow(/did not return/);
    await expect(
      emptyRepo.commitBriefingBatch({
        actorUserId: USER_A,
        eventId: EVENT_ID,
        batchId: BATCH_ID,
        previewDigest: DIGEST,
        idempotencyKeyHash: DIGEST,
        selectionHash: DIGEST,
        subjectText: "Aviso",
        bodyText: "Texto de prueba valido",
        recipients: [],
        correlationId: corr,
        templateVersion: "briefing-es-v1.0.0",
        nowUtc: okNow,
      }),
    ).rejects.toThrow(/did not return/);
    expect(
      await emptyRepo.markBriefingOutboxSent({
        communicationLogId: BATCH_ID,
        batchId: BATCH_ID,
        providerMessageId: "msg_1",
        nowUtc: okNow,
        correlationId: corr,
      }),
    ).toBeNull();
    expect(
      await emptyRepo.markBriefingOutboxFailed({
        communicationLogId: BATCH_ID,
        batchId: BATCH_ID,
        errorCode: "ERR",
        permanent: true,
        backoffSeconds: 0,
        maxAttempts: 5,
        nowUtc: okNow,
        correlationId: corr,
      }),
    ).toBeNull();
    await expect(
      emptyRepo.getBriefingBatchStatus({
        actorUserId: USER_A,
        eventId: EVENT_ID,
        batchId: BATCH_ID,
        allowedRoles: ["ORG_OWNER"],
        correlationId: corr,
      }),
    ).rejects.toMatchObject({ httpStatus: 404 });
    expect(
      await emptyRepo.listBriefingBatches({
        actorUserId: USER_A,
        eventId: EVENT_ID,
        limit: 10,
        offset: 0,
        correlationId: corr,
      }),
    ).toEqual({ items: [], totalItems: 0 });

    // Error mapping matrix.
    const errorCases: Array<[string, number | null]> = [
      ["OAK_NOT_FOUND: missing", 404],
      ["OAK_FORBIDDEN_ORG_INACTIVE: suspended", 403],
      ["OAK_FORBIDDEN: role", 403],
      ["OAK_EVENT_DRAFT: draft", 409],
      ["OAK_INVALID_SELECTION: bad", 422],
      ["OAK_NO_ELIGIBLE_RECIPIENTS: none", 422],
      ["OAK_CONFLICT: Briefing preview has expired.", 409],
      ["OAK_CONFLICT: Idempotency key hash reused.", 409],
      ["OAK_CONFLICT: Batch identifier conflicts.", 409],
      ["OAK_CONFLICT: mismatch.", 409],
      ["OAK_INVALID_ARGUMENT: bad args", 400],
      ["UNEXPECTED_DB_ERROR", null],
    ];
    for (const [msg, expectedStatus] of errorCases) {
      const errRepo = createPgBriefingOutboxRepository(
        makeExecutor(async () => {
          throw new Error(msg);
        }),
      );
      if (expectedStatus === null) {
        await expect(
          errRepo.listBriefingBatches({
            actorUserId: USER_A,
            eventId: EVENT_ID,
            limit: 10,
            offset: 0,
            correlationId: corr,
          }),
        ).rejects.toThrow("UNEXPECTED_DB_ERROR");
      } else {
        await expect(
          errRepo.listBriefingBatches({
            actorUserId: USER_A,
            eventId: EVENT_ID,
            limit: 10,
            offset: 0,
            correlationId: corr,
          }),
        ).rejects.toMatchObject({ httpStatus: expectedStatus });
      }
    }
    const nonErrorRepo = createPgBriefingOutboxRepository(
      makeExecutor(async () => {
        throw "raw-string-error";
      }),
    );
    await expect(
      nonErrorRepo.claimBriefingBatchOutbox({
        actorUserId: USER_A,
        eventId: EVENT_ID,
        batchId: BATCH_ID,
        mode: "RETRY",
        maxAttempts: 5,
        leaseSeconds: 60,
        nowUtc: okNow,
        correlationId: corr,
      }),
    ).rejects.toBe("raw-string-error");
  });
});
