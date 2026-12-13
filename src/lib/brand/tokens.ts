import canonicalTokens from "../../../docs/brand/tokens.oak.v1.json";

export interface RgbChannels {
  r: number;
  g: number;
  b: number;
}

export type OakMotionTokenName =
  "motion.fast" | "motion.standard" | "motion.reveal" | "motion.route.max";

export interface ContrastVerificationSummary {
  ok: boolean;
  anchorVectorsCount: number;
  approvedBasePairsCount: number;
  candidateD1PairsCount: number;
  uiComponentAndFocusPairsCount: number;
  decorativeDividersCount: number;
  prohibitedPairsRejectedCount: number;
  borderlineExceptionsCount: number;
}

export const OAK_TOKEN_SET = canonicalTokens.tokenSet;
export const OAK_PRODUCT_LANGUAGE = canonicalTokens.productLanguageDefault;
export const OAK_CONSTRAINTS = canonicalTokens.constraints;
export const OAK_CORE_PRIMITIVES = canonicalTokens.color.primitive.core;
export const OAK_CANDIDATE_PRIMITIVES = canonicalTokens.color.primitive.d1Candidate;
export const OAK_SEMANTIC_BASE = canonicalTokens.color.semantic.base;
export const OAK_SEMANTIC_BORDERS = canonicalTokens.color.semantic.borders;
export const OAK_SEMANTIC_CANDIDATES = canonicalTokens.color.semantic.d1Candidates;
export const OAK_TYPOGRAPHY = canonicalTokens.typography;
export const OAK_SPACING = canonicalTokens.spacing;
export const OAK_RADIUS = canonicalTokens.radius;
export const OAK_ELEVATION = canonicalTokens.elevation;
export const OAK_RESPONSIVE = canonicalTokens.responsive;
export const OAK_ACCESSIBILITY = canonicalTokens.accessibility;
export const OAK_MOTION = canonicalTokens.motion;
export const OAK_CONTRAST_MATRIX = canonicalTokens.contrastAudit;

export const OAK_LOCAL_FONT_BUDGET_BYTES = 120 * 1024;
export const OAK_LOCAL_FONT_ASSETS = [
  {
    family: "Sora",
    weight: "600",
    publicPath: "/fonts/sora/sora-latin-600-normal.woff2",
    licensePath: "/fonts/sora/OFL-1.1.txt",
    bytes: 15000,
  },
  {
    family: "Sora",
    weight: "700",
    publicPath: "/fonts/sora/sora-latin-700-normal.woff2",
    licensePath: "/fonts/sora/OFL-1.1.txt",
    bytes: 15128,
  },
  {
    family: "Inter",
    weight: "400 800",
    publicPath: "/fonts/inter/inter-latin-wght-normal.woff2",
    licensePath: "/fonts/inter/OFL-1.1.txt",
    bytes: 48256,
  },
] as const;

export const OAK_CANONICAL_TOKENS = canonicalTokens;

/**
 * Parses a 6-digit hexadecimal sRGB color into integer 8-bit RGB channels.
 */
export function parseHexColor(hex: string): RgbChannels {
  const match = /^#([0-9a-fA-F]{2})([0-9a-fA-F]{2})([0-9a-fA-F]{2})$/.exec(hex.trim());
  if (!match) {
    throw new Error(`Invalid 6-digit hex color: ${hex}`);
  }
  const [, rHex, gHex, bHex] = match;
  if (rHex === undefined || gHex === undefined || bHex === undefined) {
    throw new Error(`Missing RGB channel in hex color: ${hex}`);
  }
  return {
    r: Number.parseInt(rHex, 16),
    g: Number.parseInt(gHex, 16),
    b: Number.parseInt(bHex, 16),
  };
}

/**
 * Linearizes an 8-bit sRGB channel (0..255) per WCAG 2.2 using the 0.04045 threshold.
 */
export function linearizeSrgbChannel(channel8Bit: number): number {
  const normalized = channel8Bit / 255;
  return normalized <= 0.04045 ? normalized / 12.92 : ((normalized + 0.055) / 1.055) ** 2.4;
}

/**
 * Computes WCAG 2.2 relative luminance for a 6-digit sRGB hex color.
 */
export function relativeLuminance(hex: string): number {
  const { r, g, b } = parseHexColor(hex);
  return (
    0.2126 * linearizeSrgbChannel(r) +
    0.7152 * linearizeSrgbChannel(g) +
    0.0722 * linearizeSrgbChannel(b)
  );
}

/**
 * Computes the unrounded WCAG 2.2 contrast ratio between two hex colors.
 */
export function contrastRatio(fgHex: string, bgHex: string): number {
  const l1 = relativeLuminance(fgHex);
  const l2 = relativeLuminance(bgHex);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

/**
 * Rounds a floating-point number to a fixed decimal precision.
 */
export function roundToDecimals(value: number, decimals: number): number {
  return Number(value.toFixed(decimals));
}

/**
 * Composites an rgba(r, g, b, alpha) foreground over a hex background with 8-bit rounding.
 */
export function compositeRgba8BitOnHex(rgba: string, bgHex: string): string {
  const match =
    /^rgba\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(0?\.\d+|1|0)\s*\)$/.exec(
      rgba.trim(),
    );
  if (!match) {
    throw new Error(`Invalid rgba color string: ${rgba}`);
  }
  const [, rStr, gStr, bStr, aStr] = match;
  if (rStr === undefined || gStr === undefined || bStr === undefined || aStr === undefined) {
    throw new Error(`Incomplete rgba components: ${rgba}`);
  }
  const r = Number.parseInt(rStr, 10);
  const g = Number.parseInt(gStr, 10);
  const b = Number.parseInt(bStr, 10);
  const alpha = Number.parseFloat(aStr);
  const bg = parseHexColor(bgHex);
  const outR = Math.round(r * alpha + bg.r * (1 - alpha));
  const outG = Math.round(g * alpha + bg.g * (1 - alpha));
  const outB = Math.round(b * alpha + bg.b * (1 - alpha));
  const toHex = (n: number): string => n.toString(16).padStart(2, "0").toUpperCase();
  return `#${toHex(outR)}${toHex(outG)}${toHex(outB)}`;
}

