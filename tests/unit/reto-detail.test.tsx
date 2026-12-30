import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildRetoDetailPageTitle,
  buildRetoFavouriteAuthReturnHref,
  buildRetoLoginHref,
  buildRetoRegisterHref,
  EXPLORAR_LOGIN_HREF,
  formatDistanceKm,
  formatElevationGain,
  formatEventStatusBadge,
  formatRegistrationBlockedCopy,
  formatTimeLimitMinutes,
  formatTotalPriceLabel,
  getStartingActivePriceCents,
  RETO_DETAIL_FALLBACK_TITLE,
  RETO_DETAIL_NOT_FOUND_TITLE,
  resolveModalityCapacityBadgeState,
  resolveSafeDetailMediaList,
  RetoDetailCtaPanel,
  RetoDetailHero,
  RetoDetailModalities,
  RetoDetailPolicies,
} from "@/components/catalog";
import { CatalogDomainError } from "@/modules/catalog";
import { validateSafeInternalReturnTo } from "@/modules/identity/domain/return-to";
import type {
  EventMediaDto,
  PublicEventDetail,
  PublicModalityDto,
} from "@/shared/contracts/catalog";
import { assertNoBannedMockData } from "../../data/fixtures/schema";

const getPublicEventDetailMock = vi.fn();
const routerPushMock = vi.fn();
const notFoundMock = vi.fn(() => {
  throw new Error("NEXT_NOT_FOUND");
});

vi.mock("next/navigation", () => ({
  notFound: () => notFoundMock(),
  useRouter: () => ({ push: routerPushMock }),
}));

vi.mock("@/modules/catalog", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/modules/catalog")>();
  return {
    ...actual,
    createPgCatalogRepository: () => ({ getPublicEventDetailBySlug: vi.fn() }),
    getDefaultCatalogRateLimiter: () => ({ check: vi.fn() }),
    getPublicEventDetail: (...args: unknown[]) => getPublicEventDetailMock(...args),
  };
});

import RetoNotFoundPage from "@/app/retos/[slug]/not-found";
import RetoDetailPage, {
  dynamic,
  generateMetadata,
  loadPublicEventDetail,
} from "@/app/retos/[slug]/page";

function makeMedia(overrides?: Partial<EventMediaDto>): EventMediaDto {
  return {
    id: "50000000-0000-4000-8000-000000000001",
    sortOrder: 0,
    storagePath: "/images/cercedilla-main.webp",
    mimeType: "image/webp",
    sizeBytes: 120000,
    widthPx: 1280,
    heightPx: 720,
    exifStripped: true,
    isDecorative: false,
    altText: "Corredores en sendero de Cercedilla",
    rightsOwner: "OAK Sintético",
    provenanceNote: "Recurso de prueba sintético",
    ...overrides,
  };
}

function makeModality(overrides?: Partial<PublicModalityDto>): PublicModalityDto {
  const activeTier = {
    id: "60000000-0000-4000-8000-000000000001",
    label: "Tarifa ordinaria",
    amountCents: 2500,
    managementFeeCents: 250,
    totalCents: 2750,
    currency: "EUR" as const,
    validFromUtc: "2027-01-01T00:00:00Z",
    validUntilUtc: "2027-07-05T21:59:00Z",
    maxQuantity: 100,
    isCurrentlyActive: true,
  };
  return {
    id: "70000000-0000-4000-8000-000000000001",
    name: "Recorrido Largo 24K",
    distanceMeters: 24500,
    elevationGainMeters: 1250,
    level: "AVANZADO",
    timeLimitMinutes: 270,
    capacityLimit: 120,
    reservedCount: 100,
    remainingSpots: 20,
    availabilityState: "AVAILABLE",
    activePriceTier: activeTier,
    priceTiers: [
      {
        id: "60000000-0000-4000-8000-000000000000",
        label: "Tarifa anticipada",
        amountCents: 2000,
        managementFeeCents: 200,
        totalCents: 2200,
        currency: "EUR",
        validFromUtc: "2026-11-01T00:00:00Z",
        validUntilUtc: "2026-12-31T22:59:00Z",
        maxQuantity: 50,
        isCurrentlyActive: false,
      },
      activeTier,
    ],
    ...overrides,
  };
}

