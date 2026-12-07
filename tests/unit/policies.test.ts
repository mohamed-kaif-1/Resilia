import { describe, expect, it } from 'vitest';
import {
  evaluateDashboardScenario,
  runPairedBenchmarkSuite,
  runScenarioSimulation,
} from '../../src/domain/engine';
import {
  evaluatePairedPoliciesSuite,
  summarizePolicyDelta,
  type PolicyMetrics,
} from '../../src/domain/policies';
import { MAX_SCENARIOS } from '../../src/domain/types';
import { GOLDEN_VERIFY_BEFORE_TRANSFER } from '../../src/fixtures/golden';
import { createGoldenScenario, PAIRED_BENCHMARK_SCENARIOS } from '../../src/fixtures/scenarios';

function sumProposalsForDonor(
  proposals: readonly { readonly fromFacilityId: string; readonly quantityUnits: number }[],
  donorId: string,
): number {
  return proposals
    .filter((p) => p.fromFacilityId === donorId)
    .reduce((acc, p) => acc + p.quantityUnits, 0);
}

describe('Golden wrapper scenario & dashboard engine facade', () => {
  it('reconciles baseline, pre-reveal, post-reveal, overrides, and reset across all 3 golden branches', () => {
    for (const goldenCase of GOLDEN_VERIFY_BEFORE_TRANSFER.cases) {
      const def = createGoldenScenario(goldenCase.id);

      // Pre-reveal dashboard state: B=0, C=12, residual_gap=18, firstShortageHour=36, bridge=30
      const preState = evaluateDashboardScenario(
        def.scenario,
        def.category,
        { revealMode: 'pre-reveal' },
        def.options,
      );
      expect(preState.validation.valid).toBe(true);
      expect(preState.baseline.earliestShortageHour).toBe(36);
      expect(preState.baseline.totalUnmetUnits).toBe(30);
      expect(sumProposalsForDonor(preState.activeAllocation.proposals, 'B')).toBe(0);
      expect(sumProposalsForDonor(preState.activeAllocation.proposals, 'C')).toBe(12);
      expect(preState.activeAllocation.totalRemainingUnmetUnits).toBe(18);
      expect(preState.verification.rankedChecks[0]?.lotId).toBe('LOT-B1');
      expect(preState.verification.rankedChecks[0]?.decisionSwingUnits).toBe(30);

      // Post-reveal dashboard state matches exact golden expected numbers
      const postState = evaluateDashboardScenario(
        def.scenario,
        def.category,
        { revealMode: 'post-reveal' },
        def.options,
      );
      expect(sumProposalsForDonor(postState.activeAllocation.proposals, 'B')).toBe(
        goldenCase.expected.B,
      );
      expect(sumProposalsForDonor(postState.activeAllocation.proposals, 'C')).toBe(
        goldenCase.expected.C,
      );
      expect(postState.activeAllocation.totalRemainingUnmetUnits).toBe(
        goldenCase.expected.residual_gap,
      );

      // Paired policy comparison on the same golden wrapper
      const targeted = postState.policyComparison.resultsByPolicy['targeted-verification'];
      expect(targeted.metrics.unmetUnits).toBe(goldenCase.expected.residual_gap);
      expect(targeted.metrics.bridgeGapUnits).toBe(goldenCase.expected.residual_gap);
      expect(targeted.metrics.realizedReserveBreaches).toBe(0);
      expect(targeted.metrics.conservationValid).toBe(true);
    }

    // Verify interactive overrides (confirmationDelayOverride & revealedCountOverride) and clean reset
    const baseDef = createGoldenScenario('confirmed_surplus');
    const overridden = evaluateDashboardScenario(
      baseDef.scenario,
      baseDef.category,
      {
        revealMode: 'post-reveal',
        revealedCountOverride: 50,
        confirmationDelayOverride: 6,
      },
      baseDef.options,
    );
    expect(sumProposalsForDonor(overridden.activeAllocation.proposals, 'B')).toBe(5);
    expect(sumProposalsForDonor(overridden.activeAllocation.proposals, 'C')).toBe(12);
    expect(overridden.activeAllocation.totalRemainingUnmetUnits).toBe(13);

    const lateOverridden = evaluateDashboardScenario(
      baseDef.scenario,
      baseDef.category,
      {
        revealMode: 'post-reveal',
        confirmationDelayOverride: 14,
      },
      baseDef.options,
    );
    expect(sumProposalsForDonor(lateOverridden.activeAllocation.proposals, 'B')).toBe(0);
    expect(sumProposalsForDonor(lateOverridden.activeAllocation.proposals, 'C')).toBe(12);
    expect(lateOverridden.activeAllocation.totalRemainingUnmetUnits).toBe(18);
  });
});

