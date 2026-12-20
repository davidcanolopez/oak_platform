import type { PublicEventDetail } from "@/shared/contracts/catalog";

export interface RetoDetailPoliciesProps {
  readonly detail: PublicEventDetail;
}

/**
 * Renders event regulation summary, cancellation policy and public organizer contact without placeholder text or private ops data.
 */
export function RetoDetailPolicies({ detail }: RetoDetailPoliciesProps) {
  const regulationText =
    detail.regulationSummary.trim().length > 0
      ? detail.regulationSummary
      : "La organización no ha publicado un resumen adicional del reglamento.";
  const cancellationText =
    detail.cancellationPolicySummary.trim().length > 0
      ? detail.cancellationPolicySummary
      : "Consulta la política de cancelación y reembolsos directamente con la organización.";

  return (
    <div className="flex flex-col gap-5">
      <section
        aria-labelledby="reto-reglamento-heading"
        className="flex flex-col gap-3 rounded-[var(--oak-radius-lg)] border-2 border-[var(--oak-border-control-default)] bg-[var(--oak-surface-raised)] p-5 shadow-[var(--oak-elevation-sm)]"
      >
        <h2
          id="reto-reglamento-heading"
          className="oak-font-display m-0 text-[22px] leading-[1.2] font-semibold text-[var(--oak-text-brand)]"
        >
          Reglamento y condiciones
        </h2>
        <p className="m-0 text-[15px] leading-[1.6] whitespace-pre-line text-[var(--oak-text-primary)]">
          {regulationText}
        </p>
      </section>

      <section
        aria-labelledby="reto-cancelacion-heading"
        className="flex flex-col gap-3 rounded-[var(--oak-radius-lg)] border-2 border-[var(--oak-border-control-default)] bg-[var(--oak-surface-raised)] p-5 shadow-[var(--oak-elevation-sm)]"
      >
        <h2
          id="reto-cancelacion-heading"
          className="oak-font-display m-0 text-[22px] leading-[1.2] font-semibold text-[var(--oak-text-brand)]"
        >
          Política de cancelación y reembolsos
        </h2>
        <p className="m-0 text-[15px] leading-[1.6] whitespace-pre-line text-[var(--oak-text-primary)]">
          {cancellationText}
        </p>
      </section>

      <section
        aria-labelledby="reto-organizacion-heading"
        className="flex flex-col gap-3 rounded-[var(--oak-radius-lg)] border-2 border-[var(--oak-border-control-default)] bg-[var(--oak-surface-raised)] p-5 shadow-[var(--oak-elevation-sm)]"
      >
        <h2
          id="reto-organizacion-heading"
          className="oak-font-display m-0 text-[22px] leading-[1.2] font-semibold text-[var(--oak-text-brand)]"
        >
          Organización y contacto público
        </h2>
        <dl className="m-0 grid grid-cols-1 gap-3 text-[15px] leading-[1.45] sm:grid-cols-2">
          <div>
            <dt className="text-[12px] font-semibold tracking-[0.06em] text-[var(--oak-text-secondary)] uppercase">
              Entidad organizadora
            </dt>
            <dd className="m-0 font-semibold text-[var(--oak-text-primary)]">
              {detail.organization.displayName}
            </dd>
          </div>
          <div>
            <dt className="text-[12px] font-semibold tracking-[0.06em] text-[var(--oak-text-secondary)] uppercase">
              Municipio de la organización
            </dt>
            <dd className="m-0 font-medium text-[var(--oak-text-primary)]">
              {detail.organization.municipality} ({detail.region})
            </dd>
          </div>
          <div className="sm:col-span-2">
            <dt className="text-[12px] font-semibold tracking-[0.06em] text-[var(--oak-text-secondary)] uppercase">
              Correo público de consultas
            </dt>
            <dd className="m-0 font-medium break-all text-[var(--oak-text-primary)]">
              {detail.publicContactEmail}
            </dd>
          </div>
        </dl>
      </section>
    </div>
  );
}
