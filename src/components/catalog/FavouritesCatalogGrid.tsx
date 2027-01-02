"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { EventCard } from "@/components/ui/EventCard";
import { InlineAlert } from "@/components/ui/InlineAlert";
import { OakLink } from "@/components/ui/OakLink";
import type { PublicEventSummary } from "@/shared/contracts/catalog";
import {
  buildFavouriteAuthReturnHref,
  deriveCapacityState,
  formatDisciplineLabel,
  formatDistanceRangeLabel,
  formatEventDateMadrid,
  formatLevelsLabel,
  resolveSafeEventImageSrc,
} from "./catalog-format";
import {
  buildSessionExpiredLoginHref,
  FAVOURITE_ADMIN_NOTICE_ES,
  FAVOURITE_REMOVED_MESSAGE_ES,
  FAVOURITE_SAVED_MESSAGE_ES,
  FAVOURITES_PATH,
  readPendingFavouriteEventIdFromSearch,
  replaceCurrentUrlWithoutFavouriteIntent,
  toggleFavouriteRequest,
  type FavouriteFeedbackNotice,
} from "./favourites-client";

export interface FavouritesIntentHandlerProps {
  readonly canManageFavourites: boolean;
  readonly sessionReturnPath: string;
}

/**
 * Handles post-login ?intent=fav&eventId=<uuid> auto-save on catalog views where the target event is not visible in the current grid.
 */
export function FavouritesIntentHandler({
  canManageFavourites,
  sessionReturnPath,
}: FavouritesIntentHandlerProps) {
  const router = useRouter();
  const handledIntentRef = useRef<string | null>(null);
  const [feedback, setFeedback] = useState<FavouriteFeedbackNotice | null>(null);

  useEffect(() => {
    if (!canManageFavourites) {
      return;
    }
    const pendingEventId = readPendingFavouriteEventIdFromSearch(window.location.search);
    if (!pendingEventId || handledIntentRef.current === pendingEventId) {
      return;
    }
    handledIntentRef.current = pendingEventId;
    replaceCurrentUrlWithoutFavouriteIntent();

    void toggleFavouriteRequest(pendingEventId, true).then((result) => {
      if (!result.ok) {
        if (result.kind === "unauthorized") {
          router.push(buildSessionExpiredLoginHref(sessionReturnPath));
          return;
        }
        setFeedback({
          tone: "danger",
          title: result.title,
          description: result.description,
        });
        return;
      }
      setFeedback({
        tone: "success",
        title: FAVOURITE_SAVED_MESSAGE_ES,
        description: "Puedes consultar todos tus retos guardados en Favoritos.",
        showFavouritesLink: true,
      });
    });
  }, [canManageFavourites, router, sessionReturnPath]);

  if (!feedback) {
    return null;
  }

  return (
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
  );
}

export interface FavouritesCatalogGridProps {
  readonly items: readonly PublicEventSummary[];
  readonly isAuthenticated?: boolean;
  readonly canManageFavourites?: boolean;
  readonly returnQueryString?: string;
  readonly sessionReturnPath: string;
}

/**
 * Interactive event grid shared by / and /explorar handling anonymous login redirect,
 * authenticated idempotent PUT/DELETE toggles with rollback, and post-login ?intent=fav auto-save.
 */
