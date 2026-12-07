import type { FormEvent } from 'react';
import { useSimulation } from '../state/simulationStore';
import {
  createNameLookup,
  formatEvidencePairs,
  formatReasonPlainLabel,
  isObservedLotStale,
} from '../utils/presentation';

export function VerificationPage() {
  const {
    dashboardState,
    preRevealState,
    selectedVerificationLotId,
    selectVerificationLot,
    hasCandidateLots,
    countInputText,
    hourInputText,
    countError,
    hourError,
    setCountInputText,
    setHourInputText,
    appliedSnapshot,
    hasCalculated,
    isComparisonOutdated,
    compareVerificationPlans,
  } = useSimulation();

  const { scenario, verification } = dashboardState;
  const lookup = createNameLookup(scenario.facilities, scenario.medicines);
  const dispatchCutoffHour = scenario.dispatchCutoffHour ?? scenario.horizonHours;

  const targetLot =
    scenario.observedLots.find((l) => l.lotId === selectedVerificationLotId) ??
    scenario.observedLots[0] ??
    null;

  const targetLotStale = targetLot
    ? isObservedLotStale(
        targetLot.lotId,
        Math.max(0, scenario.asOfHour - targetLot.countTimestampHour),
        new Set(verification.staleLotIds),
        scenario.staleThresholdHours,
        targetLot.verificationRequired,
      )
    : false;

  const preAlloc = preRevealState.activeAllocation;
  const postAlloc = dashboardState.activeAllocation;

  const cutoffAlreadyPassed = scenario.asOfHour > dispatchCutoffHour;
  const parsedHour = Number(hourInputText.trim());
  const hourValidNumber =
    hourError === null && hourInputText.trim().length > 0 && Number.isFinite(parsedHour);
  const draftTimingTimely =
    hourValidNumber && !cutoffAlreadyPassed && parsedHour <= dispatchCutoffHour;

  const allocatedDelta = postAlloc.totalAllocatedUnits - preAlloc.totalAllocatedUnits;
  const unmetDelta = postAlloc.totalRemainingUnmetUnits - preAlloc.totalRemainingUnmetUnits;

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    compareVerificationPlans();
  };

  // Concise plain-language explanation of the simulated after-verification result
  const buildComparisonExplanation = (): string => {
    const outcomes = verification.revealedCountOutcomes;
    const lateOutcome = outcomes.find((o) => !o.timely);
    if (lateOutcome) {
      if (cutoffAlreadyPassed) {
        return `Decision hour h${scenario.asOfHour} is already past the h${dispatchCutoffHour} dispatch cutoff, so Donor ${lookup.facilityName(lateOutcome.donorFacilityId)} stock could not be dispatched in time.`;
      }
      return `Simulated check arrives at h${lateOutcome.revealedAtHour}, after the h${dispatchCutoffHour} dispatch cutoff. Donor ${lookup.facilityName(lateOutcome.donorFacilityId)} stock could not be dispatched in time, so confirmed fallback transfers remain active.`;
    }
    const timelyOutcome = outcomes.find((o) => o.timely);
    const horizonQualifier =
      timelyOutcome && timelyOutcome.revealedAtHour > scenario.asOfHour
        ? `Hypothetical future check at h${timelyOutcome.revealedAtHour} (before the h${dispatchCutoffHour} cutoff; evaluated from decision hour h${scenario.asOfHour})`
        : timelyOutcome
          ? `Simulated check at h${timelyOutcome.revealedAtHour} (within the h${dispatchCutoffHour} cutoff)`
          : 'Simulated check';
    if (allocatedDelta > 0) {
      return `${horizonQualifier} increases projected confirmed allocation by ${allocatedDelta} units while reducing remaining unmet need by ${Math.abs(unmetDelta)} units.`;
    }
    if (allocatedDelta < 0) {
      return `${horizonQualifier} is lower than recorded stock, adjusting projected allocation by ${allocatedDelta} units while protecting donor reserves.`;
    }
    if (timelyOutcome) {
      return `${horizonQualifier} leaves the transfer plan unchanged (${postAlloc.totalAllocatedUnits} units allocated, ${postAlloc.totalRemainingUnmetUnits} units remaining unmet need).`;
    }
    return 'Active allocation unchanged under current constraints.';
  };

  const postProposalsByKey = new Map<string, (typeof postAlloc.proposals)[number]>(
    postAlloc.proposals.map((p) => [`${p.fromFacilityId}->${p.toFacilityId}:${p.lotId}`, p]),
  );
  const preProposalsByKey = new Map<string, (typeof preAlloc.proposals)[number]>(
    preAlloc.proposals.map((p) => [`${p.fromFacilityId}->${p.toFacilityId}:${p.lotId}`, p]),
  );

  return (
    <div data-testid="page-verification" style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      <header className="page-header">
        <div>
          <h1 className="page-title">Stock verification</h1>
          <p className="page-context" data-testid="verification-lot-context">
            {targetLot
              ? `${lookup.facilityName(targetLot.facilityId)} · ${targetLot.lotId} · ${lookup.medicineName(targetLot.medicineId)}`
              : 'No inventory batches available to verify in this scenario'}
          </p>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center' }}>
          {targetLot && (
            <span
              className={targetLotStale ? 'status-chip status-warn' : 'status-chip status-neutral'}
              data-testid="target-lot-freshness"
            >
              {targetLotStale ? 'Count needs updating' : 'Fresh count (optional check)'}
            </span>
          )}
          <span
            className={
              hourError !== null
                ? 'status-chip status-critical'
                : draftTimingTimely
                  ? 'status-chip status-success'
                  : 'status-chip status-critical'
            }
            data-testid="cutoff-timeliness-badge"
          >
            {hourError !== null
              ? 'Invalid arrival hour'
              : cutoffAlreadyPassed
                ? `Dispatch cutoff passed (now h${scenario.asOfHour} > h${dispatchCutoffHour})`
                : draftTimingTimely
                  ? `Timely (h${parsedHour} ≤ h${dispatchCutoffHour} cutoff)`
                  : `After cutoff (h${parsedHour} > h${dispatchCutoffHour})`}
          </span>
        </div>
      </header>

      <section className="surface-card" aria-labelledby="verification-controls-heading">
        <h2 id="verification-controls-heading" style={{ marginBottom: '12px' }}>
          Simulated stock check &amp; arrival timing
        </h2>

        {!hasCandidateLots ? (
          <div className="empty-state" data-testid="verification-no-lots">
            No observed donor or clinic stock lots exist in this scenario. Switch scenarios to run a
            verification check.
          </div>
        ) : (
          <form onSubmit={handleSubmit} noValidate>
            <div className="form-row">
              {scenario.observedLots.length > 1 && (
                <div className="control-group" style={{ minWidth: '210px' }}>
                  <label htmlFor="target-lot-select">Batch to verify</label>
                  <select
                    id="target-lot-select"
                    data-testid="target-lot-select"
                    className="field-select"
                    value={targetLot?.lotId ?? ''}
                    onChange={(event) => selectVerificationLot(event.target.value, false)}
                  >
                    {scenario.observedLots.map((lot) => (
                      <option key={lot.lotId} value={lot.lotId}>
                        {lot.lotId} ({lookup.facilityName(lot.facilityId)} · {lot.observedTotalUnits} recorded)
                      </option>
                    ))}
                  </select>
                  <span className="field-hint">
                    Recorded ledger: {targetLot?.observedTotalUnits ?? 0} units
                  </span>
                </div>
              )}

              <div className="control-group">
                <label htmlFor="physical-count-input">Simulated count (units)</label>
                <input
                  id="physical-count-input"
                  data-testid="physical-count-input"
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={10000}
                  step={1}
                  className={`field-input${countError ? ' field-input-invalid' : ''}`}
                  value={countInputText}
                  onChange={(event) => setCountInputText(event.target.value)}
                  aria-invalid={Boolean(countError)}
                  aria-describedby={countError ? 'physical-count-error' : 'physical-count-hint'}
                />
                {countError ? (
                  <span id="physical-count-error" className="field-error" role="alert">
                    {countError}
                  </span>
                ) : (
                  <span id="physical-count-hint" className="field-hint">
                    Whole units (0–10,000), e.g. 80 or 50.
                  </span>
                )}
              </div>

              <div className="control-group">
                <label htmlFor="confirmation-hour-input">Confirmation arrival hour</label>
                <input
                  id="confirmation-hour-input"
                  data-testid="confirmation-hour-input"
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={scenario.horizonHours}
                  step={1}
                  className={`field-input${hourError ? ' field-input-invalid' : ''}`}
                  value={hourInputText}
                  onChange={(event) => setHourInputText(event.target.value)}
                  aria-invalid={Boolean(hourError)}
                  aria-describedby={hourError ? 'confirmation-hour-error' : 'confirmation-hour-hint'}
                />
                {hourError ? (
                  <span id="confirmation-hour-error" className="field-error" role="alert">
                    {hourError}
                  </span>
                ) : (
                  <span id="confirmation-hour-hint" className="field-hint">
                    Relative to h0; dispatch closes at h{dispatchCutoffHour}.
                  </span>
                )}
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', paddingBottom: '20px' }}>
                <button
                  type="submit"
                  className="btn btn-primary"
                  data-testid="compare-plans-button"
                  disabled={Boolean(countError || hourError)}
                >
                  {isComparisonOutdated ? 'Recalculate comparison' : 'Compare plans'}
                </button>
              </div>
            </div>
          </form>
        )}
      </section>

      <div className="equal-split">
        <section className="surface-card" aria-labelledby="current-plan-heading" data-testid="before-plan-panel">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', marginBottom: '14px' }}>
            <h2 id="current-plan-heading">Original plan (before verification)</h2>
            <span
              className={!hasCalculated ? 'status-chip status-success' : 'status-chip status-neutral'}
              data-testid="before-plan-badge"
            >
              {!hasCalculated ? 'Active plan' : 'Retained for comparison'}
            </span>
          </div>

          <dl
            style={{
              display: 'grid',
              gridTemplateColumns: '1fr auto',
              rowGap: '10px',
              columnGap: '16px',
              margin: '0 0 14px',
            }}
            className="tabular-nums"
          >
            <dt style={{ color: 'var(--ink-secondary)' }}>Confirmed stock allocated</dt>
            <dd style={{ margin: 0, fontWeight: 700 }} data-testid="before-confirmed-units">
              {preAlloc.totalAllocatedUnits} units
            </dd>
            <dt style={{ color: 'var(--ink-secondary)' }}>Remaining unmet need</dt>
            <dd style={{ margin: 0, fontWeight: 700 }} data-testid="before-unmet-units">
              {preAlloc.totalRemainingUnmetUnits} units
            </dd>
          </dl>

          <h3 style={{ marginBottom: '8px' }}>Transfers in original plan</h3>
          {preAlloc.proposals.length === 0 ? (
            <p className="field-hint" style={{ margin: 0 }}>
              No transfers allocated before verification (stale stock held).
            </p>
          ) : (
            <ul
              style={{ margin: 0, paddingLeft: '18px', display: 'flex', flexDirection: 'column', gap: '4px' }}
              className="tabular-nums"
              data-testid="before-proposals-list"
            >
              {preAlloc.proposals.map((p) => (
                <li key={p.transferId}>
                  {lookup.facilityName(p.fromFacilityId)} → {lookup.facilityName(p.toFacilityId)} (
                  <code>{p.lotId}</code>): <strong>{p.quantityUnits} units</strong> (dispatch h
                  {p.dispatchHour})
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="surface-card" aria-labelledby="after-plan-heading" data-testid="after-plan-panel">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', marginBottom: '14px', flexWrap: 'wrap' }}>
            <h2 id="after-plan-heading">Recalculated active plan (after verification)</h2>
            {hasCalculated && (
              <span
                className={
                  isComparisonOutdated ? 'status-chip status-warn' : 'status-chip status-success'
                }
                data-testid="after-plan-badge"
              >
                {isComparisonOutdated ? 'Outdated — recalculate' : 'Active plan'}
              </span>
            )}
          </div>

          {!hasCalculated ? (
            <div className="empty-state" data-testid="after-plan-empty">
              Run comparison to calculate how the simulated count and arrival hour change confirmed
              allocations, transfer eligibility, and remaining unmet need.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              {isComparisonOutdated && (
                <div className="notice-inline notice-warn" data-testid="comparison-outdated-notice">
                  Inputs changed since the last calculation (showing snapshot for{' '}
                  <span className="tabular-nums">
                    {appliedSnapshot.physicalCount} units at h{appliedSnapshot.confirmationHour}
                  </span>
                  ). Select <strong>Recalculate comparison</strong> to apply the edited values.
                </div>
              )}

              <dl
                style={{
                  display: 'grid',
                  gridTemplateColumns: '1fr auto',
                  rowGap: '10px',
                  columnGap: '16px',
                  margin: 0,
                }}
                className="tabular-nums"
              >
                <dt style={{ color: 'var(--ink-secondary)' }}>Confirmed stock allocated</dt>
                <dd style={{ margin: 0, fontWeight: 700 }} data-testid="after-confirmed-units">
                  {postAlloc.totalAllocatedUnits} units{' '}
                  <span className="field-hint">
                    ({allocatedDelta >= 0 ? `+${allocatedDelta}` : allocatedDelta})
                  </span>
                </dd>

                <dt style={{ color: 'var(--ink-secondary)' }}>Remaining unmet need</dt>
                <dd style={{ margin: 0, fontWeight: 700 }} data-testid="after-unmet-units">
                  {postAlloc.totalRemainingUnmetUnits} units{' '}
                  <span className="field-hint">
                    ({unmetDelta > 0 ? `+${unmetDelta}` : unmetDelta})
                  </span>
                </dd>
              </dl>

              <p style={{ margin: 0, fontSize: '14px' }} data-testid="after-plan-explanation">
                {buildComparisonExplanation()}
              </p>

              <div>
                <h3 style={{ marginBottom: '6px' }}>Recalculated transfers</h3>
                {postAlloc.proposals.length === 0 ? (
                  <p className="field-hint" style={{ margin: 0 }}>
                    No eligible transfers after verification.
                  </p>
                ) : (
                  <ul
                    style={{
                      margin: 0,
                      paddingLeft: '18px',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '4px',
                    }}
                    className="tabular-nums"
                    data-testid="after-proposals-list"
                  >
                    {postAlloc.proposals.map((p) => {
                      const key = `${p.fromFacilityId}->${p.toFacilityId}:${p.lotId}`;
                      const prev = preProposalsByKey.get(key);
                      return (
                        <li key={p.transferId}>
                          {lookup.facilityName(p.fromFacilityId)} →{' '}
                          {lookup.facilityName(p.toFacilityId)} (<code>{p.lotId}</code>):{' '}
                          <strong>{p.quantityUnits} units</strong>
                          {!prev ? ' (added after check)' : ''}
                        </li>
                      );
                    })}
                    {preAlloc.proposals
                      .filter(
                        (p) =>
                          !postProposalsByKey.has(
                            `${p.fromFacilityId}->${p.toFacilityId}:${p.lotId}`,
                          ),
                      )
                      .map((removed) => (
                        <li key={`removed-${removed.transferId}`} style={{ color: 'var(--ink-secondary)' }}>
                          {lookup.facilityName(removed.fromFacilityId)} →{' '}
                          {lookup.facilityName(removed.toFacilityId)} (<code>{removed.lotId}</code>):
                          replaced (0 units)
                        </li>
                      ))}
                  </ul>
                )}
              </div>

              {verification.reasons.length > 0 && (
                <details className="disclosure-box" data-testid="verification-reasons-disclosure">
                  <summary className="disclosure-summary">
                    Technical verification log ({verification.reasons.length})
                  </summary>
                  <div className="disclosure-content">
                    <ul style={{ margin: 0, paddingLeft: '18px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                      {verification.reasons.map((reason, idx) => (
                        <li key={`${reason.code}-${idx}`}>
                          <strong>{formatReasonPlainLabel(reason.code)}</strong>{' '}
                          (<code>{reason.code}</code>): {reason.summary}
                          <div className="field-hint tabular-nums">
                            Evidence: {formatEvidencePairs(reason.evidence)}
                          </div>
                        </li>
                      ))}
                    </ul>
                  </div>
                </details>
              )}
            </div>
          )}
        </section>
      </div>

      <section className="surface-card" aria-labelledby="ranked-checks-heading">
        <h2 id="ranked-checks-heading" style={{ marginBottom: '12px' }}>
          Prioritized stock checks (before dispatch cutoff h{dispatchCutoffHour})
        </h2>

        {verification.rankedChecks.length === 0 ? (
          <div className="empty-state" data-testid="ranked-checks-empty">
            No timely stock checks with positive decision swing remain.
          </div>
        ) : (
          <div
            className="table-scroll-region"
            tabIndex={0}
            role="region"
            aria-label="Prioritized stock verification checks"
          >
            <table className="data-table" data-testid="ranked-checks-table">
              <thead>
                <tr>
                  <th scope="col">Rank</th>
                  <th scope="col">Batch</th>
                  <th scope="col">Donor</th>
                  <th scope="col">Recorded</th>
                  <th scope="col">Plausible range</th>
                  <th scope="col">Allocation swing</th>
                  <th scope="col">Expected check</th>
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
                    <td>{lookup.facilityName(check.donorFacilityId)}</td>
                    <td className="tabular-nums">{check.observedTotalUnits}</td>
                    <td className="tabular-nums">
                      {check.plausibleLowUnits}–{check.plausibleHighUnits}
                    </td>
                    <td className="tabular-nums">
                      <strong>{check.decisionSwingUnits} units</strong> ({check.lowAllocatedUnits} →{' '}
                      {check.highAllocatedUnits})
                    </td>
                    <td className="tabular-nums">h {check.expectedConfirmationHour}</td>
                    <td>
                      <span
                        className={
                          check.timely ? 'status-chip status-success' : 'status-chip status-critical'
                        }
                      >
                        {check.timely ? 'Timely' : 'Arrives after cutoff'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {verification.excludedChecks.length > 0 && (
          <details className="disclosure-box" style={{ marginTop: '14px' }}>
            <summary className="disclosure-summary">
              Excluded checks ({verification.excludedChecks.length})
            </summary>
            <div className="disclosure-content">
              <ul style={{ margin: 0, paddingLeft: '18px', display: 'flex', flexDirection: 'column', gap: '8px' }} data-testid="excluded-checks-list">
                {verification.excludedChecks.map((item) => (
                  <li key={item.lotId}>
                    <strong>{formatReasonPlainLabel(item.reason.code)}</strong> — Batch{' '}
                    <code>{item.lotId}</code> ({lookup.facilityName(item.donorFacilityId)}, swing{' '}
                    {item.decisionSwingUnits} units): {item.reason.summary}{' '}
                    <span className="field-hint">(<code>{item.reason.code}</code>)</span>
                  </li>
                ))}
              </ul>
            </div>
          </details>
        )}
      </section>
    </div>
  );
}
