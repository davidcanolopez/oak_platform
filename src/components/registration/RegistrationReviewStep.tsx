"use client";

import { useRouter } from "next/navigation";
import { useCallback, useMemo, useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/Button";
import { DialogSheet } from "@/components/ui/DialogSheet";
import { CheckboxField, FormErrorSummary, type FormErrorItem } from "@/components/ui/FormFields";
import { InlineAlert } from "@/components/ui/InlineAlert";
import { OakLink } from "@/components/ui/OakLink";
import { PriceSummary } from "@/components/ui/PriceSummary";
import {
  buildRetoPublicHref,
  buildWizardLoginHref,
  buildWizardStepHref,
  buildWizardSteps,
  extractRegistrationClientDataFromPayload,
  formatMadridTimestamp,
  isBrowserOffline,
  parseRegistrationApiError,
  readSafeJson,
  REGISTRATION_CONSENT_VERSION,
  REGISTRATION_NETWORK_ERROR_ES,
  type WizardEventSummary,
  type WizardNotice,
  type WizardRegistrationClientData,
} from "./registration-client";
import { RegistrationWizardShell } from "./RegistrationWizardShell";

export interface RegistrationReviewStepProps {
  readonly event: WizardEventSummary;
  readonly initialDraft: WizardRegistrationClientData;
  readonly hasActiveOrganizerMembership?: boolean;
}

export function RegistrationReviewStep({
  event,
  initialDraft,
  hasActiveOrganizerMembership = false,
}: RegistrationReviewStepProps) {
  const router = useRouter();
  const [draft, setDraft] = useState<WizardRegistrationClientData>(initialDraft);
  const [priceChangedAlert, setPriceChangedAlert] = useState<boolean>(
    initialDraft.priceChangedSinceDraft,
  );
  const [acceptRegulation, setAcceptRegulation] = useState(false);
  const [acceptCommunications, setAcceptCommunications] = useState(false);
  const [regulationError, setRegulationError] = useState<string | undefined>(undefined);
  const [summaryErrors, setSummaryErrors] = useState<readonly FormErrorItem[]>([]);
  const [notice, setNotice] = useState<WizardNotice | null>(null);
  const [draftExpired, setDraftExpired] = useState(false);
  const [policyOpen, setPolicyOpen] = useState(false);
  const [isRefreshingPrice, setIsRefreshingPrice] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const inFlightRef = useRef(false);
  const summaryRef = useRef<HTMLDivElement>(null);

  const currentPath = buildWizardStepHref(event.id, "revision", draft.id);
  const steps = useMemo(
    () =>
      buildWizardSteps({
        eventId: event.id,
        currentStep: "revision",
        completedStage: draft.completedStage,
        draftId: draft.id,
        canNavigateBack: draft.status === "DRAFT",
      }),
    [draft.completedStage, draft.id, draft.status, event.id],
  );

  const handleRefreshPrice = useCallback(async () => {
    if (inFlightRef.current) {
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
    setIsRefreshingPrice(true);
    setNotice(null);

    try {
      const response = await fetch(`/api/v1/registrations/${draft.id}/modality`, {
        method: "PATCH",
        credentials: "same-origin",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({ eventModalityId: draft.eventModalityId }),
      });

      const payload = await readSafeJson(response);
      if (!response.ok) {
        const parsedError = parseRegistrationApiError(
          response.status,
          payload,
          response.headers.get("Retry-After"),
          "No hemos podido actualizar la tarifa",
        );
        if (parsedError.requiresLogin) {
          router.push(buildWizardLoginHref(currentPath, "sesion-expirada"));
          return;
        }
        if (parsedError.isDraftExpired) {
          setDraftExpired(true);
        }
        setNotice({
          tone: parsedError.isDraftExpired ? "warning" : "danger",
          title: parsedError.title,
          description: parsedError.description,
        });
        return;
      }

      const refreshed = extractRegistrationClientDataFromPayload(payload);
      if (!refreshed) {
        setNotice({
          tone: "danger",
          title: "No hemos podido verificar la nueva tarifa",
          description: "La respuesta del servidor no incluyó el desglose actualizado.",
        });
        return;
      }

      setDraft(refreshed);
      setPriceChangedAlert(refreshed.priceChangedSinceDraft);
      setNotice({
        tone: "success",
        title: "Importe actualizado con la tarifa vigente",
        description:
          "Hemos recalculado el desglose en servidor en euros. Revísalo y confirma tu consentimiento para continuar.",
      });
    } catch {
      setNotice({
        tone: "danger",
        title: "Sin conexión con el servidor",
        description: REGISTRATION_NETWORK_ERROR_ES,
      });
    } finally {
      inFlightRef.current = false;
      setIsRefreshingPrice(false);
    }
  }, [currentPath, draft.eventModalityId, draft.id, router]);

  const handleSubmit = useCallback(
    async (e: FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      if (inFlightRef.current) {
        return;
      }
      setNotice(null);

      if (priceChangedAlert) {
        setNotice({
          tone: "warning",
          title: "Actualiza primero la tarifa vigente",
          description:
            "El importe ha cambiado desde que iniciaste el borrador. Pulsa «Actualizar importe con tarifa vigente» antes de continuar.",
        });
        return;
      }

      if (!acceptRegulation) {
        const message = "Debes aceptar el reglamento y la política de cancelación para continuar.";
        setRegulationError(message);
        setSummaryErrors([
          {
            fieldId: "reg-accept-regulation",
            label: "Reglamento del reto",
            message,
          },
        ]);
        queueMicrotask(() => summaryRef.current?.focus());
        return;
      }

      setRegulationError(undefined);
      setSummaryErrors([]);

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
        const response = await fetch(`/api/v1/registrations/${draft.id}/review`, {
          method: "POST",
          credentials: "same-origin",
          headers: {
            "Content-Type": "application/json",
            Accept: "application/json",
          },
          body: JSON.stringify({
            acceptEventRegulation: true,
            regulationConsentVersion: REGISTRATION_CONSENT_VERSION,
            acceptEventCommunications: acceptCommunications,
            communicationsConsentVersion: acceptCommunications
              ? REGISTRATION_CONSENT_VERSION
              : null,
            knownPriceTierId: draft.priceTierId,
          }),
        });

        const payload = await readSafeJson(response);

        if (!response.ok) {
          const parsedError = parseRegistrationApiError(
            response.status,
            payload,
            response.headers.get("Retry-After"),
            "No hemos podido registrar tu revisión",
          );
          if (parsedError.requiresLogin) {
            router.push(buildWizardLoginHref(currentPath, "sesion-expirada"));
            return;
          }
          if (parsedError.isDraftExpired) {
            setDraftExpired(true);
          }
          if (parsedError.isPriceChanged) {
            setPriceChangedAlert(true);
          }
          setNotice({
            tone: parsedError.isPriceChanged || parsedError.isDraftExpired ? "warning" : "danger",
            title: parsedError.title,
            description: parsedError.description,
          });
          return;
        }

        const reviewed = extractRegistrationClientDataFromPayload(payload);
        if (!reviewed) {
          setNotice({
            tone: "danger",
            title: "No hemos podido confirmar la revisión",
            description: "La respuesta del servidor no incluyó un borrador válido.",
          });
          return;
        }

        setDraft(reviewed);
        router.push(buildWizardStepHref(event.id, "pago", reviewed.id));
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
      acceptCommunications,
      acceptRegulation,
      currentPath,
      draft.id,
      draft.priceTierId,
      event.id,
      priceChangedAlert,
      router,
    ],
  );

  const participant = draft.participant;

  return (
    <RegistrationWizardShell
      eventTitle={event.title}
      eventSlug={event.slug}
      currentPath={currentPath}
      heading="Revisión y consentimiento"
      steps={steps}
      hasActiveOrganizerMembership={hasActiveOrganizerMembership}
    >
      <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-12">
        <div className="flex flex-col gap-6 lg:col-span-8">
          {priceChangedAlert ? (
            <InlineAlert
              tone="warning"
              liveMode="polite"
              title="La tarifa vigente ha cambiado"
              description="Desde que guardaste el borrador se ha activado un nuevo tramo de tarifa. Actualiza el importe para revisar la cifra definitiva en euros antes de continuar."
              action={
                <Button
                  variant="secondary"
                  loading={isRefreshingPrice}
                  loadingLabel="Actualizando tarifa..."
                  disabled={draftExpired}
                  onClick={() => {
                    void handleRefreshPrice();
                  }}
                >
                  Actualizar importe con tarifa vigente
                </Button>
              }
            />
          ) : null}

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
                ? "Debes revisar los consentimientos obligatorios antes de continuar."
                : undefined
            }
          />

          <section
            aria-labelledby="review-summary-heading"
            className="flex flex-col gap-4 rounded-[var(--oak-radius-lg)] border-2 border-[var(--oak-border-control-default)] bg-[var(--oak-surface-raised)] p-5 shadow-[var(--oak-elevation-sm)]"
          >
            <h2
              id="review-summary-heading"
              className="oak-font-display m-0 text-[22px] leading-[1.2] font-semibold text-[var(--oak-text-brand)]"
            >
              Resumen de tu inscripción
            </h2>

            <dl className="m-0 flex flex-col gap-3 text-[14px]">
              <div className="flex flex-col gap-0.5 border-b border-[var(--oak-border-divider-decorative)] pb-2 sm:flex-row sm:justify-between">
                <dt className="font-medium text-[var(--oak-text-secondary)]">Reto</dt>
                <dd className="m-0 font-semibold text-[var(--oak-text-primary)]">
                  {draft.eventTitle}
                </dd>
              </div>
              <div className="flex flex-col gap-0.5 border-b border-[var(--oak-border-divider-decorative)] pb-2 sm:flex-row sm:justify-between">
                <dt className="font-medium text-[var(--oak-text-secondary)]">Fecha de salida</dt>
                <dd className="m-0 text-[var(--oak-text-primary)]">
                  {formatMadridTimestamp(draft.eventStartsAtUtc)}
                </dd>
              </div>
              <div className="flex flex-col gap-0.5 border-b border-[var(--oak-border-divider-decorative)] pb-2 sm:flex-row sm:justify-between">
                <dt className="font-medium text-[var(--oak-text-secondary)]">Lugar</dt>
                <dd className="m-0 text-[var(--oak-text-primary)]">
                  {event.municipality} · {event.locationName}
                </dd>
              </div>
              <div className="flex flex-col gap-0.5 border-b border-[var(--oak-border-divider-decorative)] pb-2 sm:flex-row sm:justify-between">
                <dt className="font-medium text-[var(--oak-text-secondary)]">Modalidad</dt>
                <dd className="m-0 font-semibold text-[var(--oak-text-primary)]">
                  {draft.modalityName}
                </dd>
              </div>
              {participant ? (
                <>
                  <div className="flex flex-col gap-0.5 border-b border-[var(--oak-border-divider-decorative)] pb-2 sm:flex-row sm:justify-between">
                    <dt className="font-medium text-[var(--oak-text-secondary)]">Participante</dt>
                    <dd className="m-0 text-[var(--oak-text-primary)]">{participant.fullName}</dd>
                  </div>
                  <div className="flex flex-col gap-0.5 border-b border-[var(--oak-border-divider-decorative)] pb-2 sm:flex-row sm:justify-between">
                    <dt className="font-medium text-[var(--oak-text-secondary)]">
                      Correo electrónico
                    </dt>
                    <dd className="m-0 text-[var(--oak-text-primary)]">{participant.email}</dd>
                  </div>
                  {participant.birthDate ? (
                    <div className="flex flex-col gap-0.5 border-b border-[var(--oak-border-divider-decorative)] pb-2 sm:flex-row sm:justify-between">
                      <dt className="font-medium text-[var(--oak-text-secondary)]">
                        Fecha de nacimiento
                      </dt>
                      <dd className="m-0 text-[var(--oak-text-primary)]">
                        {participant.birthDate}
                      </dd>
                    </div>
                  ) : null}
                  {participant.phone ? (
                    <div className="flex flex-col gap-0.5 border-b border-[var(--oak-border-divider-decorative)] pb-2 sm:flex-row sm:justify-between">
                      <dt className="font-medium text-[var(--oak-text-secondary)]">Teléfono</dt>
                      <dd className="m-0 text-[var(--oak-text-primary)]">{participant.phone}</dd>
                    </div>
                  ) : null}
                  {participant.emergencyContact ? (
                    <div className="flex flex-col gap-0.5 border-b border-[var(--oak-border-divider-decorative)] pb-2 sm:flex-row sm:justify-between">
                      <dt className="font-medium text-[var(--oak-text-secondary)]">
                        Contacto de emergencia
                      </dt>
                      <dd className="m-0 text-[var(--oak-text-primary)]">
                        {participant.emergencyContact}
                      </dd>
                    </div>
                  ) : null}
                  {participant.clubOrTeam ? (
                    <div className="flex flex-col gap-0.5 sm:flex-row sm:justify-between">
                      <dt className="font-medium text-[var(--oak-text-secondary)]">
                        Club o equipo
                      </dt>
                      <dd className="m-0 text-[var(--oak-text-primary)]">
                        {participant.clubOrTeam}
                      </dd>
                    </div>
                  ) : null}
                </>
              ) : null}
            </dl>

            <div className="flex flex-wrap gap-3 pt-1">
              <OakLink href={buildWizardStepHref(event.id, "datos", draft.id)} variant="return">
                Editar datos
              </OakLink>
              <DialogSheet
                open={policyOpen}
                onOpenChange={setPolicyOpen}
                variant="sheet"
                title="Reglamento y política de cancelación"
                description={`Versión de referencia ${REGISTRATION_CONSENT_VERSION} · ${event.organizationDisplayName}`}
                trigger={
                  <Button variant="secondary" type="button">
                    Leer reglamento y política de cancelación
                  </Button>
                }
                footer={
                  <Button variant="primary" type="button" onClick={() => setPolicyOpen(false)}>
                    Entendido
                  </Button>
                }
              >
                <div className="flex flex-col gap-4 text-[14px] leading-[1.5] text-[var(--oak-text-primary)]">
                  <div>
                    <h3 className="m-0 mb-1 text-[16px] font-semibold text-[var(--oak-text-brand)]">
                      Resumen del reglamento
                    </h3>
                    <p className="m-0">{event.regulationSummary}</p>
                  </div>
                  <div>
                    <h3 className="m-0 mb-1 text-[16px] font-semibold text-[var(--oak-text-brand)]">
                      Política de cancelación y reembolsos
                    </h3>
                    <p className="m-0">{event.cancellationPolicySummary}</p>
                  </div>
                  <div>
                    <h3 className="m-0 mb-1 text-[16px] font-semibold text-[var(--oak-text-brand)]">
                      Contacto público de la organización
                    </h3>
                    <p className="m-0">{event.publicContactEmail}</p>
                  </div>
                  <p className="m-0 text-[13px] text-[var(--oak-text-secondary)]">
                    Entorno beta con documento informativo {REGISTRATION_CONSENT_VERSION}. No se
                    solicitan documentos de identidad ni datos de salud (D1-09).
                  </p>
                </div>
              </DialogSheet>
            </div>
          </section>

          <form
            onSubmit={(e) => void handleSubmit(e)}
            noValidate
            className="flex flex-col gap-4 rounded-[var(--oak-radius-lg)] border-2 border-[var(--oak-border-control-default)] bg-[var(--oak-surface-raised)] p-5 shadow-[var(--oak-elevation-sm)]"
          >
            <h2 className="oak-font-display m-0 text-[20px] leading-[1.25] font-semibold text-[var(--oak-text-brand)]">
              Consentimientos explícitos
            </h2>

            <CheckboxField
              id="reg-accept-regulation"
              label={`He leído y acepto el reglamento y la política de cancelación del reto (versión ${REGISTRATION_CONSENT_VERSION}).`}
              required
              checked={acceptRegulation}
              error={regulationError}
              onChange={(e) => {
                setAcceptRegulation(e.target.checked);
                if (e.target.checked) {
                  setRegulationError(undefined);
                  setSummaryErrors([]);
                }
              }}
            />

            <CheckboxField
              id="reg-accept-communications"
              label={`Acepto recibir comunicaciones informativas sobre este reto (versión ${REGISTRATION_CONSENT_VERSION}).`}
              optionalLabel
              checked={acceptCommunications}
              hint="Esta casilla es completamente opcional y nunca condiciona tu inscripción."
              onChange={(e) => setAcceptCommunications(e.target.checked)}
            />

            <div className="flex flex-wrap items-center gap-3 pt-2">
              <Button
                type="submit"
                variant="primary"
                loading={isSubmitting}
                loadingLabel="Guardando revisión..."
                disabled={draftExpired || priceChangedAlert}
                disabledReason={
                  priceChangedAlert
                    ? "Actualiza primero el importe con la tarifa vigente."
                    : undefined
                }
              >
                {draft.pricing.totalCents === 0 ? "Continuar a confirmación" : "Continuar al pago"}
              </Button>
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
