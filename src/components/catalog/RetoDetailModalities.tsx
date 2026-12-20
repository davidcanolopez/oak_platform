import { formatEurCents } from "@/components/ui/PriceSummary";
import { CapacityBadge, StatusBadge } from "@/components/ui/StatusBadge";
import type { PublicEventDetailStatus } from "@/modules/catalog/domain/catalog";
import type { PublicModalityDto } from "@/shared/contracts/catalog";
import {
  formatDistanceKm,
  formatElevationGain,
  formatEventDateMadrid,
  formatLevelLabel,
  formatTimeLimitMinutes,
  formatTotalPriceLabel,
  resolveModalityCapacityBadgeState,
} from "./catalog-format";

export interface RetoDetailModalitiesProps {
  readonly eventStatus: PublicEventDetailStatus;
  readonly modalities: readonly PublicModalityDto[];
}

/**
 * Accessible stacked comparison of event modalities, capacity state and EUR integer-cent price tiers without horizontal overflow.
 */
export function RetoDetailModalities({ eventStatus, modalities }: RetoDetailModalitiesProps) {
  const isPublished = eventStatus === "PUBLISHED";

  return (
    <section aria-labelledby="reto-modalidades-heading" className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h2
          id="reto-modalidades-heading"
          className="oak-font-display m-0 text-[24px] leading-[1.2] font-semibold text-[var(--oak-text-brand)]"
        >
          Modalidades y tarifas
        </h2>
        <p className="m-0 text-[15px] leading-[1.5] text-[var(--oak-text-primary)]">
          Todos los importes se muestran en euros (EUR) con tarifa base y gastos de gestión
          desglosados.
        </p>
      </div>

      <ul className="m-0 flex list-none flex-col gap-4 p-0">
        {modalities.map((modality) => {
          const capacityState = resolveModalityCapacityBadgeState(
            eventStatus,
            modality.availabilityState,
          );

          return (
            <li
              key={modality.id}
              className="flex flex-col gap-4 rounded-[var(--oak-radius-lg)] border-2 border-[var(--oak-border-control-default)] bg-[var(--oak-surface-raised)] p-5 shadow-[var(--oak-elevation-sm)]"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex flex-col gap-1.5">
                  <h3 className="oak-font-display m-0 text-[20px] leading-[1.25] font-semibold text-[var(--oak-text-brand)]">
                    {modality.name}
                  </h3>
                  <span className="inline-flex w-fit items-center rounded-[var(--oak-radius-full)] border border-[var(--oak-border-control-default)] bg-[var(--oak-surface-canvas)] px-2.5 py-0.5 text-[12px] font-semibold text-[var(--oak-text-brand)]">
                    Nivel {formatLevelLabel(modality.level)}
                  </span>
                </div>

                <CapacityBadge
                  state={capacityState}
                  remainingSpots={isPublished ? modality.remainingSpots : undefined}
                />
              </div>

              <dl className="m-0 grid grid-cols-1 gap-3 border-t border-[var(--oak-border-divider-decorative)] pt-3 text-[14px] sm:grid-cols-2 lg:grid-cols-4">
                <div>
                  <dt className="text-[12px] font-semibold tracking-[0.06em] text-[var(--oak-text-secondary)] uppercase">
                    Distancia
                  </dt>
                  <dd className="m-0 font-semibold text-[var(--oak-text-primary)]">
                    {formatDistanceKm(modality.distanceMeters)}
                  </dd>
                </div>

                <div>
                  <dt className="text-[12px] font-semibold tracking-[0.06em] text-[var(--oak-text-secondary)] uppercase">
                    Desnivel positivo
                  </dt>
                  <dd className="m-0 font-semibold text-[var(--oak-text-primary)]">
                    {formatElevationGain(modality.elevationGainMeters)}
                  </dd>
                </div>

                <div>
                  <dt className="text-[12px] font-semibold tracking-[0.06em] text-[var(--oak-text-secondary)] uppercase">
                    Tiempo límite
                  </dt>
                  <dd className="m-0 font-semibold text-[var(--oak-text-primary)]">
                    {formatTimeLimitMinutes(modality.timeLimitMinutes)}
                  </dd>
                </div>

                <div>
                  <dt className="text-[12px] font-semibold tracking-[0.06em] text-[var(--oak-text-secondary)] uppercase">
                    Plazas
                  </dt>
                  <dd className="m-0 font-semibold text-[var(--oak-text-primary)]">
                    {isPublished
                      ? `${String(modality.remainingSpots)} de ${String(modality.capacityLimit)}`
                      : `Cupo total: ${String(modality.capacityLimit)}`}
                  </dd>
                </div>
              </dl>

              <div className="flex flex-col gap-1 rounded-[var(--oak-radius-md)] border border-[var(--oak-border-control-default)] bg-[var(--oak-surface-canvas)] p-4">
                {modality.activePriceTier ? (
                  <>
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <span className="text-[12px] font-semibold tracking-[0.06em] text-[var(--oak-text-brand)] uppercase">
                        Tarifa activa · {modality.activePriceTier.label}
                      </span>
                      <span className="oak-font-display text-[20px] font-semibold text-[var(--oak-text-brand)]">
                        {formatTotalPriceLabel(modality.activePriceTier.totalCents)}
                      </span>
                    </div>
                    <p className="m-0 text-[14px] leading-[1.45] text-[var(--oak-text-primary)]">
                      Tarifa base: {formatEurCents(modality.activePriceTier.amountCents)} · Gastos
                      de gestión: {formatEurCents(modality.activePriceTier.managementFeeCents)}
                    </p>
                  </>
                ) : (
                  <p className="m-0 text-[14px] leading-[1.45] font-medium text-[var(--oak-text-primary)]">
                    No hay ningún tramo de tarifa activo en este momento.
                  </p>
                )}
              </div>

              <div className="flex flex-col gap-2">
                <h4 className="m-0 text-[13px] font-semibold tracking-[0.06em] text-[var(--oak-text-secondary)] uppercase">
                  Tramos de precio ({String(modality.priceTiers.length)})
                </h4>
                <ul className="m-0 flex list-none flex-col gap-2 p-0">
                  {modality.priceTiers.map((tier) => (
                    <li
                      key={tier.id}
                      className="flex flex-col gap-1.5 rounded-[var(--oak-radius-md)] border border-[var(--oak-border-divider-decorative)] p-3 text-[14px]"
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
                        <span className="font-normal text-[var(--oak-text-secondary)]">
                          (Base {formatEurCents(tier.amountCents)} + gestión{" "}
                          {formatEurCents(tier.managementFeeCents)})
                        </span>
                      </p>
                      <p className="m-0 text-[13px] text-[var(--oak-text-secondary)]">
                        Vigencia: del {formatEventDateMadrid(tier.validFromUtc)} al{" "}
                        {formatEventDateMadrid(tier.validUntilUtc)} · Máx.{" "}
                        {String(tier.maxQuantity)} plazas en este tramo.
                      </p>
                    </li>
                  ))}
                </ul>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
