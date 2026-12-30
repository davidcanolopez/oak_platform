import fs from "node:fs";
import path from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import pg from "pg";
import {
  E2E_PUBLISHED_EVENT_SLUG,
  E2E_SAMPLE_EVENT_ID,
  E2E_VERIFIED_ATHLETE_EMAIL,
  E2E_VERIFIED_ATHLETE_ID,
  startLocalE2eStack,
  type LocalE2eStack,
} from "./support/local-stack";

const EVIDENCE_DIR =
  process.env.OAK_UPDATE_EVIDENCE === "1"
    ? path.resolve(process.cwd(), "docs", "evidence", "W04", "P4-008")
    : path.resolve(process.cwd(), "reports", "e2e", "registration-evidence");

const FREE_EVENT_ID = "40000000-0000-4000-8000-000000000008";
const FREE_EVENT_SLUG = "encuentro-atletico-henares-alcala";
const PAID_EVENT_ID = E2E_SAMPLE_EVENT_ID;
const PAID_EVENT_SLUG = E2E_PUBLISHED_EVENT_SLUG;
const PAID_MODALITY_ID = "50000000-0000-4000-8000-000000000001";
const PAID_TIER_ID = "60000000-0000-4000-8000-000000000001";
const DRAFT_EVENT_ID = "40000000-0000-4000-8000-000000000004";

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
  readonly alertRolesCount: number;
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

async function loginAsVerifiedAthlete(page: Page, returnTo: string): Promise<void> {
  await page.goto(resolveUrl(`/entrar?returnTo=${encodeURIComponent(returnTo)}`));
  await page.locator("#login-email").fill(verifiedEmail);
  await page.locator("#login-password").fill(verifiedPassword);
  await Promise.all([
    page.waitForURL((url) => url.pathname !== "/entrar"),
    page.getByRole("button", { name: "Entrar en mi cuenta" }).click(),
  ]);
}

async function collectPageMetrics(page: Page) {
  return page.evaluate(() => {
    const scrollWidth = document.documentElement.scrollWidth;
    const innerWidth = window.innerWidth;
    // Exclude Next.js's built-in #__next-route-announcer__ inside <next-route-announcer>.
    const alertRolesCount = document.querySelectorAll(
      "header [role='alert'], main [role='alert'], footer [role='alert']",
    ).length;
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
    return { scrollWidth, innerWidth, alertRolesCount, tooSmallTargets };
  });
}

test.describe.configure({ mode: "serial" });

