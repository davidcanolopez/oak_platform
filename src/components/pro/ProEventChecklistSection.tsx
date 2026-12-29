"use client";

import { useState } from "react";
import { InlineAlert, OakLink, StatusBadge } from "@/components/ui";
import type { MissingChecklistItem } from "@/shared/contracts/http-errors";
import type {
  EventLifecycleTransitionResponse,
  PublishChecklistDto,
} from "@/shared/contracts/organizer-ops";
import { ProEventLifecycleActions } from "./ProEventLifecycleActions";
import {
  formatChecklistSectionLabel,
  formatEventStatusBadge,
  resolveChecklistSectionHref,
  type ProEventStatus,
} from "./pro-events-format";

export interface ProEventChecklistSectionProps {
  readonly eventId: string;
  readonly eventSlug?: string;
  readonly eventStatus?: ProEventStatus;
  readonly canManageLifecycle?: boolean;
  readonly totalReservedCount?: number;
  readonly publishChecklist: PublishChecklistDto;
}

/**
 * Displays server-evaluated publishChecklist (updated dynamically on 422) and RBAC-guarded lifecycle actions.
 */
export function ProEventChecklistSection({
  eventId,
  eventSlug = "",
  eventStatus = "DRAFT",
  canManageLifecycle = false,
  totalReservedCount = 0,
  publishChecklist,
}: ProEventChecklistSectionProps) {
  const [localStatus, setLocalStatus] = useState<{
    readonly base: ProEventStatus;
    readonly value: ProEventStatus;
  } | null>(null);
  const [localChecklist, setLocalChecklist] = useState<{
    readonly base: PublishChecklistDto;
    readonly value: PublishChecklistDto;
  } | null>(null);

  const currentStatus =
    localStatus && localStatus.base === eventStatus ? localStatus.value : eventStatus;
  const currentChecklist =
    localChecklist && localChecklist.base === publishChecklist
      ? localChecklist.value
      : publishChecklist;
  const { isReadyToPublish, missingChecklistItems } = currentChecklist;
  const statusBadge = formatEventStatusBadge(currentStatus);

  const handleMissingChecklistItems = (items: readonly MissingChecklistItem[]) => {
    setLocalChecklist({
      base: publishChecklist,
      value: {
        isReadyToPublish: false,
        missingChecklistItems: [...items],
      },
    });
  };

  const handleStatusTransitioned = (transition: EventLifecycleTransitionResponse) => {
    setLocalStatus({
      base: eventStatus,
      value: transition.status,
    });
  };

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
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge tone={statusBadge.tone} label={`Estado: ${statusBadge.label}`} />
            <StatusBadge
              tone={isReadyToPublish ? "success" : "warning"}
              label={
                isReadyToPublish
                  ? currentStatus === "DRAFT"
                    ? "Borrador listo para publicar"
                    : "Requisitos completos"
                  : `${String(missingChecklistItems.length)} requisitos pendientes`
              }
            />
          </div>
        </div>
        <p className="m-0 max-w-3xl text-[14px] leading-[1.5] text-[var(--oak-text-primary)]">
          Verificación automática en servidor de los requisitos mínimos antes de abrir la prueba al
          catálogo público.
        </p>
      </div>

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

      <ProEventLifecycleActions
        eventId={eventId}
        eventSlug={eventSlug}
        eventStatus={currentStatus}
        canManageLifecycle={canManageLifecycle}
        isReadyToPublish={isReadyToPublish}
        totalReservedCount={totalReservedCount}
        onMissingChecklistItems={handleMissingChecklistItems}
        onStatusTransitioned={handleStatusTransitioned}
      />
    </section>
  );
}
