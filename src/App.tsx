import { GOLDEN_VERIFY_BEFORE_TRANSFER } from './fixtures/golden';

export function App() {
  const { common, cases, sourceLabel } = GOLDEN_VERIFY_BEFORE_TRANSFER;

  return (
    <div className="app-shell">
      <div className="sim-banner" role="note" aria-label="Simulation notice">
        SIMULATED DECISION SUPPORT ONLY — Key-free synthetic data ({sourceLabel}). Not live clinical or warehouse inventory.
      </div>

      <header className="app-header">
        <h1>RESILIA — Verify Before Transfer</h1>
        <p className="app-subtitle">
          Coordinator decision-support workspace for medicine shortage response and stock count verification.
        </p>
      </header>

      <main className="card-grid" aria-label="Startup scenario summary">
        <section className="panel-card" aria-labelledby="seeded-slice-heading">
          <h2 id="seeded-slice-heading">Seeded Golden Decision Slice</h2>
          <ul className="metric-list">
            <li>
              Recipient facility: <strong>{common.recipient}</strong> (Medicine <strong>{common.medicine}</strong>)
            </li>
            <li>
              Required bridge need: <strong>{common.required_bridge_units} units</strong> before first shortage at hour{' '}
              <strong>{common.first_shortage_hour}</strong>
            </li>
            <li>
              Dispatch cutoff: <strong>hour {common.dispatch_cutoff_hour}</strong> (travel time{' '}
              <strong>{common.travel_hours} h</strong>)
            </li>
            <li>
              Primary donor <strong>{common.donor}</strong>: ledger {common.ledger_eligible_units} units (stale), minimum
              retained reserve {common.minimum_retained_units} units
            </li>
            <li>
              Alternate confirmed donor <strong>{common.alternate_donor}</strong>: {common.alternate_available_units} units
            </li>
          </ul>
        </section>

        <section className="panel-card" aria-labelledby="golden-cases-heading">
          <h2 id="golden-cases-heading">Golden Verification Cases (Pre-Procurement)</h2>
          <table className="case-table">
            <thead>
              <tr>
                <th scope="col">Case</th>
                <th scope="col">Reveal (h)</th>
                <th scope="col">Physical B</th>
                <th scope="col">B Sent</th>
                <th scope="col">C Sent</th>
                <th scope="col">Gap</th>
              </tr>
            </thead>
            <tbody>
              {cases.map((c) => (
                <tr key={c.id}>
                  <td>{c.label}</td>
                  <td>{c.count_revealed_hour}</td>
                  <td>{c.physical_eligible_units}</td>
                  <td>{c.expected.B}</td>
                  <td>{c.expected.C}</td>
                  <td>{c.expected.residual_gap}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </main>
    </div>
  );
}

export default App;
