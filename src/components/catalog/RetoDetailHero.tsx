import Image from "next/image";
import { OakIcon } from "@/components/icons/OakIcons";
import { StatusBadge } from "@/components/ui/StatusBadge";
import type { PublicEventDetail } from "@/shared/contracts/catalog";
import {
  formatDisciplineLabel,
  formatEventDateMadrid,
  formatEventStatusBadge,
  resolveSafeDetailMediaList,
} from "./catalog-format";

export interface RetoDetailHeroProps {
  readonly detail: PublicEventDetail;
}

/**
 * Primary decision header for /retos/[slug] rendering the unique <h1>, verified media fallback and core Europe/Madrid metadata.
 */
export function RetoDetailHero({ detail }: RetoDetailHeroProps) {
  const statusBadge = formatEventStatusBadge(detail.status);
  const safeMedia = resolveSafeDetailMediaList(detail.media);
  const primaryMedia = safeMedia[0];
  const extraMedia = safeMedia.slice(1);

  return (
    <section className="overflow-hidden rounded-[var(--oak-radius-xl)] border-2 border-[var(--oak-border-control-default)] bg-[var(--oak-surface-raised)] shadow-[var(--oak-elevation-sm)]">
      <div className="relative aspect-[16/9] w-full overflow-hidden bg-[var(--oak-surface-brand)]">
        {primaryMedia ? (
          <Image
            src={primaryMedia.src}
            alt={primaryMedia.alt}
            width={primaryMedia.widthPx}
            height={primaryMedia.heightPx}
            className="h-full w-full object-cover"
          />
        ) : (
          <div
            aria-hidden="true"
            className="flex h-full w-full items-center justify-center bg-[var(--oak-surface-brand)] p-6"
          >
            <svg
              xmlns="http://www.w3.org/2000/svg"
              viewBox="0 0 800 450"
              fill="none"
              className="h-full w-full"
            >
              <g
                stroke="var(--oak-color-lime-400)"
                strokeOpacity="0.4"
                strokeWidth="2"
                strokeLinecap="round"
              >
                <path d="M-40 360C110 410 230 270 390 308C530 342 620 404 840 344" />
                <path d="M-40 264C130 320 260 190 420 226C560 258 650 324 840 268" />
                <path d="M-40 168C145 224 290 108 452 146C590 178 680 228 840 176" />
              </g>
            </svg>
          </div>
        )}
      </div>

      {extraMedia.length > 0 ? (
        <ul
          aria-label="Imágenes adicionales del reto"
          className="m-0 grid list-none grid-cols-2 gap-2 border-b border-[var(--oak-border-divider-decorative)] p-3 sm:grid-cols-3"
        >
          {extraMedia.map((item) => (
            <li
              key={item.id}
              className="relative aspect-[16/9] overflow-hidden rounded-[var(--oak-radius-md)] bg-[var(--oak-surface-brand)]"
            >
              <Image
                src={item.src}
                alt={item.alt}
                width={item.widthPx}
                height={item.heightPx}
                className="h-full w-full object-cover"
              />
            </li>
          ))}
        </ul>
      ) : null}

      <div className="flex flex-col gap-5 p-5 sm:p-7">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center rounded-[var(--oak-radius-full)] border border-[var(--oak-border-control-strong)] bg-[var(--oak-surface-canvas)] px-3 py-1 text-[12px] leading-[1.25] font-semibold tracking-[0.08em] text-[var(--oak-text-brand)] uppercase">
            {formatDisciplineLabel(detail.discipline)}
          </span>
          <StatusBadge tone={statusBadge.tone} label={statusBadge.label} />
        </div>

        <h1 className="oak-font-display m-0 text-[clamp(28px,4vw,44px)] leading-[1.08] font-bold tracking-[-0.025em] text-[var(--oak-text-brand)]">
          {detail.title}
        </h1>

        <dl className="m-0 grid grid-cols-1 gap-4 border-t border-[var(--oak-border-divider-decorative)] pt-4 text-[15px] leading-[1.45] sm:grid-cols-2">
          <div className="flex items-start gap-2.5">
            <OakIcon
              name="meta-calendar"
              size={20}
              className="mt-0.5 text-[var(--oak-text-brand)]"
            />
            <div className="min-w-0">
              <dt className="text-[12px] font-semibold tracking-[0.06em] text-[var(--oak-text-secondary)] uppercase">
                Inicio del reto
              </dt>
              <dd className="m-0 font-medium text-[var(--oak-text-primary)]">
                {formatEventDateMadrid(detail.startsAtUtc)}
              </dd>
            </div>
          </div>

          <div className="flex items-start gap-2.5">
            <OakIcon
              name="meta-calendar"
              size={20}
              className="mt-0.5 text-[var(--oak-text-brand)]"
            />
            <div className="min-w-0">
              <dt className="text-[12px] font-semibold tracking-[0.06em] text-[var(--oak-text-secondary)] uppercase">
                Cierre de inscripciones
              </dt>
              <dd className="m-0 font-medium text-[var(--oak-text-primary)]">
                {formatEventDateMadrid(detail.registrationClosesAtUtc)}
              </dd>
            </div>
          </div>

          <div className="flex items-start gap-2.5">
            <OakIcon
              name="meta-location"
              size={20}
              className="mt-0.5 text-[var(--oak-text-brand)]"
            />
            <div className="min-w-0">
              <dt className="text-[12px] font-semibold tracking-[0.06em] text-[var(--oak-text-secondary)] uppercase">
                Ubicación
              </dt>
              <dd className="m-0 font-medium text-[var(--oak-text-primary)]">
                {detail.municipality} · {detail.locationName}
              </dd>
              <dd className="m-0 text-[13px] text-[var(--oak-text-secondary)]">{detail.region}</dd>
            </div>
          </div>

          <div className="flex items-start gap-2.5">
            <OakIcon
              name="pro-workspace"
              size={20}
              className="mt-0.5 text-[var(--oak-text-brand)]"
            />
            <div className="min-w-0">
              <dt className="text-[12px] font-semibold tracking-[0.06em] text-[var(--oak-text-secondary)] uppercase">
                Organización
              </dt>
              <dd className="m-0 font-medium text-[var(--oak-text-primary)]">
                {detail.organization.displayName}
              </dd>
              <dd className="m-0 text-[13px] text-[var(--oak-text-secondary)]">
                {detail.organization.municipality}
              </dd>
            </div>
          </div>

          <div className="flex items-start gap-2.5 sm:col-span-2">
            <OakIcon name="pro-comms" size={20} className="mt-0.5 text-[var(--oak-text-brand)]" />
            <div className="min-w-0">
              <dt className="text-[12px] font-semibold tracking-[0.06em] text-[var(--oak-text-secondary)] uppercase">
                Correo de contacto público
              </dt>
              <dd className="m-0 font-medium break-all text-[var(--oak-text-primary)]">
                {detail.publicContactEmail}
              </dd>
            </div>
          </div>
        </dl>
      </div>
    </section>
  );
}
