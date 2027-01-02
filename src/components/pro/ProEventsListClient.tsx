"use client";

import { useRouter } from "next/navigation";
import { OakIcon } from "@/components/icons/OakIcons";
import { InlineAlert, OakLink, SelectField, StateShell, StatusBadge } from "@/components/ui";
import {
  buildProEventDetailHref,
  buildProEventSectionHref,
  buildProEventsListHref,
  buildProEventsNewHref,
  formatDisciplineLabel,
  formatEventDateMadrid,
  formatEventStatusBadge,
  formatMadridMunicipalityLabel,
  formatOrgRoleLabel,
  formatProEventsSiguienteLabel,
  hasOrgWriteRole,
  PRO_STATUS_FILTER_OPTIONS,
  PRO_VIEWER_READONLY_NOTICE_ES,
  type ProEventListItemClient,
  type ProEventsSiguienteSection,
  type ProEventStatus,
  type ProOrgSummaryClient,
} from "./pro-events-format";

export interface ProEventsListClientProps {
  readonly organizations: readonly ProOrgSummaryClient[];
  readonly activeOrganization: ProOrgSummaryClient;
  readonly items: readonly ProEventListItemClient[];
  readonly activeStatus: ProEventStatus | null;
  readonly pagina: number;
  readonly pageSize: number;
  readonly totalItems: number;
  readonly totalPages: number;
  readonly hadInvalidParams?: boolean;
  readonly siguiente?: ProEventsSiguienteSection | null;
}

/**
 * Interactive organizer event list with org switcher (>1 org), status filter, pagination,
 * summary metrics and responsive table/card layouts without horizontal scroll at 320px.
 */
