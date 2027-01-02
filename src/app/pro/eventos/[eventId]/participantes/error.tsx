"use client";

import { ProOpsErrorPanel } from "@/components/pro/ProDashboardSummary";

export interface ProParticipantsErrorProps {
  readonly error: Error & { readonly digest?: string };
  readonly reset: () => void;
}

export default function ProParticipantsError({ reset }: ProParticipantsErrorProps) {
  return (
    <main
      id="contenido-principal"
      tabIndex={-1}
      className="mx-auto flex min-h-screen w-full max-w-[var(--oak-container-max-width)] flex-1 flex-col gap-6 px-4 py-6 sm:px-6 md:px-8 md:py-8"
    >
      <ProOpsErrorPanel
        title="No hemos podido mostrar los participantes"
        description="Ha ocurrido un error inesperado al cargar el listado de participantes. Ningún dato guardado se ha modificado."
        onRetry={reset}
        secondaryHref="/pro/eventos"
        secondaryLabel="Volver a Eventos"
      />
    </main>
  );
}
