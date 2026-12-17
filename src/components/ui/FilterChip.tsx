"use client";

import { OakIcon } from "@/components/icons/OakIcons";
import { Button } from "@/components/ui/Button";

export interface FilterChipProps {
  label: string;
  selected: boolean;
  onToggle: () => void;
  disabled?: boolean;
  className?: string;
}

/**
 * Accessible toggleable filter chip (F-05) with >= 48px target and check SVG when selected.
 */
export function FilterChip({
  label,
  selected,
  onToggle,
  disabled = false,
  className,
}: FilterChipProps) {
  const classes = disabled
    ? "border border-dashed border-[var(--oak-status-disabled-border-on-light)] bg-[var(--oak-status-disabled-surface-light)] text-[var(--oak-status-disabled-fg-on-light)] cursor-not-allowed"
    : selected
      ? "oak-on-dark border-2 border-[var(--oak-border-control-strong)] bg-[var(--oak-surface-brand)] text-[var(--oak-text-inverse)]"
      : "border-2 border-[var(--oak-border-control-default)] bg-[var(--oak-surface-raised)] text-[var(--oak-text-primary)] hover:border-[var(--oak-border-control-strong)]";

  return (
    <button
      type="button"
      disabled={disabled}
      aria-pressed={selected}
      onClick={() => {
        if (!disabled) {
          onToggle();
        }
      }}
      className={[
        "inline-flex min-h-[48px] min-w-[48px] items-center justify-center gap-2 rounded-[var(--oak-radius-full)] px-4 text-[14px] font-medium transition-colors duration-[var(--oak-motion-fast)]",
        classes,
        className ?? "",
      ]
        .filter(Boolean)
        .join(" ")}
    >
      {selected ? <OakIcon name="status-success" size={16} /> : null}
      <span>{label}</span>
    </button>
  );
}

export interface RemovableFilterChipProps {
  category: string;
  valueLabel: string;
  onRemove: () => void;
  className?: string;
}

/**
 * Removable active filter chip exposing explicit category and value in aria-label.
 */
export function RemovableFilterChip({
  category,
  valueLabel,
  onRemove,
  className,
}: RemovableFilterChipProps) {
  return (
    <button
      type="button"
      onClick={onRemove}
      aria-label={`Quitar filtro ${category}: ${valueLabel}`}
      className={[
        "inline-flex min-h-[48px] min-w-[48px] items-center gap-2 rounded-[var(--oak-radius-full)] border-2 border-[var(--oak-border-control-strong)] bg-[var(--oak-surface-raised)] px-4 text-[14px] font-medium text-[var(--oak-text-brand)] hover:bg-[var(--oak-surface-canvas)]",
        className ?? "",
      ]
        .filter(Boolean)
        .join(" ")}
    >
      <span>
        {category}: {valueLabel}
      </span>
      <OakIcon name="action-close" size={16} />
    </button>
  );
}

export interface ActiveFilterItem {
  id: string;
  category: string;
  valueLabel: string;
}

export interface ActiveFiltersBarProps {
  filters: readonly ActiveFilterItem[];
  onRemoveFilter: (id: string) => void;
  onClearAll: () => void;
  resultsCountAnnouncement: string;
  className?: string;
}

/**
 * Active filter bar listing removable chips and polite live announcement of remaining results.
 */
export function ActiveFiltersBar({
  filters,
  onRemoveFilter,
  onClearAll,
  resultsCountAnnouncement,
  className,
}: ActiveFiltersBarProps) {
  return (
    <section
      aria-label="Filtros activos"
      className={[
        "flex flex-col gap-3 rounded-[var(--oak-radius-md)] border border-[var(--oak-border-divider-decorative)] bg-[var(--oak-surface-raised)] p-3",
        className ?? "",
      ]
        .filter(Boolean)
        .join(" ")}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p
          aria-live="polite"
          role="status"
          className="m-0 text-[14px] font-medium text-[var(--oak-text-primary)]"
        >
          {resultsCountAnnouncement}
        </p>
        {filters.length > 0 ? (
          <Button variant="tertiary" onClick={onClearAll}>
            Limpiar filtros
          </Button>
        ) : null}
      </div>
      {filters.length > 0 ? (
        <div className="flex flex-wrap gap-2">
          {filters.map((item) => (
            <RemovableFilterChip
              key={item.id}
              category={item.category}
              valueLabel={item.valueLabel}
              onRemove={() => onRemoveFilter(item.id)}
            />
          ))}
        </div>
      ) : null}
    </section>
  );
}
