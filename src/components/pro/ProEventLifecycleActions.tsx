"use client";

import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { useRouter } from "next/navigation";
import {
  Button,
  DialogSheet,
  FormErrorSummary,
  InlineAlert,
  OakLink,
  TextareaField,
  type FormErrorItem,
} from "@/components/ui";
import type { MissingChecklistItem } from "@/shared/contracts/http-errors";
import type { EventLifecycleTransitionResponse } from "@/shared/contracts/organizer-ops";
import {
  isBrowserOffline,
  mapServerFieldId,
  mapServerFieldLabelEs,
  parseEventLifecycleTransitionResponse,
  parseProApiError,
  readSafeJson,
  type ParsedProApiError,
} from "./pro-events-api";
import {
  buildProEventDetailHref,
  buildProSessionExpiredHref,
  isTerminalEventStatus,
  PRO_CANCEL_IRREVERSIBLE_WARNING_ES,
  PRO_CLOSED_LIFECYCLE_NOTICE_ES,
  PRO_NETWORK_ERROR_ES,
  PRO_TERMINAL_LIFECYCLE_NOTICE_ES,
  PRO_UNEXPECTED_ERROR_ES,
  PRO_VIEWER_LIFECYCLE_READONLY_NOTICE_ES,
  validateCancelReasonClient,
  type ProEventStatus,
  type ProNotice,
} from "./pro-events-format";

export type LifecycleActionKind = "publish" | "unpublish" | "close" | "cancel";

export interface ProEventLifecycleActionsProps {
  readonly eventId: string;
  readonly eventSlug: string;
  readonly eventStatus: ProEventStatus;
  readonly canManageLifecycle: boolean;
  readonly isReadyToPublish: boolean;
  readonly totalReservedCount: number;
  readonly onMissingChecklistItems?: (items: readonly MissingChecklistItem[]) => void;
  readonly onStatusTransitioned?: (transition: EventLifecycleTransitionResponse) => void;
}

function getTransitionSuccessNotice(action: LifecycleActionKind): ProNotice {
  switch (action) {
    case "publish":
      return {
        tone: "success",
        title: "Evento publicado",
        description:
          "El evento ya es visible en el catálogo público según su plazo y plazas configuradas.",
      };
    case "unpublish":
      return {
        tone: "success",
        title: "Evento devuelto a borrador",
        description: "El evento ya no es visible en el catálogo público.",
      };
    case "close":
      return {
        tone: "success",
        title: "Inscripciones cerradas correctamente",
        description:
          "No se admitirán nuevas inscripciones; la ficha pública sigue en modo consulta.",
      };
    case "cancel":
      return {
        tone: "success",
        title: "Evento cancelado",
        description:
          "La cancelación ha quedado registrada en auditoría. Recuerda gestionar aparte cualquier inscripción o reembolso existente.",
      };
  }
}

function resolveLifecycleErrorNotice(parsed: ParsedProApiError): ProNotice {
  if (parsed.status === 429) {
    return {
      tone: "warning",
      title: parsed.title,
      description: parsed.description,
    };
  }
  switch (parsed.code) {
    case "EVENT_PUBLISH_CHECKLIST_INCOMPLETE":
      return {
        tone: "danger",
        title: "Faltan requisitos para publicar",
        description: parsed.description,
      };
    case "EVENT_UNPUBLISH_HAS_ACTIVE_OR_CONFIRMED_REGISTRATIONS":
      return {
        tone: "danger",
        title: "No se puede devolver a borrador",
        description: parsed.description,
      };
    case "EVENT_TERMINAL_STATE_IMMUTABLE":
      return {
        tone: "danger",
        title: "Evento en estado terminal",
        description: parsed.description,
      };
    case "EVENT_INVALID_STATE_TRANSITION":
      return {
        tone: "danger",
        title: "Transición no permitida",
        description: parsed.description,
      };
    default:
      return {
        tone: "danger",
        title: parsed.title,
        description: parsed.description,
      };
  }
}

