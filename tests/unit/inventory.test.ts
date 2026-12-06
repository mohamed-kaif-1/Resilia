import { describe, expect, it } from 'vitest';
import {
  checkUnitConservation,
  simulateObservedLedger,
  simulatePhysicalLedger,
  verifySimulationConservation,
} from '../../src/domain/inventory';
import type { Facility, Medicine, ObservedLot } from '../../src/domain/types';

const facilities: Facility[] = [
  { facilityId: 'A', name: 'Clinic A', supportedStorageTypes: ['ambient'] },
  { facilityId: 'B', name: 'Hub B', supportedStorageTypes: ['ambient'] },
];

const medicines: Medicine[] = [
  {
    medicineId: 'X',
    name: 'Amoxicillin',
    storageType: 'ambient',
    minShelfLifeAfterArrivalHours: 12,
  },
];

describe('Hourly inventory ledger, FEFO, commitments, and expiry', () => {
  it('consumes eligible lots in FEFO order with lotId tie-break and respects commitments', () => {
    const observedLots: ObservedLot[] = [
      {
        lotId: 'LOT-B',
        facilityId: 'A',
        medicineId: 'X',
        observedTotalUnits: 20,
        committedUnits: 5, // 15 available
        countTimestampHour: 0,
        expiryHour: 10,
      },
      {
        lotId: 'LOT-A',
        facilityId: 'A',
        medicineId: 'X',
        observedTotalUnits: 10,
        committedUnits: 0, // 10 available, ties expiryHour=10 -> consumed before LOT-B
        countTimestampHour: 0,
        expiryHour: 10,
      },
      {
        lotId: 'LOT-LATE',
        facilityId: 'A',
        medicineId: 'X',
        observedTotalUnits: 30,
        committedUnits: 10, // 20 available, expires later
        countTimestampHour: 0,
        expiryHour: 24,
      },
    ];

    const res = simulateObservedLedger({
      horizonHours: 5,
      facilities,
      medicines,
      observedLots,
      scheduledProcurements: [],
      hourlyDemand: [{ facilityId: 'A', medicineId: 'X', hour: 1, demandUnits: 30 }],
    });

    expect(res.totalConsumedUnits).toBe(30);
    expect(res.totalUnmetUnits).toBe(0);
    expect(verifySimulationConservation(res)).toBe(true);

    const lotA = res.lotSummaries.find((l) => l.lotId === 'LOT-A');
    const lotB = res.lotSummaries.find((l) => l.lotId === 'LOT-B');
    const lotLate = res.lotSummaries.find((l) => l.lotId === 'LOT-LATE');
    expect(lotA?.consumedUnits).toBe(10);
    expect(lotA?.endingUnits).toBe(0);
    expect(lotB?.consumedUnits).toBe(15);
    expect(lotB?.endingUnits).toBe(5); // committed units remain untouched
    expect(lotLate?.consumedUnits).toBe(5);
    expect(lotLate?.endingUnits).toBe(25);
  });

  it('expires lots at expiryHour === h before demand at hour h', () => {
    const res = simulateObservedLedger({
      horizonHours: 4,
      facilities,
      medicines,
      observedLots: [
        {
          lotId: 'LOT-EXP',
          facilityId: 'A',
          medicineId: 'X',
          observedTotalUnits: 20,
          committedUnits: 5,
          countTimestampHour: 0,
          expiryHour: 2,
        },
      ],
      scheduledProcurements: [],
      hourlyDemand: [{ facilityId: 'A', medicineId: 'X', hour: 2, demandUnits: 10 }],
    });

    // At h = 2, expiry occurs before demand, so all 20 units expire and 10 demand is unmet
    expect(res.totalFacilityExpiredWasteUnits).toBe(20);
    expect(res.totalConsumedUnits).toBe(0);
    expect(res.totalUnmetUnits).toBe(10);
    expect(res.endingFacilityUnits).toBe(0);
    expect(verifySimulationConservation(res)).toBe(true);
  });

  it('rejects receipts arriving at expiryHour === h as expiredInTransitWasteUnits and never adds to usable stock', () => {
    const res = simulateObservedLedger({
      horizonHours: 5,
      facilities,
      medicines,
      observedLots: [],
      scheduledProcurements: [
        {
          procurementId: 'P-EXP',
          facilityId: 'A',
          medicineId: 'X',
          arrivalHour: 2,
          quantityUnits: 25,
          expiryHour: 2, // expires on arrival
        },
        {
          procurementId: 'P-GOOD',
          facilityId: 'A',
          medicineId: 'X',
          arrivalHour: 3,
          quantityUnits: 12,
          expiryHour: 10,
        },
      ],
      hourlyDemand: [
        { facilityId: 'A', medicineId: 'X', hour: 2, demandUnits: 10 },
        { facilityId: 'A', medicineId: 'X', hour: 3, demandUnits: 15 },
      ],
    });

    expect(res.totalArrivedExternalReceipts).toBe(37);
    expect(res.totalExpiredInTransitWasteUnits).toBe(25);
    expect(res.totalExpiredWasteUnits).toBe(25);
    expect(res.totalConsumedUnits).toBe(12);
    expect(res.totalUnmetUnits).toBe(13); // 10 at h=2, 3 partial at h=3
    expect(verifySimulationConservation(res)).toBe(true);

    const h3 = res.byFacilityMedicineHour.find(
      (p) => p.facilityId === 'A' && p.medicineId === 'X' && p.hour === 3,
    );
    expect(h3?.servedUnits).toBe(12);
    expect(h3?.unmetUnits).toBe(3);
    expect(h3?.partialFulfillment).toBe(true);
  });

  it('handles zero-demand and physical truth simulation where committedUnits > physicalTotalUnits without negative stock', () => {
    const res = simulatePhysicalLedger({
      horizonHours: 6,
      facilities,
      medicines,
      observedLots: [
        {
          lotId: 'LOT-OVER',
          facilityId: 'A',
          medicineId: 'X',
          observedTotalUnits: 90,
          committedUnits: 60,
          countTimestampHour: 0,
          expiryHour: 4,
        },
      ],
      worldTruth: [{ lotId: 'LOT-OVER', physicalTotalUnits: 40 }],
      scheduledProcurements: [],
      hourlyDemand: [
        { facilityId: 'A', medicineId: 'X', hour: 0, demandUnits: 0 },
        { facilityId: 'A', medicineId: 'X', hour: 1, demandUnits: 10 },
      ],
    });

    expect(res.mode).toBe('physical');
    expect(res.initialTotalUnits).toBe(40);
    expect(res.totalUnbackedCommitmentShortfallUnits).toBe(20);
    // Available = max(0, 40 - 60) = 0, so demand at h=1 cannot draw negative stock
    expect(res.totalConsumedUnits).toBe(0);
    expect(res.totalUnmetUnits).toBe(10);
    // At h=4, the 40 physical units expire cleanly
    expect(res.totalFacilityExpiredWasteUnits).toBe(40);
    expect(res.endingFacilityUnits).toBe(0);
    expect(verifySimulationConservation(res)).toBe(true);
  });

  it('tracks in-transit transfers across dispatch and arrival hours while preserving conservation', () => {
    const res = simulateObservedLedger({
      horizonHours: 6,
      facilities,
      medicines,
      observedLots: [
        {
          lotId: 'LOT-B1',
          facilityId: 'B',
          medicineId: 'X',
          observedTotalUnits: 50,
          committedUnits: 0,
          countTimestampHour: 0,
          expiryHour: 20,
        },
      ],
      scheduledProcurements: [],
      hourlyDemand: [{ facilityId: 'A', medicineId: 'X', hour: 4, demandUnits: 20 }],
      transfers: [
        {
          transferId: 'T-1',
          lotId: 'LOT-B1',
          fromFacilityId: 'B',
          toFacilityId: 'A',
          medicineId: 'X',
          dispatchHour: 1,
          arrivalHour: 4,
          quantityUnits: 25,
          expiryHour: 20,
        },
      ],
    });

    expect(res.hourlySnapshots[1]?.endFacilityUnits).toBe(25);
    expect(res.hourlySnapshots[1]?.endInTransitUnits).toBe(25);
    // Arrives at h=4 before demand at h=4
    expect(res.hourlySnapshots[4]?.endInTransitUnits).toBe(0);
    expect(res.totalConsumedUnits).toBe(20);
    expect(res.totalUnmetUnits).toBe(0);
    expect(res.endingFacilityUnits).toBe(30);
    expect(verifySimulationConservation(res)).toBe(true);

    const manual = checkUnitConservation({
      initialUnits: 50,
      arrivedReceipts: 0,
      currentFacilityUnits: 30,
      inTransitUnits: 0,
      consumedUnits: 20,
      expiredWasteUnits: 0,
    });
    expect(manual.conserved).toBe(true);
    expect(manual.delta).toBe(0);
  });
});
