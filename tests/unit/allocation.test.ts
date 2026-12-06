import { describe, expect, it } from 'vitest';
import {
  allocateTransfers,
  allocateTransfersWithContext,
  prepareAllocationContext,
} from '../../src/domain/allocation';
import type { Facility, Medicine, ObservedLot, Route } from '../../src/domain/types';

const facilities: Facility[] = [
  { facilityId: 'A', name: 'Clinic A', supportedStorageTypes: ['ambient'] },
  { facilityId: 'D', name: 'Clinic D', supportedStorageTypes: ['ambient'] },
  { facilityId: 'B', name: 'Donor B', supportedStorageTypes: ['ambient'] },
  { facilityId: 'C', name: 'Donor C', supportedStorageTypes: ['ambient'] },
];

const medicines: Medicine[] = [
  {
    medicineId: 'X',
    name: 'Amoxicillin',
    storageType: 'ambient',
    minShelfLifeAfterArrivalHours: 12,
  },
  {
    medicineId: 'Y',
    name: 'Insulin',
    storageType: 'cold-chain',
    minShelfLifeAfterArrivalHours: 12,
  },
];

describe('Shared-ledger multi-request allocation', () => {
  it('protects cumulative donor reserves and route capacities across concurrent requests', () => {
    // Donor B has 60 observed, 0 committed, minimumRetainedUnits = 30 -> 30 total headroom.
    // Request R2 (needByHour=24, unmet=20) runs before R1 (needByHour=36, unmet=25).
    // R2 takes 20 from B (leaving 10 headroom). R1 takes remaining 10 from B and 12 from C -> 3 unmet.
    const lots: ObservedLot[] = [
      {
        lotId: 'LOT-B1',
        facilityId: 'B',
        medicineId: 'X',
        observedTotalUnits: 60,
        committedUnits: 0,
        countTimestampHour: 24,
        expiryHour: 200,
      },
      {
        lotId: 'LOT-C1',
        facilityId: 'C',
        medicineId: 'X',
        observedTotalUnits: 12,
        committedUnits: 0,
        countTimestampHour: 24,
        expiryHour: 200,
      },
    ];
    const routes: Route[] = [
      {
        routeId: 'R-BA',
        fromFacilityId: 'B',
        toFacilityId: 'A',
        travelHours: 8,
        capacityUnits: 50,
        available: true,
        supportedStorageTypes: ['ambient'],
      },
      {
        routeId: 'R-BD',
        fromFacilityId: 'B',
        toFacilityId: 'D',
        travelHours: 6,
        capacityUnits: 50,
        available: true,
        supportedStorageTypes: ['ambient'],
      },
      {
        routeId: 'R-CA',
        fromFacilityId: 'C',
        toFacilityId: 'A',
        travelHours: 10,
        capacityUnits: 50,
        available: true,
        supportedStorageTypes: ['ambient'],
      },
    ];

    const result = allocateTransfers({
      asOfHour: 24,
      facilities,
      medicines,
      observedLots: lots,
      routes,
      reserveRules: [{ facilityId: 'B', medicineId: 'X', minimumRetainedUnits: 30 }],
      requests: [
        { requestId: 'REQ-1', facilityId: 'A', medicineId: 'X', needByHour: 36, unmetUnits: 25, dispatchHour: 0 },
        { requestId: 'REQ-2', facilityId: 'D', medicineId: 'X', needByHour: 24, unmetUnits: 20, dispatchHour: 0 },
      ],
    });

    expect(result.totalAllocatedUnits).toBe(42);
    expect(result.totalRemainingUnmetUnits).toBe(3);

    // REQ-2 (D, needBy=24) got 20 from B
    expect(result.proposals[0]?.requestId).toBe('REQ-2');
    expect(result.proposals[0]?.quantityUnits).toBe(20);
    // REQ-1 (A, needBy=36) got remaining 10 from B + 12 from C
    expect(result.proposals[1]?.requestId).toBe('REQ-1');
    expect(result.proposals[1]?.fromFacilityId).toBe('B');
    expect(result.proposals[1]?.quantityUnits).toBe(10);
    expect(result.proposals[2]?.fromFacilityId).toBe('C');
    expect(result.proposals[2]?.quantityUnits).toBe(12);

    // Cumulative donor reserve headroom at B is now 0
    expect(result.ledgers.remainingDonorReserveHeadroom.get('B::X')).toBe(0);
    expect(result.ledgers.remainingLotUnits.get('LOT-B1')).toBe(30); // 30 retained!
    expect(result.ledgers.remainingLotUnits.get('LOT-C1')).toBe(0);
    expect(result.ledgers.remainingNeed.get('REQ-1')).toBe(3);
  });

  it('sorts requests and candidate donors/lots/routes deterministically and records rejected options', () => {
    const lots: ObservedLot[] = [
      {
        lotId: 'LOT-UNCONF',
        facilityId: 'B',
        medicineId: 'X',
        observedTotalUnits: 20,
        committedUnits: 0,
        countTimestampHour: 0, // stale vs asOfHour 24
        expiryHour: 100,
      },
      {
        lotId: 'LOT-CONF-LATE-EXP',
        facilityId: 'B',
        medicineId: 'X',
        observedTotalUnits: 15,
        committedUnits: 0,
        countTimestampHour: 24,
        expiryHour: 180,
      },
      {
        lotId: 'LOT-CONF-EARLY-EXP-2',
        facilityId: 'C',
        medicineId: 'X',
        observedTotalUnits: 10,
        committedUnits: 0,
        countTimestampHour: 24,
        expiryHour: 120,
      },
      {
        lotId: 'LOT-CONF-EARLY-EXP-1',
        facilityId: 'C',
        medicineId: 'X',
        observedTotalUnits: 10,
        committedUnits: 0,
        countTimestampHour: 24,
        expiryHour: 120,
      },
      {
        lotId: 'LOT-CONF-B-TIE',
        facilityId: 'B',
        medicineId: 'X',
        observedTotalUnits: 5,
        committedUnits: 0,
        countTimestampHour: 24,
        expiryHour: 120,
      },
      {
        lotId: 'LOT-FLAGGED-2',
        facilityId: 'D',
        medicineId: 'X',
        observedTotalUnits: 5,
        committedUnits: 0,
        countTimestampHour: 24,
        expiryHour: 120,
        verificationRequired: true,
      },
      {
        lotId: 'LOT-FLAGGED',
        facilityId: 'D',
        medicineId: 'X',
        observedTotalUnits: 5,
        committedUnits: 0,
        countTimestampHour: 24,
        expiryHour: 120,
        verificationRequired: true,
      },
      {
        lotId: 'LOT-OTHER-MED',
        facilityId: 'B',
        medicineId: 'Y',
        observedTotalUnits: 50,
        committedUnits: 0,
        countTimestampHour: 24,
        expiryHour: 120,
      },
    ];

    const routes: Route[] = [
      {
        routeId: 'R-BA-2',
        fromFacilityId: 'B',
        toFacilityId: 'A',
        travelHours: 4,
        capacityUnits: 10,
        available: true,
        supportedStorageTypes: ['ambient'],
      },
      {
        routeId: 'R-BA-1',
        fromFacilityId: 'B',
        toFacilityId: 'A',
        travelHours: 4,
        capacityUnits: 10,
        available: true,
        supportedStorageTypes: ['ambient'],
      },
      {
        routeId: 'R-CA',
        fromFacilityId: 'C',
        toFacilityId: 'A',
        travelHours: 4,
        capacityUnits: 50,
        available: true,
        supportedStorageTypes: ['ambient'],
      },
      // D->A intentionally omitted -> missing route candidate
    ];

    const result = allocateTransfers({
      asOfHour: 24,
      staleThresholdHours: 12,
      facilities,
      medicines,
      observedLots: lots,
      routes,
      requests: [
        // Equal needByHour=40, larger unmetUnits=45 goes first; tie-break by requestId asc on equal unmetUnits
        { requestId: 'REQ-B', facilityId: 'A', medicineId: 'X', needByHour: 40, unmetUnits: 10 },
        { requestId: 'REQ-A', facilityId: 'A', medicineId: 'X', needByHour: 40, unmetUnits: 45 },
        { requestId: 'REQ-C-ZERO', facilityId: 'A', medicineId: 'X', needByHour: 40, unmetUnits: 0 },
        { requestId: 'REQ-D-ZERO', facilityId: 'A', medicineId: 'X', needByHour: 40, unmetUnits: 0 },
        { requestId: 'REQ-UNKNOWN', facilityId: 'NOPE', medicineId: 'X', needByHour: 40, unmetUnits: 5 },
        { requestId: 'REQ-UNKNOWN-MED', facilityId: 'A', medicineId: 'NOPE_MED', needByHour: 40, unmetUnits: 5 },
      ],
    });

    // REQ-A (45 units) gets:
    // 1. B: LOT-CONF-B-TIE via R-BA-1 (5) [confirmed, travel 4, expiry 120, facility B < C]
    // 2. C: LOT-CONF-EARLY-EXP-1 (10), LOT-CONF-EARLY-EXP-2 (10) [expiry 120 < 180]
    // 3. B: LOT-CONF-LATE-EXP via R-BA-1 (5 remaining cap), then R-BA-2 (10)
    // 4. B: LOT-UNCONF via R-BA-2 (0 cap left -> rejected)
    expect(result.proposals.map((p) => `${p.lotId}@${p.routeId}:${p.quantityUnits}`)).toEqual([
      'LOT-CONF-B-TIE@R-BA-1:5',
      'LOT-CONF-EARLY-EXP-1@R-CA:10',
      'LOT-CONF-EARLY-EXP-2@R-CA:10',
      'LOT-CONF-LATE-EXP@R-BA-1:5',
      'LOT-CONF-LATE-EXP@R-BA-2:10',
    ]);

    // REQ-B (10 units) sees R-BA-1 (0 cap), R-BA-2 (0 cap), LOT-UNCONF still has 15 left on R-BA-1/2 rejected, D->A missing route!
    expect(
      result.rejectedOptions.some(
        (rej) => rej.lotId === 'LOT-FLAGGED' && rej.reasons.some((r) => r.code === 'ROUTE_UNAVAILABLE'),
      ),
    ).toBe(true);

    const reqBSummary = result.requestSummaries.find((s) => s.requestId === 'REQ-B')!;
    expect(reqBSummary.remainingUnmetUnits).toBe(10);
    expect(reqBSummary.reasons.map((r) => r.code)).toEqual(['NO_FEASIBLE_DONOR', 'RESIDUAL_GAP']);
  });

  it('respects confirmedLotIds, excludedLotIds, and donor reserve rejection without mutating inputs', () => {
    const lots: ObservedLot[] = [
      {
        lotId: 'LOT-B1',
        facilityId: 'B',
        medicineId: 'X',
        observedTotalUnits: 45,
        committedUnits: 0,
        countTimestampHour: 0,
        expiryHour: 200,
        minimumRetainedUnits: 45,
      },
      {
        lotId: 'LOT-C1',
        facilityId: 'C',
        medicineId: 'X',
        observedTotalUnits: 20,
        committedUnits: 0,
        countTimestampHour: 0,
        expiryHour: 200,
      },
    ];
    const routes: Route[] = [
      {
        routeId: 'R-BA',
        fromFacilityId: 'B',
        toFacilityId: 'A',
        travelHours: 8,
        capacityUnits: 30,
        available: true,
        supportedStorageTypes: ['ambient'],
      },
      {
        routeId: 'R-CA',
        fromFacilityId: 'C',
        toFacilityId: 'A',
        travelHours: 8,
        capacityUnits: 30,
        available: true,
        supportedStorageTypes: ['ambient'],
      },
    ];

    const resultNoThreshold = allocateTransfers({
      asOfHour: 24,
      facilities,
      medicines,
      observedLots: lots,
      routes,
      confirmedLotIds: new Set(['LOT-B1']),
      excludedLotIds: new Set(['LOT-C1']),
      requests: [{ requestId: 'REQ-1', facilityId: 'A', medicineId: 'X', needByHour: 36, unmetUnits: 10 }],
    });
    expect(
      resultNoThreshold.rejectedOptions.find((r) => r.lotId === 'LOT-C1')?.reasons[0]?.evidence
        .staleThresholdHours,
    ).toBeNull();

    const result = allocateTransfers({
      asOfHour: 24,
      staleThresholdHours: 12,
      facilities,
      medicines,
      observedLots: lots,
      routes,
      confirmedLotIds: new Set(['LOT-B1']),
      excludedLotIds: new Set(['LOT-C1']),
      requests: [{ requestId: 'REQ-1', facilityId: 'A', medicineId: 'X', needByHour: 36, unmetUnits: 10 }],
    });

    expect(result.proposals).toEqual([]);
    expect(result.totalRemainingUnmetUnits).toBe(10);
    expect(
      result.rejectedOptions.find((r) => r.lotId === 'LOT-B1')?.reasons.map((r) => r.code),
    ).toEqual(['DONOR_RESERVE']);
    expect(
      result.rejectedOptions.find((r) => r.lotId === 'LOT-C1')?.reasons.map((r) => r.code),
    ).toEqual(['STALE_COUNT']);

    // Verify non-diagnostic fast path matches diagnostic path without lotOverride
    const fastInput = {
      asOfHour: 24,
      staleThresholdHours: 12,
      facilities,
      medicines,
      observedLots: lots,
      routes,
      confirmedLotIds: new Set(['LOT-B1']),
      excludedLotIds: new Set(['LOT-C1']),
      requests: [{ requestId: 'REQ-1', facilityId: 'A', medicineId: 'X', needByHour: 36, unmetUnits: 10 }],
    };
    const fastResult = allocateTransfersWithContext(
      fastInput,
      prepareAllocationContext(fastInput),
      false,
    );
    expect(fastResult.proposals).toEqual(result.proposals);
    expect(fastResult.totalAllocatedUnits).toBe(result.totalAllocatedUnits);
    expect(fastResult.totalRemainingUnmetUnits).toBe(result.totalRemainingUnmetUnits);
  });

  it('uses asOfHour fallback and invalidates static candidate cache when dispatchHour is omitted', () => {
    const lots: ObservedLot[] = [
      {
        lotId: 'LOT-B1',
        facilityId: 'B',
        medicineId: 'X',
        observedTotalUnits: 30,
        committedUnits: 0,
        countTimestampHour: 10,
        expiryHour: 200,
      },
    ];
    const routes: Route[] = [
      {
        routeId: 'R-BA',
        fromFacilityId: 'B',
        toFacilityId: 'A',
        travelHours: 8,
        capacityUnits: 50,
        available: true,
        supportedStorageTypes: ['ambient'],
      },
    ];
    const requests = [
      // dispatchHour intentionally omitted
      { requestId: 'REQ-1', facilityId: 'A', medicineId: 'X', needByHour: 20, unmetUnits: 15 },
    ];
    const sharedCtx = prepareAllocationContext({
      facilities,
      medicines,
      observedLots: lots,
      routes,
      requests,
    });

    // Call 1 at asOfHour=10 -> arrival=18 <= 20 -> succeeds with dispatchHour=10, arrivalHour=18
    const earlyFast = allocateTransfersWithContext(
      {
        asOfHour: 10,
        facilities,
        medicines,
        observedLots: lots,
        routes,
        requests,
      },
      sharedCtx,
      false,
    );
    expect(earlyFast.totalAllocatedUnits).toBe(15);
    expect(earlyFast.proposals[0]?.dispatchHour).toBe(10);
    expect(earlyFast.proposals[0]?.arrivalHour).toBe(18);

    // Call 2 reusing same sharedCtx & same asOfHour=10 -> cache hit, identical result
    const earlyFastCached = allocateTransfersWithContext(
      {
        asOfHour: 10,
        facilities,
        medicines,
        observedLots: lots,
        routes,
        requests,
        lotOverride: { lotIdx: 0, lot: lots[0]! },
        onlyCandidateLotIdx: 0,
      },
      sharedCtx,
      false,
    );
    expect(earlyFastCached.totalAllocatedUnits).toBe(15);
    expect(earlyFastCached.proposals[0]?.dispatchHour).toBe(10);
    expect(earlyFastCached.proposals[0]?.arrivalHour).toBe(18);

    // Call 3 reusing same sharedCtx at later asOfHour=15 -> arrival=23 > 20 -> must NOT reuse stale cache!
    const lateFast = allocateTransfersWithContext(
      {
        asOfHour: 15,
        facilities,
        medicines,
        observedLots: lots,
        routes,
        requests,
      },
      sharedCtx,
      false,
    );
    expect(lateFast.totalAllocatedUnits).toBe(0);
    expect(lateFast.proposals).toEqual([]);
  });
});
