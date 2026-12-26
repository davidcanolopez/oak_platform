import fs from "node:fs";
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { HomeSearchForm } from "@/components/catalog/HomeSearchForm";
import { Button, FavouriteToggleButton } from "@/components/ui/Button";
import { FilterChip } from "@/components/ui/FilterChip";
import { OakLink, SkipLink } from "@/components/ui/OakLink";
import { PaginationNav } from "@/components/ui/ParticipantTable";
import { contrastRatio } from "@/lib/brand/tokens";

describe("P3-MNT-01 WCAG 2.2 AA SC 1.4.11 focus-ring contrast remediation", () => {
  afterEach(() => {
    cleanup();
  });

  it("AUD-01: scopes HomeSearchForm as data-oak-surface='light' inside dark hero without oak-on-dark controls", () => {
    const { container } = render(
      <section data-oak-surface="dark">
        <HomeSearchForm />
      </section>,
    );

    const lightContainer = container.querySelector('[data-oak-surface="light"]');
    expect(lightContainer).not.toBeNull();
    expect(container.querySelector('[data-oak-surface="dark"] > [data-oak-surface="light"]')).toBe(
      lightContainer,
    );

    const controls = [
      screen.getByLabelText("Buscar por nombre o localidad de Madrid"),
      screen.getByLabelText("Disciplina"),
      screen.getByRole("button", { name: "Buscar retos" }),
      screen.getByRole("link", { name: "Trail" }),
      screen.getByRole("link", { name: "Running" }),
      screen.getByRole("link", { name: "Ver todos los retos" }),
    ];

    for (const control of controls) {
      expect(control.closest("[data-oak-surface]")).toBe(lightContainer);
      expect(control).not.toHaveClass("oak-on-dark");
    }
  });

  it("AUD-01 & AUD-02: defines inheritable --oak-active-focus-ring and dual-contrast .oak-skip-link halo using OAK tokens", () => {
    const globalsCss = fs.readFileSync("src/app/globals.css", "utf8");

    expect(globalsCss).toMatch(
      /:root,\s*\[data-oak-surface="light"\]\s*\{[^}]*--oak-active-focus-ring:\s*var\(--oak-focus-on-light\);/s,
    );
    expect(globalsCss).toMatch(
      /\[data-oak-surface="dark"\]\s*\{[^}]*--oak-active-focus-ring:\s*var\(--oak-focus-on-dark\);/s,
    );
    expect(globalsCss).toMatch(
      /:focus-visible\s*\{[^}]*outline:\s*var\(--oak-focus-ring-width\)\s+solid\s+var\(--oak-active-focus-ring\);[^}]*outline-offset:\s*var\(--oak-focus-ring-offset\);/s,
    );
    expect(globalsCss).not.toContain('[data-oak-surface="dark"] :focus-visible');
    expect(globalsCss).toMatch(
      /\.oak-on-dark:focus-visible\s*\{[^}]*outline:\s*var\(--oak-focus-ring-width\)\s+solid\s+var\(--oak-focus-on-dark\);/s,
    );

    const skipLinkRuleMatch = globalsCss.match(/\.oak-skip-link:focus-visible\s*\{([^}]*)\}/s);
    expect(skipLinkRuleMatch).not.toBeNull();
    const skipLinkRule = skipLinkRuleMatch?.[1] ?? "";
    expect(skipLinkRule).toContain(
      "outline: var(--oak-focus-ring-width) solid var(--oak-focus-on-light);",
    );
    expect(skipLinkRule).toContain("outline-offset: var(--oak-focus-ring-offset);");
    expect(skipLinkRule).toContain("box-shadow:");
    expect(skipLinkRule).toContain("var(--oak-surface-raised)");
    expect(skipLinkRule).not.toMatch(/#[0-9a-fA-F]{3,8}/);
    expect(skipLinkRule).not.toContain("var(--oak-focus-on-dark)");

    // Ensure token pairings satisfy WCAG 2.2 AA SC 1.4.11 (>= 3.0:1) on both light and dark surfaces.
    expect(contrastRatio("#12372A", "#EADCC5")).toBeGreaterThanOrEqual(3.0);
    expect(contrastRatio("#12372A", "#E3D4BB")).toBeGreaterThanOrEqual(3.0);
    expect(contrastRatio("#EADCC5", "#08291F")).toBeGreaterThanOrEqual(3.0);
    expect(contrastRatio("#EADCC5", "#12372A")).toBeGreaterThanOrEqual(3.0);
    expect(contrastRatio("#B7F34A", "#08291F")).toBeGreaterThanOrEqual(3.0);
    expect(contrastRatio("#B7F34A", "#12372A")).toBeGreaterThanOrEqual(3.0);
    // Regression guard confirming the old lime-on-light rings failed SC 1.4.11.
    expect(contrastRatio("#B7F34A", "#EADCC5")).toBeLessThan(3.0);
    expect(contrastRatio("#B7F34A", "#E3D4BB")).toBeLessThan(3.0);

    render(<SkipLink />);
    expect(screen.getByRole("link", { name: "Saltar al contenido" })).toHaveClass("oak-skip-link");
  });

  it("AUD-03: omits oak-on-dark from solid brand controls painted over light parent surfaces", () => {
    const onToggle = vi.fn();
    const onPageChange = vi.fn();

    render(
      <div data-oak-surface="light">
        <FavouriteToggleButton eventTitle="Trail Sintético" pressed={true} onToggle={onToggle} />
        <FavouriteToggleButton eventTitle="Trail Libre" pressed={false} onToggle={onToggle} />
        <FilterChip label="Trail" selected={true} onToggle={onToggle} />
        <FilterChip label="Running" selected={false} onToggle={onToggle} />
        <PaginationNav page={2} totalPages={3} onPageChange={onPageChange} />
      </div>,
    );

    const favSaved = screen.getByRole("button", { name: "Quitar Trail Sintético de favoritos" });
    const favUnsaved = screen.getByRole("button", { name: "Guardar Trail Libre en favoritos" });
    const chipSelected = screen.getByRole("button", { name: "Trail" });
    const chipUnselected = screen.getByRole("button", { name: "Running" });
    const currentPageBtn = screen.getByRole("button", { name: "Página 2" });
    const otherPageBtn = screen.getByRole("button", { name: "Página 1" });

    expect(favSaved).toHaveAttribute("aria-pressed", "true");
    expect(favSaved).not.toHaveClass("oak-on-dark");
    expect(favUnsaved).not.toHaveClass("oak-on-dark");
    expect(chipSelected).toHaveAttribute("aria-pressed", "true");
    expect(chipSelected).not.toHaveClass("oak-on-dark");
    expect(chipUnselected).not.toHaveClass("oak-on-dark");
    expect(currentPageBtn).toHaveAttribute("aria-current", "page");
    expect(currentPageBtn).not.toHaveClass("oak-on-dark");
    expect(otherPageBtn).not.toHaveClass("oak-on-dark");
  });

  it("preserves explicit oak-on-dark only on dark-surface transparent/inline controls", () => {
    render(
      <div data-oak-surface="dark">
        <Button variant="secondary" surface="dark">
          Secundario oscuro
        </Button>
        <Button variant="tertiary" surface="dark">
          Terciario oscuro
        </Button>
        <OakLink href="/explorar" variant="nav" surface="dark">
          Explorar
        </OakLink>
      </div>,
    );

    expect(screen.getByRole("button", { name: "Secundario oscuro" })).toHaveClass("oak-on-dark");
    expect(screen.getByRole("button", { name: "Terciario oscuro" })).toHaveClass("oak-on-dark");
    expect(screen.getByRole("link", { name: "Explorar" })).toHaveClass("oak-on-dark");
  });
});
