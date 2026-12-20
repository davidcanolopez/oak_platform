import Link from "next/link";
import { OakIcon } from "@/components/icons/OakIcons";
import { Button } from "@/components/ui/Button";
import { InlineAlert } from "@/components/ui/InlineAlert";
import { OakLink } from "@/components/ui/OakLink";
import { formatEurCents } from "@/components/ui/PriceSummary";
import type { PublicEventDetail } from "@/shared/contracts/catalog";
import {
  buildRetoFavouriteAuthReturnHref,
  buildRetoRegisterHref,
  formatEventDateMadrid,
  formatRegistrationBlockedCopy,
  getStartingActivePriceCents,
} from "./catalog-format";

export interface RetoDetailCtaPanelProps {
  readonly detail: PublicEventDetail;
}

/**
 * Sticky desktop / stacked mobile registration CTA panel enforcing server-computed canRegister and registrationBlockedReason.
 */
export function RetoDetailCtaPanel({ detail }: RetoDetailCtaPanelProps) {
  const startingPriceCents = getStartingActivePriceCents(detail.modalities);
  const priceHeadline =
    startingPriceCents === null
      ? "Sin tramo activo"
      : startingPriceCents === 0
        ? "Gratuita (0,00 EUR)"
        : `Desde ${formatEurCents(startingPriceCents)}`;
  const blockedCopy = formatRegistrationBlockedCopy(detail.registrationBlockedReason);

  return (
    <aside
      aria-labelledby="reto-inscripcion-heading"
      className="flex flex-col gap-4 rounded-[var(--oak-radius-xl)] border-2 border-[var(--oak-border-control-strong)] bg-[var(--oak-surface-raised)] p-5 shadow-[var(--oak-elevation-md)] lg:sticky lg:top-24"
    >
      <div className="flex flex-col gap-1 border-b border-[var(--oak-border-divider-decorative)] pb-4">
        <span className="text-[12px] font-semibold tracking-[0.08em] text-[var(--oak-text-secondary)] uppercase">
          Inscripción
        </span>
        <h2
          id="reto-inscripcion-heading"
          className="oak-font-display m-0 text-[26px] leading-[1.15] font-bold text-[var(--oak-text-brand)]"
        >
          {priceHeadline}
        </h2>
        <p className="m-0 text-[14px] leading-[1.45] text-[var(--oak-text-secondary)]">
          Cierre de inscripción: {formatEventDateMadrid(detail.registrationClosesAtUtc)}
        </p>
      </div>

      {detail.canRegister ? (
        <div className="flex flex-col gap-3">
          <Link
            href={buildRetoRegisterHref(detail.slug)}
            className="inline-flex min-h-[48px] w-full min-w-[48px] items-center justify-center gap-2 rounded-[var(--oak-radius-md)] border-2 border-[var(--oak-border-control-strong)] bg-[var(--oak-action-primary-bg)] px-4 py-2.5 text-[15px] leading-[1.35] font-semibold text-[var(--oak-action-primary-fg)] no-underline transition-colors duration-[var(--oak-motion-fast)] hover:shadow-[var(--oak-elevation-sm)]"
          >
            <span>Iniciar inscripción</span>
            <OakIcon name="action-chevron-right" size={16} />
          </Link>
          <p className="m-0 text-[14px] leading-[1.45] text-[var(--oak-text-primary)]">
            Te pediremos iniciar sesión para continuar la inscripción de forma segura. El importe
            total se verifica siempre en servidor en euros.
          </p>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <InlineAlert
            tone={blockedCopy.tone}
            title={blockedCopy.title}
            description={blockedCopy.description}
            liveMode="off"
          />
          <Button variant="primary" disabled fullWidth disabledReason={blockedCopy.title}>
            Inscripción no disponible
          </Button>
        </div>
      )}

      <div className="flex flex-col gap-2 border-t border-[var(--oak-border-divider-decorative)] pt-4">
        <OakLink
          href={buildRetoFavouriteAuthReturnHref(detail.slug)}
          variant="return"
          icon="fav-outline"
          className="w-full justify-center"
        >
          Guardar reto
        </OakLink>
        <p className="m-0 text-[12px] leading-[1.4] text-[var(--oak-text-secondary)]">
          Inicia sesión para guardar este reto y volver aquí automáticamente.
        </p>
        <OakLink
          href="/explorar"
          variant="return"
          icon="nav-explore"
          className="w-full justify-center"
        >
          Explorar otros retos
        </OakLink>
      </div>
    </aside>
  );
}
