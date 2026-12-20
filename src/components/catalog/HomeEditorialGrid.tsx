"use client";

import type { PublicEventSummary } from "@/shared/contracts/catalog";
import { FavouritesCatalogGrid } from "./FavouritesCatalogGrid";

export interface HomeEditorialGridProps {
  readonly items: readonly PublicEventSummary[];
  readonly isAuthenticated?: boolean;
  readonly canManageFavourites?: boolean;
}

/**
 * Client wrapper rendering server-provided published events via shared FavouritesCatalogGrid without mock data.
 */
export function HomeEditorialGrid({
  items,
  isAuthenticated = false,
  canManageFavourites = false,
}: HomeEditorialGridProps) {
  return (
    <FavouritesCatalogGrid
      items={items}
      isAuthenticated={isAuthenticated}
      canManageFavourites={canManageFavourites}
      sessionReturnPath="/"
    />
  );
}
