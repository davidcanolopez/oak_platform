import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import * as nextNavigation from "next/navigation";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildCurrentExploreReturnPath,
  buildFavouritesPageHref,
  buildSessionExpiredLoginHref,
  ExplorarResultsGrid,
  FAVOURITE_ADMIN_NOTICE_ES,
  FAVOURITE_CLOSED_EVENT_NOTE_ES,
  FAVOURITE_CLOSED_REMOVE_NOTE_ES,
  FAVOURITE_REMOVED_MESSAGE_ES,
  FAVOURITE_SAVED_MESSAGE_ES,
  FAVOURITES_LOGIN_REQUIRED_HREF,
  FAVOURITES_PAGE_DESCRIPTION,
  FAVOURITES_PAGE_TITLE,
  FavouritesIntentHandler,
  FavouritesListGrid,
  FavouritesPagination,
  hasPendingFavouriteIntentFlag,
  HomeEditorialGrid,
  HomeHeader,
  isStrictUuid,
  readPendingFavouriteEventIdFromSearch,
  replaceCurrentUrlWithoutFavouriteIntent,
  RetoDetailCtaPanel,
  stripFavouriteIntentFromSearch,
  toggleFavouriteRequest,
} from "@/components/catalog";
import {
  deriveCatalogViewerState,
  resolveCatalogSsrActor,
} from "@/components/catalog/catalog-ssr-actor";
import type { ActorContext } from "@/modules/identity";
import type {
  FavouriteListResponse,
  PublicEventDetail,
  PublicEventSummary,
} from "@/shared/contracts/catalog";
import { assertNoBannedMockData } from "../../data/fixtures/schema";

const routerPushMock = vi.fn();
const routerMock = { push: routerPushMock };
const redirectMock = vi.fn((url: string) => {
  throw new Error(`NEXT_REDIRECT:${url}`);
});
const headersMock = vi.fn();
const cookiesMock = vi.fn();
const getActorContextFromRequestMock = vi.fn();
const listMyFavouritesMock = vi.fn();
const searchPublishedEventsMock = vi.fn();
const getPublicEventDetailMock = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => routerMock,
  redirect: (url: string) => redirectMock(url),
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));

vi.mock("next/headers", () => ({
  headers: () => headersMock(),
  cookies: () => cookiesMock(),
}));

vi.mock("@/modules/identity", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/modules/identity")>();
  return {
    ...actual,
    getActorContextFromRequest: (...args: unknown[]) => getActorContextFromRequestMock(...args),
  };
});

vi.mock("@/modules/catalog", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/modules/catalog")>();
  return {
    ...actual,
    createPgCatalogRepository: () => ({}),
    getDefaultCatalogRateLimiter: () => ({ check: vi.fn() }),
    listMyFavourites: (...args: unknown[]) => listMyFavouritesMock(...args),
    searchPublishedEvents: (...args: unknown[]) => searchPublishedEventsMock(...args),
    getPublicEventDetail: (...args: unknown[]) => getPublicEventDetailMock(...args),
  };
});

import ExplorarPage from "@/app/explorar/page";
import MisRetosFavoritosPage, { dynamic, metadata } from "@/app/mis-retos/favoritos/page";
import HomePage from "@/app/page";
import RetoDetailPage from "@/app/retos/[slug]/page";

const EVENT_ID_1 = "40000000-0000-4000-8000-000000000501";
const EVENT_ID_2 = "40000000-0000-4000-8000-000000000502";
const USER_ID = "20000000-0000-4000-8000-000000000010";

const ATHLETE_ACTOR: ActorContext = {
  authenticated: true,
  userId: USER_ID,
  platformRole: "ATHLETE",
  mfaVerified: false,
  lastAuthAtUtc: "2026-12-20T10:00:00Z",
  recentAuthValid: true,
  showProSwitcher: false,
  activeOrganizations: [],
};

const ADMIN_ACTOR: ActorContext = {
  authenticated: true,
  userId: "20000000-0000-4000-8000-000000000099",
  platformRole: "ADMIN",
  mfaVerified: true,
  lastAuthAtUtc: "2026-12-20T10:00:00Z",
  recentAuthValid: true,
  showProSwitcher: false,
  activeOrganizations: [],
};

const ANON_ACTOR: ActorContext = {
  authenticated: false,
  userId: null,
  platformRole: null,
  mfaVerified: false,
  lastAuthAtUtc: null,
  recentAuthValid: false,
  showProSwitcher: false,
  activeOrganizations: [],
};

function makeEvent(overrides?: Partial<PublicEventSummary>): PublicEventSummary {
  return {
    id: EVENT_ID_1,
    slug: "senda-lozoya-sintetica",
    title: "Senda de Lozoya",
    discipline: "trail",
    status: "PUBLISHED",
    region: "Comunidad de Madrid",
    municipality: "Lozoya",
    locationName: "Plaza Mayor de Lozoya",
    startsAtUtc: "2027-05-16T07:30:00Z",
    registrationClosesAtUtc: "2027-05-10T21:59:00Z",
    timezone: "Europe/Madrid",
    minTotalCents: 2400,
    currency: "EUR",
    minDistanceMeters: 12000,
    maxDistanceMeters: 24000,
    levels: ["INICIACION", "MEDIO"],
    totalRemainingSpots: 20,
    thumbnailMedia: null,
    organizationDisplayName: "Club Sierra Sintética",
    isFavourite: false,
    ...overrides,
  };
}

