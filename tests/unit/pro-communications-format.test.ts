import { afterEach, describe, expect, it, vi } from "vitest";
import {
  isCommunicationsBrowserOffline,
  mapCommunicationsFieldId,
  mapCommunicationsFieldLabel,
  parseBriefingBatchStatusResponse,
  parseBriefingPreviewResponse,
  parseCommunicationsApiError,
  parseCommunicationsRetryAfterSeconds,
  readCommunicationsSafeJson,
} from "@/components/pro/communications/communications-api";
import {
  ANONYMIZED_PARTICIPANT_LABEL,
  buildBatchRetryOutcomeNotice,
  buildBatchSentOutcomeNotice,
  buildBriefingDraftSnapshotKey,
  buildCommunicationsHref,
  buildCommunicationsLoginHref,
  buildCommunicationsPath,
  buildProEventTabHref,
  canRetryBriefingBatch,
  canSendCommunications,
  formatBatchShortCode,
  formatBriefingBatchStatusBadge,
  formatBriefingEventStatusLabel,
  formatBriefingRemainingTime,
  formatBriefingTimestampMadrid,
  formatCommunicationsRoleLabel,
  formatModalityDistanceLabel,
  generateBriefingUuidPair,
  isValidCommunicationsUuid,
  parseCommunicationsPageParam,
  projectBriefingParticipantOption,
  validateBriefingDraftClient,
} from "@/components/pro/communications/communications-format";

const EVENT_ID = "40000000-0000-4000-8000-000000000001";
const BATCH_ID = "a0000000-0000-4000-8000-000000000001";
const DIGEST = "a".repeat(64);

