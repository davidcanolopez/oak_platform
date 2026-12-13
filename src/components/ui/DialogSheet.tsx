"use client";

import { Dialog } from "radix-ui";
import type { ReactNode } from "react";
import { IconButton } from "@/components/ui/Button";

export interface DialogSheetProps {
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  trigger?: ReactNode;
  title: string;
  description?: string;
  variant?: "modal" | "sheet";
  closeLabel?: string;
  footer?: ReactNode;
  children: ReactNode;
  className?: string;
}

/**
 * Accessible modal dialog and mobile bottom sheet (F-10) using Radix Dialog focus trap & Escape restore.
 */
export function DialogSheet({
  open,
  defaultOpen,
  onOpenChange,
  trigger,
  title,
  description,
  variant = "modal",
  closeLabel = "Cerrar ventana",
  footer,
  children,
  className,
}: DialogSheetProps) {
  const positionClass =
    variant === "sheet"
      ? "inset-x-0 bottom-0 max-h-[85dvh] w-full rounded-t-[var(--oak-radius-xl)] border-b-0 sm:inset-auto sm:top-1/2 sm:left-1/2 sm:max-w-lg sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-[var(--oak-radius-xl)] sm:border-b-2"
      : "top-1/2 left-1/2 max-h-[85dvh] w-[calc(100%-2rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 rounded-[var(--oak-radius-xl)]";

  return (
    <Dialog.Root open={open} defaultOpen={defaultOpen} onOpenChange={onOpenChange}>
      {trigger ? <Dialog.Trigger asChild>{trigger}</Dialog.Trigger> : null}
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[var(--oak-z-overlay)] bg-[var(--oak-surface-backdrop)]" />
        <Dialog.Content
          aria-describedby={description ? undefined : undefined}
          className={[
            "fixed z-[var(--oak-z-modal)] flex flex-col overflow-hidden border-2 border-[var(--oak-border-control-strong)] bg-[var(--oak-surface-raised)] text-[var(--oak-text-primary)] shadow-[var(--oak-elevation-lg)]",
            positionClass,
            className ?? "",
          ]
            .filter(Boolean)
            .join(" ")}
        >
          <div className="flex items-start justify-between gap-3 border-b border-[var(--oak-border-divider-decorative)] px-5 py-4">
            <div className="flex flex-col gap-1">
              <Dialog.Title className="oak-font-display m-0 text-[20px] leading-[1.25] font-semibold text-[var(--oak-text-brand)]">
                {title}
              </Dialog.Title>
              {description ? (
                <Dialog.Description className="m-0 text-[14px] leading-[1.45] text-[var(--oak-text-secondary)]">
                  {description}
                </Dialog.Description>
              ) : (
                <Dialog.Description className="sr-only">{title}</Dialog.Description>
              )}
            </div>
            <Dialog.Close asChild>
              <IconButton icon="action-close" aria-label={closeLabel} />
            </Dialog.Close>
          </div>

          <div className="flex-1 overflow-y-auto px-5 py-4">{children}</div>

          {footer ? (
            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[var(--oak-border-divider-decorative)] bg-[var(--oak-surface-raised)] px-5 py-3">
              {footer}
            </div>
          ) : null}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
