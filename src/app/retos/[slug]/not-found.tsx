import { EXPLORAR_LOGIN_HREF, HomeFooter, HomeHeader } from "@/components/catalog";
import { OakIcon } from "@/components/icons/OakIcons";
import { MobileBottomNav } from "@/components/ui/AppNavigation";
import { OakLink } from "@/components/ui/OakLink";
import { StateShell } from "@/components/ui/StateShell";

export default function RetoNotFoundPage() {
  return (
    <div className="flex min-h-screen flex-col">
      <HomeHeader activeNav="explore" loginHref={EXPLORAR_LOGIN_HREF} />

      <main
        id="contenido-principal"
        tabIndex={-1}
        className="mx-auto flex w-full max-w-[var(--oak-container-max-width)] flex-1 flex-col gap-6 px-4 py-6 sm:px-6 md:px-8 md:py-8"
      >
        <nav aria-label="Ruta de migas de pan">
          <ol className="m-0 flex list-none flex-wrap items-center gap-1 p-0 text-[14px]">
            <li className="inline-flex items-center">
              <OakLink href="/" variant="nav" surface="light">
                Inicio
              </OakLink>
            </li>
            <li className="inline-flex items-center gap-1">
              <OakIcon
                name="action-chevron-right"
                size={16}
                className="text-[var(--oak-text-brand)]"
              />
              <OakLink href="/explorar" variant="nav" surface="light">
                Explorar
              </OakLink>
            </li>
            <li className="inline-flex items-center gap-1">
              <OakIcon
                name="action-chevron-right"
                size={16}
                className="text-[var(--oak-text-brand)]"
              />
              <span
                aria-current="page"
                className="px-2 font-semibold text-[var(--oak-text-primary)]"
              >
                Reto no disponible
              </span>
            </li>
          </ol>
        </nav>

        <StateShell
          kind="404"
          asPageShell={true}
          title="No hemos encontrado este reto"
          description="La prueba solicitada no existe, no está publicada para consulta pública o su dirección no es válida. Puedes explorar otros retos abiertos en la Comunidad de Madrid."
          primaryHref="/explorar"
          primaryLabel="Explorar retos"
          secondaryHref="/"
          secondaryLabel="Ir al inicio"
        />
      </main>

      <HomeFooter loginHref={EXPLORAR_LOGIN_HREF} />
      <MobileBottomNav currentPath="/explorar" />
    </div>
  );
}