describe("communications-format", () => {
  it("validates UUIDs, roles and builds safe paths/links", () => {
    expect(isValidCommunicationsUuid(EVENT_ID)).toBe(true);
    expect(isValidCommunicationsUuid("not-a-uuid")).toBe(false);
    expect(canSendCommunications("ORG_OWNER")).toBe(true);
    expect(canSendCommunications("ORG_MANAGER")).toBe(true);
    expect(canSendCommunications("ORG_VIEWER")).toBe(false);

    expect(buildCommunicationsPath(EVENT_ID.toUpperCase())).toBe(
      `/pro/eventos/${EVENT_ID}/comunicaciones`,
    );
    expect(buildCommunicationsHref(EVENT_ID)).toBe(`/pro/eventos/${EVENT_ID}/comunicaciones`);
    expect(buildCommunicationsHref(EVENT_ID, 3)).toBe(
      `/pro/eventos/${EVENT_ID}/comunicaciones?pagina=3`,
    );
    expect(buildCommunicationsHref(EVENT_ID, 0)).toBe(`/pro/eventos/${EVENT_ID}/comunicaciones`);

    expect(buildCommunicationsLoginHref(`/pro/eventos/${EVENT_ID}/comunicaciones`)).toBe(
      `/entrar?returnTo=${encodeURIComponent(`/pro/eventos/${EVENT_ID}/comunicaciones`)}`,
    );
    expect(buildCommunicationsLoginHref("https://evil.example/phish", true)).toBe(
      `/entrar?returnTo=${encodeURIComponent("/pro/eventos")}&motivo=sesion-expirada`,
    );

    expect(buildProEventTabHref(EVENT_ID, "edicion")).toBe(`/pro/eventos/${EVENT_ID}`);
    expect(buildProEventTabHref(EVENT_ID, "publicacion")).toBe(
      `/pro/eventos/${EVENT_ID}?vista=publicacion`,
    );
  });

  it("parses pagina query parameter fail-closed", () => {
    expect(parseCommunicationsPageParam(undefined)).toEqual({ pagina: 1, hadInvalidPage: false });
    expect(parseCommunicationsPageParam("")).toEqual({ pagina: 1, hadInvalidPage: false });
    expect(parseCommunicationsPageParam(["1", "2"])).toEqual({ pagina: 1, hadInvalidPage: true });
    expect(parseCommunicationsPageParam("0")).toEqual({ pagina: 1, hadInvalidPage: true });
    expect(parseCommunicationsPageParam("abc")).toEqual({ pagina: 1, hadInvalidPage: true });
    expect(parseCommunicationsPageParam("1001")).toEqual({ pagina: 1, hadInvalidPage: true });
    expect(parseCommunicationsPageParam("4")).toEqual({ pagina: 4, hadInvalidPage: false });
  });

  it("strictly minimizes participant PII in RSC projection (C-P5COM-02)", () => {
    const active = projectBriefingParticipantOption({
      registrationId: "70000000-0000-4000-8000-000000000003",
      registrationCode: "OAK-DEMO-2027-0003",
      eventModalityId: "50000000-0000-4000-8000-000000000001",
      modalityName: "Trail Corto 14K",
      fullName: "Participante Sintética",
      anonymizedAtUtc: null,
    });
    expect(Object.keys(active).sort()).toEqual([
      "displayName",
      "eventModalityId",
      "modalityName",
      "registrationCode",
      "registrationId",
    ]);
    expect(active.displayName).toBe("Participante Sintética");

    const anonymized = projectBriefingParticipantOption({
      registrationId: "70000000-0000-4000-8000-000000000009",
      registrationCode: "OAK-DEMO-2027-0009",
      eventModalityId: "50000000-0000-4000-8000-000000000001",
      modalityName: "Trail Corto 14K",
      fullName: "Nombre Que No Debe Filtrarse",
      anonymizedAtUtc: "2026-12-20T10:00:00Z",
    });
    expect(anonymized.displayName).toBe(ANONYMIZED_PARTICIPANT_LABEL);
    expect(Object.keys(anonymized).sort()).toEqual([
      "displayName",
      "eventModalityId",
      "modalityName",
      "registrationCode",
      "registrationId",
    ]);
  });

  it("formats Madrid timestamps, remaining TTL, badges, roles and distances", () => {
    expect(formatBriefingTimestampMadrid("2027-04-18T07:30:00Z")).toContain("Europe/Madrid");
    expect(formatBriefingTimestampMadrid("not-a-date")).toBe("Fecha no disponible (Europe/Madrid)");

    const now = Date.parse("2027-01-02T12:00:00Z");
    expect(formatBriefingRemainingTime("bad", now)).toEqual({
      expired: true,
      label: "Vista previa caducada",
    });
    expect(formatBriefingRemainingTime("2027-01-02T11:59:59Z", now)).toEqual({
      expired: true,
      label: "Vista previa caducada (15 min)",
    });
    expect(formatBriefingRemainingTime("2027-01-02T12:02:05Z", now)).toEqual({
      expired: false,
      label: "Vigente durante 2:05",
    });

    expect(
      formatBriefingBatchStatusBadge({
        totalRecipients: 0,
        sentCount: 0,
        pendingCount: 0,
        failedCount: 0,
      }).label,
    ).toBe("Sin destinatarios");
    expect(
      formatBriefingBatchStatusBadge({
        totalRecipients: 2,
        sentCount: 0,
        pendingCount: 2,
        failedCount: 0,
      }).label,
    ).toBe("Pendiente");
    expect(
      formatBriefingBatchStatusBadge({
        totalRecipients: 2,
        sentCount: 0,
        pendingCount: 0,
        failedCount: 2,
      }).label,
    ).toBe("Fallido");
    expect(
      formatBriefingBatchStatusBadge({
        totalRecipients: 3,
        sentCount: 1,
        pendingCount: 1,
        failedCount: 1,
      }).label,
    ).toBe("Parcial");
    expect(
      formatBriefingBatchStatusBadge({
        totalRecipients: 3,
        sentCount: 3,
        pendingCount: 0,
        failedCount: 0,
      }).label,
    ).toBe("Enviado");

    expect(formatBriefingEventStatusLabel("DRAFT").label).toBe("Borrador");
    expect(formatBriefingEventStatusLabel("PUBLISHED").label).toBe("Publicada");
    expect(formatBriefingEventStatusLabel("CLOSED").label).toBe("Cerrada");
    expect(formatBriefingEventStatusLabel("CANCELLED").label).toBe("Cancelada");
    expect(formatBriefingEventStatusLabel("COMPLETED").label).toBe("Finalizada");

    expect(formatCommunicationsRoleLabel("ORG_OWNER")).toBe("Propietario/a");
    expect(formatCommunicationsRoleLabel("ORG_MANAGER")).toBe("Gestor/a");
    expect(formatCommunicationsRoleLabel("ORG_VIEWER")).toBe("Solo lectura");

    expect(formatModalityDistanceLabel(14000)).toBe("14 km");
    expect(formatModalityDistanceLabel(21097)).toBe("21,1 km");
    expect(formatModalityDistanceLabel(-10)).toBe("0 km");
  });

  it("generates distinct UUID pairs, normalizes snapshot keys and validates drafts", () => {
    const pair = generateBriefingUuidPair();
    expect(isValidCommunicationsUuid(pair.batchId)).toBe(true);
    expect(isValidCommunicationsUuid(pair.idempotencyKey)).toBe(true);
    expect(pair.batchId).not.toBe(pair.idempotencyKey);

    const k1 = buildBriefingDraftSnapshotKey({
      subject: "Aviso",
      bodyText: "Cuerpo valido",
      modalityIds: ["BBB", "aaa", "AAA"],
      registrationIds: ["2", "1"],
    });
    const k2 = buildBriefingDraftSnapshotKey({
      subject: "Aviso",
      bodyText: "Cuerpo valido",
      modalityIds: ["aaa", "bbb"],
      registrationIds: ["1", "2"],
    });
    expect(k1).toBe(k2);

    expect(
      validateBriefingDraftClient({ subject: "  Aviso salida  ", bodyText: "Hola\r\ncorredores." }),
    ).toEqual({
      valid: true,
      normalizedSubject: "Aviso salida",
      normalizedBodyText: "Hola\ncorredores.",
      fieldErrors: [],
    });

    const controlErr = validateBriefingDraftClient({
      subject: "Linea\nprohibida",
      bodyText: "Texto\u0007malo",
    });
    expect(controlErr.valid).toBe(false);
    expect(controlErr.fieldErrors).toHaveLength(2);

    const lengthErr = validateBriefingDraftClient({ subject: "ab", bodyText: "corto" });
    expect(lengthErr.valid).toBe(false);
    expect(lengthErr.fieldErrors).toHaveLength(2);

    expect(canRetryBriefingBatch({ failedCount: 0, pendingCount: 0 })).toBe(false);
    expect(canRetryBriefingBatch({ failedCount: 1, pendingCount: 0 })).toBe(true);
    expect(canRetryBriefingBatch({ failedCount: 0, pendingCount: 1 })).toBe(true);

    const partialBatch = {
      batchId: BATCH_ID,
      eventId: EVENT_ID,
      provider: "resend_sandbox" as const,
      totalRecipients: 3,
      sentCount: 2,
      pendingCount: 0,
      failedCount: 1,
      createdAtUtc: "2027-01-02T12:00:00Z",
    };
    const okBatch = { ...partialBatch, sentCount: 3, failedCount: 0 };
    expect(buildBatchRetryOutcomeNotice(partialBatch).tone).toBe("warning");
    expect(buildBatchRetryOutcomeNotice(okBatch).tone).toBe("success");
    expect(buildBatchSentOutcomeNotice(partialBatch).tone).toBe("warning");
    expect(buildBatchSentOutcomeNotice(okBatch).tone).toBe("success");
    expect(formatBatchShortCode("short-id")).toBe("short-id");
    expect(formatBatchShortCode(BATCH_ID)).toBe(`${BATCH_ID.slice(0, 8)}-${BATCH_ID.slice(-4)}`);
  });
});

