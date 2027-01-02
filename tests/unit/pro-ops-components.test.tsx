import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TEST_MODE_NOTICE_ES } from "@/modules/organizer-ops";

const mockPush = vi.fn();
const mockRefresh = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mockPush, refresh: mockRefresh }),
}));

const mockDownloadParticipantsCsv = vi.fn();
vi.mock("@/components/pro/pro-ops-api", () => ({
  downloadParticipantsCsv: (...args: unknown[]) => mockDownloadParticipantsCsv(...args),
}));

import { ProDashboardSummary, ProOpsErrorPanel } from "@/components/pro/ProDashboardSummary";
import { ProParticipantsWorkspace } from "@/components/pro/ProParticipantsWorkspace";
import { ProAnalyticsWorkspace } from "@/components/pro/ProAnalyticsWorkspace";
import {
  PRO_ANALYTICS_TRUNCATED_MODALITIES_NOTICE_ES,
  PRO_CSV_AUDIT_NOTICE_ES,
  PRO_VIEWER_CSV_READONLY_NOTICE_ES,
  type ProParticipantDetailClient,
} from "@/components/pro/pro-ops-format";

const ORG_1 = "10000000-0000-4000-8000-000000000001";
const ORG_2 = "10000000-0000-4000-8000-000000000002";
const EVENT_1 = "40000000-0000-4000-8000-000000000001";
const MOD_1 = "50000000-0000-4000-8000-000000000001";
const MOD_2 = "50000000-0000-4000-8000-000000000002";
const REG_1 = "70000000-0000-4000-8000-000000000001";
const REG_2 = "70000000-0000-4000-8000-000000000002";

const ACTIVE_PARTICIPANT: ProParticipantDetailClient = {
  registrationId: REG_1,
  registrationCode: "OAK-2027-0001",
  status: "CONFIRMED",
  eventModalityId: MOD_1,
  modalityName: "Trail 12K",
  totalCents: 2350,
  currency: "EUR",
  confirmedAtUtc: "2026-12-20T10:30:00Z",
  fullName: "Atleta Sintético Uno",
  email: "uno@oak-demo.invalid",
  phone: "600000111",
  emergencyContact: "Contacto Uno",
  clubOrTeam: "Club Senderos Demo",
  documentType: null,
  documentNumber: null,
  anonymizedAtUtc: null,
};

