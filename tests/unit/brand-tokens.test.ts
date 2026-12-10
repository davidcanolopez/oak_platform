import fs from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { assertNoBannedMockData } from "../../data/fixtures/schema";
import canonicalTokens from "../../docs/brand/tokens.oak.v1.json";
import {
  compositeRgba8BitOnHex,
  contrastRatio,
  getMotionDurationMs,
  isProhibitedColorPair,
  linearizeSrgbChannel,
  OAK_ACCESSIBILITY,
  OAK_CANONICAL_TOKENS,
  OAK_ELEVATION,
  OAK_LOCAL_FONT_ASSETS,
  OAK_LOCAL_FONT_BUDGET_BYTES,
  OAK_MOTION,
  OAK_PRODUCT_LANGUAGE,
  OAK_RADIUS,
  OAK_RESPONSIVE,
  OAK_SPACING,
  OAK_TOKEN_SET,
  OAK_TYPOGRAPHY,
  parseHexColor,
  prefersReducedMotion,
  relativeLuminance,
  roundToDecimals,
  verifyCanonicalContrastMatrix,
} from "../../src/lib/brand/tokens";

function assertFunctionalTextContrast(fgHex: string, bgHex: string, label: string): number {
  const exact = contrastRatio(fgHex, bgHex);
  if (exact < 4.5) {
    throw new Error(
      `Contrast below 4.5:1 exact for ${label}: ${fgHex} on ${bgHex} = ${exact.toFixed(4)}:1`,
    );
  }
  return exact;
}

function assertUiComponentContrast(fgHex: string, bgHex: string, label: string): number {
  const exact = contrastRatio(fgHex, bgHex);
  if (exact < 3.0) {
    throw new Error(
      `UI contrast below 3.0:1 exact for ${label}: ${fgHex} on ${bgHex} = ${exact.toFixed(4)}:1`,
    );
  }
  return exact;
}

function assertTypographyCompliance(entry: {
  minSizePx: number;
  weight: number;
  allowedWeights: readonly number[];
  family: string;
}): void {
  if (entry.minSizePx < 12) {
    throw new Error(`Font size below 12 px minimum: ${String(entry.minSizePx)} px`);
  }
  if (entry.weight === 650 || entry.allowedWeights.includes(650)) {
    throw new Error("Synthesized font weight 650 is prohibited");
  }
  const allowed = new Set([400, 500, 600, 700, 800]);
  if (!allowed.has(entry.weight) || entry.allowedWeights.some((w) => !allowed.has(w))) {
    throw new Error(`Unsupported font weight detected in ${entry.family}`);
  }
}

