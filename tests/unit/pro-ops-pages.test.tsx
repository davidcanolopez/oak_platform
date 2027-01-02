import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ActorContext } from "@/modules/identity";
import type { OrganizerEventPrivateDetail } from "@/shared/contracts/organizer-ops";

const mockRedirect = vi.fn((url: string) => {
  throw new Error(`NEXT_REDIRECT:${url}`);
});
const mockNotFound = vi.fn(() => {
  throw new Error("NEXT_NOT_FOUND");
});

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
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
const mockGetOrganizerWorkspaceSummary = vi.fn();
const mockGetOrganizerEventDetail = vi.fn();
const mockListEventParticipants = vi.fn();
const mockGetEventAnalytics = vi.fn();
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
    createPgOrganizerParticipantsRepository: () => ({}),
    createPgOrganizerAnalyticsRepository: () => ({}),
    getDefaultOrganizerEventsRateLimiter: () => ({}),
    getOrganizerWorkspaceSummary: (...args: unknown[]) => mockGetOrganizerWorkspaceSummary(...args),
    getOrganizerEventDetail: (...args: unknown[]) => mockGetOrganizerEventDetail(...args),
    listEventParticipants: (...args: unknown[]) => mockListEventParticipants(...args),
    getEventAnalytics: (...args: unknown[]) => mockGetEventAnalytics(...args),
  };
});

import { OrganizationDomainError } from "@/modules/organization";
import {
  analyticsEventHasNoCapacityError,
  eventNotFoundError,
  eventOrganizationInactiveError,
  TEST_MODE_NOTICE_ES,
} from "@/modules/organizer-ops";
import ProDashboardPage, { loadProDashboardSsrData } from "@/app/pro/page";
import ProDashboardLoading from "@/app/pro/loading";
import ProDashboardError from "@/app/pro/error";
import ProParticipantsPage, {
  loadProParticipantsSsrData,
} from "@/app/pro/eventos/[eventId]/participantes/page";
import ProParticipantsLoading from "@/app/pro/eventos/[eventId]/participantes/loading";
import ProParticipantsError from "@/app/pro/eventos/[eventId]/participantes/error";
import ProAnalyticsPage, {
  loadProAnalyticsSsrData,
} from "@/app/pro/eventos/[eventId]/analitica/page";
import ProAnalyticsLoading from "@/app/pro/eventos/[eventId]/analitica/loading";
import ProAnalyticsError from "@/app/pro/eventos/[eventId]/analitica/error";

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
      slug: "club-lozoya",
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

function makeDetail(modalityCount: number): OrganizerEventPrivateDetail {
  return {
    id: EVENT_1,
    organizationId: ORG_1,
    slug: "trail-demo",
    title: "Trail Puentes Viejas",
    discipline: "trail",
    status: "PUBLISHED",
    region: "Comunidad de Madrid",
    municipality: "Buitrago del Lozoya",
    locationName: "Plaza de la Constitución",
    startsAtUtc: "2027-06-15T07:30:00Z",
    registrationClosesAtUtc: "2027-06-10T21:59:00Z",
    timezone: "Europe/Madrid",
    regulationSummary: "Reglamento.",
    cancellationPolicySummary: "Cancelación.",
    publicContactEmail: "info@oak-demo.invalid",
    modalities: Array.from({ length: modalityCount }, (_, idx) => ({
      id: `50000000-0000-4000-8000-${String(idx + 1).padStart(12, "0")}`,
      name: `Modalidad ${String(idx + 1)}`,
      distanceMeters: 10000 + idx * 1000,
      elevationGainMeters: 300,
      level: "MEDIO" as const,
      timeLimitMinutes: 180,
      capacityLimit: 50,
      reservedCount: 2,
      remainingSpots: 48,
      availabilityState: "AVAILABLE" as const,
      activePriceTier: null,
      priceTiers: [],
    })),
    media: [],
    privateOps: {
      eventId: EVENT_1,
      organizationId: ORG_1,
      internalNotes: null,
      privateOpsContactEmail: null,
      privateOpsPhone: null,
      commercialNotes: null,
      updatedAtUtc: "2026-12-28T09:00:00Z",
    },
    publishChecklist: { isReadyToPublish: true, missingChecklistItems: [] },
  };
}

