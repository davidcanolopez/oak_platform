import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { ProPageChrome } from "@/components/pro/ProPageChrome";
import { resolveProSsrActor } from "@/components/pro/pro-ssr-actor";
import {
  buildCommunicationsHref,
  buildCommunicationsLoginHref,
  buildCommunicationsPath,
  canSendCommunications,
  COMMUNICATIONS_PAGE_DESCRIPTION,
  COMMUNICATIONS_PAGE_SIZE,
  COMMUNICATIONS_PAGE_TITLE,
  COMMUNICATIONS_PARTICIPANTS_PAGE_SIZE,
  isValidCommunicationsUuid,
  parseCommunicationsPageParam,
  ProCommunicationsWorkspace,
  projectBriefingParticipantOption,
  type BriefingEventSummaryClient,
  type BriefingHistoryClient,
  type BriefingParticipantOptionClient,
  type CommunicationsOrgRole,
} from "@/components/pro/communications";
import { OakLink, StateShell, StatusBadge } from "@/components/ui";
import {
  BriefingDomainError,
  createPgBriefingOutboxRepository,
  getDefaultBriefingRateLimiter,
  listEventCommunications,
  resolveConfirmationEmailConfig,
} from "@/modules/communications";
import type { ActorContext } from "@/modules/identity";
import {
  createPgOrganizationRepository,
  listActiveOrganizations,
  OrganizationDomainError,
} from "@/modules/organization";
import {
  createPgOrganizerEventsRepository,
  createPgOrganizerParticipantsRepository,
  getDefaultOrganizerEventsRateLimiter,
  getOrganizerEventDetail,
  listEventParticipants,
  OrganizerOpsDomainError,
} from "@/modules/organizer-ops";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: COMMUNICATIONS_PAGE_TITLE,
  description: COMMUNICATIONS_PAGE_DESCRIPTION,
};

export interface ProEventCommunicationsPageProps {
  readonly params: Promise<{ readonly eventId: string }>;
  readonly searchParams?: Promise<Readonly<Record<string, string | string[] | undefined>>>;
}

export type ProEventCommunicationsSsrResult =
  | {
      readonly status: "ok";
      readonly event: BriefingEventSummaryClient;
      readonly orgRole: CommunicationsOrgRole;
      readonly history: BriefingHistoryClient;
      readonly participants: readonly BriefingParticipantOptionClient[];
      readonly hasMoreParticipants: boolean;
      readonly anonymizedExcludedCount: number;
      readonly emailServiceConfigured: boolean;
    }
  | { readonly status: "not_found" }
  | { readonly status: "forbidden" }
  | { readonly status: "error" };

/**
 * Loads SSR data for /pro/eventos/[eventId]/comunicaciones within <= 4 calls (enforceRateLimit: false):
 * 1) listActiveOrganizations, 2) getOrganizerEventDetail, 3) listEventCommunications (pageSize <= 50),
 * 4) optional listEventParticipants (CONFIRMED, pageSize 50) projected strictly without PII (C-P5COM-02).
 */
