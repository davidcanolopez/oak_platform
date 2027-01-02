"use client";

import { useRouter } from "next/navigation";
import {
  AnalyticsDataTable,
  formatEurCents,
  InlineAlert,
  OakLink,
  ProgressBar,
  SelectField,
  StateShell,
  StatusBadge,
} from "@/components/ui";
import {
  buildProEventDetailHref,
  buildProEventSectionHref,
  formatEventStatusBadge,
  type ProEventStatus,
} from "./pro-events-format";
import {
  buildProAnalyticsHref,
  disambiguateAnalyticsRowLabels,
  formatIntegerEs,
  PRO_ANALYTICS_TRUNCATED_MODALITIES_NOTICE_ES,
  type ProAnalyticsBreakdownRowClient,
  type ProEventAnalyticsClient,
  type ProEventModalityOptionClient,
} from "./pro-ops-format";

export interface ProAnalyticsWorkspaceProps {
  readonly eventId: string;
  readonly eventTitle: string;
  readonly eventStatus: ProEventStatus;
  readonly modalities: readonly ProEventModalityOptionClient[];
  readonly activeModalityId: string | null;
  readonly activeModalityName: string | null;
  readonly analytics: ProEventAnalyticsClient | null;
  readonly breakdownRows: readonly ProAnalyticsBreakdownRowClient[];
  readonly noCapacity: boolean;
  readonly hasTruncatedModalities: boolean;
  readonly hadInvalidParams?: boolean;
}

/**
 * Organizer event analytics view (/pro/eventos/[eventId]/analitica) displaying server-computed KPIs,
 * literal testModeNoticeEs, SPEC-06 semantic AnalyticsDataTable and 422 no-capacity actionable empty state.
 */
