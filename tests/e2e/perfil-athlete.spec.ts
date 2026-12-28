import fs from "node:fs";
import path from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import {
  E2E_VERIFIED_ATHLETE_EMAIL,
  startLocalE2eStack,
  type LocalE2eStack,
} from "./support/local-stack";

const EVIDENCE_DIR =
  process.env.OAK_UPDATE_EVIDENCE === "1"
    ? path.resolve(process.cwd(), "docs", "evidence", "W04", "P4-007")
    : path.resolve(process.cwd(), "reports", "e2e", "perfil-evidence");
const PROFILE_TITLE = "Perfil y privacidad | OAK";

const REFERENCE_VIEWPORTS = [
  { id: "VP-01", name: "mobile-320", width: 320, height: 568 },
  { id: "VP-02", name: "mobile-390", width: 390, height: 844 },
  { id: "VP-03", name: "tablet-768", width: 768, height: 1024 },
  { id: "VP-04", name: "desktop-1200", width: 1200, height: 800 },
  { id: "VP-05", name: "desktop-1440", width: 1440, height: 900 },
] as const;

interface AxeCheckSummary {
  readonly route: string;
  readonly viewport: string;
  readonly width: number;
  readonly height: number;
  readonly h1Count: number;
  readonly scrollWidth: number;
  readonly innerWidth: number;
  readonly tooSmallTargets: readonly string[];
  readonly blockingCount: number;
  readonly violations: readonly {
    readonly id: string;
    readonly impact: string | null | undefined;
    readonly nodesCount: number;
  }[];
}

let ownedStack: LocalE2eStack | null = null;
let activeBaseUrl = process.env.PLAYWRIGHT_BASE_URL ?? "";
let verifiedEmail = process.env.OAK_E2E_VERIFIED_EMAIL ?? E2E_VERIFIED_ATHLETE_EMAIL;
let verifiedPassword = process.env.OAK_E2E_VERIFIED_PASSWORD ?? "";

function resolveUrl(routePath: string): string {
  return new URL(routePath, activeBaseUrl).toString();
}

async function loginAsVerifiedAthlete(page: Page): Promise<void> {
  await page.goto(resolveUrl("/entrar?returnTo=/perfil"));
  await page.locator("#login-email").fill(verifiedEmail);
  await page.locator("#login-password").fill(verifiedPassword);
  await Promise.all([
    page.waitForURL((url) => url.pathname === "/perfil"),
    page.getByRole("button", { name: "Entrar en mi cuenta" }).click(),
  ]);
}

async function collectPageMetrics(page: Page) {
  return page.evaluate(() => {
    const scrollWidth = document.documentElement.scrollWidth;
    const innerWidth = window.innerWidth;
    const tooSmallTargets: string[] = [];
    const interactive = Array.from(
      document.querySelectorAll(
        "button, a[href], input:not([type='checkbox']):not([type='radio']), select, textarea",
      ),
    );
    for (const el of interactive) {
      if (el.classList.contains("oak-skip-link")) {
        continue;
      }
      const rect = el.getBoundingClientRect();
      const style = window.getComputedStyle(el);
      if (rect.width === 0 || rect.height === 0 || style.visibility === "hidden") {
        continue;
      }
      if (rect.height < 47.5 || rect.width < 47.5) {
        const label =
          el.getAttribute("aria-label") ?? (el.textContent ?? "").trim().slice(0, 40) ?? el.tagName;
        tooSmallTargets.push(
          `${el.tagName}(${label}): ${String(Math.round(rect.width))}x${String(Math.round(rect.height))}`,
        );
      }
    }
    return { scrollWidth, innerWidth, tooSmallTargets };
  });
}

test.describe.configure({ mode: "serial" });

