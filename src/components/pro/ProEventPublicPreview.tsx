import Image from "next/image";
import { OakIcon } from "@/components/icons/OakIcons";
import {
  Button,
  CapacityBadge,
  InlineAlert,
  OakLink,
  StatusBadge,
  SubNavTabs,
} from "@/components/ui";
import {
  buildProEventDetailHref,
  formatDisciplineLabel,
  formatDistanceKm,
  formatElevationGain,
  formatEurCents,
  formatEventDateMadrid,
  formatLevelLabel,
  formatMadridMunicipalityLabel,
  formatPreviewCtaBlockedCopy,
  formatPreviewEventStatusBadge,
  formatPreviewPriceHeadline,
  formatTimeLimitMinutes,
  formatTotalPriceLabel,
  getPreviewStartingActivePriceCents,
  resolvePreviewModalityCapacityBadgeState,
  resolveSortedSafePreviewMediaList,
  type ProEventPreviewDataClient,
} from "./pro-events-format";

export interface ProEventPublicPreviewProps {
  readonly eventId: string;
  readonly preview: ProEventPreviewDataClient;
  readonly hadInvalidView?: boolean;
}

/**
 * Athlete-facing public preview strictly consuming ProEventPreviewDataClient
 * (zero privateOps, zero organizationId/organization.id, zero publishChecklist, zero maps/GPX).
 */
