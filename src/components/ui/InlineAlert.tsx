"use client";

import type { ReactNode } from "react";
import { OakIcon, type OakIconName } from "@/components/icons/OakIcons";
import { IconButton, type SurfaceTheme } from "@/components/ui/Button";
import type { StatusTone } from "@/components/ui/StatusBadge";

export interface InlineAlertProps {
  tone: Exclude<StatusTone, "disabled">;
  title: string;
  description?: string;
  action?: ReactNode;
  onDismiss?: () => void;
  dismissLabel?: string;
  surface?: SurfaceTheme;
  liveMode?: "polite" | "assertive" | "off";
  className?: string;
}

function getAlertToneClasses(
  tone: Exclude<StatusTone, "disabled">,
  surface: SurfaceTheme,
): {
  classes: string;
  icon: OakIconName;
} {
  switch (tone) {
    case "success":
      return {
        icon: "status-success",
        classes:
          surface === "dark"
            ? "border-[var(--oak-status-success-border-on-dark)] border-l-[var(--oak-status-success-border-on-dark)] bg-[var(--oak-status-success-surface-dark)] text-[var(--oak-status-success-fg-on-dark)]"
            : "border-[var(--oak-status-success-border-on-light)] border-l-[var(--oak-status-success-border-on-light)] bg-[var(--oak-status-success-surface-light)] text-[var(--oak-status-success-fg-on-light)]",
      };
    case "warning":
      return {
        icon: "status-warning",
        classes:
          surface === "dark"
            ? "border-[var(--oak-status-warning-border-on-dark)] border-l-[var(--oak-status-warning-border-on-dark)] bg-[var(--oak-status-warning-surface-dark)] text-[var(--oak-status-warning-fg-on-dark)]"
            : "border-[var(--oak-status-warning-border-on-light)] border-l-[var(--oak-status-warning-border-on-light)] bg-[var(--oak-status-warning-surface-light)] text-[var(--oak-status-warning-fg-on-light)]",
      };
    case "danger":
      return {
        icon: "status-danger",
        classes:
          surface === "dark"
            ? "border-[var(--oak-status-danger-border-on-dark)] border-l-[var(--oak-status-danger-border-on-dark)] bg-[var(--oak-status-danger-surface-dark)] text-[var(--oak-status-danger-fg-on-dark)]"
            : "border-[var(--oak-status-danger-border-on-light)] border-l-[var(--oak-status-danger-border-on-light)] bg-[var(--oak-status-danger-surface-light)] text-[var(--oak-status-danger-fg-on-light)]",
      };
    case "info":
      return {
        icon: "status-info",
        classes:
          "border-[var(--oak-border-control-strong)] border-l-[var(--oak-border-control-strong)] bg-[var(--oak-info-bg)] text-[var(--oak-info-fg)]",
      };
  }
}

/**
 * Accessible inline feedback box with icon + border + left bar and non-focus-stealing live semantics.
 */
export function InlineAlert({
  tone,
  title,
  description,
  action,
  onDismiss,
  dismissLabel = "Cerrar aviso",
  surface = "light",
  liveMode,
  className,
}: InlineAlertProps) {
  const { classes, icon } = getAlertToneClasses(tone, surface);
  const resolvedLive = liveMode ?? (tone === "danger" ? "assertive" : "polite");
  const role =
    resolvedLive === "off" ? undefined : resolvedLive === "assertive" ? "alert" : "status";

  return (
    <div
      role={role}
      aria-live={resolvedLive === "off" ? undefined : resolvedLive}
      className={[
        "flex flex-col gap-3 rounded-[var(--oak-radius-md)] border border-l-4 p-4 sm:flex-row sm:items-start sm:justify-between",
        classes,
        className ?? "",
      ]
        .filter(Boolean)
        .join(" ")}
    >
      <div className="flex min-w-0 items-start gap-3">
        <span className="mt-0.5 shrink-0">
          <OakIcon name={icon} size={20} />
        </span>
        <div className="flex min-w-0 flex-col gap-1">
          <p className="m-0 text-[14px] leading-[1.45] font-semibold">{title}</p>
          {description ? (
            <p className="m-0 text-[14px] leading-[1.45] font-normal">{description}</p>
          ) : null}
          {action ? <div className="mt-2 flex flex-wrap gap-2">{action}</div> : null}
        </div>
      </div>
      {onDismiss ? (
        <div className="shrink-0 self-end sm:self-start">
          <IconButton
            icon="action-close"
            aria-label={dismissLabel}
            surface={surface}
            onClick={onDismiss}
          />
        </div>
      ) : null}
    </div>
  );
}

export interface LiveToastProps extends InlineAlertProps {
  visible: boolean;
}

/**
 * Global non-blocking live notification positioned at toast z-index without auto-expiring errors.
 */
export function LiveToast({ visible, className, ...alertProps }: LiveToastProps) {
  if (!visible) {
    return null;
  }

  return (
    <div
      className={[
        "fixed right-4 bottom-20 left-4 z-[var(--oak-z-toast)] mx-auto max-w-lg shadow-[var(--oak-elevation-md)] sm:bottom-6 sm:left-auto",
        className ?? "",
      ]
        .filter(Boolean)
        .join(" ")}
    >
      <InlineAlert {...alertProps} />
    </div>
  );
}
