import { AppShell } from './components/shell/AppShell';
import { ForecastsPage } from './pages/ForecastsPage';
import { InventoryPage } from './pages/InventoryPage';
import { OverviewPage } from './pages/OverviewPage';
import { PolicyComparisonPage } from './pages/PolicyComparisonPage';
import { ProcurementPage } from './pages/ProcurementPage';
import { TransfersPage } from './pages/TransfersPage';
import { VerificationPage } from './pages/VerificationPage';
import { SimulationProvider } from './state/SimulationContext';
import { useSimulation } from './state/simulationStore';

function AppRoutesView() {
  const {
    currentRoute,
    navigate,
    scenarios,
    selectedScenarioId,
    selectScenario,
    resetSimulation,
    dashboardState,
    statusAnnouncement,
  } = useSimulation();

  const renderPage = () => {
    switch (currentRoute) {
      case 'overview':
        return <OverviewPage />;
      case 'forecasts':
        return <ForecastsPage />;
      case 'inventory':
        return <InventoryPage />;
      case 'verification':
        return <VerificationPage />;
      case 'transfers':
        return <TransfersPage />;
      case 'procurement':
        return <ProcurementPage />;
      case 'comparison':
        return <PolicyComparisonPage />;
    }
  };

  return (
    <AppShell
      currentRoute={currentRoute}
      onNavigate={navigate}
      scenarios={scenarios}
      selectedScenarioId={selectedScenarioId}
      onSelectScenario={selectScenario}
      onReset={resetSimulation}
      sourceLabel={dashboardState.provenance.source}
      asOfHour={dashboardState.scenario.asOfHour}
      horizonHours={dashboardState.scenario.horizonHours}
      dispatchCutoffHour={
        dashboardState.scenario.dispatchCutoffHour ?? dashboardState.scenario.horizonHours
      }
      statusAnnouncement={statusAnnouncement}
    >
      {renderPage()}
    </AppShell>
  );
}

export function App() {
  return (
    <SimulationProvider>
      <AppRoutesView />
    </SimulationProvider>
  );
}

export default App;
