"use client";

import { OakIcon, type OakIconName } from "@/components/icons/OakIcons";
import { Button } from "@/components/ui/Button";
import { OakLink } from "@/components/ui/OakLink";
import { OakLogo } from "@/components/ui/OakLogo";

export interface NavUserSession {
  displayName: string;
  hasActiveOrganizerMembership?: boolean;
}

export interface AppNavigationProps {
  mode?: "athlete" | "pro";
  currentPath: string;
  user?: NavUserSession | null;
  activeEventId?: string;
  onLogout?: () => void;
  className?: string;
}

interface NavItem {
  label: string;
  href: string;
  icon: OakIconName;
  isCurrent: (path: string) => boolean;
}

const ATHLETE_NAV_ITEMS: readonly NavItem[] = [
  {
    label: "Inicio",
    href: "/",
    icon: "nav-home",
    isCurrent: (path) => path === "/",
  },
  {
    label: "Explorar",
    href: "/explorar",
    icon: "nav-explore",
    isCurrent: (path) => path.startsWith("/explorar") || path.startsWith("/retos/"),
  },
  {
    label: "Mis retos",
    href: "/mis-retos",
    icon: "nav-challenges",
    isCurrent: (path) => path === "/mis-retos" || path.startsWith("/mis-retos/"),
  },
  {
    label: "Trayectoria",
    href: "/trayectoria",
    icon: "nav-trajectory",
    isCurrent: (path) => path.startsWith("/trayectoria"),
  },
];

function buildProNavItems(activeEventId?: string): readonly NavItem[] {
  const resolveEventTarget = (section: "participantes" | "comunicaciones" | "analitica"): string =>
    activeEventId
      ? `/pro/eventos/${activeEventId}/${section}`
      : `/pro/eventos?siguiente=${section}`;

  return [
    {
      label: "Resumen",
      href: "/pro",
      icon: "pro-workspace",
      isCurrent: (path) => path === "/pro",
    },
    {
      label: "Eventos",
      href: "/pro/eventos",
      icon: "pro-events",
      isCurrent: (path) =>
        path === "/pro/eventos" ||
        path === "/pro/eventos/nuevo" ||
        (/^\/pro\/eventos\/[^/]+$/.test(path) && !path.endsWith("/nuevo")),
    },
    {
      label: "Participantes",
      href: resolveEventTarget("participantes"),
      icon: "pro-participants",
      isCurrent: (path) => path.includes("/participantes"),
    },
    {
      label: "Comunicaciones",
      href: resolveEventTarget("comunicaciones"),
      icon: "pro-comms",
      isCurrent: (path) => path.includes("/comunicaciones"),
    },
    {
      label: "Analítica",
      href: resolveEventTarget("analitica"),
      icon: "pro-analytics",
      isCurrent: (path) => path.includes("/analitica"),
    },
  ];
}

/**
 * Primary navigation header (F-07): 4 invariant athlete items or 5 /pro items; /soporte always omitted.
 */
