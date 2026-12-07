import { useMemo, useState } from 'react';
import { AppShell, type HeaderScenarioOption } from './components/shell/AppShell';
import { evaluateDashboardScenario, type DashboardOverrides } from './domain/engine';
import type { PairedScenarioDefinition } from './domain/policies';
import { GOLDEN_VERIFY_BEFORE_TRANSFER, type GoldenCaseId } from './fixtures/golden';
import { createGoldenScenario, PAIRED_BENCHMARK_SCENARIOS } from './fixtures/scenarios';
import { APP_ROUTES, useAppRoute } from './state/router';

interface SelectableScenarioEntry {
  readonly option: HeaderScenarioOption;
  readonly definition: PairedScenarioDefinition;
}

const GOLDEN_ENTRIES: readonly SelectableScenarioEntry[] = GOLDEN_VERIFY_BEFORE_TRANSFER.cases.map(
  (goldenCase) => {
    const def = createGoldenScenario(goldenCase.id);
    return {
      option: {
        id: goldenCase.id,
        label: `Golden: ${goldenCase.label}`,
        group: 'Golden Cases',
      },
      definition: def,
    };
  },
);

const BENCHMARK_ENTRIES: readonly SelectableScenarioEntry[] = PAIRED_BENCHMARK_SCENARIOS.map(
  (def) => ({
    option: {
      id: def.scenario.scenarioId,
      label: def.scenario.label,
      group: 'Paired Benchmark Suite',
    },
    definition: def,
  }),
);

const ALL_SCENARIO_ENTRIES: readonly SelectableScenarioEntry[] = [
  ...GOLDEN_ENTRIES,
  ...BENCHMARK_ENTRIES,
];

const SCENARIO_OPTIONS: readonly HeaderScenarioOption[] = ALL_SCENARIO_ENTRIES.map(
  (entry) => entry.option,
);

const DEFAULT_SCENARIO_ID: GoldenCaseId = 'confirmed_surplus';

function resolveScenarioEntry(scenarioId: string): SelectableScenarioEntry {
  return (
    ALL_SCENARIO_ENTRIES.find((entry) => entry.option.id === scenarioId) ?? GOLDEN_ENTRIES[0]!
  );
}

export function App() {
  const [currentRoute, navigate] = useAppRoute();
  const [selectedScenarioId, setSelectedScenarioId] = useState<string>(DEFAULT_SCENARIO_ID);
  const [statusNote, setStatusNote] = useState<string>(
    'Loaded default scenario in pre-verification mode.',
  );

  const activeEntry = resolveScenarioEntry(selectedScenarioId);

  const dashboardState = useMemo(() => {
    const overrides: DashboardOverrides = {
      revealMode: 'pre-reveal',
    };
    return evaluateDashboardScenario(
      activeEntry.definition.scenario,
      activeEntry.definition.category,
      overrides,
      activeEntry.definition.options ?? {},
    );
  }, [activeEntry]);

  const activeRouteMeta = APP_ROUTES.find((item) => item.id === currentRoute) ?? APP_ROUTES[0]!;

  const handleSelectScenario = (scenarioId: string) => {
    const nextEntry = resolveScenarioEntry(scenarioId);
    setSelectedScenarioId(nextEntry.option.id);
    setStatusNote(`Selected scenario "${nextEntry.option.label}".`);
  };

  const handleReset = () => {
    setSelectedScenarioId(DEFAULT_SCENARIO_ID);
    setStatusNote('Reset simulation to default scenario.');
  };

  return (
    <AppShell
      currentRoute={currentRoute}
      onNavigate={navigate}
      scenarios={SCENARIO_OPTIONS}
      selectedScenarioId={activeEntry.option.id}
      onSelectScenario={handleSelectScenario}
      onReset={handleReset}
      sourceLabel={dashboardState.provenance.source}
      asOfHour={dashboardState.scenario.asOfHour}
      horizonHours={dashboardState.scenario.horizonHours}
      dispatchCutoffHour={
        dashboardState.scenario.dispatchCutoffHour ?? dashboardState.scenario.horizonHours
      }
      statusAnnouncement={statusNote}
    >
      <div className="page-header">
        <div>
          <h1 className="page-title">{activeRouteMeta.pageTitle}</h1>
          <p className="page-context">
            Scenario: {activeEntry.option.label} · {dashboardState.activeAllocation.totalAllocatedUnits}{' '}
            confirmed, {dashboardState.activeAllocation.totalRemainingUnmetUnits} remaining unmet need.
          </p>
        </div>
      </div>

      <section className="surface-card" aria-label={activeRouteMeta.pageTitle}>
        <p>
          Warm Ivory application shell and route scaffold active for{' '}
          <strong>{activeRouteMeta.label}</strong>.
        </p>
      </section>
    </AppShell>
  );
}

export default App;
