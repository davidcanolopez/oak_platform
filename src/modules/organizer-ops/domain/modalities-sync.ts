import type { EventLevel } from "@/modules/catalog/domain/catalog";
import type { ModalityInput, PriceTierInput } from "@/shared/contracts/organizer-ops";
import { computePriceTierTotalCents, CURRENCY_EUR } from "./organizer-events";
import {
  eventEditIncompatibleWithRegistrationsError,
  eventModalityNotFoundError,
  eventPriceTierNotFoundError,
  organizerOpsValidationError,
  type OrganizerOpsFieldError,
} from "./organizer-ops-errors";

export interface ExistingModalityState {
  readonly id: string;
  readonly name: string;
  readonly distanceMeters: number;
  readonly elevationGainMeters: number;
  readonly level: EventLevel;
  readonly timeLimitMinutes: number;
  readonly capacityLimit: number;
  readonly reservedCount: number;
}

export interface ExistingPriceTierState {
  readonly id: string;
  readonly eventModalityId: string;
  readonly label: string;
  readonly amountCents: number;
  readonly managementFeeCents: number;
  readonly totalCents: number;
  readonly currency: typeof CURRENCY_EUR;
  readonly validFromUtc: string;
  readonly validUntilUtc: string;
  readonly maxQuantity: number;
}

export interface PlannedPriceTierCreate {
  readonly input: PriceTierInput;
  readonly totalCents: number;
}

export interface PlannedPriceTierUpdate {
  readonly existing: ExistingPriceTierState;
  readonly input: PriceTierInput;
  readonly totalCents: number;
}

export interface PlannedModalityUpdate {
  readonly existing: ExistingModalityState;
  readonly input: ModalityInput;
  readonly priceTiersToCreate: readonly PlannedPriceTierCreate[];
  readonly priceTiersToUpdate: readonly PlannedPriceTierUpdate[];
  readonly priceTiersToDeleteIds: readonly string[];
}

export interface PlannedModalityCreate {
  readonly input: ModalityInput;
  readonly priceTiers: readonly PlannedPriceTierCreate[];
}

export interface ModalitiesSyncPlan {
  readonly modalitiesToDeleteIds: readonly string[];
  readonly modalitiesToUpdate: readonly PlannedModalityUpdate[];
  readonly modalitiesToCreate: readonly PlannedModalityCreate[];
  readonly totalCapacityBefore: number;
  readonly totalCapacityAfter: number;
}

export interface PlanModalitiesSyncInput {
  readonly existingModalities: readonly ExistingModalityState[];
  readonly existingPriceTiers: readonly ExistingPriceTierState[];
  readonly activeRegistrationCountsByModality: ReadonlyMap<string, number>;
  readonly activeRegistrationCountsByTier: ReadonlyMap<string, number>;
  readonly incomingModalities: readonly ModalityInput[];
}

export function requireValidPriceTierTotalCents(
  amountCents: number,
  managementFeeCents: number,
  field = "priceTiers",
): number {
  const totalCents = computePriceTierTotalCents(amountCents, managementFeeCents);
  if (totalCents === null) {
    throw organizerOpsValidationError([
      {
        field,
        code: "INVALID_AMOUNT_RANGE",
        messageKey: "oak.errors.fields.invalid",
        userMessageEs: "El importe total de la tarifa no es válido.",
      },
    ]);
  }
  return totalCents;
}