export function ProAnalyticsWorkspace({
  eventId,
  eventTitle,
  eventStatus,
  modalities,
  activeModalityId,
  activeModalityName,
  analytics,
  breakdownRows,
  noCapacity,
  hasTruncatedModalities,
  hadInvalidParams = false,
}: ProAnalyticsWorkspaceProps) {
  const router = useRouter();
  const eventBadge = formatEventStatusBadge(eventStatus);
  const safeRows = disambiguateAnalyticsRowLabels(breakdownRows);
  const scopeLabel = activeModalityName ?? "Todas las modalidades";

  return (
    <div className="flex min-w-0 flex-col gap-6">
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge tone={eventBadge.tone} label={eventBadge.label} />
          <StatusBadge tone="info" label={scopeLabel} icon="pro-analytics" />
        </div>
        <h1 className="oak-font-display m-0 text-[clamp(28px,4vw,44px)] leading-[1.08] font-bold tracking-[-0.025em] text-[var(--oak-text-brand)]">
          Analítica del evento
        </h1>
        <p className="m-0 max-w-3xl text-[16px] leading-[1.55] text-[var(--oak-text-primary)]">
          {eventTitle} · Indicadores agregados calculados directamente en servidor en EUR.
        </p>
      </div>

      <nav aria-label="Navegación operativa del evento" className="flex flex-wrap gap-2">
        <OakLink
          href={buildProEventDetailHref(eventId, "edicion")}
          variant="return"
          surface="light"
        >
          Volver al evento
        </OakLink>
        <OakLink
          href={buildProEventSectionHref(eventId, "participantes")}
          variant="return"
          surface="light"
          icon="pro-participants"
        >
          Ver participantes
        </OakLink>
        <OakLink
          href={buildProEventSectionHref(eventId, "comunicaciones")}
          variant="return"
          surface="light"
          icon="pro-comms"
        >
          Comunicaciones
        </OakLink>
      </nav>

      {hadInvalidParams ? (
        <InlineAlert
          tone="warning"
          title="Filtro de modalidad ajustado"
          description="El identificador de modalidad de la dirección no era válido y se ha mostrado la analítica total del evento."
          liveMode="polite"
        />
      ) : null}

      {modalities.length > 0 ? (
        <section
          aria-label="Filtro de modalidad para analítica"
          className="rounded-[var(--oak-radius-lg)] border-2 border-[var(--oak-border-control-default)] bg-[var(--oak-surface-raised)] p-4 sm:p-5"
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <div className="w-full max-w-md">
              <SelectField
                id="pro-analytics-modality-filter"
                name="modalidadId"
                label="Filtrar por modalidad"
                value={activeModalityId ?? ""}
                placeholderOption="Todas las modalidades"
                options={modalities.map((mod) => ({ value: mod.id, label: mod.name }))}
                onChange={(event) => {
                  const nextModality = event.target.value.trim();
                  router.push(
                    buildProAnalyticsHref(eventId, nextModality.length > 0 ? nextModality : null),
                  );
                }}
              />
            </div>
            {activeModalityId ? (
              <OakLink href={buildProAnalyticsHref(eventId)} variant="return" surface="light">
                Ver todas las modalidades
              </OakLink>
            ) : null}
          </div>
        </section>
      ) : null}

      {noCapacity || analytics === null ? (
        <StateShell
          kind="empty"
          asPageShell={false}
          title="Sin plazas configuradas para analizar"
          description="Este evento o la modalidad seleccionada no dispone todavía de plazas configuradas. Revisa la pestaña de modalidades para añadir cupo y consultar la ocupación e ingresos en modo prueba."
          primaryHref={buildProEventDetailHref(eventId, "modalidades")}
          primaryLabel="Revisar modalidades"
          secondaryHref={buildProEventDetailHref(eventId, "edicion")}
          secondaryLabel="Volver al evento"
        />
      ) : (
        <>
          <InlineAlert
            tone="info"
            title="Aviso de importes en modo de prueba"
            description={analytics.testModeNoticeEs}
            liveMode="off"
          />

          {hasTruncatedModalities ? (
            <InlineAlert
              tone="info"
              title="Desglose parcial de modalidades"
              description={PRO_ANALYTICS_TRUNCATED_MODALITIES_NOTICE_ES}
              liveMode="off"
            />
          ) : null}

          <section
            aria-label="Ocupación de plazas"
            className="rounded-[var(--oak-radius-lg)] border-2 border-[var(--oak-border-control-default)] bg-[var(--oak-surface-raised)] p-4 sm:p-5"
          >
            <ProgressBar
              label={`Ocupación (${formatIntegerEs(analytics.reservedCount)} de ${formatIntegerEs(analytics.capacityLimit)} plazas reservadas)`}
              value={analytics.occupancyPercentage}
              max={100}
            />
          </section>

          <section aria-label="Indicadores del evento">
            <dl className="m-0 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="min-w-0 rounded-[var(--oak-radius-md)] border-2 border-[var(--oak-border-control-default)] bg-[var(--oak-surface-raised)] p-4">
                <dt className="text-[12px] font-semibold tracking-[0.06em] text-[var(--oak-text-brand)] uppercase">
                  Confirmadas
                </dt>
                <dd className="oak-font-display m-0 mt-1 text-[28px] leading-[1.1] font-bold text-[var(--oak-text-brand)]">
                  {formatIntegerEs(analytics.confirmedCount)}
                </dd>
              </div>

              <div className="min-w-0 rounded-[var(--oak-radius-md)] border-2 border-[var(--oak-border-control-default)] bg-[var(--oak-surface-raised)] p-4">
                <dt className="text-[12px] font-semibold tracking-[0.06em] text-[var(--oak-text-brand)] uppercase">
                  Pendientes de pago
                </dt>
                <dd className="oak-font-display m-0 mt-1 text-[28px] leading-[1.1] font-bold text-[var(--oak-text-brand)]">
                  {formatIntegerEs(analytics.pendingPaymentCount)}
                </dd>
              </div>

              <div className="min-w-0 rounded-[var(--oak-radius-md)] border-2 border-[var(--oak-border-control-default)] bg-[var(--oak-surface-raised)] p-4">
                <dt className="text-[12px] font-semibold tracking-[0.06em] text-[var(--oak-text-brand)] uppercase">
                  Canceladas
                </dt>
                <dd className="oak-font-display m-0 mt-1 text-[28px] leading-[1.1] font-bold text-[var(--oak-text-brand)]">
                  {formatIntegerEs(analytics.cancelledCount)}
                </dd>
              </div>

              <div className="min-w-0 rounded-[var(--oak-radius-md)] border-2 border-[var(--oak-border-control-default)] bg-[var(--oak-surface-raised)] p-4">
                <dt className="text-[12px] font-semibold tracking-[0.06em] text-[var(--oak-text-brand)] uppercase">
                  Reembolsadas
                </dt>
                <dd className="oak-font-display m-0 mt-1 text-[28px] leading-[1.1] font-bold text-[var(--oak-text-brand)]">
                  {formatIntegerEs(analytics.refundedCount)}
                </dd>
              </div>

              <div className="min-w-0 rounded-[var(--oak-radius-md)] border-2 border-[var(--oak-border-control-default)] bg-[var(--oak-surface-raised)] p-4">
                <dt className="text-[12px] font-semibold tracking-[0.06em] text-[var(--oak-text-brand)] uppercase">
                  Cupo total
                </dt>
                <dd className="oak-font-display m-0 mt-1 text-[28px] leading-[1.1] font-bold text-[var(--oak-text-brand)]">
                  {formatIntegerEs(analytics.capacityLimit)}
                </dd>
              </div>

              <div className="min-w-0 rounded-[var(--oak-radius-md)] border-2 border-[var(--oak-border-control-default)] bg-[var(--oak-surface-raised)] p-4">
                <dt className="text-[12px] font-semibold tracking-[0.06em] text-[var(--oak-text-brand)] uppercase">
                  Plazas reservadas
                </dt>
                <dd className="oak-font-display m-0 mt-1 text-[28px] leading-[1.1] font-bold text-[var(--oak-text-brand)]">
                  {formatIntegerEs(analytics.reservedCount)}
                </dd>
              </div>

              <div className="min-w-0 rounded-[var(--oak-radius-md)] border-2 border-[var(--oak-border-control-default)] bg-[var(--oak-surface-raised)] p-4">
                <dt className="text-[12px] font-semibold tracking-[0.06em] text-[var(--oak-text-brand)] uppercase">
                  Ingresos brutos (modo prueba)
                </dt>
                <dd className="oak-font-display m-0 mt-1 text-[28px] leading-[1.1] font-bold text-[var(--oak-text-brand)]">
                  {formatEurCents(analytics.grossTestRevenueCents)}
                </dd>
              </div>

              <div className="min-w-0 rounded-[var(--oak-radius-md)] border-2 border-[var(--oak-border-control-default)] bg-[var(--oak-surface-raised)] p-4">
                <dt className="text-[12px] font-semibold tracking-[0.06em] text-[var(--oak-text-brand)] uppercase">
                  Reembolsos (modo prueba)
                </dt>
                <dd className="oak-font-display m-0 mt-1 text-[28px] leading-[1.1] font-bold text-[var(--oak-text-brand)]">
                  {formatEurCents(analytics.refundedTestRevenueCents)}
                </dd>
              </div>
            </dl>
          </section>

          <section aria-label="Desglose por modalidad" className="min-w-0">
            <div className="hidden md:block">
              <AnalyticsDataTable
                caption={
                  activeModalityName
                    ? `Desglose de ocupación e ingresos en modo prueba para ${activeModalityName}`
                    : `Desglose de ocupación e ingresos en modo prueba por modalidad de ${eventTitle}`
                }
                rows={safeRows}
              />
            </div>
            <ul
              aria-label={`Desglose por modalidad de ${eventTitle}`}
              className="m-0 flex list-none flex-col gap-3 p-0 md:hidden"
            >
              {safeRows.map((row) => (
                <li
                  key={row.modalityId}
                  className="flex flex-col gap-2 rounded-[var(--oak-radius-lg)] border-2 border-[var(--oak-border-control-default)] bg-[var(--oak-surface-raised)] p-4"
                >
                  <h2 className="oak-font-display m-0 text-[18px] leading-[1.25] font-semibold text-[var(--oak-text-brand)]">
                    {row.label}
                  </h2>
                  <dl className="m-0 flex flex-col gap-1.5 text-[14px]">
                    <div className="flex justify-between gap-2">
                      <dt className="text-[var(--oak-text-secondary)]">Confirmados</dt>
                      <dd className="m-0 font-semibold text-[var(--oak-text-primary)]">
                        {formatIntegerEs(row.confirmedCount)}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-[var(--oak-text-secondary)]">Cupo</dt>
                      <dd className="m-0 text-[var(--oak-text-primary)]">
                        {formatIntegerEs(row.capacityLimit)}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-[var(--oak-text-secondary)]">Ocupación</dt>
                      <dd className="m-0 font-semibold text-[var(--oak-text-brand)]">
                        {String(row.occupancyPercent)} %
                      </dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-[var(--oak-text-secondary)]">Ingresos (EUR)</dt>
                      <dd className="m-0 font-semibold text-[var(--oak-text-primary)]">
                        {formatEurCents(row.revenueCents)}
                      </dd>
                    </div>
                  </dl>
                </li>
              ))}
            </ul>
          </section>
        </>
      )}
    </div>
  );
}