function makeDetail(overrides?: Partial<PublicEventDetail>): PublicEventDetail {
  return {
    id: EVENT_ID_1,
    slug: "senda-lozoya-sintetica",
    title: "Senda de Lozoya",
    discipline: "trail",
    status: "PUBLISHED",
    region: "Comunidad de Madrid",
    municipality: "Lozoya",
    locationName: "Plaza Mayor de Lozoya",
    startsAtUtc: "2027-05-16T07:30:00Z",
    registrationClosesAtUtc: "2027-05-10T21:59:00Z",
    timezone: "Europe/Madrid",
    regulationSummary: "Material obligatorio básico.",
    cancellationPolicySummary: "Reembolso según normativa.",
    publicContactEmail: "contacto-lozoya@example.invalid",
    organization: {
      id: "10000000-0000-4000-8000-000000000001",
      slug: "club-sierra-sintetica",
      displayName: "Club Sierra Sintética",
      municipality: "Lozoya",
    },
    modalities: [
      {
        id: "70000000-0000-4000-8000-000000000001",
        name: "Recorrido 12K",
        distanceMeters: 12000,
        elevationGainMeters: 450,
        level: "INICIACION",
        timeLimitMinutes: 180,
        capacityLimit: 100,
        reservedCount: 80,
        remainingSpots: 20,
        availabilityState: "AVAILABLE",
        activePriceTier: {
          id: "60000000-0000-4000-8000-000000000001",
          label: "Tarifa general",
          amountCents: 2000,
          managementFeeCents: 200,
          totalCents: 2200,
          currency: "EUR",
          validFromUtc: "2027-01-01T00:00:00Z",
          validUntilUtc: "2027-05-10T21:59:00Z",
          maxQuantity: 100,
          isCurrentlyActive: true,
        },
        priceTiers: [
          {
            id: "60000000-0000-4000-8000-000000000001",
            label: "Tarifa general",
            amountCents: 2000,
            managementFeeCents: 200,
            totalCents: 2200,
            currency: "EUR",
            validFromUtc: "2027-01-01T00:00:00Z",
            validUntilUtc: "2027-05-10T21:59:00Z",
            maxQuantity: 100,
            isCurrentlyActive: true,
          },
        ],
      },
    ],
    media: [],
    canRegister: true,
    registrationBlockedReason: null,
    isFavourite: false,
    ...overrides,
  };
}

function makeFavouriteListResponse(
  items: PublicEventSummary[],
  overrides?: Partial<FavouriteListResponse>,
): FavouriteListResponse {
  const totalItems = overrides?.totalItems ?? items.length;
  return {
    items,
    pagina: 1,
    pageSize: 12,
    totalItems,
    totalPages: totalItems === 0 ? 0 : Math.ceil(totalItems / 12),
    ...overrides,
  };
}

function jsonResponse(body: unknown, status = 200, headers?: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
}

function configureSession(actor: ActorContext, cookieValue = "sb-oak-auth-token=synthetic-jwt") {
  headersMock.mockResolvedValue(
    new Headers({
      cookie: cookieValue,
      host: "oak.example.invalid",
      "x-forwarded-proto": "https",
      "x-correlation-id": "90000000-0000-4000-8000-000000000001",
    }),
  );
  cookiesMock.mockResolvedValue({ getAll: () => [] });
  getActorContextFromRequestMock.mockResolvedValue(actor);
}

