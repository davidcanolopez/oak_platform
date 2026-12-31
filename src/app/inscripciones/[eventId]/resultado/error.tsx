"use client";

import { OakIcon } from "@/components/icons/OakIcons";
import { Button } from "@/components/ui/Button";
import { InlineAlert } from "@/components/ui/InlineAlert";
import { OakLink } from "@/components/ui/OakLink";
import { StatusBadge } from "@/components/ui/StatusBadge";

export interface RegistrationOutcomeErrorProps {
  readonly error: Error & { readonly digest?: string };
  readonly reset: () => void;
}

export default function RegistrationOutcomeError({ reset }: RegistrationOutcomeErrorProps) {
  return (
    <main
      id="contenido-principal"
      tabIndex={-1}
      className="mx-auto flex min-h-screen w-full max-w-[var(--oak-container-max-width)] flex-1 flex-col gap-6 px-4 py-6 sm:px-6 md:px-8 md:py-8"
    >
      <section className="flex flex-col gap-4 rounded-[var(--oak-radius-lg)] border-2 border-[var(--oak-status-danger-border-on-light)] bg-[var(--oak-surface-raised)] p-6 shadow-[var(--oak-elevation-sm)]">
        <div className="flex flex-wrap items-center gap-2">
          <OakIcon name="status-danger" size={24} className="text-[var(--oak-text-brand)]" />
          <StatusBadge tone="danger" label="Error recuperable" />
        </div>
        <h1 className="oak-font-display m-0 text-[clamp(28px,4vw,40px)] leading-[1.1] font-bold text-[var(--oak-text-brand)]">
          No hemos podido mostrar el resultado
        </h1>
        <InlineAlert
          tone="danger"
          liveMode="polite"
          title="Error inesperado al consultar tu inscripción"
          description="Tu inscripción no se ha modificado. Puedes reintentar la carga o volver a explorar retos disponibles."
        />
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="primary" leadingIcon="action-retry" onClick={reset}>
            Reintentar
          </Button>
          <OakLink href="/explorar" variant="return">
            Explorar retos
          </OakLink>
        </div>
      </section>
    </main>
  );
}
