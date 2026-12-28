import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildProfileSectionHref,
  buildUpdateProfilePayloadFromDatos,
  buildUpdateProfilePayloadFromPreferences,
  D1_09_DEFAULT_MESSAGE_ES,
  D1_09_MINOR_PROFILE_MESSAGE_ES,
  extractConsentClientItemFromResponse,
  extractConsentListFromResponse,
  extractProfileClientDataFromResponse,
  formatConsentDateMadrid,
  formatConsentPurposeLabel,
  formatDisciplineLabel,
  formatLevelLabel,
  getLatestConsentForPurpose,
  parseProfileApiError,
  parseProfileSectionParam,
  parseRetryAfterSeconds,
  PROFILE_CURRENT_CONSENT_VERSION,
  PROFILE_GDPR_PHASE_NOTICE_ES,
  PROFILE_LOGIN_REQUIRED_HREF,
  PROFILE_MISSING_INFO_ES,
  PROFILE_PAGE_TITLE,
  PROFILE_SESSION_EXPIRED_HREF,
  ProfileHeaderNav,
  ProfileWorkspace,
  readSafeJson,
  sortConsentHistoryDescending,
  toConsentClientItem,
  toProfileClientData,
  validateProfileDatosClient,
  validateProfilePreferencesClient,
  type ConsentClientItem,
  type ProfileClientData,
} from "@/components/profile";
import { AthleteDomainError } from "@/modules/athlete";
import type { ActorContext } from "@/modules/identity";
import type { AthleteProfileResponse, ConsentRecordDto } from "@/shared/contracts/athlete";

const routerPushMock = vi.fn();
const routerRefreshMock = vi.fn();
const redirectMock = vi.fn((url: string) => {
  throw new Error(`NEXT_REDIRECT:${url}`);
});
const headersMock = vi.fn();
const cookiesMock = vi.fn();
const getActorContextFromRequestMock = vi.fn();
const getMyProfileMock = vi.fn();
const listMyConsentsMock = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: routerPushMock,
    refresh: routerRefreshMock,
  }),
  redirect: (url: string) => redirectMock(url),
}));

vi.mock("next/headers", () => ({
  headers: () => headersMock(),
  cookies: () => cookiesMock(),
}));

vi.mock("@/modules/identity", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/modules/identity")>();
  return {
    ...actual,
    getActorContextFromRequest: (...args: unknown[]) => getActorContextFromRequestMock(...args),
  };
});

vi.mock("@/modules/athlete", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/modules/athlete")>();
  return {
    ...actual,
    createPgAthleteRepository: () => ({}),
    getDefaultAthleteRateLimiter: () => ({ check: vi.fn() }),
    getMyProfile: (...args: unknown[]) => getMyProfileMock(...args),
    listMyConsents: (...args: unknown[]) => listMyConsentsMock(...args),
  };
});

import PerfilError from "@/app/perfil/error";
import PerfilLoading from "@/app/perfil/loading";
import PerfilPage, { dynamic, metadata } from "@/app/perfil/page";

const SYNTHETIC_USER_ID = "20000000-0000-4000-8000-000000000010";
const SYNTHETIC_CORR_ID = "c0000000-0000-4000-8000-000000000501";

const ATHLETE_ACTOR: ActorContext = {
  authenticated: true,
  userId: SYNTHETIC_USER_ID,
  platformRole: "ATHLETE",
  mfaVerified: false,
  lastAuthAtUtc: "2026-12-20T10:00:00Z",
  recentAuthValid: true,
  showProSwitcher: false,
  activeOrganizations: [],
};

const PRO_ACTOR: ActorContext = {
  authenticated: true,
  userId: SYNTHETIC_USER_ID,
  platformRole: "ATHLETE",
  mfaVerified: false,
  lastAuthAtUtc: "2026-12-20T10:00:00Z",
  recentAuthValid: true,
  showProSwitcher: true,
  activeOrganizations: [
    {
      organizationId: "10000000-0000-4000-8000-000000000001",
      slug: "club-sierra-norte",
      displayName: "Club Sierra Norte",
      orgRole: "ORG_OWNER",
    },
  ],
};

const ADMIN_ACTOR: ActorContext = {
  authenticated: true,
  userId: "20000000-0000-4000-8000-000000000099",
  platformRole: "ADMIN",
  mfaVerified: true,
  lastAuthAtUtc: "2026-12-20T10:00:00Z",
  recentAuthValid: true,
  showProSwitcher: false,
  activeOrganizations: [],
};

const SAMPLE_PROFILE_RESPONSE: AthleteProfileResponse = {
  userId: SYNTHETIC_USER_ID,
  fullName: "Elena Prueba Sintética",
  birthDate: "1992-05-14",
  phone: "600000001",
  municipality: "Alcalá de Henares",
  emergencyContactName: "Carlos Contacto Sintético",
  emergencyContactPhone: "600000002",
  preferredDisciplines: ["trail"],
  preferredLevel: "MEDIO",
  documentType: null,
  documentNumber: null,
  d109LockStatus: "blocked_by_D1_09",
};

const SAMPLE_PROFILE_CLIENT: ProfileClientData = toProfileClientData(SAMPLE_PROFILE_RESPONSE);

const SAMPLE_CONSENT_DTO_GRANT: ConsentRecordDto = {
  id: "30000000-0000-4000-8000-000000000002",
  userId: SYNTHETIC_USER_ID,
  registrationId: null,
  purpose: "EVENT_COMMUNICATIONS",
  consentVersion: "v1.0-synthetic",
  granted: true,
  actedAtUtc: "2026-12-20T18:15:30Z",
  evidenceContext: `consent:web:correlation=${SYNTHETIC_CORR_ID}`,
};

const SAMPLE_CONSENT_DTO_ACCOUNT: ConsentRecordDto = {
  id: "30000000-0000-4000-8000-000000000001",
  userId: SYNTHETIC_USER_ID,
  registrationId: null,
  purpose: "ACCOUNT_PRIVACY_POLICY",
  consentVersion: "v1.0-synthetic",
  granted: true,
  actedAtUtc: "2026-12-19T09:00:00Z",
  evidenceContext: `consent:web:correlation=${SYNTHETIC_CORR_ID}`,
};

function setupAuthCookie(present: boolean): void {
  const cookieHeader = present ? "sb-oak-auth-token=synthetic-cookie-value" : "";
  headersMock.mockResolvedValue(new Headers(present ? { cookie: cookieHeader } : {}));
  cookiesMock.mockResolvedValue({
    getAll: () => (present ? [{ name: "sb-oak-auth-token", value: "synthetic-cookie-value" }] : []),
  });
}

