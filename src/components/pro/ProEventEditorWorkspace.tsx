import { InlineAlert, OakLink, StatusBadge, SubNavTabs } from "@/components/ui";
import { ProEventChecklistSection } from "./ProEventChecklistSection";
import { ProEventEditForm } from "./ProEventEditForm";
import { ProEventModalitiesReadonly } from "./ProEventModalitiesReadonly";
import {
  buildProEventDetailHref,
  buildProEventSectionHref,
  formatDisciplineLabel,
  formatEventStatusBadge,
  formatMadridMunicipalityLabel,
  formatOrgRoleLabel,
  type ProEventEditorDataClient,
  type ProEventView,
  type ProOrgRole,
} from "./pro-events-format";

export interface ProEventEditorWorkspaceProps {
  readonly event: ProEventEditorDataClient;
  readonly activeView: Exclude<ProEventView, "vista-previa">;
  readonly orgRole: ProOrgRole;
  readonly hadInvalidView?: boolean;
}

/**
 * Organizer event editor shell for edicion, modalidades (read-only P5-003) and publicacion (ciclo de vida y checklist P5-006).
 */
export function ProEventEditorWorkspace({
  event,
  activeView,
  orgRole,
  hadInvalidView = false,
}: ProEventEditorWorkspaceProps) {
  const canEdit = orgRole === "ORG_OWNER" || orgRole === "ORG_MANAGER";
  const statusBadge = formatEventStatusBadge(event.status);
  const totalReservedCount = event.modalities.reduce((sum, mod) => sum + mod.reservedCount, 0);

  const tabs = [
    {
      label: "Edición",
      href: buildProEventDetailHref(event.id, "edicion"),
      current: activeView === "edicion",
    },
    {
      label: "Modalidades",
      href: buildProEventDetailHref(event.id, "modalidades"),
      current: activeView === "modalidades",
    },
    {
      label: "Publicación",
      href: buildProEventDetailHref(event.id, "publicacion"),
      current: activeView === "publicacion",
    },
    {
      label: "Vista previa pública",
      href: buildProEventDetailHref(event.id, "vista-previa"),
      current: false,
    },
  ];

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge tone={statusBadge.tone} label={statusBadge.label} />
          <StatusBadge
            tone="info"
            label={formatDisciplineLabel(event.discipline)}
            icon="meta-route"
          />
          <StatusBadge
            tone={canEdit ? "success" : "disabled"}
            label={`Rol: ${formatOrgRoleLabel(orgRole)}`}
          />
        </div>
        <h1 className="oak-font-display m-0 text-[clamp(28px,4vw,44px)] leading-[1.08] font-bold tracking-[-0.025em] text-[var(--oak-text-brand)]">
          {event.title}
        </h1>
        <p className="m-0 text-[15px] leading-[1.5] text-[var(--oak-text-primary)]">
          {formatMadridMunicipalityLabel(event.municipality)} · {event.locationName}
        </p>
      </div>

      <SubNavTabs ariaLabel="Vistas de gestión del evento" tabs={tabs} />

      <nav aria-label="Accesos rápidos de operativa del evento" className="flex flex-wrap gap-2">
        <OakLink
          href={buildProEventSectionHref(event.id, "participantes")}
          variant="return"
          surface="light"
          icon="pro-participants"
        >
          Participantes
        </OakLink>
        <OakLink
          href={buildProEventSectionHref(event.id, "analitica")}
          variant="return"
          surface="light"
          icon="pro-analytics"
        >
          Analítica
        </OakLink>
        <OakLink
          href={buildProEventSectionHref(event.id, "comunicaciones")}
          variant="return"
          surface="light"
          icon="pro-comms"
        >
          Comunicaciones
        </OakLink>
      </nav>

      {hadInvalidView ? (
        <InlineAlert
          tone="warning"
          title="Vista no reconocida"
          description="Se ha mostrado la sección Edición del evento."
          liveMode="polite"
        />
      ) : null}

      {activeView === "edicion" ? (
        <ProEventEditForm event={event} canEdit={canEdit} />
      ) : activeView === "modalidades" ? (
        <ProEventModalitiesReadonly modalities={event.modalities} />
      ) : (
        <ProEventChecklistSection
          eventId={event.id}
          eventSlug={event.slug}
          eventStatus={event.status}
          canManageLifecycle={canEdit}
          totalReservedCount={totalReservedCount}
          publishChecklist={event.publishChecklist}
        />
      )}
    </div>
  );
}
