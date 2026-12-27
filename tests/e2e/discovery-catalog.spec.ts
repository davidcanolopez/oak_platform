import fs from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import {
  E2E_CANONICAL_PUBLISHED_COUNT,
  E2E_PUBLISHED_EVENT_SLUG,
  E2E_SAMPLE_EVENT_ID,
  E2E_TOTAL_PUBLISHED_EVENTS_COUNT,
} from "./support/local-stack";

const VERIFIED_EMAIL = process.env.OAK_E2E_VERIFIED_EMAIL ?? "atleta-e2e@test.oak.invalid";
const VERIFIED_PASSWORD = process.env.OAK_E2E_VERIFIED_PASSWORD ?? "";

const OPEN_EVENT_SLUG = E2E_PUBLISHED_EVENT_SLUG;
const OPEN_EVENT_ID = E2E_SAMPLE_EVENT_ID;
const LAST_SPOT_EVENT_SLUG = "subida-la-najarra-miraflores";
const LAST_SPOT_EVENT_ID = "40000000-0000-4000-8000-000000000002";
const SOLD_OUT_EVENT_SLUG = "circular-monte-abantos-escorial";
const CLOSED_EVENT_SLUG = "10k-parque-central-tres-cantos";
const CANCELLED_EVENT_SLUG = "senda-carcavas-patones";
const COMPLETED_EVENT_SLUG = "trail-pedriza-sur-manzanares";
const DRAFT_EVENT_SLUG = "kilometro-vertical-barranca-navacerrada";
const NONEXISTENT_EVENT_SLUG = "reto-inexistente-oak-verificacion";

const FAV_MUTEX_DIR = path.resolve(process.cwd(), "test-results");
const FAV_MUTEX_PATH = path.resolve(FAV_MUTEX_DIR, ".oak-e2e-fav-mutex.lock");

async function acquireCrossProcessFavMutex(): Promise<() => void> {
  fs.mkdirSync(FAV_MUTEX_DIR, { recursive: true });
  const deadline = Date.now() + 60_000;
  let fd: number | null = null;

  while (Date.now() < deadline) {
    try {
      fd = fs.openSync(FAV_MUTEX_PATH, "wx");
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- Numeric fd opened exclusively inside test-results/.
      fs.writeFileSync(fd, `${String(process.pid)}:${String(Date.now())}\n`, "utf8");
      break;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code !== "EEXIST") {
        throw error;
      }
      try {
        const stat = fs.statSync(FAV_MUTEX_PATH);
        if (Date.now() - stat.mtimeMs > 90_000) {
          fs.unlinkSync(FAV_MUTEX_PATH);
          continue;
        }
      } catch {
        // Lock released between open and stat.
        continue;
      }
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
  }

  if (fd === null) {
    throw new Error("Timed out waiting for cross-process favourites E2E mutex.");
  }

  return () => {
    try {
      fs.closeSync(fd);
    } catch {
      // Ignore close error during cleanup.
    }
    try {
      fs.unlinkSync(FAV_MUTEX_PATH);
    } catch {
      // Ignore if already removed.
    }
  };
}

async function submitLoginForm(page: Page): Promise<void> {
  await page.locator("#login-email").fill(VERIFIED_EMAIL);
  await page.locator("#login-password").fill(VERIFIED_PASSWORD);
  await page.getByRole("button", { name: "Entrar en mi cuenta" }).click();
}

