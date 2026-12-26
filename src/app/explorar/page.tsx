import type { Metadata } from "next";
import {
  buildActiveFilterChips,
  buildExplorarHref,
  buildExplorarQueryString,
  buildExploreLoginHref,
  EXPLORAR_PAGE_DESCRIPTION,
  EXPLORAR_PAGE_TITLE,
  ExplorarActiveFilters,
  ExplorarFilterPanel,
  ExplorarPagination,
  ExplorarResultsGrid,
  FavouritesIntentHandler,
  HomeFooter,
  HomeHeader,
  parseExplorarSearchParams,
  toRawCatalogSearchInput,
  type ExplorarRawSearchParams,
} from "@/components/catalog";
import {
  deriveCatalogViewerState,
  resolveCatalogSsrActor,
} from "@/components/catalog/catalog-ssr-actor";
import { OakIcon } from "@/components/icons/OakIcons";
import { MobileBottomNav } from "@/components/ui/AppNavigation";
import { InlineAlert } from "@/components/ui/InlineAlert";
import { OakLink } from "@/components/ui/OakLink";
import { StateShell } from "@/components/ui/StateShell";
import {
  createPgCatalogRepository,
  getDefaultCatalogRateLimiter,
  searchPublishedEvents,
} from "@/modules/catalog";
import { createAnonymousActorContext, type ActorContext } from "@/modules/identity";
import type { PublicCatalogSearchQuery, PublicEventSummary } from "@/shared/contracts/catalog";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: EXPLORAR_PAGE_TITLE,
  description: EXPLORAR_PAGE_DESCRIPTION,
};

export interface ExplorarPageProps {
  readonly searchParams?: Promise<ExplorarRawSearchParams>;
}

export type ExplorarCatalogLoadResult =
  | {
      readonly status: "ready";
      readonly items: readonly PublicEventSummary[];
      readonly totalItems: number;
      readonly totalPages: number;
      readonly pagina: number;
    }
  | {
      readonly status: "empty";
      readonly items: readonly [];
      readonly totalItems: number;
      readonly totalPages: number;
      readonly pagina: number;
    }
  | {
      readonly status: "error";
      readonly items: readonly [];
      readonly totalItems: 0;
      readonly totalPages: 0;
      readonly pagina: 1;
    };

/**
 * Loads filtered published events via catalog application facade without leaking database or stack details.
 */
export async function loadExplorarCatalog(
  query: PublicCatalogSearchQuery,
  actor: ActorContext = createAnonymousActorContext(),
): Promise<ExplorarCatalogLoadResult> {
  try {
    const response = await searchPublishedEvents(toRawCatalogSearchInput(query), {
      actor,
      catalogRepository: createPgCatalogRepository(),
      rateLimiter: getDefaultCatalogRateLimiter(),
      clientIp: "ssr-explorar",
      correlationId: globalThis.crypto.randomUUID(),
      nowUtc: new Date(),
      enforceRateLimit: false,
    });

    if (response.items.length === 0) {
      return {
        status: "empty",
        items: [],
        totalItems: response.totalItems,
        totalPages: response.totalPages,
        pagina: response.pagina,
      };
    }

    return {
      status: "ready",
      items: response.items,
      totalItems: response.totalItems,
      totalPages: response.totalPages,
      pagina: response.pagina,
    };
  } catch {
    return {
      status: "error",
      items: [],
      totalItems: 0,
      totalPages: 0,
      pagina: 1,
    };
  }
}

