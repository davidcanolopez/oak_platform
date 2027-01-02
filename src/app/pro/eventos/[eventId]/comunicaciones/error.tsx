"use client";

import { Button, OakLink, StatusBadge } from "@/components/ui";

export interface ProEventCommunicationsErrorProps {
  readonly error: Error & { readonly digest?: string };
  readonly reset: () => void;
}

export default function ProEventCommunicationsError({ reset }: ProEventCommunicationsErrorProps) {
  return (
    <main
      id="contenido-principal"
      tabIndex={-1}
      className="mx-auto flex min-h-screen w-full max-w-[var(--oak-container-max-width)] flex-1 flex-col gap-6 px-4 py-6 sm:px-6 md:px-8 md:py-8"
    >
      <section
        aria-live="polite"
        className="flex flex-col gap-4 rounded-[var(--oak-radius-lg)] border-2 border-[var(--oak-status-danger-border-on-light)] bg-[var(--oak-surface-raised)] p-6 shadow-[var(--oak-elevation-sm)]"
      >
        <div>
          <StatusBadge tone="danger" label="Error recuperable" />
        </div>
        <h1 className="oak-font-display m-0 text-[clamp(30px,4vw,40px)] leading-[1.1] font-bold text-[var(--oak-text-brand)]">
          No hemos podido mostrar las comunicaciones
        </h1>
        <p className="m-0 max-w-2xl text-[16px] leading-[1.5] text-[var(--oak-text-primary)]">
          Ha ocurrido un error inesperado al cargar los lotes de comunicaciones del evento. Ningún
          envío se ha ejecutado.
        </p>
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <Button variant="primary" leadingIcon="action-retry" onClick={reset}>
            Reintentar
          </Button>
          <OakLink href="/pro/eventos" variant="return">
            Volver a Eventos
          </OakLink>
        </div>
      </section>
    </main>
  );
}
