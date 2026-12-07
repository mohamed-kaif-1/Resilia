import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { allocateTransfers, type TransferProposal } from '../../src/domain/allocation';
import { runScenarioSimulation } from '../../src/domain/engine';
import { simulateObservedLedger } from '../../src/domain/inventory';
import { MAX_HOUR_VALUE, MAX_QUANTITY } from '../../src/domain/types';
import type {
  Facility,
  HourlyDemandEntry,
  Medicine,
  ObservedLot,
  Route,
  ScheduledProcurement,
  ScenarioInput,
} from '../../src/domain/types';

/**
 * Property-based invariant tests (fast-check).
 *
 * Example-based tests pin known cases; these search a large input space for violations of
 * the safety properties a medicine-shortage planner must never break:
 *
 *   P1. Unit conservation: nothing is created or destroyed in the ledger.
 *   P2. Allocation safety: never allocate more than a lot holds, never emit non-positive
 *       or non-integer transfer quantities.
 *   P3. Determinism: identical input yields byte-identical output.
 *   P4. Overflow safety: very large but individually bounded quantities never produce
 *       negative, NaN or non-finite decision metrics.
 */

const FACILITIES: readonly Facility[] = [
  { facilityId: 'F1', name: 'Donor', supportedStorageTypes: ['ambient'], role: 'donor' },
  { facilityId: 'F2', name: 'Recipient', supportedStorageTypes: ['ambient'], role: 'recipient' },
];
const MEDICINES: readonly Medicine[] = [
  { medicineId: 'M1', name: 'Med', storageType: 'ambient', minShelfLifeAfterArrivalHours: 12 },
];

const expiryHoursArb = fc.integer({ min: 0, max: 96 });
const unitsArb = fc.integer({ min: 0, max: 5_000 });

const lotArb: fc.Arbitrary<ObservedLot> = fc
  .record({
    facilityId: fc.constantFrom('F1', 'F2'),
    medicineId: fc.constant('M1'),
    observedTotalUnits: unitsArb,
    committedUnits: unitsArb,
    expiryHour: expiryHoursArb,
  })
  .map((lot) => ({
    lotId: 'LOT',
    facilityId: lot.facilityId,
    medicineId: lot.medicineId,
    observedTotalUnits: lot.observedTotalUnits,
    committedUnits: lot.committedUnits,
    countTimestampHour: 0,
    expiryHour: lot.expiryHour,
  }));

const uniqueLotsArb = fc
  .array(lotArb, { minLength: 1, maxLength: 5 })
  .map((lots) => lots.map((lot, index) => ({ ...lot, lotId: `LOT-${index}` })));

const demandArb: fc.Arbitrary<HourlyDemandEntry> = fc.record({
  facilityId: fc.constantFrom('F1', 'F2'),
  medicineId: fc.constant('M1'),
  hour: fc.integer({ min: 0, max: 47 }),
  demandUnits: fc.integer({ min: 0, max: 500 }),
});

const procurementArb: fc.Arbitrary<ScheduledProcurement> = fc.record({
  procurementId: fc.string({ minLength: 1, maxLength: 6 }),
  facilityId: fc.constantFrom('F1', 'F2'),
  medicineId: fc.constant('M1'),
  arrivalHour: fc.integer({ min: 0, max: 47 }),
  quantityUnits: unitsArb,
  expiryHour: fc.integer({ min: 0, max: 120 }),
});

describe('Property: ledger invariants', () => {
  it('P1 conserves every unit for arbitrary lots, demand and receipts', () => {
    fc.assert(
      fc.property(
        uniqueLotsArb,
        fc.array(demandArb, { maxLength: 12 }),
        fc.array(procurementArb, { maxLength: 3 }),
        (observedLots, hourlyDemand, scheduledProcurements) => {
          const result = simulateObservedLedger({
            horizonHours: 48,
            facilities: FACILITIES,
            medicines: MEDICINES,
            observedLots,
            scheduledProcurements,
            hourlyDemand,
          });

          expect(result.allHoursConserved, 'conservation must hold at every hour').toBe(true);
          expect(result.totalConsumedUnits).toBeGreaterThanOrEqual(0);
          expect(result.totalUnmetUnits).toBeGreaterThanOrEqual(0);
          expect(result.endingFacilityUnits).toBeGreaterThanOrEqual(0);
          expect(Number.isFinite(result.totalUnmetUnits)).toBe(true);
          // Served + unmet must account for all demand exactly.
          expect(result.totalConsumedUnits + result.totalUnmetUnits).toBe(
            result.totalDemandUnits,
          );
        },
      ),
      { numRuns: 120 },
    );
  });

  it('P2 never allocates more than a lot holds and never emits a non-positive quantity', () => {
    fc.assert(
      fc.property(
        uniqueLotsArb,
        fc.integer({ min: 1, max: 500 }),
        (observedLots, unmetUnits) => {
          const routes: Route[] = [
            {
              routeId: 'R1',
              fromFacilityId: 'F1',
              toFacilityId: 'F2',
              travelHours: 4,
              capacityUnits: 10_000,
              available: true,
              supportedStorageTypes: ['ambient'],
            },
          ];

          const result = allocateTransfers({
            asOfHour: 0,
            facilities: FACILITIES,
            medicines: MEDICINES,
            observedLots,
            routes,
            requests: [
              {
                requestId: 'REQ-1',
                facilityId: 'F2',
                medicineId: 'M1',
                needByHour: 24,
                unmetUnits,
                dispatchHour: 0,
              },
            ],
          });

          const uncommittedByLot = new Map(
            observedLots.map((lot) => [lot.lotId, Math.max(0, lot.observedTotalUnits - lot.committedUnits)]),
          );
          const allocatedByLot = new Map<string, number>();
          for (const proposal of result.proposals as TransferProposal[]) {
            expect(Number.isInteger(proposal.quantityUnits)).toBe(true);
            expect(proposal.quantityUnits).toBeGreaterThan(0);
            allocatedByLot.set(
              proposal.lotId,
              (allocatedByLot.get(proposal.lotId) ?? 0) + proposal.quantityUnits,
            );
          }
          for (const [lotId, allocated] of allocatedByLot) {
            expect(allocated).toBeLessThanOrEqual(uncommittedByLot.get(lotId) ?? 0);
          }
          expect(result.totalAllocatedUnits).toBeLessThanOrEqual(
            observedLots.reduce(
              (sum, lot) => sum + Math.max(0, lot.observedTotalUnits - lot.committedUnits),
              0,
            ),
          );
        },
      ),
      { numRuns: 80 },
    );
  });
});

