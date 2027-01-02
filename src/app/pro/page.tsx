import type { Metadata } from "next";
import { redirect } from "next/navigation";
import {
  buildProDashboardHref,
  buildProLoginHref,
  parseProDashboardOrgParam,
  PRO_DASHBOARD_DESCRIPTION,
  PRO_DASHBOARD_PATH,
  PRO_DASHBOARD_TITLE,
  ProDashboardSummary,
  ProOpsErrorPanel,
  ProPageChrome,
  toProWorkspaceSummaryClient,
  type ProOrgSummaryClient,
  type ProWorkspaceSummaryClient,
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
  createPgOrganizerAnalyticsRepository,
  getDefaultOrganizerEventsRateLimiter,
  getOrganizerWorkspaceSummary,
  OrganizerOpsDomainError,
} from "@/modules/organizer-ops";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: PRO_DASHBOARD_TITLE,
  description: PRO_DASHBOARD_DESCRIPTION,
};

export interface ProDashboardPageProps {
  readonly searchParams?: Promise<Readonly<Record<string, string | string[] | undefined>>>;
}

export type ProDashboardSsrResult =
  | {
      readonly status: "ready";
      readonly organizations: readonly ProOrgSummaryClient[];
      readonly activeOrganization: ProOrgSummaryClient;
      readonly summary: ProWorkspaceSummaryClient;
    }
  | { readonly status: "forbidden"; readonly reason: "no_membership" | "org_access" }
  | { readonly status: "error" };

/**
 * Loads /pro SSR data within strict 2-call budget (listActiveOrganizations + getOrganizerWorkspaceSummary with {}).
 */
export async function loadProDashboardSsrData(
  actor: ActorContext,
  requestedOrgId: string | null,
): Promise<ProDashboardSsrResult> {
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

  const activeOrganization = requestedOrgId
    ? organizations.find((org) => org.organizationId.toLowerCase() === requestedOrgId.toLowerCase())
    : organizations[0];

  if (!activeOrganization) {
    return { status: "forbidden", reason: "org_access" };
  }

  try {
    const summary = await getOrganizerWorkspaceSummary(
      activeOrganization.organizationId,
      {},
      {
        actor,
        organizationRepository,
        organizerAnalyticsRepository: createPgOrganizerAnalyticsRepository(),
        rateLimiter: getDefaultOrganizerEventsRateLimiter(),
        correlationId: globalThis.crypto.randomUUID(),
        enforceRateLimit: false,
      },
    );

    return {
      status: "ready",
      organizations,
      activeOrganization,
      summary: toProWorkspaceSummaryClient(summary),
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

export default async function ProDashboardPage({ searchParams }: ProDashboardPageProps) {
  const rawParams = searchParams ? await searchParams : {};
  const parsed = parseProDashboardOrgParam(rawParams);
  const currentHref = buildProDashboardHref(parsed.orgId);
  const loginHref = buildProLoginHref(currentHref);

  const actor = await resolveProSsrActor();
  if (!actor.authenticated) {
    redirect(loginHref);
  }

  const breadcrumbs = [{ label: "Inicio", href: "/" }, { label: "Espacio organizador" }];

  if (actor.platformRole === "ADMIN") {
    return (
      <ProPageChrome
        currentPath={PRO_DASHBOARD_PATH}
        loginHref={loginHref}
        breadcrumbs={breadcrumbs}
      >
        <StateShell
          kind="403"
          asPageShell={true}
          title="Acceso restringido al espacio de organizadores"
          description="Las cuentas de administración no operan dentro de /pro. Usa el portal principal o vuelve a tu área autorizada."
          primaryHref="/explorar"
          primaryLabel="Explorar retos"
          secondaryHref="/"
          secondaryLabel="Ir al inicio"
        />
      </ProPageChrome>
    );
  }

  const loaded = await loadProDashboardSsrData(actor, parsed.orgId);

  if (loaded.status === "forbidden") {
    return (
      <ProPageChrome
        currentPath={PRO_DASHBOARD_PATH}
        loginHref={loginHref}
        breadcrumbs={breadcrumbs}
      >
        <StateShell
          kind="403"
          asPageShell={true}
          title="No tienes acceso a esta organización"
          description={
            loaded.reason === "org_access"
              ? "La organización solicitada no pertenece a tus membresías activas o no está operativa."
              : "Tu cuenta no dispone actualmente de una membresía activa de organizador para acceder al panel."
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
      <ProPageChrome
        currentPath={PRO_DASHBOARD_PATH}
        loginHref={loginHref}
        breadcrumbs={breadcrumbs}
      >
        <ProOpsErrorPanel
          title="No hemos podido cargar el resumen"
          description="El servicio no está disponible temporalmente. Tus datos no se han modificado y puedes reintentar la consulta."
          retryHref={currentHref}
          secondaryHref="/"
          secondaryLabel="Ir al inicio"
        />
      </ProPageChrome>
    );
  }

  return (
    <ProPageChrome currentPath={PRO_DASHBOARD_PATH} loginHref={loginHref} breadcrumbs={breadcrumbs}>
      <ProDashboardSummary
        organizations={loaded.organizations}
        activeOrganization={loaded.activeOrganization}
        summary={loaded.summary}
        hadInvalidParams={parsed.hadInvalidParams}
      />
    </ProPageChrome>
  );
}
