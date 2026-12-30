/**
 * Pure domain policy for durable server-side checkout outcome (UC-PAY-02 / P4-006).
 * ZERO imports from stripe, DB drivers, framework packages or environment modules.
 */
import type { RegistrationStatus } from "@/modules/registration/domain/registration";

export const PAYMENT_STATUSES = [
  "CREATED",
  "REQUIRES_ACTION",
  "SUCCEEDED",
  "FAILED",
  "REFUNDED",
] as const;

export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const CHECKOUT_OUTCOME_COMMUNICATION_STATUSES = [
  "NONE",
  "PENDING",
  "SENT",
  "FAILED",
] as const;

export type CheckoutOutcomeCommunicationStatus =
  (typeof CHECKOUT_OUTCOME_COMMUNICATION_STATUSES)[number];

export interface CheckoutOutcomeEvaluationInput {
  readonly registrationStatus: RegistrationStatus;
  readonly paymentStatus: PaymentStatus | null;
  readonly totalCents: number;
  readonly reservedUntilUtc: string | null;
  readonly eventOpenForRetry: boolean;
  readonly nowUtc: Date;
}

export interface CheckoutOutcomeEvaluation {
  readonly canRetryPayment: boolean;
  readonly userStatusMessageEs: string;
}

export function normalizeOutcomeCommunicationStatus(
  rawStatus: string | null | undefined,
): CheckoutOutcomeCommunicationStatus {
  if (rawStatus === "PENDING" || rawStatus === "SENT" || rawStatus === "FAILED") {
    return rawStatus;
  }
  return "NONE";
}

export function evaluateCheckoutOutcome(
  input: CheckoutOutcomeEvaluationInput,
): CheckoutOutcomeEvaluation {
  const { registrationStatus, paymentStatus, totalCents, reservedUntilUtc, eventOpenForRetry } =
    input;

  if (registrationStatus === "CONFIRMED") {
    if (paymentStatus === "SUCCEEDED") {
      return {
        canRetryPayment: false,
        userStatusMessageEs:
          "Tu inscripción está confirmada y el pago se ha registrado correctamente.",
      };
    }
    if (totalCents === 0) {
      return {
        canRetryPayment: false,
        userStatusMessageEs: "Tu inscripción gratuita está confirmada.",
      };
    }
    return {
      canRetryPayment: false,
      userStatusMessageEs: "Tu inscripción está confirmada.",
    };
  }

  if (registrationStatus === "REFUNDED") {
    return {
      canRetryPayment: false,
      userStatusMessageEs: "Tu inscripción ha sido reembolsada.",
    };
  }

  if (registrationStatus === "CANCELLED") {
    return {
      canRetryPayment: false,
      userStatusMessageEs: "Esta inscripción ha sido cancelada.",
    };
  }

  if (
    paymentStatus === "SUCCEEDED" ||
    paymentStatus === "REFUNDED" ||
    paymentStatus === "REQUIRES_ACTION"
  ) {
    return {
      canRetryPayment: false,
      userStatusMessageEs:
        paymentStatus === "REQUIRES_ACTION"
          ? "Tu pago está pendiente de validación adicional en la pasarela."
          : "Estamos terminando de actualizar el estado de tu inscripción.",
    };
  }

  if (registrationStatus === "PENDING_PAYMENT") {
    const isHoldExpired =
      reservedUntilUtc !== null && Date.parse(reservedUntilUtc) <= input.nowUtc.getTime();
    const canRetryPayment = totalCents > 0 && eventOpenForRetry;
    return {
      canRetryPayment,
      userStatusMessageEs: isHoldExpired
        ? "El plazo de reserva temporal ha expirado. Puedes volver a intentarlo si quedan plazas disponibles."
        : "Estamos esperando la confirmación del pago desde la pasarela. El estado se actualizará automáticamente.",
    };
  }

  // DRAFT
  const canRetryPayment = totalCents > 0 && eventOpenForRetry;
  return {
    canRetryPayment,
    userStatusMessageEs:
      paymentStatus === "FAILED"
        ? "El último intento de pago no se completó. Tu borrador sigue guardado y puedes reintentar el pago."
        : "Tu inscripción sigue en borrador y aún no se ha confirmado el pago.",
  };
}
