import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import {
  buildWizardStepHref,
  RegistrationForbiddenView,
  RegistrationLoadErrorView,
  RegistrationModalityStep,
} from "@/components/registration";
import { resolveWizardSsrContext } from "@/components/registration/registration-ssr";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Paso 1 · Elegir modalidad | Inscripción OAK",
  description:
    "Selecciona la modalidad disponible, revisa el desglose en euros y guarda un borrador editable durante 7 días.",
};

export interface ModalidadPageProps {
  readonly params: Promise<{ readonly eventId: string }>;
  readonly searchParams?: Promise<Readonly<Record<string, string | string[] | undefined>>>;
}

export default async function ModalidadPage({ params, searchParams }: ModalidadPageProps) {
  const { eventId } = await params;
  const rawParams = searchParams ? await searchParams : {};
  const resolution = await resolveWizardSsrContext({
    eventId,
    rawDraftId: rawParams.draftId,
    currentStep: "modalidad",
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
          retryHref={buildWizardStepHref(eventId, "modalidad")}
          hasActiveOrganizerMembership={resolution.hasActiveOrganizerMembership}
        />
      );
    case "ready":
      return (
        <RegistrationModalityStep
          event={resolution.event}
          initialDraft={resolution.draft}
          draftExpiredNotice={resolution.draftExpiredNotice}
          hasActiveOrganizerMembership={resolution.hasActiveOrganizerMembership}
        />
      );
  }
}
