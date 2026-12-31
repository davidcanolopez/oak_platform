import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  RegistrationOutcomeView,
  type OutcomeClientData,
  type OutcomeContextClientData,
} from "@/components/registration";

const routerPushMock = vi.fn();
const routerRefreshMock = vi.fn();
const stableRouter = { push: routerPushMock, refresh: routerRefreshMock };

vi.mock("next/navigation", () => ({
  useRouter: () => stableRouter,
}));

const EVENT_ID = "40000000-0000-4000-8000-000000000001";
const REG_ID = "70000000-0000-4000-8000-000000000001";
const TIER_1 = "60000000-0000-4000-8000-000000000001";
const BASE_NOW = Date.parse("2026-12-30T12:00:00.000Z");

function makeOutcome(overrides: Partial<OutcomeClientData> = {}): OutcomeClientData {
  return {
    registrationId: REG_ID,
    registrationCode: "OAK-EDGE-0001",
    registrationStatus: "PENDING_PAYMENT",
    paymentStatus: "CREATED",
    communicationStatus: "NONE",
    pricing: { unitAmountCents: 2200, feeCents: 150, totalCents: 2350, currency: "EUR" },
    reservedUntilUtc: new Date(BASE_NOW + 10 * 60_000).toISOString(),
    canRetryPayment: false,
    userStatusMessageEs: "Esperando confirmación del servidor.",
    ...overrides,
  };
}

function makeDetail(overrides: Partial<OutcomeContextClientData> = {}): OutcomeContextClientData {
  return {
    id: REG_ID,
    registrationCode: "OAK-EDGE-0001",
    eventId: EVENT_ID,
    eventSlug: "trail-puentes-viejas",
    eventTitle: "Trail Puentes Viejas",
    eventStartsAtUtc: "2027-03-15T08:00:00.000Z",
    eventTimezone: "Europe/Madrid",
    modalityName: "Larga 21K",
    priceTierId: TIER_1,
    pricing: { unitAmountCents: 2200, feeCents: 150, totalCents: 2350, currency: "EUR" },
    priceChangedSinceDraft: false,
    confirmedAtUtc: null,
    ...overrides,
  };
}

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
}

