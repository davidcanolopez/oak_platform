import { describe, expect, it } from "vitest";
import type {
  OrganizerEventPreview,
  OrganizerEventPrivateDetail,
} from "@/shared/contracts/organizer-ops";
import {
  buildCreateEventDraftPayload,
  buildProEventDetailHref,
  buildProEventsListHref,
  buildProEventsNewHref,
  buildProLoginHref,
  buildProSessionExpiredHref,
  buildUpdateEventDraftPatchPayload,
  createDefaultModalityDraft,
  extractCreatedEventId,
  formatChecklistSectionLabel,
  formatDisciplineLabel,
  formatDistanceKm,
  formatElevationGain,
  formatEventDateMadrid,
  formatEventStatusBadge,
  formatLevelLabel,
  formatOrgRoleLabel,
  formatPreviewCtaBlockedCopy,
  formatPreviewEventStatusBadge,
  formatPreviewPriceHeadline,
  formatTimeLimitMinutes,
  formatTotalPriceLabel,
  getInitialEditFormValues,
  getPreviewStartingActivePriceCents,
  madridDateTimeLocalToUtcIso,
  mapServerFieldId,
  parseEurToCents,
  parseEventLifecycleTransitionResponse,
  parseProApiError,
  parseProEventsListParams,
  parseProEventViewParam,
  parseRetryAfterSeconds,
  parseStrictPositiveIntClient,
  readSafeJson,
  mapServerFieldLabelEs,
  resolveChecklistSectionHref,
  resolvePreviewModalityCapacityBadgeState,
  resolveSafeMediaSrc,
  resolveSortedSafePreviewMediaList,
  slugifyEventTitle,
  toProEventEditorData,
  toProEventListItem,
  toProEventPreviewData,
  utcIsoToMadridDateTimeLocal,
  validateCancelReasonClient,
  validateCreateEventDraftClient,
  validateUpdateEventDraftClient,
} from "@/components/pro";

const ORG_1 = "10000000-0000-4000-8000-000000000001";
const EVENT_1 = "40000000-0000-4000-8000-000000000001";

const SAMPLE_DETAIL: OrganizerEventPrivateDetail = {
  id: EVENT_1,
  organizationId: ORG_1,
  slug: "trail-sierra-norte-demo",
  title: "Trail Sierra Norte Demo",
  discipline: "trail",
  status: "DRAFT",
  region: "Comunidad de Madrid",
  municipality: "Alcalá de Henares",
  locationName: "Plaza de Cervantes",
  startsAtUtc: "2027-06-15T07:30:00Z",
  registrationClosesAtUtc: "2027-06-10T21:59:00Z",
  timezone: "Europe/Madrid",
  regulationSummary: "Reglamento sintético.",
  cancellationPolicySummary: "Devolución hasta 14 días.",
  publicContactEmail: "evento@oak-demo.invalid",
  modalities: [
    {
      id: "50000000-0000-4000-8000-000000000001",
      name: "Corta 12K",
      distanceMeters: 12000,
      elevationGainMeters: 420,
      level: "MEDIO",
      timeLimitMinutes: 150,
      capacityLimit: 120,
      reservedCount: 10,
      remainingSpots: 110,
      availabilityState: "AVAILABLE",
      activePriceTier: {
        id: "60000000-0000-4000-8000-000000000001",
        label: "General",
        amountCents: 2250,
        managementFeeCents: 150,
        totalCents: 2400,
        currency: "EUR",
        validFromUtc: "2026-12-01T00:00:00Z",
        validUntilUtc: "2027-06-10T21:59:00Z",
        maxQuantity: 120,
        isCurrentlyActive: true,
      },
      priceTiers: [
        {
          id: "60000000-0000-4000-8000-000000000001",
          label: "General",
          amountCents: 2250,
          managementFeeCents: 150,
          totalCents: 2400,
          currency: "EUR",
          validFromUtc: "2026-12-01T00:00:00Z",
          validUntilUtc: "2027-06-10T21:59:00Z",
          maxQuantity: 120,
          isCurrentlyActive: true,
        },
      ],
    },
  ],
  media: [],
  privateOps: {
    eventId: EVENT_1,
    organizationId: ORG_1,
    internalNotes: "NOTA-PRIVADA-SECRETA-XYZ",
    privateOpsContactEmail: "ops-secret@oak-demo.invalid",
    privateOpsPhone: "600000999",
    commercialNotes: "COMERCIAL-SECRETO-XYZ",
    updatedAtUtc: "2026-12-28T09:00:00Z",
  },
  publishChecklist: {
    isReadyToPublish: false,
    missingChecklistItems: [
      {
        itemKey: "regulation_summary",
        section: "reglamento",
        userMessageEs: "Añade un resumen del reglamento.",
      },
    ],
  },
};

