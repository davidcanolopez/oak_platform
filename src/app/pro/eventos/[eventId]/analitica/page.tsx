import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import {
  buildProAnalyticsHref,
  buildProLoginHref,
  isValidUuid,
  parseProAnalyticsParams,
  PRO_ANALYTICS_DESCRIPTION,
  PRO_ANALYTICS_FALLBACK_TITLE,
  PRO_ANALYTICS_MAX_MODALITIES_SSR,
  PRO_EVENTS_PATH,
  ProAnalyticsWorkspace,
  ProOpsErrorPanel,
  ProPageChrome,
  toProEventAnalyticsClient,
  type ProAnalyticsBreakdownRowClient,
  type ProEventAnalyticsClient,
  type ProEventModalityOptionClient,
  type ProEventStatus,
} from "@/components/pro";
import { resolveProSsrActor } from "@/components/pro/pro-ssr-actor";
import { StateShell } from "@/components/ui";
import type { ActorContext } from "@/modules/identity";
import {
  createPgOrganizationRepository,
  listActiveOrganizations,
  OrganizationDomainError,
} from "@/modules/organization";
import {
  createPgOrganizerAnalyticsRepository,
  createPgOrganizerEventsRepository,
  getDefaultOrganizerEventsRateLimiter,
  getEventAnalytics,
  getOrganizerEventDetail,
  OrganizerOpsDomainError,
} from "@/modules/organizer-ops";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: PRO_ANALYTICS_FALLBACK_TITLE,
  description: PRO_ANALYTICS_DESCRIPTION,
};

export interface ProAnalyticsPageProps {
  readonly params: Promise<{ readonly eventId: string }>;
  readonly searchParams?: Promise<Readonly<Record<string, string | string[] | undefined>>>;
}

export type ProAnalyticsSsrResult =
  | {
      readonly status: "ready";
      readonly eventId: string;
      readonly eventTitle: string;
      readonly eventStatus: ProEventStatus;
      readonly modalities: readonly ProEventModalityOptionClient[];
      readonly activeModalityName: string | null;
      readonly analytics: ProEventAnalyticsClient;
      readonly breakdownRows: readonly ProAnalyticsBreakdownRowClient[];
      readonly hasTruncatedModalities: boolean;
    }
  | {
      readonly status: "no_capacity";
      readonly eventId: string;
      readonly eventTitle: string;
      readonly eventStatus: ProEventStatus;
      readonly modalities: readonly ProEventModalityOptionClient[];
      readonly activeModalityName: string | null;
    }
  | { readonly status: "not_found" }
  | { readonly status: "forbidden" }
  | { readonly status: "error" };

/**
 * Loads /analitica SSR data strictly sequentially (never Promise.all due to mono-session PGlite)
 * within the 15-call budget: listActiveOrganizations + getOrganizerEventDetail + total + up to 12 modalities.
 */
