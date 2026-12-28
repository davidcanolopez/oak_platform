"use client";

import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { useRouter } from "next/navigation";
import {
  Button,
  CheckboxField,
  FormErrorSummary,
  InlineAlert,
  OakLink,
  RadioGroupField,
  type FormErrorItem,
  type RadioOption,
} from "@/components/ui";
import {
  ATHLETE_DISCIPLINES,
  buildProfileSectionHref,
  buildUpdateProfilePayloadFromPreferences,
  extractProfileClientDataFromResponse,
  formatDisciplineLabel,
  isBrowserOffline,
  parseProfileApiError,
  PROFILE_NETWORK_ERROR_ES,
  PROFILE_SESSION_EXPIRED_HREF,
  readSafeJson,
  validateProfilePreferencesClient,
  type AthleteDiscipline,
  type AthleteLevel,
  type ProfileClientData,
  type ProfileNotice,
  type ProfilePreferencesFieldErrors,
} from "./profile-client";

export interface ProfilePreferencesSectionProps {
  readonly profile: ProfileClientData | null;
  readonly onProfileSaved: (nextProfile: ProfileClientData) => void;
}

const DISCIPLINES_GROUP_ID = "profile-preferred-disciplines";
const LEVEL_GROUP_ID = "profile-preferred-level";

const LEVEL_RADIO_OPTIONS: readonly RadioOption[] = [
  {
    value: "",
    label: "Sin preferencia indicada",
    description: "Puedes elegirla más adelante o filtrar cada reto libremente en Explorar.",
  },
  {
    value: "INICIACION",
    label: "Iniciación",
    description:
      "Primeros retos o ritmo tranquilo. Orientado a descubrir pruebas sin presión ni rankings.",
  },
  {
    value: "MEDIO",
    label: "Medio",
    description:
      "Experiencia previa en recorridos populares o de montaña moderada. Referencia orientativa, no competitiva.",
  },
  {
    value: "AVANZADO",
    label: "Avanzado",
    description:
      "Comodidad en recorridos largos o con desnivel exigente. Sin datos clínicos ni métricas de rendimiento.",
  },
];

function isAthleteLevel(value: string): value is AthleteLevel {
  return value === "INICIACION" || value === "MEDIO" || value === "AVANZADO";
}

/**
 * Non-competitive, non-clinical athlete preferences editor (AC-J05-05) backed by PUT /api/v1/athlete/profile.
 */