export function ProEventsListClient({
  organizations,
  activeOrganization,
  items,
  activeStatus,
  pagina,
  totalItems,
  totalPages,
  hadInvalidParams = false,
  siguiente = null,
}: ProEventsListClientProps) {
  const router = useRouter();
  const canCreate = hasOrgWriteRole(activeOrganization.orgRole);
  const newDraftHref = buildProEventsNewHref(activeOrganization.organizationId);
  const clearFilterHref = buildProEventsListHref({
    orgId: activeOrganization.organizationId,
    pagina: 1,
    siguiente,
  });
  const clearSiguienteHref = buildProEventsListHref({
    orgId: activeOrganization.organizationId,
    estado: activeStatus,
    pagina,
  });
  const siguienteLabel = siguiente ? formatProEventsSiguienteLabel(siguiente) : null;

  const pageCapacitySum = items.reduce((sum, ev) => sum + ev.totalCapacityLimit, 0);
  const pageReservedSum = items.reduce((sum, ev) => sum + ev.totalReservedCount, 0);
  const pageConfirmedSum = items.reduce((sum, ev) => sum + ev.confirmedCount, 0);
  const effectiveTotalPages = Math.max(totalPages, 1);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge tone="info" label={activeOrganization.displayName} icon="pro-workspace" />
            <StatusBadge
              tone={canCreate ? "success" : "disabled"}
              label={`Rol: ${formatOrgRoleLabel(activeOrganization.orgRole)}`}
            />
          </div>
          <h1 className="oak-font-display m-0 text-[clamp(28px,4vw,44px)] leading-[1.08] font-bold tracking-[-0.025em] text-[var(--oak-text-brand)]">
            Eventos de la organización
          </h1>
          <p className="m-0 max-w-3xl text-[16px] leading-[1.55] text-[var(--oak-text-primary)]">
            Consulta borradores, pruebas publicadas y plazas reservadas. Todas las fechas se
            muestran en horario Europe/Madrid.
          </p>
        </div>

        {canCreate ? (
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

      {!canCreate ? (
        <InlineAlert
          tone="info"
          title="Acceso de solo lectura"
          description={PRO_VIEWER_READONLY_NOTICE_ES}
          liveMode="off"
        />
      ) : null}

      {siguiente && siguienteLabel ? (
        <InlineAlert
          tone="info"
          title={`Selecciona un evento para abrir ${siguienteLabel}`}
          description={`Elige una prueba de la lista para ir directamente a su sección de ${siguienteLabel.toLowerCase()}.`}
          liveMode="off"
          action={
            <OakLink href={clearSiguienteHref} variant="return" surface="light">
              Quitar acceso directo
            </OakLink>
          }
        />
      ) : null}

      {hadInvalidParams ? (
        <InlineAlert
          tone="warning"
          title="Filtros ajustados automáticamente"
          description="Algunos parámetros de la dirección no eran válidos y se han restablecido para mostrar un listado seguro."
          liveMode="polite"
        />
      ) : null}

      <section
        aria-label="Filtros y selección de organización"
        className="flex flex-col gap-4 rounded-[var(--oak-radius-lg)] border-2 border-[var(--oak-border-control-default)] bg-[var(--oak-surface-raised)] p-4 sm:p-5"
      >
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {organizations.length > 1 ? (
            <SelectField
              id="pro-events-org-selector"
              name="org"
              label="Organización activa"
              value={activeOrganization.organizationId}
              options={organizations.map((org) => ({
                value: org.organizationId,
                label: `${org.displayName} (${formatOrgRoleLabel(org.orgRole)})`,
              }))}
              hint="Cambia de organización para consultar sus eventos aislados."
              onChange={(event) => {
                router.push(
                  buildProEventsListHref({
                    orgId: event.target.value,
                    pagina: 1,
                    siguiente,
                  }),
                );
              }}
            />
          ) : null}

          <SelectField
            id="pro-events-status-filter"
            name="estado"
            label="Filtrar por estado"
            value={activeStatus ?? ""}
            placeholderOption="Todos los estados"
            options={PRO_STATUS_FILTER_OPTIONS}
            onChange={(event) => {
              const nextStatus = event.target.value.trim();
              router.push(
                buildProEventsListHref({
                  orgId: activeOrganization.organizationId,
                  estado: nextStatus.length > 0 ? (nextStatus as ProEventStatus) : null,
                  pagina: 1,
                  siguiente,
                }),
              );
            }}
          />

          <div className="flex items-end">
            {activeStatus ? (
              <OakLink href={clearFilterHref} variant="return" surface="light">
                Limpiar filtro de estado
              </OakLink>
            ) : (
              <p className="m-0 py-3 text-[14px] leading-[1.45] font-medium text-[var(--oak-text-primary)]">
                Mostrando todos los estados disponibles.
              </p>
            )}
          </div>
        </div>
      </section>

      <section aria-label="Resumen de pruebas mostradas">
        <dl className="m-0 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <div className="rounded-[var(--oak-radius-md)] border-2 border-[var(--oak-border-control-default)] bg-[var(--oak-surface-raised)] p-4">
            <dt className="text-[12px] font-semibold tracking-[0.06em] text-[var(--oak-text-brand)] uppercase">
              Total pruebas
            </dt>
            <dd className="oak-font-display m-0 mt-1 text-[28px] leading-[1.1] font-bold text-[var(--oak-text-brand)]">
              {String(totalItems)}
            </dd>
          </div>
          <div className="rounded-[var(--oak-radius-md)] border-2 border-[var(--oak-border-control-default)] bg-[var(--oak-surface-raised)] p-4">
            <dt className="text-[12px] font-semibold tracking-[0.06em] text-[var(--oak-text-brand)] uppercase">
              Cupo en página
            </dt>
            <dd className="oak-font-display m-0 mt-1 text-[28px] leading-[1.1] font-bold text-[var(--oak-text-brand)]">
              {String(pageCapacitySum)}
            </dd>
          </div>
          <div className="rounded-[var(--oak-radius-md)] border-2 border-[var(--oak-border-control-default)] bg-[var(--oak-surface-raised)] p-4">
            <dt className="text-[12px] font-semibold tracking-[0.06em] text-[var(--oak-text-brand)] uppercase">
              Plazas reservadas
            </dt>
            <dd className="oak-font-display m-0 mt-1 text-[28px] leading-[1.1] font-bold text-[var(--oak-text-brand)]">
              {String(pageReservedSum)}
            </dd>
          </div>
          <div className="rounded-[var(--oak-radius-md)] border-2 border-[var(--oak-border-control-default)] bg-[var(--oak-surface-raised)] p-4">
            <dt className="text-[12px] font-semibold tracking-[0.06em] text-[var(--oak-text-brand)] uppercase">
              Confirmadas
            </dt>
            <dd className="oak-font-display m-0 mt-1 text-[28px] leading-[1.1] font-bold text-[var(--oak-text-brand)]">
              {String(pageConfirmedSum)}
            </dd>
          </div>
        </dl>
      </section>

      {items.length === 0 ? (
        activeStatus ? (
          <StateShell
            kind="filtered-empty"
            asPageShell={false}
            title="No hay eventos en este estado"
            description="No hemos encontrado pruebas de tu organización con el filtro seleccionado. Retira el filtro para ver todos los eventos."
            primaryHref={clearFilterHref}
            primaryLabel="Ver todos los eventos"
          />
        ) : (
          <StateShell
            kind="empty"
            asPageShell={false}
            title="Aún no hay eventos en esta organización"
            description={
              canCreate
                ? "Crea tu primer borrador para definir modalidades, tarifas en EUR y revisar la vista previa antes de publicar."
                : "Cuando el equipo propietario o gestor cree un borrador, aparecerá listado aquí en modo solo lectura."
            }
            primaryHref={canCreate ? newDraftHref : undefined}
            primaryLabel={canCreate ? "Crear primer borrador" : undefined}
            secondaryHref="/pro"
            secondaryLabel="Volver al resumen"
          />
        )
      ) : (
        <>
          <div className="hidden overflow-x-auto rounded-[var(--oak-radius-lg)] border-2 border-[var(--oak-border-control-default)] bg-[var(--oak-surface-raised)] lg:block">
            <table className="w-full border-collapse text-left text-[14px]">
              <caption className="sr-only">
                Listado de eventos de {activeOrganization.displayName}
              </caption>
              <thead>
                <tr className="border-b-2 border-[var(--oak-border-control-default)] bg-[var(--oak-surface-canvas)] text-[12px] font-semibold tracking-[0.06em] text-[var(--oak-text-brand)] uppercase">
                  <th scope="col" className="px-4 py-3">
                    Evento
                  </th>
                  <th scope="col" className="px-4 py-3">
                    Disciplina
                  </th>
                  <th scope="col" className="px-4 py-3">
                    Estado
                  </th>
                  <th scope="col" className="px-4 py-3">
                    Inicio (Europe/Madrid)
                  </th>
                  <th scope="col" className="px-4 py-3">
                    Plazas
                  </th>
                  <th scope="col" className="px-4 py-3 text-right">
                    Acciones
                  </th>
                </tr>
              </thead>
              <tbody>
                {items.map((ev) => {
                  const statusBadge = formatEventStatusBadge(ev.status);
                  const detailHref = siguiente
                    ? buildProEventSectionHref(ev.id, siguiente)
                    : buildProEventDetailHref(ev.id, "edicion");
                  const actionLabel = siguienteLabel
                    ? `Abrir ${siguienteLabel}`
                    : canCreate
                      ? "Gestionar evento"
                      : "Ver detalle";
                  return (
                    <tr
                      key={ev.id}
                      className="border-b border-[var(--oak-border-divider-decorative)] last:border-b-0"
                    >
                      <td className="px-4 py-3.5">
                        <div className="flex flex-col gap-0.5">
                          <span className="font-semibold text-[var(--oak-text-brand)]">
                            {ev.title}
                          </span>
                          <span className="text-[13px] text-[var(--oak-text-primary)]">
                            {formatMadridMunicipalityLabel(ev.municipality)}
                          </span>
                        </div>
                      </td>
                      <td className="px-4 py-3.5 font-medium text-[var(--oak-text-primary)]">
                        {formatDisciplineLabel(ev.discipline)}
                      </td>
                      <td className="px-4 py-3.5">
                        <StatusBadge tone={statusBadge.tone} label={statusBadge.label} />
                      </td>
                      <td className="px-4 py-3.5 text-[var(--oak-text-primary)]">
                        {formatEventDateMadrid(ev.startsAtUtc)}
                      </td>
                      <td className="px-4 py-3.5 text-[var(--oak-text-primary)]">
                        <span className="font-semibold">{String(ev.confirmedCount)}</span> conf. ·{" "}
                        {String(ev.totalReservedCount)} / {String(ev.totalCapacityLimit)}
                      </td>
                      <td className="px-4 py-3.5 text-right">
                        <OakLink href={detailHref} variant="nav" surface="light">
                          {actionLabel}
                        </OakLink>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <ul className="m-0 flex list-none flex-col gap-3 p-0 lg:hidden">
            {items.map((ev) => {
              const statusBadge = formatEventStatusBadge(ev.status);
              const detailHref = siguiente
                ? buildProEventSectionHref(ev.id, siguiente)
                : buildProEventDetailHref(ev.id, "edicion");
              const actionLabel = siguienteLabel
                ? `Abrir ${siguienteLabel}`
                : canCreate
                  ? "Gestionar evento"
                  : "Ver detalle";
              return (
                <li
                  key={ev.id}
                  className="flex flex-col gap-3 rounded-[var(--oak-radius-lg)] border-2 border-[var(--oak-border-control-default)] bg-[var(--oak-surface-raised)] p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <StatusBadge tone={statusBadge.tone} label={statusBadge.label} />
                    <span className="text-[12px] font-semibold tracking-[0.06em] text-[var(--oak-text-brand)] uppercase">
                      {formatDisciplineLabel(ev.discipline)}
                    </span>
                  </div>

                  <h2 className="oak-font-display m-0 text-[20px] leading-[1.25] font-semibold text-[var(--oak-text-brand)]">
                    {ev.title}
                  </h2>

                  <dl className="m-0 flex flex-col gap-2 text-[14px] text-[var(--oak-text-primary)]">
                    <div className="flex items-start gap-2">
                      <dt className="sr-only">Municipio</dt>
                      <OakIcon
                        name="meta-location"
                        size={16}
                        className="mt-0.5 text-[var(--oak-text-brand)]"
                      />
                      <dd className="m-0">{formatMadridMunicipalityLabel(ev.municipality)}</dd>
                    </div>
                    <div className="flex items-start gap-2">
                      <dt className="sr-only">Fecha de inicio</dt>
                      <OakIcon
                        name="meta-calendar"
                        size={16}
                        className="mt-0.5 text-[var(--oak-text-brand)]"
                      />
                      <dd className="m-0">{formatEventDateMadrid(ev.startsAtUtc)}</dd>
                    </div>
                    <div className="flex items-start gap-2">
                      <dt className="sr-only">Plazas</dt>
                      <OakIcon
                        name="pro-participants"
                        size={16}
                        className="mt-0.5 text-[var(--oak-text-brand)]"
                      />
                      <dd className="m-0">
                        <span className="font-semibold">{String(ev.confirmedCount)}</span>{" "}
                        confirmadas · {String(ev.totalReservedCount)} reservadas de{" "}
                        {String(ev.totalCapacityLimit)}
                      </dd>
                    </div>
                  </dl>

                  <OakLink
                    href={detailHref}
                    variant="nav"
                    surface="light"
                    className="w-full justify-center border-2 border-[var(--oak-border-control-strong)]"
                  >
                    {actionLabel}
                  </OakLink>
                </li>
              );
            })}
          </ul>

          {totalPages > 1 ? (
            <nav
              aria-label="Paginación de eventos"
              className="flex flex-wrap items-center justify-between gap-3 pt-2"
            >
              <p className="m-0 text-[14px] font-medium text-[var(--oak-text-primary)]">
                Página {String(pagina)} de {String(effectiveTotalPages)} ({String(totalItems)}{" "}
                eventos)
              </p>
              <div className="flex flex-wrap items-center gap-2">
                {pagina > 1 ? (
                  <OakLink
                    href={buildProEventsListHref({
                      orgId: activeOrganization.organizationId,
                      estado: activeStatus,
                      pagina: pagina - 1,
                      siguiente,
                    })}
                    variant="nav"
                    surface="light"
                    icon="action-chevron-left"
                    className="border-2 border-[var(--oak-border-control-default)] bg-[var(--oak-surface-raised)]"
                  >
                    Anterior
                  </OakLink>
                ) : null}
                {pagina < totalPages ? (
                  <OakLink
                    href={buildProEventsListHref({
                      orgId: activeOrganization.organizationId,
                      estado: activeStatus,
                      pagina: pagina + 1,
                      siguiente,
                    })}
                    variant="nav"
                    surface="light"
                    className="border-2 border-[var(--oak-border-control-default)] bg-[var(--oak-surface-raised)]"
                  >
                    Siguiente
                    <OakIcon name="action-chevron-right" size={16} />
                  </OakLink>
                ) : null}
              </div>
            </nav>
          ) : null}
        </>
      )}
    </div>
  );
}
