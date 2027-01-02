import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ActorContext } from "@/modules/identity";
import type {
  OrganizerEventPreview,
  OrganizerEventPrivateDetail,
} from "@/shared/contracts/organizer-ops";

const mockPush = vi.fn();
const mockRefresh = vi.fn();
const mockRedirect = vi.fn((url: string) => {
  throw new Error(`NEXT_REDIRECT:${url}`);
});
const mockNotFound = vi.fn(() => {
  throw new Error("NEXT_NOT_FOUND");
});

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mockPush, refresh: mockRefresh }),
  redirect: (url: string) => mockRedirect(url),
  notFound: () => mockNotFound(),
}));

const mockCookies = vi.fn();
const mockHeaders = vi.fn();
vi.mock("next/headers", () => ({
  cookies: () => mockCookies(),
  headers: () => mockHeaders(),
}));

const mockListActiveOrganizations = vi.fn();
const mockListOrganizationEvents = vi.fn();
const mockGetOrganizerEventDetail = vi.fn();
const mockGetOrganizerEventPublicPreview = vi.fn();
const mockGetActorContextFromRequest = vi.fn();

vi.mock("@/modules/identity", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/modules/identity")>();
  return {
    ...actual,
    getActorContextFromRequest: (...args: unknown[]) => mockGetActorContextFromRequest(...args),
  };
});

vi.mock("@/modules/organization", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/modules/organization")>();
  return {
    ...actual,
    createPgOrganizationRepository: () => ({}),
    listActiveOrganizations: (...args: unknown[]) => mockListActiveOrganizations(...args),
  };
});

vi.mock("@/modules/organizer-ops", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/modules/organizer-ops")>();
  return {
    ...actual,
    createPgOrganizerEventsRepository: () => ({}),
    getDefaultOrganizerEventsRateLimiter: () => ({}),
    listOrganizationEvents: (...args: unknown[]) => mockListOrganizationEvents(...args),
    getOrganizerEventDetail: (...args: unknown[]) => mockGetOrganizerEventDetail(...args),
    getOrganizerEventPublicPreview: (...args: unknown[]) =>
      mockGetOrganizerEventPublicPreview(...args),
  };
});

import { OrganizationDomainError } from "@/modules/organization";
import { OrganizerOpsDomainError } from "@/modules/organizer-ops";
import {
  ProEventChecklistSection,
  ProEventEditorWorkspace,
  ProEventModalitiesReadonly,
  ProEventPublicPreview,
  ProEventsListClient,
  ProHeaderNav,
  toProEventEditorData,
  toProEventListItem,
  toProEventPreviewData,
} from "@/components/pro";
import { resolveProSsrActor, toProOrgSummaries } from "@/components/pro/pro-ssr-actor";
import ProEventsPage, { loadProEventsSsrData } from "@/app/pro/eventos/page";
import ProEventsLoading from "@/app/pro/eventos/loading";
import ProEventsError from "@/app/pro/eventos/error";
import ProEventsNewPage, { loadProEventsNewSsrData } from "@/app/pro/eventos/nuevo/page";
import ProEventDetailPage, { loadProEventDetailSsrData } from "@/app/pro/eventos/[eventId]/page";
import ProEventDetailLoading from "@/app/pro/eventos/[eventId]/loading";
import ProEventDetailError from "@/app/pro/eventos/[eventId]/error";

const ORG_1 = "10000000-0000-4000-8000-000000000001";
const ORG_2 = "10000000-0000-4000-8000-000000000002";
const EVENT_1 = "40000000-0000-4000-8000-000000000001";
const USER_1 = "20000000-0000-4000-8000-000000000003";

const OWNER_ACTOR: ActorContext = {
  authenticated: true,
  userId: USER_1,
  platformRole: "ATHLETE",
  mfaVerified: false,
  lastAuthAtUtc: "2026-12-28T09:00:00Z",
  recentAuthValid: true,
  showProSwitcher: true,
  activeOrganizations: [
    {
      organizationId: ORG_1,
      slug: "club-senderos-del-lozoya",
      displayName: "Club Deportivo Senderos del Lozoya",
      orgRole: "ORG_OWNER",
    },
  ],
};