describe("RegistrationOutcomeView edge & error branches", () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(BASE_NOW);
    fetchMock.mockReset();
    routerPushMock.mockReset();
    routerRefreshMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
    Object.defineProperty(document, "hidden", { configurable: true, value: false });
    Object.defineProperty(navigator, "onLine", { configurable: true, value: true });
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("halts immediately on mount when hidden or offline and handles offline manual check", async () => {
    Object.defineProperty(document, "hidden", { configurable: true, value: true });
    const hiddenMount = render(
      <RegistrationOutcomeView
        eventId={EVENT_ID}
        initialOutcome={makeOutcome()}
        initialDetail={makeDetail()}
        initialNowIsoUtc={new Date(BASE_NOW).toISOString()}
      />,
    );
    expect(screen.getByText(/pestaña estaba en segundo plano/)).toBeInTheDocument();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });
    expect(fetchMock).not.toHaveBeenCalled();
    hiddenMount.unmount();

    Object.defineProperty(document, "hidden", { configurable: true, value: false });
    Object.defineProperty(navigator, "onLine", { configurable: true, value: false });
    render(
      <RegistrationOutcomeView
        eventId={EVENT_ID}
        initialOutcome={makeOutcome()}
        initialDetail={makeDetail()}
        initialNowIsoUtc={new Date(BASE_NOW).toISOString()}
      />,
    );
    expect(screen.getByText(/No hay conexión a internet/)).toBeInTheDocument();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Comprobar estado ahora" }));
      await Promise.resolve();
    });
    expect(screen.getByText("Sin conexión a internet")).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("covers manual check error branches (500, malformed payload, network throw, 404) and notice dismiss", async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ code: "INTERNAL_ERROR" }, 500))
      .mockResolvedValueOnce(jsonResponse({ bad: "payload" }, 200))
      .mockRejectedValueOnce(new TypeError("offline boom"))
      .mockResolvedValueOnce(jsonResponse({ code: "NOT_FOUND" }, 404));

    const { container } = render(
      <RegistrationOutcomeView
        eventId={EVENT_ID}
        initialOutcome={makeOutcome()}
        initialDetail={makeDetail()}
        initialNowIsoUtc={new Date(BASE_NOW).toISOString()}
      />,
    );
    const checkBtn = screen.getByRole("button", { name: "Comprobar estado ahora" });

    // 1) 500
    await act(async () => {
      fireEvent.click(checkBtn);
      await Promise.resolve();
    });
    expect(screen.getByText("Error al comprobar el estado del pago")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cerrar aviso" }));
    expect(screen.queryByText("Error al comprobar el estado del pago")).not.toBeInTheDocument();

    // 2) malformed payload -> 2nd consecutive error halts polling
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    await act(async () => {
      fireEvent.click(checkBtn);
      await Promise.resolve();
    });
    expect(screen.getByText("Respuesta no verificada del servidor")).toBeInTheDocument();

    // 3) network throw
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    await act(async () => {
      fireEvent.click(checkBtn);
      await Promise.resolve();
    });
    expect(screen.getByText("Sin conexión con el servidor")).toBeInTheDocument();

    // 4) 404
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    await act(async () => {
      fireEvent.click(checkBtn);
      await Promise.resolve();
    });
    expect(screen.getByText("No hemos podido consultar el resultado")).toBeInTheDocument();
    expect(container.querySelectorAll("[role='alert'], [aria-live='assertive']")).toHaveLength(0);
  });

  it("handles server-returned expiry and draft transitions during polling", async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse(
        makeOutcome({
          registrationStatus: "PENDING_PAYMENT",
          reservedUntilUtc: new Date(BASE_NOW - 1000).toISOString(),
          canRetryPayment: true,
        }),
      ),
    );
    const expRender = render(
      <RegistrationOutcomeView
        eventId={EVENT_ID}
        initialOutcome={makeOutcome()}
        initialDetail={makeDetail()}
        initialNowIsoUtc={new Date(BASE_NOW).toISOString()}
      />,
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });
    expect(
      screen.getByRole("heading", { level: 1, name: "Reserva temporal caducada" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Reintentar pago" })).not.toBeInTheDocument();
    expRender.unmount();

    fetchMock.mockResolvedValueOnce(
      jsonResponse(
        makeOutcome({
          registrationStatus: "DRAFT",
          paymentStatus: "FAILED",
          reservedUntilUtc: null,
          canRetryPayment: true,
        }),
      ),
    );
    render(
      <RegistrationOutcomeView
        eventId={EVENT_ID}
        initialOutcome={makeOutcome()}
        initialDetail={makeDetail()}
        initialNowIsoUtc={new Date(BASE_NOW).toISOString()}
      />,
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });
    expect(screen.getByRole("button", { name: "Reintentar pago" })).toBeInTheDocument();
  });

  it("renders non-retryable DRAFT variants cleanly", () => {
    const failedNoRetry = render(
      <RegistrationOutcomeView
        eventId={EVENT_ID}
        initialOutcome={makeOutcome({
          registrationStatus: "DRAFT",
          paymentStatus: "FAILED",
          reservedUntilUtc: null,
          canRetryPayment: false,
        })}
        initialDetail={makeDetail()}
        initialNowIsoUtc={new Date(BASE_NOW).toISOString()}
      />,
    );
    expect(screen.getByText("Reintento no disponible")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Reintentar pago" })).not.toBeInTheDocument();
    failedNoRetry.unmount();

    render(
      <RegistrationOutcomeView
        eventId={EVENT_ID}
        initialOutcome={makeOutcome({
          registrationStatus: "DRAFT",
          paymentStatus: "CREATED",
          reservedUntilUtc: null,
          canRetryPayment: false,
        })}
        initialDetail={makeDetail()}
        initialNowIsoUtc={new Date(BASE_NOW).toISOString()}
      />,
    );
    expect(
      screen.getByRole("heading", { level: 1, name: "Inscripción en borrador" }),
    ).toBeInTheDocument();
  });

  it("covers pending_expired manual check, rate-limit disabled reason, and priceChangedSinceDraft retry block", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ code: "TOO_MANY_REQUESTS" }, 429));
    const expRender = render(
      <RegistrationOutcomeView
        eventId={EVENT_ID}
        initialOutcome={makeOutcome({
          registrationStatus: "PENDING_PAYMENT",
          reservedUntilUtc: new Date(BASE_NOW - 5000).toISOString(),
          canRetryPayment: true,
        })}
        initialDetail={makeDetail()}
        initialNowIsoUtc={new Date(BASE_NOW).toISOString()}
      />,
    );
    const checkBtn = screen.getByRole("button", { name: "Comprobar estado ahora" });
    await act(async () => {
      fireEvent.click(checkBtn);
      await Promise.resolve();
    });
    expect(checkBtn).toBeDisabled();
    expect(screen.getAllByText(/Espera 60 s/).length).toBeGreaterThanOrEqual(1);
    expRender.unmount();

    const changedRender = render(
      <RegistrationOutcomeView
        eventId={EVENT_ID}
        initialOutcome={makeOutcome({
          registrationStatus: "DRAFT",
          paymentStatus: "FAILED",
          reservedUntilUtc: null,
          canRetryPayment: true,
        })}
        initialDetail={makeDetail({ priceChangedSinceDraft: true })}
        initialNowIsoUtc={new Date(BASE_NOW).toISOString()}
      />,
    );
    const retryBtn = screen.getByRole("button", { name: "Reintentar pago" });
    expect(retryBtn).toBeDisabled();
    expect(screen.getByText(/actualiza la tarifa vigente/)).toBeInTheDocument();
    changedRender.unmount();

    // Confirmed with null confirmedAtUtc omits "Confirmada el" row; cancelled with REFUNDED wording already covered
    render(
      <RegistrationOutcomeView
        eventId={EVENT_ID}
        initialOutcome={makeOutcome({
          registrationStatus: "CONFIRMED",
          paymentStatus: "SUCCEEDED",
          communicationStatus: "SENT",
          reservedUntilUtc: null,
        })}
        initialDetail={makeDetail({ confirmedAtUtc: null })}
        initialNowIsoUtc={new Date(BASE_NOW).toISOString()}
      />,
    );
    expect(screen.queryByText("Confirmada el")).not.toBeInTheDocument();

    // Invalid initialNowIsoUtc fallback + pending_active manual check cooldown disabledReason
    cleanup();
    fetchMock.mockResolvedValueOnce(jsonResponse(makeOutcome()));
    render(
      <RegistrationOutcomeView
        eventId={EVENT_ID}
        initialOutcome={makeOutcome()}
        initialDetail={makeDetail()}
        initialNowIsoUtc="invalid-date"
        hasActiveOrganizerMembership
      />,
    );
    const activeCheckBtn = screen.getByRole("button", { name: "Comprobar estado ahora" });
    await act(async () => {
      fireEvent.click(activeCheckBtn);
      await Promise.resolve();
    });
    expect(activeCheckBtn).toBeDisabled();
    expect(screen.getByText(/Podrás comprobar de nuevo en/)).toBeInTheDocument();
  });

  it("covers retry payment offline, 503, 500, network throw, 429, 410 and 401 plus 409 reload branches", async () => {
    const retryOutcome = makeOutcome({
      registrationStatus: "DRAFT",
      paymentStatus: "FAILED",
      reservedUntilUtc: null,
      canRetryPayment: true,
    });

    // Offline retry
    Object.defineProperty(navigator, "onLine", { configurable: true, value: false });
    const offlineRender = render(
      <RegistrationOutcomeView
        eventId={EVENT_ID}
        initialOutcome={retryOutcome}
        initialDetail={makeDetail()}
        initialNowIsoUtc={new Date(BASE_NOW).toISOString()}
      />,
    );
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Reintentar pago" }));
      await Promise.resolve();
    });
    expect(screen.getByText("Sin conexión a internet")).toBeInTheDocument();
    offlineRender.unmount();

    Object.defineProperty(navigator, "onLine", { configurable: true, value: true });

    // 503, 500, network throw, 429, 410
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ code: "CHECKOUT_PROVIDER_UNAVAILABLE" }, 503))
      .mockResolvedValueOnce(jsonResponse({ code: "INTERNAL_ERROR" }, 500))
      .mockRejectedValueOnce(new TypeError("net err"))
      .mockResolvedValueOnce(jsonResponse({ code: "TOO_MANY_REQUESTS" }, 429))
      .mockResolvedValueOnce(jsonResponse({ code: "REGISTRATION_DRAFT_EXPIRED" }, 410));

    const r = render(
      <RegistrationOutcomeView
        eventId={EVENT_ID}
        initialOutcome={retryOutcome}
        initialDetail={makeDetail()}
        initialNowIsoUtc={new Date(BASE_NOW).toISOString()}
      />,
    );
    const btn = screen.getByRole("button", { name: "Reintentar pago" });

    await act(async () => {
      fireEvent.click(btn);
      await Promise.resolve();
    });
    expect(screen.getByText("Pasarela de pago no disponible")).toBeInTheDocument();

    await act(async () => {
      fireEvent.click(btn);
      await Promise.resolve();
    });
    expect(screen.getByText("No hemos podido iniciar el reintento de pago")).toBeInTheDocument();

    await act(async () => {
      fireEvent.click(btn);
      await Promise.resolve();
    });
    expect(screen.getByText("Sin conexión con el servidor")).toBeInTheDocument();

    await act(async () => {
      fireEvent.click(btn);
      await Promise.resolve();
    });
    expect(screen.getByText("Demasiadas solicitudes seguidas")).toBeInTheDocument();
    expect(btn).toBeDisabled();

    // Advance past fallback 60s Retry-After -> triggers 410 draft expired
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(btn).not.toBeDisabled();
    await act(async () => {
      fireEvent.click(btn);
      await Promise.resolve();
    });
    expect(
      screen.getByRole("heading", { level: 1, name: "Borrador caducado" }),
    ).toBeInTheDocument();
    r.unmount();

    // 401 redirect on retry
    fetchMock.mockResolvedValueOnce(jsonResponse({ code: "UNAUTHORIZED" }, 401));
    const authR = render(
      <RegistrationOutcomeView
        eventId={EVENT_ID}
        initialOutcome={retryOutcome}
        initialDetail={makeDetail()}
        initialNowIsoUtc={new Date(BASE_NOW).toISOString()}
      />,
    );
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Reintentar pago" }));
      await Promise.resolve();
    });
    expect(routerPushMock).toHaveBeenCalledWith(
      `/entrar?returnTo=${encodeURIComponent(`/inscripciones/${EVENT_ID}/resultado?registrationId=${REG_ID}`)}&motivo=sesion-expirada`,
    );
    authR.unmount();
  });

  it("covers 409 PRICE_TIER_CHANGED detail reload error branches with explicit assertions", async () => {
    const retryOutcome = makeOutcome({
      registrationStatus: "DRAFT",
      paymentStatus: "FAILED",
      reservedUntilUtc: null,
      canRetryPayment: true,
    });
    const cases: {
      readonly label: string;
      readonly makeReload: () => Promise<Response>;
      readonly assertOutcome: (container: HTMLElement) => void;
    }[] = [
      {
        label: "410 draft expired",
        makeReload: async () => jsonResponse({ code: "REGISTRATION_DRAFT_EXPIRED" }, 410),
        assertOutcome: (container) => {
          expect(
            screen.getByRole("heading", { level: 1, name: "Borrador caducado" }),
          ).toBeInTheDocument();
          expect(container.querySelector(`main a[href*="${EVENT_ID}"]`)).toBeNull();
          expect(container.querySelector("main a[href='/explorar']")).toBeInTheDocument();
        },
      },
      {
        label: "429 rate limited",
        makeReload: async () => jsonResponse({ code: "TOO_MANY_REQUESTS" }, 429),
        assertOutcome: () => {
          expect(screen.getByText("Demasiadas solicitudes seguidas")).toBeInTheDocument();
          expect(screen.getByRole("button", { name: "Reintentar pago" })).toBeDisabled();
          expect(screen.getAllByText(/Espera 60 s/).length).toBeGreaterThanOrEqual(1);
        },
      },
      {
        label: "401 unauthorized",
        makeReload: async () => jsonResponse({ code: "UNAUTHORIZED" }, 401),
        assertOutcome: () => {
          expect(routerPushMock).toHaveBeenCalledWith(
            `/entrar?returnTo=${encodeURIComponent(`/inscripciones/${EVENT_ID}/resultado?registrationId=${REG_ID}`)}&motivo=sesion-expirada`,
          );
        },
      },
      {
        label: "500 server error",
        makeReload: async () => jsonResponse({ code: "INTERNAL_ERROR" }, 500),
        assertOutcome: () => {
          expect(screen.getByText("La tarifa vigente ha cambiado")).toBeInTheDocument();
          expect(screen.getByRole("button", { name: "Reintentar pago" })).toBeDisabled();
          expect(
            screen.getByRole("link", { name: "Revisar tarifa en el paso de pago" }),
          ).toHaveAttribute("href", `/inscripciones/${EVENT_ID}/pago?draftId=${REG_ID}`);
        },
      },
      {
        label: "200 invalid payload",
        makeReload: async () => jsonResponse({ invalid: true }, 200),
        assertOutcome: () => {
          expect(screen.getByText("La tarifa vigente ha cambiado")).toBeInTheDocument();
          expect(screen.getByRole("button", { name: "Reintentar pago" })).toBeDisabled();
          expect(
            screen.getByRole("link", { name: "Revisar tarifa en el paso de pago" }),
          ).toHaveAttribute("href", `/inscripciones/${EVENT_ID}/pago?draftId=${REG_ID}`);
        },
      },
      {
        label: "network throw",
        makeReload: async () => Promise.reject(new TypeError("detail net")),
        assertOutcome: () => {
          expect(screen.getByText("La tarifa vigente ha cambiado")).toBeInTheDocument();
          expect(screen.getByRole("button", { name: "Reintentar pago" })).toBeDisabled();
          expect(
            screen.getByRole("link", { name: "Revisar tarifa en el paso de pago" }),
          ).toHaveAttribute("href", `/inscripciones/${EVENT_ID}/pago?draftId=${REG_ID}`);
        },
      },
    ];

    for (const testCase of cases) {
      fetchMock.mockReset();
      routerPushMock.mockReset();
      fetchMock
        .mockResolvedValueOnce(jsonResponse({ code: "PRICE_TIER_CHANGED" }, 409))
        .mockImplementationOnce(testCase.makeReload);
      const conflictR = render(
        <RegistrationOutcomeView
          eventId={EVENT_ID}
          initialOutcome={retryOutcome}
          initialDetail={makeDetail()}
          initialNowIsoUtc={new Date(BASE_NOW).toISOString()}
        />,
      );
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "Reintentar pago" }));
        await Promise.resolve();
      });
      expect(
        fetchMock,
        `${testCase.label} should POST checkout then GET detail`,
      ).toHaveBeenCalledTimes(2);
      expect(String(fetchMock.mock.calls[0]?.[0]), `${testCase.label} checkout URL`).toBe(
        `/api/v1/registrations/${REG_ID}/checkout`,
      );
      expect(String(fetchMock.mock.calls[1]?.[0]), `${testCase.label} detail URL`).toBe(
        `/api/v1/registrations/${REG_ID}`,
      );
      testCase.assertOutcome(conflictR.container);
      expect(
        conflictR.container.querySelectorAll("[role='alert'], [aria-live='assertive']"),
        `${testCase.label} must not emit alert role`,
      ).toHaveLength(0);
      conflictR.unmount();
    }
  });
});
