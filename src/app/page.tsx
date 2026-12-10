import { OakLogo } from "@/components/ui/OakLogo";
import { StatusBadge } from "@/components/ui/StatusBadge";

export default function BootstrapPage() {
  return (
    <main
      id="contenido-principal"
      tabIndex={-1}
      className="mx-auto flex min-h-screen max-w-3xl flex-col justify-center gap-6 px-4 py-12 sm:px-8"
    >
      <section className="flex flex-col gap-4 rounded-[var(--oak-radius-lg)] border-2 border-[var(--oak-border-control-default)] bg-[var(--oak-surface-raised)] p-6 shadow-[var(--oak-elevation-sm)] sm:p-8">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--oak-border-divider-decorative)] pb-4">
          <OakLogo variant="primary" lockup="full" height={36} />
          <StatusBadge tone="success" label="Design system WCAG 2.2 AA activo" />
        </div>

        <h1 className="oak-font-display m-0 text-[clamp(32px,4vw,48px)] leading-[1.05] font-bold tracking-[-0.03em] text-[var(--oak-text-brand)]">
          Base técnica inicial de OAK
        </h1>

        <p className="m-0 text-[16px] leading-[1.5] text-[var(--oak-text-primary)]">
          Entorno de arranque técnico preparado con tokens canónicos, tipografías locales Sora e
          Inter y primitivas UI accesibles para verificación de compilación, tipos, pruebas y
          controles de calidad. Las rutas funcionales de producto se habilitarán de forma
          incremental en los hitos siguientes.
        </p>
      </section>
    </main>
  );
}
