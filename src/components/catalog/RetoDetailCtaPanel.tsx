"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { OakIcon } from "@/components/icons/OakIcons";
import { Button, FavouriteToggleButton } from "@/components/ui/Button";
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
  REGISTRATION_ADMIN_NOTICE_ES,
} from "./catalog-format";
import {
  buildSessionExpiredLoginHref,
  FAVOURITE_ADMIN_NOTICE_ES,
  FAVOURITE_CLOSED_EVENT_NOTE_ES,
  FAVOURITE_CLOSED_REMOVE_NOTE_ES,
  FAVOURITE_REMOVED_MESSAGE_ES,
  FAVOURITE_SAVED_MESSAGE_ES,
  FAVOURITES_PATH,
  hasPendingFavouriteIntentFlag,
  replaceCurrentUrlWithoutFavouriteIntent,
  toggleFavouriteRequest,
  type FavouriteFeedbackNotice,
} from "./favourites-client";

export interface RetoDetailCtaPanelProps {
  readonly detail: PublicEventDetail;
  readonly isAuthenticated?: boolean;
  readonly canManageFavourites?: boolean;
}

/**
 * Sticky desktop / stacked mobile registration and favourites CTA panel enforcing server-computed
 * canRegister, registrationBlockedReason and domain rule (PUT only on PUBLISHED, DELETE always allowed).
 */
