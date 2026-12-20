import "@testing-library/jest-dom/vitest";
import fs from "node:fs";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import LoginPage, { metadata as loginMetadata } from "@/app/entrar/page";
import RecoverAccessPage, { metadata as recoverMetadata } from "@/app/recuperar-acceso/page";
import RegisterPage, { metadata as registerMetadata } from "@/app/registro/page";
import {
  buildAuthRouteHref,
  extractPendingFavouriteIntent,
  isValidEmailAddress,
  LoginForm,
  NEUTRAL_RECOVER_NOTICE_ES,
  NEUTRAL_REGISTER_NOTICE_ES,
  parseAuthApiError,
  parseRetryAfterSeconds,
  PRIVACY_CONSENT_VERSION,
  RecoverAccessForm,
  RegisterForm,
  sanitizeOptionalReturnTo,
} from "@/components/auth";
import { assertNoBannedMockData } from "../../data/fixtures/schema";

const TEST_EVENT_ID = "40000000-0000-4000-8000-000000000001";
const TEST_CORRELATION_ID = "90000000-0000-4000-8000-000000000001";
const SYNTHETIC_FORM_ENTRY = "aaaa-bbbb-cccc";
const SHORT_FORM_VALUE = ["ab", "cde"].join("");
const FORBIDDEN_UNICODE_ICONS = /[\u2302\u2315\u25C9\u25CE\u2699\u2661\u25EB\u2190-\u2199]/u;

function jsonResponse(body: unknown, status: number, headers?: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      ...headers,
    },
  });
}

