import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import {
  buildRetoDetailPageTitle,
  buildRetoLoginHref,
  EXPLORAR_LOGIN_HREF,
  HomeFooter,
  HomeHeader,
  RETO_DETAIL_FALLBACK_TITLE,
  RETO_DETAIL_NOT_FOUND_TITLE,
  RETO_DETAIL_PAGE_DESCRIPTION,
  RetoDetailCtaPanel,
  RetoDetailHero,
  RetoDetailModalities,
  RetoDetailPolicies,
} from "@/components/catalog";
import {
  deriveCatalogViewerState,
  resolveCatalogSsrActor,
} from "@/components/catalog/catalog-ssr-actor";
import { OakIcon } from "@/components/icons/OakIcons";
import { MobileBottomNav } from "@/components/ui/AppNavigation";
import { OakLink } from "@/components/ui/OakLink";
import { StateShell } from "@/components/ui/StateShell";
import {
  CatalogDomainError,
  createPgCatalogRepository,
  getDefaultCatalogRateLimiter,
  getPublicEventDetail,
} from "@/modules/catalog";
import { createAnonymousActorContext, type ActorContext } from "@/modules/identity";
import type { PublicEventDetail } from "@/shared/contracts/catalog";

export const dynamic = "force-dynamic";

export interface RetoDetailPageProps {
  readonly params: Promise<{ readonly slug: string }>;
}

export type RetoDetailLoadResult =
  | { readonly status: "ready"; readonly detail: PublicEventDetail }
  | { readonly status: "not_found" }
  | { readonly status: "error" };

/**
 * Loads public event detail via catalog application facade, separating 404 anti-enumeration responses from transient errors.
 */
export async function loadPublicEventDetail(
  slug: string,
  actor: ActorContext = createAnonymousActorContext(),
): Promise<RetoDetailLoadResult> {
  try {
    const detail = await getPublicEventDetail(slug, {
      actor,
      catalogRepository: createPgCatalogRepository(),
      rateLimiter: getDefaultCatalogRateLimiter(),
      clientIp: "ssr-reto-detail",
      correlationId: globalThis.crypto.randomUUID(),
      nowUtc: new Date(),
      enforceRateLimit: false,
    });

    return { status: "ready", detail };
  } catch (error) {
    if (error instanceof CatalogDomainError && error.httpStatus === 404) {
      return { status: "not_found" };
    }
    return { status: "error" };
  }
}

const loadCachedEventDetail = cache(loadPublicEventDetail);

export async function generateMetadata({ params }: RetoDetailPageProps): Promise<Metadata> {
  const { slug } = await params;
  const result = await loadCachedEventDetail(slug);

  if (result.status === "ready") {
    return {
      title: buildRetoDetailPageTitle(result.detail.title, result.detail.municipality),
      description: `Consulta modalidades, tarifas en EUR, plazas y reglamento de ${result.detail.title} en ${result.detail.municipality} (Europe/Madrid).`,
    };
  }

  if (result.status === "not_found") {
    return {
      title: RETO_DETAIL_NOT_FOUND_TITLE,
      description: RETO_DETAIL_PAGE_DESCRIPTION,
    };
  }

  return {
    title: RETO_DETAIL_FALLBACK_TITLE,
    description: RETO_DETAIL_PAGE_DESCRIPTION,
  };
}

function RetoDetailBreadcrumb({ currentLabel }: { readonly currentLabel: string }) {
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
          <OakLink href="/explorar" variant="nav" surface="light">
            Explorar
          </OakLink>
        </li>
        <li className="inline-flex items-center gap-1">
          <OakIcon name="action-chevron-right" size={16} className="text-[var(--oak-text-brand)]" />
          <span aria-current="page" className="px-2 font-semibold text-[var(--oak-text-primary)]">
            {currentLabel}
          </span>
        </li>
      </ol>
    </nav>
  );
}

export default async function RetoDetailPage({ params }: RetoDetailPageProps) {
  const { slug } = await params;
  const actor = await resolveCatalogSsrActor();
  const viewer = deriveCatalogViewerState(actor);
  const result = actor.authenticated
    ? await loadPublicEventDetail(slug, actor)
    : await loadCachedEventDetail(slug);

  if (result.status === "not_found") {
    notFound();
  }

  if (result.status === "error") {
    return (
      <div className="flex min-h-screen flex-col">
        <HomeHeader
          activeNav="explore"
          loginHref={EXPLORAR_LOGIN_HREF}
          isAuthenticated={viewer.isAuthenticated}
          canManageFavourites={viewer.canManageFavourites}
        />

        <main
          id="contenido-principal"
          tabIndex={-1}
          className="mx-auto flex w-full max-w-[var(--oak-container-max-width)] flex-1 flex-col gap-6 px-4 py-6 sm:px-6 md:px-8 md:py-8"
        >
          <RetoDetailBreadcrumb currentLabel="Detalle del reto" />

          <h1 className="oak-font-display m-0 text-[clamp(28px,4vw,44px)] leading-[1.08] font-bold tracking-[-0.025em] text-[var(--oak-text-brand)]">
            Detalle del reto
          </h1>

          <StateShell
            kind="error"
            asPageShell={false}
            title="No hemos podido cargar este reto"
            description="El servicio de consulta no está disponible temporalmente. Puedes explorar otros retos abiertos en la Comunidad de Madrid o intentarlo de nuevo en unos momentos."
            primaryHref="/explorar"
            primaryLabel="Explorar otros retos"
            secondaryHref="/"
            secondaryLabel="Ir al inicio"
          />
        </main>

        <HomeFooter loginHref={EXPLORAR_LOGIN_HREF} />
        <MobileBottomNav currentPath="/explorar" />
      </div>
    );
  }

  const { detail } = result;
  const loginHref = buildRetoLoginHref(detail.slug);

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
        <RetoDetailBreadcrumb currentLabel={detail.title} />

        <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-12">
          <div className="flex flex-col gap-8 lg:col-span-8">
            <RetoDetailHero detail={detail} />
            <RetoDetailModalities eventStatus={detail.status} modalities={detail.modalities} />
            <RetoDetailPolicies detail={detail} />
          </div>

          <div className="lg:col-span-4">
            <RetoDetailCtaPanel
              key={`${detail.id}:${String(detail.isFavourite)}`}
              detail={detail}
              isAuthenticated={viewer.isAuthenticated}
              canManageFavourites={viewer.canManageFavourites}
            />
          </div>
        </div>
      </main>

      <HomeFooter loginHref={loginHref} />
      <MobileBottomNav currentPath={`/retos/${detail.slug}`} />
    </div>
  );
}
