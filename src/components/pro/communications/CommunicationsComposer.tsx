"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent } from "react";
import { useRouter } from "next/navigation";
import {
  Button,
  CheckboxField,
  FormErrorSummary,
  InlineAlert,
  StatusBadge,
  TextareaField,
  TextField,
  type FormErrorItem,
} from "@/components/ui";
import {
  isCommunicationsBrowserOffline,
  mapCommunicationsFieldId,
  mapCommunicationsFieldLabel,
  parseBriefingBatchStatusResponse,
  parseBriefingPreviewResponse,
  parseCommunicationsApiError,
  readCommunicationsSafeJson,
} from "./communications-api";
import {
  buildBatchSentOutcomeNotice,
  buildBriefingDraftSnapshotKey,
  buildCommunicationsLoginHref,
  buildCommunicationsPath,
  COMMUNICATIONS_BODY_MAX,
  COMMUNICATIONS_BODY_MIN,
  COMMUNICATIONS_EMAIL_UNAVAILABLE_NOTICE_ES,
  COMMUNICATIONS_EMPTY_SELECTION_NOTICE_ES,
  COMMUNICATIONS_NETWORK_ERROR_ES,
  COMMUNICATIONS_PREVIEW_TTL_MINUTES,
  COMMUNICATIONS_RATE_LIMIT_NOTE_ES,
  COMMUNICATIONS_SANDBOX_NOTICE_ES,
  COMMUNICATIONS_SUBJECT_MAX,
  COMMUNICATIONS_SUBJECT_MIN,
  COMMUNICATIONS_UNEXPECTED_ERROR_ES,
  formatBriefingRemainingTime,
  formatModalityDistanceLabel,
  generateBriefingUuidPair,
  validateBriefingDraftClient,
  type BriefingBatchClient,
  type BriefingIdempotencyPair,
  type BriefingModalityOptionClient,
  type BriefingParticipantOptionClient,
  type BriefingPreviewClient,
  type CommunicationsNotice,
} from "./communications-format";
import { CommunicationsPreviewDialog } from "./CommunicationsPreviewDialog";

interface ActivePreviewState {
  readonly preview: BriefingPreviewClient;
  readonly snapshotKey: string;
  readonly pair: BriefingIdempotencyPair;
  readonly modalityIds: readonly string[];
  readonly registrationIds: readonly string[];
}

export interface CommunicationsComposerProps {
  readonly eventId: string;
  readonly modalities: readonly BriefingModalityOptionClient[];
  readonly participants: readonly BriefingParticipantOptionClient[];
  readonly hasMoreParticipants: boolean;
  readonly anonymizedExcludedCount: number;
  readonly emailServiceConfigured: boolean;
  readonly onBatchCreated: (batch: BriefingBatchClient) => void;
}

/**
 * Two-phase plain-text briefing composer (POST /preview -> mandatory DialogSheet -> explicit POST /send
 * with stable UUID batchId + Idempotency-Key per previewed draft). Zero browser persistence, zero raw HTML,
 * zero role="alert" (CONFLICTO-2).
 */