export function AppNavigation({
  mode = "athlete",
  currentPath,
  user = null,
  activeEventId,
  onLogout,
  className,
}: AppNavigationProps) {
  const items = mode === "pro" ? buildProNavItems(activeEventId) : ATHLETE_NAV_ITEMS;
  const navLabel = mode === "pro" ? "Navegación de organizador" : "Navegación principal";

  return (
    <header
      data-oak-surface="dark"
      className={[
        "sticky top-0 z-[var(--oak-z-sticky)] border-b border-[var(--oak-border-divider-on-dark)] bg-[var(--oak-surface-brand)] text-[var(--oak-text-inverse)]",
        className ?? "",
      ]
        .filter(Boolean)
        .join(" ")}
    >
      <div className="mx-auto flex max-w-[var(--oak-container-max-width)] flex-wrap items-center justify-between gap-3 px-4 py-2.5 md:px-8">
        <div className="flex items-center gap-4">
          <OakLink
            href={mode === "pro" ? "/pro" : "/"}
            variant="nav"
            surface="dark"
            aria-label={mode === "pro" ? "OAK Pro — Resumen de organizador" : "OAK — Ir al inicio"}
          >
            <OakLogo variant="inverse" lockup="full" height={28} decorative />
          </OakLink>

          <nav aria-label={navLabel} className="hidden md:flex md:items-center md:gap-2">
            {items.map((item) => (
              <OakLink
                key={item.label}
                href={item.href}
                variant="nav"
                surface="dark"
                icon={item.icon}
                current={item.isCurrent(currentPath)}
              >
                {item.label}
              </OakLink>
            ))}
          </nav>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {mode === "pro" ? (
            <OakLink href="/" variant="return" surface="dark">
              Volver al portal deportista
            </OakLink>
          ) : null}

          {user ? (
            <>
              {mode === "athlete" && user.hasActiveOrganizerMembership === true ? (
                <OakLink href="/pro" variant="nav" surface="dark" icon="pro-workspace">
                  Espacio organizador
                </OakLink>
              ) : null}
              <OakLink
                href="/perfil"
                variant="nav"
                surface="dark"
                icon="account-profile"
                current={currentPath.startsWith("/perfil")}
              >
                Mi cuenta
              </OakLink>
              {onLogout ? (
                <Button
                  variant="secondary"
                  surface="dark"
                  leadingIcon="action-logout"
                  onClick={onLogout}
                >
                  Cerrar sesión
                </Button>
              ) : null}
            </>
          ) : (
            <>
              <OakLink href="/entrar" variant="nav" surface="dark">
                Entrar
              </OakLink>
              <OakLink
                href="/registro"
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

export interface MobileBottomNavProps {
  currentPath: string;
  hideInRegistrationFlow?: boolean;
  className?: string;
}

/**
 * Persistent mobile bottom bar (320-767 px) with exact 4 athlete items, hidden during checkout steps.
 */
export function MobileBottomNav({
  currentPath,
  hideInRegistrationFlow = false,
  className,
}: MobileBottomNavProps) {
  if (hideInRegistrationFlow || currentPath.startsWith("/inscripciones/")) {
    return null;
  }

  return (
    <nav
      aria-label="Navegación inferior móvil"
      data-oak-surface="dark"
      className={[
        "fixed inset-x-0 bottom-0 z-[var(--oak-z-sticky)] border-t border-[var(--oak-border-divider-on-dark)] bg-[var(--oak-surface-brand)] px-1 py-1 text-[var(--oak-text-inverse)] md:hidden",
        className ?? "",
      ]
        .filter(Boolean)
        .join(" ")}
    >
      <ul className="m-0 grid list-none grid-cols-4 gap-1 p-0">
        {ATHLETE_NAV_ITEMS.map((item) => {
          const isCurrent = item.isCurrent(currentPath);
          return (
            <li key={item.label} className="flex">
              <OakLink
                href={item.href}
                variant="nav"
                surface="dark"
                current={isCurrent}
                className="min-h-[48px] w-full flex-col justify-center gap-0.5 px-1 py-1 text-[12px]"
              >
                <OakIcon name={item.icon} size={20} />
                <span className="truncate">{item.label}</span>
              </OakLink>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

export interface SubNavTabItem {
  label: string;
  href: string;
  current: boolean;
}

export interface SubNavTabsProps {
  ariaLabel?: string;
  tabs: readonly SubNavTabItem[];
  className?: string;
}

/**
 * Accessible horizontal subnavigation tabs (e.g. Inscripciones | Favoritos in /mis-retos).
 */
export function SubNavTabs({
  ariaLabel = "Subnavegación de Mis retos",
  tabs,
  className,
}: SubNavTabsProps) {
  return (
    <nav aria-label={ariaLabel} className={className}>
      <ul className="m-0 flex list-none flex-wrap gap-2 border-b border-[var(--oak-border-divider-decorative)] p-0 pb-2">
        {tabs.map((tab) => (
          <li key={tab.href}>
            <OakLink href={tab.href} variant="nav" surface="light" current={tab.current}>
              {tab.label}
            </OakLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}

export interface BreadcrumbItem {
  label: string;
  href?: string;
}

export interface BreadcrumbsProps {
  items: readonly BreadcrumbItem[];
  className?: string;
}

/**
 * Semantic breadcrumb trail with SVG chevron separators and aria-current="page" on final item.
 */
export function Breadcrumbs({ items, className }: BreadcrumbsProps) {
  if (items.length === 0) {
    return null;
  }

  return (
    <nav aria-label="Ruta de migas de pan" className={className}>
      <ol className="m-0 flex list-none flex-wrap items-center gap-1.5 p-0 text-[14px]">
        {items.map((item, idx) => {
          const isLast = idx === items.length - 1;
          return (
            <li key={`${item.label}-${String(idx)}`} className="inline-flex items-center gap-1.5">
              {idx > 0 ? (
                <OakIcon
                  name="action-chevron-right"
                  size={16}
                  className="text-[var(--oak-text-secondary)]"
                />
              ) : null}
              {isLast || !item.href ? (
                <span
                  aria-current={isLast ? "page" : undefined}
                  className="font-semibold text-[var(--oak-text-primary)]"
                >
                  {item.label}
                </span>
              ) : (
                <OakLink href={item.href} variant="inline">
                  {item.label}
                </OakLink>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
