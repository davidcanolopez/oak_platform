import { SkeletonBlock } from "@/components/ui/SkeletonBlock";

export default function PerfilLoading() {
  return (
    <main
      id="contenido-principal"
      tabIndex={-1}
      className="mx-auto flex min-h-screen w-full max-w-[var(--oak-container-max-width)] flex-1 flex-col gap-6 px-4 py-6 sm:px-6 md:px-8 md:py-8"
    >
      <h1 className="oak-font-display m-0 text-[clamp(28px,4vw,44px)] leading-[1.08] font-bold tracking-[-0.025em] text-[var(--oak-text-brand)]">
        Perfil y privacidad
      </h1>
      <SkeletonBlock
        variant="row"
        count={3}
        label="Cargando tu perfil y tu historial de consentimientos..."
      />
      <SkeletonBlock variant="card" count={1} label="Preparando formulario..." />
    </main>
  );
}