beforeEach(() => {
  routerPushMock.mockReset();
  redirectMock.mockClear();
  headersMock.mockReset();
  cookiesMock.mockReset();
  getActorContextFromRequestMock.mockReset();
  listMyFavouritesMock.mockReset();
  searchPublishedEventsMock.mockReset();
  getPublicEventDetailMock.mockReset();
  headersMock.mockRejectedValue(new Error("outside request scope"));
  cookiesMock.mockRejectedValue(new Error("outside request scope"));
  window.history.replaceState(null, "", "/");
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("favourites-client helpers and fetch contract", () => {
  it("validates UUIDs, builds safe hrefs and strips intent/eventId without losing other filters", () => {
    expect(isStrictUuid(EVENT_ID_1)).toBe(true);
    expect(isStrictUuid("not-a-uuid")).toBe(false);

    expect(buildFavouritesPageHref(1)).toBe("/mis-retos/favoritos");
    expect(buildFavouritesPageHref(3)).toBe("/mis-retos/favoritos?pagina=3");

    expect(buildCurrentExploreReturnPath("")).toBe("/explorar");
    expect(buildCurrentExploreReturnPath("disciplina=trail")).toBe("/explorar?disciplina=trail");
    expect(buildCurrentExploreReturnPath(`q=${"x".repeat(600)}`)).toBe("/explorar");

    expect(buildSessionExpiredLoginHref("/retos/senda-lozoya-sintetica")).toBe(
      "/entrar?returnTo=%2Fretos%2Fsenda-lozoya-sintetica&motivo=sesion-expirada",
    );
    expect(buildSessionExpiredLoginHref("https://evil.invalid")).toBe(
      "/entrar?returnTo=%2Fexplorar&motivo=sesion-expirada",
    );

    expect(readPendingFavouriteEventIdFromSearch(`?intent=fav&eventId=${EVENT_ID_1}`)).toBe(
      EVENT_ID_1,
    );
    expect(readPendingFavouriteEventIdFromSearch("?intent=fav&eventId=bad")).toBeNull();
    expect(readPendingFavouriteEventIdFromSearch("?intent=other")).toBeNull();

    expect(hasPendingFavouriteIntentFlag("?intent=fav")).toBe(true);
    expect(hasPendingFavouriteIntentFlag("?disciplina=trail")).toBe(false);

    expect(
      stripFavouriteIntentFromSearch(`?disciplina=trail&intent=fav&eventId=${EVENT_ID_1}&pagina=2`),
    ).toBe("?disciplina=trail&pagina=2");
    expect(stripFavouriteIntentFromSearch(`?intent=fav&eventId=${EVENT_ID_1}`)).toBe("");

    window.history.replaceState(
      { key: "next-state" },
      "",
      `/explorar?disciplina=trail&intent=fav&eventId=${EVENT_ID_1}#resultados`,
    );
    replaceCurrentUrlWithoutFavouriteIntent();
    expect(window.location.pathname).toBe("/explorar");
    expect(window.location.search).toBe("?disciplina=trail");
    expect(window.location.hash).toBe("#resultados");
    replaceCurrentUrlWithoutFavouriteIntent();
  });

  it("executes PUT/DELETE with credentials same-origin and maps 401/403/404/429/invalid/network safely", async () => {
    const badIdResult = await toggleFavouriteRequest("../etc/passwd", true, vi.fn());
    expect(badIdResult).toMatchObject({ ok: false, kind: "error", status: 422 });

    const fetchPut = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({ eventId: EVENT_ID_1, isFavourite: true }, 200));
    const putOk = await toggleFavouriteRequest(EVENT_ID_1.toUpperCase(), true, fetchPut);
    expect(putOk).toEqual({ ok: true, eventId: EVENT_ID_1, isFavourite: true });
    expect(fetchPut).toHaveBeenCalledWith(
      `/api/v1/catalog/favourites/${EVENT_ID_1}`,
      expect.objectContaining({ method: "PUT", credentials: "same-origin" }),
    );

    const fetchDel = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({ eventId: EVENT_ID_1, isFavourite: false }, 200));
    const delOk = await toggleFavouriteRequest(EVENT_ID_1, false, fetchDel);
    expect(delOk).toEqual({ ok: true, eventId: EVENT_ID_1, isFavourite: false });
    expect(fetchDel).toHaveBeenCalledWith(
      `/api/v1/catalog/favourites/${EVENT_ID_1}`,
      expect.objectContaining({ method: "DELETE", credentials: "same-origin" }),
    );

    const fetch401 = vi.fn<typeof fetch>().mockResolvedValueOnce(jsonResponse({}, 401));
    expect(await toggleFavouriteRequest(EVENT_ID_1, true, fetch401)).toEqual({
      ok: false,
      kind: "unauthorized",
    });

    const fetch403 = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({ userMessageEs: "  " }, 403));
    expect(await toggleFavouriteRequest(EVENT_ID_1, true, fetch403)).toMatchObject({
      ok: false,
      kind: "error",
      status: 403,
      title: "Acción no permitida",
    });

    const fetch404 = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({ userMessageEs: "Evento cerrado" }, 404));
    expect(await toggleFavouriteRequest(EVENT_ID_1, true, fetch404)).toMatchObject({
      ok: false,
      kind: "error",
      status: 404,
      description: "Evento cerrado",
    });

    const fetch404Fallback = vi.fn<typeof fetch>().mockResolvedValueOnce(jsonResponse({}, 404));
    expect(await toggleFavouriteRequest(EVENT_ID_1, true, fetch404Fallback)).toMatchObject({
      ok: false,
      kind: "error",
      status: 404,
      description: FAVOURITE_CLOSED_EVENT_NOTE_ES,
    });

    const fetch429 = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({}, 429, { "Retry-After": "12" }))
      .mockResolvedValueOnce(jsonResponse({}, 429, { "Retry-After": "invalid" }));
    const res429Wait = await toggleFavouriteRequest(EVENT_ID_1, true, fetch429);
    expect(res429Wait).toMatchObject({ ok: false, status: 429 });
    if (!res429Wait.ok && res429Wait.kind === "error") {
      expect(res429Wait.description).toContain("12 segundos");
    }
    const res429Fallback = await toggleFavouriteRequest(EVENT_ID_1, true, fetch429);
    expect(res429Fallback).toMatchObject({ ok: false, status: 429 });

    const fetch500 = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({ userMessageEs: "x".repeat(400) }, 500));
    expect(await toggleFavouriteRequest(EVENT_ID_1, true, fetch500)).toMatchObject({
      ok: false,
      status: 500,
      description: "Inténtalo de nuevo en unos momentos.",
    });

    const fetchBadShape = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({ unexpected: true }, 200));
    expect(await toggleFavouriteRequest(EVENT_ID_1, true, fetchBadShape)).toMatchObject({
      ok: false,
      title: "No hemos podido confirmar el cambio",
    });

    const fetchNonJson = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response("<html>502</html>", { status: 502 }));
    expect(await toggleFavouriteRequest(EVENT_ID_1, true, fetchNonJson)).toMatchObject({
      ok: false,
      status: 502,
    });

    const fetchArrayJson = vi.fn<typeof fetch>().mockResolvedValueOnce(jsonResponse([], 200));
    expect(await toggleFavouriteRequest(EVENT_ID_1, true, fetchArrayJson)).toMatchObject({
      ok: false,
      title: "No hemos podido confirmar el cambio",
    });

    const fetchNetwork = vi.fn<typeof fetch>().mockRejectedValueOnce(new Error("offline"));
    expect(await toggleFavouriteRequest(EVENT_ID_1, true, fetchNetwork)).toMatchObject({
      ok: false,
      status: 0,
      title: "Sin conexión con el servidor",
    });
  });
});

