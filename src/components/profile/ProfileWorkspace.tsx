"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { useRouter } from "next/navigation";
import { HomeFooter } from "@/components/catalog/HomeFooter";
import { OakIcon } from "@/components/icons/OakIcons";
import {
  Button,
  DateField,
  FormErrorSummary,
  InlineAlert,
  MobileBottomNav,
  OakLink,
  SelectField,
  SubNavTabs,
  TextField,
  type FormErrorItem,
} from "@/components/ui";
import {
  buildProfileSectionHref,
  buildUpdateProfilePayloadFromDatos,
  D1_09_DEFAULT_MESSAGE_ES,
  extractProfileClientDataFromResponse,
  getInitialDatosFormValues,
  isBrowserOffline,
  MADRID_MUNICIPALITY_OPTIONS,
  parseProfileApiError,
  PROFILE_MISSING_INFO_ES,
  PROFILE_NETWORK_ERROR_ES,
  PROFILE_PATH,
  PROFILE_SESSION_EXPIRED_HREF,
  readSafeJson,
  validateProfileDatosClient,
  type ConsentClientItem,
  type ProfileClientData,
  type ProfileDatosFieldErrors,
  type ProfileDatosFormValues,
  type ProfileNotice,
  type ProfileSection,
} from "./profile-client";
import { ProfileHeaderNav } from "./ProfileHeaderNav";
import { ProfilePreferencesSection } from "./ProfilePreferencesSection";
import { ProfilePrivacySection } from "./ProfilePrivacySection";

export interface ProfileWorkspaceProps {
  readonly activeSection: ProfileSection;
  readonly hadInvalidSection?: boolean;
  readonly initialProfile: ProfileClientData | null;
  readonly initialConsents: readonly ConsentClientItem[];
  readonly initialConsentsLoadError?: boolean;
  readonly hasActiveOrganizerMembership?: boolean;
}

const FULL_NAME_ID = "profile-full-name";
const BIRTH_DATE_ID = "profile-birth-date";
const PHONE_ID = "profile-phone";
const MUNICIPALITY_ID = "profile-municipality";
const EMERGENCY_NAME_ID = "profile-emergency-name";
const EMERGENCY_PHONE_ID = "profile-emergency-phone";

