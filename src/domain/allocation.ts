import { evaluateTransferEligibility } from './eligibility';
import {
  reasonDonorReserve,
  reasonNoFeasibleDonor,
  reasonResidualGap,
  reasonStaleCount,
} from './reasons';
import { computeMaxTransferableForLot } from './reserve';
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

interface CandidateOption {
  readonly lot: ObservedLot;
  readonly route: Route | undefined;
  readonly confirmed: boolean;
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

export function allocateTransfers(input: AllocationInput): AllocationResult {
  const {
    asOfHour,
    facilities,
    medicines,
    observedLots,
    routes,
    requests,
    reserveRules = [],
    hourlyDemand = [],
    staleThresholdHours,
    defaultProtectionWindowHours = 0,
    confirmedLotIds,
    excludedLotIds,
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
  const remainingRouteCapacity = new Map<string, number>();
  for (const route of routes) {
    remainingRouteCapacity.set(route.routeId, route.capacityUnits);
    const key = facilityMedicineKey(route.fromFacilityId, route.toFacilityId);
    const list = routesByEndpoints.get(key);
    if (list !== undefined) {
      list.push(route);
    } else {
      routesByEndpoints.set(key, [route]);
    }
  }

  const remainingLotUnits = new Map<string, number>();
  const lotById = new Map<string, ObservedLot>();
  for (const lot of observedLots) {
    lotById.set(lot.lotId, lot);
    remainingLotUnits.set(lot.lotId, Math.max(0, lot.observedTotalUnits - lot.committedUnits));
  }

  const remainingDonorReserveHeadroom = new Map<string, number>();
  const allocatedFromLotByLotId = new Map<string, number>();

  const remainingNeed = new Map<string, number>();
  for (const req of requests) {
    remainingNeed.set(req.requestId, Math.max(0, req.unmetUnits));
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

  const proposals: TransferProposal[] = [];
  const rejectedOptions: RejectedTransferOption[] = [];
  const requestSummaries: RequestAllocationSummary[] = [];

  let proposalCounter = 0;
  let totalAllocatedUnits = 0;
  let totalRemainingUnmetUnits = 0;

  for (const req of sortedRequests) {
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
    const candidates: CandidateOption[] = [];

    for (const lot of observedLots) {
      if (lot.facilityId === req.facilityId || lot.medicineId !== req.medicineId) {
        continue;
      }
      const confirmed = isLotConfirmedForAllocation(
        lot,
        asOfHour,
        staleThresholdHours,
        confirmedLotIds,
      );
      const endpointKey = facilityMedicineKey(lot.facilityId, req.facilityId);
      const matchingRoutes = routesByEndpoints.get(endpointKey);
      if (matchingRoutes === undefined) {
        candidates.push({ lot, route: undefined, confirmed });
      } else {
        for (const route of matchingRoutes) {
          candidates.push({ lot, route, confirmed });
        }
      }
    }

    candidates.sort((a, b) => {
      if (a.confirmed !== b.confirmed) {
        return a.confirmed ? -1 : 1;
      }
      const travelA = a.route !== undefined ? a.route.travelHours : Number.MAX_SAFE_INTEGER;
      const travelB = b.route !== undefined ? b.route.travelHours : Number.MAX_SAFE_INTEGER;
      if (travelA !== travelB) {
        return travelA - travelB;
      }
      if (a.lot.expiryHour !== b.lot.expiryHour) {
        return a.lot.expiryHour - b.lot.expiryHour;
      }
      const facCmp = a.lot.facilityId.localeCompare(b.lot.facilityId);
      if (facCmp !== 0) {
        return facCmp;
      }
      const lotCmp = a.lot.lotId.localeCompare(b.lot.lotId);
      if (lotCmp !== 0) {
        return lotCmp;
      }
      return a.route!.routeId.localeCompare(b.route!.routeId);
    });

    let allocatedForRequest = 0;

    for (const candidate of candidates) {
      if (remNeed === 0) {
        break;
      }

      const { lot, route, confirmed } = candidate;
      const routeId = route !== undefined ? route.routeId : null;

      if (excludedLotIds !== undefined && excludedLotIds.has(lot.lotId)) {
        rejectedOptions.push({
          requestId: req.requestId,
          recipientFacilityId: req.facilityId,
          donorFacilityId: lot.facilityId,
          lotId: lot.lotId,
          medicineId: req.medicineId,
          routeId,
          reasons: [
            reasonStaleCount({
              lotId: lot.lotId,
              facilityId: lot.facilityId,
              countAgeHours: Math.max(0, asOfHour - lot.countTimestampHour),
              staleThresholdHours: staleThresholdHours !== undefined ? staleThresholdHours : null,
              verificationRequired: lot.verificationRequired === true,
            }),
          ],
        });
        continue;
      }

      const remLot = remainingLotUnits.get(lot.lotId)!;
      const remRouteCap = route !== undefined ? remainingRouteCapacity.get(route.routeId)! : 0;

      const lotSnapshot: ObservedLot = {
        ...lot,
        observedTotalUnits: remLot + lot.committedUnits,
      };

      const eligibility = evaluateTransferEligibility({
        donorLot: lotSnapshot,
        route,
        recipientFacility,
        medicine,
        dispatchHour,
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

      const donorPairKey = facilityMedicineKey(lot.facilityId, lot.medicineId);
      const reserveRule = reserveRuleByPair.get(donorPairKey);
      const reserveResult = computeMaxTransferableForLot({
        lotId: lot.lotId,
        facilityId: lot.facilityId,
        medicineId: lot.medicineId,
        donorLots: observedLots,
        hourlyDemand,
        existingTransfersByLot: allocatedFromLotByLotId,
        defaultProtectionWindowHours,
        ...(reserveRule !== undefined ? { reserveRule } : {}),
      });

      const maxTransferable = reserveResult.maxTransferableUnits;
      if (maxTransferable === 0) {
        remainingDonorReserveHeadroom.set(donorPairKey, 0);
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
              retainedFloorUnits: reserveResult.evaluation.retainedFloorUnits,
              unmetDonorDemandUnits: reserveResult.evaluation.unmetDonorDemandUnits,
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
        dispatchHour,
        arrivalHour: eligibility.arrivalHour!,
        quantityUnits: qty,
        expiryHour: lot.expiryHour,
        confirmed,
      });

      remNeed -= qty;
      allocatedForRequest += qty;
      totalAllocatedUnits += qty;

      remainingNeed.set(req.requestId, remNeed);
      remainingLotUnits.set(lot.lotId, remLot - qty);
      remainingRouteCapacity.set(route!.routeId, remRouteCap - qty);
      allocatedFromLotByLotId.set(
        lot.lotId,
        (allocatedFromLotByLotId.get(lot.lotId) ?? 0) + qty,
      );
      remainingDonorReserveHeadroom.set(donorPairKey, Math.max(0, maxTransferable - qty));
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

    totalRemainingUnmetUnits += remNeed;
    requestSummaries.push({
      requestId: req.requestId,
      facilityId: req.facilityId,
      medicineId: req.medicineId,
      initialNeedUnits: initialNeed,
      allocatedUnits: allocatedForRequest,
      remainingUnmetUnits: remNeed,
      reasons: requestReasons,
    });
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