/**
 * Checks whether a foreground/background hex pair belongs to the 7 prohibited OAK brand pairs.
 */
export function isProhibitedColorPair(fgHex: string, bgHex: string): boolean {
  const fg = fgHex.trim().toUpperCase();
  const bg = bgHex.trim().toUpperCase();
  return OAK_CONTRAST_MATRIX.prohibitedPairs.some(
    (pair) => pair.foregroundHex.toUpperCase() === fg && pair.backgroundHex.toUpperCase() === bg,
  );
}

/**
 * Recomputes and verifies every contrast pair declared in tokens.oak.v1.json.
 */
export function verifyCanonicalContrastMatrix(): ContrastVerificationSummary {
  let borderlineExceptionsCount = 0;

  for (const anchor of OAK_CONTRAST_MATRIX.anchorVectors) {
    const exact = roundToDecimals(contrastRatio(anchor.foregroundHex, anchor.backgroundHex), 4);
    if (exact !== anchor.expectedExact) {
      throw new Error(`Anchor vector mismatch for ${anchor.id}`);
    }
  }

  for (const pair of OAK_CONTRAST_MATRIX.approvedBasePairs) {
    const exact = contrastRatio(pair.foregroundHex, pair.backgroundHex);
    if (roundToDecimals(exact, 4) !== pair.exactRatio) {
      throw new Error(`Approved base contrast mismatch for ${pair.id}`);
    }
    if (pair.legacyBorderlineException) {
      borderlineExceptionsCount += 1;
    } else if (exact < 4.5) {
      throw new Error(`Approved base pair below 4.5:1 exact: ${pair.id}`);
    }
  }

  for (const pair of OAK_CONTRAST_MATRIX.candidateD1Pairs) {
    const exact = contrastRatio(pair.foregroundHex, pair.backgroundHex);
    if (roundToDecimals(exact, 4) !== pair.exactRatio || exact < 4.5) {
      throw new Error(`D1-05 candidate pair invalid: ${pair.id}`);
    }
  }

  for (const pair of OAK_CONTRAST_MATRIX.uiComponentAndFocusPairs) {
    const exact = contrastRatio(pair.foregroundHex, pair.backgroundHex);
    if (roundToDecimals(exact, 4) !== pair.exactRatio || exact < 3.0) {
      throw new Error(`UI border or focus pair below 3.0:1: ${pair.id}`);
    }
  }

  for (const divider of OAK_CONTRAST_MATRIX.decorativeNonTextDividers) {
    const composited = compositeRgba8BitOnHex(divider.rgba, divider.backgroundHex);
    const exact = contrastRatio(composited, divider.backgroundHex);
    if (composited !== divider.composited8BitHex || exact >= 3.0) {
      throw new Error(`Decorative divider invariant failed for ${divider.id}`);
    }
  }

  for (const prohibited of OAK_CONTRAST_MATRIX.prohibitedPairs) {
    const exact = contrastRatio(prohibited.foregroundHex, prohibited.backgroundHex);
    if (exact >= 3.0 || roundToDecimals(exact, 4) !== prohibited.exactRatio) {
      throw new Error(`Prohibited contrast pair mismatch: ${prohibited.label}`);
    }
  }

  return {
    ok: true,
    anchorVectorsCount: OAK_CONTRAST_MATRIX.anchorVectors.length,
    approvedBasePairsCount: OAK_CONTRAST_MATRIX.approvedBasePairs.length,
    candidateD1PairsCount: OAK_CONTRAST_MATRIX.candidateD1Pairs.length,
    uiComponentAndFocusPairsCount: OAK_CONTRAST_MATRIX.uiComponentAndFocusPairs.length,
    decorativeDividersCount: OAK_CONTRAST_MATRIX.decorativeNonTextDividers.length,
    prohibitedPairsRejectedCount: OAK_CONTRAST_MATRIX.prohibitedPairs.length,
    borderlineExceptionsCount,
  };
}

/**
 * Checks whether the current browser environment requests reduced motion.
 */
export function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return window.matchMedia(OAK_MOTION.reducedMotion.mediaQuery).matches;
}

/**
 * Returns the motion duration in milliseconds, collapsing to 0 under prefers-reduced-motion.
 */
export function getMotionDurationMs(
  tokenName: OakMotionTokenName,
  reducedMotionOverride?: boolean,
): number {
  const isReduced = reducedMotionOverride ?? prefersReducedMotion();
  if (isReduced) {
    return OAK_MOTION.reducedMotion.durationOverrideMs;
  }
  switch (tokenName) {
    case "motion.fast":
      return OAK_MOTION.tokens["motion.fast"].durationMs;
    case "motion.standard":
      return OAK_MOTION.tokens["motion.standard"].durationMs;
    case "motion.reveal":
      return OAK_MOTION.tokens["motion.reveal"].durationMs;
    case "motion.route.max":
      return OAK_MOTION.tokens["motion.route.max"].durationMs;
  }
}
