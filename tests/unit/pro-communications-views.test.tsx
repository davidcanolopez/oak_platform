import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const routerMock = {
  push: vi.fn(),
  refresh: vi.fn(),
};
const redirectMock = vi.fn((url: string) => {
  throw new Error(`NEXT_REDIRECT:${url}`);
});
const notFoundMock = vi.fn(() => {
  throw new Error("NEXT_NOT_FOUND");
});

const resolveProSsrActorMock = vi.fn();
const listActiveOrganizationsMock = vi.fn();
const getOrganizerEventDetailMock = vi.fn();
const listEventParticipantsMock = vi.fn();
const listEventCommunicationsMock = vi.fn();
const resolveConfirmationEmailConfigMock = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => routerMock,
  redirect: (url: string) => redirectMock(url),
  notFound: () => notFoundMock(),
}));

vi.mock("@/components/pro/pro-ssr-actor", () => ({
  resolveProSsrActor: () => resolveProSsrActorMock(),
}));

vi.mock("@/components/pro/ProPageChrome", () => ({
  ProPageChrome: ({ children }: { readonly children: React.ReactNode }) => (
    <div data-testid="pro-chrome">{children}</div>
  ),
}));

vi.mock("@/modules/organization", async () => {
  const actual =
    await vi.importActual<typeof import("@/modules/organization")>("@/modules/organization");
  return {
    ...actual,
    createPgOrganizationRepository: vi.fn(() => ({})),
    listActiveOrganizations: (...args: unknown[]) => listActiveOrganizationsMock(...args),
  };
});

vi.mock("@/modules/organizer-ops", async () => {
  const actual =
    await vi.importActual<typeof import("@/modules/organizer-ops")>("@/modules/organizer-ops");
  return {
    ...actual,
    createPgOrganizerEventsRepository: vi.fn(() => ({})),
    createPgOrganizerParticipantsRepository: vi.fn(() => ({})),
    getDefaultOrganizerEventsRateLimiter: vi.fn(() => ({})),
    getOrganizerEventDetail: (...args: unknown[]) => getOrganizerEventDetailMock(...args),
    listEventParticipants: (...args: unknown[]) => listEventParticipantsMock(...args),
  };
});

vi.mock("@/modules/communications", async () => {
  const actual = await vi.importActual<typeof import("@/modules/communications")>(
    "@/modules/communications",
  );
  return {
    ...actual,
    createPgBriefingOutboxRepository: vi.fn(() => ({})),
    getDefaultBriefingRateLimiter: vi.fn(() => ({})),
    listEventCommunications: (...args: unknown[]) => listEventCommunicationsMock(...args),
    resolveConfirmationEmailConfig: () => resolveConfirmationEmailConfigMock(),
  };
});

import ProEventCommunicationsError from "@/app/pro/eventos/[eventId]/comunicaciones/error";
import ProEventCommunicationsLoading from "@/app/pro/eventos/[eventId]/comunicaciones/loading";
import ProEventCommunicationsPage, {
  loadProEventCommunicationsSsrData,
} from "@/app/pro/eventos/[eventId]/comunicaciones/page";
import {
  CommunicationsComposer,
  CommunicationsHistorySection,
  ProCommunicationsWorkspace,
  type BriefingBatchClient,
  type BriefingEventSummaryClient,
  type BriefingParticipantOptionClient,
} from "@/components/pro/communications";
import { BriefingDomainError } from "@/modules/communications";
import { OrganizationDomainError } from "@/modules/organization";
import { OrganizerOpsDomainError } from "@/modules/organizer-ops";

const ORG_1_ID = "10000000-0000-4000-8000-000000000001";
const EVENT_ID = "40000000-0000-4000-8000-000000000001";
const MOD_1_ID = "50000000-0000-4000-8000-000000000001";
const MOD_2_ID = "50000000-0000-4000-8000-000000000002";
const REG_1_ID = "70000000-0000-4000-8000-000000000003";
const REG_2_ID = "70000000-0000-4000-8000-000000000004";
const BATCH_1_ID = "b0000000-0000-4000-8000-000000000001";
const BATCH_2_ID = "b0000000-0000-4000-8000-000000000002";
const DIGEST = "c".repeat(64);

const BASE_EVENT: BriefingEventSummaryClient = {
  id: EVENT_ID,
  slug: "trail-puentes-viejas-lozoya",
  title: "Trail Puentes Viejas",
  discipline: "trail",
  status: "PUBLISHED",
  municipality: "Buitrago del Lozoya",
  locationName: "Área recreativa de Puentes Viejas",
  startsAtUtc: "2027-04-18T07:30:00Z",
  timezone: "Europe/Madrid",
  modalities: [
    { id: MOD_1_ID, name: "Trail Corto 14K", distanceMeters: 14000, level: "MEDIO" },
    { id: MOD_2_ID, name: "Trail Largo 28K", distanceMeters: 28000, level: "AVANZADO" },
  ],
};

const PARTICIPANTS: readonly BriefingParticipantOptionClient[] = [
  {
    registrationId: REG_1_ID,
    registrationCode: "OAK-DEMO-2027-0003",
    eventModalityId: MOD_1_ID,
    modalityName: "Trail Corto 14K",
    displayName: "Sofía Molina (Demo)",
  },
  {
    registrationId: REG_2_ID,
    registrationCode: "OAK-DEMO-2027-0004",
    eventModalityId: MOD_2_ID,
    modalityName: "Trail Largo 28K",
    displayName: "Lucas Herrero (Demo)",
  },
];

