"use client";

import { useRouter } from "next/navigation";
import { useCallback, useRef, useState, type ReactNode } from "react";
import { HomeFooter } from "@/components/catalog/HomeFooter";
import { OakIcon } from "@/components/icons/OakIcons";
import { AppNavigation, MobileBottomNav } from "@/components/ui/AppNavigation";
import { InlineAlert } from "@/components/ui/InlineAlert";
import { OakLink } from "@/components/ui/OakLink";
import { StateShell } from "@/components/ui/StateShell";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { StepperProgress, type StepItem } from "@/components/ui/StepperProgress";
import {
  buildRetoPublicHref,
  isBrowserOffline,
  parseRegistrationApiError,
  readSafeJson,
  REGISTRATION_NETWORK_ERROR_ES,
  type WizardNotice,
} from "./registration-client";

export interface RegistrationWizardShellProps {
  readonly eventTitle?: string;
  readonly eventSlug?: string;
  readonly currentPath: string;
  readonly heading: string;
  readonly steps?: readonly StepItem[];
  readonly hasActiveOrganizerMembership?: boolean;
  readonly children: ReactNode;
}

export function RegistrationWizardShell({
  eventTitle,
  eventSlug,
  currentPath,
  heading,
  steps,
  hasActiveOrganizerMembership = false,
  children,
}: RegistrationWizardShellProps) {
  const router = useRouter();
  const [logoutError, setLogoutError] = useState<WizardNotice | null>(null);
  const loggingOutRef = useRef(false);

  const handleLogout = useCallback(async () => {
    if (loggingOutRef.current) {
      return;
    }
    if (isBrowserOffline()) {
      setLogoutError({
        tone: "warning",
        title: "Sin conexión para cerrar sesión",
        description: REGISTRATION_NETWORK_ERROR_ES,
      });
      return;
    }
    loggingOutRef.current = true;
    setLogoutError(null);
    try {
      const response = await fetch("/api/v1/auth/logout", {
        method: "POST",
        credentials: "same-origin",
        headers: { Accept: "application/json" },
      });
      if (response.ok || response.status === 401) {
        router.push("/");
        router.refresh();
        return;
      }
      const payload = await readSafeJson(response);
      const parsed = parseRegistrationApiError(
        response.status,
        payload,
        response.headers.get("Retry-After"),
        "No hemos podido cerrar tu sesión",
      );
      setLogoutError({
        tone: "danger",
        title: parsed.title,
        description: parsed.description,
      });
    } catch {
      setLogoutError({
        tone: "danger",
        title: "Sin conexión con el servidor",
        description: REGISTRATION_NETWORK_ERROR_ES,
      });
    } finally {
      loggingOutRef.current = false;
    }
  }, [router]);

  const loginFallbackHref = `/entrar?returnTo=${encodeURIComponent(currentPath)}`;

  return (
    <div className="flex min-h-screen flex-col">
      <AppNavigation
        mode="athlete"
        currentPath="/mis-retos"
        user={{
          displayName: "Mi cuenta",
          hasActiveOrganizerMembership,
        }}
        onLogout={() => {
          void handleLogout();
        }}
      />

      {logoutError ? (
        <div className="mx-auto w-full max-w-[var(--oak-container-max-width)] px-4 pt-4 sm:px-6 md:px-8">
          <InlineAlert
            tone={logoutError.tone}
            title={logoutError.title}
            description={logoutError.description}
            liveMode="polite"
            onDismiss={() => setLogoutError(null)}
          />
        </div>
      ) : null}

      <main
        id="contenido-principal"
        tabIndex={-1}
        className="mx-auto flex w-full max-w-[var(--oak-container-max-width)] flex-1 flex-col gap-6 px-4 py-6 sm:px-6 md:px-8 md:py-8"
      >
        <nav aria-label="Ruta de migas de pan">
          <ol className="m-0 flex list-none flex-wrap items-center gap-1 p-0 text-[14px]">
            <li className="inline-flex items-center">
              <OakLink href="/" variant="nav" surface="light">
                Inicio
              </OakLink>
            </li>
            {eventSlug && eventTitle ? (
              <li className="inline-flex items-center gap-1">
                <OakIcon
                  name="action-chevron-right"
                  size={16}
                  className="text-[var(--oak-text-brand)]"
                />
                <OakLink href={buildRetoPublicHref(eventSlug)} variant="nav" surface="light">
                  {eventTitle}
                </OakLink>
              </li>
            ) : (
              <li className="inline-flex items-center gap-1">
                <OakIcon
                  name="action-chevron-right"
                  size={16}
                  className="text-[var(--oak-text-brand)]"
                />
                <OakLink href="/explorar" variant="nav" surface="light">
                  Explorar
                </OakLink>
              </li>
            )}
            <li className="inline-flex items-center gap-1">
              <OakIcon
                name="action-chevron-right"
                size={16}
                className="text-[var(--oak-text-brand)]"
              />
              <span
                aria-current="page"
                className="px-2 font-semibold text-[var(--oak-text-primary)]"
              >
                Inscripción
              </span>
            </li>
          </ol>
        </nav>

        <header className="flex flex-col gap-2">
          <p className="m-0 text-[12px] font-semibold tracking-[0.08em] text-[var(--oak-text-brand)] uppercase">
            Asistente de inscripción en 4 etapas
          </p>
          <h1 className="oak-font-display m-0 text-[clamp(28px,4vw,42px)] leading-[1.08] font-bold tracking-[-0.025em] text-[var(--oak-text-brand)]">
            {heading}
          </h1>
          {eventTitle ? (
            <p className="m-0 text-[16px] leading-[1.5] text-[var(--oak-text-primary)]">
              {eventTitle}
            </p>
          ) : null}
        </header>

        {steps && steps.length > 0 ? <StepperProgress steps={steps} /> : null}

        {children}
      </main>

      <HomeFooter loginHref={loginFallbackHref} />
      <MobileBottomNav currentPath="/mis-retos" />
    </div>
  );
}