describe('Paired 3-policy benchmark suite across all 10 scenarios', () => {
  it('runs all 10 paired scenarios cleanly with unit conservation and explicit gains/losses', () => {
    const report = runPairedBenchmarkSuite(PAIRED_BENCHMARK_SCENARIOS);
    expect(report.scenarioComparisons).toHaveLength(10);

    expect(report.aggregatesByPolicy['ledger-only'].allConserved).toBe(true);
    expect(report.aggregatesByPolicy['always-confirm'].allConserved).toBe(true);
    expect(report.aggregatesByPolicy['targeted-verification'].allConserved).toBe(true);

    const byId = new Map(report.scenarioComparisons.map((c) => [c.scenarioId, c]));

    // 1. accurate_stock: targeted runs 0 checks, ties ledger-only, beats always-confirm
    const accurate = byId.get('accurate_stock')!;
    expect(accurate.resultsByPolicy['targeted-verification'].metrics.verificationCount).toBe(0);
    expect(accurate.resultsByPolicy['always-confirm'].metrics.verificationCount).toBe(1);
    expect(accurate.resultsByPolicy['targeted-verification'].metrics.unmetUnits).toBe(0);

    // 2. stale_overcount: ledger-only breaches donor reserve (proposed & realized); targeted protects reserve
    const overcount = byId.get('stale_overcount')!;
    expect(overcount.resultsByPolicy['ledger-only'].metrics.proposedReserveBreaches).toBe(1);
    expect(overcount.resultsByPolicy['ledger-only'].metrics.realizedReserveBreaches).toBe(1);
    expect(overcount.resultsByPolicy['targeted-verification'].metrics.realizedReserveBreaches).toBe(0);
    expect(overcount.resultsByPolicy['targeted-verification'].metrics.unmetUnits).toBe(13);

    // 3. stale_undercount: targeted unlocks surplus and reduces unmet from 20 to 0
    const undercount = byId.get('stale_undercount')!;
    expect(undercount.resultsByPolicy['ledger-only'].metrics.unmetUnits).toBe(20);
    expect(undercount.resultsByPolicy['targeted-verification'].metrics.unmetUnits).toBe(0);

    // 4. no_feasible_donor: emits NO_FEASIBLE_DONOR + RESIDUAL_GAP
    const noDonor = byId.get('no_feasible_donor')!;
    expect(noDonor.resultsByPolicy['targeted-verification'].metrics.unmetUnits).toBe(30);
    expect(
      noDonor.resultsByPolicy['targeted-verification'].reasons.some(
        (r) => r.code === 'NO_FEASIBLE_DONOR',
      ),
    ).toBe(true);

    // 5. simultaneous_requests: shared ledger caps B at 30, zero breaches
    const simultaneous = byId.get('simultaneous_requests')!;
    expect(simultaneous.resultsByPolicy['targeted-verification'].metrics.allocatedUnits).toBe(30);
    expect(simultaneous.resultsByPolicy['targeted-verification'].metrics.unmetUnits).toBe(10);
    expect(
      simultaneous.resultsByPolicy['targeted-verification'].metrics.realizedReserveBreaches,
    ).toBe(0);

    // 6. route_outage: rejects B->A (ROUTE_UNAVAILABLE), dispatches C=12, 0 checks on B
    const routeOutage = byId.get('route_outage')!;
    expect(routeOutage.resultsByPolicy['targeted-verification'].metrics.verificationCount).toBe(0);
    expect(routeOutage.resultsByPolicy['targeted-verification'].metrics.allocatedUnits).toBe(12);
    expect(
      routeOutage.resultsByPolicy['targeted-verification'].rejectedOptions.some((o) =>
        o.reasons.some((r) => r.code === 'ROUTE_UNAVAILABLE'),
      ),
    ).toBe(true);

    // 7. supplier_delay: LATE_PROCUREMENT + RESIDUAL_GAP, non-retroactive bridge gap
    const supplierDelay = byId.get('supplier_delay')!;
    expect(supplierDelay.resultsByPolicy['targeted-verification'].metrics.bridgeGapUnits).toBe(25);
    expect(supplierDelay.resultsByPolicy['targeted-verification'].metrics.unmetUnits).toBe(25);
    expect(
      supplierDelay.resultsByPolicy['targeted-verification'].reasons.some(
        (r) => r.code === 'LATE_PROCUREMENT',
      ),
    ).toBe(true);

    // 8. expiry_loss: expiring lot rejected (EXPIRY_AT_ARRIVAL), reserve protects donor demand + buffer
    const expiryLoss = byId.get('expiry_loss')!;
    expect(expiryLoss.resultsByPolicy['targeted-verification'].metrics.realizedReserveBreaches).toBe(
      0,
    );
    expect(
      expiryLoss.resultsByPolicy['targeted-verification'].rejectedOptions.some((o) =>
        o.reasons.some((r) => r.code === 'EXPIRY_AT_ARRIVAL'),
      ),
    ).toBe(true);

    // 9. verification_no_benefit: decisionSwingUnits = 0 -> 0 checks under targeted vs 1 under always-confirm
    const noBenefit = byId.get('verification_no_benefit')!;
    expect(noBenefit.resultsByPolicy['targeted-verification'].metrics.verificationCount).toBe(0);
    expect(noBenefit.resultsByPolicy['always-confirm'].metrics.verificationCount).toBe(1);
    expect(
      noBenefit.resultsByPolicy['targeted-verification'].reasons.some(
        (r) => r.code === 'VERIFICATION_UNNEEDED',
      ),
    ).toBe(true);

    // 10. verification_misses_cutoff: targeted saves C=12 vs always-confirm (0), while trailing ledger-only (30)
    const missesCutoff = byId.get('verification_misses_cutoff')!;
    expect(missesCutoff.resultsByPolicy['targeted-verification'].metrics.unmetUnits).toBe(18);
    expect(missesCutoff.resultsByPolicy['always-confirm'].metrics.unmetUnits).toBe(30);
    expect(missesCutoff.resultsByPolicy['ledger-only'].metrics.unmetUnits).toBe(0);

    expect(report.gainsSummary.length).toBeGreaterThan(0);
    expect(report.lossesSummary.length).toBeGreaterThan(0);

    // Aggregate check: targeted-verification has zero realized reserve breaches overall vs ledger-only > 0
    expect(report.aggregatesByPolicy['targeted-verification'].totalRealizedReserveBreaches).toBe(0);
    expect(report.aggregatesByPolicy['ledger-only'].totalRealizedReserveBreaches).toBeGreaterThan(0);
  });

  it('rejects invalid scenario inputs in runScenarioSimulation', () => {
    const valid = createGoldenScenario('confirmed_surplus');
    const invalid = { ...valid.scenario, horizonHours: 0 };
    expect(() => runScenarioSimulation(invalid, 'golden')).toThrow(/Invalid ScenarioInput/);
  });

  it('rejects scenario suites exceeding MAX_SCENARIOS with BOUND_EXCEEDED', () => {
    const sample = createGoldenScenario('confirmed_surplus');
    const oversizedSuite = Array.from({ length: MAX_SCENARIOS + 1 }, () => sample);
    expect(() => runPairedBenchmarkSuite(oversizedSuite)).toThrow(/BOUND_EXCEEDED/);
    expect(() => evaluatePairedPoliciesSuite(oversizedSuite)).toThrow(/BOUND_EXCEEDED/);
  });
});

