import { OakIcon } from "@/components/icons/OakIcons";
import { Button } from "@/components/ui/Button";
import { SelectField } from "@/components/ui/FormFields";
import { OakLink } from "@/components/ui/OakLink";
import { HOME_DISCIPLINE_QUICK_LINKS } from "./catalog-format";

const DISCIPLINE_OPTIONS = [
  { value: "trail", label: "Trail" },
  { value: "running", label: "Running" },
] as const;

/**
 * Progressive-enhancement GET search form targeting /explorar with zero PII params or map/AI controls.
 */
export function HomeSearchForm() {
  return (
    <div
      data-oak-surface="light"
      className="flex flex-col gap-4 rounded-[var(--oak-radius-lg)] border-2 border-[var(--oak-border-control-default)] bg-[var(--oak-surface-raised)] p-4 text-[var(--oak-text-primary)] shadow-[var(--oak-elevation-sm)] sm:p-5"
    >
      <form
        role="search"
        action="/explorar"
        method="get"
        aria-label="Buscar retos deportivos en la Comunidad de Madrid"
        className="grid grid-cols-1 gap-3 md:grid-cols-12 md:items-end"
      >
        <div className="flex flex-col gap-1.5 md:col-span-6">
          <label
            htmlFor="home-search-q"
            className="text-[14px] leading-[1.45] font-medium text-[var(--oak-text-primary)]"
          >
            Buscar por nombre o localidad de Madrid
          </label>
          <div className="relative flex items-center">
            <span className="pointer-events-none absolute left-3.5 text-[var(--oak-text-secondary)]">
              <OakIcon name="nav-search" size={20} />
            </span>
            <input
              id="home-search-q"
              name="q"
              type="search"
              maxLength={80}
              autoComplete="off"
              placeholder="Ej. Cercedilla, Getafe o trail"
              className="min-h-[48px] w-full rounded-[var(--oak-radius-md)] border-2 border-[var(--oak-border-control-default)] bg-[var(--oak-surface-raised)] py-2.5 pr-3.5 pl-11 text-[16px] leading-[1.5] text-[var(--oak-text-primary)] focus:border-[var(--oak-border-control-strong)]"
            />
          </div>
        </div>

        <div className="md:col-span-3">
          <SelectField
            id="home-search-disciplina"
            name="disciplina"
            label="Disciplina"
            defaultValue=""
            placeholderOption="Todas"
            options={DISCIPLINE_OPTIONS}
          />
        </div>

        <div className="md:col-span-3">
          <Button type="submit" variant="primary" leadingIcon="nav-search" fullWidth>
            Buscar retos
          </Button>
        </div>
      </form>

      <div className="flex flex-wrap items-center gap-2 border-t border-[var(--oak-border-divider-decorative)] pt-3">
        <span className="text-[14px] font-medium text-[var(--oak-text-secondary)]">
          Accesos rápidos:
        </span>
        {HOME_DISCIPLINE_QUICK_LINKS.map((link) => (
          <OakLink key={link.discipline} href={link.href} variant="return" icon={link.icon}>
            {link.label}
          </OakLink>
        ))}
        <OakLink
          href="/explorar"
          variant="nav"
          icon="nav-explore"
          className="border-2 border-[var(--oak-border-control-default)] bg-[var(--oak-surface-canvas)]"
        >
          Ver todos los retos
        </OakLink>
      </div>
    </div>
  );
}
