"use client";

import type { PublicEventSummary } from "@/shared/contracts/catalog";
import { buildCurrentExploreReturnPath } from "./favourites-client";
import { FavouritesCatalogGrid } from "./FavouritesCatalogGrid";

export interface ExplorarResultsGridProps {
  readonly items: readonly PublicEventSummary[];
  readonly returnQueryString: string;
  readonly isAuthenticated?: boolean;
  readonly canManageFavourites?: boolean;
}

/**
 * Client wrapper rendering filtered catalog events via shared FavouritesCatalogGrid while preserving /explorar query context.
 */
export function ExplorarResultsGrid({
  items,
  returnQueryString,
  isAuthenticated = false,
  canManageFavourites = false,
}: ExplorarResultsGridProps) {
  return (
    <FavouritesCatalogGrid
      items={items}
      isAuthenticated={isAuthenticated}
      canManageFavourites={canManageFavourites}
      returnQueryString={returnQueryString}
      sessionReturnPath={buildCurrentExploreReturnPath(returnQueryString)}
    />
  );
}
