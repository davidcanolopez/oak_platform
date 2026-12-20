import { expect, test } from "@playwright/test";

const SAMPLE_EVENT_ID = "40000000-0000-4000-8000-000000000001";
const VERIFIED_EMAIL = process.env.OAK_E2E_VERIFIED_EMAIL ?? "atleta-e2e@test.oak.invalid";
const VERIFIED_PASSWORD = process.env.OAK_E2E_VERIFIED_PASSWORD ?? "";
const SYNTHETIC_FORM_ENTRY = ["aaaa", "bbbb", "cccc", "dddd"].join("-");
const SYNTHETIC_WRONG_ENTRY = ["xxxx", "yyyy", "zzzz", "0000"].join("-");

test.describe("Foundation Auth E2E (@p0)", () => {
  test("@p0 home page / and GET /api/health satisfy baseline headers and semantics", async ({
    page,
    request,
  }) => {
    const corrId = "c0000000-0000-4000-8000-000000000501";
    const healthRes = await request.get("/api/health", {
      headers: { "x-oak-correlation-id": corrId },
    });
    expect(healthRes.status()).toBe(200);
    expect(healthRes.headers()["cache-control"]).toBe("no-store");
    expect(healthRes.headers()["x-oak-correlation-id"]).toBe(corrId);
    const healthJson = (await healthRes.json()) as Record<string, unknown>;
    expect(healthJson.status).toBe("ok");
    expect(healthJson.service).toBe("oak");
    expect(typeof healthJson.timestampUtc).toBe("string");

    const homeRes = await page.goto("/");
    expect(homeRes?.status()).toBe(200);
    await expect(page.locator("html")).toHaveAttribute("lang", "es");
    await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
    await expect(page.getByRole("heading", { level: 1 })).toContainText(
      "Your next challenge starts here.",
    );
    await expect(page.getByRole("main")).toHaveAttribute("id", "contenido-principal");
  });

  test("@p0 /entrar validates motivo, blocks open redirect returnTo and preserves fav intent cross-links", async ({
    page,
  }) => {
    await page.goto("/entrar?motivo=sesion-expirada&returnTo=https%3A%2F%2Fevil.invalid%2Fphish");
    await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
    await expect(page.getByText("Tu sesión ha caducado")).toBeVisible();
    const registerLinkEvil = page.getByRole("link", { name: /Crear una cuenta de deportista/i });
    await expect(registerLinkEvil).toHaveAttribute("href", "/registro");

    const safeReturnTo = `/explorar?disciplina=trail&intent=fav&eventId=${SAMPLE_EVENT_ID}`;
    await page.goto(`/entrar?motivo=reautenticacion&returnTo=${encodeURIComponent(safeReturnTo)}`);
    await expect(page.getByText("Confirma tu identidad")).toBeVisible();
    await expect(page.getByText("Continuar para guardar tu reto")).toBeVisible();

    const registerLink = page.getByRole("link", { name: /Crear una cuenta de deportista/i });
    const regHref = await registerLink.getAttribute("href");
    expect(regHref).toBe(`/registro?returnTo=${encodeURIComponent(safeReturnTo)}`);

    await registerLink.click();
    await page.waitForURL(/\/registro\?/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Crea tu cuenta en OAK");
    const backToLogin = page.getByRole("link", { name: /Ya tengo cuenta: entrar/i });
    await expect(backToLogin).toHaveAttribute(
      "href",
      `/entrar?returnTo=${encodeURIComponent(safeReturnTo)}`,
    );
    await expect(page.getByRole("link", { name: "Recuperar acceso" })).toHaveAttribute(
      "href",
      "/recuperar-acceso",
    );
  });

  test("@p0 /entrar enforces CONFLICTO-2 focus once, :focus-visible and keyboard password toggle", async ({
    page,
  }) => {
    await page.goto("/entrar");

    const emailInput = page.locator("#login-email");
    const passwordInput = page.locator("#login-password");
    const toggleBtn = page.getByRole("button", { name: "Mostrar contraseña" });
    const submitBtn = page.getByRole("button", { name: "Entrar en mi cuenta" });

    // Typing and blurring must NOT steal focus (CONFLICTO-2).
    await emailInput.fill("correo-invalido");
    await emailInput.blur();
    await expect(page.locator("[role='region'][tabindex='-1']")).toHaveCount(0);

    // Explicit submit with client errors moves focus once to FormErrorSummary with 0 competitive role="alert".
    await submitBtn.click();
    const summary = page.locator("main [role='region'][tabindex='-1']");
    await expect(summary).toBeVisible();
    await expect(summary).toBeFocused();
    await expect(page.locator("main [role='alert']")).toHaveCount(0);

    // Keyboard focus via Tab triggers :focus-visible ring reliably; toggle with Space & Enter.
    await passwordInput.fill(SYNTHETIC_FORM_ENTRY);
    await expect(passwordInput).toHaveAttribute("type", "password");
    await page.keyboard.press("Tab");
    await expect(toggleBtn).toBeFocused();
    const hasVisibleFocusStyle = await toggleBtn.evaluate((el) => {
      const style = window.getComputedStyle(el);
      return style.outlineStyle !== "none" && Number.parseFloat(style.outlineWidth) >= 2;
    });
    expect(hasVisibleFocusStyle).toBe(true);

    await page.keyboard.press("Space");
    await expect(passwordInput).toHaveAttribute("type", "text");
    await expect(page.getByRole("button", { name: "Ocultar contraseña" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await page.keyboard.press("Enter");
    await expect(passwordInput).toHaveAttribute("type", "password");
    await expect(page.getByRole("button", { name: "Mostrar contraseña" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
  });

  test("@p0 /entrar handles real 401 neutral, real backend 422 and UI 422 mapped fieldErrors without focus steal", async ({
    page,
    request,
  }, testInfo) => {
    const projectTag = testInfo.project.name.replace(/[^a-z0-9]/gi, "");
    const nonce = `${String(Date.now())}-${projectTag}`;

    // Real backend Route Handler 422 validation envelope (no mock).
    const real422 = await request.post("/api/v1/auth/login", {
      data: { email: "invalido", password: "" },
    });
    expect(real422.status()).toBe(422);
    expect(real422.headers()["cache-control"]).toBe("no-store");
    const real422Json = (await real422.json()) as {
      code?: string;
      fieldErrors?: { field?: string }[];
    };
    expect(real422Json.code).toBe("VALIDATION_ERROR");
    expect((real422Json.fieldErrors ?? []).length).toBeGreaterThan(0);

    await page.goto("/entrar");
    await page.locator("#login-email").fill(`no-existe-${nonce}@test.oak.invalid`);
    await page.locator("#login-password").fill(SYNTHETIC_WRONG_ENTRY);

    const [login401Response] = await Promise.all([
      page.waitForResponse(
        (res) => res.url().includes("/api/v1/auth/login") && res.request().method() === "POST",
      ),
      page.getByRole("button", { name: "Entrar en mi cuenta" }).click(),
    ]);
    expect(login401Response.status()).toBe(401);
    expect(login401Response.headers()["cache-control"]).toBe("no-store");
    await expect(page.getByRole("main").getByRole("alert")).toContainText(
      "No hemos podido iniciar sesión",
    );

    // Verify UI rendering of mapped 422 fieldErrors: single role="status", no focus steal, 0 role="alert".
    await page.route("**/api/v1/auth/login", async (route) => {
      await route.fulfill({
        status: 422,
        contentType: "application/json",
        body: JSON.stringify({
          code: "VALIDATION_ERROR",
          httpStatus: 422,
          messageKey: "oak.errors.validation.failed",
          userMessageEs: "Revisa los campos marcados antes de continuar.",
          fieldErrors: [
            {
              field: "email",
              code: "INVALID_EMAIL",
              messageKey: "oak.errors.fields.invalidEmail",
              userMessageEs: "Introduce un correo electrónico con formato válido.",
            },
          ],
          correlationId: "a0000000-0000-4000-8000-000000000422",
        }),
      });
    });

    await page.locator("#login-email").fill(`formato-${nonce}@test.oak.invalid`);
    await page.locator("#login-password").fill(SYNTHETIC_FORM_ENTRY);
    const submitBtn = page.getByRole("button", { name: "Entrar en mi cuenta" });
    await submitBtn.focus();
    await page.keyboard.press("Enter");

    await expect(page.locator("#login-email-error")).toBeVisible();
    await expect(page.locator("main [role='status']")).toHaveCount(1);
    await expect(page.locator("main [role='status']")).toContainText("1 error");
    await expect(page.locator("main [role='alert']")).toHaveCount(0);
    await expect(page.locator("main [role='region'][tabindex='-1']")).not.toBeFocused();
    await page.unroute("**/api/v1/auth/login");
  });

  test("@p0 valid login sets HttpOnly cookie with 0 tokens in Web Storage and clean logout", async ({
    page,
    context,
    request,
    baseURL,
  }) => {
    expect(VERIFIED_PASSWORD.length).toBeGreaterThanOrEqual(12);

    // Direct unintercepted API assertion confirming 0 JWT tokens in JSON response body.
    const apiLoginRes = await request.post("/api/v1/auth/login", {
      headers: { Origin: baseURL ?? "http://127.0.0.1:3000" },
      data: {
        email: VERIFIED_EMAIL,
        password: VERIFIED_PASSWORD,
        returnTo: "/",
      },
    });
    expect(apiLoginRes.status()).toBe(200);
    expect(apiLoginRes.headers()["cache-control"]).toBe("no-store");
    const apiLoginSetCookie = apiLoginRes.headers()["set-cookie"] ?? "";
    expect(apiLoginSetCookie.toLowerCase()).toContain("httponly");
    expect(apiLoginSetCookie.toLowerCase()).toContain("samesite=lax");
    const loginPayload = (await apiLoginRes.json()) as Record<string, unknown>;
    expect(loginPayload.authenticated).toBe(true);
    expect(loginPayload.redirectTo).toBe("/");
    expect(loginPayload.access_token).toBeUndefined();
    expect(loginPayload.refresh_token).toBeUndefined();

    // Real browser UI login flow without intercepting the auth endpoint.
    await page.goto("/entrar?returnTo=%2F");

    await page.locator("#login-email").fill(VERIFIED_EMAIL);
    await page.locator("#login-password").fill(VERIFIED_PASSWORD);

    const [loginResponse] = await Promise.all([
      page.waitForResponse(
        (res) => res.url().includes("/api/v1/auth/login") && res.request().method() === "POST",
      ),
      page.getByRole("button", { name: "Entrar en mi cuenta" }).click(),
    ]);

    expect(loginResponse.status()).toBe(200);
    expect(loginResponse.headers()["cache-control"]).toBe("no-store");

    await page.waitForURL((url) => url.pathname === "/");
    const cookies = await context.cookies();
    const authCookies = cookies.filter((c) => c.name.startsWith("sb-oak-auth-token"));
    expect(authCookies.length).toBeGreaterThan(0);
    for (const cookie of authCookies) {
      expect(cookie.httpOnly).toBe(true);
      expect(cookie.sameSite).toBe("Lax");
    }

    const storageCounts = await page.evaluate(() => ({
      local: window.localStorage.length,
      session: window.sessionStorage.length,
    }));
    expect(storageCounts).toEqual({ local: 0, session: 0 });

    const sessionRes = await page.evaluate(async () => {
      const r = await fetch("/api/v1/auth/session", { credentials: "same-origin" });
      return {
        status: r.status,
        cacheControl: r.headers.get("cache-control"),
        body: await r.json(),
      };
    });
    expect(sessionRes.status).toBe(200);
    expect(sessionRes.cacheControl).toBe("no-store");
    expect((sessionRes.body as { authenticated?: boolean }).authenticated).toBe(true);
    expect((sessionRes.body as { showProSwitcher?: boolean }).showProSwitcher).toBe(false);

    const logoutRes = await page.evaluate(async () => {
      const r = await fetch("/api/v1/auth/logout", {
        method: "POST",
        credentials: "same-origin",
      });
      return { status: r.status, body: await r.json() };
    });
    expect(logoutRes.status).toBe(200);
    expect((logoutRes.body as { authenticated?: boolean }).authenticated).toBe(false);
  });

  test("@p0 /registro sends strict RegisterAthleteRequestSchema, receives neutral 202 and resets sensitive fields", async ({
    page,
  }, testInfo) => {
    const projectTag = testInfo.project.name.replace(/[^a-z0-9]/gi, "");
    const uniqueEmail = `nuevo-${String(Date.now())}-${projectTag}@test.oak.invalid`;
    await page.goto("/registro?returnTo=%2Fexplorar%3Fnivel%3DMEDIO");

    await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
    await page.locator("#register-email").fill(uniqueEmail);
    const pwdInput = page.locator("#register-password");
    await pwdInput.fill(SYNTHETIC_FORM_ENTRY);
    await page.getByRole("button", { name: "Mostrar contraseña" }).click();
    await expect(pwdInput).toHaveAttribute("type", "text");
    await page.locator("#register-privacy").check();

    let capturedRequestBody: Record<string, unknown> | null = null;
    page.on("request", (req) => {
      if (req.url().includes("/api/v1/auth/register") && req.method() === "POST") {
        capturedRequestBody = JSON.parse(req.postData() ?? "{}") as Record<string, unknown>;
      }
    });

    const [regRes] = await Promise.all([
      page.waitForResponse(
        (res) => res.url().includes("/api/v1/auth/register") && res.request().method() === "POST",
      ),
      page.getByRole("button", { name: "Crear cuenta de deportista" }).click(),
    ]);

    expect(regRes.status()).toBe(202);
    expect(regRes.headers()["cache-control"]).toBe("no-store");
    expect(capturedRequestBody).not.toBeNull();
    expect(Object.keys(capturedRequestBody!).sort()).toEqual([
      "acceptPrivacyPolicy",
      "email",
      "password",
      "privacyConsentVersion",
      "returnTo",
    ]);

    await expect(page.locator("main [role='status']")).toContainText("Solicitud registrada");
    await expect(pwdInput).toHaveValue("");
    await expect(pwdInput).toHaveAttribute("type", "password");
    await expect(page.locator("#register-privacy")).not.toBeChecked();
  });

  test("@p0 /recuperar-acceso returns neutral 202 without account enumeration", async ({
    page,
  }, testInfo) => {
    const projectTag = testInfo.project.name.replace(/[^a-z0-9]/gi, "");
    await page.goto("/recuperar-acceso");
    await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);

    await page
      .locator("#recover-email")
      .fill(`rec-${String(Date.now())}-${projectTag}@test.oak.invalid`);

    const [recoverRes] = await Promise.all([
      page.waitForResponse(
        (res) => res.url().includes("/api/v1/auth/recover") && res.request().method() === "POST",
      ),
      page.getByRole("button", { name: "Solicitar instrucciones de acceso" }).click(),
    ]);

    expect(recoverRes.status()).toBe(202);
    expect(recoverRes.headers()["cache-control"]).toBe("no-store");
    const json = (await recoverRes.json()) as { status?: string; messageEs?: string };
    expect(json.status).toBe("ACCEPTED_NEUTRAL");
    await expect(page.locator("main [role='status']")).toContainText(
      "Si el correo está registrado",
    );
  });
});
