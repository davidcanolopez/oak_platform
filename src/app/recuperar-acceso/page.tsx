import type { Metadata } from "next";
import { AuthShell, RecoverAccessForm } from "@/components/auth";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Recuperar acceso a tu cuenta | OAK",
  description:
    "Solicita instrucciones seguras para restablecer el acceso a tu cuenta sin revelar si el correo existe.",
};

export default function RecoverAccessPage() {
  return (
    <AuthShell
      title="Recuperar acceso"
      subtitle="Introduce tu correo electrónico para recibir instrucciones si existe una cuenta asociada."
      backHref="/entrar"
      backLabel="Volver a entrar"
      crossLinks={[
        { href: "/entrar", label: "Volver a entrar en mi cuenta" },
        { href: "/registro", label: "Crear una cuenta de deportista" },
        { href: "/", label: "Volver al inicio" },
      ]}
    >
      <RecoverAccessForm />
    </AuthShell>
  );
}
