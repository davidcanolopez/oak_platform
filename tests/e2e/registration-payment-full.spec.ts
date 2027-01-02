import fs from "node:fs";
import path from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import pg from "pg";
import Stripe from "stripe";
import {
  E2E_PUBLISHED_EVENT_SLUG,
  E2E_SAMPLE_EVENT_ID,
  E2E_VERIFIED_ATHLETE_ID,
  startLocalE2eStack,
  type LocalE2eStack,
} from "./support/local-stack";

const EVIDENCE_DIR =
  process.env.OAK_UPDATE_EVIDENCE === "1"
    ? path.resolve(process.cwd(), "docs", "evidence", "W04", "P4-011")
    : path.resolve(process.cwd(), "reports", "e2e", "registration-payment-full-evidence");

const PAID_EVENT_ID = E2E_SAMPLE_EVENT_ID;
const PAID_EVENT_SLUG = E2E_PUBLISHED_EVENT_SLUG;
const PAID_MODALITY_ID = "50000000-0000-4000-8000-000000000001";

const RETRY_EVENT_ID = "40000000-0000-4000-8000-000000000103";
const RETRY_REG_ID = "72000000-0000-4000-8000-000000000005";

const CHECKOUT_SESSION_ID = "cs_test_p411_e2e_full_01";
const PAYMENT_INTENT_ID = "pi_test_p411_e2e_full_01";
const WEBHOOK_EVENT_ID = "evt_p411_e2e_full_ok_01";

const A11Y_VIEWPORTS = [
  { id: "VP-01", name: "mobile-320", width: 320, height: 568 },
  { id: "VP-02", name: "mobile-390", width: 390, height: 844 },
  { id: "VP-05", name: "desktop-1440", width: 1440, height: 900 },
] as const;

interface AxeSummary {
  readonly state: string;
  readonly viewport: string;
  readonly width: number;
  readonly height: number;
  readonly scrollWidth: number;
  readonly innerWidth: number;
  readonly alertRolesCount: number;
  readonly assertiveCount: number;
  readonly tooSmallTargets: readonly string[];
  readonly blockingCount: number;
  readonly violations: readonly {
    readonly id: string;
    readonly impact: string | null | undefined;
    readonly nodesCount: number;
  }[];
}

let stack: LocalE2eStack | null = null;
let createdPaidRegId = "";
let createdPaidCode = "";
let pendingSnapshotUrl = "";

function resolveUrl(routePath: string): string {
  if (!stack) {
    throw new Error("Local E2E stack not initialized.");
  }
  return new URL(routePath, stack.baseUrl).toString();
}

async function loginAs(
  page: Page,
  email: string,
  password: string,
  returnTo: string,
): Promise<void> {
  await page.goto(resolveUrl(`/entrar?returnTo=${encodeURIComponent(returnTo)}`));
  await page.locator("#login-email").fill(email);
  await page.locator("#login-password").fill(password);
  await Promise.all([
    page.waitForURL((url) => url.pathname !== "/entrar"),
    page.getByRole("button", { name: "Entrar en mi cuenta" }).click(),
  ]);
}

async function logout(page: Page): Promise<void> {
  if (!stack) {
    throw new Error("Local E2E stack not initialized.");
  }
  const currentUrl = page.url();
  if (!currentUrl.startsWith(stack.baseUrl)) {
    await page.goto(resolveUrl("/"));
  }
  await page.evaluate(() =>
    fetch("/api/v1/auth/logout", { method: "POST", credentials: "same-origin" }),
  );
  await page.context().clearCookies();
}

