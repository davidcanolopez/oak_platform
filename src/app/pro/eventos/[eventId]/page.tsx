import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import {
  buildProEventDetailHref,
  buildProLoginHref,
  isValidUuid,
  parseProEventViewParam,
  PRO_EVENT_DETAIL_DESCRIPTION,
  PRO_EVENT_DETAIL_FALLBACK_TITLE,
  PRO_EVENTS_PATH,
  ProEventEditorWorkspace,
  ProEventPublicPreview,
  ProPageChrome,
  toProEventEditorData,
  toProEventPreviewData,
  type ProEventEditorDataClient,
  type ProEventPreviewDataClient,
  type ProEventView,
  type ProOrgRole,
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
  createPgOrganizerEventsRepository,
  getDefaultOrganizerEventsRateLimiter,
  getOrganizerEventDetail,
  getOrganizerEventPublicPreview,
  OrganizerOpsDomainError,
} from "@/modules/organizer-ops";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: PRO_EVENT_DETAIL_FALLBACK_TITLE,
  description: PRO_EVENT_DETAIL_DESCRIPTION,
};

export interface ProEventDetailPageProps {
  readonly params: Promise<{ readonly eventId: string }>;
  readonly searchParams?: Promise<Readonly<Record<string, string | string[] | undefined>>>;
}

export type ProEventDetailSsrResult =
  | {
      readonly status: "preview";
      readonly preview: ProEventPreviewDataClient;
    }
  | {
      readonly status: "editor";
      readonly event: ProEventEditorDataClient;
      readonly orgRole: ProOrgRole;
    }
  | { readonly status: "not_found" }
  | { readonly status: "forbidden" }
  | { readonly status: "error" };

/**
 * Loads either strictly athlete-safe preview (getOrganizerEventPublicPreview) OR private editor detail
 * (getOrganizerEventDetail), never mixing privateOps/organizationId/publishChecklist into preview props.
 */
export async function loadProEventDetailSsrData(
  actor: ActorContext,
  eventId: string,
  view: ProEventView,
): Promise<ProEventDetailSsrResult> {
  if (!isValidUuid(eventId)) {
    return { status: "not_found" };
  }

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
  const commonDeps = {
    actor,
    organizationRepository,
    organizerEventsRepository,
    rateLimiter,
    correlationId: globalThis.crypto.randomUUID(),
    nowUtc: new Date(),
    enforceRateLimit: false,
  };

  try {
    if (view === "vista-previa") {
      const preview = await getOrganizerEventPublicPreview(eventId, commonDeps);
      return {
        status: "preview",
        preview: toProEventPreviewData(preview),
      };
    }

    const detail = await getOrganizerEventDetail(eventId, commonDeps);
    const matchedOrg = activeOrgs.find(
      (org) => org.organizationId.toLowerCase() === detail.organizationId.toLowerCase(),
    );
    if (!matchedOrg) {
      return { status: "forbidden" };
    }

    return {
      status: "editor",
      event: toProEventEditorData(detail),
      orgRole: matchedOrg.orgRole,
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

export default async function ProEventDetailPage({
  params,
  searchParams,
}: ProEventDetailPageProps) {
  const { eventId } = await params;
  const rawParams = searchParams ? await searchParams : {};
  const { view, hadInvalidView } = parseProEventViewParam(rawParams.vista);
  const safePath = isValidUuid(eventId)
    ? buildProEventDetailHref(eventId.toLowerCase(), view)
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
        currentPath={isValidUuid(eventId) ? `${PRO_EVENTS_PATH}/${eventId}` : PRO_EVENTS_PATH}
        loginHref={loginHref}
        breadcrumbs={[...baseBreadcrumbs, { label: "Acceso restringido" }]}
      >
        <StateShell
          kind="403"
          asPageShell={true}
          title="Acceso restringido"
          description="Las cuentas de administración no pueden acceder a la gestión privada de eventos."
          primaryHref="/explorar"
          primaryLabel="Explorar retos"
          secondaryHref="/"
          secondaryLabel="Ir al inicio"
        />
      </ProPageChrome>
    );
  }

  const loaded = await loadProEventDetailSsrData(actor, eventId, view);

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
          title="No tienes permiso para ver este evento"
          description="Este evento pertenece a otra organización o tu cuenta no tiene una membresía activa de organizador."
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
        currentPath={`${PRO_EVENTS_PATH}/${eventId}`}
        activeEventId={eventId}
        loginHref={loginHref}
        breadcrumbs={[...baseBreadcrumbs, { label: "Gestión de evento" }]}
      >
        <StateShell
          kind="error"
          asPageShell={true}
          title="No hemos podido cargar este evento"
          description="El servicio no está disponible temporalmente. Puedes reintentar en unos instantes."
          primaryHref={safePath}
          primaryLabel="Reintentar"
          secondaryHref={PRO_EVENTS_PATH}
          secondaryLabel="Volver a Eventos"
        />
      </ProPageChrome>
    );
  }

  if (loaded.status === "preview") {
    return (
      <ProPageChrome
        currentPath={`${PRO_EVENTS_PATH}/${loaded.preview.id}`}
        activeEventId={loaded.preview.id}
        loginHref={loginHref}
        breadcrumbs={[...baseBreadcrumbs, { label: loaded.preview.title }]}
      >
        <ProEventPublicPreview
          eventId={loaded.preview.id}
          preview={loaded.preview}
          hadInvalidView={hadInvalidView}
        />
      </ProPageChrome>
    );
  }

  const editorView: Exclude<ProEventView, "vista-previa"> =
    view === "vista-previa" ? "edicion" : view;

  return (
    <ProPageChrome
      currentPath={`${PRO_EVENTS_PATH}/${loaded.event.id}`}
      activeEventId={loaded.event.id}
      loginHref={loginHref}
      breadcrumbs={[...baseBreadcrumbs, { label: loaded.event.title }]}
    >
      <ProEventEditorWorkspace
        event={loaded.event}
        activeView={editorView}
        orgRole={loaded.orgRole}
        hadInvalidView={hadInvalidView}
      />
    </ProPageChrome>
  );
}
