import { useState } from 'react';
import type { PolicyId } from '../domain/policies';
import { useSimulation } from '../state/simulationStore';

const POLICY_LABELS: Readonly<Record<PolicyId, string>> = {
  'ledger-only': 'Using recorded stock only',
  'always-confirm': 'Checking every donor',
  'targeted-verification': 'Targeted verification',
};

const POLICY_TECH_NAMES: Readonly<Record<PolicyId, string>> = {
  'ledger-only': 'ledger-only',
  'always-confirm': 'always-confirm',
  'targeted-verification': 'targeted-verification',
};

const POLICY_ORDER: readonly PolicyId[] = [
  'ledger-only',
  'always-confirm',
  'targeted-verification',
];

function formatDeltaSentence(
  baselineLabel: string,
  unmetDelta: number,
  breachDelta: number,
  checkDelta: number,
  wasteDelta: number,
  summary: string,
): string {
  const parts: string[] = [];
  if (checkDelta !== 0) {
    parts.push(
      checkDelta < 0
        ? `${Math.abs(checkDelta)} ${Math.abs(checkDelta) === 1 ? 'fewer check' : 'fewer checks'}`
        : `${checkDelta} extra ${checkDelta === 1 ? 'check' : 'checks'}`,
    );
  } else {
    parts.push('same check count');
  }

  if (unmetDelta !== 0) {
    parts.push(
      unmetDelta < 0
        ? `${Math.abs(unmetDelta)} fewer unmet units`
        : `${unmetDelta} more unmet units`,
    );
  } else {
    parts.push('same unmet demand');
  }

  if (breachDelta < 0) {
    parts.push(`${Math.abs(breachDelta)} fewer donor reserve breaches`);
  } else if (breachDelta > 0) {
    parts.push(`${breachDelta} more donor reserve breaches`);
  }

  if (wasteDelta < 0) {
    parts.push(`${Math.abs(wasteDelta)} fewer expired units`);
  } else if (wasteDelta > 0) {
    parts.push(`${wasteDelta} more expired units`);
  }

  return `Compared with ${baselineLabel}: ${parts.join(', ')}. (${summary})`;
}

