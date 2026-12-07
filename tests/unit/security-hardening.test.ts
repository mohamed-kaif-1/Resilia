import { describe, expect, it } from 'vitest';
import vercelConfig from '../../vercel.json';
import {
  allocateTransfersWithContext,
  prepareAllocationContext,
} from '../../src/domain/allocation';
import { evaluateDashboardScenario } from '../../src/domain/engine';
import { simulateObservedLedger } from '../../src/domain/inventory';
import { planProcurement } from '../../src/domain/procurement';
import { computeMaxTransferableUnits, evaluateDonorReserve } from '../../src/domain/reserve';
import {
  MAX_HOUR_VALUE,
  MAX_PROTECTION_WINDOW_HOURS,
  MAX_QUANTITY,
  MAX_RESERVE_RULES,
  type HourlyDemandEntry,
  type ScenarioInput,
} from '../../src/domain/types';
import { normalizeHourToIsoUtc, validateScenarioInput } from '../../src/domain/validation';
import { planWithVerification } from '../../src/domain/verification';
import { createGoldenScenario } from '../../src/fixtures/scenarios';

function makeMinimalValidScenario(): ScenarioInput {
  return {
    scenarioId: 'sec-test-1',
    label: 'Security Test Fixture',
    source: 'Synthetic Unit Fixture (Simulated)',
    originIsoUtc: '2026-03-01T00:00:00Z',
    asOfHour: 10,
    horizonHours: 48,
    dispatchCutoffHour: 12,
    staleThresholdHours: 24,
    facilities: [
      { facilityId: 'A', name: 'Clinic A', supportedStorageTypes: ['ambient'], role: 'recipient' },
      { facilityId: 'B', name: 'Hub B', supportedStorageTypes: ['ambient'], role: 'donor' },
    ],
    medicines: [
      {
        medicineId: 'X',
        name: 'Amoxicillin 500mg',
        storageType: 'ambient',
        minShelfLifeAfterArrivalHours: 12,
      },
    ],
    observedLots: [
      {
        lotId: 'LOT-B1',
        facilityId: 'B',
        medicineId: 'X',
        observedTotalUnits: 100,
        committedUnits: 10,
        countTimestampHour: 0,
        expiryHour: 240,
        plausibleLowUnits: 50,
        plausibleHighUnits: 110,
        minimumRetainedUnits: 20,
      },
    ],
    worldTruth: [{ lotId: 'LOT-B1', physicalTotalUnits: 80, countRevealedHour: 4 }],
    routes: [
      {
        routeId: 'R-BA',
        fromFacilityId: 'B',
        toFacilityId: 'A',
        travelHours: 4,
        capacityUnits: 80,
        available: true,
        supportedStorageTypes: ['ambient'],
      },
    ],
    scheduledProcurements: [
      {
        procurementId: 'PROC-1',
        facilityId: 'A',
        medicineId: 'X',
        arrivalHour: 24,
        quantityUnits: 50,
        expiryHour: 400,
      },
    ],
    dailyUsageHistory: [
      { facilityId: 'A', medicineId: 'X', dayIndex: -1, observedUnits: 10, stockoutCensored: false },
    ],
    hourlyDemand: [{ facilityId: 'A', medicineId: 'X', hour: 20, demandUnits: 15 }],
    reserveRules: [
      {
        facilityId: 'B',
        medicineId: 'X',
        protectionWindowHours: 24,
        bufferUnits: 5,
      },
    ],
  };
}

describe('SEC-01: Vercel HTTP security headers and strict CSP', () => {
  it('enforces HSTS, COOP, CORP, X-Permitted-Cross-Domain-Policies, and strict CSP without unsafe-inline or data:', () => {
    const headerEntries = vercelConfig.headers[0]?.headers ?? [];
    const headerMap = new Map(headerEntries.map((entry) => [entry.key, entry.value]));

    expect(headerMap.get('X-Content-Type-Options')).toBe('nosniff');
    expect(headerMap.get('X-Frame-Options')).toBe('DENY');
    expect(headerMap.get('Referrer-Policy')).toBe('strict-origin-when-cross-origin');
    expect(headerMap.get('Permissions-Policy')).toBe('camera=(), microphone=(), geolocation=()');

    // Must not be weaker than the platform default observed live (max-age=63072000; preload).
    expect(headerMap.get('Strict-Transport-Security')).toBe(
      'max-age=63072000; includeSubDomains; preload',
    );
    expect(headerMap.get('Cross-Origin-Opener-Policy')).toBe('same-origin');
    expect(headerMap.get('Cross-Origin-Resource-Policy')).toBe('same-origin');
    expect(headerMap.get('X-Permitted-Cross-Domain-Policies')).toBe('none');

    const csp = headerMap.get('Content-Security-Policy') ?? '';
    expect(csp).toBe(
      "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'; connect-src 'self'; worker-src 'none'; manifest-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'none'",
    );
    expect(csp).not.toContain("'unsafe-inline'");
    expect(csp).not.toContain('data:');
  });
});

