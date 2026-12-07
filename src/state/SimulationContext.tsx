import { useCallback, useMemo, useState, type ReactNode } from 'react';
import {
  evaluateDashboardScenario,
  runPairedBenchmarkSuite,
  type DashboardOverrides,
} from '../domain/engine';
import type { PairedScenarioDefinition, PolicyBenchmarkReport } from '../domain/policies';
import { facilityMedicineKey } from '../domain/types';
import { PAIRED_BENCHMARK_SCENARIOS } from '../fixtures/scenarios';
import { findDefaultPairKey } from '../utils/presentation';
import { useAppRoute } from './router';
import {
  DEFAULT_SCENARIO_ID,
  MAX_SIMULATED_COUNT,
  resolveScenarioEntry,
  SCENARIO_OPTIONS,
  SimulationContext,
  type AppliedVerificationSnapshot,
  type SelectableScenarioEntry,
  type SimulationContextValue,
} from './simulationStore';

interface LotDefaults {
  readonly targetLotId: string | null;
  readonly physicalCount: number;
  readonly confirmationHour: number;
  readonly hasCandidateLots: boolean;
}

function getDefaultsForLot(
  def: PairedScenarioDefinition,
  preferredLotId?: string | null,
): LotDefaults {
  const { scenario, options } = def;
  const staleThreshold = scenario.staleThresholdHours;
  const candidateLot =
    (preferredLotId
      ? scenario.observedLots.find((lot) => lot.lotId === preferredLotId)
      : undefined) ??
    scenario.observedLots.find((lot) => lot.verificationRequired === true) ??
    scenario.observedLots.find(
      (lot) =>
        staleThreshold !== undefined &&
        scenario.asOfHour - lot.countTimestampHour >= staleThreshold,
    ) ??
    scenario.observedLots.find((lot) => lot.facilityId === 'B') ??
    scenario.observedLots[0];

  if (!candidateLot) {
    return {
      targetLotId: null,
      physicalCount: 0,
      confirmationHour: options?.defaultConfirmationHour ?? scenario.asOfHour,
      hasCandidateLots: false,
    };
  }

  const truth = scenario.worldTruth?.find((t) => t.lotId === candidateLot.lotId);
  return {
    targetLotId: candidateLot.lotId,
    physicalCount: truth?.physicalTotalUnits ?? candidateLot.observedTotalUnits,
    confirmationHour:
      truth?.countRevealedHour ?? options?.defaultConfirmationHour ?? scenario.asOfHour,
    hasCandidateLots: true,
  };
}

function validateCountInput(
  raw: string,
): { readonly value: number | null; readonly error: string | null } {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return { value: null, error: 'Enter a simulated stock count.' };
  }
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed) || !Number.isInteger(parsed)) {
    return { value: null, error: 'Simulated stock count must be a whole number.' };
  }
  if (parsed < 0 || parsed > MAX_SIMULATED_COUNT) {
    return {
      value: null,
      error: `Enter a count between 0 and ${MAX_SIMULATED_COUNT.toLocaleString()} units.`,
    };
  }
  return { value: parsed, error: null };
}

function validateHourInput(
  raw: string,
  horizonHours: number,
): { readonly value: number | null; readonly error: string | null } {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return { value: null, error: 'Enter a confirmation arrival hour.' };
  }
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed) || !Number.isInteger(parsed)) {
    return { value: null, error: 'Confirmation arrival hour must be a whole number.' };
  }
  if (parsed < 0 || parsed > horizonHours) {
    return {
      value: null,
      error: `Enter an hour between 0 and ${horizonHours}.`,
    };
  }
  return { value: parsed, error: null };
}

function computeInitialSelection(scenarioId: string): {
  readonly entry: SelectableScenarioEntry;
  readonly pairKey: string;
  readonly medicineId: string;
  readonly lotDefaults: LotDefaults;
} {
  const entry = resolveScenarioEntry(scenarioId);
  const preState = evaluateDashboardScenario(
    entry.definition.scenario,
    entry.definition.category,
    { revealMode: 'pre-reveal' },
    entry.definition.options ?? {},
  );
  const pairKey = findDefaultPairKey(preState.baseline.byFacilityMedicine);
  const [, pairMedId] = pairKey.split('::');
  const medicineId = pairMedId ?? entry.definition.scenario.medicines[0]?.medicineId ?? '';
  const lotDefaults = getDefaultsForLot(entry.definition, null);
  return { entry, pairKey, medicineId, lotDefaults };
}

