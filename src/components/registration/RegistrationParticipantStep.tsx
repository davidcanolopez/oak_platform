"use client";

import { useRouter } from "next/navigation";
import { useCallback, useMemo, useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/Button";
import {
  CheckboxField,
  DateField,
  FormErrorSummary,
  TextField,
  type FormErrorItem,
} from "@/components/ui/FormFields";
import { InlineAlert } from "@/components/ui/InlineAlert";
import { OakLink } from "@/components/ui/OakLink";
import { PriceSummary } from "@/components/ui/PriceSummary";
import {
  buildInitialParticipantValues,
  buildRetoPublicHref,
  buildWizardLoginHref,
  buildWizardStepHref,
  buildWizardSteps,
  EMERGENCY_CONTACT_DRAFT_MAX_LENGTH,
  EMERGENCY_CONTACT_PROFILE_SYNC_MAX_LENGTH,
  extractRegistrationClientDataFromPayload,
  isBrowserOffline,
  parseRegistrationApiError,
  readSafeJson,
  REGISTRATION_D1_09_HINT_ES,
  REGISTRATION_NETWORK_ERROR_ES,
  REGISTRATION_PROFILE_SYNC_HINT_ES,
  validateParticipantFormClient,
  type ParticipantFormErrors,
  type ParticipantFormValues,
  type WizardEventSummary,
  type WizardNotice,
  type WizardProfilePrefill,
  type WizardRegistrationClientData,
} from "./registration-client";
import { RegistrationWizardShell } from "./RegistrationWizardShell";

export interface RegistrationParticipantStepProps {
  readonly event: WizardEventSummary;
  readonly initialDraft: WizardRegistrationClientData;
  readonly profilePrefill: WizardProfilePrefill | null;
  readonly hasActiveOrganizerMembership?: boolean;
}

function toSummaryItems(errors: ParticipantFormErrors): FormErrorItem[] {
  const items: FormErrorItem[] = [];
  if (errors.fullName) {
    items.push({ fieldId: "reg-full-name", label: "Nombre completo", message: errors.fullName });
  }
  if (errors.email) {
    items.push({ fieldId: "reg-email", label: "Correo electrónico", message: errors.email });
  }
  if (errors.birthDate) {
    items.push({
      fieldId: "reg-birth-date",
      label: "Fecha de nacimiento",
      message: errors.birthDate,
    });
  }
  if (errors.phone) {
    items.push({ fieldId: "reg-phone", label: "Teléfono", message: errors.phone });
  }
  if (errors.emergencyContact) {
    items.push({
      fieldId: "reg-emergency-contact",
      label: "Contacto de emergencia",
      message: errors.emergencyContact,
    });
  }
  if (errors.clubOrTeam) {
    items.push({ fieldId: "reg-club", label: "Club o equipo", message: errors.clubOrTeam });
  }
  return items;
}

export function RegistrationParticipantStep({
  event,
  initialDraft,
  profilePrefill,
  hasActiveOrganizerMembership = false,
}: RegistrationParticipantStepProps) {
  const router = useRouter();
  const [draft, setDraft] = useState<WizardRegistrationClientData>(initialDraft);
  const [values, setValues] = useState<ParticipantFormValues>(() =>
    buildInitialParticipantValues(initialDraft.participant, profilePrefill),
  );
  const [fieldErrors, setFieldErrors] = useState<ParticipantFormErrors>({});
  const [summaryErrors, setSummaryErrors] = useState<readonly FormErrorItem[]>([]);
  const [notice, setNotice] = useState<WizardNotice | null>(() => {
    if (!initialDraft.participant && !profilePrefill) {
      return {
        tone: "info",
        title: "Completa los datos del participante",
        description:
          "Aún no tienes un perfil guardado para reutilizar. Rellena tus datos de inscripción; podrás guardarlos opcionalmente en tu perfil desde aquí.",
      };
    }
    return null;
  });
  const [draftExpired, setDraftExpired] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const inFlightRef = useRef(false);
  const summaryRef = useRef<HTMLDivElement>(null);

  const currentPath = buildWizardStepHref(event.id, "datos", draft.id);
  const steps = useMemo(
    () =>
      buildWizardSteps({
        eventId: event.id,
        currentStep: "datos",
        completedStage: draft.completedStage,
        draftId: draft.id,
        canNavigateBack: draft.status === "DRAFT",
      }),
    [draft.completedStage, draft.id, draft.status, event.id],
  );

  const updateField = useCallback(
    <K extends keyof ParticipantFormValues>(key: K, value: ParticipantFormValues[K]) => {
      setValues((prev) => ({ ...prev, [key]: value }));
      if (key !== "alsoSaveToProfile") {
        setFieldErrors((prev) => {
          const next = { ...prev };
          switch (key) {
            case "fullName":
              if (!prev.fullName) return prev;
              delete next.fullName;
              break;
            case "email":
              if (!prev.email) return prev;
              delete next.email;
              break;
            case "birthDate":
              if (!prev.birthDate) return prev;
              delete next.birthDate;
              break;
            case "phone":
              if (!prev.phone) return prev;
              delete next.phone;
              break;
            case "emergencyContact":
              if (!prev.emergencyContact) return prev;
              delete next.emergencyContact;
              break;
            case "clubOrTeam":
              if (!prev.clubOrTeam) return prev;
              delete next.clubOrTeam;
              break;
          }
          return next;
        });
      }
    },
    [],
  );

  const handleSubmit = useCallback(
    async (e: FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      if (inFlightRef.current) {
        return;
      }
      setNotice(null);

      const validation = validateParticipantFormClient(values);
      const nextSummary = toSummaryItems(validation);
      setFieldErrors(validation);
      setSummaryErrors(nextSummary);

      if (nextSummary.length > 0) {
        queueMicrotask(() => summaryRef.current?.focus());
        return;
      }

      if (isBrowserOffline()) {
        setNotice({
          tone: "warning",
          title: "Sin conexión a internet",
          description: REGISTRATION_NETWORK_ERROR_ES,
        });
        return;
      }

      inFlightRef.current = true;
      setIsSubmitting(true);

      try {
        const trimmedBirthDate = values.birthDate.trim();
        const trimmedPhone = values.phone.trim();
        const trimmedClub = values.clubOrTeam.trim();
        const response = await fetch(`/api/v1/registrations/${draft.id}/participant`, {
          method: "PUT",
          credentials: "same-origin",
          headers: {
            "Content-Type": "application/json",
            Accept: "application/json",
          },
          body: JSON.stringify({
            fullName: values.fullName.trim(),
            email: values.email.trim(),
            birthDate: trimmedBirthDate.length > 0 ? trimmedBirthDate : null,
            phone: trimmedPhone.length > 0 ? trimmedPhone : null,
            emergencyContact: values.emergencyContact.trim(),
            clubOrTeam: trimmedClub.length > 0 ? trimmedClub : null,
            alsoSaveToProfile: values.alsoSaveToProfile,
          }),
        });

        const payload = await readSafeJson(response);

        if (!response.ok) {
          const parsedError = parseRegistrationApiError(
            response.status,
            payload,
            response.headers.get("Retry-After"),
            "No hemos podido guardar los datos del participante",
          );
          if (parsedError.requiresLogin) {
            router.push(buildWizardLoginHref(currentPath, "sesion-expirada"));
            return;
          }
          if (parsedError.isDraftExpired) {
            setDraftExpired(true);
          }
          if (parsedError.fieldErrors.length > 0) {
            const serverFieldErrors: ParticipantFormErrors = {};
            for (const item of parsedError.fieldErrors) {
              switch (item.field) {
                case "fullName":
                  serverFieldErrors.fullName = item.message;
                  break;
                case "email":
                  serverFieldErrors.email = item.message;
                  break;
                case "birthDate":
                  serverFieldErrors.birthDate = item.message;
                  break;
                case "phone":
                  serverFieldErrors.phone = item.message;
                  break;
                case "emergencyContact":
                  serverFieldErrors.emergencyContact = item.message;
                  break;
                case "clubOrTeam":
                  serverFieldErrors.clubOrTeam = item.message;
                  break;
              }
            }
            setFieldErrors(serverFieldErrors);
          }
          setNotice({
            tone: parsedError.isDraftExpired ? "warning" : "danger",
            title: parsedError.title,
            description: parsedError.description,
          });
          return;
        }

        const saved = extractRegistrationClientDataFromPayload(payload);
        if (!saved) {
          setNotice({
            tone: "danger",
            title: "No hemos podido confirmar los datos guardados",
            description:
              "La respuesta del servidor no incluyó un borrador válido. Inténtalo de nuevo.",
          });
          return;
        }

        setDraft(saved);
        router.push(buildWizardStepHref(event.id, "revision", saved.id));
      } catch {
        setNotice({
          tone: "danger",
          title: "Sin conexión con el servidor",
          description: REGISTRATION_NETWORK_ERROR_ES,
        });
      } finally {
        inFlightRef.current = false;
        setIsSubmitting(false);
      }
    },
    [currentPath, draft.id, event.id, router, values],
  );

  const emergencyHint = values.alsoSaveToProfile
    ? `Indica nombre y teléfono de contacto de emergencia (máximo ${String(EMERGENCY_CONTACT_PROFILE_SYNC_MAX_LENGTH)} caracteres al guardar también en tu perfil).`
    : `Indica nombre y teléfono de contacto de emergencia (entre 5 y ${String(EMERGENCY_CONTACT_DRAFT_MAX_LENGTH)} caracteres).`;

  return (
    <RegistrationWizardShell
      eventTitle={event.title}
      eventSlug={event.slug}
      currentPath={currentPath}
      heading="Datos del participante"
      steps={steps}
      hasActiveOrganizerMembership={hasActiveOrganizerMembership}
    >
      <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-12">
        <div className="flex flex-col gap-6 lg:col-span-8">
          <div data-d109-status="blocked_by_D1_09">
            <InlineAlert
              tone="info"
              liveMode="off"
              title="Privacidad y datos mínimos (D1-09)"
              description={REGISTRATION_D1_09_HINT_ES}
            />
          </div>

          {notice ? (
            <InlineAlert
              tone={notice.tone}
              title={notice.title}
              description={notice.description}
              liveMode="polite"
              onDismiss={() => setNotice(null)}
              action={
                draftExpired ? (
                  <OakLink href={buildWizardStepHref(event.id, "modalidad")} variant="return">
                    Elegir modalidad de nuevo
                  </OakLink>
                ) : undefined
              }
            />
          ) : null}

          <FormErrorSummary
            ref={summaryRef}
            errors={summaryErrors}
            liveStatusMessage={
              summaryErrors.length > 0
                ? "Hay campos por corregir en los datos del participante."
                : undefined
            }
          />

          <form
            onSubmit={(e) => void handleSubmit(e)}
            noValidate
            className="flex flex-col gap-5 rounded-[var(--oak-radius-lg)] border-2 border-[var(--oak-border-control-default)] bg-[var(--oak-surface-raised)] p-5 shadow-[var(--oak-elevation-sm)]"
          >
            <TextField
              id="reg-full-name"
              label="Nombre completo"
              required
              autoComplete="name"
              maxLength={120}
              value={values.fullName}
              error={fieldErrors.fullName}
              onChange={(e) => updateField("fullName", e.target.value)}
            />

            <TextField
              id="reg-email"
              label="Correo electrónico de confirmación"
              type="email"
              required
              autoComplete="email"
              maxLength={254}
              hint="Lo usaremos para identificar tu inscripción y enviarte el comprobante sintético."
              value={values.email}
              error={fieldErrors.email}
              onChange={(e) => updateField("email", e.target.value)}
            />

            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
              <DateField
                id="reg-birth-date"
                label="Fecha de nacimiento"
                optionalLabel
                autoComplete="bday"
                hint="Solo personas mayores de 18 años en esta beta (D1-09)."
                value={values.birthDate}
                error={fieldErrors.birthDate}
                onChange={(e) => updateField("birthDate", e.target.value)}
              />

              <TextField
                id="reg-phone"
                label="Teléfono de contacto"
                type="tel"
                optionalLabel
                autoComplete="tel"
                maxLength={30}
                value={values.phone}
                error={fieldErrors.phone}
                onChange={(e) => updateField("phone", e.target.value)}
              />
            </div>

            <TextField
              id="reg-emergency-contact"
              label="Contacto de emergencia"
              required
              maxLength={EMERGENCY_CONTACT_DRAFT_MAX_LENGTH}
              hint={emergencyHint}
              value={values.emergencyContact}
              error={fieldErrors.emergencyContact}
              onChange={(e) => updateField("emergencyContact", e.target.value)}
            />

            <TextField
              id="reg-club"
              label="Club o equipo"
              optionalLabel
              maxLength={120}
              value={values.clubOrTeam}
              error={fieldErrors.clubOrTeam}
              onChange={(e) => updateField("clubOrTeam", e.target.value)}
            />

            <CheckboxField
              id="reg-also-save-profile"
              label="Guardar estos datos también en mi perfil de deportista"
              optionalLabel
              checked={values.alsoSaveToProfile}
              hint={REGISTRATION_PROFILE_SYNC_HINT_ES}
              onChange={(e) => updateField("alsoSaveToProfile", e.target.checked)}
            />

            <div className="flex flex-wrap items-center gap-3 pt-2">
              <Button
                type="submit"
                variant="primary"
                loading={isSubmitting}
                loadingLabel="Guardando datos..."
                disabled={draftExpired}
              >
                Continuar a revisión
              </Button>
              <OakLink href={buildWizardStepHref(event.id, "modalidad", draft.id)} variant="return">
                Volver a modalidad
              </OakLink>
              <OakLink href={buildRetoPublicHref(event.slug)} variant="return">
                Guardar borrador y salir
              </OakLink>
            </div>
          </form>
        </div>

        <aside className="flex flex-col gap-4 lg:sticky lg:top-24 lg:col-span-4">
          <PriceSummary
            modalityName={draft.modalityName}
            unitAmountCents={draft.pricing.unitAmountCents}
            managementFeeCents={draft.pricing.feeCents}
            totalCents={draft.pricing.totalCents}
            cancellationPolicySummary={event.cancellationPolicySummary}
          />
        </aside>
      </div>
    </RegistrationWizardShell>
  );
}
