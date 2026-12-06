import { reasonDonorReserve } from './reasons';
import type { DecisionReason, DonorReserveRule, HourlyDemandEntry, ObservedLot } from './types';

export type ReserveMode = 'explicit-floor' | 'demand-plus-buffer';

export interface DonorReserveEvaluationInput {
  readonly facilityId: string;
  readonly medicineId: string;
  readonly donorLots: readonly ObservedLot[];
  readonly reserveRule?: DonorReserveRule;
  readonly hourlyDemand?: readonly HourlyDemandEntry[];
  readonly proposedTransfersByLot?: ReadonlyMap<string, number>;
  readonly defaultProtectionWindowHours?: number;
}

export interface DonorReserveEvaluation {
  readonly mode: ReserveMode;
  readonly feasible: boolean;
  readonly protectionWindowHours: number;
  readonly retainedFloorUnits: number;
  readonly minSurvivingUnitsInWindow: number;
  readonly unmetDonorDemandUnits: number;
  readonly reason: DecisionReason | null;
}

export interface MaxTransferableLotInput {
  readonly lotId: string;
  readonly facilityId: string;
  readonly medicineId: string;
  readonly donorLots: readonly ObservedLot[];
  readonly reserveRule?: DonorReserveRule;
  readonly hourlyDemand?: readonly HourlyDemandEntry[];
  readonly existingTransfersByLot?: ReadonlyMap<string, number>;
  readonly defaultProtectionWindowHours?: number;
}

export interface MaxTransferableResult {
  readonly maxTransferableUnits: number;
  readonly evaluation: DonorReserveEvaluation;
}

function getExplicitFloor(
  matchingLots: readonly ObservedLot[],
  reserveRule: DonorReserveRule | undefined,
): number | undefined {
  if (reserveRule !== undefined && reserveRule.minimumRetainedUnits !== undefined) {
    return reserveRule.minimumRetainedUnits;
  }
  let hasLotFloor = false;
  let totalLotFloor = 0;
  for (const lot of matchingLots) {
    if (lot.minimumRetainedUnits !== undefined) {
      hasLotFloor = true;
      totalLotFloor += lot.minimumRetainedUnits;
    }
  }
  return hasLotFloor ? totalLotFloor : undefined;
}