function buildScenario(overrides: Partial<ScenarioInput> = {}): ScenarioInput {
  return {
    scenarioId: 'PROP',
    label: 'Property scenario',
    source: 'synthetic',
    originIsoUtc: '2026-12-07T00:00:00.000Z',
    asOfHour: 0,
    horizonHours: 24,
    dispatchCutoffHour: 12,
    staleThresholdHours: 12,
    facilities: [...FACILITIES],
    medicines: [...MEDICINES],
    observedLots: [
      {
        lotId: 'LOT-A',
        facilityId: 'F1',
        medicineId: 'M1',
        observedTotalUnits: 120,
        committedUnits: 20,
        countTimestampHour: 0,
        expiryHour: 200,
      },
      {
        lotId: 'LOT-B',
        facilityId: 'F2',
        medicineId: 'M1',
        observedTotalUnits: 30,
        committedUnits: 0,
        countTimestampHour: 0,
        expiryHour: 200,
      },
    ],
    routes: [
      {
        routeId: 'R1',
        fromFacilityId: 'F1',
        toFacilityId: 'F2',
        travelHours: 4,
        capacityUnits: 500,
        available: true,
        supportedStorageTypes: ['ambient'],
      },
    ],
    scheduledProcurements: [],
    dailyUsageHistory: Array.from({ length: 28 }, (_, dayIndex) => ({
      facilityId: 'F2',
      medicineId: 'M1',
      dayIndex: dayIndex - 28,
      observedUnits: 20,
      stockoutCensored: false,
    })),
    hourlyDemand: Array.from({ length: 24 }, (_, hour) => ({
      facilityId: 'F2',
      medicineId: 'M1',
      hour,
      demandUnits: 5,
    })),
    ...overrides,
  };
}

describe('Property: determinism and overflow safety', () => {
  it('P3 produces byte-identical output for identical input', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 40 }), (demandUnits) => {
        const scenario = buildScenario({
          hourlyDemand: Array.from({ length: 24 }, (_, hour) => ({
            facilityId: 'F2',
            medicineId: 'M1',
            hour,
            demandUnits,
          })),
        });
        const first = JSON.stringify(runScenarioSimulation(scenario, 'accurate_stock'));
        const second = JSON.stringify(runScenarioSimulation(scenario, 'accurate_stock'));
        expect(second).toBe(first);
      }),
      { numRuns: 15 },
    );
  });

  it('P4 keeps metrics finite and non-negative at extreme but individually bounded magnitudes', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: MAX_QUANTITY - 10, max: MAX_QUANTITY }),
        fc.integer({ min: 1, max: 1000 }),
        (bigQuantity, hourly) => {
          // Aggregate demand across 24 hours can exceed 2^31 even though each entry is bounded.
          const scenario = buildScenario({
            observedLots: [
              {
                lotId: 'LOT-A',
                facilityId: 'F1',
                medicineId: 'M1',
                observedTotalUnits: bigQuantity,
                committedUnits: 0,
                countTimestampHour: 0,
                expiryHour: MAX_HOUR_VALUE,
              },
              {
                lotId: 'LOT-B',
                facilityId: 'F2',
                medicineId: 'M1',
                observedTotalUnits: bigQuantity,
                committedUnits: 0,
                countTimestampHour: 0,
                expiryHour: MAX_HOUR_VALUE,
              },
            ],
            hourlyDemand: Array.from({ length: 24 }, (_, hour) => ({
              facilityId: 'F2',
              medicineId: 'M1',
              hour,
              demandUnits: bigQuantity / 24 > 0 ? Math.ceil(bigQuantity / 24) : hourly,
            })),
          });

          const comparison = runScenarioSimulation(scenario, 'accurate_stock');
          for (const policy of ['ledger-only', 'always-confirm', 'targeted-verification'] as const) {
            const metrics = comparison.resultsByPolicy[policy].metrics;
            expect(Number.isFinite(metrics.unmetUnits)).toBe(true);
            expect(metrics.unmetUnits).toBeGreaterThanOrEqual(0);
            expect(metrics.allocatedUnits).toBeGreaterThanOrEqual(0);
            expect(Number.isInteger(metrics.unmetUnits)).toBe(true);
            expect(metrics.conservationValid).toBe(true);
          }
        },
      ),
      { numRuns: 6 },
    );
  });
});
