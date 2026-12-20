import type { Metadata } from "next";
import { redirect } from "next/navigation";
import {
  buildFavouritesPageHref,
  FAVOURITE_ADMIN_NOTICE_ES,
  FAVOURITES_LOGIN_REQUIRED_HREF,
  FAVOURITES_PAGE_DESCRIPTION,
  FAVOURITES_PAGE_TITLE,
  FAVOURITES_PATH,
  FavouritesListGrid,
  FavouritesPagination,
  HomeFooter,
  HomeHeader,
} from "@/components/catalog";
import {
  deriveCatalogViewerState,
  resolveCatalogSsrActor,
} from "@/components/catalog/catalog-ssr-actor";
import { OakIcon } from "@/components/icons/OakIcons";
import { MobileBottomNav, SubNavTabs } from "@/components/ui/AppNavigation";
import { InlineAlert } from "@/components/ui/InlineAlert";
import { OakLink } from "@/components/ui/OakLink";
import { StateShell } from "@/components/ui/StateShell";
import {
  createPgCatalogRepository,
  DEFAULT_CATALOG_PAGE,
  DEFAULT_CATALOG_PAGE_SIZE,
  getDefaultCatalogRateLimiter,
  listMyFavourites,
  MAX_CATALOG_PAGE,
  parseStrictPositiveInteger,
} from "@/modules/catalog";
import type { ActorContext } from "@/modules/identity";
import type { PublicEventSummary } from "@/shared/contracts/catalog";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: FAVOURITES_PAGE_TITLE,
  description: FAVOURITES_PAGE_DESCRIPTION,
};

export interface FavouritesPageProps {
  readonly searchParams?: Promise<Readonly<Record<string, string | string[] | undefined>>>;
}

export type FavouritesLoadResult =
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

function parseFavouritesPageParam(
  rawParams: Readonly<Record<string, string | string[] | undefined>>,
): { readonly pagina: number; readonly hadInvalidPage: boolean } {
  const rawPage = rawParams.pagina;
  if (rawPage === undefined) {
    return { pagina: DEFAULT_CATALOG_PAGE, hadInvalidPage: false };
  }
  if (typeof rawPage !== "string") {
    return { pagina: DEFAULT_CATALOG_PAGE, hadInvalidPage: true };
  }
  const trimmed = rawPage.trim();
  if (trimmed.length === 0) {
    return { pagina: DEFAULT_CATALOG_PAGE, hadInvalidPage: false };
  }
  const parsed = parseStrictPositiveInteger(trimmed);
  if (parsed === null || parsed > MAX_CATALOG_PAGE) {
    return { pagina: DEFAULT_CATALOG_PAGE, hadInvalidPage: true };
  }
  return { pagina: parsed, hadInvalidPage: false };
}

/**
 * Loads authenticated user's favourites via catalog application facade without exposing internal errors.
 */
