import { describe, expect, it } from 'vitest';
import { projectBaselineScenario } from '../../src/domain/projection';
import type { ScenarioInput } from '../../src/domain/types';

function makeBaseScenario(overrides: Partial<ScenarioInput> = {}): ScenarioInput {
  return {
    scenarioId: 'proj-test',
    label: 'Projection Test Scenario',
    source: 'Synthetic Unit Test (Simulated)',
    originIsoUtc: '2026-12-06T00:00:00Z',
    asOfHour: 24,
    horizonHours: 72,
    facilities: [
      { facilityId: 'A', name: 'Clinic A', supportedStorageTypes: ['ambient'] },
      { facilityId: 'B', name: 'Hub B', supportedStorageTypes: ['ambient'] },
    ],
    medicines: [
      {
        medicineId: 'X',
        name: 'Amoxicillin',
        storageType: 'ambient',
        minShelfLifeAfterArrivalHours: 12,
      },
    ],
    observedLots: [
      {
        lotId: 'LOT-A2',
        facilityId: 'A',
        medicineId: 'X',
        observedTotalUnits: 30,
        committedUnits: 0,
        countTimestampHour: 12,
        expiryHour: 100,
      },
      {
        lotId: 'LOT-A1',
        facilityId: 'A',
        medicineId: 'X',
        observedTotalUnits: 20,
        committedUnits: 0,
        countTimestampHour: 6,
        expiryHour: 100,
      },
    ],
    routes: [],
    scheduledProcurements: [],
    dailyUsageHistory: [],
    hourlyDemand: [],
    ...overrides,
  };
}

