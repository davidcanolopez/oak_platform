"use client";

import Image from "next/image";
import { OakIcon, type OakIconName } from "@/components/icons/OakIcons";
import { FavouriteToggleButton } from "@/components/ui/Button";
import { OakLink } from "@/components/ui/OakLink";
import { formatEurCents } from "@/components/ui/PriceSummary";
import {
  CapacityBadge,
  type EventCapacityState,
  StatusBadge,
  type StatusTone,
} from "@/components/ui/StatusBadge";

export interface EventCardProps {
  slug: string;
  title: string;
  disciplineLabel: string;
  startsAtLabel: string;
  municipality: string;
  distanceLabel: string;
  elevationLabel?: string | null;
  levelLabel: string;
  startingPriceCents: number;
  capacityState: EventCapacityState;
  remainingSpots?: number;
  imageSrc?: string;
  imageAlt?: string;
  isFavourite: boolean;
  onToggleFavourite: () => void;
  favouriteLoading?: boolean;
  requiresAuthForFavourite?: boolean;
  className?: string;
}

/**
 * Public discovery card (F-06) with >= 48px sibling controls, topographic fallback and zero mock defaults.
 */
export function EventCard({
  slug,
  title,
  disciplineLabel,
  startsAtLabel,
  municipality,
  distanceLabel,
  elevationLabel,
  levelLabel,
  startingPriceCents,
  capacityState,
  remainingSpots,
  imageSrc,
  imageAlt,
  isFavourite,
  onToggleFavourite,
  favouriteLoading = false,
  requiresAuthForFavourite = false,
  className,
}: EventCardProps) {
  const priceText =
    startingPriceCents === 0
      ? "Gratuita (0,00 EUR)"
      : `Desde ${formatEurCents(startingPriceCents)}`;

  return (
    <article
      className={[
        "flex flex-col overflow-hidden rounded-[var(--oak-radius-lg)] border-2 border-[var(--oak-border-control-default)] bg-[var(--oak-surface-raised)] shadow-[var(--oak-elevation-sm)]",
        className ?? "",
      ]
        .filter(Boolean)
        .join(" ")}
    >
      <div className="relative aspect-[16/9] w-full overflow-hidden bg-[var(--oak-surface-brand)]">
        {imageSrc ? (
          <Image
            src={imageSrc}
            alt={imageAlt ?? title}
            width={640}
            height={360}
            className="h-full w-full object-cover"
          />
        ) : (
          <div
            aria-hidden="true"
            className="flex h-full w-full items-center justify-center bg-[var(--oak-surface-brand)] p-4"
          >
            <svg
              xmlns="http://www.w3.org/2000/svg"
              viewBox="0 0 400 225"
              fill="none"
              className="h-full w-full"
            >
              <g stroke="var(--oak-color-lime-400)" strokeOpacity="0.45" strokeWidth="1.75">
                <path d="M-20 180C50 205 110 140 185 156C255 172 285 204 355 182C385 172 405 152 420 146" />
                <path d="M-20 132C62 160 128 96 206 114C276 130 302 162 374 136C396 128 410 116 420 110" />
                <path d="M-20 84C70 108 142 52 222 70C292 86 320 110 388 86C404 80 414 72 420 68" />
              </g>
            </svg>
          </div>
        )}
      </div>

      <div className="flex flex-1 flex-col gap-3 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center rounded-[var(--oak-radius-full)] border border-[var(--oak-border-control-default)] bg-[var(--oak-surface-canvas)] px-2.5 py-0.5 text-[12px] font-semibold tracking-[0.08em] text-[var(--oak-text-brand)] uppercase">
            {disciplineLabel}
          </span>
          <CapacityBadge state={capacityState} remainingSpots={remainingSpots} />
        </div>

        <h2 className="m-0 text-[22px] leading-[1.2] font-semibold text-[var(--oak-text-brand)]">
          {title}
        </h2>

        <dl className="m-0 flex flex-col gap-1.5 text-[14px] leading-[1.45] text-[var(--oak-text-primary)]">
          <div className="flex items-center gap-2">
            <dt className="sr-only">Fecha y hora</dt>
            <OakIcon name="meta-calendar" size={16} className="text-[var(--oak-text-secondary)]" />
            <dd className="m-0">{startsAtLabel}</dd>
          </div>
          <div className="flex items-center gap-2">
            <dt className="sr-only">Municipio</dt>
            <OakIcon name="meta-location" size={16} className="text-[var(--oak-text-secondary)]" />
            <dd className="m-0">{municipality}</dd>
          </div>
          <div className="flex items-center gap-2">
            <dt className="sr-only">Distancia, desnivel y nivel</dt>
            <OakIcon name="meta-route" size={16} className="text-[var(--oak-text-secondary)]" />
            <dd className="m-0">
              {distanceLabel} · {elevationLabel ?? "Desnivel no especificado"} · Nivel {levelLabel}
            </dd>
          </div>
        </dl>

        <div className="mt-auto flex flex-col gap-3 border-t border-[var(--oak-border-divider-decorative)] pt-3">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-[12px] font-semibold tracking-[0.06em] text-[var(--oak-text-secondary)] uppercase">
              Importe total
            </span>
            <span className="oak-font-display text-[18px] font-semibold text-[var(--oak-text-brand)]">
              {priceText}
            </span>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <OakLink
              href={`/retos/${slug}`}
              variant="nav"
              className="flex-1 justify-center border-2 border-[var(--oak-border-control-strong)] bg-[var(--oak-surface-canvas)]"
            >
              Ver ficha de {title}
            </OakLink>
            <FavouriteToggleButton
              eventTitle={title}
              pressed={isFavourite}
              onToggle={onToggleFavourite}
              loading={favouriteLoading}
              requiresAuthHint={requiresAuthForFavourite}
              compact
            />
          </div>
        </div>
      </div>
    </article>
  );
}

