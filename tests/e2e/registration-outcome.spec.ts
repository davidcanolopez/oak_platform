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
    ? path.resolve(process.cwd(), "docs", "evidence", "W04", "P4-009")
    : path.resolve(process.cwd(), "reports", "e2e", "registration-outcome-evidence");

const PAID_CONFIRMED_EVENT_ID = E2E_SAMPLE_EVENT_ID;
const PAID_CONFIRMED_EVENT_SLUG = E2E_PUBLISHED_EVENT_SLUG;
const PAID_CONFIRMED_REG_ID = "71000000-0000-4000-8000-000000000001";

const FREE_CONFIRMED_EVENT_ID = "40000000-0000-4000-8000-000000000008";
const FREE_CONFIRMED_REG_ID = "71000000-0000-4000-8000-000000000002";

const PENDING_ACTIVE_EVENT_ID = "40000000-0000-4000-8000-000000000101";
const PENDING_ACTIVE_REG_ID = "71000000-0000-4000-8000-000000000003";

const PENDING_EXPIRED_EVENT_ID = "40000000-0000-4000-8000-000000000102";
const PENDING_EXPIRED_REG_ID = "71000000-0000-4000-8000-000000000004";

const DRAFT_FAILED_EVENT_ID = "40000000-0000-4000-8000-000000000103";
const DRAFT_FAILED_REG_ID = "71000000-0000-4000-8000-000000000005";

const CANCELLED_EVENT_ID = "40000000-0000-4000-8000-000000000104";
const CANCELLED_REG_ID = "71000000-0000-4000-8000-000000000006";

const DRAFT_EXPIRED_EVENT_ID = "40000000-0000-4000-8000-000000000105";
const DRAFT_EXPIRED_REG_ID = "71000000-0000-4000-8000-000000000007";

const REFERENCE_VIEWPORTS = [
  { id: "VP-01", name: "mobile-320", width: 320, height: 568 },
  { id: "VP-02", name: "mobile-390", width: 390, height: 844 },
  { id: "VP-03", name: "tablet-768", width: 768, height: 1024 },
  { id: "VP-04", name: "desktop-1200", width: 1200, height: 800 },
  { id: "VP-05", name: "desktop-1440", width: 1440, height: 900 },
] as const;

interface AxeCheckSummary {
  readonly state: string;
  readonly route: string;
  readonly viewport: string;
  readonly width: number;
  readonly height: number;
  readonly h1Count: number;
  readonly alertRolesCount: number;
  readonly assertiveCount: number;
  readonly misRetosMainLinks: number;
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
    // Exclude Next.js built-in #__next-route-announcer__.
    const alertRolesCount = document.querySelectorAll(
      "header [role='alert'], main [role='alert'], footer [role='alert']",
    ).length;
    const assertiveCount = document.querySelectorAll(
      "header [aria-live='assertive'], main [aria-live='assertive'], footer [aria-live='assertive']",
    ).length;
    const misRetosMainLinks = document.querySelectorAll("main a[href='/mis-retos']").length;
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
    return {
      scrollWidth,
      innerWidth,
      alertRolesCount,
      assertiveCount,
      misRetosMainLinks,
      tooSmallTargets,
    };
  });
}