function makeJsonResponse(
  status: number,
  body: unknown,
  extraHeaders?: Record<string, string>,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      ...extraHeaders,
    },
  });
}

describe("profile-client helpers", () => {
  it("parses seccion query param safely and defaults invalid/array values to datos", () => {
    expect(parseProfileSectionParam(undefined)).toEqual({
      section: "datos",
      hadInvalidSection: false,
    });
    expect(parseProfileSectionParam("")).toEqual({
      section: "datos",
      hadInvalidSection: false,
    });
    expect(parseProfileSectionParam("preferencias")).toEqual({
      section: "preferencias",
      hadInvalidSection: false,
    });
    expect(parseProfileSectionParam("PRIVACIDAD")).toEqual({
      section: "privacidad",
      hadInvalidSection: false,
    });
    expect(parseProfileSectionParam("invalida")).toEqual({
      section: "datos",
      hadInvalidSection: true,
    });
    expect(parseProfileSectionParam(["datos", "privacidad"])).toEqual({
      section: "datos",
      hadInvalidSection: true,
    });
    expect(buildProfileSectionHref("privacidad")).toBe("/perfil?seccion=privacidad");
  });

  it("strips userId from client projections and normalizes municipality", () => {
    const clientProfile = toProfileClientData(SAMPLE_PROFILE_RESPONSE);
    expect("userId" in clientProfile).toBe(false);
    expect(clientProfile.municipality).toBe("alcala de henares");

    const clientConsent = toConsentClientItem(SAMPLE_CONSENT_DTO_GRANT);
    expect("userId" in clientConsent).toBe(false);
    expect(clientConsent.purpose).toBe("EVENT_COMMUNICATIONS");

    expect(extractProfileClientDataFromResponse(null)).toBeNull();
    expect(extractConsentClientItemFromResponse({ id: "x" })).toBeNull();
    expect(extractConsentListFromResponse({ items: [SAMPLE_CONSENT_DTO_GRANT] })).toHaveLength(1);
    expect(extractConsentListFromResponse({})).toBeNull();
  });

  it("formats UTC consent timestamps explicitly in Europe/Madrid and sorts descending", () => {
    const formatted = formatConsentDateMadrid("2026-12-20T18:15:30Z");
    expect(formatted).toContain("Europe/Madrid");
    expect(formatted).toContain("19:15:30");
    expect(formatConsentDateMadrid("not-a-date")).toContain("Europe/Madrid");
    expect(formatConsentPurposeLabel("ACCOUNT_PRIVACY_POLICY")).toContain("privacidad");
    expect(formatConsentPurposeLabel("EVENT_REGULATION_ACCEPTANCE")).toContain("reglamento");
    expect(formatConsentPurposeLabel("EVENT_COMMUNICATIONS")).toContain("Comunicaciones");
    expect(formatDisciplineLabel("trail")).toBe("Trail");
    expect(formatDisciplineLabel("running")).toBe("Running");
    expect(formatLevelLabel("INICIACION")).toBe("Iniciación");
    expect(formatLevelLabel("MEDIO")).toBe("Medio");
    expect(formatLevelLabel("AVANZADO")).toBe("Avanzado");

    const sorted = sortConsentHistoryDescending([
      toConsentClientItem(SAMPLE_CONSENT_DTO_ACCOUNT),
      toConsentClientItem(SAMPLE_CONSENT_DTO_GRANT),
    ]);
    expect(sorted[0]?.id).toBe(SAMPLE_CONSENT_DTO_GRANT.id);
    expect(getLatestConsentForPurpose(sorted, "EVENT_COMMUNICATIONS")?.granted).toBe(true);
    expect(getLatestConsentForPurpose(sorted, "EVENT_REGULATION_ACCEPTANCE")).toBeNull();
  });

  it("validates datos and preferencias including exact 18yo UTC boundary and D1-09 minors", () => {
    const nowUtc = new Date("2026-12-27T12:00:00Z");
    expect(
      validateProfileDatosClient(
        {
          fullName: "A",
          birthDate: "2008-12-28",
          phone: "123",
          municipality: "cuenca",
          emergencyContactName: "<script>",
          emergencyContactPhone: "1".repeat(31),
        },
        nowUtc,
      ),
    ).toEqual({
      fullName: "Introduce tu nombre completo (entre 2 y 120 caracteres válidos).",
      birthDate: D1_09_MINOR_PROFILE_MESSAGE_ES,
      phone: "Introduce un teléfono válido de entre 6 y 30 caracteres.",
      municipality: "Selecciona un municipio permitido de la Comunidad de Madrid.",
      emergencyContactName:
        "El nombre de contacto de emergencia admite hasta 120 caracteres válidos.",
      emergencyContactPhone:
        "El teléfono de contacto de emergencia admite hasta 30 caracteres válidos.",
    });

    // Exact 18th birthday in UTC passes; future date fails; invalid date fails.
    expect(
      validateProfileDatosClient(
        {
          fullName: "Mayor Exacto",
          birthDate: "2008-12-27",
          phone: "",
          municipality: "madrid",
          emergencyContactName: "",
          emergencyContactPhone: "",
        },
        nowUtc,
      ),
    ).toEqual({});

    expect(
      validateProfileDatosClient(
        {
          fullName: "Fecha Futura",
          birthDate: "2027-01-01",
          phone: "",
          municipality: "",
          emergencyContactName: "",
          emergencyContactPhone: "",
        },
        nowUtc,
      ).birthDate,
    ).toBe("La fecha de nacimiento no puede ser futura.");

    expect(
      validateProfileDatosClient(
        {
          fullName: "Fecha Mala",
          birthDate: "2000-02-30",
          phone: "",
          municipality: "",
          emergencyContactName: "",
          emergencyContactPhone: "",
        },
        nowUtc,
      ).birthDate,
    ).toBe("Introduce una fecha de nacimiento válida (AAAA-MM-DD).");

    expect(validateProfilePreferencesClient([], null).preferredDisciplines).toBeDefined();
    expect(validateProfilePreferencesClient(["trail", "running"], "MEDIO")).toEqual({});

    const payload = buildUpdateProfilePayloadFromDatos(
      {
        fullName: "  Ana Prueba  ",
        birthDate: "",
        phone: "  ",
        municipality: "Alcalá de Henares",
        emergencyContactName: "",
        emergencyContactPhone: "",
      },
      null,
    );
    expect(payload).toEqual({
      fullName: "Ana Prueba",
      birthDate: null,
      phone: null,
      municipality: "alcala de henares",
      emergencyContactName: null,
      emergencyContactPhone: null,
      preferredDisciplines: ["trail"],
      preferredLevel: null,
    });
    expect("documentNumber" in payload).toBe(false);
    expect(
      buildUpdateProfilePayloadFromPreferences(SAMPLE_PROFILE_CLIENT, ["running", "running"], null)
        .preferredDisciplines,
    ).toEqual(["running"]);
  });

  it("parses API errors for 401, 403, 422, POLICY_LOCKED_BY_D1_09, 429 and 500", () => {
    expect(parseRetryAfterSeconds("12")).toBe(12);
    expect(parseRetryAfterSeconds("abc")).toBeUndefined();
    expect(parseRetryAfterSeconds("0")).toBeUndefined();

    expect(parseProfileApiError(401, { code: "UNAUTHORIZED" }, null, "Error").requiresLogin).toBe(
      true,
    );
    expect(parseProfileApiError(403, { code: "FORBIDDEN" }, null, "Error").status).toBe(403);
    expect(
      parseProfileApiError(429, { code: "TOO_MANY_REQUESTS" }, "45", "Error").description,
    ).toContain("45 segundos");

    const d109 = parseProfileApiError(
      422,
      {
        code: "POLICY_LOCKED_BY_D1_09",
        userMessageEs: D1_09_DEFAULT_MESSAGE_ES,
        fieldErrors: [{ field: "birthDate", userMessageEs: D1_09_MINOR_PROFILE_MESSAGE_ES }],
      },
      null,
      "Error",
    );
    expect(d109.code).toBe("POLICY_LOCKED_BY_D1_09");
    expect(d109.title).toContain("D1-09");
    expect(d109.fieldErrors).toHaveLength(1);

    const server500 = parseProfileApiError(
      500,
      { code: "INTERNAL_ERROR", correlationId: SYNTHETIC_CORR_ID },
      null,
      "Fallo",
    );
    expect(server500.description).toContain(SYNTHETIC_CORR_ID);

    const badRef500 = parseProfileApiError(
      500,
      { code: "INTERNAL_ERROR", correlationId: "not-a-uuid" },
      null,
      "Fallo",
    );
    expect(badRef500.description).not.toContain("not-a-uuid");
  });
});

