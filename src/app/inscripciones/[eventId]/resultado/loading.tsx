import { SkeletonBlock } from "@/components/ui/SkeletonBlock";

export default function RegistrationOutcomeLoading() {
  return (
    <main
      id="contenido-principal"
      tabIndex={-1}
      className="mx-auto flex min-h-screen w-full max-w-[var(--oak-container-max-width)] flex-1 flex-col gap-6 px-4 py-6 sm:px-6 md:px-8 md:py-8"
    >
      <h1 className="oak-font-display m-0 text-[clamp(28px,4vw,42px)] leading-[1.08] font-bold tracking-[-0.025em] text-[var(--oak-text-brand)]">
        Resultado de inscripción
      </h1>
      <SkeletonBlock
        variant="row"
        count={3}
        label="Comprobando el estado confirmado de tu inscripción..."
      />
      <SkeletonBlock variant="card" count={1} label="Preparando resumen del resultado..." />
    </main>
  );
}
