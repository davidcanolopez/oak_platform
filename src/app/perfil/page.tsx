import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { resolveCatalogSsrActor } from "@/components/catalog/catalog-ssr-actor";
import { HomeFooter } from "@/components/catalog/HomeFooter";
import { OakIcon } from "@/components/icons/OakIcons";
import {
  parseProfileSectionParam,
  PROFILE_LOGIN_REQUIRED_HREF,
  PROFILE_PAGE_DESCRIPTION,
  PROFILE_PAGE_TITLE,
  PROFILE_PATH,
  ProfileHeaderNav,
  ProfileWorkspace,
  toConsentClientItem,
  toProfileClientData,
  type ConsentClientItem,
  type ProfileClientData,
} from "@/components/profile";
import { MobileBottomNav, OakLink, StateShell } from "@/components/ui";
import {
  AthleteDomainError,
  createPgAthleteRepository,
  getDefaultAthleteRateLimiter,
  getMyProfile,
  listMyConsents,
} from "@/modules/athlete";
import type { ActorContext } from "@/modules/identity";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: PROFILE_PAGE_TITLE,
  description: PROFILE_PAGE_DESCRIPTION,
};

export interface PerfilPageProps {
  readonly searchParams?: Promise<Readonly<Record<string, string | string[] | undefined>>>;
}

export type PerfilSsrLoadResult =
  | {
      readonly status: "ready";
      readonly profile: ProfileClientData | null;
      readonly consents: readonly ConsentClientItem[];
      readonly consentsLoadError: boolean;
    }
  | {
      readonly status: "forbidden";
    }
  | {
      readonly status: "error";
    };

/**
 * Loads authenticated athlete profile and consents via @/modules/athlete without exposing userId/email.
 * Treats PROFILE_NOT_FOUND (404, AMB-P4-01) as an editable empty profile rather than a 404 screen.
 */
export async function loadPerfilSsrData(actor: ActorContext): Promise<PerfilSsrLoadResult> {
  const athleteRepository = createPgAthleteRepository();
  const rateLimiter = getDefaultAthleteRateLimiter();

  let profile: ProfileClientData | null = null;
  try {
    const profileResponse = await getMyProfile({
      actor,
      athleteRepository,
      rateLimiter,
      correlationId: globalThis.crypto.randomUUID(),
      enforceRateLimit: false,
    });
    profile = toProfileClientData(profileResponse);
  } catch (error) {
    if (error instanceof AthleteDomainError && error.code === "PROFILE_NOT_FOUND") {
      profile = null;
    } else if (error instanceof AthleteDomainError && error.httpStatus === 403) {
      return { status: "forbidden" };
    } else {
      return { status: "error" };
    }
  }

  let consents: ConsentClientItem[] = [];
  let consentsLoadError = false;
  try {
    const consentResponse = await listMyConsents({
      actor,
      athleteRepository,
      rateLimiter,
      correlationId: globalThis.crypto.randomUUID(),
      enforceRateLimit: false,
    });
    consents = consentResponse.items.map(toConsentClientItem);
  } catch {
    consents = [];
    consentsLoadError = true;
  }

  return {
    status: "ready",
    profile,
    consents,
    consentsLoadError,
  };
}

function PerfilGuardBreadcrumb() {
  return (
    <nav aria-label="Ruta de migas de pan">
      <ol className="m-0 flex list-none flex-wrap items-center gap-1 p-0 text-[14px]">
        <li className="inline-flex items-center">
          <OakLink href="/" variant="nav" surface="light">
            Inicio
          </OakLink>
        </li>
        <li className="inline-flex items-center gap-1">
          <OakIcon name="action-chevron-right" size={16} className="text-[var(--oak-text-brand)]" />
          <span aria-current="page" className="px-2 font-semibold text-[var(--oak-text-primary)]">
            Perfil y privacidad
          </span>
        </li>
      </ol>
    </nav>
  );
}