describe("communications-api", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("maps field IDs/labels, parses Retry-After and validates JSON responses", async () => {
    expect(mapCommunicationsFieldId("subject")).toBe("briefing-subject");
    expect(mapCommunicationsFieldId("bodyText")).toBe("briefing-body");
    expect(mapCommunicationsFieldId("other")).toBe("");
    expect(mapCommunicationsFieldLabel("subject")).toBe("Asunto");
    expect(mapCommunicationsFieldLabel("other")).toBe("Campo del briefing");

    expect(parseCommunicationsRetryAfterSeconds(null)).toBeUndefined();
    expect(parseCommunicationsRetryAfterSeconds("abc")).toBeUndefined();
    expect(parseCommunicationsRetryAfterSeconds("0")).toBeUndefined();
    expect(parseCommunicationsRetryAfterSeconds("90000")).toBeUndefined();
    expect(parseCommunicationsRetryAfterSeconds("45")).toBe(45);

    expect(
      await readCommunicationsSafeJson(new Response(JSON.stringify({ ok: true }), { status: 200 })),
    ).toEqual({ ok: true });
    expect(await readCommunicationsSafeJson(new Response("[]", { status: 200 }))).toBeNull();
    expect(await readCommunicationsSafeJson(new Response("{bad", { status: 200 }))).toBeNull();

    expect(parseBriefingPreviewResponse(null)).toBeNull();
    expect(parseBriefingPreviewResponse({ bad: true })).toBeNull();
    expect(
      parseBriefingPreviewResponse({
        recipientCount: 2,
        sanitizedSubject: "Aviso horario",
        sanitizedBodyText: "Salida retrasada quince minutos por seguridad.",
        previewDigest: DIGEST,
        expiresAtUtc: "2027-01-02T12:15:00",
      }),
    ).toBeNull();
    expect(
      parseBriefingPreviewResponse({
        recipientCount: 2,
        sanitizedSubject: "Aviso horario",
        sanitizedBodyText: "Salida retrasada quince minutos por seguridad.",
        previewDigest: DIGEST,
        expiresAtUtc: "2027-01-02T12:15:00.99Z",
      }),
    ).toBeNull();
    expect(
      parseBriefingPreviewResponse({
        recipientCount: 2,
        sanitizedSubject: "Aviso horario",
        sanitizedBodyText: "Salida retrasada quince minutos por seguridad.",
        previewDigest: DIGEST,
        expiresAtUtc: "2027-01-02T12:15:00.000Z",
      })?.recipientCount,
    ).toBe(2);

    expect(parseBriefingBatchStatusResponse(null)).toBeNull();
    expect(parseBriefingBatchStatusResponse({ bad: true })).toBeNull();
    expect(
      parseBriefingBatchStatusResponse({
        batchId: BATCH_ID,
        eventId: EVENT_ID,
        provider: "resend_sandbox",
        totalRecipients: 2,
        sentCount: 2,
        pendingCount: 0,
        failedCount: 0,
        createdAtUtc: "2027-01-02T12:00:00Z",
      })?.batchId,
    ).toBe(BATCH_ID);
  });

  it("maps HTTP errors accurately without leaking internals", () => {
    expect(parseCommunicationsApiError(401, null, null, "Err").requiresLogin).toBe(true);
    expect(parseCommunicationsApiError(429, null, "30", "Err").description).toContain(
      "30 segundos",
    );
    expect(parseCommunicationsApiError(429, null, null, "Err").description).toContain(
      "unos segundos",
    );
    expect(parseCommunicationsApiError(503, null, null, "Err").code).toBe("SERVICE_UNAVAILABLE");
    expect(parseCommunicationsApiError(409, null, null, "Err").requiresNewPreview).toBe(true);
    expect(
      parseCommunicationsApiError(
        409,
        { code: "OAK_EVENT_DRAFT", userMessageEs: "Evento en borrador" },
        null,
        "Err",
      ).code,
    ).toBe("OAK_EVENT_DRAFT");
    expect(
      parseCommunicationsApiError(
        422,
        {
          code: "VALIDATION_ERROR",
          fieldErrors: [
            null,
            { field: "subject", code: "SENSITIVE_DATA_FORBIDDEN", userMessageEs: "Sin DNI" },
            { field: "", code: "EMPTY", userMessageEs: "Ignorar" },
          ],
        },
        null,
        "Err",
      ).code,
    ).toBe("SENSITIVE_DATA_FORBIDDEN");
    expect(parseCommunicationsApiError(422, null, null, "Err").code).toBe("VALIDATION_ERROR");
    expect(parseCommunicationsApiError(403, null, null, "Err").code).toBe("FORBIDDEN");
    expect(parseCommunicationsApiError(404, null, null, "Err").code).toBe("NOT_FOUND");
    expect(
      parseCommunicationsApiError(500, { correlationId: EVENT_ID }, null, "Fallo").description,
    ).toContain(EVENT_ID);
    expect(
      parseCommunicationsApiError(500, { correlationId: "bad" }, null, "Fallo").description,
    ).not.toContain("Referencia de soporte");

    vi.spyOn(window.navigator, "onLine", "get").mockReturnValue(false);
    expect(isCommunicationsBrowserOffline()).toBe(true);
    vi.spyOn(window.navigator, "onLine", "get").mockReturnValue(true);
    expect(isCommunicationsBrowserOffline()).toBe(false);
  });
});
