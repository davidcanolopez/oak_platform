"use client";

import { useState } from "react";
import { InlineAlert, OakLink, StatusBadge, SubNavTabs } from "@/components/ui";
import { CommunicationsComposer } from "./CommunicationsComposer";
import { CommunicationsHistorySection } from "./CommunicationsHistorySection";
import {
  buildCommunicationsHref,
  buildProEventTabHref,
  canSendCommunications,
  COMMUNICATIONS_DRAFT_BLOCKED_NOTICE_ES,
  COMMUNICATIONS_PROVIDER_LABEL,
  COMMUNICATIONS_VIEWER_READONLY_NOTICE_ES,
  formatBriefingEventStatusLabel,
  formatBriefingTimestampMadrid,
  formatCommunicationsRoleLabel,
  type BriefingBatchClient,
  type BriefingEventSummaryClient,
  type BriefingHistoryClient,
  type BriefingParticipantOptionClient,
  type CommunicationsOrgRole,
} from "./communications-format";

export interface ProCommunicationsWorkspaceProps {
  readonly event: BriefingEventSummaryClient;
  readonly orgRole: CommunicationsOrgRole;
  readonly initialHistory: BriefingHistoryClient;
  readonly participants: readonly BriefingParticipantOptionClient[];
  readonly hasMoreParticipants: boolean;
  readonly anonymizedExcludedCount: number;
  readonly emailServiceConfigured: boolean;
  readonly hadInvalidPage?: boolean;
}

/**
 * Organizer communications workspace coordinating RBAC read-only / DRAFT guard / two-phase composer
 * and aggregated batch history with zero role="alert" (CONFLICTO-2).
 */
export function ProCommunicationsWorkspace({
  event,
  orgRole,
  initialHistory,
  participants,
  hasMoreParticipants,
  anonymizedExcludedCount,
  emailServiceConfigured,
  hadInvalidPage = false,
}: ProCommunicationsWorkspaceProps) {
  const [historyState, setHistoryState] = useState<{
    readonly source: BriefingHistoryClient;
    readonly items: readonly BriefingBatchClient[];
    readonly totalItems: number;
  }>(() => ({
    source: initialHistory,
    items: initialHistory.items,
    totalItems: initialHistory.totalItems,
  }));

  const items = historyState.source === initialHistory ? historyState.items : initialHistory.items;
  const totalItems =
    historyState.source === initialHistory ? historyState.totalItems : initialHistory.totalItems;

  const canSend = canSendCommunications(orgRole);
  const isDraft = event.status === "DRAFT";
  const canMutate = canSend && !isDraft;
  const eventStatusBadge = formatBriefingEventStatusLabel(event.status);

  const tabs = [
    { label: "Edición", href: buildProEventTabHref(event.id, "edicion"), current: false },
    { label: "Modalidades", href: buildProEventTabHref(event.id, "modalidades"), current: false },
    { label: "Publicación", href: buildProEventTabHref(event.id, "publicacion"), current: false },
    {
      label: "Vista previa pública",
      href: buildProEventTabHref(event.id, "vista-previa"),
      current: false,
    },
    { label: "Comunicaciones", href: buildCommunicationsHref(event.id), current: true },
  ];

  const handleBatchCreated = (batch: BriefingBatchClient) => {
    setHistoryState((prev) => {
      const baseItems = prev.source === initialHistory ? prev.items : initialHistory.items;
      const baseTotal =
        prev.source === initialHistory ? prev.totalItems : initialHistory.totalItems;
      const exists = baseItems.some((entry) => entry.batchId === batch.batchId);
      if (exists) {
        return {
          source: initialHistory,
          items: baseItems.map((entry) => (entry.batchId === batch.batchId ? batch : entry)),
          totalItems: baseTotal,
        };
      }
      return {
        source: initialHistory,
        items: [batch, ...baseItems].slice(0, initialHistory.pageSize),
        totalItems: baseTotal + 1,
      };
    });
  };

  const handleBatchUpdated = (batch: BriefingBatchClient) => {
    setHistoryState((prev) => {
      const baseItems = prev.source === initialHistory ? prev.items : initialHistory.items;
      const baseTotal =
        prev.source === initialHistory ? prev.totalItems : initialHistory.totalItems;
      return {
        source: initialHistory,
        items: baseItems.map((entry) => (entry.batchId === batch.batchId ? batch : entry)),
        totalItems: baseTotal,
      };
    });
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge tone={eventStatusBadge.tone} label={eventStatusBadge.label} />
          <StatusBadge
            tone="info"
            label={event.discipline === "trail" ? "Trail" : "Running"}
            icon="meta-route"
          />
          <StatusBadge
            tone={canSend ? "success" : "disabled"}
            label={`Rol: ${formatCommunicationsRoleLabel(orgRole)}`}
          />
          <StatusBadge tone="info" label={COMMUNICATIONS_PROVIDER_LABEL} icon="pro-comms" />
        </div>
        <h1 className="oak-font-display m-0 text-[clamp(28px,4vw,44px)] leading-[1.08] font-bold tracking-[-0.025em] text-[var(--oak-text-brand)]">
          Comunicaciones de {event.title}
        </h1>
        <p className="m-0 text-[15px] leading-[1.5] text-[var(--oak-text-primary)]">
          {event.municipality} · {event.locationName} ·{" "}
          {formatBriefingTimestampMadrid(event.startsAtUtc)}
        </p>
      </div>

      <SubNavTabs ariaLabel="Vistas de gestión del evento" tabs={tabs} />

      {hadInvalidPage ? (
        <InlineAlert
          tone="warning"
          title="Página no reconocida"
          description="Se ha mostrado la primera página del historial de lotes enviados."
          liveMode="polite"
        />
      ) : null}

      {!canSend ? (
        <InlineAlert
          tone="info"
          title="Acceso de solo lectura"
          description={COMMUNICATIONS_VIEWER_READONLY_NOTICE_ES}
          liveMode="off"
        />
      ) : isDraft ? (
        <InlineAlert
          tone="warning"
          title="Evento en borrador: comunicaciones bloqueadas"
          description={COMMUNICATIONS_DRAFT_BLOCKED_NOTICE_ES}
          liveMode="off"
          action={
            <OakLink
              href={buildProEventTabHref(event.id, "publicacion")}
              variant="nav"
              surface="light"
              icon="action-chevron-right"
            >
              Ir a Publicación
            </OakLink>
          }
        />
      ) : (
        <CommunicationsComposer
          eventId={event.id}
          modalities={event.modalities}
          participants={participants}
          hasMoreParticipants={hasMoreParticipants}
          anonymizedExcludedCount={anonymizedExcludedCount}
          emailServiceConfigured={emailServiceConfigured}
          onBatchCreated={handleBatchCreated}
        />
      )}

      <CommunicationsHistorySection
        eventId={event.id}
        items={items}
        pagina={initialHistory.pagina}
        pageSize={initialHistory.pageSize}
        totalItems={totalItems}
        canRetry={canMutate}
        onBatchUpdated={handleBatchUpdated}
      />
    </div>
  );
}