function makeDetail(overrides?: Partial<PublicEventDetail>): PublicEventDetail {
  return {
    id: "40000000-0000-4000-8000-000000000301",
    slug: "travesia-cercedilla-test",
    title: "Travesía de Cercedilla",
    discipline: "trail",
    status: "PUBLISHED",
    region: "Comunidad de Madrid",
    municipality: "Cercedilla",
    locationName: "Estación de Cercedilla",
    startsAtUtc: "2027-07-10T07:00:00Z",
    registrationClosesAtUtc: "2027-07-05T21:59:00Z",
    timezone: "Europe/Madrid",
    regulationSummary: "Material obligatorio básico y respeto al entorno del Parque Nacional.",
    cancellationPolicySummary: "Reembolso del 80 % hasta 15 días antes de la salida.",
    publicContactEmail: "contacto-cercedilla@example.invalid",
    organization: {
      id: "10000000-0000-4000-8000-000000000001",
      slug: "club-sierra-sintetica",
      displayName: "Club Sierra Sintética",
      municipality: "Cercedilla",
    },
    modalities: [makeModality()],
    media: [],
    canRegister: true,
    registrationBlockedReason: null,
    isFavourite: false,
    ...overrides,
  };
}

beforeEach(() => {
  getPublicEventDetailMock.mockReset();
  notFoundMock.mockClear();
});

afterEach(() => {
  cleanup();
});