describe('SEC-03: Domain numeric bounds, date range guards, and Float64Array non-overflow', () => {
  it('exports expected security bound constants from domain/types', () => {
    expect(MAX_PROTECTION_WINDOW_HOURS).toBe(1440);
    expect(MAX_QUANTITY).toBe(1_000_000);
    expect(MAX_HOUR_VALUE).toBe(87_600);
    expect(MAX_RESERVE_RULES).toBe(1500);
  });

  it('rejects reserveRules exceeding MAX_RESERVE_RULES and huge protectionWindowHours fast with BOUND_EXCEEDED', () => {
    const base = makeMinimalValidScenario();

    const oversizedWindow = validateScenarioInput({
      ...base,
      reserveRules: [
        {
          facilityId: 'B',
          medicineId: 'X',
          protectionWindowHours: 1_000_000_000,
        },
      ],
    });
    expect(oversizedWindow.valid).toBe(false);
    expect(oversizedWindow.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          path: 'reserveRules[0].protectionWindowHours',
          code: 'BOUND_EXCEEDED',
        }),
      ]),
    );

    const facilities = Array.from({ length: 50 }, (_, i) => ({
      facilityId: `F${i}`,
      name: `Facility ${i}`,
      supportedStorageTypes: ['ambient'] as const,
    }));
    const medicines = Array.from({ length: 30 }, (_, i) => ({
      medicineId: `M${i}`,
      name: `Medicine ${i}`,
      storageType: 'ambient' as const,
      minShelfLifeAfterArrivalHours: 12,
    }));
    const manyRules = [];
    for (let f = 0; f < 50; f++) {
      for (let m = 0; m < 30; m++) {
        manyRules.push({ facilityId: `F${f}`, medicineId: `M${m}`, minimumRetainedUnits: 1 });
      }
    }
    manyRules.push({ facilityId: 'F0', medicineId: 'M0', minimumRetainedUnits: 1 });
    expect(manyRules.length).toBe(MAX_RESERVE_RULES + 1);

    const tooManyRulesRes = validateScenarioInput({
      ...base,
      facilities,
      medicines,
      observedLots: [],
      worldTruth: undefined,
      routes: [],
      scheduledProcurements: [],
      dailyUsageHistory: [],
      hourlyDemand: [],
      reserveRules: manyRules,
    });
    expect(tooManyRulesRes.valid).toBe(false);
    expect(tooManyRulesRes.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          path: 'reserveRules',
          code: 'BOUND_EXCEEDED',
        }),
      ]),
    );
  });

  it('enforces MAX_QUANTITY across lots, worldTruth, routes, procurements, history, demand, and reserveRules', () => {
    const base = makeMinimalValidScenario();
    const overQty = MAX_QUANTITY + 1;

    const lotOver = validateScenarioInput({
      ...base,
      observedLots: [
        {
          ...base.observedLots[0]!,
          observedTotalUnits: overQty,
          committedUnits: overQty,
          plausibleLowUnits: overQty,
          plausibleHighUnits: overQty,
          minimumRetainedUnits: overQty,
        },
      ],
      worldTruth: [{ lotId: 'LOT-B1', physicalTotalUnits: overQty }],
      routes: [{ ...base.routes[0]!, capacityUnits: overQty }],
      scheduledProcurements: [{ ...base.scheduledProcurements[0]!, quantityUnits: overQty }],
      dailyUsageHistory: [
        { facilityId: 'A', medicineId: 'X', dayIndex: -1, observedUnits: overQty, stockoutCensored: false },
      ],
      hourlyDemand: [{ facilityId: 'A', medicineId: 'X', hour: 20, demandUnits: overQty }],
      reserveRules: [
        {
          facilityId: 'B',
          medicineId: 'X',
          minimumRetainedUnits: overQty,
          bufferUnits: overQty,
        },
      ],
    });

    expect(lotOver.valid).toBe(false);
    const boundPaths = lotOver.issues
      .filter((i) => i.code === 'BOUND_EXCEEDED')
      .map((i) => i.path);

    expect(boundPaths).toEqual(
      expect.arrayContaining([
        'observedLots[0].observedTotalUnits',
        'observedLots[0].committedUnits',
        'observedLots[0].plausibleLowUnits',
        'observedLots[0].plausibleHighUnits',
        'observedLots[0].minimumRetainedUnits',
        'worldTruth[0].physicalTotalUnits',
        'routes[0].capacityUnits',
        'scheduledProcurements[0].quantityUnits',
        'dailyUsageHistory[0].observedUnits',
        'hourlyDemand[0].demandUnits',
        'reserveRules[0].minimumRetainedUnits',
        'reserveRules[0].bufferUnits',
      ]),
    );
  });

  it('enforces MAX_HOUR_VALUE on scenario, lot, medicine, route, procurement, and normalizeHourToIsoUtc', () => {
    const base = makeMinimalValidScenario();
    const overHour = MAX_HOUR_VALUE + 1;

    const res = validateScenarioInput({
      ...base,
      asOfHour: overHour,
      dispatchCutoffHour: overHour,
      staleThresholdHours: overHour,
      medicines: [{ ...base.medicines[0]!, minShelfLifeAfterArrivalHours: overHour }],
      observedLots: [
        {
          ...base.observedLots[0]!,
          countTimestampHour: overHour,
          expiryHour: overHour,
        },
      ],
      worldTruth: [{ lotId: 'LOT-B1', physicalTotalUnits: 80, countRevealedHour: overHour }],
      routes: [{ ...base.routes[0]!, travelHours: overHour }],
      scheduledProcurements: [
        {
          ...base.scheduledProcurements[0]!,
          arrivalHour: overHour,
          expiryHour: overHour,
        },
      ],
    });

    expect(res.valid).toBe(false);
    const boundPaths = res.issues
      .filter((i) => i.code === 'BOUND_EXCEEDED')
      .map((i) => i.path);

    expect(boundPaths).toEqual(
      expect.arrayContaining([
        'asOfHour',
        'dispatchCutoffHour',
        'staleThresholdHours',
        'medicines[0].minShelfLifeAfterArrivalHours',
        'observedLots[0].countTimestampHour',
        'observedLots[0].expiryHour',
        'worldTruth[0].countRevealedHour',
        'routes[0].travelHours',
        'scheduledProcurements[0].arrivalHour',
        'scheduledProcurements[0].expiryHour',
      ]),
    );

    expect(() => normalizeHourToIsoUtc('2026-03-01T00:00:00Z', MAX_HOUR_VALUE)).not.toThrow();
    expect(() => normalizeHourToIsoUtc('2026-03-01T00:00:00Z', overHour)).toThrow(
      /MAX_HOUR_VALUE|exceeds/i,
    );
  });

  it('prevents 32-bit signed Int32Array overflow across inventory, reserve, and allocation when hourly demands sum past 2^31-1', () => {
    const base = makeMinimalValidScenario();
    // 3,000 entries of 1,000,000 at hour 0 => sum = 3,000,000,000 (> 2,147,483,647)
    const hugeDemand: HourlyDemandEntry[] = Array.from({ length: 3000 }, () => ({
      facilityId: 'B',
      medicineId: 'X',
      hour: 0,
      demandUnits: 1_000_000,
    }));

    const sim = simulateObservedLedger({
      horizonHours: 4,
      facilities: base.facilities,
      medicines: base.medicines,
      observedLots: [
        {
          lotId: 'LOT-B-HUGE',
          facilityId: 'B',
          medicineId: 'X',
          observedTotalUnits: 2_500_000_000,
          committedUnits: 0,
          countTimestampHour: 0,
          expiryHour: 48,
        },
      ],
      scheduledProcurements: [],
      hourlyDemand: hugeDemand,
    });
    expect(sim.hourlySnapshots[0]?.demandUnits).toBe(3_000_000_000);
    expect(sim.totalDemandUnits).toBe(3_000_000_000);
    expect(sim.totalConsumedUnits).toBe(2_500_000_000);
    expect(sim.totalUnmetUnits).toBe(500_000_000);
    expect(sim.allHoursConserved).toBe(true);

    // Reserve check: 2.5B stock vs 3.0B donor demand -> 0 transferable (would fail if Int32 wrapped to -1.29B)
    const maxTransferable = computeMaxTransferableUnits({
      lotId: 'LOT-B-HUGE',
      facilityId: 'B',
      medicineId: 'X',
      donorLots: [
        {
          lotId: 'LOT-B-HUGE',
          facilityId: 'B',
          medicineId: 'X',
          observedTotalUnits: 2_500_000_000,
          committedUnits: 0,
          countTimestampHour: 0,
          expiryHour: 48,
        },
      ],
      hourlyDemand: hugeDemand,
      defaultProtectionWindowHours: 2,
    });
    expect(maxTransferable).toBe(0);

    const reserveEval = evaluateDonorReserve({
      facilityId: 'B',
      medicineId: 'X',
      donorLots: [
        {
          lotId: 'LOT-B-HUGE',
          facilityId: 'B',
          medicineId: 'X',
          observedTotalUnits: 2_500_000_000,
          committedUnits: 0,
          countTimestampHour: 0,
          expiryHour: 48,
        },
      ],
      hourlyDemand: hugeDemand,
      defaultProtectionWindowHours: 2,
    });
    expect(reserveEval.feasible).toBe(false);
    expect(reserveEval.unmetDonorDemandUnits).toBe(500_000_000);

    // Allocation context pairDemandByHourCache uses Float64Array so allocation also sees 3B demand
    const allocInput = {
      asOfHour: 0,
      facilities: base.facilities,
      medicines: base.medicines,
      observedLots: [
        {
          lotId: 'LOT-B-HUGE',
          facilityId: 'B',
          medicineId: 'X',
          observedTotalUnits: 2_500_000_000,
          committedUnits: 0,
          countTimestampHour: 0,
          expiryHour: 48,
        },
      ],
      routes: base.routes,
      requests: [
        {
          requestId: 'REQ-A',
          facilityId: 'A',
          medicineId: 'X',
          needByHour: 24,
          unmetUnits: 100,
        },
      ],
      hourlyDemand: hugeDemand,
      defaultProtectionWindowHours: 2,
    };
    const ctx = prepareAllocationContext(allocInput);
    const allocRes = allocateTransfersWithContext(allocInput, ctx, false);
    expect(allocRes.totalAllocatedUnits).toBe(0);
  });
});

