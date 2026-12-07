import { facilityMedicineKey } from '../domain/types';
import { useSimulation } from '../state/simulationStore';
import { createNameLookup } from '../utils/presentation';

function formatNumber(value: number | null, digits = 2): string {
  if (value === null || !Number.isFinite(value)) {
    return 'N/A';
  }
  return Number.isInteger(value) ? String(value) : value.toFixed(digits);
}

export function ForecastsPage() {
  const { dashboardState, selectedPairKey, selectPairKey } = useSimulation();
  const { scenario, baseline, simulation, validation } = dashboardState;
  const pairs = baseline.byFacilityMedicine;
  const lookup = createNameLookup(scenario.facilities, scenario.medicines);

  if (!validation.valid) {
    return (
      <div data-testid="page-forecasts">
        <header className="page-header">
          <div>
            <h1 className="page-title">Stock forecast</h1>
            <p className="page-context">Scenario validation failed.</p>
          </div>
        </header>
        <div className="notice-inline notice-critical" role="alert" data-testid="validation-error-state">
          <p style={{ margin: '0 0 8px' }}>
            Scenario validation failed. Resolve these issues before reading projections:
          </p>
          <ul style={{ margin: 0, paddingLeft: '20px' }}>
            {validation.issues.map((issue) => (
              <li key={`${issue.path}:${issue.code}`}>
                <code>{issue.path}</code> ({issue.code}): {issue.message}
              </li>
            ))}
          </ul>
        </div>
      </div>
    );
  }

  const [selectedFacId, selectedMedId] = selectedPairKey.split('::');
  const activeFacilityId =
    scenario.facilities.find((f) => f.facilityId === selectedFacId)?.facilityId ??
    scenario.facilities[0]?.facilityId ??
    '';
  const activeMedicineId =
    scenario.medicines.find((m) => m.medicineId === selectedMedId)?.medicineId ??
    scenario.medicines[0]?.medicineId ??
    '';

  const activePair =
    pairs.find(
      (p) => p.facilityId === activeFacilityId && p.medicineId === activeMedicineId,
    ) ?? null;

  const handleFacilityChange = (facilityId: string) => {
    const exactKey = facilityMedicineKey(facilityId, activeMedicineId);
    const hasExact = pairs.some(
      (p) => p.facilityId === facilityId && p.medicineId === activeMedicineId,
    );
    if (hasExact) {
      selectPairKey(exactKey);
      return;
    }
    const fallback = pairs.find((p) => p.facilityId === facilityId);
    selectPairKey(
      fallback ? facilityMedicineKey(fallback.facilityId, fallback.medicineId) : exactKey,
    );
  };

  const handleMedicineChange = (medicineId: string) => {
    const exactKey = facilityMedicineKey(activeFacilityId, medicineId);
    const hasExact = pairs.some(
      (p) => p.facilityId === activeFacilityId && p.medicineId === medicineId,
    );
    if (hasExact) {
      selectPairKey(exactKey);
      return;
    }
    const fallback = pairs.find((p) => p.medicineId === medicineId);
    selectPairKey(
      fallback ? facilityMedicineKey(fallback.facilityId, fallback.medicineId) : exactKey,
    );
  };

  const activeFacilityLabel = lookup.facilityName(activeFacilityId);
  const activeMedicineLabel = lookup.medicineName(activeMedicineId);

  const activeHourlyPoints = activePair
    ? simulation.byFacilityMedicineHour
        .filter(
          (pt) =>
            pt.facilityId === activePair.facilityId && pt.medicineId === activePair.medicineId,
        )
        .sort((a, b) => a.hour - b.hour)
    : [];
  const displayPoints =
    activePair && activeHourlyPoints.length > 0
      ? activeHourlyPoints
      : activePair?.hourlyPoints ?? [];
  const baselineByHour = new Map(
    (activePair?.hourlyPoints ?? []).map((pt) => [pt.hour, pt] as const),
  );

  const forecast = activePair?.forecast ?? null;
  const day0Band = forecast?.dailyForecasts[0] ?? null;

  const chartWidth = 720;
  const chartHeight = 250;
  const padLeft = 52;
  const padRight = 24;
  const padTop = 28;
  const padBottom = 36;
  const plotWidth = chartWidth - padLeft - padRight;
  const plotHeight = chartHeight - padTop - padBottom;

  const maxY = Math.max(
    1,
    ...displayPoints.map((pt) => Math.max(pt.endingAvailableUnits, pt.demandUnits, pt.unmetUnits)),
  );
  const xDenom = Math.max(1, displayPoints.length - 1);
  const xForIdx = (idx: number) => padLeft + (idx / xDenom) * plotWidth;
  const yForVal = (val: number) => padTop + plotHeight - (val / maxY) * plotHeight;

  const stockPolyline = displayPoints
    .map((pt, idx) => `${xForIdx(idx).toFixed(1)},${yForVal(pt.endingAvailableUnits).toFixed(1)}`)
    .join(' ');
  const demandPolyline = displayPoints
    .map((pt, idx) => `${xForIdx(idx).toFixed(1)},${yForVal(pt.demandUnits).toFixed(1)}`)
    .join(' ');

  const barWidth = Math.max(2, plotWidth / Math.max(1, displayPoints.length) - 1);
  const firstShortageIdx =
    activePair && activePair.firstShortageHour !== null
      ? displayPoints.findIndex((pt) => pt.hour === activePair.firstShortageHour)
      : -1;

  const yTicks = [0, Math.round(maxY / 2), maxY];
  const xStep = Math.max(1, Math.floor(displayPoints.length / 6));
  const xTicks = displayPoints.filter(
    (_, idx) => idx === 0 || idx === displayPoints.length - 1 || idx % xStep === 0,
  );

  let activeUnmetTotal = 0;
  for (const pt of displayPoints) {
    activeUnmetTotal += pt.unmetUnits;
  }

  const chartAriaLabel = activePair
    ? `Stock and demand trajectory for ${activeFacilityLabel}, ${activeMedicineLabel}. Origin hour 0, current hour ${scenario.asOfHour}, horizon ${scenario.horizonHours} hours, values in units. ${
        activePair.firstShortageHour === null
          ? 'No shortage projected within horizon.'
          : `Shortage projected from hour ${activePair.firstShortageHour}, bridge need ${activePair.bridgeDemandUnits} units.`
      }`
    : `No forecast series available for ${activeFacilityLabel}, ${activeMedicineLabel}.`;

  return (
    <div data-testid="page-forecasts" style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      <header className="page-header">
        <div>
          <h1 className="page-title">Stock forecast</h1>
          <p className="page-context" data-testid="forecast-pair-context">
            {activeFacilityLabel} · {activeMedicineLabel} · Origin h0 · Current hour h
            {scenario.asOfHour} ({scenario.horizonHours}h window)
          </p>
        </div>

        <div className="form-row">
          <div className="control-group" style={{ minWidth: '170px' }}>
            <label htmlFor="forecast-facility-select">Facility</label>
            <select
              id="forecast-facility-select"
              data-testid="forecast-facility-select"
              className="field-select"
              value={activeFacilityId}
              onChange={(event) => handleFacilityChange(event.target.value)}
            >
              {scenario.facilities.map((facility) => (
                <option key={facility.facilityId} value={facility.facilityId}>
                  {facility.name}
                </option>
              ))}
            </select>
          </div>

          <div className="control-group" style={{ minWidth: '170px' }}>
            <label htmlFor="forecast-medicine-select">Medicine</label>
            <select
              id="forecast-medicine-select"
              data-testid="forecast-medicine-select"
              className="field-select"
              value={activeMedicineId}
              onChange={(event) => handleMedicineChange(event.target.value)}
            >
              {scenario.medicines.map((medicine) => (
                <option key={medicine.medicineId} value={medicine.medicineId}>
                  {medicine.name}
                </option>
              ))}
            </select>
          </div>
        </div>
      </header>

      {!activePair || displayPoints.length === 0 ? (
        <div className="empty-state" data-testid="forecast-empty-state">
          No stock or demand forecast series is configured for <strong>{activeFacilityLabel}</strong>{' '}
          and <strong>{activeMedicineLabel}</strong> in this scenario. Select another facility or
          medicine above.
        </div>
      ) : (
        <>
          <section className="surface-card" aria-labelledby="forecast-chart-heading">
            <div
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: '12px',
                marginBottom: '12px',
              }}
            >
              <div>
                <h2 id="forecast-chart-heading">
                  Projected available stock and demand ({activeMedicineLabel})
                </h2>
                <p className="field-hint" style={{ margin: '4px 0 0' }}>
                  Active plan trajectory · Time axis relative to scenario start (h0) ·{' '}
                  {activePair.firstShortageHour === null
                    ? `No shortage within ${scenario.horizonHours}h horizon`
                    : `First unmet need at h${activePair.firstShortageHour} (${activePair.bridgeDemandUnits} units bridge need, ${activeUnmetTotal} units active unmet)`}
                </p>
              </div>

              <span
                className={
                  activePair.firstShortageHour === null
                    ? 'status-chip status-success'
                    : 'status-chip status-critical'
                }
                data-testid="forecast-shortage-status"
              >
                {activePair.firstShortageHour === null
                  ? 'No shortage within horizon'
                  : `Shortage from h${activePair.firstShortageHour}`}
              </span>
            </div>

            <div
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                gap: '18px',
                fontSize: '13px',
                color: 'var(--ink-secondary)',
                marginBottom: '10px',
              }}
              aria-hidden="true"
            >
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                <span
                  style={{
                    width: '16px',
                    height: '3px',
                    backgroundColor: 'var(--accent-primary)',
                    display: 'inline-block',
                  }}
                />
                Available stock (units)
              </span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                <span
                  style={{
                    width: '16px',
                    borderTop: '2px dashed var(--ink-secondary)',
                    display: 'inline-block',
                  }}
                />
                Hourly demand (units)
              </span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                <span
                  style={{
                    width: '10px',
                    height: '10px',
                    backgroundColor: 'var(--status-critical-ink)',
                    display: 'inline-block',
                  }}
                />
                Uncovered demand (units)
              </span>
            </div>

            <svg
              className="chart-svg"
              viewBox={`0 0 ${chartWidth} ${chartHeight}`}
              role="img"
              aria-label={chartAriaLabel}
            >
              <text x={padLeft} y={14} className="chart-label">
                Units
              </text>

              {yTicks.map((val) => {
                const y = yForVal(val);
                return (
                  <g key={val}>
                    <line
                      x1={padLeft}
                      y1={y}
                      x2={chartWidth - padRight}
                      y2={y}
                      className="chart-grid"
                    />
                    <text
                      x={padLeft - 8}
                      y={y + 4}
                      textAnchor="end"
                      className="chart-label tabular-nums"
                    >
                      {val}
                    </text>
                  </g>
                );
              })}

              <line
                x1={padLeft}
                y1={padTop}
                x2={padLeft}
                y2={padTop + plotHeight}
                className="chart-axis"
              />
              <line
                x1={padLeft}
                y1={padTop + plotHeight}
                x2={chartWidth - padRight}
                y2={padTop + plotHeight}
                className="chart-axis"
              />

              {xTicks.map((pt) => {
                const idx = displayPoints.findIndex((item) => item.hour === pt.hour);
                const x = xForIdx(idx);
                return (
                  <text
                    key={pt.hour}
                    x={x}
                    y={chartHeight - 12}
                    textAnchor="middle"
                    className="chart-label tabular-nums"
                  >
                    h{pt.hour}
                  </text>
                );
              })}

              {firstShortageIdx >= 0 && (
                <g>
                  <line
                    x1={xForIdx(firstShortageIdx)}
                    y1={padTop}
                    x2={xForIdx(firstShortageIdx)}
                    y2={padTop + plotHeight}
                    className="chart-shortage-line"
                  />
                  <rect
                    x={Math.min(chartWidth - 154, Math.max(padLeft + 4, xForIdx(firstShortageIdx) - 54))}
                    y={padTop + 4}
                    width={146}
                    height={22}
                    rx={3}
                    fill="#FCECE9"
                    stroke="#D9A8A1"
                  />
                  <text
                    x={
                      Math.min(chartWidth - 154, Math.max(padLeft + 4, xForIdx(firstShortageIdx) - 54)) +
                      73
                    }
                    y={padTop + 19}
                    textAnchor="middle"
                    fill="#8B261D"
                    fontSize="11"
                    fontWeight="600"
                  >
                    Shortage from h{activePair.firstShortageHour}
                  </text>
                </g>
              )}

              {displayPoints.map((pt, idx) =>
                pt.unmetUnits > 0 ? (
                  <rect
                    key={`unmet-${pt.hour}`}
                    x={xForIdx(idx) - barWidth / 2}
                    y={yForVal(pt.unmetUnits)}
                    width={barWidth}
                    height={Math.max(2, padTop + plotHeight - yForVal(pt.unmetUnits))}
                    className="chart-unmet-bar"
                  />
                ) : null,
              )}

              {displayPoints.length > 1 && (
                <>
                  <polyline fill="none" points={demandPolyline} className="chart-demand-line" />
                  <polyline fill="none" points={stockPolyline} className="chart-stock-line" />
                </>
              )}
            </svg>

            {forecast ? (
              <div
                className="notice-inline"
                style={{ marginTop: '14px' }}
                data-testid="forecast-empirical-range"
              >
                <strong>Daily forecast &amp; empirical range:</strong>{' '}
                {day0Band ? (
                  <span className="tabular-nums">
                    {day0Band.pointUnits} units/day (non-probabilistic empirical scenario range:{' '}
                    {day0Band.lowUnits}–{day0Band.highUnits} units/day, q80 residual ±
                    {formatNumber(forecast.validation.qBand, 1)})
                  </span>
                ) : (
                  'N/A'
                )}
              </div>
            ) : (
              <div
                className="notice-inline"
                style={{ marginTop: '14px' }}
                data-testid="forecast-empirical-range"
              >
                <strong>Demand source:</strong> Explicit hourly demand schedule (no daily history
                series supplied in this scenario; empirical forecast range is not applicable).
              </div>
            )}
          </section>

          <details className="disclosure-box" data-testid="hourly-data-disclosure">
            <summary className="disclosure-summary">
              Hourly data ({displayPoints.length} hours)
            </summary>
            <div className="disclosure-content">
              <div
                className="table-scroll-region"
                tabIndex={0}
                role="region"
                aria-label="Hourly stock and demand table"
              >
                <table className="data-table" data-testid="hourly-timeline-table">
                  <thead>
                    <tr>
                      <th scope="col">Hour</th>
                      <th scope="col">Demand</th>
                      <th scope="col">Served</th>
                      <th scope="col">Active Unmet</th>
                      <th scope="col">Baseline Unmet</th>
                      <th scope="col">Ending Available</th>
                      <th scope="col">Expired Waste</th>
                    </tr>
                  </thead>
                  <tbody>
                    {displayPoints.map((pt) => {
                      const basePt = baselineByHour.get(pt.hour);
                      return (
                        <tr key={pt.hour} className={pt.unmetUnits > 0 ? 'row-alert' : undefined}>
                          <td className="tabular-nums">h {pt.hour}</td>
                          <td className="tabular-nums">{pt.demandUnits}</td>
                          <td className="tabular-nums">{pt.servedUnits}</td>
                          <td className="tabular-nums">{pt.unmetUnits}</td>
                          <td className="tabular-nums">{basePt?.unmetUnits ?? pt.unmetUnits}</td>
                          <td className="tabular-nums">{pt.endingAvailableUnits}</td>
                          <td className="tabular-nums">{pt.expiredWasteUnits}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </details>

          <details className="disclosure-box" data-testid="forecast-details-disclosure">
            <summary className="disclosure-summary">Forecast details</summary>
            <div className="disclosure-content">
              {forecast ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  <dl
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
                      gap: '12px',
                      margin: 0,
                    }}
                    className="tabular-nums"
                  >
                    <div>
                      <dt className="field-hint">Selected baseline model</dt>
                      <dd style={{ margin: '2px 0 0', fontWeight: 600 }} data-testid="forecast-model-name">
                        {forecast.validation.selectedModel}
                      </dd>
                    </div>
                    <div>
                      <dt className="field-hint">Validation status</dt>
                      <dd style={{ margin: '2px 0 0', fontWeight: 600 }}>
                        {forecast.validation.status}
                      </dd>
                    </div>
                    <div>
                      <dt className="field-hint">Held-out MAE</dt>
                      <dd style={{ margin: '2px 0 0', fontWeight: 600 }}>
                        {formatNumber(forecast.validation.heldOutMae)} units/day (n=
                        {forecast.validation.sampleSize})
                      </dd>
                    </div>
                    <div>
                      <dt className="field-hint">Empirical band check (q80)</dt>
                      <dd style={{ margin: '2px 0 0', fontWeight: 600 }}>
                        {forecast.validation.empiricalIntervalCoverage !== null
                          ? `${Math.round(forecast.validation.empiricalIntervalCoverage * 100)}% of held-out origins inside q80 residual band`
                          : 'Not computed (insufficient origins)'}
                      </dd>
                    </div>
                  </dl>
                  <p style={{ margin: 0, fontSize: '14px', color: 'var(--ink-secondary)' }}>
                    Rolling-origin evaluation compares trailing-average (selection MAE:{' '}
                    {formatNumber(forecast.validation.trailingAverageSelectionMae)}) and
                    seasonal-naive (selection MAE:{' '}
                    {formatNumber(forecast.validation.seasonalNaiveSelectionMae)}) baselines
                    strictly on past observations prior to the evaluation origin (selection origins:{' '}
                    {forecast.validation.selectionOriginCount}, held-back origins:{' '}
                    {forecast.validation.heldBackOriginCount}, missing days:{' '}
                    {forecast.validation.missingObservationCount}, stockout-censored days:{' '}
                    {forecast.validation.censoredObservationCount}). Empirical intervals reflect
                    observed historical residual quantiles and are not calibrated probability
                    guarantees.
                  </p>
                  {forecast.validation.status !== 'validated' && (
                    <p style={{ margin: 0, fontSize: '14px', color: 'var(--status-warn-ink)' }}>
                      Sparse-data fallback active ({forecast.validation.status}): missing or
                      stockout-censored days limited historical validation; verify local clinic
                      usage rates when reviewing orders.
                    </p>
                  )}
                </div>
              ) : (
                <p style={{ margin: 0, fontSize: '14px', color: 'var(--ink-secondary)' }} data-testid="forecast-model-name">
                  Explicit hourly demand schedule supplied directly in the scenario fixture; no
                  historical regression or baseline model selection was applied.
                </p>
              )}
            </div>
          </details>
        </>
      )}
    </div>
  );
}
