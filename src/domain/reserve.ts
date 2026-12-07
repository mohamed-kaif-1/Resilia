import { reasonDonorReserve } from './reasons';
import type { DecisionReason, DonorReserveRule, HourlyDemandEntry, ObservedLot } from './types';

export type ReserveMode = 'explicit-floor' | 'demand-plus-buffer';

export interface DonorReserveEvaluationInput {
  readonly facilityId: string;
  readonly medicineId: string;
  readonly donorLots: readonly ObservedLot[];
  readonly reserveRule?: DonorReserveRule | undefined;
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
  readonly reserveRule?: DonorReserveRule | undefined;
  readonly hourlyDemand?: readonly HourlyDemandEntry[];
  readonly existingTransfersByLot?: ReadonlyMap<string, number>;
  readonly defaultProtectionWindowHours?: number;
  readonly precomputedDemandByHour?: Float64Array;
  readonly alreadyFefoSorted?: boolean;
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
  const demandByHour = new Float64Array(protectionWindowHours);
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

/**
 * Caller-owned scratch space for the max-transferable computation.
 *
 * Earlier revisions kept these four arrays at module scope, which made
 * `computeMaxTransferableCore` silently non-reentrant: two interleaved or nested calls
 * would overwrite each other's working state. The buffers are now explicit, so ownership
 * is visible at every call site and independent computations cannot contaminate each other.
 *
 * Hot paths (allocation) create one workspace per allocation context and reuse it across
 * calls, so reuse behaviour — and therefore performance — is unchanged. One-off callers get
 * a fresh workspace via the default argument.
 */
export interface TransferableWorkspace {
  baseExpiries: number[];
  baseUnits: number[];
  baseLotIds: string[];
  scratchUnits: number[];
}

export function createTransferableWorkspace(): TransferableWorkspace {
  return { baseExpiries: [], baseUnits: [], baseLotIds: [], scratchUnits: [] };
}

function computeMaxTransferableCore(
  input: MaxTransferableLotInput,
  workspace: TransferableWorkspace,
): number {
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

  const { baseExpiries, baseUnits, baseLotIds } = workspace;
  baseExpiries.length = 0;
  baseUnits.length = 0;
  baseLotIds.length = 0;
  let targetLot: ObservedLot | undefined;
  let hasLotFloor = false;
  let totalLotFloor = 0;

  for (const lot of donorLots) {
    if (lot.facilityId === facilityId && lot.medicineId === medicineId) {
      if (lot.lotId === lotId) {
        targetLot = lot;
      }
      if (lot.minimumRetainedUnits !== undefined) {
        hasLotFloor = true;
        totalLotFloor += lot.minimumRetainedUnits;
      }
      const uncommitted = Math.max(0, lot.observedTotalUnits - lot.committedUnits);
      const taken = existingTransfersByLot !== undefined ? (existingTransfersByLot.get(lot.lotId) ?? 0) : 0;
      baseLotIds.push(lot.lotId);
      baseExpiries.push(lot.expiryHour);
      baseUnits.push(Math.max(0, uncommitted - taken));
    }
  }
  const baseTaken =
    existingTransfersByLot !== undefined ? (existingTransfersByLot.get(lotId) ?? 0) : 0;
  if (targetLot === undefined || targetLot.expiryHour <= 0) {
    return 0;
  }

  const lotUncommitted = Math.max(0, targetLot.observedTotalUnits - targetLot.committedUnits);
  const lotRemaining = Math.max(0, lotUncommitted - baseTaken);
  if (lotRemaining === 0) {
    return 0;
  }

  const protectionWindowHours =
    reserveRule !== undefined && reserveRule.protectionWindowHours !== undefined
      ? reserveRule.protectionWindowHours
      : defaultProtectionWindowHours;
  const explicitFloor =
    reserveRule !== undefined && reserveRule.minimumRetainedUnits !== undefined
      ? reserveRule.minimumRetainedUnits
      : hasLotFloor
        ? totalLotFloor
        : undefined;

  if (explicitFloor !== undefined) {
    const checkEndHour = Math.max(1, protectionWindowHours);
    const endHour = checkEndHour - 1;
    const targetEndHour = Math.min(checkEndHour, targetLot.expiryHour) - 1;
    let survivingAtEnd = 0;
    let survivingAtTarget = 0;
    for (let i = 0; i < baseUnits.length; i++) {
      const exp = baseExpiries[i]!;
      const units = baseUnits[i]!;
      if (exp > endHour) {
        survivingAtEnd += units;
      }
      if (exp > targetEndHour) {
        survivingAtTarget += units;
      }
    }
    if (survivingAtEnd < explicitFloor) {
      return 0;
    }
    return Math.min(lotRemaining, survivingAtTarget - explicitFloor);
  }

  const bufferUnits =
    reserveRule !== undefined && reserveRule.bufferUnits !== undefined ? reserveRule.bufferUnits : 0;
  let demandByHour: Float64Array;
  if (input.precomputedDemandByHour !== undefined) {
    demandByHour = input.precomputedDemandByHour;
  } else {
    demandByHour = new Float64Array(protectionWindowHours);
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
  }

  const lotCount = baseLotIds.length;
  if (!input.alreadyFefoSorted) {
    for (let i = 1; i < lotCount; i++) {
      const curId = baseLotIds[i]!;
      const curExp = baseExpiries[i]!;
      const curUnits = baseUnits[i]!;
      let j = i - 1;
      while (
        j >= 0 &&
        (baseExpiries[j]! > curExp ||
          (baseExpiries[j]! === curExp && baseLotIds[j]!.localeCompare(curId) > 0))
      ) {
        baseLotIds[j + 1] = baseLotIds[j]!;
        baseExpiries[j + 1] = baseExpiries[j]!;
        baseUnits[j + 1] = baseUnits[j]!;
        j -= 1;
      }
      baseLotIds[j + 1] = curId;
      baseExpiries[j + 1] = curExp;
      baseUnits[j + 1] = curUnits;
    }
  }
  const targetFefoPos = baseLotIds.indexOf(lotId);
  const scratchUnits = workspace.scratchUnits;

  const isAdditionalFeasible = (additionalUnits: number): boolean => {
    for (let i = 0; i < lotCount; i++) {
      scratchUnits[i] = i === targetFefoPos ? Math.max(0, baseUnits[i]! - additionalUnits) : baseUnits[i]!;
    }
    for (let h = 0; h < protectionWindowHours; h++) {
      let remainingDemand = demandByHour[h]!;
      for (let i = 0; i < lotCount; i++) {
        if (remainingDemand === 0) {
          break;
        }
        const avail = scratchUnits[i]!;
        if (baseExpiries[i]! <= h || avail === 0) {
          continue;
        }
        const take = Math.min(remainingDemand, avail);
        scratchUnits[i] = avail - take;
        remainingDemand -= take;
      }
      if (remainingDemand > 0) {
        return false;
      }
    }
    let survivingEndUnits = 0;
    for (let i = 0; i < lotCount; i++) {
      if (baseExpiries[i]! > protectionWindowHours) {
        survivingEndUnits += scratchUnits[i]!;
      }
    }
    return survivingEndUnits >= bufferUnits;
  };

  if (!isAdditionalFeasible(0)) {
    return 0;
  }

  if (isAdditionalFeasible(lotRemaining)) {
    return lotRemaining;
  }

  let lo = 0;
  let hi = lotRemaining;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (isAdditionalFeasible(mid)) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }

  return lo;
}

export function computeMaxTransferableUnits(
  input: MaxTransferableLotInput,
  workspace: TransferableWorkspace = createTransferableWorkspace(),
): number {
  return computeMaxTransferableCore(input, workspace);
}

export function computeMaxTransferableForLot(
  input: MaxTransferableLotInput,
  workspace: TransferableWorkspace = createTransferableWorkspace(),
): MaxTransferableResult {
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

  const maxTransferableUnits = computeMaxTransferableCore(input, workspace);
  const map = new Map<string, number>(existingTransfersByLot);
  map.set(lotId, (map.get(lotId) ?? 0) + maxTransferableUnits);

  const evaluation = evaluateDonorReserve({
    facilityId,
    medicineId,
    donorLots,
    hourlyDemand,
    proposedTransfersByLot: map,
    defaultProtectionWindowHours,
    ...(reserveRule !== undefined ? { reserveRule } : {}),
  });

  return {
    maxTransferableUnits,
    evaluation,
  };
}
