import { evaluateTransferEligibility } from './eligibility';
import {
  reasonDonorReserve,
  reasonNoFeasibleDonor,
  reasonResidualGap,
  reasonStaleCount,
} from './reasons';
import {
  computeMaxTransferableUnits,
  createTransferableWorkspace,
  evaluateDonorReserve,
  type TransferableWorkspace,
} from './reserve';
import {
  facilityMedicineKey,
  type DecisionReason,
  type DonorReserveRule,
  type Facility,
  type HourlyDemandEntry,
  type Medicine,
  type ObservedLot,
  type Route,
} from './types';

export interface ShortageRequest {
  readonly requestId: string;
  readonly facilityId: string;
  readonly medicineId: string;
  readonly needByHour: number;
  readonly unmetUnits: number;
  readonly dispatchHour?: number;
}

export interface AllocationInput {
  readonly asOfHour: number;
  readonly facilities: readonly Facility[];
  readonly medicines: readonly Medicine[];
  readonly observedLots: readonly ObservedLot[];
  readonly routes: readonly Route[];
  readonly requests: readonly ShortageRequest[];
  readonly reserveRules?: readonly DonorReserveRule[];
  readonly hourlyDemand?: readonly HourlyDemandEntry[];
  readonly staleThresholdHours?: number;
  readonly defaultProtectionWindowHours?: number;
  readonly confirmedLotIds?: ReadonlySet<string>;
  readonly excludedLotIds?: ReadonlySet<string>;
  readonly unexcludedLotId?: string;
  readonly extraConfirmedLotId?: string;
  readonly lotOverride?: { readonly lotIdx: number; readonly lot: ObservedLot };
  readonly onlyCandidateLotIdx?: number;
  readonly minDispatchHourByLotId?: ReadonlyMap<string, number>;
}

export interface TransferProposal {
  readonly transferId: string;
  readonly requestId: string;
  readonly lotId: string;
  readonly fromFacilityId: string;
  readonly toFacilityId: string;
  readonly medicineId: string;
  readonly routeId: string;
  readonly dispatchHour: number;
  readonly arrivalHour: number;
  readonly quantityUnits: number;
  readonly expiryHour: number;
  readonly confirmed: boolean;
}

export interface RejectedTransferOption {
  readonly requestId: string;
  readonly recipientFacilityId: string;
  readonly donorFacilityId: string;
  readonly lotId: string;
  readonly medicineId: string;
  readonly routeId: string | null;
  readonly reasons: readonly DecisionReason[];
}

export interface RequestAllocationSummary {
  readonly requestId: string;
  readonly facilityId: string;
  readonly medicineId: string;
  readonly initialNeedUnits: number;
  readonly allocatedUnits: number;
  readonly remainingUnmetUnits: number;
  readonly reasons: readonly DecisionReason[];
}

export interface AllocationLedgers {
  readonly remainingLotUnits: ReadonlyMap<string, number>;
  readonly remainingDonorReserveHeadroom: ReadonlyMap<string, number>;
  readonly remainingRouteCapacity: ReadonlyMap<string, number>;
  readonly remainingNeed: ReadonlyMap<string, number>;
}

export interface AllocationResult {
  readonly proposals: readonly TransferProposal[];
  readonly rejectedOptions: readonly RejectedTransferOption[];
  readonly requestSummaries: readonly RequestAllocationSummary[];
  readonly ledgers: AllocationLedgers;
  readonly totalAllocatedUnits: number;
  readonly totalRemainingUnmetUnits: number;
}

function isLotConfirmedForAllocation(
  lot: ObservedLot,
  asOfHour: number,
  staleThresholdHours: number | undefined,
  confirmedLotIds: ReadonlySet<string> | undefined,
): boolean {
  if (confirmedLotIds !== undefined) {
    return confirmedLotIds.has(lot.lotId);
  }
  if (lot.verificationRequired === true) {
    return false;
  }
  if (
    staleThresholdHours !== undefined &&
    asOfHour - lot.countTimestampHour >= staleThresholdHours
  ) {
    return false;
  }
  return true;
}

export interface StaticCandidateOption {
  readonly lotIdx: number;
  readonly routeIdx: number;
  readonly route: Route;
  readonly arrivalHour: number;
  readonly pairIdx: number;
}

export interface DiagCandidateTemplate {
  readonly lotIdx: number;
  readonly route: Route | undefined;
  readonly routeIdx: number;
  readonly pairIdx: number;
  readonly pairKey: string;
}

