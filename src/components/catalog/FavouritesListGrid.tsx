"use client";

import { useRouter } from "next/navigation";
import { useCallback, useRef, useState } from "react";
import { EventCard } from "@/components/ui/EventCard";
import { InlineAlert } from "@/components/ui/InlineAlert";
import { StateShell } from "@/components/ui/StateShell";
import type { PublicEventSummary } from "@/shared/contracts/catalog";
import {
  deriveCapacityState,
  formatDisciplineLabel,
  formatDistanceRangeLabel,
  formatEventDateMadrid,
  formatLevelsLabel,
  resolveSafeEventImageSrc,
} from "./catalog-format";
import {
  buildFavouritesPageHref,
  buildSessionExpiredLoginHref,
  FAVOURITE_REMOVED_MESSAGE_ES,
  FAVOURITES_PATH,
  toggleFavouriteRequest,
  type FavouriteFeedbackNotice,
} from "./favourites-client";

export interface FavouritesListGridProps {
  readonly items: readonly PublicEventSummary[];
  readonly totalItems: number;
  readonly pagina: number;
}

/**
 * Private list grid for /mis-retos/favoritos allowing idempotent DELETE removal with live feedback and empty fallback.
 */
export function FavouritesListGrid({ items, totalItems, pagina }: FavouritesListGridProps) {
  const router = useRouter();
  const [visibleItems, setVisibleItems] = useState<readonly PublicEventSummary[]>(items);
  const [removedCount, setRemovedCount] = useState(0);
  const [inFlightIds, setInFlightIds] = useState<ReadonlySet<string>>(() => new Set());
  const [feedback, setFeedback] = useState<FavouriteFeedbackNotice | null>(null);
  const inFlightRef = useRef<Set<string>>(new Set());

  const remainingTotal = Math.max(0, totalItems - removedCount);
  const currentHref = buildFavouritesPageHref(pagina);

  const handleRemove = useCallback(
    async (eventId: string) => {
      if (inFlightRef.current.has(eventId)) {
        return;
      }

      inFlightRef.current.add(eventId);
      setInFlightIds(new Set(inFlightRef.current));
      setFeedback(null);

      try {
        const result = await toggleFavouriteRequest(eventId, false);

        if (!result.ok) {
          if (result.kind === "unauthorized") {
            router.push(buildSessionExpiredLoginHref(currentHref));
            return;
          }
          setFeedback({
            tone: "danger",
            title: result.title,
            description: result.description,
          });
          return;
        }

        setVisibleItems((prev) => prev.filter((item) => item.id !== eventId));
        setRemovedCount((prev) => prev + 1);
        setFeedback({
          tone: "success",
          title: FAVOURITE_REMOVED_MESSAGE_ES,
          description: "El reto se ha eliminado de tu lista privada de favoritos.",
        });
      } finally {
        inFlightRef.current.delete(eventId);
        setInFlightIds(new Set(inFlightRef.current));
      }
    },
    [currentHref, router],
  );

  const countText =
    remainingTotal === 0
      ? "0 retos guardados"
      : remainingTotal === 1
        ? "1 reto guardado"
        : `${String(remainingTotal)} retos guardados`;

  return (
    <div className="flex flex-col gap-5">
      <p
        role="status"
        aria-live="polite"
        className="m-0 text-[14px] leading-[1.45] font-medium text-[var(--oak-text-primary)]"
      >
        {countText}
      </p>

      {feedback ? (
        <InlineAlert
          tone={feedback.tone}
          title={feedback.title}
          description={feedback.description}
          liveMode={feedback.tone === "danger" ? "assertive" : "polite"}
          onDismiss={() => setFeedback(null)}
        />
      ) : null}

      {visibleItems.length === 0 ? (
        remainingTotal > 0 ? (
          <StateShell
            kind="filtered-empty"
            asPageShell={false}
            title="Has quitado todos los retos de esta página"
            description="Todavía tienes otros retos guardados en tu lista de favoritos. Vuelve a la primera página para consultarlos."
            primaryHref={FAVOURITES_PATH}
            primaryLabel="Ver favoritos restantes"
            secondaryHref="/explorar"
            secondaryLabel="Explorar retos"
          />
        ) : (
          <StateShell
            kind="empty"
            asPageShell={false}
            title="Todavía no tienes retos favoritos"
            description="Explora pruebas de trail y running en la Comunidad de Madrid y guarda tus favoritas para decidir con calma."
            primaryHref="/explorar"
            primaryLabel="Explorar retos"
            secondaryHref="/"
            secondaryLabel="Ir al inicio"
          />
        )
      ) : (
        <div className="grid grid-cols-1 gap-6 md:grid-cols-2 xl:grid-cols-3">
          {visibleItems.map((item) => {
            const imageSrc = resolveSafeEventImageSrc(item.thumbnailMedia?.storagePath);
            const imageAlt =
              imageSrc && item.thumbnailMedia && !item.thumbnailMedia.isDecorative
                ? item.thumbnailMedia.altText
                : undefined;

            return (
              <EventCard
                key={item.id}
                slug={item.slug}
                title={item.title}
                disciplineLabel={formatDisciplineLabel(item.discipline)}
                startsAtLabel={formatEventDateMadrid(item.startsAtUtc)}
                municipality={item.municipality}
                distanceLabel={formatDistanceRangeLabel(
                  item.minDistanceMeters,
                  item.maxDistanceMeters,
                )}
                elevationLabel={null}
                levelLabel={formatLevelsLabel(item.levels)}
                startingPriceCents={item.minTotalCents}
                capacityState={deriveCapacityState(item.totalRemainingSpots)}
                remainingSpots={item.totalRemainingSpots}
                imageSrc={imageSrc}
                imageAlt={imageAlt}
                isFavourite={true}
                favouriteLoading={inFlightIds.has(item.id)}
                requiresAuthForFavourite={false}
                onToggleFavourite={() => {
                  void handleRemove(item.id);
                }}
              />
            );
          })}
        </div>
      )}
    </div>
  );
}
