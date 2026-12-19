import type { Metadata } from "next";
import {
  AuthShell,
  buildAuthRouteHref,
  NEUTRAL_REGISTER_NOTICE_ES,
  RegisterForm,
  sanitizeOptionalReturnTo,
  type AuthNotice,
} from "@/components/auth";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Crear cuenta de deportista | OAK",
  description:
    "Crea tu cuenta en OAK para guardar retos en favoritos, inscribirte y seguir tu trayectoria.",
};

export interface RegisterPageProps {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}

function getSingleParam(
  params: Record<string, string | string[] | undefined>,
  key: "returnTo" | "estado",
): string | undefined {
  const raw = key === "returnTo" ? params.returnTo : params.estado;
  return typeof raw === "string" ? raw : undefined;
}

function resolveRegisterNotice(estado: string | undefined): AuthNotice | undefined {
  if (estado === "verificacion-enviada") {
    return {
      tone: "info",
      title: "Revisa tu correo electrónico",
      description: NEUTRAL_REGISTER_NOTICE_ES,
    };
  }
  return undefined;
}

export default async function RegisterPage({ searchParams }: RegisterPageProps) {
  const resolvedParams = searchParams ? await searchParams : {};
  const safeReturnTo = sanitizeOptionalReturnTo(getSingleParam(resolvedParams, "returnTo"));
  const initialNotice = resolveRegisterNotice(getSingleParam(resolvedParams, "estado"));

  return (
    <AuthShell
      title="Crea tu cuenta en OAK"
      subtitle="Solo necesitas tu correo electrónico, una contraseña segura y aceptar la política de privacidad."
      backHref="/explorar"
      backLabel="Volver a Explorar"
      crossLinks={[
        { href: buildAuthRouteHref("/entrar", safeReturnTo), label: "Ya tengo cuenta: entrar" },
        { href: "/recuperar-acceso", label: "Recuperar acceso" },
        { href: "/", label: "Volver al inicio" },
      ]}
    >
      <RegisterForm returnTo={safeReturnTo} initialNotice={initialNotice} />
    </AuthShell>
  );
}
