"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { InlineAlert } from "@/components/ui/InlineAlert";
import { OakLink } from "@/components/ui/OakLink";
import { PriceSummary } from "@/components/ui/PriceSummary";
import { StatusBadge } from "@/components/ui/StatusBadge";
import {
  buildRetoPublicHref,
  buildWizardLoginHref,
  buildWizardStepHref,
  buildWizardSteps,
  extractRegistrationClientDataFromPayload,
  formatMadridTimestamp,
  formatPriceLabel,
  formatRemainingCountdown,
  generateIdempotencyKey,
  isBrowserOffline,
  parseCheckoutSessionResponse,
  parseRegistrationApiError,
  readSafeJson,
  REGISTRATION_NETWORK_ERROR_ES,
  type WizardEventSummary,
  type WizardNotice,
  type WizardRegistrationClientData,
} from "./registration-client";
import { RegistrationWizardShell } from "./RegistrationWizardShell";

export interface RegistrationPaymentStepProps {
  readonly event: WizardEventSummary;
  readonly initialDraft: WizardRegistrationClientData;
  readonly checkoutCancelled?: boolean;
  readonly hasActiveOrganizerMembership?: boolean;
  readonly onExternalNavigate?: (checkoutUrl: string) => void;
}

export function RegistrationPaymentStep({
  event,
  initialDraft,
  checkoutCancelled = false,
  hasActiveOrganizerMembership = false,
  onExternalNavigate,
}: RegistrationPaymentStepProps) {
  const router = useRouter();
  const [draft, setDraft] = useState<WizardRegistrationClientData>(initialDraft);
  const [priceChangedAlert, setPriceChangedAlert] = useState<boolean>(
    initialDraft.priceChangedSinceDraft,
  );
  const [notice, setNotice] = useState<WizardNotice | null>(null);
  const [justConfirmed, setJustConfirmed] = useState(false);
  const [draftExpired, setDraftExpired] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const inFlightRef = useRef(false);
  const idempotencyKeyRef = useRef<string>(generateIdempotencyKey());
  const lastPriceTierIdRef = useRef<string>(initialDraft.priceTierId);

  useEffect(() => {
    if (lastPriceTierIdRef.current !== draft.priceTierId) {
      lastPriceTierIdRef.current = draft.priceTierId;
      idempotencyKeyRef.current = generateIdempotencyKey();
    }
  }, [draft.priceTierId]);

  useEffect(() => {
    if (draft.status !== "PENDING_PAYMENT" || !draft.reservedUntilUtc) {
      return;
    }
    const timer = globalThis.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => globalThis.clearInterval(timer);
  }, [draft.reservedUntilUtc, draft.status]);

  const countdown = useMemo(
    () => formatRemainingCountdown(draft.reservedUntilUtc, nowMs),
    [draft.reservedUntilUtc, nowMs],
  );

  const currentPath = `${buildWizardStepHref(event.id, "pago", draft.id)}${checkoutCancelled ? "&checkout=cancelled" : ""}`;
  const isDraft = draft.status === "DRAFT";
  const isFree = draft.pricing.totalCents === 0;
  const isConfirmed = draft.status === "CONFIRMED";
  const isPending = draft.status === "PENDING_PAYMENT";
  const isCancelledOrRefunded = draft.status === "CANCELLED" || draft.status === "REFUNDED";

  const steps = useMemo(
    () =>
      buildWizardSteps({
        eventId: event.id,
        currentStep: "pago",
        completedStage: isConfirmed ? 4 : draft.completedStage,
        draftId: draft.id,
        canNavigateBack: isDraft,
      }),
    [draft.completedStage, draft.id, event.id, isConfirmed, isDraft],
  );

  const reloadRegistrationDetail =
    useCallback(async (): Promise<WizardRegistrationClientData | null> => {
      const response = await fetch(`/api/v1/registrations/${draft.id}`, {
        method: "GET",
        credentials: "same-origin",
        headers: { Accept: "application/json" },
      });
      const payload = await readSafeJson(response);
      if (response.status === 401) {
        router.push(buildWizardLoginHref(currentPath, "sesion-expirada"));
        return null;
      }
      if (!response.ok) {
        return null;
      }
      const reloaded = extractRegistrationClientDataFromPayload(payload);
      if (reloaded) {
        setDraft(reloaded);
        setPriceChangedAlert(reloaded.priceChangedSinceDraft);
      }
      return reloaded;
    }, [currentPath, draft.id, router]);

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
    setIsBusy(true);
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
          description: "La respuesta del servidor no incluyó un importe válido.",
        });
        return;
      }
      idempotencyKeyRef.current = generateIdempotencyKey();
      setDraft(refreshed);
      setPriceChangedAlert(refreshed.priceChangedSinceDraft);
      setNotice({
        tone: "success",
        title: "Importe actualizado con la tarifa vigente",
        description: "Ya puedes confirmar tu inscripción con el importe recalculado en servidor.",
      });
    } catch {
      setNotice({
        tone: "danger",
        title: "Sin conexión con el servidor",
        description: REGISTRATION_NETWORK_ERROR_ES,
      });
    } finally {
      inFlightRef.current = false;
      setIsBusy(false);
    }
  }, [currentPath, draft.eventModalityId, draft.id, router]);

  const handleConfirmFree = useCallback(async () => {
    if (inFlightRef.current || priceChangedAlert) {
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
    setIsBusy(true);
    setNotice(null);

    try {
      const response = await fetch(`/api/v1/registrations/${draft.id}/confirm-free`, {
        method: "POST",
        credentials: "same-origin",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
          "Idempotency-Key": idempotencyKeyRef.current,
        },
        body: JSON.stringify({ knownPriceTierId: draft.priceTierId }),
      });

      const payload = await readSafeJson(response);

      if (!response.ok) {
        const parsedError = parseRegistrationApiError(
          response.status,
          payload,
          response.headers.get("Retry-After"),
          "No hemos podido confirmar la inscripción gratuita",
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
        if (parsedError.code === "REGISTRATION_PAYMENT_REQUIRED") {
          await reloadRegistrationDetail();
        }
        setNotice({
          tone: parsedError.isPriceChanged || parsedError.isDraftExpired ? "warning" : "danger",
          title: parsedError.title,
          description: parsedError.description,
        });
        return;
      }

      const confirmed = extractRegistrationClientDataFromPayload(payload);
      if (!confirmed) {
        setNotice({
          tone: "danger",
          title: "No hemos podido verificar la confirmación",
          description: "Recarga la página para comprobar el estado actual de tu inscripción.",
        });
        return;
      }

      setDraft(confirmed);
      setJustConfirmed(true);
      setPriceChangedAlert(false);
    } catch {
      setNotice({
        tone: "danger",
        title: "Sin conexión con el servidor",
        description: REGISTRATION_NETWORK_ERROR_ES,
      });
    } finally {
      inFlightRef.current = false;
      setIsBusy(false);
    }
  }, [
    currentPath,
    draft.id,
    draft.priceTierId,
    priceChangedAlert,
    reloadRegistrationDetail,
    router,
  ]);

  const handleStartCheckout = useCallback(async () => {
    if (inFlightRef.current || priceChangedAlert) {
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
    setIsBusy(true);
    setNotice(null);

    try {
      const response = await fetch(`/api/v1/registrations/${draft.id}/checkout`, {
        method: "POST",
        credentials: "same-origin",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
          "Idempotency-Key": idempotencyKeyRef.current,
        },
        body: JSON.stringify({ knownPriceTierId: draft.priceTierId }),
      });

      const payload = await readSafeJson(response);

      if (!response.ok) {
        const parsedError = parseRegistrationApiError(
          response.status,
          payload,
          response.headers.get("Retry-After"),
          "No hemos podido iniciar el pago",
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
        if (parsedError.code === "REGISTRATION_FREE_MUST_CONFIRM_DIRECTLY") {
          await reloadRegistrationDetail();
        }
        setNotice({
          tone: parsedError.isPriceChanged || parsedError.isDraftExpired ? "warning" : "danger",
          title: parsedError.title,
          description: parsedError.description,
        });
        return;
      }

      const checkout = parseCheckoutSessionResponse(payload);
      if (!checkout) {
        setNotice({
          tone: "danger",
          title: "No hemos podido verificar la pasarela de pago",
          description:
            "La dirección devuelta por el servidor no cumple los controles de seguridad de Stripe Checkout. No hemos redirigido tu sesión ni realizado ningún cobro.",
        });
        return;
      }

      setDraft((prev) => ({
        ...prev,
        status: "PENDING_PAYMENT",
        reservedUntilUtc: checkout.reservedUntilUtc,
        pricing: checkout.pricing,
      }));

      if (onExternalNavigate) {
        onExternalNavigate(checkout.checkoutUrl);
      } else {
        window.location.assign(checkout.checkoutUrl);
      }
    } catch {
      setNotice({
        tone: "danger",
        title: "Sin conexión con el servidor",
        description: REGISTRATION_NETWORK_ERROR_ES,
      });
    } finally {
      inFlightRef.current = false;
      setIsBusy(false);
    }
  }, [
    currentPath,
    draft.id,
    draft.priceTierId,
    onExternalNavigate,
    priceChangedAlert,
    reloadRegistrationDetail,
    router,
  ]);

  const handleCancelAttempt = useCallback(async () => {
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
    setIsBusy(true);
    setNotice(null);

    try {
      const response = await fetch(`/api/v1/registrations/${draft.id}/cancel`, {
        method: "POST",
        credentials: "same-origin",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({
          reason: "Cancelación de intento pendiente desde el asistente de pago.",
        }),
      });

      const payload = await readSafeJson(response);

      if (response.status === 401) {
        router.push(buildWizardLoginHref(currentPath, "sesion-expirada"));
        return;
      }

      // AMB-P408-07: On 409, reload GET /registrations/[id] before claiming cancellation.
      if (response.status === 409) {
        const reloaded = await reloadRegistrationDetail();
        const parsedError = parseRegistrationApiError(
          response.status,
          payload,
          response.headers.get("Retry-After"),
          "No hemos podido confirmar la cancelación",
        );
        if (reloaded && reloaded.status === "CONFIRMED") {
          setNotice({
            tone: "success",
            title: "Tu inscripción ya está confirmada",
            description:
              "Hemos actualizado el estado desde el servidor: no se ha cancelado porque tu inscripción ya figuraba confirmada.",
          });
          return;
        }
        if (reloaded && reloaded.status === "CANCELLED") {
          setNotice({
            tone: "info",
            title: "Intento cancelado",
            description:
              "El servidor confirma que el intento anterior ya está cancelado. Puedes elegir modalidad para empezar de nuevo.",
          });
          return;
        }
        setNotice({
          tone: "warning",
          title: parsedError.title,
          description: reloaded
            ? parsedError.description
            : "No hemos podido verificar el estado actual de la inscripción tras el conflicto. Recarga la página antes de volver a intentarlo.",
        });
        return;
      }

      if (!response.ok) {
        const parsedError = parseRegistrationApiError(
          response.status,
          payload,
          response.headers.get("Retry-After"),
          "No hemos podido cancelar el intento",
        );
        setNotice({
          tone: "danger",
          title: parsedError.title,
          description: parsedError.description,
        });
        return;
      }

      const cancelled = extractRegistrationClientDataFromPayload(payload);
      if (!cancelled) {
        setNotice({
          tone: "danger",
          title: "No hemos podido confirmar la cancelación",
          description: "Recarga la página para comprobar el estado actualizado.",
        });
        return;
      }

      setDraft(cancelled);
      setNotice({
        tone: "success",
        title: "Intento cancelado y plaza liberada",
        description:
          "Ya puedes volver al paso 1 para elegir modalidad y empezar una nueva inscripción.",
      });
    } catch {
      setNotice({
        tone: "danger",
        title: "Sin conexión con el servidor",
        description: REGISTRATION_NETWORK_ERROR_ES,
      });
    } finally {
      inFlightRef.current = false;
      setIsBusy(false);
    }
  }, [currentPath, draft.id, reloadRegistrationDetail, router]);

  const heading = isConfirmed
    ? "Inscripción confirmada"
    : isFree
      ? "Confirmar inscripción gratuita"
      : "Pago seguro";

  return (
    <RegistrationWizardShell
      eventTitle={event.title}
      eventSlug={event.slug}
      currentPath={currentPath}
      heading={heading}
      steps={steps}
      hasActiveOrganizerMembership={hasActiveOrganizerMembership}
    >
      <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-12">
        <div className="flex flex-col gap-6 lg:col-span-8">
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

          {isConfirmed ? (
            <section
              aria-labelledby="confirmed-heading"
              className="flex flex-col gap-5 rounded-[var(--oak-radius-lg)] border-2 border-[var(--oak-status-success-border-on-light)] bg-[var(--oak-surface-raised)] p-6 shadow-[var(--oak-elevation-sm)]"
            >
              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge tone="success" label="Inscripción confirmada" />
              </div>

              <InlineAlert
                tone="success"
                liveMode={justConfirmed ? "polite" : "off"}
                title="¡Tu plaza está confirmada!"
                description="Hemos registrado tu inscripción de forma definitiva. Conserva tu código de referencia."
              />

              <h2
                id="confirmed-heading"
                className="oak-font-display m-0 text-[24px] leading-[1.2] font-semibold text-[var(--oak-text-brand)]"
              >
                Código: {draft.registrationCode}
              </h2>

              <dl className="m-0 flex flex-col gap-3 text-[14px]">
                <div className="flex flex-col gap-0.5 border-b border-[var(--oak-border-divider-decorative)] pb-2 sm:flex-row sm:justify-between">
                  <dt className="font-medium text-[var(--oak-text-secondary)]">
                    Código de referencia
                  </dt>
                  <dd className="m-0 font-semibold text-[var(--oak-text-primary)]">
                    {draft.registrationCode}
                  </dd>
                </div>
                <div className="flex flex-col gap-0.5 border-b border-[var(--oak-border-divider-decorative)] pb-2 sm:flex-row sm:justify-between">
                  <dt className="font-medium text-[var(--oak-text-secondary)]">Modalidad</dt>
                  <dd className="m-0 font-semibold text-[var(--oak-text-primary)]">
                    {draft.modalityName}
                  </dd>
                </div>
                <div className="flex flex-col gap-0.5 border-b border-[var(--oak-border-divider-decorative)] pb-2 sm:flex-row sm:justify-between">
                  <dt className="font-medium text-[var(--oak-text-secondary)]">Fecha del reto</dt>
                  <dd className="m-0 text-[var(--oak-text-primary)]">
                    {formatMadridTimestamp(draft.eventStartsAtUtc)}
                  </dd>
                </div>
                <div className="flex flex-col gap-0.5 border-b border-[var(--oak-border-divider-decorative)] pb-2 sm:flex-row sm:justify-between">
                  <dt className="font-medium text-[var(--oak-text-secondary)]">Confirmada el</dt>
                  <dd className="m-0 text-[var(--oak-text-primary)]">
                    {formatMadridTimestamp(draft.confirmedAtUtc)}
                  </dd>
                </div>
                <div className="flex flex-col gap-0.5 sm:flex-row sm:justify-between">
                  <dt className="font-medium text-[var(--oak-text-secondary)]">Importe total</dt>
                  <dd className="m-0 font-semibold text-[var(--oak-text-primary)]">
                    {formatPriceLabel(draft.pricing.totalCents)}
                  </dd>
                </div>
              </dl>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <OakLink
                  href={buildRetoPublicHref(event.slug)}
                  variant="nav"
                  className="border-2 border-[var(--oak-border-control-strong)] bg-[var(--oak-action-primary-bg)] text-[var(--oak-action-primary-fg)]"
                >
                  Ver ficha del reto
                </OakLink>
                <OakLink href="/explorar" variant="return">
                  Explorar otros retos
                </OakLink>
              </div>
            </section>
          ) : isCancelledOrRefunded ? (
            <section className="flex flex-col gap-4 rounded-[var(--oak-radius-lg)] border-2 border-[var(--oak-border-control-default)] bg-[var(--oak-surface-raised)] p-6 shadow-[var(--oak-elevation-sm)]">
              <StatusBadge
                tone="disabled"
                label={
                  draft.status === "REFUNDED" ? "Inscripción reembolsada" : "Inscripción cancelada"
                }
              />
              <p className="m-0 text-[15px] leading-[1.5] text-[var(--oak-text-primary)]">
                Este intento ya no está activo. Puedes volver a elegir modalidad para iniciar una
                nueva inscripción.
              </p>
              <div className="flex flex-wrap items-center gap-3">
                <OakLink
                  href={buildWizardStepHref(event.id, "modalidad")}
                  variant="nav"
                  className="border-2 border-[var(--oak-border-control-strong)] bg-[var(--oak-action-primary-bg)] text-[var(--oak-action-primary-fg)]"
                >
                  Elegir modalidad y empezar de nuevo
                </OakLink>
                <OakLink href={buildRetoPublicHref(event.slug)} variant="return">
                  Ver ficha del reto
                </OakLink>
              </div>
            </section>
          ) : isPending ? (
            <section className="flex flex-col gap-5 rounded-[var(--oak-radius-lg)] border-2 border-[var(--oak-border-control-default)] bg-[var(--oak-surface-raised)] p-6 shadow-[var(--oak-elevation-sm)]">
              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge
                  tone={countdown.expired ? "danger" : "warning"}
                  label={countdown.expired ? "Reserva temporal caducada" : "Pendiente de pago"}
                />
              </div>

              {checkoutCancelled ? (
                <InlineAlert
                  tone={countdown.expired ? "warning" : "info"}
                  liveMode="off"
                  title="Has cancelado el pago en la pasarela"
                  description={
                    countdown.expired
                      ? "No se ha completado ningún cobro y la reserva temporal de 15 minutos ha caducado."
                      : "No se ha completado ningún cobro. Tu plaza sigue reservada temporalmente mientras no expire el contador."
                  }
                />
              ) : null}

              {countdown.expired ? (
                <>
                  <InlineAlert
                    tone="warning"
                    liveMode="polite"
                    title="La reserva temporal de 15 minutos ha caducado"
                    description="Cancela este intento para liberar la reserva anterior y empezar una nueva inscripción."
                  />
                  <div className="flex flex-wrap items-center gap-3">
                    <Button
                      variant="primary"
                      loading={isBusy}
                      loadingLabel="Cancelando intento..."
                      onClick={() => {
                        void handleCancelAttempt();
                      }}
                    >
                      Cancelar intento y empezar de nuevo
                    </Button>
                    <OakLink href={buildRetoPublicHref(event.slug)} variant="return">
                      Volver al reto
                    </OakLink>
                  </div>
                </>
              ) : (
                <>
                  <p className="m-0 text-[16px] leading-[1.5] text-[var(--oak-text-primary)]">
                    Tiempo restante de reserva:{" "}
                    <strong className="oak-font-display">{countdown.label}</strong> (caduca el{" "}
                    {formatMadridTimestamp(draft.reservedUntilUtc)}).
                  </p>
                  <p className="m-0 text-[14px] leading-[1.45] text-[var(--oak-text-secondary)]">
                    El pago se gestiona en Stripe Hosted Checkout (modo test). OAK no solicita ni
                    almacena datos de tarjeta.
                  </p>
                  <div className="flex flex-wrap items-center gap-3">
                    <Button
                      variant="primary"
                      loading={isBusy}
                      loadingLabel="Abriendo pasarela..."
                      onClick={() => {
                        void handleStartCheckout();
                      }}
                    >
                      Retomar pago seguro
                    </Button>
                    <Button
                      variant="secondary"
                      loading={isBusy}
                      loadingLabel="Cancelando..."
                      onClick={() => {
                        void handleCancelAttempt();
                      }}
                    >
                      Cancelar intento
                    </Button>
                  </div>
                </>
              )}
            </section>
          ) : (
            <section className="flex flex-col gap-5 rounded-[var(--oak-radius-lg)] border-2 border-[var(--oak-border-control-default)] bg-[var(--oak-surface-raised)] p-6 shadow-[var(--oak-elevation-sm)]">
              {priceChangedAlert ? (
                <InlineAlert
                  tone="warning"
                  liveMode="polite"
                  title="La tarifa vigente ha cambiado"
                  description="Actualiza el importe con la tarifa vigente antes de confirmar tu inscripción."
                  action={
                    <Button
                      variant="secondary"
                      loading={isBusy}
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

              {checkoutCancelled && !isFree ? (
                <InlineAlert
                  tone="info"
                  liveMode="off"
                  title="Pago cancelado"
                  description="No se ha realizado ningún cobro. Puedes reintentar el pago cuando quieras o salir conservando tu borrador."
                />
              ) : null}

              {isFree ? (
                <>
                  <InlineAlert
                    tone="info"
                    liveMode="off"
                    title="Inscripción gratuita sin pasarela de pago"
                    description="El importe total es 0,00 EUR. No te pediremos datos de tarjeta ni realizaremos ningún cargo."
                  />
                  <div className="flex flex-wrap items-center gap-3">
                    <Button
                      variant="primary"
                      loading={isBusy}
                      loadingLabel="Confirmando inscripción..."
                      disabled={draftExpired || priceChangedAlert}
                      onClick={() => {
                        void handleConfirmFree();
                      }}
                    >
                      Confirmar inscripción gratuita
                    </Button>
                    <OakLink
                      href={buildWizardStepHref(event.id, "revision", draft.id)}
                      variant="return"
                    >
                      Volver a revisión
                    </OakLink>
                    <OakLink href={buildRetoPublicHref(event.slug)} variant="return">
                      Guardar borrador y salir
                    </OakLink>
                  </div>
                </>
              ) : (
                <>
                  <InlineAlert
                    tone="info"
                    liveMode="off"
                    title="Pago seguro en Stripe Checkout (modo test)"
                    description="Al continuar reservaremos tu plaza durante 15 minutos y te llevaremos a la página oficial de Stripe (checkout.stripe.com). OAK nunca solicita ni almacena datos de tarjeta."
                  />
                  <div className="flex flex-wrap items-center gap-3">
                    <Button
                      variant="primary"
                      loading={isBusy}
                      loadingLabel="Reservando plaza..."
                      disabled={draftExpired || priceChangedAlert}
                      onClick={() => {
                        void handleStartCheckout();
                      }}
                    >
                      Continuar al pago seguro
                    </Button>
                    <OakLink
                      href={buildWizardStepHref(event.id, "revision", draft.id)}
                      variant="return"
                    >
                      Volver a revisión
                    </OakLink>
                    <OakLink href={buildRetoPublicHref(event.slug)} variant="return">
                      Guardar borrador y salir
                    </OakLink>
                  </div>
                </>
              )}
            </section>
          )}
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
