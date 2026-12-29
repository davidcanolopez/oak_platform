import type { ReactNode } from "react";
import { HomeFooter } from "@/components/catalog/HomeFooter";
import { OakIcon } from "@/components/icons/OakIcons";
import { MobileBottomNav, OakLink } from "@/components/ui";
import { ProHeaderNav } from "./ProHeaderNav";

export interface ProBreadcrumbEntry {
  readonly label: string;
  readonly href?: string;
}

export interface ProPageChromeProps {
  readonly currentPath: string;
  readonly activeEventId?: string;
  readonly loginHref: string;
  readonly breadcrumbs?: readonly ProBreadcrumbEntry[];
  readonly children: ReactNode;
}

/**
 * Shared responsive shell for /pro/eventos routes with semantic header, breadcrumb, main landmark, footer and mobile nav.
 */
export function ProPageChrome({
  currentPath,
  activeEventId,
  loginHref,
  breadcrumbs = [],
  children,
}: ProPageChromeProps) {
  return (
    <div className="flex min-h-screen flex-col">
      <ProHeaderNav
        currentPath={currentPath}
        activeEventId={activeEventId}
        displayName="Mi cuenta"
      />

      <main
        id="contenido-principal"
        tabIndex={-1}
        className="mx-auto flex w-full max-w-[var(--oak-container-max-width)] flex-1 flex-col gap-6 px-4 py-6 sm:px-6 md:px-8 md:py-8"
      >
        {breadcrumbs.length > 0 ? (
          <nav aria-label="Ruta de migas de pan">
            <ol className="m-0 flex list-none flex-wrap items-center gap-1 p-0 text-[14px]">
              {breadcrumbs.map((item, idx) => {
                const isLast = idx === breadcrumbs.length - 1;
                return (
                  <li
                    key={`${item.label}-${String(idx)}`}
                    className="inline-flex items-center gap-1"
                  >
                    {idx > 0 ? (
                      <OakIcon
                        name="action-chevron-right"
                        size={16}
                        className="text-[var(--oak-text-brand)]"
                      />
                    ) : null}
                    {isLast || !item.href ? (
                      <span
                        aria-current={isLast ? "page" : undefined}
                        className="px-2 font-semibold text-[var(--oak-text-primary)]"
                      >
                        {item.label}
                      </span>
                    ) : (
                      <OakLink href={item.href} variant="nav" surface="light">
                        {item.label}
                      </OakLink>
                    )}
                  </li>
                );
              })}
            </ol>
          </nav>
        ) : null}

        {children}
      </main>

      <HomeFooter loginHref={loginHref} />
      <MobileBottomNav currentPath={currentPath} />
    </div>
  );
}