describe("catalog-ssr-actor resolution", () => {
  it("derives viewer RBAC flags correctly and degrades safely on missing scope or errors", async () => {
    expect(deriveCatalogViewerState(ANON_ACTOR)).toEqual({
      isAuthenticated: false,
      canManageFavourites: false,
    });
    expect(deriveCatalogViewerState(ATHLETE_ACTOR)).toEqual({
      isAuthenticated: true,
      canManageFavourites: true,
    });
    expect(deriveCatalogViewerState(ADMIN_ACTOR)).toEqual({
      isAuthenticated: true,
      canManageFavourites: false,
    });

    const fallbackActor = await resolveCatalogSsrActor();
    expect(fallbackActor.authenticated).toBe(false);

    headersMock.mockResolvedValueOnce(new Headers({ host: "oak.example.invalid" }));
    cookiesMock.mockResolvedValueOnce({ getAll: () => [{ name: "lang", value: "es" }] });
    expect((await resolveCatalogSsrActor()).authenticated).toBe(false);
    expect(getActorContextFromRequestMock).not.toHaveBeenCalled();

    headersMock.mockResolvedValueOnce(new Headers());
    cookiesMock.mockResolvedValueOnce({ getAll: () => [] });
    expect((await resolveCatalogSsrActor()).authenticated).toBe(false);
    expect(getActorContextFromRequestMock).not.toHaveBeenCalled();

    headersMock.mockResolvedValueOnce(new Headers({ "x-forwarded-proto": "http" }));
    cookiesMock.mockResolvedValueOnce({
      getAll: () => [{ name: "sb-oak-auth-token", value: "tok" }],
    });
    getActorContextFromRequestMock.mockResolvedValueOnce(ATHLETE_ACTOR);
    const resolvedFromStore = await resolveCatalogSsrActor();
    expect(resolvedFromStore).toEqual(ATHLETE_ACTOR);
    const syntheticReq = getActorContextFromRequestMock.mock.calls[0]?.[0] as Request;
    expect(syntheticReq.headers.get("cookie")).toContain("sb-oak-auth-token=tok");
    expect(syntheticReq.url).toBe("http://localhost:3000/");

    headersMock.mockResolvedValueOnce(
      new Headers({
        cookie: "sb-oak-auth-token=tok2",
        host: "127.0.0.1:3000",
        "x-forwarded-proto": "http",
      }),
    );
    cookiesMock.mockResolvedValueOnce({ getAll: () => [] });
    getActorContextFromRequestMock.mockResolvedValueOnce(ATHLETE_ACTOR);
    const resolvedHttpHost = await resolveCatalogSsrActor();
    expect(resolvedHttpHost).toEqual(ATHLETE_ACTOR);
    const httpHostReq = getActorContextFromRequestMock.mock.calls[1]?.[0] as Request;
    expect(httpHostReq.url).toBe("http://127.0.0.1:3000/");

    configureSession(ATHLETE_ACTOR);
    const resolvedFromHeaders = await resolveCatalogSsrActor();
    expect(resolvedFromHeaders).toEqual(ATHLETE_ACTOR);
    const forwardedReq = getActorContextFromRequestMock.mock.calls[2]?.[0] as Request;
    expect(forwardedReq.url).toBe("https://oak.example.invalid/");
    expect(forwardedReq.headers.get("x-correlation-id")).toBe(
      "90000000-0000-4000-8000-000000000001",
    );

    configureSession(ATHLETE_ACTOR);
    getActorContextFromRequestMock.mockRejectedValueOnce(new Error("auth down"));
    expect((await resolveCatalogSsrActor()).authenticated).toBe(false);
  });
});

describe("HomeHeader authenticated & anonymous states", () => {
  it("shows Favoritos active and Mi cuenta when authenticated non-admin, omits Favoritos for ADMIN", () => {
    const { rerender } = render(
      <HomeHeader activeNav="favourites" isAuthenticated={true} canManageFavourites={true} />,
    );
    expect(screen.getByRole("link", { name: "Favoritos" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "Favoritos" })).toHaveAttribute(
      "href",
      "/mis-retos/favoritos",
    );
    expect(screen.getByRole("link", { name: "Mi cuenta" })).toHaveAttribute("href", "/perfil");
    expect(screen.queryByRole("link", { name: "Entrar" })).toBeNull();

    rerender(<HomeHeader isAuthenticated={true} canManageFavourites={false} />);
    expect(screen.queryByRole("link", { name: "Favoritos" })).toBeNull();
    expect(screen.getByRole("link", { name: "Mi cuenta" })).toBeInTheDocument();
  });
});

