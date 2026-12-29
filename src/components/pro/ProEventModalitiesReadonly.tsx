import { InlineAlert, StatusBadge } from "@/components/ui";
import {
  formatDistanceKm,
  formatElevationGain,
  formatEurCents,
  formatEventDateMadrid,
  formatLevelLabel,
  formatTimeLimitMinutes,
  formatTotalPriceLabel,
  PRO_MODALITIES_READONLY_NOTICE_ES,
  type ProEventModalityClient,
} from "./pro-events-format";

export interface ProEventModalitiesReadonlyProps {
  readonly modalities: readonly ProEventModalityClient[];
}

/**
 * Strictly read-only view of modalities, capacity and EUR price tiers (editing deferred to P5-003).
 */
export function ProEventModalitiesReadonly({ modalities }: ProEventModalitiesReadonlyProps) {
  return (
    <section
      aria-labelledby="pro-modalidades-readonly-heading"
      className="flex flex-col gap-5 rounded-[var(--oak-radius-lg)] border-2 border-[var(--oak-border-control-default)] bg-[var(--oak-surface-raised)] p-5 shadow-[var(--oak-elevation-sm)] sm:p-6"
    >
      <div className="flex flex-col gap-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2
            id="pro-modalidades-readonly-heading"
            className="oak-font-display m-0 text-[24px] leading-[1.2] font-semibold text-[var(--oak-text-brand)]"
          >
            Modalidades, cupos y tramos EUR
          </h2>
          <StatusBadge tone="disabled" label="Solo lectura" />
        </div>
        <p className="m-0 text-[14px] leading-[1.5] text-[var(--oak-text-primary)]">
          Resumen de las modalidades registradas al crear el borrador.
        </p>
      </div>

      <InlineAlert
        tone="info"
        title="Edición de modalidades disponible en P5-003"
        description={PRO_MODALITIES_READONLY_NOTICE_ES}
        liveMode="off"
      />

      <ul className="m-0 flex list-none flex-col gap-4 p-0">
        {modalities.map((modality) => (
          <li
            key={modality.id}
            className="flex flex-col gap-4 rounded-[var(--oak-radius-md)] border-2 border-[var(--oak-border-control-default)] bg-[var(--oak-surface-canvas)] p-4 sm:p-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="oak-font-display m-0 text-[20px] leading-[1.25] font-semibold text-[var(--oak-text-brand)]">
                {modality.name}
              </h3>
              <StatusBadge tone="info" label={`Nivel ${formatLevelLabel(modality.level)}`} />
            </div>

            <dl className="m-0 grid grid-cols-2 gap-3 text-[14px] lg:grid-cols-4">
              <div>
                <dt className="text-[12px] font-semibold tracking-[0.06em] text-[var(--oak-text-brand)] uppercase">
                  Distancia
                </dt>
                <dd className="m-0 font-semibold text-[var(--oak-text-primary)]">
                  {formatDistanceKm(modality.distanceMeters)}
                </dd>
              </div>
              <div>
                <dt className="text-[12px] font-semibold tracking-[0.06em] text-[var(--oak-text-brand)] uppercase">
                  Desnivel positivo
                </dt>
                <dd className="m-0 font-semibold text-[var(--oak-text-primary)]">
                  {formatElevationGain(modality.elevationGainMeters)}
                </dd>
              </div>
              <div>
                <dt className="text-[12px] font-semibold tracking-[0.06em] text-[var(--oak-text-brand)] uppercase">
                  Tiempo límite
                </dt>
                <dd className="m-0 font-semibold text-[var(--oak-text-primary)]">
                  {formatTimeLimitMinutes(modality.timeLimitMinutes)}
                </dd>
              </div>
              <div>
                <dt className="text-[12px] font-semibold tracking-[0.06em] text-[var(--oak-text-brand)] uppercase">
                  Cupo y plazas
                </dt>
                <dd className="m-0 font-semibold text-[var(--oak-text-primary)]">
                  {String(modality.reservedCount)} reservadas / {String(modality.capacityLimit)}{" "}
                  total ({String(modality.remainingSpots)} libres)
                </dd>
              </div>
            </dl>

            <div className="flex flex-col gap-2">
              <h4 className="m-0 text-[12px] font-semibold tracking-[0.06em] text-[var(--oak-text-brand)] uppercase">
                Tramos de tarifa ({String(modality.priceTiers.length)})
              </h4>
              <ul className="m-0 flex list-none flex-col gap-2 p-0">
                {modality.priceTiers.map((tier) => (
                  <li
                    key={tier.id}
                    className="flex flex-col gap-1.5 rounded-[var(--oak-radius-md)] border border-[var(--oak-border-control-default)] bg-[var(--oak-surface-raised)] p-3 text-[14px]"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-[var(--oak-text-brand)]">
                        {tier.label}
                      </span>
                      <StatusBadge
                        tone={tier.isCurrentlyActive ? "success" : "disabled"}
                        label={tier.isCurrentlyActive ? "Tramo activo" : "Fuera de plazo"}
                      />
                    </div>
                    <p className="m-0 font-semibold text-[var(--oak-text-primary)]">
                      {formatTotalPriceLabel(tier.totalCents)}{" "}
                      <span className="font-normal">
                        (Base {formatEurCents(tier.amountCents)} + gestión{" "}
                        {formatEurCents(tier.managementFeeCents)} · {tier.currency})
                      </span>
                    </p>
                    <p className="m-0 text-[13px] text-[var(--oak-text-primary)]">
                      Vigencia: {formatEventDateMadrid(tier.validFromUtc)} hasta{" "}
                      {formatEventDateMadrid(tier.validUntilUtc)} · Cupo tramo:{" "}
                      {String(tier.maxQuantity)}
                    </p>
                  </li>
                ))}
              </ul>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
