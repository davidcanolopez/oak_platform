"use client";

import { useId } from "react";
import type { ButtonHTMLAttributes, MouseEvent, ReactNode } from "react";
import { OakIcon, type OakIconName } from "@/components/icons/OakIcons";

export type ButtonVariant = "primary" | "secondary" | "tertiary";
export type SurfaceTheme = "light" | "dark";

export interface ButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children"> {
  children: ReactNode;
  variant?: ButtonVariant;
  surface?: SurfaceTheme;
  loading?: boolean;
  loadingLabel?: string;
  disabledReason?: string;
  leadingIcon?: OakIconName;
  trailingIcon?: OakIconName;
  fullWidth?: boolean;
}

function getButtonVariantClasses(
  variant: ButtonVariant,
  surface: SurfaceTheme,
  disabled: boolean,
): string {
  if (disabled) {
    return surface === "dark"
      ? "border border-dashed border-[var(--oak-status-disabled-border-on-dark)] bg-[var(--oak-status-disabled-surface-dark)] text-[var(--oak-status-disabled-fg-on-dark)] cursor-not-allowed"
      : "border border-dashed border-[var(--oak-status-disabled-border-on-light)] bg-[var(--oak-status-disabled-surface-light)] text-[var(--oak-status-disabled-fg-on-light)] cursor-not-allowed";
  }

  switch (variant) {
    case "primary":
      return [
        "border-2 border-[var(--oak-border-control-strong)] bg-[var(--oak-action-primary-bg)] text-[var(--oak-action-primary-fg)]",
        "hover:shadow-[var(--oak-elevation-sm)] active:ring-2 active:ring-inset active:ring-[var(--oak-color-ground-900)]",
      ].join(" ");
    case "secondary":
      return surface === "dark"
        ? "oak-on-dark border-2 border-[var(--oak-border-control-strong-on-dark)] bg-transparent text-[var(--oak-text-inverse)] hover:bg-[var(--oak-surface-inverse)]"
        : "border-2 border-[var(--oak-border-control-strong)] bg-[var(--oak-surface-raised)] text-[var(--oak-action-secondary-fg)] hover:bg-[var(--oak-surface-canvas)]";
    case "tertiary":
      return surface === "dark"
        ? "oak-on-dark border-2 border-transparent bg-transparent text-[var(--oak-focus-on-dark)] underline underline-offset-4 hover:border-[var(--oak-border-control-on-dark)]"
        : "border-2 border-transparent bg-transparent text-[var(--oak-action-secondary-fg)] underline underline-offset-4 hover:border-[var(--oak-border-control-default)]";
  }
}

/**
 * Accessible action button enforcing >= 48x48 CSS px target, non-opacity disabled state and idempotent loading.
 */
export function Button({
  children,
  variant = "primary",
  surface = "light",
  loading = false,
  loadingLabel,
  disabled = false,
  disabledReason,
  leadingIcon,
  trailingIcon,
  fullWidth = false,
  type = "button",
  className,
  onClick,
  "aria-describedby": ariaDescribedBy,
  ...rest
}: ButtonProps) {
  const reasonId = useId();
  const isInactive = disabled || loading;
  const variantClasses = getButtonVariantClasses(variant, surface, disabled);

  const handleClick = (event: MouseEvent<HTMLButtonElement>) => {
    if (isInactive) {
      event.preventDefault();
      return;
    }
    onClick?.(event);
  };

  const describedByIds = [ariaDescribedBy, disabled && disabledReason ? reasonId : undefined]
    .filter(Boolean)
    .join(" ");

  return (
    <span className={fullWidth ? "flex w-full flex-col gap-1" : "inline-flex flex-col gap-1"}>
      <button
        type={type}
        disabled={disabled}
        aria-disabled={loading ? true : undefined}
        aria-busy={loading ? true : undefined}
        aria-describedby={describedByIds || undefined}
        onClick={handleClick}
        className={[
          "inline-flex min-h-[48px] min-w-[48px] items-center justify-center gap-2 rounded-[var(--oak-radius-md)] px-4 py-2.5 text-[14px] leading-[1.35] font-semibold transition-colors duration-[var(--oak-motion-fast)]",
          fullWidth ? "w-full" : "",
          variantClasses,
          className ?? "",
        ]
          .filter(Boolean)
          .join(" ")}
        {...rest}
      >
        {loading ? (
          <OakIcon name="state-loading" size={16} />
        ) : disabled ? (
          <OakIcon name="status-disabled" size={16} />
        ) : leadingIcon ? (
          <OakIcon name={leadingIcon} size={16} />
        ) : null}
        <span>{loading && loadingLabel ? loadingLabel : children}</span>
        {!loading && trailingIcon ? <OakIcon name={trailingIcon} size={16} /> : null}
      </button>
      {disabled && disabledReason ? (
        <span
          id={reasonId}
          className={
            surface === "dark"
              ? "text-[12px] text-[var(--oak-status-disabled-fg-on-dark)]"
              : "text-[12px] text-[var(--oak-status-disabled-fg-on-light)]"
          }
        >
          {disabledReason}
        </span>
      ) : null}
    </span>
  );
}

