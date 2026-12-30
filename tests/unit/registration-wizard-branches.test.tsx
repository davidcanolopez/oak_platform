import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  extractRegistrationClientDataFromPayload,
  isSafeStripeCheckoutUrl,
  parseRegistrationApiError,
  RegistrationModalityStep,
  RegistrationParticipantStep,
  RegistrationPaymentStep,
  RegistrationReviewStep,
  RegistrationWizardShell,
  toWizardEventSummary,
  toWizardRegistrationClientData,
  type WizardEventSummary,
  type WizardRegistrationClientData,
} from "@/components/registration";
import { CatalogDomainError } from "@/modules/catalog";
import { buildAuthenticatedActorContext, createAnonymousActorContext } from "@/modules/identity";
import { RegistrationDomainError } from "@/modules/registration";
import type { PublicEventDetail } from "@/shared/contracts/catalog";
import type { RegistrationDetailResponse } from "@/shared/contracts/registration";

const routerPushMock = vi.fn();
const routerRefreshMock = vi.fn();
const redirectMock = vi.fn((url: string) => {
  throw new Error(`NEXT_REDIRECT:${url}`);
});
const notFoundMock = vi.fn(() => {
  throw new Error("NEXT_NOT_FOUND");
});
const resolveActorMock = vi.fn();
const getPublicEventDetailByIdMock = vi.fn();
const getRegistrationDetailMock = vi.fn();
const getMyProfileMock = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: routerPushMock, refresh: routerRefreshMock }),
  redirect: (url: string) => redirectMock(url),
  notFound: () => notFoundMock(),
}));

vi.mock("@/components/catalog/catalog-ssr-actor", () => ({
  resolveCatalogSsrActor: () => resolveActorMock(),
}));

vi.mock("@/modules/catalog", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/modules/catalog")>();
  return {
    ...actual,
    createPgCatalogRepository: () => ({}),
    getDefaultCatalogRateLimiter: () => ({ check: vi.fn() }),
    getPublicEventDetailById: (...args: unknown[]) => getPublicEventDetailByIdMock(...args),
  };
});

vi.mock("@/modules/registration", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/modules/registration")>();
  return {
    ...actual,
    createPgRegistrationRepository: () => ({}),
    getDefaultRegistrationRateLimiter: () => ({ check: vi.fn() }),
    getRegistrationDetail: (...args: unknown[]) => getRegistrationDetailMock(...args),
  };
});

vi.mock("@/modules/athlete", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/modules/athlete")>();
  return {
    ...actual,
    createPgAthleteRepository: () => ({}),
    getDefaultAthleteRateLimiter: () => ({ check: vi.fn() }),
    getMyProfile: (...args: unknown[]) => getMyProfileMock(...args),
  };
});

import { resolveWizardSsrContext } from "@/components/registration/registration-ssr";
import ModalidadPage from "@/app/inscripciones/[eventId]/modalidad/page";
import DatosPage from "@/app/inscripciones/[eventId]/datos/page";
import RevisionPage from "@/app/inscripciones/[eventId]/revision/page";
import PagoPage from "@/app/inscripciones/[eventId]/pago/page";

const EVENT_ID = "40000000-0000-4000-8000-000000000001";
const MOD_ID_1 = "50000000-0000-4000-8000-000000000001";
const TIER_ID_1 = "60000000-0000-4000-8000-000000000001";
const TIER_ID_2 = "60000000-0000-4000-8000-000000000002";
const DRAFT_ID = "70000000-0000-4000-8000-000000000001";
const USER_ID = "20000000-0000-4000-8000-000000000010";

const ATHLETE_ACTOR = buildAuthenticatedActorContext({
  userId: USER_ID,
  platformRole: "ATHLETE",
  mfaVerified: false,
  lastAuthAtUtc: "2026-12-29T12:00:00Z",
  activeOrganizations: [],
});

const ADMIN_ACTOR = buildAuthenticatedActorContext({
  userId: "20000000-0000-4000-8000-000000000008",
  platformRole: "ADMIN",
  mfaVerified: true,
  lastAuthAtUtc: "2026-12-29T12:00:00Z",
  activeOrganizations: [],
});

