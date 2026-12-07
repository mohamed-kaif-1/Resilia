import type { DashboardSimulationState } from '../domain/engine';
import type { FacilityMedicineProjection, LotRiskItem } from '../domain/projection';
import {
  facilityMedicineKey,
  type DecisionReasonCode,
  type Facility,
  type Medicine,
} from '../domain/types';

export interface NameLookup {
  readonly facilityName: (facilityId: string) => string;
  readonly medicineName: (medicineId: string) => string;
}

export function createNameLookup(
  facilities: readonly Facility[],
  medicines: readonly Medicine[],
): NameLookup {
  const facilityMap = new Map(facilities.map((f) => [f.facilityId, f.name]));
  const medicineMap = new Map(medicines.map((m) => [m.medicineId, m.name]));
  return {
    facilityName: (id: string) => facilityMap.get(id) ?? id,
    medicineName: (id: string) => medicineMap.get(id) ?? id,
  };
}

const PLAIN_REASON_LABELS: Readonly<Record<DecisionReasonCode, string>> = {
  STALE_COUNT: 'Stock count needs updating',
  DONOR_RESERVE: 'Donor reserve protected',
  EXPIRY_AT_ARRIVAL: 'Stock expires before arrival',
  EXPIRY_BEFORE_USE: 'Insufficient shelf life after arrival',
  ROUTE_UNAVAILABLE: 'Route unavailable',
  STORAGE_INCOMPATIBLE: 'Storage type incompatible',
  ARRIVAL_AFTER_DEADLINE: 'Arrives after need deadline',
  INSUFFICIENT_ROUTE_CAPACITY: 'Route capacity exceeded',
  CHECK_TOO_LATE: 'Confirmation arrived after dispatch cutoff',
  RESIDUAL_GAP: 'Remaining unmet need',
  LATE_PROCUREMENT: 'Replenishment arrives after shortage starts',
  NO_FEASIBLE_DONOR: 'No eligible donor available',
  CONFIRMED_FALLBACK: 'Confirmed fallback stock reserved',
  VERIFICATION_CHANGED_PLAN: 'Verification updated transfer plan',
  VERIFICATION_UNNEEDED: 'Verification would not change plan',
  COMMITTED_STOCK: 'Committed stock excluded',
};

export function formatReasonPlainLabel(code: DecisionReasonCode): string {
  return PLAIN_REASON_LABELS[code];
}

export function formatEvidencePairs(
  evidence: Readonly<Record<string, string | number | boolean | null>>,
): string {
  return Object.entries(evidence)
    .map(([key, value]) => `${key}=${String(value)}`)
    .join(', ');
}

export function buildVerificationRequiredLookup(
  lots: readonly {
    readonly lotId: string;
    readonly verificationRequired?: boolean | undefined;
  }[],
): ReadonlyMap<string, boolean> {
  return new Map(lots.map((lot) => [lot.lotId, lot.verificationRequired === true] as const));
}

export function isObservedLotStale(
  lotId: string,
  countAgeHours: number,
  staleLotIds: ReadonlySet<string>,
  staleThresholdHours: number | undefined,
  verificationRequired?: boolean,
): boolean {
  if (verificationRequired === true || staleLotIds.has(lotId)) {
    return true;
  }
  return staleThresholdHours !== undefined && countAgeHours >= staleThresholdHours;
}

export function findDefaultPairKey(pairs: readonly FacilityMedicineProjection[]): string {
  const shortagePairs = pairs
    .filter((pair) => pair.firstShortageHour !== null)
    .sort((a, b) => {
      const hourDiff = (a.firstShortageHour ?? 0) - (b.firstShortageHour ?? 0);
      if (hourDiff !== 0) {
        return hourDiff;
      }
      return b.bridgeDemandUnits - a.bridgeDemandUnits;
    });
  const target = shortagePairs[0] ?? pairs[0];
  return target ? facilityMedicineKey(target.facilityId, target.medicineId) : '';
}

export interface PrimaryShortageCaseSummary {
  readonly pair: FacilityMedicineProjection | null;
  readonly facilityId: string | null;
  readonly facilityName: string;
  readonly medicineId: string | null;
  readonly medicineName: string;
  readonly firstShortageHour: number | null;
  readonly requiredUnits: number;
  readonly confirmedUnits: number;
  readonly remainingUnmetUnits: number;
  readonly totalShortagePairs: number;
}

