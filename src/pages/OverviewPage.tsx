import { useSimulation } from '../state/simulationStore';
import { routeHref } from '../state/router';
import { facilityMedicineKey } from '../domain/types';
import { createNameLookup, derivePrimaryShortageCase } from '../utils/presentation';

export function OverviewPage() {
  const {
    dashboardState,
    selectedPairKey,
    selectPairKey,
    navigate,
    selectVerificationLot,
    hasCalculated,
  } = useSimulation();

  const { scenario, baseline, verification, activeAllocation, procurementPlans, simulation } =
    dashboardState;

  const lookup = createNameLookup(scenario.facilities, scenario.medicines);
  const primary = derivePrimaryShortageCase(dashboardState, selectedPairKey);
  const shortagePairs = baseline.byFacilityMedicine.filter((p) => p.firstShortageHour !== null);
  const dispatchCutoffHour = scenario.dispatchCutoffHour ?? scenario.horizonHours;

  // Determine the single clearest next action from actual engine state
  const topCheck = verification.rankedChecks[0] ?? null;
  let nextActionText: string;
  let nextActionLabel: string;
  let onNextAction: () => void;

  if (primary.firstShortageHour === null) {
    nextActionText = `No shortage is projected within the ${scenario.horizonHours}-hour window. Review forecast assumptions or compare policy runs.`;
    nextActionLabel = 'Compare policy outcomes';
    onNextAction = () => navigate('comparison');
  } else if (topCheck && !hasCalculated) {
    nextActionText = `Verify ${lookup.facilityName(topCheck.donorFacilityId)} stock (${topCheck.lotId}) before hour ${topCheck.dispatchCutoffHour} — confirmation could shift allocation by ${topCheck.decisionSwingUnits} units.`;
    nextActionLabel = 'Review stock count';
    onNextAction = () => selectVerificationLot(topCheck.lotId, true);
  } else if (primary.remainingUnmetUnits === 0 && activeAllocation.proposals.length > 0) {
    nextActionText = `Active transfers cover the full ${primary.requiredUnits}-unit need. Review proposed route timing and lot assignments.`;
    nextActionLabel = 'Inspect transfer proposals';
    onNextAction = () => navigate('transfers');
  } else if (procurementPlans.some((p) => p.recommendedOrderUnits > 0 || p.bridgeGapUnits > 0)) {
    nextActionText = `Inspect replenishment timing and transfer options for the ${primary.remainingUnmetUnits}-unit remaining unmet need.`;
    nextActionLabel = 'Review procurement timing';
    onNextAction = () => navigate('procurement');
  } else {
    nextActionText = `Review donor availability, route constraints, and policy trade-offs for this scenario.`;
    nextActionLabel = 'Inspect transfer proposals';
    onNextAction = () => navigate('transfers');
  }

  // Build dynamic per-facility summary without hardcoding Clinic A / Hub B / Depot C
  const staleSet = new Set(verification.staleLotIds);
  const facilitySummaries = scenario.facilities.map((facility) => {
    const facilityShortages = shortagePairs.filter((p) => p.facilityId === facility.facilityId);
    const facilityLots = scenario.observedLots.filter((l) => l.facilityId === facility.facilityId);
    const recordedTotal = facilityLots.reduce((sum, lot) => sum + lot.observedTotalUnits, 0);
    const confirmedTotal = facilityLots
      .filter((lot) => !staleSet.has(lot.lotId) && lot.verificationRequired !== true)
      .reduce((sum, lot) => sum + Math.max(0, lot.observedTotalUnits - lot.committedUnits), 0);
    const needsCheckUnits = facilityLots
      .filter((lot) => staleSet.has(lot.lotId) || lot.verificationRequired === true)
      .reduce((sum, lot) => sum + Math.max(0, lot.observedTotalUnits - lot.committedUnits), 0);

    let summaryLine: string;
    if (facilityShortages.length > 0 && facilityLots.length === 0) {
      const earliest = facilityShortages[0]!;
      summaryLine = `demand from h${earliest.firstShortageHour} (${earliest.bridgeDemandUnits} units needed)`;
    } else if (facilityShortages.length > 0) {
      const earliest = facilityShortages[0]!;
      summaryLine = `demand from h${earliest.firstShortageHour}; ${recordedTotal} recorded`;
    } else if (needsCheckUnits > 0) {
      summaryLine = `${recordedTotal} recorded (stock count needs updating)`;
    } else if (confirmedTotal > 0) {
      summaryLine = `${confirmedTotal} confirmed stock`;
    } else if (facilityLots.length > 0) {
      summaryLine = `${recordedTotal} recorded (committed or reserved)`;
    } else {
      summaryLine = 'no stock on hand';
    }

    return {
      facilityId: facility.facilityId,
      name: facility.name,
      summaryLine,
    };
  });

  const headline =
    primary.firstShortageHour === null
      ? 'No shortages projected'
      : primary.remainingUnmetUnits > 0
        ? 'A shortage needs attention'
        : 'Shortage covered by active plan';

  const staleCount = verification.staleLotIds.length;
  const totalProposals = activeAllocation.proposals.length;

  return (
    <div className="overview-page" data-testid="page-overview">
      <header className="page-header">
        <div>
          <h1 className="page-title" data-testid="overview-headline">
            {headline}
          </h1>
          <p className="page-context" data-testid="overview-case-identity">
            {primary.facilityName} · {primary.medicineName}
            {primary.firstShortageHour !== null
              ? ` · Shortage projected from h${primary.firstShortageHour}`
              : ` · Covered across ${scenario.horizonHours}h horizon`}
          </p>
        </div>

        {shortagePairs.length > 1 && (
          <div className="control-group">
            <label htmlFor="overview-case-select">Active shortage case</label>
            <select
              id="overview-case-select"
              className="field-select"
              value={facilityMedicineKey(primary.facilityId ?? '', primary.medicineId ?? '')}
              onChange={(event) => selectPairKey(event.target.value)}
            >
              {shortagePairs.map((pair) => {
                const key = facilityMedicineKey(pair.facilityId, pair.medicineId);
                return (
                  <option key={key} value={key}>
                    {lookup.facilityName(pair.facilityId)} · {lookup.medicineName(pair.medicineId)} (h
                    {pair.firstShortageHour})
                  </option>
                );
              })}
            </select>
          </div>
        )}
      </header>

      <div className="two-col-split">
        <section className="surface-card" aria-labelledby="active-case-heading">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
            <h2 id="active-case-heading">Active shortage summary</h2>
            <span
              className={
                hasCalculated ? 'status-chip status-success' : 'status-chip status-warn'
              }
              data-testid="overview-plan-mode"
            >
              {hasCalculated ? 'Recalculated plan active' : 'Pre-verification plan active'}
            </span>
          </div>

          {primary.firstShortageHour === null ? (
            <div className="empty-state" style={{ marginTop: '16px' }} data-testid="overview-no-shortage">
              Available inventory and scheduled receipts cover projected demand across all{' '}
              <span className="tabular-nums">{scenario.horizonHours}</span> hours in this scenario.
              {simulation.totalExpiredWasteUnits > 0 && (
                <span>
                  {' '}
                  Note: <strong className="tabular-nums">{simulation.totalExpiredWasteUnits}</strong>{' '}
                  units are projected to expire unused.
                </span>
              )}
            </div>
          ) : (
            <div className="stat-strip">
              <div className="stat-item">
                <span className="stat-figure tabular-nums" data-testid="overview-required-units">
                  {primary.requiredUnits}
                </span>
                <span className="stat-label">units needed</span>
              </div>

              <div className="stat-item">
                <span className="stat-figure tabular-nums" data-testid="overview-confirmed-units">
                  {primary.confirmedUnits}
                </span>
                <span className="stat-label">confirmed</span>
              </div>

              <div
                className={`stat-item ${
                  primary.remainingUnmetUnits > 0 ? 'stat-item-alert' : 'stat-item-ok'
                }`}
              >
                <span className="stat-figure tabular-nums" data-testid="overview-unmet-units">
                  {primary.remainingUnmetUnits}
                </span>
                <span className="stat-label">uncovered</span>
              </div>
            </div>
          )}

          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', marginTop: '14px' }}>
            <p style={{ margin: 0 }} data-testid="overview-next-action-text">
              <strong>Next action:</strong> {nextActionText}
            </p>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px', alignItems: 'center' }}>
              <button
                type="button"
                className="btn btn-primary"
                data-testid="overview-primary-action"
                onClick={onNextAction}
              >
                {nextActionLabel} →
              </button>
              <span className="field-hint tabular-nums">
                Dispatch cutoff: h{dispatchCutoffHour}
                {primary.totalShortagePairs > 1
                  ? ` · ${primary.totalShortagePairs} shortage cases in scenario`
                  : ''}
              </span>
            </div>
          </div>
        </section>

        <aside className="surface-muted" aria-labelledby="sources-summary-heading">
          <h2 id="sources-summary-heading">Sources</h2>
          <ul
            style={{
              margin: '12px 0 18px',
              paddingLeft: '18px',
              display: 'flex',
              flexDirection: 'column',
              gap: '8px',
            }}
            data-testid="overview-sources-list"
          >
            {facilitySummaries.map((item) => (
              <li key={item.facilityId} className="tabular-nums">
                <strong>{item.name}:</strong> {item.summaryLine}
              </li>
            ))}
          </ul>

          <h3>Inspect details</h3>
          <ul
            style={{
              margin: '10px 0 0',
              padding: 0,
              listStyle: 'none',
              display: 'flex',
              flexDirection: 'column',
              gap: '6px',
            }}
          >
            <li>
              <a
                href={routeHref('forecasts')}
                onClick={(e) => {
                  e.preventDefault();
                  navigate('forecasts');
                }}
              >
                Forecasts
              </a>{' '}
              <span className="field-hint">
                ({primary.firstShortageHour !== null ? `shortage h${primary.firstShortageHour}` : 'full horizon'})
              </span>
            </li>
            <li>
              <a
                href={routeHref('inventory')}
                onClick={(e) => {
                  e.preventDefault();
                  navigate('inventory');
                }}
              >
                Inventory
              </a>{' '}
              <span className="field-hint tabular-nums">
                ({staleCount} {staleCount === 1 ? 'count' : 'counts'} needing update)
              </span>
            </li>
            <li>
              <a
                href={routeHref('transfers')}
                onClick={(e) => {
                  e.preventDefault();
                  navigate('transfers');
                }}
              >
                Transfers
              </a>{' '}
              <span className="field-hint tabular-nums">
                ({totalProposals} {totalProposals === 1 ? 'proposal' : 'proposals'})
              </span>
            </li>
            <li>
              <a
                href={routeHref('procurement')}
                onClick={(e) => {
                  e.preventDefault();
                  navigate('procurement');
                }}
              >
                Procurement
              </a>
            </li>
            <li>
              <a
                href={routeHref('comparison')}
                onClick={(e) => {
                  e.preventDefault();
                  navigate('comparison');
                }}
              >
                Policy Comparison
              </a>
            </li>
          </ul>
        </aside>
      </div>
    </div>
  );
}
