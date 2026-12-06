import { describe, expect, it } from 'vitest';
import { computeMaxTransferableForLot, evaluateDonorReserve } from '../../src/domain/reserve';
import type { HourlyDemandEntry, ObservedLot } from '../../src/domain/types';

describe('Donor reserve protection (explicit floor & demand+buffer modes)', () => {
  it('enforces explicit floor mode without double-counting committedUnits and accounts for expiry inside window', () => {
    // Lot 1: 90 observed, 10 committed -> 80 uncommitted, expires at 240
    // Explicit floor on rule = 45 -> max transferable = 35
    const lots: ObservedLot[] = [
      {
        lotId: 'LOT-B1',
        facilityId: 'B',
        medicineId: 'X',
        observedTotalUnits: 90,
        committedUnits: 10,
        countTimestampHour: 0,
        expiryHour: 240,
      },
      {
        lotId: 'LOT-OTHER',
        facilityId: 'C',
        medicineId: 'X',
        observedTotalUnits: 12,
        committedUnits: 0,
        countTimestampHour: 24,
        expiryHour: 240,
      },
    ];

    const feasibleEval = evaluateDonorReserve({
      facilityId: 'B',
      medicineId: 'X',
      donorLots: lots,
      reserveRule: {
        facilityId: 'B',
        medicineId: 'X',
        minimumRetainedUnits: 45,
        protectionWindowHours: 24,
      },
      proposedTransfersByLot: new Map([['LOT-B1', 35]]),
    });
    expect(feasibleEval.mode).toBe('explicit-floor');
    expect(feasibleEval.feasible).toBe(true);
    expect(feasibleEval.minSurvivingUnitsInWindow).toBe(45);
    expect(feasibleEval.reason).toBeNull();

    const breachEval = evaluateDonorReserve({
      facilityId: 'B',
      medicineId: 'X',
      donorLots: lots,
      reserveRule: {
        facilityId: 'B',
        medicineId: 'X',
        minimumRetainedUnits: 45,
        protectionWindowHours: 24,
      },
      proposedTransfersByLot: new Map([['LOT-B1', 36]]),
    });
    expect(breachEval.feasible).toBe(false);
    expect(breachEval.minSurvivingUnitsInWindow).toBe(44);
    expect(breachEval.reason?.code).toBe('DONOR_RESERVE');

    const maxRes = computeMaxTransferableForLot({
      lotId: 'LOT-B1',
      facilityId: 'B',
      medicineId: 'X',
      donorLots: lots,
      reserveRule: {
        facilityId: 'B',
        medicineId: 'X',
        minimumRetainedUnits: 45,
        protectionWindowHours: 24,
      },
    });
    expect(maxRes.maxTransferableUnits).toBe(35);
    expect(maxRes.evaluation.minSurvivingUnitsInWindow).toBe(45);
  });

  it('supports lot-level minimumRetainedUnits and expiry loss inside explicit-floor window', () => {
    const lots: ObservedLot[] = [
      {
        lotId: 'LOT-EXPIRING',
        facilityId: 'B',
        medicineId: 'X',
        observedTotalUnits: 20,
        committedUnits: 0,
        countTimestampHour: 0,
        expiryHour: 10,
        minimumRetainedUnits: 0,
      },
      {
        lotId: 'LOT-STABLE',
        facilityId: 'B',
        medicineId: 'X',
        observedTotalUnits: 50,
        committedUnits: 0,
        countTimestampHour: 0,
        expiryHour: 100,
        minimumRetainedUnits: 45,
      },
    ];

    // At h=10..23 LOT-EXPIRING has expired, leaving 50 from LOT-STABLE (>= 45).
    // So all 20 of LOT-EXPIRING can be transferred, whereas only 5 of LOT-STABLE can be transferred.
    const expMax = computeMaxTransferableForLot({
      lotId: 'LOT-EXPIRING',
      facilityId: 'B',
      medicineId: 'X',
      donorLots: lots,
      defaultProtectionWindowHours: 24,
    });
    expect(expMax.maxTransferableUnits).toBe(20);

    const stableMax = computeMaxTransferableForLot({
      lotId: 'LOT-STABLE',
      facilityId: 'B',
      medicineId: 'X',
      donorLots: lots,
      defaultProtectionWindowHours: 24,
    });
    expect(stableMax.maxTransferableUnits).toBe(5);
  });

  it('simulates FEFO hourly demand + buffer mode and captures mid-window expiry loss', () => {
    const lots: ObservedLot[] = [
      {
        lotId: 'LOT-B1',
        facilityId: 'B',
        medicineId: 'X',
        observedTotalUnits: 25,
        committedUnits: 5, // 20 uncommitted
        countTimestampHour: 0,
        expiryHour: 10, // expires at h=10, so can only serve h=0..9 (10 units)
      },
      {
        lotId: 'LOT-B2',
        facilityId: 'B',
        medicineId: 'X',
        observedTotalUnits: 40,
        committedUnits: 0,
        countTimestampHour: 0,
        expiryHour: 100,
      },
    ];

    // Donor demand is 1/hr for h=0..23 (24 hours) + 1 outside window/other facility
    const hourlyDemand: HourlyDemandEntry[] = [
      ...Array.from({ length: 30 }, (_, hour) => ({
        facilityId: 'B',
        medicineId: 'X',
        hour,
        demandUnits: 1,
      })),
      { facilityId: 'A', medicineId: 'X', hour: 5, demandUnits: 99 },
    ];

    // Buffer = 15. LOT-B1 serves h=0..9 (10 units, 10 expire at h=10).
    // LOT-B2 must serve h=10..23 (14 units) + buffer 15 = 29 retained -> max transferable from LOT-B2 = 11.
    const maxB2 = computeMaxTransferableForLot({
      lotId: 'LOT-B2',
      facilityId: 'B',
      medicineId: 'X',
      donorLots: lots,
      reserveRule: {
        facilityId: 'B',
        medicineId: 'X',
        protectionWindowHours: 24,
        bufferUnits: 15,
      },
      hourlyDemand,
    });
    expect(maxB2.evaluation.mode).toBe('demand-plus-buffer');
    expect(maxB2.maxTransferableUnits).toBe(11);
    expect(maxB2.evaluation.unmetDonorDemandUnits).toBe(0);
    expect(maxB2.evaluation.minSurvivingUnitsInWindow).toBe(15);

    // Transferring 12 from LOT-B2 leaves only 14 < 15 buffer
    const breachB2 = evaluateDonorReserve({
      facilityId: 'B',
      medicineId: 'X',
      donorLots: lots,
      reserveRule: {
        facilityId: 'B',
        medicineId: 'X',
        protectionWindowHours: 24,
        bufferUnits: 15,
      },
      hourlyDemand,
      proposedTransfersByLot: new Map([['LOT-B2', 12]]),
    });
    expect(breachB2.feasible).toBe(false);
    expect(breachB2.reason?.code).toBe('DONOR_RESERVE');

    // Also verify FEFO tie-breaking and unmet donor demand detection when demand exceeds stock
    const unmetEval = evaluateDonorReserve({
      facilityId: 'B',
      medicineId: 'X',
      donorLots: [
        {
          lotId: 'LOT-Z',
          facilityId: 'B',
          medicineId: 'X',
          observedTotalUnits: 5,
          committedUnits: 0,
          countTimestampHour: 0,
          expiryHour: 50,
        },
        {
          lotId: 'LOT-A',
          facilityId: 'B',
          medicineId: 'X',
          observedTotalUnits: 5,
          committedUnits: 0,
          countTimestampHour: 0,
          expiryHour: 50,
        },
      ],
      reserveRule: {
        facilityId: 'B',
        medicineId: 'X',
        protectionWindowHours: 6,
      },
      hourlyDemand: [
        { facilityId: 'B', medicineId: 'X', hour: 0, demandUnits: 12 },
        { facilityId: 'B', medicineId: 'X', hour: 1, demandUnits: 0 },
      ],
    });
    expect(unmetEval.feasible).toBe(false);
    expect(unmetEval.unmetDonorDemandUnits).toBe(2);
    expect(unmetEval.reason?.code).toBe('DONOR_RESERVE');

    const tieFefoMax = computeMaxTransferableForLot({
      lotId: 'LOT-Z',
      facilityId: 'B',
      medicineId: 'X',
      donorLots: [
        {
          lotId: 'LOT-Z',
          facilityId: 'B',
          medicineId: 'X',
          observedTotalUnits: 5,
          committedUnits: 0,
          countTimestampHour: 0,
          expiryHour: 50,
        },
        {
          lotId: 'LOT-A',
          facilityId: 'B',
          medicineId: 'X',
          observedTotalUnits: 5,
          committedUnits: 0,
          countTimestampHour: 0,
          expiryHour: 50,
        },
      ],
      reserveRule: {
        facilityId: 'B',
        medicineId: 'X',
        protectionWindowHours: 2,
      },
      hourlyDemand: [{ facilityId: 'B', medicineId: 'X', hour: 0, demandUnits: 5 }],
    });
    expect(tieFefoMax.maxTransferableUnits).toBe(5);
  });

  it('handles edge cases: zero remaining stock, missing/expired lot, already-breached baseline, full transfer', () => {
    const lots: ObservedLot[] = [
      {
        lotId: 'LOT-ZERO',
        facilityId: 'B',
        medicineId: 'X',
        observedTotalUnits: 10,
        committedUnits: 10,
        countTimestampHour: 0,
        expiryHour: 50,
      },
      {
        lotId: 'LOT-EXPIRED',
        facilityId: 'B',
        medicineId: 'X',
        observedTotalUnits: 20,
        committedUnits: 0,
        countTimestampHour: 0,
        expiryHour: 0,
      },
      {
        lotId: 'LOT-FULL',
        facilityId: 'B',
        medicineId: 'X',
        observedTotalUnits: 30,
        committedUnits: 0,
        countTimestampHour: 0,
        expiryHour: 100,
      },
    ];

    expect(
      computeMaxTransferableForLot({
        lotId: 'MISSING',
        facilityId: 'B',
        medicineId: 'X',
        donorLots: lots,
      }).maxTransferableUnits,
    ).toBe(0);

    expect(
      computeMaxTransferableForLot({
        lotId: 'LOT-EXPIRED',
        facilityId: 'B',
        medicineId: 'X',
        donorLots: lots,
      }).maxTransferableUnits,
    ).toBe(0);

    expect(
      computeMaxTransferableForLot({
        lotId: 'LOT-ZERO',
        facilityId: 'B',
        medicineId: 'X',
        donorLots: lots,
      }).maxTransferableUnits,
    ).toBe(0);

    // Baseline already below floor -> 0 transferable
    expect(
      computeMaxTransferableForLot({
        lotId: 'LOT-FULL',
        facilityId: 'B',
        medicineId: 'X',
        donorLots: lots,
        reserveRule: {
          facilityId: 'B',
          medicineId: 'X',
          minimumRetainedUnits: 50,
        },
      }).maxTransferableUnits,
    ).toBe(0);

    // No reserve floor/buffer -> all 30 units of LOT-FULL transferable
    expect(
      computeMaxTransferableForLot({
        lotId: 'LOT-FULL',
        facilityId: 'B',
        medicineId: 'X',
        donorLots: lots,
        existingTransfersByLot: new Map([['LOT-FULL', 5]]),
      }).maxTransferableUnits,
    ).toBe(25);
  });
});
