import { describe, expect, it } from "vitest";
import { TEST_MODE_NOTICE_ES, type OrganizerParticipantRowDto } from "@/modules/organizer-ops";
import {
  buildProEventSectionHref,
  buildProEventsListHref,
  formatProEventsSiguienteLabel,
  parseProEventsSiguienteParam,
} from "@/components/pro/pro-events-format";
import {
  buildParticipantsCsvExportUrl,
  buildProAnalyticsHref,
  buildProDashboardHref,
  buildProParticipantsHref,
  disambiguateAnalyticsRowLabels,
  formatIntegerEs,
  formatParticipantStatusBadge,
  formatParticipantTimestampMadrid,
  parseProAnalyticsParams,
  parseProDashboardOrgParam,
  parseProParticipantsParams,
  PRO_ANONYMIZED_FULL_NAME,
  PRO_OPS_TEST_MODE_NOTICE_ES,
  PRO_PARTICIPANTS_DEFAULT_PAGE_SIZE,
  PRO_PARTICIPANT_STATUS_FILTER_OPTIONS,
  sanitizeCsvDownloadFilename,
  sanitizeParticipantDetail,
  toParticipantTableRow,
  toProEventAnalyticsClient,
  toProWorkspaceSummaryClient,
} from "@/components/pro/pro-ops-format";

const ORG_1 = "10000000-0000-4000-8000-000000000001";
const EVENT_1 = "40000000-0000-4000-8000-000000000001";
const MOD_1 = "50000000-0000-4000-8000-000000000001";
const MOD_2 = "50000000-0000-4000-8000-000000000002";
const REG_1 = "70000000-0000-4000-8000-000000000001";

const BASE_PARTICIPANT: OrganizerParticipantRowDto = {
  registrationId: REG_1,
  registrationCode: "OAK-2027-0001",
  status: "CONFIRMED",
  eventModalityId: MOD_1,
  modalityName: "Trail 12K",
  totalCents: 2350,
  currency: "EUR",
  confirmedAtUtc: "2026-12-20T10:30:00Z",
  fullName: "Atleta Sintético",
  email: "atleta@oak-demo.invalid",
  phone: "600000111",
  emergencyContact: "Contacto 600000222",
  clubOrTeam: "Club Sierra Demo",
  documentType: null,
  documentNumber: null,
  anonymizedAtUtc: null,
};