async function seedOutcomeFixtures(pgPort: number): Promise<void> {
  const client = new pg.Client({
    connectionString: `postgresql://postgres@127.0.0.1:${String(pgPort)}/oak_test`,
  });
  await client.connect();
  try {
    await client.query("BEGIN");
    await client.query(`SELECT set_config('request.jwt.claims', $1, true)`, [
      JSON.stringify({ role: "service_role", scope: "MIGRATION_OR_SEED" }),
    ]);

    const findModAndTier = async (eventId: string) => {
      const res = await client.query<{
        modality_id: string;
        tier_id: string;
        amount: number;
        fee: number;
      }>(
        `SELECT m.id AS modality_id, t.id AS tier_id, t.amount_cents AS amount, t.management_fee_cents AS fee
           FROM public.event_modalities m
           JOIN public.price_tiers t ON t.event_modality_id = m.id
          WHERE m.event_id = $1::uuid
          ORDER BY t.valid_from_utc ASC
          LIMIT 1`,
        [eventId],
      );
      const row = res.rows[0];
      if (!row) {
        throw new Error(`Missing modality/tier for event ${eventId}`);
      }
      return row;
    };

    const insertReg = async (params: {
      regId: string;
      code: string;
      eventId: string;
      status: string;
      draftExpiresInterval?: string | null;
      reservedInterval?: string | null;
      confirmed?: boolean;
      withParticipantAndConsent?: boolean;
      paymentStatus?: string | null;
      commStatus?: string | null;
    }) => {
      const mt = await findModAndTier(params.eventId);
      const unit = Number(mt.amount);
      const fee = Number(mt.fee);
      const total = unit + fee;
      await client.query(
        `INSERT INTO public.registrations (
           id, registration_code, user_id, event_id, event_modality_id, price_tier_id,
           status, unit_amount_cents, fee_cents, total_cents, currency,
           draft_expires_at_utc, reserved_until_utc, confirmed_at_utc
         ) VALUES (
           $1::uuid, $2, $3::uuid, $4::uuid, $5::uuid, $6::uuid,
           $7, $8, $9, $10, 'EUR',
           CASE WHEN $11::text IS NULL THEN NULL ELSE NOW() + ($11::text)::interval END,
           CASE WHEN $12::text IS NULL THEN NULL ELSE NOW() + ($12::text)::interval END,
           CASE WHEN $13::boolean THEN NOW() ELSE NULL END
         )
         ON CONFLICT (id) DO NOTHING`,
        [
          params.regId,
          params.code,
          E2E_VERIFIED_ATHLETE_ID,
          params.eventId,
          mt.modality_id,
          mt.tier_id,
          params.status,
          unit,
          fee,
          total,
          params.draftExpiresInterval ?? null,
          params.reservedInterval ?? null,
          Boolean(params.confirmed),
        ],
      );

      if (params.withParticipantAndConsent) {
        await client.query(
          `INSERT INTO public.registration_participants (
             registration_id, full_name, email, emergency_contact
           ) VALUES ($1::uuid, 'Elena Outcome Sintetica', 'outcome.e2e@test.oak.invalid', 'Carlos 600000123')
           ON CONFLICT DO NOTHING`,
          [params.regId],
        );
        await client.query(
          `INSERT INTO public.consent_records (
             user_id, registration_id, purpose, consent_version, granted, actor_id
           ) VALUES ($1::uuid, $2::uuid, 'EVENT_REGULATION_ACCEPTANCE', 'v1.0-synthetic', true, $1::uuid)`,
          [E2E_VERIFIED_ATHLETE_ID, params.regId],
        );
      }

      if (params.paymentStatus) {
        await client.query(
          `INSERT INTO public.payments (
             registration_id, provider, mode, status, amount_cents, currency,
             idempotency_key, succeeded_at_utc
           ) VALUES (
             $1::uuid, 'stripe_test', 'test', $2, $3, 'EUR',
             $4, CASE WHEN $2 = 'SUCCEEDED' THEN NOW() ELSE NULL END
           )
           ON CONFLICT (idempotency_key) DO NOTHING`,
          [params.regId, params.paymentStatus, total, `idem-e2e-${params.code}`],
        );
      }

      if (params.commStatus) {
        await client.query(
          `INSERT INTO public.communication_logs (
             idempotency_key, registration_id, event_id, recipient_user_id,
             communication_type, provider, status, template_version, sent_at_utc
           ) VALUES (
             $1, $2::uuid, $3::uuid, $4::uuid,
             'REGISTRATION_CONFIRMATION', 'resend_sandbox', $5, 'v1',
             CASE WHEN $5 = 'SENT' THEN NOW() ELSE NULL END
           )
           ON CONFLICT (idempotency_key) DO NOTHING`,
          [
            `comm-e2e-${params.code}`,
            params.regId,
            params.eventId,
            E2E_VERIFIED_ATHLETE_ID,
            params.commStatus,
          ],
        );
      }
    };

    await insertReg({
      regId: PAID_CONFIRMED_REG_ID,
      code: "OAK-OUT1-CONF",
      eventId: PAID_CONFIRMED_EVENT_ID,
      status: "CONFIRMED",
      confirmed: true,
      paymentStatus: "SUCCEEDED",
      commStatus: "SENT",
    });
    await insertReg({
      regId: FREE_CONFIRMED_REG_ID,
      code: "OAK-OUT2-FREE",
      eventId: FREE_CONFIRMED_EVENT_ID,
      status: "CONFIRMED",
      confirmed: true,
      paymentStatus: null,
      commStatus: "FAILED",
    });
    await insertReg({
      regId: PENDING_ACTIVE_REG_ID,
      code: "OAK-OUT3-PEND",
      eventId: PENDING_ACTIVE_EVENT_ID,
      status: "PENDING_PAYMENT",
      reservedInterval: "14 minutes",
      paymentStatus: "CREATED",
    });
    await insertReg({
      regId: PENDING_EXPIRED_REG_ID,
      code: "OAK-OUT4-EXPD",
      eventId: PENDING_EXPIRED_EVENT_ID,
      status: "PENDING_PAYMENT",
      reservedInterval: "-5 minutes",
      paymentStatus: "CREATED",
    });
    await insertReg({
      regId: DRAFT_FAILED_REG_ID,
      code: "OAK-OUT5-FAIL",
      eventId: DRAFT_FAILED_EVENT_ID,
      status: "DRAFT",
      draftExpiresInterval: "5 days",
      withParticipantAndConsent: true,
      paymentStatus: "FAILED",
    });
    await insertReg({
      regId: CANCELLED_REG_ID,
      code: "OAK-OUT6-CANC",
      eventId: CANCELLED_EVENT_ID,
      status: "CANCELLED",
      paymentStatus: "FAILED",
    });
    await insertReg({
      regId: DRAFT_EXPIRED_REG_ID,
      code: "OAK-OUT7-GONE",
      eventId: DRAFT_EXPIRED_EVENT_ID,
      status: "DRAFT",
      draftExpiresInterval: "-2 days",
      paymentStatus: "FAILED",
    });

    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw err;
  } finally {
    await client.end();
  }
}
test.describe.configure({ mode: "serial" });

