"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Button, InlineAlert, OakLink, StatusBadge } from "@/components/ui";
import {
  isCommunicationsBrowserOffline,
  parseBriefingBatchStatusResponse,
  parseCommunicationsApiError,
  readCommunicationsSafeJson,
} from "./communications-api";
import {
  buildBatchRetryOutcomeNotice,
  buildCommunicationsHref,
  buildCommunicationsLoginHref,
  buildCommunicationsPath,
  canRetryBriefingBatch,
  COMMUNICATIONS_NETWORK_ERROR_ES,
  COMMUNICATIONS_PROVIDER_LABEL,
  COMMUNICATIONS_RATE_LIMIT_NOTE_ES,
  COMMUNICATIONS_RETRY_PERMANENT_NOTE_ES,
  COMMUNICATIONS_UNEXPECTED_ERROR_ES,
  formatBatchShortCode,
  formatBriefingBatchStatusBadge,
  formatBriefingTimestampMadrid,
  type BriefingBatchClient,
  type CommunicationsNotice,
} from "./communications-format";

export interface CommunicationsHistorySectionProps {
  readonly eventId: string;
  readonly items: readonly BriefingBatchClient[];
  readonly pagina: number;
  readonly pageSize: number;
  readonly totalItems: number;
  readonly canRetry: boolean;
  readonly onBatchUpdated: (batch: BriefingBatchClient) => void;
}

/**
 * Aggregated organizer briefing history (responsive table >=768px, stacked <dl> cards at 320px)
 * with retry action for failed/pending batches and zero role="alert" (CONFLICTO-2).
 */
