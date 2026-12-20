import { OakIcon } from "@/components/icons/OakIcons";
import { OakLink } from "@/components/ui/OakLink";
import { buildExplorarHref, type ExplorarFiltersState } from "./catalog-format";

export interface ExplorarPaginationProps {
  readonly filters: ExplorarFiltersState;
  readonly pagina: number;
  readonly totalPages: number;
}

const DISABLED_PILL_CLASSES =
  "inline-flex min-h-[48px] min-w-[48px] items-center justify-center gap-2 rounded-[var(--oak-radius-md)] border border-dashed border-[var(--oak-status-disabled-border-on-light)] bg-[var(--oak-status-disabled-surface-light)] px-4 text-[14px] font-medium text-[var(--oak-status-disabled-fg-on-light)]";

/**
 * Accessible URL-preserving pagination control for /explorar with >= 48x48 px link targets.
 */
export function ExplorarPagination({ filters, pagina, totalPages }: ExplorarPaginationProps) {
  if (totalPages <= 1) {
    return null;
  }

  const hasPrevious = pagina > 1;
  const hasNext = pagina < totalPages;
  const previousPage = Math.min(Math.max(1, pagina - 1), totalPages);
  const nextPage = Math.min(totalPages, pagina + 1);

  return (
    <nav
      aria-label="Paginación de resultados"
      className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--oak-radius-lg)] border border-[var(--oak-border-control-default)] bg-[var(--oak-surface-raised)] p-3 text-[var(--oak-text-primary)]"
    >
      {hasPrevious ? (
        <OakLink
          href={buildExplorarHref(filters, previousPage)}
          variant="return"
          icon="action-chevron-left"
          aria-label="Ir a la página anterior"
        >
          Anterior
        </OakLink>
      ) : (
        <span aria-disabled="true" className={DISABLED_PILL_CLASSES}>
          <OakIcon name="action-chevron-left" size={16} />
          <span>Anterior</span>
        </span>
      )}

      <p className="m-0 px-2 text-center text-[14px] font-semibold text-[var(--oak-text-brand)]">
        Página {String(pagina)} de {String(totalPages)}
      </p>

      {hasNext ? (
        <OakLink
          href={buildExplorarHref(filters, nextPage)}
          variant="return"
          icon="action-chevron-right"
          aria-label="Ir a la página siguiente"
        >
          Siguiente
        </OakLink>
      ) : (
        <span aria-disabled="true" className={DISABLED_PILL_CLASSES}>
          <span>Siguiente</span>
          <OakIcon name="action-chevron-right" size={16} />
        </span>
      )}
    </nav>
  );
}
