import { OakLink } from "@/components/ui/OakLink";
import { OakLogo } from "@/components/ui/OakLogo";
import { HOME_BRAND_SIGNATURE, HOME_LOGIN_HREF, HOME_REGISTER_HREF } from "./catalog-format";

export interface HomeFooterProps {
  readonly loginHref?: string;
}

/**
 * Clean public footer with Spanish institutional links and >= 48px targets; bottom clearance avoids mobile nav overlap.
 */
export function HomeFooter({ loginHref = HOME_LOGIN_HREF }: HomeFooterProps) {
  const footerLinks = [
    { label: "Explorar retos", href: "/explorar" },
    { label: "Trail en Madrid", href: "/explorar?disciplina=trail" },
    { label: "Running en Madrid", href: "/explorar?disciplina=running" },
    { label: "Entrar", href: loginHref },
    { label: "Crear cuenta", href: HOME_REGISTER_HREF },
  ] as const;

  return (
    <footer className="mt-auto border-t-2 border-[var(--oak-border-divider-decorative)] bg-[var(--oak-surface-raised)] pb-24 text-[var(--oak-text-primary)] md:pb-0">
      <div className="mx-auto flex max-w-[var(--oak-container-max-width)] flex-col gap-6 px-4 py-8 sm:px-6 md:px-8">
        <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
          <div className="flex flex-col gap-2">
            <OakLogo variant="primary" lockup="full" height={28} />
            <p className="m-0 text-[14px] leading-[1.45] font-semibold text-[var(--oak-text-brand)]">
              {HOME_BRAND_SIGNATURE}
            </p>
            <p className="m-0 max-w-md text-[14px] leading-[1.45] text-[var(--oak-text-primary)]">
              Retos de trail y running en la Comunidad de Madrid. Horarios mostrados en
              Europe/Madrid e importes en EUR.
            </p>
          </div>

          <nav aria-label="Enlaces del pie de página">
            <ul className="m-0 flex list-none flex-wrap gap-2 p-0">
              {footerLinks.map((link) => (
                <li key={link.label}>
                  <OakLink href={link.href} variant="nav" surface="light">
                    {link.label}
                  </OakLink>
                </li>
              ))}
            </ul>
          </nav>
        </div>

        <p className="m-0 border-t border-[var(--oak-border-divider-decorative)] pt-4 text-[14px] leading-[1.45] text-[var(--oak-text-secondary)]">
          OAK · Plataforma deportiva responsive en español (es-ES). Sin recomendaciones opacas ni
          cobros reales en fase beta.
        </p>
      </div>
    </footer>
  );
}