const SAMPLE_SUMMARY = {
  organizationId: ORG_1,
  displayName: "Club Deportivo Senderos del Lozoya",
  totalEventsCount: 6,
  publishedEventsCount: 3,
  draftEventsCount: 1,
  confirmedRegistrationsCount: 2,
  grossTestRevenueCents: 5200,
  refundedTestRevenueCents: 2650,
  currency: "EUR" as const,
  testModeNoticeEs: TEST_MODE_NOTICE_ES,
};

const SAMPLE_ANALYTICS = {
  eventId: EVENT_1,
  confirmedCount: 1,
  pendingPaymentCount: 1,
  cancelledCount: 0,
  refundedCount: 0,
  capacityLimit: 100,
  reservedCount: 2,
  occupancyPercentage: 2,
  grossTestRevenueCents: 2350,
  refundedTestRevenueCents: 0,
  currency: "EUR" as const,
  testModeNoticeEs: TEST_MODE_NOTICE_ES,
};

const ORG_403 = new OrganizationDomainError({
  code: "FORBIDDEN",
  httpStatus: 403,
  messageKey: "k",
  userMessageEs: "Sin acceso",
});

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("P5-010 RSC pages, auth guards, SSR call budgets and sequential PGlite loading", () => {
  it("renders loading and CONFLICTO-2 error boundaries (zero role=alert)", () => {
    render(<ProDashboardLoading />);
    render(<ProDashboardError error={new Error("boom")} reset={vi.fn()} />);
    render(<ProParticipantsLoading />);
    render(<ProParticipantsError error={new Error("boom")} reset={vi.fn()} />);
    render(<ProAnalyticsLoading />);
    render(<ProAnalyticsError error={new Error("boom")} reset={vi.fn()} />);

    expect(screen.getByText("No hemos podido mostrar el resumen")).toBeInTheDocument();
    expect(screen.getByText("No hemos podido mostrar los participantes")).toBeInTheDocument();
    expect(screen.getByText("No hemos podido mostrar la analítica")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("enforces anonymous redirects and ADMIN 403 across /pro, /participantes and /analitica", async () => {
    mockHeaders.mockResolvedValue(new Headers());
    mockCookies.mockResolvedValue({ getAll: () => [] });

    await expect(ProDashboardPage({})).rejects.toThrow("NEXT_REDIRECT:/entrar?returnTo=%2Fpro");
    await expect(
      ProParticipantsPage({ params: Promise.resolve({ eventId: EVENT_1 }) }),
    ).rejects.toThrow(
      `NEXT_REDIRECT:/entrar?returnTo=%2Fpro%2Feventos%2F${EVENT_1}%2Fparticipantes`,
    );
    await expect(
      ProAnalyticsPage({ params: Promise.resolve({ eventId: EVENT_1 }) }),
    ).rejects.toThrow(`NEXT_REDIRECT:/entrar?returnTo=%2Fpro%2Feventos%2F${EVENT_1}%2Fanalitica`);

    mockHeaders.mockResolvedValue(new Headers({ cookie: "sb-test=admin", host: "localhost:3000" }));
    mockGetActorContextFromRequest.mockResolvedValue(ADMIN_ACTOR);

    render(await ProDashboardPage({}));
    expect(screen.getByText("Error 403 · Acceso restringido")).toBeInTheDocument();
    cleanup();
    render(await ProParticipantsPage({ params: Promise.resolve({ eventId: EVENT_1 }) }));
    expect(screen.getByText("Error 403 · Acceso restringido")).toBeInTheDocument();
    cleanup();
    render(await ProAnalyticsPage({ params: Promise.resolve({ eventId: EVENT_1 }) }));
    expect(screen.getByText("Error 403 · Acceso restringido")).toBeInTheDocument();
    cleanup();

    render(await ProParticipantsPage({ params: Promise.resolve({ eventId: "invalid" }) }));
    expect(screen.getByText("Error 403 · Acceso restringido")).toBeInTheDocument();
    cleanup();
    render(await ProAnalyticsPage({ params: Promise.resolve({ eventId: "invalid" }) }));
    expect(screen.getByText("Error 403 · Acceso restringido")).toBeInTheDocument();
  });

  it("enforces /pro 2-call SSR budget, {} query, forbidden and error branches", async () => {
    mockListActiveOrganizations.mockResolvedValueOnce(OWNER_ACTOR.activeOrganizations);
    mockGetOrganizerWorkspaceSummary.mockResolvedValueOnce(SAMPLE_SUMMARY);

    const ready = await loadProDashboardSsrData(OWNER_ACTOR, ORG_1);
    expect(ready.status).toBe("ready");
    expect(mockListActiveOrganizations).toHaveBeenCalledTimes(1);
    expect(mockGetOrganizerWorkspaceSummary).toHaveBeenCalledTimes(1);
    expect(mockGetOrganizerWorkspaceSummary).toHaveBeenCalledWith(
      ORG_1,
      {},
      expect.objectContaining({ enforceRateLimit: false }),
    );

    mockListActiveOrganizations.mockRejectedValueOnce(ORG_403);
    expect(await loadProDashboardSsrData(OWNER_ACTOR, null)).toEqual({
      status: "forbidden",
      reason: "no_membership",
    });

    mockListActiveOrganizations.mockRejectedValueOnce(new Error("db down"));
    expect(await loadProDashboardSsrData(OWNER_ACTOR, null)).toEqual({ status: "error" });

    mockListActiveOrganizations.mockResolvedValueOnce([]);
    expect(await loadProDashboardSsrData(OWNER_ACTOR, null)).toEqual({
      status: "forbidden",
      reason: "no_membership",
    });

    mockListActiveOrganizations.mockResolvedValueOnce(OWNER_ACTOR.activeOrganizations);
    expect(await loadProDashboardSsrData(OWNER_ACTOR, ORG_2)).toEqual({
      status: "forbidden",
      reason: "org_access",
    });

    mockListActiveOrganizations.mockResolvedValueOnce(OWNER_ACTOR.activeOrganizations);
    mockGetOrganizerWorkspaceSummary.mockRejectedValueOnce(eventOrganizationInactiveError());
    expect(await loadProDashboardSsrData(OWNER_ACTOR, ORG_1)).toEqual({
      status: "forbidden",
      reason: "org_access",
    });

    mockListActiveOrganizations.mockResolvedValueOnce(OWNER_ACTOR.activeOrganizations);
    mockGetOrganizerWorkspaceSummary.mockRejectedValueOnce(new Error("boom"));
    expect(await loadProDashboardSsrData(OWNER_ACTOR, ORG_1)).toEqual({ status: "error" });

    mockHeaders.mockResolvedValue(new Headers({ cookie: "sb-test=ok", host: "localhost:3000" }));
    mockGetActorContextFromRequest.mockResolvedValue(OWNER_ACTOR);
    mockListActiveOrganizations.mockResolvedValueOnce(OWNER_ACTOR.activeOrganizations);
    mockGetOrganizerWorkspaceSummary.mockResolvedValueOnce(SAMPLE_SUMMARY);
    render(await ProDashboardPage({}));
    expect(
      screen.getByRole("heading", { level: 1, name: "Resumen de organización" }),
    ).toBeInTheDocument();
    expect(screen.getByText(TEST_MODE_NOTICE_ES)).toBeInTheDocument();
    cleanup();

    mockListActiveOrganizations.mockResolvedValueOnce(OWNER_ACTOR.activeOrganizations);
    render(await ProDashboardPage({ searchParams: Promise.resolve({ org: ORG_2 }) }));
    expect(screen.getByText("No tienes acceso a esta organización")).toBeInTheDocument();
    cleanup();

    mockListActiveOrganizations.mockResolvedValueOnce([]);
    render(await ProDashboardPage({}));
    expect(
      screen.getByText(/Tu cuenta no dispone actualmente de una membresía activa/),
    ).toBeInTheDocument();
    cleanup();

    mockListActiveOrganizations.mockRejectedValueOnce(new Error("boom"));
    render(await ProDashboardPage({}));
    expect(screen.getByText("No hemos podido cargar el resumen")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("enforces /participantes 3-call SSR budget, BR-01 sanitization, 403/404 and foreign modalityId", async () => {
    expect(
      await loadProParticipantsSsrData(OWNER_ACTOR, "not-a-uuid", {
        modalidadId: null,
        estado: null,
        pagina: 1,
        pageSize: 25,
      }),
    ).toEqual({ status: "not_found" });

    mockListActiveOrganizations.mockResolvedValueOnce(OWNER_ACTOR.activeOrganizations);
    mockGetOrganizerEventDetail.mockResolvedValueOnce(makeDetail(1));
    mockListEventParticipants.mockResolvedValueOnce({
      items: [
        {
          registrationId: "70000000-0000-4000-8000-000000000009",
          registrationCode: "OAK-ANON",
          status: "CONFIRMED",
          eventModalityId: "50000000-0000-4000-8000-000000000001",
          modalityName: "Modalidad 1",
          totalCents: 2000,
          currency: "EUR",
          confirmedAtUtc: "2026-12-20T10:00:00Z",
          fullName: "Nombre Filtrado Indebido",
          email: "leak@oak-demo.invalid",
          phone: "600999888",
          emergencyContact: "Leak",
          clubOrTeam: "Leak Club",
          documentType: null,
          documentNumber: null,
          anonymizedAtUtc: "2026-12-25T10:00:00Z",
        },
      ],
      pagina: 1,
      pageSize: 25,
      totalItems: 1,
      totalPages: 1,
    });

    const loaded = await loadProParticipantsSsrData(OWNER_ACTOR, EVENT_1, {
      modalidadId: "50000000-0000-4000-8000-000000000099",
      estado: "CONFIRMED",
      pagina: 1,
      pageSize: 25,
    });
    expect(mockListActiveOrganizations).toHaveBeenCalledTimes(1);
    expect(mockGetOrganizerEventDetail).toHaveBeenCalledTimes(1);
    expect(mockListEventParticipants).toHaveBeenCalledTimes(1);
    expect(loaded.status).toBe("ready");
    if (loaded.status === "ready") {
      expect(loaded.hasForeignModalityFilter).toBe(true);
      expect(loaded.participants[0]?.fullName).toBe("Participante Anonimizado");
      expect(loaded.participants[0]?.phone).toBeNull();
    }
    expect(mockListEventParticipants).toHaveBeenCalledWith(
      EVENT_1,
      {
        modalidadId: "50000000-0000-4000-8000-000000000099",
        estado: "CONFIRMED",
        pagina: 1,
        pageSize: 25,
      },
      expect.objectContaining({ enforceRateLimit: false }),
    );

    // Auth / error branches
    mockListActiveOrganizations.mockRejectedValueOnce(ORG_403);
    expect(
      await loadProParticipantsSsrData(OWNER_ACTOR, EVENT_1, {
        modalidadId: null,
        estado: null,
        pagina: 1,
        pageSize: 25,
      }),
    ).toEqual({ status: "forbidden" });
    mockListActiveOrganizations.mockRejectedValueOnce(new Error("boom"));
    expect(
      await loadProParticipantsSsrData(OWNER_ACTOR, EVENT_1, {
        modalidadId: null,
        estado: null,
        pagina: 1,
        pageSize: 25,
      }),
    ).toEqual({ status: "error" });
    mockListActiveOrganizations.mockResolvedValueOnce([]);
    expect(
      await loadProParticipantsSsrData(OWNER_ACTOR, EVENT_1, {
        modalidadId: null,
        estado: null,
        pagina: 1,
        pageSize: 25,
      }),
    ).toEqual({ status: "forbidden" });
    mockListActiveOrganizations.mockResolvedValueOnce(OWNER_ACTOR.activeOrganizations);
    mockGetOrganizerEventDetail.mockResolvedValueOnce({ ...makeDetail(1), organizationId: ORG_2 });
    expect(
      await loadProParticipantsSsrData(OWNER_ACTOR, EVENT_1, {
        modalidadId: null,
        estado: null,
        pagina: 1,
        pageSize: 25,
      }),
    ).toEqual({ status: "forbidden" });
    mockListActiveOrganizations.mockResolvedValueOnce(OWNER_ACTOR.activeOrganizations);
    mockGetOrganizerEventDetail.mockRejectedValueOnce(eventNotFoundError());
    expect(
      await loadProParticipantsSsrData(OWNER_ACTOR, EVENT_1, {
        modalidadId: null,
        estado: null,
        pagina: 1,
        pageSize: 25,
      }),
    ).toEqual({ status: "not_found" });
    mockListActiveOrganizations.mockResolvedValueOnce(OWNER_ACTOR.activeOrganizations);
    mockGetOrganizerEventDetail.mockRejectedValueOnce(ORG_403);
    expect(
      await loadProParticipantsSsrData(OWNER_ACTOR, EVENT_1, {
        modalidadId: null,
        estado: null,
        pagina: 1,
        pageSize: 25,
      }),
    ).toEqual({ status: "forbidden" });
    mockListActiveOrganizations.mockResolvedValueOnce(OWNER_ACTOR.activeOrganizations);
    mockGetOrganizerEventDetail.mockRejectedValueOnce(new Error("boom"));
    expect(
      await loadProParticipantsSsrData(OWNER_ACTOR, EVENT_1, {
        modalidadId: null,
        estado: null,
        pagina: 1,
        pageSize: 25,
      }),
    ).toEqual({ status: "error" });

    // Page renders
    mockHeaders.mockResolvedValue(new Headers({ cookie: "sb-test=ok", host: "localhost:3000" }));
    mockGetActorContextFromRequest.mockResolvedValue(OWNER_ACTOR);
    await expect(
      ProParticipantsPage({ params: Promise.resolve({ eventId: "bad" }) }),
    ).rejects.toThrow("NEXT_NOT_FOUND");
    mockListActiveOrganizations.mockResolvedValueOnce([]);
    render(await ProParticipantsPage({ params: Promise.resolve({ eventId: EVENT_1 }) }));
    expect(screen.getByText("No tienes permiso para ver los participantes")).toBeInTheDocument();
    cleanup();
    mockListActiveOrganizations.mockRejectedValueOnce(new Error("boom"));
    render(await ProParticipantsPage({ params: Promise.resolve({ eventId: EVENT_1 }) }));
    expect(screen.getByText("No hemos podido cargar los participantes")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    cleanup();
    mockListActiveOrganizations.mockResolvedValueOnce(OWNER_ACTOR.activeOrganizations);
    mockGetOrganizerEventDetail.mockResolvedValueOnce(makeDetail(1));
    mockListEventParticipants.mockResolvedValueOnce({
      items: [],
      pagina: 1,
      pageSize: 25,
      totalItems: 0,
      totalPages: 0,
    });
    render(await ProParticipantsPage({ params: Promise.resolve({ eventId: EVENT_1 }) }));
    expect(
      screen.getByRole("heading", { level: 1, name: "Participantes del evento" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("enforces /analitica 15-call sequential SSR budget (no Promise.all), 422 no-capacity and 404 foreign modality", async () => {
    expect(await loadProAnalyticsSsrData(OWNER_ACTOR, "bad", null)).toEqual({
      status: "not_found",
    });

    // Unfiltered with 14 modalities -> max concurrency MUST be 1, total calls = 1 + 1 + 1 + 12 = 15
    let activeCalls = 0;
    let maxConcurrency = 0;
    mockListActiveOrganizations.mockResolvedValueOnce(OWNER_ACTOR.activeOrganizations);
    mockGetOrganizerEventDetail.mockResolvedValueOnce(makeDetail(14));
    mockGetEventAnalytics.mockImplementation(
      async (_eventId: string, query: { modalidadId?: string }) => {
        activeCalls += 1;
        maxConcurrency = Math.max(maxConcurrency, activeCalls);
        await Promise.resolve();
        activeCalls -= 1;
        if (query.modalidadId?.endsWith("000000000002")) {
          throw analyticsEventHasNoCapacityError();
        }
        return SAMPLE_ANALYTICS;
      },
    );

    const truncated = await loadProAnalyticsSsrData(OWNER_ACTOR, EVENT_1, null);
    expect(maxConcurrency).toBe(1);
    expect(mockListActiveOrganizations).toHaveBeenCalledTimes(1);
    expect(mockGetOrganizerEventDetail).toHaveBeenCalledTimes(1);
    expect(mockGetEventAnalytics).toHaveBeenCalledTimes(13); // 1 total + 12 modalities = 15 total SSR calls
    expect(truncated.status).toBe("ready");
    if (truncated.status === "ready") {
      expect(truncated.hasTruncatedModalities).toBe(true);
      expect(truncated.breakdownRows).toHaveLength(11); // 12 - 1 modality throwing 422
    }

    // Filtered valid modality -> 3 calls total
    mockGetEventAnalytics.mockReset();
    mockListActiveOrganizations.mockResolvedValueOnce(OWNER_ACTOR.activeOrganizations);
    mockGetOrganizerEventDetail.mockResolvedValueOnce(makeDetail(2));
    mockGetEventAnalytics.mockResolvedValueOnce(SAMPLE_ANALYTICS);
    const filtered = await loadProAnalyticsSsrData(
      OWNER_ACTOR,
      EVENT_1,
      "50000000-0000-4000-8000-000000000001",
    );
    expect(mockGetEventAnalytics).toHaveBeenCalledTimes(1);
    expect(filtered.status).toBe("ready");
    if (filtered.status === "ready") {
      expect(filtered.activeModalityName).toBe("Modalidad 1");
      expect(filtered.breakdownRows).toHaveLength(1);
    }

    // Total 422 no capacity -> status "no_capacity"
    mockListActiveOrganizations.mockResolvedValueOnce(OWNER_ACTOR.activeOrganizations);
    mockGetOrganizerEventDetail.mockResolvedValueOnce(makeDetail(0));
    mockGetEventAnalytics.mockRejectedValueOnce(analyticsEventHasNoCapacityError());
    const noCap = await loadProAnalyticsSsrData(OWNER_ACTOR, EVENT_1, null);
    expect(noCap.status).toBe("no_capacity");

    // Non-422 modality error rethrows to status "error"
    mockListActiveOrganizations.mockResolvedValueOnce(OWNER_ACTOR.activeOrganizations);
    mockGetOrganizerEventDetail.mockResolvedValueOnce(makeDetail(1));
    mockGetEventAnalytics
      .mockResolvedValueOnce(SAMPLE_ANALYTICS)
      .mockRejectedValueOnce(new Error("boom"));
    expect(await loadProAnalyticsSsrData(OWNER_ACTOR, EVENT_1, null)).toEqual({ status: "error" });

    // Auth/404 branches
    mockListActiveOrganizations.mockRejectedValueOnce(ORG_403);
    expect(await loadProAnalyticsSsrData(OWNER_ACTOR, EVENT_1, null)).toEqual({
      status: "forbidden",
    });
    mockListActiveOrganizations.mockRejectedValueOnce(new Error("boom"));
    expect(await loadProAnalyticsSsrData(OWNER_ACTOR, EVENT_1, null)).toEqual({ status: "error" });
    mockListActiveOrganizations.mockResolvedValueOnce([]);
    expect(await loadProAnalyticsSsrData(OWNER_ACTOR, EVENT_1, null)).toEqual({
      status: "forbidden",
    });
    mockListActiveOrganizations.mockResolvedValueOnce(OWNER_ACTOR.activeOrganizations);
    mockGetOrganizerEventDetail.mockResolvedValueOnce({ ...makeDetail(1), organizationId: ORG_2 });
    expect(await loadProAnalyticsSsrData(OWNER_ACTOR, EVENT_1, null)).toEqual({
      status: "forbidden",
    });
    mockListActiveOrganizations.mockResolvedValueOnce(OWNER_ACTOR.activeOrganizations);
    mockGetOrganizerEventDetail.mockResolvedValueOnce(makeDetail(1));
    mockGetEventAnalytics.mockRejectedValueOnce(eventNotFoundError());
    expect(
      await loadProAnalyticsSsrData(OWNER_ACTOR, EVENT_1, "50000000-0000-4000-8000-000000000099"),
    ).toEqual({ status: "not_found" });
    mockListActiveOrganizations.mockResolvedValueOnce(OWNER_ACTOR.activeOrganizations);
    mockGetOrganizerEventDetail.mockRejectedValueOnce(ORG_403);
    expect(await loadProAnalyticsSsrData(OWNER_ACTOR, EVENT_1, null)).toEqual({
      status: "forbidden",
    });

    // Page renders for all branches
    mockHeaders.mockResolvedValue(new Headers({ cookie: "sb-test=ok", host: "localhost:3000" }));
    mockGetActorContextFromRequest.mockResolvedValue(OWNER_ACTOR);
    await expect(ProAnalyticsPage({ params: Promise.resolve({ eventId: "bad" }) })).rejects.toThrow(
      "NEXT_NOT_FOUND",
    );
    mockListActiveOrganizations.mockResolvedValueOnce([]);
    render(await ProAnalyticsPage({ params: Promise.resolve({ eventId: EVENT_1 }) }));
    expect(screen.getByText("No tienes permiso para ver la analítica")).toBeInTheDocument();
    cleanup();
    mockListActiveOrganizations.mockRejectedValueOnce(new Error("boom"));
    render(await ProAnalyticsPage({ params: Promise.resolve({ eventId: EVENT_1 }) }));
    expect(screen.getByText("No hemos podido cargar la analítica")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    cleanup();
    mockListActiveOrganizations.mockResolvedValueOnce(OWNER_ACTOR.activeOrganizations);
    mockGetOrganizerEventDetail.mockResolvedValueOnce(makeDetail(0));
    mockGetEventAnalytics.mockRejectedValueOnce(analyticsEventHasNoCapacityError());
    render(await ProAnalyticsPage({ params: Promise.resolve({ eventId: EVENT_1 }) }));
    expect(screen.getByText("Sin plazas configuradas para analizar")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    cleanup();
    mockListActiveOrganizations.mockResolvedValueOnce(OWNER_ACTOR.activeOrganizations);
    mockGetOrganizerEventDetail.mockResolvedValueOnce(makeDetail(1));
    mockGetEventAnalytics
      .mockResolvedValueOnce(SAMPLE_ANALYTICS)
      .mockResolvedValueOnce(SAMPLE_ANALYTICS);
    render(await ProAnalyticsPage({ params: Promise.resolve({ eventId: EVENT_1 }) }));
    expect(
      screen.getByRole("heading", { level: 1, name: "Analítica del evento" }),
    ).toBeInTheDocument();
    expect(screen.getByText(TEST_MODE_NOTICE_ES)).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});