export function derivePrimaryShortageCase(
  state: DashboardSimulationState,
  preferredPairKey: string,
): PrimaryShortageCaseSummary {
  const lookup = createNameLookup(state.scenario.facilities, state.scenario.medicines);
  const pairs = state.baseline.byFacilityMedicine;
  const shortagePairs = pairs.filter((pair) => pair.firstShortageHour !== null);

  const preferredPair =
    pairs.find(
      (pair) => facilityMedicineKey(pair.facilityId, pair.medicineId) === preferredPairKey,
    ) ?? null;

  const activePair =
    preferredPair && preferredPair.firstShortageHour !== null
      ? preferredPair
      : shortagePairs[0] ?? preferredPair ?? pairs[0] ?? null;

  if (!activePair) {
    return {
      pair: null,
      facilityId: null,
      facilityName: 'No facility configured',
      medicineId: null,
      medicineName: 'No medicine configured',
      firstShortageHour: null,
      requiredUnits: 0,
      confirmedUnits: 0,
      remainingUnmetUnits: 0,
      totalShortagePairs: 0,
    };
  }

  const reqSummary = state.activeAllocation.requestSummaries.find(
    (s) =>
      s.facilityId === activePair.facilityId && s.medicineId === activePair.medicineId,
  );

  const requiredUnits = reqSummary ? reqSummary.initialNeedUnits : activePair.bridgeDemandUnits;
  const confirmedUnits = reqSummary ? reqSummary.allocatedUnits : 0;
  const remainingUnmetUnits = reqSummary
    ? reqSummary.remainingUnmetUnits
    : activePair.bridgeDemandUnits;

  return {
    pair: activePair,
    facilityId: activePair.facilityId,
    facilityName: lookup.facilityName(activePair.facilityId),
    medicineId: activePair.medicineId,
    medicineName: lookup.medicineName(activePair.medicineId),
    firstShortageHour: activePair.firstShortageHour,
    requiredUnits,
    confirmedUnits,
    remainingUnmetUnits,
    totalShortagePairs: shortagePairs.length,
  };
}

export interface FacilityOverviewLine {
  readonly facilityId: string;
  readonly name: string;
  readonly summaryLine: string;
}

export function summarizeFacilityOverview(
  state: DashboardSimulationState,
): readonly FacilityOverviewLine[] {
  const { scenario, baseline, verification } = state;
  const staleSet = new Set(verification.staleLotIds);
  const shortagePairs = baseline.byFacilityMedicine.filter((p) => p.firstShortageHour !== null);

  return scenario.facilities.map((facility) => {
    const facilityShortages = shortagePairs.filter((p) => p.facilityId === facility.facilityId);
    const facilityLots = scenario.observedLots.filter((l) => l.facilityId === facility.facilityId);
    let recordedTotal = 0;
    let confirmedTotal = 0;
    let needsCheckUnits = 0;

    for (const lot of facilityLots) {
      recordedTotal += lot.observedTotalUnits;
      const aboveCommitted = Math.max(0, lot.observedTotalUnits - lot.committedUnits);
      const countAge = Math.max(0, scenario.asOfHour - lot.countTimestampHour);
      if (
        isObservedLotStale(
          lot.lotId,
          countAge,
          staleSet,
          scenario.staleThresholdHours,
          lot.verificationRequired,
        )
      ) {
        needsCheckUnits += aboveCommitted;
      } else {
        confirmedTotal += aboveCommitted;
      }
    }

    let summaryLine: string;
    if (facilityShortages.length > 0 && facilityLots.length === 0) {
      const earliest = facilityShortages[0]!;
      summaryLine = `demand from h${earliest.firstShortageHour} (${earliest.bridgeDemandUnits} units needed)`;
    } else if (facilityShortages.length > 0) {
      const earliest = facilityShortages[0]!;
      summaryLine = `demand from h${earliest.firstShortageHour}; ${recordedTotal} recorded`;
    } else if (needsCheckUnits > 0) {
      summaryLine = `${recordedTotal} recorded (stock count needs updating)`;
    } else if (confirmedTotal > 0) {
      summaryLine = `${confirmedTotal} confirmed stock`;
    } else if (facilityLots.length > 0) {
      summaryLine = `${recordedTotal} recorded (committed or reserved)`;
    } else {
      summaryLine = 'no stock on hand';
    }

    return {
      facilityId: facility.facilityId,
      name: facility.name,
      summaryLine,
    };
  });
}

