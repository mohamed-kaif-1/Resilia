import type { AllocationResult } from '../domain/allocation';
import type { ProcurementPlanResult } from '../domain/procurement';
import type { DecisionReason, Facility, Medicine } from '../domain/types';

export interface TransferProcurementPanelProps {
  readonly activeAllocation: AllocationResult;
  readonly procurementPlans: readonly ProcurementPlanResult[];
  readonly verificationReasons: readonly DecisionReason[];
  readonly facilities: readonly Facility[];
  readonly medicines: readonly Medicine[];
}

function formatEvidence(reason: DecisionReason): string {
  return Object.entries(reason.evidence)
    .map(([key, val]) => `${key}=${String(val)}`)
    .join(', ');
}

export function TransferProcurementPanel({
  activeAllocation,
  procurementPlans,
  verificationReasons,
  facilities,
  medicines,
}: TransferProcurementPanelProps) {
  const facilityMap = new Map(facilities.map((f) => [f.facilityId, f.name]));
  const medicineMap = new Map(medicines.map((m) => [m.medicineId, m.name]));

  let donorBSupplied = 0;
  let donorCSupplied = 0;
  for (const proposal of activeAllocation.proposals) {
    if (proposal.fromFacilityId === 'B') {
      donorBSupplied += proposal.quantityUnits;
    } else if (proposal.fromFacilityId === 'C') {
      donorCSupplied += proposal.quantityUnits;
    }
  }

  const remainingBridgeGap = activeAllocation.totalRemainingUnmetUnits;
  const requestReasons = activeAllocation.requestSummaries.flatMap((summary) => summary.reasons);

  return (
    <section className="panel-card" aria-labelledby="transfer-procurement-heading">
      <div className="panel-header">
        <div>
          <h2 id="transfer-procurement-heading">
            Proposed Transfers, Reason Codes &amp; Procurement
          </h2>
          <p className="panel-subtitle">
            Simulated Decision Support — Inert lot-specific recommendations and expedited
            procurement guidance.
          </p>
        </div>
        <span className="status-chip status-neutral tabular-nums">
          Total Allocated: {activeAllocation.totalAllocatedUnits} units
        </span>
      </div>

      <div className="kpi-grid">
        <div className="kpi-card">
          <span className="kpi-label">Donor B Supplied</span>
          <strong className="kpi-value tabular-nums" data-testid="donor-b-supplied">
            {donorBSupplied} units
          </strong>
          <span className="kpi-meta">Primary donor allocation</span>
        </div>

        <div className="kpi-card">
          <span className="kpi-label">Donor C Supplied</span>
          <strong className="kpi-value tabular-nums" data-testid="donor-c-supplied">
            {donorCSupplied} units
          </strong>
          <span className="kpi-meta">Alternate confirmed donor</span>
        </div>

        <div className="kpi-card">
          <span className="kpi-label">Total Transfers Proposed</span>
          <strong className="kpi-value tabular-nums" data-testid="total-transfers-supplied">
            {activeAllocation.totalAllocatedUnits} units
          </strong>
          <span className="kpi-meta">
            {activeAllocation.proposals.length} lot-specific{' '}
            {activeAllocation.proposals.length === 1 ? 'proposal' : 'proposals'}
          </span>
        </div>

        <div className="kpi-card">
          <span className="kpi-label">Remaining Bridge Gap</span>
          <strong
            className={`kpi-value tabular-nums ${
              remainingBridgeGap > 0 ? 'text-critical' : 'text-success'
            }`}
            data-testid="remaining-bridge-gap"
          >
            {remainingBridgeGap} units
          </strong>
          <span className="kpi-meta">Unmet bridge demand before procurement ETA</span>
        </div>
      </div>

      <div className="subsection">
        <h3>Proposed Lot-Specific Transfers</h3>
        {activeAllocation.proposals.length === 0 ? (
          <div className="empty-state" data-testid="proposals-empty-state">
            No feasible transfers proposed under current availability, cutoff, and reserve rules.
          </div>
        ) : (
          <div
            className="table-scroll-region"
            tabIndex={0}
            role="region"
            aria-label="Proposed lot-specific transfers table"
          >
            <table className="data-table" data-testid="proposals-table">
              <thead>
                <tr>
                  <th scope="col">Transfer</th>
                  <th scope="col">Lot ID</th>
                  <th scope="col">From → To</th>
                  <th scope="col">Route</th>
                  <th scope="col">Dispatch</th>
                  <th scope="col">Arrival</th>
                  <th scope="col">Quantity</th>
                  <th scope="col">Lot Expiry</th>
                  <th scope="col">Verification</th>
                </tr>
              </thead>
              <tbody>
                {activeAllocation.proposals.map((proposal) => (
                  <tr key={proposal.transferId}>
                    <td>
                      <code>{proposal.transferId}</code>
                    </td>
                    <td>
                      <code>{proposal.lotId}</code>
                    </td>
                    <td>
                      {facilityMap.get(proposal.fromFacilityId) ?? proposal.fromFacilityId} →{' '}
                      {facilityMap.get(proposal.toFacilityId) ?? proposal.toFacilityId}
                    </td>
                    <td>
                      <code>{proposal.routeId}</code>
                    </td>
                    <td className="tabular-nums">h {proposal.dispatchHour}</td>
                    <td className="tabular-nums">h {proposal.arrivalHour}</td>
                    <td className="tabular-nums">
                      <strong>{proposal.quantityUnits} units</strong>
                    </td>
                    <td className="tabular-nums">h {proposal.expiryHour}</td>
                    <td>
                      <span
                        className={
                          proposal.confirmed ? 'status-chip status-success' : 'status-chip status-warn'
                        }
                      >
                        {proposal.confirmed ? 'Confirmed' : 'Unconfirmed'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {(activeAllocation.rejectedOptions.length > 0 ||
        requestReasons.length > 0 ||
        verificationReasons.length > 0) && (
        <div className="subsection">
          <h3>Rejected Options &amp; Typed Decision Reasons</h3>
          <ul className="reason-list" data-testid="decision-reasons-list">
            {activeAllocation.rejectedOptions.map((rejected) =>
              rejected.reasons.map((reason, idx) => (
                <li
                  key={`${rejected.requestId}-${rejected.lotId}-${reason.code}-${idx}`}
                  className={`reason-item reason-${reason.severity}`}
                >
                  <div className="reason-header">
                    <code>{reason.code}</code>
                    <span>
                      Rejected Lot <code>{rejected.lotId}</code> (Donor {rejected.donorFacilityId}
                      {rejected.routeId ? ` via ${rejected.routeId}` : ''})
                    </span>
                  </div>
                  <p>{reason.summary}</p>
                  <p className="reason-evidence tabular-nums">Evidence: {formatEvidence(reason)}</p>
                </li>
              )),
            )}

            {requestReasons.map((reason, idx) => (
              <li
                key={`req-${reason.code}-${idx}`}
                className={`reason-item reason-${reason.severity}`}
              >
                <div className="reason-header">
                  <code>{reason.code}</code>
                  <span>Request Outcome</span>
                </div>
                <p>{reason.summary}</p>
                <p className="reason-evidence tabular-nums">Evidence: {formatEvidence(reason)}</p>
              </li>
            ))}

            {verificationReasons.map((reason, idx) => (
              <li
                key={`ver-${reason.code}-${idx}`}
                className={`reason-item reason-${reason.severity}`}
              >
                <div className="reason-header">
                  <code>{reason.code}</code>
                  <span>Verification Log</span>
                </div>
                <p>{reason.summary}</p>
                <p className="reason-evidence tabular-nums">Evidence: {formatEvidence(reason)}</p>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="subsection">
        <h3>Expedited Procurement Recommendation</h3>
        {procurementPlans.length === 0 ? (
          <div className="empty-state" data-testid="procurement-empty-state">
            No expedited procurement required — no stockout occurs within the simulation horizon.
          </div>
        ) : (
          <div className="procurement-list" data-testid="procurement-panel">
            {procurementPlans.map((plan) => {
              const facilityName = facilityMap.get(plan.facilityId) ?? plan.facilityId;
              const medicineName = medicineMap.get(plan.medicineId) ?? plan.medicineId;
              return (
                <div
                  key={`${plan.facilityId}::${plan.medicineId}`}
                  className="procurement-card"
                >
                  <div className="procurement-card-header">
                    <strong>
                      {facilityName} · {medicineName}
                    </strong>
                    {plan.isLateProcurement && (
                      <span className="status-chip status-critical" data-testid="late-procurement-badge">
                        LATE_PROCUREMENT
                      </span>
                    )}
                  </div>

                  <dl className="procurement-metrics tabular-nums">
                    <div>
                      <dt>Recommended Order</dt>
                      <dd data-testid="recommended-order-units">
                        {plan.recommendedOrderUnits} units
                      </dd>
                    </div>
                    <div>
                      <dt>Order ETA</dt>
                      <dd data-testid="procurement-eta-hour">Hour {plan.etaHour}</dd>
                    </div>
                    <div>
                      <dt>Pre-ETA Bridge Gap</dt>
                      <dd data-testid="procurement-bridge-gap">{plan.bridgeGapUnits} units</dd>
                    </div>
                    <div>
                      <dt>Post-ETA Demand</dt>
                      <dd data-testid="procurement-post-eta-demand">
                        {plan.postEtaDemandUnits} units
                      </dd>
                    </div>
                  </dl>

                  {plan.isLateProcurement && (
                    <div className="warning-callout" role="note" data-testid="late-procurement-warning">
                      <strong>LATE_PROCUREMENT:</strong> Order ETA (hour {plan.etaHour}) arrives
                      after first unmet demand (hour {plan.firstShortageHour}). Late procurement
                      deliveries never retroactively erase earlier unmet demand (
                      {plan.bridgeGapUnits} bridge gap units remain exposed before ETA).
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