export interface AllocationContext {
  readonly facilityById: ReadonlyMap<string, Facility>;
  readonly medicineById: ReadonlyMap<string, Medicine>;
  readonly reserveRuleByPair: ReadonlyMap<string, DonorReserveRule>;
  readonly routesByEndpoints: ReadonlyMap<string, readonly Route[]>;
  readonly routesByTo: ReadonlyMap<string, readonly Route[]>;
  readonly routeIndexById: ReadonlyMap<string, number>;
  readonly routeSortRank: ReadonlyMap<string, number>;
  readonly lotSortRank: ReadonlyMap<string, number>;
  readonly routeSortRankArr: Int32Array;
  readonly lotSortRankArr: Int32Array;
  readonly pairKeys: readonly string[];
  readonly demandByPair: ReadonlyMap<string, readonly HourlyDemandEntry[]>;
  readonly sortedRequests: readonly ShortageRequest[];
  readonly allRequestsHaveDispatchHour: boolean;
  readonly lotPairIdx: Int32Array;
  readonly baseObservedLots: readonly ObservedLot[];
  readonly baseLotsByPairArr: ReadonlyArray<readonly ObservedLot[]>;
  readonly scratchLotsByPair: Array<readonly ObservedLot[]>;
  readonly pairReserveRules: ReadonlyArray<DonorReserveRule | undefined>;
  readonly pairDemands: ReadonlyArray<readonly HourlyDemandEntry[]>;
  readonly pairDemandByHourCache: Map<number, ReadonlyArray<Float64Array>>;
  readonly pairCount: number;
  readonly baseRouteCapArr: Float64Array;
  readonly baseRemLotArr: Float64Array;
  readonly scratchRouteCap: Float64Array;
  readonly scratchLotUnits: Float64Array;
  readonly scratchPairVer: Int32Array;
  readonly cachedMaxAtVer0: Float64Array;
  cachedMaxAtVer0Window: number;
  /** Caller-owned reuse buffer; keeps reserve computation reentrancy-safe and allocation-free. */
  readonly transferableWorkspace: TransferableWorkspace;
  staticCandidatesByRequest?: StaticCandidateOption[][] | undefined;
  staticCandidatesAsOfHour?: number | undefined;
  staticOptionsByLotIdx?: Array<
    Array<{ readonly reqIdx: number; readonly opt: StaticCandidateOption }>
  > | undefined;
  diagCandidatesByRequest?: DiagCandidateTemplate[][] | undefined;
  excludedMask?: Uint8Array | undefined;
  lastExcludedSet?: ReadonlySet<string> | undefined;
}

export function prepareAllocationContext(input: {
  readonly facilities: readonly Facility[];
  readonly medicines: readonly Medicine[];
  readonly observedLots: readonly ObservedLot[];
  readonly routes: readonly Route[];
  readonly requests: readonly ShortageRequest[];
  readonly reserveRules?: readonly DonorReserveRule[];
  readonly hourlyDemand?: readonly HourlyDemandEntry[];
}): AllocationContext {
  const {
    facilities,
    medicines,
    observedLots,
    routes,
    requests,
    reserveRules = [],
    hourlyDemand = [],
  } = input;

  const facilityById = new Map<string, Facility>();
  for (const facility of facilities) {
    facilityById.set(facility.facilityId, facility);
  }

  const medicineById = new Map<string, Medicine>();
  for (const medicine of medicines) {
    medicineById.set(medicine.medicineId, medicine);
  }

  const reserveRuleByPair = new Map<string, DonorReserveRule>();
  for (const rule of reserveRules) {
    reserveRuleByPair.set(facilityMedicineKey(rule.facilityId, rule.medicineId), rule);
  }

  const routesByEndpoints = new Map<string, Route[]>();
  const routesByTo = new Map<string, Route[]>();
  const routeIndexById = new Map<string, number>();
  for (const facility of facilities) {
    routesByTo.set(facility.facilityId, []);
  }
  for (let i = 0; i < routes.length; i++) {
    const route = routes[i]!;
    routeIndexById.set(route.routeId, i);
    const key = facilityMedicineKey(route.fromFacilityId, route.toFacilityId);
    const list = routesByEndpoints.get(key);
    if (list !== undefined) {
      list.push(route);
    } else {
      routesByEndpoints.set(key, [route]);
    }
    routesByTo.get(route.toFacilityId)!.push(route);
  }

  const sortedRoutes = [...routes].sort((a, b) => a.routeId.localeCompare(b.routeId));
  const routeSortRank = new Map<string, number>();
  sortedRoutes.forEach((route, idx) => {
    routeSortRank.set(route.routeId, idx);
  });
  const routeSortRankArr = new Int32Array(routes.length);
  for (let i = 0; i < routes.length; i++) {
    routeSortRankArr[i] = routeSortRank.get(routes[i]!.routeId)!;
  }

  const sortedLots = [...observedLots].sort((a, b) => {
    const facCmp = a.facilityId.localeCompare(b.facilityId);
    return facCmp !== 0 ? facCmp : a.lotId.localeCompare(b.lotId);
  });
  const lotSortRank = new Map<string, number>();
  sortedLots.forEach((lot, idx) => {
    lotSortRank.set(lot.lotId, idx);
  });
  const lotSortRankArr = new Int32Array(observedLots.length);
  for (let i = 0; i < observedLots.length; i++) {
    lotSortRankArr[i] = lotSortRank.get(observedLots[i]!.lotId)!;
  }

  const demandByPair = new Map<string, HourlyDemandEntry[]>();
  for (const entry of hourlyDemand) {
    const pairKey = facilityMedicineKey(entry.facilityId, entry.medicineId);
    const demandList = demandByPair.get(pairKey);
    if (demandList !== undefined) {
      demandList.push(entry);
    } else {
      demandByPair.set(pairKey, [entry]);
    }
  }

  // Deterministic request order: needByHour asc, unmetUnits desc, requestId asc
  const sortedRequests = [...requests].sort((a, b) => {
    if (a.needByHour !== b.needByHour) {
      return a.needByHour - b.needByHour;
    }
    if (a.unmetUnits !== b.unmetUnits) {
      return b.unmetUnits - a.unmetUnits;
    }
    return a.requestId.localeCompare(b.requestId);
  });

  const allRequestsHaveDispatchHour = sortedRequests.every(
    (req) => req.dispatchHour !== undefined,
  );

  const pairKeyToIdx = new Map<string, number>();
  const pairKeys: string[] = [];
  const pairReserveRules: Array<DonorReserveRule | undefined> = [];
  const pairDemands: Array<readonly HourlyDemandEntry[]> = [];
  const baseLotsByPairArr: ObservedLot[][] = [];
  const lotPairIdx = new Int32Array(observedLots.length);
  const baseRemLotArr = new Float64Array(observedLots.length);
  for (let i = 0; i < observedLots.length; i++) {
    const lot = observedLots[i]!;
    baseRemLotArr[i] = Math.max(0, lot.observedTotalUnits - lot.committedUnits);
    const pairKey = facilityMedicineKey(lot.facilityId, lot.medicineId);
    let pairIdx = pairKeyToIdx.get(pairKey);
    if (pairIdx === undefined) {
      pairIdx = pairReserveRules.length;
      pairKeyToIdx.set(pairKey, pairIdx);
      pairKeys.push(pairKey);
      pairReserveRules.push(reserveRuleByPair.get(pairKey));
      pairDemands.push(demandByPair.get(pairKey) ?? []);
      baseLotsByPairArr.push([lot]);
    } else {
      baseLotsByPairArr[pairIdx]!.push(lot);
    }
    lotPairIdx[i] = pairIdx;
  }

  for (let p = 0; p < baseLotsByPairArr.length; p++) {
    baseLotsByPairArr[p]!.sort((a, b) => {
      const expCmp = a.expiryHour - b.expiryHour;
      return expCmp !== 0 ? expCmp : a.lotId.localeCompare(b.lotId);
    });
  }

  const baseRouteCapArr = new Float64Array(routes.length);
  for (let i = 0; i < routes.length; i++) {
    baseRouteCapArr[i] = routes[i]!.capacityUnits;
  }

  return {
    facilityById,
    medicineById,
    reserveRuleByPair,
    routesByEndpoints,
    routesByTo,
    routeIndexById,
    routeSortRank,
    lotSortRank,
    routeSortRankArr,
    lotSortRankArr,
    pairKeys,
    demandByPair,
    sortedRequests,
    allRequestsHaveDispatchHour,
    lotPairIdx,
    baseObservedLots: observedLots,
    baseLotsByPairArr,
    scratchLotsByPair: baseLotsByPairArr.slice(),
    pairReserveRules,
    pairDemands,
    pairDemandByHourCache: new Map(),
    pairCount: pairReserveRules.length,
    baseRouteCapArr,
    baseRemLotArr,
    scratchRouteCap: new Float64Array(routes.length),
    scratchLotUnits: new Float64Array(observedLots.length),
    scratchPairVer: new Int32Array(pairReserveRules.length),
    cachedMaxAtVer0: new Float64Array(observedLots.length).fill(-1),
    cachedMaxAtVer0Window: -1,
    transferableWorkspace: createTransferableWorkspace(),
  };
}