describe("Interactive favourites on HomeEditorialGrid and ExplorarResultsGrid", () => {
  it("toggles PUT/DELETE with keyboard, prevents double submit, rolls back on error and handles 401", async () => {
    const user = userEvent.setup();
    let resolveDeferred!: (value: Response) => void;
    const fetchMock = vi.fn<typeof fetch>().mockImplementationOnce(
      () =>
        new Promise<Response>((resolve) => {
          resolveDeferred = resolve;
        }),
    );
    vi.stubGlobal("fetch", fetchMock);

    render(
      <HomeEditorialGrid items={[makeEvent()]} isAuthenticated={true} canManageFavourites={true} />,
    );

    const favBtn = screen.getByRole("button", { name: "Guardar Senda de Lozoya en favoritos" });
    favBtn.focus();
    await user.keyboard("{Enter}");
    await user.click(favBtn);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    resolveDeferred(jsonResponse({ eventId: EVENT_ID_1, isFavourite: true }, 200));

    await waitFor(() => {
      expect(screen.getByRole("status")).toHaveTextContent(FAVOURITE_SAVED_MESSAGE_ES);
    });
    const savedBtn = screen.getByRole("button", { name: "Quitar Senda de Lozoya de favoritos" });
    expect(savedBtn).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("link", { name: "Ver mis favoritos" })).toHaveAttribute(
      "href",
      "/mis-retos/favoritos",
    );

    await user.click(screen.getByRole("button", { name: "Cerrar aviso" }));
    fetchMock.mockResolvedValueOnce(jsonResponse({}, 500));
    await user.click(savedBtn);

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(
        "No hemos podido actualizar tus favoritos",
      );
    });
    expect(
      screen.getByRole("button", { name: "Quitar Senda de Lozoya de favoritos" }),
    ).toHaveAttribute("aria-pressed", "true");

    fetchMock.mockResolvedValueOnce(jsonResponse({}, 401));
    await user.click(screen.getByRole("button", { name: "Quitar Senda de Lozoya de favoritos" }));
    await waitFor(() => {
      expect(routerPushMock).toHaveBeenCalledWith("/entrar?returnTo=%2F&motivo=sesion-expirada");
    });

    fetchMock.mockResolvedValueOnce(jsonResponse({ eventId: EVENT_ID_1, isFavourite: false }, 200));
    await user.click(screen.getByRole("button", { name: "Quitar Senda de Lozoya de favoritos" }));
    await waitFor(() => {
      expect(screen.getByRole("status")).toHaveTextContent(FAVOURITE_REMOVED_MESSAGE_ES);
    });
    expect(
      screen.getByRole("button", { name: "Guardar Senda de Lozoya en favoritos" }),
    ).toHaveAttribute("aria-pressed", "false");
  });

  it("shows informational notice for ADMIN without calling API or redirecting", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", fetchMock);

    render(
      <ExplorarResultsGrid
        items={[makeEvent()]}
        returnQueryString="disciplina=trail"
        isAuthenticated={true}
        canManageFavourites={false}
      />,
    );

    await user.click(screen.getByRole("button", { name: "Guardar Senda de Lozoya en favoritos" }));
    expect(screen.getByRole("status")).toHaveTextContent(FAVOURITE_ADMIN_NOTICE_ES);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(routerPushMock).not.toHaveBeenCalled();
  });

  it("auto-applies ?intent=fav&eventId=<uuid> once after login and cleans URL preserving filters", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({ eventId: EVENT_ID_1, isFavourite: true }, 200));
    vi.stubGlobal("fetch", fetchMock);

    window.history.replaceState(
      null,
      "",
      `/explorar?disciplina=trail&intent=fav&eventId=${EVENT_ID_1}`,
    );

    const { rerender } = render(
      <ExplorarResultsGrid
        items={[makeEvent({ isFavourite: false })]}
        returnQueryString="disciplina=trail"
        isAuthenticated={true}
        canManageFavourites={true}
      />,
    );

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(screen.getByRole("status")).toHaveTextContent(FAVOURITE_SAVED_MESSAGE_ES);
      const savedBtn = screen.getByRole("button", { name: "Quitar Senda de Lozoya de favoritos" });
      expect(savedBtn).toHaveAttribute("aria-pressed", "true");
      expect(savedBtn).not.toHaveAttribute("aria-busy");
    });
    expect(window.location.search).toBe("?disciplina=trail");

    fetchMock.mockClear();
    window.history.replaceState(
      null,
      "",
      `/explorar?disciplina=trail&intent=fav&eventId=${EVENT_ID_2}`,
    );
    rerender(
      <ExplorarResultsGrid
        items={[makeEvent({ id: EVENT_ID_2, isFavourite: true })]}
        returnQueryString="disciplina=trail"
        isAuthenticated={true}
        canManageFavourites={true}
      />,
    );
    await waitFor(() => {
      expect(window.location.search).toBe("?disciplina=trail");
      expect(screen.getByRole("status")).toHaveTextContent(FAVOURITE_SAVED_MESSAGE_ES);
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("does not re-trigger ?intent=fav or issue PUT for EVENT_ID_2 when useRouter returns an unstable reference across renders", async () => {
    const user = userEvent.setup();
    const seenRouters: unknown[] = [];
    const useRouterSpy = vi.spyOn(nextNavigation, "useRouter").mockImplementation(() => {
      const unstableRouter = { push: routerPushMock };
      seenRouters.push(unstableRouter);
      return unstableRouter as unknown as ReturnType<typeof nextNavigation.useRouter>;
    });

    try {
      let resolveEvent1!: (value: Response) => void;
      const fetchMock = vi.fn<typeof fetch>().mockImplementationOnce(
        () =>
          new Promise<Response>((resolve) => {
            resolveEvent1 = resolve;
          }),
      );
      vi.stubGlobal("fetch", fetchMock);

      const initialItems = [makeEvent({ id: EVENT_ID_1, isFavourite: false })];
      window.history.replaceState(
        null,
        "",
        `/explorar?disciplina=trail&intent=fav&eventId=${EVENT_ID_1}`,
      );

      const { rerender } = render(
        <ExplorarResultsGrid
          items={initialItems}
          returnQueryString="disciplina=trail"
          isAuthenticated={true}
          canManageFavourites={true}
        />,
      );

      await waitFor(() => {
        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect(fetchMock).toHaveBeenCalledWith(
          `/api/v1/catalog/favourites/${EVENT_ID_1}`,
          expect.objectContaining({ method: "PUT" }),
        );
      });

      resolveEvent1(jsonResponse({ eventId: EVENT_ID_1, isFavourite: true }, 200));

      await waitFor(() => {
        expect(screen.getByRole("status")).toHaveTextContent(FAVOURITE_SAVED_MESSAGE_ES);
        const settledBtn = screen.getByRole("button", {
          name: "Quitar Senda de Lozoya de favoritos",
        });
        expect(settledBtn).toHaveAttribute("aria-pressed", "true");
        expect(settledBtn).not.toHaveAttribute("aria-busy");
      });

      expect(new Set(seenRouters).size).toBeGreaterThan(1);

      await user.click(screen.getByRole("button", { name: "Cerrar aviso" }));
      expect(screen.queryByRole("status")).toBeNull();

      fetchMock.mockClear();
      window.history.replaceState(
        null,
        "",
        `/explorar?disciplina=trail&intent=fav&eventId=${EVENT_ID_2}`,
      );

      // Same items ref + new router object must not re-fire ?intent=fav or PUT EVENT_ID_2.
      rerender(
        <ExplorarResultsGrid
          items={initialItems}
          returnQueryString="disciplina=trail"
          isAuthenticated={true}
          canManageFavourites={true}
        />,
      );
      expect(window.location.search).toBe(`?disciplina=trail&intent=fav&eventId=${EVENT_ID_2}`);
      expect(fetchMock).not.toHaveBeenCalled();

      // New items containing EVENT_ID_2 (isFavourite: true) consumes intent without PUT.
      rerender(
        <ExplorarResultsGrid
          items={[makeEvent({ id: EVENT_ID_2, isFavourite: true })]}
          returnQueryString="disciplina=trail"
          isAuthenticated={true}
          canManageFavourites={true}
        />,
      );
      await waitFor(() => {
        expect(window.location.search).toBe("?disciplina=trail");
        expect(screen.getByRole("status")).toHaveTextContent(FAVOURITE_SAVED_MESSAGE_ES);
      });
      const event2Calls = fetchMock.mock.calls.filter(([url]) => String(url).includes(EVENT_ID_2));
      expect(event2Calls).toHaveLength(0);
      expect(fetchMock).not.toHaveBeenCalled();
    } finally {
      useRouterSpy.mockRestore();
    }
  });

  it("handles FavouritesIntentHandler when target event is not visible on empty/error /explorar views", async () => {
    const user = userEvent.setup();
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({ eventId: EVENT_ID_1, isFavourite: true }, 200))
      .mockResolvedValueOnce(jsonResponse({ eventId: EVENT_ID_2, isFavourite: true }, 200))
      .mockResolvedValueOnce(jsonResponse({}, 404))
      .mockResolvedValueOnce(jsonResponse({}, 401));
    vi.stubGlobal("fetch", fetchMock);

    window.history.replaceState(null, "", `/explorar?intent=fav&eventId=${EVENT_ID_1}`);
    const disabledRender = render(
      <FavouritesIntentHandler canManageFavourites={false} sessionReturnPath="/explorar" />,
    );
    expect(disabledRender.container.firstChild).toBeNull();
    disabledRender.unmount();

    window.history.replaceState(
      null,
      "",
      `/explorar?municipio=patones&intent=fav&eventId=${EVENT_ID_1}`,
    );
    const { unmount } = render(
      <FavouritesIntentHandler
        canManageFavourites={true}
        sessionReturnPath="/explorar?municipio=patones"
      />,
    );
    await waitFor(() => {
      expect(screen.getByRole("status")).toHaveTextContent(FAVOURITE_SAVED_MESSAGE_ES);
    });
    expect(window.location.search).toBe("?municipio=patones");
    await user.click(screen.getByRole("button", { name: "Cerrar aviso" }));
    unmount();

    // Event ID not present in grid exercises previousFavourite === undefined path
    window.history.replaceState(null, "", `/explorar?intent=fav&eventId=${EVENT_ID_2}`);
    const absentGridRender = render(
      <ExplorarResultsGrid
        items={[makeEvent({ id: EVENT_ID_1, isFavourite: false })]}
        returnQueryString=""
        isAuthenticated={true}
        canManageFavourites={true}
      />,
    );
    await waitFor(() => {
      expect(screen.getByRole("status")).toHaveTextContent(FAVOURITE_SAVED_MESSAGE_ES);
    });
    absentGridRender.unmount();

    window.history.replaceState(null, "", `/explorar?intent=fav&eventId=${EVENT_ID_1}`);
    const errorRender = render(
      <FavouritesIntentHandler canManageFavourites={true} sessionReturnPath="/explorar" />,
    );
    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent("No se pudo guardar el reto");
    });
    errorRender.unmount();

    window.history.replaceState(null, "", `/explorar?intent=fav&eventId=${EVENT_ID_1}`);
    render(<FavouritesIntentHandler canManageFavourites={true} sessionReturnPath="/explorar" />);
    await waitFor(() => {
      expect(routerPushMock).toHaveBeenCalledWith(
        "/entrar?returnTo=%2Fexplorar&motivo=sesion-expirada",
      );
    });
  });
});

