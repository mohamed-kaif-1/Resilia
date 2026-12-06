import type { DecisionReason, DecisionReasonCode, DecisionReasonSeverity, EvidenceValue } from './types';

export const ALL_DECISION_REASON_CODES: readonly DecisionReasonCode[] = [
  'STALE_COUNT',
  'DONOR_RESERVE',
  'EXPIRY_AT_ARRIVAL',
  'EXPIRY_BEFORE_USE',
  'ROUTE_UNAVAILABLE',
  'STORAGE_INCOMPATIBLE',
  'ARRIVAL_AFTER_DEADLINE',
  'INSUFFICIENT_ROUTE_CAPACITY',
  'CHECK_TOO_LATE',
  'RESIDUAL_GAP',
  'LATE_PROCUREMENT',
  'NO_FEASIBLE_DONOR',
  'CONFIRMED_FALLBACK',
  'VERIFICATION_CHANGED_PLAN',
  'VERIFICATION_UNNEEDED',
  'COMMITTED_STOCK',
] as const;

export const REASON_DEFAULT_SEVERITY: Readonly<Record<DecisionReasonCode, DecisionReasonSeverity>> = {
  STALE_COUNT: 'warning',
  DONOR_RESERVE: 'warning',
  EXPIRY_AT_ARRIVAL: 'critical',
  EXPIRY_BEFORE_USE: 'warning',
  ROUTE_UNAVAILABLE: 'warning',
  STORAGE_INCOMPATIBLE: 'warning',
  ARRIVAL_AFTER_DEADLINE: 'warning',
  INSUFFICIENT_ROUTE_CAPACITY: 'warning',
  CHECK_TOO_LATE: 'warning',
  RESIDUAL_GAP: 'critical',
  LATE_PROCUREMENT: 'critical',
  NO_FEASIBLE_DONOR: 'critical',
  CONFIRMED_FALLBACK: 'info',
  VERIFICATION_CHANGED_PLAN: 'info',
  VERIFICATION_UNNEEDED: 'info',
  COMMITTED_STOCK: 'warning',
};

export function createDecisionReason(
  code: DecisionReasonCode,
  summary: string,
  evidence: Readonly<Record<string, EvidenceValue>>,
  severity: DecisionReasonSeverity = REASON_DEFAULT_SEVERITY[code],
): DecisionReason {
  return {
    code,
    severity,
    summary,
    evidence: { ...evidence },
  };
}

export function reasonStaleCount(params: {
  readonly lotId: string;
  readonly facilityId: string;
  readonly countAgeHours: number;
  readonly staleThresholdHours: number | null;
  readonly verificationRequired: boolean;
}): DecisionReason {
  const detail = params.verificationRequired
    ? 'marked verification required'
    : `count age ${params.countAgeHours}h >= ${params.staleThresholdHours ?? 0}h threshold`;
  return createDecisionReason(
    'STALE_COUNT',
    `Lot ${params.lotId} at ${params.facilityId} has a stale stock count (${detail}).`,
    {
      lotId: params.lotId,
      facilityId: params.facilityId,
      countAgeHours: params.countAgeHours,
      staleThresholdHours: params.staleThresholdHours,
      verificationRequired: params.verificationRequired,
    },
  );
}

export function reasonDonorReserve(params: {
  readonly facilityId: string;
  readonly medicineId: string;
  readonly lotId?: string;
  readonly maxTransferableUnits: number;
  readonly retainedFloorUnits: number;
  readonly unmetDonorDemandUnits?: number;
}): DecisionReason {
  const lotPart = params.lotId !== undefined ? ` (lot ${params.lotId})` : '';
  return createDecisionReason(
    'DONOR_RESERVE',
    `Donor ${params.facilityId}${lotPart} for ${params.medicineId} cannot transfer more than ${params.maxTransferableUnits} units without breaching reserve (${params.retainedFloorUnits} retained floor).`,
    {
      facilityId: params.facilityId,
      medicineId: params.medicineId,
      lotId: params.lotId ?? null,
      maxTransferableUnits: params.maxTransferableUnits,
      retainedFloorUnits: params.retainedFloorUnits,
      unmetDonorDemandUnits: params.unmetDonorDemandUnits ?? 0,
    },
  );
}

