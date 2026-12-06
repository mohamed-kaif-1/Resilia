import type { InventorySimulationResult } from '../domain/inventory';
import type { LotRiskItem } from '../domain/projection';
import type { Facility, Medicine } from '../domain/types';

export interface LotExpiryPanelProps {
  readonly lotRiskQueue: readonly LotRiskItem[];
  readonly simulation: InventorySimulationResult;
  readonly staleThresholdHours: number | undefined;
  readonly staleLotIds: readonly string[];
  readonly facilities: readonly Facility[];
  readonly medicines: readonly Medicine[];
}

export function LotExpiryPanel({
  lotRiskQueue,
  simulation,
  staleThresholdHours,
  staleLotIds,
  facilities,
  medicines,
}: LotExpiryPanelProps) {
  const facilityMap = new Map(facilities.map((f) => [f.facilityId, f.name]));
  const medicineMap = new Map(medicines.map((m) => [m.medicineId, m.name]));
  const staleSet = new Set(staleLotIds);

  const summaryByLot = new Map(simulation.lotSummaries.map((item) => [item.lotId, item]));

  return (
    <section className="panel-card" aria-labelledby="lot-expiry-heading">
      <div className="panel-header">
        <div>
          <h2 id="lot-expiry-heading">FEFO Lot Inventory &amp; Expiry Risks</h2>
          <p className="panel-subtitle">
            Ordered earliest-expiry first (FEFO). Simulated counts and waste projections.
          </p>
        </div>
        <span className="status-chip status-neutral tabular-nums">
          {lotRiskQueue.length} {lotRiskQueue.length === 1 ? 'Lot' : 'Lots'}
        </span>
      </div>

      <div className="kpi-grid kpi-grid-compact">
        <div className="kpi-card">
          <span className="kpi-label">Stale Counts Flagged</span>
          <strong className="kpi-value tabular-nums" data-testid="stale-lots-count">
            {staleLotIds.length}
          </strong>
          <span className="kpi-meta">
            Threshold:{' '}
            {staleThresholdHours !== undefined ? `${staleThresholdHours} h` : 'Explicit flag'}
          </span>
        </div>

        <div className="kpi-card">
          <span className="kpi-label">Facility Expiry Waste</span>
          <strong className="kpi-value tabular-nums" data-testid="facility-expiry-waste">
            {simulation.totalFacilityExpiredWasteUnits} units
          </strong>
          <span className="kpi-meta">Expired before consumption</span>
        </div>

        <div className="kpi-card">
          <span className="kpi-label">In-Transit Expiry Waste</span>
          <strong className="kpi-value tabular-nums" data-testid="intransit-expiry-waste">
            {simulation.totalExpiredInTransitWasteUnits} units
          </strong>
          <span className="kpi-meta">Total waste: {simulation.totalExpiredWasteUnits} units</span>
        </div>
      </div>

      {lotRiskQueue.length === 0 ? (
        <div className="empty-state" data-testid="lot-empty-state">
          No observed inventory lots exist in this scenario.
        </div>
      ) : (
        <div
          className="table-scroll-region"
          tabIndex={0}
          role="region"
          aria-label="FEFO lot inventory and expiry table"
        >
          <table className="data-table" data-testid="lot-expiry-table">
            <thead>
              <tr>
                <th scope="col">Lot ID</th>
                <th scope="col">Facility</th>
                <th scope="col">Medicine</th>
                <th scope="col">Observed</th>
                <th scope="col">Committed</th>
                <th scope="col">Available</th>
                <th scope="col">Expiry Hour</th>
                <th scope="col">Count Age</th>
                <th scope="col">Status</th>
                <th scope="col">Projected Waste</th>
              </tr>
            </thead>
            <tbody>
              {lotRiskQueue.map((lot) => {
                const isStale =
                  staleSet.has(lot.lotId) ||
                  (staleThresholdHours !== undefined && lot.countAgeHours >= staleThresholdHours);
                const lotSim = summaryByLot.get(lot.lotId);
                const activeWaste = lotSim?.expiredWasteUnits ?? lot.projectedWasteUnits;
                const facilityName = facilityMap.get(lot.facilityId) ?? lot.facilityId;
                const medicineName = medicineMap.get(lot.medicineId) ?? lot.medicineId;

                return (
                  <tr key={lot.lotId}>
                    <td>
                      <code>{lot.lotId}</code>
                    </td>
                    <td>{facilityName}</td>
                    <td>{medicineName}</td>
                    <td className="tabular-nums">{lot.observedTotalUnits}</td>
                    <td className="tabular-nums">{lot.committedUnits}</td>
                    <td className="tabular-nums">{lot.availableUnits}</td>
                    <td className="tabular-nums">
                      h {lot.expiryHour}
                      {lot.expiresWithinHorizon && (
                        <span className="inline-note"> (within horizon)</span>
                      )}
                    </td>
                    <td className="tabular-nums">{lot.countAgeHours} h</td>
                    <td>
                      {isStale ? (
                        <span className="status-chip status-warn">Stale Count</span>
                      ) : (
                        <span className="status-chip status-success">Fresh</span>
                      )}
                    </td>
                    <td className="tabular-nums">
                      {activeWaste > 0 ? (
                        <span className="text-critical">{activeWaste} units</span>
                      ) : (
                        '0'
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
