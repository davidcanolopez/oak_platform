import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildFavouriteAuthReturnHref,
  deriveCapacityState,
  formatDisciplineLabel,
  formatDistanceRangeLabel,
  formatEventDateMadrid,
  formatLevelsLabel,
  HOME_LOGIN_HREF,
  HOME_REGISTER_HREF,
  HomeEditorialGrid,
  HomeFooter,
  HomeHeader,
  HomeSearchForm,
  resolveSafeEventImageSrc,
} from "@/components/catalog";
import type { PublicEventSummary } from "@/shared/contracts/catalog";

const routerPushMock = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: routerPushMock }),
}));

function makeEvent(overrides?: Partial<PublicEventSummary>): PublicEventSummary {
  return {
    id: "40000000-0000-4000-8000-000000000201",
    slug: "subida-najarra-sintetica",
    title: "Subida Sintética a La Najarra",
    discipline: "trail",
    status: "PUBLISHED",
    region: "Comunidad de Madrid",
    municipality: "Miraflores de la Sierra",
    locationName: "Área recreativa sintética",
    startsAtUtc: "2027-06-20T07:00:00Z",
    registrationClosesAtUtc: "2027-06-15T21:59:00Z",
    timezone: "Europe/Madrid",
    minTotalCents: 3150,
    currency: "EUR",
    minDistanceMeters: 15000,
    maxDistanceMeters: 15000,
    levels: ["AVANZADO"],
    totalRemainingSpots: 0,
    thumbnailMedia: null,
    organizationDisplayName: "Organización Sierra Test",
    isFavourite: false,
    ...overrides,
  };
}

describe("catalog-format helpers", () => {
  it("formats UTC timestamps explicitly in Europe/Madrid and handles invalid input safely", () => {
    const formatted = formatEventDateMadrid("2027-06-20T07:00:00Z");
    expect(formatted).toContain("09:00");
    expect(formatted).toContain("(Europe/Madrid)");
    expect(formatEventDateMadrid("not-a-date")).toBe("Fecha por confirmar (Europe/Madrid)");
  });

  it("formats distance values and ranges in Spanish kilometers", () => {
    expect(formatDistanceRangeLabel(10000, 10000)).toBe("10 km");
    expect(formatDistanceRangeLabel(10500, 21100)).toBe("10,5–21,1 km");
  });

  it("formats disciplines, levels and capacity states deterministically", () => {
    expect(formatDisciplineLabel("trail")).toBe("Trail");
    expect(formatDisciplineLabel("running")).toBe("Running");
    expect(formatLevelsLabel([])).toBe("Por definir");
    expect(formatLevelsLabel(["INICIACION", "MEDIO", "AVANZADO"])).toBe(
      "Iniciación / Medio / Avanzado",
    );
    expect(deriveCapacityState(0)).toBe("sold_out");
    expect(deriveCapacityState(1)).toBe("last_spot");
    expect(deriveCapacityState(12)).toBe("available");
  });

  it("accepts only safe same-origin image paths and builds returnTo favourite auth URL", () => {
    expect(resolveSafeEventImageSrc(null)).toBeUndefined();
    expect(resolveSafeEventImageSrc("events/demo.webp")).toBeUndefined();
    expect(resolveSafeEventImageSrc("https://evil.invalid/photo.png")).toBeUndefined();
    expect(resolveSafeEventImageSrc("//evil.invalid/photo.png")).toBeUndefined();
    expect(resolveSafeEventImageSrc("/events/../secret.png")).toBeUndefined();
    expect(resolveSafeEventImageSrc("/events\\secret.png")).toBeUndefined();
    expect(resolveSafeEventImageSrc("/brand/oak-logo.svg")).toBe("/brand/oak-logo.svg");

    const href = buildFavouriteAuthReturnHref("40000000-0000-4000-8000-000000000201");
    expect(href).toBe(
      "/entrar?returnTo=%2Fexplorar%3Fintent%3Dfav%26eventId%3D40000000-0000-4000-8000-000000000201",
    );
  });
});

