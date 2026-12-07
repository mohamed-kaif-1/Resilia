import { describe, expect, it } from 'vitest';
import type { Facility, Medicine, ObservedLot, Route } from '../../src/domain/types';
import { planWithVerification } from '../../src/domain/verification';
import { GOLDEN_VERIFY_BEFORE_TRANSFER } from '../../src/fixtures/golden';

const goldenFacilities: Facility[] = [
  { facilityId: 'A', name: 'Clinic A', supportedStorageTypes: ['ambient'] },
  { facilityId: 'B', name: 'Hub B', supportedStorageTypes: ['ambient'] },
  { facilityId: 'C', name: 'Depot C', supportedStorageTypes: ['ambient'] },
];

const goldenMedicines: Medicine[] = [
  {
    medicineId: 'X',
    name: 'Amoxicillin',
    storageType: 'ambient',
    minShelfLifeAfterArrivalHours: 12,
  },
];

const goldenRoutes: Route[] = [
  {
    routeId: 'R-BA',
    fromFacilityId: 'B',
    toFacilityId: 'A',
    travelHours: GOLDEN_VERIFY_BEFORE_TRANSFER.common.travel_hours,
    capacityUnits: 60,
    available: true,
    supportedStorageTypes: ['ambient'],
  },
  {
    routeId: 'R-CA',
    fromFacilityId: 'C',
    toFacilityId: 'A',
    travelHours: GOLDEN_VERIFY_BEFORE_TRANSFER.common.travel_hours,
    capacityUnits: 30,
    available: true,
    supportedStorageTypes: ['ambient'],
  },
];

const goldenLots: ObservedLot[] = [
  {
    lotId: 'LOT-B1',
    facilityId: 'B',
    medicineId: 'X',
    observedTotalUnits: GOLDEN_VERIFY_BEFORE_TRANSFER.common.ledger_eligible_units,
    committedUnits: 0,
    countTimestampHour: 0,
    expiryHour: 240,
    plausibleLowUnits: 45,
    plausibleHighUnits: 95,
    verificationRequired: true,
    minimumRetainedUnits: GOLDEN_VERIFY_BEFORE_TRANSFER.common.minimum_retained_units,
  },
  {
    lotId: 'LOT-C1',
    facilityId: 'C',
    medicineId: 'X',
    observedTotalUnits: GOLDEN_VERIFY_BEFORE_TRANSFER.common.alternate_available_units,
    committedUnits: 0,
    countTimestampHour: 0,
    expiryHour: 240,
    minimumRetainedUnits: 0,
  },
];

function sumFromFacility(
  proposals: readonly { readonly fromFacilityId: string; readonly quantityUnits: number }[],
  facilityId: string,
): number {
  return proposals
    .filter((p) => p.fromFacilityId === facilityId)
    .reduce((acc, p) => acc + p.quantityUnits, 0);
}

