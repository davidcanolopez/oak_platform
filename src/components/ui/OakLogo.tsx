import { useId } from "react";

export type OakLogoVariant = "primary" | "inverse" | "mono-dark" | "mono-light";
export type OakLogoLockup = "full" | "mark";

export interface OakLogoProps {
  variant?: OakLogoVariant;
  lockup?: OakLogoLockup;
  height?: number;
  title?: string;
  decorative?: boolean;
  className?: string;
}

function resolveLogoPalette(variant: OakLogoVariant): { primary: string; accent: string } {
  switch (variant) {
    case "primary":
      return { primary: "var(--oak-color-forest-700)", accent: "var(--oak-color-orange-500)" };
    case "inverse":
      return { primary: "var(--oak-color-cream-100)", accent: "var(--oak-color-orange-500)" };
    case "mono-dark":
      return { primary: "var(--oak-color-forest-700)", accent: "var(--oak-color-forest-700)" };
    case "mono-light":
      return { primary: "var(--oak-color-cream-100)", accent: "var(--oak-color-cream-100)" };
  }
}

/**
 * Vector OAK brand mark and wordmark preserving exact aspect ratio without CSS filters.
 */
export function OakLogo({
  variant = "primary",
  lockup = "full",
  height = 36,
  title = "OAK — Overcome. Achieve. Keep going.",
  decorative = false,
  className,
}: OakLogoProps) {
  const titleId = useId();
  const minHeight = lockup === "full" ? 24 : 20;
  const safeHeight = Math.max(height, minHeight);
  const { primary, accent } = resolveLogoPalette(variant);
  const viewBox = lockup === "full" ? "0 0 232 64" : "0 0 64 64";
  const width = lockup === "full" ? Math.round((safeHeight * 232) / 64) : safeHeight;

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox={viewBox}
      width={width}
      height={safeHeight}
      fill="none"
      className={className ? `shrink-0 ${className}` : "shrink-0"}
      role={decorative ? undefined : "img"}
      aria-hidden={decorative ? true : undefined}
      aria-labelledby={decorative ? undefined : titleId}
      focusable="false"
    >
      {decorative ? null : <title id={titleId}>{title}</title>}
      <g>
        <path
          d="M32 6C46.8 6 58 16.4 58 31.6C58 47.2 46.6 58 32 58C17.4 58 6 46.8 6 32C6 17.2 17.2 6 32 6Z"
          stroke={primary}
          strokeWidth="5"
          strokeLinecap="round"
        />
        <path
          d="M32.4 16.5C41.2 16.5 48 22.8 48 31.8C48 41 41.2 47.5 32 47.5C22.8 47.5 16 40.8 16 31.8C16 22.8 23.2 16.5 32.4 16.5Z"
          stroke={primary}
          strokeWidth="4.2"
          strokeLinecap="round"
        />
        <path
          d="M47.8 9.2C52.6 12.1 56.2 16.2 58.1 21.1"
          stroke={accent}
          strokeWidth="4.6"
          strokeLinecap="round"
        />
        <circle cx="32" cy="32" r="3.5" fill={primary} />
      </g>
      {lockup === "full" ? (
        <g stroke={primary} strokeWidth="6.2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M98 15C108 15 115 22.2 115 32C115 41.8 108 49 98 49C88 49 81 41.8 81 32C81 22.2 88 15 98 15Z" />
          <path d="M129 49L146 15L163 49" />
          <path d="M134.5 39H157.5" />
          <path d="M179 15V49" />
          <path d="M210 15L181 32.5" />
          <path d="M188 29L212 49" />
        </g>
      ) : null}
    </svg>
  );
}