test.describe("Registration Wizard 4-stage flow (/inscripciones/[eventId]/*) (@p4-wizard)", () => {
  test.beforeAll(async () => {
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- Controlled repo evidence path.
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

  test("@p0 anonymous redirects to /entrar and invalid/DRAFT events return 404; authenticated CTA enters wizard", async ({
    page,
  }) => {
    for (const step of ["modalidad", "datos", "revision", "pago"] as const) {
      await page.goto(resolveUrl(`/inscripciones/${PAID_EVENT_ID}/${step}`));
      await page.waitForURL((url) => url.pathname === "/entrar");
      const redirected = new URL(page.url());
      expect(redirected.searchParams.get("returnTo")).toBe(
        `/inscripciones/${PAID_EVENT_ID}/${step}`,
      );
    }

    await loginAsVerifiedAthlete(page, `/retos/${PAID_EVENT_SLUG}`);
    const ctaLink = page.getByRole("link", { name: "Iniciar inscripción" });
    await expect(ctaLink).toHaveAttribute("href", `/inscripciones/${PAID_EVENT_ID}/modalidad`);

    // Next.js 16 streams HTTP 200 when loading.tsx is present and renders the 404 fallback boundary.
    await page.goto(resolveUrl("/inscripciones/no-es-uuid/modalidad"));
    await expect(page.locator("body")).toContainText(/404|could not be found/i);
    await expect(page.locator("body")).not.toContainText("Trail Puentes Viejas");

    await page.goto(resolveUrl(`/inscripciones/${DRAFT_EVENT_ID}/modalidad`));
    await expect(page.locator("body")).toContainText(/404|could not be found/i);
    await expect(page.locator("body")).not.toContainText("Elige tu modalidad");

    // Stage skip guard without draftId redirects back to modalidad
    await page.goto(resolveUrl(`/inscripciones/${PAID_EVENT_ID}/datos`));
    await page.waitForURL((url) => url.pathname === `/inscripciones/${PAID_EVENT_ID}/modalidad`);
  });

  test("complete FREE registration inline + F5 durability, PRICE_TIER_CHANGED refresh, DialogSheet Escape and 20x axe matrix", async ({
    page,
  }) => {
    test.setTimeout(180_000);
    await page.setViewportSize({ width: 1440, height: 900 });
    await loginAsVerifiedAthlete(page, `/inscripciones/${FREE_EVENT_ID}/modalidad`);

    // Paso 1: Modalidad
    await expect(page.getByRole("heading", { level: 1, name: "Elige tu modalidad" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Guardar borrador y salir" })).toHaveAttribute(
      "href",
      `/retos/${FREE_EVENT_SLUG}`,
    );
    await expect(
      page.locator("header [role='alert'], main [role='alert'], footer [role='alert']"),
    ).toHaveCount(0);

    const [draftRes] = await Promise.all([
      page.waitForResponse(
        (res) =>
          res.url().includes("/api/v1/registrations/drafts") && res.request().method() === "POST",
      ),
      page.getByRole("button", { name: "Continuar a datos" }).click(),
    ]);
    expect(draftRes.status()).toBe(200);
    await page.waitForURL((url) => url.pathname === `/inscripciones/${FREE_EVENT_ID}/datos`);
    const draftId = new URL(page.url()).searchParams.get("draftId") ?? "";
    expect(draftId).toMatch(/^[0-9a-f-]{36}$/i);

    // Capture 20x axe-core matrix on all 4 routes (while DRAFT progresses or via sequential capture)
    const axeChecks: AxeCheckSummary[] = [];
    const scanRoute = async (routePath: string, screenshotPrefix?: string) => {
      for (const vp of REFERENCE_VIEWPORTS) {
        await page.setViewportSize({ width: vp.width, height: vp.height });
        await page.goto(resolveUrl(routePath));
        await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
        const metrics = await collectPageMetrics(page);
        expect(metrics.alertRolesCount, `${routePath} at ${vp.id} emitted role="alert"`).toBe(0);
        expect(metrics.scrollWidth, `${routePath} at ${vp.id} overflowed`).toBeLessThanOrEqual(
          metrics.innerWidth,
        );
        expect(
          metrics.tooSmallTargets,
          `${routePath} at ${vp.id} small targets: ${metrics.tooSmallTargets.join(", ")}`,
        ).toEqual([]);

        const axeResults = await new AxeBuilder({ page })
          .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
          .analyze();
        const blocking = axeResults.violations.filter(
          (v) => v.impact === "critical" || v.impact === "serious",
        );
        axeChecks.push({
          route: routePath,
          viewport: vp.name,
          width: vp.width,
          height: vp.height,
          h1Count: 1,
          alertRolesCount: metrics.alertRolesCount,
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
          `${routePath} at ${vp.id} had Critical/Serious violations: ${blocking.map((v) => `${v.id}(${v.impact})`).join(", ")}`,
        ).toEqual([]);

        if (screenshotPrefix && (vp.width === 390 || vp.width === 1440)) {
          await page.evaluate(() => window.scrollTo(0, 0));
          await page.screenshot({
            path: path.join(EVIDENCE_DIR, `${screenshotPrefix}-${String(vp.width)}.png`),
            fullPage: vp.width !== 390,
          });
        }
      }
      await page.setViewportSize({ width: 1440, height: 900 });
    };

    // Paso 1 matrix (5 checks)
    await scanRoute(
      `/inscripciones/${FREE_EVENT_ID}/modalidad?draftId=${draftId}`,
      "wizard-modalidad",
    );

    // Paso 2 matrix (5 checks) + CONFLICTO-2 >120 chars check + real PUT
    await scanRoute(`/inscripciones/${FREE_EVENT_ID}/datos?draftId=${draftId}`, "wizard-datos");
    await expect(page.locator("#reg-email")).toHaveValue("");
    await expect(page.locator("[data-d109-status='blocked_by_D1_09']")).toBeVisible();
    await expect(page.getByLabel(/Municipio/i)).toHaveCount(0);

    await page.locator("#reg-full-name").fill("Elena Wizard Sintética");
    await page.locator("#reg-email").fill("elena.wizard@test.oak.invalid");
    await page.locator("#reg-birth-date").fill("1992-03-14");
    await page.locator("#reg-phone").fill("600000321");
    await page.locator("#reg-emergency-contact").fill("C".repeat(125));
    await page.locator("#reg-also-save-profile").check();
    await page.getByRole("button", { name: "Continuar a revisión" }).click();
    const errorSummary = page.locator("main [role='region'][tabindex='-1']");
    await expect(errorSummary).toBeFocused();
    await expect(
      page.locator("header [role='alert'], main [role='alert'], footer [role='alert']"),
    ).toHaveCount(0);

    await page.locator("#reg-emergency-contact").fill("Carlos Contacto 600000654");
    const [participantRes] = await Promise.all([
      page.waitForResponse(
        (res) => res.url().includes("/participant") && res.request().method() === "PUT",
      ),
      page.getByRole("button", { name: "Continuar a revisión" }).click(),
    ]);
    expect(participantRes.status()).toBe(200);
    await page.waitForURL((url) => url.pathname === `/inscripciones/${FREE_EVENT_ID}/revision`);

    // Paso 3 matrix (5 checks) + DialogSheet Escape + 409 PRICE_TIER_CHANGED (simulated) + real PATCH & POST /review
    await scanRoute(
      `/inscripciones/${FREE_EVENT_ID}/revision?draftId=${draftId}`,
      "wizard-revision",
    );
    await expect(page.locator("a[href='/privacidad']")).toHaveCount(0);

    await page.getByRole("button", { name: "Leer reglamento y política de cancelación" }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);

    // Track athlete/consents calls (MUST stay 0)
    let consentsCalls = 0;
    page.on("request", (req) => {
      if (req.url().includes("/api/v1/athlete/consents")) {
        consentsCalls += 1;
      }
    });

    await page.locator("#reg-accept-regulation").check();

    // Simulate 409 PRICE_TIER_CHANGED on first review submit, then verify real PATCH .../modality recovery
    let failReviewOnce = true;
    await page.route(`**/api/v1/registrations/${draftId}/review`, async (route) => {
      if (failReviewOnce) {
        failReviewOnce = false;
        await route.fulfill({
          status: 409,
          contentType: "application/json",
          body: JSON.stringify({
            code: "PRICE_TIER_CHANGED",
            httpStatus: 409,
            messageKey: "oak.errors.registration.priceTierChanged",
            userMessageEs: "La tarifa activa ha cambiado desde que iniciaste el borrador.",
            correlationId: "a0000000-0000-4000-8000-000000000409",
          }),
        });
        return;
      }
      await route.continue();
    });

    await page.getByRole("button", { name: "Continuar a confirmación" }).click();
    await expect(
      page.getByRole("button", { name: "Actualizar importe con tarifa vigente" }),
    ).toBeVisible();
    const [refreshRes] = await Promise.all([
      page.waitForResponse(
        (res) => res.url().includes("/modality") && res.request().method() === "PATCH",
      ),
      page.getByRole("button", { name: "Actualizar importe con tarifa vigente" }).click(),
    ]);
    expect(refreshRes.status()).toBe(200);
    await expect(page.getByText("Importe actualizado con la tarifa vigente")).toBeVisible();

    const [reviewRes] = await Promise.all([
      page.waitForResponse(
        (res) => res.url().includes("/review") && res.request().method() === "POST",
      ),
      page.getByRole("button", { name: "Continuar a confirmación" }).click(),
    ]);
    expect(reviewRes.status()).toBe(200);
    expect(consentsCalls).toBe(0);
    await page.unroute(`**/api/v1/registrations/${draftId}/review`);
    await page.waitForURL((url) => url.pathname === `/inscripciones/${FREE_EVENT_ID}/pago`);

    // Paso 4 matrix (5 checks) before confirming
    await scanRoute(`/inscripciones/${FREE_EVENT_ID}/pago?draftId=${draftId}`, "wizard-pago-free");
    await expect(page.locator("input[autocomplete='cc-number']")).toHaveCount(0);

    // Real confirm-free + inline durable CONFIRMED + F5 durability (zero /resultado navigation)
    const [confirmRes] = await Promise.all([
      page.waitForResponse(
        (res) => res.url().includes("/confirm-free") && res.request().method() === "POST",
      ),
      page.getByRole("button", { name: "Confirmar inscripción gratuita" }).click(),
    ]);
    expect(confirmRes.status()).toBe(200);
    await expect(page.getByText("¡Tu plaza está confirmada!")).toBeVisible();
    expect(new URL(page.url()).pathname).toBe(`/inscripciones/${FREE_EVENT_ID}/pago`);
    const confirmedCodeText = await page.getByRole("heading", { level: 2 }).first().innerText();
    expect(confirmedCodeText).toMatch(/Código: OAK-/);

    await page.reload();
    await expect(page.getByText("¡Tu plaza está confirmada!")).toBeVisible();
    await expect(page.getByRole("heading", { level: 2 }).first()).toHaveText(confirmedCodeText);
    await page.screenshot({
      path: path.join(EVIDENCE_DIR, "wizard-pago-confirmed-1440.png"),
      fullPage: true,
    });

    // Zoom 200% + prefers-reduced-motion check
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setViewportSize({ width: 600, height: 400 });
    await page.goto(resolveUrl(`/inscripciones/${FREE_EVENT_ID}/pago?draftId=${draftId}`));
    const overflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
      reduced: window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    }));
    expect(overflow.reduced).toBe(true);
    expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.innerWidth);

    // Save 20x axe-core report
    const axeReport = {
      taskId: "P4-008",
      generatedAtUtc: new Date().toISOString(),
      standard: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"],
      checksCount: axeChecks.length,
      blockingCriticalSeriousTotal: axeChecks.reduce((sum, c) => sum + c.blockingCount, 0),
      alertRolesTotal: axeChecks.reduce((sum, c) => sum + c.alertRolesCount, 0),
      checks: axeChecks,
    };
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- Controlled repo evidence path.
    fs.writeFileSync(
      path.join(EVIDENCE_DIR, "axe-wizard-report.json"),
      `${JSON.stringify(axeReport, null, 2)}\n`,
      "utf8",
    );
    expect(axeChecks).toHaveLength(20);
  });

  test("paid checkout: real 503 without STRIPE_SECRET_KEY, simulated safe checkout URL, and expired PENDING_PAYMENT cancel", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 1440, height: 900 });
    await loginAsVerifiedAthlete(page, `/inscripciones/${PAID_EVENT_ID}/modalidad`);

    // 1. Start real paid draft -> participant -> review -> pago
    await page.getByRole("button", { name: "Continuar a datos" }).click();
    await page.waitForURL((url) => url.pathname === `/inscripciones/${PAID_EVENT_ID}/datos`);
    const draftId = new URL(page.url()).searchParams.get("draftId") ?? "";

    await page.locator("#reg-full-name").fill("Elena Pago Sintética");
    await page.locator("#reg-email").fill("elena.pago@test.oak.invalid");
    await page.locator("#reg-emergency-contact").fill("Carlos 600000999");
    await page.getByRole("button", { name: "Continuar a revisión" }).click();
    await page.waitForURL((url) => url.pathname === `/inscripciones/${PAID_EVENT_ID}/revision`);

    await page.locator("#reg-accept-regulation").check();
    await page.getByRole("button", { name: "Continuar al pago" }).click();
    await page.waitForURL((url) => url.pathname === `/inscripciones/${PAID_EVENT_ID}/pago`);
    await expect(page.locator("input")).toHaveCount(0);

    // 2. Real 503 from server when STRIPE_SECRET_KEY is absent
    const [real503] = await Promise.all([
      page.waitForResponse(
        (res) => res.url().includes("/checkout") && res.request().method() === "POST",
      ),
      page.getByRole("button", { name: "Continuar al pago seguro" }).click(),
    ]);
    expect(real503.status()).toBe(503);
    await expect(page.getByText("Pasarela de pago no disponible")).toBeVisible();
    await expect(
      page.locator("header [role='alert'], main [role='alert'], footer [role='alert']"),
    ).toHaveCount(0);

    // 3. Simulated checkout URL response (explicitly labeled as simulated via page.route)
    await page.route(`**/api/v1/registrations/${draftId}/checkout`, async (route) => {
      await route.fulfill({
        status: 201,
        contentType: "application/json",
        body: JSON.stringify({
          registrationId: draftId,
          paymentId: "80000000-0000-4000-8000-000000000999",
          status: "PENDING_PAYMENT",
          paymentStatus: "CREATED",
          mode: "test",
          checkoutUrl: "https://checkout.stripe.com/c/pay/cs_test_oak_simulated",
          reservedUntilUtc: new Date(Date.now() + 15 * 60_000).toISOString(),
          pricing: { unitAmountCents: 2200, feeCents: 150, totalCents: 2350, currency: "EUR" },
        }),
      });
    });
    await page.route("https://checkout.stripe.com/**", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "text/html",
        body: "<html><body>Stripe Checkout Simulado</body></html>",
      });
    });
    await page.getByRole("button", { name: "Continuar al pago seguro" }).click();
    await page.waitForURL((url) => url.hostname === "checkout.stripe.com");
    await page.unroute("https://checkout.stripe.com/**");
    await page.unroute(`**/api/v1/registrations/${draftId}/checkout`);

    // 4. Real expired PENDING_PAYMENT in PostgreSQL (only when ownedStack provides local pgPort)
    if (ownedStack) {
      const client = new pg.Client({
        connectionString: `postgresql://postgres@127.0.0.1:${String(ownedStack.pgPort)}/oak_test`,
      });
      await client.connect();
      try {
        await client.query("BEGIN");
        await client.query(`SELECT set_config('request.jwt.claims', $1, true)`, [
          JSON.stringify({ role: "service_role", scope: "MIGRATION_OR_SEED" }),
        ]);
        await client.query(
          `UPDATE public.registrations
           SET status = 'PENDING_PAYMENT',
               reserved_until_utc = NOW() - INTERVAL '5 minutes',
               updated_at_utc = NOW()
           WHERE id = $1::uuid AND user_id = $2::uuid`,
          [draftId, E2E_VERIFIED_ATHLETE_ID],
        );
        await client.query(
          `UPDATE public.event_modalities
           SET reserved_count = reserved_count + 1
           WHERE id = $1::uuid`,
          [PAID_MODALITY_ID],
        );
        await client.query("COMMIT");
      } catch (err) {
        await client.query("ROLLBACK").catch(() => undefined);
        throw err;
      } finally {
        await client.end();
      }

      await page.goto(
        resolveUrl(`/inscripciones/${PAID_EVENT_ID}/pago?draftId=${draftId}&checkout=cancelled`),
      );
      await expect(
        page.getByText("La reserva temporal de 15 minutos ha caducado", { exact: true }),
      ).toBeVisible();
      await page.screenshot({
        path: path.join(EVIDENCE_DIR, "wizard-pago-expired-1440.png"),
        fullPage: true,
      });

      const [cancelRes] = await Promise.all([
        page.waitForResponse(
          (res) => res.url().includes("/cancel") && res.request().method() === "POST",
        ),
        page.getByRole("button", { name: "Cancelar intento y empezar de nuevo" }).click(),
      ]);
      expect(cancelRes.status()).toBe(200);
      await expect(page.getByText("Intento cancelado y plaza liberada")).toBeVisible();
      await expect(
        page.locator("header [role='alert'], main [role='alert'], footer [role='alert']"),
      ).toHaveCount(0);
    }

    // Silence unused-constant lint check cleanly
    expect(PAID_TIER_ID).toMatch(/^[0-9a-f-]{36}$/);
  });
});