export interface FacilityMedicineInventoryRow {
  readonly facility: Facility;
  readonly lotCount: number;
  readonly recordedUnits: number;
  readonly committedUnits: number;
  readonly confirmedTransferableUnits: number;
  readonly needsVerificationUnits: number;
  readonly expiringUnits: number;
  readonly firstOutdatedLotId: string | null;
  readonly bridgeNeedUnits: number;
  readonly firstShortageHour: number | null;
}

export interface MedicineInventorySummary {
  readonly medicineLots: readonly LotRiskItem[];
  readonly outdatedLots: readonly LotRiskItem[];
  readonly expiringLots: readonly LotRiskItem[];
  readonly facilityRows: readonly FacilityMedicineInventoryRow[];
}

export function summarizeMedicineByFacility(
  state: DashboardSimulationState,
  medicineId: string,
): MedicineInventorySummary {
  const { scenario, baseline, verification, simulation } = state;
  const staleSet = new Set(verification.staleLotIds);
  const verificationRequiredByLotId = buildVerificationRequiredLookup(scenario.observedLots);
  const summaryByLot = new Map(simulation.lotSummaries.map((item) => [item.lotId, item]));
  const medicineLots = baseline.lotRiskQueue.filter((lot) => lot.medicineId === medicineId);

  const facilityRows: FacilityMedicineInventoryRow[] = scenario.facilities.map((facility) => {
    const lots = medicineLots.filter((lot) => lot.facilityId === facility.facilityId);
    let recordedUnits = 0;
    let committedUnits = 0;
    let confirmedTransferableUnits = 0;
    let needsVerificationUnits = 0;
    let expiringUnits = 0;
    let firstOutdatedLotId: string | null = null;

    for (const lot of lots) {
      recordedUnits += lot.observedTotalUnits;
      committedUnits += lot.committedUnits;
      const availableAboveCommitted = Math.max(0, lot.observedTotalUnits - lot.committedUnits);
      const stale = isObservedLotStale(
        lot.lotId,
        lot.countAgeHours,
        staleSet,
        scenario.staleThresholdHours,
        verificationRequiredByLotId.get(lot.lotId),
      );
      if (stale) {
        needsVerificationUnits += availableAboveCommitted;
        if (firstOutdatedLotId === null) {
          firstOutdatedLotId = lot.lotId;
        }
      } else {
        confirmedTransferableUnits += availableAboveCommitted;
      }
      const simSummary = summaryByLot.get(lot.lotId);
      const waste = simSummary?.expiredWasteUnits ?? lot.projectedWasteUnits;
      if (lot.expiresWithinHorizon || waste > 0) {
        expiringUnits += waste > 0 ? waste : availableAboveCommitted;
      }
    }

    const pairProjection = baseline.byFacilityMedicine.find(
      (p) => p.facilityId === facility.facilityId && p.medicineId === medicineId,
    );
    const bridgeNeedUnits =
      pairProjection && pairProjection.firstShortageHour !== null
        ? pairProjection.bridgeDemandUnits
        : 0;

    return {
      facility,
      lotCount: lots.length,
      recordedUnits,
      committedUnits,
      confirmedTransferableUnits,
      needsVerificationUnits,
      expiringUnits,
      firstOutdatedLotId,
      bridgeNeedUnits,
      firstShortageHour: pairProjection?.firstShortageHour ?? null,
    };
  });

  const outdatedLots = medicineLots.filter((lot) =>
    isObservedLotStale(
      lot.lotId,
      lot.countAgeHours,
      staleSet,
      scenario.staleThresholdHours,
      verificationRequiredByLotId.get(lot.lotId),
    ),
  );
  const expiringLots = medicineLots.filter((lot) => {
    const simSummary = summaryByLot.get(lot.lotId);
    const activeWaste = simSummary?.expiredWasteUnits ?? lot.projectedWasteUnits;
    return lot.expiresWithinHorizon || activeWaste > 0;
  });

  return {
    medicineLots,
    outdatedLots,
    expiringLots,
    facilityRows,
  };
}
