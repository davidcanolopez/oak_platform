import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildActiveFilterChips,
  buildExplorarHref,
  buildExplorarQueryString,
  buildExploreLoginHref,
  buildFavouriteAuthReturnHref,
  EXPLORAR_MUNICIPALITY_OPTIONS,
  EXPLORAR_PAGE_DESCRIPTION,
  EXPLORAR_PAGE_TITLE,
  ExplorarActiveFilters,
  ExplorarFilterPanel,
  ExplorarPagination,
  ExplorarResultsGrid,
  formatDistanceBucketLabel,
  formatLevelLabel,
  formatMunicipalityLabel,
  formatResultsCountAnnouncement,
  formatSortOrderLabel,
  HomeFooter,
  HomeHeader,
  parseExplorarSearchParams,
  toRawCatalogSearchInput,
  type ExplorarFiltersState,
} from "@/components/catalog";
import { validateSafeInternalReturnTo } from "@/modules/identity/domain/return-to";
import {
  PublicCatalogSearchQuerySchema,
  type PublicCatalogSearchResponse,
  type PublicEventSummary,
} from "@/shared/contracts/catalog";
import { assertNoBannedMockData } from "../../data/fixtures/schema";

const searchPublishedEventsMock = vi.fn();
const listPublishedEventsMock = vi.fn();
const routerPushMock = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: routerPushMock }),
}));

vi.mock("@/modules/catalog", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/modules/catalog")>();
  return {
    ...actual,
    createPgCatalogRepository: () => ({
      listPublishedEvents: (...args: unknown[]) => listPublishedEventsMock(...args),
    }),
    getDefaultCatalogRateLimiter: () => ({ check: vi.fn() }),
    searchPublishedEvents: (...args: unknown[]) => searchPublishedEventsMock(...args),
  };
});

import ExplorarPage, { dynamic, loadExplorarCatalog, metadata } from "@/app/explorar/page";

function makeFilters(overrides?: Partial<ExplorarFiltersState>): ExplorarFiltersState {
  return {
    q: null,
    disciplina: null,
    municipio: null,
    fechaDesde: null,
    fechaHasta: null,
    distancia: null,
    distMinKm: null,
    distMaxKm: null,
    nivel: null,
    orden: "fecha_asc",
    pagina: 1,
    ...overrides,
  };
}

function makeEvent(overrides?: Partial<PublicEventSummary>): PublicEventSummary {
  return {
    id: "40000000-0000-4000-8000-000000000301",
    slug: "reto-cercedilla-test",
    title: "Travesía de Cercedilla",
    discipline: "trail",
    status: "PUBLISHED",
    region: "Comunidad de Madrid",
    municipality: "Cercedilla",
    locationName: "Estación de Cercedilla",
    startsAtUtc: "2027-07-10T07:00:00Z",
    registrationClosesAtUtc: "2027-07-05T21:59:00Z",
    timezone: "Europe/Madrid",
    minTotalCents: 2800,
    currency: "EUR",
    minDistanceMeters: 14000,
    maxDistanceMeters: 28000,
    levels: ["MEDIO", "AVANZADO"],
    totalRemainingSpots: 15,
    thumbnailMedia: null,
    organizationDisplayName: "Club Sierra Sintética",
    isFavourite: false,
    ...overrides,
  };
}

function makeResponse(
  items: PublicEventSummary[],
  overrides?: Partial<PublicCatalogSearchResponse>,
): PublicCatalogSearchResponse {
  const totalItems = overrides?.totalItems ?? items.length;
  return {
    items,
    pagina: 1,
    pageSize: 12,
    totalItems,
    totalPages: totalItems === 0 ? 0 : Math.ceil(totalItems / 12),
    appliedFilters: {
      q: null,
      disciplina: null,
      municipio: null,
      fechaDesde: null,
      fechaHasta: null,
      distancia: null,
      distMinKm: null,
      distMaxKm: null,
      nivel: null,
      orden: "fecha_asc",
    },
    ...overrides,
  };
}

