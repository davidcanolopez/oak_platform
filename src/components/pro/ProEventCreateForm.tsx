"use client";

import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { useRouter } from "next/navigation";
import {
  Button,
  FormErrorSummary,
  InlineAlert,
  OakLink,
  SelectField,
  TextareaField,
  TextField,
  type FormErrorItem,
} from "@/components/ui";
import {
  buildCreateEventDraftPayload,
  extractCreatedEventId,
  isBrowserOffline,
  mapServerFieldId,
  mapServerFieldLabelEs,
  parseProApiError,
  readSafeJson,
} from "./pro-events-api";
import {
  createDefaultModalityDraft,
  validateCreateEventDraftClient,
  type ProCreateEventFormValues,
  type ProModalityDraftValues,
} from "./pro-events-client";
import {
  buildProEventDetailHref,
  buildProEventsListHref,
  buildProSessionExpiredHref,
  formatOrgRoleLabel,
  MADRID_MUNICIPALITY_OPTIONS,
  PRO_DISCIPLINE_OPTIONS,
  PRO_EVENTS_NEW_PATH,
  PRO_FALLBACK_EMAIL_NOTICE_ES,
  PRO_NETWORK_ERROR_ES,
  slugifyEventTitle,
  type ProDiscipline,
  type ProNotice,
  type ProOrgSummaryClient,
} from "./pro-events-format";
import { ProModalityDraftEditor } from "./ProModalityDraftEditor";

export interface ProEventCreateFormProps {
  readonly organizations: readonly ProOrgSummaryClient[];
  readonly defaultOrganizationId: string;
}

/**
 * Accessible draft creation form posting to POST /api/v1/pro/organizations/{organizationId}/events.
 */