export function CommunicationsComposer({
  eventId,
  modalities,
  participants,
  hasMoreParticipants,
  anonymizedExcludedCount,
  emailServiceConfigured,
  onBatchCreated,
}: CommunicationsComposerProps) {
  const router = useRouter();
  const [subject, setSubject] = useState("");
  const [bodyText, setBodyText] = useState("");
  const [selectedModalityIds, setSelectedModalityIds] = useState<readonly string[]>([]);
  const [selectedRegistrationIds, setSelectedRegistrationIds] = useState<readonly string[]>([]);
  const [formIssues, setFormIssues] = useState<readonly FormErrorItem[]>([]);
  const [formLiveMessage, setFormLiveMessage] = useState<string | undefined>(undefined);
  const [composerNotice, setComposerNotice] = useState<CommunicationsNotice | null>(null);
  const [dialogAlert, setDialogAlert] = useState<CommunicationsNotice | null>(null);
  const [previewState, setPreviewState] = useState<ActivePreviewState | null>(null);
  const [previewNeedsRefresh, setPreviewNeedsRefresh] = useState(false);
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [confirmSend, setConfirmSend] = useState(false);
  const [isPreviewing, setIsPreviewing] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [focusSummaryTick, setFocusSummaryTick] = useState(0);

  const inFlightRef = useRef(false);
  const formRef = useRef<HTMLFormElement | null>(null);
  const errorSummaryRef = useRef<HTMLDivElement>(null);
  const shouldFocusSummaryRef = useRef(false);
  const shouldRestoreFocusRef = useRef(false);

  const currentSnapshotKey = useMemo(
    () =>
      buildBriefingDraftSnapshotKey({
        subject,
        bodyText,
        modalityIds: selectedModalityIds,
        registrationIds: selectedRegistrationIds,
      }),
    [subject, bodyText, selectedModalityIds, selectedRegistrationIds],
  );

  const visibleParticipants = useMemo(() => {
    if (selectedModalityIds.length === 0) {
      return participants;
    }
    const allowed = new Set(selectedModalityIds);
    return participants.filter((p) => allowed.has(p.eventModalityId));
  }, [participants, selectedModalityIds]);

  const subjectError = formIssues.find((issue) => issue.fieldId === "briefing-subject")?.message;
  const bodyError = formIssues.find((issue) => issue.fieldId === "briefing-body")?.message;
  const hasSelection = selectedModalityIds.length > 0 || selectedRegistrationIds.length > 0;
  const activePreview =
    previewState && previewState.snapshotKey === currentSnapshotKey ? previewState : null;
  const remaining = activePreview
    ? formatBriefingRemainingTime(activePreview.preview.expiresAtUtc, nowMs)
    : null;
  const isPreviewExpired = remaining?.expired ?? true;

  useEffect(() => {
    if (!shouldFocusSummaryRef.current || formIssues.length === 0) {
      return;
    }
    shouldFocusSummaryRef.current = false;
    errorSummaryRef.current?.focus();
  }, [formIssues.length, focusSummaryTick]);

  useEffect(() => {
    if (isDialogOpen || !shouldRestoreFocusRef.current) {
      return;
    }
    shouldRestoreFocusRef.current = false;
    const trigger = formRef.current?.querySelector<HTMLButtonElement>('button[type="submit"]');
    if (trigger && trigger.isConnected && !trigger.disabled) {
      trigger.focus();
    }
  }, [isDialogOpen]);

  useEffect(() => {
    if (!isDialogOpen || !activePreview) {
      return;
    }
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => {
      window.clearInterval(timer);
    };
  }, [isDialogOpen, activePreview]);

  const invalidatePreviewIfNeeded = (nextSnapshotKey: string) => {
    if (previewState && previewState.snapshotKey !== nextSnapshotKey) {
      setPreviewState(null);
      setPreviewNeedsRefresh(false);
      setConfirmSend(false);
      setDialogAlert(null);
      setIsDialogOpen(false);
      setComposerNotice({
        tone: "info",
        title: "Vista previa invalidada",
        description:
          "Has modificado el contenido o la selección de destinatarios. Genera una nueva vista previa antes de enviar.",
      });
    }
  };

  const handleSubjectChange = (nextValue: string) => {
    setSubject(nextValue);
    setFormIssues((prev) => prev.filter((item) => item.fieldId !== "briefing-subject"));
    setFormLiveMessage(undefined);
    invalidatePreviewIfNeeded(
      buildBriefingDraftSnapshotKey({
        subject: nextValue,
        bodyText,
        modalityIds: selectedModalityIds,
        registrationIds: selectedRegistrationIds,
      }),
    );
  };

  const handleBodyChange = (nextValue: string) => {
    setBodyText(nextValue);
    setFormIssues((prev) => prev.filter((item) => item.fieldId !== "briefing-body"));
    setFormLiveMessage(undefined);
    invalidatePreviewIfNeeded(
      buildBriefingDraftSnapshotKey({
        subject,
        bodyText: nextValue,
        modalityIds: selectedModalityIds,
        registrationIds: selectedRegistrationIds,
      }),
    );
  };

  const handleToggleModality = (modalityId: string) => {
    const normalized = modalityId.toLowerCase();
    const nextModalities = selectedModalityIds.includes(normalized)
      ? selectedModalityIds.filter((id) => id !== normalized)
      : [...selectedModalityIds, normalized];

    const allowedMods = nextModalities.length > 0 ? new Set(nextModalities) : null;
    const nextRegistrations = allowedMods
      ? selectedRegistrationIds.filter((regId) => {
          const matched = participants.find((p) => p.registrationId === regId);
          return matched ? allowedMods.has(matched.eventModalityId) : false;
        })
      : selectedRegistrationIds;

    setSelectedModalityIds(nextModalities);
    setSelectedRegistrationIds(nextRegistrations);
    invalidatePreviewIfNeeded(
      buildBriefingDraftSnapshotKey({
        subject,
        bodyText,
        modalityIds: nextModalities,
        registrationIds: nextRegistrations,
      }),
    );
  };

  const handleToggleRegistration = (registrationId: string) => {
    const normalized = registrationId.toLowerCase();
    const nextRegistrations = selectedRegistrationIds.includes(normalized)
      ? selectedRegistrationIds.filter((id) => id !== normalized)
      : [...selectedRegistrationIds, normalized];

    setSelectedRegistrationIds(nextRegistrations);
    invalidatePreviewIfNeeded(
      buildBriefingDraftSnapshotKey({
        subject,
        bodyText,
        modalityIds: selectedModalityIds,
        registrationIds: nextRegistrations,
      }),
    );
  };

  const handleClearSelection = () => {
    setSelectedModalityIds([]);
    setSelectedRegistrationIds([]);
    invalidatePreviewIfNeeded(
      buildBriefingDraftSnapshotKey({
        subject,
        bodyText,
        modalityIds: [],
        registrationIds: [],
      }),
    );
  };

  const closeDialog = () => {
    if (inFlightRef.current) {
      return;
    }
    shouldRestoreFocusRef.current = true;
    setIsDialogOpen(false);
    setDialogAlert(null);
  };

  const requestPreview = async () => {
    if (inFlightRef.current) {
      return;
    }

    const validation = validateBriefingDraftClient({ subject, bodyText });
    if (!validation.valid) {
      setComposerNotice(null);
      setDialogAlert(null);
      setFormIssues(
        validation.fieldErrors.map((err) => ({
          fieldId: err.fieldId,
          label: err.label,
          message: err.message,
        })),
      );
      setFormLiveMessage(
        `Revisa ${String(validation.fieldErrors.length)} ${validation.fieldErrors.length === 1 ? "campo" : "campos"} antes de previsualizar el briefing.`,
      );
      shouldFocusSummaryRef.current = true;
      setFocusSummaryTick((prev) => prev + 1);
      return;
    }

    if (isCommunicationsBrowserOffline()) {
      setComposerNotice({
        tone: "warning",
        title: "Sin conexión para generar la vista previa",
        description: COMMUNICATIONS_NETWORK_ERROR_ES,
      });
      return;
    }

    const requestSnapshotKey = currentSnapshotKey;
    const requestModalityIds = [...selectedModalityIds];
    const requestRegistrationIds = [...selectedRegistrationIds];
    const payloadBody: {
      subject: string;
      bodyText: string;
      modalityIds?: string[];
      registrationIds?: string[];
    } = {
      subject: validation.normalizedSubject,
      bodyText: validation.normalizedBodyText,
    };
    if (requestModalityIds.length > 0) {
      payloadBody.modalityIds = requestModalityIds;
    }
    if (requestRegistrationIds.length > 0) {
      payloadBody.registrationIds = requestRegistrationIds;
    }

    inFlightRef.current = true;
    setIsPreviewing(true);
    setFormIssues([]);
    setFormLiveMessage(undefined);
    setComposerNotice(null);
    setDialogAlert(null);

    try {
      const response = await fetch(
        `/api/v1/pro/events/${encodeURIComponent(eventId)}/communications/preview`,
        {
          method: "POST",
          credentials: "same-origin",
          headers: {
            "Content-Type": "application/json",
            Accept: "application/json",
          },
          body: JSON.stringify(payloadBody),
        },
      );
      const payload = await readCommunicationsSafeJson(response);

      if (!response.ok) {
        const parsed = parseCommunicationsApiError(
          response.status,
          payload,
          response.headers.get("Retry-After"),
          "No hemos podido generar la vista previa del briefing",
        );
        if (parsed.requiresLogin) {
          router.push(buildCommunicationsLoginHref(buildCommunicationsPath(eventId), true));
          return;
        }
        const mappedIssues: FormErrorItem[] = [];
        for (const err of parsed.fieldErrors) {
          const targetId = mapCommunicationsFieldId(err.field);
          if (targetId) {
            mappedIssues.push({
              fieldId: targetId,
              label: mapCommunicationsFieldLabel(err.field),
              message: err.message,
            });
          }
        }
        if (mappedIssues.length > 0) {
          setFormIssues(mappedIssues);
          setFormLiveMessage(
            `${parsed.title}. Revisa los campos señalados (${String(mappedIssues.length)}).`,
          );
          shouldFocusSummaryRef.current = true;
          setFocusSummaryTick((prev) => prev + 1);
        }
        setComposerNotice({
          tone: parsed.status === 429 || parsed.status === 503 ? "warning" : "danger",
          title: parsed.title,
          description: parsed.description,
        });
        setPreviewState(null);
        setIsDialogOpen(false);
        return;
      }

      const preview = parseBriefingPreviewResponse(payload);
      if (!preview) {
        setComposerNotice({
          tone: "danger",
          title: "Respuesta inesperada en la vista previa",
          description: COMMUNICATIONS_UNEXPECTED_ERROR_ES,
        });
        return;
      }

      setPreviewState({
        preview,
        snapshotKey: requestSnapshotKey,
        pair: generateBriefingUuidPair(),
        modalityIds: requestModalityIds,
        registrationIds: requestRegistrationIds,
      });
      setPreviewNeedsRefresh(false);
      setConfirmSend(false);
      setNowMs(Date.now());
      setIsDialogOpen(true);
    } catch {
      setComposerNotice({
        tone: "danger",
        title: "Sin conexión con el servidor",
        description: COMMUNICATIONS_NETWORK_ERROR_ES,
      });
    } finally {
      inFlightRef.current = false;
      setIsPreviewing(false);
    }
  };

  const handlePreviewSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void requestPreview();
  };

  const handleConfirmSend = async () => {
    if (!activePreview || previewNeedsRefresh || !confirmSend || inFlightRef.current) {
      return;
    }

    const currentNow = Date.now();
    setNowMs(currentNow);
    const expiresCheck = formatBriefingRemainingTime(
      activePreview.preview.expiresAtUtc,
      currentNow,
    );
    if (expiresCheck.expired) {
      setConfirmSend(false);
      setDialogAlert({
        tone: "warning",
        title: "Vista previa caducada",
        description: `Han transcurrido más de ${String(COMMUNICATIONS_PREVIEW_TTL_MINUTES)} minutos desde la vista previa. Genera una nueva antes de enviar.`,
      });
      return;
    }

    if (isCommunicationsBrowserOffline()) {
      setDialogAlert({
        tone: "warning",
        title: "Sin conexión para confirmar el envío",
        description: `${COMMUNICATIONS_NETWORK_ERROR_ES} Si reintentas esta misma vista previa se reutilizará la clave de idempotencia actual.`,
      });
      return;
    }

    const sendBody: {
      batchId: string;
      previewDigest: string;
      confirmSend: true;
      subject: string;
      bodyText: string;
      modalityIds?: string[];
      registrationIds?: string[];
    } = {
      batchId: activePreview.pair.batchId,
      previewDigest: activePreview.preview.previewDigest,
      confirmSend: true,
      subject: activePreview.preview.sanitizedSubject,
      bodyText: activePreview.preview.sanitizedBodyText,
    };
    if (activePreview.modalityIds.length > 0) {
      sendBody.modalityIds = [...activePreview.modalityIds];
    }
    if (activePreview.registrationIds.length > 0) {
      sendBody.registrationIds = [...activePreview.registrationIds];
    }

    inFlightRef.current = true;
    setIsSending(true);
    setDialogAlert(null);

    try {
      const response = await fetch(
        `/api/v1/pro/events/${encodeURIComponent(eventId)}/communications/send`,
        {
          method: "POST",
          credentials: "same-origin",
          headers: {
            "Content-Type": "application/json",
            Accept: "application/json",
            "Idempotency-Key": activePreview.pair.idempotencyKey,
          },
          body: JSON.stringify(sendBody),
        },
      );
      const payload = await readCommunicationsSafeJson(response);

      if (!response.ok) {
        const parsed = parseCommunicationsApiError(
          response.status,
          payload,
          response.headers.get("Retry-After"),
          "No hemos podido confirmar el envío del briefing",
        );
        if (parsed.requiresLogin) {
          router.push(buildCommunicationsLoginHref(buildCommunicationsPath(eventId), true));
          return;
        }
        if (parsed.requiresNewPreview) {
          setPreviewNeedsRefresh(true);
          setConfirmSend(false);
        }
        const mappedIssues: FormErrorItem[] = [];
        for (const err of parsed.fieldErrors) {
          const targetId = mapCommunicationsFieldId(err.field);
          if (targetId) {
            mappedIssues.push({
              fieldId: targetId,
              label: mapCommunicationsFieldLabel(err.field),
              message: err.message,
            });
          }
        }
        if (mappedIssues.length > 0) {
          setFormIssues(mappedIssues);
        }
        setDialogAlert({
          tone: parsed.status === 429 || parsed.status === 503 ? "warning" : "danger",
          title: parsed.title,
          description: parsed.description,
        });
        return;
      }

      const batch = parseBriefingBatchStatusResponse(payload);
      if (!batch) {
        setDialogAlert({
          tone: "danger",
          title: "Respuesta inesperada tras el envío",
          description: COMMUNICATIONS_UNEXPECTED_ERROR_ES,
        });
        return;
      }

      shouldRestoreFocusRef.current = true;
      setIsDialogOpen(false);
      setDialogAlert(null);
      setConfirmSend(false);
      setPreviewState(null);
      setPreviewNeedsRefresh(false);
      setSubject("");
      setBodyText("");
      setSelectedModalityIds([]);
      setSelectedRegistrationIds([]);
      setFormIssues([]);
      setFormLiveMessage(undefined);
      onBatchCreated(batch);
      setComposerNotice(buildBatchSentOutcomeNotice(batch));
      router.refresh();
    } catch {
      // Preserve previewState and its exact UUID pair for safe idempotent retry on uncertain network outcome.
      setDialogAlert({
        tone: "danger",
        title: "Resultado de red incierto",
        description: `${COMMUNICATIONS_NETWORK_ERROR_ES} Puedes volver a confirmar esta misma vista previa sin riesgo de duplicados (se reutilizará el mismo par de idempotencia).`,
      });
    } finally {
      inFlightRef.current = false;
      setIsSending(false);
    }
  };

  return (
    <section
      aria-labelledby="comm-composer-heading"
      className="flex flex-col gap-5 rounded-[var(--oak-radius-lg)] border-2 border-[var(--oak-border-control-default)] bg-[var(--oak-surface-raised)] p-5 shadow-[var(--oak-elevation-sm)] sm:p-6"
    >
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2
            id="comm-composer-heading"
            className="oak-font-display m-0 text-[24px] leading-[1.2] font-semibold text-[var(--oak-text-brand)]"
          >
            Redactar briefing operativo
          </h2>
          <StatusBadge tone="info" label="Flujo en 2 pasos (vista previa obligatoria)" />
        </div>
        <p className="m-0 max-w-3xl text-[14px] leading-[1.5] text-[var(--oak-text-primary)]">
          Comunica avisos de servicio a los participantes confirmados y no anonimizados. Primero
          generarás una vista previa verificada por el servidor (vigente{" "}
          {String(COMMUNICATIONS_PREVIEW_TTL_MINUTES)} minutos) y después confirmarás el envío de
          forma explícita.
        </p>
      </div>

      <InlineAlert
        tone="info"
        title="Envío en texto plano y modo sandbox"
        description={`${COMMUNICATIONS_SANDBOX_NOTICE_ES} ${COMMUNICATIONS_RATE_LIMIT_NOTE_ES}`}
        liveMode="off"
      />

      {!emailServiceConfigured ? (
        <InlineAlert
          tone="warning"
          title="Claves Resend sandbox pendientes en este entorno"
          description={COMMUNICATIONS_EMAIL_UNAVAILABLE_NOTICE_ES}
          liveMode="off"
        />
      ) : null}

      {composerNotice ? (
        <InlineAlert
          tone={composerNotice.tone}
          title={composerNotice.title}
          description={composerNotice.description}
          liveMode="polite"
          onDismiss={() => setComposerNotice(null)}
        />
      ) : null}

      <form
        ref={formRef}
        noValidate
        onSubmit={handlePreviewSubmit}
        aria-busy={isPreviewing || undefined}
        className="flex flex-col gap-5"
      >
        <FormErrorSummary
          ref={errorSummaryRef}
          errors={formIssues}
          liveStatusMessage={formLiveMessage}
        />

        <fieldset className="m-0 flex flex-col gap-4 rounded-[var(--oak-radius-md)] border border-[var(--oak-border-control-default)] bg-[var(--oak-surface-canvas)] p-4">
          <legend className="px-1 text-[16px] leading-[1.35] font-semibold text-[var(--oak-text-brand)]">
            Destinatarios del briefing (opcional)
          </legend>

          <p
            aria-live="polite"
            className="m-0 rounded-[var(--oak-radius-sm)] border border-[var(--oak-border-control-strong)] bg-[var(--oak-surface-raised)] px-3 py-2 text-[14px] leading-[1.45] font-medium text-[var(--oak-text-primary)]"
          >
            {hasSelection
              ? `Selección activa: ${String(selectedModalityIds.length)} ${selectedModalityIds.length === 1 ? "modalidad" : "modalidades"} y ${String(selectedRegistrationIds.length)} ${selectedRegistrationIds.length === 1 ? "inscripción individual" : "inscripciones individuales"}. El servidor devolverá el recuento exacto deduplicado en la vista previa.`
              : COMMUNICATIONS_EMPTY_SELECTION_NOTICE_ES}
          </p>

          {modalities.length > 0 ? (
            <div className="flex flex-col gap-2">
              <p className="m-0 text-[14px] font-semibold text-[var(--oak-text-primary)]">
                Filtrar por modalidades
              </p>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {modalities.map((mod) => {
                  const modId = mod.id.toLowerCase();
                  return (
                    <CheckboxField
                      key={modId}
                      id={`briefing-mod-${modId}`}
                      checked={selectedModalityIds.includes(modId)}
                      disabled={isPreviewing || isSending}
                      label={`${mod.name} (${formatModalityDistanceLabel(mod.distanceMeters)})`}
                      onChange={() => handleToggleModality(modId)}
                    />
                  );
                })}
              </div>
            </div>
          ) : null}

          <div className="flex flex-col gap-2">
            <p className="m-0 text-[14px] font-semibold text-[var(--oak-text-primary)]">
              Selección individual de inscripciones confirmadas
            </p>
            <p className="m-0 text-[14px] leading-[1.45] text-[var(--oak-text-primary)]">
              Solo se muestran nombre y código de inscripción (sin correo, teléfono ni importes).
              {hasMoreParticipants
                ? " Se muestran las primeras 50 inscripciones confirmadas; usa el filtro por modalidad para acotar eventos mayores."
                : ""}
              {anonymizedExcludedCount > 0
                ? ` Se han excluido ${String(anonymizedExcludedCount)} ${anonymizedExcludedCount === 1 ? "participante anonimizado" : "participantes anonimizados"} no elegibles.`
                : ""}
            </p>

            {visibleParticipants.length === 0 ? (
              <p className="m-0 rounded-[var(--oak-radius-sm)] border border-[var(--oak-border-divider-decorative)] bg-[var(--oak-surface-raised)] px-3 py-2 text-[14px] text-[var(--oak-text-primary)]">
                No hay inscripciones confirmadas visibles para los filtros actuales.
              </p>
            ) : (
              <div className="grid max-h-72 grid-cols-1 gap-2 overflow-y-auto pr-1 sm:grid-cols-2">
                {visibleParticipants.map((participant) => (
                  <CheckboxField
                    key={participant.registrationId}
                    id={`briefing-reg-${participant.registrationId}`}
                    checked={selectedRegistrationIds.includes(participant.registrationId)}
                    disabled={isPreviewing || isSending}
                    label={`${participant.displayName} · ${participant.registrationCode}`}
                    hint={participant.modalityName}
                    onChange={() => handleToggleRegistration(participant.registrationId)}
                  />
                ))}
              </div>
            )}
          </div>

          {hasSelection ? (
            <div>
              <Button
                variant="secondary"
                disabled={isPreviewing || isSending}
                onClick={handleClearSelection}
              >
                Limpiar selección (enviar a todos)
              </Button>
            </div>
          ) : null}
        </fieldset>

        <TextField
          id="briefing-subject"
          name="subject"
          label="Asunto del briefing"
          required
          maxLength={COMMUNICATIONS_SUBJECT_MAX}
          disabled={isPreviewing || isSending}
          value={subject}
          error={subjectError}
          hint={`Una sola línea en texto plano (${String(COMMUNICATIONS_SUBJECT_MIN)}–${String(COMMUNICATIONS_SUBJECT_MAX)} caracteres). Sin datos sensibles ni credenciales. Actual: ${String(subject.replace(/\s+/g, " ").trim().length)}/${String(COMMUNICATIONS_SUBJECT_MAX)}.`}
          onChange={(event) => handleSubjectChange(event.target.value)}
        />

        <TextareaField
          id="briefing-body"
          name="bodyText"
          label="Mensaje en texto plano"
          required
          rows={6}
          maxLength={COMMUNICATIONS_BODY_MAX}
          disabled={isPreviewing || isSending}
          value={bodyText}
          error={bodyError}
          hint={`Texto plano entre ${String(COMMUNICATIONS_BODY_MIN)} y ${String(COMMUNICATIONS_BODY_MAX)} caracteres. No se admite HTML ni datos personales sensibles. Actual: ${String(bodyText.replace(/\r\n/g, "\n").replace(/\r/g, "\n").trim().length)}/${String(COMMUNICATIONS_BODY_MAX)}.`}
          onChange={(event) => handleBodyChange(event.target.value)}
        />

        <div className="flex flex-wrap items-center gap-3">
          <Button
            type="submit"
            variant="primary"
            loading={isPreviewing}
            loadingLabel="Generando vista previa..."
            leadingIcon="pro-comms"
          >
            Previsualizar envío
          </Button>

          {activePreview && !previewNeedsRefresh ? (
            <Button
              variant="secondary"
              disabled={isPreviewing || isSending}
              onClick={() => {
                setNowMs(Date.now());
                setDialogAlert(null);
                setIsDialogOpen(true);
              }}
            >
              Revisar vista previa vigente
            </Button>
          ) : null}
        </div>
      </form>

      {activePreview ? (
        <CommunicationsPreviewDialog
          open={isDialogOpen}
          preview={activePreview.preview}
          remainingLabel={remaining?.label ?? "Comprobando vigencia"}
          isExpired={isPreviewExpired}
          needsRefresh={previewNeedsRefresh}
          confirmSend={confirmSend}
          isSending={isSending}
          isRegenerating={isPreviewing}
          dialogAlert={dialogAlert}
          onConfirmSendChange={setConfirmSend}
          onClose={closeDialog}
          onConfirmSend={() => {
            void handleConfirmSend();
          }}
          onRegeneratePreview={() => {
            void requestPreview();
          }}
        />
      ) : null}
    </section>
  );
}