export async function loadProEventCommunicationsSsrData(
  actor: ActorContext,
  rawEventId: string,
  pagina: number,
): Promise<ProEventCommunicationsSsrResult> {
  if (!isValidCommunicationsUuid(rawEventId)) {
    return { status: "not_found" };
  }

  const eventId = rawEventId.trim().toLowerCase();
  const correlationId = globalThis.crypto.randomUUID();
  const nowUtc = new Date();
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
  const orgEventsRateLimiter = getDefaultOrganizerEventsRateLimiter();

  let detail;
  try {
    detail = await getOrganizerEventDetail(eventId, {
      actor,
      organizationRepository,
      organizerEventsRepository,
      rateLimiter: orgEventsRateLimiter,
      correlationId,
      nowUtc,
      enforceRateLimit: false,
    });
  } catch (error) {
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

  const matchedOrg = activeOrgs.find(
    (org) => org.organizationId.toLowerCase() === detail.organizationId.toLowerCase(),
  );
  if (!matchedOrg) {
    return { status: "forbidden" };
  }

  const briefingRepository = createPgBriefingOutboxRepository();
  const briefingRateLimiter = getDefaultBriefingRateLimiter();

  let history: BriefingHistoryClient;
  try {
    history = await listEventCommunications(
      eventId,
      { pagina, pageSize: COMMUNICATIONS_PAGE_SIZE },
      {
        actor,
        briefingRepository,
        rateLimiter: briefingRateLimiter,
        correlationId,
        enforceRateLimit: false,
      },
    );
  } catch (error) {
    if (error instanceof BriefingDomainError && error.httpStatus === 404) {
      return { status: "not_found" };
    }
    if (
      (error instanceof OrganizationDomainError || error instanceof BriefingDomainError) &&
      error.httpStatus === 403
    ) {
      return { status: "forbidden" };
    }
    return { status: "error" };
  }

  let participants: BriefingParticipantOptionClient[] = [];
  let hasMoreParticipants = false;
  let anonymizedExcludedCount = 0;

  if (canSendCommunications(matchedOrg.orgRole) && detail.status !== "DRAFT") {
    const organizerParticipantsRepository = createPgOrganizerParticipantsRepository();
    try {
      const roster = await listEventParticipants(
        eventId,
        {
          estado: "CONFIRMED",
          pagina: 1,
          pageSize: COMMUNICATIONS_PARTICIPANTS_PAGE_SIZE,
        },
        {
          actor,
          organizationRepository,
          organizerEventsRepository,
          organizerParticipantsRepository,
          rateLimiter: orgEventsRateLimiter,
          correlationId,
          enforceRateLimit: false,
        },
      );
      hasMoreParticipants = roster.totalItems > roster.items.length;
      const eligible: BriefingParticipantOptionClient[] = [];
      for (const row of roster.items) {
        if (row.anonymizedAtUtc !== null) {
          anonymizedExcludedCount += 1;
          continue;
        }
        eligible.push(projectBriefingParticipantOption(row));
      }
      participants = eligible;
    } catch (error) {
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

  const eventSummary: BriefingEventSummaryClient = {
    id: detail.id.toLowerCase(),
    slug: detail.slug,
    title: detail.title,
    discipline: detail.discipline,
    status: detail.status,
    municipality: detail.municipality,
    locationName: detail.locationName,
    startsAtUtc: detail.startsAtUtc,
    timezone: "Europe/Madrid",
    modalities: detail.modalities.map((mod) => ({
      id: mod.id.toLowerCase(),
      name: mod.name,
      distanceMeters: mod.distanceMeters,
      level: mod.level,
    })),
  };

  return {
    status: "ok",
    event: eventSummary,
    orgRole: matchedOrg.orgRole,
    history,
    participants,
    hasMoreParticipants,
    anonymizedExcludedCount,
    emailServiceConfigured: resolveConfirmationEmailConfig().ok,
  };
}

export default async function ProEventCommunicationsPage({
  params,
  searchParams,
}: ProEventCommunicationsPageProps) {
  const { eventId } = await params;
  const rawParams = searchParams ? await searchParams : {};
  const { pagina, hadInvalidPage } = parseCommunicationsPageParam(rawParams.pagina);
  const validEventId = isValidCommunicationsUuid(eventId);
  const normalizedEventId = validEventId ? eventId.trim().toLowerCase() : "";
  const safePath = validEventId
    ? buildCommunicationsHref(normalizedEventId, pagina)
    : "/pro/eventos";
  const loginHref = buildCommunicationsLoginHref(safePath);

  const actor = await resolveProSsrActor();
  if (!actor.authenticated) {
    redirect(loginHref);
  }

  const baseBreadcrumbs = [
    { label: "Inicio", href: "/" },
    { label: "Espacio organizador", href: "/pro" },
    { label: "Eventos", href: "/pro/eventos" },
  ];

  if (actor.platformRole === "ADMIN") {
    return (
      <ProPageChrome
        currentPath={validEventId ? buildCommunicationsPath(normalizedEventId) : "/pro/eventos"}
        loginHref={loginHref}
        breadcrumbs={[...baseBreadcrumbs, { label: "Acceso restringido" }]}
      >
        <StateShell
          kind="403"
          asPageShell={true}
          title="Acceso restringido"
          description="Las cuentas de administración no pueden acceder a las comunicaciones privadas de eventos."
          primaryHref="/explorar"
          primaryLabel="Explorar retos"
          secondaryHref="/"
          secondaryLabel="Ir al inicio"
        />
      </ProPageChrome>
    );
  }

  const loaded = await loadProEventCommunicationsSsrData(actor, eventId, pagina);

  if (loaded.status === "not_found") {
    notFound();
  }

  if (loaded.status === "forbidden") {
    return (
      <ProPageChrome
        currentPath="/pro/eventos"
        loginHref={loginHref}
        breadcrumbs={[...baseBreadcrumbs, { label: "Acceso restringido" }]}
      >
        <StateShell
          kind="403"
          asPageShell={true}
          title="No tienes permiso para ver estas comunicaciones"
          description="Este evento pertenece a otra organización o tu cuenta no tiene una membresía activa de organizador."
          primaryHref="/pro/eventos"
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
        currentPath={buildCommunicationsPath(normalizedEventId)}
        activeEventId={normalizedEventId}
        loginHref={loginHref}
        breadcrumbs={[...baseBreadcrumbs, { label: "Comunicaciones" }]}
      >
        <section
          aria-live="polite"
          className="flex flex-col gap-4 rounded-[var(--oak-radius-lg)] border-2 border-[var(--oak-status-danger-border-on-light)] bg-[var(--oak-surface-raised)] p-6 shadow-[var(--oak-elevation-sm)]"
        >
          <div>
            <StatusBadge tone="danger" label="Error recuperable" />
          </div>
          <h1 className="oak-font-display m-0 text-[clamp(30px,4vw,40px)] leading-[1.1] font-bold text-[var(--oak-text-brand)]">
            No hemos podido cargar las comunicaciones
          </h1>
          <p className="m-0 max-w-2xl text-[16px] leading-[1.5] text-[var(--oak-text-primary)]">
            El servicio no está disponible temporalmente. Puedes reintentar en unos instantes.
          </p>
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <OakLink
              href={safePath}
              variant="nav"
              className="border-2 border-[var(--oak-border-control-strong)] bg-[var(--oak-action-primary-bg)] text-[var(--oak-action-primary-fg)]"
            >
              Reintentar
            </OakLink>
            <OakLink href="/pro/eventos" variant="return">
              Volver a Eventos
            </OakLink>
          </div>
        </section>
      </ProPageChrome>
    );
  }

  return (
    <ProPageChrome
      currentPath={buildCommunicationsPath(loaded.event.id)}
      activeEventId={loaded.event.id}
      loginHref={loginHref}
      breadcrumbs={[
        ...baseBreadcrumbs,
        { label: loaded.event.title, href: `/pro/eventos/${encodeURIComponent(loaded.event.id)}` },
        { label: "Comunicaciones" },
      ]}
    >
      <ProCommunicationsWorkspace
        event={loaded.event}
        orgRole={loaded.orgRole}
        initialHistory={loaded.history}
        participants={loaded.participants}
        hasMoreParticipants={loaded.hasMoreParticipants}
        anonymizedExcludedCount={loaded.anonymizedExcludedCount}
        emailServiceConfigured={loaded.emailServiceConfigured}
        hadInvalidPage={hadInvalidPage}
      />
    </ProPageChrome>
  );
}
