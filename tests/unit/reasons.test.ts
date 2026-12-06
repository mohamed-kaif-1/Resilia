import { describe, expect, it } from 'vitest';
import {
  ALL_DECISION_REASON_CODES,
  REASON_DEFAULT_SEVERITY,
  createDecisionReason,
  reasonArrivalAfterDeadline,
  reasonCheckTooLate,
  reasonCommittedStock,
  reasonConfirmedFallback,
  reasonDonorReserve,
  reasonExpiryAtArrival,
  reasonExpiryBeforeUse,
  reasonInsufficientRouteCapacity,
  reasonLateProcurement,
  reasonNoFeasibleDonor,
  reasonResidualGap,
  reasonRouteUnavailable,
  reasonStaleCount,
  reasonStorageIncompatible,
  reasonVerificationChangedPlan,
  reasonVerificationUnneeded,
} from '../../src/domain/reasons';

describe('DecisionReason builders', () => {
  it('exposes all 16 stable reason codes with default severities', () => {
    expect(ALL_DECISION_REASON_CODES).toHaveLength(16);
    for (const code of ALL_DECISION_REASON_CODES) {
      const reason = createDecisionReason(code, `Summary for ${code}`, { code });
      expect(reason.code).toBe(code);
      expect(reason.severity).toBe(REASON_DEFAULT_SEVERITY[code]);
      expect(reason.evidence.code).toBe(code);
    }
  });

  it('builds structured evidence-backed reasons for every domain event', () => {
    const staleByFlag = reasonStaleCount({
      lotId: 'LOT-B1',
      facilityId: 'B',
      countAgeHours: 2,
      staleThresholdHours: 12,
      verificationRequired: true,
    });
    expect(staleByFlag.code).toBe('STALE_COUNT');
    expect(staleByFlag.summary).toContain('marked verification required');

    const staleByAge = reasonStaleCount({
      lotId: 'LOT-B2',
      facilityId: 'B',
      countAgeHours: 24,
      staleThresholdHours: null,
      verificationRequired: false,
    });
    expect(staleByAge.evidence.staleThresholdHours).toBeNull();

    const reserve = reasonDonorReserve({
      facilityId: 'B',
      medicineId: 'X',
      maxTransferableUnits: 5,
      retainedFloorUnits: 45,
    });
    expect(reserve.code).toBe('DONOR_RESERVE');
    expect(reserve.evidence.lotId).toBeNull();
    expect(reserve.evidence.unmetDonorDemandUnits).toBe(0);

    const reserveWithLot = reasonDonorReserve({
      facilityId: 'B',
      medicineId: 'X',
      lotId: 'LOT-B1',
      maxTransferableUnits: 0,
      retainedFloorUnits: 10,
      unmetDonorDemandUnits: 4,
    });
    expect(reserveWithLot.summary).toContain('lot LOT-B1');
    expect(reserveWithLot.evidence.unmetDonorDemandUnits).toBe(4);

    expect(reasonExpiryAtArrival({ lotId: 'L1', expiryHour: 10, arrivalHour: 10 }).code).toBe(
      'EXPIRY_AT_ARRIVAL',
    );
    expect(
      reasonExpiryBeforeUse({
        lotId: 'L2',
        expiryHour: 15,
        arrivalHour: 10,
        minShelfLifeAfterArrivalHours: 12,
      }).evidence.requiredExpiryHour,
    ).toBe(22);

    const missingRoute = reasonRouteUnavailable({
      routeId: null,
      fromFacilityId: 'B',
      toFacilityId: 'A',
    });
    expect(missingRoute.summary).toContain('Direct route');

    const downRoute = reasonRouteUnavailable({
      routeId: 'R-1',
      fromFacilityId: 'B',
      toFacilityId: 'A',
    });
    expect(downRoute.summary).toContain('Route R-1');

    expect(
      reasonStorageIncompatible({
        medicineId: 'X',
        storageType: 'cold-chain',
        recipientFacilityId: 'A',
        recipientSupported: false,
        routeId: 'R-1',
        routeSupported: true,
      }).code,
    ).toBe('STORAGE_INCOMPATIBLE');

    expect(
      reasonArrivalAfterDeadline({
        routeId: 'R-1',
        dispatchHour: 10,
        travelHours: 30,
        arrivalHour: 40,
        needByHour: 36,
      }).code,
    ).toBe('ARRIVAL_AFTER_DEADLINE');

    expect(
      reasonInsufficientRouteCapacity({
        routeId: 'R-1',
        remainingCapacityUnits: 0,
      }).code,
    ).toBe('INSUFFICIENT_ROUTE_CAPACITY');

    expect(
      reasonCheckTooLate({
        lotId: 'LOT-B1',
        facilityId: 'B',
        expectedConfirmationHour: 14,
        dispatchCutoffHour: 12,
        arrivalHourAfterCheck: 22,
        needByHour: 36,
      }).code,
    ).toBe('CHECK_TOO_LATE');

    expect(
      reasonResidualGap({
        facilityId: 'A',
        medicineId: 'X',
        unmetUnits: 13,
        firstShortageHour: 36,
      }).code,
    ).toBe('RESIDUAL_GAP');

    expect(
      reasonLateProcurement({
        facilityId: 'A',
        medicineId: 'X',
        etaHour: 48,
        firstShortageHour: 36,
        bridgeGapUnits: 30,
      }).code,
    ).toBe('LATE_PROCUREMENT');

    expect(
      reasonNoFeasibleDonor({
        facilityId: 'A',
        medicineId: 'X',
        remainingNeedUnits: 30,
      }).code,
    ).toBe('NO_FEASIBLE_DONOR');

    expect(
      reasonConfirmedFallback({
        donorFacilityId: 'C',
        recipientFacilityId: 'A',
        lotId: 'LOT-C1',
        reservedUnits: 12,
      }).code,
    ).toBe('CONFIRMED_FALLBACK');

    expect(
      reasonVerificationChangedPlan({
        lotId: 'LOT-B1',
        donorFacilityId: 'B',
        priorObservedUnits: 90,
        revealedUnits: 50,
        allocatedUnits: 5,
      }).code,
    ).toBe('VERIFICATION_CHANGED_PLAN');

    expect(
      reasonVerificationUnneeded({
        lotId: 'LOT-B1',
        donorFacilityId: 'B',
        decisionSwingUnits: 0,
      }).code,
    ).toBe('VERIFICATION_UNNEEDED');

    expect(
      reasonCommittedStock({
        lotId: 'LOT-B1',
        observedTotalUnits: 20,
        committedUnits: 20,
      }).code,
    ).toBe('COMMITTED_STOCK');
  });
});
