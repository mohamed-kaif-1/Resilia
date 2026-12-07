import { Component, useEffect, type ErrorInfo, type ReactNode } from 'react';
import { AppShell } from './components/shell/AppShell';
import { ForecastsPage } from './pages/ForecastsPage';
import { InventoryPage } from './pages/InventoryPage';
import { OverviewPage } from './pages/OverviewPage';
import { PolicyComparisonPage } from './pages/PolicyComparisonPage';
import { ProcurementPage } from './pages/ProcurementPage';
import { TransfersPage } from './pages/TransfersPage';
import { VerificationPage } from './pages/VerificationPage';
import { getRouteDefinition } from './state/router';
import { SimulationProvider } from './state/SimulationContext';
import { useSimulation } from './state/simulationStore';

interface ErrorBoundaryProps {
  readonly children: ReactNode;
}

interface ErrorBoundaryState {
  readonly hasError: boolean;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  override state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  override componentDidCatch(error: unknown, info: ErrorInfo): void {
    // The rendered fallback deliberately withholds details; developers still need them in dev builds.
    if (import.meta.env.DEV) {
      console.error('[RESILIA] ErrorBoundary caught a rendering error', error, info.componentStack);
    }
  }

  private readonly handleRecover = () => {
    if (typeof window !== 'undefined' && window.location.hash !== '#/overview') {
      window.location.hash = '#/overview';
    }
    this.setState({ hasError: false });
  };

  override render(): ReactNode {
    if (this.state.hasError) {
      return (
        <main className="main-content" id="main-workspace" tabIndex={-1}>
          <div className="page-container">
            <section className="surface-card" role="alert" aria-labelledby="error-boundary-heading">
              <h1 id="error-boundary-heading" className="page-title">
                Something went wrong
              </h1>
              <p className="page-context">
                The simulation interface encountered an unexpected display error. No scenario inputs
                were saved externally.
              </p>
              <div style={{ marginTop: '16px' }}>
                <button type="button" className="btn btn-primary" onClick={this.handleRecover}>
                  Return to overview
                </button>
              </div>
            </section>
          </div>
        </main>
      );
    }
    return this.props.children;
  }
}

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

  useEffect(() => {
    const activeRoute = getRouteDefinition(currentRoute);
    document.title = `${activeRoute.pageTitle} — RESILIA`;
  }, [currentRoute]);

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
    <ErrorBoundary>
      <SimulationProvider>
        <AppRoutesView />
      </SimulationProvider>
    </ErrorBoundary>
  );
}

export default App;