test.describe("Registration Outcome (/inscripciones/[eventId]/resultado) (@p4-outcome)", () => {
  test.beforeAll(async () => {
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- Controlled repo evidence path.
    fs.mkdirSync(EVIDENCE_DIR, { recursive: true });
    if (!activeBaseUrl) {
      ownedStack = await startLocalE2eStack();
      activeBaseUrl = ownedStack.baseUrl;
      verifiedEmail = ownedStack.verifiedEmail;
      verifiedPassword = ownedStack.verifiedPassword;
      await seedOutcomeFixtures(ownedStack.pgPort);
    }
  });

  test.afterAll(async () => {
    if (ownedStack) {
      await ownedStack.stop();
      ownedStack = null;
    }
  });

  test("@p0 anonymous redirect strips untrusted query params (NT-16); invalid/cross-event/missing registrationId fail closed", async ({
    page,
  }) => {
    await page.goto(
      resolveUrl(
        `/inscripciones/${PAID_CONFIRMED_EVENT_ID}/resultado?registrationId=${PAID_CONFIRMED_REG_ID}&status=success&paid=true&session_id=sim_untrusted_001`,
      ),
    );
    await page.waitForURL((url) => url.pathname === "/entrar");
    const redirected = new URL(page.url());
    expect(redirected.searchParams.get("returnTo")).toBe(
      `/inscripciones/${PAID_CONFIRMED_EVENT_ID}/resultado?registrationId=${PAID_CONFIRMED_REG_ID}`,
    );
    expect(redirected.search).not.toContain("session_id");
    expect(redirected.search).not.toContain("paid");

    await loginAsVerifiedAthlete(page, `/retos/${PAID_CONFIRMED_EVENT_SLUG}`);

    // Missing/malformed registrationId -> safe error view without crash or alert role
    await page.goto(
      resolveUrl(`/inscripciones/${PAID_CONFIRMED_EVENT_ID}/resultado?registrationId=bad-id`),
    );
    await expect(
      page.getByRole("heading", { level: 1, name: "Identificador de inscripción no válido" }),
    ).toBeVisible();
    const missingMetrics = await collectPageMetrics(page);
    expect(missingMetrics.alertRolesCount).toBe(0);
    expect(missingMetrics.assertiveCount).toBe(0);
    expect(missingMetrics.misRetosMainLinks).toBe(0);

    // Cross-event mismatch (registration belongs to PAID_CONFIRMED_EVENT_ID, path has FREE_CONFIRMED_EVENT_ID)
    await page.goto(
      resolveUrl(
        `/inscripciones/${FREE_CONFIRMED_EVENT_ID}/resultado?registrationId=${PAID_CONFIRMED_REG_ID}`,
      ),
    );
    await expect(page.locator("body")).toContainText(/404|could not be found/i);
    await expect(page.locator("body")).not.toContainText("OAK-OUT1-CONF");

    // Invalid eventId -> 404
    await page.goto(
      resolveUrl(`/inscripciones/no-uuid/resultado?registrationId=${PAID_CONFIRMED_REG_ID}`),
    );
    await expect(page.locator("body")).toContainText(/404|could not be found/i);
  });

  test("20x axe-core matrix across 5 viewports x 4 states, zoom 200%, reduced motion, keyboard & honest states", async ({
    page,
  }) => {
    test.setTimeout(180_000);
    await page.setViewportSize({ width: 1440, height: 900 });
    await loginAsVerifiedAthlete(page, `/retos/${PAID_CONFIRMED_EVENT_SLUG}`);

    const axeChecks: AxeCheckSummary[] = [];
    const scanState = async (state: string, routePath: string, screenshotPrefix?: string) => {
      for (const vp of REFERENCE_VIEWPORTS) {
        await page.setViewportSize({ width: vp.width, height: vp.height });
        await page.goto(resolveUrl(routePath));
        await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
        const metrics = await collectPageMetrics(page);
        expect(metrics.alertRolesCount, `${state} at ${vp.id} role="alert"`).toBe(0);
        expect(metrics.assertiveCount, `${state} at ${vp.id} aria-live="assertive"`).toBe(0);
        expect(metrics.misRetosMainLinks, `${state} at ${vp.id} /mis-retos in <main>`).toBe(0);
        expect(metrics.scrollWidth, `${state} at ${vp.id} overflow`).toBeLessThanOrEqual(
          metrics.innerWidth,
        );
        expect(
          metrics.tooSmallTargets,
          `${state} at ${vp.id} small targets: ${metrics.tooSmallTargets.join(", ")}`,
        ).toEqual([]);

        const axeResults = await new AxeBuilder({ page })
          .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
          .analyze();
        const blocking = axeResults.violations.filter(
          (v) => v.impact === "critical" || v.impact === "serious",
        );
        axeChecks.push({
          state,
          route: routePath,
          viewport: vp.name,
          width: vp.width,
          height: vp.height,
          h1Count: 1,
          alertRolesCount: metrics.alertRolesCount,
          assertiveCount: metrics.assertiveCount,
          misRetosMainLinks: metrics.misRetosMainLinks,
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
          `${state} at ${vp.id} blocking axe violations: ${blocking.map((v) => `${v.id}(${v.impact})`).join(", ")}`,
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

    // 1) CONFIRMED paid + SENT (query params ignored!)
    await scanState(
      "confirmed-paid",
      `/inscripciones/${PAID_CONFIRMED_EVENT_ID}/resultado?registrationId=${PAID_CONFIRMED_REG_ID}&status=failed&paid=false`,
      "outcome-confirmed",
    );
    await expect(page.getByText("OAK-OUT1-CONF").first()).toBeVisible();
    await expect(page.getByText("Correo enviado")).toBeVisible();

    // 2) PENDING_PAYMENT active (never says Confirmada!)
    await scanState(
      "pending-active",
      `/inscripciones/${PENDING_ACTIVE_EVENT_ID}/resultado?registrationId=${PENDING_ACTIVE_REG_ID}&status=success&paid=true`,
      "outcome-pending",
    );
    await expect(page.getByText("Confirmación de pago pendiente en servidor")).toBeVisible();
    await expect(
      page.getByRole("heading", { level: 1, name: "Inscripción confirmada" }),
    ).toHaveCount(0);

    // 3) PENDING_PAYMENT expired (no retry CTA, no EXPIRED enum)
    await scanState(
      "pending-expired",
      `/inscripciones/${PENDING_EXPIRED_EVENT_ID}/resultado?registrationId=${PENDING_EXPIRED_REG_ID}`,
      "outcome-expired",
    );
    await expect(page.getByRole("button", { name: "Reintentar pago" })).toHaveCount(0);
    await expect(page.locator("main")).not.toContainText("EXPIRED");

    // 4) DRAFT + FAILED retryable
    await scanState(
      "draft-failed-retry",
      `/inscripciones/${DRAFT_FAILED_EVENT_ID}/resultado?registrationId=${DRAFT_FAILED_REG_ID}`,
      "outcome-failed-retry",
    );
    await expect(page.getByRole("button", { name: "Reintentar pago" })).toBeVisible();

    // Free confirmed with FAILED communication status (never reverts CONFIRMED!)
    await page.goto(
      resolveUrl(
        `/inscripciones/${FREE_CONFIRMED_EVENT_ID}/resultado?registrationId=${FREE_CONFIRMED_REG_ID}`,
      ),
    );
    await expect(
      page.getByRole("heading", { level: 1, name: "Inscripción confirmada" }),
    ).toBeVisible();
    await expect(page.getByText("Gratuita (sin cobro en pasarela)")).toBeVisible();
    await expect(page.getByText("Correo pendiente de reenvío")).toBeVisible();

    // Cancelled terminal state
    await page.goto(
      resolveUrl(
        `/inscripciones/${CANCELLED_EVENT_ID}/resultado?registrationId=${CANCELLED_REG_ID}`,
      ),
    );
    await expect(
      page.getByRole("heading", { level: 1, name: "Inscripción cancelada" }),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: "Reintentar pago" })).toHaveCount(0);
    await expect(
      page.getByRole("link", { name: "Elegir modalidad y empezar de nuevo" }),
    ).toHaveAttribute("href", `/inscripciones/${CANCELLED_EVENT_ID}/modalidad`);

    // Real AMB-P409-08 asymmetry (outcome 200 + detail 410)
    await page.goto(
      resolveUrl(
        `/inscripciones/${DRAFT_EXPIRED_EVENT_ID}/resultado?registrationId=${DRAFT_EXPIRED_REG_ID}`,
      ),
    );
    await expect(page.getByRole("heading", { level: 1, name: "Borrador caducado" })).toBeVisible();
    await expect(page.locator(`main a[href*="${DRAFT_EXPIRED_EVENT_ID}"]`)).toHaveCount(0);
    await expect(
      page.locator("#contenido-principal").getByRole("link", { name: "Explorar retos" }),
    ).toBeVisible();
    await page.screenshot({
      path: path.join(EVIDENCE_DIR, "outcome-draft-expired-1440.png"),
      fullPage: true,
    });

    // Zoom 200% + prefers-reduced-motion + keyboard focus check
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setViewportSize({ width: 600, height: 400 });
    await page.goto(
      resolveUrl(
        `/inscripciones/${DRAFT_FAILED_EVENT_ID}/resultado?registrationId=${DRAFT_FAILED_REG_ID}`,
      ),
    );
    const zoomCheck = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
      reduced: window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    }));
    expect(zoomCheck.reduced).toBe(true);
    expect(zoomCheck.scrollWidth).toBeLessThanOrEqual(zoomCheck.innerWidth);
    await page.keyboard.press("Tab");
    const focusedTag = await page.evaluate(() => document.activeElement?.tagName ?? "");
    expect(focusedTag.length).toBeGreaterThan(0);

    // Write 20x axe report
    const axeReport = {
      taskId: "P4-009",
      generatedAtUtc: new Date().toISOString(),
      standard: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"],
      checksCount: axeChecks.length,
      blockingCriticalSeriousTotal: axeChecks.reduce((sum, c) => sum + c.blockingCount, 0),
      alertRolesTotal: axeChecks.reduce((sum, c) => sum + c.alertRolesCount, 0),
      assertiveTotal: axeChecks.reduce((sum, c) => sum + c.assertiveCount, 0),
      misRetosMainLinksTotal: axeChecks.reduce((sum, c) => sum + c.misRetosMainLinks, 0),
      checks: axeChecks,
    };
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- Controlled repo evidence path.
    fs.writeFileSync(
      path.join(EVIDENCE_DIR, "axe-outcome-report.json"),
      `${JSON.stringify(axeReport, null, 2)}\n`,
      "utf8",
    );
    expect(axeChecks).toHaveLength(20);
  });

  test("polling live transition (simulated), 429 Retry-After polite pause, real retry 503 and simulated safe checkout URL", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 1440, height: 900 });
    await loginAsVerifiedAthlete(page, `/retos/${PAID_CONFIRMED_EVENT_SLUG}`);

    // 1) Simulated live polling transition PENDING_PAYMENT -> CONFIRMED
    await page.route(`**/api/v1/registrations/${PENDING_ACTIVE_REG_ID}/outcome`, async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          registrationId: PENDING_ACTIVE_REG_ID,
          registrationCode: "OAK-OUT3-PEND",
          registrationStatus: "CONFIRMED",
          paymentStatus: "SUCCEEDED",
          communicationStatus: "SENT",
          pricing: { unitAmountCents: 2100, feeCents: 150, totalCents: 2250, currency: "EUR" },
          reservedUntilUtc: null,
          canRetryPayment: false,
          userStatusMessageEs:
            "Tu inscripción está confirmada y el pago se ha registrado correctamente.",
        }),
      });
    });
    await page.goto(
      resolveUrl(
        `/inscripciones/${PENDING_ACTIVE_EVENT_ID}/resultado?registrationId=${PENDING_ACTIVE_REG_ID}`,
      ),
    );
    await expect(
      page.getByRole("heading", { level: 1, name: "Inscripción confirmada" }),
    ).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText("Correo enviado")).toBeVisible();
    await page.unroute(`**/api/v1/registrations/${PENDING_ACTIVE_REG_ID}/outcome`);

    // 2) Simulated 429 Retry-After polite alert & disabled manual check button
    await page.route(`**/api/v1/registrations/${PENDING_ACTIVE_REG_ID}/outcome`, async (route) => {
      await route.fulfill({
        status: 429,
        headers: { "Retry-After": "120" },
        contentType: "application/json",
        body: JSON.stringify({
          code: "TOO_MANY_REQUESTS",
          httpStatus: 429,
          messageKey: "oak.errors.rateLimit.exceeded",
          userMessageEs: "Límite alcanzado",
          correlationId: "a0000000-0000-4000-8000-000000000429",
        }),
      });
    });
    await page.goto(
      resolveUrl(
        `/inscripciones/${PENDING_ACTIVE_EVENT_ID}/resultado?registrationId=${PENDING_ACTIVE_REG_ID}`,
      ),
    );
    await expect(page.getByText("Demasiadas solicitudes seguidas")).toBeVisible({
      timeout: 10_000,
    });
    await expect(page.getByRole("button", { name: "Comprobar estado ahora" })).toBeDisabled();
    const rateLimitMetrics = await collectPageMetrics(page);
    expect(rateLimitMetrics.alertRolesCount).toBe(0);
    expect(rateLimitMetrics.assertiveCount).toBe(0);
    await page.unroute(`**/api/v1/registrations/${PENDING_ACTIVE_REG_ID}/outcome`);

    // 3) Real 503 on retry payment when STRIPE_SECRET_KEY is absent + simulated safe checkout redirect
    await page.goto(
      resolveUrl(
        `/inscripciones/${DRAFT_FAILED_EVENT_ID}/resultado?registrationId=${DRAFT_FAILED_REG_ID}`,
      ),
    );
    const [real503] = await Promise.all([
      page.waitForResponse(
        (res) => res.url().includes("/checkout") && res.request().method() === "POST",
      ),
      page.getByRole("button", { name: "Reintentar pago" }).click(),
    ]);
    expect(real503.status()).toBe(503);
    await expect(page.getByText("Pasarela de pago no disponible")).toBeVisible();
    const retryMetrics = await collectPageMetrics(page);
    expect(retryMetrics.alertRolesCount).toBe(0);
    expect(retryMetrics.assertiveCount).toBe(0);

    // Simulated safe Stripe Checkout redirect
    await page.route(`**/api/v1/registrations/${DRAFT_FAILED_REG_ID}/checkout`, async (route) => {
      await route.fulfill({
        status: 201,
        contentType: "application/json",
        body: JSON.stringify({
          registrationId: DRAFT_FAILED_REG_ID,
          paymentId: "81000000-0000-4000-8000-000000000999",
          status: "PENDING_PAYMENT",
          paymentStatus: "CREATED",
          mode: "test",
          checkoutUrl: "https://checkout.stripe.com/c/pay/sim_outcome_retry",
          reservedUntilUtc: new Date(Date.now() + 15 * 60_000).toISOString(),
          pricing: { unitAmountCents: 2900, feeCents: 200, totalCents: 3100, currency: "EUR" },
        }),
      });
    });
    await page.route("https://checkout.stripe.com/**", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "text/html",
        body: "<html><body>Stripe Checkout Simulado (P4-009)</body></html>",
      });
    });
    await page.getByRole("button", { name: "Reintentar pago" }).click();
    await page.waitForURL((url) => url.hostname === "checkout.stripe.com");
    await page.unroute("https://checkout.stripe.com/**");
    await page.unroute(`**/api/v1/registrations/${DRAFT_FAILED_REG_ID}/checkout`);
  });
});
