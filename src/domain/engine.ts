import type { AllocationResult, ShortageRequest } from './allocation';
import {
  simulateObservedLedger,
  type InTransitTransfer,
  type InventorySimulationResult,
} from './inventory';
import {
  evaluatePairedPolicies,
  evaluatePairedPoliciesSuite,
  type PairedScenarioDefinition,
  type PolicyBenchmarkReport,
  type PolicyEvaluationOptions,
  type ProcurementConfig,
  type ScenarioCategory,
  type ScenarioPolicyComparison,
} from './policies';
import { planProcurement, type ProcurementPlanResult } from './procurement';
import { projectBaselineScenario, type BaselineProjectionResult } from './projection';
import {
  MAX_SCENARIOS,
  facilityMedicineKey,
  type DecisionReason,
  type HourlyDemandEntry,
  type ObservedLot,
  type ScenarioInput,
  type ScenarioProvenance,
  type ValidationResult,
  type WorldLotTruth,
} from './types';
import { assertValidScenarioInput, validateScenarioInput } from './validation';
import {
  planWithVerification,
  type RevealedLotCount,
  type VerificationPlanResult,
} from './verification';

export type DashboardRevealMode = 'pre-reveal' | 'post-reveal';

export interface DashboardOverrides {
  readonly revealMode?: DashboardRevealMode;
  readonly targetLotId?: string;
  readonly revealedCountOverride?: number;
  readonly confirmationDelayOverride?: number;
  readonly dispatchCutoffOverride?: number;
}

export interface DashboardSimulationState {
  readonly scenario: ScenarioInput;
  readonly validation: ValidationResult;
  readonly provenance: ScenarioProvenance;
  readonly revealMode: DashboardRevealMode;
  readonly baseline: BaselineProjectionResult;
  readonly verification: VerificationPlanResult;
  readonly activeAllocation: AllocationResult;
  readonly procurementPlans: readonly ProcurementPlanResult[];
  readonly policyComparison: ScenarioPolicyComparison;
  readonly simulation: InventorySimulationResult;
  readonly reasons: readonly DecisionReason[];
}

const DEFAULT_PROCUREMENT_CONFIG: ProcurementConfig = {
  orderPlacedHour: 0,
  leadTimeHours: 48,
  minOrderQty: 0,
  lotMultiple: 1,
};

function applyDashboardOverrides(
  scenario: ScenarioInput,
  overrides: DashboardOverrides,
): ScenarioInput {
  const dispatchCutoffHour =
    overrides.dispatchCutoffOverride !== undefined
      ? overrides.dispatchCutoffOverride
      : scenario.dispatchCutoffHour;

  let worldTruth = scenario.worldTruth;
  if (
    overrides.revealedCountOverride !== undefined ||
    overrides.confirmationDelayOverride !== undefined
  ) {
    const defaultTargetLot =
      overrides.targetLotId ??
      scenario.observedLots.find((l) => l.verificationRequired === true)?.lotId ??
      worldTruth?.[0]?.lotId;

    if (defaultTargetLot !== undefined) {
      const existingTruth = worldTruth?.find((t) => t.lotId === defaultTargetLot);
      if (existingTruth !== undefined) {
        worldTruth = worldTruth!.map((truth) => {
          if (truth.lotId !== defaultTargetLot) {
            return truth;
          }
          return {
            ...truth,
            physicalTotalUnits:
              overrides.revealedCountOverride !== undefined
                ? overrides.revealedCountOverride
                : truth.physicalTotalUnits,
            ...(overrides.confirmationDelayOverride !== undefined
              ? { countRevealedHour: overrides.confirmationDelayOverride }
              : truth.countRevealedHour !== undefined
                ? { countRevealedHour: truth.countRevealedHour }
                : {}),
          };
        });
      } else {
        const observedLot = scenario.observedLots.find((l) => l.lotId === defaultTargetLot);
        if (observedLot !== undefined) {
          const synthesizedTruth: WorldLotTruth = {
            lotId: defaultTargetLot,
            physicalTotalUnits:
              overrides.revealedCountOverride !== undefined
                ? overrides.revealedCountOverride
                : observedLot.observedTotalUnits,
            ...(overrides.confirmationDelayOverride !== undefined
              ? { countRevealedHour: overrides.confirmationDelayOverride }
              : {}),
          };
          worldTruth = [...(worldTruth ?? []), synthesizedTruth];
        }
      }
    }
  }

  return {
    ...scenario,
    ...(dispatchCutoffHour !== undefined ? { dispatchCutoffHour } : {}),
    ...(worldTruth !== undefined ? { worldTruth } : {}),
  };
}

function buildCombinedDemandFromBaseline(baseline: BaselineProjectionResult): HourlyDemandEntry[] {
  const demand: HourlyDemandEntry[] = [];
  for (const pair of baseline.byFacilityMedicine) {
    for (const pt of pair.hourlyPoints) {
      if (pt.demandUnits > 0) {
        demand.push({
          facilityId: pt.facilityId,
          medicineId: pt.medicineId,
          hour: pt.hour,
          demandUnits: pt.demandUnits,
        });
      }
    }
  }
  return demand;
}

