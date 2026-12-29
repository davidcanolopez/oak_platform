"use client";

import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { useRouter } from "next/navigation";
import {
  Button,
  FormErrorSummary,
  InlineAlert,
  SelectField,
  TextareaField,
  TextField,
  type FormErrorItem,
} from "@/components/ui";
import {
  buildUpdateEventDraftPatchPayload,
  isBrowserOffline,
  mapServerFieldId,
  mapServerFieldLabelEs,
  parseProApiError,
  readSafeJson,
} from "./pro-events-api";
import {
  getInitialEditFormValues,
  validateUpdateEventDraftClient,
  type ProEditEventFormValues,
} from "./pro-events-client";
import {
  buildProEventDetailHref,
  buildProSessionExpiredHref,
  isTerminalEventStatus,
  MADRID_MUNICIPALITY_OPTIONS,
  PRO_DISCIPLINE_OPTIONS,
  PRO_NETWORK_ERROR_ES,
  PRO_TERMINAL_STATE_NOTICE_ES,
  PRO_VIEWER_READONLY_NOTICE_ES,
  type ProDiscipline,
  type ProEventEditorDataClient,
  type ProNotice,
} from "./pro-events-format";

export interface ProEventEditFormProps {
  readonly event: ProEventEditorDataClient;
  readonly canEdit: boolean;
}

/**
 * Editable section for /pro/eventos/[eventId]?vista=edicion.
 * Sends strictly changed editable fields + privateOps via PATCH; never sends status or modalities.
 */
