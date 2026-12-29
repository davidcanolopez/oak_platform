import type { Metadata } from "next";
import { redirect } from "next/navigation";
import {
  buildProEventsNewHref,
  buildProLoginHref,
  hasOrgWriteRole,
  isValidUuid,
  PRO_EVENTS_NEW_DESCRIPTION,
  PRO_EVENTS_NEW_PATH,
  PRO_EVENTS_NEW_TITLE,
  PRO_EVENTS_PATH,
  ProEventCreateForm,
  ProPageChrome,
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

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: PRO_EVENTS_NEW_TITLE,
  description: PRO_EVENTS_NEW_DESCRIPTION,
};

export interface ProEventsNewPageProps {
  readonly searchParams?: Promise<Readonly<Record<string, string | string[] | undefined>>>;
}

export type ProEventsNewSsrResult =
  | {
      readonly status: "ready";
      readonly writableOrganizations: readonly ProOrgSummaryClient[];
      readonly defaultOrganizationId: string;
    }
  | {
      readonly status: "forbidden";
      readonly reason: "no_membership" | "viewer_only" | "org_access";
    }
  | { readonly status: "error" };

export async function loadProEventsNewSsrData(
  actor: ActorContext,
  requestedOrgId: string | null,
): Promise<ProEventsNewSsrResult> {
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

  const writableOrganizations = organizations.filter((org) => hasOrgWriteRole(org.orgRole));
  if (writableOrganizations.length === 0) {
    return { status: "forbidden", reason: "viewer_only" };
  }

  if (requestedOrgId) {
    const matched = writableOrganizations.find(
      (org) => org.organizationId.toLowerCase() === requestedOrgId.toLowerCase(),
    );
    if (!matched) {
      return { status: "forbidden", reason: "org_access" };
    }
    return {
      status: "ready",
      writableOrganizations,
      defaultOrganizationId: matched.organizationId,
    };
  }

  return {
    status: "ready",
    writableOrganizations,
    defaultOrganizationId: writableOrganizations[0]!.organizationId,
  };
}

export default async function ProEventsNewPage({ searchParams }: ProEventsNewPageProps) {
  const rawParams = searchParams ? await searchParams : {};
  const rawOrg = typeof rawParams.org === "string" ? rawParams.org.trim() : "";
  const requestedOrgId = isValidUuid(rawOrg) ? rawOrg.toLowerCase() : null;
  const currentHref = buildProEventsNewHref(requestedOrgId);
  const loginHref = buildProLoginHref(currentHref);

  const actor = await resolveProSsrActor();
  if (!actor.authenticated) {
    redirect(loginHref);
  }

  const breadcrumbs = [
    { label: "Inicio", href: "/" },
    { label: "Espacio organizador", href: "/pro" },
    { label: "Eventos", href: PRO_EVENTS_PATH },
    { label: "Nuevo borrador" },
  ];

  if (actor.platformRole === "ADMIN") {
    return (
      <ProPageChrome
        currentPath={PRO_EVENTS_NEW_PATH}
        loginHref={loginHref}
        breadcrumbs={breadcrumbs}
      >
        <StateShell
          kind="403"
          asPageShell={true}
          title="Acceso restringido"
          description="Las cuentas de administración no pueden crear borradores de evento en /pro/eventos/nuevo."
          primaryHref="/explorar"
          primaryLabel="Explorar retos"
          secondaryHref="/"
          secondaryLabel="Ir al inicio"
        />
      </ProPageChrome>
    );
  }

  const loaded = await loadProEventsNewSsrData(actor, requestedOrgId);

  if (loaded.status === "forbidden") {
    const description =
      loaded.reason === "viewer_only"
        ? "Tu rol actual en la organización es de solo lectura. Solo las personas con rol Propietario/a o Gestor/a pueden crear borradores de evento."
        : loaded.reason === "org_access"
          ? "No dispones de permisos de creación en la organización seleccionada."
          : "Tu cuenta no dispone de una membresía activa de organizador para crear eventos.";
    return (
      <ProPageChrome
        currentPath={PRO_EVENTS_NEW_PATH}
        loginHref={loginHref}
        breadcrumbs={breadcrumbs}
      >
        <StateShell
          kind="403"
          asPageShell={true}
          title="No tienes permiso para crear eventos"
          description={description}
          primaryHref={loaded.reason === "no_membership" ? "/mis-retos" : PRO_EVENTS_PATH}
          primaryLabel={loaded.reason === "no_membership" ? "Ir a Mis retos" : "Volver a Eventos"}
          secondaryHref="/"
          secondaryLabel="Ir al inicio"
        />
      </ProPageChrome>
    );
  }

  if (loaded.status === "error") {
    return (
      <ProPageChrome
        currentPath={PRO_EVENTS_NEW_PATH}
        loginHref={loginHref}
        breadcrumbs={breadcrumbs}
      >
        <StateShell
          kind="error"
          asPageShell={true}
          title="No hemos podido preparar el formulario"
          description="El servicio no está disponible temporalmente. Puedes reintentar en unos instantes."
          primaryHref={currentHref}
          primaryLabel="Reintentar"
          secondaryHref={PRO_EVENTS_PATH}
          secondaryLabel="Volver a Eventos"
        />
      </ProPageChrome>
    );
  }

  return (
    <ProPageChrome
      currentPath={PRO_EVENTS_NEW_PATH}
      loginHref={loginHref}
      breadcrumbs={breadcrumbs}
    >
      <div className="flex flex-col gap-2">
        <h1 className="oak-font-display m-0 text-[clamp(28px,4vw,44px)] leading-[1.08] font-bold tracking-[-0.025em] text-[var(--oak-text-brand)]">
          Crear borrador de evento
        </h1>
        <p className="m-0 max-w-3xl text-[16px] leading-[1.55] text-[var(--oak-text-primary)]">
          El evento se creará en estado borrador, invisible para deportistas hasta su revisión y
          publicación. Los horarios se guardan en UTC a partir de Europe/Madrid y las tarifas en
          céntimos enteros de euro.
        </p>
      </div>

      <ProEventCreateForm
        organizations={loaded.writableOrganizations}
        defaultOrganizationId={loaded.defaultOrganizationId}
      />
    </ProPageChrome>
  );
}
