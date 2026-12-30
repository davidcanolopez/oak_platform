import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import {
  buildWizardStepHref,
  RegistrationForbiddenView,
  RegistrationLoadErrorView,
  RegistrationReviewStep,
} from "@/components/registration";
import { resolveWizardSsrContext } from "@/components/registration/registration-ssr";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Paso 3 · Revisión y consentimiento | Inscripción OAK",
  description:
    "Verifica el desglose definitivo en euros, revisa el reglamento y confirma tus consentimientos explícitos.",
};

export interface RevisionPageProps {
  readonly params: Promise<{ readonly eventId: string }>;
  readonly searchParams?: Promise<Readonly<Record<string, string | string[] | undefined>>>;
}

export default async function RevisionPage({ params, searchParams }: RevisionPageProps) {
  const { eventId } = await params;
  const rawParams = searchParams ? await searchParams : {};
  const resolution = await resolveWizardSsrContext({
    eventId,
    rawDraftId: rawParams.draftId,
    currentStep: "revision",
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
          retryHref={buildWizardStepHref(eventId, "revision")}
          hasActiveOrganizerMembership={resolution.hasActiveOrganizerMembership}
        />
      );
    case "ready":
      if (!resolution.draft) {
        redirect(buildWizardStepHref(resolution.event.id, "modalidad"));
      }
      return (
        <RegistrationReviewStep
          event={resolution.event}
          initialDraft={resolution.draft}
          hasActiveOrganizerMembership={resolution.hasActiveOrganizerMembership}
        />
      );
  }
}
