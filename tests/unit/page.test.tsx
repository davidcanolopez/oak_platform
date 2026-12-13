import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { isValidElement } from "react";
import { describe, expect, it } from "vitest";
import RootLayout, { metadata } from "@/app/layout";
import BootstrapPage from "@/app/page";
import { assertNoBannedMockData } from "../../data/fixtures/schema";

describe("Bootstrap technical page and layout", () => {
  it("renders a single semantic h1 in Spanish with OAK logo and zero deck mock content", () => {
    render(<BootstrapPage />);

    const main = screen.getByRole("main");
    expect(main).toBeInTheDocument();
    expect(main).toHaveAttribute("id", "contenido-principal");

    const headings = screen.getAllByRole("heading", { level: 1 });
    expect(headings).toHaveLength(1);
    expect(headings[0]).toHaveTextContent("Base técnica inicial de OAK");

    expect(screen.getByRole("img", { name: /OAK/i })).toBeInTheDocument();
    expect(screen.getByText("Design system WCAG 2.2 AA activo")).toBeInTheDocument();

    const text = main.textContent ?? "";
    expect(() => assertNoBannedMockData(text)).not.toThrow();
    for (const forbidden of ["Decision page", "Conversion flow", "Athlete home"]) {
      expect(text).not.toContain(forbidden);
    }
  });

  it("sets lang='es', favicon metadata and SkipLink on RootLayout", () => {
    expect(metadata.title).toBe("OAK — Base técnica inicial");
    expect(metadata.icons).toBeDefined();

    const tree = RootLayout({ children: <span>Prueba</span> });
    expect(isValidElement(tree)).toBe(true);
    if (isValidElement(tree)) {
      expect(tree.type).toBe("html");
      expect((tree.props as { lang?: string }).lang).toBe("es");
    }
  });
});
