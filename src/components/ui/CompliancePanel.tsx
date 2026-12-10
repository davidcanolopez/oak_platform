"use client";

import { OakIcon } from "@/components/icons/OakIcons";
import { Button } from "@/components/ui/Button";
import { CheckboxField } from "@/components/ui/FormFields";
import { OakLink } from "@/components/ui/OakLink";
import { ProgressBar } from "@/components/ui/SkeletonBlock";
import { StatusBadge } from "@/components/ui/StatusBadge";

export interface ChecklistRequirement {
  id: string;
  label: string;
  satisfied: boolean;
  detail?: string;
}

export interface PublicationChecklistPanelProps {
  requirements: readonly ChecklistRequirement[];
  canPublish: boolean;
  readOnly?: boolean;
  publishing?: boolean;
  onPublish?: () => void;
  className?: string;
}

/**
 * Organizer publication readiness panel (F-16) enforcing server checklist and ORG_VIEWER read-only guard.
 */
export function PublicationChecklistPanel({
  requirements,
  canPublish,
  readOnly = false,
  publishing = false,
  onPublish,
  className,
}: PublicationChecklistPanelProps) {
  const completedCount = requirements.filter((r) => r.satisfied).length;
  const allComplete =
    requirements.length > 0 && completedCount === requirements.length && canPublish;

  return (
    <section
      aria-label="Requisitos de publicación del evento"
      className={[
        "flex flex-col gap-4 rounded-[var(--oak-radius-lg)] border-2 border-[var(--oak-border-control-default)] bg-[var(--oak-surface-raised)] p-5 shadow-[var(--oak-elevation-sm)]",
        className ?? "",
      ]
        .filter(Boolean)
        .join(" ")}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="oak-font-display m-0 text-[20px] leading-[1.25] font-semibold text-[var(--oak-text-brand)]">
          Lista de verificación para publicar
        </h2>
        <StatusBadge
          tone={allComplete ? "success" : "warning"}
          label={`${String(completedCount)} de ${String(requirements.length)} requisitos listos`}
        />
      </div>

      <ProgressBar
        label="Completitud del evento"
        value={completedCount}
        max={Math.max(1, requirements.length)}
      />

      <ul className="m-0 flex list-none flex-col gap-2 p-0">
        {requirements.map((item) => (
          <li
            key={item.id}
            className="flex items-start justify-between gap-3 border-b border-[var(--oak-border-divider-decorative)] py-2 last:border-b-0"
          >
            <div className="flex items-start gap-2 text-[14px]">
              <OakIcon
                name={item.satisfied ? "status-success" : "status-warning"}
                size={16}
                className={
                  item.satisfied
                    ? "mt-0.5 text-[var(--oak-status-success-fg-on-light)]"
                    : "mt-0.5 text-[var(--oak-status-warning-fg-on-light)]"
                }
              />
              <div>
                <p className="m-0 font-semibold text-[var(--oak-text-primary)]">{item.label}</p>
                {item.detail ? (
                  <p className="m-0 text-[var(--oak-text-secondary)]">{item.detail}</p>
                ) : null}
              </div>
            </div>
            <StatusBadge
              tone={item.satisfied ? "success" : "warning"}
              label={item.satisfied ? "Completo" : "Pendiente"}
            />
          </li>
        ))}
      </ul>

      {readOnly ? (
        <StatusBadge tone="disabled" label="Solo lectura: tu rol no permite publicar eventos" />
      ) : onPublish ? (
        <Button
          variant="primary"
          disabled={!allComplete}
          disabledReason={
            allComplete
              ? undefined
              : "Completa todos los requisitos pendientes antes de publicar el evento."
          }
          loading={publishing}
          loadingLabel="Publicando evento..."
          onClick={onPublish}
        >
          Publicar evento
        </Button>
      ) : null}
    </section>
  );
}

export interface ConsentItem {
  id: string;
  consentType: string;
  consentVersion: string;
  label: string;
  policyHref?: string;
  policyLinkLabel?: string;
  required: boolean;
  checked: boolean;
  error?: string;
}

export interface ConsentCheckboxBlockProps {
  items: readonly ConsentItem[];
  onToggle: (id: string, checked: boolean) => void;
  className?: string;
}

/**
 * Append-only GDPR consent block (F-16) showing policy link before unprechecked checkbox.
 */
export function ConsentCheckboxBlock({ items, onToggle, className }: ConsentCheckboxBlockProps) {
  return (
    <section
      aria-label="Consentimientos y privacidad"
      className={[
        "flex flex-col gap-3 rounded-[var(--oak-radius-lg)] border-2 border-[var(--oak-border-control-default)] bg-[var(--oak-surface-raised)] p-5",
        className ?? "",
      ]
        .filter(Boolean)
        .join(" ")}
    >
      <h2 className="oak-font-display m-0 text-[20px] leading-[1.25] font-semibold text-[var(--oak-text-brand)]">
        Consentimientos explícitos
      </h2>
      <div className="flex flex-col gap-3">
        {items.map((item) => (
          <div
            key={item.id}
            className="flex flex-col gap-1.5 border-b border-[var(--oak-border-divider-decorative)] pb-3 last:border-b-0 last:pb-0"
          >
            {item.policyHref ? (
              <p className="m-0 text-[14px] text-[var(--oak-text-secondary)]">
                Versión {item.consentVersion} ·{" "}
                <OakLink href={item.policyHref} variant="inline">
                  {item.policyLinkLabel ?? "Leer condiciones completas"}
                </OakLink>
              </p>
            ) : (
              <p className="m-0 text-[14px] text-[var(--oak-text-secondary)]">
                Versión {item.consentVersion}
              </p>
            )}
            <CheckboxField
              id={item.id}
              label={item.label}
              required={item.required}
              optionalLabel={!item.required}
              checked={item.checked}
              error={item.error}
              onChange={(event) => onToggle(item.id, event.target.checked)}
            />
          </div>
        ))}
      </div>
    </section>
  );
}
