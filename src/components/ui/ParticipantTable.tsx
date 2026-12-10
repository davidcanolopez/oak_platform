"use client";

import { Button } from "@/components/ui/Button";
import { InlineAlert } from "@/components/ui/InlineAlert";
import { formatEurCents } from "@/components/ui/PriceSummary";
import { SkeletonBlock } from "@/components/ui/SkeletonBlock";
import { StatusBadge, type StatusTone } from "@/components/ui/StatusBadge";

export type ParticipantRegistrationStatus =
  "CONFIRMED" | "PENDING_PAYMENT" | "CANCELLED" | "REFUNDED";

export interface ParticipantRow {
  id: string;
  registrationCode: string;
  fullName: string;
  modalityName: string;
  status: ParticipantRegistrationStatus;
  totalCents: number;
  createdAtLabel: string;
  clubOrTeam?: string | null;
}

export interface PaginationNavProps {
  page: number;
  totalPages: number;
  onPageChange: (page: number) => void;
  className?: string;
}

/**
 * Accessible pagination bar enforcing >= 48x48px buttons and aria-current="page".
 */
export function PaginationNav({ page, totalPages, onPageChange, className }: PaginationNavProps) {
  if (totalPages <= 1) {
    return null;
  }

  const pages = Array.from({ length: totalPages }, (_, index) => index + 1);

  return (
    <nav
      aria-label="Paginación"
      className={
        className
          ? `flex flex-wrap items-center gap-2 ${className}`
          : "flex flex-wrap items-center gap-2"
      }
    >
      <Button
        variant="secondary"
        leadingIcon="action-chevron-left"
        disabled={page <= 1}
        onClick={() => onPageChange(page - 1)}
      >
        Anterior
      </Button>
      <ul className="m-0 flex list-none flex-wrap gap-2 p-0">
        {pages.map((pageNum) => {
          const isCurrent = pageNum === page;
          return (
            <li key={pageNum}>
              <button
                type="button"
                aria-current={isCurrent ? "page" : undefined}
                aria-label={`Página ${String(pageNum)}`}
                onClick={() => onPageChange(pageNum)}
                className={[
                  "inline-flex min-h-[48px] min-w-[48px] items-center justify-center rounded-[var(--oak-radius-md)] border-2 px-3 text-[14px] font-semibold transition-colors duration-[var(--oak-motion-fast)]",
                  isCurrent
                    ? "oak-on-dark border-[var(--oak-border-control-strong)] bg-[var(--oak-surface-brand)] text-[var(--oak-text-inverse)]"
                    : "border-[var(--oak-border-control-default)] bg-[var(--oak-surface-raised)] text-[var(--oak-text-brand)] hover:border-[var(--oak-border-control-strong)]",
                ].join(" ")}
              >
                {pageNum}
              </button>
            </li>
          );
        })}
      </ul>
      <Button
        variant="secondary"
        trailingIcon="action-chevron-right"
        disabled={page >= totalPages}
        onClick={() => onPageChange(page + 1)}
      >
        Siguiente
      </Button>
    </nav>
  );
}

function mapParticipantStatus(status: ParticipantRegistrationStatus): {
  tone: StatusTone;
  label: string;
} {
  switch (status) {
    case "CONFIRMED":
      return { tone: "success", label: "Confirmada" };
    case "PENDING_PAYMENT":
      return { tone: "warning", label: "Pendiente de pago" };
    case "CANCELLED":
      return { tone: "danger", label: "Cancelada" };
    case "REFUNDED":
      return { tone: "disabled", label: "Reembolsada" };
  }
}

export const MAX_PARTICIPANT_PAGE_SIZE = 50;

export interface ParticipantTableProps {
  rows: readonly ParticipantRow[];
  caption?: string;
  page?: number;
  pageSize?: number;
  totalItems?: number;
  onPageChange?: (page: number) => void;
  readOnly?: boolean;
  onInspectParticipant?: (row: ParticipantRow) => void;
  loading?: boolean;
  error?: string;
  onRetry?: () => void;
  emptyLabel?: string;
  className?: string;
}

/**
 * Adaptive participant table (F-11) converting to stacked <dl> cards < 768px with zero DNI/health columns.
 */