describe("P1-005 / P2-007 canonical brand tokens, local assets and WCAG 2.2 AA contrast", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("calibrates WCAG 2.2 sRGB luminance against independent anchor vectors and rejects 4.49:1", () => {
    expect(contrastRatio("#FFFFFF", "#000000")).toBe(21);
    expect(roundToDecimals(contrastRatio("#17211B", "#E3D4BB"), 2)).toBe(11.34);
    expect(roundToDecimals(contrastRatio("#FF6B35", "#E3D4BB"), 2)).toBe(1.94);
    expect(linearizeSrgbChannel(0)).toBe(0);
    expect(relativeLuminance("#FFFFFF")).toBe(1);

    expect(roundToDecimals(contrastRatio("#4D6259", "#E3D4BB"), 2)).toBe(4.5 - 0.01);
    expect(() => assertFunctionalTextContrast("#4D6259", "#E3D4BB", "boundary-4.49")).toThrow(
      /4\.5:1/,
    );
    expect(() =>
      assertFunctionalTextContrast("#4D6258", "#E3D4BB", "borderline-muted-sand"),
    ).toThrow(/4\.4954/);

    expect(() => parseHexColor("invalid")).toThrow(/Invalid 6-digit hex color/);
    expect(() => compositeRgba8BitOnHex("invalid", "#E3D4BB")).toThrow(/Invalid rgba/);

    for (const anchor of canonicalTokens.contrastAudit.anchorVectors) {
      const exact = roundToDecimals(contrastRatio(anchor.foregroundHex, anchor.backgroundHex), 4);
      const rounded = roundToDecimals(exact, 2);
      expect(exact).toBe(anchor.expectedExact);
      expect(rounded).toBe(anchor.expectedRounded);
    }
  });

  it("preserves exact §4.2 core primitives and §4.3 base semantic tokens without pure black/white or deck variables", () => {
    expect(OAK_TOKEN_SET).toBe("oak.canonical.v1");
    expect(OAK_PRODUCT_LANGUAGE).toBe("es-ES");
    expect(OAK_CANONICAL_TOKENS).toBe(canonicalTokens);

    const expectedCorePrimitives = new Map<string, string>([
      ["oak.color.forest.950", "#08291F"],
      ["oak.color.forest.700", "#12372A"],
      ["oak.color.ground.900", "#17211B"],
      ["oak.color.lime.400", "#B7F34A"],
      ["oak.color.orange.500", "#FF6B35"],
      ["oak.color.sky.400", "#28B7E9"],
      ["oak.color.sand.300", "#E3D4BB"],
      ["oak.color.cream.100", "#EADCC5"],
      ["oak.color.muted.700", "#4D6258"],
      ["oak.color.line", "rgba(18, 55, 42, 0.18)"],
    ]);

    const coreEntries = Object.entries(canonicalTokens.color.primitive.core);
    expect(coreEntries).toHaveLength(expectedCorePrimitives.size);
    for (const [tokenName, tokenDef] of coreEntries) {
      expect(tokenDef.value).toBe(expectedCorePrimitives.get(tokenName));
    }

    const expectedBaseSemantics = new Map<string, string>([
      ["surface.canvas", "#E3D4BB"],
      ["surface.raised", "#EADCC5"],
      ["surface.brand", "#12372A"],
      ["surface.inverse", "#08291F"],
      ["text.primary", "#17211B"],
      ["text.secondary", "#4D6258"],
      ["text.brand", "#12372A"],
      ["text.inverse", "#EADCC5"],
      ["action.primary.background", "#FF6B35"],
      ["action.primary.foreground", "#17211B"],
      ["action.secondary.foreground", "#12372A"],
      ["progress.background", "#B7F34A"],
      ["progress.foreground", "#12372A"],
      ["info.background", "#28B7E9"],
      ["info.foreground", "#17211B"],
      ["focus.on-light", "#12372A"],
      ["focus.on-dark", "#B7F34A"],
    ]);

    const baseSemanticEntries = Object.entries(canonicalTokens.color.semantic.base);
    expect(baseSemanticEntries).toHaveLength(expectedBaseSemantics.size);
    for (const [tokenName, tokenDef] of baseSemanticEntries) {
      expect(tokenDef.value).toBe(expectedBaseSemantics.get(tokenName));
    }

    const serializedBrandTokens = JSON.stringify({
      color: canonicalTokens.color,
      elevation: canonicalTokens.elevation,
    }).toUpperCase();
    expect(serializedBrandTokens).not.toContain("#FFFFFF");
    expect(serializedBrandTokens).not.toContain("#000000");
    expect(serializedBrandTokens).not.toContain("RGB(255, 255, 255)");
    expect(serializedBrandTokens).not.toContain("RGB(0, 0, 0)");
    expect(serializedBrandTokens).not.toContain("RGBA(0, 0, 0");

    const serializedTokenTree = JSON.stringify({
      color: canonicalTokens.color,
      typography: OAK_TYPOGRAPHY,
      spacing: OAK_SPACING,
      radius: OAK_RADIUS,
      elevation: OAK_ELEVATION,
      responsive: OAK_RESPONSIVE,
      accessibility: OAK_ACCESSIBILITY,
      motion: OAK_MOTION,
    });
    for (const forbiddenDeckVar of ["--mist", "--forest-deep", "--deep"]) {
      expect(serializedTokenTree).not.toContain(forbiddenDeckVar);
    }
    expect(() => assertNoBannedMockData(canonicalTokens)).not.toThrow();
  });

  it("validates D1-05 candidate status and viz tokens with mandatory non-color signifiers", () => {
    const candidateEntries = Object.entries(canonicalTokens.color.semantic.d1Candidates);
    expect(candidateEntries.length).toBeGreaterThanOrEqual(36);

    const surfaceLookup = new Map<string, string>([
      ...Object.entries(canonicalTokens.color.semantic.base).map(
        ([k, v]) => [k, v.value] as [string, string],
      ),
      ...candidateEntries.map(([k, v]) => [k, v.value] as [string, string]),
    ]);

    for (const [tokenName, tokenDef] of candidateEntries) {
      expect(tokenDef.candidateForD1Approval).toBe(true);
      expect(tokenDef.gateStatus).toBe("PENDING_D1_APPROVAL");
      expect(tokenDef.requiresTextAndIcon).toBe(true);
      expect(tokenDef.nonColorSignifier.trim().length).toBeGreaterThan(10);

      if ("assignedSurfaces" in tokenDef && Array.isArray(tokenDef.assignedSurfaces)) {
        for (const surfaceName of tokenDef.assignedSurfaces) {
          const surfaceHex = surfaceLookup.get(surfaceName);
          expect(surfaceHex).toBeDefined();
          if (surfaceHex !== undefined) {
            const exact = assertFunctionalTextContrast(
              tokenDef.value,
              surfaceHex,
              `${tokenName} on ${surfaceName}`,
            );
            expect(exact).toBeGreaterThanOrEqual(4.5);
          }
        }
      }
    }
  });

  it("validates typography, motion durations, reduced-motion matchMedia and contrast verification helper", () => {
    for (const [, scaleEntry] of Object.entries(OAK_TYPOGRAPHY.scale)) {
      assertTypographyCompliance(scaleEntry);
    }

    expect(() =>
      assertTypographyCompliance({
        minSizePx: 10,
        weight: 400,
        allowedWeights: [400],
        family: "Inter",
      }),
    ).toThrow(/12 px/);
    expect(() =>
      assertTypographyCompliance({
        minSizePx: 14,
        weight: 650,
        allowedWeights: [650],
        family: "Sora",
      }),
    ).toThrow(/650/);

    expect(getMotionDurationMs("motion.fast", false)).toBe(160);
    expect(getMotionDurationMs("motion.standard", false)).toBe(240);
    expect(getMotionDurationMs("motion.reveal", false)).toBe(480);
    expect(getMotionDurationMs("motion.route.max", false)).toBe(1200);
    expect(getMotionDurationMs("motion.fast", true)).toBe(0);

    vi.stubGlobal("matchMedia", vi.fn().mockReturnValue({ matches: true }));
    expect(prefersReducedMotion()).toBe(true);
    expect(getMotionDurationMs("motion.reveal")).toBe(0);

    vi.stubGlobal("matchMedia", vi.fn().mockReturnValue({ matches: false }));
    expect(prefersReducedMotion()).toBe(false);

    vi.stubGlobal("matchMedia", undefined);
    expect(prefersReducedMotion()).toBe(false);

    const summary = verifyCanonicalContrastMatrix();
    expect(summary).toEqual({
      ok: true,
      anchorVectorsCount: 3,
      approvedBasePairsCount: 20,
      candidateD1PairsCount: 45,
      uiComponentAndFocusPairsCount: 27,
      decorativeDividersCount: 2,
      prohibitedPairsRejectedCount: 7,
      borderlineExceptionsCount: 1,
    });
  });

  it("enforces prohibited color pairs and decorative vs UI control borders", () => {
    const { prohibitedPairs, decorativeNonTextDividers } = canonicalTokens.contrastAudit;
    for (const pair of prohibitedPairs) {
      expect(isProhibitedColorPair(pair.foregroundHex, pair.backgroundHex)).toBe(true);
      expect(() =>
        assertFunctionalTextContrast(pair.foregroundHex, pair.backgroundHex, pair.label),
      ).toThrow(/4\.5:1/);
      expect(() =>
        assertUiComponentContrast(pair.foregroundHex, pair.backgroundHex, pair.label),
      ).toThrow(/3\.0:1/);
    }
    expect(isProhibitedColorPair("#17211B", "#E3D4BB")).toBe(false);

    for (const divider of decorativeNonTextDividers) {
      const compositedHex = compositeRgba8BitOnHex(divider.rgba, divider.backgroundHex);
      expect(compositedHex).toBe(divider.composited8BitHex);
      expect(() =>
        assertUiComponentContrast(compositedHex, divider.backgroundHex, divider.id),
      ).toThrow(/3\.0:1/);
    }
  });

  it("verifies local WOFF2 font payload <= 120 KB, SIL OFL licenses, zero external CDN and pure SVG masters", () => {
    const sora600 = fs.statSync("public/fonts/sora/sora-latin-600-normal.woff2").size;
    const sora700 = fs.statSync("public/fonts/sora/sora-latin-700-normal.woff2").size;
    const interWght = fs.statSync("public/fonts/inter/inter-latin-wght-normal.woff2").size;
    const totalFontBytes = sora600 + sora700 + interWght;

    expect(totalFontBytes).toBe(78384);
    expect(totalFontBytes).toBeLessThanOrEqual(OAK_LOCAL_FONT_BUDGET_BYTES);
    expect(OAK_LOCAL_FONT_ASSETS.reduce((acc, item) => acc + item.bytes, 0)).toBe(totalFontBytes);

    expect(fs.readFileSync("public/fonts/sora/OFL-1.1.txt", "utf8")).toContain(
      "SIL OPEN FONT LICENSE Version 1.1",
    );
    expect(fs.readFileSync("public/fonts/inter/OFL-1.1.txt", "utf8")).toContain(
      "SIL OPEN FONT LICENSE Version 1.1",
    );

    const tokensCss = fs.readFileSync("src/styles/tokens.css", "utf8");
    const globalsCss = fs.readFileSync("src/app/globals.css", "utf8");
    const layoutTsx = fs.readFileSync("src/app/layout.tsx", "utf8");
    const fontDocs = fs.readFileSync("docs/brand/FONT_LICENSES_V1.md", "utf8");
    const logoDocs = fs.readFileSync("docs/brand/LOGO_USAGE_V1.md", "utf8");

    expect(tokensCss).toContain("@font-face");
    expect(tokensCss).toContain("font-display: swap;");
    expect(tokensCss).toContain("/fonts/sora/sora-latin-600-normal.woff2");
    expect(tokensCss).toContain("/fonts/sora/sora-latin-700-normal.woff2");
    expect(tokensCss).toContain("/fonts/inter/inter-latin-wght-normal.woff2");
    expect(globalsCss).toContain("@media (prefers-reduced-motion: reduce)");

    const svgs = [
      fs.readFileSync("public/brand/oak-logo.svg", "utf8"),
      fs.readFileSync("public/brand/oak-mark.svg", "utf8"),
      fs.readFileSync("public/brand/oak-mark-inverse.svg", "utf8"),
      fs.readFileSync("public/brand/favicon.svg", "utf8"),
      fs.readFileSync("public/brand/topography-pattern.svg", "utf8"),
    ];

    for (const asset of [tokensCss, globalsCss, layoutTsx, ...svgs]) {
      const upper = asset.toUpperCase();
      expect(upper).not.toContain("#FFFFFF");
      expect(upper).not.toContain("#000000");
      expect(asset).not.toContain("--mist");
      expect(asset).not.toContain("--forest-deep");
      expect(asset).not.toContain("--deep");
      expect(asset).not.toContain("fonts.googleapis.com");
      expect(asset).not.toContain("fonts.gstatic.com");
      expect(asset).not.toContain("font-weight: 650");
      expect(() => assertNoBannedMockData(asset)).not.toThrow();
    }

    for (const svg of svgs) {
      expect(svg).toContain("<svg");
      expect(svg).not.toContain("filter:");
    }

    expect(() => assertNoBannedMockData(fontDocs)).not.toThrow();
    expect(() => assertNoBannedMockData(logoDocs)).not.toThrow();
  });
});