function getDialogMeta(action: LifecycleActionKind): {
  readonly title: string;
  readonly description: string;
  readonly confirmLabel: string;
  readonly loadingLabel: string;
  readonly cancelLabel: string;
} {
  switch (action) {
    case "publish":
      return {
        title: "Publicar evento en el catálogo",
        description: "El evento pasará a estado Publicada y será visible para deportistas en OAK.",
        confirmLabel: "Confirmar publicación de evento",
        loadingLabel: "Publicando evento...",
        cancelLabel: "Volver sin publicar",
      };
    case "unpublish":
      return {
        title: "Devolver evento a borrador",
        description:
          "El evento dejará de estar visible en el catálogo público. El servidor comprobará que no haya plazas reservadas ni inscripciones activas o confirmadas.",
        confirmLabel: "Confirmar devolución a borrador",
        loadingLabel: "Devolviendo a borrador...",
        cancelLabel: "Mantener publicada",
      };
    case "close":
      return {
        title: "Cerrar inscripciones del evento",
        description:
          "Las nuevas inscripciones quedarán bloqueadas y la ficha pública permanecerá accesible en modo consulta.",
        confirmLabel: "Confirmar cierre de inscripciones",
        loadingLabel: "Cerrando inscripciones...",
        cancelLabel: "Mantener inscripciones abiertas",
      };
    case "cancel":
      return {
        title: "Cancelar evento",
        description:
          "Esta acción registra un motivo obligatorio en auditoría y cierra definitivamente el evento.",
        confirmLabel: "Confirmar cancelación de evento",
        loadingLabel: "Cancelando evento...",
        cancelLabel: "Volver sin cancelar",
      };
  }
}

/**
 * RBAC-aware event lifecycle actions connected to P5-004 endpoints with DialogSheet confirmation,
 * double-submit lock, server-authority 422/409 handling and CONFLICTO-2 (zero role="alert").
 */
