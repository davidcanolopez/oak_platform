"use client";

import { useRouter } from "next/navigation";
import { OakIcon } from "@/components/icons/OakIcons";
import {
  Button,
  formatEurCents,
  InlineAlert,
  OakLink,
  SelectField,
  StatusBadge,
} from "@/components/ui";
import {
  buildProEventsListHref,
  buildProEventsNewHref,
  formatOrgRoleLabel,
  hasOrgWriteRole,
  type ProOrgSummaryClient,
} from "./pro-events-format";
import {
  buildProDashboardHref,
  formatIntegerEs,
  PRO_VIEWER_DASHBOARD_READONLY_NOTICE_ES,
  type ProWorkspaceSummaryClient,
} from "./pro-ops-format";

export interface ProOpsErrorPanelProps {
  readonly title: string;
  readonly description: string;
  readonly onRetry?: () => void;
  readonly retryHref?: string;
  readonly retryLabel?: string;
  readonly secondaryHref: string;
  readonly secondaryLabel: string;
}

/**
 * Accessible CONFLICTO-2 error panel (aria-live="polite", zero role="alert") used in /pro SSR error views and error.tsx boundaries.
 */
export function ProOpsErrorPanel({
  title,
  description,
  onRetry,
  retryHref,
  retryLabel = "Reintentar",
  secondaryHref,
  secondaryLabel,
}: ProOpsErrorPanelProps) {
  return (
    <section
      aria-live="polite"
      className="flex flex-col gap-4 rounded-[var(--oak-radius-lg)] border-2 border-[var(--oak-status-danger-border-on-light)] bg-[var(--oak-surface-raised)] p-6 shadow-[var(--oak-elevation-sm)]"
    >
      <div className="flex flex-wrap items-center gap-2">
        <OakIcon name="status-danger" size={24} className="text-[var(--oak-text-brand)]" />
        <StatusBadge tone="danger" label="Error recuperable" />
      </div>

      <h1 className="oak-font-display m-0 text-[clamp(30px,4vw,40px)] leading-[1.1] font-bold text-[var(--oak-text-brand)]">
        {title}
      </h1>

      <p className="m-0 max-w-2xl text-[16px] leading-[1.5] text-[var(--oak-text-primary)]">
        {description}
      </p>

      <div className="flex flex-wrap items-center gap-2 pt-1">
        {onRetry ? (
          <Button variant="primary" leadingIcon="action-retry" onClick={onRetry}>
            {retryLabel}
          </Button>
        ) : retryHref ? (
          <OakLink
            href={retryHref}
            variant="nav"
            surface="light"
            icon="action-retry"
            className="border-2 border-[var(--oak-border-control-strong)] bg-[var(--oak-action-primary-bg)] font-semibold text-[var(--oak-action-primary-fg)]"
          >
            {retryLabel}
          </OakLink>
        ) : null}
        <OakLink href={secondaryHref} variant="return" surface="light">
          {secondaryLabel}
        </OakLink>
      </div>
    </section>
  );
}

export interface ProDashboardSummaryProps {
  readonly organizations: readonly ProOrgSummaryClient[];
  readonly activeOrganization: ProOrgSummaryClient;
  readonly summary: ProWorkspaceSummaryClient;
  readonly hadInvalidParams?: boolean;
}

/**
 * Organizer workspace summary (/pro) showing server-computed KPIs, multi-org switcher and test-mode EUR notice.
 */
