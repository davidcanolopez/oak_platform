import { InlineAlert, OakLink, StatusBadge } from "@/components/ui";
import type { PublishChecklistDto } from "@/shared/contracts/organizer-ops";
import {
  formatChecklistSectionLabel,
  PRO_PUBLISH_DEFERRED_NOTICE_ES,
  resolveChecklistSectionHref,
} from "./pro-events-format";

export interface ProEventChecklistSectionProps {
  readonly eventId: string;
  readonly publishChecklist: PublishChecklistDto;
}

/**
 * Displays server-evaluated publishChecklist without broken lifecycle links (P5-006 owns transitions).
 */
export function ProEventChecklistSection({
  eventId,
  publishChecklist,
}: ProEventChecklistSectionProps) {
  const { isReadyToPublish, missingChecklistItems } = publishChecklist;

  return (
    <section
      aria-labelledby="pro-publicacion-heading"
      className="flex flex-col gap-5 rounded-[var(--oak-radius-lg)] border-2 border-[var(--oak-border-control-default)] bg-[var(--oak-surface-raised)] p-5 shadow-[var(--oak-elevation-sm)] sm:p-6"
    >
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2
            id="pro-publicacion-heading"
            className="oak-font-display m-0 text-[24px] leading-[1.2] font-semibold text-[var(--oak-text-brand)]"
          >
            Estado y lista de publicación
          </h2>
          <StatusBadge
            tone={isReadyToPublish ? "success" : "warning"}
            label={
              isReadyToPublish
                ? "Borrador listo para publicar"
                : `${String(missingChecklistItems.length)} requisitos pendientes`
            }
          />
        </div>
        <p className="m-0 max-w-3xl text-[14px] leading-[1.5] text-[var(--oak-text-primary)]">
          Verificación automática en servidor de los requisitos mínimos antes de abrir la prueba al
          catálogo público.
        </p>
      </div>

      <InlineAlert
        tone="info"
        title="Acciones de ciclo de vida en P5-006"
        description={PRO_PUBLISH_DEFERRED_NOTICE_ES}
        liveMode="off"
      />

      {isReadyToPublish ? (
        <InlineAlert
          tone="success"
          title="Todos los requisitos mínimos están completos"
          description="El evento cumple título, slug, ubicación en Madrid, fechas futuras coherentes, reglamento, cancelación, contacto público, modalidad con cupo y tarifa en EUR."
          liveMode="off"
        />
      ) : (
        <ul className="m-0 flex list-none flex-col gap-3 p-0">
          {missingChecklistItems.map((item) => (
            <li
              key={item.itemKey}
              className="flex flex-col gap-3 rounded-[var(--oak-radius-md)] border-2 border-[var(--oak-status-warning-border-on-light)] bg-[var(--oak-status-warning-surface-light)] p-4 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="flex flex-col gap-1">
                <span className="text-[12px] font-semibold tracking-[0.06em] text-[var(--oak-status-warning-fg-on-light)] uppercase">
                  {formatChecklistSectionLabel(item.section)}
                </span>
                <p className="m-0 text-[14px] leading-[1.45] font-medium text-[var(--oak-text-primary)]">
                  {item.userMessageEs}
                </p>
              </div>
              <OakLink
                href={resolveChecklistSectionHref(eventId, item.section)}
                variant="nav"
                surface="light"
                className="w-fit shrink-0 border-2 border-[var(--oak-border-control-strong)] bg-[var(--oak-surface-raised)]"
              >
                Revisar sección
              </OakLink>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