export function ProEventLifecycleActions({
  eventId,
  eventSlug,
  eventStatus,
  canManageLifecycle,
  isReadyToPublish,
  totalReservedCount,
  onMissingChecklistItems,
  onStatusTransitioned,
}: ProEventLifecycleActionsProps) {
  const router = useRouter();
  const [activeDialog, setActiveDialog] = useState<LifecycleActionKind | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [sectionAlert, setSectionAlert] = useState<ProNotice | null>(null);
  const [dialogAlert, setDialogAlert] = useState<ProNotice | null>(null);
  const [cancelReason, setCancelReason] = useState("");
  const [cancelIssues, setCancelIssues] = useState<readonly FormErrorItem[]>([]);
  const [cancelServerLiveMessage, setCancelServerLiveMessage] = useState<string | undefined>(
    undefined,
  );
  const [cancelFocusTick, setCancelFocusTick] = useState(0);

  const inFlightRef = useRef(false);
  const lastTriggerRef = useRef<HTMLButtonElement | null>(null);
  const shouldRestoreFocusRef = useRef(false);
  const cancelSummaryRef = useRef<HTMLDivElement>(null);
  const shouldFocusCancelSummaryRef = useRef(false);

  const isTerminal = isTerminalEventStatus(eventStatus);
  const showPublicLink = eventStatus !== "DRAFT" && eventSlug.trim().length > 0;
  const cancelReasonError = cancelIssues.find(
    (item) => item.fieldId === "pro-event-cancel-reason",
  )?.message;

  useEffect(() => {
    if (!shouldFocusCancelSummaryRef.current || cancelIssues.length === 0) {
      return;
    }
    shouldFocusCancelSummaryRef.current = false;
    cancelSummaryRef.current?.focus();
  }, [cancelIssues.length, cancelFocusTick]);

  useEffect(() => {
    if (activeDialog !== null || !shouldRestoreFocusRef.current) {
      return;
    }
    shouldRestoreFocusRef.current = false;
    const trigger = lastTriggerRef.current;
    lastTriggerRef.current = null;
    if (trigger && trigger.isConnected && !trigger.disabled) {
      trigger.focus();
    }
  }, [activeDialog]);

  const openDialog = (action: LifecycleActionKind, trigger: HTMLButtonElement) => {
    if (inFlightRef.current) {
      return;
    }
    lastTriggerRef.current = trigger;
    shouldRestoreFocusRef.current = false;
    setDialogAlert(null);
    setSectionAlert(null);
    setCancelIssues([]);
    setCancelServerLiveMessage(undefined);
    setActiveDialog(action);
  };

  const closeDialog = () => {
    if (inFlightRef.current) {
      return;
    }
    shouldRestoreFocusRef.current = true;
    setActiveDialog(null);
    setDialogAlert(null);
    setCancelIssues([]);
    setCancelServerLiveMessage(undefined);
  };

  const executeLifecycleRequest = async (action: LifecycleActionKind) => {
    if (inFlightRef.current) {
      return;
    }

    if (action === "cancel") {
      const reasonValidation = validateCancelReasonClient(cancelReason);
      if (reasonValidation) {
        setDialogAlert(null);
        setCancelServerLiveMessage(undefined);
        setCancelIssues([
          {
            fieldId: "pro-event-cancel-reason",
            label: "Motivo de cancelación",
            message: reasonValidation,
          },
        ]);
        shouldFocusCancelSummaryRef.current = true;
        setCancelFocusTick((prev) => prev + 1);
        return;
      }
    }

    if (isBrowserOffline()) {
      const offlineNotice: ProNotice = {
        tone: "warning",
        title: "Sin conexión con el servidor",
        description: PRO_NETWORK_ERROR_ES,
      };
      if (action === "cancel") {
        setDialogAlert(offlineNotice);
      } else {
        setActiveDialog(null);
        setSectionAlert(offlineNotice);
      }
      return;
    }

    inFlightRef.current = true;
    setIsSubmitting(true);
    setDialogAlert(null);
    setSectionAlert(null);
    setCancelIssues([]);
    setCancelServerLiveMessage(undefined);

    try {
      const endpoint = `/api/v1/pro/events/${encodeURIComponent(eventId)}/${action}`;
      const requestInit: RequestInit =
        action === "cancel"
          ? {
              method: "POST",
              credentials: "same-origin",
              headers: {
                "Content-Type": "application/json",
                Accept: "application/json",
              },
              body: JSON.stringify({ reason: cancelReason.trim() }),
            }
          : {
              method: "POST",
              credentials: "same-origin",
              headers: {
                Accept: "application/json",
              },
            };

      const response = await fetch(endpoint, requestInit);
      const payload = await readSafeJson(response);

      if (!response.ok) {
        const parsed = parseProApiError(
          response.status,
          payload,
          response.headers.get("Retry-After"),
          "No hemos podido completar la transición del evento",
        );

        if (parsed.requiresLogin) {
          router.push(buildProSessionExpiredHref(buildProEventDetailHref(eventId, "publicacion")));
          return;
        }

        if (
          action === "publish" &&
          parsed.code === "EVENT_PUBLISH_CHECKLIST_INCOMPLETE" &&
          parsed.missingChecklistItems.length > 0
        ) {
          onMissingChecklistItems?.(parsed.missingChecklistItems);
        }

        if (action === "cancel") {
          const mappedIssues: FormErrorItem[] = [];
          for (const err of parsed.fieldErrors) {
            const targetId = mapServerFieldId(err.field);
            if (targetId) {
              mappedIssues.push({
                fieldId: targetId,
                label: mapServerFieldLabelEs(err.field),
                message: err.message,
              });
            }
          }

          if (mappedIssues.length > 0) {
            setCancelIssues(mappedIssues);
            setCancelServerLiveMessage(
              `Revisa los campos señalados (${String(mappedIssues.length)}). ${parsed.description}`,
            );
            setDialogAlert(null);
          } else {
            setDialogAlert(resolveLifecycleErrorNotice(parsed));
          }
          return;
        }

        setActiveDialog(null);
        setSectionAlert(resolveLifecycleErrorNotice(parsed));
        return;
      }

      const transition = parseEventLifecycleTransitionResponse(payload);
      if (!transition) {
        const invalidResponseNotice: ProNotice = {
          tone: "danger",
          title: "Respuesta inesperada del servidor",
          description: PRO_UNEXPECTED_ERROR_ES,
        };
        if (action === "cancel") {
          setDialogAlert(invalidResponseNotice);
        } else {
          setActiveDialog(null);
          setSectionAlert(invalidResponseNotice);
        }
        return;
      }

      setActiveDialog(null);
      setDialogAlert(null);
      setCancelIssues([]);
      setCancelServerLiveMessage(undefined);
      setCancelReason("");
      onStatusTransitioned?.(transition);
      setSectionAlert(getTransitionSuccessNotice(action));
      router.refresh();
    } catch {
      const networkNotice: ProNotice = {
        tone: "danger",
        title: "Sin conexión con el servidor",
        description: PRO_NETWORK_ERROR_ES,
      };
      if (action === "cancel") {
        setDialogAlert(networkNotice);
      } else {
        setActiveDialog(null);
        setSectionAlert(networkNotice);
      }
    } finally {
      inFlightRef.current = false;
      setIsSubmitting(false);
    }
  };

  const handleCancelFormSubmit = (submitEvent: FormEvent<HTMLFormElement>) => {
    submitEvent.preventDefault();
    void executeLifecycleRequest("cancel");
  };

  const dialogMeta = activeDialog ? getDialogMeta(activeDialog) : null;

  return (
    <div className="flex flex-col gap-4 border-t border-[var(--oak-border-divider-decorative)] pt-5">
      <div className="flex flex-col gap-1">
        <h3 className="oak-font-display m-0 text-[20px] leading-[1.25] font-semibold text-[var(--oak-text-brand)]">
          Acciones de ciclo de vida
        </h3>
        <p className="m-0 max-w-3xl text-[14px] leading-[1.5] text-[var(--oak-text-primary)]">
          Cada cambio de estado queda registrado en el historial de auditoría y requiere
          confirmación explícita.
        </p>
      </div>

      {sectionAlert ? (
        <InlineAlert
          tone={sectionAlert.tone}
          title={sectionAlert.title}
          description={sectionAlert.description}
          liveMode="polite"
          onDismiss={() => setSectionAlert(null)}
        />
      ) : null}

      {!canManageLifecycle ? (
        <InlineAlert
          tone="info"
          title="Acciones de ciclo de vida en solo lectura"
          description={PRO_VIEWER_LIFECYCLE_READONLY_NOTICE_ES}
          liveMode="off"
        />
      ) : isTerminal ? (
        <InlineAlert
          tone={eventStatus === "CANCELLED" ? "danger" : "info"}
          title={
            eventStatus === "CANCELLED"
              ? "Evento cancelado (solo lectura)"
              : "Evento finalizado (solo lectura)"
          }
          description={PRO_TERMINAL_LIFECYCLE_NOTICE_ES}
          liveMode="off"
        />
      ) : eventStatus === "CLOSED" ? (
        <InlineAlert
          tone="info"
          title="Inscripciones cerradas"
          description={PRO_CLOSED_LIFECYCLE_NOTICE_ES}
          liveMode="off"
        />
      ) : null}

      <div className="flex flex-wrap items-start gap-3">
        {canManageLifecycle && eventStatus === "DRAFT" ? (
          <>
            <Button
              variant="primary"
              disabled={!isReadyToPublish}
              disabledReason={
                !isReadyToPublish
                  ? "Completa los requisitos pendientes de la lista antes de publicar."
                  : undefined
              }
              aria-busy={isSubmitting && activeDialog === "publish" ? true : undefined}
              onClick={(event) => openDialog("publish", event.currentTarget)}
            >
              Publicar evento
            </Button>
            <Button
              variant="secondary"
              aria-busy={isSubmitting && activeDialog === "cancel" ? true : undefined}
              onClick={(event) => openDialog("cancel", event.currentTarget)}
            >
              Cancelar evento
            </Button>
          </>
        ) : null}

        {canManageLifecycle && eventStatus === "PUBLISHED" ? (
          <>
            <Button
              variant="primary"
              aria-busy={isSubmitting && activeDialog === "close" ? true : undefined}
              onClick={(event) => openDialog("close", event.currentTarget)}
            >
              Cerrar inscripciones
            </Button>
            <Button
              variant="secondary"
              aria-busy={isSubmitting && activeDialog === "unpublish" ? true : undefined}
              onClick={(event) => openDialog("unpublish", event.currentTarget)}
            >
              Devolver a borrador
            </Button>
            <Button
              variant="secondary"
              aria-busy={isSubmitting && activeDialog === "cancel" ? true : undefined}
              onClick={(event) => openDialog("cancel", event.currentTarget)}
            >
              Cancelar evento
            </Button>
          </>
        ) : null}

        {canManageLifecycle && eventStatus === "CLOSED" ? (
          <Button
            variant="secondary"
            aria-busy={isSubmitting && activeDialog === "cancel" ? true : undefined}
            onClick={(event) => openDialog("cancel", event.currentTarget)}
          >
            Cancelar evento
          </Button>
        ) : null}

        {showPublicLink ? (
          <OakLink
            href={`/retos/${eventSlug}`}
            variant="return"
            surface="light"
            icon="action-chevron-right"
          >
            Ver ficha pública
          </OakLink>
        ) : null}
      </div>

      {activeDialog && dialogMeta ? (
        <DialogSheet
          open={true}
          onOpenChange={(nextOpen) => {
            if (!nextOpen) {
              closeDialog();
            }
          }}
          title={dialogMeta.title}
          description={dialogMeta.description}
          closeLabel="Cerrar confirmación"
          footer={
            activeDialog === "cancel" ? undefined : (
              <div className="flex flex-wrap items-center justify-end gap-2">
                <Button variant="secondary" disabled={isSubmitting} onClick={closeDialog}>
                  {dialogMeta.cancelLabel}
                </Button>
                <Button
                  variant="primary"
                  loading={isSubmitting}
                  loadingLabel={dialogMeta.loadingLabel}
                  onClick={() => {
                    void executeLifecycleRequest(activeDialog);
                  }}
                >
                  {dialogMeta.confirmLabel}
                </Button>
              </div>
            )
          }
        >
          {activeDialog === "publish" ? (
            <p className="m-0 text-[14px] leading-[1.55] text-[var(--oak-text-primary)]">
              El servidor volverá a validar la lista de publicación completa (fechas vigentes en
              Europe/Madrid, reglamento, cancelación, contacto público, modalidades y tarifas EUR).
            </p>
          ) : null}

          {activeDialog === "unpublish" ? (
            <div className="flex flex-col gap-3">
              {totalReservedCount > 0 ? (
                <InlineAlert
                  tone="warning"
                  title="Plazas reservadas detectadas"
                  description={`Constan ${String(totalReservedCount)} plazas reservadas en las modalidades. Puedes intentarlo si corresponde, pero el servidor rechazará la devolución a borrador si existen reservas o inscripciones activas o confirmadas.`}
                  liveMode="off"
                />
              ) : null}
              <p className="m-0 text-[14px] leading-[1.55] text-[var(--oak-text-primary)]">
                Al devolver el evento a borrador dejará de aparecer en el catálogo público hasta que
                vuelvas a publicarlo.
              </p>
            </div>
          ) : null}

          {activeDialog === "close" ? (
            <p className="m-0 text-[14px] leading-[1.55] text-[var(--oak-text-primary)]">
              Los deportistas ya inscritos conservan su inscripción. No se admitirán nuevas
              inscripciones una vez confirmado el cierre.
            </p>
          ) : null}

          {activeDialog === "cancel" ? (
            <form
              noValidate
              onSubmit={handleCancelFormSubmit}
              aria-busy={isSubmitting || undefined}
              className="flex flex-col gap-4"
            >
              <InlineAlert
                tone="warning"
                title="Acción irreversible sin reembolsos automáticos"
                description={PRO_CANCEL_IRREVERSIBLE_WARNING_ES}
                liveMode="off"
              />

              {dialogAlert ? (
                <InlineAlert
                  tone={dialogAlert.tone}
                  title={dialogAlert.title}
                  description={dialogAlert.description}
                  liveMode="polite"
                />
              ) : null}

              <FormErrorSummary
                ref={cancelSummaryRef}
                errors={cancelIssues}
                liveStatusMessage={cancelServerLiveMessage}
              />

              <TextareaField
                id="pro-event-cancel-reason"
                name="reason"
                label="Motivo de cancelación"
                required
                minLength={5}
                maxLength={500}
                disabled={isSubmitting}
                value={cancelReason}
                error={cancelReasonError}
                hint={`Entre 5 y 500 caracteres en una sola línea, sin < ni >. Caracteres válidos: ${String(cancelReason.trim().length)}/500.`}
                onChange={(event) => {
                  setCancelReason(event.target.value);
                  if (cancelIssues.length > 0) {
                    setCancelIssues([]);
                    setCancelServerLiveMessage(undefined);
                  }
                }}
              />

              <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[var(--oak-border-divider-decorative)] pt-3">
                <Button variant="secondary" disabled={isSubmitting} onClick={closeDialog}>
                  {dialogMeta.cancelLabel}
                </Button>
                <Button
                  type="submit"
                  variant="primary"
                  loading={isSubmitting}
                  loadingLabel={dialogMeta.loadingLabel}
                >
                  {dialogMeta.confirmLabel}
                </Button>
              </div>
            </form>
          ) : null}
        </DialogSheet>
      ) : null}
    </div>
  );
}