export function reasonExpiryAtArrival(params: {
  readonly lotId: string;
  readonly expiryHour: number;
  readonly arrivalHour: number;
}): DecisionReason {
  return createDecisionReason(
    'EXPIRY_AT_ARRIVAL',
    `Lot ${params.lotId} expires at hour ${params.expiryHour} on or before arrival at hour ${params.arrivalHour}.`,
    {
      lotId: params.lotId,
      expiryHour: params.expiryHour,
      arrivalHour: params.arrivalHour,
    },
  );
}

export function reasonExpiryBeforeUse(params: {
  readonly lotId: string;
  readonly expiryHour: number;
  readonly arrivalHour: number;
  readonly minShelfLifeAfterArrivalHours: number;
}): DecisionReason {
  const requiredExpiryHour = params.arrivalHour + params.minShelfLifeAfterArrivalHours;
  return createDecisionReason(
    'EXPIRY_BEFORE_USE',
    `Lot ${params.lotId} expires at hour ${params.expiryHour}, before required post-arrival shelf life hour ${requiredExpiryHour}.`,
    {
      lotId: params.lotId,
      expiryHour: params.expiryHour,
      arrivalHour: params.arrivalHour,
      minShelfLifeAfterArrivalHours: params.minShelfLifeAfterArrivalHours,
      requiredExpiryHour,
    },
  );
}

export function reasonRouteUnavailable(params: {
  readonly routeId: string | null;
  readonly fromFacilityId: string;
  readonly toFacilityId: string;
}): DecisionReason {
  const label = params.routeId !== null ? `Route ${params.routeId}` : 'Direct route';
  return createDecisionReason(
    'ROUTE_UNAVAILABLE',
    `${label} from ${params.fromFacilityId} to ${params.toFacilityId} is unavailable.`,
    {
      routeId: params.routeId,
      fromFacilityId: params.fromFacilityId,
      toFacilityId: params.toFacilityId,
    },
  );
}

export function reasonStorageIncompatible(params: {
  readonly medicineId: string;
  readonly storageType: string;
  readonly recipientFacilityId: string;
  readonly recipientSupported: boolean;
  readonly routeId: string | null;
  readonly routeSupported: boolean;
}): DecisionReason {
  return createDecisionReason(
    'STORAGE_INCOMPATIBLE',
    `Medicine ${params.medicineId} requires ${params.storageType} storage not supported by recipient or route.`,
    {
      medicineId: params.medicineId,
      storageType: params.storageType,
      recipientFacilityId: params.recipientFacilityId,
      recipientSupported: params.recipientSupported,
      routeId: params.routeId,
      routeSupported: params.routeSupported,
    },
  );
}

export function reasonArrivalAfterDeadline(params: {
  readonly routeId: string;
  readonly dispatchHour: number;
  readonly travelHours: number;
  readonly arrivalHour: number;
  readonly needByHour: number;
}): DecisionReason {
  return createDecisionReason(
    'ARRIVAL_AFTER_DEADLINE',
    `Route ${params.routeId} arrives at hour ${params.arrivalHour} after need-by deadline hour ${params.needByHour}.`,
    {
      routeId: params.routeId,
      dispatchHour: params.dispatchHour,
      travelHours: params.travelHours,
      arrivalHour: params.arrivalHour,
      needByHour: params.needByHour,
    },
  );
}

export function reasonInsufficientRouteCapacity(params: {
  readonly routeId: string;
  readonly remainingCapacityUnits: number;
}): DecisionReason {
  return createDecisionReason(
    'INSUFFICIENT_ROUTE_CAPACITY',
    `Route ${params.routeId} has insufficient remaining capacity (${params.remainingCapacityUnits} units).`,
    {
      routeId: params.routeId,
      remainingCapacityUnits: params.remainingCapacityUnits,
    },
  );
}

export function reasonCheckTooLate(params: {
  readonly lotId: string;
  readonly facilityId: string;
  readonly expectedConfirmationHour: number;
  readonly dispatchCutoffHour: number;
  readonly arrivalHourAfterCheck: number | null;
  readonly needByHour: number;
}): DecisionReason {
  return createDecisionReason(
    'CHECK_TOO_LATE',
    `Verification for lot ${params.lotId} at ${params.facilityId} completes too late (hour ${params.expectedConfirmationHour} vs cutoff ${params.dispatchCutoffHour}).`,
    {
      lotId: params.lotId,
      facilityId: params.facilityId,
      expectedConfirmationHour: params.expectedConfirmationHour,
      dispatchCutoffHour: params.dispatchCutoffHour,
      arrivalHourAfterCheck: params.arrivalHourAfterCheck,
      needByHour: params.needByHour,
    },
  );
}

