import type { Metadata } from "next";
import { redirect } from "next/navigation";
import {
  buildProEventsListHref,
  buildProLoginHref,
  parseProEventsListParams,
  parseProEventsSiguienteParam,
  PRO_EVENTS_PAGE_DESCRIPTION,
  PRO_EVENTS_PAGE_SIZE,
  PRO_EVENTS_PAGE_TITLE,
  PRO_EVENTS_PATH,
  ProEventsListClient,
  ProPageChrome,
  toProEventListItem,
  type ProEventListItemClient,
  type ProEventStatus,
  type ProOrgSummaryClient,
} from "@/components/pro";
import { resolveProSsrActor, toProOrgSummaries } from "@/components/pro/pro-ssr-actor";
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
  listOrganizationEvents,
  OrganizerOpsDomainError,
} from "@/modules/organizer-ops";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: PRO_EVENTS_PAGE_TITLE,
  description: PRO_EVENTS_PAGE_DESCRIPTION,
};

export interface ProEventsPageProps {
  readonly searchParams?: Promise<Readonly<Record<string, string | string[] | undefined>>>;
}

export type ProEventsSsrResult =
  | {
      readonly status: "ready";
      readonly organizations: readonly ProOrgSummaryClient[];
      readonly activeOrganization: ProOrgSummaryClient;
      readonly items: readonly ProEventListItemClient[];
      readonly pagina: number;
      readonly pageSize: number;
      readonly totalItems: number;
      readonly totalPages: number;
    }
  | { readonly status: "forbidden"; readonly reason?: "no_membership" | "org_access" }
  | { readonly status: "error" };

export async function loadProEventsSsrData(
  actor: ActorContext,
  input: {
    readonly orgId: string | null;
    readonly estado: ProEventStatus | null;
    readonly pagina: number;
  },
): Promise<ProEventsSsrResult> {
  const organizationRepository = createPgOrganizationRepository();
  let activeOrgs;
  try {
    activeOrgs = await listActiveOrganizations(actor, { organizationRepository });
  } catch (error) {
    if (error instanceof OrganizationDomainError && error.httpStatus === 403) {
      return { status: "forbidden", reason: "no_membership" };
    }
    return { status: "error" };
  }

  const organizations = toProOrgSummaries(activeOrgs);
  if (organizations.length === 0) {
    return { status: "forbidden", reason: "no_membership" };
  }

  const activeOrganization = input.orgId
    ? organizations.find((org) => org.organizationId.toLowerCase() === input.orgId)
    : organizations[0];

  if (!activeOrganization) {
    return { status: "forbidden", reason: "org_access" };
  }

  try {
    const response = await listOrganizationEvents(
      activeOrganization.organizationId,
      {
        ...(input.estado ? { estado: input.estado } : {}),
        pagina: input.pagina,
        pageSize: PRO_EVENTS_PAGE_SIZE,
      },
      {
        actor,
        organizationRepository,
        organizerEventsRepository: createPgOrganizerEventsRepository(),
        rateLimiter: getDefaultOrganizerEventsRateLimiter(),
        correlationId: globalThis.crypto.randomUUID(),
        enforceRateLimit: false,
      },
    );

    return {
      status: "ready",
      organizations,
      activeOrganization,
      items: response.items.map(toProEventListItem),
      pagina: response.pagina,
      pageSize: response.pageSize,
      totalItems: response.totalItems,
      totalPages: response.totalPages,
    };
  } catch (error) {
    if (
      (error instanceof OrganizationDomainError || error instanceof OrganizerOpsDomainError) &&
      error.httpStatus === 403
    ) {
      return { status: "forbidden", reason: "org_access" };
    }
    return { status: "error" };
  }
}

export default async function ProEventsPage({ searchParams }: ProEventsPageProps) {
  const rawParams = searchParams ? await searchParams : {};
  const parsed = parseProEventsListParams(rawParams);
  const parsedSiguiente = parseProEventsSiguienteParam(rawParams.siguiente);
  const currentHref = buildProEventsListHref({
    orgId: parsed.orgId,
    estado: parsed.estado,
    pagina: parsed.pagina,
    siguiente: parsedSiguiente.siguiente,
  });
  const loginHref = buildProLoginHref(currentHref);

  const actor = await resolveProSsrActor();
  if (!actor.authenticated) {
    redirect(loginHref);
  }

  const breadcrumbs = [
    { label: "Inicio", href: "/" },
    { label: "Espacio organizador", href: "/pro" },
    { label: "Eventos" },
  ];

  if (actor.platformRole === "ADMIN") {
    return (
      <ProPageChrome currentPath={PRO_EVENTS_PATH} loginHref={loginHref} breadcrumbs={breadcrumbs}>
        <StateShell
          kind="403"
          asPageShell={true}
          title="Acceso restringido al espacio de organizadores"
          description="Las cuentas de administración no operan dentro de /pro/eventos. Usa el portal principal o vuelve a tu área autorizada."
          primaryHref="/explorar"
          primaryLabel="Explorar retos"
          secondaryHref="/"
          secondaryLabel="Ir al inicio"
        />
      </ProPageChrome>
    );
  }

  const loaded = await loadProEventsSsrData(actor, {
    orgId: parsed.orgId,
    estado: parsed.estado,
    pagina: parsed.pagina,
  });

  if (loaded.status === "forbidden") {
    return (
      <ProPageChrome currentPath={PRO_EVENTS_PATH} loginHref={loginHref} breadcrumbs={breadcrumbs}>
        <StateShell
          kind="403"
          asPageShell={true}
          title="No tienes acceso a esta organización"
          description={
            loaded.reason === "org_access"
              ? "La organización solicitada no pertenece a tus membresías activas."
              : "Tu cuenta no dispone actualmente de una membresía activa de organizador para gestionar eventos."
          }
          primaryHref="/mis-retos"
          primaryLabel="Ir a Mis retos"
          secondaryHref="/"
          secondaryLabel="Ir al inicio"
        />
      </ProPageChrome>
    );
  }

  if (loaded.status === "error") {
    return (
      <ProPageChrome currentPath={PRO_EVENTS_PATH} loginHref={loginHref} breadcrumbs={breadcrumbs}>
        <StateShell
          kind="error"
          asPageShell={true}
          title="No hemos podido cargar tus eventos"
          description="El servicio no está disponible temporalmente. Puedes reintentar la consulta sin perder tus datos."
          primaryHref={currentHref}
          primaryLabel="Reintentar"
          secondaryHref="/pro"
          secondaryLabel="Volver al resumen"
        />
      </ProPageChrome>
    );
  }

  return (
    <ProPageChrome currentPath={PRO_EVENTS_PATH} loginHref={loginHref} breadcrumbs={breadcrumbs}>
      <ProEventsListClient
        organizations={loaded.organizations}
        activeOrganization={loaded.activeOrganization}
        items={loaded.items}
        activeStatus={parsed.estado}
        pagina={loaded.pagina}
        pageSize={loaded.pageSize}
        totalItems={loaded.totalItems}
        totalPages={loaded.totalPages}
        hadInvalidParams={parsed.hadInvalidParams || parsedSiguiente.hadInvalidSiguiente}
        siguiente={parsedSiguiente.siguiente}
      />
    </ProPageChrome>
  );
}
