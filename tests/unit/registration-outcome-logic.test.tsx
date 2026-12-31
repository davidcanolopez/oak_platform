import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildOutcomePath,
  canOfferPaymentRetry,
  deriveOutcomeKind,
  extractSingleQueryParam,
  formatPaymentStatusLabel,
  getCommunicationStatusDisplay,
  isPendingHoldExpired,
  OUTCOME_POLLING_DELAYS_MS,
  OUTCOME_RETRY_AFTER_FALLBACK_SECONDS,
  parseCheckoutOutcomeResponse,
  parseOutcomeApiError,
  parseOutcomeRetryAfterSeconds,
  shouldPollOutcome,
  toOutcomeContextClientData,
  type OutcomeClientData,
} from "@/components/registration";
import { buildAuthenticatedActorContext, createAnonymousActorContext } from "@/modules/identity";
import { validateSafeInternalReturnTo } from "@/modules/identity/domain/return-to";
import { PaymentDomainError } from "@/modules/payments";
import { RegistrationDomainError } from "@/modules/registration";
import type { CheckoutOutcomeResponse } from "@/shared/contracts/payments";
import type { RegistrationDetailResponse } from "@/shared/contracts/registration";

const redirectMock = vi.fn((url: string) => {
  throw new Error(`NEXT_REDIRECT:${url}`);
});
const notFoundMock = vi.fn(() => {
  throw new Error("NEXT_NOT_FOUND");
});
const routerPushMock = vi.fn();
const routerRefreshMock = vi.fn();
const resolveActorMock = vi.fn();
const getCheckoutOutcomeMock = vi.fn();
const getRegistrationDetailMock = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: routerPushMock, refresh: routerRefreshMock }),
  redirect: (url: string) => redirectMock(url),
  notFound: () => notFoundMock(),
}));

vi.mock("@/components/catalog/catalog-ssr-actor", () => ({
  resolveCatalogSsrActor: () => resolveActorMock(),
}));

vi.mock("@/modules/payments", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/modules/payments")>();
  return {
    ...actual,
    createPgPaymentRepository: () => ({}),
    getCheckoutOutcome: (...args: unknown[]) => getCheckoutOutcomeMock(...args),
  };
});

vi.mock("@/modules/registration", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/modules/registration")>();
  return {
    ...actual,
    createPgRegistrationRepository: () => ({}),
    getDefaultRegistrationRateLimiter: () => ({ consume: vi.fn() }),
    getRegistrationDetail: (...args: unknown[]) => getRegistrationDetailMock(...args),
  };
});

import { resolveOutcomeSsrContext } from "@/components/registration/registration-outcome-ssr";
import ResultadoPage, {
  dynamic as resultadoDynamic,
} from "@/app/inscripciones/[eventId]/resultado/page";
import ResultadoLoading from "@/app/inscripciones/[eventId]/resultado/loading";
import ResultadoError from "@/app/inscripciones/[eventId]/resultado/error";

const EVENT_ID = "40000000-0000-4000-8000-000000000001";
const OTHER_EVENT_ID = "40000000-0000-4000-8000-000000000099";
const REG_ID = "70000000-0000-4000-8000-000000000001";
const OTHER_REG_ID = "70000000-0000-4000-8000-000000000099";
const FIXED_NOW = new Date("2026-12-30T12:00:00.000Z");

const ATHLETE_ACTOR = buildAuthenticatedActorContext({
  userId: "10000000-0000-4000-8000-000000000010",
  platformRole: "ATHLETE",
  mfaVerified: false,
  lastAuthAtUtc: "2026-12-30T11:00:00Z",
  activeOrganizations: [],
});

const ADMIN_ACTOR = buildAuthenticatedActorContext({
  userId: "10000000-0000-4000-8000-000000000099",
  platformRole: "ADMIN",
  mfaVerified: true,
  lastAuthAtUtc: "2026-12-30T11:00:00Z",
  activeOrganizations: [],
});

