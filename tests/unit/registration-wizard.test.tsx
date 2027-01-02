import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildInitialParticipantValues,
  buildRetoPublicHref,
  buildWizardLoginHref,
  buildWizardStepHref,
  buildWizardSteps,
  composeInitialEmergencyContact,
  extractRegistrationClientDataFromPayload,
  formatMadridTimestamp,
  formatModalityDistance,
  formatModalityLevel,
  formatModalityTimeLimit,
  formatPriceLabel,
  formatRemainingCountdown,
  generateIdempotencyKey,
  isModalitySelectable,
  isSafeStripeCheckoutUrl,
  isStrictUuid,
  parseCheckoutSessionResponse,
  parseRegistrationApiError,
  parseRetryAfterSeconds,
  RegistrationForbiddenView,
  RegistrationLoadErrorView,
  RegistrationModalityStep,
  RegistrationParticipantStep,
  RegistrationPaymentStep,
  RegistrationReviewStep,
  resolveActiveTierLabel,
  resolveWizardCapacityState,
  toWizardEventSummary,
  toWizardRegistrationClientData,
  validateParticipantFormClient,
  type WizardEventSummary,
  type WizardRegistrationClientData,
} from "@/components/registration";
import { AthleteDomainError } from "@/modules/athlete";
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
import ModalidadPage, {
  dynamic as modalidadDynamic,
} from "@/app/inscripciones/[eventId]/modalidad/page";
import DatosPage, { dynamic as datosDynamic } from "@/app/inscripciones/[eventId]/datos/page";
import RevisionPage, {
  dynamic as revisionDynamic,
} from "@/app/inscripciones/[eventId]/revision/page";
import PagoPage, { dynamic as pagoDynamic } from "@/app/inscripciones/[eventId]/pago/page";
import ModalidadLoading from "@/app/inscripciones/[eventId]/modalidad/loading";
import DatosLoading from "@/app/inscripciones/[eventId]/datos/loading";
import RevisionLoading from "@/app/inscripciones/[eventId]/revision/loading";
import PagoLoading from "@/app/inscripciones/[eventId]/pago/loading";
import ModalidadError from "@/app/inscripciones/[eventId]/modalidad/error";
import DatosError from "@/app/inscripciones/[eventId]/datos/error";
import RevisionError from "@/app/inscripciones/[eventId]/revision/error";
import PagoError from "@/app/inscripciones/[eventId]/pago/error";