const BATCH_FAILED: BriefingBatchClient = {
  batchId: BATCH_1_ID,
  eventId: EVENT_ID,
  provider: "resend_sandbox",
  totalRecipients: 3,
  sentCount: 1,
  pendingCount: 0,
  failedCount: 2,
  createdAtUtc: "2027-01-02T10:00:00Z",
};

const BATCH_SENT: BriefingBatchClient = {
  batchId: BATCH_2_ID,
  eventId: EVENT_ID,
  provider: "resend_sandbox",
  totalRecipients: 2,
  sentCount: 2,
  pendingCount: 0,
  failedCount: 0,
  createdAtUtc: "2027-01-02T09:00:00Z",
};

function jsonResponse(status: number, body: unknown, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
}

function futureIso(minutes = 15): string {
  return new Date(Date.now() + minutes * 60_000).toISOString();
}

function assertZeroAssertiveAlerts() {
  expect(document.querySelectorAll('[role="alert"]')).toHaveLength(0);
  expect(document.querySelectorAll('[aria-live="assertive"]')).toHaveLength(0);
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(window.navigator, "onLine", "get").mockReturnValue(true);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("CommunicationsHistorySection", () => {
  it("renders empty state for writer and viewer without role=alert", () => {
    const { rerender } = render(
      <CommunicationsHistorySection
        eventId={EVENT_ID}
        items={[]}
        pagina={1}
        pageSize={25}
        totalItems={0}
        canRetry={true}
        onBatchUpdated={vi.fn()}
      />,
    );
    expect(screen.getByText("Sin lotes enviados todavía")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Reintentar envíos fallidos/i })).toBeNull();
    assertZeroAssertiveAlerts();

    rerender(
      <CommunicationsHistorySection
        eventId={EVENT_ID}
        items={[]}
        pagina={1}
        pageSize={25}
        totalItems={0}
        canRetry={false}
        onBatchUpdated={vi.fn()}
      />,
    );
    expect(
      screen.getByText("Todavía no se han confirmado envíos de briefing para este evento."),
    ).toBeInTheDocument();
  });

  it("handles retry 200 (completed & partial), disabled sent batch, pagination and errors", async () => {
    const user = userEvent.setup();
    const onBatchUpdated = vi.fn();
    const fetchMock = vi.spyOn(globalThis, "fetch");

    render(
      <CommunicationsHistorySection
        eventId={EVENT_ID}
        items={[BATCH_FAILED, BATCH_SENT]}
        pagina={2}
        pageSize={2}
        totalItems={6}
        canRetry={true}
        onBatchUpdated={onBatchUpdated}
      />,
    );

    expect(screen.getByText(/NON_SYNTHETIC_RECIPIENT_BLOCKED/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Anterior" })).toHaveAttribute(
      "href",
      `/pro/eventos/${EVENT_ID}/comunicaciones`,
    );
    expect(screen.getByRole("link", { name: "Siguiente" })).toHaveAttribute(
      "href",
      `/pro/eventos/${EVENT_ID}/comunicaciones?pagina=3`,
    );

    const sentRetryButtons = screen.getAllByRole("button", {
      name: `Reintentar envíos fallidos del lote ${BATCH_2_ID.slice(0, 8)}-${BATCH_2_ID.slice(-4)}`,
    });
    expect(sentRetryButtons[0]).toBeDisabled();

    fetchMock.mockResolvedValueOnce(
      jsonResponse(200, { ...BATCH_FAILED, sentCount: 3, failedCount: 0 }),
    );
    const failedRetryButtons = screen.getAllByRole("button", {
      name: `Reintentar envíos fallidos del lote ${BATCH_1_ID.slice(0, 8)}-${BATCH_1_ID.slice(-4)}`,
    });
    await user.click(failedRetryButtons[0]!);

    await waitFor(() => expect(screen.getByText("Lote completado")).toBeInTheDocument());
    expect(onBatchUpdated).toHaveBeenCalledWith({
      ...BATCH_FAILED,
      sentCount: 3,
      failedCount: 0,
    });
    expect(routerMock.refresh).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole("button", { name: "Cerrar aviso" }));

    // 429 Retry-After
    fetchMock.mockResolvedValueOnce(
      jsonResponse(429, { code: "TOO_MANY_REQUESTS" }, { "Retry-After": "120" }),
    );
    await user.click(failedRetryButtons[0]!);
    await waitFor(() => expect(screen.getByText(/Límite temporal alcanzado/i)).toBeInTheDocument());
    expect(screen.getByText(/120 segundos/)).toBeInTheDocument();

    // 503 unavailable
    fetchMock.mockResolvedValueOnce(jsonResponse(503, { code: "SERVICE_UNAVAILABLE" }));
    await user.click(failedRetryButtons[0]!);
    await waitFor(() =>
      expect(screen.getByText(/Servicio de correo sandbox no disponible/i)).toBeInTheDocument(),
    );

    // Invalid JSON 200
    fetchMock.mockResolvedValueOnce(jsonResponse(200, { bad: true }));
    await user.click(failedRetryButtons[0]!);
    await waitFor(() =>
      expect(screen.getByText("Respuesta inesperada al reintentar")).toBeInTheDocument(),
    );

    // Network error
    fetchMock.mockRejectedValueOnce(new Error("boom"));
    await user.click(failedRetryButtons[0]!);
    await waitFor(() =>
      expect(screen.getByText("Sin conexión con el servidor")).toBeInTheDocument(),
    );

    // Offline
    vi.spyOn(window.navigator, "onLine", "get").mockReturnValue(false);
    await user.click(failedRetryButtons[0]!);
    await waitFor(() =>
      expect(screen.getByText("Sin conexión para reintentar el lote")).toBeInTheDocument(),
    );

    // 401 redirect
    vi.spyOn(window.navigator, "onLine", "get").mockReturnValue(true);
    fetchMock.mockResolvedValueOnce(jsonResponse(401, { code: "UNAUTHORIZED" }));
    await user.click(failedRetryButtons[0]!);
    await waitFor(() => expect(routerMock.push).toHaveBeenCalled());

    assertZeroAssertiveAlerts();
  });

  it("hides retry buttons for ORG_VIEWER", () => {
    render(
      <CommunicationsHistorySection
        eventId={EVENT_ID}
        items={[BATCH_FAILED]}
        pagina={1}
        pageSize={25}
        totalItems={1}
        canRetry={false}
        onBatchUpdated={vi.fn()}
      />,
    );
    expect(screen.queryByRole("button", { name: /Reintentar envíos fallidos/i })).toBeNull();
  });
});

