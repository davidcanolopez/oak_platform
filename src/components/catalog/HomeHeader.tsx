import { OakLink } from "@/components/ui/OakLink";
import { OakLogo } from "@/components/ui/OakLogo";
import type { OakIconName } from "@/components/icons/OakIcons";
import { HOME_LOGIN_HREF, HOME_REGISTER_HREF } from "./catalog-format";

interface HomeNavItem {
  readonly label: string;
  readonly href: string;
  readonly icon: OakIconName;
  readonly current: boolean;
}

const PUBLIC_NAV_ITEMS: readonly HomeNavItem[] = [
  { label: "Inicio", href: "/", icon: "nav-home", current: true },
  { label: "Explorar", href: "/explorar", icon: "nav-explore", current: false },
  { label: "Mis retos", href: "/mis-retos", icon: "nav-challenges", current: false },
  { label: "Trayectoria", href: "/trayectoria", icon: "nav-trajectory", current: false },
];

/**
 * Public discovery header using canonical dark OAK surface, 4 athlete nav items and >= 48px targets.
 */
export function HomeHeader() {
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
                key={item.label}
                href={item.href}
                variant="nav"
                surface="dark"
                icon={item.icon}
                current={item.current}
              >
                {item.label}
              </OakLink>
            ))}
          </nav>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <OakLink href={HOME_LOGIN_HREF} variant="nav" surface="dark">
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
        </div>
      </div>
    </header>
  );
}
