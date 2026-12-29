import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { OrganizerEventPreview } from "@/shared/contracts/organizer-ops";

const mockPush = vi.fn();
const mockRefresh = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mockPush, refresh: mockRefresh }),
}));

import {
  ProEventChecklistSection,
  ProEventPublicPreview,
  toProEventPreviewData,
} from "@/components/pro";

const ORG_1 = "10000000-0000-4000-8000-000000000001";
const EVENT_1 = "40000000-0000-4000-8000-000000000001";
const AUDIT_1 = "90000000-0000-4000-8000-000000000001";

function transitionResponse(previousStatus: string, status: string): Response {
  return new Response(
    JSON.stringify({
      eventId: EVENT_1,
      previousStatus,
      status,
      auditLogId: AUDIT_1,
      transitionedAtUtc: "2026-12-29T10:30:00Z",
    }),
    { status: 200, headers: { "Content-Type": "application/json" } },
  );
}

const BASE_PREVIEW: OrganizerEventPreview = {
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
  regulationSummary: "Reglamento sintético.",
  cancellationPolicySummary: "Devolución hasta 14 días.",
  publicContactEmail: null,
  organization: {
    id: ORG_1,
    slug: "club-senderos-del-lozoya",
    displayName: "Club Deportivo Senderos del Lozoya",
    municipality: "Buitrago del Lozoya",
  },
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
        {
          id: "60000000-0000-4000-8000-000000000002",
          label: "Tardía",
          amountCents: 2900,
          managementFeeCents: 200,
          totalCents: 3100,
          currency: "EUR",
          validFromUtc: "2027-06-11T00:00:00Z",
          validUntilUtc: "2027-06-14T21:59:00Z",
          maxQuantity: 120,
          isCurrentlyActive: false,
        },
      ],
    },
  ],
  media: [
    {
      id: "70000000-0000-4000-8000-000000000002",
      sortOrder: 2,
      storagePath: "/brand/oak-mark.svg",
      mimeType: "image/webp",
      sizeBytes: 1024,
      widthPx: 800,
      heightPx: 450,
      exifStripped: true,
      isDecorative: false,
      altText: "Meta en la plaza",
      rightsOwner: "OAK",
      provenanceNote: "Sintético",
    },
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
      altText: "Salida en montaña",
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

describe("P5-006 lifecycle actions, checklist dynamic errors and public preview parity", () => {
  it("enforces ORG_VIEWER read-only mode and conditional public link visibility", () => {
    const { rerender, container } = render(
      <ProEventChecklistSection
        eventId={EVENT_1}
        eventSlug="trail-demo"
        eventStatus="DRAFT"
        canManageLifecycle={false}
        publishChecklist={{ isReadyToPublish: true, missingChecklistItems: [] }}
      />,
    );
    expect(screen.getByText("Acciones de ciclo de vida en solo lectura")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Publicar evento" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Cancelar evento" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Ver ficha pública" })).not.toBeInTheDocument();
    expect(container.querySelectorAll("[role='alert']")).toHaveLength(0);

    rerender(
      <ProEventChecklistSection
        eventId={EVENT_1}
        eventSlug="trail-demo"
        eventStatus="PUBLISHED"
        canManageLifecycle={false}
        publishChecklist={{ isReadyToPublish: true, missingChecklistItems: [] }}
      />,
    );
    expect(screen.getByRole("link", { name: "Ver ficha pública" })).toHaveAttribute(
      "href",
      "/retos/trail-demo",
    );
  });

  it("publishes a ready DRAFT without body/Content-Type, handles 422 dynamic checklist and prevents double submit", async () => {
    let resolvePublish!: (value: Response) => void;
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementationOnce(
      () =>
        new Promise<Response>((resolve) => {
          resolvePublish = resolve;
        }),
    );

    const { container } = render(
      <ProEventChecklistSection
        eventId={EVENT_1}
        eventSlug="trail-demo"
        eventStatus="DRAFT"
        canManageLifecycle={true}
        publishChecklist={{ isReadyToPublish: true, missingChecklistItems: [] }}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Publicar evento" }));
    const confirmBtn = screen.getByRole("button", { name: "Confirmar publicación de evento" });
    fireEvent.click(confirmBtn);
    fireEvent.click(confirmBtn);
    // Attempting Escape while in-flight must not close dialog
    fireEvent.keyDown(confirmBtn, { key: "Escape" });

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0]!;
    expect(url).toBe(`/api/v1/pro/events/${EVENT_1}/publish`);
    expect(init?.method).toBe("POST");
    expect(init?.body).toBeUndefined();
    expect((init?.headers as Record<string, string>)["Content-Type"]).toBeUndefined();
    expect(confirmBtn).toHaveAttribute("aria-busy", "true");

    resolvePublish(transitionResponse("DRAFT", "PUBLISHED"));
    await waitFor(() => expect(screen.getByText("Evento publicado")).toBeInTheDocument());
    expect(mockRefresh).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("link", { name: "Ver ficha pública" })).toHaveAttribute(
      "href",
      "/retos/trail-demo",
    );
    expect(container.querySelectorAll("[role='alert']")).toHaveLength(0);
    cleanup();

    // Dynamic 422 EVENT_PUBLISH_CHECKLIST_INCOMPLETE updates checklist with Revisar sección
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          code: "EVENT_PUBLISH_CHECKLIST_INCOMPLETE",
          userMessageEs: "Faltan requisitos obligatorios.",
          missingChecklistItems: [
            {
              itemKey: "regulation_summary",
              section: "reglamento",
              userMessageEs: "Añade un resumen del reglamento actualizado.",
            },
          ],
        }),
        { status: 422, headers: { "Content-Type": "application/json" } },
      ),
    );
    render(
      <ProEventChecklistSection
        eventId={EVENT_1}
        eventSlug="trail-demo"
        eventStatus="DRAFT"
        canManageLifecycle={true}
        publishChecklist={{ isReadyToPublish: true, missingChecklistItems: [] }}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Publicar evento" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirmar publicación de evento" }));
    await waitFor(() =>
      expect(screen.getByText("Faltan requisitos para publicar")).toBeInTheDocument(),
    );
    expect(screen.getByText("Añade un resumen del reglamento actualizado.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Revisar sección" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Publicar evento" })).toBeDisabled();
    expect(document.querySelectorAll("[role='alert']")).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Cerrar aviso" }));
    expect(screen.queryByText("Faltan requisitos para publicar")).not.toBeInTheDocument();
  });

  it("handles PUBLISHED unpublish warning without client block, 409 codes, close and terminal states", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            code: "EVENT_UNPUBLISH_HAS_ACTIVE_OR_CONFIRMED_REGISTRATIONS",
            userMessageEs: "Hay inscripciones confirmadas.",
          }),
          { status: 409, headers: { "Content-Type": "application/json" } },
        ),
      )
      .mockResolvedValueOnce(transitionResponse("PUBLISHED", "DRAFT"));

    const { rerender } = render(
      <ProEventChecklistSection
        eventId={EVENT_1}
        eventSlug="trail-demo"
        eventStatus="PUBLISHED"
        canManageLifecycle={true}
        totalReservedCount={5}
        publishChecklist={{ isReadyToPublish: true, missingChecklistItems: [] }}
      />,
    );

    // Unpublish with reservedCount > 0 shows warning (liveMode=off) and is NOT blocked
    fireEvent.click(screen.getByRole("button", { name: "Devolver a borrador" }));
    expect(screen.getByText("Plazas reservadas detectadas")).toBeInTheDocument();
    expect(document.querySelectorAll("[role='alert']")).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Confirmar devolución a borrador" }));
    await waitFor(() =>
      expect(screen.getByText("No se puede devolver a borrador")).toBeInTheDocument(),
    );
    expect(fetchSpy).toHaveBeenCalledWith(
      `/api/v1/pro/events/${EVENT_1}/unpublish`,
      expect.objectContaining({ method: "POST" }),
    );

    // Dismiss dialog restores focus to trigger button when not submitting
    const unpublishTrigger = screen.getByRole("button", { name: "Devolver a borrador" });
    unpublishTrigger.focus();
    fireEvent.click(unpublishTrigger);
    fireEvent.click(screen.getByRole("button", { name: "Mantener publicada" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(unpublishTrigger).toHaveFocus();

    // Retry succeeds -> transitions to DRAFT and hides public link
    fireEvent.click(screen.getByRole("button", { name: "Devolver a borrador" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirmar devolución a borrador" }));
    await waitFor(() => expect(screen.getByText("Evento devuelto a borrador")).toBeInTheDocument());
    expect(screen.queryByRole("link", { name: "Ver ficha pública" })).not.toBeInTheDocument();

    // Close registrations on PUBLISHED with reservedCount = 0 (no warning inside unpublish dialog)
    rerender(
      <ProEventChecklistSection
        eventId={EVENT_1}
        eventSlug="trail-demo"
        eventStatus="PUBLISHED"
        canManageLifecycle={true}
        totalReservedCount={0}
        publishChecklist={{ isReadyToPublish: true, missingChecklistItems: [] }}
      />,
    );
    // Note: rerender with same prop status keeps prior localStatus override only when prop matches base;
    // unmount & render cleanly for PUBLISHED -> close, CLOSED, CANCELLED and COMPLETED
    cleanup();
    render(
      <ProEventChecklistSection
        eventId={EVENT_1}
        eventSlug="trail-demo"
        eventStatus="PUBLISHED"
        canManageLifecycle={true}
        totalReservedCount={0}
        publishChecklist={{ isReadyToPublish: true, missingChecklistItems: [] }}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Devolver a borrador" }));
    expect(screen.queryByText("Plazas reservadas detectadas")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Mantener publicada" }));

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(transitionResponse("PUBLISHED", "CLOSED"));
    fireEvent.click(screen.getByRole("button", { name: "Cerrar inscripciones" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirmar cierre de inscripciones" }));
    await waitFor(() =>
      expect(screen.getByText("Inscripciones cerradas correctamente")).toBeInTheDocument(),
    );
    expect(screen.queryByRole("button", { name: /Finalizar|Completar/i })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Cancelar evento" })).toBeInTheDocument();

    cleanup();
    const { rerender: rerenderTerminal } = render(
      <ProEventChecklistSection
        eventId={EVENT_1}
        eventSlug="trail-demo"
        eventStatus="CANCELLED"
        canManageLifecycle={true}
        publishChecklist={{ isReadyToPublish: true, missingChecklistItems: [] }}
      />,
    );
    expect(screen.getByText("Evento cancelado (solo lectura)")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Cancelar evento" })).not.toBeInTheDocument();
    expect(document.querySelectorAll("[role='alert']")).toHaveLength(0);

    rerenderTerminal(
      <ProEventChecklistSection
        eventId={EVENT_1}
        eventSlug="trail-demo"
        eventStatus="COMPLETED"
        canManageLifecycle={true}
        publishChecklist={{ isReadyToPublish: true, missingChecklistItems: [] }}
      />,
    );
    expect(screen.getByText("Evento finalizado (solo lectura)")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Publicar evento" })).not.toBeInTheDocument();
    expect(document.querySelectorAll("[role='alert']")).toHaveLength(0);
  });

  it("validates cancel reason, preserves reason across errors/network/offline, handles 401/429/400/415/500 and cancels cleanly", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    render(
      <ProEventChecklistSection
        eventId={EVENT_1}
        eventSlug="trail-demo"
        eventStatus="CLOSED"
        canManageLifecycle={true}
        publishChecklist={{ isReadyToPublish: true, missingChecklistItems: [] }}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Cancelar evento" }));
    expect(screen.getByText("Acción irreversible sin reembolsos automáticos")).toBeInTheDocument();
    expect(document.querySelectorAll("[role='alert']")).toHaveLength(0);

    // Client validation focuses FormErrorSummary without role="alert"
    fireEvent.click(screen.getByRole("button", { name: "Confirmar cancelación de evento" }));
    const summary = screen.getByRole("region");
    expect(summary).toHaveFocus();
    expect(fetchSpy).not.toHaveBeenCalled();

    const reasonInput = screen.getByLabelText(/Motivo de cancelación/);
    fireEvent.change(reasonInput, { target: { value: "  Alerta meteorológica oficial  " } });
    expect(screen.queryByRole("region")).not.toBeInTheDocument();

    // 422 field error keeps dialog open and preserves reason (no role="alert")
    fetchSpy.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          code: "EVENT_CANCEL_REASON_REQUIRED",
          userMessageEs: "Motivo rechazado.",
          fieldErrors: [{ field: "reason", userMessageEs: "Motivo demasiado corto." }],
        }),
        { status: 422, headers: { "Content-Type": "application/json" } },
      ),
    );
    fireEvent.click(screen.getByRole("button", { name: "Confirmar cancelación de evento" }));
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Motivo rechazado."));
    expect(reasonInput).toHaveValue("  Alerta meteorológica oficial  ");
    expect(document.querySelectorAll("[role='alert']")).toHaveLength(0);

    // 409 terminal, 409 invalid, 429 Retry-After, 400/415, 500 correlationId, network error, offline, invalid 200
    for (const resp of [
      new Response(JSON.stringify({ code: "EVENT_TERMINAL_STATE_IMMUTABLE" }), { status: 409 }),
      new Response(JSON.stringify({ code: "EVENT_INVALID_STATE_TRANSITION" }), { status: 409 }),
      new Response(JSON.stringify({ code: "TOO_MANY_REQUESTS" }), {
        status: 429,
        headers: { "Retry-After": "42" },
      }),
      new Response(JSON.stringify({ code: "MALFORMED_REQUEST", userMessageEs: "JSON inválido." }), {
        status: 400,
      }),
      new Response(
        JSON.stringify({ code: "UNSUPPORTED_MEDIA_TYPE", userMessageEs: "Tipo no soportado." }),
        { status: 415 },
      ),
      new Response(JSON.stringify({ correlationId: "a0000000-0000-4000-8000-000000000500" }), {
        status: 500,
      }),
      new Response(JSON.stringify({ unexpected: true }), { status: 200 }),
    ]) {
      fetchSpy.mockResolvedValueOnce(resp);
      fireEvent.click(screen.getByRole("button", { name: "Confirmar cancelación de evento" }));
      await waitFor(() => expect(reasonInput).toHaveValue("  Alerta meteorológica oficial  "));
      expect(document.querySelectorAll("[role='alert']")).toHaveLength(0);
    }

    fetchSpy.mockRejectedValueOnce(new Error("network down"));
    fireEvent.click(screen.getByRole("button", { name: "Confirmar cancelación de evento" }));
    await waitFor(() =>
      expect(screen.getByText("Sin conexión con el servidor")).toBeInTheDocument(),
    );
    expect(reasonInput).toHaveValue("  Alerta meteorológica oficial  ");

    const onLineSpy = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    fireEvent.click(screen.getByRole("button", { name: "Confirmar cancelación de evento" }));
    expect(reasonInput).toHaveValue("  Alerta meteorológica oficial  ");
    onLineSpy.mockRestore();

    // 401 redirects to session expired href
    fetchSpy.mockResolvedValueOnce(
      new Response(JSON.stringify({ code: "UNAUTHORIZED" }), { status: 401 }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Confirmar cancelación de evento" }));
    await waitFor(() =>
      expect(mockPush).toHaveBeenCalledWith(
        `/entrar?returnTo=${encodeURIComponent(`/pro/eventos/${EVENT_1}?vista=publicacion`)}&motivo=sesion-expirada`,
      ),
    );

    // Valid cancel succeeds with trimmed JSON reason
    fetchSpy.mockResolvedValueOnce(transitionResponse("CLOSED", "CANCELLED"));
    fireEvent.click(screen.getByRole("button", { name: "Confirmar cancelación de evento" }));
    await waitFor(() => expect(screen.getByText("Evento cancelado")).toBeInTheDocument());
    const lastCall = fetchSpy.mock.calls.at(-1)!;
    expect(lastCall[0]).toBe(`/api/v1/pro/events/${EVENT_1}/cancel`);
    expect(JSON.parse(String(lastCall[1]?.body))).toEqual({
      reason: "Alerta meteorológica oficial",
    });
    expect(screen.queryByRole("button", { name: "Cancelar evento" })).not.toBeInTheDocument();
  });

  it("handles offline, network error, 401, 409 and invalid 200 on non-cancel actions", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    render(
      <ProEventChecklistSection
        eventId={EVENT_1}
        eventSlug="trail-demo"
        eventStatus="PUBLISHED"
        canManageLifecycle={true}
        publishChecklist={{ isReadyToPublish: true, missingChecklistItems: [] }}
      />,
    );

    const onLineSpy = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    fireEvent.click(screen.getByRole("button", { name: "Cerrar inscripciones" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirmar cierre de inscripciones" }));
    expect(screen.getByText("Sin conexión con el servidor")).toBeInTheDocument();
    onLineSpy.mockRestore();

    for (const errSetup of [
      () => fetchSpy.mockRejectedValueOnce(new Error("boom")),
      () =>
        fetchSpy.mockResolvedValueOnce(
          new Response(JSON.stringify({ code: "EVENT_TERMINAL_STATE_IMMUTABLE" }), { status: 409 }),
        ),
      () =>
        fetchSpy.mockResolvedValueOnce(
          new Response(JSON.stringify({ code: "EVENT_INVALID_STATE_TRANSITION" }), { status: 409 }),
        ),
      () =>
        fetchSpy.mockResolvedValueOnce(
          new Response(JSON.stringify({ code: "TOO_MANY_REQUESTS" }), { status: 429 }),
        ),
      () =>
        fetchSpy.mockResolvedValueOnce(
          new Response(JSON.stringify({ bad: "shape" }), { status: 200 }),
        ),
    ]) {
      errSetup();
      fireEvent.click(screen.getByRole("button", { name: "Cerrar inscripciones" }));
      fireEvent.click(screen.getByRole("button", { name: "Confirmar cierre de inscripciones" }));
      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
      expect(document.querySelectorAll("[role='alert']")).toHaveLength(0);
    }

    fetchSpy.mockResolvedValueOnce(
      new Response(JSON.stringify({ code: "UNAUTHORIZED" }), { status: 401 }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Cerrar inscripciones" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirmar cierre de inscripciones" }));
    await waitFor(() =>
      expect(mockPush).toHaveBeenCalledWith(
        `/entrar?returnTo=${encodeURIComponent(`/pro/eventos/${EVENT_1}?vista=publicacion`)}&motivo=sesion-expirada`,
      ),
    );
  });

  it("renders ProEventPublicPreview with strict activePriceTier pricing, sorted gallery, status parity and P505-P3-01", () => {
    const { rerender, container } = render(
      <ProEventPublicPreview
        eventId={EVENT_1}
        preview={toProEventPreviewData({
          ...BASE_PREVIEW,
          status: "PUBLISHED",
          isDraftPreviewBanner: false,
          publicContactEmail: "info@oak-demo.invalid",
        })}
      />,
    );

    expect(screen.getByRole("img", { name: "Salida en montaña" })).toBeInTheDocument();
    expect(screen.getByRole("list", { name: "Imágenes adicionales del reto" })).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Meta en la plaza" })).toBeInTheDocument();
    expect(screen.getByText("110 plazas disponibles")).toBeInTheDocument();
    expect(screen.getByText("Tarifa activa · General")).toBeInTheDocument();
    expect(screen.getByText("Tramo activo")).toBeInTheDocument();
    expect(screen.getByText("Fuera de plazo")).toBeInTheDocument();
    expect(screen.getByText("Desde 24,00 EUR")).toBeInTheDocument();
    expect(screen.getByText("Inscripción")).toBeInTheDocument();
    expect(screen.getByText("info@oak-demo.invalid")).toHaveClass("break-all");
    expect(screen.getByRole("link", { name: "Ver ficha pública" })).toHaveAttribute(
      "href",
      "/retos/trail-sierra-norte-demo",
    );
    expect(screen.getByRole("button", { name: "Inscripción no disponible" })).toBeDisabled();
    expect(container.textContent).not.toContain(ORG_1);
    expect(container.textContent).not.toContain(EVENT_1);
    expect(container.textContent).not.toContain("privateOps");
    expect(container.textContent).not.toContain("publishChecklist");
    expect(container.textContent).not.toMatch(/gpx|leaflet|mapbox/i);
    expect(container.querySelectorAll("[role='alert']")).toHaveLength(0);

    // No activePriceTier must NOT fall back to priceTiers[0], and missing email has NO break-all
    rerender(
      <ProEventPublicPreview
        eventId={EVENT_1}
        preview={toProEventPreviewData({
          ...BASE_PREVIEW,
          status: "CLOSED",
          isDraftPreviewBanner: false,
          publicContactEmail: null,
          media: [],
          modalities: [
            {
              ...BASE_PREVIEW.modalities[0]!,
              activePriceTier: null,
            },
          ],
        })}
      />,
    );
    expect(screen.getAllByText("Inscripciones cerradas").length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText("Sin tramo activo")).toBeInTheDocument();
    expect(
      screen.getByText("No hay ningún tramo de tarifa activo en este momento."),
    ).toBeInTheDocument();
    expect(screen.getByText("Cupo total: 120")).toBeInTheDocument();
    expect(screen.getByText("Pendiente de indicar por la organización.")).not.toHaveClass(
      "break-all",
    );

    rerender(
      <ProEventPublicPreview
        eventId={EVENT_1}
        preview={toProEventPreviewData({
          ...BASE_PREVIEW,
          status: "CANCELLED",
          isDraftPreviewBanner: false,
          modalities: [
            {
              ...BASE_PREVIEW.modalities[0]!,
              activePriceTier: {
                ...BASE_PREVIEW.modalities[0]!.activePriceTier!,
                totalCents: 0,
                amountCents: 0,
                managementFeeCents: 0,
              },
            },
          ],
        })}
      />,
    );
    expect(screen.getAllByText("Prueba cancelada").length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByText("Gratuita (0,00 EUR)").length).toBeGreaterThanOrEqual(1);

    rerender(
      <ProEventPublicPreview
        eventId={EVENT_1}
        preview={toProEventPreviewData({
          ...BASE_PREVIEW,
          status: "COMPLETED",
          isDraftPreviewBanner: false,
        })}
      />,
    );
    expect(screen.getAllByText("Prueba finalizada").length).toBeGreaterThanOrEqual(2);
    expect(container.querySelectorAll("[role='alert']")).toHaveLength(0);
  });
});
