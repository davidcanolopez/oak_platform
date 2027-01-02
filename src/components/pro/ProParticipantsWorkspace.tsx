"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Button,
  DialogSheet,
  formatEurCents,
  InlineAlert,
  OakLink,
  ParticipantTable,
  SelectField,
  StatusBadge,
  type ParticipantRegistrationStatus,
  type ParticipantRow,
} from "@/components/ui";
import {
  buildProEventDetailHref,
  buildProEventSectionHref,
  buildProSessionExpiredHref,
  formatEventStatusBadge,
  formatOrgRoleLabel,
  hasOrgWriteRole,
  type ProEventStatus,
  type ProNotice,
  type ProOrgRole,
} from "./pro-events-format";
import { downloadParticipantsCsv } from "./pro-ops-api";
import {
  buildProParticipantsHref,
  formatIntegerEs,
  formatParticipantStatusBadge,
  formatParticipantTimestampMadrid,
  PRO_CSV_AUDIT_NOTICE_ES,
  PRO_PARTICIPANT_STATUS_FILTER_OPTIONS,
  PRO_VIEWER_CSV_READONLY_NOTICE_ES,
  toParticipantTableRow,
  type ProEventModalityOptionClient,
  type ProParticipantDetailClient,
} from "./pro-ops-format";

export interface ProParticipantsWorkspaceProps {
  readonly eventId: string;
  readonly eventTitle: string;
  readonly eventStatus: ProEventStatus;
  readonly orgRole: ProOrgRole;
  readonly modalities: readonly ProEventModalityOptionClient[];
  readonly participants: readonly ProParticipantDetailClient[];
  readonly activeModalityId: string | null;
  readonly activeStatus: ParticipantRegistrationStatus | null;
  readonly pagina: number;
  readonly pageSize: number;
  readonly totalItems: number;
  readonly totalPages: number;
  readonly hadInvalidParams?: boolean;
  readonly hasForeignModalityFilter?: boolean;
}

/**
 * Organizer participants workspace (/pro/eventos/[eventId]/participantes) using ParticipantTable
 * (never passing error prop per C-P510-02), BR-01-safe DialogSheet (16 fields) and RBAC-gated CSV export.
 */