describe("Home catalog UI components", () => {
  beforeEach(() => {
    routerPushMock.mockReset();
  });

  afterEach(() => {
    cleanup();
  });

  it("renders HomeHeader with canonical 4 links, active Inicio state and auth returnTo=/", () => {
    render(<HomeHeader />);

    const nav = screen.getByRole("navigation", { name: "Navegación principal" });
    expect(within(nav).getByRole("link", { name: "Inicio" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(within(nav).getByRole("link", { name: "Explorar" })).toHaveAttribute(
      "href",
      "/explorar",
    );
    expect(within(nav).getByRole("link", { name: "Mis retos" })).toHaveAttribute(
      "href",
      "/mis-retos",
    );
    expect(within(nav).getByRole("link", { name: "Trayectoria" })).toHaveAttribute(
      "href",
      "/trayectoria",
    );

    expect(screen.getByRole("link", { name: "Entrar" })).toHaveAttribute("href", HOME_LOGIN_HREF);
    expect(screen.getByRole("link", { name: "Crear cuenta" })).toHaveAttribute(
      "href",
      HOME_REGISTER_HREF,
    );
    expect(screen.queryByRole("link", { name: /soporte/i })).toBeNull();
  });

  it("renders HomeSearchForm with GET /explorar, persistent label, discipline select and quick links", () => {
    render(<HomeSearchForm />);

    const form = screen.getByRole("search", {
      name: "Buscar retos deportivos en la Comunidad de Madrid",
    });
    expect(form).toHaveAttribute("action", "/explorar");
    expect(form).toHaveAttribute("method", "get");

    const input = screen.getByLabelText("Buscar por nombre o localidad de Madrid");
    expect(input).toHaveAttribute("type", "search");
    expect(input).toHaveAttribute("name", "q");

    const select = screen.getByLabelText("Disciplina");
    expect(select).toHaveAttribute("name", "disciplina");

    expect(screen.getByRole("button", { name: "Buscar retos" })).toHaveAttribute("type", "submit");
    expect(screen.getByRole("link", { name: "Trail" })).toHaveAttribute(
      "href",
      "/explorar?disciplina=trail",
    );
    expect(screen.getByRole("link", { name: "Running" })).toHaveAttribute(
      "href",
      "/explorar?disciplina=running",
    );
    expect(screen.getByRole("link", { name: "Ver todos los retos" })).toHaveAttribute(
      "href",
      "/explorar",
    );
  });

  it("renders HomeEditorialGrid with SVG fallback, safe image alt and keyboard-accessible auth redirect on favourite toggle", async () => {
    const user = userEvent.setup();
    render(
      <HomeEditorialGrid
        items={[
          makeEvent(),
          makeEvent({
            id: "40000000-0000-4000-8000-000000000202",
            slug: "carrera-con-imagen-local",
            title: "Carrera Urbana con Imagen",
            discipline: "running",
            totalRemainingSpots: 18,
            thumbnailMedia: {
              id: "50000000-0000-4000-8000-000000000001",
              sortOrder: 0,
              storagePath: "/brand/topography-pattern.svg",
              mimeType: "image/png",
              sizeBytes: 1200,
              widthPx: 400,
              heightPx: 240,
              exifStripped: true,
              isDecorative: false,
              altText: "Trazado topográfico ilustrativo de la prueba",
              rightsOwner: "OAK Test",
              provenanceNote: "SVG interno de prueba",
            },
          }),
          makeEvent({
            id: "40000000-0000-4000-8000-000000000203",
            slug: "carrera-media-decorativa",
            title: "Carrera con Imagen Decorativa",
            totalRemainingSpots: 5,
            thumbnailMedia: {
              id: "50000000-0000-4000-8000-000000000002",
              sortOrder: 0,
              storagePath: "/brand/topography-pattern.svg",
              mimeType: "image/png",
              sizeBytes: 1200,
              widthPx: 400,
              heightPx: 240,
              exifStripped: true,
              isDecorative: true,
              altText: "",
              rightsOwner: "OAK Test",
              provenanceNote: "SVG decorativo de prueba",
            },
          }),
        ]}
      />,
    );

    expect(screen.getByText("Plazas agotadas")).toBeInTheDocument();
    expect(screen.getByText("18 plazas disponibles")).toBeInTheDocument();
    expect(screen.getByAltText("Trazado topográfico ilustrativo de la prueba")).toBeInTheDocument();

    const favButton = screen.getByRole("button", {
      name: "Guardar Subida Sintética a La Najarra en favoritos",
    });
    favButton.focus();
    expect(favButton).toHaveFocus();
    await user.keyboard("{Enter}");

    expect(routerPushMock).toHaveBeenCalledWith(
      "/entrar?returnTo=%2Fexplorar%3Fintent%3Dfav%26eventId%3D40000000-0000-4000-8000-000000000201",
    );
  });

  it("renders HomeFooter with Spanish institutional links and OAK signature", () => {
    render(<HomeFooter />);

    const footer = screen.getByRole("contentinfo");
    expect(footer).toHaveTextContent("Overcome. Achieve. Keep going.");
    expect(footer).toHaveTextContent("Europe/Madrid");
    expect(within(footer).getByRole("link", { name: "Explorar retos" })).toHaveAttribute(
      "href",
      "/explorar",
    );
    expect(within(footer).getByRole("link", { name: "Entrar" })).toHaveAttribute(
      "href",
      HOME_LOGIN_HREF,
    );
    expect(within(footer).queryByRole("link", { name: /soporte/i })).toBeNull();
  });
});
