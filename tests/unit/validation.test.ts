import { describe, expect, it } from 'vitest';
import {
  MAX_DEMAND_RECORDS,
  MAX_FACILITIES,
  MAX_HISTORY_DAYS,
  MAX_HORIZON_HOURS,
  MAX_LOTS,
  MAX_MEDICINES,
  MAX_PROCUREMENTS,
  MAX_ROUTES,
  type ObservedLot,
  type ScenarioInput,
} from '../../src/domain/types';
import {
  assertValidScenarioInput,
  normalizeHourToIsoUtc,
  validateScenarioInput,
} from '../../src/domain/validation';

function makeValidScenario(): ScenarioInput {
  return {
    scenarioId: 'scen-1',
    label: 'Baseline Valid Scenario',
    source: 'Synthetic Unit Fixture (Simulated)',
    originIsoUtc: '2026-12-06T00:00:00Z',
    asOfHour: 24,
    horizonHours: 72,
    dispatchCutoffHour: 12,
    staleThresholdHours: 24,
    facilities: [
      { facilityId: 'A', name: 'Clinic A', supportedStorageTypes: ['ambient'], role: 'recipient' },
      { facilityId: 'B', name: 'Hub B', supportedStorageTypes: ['ambient', 'cold-chain'], role: 'donor' },
    ],
    medicines: [
      {
        medicineId: 'X',
        name: 'Amoxicillin 500mg',
        storageType: 'ambient',
        minShelfLifeAfterArrivalHours: 24,
      },
    ],
    observedLots: [
      {
        lotId: 'LOT-B1',
        facilityId: 'B',
        medicineId: 'X',
        observedTotalUnits: 90,
        committedUnits: 10,
        countTimestampHour: 0,
        expiryHour: 240,
        plausibleLowUnits: 45,
        plausibleHighUnits: 95,
      },
    ],
    worldTruth: [{ lotId: 'LOT-B1', physicalTotalUnits: 80, countRevealedHour: 4 }],
    routes: [
      {
        routeId: 'R-BA',
        fromFacilityId: 'B',
        toFacilityId: 'A',
        travelHours: 8,
        capacityUnits: 60,
        available: true,
        supportedStorageTypes: ['ambient'],
      },
    ],
    scheduledProcurements: [
      {
        procurementId: 'PROC-1',
        facilityId: 'A',
        medicineId: 'X',
        arrivalHour: 48,
        quantityUnits: 100,
        expiryHour: 480,
      },
    ],
    dailyUsageHistory: [
      { facilityId: 'A', medicineId: 'X', dayIndex: -2, observedUnits: 0, stockoutCensored: false },
      { facilityId: 'A', medicineId: 'X', dayIndex: -1, observedUnits: null, stockoutCensored: true },
    ],
    hourlyDemand: [{ facilityId: 'A', medicineId: 'X', hour: 36, demandUnits: 15 }],
  };
}