export default async function PerfilPage({ searchParams }: PerfilPageProps) {
  const actor = await resolveCatalogSsrActor();

  if (!actor.authenticated) {
    redirect(PROFILE_LOGIN_REQUIRED_HREF);
  }

  if (actor.platformRole === "ADMIN") {
    return (
      <div className="flex min-h-screen flex-col">
        <ProfileHeaderNav displayName="Mi cuenta" hasActiveOrganizerMembership={false} />

        <main
          id="contenido-principal"
          tabIndex={-1}
          className="mx-auto flex w-full max-w-[var(--oak-container-max-width)] flex-1 flex-col gap-6 px-4 py-6 sm:px-6 md:px-8 md:py-8"
        >
          <PerfilGuardBreadcrumb />

          <h1 className="oak-font-display m-0 text-[clamp(28px,4vw,44px)] leading-[1.08] font-bold tracking-[-0.025em] text-[var(--oak-text-brand)]">
            Perfil y privacidad
          </h1>

          <StateShell
            kind="403"
            asPageShell={false}
            title="Acceso restringido"
            description="El perfil personal de deportista y los consentimientos no están disponibles para cuentas de administración."
            primaryHref="/explorar"
            primaryLabel="Explorar retos"
            secondaryHref="/"
            secondaryLabel="Ir al inicio"
          />
        </main>

        <HomeFooter loginHref="/entrar?returnTo=%2Fperfil" />
        <MobileBottomNav currentPath={PROFILE_PATH} />
      </div>
    );
  }

  const rawParams = searchParams ? await searchParams : {};
  const { section, hadInvalidSection } = parseProfileSectionParam(rawParams.seccion);
  const loaded = await loadPerfilSsrData(actor);

  if (loaded.status === "forbidden") {
    return (
      <div className="flex min-h-screen flex-col">
        <ProfileHeaderNav
          displayName="Mi cuenta"
          hasActiveOrganizerMembership={actor.showProSwitcher}
        />

        <main
          id="contenido-principal"
          tabIndex={-1}
          className="mx-auto flex w-full max-w-[var(--oak-container-max-width)] flex-1 flex-col gap-6 px-4 py-6 sm:px-6 md:px-8 md:py-8"
        >
          <PerfilGuardBreadcrumb />

          <h1 className="oak-font-display m-0 text-[clamp(28px,4vw,44px)] leading-[1.08] font-bold tracking-[-0.025em] text-[var(--oak-text-brand)]">
            Perfil y privacidad
          </h1>

          <StateShell
            kind="403"
            asPageShell={false}
            title="Acceso restringido"
            description="No tienes permisos para consultar este perfil desde tu sesión actual."
            primaryHref="/explorar"
            primaryLabel="Explorar retos"
            secondaryHref="/"
            secondaryLabel="Ir al inicio"
          />
        </main>

        <HomeFooter loginHref="/entrar?returnTo=%2Fperfil" />
        <MobileBottomNav currentPath={PROFILE_PATH} />
      </div>
    );
  }

  if (loaded.status === "error") {
    return (
      <div className="flex min-h-screen flex-col">
        <ProfileHeaderNav
          displayName="Mi cuenta"
          hasActiveOrganizerMembership={actor.showProSwitcher}
        />

        <main
          id="contenido-principal"
          tabIndex={-1}
          className="mx-auto flex w-full max-w-[var(--oak-container-max-width)] flex-1 flex-col gap-6 px-4 py-6 sm:px-6 md:px-8 md:py-8"
        >
          <PerfilGuardBreadcrumb />

          <h1 className="oak-font-display m-0 text-[clamp(28px,4vw,44px)] leading-[1.08] font-bold tracking-[-0.025em] text-[var(--oak-text-brand)]">
            Perfil y privacidad
          </h1>

          <StateShell
            kind="error"
            asPageShell={false}
            title="No hemos podido cargar tu perfil"
            description="El servicio no está disponible temporalmente. Puedes reintentar la carga o explorar retos abiertos en Madrid."
            primaryHref={`${PROFILE_PATH}?seccion=${section}`}
            primaryLabel="Reintentar"
            secondaryHref="/explorar"
            secondaryLabel="Explorar retos"
          />
        </main>

        <HomeFooter loginHref="/entrar?returnTo=%2Fperfil" />
        <MobileBottomNav currentPath={PROFILE_PATH} />
      </div>
    );
  }

  return (
    <ProfileWorkspace
      activeSection={section}
      hadInvalidSection={hadInvalidSection}
      initialProfile={loaded.profile}
      initialConsents={loaded.consents}
      initialConsentsLoadError={loaded.consentsLoadError}
      hasActiveOrganizerMembership={actor.showProSwitcher}
    />
  );
}
