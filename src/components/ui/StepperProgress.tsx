import { OakIcon } from "@/components/icons/OakIcons";
import { OakLink } from "@/components/ui/OakLink";

export type StepStatus = "completed" | "current" | "upcoming" | "error";

export interface StepItem {
  id: string;
  label: string;
  status: StepStatus;
  href?: string;
}

export interface StepperProgressProps {
  steps: readonly StepItem[];
  ariaLabel?: string;
  className?: string;
}

function getStepPrefix(status: StepStatus): string {
  switch (status) {
    case "completed":
      return "Completado:";
    case "current":
      return "Paso actual:";
    case "upcoming":
      return "Pendiente:";
    case "error":
      return "Con errores:";
  }
}

function getStepCardClass(status: StepStatus): string {
  switch (status) {
    case "completed":
      return "border-2 border-[var(--oak-border-control-strong)] bg-[var(--oak-progress-bg)] text-[var(--oak-progress-fg)]";
    case "current":
      return "oak-on-dark border-2 border-[var(--oak-border-control-strong)] bg-[var(--oak-surface-brand)] text-[var(--oak-text-inverse)]";
    case "upcoming":
      return "border border-dashed border-[var(--oak-status-disabled-border-on-light)] bg-[var(--oak-surface-raised)] text-[var(--oak-text-secondary)]";
    case "error":
      return "border-2 border-[var(--oak-status-danger-border-on-light)] bg-[var(--oak-status-danger-surface-light)] text-[var(--oak-status-danger-fg-on-light)]";
  }
}

/**
 * 4-stage registration stepper (F-09) with 320px compact summary bar and sequential guard semantics.
 */
export function StepperProgress({
  steps,
  ariaLabel = "Etapas de la inscripción",
  className,
}: StepperProgressProps) {
  if (steps.length === 0) {
    return null;
  }

  const currentIdx = Math.max(
    0,
    steps.findIndex((s) => s.status === "current"),
  );
  const currentStep = steps.at(currentIdx) ?? steps[0];
  const progressPercent = Math.round(((currentIdx + 1) / steps.length) * 100);

  return (
    <nav
      aria-label={ariaLabel}
      className={className ? `flex flex-col gap-3 ${className}` : "flex flex-col gap-3"}
    >
      {currentStep ? (
        <div className="flex flex-col gap-2 rounded-[var(--oak-radius-md)] border-2 border-[var(--oak-border-control-default)] bg-[var(--oak-surface-raised)] p-3 md:hidden">
          <p className="m-0 text-[14px] font-semibold text-[var(--oak-text-brand)]">
            Paso {currentIdx + 1} de {steps.length} · {currentStep.label}
          </p>
          <div
            role="progressbar"
            aria-label={ariaLabel}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={progressPercent}
            className="h-2.5 w-full overflow-hidden rounded-[var(--oak-radius-full)] border-2 border-[var(--oak-border-control-strong)] bg-[var(--oak-surface-raised)]"
          >
            <div
              className="h-full bg-[var(--oak-progress-bg)]"
              style={{ width: `${String(progressPercent)}%` }}
            />
          </div>
        </div>
      ) : null}

      <ol className="m-0 grid list-none grid-cols-1 gap-2 p-0 md:grid-cols-4">
        {steps.map((step, idx) => {
          const prefix = getStepPrefix(step.status);
          const canNavigateBack = step.status === "completed" && Boolean(step.href);
          const content = (
            <span className="flex items-center gap-2 text-[14px] font-semibold">
              {step.status === "completed" ? (
                <OakIcon name="status-success" size={16} />
              ) : step.status === "error" ? (
                <OakIcon name="status-danger" size={16} />
              ) : (
                <span
                  aria-hidden="true"
                  className="inline-flex h-5 w-5 items-center justify-center rounded-full border border-current text-[12px]"
                >
                  {idx + 1}
                </span>
              )}
              <span className="sr-only">{prefix}</span>
              <span>{step.label}</span>
            </span>
          );

          return (
            <li
              key={step.id}
              aria-current={step.status === "current" ? "step" : undefined}
              className={[
                "flex min-h-[48px] items-center rounded-[var(--oak-radius-md)] px-3 py-2",
                getStepCardClass(step.status),
              ].join(" ")}
            >
              {canNavigateBack && step.href ? (
                <OakLink
                  href={step.href}
                  variant="inline"
                  className="min-h-[48px] w-full text-inherit"
                >
                  {content}
                </OakLink>
              ) : (
                content
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
