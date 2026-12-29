import Image from "next/image";
import { OakIcon } from "@/components/icons/OakIcons";
import { Button, InlineAlert, StatusBadge, SubNavTabs } from "@/components/ui";
import {
  buildProEventDetailHref,
  formatDisciplineLabel,
  formatDistanceKm,
  formatElevationGain,
  formatEurCents,
  formatEventDateMadrid,
  formatEventStatusBadge,
  formatLevelLabel,
  formatMadridMunicipalityLabel,
  formatTimeLimitMinutes,
  formatTotalPriceLabel,
  resolveSafeMediaSrc,
  type ProEventPreviewDataClient,
} from "./pro-events-format";

export interface ProEventPublicPreviewProps {
  readonly eventId: string;
  readonly preview: ProEventPreviewDataClient;
  readonly hadInvalidView?: boolean;
}

/**
 * Athlete-facing public preview strictly consuming ProEventPreviewDataClient
 * (zero privateOps, zero organizationId/organization.id, zero publishChecklist).
 */
export function ProEventPublicPreview({
  eventId,
  preview,
  hadInvalidView = false,
}: ProEventPublicPreviewProps) {
  const statusBadge = formatEventStatusBadge(preview.status);
  const primaryMedia = preview.media.find((item) => resolveSafeMediaSrc(item.storagePath));
  const primarySrc = primaryMedia ? resolveSafeMediaSrc(primaryMedia.storagePath) : undefined;
  const regulationText =
    preview.regulationSummary && preview.regulationSummary.trim().length > 0
      ? preview.regulationSummary
      : "La organización aún no ha añadido un resumen del reglamento.";
  const cancellationText =
    preview.cancellationPolicySummary && preview.cancellationPolicySummary.trim().length > 0
      ? preview.cancellationPolicySummary
      : "Consulta la política de cancelación y devoluciones directamente con la organización.";
  const contactEmailText =
    preview.publicContactEmail && preview.publicContactEmail.trim().length > 0
      ? preview.publicContactEmail
      : "Pendiente de indicar por la organización.";

  const tabs = [
    { label: "Edición", href: buildProEventDetailHref(eventId, "edicion"), current: false },
    { label: "Modalidades", href: buildProEventDetailHref(eventId, "modalidades"), current: false },
    { label: "Publicación", href: buildProEventDetailHref(eventId, "publicacion"), current: false },
    {
      label: "Vista previa pública",
      href: buildProEventDetailHref(eventId, "vista-previa"),
      current: true,
    },
  ];

  const lowestTotalCents = preview.modalities.reduce<number | null>((best, mod) => {
    const candidate = mod.activePriceTier?.totalCents ?? mod.priceTiers[0]?.totalCents ?? null;
    if (candidate === null) {
      return best;
    }
    return best === null || candidate < best ? candidate : best;
  }, null);

  return (
    <div className="flex flex-col gap-6">
      <SubNavTabs ariaLabel="Vistas de gestión del evento" tabs={tabs} />

      {hadInvalidView ? (
        <InlineAlert
          tone="warning"
          title="Vista no reconocida"
          description="Se ha mostrado la vista previa pública del evento."
          liveMode="polite"
        />
      ) : null}

      <InlineAlert
        tone={preview.isDraftPreviewBanner ? "warning" : "info"}
        title={
          preview.isDraftPreviewBanner
            ? "Vista previa de borrador (no visible para deportistas)"
            : "Vista previa pública del evento"
        }
        description="Así ven los deportistas la ficha pública del reto. La inscripción está deshabilitada en este modo y no se muestran notas internas."
        liveMode="off"
      />

      <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-12">
        <div className="flex flex-col gap-6 lg:col-span-8">
          <section className="overflow-hidden rounded-[var(--oak-radius-xl)] border-2 border-[var(--oak-border-control-default)] bg-[var(--oak-surface-raised)] shadow-[var(--oak-elevation-sm)]">
            <div className="relative aspect-[16/9] w-full overflow-hidden bg-[var(--oak-surface-brand)]">
              {primaryMedia && primarySrc ? (
                <Image
                  src={primarySrc}
                  alt={primaryMedia.isDecorative ? "" : primaryMedia.altText}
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

            <div className="flex flex-col gap-5 p-5 sm:p-7">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center rounded-[var(--oak-radius-full)] border border-[var(--oak-border-control-strong)] bg-[var(--oak-surface-canvas)] px-3 py-1 text-[12px] leading-[1.25] font-semibold tracking-[0.08em] text-[var(--oak-text-brand)] uppercase">
                  {formatDisciplineLabel(preview.discipline)}
                </span>
                <StatusBadge tone={statusBadge.tone} label={statusBadge.label} />
              </div>

              <h1 className="oak-font-display m-0 text-[clamp(28px,4vw,44px)] leading-[1.08] font-bold tracking-[-0.025em] text-[var(--oak-text-brand)]">
                {preview.title}
              </h1>

              <dl className="m-0 grid grid-cols-1 gap-4 border-t border-[var(--oak-border-divider-decorative)] pt-4 text-[15px] leading-[1.45] sm:grid-cols-2">
                <div className="flex min-w-0 flex-col gap-0.5">
                  <dt className="flex items-center gap-2 text-[12px] font-semibold tracking-[0.06em] text-[var(--oak-text-brand)] uppercase">
                    <OakIcon name="meta-calendar" size={16} />
                    <span>Inicio del reto</span>
                  </dt>
                  <dd className="m-0 font-medium text-[var(--oak-text-primary)]">
                    {formatEventDateMadrid(preview.startsAtUtc)}
                  </dd>
                </div>

                <div className="flex min-w-0 flex-col gap-0.5">
                  <dt className="flex items-center gap-2 text-[12px] font-semibold tracking-[0.06em] text-[var(--oak-text-brand)] uppercase">
                    <OakIcon name="meta-calendar" size={16} />
                    <span>Cierre de inscripciones</span>
                  </dt>
                  <dd className="m-0 font-medium text-[var(--oak-text-primary)]">
                    {formatEventDateMadrid(preview.registrationClosesAtUtc)}
                  </dd>
                </div>

                <div className="flex min-w-0 flex-col gap-0.5">
                  <dt className="flex items-center gap-2 text-[12px] font-semibold tracking-[0.06em] text-[var(--oak-text-brand)] uppercase">
                    <OakIcon name="meta-location" size={16} />
                    <span>Ubicación</span>
                  </dt>
                  <dd className="m-0 font-medium text-[var(--oak-text-primary)]">
                    {formatMadridMunicipalityLabel(preview.municipality)} · {preview.locationName}
                  </dd>
                  <dd className="m-0 text-[14px] text-[var(--oak-text-primary)]">
                    {preview.region}
                  </dd>
                </div>

                <div className="flex min-w-0 flex-col gap-0.5">
                  <dt className="flex items-center gap-2 text-[12px] font-semibold tracking-[0.06em] text-[var(--oak-text-brand)] uppercase">
                    <OakIcon name="pro-workspace" size={16} />
                    <span>Organización</span>
                  </dt>
                  <dd className="m-0 font-medium text-[var(--oak-text-primary)]">
                    {preview.organization.displayName}
                  </dd>
                  <dd className="m-0 text-[14px] text-[var(--oak-text-primary)]">
                    {formatMadridMunicipalityLabel(preview.organization.municipality)}
                  </dd>
                </div>
              </dl>
            </div>
          </section>

          <section aria-labelledby="preview-modalidades-heading" className="flex flex-col gap-4">
            <h2
              id="preview-modalidades-heading"
              className="oak-font-display m-0 text-[24px] leading-[1.2] font-semibold text-[var(--oak-text-brand)]"
            >
              Modalidades y tarifas
            </h2>
            <ul className="m-0 flex list-none flex-col gap-4 p-0">
              {preview.modalities.map((mod) => (
                <li
                  key={mod.id}
                  className="flex flex-col gap-3 rounded-[var(--oak-radius-lg)] border-2 border-[var(--oak-border-control-default)] bg-[var(--oak-surface-raised)] p-5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="oak-font-display m-0 text-[20px] leading-[1.25] font-semibold text-[var(--oak-text-brand)]">
                      {mod.name}
                    </h3>
                    <StatusBadge tone="info" label={`Nivel ${formatLevelLabel(mod.level)}`} />
                  </div>
                  <dl className="m-0 grid grid-cols-2 gap-3 text-[14px] sm:grid-cols-4">
                    <div>
                      <dt className="text-[12px] font-semibold tracking-[0.06em] text-[var(--oak-text-brand)] uppercase">
                        Distancia
                      </dt>
                      <dd className="m-0 font-semibold text-[var(--oak-text-primary)]">
                        {formatDistanceKm(mod.distanceMeters)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[12px] font-semibold tracking-[0.06em] text-[var(--oak-text-brand)] uppercase">
                        Desnivel
                      </dt>
                      <dd className="m-0 font-semibold text-[var(--oak-text-primary)]">
                        {formatElevationGain(mod.elevationGainMeters)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[12px] font-semibold tracking-[0.06em] text-[var(--oak-text-brand)] uppercase">
                        Límite
                      </dt>
                      <dd className="m-0 font-semibold text-[var(--oak-text-primary)]">
                        {formatTimeLimitMinutes(mod.timeLimitMinutes)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[12px] font-semibold tracking-[0.06em] text-[var(--oak-text-brand)] uppercase">
                        Cupo total
                      </dt>
                      <dd className="m-0 font-semibold text-[var(--oak-text-primary)]">
                        {String(mod.capacityLimit)} plazas
                      </dd>
                    </div>
                  </dl>
                  <ul className="m-0 flex list-none flex-col gap-2 p-0">
                    {mod.priceTiers.map((tier) => (
                      <li
                        key={tier.id}
                        className="rounded-[var(--oak-radius-md)] border border-[var(--oak-border-divider-decorative)] bg-[var(--oak-surface-canvas)] p-3 text-[14px] text-[var(--oak-text-primary)]"
                      >
                        <span className="font-semibold text-[var(--oak-text-brand)]">
                          {tier.label}:
                        </span>{" "}
                        <span className="font-semibold">
                          {formatTotalPriceLabel(tier.totalCents)}
                        </span>{" "}
                        (Base {formatEurCents(tier.amountCents)} + gestión{" "}
                        {formatEurCents(tier.managementFeeCents)})
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          </section>

          <section
            aria-labelledby="preview-reglamento-heading"
            className="flex flex-col gap-3 rounded-[var(--oak-radius-lg)] border-2 border-[var(--oak-border-control-default)] bg-[var(--oak-surface-raised)] p-5"
          >
            <h2
              id="preview-reglamento-heading"
              className="oak-font-display m-0 text-[22px] leading-[1.2] font-semibold text-[var(--oak-text-brand)]"
            >
              Reglamento y condiciones
            </h2>
            <p className="m-0 text-[15px] leading-[1.6] whitespace-pre-line text-[var(--oak-text-primary)]">
              {regulationText}
            </p>
          </section>

          <section
            aria-labelledby="preview-cancelacion-heading"
            className="flex flex-col gap-3 rounded-[var(--oak-radius-lg)] border-2 border-[var(--oak-border-control-default)] bg-[var(--oak-surface-raised)] p-5"
          >
            <h2
              id="preview-cancelacion-heading"
              className="oak-font-display m-0 text-[22px] leading-[1.2] font-semibold text-[var(--oak-text-brand)]"
            >
              Política de cancelación y reembolsos
            </h2>
            <p className="m-0 text-[15px] leading-[1.6] whitespace-pre-line text-[var(--oak-text-primary)]">
              {cancellationText}
            </p>
          </section>
        </div>

        <aside
          aria-label="Resumen de inscripción en vista previa"
          className="flex flex-col gap-4 rounded-[var(--oak-radius-xl)] border-2 border-[var(--oak-border-control-strong)] bg-[var(--oak-surface-raised)] p-5 shadow-[var(--oak-elevation-md)] lg:col-span-4"
        >
          <p className="m-0 text-[12px] font-semibold tracking-[0.06em] text-[var(--oak-text-brand)] uppercase">
            Inscripción desde
          </p>
          <p className="oak-font-display m-0 text-[32px] leading-[1.1] font-bold text-[var(--oak-text-brand)]">
            {lowestTotalCents !== null ? formatTotalPriceLabel(lowestTotalCents) : "Por definir"}
          </p>
          <p className="m-0 text-[14px] leading-[1.45] text-[var(--oak-text-primary)]">
            Contacto público: <span className="font-medium break-all">{contactEmailText}</span>
          </p>
          <Button
            variant="primary"
            disabled={preview.interactiveCtaDisabledInPreview}
            aria-disabled={preview.interactiveCtaDisabledInPreview}
            className="w-full"
          >
            Inscribirme en este reto
          </Button>
          <p className="m-0 text-[14px] leading-[1.45] font-medium text-[var(--oak-text-primary)]">
            Vista previa: las inscripciones están deshabilitadas en este modo.
          </p>
        </aside>
      </div>
    </div>
  );
}