const SAMPLE_PREVIEW: OrganizerEventPreview = {
  id: EVENT_1,
  slug: "trail-sierra-norte-demo",
  title: "Trail Sierra Norte Demo",
  discipline: "trail",
  status: "DRAFT",
  region: "Comunidad de Madrid",
  municipality: "Alcalá de Henares",
  locationName: "Plaza de Cervantes",
  startsAtUtc: "2027-06-15T07:30:00Z",
  registrationClosesAtUtc: "2027-06-10T21:59:00Z",
  timezone: "Europe/Madrid",
  regulationSummary: null,
  cancellationPolicySummary: null,
  publicContactEmail: null,
  organization: {
    id: ORG_1,
    slug: "club-senderos-del-lozoya",
    displayName: "Club Deportivo Senderos del Lozoya",
    municipality: "Buitrago del Lozoya",
  },
  modalities: SAMPLE_DETAIL.modalities,
  media: [],
  isDraftPreviewBanner: true,
  interactiveCtaDisabledInPreview: true,
};

describe("pro-events-format, validation and payload builders", () => {
  it("converts EUR strings to integer cents without floating-point drift", () => {
    expect(parseEurToCents("0")).toBe(0);
    expect(parseEurToCents("19.99")).toBe(1999);
    expect(parseEurToCents("0,29")).toBe(29);
    expect(parseEurToCents("1,15")).toBe(115);
    expect(parseEurToCents("22,5")).toBe(2250);
    expect(parseEurToCents("100")).toBe(10000);
    expect(parseEurToCents("")).toBeNull();
    expect(parseEurToCents("-1")).toBeNull();
    expect(parseEurToCents("12,345")).toBeNull();
    expect(parseEurToCents("abc")).toBeNull();
    expect(parseEurToCents("99999999999")).toBeNull();
    expect(parseEurToCents("25000000")).toBeNull();
  });

  it("converts Europe/Madrid datetime-local to UTC ISO respecting CET/CEST DST", () => {
    expect(madridDateTimeLocalToUtcIso("2027-01-15T10:30")).toBe("2027-01-15T09:30:00Z");
    expect(madridDateTimeLocalToUtcIso("2027-07-15T10:30")).toBe("2027-07-15T08:30:00Z");
    expect(utcIsoToMadridDateTimeLocal("2027-01-15T09:30:00Z")).toBe("2027-01-15T10:30");
    expect(utcIsoToMadridDateTimeLocal("2027-07-15T08:30:00Z")).toBe("2027-07-15T10:30");
    expect(utcIsoToMadridDateTimeLocal("invalid")).toBe("");
    expect(madridDateTimeLocalToUtcIso("2027-02-31T10:00")).toBeNull();
    expect(madridDateTimeLocalToUtcIso("2027-13-01T10:00")).toBeNull();
    expect(madridDateTimeLocalToUtcIso("not-a-date")).toBeNull();
    expect(madridDateTimeLocalToUtcIso("2027-03-28T02:30")).toBeNull();
  });

  it("handles slugs, URL params, labels, media safety and projections", () => {
    expect(slugifyEventTitle("Trail Alcalá de Henares 2027!")).toBe("trail-alcala-de-henares-2027");
    expect(parseStrictPositiveIntClient("12", 1)).toBe(12);
    expect(parseStrictPositiveIntClient("0", 1)).toBeNull();
    expect(parseStrictPositiveIntClient("0", 0)).toBe(0);
    expect(parseStrictPositiveIntClient("-5", 0)).toBeNull();

    expect(buildProLoginHref("/pro/eventos")).toBe("/entrar?returnTo=%2Fpro%2Feventos");
    expect(buildProLoginHref("https://evil.example")).toBe("/entrar?returnTo=%2Fpro%2Feventos");
    expect(buildProSessionExpiredHref("/pro/eventos/nuevo")).toBe(
      "/entrar?returnTo=%2Fpro%2Feventos%2Fnuevo&motivo=sesion-expirada",
    );
    expect(buildProSessionExpiredHref("https://evil.example")).toBe(
      "/entrar?returnTo=%2Fpro%2Feventos&motivo=sesion-expirada",
    );
    expect(buildProEventsListHref({ orgId: ORG_1, estado: "DRAFT", pagina: 2 })).toBe(
      `/pro/eventos?org=${ORG_1}&estado=DRAFT&pagina=2`,
    );
    expect(buildProEventsListHref({ orgId: "bad" })).toBe("/pro/eventos");
    expect(buildProEventDetailHref(EVENT_1)).toBe(`/pro/eventos/${EVENT_1}`);
    expect(buildProEventDetailHref(EVENT_1, "vista-previa")).toBe(
      `/pro/eventos/${EVENT_1}?vista=vista-previa`,
    );
    expect(buildProEventsNewHref(ORG_1)).toBe(`/pro/eventos/nuevo?org=${ORG_1}`);
    expect(buildProEventsNewHref()).toBe("/pro/eventos/nuevo");

    expect(parseProEventsListParams({ org: ORG_1, estado: "draft", pagina: "3" })).toEqual({
      orgId: ORG_1,
      estado: "DRAFT",
      pagina: 3,
      hadInvalidParams: false,
    });
    expect(parseProEventsListParams({ org: "bad", estado: "NOPE", pagina: "0" })).toEqual({
      orgId: null,
      estado: null,
      pagina: 1,
      hadInvalidParams: true,
    });
    expect(
      parseProEventsListParams({ org: ["a"], estado: ["b"], pagina: "abc" }).hadInvalidParams,
    ).toBe(true);

    expect(parseProEventViewParam(undefined)).toEqual({ view: "edicion", hadInvalidView: false });
    expect(parseProEventViewParam("")).toEqual({ view: "edicion", hadInvalidView: false });
    expect(parseProEventViewParam(["edicion"])).toEqual({ view: "edicion", hadInvalidView: true });
    expect(parseProEventViewParam("modalidades")).toEqual({
      view: "modalidades",
      hadInvalidView: false,
    });
    expect(parseProEventViewParam("publicacion")).toEqual({
      view: "publicacion",
      hadInvalidView: false,
    });
    expect(parseProEventViewParam("vista-previa")).toEqual({
      view: "vista-previa",
      hadInvalidView: false,
    });
    expect(parseProEventViewParam("otra")).toEqual({ view: "edicion", hadInvalidView: true });

    expect(formatEventDateMadrid("bad")).toBe("Fecha por confirmar (Europe/Madrid)");
    expect(formatEventDateMadrid("2027-06-15T07:30:00Z")).toContain("Europe/Madrid");
    expect(formatDistanceKm(14500)).toContain("14,5");
    expect(formatElevationGain(0)).toBe("0 m");
    expect(formatElevationGain(1250)).toContain("250");
    expect(formatTimeLimitMinutes(45)).toBe("45 min");
    expect(formatTimeLimitMinutes(120)).toBe("2 h");
    expect(formatTimeLimitMinutes(150)).toBe("2 h 30 min");
    expect(formatTotalPriceLabel(0)).toBe("Gratuita (0,00 EUR)");
    expect(formatTotalPriceLabel(2400)).toContain("24,00");
    expect(formatDisciplineLabel("trail")).toBe("Trail");
    expect(formatDisciplineLabel("running")).toBe("Running");
    expect(formatLevelLabel("INICIACION")).toBe("Iniciación");
    expect(formatLevelLabel("MEDIO")).toBe("Medio");
    expect(formatLevelLabel("AVANZADO")).toBe("Avanzado");
    expect(formatOrgRoleLabel("ORG_OWNER")).toBe("Propietario/a");
    expect(formatOrgRoleLabel("ORG_MANAGER")).toBe("Gestor/a");
    expect(formatOrgRoleLabel("ORG_VIEWER")).toBe("Solo lectura");

    expect(formatEventStatusBadge("DRAFT").label).toBe("Borrador");
    expect(formatEventStatusBadge("PUBLISHED").label).toBe("Publicada");
    expect(formatEventStatusBadge("CLOSED").label).toBe("Cerrada");
    expect(formatEventStatusBadge("CANCELLED").label).toBe("Cancelada");
    expect(formatEventStatusBadge("COMPLETED").label).toBe("Finalizada");

    for (const sec of [
      "general",
      "fechas",
      "reglamento",
      "contacto",
      "modalidades",
      "tarifas",
      "medios",
      "custom",
    ]) {
      expect(formatChecklistSectionLabel(sec).length).toBeGreaterThan(0);
    }
    expect(resolveChecklistSectionHref(EVENT_1, "modalidades")).toContain("vista=modalidades");
    expect(resolveChecklistSectionHref(EVENT_1, "tarifas")).toContain("vista=modalidades");
    expect(resolveChecklistSectionHref(EVENT_1, "general")).toBe(`/pro/eventos/${EVENT_1}`);

    expect(resolveSafeMediaSrc("/brand/oak-mark.svg")).toBe("/brand/oak-mark.svg");
    expect(resolveSafeMediaSrc("//evil.example/a.png")).toBeUndefined();
    expect(resolveSafeMediaSrc("/../secret.png")).toBeUndefined();
    expect(resolveSafeMediaSrc("events/a.webp")).toBeUndefined();
    expect(resolveSafeMediaSrc(null)).toBeUndefined();

    const projected = toProEventPreviewData(SAMPLE_PREVIEW);
    const json = JSON.stringify(projected);
    expect(json).not.toContain("privateOps");
    expect(json).not.toContain("organizationId");
    expect(json).not.toContain("publishChecklist");
    expect("id" in projected.organization).toBe(false);
    expect(projected.interactiveCtaDisabledInPreview).toBe(true);

    expect(
      toProEventListItem({
        id: EVENT_1,
        slug: "demo-slug",
        title: "Demo",
        discipline: "running",
        status: "PUBLISHED",
        municipality: "Madrid",
        startsAtUtc: "2027-06-15T07:30:00Z",
        timezone: "Europe/Madrid",
        totalCapacityLimit: 100,
        totalReservedCount: 20,
        confirmedCount: 15,
      }).confirmedCount,
    ).toBe(15);
  });

  it("validates create/update forms and builds payloads omitting fallback email, status and modalities", () => {
    const badCreate = validateCreateEventDraftClient({
      organizationId: "invalid",
      title: "A",
      slug: "BAD SLUG!",
      discipline: "trail",
      municipality: "",
      locationName: "X",
      startsAtLocal: "2027-06-10T10:00",
      registrationClosesAtLocal: "2027-06-12T10:00",
      regulationSummary: "ok\u0000bad",
      cancellationPolicySummary: "ok\u0000bad",
      publicContactEmail: "invalid",
      internalNotes: "ok\u0000bad",
      privateOpsContactEmail: "bad",
      privateOpsPhone: "600<script>",
      commercialNotes: "ok\u0000bad",
      modalities: [],
    });
    expect(badCreate.length).toBeGreaterThan(8);

    const mod1 = createDefaultModalityDraft("m1", "t1");
    const dupIssues = validateCreateEventDraftClient({
      organizationId: ORG_1,
      title: "Evento Válido",
      slug: "evento-valido",
      discipline: "running",
      municipality: "madrid",
      locationName: "Parque del Retiro",
      startsAtLocal: "2027-06-15T09:30",
      registrationClosesAtLocal: "2027-06-10T23:59",
      regulationSummary: "",
      cancellationPolicySummary: "",
      publicContactEmail: "",
      internalNotes: "",
      privateOpsContactEmail: "",
      privateOpsPhone: "",
      commercialNotes: "",
      modalities: [
        {
          ...mod1,
          name: "10K",
          distanceMeters: "0",
          elevationGainMeters: "-1",
          timeLimitMinutes: "0",
          capacityLimit: "50",
          priceTiers: [
            {
              key: "t1",
              label: "General",
              amountEur: "bad",
              managementFeeEur: "bad",
              validFromLocal: "2027-06-12T10:00",
              validUntilLocal: "2027-06-10T10:00",
              maxQuantity: "80",
            },
            {
              key: "t2",
              label: "General",
              amountEur: "20000000",
              managementFeeEur: "20000000",
              validFromLocal: "bad",
              validUntilLocal: "bad",
              maxQuantity: "0",
            },
          ],
        },
        { ...mod1, key: "m2", name: "10K", priceTiers: [] },
      ],
    });
    expect(dupIssues.length).toBeGreaterThan(6);

    const payload = buildCreateEventDraftPayload({
      organizationId: ORG_1,
      title: "Trail Sintético",
      slug: "trail-sintetico",
      discipline: "trail",
      municipality: "alcala de henares",
      locationName: "Parque O'Donnell",
      startsAtLocal: "2027-06-15T09:30",
      registrationClosesAtLocal: "2027-06-10T23:59",
      regulationSummary: "Reglamento",
      cancellationPolicySummary: "Cancelación",
      publicContactEmail: "",
      internalNotes: "Nota interna",
      privateOpsContactEmail: "ops@oak-demo.invalid",
      privateOpsPhone: "600111222",
      commercialNotes: "Comercial",
      modalities: [
        {
          ...mod1,
          name: "Trail 12K",
          distanceMeters: "12000",
          elevationGainMeters: "400",
          timeLimitMinutes: "150",
          capacityLimit: "100",
          priceTiers: [
            {
              key: "t1",
              label: "General",
              amountEur: "19,99",
              managementFeeEur: "1,01",
              validFromLocal: "2027-01-15T10:00",
              validUntilLocal: "2027-06-10T23:59",
              maxQuantity: "100",
            },
          ],
        },
      ],
    });
    expect("publicContactEmail" in payload).toBe(false);
    expect("status" in payload).toBe(false);
    expect(payload.modalities[0]?.priceTiers[0]?.amountCents).toBe(1999);
    expect(payload.modalities[0]?.priceTiers[0]?.managementFeeCents).toBe(101);
    expect(payload.startsAtUtc).toBe("2027-06-15T07:30:00Z");

    const editorData = toProEventEditorData(SAMPLE_DETAIL);
    const initialEdit = getInitialEditFormValues(editorData);
    expect(initialEdit.municipality).toBe("alcala de henares");
    expect(buildUpdateEventDraftPatchPayload(editorData, initialEdit, false)).toBeNull();
    expect(
      validateUpdateEventDraftClient({ ...initialEdit, publicContactEmail: "" }, false, true)
        .length,
    ).toBe(1);
    expect(validateUpdateEventDraftClient({ ...initialEdit, title: "X" }, true, true)).toEqual([]);

    const patch = buildUpdateEventDraftPatchPayload(
      editorData,
      {
        ...initialEdit,
        title: "Nuevo Título",
        discipline: "running",
        municipality: "madrid",
        locationName: "Parque del Retiro",
        startsAtLocal: "2027-06-16T09:30",
        regulationSummary: "Reglamento editado",
        cancellationPolicySummary: "Cancelación editada",
        publicContactEmail: "nuevo@oak-demo.invalid",
        internalNotes: "",
        privateOpsContactEmail: "",
        privateOpsPhone: "",
        commercialNotes: "",
      },
      false,
    );
    expect(patch).not.toBeNull();
    expect("status" in patch!).toBe(false);
    expect("modalities" in patch!).toBe(false);
    expect(patch!.privateOps).toEqual({
      internalNotes: null,
      privateOpsContactEmail: null,
      privateOpsPhone: null,
      commercialNotes: null,
    });
  });

  it("parses API errors, Retry-After, UUID correlationId and field mappings", async () => {
    expect(parseRetryAfterSeconds("45")).toBe(45);
    expect(parseRetryAfterSeconds("0")).toBeUndefined();
    expect(parseRetryAfterSeconds("abc")).toBeUndefined();
    expect(parseRetryAfterSeconds(null)).toBeUndefined();
    expect(extractCreatedEventId({ id: EVENT_1 })).toBe(EVENT_1);
    expect(extractCreatedEventId({ id: "bad" })).toBeNull();

    for (const [field, expected] of [
      ["title", "pro-event-title"],
      ["slug", "pro-event-slug"],
      ["discipline", "pro-event-discipline"],
      ["municipality", "pro-event-municipality"],
      ["locationName", "pro-event-location"],
      ["startsAtUtc", "pro-event-starts-at"],
      ["registrationClosesAtUtc", "pro-event-closes-at"],
      ["regulationSummary", "pro-event-regulation"],
      ["cancellationPolicySummary", "pro-event-cancellation"],
      ["publicContactEmail", "pro-event-public-email"],
      ["privateOps.internalNotes", "pro-event-internal-notes"],
      ["privateOps.privateOpsContactEmail", "pro-event-ops-email"],
      ["privateOps.privateOpsPhone", "pro-event-ops-phone"],
      ["privateOps.commercialNotes", "pro-event-commercial-notes"],
      ["unknown", ""],
    ] as const) {
      expect(mapServerFieldId(field)).toBe(expected);
    }

    expect(parseProApiError(401, null, null, "Err").requiresLogin).toBe(true);
    expect(parseProApiError(429, null, "30", "Err").description).toContain("30 segundos");
    expect(
      parseProApiError(
        422,
        { fieldErrors: [{ field: "slug", userMessageEs: "Inválido" }] },
        null,
        "Err",
      ).fieldErrors,
    ).toHaveLength(1);
    expect(parseProApiError(409, null, null, "Err").code).toBe("CONFLICT");
    expect(parseProApiError(403, null, null, "Err").code).toBe("FORBIDDEN");
    expect(parseProApiError(404, null, null, "Err").code).toBe("NOT_FOUND");
    expect(
      parseProApiError(500, { correlationId: "a0000000-0000-4000-8000-000000000500" }, null, "Err")
        .description,
    ).toContain("a0000000-0000-4000-8000-000000000500");
    expect(
      parseProApiError(500, { correlationId: "bad-id" }, null, "Err").description,
    ).not.toContain("bad-id");
    expect(parseProApiError(429, null, null, "Err").description).toContain("unos segundos");
    expect(
      parseProApiError(422, { fieldErrors: [null, { field: "", userMessageEs: "" }] }, null, "Err")
        .fieldErrors,
    ).toEqual([]);
    expect(mapServerFieldLabelEs("title")).toBe("Título del evento");
    expect(mapServerFieldLabelEs("other")).toBe("Campo del evento");
    expect(await readSafeJson(new Response("not-json"))).toBeNull();
    expect(await readSafeJson(new Response("[]"))).toBeNull();
    expect(await readSafeJson(new Response('{"ok":true}'))).toEqual({ ok: true });
    expect(
      buildUpdateEventDraftPatchPayload(
        toProEventEditorData(SAMPLE_DETAIL),
        { ...getInitialEditFormValues(toProEventEditorData(SAMPLE_DETAIL)), internalNotes: "X" },
        true,
      ),
    ).toEqual({ privateOps: { internalNotes: "X" } });
    expect(parseEurToCents("1.2.3")).toBeNull();
  });

  it("supports P5-006 lifecycle error contracts, transition validation and preview parity helpers", () => {
    expect(formatPreviewEventStatusBadge("DRAFT")).toEqual({ tone: "warning", label: "Borrador" });
    expect(formatPreviewEventStatusBadge("PUBLISHED")).toEqual({
      tone: "success",
      label: "Publicada",
    });
    expect(formatPreviewEventStatusBadge("CLOSED")).toEqual({
      tone: "disabled",
      label: "Inscripciones cerradas",
    });
    expect(formatPreviewEventStatusBadge("CANCELLED")).toEqual({
      tone: "danger",
      label: "Prueba cancelada",
    });
    expect(formatPreviewEventStatusBadge("COMPLETED")).toEqual({
      tone: "info",
      label: "Prueba finalizada",
    });

    expect(resolvePreviewModalityCapacityBadgeState("CANCELLED", "AVAILABLE")).toBe("cancelled");
    expect(resolvePreviewModalityCapacityBadgeState("CLOSED", "AVAILABLE")).toBe("closed");
    expect(resolvePreviewModalityCapacityBadgeState("COMPLETED", "AVAILABLE")).toBe("closed");
    expect(resolvePreviewModalityCapacityBadgeState("PUBLISHED", "AVAILABLE")).toBe("available");
    expect(resolvePreviewModalityCapacityBadgeState("PUBLISHED", "LAST_SPOT")).toBe("last_spot");
    expect(resolvePreviewModalityCapacityBadgeState("PUBLISHED", "SOLD_OUT")).toBe("sold_out");
    expect(resolvePreviewModalityCapacityBadgeState("DRAFT", "AVAILABLE")).toBe("available");

    const baseMod = SAMPLE_DETAIL.modalities[0]!;
    expect(getPreviewStartingActivePriceCents([{ ...baseMod, activePriceTier: null }])).toBeNull();
    expect(
      getPreviewStartingActivePriceCents([
        { ...baseMod, activePriceTier: { ...baseMod.activePriceTier!, totalCents: 3500 } },
        { ...baseMod, activePriceTier: null },
        { ...baseMod, activePriceTier: { ...baseMod.activePriceTier!, totalCents: 0 } },
      ]),
    ).toBe(0);
    expect(
      getPreviewStartingActivePriceCents([
        { ...baseMod, activePriceTier: { ...baseMod.activePriceTier!, totalCents: 2400 } },
        { ...baseMod, activePriceTier: { ...baseMod.activePriceTier!, totalCents: 1800 } },
      ]),
    ).toBe(1800);
    expect(formatPreviewPriceHeadline(null)).toBe("Sin tramo activo");
    expect(formatPreviewPriceHeadline(0)).toBe("Gratuita (0,00 EUR)");
    expect(formatPreviewPriceHeadline(1800)).toContain("18,00");

    expect(formatPreviewCtaBlockedCopy("DRAFT").title).toBe("Borrador no publicado");
    expect(formatPreviewCtaBlockedCopy("CLOSED").title).toBe("Inscripciones cerradas");
    expect(formatPreviewCtaBlockedCopy("CANCELLED").title).toBe("Prueba cancelada");
    expect(formatPreviewCtaBlockedCopy("COMPLETED").title).toBe("Prueba finalizada");
    expect(formatPreviewCtaBlockedCopy("PUBLISHED").title).toBe(
      "Inscripción deshabilitada en vista previa",
    );

    const sortedMedia = resolveSortedSafePreviewMediaList([
      {
        id: "70000000-0000-4000-8000-000000000002",
        sortOrder: 2,
        storagePath: "/brand/oak-mark.svg",
        mimeType: "image/webp",
        sizeBytes: 100,
        widthPx: 800,
        heightPx: 450,
        exifStripped: true,
        isDecorative: true,
        altText: "Ignored decorative",
        rightsOwner: "OAK",
        provenanceNote: "Sintético",
      },
      {
        id: "70000000-0000-4000-8000-000000000003",
        sortOrder: 0,
        storagePath: "//evil.example/blocked.webp",
        mimeType: "image/webp",
        sizeBytes: 100,
        widthPx: 800,
        heightPx: 450,
        exifStripped: true,
        isDecorative: false,
        altText: "Blocked",
        rightsOwner: "OAK",
        provenanceNote: "Sintético",
      },
      {
        id: "70000000-0000-4000-8000-000000000001",
        sortOrder: 1,
        storagePath: "/brand/oak-mark.svg",
        mimeType: "image/webp",
        sizeBytes: 100,
        widthPx: 800,
        heightPx: 450,
        exifStripped: true,
        isDecorative: false,
        altText: "Portada principal",
        rightsOwner: "OAK",
        provenanceNote: "Sintético",
      },
    ]);
    expect(sortedMedia).toHaveLength(2);
    expect(sortedMedia[0]?.alt).toBe("Portada principal");
    expect(sortedMedia[1]?.alt).toBe("");

    expect(validateCancelReasonClient("   ")).not.toBeNull();
    expect(validateCancelReasonClient("abcd")).not.toBeNull();
    expect(validateCancelReasonClient("a".repeat(501))).not.toBeNull();
    expect(validateCancelReasonClient("Motivo con <script>")).not.toBeNull();
    expect(validateCancelReasonClient("Motivo\ncon salto")).not.toBeNull();
    expect(validateCancelReasonClient("Motivo válido por alerta meteorológica.")).toBeNull();

    expect(mapServerFieldId("reason")).toBe("pro-event-cancel-reason");
    expect(mapServerFieldLabelEs("reason")).toBe("Motivo de cancelación");

    const parsedChecklist = parseProApiError(
      422,
      {
        code: "EVENT_PUBLISH_CHECKLIST_INCOMPLETE",
        userMessageEs: "Faltan requisitos.",
        missingChecklistItems: [
          null,
          { itemKey: "", section: "general", userMessageEs: "Invalid" },
          {
            itemKey: "regulation_summary",
            section: "reglamento",
            userMessageEs: "Añade un resumen del reglamento.",
          },
        ],
      },
      null,
      "Err",
    );
    expect(parsedChecklist.code).toBe("EVENT_PUBLISH_CHECKLIST_INCOMPLETE");
    expect(parsedChecklist.title).toBe("Faltan requisitos para publicar");
    expect(parsedChecklist.missingChecklistItems).toEqual([
      {
        itemKey: "regulation_summary",
        section: "reglamento",
        userMessageEs: "Añade un resumen del reglamento.",
      },
    ]);

    expect(
      parseProApiError(
        422,
        { code: "EVENT_CANCEL_REASON_REQUIRED", userMessageEs: "Motivo obligatorio." },
        null,
        "Err",
      ).title,
    ).toBe("Indica el motivo de cancelación");
    expect(
      parseProApiError(422, { missingChecklistItems: "not-array" }, null, "Err")
        .missingChecklistItems,
    ).toEqual([]);

    expect(
      parseProApiError(
        409,
        { code: "EVENT_UNPUBLISH_HAS_ACTIVE_OR_CONFIRMED_REGISTRATIONS" },
        null,
        "Err",
      ).code,
    ).toBe("EVENT_UNPUBLISH_HAS_ACTIVE_OR_CONFIRMED_REGISTRATIONS");
    expect(
      parseProApiError(409, { code: "EVENT_TERMINAL_STATE_IMMUTABLE" }, null, "Err").code,
    ).toBe("EVENT_TERMINAL_STATE_IMMUTABLE");
    expect(
      parseProApiError(409, { code: "EVENT_INVALID_STATE_TRANSITION" }, null, "Err").code,
    ).toBe("EVENT_INVALID_STATE_TRANSITION");
    expect(parseProApiError(409, { code: "HTTP_ERROR" }, null, "Err").code).toBe("CONFLICT");

    expect(parseEventLifecycleTransitionResponse(null)).toBeNull();
    expect(parseEventLifecycleTransitionResponse({ eventId: "bad" })).toBeNull();
    expect(
      parseEventLifecycleTransitionResponse({
        eventId: EVENT_1,
        previousStatus: "DRAFT",
        status: "PUBLISHED",
        auditLogId: "90000000-0000-4000-8000-000000000001",
        transitionedAtUtc: "2026-12-29T10:00:00Z",
      }),
    ).toEqual({
      eventId: EVENT_1,
      previousStatus: "DRAFT",
      status: "PUBLISHED",
      auditLogId: "90000000-0000-4000-8000-000000000001",
      transitionedAtUtc: "2026-12-29T10:00:00Z",
    });
  });
});
