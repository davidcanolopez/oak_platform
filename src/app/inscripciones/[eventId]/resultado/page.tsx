import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import {
  buildOutcomePath,
  extractSingleQueryParam,
  isStrictUuid,
  OutcomeDraftExpiredView,
  OutcomeInvalidRegistrationIdView,
  OutcomeLoadErrorView,
  RegistrationForbiddenView,
  RegistrationOutcomeView,
} from "@/components/registration";
import { resolveOutcomeSsrContext } from "@/components/registration/registration-outcome-ssr";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Resultado de inscripción | Inscripción OAK",
  description:
    "Consulta el estado actualizado de tu inscripción y de tu pago confirmado por el servidor.",
};

export interface ResultadoPageProps {
  readonly params: Promise<{ readonly eventId: string }>;
  readonly searchParams?: Promise<Readonly<Record<string, string | string[] | undefined>>>;
}

export default async function ResultadoPage({ params, searchParams }: ResultadoPageProps) {
  const { eventId } = await params;
  const rawParams = searchParams ? await searchParams : {};
  const rawRegistrationId = rawParams.registrationId;

  const resolution = await resolveOutcomeSsrContext({
    eventId,
    rawRegistrationId,
  });

  switch (resolution.status) {
    case "redirect_login":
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
    case "invalid_registration_id":
      return (
        <OutcomeInvalidRegistrationIdView
          hasActiveOrganizerMembership={resolution.hasActiveOrganizerMembership}
        />
      );
    case "draft_expired":
      return (
        <OutcomeDraftExpiredView
          hasActiveOrganizerMembership={resolution.hasActiveOrganizerMembership}
        />
      );
    case "error": {
      const singleRegId = extractSingleQueryParam(rawRegistrationId);
      const retryHref =
        isStrictUuid(eventId) && singleRegId !== null && isStrictUuid(singleRegId)
          ? buildOutcomePath(eventId, singleRegId)
          : "/explorar";
      return (
        <OutcomeLoadErrorView
          retryHref={retryHref}
          hasActiveOrganizerMembership={resolution.hasActiveOrganizerMembership}
        />
      );
    }
    case "ready":
      return (
        <RegistrationOutcomeView
          eventId={resolution.eventId}
          initialOutcome={resolution.initialOutcome}
          initialDetail={resolution.initialDetail}
          initialNowIsoUtc={resolution.initialNowIsoUtc}
          hasActiveOrganizerMembership={resolution.hasActiveOrganizerMembership}
        />
      );
  }
}