function compareCandidateOrder(
  a: { readonly lotIdx: number; readonly routeIdx: number; readonly lot: ObservedLot; readonly route: Route | undefined },
  b: { readonly lotIdx: number; readonly routeIdx: number; readonly lot: ObservedLot; readonly route: Route | undefined },
  lotSortRankArr: Int32Array,
  routeSortRankArr: Int32Array,
): number {
  const travelA = a.route !== undefined ? a.route.travelHours : Number.MAX_SAFE_INTEGER;
  const travelB = b.route !== undefined ? b.route.travelHours : Number.MAX_SAFE_INTEGER;
  if (travelA !== travelB) {
    return travelA - travelB;
  }
  if (a.lot.expiryHour !== b.lot.expiryHour) {
    return a.lot.expiryHour - b.lot.expiryHour;
  }
  const lotCmp = lotSortRankArr[a.lotIdx]! - lotSortRankArr[b.lotIdx]!;
  if (lotCmp !== 0) {
    return lotCmp;
  }
  return routeSortRankArr[a.routeIdx]! - routeSortRankArr[b.routeIdx]!;
}

function getOrBuildStaticCandidates(
  context: AllocationContext,
  observedLots: readonly ObservedLot[],
  asOfHour: number,
): StaticCandidateOption[][] {
  if (
    context.staticCandidatesByRequest !== undefined &&
    (context.allRequestsHaveDispatchHour || context.staticCandidatesAsOfHour === asOfHour)
  ) {
    return context.staticCandidatesByRequest;
  }

  const lotsByPair = new Map<string, Array<{ readonly lotIdx: number; readonly lot: ObservedLot }>>();
  for (let i = 0; i < observedLots.length; i++) {
    const lot = observedLots[i]!;
    const key = facilityMedicineKey(lot.facilityId, lot.medicineId);
    const list = lotsByPair.get(key);
    if (list !== undefined) {
      list.push({ lotIdx: i, lot });
    } else {
      lotsByPair.set(key, [{ lotIdx: i, lot }]);
    }
  }

  const result: StaticCandidateOption[][] = new Array(context.sortedRequests.length);
  for (let reqIdx = 0; reqIdx < context.sortedRequests.length; reqIdx++) {
    const req = context.sortedRequests[reqIdx]!;
    const recipientFacility = context.facilityById.get(req.facilityId);
    const medicine = context.medicineById.get(req.medicineId);
    if (req.unmetUnits <= 0 || recipientFacility === undefined || medicine === undefined) {
      result[reqIdx] = [];
      continue;
    }
    const dispatchHour = req.dispatchHour !== undefined ? req.dispatchHour : asOfHour;
    const options: Array<StaticCandidateOption & { readonly lot: ObservedLot }> = [];
    for (const route of context.routesByTo.get(req.facilityId)!) {
      const pairLots = lotsByPair.get(facilityMedicineKey(route.fromFacilityId, req.medicineId));
      if (pairLots === undefined) {
        continue;
      }
      const routeIdx = context.routeIndexById.get(route.routeId)!;
      for (const { lotIdx, lot } of pairLots) {
        const elig = evaluateTransferEligibility({
          donorLot: { ...lot, committedUnits: 0, observedTotalUnits: 1 },
          route,
          recipientFacility,
          medicine,
          dispatchHour,
          needByHour: req.needByHour,
          remainingRouteCapacity: 1,
        });
        if (elig.eligible) {
          options.push({
            lotIdx,
            routeIdx,
            lot,
            route,
            arrivalHour: elig.arrivalHour!,
            pairIdx: context.lotPairIdx[lotIdx]!,
          });
        }
      }
    }
    options.sort((a, b) =>
      compareCandidateOrder(a, b, context.lotSortRankArr, context.routeSortRankArr),
    );
    result[reqIdx] = options;
  }

  context.staticCandidatesAsOfHour = asOfHour;
  context.staticCandidatesByRequest = result;
  const byLotIdx: Array<Array<{ readonly reqIdx: number; readonly opt: StaticCandidateOption }>> =
    Array.from({ length: observedLots.length }, () => []);
  for (let reqIdx = 0; reqIdx < result.length; reqIdx++) {
    const opts = result[reqIdx]!;
    for (let oIdx = 0; oIdx < opts.length; oIdx++) {
      const opt = opts[oIdx]!;
      byLotIdx[opt.lotIdx]!.push({ reqIdx, opt });
    }
  }
  context.staticOptionsByLotIdx = byLotIdx;
  return result;
}