describe("RetoDetailCtaPanel interactive favourites and domain rules", () => {
  it("handles toggle, auto-intent=fav, error rollback and 401 on PUBLISHED events", async () => {
    const user = userEvent.setup();
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({ eventId: EVENT_ID_1, isFavourite: true }, 200))
      .mockResolvedValueOnce(jsonResponse({ eventId: EVENT_ID_1, isFavourite: false }, 200))
      .mockResolvedValueOnce(jsonResponse({}, 429, { "Retry-After": "8" }))
      .mockResolvedValueOnce(jsonResponse({}, 401));
    vi.stubGlobal("fetch", fetchMock);

    window.history.replaceState(null, "", "/retos/senda-lozoya-sintetica?intent=fav");

    render(
      <RetoDetailCtaPanel
        detail={makeDetail({ isFavourite: false })}
        isAuthenticated={true}
        canManageFavourites={true}
      />,
    );

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(screen.getByRole("status")).toHaveTextContent(FAVOURITE_SAVED_MESSAGE_ES);
    });
    expect(window.location.search).toBe("");
    await user.click(screen.getByRole("button", { name: "Cerrar aviso" }));

    await user.click(screen.getByRole("button", { name: "Quitar Senda de Lozoya de favoritos" }));
    await waitFor(() => {
      expect(screen.getByRole("status")).toHaveTextContent(FAVOURITE_REMOVED_MESSAGE_ES);
    });

    await user.click(screen.getByRole("button", { name: "Guardar Senda de Lozoya en favoritos" }));
    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent("8 segundos");
    });
    expect(
      screen.getByRole("button", { name: "Guardar Senda de Lozoya en favoritos" }),
    ).toHaveAttribute("aria-pressed", "false");

    await user.click(screen.getByRole("button", { name: "Guardar Senda de Lozoya en favoritos" }));
    await waitFor(() => {
      expect(routerPushMock).toHaveBeenCalledWith(
        "/entrar?returnTo=%2Fretos%2Fsenda-lozoya-sintetica&motivo=sesion-expirada",
      );
    });
  });

  it("enforces domain rule on CLOSED/CANCELLED/COMPLETED events and ADMIN role", async () => {
    const user = userEvent.setup();
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({ eventId: EVENT_ID_1, isFavourite: false }, 200));
    vi.stubGlobal("fetch", fetchMock);

    window.history.replaceState(null, "", "/retos/senda-lozoya-sintetica?intent=fav");
    const closedRender = render(
      <RetoDetailCtaPanel
        detail={makeDetail({
          status: "CLOSED",
          canRegister: false,
          registrationBlockedReason: "EVENT_CLOSED",
          isFavourite: false,
        })}
        isAuthenticated={true}
        canManageFavourites={true}
      />,
    );

    await waitFor(() => {
      expect(screen.getByRole("status")).toHaveTextContent("No se pudo añadir a favoritos");
    });
    expect(screen.getAllByText(FAVOURITE_CLOSED_EVENT_NOTE_ES).length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByRole("button", { name: /Guardar Senda de Lozoya/i })).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
    closedRender.unmount();

    const completedRender = render(
      <RetoDetailCtaPanel
        detail={makeDetail({
          status: "COMPLETED",
          canRegister: false,
          registrationBlockedReason: "EVENT_COMPLETED",
          isFavourite: true,
        })}
        isAuthenticated={true}
        canManageFavourites={true}
      />,
    );
    expect(screen.getByText(FAVOURITE_CLOSED_REMOVE_NOTE_ES)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Quitar Senda de Lozoya de favoritos" }));
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(screen.getByText(FAVOURITE_CLOSED_EVENT_NOTE_ES)).toBeInTheDocument();
    });
    completedRender.unmount();

    // Already favourite + ?intent=fav skips PUT and cleans query param
    window.history.replaceState(null, "", "/retos/senda-lozoya-sintetica?intent=fav");
    const alreadyFavRender = render(
      <RetoDetailCtaPanel
        detail={makeDetail({ isFavourite: true })}
        isAuthenticated={true}
        canManageFavourites={true}
      />,
    );
    await waitFor(() => {
      expect(screen.getByRole("status")).toHaveTextContent(FAVOURITE_SAVED_MESSAGE_ES);
    });
    expect(window.location.search).toBe("");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    alreadyFavRender.unmount();

    render(
      <RetoDetailCtaPanel
        detail={makeDetail()}
        isAuthenticated={true}
        canManageFavourites={false}
      />,
    );
    expect(screen.getByText(FAVOURITE_ADMIN_NOTICE_ES)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Guardar Senda de Lozoya/i })).toBeNull();
    expect(screen.queryByRole("link", { name: "Guardar reto" })).toBeNull();
  });
});