describe("catalog-format /retos/[slug] helpers", () => {
  it("builds page titles and SEC-CTRL-10 compliant returnTo hrefs", () => {
    expect(buildRetoDetailPageTitle("Travesía de Cercedilla", "Cercedilla")).toBe(
      "Travesía de Cercedilla (Cercedilla) | OAK",
    );

    const loginHref = buildRetoLoginHref("travesia-cercedilla-test");
    expect(loginHref).toBe("/entrar?returnTo=%2Fretos%2Ftravesia-cercedilla-test");
    const loginReturnTo = new URL(loginHref, "https://oak.example.invalid").searchParams.get(
      "returnTo",
    );
    expect(validateSafeInternalReturnTo(loginReturnTo)).toEqual({
      valid: true,
      value: "/retos/travesia-cercedilla-test",
    });

    const registerHref = buildRetoRegisterHref("40000000-0000-4000-8000-000000000301");
    expect(registerHref).toBe(
      "/entrar?returnTo=%2Finscripciones%2F40000000-0000-4000-8000-000000000301%2Fmodalidad",
    );
    const registerReturnTo = new URL(registerHref, "https://oak.example.invalid").searchParams.get(
      "returnTo",
    );
    expect(validateSafeInternalReturnTo(registerReturnTo)).toEqual({
      valid: true,
      value: "/inscripciones/40000000-0000-4000-8000-000000000301/modalidad",
    });

    const authRegisterHref = buildRetoRegisterHref("40000000-0000-4000-8000-000000000301", true);
    expect(authRegisterHref).toBe("/inscripciones/40000000-0000-4000-8000-000000000301/modalidad");

    const favHref = buildRetoFavouriteAuthReturnHref("travesia-cercedilla-test");
    expect(favHref).toBe("/entrar?returnTo=%2Fretos%2Ftravesia-cercedilla-test%3Fintent%3Dfav");
    const favReturnTo = new URL(favHref, "https://oak.example.invalid").searchParams.get(
      "returnTo",
    );
    expect(validateSafeInternalReturnTo(favReturnTo)).toEqual({
      valid: true,
      value: "/retos/travesia-cercedilla-test?intent=fav",
    });
  });

  it("formats distance, elevation, time limits and EUR minor units deterministically", () => {
    expect(formatDistanceKm(24500)).toBe("24,5 km");
    expect(formatDistanceKm(10000)).toBe("10 km");
    expect(formatElevationGain(0)).toBe("0 m");
    expect(formatElevationGain(1250)).toBe("+1250 m");
    expect(formatElevationGain(850)).toBe("+850 m");
    expect(formatTimeLimitMinutes(45)).toBe("45 min");
    expect(formatTimeLimitMinutes(120)).toBe("2 h");
    expect(formatTimeLimitMinutes(270)).toBe("4 h 30 min");
    expect(formatTotalPriceLabel(0)).toBe("Gratuita (0,00 EUR)");
    expect(formatTotalPriceLabel(2750)).toBe("27,50 EUR");
  });

  it("maps event status badges, modality capacity states and blocked reasons", () => {
    expect(formatEventStatusBadge("PUBLISHED")).toEqual({ tone: "success", label: "Publicada" });
    expect(formatEventStatusBadge("CLOSED")).toEqual({
      tone: "disabled",
      label: "Inscripciones cerradas",
    });
    expect(formatEventStatusBadge("CANCELLED")).toEqual({
      tone: "danger",
      label: "Prueba cancelada",
    });
    expect(formatEventStatusBadge("COMPLETED")).toEqual({
      tone: "info",
      label: "Prueba finalizada",
    });

    expect(resolveModalityCapacityBadgeState("PUBLISHED", "AVAILABLE")).toBe("available");
    expect(resolveModalityCapacityBadgeState("PUBLISHED", "LAST_SPOT")).toBe("last_spot");
    expect(resolveModalityCapacityBadgeState("PUBLISHED", "SOLD_OUT")).toBe("sold_out");
    expect(resolveModalityCapacityBadgeState("CLOSED", "AVAILABLE")).toBe("closed");
    expect(resolveModalityCapacityBadgeState("COMPLETED", "AVAILABLE")).toBe("closed");
    expect(resolveModalityCapacityBadgeState("CANCELLED", "AVAILABLE")).toBe("cancelled");

    expect(formatRegistrationBlockedCopy("EVENT_CLOSED").title).toBe("Inscripciones cerradas");
    expect(formatRegistrationBlockedCopy("EVENT_CANCELLED").tone).toBe("danger");
    expect(formatRegistrationBlockedCopy("EVENT_COMPLETED").tone).toBe("info");
    expect(formatRegistrationBlockedCopy("REGISTRATION_DEADLINE_PASSED").title).toBe(
      "Plazo de inscripción finalizado",
    );
    expect(formatRegistrationBlockedCopy("CAPACITY_EXHAUSTED").title).toBe("Plazas agotadas");
    expect(formatRegistrationBlockedCopy(null).title).toBe("Inscripción no disponible");
  });

  it("computes starting active price and filters unsafe media paths cleanly", () => {
    const noActive = makeModality({
      id: "70000000-0000-4000-8000-000000000002",
      activePriceTier: null,
    });
    expect(getStartingActivePriceCents([noActive])).toBeNull();

    const paid = makeModality({
      activePriceTier: { ...makeModality().activePriceTier!, totalCents: 3500 },
    });
    const cheaper = makeModality({
      id: "70000000-0000-4000-8000-000000000003",
      activePriceTier: { ...makeModality().activePriceTier!, totalCents: 1800 },
    });
    expect(getStartingActivePriceCents([noActive, paid, cheaper])).toBe(1800);

    const media = resolveSafeDetailMediaList([
      makeMedia({
        id: "50000000-0000-4000-8000-000000000002",
        sortOrder: 2,
        isDecorative: true,
        altText: "Ignorar",
        storagePath: "/images/gallery.webp",
      }),
      makeMedia({
        id: "50000000-0000-4000-8000-000000000003",
        sortOrder: 1,
        storagePath: "https://evil.invalid/a.webp",
      }),
      makeMedia({
        id: "50000000-0000-4000-8000-000000000004",
        sortOrder: 0,
        storagePath: "/images/hero.webp",
        altText: "Salida en montaña",
      }),
    ]);
    expect(media).toHaveLength(2);
    expect(media[0]).toMatchObject({ src: "/images/hero.webp", alt: "Salida en montaña" });
    expect(media[1]).toMatchObject({ src: "/images/gallery.webp", alt: "" });
  });
});

