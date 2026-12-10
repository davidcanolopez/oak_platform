import { prefersReducedMotion } from "@/lib/brand/tokens";

export interface SkeletonBlockProps {
  variant?: "card" | "row" | "text";
  count?: number;
  label?: string;
  className?: string;
}

/**
 * Dimension-preserving loading skeleton (F-14) suppressing shimmer under prefers-reduced-motion.
 */
export function SkeletonBlock({
  variant = "card",
  count = 1,
  label = "Cargando contenido...",
  className,
}: SkeletonBlockProps) {
  const pulseClass = prefersReducedMotion() ? "" : "oak-skeleton-pulse";
  const items = Array.from({ length: Math.max(1, count) }, (_, idx) => idx);

  return (
    <div
      aria-busy="true"
      aria-live="polite"
      className={className ? `flex flex-col gap-3 ${className}` : "flex flex-col gap-3"}
    >
      <p className="m-0 text-[14px] font-medium text-[var(--oak-text-brand)]">{label}</p>
      {items.map((idx) => {
        if (variant === "text") {
          return (
            <div
              key={idx}
              aria-hidden="true"
              className={`h-5 w-full rounded-[var(--oak-radius-sm)] bg-[var(--oak-status-disabled-surface-light)] ${pulseClass}`}
            />
          );
        }
        if (variant === "row") {
          return (
            <div
              key={idx}
              aria-hidden="true"
              className="flex min-h-[64px] items-center justify-between gap-4 rounded-[var(--oak-radius-md)] border border-[var(--oak-border-control-default)] bg-[var(--oak-surface-raised)] p-4"
            >
              <div
                className={`h-4 w-2/5 rounded-[var(--oak-radius-sm)] bg-[var(--oak-status-disabled-surface-light)] ${pulseClass}`}
              />
              <div
                className={`h-4 w-1/4 rounded-[var(--oak-radius-sm)] bg-[var(--oak-status-disabled-surface-light)] ${pulseClass}`}
              />
            </div>
          );
        }
        return (
          <div
            key={idx}
            aria-hidden="true"
            className="flex min-h-[220px] flex-col gap-3 rounded-[var(--oak-radius-lg)] border-2 border-[var(--oak-border-control-default)] bg-[var(--oak-surface-raised)] p-4"
          >
            <div
              className={`h-24 w-full rounded-[var(--oak-radius-md)] bg-[var(--oak-status-disabled-surface-light)] ${pulseClass}`}
            />
            <div
              className={`h-5 w-3/4 rounded-[var(--oak-radius-sm)] bg-[var(--oak-status-disabled-surface-light)] ${pulseClass}`}
            />
            <div
              className={`h-4 w-1/2 rounded-[var(--oak-radius-sm)] bg-[var(--oak-status-disabled-surface-light)] ${pulseClass}`}
            />
          </div>
        );
      })}
    </div>
  );
}

export interface ProgressBarProps {
  label: string;
  value: number;
  max?: number;
  className?: string;
}

/**
 * High-contrast progress bar using progress.background (#B7F34A) inside bordered surface.raised track.
 */
export function ProgressBar({ label, value, max = 100, className }: ProgressBarProps) {
  const safeMax = max > 0 ? max : 100;
  const clamped = Math.min(safeMax, Math.max(0, value));
  const percent = Math.round((clamped / safeMax) * 100);

  return (
    <div className={className ? `flex flex-col gap-1.5 ${className}` : "flex flex-col gap-1.5"}>
      <div className="flex items-baseline justify-between gap-2 text-[14px] font-semibold text-[var(--oak-progress-fg)]">
        <span>{label}</span>
        <span>{percent} %</span>
      </div>
      <div
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={safeMax}
        aria-valuenow={clamped}
        className="h-3 w-full overflow-hidden rounded-[var(--oak-radius-full)] border-2 border-[var(--oak-border-control-strong)] bg-[var(--oak-surface-raised)]"
      >
        <div
          className="h-full bg-[var(--oak-progress-bg)] transition-[width] duration-[var(--oak-motion-standard)]"
          style={{ width: `${String(percent)}%` }}
        />
      </div>
    </div>
  );
}