function ProfileBreadcrumb() {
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

function clearDatosFieldError(
  prev: ProfileDatosFieldErrors,
  key: keyof ProfileDatosFormValues,
): ProfileDatosFieldErrors {
  switch (key) {
    case "fullName":
      return prev.fullName ? { ...prev, fullName: undefined } : prev;
    case "birthDate":
      return prev.birthDate ? { ...prev, birthDate: undefined } : prev;
    case "phone":
      return prev.phone ? { ...prev, phone: undefined } : prev;
    case "municipality":
      return prev.municipality ? { ...prev, municipality: undefined } : prev;
    case "emergencyContactName":
      return prev.emergencyContactName ? { ...prev, emergencyContactName: undefined } : prev;
    case "emergencyContactPhone":
      return prev.emergencyContactPhone ? { ...prev, emergencyContactPhone: undefined } : prev;
  }
}

interface ProfileDatosFormProps {
  readonly profile: ProfileClientData | null;
  readonly onProfileSaved: (nextProfile: ProfileClientData) => void;
}

function ProfileDatosForm({ profile, onProfileSaved }: ProfileDatosFormProps) {
  const router = useRouter();
  const [values, setValues] = useState<ProfileDatosFormValues>(() =>
    getInitialDatosFormValues(profile),
  );
  const [fieldErrors, setFieldErrors] = useState<ProfileDatosFieldErrors>({});
  const [submitAlert, setSubmitAlert] = useState<ProfileNotice | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [submitErrorFocusCount, setSubmitErrorFocusCount] = useState(0);
  const [serverFieldErrorAnnouncement, setServerFieldErrorAnnouncement] = useState<
    string | undefined
  >(undefined);

  const savingRef = useRef(false);
  const summaryRef = useRef<HTMLDivElement>(null);
  const shouldFocusSummaryRef = useRef(false);

  const errorItems: FormErrorItem[] = [
    ...(fieldErrors.fullName
      ? [{ fieldId: FULL_NAME_ID, label: "Nombre completo", message: fieldErrors.fullName }]
      : []),
    ...(fieldErrors.birthDate
      ? [{ fieldId: BIRTH_DATE_ID, label: "Fecha de nacimiento", message: fieldErrors.birthDate }]
      : []),
    ...(fieldErrors.phone
      ? [{ fieldId: PHONE_ID, label: "Teléfono", message: fieldErrors.phone }]
      : []),
    ...(fieldErrors.municipality
      ? [{ fieldId: MUNICIPALITY_ID, label: "Municipio", message: fieldErrors.municipality }]
      : []),
    ...(fieldErrors.emergencyContactName
      ? [
          {
            fieldId: EMERGENCY_NAME_ID,
            label: "Nombre de contacto de emergencia",
            message: fieldErrors.emergencyContactName,
          },
        ]
      : []),
    ...(fieldErrors.emergencyContactPhone
      ? [
          {
            fieldId: EMERGENCY_PHONE_ID,
            label: "Teléfono de contacto de emergencia",
            message: fieldErrors.emergencyContactPhone,
          },
        ]
      : []),
  ];

  useEffect(() => {
    if (!shouldFocusSummaryRef.current || errorItems.length === 0) {
      return;
    }
    shouldFocusSummaryRef.current = false;
    summaryRef.current?.focus();
  }, [errorItems.length, submitErrorFocusCount]);

  const updateField = <K extends keyof ProfileDatosFormValues>(key: K, nextValue: string) => {
    setValues((prev) => ({ ...prev, [key]: nextValue }));
    setFieldErrors((prev) => clearDatosFieldError(prev, key));
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (savingRef.current) {
      return;
    }

    const nextErrors = validateProfileDatosClient(values);
    if (Object.values(nextErrors).some(Boolean)) {
      setFieldErrors(nextErrors);
      setSubmitAlert(null);
      setServerFieldErrorAnnouncement(undefined);
      shouldFocusSummaryRef.current = true;
      setSubmitErrorFocusCount((prev) => prev + 1);
      return;
    }

    if (isBrowserOffline()) {
      setSubmitAlert({
        tone: "warning",
        title: "Sin conexión con el servidor",
        description: PROFILE_NETWORK_ERROR_ES,
      });
      return;
    }

    savingRef.current = true;
    setIsSaving(true);
    setFieldErrors({});
    setSubmitAlert(null);
    setServerFieldErrorAnnouncement(undefined);

    const requestBody = buildUpdateProfilePayloadFromDatos(values, profile);

    try {
      const response = await fetch("/api/v1/athlete/profile", {
        method: "PUT",
        credentials: "same-origin",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify(requestBody),
      });

      const payload = await readSafeJson(response);

      if (!response.ok) {
        const parsedError = parseProfileApiError(
          response.status,
          payload,
          response.headers.get("Retry-After"),
          "No hemos podido guardar tu perfil",
        );

        if (parsedError.requiresLogin) {
          router.push(PROFILE_SESSION_EXPIRED_HREF);
          return;
        }

        const mappedFieldErrors: ProfileDatosFieldErrors = {};
        for (const item of parsedError.fieldErrors) {
          switch (item.field) {
            case "fullName":
              mappedFieldErrors.fullName = item.message;
              break;
            case "birthDate":
              mappedFieldErrors.birthDate = item.message;
              break;
            case "phone":
              mappedFieldErrors.phone = item.message;
              break;
            case "municipality":
              mappedFieldErrors.municipality = item.message;
              break;
            case "emergencyContactName":
              mappedFieldErrors.emergencyContactName = item.message;
              break;
            case "emergencyContactPhone":
              mappedFieldErrors.emergencyContactPhone = item.message;
              break;
            default:
              break;
          }
        }

        const mappedFieldCount = Object.keys(mappedFieldErrors).length;
        const hasMappedFieldErrors = mappedFieldCount > 0;
        setFieldErrors(mappedFieldErrors);
        setServerFieldErrorAnnouncement(
          hasMappedFieldErrors
            ? parsedError.code === "POLICY_LOCKED_BY_D1_09"
              ? parsedError.description
              : mappedFieldCount === 1
                ? "Revisa el campo señalado en el formulario (1 error)."
                : `Revisa los campos señalados en el formulario (${String(mappedFieldCount)} errores).`
            : undefined,
        );
        setSubmitAlert(
          hasMappedFieldErrors
            ? null
            : {
                tone: parsedError.status === 429 ? "warning" : "danger",
                title: parsedError.title,
                description: parsedError.description,
              },
        );
        return;
      }

      const saved = extractProfileClientDataFromResponse(payload);
      if (saved) {
        onProfileSaved(saved);
        setValues(getInitialDatosFormValues(saved));
      }
      setSubmitAlert({
        tone: "success",
        title: "Datos personales guardados",
        description:
          "Tus datos se han actualizado correctamente y estarán disponibles para tus próximas inscripciones.",
      });
    } catch {
      setSubmitAlert({
        tone: "danger",
        title: "Sin conexión con el servidor",
        description: PROFILE_NETWORK_ERROR_ES,
      });
    } finally {
      savingRef.current = false;
      setIsSaving(false);
    }
  };

  return (
    <section
      aria-labelledby="perfil-datos-heading"
      className="flex flex-col gap-5 rounded-[var(--oak-radius-lg)] border-2 border-[var(--oak-border-control-default)] bg-[var(--oak-surface-raised)] p-5 shadow-[var(--oak-elevation-sm)] sm:p-6"
    >
      <div className="flex flex-col gap-1.5">
        <h2
          id="perfil-datos-heading"
          className="oak-font-display m-0 text-[24px] leading-[1.2] font-semibold text-[var(--oak-text-brand)]"
        >
          Datos personales reutilizables
        </h2>
        <p className="m-0 max-w-3xl text-[14px] leading-[1.5] text-[var(--oak-text-primary)]">
          Solo pedimos los datos mínimos para facilitar tus inscripciones.{" "}
          {D1_09_DEFAULT_MESSAGE_ES}
        </p>
      </div>

      {profile === null ? (
        <InlineAlert
          tone="info"
          title="Completa tu perfil de deportista"
          description={PROFILE_MISSING_INFO_ES}
          liveMode="off"
        />
      ) : null}

      <form
        noValidate
        onSubmit={(event) => {
          void handleSubmit(event);
        }}
        aria-busy={isSaving || undefined}
        className="flex flex-col gap-4"
      >
        {submitAlert ? (
          <InlineAlert
            tone={submitAlert.tone}
            title={submitAlert.title}
            description={submitAlert.description}
            liveMode="polite"
          />
        ) : null}

        <FormErrorSummary
          ref={summaryRef}
          errors={errorItems}
          liveStatusMessage={serverFieldErrorAnnouncement}
        />

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <TextField
            id={FULL_NAME_ID}
            name="fullName"
            label="Nombre completo"
            autoComplete="name"
            required
            maxLength={120}
            readOnly={isSaving}
            hint="Entre 2 y 120 caracteres. Aparecerá únicamente en tus inscripciones."
            value={values.fullName}
            error={fieldErrors.fullName}
            onChange={(event) => updateField("fullName", event.target.value)}
            className="md:col-span-2"
          />

          <DateField
            id={BIRTH_DATE_ID}
            name="birthDate"
            label="Fecha de nacimiento"
            autoComplete="bday"
            optionalLabel
            readOnly={isSaving}
            hint="Solo para personas mayores de 18 años en esta versión (política D1-09)."
            value={values.birthDate}
            error={fieldErrors.birthDate}
            onChange={(event) => updateField("birthDate", event.target.value)}
          />

          <TextField
            id={PHONE_ID}
            name="phone"
            type="tel"
            inputMode="tel"
            label="Teléfono de contacto"
            autoComplete="tel"
            optionalLabel
            maxLength={30}
            readOnly={isSaving}
            hint="Entre 6 y 30 caracteres si decides indicarlo."
            value={values.phone}
            error={fieldErrors.phone}
            onChange={(event) => updateField("phone", event.target.value)}
          />

          <SelectField
            id={MUNICIPALITY_ID}
            name="municipality"
            label="Municipio habitual (Comunidad de Madrid)"
            optionalLabel
            disabled={isSaving}
            options={MADRID_MUNICIPALITY_OPTIONS}
            placeholderOption="Selecciona un municipio"
            hint="Allowlist de 55 municipios de la Comunidad de Madrid."
            value={values.municipality}
            error={fieldErrors.municipality}
            onChange={(event) => updateField("municipality", event.target.value)}
            className="md:col-span-2"
          />

          <TextField
            id={EMERGENCY_NAME_ID}
            name="emergencyContactName"
            label="Nombre de contacto de emergencia"
            optionalLabel
            maxLength={120}
            readOnly={isSaving}
            hint="Persona de referencia para avisos durante una prueba."
            value={values.emergencyContactName}
            error={fieldErrors.emergencyContactName}
            onChange={(event) => updateField("emergencyContactName", event.target.value)}
          />

          <TextField
            id={EMERGENCY_PHONE_ID}
            name="emergencyContactPhone"
            type="tel"
            inputMode="tel"
            label="Teléfono de contacto de emergencia"
            optionalLabel
            maxLength={30}
            readOnly={isSaving}
            hint="Número de la persona de contacto en caso de incidencia."
            value={values.emergencyContactPhone}
            error={fieldErrors.emergencyContactPhone}
            onChange={(event) => updateField("emergencyContactPhone", event.target.value)}
          />
        </div>

        <div className="flex flex-wrap items-center gap-3 pt-2">
          <Button
            type="submit"
            variant="primary"
            loading={isSaving}
            loadingLabel="Guardando datos..."
          >
            Guardar datos personales
          </Button>
        </div>
      </form>
    </section>
  );
}

/**
 * Full client shell for /perfil coordinating header display name, logout, tabs and all 3 sections.
 */
export function ProfileWorkspace({
  activeSection,
  hadInvalidSection = false,
  initialProfile,
  initialConsents,
  initialConsentsLoadError = false,
  hasActiveOrganizerMembership = false,
}: ProfileWorkspaceProps) {
  const router = useRouter();
  const [profileOverride, setProfileOverride] = useState<{
    readonly base: ProfileClientData | null;
    readonly value: ProfileClientData;
  } | null>(null);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [logoutError, setLogoutError] = useState<ProfileNotice | null>(null);
  const loggingOutRef = useRef(false);

  const profile =
    profileOverride && profileOverride.base === initialProfile
      ? profileOverride.value
      : initialProfile;

  const handleProfileSaved = useCallback(
    (nextProfile: ProfileClientData) => {
      setProfileOverride({ base: initialProfile, value: nextProfile });
    },
    [initialProfile],
  );

  const handleLogout = useCallback(async () => {
    if (loggingOutRef.current) {
      return;
    }
    if (isBrowserOffline()) {
      setLogoutError({
        tone: "warning",
        title: "Sin conexión para cerrar sesión",
        description: PROFILE_NETWORK_ERROR_ES,
      });
      return;
    }

    loggingOutRef.current = true;
    setIsLoggingOut(true);
    setLogoutError(null);
    try {
      const response = await fetch("/api/v1/auth/logout", {
        method: "POST",
        credentials: "same-origin",
        headers: {
          Accept: "application/json",
        },
      });
      if (response.ok || response.status === 401) {
        router.push("/");
        router.refresh();
        return;
      }
      const payload = await readSafeJson(response);
      const parsed = parseProfileApiError(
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
        description: PROFILE_NETWORK_ERROR_ES,
      });
    } finally {
      loggingOutRef.current = false;
      setIsLoggingOut(false);
    }
  }, [router]);

  const tabs = [
    {
      label: "Datos personales",
      href: buildProfileSectionHref("datos"),
      current: activeSection === "datos",
    },
    {
      label: "Preferencias",
      href: buildProfileSectionHref("preferencias"),
      current: activeSection === "preferencias",
    },
    {
      label: "Privacidad y consentimientos",
      href: buildProfileSectionHref("privacidad"),
      current: activeSection === "privacidad",
    },
  ];

  return (
    <div className="flex min-h-screen flex-col">
      <ProfileHeaderNav
        displayName={profile?.fullName ?? "Mi cuenta"}
        hasActiveOrganizerMembership={hasActiveOrganizerMembership}
        onLogout={() => {
          void handleLogout();
        }}
        logoutError={logoutError}
        onDismissLogoutError={() => setLogoutError(null)}
      />

      <main
        id="contenido-principal"
        tabIndex={-1}
        className="mx-auto flex w-full max-w-[var(--oak-container-max-width)] flex-1 flex-col gap-6 px-4 py-6 sm:px-6 md:px-8 md:py-8"
      >
        <ProfileBreadcrumb />

        <div className="flex flex-col gap-2">
          <h1 className="oak-font-display m-0 text-[clamp(28px,4vw,44px)] leading-[1.08] font-bold tracking-[-0.025em] text-[var(--oak-text-brand)]">
            Perfil y privacidad
          </h1>
          <p className="m-0 max-w-3xl text-[16px] leading-[1.55] text-[var(--oak-text-primary)]">
            Gestiona tus datos reutilizables, tus preferencias deportivas orientativas y tu
            historial de consentimientos en la Comunidad de Madrid. No recogemos DNI, NIE, pasaporte
            ni datos médicos.
          </p>
        </div>

        <SubNavTabs ariaLabel="Secciones de perfil y privacidad" tabs={tabs} />

        {hadInvalidSection ? (
          <InlineAlert
            tone="warning"
            title="Sección no reconocida"
            description="Se ha mostrado la sección Datos personales."
            liveMode="polite"
          />
        ) : null}

        {activeSection === "datos" ? (
          <ProfileDatosForm key="datos" profile={profile} onProfileSaved={handleProfileSaved} />
        ) : activeSection === "preferencias" ? (
          <ProfilePreferencesSection
            key="preferencias"
            profile={profile}
            onProfileSaved={handleProfileSaved}
          />
        ) : (
          <ProfilePrivacySection
            key="privacidad"
            initialConsents={initialConsents}
            initialConsentsLoadError={initialConsentsLoadError}
            onLogout={() => {
              void handleLogout();
            }}
            isLoggingOut={isLoggingOut}
          />
        )}
      </main>

      <HomeFooter loginHref="/entrar?returnTo=%2Fperfil" />
      <MobileBottomNav currentPath={PROFILE_PATH} />
    </div>
  );
}