export function ProEventCreateForm({
  organizations,
  defaultOrganizationId,
}: ProEventCreateFormProps) {
  const router = useRouter();
  const nextKeyRef = useRef(2);
  const [slugTouched, setSlugTouched] = useState(false);
  const [values, setValues] = useState<ProCreateEventFormValues>(() => ({
    organizationId: defaultOrganizationId,
    title: "",
    slug: "",
    discipline: "trail",
    municipality: "",
    locationName: "",
    startsAtLocal: "",
    registrationClosesAtLocal: "",
    regulationSummary: "",
    cancellationPolicySummary: "",
    publicContactEmail: "",
    internalNotes: "",
    privateOpsContactEmail: "",
    privateOpsPhone: "",
    commercialNotes: "",
    modalities: [createDefaultModalityDraft("mod-1", "tier-1")],
  }));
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

  const allocateKey = (prefix: string): string => {
    const id = nextKeyRef.current;
    nextKeyRef.current += 1;
    return `${prefix}-${String(id)}`;
  };

  const clearFieldIssue = (fieldId: string) => {
    setIssues((prev) =>
      prev.some((item) => item.fieldId === fieldId)
        ? prev.filter((item) => item.fieldId !== fieldId)
        : prev,
    );
  };

  const updateModality = (
    modIdx: number,
    updater: (mod: ProModalityDraftValues) => ProModalityDraftValues,
  ) => {
    setValues((prev) => ({
      ...prev,
      modalities: prev.modalities.map((mod, idx) => (idx === modIdx ? updater(mod) : mod)),
    }));
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (savingRef.current) {
      return;
    }

    const validationIssues = validateCreateEventDraftClient(values);
    if (validationIssues.length > 0) {
      setIssues(validationIssues);
      setSubmitAlert(null);
      setServerLiveMessage(undefined);
      shouldFocusSummaryRef.current = true;
      setErrorFocusTick((prev) => prev + 1);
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

    const requestBody = buildCreateEventDraftPayload(values);
    const endpoint = `/api/v1/pro/organizations/${encodeURIComponent(values.organizationId)}/events`;

    try {
      const response = await fetch(endpoint, {
        method: "POST",
        credentials: "same-origin",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify(requestBody),
      });

      const payload = await readSafeJson(response);

      if (!response.ok) {
        const parsed = parseProApiError(
          response.status,
          payload,
          response.headers.get("Retry-After"),
          "No hemos podido crear el borrador",
        );

        if (parsed.requiresLogin) {
          router.push(buildProSessionExpiredHref(PRO_EVENTS_NEW_PATH));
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

      const createdId = extractCreatedEventId(payload);
      if (createdId) {
        router.push(buildProEventDetailHref(createdId, "edicion"));
        router.refresh();
        return;
      }

      router.push(buildProEventsListHref({ orgId: values.organizationId, pagina: 1 }));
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
      onSubmit={(event) => {
        void handleSubmit(event);
      }}
      aria-busy={isSaving || undefined}
      className="flex flex-col gap-6"
    >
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
        aria-labelledby="pro-create-general-heading"
        className="flex flex-col gap-4 rounded-[var(--oak-radius-lg)] border-2 border-[var(--oak-border-control-default)] bg-[var(--oak-surface-raised)] p-5 shadow-[var(--oak-elevation-sm)] sm:p-6"
      >
        <h2
          id="pro-create-general-heading"
          className="oak-font-display m-0 text-[24px] leading-[1.2] font-semibold text-[var(--oak-text-brand)]"
        >
          Datos generales del borrador
        </h2>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {organizations.length > 1 ? (
            <SelectField
              id="pro-event-org"
              name="organizationId"
              label="Organización"
              required
              disabled={isSaving}
              value={values.organizationId}
              options={organizations.map((org) => ({
                value: org.organizationId,
                label: `${org.displayName} (${formatOrgRoleLabel(org.orgRole)})`,
              }))}
              error={fieldErrorMap.get("pro-event-org")}
              onChange={(event) => {
                setValues((prev) => ({ ...prev, organizationId: event.target.value }));
                clearFieldIssue("pro-event-org");
              }}
              className="md:col-span-2"
            />
          ) : null}

          <TextField
            id="pro-event-title"
            name="title"
            label="Título del evento"
            required
            maxLength={160}
            readOnly={isSaving}
            hint="Entre 3 y 160 caracteres claros y descriptivos."
            value={values.title}
            error={fieldErrorMap.get("pro-event-title")}
            onChange={(event) => {
              const nextTitle = event.target.value;
              setValues((prev) => ({
                ...prev,
                title: nextTitle,
                slug: slugTouched ? prev.slug : slugifyEventTitle(nextTitle),
              }));
              clearFieldIssue("pro-event-title");
              if (!slugTouched) {
                clearFieldIssue("pro-event-slug");
              }
            }}
            className="md:col-span-2"
          />

          <TextField
            id="pro-event-slug"
            name="slug"
            label="Identificador web (slug)"
            required
            maxLength={100}
            readOnly={isSaving}
            hint="Se genera automáticamente desde el título en formato kebab-case y puedes ajustarlo."
            value={values.slug}
            error={fieldErrorMap.get("pro-event-slug")}
            onChange={(event) => {
              setSlugTouched(true);
              setValues((prev) => ({ ...prev, slug: event.target.value }));
              clearFieldIssue("pro-event-slug");
            }}
          />

          <SelectField
            id="pro-event-discipline"
            name="discipline"
            label="Disciplina"
            required
            disabled={isSaving}
            options={PRO_DISCIPLINE_OPTIONS}
            value={values.discipline}
            error={fieldErrorMap.get("pro-event-discipline")}
            onChange={(event) => {
              setValues((prev) => ({
                ...prev,
                discipline: event.target.value as ProDiscipline,
              }));
              clearFieldIssue("pro-event-discipline");
            }}
          />

          <SelectField
            id="pro-event-municipality"
            name="municipality"
            label="Municipio (Comunidad de Madrid)"
            required
            disabled={isSaving}
            placeholderOption="Selecciona un municipio"
            options={MADRID_MUNICIPALITY_OPTIONS}
            value={values.municipality}
            error={fieldErrorMap.get("pro-event-municipality")}
            onChange={(event) => {
              setValues((prev) => ({ ...prev, municipality: event.target.value }));
              clearFieldIssue("pro-event-municipality");
            }}
          />

          <TextField
            id="pro-event-location"
            name="locationName"
            label="Punto de salida o ubicación"
            required
            maxLength={160}
            readOnly={isSaving}
            value={values.locationName}
            error={fieldErrorMap.get("pro-event-location")}
            onChange={(event) => {
              setValues((prev) => ({ ...prev, locationName: event.target.value }));
              clearFieldIssue("pro-event-location");
            }}
          />

          <TextField
            id="pro-event-starts-at"
            name="startsAtLocal"
            type="datetime-local"
            label="Fecha y hora de inicio (Europe/Madrid)"
            required
            readOnly={isSaving}
            hint="Se convertirá automáticamente a UTC al guardar."
            value={values.startsAtLocal}
            error={fieldErrorMap.get("pro-event-starts-at")}
            onChange={(event) => {
              setValues((prev) => ({ ...prev, startsAtLocal: event.target.value }));
              clearFieldIssue("pro-event-starts-at");
            }}
          />

          <TextField
            id="pro-event-closes-at"
            name="registrationClosesAtLocal"
            type="datetime-local"
            label="Cierre de inscripciones (Europe/Madrid)"
            required
            readOnly={isSaving}
            hint="Debe ser anterior o igual al inicio del evento."
            value={values.registrationClosesAtLocal}
            error={fieldErrorMap.get("pro-event-closes-at")}
            onChange={(event) => {
              setValues((prev) => ({ ...prev, registrationClosesAtLocal: event.target.value }));
              clearFieldIssue("pro-event-closes-at");
            }}
          />
        </div>
      </section>

      <section
        aria-labelledby="pro-create-policies-heading"
        className="flex flex-col gap-4 rounded-[var(--oak-radius-lg)] border-2 border-[var(--oak-border-control-default)] bg-[var(--oak-surface-raised)] p-5 shadow-[var(--oak-elevation-sm)] sm:p-6"
      >
        <h2
          id="pro-create-policies-heading"
          className="oak-font-display m-0 text-[24px] leading-[1.2] font-semibold text-[var(--oak-text-brand)]"
        >
          Reglamento y contacto público
        </h2>

        <TextareaField
          id="pro-event-regulation"
          name="regulationSummary"
          label="Resumen del reglamento"
          optionalLabel
          maxLength={4000}
          readOnly={isSaving}
          value={values.regulationSummary}
          error={fieldErrorMap.get("pro-event-regulation")}
          onChange={(event) => {
            setValues((prev) => ({ ...prev, regulationSummary: event.target.value }));
            clearFieldIssue("pro-event-regulation");
          }}
        />

        <TextareaField
          id="pro-event-cancellation"
          name="cancellationPolicySummary"
          label="Política de cancelación y devoluciones"
          optionalLabel
          maxLength={2000}
          readOnly={isSaving}
          value={values.cancellationPolicySummary}
          error={fieldErrorMap.get("pro-event-cancellation")}
          onChange={(event) => {
            setValues((prev) => ({ ...prev, cancellationPolicySummary: event.target.value }));
            clearFieldIssue("pro-event-cancellation");
          }}
        />

        <TextField
          id="pro-event-public-email"
          name="publicContactEmail"
          type="email"
          label="Correo de contacto público"
          optionalLabel
          maxLength={254}
          readOnly={isSaving}
          hint={PRO_FALLBACK_EMAIL_NOTICE_ES}
          value={values.publicContactEmail}
          error={fieldErrorMap.get("pro-event-public-email")}
          onChange={(event) => {
            setValues((prev) => ({ ...prev, publicContactEmail: event.target.value }));
            clearFieldIssue("pro-event-public-email");
          }}
        />
      </section>

      <section
        id="pro-modalities-section"
        aria-labelledby="pro-create-modalities-heading"
        className="flex flex-col gap-5 rounded-[var(--oak-radius-lg)] border-2 border-[var(--oak-border-control-default)] bg-[var(--oak-surface-raised)] p-5 shadow-[var(--oak-elevation-sm)] sm:p-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-col gap-1">
            <h2
              id="pro-create-modalities-heading"
              className="oak-font-display m-0 text-[24px] leading-[1.2] font-semibold text-[var(--oak-text-brand)]"
            >
              Modalidades y tarifas en EUR
            </h2>
            <p className="m-0 text-[14px] leading-[1.45] text-[var(--oak-text-primary)]">
              Define al menos una modalidad y un tramo en euros. Los importes se convierten a
              céntimos enteros sin errores de redondeo.
            </p>
          </div>
          <Button
            variant="secondary"
            disabled={isSaving}
            onClick={() => {
              setValues((prev) => ({
                ...prev,
                modalities: [
                  ...prev.modalities,
                  createDefaultModalityDraft(allocateKey("mod"), allocateKey("tier")),
                ],
              }));
            }}
          >
            Añadir modalidad
          </Button>
        </div>

        {values.modalities.map((mod, modIdx) => (
          <ProModalityDraftEditor
            key={mod.key}
            modality={mod}
            modalityIndex={modIdx}
            canRemoveModality={values.modalities.length > 1}
            isSaving={isSaving}
            fieldErrorMap={fieldErrorMap}
            allocateKey={allocateKey}
            onUpdateModality={(updater) => updateModality(modIdx, updater)}
            onRemoveModality={() => {
              setValues((prev) => ({
                ...prev,
                modalities: prev.modalities.filter((_, idx) => idx !== modIdx),
              }));
            }}
            onClearFieldIssue={clearFieldIssue}
          />
        ))}
      </section>

      <section
        aria-labelledby="pro-create-private-heading"
        className="flex flex-col gap-4 rounded-[var(--oak-radius-lg)] border-2 border-[var(--oak-border-control-default)] bg-[var(--oak-surface-raised)] p-5 shadow-[var(--oak-elevation-sm)] sm:p-6"
      >
        <div className="flex flex-col gap-1">
          <h2
            id="pro-create-private-heading"
            className="oak-font-display m-0 text-[24px] leading-[1.2] font-semibold text-[var(--oak-text-brand)]"
          >
            Operativa interna privada
          </h2>
          <p className="m-0 text-[14px] leading-[1.45] text-[var(--oak-text-primary)]">
            Estos campos se guardan aislados de la vista pública y nunca se muestran a los
            deportistas.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <TextareaField
            id="pro-event-internal-notes"
            name="internalNotes"
            label="Notas internas privadas"
            optionalLabel
            maxLength={2000}
            readOnly={isSaving}
            value={values.internalNotes}
            error={fieldErrorMap.get("pro-event-internal-notes")}
            onChange={(event) => {
              setValues((prev) => ({ ...prev, internalNotes: event.target.value }));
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
            readOnly={isSaving}
            value={values.privateOpsContactEmail}
            error={fieldErrorMap.get("pro-event-ops-email")}
            onChange={(event) => {
              setValues((prev) => ({ ...prev, privateOpsContactEmail: event.target.value }));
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
            readOnly={isSaving}
            value={values.privateOpsPhone}
            error={fieldErrorMap.get("pro-event-ops-phone")}
            onChange={(event) => {
              setValues((prev) => ({ ...prev, privateOpsPhone: event.target.value }));
              clearFieldIssue("pro-event-ops-phone");
            }}
          />

          <TextareaField
            id="pro-event-commercial-notes"
            name="commercialNotes"
            label="Notas comerciales privadas"
            optionalLabel
            maxLength={2000}
            readOnly={isSaving}
            value={values.commercialNotes}
            error={fieldErrorMap.get("pro-event-commercial-notes")}
            onChange={(event) => {
              setValues((prev) => ({ ...prev, commercialNotes: event.target.value }));
              clearFieldIssue("pro-event-commercial-notes");
            }}
            className="md:col-span-2"
          />
        </div>
      </section>

      <div className="flex flex-wrap items-center gap-3 pb-4">
        <Button
          type="submit"
          variant="primary"
          loading={isSaving}
          loadingLabel="Creando borrador..."
        >
          Crear borrador de evento
        </Button>
        <OakLink
          href={buildProEventsListHref({ orgId: values.organizationId, pagina: 1 })}
          variant="return"
          surface="light"
        >
          Cancelar y volver al listado
        </OakLink>
      </div>
    </form>
  );
}