describe("RetoDetail components", () => {
  it("renders RetoDetailHero with topographic fallback when no safe media exists", () => {
    const detail = makeDetail({ media: [makeMedia({ storagePath: "//cdn.invalid/x.webp" })] });
    render(<RetoDetailHero detail={detail} />);

    expect(
      screen.getByRole("heading", { level: 1, name: "Travesía de Cercedilla" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Trail")).toBeInTheDocument();
    expect(screen.getByText("Publicada")).toBeInTheDocument();
    expect(screen.getByText(/Cercedilla · Estación de Cercedilla/)).toBeInTheDocument();
    expect(screen.getByText("Club Sierra Sintética")).toBeInTheDocument();
    expect(screen.getByText("contacto-cercedilla@example.invalid")).toBeInTheDocument();
    expect(screen.getAllByText(/\(Europe\/Madrid\)/)).toHaveLength(2);
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
  });

  it("renders valid <dl> semantics with direct DIV groups containing only DT and DD (DEF-P3-009-02)", () => {
    const { container } = render(<RetoDetailHero detail={makeDetail()} />);
    const lists = container.querySelectorAll("dl");
    expect(lists).toHaveLength(1);

    const dl = lists[0]!;
    expect(dl.querySelectorAll(":scope > svg")).toHaveLength(0);

    const groups = Array.from(dl.children);
    expect(groups).toHaveLength(5);

    const expectedLabels = [
      "Inicio del reto",
      "Cierre de inscripciones",
      "Ubicación",
      "Organización",
      "Correo de contacto público",
    ] as const;

    for (const [index, group] of groups.entries()) {
      expect(group.tagName).toBe("DIV");
      expect(group.querySelectorAll(":scope > svg")).toHaveLength(0);
      expect(group.querySelectorAll(":scope > div")).toHaveLength(0);

      const groupChildren = Array.from(group.children);
      expect(groupChildren.every((el) => el.tagName === "DT" || el.tagName === "DD")).toBe(true);

      const dts = group.querySelectorAll(":scope > dt");
      const dds = group.querySelectorAll(":scope > dd");
      const expectedLabel = expectedLabels.at(index);
      expect(expectedLabel).toBeDefined();
      expect(dts).toHaveLength(1);
      expect(dds.length).toBeGreaterThanOrEqual(1);
      expect(dts[0]).toHaveTextContent(expectedLabel ?? "");
      expect(dts[0]?.querySelector("svg")).not.toBeNull();
    }
  });

  it("renders primary and gallery media respecting decorative alt semantics", () => {
    const detail = makeDetail({
      discipline: "running",
      media: [
        makeMedia({
          id: "50000000-0000-4000-8000-000000000010",
          sortOrder: 1,
          isDecorative: true,
          altText: "Debe quedar vacío",
          storagePath: "/images/extra.webp",
        }),
        makeMedia({
          id: "50000000-0000-4000-8000-000000000011",
          sortOrder: 0,
          isDecorative: false,
          altText: "Meta en la plaza",
          storagePath: "/images/main.webp",
        }),
      ],
    });
    const { container } = render(<RetoDetailHero detail={detail} />);

    expect(screen.getByText("Running")).toBeInTheDocument();
    const images = container.querySelectorAll("img");
    expect(images).toHaveLength(2);
    expect(images[0]).toHaveAttribute("alt", "Meta en la plaza");
    expect(images[1]).toHaveAttribute("alt", "");
    expect(screen.getByRole("list", { name: "Imágenes adicionales del reto" })).toBeInTheDocument();
  });

  it("renders modalities with price tiers, free modality, missing active tier and closed state", () => {
    const freeModality = makeModality({
      id: "70000000-0000-4000-8000-000000000020",
      name: "Marcha Familiar 6K",
      distanceMeters: 6000,
      elevationGainMeters: 0,
      level: "INICIACION",
      timeLimitMinutes: 90,
      remainingSpots: 1,
      availabilityState: "LAST_SPOT",
      activePriceTier: {
        id: "60000000-0000-4000-8000-000000000020",
        label: "General gratuita",
        amountCents: 0,
        managementFeeCents: 0,
        totalCents: 0,
        currency: "EUR",
        validFromUtc: "2027-01-01T00:00:00Z",
        validUntilUtc: "2027-07-05T21:59:00Z",
        maxQuantity: 80,
        isCurrentlyActive: true,
      },
      priceTiers: [
        {
          id: "60000000-0000-4000-8000-000000000020",
          label: "General gratuita",
          amountCents: 0,
          managementFeeCents: 0,
          totalCents: 0,
          currency: "EUR",
          validFromUtc: "2027-01-01T00:00:00Z",
          validUntilUtc: "2027-07-05T21:59:00Z",
          maxQuantity: 80,
          isCurrentlyActive: true,
        },
      ],
    });
    const noActiveModality = makeModality({
      id: "70000000-0000-4000-8000-000000000021",
      name: "Media Montaña 15K",
      level: "MEDIO",
      remainingSpots: 0,
      availabilityState: "SOLD_OUT",
      activePriceTier: null,
    });

    const { rerender } = render(
      <RetoDetailModalities
        eventStatus="PUBLISHED"
        modalities={[makeModality(), freeModality, noActiveModality]}
      />,
    );

    expect(screen.getByText("Recorrido Largo 24K")).toBeInTheDocument();
    expect(screen.getByText("Marcha Familiar 6K")).toBeInTheDocument();
    expect(screen.getByText("Última plaza disponible")).toBeInTheDocument();
    expect(screen.getByText("Plazas agotadas")).toBeInTheDocument();
    expect(screen.getAllByText("Gratuita (0,00 EUR)").length).toBeGreaterThanOrEqual(2);
    expect(
      screen.getByText("No hay ningún tramo de tarifa activo en este momento."),
    ).toBeInTheDocument();
    expect(screen.getAllByText("Tramo activo").length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText("Fuera de plazo").length).toBeGreaterThanOrEqual(1);

    rerender(<RetoDetailModalities eventStatus="CLOSED" modalities={[makeModality()]} />);
    expect(screen.getByText("Inscripciones cerradas")).toBeInTheDocument();
    expect(screen.getByText("Cupo total: 120")).toBeInTheDocument();
    expect(screen.queryByText("20 plazas disponibles")).not.toBeInTheDocument();
  });

  it("renders RetoDetailPolicies with real summaries and empty fallbacks", () => {
    const { rerender } = render(<RetoDetailPolicies detail={makeDetail()} />);
    expect(screen.getByText(/Material obligatorio básico/)).toBeInTheDocument();
    expect(screen.getByText(/Reembolso del 80 %/)).toBeInTheDocument();
    expect(screen.getByText("contacto-cercedilla@example.invalid")).toBeInTheDocument();

    rerender(
      <RetoDetailPolicies
        detail={makeDetail({ regulationSummary: "   ", cancellationPolicySummary: "" })}
      />,
    );
    expect(
      screen.getByText("La organización no ha publicado un resumen adicional del reglamento."),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "Consulta la política de cancelación y reembolsos directamente con la organización.",
      ),
    ).toBeInTheDocument();
  });

  it("renders enabled CTA for open events and disabled blocked alerts for all reasons", () => {
    const { rerender } = render(<RetoDetailCtaPanel detail={makeDetail()} />);
    const ctaLink = screen.getByRole("link", { name: "Iniciar inscripción" });
    expect(ctaLink).toHaveAttribute(
      "href",
      "/entrar?returnTo=%2Finscripciones%2F40000000-0000-4000-8000-000000000301%2Fmodalidad",
    );
    expect(ctaLink.className).toContain("min-h-[48px]");
    expect(screen.getByText("Desde 27,50 EUR")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Guardar reto" })).toHaveAttribute(
      "href",
      "/entrar?returnTo=%2Fretos%2Ftravesia-cercedilla-test%3Fintent%3Dfav",
    );

    rerender(<RetoDetailCtaPanel detail={makeDetail()} isAuthenticated canManageFavourites />);
    expect(screen.getByRole("link", { name: "Iniciar inscripción" })).toHaveAttribute(
      "href",
      "/inscripciones/40000000-0000-4000-8000-000000000301/modalidad",
    );

    rerender(
      <RetoDetailCtaPanel detail={makeDetail()} isAuthenticated canManageFavourites={false} />,
    );
    expect(screen.queryByRole("link", { name: "Iniciar inscripción" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Inscripción no disponible" })).toBeDisabled();
    expect(
      screen.getByText("Inscripción no disponible para cuentas de administración"),
    ).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();

    rerender(
      <RetoDetailCtaPanel
        detail={makeDetail({
          modalities: [
            makeModality({
              activePriceTier: {
                ...makeModality().activePriceTier!,
                amountCents: 0,
                managementFeeCents: 0,
                totalCents: 0,
              },
            }),
          ],
        })}
      />,
    );
    expect(screen.getByText("Gratuita (0,00 EUR)")).toBeInTheDocument();

    rerender(
      <RetoDetailCtaPanel
        detail={makeDetail({
          modalities: [makeModality({ activePriceTier: null })],
        })}
      />,
    );
    expect(screen.getByText("Sin tramo activo")).toBeInTheDocument();

    const blockedCases = [
      { reason: "EVENT_CLOSED", title: "Inscripciones cerradas" },
      { reason: "EVENT_CANCELLED", title: "Prueba cancelada" },
      { reason: "EVENT_COMPLETED", title: "Prueba finalizada" },
      { reason: "REGISTRATION_DEADLINE_PASSED", title: "Plazo de inscripción finalizado" },
      { reason: "CAPACITY_EXHAUSTED", title: "Plazas agotadas" },
      { reason: null, title: "Inscripción no disponible" },
    ] as const;

    for (const testCase of blockedCases) {
      rerender(
        <RetoDetailCtaPanel
          detail={makeDetail({
            canRegister: false,
            registrationBlockedReason: testCase.reason,
          })}
        />,
      );
      expect(screen.queryByRole("link", { name: "Iniciar inscripción" })).not.toBeInTheDocument();
      const disabledBtn = screen.getByRole("button", { name: "Inscripción no disponible" });
      expect(disabledBtn).toBeDisabled();
      expect(screen.getAllByText(testCase.title).length).toBeGreaterThanOrEqual(1);
      expect(screen.getByRole("link", { name: "Explorar otros retos" })).toHaveAttribute(
        "href",
        "/explorar",
      );
    }
  });
});

describe("RetoDetailPage SSR route & not-found", () => {
  it("exports force-dynamic and resolves metadata for ready, 404 and error states", async () => {
    expect(dynamic).toBe("force-dynamic");

    getPublicEventDetailMock.mockResolvedValueOnce(makeDetail());
    const readyMeta = await generateMetadata({
      params: Promise.resolve({ slug: "travesia-cercedilla-test" }),
    });
    expect(readyMeta.title).toBe("Travesía de Cercedilla (Cercedilla) | OAK");

    getPublicEventDetailMock.mockRejectedValueOnce(
      new CatalogDomainError({
        code: "NOT_FOUND",
        httpStatus: 404,
        messageKey: "oak.errors.resource.notFound",
        userMessageEs: "No encontrado",
      }),
    );
    const notFoundMeta = await generateMetadata({
      params: Promise.resolve({ slug: "no-existe" }),
    });
    expect(notFoundMeta.title).toBe(RETO_DETAIL_NOT_FOUND_TITLE);

    getPublicEventDetailMock.mockRejectedValueOnce(new Error("db down"));
    const errorMeta = await generateMetadata({
      params: Promise.resolve({ slug: "travesia-cercedilla-test" }),
    });
    expect(errorMeta.title).toBe(RETO_DETAIL_FALLBACK_TITLE);
  });

  it("renders full event detail page with single <h1>, accessible landmarks and zero banned data", async () => {
    const detail = makeDetail();
    getPublicEventDetailMock.mockResolvedValueOnce(detail);

    const view = await RetoDetailPage({
      params: Promise.resolve({ slug: detail.slug }),
    });
    const { container } = render(view);

    expect(getPublicEventDetailMock).toHaveBeenCalledWith(
      detail.slug,
      expect.objectContaining({
        clientIp: "ssr-reto-detail",
        enforceRateLimit: false,
        actor: expect.objectContaining({ authenticated: false }),
      }),
    );

    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    const breadcrumb = screen.getByRole("navigation", { name: "Ruta de migas de pan" });
    expect(within(breadcrumb).getByRole("link", { name: "Inicio" })).toHaveAttribute("href", "/");
    expect(within(breadcrumb).getByRole("link", { name: "Explorar" })).toHaveAttribute(
      "href",
      "/explorar",
    );
    expect(within(breadcrumb).getByText(detail.title)).toHaveAttribute("aria-current", "page");

    const text = container.textContent ?? "";
    expect(() => assertNoBannedMockData(text)).not.toThrow();
    expect(text.toLowerCase()).not.toContain("lorem ipsum");
    expect(text).not.toContain("/soporte");
    expect(container.innerHTML).not.toMatch(/#ffffff|#000000|fonts\.googleapis/i);
  });

  it("calls notFound() on CatalogDomainError 404 and renders OAK not-found page with single <h1>", async () => {
    getPublicEventDetailMock.mockRejectedValueOnce(
      new CatalogDomainError({
        code: "NOT_FOUND",
        httpStatus: 404,
        messageKey: "oak.errors.resource.notFound",
        userMessageEs: "No encontrado",
      }),
    );

    await expect(
      RetoDetailPage({ params: Promise.resolve({ slug: "borrador-privado" }) }),
    ).rejects.toThrow("NEXT_NOT_FOUND");
    expect(notFoundMock).toHaveBeenCalledTimes(1);

    render(<RetoNotFoundPage />);
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(
      screen.getByRole("heading", { level: 1, name: "No hemos encontrado este reto" }),
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole("main")).getByRole("link", { name: "Explorar retos" }),
    ).toHaveAttribute("href", "/explorar");
  });

  it("degrades safely to StateShell error without leaking internals or reflecting unvalidated slug", async () => {
    getPublicEventDetailMock.mockRejectedValueOnce(new Error("SENSITIVE_DB_PASSWORD_LEAK"));
    const directResult = await loadPublicEventDetail("slug-invalido!");
    expect(directResult).toEqual({ status: "error" });

    getPublicEventDetailMock.mockRejectedValueOnce(
      new CatalogDomainError({
        code: "INTERNAL_ERROR",
        httpStatus: 500,
        messageKey: "oak.errors.internal",
        userMessageEs: "Fallo interno",
      }),
    );
    const view = await RetoDetailPage({
      params: Promise.resolve({ slug: "javascript:alert(1)" }),
    });
    const { container } = render(view);

    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(screen.getByText("No hemos podido cargar este reto")).toBeInTheDocument();
    expect(container.textContent).not.toContain("SENSITIVE_DB_PASSWORD_LEAK");
    const loginLinks = screen.getAllByRole("link", { name: "Entrar" });
    for (const link of loginLinks) {
      expect(link).toHaveAttribute("href", EXPLORAR_LOGIN_HREF);
    }
  });
});
