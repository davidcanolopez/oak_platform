import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  OUTCOME_POLLING_DELAYS_MS,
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
const TIER_2 = "60000000-0000-4000-8000-000000000002";
const BASE_NOW = Date.parse("2026-12-30T12:00:00.000Z");

function makeOutcome(overrides: Partial<OutcomeClientData> = {}): OutcomeClientData {
  return {
    registrationId: REG_ID,
    registrationCode: "OAK-2026-OUT01",
    registrationStatus: "PENDING_PAYMENT",
    paymentStatus: "CREATED",
    communicationStatus: "NONE",
    pricing: { unitAmountCents: 2200, feeCents: 150, totalCents: 2350, currency: "EUR" },
    reservedUntilUtc: new Date(BASE_NOW + 10 * 60_000).toISOString(),
    canRetryPayment: false,
    userStatusMessageEs:
      "Estamos esperando la confirmación del pago desde la pasarela. El estado se actualizará automáticamente.",
    ...overrides,
  };
}

function makeDetail(overrides: Partial<OutcomeContextClientData> = {}): OutcomeContextClientData {
  return {
    id: REG_ID,
    registrationCode: "OAK-2026-OUT01",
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

function assertNoAlertRoles(container: HTMLElement): void {
  expect(container.querySelectorAll("[role='alert'], [aria-live='assertive']")).toHaveLength(0);
}

function assertNoMisRetosInMain(container: HTMLElement): void {
  expect(container.querySelectorAll("main a[href='/mis-retos']")).toHaveLength(0);
}

describe("RegistrationOutcomeView component & state machine", () => {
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

  it("renders CONFIRMED paid/free states with all 4 communicationStatus values without polling or reverting", async () => {
    for (const commStatus of ["SENT", "PENDING", "FAILED", "NONE"] as const) {
      const { container, unmount } = render(
        <RegistrationOutcomeView
          eventId={EVENT_ID}
          initialOutcome={makeOutcome({
            registrationStatus: "CONFIRMED",
            paymentStatus: "SUCCEEDED",
            communicationStatus: commStatus,
            reservedUntilUtc: null,
            userStatusMessageEs:
              "Tu inscripción está confirmada y el pago se ha registrado correctamente.",
          })}
          initialDetail={makeDetail({ confirmedAtUtc: "2026-12-30T11:58:00.000Z" })}
          initialNowIsoUtc={new Date(BASE_NOW).toISOString()}
        />,
      );
      expect(
        screen.getByRole("heading", { level: 1, name: "Inscripción confirmada" }),
      ).toBeInTheDocument();
      expect(screen.getByText("OAK-2026-OUT01")).toBeInTheDocument();
      expect(screen.getByText("Pago registrado")).toBeInTheDocument();
      assertNoAlertRoles(container);
      assertNoMisRetosInMain(container);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(65_000);
      });
      expect(fetchMock).not.toHaveBeenCalled();
      unmount();
    }

    const { container: freeContainer } = render(
      <RegistrationOutcomeView
        eventId={EVENT_ID}
        initialOutcome={makeOutcome({
          registrationStatus: "CONFIRMED",
          paymentStatus: null,
          communicationStatus: "SENT",
          pricing: { unitAmountCents: 0, feeCents: 0, totalCents: 0, currency: "EUR" },
          reservedUntilUtc: null,
          userStatusMessageEs: "Tu inscripción gratuita está confirmada.",
        })}
        initialDetail={makeDetail({
          pricing: { unitAmountCents: 0, feeCents: 0, totalCents: 0, currency: "EUR" },
        })}
        initialNowIsoUtc={new Date(BASE_NOW).toISOString()}
      />,
    );
    expect(screen.getByText("Gratuita (sin cobro en pasarela)")).toBeInTheDocument();
    assertNoAlertRoles(freeContainer);
    assertNoMisRetosInMain(freeContainer);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("renders CANCELLED and REFUNDED terminal states without polling or retry", async () => {
    for (const status of ["CANCELLED", "REFUNDED"] as const) {
      const { container, unmount } = render(
        <RegistrationOutcomeView
          eventId={EVENT_ID}
          initialOutcome={makeOutcome({
            registrationStatus: status,
            paymentStatus: status === "REFUNDED" ? "REFUNDED" : "FAILED",
            reservedUntilUtc: null,
            canRetryPayment: true,
            userStatusMessageEs:
              status === "REFUNDED"
                ? "Tu inscripción ha sido reembolsada."
                : "Esta inscripción ha sido cancelada.",
          })}
          initialDetail={makeDetail()}
          initialNowIsoUtc={new Date(BASE_NOW).toISOString()}
        />,
      );
      expect(screen.queryByRole("button", { name: "Reintentar pago" })).not.toBeInTheDocument();
      expect(
        screen.getByRole("link", { name: "Elegir modalidad y empezar de nuevo" }),
      ).toHaveAttribute("href", `/inscripciones/${EVENT_ID}/modalidad`);
      assertNoAlertRoles(container);
      assertNoMisRetosInMain(container);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(20_000);
      });
      expect(fetchMock).not.toHaveBeenCalled();
      unmount();
    }
  });

  it("ignores canRetryPayment on expired or null-hold PENDING_PAYMENT (AMB-P409-03) with 0 ticks and no EXPIRED enum", async () => {
    for (const reservedUntilUtc of [new Date(BASE_NOW - 1000).toISOString(), null] as const) {
      const { container, unmount } = render(
        <RegistrationOutcomeView
          eventId={EVENT_ID}
          initialOutcome={makeOutcome({
            registrationStatus: "PENDING_PAYMENT",
            paymentStatus: "CREATED",
            reservedUntilUtc,
            canRetryPayment: true,
          })}
          initialDetail={makeDetail()}
          initialNowIsoUtc={new Date(BASE_NOW).toISOString()}
        />,
      );
      expect(
        screen.getByRole("heading", { level: 1, name: "Reserva temporal caducada" }),
      ).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Reintentar pago" })).not.toBeInTheDocument();
      expect(screen.getByRole("link", { name: "Volver al paso de pago" })).toHaveAttribute(
        "href",
        `/inscripciones/${EVENT_ID}/pago?draftId=${REG_ID}`,
      );
      expect(container.textContent).not.toContain("EXPIRED");
      assertNoAlertRoles(container);
      assertNoMisRetosInMain(container);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(65_000);
      });
      expect(fetchMock).not.toHaveBeenCalled();
      unmount();
    }
  });

  it("polls exact backoff 2s->4s->8s->15s->15s->16s calling ONLY /outcome and stops after 6 ticks", async () => {
    const pendingOutcome = makeOutcome();
    fetchMock.mockImplementation(async () => jsonResponse(pendingOutcome));

    const { container } = render(
      <RegistrationOutcomeView
        eventId={EVENT_ID}
        initialOutcome={pendingOutcome}
        initialDetail={makeDetail()}
        initialNowIsoUtc={new Date(BASE_NOW).toISOString()}
      />,
    );

    expect(
      screen.getByRole("heading", { level: 1, name: "Comprobando el estado de tu pago" }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Confirmada/i)).not.toBeInTheDocument();

    let expectedCalls = 0;
    for (const delay of OUTCOME_POLLING_DELAYS_MS) {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(delay - 10);
      });
      expect(fetchMock).toHaveBeenCalledTimes(expectedCalls);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(10);
      });
      expectedCalls += 1;
      expect(fetchMock).toHaveBeenCalledTimes(expectedCalls);
    }

    expect(expectedCalls).toBe(6);
    for (const call of fetchMock.mock.calls) {
      expect(String(call[0])).toBe(`/api/v1/registrations/${REG_ID}/outcome`);
    }

    // No further automatic ticks after the 6th tick.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(120_000);
    });
    expect(fetchMock).toHaveBeenCalledTimes(6);
    expect(screen.getByText(/6 comprobaciones automáticas previstas/)).toBeInTheDocument();
    assertNoAlertRoles(container);
    assertNoMisRetosInMain(container);
  });

  it("transitions live from PENDING_PAYMENT to CONFIRMED, updates communicationStatus and stops polling", async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse(
        makeOutcome({
          registrationStatus: "CONFIRMED",
          paymentStatus: "SUCCEEDED",
          communicationStatus: "SENT",
          reservedUntilUtc: null,
          userStatusMessageEs:
            "Tu inscripción está confirmada y el pago se ha registrado correctamente.",
        }),
      ),
    );

    const { container } = render(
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
      screen.getByRole("heading", { level: 1, name: "Inscripción confirmada" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Correo enviado")).toBeInTheDocument();
    assertNoAlertRoles(container);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("stops polling immediately on document.hidden, offline, 2 consecutive 5xx/network errors, 401, 403, 410", async () => {
    // 1) document.hidden
    const hiddenRender = render(
      <RegistrationOutcomeView
        eventId={EVENT_ID}
        initialOutcome={makeOutcome()}
        initialDetail={makeDetail()}
        initialNowIsoUtc={new Date(BASE_NOW).toISOString()}
      />,
    );
    await act(async () => {
      Object.defineProperty(document, "hidden", { configurable: true, value: true });
      document.dispatchEvent(new Event("visibilitychange"));
      await vi.advanceTimersByTimeAsync(30_000);
    });
    expect(fetchMock).not.toHaveBeenCalled();
    hiddenRender.unmount();

    Object.defineProperty(document, "hidden", { configurable: true, value: false });

    // 2) offline
    const offlineRender = render(
      <RegistrationOutcomeView
        eventId={EVENT_ID}
        initialOutcome={makeOutcome()}
        initialDetail={makeDetail()}
        initialNowIsoUtc={new Date(BASE_NOW).toISOString()}
      />,
    );
    await act(async () => {
      window.dispatchEvent(new Event("offline"));
      await vi.advanceTimersByTimeAsync(30_000);
    });
    expect(fetchMock).not.toHaveBeenCalled();
    offlineRender.unmount();

    // 3) 2 consecutive 5xx stop polling
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ code: "INTERNAL_ERROR" }, 500))
      .mockRejectedValueOnce(new TypeError("network down"));
    const errRender = render(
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
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(4000);
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    assertNoAlertRoles(errRender.container);
    errRender.unmount();

    // 4) 401 redirects to /entrar with clean returnTo
    fetchMock.mockResolvedValueOnce(jsonResponse({ code: "UNAUTHORIZED" }, 401));
    const authRender = render(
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
    expect(routerPushMock).toHaveBeenCalledWith(
      `/entrar?returnTo=${encodeURIComponent(`/inscripciones/${EVENT_ID}/resultado?registrationId=${REG_ID}`)}&motivo=sesion-expirada`,
    );
    authRender.unmount();

    // 5) 410 switches to safe Borrador caducado view
    fetchMock.mockResolvedValueOnce(jsonResponse({ code: "REGISTRATION_DRAFT_EXPIRED" }, 410));
    const goneRender = render(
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
      screen.getByRole("heading", { level: 1, name: "Borrador caducado" }),
    ).toBeInTheDocument();
    expect(goneRender.container.querySelector(`main a[href*="${EVENT_ID}"]`)).toBeNull();
    assertNoAlertRoles(goneRender.container);
    goneRender.unmount();

    // 6) 403 halts polling with polite alert
    fetchMock.mockResolvedValueOnce(jsonResponse({ code: "FORBIDDEN" }, 403));
    const forbidRender = render(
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
    expect(screen.getByText("Acción no permitida")).toBeInTheDocument();
    assertNoAlertRoles(forbidRender.container);
    forbidRender.unmount();
  });

  it("respects 429 Retry-After (HTTP-date & fallback 60s) and enforces 5s manual button cooldown", async () => {
    const httpDate = new Date(BASE_NOW + 20_000).toUTCString();
    fetchMock.mockResolvedValueOnce(
      jsonResponse({ code: "TOO_MANY_REQUESTS" }, 429, { "Retry-After": httpDate }),
    );
    const { container } = render(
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
    expect(screen.getByText("Demasiadas solicitudes seguidas")).toBeInTheDocument();
    const checkBtn = screen.getByRole("button", { name: "Comprobar estado ahora" });
    expect(checkBtn).toBeDisabled();
    assertNoAlertRoles(container);

    // Wait out Retry-After (18s remaining) then verify manual check + 5s cooldown
    await act(async () => {
      await vi.advanceTimersByTimeAsync(20_000);
    });
    expect(checkBtn).not.toBeDisabled();

    fetchMock.mockResolvedValueOnce(jsonResponse(makeOutcome()));
    await act(async () => {
      fireEvent.click(checkBtn);
      await Promise.resolve();
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(checkBtn).toBeDisabled();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(checkBtn).not.toBeDisabled();
  });

  it("retries payment safely on DRAFT+FAILED+canRetryPayment with double-click lock, stable Idempotency-Key, URL validation and 409 tier refresh", async () => {
    const onExternalNavigate = vi.fn();
    const draftOutcome = makeOutcome({
      registrationStatus: "DRAFT",
      paymentStatus: "FAILED",
      reservedUntilUtc: null,
      canRetryPayment: true,
      userStatusMessageEs: "El último intento de pago no se completó. Tu borrador sigue guardado.",
    });

    // 1) Unsafe checkout URL rejected (no navigation), 2) Double-click lock
    let resolveFirst!: (res: Response) => void;
    fetchMock.mockImplementationOnce(
      () =>
        new Promise<Response>((resolve) => {
          resolveFirst = resolve;
        }),
    );

    const { container } = render(
      <RegistrationOutcomeView
        eventId={EVENT_ID}
        initialOutcome={draftOutcome}
        initialDetail={makeDetail()}
        initialNowIsoUtc={new Date(BASE_NOW).toISOString()}
        onExternalNavigate={onExternalNavigate}
      />,
    );

    const retryBtn = screen.getByRole("button", { name: "Reintentar pago" });
    fireEvent.click(retryBtn);
    fireEvent.click(retryBtn); // In-flight lock blocks second request.
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const firstCallInit = fetchMock.mock.calls[0]?.[1];
    const firstKey = new Headers(firstCallInit?.headers).get("Idempotency-Key");
    expect(firstKey).toMatch(/^[0-9a-f-]{36}$/i);
    expect(JSON.parse(String(firstCallInit?.body))).toEqual({ knownPriceTierId: TIER_1 });

    await act(async () => {
      resolveFirst(
        jsonResponse(
          {
            registrationId: REG_ID,
            paymentId: "80000000-0000-4000-8000-000000000001",
            status: "PENDING_PAYMENT",
            paymentStatus: "CREATED",
            mode: "test",
            checkoutUrl: "https://evil.example.invalid/pay",
            reservedUntilUtc: new Date(BASE_NOW + 15 * 60_000).toISOString(),
            pricing: { unitAmountCents: 2200, feeCents: 150, totalCents: 2350, currency: "EUR" },
          },
          201,
        ),
      );
      await Promise.resolve();
    });
    expect(onExternalNavigate).not.toHaveBeenCalled();
    expect(screen.getByText("No hemos podido verificar la pasarela de pago")).toBeInTheDocument();
    assertNoAlertRoles(container);

    // 2) Same Idempotency-Key reused after 409 PRICE_TIER_CHANGED triggers single detail reload & regenerates key
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ code: "PRICE_TIER_CHANGED" }, 409))
      .mockResolvedValueOnce(
        jsonResponse({
          id: REG_ID,
          registrationCode: "OAK-2026-OUT01",
          eventId: EVENT_ID,
          eventSlug: "trail-puentes-viejas",
          eventTitle: "Trail Puentes Viejas",
          eventStartsAtUtc: "2027-03-15T08:00:00.000Z",
          eventTimezone: "Europe/Madrid",
          eventModalityId: "50000000-0000-4000-8000-000000000001",
          modalityName: "Larga 21K",
          priceTierId: TIER_2,
          status: "DRAFT",
          completedStage: 3,
          pricing: { unitAmountCents: 2500, feeCents: 150, totalCents: 2650, currency: "EUR" },
          priceChangedSinceDraft: false,
          draftExpiresAtUtc: null,
          reservedUntilUtc: null,
          confirmedAtUtc: null,
          participant: null,
        }),
      );

    await act(async () => {
      fireEvent.click(retryBtn);
      await Promise.resolve();
    });
    const secondCallInit = fetchMock.mock.calls[1]?.[1];
    expect(new Headers(secondCallInit?.headers).get("Idempotency-Key")).toBe(firstKey);
    expect(String(fetchMock.mock.calls[2]?.[0])).toBe(`/api/v1/registrations/${REG_ID}`);
    expect(screen.getAllByText("26,50 EUR").length).toBeGreaterThanOrEqual(1);

    // 3) Next retry sends NEW priceTierId and NEW Idempotency-Key and navigates to safe Stripe URL
    fetchMock.mockResolvedValueOnce(
      jsonResponse(
        {
          registrationId: REG_ID,
          paymentId: "80000000-0000-4000-8000-000000000002",
          status: "PENDING_PAYMENT",
          paymentStatus: "CREATED",
          mode: "test",
          checkoutUrl: "https://checkout.stripe.com/c/pay/cs_test_oak_retry",
          reservedUntilUtc: new Date(BASE_NOW + 15 * 60_000).toISOString(),
          pricing: { unitAmountCents: 2500, feeCents: 150, totalCents: 2650, currency: "EUR" },
        },
        201,
      ),
    );
    await act(async () => {
      fireEvent.click(retryBtn);
      await Promise.resolve();
    });
    const thirdCallInit = fetchMock.mock.calls[3]?.[1];
    const thirdKey = new Headers(thirdCallInit?.headers).get("Idempotency-Key");
    expect(thirdKey).not.toBe(firstKey);
    expect(JSON.parse(String(thirdCallInit?.body))).toEqual({ knownPriceTierId: TIER_2 });
    expect(onExternalNavigate).toHaveBeenCalledWith(
      "https://checkout.stripe.com/c/pay/cs_test_oak_retry",
    );
    assertNoAlertRoles(container);
    assertNoMisRetosInMain(container);
  });

  it("handles countdown expiry live transition from pending_active to pending_expired", async () => {
    const { container } = render(
      <RegistrationOutcomeView
        eventId={EVENT_ID}
        initialOutcome={makeOutcome({
          reservedUntilUtc: new Date(BASE_NOW + 1500).toISOString(),
          canRetryPayment: true,
        })}
        initialDetail={makeDetail()}
        initialNowIsoUtc={new Date(BASE_NOW).toISOString()}
      />,
    );

    expect(
      screen.getByRole("heading", { level: 1, name: "Comprobando el estado de tu pago" }),
    ).toBeInTheDocument();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2100);
    });
    expect(
      screen.getByRole("heading", { level: 1, name: "Reserva temporal caducada" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Reintentar pago" })).not.toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
    assertNoAlertRoles(container);
  });
});