export function planModalitiesAndTiersSync(input: PlanModalitiesSyncInput): ModalitiesSyncPlan {
  const existingModalitiesById = new Map<string, ExistingModalityState>();
  let totalCapacityBefore = 0;
  for (const modality of input.existingModalities) {
    existingModalitiesById.set(modality.id.toLowerCase(), modality);
    totalCapacityBefore += modality.capacityLimit;
  }

  const existingTiersById = new Map<string, ExistingPriceTierState>();
  const existingTiersByModality = new Map<string, ExistingPriceTierState[]>();
  for (const tier of input.existingPriceTiers) {
    const modKey = tier.eventModalityId.toLowerCase();
    existingTiersById.set(tier.id.toLowerCase(), tier);
    const list = existingTiersByModality.get(modKey);
    if (list) {
      list.push(tier);
    } else {
      existingTiersByModality.set(modKey, [tier]);
    }
  }

  const keptModalityIds = new Set<string>();
  const modalitiesToUpdate: PlannedModalityUpdate[] = [];
  const modalitiesToCreate: PlannedModalityCreate[] = [];
  let totalCapacityAfter = 0;

  input.incomingModalities.forEach((incomingMod, modIndex) => {
    totalCapacityAfter += incomingMod.capacityLimit;

    if (incomingMod.id === undefined) {
      const priceTiers: PlannedPriceTierCreate[] = incomingMod.priceTiers.map((tier, tierIndex) => {
        if (tier.id !== undefined) {
          throw eventPriceTierNotFoundError(`modalities.${modIndex}.priceTiers.${tierIndex}.id`);
        }
        return {
          input: tier,
          totalCents: requireValidPriceTierTotalCents(
            tier.amountCents,
            tier.managementFeeCents,
            `modalities.${modIndex}.priceTiers.${tierIndex}.managementFeeCents`,
          ),
        };
      });
      modalitiesToCreate.push({ input: incomingMod, priceTiers });
      return;
    }

    const modIdKey = incomingMod.id.toLowerCase();
    const existingMod = existingModalitiesById.get(modIdKey);
    if (!existingMod) {
      throw eventModalityNotFoundError(`modalities.${modIndex}.id`);
    }
    keptModalityIds.add(modIdKey);

    const activeModCount = input.activeRegistrationCountsByModality.get(existingMod.id) ?? 0;
    const protectedSpots = Math.max(existingMod.reservedCount, activeModCount);
    if (incomingMod.capacityLimit < protectedSpots) {
      throw eventEditIncompatibleWithRegistrationsError(
        `No puedes reducir el cupo de la modalidad por debajo de las ${String(protectedSpots)} plazas ya reservadas.`,
        [
          {
            field: `modalities.${modIndex}.capacityLimit`,
            code: "CAPACITY_BELOW_RESERVED",
            messageKey: "oak.errors.fields.capacityBelowReserved",
            userMessageEs: `El cupo mínimo permitido es ${String(protectedSpots)}.`,
          },
        ],
      );
    }

    const keptTierIds = new Set<string>();
    const priceTiersToCreate: PlannedPriceTierCreate[] = [];
    const priceTiersToUpdate: PlannedPriceTierUpdate[] = [];

    incomingMod.priceTiers.forEach((incomingTier, tierIndex) => {
      const tierFieldPrefix = `modalities.${modIndex}.priceTiers.${tierIndex}`;
      const totalCents = requireValidPriceTierTotalCents(
        incomingTier.amountCents,
        incomingTier.managementFeeCents,
        `${tierFieldPrefix}.managementFeeCents`,
      );

      if (incomingTier.id === undefined) {
        priceTiersToCreate.push({ input: incomingTier, totalCents });
        return;
      }

      const tierIdKey = incomingTier.id.toLowerCase();
      const existingTier = existingTiersById.get(tierIdKey);
      if (!existingTier || existingTier.eventModalityId.toLowerCase() !== modIdKey) {
        throw eventPriceTierNotFoundError(`${tierFieldPrefix}.id`);
      }
      keptTierIds.add(tierIdKey);

      const activeTierCount = input.activeRegistrationCountsByTier.get(existingTier.id) ?? 0;
      if (incomingTier.maxQuantity < activeTierCount) {
        throw eventEditIncompatibleWithRegistrationsError(
          `No puedes reducir el límite del tramo por debajo de las ${String(activeTierCount)} inscripciones activas o confirmadas.`,
          [
            {
              field: `${tierFieldPrefix}.maxQuantity`,
              code: "TIER_MAX_QUANTITY_BELOW_ACTIVE",
              messageKey: "oak.errors.fields.tierMaxQuantityBelowActive",
              userMessageEs: `El límite mínimo permitido para este tramo es ${String(activeTierCount)}.`,
            },
          ],
        );
      }

      if (activeTierCount > 0) {
        const immutablePriceErrors: OrganizerOpsFieldError[] = [];
        if (incomingTier.amountCents !== existingTier.amountCents) {
          immutablePriceErrors.push({
            field: `${tierFieldPrefix}.amountCents`,
            code: "TIER_PRICE_IMMUTABLE_WITH_REGISTRATIONS",
            messageKey: "oak.errors.fields.tierPriceImmutable",
            userMessageEs: "No se puede modificar el importe con inscripciones activas.",
          });
        }
        if (incomingTier.managementFeeCents !== existingTier.managementFeeCents) {
          immutablePriceErrors.push({
            field: `${tierFieldPrefix}.managementFeeCents`,
            code: "TIER_PRICE_IMMUTABLE_WITH_REGISTRATIONS",
            messageKey: "oak.errors.fields.tierPriceImmutable",
            userMessageEs:
              "No se pueden modificar los gastos de gestión con inscripciones activas.",
          });
        }
        if (incomingTier.currency !== existingTier.currency) {
          immutablePriceErrors.push({
            field: `${tierFieldPrefix}.currency`,
            code: "TIER_PRICE_IMMUTABLE_WITH_REGISTRATIONS",
            messageKey: "oak.errors.fields.tierPriceImmutable",
            userMessageEs: "No se puede modificar la moneda con inscripciones activas.",
          });
        }
        if (immutablePriceErrors.length > 0) {
          throw eventEditIncompatibleWithRegistrationsError(
            "No puedes modificar el importe, los gastos de gestión ni la moneda de un tramo con inscripciones activas o confirmadas.",
            immutablePriceErrors,
          );
        }
      }

      priceTiersToUpdate.push({ existing: existingTier, input: incomingTier, totalCents });
    });

    const existingModTiers = existingTiersByModality.get(modIdKey) ?? [];
    const priceTiersToDeleteIds: string[] = [];
    for (const existingTier of existingModTiers) {
      if (keptTierIds.has(existingTier.id.toLowerCase())) {
        continue;
      }
      const activeTierCount = input.activeRegistrationCountsByTier.get(existingTier.id) ?? 0;
      if (activeTierCount > 0) {
        throw eventEditIncompatibleWithRegistrationsError(
          "No puedes eliminar un tramo de precio que tiene inscripciones activas o confirmadas.",
          [
            {
              field: `modalities.${modIndex}.priceTiers`,
              code: "PRICE_TIER_HAS_ACTIVE_REGISTRATIONS",
              messageKey: "oak.errors.fields.priceTierHasActiveRegistrations",
              userMessageEs: "Este tramo cuenta con inscripciones activas o confirmadas.",
            },
          ],
        );
      }
      priceTiersToDeleteIds.push(existingTier.id);
    }

    modalitiesToUpdate.push({
      existing: existingMod,
      input: incomingMod,
      priceTiersToCreate,
      priceTiersToUpdate,
      priceTiersToDeleteIds,
    });
  });

  const modalitiesToDeleteIds: string[] = [];
  for (const existingMod of input.existingModalities) {
    if (keptModalityIds.has(existingMod.id.toLowerCase())) {
      continue;
    }
    const activeModCount = input.activeRegistrationCountsByModality.get(existingMod.id) ?? 0;
    if (existingMod.reservedCount > 0 || activeModCount > 0) {
      throw eventEditIncompatibleWithRegistrationsError(
        "No puedes eliminar una modalidad con plazas reservadas o inscripciones activas o confirmadas.",
        [
          {
            field: "modalities",
            code: "MODALITY_HAS_ACTIVE_REGISTRATIONS",
            messageKey: "oak.errors.fields.modalityHasActiveRegistrations",
            userMessageEs: "La modalidad cuenta con plazas reservadas o inscripciones activas.",
          },
        ],
      );
    }
    modalitiesToDeleteIds.push(existingMod.id);
  }

  return {
    modalitiesToDeleteIds,
    modalitiesToUpdate,
    modalitiesToCreate,
    totalCapacityBefore,
    totalCapacityAfter,
  };
}
