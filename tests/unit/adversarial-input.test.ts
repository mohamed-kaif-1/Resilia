import { describe, expect, it } from 'vitest';
import { runScenarioSimulation } from '../../src/domain/engine';
import {
  MAX_DEMAND_RECORDS,
  MAX_LOTS,
  MAX_PROCUREMENTS,
  MAX_QUANTITY,
} from '../../src/domain/types';
import { validateScenarioInput } from '../../src/domain/validation';
import type { ScenarioInput } from '../../src/domain/types';

/**
 * Adversarial-input regression tests.
 *
 * Every assertion below was derived from observed behaviour (a probe run against the real
 * validators), not from assumptions about what the code "should" do. The purpose is to pin
 * the trust boundary of a purely client-side tool that accepts structured scenario data:
 * malformed or hostile input must be rejected deterministically, and hostile identifiers must
 * never escape into prototype space.
 */

const BASE: ScenarioInput = {
  scenarioId: 'ADV',
  label: 'Adversarial',
  source: 'synthetic',
  originIsoUtc: '2026-12-07T00:00:00.000Z',
  asOfHour: 0,
  horizonHours: 24,
  dispatchCutoffHour: 12,
  staleThresholdHours: 12,
  facilities: [
    { facilityId: 'F1', name: 'Donor', supportedStorageTypes: ['ambient'], role: 'donor' },
    { facilityId: 'F2', name: 'Recipient', supportedStorageTypes: ['ambient'], role: 'recipient' },
  ],
  medicines: [
    { medicineId: 'M1', name: 'Med', storageType: 'ambient', minShelfLifeAfterArrivalHours: 12 },
  ],
  observedLots: [
    {
      lotId: 'L1',
      facilityId: 'F1',
      medicineId: 'M1',
      observedTotalUnits: 100,
      committedUnits: 0,
      countTimestampHour: 0,
      expiryHour: 100,
    },
  ],
  routes: [
    {
      routeId: 'R1',
      fromFacilityId: 'F1',
      toFacilityId: 'F2',
      travelHours: 4,
      capacityUnits: 50,
      available: true,
      supportedStorageTypes: ['ambient'],
    },
  ],
  scheduledProcurements: [],
  dailyUsageHistory: [],
  hourlyDemand: [{ facilityId: 'F2', medicineId: 'M1', hour: 1, demandUnits: 5 }],
};

function issuesFor(scenario: ScenarioInput) {
  return validateScenarioInput(scenario).issues;
}

describe('Adversarial scenario input', () => {
  it('rejects duplicate lot identifiers instead of silently double-counting stock', () => {
    const issues = issuesFor({
      ...BASE,
      observedLots: [BASE.observedLots[0]!, { ...BASE.observedLots[0]! }],
    });
    expect(issues.some((i) => i.code === 'DUPLICATE_ID')).toBe(true);
    expect(() => runScenarioSimulation({ ...BASE, observedLots: [BASE.observedLots[0]!, { ...BASE.observedLots[0]! }] }, 'accurate_stock')).toThrow(
      /Invalid ScenarioInput/,
    );
  });

  it('accepts an empty dataset and returns zeroed, conserved metrics', () => {
    const empty: ScenarioInput = {
      ...BASE,
      observedLots: [],
      routes: [],
      scheduledProcurements: [],
      hourlyDemand: [],
      dailyUsageHistory: [],
    };
    expect(validateScenarioInput(empty).valid).toBe(true);

    const out = runScenarioSimulation(empty, 'accurate_stock');
    for (const policy of ['ledger-only', 'always-confirm', 'targeted-verification'] as const) {
      const metrics = out.resultsByPolicy[policy].metrics;
      expect(metrics.unmetUnits).toBe(0);
      expect(metrics.allocatedUnits).toBe(0);
      expect(metrics.conservationValid).toBe(true);
    }
  });

  it('rejects quantities that are unsafe integers even though they are whole numbers', () => {
    const issues = issuesFor({
      ...BASE,
      observedLots: [
        { ...BASE.observedLots[0]!, observedTotalUnits: Number.MAX_SAFE_INTEGER + 2 },
      ],
    });
    expect(issues.some((i) => i.code === 'BOUND_EXCEEDED')).toBe(true);
  });

  it('rejects hours beyond MAX_HOUR_VALUE and non-finite demand', () => {
    const hourIssues = issuesFor({
      ...BASE,
      hourlyDemand: [{ facilityId: 'F2', medicineId: 'M1', hour: 1_000_000_000, demandUnits: 5 }],
    });
    expect(hourIssues.some((i) => i.code === 'BOUND_EXCEEDED')).toBe(true);

    const nanIssues = issuesFor({
      ...BASE,
      hourlyDemand: [{ facilityId: 'F2', medicineId: 'M1', hour: 1, demandUnits: Number.NaN }],
    });
    expect(nanIssues.some((i) => i.code === 'INVALID_QUANTITY')).toBe(true);
  });

  it('rejects negative committed units', () => {
    const issues = issuesFor({
      ...BASE,
      observedLots: [{ ...BASE.observedLots[0]!, committedUnits: -5 }],
    });
    expect(issues.some((i) => i.code === 'INVALID_QUANTITY')).toBe(true);
  });

  it('never pollutes Object.prototype when identifiers use hostile key names', () => {
    const before = Object.getOwnPropertyNames(Object.prototype).sort();

    for (const hostileId of ['__proto__', 'constructor', 'prototype', 'toString']) {
      const scenario: ScenarioInput = {
        ...BASE,
        observedLots: [{ ...BASE.observedLots[0]!, lotId: hostileId }],
        routes: [{ ...BASE.routes[0]!, routeId: hostileId }],
      };
      // Hostile identifiers are data, not code: they may be accepted, but must not mutate
      // shared prototype state and must not crash the planner.
      const out = runScenarioSimulation(scenario, 'accurate_stock');
      expect(out.resultsByPolicy['targeted-verification'].metrics.conservationValid).toBe(true);
    }

    expect(Object.getOwnPropertyNames(Object.prototype).sort()).toEqual(before);
    expect(({} as Record<string, unknown>)['polluted']).toBeUndefined();
  });

  it('bounds the theoretical aggregate so sums stay inside the safe-integer range', () => {
    // The invariant the numeric hardening depends on: even the largest legal scenario cannot
    // push an aggregate past 2^53-1, so Float64 accumulators remain exact. With MAX_QUANTITY
    // at 1e6 and the largest record count at 20,000 the ceiling is 2e10 — five orders of
    // magnitude below the 9.007e15 safe-integer limit.
    const aggregateCeiling =
      Math.max(MAX_LOTS, MAX_PROCUREMENTS, MAX_DEMAND_RECORDS) * MAX_QUANTITY;
    expect(aggregateCeiling).toBeLessThan(Number.MAX_SAFE_INTEGER);
    expect(MAX_QUANTITY * MAX_LOTS).toBeLessThanOrEqual(aggregateCeiling);
  });
});
