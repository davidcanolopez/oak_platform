import type { Metadata } from "next";
import {
  HOME_BRAND_SIGNATURE,
  HOME_EDITORIAL_PAGE_SIZE,
  HOME_MASTER_PROMISE,
  HOME_PAGE_DESCRIPTION,
  HOME_PAGE_TITLE,
  HOME_REGISTER_HREF,
  HomeEditorialGrid,
  HomeFooter,
  HomeHeader,
  HomeSearchForm,
} from "@/components/catalog";
import {
  deriveCatalogViewerState,
  resolveCatalogSsrActor,
} from "@/components/catalog/catalog-ssr-actor";
import { MobileBottomNav } from "@/components/ui/AppNavigation";
import { OakLink } from "@/components/ui/OakLink";
import { StateShell } from "@/components/ui/StateShell";
import {
  createPgCatalogRepository,
  getDefaultCatalogRateLimiter,
  searchPublishedEvents,
} from "@/modules/catalog";
import { createAnonymousActorContext, type ActorContext } from "@/modules/identity";
import type { PublicEventSummary } from "@/shared/contracts/catalog";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: HOME_PAGE_TITLE,
  description: HOME_PAGE_DESCRIPTION,
};

export type EditorialSelectionResult =
  | {
      readonly status: "ready";
      readonly items: readonly PublicEventSummary[];
      readonly totalItems: number;
    }
  | {
      readonly status: "empty";
      readonly items: readonly [];
      readonly totalItems: 0;
    }
  | {
      readonly status: "error";
      readonly items: readonly [];
      readonly totalItems: 0;
    };

/**
 * Loads deterministic editorial events via catalog application contract, degrading safely without leaking internals.
 */
export async function loadEditorialSelection(
  actor: ActorContext = createAnonymousActorContext(),
): Promise<EditorialSelectionResult> {
  try {
    const response = await searchPublishedEvents(
      { pagina: 1, pageSize: HOME_EDITORIAL_PAGE_SIZE },
      {
        actor,
        catalogRepository: createPgCatalogRepository(),
        rateLimiter: getDefaultCatalogRateLimiter(),
        clientIp: "ssr-home",
        correlationId: globalThis.crypto.randomUUID(),
        nowUtc: new Date(),
        enforceRateLimit: false,
      },
    );

    if (response.items.length === 0) {
      return { status: "empty", items: [], totalItems: 0 };
    }

    return {
      status: "ready",
      items: response.items,
      totalItems: response.totalItems,
    };
  } catch {
    return { status: "error", items: [], totalItems: 0 };
  }
}

export default async function HomePage() {
  const actor = await resolveCatalogSsrActor();
  const viewer = deriveCatalogViewerState(actor);
  const selection = await loadEditorialSelection(actor);

  return (
    <div className="flex min-h-screen flex-col">
      <HomeHeader
        isAuthenticated={viewer.isAuthenticated}
        canManageFavourites={viewer.canManageFavourites}
      />

      <main
        id="contenido-principal"
        tabIndex={-1}
        className="mx-auto flex w-full max-w-[var(--oak-container-max-width)] flex-1 flex-col gap-10 px-4 py-6 sm:px-6 md:px-8 md:py-10"
      >
        <section
          aria-labelledby="home-hero-heading"
          data-oak-surface="dark"
          className="relative overflow-hidden rounded-[var(--oak-radius-xl)] border-2 border-[var(--oak-border-control-strong)] bg-[var(--oak-surface-inverse)] p-5 text-[var(--oak-text-inverse)] shadow-[var(--oak-elevation-md)] sm:p-8 md:p-10"
        >
          <svg
            aria-hidden="true"
            focusable="false"
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 800 320"
            fill="none"
            className="pointer-events-none absolute inset-0 h-full w-full object-cover"
          >
            <g
              stroke="var(--oak-color-lime-400)"
              strokeOpacity="0.14"
              strokeWidth="1.5"
              strokeLinecap="round"
            >
              <path d="M-20 270C120 310 210 205 340 232C470 258 560 198 820 218" />
              <path d="M-20 210C130 252 240 142 380 172C520 202 610 138 820 162" />
              <path d="M-20 146C140 184 260 88 410 116C560 144 650 86 820 104" />
              <path d="M-20 82C150 114 290 28 450 56C610 84 680 34 820 48" />
            </g>
          </svg>

          <div className="relative z-[1] flex flex-col gap-6">
            <div className="flex flex-col gap-3">
              <p className="m-0 text-[12px] leading-[1.3] font-semibold tracking-[0.1em] text-[var(--oak-focus-on-dark)] uppercase">
                {HOME_BRAND_SIGNATURE}
              </p>

              <h1
                id="home-hero-heading"
                className="oak-font-display m-0 max-w-3xl text-[clamp(28px,5vw,60px)] leading-[1.03] font-bold tracking-[-0.03em] text-[var(--oak-text-inverse)]"
              >
                {HOME_MASTER_PROMISE}
              </h1>

              <p className="m-0 max-w-2xl text-[16px] leading-[1.55] text-[var(--oak-text-inverse)]">
                Descubre retos de trail y running con inscripciones abiertas en la Comunidad de
                Madrid. Consulta fechas en horario local, distancias, plazas disponibles e importe
                total en euros antes de dar tu siguiente paso.
              </p>
            </div>

            <HomeSearchForm />
          </div>
        </section>

        <section aria-labelledby="home-editorial-heading" className="flex flex-col gap-6">
          <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
            <div className="flex flex-col gap-1.5">
              <h2
                id="home-editorial-heading"
                className="oak-font-display m-0 text-[clamp(24px,3vw,32px)] leading-[1.15] font-semibold tracking-[-0.02em] text-[var(--oak-text-brand)]"
              >
                Próximos retos abiertos en Madrid
              </h2>
              <p className="m-0 max-w-2xl text-[16px] leading-[1.5] text-[var(--oak-text-primary)]">
                Selección cronológica determinista de pruebas publicadas por organizaciones activas.
              </p>
            </div>

            <OakLink href="/explorar" variant="return" icon="nav-explore">
              Explorar catálogo completo
            </OakLink>
          </div>

          {selection.status === "ready" ? (
            <>
              <p className="m-0 text-[14px] leading-[1.45] font-medium text-[var(--oak-text-primary)]">
                Mostrando {String(selection.items.length)} de {String(selection.totalItems)} retos
                abiertos disponibles.
              </p>
              <HomeEditorialGrid
                items={selection.items}
                isAuthenticated={viewer.isAuthenticated}
                canManageFavourites={viewer.canManageFavourites}
              />
            </>
          ) : selection.status === "empty" ? (
            <StateShell
              kind="empty"
              asPageShell={false}
              title="Aún no hay retos abiertos publicados"
              description="Estamos preparando las próximas pruebas de trail y running en la Comunidad de Madrid. Puedes abrir el buscador o crear tu cuenta para volver más adelante."
              primaryHref="/explorar"
              primaryLabel="Explorar retos en Madrid"
              secondaryHref={HOME_REGISTER_HREF}
              secondaryLabel="Crear cuenta"
            />
          ) : (
            <StateShell
              kind="error"
              asPageShell={false}
              title="No hemos podido cargar la selección de retos"
              description="El catálogo no está disponible temporalmente. Puedes abrir el buscador completo o intentarlo de nuevo en unos momentos."
              primaryHref="/explorar"
              primaryLabel="Ir a Explorar"
              secondaryHref="/"
              secondaryLabel="Reintentar inicio"
            />
          )}
        </section>
      </main>

      <HomeFooter />
      <MobileBottomNav currentPath="/" />
    </div>
  );
}