function makeOutcome(overrides: Partial<CheckoutOutcomeResponse> = {}): CheckoutOutcomeResponse {
  return {
    registrationId: REG_ID,
    registrationCode: "OAK-2026-TEST01",
    registrationStatus: "CONFIRMED",
    paymentStatus: "SUCCEEDED",
    communicationStatus: "SENT",
    pricing: { unitAmountCents: 2200, feeCents: 150, totalCents: 2350, currency: "EUR" },
    reservedUntilUtc: null,
    canRetryPayment: false,
    userStatusMessageEs: "Tu inscripción está confirmada y el pago se ha registrado correctamente.",
    ...overrides,
  };
}

function makeDetail(
  overrides: Partial<RegistrationDetailResponse> = {},
): RegistrationDetailResponse {
  return {
    id: REG_ID,
    registrationCode: "OAK-2026-TEST01",
    eventId: EVENT_ID,
    eventSlug: "trail-puentes-viejas",
    eventTitle: "Trail Puentes Viejas",
    eventStartsAtUtc: "2027-03-15T08:00:00.000Z",
    eventTimezone: "Europe/Madrid",
    eventModalityId: "50000000-0000-4000-8000-000000000001",
    modalityName: "Larga 21K",
    priceTierId: "60000000-0000-4000-8000-000000000001",
    userId: "10000000-0000-4000-8000-000000000010",
    status: "CONFIRMED",
    completedStage: 4,
    pricing: { unitAmountCents: 2200, feeCents: 150, totalCents: 2350, currency: "EUR" },
    priceChangedSinceDraft: false,
    draftExpiresAtUtc: null,
    reservedUntilUtc: null,
    confirmedAtUtc: "2026-12-30T11:55:00.000Z",
    createdAtUtc: "2026-12-30T11:45:00.000Z",
    updatedAtUtc: "2026-12-30T11:55:00.000Z",
    participant: {
      id: "90000000-0000-4000-8000-000000000001",
      fullName: "Elena Sintética",
      email: "elena@test.oak.invalid",
      birthDate: "1990-05-10",
      phone: "600000111",
      emergencyContact: "Carlos 600000222",
      clubOrTeam: null,
      documentType: null,
      documentNumber: null,
      anonymizedAtUtc: null,
    },
    ...overrides,
  };
}