export type RegistrationCardStatus =
  "CONFIRMED" | "PENDING_PAYMENT" | "DRAFT" | "CANCELLED" | "REFUNDED";

export interface RegistrationSummaryCardProps {
  registrationCode: string;
  eventTitle: string;
  modalityName: string;
  startsAtLabel: string;
  countdownLabel: string;
  status: RegistrationCardStatus;
  totalCents: number;
  actionHref: string;
  actionLabel: string;
  className?: string;
}

function mapRegistrationStatusBadge(status: RegistrationCardStatus): {
  tone: StatusTone;
  label: string;
} {
  switch (status) {
    case "CONFIRMED":
      return { tone: "success", label: "Inscripción confirmada" };
    case "PENDING_PAYMENT":
      return { tone: "warning", label: "Pendiente de pago" };
    case "DRAFT":
      return { tone: "info", label: "Borrador guardado" };
    case "CANCELLED":
      return { tone: "danger", label: "Inscripción cancelada" };
    case "REFUNDED":
      return { tone: "disabled", label: "Importe reembolsado" };
  }
}

/**
 * Athlete registration summary card (/mis-retos) displaying registrationCode reference without digital bib/QR.
 */
export function RegistrationSummaryCard({
  registrationCode,
  eventTitle,
  modalityName,
  startsAtLabel,
  countdownLabel,
  status,
  totalCents,
  actionHref,
  actionLabel,
  className,
}: RegistrationSummaryCardProps) {
  const badge = mapRegistrationStatusBadge(status);

  return (
    <article
      className={[
        "flex flex-col gap-3 rounded-[var(--oak-radius-lg)] border-2 border-[var(--oak-border-control-default)] bg-[var(--oak-surface-raised)] p-5 shadow-[var(--oak-elevation-sm)]",
        className ?? "",
      ]
        .filter(Boolean)
        .join(" ")}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <StatusBadge tone={badge.tone} label={badge.label} />
        <span className="text-[14px] font-semibold text-[var(--oak-text-brand)]">
          {countdownLabel}
        </span>
      </div>

      <h2 className="m-0 text-[20px] leading-[1.25] font-semibold text-[var(--oak-text-brand)]">
        {eventTitle}
      </h2>

      <dl className="m-0 grid grid-cols-1 gap-2 border-t border-[var(--oak-border-divider-decorative)] pt-3 text-[14px] sm:grid-cols-2">
        <div>
          <dt className="text-[var(--oak-text-secondary)]">Modalidad</dt>
          <dd className="m-0 font-medium text-[var(--oak-text-primary)]">{modalityName}</dd>
        </div>
        <div>
          <dt className="text-[var(--oak-text-secondary)]">Fecha (Europe/Madrid)</dt>
          <dd className="m-0 font-medium text-[var(--oak-text-primary)]">{startsAtLabel}</dd>
        </div>
        <div>
          <dt className="text-[var(--oak-text-secondary)]">Referencia de inscripción</dt>
          <dd className="m-0 font-mono font-semibold text-[var(--oak-text-brand)]">
            {registrationCode}
          </dd>
        </div>
        <div>
          <dt className="text-[var(--oak-text-secondary)]">Importe total</dt>
          <dd className="m-0 font-semibold text-[var(--oak-text-primary)]">
            {formatEurCents(totalCents)}
          </dd>
        </div>
      </dl>

      <div className="flex flex-wrap gap-2 pt-1">
        <OakLink href={actionHref} variant="return" icon="action-chevron-right">
          {actionLabel}
        </OakLink>
      </div>
    </article>
  );
}

export interface TrajectoryMetricCardProps {
  label: string;
  value: string;
  explanation: string;
  icon?: OakIconName;
  surface?: "raised" | "inverse";
  className?: string;
}

/**
 * Simple explainable athlete trajectory metric card (/trayectoria) without levels, badges or rankings (D0).
 */
export function TrajectoryMetricCard({
  label,
  value,
  explanation,
  icon = "nav-trajectory",
  surface = "raised",
  className,
}: TrajectoryMetricCardProps) {
  const isInverse = surface === "inverse";

  return (
    <article
      data-oak-surface={isInverse ? "dark" : undefined}
      className={[
        "flex flex-col gap-2 rounded-[var(--oak-radius-lg)] p-5 shadow-[var(--oak-elevation-sm)]",
        isInverse
          ? "border-2 border-[var(--oak-border-control-strong-on-dark)] bg-[var(--oak-surface-inverse)] text-[var(--oak-text-inverse)]"
          : "border-2 border-[var(--oak-border-control-default)] bg-[var(--oak-surface-raised)] text-[var(--oak-text-primary)]",
        className ?? "",
      ]
        .filter(Boolean)
        .join(" ")}
    >
      <div className="flex items-center gap-2">
        <OakIcon
          name={icon}
          size={24}
          className={isInverse ? "text-[var(--oak-focus-on-dark)]" : "text-[var(--oak-text-brand)]"}
        />
        <span className="text-[12px] font-semibold tracking-[0.08em] uppercase">{label}</span>
      </div>
      <p
        className={[
          "oak-font-display m-0 text-[32px] leading-[1.1] font-semibold",
          isInverse ? "text-[var(--oak-focus-on-dark)]" : "text-[var(--oak-text-brand)]",
        ].join(" ")}
      >
        {value}
      </p>
      <p
        className={[
          "m-0 text-[14px] leading-[1.45]",
          isInverse ? "text-[var(--oak-text-inverse)]" : "text-[var(--oak-text-secondary)]",
        ].join(" ")}
      >
        {explanation}
      </p>
    </article>
  );
}