export function evaluateDonorReserve(input: DonorReserveEvaluationInput): DonorReserveEvaluation {
  const {
    facilityId,
    medicineId,
    donorLots,
    reserveRule,
    hourlyDemand = [],
    proposedTransfersByLot,
    defaultProtectionWindowHours = 0,
  } = input;

  const matchingLots = donorLots.filter(
    (lot) => lot.facilityId === facilityId && lot.medicineId === medicineId,
  );
  const protectionWindowHours =
    reserveRule !== undefined && reserveRule.protectionWindowHours !== undefined
      ? reserveRule.protectionWindowHours
      : defaultProtectionWindowHours;

  const explicitFloor = getExplicitFloor(matchingLots, reserveRule);

  const postTransferLots = matchingLots.map((lot) => {
    const uncommitted = Math.max(0, lot.observedTotalUnits - lot.committedUnits);
    const taken = proposedTransfersByLot !== undefined ? (proposedTransfersByLot.get(lot.lotId) ?? 0) : 0;
    return {
      lotId: lot.lotId,
      expiryHour: lot.expiryHour,
      units: Math.max(0, uncommitted - taken),
    };
  });

  if (explicitFloor !== undefined) {
    const checkEndHour = Math.max(1, protectionWindowHours);
    let minSurviving = Number.POSITIVE_INFINITY;
    for (let h = 0; h < checkEndHour; h++) {
      let survivingAtH = 0;
      for (const lot of postTransferLots) {
        if (lot.expiryHour > h) {
          survivingAtH += lot.units;
        }
      }
      if (survivingAtH < minSurviving) {
        minSurviving = survivingAtH;
      }
    }

    const feasible = minSurviving >= explicitFloor;
    return {
      mode: 'explicit-floor',
      feasible,
      protectionWindowHours,
      retainedFloorUnits: explicitFloor,
      minSurvivingUnitsInWindow: minSurviving,
      unmetDonorDemandUnits: 0,
      reason: feasible
        ? null
        : reasonDonorReserve({
            facilityId,
            medicineId,
            maxTransferableUnits: 0,
            retainedFloorUnits: explicitFloor,
            unmetDonorDemandUnits: 0,
          }),
    };
  }

  const bufferUnits =
    reserveRule !== undefined && reserveRule.bufferUnits !== undefined ? reserveRule.bufferUnits : 0;
  const demandByHour = new Array<number>(protectionWindowHours).fill(0);
  for (const entry of hourlyDemand) {
    if (
      entry.facilityId === facilityId &&
      entry.medicineId === medicineId &&
      entry.hour >= 0 &&
      entry.hour < protectionWindowHours
    ) {
      demandByHour[entry.hour] = demandByHour[entry.hour]! + entry.demandUnits;
    }
  }

  const fefoLots = [...postTransferLots].sort((a, b) => {
    const expCmp = a.expiryHour - b.expiryHour;
    return expCmp !== 0 ? expCmp : a.lotId.localeCompare(b.lotId);
  });

  let unmetDonorDemandUnits = 0;
  for (let h = 0; h < protectionWindowHours; h++) {
    let remainingDemand = demandByHour[h]!;
    for (const lot of fefoLots) {
      if (remainingDemand === 0) {
        break;
      }
      if (lot.expiryHour <= h || lot.units === 0) {
        continue;
      }
      const take = Math.min(remainingDemand, lot.units);
      lot.units -= take;
      remainingDemand -= take;
    }
    unmetDonorDemandUnits += remainingDemand;
  }

  let survivingEndUnits = 0;
  for (const lot of fefoLots) {
    if (lot.expiryHour > protectionWindowHours) {
      survivingEndUnits += lot.units;
    }
  }

  const feasible = unmetDonorDemandUnits === 0 && survivingEndUnits >= bufferUnits;
  return {
    mode: 'demand-plus-buffer',
    feasible,
    protectionWindowHours,
    retainedFloorUnits: bufferUnits,
    minSurvivingUnitsInWindow: survivingEndUnits,
    unmetDonorDemandUnits,
    reason: feasible
      ? null
      : reasonDonorReserve({
          facilityId,
          medicineId,
          maxTransferableUnits: 0,
          retainedFloorUnits: bufferUnits,
          unmetDonorDemandUnits,
        }),
  };
}

export function computeMaxTransferableForLot(input: MaxTransferableLotInput): MaxTransferableResult {
  const {
    lotId,
    facilityId,
    medicineId,
    donorLots,
    reserveRule,
    hourlyDemand = [],
    existingTransfersByLot,
    defaultProtectionWindowHours = 0,
  } = input;

  const targetLot = donorLots.find(
    (lot) => lot.lotId === lotId && lot.facilityId === facilityId && lot.medicineId === medicineId,
  );
  const baseTaken =
    existingTransfersByLot !== undefined ? (existingTransfersByLot.get(lotId) ?? 0) : 0;

  const evaluateWithAdditional = (additionalUnits: number): DonorReserveEvaluation => {
    const map = new Map<string, number>(existingTransfersByLot);
    map.set(lotId, baseTaken + additionalUnits);
    return evaluateDonorReserve({
      facilityId,
      medicineId,
      donorLots,
      hourlyDemand,
      proposedTransfersByLot: map,
      defaultProtectionWindowHours,
      ...(reserveRule !== undefined ? { reserveRule } : {}),
    });
  };

  const baselineEval = evaluateWithAdditional(0);
  if (targetLot === undefined || targetLot.expiryHour <= 0) {
    return {
      maxTransferableUnits: 0,
      evaluation: baselineEval,
    };
  }

  const lotUncommitted = Math.max(0, targetLot.observedTotalUnits - targetLot.committedUnits);
  const lotRemaining = Math.max(0, lotUncommitted - baseTaken);
  if (lotRemaining === 0 || !baselineEval.feasible) {
    return {
      maxTransferableUnits: 0,
      evaluation: baselineEval,
    };
  }

  const fullEval = evaluateWithAdditional(lotRemaining);
  if (fullEval.feasible) {
    return {
      maxTransferableUnits: lotRemaining,
      evaluation: fullEval,
    };
  }

  let lo = 0;
  let hi = lotRemaining;
  let bestEval = baselineEval;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    const midEval = evaluateWithAdditional(mid);
    if (midEval.feasible) {
      lo = mid;
      bestEval = midEval;
    } else {
      hi = mid - 1;
    }
  }

  return {
    maxTransferableUnits: lo,
    evaluation: bestEval,
  };
}