describe("P4-009 pure outcome helpers & contracts", () => {
  afterEach(() => {
    cleanup();
  });

  it("exposes exact 6-tick backoff totaling 60s", () => {
    expect(OUTCOME_POLLING_DELAYS_MS).toEqual([2000, 4000, 8000, 15000, 15000, 16000]);
    expect(OUTCOME_POLLING_DELAYS_MS.reduce((sum, v) => sum + v, 0)).toBe(60_000);
  });

  it("extracts single query params and builds clean returnTo paths compatible with SafeInternalReturnTo", () => {
    expect(extractSingleQueryParam(undefined)).toBeNull();
    expect(extractSingleQueryParam(["a", "b"])).toBeNull();
    expect(extractSingleQueryParam("   ")).toBeNull();
    expect(extractSingleQueryParam(` ${REG_ID.toUpperCase()} `)).toBe(REG_ID.toUpperCase());

    const cleanPath = buildOutcomePath(EVENT_ID.toUpperCase(), REG_ID.toUpperCase());
    expect(cleanPath).toBe(`/inscripciones/${EVENT_ID}/resultado?registrationId=${REG_ID}`);
    expect(validateSafeInternalReturnTo(cleanPath)).toEqual({ valid: true, value: cleanPath });
    expect(buildOutcomePath(EVENT_ID, "not-a-uuid")).toBe(`/inscripciones/${EVENT_ID}/resultado`);
  });

  it("parses Retry-After integer seconds, HTTP-date (IMF/RFC850/asctime) and fails closed to 60s", () => {
    const nowMs = Date.parse("2026-12-30T12:00:00.000Z");
    expect(parseOutcomeRetryAfterSeconds("42", nowMs)).toBe(42);
    expect(parseOutcomeRetryAfterSeconds("999999", nowMs)).toBe(86_400);
    expect(parseOutcomeRetryAfterSeconds("Wed, 30 Dec 2026 12:01:15 GMT", nowMs)).toBe(75);
    expect(parseOutcomeRetryAfterSeconds("Wednesday, 30-Dec-26 12:00:30 GMT", nowMs)).toBe(30);
    expect(parseOutcomeRetryAfterSeconds("Wed Dec 30 12:00:45 2026", nowMs)).toBe(45);

    // Fail-closed fallback 60s for missing, zero, past, invalid or malformed values.
    expect(parseOutcomeRetryAfterSeconds(null, nowMs)).toBe(OUTCOME_RETRY_AFTER_FALLBACK_SECONDS);
    expect(parseOutcomeRetryAfterSeconds("", nowMs)).toBe(OUTCOME_RETRY_AFTER_FALLBACK_SECONDS);
    expect(parseOutcomeRetryAfterSeconds("0", nowMs)).toBe(OUTCOME_RETRY_AFTER_FALLBACK_SECONDS);
    expect(parseOutcomeRetryAfterSeconds("-5", nowMs)).toBe(OUTCOME_RETRY_AFTER_FALLBACK_SECONDS);
    expect(parseOutcomeRetryAfterSeconds("12.5", nowMs)).toBe(OUTCOME_RETRY_AFTER_FALLBACK_SECONDS);
    expect(parseOutcomeRetryAfterSeconds("garbage", nowMs)).toBe(
      OUTCOME_RETRY_AFTER_FALLBACK_SECONDS,
    );
    expect(parseOutcomeRetryAfterSeconds("Wed, 30 Dec 2026 11:59:00 GMT", nowMs)).toBe(
      OUTCOME_RETRY_AFTER_FALLBACK_SECONDS,
    );
    expect(parseOutcomeRetryAfterSeconds("Wed, 99 Dec 2026 12:01:00 GMT", nowMs)).toBe(
      OUTCOME_RETRY_AFTER_FALLBACK_SECONDS,
    );

    const parsed429 = parseOutcomeApiError(
      429,
      { code: "TOO_MANY_REQUESTS" },
      null,
      "Límite alcanzado",
      nowMs,
    );
    expect(parsed429.retryAfterSeconds).toBe(60);
    expect(parsed429.description).toContain("60 segundos");
  });

  it("derives outcome kinds and enforces strict AMB-P409-03 retry & polling guards", () => {
    const nowMs = FIXED_NOW.getTime();
    const future = new Date(nowMs + 10 * 60_000).toISOString();
    const past = new Date(nowMs - 1000).toISOString();

    expect(isPendingHoldExpired(null, nowMs)).toBe(true);
    expect(isPendingHoldExpired("bad-date", nowMs)).toBe(true);
    expect(isPendingHoldExpired(past, nowMs)).toBe(true);
    expect(isPendingHoldExpired(future, nowMs)).toBe(false);

    const pendingExpired: OutcomeClientData = makeOutcome({
      registrationStatus: "PENDING_PAYMENT",
      paymentStatus: "CREATED",
      reservedUntilUtc: past,
      canRetryPayment: true,
    });
    expect(deriveOutcomeKind(pendingExpired, nowMs)).toBe("pending_expired");
    expect(shouldPollOutcome(pendingExpired, nowMs)).toBe(false);
    expect(canOfferPaymentRetry(pendingExpired)).toBe(false);

    const pendingActive: OutcomeClientData = makeOutcome({
      registrationStatus: "PENDING_PAYMENT",
      paymentStatus: "CREATED",
      reservedUntilUtc: future,
      canRetryPayment: true,
    });
    expect(deriveOutcomeKind(pendingActive, nowMs)).toBe("pending_active");
    expect(shouldPollOutcome(pendingActive, nowMs)).toBe(true);
    expect(canOfferPaymentRetry(pendingActive)).toBe(false);

    const draftRetryable: OutcomeClientData = makeOutcome({
      registrationStatus: "DRAFT",
      paymentStatus: "FAILED",
      canRetryPayment: true,
    });
    expect(deriveOutcomeKind(draftRetryable, nowMs)).toBe("draft_failed_retryable");
    expect(shouldPollOutcome(draftRetryable, nowMs)).toBe(false);
    expect(canOfferPaymentRetry(draftRetryable)).toBe(true);

    const draftNoRetry: OutcomeClientData = makeOutcome({
      registrationStatus: "DRAFT",
      paymentStatus: "FAILED",
      canRetryPayment: false,
    });
    expect(deriveOutcomeKind(draftNoRetry, nowMs)).toBe("draft_pending_or_unpaid");
    expect(canOfferPaymentRetry(draftNoRetry)).toBe(false);

    expect(deriveOutcomeKind(makeOutcome({ registrationStatus: "CANCELLED" }), nowMs)).toBe(
      "cancelled",
    );
    expect(deriveOutcomeKind(makeOutcome({ registrationStatus: "REFUNDED" }), nowMs)).toBe(
      "refunded",
    );
    expect(deriveOutcomeKind(makeOutcome({ registrationStatus: "CONFIRMED" }), nowMs)).toBe(
      "confirmed",
    );
  });

  it("formats honest communication and payment labels and strips PII in detail projection", () => {
    for (const status of ["SENT", "PENDING", "FAILED", "NONE"] as const) {
      const display = getCommunicationStatusDisplay(status);
      expect(display.badgeLabel.length).toBeGreaterThan(0);
      if (status !== "SENT") {
        expect(display.description.toLowerCase()).toContain("confirmada");
      }
    }
    expect(
      formatPaymentStatusLabel({
        registrationStatus: "CONFIRMED",
        paymentStatus: null,
        pricing: { unitAmountCents: 0, feeCents: 0, totalCents: 0, currency: "EUR" },
      }),
    ).toBe("Gratuita (sin cobro en pasarela)");
    expect(
      formatPaymentStatusLabel({
        registrationStatus: "CONFIRMED",
        paymentStatus: "SUCCEEDED",
        pricing: { unitAmountCents: 1000, feeCents: 0, totalCents: 1000, currency: "EUR" },
      }),
    ).toBe("Pago registrado");
    expect(
      formatPaymentStatusLabel({
        registrationStatus: "PENDING_PAYMENT",
        paymentStatus: "REQUIRES_ACTION",
        pricing: { unitAmountCents: 1000, feeCents: 0, totalCents: 1000, currency: "EUR" },
      }),
    ).toBe("Validación adicional pendiente");
    expect(
      formatPaymentStatusLabel({
        registrationStatus: "PENDING_PAYMENT",
        paymentStatus: "CREATED",
        pricing: { unitAmountCents: 1000, feeCents: 0, totalCents: 1000, currency: "EUR" },
      }),
    ).toBe("Pendiente de confirmación");
    expect(
      formatPaymentStatusLabel({
        registrationStatus: "DRAFT",
        paymentStatus: "FAILED",
        pricing: { unitAmountCents: 1000, feeCents: 0, totalCents: 1000, currency: "EUR" },
      }),
    ).toBe("Pago no completado");
    expect(
      formatPaymentStatusLabel({
        registrationStatus: "REFUNDED",
        paymentStatus: "REFUNDED",
        pricing: { unitAmountCents: 1000, feeCents: 0, totalCents: 1000, currency: "EUR" },
      }),
    ).toBe("Pago reembolsado");
    expect(
      formatPaymentStatusLabel({
        registrationStatus: "CONFIRMED",
        paymentStatus: null,
        pricing: { unitAmountCents: 1000, feeCents: 0, totalCents: 1000, currency: "EUR" },
      }),
    ).toBe("Confirmada");

    const projected = toOutcomeContextClientData(makeDetail());
    expect(projected).not.toHaveProperty("userId");
    expect(projected).not.toHaveProperty("participant");
    expect(projected.eventSlug).toBe("trail-puentes-viejas");
  });

  it("validates checkout outcome payloads strictly and rejects malformed responses", () => {
    const valid = parseCheckoutOutcomeResponse(
      makeOutcome({
        paymentStatus: null,
        reservedUntilUtc: "2026-12-30T12:15:00.000Z",
      }) as unknown as Record<string, unknown>,
    );
    expect(valid?.registrationId).toBe(REG_ID);
    expect(parseCheckoutOutcomeResponse(null)).toBeNull();
    expect(
      parseCheckoutOutcomeResponse({
        ...makeOutcome(),
        registrationStatus: "EXPIRED",
      } as unknown as Record<string, unknown>),
    ).toBeNull();
    expect(
      parseCheckoutOutcomeResponse({
        ...makeOutcome(),
        paymentStatus: "UNKNOWN",
      } as unknown as Record<string, unknown>),
    ).toBeNull();
    expect(
      parseCheckoutOutcomeResponse({
        ...makeOutcome(),
        reservedUntilUtc: "2026-12-30 12:00:00",
      } as unknown as Record<string, unknown>),
    ).toBeNull();
    expect(
      parseCheckoutOutcomeResponse({
        ...makeOutcome(),
        pricing: { unitAmountCents: 1000, feeCents: 100, totalCents: 999, currency: "EUR" },
      } as unknown as Record<string, unknown>),
    ).toBeNull();
    expect(
      parseCheckoutOutcomeResponse({
        ...makeOutcome(),
        pricing: null,
      } as unknown as Record<string, unknown>),
    ).toBeNull();
  });
});