function buildRequestsFromBaseline(
  scenario: ScenarioInput,
  baseline: BaselineProjectionResult,
): ShortageRequest[] {
  const requests: ShortageRequest[] = [];
  for (const pair of baseline.byFacilityMedicine) {
    if (pair.firstShortageHour !== null && pair.bridgeDemandUnits > 0) {
      requests.push({
        requestId: `REQ::${pair.facilityId}::${pair.medicineId}`,
        facilityId: pair.facilityId,
        medicineId: pair.medicineId,
        needByHour: pair.firstShortageHour,
        unmetUnits: pair.bridgeDemandUnits,
        dispatchHour: scenario.asOfHour,
      });
    }
  }
  return requests;
}

export function evaluateDashboardScenario(
  baseScenario: ScenarioInput,
  category: ScenarioCategory = 'golden',
  overrides: DashboardOverrides = {},
  options: PolicyEvaluationOptions = {},
): DashboardSimulationState {
  const scenario = applyDashboardOverrides(baseScenario, overrides);
  const validation = validateScenarioInput(scenario);
  const provenance = assertValidScenarioInput(scenario);

  const revealMode: DashboardRevealMode = overrides.revealMode ?? 'pre-reveal';
  const baseline = projectBaselineScenario(scenario);
  const combinedDemand = buildCombinedDemandFromBaseline(baseline);
  const requests = buildRequestsFromBaseline(scenario, baseline);

  const dispatchCutoffHour = scenario.dispatchCutoffHour ?? scenario.horizonHours;
  const defaultConfirmationHour =
    overrides.confirmationDelayOverride ?? options.defaultConfirmationHour ?? scenario.asOfHour;
  const defaultProtectionWindowHours = options.defaultProtectionWindowHours ?? 0;
  const procurementConfig = options.procurementConfig ?? DEFAULT_PROCUREMENT_CONFIG;

  const expectedConfirmationHours = (() => {
    if (overrides.confirmationDelayOverride === undefined) {
      return options.expectedConfirmationHours;
    }
    const merged = new Map(options.expectedConfirmationHours);
    if (overrides.targetLotId !== undefined) {
      merged.set(overrides.targetLotId, overrides.confirmationDelayOverride);
    } else {
      for (const lot of scenario.observedLots) {
        if (lot.verificationRequired === true) {
          merged.set(lot.lotId, overrides.confirmationDelayOverride);
        }
      }
    }
    return merged;
  })();

  const preVerification = planWithVerification({
    asOfHour: scenario.asOfHour,
    dispatchCutoffHour,
    ...(scenario.staleThresholdHours !== undefined
      ? { staleThresholdHours: scenario.staleThresholdHours }
      : {}),
    defaultConfirmationHour,
    facilities: scenario.facilities,
    medicines: scenario.medicines,
    observedLots: scenario.observedLots,
    routes: scenario.routes,
    requests,
    ...(scenario.reserveRules !== undefined ? { reserveRules: scenario.reserveRules } : {}),
    hourlyDemand: combinedDemand,
    defaultProtectionWindowHours,
    ...(expectedConfirmationHours !== undefined ? { expectedConfirmationHours } : {}),
  });

  let verification = preVerification;
  let activeAllocation = preVerification.preRevealAllocation;
  let activeObservedLots: readonly ObservedLot[] = scenario.observedLots;

  if (revealMode === 'post-reveal') {
    const truthByLot = new Map<string, WorldLotTruth>();
    for (const truth of scenario.worldTruth ?? []) {
      truthByLot.set(truth.lotId, truth);
    }

    const revealCandidateLotIds = new Set<string>(
      preVerification.rankedChecks.map((c) => c.lotId),
    );
    if (overrides.targetLotId !== undefined) {
      revealCandidateLotIds.add(overrides.targetLotId);
    }
    for (const lot of scenario.observedLots) {
      if (preVerification.staleLotIds.includes(lot.lotId)) {
        revealCandidateLotIds.add(lot.lotId);
      }
    }

    const revealedCounts: RevealedLotCount[] = [];
    for (const lot of scenario.observedLots) {
      if (!revealCandidateLotIds.has(lot.lotId)) {
        continue;
      }
      const truth = truthByLot.get(lot.lotId);
      const revealedTotalUnits =
        truth !== undefined ? truth.physicalTotalUnits : lot.observedTotalUnits;
      const revealedAtHour =
        overrides.confirmationDelayOverride ??
        truth?.countRevealedHour ??
        defaultConfirmationHour;
      revealedCounts.push({
        lotId: lot.lotId,
        revealedTotalUnits,
        revealedAtHour,
      });
    }

    verification = planWithVerification({
      asOfHour: scenario.asOfHour,
      dispatchCutoffHour,
      ...(scenario.staleThresholdHours !== undefined
        ? { staleThresholdHours: scenario.staleThresholdHours }
        : {}),
      defaultConfirmationHour,
      facilities: scenario.facilities,
      medicines: scenario.medicines,
      observedLots: scenario.observedLots,
      routes: scenario.routes,
      requests,
      ...(scenario.reserveRules !== undefined ? { reserveRules: scenario.reserveRules } : {}),
      hourlyDemand: combinedDemand,
      defaultProtectionWindowHours,
      ...(expectedConfirmationHours !== undefined ? { expectedConfirmationHours } : {}),
      revealedCounts,
      precomputedPrePlan: preVerification,
    });
    activeAllocation = verification.finalAllocation;

    const timelyRevealMap = new Map<string, RevealedLotCount>();
    const timelyIds = new Set(
      verification.revealedCountOutcomes.filter((o) => o.timely).map((o) => o.lotId),
    );
    for (const rc of revealedCounts) {
      if (timelyIds.has(rc.lotId)) {
        timelyRevealMap.set(rc.lotId, rc);
      }
    }
    activeObservedLots = scenario.observedLots.map((lot) => {
      const reveal = timelyRevealMap.get(lot.lotId);
      if (reveal === undefined) {
        return lot;
      }
      return {
        ...lot,
        observedTotalUnits: reveal.revealedTotalUnits,
        countTimestampHour: reveal.revealedAtHour,
        verificationRequired: false,
      };
    });
  }

  const transfers: InTransitTransfer[] = activeAllocation.proposals.map((p) => ({
    transferId: p.transferId,
    lotId: p.lotId,
    fromFacilityId: p.fromFacilityId,
    toFacilityId: p.toFacilityId,
    medicineId: p.medicineId,
    dispatchHour: p.dispatchHour,
    arrivalHour: p.arrivalHour,
    quantityUnits: p.quantityUnits,
    expiryHour: p.expiryHour,
  }));

  const simulation = simulateObservedLedger({
    horizonHours: scenario.horizonHours,
    facilities: scenario.facilities,
    medicines: scenario.medicines,
    observedLots: activeObservedLots,
    scheduledProcurements: scenario.scheduledProcurements,
    hourlyDemand: combinedDemand,
    transfers,
  });

  const procurementPlans: ProcurementPlanResult[] = [];
  const timelinesByPair = new Map<string, number[]>();
  for (const pair of baseline.byFacilityMedicine) {
    if (pair.firstShortageHour !== null) {
      timelinesByPair.set(
        facilityMedicineKey(pair.facilityId, pair.medicineId),
        new Array<number>(scenario.horizonHours).fill(0),
      );
    }
  }
  if (timelinesByPair.size > 0) {
    for (const pt of simulation.byFacilityMedicineHour) {
      const timeline = timelinesByPair.get(facilityMedicineKey(pt.facilityId, pt.medicineId));
      if (timeline !== undefined) {
        timeline[pt.hour] = pt.unmetUnits;
      }
    }
  }
  for (const pair of baseline.byFacilityMedicine) {
    if (pair.firstShortageHour === null) {
      continue;
    }
    const timeline = timelinesByPair.get(facilityMedicineKey(pair.facilityId, pair.medicineId))!;
    procurementPlans.push(
      planProcurement({
        facilityId: pair.facilityId,
        medicineId: pair.medicineId,
        netUnmetNeedTimeline: timeline,
        orderPlacedHour: procurementConfig.orderPlacedHour,
        leadTimeHours: procurementConfig.leadTimeHours,
        minOrderQty: procurementConfig.minOrderQty,
        lotMultiple: procurementConfig.lotMultiple,
        horizonHours: scenario.horizonHours,
      }),
    );
  }

  const policyComparison = evaluatePairedPolicies(scenario, category, {
    ...options,
    defaultConfirmationHour,
  });

  const reasons: DecisionReason[] = [
    ...verification.reasons,
    ...activeAllocation.requestSummaries.flatMap((s) => s.reasons),
    ...procurementPlans.flatMap((p) => p.reasons),
  ];

  return {
    scenario,
    validation,
    provenance,
    revealMode,
    baseline,
    verification,
    activeAllocation,
    procurementPlans,
    policyComparison,
    simulation,
    reasons,
  };
}

export function runScenarioSimulation(
  scenario: ScenarioInput,
  category: ScenarioCategory = 'accurate_stock',
  options: PolicyEvaluationOptions = {},
): ScenarioPolicyComparison {
  assertValidScenarioInput(scenario);
  return evaluatePairedPolicies(scenario, category, options);
}

export function runPairedBenchmarkSuite(
  scenarios: readonly PairedScenarioDefinition[],
): PolicyBenchmarkReport {
  if (scenarios.length > MAX_SCENARIOS) {
    throw new Error(
      `BOUND_EXCEEDED: scenarios count (${scenarios.length}) exceeds MAX_SCENARIOS (${MAX_SCENARIOS}).`,
    );
  }
  for (const def of scenarios) {
    assertValidScenarioInput(def.scenario);
  }
  return evaluatePairedPoliciesSuite(scenarios);
}