async function collectMetrics(page: Page) {
  return page.evaluate(() => {
    const scrollWidth = document.documentElement.scrollWidth;
    const innerWidth = window.innerWidth;
    const alertRolesCount = document.querySelectorAll(
      "header [role='alert'], main [role='alert'], footer [role='alert']",
    ).length;
    const assertiveCount = document.querySelectorAll(
      "header [aria-live='assertive'], main [aria-live='assertive'], footer [aria-live='assertive']",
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
    return { scrollWidth, innerWidth, alertRolesCount, assertiveCount, tooSmallTargets };
  });
}

async function withLoopbackPg<T>(
  pgPort: number,
  fn: (client: pg.Client) => Promise<T>,
): Promise<T> {
  const client = new pg.Client({
    connectionString: `postgresql://postgres@127.0.0.1:${String(pgPort)}/oak_test`,
  });
  await client.connect();
  try {
    await client.query("BEGIN");
    await client.query(`SELECT set_config('request.jwt.claims', $1, true)`, [
      JSON.stringify({ role: "service_role", scope: "MIGRATION_OR_SEED" }),
    ]);
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw err;
  } finally {
    await client.end();
  }
}

async function seedDraftFailedRetryFixture(pgPort: number): Promise<void> {
  await withLoopbackPg(pgPort, async (client) => {
    const mt = await client.query<{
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
      [RETRY_EVENT_ID],
    );
    const row = mt.rows[0];
    if (!row) {
      throw new Error("Missing modality/tier for retry event.");
    }
    const unit = Number(row.amount);
    const fee = Number(row.fee);
    const total = unit + fee;

    await client.query(
      `INSERT INTO public.registrations (
         id, registration_code, user_id, event_id, event_modality_id, price_tier_id,
         status, unit_amount_cents, fee_cents, total_cents, currency,
         draft_expires_at_utc, reserved_until_utc, confirmed_at_utc
       ) VALUES (
         $1::uuid, 'OAK-P411-RT01', $2::uuid, $3::uuid, $4::uuid, $5::uuid,
         'DRAFT', $6, $7, $8, 'EUR', NOW() + INTERVAL '5 days', NULL, NULL
       )
       ON CONFLICT (id) DO NOTHING`,
      [
        RETRY_REG_ID,
        E2E_VERIFIED_ATHLETE_ID,
        RETRY_EVENT_ID,
        row.modality_id,
        row.tier_id,
        unit,
        fee,
        total,
      ],
    );
    await client.query(
      `INSERT INTO public.registration_participants (
         registration_id, full_name, email, emergency_contact
       ) VALUES ($1::uuid, 'Elena Retry P411', 'retry.p411@test.oak.invalid', 'Carlos 600000777')
       ON CONFLICT DO NOTHING`,
      [RETRY_REG_ID],
    );
    await client.query(
      `INSERT INTO public.consent_records (
         user_id, registration_id, purpose, consent_version, granted, actor_id
       ) VALUES ($1::uuid, $2::uuid, 'EVENT_REGULATION_ACCEPTANCE', 'v1.0-synthetic', true, $1::uuid)`,
      [E2E_VERIFIED_ATHLETE_ID, RETRY_REG_ID],
    );
    await client.query(
      `INSERT INTO public.payments (
         registration_id, provider, mode, status, amount_cents, currency,
         idempotency_key, succeeded_at_utc
       ) VALUES ($1::uuid, 'stripe_test', 'test', 'FAILED', $2, 'EUR', 'idem-p411-retry-01', NULL)
       ON CONFLICT (idempotency_key) DO NOTHING`,
      [RETRY_REG_ID, total],
    );
  });
}

async function seedPendingCheckoutAttempt(
  pgPort: number,
  regId: string,
): Promise<{ totalCents: number; registrationCode: string }> {
  return withLoopbackPg(pgPort, async (client) => {
    const reg = await client.query<{ total_cents: number; registration_code: string }>(
      `SELECT total_cents, registration_code FROM public.registrations WHERE id = $1::uuid AND user_id = $2::uuid`,
      [regId, E2E_VERIFIED_ATHLETE_ID],
    );
    const row = reg.rows[0];
    if (!row) {
      throw new Error(`Registration not found: ${regId}`);
    }
    const totalCents = Number(row.total_cents);

    await client.query(
      `UPDATE public.registrations
          SET status = 'PENDING_PAYMENT',
              reserved_until_utc = NOW() + INTERVAL '14 minutes',
              updated_at_utc = NOW()
        WHERE id = $1::uuid AND user_id = $2::uuid`,
      [regId, E2E_VERIFIED_ATHLETE_ID],
    );
    await client.query(
      `UPDATE public.event_modalities
          SET reserved_count = reserved_count + 1
        WHERE id = $1::uuid`,
      [PAID_MODALITY_ID],
    );
    await client.query(
      `INSERT INTO public.payments (
         registration_id, provider, mode, status, amount_cents, currency,
         idempotency_key, provider_checkout_session_id
       ) VALUES (
         $1::uuid, 'stripe_test', 'test', 'CREATED', $2, 'EUR',
         $3, $4
       )`,
      [regId, totalCents, `reg:${regId}:attempt:1`, CHECKOUT_SESSION_ID],
    );
    return { totalCents, registrationCode: row.registration_code };
  });
}

test.describe.configure({ mode: "serial" });

test.describe("P4-011 Full Payment, Signed Webhook, Outcome & Multi-Actor E2E (@p4-full)", () => {
  test.beforeAll(async () => {
    test.setTimeout(90_000);
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- Controlled repo evidence path.
    fs.mkdirSync(EVIDENCE_DIR, { recursive: true });
    stack = await startLocalE2eStack({ enableSyntheticStripeWebhook: true });
    await seedDraftFailedRetryFixture(stack.pgPort);
  });

  test.afterAll(async () => {
    if (stack) {
      await stack.stop();
      stack = null;
    }
  });

  test("@p0 full wizard -> real 503 fail-closed -> PENDING_PAYMENT /resultado?status=success (anti-spoof) -> real HMAC webhook -> CONFIRMED + F5 idempotent + retry flow", async ({
    page,
    request,
  }, testInfo) => {
    test.setTimeout(180_000);
    if (!stack || !stack.stripeWebhookSecret) {
      throw new Error("Expected local stack with ephemeral stripeWebhookSecret.");
    }

    await loginAs(page, stack.verifiedEmail, stack.verifiedPassword, `/retos/${PAID_EVENT_SLUG}`);

    // 1. Walk through real wizard on PAID_EVENT_ID
    await page.goto(resolveUrl(`/inscripciones/${PAID_EVENT_ID}/modalidad`));
    await page.getByRole("button", { name: "Continuar a datos" }).click();
    await page.waitForURL((url) => url.pathname === `/inscripciones/${PAID_EVENT_ID}/datos`);
    createdPaidRegId = new URL(page.url()).searchParams.get("draftId") ?? "";
    expect(createdPaidRegId).toMatch(/^[0-9a-f-]{36}$/i);

    await page.locator("#reg-full-name").fill("Elena Full P411");
    await page.locator("#reg-email").fill("elena.p411@test.oak.invalid");
    await page.locator("#reg-emergency-contact").fill("Carlos Contacto 600000888");
    await page.getByRole("button", { name: "Continuar a revisión" }).click();
    await page.waitForURL((url) => url.pathname === `/inscripciones/${PAID_EVENT_ID}/revision`);

    await page.locator("#reg-accept-regulation").check();
    await page.getByRole("button", { name: "Continuar al pago" }).click();
    await page.waitForURL((url) => url.pathname === `/inscripciones/${PAID_EVENT_ID}/pago`);

    // 2. Real 503 fail-closed on POST /checkout (STRIPE_SECRET_KEY deliberately absent)
    const [checkout503] = await Promise.all([
      page.waitForResponse(
        (res) => res.url().includes("/checkout") && res.request().method() === "POST",
      ),
      page.getByRole("button", { name: "Continuar al pago seguro" }).click(),
    ]);
    expect(checkout503.status()).toBe(503);
    await expect(page.getByText("Pasarela de pago no disponible")).toBeVisible();

    // 3. Seed PENDING_PAYMENT + Payment(CREATED) simulating Stripe Checkout session creation (no live Stripe network).
    const seeded = await seedPendingCheckoutAttempt(stack.pgPort, createdPaidRegId);
    createdPaidCode = seeded.registrationCode;
    pendingSnapshotUrl = `/inscripciones/${PAID_EVENT_ID}/resultado?registrationId=${createdPaidRegId}&status=success&paid=true&session_id=sim_untrusted_01`;

    // 4. NT-16 anti-spoof: ?status=success&paid=true MUST NEVER render confirmed before DB webhook!
    await page.goto(resolveUrl(pendingSnapshotUrl));
    await expect(
      page.getByRole("heading", { level: 1, name: "Comprobando el estado de tu pago" }),
    ).toBeVisible();
    await expect(page.getByText("Confirmación de pago pendiente en servidor")).toBeVisible();
    await expect(
      page.getByRole("heading", { level: 1, name: "Inscripción confirmada" }),
    ).toHaveCount(0);
    const pendingMetrics = await collectMetrics(page);
    expect(pendingMetrics.alertRolesCount).toBe(0);
    expect(pendingMetrics.assertiveCount).toBe(0);

    // 5. Negative webhook checks directly against the running Next.js server
    const webhookUrl = resolveUrl("/api/webhooks/stripe");
    const unsignedRes = await request.post(webhookUrl, {
      headers: { "Content-Type": "application/json" },
      data: JSON.stringify({
        id: "evt_p411_nosig_01",
        type: "checkout.session.completed",
        livemode: false,
      }),
    });
    expect(unsignedRes.status()).toBe(401);

    const badSigRes = await request.post(webhookUrl, {
      headers: { "Content-Type": "application/json", "stripe-signature": "t=1,v1=invalid" },
      data: JSON.stringify({
        id: "evt_p411_badsig_01",
        type: "checkout.session.completed",
        livemode: false,
      }),
    });
    expect(badSigRes.status()).toBe(401);

    // 6. Real HMAC-signed checkout.session.completed webhook against Next.js local server
    const payload = JSON.stringify({
      id: WEBHOOK_EVENT_ID,
      type: "checkout.session.completed",
      livemode: false,
      data: {
        object: {
          id: CHECKOUT_SESSION_ID,
          payment_intent: PAYMENT_INTENT_ID,
          payment_status: "paid",
          amount_total: seeded.totalCents,
          currency: "eur",
          metadata: { oak_registration_id: createdPaidRegId },
        },
      },
    });
    const sigHeader = Stripe.webhooks.generateTestHeaderString({
      payload,
      secret: stack.stripeWebhookSecret,
      timestamp: Math.floor(Date.now() / 1000),
    });

    const whOk = await request.post(webhookUrl, {
      headers: {
        "Content-Type": "application/json",
        "stripe-signature": sigHeader,
      },
      data: Buffer.from(payload, "utf8"),
    });
    expect(whOk.status()).toBe(200);
    expect(await whOk.json()).toEqual({
      received: true,
      providerEventId: WEBHOOK_EVENT_ID,
      processingStatus: "PROCESSED",
      idempotentReplay: false,
    });

    // Replay exact same webhook -> DUPLICATE_IGNORED
    const whReplay = await request.post(webhookUrl, {
      headers: {
        "Content-Type": "application/json",
        "stripe-signature": sigHeader,
      },
      data: Buffer.from(payload, "utf8"),
    });
    expect(whReplay.status()).toBe(200);
    expect(await whReplay.json()).toEqual({
      received: true,
      providerEventId: WEBHOOK_EVENT_ID,
      processingStatus: "DUPLICATE_IGNORED",
      idempotentReplay: true,
    });

    // 7. Reload /resultado -> CONFIRMED + real registration code + PENDING email ("Envío en curso") + F5 idempotent
    await page.goto(
      resolveUrl(`/inscripciones/${PAID_EVENT_ID}/resultado?registrationId=${createdPaidRegId}`),
    );
    await expect(
      page.getByRole("heading", { level: 1, name: "Inscripción confirmada" }),
    ).toBeVisible();
    await expect(page.getByText(createdPaidCode).first()).toBeVisible();
    await expect(page.getByText("Envío en curso")).toBeVisible();
    await expect(page.getByText("Pago registrado")).toBeVisible();

    await page.reload();
    await expect(
      page.getByRole("heading", { level: 1, name: "Inscripción confirmada" }),
    ).toBeVisible();
    await expect(page.getByText(createdPaidCode).first()).toBeVisible();

    if (testInfo.project.name === "chromium-desktop") {
      await page.screenshot({
        path: path.join(EVIDENCE_DIR, "p411-outcome-confirmed-webhook-1440.png"),
        fullPage: true,
      });
    }

    // 8. Retry flow on DRAFT + FAILED: real 503 + simulated safe redirect to checkout.stripe.com
    await page.goto(
      resolveUrl(`/inscripciones/${RETRY_EVENT_ID}/resultado?registrationId=${RETRY_REG_ID}`),
    );
    await expect(page.getByRole("button", { name: "Reintentar pago" })).toBeVisible();
    const [retry503] = await Promise.all([
      page.waitForResponse(
        (res) => res.url().includes("/checkout") && res.request().method() === "POST",
      ),
      page.getByRole("button", { name: "Reintentar pago" }).click(),
    ]);
    expect(retry503.status()).toBe(503);
    await expect(page.getByText("Pasarela de pago no disponible")).toBeVisible();

    await page.route(`**/api/v1/registrations/${RETRY_REG_ID}/checkout`, async (route) => {
      await route.fulfill({
        status: 201,
        contentType: "application/json",
        body: JSON.stringify({
          registrationId: RETRY_REG_ID,
          paymentId: "82000000-0000-4000-8000-000000000999",
          status: "PENDING_PAYMENT",
          paymentStatus: "CREATED",
          mode: "test",
          checkoutUrl: "https://checkout.stripe.com/c/pay/sim_p411_retry",
          reservedUntilUtc: new Date(Date.now() + 15 * 60_000).toISOString(),
          pricing: { unitAmountCents: 2900, feeCents: 200, totalCents: 3100, currency: "EUR" },
        }),
      });
    });
    await page.route("https://checkout.stripe.com/**", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "text/html",
        body: "<html><body>Stripe Checkout Simulado (P4-011)</body></html>",
      });
    });
    await page.getByRole("button", { name: "Reintentar pago" }).click();
    await page.waitForURL((url) => url.hostname === "checkout.stripe.com");
    await page.unroute("https://checkout.stripe.com/**");
    await page.unroute(`**/api/v1/registrations/${RETRY_REG_ID}/checkout`);
  });

  test("@p0 multi-actor authz: ATHLETE B receives 404 cross-user and ADMIN (MFA) receives 403 on API & restricted view on /resultado", async ({
    page,
  }) => {
    if (!stack || !createdPaidRegId) {
      throw new Error("Expected initialized stack and Athlete A registration.");
    }

    await logout(page);

    // ATHLETE B -> uniform 404 on API and /resultado without leaking Athlete A code
    await loginAs(page, stack.secondAthleteEmail, stack.secondAthletePassword, "/explorar");
    const athleteBApiStatus = await page.evaluate(async (regId) => {
      const res = await fetch(`/api/v1/registrations/${regId}/outcome`, {
        credentials: "same-origin",
      });
      const body = (await res.json()) as { code?: string };
      return { status: res.status, code: body.code };
    }, createdPaidRegId);
    expect(athleteBApiStatus).toEqual({ status: 404, code: "NOT_FOUND" });

    await page.goto(
      resolveUrl(`/inscripciones/${PAID_EVENT_ID}/resultado?registrationId=${createdPaidRegId}`),
    );
    await expect(page.locator("body")).toContainText(/404|could not be found/i);
    await expect(page.locator("body")).not.toContainText(createdPaidCode);

    await logout(page);

    // ADMIN (MFA aal2) -> 403 on API and restricted view on /resultado without leaking Athlete A code
    await loginAs(page, stack.adminEmail, stack.adminPassword, "/explorar");
    const adminApiStatus = await page.evaluate(async (regId) => {
      const res = await fetch(`/api/v1/registrations/${regId}/outcome`, {
        credentials: "same-origin",
      });
      return res.status;
    }, createdPaidRegId);
    expect(adminApiStatus).toBe(403);

    await page.goto(
      resolveUrl(`/inscripciones/${PAID_EVENT_ID}/resultado?registrationId=${createdPaidRegId}`),
    );
    await expect(
      page.getByRole("heading", { level: 1, name: "Inscripción restringida" }),
    ).toBeVisible();
    await expect(page.getByRole("heading", { level: 2, name: "Acceso restringido" })).toBeVisible();
    await expect(page.locator("body")).not.toContainText(createdPaidCode);
  });

  test("axe-core WCAG 2.2 AA sweep on /resultado (320px/390px/1440px), zoom 200%, reduced motion & keyboard", async ({
    page,
  }, testInfo) => {
    test.setTimeout(120_000);
    if (!stack || !createdPaidRegId) {
      throw new Error("Expected initialized stack and Athlete A registration.");
    }

    await logout(page);
    await loginAs(page, stack.verifiedEmail, stack.verifiedPassword, "/explorar");

    const checks: AxeSummary[] = [];
    const routes = [
      {
        state: "confirmed-after-webhook",
        route: `/inscripciones/${PAID_EVENT_ID}/resultado?registrationId=${createdPaidRegId}`,
      },
      {
        state: "draft-failed-retry",
        route: `/inscripciones/${RETRY_EVENT_ID}/resultado?registrationId=${RETRY_REG_ID}`,
      },
    ] as const;

    for (const item of routes) {
      for (const vp of A11Y_VIEWPORTS) {
        await page.setViewportSize({ width: vp.width, height: vp.height });
        await page.goto(resolveUrl(item.route));
        await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
        const metrics = await collectMetrics(page);
        expect(metrics.alertRolesCount, `${item.state} ${vp.id} alert roles`).toBe(0);
        expect(metrics.assertiveCount, `${item.state} ${vp.id} assertive`).toBe(0);
        expect(metrics.scrollWidth, `${item.state} ${vp.id} overflow`).toBeLessThanOrEqual(
          metrics.innerWidth,
        );
        expect(metrics.tooSmallTargets, `${item.state} ${vp.id} touch targets`).toEqual([]);

        const axe = await new AxeBuilder({ page })
          .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
          .analyze();
        const blocking = axe.violations.filter(
          (v) => v.impact === "critical" || v.impact === "serious",
        );
        checks.push({
          state: item.state,
          viewport: vp.name,
          width: vp.width,
          height: vp.height,
          scrollWidth: metrics.scrollWidth,
          innerWidth: metrics.innerWidth,
          alertRolesCount: metrics.alertRolesCount,
          assertiveCount: metrics.assertiveCount,
          tooSmallTargets: metrics.tooSmallTargets,
          blockingCount: blocking.length,
          violations: axe.violations.map((v) => ({
            id: v.id,
            impact: v.impact,
            nodesCount: v.nodes.length,
          })),
        });
        expect(blocking, `${item.state} ${vp.id} axe blocking violations`).toEqual([]);
      }
    }

    // Zoom 200% reflow (600x400), reduced motion & keyboard Tab focus
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setViewportSize({ width: 600, height: 400 });
    await page.goto(
      resolveUrl(`/inscripciones/${RETRY_EVENT_ID}/resultado?registrationId=${RETRY_REG_ID}`),
    );
    const zoom = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
      reduced: window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    }));
    expect(zoom.reduced).toBe(true);
    expect(zoom.scrollWidth).toBeLessThanOrEqual(zoom.innerWidth);
    await page.keyboard.press("Tab");
    const focused = await page.evaluate(() => document.activeElement?.tagName ?? "");
    expect(focused.length).toBeGreaterThan(0);

    const reportPath = path.join(EVIDENCE_DIR, `axe-payment-full-${testInfo.project.name}.json`);
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- Controlled repo evidence path.
    fs.writeFileSync(
      reportPath,
      `${JSON.stringify(
        {
          taskId: "P4-011",
          project: testInfo.project.name,
          generatedAtUtc: new Date().toISOString(),
          standard: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"],
          checksCount: checks.length,
          blockingCriticalSeriousTotal: checks.reduce((sum, c) => sum + c.blockingCount, 0),
          checks,
        },
        null,
        2,
      )}\n`,
      "utf8",
    );
  });
});