describe('SEC-04: planProcurement finite/integer validation', () => {
  it('throws descriptive Error for NaN, Infinity, negative, or non-integer orderPlacedHour, leadTimeHours, and non-finite netUnmetNeedTimeline', () => {
    const validBase = {
      facilityId: 'A',
      medicineId: 'X',
      netUnmetNeedTimeline: [0, 10],
      orderPlacedHour: 0,
      leadTimeHours: 1,
      minOrderQty: 0,
      lotMultiple: 1,
      horizonHours: 2,
    };

    for (const badOrderHour of [Number.NaN, -1, Number.POSITIVE_INFINITY, 1.5]) {
      expect(() =>
        planProcurement({ ...validBase, orderPlacedHour: badOrderHour }),
      ).toThrow(/orderPlacedHour/);
    }

    for (const badLeadTime of [Number.NaN, -1, Number.POSITIVE_INFINITY, 0.5]) {
      expect(() =>
        planProcurement({ ...validBase, leadTimeHours: badLeadTime }),
      ).toThrow(/leadTimeHours/);
    }

    expect(() =>
      planProcurement({ ...validBase, netUnmetNeedTimeline: [0, Number.NaN] }),
    ).toThrow(/netUnmetNeedTimeline/);
    expect(() =>
      planProcurement({ ...validBase, netUnmetNeedTimeline: [0, Number.POSITIVE_INFINITY] }),
    ).toThrow(/netUnmetNeedTimeline/);
  });
});

