import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { ErrorBoundary } from '../../src/App';
import { evaluateDashboardScenario } from '../../src/domain/engine';
import { GOLDEN_VERIFY_BEFORE_TRANSFER } from '../../src/fixtures/golden';
import { createGoldenScenario, PAIRED_BENCHMARK_SCENARIOS } from '../../src/fixtures/scenarios';
import {
  getRouteDefinition,
  resolveRouteFromStrings,
  routeHref,
} from '../../src/state/router';
import {
  validateCountInput,
  validateHourInput,
} from '../../src/state/simulationStore';
import {
  derivePrimaryShortageCase,
  findDefaultPairKey,
  formatReasonPlainLabel,
  isObservedLotStale,
  summarizeFacilityOverview,
  summarizeMedicineByFacility,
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

  it('separates recorded, committed, confirmed transferable, and verification-pending stock cleanly', () => {
    const def = createGoldenScenario('confirmed_surplus');
    const preState = evaluateDashboardScenario(
      def.scenario,
      def.category,
      { revealMode: 'pre-reveal' },
      def.options ?? {},
    );
    const inv = summarizeMedicineByFacility(preState, 'X');
    const rowB = inv.facilityRows.find((r) => r.facility.facilityId === 'B')!;
    const rowC = inv.facilityRows.find((r) => r.facility.facilityId === 'C')!;
    expect(rowB.recordedUnits).toBe(90);
    expect(rowB.confirmedTransferableUnits).toBe(0);
    expect(rowB.needsVerificationUnits).toBe(90);
    expect(rowB.firstOutdatedLotId).toBe('LOT-B1');
    expect(rowC.confirmedTransferableUnits).toBe(12);
    expect(rowC.needsVerificationUnits).toBe(0);

    const overviewLines = summarizeFacilityOverview(preState);
    expect(overviewLines.find((l) => l.facilityId === 'B')?.summaryLine).toContain(
      'stock count needs updating',
    );
    expect(overviewLines.find((l) => l.facilityId === 'C')?.summaryLine).toBe(
      '12 confirmed stock',
    );

    // Committed-only donor & zero-stock facility on no_feasible_donor
    const noDonor = PAIRED_BENCHMARK_SCENARIOS.find(
      (item) => item.scenario.scenarioId === 'no_feasible_donor',
    )!;
    const noDonorState = evaluateDashboardScenario(
      noDonor.scenario,
      noDonor.category,
      { revealMode: 'pre-reveal' },
      noDonor.options ?? {},
    );
    const noDonorInv = summarizeMedicineByFacility(noDonorState, 'X');
    const depotC = noDonorInv.facilityRows.find((r) => r.facility.facilityId === 'C')!;
    expect(depotC.recordedUnits).toBe(15);
    expect(depotC.committedUnits).toBe(15);
    expect(depotC.confirmedTransferableUnits).toBe(0);

    expect(isObservedLotStale('LOT-X', 5, new Set(), 12, false)).toBe(false);
    expect(isObservedLotStale('LOT-X', 12, new Set(), 12, false)).toBe(true);
    expect(isObservedLotStale('LOT-X', 0, new Set(['LOT-X']), 12, false)).toBe(true);
  });

  it('maps technical reason codes to plain-language labels', () => {
    expect(formatReasonPlainLabel('RESIDUAL_GAP')).toBe('Remaining unmet need');
    expect(formatReasonPlainLabel('STALE_COUNT')).toBe('Stock count needs updating');
  });

  it('validates count and hour inputs strictly as non-negative ASCII integer strings', () => {
    for (const bad of ['1e2', '+80', '0x50', '-0', '', '-1', '1.5']) {
      const countRes = validateCountInput(bad);
      expect(countRes.value, `Expected count "${bad}" to be rejected`).toBeNull();
      expect(countRes.error).not.toBeNull();

      const hourRes = validateHourInput(bad, 72);
      expect(hourRes.value, `Expected hour "${bad}" to be rejected`).toBeNull();
      expect(hourRes.error).not.toBeNull();
    }

    expect(validateCountInput('0')).toEqual({ value: 0, error: null });
    expect(validateCountInput('80')).toEqual({ value: 80, error: null });
    expect(validateHourInput('0', 72)).toEqual({ value: 0, error: null });
    expect(validateHourInput('72', 72)).toEqual({ value: 72, error: null });
    expect(validateHourInput('73', 72).value).toBeNull();
  });

  it('guards route resolution against prototype keys and exposes route definitions', () => {
    expect(resolveRouteFromStrings('#/__proto__', '/constructor')).toBe('overview');
    expect(resolveRouteFromStrings('', '/constructor')).toBe('overview');
    expect(getRouteDefinition('forecasts').pageTitle).toBe('Stock forecast');
    expect(getRouteDefinition('overview').pageTitle).toBe('Overview');
  });

  it('SEC-02: ErrorBoundary derives error state and renders a sanitized fallback without stack or internal details', () => {
    expect(ErrorBoundary.getDerivedStateFromError()).toEqual({ hasError: true });

    const boundary = new ErrorBoundary({
      children: createElement('div', null, 'ok'),
    });

    const normalHtml = renderToStaticMarkup(createElement('div', null, boundary.render()));
    expect(normalHtml).toBe('<div><div>ok</div></div>');

    const devLog = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    boundary.componentDidCatch(new Error('render failed'), { componentStack: 'at Boom' });
    boundary.state = { hasError: true };

    const fallbackHtml = renderToStaticMarkup(createElement('div', null, boundary.render()));
    expect(fallbackHtml).toContain('role="alert"');
    expect(fallbackHtml).toContain('Something went wrong');
    expect(fallbackHtml).toContain('Return to overview');
    expect(fallbackHtml).not.toMatch(/TypeError|ReferenceError|Error:|stack|\bat\s+\S+\s*\(/i);
    // Dev builds must stay diagnosable even though the DOM fallback is sanitized.
    expect(devLog).toHaveBeenCalled();
    devLog.mockRestore();
  });
});