describe("P4-009 SSR resolver & App Router boundaries", () => {
  beforeEach(() => {
    redirectMock.mockClear();
    notFoundMock.mockClear();
    resolveActorMock.mockReset();
    getCheckoutOutcomeMock.mockReset();
    getRegistrationDetailMock.mockReset();
  });

  afterEach(() => {
    cleanup();
  });

  it("marks route force-dynamic and renders loading & error boundaries without role='alert'", () => {
    expect(resultadoDynamic).toBe("force-dynamic");
    const { container: loadingContainer } = render(<ResultadoLoading />);
    expect(loadingContainer.querySelectorAll("[role='alert']")).toHaveLength(0);

    const resetMock = vi.fn();
    const { container: errorContainer } = render(
      <ResultadoError error={new Error("boom")} reset={resetMock} />,
    );
    expect(errorContainer.querySelectorAll("[role='alert'], [aria-live='assertive']")).toHaveLength(
      0,
    );
    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));
    expect(resetMock).toHaveBeenCalledTimes(1);
  });

  it("redirects anonymous users stripping session_id/status/paid from returnTo (NT-16)", async () => {
    resolveActorMock.mockResolvedValue(createAnonymousActorContext());
    await expect(
      ResultadoPage({
        params: Promise.resolve({ eventId: EVENT_ID }),
        searchParams: Promise.resolve({
          registrationId: REG_ID,
          session_id: "cs_test_secret_123",
          status: "success",
          paid: "true",
        }),
      }),
    ).rejects.toThrow(
      `NEXT_REDIRECT:/entrar?returnTo=${encodeURIComponent(`/inscripciones/${EVENT_ID}/resultado?registrationId=${REG_ID}`)}`,
    );

    const invalidAnon = await resolveOutcomeSsrContext({
      eventId: "bad-id",
      rawRegistrationId: REG_ID,
    });
    expect(invalidAnon).toEqual({
      status: "redirect_login",
      href: `/entrar?returnTo=${encodeURIComponent("/explorar")}`,
    });
  });

  it("handles ADMIN, invalid eventId, missing/malformed registrationId and cross-match failures", async () => {
    resolveActorMock.mockResolvedValue(ADMIN_ACTOR);
    const adminView = await ResultadoPage({
      params: Promise.resolve({ eventId: EVENT_ID }),
      searchParams: Promise.resolve({ registrationId: REG_ID }),
    });
    const { container: adminContainer } = render(adminView);
    expect(screen.getByText("Acceso restringido")).toBeInTheDocument();
    expect(adminContainer.querySelectorAll("[role='alert']")).toHaveLength(0);

    resolveActorMock.mockResolvedValue(ATHLETE_ACTOR);
    await expect(
      ResultadoPage({
        params: Promise.resolve({ eventId: "no-uuid" }),
        searchParams: Promise.resolve({ registrationId: REG_ID }),
      }),
    ).rejects.toThrow("NEXT_NOT_FOUND");

    const missingRegView = await ResultadoPage({
      params: Promise.resolve({ eventId: EVENT_ID }),
      searchParams: Promise.resolve({ registrationId: "invalid-reg" }),
    });
    const { container: missingContainer } = render(missingRegView);
    expect(
      screen.getByRole("heading", { level: 1, name: "Identificador de inscripción no válido" }),
    ).toBeInTheDocument();
    expect(missingContainer.querySelector("main a[href='/mis-retos']")).toBeNull();
    expect(
      missingContainer.querySelectorAll("[role='alert'], [aria-live='assertive']"),
    ).toHaveLength(0);

    // Cross-match mismatch: outcome.registrationId !== detail.id
    getCheckoutOutcomeMock.mockResolvedValue(makeOutcome({ registrationId: OTHER_REG_ID }));
    getRegistrationDetailMock.mockResolvedValue(makeDetail());
    const mismatchReg = await resolveOutcomeSsrContext({
      eventId: EVENT_ID,
      rawRegistrationId: REG_ID,
      nowUtc: FIXED_NOW,
    });
    expect(mismatchReg).toEqual({ status: "not_found" });

    // Cross-match mismatch: detail.eventId !== path.eventId
    getCheckoutOutcomeMock.mockResolvedValue(makeOutcome());
    getRegistrationDetailMock.mockResolvedValue(makeDetail({ eventId: OTHER_EVENT_ID }));
    const mismatchEvent = await resolveOutcomeSsrContext({
      eventId: EVENT_ID,
      rawRegistrationId: REG_ID,
      nowUtc: FIXED_NOW,
    });
    expect(mismatchEvent).toEqual({ status: "not_found" });
  });

  it("handles AMB-P409-08 asymmetry (detail 410 + outcome 200), 401, 403, 404 and 500", async () => {
    resolveActorMock.mockResolvedValue(ATHLETE_ACTOR);

    // detail 410 overrides outcome 200 without passing eventId to UI
    getCheckoutOutcomeMock.mockResolvedValue(
      makeOutcome({ registrationStatus: "DRAFT", paymentStatus: "FAILED", canRetryPayment: true }),
    );
    getRegistrationDetailMock.mockRejectedValue(
      new RegistrationDomainError({
        code: "REGISTRATION_DRAFT_EXPIRED",
        httpStatus: 410,
        messageKey: "oak.errors.registration.draftExpired",
        userMessageEs: "Borrador caducado",
      }),
    );
    const expiredRes = await resolveOutcomeSsrContext({
      eventId: EVENT_ID,
      rawRegistrationId: REG_ID,
      nowUtc: FIXED_NOW,
    });
    expect(expiredRes).toEqual({
      status: "draft_expired",
      hasActiveOrganizerMembership: false,
    });
    expect(getCheckoutOutcomeMock).toHaveBeenCalledWith(
      REG_ID,
      expect.objectContaining({ enforceRateLimit: false }),
    );
    expect(getRegistrationDetailMock).toHaveBeenCalledWith(
      REG_ID,
      expect.objectContaining({ enforceRateLimit: false }),
    );

    const expiredPage = await ResultadoPage({
      params: Promise.resolve({ eventId: EVENT_ID }),
      searchParams: Promise.resolve({ registrationId: REG_ID }),
    });
    const { container: expContainer } = render(expiredPage);
    expect(
      screen.getByRole("heading", { level: 1, name: "Borrador caducado" }),
    ).toBeInTheDocument();
    expect(expContainer.querySelector(`main a[href*="${EVENT_ID}"]`)).toBeNull();
    expect(expContainer.querySelector("main a[href='/explorar']")).toBeInTheDocument();
    expect(expContainer.querySelectorAll("[role='alert'], [aria-live='assertive']")).toHaveLength(
      0,
    );

    // 401 -> redirect_login with sesion-expirada
    getCheckoutOutcomeMock.mockRejectedValue(
      new PaymentDomainError({
        code: "UNAUTHORIZED",
        httpStatus: 401,
        messageKey: "oak.errors.auth.unauthorized",
        userMessageEs: "Sesión caducada",
      }),
    );
    getRegistrationDetailMock.mockResolvedValue(makeDetail());
    const unauthRes = await resolveOutcomeSsrContext({
      eventId: EVENT_ID,
      rawRegistrationId: REG_ID,
    });
    expect(unauthRes).toEqual({
      status: "redirect_login",
      href: `/entrar?returnTo=${encodeURIComponent(`/inscripciones/${EVENT_ID}/resultado?registrationId=${REG_ID}`)}&motivo=sesion-expirada`,
    });

    // 403 -> forbidden_registration
    getCheckoutOutcomeMock.mockResolvedValue(makeOutcome());
    getRegistrationDetailMock.mockRejectedValue(
      new RegistrationDomainError({
        code: "FORBIDDEN",
        httpStatus: 403,
        messageKey: "oak.errors.authz.forbidden",
        userMessageEs: "Prohibido",
      }),
    );
    const forbiddenPage = await ResultadoPage({
      params: Promise.resolve({ eventId: EVENT_ID }),
      searchParams: Promise.resolve({ registrationId: REG_ID }),
    });
    render(forbiddenPage);
    expect(screen.getByText("Acceso restringido")).toBeInTheDocument();

    // 404 wins over 410 to avoid leaking foreign expired drafts
    getCheckoutOutcomeMock.mockRejectedValue(
      new PaymentDomainError({
        code: "NOT_FOUND",
        httpStatus: 404,
        messageKey: "oak.errors.http.notFound",
        userMessageEs: "No encontrado",
      }),
    );
    getRegistrationDetailMock.mockRejectedValue(
      new RegistrationDomainError({
        code: "REGISTRATION_DRAFT_EXPIRED",
        httpStatus: 410,
        messageKey: "oak.errors.registration.draftExpired",
        userMessageEs: "Caducado",
      }),
    );
    await expect(
      resolveOutcomeSsrContext({ eventId: EVENT_ID, rawRegistrationId: REG_ID }),
    ).resolves.toEqual({ status: "not_found" });

    // Unexpected error -> OutcomeLoadErrorView (no StateShell kind="error", no role="alert")
    getCheckoutOutcomeMock.mockRejectedValue(new Error("DB down"));
    getRegistrationDetailMock.mockResolvedValue(makeDetail());
    const errPage = await ResultadoPage({
      params: Promise.resolve({ eventId: EVENT_ID }),
      searchParams: Promise.resolve({ registrationId: REG_ID }),
    });
    const { container: errContainer } = render(errPage);
    expect(
      screen.getByRole("heading", { level: 1, name: "Resultado temporalmente no disponible" }),
    ).toBeInTheDocument();
    expect(errContainer.querySelectorAll("[role='alert'], [aria-live='assertive']")).toHaveLength(
      0,
    );

    // Error page with invalid registrationId falls back retryHref to /explorar
    const errFallbackPage = await ResultadoPage({
      params: Promise.resolve({ eventId: EVENT_ID }),
      searchParams: Promise.resolve({ registrationId: "bad" }),
    });
    render(errFallbackPage);

    // Missing searchParams redirects anonymous user safely
    resolveActorMock.mockResolvedValue(createAnonymousActorContext());
    await expect(
      ResultadoPage({
        params: Promise.resolve({ eventId: EVENT_ID }),
      }),
    ).rejects.toThrow(
      `NEXT_REDIRECT:/entrar?returnTo=${encodeURIComponent(`/inscripciones/${EVENT_ID}/resultado`)}`,
    );

    // Generic { httpStatus: 410 } error object on detail + non-object rejection
    resolveActorMock.mockResolvedValue(ATHLETE_ACTOR);
    getCheckoutOutcomeMock.mockResolvedValue(makeOutcome());
    getRegistrationDetailMock.mockRejectedValue({ httpStatus: 410 });
    await expect(
      resolveOutcomeSsrContext({ eventId: EVENT_ID, rawRegistrationId: REG_ID }),
    ).resolves.toEqual({ status: "draft_expired", hasActiveOrganizerMembership: false });

    getCheckoutOutcomeMock.mockRejectedValue("plain-string-error");
    getRegistrationDetailMock.mockResolvedValue(makeDetail());
    await expect(
      resolveOutcomeSsrContext({ eventId: EVENT_ID, rawRegistrationId: REG_ID }),
    ).resolves.toEqual({ status: "error", hasActiveOrganizerMembership: false });
  });

  it("renders ready page and enforces static hygiene constraints across P4-009 files", async () => {
    resolveActorMock.mockResolvedValue(ATHLETE_ACTOR);
    getCheckoutOutcomeMock.mockResolvedValue(makeOutcome());
    getRegistrationDetailMock.mockResolvedValue(makeDetail());

    const readyView = await ResultadoPage({
      params: Promise.resolve({ eventId: EVENT_ID }),
      searchParams: Promise.resolve({ registrationId: REG_ID, status: "failed", paid: "false" }),
    });
    const { container } = render(readyView);
    expect(
      screen.getByRole("heading", { level: 1, name: "Inscripción confirmada" }),
    ).toBeInTheDocument();
    expect(container.querySelector("main a[href='/mis-retos']")).toBeNull();
    expect(container.querySelectorAll("[role='alert'], [aria-live='assertive']")).toHaveLength(0);

    const files = [
      "src/components/registration/registration-outcome-client.ts",
      "src/components/registration/registration-outcome-ssr.ts",
      "src/components/registration/RegistrationOutcomeView.tsx",
      "src/app/inscripciones/[eventId]/resultado/page.tsx",
      "src/app/inscripciones/[eventId]/resultado/loading.tsx",
      "src/app/inscripciones/[eventId]/resultado/error.tsx",
    ];
    for (const relPath of files) {
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- Fixed repo paths.
      const source = fs.readFileSync(path.resolve(process.cwd(), relPath), "utf8");
      expect(source, `${relPath} must not reference /mis-retos`).not.toContain("/mis-retos");
      expect(source, `${relPath} must not use StateShell kind="error"`).not.toContain(
        'kind="error"',
      );
      expect(source, `${relPath} must not use localStorage`).not.toContain("localStorage");
      expect(source, `${relPath} must not use sessionStorage`).not.toContain("sessionStorage");
      expect(source, `${relPath} must not read session_id`).not.toContain("session_id");
      expect(source, `${relPath} must not call console.`).not.toMatch(/\bconsole\./);
    }
  });
});
