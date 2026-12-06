import { useMemo, useState } from 'react';
import { HeaderBar, type ScenarioOption } from './components/HeaderBar';
import { LotExpiryPanel } from './components/LotExpiryPanel';
import { PolicyComparisonTable } from './components/PolicyComparisonTable';
import { ShortageTimeline } from './components/ShortageTimeline';
import { TransferProcurementPanel } from './components/TransferProcurementPanel';
import { VerificationWorkbench } from './components/VerificationWorkbench';
import {
  evaluateDashboardScenario,
  runPairedBenchmarkSuite,
  type DashboardOverrides,
  type DashboardRevealMode,
} from './domain/engine';
import type { PairedScenarioDefinition } from './domain/policies';
import { GOLDEN_VERIFY_BEFORE_TRANSFER, type GoldenCaseId } from './fixtures/golden';
import { createGoldenScenario, PAIRED_BENCHMARK_SCENARIOS } from './fixtures/scenarios';

interface SelectableScenarioEntry {
  readonly option: ScenarioOption;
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
        category: 'golden',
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
      category: def.category,
    },
    definition: def,
  }),
);

const ALL_SCENARIO_ENTRIES: readonly SelectableScenarioEntry[] = [
  ...GOLDEN_ENTRIES,
  ...BENCHMARK_ENTRIES,
];

const SCENARIO_OPTIONS: readonly ScenarioOption[] = ALL_SCENARIO_ENTRIES.map(
  (entry) => entry.option,
);

const DEFAULT_SCENARIO_ID: GoldenCaseId = 'confirmed_surplus';

function resolveScenarioEntry(scenarioId: string): SelectableScenarioEntry {
  return (
    ALL_SCENARIO_ENTRIES.find((entry) => entry.option.id === scenarioId) ?? GOLDEN_ENTRIES[0]!
  );
}

function getDefaultTargetLot(def: PairedScenarioDefinition): {
  readonly targetLotId: string | null;
  readonly physicalCount: number;
  readonly confirmationHour: number;
  readonly hasDonorLot: boolean;
} {
  const { scenario, options } = def;
  const targetLot =
    scenario.observedLots.find((lot) => lot.verificationRequired === true) ??
    scenario.observedLots.find((lot) => lot.facilityId === 'B') ??
    scenario.observedLots[0];

  if (!targetLot) {
    return {
      targetLotId: null,
      physicalCount: 0,
      confirmationHour: options?.defaultConfirmationHour ?? scenario.asOfHour,
      hasDonorLot: false,
    };
  }

  const truth = scenario.worldTruth?.find((t) => t.lotId === targetLot.lotId);
  return {
    targetLotId: targetLot.lotId,
    physicalCount: truth?.physicalTotalUnits ?? targetLot.observedTotalUnits,
    confirmationHour:
      truth?.countRevealedHour ?? options?.defaultConfirmationHour ?? scenario.asOfHour,
    hasDonorLot: true,
  };
}