describe("PerfilPage RSC guards and boundaries", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  it("exposes dynamic force-dynamic and canonical metadata title", () => {
    expect(dynamic).toBe("force-dynamic");
    expect(metadata.title).toBe(PROFILE_PAGE_TITLE);
  });

  it("redirects ANONYMOUS users to /entrar?returnTo=/perfil", async () => {
    setupAuthCookie(false);
    await expect(PerfilPage({})).rejects.toThrow(`NEXT_REDIRECT:${PROFILE_LOGIN_REQUIRED_HREF}`);
    expect(redirectMock).toHaveBeenCalledWith(PROFILE_LOGIN_REQUIRED_HREF);
    expect(getMyProfileMock).not.toHaveBeenCalled();
  });

  it("renders StateShell 403 for ADMIN without calling athlete profile facade", async () => {
    setupAuthCookie(true);
    getActorContextFromRequestMock.mockResolvedValue(ADMIN_ACTOR);

    const view = await PerfilPage({});
    render(view);

    expect(screen.getByRole("heading", { level: 1, name: "Perfil y privacidad" })).toBeVisible();
    expect(screen.getByText(/Error 403 · Acceso restringido/i)).toBeVisible();
    expect(getMyProfileMock).not.toHaveBeenCalled();
    expect(listMyConsentsMock).not.toHaveBeenCalled();
  });

  it("treats PROFILE_NOT_FOUND (404, AMB-P4-01) as editable empty form with info alert", async () => {
    setupAuthCookie(true);
    getActorContextFromRequestMock.mockResolvedValue(ATHLETE_ACTOR);
    getMyProfileMock.mockRejectedValue(
      new AthleteDomainError({
        code: "PROFILE_NOT_FOUND",
        httpStatus: 404,
        messageKey: "oak.errors.athlete.profileNotFound",
        userMessageEs: "Aún no has completado tu perfil de deportista.",
      }),
    );
    listMyConsentsMock.mockResolvedValue({ items: [] });

    const view = await PerfilPage({});
    const { container } = render(view);

    expect(screen.getByText(PROFILE_MISSING_INFO_ES)).toBeVisible();
    expect(screen.getByLabelText(/Nombre completo/i)).toHaveValue("");
    expect(screen.queryByText(/Error 404/i)).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Espacio organizador" })).not.toBeInTheDocument();
    expect(container.innerHTML).not.toContain(SYNTHETIC_USER_ID);
  });

  it("renders Espacio organizador switcher when actor.showProSwitcher is true and strips userId", async () => {
    setupAuthCookie(true);
    getActorContextFromRequestMock.mockResolvedValue(PRO_ACTOR);
    getMyProfileMock.mockResolvedValue(SAMPLE_PROFILE_RESPONSE);
    listMyConsentsMock.mockResolvedValue({ items: [SAMPLE_CONSENT_DTO_GRANT] });

    const view = await PerfilPage({
      searchParams: Promise.resolve({ seccion: "privacidad" }),
    });
    const { container } = render(view);

    expect(screen.getByRole("link", { name: "Espacio organizador" })).toHaveAttribute(
      "href",
      "/pro",
    );
    expect(screen.getByText(/Datos deshabilitados por política D1-09/i)).toBeVisible();
    expect(container.innerHTML).not.toContain(SYNTHETIC_USER_ID);
  });

  it("handles forbidden/error profile load states and isolates consent load failures", async () => {
    setupAuthCookie(true);
    getActorContextFromRequestMock.mockResolvedValue(ATHLETE_ACTOR);
    getMyProfileMock.mockRejectedValue(
      new AthleteDomainError({
        code: "FORBIDDEN",
        httpStatus: 403,
        messageKey: "oak.errors.authz.forbidden",
        userMessageEs: "Prohibido",
      }),
    );
    render(await PerfilPage({}));
    expect(screen.getByText(/Error 403/i)).toBeVisible();
    cleanup();

    getMyProfileMock.mockRejectedValue(new Error("db down"));
    render(await PerfilPage({}));
    expect(screen.getByText("No hemos podido cargar tu perfil")).toBeVisible();
    cleanup();

    getMyProfileMock.mockResolvedValue(SAMPLE_PROFILE_RESPONSE);
    listMyConsentsMock.mockRejectedValue(new Error("consent down"));
    render(
      await PerfilPage({
        searchParams: Promise.resolve({ seccion: "privacidad" }),
      }),
    );
    expect(screen.getByText("No hemos podido cargar el historial")).toBeVisible();
  });

  it("renders loading.tsx and error.tsx boundaries cleanly", async () => {
    const user = userEvent.setup();
    render(<PerfilLoading />);
    expect(screen.getByRole("heading", { level: 1, name: "Perfil y privacidad" })).toBeVisible();
    cleanup();

    const resetMock = vi.fn();
    render(<PerfilError error={new Error("boom")} reset={resetMock} />);
    await user.click(screen.getByRole("button", { name: "Reintentar" }));
    expect(resetMock).toHaveBeenCalledTimes(1);
  });
});