export function PolicyComparisonPage() {
  const {
    dashboardState,
    benchmarkReport,
    scenarios,
    selectedScenarioId,
    selectScenario,
    activeEntry,
  } = useSimulation();

  const [showSuite, setShowSuite] = useState(false);
  const comparison = dashboardState.policyComparison;

  const goldenOptions = scenarios.filter((item) => item.group === 'Golden Cases');
  const benchmarkOptions = scenarios.filter((item) => item.group === 'Paired Benchmark Suite');

  const findings = comparison.gainsAndLosses.map((delta) => {
    const baselineLabel =
      delta.baselinePolicy === 'always-confirm'
        ? 'checking every donor'
        : 'using recorded stock only';

    return {
      key: `${delta.baselinePolicy}->${delta.candidatePolicy}`,
      outcome: delta.outcome,
      sentence: formatDeltaSentence(
        baselineLabel,
        delta.unmetDelta,
        delta.realizedBreachDelta,
        delta.verificationCountDelta,
        delta.expiryWasteDelta,
        delta.summary,
      ),
    };
  });

  const tieScenarios = benchmarkReport
    ? benchmarkReport.scenarioComparisons.filter((item) => {
        const t = item.resultsByPolicy['targeted-verification'].metrics;
        const l = item.resultsByPolicy['ledger-only'].metrics;
        const a = item.resultsByPolicy['always-confirm'].metrics;
        return (
          t.unmetUnits === l.unmetUnits &&
          t.realizedReserveBreaches === l.realizedReserveBreaches &&
          t.unmetUnits === a.unmetUnits &&
          t.verificationCount === a.verificationCount
        );
      })
    : [];

  return (
    <div data-testid="page-comparison" style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      <header className="page-header">
        <div>
          <h1 className="page-title">Policy comparison</h1>
          <p className="page-context">
            Active scenario: {activeEntry.option.label} · Identical seeded demand, physical stock,
            and delays across all three policies.
          </p>
        </div>

        <div className="control-group" style={{ minWidth: '240px' }}>
          <label htmlFor="comparison-scenario-select">Scenario</label>
          <select
            id="comparison-scenario-select"
            data-testid="comparison-scenario-select"
            className="field-select"
            value={selectedScenarioId}
            onChange={(event) => selectScenario(event.target.value)}
          >
            <optgroup label="Golden Cases">
              {goldenOptions.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.label}
                </option>
              ))}
            </optgroup>
            <optgroup label="Paired Benchmark Suite">
              {benchmarkOptions.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.label}
                </option>
              ))}
            </optgroup>
          </select>
        </div>
      </header>

      <section className="surface-card" aria-labelledby="policy-findings-heading">
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '12px',
            marginBottom: '14px',
          }}
        >
          <h2 id="policy-findings-heading">Active scenario findings</h2>
          <button
            type="button"
            className="btn btn-primary"
            data-testid="toggle-benchmark-suite"
            aria-expanded={showSuite}
            onClick={() => setShowSuite((prev) => !prev)}
          >
            {showSuite ? 'Hide benchmark suite' : 'Run benchmark →'}
          </button>
        </div>

        <ul
          style={{
            margin: '0 0 18px',
            paddingLeft: '20px',
            display: 'flex',
            flexDirection: 'column',
            gap: '10px',
          }}
          data-testid="policy-deltas-list"
        >
          {findings.map((finding) => (
            <li key={finding.key} className="tabular-nums">
              <span
                className={
                  finding.outcome === 'gain'
                    ? 'status-chip status-success'
                    : finding.outcome === 'loss'
                      ? 'status-chip status-critical'
                      : 'status-chip status-neutral'
                }
                style={{ marginRight: '8px' }}
              >
                {finding.outcome === 'gain'
                  ? 'Benefit'
                  : finding.outcome === 'loss'
                    ? 'Disadvantage'
                    : 'Tie'}
              </span>
              <span>{finding.sentence}</span>
            </li>
          ))}
        </ul>

        <details className="disclosure-box" data-testid="policy-full-results-disclosure">
          <summary className="disclosure-summary">
            Full results and metric definitions (active scenario)
          </summary>
          <div className="disclosure-content" style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <div
              className="table-scroll-region"
              tabIndex={0}
              role="region"
              aria-label="Active scenario policy comparison table"
            >
              <table className="data-table" data-testid="policy-comparison-table">
                <thead>
                  <tr>
                    <th scope="col">Policy</th>
                    <th scope="col">Unmet need</th>
                    <th scope="col">Gap before delivery</th>
                    <th scope="col">Proposed breaches</th>
                    <th scope="col">Realized breaches</th>
                    <th scope="col">Expiry waste</th>
                    <th scope="col">Checks run</th>
                    <th scope="col">Realized transfers</th>
                    <th scope="col">Conservation</th>
                  </tr>
                </thead>
                <tbody>
                  {POLICY_ORDER.map((policyId) => {
                    const metrics = comparison.resultsByPolicy[policyId].metrics;
                    return (
                      <tr key={policyId} data-testid={`policy-row-${policyId}`}>
                        <td>
                          <strong>{POLICY_LABELS[policyId]}</strong>{' '}
                          <span className="field-hint">(<code>{POLICY_TECH_NAMES[policyId]}</code>)</span>
                        </td>
                        <td className="tabular-nums">{metrics.unmetUnits}</td>
                        <td className="tabular-nums">{metrics.bridgeGapUnits}</td>
                        <td className="tabular-nums">{metrics.proposedReserveBreaches}</td>
                        <td className="tabular-nums">
                          {metrics.realizedReserveBreaches > 0 ? (
                            <span style={{ color: 'var(--status-critical-ink)', fontWeight: 600 }}>
                              {metrics.realizedReserveBreaches}
                            </span>
                          ) : (
                            metrics.realizedReserveBreaches
                          )}
                        </td>
                        <td className="tabular-nums">{metrics.expiryWasteUnits}</td>
                        <td className="tabular-nums">{metrics.verificationCount}</td>
                        <td className="tabular-nums">{metrics.allocatedUnits}</td>
                        <td>
                          <span
                            className={
                              metrics.conservationValid
                                ? 'status-chip status-success'
                                : 'status-chip status-critical'
                            }
                          >
                            {metrics.conservationValid ? 'Conserved' : 'Invalid'}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <dl
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
                gap: '10px',
                margin: 0,
                fontSize: '13px',
              }}
            >
              <div>
                <dt style={{ fontWeight: 600 }}>Unmet need</dt>
                <dd style={{ margin: '2px 0 0', color: 'var(--ink-secondary)' }}>
                  Total units of demand unserved across the full simulation horizon.
                </dd>
              </div>
              <div>
                <dt style={{ fontWeight: 600 }}>Realized breaches</dt>
                <dd style={{ margin: '2px 0 0', color: 'var(--ink-secondary)' }}>
                  Donor reserve violations verified against actual physical stock when transfers execute.
                </dd>
              </div>
              <div>
                <dt style={{ fontWeight: 600 }}>Checks run</dt>
                <dd style={{ margin: '2px 0 0', color: 'var(--ink-secondary)' }}>
                  Count of physical stock verifications initiated before dispatch closes.
                </dd>
              </div>
              <div>
                <dt style={{ fontWeight: 600 }}>Expiry waste</dt>
                <dd style={{ margin: '2px 0 0', color: 'var(--ink-secondary)' }}>
                  Units expiring unused at facilities or in transit across the horizon.
                </dd>
              </div>
            </dl>
          </div>
        </details>
      </section>

      {showSuite && benchmarkReport && (
        <section
          className="surface-card"
          aria-labelledby="benchmark-suite-heading"
          data-testid="benchmark-suite-panel"
          style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}
        >
          <div>
            <h2 id="benchmark-suite-heading">
              10-scenario aggregate benchmark (distinct from active scenario)
            </h2>
            <p className="field-hint" style={{ margin: '4px 0 0' }}>
              Each metric is reported separately without combining heterogeneous units into an
              invented score.
            </p>
          </div>

          <div
            className="table-scroll-region"
            tabIndex={0}
            role="region"
            aria-label="10-scenario aggregate benchmark table"
          >
            <table className="data-table">
              <thead>
                <tr>
                  <th scope="col">Policy (10-scenario aggregate)</th>
                  <th scope="col">Total unmet</th>
                  <th scope="col">Worst-case unmet</th>
                  <th scope="col">Total realized breaches</th>
                  <th scope="col">Total expiry waste</th>
                  <th scope="col">Total checks</th>
                  <th scope="col">All conserved</th>
                </tr>
              </thead>
              <tbody>
                {POLICY_ORDER.map((policyId) => {
                  const agg = benchmarkReport.aggregatesByPolicy[policyId];
                  return (
                    <tr key={policyId}>
                      <td>
                        <strong>{POLICY_LABELS[policyId]}</strong>
                      </td>
                      <td className="tabular-nums">{agg.totalUnmetUnits}</td>
                      <td className="tabular-nums">{agg.worstCaseUnmetUnits}</td>
                      <td className="tabular-nums">{agg.totalRealizedReserveBreaches}</td>
                      <td className="tabular-nums">{agg.totalExpiryWasteUnits}</td>
                      <td className="tabular-nums">{agg.totalVerificationCount}</td>
                      <td>{agg.allConserved ? 'Yes (10/10)' : 'No'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="equal-split">
            <div className="surface-muted">
              <h3 style={{ marginBottom: '8px' }}>Where targeted verification helps</h3>
              {benchmarkReport.gainsSummary.length === 0 ? (
                <p className="field-hint" style={{ margin: 0 }}>
                  No gains recorded.
                </p>
              ) : (
                <ul style={{ margin: 0, paddingLeft: '18px', display: 'flex', flexDirection: 'column', gap: '6px' }} className="tabular-nums">
                  {benchmarkReport.gainsSummary.map((line, idx) => (
                    <li key={idx}>{line}</li>
                  ))}
                </ul>
              )}
            </div>

            <div className="surface-muted">
              <h3 style={{ marginBottom: '8px' }}>
                Where targeted verification trails or adds no benefit
              </h3>
              {benchmarkReport.lossesSummary.length === 0 && tieScenarios.length === 0 ? (
                <p className="field-hint" style={{ margin: 0 }}>
                  No disadvantages recorded.
                </p>
              ) : (
                <ul style={{ margin: 0, paddingLeft: '18px', display: 'flex', flexDirection: 'column', gap: '6px' }} className="tabular-nums">
                  {benchmarkReport.lossesSummary.map((line, idx) => (
                    <li key={`loss-${idx}`}>{line}</li>
                  ))}
                  {tieScenarios.map((item) => (
                    <li key={`tie-${item.scenarioId}`}>
                      {item.label}: matches baselines with 0 extra benefit.
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          <details className="disclosure-box" open data-testid="benchmark-breakdown-disclosure">
            <summary className="disclosure-summary">
              Scenario-by-scenario breakdown ({benchmarkReport.scenarioComparisons.length} scenarios)
            </summary>
            <div className="disclosure-content">
              <div
                className="table-scroll-region"
                tabIndex={0}
                role="region"
                aria-label="Per-scenario benchmark breakdown"
              >
                <table className="data-table">
                  <thead>
                    <tr>
                      <th scope="col">Scenario</th>
                      <th scope="col">Recorded only (Unmet / Breach)</th>
                      <th scope="col">Check all (Unmet / Checks)</th>
                      <th scope="col">Targeted (Unmet / Breach / Checks)</th>
                      <th scope="col">vs Recorded only</th>
                    </tr>
                  </thead>
                  <tbody>
                    {benchmarkReport.scenarioComparisons.map((item) => {
                      const ledger = item.resultsByPolicy['ledger-only'].metrics;
                      const always = item.resultsByPolicy['always-confirm'].metrics;
                      const targeted = item.resultsByPolicy['targeted-verification'].metrics;
                      const vsLedger = item.gainsAndLosses[0];
                      return (
                        <tr
                          key={item.scenarioId}
                          className={
                            item.scenarioId === selectedScenarioId ? 'row-highlight' : undefined
                          }
                        >
                          <td>{item.label}</td>
                          <td className="tabular-nums">
                            {ledger.unmetUnits} / {ledger.realizedReserveBreaches}
                          </td>
                          <td className="tabular-nums">
                            {always.unmetUnits} / {always.verificationCount}
                          </td>
                          <td className="tabular-nums">
                            {targeted.unmetUnits} / {targeted.realizedReserveBreaches} /{' '}
                            {targeted.verificationCount}
                          </td>
                          <td>
                            {vsLedger ? (
                              <span
                                className={
                                  vsLedger.outcome === 'gain'
                                    ? 'status-chip status-success'
                                    : vsLedger.outcome === 'loss'
                                      ? 'status-chip status-critical'
                                      : 'status-chip status-neutral'
                                }
                              >
                                {vsLedger.outcome === 'gain'
                                  ? 'Benefit'
                                  : vsLedger.outcome === 'loss'
                                    ? 'Disadvantage'
                                    : 'Tie'}
                              </span>
                            ) : (
                              '—'
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </details>
        </section>
      )}
    </div>
  );
}