export async function loadMyFavouritesSsr(
  actor: ActorContext,
  pagina: number,
): Promise<FavouritesLoadResult> {
  try {
    const response = await listMyFavourites(
      { pagina, pageSize: DEFAULT_CATALOG_PAGE_SIZE },
      {
        actor,
        catalogRepository: createPgCatalogRepository(),
        rateLimiter: getDefaultCatalogRateLimiter(),
        correlationId: globalThis.crypto.randomUUID(),
        nowUtc: new Date(),
        enforceRateLimit: false,
      },
    );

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

function FavouritesBreadcrumb() {
  return (
    <nav aria-label="Ruta de migas de pan">
      <ol className="m-0 flex list-none flex-wrap items-center gap-1 p-0 text-[14px]">
        <li className="inline-flex items-center">
          <OakLink href="/" variant="nav" surface="light">
            Inicio
          </OakLink>
        </li>
        <li className="inline-flex items-center gap-1">
          <OakIcon name="action-chevron-right" size={16} className="text-[var(--oak-text-brand)]" />
          <OakLink href="/mis-retos" variant="nav" surface="light">
            Mis retos
          </OakLink>
        </li>
        <li className="inline-flex items-center gap-1">
          <OakIcon name="action-chevron-right" size={16} className="text-[var(--oak-text-brand)]" />
          <span aria-current="page" className="px-2 font-semibold text-[var(--oak-text-primary)]">
            Favoritos
          </span>
        </li>
      </ol>
    </nav>
  );
}

export default async function MisRetosFavoritosPage({ searchParams }: FavouritesPageProps) {
  const actor = await resolveCatalogSsrActor();

  if (!actor.authenticated) {
    redirect(FAVOURITES_LOGIN_REQUIRED_HREF);
  }

  const viewer = deriveCatalogViewerState(actor);

  if (!viewer.canManageFavourites) {
    return (
      <div className="flex min-h-screen flex-col">
        <HomeHeader
          activeNav="favourites"
          isAuthenticated={viewer.isAuthenticated}
          canManageFavourites={viewer.canManageFavourites}
        />

        <main
          id="contenido-principal"
          tabIndex={-1}
          className="mx-auto flex w-full max-w-[var(--oak-container-max-width)] flex-1 flex-col gap-6 px-4 py-6 sm:px-6 md:px-8 md:py-8"
        >
          <FavouritesBreadcrumb />

          <h1 className="oak-font-display m-0 text-[clamp(28px,4vw,44px)] leading-[1.08] font-bold tracking-[-0.025em] text-[var(--oak-text-brand)]">
            Mis retos favoritos
          </h1>

          <StateShell
            kind="403"
            asPageShell={false}
            title="Acceso restringido"
            description={FAVOURITE_ADMIN_NOTICE_ES}
            primaryHref="/explorar"
            primaryLabel="Explorar retos"
            secondaryHref="/"
            secondaryLabel="Ir al inicio"
          />
        </main>

        <HomeFooter />
        <MobileBottomNav currentPath={FAVOURITES_PATH} />
      </div>
    );
  }

  const rawParams = searchParams ? await searchParams : {};
  const { pagina, hadInvalidPage } = parseFavouritesPageParam(rawParams);
  const currentHref = buildFavouritesPageHref(pagina);
  const result = await loadMyFavouritesSsr(actor, pagina);
  const isOutOfRangePage =
    result.status === "empty" && result.totalItems > 0 && result.pagina > result.totalPages;

  return (
    <div className="flex min-h-screen flex-col">
      <HomeHeader
        activeNav="favourites"
        isAuthenticated={viewer.isAuthenticated}
        canManageFavourites={viewer.canManageFavourites}
      />

      <main
        id="contenido-principal"
        tabIndex={-1}
        className="mx-auto flex w-full max-w-[var(--oak-container-max-width)] flex-1 flex-col gap-6 px-4 py-6 sm:px-6 md:px-8 md:py-8"
      >
        <FavouritesBreadcrumb />

        <div className="flex flex-col gap-2">
          <h1 className="oak-font-display m-0 text-[clamp(28px,4vw,44px)] leading-[1.08] font-bold tracking-[-0.025em] text-[var(--oak-text-brand)]">
            Mis retos favoritos
          </h1>
          <p className="m-0 max-w-3xl text-[16px] leading-[1.55] text-[var(--oak-text-primary)]">
            Guarda retos de trail y running en la Comunidad de Madrid para comparar fechas en
            Europe/Madrid, distancias e importes en EUR. Pulsa el icono de favorito en cualquier
            tarjeta para quitarla de tu lista.
          </p>
        </div>

        <SubNavTabs
          tabs={[
            { label: "Inscripciones", href: "/mis-retos", current: false },
            { label: "Favoritos", href: FAVOURITES_PATH, current: true },
          ]}
        />

        {hadInvalidPage ? (
          <InlineAlert
            tone="warning"
            title="Número de página no válido"
            description="Se ha mostrado la primera página de tus retos favoritos."
            liveMode="polite"
          />
        ) : null}

        <section aria-labelledby="favoritos-listado-heading" className="flex flex-col gap-6">
          <h2
            id="favoritos-listado-heading"
            className="oak-font-display m-0 text-[24px] leading-[1.2] font-semibold text-[var(--oak-text-brand)]"
          >
            Retos guardados
          </h2>

          {result.status === "ready" ? (
            <>
              <FavouritesListGrid
                key={`${String(result.pagina)}-${result.items.map((item) => item.id).join(",")}`}
                items={result.items}
                totalItems={result.totalItems}
                pagina={result.pagina}
              />
              <FavouritesPagination pagina={result.pagina} totalPages={result.totalPages} />
            </>
          ) : result.status === "empty" ? (
            isOutOfRangePage ? (
              <StateShell
                kind="filtered-empty"
                asPageShell={false}
                title={`No hay favoritos en la página ${String(result.pagina)}`}
                description="La página solicitada supera el total disponible en tu lista de favoritos. Vuelve a la primera página para verlos todos."
                primaryHref={FAVOURITES_PATH}
                primaryLabel="Volver a la primera página"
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
            <StateShell
              kind="error"
              asPageShell={false}
              title="No hemos podido cargar tus favoritos"
              description="El servicio no está disponible temporalmente. Puedes reintentar la consulta o explorar otros retos abiertos en Madrid."
              primaryHref={currentHref}
              primaryLabel="Reintentar"
              secondaryHref="/explorar"
              secondaryLabel="Explorar retos"
            />
          )}
        </section>
      </main>

      <HomeFooter />
      <MobileBottomNav currentPath={FAVOURITES_PATH} />
    </div>
  );
}