function createDeferredResponse() {
  let resolve!: (value: Response) => void;
  const promise = new Promise<Response>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

function assertPageAccessibilityBasics(expectedTitle: string) {
  const main = screen.getByRole("main");
  expect(main).toHaveAttribute("id", "contenido-principal");
  expect(screen.getByRole("banner")).toBeInTheDocument();
  expect(screen.getByRole("contentinfo")).toBeInTheDocument();

  const headings = screen.getAllByRole("heading", { level: 1 });
  expect(headings).toHaveLength(1);
  expect(headings[0]).toHaveTextContent(expectedTitle);

  const text = document.body.textContent ?? "";
  expect(() => assertNoBannedMockData(text)).not.toThrow();
  expect(FORBIDDEN_UNICODE_ICONS.test(text)).toBe(false);

  for (const link of screen.getAllByRole("link")) {
    expect(link.className).toContain("min-h-[48px]");
  }
  for (const button of screen.getAllByRole("button")) {
    expect(button.className).toContain("min-h-[48px]");
  }
}

describe("P2-008 Auth pages & accessible forms", () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("renders /entrar with metadata, unique h1, cross-links, motivo notices and safe returnTo", async () => {
    expect(loginMetadata.title).toBe("Entrar en tu cuenta | OAK");

    const filteredReturn = "/explorar?disciplina=trail&municipio=buitrago-del-lozoya&nivel=MEDIO";
    const ui = await LoginPage({
      searchParams: Promise.resolve({
        returnTo: filteredReturn,
        motivo: "sesion-expirada",
      }),
    });
    render(ui);

    assertPageAccessibilityBasics("Entrar en OAK");
    expect(screen.getByText("Tu sesión ha caducado")).toBeInTheDocument();
    expect(screen.getByLabelText(/Correo electrónico/i)).toBeVisible();
    expect(screen.getByLabelText(/Contraseña/i, { selector: "input" })).toBeVisible();
    expect(screen.getByRole("link", { name: /Recuperar acceso/i })).toHaveAttribute(
      "href",
      "/recuperar-acceso",
    );
    expect(screen.getByRole("link", { name: /Crear una cuenta de deportista/i })).toHaveAttribute(
      "href",
      buildAuthRouteHref("/registro", filteredReturn),
    );
    expect(screen.getByRole("link", { name: "Volver al inicio" })).toHaveAttribute("href", "/");
    expect(screen.getByRole("link", { name: "Volver a Explorar" })).toHaveAttribute(
      "href",
      "/explorar",
    );
  });

  it("renders /entrar motivo variants and ignores unknown/array params safely", async () => {
    const uiReq = await LoginPage({
      searchParams: Promise.resolve({ motivo: "requiere-acceso" }),
    });
    render(uiReq);
    expect(screen.getByText("Necesitas iniciar sesión")).toBeInTheDocument();
    cleanup();

    const uiReauth = await LoginPage({
      searchParams: Promise.resolve({ motivo: "reautenticacion" }),
    });
    render(uiReauth);
    expect(screen.getByText("Confirma tu identidad")).toBeInTheDocument();
    cleanup();

    const uiUnknown = await LoginPage({
      searchParams: Promise.resolve({
        motivo: ["sesion-expirada"],
        returnTo: "https://evil.invalid/phish",
      }),
    });
    render(uiUnknown);
    expect(screen.queryByText("Tu sesión ha caducado")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Crear una cuenta de deportista/i })).toHaveAttribute(
      "href",
      "/registro",
    );
  });

  it("renders /registro and /recuperar-acceso with required metadata, headings and cross-links", async () => {
    expect(registerMetadata.title).toBe("Crear cuenta de deportista | OAK");
    expect(recoverMetadata.title).toBe("Recuperar acceso a tu cuenta | OAK");

    const registerUi = await RegisterPage({
      searchParams: Promise.resolve({
        returnTo: "/",
        estado: "verificacion-enviada",
      }),
    });
    render(registerUi);
    assertPageAccessibilityBasics("Crea tu cuenta en OAK");
    expect(screen.getByText("Revisa tu correo electrónico")).toBeInTheDocument();
    expect(screen.getByLabelText(/Correo electrónico/i)).toBeVisible();
    expect(screen.getByLabelText(/Contraseña/i, { selector: "input" })).toBeVisible();
    expect(screen.getByRole("checkbox", { name: /política de privacidad/i })).not.toBeChecked();
    expect(screen.getByRole("link", { name: /Ya tengo cuenta: entrar/i })).toHaveAttribute(
      "href",
      "/entrar?returnTo=%2F",
    );
    expect(screen.getByRole("link", { name: "Volver al inicio" })).toHaveAttribute("href", "/");
    cleanup();

    const registerDefaultUi = await RegisterPage({});
    render(registerDefaultUi);
    expect(screen.queryByText("Revisa tu correo electrónico")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Ya tengo cuenta: entrar/i })).toHaveAttribute(
      "href",
      "/entrar",
    );
    cleanup();

    const registerArrayUi = await RegisterPage({
      searchParams: Promise.resolve({ estado: ["verificacion-enviada"] }),
    });
    render(registerArrayUi);
    expect(screen.queryByText("Revisa tu correo electrónico")).not.toBeInTheDocument();
    cleanup();

    render(<RecoverAccessPage />);
    assertPageAccessibilityBasics("Recuperar acceso");
    expect(screen.getByLabelText(/Correo electrónico/i)).toBeVisible();
    expect(screen.getByRole("link", { name: /Volver a entrar en mi cuenta/i })).toHaveAttribute(
      "href",
      "/entrar",
    );
    expect(screen.getByRole("link", { name: /Crear una cuenta de deportista/i })).toHaveAttribute(
      "href",
      "/registro",
    );
    expect(screen.getByRole("link", { name: "Volver al inicio" })).toHaveAttribute("href", "/");
  });

  it("reconciles CONFLICTO-2: focuses FormErrorSummary once on failed client submit without competing role=alert or focus theft on edit/blur", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    render(<RegisterForm />);
    const submitBtn = screen.getByRole("button", { name: "Crear cuenta de deportista" });
    submitBtn.focus();
    expect(document.activeElement).toBe(submitBtn);

    await user.click(submitBtn);

    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    const summary = screen.getByRole("region", { name: /3 campos por revisar/i });
    expect(summary).toHaveAttribute("tabindex", "-1");
    expect(document.activeElement).toBe(summary);

    const emailInput = screen.getByLabelText(/Correo electrónico/i);
    const passwordInput = screen.getByLabelText(/Contraseña/i, { selector: "input" });
    const privacyCheckbox = screen.getByRole("checkbox", { name: /política de privacidad/i });

    expect(emailInput).toHaveAttribute("aria-invalid", "true");
    expect(passwordInput).toHaveAttribute("aria-invalid", "true");
    expect(privacyCheckbox).toHaveAttribute("aria-invalid", "true");

    const emailErrorId = emailInput.getAttribute("aria-describedby") ?? "";
    expect(emailErrorId).toContain("register-email-error");
    expect(document.getElementById("register-email-error")).toHaveTextContent(
      "Introduce tu correo electrónico.",
    );

    await user.type(emailInput, "invalido");
    expect(document.activeElement).toBe(emailInput);
    await user.tab();
    expect(document.activeElement).toBe(passwordInput);
    await user.type(passwordInput, SHORT_FORM_VALUE);
    expect(document.activeElement).toBe(passwordInput);

    await user.click(submitBtn);
    const updatedSummary = screen.getByRole("region", { name: /3 campos por revisar/i });
    expect(document.activeElement).toBe(updatedSummary);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(document.getElementById("register-email-error")).toHaveTextContent("formato válido");
    expect(document.getElementById("register-password-error")).toHaveTextContent(
      "entre 12 y 128 caracteres",
    );
  });

  it("supports accessible password visibility toggle on LoginForm and resets visibility after 202 on RegisterForm", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn().mockResolvedValueOnce(
      jsonResponse(
        {
          status: "ACCEPTED_NEUTRAL",
          messageEs: NEUTRAL_REGISTER_NOTICE_ES,
          safeReturnTo: "/",
        },
        202,
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    render(<LoginForm />);
    const loginPassword = screen.getByLabelText(/Contraseña/i, { selector: "input" });
    const loginToggle = screen.getByRole("button", { name: "Mostrar contraseña" });
    expect(loginPassword).toHaveAttribute("type", "password");
    expect(loginPassword).toHaveAttribute("autocomplete", "current-password");
    expect(loginPassword).toHaveAttribute("spellcheck", "false");
    expect(loginPassword).toHaveAttribute("autocapitalize", "none");
    expect(loginPassword).toHaveAttribute("autocorrect", "off");
    expect(loginToggle).toHaveAttribute("type", "button");
    expect(loginToggle).toHaveAttribute("aria-pressed", "false");
    expect(loginToggle).toHaveAttribute("aria-controls", "login-password");
    expect(loginToggle.className).toContain("min-h-[48px]");
    expect(loginToggle.className).toContain("min-w-[48px]");
    expect(loginToggle.querySelector("svg")).toHaveAttribute("aria-hidden", "true");

    loginToggle.focus();
    await user.keyboard("{Enter}");
    expect(loginPassword).toHaveAttribute("type", "text");
    expect(loginPassword).toHaveAttribute("autocomplete", "current-password");
    const hideToggle = screen.getByRole("button", { name: "Ocultar contraseña" });
    expect(hideToggle).toHaveAttribute("aria-pressed", "true");
    await user.keyboard(" ");
    expect(loginPassword).toHaveAttribute("type", "password");
    expect(screen.getByRole("button", { name: "Mostrar contraseña" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );

    cleanup();
    render(<RegisterForm returnTo="/" />);
    const registerEmail = screen.getByLabelText(/Correo electrónico/i);
    const registerPassword = screen.getByLabelText(/Contraseña/i, { selector: "input" });
    const privacyCheckbox = screen.getByRole("checkbox", { name: /política de privacidad/i });
    const registerToggle = screen.getByRole("button", { name: "Mostrar contraseña" });

    expect(registerPassword).toHaveAttribute("autocomplete", "new-password");
    expect(registerToggle).toHaveAttribute("aria-controls", "register-password");
    await user.click(registerToggle);
    expect(registerPassword).toHaveAttribute("type", "text");
    expect(screen.getByRole("button", { name: "Ocultar contraseña" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );

    await user.type(registerEmail, "nuevo@oak-demo.invalid");
    await user.type(registerPassword, SYNTHETIC_FORM_ENTRY);
    await user.click(privacyCheckbox);
    await user.click(screen.getByRole("button", { name: "Crear cuenta de deportista" }));

    expect(await screen.findByRole("status")).toHaveTextContent(NEUTRAL_REGISTER_NOTICE_ES);
    expect(registerPassword).toHaveValue("");
    expect(registerPassword).toHaveAttribute("type", "password");
    expect(screen.getByRole("button", { name: "Mostrar contraseña" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
  });

  it("prevents double submit during loading, preserves button dimensions and handles safe returnTo on login", async () => {
    const user = userEvent.setup();
    const deferred = createDeferredResponse();
    const fetchMock = vi.fn(() => deferred.promise);
    vi.stubGlobal("fetch", fetchMock);
    const onNavigate = vi.fn();

    const favReturn = `/explorar?disciplina=trail&intent=fav&eventId=${TEST_EVENT_ID}`;
    render(<LoginForm returnTo={favReturn} onNavigate={onNavigate} />);

    expect(screen.getByText("Continuar para guardar tu reto")).toBeInTheDocument();

    await user.type(screen.getByLabelText(/Correo electrónico/i), "atleta@oak-demo.invalid");
    await user.type(
      screen.getByLabelText(/Contraseña/i, { selector: "input" }),
      SYNTHETIC_FORM_ENTRY,
    );

    const submitBtn = screen.getByRole("button", { name: "Entrar en mi cuenta" });
    const form = submitBtn.closest("form")!;

    fireEvent.submit(form);
    fireEvent.submit(form);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/auth/login",
      expect.objectContaining({
        method: "POST",
        credentials: "same-origin",
        body: JSON.stringify({
          email: "atleta@oak-demo.invalid",
          password: SYNTHETIC_FORM_ENTRY,
          returnTo: favReturn,
          pendingIntent: {
            type: "FAVOURITE_SAVE",
            eventId: TEST_EVENT_ID,
          },
        }),
      }),
    );

    expect(submitBtn).toHaveAttribute("aria-busy", "true");
    expect(submitBtn).toHaveAttribute("aria-disabled", "true");
    expect(submitBtn.className).toContain("w-full");
    expect(submitBtn.className).toContain("min-h-[48px]");

    deferred.resolve(
      jsonResponse(
        {
          authenticated: true,
          redirectTo: "https://evil.invalid/hijack",
          favouriteIntentApplied: true,
        },
        200,
      ),
    );

    await waitFor(() => {
      expect(onNavigate).toHaveBeenCalledWith(favReturn);
    });
    expect(window.localStorage.length).toBe(0);
    expect(window.sessionStorage.length).toBe(0);
  });

  it("handles 401 AUTH_INVALID_CREDENTIALS, 429 TOO_MANY_REQUESTS, 422 field errors and network errors on /entrar", async () => {
    const user = userEvent.setup();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse(
          {
            code: "AUTH_INVALID_CREDENTIALS",
            httpStatus: 401,
            messageKey: "oak.errors.auth.invalidCredentials",
            userMessageEs:
              "El correo o la contraseña no son válidos, o la cuenta todavía no ha sido verificada.",
            correlationId: TEST_CORRELATION_ID,
          },
          401,
        ),
      )
      .mockResolvedValueOnce(
        jsonResponse(
          {
            code: "TOO_MANY_REQUESTS",
            httpStatus: 429,
            messageKey: "oak.errors.rateLimit.exceeded",
            userMessageEs: "Has realizado demasiadas solicitudes seguidas.",
            correlationId: TEST_CORRELATION_ID,
          },
          429,
          { "Retry-After": "45" },
        ),
      )
      .mockResolvedValueOnce(
        jsonResponse(
          {
            code: "VALIDATION_ERROR",
            httpStatus: 422,
            userMessageEs: "Revisa los campos marcados antes de continuar.",
            fieldErrors: [
              { field: "email", userMessageEs: "Correo rechazado por servidor." },
              { field: "password", userMessageEs: "Contraseña rechazada por servidor." },
            ],
          },
          422,
        ),
      )
      .mockResolvedValueOnce(
        jsonResponse(
          {
            code: "VALIDATION_ERROR",
            httpStatus: 422,
            userMessageEs: "Revisa el correo indicado.",
            fieldErrors: [{ field: "email", userMessageEs: "Correo no admitido." }],
          },
          422,
        ),
      )
      .mockResolvedValueOnce(
        jsonResponse(
          {
            code: "VALIDATION_ERROR",
            httpStatus: 422,
            userMessageEs: "Error general de validación en el servidor.",
            fieldErrors: [{ field: "returnTo", userMessageEs: "Destino no permitido." }],
          },
          422,
        ),
      )
      .mockRejectedValueOnce(new TypeError("offline"));
    vi.stubGlobal("fetch", fetchMock);

    render(<LoginForm returnTo="//evil.invalid/redirect" />);

    const emailInput = screen.getByLabelText(/Correo electrónico/i);
    const passwordInput = screen.getByLabelText(/Contraseña/i, { selector: "input" });
    const submitBtn = screen.getByRole("button", { name: "Entrar en mi cuenta" });

    submitBtn.focus();
    await user.click(submitBtn);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(document.activeElement).toBe(
      screen.getByRole("region", { name: /2 campos por revisar/i }),
    );

    await user.type(emailInput, "atleta@oak-demo.invalid");
    await user.type(passwordInput, SYNTHETIC_FORM_ENTRY);
    await user.click(submitBtn);

    expect(await screen.findByRole("alert")).toHaveTextContent("No hemos podido iniciar sesión");
    expect(screen.getByRole("alert")).toHaveTextContent("no son válidos");
    const firstBody = JSON.parse(
      String((fetchMock.mock.calls[0] as [string, RequestInit])[1].body),
    ) as Record<string, unknown>;
    expect(firstBody.returnTo).toBeUndefined();

    await user.click(submitBtn);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Demasiados intentos en poco tiempo",
    );
    expect(screen.getByRole("alert")).toHaveTextContent("45 segundos");

    submitBtn.focus();
    await user.click(submitBtn);
    expect(await screen.findByText("Correo rechazado por servidor.")).toBeInTheDocument();
    expect(screen.getByText("Contraseña rechazada por servidor.")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByRole("region", { name: /2 campos por revisar/i })).toBeInTheDocument();
    const loginPluralStatus = screen.getByRole("status");
    expect(loginPluralStatus).toHaveAttribute("aria-live", "polite");
    expect(loginPluralStatus).toHaveAttribute("aria-atomic", "true");
    expect(loginPluralStatus).toHaveClass("sr-only");
    expect(loginPluralStatus).toHaveTextContent(
      "Revisa los campos señalados en el formulario (2 errores).",
    );
    expect(document.activeElement).toBe(submitBtn);

    await user.click(submitBtn);
    expect(await screen.findByText("Correo no admitido.")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(
      "Revisa el campo señalado en el formulario (1 error).",
    );
    expect(document.activeElement).toBe(submitBtn);

    await user.click(submitBtn);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Error general de validación en el servidor.",
    );
    expect(screen.queryByRole("region", { name: /por revisar/i })).not.toBeInTheDocument();

    await user.click(submitBtn);
    expect(await screen.findByRole("alert")).toHaveTextContent("Sin conexión con el servidor");
  });

  it("submits exact RegisterAthleteRequestSchema payload and shows neutral 202 response on /registro", async () => {
    const user = userEvent.setup();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse(
          {
            status: "ACCEPTED_NEUTRAL",
            messageEs: NEUTRAL_REGISTER_NOTICE_ES,
            safeReturnTo: "/",
          },
          202,
        ),
      )
      .mockResolvedValueOnce(
        jsonResponse(
          {
            status: "ACCEPTED_NEUTRAL",
            messageEs: NEUTRAL_REGISTER_NOTICE_ES,
            safeReturnTo: "/",
          },
          202,
        ),
      )
      .mockResolvedValueOnce(
        jsonResponse(
          {
            code: "VALIDATION_ERROR",
            httpStatus: 422,
            userMessageEs: "Revisa los campos.",
            fieldErrors: [
              { field: "email", userMessageEs: "Email inválido servidor." },
              { field: "password", userMessageEs: "Clave inválida servidor." },
              { field: "acceptPrivacyPolicy", userMessageEs: "Consentimiento obligatorio." },
            ],
          },
          422,
        ),
      )
      .mockResolvedValueOnce(
        jsonResponse(
          {
            code: "VALIDATION_ERROR",
            httpStatus: 422,
            userMessageEs: "Revisa el campo.",
            fieldErrors: [{ field: "email", userMessageEs: "Email no admitido." }],
          },
          422,
        ),
      )
      .mockResolvedValueOnce(
        jsonResponse(
          {
            code: "VALIDATION_ERROR",
            httpStatus: 422,
            userMessageEs: "Rechazo general de registro.",
            fieldErrors: [{ field: "returnTo", userMessageEs: "Destino rechazado." }],
          },
          422,
        ),
      )
      .mockRejectedValueOnce(new Error("network"));
    vi.stubGlobal("fetch", fetchMock);

    render(<RegisterForm returnTo="/" />);
    const emailInput = screen.getByLabelText(/Correo electrónico/i);
    const passwordInput = screen.getByLabelText(/Contraseña/i, { selector: "input" });
    const privacyCheckbox = screen.getByRole("checkbox", { name: /política de privacidad/i });
    const submitBtn = screen.getByRole("button", { name: "Crear cuenta de deportista" });

    await user.type(emailInput, "nuevo@oak-demo.invalid");
    await user.type(passwordInput, SYNTHETIC_FORM_ENTRY);
    await user.click(privacyCheckbox);
    await user.click(submitBtn);

    expect(await screen.findByRole("status")).toHaveTextContent(NEUTRAL_REGISTER_NOTICE_ES);
    expect(passwordInput).toHaveValue("");
    expect(privacyCheckbox).not.toBeChecked();

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/auth/register",
      expect.objectContaining({
        method: "POST",
        credentials: "same-origin",
        body: JSON.stringify({
          email: "nuevo@oak-demo.invalid",
          password: SYNTHETIC_FORM_ENTRY,
          acceptPrivacyPolicy: true,
          privacyConsentVersion: PRIVACY_CONSENT_VERSION,
          returnTo: "/",
        }),
      }),
    );

    await user.clear(emailInput);
    await user.type(emailInput, "existente@oak-demo.invalid");
    await user.type(passwordInput, SYNTHETIC_FORM_ENTRY);
    await user.click(privacyCheckbox);
    await user.click(submitBtn);
    expect(await screen.findByRole("status")).toHaveTextContent(NEUTRAL_REGISTER_NOTICE_ES);

    await user.type(passwordInput, SYNTHETIC_FORM_ENTRY);
    await user.click(privacyCheckbox);
    submitBtn.focus();
    await user.click(submitBtn);
    expect(await screen.findByText("Email inválido servidor.")).toBeInTheDocument();
    expect(screen.getByText("Clave inválida servidor.")).toBeInTheDocument();
    expect(screen.getByText("Consentimiento obligatorio.")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByRole("region", { name: /3 campos por revisar/i })).toBeInTheDocument();
    const regPluralStatus = screen.getByRole("status");
    expect(regPluralStatus).toHaveAttribute("aria-live", "polite");
    expect(regPluralStatus).toHaveAttribute("aria-atomic", "true");
    expect(regPluralStatus).toHaveClass("sr-only");
    expect(regPluralStatus).toHaveTextContent(
      "Revisa los campos señalados en el formulario (3 errores).",
    );
    expect(document.activeElement).toBe(submitBtn);

    await user.click(submitBtn);
    expect(await screen.findByText("Email no admitido.")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(
      "Revisa el campo señalado en el formulario (1 error).",
    );
    expect(document.activeElement).toBe(submitBtn);

    await user.click(submitBtn);
    expect(await screen.findByRole("alert")).toHaveTextContent("Rechazo general de registro.");
    expect(screen.queryByRole("region", { name: /por revisar/i })).not.toBeInTheDocument();

    await user.click(submitBtn);
    expect(await screen.findByRole("alert")).toHaveTextContent("Sin conexión con el servidor");
  });

  it("shows identical neutral 202 response and handles 422/429/network errors on /recuperar-acceso", async () => {
    const user = userEvent.setup();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({ status: "ACCEPTED_NEUTRAL", messageEs: NEUTRAL_RECOVER_NOTICE_ES }, 202),
      )
      .mockResolvedValueOnce(new Response("not-json", { status: 429 }))
      .mockResolvedValueOnce(
        jsonResponse(
          {
            code: "VALIDATION_ERROR",
            fieldErrors: [{ field: "email", userMessageEs: "Formato rechazado." }],
          },
          422,
        ),
      )
      .mockResolvedValueOnce(
        jsonResponse(
          {
            code: "VALIDATION_ERROR",
            userMessageEs: "Rechazo general en recuperación.",
            fieldErrors: [{ field: "other", userMessageEs: "Campo no mapeado." }],
          },
          422,
        ),
      )
      .mockRejectedValueOnce(new Error("boom"));
    vi.stubGlobal("fetch", fetchMock);

    render(<RecoverAccessForm />);
    const emailInput = screen.getByLabelText(/Correo electrónico/i);
    const submitBtn = screen.getByRole("button", { name: "Solicitar instrucciones de acceso" });

    submitBtn.focus();
    await user.click(submitBtn);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(document.activeElement).toBe(
      screen.getByRole("region", { name: /1 campo por revisar/i }),
    );

    await user.type(emailInput, "atleta@oak-demo.invalid");
    await user.click(submitBtn);
    expect(await screen.findByRole("status")).toHaveTextContent(NEUTRAL_RECOVER_NOTICE_ES);
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/auth/recover",
      expect.objectContaining({
        method: "POST",
        credentials: "same-origin",
        body: JSON.stringify({ email: "atleta@oak-demo.invalid" }),
      }),
    );

    await user.click(submitBtn);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Demasiados intentos en poco tiempo",
    );

    submitBtn.focus();
    await user.click(submitBtn);
    expect(await screen.findByText("Formato rechazado.")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByRole("region", { name: /1 campo por revisar/i })).toBeInTheDocument();
    const recoverStatus = screen.getByRole("status");
    expect(recoverStatus).toHaveAttribute("aria-live", "polite");
    expect(recoverStatus).toHaveAttribute("aria-atomic", "true");
    expect(recoverStatus).toHaveClass("sr-only");
    expect(recoverStatus).toHaveTextContent("Revisa el campo señalado en el formulario (1 error).");
    expect(document.activeElement).toBe(submitBtn);

    await user.click(submitBtn);
    expect(await screen.findByRole("alert")).toHaveTextContent("Rechazo general en recuperación.");

    await user.click(submitBtn);
    expect(await screen.findByRole("alert")).toHaveTextContent("Sin conexión con el servidor");
  });

  it("validates SEC-CTRL-10 helpers, email checks, Retry-After and server error envelopes", () => {
    expect(sanitizeOptionalReturnTo("/")).toBe("/");
    expect(sanitizeOptionalReturnTo("/explorar?disciplina=trail")).toBe(
      "/explorar?disciplina=trail",
    );
    expect(sanitizeOptionalReturnTo("https://evil.invalid")).toBeUndefined();
    expect(sanitizeOptionalReturnTo("javascript:alert(1)")).toBeUndefined();
    expect(sanitizeOptionalReturnTo("/entrar")).toBeUndefined();
    expect(sanitizeOptionalReturnTo("/api/v1/auth/login")).toBeUndefined();
    expect(sanitizeOptionalReturnTo("/explorar?email=a@oak-demo.invalid")).toBeUndefined();

    expect(extractPendingFavouriteIntent(`/explorar?intent=fav&eventId=${TEST_EVENT_ID}`)).toEqual({
      type: "FAVOURITE_SAVE",
      eventId: TEST_EVENT_ID,
    });
    expect(extractPendingFavouriteIntent("/explorar?intent=fav&eventId=not-uuid")).toBeUndefined();
    expect(extractPendingFavouriteIntent("/retos/trail-puentes-viejas-lozoya")).toBeUndefined();

    expect(isValidEmailAddress("atleta@oak-demo.invalid")).toBe(true);
    expect(isValidEmailAddress("con espacio@oak-demo.invalid")).toBe(false);
    expect(isValidEmailAddress("sin-arroba.invalid")).toBe(false);
    expect(isValidEmailAddress("bad@-domain.invalid")).toBe(false);

    expect(parseRetryAfterSeconds("30")).toBe(30);
    expect(parseRetryAfterSeconds("0")).toBeUndefined();
    expect(parseRetryAfterSeconds("invalid")).toBeUndefined();
    expect(parseRetryAfterSeconds(null)).toBeUndefined();

    const forbidden = parseAuthApiError(403, { code: "FORBIDDEN" }, null, "Error");
    expect(forbidden.title).toBe("Acción no permitida");

    const serverErr = parseAuthApiError(
      500,
      { code: "INTERNAL_ERROR", correlationId: TEST_CORRELATION_ID },
      null,
      "Error inesperado",
    );
    expect(serverErr.description).toContain(TEST_CORRELATION_ID);
  });

  it("enforces static security and brand invariants across auth components and routes", () => {
    const contents = [
      fs.readFileSync("src/app/entrar/page.tsx", "utf8"),
      fs.readFileSync("src/app/registro/page.tsx", "utf8"),
      fs.readFileSync("src/app/recuperar-acceso/page.tsx", "utf8"),
      fs.readFileSync("src/components/auth/AuthShell.tsx", "utf8"),
      fs.readFileSync("src/components/auth/LoginForm.tsx", "utf8"),
      fs.readFileSync("src/components/auth/RegisterForm.tsx", "utf8"),
      fs.readFileSync("src/components/auth/RecoverAccessForm.tsx", "utf8"),
      fs.readFileSync("src/components/auth/auth-client.ts", "utf8"),
      fs.readFileSync("src/components/auth/index.ts", "utf8"),
    ];

    for (const content of contents) {
      expect(content).not.toMatch(/@supabase\//);
      expect(content).not.toMatch(/from\s+["']pg["']/);
      expect(content).not.toContain("localStorage");
      expect(content).not.toContain("sessionStorage");
      expect(content).not.toMatch(/#(?:ffffff|000000|fff|000)\b/i);
      expect(content).not.toContain("oak-text-secondary");
      expect(content).not.toContain("muted.700");
      expect(FORBIDDEN_UNICODE_ICONS.test(content)).toBe(false);
      expect(() => assertNoBannedMockData(content)).not.toThrow();
    }
  });
});