describe("CommunicationsComposer & DialogSheet", () => {
  it("validates fields, handles 422 SENSITIVE_DATA_FORBIDDEN via aria-describedby, filters audience and completes 2-phase send with idempotency reuse", async () => {
    const user = userEvent.setup({ delay: null });
    const onBatchCreated = vi.fn();
    const fetchMock = vi.spyOn(globalThis, "fetch");

    render(
      <CommunicationsComposer
        eventId={EVENT_ID}
        modalities={BASE_EVENT.modalities}
        participants={PARTICIPANTS}
        hasMoreParticipants={true}
        anonymizedExcludedCount={1}
        emailServiceConfigured={false}
        onBatchCreated={onBatchCreated}
      />,
    );

    expect(
      screen.getByText(/Selección vacía: este briefing se enviará a todos los participantes/),
    ).toBeInTheDocument();
    expect(screen.getByText(/Se han excluido 1 participante anonimizado/)).toBeInTheDocument();
    expect(screen.getByText(/Claves Resend sandbox pendientes/)).toBeInTheDocument();

    // Client validation error
    await user.click(screen.getByRole("button", { name: "Previsualizar envío" }));
    expect(screen.getByText(/Hay 2 campos por revisar antes de continuar/)).toBeInTheDocument();

    // Modality + participant selection pruning
    await user.click(screen.getByLabelText(/Lucas Herrero/));
    await user.click(screen.getByLabelText(/Trail Corto 14K/));
    expect(screen.queryByLabelText(/Lucas Herrero/)).toBeNull();
    await user.click(screen.getByRole("button", { name: "Limpiar selección (enviar a todos)" }));

    // Fill valid subject & body
    await user.type(screen.getByLabelText(/Asunto del briefing/), "Aviso <script>salida</script>");
    await user.type(
      screen.getByLabelText(/Mensaje en texto plano/),
      "Salida confirmada a las 09:30 en el punto habitual.",
    );

    // 422 SENSITIVE_DATA_FORBIDDEN
    fetchMock.mockResolvedValueOnce(
      jsonResponse(422, {
        code: "VALIDATION_ERROR",
        userMessageEs: "Retira datos sensibles.",
        fieldErrors: [
          {
            field: "subject",
            code: "SENSITIVE_DATA_FORBIDDEN",
            userMessageEs: "El asunto no puede contener correos ni DNI.",
          },
        ],
      }),
    );
    await user.click(screen.getByRole("button", { name: "Previsualizar envío" }));
    await waitFor(() =>
      expect(screen.getByText("Datos sensibles detectados en el briefing")).toBeInTheDocument(),
    );
    const subjectInput = screen.getByLabelText(/Asunto del briefing/);
    expect(subjectInput).toHaveAttribute("aria-invalid", "true");
    expect(subjectInput.getAttribute("aria-describedby")).toContain("error");

    // Successful preview opens DialogSheet with unchecked confirm box & XSS rendered as plain text
    fetchMock.mockResolvedValueOnce(
      jsonResponse(200, {
        recipientCount: 2,
        sanitizedSubject: "Aviso <script>salida</script>",
        sanitizedBodyText: "Salida confirmada a las 09:30 en el punto habitual.",
        previewDigest: DIGEST,
        expiresAtUtc: futureIso(15),
      }),
    );
    await user.click(screen.getByRole("button", { name: "Previsualizar envío" }));
    const dialog = await screen.findByRole("dialog");
    expect(dialog.querySelector("script")).toBeNull();
    expect(within(dialog).getByText("Aviso <script>salida</script>")).toBeInTheDocument();
    expect(within(dialog).getByText(DIGEST)).toBeInTheDocument();
    const confirmCheckbox = within(dialog).getByRole("checkbox");
    expect(confirmCheckbox).not.toBeChecked();
    const sendButton = within(dialog).getByRole("button", { name: "Confirmar y enviar briefing" });
    expect(sendButton).toBeDisabled();

    // Close and reopen preserves same preview
    await user.click(within(dialog).getByRole("button", { name: "Volver a editar" }));
    await user.click(screen.getByRole("button", { name: "Revisar vista previa vigente" }));
    const reopened = await screen.findByRole("dialog");
    await user.click(within(reopened).getByRole("checkbox"));

    // Uncertain network error on send -> keeps UUID pair for retry!
    fetchMock.mockRejectedValueOnce(new Error("network drop"));
    await user.click(within(reopened).getByRole("button", { name: "Confirmar y enviar briefing" }));
    await waitFor(() =>
      expect(within(reopened).getByText("Resultado de red incierto")).toBeInTheDocument(),
    );
    const firstSendCall = fetchMock.mock.calls.at(-1)!;
    const firstHeaders = firstSendCall[1]?.headers as Record<string, string>;
    const firstBody = JSON.parse(String(firstSendCall[1]?.body)) as {
      batchId: string;
      confirmSend: boolean;
    };
    expect(firstBody.confirmSend).toBe(true);

    // Retry same preview reuses EXACT SAME batchId and Idempotency-Key!
    fetchMock.mockResolvedValueOnce(
      jsonResponse(202, {
        batchId: firstBody.batchId,
        eventId: EVENT_ID,
        provider: "resend_sandbox",
        totalRecipients: 2,
        sentCount: 1,
        pendingCount: 0,
        failedCount: 1,
        createdAtUtc: "2027-01-02T12:00:00Z",
      }),
    );
    await user.click(within(reopened).getByRole("button", { name: "Confirmar y enviar briefing" }));
    await waitFor(() =>
      expect(
        screen.getByText(/Briefing registrado con envíos pendientes o fallidos/),
      ).toBeInTheDocument(),
    );
    const secondSendCall = fetchMock.mock.calls.at(-1)!;
    const secondHeaders = secondSendCall[1]?.headers as Record<string, string>;
    const secondBody = JSON.parse(String(secondSendCall[1]?.body)) as { batchId: string };
    expect(secondHeaders["Idempotency-Key"]).toBe(firstHeaders["Idempotency-Key"]);
    expect(secondBody.batchId).toBe(firstBody.batchId);
    expect(onBatchCreated).toHaveBeenCalledTimes(1);

    assertZeroAssertiveAlerts();
  }, 15_000);

  it("invalidates preview on edit, blocks expired preview, handles 409/429/503/offline and 401", async () => {
    const user = userEvent.setup({ delay: null });
    const fetchMock = vi.spyOn(globalThis, "fetch");

    render(
      <CommunicationsComposer
        eventId={EVENT_ID}
        modalities={BASE_EVENT.modalities}
        participants={PARTICIPANTS}
        hasMoreParticipants={false}
        anonymizedExcludedCount={0}
        emailServiceConfigured={true}
        onBatchCreated={vi.fn()}
      />,
    );

    await user.type(screen.getByLabelText(/Asunto del briefing/), "Cambio de salida");
    await user.type(
      screen.getByLabelText(/Mensaje en texto plano/),
      "La recogida de dorsales abre a las 07:30 en meta.",
    );

    // Expired preview immediately shows regenerate button
    fetchMock.mockResolvedValueOnce(
      jsonResponse(200, {
        recipientCount: 1,
        sanitizedSubject: "Cambio de salida",
        sanitizedBodyText: "La recogida de dorsales abre a las 07:30 en meta.",
        previewDigest: DIGEST,
        expiresAtUtc: "2020-01-01T00:00:00Z",
      }),
    );
    await user.click(screen.getByRole("button", { name: "Previsualizar envío" }));
    const expiredDialog = await screen.findByRole("dialog");
    expect(within(expiredDialog).getByText("Vista previa caducada")).toBeInTheDocument();
    expect(
      within(expiredDialog).getByRole("button", { name: "Generar nueva vista previa" }),
    ).toBeInTheDocument();

    // Regenerate active preview
    fetchMock.mockResolvedValueOnce(
      jsonResponse(200, {
        recipientCount: 1,
        sanitizedSubject: "Cambio de salida",
        sanitizedBodyText: "La recogida de dorsales abre a las 07:30 en meta.",
        previewDigest: DIGEST,
        expiresAtUtc: futureIso(15),
      }),
    );
    await user.click(
      within(expiredDialog).getByRole("button", { name: "Generar nueva vista previa" }),
    );
    await waitFor(() =>
      expect(
        within(expiredDialog).getByRole("button", { name: "Confirmar y enviar briefing" }),
      ).toBeInTheDocument(),
    );

    // 409 conflict on send forces new preview
    await user.click(within(expiredDialog).getByRole("checkbox"));
    fetchMock.mockResolvedValueOnce(jsonResponse(409, { code: "CONFLICT" }));
    await user.click(
      within(expiredDialog).getByRole("button", { name: "Confirmar y enviar briefing" }),
    );
    await waitFor(() =>
      expect(within(expiredDialog).getByText(/conflicto \(409\)/i)).toBeInTheDocument(),
    );
    expect(
      within(expiredDialog).getByRole("button", { name: "Generar nueva vista previa" }),
    ).toBeInTheDocument();

    // Editing subject invalidates active preview
    await user.click(within(expiredDialog).getByRole("button", { name: "Volver a editar" }));
    await user.type(screen.getByLabelText(/Asunto del briefing/), "!");
    expect(screen.getByText("Vista previa invalidada")).toBeInTheDocument();

    // Offline preview
    vi.spyOn(window.navigator, "onLine", "get").mockReturnValue(false);
    await user.click(screen.getByRole("button", { name: "Previsualizar envío" }));
    expect(screen.getByText("Sin conexión para generar la vista previa")).toBeInTheDocument();

    // 401 on preview redirects
    vi.spyOn(window.navigator, "onLine", "get").mockReturnValue(true);
    fetchMock.mockResolvedValueOnce(jsonResponse(401, { code: "UNAUTHORIZED" }));
    await user.click(screen.getByRole("button", { name: "Previsualizar envío" }));
    await waitFor(() => expect(routerMock.push).toHaveBeenCalled());

    assertZeroAssertiveAlerts();
  }, 15_000);
});