export function ProEventEditForm({ event, canEdit }: ProEventEditFormProps) {
  const router = useRouter();
  const isTerminal = isTerminalEventStatus(event.status);
  const publicDisabled = !canEdit || isTerminal;

  const [baseline, setBaseline] = useState<ProEventEditorDataClient>(event);
  const [values, setValues] = useState<ProEditEventFormValues>(() =>
    getInitialEditFormValues(event),
  );
  const [issues, setIssues] = useState<readonly FormErrorItem[]>([]);
  const [submitAlert, setSubmitAlert] = useState<ProNotice | null>(null);
  const [serverLiveMessage, setServerLiveMessage] = useState<string | undefined>(undefined);
  const [isSaving, setIsSaving] = useState(false);
  const [errorFocusTick, setErrorFocusTick] = useState(0);

  const savingRef = useRef(false);
  const summaryRef = useRef<HTMLDivElement>(null);
  const shouldFocusSummaryRef = useRef(false);

  const fieldErrorMap = new Map<string, string>();
  for (const item of issues) {
    if (!fieldErrorMap.has(item.fieldId)) {
      fieldErrorMap.set(item.fieldId, item.message);
    }
  }

  useEffect(() => {
    if (!shouldFocusSummaryRef.current || issues.length === 0) {
      return;
    }
    shouldFocusSummaryRef.current = false;
    summaryRef.current?.focus();
  }, [issues.length, errorFocusTick]);

  const clearFieldIssue = (fieldId: string) => {
    setIssues((prev) =>
      prev.some((item) => item.fieldId === fieldId)
        ? prev.filter((item) => item.fieldId !== fieldId)
        : prev,
    );
  };

  const handleSubmit = async (submitEvent: FormEvent<HTMLFormElement>) => {
    submitEvent.preventDefault();
    if (!canEdit || savingRef.current) {
      return;
    }

    const validationIssues = validateUpdateEventDraftClient(
      values,
      isTerminal,
      Boolean(baseline.publicContactEmail),
    );
    if (validationIssues.length > 0) {
      setIssues(validationIssues);
      setSubmitAlert(null);
      setServerLiveMessage(undefined);
      shouldFocusSummaryRef.current = true;
      setErrorFocusTick((prev) => prev + 1);
      return;
    }

    const patchBody = buildUpdateEventDraftPatchPayload(baseline, values, isTerminal);
    if (!patchBody) {
      setIssues([]);
      setServerLiveMessage(undefined);
      setSubmitAlert({
        tone: "info",
        title: "No hay cambios pendientes",
        description: "Modifica algún campo antes de guardar los cambios del evento.",
      });
      return;
    }

    if (isBrowserOffline()) {
      setSubmitAlert({
        tone: "warning",
        title: "Sin conexión con el servidor",
        description: PRO_NETWORK_ERROR_ES,
      });
      return;
    }

    savingRef.current = true;
    setIsSaving(true);
    setIssues([]);
    setSubmitAlert(null);
    setServerLiveMessage(undefined);

    try {
      const response = await fetch(`/api/v1/pro/events/${encodeURIComponent(baseline.id)}`, {
        method: "PATCH",
        credentials: "same-origin",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify(patchBody),
      });

      const payload = await readSafeJson(response);

      if (!response.ok) {
        const parsed = parseProApiError(
          response.status,
          payload,
          response.headers.get("Retry-After"),
          "No hemos podido guardar los cambios del evento",
        );

        if (parsed.requiresLogin) {
          router.push(buildProSessionExpiredHref(buildProEventDetailHref(baseline.id, "edicion")));
          return;
        }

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

        setIssues(mappedIssues);
        setServerLiveMessage(
          mappedIssues.length > 0
            ? `Revisa los campos señalados (${String(mappedIssues.length)}). ${parsed.description}`
            : undefined,
        );
        setSubmitAlert(
          mappedIssues.length > 0
            ? null
            : {
                tone: parsed.status === 429 ? "warning" : "danger",
                title: parsed.title,
                description: parsed.description,
              },
        );
        return;
      }

      if (
        payload &&
        typeof payload.title === "string" &&
        typeof payload.municipality === "string"
      ) {
        const rawPrivate =
          payload.privateOps && typeof payload.privateOps === "object"
            ? (payload.privateOps as Record<string, unknown>)
            : {};
        const nextBaseline: ProEventEditorDataClient = {
          ...baseline,
          title: payload.title,
          discipline:
            payload.discipline === "trail" || payload.discipline === "running"
              ? payload.discipline
              : baseline.discipline,
          municipality: payload.municipality,
          locationName:
            typeof payload.locationName === "string" ? payload.locationName : baseline.locationName,
          startsAtUtc:
            typeof payload.startsAtUtc === "string" ? payload.startsAtUtc : baseline.startsAtUtc,
          registrationClosesAtUtc:
            typeof payload.registrationClosesAtUtc === "string"
              ? payload.registrationClosesAtUtc
              : baseline.registrationClosesAtUtc,
          regulationSummary:
            typeof payload.regulationSummary === "string" ? payload.regulationSummary : null,
          cancellationPolicySummary:
            typeof payload.cancellationPolicySummary === "string"
              ? payload.cancellationPolicySummary
              : null,
          publicContactEmail:
            typeof payload.publicContactEmail === "string" ? payload.publicContactEmail : null,
          privateOps: {
            internalNotes:
              typeof rawPrivate.internalNotes === "string" ? rawPrivate.internalNotes : null,
            privateOpsContactEmail:
              typeof rawPrivate.privateOpsContactEmail === "string"
                ? rawPrivate.privateOpsContactEmail
                : null,
            privateOpsPhone:
              typeof rawPrivate.privateOpsPhone === "string" ? rawPrivate.privateOpsPhone : null,
            commercialNotes:
              typeof rawPrivate.commercialNotes === "string" ? rawPrivate.commercialNotes : null,
            updatedAtUtc:
              typeof rawPrivate.updatedAtUtc === "string"
                ? rawPrivate.updatedAtUtc
                : baseline.privateOps.updatedAtUtc,
          },
        };
        setBaseline(nextBaseline);
        setValues(getInitialEditFormValues(nextBaseline));
      }

      setSubmitAlert({
        tone: "success",
        title: "Cambios guardados",
        description: "Los datos editables y la operativa interna del evento se han actualizado.",
      });
      router.refresh();
    } catch {
      setSubmitAlert({
        tone: "danger",
        title: "Sin conexión con el servidor",
        description: PRO_NETWORK_ERROR_ES,
      });
    } finally {
      savingRef.current = false;
      setIsSaving(false);
    }
  };

  return (
    <form
      noValidate
      onSubmit={(e) => {
        void handleSubmit(e);
      }}
      aria-busy={isSaving || undefined}
      className="flex flex-col gap-6"
    >
      {!canEdit ? (
        <InlineAlert
          tone="info"
          title="Modo solo lectura (permisos)"
          description={PRO_VIEWER_READONLY_NOTICE_ES}
          liveMode="off"
        />
      ) : isTerminal ? (
        <InlineAlert
          tone="warning"
          title="Datos públicos bloqueados por estado terminal"
          description={PRO_TERMINAL_STATE_NOTICE_ES}
          liveMode="off"
        />
      ) : null}

      {submitAlert ? (
        <InlineAlert
          tone={submitAlert.tone}
          title={submitAlert.title}
          description={submitAlert.description}
          liveMode="polite"
        />
      ) : null}

      <FormErrorSummary ref={summaryRef} errors={issues} liveStatusMessage={serverLiveMessage} />

      <section
        aria-labelledby="pro-edit-general-heading"
        className="flex flex-col gap-4 rounded-[var(--oak-radius-lg)] border-2 border-[var(--oak-border-control-default)] bg-[var(--oak-surface-raised)] p-5 shadow-[var(--oak-elevation-sm)] sm:p-6"
      >
        <h2
          id="pro-edit-general-heading"
          className="oak-font-display m-0 text-[24px] leading-[1.2] font-semibold text-[var(--oak-text-brand)]"
        >
          Datos generales
        </h2>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <TextField
            id="pro-event-title"
            name="title"
            label="Título del evento"
            required
            maxLength={160}
            disabled={publicDisabled || isSaving}
            value={values.title}
            error={fieldErrorMap.get("pro-event-title")}
            onChange={(e) => {
              setValues((prev) => ({ ...prev, title: e.target.value }));
              clearFieldIssue("pro-event-title");
            }}
            className="md:col-span-2"
          />

          <TextField
            id="pro-event-slug-readonly"
            label="Identificador web (slug)"
            readOnly
            value={baseline.slug}
            hint="El slug identifica la dirección pública del evento y no se modifica tras crearse."
          />

          <SelectField
            id="pro-event-discipline"
            name="discipline"
            label="Disciplina"
            required
            disabled={publicDisabled || isSaving}
            options={PRO_DISCIPLINE_OPTIONS}
            value={values.discipline}
            error={fieldErrorMap.get("pro-event-discipline")}
            onChange={(e) => {
              setValues((prev) => ({ ...prev, discipline: e.target.value as ProDiscipline }));
              clearFieldIssue("pro-event-discipline");
            }}
          />

          <SelectField
            id="pro-event-municipality"
            name="municipality"
            label="Municipio (Comunidad de Madrid)"
            required
            disabled={publicDisabled || isSaving}
            placeholderOption="Selecciona un municipio"
            options={MADRID_MUNICIPALITY_OPTIONS}
            value={values.municipality}
            error={fieldErrorMap.get("pro-event-municipality")}
            onChange={(e) => {
              setValues((prev) => ({ ...prev, municipality: e.target.value }));
              clearFieldIssue("pro-event-municipality");
            }}
          />

          <TextField
            id="pro-event-location"
            name="locationName"
            label="Punto de salida o ubicación"
            required
            maxLength={160}
            disabled={publicDisabled || isSaving}
            value={values.locationName}
            error={fieldErrorMap.get("pro-event-location")}
            onChange={(e) => {
              setValues((prev) => ({ ...prev, locationName: e.target.value }));
              clearFieldIssue("pro-event-location");
            }}
          />

          <TextField
            id="pro-event-starts-at"
            name="startsAtLocal"
            type="datetime-local"
            label="Fecha y hora de inicio (Europe/Madrid)"
            required
            disabled={publicDisabled || isSaving}
            value={values.startsAtLocal}
            error={fieldErrorMap.get("pro-event-starts-at")}
            onChange={(e) => {
              setValues((prev) => ({ ...prev, startsAtLocal: e.target.value }));
              clearFieldIssue("pro-event-starts-at");
            }}
          />

          <TextField
            id="pro-event-closes-at"
            name="registrationClosesAtLocal"
            type="datetime-local"
            label="Cierre de inscripciones (Europe/Madrid)"
            required
            disabled={publicDisabled || isSaving}
            value={values.registrationClosesAtLocal}
            error={fieldErrorMap.get("pro-event-closes-at")}
            onChange={(e) => {
              setValues((prev) => ({ ...prev, registrationClosesAtLocal: e.target.value }));
              clearFieldIssue("pro-event-closes-at");
            }}
          />

          <TextareaField
            id="pro-event-regulation"
            name="regulationSummary"
            label="Resumen del reglamento"
            optionalLabel
            maxLength={4000}
            disabled={publicDisabled || isSaving}
            value={values.regulationSummary}
            error={fieldErrorMap.get("pro-event-regulation")}
            onChange={(e) => {
              setValues((prev) => ({ ...prev, regulationSummary: e.target.value }));
              clearFieldIssue("pro-event-regulation");
            }}
            className="md:col-span-2"
          />

          <TextareaField
            id="pro-event-cancellation"
            name="cancellationPolicySummary"
            label="Política de cancelación y devoluciones"
            optionalLabel
            maxLength={2000}
            disabled={publicDisabled || isSaving}
            value={values.cancellationPolicySummary}
            error={fieldErrorMap.get("pro-event-cancellation")}
            onChange={(e) => {
              setValues((prev) => ({ ...prev, cancellationPolicySummary: e.target.value }));
              clearFieldIssue("pro-event-cancellation");
            }}
            className="md:col-span-2"
          />

          <TextField
            id="pro-event-public-email"
            name="publicContactEmail"
            type="email"
            label="Correo de contacto público"
            maxLength={254}
            disabled={publicDisabled || isSaving}
            value={values.publicContactEmail}
            error={fieldErrorMap.get("pro-event-public-email")}
            onChange={(e) => {
              setValues((prev) => ({ ...prev, publicContactEmail: e.target.value }));
              clearFieldIssue("pro-event-public-email");
            }}
            className="md:col-span-2"
          />
        </div>
      </section>

      <section
        aria-labelledby="pro-edit-private-heading"
        className="flex flex-col gap-4 rounded-[var(--oak-radius-lg)] border-2 border-[var(--oak-border-control-default)] bg-[var(--oak-surface-raised)] p-5 shadow-[var(--oak-elevation-sm)] sm:p-6"
      >
        <div className="flex flex-col gap-1">
          <h2
            id="pro-edit-private-heading"
            className="oak-font-display m-0 text-[24px] leading-[1.2] font-semibold text-[var(--oak-text-brand)]"
          >
            Operativa interna privada
          </h2>
          <p className="m-0 text-[14px] leading-[1.45] text-[var(--oak-text-primary)]">
            Información confidencial exclusiva de tu organización. Nunca aparece en la vista previa
            pública ni en el catálogo.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <TextareaField
            id="pro-event-internal-notes"
            name="internalNotes"
            label="Notas internas privadas"
            optionalLabel
            maxLength={2000}
            disabled={!canEdit || isSaving}
            value={values.internalNotes}
            error={fieldErrorMap.get("pro-event-internal-notes")}
            onChange={(e) => {
              setValues((prev) => ({ ...prev, internalNotes: e.target.value }));
              clearFieldIssue("pro-event-internal-notes");
            }}
            className="md:col-span-2"
          />

          <TextField
            id="pro-event-ops-email"
            name="privateOpsContactEmail"
            type="email"
            label="Correo interno de operativa"
            optionalLabel
            maxLength={254}
            disabled={!canEdit || isSaving}
            value={values.privateOpsContactEmail}
            error={fieldErrorMap.get("pro-event-ops-email")}
            onChange={(e) => {
              setValues((prev) => ({ ...prev, privateOpsContactEmail: e.target.value }));
              clearFieldIssue("pro-event-ops-email");
            }}
          />

          <TextField
            id="pro-event-ops-phone"
            name="privateOpsPhone"
            type="tel"
            inputMode="tel"
            label="Teléfono interno de operativa"
            optionalLabel
            maxLength={30}
            disabled={!canEdit || isSaving}
            value={values.privateOpsPhone}
            error={fieldErrorMap.get("pro-event-ops-phone")}
            onChange={(e) => {
              setValues((prev) => ({ ...prev, privateOpsPhone: e.target.value }));
              clearFieldIssue("pro-event-ops-phone");
            }}
          />

          <TextareaField
            id="pro-event-commercial-notes"
            name="commercialNotes"
            label="Notas comerciales privadas"
            optionalLabel
            maxLength={2000}
            disabled={!canEdit || isSaving}
            value={values.commercialNotes}
            error={fieldErrorMap.get("pro-event-commercial-notes")}
            onChange={(e) => {
              setValues((prev) => ({ ...prev, commercialNotes: e.target.value }));
              clearFieldIssue("pro-event-commercial-notes");
            }}
            className="md:col-span-2"
          />
        </div>
      </section>

      {canEdit ? (
        <div className="flex flex-wrap items-center gap-3 pb-4">
          <Button
            type="submit"
            variant="primary"
            loading={isSaving}
            loadingLabel="Guardando cambios..."
          >
            Guardar cambios del evento
          </Button>
        </div>
      ) : null}
    </form>
  );
}