const EVENT_ID = "40000000-0000-4000-8000-000000000001";
const OTHER_EVENT_ID = "40000000-0000-4000-8000-000000000009";
const MOD_ID_1 = "50000000-0000-4000-8000-000000000001";
const MOD_ID_2 = "50000000-0000-4000-8000-000000000002";
const MOD_ID_SOLD_OUT = "50000000-0000-4000-8000-000000000003";
const TIER_ID_1 = "60000000-0000-4000-8000-000000000001";
const TIER_ID_2 = "60000000-0000-4000-8000-000000000002";
const DRAFT_ID = "70000000-0000-4000-8000-000000000001";
const PAYMENT_ID = "80000000-0000-4000-8000-000000000001";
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
    regulationSummary: "Material obligatorio básico y respeto al entorno.",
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
      {
        id: MOD_ID_2,
        name: "Popular Gratuita 5K",
        distanceMeters: 5000,
        elevationGainMeters: 20,
        level: "INICIACION",
        timeLimitMinutes: 45,
        capacityLimit: 100,
        reservedCount: 99,
        remainingSpots: 1,
        availabilityState: "LAST_SPOT",
        activePriceTier: {
          id: TIER_ID_2,
          label: "Gratuita",
          amountCents: 0,
          managementFeeCents: 0,
          totalCents: 0,
          currency: "EUR",
          validFromUtc: "2026-11-01T00:00:00Z",
          validUntilUtc: "2027-04-15T21:59:59Z",
          maxQuantity: 100,
          isCurrentlyActive: true,
        },
        priceTiers: [
          {
            id: TIER_ID_2,
            label: "Gratuita",
            amountCents: 0,
            managementFeeCents: 0,
            totalCents: 0,
            currency: "EUR",
            validFromUtc: "2026-11-01T00:00:00Z",
            validUntilUtc: "2027-04-15T21:59:59Z",
            maxQuantity: 100,
            isCurrentlyActive: true,
          },
        ],
      },
      {
        id: MOD_ID_SOLD_OUT,
        name: "Ultra Agotada 42K",
        distanceMeters: 42000,
        elevationGainMeters: 2100,
        level: "AVANZADO",
        timeLimitMinutes: 450,
        capacityLimit: 50,
        reservedCount: 50,
        remainingSpots: 0,
        availabilityState: "SOLD_OUT",
        activePriceTier: null,
        priceTiers: [
          {
            id: "60000000-0000-4000-8000-000000000003",
            label: "Agotada",
            amountCents: 4000,
            managementFeeCents: 200,
            totalCents: 4200,
            currency: "EUR",
            validFromUtc: "2026-01-01T00:00:00Z",
            validUntilUtc: "2026-06-01T00:00:00Z",
            maxQuantity: 50,
            isCurrentlyActive: false,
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
  return {
    ...toWizardEventSummary(makePublicDetail()),
    ...overrides,
  };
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
    pricing: {
      unitAmountCents: 2200,
      feeCents: 150,
      totalCents: 2350,
      currency: "EUR",
    },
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
  return {
    ...toWizardRegistrationClientData(makeRegResponse()),
    ...overrides,
  };
}

function makeJsonRes(status: number, body: unknown, headers?: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...(headers ?? {}) },
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("fetch", vi.fn());
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("registration-client pure helpers and security guards", () => {
  it("validates UUIDs, Idempotency-Keys, Stripe Checkout URLs and checkout payloads strictly", () => {
    expect(isStrictUuid(EVENT_ID)).toBe(true);
    expect(isStrictUuid("not-a-uuid")).toBe(false);
    expect(isStrictUuid(null)).toBe(false);

    const idemKey = generateIdempotencyKey();
    expect(idemKey.length).toBeGreaterThanOrEqual(8);
    expect(idemKey.length).toBeLessThanOrEqual(160);
    expect(idemKey).not.toMatch(/[\s@]/);

    expect(isSafeStripeCheckoutUrl("https://checkout.stripe.com/c/pay/cs_test_123")).toBe(true);
    expect(isSafeStripeCheckoutUrl(`${"http:"}//checkout.stripe.com/c/pay/cs_test_123`)).toBe(
      false,
    );
    expect(isSafeStripeCheckoutUrl("https://evil.invalid/c/pay/cs_test_123")).toBe(false);
    expect(isSafeStripeCheckoutUrl("https://checkout.stripe.com:8443/c/pay/cs_test_123")).toBe(
      false,
    );
    const urlWithUserInfo = new URL("https://checkout.stripe.com/c/pay/cs_test_123");
    urlWithUserInfo.username = "synthetic-user";
    urlWithUserInfo.password = "synthetic-value";
    expect(isSafeStripeCheckoutUrl(urlWithUserInfo.toString())).toBe(false);
    expect(isSafeStripeCheckoutUrl("https://checkout.stripe.com/" + "a".repeat(2040))).toBe(false);
    expect(isSafeStripeCheckoutUrl("not-a-url")).toBe(false);
    expect(isSafeStripeCheckoutUrl(null)).toBe(false);

    expect(
      parseCheckoutSessionResponse({
        registrationId: DRAFT_ID,
        paymentId: PAYMENT_ID,
        status: "PENDING_PAYMENT",
        mode: "test",
        checkoutUrl: "https://checkout.stripe.com/c/pay/cs_test_ok",
        reservedUntilUtc: "2026-12-29T12:15:00Z",
        pricing: { unitAmountCents: 2200, feeCents: 150, totalCents: 2350, currency: "EUR" },
      }),
    ).not.toBeNull();
    expect(
      parseCheckoutSessionResponse({
        registrationId: DRAFT_ID,
        paymentId: PAYMENT_ID,
        status: "PENDING_PAYMENT",
        mode: "live",
        checkoutUrl: "https://checkout.stripe.com/c/pay/cs_live",
        reservedUntilUtc: "2026-12-29T12:15:00Z",
        pricing: { unitAmountCents: 2200, feeCents: 150, totalCents: 2350, currency: "EUR" },
      }),
    ).toBeNull();
    expect(
      parseCheckoutSessionResponse({
        registrationId: DRAFT_ID,
        paymentId: PAYMENT_ID,
        status: "PENDING_PAYMENT",
        mode: "test",
        checkoutUrl: "https://checkout.stripe.com/c/pay/cs_test_bad",
        reservedUntilUtc: "2026-12-29T12:15:00Z",
        pricing: { unitAmountCents: 2200, feeCents: 150, totalCents: 9999, currency: "EUR" },
      }),
    ).toBeNull();
    expect(parseCheckoutSessionResponse(null)).toBeNull();
  });

  it("formats dates, prices, modalities, countdowns, stepper items and omits userId from client projection", () => {
    expect(buildRetoPublicHref("trail-test")).toBe("/retos/trail-test");
    expect(buildWizardStepHref(EVENT_ID, "datos", DRAFT_ID)).toBe(
      `/inscripciones/${EVENT_ID}/datos?draftId=${DRAFT_ID}`,
    );
    expect(buildWizardLoginHref(`/inscripciones/${EVENT_ID}/modalidad`, "sesion-expirada")).toBe(
      `/entrar?returnTo=${encodeURIComponent(`/inscripciones/${EVENT_ID}/modalidad`)}&motivo=sesion-expirada`,
    );
    expect(buildWizardLoginHref("https://evil.invalid")).toBe("/entrar?returnTo=%2Fexplorar");

    const steps = buildWizardSteps({
      eventId: EVENT_ID,
      currentStep: "revision",
      completedStage: 2,
      draftId: DRAFT_ID,
      canNavigateBack: true,
    });
    expect(steps[0]?.status).toBe("completed");
    expect(steps[0]?.href).toContain("/modalidad?draftId=");
    expect(steps[2]?.status).toBe("current");
    expect(steps[3]?.status).toBe("upcoming");

    expect(formatMadridTimestamp("2027-04-18T07:30:00Z")).toContain("(Europe/Madrid)");
    expect(formatMadridTimestamp("bad-date")).toContain("No disponible");
    expect(formatMadridTimestamp(null)).toContain("No disponible");
    expect(formatPriceLabel(0)).toBe("Gratuita (0,00 EUR)");
    expect(formatPriceLabel(2350)).toBe("23,50 EUR");
    expect(formatModalityDistance(14000)).toBe("14 km");
    expect(formatModalityLevel("INICIACION")).toBe("Iniciación");
    expect(formatModalityLevel("MEDIO")).toBe("Medio");
    expect(formatModalityLevel("AVANZADO")).toBe("Avanzado");
    expect(formatModalityTimeLimit(45)).toBe("45 min");
    expect(formatModalityTimeLimit(120)).toBe("2 h");
    expect(formatModalityTimeLimit(150)).toBe("2 h 30 min");

    const summary = makeEventSummary();
    expect(resolveWizardCapacityState(summary.modalities[0]!)).toBe("available");
    expect(resolveWizardCapacityState(summary.modalities[1]!)).toBe("last_spot");
    expect(resolveWizardCapacityState(summary.modalities[2]!)).toBe("sold_out");
    expect(resolveActiveTierLabel(null)).toBe("Sin tramo de tarifa activo");
    expect(isModalitySelectable(true, summary.modalities[0]!)).toBe(true);
    expect(isModalitySelectable(true, summary.modalities[2]!)).toBe(false);

    const projected = toWizardRegistrationClientData(makeRegResponse());
    expect(projected).not.toHaveProperty("userId");

    expect(formatRemainingCountdown(null, 1000).expired).toBe(true);
    expect(
      formatRemainingCountdown("2026-12-29T12:00:00Z", Date.parse("2026-12-29T12:05:00Z")).expired,
    ).toBe(true);
    expect(
      formatRemainingCountdown("2026-12-29T12:15:00Z", Date.parse("2026-12-29T12:10:30Z")),
    ).toMatchObject({
      expired: false,
      label: "04:30",
    });

    expect(parseRetryAfterSeconds("42")).toBe(42);
    expect(parseRetryAfterSeconds("abc")).toBeUndefined();
    expect(parseRetryAfterSeconds(null)).toBeUndefined();

    expect(extractRegistrationClientDataFromPayload(null)).toBeNull();
    expect(
      extractRegistrationClientDataFromPayload({
        ...makeRegResponse(),
        status: "UNKNOWN",
      }),
    ).toBeNull();
    expect(
      extractRegistrationClientDataFromPayload({
        ...makeRegResponse(),
        pricing: { unitAmountCents: 100, feeCents: 50, totalCents: 999, currency: "EUR" },
      }),
    ).toBeNull();
  });

  it("enforces email empty prefill, emergencyContact composition and >120 block when alsoSaveToProfile=true", () => {
    const profile = {
      fullName: "Elena Prueba",
      birthDate: "1990-04-10",
      phone: "600000111",
      emergencyContactName: "Carlos Contacto",
      emergencyContactPhone: "600000222",
    };
    expect(composeInitialEmergencyContact(null, profile)).toBe("Carlos Contacto — 600000222");
    expect(composeInitialEmergencyContact(null, null)).toBe("");

    const initial = buildInitialParticipantValues(null, profile);
    expect(initial.fullName).toBe("Elena Prueba");
    expect(initial.email).toBe("");
    expect(initial.emergencyContact).toBe("Carlos Contacto — 600000222");
    expect(initial.alsoSaveToProfile).toBe(false);

    const saved = buildInitialParticipantValues(
      {
        fullName: "Elena Guardada",
        email: "elena@oak-demo.invalid",
        birthDate: "1990-04-10",
        phone: "600000111",
        emergencyContact: "Contacto Directo 600000999",
        clubOrTeam: "Club Sierra",
      },
      profile,
    );
    expect(saved.email).toBe("elena@oak-demo.invalid");
    expect(saved.emergencyContact).toBe("Contacto Directo 600000999");

    const now = new Date("2026-12-29T12:00:00Z");
    const longEmergency = "A".repeat(125);
    expect(
      validateParticipantFormClient(
        {
          fullName: "Elena Prueba",
          email: "elena@oak-demo.invalid",
          birthDate: "1990-04-10",
          phone: "600000111",
          emergencyContact: longEmergency,
          clubOrTeam: "",
          alsoSaveToProfile: false,
        },
        now,
      ).emergencyContact,
    ).toBeUndefined();

    expect(
      validateParticipantFormClient(
        {
          fullName: "Elena Prueba",
          email: "elena@oak-demo.invalid",
          birthDate: "1990-04-10",
          phone: "600000111",
          emergencyContact: longEmergency,
          clubOrTeam: "",
          alsoSaveToProfile: true,
        },
        now,
      ).emergencyContact,
    ).toContain("120 caracteres");

    const invalid = validateParticipantFormClient(
      {
        fullName: "A",
        email: "sin-arroba",
        birthDate: "2015-01-01",
        phone: "123",
        emergencyContact: "abc",
        clubOrTeam: "<script>",
        alsoSaveToProfile: false,
      },
      now,
    );
    expect(invalid.fullName).toBeDefined();
    expect(invalid.email).toBeDefined();
    expect(invalid.birthDate).toContain("menores de 18");
    expect(invalid.phone).toBeDefined();
    expect(invalid.emergencyContact).toBeDefined();
    expect(invalid.clubOrTeam).toBeDefined();

    expect(
      validateParticipantFormClient(
        {
          fullName: "Elena Prueba",
          email: "elena@oak-demo.invalid",
          birthDate: "2030-01-01",
          phone: "",
          emergencyContact: "Carlos 600000222",
          clubOrTeam: "",
          alsoSaveToProfile: false,
        },
        now,
      ).birthDate,
    ).toContain("futura");
    expect(
      validateParticipantFormClient(
        {
          fullName: "Elena Prueba",
          email: "elena@oak-demo.invalid",
          birthDate: "2026-02-31",
          phone: "",
          emergencyContact: "Carlos 600000222",
          clubOrTeam: "",
          alsoSaveToProfile: false,
        },
        now,
      ).birthDate,
    ).toContain("válida");
  });

  it("maps registration API error codes without leaking non-UUID correlation IDs", () => {
    expect(parseRegistrationApiError(401, {}, null, "Err").requiresLogin).toBe(true);
    expect(
      parseRegistrationApiError(410, { code: "REGISTRATION_DRAFT_EXPIRED" }, null, "Err")
        .isDraftExpired,
    ).toBe(true);
    expect(
      parseRegistrationApiError(409, { code: "PRICE_TIER_CHANGED" }, null, "Err").isPriceChanged,
    ).toBe(true);
    expect(
      parseRegistrationApiError(422, { code: "REGISTRATION_STAGE_INCOMPLETE" }, null, "Err")
        .isStageIncomplete,
    ).toBe(true);
    expect(
      parseRegistrationApiError(429, { code: "TOO_MANY_REQUESTS" }, "12", "Err").description,
    ).toContain("12 segundos");
    expect(
      parseRegistrationApiError(503, { code: "CHECKOUT_PROVIDER_UNAVAILABLE" }, null, "Err").title,
    ).toContain("Pasarela de pago");
    expect(
      parseRegistrationApiError(422, { code: "POLICY_LOCKED_BY_D1_09" }, null, "Err").title,
    ).toContain("D1-09");
    expect(parseRegistrationApiError(403, { code: "FORBIDDEN" }, null, "Err").status).toBe(403);
    expect(
      parseRegistrationApiError(
        409,
        { code: "CAPACITY_EXHAUSTED", userMessageEs: "Sin plazas" },
        null,
        "Err",
      ).description,
    ).toBe("Sin plazas");
    const err500Uuid = parseRegistrationApiError(
      500,
      { code: "INTERNAL_ERROR", correlationId: EVENT_ID },
      null,
      "Fallo",
    );
    expect(err500Uuid.description).toContain(EVENT_ID);
    const err500Bad = parseRegistrationApiError(
      500,
      { code: "INTERNAL_ERROR", correlationId: "bad-id" },
      null,
      "Fallo",
    );
    expect(err500Bad.description).not.toContain("bad-id");
  });
});

describe("resolveWizardSsrContext & App Router pages", () => {
  it("redirects ANONYMOUS, blocks ADMIN, rejects invalid/DRAFT/cross-event and prevents stage skips", async () => {
    expect(modalidadDynamic).toBe("force-dynamic");
    expect(datosDynamic).toBe("force-dynamic");
    expect(revisionDynamic).toBe("force-dynamic");
    expect(pagoDynamic).toBe("force-dynamic");

    resolveActorMock.mockResolvedValueOnce(createAnonymousActorContext());
    await expect(ModalidadPage({ params: Promise.resolve({ eventId: EVENT_ID }) })).rejects.toThrow(
      `NEXT_REDIRECT:/entrar?returnTo=${encodeURIComponent(`/inscripciones/${EVENT_ID}/modalidad`)}`,
    );

    resolveActorMock.mockResolvedValueOnce(ADMIN_ACTOR);
    const adminView = await ModalidadPage({ params: Promise.resolve({ eventId: EVENT_ID }) });
    render(adminView);
    expect(screen.getByText("Acceso restringido")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    cleanup();

    resolveActorMock.mockResolvedValueOnce(ATHLETE_ACTOR);
    await expect(
      ModalidadPage({ params: Promise.resolve({ eventId: "bad-uuid" }) }),
    ).rejects.toThrow("NEXT_NOT_FOUND");

    resolveActorMock.mockResolvedValueOnce(ATHLETE_ACTOR);
    getPublicEventDetailByIdMock.mockRejectedValueOnce(
      new CatalogDomainError({
        code: "NOT_FOUND",
        httpStatus: 404,
        messageKey: "oak.errors.resource.notFound",
        userMessageEs: "No encontrado",
      }),
    );
    await expect(ModalidadPage({ params: Promise.resolve({ eventId: EVENT_ID }) })).rejects.toThrow(
      "NEXT_NOT_FOUND",
    );

    // Cross-event draftId -> 404
    resolveActorMock.mockResolvedValueOnce(ATHLETE_ACTOR);
    getPublicEventDetailByIdMock.mockResolvedValueOnce(makePublicDetail());
    getRegistrationDetailMock.mockResolvedValueOnce(makeRegResponse({ eventId: OTHER_EVENT_ID }));
    const crossEventRes = await resolveWizardSsrContext({
      eventId: EVENT_ID,
      rawDraftId: DRAFT_ID,
      currentStep: "datos",
    });
    expect(crossEventRes).toEqual({ status: "not_found" });

    // Other user's draftId -> 403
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
    const forbiddenDraftView = await DatosPage({
      params: Promise.resolve({ eventId: EVENT_ID }),
      searchParams: Promise.resolve({ draftId: DRAFT_ID }),
    });
    render(forbiddenDraftView);
    expect(screen.getByText(/No tienes permisos/)).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    cleanup();

    // Expired draftId on datos -> redirect to modalidad
    resolveActorMock.mockResolvedValueOnce(ATHLETE_ACTOR);
    getPublicEventDetailByIdMock.mockResolvedValueOnce(makePublicDetail());
    getRegistrationDetailMock.mockRejectedValueOnce(
      new RegistrationDomainError({
        code: "REGISTRATION_DRAFT_EXPIRED",
        httpStatus: 410,
        messageKey: "oak.errors.registration.draftExpired",
        userMessageEs: "Caducado",
      }),
    );
    await expect(
      DatosPage({
        params: Promise.resolve({ eventId: EVENT_ID }),
        searchParams: Promise.resolve({ draftId: DRAFT_ID }),
      }),
    ).rejects.toThrow(`NEXT_REDIRECT:/inscripciones/${EVENT_ID}/modalidad`);

    // Stage skips: no draft -> modalidad; stage 1 -> datos; stage 2 -> revision; CONFIRMED -> pago
    resolveActorMock.mockResolvedValueOnce(ATHLETE_ACTOR);
    getPublicEventDetailByIdMock.mockResolvedValueOnce(makePublicDetail());
    await expect(DatosPage({ params: Promise.resolve({ eventId: EVENT_ID }) })).rejects.toThrow(
      `NEXT_REDIRECT:/inscripciones/${EVENT_ID}/modalidad`,
    );

    resolveActorMock.mockResolvedValueOnce(ATHLETE_ACTOR);
    getPublicEventDetailByIdMock.mockResolvedValueOnce(makePublicDetail());
    getRegistrationDetailMock.mockResolvedValueOnce(makeRegResponse({ completedStage: 1 }));
    await expect(
      RevisionPage({
        params: Promise.resolve({ eventId: EVENT_ID }),
        searchParams: Promise.resolve({ draftId: DRAFT_ID }),
      }),
    ).rejects.toThrow(`NEXT_REDIRECT:/inscripciones/${EVENT_ID}/datos?draftId=${DRAFT_ID}`);

    resolveActorMock.mockResolvedValueOnce(ATHLETE_ACTOR);
    getPublicEventDetailByIdMock.mockResolvedValueOnce(makePublicDetail());
    getRegistrationDetailMock.mockResolvedValueOnce(makeRegResponse({ completedStage: 2 }));
    await expect(
      PagoPage({
        params: Promise.resolve({ eventId: EVENT_ID }),
        searchParams: Promise.resolve({ draftId: DRAFT_ID }),
      }),
    ).rejects.toThrow(`NEXT_REDIRECT:/inscripciones/${EVENT_ID}/revision?draftId=${DRAFT_ID}`);

    resolveActorMock.mockResolvedValueOnce(ATHLETE_ACTOR);
    getPublicEventDetailByIdMock.mockResolvedValueOnce(makePublicDetail());
    getRegistrationDetailMock.mockResolvedValueOnce(
      makeRegResponse({ status: "CONFIRMED", completedStage: 4 }),
    );
    await expect(
      RevisionPage({
        params: Promise.resolve({ eventId: EVENT_ID }),
        searchParams: Promise.resolve({ draftId: DRAFT_ID }),
      }),
    ).rejects.toThrow(`NEXT_REDIRECT:/inscripciones/${EVENT_ID}/pago?draftId=${DRAFT_ID}`);

    // PROFILE_NOT_FOUND on datos degrades cleanly to empty prefill
    resolveActorMock.mockResolvedValueOnce(ATHLETE_ACTOR);
    getPublicEventDetailByIdMock.mockResolvedValueOnce(makePublicDetail());
    getRegistrationDetailMock.mockResolvedValueOnce(makeRegResponse({ completedStage: 1 }));
    getMyProfileMock.mockRejectedValueOnce(
      new AthleteDomainError({
        code: "PROFILE_NOT_FOUND",
        httpStatus: 404,
        messageKey: "oak.errors.athlete.profileNotFound",
        userMessageEs: "Sin perfil",
      }),
    );
    const datosReady = await DatosPage({
      params: Promise.resolve({ eventId: EVENT_ID }),
      searchParams: Promise.resolve({ draftId: DRAFT_ID }),
    });
    render(datosReady);
    expect(
      screen.getByRole("heading", { level: 1, name: "Datos del participante" }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText(/Correo electrónico/)).toHaveValue("");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    cleanup();

    // Error state renders zero role="alert"
    resolveActorMock.mockResolvedValueOnce(ATHLETE_ACTOR);
    getPublicEventDetailByIdMock.mockRejectedValueOnce(new Error("boom"));
    const errorView = await ModalidadPage({ params: Promise.resolve({ eventId: EVENT_ID }) });
    render(errorView);
    expect(screen.getByText("No hemos podido cargar tu inscripción")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    cleanup();

    // Loading & error boundary files render cleanly with zero role="alert"
    const resetSpy = vi.fn();
    for (const [Loading, ErrorBoundary] of [
      [ModalidadLoading, ModalidadError],
      [DatosLoading, DatosError],
      [RevisionLoading, RevisionError],
      [PagoLoading, PagoError],
    ] as const) {
      render(<Loading />);
      expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
      cleanup();
      render(<ErrorBoundary error={new Error("test")} reset={resetSpy} />);
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
      cleanup();
    }
    render(<RegistrationForbiddenView kind="admin" />);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    cleanup();
    render(<RegistrationLoadErrorView retryHref="/explorar" />);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});

describe("RegistrationModalityStep (Paso 1)", () => {
  it("submits POST /drafts, PATCH /modality on change, handles 409/410/401 and links save-and-exit to /retos/[slug]", async () => {
    const fetchMock = vi.mocked(fetch);
    const user = userEvent.setup();

    render(<RegistrationModalityStep event={makeEventSummary()} initialDraft={null} />);
    expect(screen.getByRole("link", { name: "Guardar borrador y salir" })).toHaveAttribute(
      "href",
      "/retos/trail-puentes-viejas-lozoya",
    );
    expect(screen.getByText(/Popular Gratuita 5K — Gratuita \(0,00 EUR\)/)).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();

    fetchMock.mockResolvedValueOnce(makeJsonRes(200, makeRegResponse()));
    await user.click(screen.getByRole("button", { name: "Continuar a datos" }));
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/v1/registrations/drafts",
        expect.objectContaining({ method: "POST" }),
      );
      expect(routerPushMock).toHaveBeenCalledWith(
        `/inscripciones/${EVENT_ID}/datos?draftId=${DRAFT_ID}`,
      );
    });

    cleanup();
    vi.clearAllMocks();
    render(
      <RegistrationModalityStep event={makeEventSummary()} initialDraft={makeDraftClient()} />,
    );
    expect(screen.getByText("Borrador guardado durante 7 días")).toBeInTheDocument();
    await user.click(screen.getByRole("radio", { name: /Popular Gratuita 5K/ }));
    fetchMock.mockResolvedValueOnce(
      makeJsonRes(
        200,
        makeRegResponse({
          eventModalityId: MOD_ID_2,
          modalityName: "Popular Gratuita 5K",
          priceTierId: TIER_ID_2,
          pricing: { unitAmountCents: 0, feeCents: 0, totalCents: 0, currency: "EUR" },
        }),
      ),
    );
    await user.click(screen.getByRole("button", { name: "Continuar a datos" }));
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        `/api/v1/registrations/${DRAFT_ID}/modality`,
        expect.objectContaining({ method: "PATCH" }),
      );
    });

    // 410 expired draft clears draft & shows polite warning
    cleanup();
    vi.clearAllMocks();
    render(
      <RegistrationModalityStep
        event={makeEventSummary()}
        initialDraft={makeDraftClient({ priceChangedSinceDraft: true })}
      />,
    );
    fetchMock.mockResolvedValueOnce(
      makeJsonRes(410, { code: "REGISTRATION_DRAFT_EXPIRED", userMessageEs: "Borrador caducado" }),
    );
    await user.click(screen.getByRole("button", { name: "Continuar a datos" }));
    expect(await screen.findByText("Tu borrador ha caducado")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();

    // 401 session expired redirects
    fetchMock.mockResolvedValueOnce(makeJsonRes(401, { code: "UNAUTHORIZED" }));
    await user.click(screen.getByRole("button", { name: "Continuar a datos" }));
    await waitFor(() => {
      expect(routerPushMock).toHaveBeenCalledWith(
        expect.stringContaining("motivo=sesion-expirada"),
      );
    });
  });

  it("blocks submit without selectable modality and handles closed event gracefully", async () => {
    const user = userEvent.setup();
    render(
      <RegistrationModalityStep
        event={makeEventSummary({
          modalities: [makeEventSummary().modalities[2]!],
        })}
        initialDraft={null}
        draftExpiredNotice
      />,
    );
    expect(screen.getByText("Tu borrador anterior ha caducado")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Continuar a datos" }));
    const summary = document.querySelector("main [role='region'][tabindex='-1']");
    expect(summary).toHaveFocus();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});

describe("RegistrationParticipantStep (Paso 2)", () => {
  it("keeps email empty initially, omits municipality/DNI inputs, blocks >120 chars when alsoSaveToProfile=true and submits PUT", async () => {
    const fetchMock = vi.mocked(fetch);
    const user = userEvent.setup();

    render(
      <RegistrationParticipantStep
        event={makeEventSummary()}
        initialDraft={makeDraftClient()}
        profilePrefill={{
          fullName: "Elena Prueba",
          birthDate: "1990-05-12",
          phone: "600000111",
          emergencyContactName: "Carlos Contacto",
          emergencyContactPhone: "600000222",
        }}
      />,
    );

    expect(screen.getByLabelText(/Correo electrónico/)).toHaveValue("");
    expect(screen.queryByLabelText(/Municipio/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/DNI|NIE|Pasaporte/i)).not.toBeInTheDocument();
    expect(screen.getByRole("checkbox")).not.toBeChecked();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();

    // Block >120 chars when alsoSaveToProfile === true
    fireEvent.change(screen.getByLabelText(/Correo electrónico/), {
      target: { value: "elena@oak-demo.invalid" },
    });
    fireEvent.change(screen.getByLabelText(/Contacto de emergencia/), {
      target: { value: "C".repeat(125) },
    });
    await user.click(screen.getByRole("checkbox"));
    await user.click(screen.getByRole("button", { name: "Continuar a revisión" }));
    expect(document.querySelector("main [role='region'][tabindex='-1']")).toHaveFocus();
    expect(screen.getAllByText(/120 caracteres/).length).toBeGreaterThanOrEqual(1);
    expect(fetchMock).not.toHaveBeenCalled();

    // Shorten and submit valid PUT
    fireEvent.change(screen.getByLabelText(/Contacto de emergencia/), {
      target: { value: "Carlos 600000222" },
    });
    fetchMock.mockResolvedValueOnce(
      makeJsonRes(
        200,
        makeRegResponse({
          completedStage: 2,
          participant: {
            id: "90000000-0000-4000-8000-000000000001",
            fullName: "Elena Prueba",
            email: "elena@oak-demo.invalid",
            birthDate: "1990-05-12",
            phone: "600000111",
            emergencyContact: "Carlos 600000222",
            clubOrTeam: null,
            documentType: null,
            documentNumber: null,
            anonymizedAtUtc: null,
          },
        }),
      ),
    );
    await user.click(screen.getByRole("button", { name: "Continuar a revisión" }));
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        `/api/v1/registrations/${DRAFT_ID}/participant`,
        expect.objectContaining({ method: "PUT" }),
      );
      expect(routerPushMock).toHaveBeenCalledWith(
        `/inscripciones/${EVENT_ID}/revision?draftId=${DRAFT_ID}`,
      );
    });
  });

  it("handles 422 POLICY_LOCKED_BY_D1_09 and 401 without focus steal or role=alert", async () => {
    const fetchMock = vi.mocked(fetch);
    const user = userEvent.setup();
    render(
      <RegistrationParticipantStep
        event={makeEventSummary()}
        initialDraft={makeDraftClient({
          participant: {
            fullName: "Elena Prueba",
            email: "elena@oak-demo.invalid",
            birthDate: "1990-05-12",
            phone: "600000111",
            emergencyContact: "Carlos 600000222",
            clubOrTeam: null,
          },
        })}
        profilePrefill={null}
      />,
    );

    fetchMock.mockResolvedValueOnce(
      makeJsonRes(422, {
        code: "POLICY_LOCKED_BY_D1_09",
        userMessageEs: "Bloqueado por D1-09",
        fieldErrors: [{ field: "birthDate", userMessageEs: "Solo mayores de 18 años." }],
      }),
    );
    await user.click(screen.getByRole("button", { name: "Continuar a revisión" }));
    expect(
      await screen.findByText("Restricción de privacidad vigente (D1-09)"),
    ).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});

describe("RegistrationReviewStep (Paso 3)", () => {
  it("opens DialogSheet with Escape, refreshes changed price via PATCH .../modality and submits only POST .../review", async () => {
    const fetchMock = vi.mocked(fetch);
    const user = userEvent.setup();

    render(
      <RegistrationReviewStep
        event={makeEventSummary()}
        initialDraft={makeDraftClient({
          completedStage: 2,
          priceChangedSinceDraft: true,
          participant: {
            fullName: "Elena Prueba",
            email: "elena@oak-demo.invalid",
            birthDate: "1990-05-12",
            phone: "600000111",
            emergencyContact: "Carlos 600000222",
            clubOrTeam: "Club Sierra",
          },
        })}
      />,
    );

    expect(document.querySelector("a[href='/privacidad']")).toBeNull();
    expect(screen.getByRole("button", { name: "Continuar al pago" })).toBeDisabled();

    // DialogSheet open & Escape close
    await user.click(
      screen.getByRole("button", { name: "Leer reglamento y política de cancelación" }),
    );
    const dialog = await screen.findByRole("dialog");
    expect(
      within(dialog).getByText("Material obligatorio básico y respeto al entorno."),
    ).toBeInTheDocument();
    await user.keyboard("{Escape}");
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });

    // Refresh stale price via PATCH .../modality with same eventModalityId
    fetchMock.mockResolvedValueOnce(
      makeJsonRes(
        200,
        makeRegResponse({
          completedStage: 2,
          priceTierId: TIER_ID_2,
          priceChangedSinceDraft: false,
          pricing: { unitAmountCents: 2500, feeCents: 200, totalCents: 2700, currency: "EUR" },
        }),
      ),
    );
    await user.click(screen.getByRole("button", { name: "Actualizar importe con tarifa vigente" }));
    expect(
      await screen.findByText("Importe actualizado con la tarifa vigente"),
    ).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(
      `/api/v1/registrations/${DRAFT_ID}/modality`,
      expect.objectContaining({
        method: "PATCH",
        body: JSON.stringify({ eventModalityId: MOD_ID_1 }),
      }),
    );

    // Checkboxes never prechecked; client error if submit without required consent
    const checkboxes = screen.getAllByRole("checkbox");
    expect(checkboxes[0]).not.toBeChecked();
    expect(checkboxes[1]).not.toBeChecked();
    await user.click(screen.getByRole("button", { name: "Continuar al pago" }));
    expect(document.querySelector("main [role='region'][tabindex='-1']")).toHaveFocus();

    // Submit review only (never /api/v1/athlete/consents)
    await user.click(checkboxes[0]!);
    fetchMock.mockResolvedValueOnce(
      makeJsonRes(200, makeRegResponse({ completedStage: 3, priceTierId: TIER_ID_2 })),
    );
    await user.click(screen.getByRole("button", { name: "Continuar al pago" }));
    await waitFor(() => {
      const reviewCall = fetchMock.mock.calls.find(([url]) => String(url).includes("/review"));
      expect(reviewCall).toBeDefined();
      expect(JSON.parse(String(reviewCall![1]?.body))).toEqual({
        acceptEventRegulation: true,
        regulationConsentVersion: "v1.0-synthetic",
        acceptEventCommunications: false,
        communicationsConsentVersion: null,
        knownPriceTierId: TIER_ID_2,
      });
      expect(fetchMock.mock.calls.some(([url]) => String(url).includes("/athlete/consents"))).toBe(
        false,
      );
      expect(routerPushMock).toHaveBeenCalledWith(
        `/inscripciones/${EVENT_ID}/pago?draftId=${DRAFT_ID}`,
      );
    });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});

describe("RegistrationPaymentStep (Paso 4)", () => {
  it("confirms free registration inline with Idempotency-Key and zero navigation to /resultado", async () => {
    const fetchMock = vi.mocked(fetch);
    const user = userEvent.setup();
    render(
      <RegistrationPaymentStep
        event={makeEventSummary()}
        initialDraft={makeDraftClient({
          completedStage: 3,
          pricing: { unitAmountCents: 0, feeCents: 0, totalCents: 0, currency: "EUR" },
        })}
      />,
    );

    expect(
      screen.getAllByText(/Inscripción gratuita sin pasarela de pago/).length,
    ).toBeGreaterThanOrEqual(1);
    expect(document.querySelector("input[autocomplete='cc-number']")).toBeNull();

    fetchMock.mockResolvedValueOnce(
      makeJsonRes(
        200,
        makeRegResponse({
          status: "CONFIRMED",
          completedStage: 4,
          confirmedAtUtc: "2026-12-29T12:05:00Z",
          pricing: { unitAmountCents: 0, feeCents: 0, totalCents: 0, currency: "EUR" },
        }),
      ),
    );
    await user.click(screen.getByRole("button", { name: "Confirmar inscripción gratuita" }));
    expect(await screen.findByText("¡Tu plaza está confirmada!")).toBeInTheDocument();
    expect(screen.getByText("Código: OAK-DEMO-AB12")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Ver ficha del reto" })).toHaveAttribute(
      "href",
      "/retos/trail-puentes-viejas-lozoya",
    );
    expect(screen.getByRole("link", { name: "Explorar otros retos" })).toHaveAttribute(
      "href",
      "/explorar",
    );
    expect(routerPushMock).not.toHaveBeenCalled();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();

    const confirmCall = fetchMock.mock.calls[0]!;
    const headers = confirmCall[1]?.headers as Record<string, string>;
    expect(headers["Idempotency-Key"]).toMatch(/^[0-9a-f-]{36}$/i);
  });

  it("handles paid checkout: validates checkout.stripe.com URL, blocks unsafe URL, shows 503 honestly and cancelled notice", async () => {
    const fetchMock = vi.mocked(fetch);
    const navSpy = vi.fn();
    const user = userEvent.setup();

    render(
      <RegistrationPaymentStep
        event={makeEventSummary()}
        initialDraft={makeDraftClient({ completedStage: 3 })}
        checkoutCancelled
        onExternalNavigate={navSpy}
      />,
    );
    expect(screen.getByText("Pago cancelado")).toBeInTheDocument();
    expect(document.querySelectorAll("input")).toHaveLength(0);

    // 503 provider unavailable
    fetchMock.mockResolvedValueOnce(
      makeJsonRes(503, {
        code: "CHECKOUT_PROVIDER_UNAVAILABLE",
        userMessageEs: "Stripe no configurado",
      }),
    );
    await user.click(screen.getByRole("button", { name: "Continuar al pago seguro" }));
    expect(await screen.findByText("Pasarela de pago no disponible")).toBeInTheDocument();
    expect(navSpy).not.toHaveBeenCalled();

    // Unsafe checkoutUrl rejected
    fetchMock.mockResolvedValueOnce(
      makeJsonRes(201, {
        registrationId: DRAFT_ID,
        paymentId: PAYMENT_ID,
        status: "PENDING_PAYMENT",
        paymentStatus: "CREATED",
        mode: "test",
        checkoutUrl: "https://evil.invalid/fake",
        reservedUntilUtc: "2027-01-01T12:15:00Z",
        pricing: { unitAmountCents: 2200, feeCents: 150, totalCents: 2350, currency: "EUR" },
      }),
    );
    await user.click(screen.getByRole("button", { name: "Continuar al pago seguro" }));
    expect(
      await screen.findByText("No hemos podido verificar la pasarela de pago"),
    ).toBeInTheDocument();
    expect(navSpy).not.toHaveBeenCalled();

    // Valid checkout.stripe.com URL navigates safely
    fetchMock.mockResolvedValueOnce(
      makeJsonRes(201, {
        registrationId: DRAFT_ID,
        paymentId: PAYMENT_ID,
        status: "PENDING_PAYMENT",
        paymentStatus: "CREATED",
        mode: "test",
        checkoutUrl: "https://checkout.stripe.com/c/pay/cs_test_valid123",
        reservedUntilUtc: "2027-01-01T12:15:00Z",
        pricing: { unitAmountCents: 2200, feeCents: 150, totalCents: 2350, currency: "EUR" },
      }),
    );
    await user.click(screen.getByRole("button", { name: "Continuar al pago seguro" }));
    await waitFor(() => {
      expect(navSpy).toHaveBeenCalledWith("https://checkout.stripe.com/c/pay/cs_test_valid123");
    });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("handles expired PENDING_PAYMENT cancel with mandatory GET reload on 409 (AMB-P408-07)", async () => {
    const fetchMock = vi.mocked(fetch);
    const user = userEvent.setup();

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

    expect(screen.getByText("La reserva temporal de 15 minutos ha caducado")).toBeInTheDocument();

    // 409 on cancel triggers GET reload and reveals CONFIRMED instead of falsely claiming cancelled
    fetchMock.mockResolvedValueOnce(
      makeJsonRes(409, { code: "PAYMENT_ALREADY_SETTLED", userMessageEs: "Pago liquidado" }),
    );
    fetchMock.mockResolvedValueOnce(
      makeJsonRes(
        200,
        makeRegResponse({
          status: "CONFIRMED",
          completedStage: 4,
          confirmedAtUtc: "2026-12-29T12:05:00Z",
        }),
      ),
    );
    await user.click(screen.getByRole("button", { name: "Cancelar intento y empezar de nuevo" }));
    expect(await screen.findByText("Tu inscripción ya está confirmada")).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(
      `/api/v1/registrations/${DRAFT_ID}`,
      expect.objectContaining({ method: "GET" }),
    );
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});

describe("P4-008 architectural and CONFLICTO-2 static invariants", () => {
  it("enforces layout absence, scoped payments import boundary (AMB-P409-09), no role=alert, no /privacidad and no athlete/consents across registration files", () => {
    const wizardDirs = [
      path.resolve(process.cwd(), "src/components/registration"),
      path.resolve(process.cwd(), "src/app/inscripciones/[eventId]"),
    ];
    expect(
      fs.existsSync(path.resolve(process.cwd(), "src/app/inscripciones/[eventId]/layout.tsx")),
    ).toBe(false);

    const files: string[] = [];
    const walk = (dir: string) => {
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- Test scans controlled repo source directories.
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          walk(full);
        } else if (entry.name.endsWith(".ts") || entry.name.endsWith(".tsx")) {
          files.push(full);
        }
      }
    };
    for (const d of wizardDirs) {
      walk(d);
    }

    // AMB-P409-09: sole server-only exception for @/modules/payments; never re-exported by index.ts.
    const outcomeSsrRelPath = "src/components/registration/registration-outcome-ssr.ts";
    const barrelSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/components/registration/index.ts"),
      "utf8",
    );
    expect(barrelSrc).not.toContain("registration-outcome-ssr");
    expect(barrelSrc).not.toContain("registration-ssr");

    for (const file of files) {
      const relPath = path.relative(process.cwd(), file).replace(/\\/g, "/");
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- Test reads controlled repo source files.
      const src = fs.readFileSync(file, "utf8");
      if (relPath === outcomeSsrRelPath) {
        expect(
          src,
          `${relPath} must not import stripe, admin-client or payments infra`,
        ).not.toMatch(
          /(?:from|import\s*\()\s*["'](?:stripe|@\/modules\/payments\/infrastructure\/|.*admin-client)/,
        );
        expect(src, `${relPath} must not import shared/contracts/payments`).not.toMatch(
          /(?:from|import\s*\()\s*["']@\/shared\/contracts\/payments/,
        );
      } else {
        expect(src, `${relPath} imported payments`).not.toMatch(
          /(?:from|import\s*\()\s*["']@\/(?:modules|shared\/contracts)\/payments/,
        );
      }
      expect(src, `${relPath} used role="alert"`).not.toMatch(/role=["']alert["']/);
      expect(src, `${relPath} linked /privacidad`).not.toContain('href="/privacidad"');
      expect(src, `${relPath} called athlete/consents`).not.toContain("/api/v1/athlete/consents");
    }
  });
});