describe("ProCommunicationsWorkspace & SSR route", () => {
  it("renders read-only mode for ORG_VIEWER and blocked mode for DRAFT", () => {
    const { rerender } = render(
      <ProCommunicationsWorkspace
        event={BASE_EVENT}
        orgRole="ORG_VIEWER"
        initialHistory={{ items: [BATCH_FAILED], pagina: 1, pageSize: 25, totalItems: 1 }}
        participants={[]}
        hasMoreParticipants={false}
        anonymizedExcludedCount={0}
        emailServiceConfigured={true}
        hadInvalidPage={true}
      />,
    );
    expect(screen.getByText("Página no reconocida")).toBeInTheDocument();
    expect(screen.getByText("Acceso de solo lectura")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Previsualizar envío" })).toBeNull();
    expect(screen.queryByRole("button", { name: /Reintentar envíos fallidos/i })).toBeNull();

    rerender(
      <ProCommunicationsWorkspace
        event={{ ...BASE_EVENT, status: "DRAFT" }}
        orgRole="ORG_OWNER"
        initialHistory={{ items: [], pagina: 1, pageSize: 25, totalItems: 0 }}
        participants={[]}
        hasMoreParticipants={false}
        anonymizedExcludedCount={0}
        emailServiceConfigured={true}
      />,
    );
    expect(screen.getByText(/Evento en borrador: comunicaciones bloqueadas/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Ir a Publicación" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Previsualizar envío" })).toBeNull();
    assertZeroAssertiveAlerts();
  });

  it("enforces SSR auth, budget <=4 with enforceRateLimit:false, PII minimization, loading and error boundaries", async () => {
    const actorOwner = { authenticated: true, userId: "u-1", platformRole: "ATHLETE" } as const;

    // Invalid UUID -> not_found
    expect(await loadProEventCommunicationsSsrData(actorOwner as never, "bad-id", 1)).toEqual({
      status: "not_found",
    });

    // Empty orgs -> forbidden
    listActiveOrganizationsMock.mockResolvedValueOnce([]);
    expect(await loadProEventCommunicationsSsrData(actorOwner as never, EVENT_ID, 1)).toEqual({
      status: "forbidden",
    });

    // Org 403 -> forbidden
    listActiveOrganizationsMock.mockRejectedValueOnce(
      new OrganizationDomainError({
        code: "FORBIDDEN",
        httpStatus: 403,
        messageKey: "k",
        userMessageEs: "no",
      }),
    );
    expect(await loadProEventCommunicationsSsrData(actorOwner as never, EVENT_ID, 1)).toEqual({
      status: "forbidden",
    });

    // Cross-tenant DRAFT (404) -> not_found
    listActiveOrganizationsMock.mockResolvedValueOnce([
      { organizationId: ORG_1_ID, orgRole: "ORG_OWNER" },
    ]);
    getOrganizerEventDetailMock.mockRejectedValueOnce(
      new OrganizerOpsDomainError({
        code: "NOT_FOUND",
        httpStatus: 404,
        messageKey: "k",
        userMessageEs: "no",
      }),
    );
    expect(await loadProEventCommunicationsSsrData(actorOwner as never, EVENT_ID, 1)).toEqual({
      status: "not_found",
    });

    // Briefing 403 -> forbidden
    listActiveOrganizationsMock.mockResolvedValueOnce([
      { organizationId: ORG_1_ID, orgRole: "ORG_VIEWER" },
    ]);
    getOrganizerEventDetailMock.mockResolvedValueOnce({
      id: EVENT_ID,
      organizationId: ORG_1_ID,
      slug: "s",
      title: "Trail",
      discipline: "trail",
      status: "PUBLISHED",
      municipality: "Madrid",
      locationName: "Meta",
      startsAtUtc: "2027-04-18T07:30:00Z",
      modalities: [],
    });
    listEventCommunicationsMock.mockRejectedValueOnce(
      new BriefingDomainError({
        code: "FORBIDDEN",
        httpStatus: 403,
        messageKey: "k",
        userMessageEs: "no",
      }),
    );
    expect(await loadProEventCommunicationsSsrData(actorOwner as never, EVENT_ID, 1)).toEqual({
      status: "forbidden",
    });

    // Full OWNER PUBLISHED success: exact 4 calls, enforceRateLimit:false, ZERO PII serialized
    listActiveOrganizationsMock.mockResolvedValueOnce([
      { organizationId: ORG_1_ID, orgRole: "ORG_OWNER" },
    ]);
    getOrganizerEventDetailMock.mockResolvedValueOnce({
      id: EVENT_ID,
      organizationId: ORG_1_ID,
      slug: "s",
      title: "Trail",
      discipline: "trail",
      status: "PUBLISHED",
      municipality: "Madrid",
      locationName: "Meta",
      startsAtUtc: "2027-04-18T07:30:00Z",
      modalities: [{ id: MOD_1_ID, name: "14K", distanceMeters: 14000, level: "MEDIO" }],
    });
    listEventCommunicationsMock.mockResolvedValueOnce({
      items: [BATCH_SENT],
      pagina: 1,
      pageSize: 25,
      totalItems: 1,
    });
    listEventParticipantsMock.mockResolvedValueOnce({
      items: [
        {
          registrationId: REG_1_ID,
          registrationCode: "OAK-1",
          status: "CONFIRMED",
          eventModalityId: MOD_1_ID,
          modalityName: "14K",
          totalCents: 2350,
          currency: "EUR",
          confirmedAtUtc: "2026-12-01T10:00:00Z",
          fullName: "Atleta Demo",
          email: "secret@oak-demo.invalid",
          phone: "600000000",
          emergencyContact: "Contacto",
          clubOrTeam: "Club",
          documentType: null,
          documentNumber: null,
          anonymizedAtUtc: null,
        },
        {
          registrationId: REG_2_ID,
          registrationCode: "OAK-2",
          status: "CONFIRMED",
          eventModalityId: MOD_1_ID,
          modalityName: "14K",
          totalCents: 2350,
          currency: "EUR",
          confirmedAtUtc: "2026-12-01T10:00:00Z",
          fullName: "Eliminada",
          email: "deleted-x@anon.oak.invalid",
          phone: null,
          emergencyContact: null,
          clubOrTeam: null,
          documentType: null,
          documentNumber: null,
          anonymizedAtUtc: "2026-12-10T00:00:00Z",
        },
      ],
      pagina: 1,
      pageSize: 50,
      totalItems: 2,
      totalPages: 1,
    });
    resolveConfirmationEmailConfigMock.mockReturnValueOnce({
      ok: false,
      reason: "missing_resend_api_key",
    });

    const okResult = await loadProEventCommunicationsSsrData(actorOwner as never, EVENT_ID, 1);
    expect(okResult.status).toBe("ok");
    if (okResult.status === "ok") {
      expect(okResult.anonymizedExcludedCount).toBe(1);
      expect(okResult.participants).toHaveLength(1);
      expect(okResult.emailServiceConfigured).toBe(false);
      const serialized = JSON.stringify(okResult);
      expect(serialized).not.toContain("secret@oak-demo.invalid");
      expect(serialized).not.toContain("600000000");
      expect(serialized).not.toContain("emergencyContact");
      expect(serialized).not.toContain("clubOrTeam");
      expect(serialized).not.toContain("totalCents");
      expect(serialized).not.toContain("confirmedAtUtc");
    }
    expect(getOrganizerEventDetailMock.mock.calls.at(-1)?.[1]).toMatchObject({
      enforceRateLimit: false,
    });
    expect(listEventCommunicationsMock.mock.calls.at(-1)?.[2]).toMatchObject({
      enforceRateLimit: false,
    });
    expect(listEventParticipantsMock.mock.calls.at(-1)?.[2]).toMatchObject({
      enforceRateLimit: false,
    });

    // Page component: ANONYMOUS redirects
    resolveProSsrActorMock.mockResolvedValueOnce({ authenticated: false });
    await expect(
      ProEventCommunicationsPage({ params: Promise.resolve({ eventId: EVENT_ID }) }),
    ).rejects.toThrow(
      `NEXT_REDIRECT:/entrar?returnTo=${encodeURIComponent(`/pro/eventos/${EVENT_ID}/comunicaciones`)}`,
    );

    // Page component: ADMIN -> 403 StateShell
    resolveProSsrActorMock.mockResolvedValueOnce({
      authenticated: true,
      userId: "admin-1",
      platformRole: "ADMIN",
    });
    const adminNode = await ProEventCommunicationsPage({
      params: Promise.resolve({ eventId: EVENT_ID }),
    });
    render(adminNode);
    expect(screen.getByText("Acceso restringido")).toBeInTheDocument();
    cleanup();

    // Remaining SSR error/404/403 branches
    listActiveOrganizationsMock.mockRejectedValueOnce(new Error("db down"));
    expect(await loadProEventCommunicationsSsrData(actorOwner as never, EVENT_ID, 1)).toEqual({
      status: "error",
    });

    listActiveOrganizationsMock.mockResolvedValueOnce([
      { organizationId: ORG_1_ID, orgRole: "ORG_OWNER" },
    ]);
    getOrganizerEventDetailMock.mockRejectedValueOnce(
      new OrganizerOpsDomainError({
        code: "FORBIDDEN",
        httpStatus: 403,
        messageKey: "k",
        userMessageEs: "no",
      }),
    );
    expect(await loadProEventCommunicationsSsrData(actorOwner as never, EVENT_ID, 1)).toEqual({
      status: "forbidden",
    });

    listActiveOrganizationsMock.mockResolvedValueOnce([
      { organizationId: ORG_1_ID, orgRole: "ORG_OWNER" },
    ]);
    getOrganizerEventDetailMock.mockRejectedValueOnce(new Error("detail fail"));
    expect(await loadProEventCommunicationsSsrData(actorOwner as never, EVENT_ID, 1)).toEqual({
      status: "error",
    });

    listActiveOrganizationsMock.mockResolvedValueOnce([
      { organizationId: ORG_1_ID, orgRole: "ORG_OWNER" },
    ]);
    getOrganizerEventDetailMock.mockResolvedValueOnce({
      id: EVENT_ID,
      organizationId: "99999999-0000-4000-8000-000000000099",
      slug: "s",
      title: "Other Org",
      discipline: "running",
      status: "PUBLISHED",
      municipality: "Madrid",
      locationName: "Meta",
      startsAtUtc: "2027-04-18T07:30:00Z",
      modalities: [],
    });
    expect(await loadProEventCommunicationsSsrData(actorOwner as never, EVENT_ID, 1)).toEqual({
      status: "forbidden",
    });

    const orgDetail = {
      id: EVENT_ID,
      organizationId: ORG_1_ID,
      slug: "s",
      title: "Trail",
      discipline: "running",
      status: "PUBLISHED",
      municipality: "Madrid",
      locationName: "Meta",
      startsAtUtc: "2027-04-18T07:30:00Z",
      modalities: [],
    };
    listActiveOrganizationsMock.mockResolvedValueOnce([
      { organizationId: ORG_1_ID, orgRole: "ORG_OWNER" },
    ]);
    getOrganizerEventDetailMock.mockResolvedValueOnce(orgDetail);
    listEventCommunicationsMock.mockRejectedValueOnce(
      new BriefingDomainError({
        code: "NOT_FOUND",
        httpStatus: 404,
        messageKey: "k",
        userMessageEs: "no",
      }),
    );
    expect(await loadProEventCommunicationsSsrData(actorOwner as never, EVENT_ID, 1)).toEqual({
      status: "not_found",
    });

    listActiveOrganizationsMock.mockResolvedValueOnce([
      { organizationId: ORG_1_ID, orgRole: "ORG_OWNER" },
    ]);
    getOrganizerEventDetailMock.mockResolvedValueOnce(orgDetail);
    listEventCommunicationsMock.mockRejectedValueOnce(new Error("list fail"));
    expect(await loadProEventCommunicationsSsrData(actorOwner as never, EVENT_ID, 1)).toEqual({
      status: "error",
    });

    for (const [err, expected] of [
      [
        new OrganizerOpsDomainError({
          code: "NOT_FOUND",
          httpStatus: 404,
          messageKey: "k",
          userMessageEs: "no",
        }),
        "not_found",
      ],
      [
        new OrganizerOpsDomainError({
          code: "FORBIDDEN",
          httpStatus: 403,
          messageKey: "k",
          userMessageEs: "no",
        }),
        "forbidden",
      ],
      [new Error("roster fail"), "error"],
    ] as const) {
      listActiveOrganizationsMock.mockResolvedValueOnce([
        { organizationId: ORG_1_ID, orgRole: "ORG_OWNER" },
      ]);
      getOrganizerEventDetailMock.mockResolvedValueOnce(orgDetail);
      listEventCommunicationsMock.mockResolvedValueOnce({
        items: [],
        pagina: 1,
        pageSize: 25,
        totalItems: 0,
      });
      listEventParticipantsMock.mockRejectedValueOnce(err);
      expect(await loadProEventCommunicationsSsrData(actorOwner as never, EVENT_ID, 1)).toEqual({
        status: expected,
      });
    }

    // Page component: not_found, forbidden, error and ok renders
    resolveProSsrActorMock.mockResolvedValueOnce(actorOwner);
    await expect(
      ProEventCommunicationsPage({ params: Promise.resolve({ eventId: "invalid" }) }),
    ).rejects.toThrow("NEXT_NOT_FOUND");

    resolveProSsrActorMock.mockResolvedValueOnce(actorOwner);
    listActiveOrganizationsMock.mockResolvedValueOnce([]);
    render(await ProEventCommunicationsPage({ params: Promise.resolve({ eventId: EVENT_ID }) }));
    expect(screen.getByText("No tienes permiso para ver estas comunicaciones")).toBeInTheDocument();
    cleanup();

    resolveProSsrActorMock.mockResolvedValueOnce(actorOwner);
    listActiveOrganizationsMock.mockRejectedValueOnce(new Error("down"));
    render(await ProEventCommunicationsPage({ params: Promise.resolve({ eventId: EVENT_ID }) }));
    expect(screen.getByText("No hemos podido cargar las comunicaciones")).toBeInTheDocument();
    assertZeroAssertiveAlerts();
    cleanup();

    resolveProSsrActorMock.mockResolvedValueOnce(actorOwner);
    listActiveOrganizationsMock.mockResolvedValueOnce([
      { organizationId: ORG_1_ID, orgRole: "ORG_OWNER" },
    ]);
    getOrganizerEventDetailMock.mockResolvedValueOnce(orgDetail);
    listEventCommunicationsMock.mockResolvedValueOnce({
      items: [BATCH_SENT],
      pagina: 1,
      pageSize: 25,
      totalItems: 1,
    });
    listEventParticipantsMock.mockResolvedValueOnce({
      items: [],
      pagina: 1,
      pageSize: 50,
      totalItems: 0,
      totalPages: 0,
    });
    resolveConfirmationEmailConfigMock.mockReturnValueOnce({ ok: true });
    render(
      await ProEventCommunicationsPage({
        params: Promise.resolve({ eventId: EVENT_ID }),
        searchParams: Promise.resolve({ pagina: "1" }),
      }),
    );
    expect(
      screen.getByRole("heading", { level: 1, name: /Comunicaciones de Trail/i }),
    ).toBeInTheDocument();
    assertZeroAssertiveAlerts();
    cleanup();

    // Loading & Error boundaries
    render(<ProEventCommunicationsLoading />);
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    cleanup();

    const reset = vi.fn();
    render(<ProEventCommunicationsError error={new Error("err")} reset={reset} />);
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    assertZeroAssertiveAlerts();
  });

  it("updates workspace history on batch create (new & duplicate) and retry, and covers composer edge errors", async () => {
    const user = userEvent.setup({ delay: null });
    const fetchMock = vi.spyOn(globalThis, "fetch");

    render(
      <ProCommunicationsWorkspace
        event={{ ...BASE_EVENT, discipline: "running" }}
        orgRole="ORG_OWNER"
        initialHistory={{ items: [BATCH_FAILED], pagina: 1, pageSize: 25, totalItems: 1 }}
        participants={PARTICIPANTS}
        hasMoreParticipants={false}
        anonymizedExcludedCount={0}
        emailServiceConfigured={true}
      />,
    );

    expect(screen.getByText("Running")).toBeInTheDocument();
    await user.click(screen.getByLabelText(/Trail Corto 14K/));
    await user.click(screen.getByLabelText(/Sofía Molina/));
    await user.type(screen.getByLabelText(/Asunto del briefing/), "Aviso breve");
    await user.type(
      screen.getByLabelText(/Mensaje en texto plano/),
      "Salida puntual en plaza central.",
    );

    // Preview 503, invalid JSON, network error
    fetchMock.mockResolvedValueOnce(jsonResponse(503, { code: "SERVICE_UNAVAILABLE" }));
    await user.click(screen.getByRole("button", { name: "Previsualizar envío" }));
    await waitFor(() =>
      expect(screen.getByText(/Servicio de correo sandbox no disponible/i)).toBeInTheDocument(),
    );

    fetchMock.mockResolvedValueOnce(jsonResponse(200, { invalid: true }));
    await user.click(screen.getByRole("button", { name: "Previsualizar envío" }));
    await waitFor(() =>
      expect(screen.getByText("Respuesta inesperada en la vista previa")).toBeInTheDocument(),
    );

    fetchMock.mockRejectedValueOnce(new Error("offline"));
    await user.click(screen.getByRole("button", { name: "Previsualizar envío" }));
    await waitFor(() =>
      expect(screen.getByText("Sin conexión con el servidor")).toBeInTheDocument(),
    );

    // Successful preview with modality & registration filters + close via icon button
    fetchMock.mockResolvedValueOnce(
      jsonResponse(200, {
        recipientCount: 1,
        sanitizedSubject: "Aviso breve",
        sanitizedBodyText: "Salida puntual en plaza central.",
        previewDigest: DIGEST,
        expiresAtUtc: futureIso(15),
      }),
    );
    await user.click(screen.getByRole("button", { name: "Previsualizar envío" }));
    const dialog = await screen.findByRole("dialog");
    await user.click(
      within(dialog).getByRole("button", { name: "Cerrar vista previa de briefing" }),
    );
    await user.click(screen.getByRole("button", { name: "Revisar vista previa vigente" }));
    const reopened = await screen.findByRole("dialog");
    await user.click(within(reopened).getByRole("checkbox"));

    // Send offline warning
    vi.spyOn(window.navigator, "onLine", "get").mockReturnValue(false);
    await user.click(within(reopened).getByRole("button", { name: "Confirmar y enviar briefing" }));
    expect(within(reopened).getByText("Sin conexión para confirmar el envío")).toBeInTheDocument();

    // Send 422 fieldErrors + invalid 202 JSON + 202 success prepending batch
    vi.spyOn(window.navigator, "onLine", "get").mockReturnValue(true);
    fetchMock.mockResolvedValueOnce(
      jsonResponse(422, {
        code: "VALIDATION_ERROR",
        fieldErrors: [
          { field: "bodyText", code: "INVALID_BODY", userMessageEs: "Cuerpo inválido" },
        ],
      }),
    );
    await user.click(within(reopened).getByRole("button", { name: "Confirmar y enviar briefing" }));
    await waitFor(() =>
      expect(within(reopened).getByText("Revisa los campos del briefing")).toBeInTheDocument(),
    );

    fetchMock.mockResolvedValueOnce(jsonResponse(202, { bad: true }));
    await user.click(within(reopened).getByRole("button", { name: "Confirmar y enviar briefing" }));
    await waitFor(() =>
      expect(within(reopened).getByText("Respuesta inesperada tras el envío")).toBeInTheDocument(),
    );

    fetchMock.mockResolvedValueOnce(
      jsonResponse(202, {
        batchId: BATCH_2_ID,
        eventId: EVENT_ID,
        provider: "resend_sandbox",
        totalRecipients: 1,
        sentCount: 1,
        pendingCount: 0,
        failedCount: 0,
        createdAtUtc: "2027-01-02T12:10:00Z",
      }),
    );
    await user.click(within(reopened).getByRole("button", { name: "Confirmar y enviar briefing" }));
    await waitFor(() =>
      expect(screen.getByText("Briefing enviado al proveedor sandbox")).toBeInTheDocument(),
    );
    expect(screen.getByText("2 lotes")).toBeInTheDocument();

    // Retry existing BATCH_FAILED updates workspace state
    fetchMock.mockResolvedValueOnce(
      jsonResponse(200, { ...BATCH_FAILED, sentCount: 3, failedCount: 0 }),
    );
    const retryBtn = screen.getAllByRole("button", {
      name: `Reintentar envíos fallidos del lote ${BATCH_1_ID.slice(0, 8)}-${BATCH_1_ID.slice(-4)}`,
    })[0]!;
    await user.click(retryBtn);
    await waitFor(() => expect(screen.getByText("Lote completado")).toBeInTheDocument());

    // Send 401 redirect test
    await user.type(screen.getByLabelText(/Asunto del briefing/), "Otro aviso");
    await user.type(
      screen.getByLabelText(/Mensaje en texto plano/),
      "Contenido valido suficiente.",
    );
    fetchMock.mockResolvedValueOnce(
      jsonResponse(200, {
        recipientCount: 1,
        sanitizedSubject: "Otro aviso",
        sanitizedBodyText: "Contenido valido suficiente.",
        previewDigest: DIGEST,
        expiresAtUtc: futureIso(15),
      }),
    );
    await user.click(screen.getByRole("button", { name: "Previsualizar envío" }));
    const d2 = await screen.findByRole("dialog");
    await user.click(within(d2).getByRole("checkbox"));
    fetchMock.mockResolvedValueOnce(jsonResponse(401, { code: "UNAUTHORIZED" }));
    await user.click(within(d2).getByRole("button", { name: "Confirmar y enviar briefing" }));
    await waitFor(() => expect(routerMock.push).toHaveBeenCalled());

    // Close dialog then editing bodyText invalidates preview
    await user.click(within(d2).getByRole("button", { name: "Volver a editar" }));
    await user.type(screen.getByLabelText(/Mensaje en texto plano/), " extra");
    expect(screen.getByText("Vista previa invalidada")).toBeInTheDocument();

    assertZeroAssertiveAlerts();
  }, 15_000);
});