export function ProDashboardSummary({
  organizations,
  activeOrganization,
  summary,
  hadInvalidParams = false,
}: ProDashboardSummaryProps) {
  const router = useRouter();
  const canWrite = hasOrgWriteRole(activeOrganization.orgRole);
  const eventsHref = buildProEventsListHref({
    orgId: activeOrganization.organizationId,
    pagina: 1,
  });
  const newDraftHref = buildProEventsNewHref(activeOrganization.organizationId);
  const participantsEntryHref = buildProEventsListHref({
    orgId: activeOrganization.organizationId,
    pagina: 1,
    siguiente: "participantes",
  });
  const analyticsEntryHref = buildProEventsListHref({
    orgId: activeOrganization.organizationId,
    pagina: 1,
    siguiente: "analitica",
  });
  const commsEntryHref = buildProEventsListHref({
    orgId: activeOrganization.organizationId,
    pagina: 1,
    siguiente: "comunicaciones",
  });

  return (
    <div className="flex min-w-0 flex-col gap-6">
      <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div className="flex min-w-0 flex-col gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge tone="info" label={summary.displayName} icon="pro-workspace" />
            <StatusBadge
              tone={canWrite ? "success" : "disabled"}
              label={`Rol: ${formatOrgRoleLabel(activeOrganization.orgRole)}`}
            />
          </div>
          <h1 className="oak-font-display m-0 text-[clamp(28px,4vw,44px)] leading-[1.08] font-bold tracking-[-0.025em] text-[var(--oak-text-brand)]">
            Resumen de organización
          </h1>
          <p className="m-0 max-w-3xl text-[16px] leading-[1.55] text-[var(--oak-text-primary)]">
            Estado operativo de {summary.displayName}. Los importes mostrados están expresados en{" "}
            {summary.currency} y calculados directamente en servidor.
          </p>
        </div>

        {canWrite ? (
          <OakLink
            href={newDraftHref}
            variant="nav"
            surface="light"
            className="w-fit shrink-0 border-2 border-[var(--oak-border-control-strong)] bg-[var(--oak-action-primary-bg)] px-5 font-semibold text-[var(--oak-action-primary-fg)] hover:opacity-95"
          >
            Crear nuevo borrador
          </OakLink>
        ) : null}
      </div>

      {!canWrite ? (
        <InlineAlert
          tone="info"
          title="Acceso de solo lectura"
          description={PRO_VIEWER_DASHBOARD_READONLY_NOTICE_ES}
          liveMode="off"
        />
      ) : null}

      {hadInvalidParams ? (
        <InlineAlert
          tone="warning"
          title="Organización ajustada automáticamente"
          description="El parámetro de organización en la dirección no era válido y se ha mostrado tu primera organización activa."
          liveMode="polite"
        />
      ) : null}

      {organizations.length > 1 ? (
        <section
          aria-label="Selección de organización"
          className="rounded-[var(--oak-radius-lg)] border-2 border-[var(--oak-border-control-default)] bg-[var(--oak-surface-raised)] p-4 sm:p-5"
        >
          <div className="max-w-md">
            <SelectField
              id="pro-dashboard-org-selector"
              name="org"
              label="Organización activa"
              value={activeOrganization.organizationId}
              options={organizations.map((org) => ({
                value: org.organizationId,
                label: `${org.displayName} (${formatOrgRoleLabel(org.orgRole)})`,
              }))}
              hint="Cambia de organización para consultar sus indicadores aislados."
              onChange={(event) => {
                router.push(buildProDashboardHref(event.target.value));
              }}
            />
          </div>
        </section>
      ) : null}

      <InlineAlert
        tone="info"
        title="Aviso de importes en modo de prueba"
        description={summary.testModeNoticeEs}
        liveMode="off"
      />

      <section aria-label="Indicadores de la organización">
        <dl className="m-0 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <div className="min-w-0 rounded-[var(--oak-radius-md)] border-2 border-[var(--oak-border-control-default)] bg-[var(--oak-surface-raised)] p-4">
            <dt className="text-[12px] font-semibold tracking-[0.06em] text-[var(--oak-text-brand)] uppercase">
              Eventos totales
            </dt>
            <dd className="oak-font-display m-0 mt-1 text-[28px] leading-[1.1] font-bold text-[var(--oak-text-brand)]">
              {formatIntegerEs(summary.totalEventsCount)}
            </dd>
          </div>

          <div className="min-w-0 rounded-[var(--oak-radius-md)] border-2 border-[var(--oak-border-control-default)] bg-[var(--oak-surface-raised)] p-4">
            <dt className="text-[12px] font-semibold tracking-[0.06em] text-[var(--oak-text-brand)] uppercase">
              Eventos publicados
            </dt>
            <dd className="oak-font-display m-0 mt-1 text-[28px] leading-[1.1] font-bold text-[var(--oak-text-brand)]">
              {formatIntegerEs(summary.publishedEventsCount)}
            </dd>
          </div>

          <div className="min-w-0 rounded-[var(--oak-radius-md)] border-2 border-[var(--oak-border-control-default)] bg-[var(--oak-surface-raised)] p-4">
            <dt className="text-[12px] font-semibold tracking-[0.06em] text-[var(--oak-text-brand)] uppercase">
              Borradores
            </dt>
            <dd className="oak-font-display m-0 mt-1 text-[28px] leading-[1.1] font-bold text-[var(--oak-text-brand)]">
              {formatIntegerEs(summary.draftEventsCount)}
            </dd>
          </div>

          <div className="min-w-0 rounded-[var(--oak-radius-md)] border-2 border-[var(--oak-border-control-default)] bg-[var(--oak-surface-raised)] p-4">
            <dt className="text-[12px] font-semibold tracking-[0.06em] text-[var(--oak-text-brand)] uppercase">
              Inscripciones confirmadas
            </dt>
            <dd className="oak-font-display m-0 mt-1 text-[28px] leading-[1.1] font-bold text-[var(--oak-text-brand)]">
              {formatIntegerEs(summary.confirmedRegistrationsCount)}
            </dd>
          </div>

          <div className="min-w-0 rounded-[var(--oak-radius-md)] border-2 border-[var(--oak-border-control-default)] bg-[var(--oak-surface-raised)] p-4">
            <dt className="text-[12px] font-semibold tracking-[0.06em] text-[var(--oak-text-brand)] uppercase">
              Ingresos brutos (modo prueba)
            </dt>
            <dd className="oak-font-display m-0 mt-1 text-[28px] leading-[1.1] font-bold text-[var(--oak-text-brand)]">
              {formatEurCents(summary.grossTestRevenueCents)}
            </dd>
          </div>

          <div className="min-w-0 rounded-[var(--oak-radius-md)] border-2 border-[var(--oak-border-control-default)] bg-[var(--oak-surface-raised)] p-4">
            <dt className="text-[12px] font-semibold tracking-[0.06em] text-[var(--oak-text-brand)] uppercase">
              Reembolsos (modo prueba)
            </dt>
            <dd className="oak-font-display m-0 mt-1 text-[28px] leading-[1.1] font-bold text-[var(--oak-text-brand)]">
              {formatEurCents(summary.refundedTestRevenueCents)}
            </dd>
          </div>
        </dl>
      </section>

      <section
        aria-label="Accesos rápidos de organización"
        className="flex flex-col gap-4 rounded-[var(--oak-radius-lg)] border-2 border-[var(--oak-border-control-default)] bg-[var(--oak-surface-raised)] p-4 sm:p-5"
      >
        <h2 className="oak-font-display m-0 text-[20px] leading-[1.25] font-semibold text-[var(--oak-text-brand)]">
          Siguiente paso
        </h2>
        <div className="flex flex-wrap gap-2">
          <OakLink
            href={eventsHref}
            variant="nav"
            surface="light"
            icon="pro-events"
            className="border-2 border-[var(--oak-border-control-strong)] bg-[var(--oak-surface-canvas)]"
          >
            Ver eventos
          </OakLink>
          <OakLink
            href={participantsEntryHref}
            variant="return"
            surface="light"
            icon="pro-participants"
          >
            Gestionar participantes
          </OakLink>
          <OakLink href={analyticsEntryHref} variant="return" surface="light" icon="pro-analytics">
            Consultar analítica
          </OakLink>
          <OakLink href={commsEntryHref} variant="return" surface="light" icon="pro-comms">
            Abrir comunicaciones
          </OakLink>
        </div>
      </section>
    </div>
  );
}
