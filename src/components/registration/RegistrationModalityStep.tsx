"use client";

import { useRouter } from "next/navigation";
import { useCallback, useMemo, useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/Button";
import { FormErrorSummary, RadioGroupField, type FormErrorItem } from "@/components/ui/FormFields";
import { InlineAlert } from "@/components/ui/InlineAlert";
import { OakLink } from "@/components/ui/OakLink";
import { PriceSummary } from "@/components/ui/PriceSummary";
import { CapacityBadge } from "@/components/ui/StatusBadge";
import {
  buildRetoPublicHref,
  buildWizardLoginHref,
  buildWizardStepHref,
  buildWizardSteps,
  extractRegistrationClientDataFromPayload,
  formatMadridTimestamp,
  formatModalityDistance,
  formatModalityLevel,
  formatModalityTimeLimit,
  isBrowserOffline,
  isModalitySelectable,
  parseRegistrationApiError,
  readSafeJson,
  REGISTRATION_NETWORK_ERROR_ES,
  resolveActiveTierLabel,
  resolveWizardCapacityState,
  type WizardEventSummary,
  type WizardNotice,
  type WizardRegistrationClientData,
} from "./registration-client";
import { RegistrationWizardShell } from "./RegistrationWizardShell";

export interface RegistrationModalityStepProps {
  readonly event: WizardEventSummary;
  readonly initialDraft: WizardRegistrationClientData | null;
  readonly draftExpiredNotice?: boolean;
  readonly hasActiveOrganizerMembership?: boolean;
}

export function RegistrationModalityStep({
  event,
  initialDraft,
  draftExpiredNotice = false,
  hasActiveOrganizerMembership = false,
}: RegistrationModalityStepProps) {
  const router = useRouter();
  const [activeDraft, setActiveDraft] = useState<WizardRegistrationClientData | null>(
    initialDraft && initialDraft.status === "DRAFT" ? initialDraft : null,
  );
  const [selectedModalityId, setSelectedModalityId] = useState<string>(() => {
    if (initialDraft && initialDraft.status === "DRAFT") {
      return initialDraft.eventModalityId;
    }
    const firstSelectable = event.modalities.find((mod) =>
      isModalitySelectable(event.canRegister, mod),
    );
    return firstSelectable?.id ?? "";
  });
  const [clientErrors, setClientErrors] = useState<readonly FormErrorItem[]>([]);
  const [notice, setNotice] = useState<WizardNotice | null>(() => {
    if (draftExpiredNotice) {
      return {
        tone: "warning",
        title: "Tu borrador anterior ha caducado",
        description:
          "El borrador guardado superó los 7 días de validez. Elige modalidad para iniciar uno nuevo.",
      };
    }
    if (initialDraft?.status === "CANCELLED") {
      return {
        tone: "info",
        title: "Inscripción anterior cancelada",
        description:
          "Tu intento anterior está cancelado. Puedes elegir modalidad para iniciar una nueva inscripción.",
      };
    }
    return null;
  });
  const [isSubmitting, setIsSubmitting] = useState(false);
  const inFlightRef = useRef(false);
  const summaryRef = useRef<HTMLDivElement>(null);

  const selectedModality = useMemo(
    () => event.modalities.find((mod) => mod.id === selectedModalityId) ?? null,
    [event.modalities, selectedModalityId],
  );

  const radioOptions = useMemo(
    () =>
      event.modalities.map((mod) => {
        const selectable = isModalitySelectable(event.canRegister, mod);
        const priceLabel = resolveActiveTierLabel(mod.activePriceTier);
        const spotsText =
          mod.remainingSpots === 0
            ? "0 plazas disponibles"
            : mod.remainingSpots === 1
              ? "Última plaza disponible"
              : `${String(mod.remainingSpots)} plazas disponibles`;
        return {
          value: mod.id,
          label: `${mod.name} — ${priceLabel}`,
          description: `${formatModalityDistance(mod.distanceMeters)} · Desnivel +${String(mod.elevationGainMeters)} m · Nivel ${formatModalityLevel(mod.level)} · Límite ${formatModalityTimeLimit(mod.timeLimitMinutes)} · ${spotsText}`,
          disabled: !selectable,
        };
      }),
    [event.canRegister, event.modalities],
  );

  const currentPath = buildWizardStepHref(event.id, "modalidad", activeDraft?.id);
  const steps = buildWizardSteps({
    eventId: event.id,
    currentStep: "modalidad",
    completedStage: activeDraft?.completedStage ?? 0,
    draftId: activeDraft?.id,
    canNavigateBack: Boolean(activeDraft),
  });

  const handleSubmit = useCallback(
    async (e: FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      if (inFlightRef.current) {
        return;
      }
      setNotice(null);

      if (!selectedModalityId || !selectedModality) {
        const errItem: FormErrorItem = {
          fieldId: "registration-modality-group",
          label: "Modalidad",
          message: "Selecciona una modalidad disponible antes de continuar.",
        };
        setClientErrors([errItem]);
        queueMicrotask(() => summaryRef.current?.focus());
        return;
      }

      if (!isModalitySelectable(event.canRegister, selectedModality)) {
        const errItem: FormErrorItem = {
          fieldId: "registration-modality-group",
          label: "Modalidad",
          message: "La modalidad elegida no admite nuevas inscripciones en este momento.",
        };
        setClientErrors([errItem]);
        queueMicrotask(() => summaryRef.current?.focus());
        return;
      }

      setClientErrors([]);

      if (
        activeDraft &&
        activeDraft.eventModalityId === selectedModalityId &&
        !activeDraft.priceChangedSinceDraft
      ) {
        router.push(buildWizardStepHref(event.id, "datos", activeDraft.id));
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
        const endpoint = activeDraft
          ? `/api/v1/registrations/${activeDraft.id}/modality`
          : "/api/v1/registrations/drafts";
        const method = activeDraft ? "PATCH" : "POST";
        const body = activeDraft
          ? { eventModalityId: selectedModalityId }
          : { eventId: event.id, eventModalityId: selectedModalityId };

        const response = await fetch(endpoint, {
          method,
          credentials: "same-origin",
          headers: {
            "Content-Type": "application/json",
            Accept: "application/json",
          },
          body: JSON.stringify(body),
        });

        const payload = await readSafeJson(response);

        if (!response.ok) {
          const parsedError = parseRegistrationApiError(
            response.status,
            payload,
            response.headers.get("Retry-After"),
            "No hemos podido guardar la modalidad",
          );
          if (parsedError.requiresLogin) {
            router.push(buildWizardLoginHref(currentPath, "sesion-expirada"));
            return;
          }
          if (parsedError.isDraftExpired) {
            setActiveDraft(null);
          }
          setNotice({
            tone: parsedError.isDraftExpired ? "warning" : "danger",
            title: parsedError.title,
            description: parsedError.description,
          });
          return;
        }

        const savedDraft = extractRegistrationClientDataFromPayload(payload);
        if (!savedDraft) {
          setNotice({
            tone: "danger",
            title: "No hemos podido confirmar el borrador",
            description:
              "La respuesta del servidor no incluyó un borrador válido. Inténtalo de nuevo en unos instantes.",
          });
          return;
        }

        setActiveDraft(savedDraft);
        router.push(buildWizardStepHref(event.id, "datos", savedDraft.id));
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
    [
      activeDraft,
      currentPath,
      event.canRegister,
      event.id,
      router,
      selectedModality,
      selectedModalityId,
    ],
  );

  const summaryPricing =
    activeDraft &&
    activeDraft.eventModalityId === selectedModalityId &&
    !activeDraft.priceChangedSinceDraft
      ? {
          modalityName: activeDraft.modalityName,
          unitAmountCents: activeDraft.pricing.unitAmountCents,
          managementFeeCents: activeDraft.pricing.feeCents,
          totalCents: activeDraft.pricing.totalCents,
        }
      : selectedModality?.activePriceTier
        ? {
            modalityName: selectedModality.name,
            unitAmountCents: selectedModality.activePriceTier.amountCents,
            managementFeeCents: selectedModality.activePriceTier.managementFeeCents,
            totalCents: selectedModality.activePriceTier.totalCents,
          }
        : null;

  return (
    <RegistrationWizardShell
      eventTitle={event.title}
      eventSlug={event.slug}
      currentPath={currentPath}
      heading="Elige tu modalidad"
      steps={steps}
      hasActiveOrganizerMembership={hasActiveOrganizerMembership}
    >
      <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-12">
        <div className="flex flex-col gap-6 lg:col-span-8">
          <InlineAlert
            tone="info"
            liveMode="off"
            title={
              activeDraft?.draftExpiresAtUtc
                ? "Borrador guardado durante 7 días"
                : "Tu borrador se guarda durante 7 días"
            }
            description={
              activeDraft?.draftExpiresAtUtc
                ? `Puedes retomar esta inscripción hasta el ${formatMadridTimestamp(activeDraft.draftExpiresAtUtc)}. Todavía no se ha reservado plaza ni realizado ningún cobro.`
                : "Al continuar crearemos un borrador editable válido durante 7 días sin reservar plaza ni solicitar tarjeta todavía."
            }
          />

          {!event.canRegister ? (
            <InlineAlert
              tone="warning"
              liveMode="off"
              title="Inscripciones no disponibles"
              description="Este reto no admite nuevas inscripciones en este momento. Puedes volver a la ficha o explorar otras pruebas abiertas en la Comunidad de Madrid."
            />
          ) : null}

          {notice ? (
            <InlineAlert
              tone={notice.tone}
              title={notice.title}
              description={notice.description}
              liveMode="polite"
              onDismiss={() => setNotice(null)}
            />
          ) : null}

          <FormErrorSummary
            ref={summaryRef}
            errors={clientErrors}
            liveStatusMessage={
              clientErrors.length > 0
                ? "Hay campos por revisar en la selección de modalidad."
                : undefined
            }
          />

          <form onSubmit={(e) => void handleSubmit(e)} noValidate className="flex flex-col gap-6">
            <div
              id="registration-modality-group"
              className="flex flex-col gap-4 rounded-[var(--oak-radius-lg)] border-2 border-[var(--oak-border-control-default)] bg-[var(--oak-surface-raised)] p-5 shadow-[var(--oak-elevation-sm)]"
            >
              <RadioGroupField
                name="eventModalityId"
                legend="Modalidades disponibles"
                options={radioOptions}
                value={selectedModalityId}
                onChange={(val) => {
                  setSelectedModalityId(val);
                  setClientErrors([]);
                }}
                required
                hint="Los precios incluyen los gastos de gestión en euros y se verifican siempre en servidor."
              />

              <ul
                aria-label="Estado de plazas por modalidad"
                className="m-0 flex list-none flex-wrap gap-2 border-t border-[var(--oak-border-divider-decorative)] pt-3"
              >
                {event.modalities.map((mod) => (
                  <li key={mod.id} className="flex flex-wrap items-center gap-2 text-[14px]">
                    <span className="font-semibold text-[var(--oak-text-primary)]">
                      {mod.name}:
                    </span>
                    <CapacityBadge
                      state={resolveWizardCapacityState(mod)}
                      remainingSpots={mod.remainingSpots}
                    />
                  </li>
                ))}
              </ul>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <Button
                type="submit"
                variant="primary"
                loading={isSubmitting}
                loadingLabel="Guardando borrador..."
                disabled={!event.canRegister}
                disabledReason={
                  !event.canRegister ? "Este reto no admite nuevas inscripciones." : undefined
                }
              >
                Continuar a datos
              </Button>
              <OakLink href={buildRetoPublicHref(event.slug)} variant="return">
                Guardar borrador y salir
              </OakLink>
            </div>
          </form>
        </div>

        <aside className="flex flex-col gap-4 lg:sticky lg:top-24 lg:col-span-4">
          {summaryPricing ? (
            <PriceSummary
              modalityName={summaryPricing.modalityName}
              unitAmountCents={summaryPricing.unitAmountCents}
              managementFeeCents={summaryPricing.managementFeeCents}
              totalCents={summaryPricing.totalCents}
              cancellationPolicySummary={event.cancellationPolicySummary}
            />
          ) : (
            <section
              aria-label="Resumen económico"
              className="rounded-[var(--oak-radius-lg)] border-2 border-[var(--oak-border-control-default)] bg-[var(--oak-surface-raised)] p-5"
            >
              <p className="m-0 text-[14px] text-[var(--oak-text-primary)]">
                Selecciona una modalidad con tarifa activa para ver el desglose en euros.
              </p>
            </section>
          )}
        </aside>
      </div>
    </RegistrationWizardShell>
  );
}