describe('Scenario validation and normalized time', () => {
  it('accepts a valid scenario and computes provenance metadata', () => {
    const scenario = makeValidScenario();
    const res = validateScenarioInput(scenario);

    expect(res.valid).toBe(true);
    expect(res.issues).toEqual([]);
    expect(res.provenance).toEqual({
      source: 'Synthetic Unit Fixture (Simulated)',
      asOfHour: 24,
      originIsoUtc: '2026-12-06T00:00:00Z',
      missingDataSummary: {
        missingHistoryObservations: 1,
        censoredHistoryObservations: 1,
        staleLotsCount: 1,
      },
    });
    expect(assertValidScenarioInput(scenario)).toEqual(res.provenance);
    expect(normalizeHourToIsoUtc('2026-12-06T00:00:00Z', 36)).toBe('2026-12-07T12:00:00.000Z');
  });

  it('keeps ObservedLot free of physicalTotalUnits and allows committedUnits > physicalTotalUnits in WorldLotTruth', () => {
    const scenario = makeValidScenario();
    const lot: ObservedLot = scenario.observedLots[0]!;
    expect('physicalTotalUnits' in lot).toBe(false);

    // Ledger says 90 total, 60 committed (valid on ObservedLot), but physical truth is only 40!
    const staleOvercountScenario: ScenarioInput = {
      ...scenario,
      observedLots: [
        {
          ...lot,
          observedTotalUnits: 90,
          committedUnits: 60,
        },
      ],
      worldTruth: [{ lotId: 'LOT-B1', physicalTotalUnits: 40 }],
    };

    const res = validateScenarioInput(staleOvercountScenario);
    expect(res.valid).toBe(true);
    expect(res.issues).toEqual([]);
  });

  it('rejects committedUnits > observedTotalUnits on ObservedLot', () => {
    const scenario = makeValidScenario();
    const bad: ScenarioInput = {
      ...scenario,
      observedLots: [
        {
          ...scenario.observedLots[0]!,
          observedTotalUnits: 50,
          committedUnits: 51,
        },
      ],
    };

    const res = validateScenarioInput(bad);
    expect(res.valid).toBe(false);
    expect(res.issues.some((i) => i.code === 'INVALID_COMMITMENT')).toBe(true);
  });

  it('rejects non-finite, negative, and fractional numbers', () => {
    const base = makeValidScenario();

    const nanScenario: ScenarioInput = {
      ...base,
      asOfHour: Number.NaN,
      horizonHours: Number.POSITIVE_INFINITY,
    };
    expect(validateScenarioInput(nanScenario).valid).toBe(false);

    const fractionalScenario: ScenarioInput = {
      ...base,
      observedLots: [
        {
          ...base.observedLots[0]!,
          observedTotalUnits: 12.5,
        },
      ],
    };
    expect(validateScenarioInput(fractionalScenario).valid).toBe(false);

    const negativeScenario: ScenarioInput = {
      ...base,
      hourlyDemand: [{ facilityId: 'A', medicineId: 'X', hour: 1, demandUnits: -3 }],
    };
    expect(validateScenarioInput(negativeScenario).valid).toBe(false);
  });

  it('rejects empty or whitespace-only IDs and duplicate IDs/tuples', () => {
    const base = makeValidScenario();

    const emptyIds: ScenarioInput = {
      ...base,
      scenarioId: '   ',
      facilities: [
        { ...base.facilities[0]!, facilityId: '' },
        base.facilities[1]!,
      ],
    };
    const emptyRes = validateScenarioInput(emptyIds);
    expect(emptyRes.valid).toBe(false);
    expect(emptyRes.issues.some((i) => i.code === 'EMPTY_ID')).toBe(true);

    const dupes: ScenarioInput = {
      ...base,
      facilities: [...base.facilities, base.facilities[0]!],
      medicines: [...base.medicines, base.medicines[0]!],
      observedLots: [...base.observedLots, base.observedLots[0]!],
      routes: [...base.routes, base.routes[0]!],
      scheduledProcurements: [...base.scheduledProcurements, base.scheduledProcurements[0]!],
      dailyUsageHistory: [...base.dailyUsageHistory, base.dailyUsageHistory[0]!],
      hourlyDemand: [...base.hourlyDemand, base.hourlyDemand[0]!],
    };
    const dupRes = validateScenarioInput(dupes);
    expect(dupRes.valid).toBe(false);
    expect(dupRes.issues.filter((i) => i.code === 'DUPLICATE_ID').length).toBeGreaterThanOrEqual(5);
    expect(dupRes.issues.some((i) => i.code === 'DUPLICATE_HISTORY_TUPLE')).toBe(true);
    expect(dupRes.issues.some((i) => i.code === 'DUPLICATE_DEMAND_TUPLE')).toBe(true);
  });

  it('rejects dangling foreign keys across lots, truth, routes, procurements, history, and demand', () => {
    const base = makeValidScenario();
    const dangling: ScenarioInput = {
      ...base,
      observedLots: [{ ...base.observedLots[0]!, facilityId: 'MISSING-FAC', medicineId: 'MISSING-MED' }],
      worldTruth: [{ lotId: 'MISSING-LOT', physicalTotalUnits: 10 }],
      routes: [{ ...base.routes[0]!, fromFacilityId: 'NOPE', toFacilityId: 'NOPE2' }],
      scheduledProcurements: [{ ...base.scheduledProcurements[0]!, facilityId: 'NOPE' }],
      dailyUsageHistory: [{ ...base.dailyUsageHistory[0]!, medicineId: 'NOPE' }],
      hourlyDemand: [{ ...base.hourlyDemand[0]!, facilityId: 'NOPE' }],
    };

    const res = validateScenarioInput(dangling);
    expect(res.valid).toBe(false);
    expect(res.issues.filter((i) => i.code === 'DANGLING_FK').length).toBeGreaterThanOrEqual(7);
  });

  it('rejects range, timestamp, self-route, horizon, shelf-life, and originIsoUtc violations', () => {
    const base = makeValidScenario();
    const invalidRanges: ScenarioInput = {
      ...base,
      originIsoUtc: '2026-02-30T00:00:00Z',
      asOfHour: 10,
      horizonHours: 0,
      medicines: [{ ...base.medicines[0]!, minShelfLifeAfterArrivalHours: -1 }],
      observedLots: [
        {
          ...base.observedLots[0]!,
          countTimestampHour: 15,
          plausibleLowUnits: 80,
          plausibleHighUnits: 40,
        },
      ],
      routes: [{ ...base.routes[0]!, toFacilityId: 'B', travelHours: 0 }],
    };

    const res = validateScenarioInput(invalidRanges);
    expect(res.valid).toBe(false);
    const codes = new Set(res.issues.map((i) => i.code));
    expect(codes.has('INVALID_ISO_UTC')).toBe(true);
    expect(codes.has('INVALID_HORIZON')).toBe(true);
    expect(codes.has('SELF_ROUTE')).toBe(true);
    expect(codes.has('INVALID_HOUR')).toBe(true);
    expect(codes.has('INVALID_RANGE')).toBe(true);
    expect(codes.has('INVALID_QUANTITY')).toBe(true);
    expect(() => assertValidScenarioInput(invalidRanges)).toThrow(/Invalid ScenarioInput/);
  });

  it('enforces all MAX_* caps', () => {
    const base = makeValidScenario();

    const tooManyFacilities: ScenarioInput = {
      ...base,
      facilities: Array.from({ length: MAX_FACILITIES + 1 }, (_, i) => ({
        facilityId: `F-${i}`,
        name: `Facility ${i}`,
        supportedStorageTypes: ['ambient'] as const,
      })),
    };
    expect(validateScenarioInput(tooManyFacilities).issues.some((i) => i.code === 'BOUND_EXCEEDED')).toBe(true);

    const tooManyMedicines: ScenarioInput = {
      ...base,
      medicines: Array.from({ length: MAX_MEDICINES + 1 }, (_, i) => ({
        medicineId: `M-${i}`,
        name: `Med ${i}`,
        storageType: 'ambient' as const,
        minShelfLifeAfterArrivalHours: 0,
      })),
    };
    expect(validateScenarioInput(tooManyMedicines).issues.some((i) => i.code === 'BOUND_EXCEEDED')).toBe(true);

    const tooManyLots: ScenarioInput = {
      ...base,
      observedLots: Array.from({ length: MAX_LOTS + 1 }, (_, i) => ({
        lotId: `L-${i}`,
        facilityId: 'B',
        medicineId: 'X',
        observedTotalUnits: 1,
        committedUnits: 0,
        countTimestampHour: 0,
        expiryHour: 100,
      })),
    };
    expect(validateScenarioInput(tooManyLots).issues.some((i) => i.code === 'BOUND_EXCEEDED')).toBe(true);

    const tooManyRoutes: ScenarioInput = {
      ...base,
      routes: Array.from({ length: MAX_ROUTES + 1 }, (_, i) => ({
        routeId: `R-${i}`,
        fromFacilityId: 'B',
        toFacilityId: 'A',
        travelHours: 1,
        capacityUnits: 10,
        available: true,
        supportedStorageTypes: ['ambient'] as const,
      })),
    };
    expect(validateScenarioInput(tooManyRoutes).issues.some((i) => i.code === 'BOUND_EXCEEDED')).toBe(true);

    const tooManyProcurements: ScenarioInput = {
      ...base,
      scheduledProcurements: Array.from({ length: MAX_PROCUREMENTS + 1 }, (_, i) => ({
        procurementId: `P-${i}`,
        facilityId: 'A',
        medicineId: 'X',
        arrivalHour: 1,
        quantityUnits: 1,
        expiryHour: 100,
      })),
    };
    expect(validateScenarioInput(tooManyProcurements).issues.some((i) => i.code === 'BOUND_EXCEEDED')).toBe(true);

    const tooManyDemand: ScenarioInput = {
      ...base,
      hourlyDemand: Array.from({ length: MAX_DEMAND_RECORDS + 1 }, (_, i) => ({
        facilityId: 'A',
        medicineId: 'X',
        hour: i % 72,
        demandUnits: 1,
      })),
    };
    expect(validateScenarioInput(tooManyDemand).issues.some((i) => i.code === 'BOUND_EXCEEDED')).toBe(true);

    const tooManyDailyHistory: ScenarioInput = {
      ...base,
      dailyUsageHistory: Array.from({ length: MAX_DEMAND_RECORDS + 1 }, (_, i) => ({
        facilityId: 'A',
        medicineId: 'X',
        dayIndex: -(i % MAX_HISTORY_DAYS) - 1,
        observedUnits: 1,
        stockoutCensored: false,
      })),
    };
    expect(
      validateScenarioInput(tooManyDailyHistory).issues.some(
        (i) => i.path === 'dailyUsageHistory' && i.code === 'BOUND_EXCEEDED',
      ),
    ).toBe(true);

    const tooLongHorizon: ScenarioInput = {
      ...base,
      horizonHours: MAX_HORIZON_HOURS + 1,
    };
    expect(validateScenarioInput(tooLongHorizon).issues.some((i) => i.code === 'BOUND_EXCEEDED')).toBe(true);

    const tooOldHistory: ScenarioInput = {
      ...base,
      dailyUsageHistory: [
        {
          facilityId: 'A',
          medicineId: 'X',
          dayIndex: -(MAX_HISTORY_DAYS + 1),
          observedUnits: 5,
          stockoutCensored: false,
        },
      ],
    };
    expect(validateScenarioInput(tooOldHistory).issues.some((i) => i.code === 'BOUND_EXCEEDED')).toBe(true);
  });
});