describe("catalog-format /explorar helpers", () => {
  it("exposes all 55 Madrid municipalities and formats labels deterministically", () => {
    expect(EXPLORAR_MUNICIPALITY_OPTIONS).toHaveLength(55);
    expect(formatMunicipalityLabel("alcala de henares")).toBe("Alcalá de Henares");
    expect(formatMunicipalityLabel("san sebastian de los reyes")).toBe(
      "San Sebastián de los Reyes",
    );
    expect(formatMunicipalityLabel("municipio-custom")).toBe("municipio-custom");

    expect(formatLevelLabel("INICIACION")).toBe("Iniciación");
    expect(formatLevelLabel("MEDIO")).toBe("Medio");
    expect(formatLevelLabel("AVANZADO")).toBe("Avanzado");

    expect(formatDistanceBucketLabel("hasta-10k")).toBe("Hasta 10 km");
    expect(formatDistanceBucketLabel("10k-25k")).toBe("10–25 km");
    expect(formatDistanceBucketLabel("mas-25k")).toBe("Más de 25 km");

    expect(formatSortOrderLabel("fecha_asc")).toBe("Fecha más próxima");
    expect(formatSortOrderLabel("precio_asc")).toBe("Precio más bajo");
    expect(formatSortOrderLabel("distancia_asc")).toBe("Menor distancia");

    expect(formatResultsCountAnnouncement(0)).toBe("0 retos encontrados");
    expect(formatResultsCountAnnouncement(1)).toBe("1 reto encontrado");
    expect(formatResultsCountAnnouncement(14)).toBe("14 retos encontrados");
  });

  it("parses valid query params, strips blanks and ignores unknown params without warning", () => {
    const parsed = parseExplorarSearchParams({
      q: "  Sierra Madrid  ",
      disciplina: "trail",
      municipio: "Alcalá de Henares",
      fechaDesde: "2027-05-01",
      fechaHasta: "2027-06-30",
      distancia: "10k-25k",
      distMinKm: "10",
      distMaxKm: "25",
      nivel: "MEDIO",
      orden: "precio_asc",
      pagina: "2",
      utm_source: "newsletter",
      unknown_param: "ignored",
    });

    expect(parsed.hadInvalidFilters).toBe(false);
    expect(parsed.warningMessages).toEqual([]);
    expect(parsed.filters).toEqual({
      q: "Sierra Madrid",
      disciplina: "trail",
      municipio: "alcala de henares",
      fechaDesde: "2027-05-01",
      fechaHasta: "2027-06-30",
      distancia: "10k-25k",
      distMinKm: 10,
      distMaxKm: 25,
      nivel: "MEDIO",
      orden: "precio_asc",
      pagina: 2,
    });
    expect(parsed.query.pageSize).toBe(12);

    const blankParsed = parseExplorarSearchParams({
      q: "   ",
      disciplina: "",
      municipio: undefined,
    });
    expect(blankParsed.hadInvalidFilters).toBe(false);
    expect(blankParsed.filters.q).toBeNull();
    expect(blankParsed.filters.orden).toBe("fecha_asc");
    expect(blankParsed.filters.pagina).toBe(1);
  });

  it("degrades invalid, duplicate and contradictory filter params safely with Spanish warnings", () => {
    const invalidMixed = parseExplorarSearchParams({
      q: "<script>alert(1)</script>",
      disciplina: "ciclismo",
      municipio: "Segovia",
      distancia: "ultra",
      nivel: "PRO",
      orden: "ia_personalizada",
      pagina: "0",
    });

    expect(invalidMixed.hadInvalidFilters).toBe(true);
    expect(invalidMixed.warningMessages[0]).toContain("Búsqueda");
    expect(invalidMixed.warningMessages[0]).toContain("Disciplina");
    expect(invalidMixed.warningMessages[0]).toContain("Municipio");
    expect(invalidMixed.filters.disciplina).toBeNull();
    expect(invalidMixed.filters.municipio).toBeNull();
    expect(invalidMixed.filters.orden).toBe("fecha_asc");
    expect(invalidMixed.filters.pagina).toBe(1);

    const contradictory = parseExplorarSearchParams({
      disciplina: "running",
      fechaDesde: "2027-08-10",
      fechaHasta: "2027-05-01",
      distMinKm: "40",
      distMaxKm: "10",
    });

    expect(contradictory.hadInvalidFilters).toBe(true);
    expect(contradictory.filters.disciplina).toBe("running");
    expect(contradictory.filters.fechaDesde).toBeNull();
    expect(contradictory.filters.fechaHasta).toBeNull();
    expect(contradictory.filters.distMinKm).toBeNull();
    expect(contradictory.filters.distMaxKm).toBeNull();
    expect(contradictory.warningMessages.some((m) => m.includes("fechas"))).toBe(true);
    expect(contradictory.warningMessages.some((m) => m.includes("distancia"))).toBe(true);

    const duplicate = parseExplorarSearchParams({
      disciplina: ["trail", "running"],
      municipio: "getafe",
    });
    expect(duplicate.hadInvalidFilters).toBe(true);
    expect(duplicate.filters.disciplina).toBeNull();
    expect(duplicate.filters.municipio).toBe("getafe");
    expect(duplicate.warningMessages[0]).toContain("Disciplina");
  });

  it("serializes clean URLs, builds active filter chips resetting page=1 and creates SafeInternalReturnTo hrefs", () => {
    const emptyFilters = makeFilters();
    expect(buildExplorarQueryString(emptyFilters)).toBe("");
    expect(buildExplorarHref(emptyFilters)).toBe("/explorar");
    expect(buildActiveFilterChips(emptyFilters)).toEqual([]);

    const fullFilters = makeFilters({
      q: "Lozoya",
      disciplina: "trail",
      municipio: "buitrago del lozoya",
      fechaDesde: "2027-05-01",
      fechaHasta: "2027-06-30",
      distancia: "10k-25k",
      distMinKm: 12,
      distMaxKm: 24,
      nivel: "MEDIO",
      orden: "distancia_asc",
      pagina: 3,
    });

    const qs = buildExplorarQueryString(fullFilters);
    expect(qs).toContain("disciplina=trail");
    expect(qs).toContain("orden=distancia_asc");
    expect(qs).toContain("pagina=3");

    const chips = buildActiveFilterChips(fullFilters);
    expect(chips).toHaveLength(9);
    for (const chip of chips) {
      expect(chip.removeHref).not.toContain("pagina=");
    }
    expect(chips.find((c) => c.id === "municipio")?.valueLabel).toBe("Buitrago del Lozoya");
    expect(chips.find((c) => c.id === "distancia")?.valueLabel).toBe("10–25 km");
    expect(chips.find((c) => c.id === "distMinKm")?.valueLabel).toBe("12 km");
    expect(chips.find((c) => c.id === "distMaxKm")?.valueLabel).toBe("24 km");

    const eventId = "40000000-0000-4000-8000-000000000301";
    const favHref = buildFavouriteAuthReturnHref(eventId, "disciplina=trail&nivel=MEDIO");
    const decodedFavTarget = decodeURIComponent(favHref.split("returnTo=")[1] ?? "");
    expect(decodedFavTarget).toBe(
      "/explorar?disciplina=trail&nivel=MEDIO&intent=fav&eventId=40000000-0000-4000-8000-000000000301",
    );
    expect(validateSafeInternalReturnTo(decodedFavTarget).valid).toBe(true);

    const longQuery = `q=${"a".repeat(600)}`;
    const fallbackFav = buildFavouriteAuthReturnHref(eventId, longQuery);
    expect(fallbackFav).toBe(
      `/entrar?returnTo=${encodeURIComponent(`/explorar?intent=fav&eventId=${eventId}`)}`,
    );

    expect(buildExploreLoginHref("")).toBe("/entrar?returnTo=%2Fexplorar");
    expect(buildExploreLoginHref("disciplina=trail")).toBe(
      "/entrar?returnTo=%2Fexplorar%3Fdisciplina%3Dtrail",
    );
    expect(buildExploreLoginHref(longQuery)).toBe("/entrar?returnTo=%2Fexplorar");
  });

  it("maps PublicCatalogSearchQuery to raw input without nulls so schema re-validation succeeds (DEF-P3-009-01)", () => {
    const emptyParsed = parseExplorarSearchParams({});
    expect(PublicCatalogSearchQuerySchema.safeParse(emptyParsed.query).success).toBe(false);

    const emptyRaw = toRawCatalogSearchInput(emptyParsed.query);
    expect(emptyRaw).toEqual({
      orden: "fecha_asc",
      pagina: 1,
      pageSize: 12,
    });
    expect(Object.values(emptyRaw).every((value) => value !== null)).toBe(true);
    expect(PublicCatalogSearchQuerySchema.safeParse(emptyRaw).success).toBe(true);

    const trailParsed = parseExplorarSearchParams({ disciplina: "trail" });
    const trailRaw = toRawCatalogSearchInput(trailParsed.query);
    expect(trailRaw).toEqual({
      disciplina: "trail",
      orden: "fecha_asc",
      pagina: 1,
      pageSize: 12,
    });
    expect(PublicCatalogSearchQuerySchema.safeParse(trailRaw).success).toBe(true);

    const fullParsed = parseExplorarSearchParams({
      q: "Sierra",
      disciplina: "trail",
      municipio: "Cercedilla",
      fechaDesde: "2027-05-01",
      fechaHasta: "2027-06-30",
      distancia: "10k-25k",
      distMinKm: "10",
      distMaxKm: "25",
      nivel: "MEDIO",
      orden: "precio_asc",
      pagina: "2",
    });
    const fullRaw = toRawCatalogSearchInput(fullParsed.query);
    expect(fullRaw).toEqual({
      q: "Sierra",
      disciplina: "trail",
      municipio: "cercedilla",
      fechaDesde: "2027-05-01",
      fechaHasta: "2027-06-30",
      distancia: "10k-25k",
      distMinKm: 10,
      distMaxKm: 25,
      nivel: "MEDIO",
      orden: "precio_asc",
      pagina: 2,
      pageSize: 12,
    });
    expect(PublicCatalogSearchQuerySchema.safeParse(fullRaw).success).toBe(true);
  });
});

