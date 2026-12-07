import { createContext, useContext } from 'react';
import type { HeaderScenarioOption } from '../components/shell/AppShell';
import type { DashboardRevealMode, DashboardSimulationState } from '../domain/engine';
import type { PairedScenarioDefinition, PolicyBenchmarkReport } from '../domain/policies';
import { GOLDEN_VERIFY_BEFORE_TRANSFER, type GoldenCaseId } from '../fixtures/golden';
import { createGoldenScenario, PAIRED_BENCHMARK_SCENARIOS } from '../fixtures/scenarios';
import type { AppRouteId } from './router';

export interface SelectableScenarioEntry {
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

export const ALL_SCENARIO_ENTRIES: readonly SelectableScenarioEntry[] = [
  ...GOLDEN_ENTRIES,
  ...BENCHMARK_ENTRIES,
];

export const SCENARIO_OPTIONS: readonly HeaderScenarioOption[] = ALL_SCENARIO_ENTRIES.map(
  (entry) => entry.option,
);

export const DEFAULT_SCENARIO_ID: GoldenCaseId = 'confirmed_surplus';
export const MAX_SIMULATED_COUNT = 10000;

const ASCII_INTEGER_REGEX = /^\d+$/;

export function validateCountInput(
  raw: string,
): { readonly value: number | null; readonly error: string | null } {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return { value: null, error: 'Enter a simulated stock count.' };
  }
  if (!ASCII_INTEGER_REGEX.test(trimmed)) {
    return { value: null, error: 'Simulated stock count must be a whole number.' };
  }
  const parsed = Number(trimmed);
  if (!Number.isSafeInteger(parsed) || parsed < 0 || parsed > MAX_SIMULATED_COUNT) {
    return {
      value: null,
      error: `Enter a count between 0 and ${MAX_SIMULATED_COUNT.toLocaleString()} units.`,
    };
  }
  return { value: parsed, error: null };
}

export function validateHourInput(
  raw: string,
  horizonHours: number,
): { readonly value: number | null; readonly error: string | null } {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return { value: null, error: 'Enter a confirmation arrival hour.' };
  }
  if (!ASCII_INTEGER_REGEX.test(trimmed)) {
    return { value: null, error: 'Confirmation arrival hour must be a whole number.' };
  }
  const parsed = Number(trimmed);
  if (!Number.isSafeInteger(parsed) || parsed < 0 || parsed > horizonHours) {
    return {
      value: null,
      error: `Enter an hour between 0 and ${horizonHours}.`,
    };
  }
  return { value: parsed, error: null };
}

export function resolveScenarioEntry(scenarioId: string): SelectableScenarioEntry {
  return (
    ALL_SCENARIO_ENTRIES.find((entry) => entry.option.id === scenarioId) ?? GOLDEN_ENTRIES[0]!
  );
}

export interface AppliedVerificationSnapshot {
  readonly revealMode: DashboardRevealMode;
  readonly targetLotId: string | null;
  readonly physicalCount: number;
  readonly confirmationHour: number;
}

export interface SimulationContextValue {
  readonly currentRoute: AppRouteId;
  readonly navigate: (routeId: AppRouteId) => void;
  readonly scenarios: readonly HeaderScenarioOption[];
  readonly activeEntry: SelectableScenarioEntry;
  readonly selectedScenarioId: string;
  readonly selectScenario: (scenarioId: string) => void;
  readonly resetSimulation: () => void;
  readonly selectedPairKey: string;
  readonly selectPairKey: (pairKey: string) => void;
  readonly selectedMedicineId: string;
  readonly selectMedicineId: (medicineId: string) => void;
  readonly selectedVerificationLotId: string | null;
  readonly selectVerificationLot: (lotId: string, goToVerification?: boolean) => void;
  readonly hasCandidateLots: boolean;
  readonly countInputText: string;
  readonly hourInputText: string;
  readonly countError: string | null;
  readonly hourError: string | null;
  readonly setCountInputText: (raw: string) => void;
  readonly setHourInputText: (raw: string) => void;
  readonly appliedSnapshot: AppliedVerificationSnapshot;
  readonly hasCalculated: boolean;
  readonly isComparisonOutdated: boolean;
  readonly compareVerificationPlans: () => boolean;
  readonly dashboardState: DashboardSimulationState;
  readonly preRevealState: DashboardSimulationState;
  readonly benchmarkReport: PolicyBenchmarkReport | null;
  readonly statusAnnouncement: string;
}

export const SimulationContext = createContext<SimulationContextValue | null>(null);

export function useSimulation(): SimulationContextValue {
  const ctx = useContext(SimulationContext);
  if (!ctx) {
    throw new Error('useSimulation must be used inside a SimulationProvider.');
  }
  return ctx;
}