describe('SEC-05: evaluateDashboardScenario defensive worldTruth & expectedConfirmationHours', () => {
  it('synthesizes worldTruth when undefined and when partial, and preserves existing expectedConfirmationHours for other lots', () => {
    const def = createGoldenScenario('confirmed_surplus');

    // 1) worldTruth: undefined with overrides
    const withoutTruth = evaluateDashboardScenario(
      { ...def.scenario, worldTruth: undefined },
      def.category,
      {
        revealMode: 'post-reveal',
        targetLotId: 'LOT-B1',
        revealedCountOverride: 50,
        confirmationDelayOverride: 4,
      },
      def.options ?? {},
    );
    expect(withoutTruth.verification.revealedCountOutcomes[0]?.revealedTotalUnits).toBe(50);
    expect(withoutTruth.verification.revealedCountOutcomes[0]?.revealedAtHour).toBe(4);
    expect(withoutTruth.activeAllocation.totalAllocatedUnits).toBe(17);

    // 2) Partial worldTruth omitting LOT-B1
    const partialTruth = evaluateDashboardScenario(
      {
        ...def.scenario,
        worldTruth: [{ lotId: 'LOT-C1', physicalTotalUnits: 12 }],
      },
      def.category,
      {
        revealMode: 'post-reveal',
        targetLotId: 'LOT-B1',
        revealedCountOverride: 50,
        confirmationDelayOverride: 4,
      },
      def.options ?? {},
    );
    expect(
      partialTruth.verification.revealedCountOutcomes.find((o) => o.lotId === 'LOT-B1')
        ?.revealedTotalUnits,
    ).toBe(50);
    expect(partialTruth.activeAllocation.totalAllocatedUnits).toBe(17);

    // 3) Preserves options.expectedConfirmationHours for other lots when confirmationDelayOverride is set
    const twoStaleScenario: ScenarioInput = {
      ...def.scenario,
      observedLots: def.scenario.observedLots.map((lot) => ({
        ...lot,
        verificationRequired: true,
      })),
    };
    const preserved = evaluateDashboardScenario(
      twoStaleScenario,
      def.category,
      {
        revealMode: 'pre-reveal',
        targetLotId: 'LOT-B1',
        confirmationDelayOverride: 4,
      },
      {
        ...(def.options ?? {}),
        expectedConfirmationHours: new Map([
          ['LOT-B1', 1],
          ['LOT-C1', 9],
        ]),
      },
    );
    const checkB1 = preserved.verification.rankedChecks.find((c) => c.lotId === 'LOT-B1');
    const checkC1 = preserved.verification.rankedChecks.find((c) => c.lotId === 'LOT-C1');
    expect(checkB1?.expectedConfirmationHour).toBe(4);
    expect(checkC1?.expectedConfirmationHour).toBe(9);
  });
});

