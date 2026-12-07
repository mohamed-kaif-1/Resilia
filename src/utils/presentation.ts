import type { DashboardSimulationState } from '../domain/engine';
import type { FacilityMedicineProjection } from '../domain/projection';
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
