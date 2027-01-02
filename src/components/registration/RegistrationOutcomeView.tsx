"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { OakIcon } from "@/components/icons/OakIcons";
import { Button } from "@/components/ui/Button";
import { InlineAlert } from "@/components/ui/InlineAlert";
import { OakLink } from "@/components/ui/OakLink";
import { PriceSummary } from "@/components/ui/PriceSummary";
import { StatusBadge } from "@/components/ui/StatusBadge";
import {
  buildRetoPublicHref,
  buildWizardLoginHref,
  buildWizardStepHref,
  extractRegistrationClientDataFromPayload,
  formatMadridTimestamp,
  formatPriceLabel,
  formatRemainingCountdown,
  generateIdempotencyKey,
  isBrowserOffline,
  parseCheckoutSessionResponse,
  readSafeJson,
  REGISTRATION_NETWORK_ERROR_ES,
  type WizardNotice,
} from "./registration-client";
import {
  buildOutcomePath,
  canOfferPaymentRetry,
  deriveOutcomeKind,
  formatPaymentStatusLabel,
  getCommunicationStatusDisplay,
  OUTCOME_MANUAL_COOLDOWN_MS,
  OUTCOME_MAX_CONSECUTIVE_SERVER_ERRORS,
  OUTCOME_POLLING_DELAYS_MS,
  parseCheckoutOutcomeResponse,
  parseOutcomeApiError,
  shouldPollOutcome,
  type OutcomeClientData,
  type OutcomeCommunicationStatus,
  type OutcomeContextClientData,
  type OutcomeDerivedKind,
} from "./registration-outcome-client";
import { RegistrationWizardShell } from "./RegistrationWizardShell";

export type PollingStopReason =
  | "terminal"
  | "expired"
  | "max_ticks"
  | "server_errors"
  | "rate_limited"
  | "hidden"
  | "offline"
  | "auth_or_gone"
  | "manual";

export interface RegistrationOutcomeViewProps {
  readonly eventId: string;
  readonly initialOutcome: OutcomeClientData;
  readonly initialDetail: OutcomeContextClientData;
  readonly initialNowIsoUtc: string;
  readonly hasActiveOrganizerMembership?: boolean;
  readonly onExternalNavigate?: (checkoutUrl: string) => void;
}

const PRIMARY_LINK_CLASSES =
  "border-2 border-[var(--oak-border-control-strong)] bg-[var(--oak-action-primary-bg)] text-[var(--oak-action-primary-fg)]";

function getOutcomeHeading(kind: OutcomeDerivedKind, isDraftFailed: boolean): string {
  switch (kind) {
    case "confirmed":
      return "Inscripción confirmada";
    case "pending_active":
      return "Comprobando el estado de tu pago";
    case "pending_expired":
      return "Reserva temporal caducada";
    case "draft_failed_retryable":
      return "Pago no completado";
    case "draft_pending_or_unpaid":
      return isDraftFailed ? "Pago no completado" : "Inscripción en borrador";
    case "cancelled":
      return "Inscripción cancelada";
    case "refunded":
      return "Inscripción reembolsada";
  }
}

function getStoppedReasonMessage(reason: PollingStopReason | null, attempts: number): string {
  switch (reason) {
    case "max_ticks":
      return "Hemos completado las 6 comprobaciones automáticas previstas. El pago sigue sin confirmación del servidor; puedes comprobar de nuevo manualmente o volver al paso de pago.";
    case "server_errors":
      return "Hemos detenido las comprobaciones automáticas tras dos errores consecutivos de conexión. Puedes intentarlo manualmente en unos instantes.";
    case "rate_limited":
      return "Las comprobaciones automáticas están pausadas temporalmente por límite de solicitudes.";
    case "hidden":
      return "Hemos pausado las comprobaciones automáticas mientras la pestaña estaba en segundo plano. Pulsa «Comprobar estado ahora» para actualizar.";
    case "offline":
      return "No hay conexión a internet en este momento; hemos pausado las comprobaciones automáticas.";
    case "auth_or_gone":
      return "No es posible continuar comprobando automáticamente el estado de esta inscripción.";
    case "manual":
      return "Comprobación manual realizada. Pulsa «Comprobar estado ahora» cuando quieras volver a consultar.";
    case "terminal":
    case "expired":
      return "";
    case null:
      return attempts > 0
        ? `Comprobación automática ${String(attempts)} de ${String(OUTCOME_POLLING_DELAYS_MS.length)} completada. Esperando confirmación del servidor...`
        : "Comprobando automáticamente con el servidor hasta 6 veces en los próximos 60 segundos...";
  }
}

function resolveInitialNowMs(initialNowIsoUtc: string): number {
  const parsed = Date.parse(initialNowIsoUtc);
  return Number.isNaN(parsed) ? Date.now() : parsed;
}

export function OutcomeDraftExpiredView({
  hasActiveOrganizerMembership = false,
}: {
  readonly hasActiveOrganizerMembership?: boolean;
}) {
  return (
    <RegistrationWizardShell
      currentPath="/explorar"
      heading="Borrador caducado"
      hasActiveOrganizerMembership={hasActiveOrganizerMembership}
    >
      <section className="flex flex-col gap-5 rounded-[var(--oak-radius-lg)] border-2 border-[var(--oak-status-warning-border-on-light)] bg-[var(--oak-surface-raised)] p-6 shadow-[var(--oak-elevation-sm)]">
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge tone="warning" label="Borrador caducado" />
        </div>
        <InlineAlert
          tone="warning"
          liveMode="off"
          title="Este borrador de inscripción ha caducado"
          description="No se ha realizado ningún cobro automático ni es posible reintentar el pago sobre este borrador. Explora los retos disponibles para iniciar una nueva inscripción."
        />
        <div className="flex flex-wrap items-center gap-3">
          <OakLink href="/explorar" variant="nav" className={PRIMARY_LINK_CLASSES}>
            Explorar retos
          </OakLink>
          <OakLink href="/" variant="return">
            Ir al inicio
          </OakLink>
        </div>
      </section>
    </RegistrationWizardShell>
  );
}

