import type { DashboardRevealMode } from '../domain/engine';
import type { ScenarioCategory } from '../domain/policies';

export interface ScenarioOption {
  readonly id: string;
  readonly label: string;
  readonly group: 'Golden Cases' | 'Paired Benchmark Suite';
  readonly category: ScenarioCategory;
}

export interface HeaderBarProps {
  readonly scenarios: readonly ScenarioOption[];
  readonly selectedScenarioId: string;
  readonly onSelectScenario: (scenarioId: string) => void;
  readonly onReset: () => void;
  readonly sourceLabel: string;
  readonly asOfHour: number;
  readonly horizonHours: number;
  readonly dispatchCutoffHour: number;
  readonly revealMode: DashboardRevealMode;
  readonly statusAnnouncement: string;
}

export function HeaderBar({
  scenarios,
  selectedScenarioId,
  onSelectScenario,
  onReset,
  sourceLabel,
  asOfHour,
  horizonHours,
  dispatchCutoffHour,
  revealMode,
  statusAnnouncement,
}: HeaderBarProps) {
  const goldenOptions = scenarios.filter((item) => item.group === 'Golden Cases');
  const benchmarkOptions = scenarios.filter((item) => item.group === 'Paired Benchmark Suite');

  return (
    <header className="app-header-wrap">
      <div className="sim-banner" role="note" aria-label="Simulation notice">
        <span className="sim-badge">SIMULATED DECISION SUPPORT</span>
        <span>
          Synthetic data only ({sourceLabel}). Proposals are inert and human-reviewed — no live
          clinical, warehouse, transfer, or purchase integration.
        </span>
      </div>

      <div className="app-header">
        <div className="header-top-row">
          <div className="header-title-block">
            <p className="eyebrow">Multi-Facility Pharmacy Supply Triage</p>
            <h1>RESILIA — Verify Before Transfer</h1>
            <p className="app-subtitle">
              Evaluate whether a targeted physical stock count can change an urgent transfer before
              dispatch closes.
            </p>
          </div>

          <div className="header-controls">
            <div className="control-field">
              <label htmlFor="scenario-select">Scenario Preset</label>
              <select
                id="scenario-select"
                data-testid="scenario-select"
                value={selectedScenarioId}
                onChange={(event) => onSelectScenario(event.target.value)}
              >
                <optgroup label="Golden Verify-Before-Transfer Cases">
                  {goldenOptions.map((option) => (
                    <option key={option.id} value={option.id}>
                      {option.label}
                    </option>
                  ))}
                </optgroup>
                <optgroup label="Paired Benchmark Suite (10 Scenarios)">
                  {benchmarkOptions.map((option) => (
                    <option key={option.id} value={option.id}>
                      {option.label}
                    </option>
                  ))}
                </optgroup>
              </select>
            </div>

            <button
              type="button"
              className="btn btn-secondary"
              data-testid="reset-button"
              onClick={onReset}
            >
              Reset Simulation
            </button>
          </div>
        </div>

        <dl className="header-meta-strip">
          <div className="meta-pill">
            <dt>As-Of Hour</dt>
            <dd className="tabular-nums">h {asOfHour}</dd>
          </div>
          <div className="meta-pill">
            <dt>Horizon</dt>
            <dd className="tabular-nums">{horizonHours} h</dd>
          </div>
          <div className="meta-pill">
            <dt>Dispatch Cutoff</dt>
            <dd className="tabular-nums">h {dispatchCutoffHour}</dd>
          </div>
          <div className="meta-pill">
            <dt>Observation Mode</dt>
            <dd>
              <span
                className={
                  revealMode === 'post-reveal' ? 'status-chip status-info' : 'status-chip status-warn'
                }
                data-testid="reveal-mode-badge"
              >
                {revealMode === 'post-reveal' ? 'Post-Reveal (Confirmed)' : 'Pre-Reveal (Stale Held)'}
              </span>
            </dd>
          </div>
        </dl>

        <div
          className="live-status-banner"
          role="status"
          aria-live="polite"
          data-testid="status-announcement"
        >
          {statusAnnouncement}
        </div>
      </div>
    </header>
  );
}