export async function loadProAnalyticsSsrData(
  actor: ActorContext,
  eventId: string,
  modalidadId: string | null,
): Promise<ProAnalyticsSsrResult> {
  if (!isValidUuid(eventId)) {
    return { status: "not_found" };
  }
  const normalizedEventId = eventId.toLowerCase();

  const organizationRepository = createPgOrganizationRepository();
  let activeOrgs;
  try {
    activeOrgs = await listActiveOrganizations(actor, { organizationRepository });
  } catch (error) {
    if (error instanceof OrganizationDomainError && error.httpStatus === 403) {
      return { status: "forbidden" };
    }
    return { status: "error" };
  }

  if (activeOrgs.length === 0) {
    return { status: "forbidden" };
  }

  const organizerEventsRepository = createPgOrganizerEventsRepository();
  const organizerAnalyticsRepository = createPgOrganizerAnalyticsRepository();
  const rateLimiter = getDefaultOrganizerEventsRateLimiter();
  const correlationId = globalThis.crypto.randomUUID();
  const analyticsDeps = {
    actor,
    organizationRepository,
    organizerEventsRepository,
    organizerAnalyticsRepository,
    rateLimiter,
    correlationId,
    enforceRateLimit: false,
  };

  let eventTitle = "";
  let eventStatus: ProEventStatus = "DRAFT";
  let modalities: ProEventModalityOptionClient[] = [];
  let activeModalityName: string | null = null;

  try {
    const detail = await getOrganizerEventDetail(normalizedEventId, {
      actor,
      organizationRepository,
      organizerEventsRepository,
      rateLimiter,
      correlationId,
      nowUtc: new Date(),
      enforceRateLimit: false,
    });

    const matchedOrg = activeOrgs.find(
      (org) => org.organizationId.toLowerCase() === detail.organizationId.toLowerCase(),
    );
    if (!matchedOrg) {
      return { status: "forbidden" };
    }

    eventTitle = detail.title;
    eventStatus = detail.status;
    modalities = detail.modalities.map((mod) => ({ id: mod.id, name: mod.name }));
    activeModalityName = modalidadId
      ? (modalities.find((mod) => mod.id.toLowerCase() === modalidadId.toLowerCase())?.name ?? null)
      : null;

    const totalAnalytics = await getEventAnalytics(
      normalizedEventId,
      modalidadId ? { modalidadId } : {},
      analyticsDeps,
    );

    const breakdownRows: ProAnalyticsBreakdownRowClient[] = [];
    let hasTruncatedModalities = false;

    if (modalidadId) {
      breakdownRows.push({
        modalityId: modalidadId,
        label: activeModalityName ?? "Modalidad seleccionada",
        confirmedCount: totalAnalytics.confirmedCount,
        capacityLimit: totalAnalytics.capacityLimit,
        occupancyPercent: totalAnalytics.occupancyPercentage,
        revenueCents: totalAnalytics.grossTestRevenueCents,
      });
    } else {
      hasTruncatedModalities = modalities.length > PRO_ANALYTICS_MAX_MODALITIES_SSR;
      const modalitiesToLoad = modalities.slice(0, PRO_ANALYTICS_MAX_MODALITIES_SSR);
      for (const modality of modalitiesToLoad) {
        try {
          const modAnalytics = await getEventAnalytics(
            normalizedEventId,
            { modalidadId: modality.id },
            analyticsDeps,
          );
          breakdownRows.push({
            modalityId: modality.id,
            label: modality.name,
            confirmedCount: modAnalytics.confirmedCount,
            capacityLimit: modAnalytics.capacityLimit,
            occupancyPercent: modAnalytics.occupancyPercentage,
            revenueCents: modAnalytics.grossTestRevenueCents,
          });
        } catch (modalityError) {
          if (
            modalityError instanceof OrganizerOpsDomainError &&
            modalityError.httpStatus === 422 &&
            modalityError.code === "ANALYTICS_EVENT_HAS_NO_CAPACITY"
          ) {
            continue;
          }
          throw modalityError;
        }
      }
    }

    return {
      status: "ready",
      eventId: detail.id,
      eventTitle,
      eventStatus,
      modalities,
      activeModalityName,
      analytics: toProEventAnalyticsClient(totalAnalytics),
      breakdownRows,
      hasTruncatedModalities,
    };
  } catch (error) {
    if (
      error instanceof OrganizerOpsDomainError &&
      error.httpStatus === 422 &&
      error.code === "ANALYTICS_EVENT_HAS_NO_CAPACITY"
    ) {
      return {
        status: "no_capacity",
        eventId: normalizedEventId,
        eventTitle,
        eventStatus,
        modalities,
        activeModalityName,
      };
    }
    if (error instanceof OrganizerOpsDomainError && error.httpStatus === 404) {
      return { status: "not_found" };
    }
    if (
      (error instanceof OrganizationDomainError || error instanceof OrganizerOpsDomainError) &&
      error.httpStatus === 403
    ) {
      return { status: "forbidden" };
    }
    return { status: "error" };
  }
}

