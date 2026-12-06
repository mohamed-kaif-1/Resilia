import { useState } from 'react';
import type { InventorySimulationResult } from '../domain/inventory';
import type { BaselineProjectionResult, FacilityMedicineProjection } from '../domain/projection';
import {
  facilityMedicineKey,
  type Facility,
  type Medicine,
  type ValidationResult,
} from '../domain/types';

export interface ShortageTimelineProps {
  readonly baseline: BaselineProjectionResult;
  readonly simulation: InventorySimulationResult;
  readonly facilities: readonly Facility[];
  readonly medicines: readonly Medicine[];
  readonly validation: ValidationResult;
}

function formatNumber(value: number | null, digits = 2): string {
  if (value === null || !Number.isFinite(value)) {
    return 'N/A';
  }
  return Number.isInteger(value) ? String(value) : value.toFixed(digits);
}

function findDefaultPairKey(pairs: readonly FacilityMedicineProjection[]): string {
  const shortagePair = pairs.find((pair) => pair.firstShortageHour !== null);
  const target = shortagePair ?? pairs[0];
  return target ? facilityMedicineKey(target.facilityId, target.medicineId) : '';
}

export function ShortageTimeline({
  baseline,
  simulation,
  facilities,
  medicines,
  validation,
}: ShortageTimelineProps) {
  const pairs = baseline.byFacilityMedicine;
  const [selectedPairKey, setSelectedPairKey] = useState<string>(() => findDefaultPairKey(pairs));

  if (!validation.valid) {
    return (
      <section className="panel-card" aria-labelledby="shortage-timeline-heading">
        <div className="panel-header">
          <h2 id="shortage-timeline-heading">Shortage Forecast &amp; Hourly Timeline</h2>
          <span className="status-chip status-critical">Validation Error</span>
        </div>
        <div className="error-state" role="alert" data-testid="validation-error-state">
          <p>Scenario validation failed. Fix the issues below before inspecting projections:</p>
          <ul>
            {validation.issues.map((issue) => (
              <li key={`${issue.path}:${issue.code}`}>
                <code>{issue.path}</code> ({issue.code}): {issue.message}
              </li>
            ))}
          </ul>
        </div>
      </section>
    );
  }

  if (pairs.length === 0) {
    return (
      <section className="panel-card" aria-labelledby="shortage-timeline-heading">
        <div className="panel-header">
          <h2 id="shortage-timeline-heading">Shortage Forecast &amp; Hourly Timeline</h2>
          <span className="status-chip status-neutral">No Series</span>
        </div>
        <div className="empty-state" data-testid="timeline-empty-state">
          No facility-medicine demand or inventory series is configured in this scenario.
        </div>
      </section>
    );
  }

  const activePair =
    pairs.find((pair) => facilityMedicineKey(pair.facilityId, pair.medicineId) === selectedPairKey) ??
    pairs.find((pair) => pair.firstShortageHour !== null) ??
    pairs[0]!;

  const facilityMap = new Map(facilities.map((f) => [f.facilityId, f.name]));
  const medicineMap = new Map(medicines.map((m) => [m.medicineId, m.name]));

  const facilityLabel = facilityMap.get(activePair.facilityId) ?? activePair.facilityId;
  const medicineLabel = medicineMap.get(activePair.medicineId) ?? activePair.medicineId;

  const activeHourlyPoints = simulation.byFacilityMedicineHour
    .filter(
      (pt) => pt.facilityId === activePair.facilityId && pt.medicineId === activePair.medicineId,
    )
    .sort((a, b) => a.hour - b.hour);

  const baselineHourlyByHour = new Map(activePair.hourlyPoints.map((pt) => [pt.hour, pt]));
  const displayPoints = activeHourlyPoints.length > 0 ? activeHourlyPoints : activePair.hourlyPoints;

  let activeUnmetTotal = 0;
  for (const pt of displayPoints) {
    activeUnmetTotal += pt.unmetUnits;
  }

  const forecast = activePair.forecast;
  const day0Band = forecast?.dailyForecasts[0];

  // SVG chart layout
  const chartWidth = 680;
  const chartHeight = 220;
  const padLeft = 46;
  const padRight = 18;
  const padTop = 18;
  const padBottom = 32;
  const plotWidth = chartWidth - padLeft - padRight;
  const plotHeight = chartHeight - padTop - padBottom;

  const maxStockOrDemand = Math.max(
    1,
    ...displayPoints.map((pt) => Math.max(pt.endingAvailableUnits, pt.demandUnits, pt.unmetUnits)),
  );
  const hourDenominator = Math.max(1, displayPoints.length - 1);

  const xForIndex = (idx: number): number => padLeft + (idx / hourDenominator) * plotWidth;
  const yForValue = (val: number): number => padTop + plotHeight - (val / maxStockOrDemand) * plotHeight;

  const stockPolyline = displayPoints
    .map((pt, idx) => `${xForIndex(idx).toFixed(1)},${yForValue(pt.endingAvailableUnits).toFixed(1)}`)
    .join(' ');
  const demandPolyline = displayPoints
    .map((pt, idx) => `${xForIndex(idx).toFixed(1)},${yForValue(pt.demandUnits).toFixed(1)}`)
    .join(' ');

  const barWidth = Math.max(2, plotWidth / Math.max(1, displayPoints.length) - 1);
  const firstShortageIdx =
    activePair.firstShortageHour !== null
      ? displayPoints.findIndex((pt) => pt.hour === activePair.firstShortageHour)
      : -1;

  const chartAriaLabel = `Hourly inventory and demand chart for ${facilityLabel}, ${medicineLabel}. ${
    activePair.firstShortageHour === null
      ? 'No stockout within horizon.'
      : `First unmet demand at hour ${activePair.firstShortageHour}, bridge demand ${activePair.bridgeDemandUnits} units.`
  }`;

  const yTickValues = [0, Math.round(maxStockOrDemand / 2), maxStockOrDemand];
  const xTickStep = Math.max(1, Math.floor(displayPoints.length / 6));
  const xTicks = displayPoints.filter(
    (_, idx) => idx === 0 || idx === displayPoints.length - 1 || idx % xTickStep === 0,
  );

  return (
    <section className="panel-card" aria-labelledby="shortage-timeline-heading">
      <div className="panel-header">
        <div>
          <h2 id="shortage-timeline-heading">Shortage Forecast &amp; Hourly Timeline</h2>
          <p className="panel-subtitle">
            Simulated Decision Support — {facilityLabel} · {medicineLabel}
          </p>
        </div>

        {pairs.length > 1 && (
          <div className="control-field compact">
            <label htmlFor="pair-select">Facility / Medicine Series</label>
            <select
              id="pair-select"
              value={facilityMedicineKey(activePair.facilityId, activePair.medicineId)}
              onChange={(event) => setSelectedPairKey(event.target.value)}
            >
              {pairs.map((pair) => {
                const key = facilityMedicineKey(pair.facilityId, pair.medicineId);
                const fName = facilityMap.get(pair.facilityId) ?? pair.facilityId;
                const mName = medicineMap.get(pair.medicineId) ?? pair.medicineId;
                return (
                  <option key={key} value={key}>
                    {fName} — {mName}
                    {pair.firstShortageHour !== null ? ` (shortage h${pair.firstShortageHour})` : ''}
                  </option>
                );
              })}
            </select>
          </div>
        )}
      </div>

      <div className="kpi-grid">
        <div className="kpi-card">
          <span className="kpi-label">First Unmet-Demand Hour</span>
          <strong
            className={`kpi-value tabular-nums ${
              activePair.firstShortageHour === null ? 'text-success' : 'text-critical'
            }`}
            data-testid="first-shortage-hour"
          >
            {activePair.firstShortageHour === null
              ? 'No stockout within horizon'
              : `Hour ${activePair.firstShortageHour}`}
          </strong>
          <span className="kpi-meta">
            {activePair.firstShortageHour === null
              ? `Horizon ${baseline.horizonHours} h covered`
              : `Bridge window h${activePair.firstShortageHour}–h${activePair.bridgeWindowEndHour}`}
          </span>
        </div>

        <div className="kpi-card">
          <span className="kpi-label">Pre-Transfer Bridge Need</span>
          <strong className="kpi-value tabular-nums" data-testid="bridge-demand-units">
            {activePair.bridgeDemandUnits} units
          </strong>
          <span className="kpi-meta">Total baseline unmet: {activePair.totalUnmetUnits} units</span>
        </div>

        <div className="kpi-card">
          <span className="kpi-label">Active Plan Unmet Need</span>
          <strong className="kpi-value tabular-nums" data-testid="active-unmet-units">
            {activeUnmetTotal} units
          </strong>
          <span className="kpi-meta">
            Partial fulfillment hours:{' '}
            {activePair.partialFulfillmentHours.length > 0
              ? activePair.partialFulfillmentHours.map((h) => `h${h}`).join(', ')
              : 'None'}
          </span>
        </div>

        <div className="kpi-card">
          <span className="kpi-label">Forecast Model &amp; Held-Out MAE</span>
          {forecast ? (
            <>
              <strong className="kpi-value" data-testid="forecast-model-name">
                {forecast.validation.selectedModel}
              </strong>
              <span className="kpi-meta tabular-nums">
                Status: {forecast.validation.status} · Held-out MAE:{' '}
                {formatNumber(forecast.validation.heldOutMae)} (n={forecast.validation.sampleSize})
              </span>
            </>
          ) : (
            <>
              <strong className="kpi-value" data-testid="forecast-model-name">
                Explicit hourly demand
              </strong>
              <span className="kpi-meta">No daily history series supplied</span>
            </>
          )}
        </div>
      </div>

      {forecast && (
        <div className="forecast-band-bar" data-testid="forecast-empirical-range">
          <span>
            <strong>Daily Forecast Band (Non-probabilistic empirical scenario range):</strong>{' '}
            {day0Band ? (
              <span className="tabular-nums">
                Point {day0Band.pointUnits} units/day (range {day0Band.lowUnits}–{day0Band.highUnits}{' '}
                units/day, q80 residual ±{formatNumber(forecast.validation.qBand, 1)})
              </span>
            ) : (
              'N/A'
            )}
          </span>
          <span className="tabular-nums">
            Coverage:{' '}
            {forecast.validation.empiricalIntervalCoverage !== null
              ? `${Math.round(forecast.validation.empiricalIntervalCoverage * 100)}%`
              : 'N/A'}{' '}
            · Selection origins: {forecast.validation.selectionOriginCount} · Held-back:{' '}
            {forecast.validation.heldBackOriginCount}
          </span>
        </div>
      )}

      <div className="chart-frame">
        <div className="chart-legend" aria-hidden="true">
          <span className="legend-item">
            <span className="swatch swatch-stock" /> Available Stock (Active Plan)
          </span>
          <span className="legend-item">
            <span className="swatch swatch-demand" /> Hourly Demand
          </span>
          <span className="legend-item">
            <span className="swatch swatch-unmet" /> Unmet Demand
          </span>
        </div>

        <svg
          className="timeline-svg"
          viewBox={`0 0 ${chartWidth} ${chartHeight}`}
          role="img"
          aria-label={chartAriaLabel}
        >
          {yTickValues.map((val) => {
            const y = yForValue(val);
            return (
              <g key={val}>
                <line
                  x1={padLeft}
                  y1={y}
                  x2={chartWidth - padRight}
                  y2={y}
                  className="chart-grid-line"
                />
                <text x={padLeft - 8} y={y + 4} textAnchor="end" className="chart-axis-text">
                  {val}
                </text>
              </g>
            );
          })}

          {xTicks.map((pt) => {
            const idx = displayPoints.findIndex((item) => item.hour === pt.hour);
            const x = xForIndex(idx);
            return (
              <text
                key={pt.hour}
                x={x}
                y={chartHeight - 8}
                textAnchor="middle"
                className="chart-axis-text"
              >
                h{pt.hour}
              </text>
            );
          })}

          {firstShortageIdx >= 0 && (
            <line
              x1={xForIndex(firstShortageIdx)}
              y1={padTop}
              x2={xForIndex(firstShortageIdx)}
              y2={padTop + plotHeight}
              className="chart-shortage-marker"
            />
          )}

          {displayPoints.map((pt, idx) =>
            pt.unmetUnits > 0 ? (
              <rect
                key={`unmet-${pt.hour}`}
                x={xForIndex(idx) - barWidth / 2}
                y={yForValue(pt.unmetUnits)}
                width={barWidth}
                height={Math.max(1, padTop + plotHeight - yForValue(pt.unmetUnits))}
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
      </div>

      <div
        className="table-scroll-region"
        tabIndex={0}
        role="region"
        aria-label="Hourly inventory and demand table equivalent"
      >
        <table className="data-table" data-testid="hourly-timeline-table">
          <thead>
            <tr>
              <th scope="col">Hour</th>
              <th scope="col">Demand</th>
              <th scope="col">Served</th>
              <th scope="col">Unmet (Active)</th>
              <th scope="col">Unmet (Baseline)</th>
              <th scope="col">Partial</th>
              <th scope="col">Ending Available</th>
              <th scope="col">Expired Waste</th>
            </tr>
          </thead>
          <tbody>
            {displayPoints.map((pt) => {
              const baselinePt = baselineHourlyByHour.get(pt.hour);
              return (
                <tr key={pt.hour} className={pt.unmetUnits > 0 ? 'row-alert' : undefined}>
                  <td className="tabular-nums">h {pt.hour}</td>
                  <td className="tabular-nums">{pt.demandUnits}</td>
                  <td className="tabular-nums">{pt.servedUnits}</td>
                  <td className="tabular-nums">{pt.unmetUnits}</td>
                  <td className="tabular-nums">{baselinePt?.unmetUnits ?? pt.unmetUnits}</td>
                  <td>{pt.partialFulfillment ? 'Partial' : '—'}</td>
                  <td className="tabular-nums">{pt.endingAvailableUnits}</td>
                  <td className="tabular-nums">{pt.expiredWasteUnits}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