export function FavouritesCatalogGrid({
  items,
  isAuthenticated = false,
  canManageFavourites = false,
  returnQueryString,
  sessionReturnPath,
}: FavouritesCatalogGridProps) {
  const router = useRouter();
  const [favouriteOverrides, setFavouriteOverrides] = useState<ReadonlyMap<string, boolean>>(
    () => new Map(),
  );
  const [inFlightIds, setInFlightIds] = useState<ReadonlySet<string>>(() => new Set());
  const [feedback, setFeedback] = useState<FavouriteFeedbackNotice | null>(null);
  const inFlightRef = useRef<Set<string>>(new Set());
  const handledIntentRef = useRef<string | null>(null);

  const routerRef = useRef(router);
  useEffect(() => {
    routerRef.current = router;
  }, [router]);

  const sessionReturnPathRef = useRef(sessionReturnPath);
  useEffect(() => {
    sessionReturnPathRef.current = sessionReturnPath;
  }, [sessionReturnPath]);

  const setOverride = useCallback((eventId: string, value: boolean) => {
    setFavouriteOverrides((prev) => {
      const next = new Map(prev);
      next.set(eventId, value);
      return next;
    });
  }, []);

  const executeToggle = useCallback(
    async (eventId: string, nextFavourite: boolean, previousFavourite: boolean | undefined) => {
      if (inFlightRef.current.has(eventId)) {
        return;
      }

      inFlightRef.current.add(eventId);
      setInFlightIds(new Set(inFlightRef.current));
      setFeedback(null);

      if (previousFavourite !== undefined) {
        setOverride(eventId, nextFavourite);
      }

      try {
        const result = await toggleFavouriteRequest(eventId, nextFavourite);

        if (!result.ok) {
          if (previousFavourite !== undefined) {
            setOverride(eventId, previousFavourite);
          }
          if (result.kind === "unauthorized") {
            routerRef.current.push(buildSessionExpiredLoginHref(sessionReturnPathRef.current));
            return;
          }
          setFeedback({
            tone: "danger",
            title: result.title,
            description: result.description,
          });
          return;
        }

        if (previousFavourite !== undefined) {
          setOverride(eventId, result.isFavourite);
        }

        setFeedback({
          tone: "success",
          title: result.isFavourite ? FAVOURITE_SAVED_MESSAGE_ES : FAVOURITE_REMOVED_MESSAGE_ES,
          description: result.isFavourite
            ? "Puedes consultar todos tus retos guardados en Favoritos."
            : "El reto se ha quitado de tu lista de favoritos.",
          showFavouritesLink: result.isFavourite,
        });
      } finally {
        inFlightRef.current.delete(eventId);
        setInFlightIds(new Set(inFlightRef.current));
      }
    },
    [setOverride],
  );

  useEffect(() => {
    if (!canManageFavourites) {
      return;
    }
    const pendingEventId = readPendingFavouriteEventIdFromSearch(window.location.search);
    if (!pendingEventId || handledIntentRef.current === pendingEventId) {
      return;
    }
    handledIntentRef.current = pendingEventId;
    replaceCurrentUrlWithoutFavouriteIntent();

    const matchedItem = items.find((item) => item.id.toLowerCase() === pendingEventId);
    if (matchedItem?.isFavourite) {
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

    queueMicrotask(() => {
      void executeToggle(pendingEventId, true, matchedItem ? matchedItem.isFavourite : undefined);
    });
  }, [canManageFavourites, executeToggle, items]);

  return (
    <div className="flex flex-col gap-4">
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

      <div className="grid grid-cols-1 gap-6 md:grid-cols-2 xl:grid-cols-3">
        {items.map((item) => {
          const imageSrc = resolveSafeEventImageSrc(item.thumbnailMedia?.storagePath);
          const imageAlt =
            imageSrc && item.thumbnailMedia && !item.thumbnailMedia.isDecorative
              ? item.thumbnailMedia.altText
              : undefined;
          const isFavourite = favouriteOverrides.has(item.id)
            ? Boolean(favouriteOverrides.get(item.id))
            : item.isFavourite;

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
              isFavourite={isFavourite}
              favouriteLoading={inFlightIds.has(item.id)}
              requiresAuthForFavourite={!isAuthenticated}
              onToggleFavourite={() => {
                if (!isAuthenticated) {
                  router.push(buildFavouriteAuthReturnHref(item.id, returnQueryString));
                  return;
                }
                if (!canManageFavourites) {
                  setFeedback({
                    tone: "info",
                    title: "Favoritos no disponibles para este rol",
                    description: FAVOURITE_ADMIN_NOTICE_ES,
                  });
                  return;
                }
                void executeToggle(item.id, !isFavourite, isFavourite);
              }}
            />
          );
        })}
      </div>
    </div>
  );
}