export function ProfilePreferencesSection({
  profile,
  onProfileSaved,
}: ProfilePreferencesSectionProps) {
  const router = useRouter();
  const [selectedDisciplines, setSelectedDisciplines] = useState<AthleteDiscipline[]>(() =>
    profile?.preferredDisciplines ? [...profile.preferredDisciplines] : ["trail"],
  );
  const [selectedLevel, setSelectedLevel] = useState<string>(profile?.preferredLevel ?? "");
  const [fieldErrors, setFieldErrors] = useState<ProfilePreferencesFieldErrors>({});
  const [submitAlert, setSubmitAlert] = useState<ProfileNotice | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [submitErrorFocusCount, setSubmitErrorFocusCount] = useState(0);
  const [serverFieldErrorAnnouncement, setServerFieldErrorAnnouncement] = useState<
    string | undefined
  >(undefined);

  const savingRef = useRef(false);
  const summaryRef = useRef<HTMLDivElement>(null);
  const shouldFocusSummaryRef = useRef(false);

  const hasPersistedFullName = profile !== null && profile.fullName.trim().length >= 2;

  const errorItems: FormErrorItem[] = [
    ...(fieldErrors.preferredDisciplines
      ? [
          {
            fieldId: `${DISCIPLINES_GROUP_ID}-trail`,
            label: "Disciplinas preferidas",
            message: fieldErrors.preferredDisciplines,
          },
        ]
      : []),
    ...(fieldErrors.preferredLevel
      ? [
          {
            fieldId: LEVEL_GROUP_ID,
            label: "Nivel orientativo",
            message: fieldErrors.preferredLevel,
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

  const handleToggleDiscipline = (discipline: AthleteDiscipline, checked: boolean) => {
    if (isSaving) {
      return;
    }
    setSelectedDisciplines((prev) => {
      if (checked) {
        return prev.includes(discipline) ? prev : [...prev, discipline];
      }
      return prev.filter((item) => item !== discipline);
    });
    if (fieldErrors.preferredDisciplines) {
      setFieldErrors((prev) => ({ ...prev, preferredDisciplines: undefined }));
    }
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (savingRef.current || !profile) {
      return;
    }

    const levelValue: AthleteLevel | null = isAthleteLevel(selectedLevel) ? selectedLevel : null;
    const nextErrors = validateProfilePreferencesClient(selectedDisciplines, levelValue);

    if (nextErrors.preferredDisciplines || nextErrors.preferredLevel) {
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

    const requestBody = buildUpdateProfilePayloadFromPreferences(
      profile,
      selectedDisciplines,
      levelValue,
    );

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
          "No hemos podido guardar tus preferencias",
        );

        if (parsedError.requiresLogin) {
          router.push(PROFILE_SESSION_EXPIRED_HREF);
          return;
        }

        const mappedFieldErrors: ProfilePreferencesFieldErrors = {};
        for (const item of parsedError.fieldErrors) {
          if (item.field === "preferredDisciplines") {
            mappedFieldErrors.preferredDisciplines = item.message;
          } else if (item.field === "preferredLevel") {
            mappedFieldErrors.preferredLevel = item.message;
          }
        }

        const mappedFieldCount = Object.keys(mappedFieldErrors).length;
        const hasMappedFieldErrors = mappedFieldCount > 0;
        setFieldErrors(mappedFieldErrors);
        setServerFieldErrorAnnouncement(
          hasMappedFieldErrors
            ? mappedFieldCount === 1
              ? "Revisa el campo señalado en tus preferencias (1 error)."
              : `Revisa los campos señalados en tus preferencias (${String(mappedFieldCount)} errores).`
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
        setSelectedDisciplines([...saved.preferredDisciplines]);
        setSelectedLevel(saved.preferredLevel ?? "");
      }
      setSubmitAlert({
        tone: "success",
        title: "Preferencias guardadas",
        description:
          "Tus disciplinas y nivel orientativo se han actualizado. No se utilizan para rankings ni recomendaciones clínicas.",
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
      aria-labelledby="perfil-preferencias-heading"
      className="flex flex-col gap-5 rounded-[var(--oak-radius-lg)] border-2 border-[var(--oak-border-control-default)] bg-[var(--oak-surface-raised)] p-5 shadow-[var(--oak-elevation-sm)] sm:p-6"
    >
      <div className="flex flex-col gap-1.5">
        <h2
          id="perfil-preferencias-heading"
          className="oak-font-display m-0 text-[24px] leading-[1.2] font-semibold text-[var(--oak-text-brand)]"
        >
          Preferencias deportivas
        </h2>
        <p className="m-0 max-w-3xl text-[14px] leading-[1.5] text-[var(--oak-text-primary)]">
          Estas preferencias son orientativas y te ayudan a preparar tus próximas búsquedas en
          Madrid. OAK no calcula clasificaciones, rachas obligatorias ni indicadores médicos.
        </p>
      </div>

      {!hasPersistedFullName ? (
        <InlineAlert
          tone="info"
          title="Completa primero tus datos personales"
          description="Para guardar tus preferencias deportivas necesitas tener al menos tu nombre completo registrado en la pestaña Datos personales."
          liveMode="off"
          action={
            <OakLink href={buildProfileSectionHref("datos")} variant="return">
              Ir a Datos personales
            </OakLink>
          }
        />
      ) : null}

      <form
        noValidate
        onSubmit={(event) => {
          void handleSubmit(event);
        }}
        aria-busy={isSaving || undefined}
        className="flex flex-col gap-5"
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

        <fieldset
          id={DISCIPLINES_GROUP_ID}
          aria-invalid={fieldErrors.preferredDisciplines ? true : undefined}
          aria-describedby={
            fieldErrors.preferredDisciplines ? `${DISCIPLINES_GROUP_ID}-error` : undefined
          }
          className="m-0 flex flex-col gap-2.5 border-0 p-0"
        >
          <legend className="mb-1 text-[14px] leading-[1.45] font-semibold text-[var(--oak-text-primary)]">
            Disciplinas preferidas{" "}
            <span className="text-[12px] font-semibold text-[var(--oak-text-brand)]">
              (elige entre 1 y 2)
            </span>
          </legend>
          <p className="m-0 text-[14px] leading-[1.45] text-[var(--oak-text-primary)]">
            Mantén al menos una disciplina seleccionada: trail, running o ambas.
          </p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {ATHLETE_DISCIPLINES.map((discipline) => {
              const checked = selectedDisciplines.includes(discipline);
              return (
                <CheckboxField
                  key={discipline}
                  id={`${DISCIPLINES_GROUP_ID}-${discipline}`}
                  name="preferredDisciplines"
                  value={discipline}
                  label={formatDisciplineLabel(discipline)}
                  hint={
                    discipline === "trail"
                      ? "Senderos, pista forestal y montaña en la Comunidad de Madrid."
                      : "Pruebas urbanas, parque o asfalto en la Comunidad de Madrid."
                  }
                  checked={checked}
                  disabled={!hasPersistedFullName}
                  aria-disabled={isSaving ? true : undefined}
                  onChange={(event) => handleToggleDiscipline(discipline, event.target.checked)}
                />
              );
            })}
          </div>
          {fieldErrors.preferredDisciplines ? (
            <p
              id={`${DISCIPLINES_GROUP_ID}-error`}
              className="m-0 text-[14px] leading-[1.45] font-medium text-[var(--oak-status-danger-fg-on-light)]"
            >
              {fieldErrors.preferredDisciplines}
            </p>
          ) : null}
        </fieldset>

        <div id={LEVEL_GROUP_ID}>
          <RadioGroupField
            name="preferredLevel"
            legend="Nivel orientativo (no competitivo)"
            optionalLabel
            hint="Solo describe tu punto de partida personal para elegir retos con calma."
            options={LEVEL_RADIO_OPTIONS}
            value={selectedLevel}
            disabled={!hasPersistedFullName || isSaving}
            error={fieldErrors.preferredLevel}
            onChange={(value) => {
              setSelectedLevel(value);
              if (fieldErrors.preferredLevel) {
                setFieldErrors((prev) => ({ ...prev, preferredLevel: undefined }));
              }
            }}
          />
        </div>

        <div className="flex flex-wrap items-center gap-3 pt-1">
          <Button
            type="submit"
            variant="primary"
            disabled={!hasPersistedFullName}
            disabledReason="Completa tu nombre en Datos personales antes de guardar tus preferencias."
            loading={isSaving}
            loadingLabel="Guardando preferencias..."
          >
            Guardar preferencias
          </Button>
        </div>
      </form>
    </section>
  );
}
