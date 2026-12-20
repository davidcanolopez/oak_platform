"use client";

import { useRouter } from "next/navigation";
import { EventCard } from "@/components/ui/EventCard";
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

export interface ExplorarResultsGridProps {
  readonly items: readonly PublicEventSummary[];
  readonly returnQueryString: string;
}

/**
 * Client wrapper rendering filtered catalog events via EventCard while preserving /explorar query context for favourite login redirects.
 */
export function ExplorarResultsGrid({ items, returnQueryString }: ExplorarResultsGridProps) {
  const router = useRouter();

  return (
    <div className="grid grid-cols-1 gap-6 md:grid-cols-2 xl:grid-cols-3">
      {items.map((item) => {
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
            distanceLabel={formatDistanceRangeLabel(item.minDistanceMeters, item.maxDistanceMeters)}
            elevationLabel={null}
            levelLabel={formatLevelsLabel(item.levels)}
            startingPriceCents={item.minTotalCents}
            capacityState={deriveCapacityState(item.totalRemainingSpots)}
            remainingSpots={item.totalRemainingSpots}
            imageSrc={imageSrc}
            imageAlt={imageAlt}
            isFavourite={item.isFavourite}
            requiresAuthForFavourite={true}
            onToggleFavourite={() => {
              router.push(buildFavouriteAuthReturnHref(item.id, returnQueryString));
            }}
          />
        );
      })}
    </div>
  );
}