const ANON_PARTICIPANT: ProParticipantDetailClient = {
  registrationId: REG_2,
  registrationCode: "OAK-2027-0002",
  status: "REFUNDED",
  eventModalityId: MOD_2,
  modalityName: "Trail 21K",
  totalCents: 2850,
  currency: "EUR",
  confirmedAtUtc: null,
  fullName: "Participante Anonimizado",
  email: `deleted-${REG_2}@anon.oak.invalid`,
  phone: null,
  emergencyContact: null,
  clubOrTeam: null,
  documentType: null,
  documentNumber: null,
  anonymizedAtUtc: "2026-12-24T09:00:00Z",
};

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("ProDashboardSummary, ProParticipantsWorkspace and ProAnalyticsWorkspace", () => {
  it("renders ProOpsErrorPanel without role=alert in retry button, link and plain modes", () => {
    const onRetry = vi.fn();
    const { rerender } = render(
      <ProOpsErrorPanel
        title="Error de carga"
        description="Inténtalo de nuevo."
        onRetry={onRetry}
        secondaryHref="/pro"
        secondaryLabel="Volver"
      />,
    );
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));
    expect(onRetry).toHaveBeenCalledTimes(1);

    rerender(
      <ProOpsErrorPanel
        title="Error de carga"
        description="Inténtalo de nuevo."
        retryHref="/pro"
        secondaryHref="/"
        secondaryLabel="Inicio"
      />,
    );
    expect(screen.getByRole("link", { name: "Reintentar" })).toHaveAttribute("href", "/pro");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();

    rerender(
      <ProOpsErrorPanel
        title="Error sin reintento"
        description="Solo volver."
        secondaryHref="/"
        secondaryLabel="Inicio"
      />,
    );
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("renders ProDashboardSummary KPIs, multi-org switcher, testModeNoticeEs and ORG_VIEWER state", () => {
    const orgs = [
      {
        organizationId: ORG_1,
        slug: "org-1",
        displayName: "Club Uno Demo",
        orgRole: "ORG_OWNER" as const,
      },
      {
        organizationId: ORG_2,
        slug: "org-2",
        displayName: "Club Dos Demo",
        orgRole: "ORG_VIEWER" as const,
      },
    ];
    const summary = {
      organizationId: ORG_1,
      displayName: "Club Uno Demo",
      totalEventsCount: 6,
      publishedEventsCount: 3,
      draftEventsCount: 1,
      confirmedRegistrationsCount: 2,
      grossTestRevenueCents: 5200,
      refundedTestRevenueCents: 2650,
      currency: "EUR" as const,
      testModeNoticeEs: TEST_MODE_NOTICE_ES,
    };

    const { rerender } = render(
      <ProDashboardSummary
        organizations={orgs}
        activeOrganization={orgs[0]!}
        summary={summary}
        hadInvalidParams={true}
      />,
    );
    expect(
      screen.getByRole("heading", { level: 1, name: "Resumen de organización" }),
    ).toBeInTheDocument();
    expect(screen.getByText(TEST_MODE_NOTICE_ES)).toBeInTheDocument();
    expect(screen.getByText("52,00 EUR")).toBeInTheDocument();
    expect(screen.getByText("26,50 EUR")).toBeInTheDocument();
    expect(screen.getByText("Organización ajustada automáticamente")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Crear nuevo borrador" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Gestionar participantes" })).toHaveAttribute(
      "href",
      `/pro/eventos?org=${ORG_1}&siguiente=participantes`,
    );
    expect(screen.getByRole("link", { name: "Consultar analítica" })).toHaveAttribute(
      "href",
      `/pro/eventos?org=${ORG_1}&siguiente=analitica`,
    );
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/Organización activa/), { target: { value: ORG_2 } });
    expect(mockPush).toHaveBeenCalledWith(`/pro?org=${ORG_2}`);

    rerender(
      <ProDashboardSummary
        organizations={[orgs[1]!]}
        activeOrganization={orgs[1]!}
        summary={{ ...summary, organizationId: ORG_2, displayName: "Club Dos Demo" }}
      />,
    );
    expect(screen.getByText("Acceso de solo lectura")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Crear nuevo borrador" })).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Organización activa/)).not.toBeInTheDocument();
  });

  it("renders ProParticipantsWorkspace with BR-01 DialogSheet, 0 role=alert, filters, pagination and RBAC CSV", async () => {
    const modalities = [
      { id: MOD_1, name: "Trail 12K" },
      { id: MOD_2, name: "Trail 21K" },
    ];

    const { rerender } = render(
      <ProParticipantsWorkspace
        eventId={EVENT_1}
        eventTitle="Trail Puentes Viejas"
        eventStatus="PUBLISHED"
        orgRole="ORG_OWNER"
        modalities={modalities}
        participants={[ACTIVE_PARTICIPANT, ANON_PARTICIPANT]}
        activeModalityId={null}
        activeStatus={null}
        pagina={1}
        pageSize={1}
        totalItems={2}
        totalPages={2}
        hadInvalidParams={true}
      />,
    );

    expect(screen.getByText(PRO_CSV_AUDIT_NOTICE_ES)).toBeInTheDocument();
    expect(screen.getByText("Filtros ajustados automáticamente")).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: /Borrador/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();

    // Filter changes push URLs
    fireEvent.change(screen.getByLabelText(/Filtrar por modalidad/), { target: { value: MOD_1 } });
    expect(mockPush).toHaveBeenCalledWith(
      `/pro/eventos/${EVENT_1}/participantes?modalidadId=${MOD_1}&pageSize=1`,
    );
    fireEvent.change(screen.getByLabelText(/Filtrar por modalidad/), { target: { value: "" } });
    fireEvent.change(screen.getByLabelText(/Filtrar por estado/), {
      target: { value: "CONFIRMED" },
    });
    expect(mockPush).toHaveBeenCalledWith(
      `/pro/eventos/${EVENT_1}/participantes?estado=CONFIRMED&pageSize=1`,
    );
    fireEvent.change(screen.getByLabelText(/Filtrar por estado/), { target: { value: "" } });

    // Pagination nav
    fireEvent.click(screen.getByRole("button", { name: "Siguiente" }));
    expect(mockPush).toHaveBeenCalledWith(
      `/pro/eventos/${EVENT_1}/participantes?pagina=2&pageSize=1`,
    );

    // Open DialogSheet for active participant & verify 16 fields / D1-09 + focus restore
    const inspectButtons = screen.getAllByRole("button", { name: "Ver detalle" });
    inspectButtons[0]!.focus();
    fireEvent.click(inspectButtons[0]!);
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByText("uno@oak-demo.invalid")).toBeInTheDocument();
    expect(screen.getByText("600000111")).toBeInTheDocument();
    expect(screen.getByText("Contacto Uno")).toBeInTheDocument();
    expect(screen.getByText("No recopilado en esta fase (D1-09)")).toBeInTheDocument();
    expect(screen.getByText("No anonimizado")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cerrar detalle" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(inspectButtons[0]).toHaveFocus();

    // CSV download success, concurrent lock, 422, 429, 401 redirect and dismiss
    let resolveDeferred!: (value: unknown) => void;
    mockDownloadParticipantsCsv.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveDeferred = resolve;
        }),
    );
    const csvButton = screen.getByRole("button", { name: "Descargar CSV" });
    fireEvent.click(csvButton);
    fireEvent.click(csvButton);
    expect(mockDownloadParticipantsCsv).toHaveBeenCalledTimes(1);
    resolveDeferred({ ok: true, filename: "participantes-trail.csv" });
    await waitFor(() => expect(screen.getByText("Descarga CSV iniciada")).toBeInTheDocument());
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cerrar aviso" }));
    expect(screen.queryByText("Descarga CSV iniciada")).not.toBeInTheDocument();

    mockDownloadParticipantsCsv.mockResolvedValueOnce({
      ok: false,
      status: 429,
      code: "TOO_MANY_REQUESTS",
      title: "Demasiadas solicitudes seguidas",
      description: "Espera 30 segundos.",
      requiresLogin: false,
    });
    fireEvent.click(screen.getByRole("button", { name: "Descargar CSV" }));
    await waitFor(() =>
      expect(screen.getByText("Demasiadas solicitudes seguidas")).toBeInTheDocument(),
    );
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();

    mockDownloadParticipantsCsv.mockResolvedValueOnce({
      ok: false,
      status: 422,
      code: "CSV_EXPORT_LIMIT_EXCEEDED",
      title: "Límite de exportación superado",
      description: "Filtra por modalidad.",
      requiresLogin: false,
    });
    fireEvent.click(screen.getByRole("button", { name: "Descargar CSV" }));
    await waitFor(() =>
      expect(screen.getByText("Límite de exportación superado")).toBeInTheDocument(),
    );
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();

    mockDownloadParticipantsCsv.mockResolvedValueOnce({
      ok: false,
      status: 401,
      code: "UNAUTHORIZED",
      title: "Tu sesión ha caducado",
      description: "Vuelve a iniciar sesión.",
      requiresLogin: true,
    });
    fireEvent.click(screen.getByRole("button", { name: "Descargar CSV" }));
    await waitFor(() =>
      expect(mockPush).toHaveBeenCalledWith(expect.stringContaining("motivo=sesion-expirada")),
    );

    // Anonymized participant dialog + ORG_VIEWER (0 CSV button)
    rerender(
      <ProParticipantsWorkspace
        eventId={EVENT_1}
        eventTitle="Trail Puentes Viejas"
        eventStatus="PUBLISHED"
        orgRole="ORG_VIEWER"
        modalities={modalities}
        participants={[ANON_PARTICIPANT]}
        activeModalityId={MOD_2}
        activeStatus={null}
        pagina={1}
        pageSize={25}
        totalItems={1}
        totalPages={1}
      />,
    );
    expect(screen.queryByRole("button", { name: /Descargar CSV/i })).not.toBeInTheDocument();
    expect(screen.getByText(PRO_VIEWER_CSV_READONLY_NOTICE_ES)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Limpiar filtros" })).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole("button", { name: "Ver detalle" })[0]!);
    expect(screen.getByText("Datos personales anonimizados")).toBeInTheDocument();
    expect(screen.getByText(`deleted-${REG_2}@anon.oak.invalid`)).toBeInTheDocument();
    expect(screen.getAllByText("No facilitado")).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", { name: "Cerrar detalle de participante" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    // Foreign modality & filtered empty states
    rerender(
      <ProParticipantsWorkspace
        eventId={EVENT_1}
        eventTitle="Trail Puentes Viejas"
        eventStatus="PUBLISHED"
        orgRole="ORG_OWNER"
        modalities={modalities}
        participants={[]}
        activeModalityId="50000000-0000-4000-8000-000000000099"
        activeStatus={null}
        pagina={1}
        pageSize={25}
        totalItems={0}
        totalPages={0}
        hasForeignModalityFilter={true}
      />,
    );
    expect(
      screen.getByText(/La modalidad indicada en la dirección no pertenece a este evento/),
    ).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();

    rerender(
      <ProParticipantsWorkspace
        eventId={EVENT_1}
        eventTitle="Trail Puentes Viejas"
        eventStatus="PUBLISHED"
        orgRole="ORG_OWNER"
        modalities={modalities}
        participants={[]}
        activeModalityId={null}
        activeStatus="REFUNDED"
        pagina={1}
        pageSize={25}
        totalItems={0}
        totalPages={0}
      />,
    );
    expect(
      screen.getByText("No hay participantes que coincidan con los filtros seleccionados."),
    ).toBeInTheDocument();

    rerender(
      <ProParticipantsWorkspace
        eventId={EVENT_1}
        eventTitle="Trail Puentes Viejas"
        eventStatus="PUBLISHED"
        orgRole="ORG_OWNER"
        modalities={modalities}
        participants={[]}
        activeModalityId={null}
        activeStatus={null}
        pagina={1}
        pageSize={25}
        totalItems={0}
        totalPages={0}
      />,
    );
    expect(screen.getByText(/Aún no hay inscripciones operativas/)).toBeInTheDocument();
  });

  it("renders ProAnalyticsWorkspace with AnalyticsDataTable, literal testModeNoticeEs, truncation and 422 empty state", () => {
    const modalities = [
      { id: MOD_1, name: "Trail 12K" },
      { id: MOD_2, name: "Trail 21K" },
    ];
    const analytics = {
      eventId: EVENT_1,
      confirmedCount: 1,
      pendingPaymentCount: 2,
      cancelledCount: 0,
      refundedCount: 1,
      capacityLimit: 100,
      reservedCount: 3,
      occupancyPercentage: 3,
      grossTestRevenueCents: 2350,
      refundedTestRevenueCents: 2650,
      currency: "EUR" as const,
      testModeNoticeEs: TEST_MODE_NOTICE_ES,
    };

    const { rerender } = render(
      <ProAnalyticsWorkspace
        eventId={EVENT_1}
        eventTitle="Trail Puentes Viejas"
        eventStatus="PUBLISHED"
        modalities={modalities}
        activeModalityId={null}
        activeModalityName={null}
        analytics={analytics}
        breakdownRows={[
          {
            modalityId: MOD_1,
            label: "Trail 12K",
            confirmedCount: 1,
            capacityLimit: 60,
            occupancyPercent: 2,
            revenueCents: 2350,
          },
        ]}
        noCapacity={false}
        hasTruncatedModalities={true}
        hadInvalidParams={true}
      />,
    );

    expect(
      screen.getByRole("heading", { level: 1, name: "Analítica del evento" }),
    ).toBeInTheDocument();
    expect(screen.getByText(TEST_MODE_NOTICE_ES)).toBeInTheDocument();
    expect(screen.getByText(PRO_ANALYTICS_TRUNCATED_MODALITIES_NOTICE_ES)).toBeInTheDocument();
    expect(screen.getByText("Filtro de modalidad ajustado")).toBeInTheDocument();
    expect(screen.getByRole("table")).toBeInTheDocument();
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "3");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/Filtrar por modalidad/), { target: { value: MOD_1 } });
    expect(mockPush).toHaveBeenCalledWith(`/pro/eventos/${EVENT_1}/analitica?modalidadId=${MOD_1}`);
    fireEvent.change(screen.getByLabelText(/Filtrar por modalidad/), { target: { value: "" } });
    expect(mockPush).toHaveBeenCalledWith(`/pro/eventos/${EVENT_1}/analitica`);

    rerender(
      <ProAnalyticsWorkspace
        eventId={EVENT_1}
        eventTitle="Trail Puentes Viejas"
        eventStatus="PUBLISHED"
        modalities={modalities}
        activeModalityId={MOD_1}
        activeModalityName="Trail 12K"
        analytics={analytics}
        breakdownRows={[]}
        noCapacity={false}
        hasTruncatedModalities={false}
      />,
    );
    expect(screen.getByRole("link", { name: "Ver todas las modalidades" })).toHaveAttribute(
      "href",
      `/pro/eventos/${EVENT_1}/analitica`,
    );

    rerender(
      <ProAnalyticsWorkspace
        eventId={EVENT_1}
        eventTitle="Trail Sin Cupo"
        eventStatus="DRAFT"
        modalities={[]}
        activeModalityId={null}
        activeModalityName={null}
        analytics={null}
        breakdownRows={[]}
        noCapacity={true}
        hasTruncatedModalities={false}
      />,
    );
    expect(screen.getByText("Sin plazas configuradas para analizar")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Revisar modalidades" })).toHaveAttribute(
      "href",
      `/pro/eventos/${EVENT_1}?vista=modalidades`,
    );
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});
