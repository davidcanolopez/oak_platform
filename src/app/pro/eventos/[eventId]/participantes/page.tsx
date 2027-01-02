import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import {
  buildProLoginHref,
  buildProParticipantsHref,
  isValidUuid,
  parseProParticipantsParams,
  PRO_EVENTS_PATH,
  PRO_PARTICIPANTS_DESCRIPTION,
  PRO_PARTICIPANTS_FALLBACK_TITLE,
  ProOpsErrorPanel,
  ProPageChrome,
  ProParticipantsWorkspace,
  sanitizeParticipantDetail,
  type ProEventModalityOptionClient,
  type ProEventStatus,
  type ProOrgRole,
  type ProParticipantDetailClient,
} from "@/components/pro";
import { resolveProSsrActor } from "@/components/pro/pro-ssr-actor";
import { StateShell, type ParticipantRegistrationStatus } from "@/components/ui";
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
  title: PRO_PARTICIPANTS_FALLBACK_TITLE,
  description: PRO_PARTICIPANTS_DESCRIPTION,
};

export interface ProParticipantsPageProps {
  readonly params: Promise<{ readonly eventId: string }>;
  readonly searchParams?: Promise<Readonly<Record<string, string | string[] | undefined>>>;
}

export type ProParticipantsSsrResult =
  | {
      readonly status: "ready";
      readonly eventId: string;
      readonly eventTitle: string;
      readonly eventStatus: ProEventStatus;
      readonly orgRole: ProOrgRole;
      readonly modalities: readonly ProEventModalityOptionClient[];
      readonly participants: readonly ProParticipantDetailClient[];
      readonly pagina: number;
      readonly pageSize: number;
      readonly totalItems: number;
      readonly totalPages: number;
      readonly hasForeignModalityFilter: boolean;
    }
  | { readonly status: "not_found" }
  | { readonly status: "forbidden" }
  | { readonly status: "error" };

/**
 * Loads /participantes SSR data within strict 3-call sequential budget (enforceRateLimit: false).
 */
export async function loadProParticipantsSsrData(
  actor: ActorContext,
  eventId: string,
  filters: {
    readonly modalidadId: string | null;
    readonly estado: ParticipantRegistrationStatus | null;
    readonly pagina: number;
    readonly pageSize: number;
  },
): Promise<ProParticipantsSsrResult> {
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
  const rateLimiter = getDefaultOrganizerEventsRateLimiter();
  const correlationId = globalThis.crypto.randomUUID();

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

    const roster = await listEventParticipants(
      normalizedEventId,
      {
        ...(filters.modalidadId ? { modalidadId: filters.modalidadId } : {}),
        ...(filters.estado ? { estado: filters.estado } : {}),
        pagina: filters.pagina,
        pageSize: filters.pageSize,
      },
      {
        actor,
        organizationRepository,
        organizerEventsRepository,
        organizerParticipantsRepository: createPgOrganizerParticipantsRepository(),
        rateLimiter,
        correlationId,
        enforceRateLimit: false,
      },
    );

    const modalities = detail.modalities.map((mod) => ({ id: mod.id, name: mod.name }));
    const hasForeignModalityFilter = Boolean(
      filters.modalidadId &&
      !modalities.some((mod) => mod.id.toLowerCase() === filters.modalidadId?.toLowerCase()),
    );

    return {
      status: "ready",
      eventId: detail.id,
      eventTitle: detail.title,
      eventStatus: detail.status,
      orgRole: matchedOrg.orgRole,
      modalities,
      participants: roster.items.map(sanitizeParticipantDetail),
      pagina: roster.pagina,
      pageSize: roster.pageSize,
      totalItems: roster.totalItems,
      totalPages: roster.totalPages,
      hasForeignModalityFilter,
    };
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

export default async function ProParticipantsPage({
  params,
  searchParams,
}: ProParticipantsPageProps) {
  const { eventId } = await params;
  const rawParams = searchParams ? await searchParams : {};
  const parsed = parseProParticipantsParams(rawParams);
  const safePath = isValidUuid(eventId)
    ? buildProParticipantsHref(eventId.toLowerCase(), {
        modalidadId: parsed.modalidadId,
        estado: parsed.estado,
        pagina: parsed.pagina,
        pageSize: parsed.pageSize,
      })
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
          isValidUuid(eventId) ? `${PRO_EVENTS_PATH}/${eventId}/participantes` : PRO_EVENTS_PATH
        }
        activeEventId={isValidUuid(eventId) ? eventId.toLowerCase() : undefined}
        loginHref={loginHref}
        breadcrumbs={[...baseBreadcrumbs, { label: "Acceso restringido" }]}
      >
        <StateShell
          kind="403"
          asPageShell={true}
          title="Acceso restringido"
          description="Las cuentas de administración no pueden acceder al listado privado de participantes."
          primaryHref="/explorar"
          primaryLabel="Explorar retos"
          secondaryHref="/"
          secondaryLabel="Ir al inicio"
        />
      </ProPageChrome>
    );
  }

  const loaded = await loadProParticipantsSsrData(actor, eventId, {
    modalidadId: parsed.modalidadId,
    estado: parsed.estado,
    pagina: parsed.pagina,
    pageSize: parsed.pageSize,
  });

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
          title="No tienes permiso para ver los participantes"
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
        currentPath={`${PRO_EVENTS_PATH}/${eventId}/participantes`}
        activeEventId={eventId.toLowerCase()}
        loginHref={loginHref}
        breadcrumbs={[...baseBreadcrumbs, { label: "Participantes" }]}
      >
        <ProOpsErrorPanel
          title="No hemos podido cargar los participantes"
          description="El servicio no está disponible temporalmente. Puedes reintentar la consulta en unos instantes."
          retryHref={safePath}
          secondaryHref={PRO_EVENTS_PATH}
          secondaryLabel="Volver a Eventos"
        />
      </ProPageChrome>
    );
  }

  return (
    <ProPageChrome
      currentPath={`${PRO_EVENTS_PATH}/${loaded.eventId}/participantes`}
      activeEventId={loaded.eventId}
      loginHref={loginHref}
      breadcrumbs={[
        ...baseBreadcrumbs,
        { label: loaded.eventTitle, href: `${PRO_EVENTS_PATH}/${loaded.eventId}` },
        { label: "Participantes" },
      ]}
    >
      <ProParticipantsWorkspace
        eventId={loaded.eventId}
        eventTitle={loaded.eventTitle}
        eventStatus={loaded.eventStatus}
        orgRole={loaded.orgRole}
        modalities={loaded.modalities}
        participants={loaded.participants}
        activeModalityId={parsed.modalidadId}
        activeStatus={parsed.estado}
        pagina={loaded.pagina}
        pageSize={loaded.pageSize}
        totalItems={loaded.totalItems}
        totalPages={loaded.totalPages}
        hadInvalidParams={parsed.hadInvalidParams}
        hasForeignModalityFilter={loaded.hasForeignModalityFilter}
      />
    </ProPageChrome>
  );
}
