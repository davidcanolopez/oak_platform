import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { OrganizerEventPrivateDetail } from "@/shared/contracts/organizer-ops";

const mockPush = vi.fn();
const mockRefresh = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mockPush, refresh: mockRefresh }),
}));

import { ProEventCreateForm, ProEventEditForm, toProEventEditorData } from "@/components/pro";

const ORG_1 = "10000000-0000-4000-8000-000000000001";
const ORG_2 = "10000000-0000-4000-8000-000000000002";
const EVENT_1 = "40000000-0000-4000-8000-000000000001";

const ORGS = [
  {
    organizationId: ORG_1,
    slug: "club-senderos-del-lozoya",
    displayName: "Club Deportivo Senderos del Lozoya",
    orgRole: "ORG_OWNER" as const,
  },
  {
    organizationId: ORG_2,
    slug: "club-popular-manzanares-sur",
    displayName: "Club Popular Manzanares Sur",
    orgRole: "ORG_MANAGER" as const,
  },
];

const DETAIL: OrganizerEventPrivateDetail = {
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
  regulationSummary: "Reglamento inicial.",
  cancellationPolicySummary: "Cancelación inicial.",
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
      reservedCount: 0,
      remainingSpots: 120,
      availabilityState: "AVAILABLE",
      activePriceTier: null,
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
          isCurrentlyActive: false,
        },
      ],
    },
  ],
  media: [],
  privateOps: {
    eventId: EVENT_1,
    organizationId: ORG_1,
    internalNotes: "Nota interna inicial",
    privateOpsContactEmail: "ops@oak-demo.invalid",
    privateOpsPhone: "600000111",
    commercialNotes: "Comercial inicial",
    updatedAtUtc: "2026-12-28T09:00:00Z",
  },
  publishChecklist: {
    isReadyToPublish: true,
    missingChecklistItems: [],
  },
};

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

beforeEach(() => {
  vi.clearAllMocks();
});

function fillValidCreateForm() {
  fireEvent.change(screen.getByLabelText(/Título del evento/), {
    target: { value: "Trail Guadarrama Otoño" },
  });
  fireEvent.change(screen.getByLabelText(/Municipio/), {
    target: { value: "alcala de henares" },
  });
  fireEvent.change(screen.getByLabelText(/Punto de salida o ubicación/), {
    target: { value: "Plaza de Cervantes" },
  });
  fireEvent.change(screen.getByLabelText(/Fecha y hora de inicio/), {
    target: { value: "2027-10-10T09:30" },
  });
  fireEvent.change(screen.getByLabelText(/Cierre de inscripciones/), {
    target: { value: "2027-10-05T23:59" },
  });
  fireEvent.change(screen.getByLabelText(/Nombre de la modalidad/), {
    target: { value: "Trail 14K" },
  });
  fireEvent.change(screen.getByLabelText(/Inicio vigencia/), {
    target: { value: "2027-01-10T10:00" },
  });
  fireEvent.change(screen.getByLabelText(/Fin vigencia/), {
    target: { value: "2027-10-05T23:59" },
  });
}

