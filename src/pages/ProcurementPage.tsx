import { useSimulation } from '../state/simulationStore';
import {
  createNameLookup,
  formatEvidencePairs,
  formatReasonPlainLabel,
} from '../utils/presentation';

export function ProcurementPage() {
  const { dashboardState, navigate, selectedPairKey } = useSimulation();
  const { scenario, procurementPlans } = dashboardState;
  const lookup = createNameLookup(scenario.facilities, scenario.medicines);

  const [preferredFacId, preferredMedId] = selectedPairKey.split('::');
  const orderedPlans = [...procurementPlans].sort((a, b) => {
    const aSelected = a.facilityId === preferredFacId && a.medicineId === preferredMedId ? 0 : 1;
    const bSelected = b.facilityId === preferredFacId && b.medicineId === preferredMedId ? 0 : 1;
    if (aSelected !== bSelected) {
      return aSelected - bSelected;
    }
    return (a.firstShortageHour ?? scenario.horizonHours) - (b.firstShortageHour ?? scenario.horizonHours);
  });

  return (
    <div data-testid="page-procurement" style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      <header className="page-header">
        <div>
          <h1 className="page-title">Procurement planning</h1>
          <p className="page-context">
            Compare shortage onset against replenishment arrival timing. Later deliveries do not
            remove earlier unmet need.
          </p>
        </div>
      </header>

      {orderedPlans.length === 0 ? (
        <section className="surface-card" aria-label="No procurement required">
          <div className="empty-state" data-testid="procurement-empty-state">
            No expedited procurement is recommended because no facility experiences a shortage within
            the <span className="tabular-nums">{scenario.horizonHours}</span>-hour horizon.
          </div>
        </section>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }} data-testid="procurement-panel">
          {orderedPlans.map((plan) => {
            const facName = lookup.facilityName(plan.facilityId);
            const medName = lookup.medicineName(plan.medicineId);
            const hasValidEta = Number.isFinite(plan.etaHour) && plan.etaHour >= 0;
            const shortageHour = plan.firstShortageHour;
            const maxTimelineHour = Math.max(
              scenario.horizonHours,
              hasValidEta ? plan.etaHour : 0,
              shortageHour ?? 0,
              1,
            );

            const shortagePct =
              shortageHour !== null ? Math.min(92, Math.max(8, (shortageHour / maxTimelineHour) * 100)) : 50;
            const etaPct = hasValidEta
              ? Math.min(94, Math.max(shortagePct + 8, (plan.etaHour / maxTimelineHour) * 100))
              : 90;

            return (
              <section
                key={`${plan.facilityId}::${plan.medicineId}`}
                className="surface-card"
                aria-labelledby={`proc-heading-${plan.facilityId}-${plan.medicineId}`}
              >
                <div
                  style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: '10px',
                    marginBottom: '16px',
                  }}
                >
                  <h2 id={`proc-heading-${plan.facilityId}-${plan.medicineId}`}>
                    Facility: {facName} · Medicine: {medName}
                  </h2>

                  {!hasValidEta ? (
                    <span className="status-chip status-warn">Lead time missing</span>
                  ) : shortageHour === null ? (
                    <span className="status-chip status-success">No shortage remaining</span>
                  ) : plan.isLateProcurement ? (
                    <span className="status-chip status-critical" data-testid="late-procurement-badge">
                      Arrives after shortage starts
                    </span>
                  ) : (
                    <span className="status-chip status-success">Arrives before shortage</span>
                  )}
                </div>

                {/* Timing-first timeline bar */}
                <div
                  style={{
                    padding: '16px',
                    backgroundColor: 'var(--bg-canvas)',
                    border: '1px solid var(--border-divider)',
                    borderRadius: 'var(--radius-sm)',
                    marginBottom: '16px',
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      fontSize: '13px',
                      marginBottom: '8px',
                      gap: '12px',
                      flexWrap: 'wrap',
                    }}
                    className="tabular-nums"
                  >
                    <span>Origin: h0</span>
                    {shortageHour !== null && (
                      <strong style={{ color: 'var(--status-critical-ink)' }}>
                        Shortage: h{shortageHour}
                      </strong>
                    )}
                    <strong data-testid="procurement-eta-hour">
                      {hasValidEta ? `Arrival: Hour ${plan.etaHour}` : 'Arrival: Lead time unavailable'}
                    </strong>
                  </div>

                  <div
                    style={{
                      position: 'relative',
                      height: '18px',
                      backgroundColor: 'var(--bg-sidebar)',
                      borderRadius: 'var(--radius-sm)',
                      border: '1px solid var(--border-divider)',
                      overflow: 'hidden',
                    }}
                    aria-hidden="true"
                  >
                    {plan.isLateProcurement && shortageHour !== null && hasValidEta && (
                      <div
                        style={{
                          position: 'absolute',
                          left: `${shortagePct}%`,
                          width: `${Math.max(4, etaPct - shortagePct)}%`,
                          top: 0,
                          bottom: 0,
                          backgroundColor: 'var(--status-warn-border)',
                        }}
                      />
                    )}
                  </div>

                  {plan.isLateProcurement && plan.bridgeGapUnits > 0 ? (
                    <p
                      className="notice-inline notice-warn"
                      style={{ margin: '12px 0 0' }}
                      data-testid="late-procurement-warning"
                    >
                      Replenishment arrives at hour <span className="tabular-nums">{plan.etaHour}</span>,{' '}
                      <span className="tabular-nums">
                        {plan.etaHour - (shortageHour ?? 0)}
                      </span>{' '}
                      hours after shortage onset. A later delivery never retroactively erases earlier
                      unmet demand (<strong className="tabular-nums">{plan.bridgeGapUnits} units</strong>{' '}
                      gap before arrival).
                    </p>
                  ) : !hasValidEta ? (
                    <p className="notice-inline notice-warn" style={{ margin: '12px 0 0' }}>
                      Supplier lead time is unavailable; arrival timing cannot be projected.
                    </p>
                  ) : null}
                </div>

                <div
                  style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: '14px',
                    marginBottom: '14px',
                  }}
                >
                  <div className="tabular-nums">
                    <div className="field-hint">Recommended order (computed by engine)</div>
                    <strong style={{ fontSize: '20px' }} data-testid="recommended-order-units">
                      {plan.recommendedOrderUnits} units
                    </strong>
                    {plan.recommendedOrderUnits === 0 && (
                      <span className="field-hint" style={{ marginLeft: '8px' }}>
                        (No post-arrival unmet demand remains within the horizon)
                      </span>
                    )}
                  </div>

                  <div className="tabular-nums">
                    <div className="field-hint">Gap before delivery</div>
                    <strong style={{ fontSize: '18px' }} data-testid="procurement-bridge-gap">
                      {plan.bridgeGapUnits} units
                    </strong>
                  </div>

                  {plan.bridgeGapUnits > 0 && (
                    <button
                      type="button"
                      className="btn btn-subtle"
                      data-testid="procurement-to-transfers"
                      aria-label={`Review transfers for earlier gap (${facName} ${medName})`}
                      onClick={() => navigate('transfers')}
                    >
                      Review transfers for earlier gap →
                    </button>
                  )}
                </div>

                <details className="disclosure-box" data-testid="order-calculation-disclosure">
                  <summary className="disclosure-summary">Order calculation</summary>
                  <div className="disclosure-content">
                    <dl
                      style={{
                        display: 'grid',
                        gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
                        gap: '12px',
                        margin: '0 0 12px',
                      }}
                      className="tabular-nums"
                    >
                      <div>
                        <dt className="field-hint">First shortage hour</dt>
                        <dd style={{ margin: '2px 0 0', fontWeight: 600 }}>
                          {shortageHour !== null ? `Hour ${shortageHour}` : 'None'}
                        </dd>
                      </div>
                      <div>
                        <dt className="field-hint">Replenishment arrival</dt>
                        <dd style={{ margin: '2px 0 0', fontWeight: 600 }}>
                          {hasValidEta ? `Hour ${plan.etaHour}` : 'Missing lead time'}
                        </dd>
                      </div>
                      <div>
                        <dt className="field-hint">Gap before arrival</dt>
                        <dd style={{ margin: '2px 0 0', fontWeight: 600 }}>
                          {plan.bridgeGapUnits} units
                        </dd>
                      </div>
                      <div>
                        <dt className="field-hint">Need from arrival onward</dt>
                        <dd style={{ margin: '2px 0 0', fontWeight: 600 }}>
                          {plan.postEtaDemandUnits} units
                        </dd>
                      </div>
                    </dl>

                    {plan.reasons.length > 0 && (
                      <ul style={{ margin: 0, paddingLeft: '18px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                        {plan.reasons.map((reason, idx) => (
                          <li key={`${reason.code}-${idx}`}>
                            <strong>{formatReasonPlainLabel(reason.code)}</strong> (
                            <code>{reason.code}</code>): {reason.summary}
                            <div className="field-hint tabular-nums">
                              Evidence: {formatEvidencePairs(reason.evidence)}
                            </div>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </details>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
