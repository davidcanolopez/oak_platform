import { OakLink } from "@/components/ui/OakLink";
import { OakLogo } from "@/components/ui/OakLogo";
import type { OakIconName } from "@/components/icons/OakIcons";
import { HOME_LOGIN_HREF, HOME_REGISTER_HREF } from "./catalog-format";
import { FAVOURITES_PATH } from "./favourites-client";

export type PublicNavKey = "home" | "explore" | "challenges" | "trajectory" | "favourites";

export interface HomeHeaderProps {
  readonly activeNav?: PublicNavKey;
  readonly loginHref?: string;
  readonly isAuthenticated?: boolean;
  readonly canManageFavourites?: boolean;
}

interface HomeNavItem {
  readonly key: Exclude<PublicNavKey, "favourites">;
  readonly label: string;
  readonly href: string;
  readonly icon: OakIconName;
}

const PUBLIC_NAV_ITEMS: readonly HomeNavItem[] = [
  { key: "home", label: "Inicio", href: "/", icon: "nav-home" },
  { key: "explore", label: "Explorar", href: "/explorar", icon: "nav-explore" },
  { key: "challenges", label: "Mis retos", href: "/mis-retos", icon: "nav-challenges" },
  { key: "trajectory", label: "Trayectoria", href: "/trayectoria", icon: "nav-trajectory" },
];

/**
 * Public discovery header using canonical dark OAK surface, 4 athlete nav items and >= 48px targets.
 * Keeps anonymous views free of extra noise and exposes Favoritos / Mi cuenta when authenticated.
 */
export function HomeHeader({
  activeNav = "home",
  loginHref = HOME_LOGIN_HREF,
  isAuthenticated = false,
  canManageFavourites = false,
}: HomeHeaderProps) {
  return (
    <header
      data-oak-surface="dark"
      className="sticky top-0 z-[var(--oak-z-sticky)] border-b border-[var(--oak-border-divider-on-dark)] bg-[var(--oak-surface-brand)] text-[var(--oak-text-inverse)]"
    >
      <div className="mx-auto flex max-w-[var(--oak-container-max-width)] flex-wrap items-center justify-between gap-2 px-4 py-2.5 sm:px-6 md:px-8">
        <div className="flex items-center gap-4">
          <OakLink
            href="/"
            variant="nav"
            surface="dark"
            aria-label="OAK — Ir al inicio"
            className="px-2"
          >
            <OakLogo variant="inverse" lockup="full" height={28} decorative />
          </OakLink>

          <nav
            aria-label="Navegación principal"
            className="hidden md:flex md:items-center md:gap-2"
          >
            {PUBLIC_NAV_ITEMS.map((item) => (
              <OakLink
                key={item.key}
                href={item.href}
                variant="nav"
                surface="dark"
                icon={item.icon}
                current={item.key === activeNav}
              >
                {item.label}
              </OakLink>
            ))}
          </nav>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isAuthenticated ? (
            <>
              {canManageFavourites ? (
                <OakLink
                  href={FAVOURITES_PATH}
                  variant="nav"
                  surface="dark"
                  icon="fav-saved"
                  current={activeNav === "favourites"}
                >
                  Favoritos
                </OakLink>
              ) : null}
              <OakLink
                href="/perfil"
                variant="nav"
                surface="dark"
                icon="account-profile"
                className="border-2 border-[var(--oak-border-control-strong-on-dark)]"
              >
                Mi cuenta
              </OakLink>
            </>
          ) : (
            <>
              <OakLink href={loginHref} variant="nav" surface="dark">
                Entrar
              </OakLink>
              <OakLink
                href={HOME_REGISTER_HREF}
                variant="nav"
                surface="dark"
                className="border-2 border-[var(--oak-border-control-strong-on-dark)]"
              >
                Crear cuenta
              </OakLink>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
