import { AppShell } from './components/shell/AppShell';
import { OverviewPage } from './pages/OverviewPage';
import { SimulationProvider } from './state/SimulationContext';
import { useSimulation } from './state/simulationStore';
import { APP_ROUTES } from './state/router';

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
    activeEntry,
  } = useSimulation();

  const routeMeta = APP_ROUTES.find((item) => item.id === currentRoute) ?? APP_ROUTES[0]!;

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
      {currentRoute === 'overview' ? (
        <OverviewPage />
      ) : (
        <>
          <div className="page-header">
            <div>
              <h1 className="page-title">{routeMeta.pageTitle}</h1>
              <p className="page-context">
                Scenario: {activeEntry.option.label} ·{' '}
                {dashboardState.activeAllocation.totalAllocatedUnits} confirmed,{' '}
                {dashboardState.activeAllocation.totalRemainingUnmetUnits} remaining unmet need.
              </p>
            </div>
          </div>
          <section className="surface-card" aria-label={routeMeta.pageTitle}>
            <p>
              <strong>{routeMeta.pageTitle}</strong> view will be connected in the upcoming stage.
            </p>
          </section>
        </>
      )}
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