describe("/explorar UI components", () => {
  beforeEach(() => {
    routerPushMock.mockReset();
    searchPublishedEventsMock.mockReset();
  });

  afterEach(() => {
    cleanup();
  });

  it("supports optional activeNav and loginHref props on HomeHeader and HomeFooter", () => {
    render(
      <>
        <HomeHeader activeNav="explore" loginHref="/entrar?returnTo=%2Fexplorar" />
        <HomeFooter loginHref="/entrar?returnTo=%2Fexplorar" />
      </>,
    );

    const nav = screen.getByRole("navigation", { name: "Navegación principal" });
    expect(within(nav).getByRole("link", { name: "Explorar" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(within(nav).getByRole("link", { name: "Inicio" })).not.toHaveAttribute("aria-current");
    expect(screen.getAllByRole("link", { name: "Entrar" })[0]).toHaveAttribute(
      "href",
      "/entrar?returnTo=%2Fexplorar",
    );
    expect(screen.getAllByRole("link", { name: "Entrar" })[1]).toHaveAttribute(
      "href",
      "/entrar?returnTo=%2Fexplorar",
    );
  });

  it("submits clean GET filter URLs resetting page=1 and handles mobile sheet dialog", async () => {
    const user = userEvent.setup();
    render(
      <ExplorarFilterPanel
        filters={makeFilters({ disciplina: "trail", distMinKm: 10, pagina: 2 })}
        activeFilterCount={2}
        canonicalQueryKey="disciplina=trail&distMinKm=10"
      />,
    );

    const desktopForm = screen.getByRole("search", {
      name: "Filtrar y ordenar retos en la Comunidad de Madrid",
    });
    expect(desktopForm).toHaveAttribute("action", "/explorar");
    expect(desktopForm).toHaveAttribute("method", "get");

    const municipioSelect = within(desktopForm).getByLabelText("Municipio (Comunidad de Madrid)");
    expect(within(municipioSelect).getAllByRole("option")).toHaveLength(56);

    await user.selectOptions(municipioSelect, "cercedilla");
    await user.selectOptions(within(desktopForm).getByLabelText("Ordenar por"), "precio_asc");
    await user.click(within(desktopForm).getByRole("button", { name: "Aplicar filtros" }));

    expect(routerPushMock).toHaveBeenCalledWith(
      "/explorar?disciplina=trail&municipio=cercedilla&distMinKm=10&orden=precio_asc",
    );

    routerPushMock.mockReset();
    await user.click(screen.getByRole("button", { name: "Abrir filtros (2)" }));
    const dialog = screen.getByRole("dialog");
    const mobileForm = within(dialog).getByRole("search", {
      name: "Filtrar y ordenar retos en móvil",
    });
    await user.click(within(mobileForm).getByRole("button", { name: "Aplicar filtros" }));
    expect(routerPushMock).toHaveBeenCalledWith("/explorar?disciplina=trail&distMinKm=10");
    expect(screen.queryByRole("dialog")).toBeNull();

    await user.click(screen.getByRole("button", { name: "Abrir filtros (2)" }));
    const reopenedDialog = screen.getByRole("dialog");
    await user.click(within(reopenedDialog).getByRole("link", { name: "Limpiar filtros (2)" }));
    expect(screen.queryByRole("dialog")).toBeNull();

    await user.click(screen.getByRole("button", { name: "Abrir filtros (2)" }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("renders clean /explorar when filter form submits with all empty fields", () => {
    render(
      <ExplorarFilterPanel filters={makeFilters()} activeFilterCount={0} canonicalQueryKey="" />,
    );

    const desktopForm = screen.getByRole("search", {
      name: "Filtrar y ordenar retos en la Comunidad de Madrid",
    });
    fireEvent.submit(desktopForm);
    expect(routerPushMock).toHaveBeenCalledWith("/explorar");
    expect(screen.getByRole("button", { name: "Abrir filtros" })).toBeInTheDocument();
  });

  it("renders ExplorarActiveFilters for empty and active chip states", () => {
    const { rerender } = render(
      <ExplorarActiveFilters totalItems={0} filters={makeFilters()} chips={[]} />,
    );
    expect(screen.getByRole("status")).toHaveTextContent("0 retos encontrados");
    expect(screen.queryByRole("link", { name: "Limpiar filtros" })).toBeNull();

    const activeFilters = makeFilters({ disciplina: "running", orden: "precio_asc" });
    rerender(
      <ExplorarActiveFilters
        totalItems={1}
        filters={activeFilters}
        chips={buildActiveFilterChips(activeFilters)}
      />,
    );
    expect(screen.getByRole("status")).toHaveTextContent("1 reto encontrado");
    expect(screen.getByText("Ordenado por: Precio más bajo")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Quitar filtro Disciplina: Running" })).toHaveAttribute(
      "href",
      "/explorar?orden=precio_asc",
    );
  });

  it("renders ExplorarPagination preserving active filters across page boundaries", () => {
    const filters = makeFilters({ disciplina: "trail", nivel: "MEDIO", pagina: 1 });
    const { container, rerender } = render(
      <ExplorarPagination filters={filters} pagina={1} totalPages={1} />,
    );
    expect(container.firstChild).toBeNull();

    rerender(<ExplorarPagination filters={filters} pagina={1} totalPages={3} />);
    expect(screen.getByText("Anterior")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Ir a la página siguiente" })).toHaveAttribute(
      "href",
      "/explorar?disciplina=trail&nivel=MEDIO&pagina=2",
    );

    rerender(<ExplorarPagination filters={{ ...filters, pagina: 2 }} pagina={2} totalPages={3} />);
    expect(screen.getByRole("link", { name: "Ir a la página anterior" })).toHaveAttribute(
      "href",
      "/explorar?disciplina=trail&nivel=MEDIO",
    );
    expect(screen.getByRole("link", { name: "Ir a la página siguiente" })).toHaveAttribute(
      "href",
      "/explorar?disciplina=trail&nivel=MEDIO&pagina=3",
    );

    rerender(<ExplorarPagination filters={{ ...filters, pagina: 3 }} pagina={3} totalPages={3} />);
    expect(screen.getByRole("link", { name: "Ir a la página anterior" })).toHaveAttribute(
      "href",
      "/explorar?disciplina=trail&nivel=MEDIO&pagina=2",
    );
    expect(screen.getByText("Siguiente")).toBeInTheDocument();
  });

  it("renders ExplorarResultsGrid with EventCard, safe alt text and favourite returnTo preserving filters", async () => {
    const user = userEvent.setup();
    render(
      <ExplorarResultsGrid
        returnQueryString="disciplina=trail&nivel=MEDIO"
        items={[
          makeEvent(),
          makeEvent({
            id: "40000000-0000-4000-8000-000000000302",
            slug: "prueba-con-imagen",
            title: "Prueba Con Imagen",
            thumbnailMedia: {
              id: "50000000-0000-4000-8000-000000000010",
              sortOrder: 0,
              storagePath: "/brand/topography-pattern.svg",
              mimeType: "image/png",
              sizeBytes: 1200,
              widthPx: 400,
              heightPx: 240,
              exifStripped: true,
              isDecorative: false,
              altText: "Mapa topográfico decorado de prueba",
              rightsOwner: "OAK Test",
              provenanceNote: "SVG interno",
            },
          }),
        ]}
      />,
    );

    expect(screen.getByAltText("Mapa topográfico decorado de prueba")).toBeInTheDocument();
    const favButton = screen.getByRole("button", {
      name: "Guardar Travesía de Cercedilla en favoritos",
    });
    favButton.focus();
    await user.keyboard("{Enter}");
    expect(routerPushMock).toHaveBeenCalledWith(
      "/entrar?returnTo=%2Fexplorar%3Fdisciplina%3Dtrail%26nivel%3DMEDIO%26intent%3Dfav%26eventId%3D40000000-0000-4000-8000-000000000301",
    );
  });
});

describe("ExplorarPage (/explorar SSR)", () => {
  beforeEach(() => {
    searchPublishedEventsMock.mockReset();
    listPublishedEventsMock.mockReset();
    routerPushMock.mockReset();
  });

  afterEach(() => {
    cleanup();
  });

  it("loads catalog via the real searchPublishedEvents without double-parse null failures (DEF-P3-009-01)", async () => {
    const { searchPublishedEvents: realSearchPublishedEvents } =
      await vi.importActual<typeof import("@/modules/catalog")>("@/modules/catalog");
    searchPublishedEventsMock.mockImplementation((rawQuery, deps) =>
      realSearchPublishedEvents(rawQuery, deps as Parameters<typeof realSearchPublishedEvents>[1]),
    );
    listPublishedEventsMock.mockResolvedValue({
      items: [makeEvent()],
      totalItems: 1,
    });

    const emptyResult = await loadExplorarCatalog(parseExplorarSearchParams({}).query);
    expect(emptyResult.status).toBe("ready");
    expect(emptyResult.items).toHaveLength(1);
    expect(listPublishedEventsMock).toHaveBeenLastCalledWith(
      expect.objectContaining({
        filters: {
          q: null,
          disciplina: null,
          municipio: null,
          fechaDesde: null,
          fechaHasta: null,
          distancia: null,
          distMinKm: null,
          distMaxKm: null,
          nivel: null,
        },
        sort: "fecha_asc",
        limit: 12,
        offset: 0,
      }),
    );

    const trailResult = await loadExplorarCatalog(
      parseExplorarSearchParams({ disciplina: "trail" }).query,
    );
    expect(trailResult.status).toBe("ready");
    expect(trailResult.items).toHaveLength(1);
    expect(listPublishedEventsMock).toHaveBeenLastCalledWith(
      expect.objectContaining({
        filters: {
          q: null,
          disciplina: "trail",
          municipio: null,
          fechaDesde: null,
          fechaHasta: null,
          distancia: null,
          distMinKm: null,
          distMaxKm: null,
          nivel: null,
        },
        sort: "fecha_asc",
        limit: 12,
        offset: 0,
      }),
    );

    const fullResult = await loadExplorarCatalog(
      parseExplorarSearchParams({
        q: "Sierra",
        disciplina: "trail",
        municipio: "Cercedilla",
        fechaDesde: "2027-05-01",
        fechaHasta: "2027-06-30",
        distancia: "10k-25k",
        distMinKm: "10",
        distMaxKm: "25",
        nivel: "MEDIO",
        orden: "precio_asc",
        pagina: "2",
      }).query,
    );
    expect(fullResult.status).toBe("ready");
    expect(listPublishedEventsMock).toHaveBeenLastCalledWith(
      expect.objectContaining({
        filters: {
          q: "Sierra",
          disciplina: "trail",
          municipio: "cercedilla",
          fechaDesde: "2027-05-01",
          fechaHasta: "2027-06-30",
          distancia: "10k-25k",
          distMinKm: 10,
          distMaxKm: 25,
          nivel: "MEDIO",
        },
        sort: "precio_asc",
        limit: 12,
        offset: 12,
      }),
    );
  });

  it("exports force-dynamic and Spanish metadata", () => {
    expect(dynamic).toBe("force-dynamic");
    expect(metadata.title).toBe(EXPLORAR_PAGE_TITLE);
    expect(metadata.description).toBe(EXPLORAR_PAGE_DESCRIPTION);
  });

  it("renders single h1, breadcrumb, active filters, cards and pagination without deck mocks", async () => {
    searchPublishedEventsMock.mockResolvedValueOnce(
      makeResponse([makeEvent()], {
        totalItems: 14,
        totalPages: 2,
        pagina: 1,
      }),
    );

    const { container } = render(
      await ExplorarPage({
        searchParams: Promise.resolve({
          disciplina: "trail",
          municipio: "Cercedilla",
          orden: "precio_asc",
          unknownParam: "ignored",
        }),
      }),
    );

    expect(searchPublishedEventsMock).toHaveBeenCalledWith(
      expect.objectContaining({
        disciplina: "trail",
        municipio: "cercedilla",
        orden: "precio_asc",
        pagina: 1,
        pageSize: 12,
      }),
      expect.objectContaining({
        enforceRateLimit: false,
        clientIp: "ssr-explorar",
      }),
    );
    const passedRawQuery = searchPublishedEventsMock.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(Object.values(passedRawQuery).every((value) => value !== null)).toBe(true);

    const h1s = screen.getAllByRole("heading", { level: 1 });
    expect(h1s).toHaveLength(1);
    expect(h1s[0]).toHaveTextContent("Explorar retos en la Comunidad de Madrid");

    const breadcrumb = screen.getByRole("navigation", { name: "Ruta de migas de pan" });
    expect(within(breadcrumb).getByRole("link", { name: "Inicio" })).toHaveAttribute("href", "/");
    expect(within(breadcrumb).getByText("Explorar")).toHaveAttribute("aria-current", "page");

    expect(screen.getByRole("status")).toHaveTextContent("14 retos encontrados");
    expect(screen.getByRole("link", { name: "Ir a la página siguiente" })).toHaveAttribute(
      "href",
      "/explorar?disciplina=trail&municipio=cercedilla&orden=precio_asc&pagina=2",
    );

    const text = container.textContent ?? "";
    expect(() => assertNoBannedMockData(text)).not.toThrow();
    expect(container.querySelector('a[href="/soporte"]')).toBeNull();
  });

  it("shows warning InlineAlert when URL contains invalid or contradictory filters and still renders safely", async () => {
    searchPublishedEventsMock.mockResolvedValueOnce(makeResponse([], { totalItems: 0 }));

    render(
      await ExplorarPage({
        searchParams: Promise.resolve({
          disciplina: "ciclismo",
          fechaDesde: "2027-09-01",
          fechaHasta: "2027-04-01",
        }),
      }),
    );

    expect(screen.getByText("Se han restablecido filtros no válidos")).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { level: 2, name: "Aún no hay retos abiertos publicados" }),
    ).toBeInTheDocument();
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
  });

  it("renders filtered-empty StateShell with clear filters link when search returns zero matches", async () => {
    searchPublishedEventsMock.mockResolvedValueOnce(makeResponse([], { totalItems: 0 }));

    render(
      await ExplorarPage({
        searchParams: Promise.resolve({
          municipio: "patones",
        }),
      }),
    );

    expect(
      screen.getByRole("heading", {
        level: 2,
        name: "No hay retos que coincidan con tus filtros",
      }),
    ).toBeInTheDocument();
    expect(
      screen
        .getAllByRole("link", { name: /Limpiar filtros/i })
        .some((el) => el.getAttribute("href") === "/explorar"),
    ).toBe(true);
  });

  it("renders out-of-range page StateShell with link back to page 1 preserving filters", async () => {
    searchPublishedEventsMock.mockResolvedValueOnce(
      makeResponse([], { totalItems: 4, totalPages: 1, pagina: 5 }),
    );

    render(
      await ExplorarPage({
        searchParams: Promise.resolve({
          disciplina: "running",
          pagina: "5",
        }),
      }),
    );

    expect(
      screen.getByRole("heading", { level: 2, name: "No hay resultados en la página 5" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Volver a la primera página" })).toHaveAttribute(
      "href",
      "/explorar?disciplina=running",
    );
  });

  it("renders error StateShell without leaking internal DB errors when catalog throws", async () => {
    searchPublishedEventsMock.mockRejectedValueOnce(new Error("postgresql://internal-secret"));

    const { container } = render(await ExplorarPage({}));

    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("No hemos podido cargar el catálogo de retos");
    expect(container.textContent ?? "").not.toContain("internal-secret");
    expect(container.textContent ?? "").not.toContain("postgresql://");
    expect(screen.getByRole("link", { name: "Reintentar consulta" })).toHaveAttribute(
      "href",
      "/explorar",
    );
  });
});
