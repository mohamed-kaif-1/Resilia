import {
  allocateTransfers,
  type AllocationResult,
  type ShortageRequest,
} from './allocation';
import {
  reasonCheckTooLate,
  reasonConfirmedFallback,
  reasonStaleCount,
  reasonVerificationChangedPlan,
  reasonVerificationUnneeded,
} from './reasons';
import {
  MAX_CANDIDATE_CHECKS,
  type DecisionReason,
  type DonorReserveRule,
  type Facility,
  type HourlyDemandEntry,
  type Medicine,
  type ObservedLot,
  type Route,
} from './types';

export interface RevealedLotCount {
  readonly lotId: string;
  readonly revealedTotalUnits: number;
  readonly revealedAtHour: number;
}

export interface VerificationInput {
  readonly asOfHour: number;
  readonly dispatchCutoffHour: number;
  readonly staleThresholdHours?: number;
  readonly defaultConfirmationHour?: number;
  readonly alwaysConfirm?: boolean;
  readonly facilities: readonly Facility[];
  readonly medicines: readonly Medicine[];
  readonly observedLots: readonly ObservedLot[];
  readonly routes: readonly Route[];
  readonly requests: readonly ShortageRequest[];
  readonly reserveRules?: readonly DonorReserveRule[];
  readonly hourlyDemand?: readonly HourlyDemandEntry[];
  readonly defaultProtectionWindowHours?: number;
  readonly confirmedLotIds?: ReadonlySet<string>;
  readonly expectedConfirmationHours?: ReadonlyMap<string, number>;
  readonly revealedCounts?: readonly RevealedLotCount[];
}

export interface RankedVerificationCheck {
  readonly rank: number;
  readonly lotId: string;
  readonly donorFacilityId: string;
  readonly medicineId: string;
  readonly observedTotalUnits: number;
  readonly plausibleLowUnits: number;
  readonly plausibleHighUnits: number;
  readonly expectedConfirmationHour: number;
  readonly dispatchCutoffHour: number;
  readonly decisionSwingUnits: number;
  readonly lowAllocatedUnits: number;
  readonly highAllocatedUnits: number;
  readonly timely: boolean;
}

export interface RejectedVerificationCheck {
  readonly lotId: string;
  readonly donorFacilityId: string;
  readonly medicineId: string;
  readonly expectedConfirmationHour: number;
  readonly decisionSwingUnits: number;
  readonly reason: DecisionReason;
}

export interface RevealedCountOutcome {
  readonly lotId: string;
  readonly donorFacilityId: string;
  readonly timely: boolean;
  readonly priorObservedUnits: number;
  readonly revealedTotalUnits: number;
  readonly revealedAtHour: number;
  readonly allocatedUnits: number;
}

export interface VerificationPlanResult {
  readonly staleLotIds: readonly string[];
  readonly rankedChecks: readonly RankedVerificationCheck[];
  readonly excludedChecks: readonly RejectedVerificationCheck[];
  readonly preRevealAllocation: AllocationResult;
  readonly finalAllocation: AllocationResult;
  readonly revealedCountOutcomes: readonly RevealedCountOutcome[];
  readonly reasons: readonly DecisionReason[];
}

function isLotStale(
  lot: ObservedLot,
  asOfHour: number,
  staleThresholdHours: number | undefined,
  confirmedLotIds: ReadonlySet<string> | undefined,
): boolean {
  if (confirmedLotIds !== undefined && confirmedLotIds.has(lot.lotId)) {
    return false;
  }
  if (lot.verificationRequired === true) {
    return true;
  }
  if (
    staleThresholdHours !== undefined &&
    asOfHour - lot.countTimestampHour >= staleThresholdHours
  ) {
    return true;
  }
  return false;
}

function getPlausibleBounds(lot: ObservedLot): { readonly low: number; readonly high: number } {
  const low =
    lot.plausibleLowUnits !== undefined
      ? lot.plausibleLowUnits
      : Math.max(0, Math.floor(lot.observedTotalUnits * 0.5));
  const high =
    lot.plausibleHighUnits !== undefined
      ? lot.plausibleHighUnits
      : Math.ceil(lot.observedTotalUnits * 1.25);
  return { low, high };
}