describe("pro-ops-format helpers and BR-01 / URL sanitization", () => {
  it("matches backend TEST_MODE_NOTICE_ES verbatim and formats integers/dates/statuses", () => {
    expect(PRO_OPS_TEST_MODE_NOTICE_ES).toBe(TEST_MODE_NOTICE_ES);
    expect(formatIntegerEs(1234)).toMatch(/1\.?234/);
    expect(formatIntegerEs(Number.NaN)).toBe("0");
    expect(formatParticipantTimestampMadrid(null)).toBe("Sin confirmar");
    expect(formatParticipantTimestampMadrid("")).toBe("Sin confirmar");
    expect(formatParticipantTimestampMadrid("2026-12-20T10:30:00Z")).toContain("Europe/Madrid");

    expect(formatParticipantStatusBadge("CONFIRMED")).toEqual({
      tone: "success",
      label: "Confirmada",
    });
    expect(formatParticipantStatusBadge("PENDING_PAYMENT")).toEqual({
      tone: "warning",
      label: "Pendiente de pago",
    });
    expect(formatParticipantStatusBadge("CANCELLED")).toEqual({
      tone: "danger",
      label: "Cancelada",
    });
    expect(formatParticipantStatusBadge("REFUNDED")).toEqual({
      tone: "disabled",
      label: "Reembolsada",
    });
    expect(PRO_PARTICIPANT_STATUS_FILTER_OPTIONS.some((opt) => opt.value === "DRAFT")).toBe(false);
  });

  it("builds dashboard, participants, analytics, CSV and siguiente URLs safely", () => {
    expect(buildProDashboardHref()).toBe("/pro");
    expect(buildProDashboardHref("invalid")).toBe("/pro");
    expect(buildProDashboardHref(ORG_1.toUpperCase())).toBe(`/pro?org=${ORG_1}`);

    expect(buildProParticipantsHref(EVENT_1)).toBe(`/pro/eventos/${EVENT_1}/participantes`);
    expect(
      buildProParticipantsHref(EVENT_1, {
        modalidadId: MOD_1,
        estado: "CONFIRMED",
        pagina: 2,
        pageSize: 10,
      }),
    ).toBe(
      `/pro/eventos/${EVENT_1}/participantes?modalidadId=${MOD_1}&estado=CONFIRMED&pagina=2&pageSize=10`,
    );
    expect(
      buildProParticipantsHref(EVENT_1, {
        modalidadId: "bad",
        pagina: 1,
        pageSize: PRO_PARTICIPANTS_DEFAULT_PAGE_SIZE,
      }),
    ).toBe(`/pro/eventos/${EVENT_1}/participantes`);

    expect(buildProAnalyticsHref(EVENT_1)).toBe(`/pro/eventos/${EVENT_1}/analitica`);
    expect(buildProAnalyticsHref(EVENT_1, MOD_1)).toBe(
      `/pro/eventos/${EVENT_1}/analitica?modalidadId=${MOD_1}`,
    );
    expect(buildProAnalyticsHref(EVENT_1, "bad")).toBe(`/pro/eventos/${EVENT_1}/analitica`);

    expect(buildParticipantsCsvExportUrl(EVENT_1)).toBe(
      `/api/v1/pro/events/${EVENT_1}/participants/export.csv`,
    );
    expect(buildParticipantsCsvExportUrl(EVENT_1, { modalidadId: MOD_1, estado: "REFUNDED" })).toBe(
      `/api/v1/pro/events/${EVENT_1}/participants/export.csv?modalidadId=${MOD_1}&estado=REFUNDED`,
    );

    expect(buildProEventSectionHref(EVENT_1, "participantes")).toBe(
      `/pro/eventos/${EVENT_1}/participantes`,
    );
    expect(formatProEventsSiguienteLabel("participantes")).toBe("Participantes");
    expect(formatProEventsSiguienteLabel("comunicaciones")).toBe("Comunicaciones");
    expect(formatProEventsSiguienteLabel("analitica")).toBe("Analítica");
    expect(buildProEventsListHref({ orgId: ORG_1, siguiente: "analitica" })).toBe(
      `/pro/eventos?org=${ORG_1}&siguiente=analitica`,
    );
  });

  it("parses query params strictly and excludes DRAFT from participant estado filter", () => {
    expect(parseProDashboardOrgParam({})).toEqual({ orgId: null, hadInvalidParams: false });
    expect(parseProDashboardOrgParam({ org: "" })).toEqual({
      orgId: null,
      hadInvalidParams: false,
    });
    expect(parseProDashboardOrgParam({ org: ORG_1.toUpperCase() })).toEqual({
      orgId: ORG_1,
      hadInvalidParams: false,
    });
    expect(parseProDashboardOrgParam({ org: "bad" })).toEqual({
      orgId: null,
      hadInvalidParams: true,
    });
    expect(parseProDashboardOrgParam({ org: [ORG_1] })).toEqual({
      orgId: null,
      hadInvalidParams: true,
    });

    expect(parseProParticipantsParams({})).toEqual({
      modalidadId: null,
      estado: null,
      pagina: 1,
      pageSize: 25,
      hadInvalidParams: false,
    });
    expect(
      parseProParticipantsParams({
        modalidadId: MOD_1.toUpperCase(),
        estado: "confirmed",
        pagina: "3",
        pageSize: "50",
      }),
    ).toEqual({
      modalidadId: MOD_1,
      estado: "CONFIRMED",
      pagina: 3,
      pageSize: 50,
      hadInvalidParams: false,
    });
    expect(parseProParticipantsParams({ estado: "DRAFT" })).toEqual({
      modalidadId: null,
      estado: null,
      pagina: 1,
      pageSize: 25,
      hadInvalidParams: true,
    });
    expect(
      parseProParticipantsParams({
        modalidadId: "bad",
        estado: ["CONFIRMED"],
        pagina: "0",
        pageSize: "51",
      }),
    ).toEqual({
      modalidadId: null,
      estado: null,
      pagina: 1,
      pageSize: 25,
      hadInvalidParams: true,
    });
    expect(parseProParticipantsParams({ pagina: "abc", pageSize: "xyz" }).hadInvalidParams).toBe(
      true,
    );
    expect(parseProParticipantsParams({ estado: "" })).toEqual({
      modalidadId: null,
      estado: null,
      pagina: 1,
      pageSize: 25,
      hadInvalidParams: false,
    });

    expect(parseProAnalyticsParams({})).toEqual({ modalidadId: null, hadInvalidParams: false });
    expect(parseProAnalyticsParams({ modalidadId: "" })).toEqual({
      modalidadId: null,
      hadInvalidParams: false,
    });
    expect(parseProAnalyticsParams({ modalidadId: MOD_1 })).toEqual({
      modalidadId: MOD_1,
      hadInvalidParams: false,
    });
    expect(parseProAnalyticsParams({ modalidadId: [MOD_1] })).toEqual({
      modalidadId: null,
      hadInvalidParams: true,
    });
    expect(parseProAnalyticsParams({ modalidadId: "nope" })).toEqual({
      modalidadId: null,
      hadInvalidParams: true,
    });

    expect(parseProEventsSiguienteParam(undefined)).toEqual({
      siguiente: null,
      hadInvalidSiguiente: false,
    });
    expect(parseProEventsSiguienteParam("")).toEqual({
      siguiente: null,
      hadInvalidSiguiente: false,
    });
    expect(parseProEventsSiguienteParam(["participantes"])).toEqual({
      siguiente: null,
      hadInvalidSiguiente: true,
    });
    expect(parseProEventsSiguienteParam("COMUNICACIONES")).toEqual({
      siguiente: "comunicaciones",
      hadInvalidSiguiente: false,
    });
    expect(parseProEventsSiguienteParam("evil")).toEqual({
      siguiente: null,
      hadInvalidSiguiente: true,
    });
  });

  it("enforces BR-01 anonymization defense in depth and adapts rows for ParticipantTable", () => {
    const clean = sanitizeParticipantDetail(BASE_PARTICIPANT);
    expect(clean.fullName).toBe("Atleta Sintético");
    expect(clean.phone).toBe("600000111");
    expect(clean.documentType).toBeNull();
    expect(clean.documentNumber).toBeNull();
    expect(toParticipantTableRow(clean)).toMatchObject({
      id: REG_1,
      registrationCode: "OAK-2027-0001",
      fullName: "Atleta Sintético",
      clubOrTeam: "Club Sierra Demo",
    });

    const poisonedAnonymized: OrganizerParticipantRowDto = {
      ...BASE_PARTICIPANT,
      anonymizedAtUtc: "2026-12-25T10:00:00Z",
    };
    const sanitizedAnon = sanitizeParticipantDetail(poisonedAnonymized);
    expect(sanitizedAnon.fullName).toBe(PRO_ANONYMIZED_FULL_NAME);
    expect(sanitizedAnon.email).toBe(`deleted-${REG_1}@anon.oak.invalid`);
    expect(sanitizedAnon.phone).toBeNull();
    expect(sanitizedAnon.emergencyContact).toBeNull();
    expect(sanitizedAnon.clubOrTeam).toBeNull();

    const anonRow = toParticipantTableRow({
      ...clean,
      anonymizedAtUtc: "2026-12-25T10:00:00Z",
    });
    expect(anonRow.fullName).toBe(PRO_ANONYMIZED_FULL_NAME);
    expect(anonRow.clubOrTeam).toBeNull();
  });

  it("projects summary/analytics without recalculation and disambiguates duplicate modality labels", () => {
    expect(
      toProWorkspaceSummaryClient({
        organizationId: ORG_1,
        displayName: "Club Demo",
        totalEventsCount: 6,
        publishedEventsCount: 3,
        draftEventsCount: 1,
        confirmedRegistrationsCount: 2,
        grossTestRevenueCents: 5200,
        refundedTestRevenueCents: 2650,
        currency: "EUR",
        testModeNoticeEs: TEST_MODE_NOTICE_ES,
      }),
    ).toEqual({
      organizationId: ORG_1,
      displayName: "Club Demo",
      totalEventsCount: 6,
      publishedEventsCount: 3,
      draftEventsCount: 1,
      confirmedRegistrationsCount: 2,
      grossTestRevenueCents: 5200,
      refundedTestRevenueCents: 2650,
      currency: "EUR",
      testModeNoticeEs: TEST_MODE_NOTICE_ES,
    });

    expect(
      toProEventAnalyticsClient({
        eventId: EVENT_1,
        confirmedCount: 1,
        pendingPaymentCount: 2,
        cancelledCount: 3,
        refundedCount: 4,
        capacityLimit: 100,
        reservedCount: 3,
        occupancyPercentage: 3,
        grossTestRevenueCents: 2350,
        refundedTestRevenueCents: 0,
        currency: "EUR",
        testModeNoticeEs: TEST_MODE_NOTICE_ES,
      }).occupancyPercentage,
    ).toBe(3);

    const rows = disambiguateAnalyticsRowLabels([
      {
        modalityId: MOD_1,
        label: "General",
        confirmedCount: 1,
        capacityLimit: 50,
        occupancyPercent: 2,
        revenueCents: 1000,
      },
      {
        modalityId: MOD_2,
        label: "General",
        confirmedCount: 2,
        capacityLimit: 50,
        occupancyPercent: 4,
        revenueCents: 2000,
      },
      {
        modalityId: "50000000-0000-4000-8000-000000000003",
        label: "Única",
        confirmedCount: 3,
        capacityLimit: 50,
        occupancyPercent: 6,
        revenueCents: 3000,
      },
    ]);
    expect(rows[0]?.label).toBe("General (5000)");
    expect(rows[2]?.label).toBe("Única");
  });

  it("sanitizes Content-Disposition CSV filenames against traversal and bad headers", () => {
    const fallback = `participantes-${EVENT_1}.csv`;
    expect(sanitizeCsvDownloadFilename(null, EVENT_1)).toBe(fallback);
    expect(sanitizeCsvDownloadFilename("attachment", EVENT_1)).toBe(fallback);
    expect(sanitizeCsvDownloadFilename('attachment; filename="', EVENT_1)).toBe(fallback);
    expect(sanitizeCsvDownloadFilename('attachment; filename="../secret.csv"', EVENT_1)).toBe(
      fallback,
    );
    expect(sanitizeCsvDownloadFilename('attachment; filename="sub/file.csv"', EVENT_1)).toBe(
      fallback,
    );
    expect(sanitizeCsvDownloadFilename('attachment; filename="a\\b.csv"', EVENT_1)).toBe(fallback);
    expect(sanitizeCsvDownloadFilename("attachment; filename*=UTF-8''%E0%A4%A", EVENT_1)).toBe(
      fallback,
    );
    expect(
      sanitizeCsvDownloadFilename(
        "attachment; filename*=UTF-8''participantes-trail%20norte.csv; size=10",
        EVENT_1,
      ),
    ).toBe("participantes-trail-norte.csv");
    expect(
      sanitizeCsvDownloadFilename('attachment; filename="participantes-trail.csv"', EVENT_1),
    ).toBe("participantes-trail.csv");
    expect(sanitizeCsvDownloadFilename("attachment; filename=export-demo; x=1", EVENT_1)).toBe(
      "export-demo.csv",
    );
    expect(sanitizeCsvDownloadFilename('attachment; filename="---"', EVENT_1)).toBe(fallback);
    expect(sanitizeCsvDownloadFilename('attachment; filename=".csv"', EVENT_1)).toBe(fallback);
    expect(sanitizeCsvDownloadFilename(null, "not-a-uuid")).toBe("participantes-evento.csv");
  });
});