function getOrBuildPairDemandByHour(
  context: AllocationContext,
  defaultProtectionWindowHours: number,
): ReadonlyArray<Float64Array> {
  const cached = context.pairDemandByHourCache.get(defaultProtectionWindowHours);
  if (cached !== undefined) {
    return cached;
  }
  const arr: Float64Array[] = new Array(context.pairCount);
  for (let p = 0; p < context.pairCount; p++) {
    const rule = context.pairReserveRules[p];
    const windowHours =
      rule !== undefined && rule.protectionWindowHours !== undefined
        ? rule.protectionWindowHours
        : defaultProtectionWindowHours;
    const demandArr = new Float64Array(windowHours);
    const entries = context.pairDemands[p]!;
    for (let i = 0; i < entries.length; i++) {
      const entry = entries[i]!;
      if (entry.hour >= 0 && entry.hour < windowHours) {
        demandArr[entry.hour] = demandArr[entry.hour]! + entry.demandUnits;
      }
    }
    arr[p] = demandArr;
  }
  context.pairDemandByHourCache.set(defaultProtectionWindowHours, arr);
  return arr;
}

function getOrBuildDiagCandidates(context: AllocationContext): DiagCandidateTemplate[][] {
  if (context.diagCandidatesByRequest !== undefined) {
    return context.diagCandidatesByRequest;
  }

  const lotsByMedicine = new Map<string, Array<{ readonly lotIdx: number; readonly lot: ObservedLot }>>();
  for (const req of context.sortedRequests) {
    lotsByMedicine.set(req.medicineId, []);
  }
  for (let i = 0; i < context.baseObservedLots.length; i++) {
    const lot = context.baseObservedLots[i]!;
    const medList = lotsByMedicine.get(lot.medicineId);
    if (medList !== undefined) {
      medList.push({ lotIdx: i, lot });
    }
  }

  const result: DiagCandidateTemplate[][] = new Array(context.sortedRequests.length);
  for (let reqIdx = 0; reqIdx < context.sortedRequests.length; reqIdx++) {
    const req = context.sortedRequests[reqIdx]!;
    const recipientFacility = context.facilityById.get(req.facilityId);
    const medicine = context.medicineById.get(req.medicineId);
    if (req.unmetUnits <= 0 || recipientFacility === undefined || medicine === undefined) {
      result[reqIdx] = [];
      continue;
    }

    const items: Array<DiagCandidateTemplate & { readonly lot: ObservedLot }> = [];
    const medLots = lotsByMedicine.get(req.medicineId)!;
    for (const { lotIdx, lot } of medLots) {
      if (lot.facilityId === req.facilityId) {
        continue;
      }
      const pairIdx = context.lotPairIdx[lotIdx]!;
      const pairKey = context.pairKeys[pairIdx]!;
      const endpointKey = facilityMedicineKey(lot.facilityId, req.facilityId);
      const matchingRoutes = context.routesByEndpoints.get(endpointKey);
      if (matchingRoutes === undefined) {
        items.push({ lotIdx, lot, route: undefined, routeIdx: -1, pairIdx, pairKey });
      } else {
        for (const route of matchingRoutes) {
          items.push({
            lotIdx,
            lot,
            route,
            routeIdx: context.routeIndexById.get(route.routeId)!,
            pairIdx,
            pairKey,
          });
        }
      }
    }
    items.sort((a, b) =>
      compareCandidateOrder(a, b, context.lotSortRankArr, context.routeSortRankArr),
    );
    result[reqIdx] = items;
  }

  context.diagCandidatesByRequest = result;
  return result;
}

const EMPTY_READONLY_MAP: ReadonlyMap<string, number> = new Map();

