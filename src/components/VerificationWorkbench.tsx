import { useState } from 'react';
import type { DashboardRevealMode } from '../domain/engine';
import type { VerificationPlanResult } from '../domain/verification';

export interface VerificationWorkbenchProps {
  readonly verification: VerificationPlanResult;
  readonly revealMode: DashboardRevealMode;
  readonly dispatchCutoffHour: number;
  readonly horizonHours: number;
  readonly targetLotId: string | null;
  readonly physicalCountValue: number;
  readonly confirmationHourValue: number;
  readonly hasDonorLot: boolean;
  readonly onRevealCount: () => void;
  readonly onPhysicalCountChange: (value: number) => void;
  readonly onConfirmationHourChange: (value: number) => void;
}

export function VerificationWorkbench({
  verification,
  revealMode,
  dispatchCutoffHour,
  horizonHours,
  targetLotId,
  physicalCountValue,
  confirmationHourValue,
  hasDonorLot,
  onRevealCount,
  onPhysicalCountChange,
  onConfirmationHourChange,
}: VerificationWorkbenchProps) {
  const [countDraft, setCountDraft] = useState<string | null>(null);
  const [hourDraft, setHourDraft] = useState<string | null>(null);

  const handleCountTextChange = (raw: string) => {
    setCountDraft(raw);
    if (raw.trim() === '') {
      return;
    }
    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed >= 0) {
      onPhysicalCountChange(Math.floor(parsed));
    }
  };

  const handleHourTextChange = (raw: string) => {
    setHourDraft(raw);
    if (raw.trim() === '') {
      return;
    }
    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed >= 0) {
      onConfirmationHourChange(Math.min(horizonHours, Math.floor(parsed)));
    }
  };

  const confirmationTimely = confirmationHourValue <= dispatchCutoffHour;
  const fallbackProposals = verification.preRevealAllocation.proposals;

  return (
    <section className="panel-card" aria-labelledby="verification-workbench-heading">
      <div className="panel-header">
        <div>
          <h2 id="verification-workbench-heading">Verification Workbench &amp; Cutoff Gate</h2>
          <p className="panel-subtitle">
            Simulated Decision Support — Rank checks by decision swing before dispatch cutoff (h{' '}
            {dispatchCutoffHour}).
          </p>
        </div>
        <span
          className={confirmationTimely ? 'status-chip status-success' : 'status-chip status-critical'}
          data-testid="cutoff-timeliness-badge"
        >
          {confirmationTimely
            ? `Timely (h ${confirmationHourValue} ≤ h ${dispatchCutoffHour})`
            : `Misses Cutoff (h ${confirmationHourValue} > h ${dispatchCutoffHour})`}
        </span>
      </div>

      <div className="workbench-controls">
        <div className="control-field">
          <label htmlFor="physical-count-input">
            Simulated Physical Count ({targetLotId ?? 'Donor B'})
          </label>
          <input
            id="physical-count-input"
            data-testid="physical-count-input"
            type="number"
            min={0}
            max={10000}
            step={1}
            disabled={!hasDonorLot}
            value={countDraft ?? String(physicalCountValue)}
            onFocus={() => setCountDraft(String(physicalCountValue))}
            onBlur={() => setCountDraft(null)}
            onChange={(event) => handleCountTextChange(event.target.value)}
            aria-describedby="physical-count-hint"
          />
          <span id="physical-count-hint" className="field-hint">
            Hidden truth until revealed (e.g., 80 vs 50).
          </span>
        </div>

        <div className="control-field">
          <label htmlFor="confirmation-hour-input">Confirmation Arrival Hour</label>
          <input
            id="confirmation-hour-input"
            data-testid="confirmation-hour-input"
            type="number"
            min={0}
            max={horizonHours}
            step={1}
            disabled={!hasDonorLot}
            value={hourDraft ?? String(confirmationHourValue)}
            onFocus={() => setHourDraft(String(confirmationHourValue))}
            onBlur={() => setHourDraft(null)}
            onChange={(event) => handleHourTextChange(event.target.value)}
            aria-describedby="confirmation-hour-hint"
          />
          <span id="confirmation-hour-hint" className="field-hint">
            Dispatch cutoff at hour {dispatchCutoffHour} (e.g., 4 timely vs 14 late).
          </span>
        </div>

        <div className="control-actions">
          <button
            type="button"
            className="btn btn-primary"
            data-testid="reveal-count-button"
            aria-pressed={revealMode === 'post-reveal'}
            onClick={onRevealCount}
          >
            Reveal Simulated Count
          </button>
          <span className="field-hint" data-testid="reveal-state-label">
            {revealMode === 'post-reveal'
              ? 'Post-reveal plan active.'
              : 'Pre-reveal mode: stale lots held.'}
          </span>
        </div>
      </div>

      <div className="subsection">
        <h3>Ranked Verification Checks</h3>
        {verification.rankedChecks.length === 0 ? (
          <div className="empty-state" data-testid="ranked-checks-empty">
            No timely verification checks with positive decision swing remain.
          </div>
        ) : (
          <div
            className="table-scroll-region"
            tabIndex={0}
            role="region"
            aria-label="Ranked verification checks table"
          >
            <table className="data-table" data-testid="ranked-checks-table">
              <thead>
                <tr>
                  <th scope="col">Rank</th>
                  <th scope="col">Lot ID</th>
                  <th scope="col">Donor</th>
                  <th scope="col">Observed</th>
                  <th scope="col">Plausible Bounds</th>
                  <th scope="col">Decision Swing</th>
                  <th scope="col">Expected Check</th>
                  <th scope="col">Cutoff</th>
                  <th scope="col">Status</th>
                </tr>
              </thead>
              <tbody>
                {verification.rankedChecks.map((check) => (
                  <tr key={check.lotId}>
                    <td className="tabular-nums">#{check.rank}</td>
                    <td>
                      <code>{check.lotId}</code>
                    </td>
                    <td>{check.donorFacilityId}</td>
                    <td className="tabular-nums">{check.observedTotalUnits}</td>
                    <td className="tabular-nums">
                      {check.plausibleLowUnits}–{check.plausibleHighUnits}
                    </td>
                    <td className="tabular-nums">
                      <strong>{check.decisionSwingUnits} units</strong> ({check.lowAllocatedUnits} →{' '}
                      {check.highAllocatedUnits})
                    </td>
                    <td className="tabular-nums">h {check.expectedConfirmationHour}</td>
                    <td className="tabular-nums">h {check.dispatchCutoffHour}</td>
                    <td>
                      <span
                        className={
                          check.timely ? 'status-chip status-success' : 'status-chip status-critical'
                        }
                      >
                        {check.timely ? 'Timely' : 'CHECK_TOO_LATE'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {verification.excludedChecks.length > 0 && (
        <div className="subsection">
          <h3>Excluded Verification Candidates</h3>
          <ul className="reason-list" data-testid="excluded-checks-list">
            {verification.excludedChecks.map((item) => (
              <li key={item.lotId} className="reason-item reason-warning">
                <div className="reason-header">
                  <code>{item.reason.code}</code>
                  <span>
                    Lot <code>{item.lotId}</code> (Donor {item.donorFacilityId}, swing{' '}
                    {item.decisionSwingUnits} units)
                  </span>
                </div>
                <p>{item.reason.summary}</p>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="subsection-split">
        <div className="subcard">
          <h3>Confirmed Fallback Reservation (Pre-Reveal)</h3>
          {fallbackProposals.length === 0 ? (
            <p className="muted-copy">No confirmed fallback transfer reserved.</p>
          ) : (
            <ul className="compact-list" data-testid="fallback-reservation-list">
              {fallbackProposals.map((proposal) => (
                <li key={proposal.transferId} className="tabular-nums">
                  <code>{proposal.lotId}</code> ({proposal.fromFacilityId} → {proposal.toFacilityId}):{' '}
                  <strong>{proposal.quantityUnits} units</strong> reserved at dispatch h{' '}
                  {proposal.dispatchHour}
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="subcard">
          <h3>Count Reveal Outcome</h3>
          {revealMode === 'pre-reveal' || verification.revealedCountOutcomes.length === 0 ? (
            <p className="muted-copy">
              Click <strong>Reveal Simulated Count</strong> to observe physical count and recompute
              allocation.
            </p>
          ) : (
            <ul className="compact-list" data-testid="reveal-outcomes-list">
              {verification.revealedCountOutcomes.map((outcome) => (
                <li key={outcome.lotId} className="tabular-nums">
                  <code>{outcome.lotId}</code> (Donor {outcome.donorFacilityId}): ledger{' '}
                  {outcome.priorObservedUnits} → physical{' '}
                  <strong>{outcome.revealedTotalUnits}</strong> at h {outcome.revealedAtHour} —{' '}
                  {outcome.timely ? (
                    <span className="text-success">
                      Timely ({outcome.allocatedUnits} units allocated)
                    </span>
                  ) : (
                    <span className="text-critical">CHECK_TOO_LATE (0 units allocated)</span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}
