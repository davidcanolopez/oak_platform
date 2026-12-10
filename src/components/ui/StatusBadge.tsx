import { OakIcon, type OakIconName } from "@/components/icons/OakIcons";
import type { SurfaceTheme } from "@/components/ui/Button";

export type StatusTone = "success" | "warning" | "danger" | "disabled" | "info";

export interface StatusBadgeProps {
  tone: StatusTone;
  label: string;
  icon?: OakIconName;
  surface?: SurfaceTheme;
  className?: string;
}

function getToneStyles(
  tone: StatusTone,
  surface: SurfaceTheme,
): {
  classes: string;
  defaultIcon: OakIconName;
} {
  switch (tone) {
    case "success":
      return {
        defaultIcon: "status-success",
        classes:
          surface === "dark"
            ? "border border-solid border-[var(--oak-status-success-border-on-dark)] bg-[var(--oak-status-success-surface-dark)] text-[var(--oak-status-success-fg-on-dark)]"
            : "border border-solid border-[var(--oak-status-success-border-on-light)] bg-[var(--oak-status-success-surface-light)] text-[var(--oak-status-success-fg-on-light)]",
      };
    case "warning":
      return {
        defaultIcon: "status-warning",
        classes:
          surface === "dark"
            ? "border border-solid border-[var(--oak-status-warning-border-on-dark)] bg-[var(--oak-status-warning-surface-dark)] text-[var(--oak-status-warning-fg-on-dark)]"
            : "border border-solid border-[var(--oak-status-warning-border-on-light)] bg-[var(--oak-status-warning-surface-light)] text-[var(--oak-status-warning-fg-on-light)]",
      };
    case "danger":
      return {
        defaultIcon: "status-danger",
        classes:
          surface === "dark"
            ? "border border-solid border-[var(--oak-status-danger-border-on-dark)] bg-[var(--oak-status-danger-surface-dark)] text-[var(--oak-status-danger-fg-on-dark)]"
            : "border border-solid border-[var(--oak-status-danger-border-on-light)] bg-[var(--oak-status-danger-surface-light)] text-[var(--oak-status-danger-fg-on-light)]",
      };
    case "disabled":
      return {
        defaultIcon: "status-disabled",
        classes:
          surface === "dark"
            ? "border border-dashed border-[var(--oak-status-disabled-border-on-dark)] bg-[var(--oak-status-disabled-surface-dark)] text-[var(--oak-status-disabled-fg-on-dark)]"
            : "border border-dashed border-[var(--oak-status-disabled-border-on-light)] bg-[var(--oak-status-disabled-surface-light)] text-[var(--oak-status-disabled-fg-on-light)]",
      };
    case "info":
      return {
        defaultIcon: "status-info",
        classes:
          "border border-solid border-[var(--oak-border-control-strong)] bg-[var(--oak-info-bg)] text-[var(--oak-info-fg)]",
      };
  }
}

/**
 * Non-interactive status indicator always pairing an SVG icon with explicit es-ES text.
 */
export function StatusBadge({ tone, label, icon, surface = "light", className }: StatusBadgeProps) {
  const { classes, defaultIcon } = getToneStyles(tone, surface);

  return (
    <span
      className={[
        "inline-flex items-center gap-1.5 rounded-[var(--oak-radius-full)] px-3 py-1 text-[12px] leading-[1.25] font-semibold tracking-[0.02em]",
        classes,
        className ?? "",
      ]
        .filter(Boolean)
        .join(" ")}
    >
      <OakIcon name={icon ?? defaultIcon} size={16} />
      <span>{label}</span>
    </span>
  );
}

export type EventCapacityState = "available" | "last_spot" | "sold_out" | "closed" | "cancelled";

export interface CapacityBadgeProps {
  state: EventCapacityState;
  remainingSpots?: number;
  surface?: SurfaceTheme;
  className?: string;
}

/**
 * Renders real event capacity status without artificial urgency or missing-data distortion.
 */
export function CapacityBadge({
  state,
  remainingSpots,
  surface = "light",
  className,
}: CapacityBadgeProps) {
  switch (state) {
    case "available":
      return (
        <StatusBadge
          tone="success"
          surface={surface}
          className={className}
          label={
            typeof remainingSpots === "number"
              ? `${String(remainingSpots)} plazas disponibles`
              : "Plazas disponibles"
          }
        />
      );
    case "last_spot":
      return (
        <StatusBadge
          tone="warning"
          surface={surface}
          className={className}
          label="Última plaza disponible"
        />
      );
    case "sold_out":
      return (
        <StatusBadge
          tone="disabled"
          surface={surface}
          className={className}
          label="Plazas agotadas"
        />
      );
    case "closed":
      return (
        <StatusBadge
          tone="disabled"
          surface={surface}
          className={className}
          label="Inscripciones cerradas"
        />
      );
    case "cancelled":
      return (
        <StatusBadge
          tone="danger"
          surface={surface}
          className={className}
          label="Evento cancelado"
        />
      );
  }
}