function checkArrivalFeasibilityAfterConfirmation(
  lot: ObservedLot,
  confirmationHour: number,
  asOfHour: number,
  dispatchCutoffHour: number,
  routes: readonly Route[],
  requests: readonly ShortageRequest[],
): { readonly timely: boolean; readonly minArrivalHourAfterCheck: number | null; readonly maxNeedByHour: number } {
  const postCheckDispatchHour = Math.max(asOfHour, confirmationHour);
  let minArrivalHour: number | null = null;
  let maxNeedByHour = 0;
  let anyRouteExists = false;
  let anyTimelyArrival = false;

  for (const req of requests) {
    if (req.medicineId !== lot.medicineId || req.facilityId === lot.facilityId || req.unmetUnits <= 0) {
      continue;
    }
    if (req.needByHour > maxNeedByHour) {
      maxNeedByHour = req.needByHour;
    }
    for (const route of routes) {
      if (
        route.available &&
        route.fromFacilityId === lot.facilityId &&
        route.toFacilityId === req.facilityId
      ) {
        anyRouteExists = true;
        const arrival = postCheckDispatchHour + route.travelHours;
        if (minArrivalHour === null || arrival < minArrivalHour) {
          minArrivalHour = arrival;
        }
        if (arrival <= req.needByHour) {
          anyTimelyArrival = true;
        }
      }
    }
  }

  if (confirmationHour > dispatchCutoffHour) {
    return { timely: false, minArrivalHourAfterCheck: minArrivalHour, maxNeedByHour };
  }
  if (anyRouteExists && !anyTimelyArrival) {
    return { timely: false, minArrivalHourAfterCheck: minArrivalHour, maxNeedByHour };
  }
  return { timely: true, minArrivalHourAfterCheck: minArrivalHour, maxNeedByHour };
}

function sumLotAllocatedUnits(allocation: AllocationResult, lotId: string): number {
  let total = 0;
  for (const proposal of allocation.proposals) {
    if (proposal.lotId === lotId) {
      total += proposal.quantityUnits;
    }
  }
  return total;
}