export function App() {
  const [selectedScenarioId, setSelectedScenarioId] = useState<string>(DEFAULT_SCENARIO_ID);
  const [revealMode, setRevealMode] = useState<DashboardRevealMode>('pre-reveal');
  const [revealedCountOverride, setRevealedCountOverride] = useState<number | undefined>(undefined);
  const [confirmationDelayOverride, setConfirmationDelayOverride] = useState<number | undefined>(
    undefined,
  );
  const [lastEventNote, setLastEventNote] = useState<string>(
    'Loaded seeded Golden scenario (Pre-Reveal): stale Hub B held, confirmed fallback C=12 reserved, residual gap 18.',
  );

  const activeEntry = resolveScenarioEntry(selectedScenarioId);
  const activeDefaults = getDefaultTargetLot(activeEntry.definition);

  const effectivePhysicalCount = revealedCountOverride ?? activeDefaults.physicalCount;
  const effectiveConfirmationHour = confirmationDelayOverride ?? activeDefaults.confirmationHour;

  const dashboardState = useMemo(() => {
    const overrides: DashboardOverrides = {
      revealMode,
      ...(activeDefaults.targetLotId !== null ? { targetLotId: activeDefaults.targetLotId } : {}),
      ...(revealedCountOverride !== undefined ? { revealedCountOverride } : {}),
      ...(confirmationDelayOverride !== undefined ? { confirmationDelayOverride } : {}),
    };

    return evaluateDashboardScenario(
      activeEntry.definition.scenario,
      activeEntry.definition.category,
      overrides,
      activeEntry.definition.options ?? {},
    );
  }, [
    activeEntry,
    activeDefaults.targetLotId,
    revealMode,
    revealedCountOverride,
    confirmationDelayOverride,
  ]);

  const benchmarkReport = useMemo(() => runPairedBenchmarkSuite(PAIRED_BENCHMARK_SCENARIOS), []);

  const handleSelectScenario = (scenarioId: string) => {
    const nextEntry = resolveScenarioEntry(scenarioId);
    setSelectedScenarioId(nextEntry.option.id);
    setRevealMode('pre-reveal');
    setRevealedCountOverride(undefined);
    setConfirmationDelayOverride(undefined);
    setLastEventNote(`Selected scenario "${nextEntry.option.label}" in Pre-Reveal mode.`);
  };

  const handleReset = () => {
    setSelectedScenarioId(DEFAULT_SCENARIO_ID);
    setRevealMode('pre-reveal');
    setRevealedCountOverride(undefined);
    setConfirmationDelayOverride(undefined);
    setLastEventNote(
      'Simulation reset to seeded Golden scenario (80 confirmed in time) in Pre-Reveal mode.',
    );
  };

  const handleRevealCount = () => {
    setRevealMode('post-reveal');
    setLastEventNote(
      `Simulated count revealed (${activeDefaults.targetLotId ?? 'donor'} = ${effectivePhysicalCount} units at hour ${effectiveConfirmationHour}).`,
    );
  };

  const handlePhysicalCountChange = (value: number) => {
    setRevealedCountOverride(value);
    setLastEventNote(
      `Updated simulated physical count to ${value} units (${
        revealMode === 'post-reveal' ? 'applied immediately' : 'will apply on reveal'
      }).`,
    );
  };

  const handleConfirmationHourChange = (value: number) => {
    setConfirmationDelayOverride(value);
    const cutoff = dashboardState.scenario.dispatchCutoffHour ?? dashboardState.scenario.horizonHours;
    setLastEventNote(
      `Updated confirmation arrival hour to ${value} (${
        value <= cutoff ? `timely within cutoff h${cutoff}` : `late past cutoff h${cutoff}`
      }).`,
    );
  };

  const statusAnnouncement = `${lastEventNote} Active allocation: ${dashboardState.activeAllocation.totalAllocatedUnits} units allocated, ${dashboardState.activeAllocation.totalRemainingUnmetUnits} units remaining bridge gap.`;

  return (
    <div className="app-shell">
      <a href="#main-workspace" className="skip-link">
        Skip to main dashboard content
      </a>

      <HeaderBar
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
        revealMode={revealMode}
        statusAnnouncement={statusAnnouncement}
      />

      <main id="main-workspace" className="dashboard-stack" aria-label="RESILIA Coordinator Workspace">
        <ShortageTimeline
          key={activeEntry.option.id}
          baseline={dashboardState.baseline}
          simulation={dashboardState.simulation}
          facilities={dashboardState.scenario.facilities}
          medicines={dashboardState.scenario.medicines}
          validation={dashboardState.validation}
        />

        <div className="two-col-grid">
          <VerificationWorkbench
            verification={dashboardState.verification}
            revealMode={revealMode}
            dispatchCutoffHour={
              dashboardState.scenario.dispatchCutoffHour ?? dashboardState.scenario.horizonHours
            }
            horizonHours={dashboardState.scenario.horizonHours}
            targetLotId={activeDefaults.targetLotId}
            physicalCountValue={effectivePhysicalCount}
            confirmationHourValue={effectiveConfirmationHour}
            hasDonorLot={activeDefaults.hasDonorLot}
            onRevealCount={handleRevealCount}
            onPhysicalCountChange={handlePhysicalCountChange}
            onConfirmationHourChange={handleConfirmationHourChange}
          />

          <LotExpiryPanel
            lotRiskQueue={dashboardState.baseline.lotRiskQueue}
            simulation={dashboardState.simulation}
            staleThresholdHours={dashboardState.scenario.staleThresholdHours}
            staleLotIds={dashboardState.verification.staleLotIds}
            facilities={dashboardState.scenario.facilities}
            medicines={dashboardState.scenario.medicines}
          />
        </div>

        <TransferProcurementPanel
          activeAllocation={dashboardState.activeAllocation}
          procurementPlans={dashboardState.procurementPlans}
          verificationReasons={dashboardState.verification.reasons}
          facilities={dashboardState.scenario.facilities}
          medicines={dashboardState.scenario.medicines}
        />

        <PolicyComparisonTable
          comparison={dashboardState.policyComparison}
          benchmarkReport={benchmarkReport}
          selectedScenarioId={activeEntry.option.id}
        />
      </main>
    </div>
  );
}

export default App;