export function ProParticipantsWorkspace({
  eventId,
  eventTitle,
  eventStatus,
  orgRole,
  modalities,
  participants,
  activeModalityId,
  activeStatus,
  pagina,
  pageSize,
  totalItems,
  hadInvalidParams = false,
  hasForeignModalityFilter = false,
}: ProParticipantsWorkspaceProps) {
  const router = useRouter();
  const canExportCsv = hasOrgWriteRole(orgRole);
  const eventBadge = formatEventStatusBadge(eventStatus);

  const [selectedParticipant, setSelectedParticipant] = useState<ProParticipantDetailClient | null>(
    null,
  );
  const [isExportingCsv, setIsExportingCsv] = useState(false);
  const [csvFeedback, setCsvFeedback] = useState<ProNotice | null>(null);

  const csvInFlightRef = useRef(false);
  const lastTriggerRef = useRef<HTMLElement | null>(null);
  const shouldRestoreFocusRef = useRef(false);

  const detailsById = useMemo(
    () => new Map(participants.map((row) => [row.registrationId, row])),
    [participants],
  );
  const tableRows = useMemo(() => participants.map(toParticipantTableRow), [participants]);

  useEffect(() => {
    if (selectedParticipant !== null || !shouldRestoreFocusRef.current) {
      return;
    }
    shouldRestoreFocusRef.current = false;
    const trigger = lastTriggerRef.current;
    lastTriggerRef.current = null;
    if (trigger && trigger.isConnected) {
      const isDisabled = "disabled" in trigger && Boolean((trigger as HTMLButtonElement).disabled);
      if (!isDisabled) {
        trigger.focus();
      }
    }
  }, [selectedParticipant]);

  const handleInspectParticipant = (row: ParticipantRow) => {
    const matched = detailsById.get(row.id);
    if (!matched) {
      return;
    }
    const active = typeof document !== "undefined" ? document.activeElement : null;
    lastTriggerRef.current = active instanceof HTMLElement ? active : null;
    shouldRestoreFocusRef.current = false;
    setSelectedParticipant(matched);
  };

  const handleCloseDetail = () => {
    shouldRestoreFocusRef.current = true;
    setSelectedParticipant(null);
  };

  const handleExportCsv = async () => {
    if (!canExportCsv || csvInFlightRef.current) {
      return;
    }
    csvInFlightRef.current = true;
    setIsExportingCsv(true);
    setCsvFeedback(null);
    try {
      const result = await downloadParticipantsCsv({
        eventId,
        modalidadId: activeModalityId,
        estado: activeStatus,
      });
      if (result.ok) {
        setCsvFeedback({
          tone: "success",
          title: "Descarga CSV iniciada",
          description: `Archivo preparado: ${result.filename}. ${PRO_CSV_AUDIT_NOTICE_ES}`,
        });
        return;
      }
      if (result.requiresLogin) {
        router.push(
          buildProSessionExpiredHref(
            buildProParticipantsHref(eventId, {
              modalidadId: activeModalityId,
              estado: activeStatus,
              pagina,
              pageSize,
            }),
          ),
        );
        return;
      }
      setCsvFeedback({
        tone: result.status === 429 ? "warning" : "danger",
        title: result.title,
        description: result.description,
      });
    } finally {
      csvInFlightRef.current = false;
      setIsExportingCsv(false);
    }
  };

  const clearFiltersHref = buildProParticipantsHref(eventId, { pageSize });
  const hasActiveFilter = activeModalityId !== null || activeStatus !== null;
  const emptyLabel = hasForeignModalityFilter
    ? "La modalidad indicada en la dirección no pertenece a este evento. Limpia los filtros para consultar el listado completo."
    : hasActiveFilter
      ? "No hay participantes que coincidan con los filtros seleccionados."
      : "Aún no hay inscripciones operativas (confirmadas, pendientes, canceladas o reembolsadas) para este evento.";

  const selectedStatusBadge = selectedParticipant
    ? formatParticipantStatusBadge(selectedParticipant.status)
    : null;

  return (
    <div className="flex min-w-0 flex-col gap-6">
      <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div className="flex min-w-0 flex-col gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge tone={eventBadge.tone} label={eventBadge.label} />
            <StatusBadge
              tone={canExportCsv ? "success" : "disabled"}
              label={`Rol: ${formatOrgRoleLabel(orgRole)}`}
            />
          </div>
          <h1 className="oak-font-display m-0 text-[clamp(28px,4vw,44px)] leading-[1.08] font-bold tracking-[-0.025em] text-[var(--oak-text-brand)]">
            Participantes del evento
          </h1>
          <p className="m-0 max-w-3xl text-[16px] leading-[1.55] text-[var(--oak-text-primary)]">
            {eventTitle} · {formatIntegerEs(totalItems)}{" "}
            {totalItems === 1 ? "registro operativo" : "registros operativos"}. Las fechas se
            muestran en Europe/Madrid y no se almacenan documentos de identidad ni datos de salud
            (D1-09).
          </p>
        </div>

        {canExportCsv ? (
          <Button
            variant="primary"
            leadingIcon="action-download"
            loading={isExportingCsv}
            loadingLabel="Preparando CSV..."
            onClick={() => {
              void handleExportCsv();
            }}
            className="w-fit shrink-0"
          >
            Descargar CSV
          </Button>
        ) : null}
      </div>

      <nav aria-label="Navegación operativa del evento" className="flex flex-wrap gap-2">
        <OakLink
          href={buildProEventDetailHref(eventId, "edicion")}
          variant="return"
          surface="light"
        >
          Volver al evento
        </OakLink>
        <OakLink
          href={buildProEventSectionHref(eventId, "analitica")}
          variant="return"
          surface="light"
          icon="pro-analytics"
        >
          Ver analítica
        </OakLink>
        <OakLink
          href={buildProEventSectionHref(eventId, "comunicaciones")}
          variant="return"
          surface="light"
          icon="pro-comms"
        >
          Comunicaciones
        </OakLink>
      </nav>

      {canExportCsv ? (
        <InlineAlert
          tone="info"
          title="Auditoría de exportaciones CSV"
          description={PRO_CSV_AUDIT_NOTICE_ES}
          liveMode="off"
        />
      ) : (
        <InlineAlert
          tone="info"
          title="Descarga CSV restringida (solo lectura)"
          description={PRO_VIEWER_CSV_READONLY_NOTICE_ES}
          liveMode="off"
        />
      )}

      {csvFeedback ? (
        <InlineAlert
          tone={csvFeedback.tone}
          title={csvFeedback.title}
          description={csvFeedback.description}
          liveMode="polite"
          onDismiss={() => setCsvFeedback(null)}
        />
      ) : null}

      {hadInvalidParams ? (
        <InlineAlert
          tone="warning"
          title="Filtros ajustados automáticamente"
          description="Algunos parámetros de la dirección no eran válidos (por ejemplo, el estado borrador no forma parte del listado operativo) y se han restablecido."
          liveMode="polite"
        />
      ) : null}

      <section
        aria-label="Filtros de participantes"
        className="flex flex-col gap-4 rounded-[var(--oak-radius-lg)] border-2 border-[var(--oak-border-control-default)] bg-[var(--oak-surface-raised)] p-4 sm:p-5"
      >
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          <SelectField
            id="pro-participants-modality-filter"
            name="modalidadId"
            label="Filtrar por modalidad"
            value={activeModalityId ?? ""}
            placeholderOption="Todas las modalidades"
            options={modalities.map((mod) => ({ value: mod.id, label: mod.name }))}
            onChange={(event) => {
              const nextModality = event.target.value.trim();
              router.push(
                buildProParticipantsHref(eventId, {
                  modalidadId: nextModality.length > 0 ? nextModality : null,
                  estado: activeStatus,
                  pagina: 1,
                  pageSize,
                }),
              );
            }}
          />

          <SelectField
            id="pro-participants-status-filter"
            name="estado"
            label="Filtrar por estado"
            value={activeStatus ?? ""}
            placeholderOption="Todos los estados"
            options={PRO_PARTICIPANT_STATUS_FILTER_OPTIONS}
            hint="Confirmadas, pendientes, canceladas y reembolsadas."
            onChange={(event) => {
              const nextStatus = event.target.value.trim();
              router.push(
                buildProParticipantsHref(eventId, {
                  modalidadId: activeModalityId,
                  estado:
                    nextStatus.length > 0 ? (nextStatus as ParticipantRegistrationStatus) : null,
                  pagina: 1,
                  pageSize,
                }),
              );
            }}
          />

          <div className="flex items-end">
            {hasActiveFilter ? (
              <OakLink href={clearFiltersHref} variant="return" surface="light">
                Limpiar filtros
              </OakLink>
            ) : (
              <p className="m-0 py-3 text-[14px] leading-[1.45] font-medium text-[var(--oak-text-primary)]">
                Mostrando hasta {String(pageSize)} participantes por página.
              </p>
            )}
          </div>
        </div>
      </section>

      <div className="min-w-0">
        <ParticipantTable
          rows={tableRows}
          caption={`Participantes de ${eventTitle} (página ${String(pagina)}, máximo 50 por página)`}
          page={pagina}
          pageSize={pageSize}
          totalItems={totalItems}
          emptyLabel={emptyLabel}
          onInspectParticipant={handleInspectParticipant}
          onPageChange={(nextPage) => {
            router.push(
              buildProParticipantsHref(eventId, {
                modalidadId: activeModalityId,
                estado: activeStatus,
                pagina: nextPage,
                pageSize,
              }),
            );
          }}
        />
      </div>

      {selectedParticipant && selectedStatusBadge ? (
        <DialogSheet
          open={true}
          onOpenChange={(nextOpen) => {
            if (!nextOpen) {
              handleCloseDetail();
            }
          }}
          title={selectedParticipant.fullName}
          description={`Detalle operativo de la inscripción ${selectedParticipant.registrationCode}`}
          variant="sheet"
          closeLabel="Cerrar detalle de participante"
          footer={
            <Button variant="secondary" onClick={handleCloseDetail}>
              Cerrar detalle
            </Button>
          }
        >
          <div
            role="region"
            aria-label="Datos operativos de la inscripción"
            tabIndex={0}
            className="flex flex-col gap-4"
          >
            {selectedParticipant.anonymizedAtUtc !== null ? (
              <InlineAlert
                tone="info"
                title="Datos personales anonimizados"
                description="Esta inscripción ha sido anonimizada. El nombre y el correo muestran marcadores reservados y los campos de contacto se han limpiado."
                liveMode="off"
              />
            ) : null}

            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge tone={selectedStatusBadge.tone} label={selectedStatusBadge.label} />
              <StatusBadge tone="info" label={selectedParticipant.modalityName} />
            </div>

            <dl className="m-0 flex flex-col gap-2.5 text-[14px]">
              <div className="flex flex-col gap-0.5 border-b border-[var(--oak-border-divider-decorative)] pb-2 sm:flex-row sm:justify-between sm:gap-4">
                <dt className="font-semibold text-[var(--oak-text-brand)]">Referencia</dt>
                <dd className="m-0 font-mono break-all text-[var(--oak-text-primary)]">
                  {selectedParticipant.registrationCode}
                </dd>
              </div>
              <div className="flex flex-col gap-0.5 border-b border-[var(--oak-border-divider-decorative)] pb-2 sm:flex-row sm:justify-between sm:gap-4">
                <dt className="font-semibold text-[var(--oak-text-brand)]">ID de inscripción</dt>
                <dd className="m-0 font-mono break-all text-[var(--oak-text-primary)]">
                  {selectedParticipant.registrationId}
                </dd>
              </div>
              <div className="flex flex-col gap-0.5 border-b border-[var(--oak-border-divider-decorative)] pb-2 sm:flex-row sm:justify-between sm:gap-4">
                <dt className="font-semibold text-[var(--oak-text-brand)]">Modalidad</dt>
                <dd className="m-0 break-words text-[var(--oak-text-primary)]">
                  {selectedParticipant.modalityName}
                </dd>
              </div>
              <div className="flex flex-col gap-0.5 border-b border-[var(--oak-border-divider-decorative)] pb-2 sm:flex-row sm:justify-between sm:gap-4">
                <dt className="font-semibold text-[var(--oak-text-brand)]">ID de modalidad</dt>
                <dd className="m-0 font-mono break-all text-[var(--oak-text-primary)]">
                  {selectedParticipant.eventModalityId}
                </dd>
              </div>
              <div className="flex flex-col gap-0.5 border-b border-[var(--oak-border-divider-decorative)] pb-2 sm:flex-row sm:justify-between sm:gap-4">
                <dt className="font-semibold text-[var(--oak-text-brand)]">Importe</dt>
                <dd className="m-0 font-semibold text-[var(--oak-text-primary)]">
                  {formatEurCents(selectedParticipant.totalCents)}
                </dd>
              </div>
              <div className="flex flex-col gap-0.5 border-b border-[var(--oak-border-divider-decorative)] pb-2 sm:flex-row sm:justify-between sm:gap-4">
                <dt className="font-semibold text-[var(--oak-text-brand)]">Confirmación</dt>
                <dd className="m-0 break-words text-[var(--oak-text-primary)]">
                  {formatParticipantTimestampMadrid(selectedParticipant.confirmedAtUtc)}
                </dd>
              </div>
              <div className="flex flex-col gap-0.5 border-b border-[var(--oak-border-divider-decorative)] pb-2 sm:flex-row sm:justify-between sm:gap-4">
                <dt className="font-semibold text-[var(--oak-text-brand)]">Nombre completo</dt>
                <dd className="m-0 break-words text-[var(--oak-text-primary)]">
                  {selectedParticipant.fullName}
                </dd>
              </div>
              <div className="flex flex-col gap-0.5 border-b border-[var(--oak-border-divider-decorative)] pb-2 sm:flex-row sm:justify-between sm:gap-4">
                <dt className="font-semibold text-[var(--oak-text-brand)]">Correo electrónico</dt>
                <dd className="m-0 break-all text-[var(--oak-text-primary)]">
                  {selectedParticipant.email}
                </dd>
              </div>
              <div className="flex flex-col gap-0.5 border-b border-[var(--oak-border-divider-decorative)] pb-2 sm:flex-row sm:justify-between sm:gap-4">
                <dt className="font-semibold text-[var(--oak-text-brand)]">Teléfono</dt>
                <dd className="m-0 break-words text-[var(--oak-text-primary)]">
                  {selectedParticipant.phone && selectedParticipant.phone.trim().length > 0
                    ? selectedParticipant.phone
                    : "No facilitado"}
                </dd>
              </div>
              <div className="flex flex-col gap-0.5 border-b border-[var(--oak-border-divider-decorative)] pb-2 sm:flex-row sm:justify-between sm:gap-4">
                <dt className="font-semibold text-[var(--oak-text-brand)]">
                  Contacto de emergencia
                </dt>
                <dd className="m-0 break-words text-[var(--oak-text-primary)]">
                  {selectedParticipant.emergencyContact &&
                  selectedParticipant.emergencyContact.trim().length > 0
                    ? selectedParticipant.emergencyContact
                    : "No facilitado"}
                </dd>
              </div>
              <div className="flex flex-col gap-0.5 border-b border-[var(--oak-border-divider-decorative)] pb-2 sm:flex-row sm:justify-between sm:gap-4">
                <dt className="font-semibold text-[var(--oak-text-brand)]">Club o equipo</dt>
                <dd className="m-0 break-words text-[var(--oak-text-primary)]">
                  {selectedParticipant.clubOrTeam &&
                  selectedParticipant.clubOrTeam.trim().length > 0
                    ? selectedParticipant.clubOrTeam
                    : "No especificado"}
                </dd>
              </div>
              <div className="flex flex-col gap-0.5 border-b border-[var(--oak-border-divider-decorative)] pb-2 sm:flex-row sm:justify-between sm:gap-4">
                <dt className="font-semibold text-[var(--oak-text-brand)]">
                  Tipo y número de documento
                </dt>
                <dd className="m-0 text-[var(--oak-text-secondary)]">
                  No recopilado en esta fase (D1-09)
                </dd>
              </div>
              <div className="flex flex-col gap-0.5 sm:flex-row sm:justify-between sm:gap-4">
                <dt className="font-semibold text-[var(--oak-text-brand)]">Anonimización</dt>
                <dd className="m-0 break-words text-[var(--oak-text-primary)]">
                  {selectedParticipant.anonymizedAtUtc
                    ? formatParticipantTimestampMadrid(selectedParticipant.anonymizedAtUtc)
                    : "No anonimizado"}
                </dd>
              </div>
            </dl>
          </div>
        </DialogSheet>
      ) : null}
    </div>
  );
}
