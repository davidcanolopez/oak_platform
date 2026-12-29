"use client";

import { StateShell } from "@/components/ui/StateShell";

export interface ProEventDetailErrorProps {
  readonly error: Error & { readonly digest?: string };
  readonly reset: () => void;
}

export default function ProEventDetailError({ reset }: ProEventDetailErrorProps) {
  return (
    <main
      id="contenido-principal"
      tabIndex={-1}
      className="mx-auto flex min-h-screen w-full max-w-[var(--oak-container-max-width)] flex-1 flex-col gap-6 px-4 py-6 sm:px-6 md:px-8 md:py-8"
    >
      <StateShell
        kind="error"
        asPageShell={true}
        title="No hemos podido mostrar este evento"
        description="Ha ocurrido un error inesperado al cargar el editor del evento. Los datos guardados no se han modificado."
        onRetry={reset}
        secondaryHref="/pro/eventos"
        secondaryLabel="Volver a Eventos"
      />
    </main>
  );
}
