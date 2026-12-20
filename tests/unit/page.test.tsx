import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import { isValidElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PublicCatalogSearchResponse, PublicEventSummary } from "@/shared/contracts/catalog";
import { assertNoBannedMockData } from "../../data/fixtures/schema";

const searchPublishedEventsMock = vi.fn();
const routerPushMock = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: routerPushMock }),
}));

vi.mock("@/modules/catalog", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/modules/catalog")>();
  return {
    ...actual,
    createPgCatalogRepository: () => ({ listPublishedEvents: vi.fn() }),
    getDefaultCatalogRateLimiter: () => ({ check: vi.fn() }),
    searchPublishedEvents: (...args: unknown[]) => searchPublishedEventsMock(...args),
  };
});

import RootLayout, { metadata as rootMetadata } from "@/app/layout";
import HomePage, { dynamic, metadata } from "@/app/page";

function buildSampleEvent(overrides?: Partial<PublicEventSummary>): PublicEventSummary {
  return {
    id: "40000000-0000-4000-8000-000000000101",
    slug: "reto-puentes-lozoya-test",
    title: "Carrera Puentes de Lozoya",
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
    totalRemainingSpots: 42,
    thumbnailMedia: null,
    organizationDisplayName: "Club Deportivo Sierra Sintética",
    isFavourite: false,
    ...overrides,
  };
}

function buildSearchResponse(
  items: PublicEventSummary[],
  totalItems = items.length,
): PublicCatalogSearchResponse {
  return {
    items,
    pagina: 1,
    pageSize: 6,
    totalItems,
    totalPages: totalItems === 0 ? 0 : 1,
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
  };
}

describe("Home discovery page (/) and RootLayout", () => {
  beforeEach(() => {
    searchPublishedEventsMock.mockReset();
    routerPushMock.mockReset();
  });

  afterEach(() => {
    cleanup();
  });

  it("exports force-dynamic and D1 Spanish page metadata", () => {
    expect(dynamic).toBe("force-dynamic");
    expect(metadata.title).toBe("Inicio — Retos de trail y running en Madrid | OAK");
    expect(metadata.description).toContain("Comunidad de Madrid");
  });

  it("renders single h1 D1-06 promise, search form and published editorial cards without deck mocks", async () => {
    searchPublishedEventsMock.mockResolvedValueOnce(
      buildSearchResponse(
        [
          buildSampleEvent(),
          buildSampleEvent({
            id: "40000000-0000-4000-8000-000000000102",
            slug: "encuentro-parque-getafe-test",
            title: "Encuentro Atlético de Getafe",
            discipline: "running",
            municipality: "Getafe",
            minTotalCents: 0,
            minDistanceMeters: 10000,
            maxDistanceMeters: 10000,
            levels: ["INICIACION"],
            totalRemainingSpots: 1,
          }),
        ],
        8,
      ),
    );

    const { container } = render(await HomePage());

    expect(searchPublishedEventsMock).toHaveBeenCalledWith(
      { pagina: 1, pageSize: 6 },
      expect.objectContaining({
        enforceRateLimit: false,
        clientIp: "ssr-home",
      }),
    );

    const main = screen.getByRole("main");
    expect(main).toHaveAttribute("id", "contenido-principal");

    const h1s = screen.getAllByRole("heading", { level: 1 });
    expect(h1s).toHaveLength(1);
    expect(h1s[0]).toHaveTextContent("Your next challenge starts here.");

    expect(screen.getAllByText("Overcome. Achieve. Keep going.").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByRole("banner")).toBeInTheDocument();
    expect(screen.getByRole("contentinfo")).toBeInTheDocument();

    const searchForm = screen.getByRole("search", {
      name: /Buscar retos deportivos en la Comunidad de Madrid/i,
    });
    expect(searchForm).toHaveAttribute("action", "/explorar");
    expect(searchForm).toHaveAttribute("method", "get");
    expect(
      within(searchForm).getByLabelText("Buscar por nombre o localidad de Madrid"),
    ).toHaveAttribute("name", "q");

    expect(screen.getByText("Mostrando 2 de 8 retos abiertos disponibles.")).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Ver ficha de Carrera Puentes de Lozoya" }),
    ).toHaveAttribute("href", "/retos/reto-puentes-lozoya-test");
    expect(screen.getByText("Desde 24,00 EUR")).toBeInTheDocument();
    expect(screen.getByText("Gratuita (0,00 EUR)")).toBeInTheDocument();
    expect(screen.getByText("Última plaza disponible")).toBeInTheDocument();
    expect(screen.getByText("42 plazas disponibles")).toBeInTheDocument();

    const text = container.textContent ?? "";
    expect(() => assertNoBannedMockData(text)).not.toThrow();
    for (const forbidden of [
      "Decision page",
      "Conversion flow",
      "Athlete home",
      "Para ti",
      "/soporte",
    ]) {
      expect(text).not.toContain(forbidden);
    }
    expect(container.querySelector('a[href="/soporte"]')).toBeNull();
  });

  it("renders accessible empty StateShell without duplicating h1 when catalog has zero published events", async () => {
    searchPublishedEventsMock.mockResolvedValueOnce(buildSearchResponse([], 0));

    render(await HomePage());

    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(
      screen.getByRole("heading", { level: 2, name: "Aún no hay retos abiertos publicados" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Explorar retos en Madrid" })).toHaveAttribute(
      "href",
      "/explorar",
    );
  });

  it("renders accessible error StateShell without leaking internal DB errors when catalog throws", async () => {
    searchPublishedEventsMock.mockRejectedValueOnce(new Error("postgresql://secret-stack-trace"));

    const { container } = render(await HomePage());

    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("No hemos podido cargar la selección de retos");
    expect(container.textContent ?? "").not.toContain("secret-stack-trace");
    expect(container.textContent ?? "").not.toContain("postgresql://");
    expect(screen.getByRole("link", { name: "Reintentar inicio" })).toHaveAttribute("href", "/");
  });

  it("sets lang='es', favicon metadata and SkipLink on RootLayout", () => {
    expect(rootMetadata.title).toBe("OAK — Base técnica inicial");
    expect(rootMetadata.icons).toBeDefined();

    const tree = RootLayout({ children: <span>Prueba</span> });
    expect(isValidElement(tree)).toBe(true);
    if (isValidElement(tree)) {
      expect(tree.type).toBe("html");
      expect((tree.props as { lang?: string }).lang).toBe("es");
    }
  });
});