let cachedBenchmarkReport: PolicyBenchmarkReport | null = null;

function getBenchmarkReportLazily(): PolicyBenchmarkReport {
  if (cachedBenchmarkReport === null) {
    cachedBenchmarkReport = runPairedBenchmarkSuite(PAIRED_BENCHMARK_SCENARIOS);
  }
  return cachedBenchmarkReport;
}

export function SimulationProvider({ children }: { readonly children: ReactNode }) {
  const [currentRoute, navigate] = useAppRoute();

  const initial = useMemo(() => computeInitialSelection(DEFAULT_SCENARIO_ID), []);

  const [selectedScenarioId, setSelectedScenarioId] = useState<string>(DEFAULT_SCENARIO_ID);
  const [selectedPairKey, setSelectedPairKey] = useState<string>(initial.pairKey);
  const [selectedMedicineId, setSelectedMedicineId] = useState<string>(initial.medicineId);
  const [selectedVerificationLotId, setSelectedVerificationLotId] = useState<string | null>(
    initial.lotDefaults.targetLotId,
  );
  const [countInputText, setCountInputTextState] = useState<string>(
    String(initial.lotDefaults.physicalCount),
  );
  const [hourInputText, setHourInputTextState] = useState<string>(
    String(initial.lotDefaults.confirmationHour),
  );
  const [appliedSnapshot, setAppliedSnapshot] = useState<AppliedVerificationSnapshot>({
    revealMode: 'pre-reveal',
    targetLotId: initial.lotDefaults.targetLotId,
    physicalCount: initial.lotDefaults.physicalCount,
    confirmationHour: initial.lotDefaults.confirmationHour,
  });
  const [statusNote, setStatusNote] = useState<string>(
    'Loaded default scenario in pre-verification mode.',
  );

  const activeEntry = resolveScenarioEntry(selectedScenarioId);
  const horizonHours = activeEntry.definition.scenario.horizonHours;
  const currentDefaults = getDefaultsForLot(activeEntry.definition, selectedVerificationLotId);

  const countValidation = validateCountInput(countInputText);
  const hourValidation = validateHourInput(hourInputText, horizonHours);

  const preRevealState = useMemo(
    () =>
      evaluateDashboardScenario(
        activeEntry.definition.scenario,
        activeEntry.definition.category,
        { revealMode: 'pre-reveal' },
        activeEntry.definition.options ?? {},
      ),
    [activeEntry],
  );

  const dashboardState = useMemo(() => {
    if (appliedSnapshot.revealMode === 'pre-reveal') {
      return preRevealState;
    }
    const overrides: DashboardOverrides = {
      revealMode: 'post-reveal',
      ...(appliedSnapshot.targetLotId !== null ? { targetLotId: appliedSnapshot.targetLotId } : {}),
      revealedCountOverride: appliedSnapshot.physicalCount,
      confirmationDelayOverride: appliedSnapshot.confirmationHour,
    };
    return evaluateDashboardScenario(
      activeEntry.definition.scenario,
      activeEntry.definition.category,
      overrides,
      activeEntry.definition.options ?? {},
    );
  }, [activeEntry, appliedSnapshot, preRevealState]);

  const benchmarkReport =
    currentRoute === 'comparison' ? getBenchmarkReportLazily() : cachedBenchmarkReport;

  const hasCalculated = appliedSnapshot.revealMode === 'post-reveal';
  const isComparisonOutdated =
    hasCalculated &&
    (countInputText.trim() !== String(appliedSnapshot.physicalCount) ||
      hourInputText.trim() !== String(appliedSnapshot.confirmationHour) ||
      selectedVerificationLotId !== appliedSnapshot.targetLotId);

  const applyScenarioState = useCallback((scenarioId: string, note: string) => {
    const next = computeInitialSelection(scenarioId);
    setSelectedScenarioId(next.entry.option.id);
    setSelectedPairKey(next.pairKey);
    setSelectedMedicineId(next.medicineId);
    setSelectedVerificationLotId(next.lotDefaults.targetLotId);
    setCountInputTextState(String(next.lotDefaults.physicalCount));
    setHourInputTextState(String(next.lotDefaults.confirmationHour));
    setAppliedSnapshot({
      revealMode: 'pre-reveal',
      targetLotId: next.lotDefaults.targetLotId,
      physicalCount: next.lotDefaults.physicalCount,
      confirmationHour: next.lotDefaults.confirmationHour,
    });
    setStatusNote(note);
  }, []);

  const selectScenario = useCallback(
    (scenarioId: string) => {
      const nextEntry = resolveScenarioEntry(scenarioId);
      applyScenarioState(
        nextEntry.option.id,
        `Selected scenario "${nextEntry.option.label}" in pre-verification mode.`,
      );
    },
    [applyScenarioState],
  );

  const resetSimulation = useCallback(() => {
    applyScenarioState(
      DEFAULT_SCENARIO_ID,
      'Simulation reset to default scenario in pre-verification mode.',
    );
  }, [applyScenarioState]);

  const selectPairKey = useCallback((pairKey: string) => {
    setSelectedPairKey(pairKey);
    const [, medId] = pairKey.split('::');
    if (medId) {
      setSelectedMedicineId(medId);
    }
  }, []);

  const selectMedicineId = useCallback(
    (medicineId: string) => {
      setSelectedMedicineId(medicineId);
      const matchingPair =
        preRevealState.baseline.byFacilityMedicine.find(
          (p) => p.medicineId === medicineId && p.firstShortageHour !== null,
        ) ?? preRevealState.baseline.byFacilityMedicine.find((p) => p.medicineId === medicineId);
      if (matchingPair) {
        setSelectedPairKey(facilityMedicineKey(matchingPair.facilityId, matchingPair.medicineId));
      }
    },
    [preRevealState.baseline.byFacilityMedicine],
  );

  const selectVerificationLot = useCallback(
    (lotId: string, goToVerification = false) => {
      const defaults = getDefaultsForLot(activeEntry.definition, lotId);
      setSelectedVerificationLotId(defaults.targetLotId);
      setCountInputTextState(String(defaults.physicalCount));
      setHourInputTextState(String(defaults.confirmationHour));
      if (goToVerification) {
        navigate('verification');
      }
    },
    [activeEntry.definition, navigate],
  );

  const setCountInputText = useCallback((raw: string) => {
    setCountInputTextState(raw);
  }, []);

  const setHourInputText = useCallback((raw: string) => {
    setHourInputTextState(raw);
  }, []);

  const compareVerificationPlans = useCallback((): boolean => {
    if (countValidation.value === null || hourValidation.value === null) {
      setStatusNote('Cannot compare plans: fix the highlighted verification input error.');
      return false;
    }
    const nextSnapshot: AppliedVerificationSnapshot = {
      revealMode: 'post-reveal',
      targetLotId: selectedVerificationLotId,
      physicalCount: countValidation.value,
      confirmationHour: hourValidation.value,
    };
    setAppliedSnapshot(nextSnapshot);
    setCountInputTextState(String(countValidation.value));
    setHourInputTextState(String(hourValidation.value));
    setStatusNote(
      `Recalculated plan with simulated count ${countValidation.value} units at hour ${hourValidation.value}.`,
    );
    return true;
  }, [countValidation.value, hourValidation.value, selectedVerificationLotId]);

  const statusAnnouncement = `${statusNote} Active allocation: ${dashboardState.activeAllocation.totalAllocatedUnits} units confirmed, ${dashboardState.activeAllocation.totalRemainingUnmetUnits} units remaining unmet need.`;

  const value: SimulationContextValue = {
    currentRoute,
    navigate,
    scenarios: SCENARIO_OPTIONS,
    activeEntry,
    selectedScenarioId: activeEntry.option.id,
    selectScenario,
    resetSimulation,
    selectedPairKey,
    selectPairKey,
    selectedMedicineId,
    selectMedicineId,
    selectedVerificationLotId,
    selectVerificationLot,
    hasCandidateLots: currentDefaults.hasCandidateLots,
    countInputText,
    hourInputText,
    countError: countValidation.error,
    hourError: hourValidation.error,
    setCountInputText,
    setHourInputText,
    appliedSnapshot,
    hasCalculated,
    isComparisonOutdated,
    compareVerificationPlans,
    dashboardState,
    preRevealState,
    benchmarkReport,
    statusAnnouncement,
  };

  return <SimulationContext.Provider value={value}>{children}</SimulationContext.Provider>;
}