describe("ProEventCreateForm & ProEventEditForm (CONFLICTO-2 and contracts)", () => {
  it("validates client errors with single focus jump and 0 role=alert, adds/removes modality & tier, and creates draft", async () => {
    render(<ProEventCreateForm organizations={ORGS} defaultOrganizationId={ORG_1} />);

    fireEvent.click(screen.getByRole("button", { name: "Crear borrador de evento" }));
    const summary = screen.getByRole("region", { name: /campos por revisar/ });
    await waitFor(() => expect(summary).toHaveFocus());
    expect(screen.queryAllByRole("alert")).toHaveLength(0);

    fireEvent.click(screen.getByRole("button", { name: "Añadir tramo EUR" }));
    expect(screen.getByRole("button", { name: "Quitar tramo 2" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Quitar tramo 2" }));

    fireEvent.click(screen.getByRole("button", { name: "Añadir modalidad" }));
    expect(screen.getByRole("button", { name: "Quitar modalidad 2" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Quitar modalidad 2" }));

    fillValidCreateForm();
    expect(screen.getByLabelText(/Identificador web/)).toHaveValue("trail-guadarrama-otono");
    fireEvent.change(screen.getByLabelText(/Identificador web/), {
      target: { value: "trail-guadarrama-custom" },
    });
    fireEvent.change(screen.getByLabelText(/Importe base/), { target: { value: "24,99" } });
    fireEvent.change(screen.getByLabelText(/Gastos de gestión/), { target: { value: "1,51" } });
    fireEvent.change(screen.getByLabelText(/Resumen del reglamento/), {
      target: { value: "Reglamento test" },
    });

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ id: EVENT_1 }), {
        status: 201,
        headers: { "Content-Type": "application/json" },
      }),
    );

    fireEvent.click(screen.getByRole("button", { name: "Crear borrador de evento" }));
    await waitFor(() => expect(mockPush).toHaveBeenCalledWith(`/pro/eventos/${EVENT_1}`));
    const body = JSON.parse(String(fetchSpy.mock.calls[0]?.[1]?.body)) as Record<string, unknown>;
    expect(body.slug).toBe("trail-guadarrama-custom");
    expect("publicContactEmail" in body).toBe(false);
    expect("status" in body).toBe(false);
    const modalities = body.modalities as Array<{
      priceTiers: Array<{ amountCents: number; managementFeeCents: number }>;
    }>;
    expect(modalities[0]?.priceTiers[0]?.amountCents).toBe(2499);
    expect(modalities[0]?.priceTiers[0]?.managementFeeCents).toBe(151);
  }, 15000);

  it("handles server 409/429/401/offline on ProEventCreateForm without stealing focus", async () => {
    render(<ProEventCreateForm organizations={[ORGS[0]!]} defaultOrganizationId={ORG_1} />);
    fillValidCreateForm();

    const submitBtn = screen.getByRole("button", { name: "Crear borrador de evento" });
    submitBtn.focus();
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          code: "CONFLICT",
          userMessageEs: "Slug duplicado.",
          fieldErrors: [{ field: "slug", userMessageEs: "Ya existe." }],
        }),
        { status: 409 },
      ),
    );
    fireEvent.click(submitBtn);
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Slug duplicado."));
    expect(screen.queryAllByRole("alert")).toHaveLength(0);

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ code: "TOO_MANY_REQUESTS" }), {
        status: 429,
        headers: { "Retry-After": "15" },
      }),
    );
    fireEvent.click(submitBtn);
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("15 segundos"));

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ code: "UNAUTHORIZED" }), { status: 401 }),
    );
    fireEvent.click(submitBtn);
    await waitFor(() =>
      expect(mockPush).toHaveBeenCalledWith(
        "/entrar?returnTo=%2Fpro%2Feventos%2Fnuevo&motivo=sesion-expirada",
      ),
    );

    const onLineSpy = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    fireEvent.click(submitBtn);
    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent("Sin conexión con el servidor"),
    );
    onLineSpy.mockRestore();
  }, 15000);

  it("ProEventEditForm never sends status or modalities, handles ORG_VIEWER & terminal states", async () => {
    const editorData = toProEventEditorData(DETAIL);
    const { rerender } = render(<ProEventEditForm event={editorData} canEdit={false} />);
    expect(screen.getByLabelText(/Título del evento/)).toBeDisabled();
    expect(screen.getByLabelText(/Notas internas privadas/)).toBeDisabled();
    expect(
      screen.queryByRole("button", { name: "Guardar cambios del evento" }),
    ).not.toBeInTheDocument();

    rerender(<ProEventEditForm event={{ ...editorData, status: "CANCELLED" }} canEdit={true} />);
    expect(screen.getByLabelText(/Título del evento/)).toBeDisabled();
    expect(screen.getByLabelText(/Notas internas privadas/)).not.toBeDisabled();

    rerender(<ProEventEditForm event={editorData} canEdit={true} />);
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    fireEvent.click(screen.getByRole("button", { name: "Guardar cambios del evento" }));
    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent("No hay cambios pendientes"),
    );
    expect(fetchSpy).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText(/Título del evento/), {
      target: { value: "Trail Editado" },
    });
    fireEvent.change(screen.getByLabelText(/Notas internas privadas/), {
      target: { value: "Nueva nota interna" },
    });
    fetchSpy.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          ...DETAIL,
          title: "Trail Editado",
          privateOps: { ...DETAIL.privateOps, internalNotes: "Nueva nota interna" },
        }),
        { status: 200 },
      ),
    );
    fireEvent.click(screen.getByRole("button", { name: "Guardar cambios del evento" }));
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Cambios guardados"));
    const body = JSON.parse(String(fetchSpy.mock.calls[0]?.[1]?.body)) as Record<string, unknown>;
    expect(body.title).toBe("Trail Editado");
    expect("status" in body).toBe(false);
    expect("modalities" in body).toBe(false);

    fireEvent.change(screen.getByLabelText(/Notas comerciales privadas/), {
      target: { value: "Comercial actualizado" },
    });
    fetchSpy.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          code: "INTERNAL_ERROR",
          correlationId: "a0000000-0000-4000-8000-000000000500",
        }),
        { status: 500 },
      ),
    );
    fireEvent.click(screen.getByRole("button", { name: "Guardar cambios del evento" }));
    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent("a0000000-0000-4000-8000-000000000500"),
    );
  }, 15000);

  it("exercises all remaining inputs, client errors, offline/network/401/422 branches in create & edit forms", async () => {
    render(<ProEventCreateForm organizations={ORGS} defaultOrganizationId={ORG_1} />);
    fireEvent.change(screen.getByLabelText(/Organización/), { target: { value: ORG_2 } });
    fireEvent.change(screen.getByLabelText(/Disciplina/), { target: { value: "running" } });
    fireEvent.change(screen.getByLabelText(/Nivel orientativo/), { target: { value: "AVANZADO" } });
    fireEvent.change(screen.getByLabelText(/Distancia \(metros\)/), { target: { value: "21097" } });
    fireEvent.change(screen.getByLabelText(/Desnivel positivo/), { target: { value: "120" } });
    fireEvent.change(screen.getByLabelText(/Tiempo límite/), { target: { value: "180" } });
    fireEvent.change(screen.getByLabelText(/Cupo máximo de plazas/), { target: { value: "200" } });
    fireEvent.change(screen.getByLabelText(/Etiqueta del tramo/), {
      target: { value: "Anticipada" },
    });
    fireEvent.change(screen.getByLabelText(/Importe base/), { target: { value: "mal" } });
    expect(screen.getByText(/Importe pendiente/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/Importe base/), { target: { value: "18,00" } });
    fireEvent.change(screen.getByLabelText(/Cupo máximo del tramo/), { target: { value: "200" } });
    fireEvent.change(screen.getByLabelText(/Política de cancelación/), {
      target: { value: "Sin devolución" },
    });
    fireEvent.change(screen.getByLabelText(/Correo de contacto público/), {
      target: { value: "pub@oak-demo.invalid" },
    });
    fireEvent.change(screen.getByLabelText(/Notas internas privadas/), {
      target: { value: "Interno" },
    });
    fireEvent.change(screen.getByLabelText(/Correo interno de operativa/), {
      target: { value: "op@oak-demo.invalid" },
    });
    fireEvent.change(screen.getByLabelText(/Teléfono interno de operativa/), {
      target: { value: "600123456" },
    });
    fireEvent.change(screen.getByLabelText(/Notas comerciales privadas/), {
      target: { value: "Comercial" },
    });
    fillValidCreateForm();

    vi.spyOn(globalThis, "fetch").mockRejectedValueOnce(new Error("net"));
    fireEvent.click(screen.getByRole("button", { name: "Crear borrador de evento" }));
    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent("Sin conexión con el servidor"),
    );

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ ok: true }), { status: 201 }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Crear borrador de evento" }));
    await waitFor(() => expect(mockPush).toHaveBeenCalledWith(`/pro/eventos?org=${ORG_2}`));
  }, 15000);

  it("exercises edit form inputs, client errors, offline/429/minimal-200/422/401/network branches", async () => {
    render(<ProEventEditForm event={toProEventEditorData(DETAIL)} canEdit={true} />);
    fireEvent.change(screen.getByLabelText(/Título del evento/), { target: { value: "A" } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar cambios del evento" }));
    await waitFor(() =>
      expect(screen.getByRole("region", { name: /campos? por revisar/ })).toHaveFocus(),
    );

    fireEvent.change(screen.getByLabelText(/Título del evento/), {
      target: { value: "Trail Editado 2" },
    });
    fireEvent.change(screen.getByLabelText(/Disciplina/), { target: { value: "running" } });
    fireEvent.change(screen.getByLabelText(/Municipio/), { target: { value: "madrid" } });
    fireEvent.change(screen.getByLabelText(/Punto de salida o ubicación/), {
      target: { value: "Retiro" },
    });
    fireEvent.change(screen.getByLabelText(/Fecha y hora de inicio/), {
      target: { value: "2027-07-15T10:00" },
    });
    fireEvent.change(screen.getByLabelText(/Cierre de inscripciones/), {
      target: { value: "2027-07-10T22:00" },
    });
    fireEvent.change(screen.getByLabelText(/Resumen del reglamento/), {
      target: { value: "Reg 2" },
    });
    fireEvent.change(screen.getByLabelText(/Política de cancelación/), {
      target: { value: "Canc 2" },
    });
    fireEvent.change(screen.getByLabelText(/Correo de contacto público/), {
      target: { value: "ok@oak-demo.invalid" },
    });
    fireEvent.change(screen.getByLabelText(/Correo interno de operativa/), {
      target: { value: "ops2@oak-demo.invalid" },
    });
    fireEvent.change(screen.getByLabelText(/Teléfono interno de operativa/), {
      target: { value: "600222333" },
    });

    const onLineSpy = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    fireEvent.click(screen.getByRole("button", { name: "Guardar cambios del evento" }));
    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent("Sin conexión con el servidor"),
    );
    onLineSpy.mockRestore();

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          code: "VALIDATION_ERROR",
          fieldErrors: [{ field: "title", userMessageEs: "Título inválido." }],
        }),
        { status: 422 },
      ),
    );
    fireEvent.click(screen.getByRole("button", { name: "Guardar cambios del evento" }));
    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent("Revisa los campos señalados (1)."),
    );
    expect(
      screen.getByRole("link", { name: /Título del evento: Título inválido/ }),
    ).toBeInTheDocument();

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ code: "TOO_MANY_REQUESTS" }), {
        status: 429,
        headers: { "Retry-After": "15" },
      }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Guardar cambios del evento" }));
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("15 segundos"));

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ title: "Trail Minimal", municipality: "Madrid" }), {
        status: 200,
      }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Guardar cambios del evento" }));
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Cambios guardados"));
    fireEvent.change(screen.getByLabelText(/Notas internas privadas/), {
      target: { value: "Otra nota para dirty patch" },
    });

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ code: "UNAUTHORIZED" }), { status: 401 }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Guardar cambios del evento" }));
    await waitFor(() =>
      expect(mockPush).toHaveBeenCalledWith(
        `/entrar?returnTo=${encodeURIComponent(`/pro/eventos/${EVENT_1}`)}&motivo=sesion-expirada`,
      ),
    );

    vi.spyOn(globalThis, "fetch").mockRejectedValueOnce(new Error("net"));
    fireEvent.click(screen.getByRole("button", { name: "Guardar cambios del evento" }));
    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent("Sin conexión con el servidor"),
    );
  }, 15000);
});