export interface IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children"> {
  icon: OakIconName;
  "aria-label": string;
  surface?: SurfaceTheme;
  loading?: boolean;
}

/**
 * Icon-only button strictly >= 48x48 CSS px with mandatory es-ES aria-label.
 */
export function IconButton({
  icon,
  surface = "light",
  loading = false,
  disabled = false,
  type = "button",
  className,
  onClick,
  ...rest
}: IconButtonProps) {
  const isInactive = disabled || loading;

  const surfaceClasses = disabled
    ? surface === "dark"
      ? "border border-dashed border-[var(--oak-status-disabled-border-on-dark)] bg-[var(--oak-status-disabled-surface-dark)] text-[var(--oak-status-disabled-fg-on-dark)] cursor-not-allowed"
      : "border border-dashed border-[var(--oak-status-disabled-border-on-light)] bg-[var(--oak-status-disabled-surface-light)] text-[var(--oak-status-disabled-fg-on-light)] cursor-not-allowed"
    : surface === "dark"
      ? "oak-on-dark border-2 border-[var(--oak-border-control-on-dark)] bg-transparent text-[var(--oak-text-inverse)] hover:border-[var(--oak-border-control-strong-on-dark)]"
      : "border-2 border-[var(--oak-border-control-default)] bg-[var(--oak-surface-raised)] text-[var(--oak-text-brand)] hover:border-[var(--oak-border-control-strong)]";

  return (
    <button
      type={type}
      disabled={disabled}
      aria-disabled={loading ? true : undefined}
      aria-busy={loading ? true : undefined}
      onClick={(event) => {
        if (isInactive) {
          event.preventDefault();
          return;
        }
        onClick?.(event);
      }}
      className={[
        "inline-flex min-h-[48px] min-w-[48px] items-center justify-center rounded-[var(--oak-radius-md)] transition-colors duration-[var(--oak-motion-fast)]",
        surfaceClasses,
        className ?? "",
      ]
        .filter(Boolean)
        .join(" ")}
      {...rest}
    >
      <OakIcon name={loading ? "state-loading" : icon} size={24} />
    </button>
  );
}

export interface FavouriteToggleButtonProps {
  eventTitle: string;
  pressed: boolean;
  onToggle: () => void;
  disabled?: boolean;
  loading?: boolean;
  requiresAuthHint?: boolean;
  compact?: boolean;
  className?: string;
}

/**
 * Idempotent favourite toggle button (AC-J02-04) with contextual aria-label and >= 48x48 target.
 */
export function FavouriteToggleButton({
  eventTitle,
  pressed,
  onToggle,
  disabled = false,
  loading = false,
  requiresAuthHint = false,
  compact = false,
  className,
}: FavouriteToggleButtonProps) {
  const authHintId = useId();
  const actionLabel = pressed ? "Guardado en favoritos" : "Guardar reto";
  const accessibleLabel = pressed
    ? `Quitar ${eventTitle} de favoritos`
    : `Guardar ${eventTitle} en favoritos`;

  const stateClasses = disabled
    ? "border border-dashed border-[var(--oak-status-disabled-border-on-light)] bg-[var(--oak-status-disabled-surface-light)] text-[var(--oak-status-disabled-fg-on-light)] cursor-not-allowed"
    : pressed
      ? "oak-on-dark border-2 border-[var(--oak-border-control-strong)] bg-[var(--oak-surface-brand)] text-[var(--oak-text-inverse)]"
      : "border-2 border-[var(--oak-border-control-default)] bg-[var(--oak-surface-raised)] text-[var(--oak-text-brand)] hover:border-[var(--oak-border-control-strong)]";

  return (
    <span className="inline-flex flex-col gap-1">
      <button
        type="button"
        disabled={disabled}
        aria-pressed={pressed}
        aria-busy={loading ? true : undefined}
        aria-label={accessibleLabel}
        aria-describedby={requiresAuthHint ? authHintId : undefined}
        onClick={() => {
          if (!disabled && !loading) {
            onToggle();
          }
        }}
        className={[
          "inline-flex min-h-[48px] min-w-[48px] items-center justify-center gap-2 rounded-[var(--oak-radius-md)] px-3 text-[14px] font-medium transition-colors duration-[var(--oak-motion-fast)]",
          stateClasses,
          className ?? "",
        ]
          .filter(Boolean)
          .join(" ")}
      >
        <OakIcon
          name={loading ? "state-loading" : pressed ? "fav-saved" : "fav-outline"}
          size={20}
        />
        {compact ? null : <span>{actionLabel}</span>}
      </button>
      {requiresAuthHint ? (
        <span
          id={authHintId}
          className="rounded-[var(--oak-radius-sm)] bg-[var(--oak-surface-raised)] px-2 py-0.5 text-[12px] text-[var(--oak-text-secondary)]"
        >
          Al pulsar volverás a este reto tras entrar.
        </span>
      ) : null}
    </span>
  );
}
