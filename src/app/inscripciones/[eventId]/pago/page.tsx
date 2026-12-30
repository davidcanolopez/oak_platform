import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import {
  buildWizardStepHref,
  RegistrationForbiddenView,
  RegistrationLoadErrorView,
  RegistrationPaymentStep,
} from "@/components/registration";
import { resolveWizardSsrContext } from "@/components/registration/registration-ssr";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Paso 4 · Confirmación y pago | Inscripción OAK",
  description:
    "Confirma tu inscripción gratuita sin tarjeta o completa el pago seguro en Stripe Checkout (modo test).",
};

export interface PagoPageProps {
  readonly params: Promise<{ readonly eventId: string }>;
  readonly searchParams?: Promise<Readonly<Record<string, string | string[] | undefined>>>;
}

export default async function PagoPage({ params, searchParams }: PagoPageProps) {
  const { eventId } = await params;
  const rawParams = searchParams ? await searchParams : {};
  const checkoutParam = Array.isArray(rawParams.checkout)
    ? rawParams.checkout[0]
    : rawParams.checkout;
  const checkoutCancelled = checkoutParam === "cancelled";

  const resolution = await resolveWizardSsrContext({
    eventId,
    rawDraftId: rawParams.draftId,
    currentStep: "pago",
    checkoutCancelled,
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
          retryHref={buildWizardStepHref(eventId, "pago")}
          hasActiveOrganizerMembership={resolution.hasActiveOrganizerMembership}
        />
      );
    case "ready":
      if (!resolution.draft) {
        redirect(buildWizardStepHref(resolution.event.id, "modalidad"));
      }
      return (
        <RegistrationPaymentStep
          event={resolution.event}
          initialDraft={resolution.draft}
          checkoutCancelled={checkoutCancelled}
          hasActiveOrganizerMembership={resolution.hasActiveOrganizerMembership}
        />
      );
  }
}