export function OutcomeInvalidRegistrationIdView({
  hasActiveOrganizerMembership = false,
}: {
  readonly hasActiveOrganizerMembership?: boolean;
}) {
  return (
    <RegistrationWizardShell
      currentPath="/explorar"
      heading="Identificador de inscripción no válido"
      hasActiveOrganizerMembership={hasActiveOrganizerMembership}
    >
      <section className="flex flex-col gap-5 rounded-[var(--oak-radius-lg)] border-2 border-[var(--oak-status-danger-border-on-light)] bg-[var(--oak-surface-raised)] p-6 shadow-[var(--oak-elevation-sm)]">
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge tone="danger" label="Solicitud no válida" />
        </div>
        <InlineAlert
          tone="danger"
          liveMode="off"
          title="Falta un identificador de inscripción válido"
          description="No hemos podido localizar un resultado de inscripción con el enlace abierto. Vuelve al catálogo de retos para consultar las pruebas disponibles."
        />
        <div className="flex flex-wrap items-center gap-3">
          <OakLink href="/explorar" variant="nav" className={PRIMARY_LINK_CLASSES}>
            Explorar retos
          </OakLink>
          <OakLink href="/" variant="return">
            Ir al inicio
          </OakLink>
        </div>
      </section>
    </RegistrationWizardShell>
  );
}