export function RegistrationForbiddenView({
  kind,
  hasActiveOrganizerMembership = false,
}: {
  readonly kind: "admin" | "registration";
  readonly hasActiveOrganizerMembership?: boolean;
}) {
  const description =
    kind === "admin"
      ? "Las inscripciones personales están reservadas para deportistas y organizadores. Inicia sesión con una cuenta de deportista para continuar."
      : "No tienes permisos para acceder a este borrador de inscripción desde tu sesión actual.";

  return (
    <RegistrationWizardShell
      currentPath="/explorar"
      heading="Inscripción restringida"
      hasActiveOrganizerMembership={hasActiveOrganizerMembership}
    >
      <StateShell
        kind="403"
        asPageShell={false}
        title="Acceso restringido"
        description={description}
        primaryHref="/explorar"
        primaryLabel="Explorar retos"
        secondaryHref="/"
        secondaryLabel="Ir al inicio"
      />
    </RegistrationWizardShell>
  );
}

export function RegistrationLoadErrorView({
  retryHref,
  hasActiveOrganizerMembership = false,
}: {
  readonly retryHref: string;
  readonly hasActiveOrganizerMembership?: boolean;
}) {
  return (
    <RegistrationWizardShell
      currentPath={retryHref}
      heading="Inscripción temporalmente no disponible"
      hasActiveOrganizerMembership={hasActiveOrganizerMembership}
    >
      <section className="flex flex-col gap-4 rounded-[var(--oak-radius-lg)] border-2 border-[var(--oak-status-danger-border-on-light)] bg-[var(--oak-surface-raised)] p-6 shadow-[var(--oak-elevation-sm)]">
        <div className="flex flex-wrap items-center gap-2">
          <OakIcon name="status-danger" size={24} className="text-[var(--oak-text-brand)]" />
          <StatusBadge tone="danger" label="Error recuperable" />
        </div>
        <InlineAlert
          tone="danger"
          liveMode="polite"
          title="No hemos podido cargar tu inscripción"
          description="El servicio no está disponible temporalmente. Tu progreso guardado no se ha perdido; puedes reintentarlo en unos instantes."
        />
        <div className="flex flex-wrap items-center gap-3">
          <OakLink
            href={retryHref}
            variant="nav"
            className="border-2 border-[var(--oak-border-control-strong)] bg-[var(--oak-action-primary-bg)] text-[var(--oak-action-primary-fg)]"
          >
            Reintentar
          </OakLink>
          <OakLink href="/explorar" variant="return">
            Explorar retos
          </OakLink>
        </div>
      </section>
    </RegistrationWizardShell>
  );
}
