import { Fragment, useState } from 'react';
import { useSimulation } from '../state/simulationStore';
import {
  createNameLookup,
  formatEvidencePairs,
  formatReasonPlainLabel,
} from '../utils/presentation';

export function TransfersPage() {
  const { dashboardState, hasCalculated, appliedSnapshot } = useSimulation();
  const { scenario, activeAllocation, verification } = dashboardState;
  const lookup = createNameLookup(scenario.facilities, scenario.medicines);
  const routeById = new Map(scenario.routes.map((r) => [r.routeId, r]));

  const [toggledIds, setToggledIds] = useState<ReadonlySet<string>>(() => new Set());

  const firstProposalId = activeAllocation.proposals[0]?.transferId ?? null;
  const isRowExpanded = (transferId: string): boolean =>
    transferId === firstProposalId ? !toggledIds.has(transferId) : toggledIds.has(transferId);

  const toggleRow = (transferId: string) => {
    setToggledIds((prev) => {
      const next = new Set(prev);
      if (next.has(transferId)) {
        next.delete(transferId);
      } else {
        next.add(transferId);
      }
      return next;
    });
  };

  // Route utilization across active proposals
  const usedByRoute = new Map<string, number>();
  for (const proposal of activeAllocation.proposals) {
    usedByRoute.set(
      proposal.routeId,
      (usedByRoute.get(proposal.routeId) ?? 0) + proposal.quantityUnits,
    );
  }

  const requestReasons = activeAllocation.requestSummaries.flatMap((summary) => summary.reasons);
  const totalRejectedCount =
    activeAllocation.rejectedOptions.length +
    requestReasons.length +
    verification.reasons.length;

  return (
    <div data-testid="page-transfers" style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      <header className="page-header">
        <div>
          <h1 className="page-title">Transfer proposals</h1>
          <p className="page-context tabular-nums">
            {activeAllocation.totalAllocatedUnits} units proposed ·{' '}
            {activeAllocation.totalRemainingUnmetUnits} units remaining unmet need
            {hasCalculated && appliedSnapshot.targetLotId
              ? appliedSnapshot.confirmationHour > scenario.asOfHour
                ? ` · Hypothetical future plan from h${scenario.asOfHour} (if ${appliedSnapshot.targetLotId} confirms ${appliedSnapshot.physicalCount} units at h${appliedSnapshot.confirmationHour})`
                : ` · Updated after ${appliedSnapshot.targetLotId} check (${appliedSnapshot.physicalCount} units at h${appliedSnapshot.confirmationHour})`
              : ' · Original pre-verification snapshot'}
          </p>
        </div>
        <span className="page-header-note">Proposals are simulated</span>
      </header>

      <section className="surface-card" aria-labelledby="proposals-list-heading">
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '12px',
            marginBottom: '14px',
            flexWrap: 'wrap',
          }}
        >
          <h2 id="proposals-list-heading">Proposed transfers</h2>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center' }}>
            <span
              className={hasCalculated ? 'status-chip status-success' : 'status-chip status-warn'}
              data-testid="transfers-plan-mode"
            >
              {hasCalculated
                ? 'Recalculated active plan (after verification)'
                : 'Original plan (before verification)'}
            </span>
            <span
              className="status-chip status-neutral tabular-nums"
              data-testid="total-transfers-supplied"
            >
              {activeAllocation.totalAllocatedUnits} units total
            </span>
          </div>
        </div>

        {activeAllocation.proposals.length === 0 ? (
          <div className="empty-state" data-testid="proposals-empty-state">
            No feasible transfers are proposed under the current verification state, donor reserve
            floors, and route constraints.
          </div>
        ) : (
          <div
            className="table-scroll-region"
            tabIndex={0}
            role="region"
            aria-label="Proposed transfer list"
          >
            <table className="data-table" data-testid="proposals-table">
              <thead>
                <tr>
                  <th scope="col">ID</th>
                  <th scope="col">Route</th>
                  <th scope="col">Medicine</th>
                  <th scope="col">Units</th>
                  <th scope="col">Status</th>
                </tr>
              </thead>
              <tbody>
                {activeAllocation.proposals.map((proposal) => {
                  const expanded = isRowExpanded(proposal.transferId);
                  const route = routeById.get(proposal.routeId);
                  const travelHours =
                    route?.travelHours ?? Math.max(0, proposal.arrivalHour - proposal.dispatchHour);
                  const routeCap = route?.capacityUnits ?? proposal.quantityUnits;
                  const routeUsed = usedByRoute.get(proposal.routeId) ?? proposal.quantityUnits;
                  const fromName = lookup.facilityName(proposal.fromFacilityId);
                  const toName = lookup.facilityName(proposal.toFacilityId);
                  const medName = lookup.medicineName(proposal.medicineId);
                  const detailRowId = `transfer-detail-${proposal.transferId}`;

                  return (
                    <Fragment key={proposal.transferId}>
                      <tr className={expanded ? 'row-highlight' : undefined}>
                        <td>
                          <button
                            type="button"
                            className="btn-link-inline"
                            style={{ textDecoration: 'none', color: 'var(--ink-primary)' }}
                            aria-expanded={expanded}
                            aria-controls={detailRowId}
                            data-testid={`toggle-transfer-${proposal.transferId}`}
                            onClick={() => toggleRow(proposal.transferId)}
                          >
                            <span aria-hidden="true">{expanded ? '▾' : '▸'}</span>{' '}
                            <code>{proposal.transferId}</code>
                          </button>
                        </td>
                        <td>
                          {fromName} to {toName}
                        </td>
                        <td>{medName}</td>
                        <td className="tabular-nums">
                          <strong>{proposal.quantityUnits}</strong>
                        </td>
                        <td>
                          <span
                            className={
                              proposal.confirmed
                                ? 'status-chip status-success'
                                : 'status-chip status-warn'
                            }
                          >
                            {proposal.confirmed ? 'Proposed (confirmed)' : 'Unconfirmed'}
                          </span>
                        </td>
                      </tr>
                      {expanded && (
                        <tr id={detailRowId} data-testid={`transfer-details-${proposal.transferId}`}>
                          <td colSpan={5} style={{ backgroundColor: 'var(--bg-canvas)', padding: '16px' }}>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                              <div
                                role="group"
                                style={{
                                  display: 'flex',
                                  flexWrap: 'wrap',
                                  alignItems: 'center',
                                  gap: '12px',
                                  padding: '10px 14px',
                                  backgroundColor: 'var(--bg-surface)',
                                  border: '1px solid var(--border-divider)',
                                  borderRadius: 'var(--radius-sm)',
                                }}
                                aria-label={`Route schematic from ${fromName} to ${toName}`}
                              >
                                <strong>{fromName}</strong>
                                <span
                                  style={{
                                    flex: '1 1 120px',
                                    borderBottom: '1.5px solid var(--accent-primary)',
                                    textAlign: 'center',
                                    fontSize: '12px',
                                    color: 'var(--ink-secondary)',
                                    paddingBottom: '2px',
                                  }}
                                  className="tabular-nums"
                                >
                                  {travelHours}h via {proposal.routeId} →
                                </span>
                                <strong>{toName}</strong>
                              </div>

                              <dl
                                style={{
                                  display: 'grid',
                                  gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))',
                                  gap: '10px',
                                  margin: 0,
                                }}
                                className="tabular-nums"
                              >
                                <div>
                                  <dt className="field-hint">Departure</dt>
                                  <dd style={{ margin: '2px 0 0', fontWeight: 600 }}>
                                    h {proposal.dispatchHour}
                                  </dd>
                                </div>
                                <div>
                                  <dt className="field-hint">Duration</dt>
                                  <dd style={{ margin: '2px 0 0', fontWeight: 600 }}>
                                    {travelHours} hours
                                  </dd>
                                </div>
                                <div>
                                  <dt className="field-hint">Arrival</dt>
                                  <dd style={{ margin: '2px 0 0', fontWeight: 600 }}>
                                    h {proposal.arrivalHour}
                                  </dd>
                                </div>
                                <div>
                                  <dt className="field-hint">Batch &amp; expiry</dt>
                                  <dd style={{ margin: '2px 0 0', fontWeight: 600 }}>
                                    <code>{proposal.lotId}</code> (exp h{proposal.expiryHour})
                                  </dd>
                                </div>
                                <div>
                                  <dt className="field-hint">Route capacity</dt>
                                  <dd style={{ margin: '2px 0 0', fontWeight: 600 }}>
                                    {routeUsed} / {routeCap} units
                                  </dd>
                                </div>
                              </dl>

                              <p style={{ margin: 0, fontSize: '14px', color: 'var(--ink-secondary)' }}>
                                <strong>Why proposed:</strong>{' '}
                                {proposal.confirmed
                                  ? hasCalculated && proposal.dispatchHour > scenario.asOfHour
                                    ? `Hypothetical dispatch scheduled at h${proposal.dispatchHour} once simulated verification completes at h${proposal.dispatchHour}, satisfying donor reserve protection, route storage compatibility, and post-arrival shelf-life checks.`
                                    : 'Confirmed stock satisfies donor reserve protection, route storage compatibility, and post-arrival shelf-life checks.'
                                  : 'Pending verification.'}
                              </p>
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <details className="disclosure-box" data-testid="rejected-alternatives-disclosure">
        <summary className="disclosure-summary">
          Rejected alternatives &amp; decision constraints ({totalRejectedCount})
        </summary>
        <div className="disclosure-content">
          {totalRejectedCount === 0 ? (
            <p className="field-hint" style={{ margin: 0 }}>
              No donor batches or routes were rejected in this scenario.
            </p>
          ) : (
            <ul
              style={{
                margin: 0,
                paddingLeft: '18px',
                display: 'flex',
                flexDirection: 'column',
                gap: '12px',
              }}
              data-testid="decision-reasons-list"
            >
              {activeAllocation.rejectedOptions.map((rejected) =>
                rejected.reasons.map((reason, idx) => (
                  <li key={`${rejected.requestId}-${rejected.lotId}-${reason.code}-${idx}`}>
                    <div>
                      <strong>{formatReasonPlainLabel(reason.code)}</strong> — Batch{' '}
                      <code>{rejected.lotId}</code> ({lookup.facilityName(rejected.donorFacilityId)}
                      {rejected.routeId ? ` via ${rejected.routeId}` : ''}): {reason.summary}
                    </div>
                    <details style={{ marginTop: '4px' }}>
                      <summary className="field-hint" style={{ cursor: 'pointer' }}>
                        Technical reason &amp; evidence (<code>{reason.code}</code>)
                      </summary>
                      <div className="field-hint tabular-nums" style={{ marginTop: '4px' }}>
                        {formatEvidencePairs(reason.evidence)}
                      </div>
                    </details>
                  </li>
                )),
              )}

              {requestReasons.map((reason, idx) => (
                <li key={`req-${reason.code}-${idx}`}>
                  <div>
                    <strong>{formatReasonPlainLabel(reason.code)}</strong> — Request outcome:{' '}
                    {reason.summary}
                  </div>
                  <details style={{ marginTop: '4px' }}>
                    <summary className="field-hint" style={{ cursor: 'pointer' }}>
                      Technical reason &amp; evidence (<code>{reason.code}</code>)
                    </summary>
                    <div className="field-hint tabular-nums" style={{ marginTop: '4px' }}>
                      {formatEvidencePairs(reason.evidence)}
                    </div>
                  </details>
                </li>
              ))}

              {verification.reasons.map((reason, idx) => (
                <li key={`ver-${reason.code}-${idx}`}>
                  <div>
                    <strong>{formatReasonPlainLabel(reason.code)}</strong> — Verification:{' '}
                    {reason.summary}
                  </div>
                  <details style={{ marginTop: '4px' }}>
                    <summary className="field-hint" style={{ cursor: 'pointer' }}>
                      Technical reason &amp; evidence (<code>{reason.code}</code>)
                    </summary>
                    <div className="field-hint tabular-nums" style={{ marginTop: '4px' }}>
                      {formatEvidencePairs(reason.evidence)}
                    </div>
                  </details>
                </li>
              ))}
            </ul>
          )}
        </div>
      </details>
    </div>
  );
}