export function OutcomeLoadErrorView({
  retryHref,
  hasActiveOrganizerMembership = false,
}: {
  readonly retryHref: string;
  readonly hasActiveOrganizerMembership?: boolean;
}) {
  return (
    <RegistrationWizardShell
      currentPath={retryHref}
      heading="Resultado temporalmente no disponible"
      hasActiveOrganizerMembership={hasActiveOrganizerMembership}
    >
      <section className="flex flex-col gap-5 rounded-[var(--oak-radius-lg)] border-2 border-[var(--oak-status-danger-border-on-light)] bg-[var(--oak-surface-raised)] p-6 shadow-[var(--oak-elevation-sm)]">
        <div className="flex flex-wrap items-center gap-2">
          <OakIcon name="status-danger" size={24} className="text-[var(--oak-text-brand)]" />
          <StatusBadge tone="danger" label="Error recuperable" />
        </div>
        <InlineAlert
          tone="danger"
          liveMode="polite"
          title="No hemos podido cargar el resultado"
          description="El servicio no está disponible en este momento. Tu inscripción no se ha modificado; vuelve a intentarlo en unos instantes."
        />
        <div className="flex flex-wrap items-center gap-3">
          <OakLink href={retryHref} variant="nav" className={PRIMARY_LINK_CLASSES}>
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
export function RegistrationOutcomeView({
  eventId,
  initialOutcome,
  initialDetail,
  initialNowIsoUtc,
  hasActiveOrganizerMembership = false,
  onExternalNavigate,
}: RegistrationOutcomeViewProps) {
  const router = useRouter();
  const [outcome, setOutcome] = useState<OutcomeClientData>(initialOutcome);
  const [detail, setDetail] = useState<OutcomeContextClientData>(initialDetail);
  const [nowMs, setNowMs] = useState<number>(() => resolveInitialNowMs(initialNowIsoUtc));
  const [notice, setNotice] = useState<WizardNotice | null>(null);
  const [draftExpiredFatal, setDraftExpiredFatal] = useState(false);
  const [hasPriceChanged, setHasPriceChanged] = useState(initialDetail.priceChangedSinceDraft);
  const [isChecking, setIsChecking] = useState(false);
  const [isRetrying, setIsRetrying] = useState(false);
  const [pollAttempts, setPollAttempts] = useState(0);
  const [stopReason, setStopReason] = useState<PollingStopReason | null>(null);
  const [rateLimitedUntilMs, setRateLimitedUntilMs] = useState<number | null>(null);
  const [manualCooldownUntilMs, setManualCooldownUntilMs] = useState<number | null>(null);
  const [liveConfirmed, setLiveConfirmed] = useState(false);
  const [liveCommUpdated, setLiveCommUpdated] = useState(false);
  const [liveExpired, setLiveExpired] = useState(false);
  const [detailPricingOverride, setDetailPricingOverride] = useState(false);

  const mountedRef = useRef(true);
  const routerRef = useRef(router);
  const outcomeRef = useRef<OutcomeClientData>(initialOutcome);
  const detailRef = useRef<OutcomeContextClientData>(initialDetail);
  const pollTimerRef = useRef<ReturnType<typeof globalThis.setTimeout> | null>(null);
  const pollTicksRef = useRef(0);
  const consecutiveServerErrorsRef = useRef(0);
  const outcomeInFlightRef = useRef(false);
  const retryInFlightRef = useRef(false);
  const rateLimitedUntilMsRef = useRef<number | null>(null);
  const pollingHaltedRef = useRef(false);
  const lastPriceTierIdRef = useRef<string>(initialDetail.priceTierId);
  const idempotencyKeyRef = useRef<string>(generateIdempotencyKey());
  const prevCommStatusRef = useRef<OutcomeCommunicationStatus>(initialOutcome.communicationStatus);

  useEffect(() => {
    routerRef.current = router;
  }, [router]);

  const cleanOutcomePath = useMemo(
    () => buildOutcomePath(eventId, outcome.registrationId),
    [eventId, outcome.registrationId],
  );
  const pagoHref = useMemo(
    () => buildWizardStepHref(eventId, "pago", outcome.registrationId),
    [eventId, outcome.registrationId],
  );
  const retoHref = useMemo(() => buildRetoPublicHref(detail.eventSlug), [detail.eventSlug]);
  const modalidadHref = useMemo(() => buildWizardStepHref(eventId, "modalidad"), [eventId]);

  const clearScheduledPoll = useCallback(() => {
    if (pollTimerRef.current !== null) {
      globalThis.clearTimeout(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

  const haltPolling = useCallback(
    (reason: PollingStopReason) => {
      pollingHaltedRef.current = true;
      clearScheduledPoll();
      if (mountedRef.current) {
        setStopReason(reason);
      }
    },
    [clearScheduledPoll],
  );

  const applyRateLimit = useCallback(
    (retryAfterSeconds: number, title: string, description: string) => {
      const untilMs = Date.now() + retryAfterSeconds * 1000;
      rateLimitedUntilMsRef.current = untilMs;
      haltPolling("rate_limited");
      if (mountedRef.current) {
        setNowMs(Date.now());
        setRateLimitedUntilMs(untilMs);
        setNotice({
          tone: "warning",
          title,
          description,
        });
      }
    },
    [haltPolling],
  );

  const fetchOutcomeOnce = useCallback(
    async (source: "auto" | "manual"): Promise<OutcomeClientData | null> => {
      if (outcomeInFlightRef.current || !mountedRef.current) {
        return null;
      }
      if (rateLimitedUntilMsRef.current !== null && Date.now() < rateLimitedUntilMsRef.current) {
        return null;
      }
      if (isBrowserOffline()) {
        haltPolling("offline");
        if (mountedRef.current && source === "manual") {
          setNotice({
            tone: "warning",
            title: "Sin conexión a internet",
            description: REGISTRATION_NETWORK_ERROR_ES,
          });
        }
        return null;
      }

      outcomeInFlightRef.current = true;
      if (source === "manual" && mountedRef.current) {
        setIsChecking(true);
        setNotice(null);
      }

      try {
        const response = await fetch(
          `/api/v1/registrations/${outcomeRef.current.registrationId}/outcome`,
          {
            method: "GET",
            credentials: "same-origin",
            headers: { Accept: "application/json" },
          },
        );

        const payload = await readSafeJson(response);
        if (!mountedRef.current) {
          return null;
        }

        if (response.status === 401) {
          haltPolling("auth_or_gone");
          routerRef.current.push(buildWizardLoginHref(cleanOutcomePath, "sesion-expirada"));
          return null;
        }

        if (response.status === 410) {
          haltPolling("auth_or_gone");
          setDraftExpiredFatal(true);
          return null;
        }

        if (response.status === 403 || response.status === 404) {
          const parsedError = parseOutcomeApiError(
            response.status,
            payload,
            response.headers.get("Retry-After"),
            "No hemos podido consultar el resultado",
          );
          haltPolling("auth_or_gone");
          setNotice({
            tone: "danger",
            title: parsedError.title,
            description: parsedError.description,
          });
          return null;
        }

        if (response.status === 429) {
          const parsedError = parseOutcomeApiError(
            429,
            payload,
            response.headers.get("Retry-After"),
            "Demasiadas solicitudes seguidas",
          );
          applyRateLimit(
            parsedError.retryAfterSeconds ?? 60,
            parsedError.title,
            parsedError.description,
          );
          return null;
        }

        if (!response.ok) {
          consecutiveServerErrorsRef.current += 1;
          const parsedError = parseOutcomeApiError(
            response.status,
            payload,
            response.headers.get("Retry-After"),
            "Error al comprobar el estado del pago",
          );
          if (
            consecutiveServerErrorsRef.current >= OUTCOME_MAX_CONSECUTIVE_SERVER_ERRORS ||
            source === "manual"
          ) {
            if (consecutiveServerErrorsRef.current >= OUTCOME_MAX_CONSECUTIVE_SERVER_ERRORS) {
              haltPolling("server_errors");
            }
            setNotice({
              tone: "warning",
              title: parsedError.title,
              description: parsedError.description,
            });
          }
          return null;
        }

        const parsedOutcome = parseCheckoutOutcomeResponse(payload);
        if (!parsedOutcome) {
          consecutiveServerErrorsRef.current += 1;
          if (
            consecutiveServerErrorsRef.current >= OUTCOME_MAX_CONSECUTIVE_SERVER_ERRORS ||
            source === "manual"
          ) {
            if (consecutiveServerErrorsRef.current >= OUTCOME_MAX_CONSECUTIVE_SERVER_ERRORS) {
              haltPolling("server_errors");
            }
            setNotice({
              tone: "warning",
              title: "Respuesta no verificada del servidor",
              description:
                "No hemos podido validar el estado recibido. Puedes volver a comprobarlo en unos instantes.",
            });
          }
          return null;
        }

        consecutiveServerErrorsRef.current = 0;
        const previous = outcomeRef.current;
        const now = Date.now();
        const prevKind = deriveOutcomeKind(previous, now);
        const nextKind = deriveOutcomeKind(parsedOutcome, now);

        if (prevKind !== "confirmed" && nextKind === "confirmed") {
          setLiveConfirmed(true);
          setNotice(null);
        }
        if (prevKind === "pending_active" && nextKind === "pending_expired") {
          setLiveExpired(true);
        }
        if (prevCommStatusRef.current !== parsedOutcome.communicationStatus) {
          prevCommStatusRef.current = parsedOutcome.communicationStatus;
          setLiveCommUpdated(true);
        }

        outcomeRef.current = parsedOutcome;
        setNowMs(now);
        setOutcome(parsedOutcome);

        if (nextKind === "confirmed" || nextKind === "cancelled" || nextKind === "refunded") {
          haltPolling("terminal");
        } else if (nextKind === "pending_expired") {
          haltPolling("expired");
        } else if (nextKind !== "pending_active") {
          haltPolling("terminal");
        }

        return parsedOutcome;
      } catch {
        if (!mountedRef.current) {
          return null;
        }
        consecutiveServerErrorsRef.current += 1;
        if (consecutiveServerErrorsRef.current >= OUTCOME_MAX_CONSECUTIVE_SERVER_ERRORS) {
          haltPolling("server_errors");
          setNotice({
            tone: "warning",
            title: "Sin conexión con el servidor",
            description:
              "Hemos detenido las comprobaciones automáticas tras dos errores consecutivos de red. Pulsa «Comprobar estado ahora» cuando recuperes conexión.",
          });
        } else if (source === "manual") {
          setNotice({
            tone: "warning",
            title: "Sin conexión con el servidor",
            description: REGISTRATION_NETWORK_ERROR_ES,
          });
        }
        return null;
      } finally {
        outcomeInFlightRef.current = false;
        if (mountedRef.current && source === "manual") {
          setIsChecking(false);
        }
      }
    },
    [applyRateLimit, cleanOutcomePath, haltPolling],
  );

  const fetchOutcomeOnceRef = useRef(fetchOutcomeOnce);
  useEffect(() => {
    fetchOutcomeOnceRef.current = fetchOutcomeOnce;
  }, [fetchOutcomeOnce]);

  // Bounded automatic polling loop (AMB-P409-06): 2s -> 4s -> 8s -> 15s -> 15s -> 16s (max 6 ticks).
  useEffect(() => {
    mountedRef.current = true;

    const scheduleNext = () => {
      if (!mountedRef.current || pollingHaltedRef.current) {
        return;
      }
      if (typeof document !== "undefined" && document.hidden) {
        haltPolling("hidden");
        return;
      }
      if (isBrowserOffline()) {
        haltPolling("offline");
        return;
      }
      if (!shouldPollOutcome(outcomeRef.current, Date.now())) {
        const currentKind = deriveOutcomeKind(outcomeRef.current, Date.now());
        haltPolling(currentKind === "pending_expired" ? "expired" : "terminal");
        return;
      }
      const nextDelay = OUTCOME_POLLING_DELAYS_MS.at(pollTicksRef.current);
      if (nextDelay === undefined) {
        haltPolling("max_ticks");
        return;
      }

      pollTimerRef.current = globalThis.setTimeout(() => {
        pollTimerRef.current = null;
        if (!mountedRef.current || pollingHaltedRef.current) {
          return;
        }
        if (typeof document !== "undefined" && document.hidden) {
          haltPolling("hidden");
          return;
        }
        if (isBrowserOffline()) {
          haltPolling("offline");
          return;
        }
        if (!shouldPollOutcome(outcomeRef.current, Date.now())) {
          const currentKind = deriveOutcomeKind(outcomeRef.current, Date.now());
          haltPolling(currentKind === "pending_expired" ? "expired" : "terminal");
          return;
        }
        pollTicksRef.current += 1;
        setPollAttempts(pollTicksRef.current);

        void fetchOutcomeOnceRef.current("auto").then(() => {
          if (!mountedRef.current || pollingHaltedRef.current) {
            return;
          }
          if (!shouldPollOutcome(outcomeRef.current, Date.now())) {
            return;
          }
          if (pollTicksRef.current >= OUTCOME_POLLING_DELAYS_MS.length) {
            haltPolling("max_ticks");
            return;
          }
          scheduleNext();
        });
      }, nextDelay);
    };

    if (
      !pollingHaltedRef.current &&
      shouldPollOutcome(outcomeRef.current, resolveInitialNowMs(initialNowIsoUtc))
    ) {
      scheduleNext();
    }

    const handleVisibilityChange = () => {
      if (typeof document !== "undefined" && document.hidden && !pollingHaltedRef.current) {
        haltPolling("hidden");
      }
    };
    const handleOffline = () => {
      if (!pollingHaltedRef.current) {
        haltPolling("offline");
      }
    };

    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", handleVisibilityChange);
    }
    if (typeof window !== "undefined") {
      window.addEventListener("offline", handleOffline);
    }

    return () => {
      mountedRef.current = false;
      clearScheduledPoll();
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", handleVisibilityChange);
      }
      if (typeof window !== "undefined") {
        window.removeEventListener("offline", handleOffline);
      }
    };
  }, [clearScheduledPoll, haltPolling, initialNowIsoUtc]);

  // Lightweight 1s clock ticker solely for active countdown, manual cooldown or Retry-After unlock.
  const needsClockTick = useMemo(() => {
    const isPendingActive = deriveOutcomeKind(outcome, nowMs) === "pending_active";
    const isCooldownActive = manualCooldownUntilMs !== null && nowMs < manualCooldownUntilMs;
    const isRateLimitActive = rateLimitedUntilMs !== null && nowMs < rateLimitedUntilMs;
    return isPendingActive || isCooldownActive || isRateLimitActive;
  }, [manualCooldownUntilMs, nowMs, outcome, rateLimitedUntilMs]);

  useEffect(() => {
    if (!needsClockTick) {
      return;
    }
    const timer = globalThis.setInterval(() => {
      const current = Date.now();
      setNowMs(current);
      if (
        outcomeRef.current.registrationStatus === "PENDING_PAYMENT" &&
        !shouldPollOutcome(outcomeRef.current, current) &&
        !pollingHaltedRef.current
      ) {
        setLiveExpired(true);
        haltPolling("expired");
      }
    }, 1000);
    return () => globalThis.clearInterval(timer);
  }, [haltPolling, needsClockTick]);

  const reloadDetailOnPriceConflict = useCallback(async () => {
    try {
      const response = await fetch(`/api/v1/registrations/${outcomeRef.current.registrationId}`, {
        method: "GET",
        credentials: "same-origin",
        headers: { Accept: "application/json" },
      });
      const payload = await readSafeJson(response);
      if (!mountedRef.current) {
        return;
      }
      if (response.status === 401) {
        router.push(buildWizardLoginHref(cleanOutcomePath, "sesion-expirada"));
        return;
      }
      if (response.status === 410) {
        haltPolling("auth_or_gone");
        setDraftExpiredFatal(true);
        return;
      }
      if (response.status === 429) {
        const parsedError = parseOutcomeApiError(
          429,
          payload,
          response.headers.get("Retry-After"),
          "Demasiadas solicitudes seguidas",
        );
        applyRateLimit(
          parsedError.retryAfterSeconds ?? 60,
          parsedError.title,
          parsedError.description,
        );
        return;
      }
      if (!response.ok) {
        setHasPriceChanged(true);
        return;
      }
      const reloaded = extractRegistrationClientDataFromPayload(payload);
      if (!reloaded) {
        setHasPriceChanged(true);
        return;
      }
      const nextDetail: OutcomeContextClientData = {
        id: reloaded.id,
        registrationCode: reloaded.registrationCode,
        eventId: reloaded.eventId,
        eventSlug: reloaded.eventSlug,
        eventTitle: reloaded.eventTitle,
        eventStartsAtUtc: reloaded.eventStartsAtUtc,
        eventTimezone: reloaded.eventTimezone,
        modalityName: reloaded.modalityName,
        priceTierId: reloaded.priceTierId,
        pricing: reloaded.pricing,
        priceChangedSinceDraft: reloaded.priceChangedSinceDraft,
        confirmedAtUtc: reloaded.confirmedAtUtc,
      };
      if (nextDetail.priceTierId !== lastPriceTierIdRef.current) {
        lastPriceTierIdRef.current = nextDetail.priceTierId;
        idempotencyKeyRef.current = generateIdempotencyKey();
      }
      detailRef.current = nextDetail;
      setDetail(nextDetail);
      setDetailPricingOverride(true);
      setHasPriceChanged(nextDetail.priceChangedSinceDraft);
    } catch {
      if (mountedRef.current) {
        setHasPriceChanged(true);
      }
    }
  }, [applyRateLimit, cleanOutcomePath, haltPolling, router]);

  const handleManualCheck = useCallback(async () => {
    const now = Date.now();
    if (
      outcomeInFlightRef.current ||
      (manualCooldownUntilMs !== null && now < manualCooldownUntilMs) ||
      (rateLimitedUntilMsRef.current !== null && now < rateLimitedUntilMsRef.current)
    ) {
      return;
    }
    haltPolling("manual");
    setManualCooldownUntilMs(now + OUTCOME_MANUAL_COOLDOWN_MS);
    setNowMs(now);
    await fetchOutcomeOnce("manual");
  }, [fetchOutcomeOnce, haltPolling, manualCooldownUntilMs]);

  const handleRetryPayment = useCallback(async () => {
    if (
      retryInFlightRef.current ||
      hasPriceChanged ||
      draftExpiredFatal ||
      !canOfferPaymentRetry(outcomeRef.current) ||
      (rateLimitedUntilMsRef.current !== null && Date.now() < rateLimitedUntilMsRef.current)
    ) {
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

    retryInFlightRef.current = true;
    setIsRetrying(true);
    setNotice(null);

    try {
      const response = await fetch(
        `/api/v1/registrations/${outcomeRef.current.registrationId}/checkout`,
        {
          method: "POST",
          credentials: "same-origin",
          headers: {
            "Content-Type": "application/json",
            Accept: "application/json",
            "Idempotency-Key": idempotencyKeyRef.current,
          },
          body: JSON.stringify({ knownPriceTierId: detailRef.current.priceTierId }),
        },
      );
      const payload = await readSafeJson(response);
      if (!mountedRef.current) {
        return;
      }

      if (!response.ok) {
        const parsedError = parseOutcomeApiError(
          response.status,
          payload,
          response.headers.get("Retry-After"),
          "No hemos podido iniciar el reintento de pago",
        );
        if (parsedError.requiresLogin) {
          haltPolling("auth_or_gone");
          router.push(buildWizardLoginHref(cleanOutcomePath, "sesion-expirada"));
          return;
        }
        if (parsedError.isDraftExpired) {
          haltPolling("auth_or_gone");
          setDraftExpiredFatal(true);
          return;
        }
        if (response.status === 429) {
          applyRateLimit(
            parsedError.retryAfterSeconds ?? 60,
            parsedError.title,
            parsedError.description,
          );
          return;
        }
        if (parsedError.isPriceChanged) {
          setHasPriceChanged(true);
          setNotice({
            tone: "warning",
            title: parsedError.title,
            description:
              "Hemos actualizado la información de tu inscripción con la tarifa vigente. Revísala antes de reintentar el pago.",
          });
          await reloadDetailOnPriceConflict();
          return;
        }
        setNotice({
          tone: response.status === 503 ? "warning" : "danger",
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

      const updatedOutcome: OutcomeClientData = {
        ...outcomeRef.current,
        registrationStatus: "PENDING_PAYMENT",
        paymentStatus: "CREATED",
        reservedUntilUtc: checkout.reservedUntilUtc,
        pricing: checkout.pricing,
        canRetryPayment: false,
      };
      outcomeRef.current = updatedOutcome;
      setOutcome(updatedOutcome);
      setDetailPricingOverride(false);

      if (onExternalNavigate) {
        onExternalNavigate(checkout.checkoutUrl);
      } else {
        window.location.assign(checkout.checkoutUrl);
      }
    } catch {
      if (mountedRef.current) {
        setNotice({
          tone: "warning",
          title: "Sin conexión con el servidor",
          description: REGISTRATION_NETWORK_ERROR_ES,
        });
      }
    } finally {
      retryInFlightRef.current = false;
      if (mountedRef.current) {
        setIsRetrying(false);
      }
    }
  }, [
    applyRateLimit,
    cleanOutcomePath,
    draftExpiredFatal,
    haltPolling,
    hasPriceChanged,
    onExternalNavigate,
    reloadDetailOnPriceConflict,
    router,
  ]);
  if (draftExpiredFatal) {
    return <OutcomeDraftExpiredView hasActiveOrganizerMembership={hasActiveOrganizerMembership} />;
  }

  const kind = deriveOutcomeKind(outcome, nowMs);
  const isDraftFailed =
    outcome.registrationStatus === "DRAFT" && outcome.paymentStatus === "FAILED";
  const allowRetry = canOfferPaymentRetry(outcome);
  const heading = getOutcomeHeading(kind, isDraftFailed);
  const countdown = formatRemainingCountdown(outcome.reservedUntilUtc, nowMs);
  const commDisplay = getCommunicationStatusDisplay(outcome.communicationStatus);
  const isRateLimited = rateLimitedUntilMs !== null && nowMs < rateLimitedUntilMs;
  const rateLimitRemainingSeconds = isRateLimited
    ? Math.max(1, Math.ceil((rateLimitedUntilMs - nowMs) / 1000))
    : 0;
  const isManualCooldown = manualCooldownUntilMs !== null && nowMs < manualCooldownUntilMs;
  const manualCooldownRemainingSeconds = isManualCooldown
    ? Math.max(1, Math.ceil((manualCooldownUntilMs - nowMs) / 1000))
    : 0;
  const summaryPricing = detailPricingOverride ? detail.pricing : outcome.pricing;

  return (
    <RegistrationWizardShell
      eventTitle={detail.eventTitle}
      eventSlug={detail.eventSlug}
      currentPath={cleanOutcomePath}
      heading={heading}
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
                hasPriceChanged ? (
                  <OakLink href={pagoHref} variant="return">
                    Revisar tarifa en el paso de pago
                  </OakLink>
                ) : undefined
              }
            />
          ) : null}

          {kind === "confirmed" ? (
            <section
              aria-labelledby="outcome-confirmed-heading"
              className="flex flex-col gap-5 rounded-[var(--oak-radius-lg)] border-2 border-[var(--oak-status-success-border-on-light)] bg-[var(--oak-surface-raised)] p-6 shadow-[var(--oak-elevation-sm)]"
            >
              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge tone="success" label="Inscripción confirmada" />
              </div>

              <InlineAlert
                tone="success"
                liveMode={liveConfirmed ? "polite" : "off"}
                title="¡Tu plaza está confirmada!"
                description={outcome.userStatusMessageEs}
              />

              <h2
                id="outcome-confirmed-heading"
                className="oak-font-display m-0 text-[24px] leading-[1.2] font-semibold text-[var(--oak-text-brand)]"
              >
                Código: {outcome.registrationCode}
              </h2>

              <dl className="m-0 flex flex-col gap-3 text-[14px]">
                <div className="flex flex-col gap-0.5 border-b border-[var(--oak-border-divider-decorative)] pb-2 sm:flex-row sm:justify-between">
                  <dt className="font-medium text-[var(--oak-text-secondary)]">
                    Código de referencia
                  </dt>
                  <dd className="m-0 font-semibold text-[var(--oak-text-primary)]">
                    {outcome.registrationCode}
                  </dd>
                </div>
                <div className="flex flex-col gap-0.5 border-b border-[var(--oak-border-divider-decorative)] pb-2 sm:flex-row sm:justify-between">
                  <dt className="font-medium text-[var(--oak-text-secondary)]">Modalidad</dt>
                  <dd className="m-0 font-semibold text-[var(--oak-text-primary)]">
                    {detail.modalityName}
                  </dd>
                </div>
                <div className="flex flex-col gap-0.5 border-b border-[var(--oak-border-divider-decorative)] pb-2 sm:flex-row sm:justify-between">
                  <dt className="font-medium text-[var(--oak-text-secondary)]">Fecha del reto</dt>
                  <dd className="m-0 text-[var(--oak-text-primary)]">
                    {formatMadridTimestamp(detail.eventStartsAtUtc)}
                  </dd>
                </div>
                <div className="flex flex-col gap-0.5 border-b border-[var(--oak-border-divider-decorative)] pb-2 sm:flex-row sm:justify-between">
                  <dt className="font-medium text-[var(--oak-text-secondary)]">Estado del pago</dt>
                  <dd className="m-0 font-semibold text-[var(--oak-text-primary)]">
                    {formatPaymentStatusLabel(outcome)}
                  </dd>
                </div>
                {detail.confirmedAtUtc ? (
                  <div className="flex flex-col gap-0.5 border-b border-[var(--oak-border-divider-decorative)] pb-2 sm:flex-row sm:justify-between">
                    <dt className="font-medium text-[var(--oak-text-secondary)]">Confirmada el</dt>
                    <dd className="m-0 text-[var(--oak-text-primary)]">
                      {formatMadridTimestamp(detail.confirmedAtUtc)}
                    </dd>
                  </div>
                ) : null}
                <div className="flex flex-col gap-0.5 border-b border-[var(--oak-border-divider-decorative)] pb-2 sm:flex-row sm:justify-between">
                  <dt className="font-medium text-[var(--oak-text-secondary)]">Importe total</dt>
                  <dd className="m-0 font-semibold text-[var(--oak-text-primary)]">
                    {formatPriceLabel(outcome.pricing.totalCents)}
                  </dd>
                </div>
                <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
                  <dt className="font-medium text-[var(--oak-text-secondary)]">
                    Correo de confirmación
                  </dt>
                  <dd className="m-0">
                    <StatusBadge tone={commDisplay.tone} label={commDisplay.badgeLabel} />
                  </dd>
                </div>
              </dl>

              <InlineAlert
                tone={commDisplay.tone === "disabled" ? "info" : commDisplay.tone}
                liveMode={liveCommUpdated ? "polite" : "off"}
                title={commDisplay.title}
                description={commDisplay.description}
              />

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <OakLink href={retoHref} variant="nav" className={PRIMARY_LINK_CLASSES}>
                  Ver ficha del reto
                </OakLink>
                <OakLink href="/explorar" variant="return">
                  Explorar otros retos
                </OakLink>
              </div>
            </section>
          ) : kind === "pending_active" ? (
            <section
              aria-labelledby="outcome-pending-heading"
              className="flex flex-col gap-5 rounded-[var(--oak-radius-lg)] border-2 border-[var(--oak-status-warning-border-on-light)] bg-[var(--oak-surface-raised)] p-6 shadow-[var(--oak-elevation-sm)]"
            >
              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge tone="warning" label="Pendiente de pago" />
              </div>

              <h2
                id="outcome-pending-heading"
                className="oak-font-display m-0 text-[24px] leading-[1.2] font-semibold text-[var(--oak-text-brand)]"
              >
                Código: {outcome.registrationCode}
              </h2>

              <InlineAlert
                tone="info"
                liveMode="off"
                title="Confirmación de pago pendiente en servidor"
                description={outcome.userStatusMessageEs}
              />

              <p className="m-0 text-[16px] leading-[1.5] text-[var(--oak-text-primary)]">
                Tiempo restante de reserva temporal:{" "}
                <strong className="oak-font-display">{countdown.label}</strong> (límite:{" "}
                {formatMadridTimestamp(outcome.reservedUntilUtc)}).
              </p>

              <p
                role="status"
                aria-live="polite"
                className="m-0 text-[14px] leading-[1.45] text-[var(--oak-text-secondary)]"
              >
                {getStoppedReasonMessage(stopReason, pollAttempts)}
              </p>

              <div className="flex flex-wrap items-center gap-3">
                <Button
                  variant="primary"
                  leadingIcon="action-retry"
                  loading={isChecking}
                  loadingLabel="Comprobando estado..."
                  disabled={isRateLimited || isManualCooldown}
                  disabledReason={
                    isRateLimited
                      ? `Espera ${String(rateLimitRemainingSeconds)} s antes de volver a consultar.`
                      : isManualCooldown
                        ? `Podrás comprobar de nuevo en ${String(manualCooldownRemainingSeconds)} s.`
                        : undefined
                  }
                  onClick={() => {
                    void handleManualCheck();
                  }}
                >
                  Comprobar estado ahora
                </Button>
                <OakLink href={pagoHref} variant="return">
                  Volver al paso de pago
                </OakLink>
                <OakLink href={retoHref} variant="return">
                  Ver ficha del reto
                </OakLink>
              </div>
            </section>
          ) : kind === "pending_expired" ? (
            <section
              aria-labelledby="outcome-expired-heading"
              className="flex flex-col gap-5 rounded-[var(--oak-radius-lg)] border-2 border-[var(--oak-status-warning-border-on-light)] bg-[var(--oak-surface-raised)] p-6 shadow-[var(--oak-elevation-sm)]"
            >
              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge tone="warning" label="Reserva temporal caducada" />
              </div>

              <h2
                id="outcome-expired-heading"
                className="oak-font-display m-0 text-[24px] leading-[1.2] font-semibold text-[var(--oak-text-brand)]"
              >
                Código: {outcome.registrationCode}
              </h2>

              <InlineAlert
                tone="warning"
                liveMode={liveExpired ? "polite" : "off"}
                title="El plazo de reserva temporal ha caducado"
                description="No iniciaremos ningún nuevo cobro automáticamente desde esta pantalla. Vuelve al paso de pago para revisar o cancelar este intento, o comprueba manualmente si ya llegó confirmación."
              />

              <p className="m-0 text-[14px] leading-[1.45] text-[var(--oak-text-secondary)]">
                {outcome.reservedUntilUtc
                  ? `Límite de reserva: ${formatMadridTimestamp(outcome.reservedUntilUtc)}.`
                  : "Sin reserva temporal activa."}
              </p>

              <div className="flex flex-wrap items-center gap-3">
                <OakLink href={pagoHref} variant="nav" className={PRIMARY_LINK_CLASSES}>
                  Volver al paso de pago
                </OakLink>
                <Button
                  variant="secondary"
                  leadingIcon="action-retry"
                  loading={isChecking}
                  loadingLabel="Comprobando estado..."
                  disabled={isRateLimited || isManualCooldown}
                  disabledReason={
                    isRateLimited
                      ? `Espera ${String(rateLimitRemainingSeconds)} s antes de volver a consultar.`
                      : isManualCooldown
                        ? `Podrás comprobar de nuevo en ${String(manualCooldownRemainingSeconds)} s.`
                        : undefined
                  }
                  onClick={() => {
                    void handleManualCheck();
                  }}
                >
                  Comprobar estado ahora
                </Button>
                <OakLink href={retoHref} variant="return">
                  Ver ficha del reto
                </OakLink>
              </div>
            </section>
          ) : kind === "draft_failed_retryable" && allowRetry ? (
            <section
              aria-labelledby="outcome-retry-heading"
              className="flex flex-col gap-5 rounded-[var(--oak-radius-lg)] border-2 border-[var(--oak-status-warning-border-on-light)] bg-[var(--oak-surface-raised)] p-6 shadow-[var(--oak-elevation-sm)]"
            >
              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge tone="danger" label="Pago no completado" />
              </div>

              <h2
                id="outcome-retry-heading"
                className="oak-font-display m-0 text-[24px] leading-[1.2] font-semibold text-[var(--oak-text-brand)]"
              >
                Código: {outcome.registrationCode}
              </h2>

              <InlineAlert
                tone="warning"
                liveMode="off"
                title="Tu borrador sigue guardado y no se ha completado el cobro"
                description={outcome.userStatusMessageEs}
              />

              <p className="m-0 text-[14px] leading-[1.45] text-[var(--oak-text-secondary)]">
                Al reintentar te redirigiremos de forma segura a Stripe Hosted Checkout (modo test).
                OAK nunca solicita ni almacena datos de tarjeta.
              </p>

              <div className="flex flex-wrap items-center gap-3">
                <Button
                  variant="primary"
                  leadingIcon="action-retry"
                  loading={isRetrying}
                  loadingLabel="Abriendo pasarela..."
                  disabled={isRateLimited || hasPriceChanged}
                  disabledReason={
                    isRateLimited
                      ? `Espera ${String(rateLimitRemainingSeconds)} s antes de reintentar.`
                      : hasPriceChanged
                        ? "Revisa y actualiza la tarifa vigente en el paso de pago antes de reintentar."
                        : undefined
                  }
                  onClick={() => {
                    void handleRetryPayment();
                  }}
                >
                  Reintentar pago
                </Button>
                <OakLink href={pagoHref} variant="return">
                  Volver al paso de pago
                </OakLink>
                <OakLink href={retoHref} variant="return">
                  Ver ficha del reto
                </OakLink>
              </div>
            </section>
          ) : kind === "draft_pending_or_unpaid" ? (
            <section
              aria-labelledby="outcome-draft-heading"
              className="flex flex-col gap-5 rounded-[var(--oak-radius-lg)] border-2 border-[var(--oak-border-control-default)] bg-[var(--oak-surface-raised)] p-6 shadow-[var(--oak-elevation-sm)]"
            >
              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge
                  tone="info"
                  label={isDraftFailed ? "Reintento no disponible" : "Pendiente de completar"}
                />
              </div>

              <h2
                id="outcome-draft-heading"
                className="oak-font-display m-0 text-[24px] leading-[1.2] font-semibold text-[var(--oak-text-brand)]"
              >
                Código: {outcome.registrationCode}
              </h2>

              <InlineAlert
                tone="info"
                liveMode="off"
                title={
                  isDraftFailed
                    ? "El reintento de pago no está disponible"
                    : "Inscripción pendiente en borrador"
                }
                description={outcome.userStatusMessageEs}
              />

              <div className="flex flex-wrap items-center gap-3">
                <OakLink href={pagoHref} variant="nav" className={PRIMARY_LINK_CLASSES}>
                  Volver al paso de pago
                </OakLink>
                <OakLink href={retoHref} variant="return">
                  Ver ficha del reto
                </OakLink>
              </div>
            </section>
          ) : (
            <section
              aria-labelledby="outcome-terminal-heading"
              className="flex flex-col gap-5 rounded-[var(--oak-radius-lg)] border-2 border-[var(--oak-border-control-default)] bg-[var(--oak-surface-raised)] p-6 shadow-[var(--oak-elevation-sm)]"
            >
              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge
                  tone="disabled"
                  label={kind === "refunded" ? "Inscripción reembolsada" : "Inscripción cancelada"}
                />
              </div>

              <h2
                id="outcome-terminal-heading"
                className="oak-font-display m-0 text-[24px] leading-[1.2] font-semibold text-[var(--oak-text-brand)]"
              >
                Código: {outcome.registrationCode}
              </h2>

              <InlineAlert
                tone="info"
                liveMode="off"
                title={
                  kind === "refunded" ? "Esta inscripción fue reembolsada" : "Inscripción cancelada"
                }
                description={outcome.userStatusMessageEs}
              />

              <dl className="m-0 flex flex-col gap-3 text-[14px]">
                <div className="flex flex-col gap-0.5 border-b border-[var(--oak-border-divider-decorative)] pb-2 sm:flex-row sm:justify-between">
                  <dt className="font-medium text-[var(--oak-text-secondary)]">Modalidad</dt>
                  <dd className="m-0 font-semibold text-[var(--oak-text-primary)]">
                    {detail.modalityName}
                  </dd>
                </div>
                <div className="flex flex-col gap-0.5 border-b border-[var(--oak-border-divider-decorative)] pb-2 sm:flex-row sm:justify-between">
                  <dt className="font-medium text-[var(--oak-text-secondary)]">Fecha del reto</dt>
                  <dd className="m-0 text-[var(--oak-text-primary)]">
                    {formatMadridTimestamp(detail.eventStartsAtUtc)}
                  </dd>
                </div>
                <div className="flex flex-col gap-0.5 sm:flex-row sm:justify-between">
                  <dt className="font-medium text-[var(--oak-text-secondary)]">Importe</dt>
                  <dd className="m-0 font-semibold text-[var(--oak-text-primary)]">
                    {formatPriceLabel(outcome.pricing.totalCents)}
                  </dd>
                </div>
              </dl>

              <div className="flex flex-wrap items-center gap-3">
                <OakLink href={modalidadHref} variant="nav" className={PRIMARY_LINK_CLASSES}>
                  Elegir modalidad y empezar de nuevo
                </OakLink>
                <OakLink href={retoHref} variant="return">
                  Ver ficha del reto
                </OakLink>
              </div>
            </section>
          )}
        </div>

        <aside className="flex flex-col gap-4 lg:sticky lg:top-24 lg:col-span-4">
          <PriceSummary
            modalityName={detail.modalityName}
            unitAmountCents={summaryPricing.unitAmountCents}
            managementFeeCents={summaryPricing.feeCents}
            totalCents={summaryPricing.totalCents}
          />
        </aside>
      </div>
    </RegistrationWizardShell>
  );
}
