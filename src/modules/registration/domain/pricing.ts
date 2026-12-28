import { CURRENCY_EUR, isValidStrictUtcTimestamp } from "./registration";

export interface PricingTierCandidate {
  readonly id: string;
  readonly amountCents: number;
  readonly managementFeeCents: number;
  readonly totalCents: number;
  readonly currency: string;
  readonly validFromUtc: string;
  readonly validUntilUtc: string;
  readonly maxQuantity: number;
  readonly remainingQuantity: number;
}

export interface PricingBreakdown {
  readonly priceTierId: string;
  readonly unitAmountCents: number;
  readonly feeCents: number;
  readonly totalCents: number;
  readonly currency: typeof CURRENCY_EUR;
  readonly isFree: boolean;
}

export type MoneyMinorInput =
  | {
      readonly unitAmountCents: number;
      readonly feeCents: number;
      readonly totalCents: number;
      readonly currency: string;
    }
  | {
      readonly amountCents: number;
      readonly managementFeeCents: number;
      readonly totalCents: number;
      readonly currency: string;
    };

export function assertValidNonNegativeSafeInt(value: number, fieldName: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
    throw new RangeError(`${fieldName} must be a non-negative safe integer.`);
  }
  return value;
}

function normalizeMoneyInput(input: MoneyMinorInput): {
  readonly unitAmountCents: number;
  readonly feeCents: number;
  readonly totalCents: number;
  readonly currency: string;
} {
  if ("unitAmountCents" in input) {
    return {
      unitAmountCents: input.unitAmountCents,
      feeCents: input.feeCents,
      totalCents: input.totalCents,
      currency: input.currency,
    };
  }
  return {
    unitAmountCents: input.amountCents,
    feeCents: input.managementFeeCents,
    totalCents: input.totalCents,
    currency: input.currency,
  };
}

export function assertValidEurMoneyBreakdown(input: MoneyMinorInput): {
  readonly unitAmountCents: number;
  readonly feeCents: number;
  readonly totalCents: number;
  readonly currency: typeof CURRENCY_EUR;
} {
  const normalized = normalizeMoneyInput(input);
  const unitAmountCents = assertValidNonNegativeSafeInt(normalized.unitAmountCents, "amountCents");
  const feeCents = assertValidNonNegativeSafeInt(normalized.feeCents, "managementFeeCents");
  const totalCents = assertValidNonNegativeSafeInt(normalized.totalCents, "totalCents");

  if (normalized.currency !== CURRENCY_EUR) {
    throw new RangeError(`currency must be '${CURRENCY_EUR}'.`);
  }
  if (!Number.isSafeInteger(unitAmountCents + feeCents)) {
    throw new RangeError("amountCents + managementFeeCents exceeds safe integer range.");
  }
  if (unitAmountCents + feeCents !== totalCents) {
    throw new RangeError("totalCents must equal amountCents + managementFeeCents.");
  }

  return {
    unitAmountCents,
    feeCents,
    totalCents,
    currency: CURRENCY_EUR,
  };
}

export function isFreeTier(tierOrMoney: MoneyMinorInput): boolean {
  const valid = assertValidEurMoneyBreakdown(tierOrMoney);
  return valid.totalCents === 0;
}

export function recomputePricingBreakdown(tier: {
  readonly id: string;
  readonly amountCents: number;
  readonly managementFeeCents: number;
  readonly totalCents: number;
  readonly currency: string;
}): PricingBreakdown {
  const normalizedId = tier.id.trim().toLowerCase();
  if (normalizedId.length === 0) {
    throw new RangeError("priceTier.id must be a non-empty string.");
  }
  const money = assertValidEurMoneyBreakdown(tier);
  return {
    priceTierId: normalizedId,
    unitAmountCents: money.unitAmountCents,
    feeCents: money.feeCents,
    totalCents: money.totalCents,
    currency: money.currency,
    isFree: money.totalCents === 0,
  };
}

export function isPriceTierValidCandidate(tier: PricingTierCandidate, nowUtcMs: number): boolean {
  if (tier.id.trim().length === 0 || tier.currency !== CURRENCY_EUR) {
    return false;
  }
  if (
    !Number.isSafeInteger(tier.amountCents) ||
    tier.amountCents < 0 ||
    !Number.isSafeInteger(tier.managementFeeCents) ||
    tier.managementFeeCents < 0 ||
    !Number.isSafeInteger(tier.totalCents) ||
    tier.totalCents < 0 ||
    !Number.isSafeInteger(tier.amountCents + tier.managementFeeCents) ||
    tier.amountCents + tier.managementFeeCents !== tier.totalCents
  ) {
    return false;
  }
  if (!Number.isSafeInteger(tier.maxQuantity) || tier.maxQuantity < 1) {
    return false;
  }
  if (
    !Number.isSafeInteger(tier.remainingQuantity) ||
    tier.remainingQuantity <= 0 ||
    tier.remainingQuantity > tier.maxQuantity
  ) {
    return false;
  }
  if (
    !isValidStrictUtcTimestamp(tier.validFromUtc) ||
    !isValidStrictUtcTimestamp(tier.validUntilUtc)
  ) {
    return false;
  }
  const fromMs = Date.parse(tier.validFromUtc);
  const untilMs = Date.parse(tier.validUntilUtc);
  if (fromMs > untilMs) {
    return false;
  }
  return fromMs <= nowUtcMs && nowUtcMs <= untilMs;
}

export function compareActivePriceTiers(a: PricingTierCandidate, b: PricingTierCandidate): number {
  if (a.totalCents !== b.totalCents) {
    return a.totalCents - b.totalCents;
  }
  const fromDiff = Date.parse(a.validFromUtc) - Date.parse(b.validFromUtc);
  if (fromDiff !== 0) {
    return fromDiff;
  }
  const aId = a.id.toLowerCase();
  const bId = b.id.toLowerCase();
  if (aId < bId) {
    return -1;
  }
  if (aId > bId) {
    return 1;
  }
  return 0;
}

export function selectBestActivePriceTier(
  tiers: readonly PricingTierCandidate[],
  nowUtc: Date,
): PricingTierCandidate | null {
  const nowUtcMs = nowUtc.getTime();
  if (Number.isNaN(nowUtcMs)) {
    throw new RangeError("nowUtc must be a valid Date.");
  }

  const [first, ...rest] = tiers.filter((tier) => isPriceTierValidCandidate(tier, nowUtcMs));
  if (!first) {
    return null;
  }

  let best = first;
  for (const candidate of rest) {
    if (compareActivePriceTiers(candidate, best) < 0) {
      best = candidate;
    }
  }
  return best;
}