function buildMetrics(overrides: Partial<PolicyMetrics>): PolicyMetrics {
  return {
    policy: 'targeted-verification',
    unmetUnits: 0,
    bridgeGapUnits: 0,
    proposedReserveBreaches: 0,
    realizedReserveBreaches: 0,
    expiryWasteUnits: 0,
    verificationCount: 0,
    allocatedUnits: 30,
    conservationValid: true,
    ...overrides,
  };
}

describe('Policy comparison classification (Benefit, Trade-off, Disadvantage, Tie)', () => {
  it('labels mixed improvements and regressions as trade-off while keeping priority ranking separate', () => {
    const staleOvercount = runPairedBenchmarkSuite(PAIRED_BENCHMARK_SCENARIOS).scenarioComparisons.find(
      (item) => item.scenarioId === 'stale_overcount',
    )!;
    const vsLedger = staleOvercount.gainsAndLosses.find(
      (delta) => delta.baselinePolicy === 'ledger-only',
    )!;

    expect(vsLedger.realizedBreachDelta).toBe(-1);
    expect(vsLedger.unmetDelta).toBe(13);
    expect(vsLedger.verificationCountDelta).toBe(1);
    expect(vsLedger.comparisonLabel).toBe('trade-off');
    expect(vsLedger.summary).toBe(
      '1 fewer donor reserve breach, but 13 more unmet units and 1 additional stock check.',
    );
    expect(vsLedger.outcome).toBe('gain');
    expect(vsLedger.priorityRationale).toContain('reserve protection outranks unmet units');

    // Also verifies trade-off when expiry waste differs alongside unmet reduction
    const wasteTradeoff = summarizePolicyDelta(
      buildMetrics({ policy: 'targeted-verification', unmetUnits: 5, expiryWasteUnits: 8 }),
      buildMetrics({ policy: 'ledger-only', unmetUnits: 10, expiryWasteUnits: 2 }),
    );
    expect(wasteTradeoff.comparisonLabel).toBe('trade-off');
    expect(wasteTradeoff.summary).toBe('5 fewer unmet units, but 6 more expired units.');
  });

  it('labels strictly better outcomes as benefit, strictly worse as disadvantage, and identical as tie', () => {
    const staleOvercount = runPairedBenchmarkSuite(PAIRED_BENCHMARK_SCENARIOS).scenarioComparisons.find(
      (item) => item.scenarioId === 'stale_overcount',
    )!;
    const vsAlways = staleOvercount.gainsAndLosses.find(
      (delta) => delta.baselinePolicy === 'always-confirm',
    )!;
    expect(vsAlways.comparisonLabel).toBe('benefit');
    expect(vsAlways.verificationCountDelta).toBeLessThan(0);
    expect(vsAlways.unmetDelta).toBe(0);
    expect(vsAlways.realizedBreachDelta).toBe(0);
    expect(vsAlways.outcome).toBe('gain');

    const accurate = runPairedBenchmarkSuite(PAIRED_BENCHMARK_SCENARIOS).scenarioComparisons.find(
      (item) => item.scenarioId === 'accurate_stock',
    )!;
    const accurateVsLedger = accurate.gainsAndLosses.find(
      (delta) => delta.baselinePolicy === 'ledger-only',
    )!;
    expect(accurateVsLedger.comparisonLabel).toBe('tie');
    expect(accurateVsLedger.outcome).toBe('tie');

    const disadvantage = summarizePolicyDelta(
      buildMetrics({ policy: 'targeted-verification', verificationCount: 1, unmetUnits: 2 }),
      buildMetrics({ policy: 'ledger-only', verificationCount: 0, unmetUnits: 0 }),
    );
    expect(disadvantage.comparisonLabel).toBe('disadvantage');
    expect(disadvantage.outcome).toBe('loss');
    expect(disadvantage.summary).toContain('2 more unmet units and 1 additional stock check');

    const strictBenefit = summarizePolicyDelta(
      buildMetrics({ policy: 'targeted-verification', realizedReserveBreaches: 0, unmetUnits: 0 }),
      buildMetrics({ policy: 'ledger-only', realizedReserveBreaches: 2, unmetUnits: 4 }),
    );
    expect(strictBenefit.comparisonLabel).toBe('benefit');
    expect(strictBenefit.outcome).toBe('gain');
  });
});