test.describe("Discovery Catalog E2E (@p0 / @p1)", () => {
  test("@p0 home / to /explorar uses real seeded events, shareable filters, pagination and invalid URL recovery", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const homeRes = await page.goto("/");
    expect(homeRes?.status()).toBe(200);
    await expect(page.locator("html")).toHaveAttribute("lang", "es");
    await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
    await expect(page.getByRole("heading", { level: 1 })).toContainText(
      "Your next challenge starts here.",
    );

    const homeCards = page.locator("main article");
    await expect(homeCards).toHaveCount(E2E_CANONICAL_PUBLISHED_COUNT);
    await expect(page.getByRole("main")).toContainText(
      `Mostrando ${String(E2E_CANONICAL_PUBLISHED_COUNT)} de ${String(E2E_TOTAL_PUBLISHED_EVENTS_COUNT)} retos abiertos disponibles.`,
    );

    const firstCardText = await homeCards.first().innerText();
    expect(firstCardText).toContain("Europe/Madrid");
    expect(firstCardText).toMatch(/EUR|Gratuita/);
    expect(firstCardText).toMatch(/plazas disponibles|última plaza|plazas agotadas/i);

    const homeMainText = await page.getByRole("main").innerText();
    expect(homeMainText).not.toContain("Kilómetro Vertical de la Barranca");
    expect(homeMainText).not.toContain("Senda de las Cárcavas");
    expect(homeMainText).not.toContain("10K Parque Central Tres Cantos");
    expect(homeMainText).not.toContain("Trail La Pedriza Sur");

    // Progressive-enhancement GET search from Home -> /explorar?q=...&disciplina=...
    await page.locator("#home-search-q").fill("Alhóndiga");
    await page.locator("#home-search-disciplina").selectOption("running");
    await page.getByRole("button", { name: "Buscar retos" }).click();

    await page.waitForURL(/\/explorar\?/);
    const searchUrl = new URL(page.url());
    expect(searchUrl.searchParams.get("q")).toBe("Alhóndiga");
    expect(searchUrl.searchParams.get("disciplina")).toBe("running");
    await expect(page.getByRole("main")).toContainText("1 reto encontrado");
    await expect(page.locator("main article")).toHaveCount(1);
    await expect(page.locator("main article").first()).toContainText("Media Parque Alhóndiga");

    // Shareable URL with combined filters (municipio, distancia, nivel, orden) persisted across reload.
    const shareableUrl =
      "/explorar?municipio=buitrago+del+lozoya&distancia=10k-25k&nivel=MEDIO&orden=precio_asc";
    const filteredRes = await page.goto(shareableUrl);
    expect(filteredRes?.status()).toBe(200);
    await expect(page.getByRole("main")).toContainText("1 reto encontrado");
    await expect(page.getByRole("main")).toContainText("Ordenado por: Precio más bajo");
    await expect(page.locator("main article").first()).toContainText("Trail Puentes Viejas");
    await expect(
      page.getByRole("link", { name: "Quitar filtro Municipio: Buitrago del Lozoya" }),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: "Quitar filtro Distancia: 10–25 km" }),
    ).toBeVisible();
    await expect(page.getByRole("link", { name: "Quitar filtro Nivel: Medio" })).toBeVisible();

    await page.reload();
    await expect(page.locator("main article")).toHaveCount(1);
    await expect(page.locator("main article").first()).toContainText("Trail Puentes Viejas");

    // Real pagination across 13 published seeded events (pageSize=12 -> Página 1 de 2 / Página 2 de 2).
    await page.goto("/explorar?orden=distancia_asc");
    await expect(page.getByRole("main")).toContainText(
      `${String(E2E_TOTAL_PUBLISHED_EVENTS_COUNT)} retos encontrados`,
    );
    await expect(page.locator("main article")).toHaveCount(12);
    await expect(page.locator("main article").first()).toContainText(
      "Encuentro Atlético del Henares",
    );
    const paginationNav = page.getByRole("navigation", { name: "Paginación de resultados" });
    await expect(paginationNav).toContainText("Página 1 de 2");

    await paginationNav.getByRole("link", { name: "Ir a la página siguiente" }).click();
    await page.waitForURL(/pagina=2/);
    const page2Url = new URL(page.url());
    expect(page2Url.searchParams.get("orden")).toBe("distancia_asc");
    expect(page2Url.searchParams.get("pagina")).toBe("2");
    await expect(paginationNav).toContainText("Página 2 de 2");
    await expect(page.locator("main article")).toHaveCount(1);

    await paginationNav.getByRole("link", { name: "Ir a la página anterior" }).click();
    await page.waitForURL((url) => url.pathname === "/explorar" && !url.searchParams.has("pagina"));
    await expect(page.locator("main article")).toHaveCount(12);

    // Out-of-range page degrades cleanly without 500.
    const outOfRangeRes = await page.goto("/explorar?pagina=9");
    expect(outOfRangeRes?.status()).toBe(200);
    await expect(page.getByRole("main")).toContainText("No hay resultados en la página 9");
    await expect(page.getByRole("link", { name: "Volver a la primera página" })).toBeVisible();

    // Invalid field params recover gracefully with Spanish warning alert (no 500).
    const invalidRes = await page.goto("/explorar?disciplina=natacion&pagina=-3");
    expect(invalidRes?.status()).toBe(200);
    await expect(page.getByRole("main")).toContainText("Se han restablecido filtros no válidos");
    await expect(page.getByRole("main")).toContainText("Disciplina");
    await expect(page.getByRole("main")).toContainText("Página");
    await expect(page.getByRole("main")).toContainText(
      `${String(E2E_TOTAL_PUBLISHED_EVENTS_COUNT)} retos encontrados`,
    );

    // Contradictory range params reset only the conflicting ranges while preserving valid filters.
    const contradictoryRes = await page.goto(
      "/explorar?disciplina=running&fechaDesde=2027-06-01&fechaHasta=2027-05-01&distMinKm=30&distMaxKm=10",
    );
    expect(contradictoryRes?.status()).toBe(200);
    await expect(page.getByRole("main")).toContainText("Se han restablecido filtros no válidos");
    await expect(page.getByRole("main")).toContainText("rango de fechas era contradictorio");
    await expect(page.getByRole("main")).toContainText("rango de distancia era contradictorio");
    await expect(
      page.getByRole("link", { name: "Quitar filtro Disciplina: Running" }),
    ).toBeVisible();
  });

  test("@p0 /retos/[slug] enforces lifecycle states, EUR pricing, 48px CTA and DRAFT 404 anti-enumeration", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    // 1. PUBLISHED open event
    const openRes = await page.goto(`/retos/${OPEN_EVENT_SLUG}`);
    expect(openRes?.status()).toBe(200);
    await expect(page.locator("html")).toHaveAttribute("lang", "es");
    await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Trail Puentes Viejas");

    const openMainText = await page.getByRole("main").innerText();
    expect(openMainText).toContain("Europe/Madrid");
    expect(openMainText).toContain("Trail Corto 14K");
    expect(openMainText).toContain("Trail Largo 28K");
    expect(openMainText).toContain("23,50 EUR");
    expect(openMainText).toContain("30,00 EUR");
    expect(openMainText).toContain("Reglamento y condiciones");
    expect(openMainText).toContain("Política de cancelación y reembolsos");
    expect(openMainText).not.toContain(`ops-${OPEN_EVENT_SLUG}@oak-demo.invalid`);
    const openHtml = await page.content();
    expect(openHtml).not.toContain(`ops-${OPEN_EVENT_SLUG}@oak-demo.invalid`);

    const registerCta = page.getByRole("link", { name: "Iniciar inscripción" });
    await expect(registerCta).toHaveAttribute(
      "href",
      `/entrar?returnTo=${encodeURIComponent(`/retos/${OPEN_EVENT_SLUG}`)}&intent=register`,
    );
    const ctaBox = await registerCta.boundingBox();
    expect(ctaBox).not.toBeNull();
    expect(ctaBox!.width).toBeGreaterThanOrEqual(47.5);
    expect(ctaBox!.height).toBeGreaterThanOrEqual(47.5);

    // 2. PUBLISHED sold-out event
    const soldOutRes = await page.goto(`/retos/${SOLD_OUT_EVENT_SLUG}`);
    expect(soldOutRes?.status()).toBe(200);
    await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
    await expect(page.getByRole("complementary")).toContainText("Plazas agotadas");
    await expect(page.getByRole("button", { name: "Inscripción no disponible" })).toBeDisabled();
    await expect(page.getByRole("link", { name: "Iniciar inscripción" })).toHaveCount(0);

    // 3. CLOSED event
    const closedRes = await page.goto(`/retos/${CLOSED_EVENT_SLUG}`);
    expect(closedRes?.status()).toBe(200);
    await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
    await expect(page.getByRole("complementary")).toContainText("Inscripciones cerradas");
    await expect(page.getByRole("button", { name: "Inscripción no disponible" })).toBeDisabled();
    await expect(page.getByRole("link", { name: "Iniciar inscripción" })).toHaveCount(0);
    await expect(page.getByRole("complementary")).toContainText(
      "Este reto ya no está abierto y no admite nuevos favoritos.",
    );

    // 4. CANCELLED event
    const cancelledRes = await page.goto(`/retos/${CANCELLED_EVENT_SLUG}`);
    expect(cancelledRes?.status()).toBe(200);
    await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
    await expect(page.getByRole("complementary")).toContainText("Prueba cancelada");
    await expect(page.getByRole("button", { name: "Inscripción no disponible" })).toBeDisabled();

    // 5. COMPLETED event
    const completedRes = await page.goto(`/retos/${COMPLETED_EVENT_SLUG}`);
    expect(completedRes?.status()).toBe(200);
    await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
    await expect(page.getByRole("complementary")).toContainText("Prueba finalizada");
    await expect(page.getByRole("button", { name: "Inscripción no disponible" })).toBeDisabled();

    // 6. DRAFT event -> 404 anti-enumeration
    const draftRes = await page.goto(`/retos/${DRAFT_EVENT_SLUG}`);
    expect(draftRes?.status()).toBe(404);
    await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "No hemos encontrado este reto",
    );
    const draftMainText = await page.getByRole("main").innerText();
    expect(draftMainText).not.toContain("Kilómetro Vertical de la Barranca");
    expect(draftMainText).not.toContain("Navacerrada");

    // 7. Nonexistent slug -> 404 anti-enumeration
    const missingRes = await page.goto(`/retos/${NONEXISTENT_EVENT_SLUG}`);
    expect(missingRes?.status()).toBe(404);
    await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "No hemos encontrado este reto",
    );
  });

  test("@p0 favourites intent=fav end-to-end (anonymous -> login -> PUT -> reload -> DELETE) and fail-closed /mis-retos/favoritos", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    expect(VERIFIED_PASSWORD.length).toBeGreaterThanOrEqual(12);

    // Anonymous direct access to /mis-retos/favoritos redirects fail-closed.
    await page.goto("/mis-retos/favoritos");
    await page.waitForURL(
      (url) =>
        url.pathname === "/entrar" &&
        url.searchParams.get("returnTo") === "/mis-retos/favoritos" &&
        url.searchParams.get("motivo") === "requiere-acceso",
    );
    await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
    await expect(page.getByText("Necesitas iniciar sesión")).toBeVisible();

    const releaseMutex = await acquireCrossProcessFavMutex();
    try {
      // Step A: intent=fav originating from /explorar
      await page.goto("/explorar");
      await expect(page.locator("main article")).toHaveCount(12);
      await page.getByRole("button", { name: "Guardar Trail Puentes Viejas en favoritos" }).click();

      await page.waitForURL(
        (url) =>
          url.pathname === "/entrar" &&
          url.searchParams.get("returnTo") === `/explorar?intent=fav&eventId=${OPEN_EVENT_ID}`,
      );
      await expect(page.getByText("Continuar para guardar tu reto")).toBeVisible();

      // Login applies /explorar?intent=fav&eventId=<uuid> atomically via pendingIntent in POST /api/v1/auth/login.
      // Capture the real server response body before LoginForm triggers window.location.assign().
      let capturedLoginStatus = 0;
      let capturedLoginPayload: Record<string, unknown> | null = null;
      await page.route("**/api/v1/auth/login", async (route) => {
        if (route.request().method() !== "POST") {
          await route.continue();
          return;
        }
        const realResponse = await route.fetch();
        capturedLoginStatus = realResponse.status();
        capturedLoginPayload = (await realResponse.json()) as Record<string, unknown>;
        await route.fulfill({ response: realResponse });
      });
      try {
        await submitLoginForm(page);
        await page.waitForURL(
          (url) =>
            url.pathname === "/explorar" &&
            !url.searchParams.has("intent") &&
            !url.searchParams.has("eventId"),
        );
      } finally {
        await page.unroute("**/api/v1/auth/login");
      }
      expect(capturedLoginStatus).toBe(200);
      expect(capturedLoginPayload).not.toBeNull();
      expect(capturedLoginPayload!.authenticated).toBe(true);
      expect(capturedLoginPayload!.favouriteIntentApplied).toBe(true);
      await expect(page.getByText("Reto guardado en tus favoritos")).toBeVisible();
      await expect(
        page.getByRole("button", { name: "Quitar Trail Puentes Viejas de favoritos" }),
      ).toHaveAttribute("aria-pressed", "true");

      // Verify PUT idempotency explicitly (repeating PUT must return 200 without duplicating).
      const idempotentPut = await page.evaluate(async (eventId) => {
        const res = await fetch(`/api/v1/catalog/favourites/${eventId}`, {
          method: "PUT",
          credentials: "same-origin",
          headers: { Accept: "application/json" },
        });
        return { status: res.status, body: (await res.json()) as Record<string, unknown> };
      }, OPEN_EVENT_ID);
      expect(idempotentPut.status).toBe(200);
      expect(idempotentPut.body.isFavourite).toBe(true);
      expect(idempotentPut.body.eventId).toBe(OPEN_EVENT_ID);

      // Verify persistence in /mis-retos/favoritos across reload.
      await page.getByRole("link", { name: "Ver mis favoritos" }).click();
      await page.waitForURL((url) => url.pathname === "/mis-retos/favoritos");
      await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
      await expect(page.getByRole("main")).toContainText("1 reto guardado");
      await expect(page.locator("main article")).toHaveCount(1);
      await expect(page.locator("main article").first()).toContainText("Trail Puentes Viejas");

      await page.reload();
      await expect(page.getByRole("main")).toContainText("1 reto guardado");
      await expect(page.locator("main article").first()).toContainText("Trail Puentes Viejas");

      const [deleteFromFavsRes] = await Promise.all([
        page.waitForResponse(
          (res) =>
            res.url().includes(`/api/v1/catalog/favourites/${OPEN_EVENT_ID}`) &&
            res.request().method() === "DELETE",
        ),
        page.getByRole("button", { name: "Quitar Trail Puentes Viejas de favoritos" }).click(),
      ]);
      expect(deleteFromFavsRes.status()).toBe(200);
      await expect(page.getByText("Reto retirado de tus favoritos")).toBeVisible();
      await expect(page.getByRole("main")).toContainText("0 retos guardados");
      await expect(page.getByText("Todavía no tienes retos favoritos")).toBeVisible();

      // Step B: intent=fav originating from /retos/[slug]
      const logoutStatus = await page.evaluate(async () => {
        const res = await fetch("/api/v1/auth/logout", {
          method: "POST",
          credentials: "same-origin",
        });
        return res.status;
      });
      expect(logoutStatus).toBe(200);

      await page.goto(`/retos/${LAST_SPOT_EVENT_SLUG}`);
      await page.getByRole("link", { name: "Guardar reto" }).click();
      await page.waitForURL(
        (url) =>
          url.pathname === "/entrar" &&
          url.searchParams.get("returnTo") === `/retos/${LAST_SPOT_EVENT_SLUG}?intent=fav`,
      );

      const [putFromDetailRes] = await Promise.all([
        page.waitForResponse(
          (res) =>
            res.url().includes(`/api/v1/catalog/favourites/${LAST_SPOT_EVENT_ID}`) &&
            res.request().method() === "PUT",
        ),
        submitLoginForm(page),
      ]);
      expect(putFromDetailRes.status()).toBe(200);
      await page.waitForURL(
        (url) =>
          url.pathname === `/retos/${LAST_SPOT_EVENT_SLUG}` && !url.searchParams.has("intent"),
      );
      await expect(page.getByText("Reto guardado en tus favoritos")).toBeVisible();

      await page.goto("/mis-retos/favoritos");
      await expect(page.getByRole("main")).toContainText("1 reto guardado");
      await expect(page.locator("main article").first()).toContainText("Subida a La Najarra");
      await page.reload();
      await expect(page.locator("main article").first()).toContainText("Subida a La Najarra");

      const [deleteSecondRes] = await Promise.all([
        page.waitForResponse(
          (res) =>
            res.url().includes(`/api/v1/catalog/favourites/${LAST_SPOT_EVENT_ID}`) &&
            res.request().method() === "DELETE",
        ),
        page.getByRole("button", { name: "Quitar Subida a La Najarra de favoritos" }).click(),
      ]);
      expect(deleteSecondRes.status()).toBe(200);
      await expect(page.getByText("Todavía no tienes retos favoritos")).toBeVisible();
    } finally {
      // Best-effort cleanup so parallel or subsequent iterations always start clean.
      await page
        .evaluate(
          async ({ ids }) => {
            for (const id of ids) {
              await fetch(`/api/v1/catalog/favourites/${id}`, {
                method: "DELETE",
                credentials: "same-origin",
              }).catch(() => undefined);
            }
          },
          { ids: [OPEN_EVENT_ID, LAST_SPOT_EVENT_ID] },
        )
        .catch(() => undefined);
      releaseMutex();
    }
  });

  test("@p1 mobile DialogSheet filters, Escape focus restore, removable chips and zero overflow at 320px/390px", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    for (const vp of [
      { width: 320, height: 568 },
      { width: 390, height: 844 },
    ]) {
      await page.setViewportSize(vp);
      const res = await page.goto("/explorar");
      expect(res?.status()).toBe(200);
      await expect(page.locator("main article")).toHaveCount(12);

      const initialOverflow = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      }));
      expect(
        initialOverflow.scrollWidth,
        `Overflow on /explorar at ${String(vp.width)}px`,
      ).toBeLessThanOrEqual(initialOverflow.innerWidth);

      const openFiltersBtn = page.getByRole("button", { name: /^Abrir filtros/ });
      await expect(openFiltersBtn).toBeVisible();
      await openFiltersBtn.click();

      const dialog = page.getByRole("dialog", { name: "Filtrar y ordenar retos" });
      await expect(dialog).toBeVisible();
      const dialogOverflow = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      }));
      expect(dialogOverflow.scrollWidth).toBeLessThanOrEqual(dialogOverflow.innerWidth);

      // Escape closes the mobile sheet and restores focus to trigger.
      await page.keyboard.press("Escape");
      await expect(dialog).toBeHidden();
      await expect(openFiltersBtn).toBeFocused();

      // Apply multiple filters inside DialogSheet.
      await openFiltersBtn.click();
      await expect(dialog).toBeVisible();
      await page.locator("#explorar-mobile-disciplina").selectOption("trail");
      await page.locator("#explorar-mobile-nivel").selectOption("AVANZADO");
      await page.locator("#explorar-mobile-orden").selectOption("precio_asc");
      await dialog.getByRole("button", { name: "Aplicar filtros" }).click();

      await page.waitForURL(
        (url) =>
          url.pathname === "/explorar" &&
          url.searchParams.get("disciplina") === "trail" &&
          url.searchParams.get("nivel") === "AVANZADO" &&
          url.searchParams.get("orden") === "precio_asc",
      );
      await expect(dialog).toBeHidden();

      const filteredOverflow = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      }));
      expect(
        filteredOverflow.scrollWidth,
        `Overflow after mobile filters at ${String(vp.width)}px`,
      ).toBeLessThanOrEqual(filteredOverflow.innerWidth);

      const summaryRegion = page.getByRole("region", {
        name: "Resumen de resultados y filtros activos",
      });
      await expect(
        summaryRegion.getByRole("link", { name: "Quitar filtro Disciplina: Trail" }),
      ).toBeVisible();
      const removeLevelChip = summaryRegion.getByRole("link", {
        name: "Quitar filtro Nivel: Avanzado",
      });
      await removeLevelChip.scrollIntoViewIfNeeded();
      await removeLevelChip.click();

      await page.waitForURL(
        (url) =>
          url.pathname === "/explorar" &&
          url.searchParams.get("disciplina") === "trail" &&
          !url.searchParams.has("nivel") &&
          url.searchParams.get("orden") === "precio_asc",
      );

      const clearAllLink = summaryRegion.getByRole("link", { name: "Limpiar filtros" });
      await clearAllLink.scrollIntoViewIfNeeded();
      await clearAllLink.click();

      await page.waitForURL((url) => url.pathname === "/explorar" && url.search === "");
      await expect(
        summaryRegion.getByRole("list", { name: "Filtros activos aplicados" }),
      ).toHaveCount(0);
    }
  });

  test("@p1 keyboard traversal has no traps, visible focus ring and reduced-motion applies on discovery routes", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const routes = ["/", "/explorar", `/retos/${OPEN_EVENT_SLUG}`] as const;

    for (const route of routes) {
      await page.goto(route);
      const visited: string[] = [];
      let trapped = false;
      const missingFocusRing: string[] = [];

      let consecutiveDateSame = 0;
      for (let i = 0; i < 16; i += 1) {
        await page.keyboard.press("Tab");
        const activeInfo = await page.evaluate(() => {
          const el = document.activeElement;
          if (!el || el === document.body) {
            return {
              tag: "BODY",
              type: "",
              id: "",
              label: "",
              outlineStyle: "body",
              outlineWidth: 0,
            };
          }
          const style = window.getComputedStyle(el);
          return {
            tag: el.tagName,
            type: el instanceof HTMLInputElement ? el.type : "",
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
            // Native <input type="date"> tabs internally through dd/mm/yyyy/picker before advancing.
            if (
              activeInfo.tag === "INPUT" &&
              activeInfo.type === "date" &&
              consecutiveDateSame < 4
            ) {
              consecutiveDateSame += 1;
              continue;
            }
            trapped = true;
            break;
          }
          consecutiveDateSame = 0;
          if (activeInfo.outlineStyle === "none" || activeInfo.outlineWidth < 2) {
            missingFocusRing.push(key);
          }
          visited.push(key);
        }
      }

      expect(trapped, `Keyboard trap detected on ${route}`).toBe(false);
      expect(visited.length, `Insufficient focusable controls on ${route}`).toBeGreaterThan(3);
      expect(
        missingFocusRing,
        `Missing visible focus ring on ${route}: ${missingFocusRing.join(", ")}`,
      ).toEqual([]);
    }

    // Verify prefers-reduced-motion: reduce across discovery views.
    await page.emulateMedia({ reducedMotion: "reduce" });
    for (const route of routes) {
      await page.goto(route);
      const motionState = await page.evaluate(() => {
        const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        const interactive = document.querySelector("main button, main a[href]");
        return {
          reduced,
          transitionDuration: interactive
            ? window.getComputedStyle(interactive).transitionDuration
            : null,
          animationDuration: interactive
            ? window.getComputedStyle(interactive).animationDuration
            : null,
        };
      });
      expect(motionState.reduced, `reducedMotion media query mismatch on ${route}`).toBe(true);
      expect(motionState.transitionDuration, `transitionDuration not 0s on ${route}`).toBe("0s");
      expect(motionState.animationDuration, `animationDuration not 0s on ${route}`).toBe("0s");
    }
  });
});