export default async function ProAnalyticsPage({ params, searchParams }: ProAnalyticsPageProps) {
  const { eventId } = await params;
  const rawParams = searchParams ? await searchParams : {};
  const parsed = parseProAnalyticsParams(rawParams);
  const safePath = isValidUuid(eventId)
    ? buildProAnalyticsHref(eventId.toLowerCase(), parsed.modalidadId)
    : PRO_EVENTS_PATH;
  const loginHref = buildProLoginHref(safePath);

  const actor = await resolveProSsrActor();
  if (!actor.authenticated) {
    redirect(loginHref);
  }

  const baseBreadcrumbs = [
    { label: "Inicio", href: "/" },
    { label: "Espacio organizador", href: "/pro" },
    { label: "Eventos", href: PRO_EVENTS_PATH },
  ];

  if (actor.platformRole === "ADMIN") {
    return (
      <ProPageChrome
        currentPath={
          isValidUuid(eventId) ? `${PRO_EVENTS_PATH}/${eventId}/analitica` : PRO_EVENTS_PATH
        }
        activeEventId={isValidUuid(eventId) ? eventId.toLowerCase() : undefined}
        loginHref={loginHref}
        breadcrumbs={[...baseBreadcrumbs, { label: "Acceso restringido" }]}
      >
        <StateShell
          kind="403"
          asPageShell={true}
          title="Acceso restringido"
          description="Las cuentas de administración no pueden acceder a la analítica privada del evento."
          primaryHref="/explorar"
          primaryLabel="Explorar retos"
          secondaryHref="/"
          secondaryLabel="Ir al inicio"
        />
      </ProPageChrome>
    );
  }

  const loaded = await loadProAnalyticsSsrData(actor, eventId, parsed.modalidadId);

  if (loaded.status === "not_found") {
    notFound();
  }

  if (loaded.status === "forbidden") {
    return (
      <ProPageChrome
        currentPath={PRO_EVENTS_PATH}
        loginHref={loginHref}
        breadcrumbs={[...baseBreadcrumbs, { label: "Acceso restringido" }]}
      >
        <StateShell
          kind="403"
          asPageShell={true}
          title="No tienes permiso para ver la analítica"
          description="Este evento pertenece a otra organización o tu cuenta no dispone de una membresía activa de organizador."
          primaryHref={PRO_EVENTS_PATH}
          primaryLabel="Volver a Eventos"
          secondaryHref="/"
          secondaryLabel="Ir al inicio"
        />
      </ProPageChrome>
    );
  }

  if (loaded.status === "error") {
    return (
      <ProPageChrome
        currentPath={`${PRO_EVENTS_PATH}/${eventId}/analitica`}
        activeEventId={eventId.toLowerCase()}
        loginHref={loginHref}
        breadcrumbs={[...baseBreadcrumbs, { label: "Analítica" }]}
      >
        <ProOpsErrorPanel
          title="No hemos podido cargar la analítica"
          description="El servicio no está disponible temporalmente. Puedes reintentar la consulta en unos instantes."
          retryHref={safePath}
          secondaryHref={PRO_EVENTS_PATH}
          secondaryLabel="Volver a Eventos"
        />
      </ProPageChrome>
    );
  }

  if (loaded.status === "no_capacity") {
    return (
      <ProPageChrome
        currentPath={`${PRO_EVENTS_PATH}/${loaded.eventId}/analitica`}
        activeEventId={loaded.eventId}
        loginHref={loginHref}
        breadcrumbs={[
          ...baseBreadcrumbs,
          { label: loaded.eventTitle, href: `${PRO_EVENTS_PATH}/${loaded.eventId}` },
          { label: "Analítica" },
        ]}
      >
        <ProAnalyticsWorkspace
          eventId={loaded.eventId}
          eventTitle={loaded.eventTitle}
          eventStatus={loaded.eventStatus}
          modalities={loaded.modalities}
          activeModalityId={parsed.modalidadId}
          activeModalityName={loaded.activeModalityName}
          analytics={null}
          breakdownRows={[]}
          noCapacity={true}
          hasTruncatedModalities={false}
          hadInvalidParams={parsed.hadInvalidParams}
        />
      </ProPageChrome>
    );
  }

  return (
    <ProPageChrome
      currentPath={`${PRO_EVENTS_PATH}/${loaded.eventId}/analitica`}
      activeEventId={loaded.eventId}
      loginHref={loginHref}
      breadcrumbs={[
        ...baseBreadcrumbs,
        { label: loaded.eventTitle, href: `${PRO_EVENTS_PATH}/${loaded.eventId}` },
        { label: "Analítica" },
      ]}
    >
      <ProAnalyticsWorkspace
        eventId={loaded.eventId}
        eventTitle={loaded.eventTitle}
        eventStatus={loaded.eventStatus}
        modalities={loaded.modalities}
        activeModalityId={parsed.modalidadId}
        activeModalityName={loaded.activeModalityName}
        analytics={loaded.analytics}
        breakdownRows={loaded.breakdownRows}
        noCapacity={false}
        hasTruncatedModalities={loaded.hasTruncatedModalities}
        hadInvalidParams={parsed.hadInvalidParams}
      />
    </ProPageChrome>
  );
}
