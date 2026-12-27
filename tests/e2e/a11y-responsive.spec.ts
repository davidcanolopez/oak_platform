import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { E2E_PUBLISHED_EVENT_SLUG } from "./support/local-stack";

const RETO_DETAIL_ROUTE = `/retos/${E2E_PUBLISHED_EVENT_SLUG}` as const;

const ROUTES = [
  "/",
  "/explorar",
  RETO_DETAIL_ROUTE,
  "/entrar",
  "/registro",
  "/recuperar-acceso",
] as const;

const REFERENCE_VIEWPORTS = [
  { id: "VP-01", name: "mobile-320", width: 320, height: 568 },
  { id: "VP-02", name: "mobile-390", width: 390, height: 844 },
  { id: "VP-03", name: "tablet-768", width: 768, height: 1024 },
  { id: "VP-04", name: "desktop-1200", width: 1200, height: 800 },
  { id: "VP-05", name: "desktop-1440", width: 1440, height: 900 },
] as const;

test.describe("Foundation Accessibility & Responsive WCAG 2.2 AA (@a11y)", () => {
  for (const vp of REFERENCE_VIEWPORTS) {
    test(`@a11y ${vp.id} (${String(vp.width)}x${String(vp.height)}) passes axe-core, h1=1, reflow and 48px targets`, async ({
      page,
    }, testInfo) => {
      test.setTimeout(90_000);
      await page.setViewportSize({ width: vp.width, height: vp.height });

      for (const route of ROUTES) {
        const response = await page.goto(route);
        expect(response?.status(), `${route} at ${vp.id} must return HTTP 200`).toBe(200);
        await expect(page.locator("html")).toHaveAttribute("lang", "es");

        if (route === "/") {
          await expect(page.locator("main article")).toHaveCount(6);
        } else if (route === "/explorar") {
          await expect(page.locator("main article")).toHaveCount(12);
          await expect(page.locator("nav[aria-label='Paginación de resultados']")).toBeVisible();
        } else if (route === RETO_DETAIL_ROUTE) {
          await expect(page.getByRole("heading", { level: 1 })).toHaveText("Trail Puentes Viejas");
        }

        const h1Count = await page.locator("h1").count();
        expect(h1Count, `${route} at ${vp.id} must have exactly 1 <h1>`).toBe(1);

        const metrics = await page.evaluate(() => {
          const scrollWidth = document.documentElement.scrollWidth;
          const innerWidth = window.innerWidth;
          const tooSmallTargets: string[] = [];
          const interactive = Array.from(
            document.querySelectorAll(
              "button, a[href], input:not([type='checkbox']), select, textarea",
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
                el.getAttribute("aria-label") ??
                (el.textContent ?? "").trim().slice(0, 40) ??
                el.tagName;
              tooSmallTargets.push(
                `${el.tagName}(${label}): ${String(Math.round(rect.width))}x${String(Math.round(rect.height))}`,
              );
            }
          }
          return { scrollWidth, innerWidth, tooSmallTargets };
        });

        expect(
          metrics.scrollWidth,
          `${route} at ${vp.id} has horizontal overflow (${String(metrics.scrollWidth)} > ${String(metrics.innerWidth)})`,
        ).toBeLessThanOrEqual(metrics.innerWidth);
        expect(
          metrics.tooSmallTargets,
          `${route} at ${vp.id} has targets < 48x48 px: ${metrics.tooSmallTargets.join(", ")}`,
        ).toEqual([]);

        const axeResults = await new AxeBuilder({ page })
          .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
          .analyze();

        const blocking = axeResults.violations.filter(
          (v) => v.impact === "critical" || v.impact === "serious",
        );

        const attachmentSlug = route === "/" ? "home" : route.slice(1).replaceAll("/", "-");
        await testInfo.attach(`axe-${vp.name}-${attachmentSlug}`, {
          body: JSON.stringify({
            route,
            viewport: vp,
            h1Count,
            overflow: metrics.scrollWidth > metrics.innerWidth,
            blockingCount: blocking.length,
            totalViolations: axeResults.violations.length,
            violations: axeResults.violations.map((v) => ({
              id: v.id,
              impact: v.impact,
              description: v.description,
              nodesCount: v.nodes.length,
            })),
          }),
          contentType: "application/json",
        });

        expect(
          blocking,
          `${route} at ${vp.id} had Critical/Serious axe-core violations: ${blocking.map((v) => `${v.id}(${v.impact})`).join(", ")}`,
        ).toEqual([]);
      }
    });
  }

  test("@a11y 200% zoom reflow (600x400 effective CSS px) has 0 horizontal overflow on all foundation routes", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 600, height: 400 });
    for (const route of ROUTES) {
      await page.goto(route);
      await expect(page.locator("h1")).toHaveCount(1);
      const overflow = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      }));
      expect(
        overflow.scrollWidth,
        `${route} at 200% zoom equivalent overflowed (${String(overflow.scrollWidth)} > ${String(overflow.innerWidth)})`,
      ).toBeLessThanOrEqual(overflow.innerWidth);
    }
  });

  test("@a11y keyboard traversal has no traps and visible focus ring on all auth routes", async ({
    page,
  }) => {
    for (const route of ["/entrar", "/registro", "/recuperar-acceso"]) {
      await page.goto(route);
      const visited: string[] = [];
      let trapped = false;
      let focusRingMissing = false;

      for (let i = 0; i < 20; i += 1) {
        await page.keyboard.press("Tab");
        const activeInfo = await page.evaluate(() => {
          const el = document.activeElement;
          if (!el || el === document.body) {
            return { tag: "BODY", id: "", label: "", outlineStyle: "body", outlineWidth: 0 };
          }
          const style = window.getComputedStyle(el);
          return {
            tag: el.tagName,
            id: el.id || "",
            label: (el.getAttribute("aria-label") ?? el.textContent ?? "").trim().slice(0, 32),
            outlineStyle: style.outlineStyle,
            outlineWidth: Number.parseFloat(style.outlineWidth),
          };
        });
        const key = `${activeInfo.tag}:${activeInfo.id}:${activeInfo.label}`;
        if (activeInfo.tag !== "BODY") {
          const prev = visited.at(-1);
          if (prev === key) {
            trapped = true;
            break;
          }
          if (activeInfo.outlineStyle === "none" || activeInfo.outlineWidth < 2) {
            focusRingMissing = true;
          }
          visited.push(key);
        }
      }

      expect(trapped, `Keyboard trap detected on ${route}`).toBe(false);
      expect(visited.length, `No focusable controls visited on ${route}`).toBeGreaterThan(2);
      expect(focusRingMissing, `Missing visible focus ring on ${route}`).toBe(false);
    }
  });

  test("@a11y respects prefers-reduced-motion: reduce across CSS transitions and animations", async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/entrar");
    const motionState = await page.evaluate(() => {
      const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const submitBtn = document.querySelector("button[type='submit']");
      const inputEl = document.querySelector("#login-email");
      return {
        reduced,
        btnTransition: submitBtn ? window.getComputedStyle(submitBtn).transitionDuration : null,
        inputTransition: inputEl ? window.getComputedStyle(inputEl).transitionDuration : null,
        btnAnimation: submitBtn ? window.getComputedStyle(submitBtn).animationDuration : null,
      };
    });
    expect(motionState.reduced).toBe(true);
    expect(motionState.btnTransition).toBe("0s");
    expect(motionState.inputTransition).toBe("0s");
    expect(motionState.btnAnimation).toBe("0s");
  });
});