describe('SEC-06: Defensive uncached precomputedPrePlan, allocation lotOverride guard, and inventory cache key', () => {
  it('planWithVerification handles standalone precomputedPrePlan not present in verificationContextCache', () => {
    const def = createGoldenScenario('confirmed_surplus');
    const baseInput = {
      asOfHour: def.scenario.asOfHour,
      dispatchCutoffHour: def.scenario.dispatchCutoffHour ?? def.scenario.horizonHours,
      ...(def.scenario.staleThresholdHours !== undefined
        ? { staleThresholdHours: def.scenario.staleThresholdHours }
        : {}),
      facilities: def.scenario.facilities,
      medicines: def.scenario.medicines,
      observedLots: def.scenario.observedLots,
      routes: def.scenario.routes,
      requests: [
        {
          requestId: 'REQ::A::X',
          facilityId: 'A',
          medicineId: 'X',
          needByHour: 36,
          unmetUnits: 30,
        },
      ],
      ...(def.scenario.reserveRules !== undefined
        ? { reserveRules: def.scenario.reserveRules }
        : {}),
      hourlyDemand: def.scenario.hourlyDemand,
    };

    const prePlan = planWithVerification(baseInput);
    const detachedPrePlan = { ...prePlan };

    const postPlan = planWithVerification({
      ...baseInput,
      precomputedPrePlan: detachedPrePlan,
      revealedCounts: [{ lotId: 'LOT-B1', revealedTotalUnits: 50, revealedAtHour: 4 }],
    });
    expect(postPlan.finalAllocation.totalAllocatedUnits).toBe(17);
  });

  it('allocateTransfersWithContext throws an explicit Error (not TypeError) when onlyCandidateLotIdx is passed without lotOverride', () => {
    const base = makeMinimalValidScenario();
    const allocInput = {
      asOfHour: 0,
      facilities: base.facilities,
      medicines: base.medicines,
      observedLots: base.observedLots,
      routes: base.routes,
      requests: [
        {
          requestId: 'REQ-A',
          facilityId: 'A',
          medicineId: 'X',
          needByHour: 24,
          unmetUnits: 30,
        },
      ],
    };
    const ctx = prepareAllocationContext(allocInput);

    let caught: unknown;
    try {
      allocateTransfersWithContext({ ...allocInput, onlyCandidateLotIdx: 0 }, ctx, false);
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(Error);
    expect(caught).not.toBeInstanceOf(TypeError);
  });

  it('invalidates inventory demandCacheByArray when a shared hourlyDemand array is mutated', () => {
    const base = makeMinimalValidScenario();
    const mutableDemand: HourlyDemandEntry[] = [
      { facilityId: 'A', medicineId: 'X', hour: 0, demandUnits: 10 },
    ];
    const first = simulateObservedLedger({
      horizonHours: 4,
      facilities: base.facilities,
      medicines: base.medicines,
      observedLots: base.observedLots,
      scheduledProcurements: [],
      hourlyDemand: mutableDemand,
    });
    expect(first.totalDemandUnits).toBe(10);

    mutableDemand.push({ facilityId: 'A', medicineId: 'X', hour: 1, demandUnits: 25 });
    const second = simulateObservedLedger({
      horizonHours: 4,
      facilities: base.facilities,
      medicines: base.medicines,
      observedLots: base.observedLots,
      scheduledProcurements: [],
      hourlyDemand: mutableDemand,
    });
    expect(second.totalDemandUnits).toBe(35);
  });
});

describe('QUAL-06: Additional validation and pre-horizon inventory transfer branch coverage', () => {
  it('reports validation issues for invalid dispatchCutoffHour, staleThresholdHours, and reserveRules fields', () => {
    const base = makeMinimalValidScenario();
    const res = validateScenarioInput({
      ...base,
      dispatchCutoffHour: -1,
      staleThresholdHours: -1,
      reserveRules: [
        {
          facilityId: 'UNKNOWN_FAC',
          medicineId: 'UNKNOWN_MED',
          minimumRetainedUnits: -5,
          protectionWindowHours: -2,
          bufferUnits: -3,
        },
        {
          facilityId: 'B',
          medicineId: 'X',
          minimumRetainedUnits: 5,
        },
        {
          facilityId: 'B',
          medicineId: 'X',
          minimumRetainedUnits: 10,
        },
      ],
    });

    expect(res.valid).toBe(false);
    expect(res.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ path: 'dispatchCutoffHour', code: 'INVALID_HOUR' }),
        expect.objectContaining({ path: 'staleThresholdHours', code: 'INVALID_HOUR' }),
        expect.objectContaining({ path: 'reserveRules[0].facilityId', code: 'DANGLING_FK' }),
        expect.objectContaining({ path: 'reserveRules[0].medicineId', code: 'DANGLING_FK' }),
        expect.objectContaining({ path: 'reserveRules[0].minimumRetainedUnits', code: 'INVALID_QUANTITY' }),
        expect.objectContaining({ path: 'reserveRules[0].protectionWindowHours', code: 'INVALID_HOUR' }),
        expect.objectContaining({ path: 'reserveRules[0].bufferUnits', code: 'INVALID_QUANTITY' }),
        expect.objectContaining({ path: 'reserveRules[2]', code: 'DUPLICATE_ID' }),
      ]),
    );
  });

  it('conserves units for pre-horizon in-transit transfers (dispatchHour < 0)', () => {
    const base = makeMinimalValidScenario();
    const sim = simulateObservedLedger({
      horizonHours: 6,
      facilities: base.facilities,
      medicines: base.medicines,
      observedLots: [],
      scheduledProcurements: [],
      hourlyDemand: [{ facilityId: 'A', medicineId: 'X', hour: 4, demandUnits: 15 }],
      transfers: [
        {
          transferId: 'XFER-PRE-1',
          lotId: 'LOT-EXT-1',
          fromFacilityId: 'B',
          toFacilityId: 'A',
          medicineId: 'X',
          dispatchHour: -2,
          arrivalHour: 3,
          quantityUnits: 20,
          expiryHour: 24,
        },
        {
          transferId: 'XFER-PRE-2',
          lotId: 'LOT-EXT-2',
          fromFacilityId: 'B',
          toFacilityId: 'A',
          medicineId: 'X',
          dispatchHour: -3,
          arrivalHour: 3,
          quantityUnits: 5,
          expiryHour: 24,
        },
      ],
    });

    expect(sim.initialTotalUnits).toBe(25);
    expect(sim.totalConsumedUnits).toBe(15);
    expect(sim.endingFacilityUnits).toBe(10);
    expect(sim.endingInTransitUnits).toBe(0);
    expect(sim.allHoursConserved).toBe(true);
  });
});
