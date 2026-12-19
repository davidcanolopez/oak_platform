import Link from "next/link";
import type { ReactNode } from "react";
import { OakIcon } from "@/components/icons/OakIcons";
import { OakLink, OakLogo } from "@/components/ui";

export interface AuthCrossLink {
  readonly href: string;
  readonly label: string;
}

export interface AuthShellProps {
  title: string;
  subtitle: string;
  children: ReactNode;
  crossLinks?: readonly AuthCrossLink[];
  backHref?: string;
  backLabel?: string;
}

/**
 * Shared accessible WCAG 2.2 AA layout shell for /entrar, /registro and /recuperar-acceso.
 */
export function AuthShell({
  title,
  subtitle,
  children,
  crossLinks = [],
  backHref = "/",
  backLabel = "Volver al inicio",
}: AuthShellProps) {
  return (
    <div className="flex min-h-screen flex-col bg-[var(--oak-surface-canvas)] text-[var(--oak-text-primary)]">
      <header className="w-full border-b border-[var(--oak-border-divider-decorative)] bg-[var(--oak-surface-canvas)]">
        <div className="mx-auto flex w-full max-w-3xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <Link
            href="/"
            aria-label="Ir al inicio de OAK"
            className="inline-flex min-h-[48px] min-w-[48px] items-center rounded-[var(--oak-radius-md)] px-1"
          >
            <OakLogo variant="primary" lockup="full" height={32} decorative />
          </Link>
          <OakLink href={backHref} variant="return">
            {backLabel}
          </OakLink>
        </div>
      </header>

      <main
        id="contenido-principal"
        tabIndex={-1}
        className="mx-auto flex w-full max-w-lg flex-1 flex-col justify-center gap-6 px-4 py-8 sm:px-6 sm:py-12"
      >
        <section className="flex min-w-0 flex-col gap-6 rounded-[var(--oak-radius-lg)] border-2 border-[var(--oak-border-control-default)] bg-[var(--oak-surface-raised)] p-5 shadow-[var(--oak-elevation-sm)] sm:p-8">
          <div className="flex flex-col gap-2">
            <h1 className="oak-font-display m-0 text-[28px] leading-[1.2] font-bold tracking-[-0.02em] text-[var(--oak-text-brand)] sm:text-[32px]">
              {title}
            </h1>
            <p className="m-0 text-[16px] leading-[1.55] text-[var(--oak-text-primary)]">
              {subtitle}
            </p>
          </div>

          {children}

          {crossLinks.length > 0 ? (
            <nav
              aria-label="Enlaces de acceso"
              className="flex flex-col gap-2 border-t border-[var(--oak-border-divider-decorative)] pt-4"
            >
              {crossLinks.map((item) => (
                <OakLink
                  key={`${item.href}-${item.label}`}
                  href={item.href}
                  variant="inline"
                  icon="action-chevron-right"
                  className="min-h-[48px] w-fit min-w-[48px] px-1 break-words"
                >
                  {item.label}
                </OakLink>
              ))}
            </nav>
          ) : null}
        </section>
      </main>

      <footer className="w-full border-t border-[var(--oak-border-divider-decorative)] bg-[var(--oak-surface-canvas)]">
        <div className="mx-auto flex w-full max-w-3xl flex-wrap items-center justify-between gap-3 px-4 py-4 text-[14px] leading-[1.45] text-[var(--oak-text-primary)] sm:px-6">
          <span className="inline-flex items-center gap-2">
            <OakIcon name="status-info" size={16} className="text-[var(--oak-text-brand)]" />
            <span>OAK · Trail y running en la Comunidad de Madrid</span>
          </span>
          <OakLink
            href="/"
            variant="inline"
            className="min-h-[48px] min-w-[48px] px-2 text-[var(--oak-text-brand)]"
          >
            Inicio
          </OakLink>
        </div>
      </footer>
    </div>
  );
}