export default async function ExplorarPage({ searchParams }: ExplorarPageProps) {
  const rawParams = searchParams ? await searchParams : {};
  const parsed = parseExplorarSearchParams(rawParams);
  const currentQueryString = buildExplorarQueryString(parsed.filters);
  const currentHref = buildExplorarHref(parsed.filters);
  const loginHref = buildExploreLoginHref(currentQueryString);
  const activeChips = buildActiveFilterChips(parsed.filters);
  const actor = await resolveCatalogSsrActor();
  const viewer = deriveCatalogViewerState(actor);
  const catalogResult = await loadExplorarCatalog(parsed.query, actor);
  const hasActiveFilters = activeChips.length > 0;
  const isOutOfRangePage =
    catalogResult.status === "empty" &&
    catalogResult.totalItems > 0 &&
    catalogResult.pagina > catalogResult.totalPages;

  return (
    <div className="flex min-h-screen flex-col">
      <HomeHeader
        activeNav="explore"
        loginHref={loginHref}
        isAuthenticated={viewer.isAuthenticated}
        canManageFavourites={viewer.canManageFavourites}
      />

      <main
        id="contenido-principal"
        tabIndex={-1}
        className="mx-auto flex w-full max-w-[var(--oak-container-max-width)] flex-1 flex-col gap-6 px-4 py-6 sm:px-6 md:px-8 md:py-8"
      >
        <nav aria-label="Ruta de migas de pan">
          <ol className="m-0 flex list-none flex-wrap items-center gap-1 p-0 text-[14px]">
            <li className="inline-flex items-center">
              <OakLink href="/" variant="nav" surface="light">
                Inicio
              </OakLink>
            </li>
            <li className="inline-flex items-center gap-1">
              <OakIcon
                name="action-chevron-right"
                size={16}
                className="text-[var(--oak-text-brand)]"
              />
              <span
                aria-current="page"
                className="px-2 font-semibold text-[var(--oak-text-primary)]"
              >
                Explorar
              </span>
            </li>
          </ol>
        </nav>

        <header className="flex flex-col gap-2">
          <h1 className="oak-font-display m-0 text-[clamp(28px,4vw,44px)] leading-[1.08] font-bold tracking-[-0.025em] text-[var(--oak-text-brand)]">
            Explorar retos en la Comunidad de Madrid
          </h1>
          <p className="m-0 max-w-3xl text-[16px] leading-[1.55] text-[var(--oak-text-primary)]">
            Combina búsqueda, disciplina, municipio, fechas, distancia y nivel con ordenación
            determinista. Horarios mostrados en Europe/Madrid e importes totales en EUR.
          </p>
        </header>

        {parsed.hadInvalidFilters ? (
          <InlineAlert
            tone="warning"
            title="Se han restablecido filtros no válidos"
            description={parsed.warningMessages.join(" ")}
            liveMode="polite"
            action={
              <OakLink href="/explorar" variant="return" icon="action-close">
                Ver catálogo sin filtros
              </OakLink>
            }
          />
        ) : null}

        <ExplorarFilterPanel
          filters={parsed.filters}
          activeFilterCount={activeChips.length}
          canonicalQueryKey={currentQueryString}
        />

        <ExplorarActiveFilters
          totalItems={catalogResult.totalItems}
          filters={parsed.filters}
          chips={activeChips}
        />

        <section aria-labelledby="explorar-resultados-heading" className="flex flex-col gap-6">
          {catalogResult.status === "ready" ? (
            <>
              <h2
                id="explorar-resultados-heading"
                className="oak-font-display m-0 text-[24px] leading-[1.2] font-semibold text-[var(--oak-text-brand)]"
              >
                Retos abiertos encontrados
              </h2>
              <ExplorarResultsGrid
                items={catalogResult.items}
                returnQueryString={currentQueryString}
                isAuthenticated={viewer.isAuthenticated}
                canManageFavourites={viewer.canManageFavourites}
              />
              <ExplorarPagination
                filters={parsed.filters}
                pagina={catalogResult.pagina}
                totalPages={catalogResult.totalPages}
              />
            </>
          ) : catalogResult.status === "empty" ? (
            <>
              {viewer.canManageFavourites ? (
                <FavouritesIntentHandler
                  canManageFavourites={viewer.canManageFavourites}
                  sessionReturnPath={currentHref}
                />
              ) : null}
              {isOutOfRangePage ? (
                <StateShell
                  kind="filtered-empty"
                  asPageShell={false}
                  title={`No hay resultados en la página ${String(catalogResult.pagina)}`}
                  description="La página solicitada supera el total de páginas disponibles para los filtros actuales. Vuelve a la primera página para ver todos los retos coincidentes."
                  primaryHref={buildExplorarHref(parsed.filters, 1)}
                  primaryLabel="Volver a la primera página"
                  secondaryHref="/explorar"
                  secondaryLabel="Limpiar filtros"
                />
              ) : hasActiveFilters ? (
                <StateShell
                  kind="filtered-empty"
                  asPageShell={false}
                  title="No hay retos que coincidan con tus filtros"
                  description="Prueba a ampliar el rango de fechas, la distancia o el municipio, o limpia los filtros activos para consultar todo el catálogo abierto en Madrid."
                  primaryHref="/explorar"
                  primaryLabel="Limpiar filtros"
                  secondaryHref="/"
                  secondaryLabel="Volver al inicio"
                />
              ) : (
                <StateShell
                  kind="empty"
                  asPageShell={false}
                  title="Aún no hay retos abiertos publicados"
                  description="Estamos preparando las próximas pruebas de trail y running en la Comunidad de Madrid. Puedes volver al inicio o crear tu cuenta para volver más adelante."
                  primaryHref="/"
                  primaryLabel="Ir al inicio"
                  secondaryHref="/registro"
                  secondaryLabel="Crear cuenta"
                />
              )}
            </>
          ) : (
            <>
              {viewer.canManageFavourites ? (
                <FavouritesIntentHandler
                  canManageFavourites={viewer.canManageFavourites}
                  sessionReturnPath={currentHref}
                />
              ) : null}
              <StateShell
                kind="error"
                asPageShell={false}
                title="No hemos podido cargar el catálogo de retos"
                description="El servicio de búsqueda no está disponible temporalmente. Puedes reintentar la consulta o volver al inicio en unos momentos."
                primaryHref={currentHref}
                primaryLabel="Reintentar consulta"
                secondaryHref="/"
                secondaryLabel="Ir al inicio"
              />
            </>
          )}
        </section>
      </main>

      <HomeFooter loginHref={loginHref} />
      <MobileBottomNav currentPath="/explorar" />
    </div>
  );
}