export function CommunicationsHistorySection({
  eventId,
  items,
  pagina,
  pageSize,
  totalItems,
  canRetry,
  onBatchUpdated,
}: CommunicationsHistorySectionProps) {
  const router = useRouter();
  const [retryingBatchId, setRetryingBatchId] = useState<string | null>(null);
  const [retryNotice, setRetryNotice] = useState<CommunicationsNotice | null>(null);
  const inFlightBatchesRef = useRef<Set<string>>(new Set());

  const totalPages = Math.max(1, Math.ceil(totalItems / Math.max(1, pageSize)));

  const handleRetryBatch = async (batchId: string) => {
    if (!canRetry || inFlightBatchesRef.current.has(batchId)) {
      return;
    }

    if (isCommunicationsBrowserOffline()) {
      setRetryNotice({
        tone: "warning",
        title: "Sin conexión para reintentar el lote",
        description: COMMUNICATIONS_NETWORK_ERROR_ES,
      });
      return;
    }

    inFlightBatchesRef.current.add(batchId);
    setRetryingBatchId(batchId);
    setRetryNotice(null);

    try {
      const response = await fetch(
        `/api/v1/pro/events/${encodeURIComponent(eventId)}/communications/batches/${encodeURIComponent(batchId)}/retry`,
        {
          method: "POST",
          credentials: "same-origin",
          headers: {
            Accept: "application/json",
          },
        },
      );
      const payload = await readCommunicationsSafeJson(response);

      if (!response.ok) {
        const parsed = parseCommunicationsApiError(
          response.status,
          payload,
          response.headers.get("Retry-After"),
          "No hemos podido reintentar el lote de briefing",
        );
        if (parsed.requiresLogin) {
          router.push(buildCommunicationsLoginHref(buildCommunicationsPath(eventId), true));
          return;
        }
        setRetryNotice({
          tone: parsed.status === 429 || parsed.status === 503 ? "warning" : "danger",
          title: parsed.title,
          description: parsed.description,
        });
        return;
      }

      const updatedBatch = parseBriefingBatchStatusResponse(payload);
      if (!updatedBatch) {
        setRetryNotice({
          tone: "danger",
          title: "Respuesta inesperada al reintentar",
          description: COMMUNICATIONS_UNEXPECTED_ERROR_ES,
        });
        return;
      }

      onBatchUpdated(updatedBatch);
      setRetryNotice(buildBatchRetryOutcomeNotice(updatedBatch));
      router.refresh();
    } catch {
      setRetryNotice({
        tone: "danger",
        title: "Sin conexión con el servidor",
        description: COMMUNICATIONS_NETWORK_ERROR_ES,
      });
    } finally {
      inFlightBatchesRef.current.delete(batchId);
      setRetryingBatchId((current) => (current === batchId ? null : current));
    }
  };

  return (
    <section
      aria-labelledby="comm-history-heading"
      className="flex flex-col gap-4 rounded-[var(--oak-radius-lg)] border-2 border-[var(--oak-border-control-default)] bg-[var(--oak-surface-raised)] p-5 shadow-[var(--oak-elevation-sm)] sm:p-6"
    >
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2
            id="comm-history-heading"
            className="oak-font-display m-0 text-[24px] leading-[1.2] font-semibold text-[var(--oak-text-brand)]"
          >
            Historial de lotes enviados
          </h2>
          <StatusBadge
            tone="info"
            label={`${String(totalItems)} ${totalItems === 1 ? "lote" : "lotes"}`}
            icon="pro-comms"
          />
        </div>
        <p className="m-0 max-w-3xl text-[14px] leading-[1.5] text-[var(--oak-text-primary)]">
          Resumen agregado por lote sin exponer correos ni contenido del mensaje.{" "}
          {COMMUNICATIONS_RETRY_PERMANENT_NOTE_ES}
        </p>
        {canRetry ? (
          <p className="m-0 max-w-3xl text-[14px] leading-[1.5] text-[var(--oak-text-primary)]">
            {COMMUNICATIONS_RATE_LIMIT_NOTE_ES}
          </p>
        ) : null}
      </div>

      {retryNotice ? (
        <InlineAlert
          tone={retryNotice.tone}
          title={retryNotice.title}
          description={retryNotice.description}
          liveMode="polite"
          onDismiss={() => setRetryNotice(null)}
        />
      ) : null}

      {items.length === 0 ? (
        <div className="flex flex-col gap-2 rounded-[var(--oak-radius-md)] border border-[var(--oak-border-control-default)] bg-[var(--oak-surface-canvas)] p-5">
          <div>
            <StatusBadge tone="info" label="Sin lotes enviados todavía" />
          </div>
          <p className="m-0 text-[15px] leading-[1.5] text-[var(--oak-text-primary)]">
            {canRetry
              ? "Cuando confirmes tu primer briefing operativo desde el formulario superior, aparecerá aquí con su estado agregado."
              : "Todavía no se han confirmado envíos de briefing para este evento."}
          </p>
        </div>
      ) : (
        <>
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full border-collapse text-left text-[14px]">
              <caption className="sr-only">
                Lotes agregados de comunicaciones operativas del evento
              </caption>
              <thead>
                <tr className="border-b-2 border-[var(--oak-border-control-strong)] text-[var(--oak-text-brand)]">
                  <th scope="col" className="px-3 py-3 font-semibold">
                    Lote
                  </th>
                  <th scope="col" className="px-3 py-3 font-semibold">
                    Fecha (Europe/Madrid)
                  </th>
                  <th scope="col" className="px-3 py-3 font-semibold">
                    Proveedor
                  </th>
                  <th scope="col" className="px-3 py-3 font-semibold">
                    Estado
                  </th>
                  <th scope="col" className="px-3 py-3 text-right font-semibold">
                    Total
                  </th>
                  <th scope="col" className="px-3 py-3 text-right font-semibold">
                    Enviados
                  </th>
                  <th scope="col" className="px-3 py-3 text-right font-semibold">
                    Pendientes
                  </th>
                  <th scope="col" className="px-3 py-3 text-right font-semibold">
                    Fallidos
                  </th>
                  {canRetry ? (
                    <th scope="col" className="px-3 py-3 font-semibold">
                      Acción
                    </th>
                  ) : null}
                </tr>
              </thead>
              <tbody>
                {items.map((batch) => {
                  const statusBadge = formatBriefingBatchStatusBadge(batch);
                  const shortCode = formatBatchShortCode(batch.batchId);
                  const retryable = canRetryBriefingBatch(batch);
                  const isBusy = retryingBatchId === batch.batchId;
                  return (
                    <tr
                      key={batch.batchId}
                      className="border-b border-[var(--oak-border-divider-decorative)] text-[var(--oak-text-primary)]"
                    >
                      <td className="px-3 py-3 font-mono text-[13px] font-semibold">
                        <span>{shortCode}</span>
                        <span className="sr-only"> (ID completo: {batch.batchId})</span>
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap">
                        {formatBriefingTimestampMadrid(batch.createdAtUtc)}
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap">
                        {COMMUNICATIONS_PROVIDER_LABEL}
                      </td>
                      <td className="px-3 py-3">
                        <StatusBadge tone={statusBadge.tone} label={statusBadge.label} />
                      </td>
                      <td className="px-3 py-3 text-right font-semibold tabular-nums">
                        {String(batch.totalRecipients)}
                      </td>
                      <td className="px-3 py-3 text-right tabular-nums">
                        {String(batch.sentCount)}
                      </td>
                      <td className="px-3 py-3 text-right tabular-nums">
                        {String(batch.pendingCount)}
                      </td>
                      <td className="px-3 py-3 text-right tabular-nums">
                        {String(batch.failedCount)}
                      </td>
                      {canRetry ? (
                        <td className="px-3 py-3">
                          <Button
                            variant={retryable ? "secondary" : "tertiary"}
                            disabled={!retryable}
                            disabledReason={
                              !retryable
                                ? "Sin envíos pendientes ni fallidos para reintentar."
                                : undefined
                            }
                            loading={isBusy}
                            loadingLabel="Reintentando..."
                            leadingIcon="action-retry"
                            aria-label={`Reintentar envíos fallidos del lote ${shortCode}`}
                            onClick={() => {
                              void handleRetryBatch(batch.batchId);
                            }}
                          >
                            Reintentar envíos fallidos
                          </Button>
                        </td>
                      ) : null}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="flex flex-col gap-3 md:hidden">
            {items.map((batch) => {
              const statusBadge = formatBriefingBatchStatusBadge(batch);
              const shortCode = formatBatchShortCode(batch.batchId);
              const retryable = canRetryBriefingBatch(batch);
              const isBusy = retryingBatchId === batch.batchId;
              return (
                <article
                  key={batch.batchId}
                  className="flex flex-col gap-3 rounded-[var(--oak-radius-md)] border border-[var(--oak-border-control-default)] bg-[var(--oak-surface-canvas)] p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-[13px] font-semibold text-[var(--oak-text-brand)]">
                      Lote {shortCode}
                      <span className="sr-only"> (ID completo: {batch.batchId})</span>
                    </span>
                    <StatusBadge tone={statusBadge.tone} label={statusBadge.label} />
                  </div>
                  <dl className="m-0 grid grid-cols-2 gap-x-3 gap-y-2 text-[14px]">
                    <div className="col-span-2">
                      <dt className="text-[12px] font-semibold text-[var(--oak-text-brand)]">
                        Fecha
                      </dt>
                      <dd className="m-0 text-[var(--oak-text-primary)]">
                        {formatBriefingTimestampMadrid(batch.createdAtUtc)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[12px] font-semibold text-[var(--oak-text-brand)]">
                        Proveedor
                      </dt>
                      <dd className="m-0 text-[var(--oak-text-primary)]">
                        {COMMUNICATIONS_PROVIDER_LABEL}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[12px] font-semibold text-[var(--oak-text-brand)]">
                        Total
                      </dt>
                      <dd className="m-0 font-semibold text-[var(--oak-text-primary)] tabular-nums">
                        {String(batch.totalRecipients)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[12px] font-semibold text-[var(--oak-text-brand)]">
                        Enviados
                      </dt>
                      <dd className="m-0 text-[var(--oak-text-primary)] tabular-nums">
                        {String(batch.sentCount)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[12px] font-semibold text-[var(--oak-text-brand)]">
                        Pendientes
                      </dt>
                      <dd className="m-0 text-[var(--oak-text-primary)] tabular-nums">
                        {String(batch.pendingCount)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[12px] font-semibold text-[var(--oak-text-brand)]">
                        Fallidos
                      </dt>
                      <dd className="m-0 text-[var(--oak-text-primary)] tabular-nums">
                        {String(batch.failedCount)}
                      </dd>
                    </div>
                  </dl>
                  {canRetry ? (
                    <div className="pt-1">
                      <Button
                        variant="secondary"
                        fullWidth
                        disabled={!retryable}
                        disabledReason={
                          !retryable
                            ? "Sin envíos pendientes ni fallidos para reintentar."
                            : undefined
                        }
                        loading={isBusy}
                        loadingLabel="Reintentando..."
                        leadingIcon="action-retry"
                        aria-label={`Reintentar envíos fallidos del lote ${shortCode}`}
                        onClick={() => {
                          void handleRetryBatch(batch.batchId);
                        }}
                      >
                        Reintentar envíos fallidos
                      </Button>
                    </div>
                  ) : null}
                </article>
              );
            })}
          </div>

          {totalPages > 1 ? (
            <nav
              aria-label="Paginación del historial de lotes"
              className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--oak-border-divider-decorative)] pt-4"
            >
              <p className="m-0 text-[14px] text-[var(--oak-text-primary)]">
                Página {String(pagina)} de {String(totalPages)}
              </p>
              <div className="flex flex-wrap items-center gap-2">
                {pagina > 1 ? (
                  <OakLink
                    href={buildCommunicationsHref(eventId, pagina - 1)}
                    variant="nav"
                    surface="light"
                    icon="action-chevron-left"
                  >
                    Anterior
                  </OakLink>
                ) : null}
                {pagina < totalPages ? (
                  <OakLink
                    href={buildCommunicationsHref(eventId, pagina + 1)}
                    variant="nav"
                    surface="light"
                    icon="action-chevron-right"
                  >
                    Siguiente
                  </OakLink>
                ) : null}
              </div>
            </nav>
          ) : null}
        </>
      )}
    </section>
  );
}