export function ProEventPublicPreview({
  eventId,
  preview,
  hadInvalidView = false,
}: ProEventPublicPreviewProps) {
  const statusBadge = formatPreviewEventStatusBadge(preview.status);
  const safeMedia = resolveSortedSafePreviewMediaList(preview.media);
  const primaryMedia = safeMedia[0];
  const extraMedia = safeMedia.slice(1);
  const isOpenForSpots = preview.status === "PUBLISHED" || preview.status === "DRAFT";
  const showPublicLink = preview.status !== "DRAFT" && preview.slug.trim().length > 0;
  const ctaBlockedCopy = formatPreviewCtaBlockedCopy(preview.status);
  const startingPriceCents = getPreviewStartingActivePriceCents(preview.modalities);
  const priceHeadline = formatPreviewPriceHeadline(startingPriceCents);

  const regulationText =
    preview.regulationSummary && preview.regulationSummary.trim().length > 0
      ? preview.regulationSummary
      : "La organización aún no ha añadido un resumen del reglamento.";
  const cancellationText =
    preview.cancellationPolicySummary && preview.cancellationPolicySummary.trim().length > 0
      ? preview.cancellationPolicySummary
      : "Consulta la política de cancelación y devoluciones directamente con la organización.";
  const trimmedContactEmail = preview.publicContactEmail?.trim() ?? "";
  const hasPublicContactEmail = trimmedContactEmail.length > 0;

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
              {preview.modalities.map((mod) => {
                const capacityState = resolvePreviewModalityCapacityBadgeState(
                  preview.status,
                  mod.availabilityState,
                );
                return (
                  <li
                    key={mod.id}
                    className="flex flex-col gap-4 rounded-[var(--oak-radius-lg)] border-2 border-[var(--oak-border-control-default)] bg-[var(--oak-surface-raised)] p-5 shadow-[var(--oak-elevation-sm)]"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="flex flex-col gap-1.5">
                        <h3 className="oak-font-display m-0 text-[20px] leading-[1.25] font-semibold text-[var(--oak-text-brand)]">
                          {mod.name}
                        </h3>
                        <span className="inline-flex w-fit items-center rounded-[var(--oak-radius-full)] border border-[var(--oak-border-control-default)] bg-[var(--oak-surface-canvas)] px-2.5 py-0.5 text-[12px] font-semibold text-[var(--oak-text-brand)]">
                          Nivel {formatLevelLabel(mod.level)}
                        </span>
                      </div>
                      <CapacityBadge
                        state={capacityState}
                        remainingSpots={isOpenForSpots ? mod.remainingSpots : undefined}
                      />
                    </div>

                    <dl className="m-0 grid grid-cols-1 gap-3 border-t border-[var(--oak-border-divider-decorative)] pt-3 text-[14px] sm:grid-cols-2 lg:grid-cols-4">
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
                          Desnivel positivo
                        </dt>
                        <dd className="m-0 font-semibold text-[var(--oak-text-primary)]">
                          {formatElevationGain(mod.elevationGainMeters)}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[12px] font-semibold tracking-[0.06em] text-[var(--oak-text-brand)] uppercase">
                          Tiempo límite
                        </dt>
                        <dd className="m-0 font-semibold text-[var(--oak-text-primary)]">
                          {formatTimeLimitMinutes(mod.timeLimitMinutes)}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[12px] font-semibold tracking-[0.06em] text-[var(--oak-text-brand)] uppercase">
                          Plazas
                        </dt>
                        <dd className="m-0 font-semibold text-[var(--oak-text-primary)]">
                          {isOpenForSpots
                            ? `${String(mod.remainingSpots)} de ${String(mod.capacityLimit)}`
                            : `Cupo total: ${String(mod.capacityLimit)}`}
                        </dd>
                      </div>
                    </dl>

                    <div className="flex flex-col gap-1 rounded-[var(--oak-radius-md)] border border-[var(--oak-border-control-default)] bg-[var(--oak-surface-canvas)] p-4">
                      {mod.activePriceTier ? (
                        <>
                          <div className="flex flex-wrap items-baseline justify-between gap-2">
                            <span className="text-[12px] font-semibold tracking-[0.06em] text-[var(--oak-text-brand)] uppercase">
                              Tarifa activa · {mod.activePriceTier.label}
                            </span>
                            <span className="oak-font-display text-[20px] font-semibold text-[var(--oak-text-brand)]">
                              {formatTotalPriceLabel(mod.activePriceTier.totalCents)}
                            </span>
                          </div>
                          <p className="m-0 text-[14px] leading-[1.45] text-[var(--oak-text-primary)]">
                            Tarifa base: {formatEurCents(mod.activePriceTier.amountCents)} · Gastos
                            de gestión: {formatEurCents(mod.activePriceTier.managementFeeCents)}
                          </p>
                        </>
                      ) : (
                        <p className="m-0 text-[14px] leading-[1.45] font-medium text-[var(--oak-text-primary)]">
                          No hay ningún tramo de tarifa activo en este momento.
                        </p>
                      )}
                    </div>

                    <div className="flex flex-col gap-2">
                      <h4 className="m-0 text-[13px] font-semibold tracking-[0.06em] text-[var(--oak-text-brand)] uppercase">
                        Tramos de precio ({String(mod.priceTiers.length)})
                      </h4>
                      <ul className="m-0 flex list-none flex-col gap-2 p-0">
                        {mod.priceTiers.map((tier) => (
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
          className="flex flex-col gap-4 rounded-[var(--oak-radius-xl)] border-2 border-[var(--oak-border-control-strong)] bg-[var(--oak-surface-raised)] p-5 shadow-[var(--oak-elevation-md)] lg:sticky lg:top-24 lg:col-span-4"
        >
          <div className="flex flex-col gap-1 border-b border-[var(--oak-border-divider-decorative)] pb-4">
            <p className="m-0 text-[12px] font-semibold tracking-[0.06em] text-[var(--oak-text-brand)] uppercase">
              Inscripción
            </p>
            <p className="oak-font-display m-0 text-[28px] leading-[1.12] font-bold text-[var(--oak-text-brand)]">
              {priceHeadline}
            </p>
            <p className="m-0 text-[14px] leading-[1.45] text-[var(--oak-text-secondary)]">
              Cierre de inscripción: {formatEventDateMadrid(preview.registrationClosesAtUtc)}
            </p>
          </div>

          <p className="m-0 text-[14px] leading-[1.45] text-[var(--oak-text-primary)]">
            Contacto público:{" "}
            {hasPublicContactEmail ? (
              <span className="font-medium break-all">{trimmedContactEmail}</span>
            ) : (
              <span className="font-medium">Pendiente de indicar por la organización.</span>
            )}
          </p>

          <InlineAlert
            tone={ctaBlockedCopy.tone}
            title={ctaBlockedCopy.title}
            description={ctaBlockedCopy.description}
            liveMode="off"
          />

          <Button
            variant="primary"
            disabled={preview.interactiveCtaDisabledInPreview}
            aria-disabled={preview.interactiveCtaDisabledInPreview}
            disabledReason={ctaBlockedCopy.title}
            fullWidth
          >
            Inscripción no disponible
          </Button>

          {showPublicLink ? (
            <OakLink
              href={`/retos/${preview.slug}`}
              variant="return"
              surface="light"
              icon="action-chevron-right"
              className="w-full justify-center"
            >
              Ver ficha pública
            </OakLink>
          ) : null}
        </aside>
      </div>
    </div>
  );
}