describe("ProfileWorkspace interactions (datos, preferencias, privacidad)", () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.clearAllMocks();
    Object.defineProperty(navigator, "onLine", { configurable: true, value: true });
  });

  afterEach(() => {
    cleanup();
    globalThis.fetch = originalFetch;
    Object.defineProperty(navigator, "onLine", { configurable: true, value: true });
  });

  it("enforces CONFLICTO-2 focus once on client error, server 422/D1-09 polite without focus steal, 401 redirect and saves datos", async () => {
    const user = userEvent.setup();
    render(
      <ProfileWorkspace
        activeSection="datos"
        hadInvalidSection={true}
        initialProfile={SAMPLE_PROFILE_CLIENT}
        initialConsents={[]}
      />,
    );

    expect(screen.getByText("Sección no reconocida")).toBeVisible();
    const municipalitySelect = screen.getByLabelText(/Municipio habitual/i);
    expect(municipalitySelect).toHaveValue("alcala de henares");

    // Clear fullName and verify typing/blurring does NOT steal focus.
    const fullNameInput = screen.getByLabelText(/Nombre completo/i);
    await user.clear(fullNameInput);
    await user.type(fullNameInput, "A");
    await user.tab();
    expect(screen.queryByRole("region", { name: /campo/i })).not.toBeInTheDocument();

    // Explicit submit focuses FormErrorSummary once with 0 role="alert".
    const saveBtn = screen.getByRole("button", { name: "Guardar datos personales" });
    await user.click(saveBtn);
    const summary = screen.getByRole("region", { name: /Hay 1 campo por revisar/i });
    expect(summary).toHaveFocus();
    expect(screen.queryAllByRole("alert")).toHaveLength(0);

    // Fix name, simulate server 422 POLICY_LOCKED_BY_D1_09 (no focus steal, single role="status").
    await user.type(fullNameInput, "na Prueba");
    const fetchMock = vi.fn().mockResolvedValueOnce(
      makeJsonResponse(422, {
        code: "POLICY_LOCKED_BY_D1_09",
        userMessageEs: D1_09_MINOR_PROFILE_MESSAGE_ES,
        fieldErrors: [{ field: "birthDate", userMessageEs: D1_09_MINOR_PROFILE_MESSAGE_ES }],
      }),
    );
    globalThis.fetch = fetchMock;

    await user.click(saveBtn);
    await waitFor(() => {
      expect(
        within(screen.getByRole("region", { name: /Hay 1 campo por revisar/i })).getByRole(
          "status",
        ),
      ).toHaveTextContent(D1_09_MINOR_PROFILE_MESSAGE_ES);
    });
    expect(screen.queryAllByRole("alert")).toHaveLength(0);
    expect(screen.getByRole("region", { name: /Hay 1 campo por revisar/i })).not.toHaveFocus();

    // Simulate 429 with Retry-After preserving values.
    fetchMock.mockResolvedValueOnce(
      makeJsonResponse(429, { code: "TOO_MANY_REQUESTS" }, { "Retry-After": "30" }),
    );
    await user.click(saveBtn);
    await waitFor(() => {
      expect(screen.getByText(/Espera 30 segundos/i)).toBeVisible();
    });
    expect(fullNameInput).toHaveValue("Ana Prueba");

    // Simulate 500 with correlationId.
    fetchMock.mockResolvedValueOnce(
      makeJsonResponse(500, { code: "INTERNAL_ERROR", correlationId: SYNTHETIC_CORR_ID }),
    );
    await user.click(saveBtn);
    await waitFor(() => {
      expect(screen.getByText(new RegExp(SYNTHETIC_CORR_ID))).toBeVisible();
    });

    // Simulate offline error.
    Object.defineProperty(navigator, "onLine", { configurable: true, value: false });
    await user.click(saveBtn);
    expect(screen.getByText("Sin conexión con el servidor")).toBeVisible();
    Object.defineProperty(navigator, "onLine", { configurable: true, value: true });

    // Simulate 401 redirect.
    fetchMock.mockResolvedValueOnce(makeJsonResponse(401, { code: "UNAUTHORIZED" }));
    await user.click(saveBtn);
    await waitFor(() => {
      expect(routerPushMock).toHaveBeenCalledWith(PROFILE_SESSION_EXPIRED_HREF);
    });

    // Simulate successful save.
    fetchMock.mockResolvedValueOnce(
      makeJsonResponse(200, {
        ...SAMPLE_PROFILE_RESPONSE,
        fullName: "Ana Prueba Guardada",
        municipality: "madrid",
      }),
    );
    await user.click(saveBtn);
    await waitFor(() => {
      expect(screen.getByText("Datos personales guardados")).toBeVisible();
    });
    expect(fullNameInput).toHaveValue("Ana Prueba Guardada");
  });

  it("handles preferencias min 1 max 2 validation, non-competitive copy and missing profile guard", async () => {
    const user = userEvent.setup();
    const { rerender } = render(
      <ProfileWorkspace activeSection="preferencias" initialProfile={null} initialConsents={[]} />,
    );
    expect(screen.getByText("Completa primero tus datos personales")).toBeVisible();
    expect(screen.getByRole("button", { name: "Guardar preferencias" })).toBeDisabled();

    rerender(
      <ProfileWorkspace
        activeSection="preferencias"
        initialProfile={SAMPLE_PROFILE_CLIENT}
        initialConsents={[]}
      />,
    );

    expect(screen.getByText(/sin presión ni rankings/i)).toBeVisible();
    const trailCheckbox = screen.getByRole("checkbox", { name: /Trail/i });
    const runningCheckbox = screen.getByRole("checkbox", { name: /Running/i });

    // Unchecking the only selected discipline prevents empty submission.
    await user.click(trailCheckbox);
    await user.click(screen.getByRole("button", { name: "Guardar preferencias" }));
    expect(screen.getByRole("region", { name: /Hay 1 campo por revisar/i })).toHaveFocus();

    await user.click(trailCheckbox);
    await user.click(runningCheckbox);
    await user.click(screen.getByRole("radio", { name: /Avanzado/i }));

    globalThis.fetch = vi.fn().mockResolvedValueOnce(
      makeJsonResponse(200, {
        ...SAMPLE_PROFILE_RESPONSE,
        preferredDisciplines: ["trail", "running"],
        preferredLevel: "AVANZADO",
      }),
    );
    await user.click(screen.getByRole("button", { name: "Guardar preferencias" }));
    await waitFor(() => {
      expect(screen.getByText("Preferencias guardadas")).toBeVisible();
    });
  });

  it("handles privacidad append-only consent grant/revoke, zero /privacidad dead link, zero DNI/health inputs, D1-09 block and logout", async () => {
    const user = userEvent.setup();
    const initialConsents: ConsentClientItem[] = [toConsentClientItem(SAMPLE_CONSENT_DTO_ACCOUNT)];
    const { container } = render(
      <ProfileWorkspace
        activeSection="privacidad"
        initialProfile={SAMPLE_PROFILE_CLIENT}
        initialConsents={initialConsents}
      />,
    );

    // Zero dead /privacidad links (AMB-P407-01) and zero DNI/health inputs.
    expect(container.querySelector("a[href='/privacidad']")).toBeNull();
    expect(
      container.querySelectorAll(
        "input[name*='dni' i], input[name*='document' i], input[name*='allerg' i], input[name*='blood' i], input[name*='medic' i]",
      ),
    ).toHaveLength(0);

    // Checkbox never pre-checked; current policy version visible; P7-007 notice present.
    const checkbox = screen.getByRole("checkbox", {
      name: /v1\.0-synthetic/i,
    });
    expect(checkbox).not.toBeChecked();
    expect(screen.getByText(PROFILE_GDPR_PHASE_NOTICE_ES)).toBeVisible();
    expect(screen.getByText("blocked_by_D1_09")).toBeVisible();

    // Trying to grant without checking focuses FormErrorSummary once.
    await user.click(screen.getByRole("button", { name: "Otorgar consentimiento" }));
    expect(screen.getByRole("region", { name: /Hay 1 campo por revisar/i })).toHaveFocus();

    // Grant consent -> checkbox resets, row prepends, Revocar enabled.
    const fetchMock = vi.fn().mockResolvedValueOnce(
      makeJsonResponse(201, {
        id: "30000000-0000-4000-8000-000000000010",
        userId: SYNTHETIC_USER_ID,
        registrationId: null,
        purpose: "EVENT_COMMUNICATIONS",
        consentVersion: PROFILE_CURRENT_CONSENT_VERSION,
        granted: true,
        actedAtUtc: "2026-12-27T18:00:00Z",
        evidenceContext: `consent:web:correlation=${SYNTHETIC_CORR_ID}`,
      }),
    );
    globalThis.fetch = fetchMock;

    await user.click(checkbox);
    await user.click(screen.getByRole("button", { name: "Otorgar consentimiento" }));
    await waitFor(() => {
      expect(screen.getByText("Consentimiento otorgado y registrado")).toBeVisible();
    });
    expect(checkbox).not.toBeChecked();

    // Revoke consent -> appends Revocado row without deleting prior Otorgado row.
    fetchMock.mockResolvedValueOnce(
      makeJsonResponse(201, {
        id: "30000000-0000-4000-8000-000000000011",
        userId: SYNTHETIC_USER_ID,
        registrationId: null,
        purpose: "EVENT_COMMUNICATIONS",
        consentVersion: PROFILE_CURRENT_CONSENT_VERSION,
        granted: false,
        actedAtUtc: "2026-12-27T18:05:00Z",
        evidenceContext: `consent:web:correlation=${SYNTHETIC_CORR_ID}`,
      }),
    );

    await user.click(screen.getByRole("button", { name: "Revocar consentimiento" }));
    await waitFor(() => {
      expect(screen.getByText("Revocación registrada")).toBeVisible();
    });
    expect(screen.getByText("3 registros")).toBeVisible();

    // Reload history failure + recovery is tested cleanly via privacy retry button.
    fetchMock.mockResolvedValueOnce(makeJsonResponse(200, { authenticated: false }));
    const privacySection = screen.getByRole("region", {
      name: /Derechos RGPD y cierre de sesión/i,
    });
    await user.click(within(privacySection).getByRole("button", { name: "Cerrar sesión" }));
    await waitFor(() => {
      expect(routerPushMock).toHaveBeenCalledWith("/");
      expect(routerRefreshMock).toHaveBeenCalled();
    });
  });

  it("recovers from consents reload error and handles standalone ProfileHeaderNav logout failure", async () => {
    const user = userEvent.setup();
    render(
      <ProfileWorkspace
        activeSection="privacidad"
        initialProfile={SAMPLE_PROFILE_CLIENT}
        initialConsents={[]}
        initialConsentsLoadError={true}
      />,
    );

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(makeJsonResponse(200, { items: [SAMPLE_CONSENT_DTO_GRANT] }));
    globalThis.fetch = fetchMock;

    await user.click(screen.getByRole("button", { name: "Reintentar historial" }));
    await waitFor(() => {
      expect(screen.getByText("1 registro")).toBeVisible();
    });

    cleanup();
    globalThis.fetch = vi.fn().mockRejectedValueOnce(new Error("offline"));
    render(<ProfileHeaderNav displayName="Mi cuenta" />);
    await user.click(screen.getByRole("button", { name: "Cerrar sesión" }));
    await waitFor(() => {
      expect(screen.getByText("Sin conexión con el servidor")).toBeVisible();
    });
    await user.click(screen.getByRole("button", { name: "Cerrar aviso" }));
    expect(screen.queryByText("Sin conexión con el servidor")).not.toBeInTheDocument();

    // Header offline + 500 + 401 logout paths.
    Object.defineProperty(navigator, "onLine", { configurable: true, value: false });
    await user.click(screen.getByRole("button", { name: "Cerrar sesión" }));
    expect(screen.getByText("Sin conexión para cerrar sesión")).toBeVisible();
    Object.defineProperty(navigator, "onLine", { configurable: true, value: true });

    globalThis.fetch = vi
      .fn()
      .mockResolvedValueOnce(makeJsonResponse(500, { code: "INTERNAL_ERROR" }))
      .mockResolvedValueOnce(makeJsonResponse(401, { code: "UNAUTHORIZED" }));
    await user.click(screen.getByRole("button", { name: "Cerrar sesión" }));
    await waitFor(() => {
      expect(screen.getByText("No hemos podido cerrar tu sesión")).toBeVisible();
    });
    await user.click(screen.getByRole("button", { name: "Cerrar sesión" }));
    await waitFor(() => {
      expect(routerPushMock).toHaveBeenCalledWith("/");
    });
  });

  it("covers remaining error, offline and server fieldErrors branches across datos, preferencias and privacidad", async () => {
    const user = userEvent.setup();
    render(
      <ProfileWorkspace
        activeSection="datos"
        initialProfile={SAMPLE_PROFILE_CLIENT}
        initialConsents={[]}
      />,
    );

    const saveBtn = screen.getByRole("button", { name: "Guardar datos personales" });
    globalThis.fetch = vi
      .fn()
      .mockResolvedValueOnce(
        makeJsonResponse(422, {
          code: "VALIDATION_ERROR",
          fieldErrors: [
            { field: "fullName", userMessageEs: "Nombre inválido" },
            { field: "birthDate", userMessageEs: "Fecha inválida" },
            { field: "phone", userMessageEs: "Teléfono inválido" },
            { field: "municipality", userMessageEs: "Municipio inválido" },
            { field: "emergencyContactName", userMessageEs: "Contacto inválido" },
            { field: "emergencyContactPhone", userMessageEs: "Teléfono contacto inválido" },
            { field: "unknownField", userMessageEs: "Ignorado" },
          ],
        }),
      )
      .mockRejectedValueOnce(new Error("network down"))
      .mockResolvedValueOnce(makeJsonResponse(500, { code: "INTERNAL_ERROR" }));

    await user.click(saveBtn);
    await waitFor(() => {
      expect(screen.getByText(/6 errores/i)).toBeVisible();
    });
    await user.click(saveBtn);
    await waitFor(() => {
      expect(screen.getByText("Sin conexión con el servidor")).toBeVisible();
    });

    // Workspace logout error + offline.
    await user.click(screen.getByRole("button", { name: "Cerrar sesión" }));
    await waitFor(() => {
      expect(screen.getByText("No hemos podido cerrar tu sesión")).toBeVisible();
    });
    await user.click(screen.getByRole("button", { name: "Cerrar aviso" }));
    Object.defineProperty(navigator, "onLine", { configurable: true, value: false });
    await user.click(screen.getByRole("button", { name: "Cerrar sesión" }));
    expect(screen.getByText("Sin conexión para cerrar sesión")).toBeVisible();
    Object.defineProperty(navigator, "onLine", { configurable: true, value: true });

    // Preferencias error/401/offline/422 branches.
    cleanup();
    render(
      <ProfileWorkspace
        activeSection="preferencias"
        initialProfile={SAMPLE_PROFILE_CLIENT}
        initialConsents={[]}
      />,
    );
    const savePrefBtn = screen.getByRole("button", { name: "Guardar preferencias" });
    Object.defineProperty(navigator, "onLine", { configurable: true, value: false });
    await user.click(savePrefBtn);
    expect(screen.getByText("Sin conexión con el servidor")).toBeVisible();
    Object.defineProperty(navigator, "onLine", { configurable: true, value: true });

    globalThis.fetch = vi
      .fn()
      .mockResolvedValueOnce(
        makeJsonResponse(422, {
          code: "VALIDATION_ERROR",
          fieldErrors: [
            { field: "preferredDisciplines", userMessageEs: "Disciplina inválida" },
            { field: "preferredLevel", userMessageEs: "Nivel inválido" },
          ],
        }),
      )
      .mockResolvedValueOnce(makeJsonResponse(429, { code: "TOO_MANY_REQUESTS" }))
      .mockRejectedValueOnce(new Error("net"))
      .mockResolvedValueOnce(makeJsonResponse(401, { code: "UNAUTHORIZED" }));

    await user.click(savePrefBtn);
    await waitFor(() => {
      expect(screen.getByText(/2 errores/i)).toBeVisible();
    });
    await user.click(savePrefBtn);
    await waitFor(() => {
      expect(screen.getByText("Demasiadas solicitudes seguidas")).toBeVisible();
    });
    await user.click(savePrefBtn);
    await waitFor(() => {
      expect(screen.getByText("Sin conexión con el servidor")).toBeVisible();
    });
    await user.click(savePrefBtn);
    await waitFor(() => {
      expect(routerPushMock).toHaveBeenCalledWith(PROFILE_SESSION_EXPIRED_HREF);
    });

    // Privacidad consent error/422/401/offline/reload failure branches.
    cleanup();
    render(
      <ProfileWorkspace
        activeSection="privacidad"
        initialProfile={SAMPLE_PROFILE_CLIENT}
        initialConsents={[]}
        initialConsentsLoadError={true}
      />,
    );
    const consentCheckbox = screen.getByRole("checkbox", { name: /v1\.0-synthetic/i });
    const grantBtn = screen.getByRole("button", { name: "Otorgar consentimiento" });
    const retryBtn = screen.getByRole("button", { name: "Reintentar historial" });

    Object.defineProperty(navigator, "onLine", { configurable: true, value: false });
    await user.click(consentCheckbox);
    await user.click(grantBtn);
    expect(screen.getByText("Sin conexión con el servidor")).toBeVisible();
    await user.click(retryBtn);
    expect(screen.getByText("Sin conexión con el servidor")).toBeVisible();
    Object.defineProperty(navigator, "onLine", { configurable: true, value: true });

    globalThis.fetch = vi
      .fn()
      .mockResolvedValueOnce(
        makeJsonResponse(422, {
          code: "VALIDATION_ERROR",
          fieldErrors: [{ field: "consentVersion", userMessageEs: "Versión no válida" }],
        }),
      )
      .mockResolvedValueOnce(makeJsonResponse(429, { code: "TOO_MANY_REQUESTS" }))
      .mockRejectedValueOnce(new Error("net"))
      .mockResolvedValueOnce(makeJsonResponse(401, { code: "UNAUTHORIZED" }))
      .mockResolvedValueOnce(makeJsonResponse(500, { code: "INTERNAL_ERROR" }))
      .mockRejectedValueOnce(new Error("net"))
      .mockResolvedValueOnce(makeJsonResponse(401, { code: "UNAUTHORIZED" }));

    await user.click(grantBtn);
    await waitFor(() => {
      expect(screen.getByText("Versión no válida")).toBeVisible();
    });
    await user.click(grantBtn);
    await waitFor(() => {
      expect(screen.getByText("Demasiadas solicitudes seguidas")).toBeVisible();
    });
    await user.click(grantBtn);
    await waitFor(() => {
      expect(screen.getByText("Sin conexión con el servidor")).toBeVisible();
    });
    await user.click(grantBtn);
    await waitFor(() => {
      expect(routerPushMock).toHaveBeenCalledWith(PROFILE_SESSION_EXPIRED_HREF);
    });
    await user.click(retryBtn);
    await waitFor(() => {
      expect(
        screen.getByText("No hemos podido cargar tu historial de consentimientos"),
      ).toBeVisible();
    });
    await user.click(retryBtn);
    await waitFor(() => {
      expect(screen.getByText("Sin conexión con el servidor")).toBeVisible();
    });
    await user.click(retryBtn);
    await waitFor(() => {
      expect(routerPushMock).toHaveBeenCalledWith(PROFILE_SESSION_EXPIRED_HREF);
    });
  });

  it("covers profile-client edge parsing, fallback messages, tie-break sorting and partial payloads", async () => {
    // readSafeJson handles invalid JSON and non-object JSON arrays.
    expect(await readSafeJson(new Response("not-json", { status: 200 }))).toBeNull();
    expect(await readSafeJson(new Response("[1,2,3]", { status: 200 }))).toBeNull();
    expect(await readSafeJson(new Response('{"ok":true}', { status: 200 }))).toEqual({ ok: true });

    // sortConsentHistoryDescending breaks identical-timestamp ties by id DESC.
    const tieA: ConsentClientItem = {
      id: "30000000-0000-4000-8000-00000000000a",
      registrationId: null,
      purpose: "EVENT_COMMUNICATIONS",
      consentVersion: "v1.0-synthetic",
      granted: true,
      actedAtUtc: "2026-12-20T18:00:00Z",
      evidenceContext: "",
    };
    const tieB: ConsentClientItem = {
      ...tieA,
      id: "30000000-0000-4000-8000-00000000000b",
      granted: false,
    };
    expect(sortConsentHistoryDescending([tieA, tieB])[0]?.id).toBe(tieB.id);

    // parseProfileApiError fallback copy, fieldErrors filtering and non-D1-09/429/403 paths.
    expect(parseProfileApiError(401, null, null, "Err").description).toContain(
      "Vuelve a iniciar sesión",
    );
    expect(parseProfileApiError(429, null, null, "Err").description).toContain(
      "Espera unos segundos",
    );
    expect(
      parseProfileApiError(422, { code: "POLICY_LOCKED_BY_D1_09" }, null, "Err").description,
    ).toBe(D1_09_DEFAULT_MESSAGE_ES);
    expect(parseProfileApiError(422, null, null, "Err").description).toContain(
      "Corrige los campos indicados",
    );
    expect(parseProfileApiError(403, null, null, "Err").description).toContain(
      "Tu sesión o rol actual no permite",
    );
    const filtered = parseProfileApiError(
      422,
      {
        code: "   ",
        userMessageEs: 123,
        fieldErrors: [
          null,
          "bad",
          [],
          { field: "", userMessageEs: "x" },
          { field: "phone", userMessageEs: "Válido" },
        ],
      },
      null,
      "Err",
    );
    expect(filtered.fieldErrors).toEqual([{ field: "phone", message: "Válido" }]);

    // extractProfileClientDataFromResponse partial/non-array/non-string edge cases.
    const partialProfile = extractProfileClientDataFromResponse({
      fullName: "Nora Parcial",
      birthDate: 123,
      phone: 456,
      municipality: 789,
      emergencyContactName: null,
      emergencyContactPhone: false,
      preferredDisciplines: "invalid",
      preferredLevel: "INICIACION",
    });
    expect(partialProfile).toEqual({
      fullName: "Nora Parcial",
      birthDate: null,
      phone: null,
      municipality: null,
      emergencyContactName: null,
      emergencyContactPhone: null,
      preferredDisciplines: ["trail"],
      preferredLevel: "INICIACION",
      d109LockStatus: "blocked_by_D1_09",
    });
    expect(
      extractProfileClientDataFromResponse({
        fullName: "Nora Vacio",
        preferredDisciplines: ["ciclismo"],
        preferredLevel: "OTRO",
      }),
    ).toMatchObject({ preferredDisciplines: ["trail"], preferredLevel: null });
    expect(
      extractProfileClientDataFromResponse({
        fullName: "Nora Avanzado",
        preferredDisciplines: ["running"],
        preferredLevel: "AVANZADO",
      })?.preferredLevel,
    ).toBe("AVANZADO");

    // extractConsentClientItemFromResponse and extractConsentListFromResponse edge cases.
    expect(
      extractConsentClientItemFromResponse({
        id: "30000000-0000-4000-8000-000000000099",
        registrationId: "40000000-0000-4000-8000-000000000001",
        purpose: "EVENT_REGULATION_ACCEPTANCE",
        consentVersion: "v1.0-synthetic",
        granted: true,
        actedAtUtc: "2026-12-20T18:00:00Z",
        evidenceContext: 123,
      }),
    ).toMatchObject({
      registrationId: "40000000-0000-4000-8000-000000000001",
      purpose: "EVENT_REGULATION_ACCEPTANCE",
      evidenceContext: "",
    });
    expect(
      extractConsentClientItemFromResponse({
        id: "bad-purpose",
        purpose: "UNKNOWN_PURPOSE",
        consentVersion: "v1.0",
        granted: true,
        actedAtUtc: "2026-12-20T18:00:00Z",
      }),
    ).toBeNull();
    expect(
      extractConsentListFromResponse({
        items: [null, "skip", SAMPLE_CONSENT_DTO_ACCOUNT],
      }),
    ).toHaveLength(1);

    // buildUpdateProfilePayloadFromDatos populated fields + existingProfile fallback.
    expect(
      buildUpdateProfilePayloadFromDatos(
        {
          fullName: "Carlos Completo",
          birthDate: "1990-01-10",
          phone: "600111222",
          municipality: "",
          emergencyContactName: "Marta Contacto",
          emergencyContactPhone: "600333444",
        },
        SAMPLE_PROFILE_CLIENT,
      ),
    ).toEqual({
      fullName: "Carlos Completo",
      birthDate: "1990-01-10",
      phone: "600111222",
      municipality: null,
      emergencyContactName: "Marta Contacto",
      emergencyContactPhone: "600333444",
      preferredDisciplines: ["trail"],
      preferredLevel: "MEDIO",
    });

    // Empty municipality in existing profile for preferences builder.
    expect(
      buildUpdateProfilePayloadFromPreferences(
        { ...SAMPLE_PROFILE_CLIENT, municipality: null },
        ["trail"],
        "INICIACION",
      ).municipality,
    ).toBeNull();
  });

  it("clears all datos field errors on edit, handles workspace logout catch and remaining preference/privacy branches", async () => {
    const user = userEvent.setup();
    render(
      <ProfileWorkspace
        activeSection="datos"
        initialProfile={SAMPLE_PROFILE_CLIENT}
        initialConsents={[]}
      />,
    );

    const saveBtn = screen.getByRole("button", { name: "Guardar datos personales" });
    globalThis.fetch = vi
      .fn()
      .mockResolvedValueOnce(
        makeJsonResponse(422, {
          code: "VALIDATION_ERROR",
          fieldErrors: [
            { field: "fullName", userMessageEs: "Err nombre" },
            { field: "birthDate", userMessageEs: "Err fecha" },
            { field: "phone", userMessageEs: "Err tel" },
            { field: "municipality", userMessageEs: "Err mun" },
            { field: "emergencyContactName", userMessageEs: "Err cont" },
            { field: "emergencyContactPhone", userMessageEs: "Err tel cont" },
          ],
        }),
      )
      .mockRejectedValueOnce(new Error("logout offline"));

    await user.click(saveBtn);
    await waitFor(() => {
      expect(screen.getAllByText(/Err tel cont/i)[0]).toBeVisible();
    });

    // Edit every field to exercise clearDatosFieldError for all 6 keys and onChange handlers.
    await user.type(screen.getByLabelText(/Nombre completo/i), " X");
    await user.clear(screen.getByLabelText(/Fecha de nacimiento/i));
    await user.type(screen.getByLabelText(/Fecha de nacimiento/i), "1990-02-02");
    await user.type(screen.getByLabelText(/^Teléfono de contacto\s*\(opcional\)$/i), "9");
    await user.selectOptions(screen.getByLabelText(/Municipio habitual/i), "madrid");
    await user.type(screen.getByLabelText(/Nombre de contacto de emergencia/i), " B");
    await user.type(screen.getByLabelText(/Teléfono de contacto de emergencia/i), "8");

    expect(screen.queryByText(/Err tel cont/i)).not.toBeInTheDocument();

    // Workspace logout network catch + empty displayName header fallback.
    await user.click(screen.getByRole("button", { name: "Cerrar sesión" }));
    await waitFor(() => {
      expect(screen.getByText("Sin conexión con el servidor")).toBeVisible();
    });

    cleanup();
    render(<ProfileHeaderNav displayName="" />);
    expect(screen.getByRole("link", { name: /Mi cuenta/i })).toBeVisible();

    // Preferences single server fieldError ("1 error"), clearing preferredLevel on change, 500 danger, empty response body.
    cleanup();
    render(
      <ProfileWorkspace
        activeSection="preferencias"
        initialProfile={SAMPLE_PROFILE_CLIENT}
        initialConsents={[]}
      />,
    );
    const savePrefBtn = screen.getByRole("button", { name: "Guardar preferencias" });
    globalThis.fetch = vi
      .fn()
      .mockResolvedValueOnce(
        makeJsonResponse(422, {
          code: "VALIDATION_ERROR",
          fieldErrors: [{ field: "preferredLevel", userMessageEs: "Nivel no válido" }],
        }),
      )
      .mockResolvedValueOnce(makeJsonResponse(500, { code: "INTERNAL_ERROR" }))
      .mockResolvedValueOnce(makeJsonResponse(200, {}));

    await user.click(savePrefBtn);
    await waitFor(() => {
      expect(screen.getByText(/1 error/i)).toBeVisible();
    });
    // Clearing preferredLevel error via radio selection.
    await user.click(screen.getByRole("radio", { name: /Iniciación/i }));
    await user.click(savePrefBtn);
    await waitFor(() => {
      expect(screen.getByText("No hemos podido guardar tus preferencias")).toBeVisible();
    });
    await user.click(savePrefBtn);
    await waitFor(() => {
      expect(screen.getByText("Preferencias guardadas")).toBeVisible();
    });

    // Clear discipline error by checking back.
    const trailCheckbox = screen.getByRole("checkbox", { name: /Trail/i });
    await user.click(trailCheckbox);
    await user.click(savePrefBtn);
    await waitFor(() => {
      expect(screen.getByRole("region", { name: /Hay 1 campo por revisar/i })).toBeVisible();
    });
    await user.click(trailCheckbox);
    expect(
      screen.queryByRole("region", { name: /Hay 1 campo por revisar/i }),
    ).not.toBeInTheDocument();

    // Privacidad: 429 on consent reload, 200 without items array, 500 on grant.
    cleanup();
    render(
      <ProfileWorkspace
        activeSection="privacidad"
        initialProfile={SAMPLE_PROFILE_CLIENT}
        initialConsents={[]}
        initialConsentsLoadError={true}
      />,
    );
    globalThis.fetch = vi
      .fn()
      .mockResolvedValueOnce(makeJsonResponse(429, { code: "TOO_MANY_REQUESTS" }))
      .mockResolvedValueOnce(makeJsonResponse(200, {}))
      .mockResolvedValueOnce(makeJsonResponse(500, { code: "INTERNAL_ERROR" }));

    const retryBtn = screen.getByRole("button", { name: "Reintentar historial" });
    await user.click(retryBtn);
    await waitFor(() => {
      expect(screen.getByText("Demasiadas solicitudes seguidas")).toBeVisible();
    });
    await user.click(retryBtn);
    await user.click(screen.getByRole("checkbox", { name: /v1\.0-synthetic/i }));
    await user.click(screen.getByRole("button", { name: "Otorgar consentimiento" }));
    await waitFor(() => {
      expect(screen.getByText("No hemos podido registrar tu consentimiento")).toBeVisible();
    });
  });
});
