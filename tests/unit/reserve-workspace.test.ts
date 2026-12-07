import { describe, expect, it } from 'vitest';
import {
  computeMaxTransferableUnits,
  createTransferableWorkspace,
  type MaxTransferableLotInput,
} from '../../src/domain/reserve';
import type { HourlyDemandEntry, ObservedLot } from '../../src/domain/types';

/**
 * Regression coverage for the reserve scratch-buffer ownership refactor.
 *
 * These computations previously shared module-level arrays, so any interleaved or nested
 * invocation could overwrite another call's working state. The tests below pin the two
 * properties that broke under that design: (a) results must not depend on what was computed
 * before, and (b) two independent workspaces must be able to interleave freely.
 */

const LOTS: readonly ObservedLot[] = [
  {
    lotId: 'LOT-A',
    facilityId: 'B',
    medicineId: 'X',
    observedTotalUnits: 100,
    committedUnits: 0,
    countTimestampHour: 0,
    expiryHour: 100,
  },
  {
    lotId: 'LOT-B',
    facilityId: 'B',
    medicineId: 'X',
    observedTotalUnits: 40,
    committedUnits: 10,
    countTimestampHour: 0,
    expiryHour: 50,
  },
  {
    lotId: 'LOT-EARLY',
    facilityId: 'B',
    medicineId: 'X',
    observedTotalUnits: 5,
    committedUnits: 0,
    countTimestampHour: 0,
    expiryHour: 2,
  },
];

const DEMAND: readonly HourlyDemandEntry[] = Array.from({ length: 24 }, (_, hour) => ({
  facilityId: 'B',
  medicineId: 'X',
  hour,
  demandUnits: 2,
}));

function inputFor(
  lotId: string,
  donorLots: readonly ObservedLot[] = LOTS,
): MaxTransferableLotInput {
  return {
    lotId,
    facilityId: 'B',
    medicineId: 'X',
    donorLots,
    hourlyDemand: [...DEMAND],
    defaultProtectionWindowHours: 24,
    reserveRule: {
      facilityId: 'B',
      medicineId: 'X',
      protectionWindowHours: 24,
      bufferUnits: 10,
    },
  };
}

describe('Reserve workspace ownership', () => {
  it('produces the same result when a single workspace is reused across different lots', () => {
    const workspace = createTransferableWorkspace();

    const firstA = computeMaxTransferableUnits(inputFor('LOT-A'), workspace);
    const firstB = computeMaxTransferableUnits(inputFor('LOT-B'), workspace);
    const secondA = computeMaxTransferableUnits(inputFor('LOT-A'), workspace);
    const secondB = computeMaxTransferableUnits(inputFor('LOT-B'), workspace);

    // Fresh-workspace reference values (default argument allocates a new workspace).
    expect(firstA).toBe(computeMaxTransferableUnits(inputFor('LOT-A')));
    expect(firstB).toBe(computeMaxTransferableUnits(inputFor('LOT-B')));

    // Reuse must not drift: the second pass sees no residue from the first.
    expect(secondA).toBe(firstA);
    expect(secondB).toBe(firstB);
  });

  it('lets two independent workspaces interleave without contaminating each other', () => {
    const workspaceOne = createTransferableWorkspace();
    const workspaceTwo = createTransferableWorkspace();

    const referenceA = computeMaxTransferableUnits(inputFor('LOT-A'));
    const referenceB = computeMaxTransferableUnits(inputFor('LOT-B'));

    for (let iteration = 0; iteration < 12; iteration++) {
      expect(computeMaxTransferableUnits(inputFor('LOT-A'), workspaceOne)).toBe(referenceA);
      expect(computeMaxTransferableUnits(inputFor('LOT-B'), workspaceTwo)).toBe(referenceB);
    }
  });

  it('does not leak stale entries when the donor set shrinks between calls', () => {
    const workspace = createTransferableWorkspace();
    const largeSet = computeMaxTransferableUnits(inputFor('LOT-A'), workspace);
    expect(largeSet).toBeGreaterThan(0);

    const singleLot: readonly ObservedLot[] = [LOTS[0]!];
    const freshResult = computeMaxTransferableUnits(inputFor('LOT-A', singleLot));
    const reusedResult = computeMaxTransferableUnits(inputFor('LOT-A', singleLot), workspace);

    expect(reusedResult).toBe(freshResult);
    // The workspace must hold exactly the current donor set, not the previous one.
    expect(workspace.baseLotIds).toEqual(['LOT-A']);
  });

  it('keeps results bounded by available stock and non-negative for every lot', () => {
    const workspace = createTransferableWorkspace();
    for (const lot of LOTS) {
      const result = computeMaxTransferableUnits(inputFor(lot.lotId), workspace);
      const uncommitted = Math.max(0, lot.observedTotalUnits - lot.committedUnits);
      expect(result).toBeGreaterThanOrEqual(0);
      expect(result).toBeLessThanOrEqual(uncommitted);
      expect(Number.isSafeInteger(result)).toBe(true);
    }
  });
});
