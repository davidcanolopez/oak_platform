"use client";

import { Button, CheckboxField, DialogSheet, InlineAlert, StatusBadge } from "@/components/ui";
import {
  COMMUNICATIONS_PREVIEW_TTL_MINUTES,
  COMMUNICATIONS_PROVIDER_LABEL,
  formatBriefingTimestampMadrid,
  type BriefingPreviewClient,
  type CommunicationsNotice,
} from "./communications-format";

export interface CommunicationsPreviewDialogProps {
  readonly open: boolean;
  readonly preview: BriefingPreviewClient;
  readonly remainingLabel: string;
  readonly isExpired: boolean;
  readonly needsRefresh: boolean;
  readonly confirmSend: boolean;
  readonly isSending: boolean;
  readonly isRegenerating: boolean;
  readonly dialogAlert: CommunicationsNotice | null;
  readonly onConfirmSendChange: (checked: boolean) => void;
  readonly onClose: () => void;
  readonly onConfirmSend: () => void;
  readonly onRegeneratePreview: () => void;
}

/**
 * Mandatory two-phase briefing preview and explicit confirmation dialog (C-P5COM-04).
 * Renders sanitized subject and body strictly as React plain text (zero raw HTML).
 */
export function CommunicationsPreviewDialog({
  open,
  preview,
  remainingLabel,
  isExpired,
  needsRefresh,
  confirmSend,
  isSending,
  isRegenerating,
  dialogAlert,
  onConfirmSendChange,
  onClose,
  onConfirmSend,
  onRegeneratePreview,
}: CommunicationsPreviewDialogProps) {
  const requiresRegeneration = isExpired || needsRefresh;

  return (
    <DialogSheet
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) {
          onClose();
        }
      }}
      variant="sheet"
      title="Confirmar envío de briefing"
      description="Revisa los destinatarios exactos y el contenido saneado antes de enviar al proveedor sandbox."
      closeLabel="Cerrar vista previa de briefing"
      footer={
        <div className="flex flex-wrap items-center justify-end gap-2">
          <Button variant="secondary" disabled={isSending} onClick={onClose}>
            Volver a editar
          </Button>
          {requiresRegeneration ? (
            <Button
              variant="primary"
              loading={isRegenerating}
              loadingLabel="Regenerando vista previa..."
              onClick={onRegeneratePreview}
            >
              Generar nueva vista previa
            </Button>
          ) : (
            <Button
              variant="primary"
              disabled={!confirmSend}
              disabledReason={
                !confirmSend
                  ? "Marca la casilla de confirmación explícita para habilitar el envío."
                  : undefined
              }
              loading={isSending}
              loadingLabel="Enviando briefing..."
              onClick={onConfirmSend}
            >
              Confirmar y enviar briefing
            </Button>
          )}
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge tone={isExpired ? "danger" : "info"} label={remainingLabel} />
          <StatusBadge tone="info" label={COMMUNICATIONS_PROVIDER_LABEL} />
        </div>

        {dialogAlert ? (
          <InlineAlert
            tone={dialogAlert.tone}
            title={dialogAlert.title}
            description={dialogAlert.description}
            liveMode="polite"
          />
        ) : null}

        {isExpired && !dialogAlert ? (
          <InlineAlert
            tone="warning"
            title="Vista previa caducada"
            description={`Esta vista previa superó los ${String(COMMUNICATIONS_PREVIEW_TTL_MINUTES)} minutos de validez. Genera una nueva para continuar.`}
            liveMode="polite"
          />
        ) : null}

        <dl className="m-0 grid grid-cols-1 gap-3 rounded-[var(--oak-radius-md)] border border-[var(--oak-border-control-default)] bg-[var(--oak-surface-canvas)] p-4 text-[14px] sm:grid-cols-2">
          <div>
            <dt className="text-[12px] font-semibold text-[var(--oak-text-brand)]">
              Destinatarios confirmados
            </dt>
            <dd className="m-0 text-[18px] font-bold text-[var(--oak-text-primary)] tabular-nums">
              {String(preview.recipientCount)}
            </dd>
          </div>
          <div>
            <dt className="text-[12px] font-semibold text-[var(--oak-text-brand)]">
              Caducidad de la vista previa
            </dt>
            <dd className="m-0 text-[var(--oak-text-primary)]">
              {formatBriefingTimestampMadrid(preview.expiresAtUtc)}
            </dd>
          </div>
          <div className="sm:col-span-2">
            <dt className="text-[12px] font-semibold text-[var(--oak-text-brand)]">
              Código de verificación (previewDigest)
            </dt>
            <dd className="m-0 font-mono text-[12px] break-all text-[var(--oak-text-primary)]">
              {preview.previewDigest}
            </dd>
          </div>
        </dl>

        <div className="flex flex-col gap-2 rounded-[var(--oak-radius-md)] border border-[var(--oak-border-control-strong)] bg-[var(--oak-surface-canvas)] p-4">
          <p className="m-0 text-[12px] font-semibold text-[var(--oak-text-brand)]">
            Asunto saneado
          </p>
          <p className="m-0 text-[15px] leading-[1.45] font-semibold break-words text-[var(--oak-text-primary)]">
            {preview.sanitizedSubject}
          </p>
          <p className="m-0 pt-2 text-[12px] font-semibold text-[var(--oak-text-brand)]">
            Mensaje en texto plano saneado
          </p>
          <p className="m-0 text-[14px] leading-[1.55] break-words whitespace-pre-wrap text-[var(--oak-text-primary)]">
            {preview.sanitizedBodyText}
          </p>
        </div>

        <CheckboxField
          id="briefing-confirm-send"
          checked={confirmSend}
          required
          disabled={isSending || requiresRegeneration}
          label={`Confirmo el envío inmediato a ${String(preview.recipientCount)} ${preview.recipientCount === 1 ? "destinatario confirmado" : "destinatarios confirmados"} en entorno sandbox.`}
          hint="El envío queda registrado en auditoría sin almacenar el cuerpo del mensaje ni la clave de idempotencia."
          onChange={(event) => onConfirmSendChange(event.target.checked)}
        />
      </div>
    </DialogSheet>
  );
}