describe("FavouritesListGrid and FavouritesPagination", () => {
  it("removes items via DELETE, transitions to empty/filtered-empty state, and handles errors/401", async () => {
    const user = userEvent.setup();
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({}, 500))
      .mockResolvedValueOnce(jsonResponse({ eventId: EVENT_ID_1, isFavourite: false }, 200))
      .mockResolvedValueOnce(jsonResponse({ eventId: EVENT_ID_2, isFavourite: false }, 200))
      .mockResolvedValueOnce(jsonResponse({}, 401));
    vi.stubGlobal("fetch", fetchMock);

    const firstRender = render(
      <FavouritesListGrid
        items={[
          makeEvent({
            isFavourite: true,
            thumbnailMedia: {
              id: "50000000-0000-4000-8000-000000000501",
              sortOrder: 0,
              storagePath: "/brand/topography-pattern.svg",
              mimeType: "image/png",
              sizeBytes: 1200,
              widthPx: 400,
              heightPx: 240,
              exifStripped: true,
              isDecorative: false,
              altText: "Mapa ilustrativo de Lozoya",
              rightsOwner: "OAK Test",
              provenanceNote: "SVG sintético",
            },
          }),
        ]}
        totalItems={1}
        pagina={1}
      />,
    );

    expect(screen.getByRole("status")).toHaveTextContent("1 reto guardado");
    expect(screen.getByAltText("Mapa ilustrativo de Lozoya")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Quitar Senda de Lozoya de favoritos" }));
    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(
        "No hemos podido actualizar tus favoritos",
      );
    });
    expect(screen.getByText("Senda de Lozoya")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Cerrar aviso" }));

    await user.click(screen.getByRole("button", { name: "Quitar Senda de Lozoya de favoritos" }));
    await waitFor(() => {
      expect(screen.getByText(FAVOURITE_REMOVED_MESSAGE_ES)).toBeInTheDocument();
      expect(
        screen.getByRole("heading", { level: 2, name: "Todavía no tienes retos favoritos" }),
      ).toBeInTheDocument();
    });
    expect(screen.getByRole("link", { name: "Explorar retos" })).toHaveAttribute(
      "href",
      "/explorar",
    );
    firstRender.unmount();

    const page2Render = render(
      <FavouritesListGrid
        items={[makeEvent({ id: EVENT_ID_2, title: "Reto Dos", isFavourite: true })]}
        totalItems={14}
        pagina={2}
      />,
    );
    await user.click(screen.getByRole("button", { name: "Quitar Reto Dos de favoritos" }));
    await waitFor(() => {
      expect(
        screen.getByRole("heading", {
          level: 2,
          name: "Has quitado todos los retos de esta página",
        }),
      ).toBeInTheDocument();
    });
    page2Render.unmount();

    render(
      <FavouritesListGrid
        items={[makeEvent({ id: EVENT_ID_2, title: "Reto Dos", isFavourite: true })]}
        totalItems={14}
        pagina={2}
      />,
    );
    await user.click(screen.getByRole("button", { name: "Quitar Reto Dos de favoritos" }));
    await waitFor(() => {
      expect(routerPushMock).toHaveBeenCalledWith(
        "/entrar?returnTo=%2Fmis-retos%2Ffavoritos%3Fpagina%3D2&motivo=sesion-expirada",
      );
    });
  });

  it("renders FavouritesPagination safely across single and multiple pages", () => {
    const { container, rerender } = render(<FavouritesPagination pagina={1} totalPages={1} />);
    expect(container.firstChild).toBeNull();

    rerender(<FavouritesPagination pagina={1} totalPages={3} />);
    expect(
      screen.getByRole("link", { name: "Ir a la página siguiente de favoritos" }),
    ).toHaveAttribute("href", "/mis-retos/favoritos?pagina=2");

    rerender(<FavouritesPagination pagina={2} totalPages={3} />);
    expect(
      screen.getByRole("link", { name: "Ir a la página anterior de favoritos" }),
    ).toHaveAttribute("href", "/mis-retos/favoritos");
    expect(
      screen.getByRole("link", { name: "Ir a la página siguiente de favoritos" }),
    ).toHaveAttribute("href", "/mis-retos/favoritos?pagina=3");

    rerender(<FavouritesPagination pagina={3} totalPages={3} />);
    expect(screen.getByText("Siguiente")).toBeInTheDocument();
  });
});