export function allocateTransfersWithContext(
  input: AllocationInput,
  context: AllocationContext,
  collectDiagnostics: boolean,
): AllocationResult {
  const {
    asOfHour,
    observedLots,
    routes,
    requests,
    staleThresholdHours,
    defaultProtectionWindowHours = 0,
    confirmedLotIds,
    excludedLotIds,
    unexcludedLotId,
    extraConfirmedLotId,
    lotOverride,
    onlyCandidateLotIdx,
    minDispatchHourByLotId,
  } = input;

  const {
    facilityById,
    medicineById,
    sortedRequests,
  } = context;

  const pairDemandByHour = getOrBuildPairDemandByHour(context, defaultProtectionWindowHours);

  const proposals: TransferProposal[] = [];
  const rejectedOptions: RejectedTransferOption[] = [];
  const requestSummaries: RequestAllocationSummary[] = [];

  let proposalCounter = 0;
  let totalAllocatedUnits = 0;
  let totalRemainingUnmetUnits = 0;

  if (!collectDiagnostics) {
    const staticByReq = getOrBuildStaticCandidates(context, observedLots, asOfHour);
    const remRouteCapArr = context.scratchRouteCap;
    remRouteCapArr.set(context.baseRouteCapArr);

    const lotsByPairArr = context.scratchLotsByPair;
    let overriddenPairIdx = -1;
    if (lotOverride !== undefined) {
      const ovIdx = lotOverride.lotIdx;
      const ovLot = lotOverride.lot;
      overriddenPairIdx = context.lotPairIdx[ovIdx]!;
      lotsByPairArr[overriddenPairIdx] = context.baseLotsByPairArr[overriddenPairIdx]!.map((item) =>
        item.lotId === ovLot.lotId ? ovLot : item,
      );
    }

    if (onlyCandidateLotIdx !== undefined) {
      if (lotOverride === undefined) {
        throw new Error('onlyCandidateLotIdx requires lotOverride to be provided.');
      }
      const ovLot = lotOverride.lot;
      const entries = context.staticOptionsByLotIdx![onlyCandidateLotIdx]!;
      let remLot = Math.max(0, ovLot.observedTotalUnits - ovLot.committedUnits);
      const allocatedFromLotByLotId = new Map<string, number>();
      let lastReqIdx = -1;
      let remNeed = 0;
      const pairIdx = context.lotPairIdx[onlyCandidateLotIdx]!;
      const reserveRule = context.pairReserveRules[pairIdx];
      const pairLots = lotsByPairArr[pairIdx]!;
      const pairDemand = context.pairDemands[pairIdx]!;
      const demandArr = pairDemandByHour[pairIdx]!;

      for (let eIdx = 0; eIdx < entries.length && remLot > 0; eIdx++) {
        const entry = entries[eIdx]!;
        if (entry.reqIdx !== lastReqIdx) {
          lastReqIdx = entry.reqIdx;
          remNeed = Math.max(0, sortedRequests[lastReqIdx]!.unmetUnits);
        }
        const opt = entry.opt;
        const remRouteCap = remRouteCapArr[opt.routeIdx]!;
        const cap = Math.min(remNeed, remLot, remRouteCap);
        const maxTransferable = computeMaxTransferableUnits({
          lotId: ovLot.lotId,
          facilityId: ovLot.facilityId,
          medicineId: ovLot.medicineId,
          donorLots: pairLots,
          hourlyDemand: pairDemand,
          precomputedDemandByHour: demandArr,
          alreadyFefoSorted: true,
          existingTransfersByLot: allocatedFromLotByLotId,
          defaultProtectionWindowHours,
          reserveRule,
        }, context.transferableWorkspace);
        const qty = Math.min(cap, maxTransferable);
        if (qty === 0) {
          continue;
        }
        const req = sortedRequests[lastReqIdx]!;
        const dispatchHour = req.dispatchHour !== undefined ? req.dispatchHour : asOfHour;
        proposalCounter += 1;
        proposals.push({
          transferId: `XFER-${String(proposalCounter).padStart(3, '0')}`,
          requestId: req.requestId,
          lotId: ovLot.lotId,
          fromFacilityId: ovLot.facilityId,
          toFacilityId: req.facilityId,
          medicineId: req.medicineId,
          routeId: opt.route.routeId,
          dispatchHour,
          arrivalHour: opt.arrivalHour,
          quantityUnits: qty,
          expiryHour: ovLot.expiryHour,
          confirmed: true,
        });
        remNeed -= qty;
        remLot -= qty;
        totalAllocatedUnits += qty;
        remRouteCapArr[opt.routeIdx] = remRouteCap - qty;
        allocatedFromLotByLotId.set(ovLot.lotId, totalAllocatedUnits);
      }

      lotsByPairArr[overriddenPairIdx] = context.baseLotsByPairArr[overriddenPairIdx]!;
      return {
        proposals,
        rejectedOptions,
        requestSummaries,
        ledgers: {
          remainingLotUnits: EMPTY_READONLY_MAP,
          remainingDonorReserveHeadroom: EMPTY_READONLY_MAP,
          remainingRouteCapacity: EMPTY_READONLY_MAP,
          remainingNeed: EMPTY_READONLY_MAP,
        },
        totalAllocatedUnits,
        totalRemainingUnmetUnits: 0,
      };
    }

    const remLotArr = context.scratchLotUnits;
    remLotArr.set(context.baseRemLotArr);
    if (lotOverride !== undefined) {
      remLotArr[lotOverride.lotIdx] = Math.max(
        0,
        lotOverride.lot.observedTotalUnits - lotOverride.lot.committedUnits,
      );
    }

    let excludedMask: Uint8Array | undefined;
    if (excludedLotIds !== undefined) {
      if (context.lastExcludedSet !== excludedLotIds) {
        const mask = new Uint8Array(observedLots.length);
        for (let i = 0; i < observedLots.length; i++) {
          if (excludedLotIds.has(observedLots[i]!.lotId)) {
            mask[i] = 1;
          }
        }
        context.excludedMask = mask;
        context.lastExcludedSet = excludedLotIds;
      }
      excludedMask = context.excludedMask!;
    }

    const scratchPairVer = context.scratchPairVer;
    scratchPairVer.fill(0);

    if (context.cachedMaxAtVer0Window !== defaultProtectionWindowHours) {
      context.cachedMaxAtVer0.fill(-1);
      context.cachedMaxAtVer0Window = defaultProtectionWindowHours;
    }
    const cachedMaxAtVer0 = context.cachedMaxAtVer0;

    const allocatedFromLotByLotId = new Map<string, number>();

    for (let reqIdx = 0; reqIdx < sortedRequests.length; reqIdx++) {
      const req = sortedRequests[reqIdx]!;
      let remNeed = Math.max(0, req.unmetUnits);
      const staticOptions = staticByReq[reqIdx]!;
      if (remNeed === 0 || staticOptions.length === 0) {
        totalRemainingUnmetUnits += remNeed;
        continue;
      }

      const dispatchHour = req.dispatchHour !== undefined ? req.dispatchHour : asOfHour;

      for (let oIdx = 0; oIdx < staticOptions.length; oIdx++) {
        if (remNeed === 0) {
          break;
        }

        const opt = staticOptions[oIdx]!;
        const lot =
          lotOverride !== undefined && opt.lotIdx === lotOverride.lotIdx
            ? lotOverride.lot
            : observedLots[opt.lotIdx]!;
        if (
          excludedMask !== undefined &&
          excludedMask[opt.lotIdx] === 1 &&
          lot.lotId !== unexcludedLotId
        ) {
          continue;
        }

        const remLot = remLotArr[opt.lotIdx]!;
        const remRouteCap = remRouteCapArr[opt.routeIdx]!;
        const cap = Math.min(remNeed, remLot, remRouteCap);
        if (cap === 0) {
          continue;
        }

        const pairVer = scratchPairVer[opt.pairIdx]!;
        let maxTransferable: number;
        if (pairVer === 0 && opt.pairIdx !== overriddenPairIdx) {
          const cached = cachedMaxAtVer0[opt.lotIdx]!;
          if (cached !== -1) {
            maxTransferable = cached;
          } else {
            const reserveRule = context.pairReserveRules[opt.pairIdx];
            maxTransferable = computeMaxTransferableUnits({
              lotId: lot.lotId,
              facilityId: lot.facilityId,
              medicineId: lot.medicineId,
              donorLots: lotsByPairArr[opt.pairIdx]!,
              hourlyDemand: context.pairDemands[opt.pairIdx]!,
              precomputedDemandByHour: pairDemandByHour[opt.pairIdx]!,
              alreadyFefoSorted: true,
              existingTransfersByLot: allocatedFromLotByLotId,
              defaultProtectionWindowHours,
                          reserveRule,
          }, context.transferableWorkspace);
            cachedMaxAtVer0[opt.lotIdx] = maxTransferable;
          }
        } else {
          const reserveRule = context.pairReserveRules[opt.pairIdx];
          maxTransferable = computeMaxTransferableUnits({
            lotId: lot.lotId,
            facilityId: lot.facilityId,
            medicineId: lot.medicineId,
            donorLots: lotsByPairArr[opt.pairIdx]!,
            hourlyDemand: context.pairDemands[opt.pairIdx]!,
            precomputedDemandByHour: pairDemandByHour[opt.pairIdx]!,
            alreadyFefoSorted: true,
            existingTransfersByLot: allocatedFromLotByLotId,
            defaultProtectionWindowHours,
            reserveRule,
          }, context.transferableWorkspace);
        }

        const qty = Math.min(cap, maxTransferable);
        if (qty === 0) {
          continue;
        }

        const confirmed =
          lot.lotId === extraConfirmedLotId ||
          isLotConfirmedForAllocation(lot, asOfHour, staleThresholdHours, confirmedLotIds);
        proposalCounter += 1;
        proposals.push({
          transferId: `XFER-${String(proposalCounter).padStart(3, '0')}`,
          requestId: req.requestId,
          lotId: lot.lotId,
          fromFacilityId: lot.facilityId,
          toFacilityId: req.facilityId,
          medicineId: req.medicineId,
          routeId: opt.route.routeId,
          dispatchHour,
          arrivalHour: opt.arrivalHour,
          quantityUnits: qty,
          expiryHour: lot.expiryHour,
          confirmed,
        });

        remNeed -= qty;
        totalAllocatedUnits += qty;

        remLotArr[opt.lotIdx] = remLot - qty;
        remRouteCapArr[opt.routeIdx] = remRouteCap - qty;
        scratchPairVer[opt.pairIdx] = pairVer + 1;
        allocatedFromLotByLotId.set(
          lot.lotId,
          (allocatedFromLotByLotId.get(lot.lotId) ?? 0) + qty,
        );
      }

      totalRemainingUnmetUnits += remNeed;
    }

    if (overriddenPairIdx !== -1) {
      lotsByPairArr[overriddenPairIdx] = context.baseLotsByPairArr[overriddenPairIdx]!;
    }

    return {
      proposals,
      rejectedOptions,
      requestSummaries,
      ledgers: {
        remainingLotUnits: EMPTY_READONLY_MAP,
        remainingDonorReserveHeadroom: EMPTY_READONLY_MAP,
        remainingRouteCapacity: EMPTY_READONLY_MAP,
        remainingNeed: EMPTY_READONLY_MAP,
      },
      totalAllocatedUnits,
      totalRemainingUnmetUnits,
    };
  }

  const remRouteCapArr = context.scratchRouteCap;
  remRouteCapArr.set(context.baseRouteCapArr);

  const remLotArr = context.scratchLotUnits;
  const lotConfirmedArr = new Uint8Array(observedLots.length);
  const lotsByPairArr = context.scratchLotsByPair;
  const modifiedPairs: number[] = [];
  if (observedLots === context.baseObservedLots) {
    remLotArr.set(context.baseRemLotArr);
    for (let i = 0; i < observedLots.length; i++) {
      lotConfirmedArr[i] = isLotConfirmedForAllocation(
        observedLots[i]!,
        asOfHour,
        staleThresholdHours,
        confirmedLotIds,
      )
        ? 1
        : 0;
    }
  } else {
    for (let i = 0; i < observedLots.length; i++) {
      const lot = observedLots[i]!;
      remLotArr[i] = Math.max(0, lot.observedTotalUnits - lot.committedUnits);
      lotConfirmedArr[i] = isLotConfirmedForAllocation(
        lot,
        asOfHour,
        staleThresholdHours,
        confirmedLotIds,
      )
        ? 1
        : 0;
      if (lot !== context.baseObservedLots[i]) {
        const pIdx = context.lotPairIdx[i]!;
        lotsByPairArr[pIdx] = lotsByPairArr[pIdx]!.map((item) =>
          item.lotId === lot.lotId ? lot : item,
        );
        modifiedPairs.push(pIdx);
      }
    }
  }

  const remainingDonorReserveHeadroom = new Map<string, number>();
  const allocatedFromLotByLotId = new Map<string, number>();
  const staleReasonByLotIdx = new Array<DecisionReason | undefined>(observedLots.length);

  const remainingNeed = new Map<string, number>();
  for (const req of requests) {
    remainingNeed.set(req.requestId, Math.max(0, req.unmetUnits));
  }

  const diagByReq = getOrBuildDiagCandidates(context);

  for (let reqIdx = 0; reqIdx < sortedRequests.length; reqIdx++) {
    const req = sortedRequests[reqIdx]!;
    const initialNeed = Math.max(0, req.unmetUnits);
    let remNeed = remainingNeed.get(req.requestId)!;
    const recipientFacility = facilityById.get(req.facilityId);
    const medicine = medicineById.get(req.medicineId);

    if (remNeed === 0 || recipientFacility === undefined || medicine === undefined) {
      requestSummaries.push({
        requestId: req.requestId,
        facilityId: req.facilityId,
        medicineId: req.medicineId,
        initialNeedUnits: initialNeed,
        allocatedUnits: 0,
        remainingUnmetUnits: remNeed,
        reasons: [],
      });
      totalRemainingUnmetUnits += remNeed;
      continue;
    }

    const dispatchHour = req.dispatchHour !== undefined ? req.dispatchHour : asOfHour;
    const diagTemplates = diagByReq[reqIdx]!;
    let allocatedForRequest = 0;

    for (let passConfirmed = 1; passConfirmed >= 0 && remNeed > 0; passConfirmed--) {
      for (let tIdx = 0; tIdx < diagTemplates.length; tIdx++) {
        if (remNeed === 0) {
          break;
        }
        const tpl = diagTemplates[tIdx]!;
        if (lotConfirmedArr[tpl.lotIdx] !== passConfirmed) {
          continue;
        }

        const lot = observedLots[tpl.lotIdx]!;
        const route = tpl.route;
        const confirmed = passConfirmed === 1;
        const routeId = route !== undefined ? route.routeId : null;

        if (excludedLotIds !== undefined && excludedLotIds.has(lot.lotId)) {
          let staleReason = staleReasonByLotIdx[tpl.lotIdx];
          if (staleReason === undefined) {
            staleReason = reasonStaleCount({
              lotId: lot.lotId,
              facilityId: lot.facilityId,
              countAgeHours: Math.max(0, asOfHour - lot.countTimestampHour),
              staleThresholdHours:
                staleThresholdHours !== undefined ? staleThresholdHours : null,
              verificationRequired: lot.verificationRequired === true,
            });
            staleReasonByLotIdx[tpl.lotIdx] = staleReason;
          }
          rejectedOptions.push({
            requestId: req.requestId,
            recipientFacilityId: req.facilityId,
            donorFacilityId: lot.facilityId,
            lotId: lot.lotId,
            medicineId: req.medicineId,
            routeId,
            reasons: [staleReason],
          });
          continue;
        }

        const remLot = remLotArr[tpl.lotIdx]!;
        const remRouteCap = tpl.routeIdx !== -1 ? remRouteCapArr[tpl.routeIdx]! : 0;

        const lotSnapshot: ObservedLot =
          remLot + lot.committedUnits === lot.observedTotalUnits
            ? lot
            : {
                ...lot,
                observedTotalUnits: remLot + lot.committedUnits,
              };

        const lotMinDispatchHour = minDispatchHourByLotId?.get(lot.lotId);
        const lotDispatchHour =
          lotMinDispatchHour !== undefined ? Math.max(dispatchHour, lotMinDispatchHour) : dispatchHour;
        const eligibility = evaluateTransferEligibility({
          donorLot: lotSnapshot,
          route,
          recipientFacility,
          medicine,
          dispatchHour: lotDispatchHour,
          needByHour: req.needByHour,
          remainingRouteCapacity: remRouteCap,
        });

        if (!eligibility.eligible) {
          rejectedOptions.push({
            requestId: req.requestId,
            recipientFacilityId: req.facilityId,
            donorFacilityId: lot.facilityId,
            lotId: lot.lotId,
            medicineId: req.medicineId,
            routeId,
            reasons: eligibility.rejectedReasons,
          });
          continue;
        }

        const donorPairKey = tpl.pairKey;
        const pairLots = lotsByPairArr[tpl.pairIdx]!;
        const pairDemand = context.pairDemands[tpl.pairIdx]!;
        const reserveRule = context.pairReserveRules[tpl.pairIdx];

        const maxTransferable = computeMaxTransferableUnits({
          lotId: lot.lotId,
          facilityId: lot.facilityId,
          medicineId: lot.medicineId,
          donorLots: pairLots,
          hourlyDemand: pairDemand,
          precomputedDemandByHour: pairDemandByHour[tpl.pairIdx]!,
          alreadyFefoSorted: true,
          existingTransfersByLot: allocatedFromLotByLotId,
          defaultProtectionWindowHours,
          ...(reserveRule !== undefined ? { reserveRule } : {}),
        }, context.transferableWorkspace);

        if (maxTransferable === 0) {
          remainingDonorReserveHeadroom.set(donorPairKey, 0);
          const evalRes = evaluateDonorReserve({
            facilityId: lot.facilityId,
            medicineId: lot.medicineId,
            donorLots: pairLots,
            hourlyDemand: pairDemand,
            proposedTransfersByLot: allocatedFromLotByLotId,
            defaultProtectionWindowHours,
            reserveRule,
          });
          rejectedOptions.push({
            requestId: req.requestId,
            recipientFacilityId: req.facilityId,
            donorFacilityId: lot.facilityId,
            lotId: lot.lotId,
            medicineId: req.medicineId,
            routeId: route!.routeId,
            reasons: [
              reasonDonorReserve({
                facilityId: lot.facilityId,
                medicineId: lot.medicineId,
                lotId: lot.lotId,
                maxTransferableUnits: 0,
                retainedFloorUnits: evalRes.retainedFloorUnits,
                unmetDonorDemandUnits: evalRes.unmetDonorDemandUnits,
              }),
            ],
          });
          continue;
        }

        const qty = Math.min(remNeed, maxTransferable, remLot, remRouteCap);
        proposalCounter += 1;
        proposals.push({
          transferId: `XFER-${String(proposalCounter).padStart(3, '0')}`,
          requestId: req.requestId,
          lotId: lot.lotId,
          fromFacilityId: lot.facilityId,
          toFacilityId: req.facilityId,
          medicineId: req.medicineId,
          routeId: route!.routeId,
          dispatchHour: lotDispatchHour,
          arrivalHour: eligibility.arrivalHour!,
          quantityUnits: qty,
          expiryHour: lot.expiryHour,
          confirmed,
        });

        remNeed -= qty;
        allocatedForRequest += qty;
        totalAllocatedUnits += qty;

        remainingNeed.set(req.requestId, remNeed);
        remLotArr[tpl.lotIdx] = remLot - qty;
        remRouteCapArr[tpl.routeIdx] = remRouteCap - qty;
        allocatedFromLotByLotId.set(
          lot.lotId,
          (allocatedFromLotByLotId.get(lot.lotId) ?? 0) + qty,
        );
        remainingDonorReserveHeadroom.set(donorPairKey, Math.max(0, maxTransferable - qty));
      }
    }

    const requestReasons: DecisionReason[] = [];
    if (remNeed > 0) {
      if (allocatedForRequest === 0) {
        requestReasons.push(
          reasonNoFeasibleDonor({
            facilityId: req.facilityId,
            medicineId: req.medicineId,
            remainingNeedUnits: remNeed,
          }),
        );
      }
      requestReasons.push(
        reasonResidualGap({
          facilityId: req.facilityId,
          medicineId: req.medicineId,
          unmetUnits: remNeed,
          firstShortageHour: req.needByHour,
        }),
      );
    }

    requestSummaries.push({
      requestId: req.requestId,
      facilityId: req.facilityId,
      medicineId: req.medicineId,
      initialNeedUnits: initialNeed,
      allocatedUnits: allocatedForRequest,
      remainingUnmetUnits: remNeed,
      reasons: requestReasons,
    });

    totalRemainingUnmetUnits += remNeed;
  }

  for (let i = 0; i < modifiedPairs.length; i++) {
    const pIdx = modifiedPairs[i]!;
    lotsByPairArr[pIdx] = context.baseLotsByPairArr[pIdx]!;
  }

  const remainingRouteCapacity = new Map<string, number>();
  for (let i = 0; i < routes.length; i++) {
    remainingRouteCapacity.set(routes[i]!.routeId, remRouteCapArr[i]!);
  }
  const remainingLotUnits = new Map<string, number>();
  for (let i = 0; i < observedLots.length; i++) {
    remainingLotUnits.set(observedLots[i]!.lotId, remLotArr[i]!);
  }

  return {
    proposals,
    rejectedOptions,
    requestSummaries,
    ledgers: {
      remainingLotUnits,
      remainingDonorReserveHeadroom,
      remainingRouteCapacity,
      remainingNeed,
    },
    totalAllocatedUnits,
    totalRemainingUnmetUnits,
  };
}

export function allocateTransfers(input: AllocationInput): AllocationResult {
  return allocateTransfersWithContext(input, prepareAllocationContext(input), true);
}