describe('Verify Before Transfer planning & ranking', () => {
  it('reproduces all 3 golden fixture branches and pre-reveal fallback reservation', () => {
    const common = GOLDEN_VERIFY_BEFORE_TRANSFER.common;

    // Pre-reveal: B held pending check (0), C independently reserved (12), residual gap = 18
    const preReveal = planWithVerification({
      asOfHour: 0,
      dispatchCutoffHour: common.dispatch_cutoff_hour,
      staleThresholdHours: 12,
      defaultConfirmationHour: 4,
      facilities: goldenFacilities,
      medicines: goldenMedicines,
      observedLots: goldenLots,
      routes: goldenRoutes,
      requests: [
        {
          requestId: 'REQ-A',
          facilityId: common.recipient,
          medicineId: common.medicine,
          needByHour: common.first_shortage_hour,
          unmetUnits: common.required_bridge_units,
        },
      ],
    });

    expect(preReveal.staleLotIds).toEqual(['LOT-B1']);
    expect(preReveal.rankedChecks).toHaveLength(1);
    expect(preReveal.rankedChecks[0]?.lotId).toBe('LOT-B1');
    expect(preReveal.rankedChecks[0]?.decisionSwingUnits).toBe(30);
    expect(sumFromFacility(preReveal.preRevealAllocation.proposals, 'B')).toBe(0);
    expect(sumFromFacility(preReveal.preRevealAllocation.proposals, 'C')).toBe(12);
    expect(preReveal.preRevealAllocation.proposals[0]?.dispatchHour).toBe(0);
    expect(preReveal.preRevealAllocation.proposals[0]?.arrivalHour).toBe(8);
    expect(preReveal.preRevealAllocation.totalRemainingUnmetUnits).toBe(18);
    expect(preReveal.reasons.some((r) => r.code === 'STALE_COUNT')).toBe(true);
    expect(preReveal.reasons.some((r) => r.code === 'CONFIRMED_FALLBACK')).toBe(true);

    // All 3 golden branches
    for (const goldenCase of GOLDEN_VERIFY_BEFORE_TRANSFER.cases) {
      const result = planWithVerification({
        asOfHour: 0,
        dispatchCutoffHour: common.dispatch_cutoff_hour,
        staleThresholdHours: 12,
        defaultConfirmationHour: 4,
        facilities: goldenFacilities,
        medicines: goldenMedicines,
        observedLots: goldenLots,
        routes: goldenRoutes,
        requests: [
          {
            requestId: 'REQ-A',
            facilityId: common.recipient,
            medicineId: common.medicine,
            needByHour: common.first_shortage_hour,
            unmetUnits: common.required_bridge_units,
          },
        ],
        revealedCounts: [
          {
            lotId: 'LOT-B1',
            revealedTotalUnits: goldenCase.physical_eligible_units,
            revealedAtHour: goldenCase.count_revealed_hour,
          },
        ],
      });

      const bUnits = sumFromFacility(result.finalAllocation.proposals, 'B');
      const cUnits = sumFromFacility(result.finalAllocation.proposals, 'C');
      const residualGap = result.finalAllocation.totalRemainingUnmetUnits;

      expect(bUnits).toBe(goldenCase.expected.B);
      expect(cUnits).toBe(goldenCase.expected.C);
      expect(residualGap).toBe(goldenCase.expected.residual_gap);

      if (goldenCase.id === 'confirmation_too_late') {
        expect(result.reasons.some((r) => r.code === 'CHECK_TOO_LATE')).toBe(true);
      } else {
        expect(result.reasons.some((r) => r.code === 'VERIFICATION_CHANGED_PLAN')).toBe(true);
        const bProposal = result.finalAllocation.proposals.find((p) => p.fromFacilityId === 'B')!;
        expect(bProposal.dispatchHour).toBe(goldenCase.count_revealed_hour);
        expect(bProposal.arrivalHour).toBe(goldenCase.count_revealed_hour + common.travel_hours);
      }
    }
  });

  it('rejects verification checks when current decision hour asOfHour has already passed dispatchCutoffHour', () => {
    const result = planWithVerification({
      asOfHour: 24,
      dispatchCutoffHour: 12,
      staleThresholdHours: 12,
      defaultConfirmationHour: 4,
      facilities: goldenFacilities,
      medicines: goldenMedicines,
      observedLots: goldenLots,
      routes: goldenRoutes,
      requests: [
        {
          requestId: 'REQ-A',
          facilityId: 'A',
          medicineId: 'X',
          needByHour: 36,
          unmetUnits: 30,
        },
      ],
      revealedCounts: [{ lotId: 'LOT-B1', revealedTotalUnits: 80, revealedAtHour: 4 }],
    });

    expect(result.rankedChecks).toEqual([]);
    expect(result.excludedChecks.some((e) => e.reason.code === 'CHECK_TOO_LATE')).toBe(true);
    expect(result.reasons.some((r) => r.code === 'CHECK_TOO_LATE')).toBe(true);
    expect(result.revealedCountOutcomes[0]?.timely).toBe(false);
    expect(sumFromFacility(result.finalAllocation.proposals, 'B')).toBe(0);
  });

  it('unlocks extra surplus on stale undercount and skips irrelevant lots in revealedCounts', () => {
    const lots: ObservedLot[] = [
      {
        lotId: 'LOT-B1',
        facilityId: 'B',
        medicineId: 'X',
        observedTotalUnits: 55, // default plausible [27, 69]
        committedUnits: 0,
        countTimestampHour: 0, // stale vs asOfHour 12 with staleThresholdHours 12
        expiryHour: 200,
        minimumRetainedUnits: 45,
      },
    ];

    const result = planWithVerification({
      asOfHour: 12,
      dispatchCutoffHour: 12,
      staleThresholdHours: 12,
      defaultConfirmationHour: 12,
      facilities: goldenFacilities,
      medicines: goldenMedicines,
      observedLots: lots,
      routes: goldenRoutes,
      requests: [
        {
          requestId: 'REQ-A',
          facilityId: 'A',
          medicineId: 'X',
          needByHour: 36,
          unmetUnits: 40,
        },
      ],
      revealedCounts: [
        { lotId: 'LOT-B1', revealedTotalUnits: 95, revealedAtHour: 12 }, // exactly on cutoff boundary!
        { lotId: 'LOT-NONEXISTENT', revealedTotalUnits: 10, revealedAtHour: 4 },
      ],
    });

    expect(result.rankedChecks[0]?.plausibleLowUnits).toBe(27);
    expect(result.rankedChecks[0]?.plausibleHighUnits).toBe(69);
    expect(result.rankedChecks[0]?.decisionSwingUnits).toBe(24); // 69 - 45 = 24 vs 0
    expect(result.finalAllocation.totalAllocatedUnits).toBe(40);
    expect(result.finalAllocation.totalRemainingUnmetUnits).toBe(0);
  });

  it('excludes checks with decisionSwingUnits === 0 unless alwaysConfirm is active, and rejects late arrival checks', () => {
    const lots: ObservedLot[] = [
      {
        lotId: 'LOT-ZERO-SWING',
        facilityId: 'B',
        medicineId: 'X',
        observedTotalUnits: 200,
        committedUnits: 0,
        countTimestampHour: 0,
        expiryHour: 200,
        plausibleLowUnits: 100,
        plausibleHighUnits: 250,
        minimumRetainedUnits: 45,
      },
      {
        lotId: 'LOT-LATE-ARRIVAL',
        facilityId: 'C',
        medicineId: 'X',
        observedTotalUnits: 60,
        committedUnits: 0,
        countTimestampHour: 0,
        expiryHour: 200,
        verificationRequired: true,
      },
    ];

    const routes: Route[] = [
      {
        routeId: 'R-BA',
        fromFacilityId: 'B',
        toFacilityId: 'A',
        travelHours: 4,
        capacityUnits: 60,
        available: true,
        supportedStorageTypes: ['ambient'],
      },
      {
        routeId: 'R-CA',
        fromFacilityId: 'C',
        toFacilityId: 'A',
        travelHours: 10, // check at h=10 -> arrival 20 > needByHour 18
        capacityUnits: 60,
        available: true,
        supportedStorageTypes: ['ambient'],
      },
    ];

    const targeted = planWithVerification({
      asOfHour: 10,
      dispatchCutoffHour: 12,
      staleThresholdHours: 5,
      facilities: goldenFacilities,
      medicines: goldenMedicines,
      observedLots: lots,
      routes,
      expectedConfirmationHours: new Map([
        ['LOT-ZERO-SWING', 10],
        ['LOT-LATE-ARRIVAL', 10],
      ]),
      requests: [
        // Request for A (needByHour 18 -> 10+10=20 > 18 fails for C, 10+4=14 <= 18 works for B with zero swing on 20 units)
        { requestId: 'REQ-A', facilityId: 'A', medicineId: 'X', needByHour: 18, unmetUnits: 20 },
      ],
    });

    expect(targeted.rankedChecks).toEqual([]);
    expect(targeted.excludedChecks.map((e) => e.reason.code)).toEqual([
      'VERIFICATION_UNNEEDED',
      'CHECK_TOO_LATE',
    ]);

    // With alwaysConfirm: true, non-stale or zero-swing timely lots are included
    const always = planWithVerification({
      asOfHour: 10,
      dispatchCutoffHour: 12,
      staleThresholdHours: 5,
      alwaysConfirm: true,
      facilities: goldenFacilities,
      medicines: goldenMedicines,
      observedLots: [
        {
          lotId: 'LOT-CONFIRMED-BUT-ALWAYS',
          facilityId: 'B',
          medicineId: 'X',
          observedTotalUnits: 200,
          committedUnits: 0,
          countTimestampHour: 10,
          expiryHour: 200,
          plausibleLowUnits: 100,
          plausibleHighUnits: 250,
          minimumRetainedUnits: 45,
        },
      ],
      routes,
      requests: [
        { requestId: 'REQ-A', facilityId: 'A', medicineId: 'X', needByHour: 18, unmetUnits: 20 },
      ],
    });
    expect(always.staleLotIds).toEqual([]);
    expect(always.rankedChecks).toHaveLength(1);
    expect(always.rankedChecks[0]?.decisionSwingUnits).toBe(0);
  });

  it('ranks timely checks deterministically by swing desc, confirmation hour asc, donor asc, lotId asc', () => {
    const facilities: Facility[] = [
      { facilityId: 'A', name: 'A', supportedStorageTypes: ['ambient'] },
      { facilityId: 'B', name: 'B', supportedStorageTypes: ['ambient'] },
      { facilityId: 'C', name: 'C', supportedStorageTypes: ['ambient'] },
    ];
    const routes: Route[] = [
      {
        routeId: 'R-BA',
        fromFacilityId: 'B',
        toFacilityId: 'A',
        travelHours: 4,
        capacityUnits: 100,
        available: true,
        supportedStorageTypes: ['ambient'],
      },
      {
        routeId: 'R-CA',
        fromFacilityId: 'C',
        toFacilityId: 'A',
        travelHours: 4,
        capacityUnits: 100,
        available: true,
        supportedStorageTypes: ['ambient'],
      },
      {
        routeId: 'R-CA-2',
        fromFacilityId: 'C',
        toFacilityId: 'A',
        travelHours: 6,
        capacityUnits: 100,
        available: true,
        supportedStorageTypes: ['ambient'],
      },
    ];
    const lots: ObservedLot[] = [
      {
        lotId: 'LOT-C2',
        facilityId: 'C',
        medicineId: 'X',
        observedTotalUnits: 30,
        committedUnits: 0,
        countTimestampHour: 0,
        expiryHour: 200,
        plausibleLowUnits: 0,
        plausibleHighUnits: 30,
        verificationRequired: true,
      },
      {
        lotId: 'LOT-C1',
        facilityId: 'C',
        medicineId: 'X',
        observedTotalUnits: 30,
        committedUnits: 0,
        countTimestampHour: 0,
        expiryHour: 200,
        plausibleLowUnits: 0,
        plausibleHighUnits: 30,
        verificationRequired: true,
      },
      {
        lotId: 'LOT-B1',
        facilityId: 'B',
        medicineId: 'X',
        observedTotalUnits: 30,
        committedUnits: 0,
        countTimestampHour: 0,
        expiryHour: 200,
        plausibleLowUnits: 0,
        plausibleHighUnits: 30,
        verificationRequired: true,
      },
      {
        lotId: 'LOT-B-SLOW',
        facilityId: 'B',
        medicineId: 'X',
        observedTotalUnits: 30,
        committedUnits: 0,
        countTimestampHour: 0,
        expiryHour: 200,
        plausibleLowUnits: 0,
        plausibleHighUnits: 30,
        verificationRequired: true,
      },
      {
        lotId: 'LOT-B-BIG',
        facilityId: 'B',
        medicineId: 'X',
        observedTotalUnits: 50,
        committedUnits: 0,
        countTimestampHour: 0,
        expiryHour: 200,
        plausibleLowUnits: 0,
        plausibleHighUnits: 50,
        verificationRequired: true,
      },
      {
        lotId: 'LOT-CONFIRMED-BY-SET',
        facilityId: 'C',
        medicineId: 'X',
        observedTotalUnits: 10,
        committedUnits: 0,
        countTimestampHour: 0,
        expiryHour: 200,
        verificationRequired: true,
      },
    ];

    const result = planWithVerification({
      asOfHour: 0,
      dispatchCutoffHour: 12,
      defaultConfirmationHour: 4,
      confirmedLotIds: new Set(['LOT-CONFIRMED-BY-SET']),
      expectedConfirmationHours: new Map([
        ['LOT-B-SLOW', 8],
        ['LOT-B1', 4],
        ['LOT-C1', 4],
        ['LOT-C2', 4],
        ['LOT-B-BIG', 4],
      ]),
      facilities,
      medicines: goldenMedicines,
      observedLots: lots,
      routes,
      requests: [
        // Matching request + a zero-need/recipient-own request + earlier-deadline request + unknown-med request
        { requestId: 'REQ-ZERO', facilityId: 'A', medicineId: 'X', needByHour: 30, unmetUnits: 0 },
        { requestId: 'REQ-UNKNOWN-MED', facilityId: 'A', medicineId: 'UNREQUESTED', needByHour: 30, unmetUnits: 5 },
        { requestId: 'REQ-A', facilityId: 'A', medicineId: 'X', needByHour: 40, unmetUnits: 60 },
        { requestId: 'REQ-A2', facilityId: 'A', medicineId: 'X', needByHour: 20, unmetUnits: 5 },
      ],
    });

    expect(result.rankedChecks.map((c) => c.lotId)).toEqual([
      'LOT-B-BIG', // swing 50
      'LOT-B1', // swing 30, hour 4, B
      'LOT-C1', // swing 30, hour 4, C, LOT-C1
      'LOT-C2', // swing 30, hour 4, C, LOT-C2
      'LOT-B-SLOW', // swing 30, hour 8
    ]);

    const alwaysMultiRoute = planWithVerification({
      asOfHour: 0,
      dispatchCutoffHour: 12,
      defaultConfirmationHour: 4,
      alwaysConfirm: true,
      facilities,
      medicines: goldenMedicines,
      observedLots: [{ ...lots[0]!, observedTotalUnits: 120, plausibleLowUnits: 120, plausibleHighUnits: 120 }],
      routes,
      requests: [{ requestId: 'REQ-A', facilityId: 'A', medicineId: 'X', needByHour: 40, unmetUnits: 150 }],
    });
    expect(alwaysMultiRoute.rankedChecks[0]?.lowAllocatedUnits).toBe(120);
  });

  it('rejects checks exceeding dispatchCutoffHour even when no routes exist', () => {
    const result = planWithVerification({
      asOfHour: 0,
      dispatchCutoffHour: 5,
      defaultConfirmationHour: 10,
      facilities: goldenFacilities,
      medicines: goldenMedicines,
      observedLots: [
        {
          lotId: 'LOT-B1',
          facilityId: 'B',
          medicineId: 'X',
          observedTotalUnits: 50,
          committedUnits: 0,
          countTimestampHour: 0,
          expiryHour: 200,
          verificationRequired: true,
        },
      ],
      routes: [],
      requests: [
        { requestId: 'REQ-A', facilityId: 'A', medicineId: 'X', needByHour: 30, unmetUnits: 20 },
      ],
    });

    expect(result.rankedChecks).toEqual([]);
    expect(result.excludedChecks).toHaveLength(1);
    expect(result.excludedChecks[0]?.reason.code).toBe('CHECK_TOO_LATE');
    expect(result.excludedChecks[0]?.reason.evidence.arrivalHourAfterCheck).toBeNull();
  });

  it('resolves omitted dispatchHour to asOfHour when confirmation <= asOfHour (no NaN arrivalHour bypass)', () => {
    // Expiry-at-arrival case: asOfHour=10, confirmationHour=8 <= 10, travel=4 -> arrival=14.
    // With expiryHour=14 <= arrivalHour 14 -> EXPIRY_AT_ARRIVAL.
    const shortDatedRes = planWithVerification({
      asOfHour: 10,
      dispatchCutoffHour: 12,
      staleThresholdHours: 5,
      defaultConfirmationHour: 8,
      facilities: goldenFacilities,
      medicines: goldenMedicines,
      observedLots: [
        {
          lotId: 'LOT-SHORT-DATED',
          facilityId: 'B',
          medicineId: 'X',
          observedTotalUnits: 50,
          committedUnits: 0,
          countTimestampHour: 0,
          expiryHour: 14,
          plausibleLowUnits: 10,
          plausibleHighUnits: 50,
          verificationRequired: true,
        },
      ],
      routes: [
        {
          routeId: 'R-BA',
          fromFacilityId: 'B',
          toFacilityId: 'A',
          travelHours: 4,
          capacityUnits: 50,
          available: true,
          supportedStorageTypes: ['ambient'],
        },
      ],
      requests: [
        // dispatchHour intentionally omitted (undefined)
        { requestId: 'REQ-A', facilityId: 'A', medicineId: 'X', needByHour: 20, unmetUnits: 30 },
      ],
    });

    expect(shortDatedRes.rankedChecks).toEqual([]);
    expect(shortDatedRes.excludedChecks).toHaveLength(1);
    expect(shortDatedRes.excludedChecks[0]?.decisionSwingUnits).toBe(0);
    expect(shortDatedRes.excludedChecks[0]?.reason.code).toBe('VERIFICATION_UNNEEDED');
    for (const p of shortDatedRes.finalAllocation.proposals) {
      expect(Number.isNaN(p.arrivalHour)).toBe(false);
    }

    // Also verify confirmed reveal of LOT-SHORT-DATED rejects with EXPIRY_AT_ARRIVAL and numeric arrivalHour 14
    const confirmedShortDated = planWithVerification({
      asOfHour: 10,
      dispatchCutoffHour: 12,
      staleThresholdHours: 5,
      defaultConfirmationHour: 8,
      confirmedLotIds: new Set(['LOT-SHORT-DATED']),
      facilities: goldenFacilities,
      medicines: goldenMedicines,
      observedLots: [
        {
          lotId: 'LOT-SHORT-DATED',
          facilityId: 'B',
          medicineId: 'X',
          observedTotalUnits: 50,
          committedUnits: 0,
          countTimestampHour: 10,
          expiryHour: 14,
        },
      ],
      routes: [
        {
          routeId: 'R-BA',
          fromFacilityId: 'B',
          toFacilityId: 'A',
          travelHours: 4,
          capacityUnits: 50,
          available: true,
          supportedStorageTypes: ['ambient'],
        },
      ],
      requests: [
        { requestId: 'REQ-A', facilityId: 'A', medicineId: 'X', needByHour: 20, unmetUnits: 30 },
      ],
    });
    expect(confirmedShortDated.finalAllocation.proposals).toEqual([]);
    const expiryRejection = confirmedShortDated.finalAllocation.rejectedOptions.find(
      (r) => r.lotId === 'LOT-SHORT-DATED',
    );
    expect(expiryRejection?.reasons.some((r) => r.code === 'EXPIRY_AT_ARRIVAL')).toBe(true);
    expect(
      expiryRejection?.reasons.find((r) => r.code === 'EXPIRY_AT_ARRIVAL')?.evidence.arrivalHour,
    ).toBe(14);

    // Need-by deadline case: REQ-D keeps check timely (10+2=12 <= 20), while REQ-A misses deadline (10+6=16 > 15).
    const facilitiesWithD: Facility[] = [
      ...goldenFacilities,
      { facilityId: 'D', name: 'Clinic D', supportedStorageTypes: ['ambient'] },
    ];
    const mixedDeadlineRes = planWithVerification({
      asOfHour: 10,
      dispatchCutoffHour: 12,
      staleThresholdHours: 5,
      defaultConfirmationHour: 8,
      facilities: facilitiesWithD,
      medicines: goldenMedicines,
      observedLots: [
        {
          lotId: 'LOT-B1',
          facilityId: 'B',
          medicineId: 'X',
          observedTotalUnits: 40,
          committedUnits: 0,
          countTimestampHour: 0,
          expiryHour: 200,
          plausibleLowUnits: 0,
          plausibleHighUnits: 40,
          verificationRequired: true,
        },
      ],
      routes: [
        {
          routeId: 'R-BA',
          fromFacilityId: 'B',
          toFacilityId: 'A',
          travelHours: 6,
          capacityUnits: 50,
          available: true,
          supportedStorageTypes: ['ambient'],
        },
        {
          routeId: 'R-BD',
          fromFacilityId: 'B',
          toFacilityId: 'D',
          travelHours: 2,
          capacityUnits: 50,
          available: true,
          supportedStorageTypes: ['ambient'],
        },
      ],
      requests: [
        // Both omit dispatchHour -> resolved to asOfHour=10
        { requestId: 'REQ-A', facilityId: 'A', medicineId: 'X', needByHour: 15, unmetUnits: 30 },
        { requestId: 'REQ-D', facilityId: 'D', medicineId: 'X', needByHour: 20, unmetUnits: 5 },
      ],
      revealedCounts: [{ lotId: 'LOT-B1', revealedTotalUnits: 40, revealedAtHour: 8 }],
    });

    // Only REQ-D (5 units) can be met on time; REQ-A (10+6=16 > 15) must NOT inflate swing!
    expect(mixedDeadlineRes.rankedChecks).toHaveLength(1);
    expect(mixedDeadlineRes.rankedChecks[0]?.highAllocatedUnits).toBe(5);
    expect(mixedDeadlineRes.rankedChecks[0]?.decisionSwingUnits).toBe(5);
    expect(mixedDeadlineRes.finalAllocation.proposals).toHaveLength(1);
    expect(mixedDeadlineRes.finalAllocation.proposals[0]?.requestId).toBe('REQ-D');
    expect(mixedDeadlineRes.finalAllocation.proposals[0]?.dispatchHour).toBe(10);
    expect(mixedDeadlineRes.finalAllocation.proposals[0]?.arrivalHour).toBe(12);
    const lateRej = mixedDeadlineRes.finalAllocation.rejectedOptions.find(
      (r) => r.requestId === 'REQ-A' && r.lotId === 'LOT-B1',
    );
    expect(lateRej?.reasons.some((r) => r.code === 'ARRIVAL_AFTER_DEADLINE')).toBe(true);
    expect(lateRej?.reasons.find((r) => r.code === 'ARRIVAL_AFTER_DEADLINE')?.evidence.arrivalHour).toBe(
      16,
    );
  });
});