describe("Private /mis-retos/favoritos and authenticated SSR pages", () => {
  it("exports force-dynamic and Spanish metadata", () => {
    expect(dynamic).toBe("force-dynamic");
    expect(metadata.title).toBe(FAVOURITES_PAGE_TITLE);
    expect(metadata.description).toBe(FAVOURITES_PAGE_DESCRIPTION);
  });

  it("redirects anonymous users to /entrar and NEVER degrades to private content", async () => {
    await expect(MisRetosFavoritosPage({})).rejects.toThrow(
      `NEXT_REDIRECT:${FAVOURITES_LOGIN_REQUIRED_HREF}`,
    );
    expect(listMyFavouritesMock).not.toHaveBeenCalled();
  });

  it("shows Spanish 403 StateShell for ADMIN without calling listMyFavourites", async () => {
    configureSession(ADMIN_ACTOR);
    render(await MisRetosFavoritosPage({}));

    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(
      screen.getByRole("heading", { level: 2, name: "Acceso restringido" }),
    ).toBeInTheDocument();
    expect(screen.getByText(FAVOURITE_ADMIN_NOTICE_ES)).toBeInTheDocument();
    expect(listMyFavouritesMock).not.toHaveBeenCalled();
  });

  it("renders populated /mis-retos/favoritos with single h1, pagination, zero banned mocks and active Favoritos header", async () => {
    configureSession(ATHLETE_ACTOR);
    listMyFavouritesMock.mockResolvedValueOnce(
      makeFavouriteListResponse([makeEvent({ isFavourite: true })], {
        totalItems: 14,
        totalPages: 2,
        pagina: 1,
      }),
    );

    const { container } = render(await MisRetosFavoritosPage({}));

    expect(listMyFavouritesMock).toHaveBeenCalledWith(
      { pagina: 1, pageSize: 12 },
      expect.objectContaining({ actor: ATHLETE_ACTOR, enforceRateLimit: false }),
    );
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(
      screen.getByRole("heading", { level: 1, name: "Mis retos favoritos" }),
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole("banner")).getByRole("link", { name: "Favoritos" }),
    ).toHaveAttribute("aria-current", "page");
    expect(() => assertNoBannedMockData(container.textContent ?? "")).not.toThrow();
    expect(container.querySelector('a[href="/soporte"]')).toBeNull();
  });

  it("handles empty, out-of-range, invalid pagina param and error states safely", async () => {
    configureSession(ATHLETE_ACTOR);
    listMyFavouritesMock.mockResolvedValueOnce(makeFavouriteListResponse([], { totalItems: 0 }));
    const emptyView = render(
      await MisRetosFavoritosPage({ searchParams: Promise.resolve({ pagina: "abc" }) }),
    );
    expect(screen.getByText("Número de página no válido")).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { level: 2, name: "Todavía no tienes retos favoritos" }),
    ).toBeInTheDocument();
    emptyView.unmount();

    configureSession(ATHLETE_ACTOR);
    listMyFavouritesMock.mockResolvedValueOnce(
      makeFavouriteListResponse([], { totalItems: 2, totalPages: 1, pagina: 4 }),
    );
    const outView = render(
      await MisRetosFavoritosPage({ searchParams: Promise.resolve({ pagina: "4" }) }),
    );
    expect(
      screen.getByRole("heading", { level: 2, name: "No hay favoritos en la página 4" }),
    ).toBeInTheDocument();
    outView.unmount();

    configureSession(ATHLETE_ACTOR);
    listMyFavouritesMock.mockRejectedValueOnce(new Error("postgresql://leak-secret"));
    const errView = render(
      await MisRetosFavoritosPage({ searchParams: Promise.resolve({ pagina: ["1", "2"] }) }),
    );
    expect(screen.getByRole("alert")).toHaveTextContent("No hemos podido cargar tus favoritos");
    expect(errView.container.textContent ?? "").not.toContain("leak-secret");
    errView.unmount();
  });

  it("propagates authenticated SSR actor to /, /explorar and /retos/[slug]", async () => {
    configureSession(ATHLETE_ACTOR);
    searchPublishedEventsMock.mockResolvedValueOnce({
      items: [makeEvent({ isFavourite: true })],
      pagina: 1,
      pageSize: 6,
      totalItems: 1,
      totalPages: 1,
      appliedFilters: { orden: "fecha_asc" },
    });
    const homeRender = render(await HomePage());
    expect(searchPublishedEventsMock).toHaveBeenCalledWith(
      { pagina: 1, pageSize: 6 },
      expect.objectContaining({ actor: ATHLETE_ACTOR }),
    );
    expect(screen.getByRole("link", { name: "Favoritos" })).toBeInTheDocument();
    homeRender.unmount();

    configureSession(ATHLETE_ACTOR);
    searchPublishedEventsMock.mockResolvedValueOnce({
      items: [],
      pagina: 1,
      pageSize: 12,
      totalItems: 0,
      totalPages: 0,
      appliedFilters: { orden: "fecha_asc" },
    });
    const explorarRender = render(await ExplorarPage({}));
    expect(searchPublishedEventsMock).toHaveBeenCalledWith(
      expect.objectContaining({ pagina: 1 }),
      expect.objectContaining({ actor: ATHLETE_ACTOR }),
    );
    expect(screen.getByRole("link", { name: "Favoritos" })).toBeInTheDocument();
    explorarRender.unmount();

    configureSession(ATHLETE_ACTOR);
    getPublicEventDetailMock.mockResolvedValueOnce(makeDetail({ isFavourite: true }));
    const retoRender = render(
      await RetoDetailPage({ params: Promise.resolve({ slug: "senda-lozoya-sintetica" }) }),
    );
    expect(getPublicEventDetailMock).toHaveBeenCalledWith(
      "senda-lozoya-sintetica",
      expect.objectContaining({ actor: ATHLETE_ACTOR }),
    );
    expect(
      screen.getByRole("button", { name: "Quitar Senda de Lozoya de favoritos" }),
    ).toHaveAttribute("aria-pressed", "true");
    retoRender.unmount();
  });
});