test.describe("Athlete Profile & Privacy /perfil E2E (@p4-perfil)", () => {
  test.beforeAll(async () => {
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- Controlled repo path (reports/e2e/perfil-evidence or docs/evidence/W04/P4-007).
    fs.mkdirSync(EVIDENCE_DIR, { recursive: true });
    if (!activeBaseUrl) {
      ownedStack = await startLocalE2eStack();
      activeBaseUrl = ownedStack.baseUrl;
      verifiedEmail = ownedStack.verifiedEmail;
      verifiedPassword = ownedStack.verifiedPassword;
    }
  });

  test.afterAll(async () => {
    if (ownedStack) {
      await ownedStack.stop();
      ownedStack = null;
    }
  });

  test("anonymous /perfil redirects to /entrar?returnTo=/perfil and API returns 401", async ({
    page,
    request,
  }) => {
    const apiProfileRes = await request.get(resolveUrl("/api/v1/athlete/profile"));
    expect(apiProfileRes.status()).toBe(401);
    const apiConsentsRes = await request.get(resolveUrl("/api/v1/athlete/consents"));
    expect(apiConsentsRes.status()).toBe(401);

    await page.goto(resolveUrl("/perfil"));
    await page.waitForURL((url) => url.pathname === "/entrar");
    const redirectedUrl = new URL(page.url());
    expect(redirectedUrl.pathname).toBe("/entrar");
    expect(redirectedUrl.searchParams.get("returnTo")).toBe("/perfil");
  });

  test("empty profile (AMB-P4-01), CONFLICTO-2 errors, D1-09 block, edit + reload persistence, consents append-only and logout", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 1440, height: 900 });
    await loginAsVerifiedAthlete(page);

    // 1. Empty profile (PROFILE_NOT_FOUND) renders editable form + info alert, NOT 404.
    await expect(page).toHaveTitle(PROFILE_TITLE);
    await expect(page.getByRole("heading", { level: 1, name: "Perfil y privacidad" })).toHaveCount(
      1,
    );
    await expect(
      page.getByText(
        "Aún no has completado tu perfil de deportista. Completa tus datos para reutilizarlos en tus próximas inscripciones.",
      ),
    ).toBeVisible();
    await expect(page.locator("main")).not.toContainText("Error 404");

    await page.screenshot({
      path: path.join(EVIDENCE_DIR, "perfil-empty-1440.png"),
      fullPage: true,
    });

    // 2. CONFLICTO-2 client validation error focuses summary once with 0 role="alert".
    await page.getByRole("button", { name: "Guardar datos personales" }).click();
    const errorSummary = page.locator("main [role='region'][tabindex='-1']");
    await expect(errorSummary).toBeVisible();
    await expect(errorSummary).toBeFocused();
    await expect(page.locator("main [role='alert']")).toHaveCount(0);

    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({
      path: path.join(EVIDENCE_DIR, "perfil-error-1440.png"),
      fullPage: true,
    });

    // 3. Real PUT /api/v1/athlete/profile and reload persistence.
    await page.locator("#profile-full-name").fill("Elena Sintética E2E");
    await page.locator("#profile-birth-date").fill("1991-06-15");
    await page.locator("#profile-phone").fill("600000123");
    await page.locator("#profile-municipality").selectOption("alcala de henares");
    await page.locator("#profile-emergency-name").fill("Carlos Emergencia");
    await page.locator("#profile-emergency-phone").fill("600000456");

    const [saveRes] = await Promise.all([
      page.waitForResponse(
        (res) => res.url().includes("/api/v1/athlete/profile") && res.request().method() === "PUT",
      ),
      page.getByRole("button", { name: "Guardar datos personales" }).click(),
    ]);
    expect(saveRes.status()).toBe(200);
    await expect(page.getByText("Datos personales guardados")).toBeVisible();

    await page.reload();
    await expect(page.locator("#profile-full-name")).toHaveValue("Elena Sintética E2E");
    await expect(page.locator("#profile-municipality")).toHaveValue("alcala de henares");
    await expect(page.locator("#profile-birth-date")).toHaveValue("1991-06-15");

    // 4. Server 422 POLICY_LOCKED_BY_D1_09 announces via role="status" without focus steal.
    await page.route("**/api/v1/athlete/profile", async (route) => {
      await route.fulfill({
        status: 422,
        contentType: "application/json",
        body: JSON.stringify({
          code: "POLICY_LOCKED_BY_D1_09",
          httpStatus: 422,
          messageKey: "oak.errors.privacy.policyLockedByD109",
          userMessageEs:
            "Los perfiles de menores de 18 años están deshabilitados en esta versión hasta validación de privacidad D1-09.",
          fieldErrors: [
            {
              field: "birthDate",
              code: "BLOCKED_BY_D1_09",
              messageKey: "oak.errors.fields.minorBlockedByD109",
              userMessageEs:
                "Los perfiles de menores de 18 años están deshabilitados en esta versión hasta validación de privacidad D1-09.",
            },
          ],
          correlationId: "a0000000-0000-4000-8000-000000000422",
        }),
      });
    });
    const submitDatosBtn = page.getByRole("button", { name: "Guardar datos personales" });
    await submitDatosBtn.focus();
    await page.keyboard.press("Enter");
    await expect(page.locator("main [role='status']")).toContainText("D1-09");
    await expect(page.locator("main [role='alert']")).toHaveCount(0);
    await expect(page.locator("main [role='region'][tabindex='-1']")).not.toBeFocused();
    await page.unroute("**/api/v1/athlete/profile");

    // 5. Preferences edit + reload persistence.
    await page.getByRole("link", { name: "Preferencias" }).click();
    await page.waitForURL((url) => url.searchParams.get("seccion") === "preferencias");
    await page.locator("#profile-preferred-disciplines-running").check();
    await page.getByRole("radio", { name: /Medio/i }).check();

    const [prefRes] = await Promise.all([
      page.waitForResponse(
        (res) => res.url().includes("/api/v1/athlete/profile") && res.request().method() === "PUT",
      ),
      page.getByRole("button", { name: "Guardar preferencias" }).click(),
    ]);
    expect(prefRes.status()).toBe(200);
    await expect(page.getByText("Preferencias guardadas")).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({
      path: path.join(EVIDENCE_DIR, "perfil-preferencias-1440.png"),
      fullPage: true,
    });

    await page.reload();
    await expect(page.locator("#profile-preferred-disciplines-running")).toBeChecked();

    // 6. Privacy & append-only consents (grant -> reload -> revoke -> reload).
    await page.getByRole("link", { name: "Privacidad y consentimientos" }).click();
    await page.waitForURL((url) => url.searchParams.get("seccion") === "privacidad");
    await expect(page.locator("a[href='/privacidad']")).toHaveCount(0);
    await expect(page.locator("[data-d109-status='blocked_by_D1_09']")).toBeVisible();
    await expect(page.locator("#profile-consent-event-comms")).not.toBeChecked();

    await page.locator("#profile-consent-event-comms").check();
    const [grantRes] = await Promise.all([
      page.waitForResponse(
        (res) =>
          res.url().includes("/api/v1/athlete/consents") && res.request().method() === "POST",
      ),
      page.getByRole("button", { name: "Otorgar consentimiento" }).click(),
    ]);
    expect(grantRes.status()).toBe(201);
    await expect(page.getByText("Consentimiento otorgado y registrado")).toBeVisible();
    await expect(page.locator("#profile-consent-event-comms")).not.toBeChecked();

    await page.reload();
    await expect(page.getByText("Estado actual: Otorgado")).toBeVisible();

    const [revokeRes] = await Promise.all([
      page.waitForResponse(
        (res) =>
          res.url().includes("/api/v1/athlete/consents") && res.request().method() === "POST",
      ),
      page.getByRole("button", { name: "Revocar consentimiento" }).click(),
    ]);
    expect(revokeRes.status()).toBe(201);
    await expect(page.getByText("Revocación registrada")).toBeVisible();

    await page.reload();
    await expect(page.getByText("Estado actual: Revocado")).toBeVisible();
    await expect(page.getByText("2 registros")).toBeVisible();
    await expect(page.locator("main")).toContainText("Europe/Madrid");

    // 7. Responsive 5 viewports + 200% zoom + axe-core + screenshots (390/768/1440).
    const axeChecks: AxeCheckSummary[] = [];
    const routes = [
      "/perfil?seccion=datos",
      "/perfil?seccion=preferencias",
      "/perfil?seccion=privacidad",
    ] as const;

    for (const vp of REFERENCE_VIEWPORTS) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      for (const route of routes) {
        await page.goto(resolveUrl(route));
        await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
        const metrics = await collectPageMetrics(page);
        expect(
          metrics.scrollWidth,
          `${route} at ${vp.id} overflowed (${String(metrics.scrollWidth)} > ${String(metrics.innerWidth)})`,
        ).toBeLessThanOrEqual(metrics.innerWidth);
        expect(
          metrics.tooSmallTargets,
          `${route} at ${vp.id} has targets < 48x48: ${metrics.tooSmallTargets.join(", ")}`,
        ).toEqual([]);

        const axeResults = await new AxeBuilder({ page })
          .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
          .analyze();
        const blocking = axeResults.violations.filter(
          (v) => v.impact === "critical" || v.impact === "serious",
        );

        axeChecks.push({
          route,
          viewport: vp.name,
          width: vp.width,
          height: vp.height,
          h1Count: 1,
          scrollWidth: metrics.scrollWidth,
          innerWidth: metrics.innerWidth,
          tooSmallTargets: metrics.tooSmallTargets,
          blockingCount: blocking.length,
          violations: axeResults.violations.map((v) => ({
            id: v.id,
            impact: v.impact,
            nodesCount: v.nodes.length,
          })),
        });

        expect(
          blocking,
          `${route} at ${vp.id} had Critical/Serious violations: ${blocking.map((v) => `${v.id}(${v.impact})`).join(", ")}`,
        ).toEqual([]);

        if (
          route === "/perfil?seccion=datos" &&
          (vp.width === 390 || vp.width === 768 || vp.width === 1440)
        ) {
          await page.evaluate(() => window.scrollTo(0, 0));
          await page.screenshot({
            path: path.join(EVIDENCE_DIR, `perfil-datos-${String(vp.width)}.png`),
            fullPage: vp.width !== 390,
          });
        }
        if (route === "/perfil?seccion=privacidad" && (vp.width === 390 || vp.width === 1440)) {
          await page.evaluate(() => window.scrollTo(0, 0));
          await page.screenshot({
            path: path.join(EVIDENCE_DIR, `perfil-privacidad-${String(vp.width)}.png`),
            fullPage: vp.width !== 390,
          });
        }
      }
    }

    // Zoom 200% reflow check (600x400 effective CSS px).
    await page.setViewportSize({ width: 600, height: 400 });
    for (const route of routes) {
      await page.goto(resolveUrl(route));
      const overflow = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      }));
      expect(overflow.scrollWidth, `${route} at 200% zoom overflowed`).toBeLessThanOrEqual(
        overflow.innerWidth,
      );
    }

    // Keyboard traversal (visible focus ring >= 3px, no traps) and prefers-reduced-motion.
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(resolveUrl("/perfil?seccion=datos"));
    await expect(
      page.getByRole("heading", { level: 1, name: "Perfil y privacidad" }),
    ).toBeVisible();
    await expect(page.locator("#profile-full-name")).toBeVisible();
    const reducedMatches = await page.evaluate(
      () => window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    );
    expect(reducedMatches).toBe(true);

    const visited: string[] = [];
    for (let i = 0; i < 12; i += 1) {
      await page.keyboard.press("Tab");
      const active = await page.evaluate(() => {
        const el = document.activeElement;
        if (!el || el === document.body) {
          return { key: "BODY", outlineStyle: "body", outlineWidth: 0 };
        }
        const style = window.getComputedStyle(el);
        return {
          key: `${el.tagName}:${el.id || (el.textContent ?? "").trim().slice(0, 20)}`,
          outlineStyle: style.outlineStyle,
          outlineWidth: Number.parseFloat(style.outlineWidth),
        };
      });
      if (active.key !== "BODY") {
        expect(active.key).not.toBe(visited.at(-1));
        expect(active.outlineStyle).not.toBe("none");
        expect(active.outlineWidth).toBeGreaterThanOrEqual(2.5);
        visited.push(active.key);
      }
    }
    expect(visited.length).toBeGreaterThan(3);

    const axeReport = {
      route: "/perfil",
      generatedAtUtc: new Date().toISOString(),
      standard: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"],
      checksCount: axeChecks.length,
      blockingCriticalSeriousTotal: axeChecks.reduce((sum, c) => sum + c.blockingCount, 0),
      checks: axeChecks,
    };
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- Controlled repo path (reports/e2e/perfil-evidence or docs/evidence/W04/P4-007).
    fs.writeFileSync(
      path.join(EVIDENCE_DIR, "axe-perfil-report.json"),
      `${JSON.stringify(axeReport, null, 2)}\n`,
      "utf8",
    );

    // 8. Logout from header -> redirects to / and /perfil requires auth again.
    await page.getByRole("button", { name: "Cerrar sesión" }).first().click();
    await page.waitForURL((url) => url.pathname === "/");
    await page.goto(resolveUrl("/perfil"));
    await expect(page).toHaveURL(/\/entrar\?returnTo=%2Fperfil|\/entrar\?returnTo=\/perfil/);
  });
});
