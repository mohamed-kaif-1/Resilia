import { useState } from 'react';
import type {
  PolicyBenchmarkReport,
  PolicyId,
  ScenarioPolicyComparison,
} from '../domain/policies';

export interface PolicyComparisonTableProps {
  readonly comparison: ScenarioPolicyComparison;
  readonly benchmarkReport: PolicyBenchmarkReport;
  readonly selectedScenarioId: string;
}

const POLICY_LABELS: Readonly<Record<PolicyId, string>> = {
  'ledger-only': 'Ledger-Only (Unverified)',
  'always-confirm': 'Always-Confirm (Check All)',
  'targeted-verification': 'Targeted Verification (RESILIA)',
};

const POLICY_ORDER: readonly PolicyId[] = [
  'ledger-only',
  'always-confirm',
  'targeted-verification',
];

export function PolicyComparisonTable({
  comparison,
  benchmarkReport,
  selectedScenarioId,
}: PolicyComparisonTableProps) {
  const [showSuite, setShowSuite] = useState<boolean>(false);

  return (
    <section className="panel-card" aria-labelledby="policy-comparison-heading">
      <div className="panel-header">
        <div>
          <h2 id="policy-comparison-heading">Paired Policy Comparison (Simulated Outcomes)</h2>
          <p className="panel-subtitle">
            Identical exogenous truth, route failures, and supplier delays across all three policies.
          </p>
        </div>

        <button
          type="button"
          className="btn btn-secondary"
          data-testid="toggle-benchmark-suite"
          aria-expanded={showSuite}
          onClick={() => setShowSuite((prev) => !prev)}
        >
          {showSuite
            ? 'Hide Full 10-Scenario Benchmark Suite'
            : 'Show Full 10-Scenario Benchmark Suite'}
        </button>
      </div>

      <div
        className="table-scroll-region"
        tabIndex={0}
        role="region"
        aria-label="Current scenario paired policy comparison table"
      >
        <table className="data-table" data-testid="policy-comparison-table">
          <thead>
            <tr>
              <th scope="col">Policy</th>
              <th scope="col">Unmet Units</th>
              <th scope="col">Bridge Gap</th>
              <th scope="col">Proposed Breaches</th>
              <th scope="col">Realized Breaches</th>
              <th scope="col">Expiry Waste</th>
              <th scope="col">Checks Run</th>
              <th scope="col">Realized Transfers</th>
              <th scope="col">Conservation</th>
            </tr>
          </thead>
          <tbody>
            {POLICY_ORDER.map((policyId) => {
              const metrics = comparison.resultsByPolicy[policyId].metrics;
              return (
                <tr key={policyId} data-testid={`policy-row-${policyId}`}>
                  <td>
                    <strong>{POLICY_LABELS[policyId]}</strong>
                  </td>
                  <td className="tabular-nums">{metrics.unmetUnits}</td>
                  <td className="tabular-nums">{metrics.bridgeGapUnits}</td>
                  <td className="tabular-nums">{metrics.proposedReserveBreaches}</td>
                  <td className="tabular-nums">
                    {metrics.realizedReserveBreaches > 0 ? (
                      <span className="text-critical">{metrics.realizedReserveBreaches}</span>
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
                      {metrics.conservationValid ? 'Valid' : 'Invalid'}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <ul className="delta-list" data-testid="policy-deltas-list">
        {comparison.gainsAndLosses.map((delta) => (
          <li key={`${delta.baselinePolicy}->${delta.candidatePolicy}`} className="delta-item">
            <span
              className={
                delta.outcome === 'gain'
                  ? 'status-chip status-success'
                  : delta.outcome === 'loss'
                    ? 'status-chip status-critical'
                    : 'status-chip status-neutral'
              }
            >
              {delta.outcome.toUpperCase()}
            </span>
            <span className="tabular-nums">{delta.summary}</span>
          </li>
        ))}
      </ul>

      {showSuite && (
        <div className="suite-drawer" data-testid="benchmark-suite-panel">
          <h3>Full 10-Scenario Paired Benchmark Suite (Simulated Totals &amp; Worst Case)</h3>

          <div
            className="table-scroll-region"
            tabIndex={0}
            role="region"
            aria-label="Aggregate 10-scenario benchmark metrics table"
          >
            <table className="data-table">
              <thead>
                <tr>
                  <th scope="col">Policy (10-Scenario Aggregate)</th>
                  <th scope="col">Total Unmet</th>
                  <th scope="col">Worst-Case Unmet</th>
                  <th scope="col">Total Realized Breaches</th>
                  <th scope="col">Total Expiry Waste</th>
                  <th scope="col">Total Checks</th>
                  <th scope="col">All Conserved</th>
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

          <div className="subsection-split">
            <div className="subcard">
              <h4>Where Targeted Verification Helps (Gains)</h4>
              {benchmarkReport.gainsSummary.length === 0 ? (
                <p className="muted-copy">No gains recorded.</p>
              ) : (
                <ul className="compact-list">
                  {benchmarkReport.gainsSummary.map((line, idx) => (
                    <li key={idx} className="tabular-nums">
                      {line}
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="subcard">
              <h4>Where Targeted Verification Trails or Loses Time (Losses)</h4>
              {benchmarkReport.lossesSummary.length === 0 ? (
                <p className="muted-copy">No losses recorded.</p>
              ) : (
                <ul className="compact-list">
                  {benchmarkReport.lossesSummary.map((line, idx) => (
                    <li key={idx} className="tabular-nums">
                      {line}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          <div
            className="table-scroll-region"
            tabIndex={0}
            role="region"
            aria-label="Per-scenario benchmark suite results"
          >
            <table className="data-table">
              <thead>
                <tr>
                  <th scope="col">Scenario</th>
                  <th scope="col">Ledger-Only (Unmet / Breach)</th>
                  <th scope="col">Always-Confirm (Unmet / Checks)</th>
                  <th scope="col">Targeted (Unmet / Breach / Checks)</th>
                  <th scope="col">vs Ledger-Only</th>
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
                      className={item.scenarioId === selectedScenarioId ? 'row-highlight' : undefined}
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
                            {vsLedger.outcome}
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
      )}
    </section>
  );
}