const ADMIN_ACTOR: ActorContext = {
  authenticated: true,
  userId: "20000000-0000-4000-8000-000000000008",
  platformRole: "ADMIN",
  mfaVerified: true,
  lastAuthAtUtc: "2026-12-28T09:00:00Z",
  recentAuthValid: true,
  showProSwitcher: false,
  activeOrganizations: [],
};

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
      {
        itemKey: "price_tiers_required",
        section: "tarifas",
        userMessageEs: "Asigna al menos una tarifa en EUR.",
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
  media: [
    {
      id: "70000000-0000-4000-8000-000000000001",
      sortOrder: 0,
      storagePath: "/brand/oak-mark.svg",
      mimeType: "image/webp",
      sizeBytes: 1024,
      widthPx: 800,
      heightPx: 450,
      exifStripped: true,
      isDecorative: false,
      altText: "Recorrido de montaña en Madrid",
      rightsOwner: "OAK",
      provenanceNote: "Sintético",
    },
  ],
  isDraftPreviewBanner: true,
  interactiveCtaDisabledInPreview: true,
};

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

beforeEach(() => {
  vi.clearAllMocks();
});

describe("Pro UI views, header and RSC guards", () => {
  it("ProHeaderNav handles logout success, error, network throw and offline", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response("{}", { status: 200 }));
    render(<ProHeaderNav currentPath="/pro/eventos" activeEventId={EVENT_1} />);
    fireEvent.click(screen.getByRole("button", { name: "Cerrar sesión" }));
    await waitFor(() => expect(mockPush).toHaveBeenCalledWith("/"));
    expect(fetchSpy).toHaveBeenCalledWith(
      "/api/v1/auth/logout",
      expect.objectContaining({ method: "POST", credentials: "same-origin" }),
    );

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ userMessageEs: "Fallo temporal" }), { status: 500 }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Cerrar sesión" }));
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Fallo temporal"));
    fireEvent.click(screen.getByRole("button", { name: "Cerrar aviso" }));
    expect(screen.queryByRole("status")).not.toBeInTheDocument();

    vi.spyOn(globalThis, "fetch").mockRejectedValueOnce(new Error("net"));
    fireEvent.click(screen.getByRole("button", { name: "Cerrar sesión" }));
    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent("Sin conexión con el servidor"),
    );

    const onLineSpy = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    fireEvent.click(screen.getByRole("button", { name: "Cerrar sesión" }));
    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent("Sin conexión para cerrar sesión"),
    );
    onLineSpy.mockRestore();
  });

  it("renders ProEventsListClient states, readonly modalities, checklist and preview", () => {
    const orgs = toProOrgSummaries([
      ...OWNER_ACTOR.activeOrganizations,
      { organizationId: ORG_2, slug: "org-2", displayName: "Org Dos", orgRole: "ORG_VIEWER" },
    ]);
    const item = toProEventListItem({
      id: EVENT_1,
      slug: "demo-1",
      title: "Trail Sierra Norte Demo",
      discipline: "trail",
      status: "DRAFT",
      municipality: "Alcalá de Henares",
      startsAtUtc: "2027-06-15T07:30:00Z",
      timezone: "Europe/Madrid",
      totalCapacityLimit: 120,
      totalReservedCount: 10,
      confirmedCount: 5,
    });

    const { rerender, container } = render(
      <ProEventsListClient
        organizations={orgs}
        activeOrganization={orgs[0]!}
        items={[item]}
        activeStatus={null}
        pagina={2}
        pageSize={12}
        totalItems={28}
        totalPages={3}
        hadInvalidParams={true}
      />,
    );
    expect(screen.getByRole("link", { name: "Crear nuevo borrador" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Anterior/ })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Siguiente/ })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/Organización activa/), { target: { value: ORG_2 } });
    expect(mockPush).toHaveBeenCalledWith(`/pro/eventos?org=${ORG_2}`);
    fireEvent.change(screen.getByLabelText(/Filtrar por estado/), { target: { value: "DRAFT" } });
    expect(mockPush).toHaveBeenCalledWith(`/pro/eventos?org=${ORG_1}&estado=DRAFT`);
    fireEvent.change(screen.getByLabelText(/Filtrar por estado/), { target: { value: "" } });
    expect(mockPush).toHaveBeenCalledWith(`/pro/eventos?org=${ORG_1}`);

    rerender(
      <ProEventsListClient
        organizations={[orgs[1]!]}
        activeOrganization={orgs[1]!}
        items={[]}
        activeStatus="PUBLISHED"
        pagina={1}
        pageSize={12}
        totalItems={0}
        totalPages={0}
      />,
    );
    expect(screen.queryByRole("link", { name: "Crear nuevo borrador" })).not.toBeInTheDocument();
    expect(screen.getByText("Acceso de solo lectura")).toBeInTheDocument();
    expect(screen.getByText("No hay eventos en este estado")).toBeInTheDocument();

    rerender(
      <ProEventsListClient
        organizations={[orgs[0]!]}
        activeOrganization={orgs[0]!}
        items={[]}
        activeStatus={null}
        pagina={1}
        pageSize={12}
        totalItems={0}
        totalPages={0}
      />,
    );
    expect(screen.getByText("Aún no hay eventos en esta organización")).toBeInTheDocument();

    rerender(
      <ProEventsListClient
        organizations={[orgs[1]!]}
        activeOrganization={orgs[1]!}
        items={[]}
        activeStatus={null}
        pagina={1}
        pageSize={12}
        totalItems={0}
        totalPages={0}
      />,
    );
    expect(
      screen.getByText(/Cuando el equipo propietario o gestor cree un borrador/),
    ).toBeInTheDocument();

    rerender(
      <ProEventsListClient
        organizations={[orgs[1]!]}
        activeOrganization={orgs[1]!}
        items={[item]}
        activeStatus="DRAFT"
        pagina={1}
        pageSize={12}
        totalItems={1}
        totalPages={1}
      />,
    );
    expect(screen.getByRole("link", { name: "Limpiar filtro de estado" })).toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: "Ver detalle" }).length).toBeGreaterThanOrEqual(1);

    rerender(<ProEventModalitiesReadonly modalities={SAMPLE_DETAIL.modalities} />);
    expect(screen.getByText("Edición de modalidades disponible en P5-003")).toBeInTheDocument();

    rerender(
      <ProEventChecklistSection
        eventId={EVENT_1}
        publishChecklist={SAMPLE_DETAIL.publishChecklist}
      />,
    );
    expect(
      screen.getByRole("heading", { level: 3, name: "Acciones de ciclo de vida" }),
    ).toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: "Revisar sección" })).toHaveLength(2);

    rerender(
      <ProEventChecklistSection
        eventId={EVENT_1}
        publishChecklist={{ isReadyToPublish: true, missingChecklistItems: [] }}
      />,
    );
    expect(screen.getByText("Todos los requisitos mínimos están completos")).toBeInTheDocument();

    rerender(
      <ProEventEditorWorkspace
        event={toProEventEditorData(SAMPLE_DETAIL)}
        activeView="modalidades"
        orgRole="ORG_OWNER"
        hadInvalidView={true}
      />,
    );
    expect(screen.getByText("Vista no reconocida")).toBeInTheDocument();
    expect(screen.getByText("Edición de modalidades disponible en P5-003")).toBeInTheDocument();

    rerender(
      <ProEventPublicPreview
        eventId={EVENT_1}
        preview={toProEventPreviewData(SAMPLE_PREVIEW)}
        hadInvalidView={true}
      />,
    );
    expect(screen.getByText(/Vista previa de borrador/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Inscripción no disponible" })).toBeDisabled();
    expect(container.textContent).not.toContain("NOTA-PRIVADA-SECRETA-XYZ");
    expect(container.textContent).not.toContain("COMERCIAL-SECRETO-XYZ");
    expect(container.textContent).not.toContain("privateOps");
    expect(container.textContent).not.toContain("publishChecklist");
    expect(container.textContent).not.toContain(ORG_1);
  });

  it("covers resolveProSsrActor and loading/error boundaries", async () => {
    mockHeaders.mockResolvedValue(new Headers());
    mockCookies.mockResolvedValue({ getAll: () => [] });
    expect((await resolveProSsrActor()).authenticated).toBe(false);

    mockHeaders.mockResolvedValue(
      new Headers({
        cookie: "sb-test=abc",
        host: "localhost:3000",
        "x-forwarded-proto": "https",
        "x-correlation-id": "a0000000-0000-4000-8000-000000000001",
      }),
    );
    mockGetActorContextFromRequest.mockResolvedValue(OWNER_ACTOR);
    expect((await resolveProSsrActor()).authenticated).toBe(true);

    mockGetActorContextFromRequest.mockRejectedValueOnce(new Error("boom"));
    expect((await resolveProSsrActor()).authenticated).toBe(false);

    render(<ProEventsLoading />);
    render(<ProEventsError error={new Error("boom")} reset={vi.fn()} />);
    render(<ProEventDetailLoading />);
    render(<ProEventDetailError error={new Error("boom")} reset={vi.fn()} />);
    expect(screen.getByText("No hemos podido mostrar tus eventos")).toBeInTheDocument();
    expect(screen.getByText("No hemos podido mostrar este evento")).toBeInTheDocument();
  });

  it("enforces RSC auth/RBAC guards across /pro/eventos, /nuevo and /[eventId]", async () => {
    mockHeaders.mockResolvedValue(new Headers());
    mockCookies.mockResolvedValue({ getAll: () => [] });
    await expect(ProEventsPage({})).rejects.toThrow(
      "NEXT_REDIRECT:/entrar?returnTo=%2Fpro%2Feventos",
    );
    await expect(ProEventsNewPage({})).rejects.toThrow(
      "NEXT_REDIRECT:/entrar?returnTo=%2Fpro%2Feventos%2Fnuevo",
    );
    await expect(
      ProEventDetailPage({ params: Promise.resolve({ eventId: EVENT_1 }) }),
    ).rejects.toThrow(`NEXT_REDIRECT:/entrar?returnTo=%2Fpro%2Feventos%2F${EVENT_1}`);

    mockHeaders.mockResolvedValue(new Headers({ cookie: "sb-test=admin", host: "localhost:3000" }));
    mockGetActorContextFromRequest.mockResolvedValue(ADMIN_ACTOR);
    render(await ProEventsPage({}));
    expect(screen.getByText("Acceso restringido al espacio de organizadores")).toBeInTheDocument();
    cleanup();
    render(await ProEventsNewPage({}));
    expect(screen.getByText("Acceso restringido")).toBeInTheDocument();
    cleanup();
    render(await ProEventDetailPage({ params: Promise.resolve({ eventId: EVENT_1 }) }));
    expect(
      screen.getByRole("heading", { level: 1, name: "Acceso restringido" }),
    ).toBeInTheDocument();
    cleanup();

    mockListActiveOrganizations.mockResolvedValue([]);
    expect(
      await loadProEventsSsrData(OWNER_ACTOR, { orgId: null, estado: null, pagina: 1 }),
    ).toEqual({ status: "forbidden", reason: "no_membership" });
    expect(await loadProEventsNewSsrData(OWNER_ACTOR, null)).toEqual({
      status: "forbidden",
      reason: "no_membership",
    });
    expect(await loadProEventDetailSsrData(OWNER_ACTOR, EVENT_1, "edicion")).toEqual({
      status: "forbidden",
    });

    mockListActiveOrganizations.mockResolvedValue([
      { organizationId: ORG_2, slug: "org-2", displayName: "Org 2", orgRole: "ORG_VIEWER" },
    ]);
    expect(await loadProEventsNewSsrData(OWNER_ACTOR, null)).toEqual({
      status: "forbidden",
      reason: "viewer_only",
    });

    mockListActiveOrganizations.mockResolvedValue(OWNER_ACTOR.activeOrganizations);
    expect(
      await loadProEventsSsrData(OWNER_ACTOR, { orgId: ORG_2, estado: null, pagina: 1 }),
    ).toEqual({ status: "forbidden", reason: "org_access" });
    expect(await loadProEventsNewSsrData(OWNER_ACTOR, ORG_2)).toEqual({
      status: "forbidden",
      reason: "org_access",
    });

    mockGetOrganizerEventPublicPreview.mockResolvedValue(SAMPLE_PREVIEW);
    const previewRes = await loadProEventDetailSsrData(OWNER_ACTOR, EVENT_1, "vista-previa");
    expect(previewRes.status).toBe("preview");
    expect(mockGetOrganizerEventPublicPreview).toHaveBeenCalledWith(
      EVENT_1,
      expect.objectContaining({ enforceRateLimit: false }),
    );
    expect(mockGetOrganizerEventDetail).not.toHaveBeenCalled();

    expect(await loadProEventDetailSsrData(OWNER_ACTOR, "not-a-uuid", "edicion")).toEqual({
      status: "not_found",
    });
    mockGetOrganizerEventDetail.mockRejectedValueOnce(
      new OrganizerOpsDomainError({
        code: "NOT_FOUND",
        httpStatus: 404,
        messageKey: "k",
        userMessageEs: "no encontrado",
      }),
    );
    expect(await loadProEventDetailSsrData(OWNER_ACTOR, EVENT_1, "edicion")).toEqual({
      status: "not_found",
    });
    mockGetOrganizerEventDetail.mockRejectedValueOnce(
      new OrganizationDomainError({
        code: "FORBIDDEN",
        httpStatus: 403,
        messageKey: "k",
        userMessageEs: "prohibido",
      }),
    );
    expect(await loadProEventDetailSsrData(OWNER_ACTOR, EVENT_1, "edicion")).toEqual({
      status: "forbidden",
    });
    mockGetOrganizerEventDetail.mockRejectedValueOnce(new Error("db down"));
    expect(await loadProEventDetailSsrData(OWNER_ACTOR, EVENT_1, "edicion")).toEqual({
      status: "error",
    });

    mockListOrganizationEvents.mockResolvedValueOnce({
      items: [],
      pagina: 1,
      pageSize: 12,
      totalItems: 0,
      totalPages: 0,
    });
    expect(
      (await loadProEventsSsrData(OWNER_ACTOR, { orgId: ORG_1, estado: "DRAFT", pagina: 1 }))
        .status,
    ).toBe("ready");
    mockGetOrganizerEventDetail.mockResolvedValueOnce(SAMPLE_DETAIL);
    expect((await loadProEventDetailSsrData(OWNER_ACTOR, EVENT_1, "edicion")).status).toBe(
      "editor",
    );

    mockGetActorContextFromRequest.mockResolvedValue(OWNER_ACTOR);
    mockListActiveOrganizations.mockResolvedValue(OWNER_ACTOR.activeOrganizations);
    mockListOrganizationEvents.mockResolvedValueOnce({
      items: [],
      pagina: 1,
      pageSize: 12,
      totalItems: 0,
      totalPages: 0,
    });
    render(await ProEventsPage({}));
    expect(
      screen.getByRole("heading", { level: 1, name: "Eventos de la organización" }),
    ).toBeInTheDocument();
    cleanup();
    render(await ProEventsNewPage({ searchParams: Promise.resolve({ org: ORG_1 }) }));
    expect(
      screen.getByRole("heading", { level: 1, name: "Crear borrador de evento" }),
    ).toBeInTheDocument();
    cleanup();
    mockGetOrganizerEventPublicPreview.mockResolvedValueOnce(SAMPLE_PREVIEW);
    render(
      await ProEventDetailPage({
        params: Promise.resolve({ eventId: EVENT_1 }),
        searchParams: Promise.resolve({ vista: "vista-previa" }),
      }),
    );
    expect(
      screen.getByRole("heading", { level: 1, name: "Trail Sierra Norte Demo" }),
    ).toBeInTheDocument();
    cleanup();

    // Non-draft preview with filled policies, email & no media (SVG fallback)
    render(
      <ProEventPublicPreview
        eventId={EVENT_1}
        preview={toProEventPreviewData({
          ...SAMPLE_PREVIEW,
          status: "PUBLISHED",
          isDraftPreviewBanner: false,
          regulationSummary: "Reglamento completo.",
          cancellationPolicySummary: "Cancelación clara.",
          publicContactEmail: "info@oak-demo.invalid",
          media: [],
          modalities: [
            {
              ...SAMPLE_DETAIL.modalities[0]!,
              activePriceTier: null,
              priceTiers: [
                {
                  ...SAMPLE_DETAIL.modalities[0]!.priceTiers[0]!,
                  isCurrentlyActive: false,
                },
              ],
            },
          ],
        })}
      />,
    );
    expect(screen.getByText("Vista previa pública del evento")).toBeInTheDocument();
    expect(screen.getByText("Reglamento completo.")).toBeInTheDocument();
    cleanup();

    // Editor workspace views: edicion + publicacion + viewer
    render(
      <ProEventEditorWorkspace
        event={toProEventEditorData(SAMPLE_DETAIL)}
        activeView="edicion"
        orgRole="ORG_VIEWER"
      />,
    );
    expect(screen.getByText("Modo solo lectura (permisos)")).toBeInTheDocument();
    cleanup();
    render(
      <ProEventEditorWorkspace
        event={toProEventEditorData(SAMPLE_DETAIL)}
        activeView="publicacion"
        orgRole="ORG_OWNER"
      />,
    );
    expect(screen.getByRole("button", { name: "Publicar evento" })).toBeDisabled();
    cleanup();

    // Inactive tier in readonly modalities
    render(
      <ProEventModalitiesReadonly
        modalities={[
          {
            ...SAMPLE_DETAIL.modalities[0]!,
            priceTiers: [
              { ...SAMPLE_DETAIL.modalities[0]!.priceTiers[0]!, isCurrentlyActive: false },
            ],
          },
        ]}
      />,
    );
    expect(screen.getByText("Fuera de plazo")).toBeInTheDocument();
    cleanup();

    // RSC forbidden, error and notFound rendering branches
    mockListActiveOrganizations.mockResolvedValueOnce([]);
    render(await ProEventsPage({}));
    expect(screen.getByText("No tienes acceso a esta organización")).toBeInTheDocument();
    cleanup();

    mockListActiveOrganizations.mockRejectedValueOnce(new Error("boom"));
    render(await ProEventsPage({}));
    expect(screen.getByText("No hemos podido cargar tus eventos")).toBeInTheDocument();
    cleanup();

    mockListActiveOrganizations.mockResolvedValueOnce([]);
    render(await ProEventsNewPage({}));
    expect(screen.getByText("No tienes permiso para crear eventos")).toBeInTheDocument();
    cleanup();
    mockListActiveOrganizations.mockResolvedValueOnce(OWNER_ACTOR.activeOrganizations);
    render(await ProEventsNewPage({ searchParams: Promise.resolve({ org: ORG_2 }) }));
    expect(
      screen.getByText("No dispones de permisos de creación en la organización seleccionada."),
    ).toBeInTheDocument();
    cleanup();
    mockListActiveOrganizations.mockResolvedValueOnce(OWNER_ACTOR.activeOrganizations);
    render(await ProEventsPage({ searchParams: Promise.resolve({ org: ORG_2 }) }));
    expect(
      screen.getByText("La organización solicitada no pertenece a tus membresías activas."),
    ).toBeInTheDocument();
    cleanup();

    mockListActiveOrganizations.mockResolvedValueOnce([
      { organizationId: ORG_2, slug: "org-2", displayName: "Org 2", orgRole: "ORG_VIEWER" },
    ]);
    render(await ProEventsNewPage({}));
    expect(screen.getByText("No tienes permiso para crear eventos")).toBeInTheDocument();
    cleanup();

    mockListActiveOrganizations.mockRejectedValueOnce(new Error("boom"));
    render(await ProEventsNewPage({}));
    expect(screen.getByText("No hemos podido preparar el formulario")).toBeInTheDocument();
    cleanup();

    mockListActiveOrganizations.mockResolvedValueOnce(OWNER_ACTOR.activeOrganizations);
    mockGetOrganizerEventDetail.mockRejectedValueOnce(
      new OrganizerOpsDomainError({
        code: "NOT_FOUND",
        httpStatus: 404,
        messageKey: "k",
        userMessageEs: "missing",
      }),
    );
    await expect(
      ProEventDetailPage({ params: Promise.resolve({ eventId: EVENT_1 }) }),
    ).rejects.toThrow("NEXT_NOT_FOUND");

    mockListActiveOrganizations.mockResolvedValueOnce([]);
    render(await ProEventDetailPage({ params: Promise.resolve({ eventId: EVENT_1 }) }));
    expect(screen.getByText("No tienes permiso para ver este evento")).toBeInTheDocument();
    cleanup();

    mockListActiveOrganizations.mockRejectedValueOnce(new Error("boom"));
    render(await ProEventDetailPage({ params: Promise.resolve({ eventId: EVENT_1 }) }));
    expect(screen.getByText("No hemos podido cargar este evento")).toBeInTheDocument();
    cleanup();

    mockListActiveOrganizations.mockResolvedValueOnce(OWNER_ACTOR.activeOrganizations);
    mockGetOrganizerEventDetail.mockResolvedValueOnce(SAMPLE_DETAIL);
    render(
      await ProEventDetailPage({
        params: Promise.resolve({ eventId: EVENT_1 }),
        searchParams: Promise.resolve({ vista: "edicion" }),
      }),
    );
    expect(screen.getByLabelText(/Título del evento/)).toHaveValue("Trail Sierra Norte Demo");
    cleanup();

    // OrganizationDomainError 403 branches in loaders
    const org403 = new OrganizationDomainError({
      code: "FORBIDDEN",
      httpStatus: 403,
      messageKey: "k",
      userMessageEs: "nope",
    });
    mockListActiveOrganizations.mockRejectedValueOnce(org403);
    expect(
      await loadProEventsSsrData(OWNER_ACTOR, { orgId: null, estado: null, pagina: 1 }),
    ).toEqual({ status: "forbidden", reason: "no_membership" });
    mockListActiveOrganizations.mockRejectedValueOnce(org403);
    expect(await loadProEventsNewSsrData(OWNER_ACTOR, null)).toEqual({
      status: "forbidden",
      reason: "no_membership",
    });
    mockListActiveOrganizations.mockRejectedValueOnce(org403);
    expect(await loadProEventDetailSsrData(OWNER_ACTOR, EVENT_1, "edicion")).toEqual({
      status: "forbidden",
    });
    mockListActiveOrganizations.mockResolvedValueOnce(OWNER_ACTOR.activeOrganizations);
    mockListOrganizationEvents.mockRejectedValueOnce(org403);
    expect(
      await loadProEventsSsrData(OWNER_ACTOR, { orgId: ORG_1, estado: null, pagina: 1 }),
    ).toEqual({ status: "forbidden", reason: "org_access" });
    mockListActiveOrganizations.mockResolvedValueOnce(OWNER_ACTOR.activeOrganizations);
    mockListOrganizationEvents.mockRejectedValueOnce(new Error("boom"));
    expect(
      await loadProEventsSsrData(OWNER_ACTOR, { orgId: ORG_1, estado: null, pagina: 1 }),
    ).toEqual({ status: "error" });
  });

  it("supports ?siguiente= allowlist on ProEventsListClient and quick ops links on ProEventEditorWorkspace", () => {
    const orgs = toProOrgSummaries(OWNER_ACTOR.activeOrganizations);
    const item = toProEventListItem({
      id: EVENT_1,
      slug: "demo-1",
      title: "Trail Sierra Norte Demo",
      discipline: "trail",
      status: "PUBLISHED",
      municipality: "Alcalá de Henares",
      startsAtUtc: "2027-06-15T07:30:00Z",
      timezone: "Europe/Madrid",
      totalCapacityLimit: 120,
      totalReservedCount: 10,
      confirmedCount: 5,
    });

    const { rerender } = render(
      <ProEventsListClient
        organizations={orgs}
        activeOrganization={orgs[0]!}
        items={[item]}
        activeStatus={null}
        pagina={1}
        pageSize={12}
        totalItems={1}
        totalPages={1}
        siguiente="participantes"
      />,
    );
    expect(screen.getByText("Selecciona un evento para abrir Participantes")).toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: "Abrir Participantes" })[0]).toHaveAttribute(
      "href",
      `/pro/eventos/${EVENT_1}/participantes`,
    );
    expect(screen.getByRole("link", { name: "Quitar acceso directo" })).toHaveAttribute(
      "href",
      `/pro/eventos?org=${ORG_1}`,
    );

    rerender(
      <ProEventEditorWorkspace
        event={toProEventEditorData(SAMPLE_DETAIL)}
        activeView="edicion"
        orgRole="ORG_OWNER"
      />,
    );
    expect(screen.getByRole("link", { name: "Participantes" })).toHaveAttribute(
      "href",
      `/pro/eventos/${EVENT_1}/participantes`,
    );
    expect(screen.getByRole("link", { name: "Analítica" })).toHaveAttribute(
      "href",
      `/pro/eventos/${EVENT_1}/analitica`,
    );
    expect(screen.getByRole("link", { name: "Comunicaciones" })).toHaveAttribute(
      "href",
      `/pro/eventos/${EVENT_1}/comunicaciones`,
    );
  });
});
