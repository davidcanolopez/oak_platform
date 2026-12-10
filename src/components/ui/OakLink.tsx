import Link from "next/link";
import type { AnchorHTMLAttributes, ReactNode } from "react";
import { OakIcon, type OakIconName } from "@/components/icons/OakIcons";
import type { SurfaceTheme } from "@/components/ui/Button";

export interface SkipLinkProps {
  targetId?: string;
  label?: string;
}

/**
 * First focusable DOM element jumping directly to <main id="contenido-principal">.
 */
export function SkipLink({
  targetId = "#contenido-principal",
  label = "Saltar al contenido",
}: SkipLinkProps) {
  return (
    <a href={targetId} className="oak-skip-link">
      {label}
    </a>
  );
}

export type OakLinkVariant = "inline" | "nav" | "return";

export interface OakLinkProps extends AnchorHTMLAttributes<HTMLAnchorElement> {
  href: string;
  children: ReactNode;
  variant?: OakLinkVariant;
  surface?: SurfaceTheme;
  current?: boolean;
  icon?: OakIconName;
}

function getLinkVariantClasses(
  variant: OakLinkVariant,
  surface: SurfaceTheme,
  current: boolean,
): string {
  switch (variant) {
    case "inline":
      return surface === "dark"
        ? "oak-on-dark inline-flex items-center gap-1.5 font-medium text-[var(--oak-focus-on-dark)] underline underline-offset-4"
        : "inline-flex items-center gap-1.5 font-medium text-[var(--oak-text-brand)] underline underline-offset-4";
    case "nav":
      return current
        ? surface === "dark"
          ? "oak-on-dark inline-flex min-h-[48px] min-w-[48px] items-center gap-2 rounded-[var(--oak-radius-md)] border-2 border-[var(--oak-border-control-strong)] bg-[var(--oak-progress-bg)] px-3 font-semibold text-[var(--oak-progress-fg)] no-underline"
          : "inline-flex min-h-[48px] min-w-[48px] items-center gap-2 rounded-[var(--oak-radius-md)] border-2 border-[var(--oak-border-control-strong)] bg-[var(--oak-surface-brand)] px-3 font-semibold text-[var(--oak-text-inverse)] no-underline"
        : surface === "dark"
          ? "oak-on-dark inline-flex min-h-[48px] min-w-[48px] items-center gap-2 rounded-[var(--oak-radius-md)] border-2 border-transparent px-3 font-medium text-[var(--oak-text-inverse)] no-underline hover:border-[var(--oak-border-control-on-dark)]"
          : "inline-flex min-h-[48px] min-w-[48px] items-center gap-2 rounded-[var(--oak-radius-md)] border-2 border-transparent px-3 font-medium text-[var(--oak-text-brand)] no-underline hover:border-[var(--oak-border-control-default)]";
    case "return":
      return surface === "dark"
        ? "oak-on-dark inline-flex min-h-[48px] min-w-[48px] items-center gap-2 rounded-[var(--oak-radius-md)] border-2 border-[var(--oak-border-control-strong-on-dark)] px-4 font-medium text-[var(--oak-text-inverse)] no-underline hover:bg-[var(--oak-surface-inverse)]"
        : "inline-flex min-h-[48px] min-w-[48px] items-center gap-2 rounded-[var(--oak-radius-md)] border-2 border-[var(--oak-border-control-default)] bg-[var(--oak-surface-raised)] px-4 font-medium text-[var(--oak-text-brand)] no-underline hover:border-[var(--oak-border-control-strong)]";
  }
}

/**
 * Accessible link primitive supporting inline underlined text, navigation items and safe return links.
 */
export function OakLink({
  href,
  children,
  variant = "inline",
  surface = "light",
  current = false,
  icon,
  target,
  rel,
  className,
  id,
  onClick,
  tabIndex,
  "aria-label": ariaLabel,
  "aria-describedby": ariaDescribedBy,
}: OakLinkProps) {
  const variantClasses = getLinkVariantClasses(variant, surface, current);
  const resolvedIcon = icon ?? (variant === "return" ? "action-chevron-left" : undefined);
  const classes = [variantClasses, className ?? ""].filter(Boolean).join(" ");
  const content = (
    <>
      {resolvedIcon ? <OakIcon name={resolvedIcon} size={16} /> : null}
      <span>{children}</span>
    </>
  );

  if (href.startsWith("/")) {
    return (
      <Link
        href={href}
        id={id}
        aria-label={ariaLabel}
        aria-describedby={ariaDescribedBy}
        aria-current={current ? "page" : undefined}
        target={target === "_blank" ? "_blank" : undefined}
        rel={target === "_blank" ? "noopener noreferrer" : rel}
        onClick={onClick}
        tabIndex={tabIndex}
        className={classes}
      >
        {content}
      </Link>
    );
  }

  if (target === "_blank") {
    return (
      <a
        href={href}
        id={id}
        aria-label={ariaLabel}
        aria-describedby={ariaDescribedBy}
        aria-current={current ? "page" : undefined}
        target="_blank"
        rel="noopener noreferrer"
        onClick={onClick}
        tabIndex={tabIndex}
        className={classes}
      >
        {content}
      </a>
    );
  }

  return (
    <a
      href={href}
      id={id}
      aria-label={ariaLabel}
      aria-describedby={ariaDescribedBy}
      aria-current={current ? "page" : undefined}
      rel={rel}
      onClick={onClick}
      tabIndex={tabIndex}
      className={classes}
    >
      {content}
    </a>
  );
}
