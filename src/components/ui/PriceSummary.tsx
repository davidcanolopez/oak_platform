import { OakIcon } from "@/components/icons/OakIcons";
import { OakLink } from "@/components/ui/OakLink";

/**
 * Formats integer EUR minor units (cents) strictly into Spanish currency display (e.g. "23,50 EUR").
 */
export function formatEurCents(cents: number): string {
  const safeCents = Number.isFinite(cents) ? Math.round(cents) : 0;
  const formatted = (safeCents / 100).toFixed(2).replace(".", ",");
  return `${formatted} EUR`;
}

export interface PriceSummaryProps {
  modalityName: string;
  unitAmountCents: number;
  managementFeeCents: number;
  totalCents: number;
  cancellationPolicySummary?: string;
  cancellationPolicyHref?: string;
  className?: string;
}

/**
 * Semantic <dl> economic breakdown in integer EUR cents (F-08), supporting explicit 0,00 EUR free events.
 */
export function PriceSummary({
  modalityName,
  unitAmountCents,
  managementFeeCents,
  totalCents,
  cancellationPolicySummary,
  cancellationPolicyHref,
  className,
}: PriceSummaryProps) {
  const isFree = totalCents === 0;

  return (
    <section
      aria-label="Resumen económico en euros"
      className={[
        "flex flex-col gap-4 rounded-[var(--oak-radius-lg)] border-2 border-[var(--oak-border-control-default)] bg-[var(--oak-surface-raised)] p-5 shadow-[var(--oak-elevation-sm)]",
        className ?? "",
      ]
        .filter(Boolean)
        .join(" ")}
    >
      <div className="flex flex-col gap-1 border-b border-[var(--oak-border-divider-decorative)] pb-3">
        <span className="text-[12px] font-semibold tracking-[0.08em] text-[var(--oak-text-secondary)] uppercase">
          Desglose de inscripción
        </span>
        <h2 className="m-0 text-[20px] leading-[1.25] font-semibold text-[var(--oak-text-brand)]">
          {modalityName}
        </h2>
      </div>

      <dl className="m-0 flex flex-col gap-2.5 text-[14px]">
        <div className="flex items-baseline justify-between gap-4 border-b border-[var(--oak-border-divider-decorative)] pb-2">
          <dt className="text-[var(--oak-text-secondary)]">Tarifa de modalidad</dt>
          <dd className="m-0 font-medium text-[var(--oak-text-primary)]">
            {formatEurCents(unitAmountCents)}
          </dd>
        </div>
        <div className="flex items-baseline justify-between gap-4 border-b border-[var(--oak-border-divider-decorative)] pb-2">
          <dt className="text-[var(--oak-text-secondary)]">Gastos de gestión</dt>
          <dd className="m-0 font-medium text-[var(--oak-text-primary)]">
            {formatEurCents(managementFeeCents)}
          </dd>
        </div>
        <div className="flex items-baseline justify-between gap-4 pt-1">
          <dt className="text-[16px] font-semibold text-[var(--oak-text-brand)]">Total a pagar</dt>
          <dd className="oak-font-display m-0 text-[20px] font-semibold text-[var(--oak-text-brand)]">
            {isFree
              ? "0,00 EUR — Inscripción gratuita sin pasarela de pago"
              : formatEurCents(totalCents)}
          </dd>
        </div>
      </dl>

      <p className="m-0 flex items-start gap-2 text-[14px] leading-[1.45] text-[var(--oak-text-secondary)]">
        <OakIcon name="status-info" size={16} className="mt-0.5 text-[var(--oak-text-brand)]" />
        <span>Importe verificado en servidor en euros antes de confirmar el pago.</span>
      </p>

      {cancellationPolicySummary ? (
        <div className="flex flex-col gap-1 border-t border-[var(--oak-border-divider-decorative)] pt-3 text-[14px] text-[var(--oak-text-primary)]">
          <p className="m-0">{cancellationPolicySummary}</p>
          {cancellationPolicyHref ? (
            <OakLink href={cancellationPolicyHref} variant="inline">
              Consultar política de cancelación completa
            </OakLink>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