export function planWithVerification(input: VerificationInput): VerificationPlanResult {
  const {
    asOfHour,
    dispatchCutoffHour,
    staleThresholdHours,
    defaultConfirmationHour = asOfHour,
    alwaysConfirm = false,
    facilities,
    medicines,
    observedLots,
    routes,
    requests,
    reserveRules = [],
    hourlyDemand = [],
    defaultProtectionWindowHours = 0,
    confirmedLotIds,
    expectedConfirmationHours,
    revealedCounts = [],
  } = input;

  const staleLotIds: string[] = [];
  const staleLotSet = new Set<string>();
  const initialConfirmedSet = new Set<string>();

  for (const lot of observedLots) {
    if (isLotStale(lot, asOfHour, staleThresholdHours, confirmedLotIds)) {
      staleLotIds.push(lot.lotId);
      staleLotSet.add(lot.lotId);
    } else {
      initialConfirmedSet.add(lot.lotId);
    }
  }

  const reasons: DecisionReason[] = [];
  const candidatesToRank: Omit<RankedVerificationCheck, 'rank'>[] = [];
  const excludedChecks: RejectedVerificationCheck[] = [];

  for (const lot of observedLots) {
    const isStale = staleLotSet.has(lot.lotId);
    if (!isStale && !alwaysConfirm) {
      continue;
    }

    if (isStale) {
      reasons.push(
        reasonStaleCount({
          lotId: lot.lotId,
          facilityId: lot.facilityId,
          countAgeHours: Math.max(0, asOfHour - lot.countTimestampHour),
          staleThresholdHours: staleThresholdHours !== undefined ? staleThresholdHours : null,
          verificationRequired: lot.verificationRequired === true,
        }),
      );
    }

    const expectedConfirmationHour =
      expectedConfirmationHours !== undefined && expectedConfirmationHours.has(lot.lotId)
        ? expectedConfirmationHours.get(lot.lotId)!
        : defaultConfirmationHour;

    const timing = checkArrivalFeasibilityAfterConfirmation(
      lot,
      expectedConfirmationHour,
      asOfHour,
      dispatchCutoffHour,
      routes,
      requests,
    );

    if (!timing.timely) {
      const lateReason = reasonCheckTooLate({
        lotId: lot.lotId,
        facilityId: lot.facilityId,
        expectedConfirmationHour,
        dispatchCutoffHour,
        arrivalHourAfterCheck: timing.minArrivalHourAfterCheck,
        needByHour: timing.maxNeedByHour,
      });
      reasons.push(lateReason);
      excludedChecks.push({
        lotId: lot.lotId,
        donorFacilityId: lot.facilityId,
        medicineId: lot.medicineId,
        expectedConfirmationHour,
        decisionSwingUnits: 0,
        reason: lateReason,
      });
      continue;
    }

    const bounds = getPlausibleBounds(lot);
    const otherExcluded = new Set<string>(staleLotSet);
    otherExcluded.delete(lot.lotId);

    const postCheckDispatchHour = Math.max(asOfHour, expectedConfirmationHour);
    const checkRequests = requests.map((req) => ({
      ...req,
      dispatchHour: Math.max(
        req.dispatchHour !== undefined ? req.dispatchHour : asOfHour,
        postCheckDispatchHour,
      ),
    }));

    const evalAtCount = (observedUnits: number): number => {
      const testLots = observedLots.map((item) =>
        item.lotId === lot.lotId ? { ...item, observedTotalUnits: observedUnits } : item,
      );
      const testConfirmed = new Set<string>(initialConfirmedSet);
      testConfirmed.add(lot.lotId);
      const sim = allocateTransfers({
        asOfHour,
        facilities,
        medicines,
        observedLots: testLots,
        routes,
        requests: checkRequests,
        reserveRules,
        hourlyDemand,
        defaultProtectionWindowHours,
        confirmedLotIds: testConfirmed,
        excludedLotIds: otherExcluded,
      });
      return sumLotAllocatedUnits(sim, lot.lotId);
    };

    const lowAllocatedUnits = evalAtCount(bounds.low);
    const highAllocatedUnits = evalAtCount(bounds.high);
    const decisionSwingUnits = Math.abs(highAllocatedUnits - lowAllocatedUnits);

    if (decisionSwingUnits === 0 && !alwaysConfirm) {
      const unneededReason = reasonVerificationUnneeded({
        lotId: lot.lotId,
        donorFacilityId: lot.facilityId,
        decisionSwingUnits,
      });
      reasons.push(unneededReason);
      excludedChecks.push({
        lotId: lot.lotId,
        donorFacilityId: lot.facilityId,
        medicineId: lot.medicineId,
        expectedConfirmationHour,
        decisionSwingUnits,
        reason: unneededReason,
      });
      continue;
    }

    candidatesToRank.push({
      lotId: lot.lotId,
      donorFacilityId: lot.facilityId,
      medicineId: lot.medicineId,
      observedTotalUnits: lot.observedTotalUnits,
      plausibleLowUnits: bounds.low,
      plausibleHighUnits: bounds.high,
      expectedConfirmationHour,
      dispatchCutoffHour,
      decisionSwingUnits,
      lowAllocatedUnits,
      highAllocatedUnits,
      timely: true,
    });
  }

  candidatesToRank.sort((a, b) => {
    if (a.decisionSwingUnits !== b.decisionSwingUnits) {
      return b.decisionSwingUnits - a.decisionSwingUnits;
    }
    if (a.expectedConfirmationHour !== b.expectedConfirmationHour) {
      return a.expectedConfirmationHour - b.expectedConfirmationHour;
    }
    const facCmp = a.donorFacilityId.localeCompare(b.donorFacilityId);
    if (facCmp !== 0) {
      return facCmp;
    }
    return a.lotId.localeCompare(b.lotId);
  });

  const rankedChecks: RankedVerificationCheck[] = candidatesToRank
    .slice(0, MAX_CANDIDATE_CHECKS)
    .map((item, idx) => ({
      rank: idx + 1,
      ...item,
    }));

  // Pre-reveal allocation: hold unconfirmed stale lots, reserve confirmed fallback independently
  const preRevealAllocation = allocateTransfers({
    asOfHour,
    facilities,
    medicines,
    observedLots,
    routes,
    requests,
    reserveRules,
    hourlyDemand,
    defaultProtectionWindowHours,
    confirmedLotIds: initialConfirmedSet,
    excludedLotIds: staleLotSet,
  });

  if (staleLotSet.size > 0) {
    for (const proposal of preRevealAllocation.proposals) {
      reasons.push(
        reasonConfirmedFallback({
          donorFacilityId: proposal.fromFacilityId,
          recipientFacilityId: proposal.toFacilityId,
          lotId: proposal.lotId,
          reservedUnits: proposal.quantityUnits,
        }),
      );
    }
  }

  // Post-reveal recomputation if revealed counts are provided
  if (revealedCounts.length === 0) {
    return {
      staleLotIds,
      rankedChecks,
      excludedChecks,
      preRevealAllocation,
      finalAllocation: preRevealAllocation,
      revealedCountOutcomes: [],
      reasons,
    };
  }

  const revealedByLotId = new Map<string, RevealedLotCount>();
  for (const reveal of revealedCounts) {
    revealedByLotId.set(reveal.lotId, reveal);
  }

  const finalConfirmedSet = new Set<string>(initialConfirmedSet);
  const finalExcludedSet = new Set<string>(staleLotSet);
  const timelyReveals: Array<{
    readonly lot: ObservedLot;
    readonly reveal: RevealedLotCount;
  }> = [];
  const revealedCountOutcomes: RevealedCountOutcome[] = [];

  const updatedLots = observedLots.map((lot) => {
    const reveal = revealedByLotId.get(lot.lotId);
    if (reveal === undefined) {
      return lot;
    }

    const timing = checkArrivalFeasibilityAfterConfirmation(
      lot,
      reveal.revealedAtHour,
      asOfHour,
      dispatchCutoffHour,
      routes,
      requests,
    );

    if (!timing.timely) {
      reasons.push(
        reasonCheckTooLate({
          lotId: lot.lotId,
          facilityId: lot.facilityId,
          expectedConfirmationHour: reveal.revealedAtHour,
          dispatchCutoffHour,
          arrivalHourAfterCheck: timing.minArrivalHourAfterCheck,
          needByHour: timing.maxNeedByHour,
        }),
      );
      revealedCountOutcomes.push({
        lotId: lot.lotId,
        donorFacilityId: lot.facilityId,
        timely: false,
        priorObservedUnits: lot.observedTotalUnits,
        revealedTotalUnits: reveal.revealedTotalUnits,
        revealedAtHour: reveal.revealedAtHour,
        allocatedUnits: 0,
      });
      return lot;
    }

    finalConfirmedSet.add(lot.lotId);
    finalExcludedSet.delete(lot.lotId);
    timelyReveals.push({ lot, reveal });
    return {
      ...lot,
      observedTotalUnits: reveal.revealedTotalUnits,
      countTimestampHour: reveal.revealedAtHour,
      verificationRequired: false,
    };
  });

  const finalAllocation = allocateTransfers({
    asOfHour,
    facilities,
    medicines,
    observedLots: updatedLots,
    routes,
    requests,
    reserveRules,
    hourlyDemand,
    defaultProtectionWindowHours,
    confirmedLotIds: finalConfirmedSet,
    excludedLotIds: finalExcludedSet,
  });

  for (const item of timelyReveals) {
    const allocatedUnits = sumLotAllocatedUnits(finalAllocation, item.lot.lotId);
    revealedCountOutcomes.push({
      lotId: item.lot.lotId,
      donorFacilityId: item.lot.facilityId,
      timely: true,
      priorObservedUnits: item.lot.observedTotalUnits,
      revealedTotalUnits: item.reveal.revealedTotalUnits,
      revealedAtHour: item.reveal.revealedAtHour,
      allocatedUnits,
    });
    reasons.push(
      reasonVerificationChangedPlan({
        lotId: item.lot.lotId,
        donorFacilityId: item.lot.facilityId,
        priorObservedUnits: item.lot.observedTotalUnits,
        revealedUnits: item.reveal.revealedTotalUnits,
        allocatedUnits,
      }),
    );
  }

  return {
    staleLotIds,
    rankedChecks,
    excludedChecks,
    preRevealAllocation,
    finalAllocation,
    revealedCountOutcomes,
    reasons,
  };
}