describe('Baseline no-intervention shortage and expiry projections', () => {
  it('returns firstShortageHour === null when stock covers all demand within horizon', () => {
    const scenario = makeBaseScenario({
      horizonHours: 24,
      hourlyDemand: [
        { facilityId: 'A', medicineId: 'X', hour: 5, demandUnits: 15 },
        { facilityId: 'A', medicineId: 'X', hour: 15, demandUnits: 20 },
      ],
    });

    const projection = projectBaselineScenario(scenario);
    expect(projection.earliestShortageHour).toBeNull();
    expect(projection.affectedFacilityIds).toEqual([]);
    expect(projection.totalUnmetUnits).toBe(0);
    expect(projection.totalProjectedExpiryWasteUnits).toBe(0);

    const ax = projection.byFacilityMedicine.find(
      (p) => p.facilityId === 'A' && p.medicineId === 'X',
    )!;
    expect(ax.firstShortageHour).toBeNull();
    expect(ax.bridgeDemandUnits).toBe(0);
    expect(ax.partialFulfillmentHours).toEqual([]);
  });

  it('computes exact firstShortageHour, bridgeDemandUnits before procurement, and partial fulfillment hours', () => {
    // Facility A starts with 50 units; demand is 15 at h=10, 40 at h=36 (partial: 35 served, 5 unmet),
    // 25 at h=40 (all 25 unmet), procurement of 100 arrives at h=48 -> bridge demand = 5 + 25 = 30.
    const scenario = makeBaseScenario({
      horizonHours: 60,
      scheduledProcurements: [
        {
          procurementId: 'PROC-48',
          facilityId: 'A',
          medicineId: 'X',
          arrivalHour: 48,
          quantityUnits: 100,
          expiryHour: 240,
        },
      ],
      hourlyDemand: [
        { facilityId: 'A', medicineId: 'X', hour: 10, demandUnits: 15 },
        { facilityId: 'A', medicineId: 'X', hour: 36, demandUnits: 40 },
        { facilityId: 'A', medicineId: 'X', hour: 40, demandUnits: 25 },
        { facilityId: 'A', medicineId: 'X', hour: 50, demandUnits: 10 },
      ],
    });

    const projection = projectBaselineScenario(scenario);
    expect(projection.earliestShortageHour).toBe(36);
    expect(projection.affectedFacilityIds).toEqual(['A']);
    expect(projection.totalUnmetUnits).toBe(30);

    const ax = projection.byFacilityMedicine.find(
      (p) => p.facilityId === 'A' && p.medicineId === 'X',
    )!;
    expect(ax.firstShortageHour).toBe(36);
    expect(ax.bridgeWindowEndHour).toBe(48);
    expect(ax.bridgeDemandUnits).toBe(30);
    expect(ax.partialFulfillmentHours).toEqual([36]);
  });

  it('orders lotRiskQueue by expiryHour asc then lotId asc with countAgeHours and projectedWasteUnits', () => {
    const scenario = makeBaseScenario({
      asOfHour: 24,
      horizonHours: 48,
      observedLots: [
        {
          lotId: 'LOT-Z',
          facilityId: 'A',
          medicineId: 'X',
          observedTotalUnits: 25,
          committedUnits: 5,
          countTimestampHour: 4,
          expiryHour: 20,
        },
        {
          lotId: 'LOT-A',
          facilityId: 'A',
          medicineId: 'X',
          observedTotalUnits: 15,
          committedUnits: 0,
          countTimestampHour: 10,
          expiryHour: 20,
        },
        {
          lotId: 'LOT-LATE',
          facilityId: 'B',
          medicineId: 'X',
          observedTotalUnits: 40,
          committedUnits: 10,
          countTimestampHour: 24,
          expiryHour: 120,
        },
      ],
      hourlyDemand: [{ facilityId: 'A', medicineId: 'X', hour: 10, demandUnits: 10 }],
    });

    const projection = projectBaselineScenario(scenario);
    // LOT-A (expiry 20) serves 10 at h=10, leaving 5 to expire at h=20. LOT-Z has 25 expire at h=20.
    expect(projection.totalProjectedExpiryWasteUnits).toBe(30);
    expect(projection.lotRiskQueue.map((l) => l.lotId)).toEqual(['LOT-A', 'LOT-Z', 'LOT-LATE']);

    const lotA = projection.lotRiskQueue[0]!;
    expect(lotA.countAgeHours).toBe(14);
    expect(lotA.projectedWasteUnits).toBe(5);
    expect(lotA.expiresWithinHorizon).toBe(true);

    const lotZ = projection.lotRiskQueue[1]!;
    expect(lotZ.countAgeHours).toBe(20);
    expect(lotZ.availableUnits).toBe(20);
    expect(lotZ.projectedWasteUnits).toBe(25);

    const lotLate = projection.lotRiskQueue[2]!;
    expect(lotLate.countAgeHours).toBe(0);
    expect(lotLate.projectedWasteUnits).toBe(0);
    expect(lotLate.expiresWithinHorizon).toBe(false);
  });

  it('derives baseline hourly demand from dailyUsageHistory forecast when explicit hourlyDemand is omitted', () => {
    const dailyUsageHistory = Array.from({ length: 21 }, (_, idx) => ({
      facilityId: 'A',
      medicineId: 'X',
      dayIndex: idx - 21,
      observedUnits: 24,
      stockoutCensored: false,
    }));

    const scenario = makeBaseScenario({
      horizonHours: 48,
      observedLots: [
        {
          lotId: 'LOT-A',
          facilityId: 'A',
          medicineId: 'X',
          observedTotalUnits: 30,
          committedUnits: 0,
          countTimestampHour: 24,
          expiryHour: 200,
        },
      ],
      dailyUsageHistory,
      hourlyDemand: [],
    });

    const projection = projectBaselineScenario(scenario);
    const ax = projection.byFacilityMedicine.find(
      (p) => p.facilityId === 'A' && p.medicineId === 'X',
    )!;
    // Forecast is 24/day = 1/hr -> 30 units run out at hour 30 (h=0..29 served, h=30 unmet)
    expect(ax.forecast?.validation.status).toBe('validated');
    expect(ax.firstShortageHour).toBe(30);
    expect(ax.totalDemandUnits).toBe(48);
    expect(ax.totalUnmetUnits).toBe(18);
  });
});
