import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import {
  buildWizardStepHref,
  RegistrationForbiddenView,
  RegistrationLoadErrorView,
  RegistrationParticipantStep,
} from "@/components/registration";
import { resolveWizardSsrContext } from "@/components/registration/registration-ssr";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Paso 2 · Datos del participante | Inscripción OAK",
  description:
    "Introduce y revisa los datos mínimos del participante bajo las garantías de privacidad D1-09 en OAK.",
};

export interface DatosPageProps {
  readonly params: Promise<{ readonly eventId: string }>;
  readonly searchParams?: Promise<Readonly<Record<string, string | string[] | undefined>>>;
}

export default async function DatosPage({ params, searchParams }: DatosPageProps) {
  const { eventId } = await params;
  const rawParams = searchParams ? await searchParams : {};
  const resolution = await resolveWizardSsrContext({
    eventId,
    rawDraftId: rawParams.draftId,
    currentStep: "datos",
  });

  switch (resolution.status) {
    case "redirect_login":
    case "redirect_step":
      redirect(resolution.href);
    case "forbidden_admin":
      return <RegistrationForbiddenView kind="admin" />;
    case "forbidden_registration":
      return (
        <RegistrationForbiddenView
          kind="registration"
          hasActiveOrganizerMembership={resolution.hasActiveOrganizerMembership}
        />
      );
    case "not_found":
      notFound();
    case "error":
      return (
        <RegistrationLoadErrorView
          retryHref={buildWizardStepHref(eventId, "datos")}
          hasActiveOrganizerMembership={resolution.hasActiveOrganizerMembership}
        />
      );
    case "ready":
      if (!resolution.draft) {
        redirect(buildWizardStepHref(resolution.event.id, "modalidad"));
      }
      return (
        <RegistrationParticipantStep
          event={resolution.event}
          initialDraft={resolution.draft}
          profilePrefill={resolution.profilePrefill}
          hasActiveOrganizerMembership={resolution.hasActiveOrganizerMembership}
        />
      );
  }
}
