import type { EventStatus } from "@/modules/catalog/domain/catalog";
import {
  eventInvalidStateTransitionError,
  eventTerminalStateImmutableError,
  eventUnpublishHasActiveOrConfirmedRegistrationsError,
} from "./organizer-ops-errors";

export type EventLifecycleTargetStatus = Exclude<EventStatus, "COMPLETED">;

export type EventLifecycleAuditAction =
  "EVENT_PUBLISHED" | "EVENT_UNPUBLISHED_TO_DRAFT" | "EVENT_CLOSED" | "EVENT_CANCELLED";

export interface UnpublishModalityGuardInput {
  readonly reservedCount: number;
}

export interface CancelEventAuditMetadataInput {
  readonly previousStatus: EventStatus;
  readonly confirmedCountAtCancel: number;
  readonly pendingPaymentCountAtCancel: number;
  readonly reasonLength: number;
}

export function isTerminalEventStatus(status: EventStatus): boolean {
  return status === "CANCELLED" || status === "COMPLETED";
}

export function assertEventLifecycleTransition(
  currentStatus: EventStatus,
  targetStatus: EventLifecycleTargetStatus,
): void {
  if (isTerminalEventStatus(currentStatus)) {
    throw eventTerminalStateImmutableError();
  }

  let allowed = false;
  switch (targetStatus) {
    case "PUBLISHED":
      allowed = currentStatus === "DRAFT";
      break;
    case "DRAFT":
      allowed = currentStatus === "PUBLISHED";
      break;
    case "CLOSED":
      allowed = currentStatus === "PUBLISHED";
      break;
    case "CANCELLED":
      allowed =
        currentStatus === "DRAFT" || currentStatus === "PUBLISHED" || currentStatus === "CLOSED";
      break;
  }

  if (!allowed) {
    throw eventInvalidStateTransitionError(currentStatus, targetStatus);
  }
}

export function assertEventCanUnpublish(
  modalities: readonly UnpublishModalityGuardInput[],
  activeOrConfirmedCount: number,
): void {
  const hasReservedSpots = modalities.some((modality) => modality.reservedCount > 0);
  if (hasReservedSpots || activeOrConfirmedCount > 0) {
    throw eventUnpublishHasActiveOrConfirmedRegistrationsError();
  }
}

export function buildLifecycleTransitionAuditMetadata(
  fromStatus: EventStatus,
  toStatus: "PUBLISHED" | "DRAFT" | "CLOSED",
): Record<string, unknown> {
  return {
    from_status: fromStatus,
    to_status: toStatus,
  };
}

export function buildCancelEventAuditMetadata(
  input: CancelEventAuditMetadataInput,
): Record<string, unknown> {
  return {
    from_status: input.previousStatus,
    to_status: "CANCELLED",
    confirmedCountAtCancel: input.confirmedCountAtCancel,
    pendingPaymentCountAtCancel: input.pendingPaymentCountAtCancel,
    refundsPendingExternalReconciliation:
      input.confirmedCountAtCancel > 0 || input.pendingPaymentCountAtCancel > 0,
    reasonLength: input.reasonLength,
  };
}
