import { OakLink } from "@/components/ui/OakLink";
import {
  formatResultsCountAnnouncement,
  formatSortOrderLabel,
  type ExplorarActiveFilterChip,
  type ExplorarFiltersState,
} from "./catalog-format";

export interface ExplorarActiveFiltersProps {
  readonly totalItems: number;
  readonly filters: ExplorarFiltersState;
  readonly chips: readonly ExplorarActiveFilterChip[];
}

/**
 * Pure-link active filters summary displaying polite live result count, active sort label and removable filter chips.
 */
export function ExplorarActiveFilters({ totalItems, filters, chips }: ExplorarActiveFiltersProps) {
  const countLabel = formatResultsCountAnnouncement(totalItems);
  const sortLabel = formatSortOrderLabel(filters.orden);

  return (
    <section
      aria-label="Resumen de resultados y filtros activos"
      className="flex flex-col gap-3 rounded-[var(--oak-radius-lg)] border border-[var(--oak-border-control-default)] bg-[var(--oak-surface-raised)] p-4 text-[var(--oak-text-primary)]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <p
            role="status"
            aria-live="polite"
            className="m-0 text-[16px] leading-[1.45] font-semibold text-[var(--oak-text-brand)]"
          >
            {countLabel}
          </p>
          <p className="m-0 text-[14px] leading-[1.45] text-[var(--oak-text-secondary)]">
            Ordenado por: {sortLabel}
          </p>
        </div>

        {chips.length > 0 ? (
          <OakLink href="/explorar" variant="return" icon="action-close">
            Limpiar filtros
          </OakLink>
        ) : null}
      </div>

      {chips.length > 0 ? (
        <ul
          aria-label="Filtros activos aplicados"
          className="m-0 flex list-none flex-wrap gap-2 p-0"
        >
          {chips.map((chip) => (
            <li key={chip.id}>
              <OakLink
                href={chip.removeHref}
                variant="nav"
                icon="action-close"
                aria-label={`Quitar filtro ${chip.category}: ${chip.valueLabel}`}
                className="rounded-[var(--oak-radius-full)] border-2 border-[var(--oak-border-control-strong)] bg-[var(--oak-surface-canvas)] px-4 text-[14px] font-medium text-[var(--oak-text-brand)]"
              >
                {chip.category}: {chip.valueLabel}
              </OakLink>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
