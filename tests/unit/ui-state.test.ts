import { describe, expect, it } from 'vitest';
import { evaluateDashboardScenario } from '../../src/domain/engine';
import { GOLDEN_VERIFY_BEFORE_TRANSFER } from '../../src/fixtures/golden';
import { createGoldenScenario, PAIRED_BENCHMARK_SCENARIOS } from '../../src/fixtures/scenarios';
import { resolveRouteFromStrings, routeHref } from '../../src/state/router';
import {
  derivePrimaryShortageCase,
  findDefaultPairKey,
  formatReasonPlainLabel,
} from '../../src/utils/presentation';

describe('UI routing and presentation state helpers', () => {
  it('resolves all 7 hash routes, aliases, direct pathnames, and fallbacks', () => {
    expect(routeHref('overview')).toBe('#/overview');
    expect(routeHref('comparison')).toBe('#/comparison');

    expect(resolveRouteFromStrings('', '/')).toBe('overview');
    expect(resolveRouteFromStrings('#/forecasts', '/')).toBe('forecasts');
    expect(resolveRouteFromStrings('#/inventory', '/')).toBe('inventory');
    expect(resolveRouteFromStrings('#/verification', '/')).toBe('verification');
    expect(resolveRouteFromStrings('#/transfers', '/')).toBe('transfers');
    expect(resolveRouteFromStrings('#/procurement', '/')).toBe('procurement');
    expect(resolveRouteFromStrings('#/policy-comparison', '/')).toBe('comparison');
    expect(resolveRouteFromStrings('', '/transfers')).toBe('transfers');
    expect(resolveRouteFromStrings('#/unknown-route', '/')).toBe('overview');
  });

  it('preserves exact Verify Before Transfer golden outcomes across pre-reveal and post-reveal', () => {
    for (const goldenCase of GOLDEN_VERIFY_BEFORE_TRANSFER.cases) {
      const def = createGoldenScenario(goldenCase.id);
      const preState = evaluateDashboardScenario(
        def.scenario,
        def.category,
        { revealMode: 'pre-reveal' },
        def.options ?? {},
      );
      const prePrimary = derivePrimaryShortageCase(preState, '');
      expect(prePrimary.requiredUnits).toBe(30);
      expect(prePrimary.confirmedUnits).toBe(12);
      expect(prePrimary.remainingUnmetUnits).toBe(18);

      const postState = evaluateDashboardScenario(
        def.scenario,
        def.category,
        { revealMode: 'post-reveal' },
        def.options ?? {},
      );
      const postPrimary = derivePrimaryShortageCase(postState, '');
      const suppliedB = postState.activeAllocation.proposals
        .filter((p) => p.fromFacilityId === 'B')
        .reduce((sum, p) => sum + p.quantityUnits, 0);
      const suppliedC = postState.activeAllocation.proposals
        .filter((p) => p.fromFacilityId === 'C')
        .reduce((sum, p) => sum + p.quantityUnits, 0);

      expect(suppliedB).toBe(goldenCase.expected.B);
      expect(suppliedC).toBe(goldenCase.expected.C);
      expect(postPrimary.remainingUnmetUnits).toBe(goldenCase.expected.residual_gap);
    }
  });

  it('handles covered, zero-shortage, and multi-request scenarios without hardcoded facility names', () => {
    const accurate = PAIRED_BENCHMARK_SCENARIOS.find(
      (item) => item.scenario.scenarioId === 'accurate_stock',
    )!;
    const accurateState = evaluateDashboardScenario(
      accurate.scenario,
      accurate.category,
      { revealMode: 'pre-reveal' },
      accurate.options ?? {},
    );
    const accurateSummary = derivePrimaryShortageCase(accurateState, '');
    expect(accurateSummary.firstShortageHour).toBe(36);
    expect(accurateSummary.confirmedUnits).toBe(30);
    expect(accurateSummary.remainingUnmetUnits).toBe(0);

    // Genuine zero-shortage scenario (sufficient initial stock at A)
    const noShortageScenario = {
      ...accurate.scenario,
      scenarioId: 'zero_shortage_test',
      observedLots: accurate.scenario.observedLots.map((lot) =>
        lot.facilityId === 'A' ? { ...lot, observedTotalUnits: 300 } : lot,
      ),
    };
    const noShortageState = evaluateDashboardScenario(
      noShortageScenario,
      'accurate_stock',
      { revealMode: 'pre-reveal' },
      accurate.options ?? {},
    );
    const noShortageSummary = derivePrimaryShortageCase(noShortageState, '');
    expect(noShortageSummary.firstShortageHour).toBeNull();
    expect(noShortageSummary.totalShortagePairs).toBe(0);
    expect(noShortageSummary.remainingUnmetUnits).toBe(0);

    const simultaneous = PAIRED_BENCHMARK_SCENARIOS.find(
      (item) => item.scenario.scenarioId === 'simultaneous_requests',
    )!;
    const simState = evaluateDashboardScenario(
      simultaneous.scenario,
      simultaneous.category,
      { revealMode: 'pre-reveal' },
      simultaneous.options ?? {},
    );
    const defaultKey = findDefaultPairKey(simState.baseline.byFacilityMedicine);
    expect(defaultKey).toBe('D::X');
    const simSummary = derivePrimaryShortageCase(simState, defaultKey);
    expect(simSummary.totalShortagePairs).toBe(2);
    expect(simSummary.firstShortageHour).toBe(24);
  });

  it('maps technical reason codes to plain-language labels', () => {
    expect(formatReasonPlainLabel('RESIDUAL_GAP')).toBe('Remaining unmet need');
    expect(formatReasonPlainLabel('STALE_COUNT')).toBe('Stock count needs updating');
  });
});