export function reasonResidualGap(params: {
  readonly facilityId: string;
  readonly medicineId: string;
  readonly unmetUnits: number;
  readonly firstShortageHour: number | null;
}): DecisionReason {
  return createDecisionReason(
    'RESIDUAL_GAP',
    `Facility ${params.facilityId} retains a residual gap of ${params.unmetUnits} units of ${params.medicineId}.`,
    {
      facilityId: params.facilityId,
      medicineId: params.medicineId,
      unmetUnits: params.unmetUnits,
      firstShortageHour: params.firstShortageHour,
    },
  );
}

export function reasonLateProcurement(params: {
  readonly facilityId: string;
  readonly medicineId: string;
  readonly etaHour: number;
  readonly firstShortageHour: number;
  readonly bridgeGapUnits: number;
}): DecisionReason {
  return createDecisionReason(
    'LATE_PROCUREMENT',
    `Procurement for ${params.facilityId} (${params.medicineId}) arrives at hour ${params.etaHour} after first shortage hour ${params.firstShortageHour}, leaving ${params.bridgeGapUnits} bridge gap units.`,
    {
      facilityId: params.facilityId,
      medicineId: params.medicineId,
      etaHour: params.etaHour,
      firstShortageHour: params.firstShortageHour,
      bridgeGapUnits: params.bridgeGapUnits,
    },
  );
}

export function reasonNoFeasibleDonor(params: {
  readonly facilityId: string;
  readonly medicineId: string;
  readonly remainingNeedUnits: number;
}): DecisionReason {
  return createDecisionReason(
    'NO_FEASIBLE_DONOR',
    `No feasible donor can supply ${params.remainingNeedUnits} units of ${params.medicineId} to ${params.facilityId}.`,
    {
      facilityId: params.facilityId,
      medicineId: params.medicineId,
      remainingNeedUnits: params.remainingNeedUnits,
    },
  );
}

export function reasonConfirmedFallback(params: {
  readonly donorFacilityId: string;
  readonly recipientFacilityId: string;
  readonly lotId: string;
  readonly reservedUnits: number;
}): DecisionReason {
  return createDecisionReason(
    'CONFIRMED_FALLBACK',
    `Confirmed donor ${params.donorFacilityId} (lot ${params.lotId}) reserved ${params.reservedUnits} fallback units for ${params.recipientFacilityId}.`,
    {
      donorFacilityId: params.donorFacilityId,
      recipientFacilityId: params.recipientFacilityId,
      lotId: params.lotId,
      reservedUnits: params.reservedUnits,
    },
  );
}

export function reasonVerificationChangedPlan(params: {
  readonly lotId: string;
  readonly donorFacilityId: string;
  readonly priorObservedUnits: number;
  readonly revealedUnits: number;
  readonly allocatedUnits: number;
}): DecisionReason {
  return createDecisionReason(
    'VERIFICATION_CHANGED_PLAN',
    `Verification of lot ${params.lotId} (${params.donorFacilityId}) updated stock from ${params.priorObservedUnits} to ${params.revealedUnits} units; ${params.allocatedUnits} units allocated.`,
    {
      lotId: params.lotId,
      donorFacilityId: params.donorFacilityId,
      priorObservedUnits: params.priorObservedUnits,
      revealedUnits: params.revealedUnits,
      allocatedUnits: params.allocatedUnits,
    },
  );
}

export function reasonVerificationUnneeded(params: {
  readonly lotId: string;
  readonly donorFacilityId: string;
  readonly decisionSwingUnits: number;
}): DecisionReason {
  return createDecisionReason(
    'VERIFICATION_UNNEEDED',
    `Verification for lot ${params.lotId} (${params.donorFacilityId}) would not alter any feasible decision (swing ${params.decisionSwingUnits} units).`,
    {
      lotId: params.lotId,
      donorFacilityId: params.donorFacilityId,
      decisionSwingUnits: params.decisionSwingUnits,
    },
  );
}

export function reasonCommittedStock(params: {
  readonly lotId: string;
  readonly observedTotalUnits: number;
  readonly committedUnits: number;
}): DecisionReason {
  return createDecisionReason(
    'COMMITTED_STOCK',
    `Lot ${params.lotId} has no uncommitted stock available (${params.observedTotalUnits} observed, ${params.committedUnits} committed).`,
    {
      lotId: params.lotId,
      observedTotalUnits: params.observedTotalUnits,
      committedUnits: params.committedUnits,
    },
  );
}