export function RetoDetailCtaPanel({
  detail,
  isAuthenticated = false,
  canManageFavourites = false,
}: RetoDetailCtaPanelProps) {
  const router = useRouter();
  const [isFavourite, setIsFavourite] = useState(detail.isFavourite);
  const [isSaving, setIsSaving] = useState(false);
  const [feedback, setFeedback] = useState<FavouriteFeedbackNotice | null>(null);
  const inFlightRef = useRef(false);
  const handledIntentRef = useRef(false);

  const isPublished = detail.status === "PUBLISHED";
  const startingPriceCents = getStartingActivePriceCents(detail.modalities);
  const priceHeadline =
    startingPriceCents === null
      ? "Sin tramo activo"
      : startingPriceCents === 0
        ? "Gratuita (0,00 EUR)"
        : `Desde ${formatEurCents(startingPriceCents)}`;
  const blockedCopy = formatRegistrationBlockedCopy(detail.registrationBlockedReason);

  const executeToggle = useCallback(
    async (nextFavourite: boolean, previousFavourite: boolean) => {
      if (inFlightRef.current) {
        return;
      }

      inFlightRef.current = true;
      setIsSaving(true);
      setFeedback(null);
      setIsFavourite(nextFavourite);

      try {
        const result = await toggleFavouriteRequest(detail.id, nextFavourite);

        if (!result.ok) {
          setIsFavourite(previousFavourite);
          if (result.kind === "unauthorized") {
            router.push(buildSessionExpiredLoginHref(`/retos/${detail.slug}`));
            return;
          }
          setFeedback({
            tone: "danger",
            title: result.title,
            description: result.description,
          });
          return;
        }

        setIsFavourite(result.isFavourite);
        setFeedback({
          tone: "success",
          title: result.isFavourite ? FAVOURITE_SAVED_MESSAGE_ES : FAVOURITE_REMOVED_MESSAGE_ES,
          description: result.isFavourite
            ? "Puedes consultar todos tus retos guardados en Favoritos."
            : "El reto se ha eliminado de tu lista de favoritos.",
          showFavouritesLink: result.isFavourite,
        });
      } finally {
        inFlightRef.current = false;
        setIsSaving(false);
      }
    },
    [detail.id, detail.slug, router],
  );

  useEffect(() => {
    if (!canManageFavourites || handledIntentRef.current) {
      return;
    }
    if (!hasPendingFavouriteIntentFlag(window.location.search)) {
      return;
    }
    handledIntentRef.current = true;
    replaceCurrentUrlWithoutFavouriteIntent();

    if (detail.isFavourite) {
      queueMicrotask(() => {
        setFeedback({
          tone: "success",
          title: FAVOURITE_SAVED_MESSAGE_ES,
          description: "Puedes consultar todos tus retos guardados en Favoritos.",
          showFavouritesLink: true,
        });
      });
      return;
    }

    if (!isPublished) {
      queueMicrotask(() => {
        setFeedback({
          tone: "info",
          title: "No se pudo añadir a favoritos",
          description: FAVOURITE_CLOSED_EVENT_NOTE_ES,
        });
      });
      return;
    }

    queueMicrotask(() => {
      void executeToggle(true, false);
    });
  }, [canManageFavourites, detail.isFavourite, executeToggle, isPublished]);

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
        isAuthenticated && !canManageFavourites ? (
          <div className="flex flex-col gap-3">
            <InlineAlert
              tone="info"
              title="Inscripción no disponible para cuentas de administración"
              description={REGISTRATION_ADMIN_NOTICE_ES}
              liveMode="off"
            />
            <Button
              variant="primary"
              disabled
              fullWidth
              disabledReason="Reservado para deportistas y organizadores"
            >
              Inscripción no disponible
            </Button>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            <Link
              href={buildRetoRegisterHref(detail.id, isAuthenticated)}
              className="inline-flex min-h-[48px] w-full min-w-[48px] items-center justify-center gap-2 rounded-[var(--oak-radius-md)] border-2 border-[var(--oak-border-control-strong)] bg-[var(--oak-action-primary-bg)] px-4 py-2.5 text-[15px] leading-[1.35] font-semibold text-[var(--oak-action-primary-fg)] no-underline transition-colors duration-[var(--oak-motion-fast)] hover:shadow-[var(--oak-elevation-sm)]"
            >
              <span>Iniciar inscripción</span>
              <OakIcon name="action-chevron-right" size={16} />
            </Link>
            <p className="m-0 text-[14px] leading-[1.45] text-[var(--oak-text-primary)]">
              {isAuthenticated
                ? "El importe total y la disponibilidad se verifican siempre en servidor en euros durante los 4 pasos de la inscripción."
                : "Te pediremos iniciar sesión para continuar la inscripción de forma segura. El importe total se verifica siempre en servidor en euros."}
            </p>
          </div>
        )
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
        {feedback ? (
          <InlineAlert
            tone={feedback.tone}
            title={feedback.title}
            description={feedback.description}
            liveMode={feedback.tone === "danger" ? "assertive" : "polite"}
            onDismiss={() => setFeedback(null)}
            action={
              feedback.showFavouritesLink ? (
                <OakLink href={FAVOURITES_PATH} variant="return" icon="fav-saved">
                  Ver mis favoritos
                </OakLink>
              ) : undefined
            }
          />
        ) : null}

        {isAuthenticated && !canManageFavourites ? (
          <p className="m-0 text-[13px] leading-[1.45] text-[var(--oak-text-primary)]">
            {FAVOURITE_ADMIN_NOTICE_ES}
          </p>
        ) : !isPublished && !isFavourite ? (
          <p className="m-0 text-[13px] leading-[1.45] text-[var(--oak-text-primary)]">
            {FAVOURITE_CLOSED_EVENT_NOTE_ES}
          </p>
        ) : canManageFavourites ? (
          <>
            <FavouriteToggleButton
              eventTitle={detail.title}
              pressed={isFavourite}
              loading={isSaving}
              onToggle={() => {
                void executeToggle(!isFavourite, isFavourite);
              }}
              className="w-full justify-center"
            />
            <p className="m-0 text-[12px] leading-[1.4] text-[var(--oak-text-secondary)]">
              {!isPublished && isFavourite
                ? FAVOURITE_CLOSED_REMOVE_NOTE_ES
                : isFavourite
                  ? "Este reto está guardado en tu lista privada de favoritos."
                  : "Guarda este reto para tenerlo a mano en tu lista de favoritos."}
            </p>
          </>
        ) : (
          <>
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
          </>
        )}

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
