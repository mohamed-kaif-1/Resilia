import { useState } from 'react';
import { useSimulation } from '../state/simulationStore';
import { createNameLookup } from '../utils/presentation';

export function InventoryPage() {
  const {
    dashboardState,
    selectedMedicineId,
    selectMedicineId,
    selectVerificationLot,
  } = useSimulation();

  const [searchQuery, setSearchQuery] = useState('');
  const { scenario, baseline, verification, simulation } = dashboardState;
  const lookup = createNameLookup(scenario.facilities, scenario.medicines);
  const staleSet = new Set(verification.staleLotIds);
  const summaryByLot = new Map(simulation.lotSummaries.map((item) => [item.lotId, item]));

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const filteredMedicines = scenario.medicines.filter(
    (med) =>
      normalizedQuery.length === 0 ||
      med.name.toLowerCase().includes(normalizedQuery) ||
      med.medicineId.toLowerCase().includes(normalizedQuery),
  );

  const activeMedicine =
    scenario.medicines.find((m) => m.medicineId === selectedMedicineId) ??
    filteredMedicines[0] ??
    scenario.medicines[0] ??
    null;

  const medicineLots = activeMedicine
    ? baseline.lotRiskQueue.filter((lot) => lot.medicineId === activeMedicine.medicineId)
    : [];

  const isLotStale = (lotId: string, countAgeHours: number): boolean =>
    staleSet.has(lotId) ||
    (scenario.staleThresholdHours !== undefined && countAgeHours >= scenario.staleThresholdHours);

  const facilityRows = activeMedicine
    ? scenario.facilities.map((facility) => {
        const lots = medicineLots.filter((lot) => lot.facilityId === facility.facilityId);
        let recordedUnits = 0;
        let committedUnits = 0;
        let confirmedTransferableUnits = 0;
        let needsVerificationUnits = 0;
        let expiringUnits = 0;
        let firstOutdatedLotId: string | null = null;

        for (const lot of lots) {
          recordedUnits += lot.observedTotalUnits;
          committedUnits += lot.committedUnits;
          const availableAboveCommitted = Math.max(0, lot.observedTotalUnits - lot.committedUnits);
          const stale = isLotStale(lot.lotId, lot.countAgeHours);
          if (stale) {
            needsVerificationUnits += availableAboveCommitted;
            if (firstOutdatedLotId === null) {
              firstOutdatedLotId = lot.lotId;
            }
          } else {
            confirmedTransferableUnits += availableAboveCommitted;
          }
          const simSummary = summaryByLot.get(lot.lotId);
          const waste = simSummary?.expiredWasteUnits ?? lot.projectedWasteUnits;
          if (lot.expiresWithinHorizon || waste > 0) {
            expiringUnits += waste > 0 ? waste : availableAboveCommitted;
          }
        }

        const pairProjection = baseline.byFacilityMedicine.find(
          (p) =>
            p.facilityId === facility.facilityId && p.medicineId === activeMedicine.medicineId,
        );
        const bridgeNeedUnits =
          pairProjection && pairProjection.firstShortageHour !== null
            ? pairProjection.bridgeDemandUnits
            : 0;

        return {
          facility,
          lotCount: lots.length,
          recordedUnits,
          committedUnits,
          confirmedTransferableUnits,
          needsVerificationUnits,
          expiringUnits,
          firstOutdatedLotId,
          bridgeNeedUnits,
          firstShortageHour: pairProjection?.firstShortageHour ?? null,
        };
      })
    : [];

  const outdatedLots = medicineLots.filter((lot) => isLotStale(lot.lotId, lot.countAgeHours));
  const expiringLots = medicineLots.filter((lot) => {
    const simSummary = summaryByLot.get(lot.lotId);
    const activeWaste = simSummary?.expiredWasteUnits ?? lot.projectedWasteUnits;
    return lot.expiresWithinHorizon || activeWaste > 0;
  });

  return (
    <div data-testid="page-inventory" style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      <header className="page-header">
        <div>
          <h1 className="page-title">Medicine inventory</h1>
          <p className="page-context">
            Compare recorded, confirmed, committed, and verification-pending stock across
            facilities.
          </p>
        </div>
        <span className="status-chip status-neutral tabular-nums">
          {medicineLots.length} {medicineLots.length === 1 ? 'batch' : 'batches'} in active
          medicine
        </span>
      </header>

      <div className="inventory-split">
        <section className="surface-muted" aria-labelledby="medicine-list-heading">
          <h2 id="medicine-list-heading" style={{ marginBottom: '12px' }}>
            Medicines
          </h2>
          <div className="control-group" style={{ minWidth: 0, marginBottom: '12px' }}>
            <label htmlFor="medicine-search-input">Search medicine</label>
            <input
              id="medicine-search-input"
              data-testid="medicine-search-input"
              type="search"
              className="field-input"
              placeholder="Search medicine…"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
            />
          </div>

          {filteredMedicines.length === 0 ? (
            <div className="empty-state" data-testid="medicine-search-empty">
              <p style={{ margin: '0 0 10px' }}>No medicines match “{searchQuery}”.</p>
              <button
                type="button"
                className="btn btn-subtle"
                onClick={() => setSearchQuery('')}
              >
                Clear search
              </button>
            </div>
          ) : (
            <ul
              style={{
                listStyle: 'none',
                margin: 0,
                padding: 0,
                display: 'flex',
                flexDirection: 'column',
                gap: '6px',
              }}
              data-testid="medicine-selector-list"
            >
              {filteredMedicines.map((med) => {
                const isSelected = activeMedicine?.medicineId === med.medicineId;
                const medLots = baseline.lotRiskQueue.filter((l) => l.medicineId === med.medicineId);
                const medStaleCount = medLots.filter((l) =>
                  isLotStale(l.lotId, l.countAgeHours),
                ).length;

                return (
                  <li key={med.medicineId}>
                    <button
                      type="button"
                      className={`nav-link${isSelected ? ' nav-link-active' : ''}`}
                      style={{
                        width: '100%',
                        justifyContent: 'space-between',
                        border: '1px solid var(--border-divider)',
                        backgroundColor: isSelected ? 'var(--accent-primary)' : 'var(--bg-surface)',
                        cursor: 'pointer',
                        textAlign: 'left',
                      }}
                      aria-pressed={isSelected}
                      data-testid={`medicine-item-${med.medicineId}`}
                      onClick={() => selectMedicineId(med.medicineId)}
                    >
                      <span>{med.name}</span>
                      <span
                        className="tabular-nums"
                        style={{
                          fontSize: '12px',
                          opacity: isSelected ? 0.92 : 0.8,
                        }}
                      >
                        {medStaleCount > 0 ? `${medStaleCount} verify` : `${medLots.length} lots`}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section className="surface-card" aria-labelledby="medicine-detail-heading">
          {!activeMedicine ? (
            <div className="empty-state">No medicines are configured in this scenario.</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
              <div
                style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  justifyContent: 'space-between',
                  alignItems: 'baseline',
                  gap: '8px',
                }}
              >
                <h2 id="medicine-detail-heading">{activeMedicine.name} — Availability</h2>
                <span className="field-hint">
                  Storage: {activeMedicine.storageType} · Min post-arrival shelf life:{' '}
                  <span className="tabular-nums">
                    {activeMedicine.minShelfLifeAfterArrivalHours}h
                  </span>
                </span>
              </div>

              <div
                className="table-scroll-region"
                tabIndex={0}
                role="region"
                aria-label={`${activeMedicine.name} availability across facilities`}
              >
                <table className="data-table" data-testid="inventory-facility-table">
                  <thead>
                    <tr>
                      <th scope="col">Facility</th>
                      <th scope="col">Recorded</th>
                      <th scope="col">Committed</th>
                      <th scope="col">Confirmed transferable</th>
                      <th scope="col">Needs verification</th>
                      <th scope="col">Need</th>
                      <th scope="col">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {facilityRows.map((row) => (
                      <tr key={row.facility.facilityId}>
                        <td>
                          <strong>{row.facility.name}</strong>
                        </td>
                        <td className="tabular-nums">{row.recordedUnits}</td>
                        <td className="tabular-nums">{row.committedUnits}</td>
                        <td className="tabular-nums">{row.confirmedTransferableUnits}</td>
                        <td className="tabular-nums">{row.needsVerificationUnits}</td>
                        <td className="tabular-nums">
                          {row.bridgeNeedUnits > 0 ? row.bridgeNeedUnits : '—'}
                        </td>
                        <td>
                          {row.bridgeNeedUnits > 0 ? (
                            <span className="status-chip status-critical">
                              Needs {row.bridgeNeedUnits} (h{row.firstShortageHour})
                            </span>
                          ) : row.firstOutdatedLotId !== null ? (
                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center' }}>
                              <span className="status-chip status-warn">
                                Count needs updating
                              </span>
                              <button
                                type="button"
                                className="btn-link-inline"
                                data-testid={`verify-from-inventory-${row.firstOutdatedLotId}`}
                                onClick={() => selectVerificationLot(row.firstOutdatedLotId!, true)}
                              >
                                Verify {row.firstOutdatedLotId} →
                              </button>
                            </div>
                          ) : row.expiringUnits > 0 ? (
                            <span className="status-chip status-warn">Expiry risk</span>
                          ) : row.confirmedTransferableUnits > 0 ? (
                            <span className="status-chip status-success">Confirmed</span>
                          ) : (
                            <span className="status-chip status-neutral">No surplus</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <p className="field-hint" style={{ margin: 0 }}>
                Recorded stock shows unverified ledger totals and is not assumed available for
                transfer until confirmed.
              </p>

              {(outdatedLots.length > 0 ||
                expiringLots.length > 0 ||
                simulation.totalExpiredWasteUnits > 0) && (
                <div
                  className="notice-inline notice-warn"
                  data-testid="inventory-risk-summary"
                >
                  <strong>Expiry &amp; count-freshness summary:</strong>{' '}
                  <span className="tabular-nums" data-testid="stale-lots-count">
                    {outdatedLots.length}
                  </span>{' '}
                  {outdatedLots.length === 1 ? 'batch needs' : 'batches need'} stock verification
                  ·{' '}
                  <span className="tabular-nums" data-testid="facility-expiry-waste">
                    {simulation.totalFacilityExpiredWasteUnits} units
                  </span>{' '}
                  projected facility expiry waste ·{' '}
                  <span className="tabular-nums" data-testid="intransit-expiry-waste">
                    {simulation.totalExpiredInTransitWasteUnits} units
                  </span>{' '}
                  in-transit waste.
                </div>
              )}

              <details className="disclosure-box" data-testid="batch-details-disclosure">
                <summary className="disclosure-summary">
                  Batch and expiry details ({medicineLots.length}{' '}
                  {medicineLots.length === 1 ? 'batch' : 'batches'}, earliest expiry first)
                </summary>
                <div className="disclosure-content">
                  {medicineLots.length === 0 ? (
                    <div className="empty-state" data-testid="lot-empty-state">
                      No observed batches exist for {activeMedicine.name}.
                    </div>
                  ) : (
                    <div
                      className="table-scroll-region"
                      tabIndex={0}
                      role="region"
                      aria-label="Batch and expiry details table"
                    >
                      <table className="data-table" data-testid="lot-expiry-table">
                        <thead>
                          <tr>
                            <th scope="col">Batch</th>
                            <th scope="col">Facility</th>
                            <th scope="col">Recorded</th>
                            <th scope="col">Committed</th>
                            <th scope="col">Available</th>
                            <th scope="col">Expiry</th>
                            <th scope="col">Count Age</th>
                            <th scope="col">Freshness</th>
                            <th scope="col">Projected Waste</th>
                            <th scope="col">Action</th>
                          </tr>
                        </thead>
                        <tbody>
                          {medicineLots.map((lot) => {
                            const stale = isLotStale(lot.lotId, lot.countAgeHours);
                            const lotSim = summaryByLot.get(lot.lotId);
                            const activeWaste = lotSim?.expiredWasteUnits ?? lot.projectedWasteUnits;
                            return (
                              <tr key={lot.lotId}>
                                <td>
                                  <code>{lot.lotId}</code>
                                </td>
                                <td>{lookup.facilityName(lot.facilityId)}</td>
                                <td className="tabular-nums">{lot.observedTotalUnits}</td>
                                <td className="tabular-nums">{lot.committedUnits}</td>
                                <td className="tabular-nums">{lot.availableUnits}</td>
                                <td className="tabular-nums">
                                  h {lot.expiryHour}
                                  {lot.expiresWithinHorizon ? ' (in horizon)' : ''}
                                </td>
                                <td className="tabular-nums">{lot.countAgeHours} h</td>
                                <td>
                                  {stale ? (
                                    <span className="status-chip status-warn">
                                      Count needs updating
                                    </span>
                                  ) : (
                                    <span className="status-chip status-success">Fresh</span>
                                  )}
                                </td>
                                <td className="tabular-nums">
                                  {activeWaste > 0 ? (
                                    <span style={{ color: 'var(--status-critical-ink)', fontWeight: 600 }}>
                                      {activeWaste} units
                                    </span>
                                  ) : (
                                    '0'
                                  )}
                                </td>
                                <td>
                                  {stale ? (
                                    <button
                                      type="button"
                                      className="btn-link-inline"
                                      onClick={() => selectVerificationLot(lot.lotId, true)}
                                    >
                                      Verify count
                                    </button>
                                  ) : (
                                    <span className="field-hint">—</span>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </details>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