export function ParticipantTable({
  rows,
  caption = "Listado operativo de participantes (máximo 50 filas por página)",
  page = 1,
  pageSize = MAX_PARTICIPANT_PAGE_SIZE,
  totalItems,
  onPageChange,
  readOnly = false,
  onInspectParticipant,
  loading = false,
  error,
  onRetry,
  emptyLabel = "Aún no hay participantes que coincidan con este criterio.",
  className,
}: ParticipantTableProps) {
  const safePageSize = Math.min(Math.max(1, pageSize), MAX_PARTICIPANT_PAGE_SIZE);
  const visibleRows = rows.slice(0, safePageSize);
  const totalCount = totalItems ?? rows.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / safePageSize));

  if (loading) {
    return <SkeletonBlock variant="row" count={3} label="Cargando listado de participantes..." />;
  }

  if (error) {
    return (
      <InlineAlert
        tone="danger"
        title="No se ha podido cargar el listado de participantes"
        description={error}
        action={
          onRetry ? (
            <Button variant="secondary" leadingIcon="action-retry" onClick={onRetry}>
              Reintentar
            </Button>
          ) : null
        }
      />
    );
  }

  if (visibleRows.length === 0) {
    return (
      <InlineAlert tone="info" title="Sin participantes registrados" description={emptyLabel} />
    );
  }

  return (
    <div className={className ? `flex flex-col gap-4 ${className}` : "flex flex-col gap-4"}>
      <div className="hidden overflow-x-auto rounded-[var(--oak-radius-lg)] border-2 border-[var(--oak-border-control-default)] bg-[var(--oak-surface-raised)] md:block">
        <table className="w-full border-collapse text-left text-[14px]">
          <caption className="border-b border-[var(--oak-border-divider-decorative)] px-4 py-3 text-left text-[14px] font-semibold text-[var(--oak-text-brand)]">
            {caption}
          </caption>
          <thead
            data-oak-surface="dark"
            className="bg-[var(--oak-surface-brand)] text-[var(--oak-text-inverse)]"
          >
            <tr>
              <th scope="col" className="px-4 py-3 font-semibold">
                Referencia
              </th>
              <th scope="col" className="px-4 py-3 font-semibold">
                Participante
              </th>
              <th scope="col" className="px-4 py-3 font-semibold">
                Modalidad
              </th>
              <th scope="col" className="px-4 py-3 font-semibold">
                Estado
              </th>
              <th scope="col" className="px-4 py-3 font-semibold">
                Importe
              </th>
              <th scope="col" className="px-4 py-3 font-semibold">
                Club o equipo
              </th>
              {!readOnly && onInspectParticipant ? (
                <th scope="col" className="px-4 py-3 font-semibold">
                  Acción
                </th>
              ) : null}
            </tr>
          </thead>
          <tbody>
            {visibleRows.map((row) => {
              const badge = mapParticipantStatus(row.status);
              return (
                <tr
                  key={row.id}
                  className="border-t border-[var(--oak-border-divider-decorative)] text-[var(--oak-text-primary)]"
                >
                  <th
                    scope="row"
                    className="px-4 py-3 font-mono font-semibold text-[var(--oak-text-brand)]"
                  >
                    {row.registrationCode}
                  </th>
                  <td className="px-4 py-3 font-medium">{row.fullName}</td>
                  <td className="px-4 py-3">{row.modalityName}</td>
                  <td className="px-4 py-3">
                    <StatusBadge tone={badge.tone} label={badge.label} />
                  </td>
                  <td className="px-4 py-3 font-medium">{formatEurCents(row.totalCents)}</td>
                  <td className="px-4 py-3 text-[var(--oak-text-secondary)]">
                    {row.clubOrTeam ?? "No especificado"}
                  </td>
                  {!readOnly && onInspectParticipant ? (
                    <td className="px-4 py-3">
                      <Button variant="secondary" onClick={() => onInspectParticipant(row)}>
                        Ver detalle
                      </Button>
                    </td>
                  ) : null}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <ul className="m-0 flex list-none flex-col gap-3 p-0 md:hidden" aria-label={caption}>
        {visibleRows.map((row) => {
          const badge = mapParticipantStatus(row.status);
          return (
            <li
              key={row.id}
              className="flex flex-col gap-3 rounded-[var(--oak-radius-lg)] border-2 border-[var(--oak-border-control-default)] bg-[var(--oak-surface-raised)] p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono text-[14px] font-semibold text-[var(--oak-text-brand)]">
                  {row.registrationCode}
                </span>
                <StatusBadge tone={badge.tone} label={badge.label} />
              </div>
              <dl className="m-0 flex flex-col gap-1.5 text-[14px]">
                <div className="flex justify-between gap-2">
                  <dt className="text-[var(--oak-text-secondary)]">Participante</dt>
                  <dd className="m-0 font-semibold text-[var(--oak-text-primary)]">
                    {row.fullName}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-[var(--oak-text-secondary)]">Modalidad</dt>
                  <dd className="m-0 text-[var(--oak-text-primary)]">{row.modalityName}</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-[var(--oak-text-secondary)]">Importe</dt>
                  <dd className="m-0 font-medium text-[var(--oak-text-primary)]">
                    {formatEurCents(row.totalCents)}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-[var(--oak-text-secondary)]">Club o equipo</dt>
                  <dd className="m-0 text-[var(--oak-text-secondary)]">
                    {row.clubOrTeam ?? "No especificado"}
                  </dd>
                </div>
              </dl>
              {!readOnly && onInspectParticipant ? (
                <Button variant="secondary" fullWidth onClick={() => onInspectParticipant(row)}>
                  Ver detalle
                </Button>
              ) : null}
            </li>
          );
        })}
      </ul>

      {onPageChange ? (
        <PaginationNav page={page} totalPages={totalPages} onPageChange={onPageChange} />
      ) : null}
    </div>
  );
}

export interface AnalyticsSeriesRow {
  label: string;
  confirmedCount: number;
  capacityLimit: number;
  occupancyPercent: number;
  revenueCents: number;
}

export interface AnalyticsDataTableProps {
  caption?: string;
  rows: readonly AnalyticsSeriesRow[];
  className?: string;
}

/**
 * Semantic HTML table synchronized with organizer analytics (resolves P1-007 P3-02 / SPEC-06).
 */
export function AnalyticsDataTable({
  caption = "Desglose de ocupación e ingresos verificados por modalidad",
  rows,
  className,
}: AnalyticsDataTableProps) {
  return (
    <div
      className={[
        "overflow-x-auto rounded-[var(--oak-radius-lg)] border-2 border-[var(--oak-border-control-default)] bg-[var(--oak-surface-raised)]",
        className ?? "",
      ]
        .filter(Boolean)
        .join(" ")}
    >
      <table className="w-full border-collapse text-left text-[14px]">
        <caption className="border-b border-[var(--oak-border-divider-decorative)] px-4 py-3 text-left text-[14px] font-semibold text-[var(--oak-text-brand)]">
          {caption}
        </caption>
        <thead
          data-oak-surface="dark"
          className="bg-[var(--oak-surface-brand)] text-[var(--oak-text-inverse)]"
        >
          <tr>
            <th scope="col" className="px-4 py-3 font-semibold">
              Modalidad
            </th>
            <th scope="col" className="px-4 py-3 font-semibold">
              Confirmados
            </th>
            <th scope="col" className="px-4 py-3 font-semibold">
              Cupo
            </th>
            <th scope="col" className="px-4 py-3 font-semibold">
              Ocupación
            </th>
            <th scope="col" className="px-4 py-3 font-semibold">
              Ingresos (EUR)
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr
              key={row.label}
              className="border-t border-[var(--oak-border-divider-decorative)] text-[var(--oak-text-primary)]"
            >
              <th scope="row" className="px-4 py-3 font-semibold text-[var(--oak-text-brand)]">
                {row.label}
              </th>
              <td className="px-4 py-3">{row.confirmedCount}</td>
              <td className="px-4 py-3">{row.capacityLimit}</td>
              <td className="px-4 py-3">{row.occupancyPercent} %</td>
              <td className="px-4 py-3 font-medium">{formatEurCents(row.revenueCents)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
