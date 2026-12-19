import type { Metadata } from "next";
import {
  AuthShell,
  buildAuthRouteHref,
  LoginForm,
  sanitizeOptionalReturnTo,
  type AuthNotice,
} from "@/components/auth";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Entrar en tu cuenta | OAK",
  description: "Inicia sesión en OAK para gestionar tus retos, favoritos e inscripciones.",
};

export interface LoginPageProps {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}

function getSingleParam(
  params: Record<string, string | string[] | undefined>,
  key: "returnTo" | "motivo",
): string | undefined {
  const raw = key === "returnTo" ? params.returnTo : params.motivo;
  return typeof raw === "string" ? raw : undefined;
}

function resolveLoginNotice(motivo: string | undefined): AuthNotice | undefined {
  switch (motivo) {
    case "sesion-expirada":
      return {
        tone: "warning",
        title: "Tu sesión ha caducado",
        description: "Vuelve a iniciar sesión para continuar exactamente donde lo dejaste.",
      };
    case "requiere-acceso":
      return {
        tone: "info",
        title: "Necesitas iniciar sesión",
        description: "Entra en tu cuenta de OAK para acceder a esta sección.",
      };
    case "reautenticacion":
      return {
        tone: "warning",
        title: "Confirma tu identidad",
        description:
          "Por seguridad, vuelve a iniciar sesión antes de completar esta acción de privacidad.",
      };
    default:
      return undefined;
  }
}

export default async function LoginPage({ searchParams }: LoginPageProps) {
  const resolvedParams = searchParams ? await searchParams : {};
  const safeReturnTo = sanitizeOptionalReturnTo(getSingleParam(resolvedParams, "returnTo"));
  const initialNotice = resolveLoginNotice(getSingleParam(resolvedParams, "motivo"));

  return (
    <AuthShell
      title="Entrar en OAK"
      subtitle="Accede con tu correo y contraseña para retomar tus retos y favoritos."
      backHref="/explorar"
      backLabel="Volver a Explorar"
      crossLinks={[
        { href: "/recuperar-acceso", label: "¿Has olvidado tu contraseña? Recuperar acceso" },
        {
          href: buildAuthRouteHref("/registro", safeReturnTo),
          label: "Crear una cuenta de deportista",
        },
        { href: "/", label: "Volver al inicio" },
      ]}
    >
      <LoginForm returnTo={safeReturnTo} initialNotice={initialNotice} />
    </AuthShell>
  );
}