function makePublicDetail(overrides?: Partial<PublicEventDetail>): PublicEventDetail {
  return {
    id: EVENT_ID,
    slug: "trail-puentes-viejas-lozoya",
    title: "Trail Puentes Viejas",
    discipline: "trail",
    status: "PUBLISHED",
    region: "Comunidad de Madrid",
    municipality: "Buitrago del Lozoya",
    locationName: "Área recreativa de Puentes Viejas",
    startsAtUtc: "2027-04-18T07:30:00Z",
    registrationClosesAtUtc: "2027-04-15T21:59:59Z",
    timezone: "Europe/Madrid",
    regulationSummary: "Material obligatorio.",
    cancellationPolicySummary: "Devolución íntegra hasta 14 días antes.",
    publicContactEmail: "puentes-viejas@oak-demo.invalid",
    organization: {
      id: "10000000-0000-4000-8000-000000000001",
      slug: "club-senderos-del-lozoya",
      displayName: "Club Deportivo Senderos del Lozoya",
      municipality: "Buitrago del Lozoya",
    },
    modalities: [
      {
        id: MOD_ID_1,
        name: "Trail Corto 14K",
        distanceMeters: 14000,
        elevationGainMeters: 420,
        level: "MEDIO",
        timeLimitMinutes: 180,
        capacityLimit: 180,
        reservedCount: 64,
        remainingSpots: 116,
        availabilityState: "AVAILABLE",
        activePriceTier: {
          id: TIER_ID_1,
          label: "General",
          amountCents: 2200,
          managementFeeCents: 150,
          totalCents: 2350,
          currency: "EUR",
          validFromUtc: "2026-11-01T00:00:00Z",
          validUntilUtc: "2027-04-15T21:59:59Z",
          maxQuantity: 180,
          isCurrentlyActive: true,
        },
        priceTiers: [
          {
            id: TIER_ID_1,
            label: "General",
            amountCents: 2200,
            managementFeeCents: 150,
            totalCents: 2350,
            currency: "EUR",
            validFromUtc: "2026-11-01T00:00:00Z",
            validUntilUtc: "2027-04-15T21:59:59Z",
            maxQuantity: 180,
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

function makeEventSummary(overrides?: Partial<WizardEventSummary>): WizardEventSummary {
  return { ...toWizardEventSummary(makePublicDetail()), ...overrides };
}

function makeRegResponse(
  overrides?: Partial<RegistrationDetailResponse>,
): RegistrationDetailResponse {
  return {
    id: DRAFT_ID,
    registrationCode: "OAK-DEMO-AB12",
    userId: USER_ID,
    eventId: EVENT_ID,
    eventSlug: "trail-puentes-viejas-lozoya",
    eventTitle: "Trail Puentes Viejas",
    eventStartsAtUtc: "2027-04-18T07:30:00Z",
    eventTimezone: "Europe/Madrid",
    eventModalityId: MOD_ID_1,
    modalityName: "Trail Corto 14K",
    priceTierId: TIER_ID_1,
    status: "DRAFT",
    completedStage: 1,
    pricing: { unitAmountCents: 2200, feeCents: 150, totalCents: 2350, currency: "EUR" },
    priceChangedSinceDraft: false,
    draftExpiresAtUtc: "2027-01-05T12:00:00Z",
    reservedUntilUtc: null,
    confirmedAtUtc: null,
    createdAtUtc: "2026-12-29T12:00:00Z",
    updatedAtUtc: "2026-12-29T12:00:00Z",
    participant: null,
    ...overrides,
  };
}

function makeDraftClient(
  overrides?: Partial<WizardRegistrationClientData>,
): WizardRegistrationClientData {
  return { ...toWizardRegistrationClientData(makeRegResponse()), ...overrides };
}

function makeJsonRes(status: number, body: unknown, headers?: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...(headers ?? {}) },
  });
}

function setOnline(online: boolean): void {
  Object.defineProperty(navigator, "onLine", { configurable: true, value: online });
}

beforeEach(() => {
  vi.clearAllMocks();
  setOnline(true);
  vi.stubGlobal("fetch", vi.fn());
});

afterEach(() => {
  cleanup();
  setOnline(true);
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("Wizard pages, shell logout and SSR edge branches", () => {
  const wizardPages = [
    { name: "modalidad", fn: ModalidadPage },
    { name: "datos", fn: DatosPage },
    { name: "revision", fn: RevisionPage },
    { name: "pago", fn: PagoPage },
  ] as const;

  it.each(wizardPages)(
    "covers $name page.tsx admin, forbidden, not_found and error branches",
    async ({ fn }) => {
      resolveActorMock.mockResolvedValueOnce(ADMIN_ACTOR);
      render(await fn({ params: Promise.resolve({ eventId: EVENT_ID }) }));
      expect(screen.getByText("Acceso restringido")).toBeInTheDocument();
      cleanup();

      resolveActorMock.mockResolvedValueOnce(ATHLETE_ACTOR);
      getPublicEventDetailByIdMock.mockResolvedValueOnce(makePublicDetail());
      getRegistrationDetailMock.mockRejectedValueOnce(
        new RegistrationDomainError({
          code: "FORBIDDEN",
          httpStatus: 403,
          messageKey: "oak.errors.authz.forbidden",
          userMessageEs: "Denegado",
        }),
      );
      render(
        await fn({
          params: Promise.resolve({ eventId: EVENT_ID }),
          searchParams: Promise.resolve({ draftId: DRAFT_ID }),
        }),
      );
      expect(screen.getByText(/No tienes permisos/)).toBeInTheDocument();
      cleanup();

      resolveActorMock.mockResolvedValueOnce(ATHLETE_ACTOR);
      getPublicEventDetailByIdMock.mockRejectedValueOnce(
        new CatalogDomainError({
          code: "NOT_FOUND",
          httpStatus: 404,
          messageKey: "oak.errors.resource.notFound",
          userMessageEs: "No",
        }),
      );
      await expect(fn({ params: Promise.resolve({ eventId: EVENT_ID }) })).rejects.toThrow(
        "NEXT_NOT_FOUND",
      );

      resolveActorMock.mockResolvedValueOnce(ATHLETE_ACTOR);
      getPublicEventDetailByIdMock.mockRejectedValueOnce(new Error("down"));
      render(await fn({ params: Promise.resolve({ eventId: EVENT_ID }) }));
      expect(screen.getByText("No hemos podido cargar tu inscripción")).toBeInTheDocument();
    },
  );

  it("renders ready RevisionPage and PagoPage (including checkout=cancelled array)", async () => {
    resolveActorMock.mockResolvedValueOnce(ATHLETE_ACTOR);
    getPublicEventDetailByIdMock.mockResolvedValueOnce(makePublicDetail());
    getRegistrationDetailMock.mockResolvedValueOnce(
      makeRegResponse({
        completedStage: 2,
        participant: {
          id: "90000000-0000-4000-8000-000000000001",
          fullName: "Elena",
          email: "elena@oak-demo.invalid",
          birthDate: null,
          phone: null,
          emergencyContact: "Carlos 600000222",
          clubOrTeam: null,
          documentType: null,
          documentNumber: null,
          anonymizedAtUtc: null,
        },
      }),
    );
    render(
      await RevisionPage({
        params: Promise.resolve({ eventId: EVENT_ID }),
        searchParams: Promise.resolve({ draftId: DRAFT_ID }),
      }),
    );
    expect(
      screen.getByRole("heading", { level: 1, name: "Revisión y consentimiento" }),
    ).toBeInTheDocument();
    cleanup();

    resolveActorMock.mockResolvedValueOnce(ATHLETE_ACTOR);
    getPublicEventDetailByIdMock.mockResolvedValueOnce(makePublicDetail());
    getRegistrationDetailMock.mockResolvedValueOnce(makeRegResponse({ completedStage: 3 }));
    render(
      await PagoPage({
        params: Promise.resolve({ eventId: EVENT_ID }),
        searchParams: Promise.resolve({ draftId: DRAFT_ID, checkout: ["cancelled"] }),
      }),
    );
    expect(screen.getByText("Pago cancelado")).toBeInTheDocument();
  });

  it("covers SSR edge states (anonymous login, array draftId, 404/error, CANCELLED, stage skip, profile prefill)", async () => {
    resolveActorMock.mockResolvedValueOnce(createAnonymousActorContext());
    expect(
      await resolveWizardSsrContext({
        eventId: EVENT_ID,
        rawDraftId: DRAFT_ID,
        currentStep: "pago",
        checkoutCancelled: true,
      }),
    ).toMatchObject({ status: "redirect_login" });

    resolveActorMock.mockResolvedValueOnce(ATHLETE_ACTOR);
    getPublicEventDetailByIdMock.mockResolvedValueOnce(makePublicDetail());
    expect(
      await resolveWizardSsrContext({
        eventId: EVENT_ID,
        rawDraftId: [DRAFT_ID],
        currentStep: "modalidad",
      }),
    ).toEqual({ status: "not_found" });

    resolveActorMock.mockResolvedValueOnce(ATHLETE_ACTOR);
    getPublicEventDetailByIdMock.mockResolvedValueOnce(makePublicDetail());
    getRegistrationDetailMock.mockRejectedValueOnce(
      new RegistrationDomainError({
        code: "NOT_FOUND",
        httpStatus: 404,
        messageKey: "oak.errors.registration.notFound",
        userMessageEs: "No",
      }),
    );
    expect(
      await resolveWizardSsrContext({
        eventId: EVENT_ID,
        rawDraftId: DRAFT_ID,
        currentStep: "datos",
      }),
    ).toEqual({ status: "not_found" });

    resolveActorMock.mockResolvedValueOnce(ATHLETE_ACTOR);
    getPublicEventDetailByIdMock.mockResolvedValueOnce(makePublicDetail());
    getRegistrationDetailMock.mockRejectedValueOnce(new Error("db"));
    expect(
      await resolveWizardSsrContext({
        eventId: EVENT_ID,
        rawDraftId: DRAFT_ID,
        currentStep: "datos",
      }),
    ).toMatchObject({ status: "error" });

    resolveActorMock.mockResolvedValueOnce(ATHLETE_ACTOR);
    getPublicEventDetailByIdMock.mockResolvedValueOnce(makePublicDetail());
    getRegistrationDetailMock.mockResolvedValueOnce(makeRegResponse({ status: "CANCELLED" }));
    expect(
      await resolveWizardSsrContext({
        eventId: EVENT_ID,
        rawDraftId: DRAFT_ID,
        currentStep: "revision",
      }),
    ).toEqual({ status: "redirect_step", href: `/inscripciones/${EVENT_ID}/modalidad` });

    resolveActorMock.mockResolvedValueOnce(ATHLETE_ACTOR);
    getPublicEventDetailByIdMock.mockResolvedValueOnce(makePublicDetail());
    getRegistrationDetailMock.mockResolvedValueOnce(
      makeRegResponse({ status: "DRAFT", completedStage: 1 }),
    );
    expect(
      await resolveWizardSsrContext({
        eventId: EVENT_ID,
        rawDraftId: DRAFT_ID,
        currentStep: "pago",
      }),
    ).toEqual({
      status: "redirect_step",
      href: `/inscripciones/${EVENT_ID}/datos?draftId=${DRAFT_ID}`,
    });

    resolveActorMock.mockResolvedValueOnce(ATHLETE_ACTOR);
    getPublicEventDetailByIdMock.mockResolvedValueOnce(makePublicDetail());
    getRegistrationDetailMock.mockResolvedValueOnce(
      makeRegResponse({ status: "DRAFT", completedStage: 1 }),
    );
    getMyProfileMock.mockResolvedValueOnce({
      fullName: "Elena Perfil",
      birthDate: "1990-01-01",
      phone: "600000111",
      emergencyContactName: "Carlos",
      emergencyContactPhone: "600000222",
    });
    const okPrefill = await resolveWizardSsrContext({
      eventId: EVENT_ID,
      rawDraftId: DRAFT_ID,
      currentStep: "datos",
    });
    expect(okPrefill).toMatchObject({
      status: "ready",
      profilePrefill: { fullName: "Elena Perfil" },
    });

    resolveActorMock.mockResolvedValueOnce(ATHLETE_ACTOR);
    getPublicEventDetailByIdMock.mockResolvedValueOnce(makePublicDetail());
    getRegistrationDetailMock.mockResolvedValueOnce(
      makeRegResponse({ status: "DRAFT", completedStage: 1 }),
    );
    getMyProfileMock.mockRejectedValueOnce(new Error("profile down"));
    const fallbackPrefill = await resolveWizardSsrContext({
      eventId: EVENT_ID,
      rawDraftId: DRAFT_ID,
      currentStep: "datos",
    });
    expect(fallbackPrefill).toMatchObject({ status: "ready", profilePrefill: null });
  });

  it("handles RegistrationWizardShell logout offline, 500, catch, dismiss and 200 redirect", async () => {
    const fetchMock = vi.mocked(fetch);
    render(
      <RegistrationWizardShell currentPath="/explorar" heading="Paso">
        <p>Contenido</p>
      </RegistrationWizardShell>,
    );

    const logoutBtn = screen.getByRole("button", { name: "Cerrar sesión" });
    setOnline(false);
    fireEvent.click(logoutBtn);
    expect(await screen.findByText("Sin conexión para cerrar sesión")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cerrar aviso" }));

    setOnline(true);
    fetchMock.mockResolvedValueOnce(makeJsonRes(500, { code: "INTERNAL_ERROR" }));
    fireEvent.click(logoutBtn);
    expect(await screen.findByText("No hemos podido cerrar tu sesión")).toBeInTheDocument();

    fetchMock.mockRejectedValueOnce(new Error("network"));
    fireEvent.click(logoutBtn);
    expect(await screen.findByText("Sin conexión con el servidor")).toBeInTheDocument();

    fetchMock.mockResolvedValueOnce(makeJsonRes(200, {}));
    fireEvent.click(logoutBtn);
    await waitFor(() => {
      expect(routerPushMock).toHaveBeenCalledWith("/");
    });
  });
});

function fillValidParticipantFields(): void {
  fireEvent.change(screen.getByLabelText(/Nombre completo/), {
    target: { value: "Elena Prueba" },
  });
  fireEvent.change(screen.getByLabelText(/Correo electrónico/), {
    target: { value: "elena@oak-demo.invalid" },
  });
  fireEvent.change(screen.getByLabelText(/Fecha de nacimiento/), {
    target: { value: "1990-01-01" },
  });
  fireEvent.change(screen.getByLabelText(/Teléfono/), { target: { value: "600000111" } });
  fireEvent.change(screen.getByLabelText(/Contacto de emergencia/), {
    target: { value: "Carlos 600000222" },
  });
  fireEvent.change(screen.getByLabelText(/Club o equipo/), { target: { value: "Club OAK" } });
}

describe("Step components remaining error, offline and edge branches", () => {
  it("covers ModalityStep offline, malformed payload, catch, dismiss, closed event and same-modality continue", async () => {
    const fetchMock = vi.mocked(fetch);
    render(
      <RegistrationModalityStep
        event={makeEventSummary()}
        initialDraft={makeDraftClient({ status: "CANCELLED" })}
      />,
    );
    expect(screen.getByText("Inscripción anterior cancelada")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cerrar aviso" }));

    const continueBtn = screen.getByRole("button", { name: "Continuar a datos" });
    setOnline(false);
    fireEvent.click(continueBtn);
    expect(await screen.findByText("Sin conexión a internet")).toBeInTheDocument();

    setOnline(true);
    fetchMock.mockResolvedValueOnce(makeJsonRes(200, { bad: true }));
    fireEvent.click(continueBtn);
    expect(await screen.findByText("No hemos podido confirmar el borrador")).toBeInTheDocument();

    fetchMock.mockRejectedValueOnce(new Error("offline"));
    fireEvent.click(continueBtn);
    expect(await screen.findByText("Sin conexión con el servidor")).toBeInTheDocument();

    cleanup();
    render(
      <RegistrationModalityStep
        event={makeEventSummary()}
        initialDraft={makeDraftClient({ status: "DRAFT" })}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Continuar a datos" }));
    expect(routerPushMock).toHaveBeenCalledWith(
      `/inscripciones/${EVENT_ID}/datos?draftId=${DRAFT_ID}`,
    );

    cleanup();
    render(
      <RegistrationModalityStep
        event={makeEventSummary({ canRegister: false })}
        initialDraft={null}
      />,
    );
    expect(screen.getByText("Inscripciones no disponibles")).toBeInTheDocument();
  });

  it("covers ParticipantStep empty-profile notice, dismiss and client error clearing on change", () => {
    render(
      <RegistrationParticipantStep
        event={makeEventSummary()}
        initialDraft={makeDraftClient()}
        profilePrefill={null}
      />,
    );
    expect(screen.getByText("Completa los datos del participante")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cerrar aviso" }));

    fireEvent.click(screen.getByRole("button", { name: "Continuar a revisión" }));
    expect(screen.getByLabelText(/Nombre completo/)).toHaveAttribute("aria-invalid", "true");
    fillValidParticipantFields();
    expect(screen.getByLabelText(/Nombre completo/)).not.toHaveAttribute("aria-invalid", "true");
  });

  it("covers ParticipantStep offline, 422 server field mapping and clearing", async () => {
    const fetchMock = vi.mocked(fetch);
    render(
      <RegistrationParticipantStep
        event={makeEventSummary()}
        initialDraft={makeDraftClient()}
        profilePrefill={null}
      />,
    );
    fillValidParticipantFields();
    const submitBtn = screen.getByRole("button", { name: "Continuar a revisión" });

    setOnline(false);
    fireEvent.click(submitBtn);
    expect(await screen.findByText("Sin conexión a internet")).toBeInTheDocument();

    setOnline(true);
    fetchMock.mockResolvedValueOnce(
      makeJsonRes(422, {
        code: "VALIDATION_ERROR",
        fieldErrors: [
          { field: "fullName", userMessageEs: "e1" },
          { field: "email", userMessageEs: "e2" },
          { field: "birthDate", userMessageEs: "e3" },
          { field: "phone", userMessageEs: "e4" },
          { field: "emergencyContact", userMessageEs: "e5" },
          { field: "clubOrTeam", userMessageEs: "e6" },
        ],
      }),
    );
    fireEvent.click(submitBtn);
    expect(await screen.findByText("e1")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/Nombre completo/), { target: { value: "Elena P" } });
    fireEvent.change(screen.getByLabelText(/Correo electrónico/), {
      target: { value: "e@oak-demo.invalid" },
    });
    fireEvent.change(screen.getByLabelText(/Fecha de nacimiento/), {
      target: { value: "1990-02-02" },
    });
    fireEvent.change(screen.getByLabelText(/Teléfono/), { target: { value: "600000112" } });
    fireEvent.change(screen.getByLabelText(/Contacto de emergencia/), {
      target: { value: "Carlos 600000223" },
    });
    fireEvent.change(screen.getByLabelText(/Club o equipo/), { target: { value: "Club 2" } });
    expect(screen.queryByText("e1")).not.toBeInTheDocument();
  });

  it("covers ParticipantStep 401, malformed payload, network catch and 410 expired draft", async () => {
    const fetchMock = vi.mocked(fetch);
    render(
      <RegistrationParticipantStep
        event={makeEventSummary()}
        initialDraft={makeDraftClient()}
        profilePrefill={null}
      />,
    );
    fillValidParticipantFields();
    const submitBtn = screen.getByRole("button", { name: "Continuar a revisión" });

    fetchMock.mockResolvedValueOnce(makeJsonRes(401, { code: "UNAUTHORIZED" }));
    fireEvent.click(submitBtn);
    await waitFor(() => {
      expect(routerPushMock).toHaveBeenCalledWith(
        expect.stringContaining("motivo=sesion-expirada"),
      );
    });

    fetchMock.mockResolvedValueOnce(makeJsonRes(200, { invalid: true }));
    fireEvent.click(submitBtn);
    expect(
      await screen.findByText("No hemos podido confirmar los datos guardados"),
    ).toBeInTheDocument();

    fetchMock.mockRejectedValueOnce(new Error("net"));
    fireEvent.click(submitBtn);
    expect(await screen.findByText("Sin conexión con el servidor")).toBeInTheDocument();

    fetchMock.mockResolvedValueOnce(makeJsonRes(410, { code: "REGISTRATION_DRAFT_EXPIRED" }));
    fireEvent.click(submitBtn);
    expect(await screen.findByText("Tu borrador ha caducado")).toBeInTheDocument();
  });

  it("covers ReviewStep DialogSheet footer close and blocked submit when price changed", async () => {
    const user = userEvent.setup();
    render(
      <RegistrationReviewStep
        event={makeEventSummary()}
        initialDraft={makeDraftClient({
          completedStage: 2,
          priceChangedSinceDraft: true,
          pricing: { unitAmountCents: 0, feeCents: 0, totalCents: 0, currency: "EUR" },
          participant: {
            fullName: "Elena",
            email: "elena@oak-demo.invalid",
            birthDate: "1990-01-01",
            phone: "600000111",
            emergencyContact: "Carlos 600000222",
            clubOrTeam: "Club",
          },
        })}
      />,
    );

    await user.click(
      screen.getByRole("button", { name: "Leer reglamento y política de cancelación" }),
    );
    await user.click(await screen.findByRole("button", { name: "Entendido" }));

    const reviewForm = document.querySelector("main form");
    expect(reviewForm).not.toBeNull();
    fireEvent.submit(reviewForm!);
    expect(await screen.findByText("Actualiza primero la tarifa vigente")).toBeInTheDocument();
  });

  it("covers ReviewStep refresh price offline, 401, 500, malformed, catch and 410", async () => {
    const fetchMock = vi.mocked(fetch);
    render(
      <RegistrationReviewStep
        event={makeEventSummary()}
        initialDraft={makeDraftClient({ completedStage: 2, priceChangedSinceDraft: true })}
      />,
    );
    const refreshBtn = screen.getByRole("button", {
      name: "Actualizar importe con tarifa vigente",
    });

    setOnline(false);
    fireEvent.click(refreshBtn);
    expect(await screen.findByText("Sin conexión a internet")).toBeInTheDocument();

    setOnline(true);
    fetchMock.mockResolvedValueOnce(makeJsonRes(401, { code: "UNAUTHORIZED" }));
    fireEvent.click(refreshBtn);
    await waitFor(() => {
      expect(routerPushMock).toHaveBeenCalledWith(
        expect.stringContaining("motivo=sesion-expirada"),
      );
    });
    fetchMock.mockResolvedValueOnce(makeJsonRes(500, { code: "INTERNAL_ERROR" }));
    fireEvent.click(refreshBtn);
    expect(await screen.findByText("No hemos podido actualizar la tarifa")).toBeInTheDocument();
    fetchMock.mockResolvedValueOnce(makeJsonRes(200, { bad: true }));
    fireEvent.click(refreshBtn);
    expect(
      await screen.findByText("No hemos podido verificar la nueva tarifa"),
    ).toBeInTheDocument();
    fetchMock.mockRejectedValueOnce(new Error("net"));
    fireEvent.click(refreshBtn);
    expect(await screen.findByText("Sin conexión con el servidor")).toBeInTheDocument();
    fetchMock.mockResolvedValueOnce(makeJsonRes(410, { code: "REGISTRATION_DRAFT_EXPIRED" }));
    fireEvent.click(refreshBtn);
    expect(await screen.findByText("Tu borrador ha caducado")).toBeInTheDocument();
  });

  it("covers ReviewStep submit offline, 401, 500, malformed, catch, communications=true and PRICE_TIER_CHANGED", async () => {
    const fetchMock = vi.mocked(fetch);
    render(
      <RegistrationReviewStep
        event={makeEventSummary()}
        initialDraft={makeDraftClient({ completedStage: 2 })}
      />,
    );

    const checkboxes = screen.getAllByRole("checkbox");
    fireEvent.click(checkboxes[0]!);
    fireEvent.click(checkboxes[1]!);
    const submitBtn = screen.getByRole("button", { name: "Continuar al pago" });

    setOnline(false);
    fireEvent.click(submitBtn);
    expect(await screen.findByText("Sin conexión a internet")).toBeInTheDocument();
    setOnline(true);
    fetchMock.mockResolvedValueOnce(makeJsonRes(401, { code: "UNAUTHORIZED" }));
    fireEvent.click(submitBtn);
    await waitFor(() => {
      expect(routerPushMock).toHaveBeenCalledWith(
        expect.stringContaining("motivo=sesion-expirada"),
      );
    });
    fetchMock.mockResolvedValueOnce(makeJsonRes(500, { code: "INTERNAL_ERROR" }));
    fireEvent.click(submitBtn);
    expect(await screen.findByText("No hemos podido registrar tu revisión")).toBeInTheDocument();
    fetchMock.mockResolvedValueOnce(makeJsonRes(200, { bad: true }));
    fireEvent.click(submitBtn);
    expect(await screen.findByText("No hemos podido confirmar la revisión")).toBeInTheDocument();
    fetchMock.mockRejectedValueOnce(new Error("net"));
    fireEvent.click(submitBtn);
    expect(await screen.findByText("Sin conexión con el servidor")).toBeInTheDocument();
    fetchMock.mockResolvedValueOnce(makeJsonRes(409, { code: "PRICE_TIER_CHANGED" }));
    fireEvent.click(submitBtn);
    expect(
      (await screen.findAllByText("La tarifa vigente ha cambiado")).length,
    ).toBeGreaterThanOrEqual(1);
    fireEvent.click(screen.getByRole("button", { name: "Cerrar aviso" }));
  });

  it("covers ReviewStep submit 410 REGISTRATION_DRAFT_EXPIRED", async () => {
    const fetchMock = vi.mocked(fetch);
    render(
      <RegistrationReviewStep
        event={makeEventSummary()}
        initialDraft={makeDraftClient({ completedStage: 2 })}
      />,
    );
    fireEvent.click(screen.getAllByRole("checkbox")[0]!);
    fetchMock.mockResolvedValueOnce(makeJsonRes(410, { code: "REGISTRATION_DRAFT_EXPIRED" }));
    fireEvent.click(screen.getByRole("button", { name: "Continuar al pago" }));
    expect(await screen.findByText("Tu borrador ha caducado")).toBeInTheDocument();
  });

  it("covers PaymentStep active PENDING_PAYMENT countdown, resume checkout and REFUNDED state", async () => {
    const fetchMock = vi.mocked(fetch);
    const navSpy = vi.fn();

    vi.useFakeTimers({ shouldAdvanceTime: true });
    render(
      <RegistrationPaymentStep
        event={makeEventSummary()}
        initialDraft={makeDraftClient({
          status: "PENDING_PAYMENT",
          completedStage: 3,
          reservedUntilUtc: new Date(Date.now() + 10 * 60_000).toISOString(),
        })}
        checkoutCancelled
        onExternalNavigate={navSpy}
      />,
    );
    expect(screen.getByText("Pendiente de pago")).toBeInTheDocument();
    await act(async () => {
      vi.advanceTimersByTime(1100);
    });
    vi.useRealTimers();

    fetchMock.mockResolvedValueOnce(
      makeJsonRes(201, {
        registrationId: DRAFT_ID,
        paymentId: "80000000-0000-4000-8000-000000000001",
        status: "PENDING_PAYMENT",
        mode: "test",
        checkoutUrl: "https://checkout.stripe.com/c/pay/cs_test_resume_123",
        reservedUntilUtc: new Date(Date.now() + 14 * 60_000).toISOString(),
        pricing: { unitAmountCents: 2200, feeCents: 150, totalCents: 2350, currency: "EUR" },
      }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Retomar pago seguro" }));
    await waitFor(() => {
      expect(navSpy).toHaveBeenCalledWith("https://checkout.stripe.com/c/pay/cs_test_resume_123");
    });

    cleanup();
    render(
      <RegistrationPaymentStep
        event={makeEventSummary()}
        initialDraft={makeDraftClient({ status: "REFUNDED", completedStage: 4 })}
      />,
    );
    expect(screen.getByText("Inscripción reembolsada")).toBeInTheDocument();
  });

  it("covers PaymentStep active PENDING_PAYMENT cancel offline, 401, 500, malformed, catch and 200", async () => {
    const fetchMock = vi.mocked(fetch);
    render(
      <RegistrationPaymentStep
        event={makeEventSummary()}
        initialDraft={makeDraftClient({
          status: "PENDING_PAYMENT",
          completedStage: 3,
          reservedUntilUtc: new Date(Date.now() + 10 * 60_000).toISOString(),
        })}
      />,
    );
    const cancelBtn = screen.getByRole("button", { name: "Cancelar intento" });
    setOnline(false);
    fireEvent.click(cancelBtn);
    expect(await screen.findByText("Sin conexión a internet")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cerrar aviso" }));
    setOnline(true);

    fetchMock.mockResolvedValueOnce(makeJsonRes(401, { code: "UNAUTHORIZED" }));
    fireEvent.click(cancelBtn);
    await waitFor(() => {
      expect(routerPushMock).toHaveBeenCalledWith(
        expect.stringContaining("motivo=sesion-expirada"),
      );
    });
    fetchMock.mockResolvedValueOnce(makeJsonRes(500, { code: "INTERNAL_ERROR" }));
    fireEvent.click(cancelBtn);
    expect(await screen.findByText("No hemos podido cancelar el intento")).toBeInTheDocument();
    fetchMock.mockResolvedValueOnce(makeJsonRes(200, { bad: true }));
    fireEvent.click(cancelBtn);
    expect(await screen.findByText("No hemos podido confirmar la cancelación")).toBeInTheDocument();
    fetchMock.mockRejectedValueOnce(new Error("net"));
    fireEvent.click(cancelBtn);
    expect(await screen.findByText("Sin conexión con el servidor")).toBeInTheDocument();
    fetchMock.mockResolvedValueOnce(
      makeJsonRes(200, makeRegResponse({ status: "CANCELLED", completedStage: 3 })),
    );
    fireEvent.click(cancelBtn);
    expect(await screen.findByText("Intento cancelado y plaza liberada")).toBeInTheDocument();
    expect(screen.getByText("Inscripción cancelada")).toBeInTheDocument();
  });

  it("covers PaymentStep refresh price offline, 401, 500, malformed, catch and 200", async () => {
    const fetchMock = vi.mocked(fetch);
    render(
      <RegistrationPaymentStep
        event={makeEventSummary()}
        initialDraft={makeDraftClient({
          completedStage: 3,
          priceChangedSinceDraft: true,
          pricing: { unitAmountCents: 0, feeCents: 0, totalCents: 0, currency: "EUR" },
        })}
      />,
    );
    const refreshBtn = screen.getByRole("button", {
      name: "Actualizar importe con tarifa vigente",
    });
    setOnline(false);
    fireEvent.click(refreshBtn);
    expect(await screen.findByText("Sin conexión a internet")).toBeInTheDocument();
    setOnline(true);
    fetchMock.mockResolvedValueOnce(makeJsonRes(401, { code: "UNAUTHORIZED" }));
    fireEvent.click(refreshBtn);
    await waitFor(() => {
      expect(routerPushMock).toHaveBeenCalledWith(
        expect.stringContaining("motivo=sesion-expirada"),
      );
    });
    fetchMock.mockResolvedValueOnce(makeJsonRes(500, { code: "INTERNAL_ERROR" }));
    fireEvent.click(refreshBtn);
    expect(await screen.findByText("No hemos podido actualizar la tarifa")).toBeInTheDocument();
    fetchMock.mockResolvedValueOnce(makeJsonRes(200, { bad: true }));
    fireEvent.click(refreshBtn);
    expect(
      await screen.findByText("No hemos podido verificar la nueva tarifa"),
    ).toBeInTheDocument();
    fetchMock.mockRejectedValueOnce(new Error("net"));
    fireEvent.click(refreshBtn);
    expect(await screen.findByText("Sin conexión con el servidor")).toBeInTheDocument();
    fetchMock.mockResolvedValueOnce(
      makeJsonRes(
        200,
        makeRegResponse({
          completedStage: 3,
          priceTierId: TIER_ID_2,
          priceChangedSinceDraft: false,
          pricing: { unitAmountCents: 0, feeCents: 0, totalCents: 0, currency: "EUR" },
        }),
      ),
    );
    fireEvent.click(refreshBtn);
    await waitFor(() => {
      expect(screen.getByText("Importe actualizado con la tarifa vigente")).toBeInTheDocument();
    });
  });

  it("covers PaymentStep free confirm offline, malformed, catch, PRICE_TIER_CHANGED and 410", async () => {
    const fetchMock = vi.mocked(fetch);
    render(
      <RegistrationPaymentStep
        event={makeEventSummary()}
        initialDraft={makeDraftClient({
          completedStage: 3,
          pricing: { unitAmountCents: 0, feeCents: 0, totalCents: 0, currency: "EUR" },
        })}
      />,
    );
    const freeBtn = screen.getByRole("button", { name: "Confirmar inscripción gratuita" });
    setOnline(false);
    fireEvent.click(freeBtn);
    expect(await screen.findByText("Sin conexión a internet")).toBeInTheDocument();
    setOnline(true);
    fetchMock.mockResolvedValueOnce(makeJsonRes(200, { bad: true }));
    fireEvent.click(freeBtn);
    expect(
      await screen.findByText("No hemos podido verificar la confirmación"),
    ).toBeInTheDocument();
    fetchMock.mockRejectedValueOnce(new Error("net"));
    fireEvent.click(freeBtn);
    expect(await screen.findByText("Sin conexión con el servidor")).toBeInTheDocument();
    fetchMock.mockResolvedValueOnce(makeJsonRes(409, { code: "PRICE_TIER_CHANGED" }));
    fireEvent.click(freeBtn);
    expect(
      (await screen.findAllByText("La tarifa vigente ha cambiado")).length,
    ).toBeGreaterThanOrEqual(1);
    fetchMock.mockResolvedValueOnce(makeJsonRes(410, { code: "REGISTRATION_DRAFT_EXPIRED" }));
    fireEvent.click(screen.getByRole("button", { name: "Actualizar importe con tarifa vigente" }));
    expect(await screen.findByText("Tu borrador ha caducado")).toBeInTheDocument();
  });

  it("covers PaymentStep PAYMENT_REQUIRED / FREE_MUST_CONFIRM_DIRECTLY reload and idempotency key rotation", async () => {
    const fetchMock = vi.mocked(fetch);
    render(
      <RegistrationPaymentStep
        event={makeEventSummary()}
        initialDraft={makeDraftClient({
          completedStage: 3,
          pricing: { unitAmountCents: 0, feeCents: 0, totalCents: 0, currency: "EUR" },
        })}
      />,
    );
    const callIdxBeforeFirst = fetchMock.mock.calls.length;
    fetchMock.mockResolvedValueOnce(makeJsonRes(409, { code: "REGISTRATION_PAYMENT_REQUIRED" }));
    fetchMock.mockResolvedValueOnce(
      makeJsonRes(200, makeRegResponse({ completedStage: 3, priceTierId: TIER_ID_2 })),
    );
    fireEvent.click(screen.getByRole("button", { name: "Confirmar inscripción gratuita" }));
    const paidBtn = await screen.findByRole("button", { name: "Continuar al pago seguro" });
    const firstKey = (
      fetchMock.mock.calls.at(callIdxBeforeFirst)?.[1]?.headers as Record<string, string>
    )?.["Idempotency-Key"];

    setOnline(false);
    fireEvent.click(paidBtn);
    setOnline(true);
    const callIdxBeforeSecond = fetchMock.mock.calls.length;
    fetchMock.mockResolvedValueOnce(makeJsonRes(401, { code: "UNAUTHORIZED" }));
    fireEvent.click(paidBtn);
    await waitFor(() => {
      expect(routerPushMock).toHaveBeenCalledWith(
        expect.stringContaining("motivo=sesion-expirada"),
      );
    });
    fetchMock.mockRejectedValueOnce(new Error("net"));
    fireEvent.click(paidBtn);
    expect(await screen.findByText("Sin conexión con el servidor")).toBeInTheDocument();
    const secondKey = (
      fetchMock.mock.calls.at(callIdxBeforeSecond)?.[1]?.headers as Record<string, string>
    )?.["Idempotency-Key"];
    expect(secondKey).toBeTruthy();
    expect(secondKey).not.toBe(firstKey);

    fetchMock.mockResolvedValueOnce(
      makeJsonRes(409, { code: "REGISTRATION_FREE_MUST_CONFIRM_DIRECTLY" }),
    );
    fetchMock.mockResolvedValueOnce(
      makeJsonRes(
        200,
        makeRegResponse({
          completedStage: 3,
          pricing: { unitAmountCents: 0, feeCents: 0, totalCents: 0, currency: "EUR" },
        }),
      ),
    );
    fireEvent.click(paidBtn);
    const restoredFreeBtn = await screen.findByRole("button", {
      name: "Confirmar inscripción gratuita",
    });

    fetchMock.mockResolvedValueOnce(makeJsonRes(401, { code: "UNAUTHORIZED" }));
    fireEvent.click(restoredFreeBtn);
    await waitFor(() => {
      expect(routerPushMock).toHaveBeenCalledWith(
        expect.stringContaining("motivo=sesion-expirada"),
      );
    });
    fetchMock.mockResolvedValueOnce(makeJsonRes(410, { code: "REGISTRATION_DRAFT_EXPIRED" }));
    fireEvent.click(restoredFreeBtn);
    expect(await screen.findByText("Tu borrador ha caducado")).toBeInTheDocument();
  });

  it("covers PaymentStep paid checkout 409 PRICE_TIER_CHANGED and 410 REGISTRATION_DRAFT_EXPIRED", async () => {
    const fetchMock = vi.mocked(fetch);
    render(
      <RegistrationPaymentStep
        event={makeEventSummary()}
        initialDraft={makeDraftClient({ completedStage: 3 })}
        checkoutCancelled
      />,
    );
    fetchMock.mockResolvedValueOnce(makeJsonRes(409, { code: "PRICE_TIER_CHANGED" }));
    fireEvent.click(screen.getByRole("button", { name: "Continuar al pago seguro" }));
    expect(
      (await screen.findAllByText("La tarifa vigente ha cambiado")).length,
    ).toBeGreaterThanOrEqual(1);

    cleanup();
    render(
      <RegistrationPaymentStep
        event={makeEventSummary()}
        initialDraft={makeDraftClient({ completedStage: 3 })}
      />,
    );
    fetchMock.mockResolvedValueOnce(makeJsonRes(410, { code: "REGISTRATION_DRAFT_EXPIRED" }));
    fireEvent.click(screen.getByRole("button", { name: "Continuar al pago seguro" }));
    expect(await screen.findByText("Tu borrador ha caducado")).toBeInTheDocument();
  });

  it("covers PaymentStep cancel 409 variants (failed GET, 401, PENDING_PAYMENT, CANCELLED, CONFIRMED)", async () => {
    const fetchMock = vi.mocked(fetch);

    render(
      <RegistrationPaymentStep
        event={makeEventSummary()}
        initialDraft={makeDraftClient({
          status: "PENDING_PAYMENT",
          completedStage: 3,
          reservedUntilUtc: "2020-01-01T00:00:00Z",
        })}
        checkoutCancelled
      />,
    );
    expect(
      screen.getAllByText(/reserva temporal de 15 minutos ha caducado/).length,
    ).toBeGreaterThanOrEqual(1);

    const expiredCancelBtn = screen.getByRole("button", {
      name: "Cancelar intento y empezar de nuevo",
    });
    fetchMock.mockResolvedValueOnce(makeJsonRes(409, { code: "CONFLICT" }));
    fetchMock.mockResolvedValueOnce(makeJsonRes(500, { code: "INTERNAL_ERROR" }));
    fireEvent.click(expiredCancelBtn);
    expect(
      await screen.findByText(/No hemos podido verificar el estado actual de la inscripción/),
    ).toBeInTheDocument();

    fetchMock.mockResolvedValueOnce(makeJsonRes(409, { code: "CONFLICT" }));
    fetchMock.mockResolvedValueOnce(makeJsonRes(401, { code: "UNAUTHORIZED" }));
    fireEvent.click(expiredCancelBtn);
    await waitFor(() => {
      expect(routerPushMock).toHaveBeenCalledWith(
        expect.stringContaining("motivo=sesion-expirada"),
      );
    });

    fetchMock.mockResolvedValueOnce(makeJsonRes(409, { code: "CONFLICT" }));
    fetchMock.mockResolvedValueOnce(
      makeJsonRes(
        200,
        makeRegResponse({
          status: "PENDING_PAYMENT",
          completedStage: 3,
          reservedUntilUtc: "2020-01-01T00:00:00Z",
        }),
      ),
    );
    fireEvent.click(expiredCancelBtn);
    await waitFor(() => {
      expect(screen.getByText("No hemos podido confirmar la cancelación")).toBeInTheDocument();
    });

    fetchMock.mockResolvedValueOnce(makeJsonRes(409, { code: "CONFLICT" }));
    fetchMock.mockResolvedValueOnce(makeJsonRes(200, makeRegResponse({ status: "CANCELLED" })));
    fireEvent.click(expiredCancelBtn);
    expect(await screen.findByText("Intento cancelado")).toBeInTheDocument();

    cleanup();
    render(
      <RegistrationPaymentStep
        event={makeEventSummary()}
        initialDraft={makeDraftClient({
          status: "PENDING_PAYMENT",
          completedStage: 3,
          reservedUntilUtc: "2020-01-01T00:00:00Z",
        })}
      />,
    );
    fetchMock.mockResolvedValueOnce(makeJsonRes(409, { code: "CONFLICT" }));
    fetchMock.mockResolvedValueOnce(
      makeJsonRes(
        200,
        makeRegResponse({
          status: "CONFIRMED",
          completedStage: 4,
          confirmedAtUtc: "2026-12-30T08:00:00Z",
        }),
      ),
    );
    fireEvent.click(screen.getByRole("button", { name: "Cancelar intento y empezar de nuevo" }));
    expect(await screen.findByText("Tu inscripción ya está confirmada")).toBeInTheDocument();

    expect(isSafeStripeCheckoutUrl("https://checkout.stripe.com/ok")).toBe(true);
    expect(extractRegistrationClientDataFromPayload({ id: DRAFT_ID })).toBeNull();
    expect(parseRegistrationApiError(429, {}, null, "E").description).toContain("unos segundos");
    await act(async () => {
      await Promise.resolve();
    });
  });
});
