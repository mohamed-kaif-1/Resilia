import {
  allocateTransfersWithContext,
  prepareAllocationContext,
  type AllocationResult,
  type RejectedTransferOption,
  type ShortageRequest,
  type TransferProposal,
} from './allocation';
import {
  simulatePhysicalLedgerCompact,
  type InTransitTransfer,
  type InventorySimulationResult,
} from './inventory';
import { planProcurement, type ProcurementPlanResult } from './procurement';
import {
  getBaselineCombinedHourlyDemand,
  projectBaselineScenario,
  type BaselineProjectionResult,
} from './projection';
import { evaluateDonorReserve } from './reserve';
import {
  MAX_SCENARIOS,
  facilityMedicineKey,
  type DecisionReason,
  type DonorReserveRule,
  type HourlyDemandEntry,
  type ObservedLot,
  type ScenarioInput,
  type WorldLotTruth,
} from './types';
import {
  planWithVerification,
  type RevealedLotCount,
  type VerificationPlanResult,
} from './verification';

export type PolicyId = 'ledger-only' | 'always-confirm' | 'targeted-verification';

export type ScenarioCategory =
  | 'golden'
  | 'accurate_stock'
  | 'stale_overcount'
  | 'stale_undercount'
  | 'no_feasible_donor'
  | 'simultaneous_requests'
  | 'route_outage'
  | 'supplier_delay'
  | 'expiry_loss'
  | 'verification_no_benefit'
  | 'verification_misses_cutoff';

export interface ProcurementConfig {
  readonly orderPlacedHour: number;
  readonly leadTimeHours: number;
  readonly minOrderQty: number;
  readonly lotMultiple: number;
}

export interface PolicyEvaluationOptions {
  readonly defaultConfirmationHour?: number;
  readonly expectedConfirmationHours?: ReadonlyMap<string, number>;
  readonly defaultProtectionWindowHours?: number;
  readonly procurementConfig?: ProcurementConfig;
}

export interface PolicyMetrics {
  readonly policy: PolicyId;
  readonly unmetUnits: number;
  readonly proposedReserveBreaches: number;
  readonly realizedReserveBreaches: number;
  readonly expiryWasteUnits: number;
  readonly verificationCount: number;
  readonly allocatedUnits: number;
  readonly bridgeGapUnits: number;
  readonly conservationValid: boolean;
}

export interface PolicyRunResult {
  readonly policy: PolicyId;
  readonly metrics: PolicyMetrics;
  readonly proposals: readonly TransferProposal[];
  readonly rejectedOptions: readonly RejectedTransferOption[];
  readonly procurementPlans: readonly ProcurementPlanResult[];
  readonly reasons: readonly DecisionReason[];
  readonly simulation: InventorySimulationResult;
  readonly allocation: AllocationResult;
  readonly verification: VerificationPlanResult | null;
}

export type PolicyComparisonLabel = 'benefit' | 'trade-off' | 'disadvantage' | 'tie';

export interface PolicyDeltaSummary {
  readonly baselinePolicy: PolicyId;
  readonly candidatePolicy: PolicyId;
  readonly unmetDelta: number;
  readonly realizedBreachDelta: number;
  readonly verificationCountDelta: number;
  readonly expiryWasteDelta: number;
  /** Unbiased multi-metric label; mixed improvement and regression produces 'trade-off'. */
  readonly comparisonLabel: PolicyComparisonLabel;
  /** Policy-priority ranking verdict kept separate from comparisonLabel. */
  readonly outcome: 'gain' | 'tie' | 'loss';
  readonly priorityRationale: string;
  readonly summary: string;
}

export interface ScenarioPolicyComparison {
  readonly scenarioId: string;
  readonly label: string;
  readonly category: ScenarioCategory;
  readonly baseline: BaselineProjectionResult;
  readonly resultsByPolicy: Readonly<Record<PolicyId, PolicyRunResult>>;
  readonly gainsAndLosses: readonly PolicyDeltaSummary[];
}

export interface PolicyAggregateMetrics {
  readonly policy: PolicyId;
  readonly totalUnmetUnits: number;
  readonly totalProposedReserveBreaches: number;
  readonly totalRealizedReserveBreaches: number;
  readonly totalExpiryWasteUnits: number;
  readonly totalVerificationCount: number;
  readonly totalAllocatedUnits: number;
  readonly totalBridgeGapUnits: number;
  readonly worstCaseUnmetUnits: number;
  readonly worstCaseRealizedBreaches: number;
  readonly worstCaseExpiryWasteUnits: number;
  readonly worstCaseBridgeGapUnits: number;
  readonly allConserved: boolean;
}

export interface PolicyBenchmarkReport {
  readonly scenarioComparisons: readonly ScenarioPolicyComparison[];
  readonly aggregatesByPolicy: Readonly<Record<PolicyId, PolicyAggregateMetrics>>;
  readonly gainsSummary: readonly string[];
  readonly lossesSummary: readonly string[];
}

export interface PairedScenarioDefinition {
  readonly scenario: ScenarioInput;
  readonly category: ScenarioCategory;
  readonly description: string;
  readonly expectedTakeaway: string;
  readonly options?: PolicyEvaluationOptions;
}

const DEFAULT_PROCUREMENT_CONFIG: ProcurementConfig = {
  orderPlacedHour: 0,
  leadTimeHours: 48,
  minOrderQty: 0,
  lotMultiple: 1,
};

function buildCombinedHourlyDemand(baseline: BaselineProjectionResult): HourlyDemandEntry[] {
  const entries: HourlyDemandEntry[] = [];
  for (const pair of baseline.byFacilityMedicine) {
    for (const pt of pair.hourlyPoints) {
      if (pt.demandUnits > 0) {
        entries.push({
          facilityId: pt.facilityId,
          medicineId: pt.medicineId,
          hour: pt.hour,
          demandUnits: pt.demandUnits,
        });
      }
    }
  }
  return entries;
}

function buildShortageRequests(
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

function getTruthMap(worldTruth: readonly WorldLotTruth[] | undefined): Map<string, WorldLotTruth> {
  const map = new Map<string, WorldLotTruth>();
  if (worldTruth !== undefined) {
    for (const truth of worldTruth) {
      map.set(truth.lotId, truth);
    }
  }
  return map;
}

function buildPhysicalLots(
  observedLots: readonly ObservedLot[],
  truthByLotId: ReadonlyMap<string, WorldLotTruth>,
): ObservedLot[] {
  return observedLots.map((lot) => {
    const truth = truthByLotId.get(lot.lotId);
    return truth !== undefined ? { ...lot, observedTotalUnits: truth.physicalTotalUnits } : lot;
  });
}

function computeRealizedPhysicalTransfers(
  proposals: readonly TransferProposal[],
  observedLots: readonly ObservedLot[],
  truthByLotId: ReadonlyMap<string, WorldLotTruth>,
): {
  readonly inTransit: InTransitTransfer[];
  readonly realizedQtyByLot: Map<string, number>;
  readonly totalRealizedUnits: number;
} {
  const remainingPhysicalByLot = new Map<string, number>();
  for (const lot of observedLots) {
    const physicalTotal = truthByLotId.get(lot.lotId)?.physicalTotalUnits ?? lot.observedTotalUnits;
    const available = Math.max(0, physicalTotal - lot.committedUnits);
    remainingPhysicalByLot.set(lot.lotId, available);
  }

  const inTransit: InTransitTransfer[] = [];
  const realizedQtyByLot = new Map<string, number>();
  let totalRealizedUnits = 0;

  for (const proposal of proposals) {
    const avail = remainingPhysicalByLot.get(proposal.lotId) ?? 0;
    const actualTake = Math.min(proposal.quantityUnits, avail);
    remainingPhysicalByLot.set(proposal.lotId, avail - actualTake);
    if (actualTake > 0) {
      realizedQtyByLot.set(proposal.lotId, (realizedQtyByLot.get(proposal.lotId) ?? 0) + actualTake);
      totalRealizedUnits += actualTake;
      inTransit.push({
        transferId: proposal.transferId,
        lotId: proposal.lotId,
        fromFacilityId: proposal.fromFacilityId,
        toFacilityId: proposal.toFacilityId,
        medicineId: proposal.medicineId,
        dispatchHour: proposal.dispatchHour,
        arrivalHour: proposal.arrivalHour,
        quantityUnits: actualTake,
        expiryHour: proposal.expiryHour,
      });
    }
  }

  return { inTransit, realizedQtyByLot, totalRealizedUnits };
}

function countPhysicalReserveBreaches(params: {
  readonly transferQtyByLot: ReadonlyMap<string, number>;
  readonly lotsById: ReadonlyMap<string, ObservedLot>;
  readonly physicalLotsByPair: ReadonlyMap<string, readonly ObservedLot[]>;
  readonly reserveRuleByPair: ReadonlyMap<string, DonorReserveRule>;
  readonly hourlyDemandByPair: ReadonlyMap<string, readonly HourlyDemandEntry[]>;
  readonly defaultProtectionWindowHours: number;
  readonly checkAvailableOverflow: boolean;
}): number {
  const {
    transferQtyByLot,
    lotsById,
    physicalLotsByPair,
    reserveRuleByPair,
    hourlyDemandByPair,
    defaultProtectionWindowHours,
    checkAvailableOverflow,
  } = params;

  const outboundPairs = new Set<string>();
  let breaches = 0;
  const overflowPairs = new Set<string>();

  for (const [lotId, qty] of transferQtyByLot.entries()) {
    if (qty <= 0) {
      continue;
    }
    const lot = lotsById.get(lotId);
    if (lot === undefined) {
      continue;
    }
    const pairKey = facilityMedicineKey(lot.facilityId, lot.medicineId);
    outboundPairs.add(pairKey);

    if (checkAvailableOverflow) {
      const physicalAvailable = Math.max(0, lot.observedTotalUnits - lot.committedUnits);
      if (qty > physicalAvailable) {
        overflowPairs.add(pairKey);
      }
    }
  }

  for (const pairKey of outboundPairs) {
    if (overflowPairs.has(pairKey)) {
      breaches += 1;
      continue;
    }
    const [facilityId, medicineId] = pairKey.split('::') as [string, string];
    const reserveRule = reserveRuleByPair.get(pairKey);
    const evalResult = evaluateDonorReserve({
      facilityId,
      medicineId,
      donorLots: physicalLotsByPair.get(pairKey) ?? [],
      hourlyDemand: hourlyDemandByPair.get(pairKey) ?? [],
      proposedTransfersByLot: transferQtyByLot,
      defaultProtectionWindowHours,
      ...(reserveRule !== undefined ? { reserveRule } : {}),
    });
    if (!evalResult.feasible) {
      breaches += 1;
    }
  }

  return breaches;
}

function runProcurementOnSimulation(
  scenario: ScenarioInput,
  baseline: BaselineProjectionResult,
  timelinesByPair: ReadonlyMap<string, readonly number[]>,
  procurementConfig: ProcurementConfig,
): { readonly plans: readonly ProcurementPlanResult[]; readonly totalBridgeGapUnits: number } {
  const plans: ProcurementPlanResult[] = [];
  let totalBridgeGapUnits = 0;

  for (const pair of baseline.byFacilityMedicine) {
    if (pair.firstShortageHour === null) {
      continue;
    }
    const timeline = timelinesByPair.get(facilityMedicineKey(pair.facilityId, pair.medicineId))!;
    const plan = planProcurement({
      facilityId: pair.facilityId,
      medicineId: pair.medicineId,
      netUnmetNeedTimeline: timeline,
      orderPlacedHour: procurementConfig.orderPlacedHour,
      leadTimeHours: procurementConfig.leadTimeHours,
      minOrderQty: procurementConfig.minOrderQty,
      lotMultiple: procurementConfig.lotMultiple,
      horizonHours: scenario.horizonHours,
    });
    plans.push(plan);
    totalBridgeGapUnits += plan.bridgeGapUnits;
  }

  return { plans, totalBridgeGapUnits };
}

function finalizePolicyRun(params: {
  readonly policy: PolicyId;
  readonly scenario: ScenarioInput;
  readonly baseline: BaselineProjectionResult;
  readonly shortagePairKeys: ReadonlySet<string>;
  readonly combinedHourlyDemand: readonly HourlyDemandEntry[];
  readonly physicalLotsById: ReadonlyMap<string, ObservedLot>;
  readonly physicalLotsByPair: ReadonlyMap<string, readonly ObservedLot[]>;
  readonly reserveRuleByPair: ReadonlyMap<string, DonorReserveRule>;
  readonly reserveHourlyDemandByPair: ReadonlyMap<string, readonly HourlyDemandEntry[]>;
  readonly worldTruthList: readonly WorldLotTruth[];
  readonly truthByLotId: ReadonlyMap<string, WorldLotTruth>;
  readonly allocation: AllocationResult;
  readonly verification: VerificationPlanResult | null;
  readonly verificationCount: number;
  readonly extraReasons: readonly DecisionReason[];
  readonly defaultProtectionWindowHours: number;
  readonly procurementConfig: ProcurementConfig;
}): PolicyRunResult {
  const {
    policy,
    scenario,
    baseline,
    shortagePairKeys,
    combinedHourlyDemand,
    physicalLotsById,
    physicalLotsByPair,
    reserveRuleByPair,
    reserveHourlyDemandByPair,
    worldTruthList,
    truthByLotId,
    allocation,
    verification,
    verificationCount,
    extraReasons,
    defaultProtectionWindowHours,
    procurementConfig,
  } = params;

  const proposedQtyByLot = new Map<string, number>();
  for (const proposal of allocation.proposals) {
    proposedQtyByLot.set(
      proposal.lotId,
      (proposedQtyByLot.get(proposal.lotId) ?? 0) + proposal.quantityUnits,
    );
  }

  const proposedReserveBreaches = countPhysicalReserveBreaches({
    transferQtyByLot: proposedQtyByLot,
    lotsById: physicalLotsById,
    physicalLotsByPair,
    reserveRuleByPair,
    hourlyDemandByPair: reserveHourlyDemandByPair,
    defaultProtectionWindowHours,
    checkAvailableOverflow: true,
  });

  const { inTransit, realizedQtyByLot, totalRealizedUnits } = computeRealizedPhysicalTransfers(
    allocation.proposals,
    scenario.observedLots,
    truthByLotId,
  );

  const realizedReserveBreaches = countPhysicalReserveBreaches({
    transferQtyByLot: realizedQtyByLot,
    lotsById: physicalLotsById,
    physicalLotsByPair,
    reserveRuleByPair,
    hourlyDemandByPair: reserveHourlyDemandByPair,
    defaultProtectionWindowHours,
    checkAvailableOverflow: false,
  });

  const { result: simulation, timelines: compactTimelines } = simulatePhysicalLedgerCompact(
    {
      horizonHours: scenario.horizonHours,
      facilities: scenario.facilities,
      medicines: scenario.medicines,
      observedLots: scenario.observedLots,
      scheduledProcurements: scenario.scheduledProcurements,
      hourlyDemand: combinedHourlyDemand,
      transfers: inTransit,
      worldTruth: worldTruthList,
    },
    shortagePairKeys,
  );

  const { plans: procurementPlans, totalBridgeGapUnits } = runProcurementOnSimulation(
    scenario,
    baseline,
    compactTimelines,
    procurementConfig,
  );

  const reasons: DecisionReason[] = [
    ...extraReasons,
    ...allocation.requestSummaries.flatMap((s) => s.reasons),
    ...procurementPlans.flatMap((p) => p.reasons),
  ];

  const metrics: PolicyMetrics = {
    policy,
    unmetUnits: simulation.totalUnmetUnits,
    proposedReserveBreaches,
    realizedReserveBreaches,
    expiryWasteUnits: simulation.totalExpiredWasteUnits,
    verificationCount,
    allocatedUnits: totalRealizedUnits,
    bridgeGapUnits: totalBridgeGapUnits,
    conservationValid: simulation.allHoursConserved,
  };

  return {
    policy,
    metrics,
    proposals: allocation.proposals,
    rejectedOptions: allocation.rejectedOptions,
    procurementPlans,
    reasons,
    simulation,
    allocation,
    verification,
  };
}

function formatClauseList(clauses: readonly string[]): string {
  if (clauses.length === 0) {
    return '';
  }
  if (clauses.length === 1) {
    return clauses[0]!;
  }
  if (clauses.length === 2) {
    return `${clauses[0]} and ${clauses[1]}`;
  }
  return `${clauses.slice(0, -1).join(', ')}, and ${clauses[clauses.length - 1]}`;
}

function capitalizeFirst(text: string): string {
  if (text.length === 0) {
    return text;
  }
  return `${text[0]!.toUpperCase()}${text.slice(1)}`;
}

function buildPriorityRationale(
  outcome: 'gain' | 'tie' | 'loss',
  realizedBreachDelta: number,
  unmetDelta: number,
): string {
  if (realizedBreachDelta < 0 && unmetDelta > 0) {
    return 'Priority ranking favors candidate (donor reserve protection outranks unmet units).';
  }
  if (realizedBreachDelta > 0 && unmetDelta < 0) {
    return 'Priority ranking favors baseline (donor reserve protection outranks unmet units).';
  }
  if (outcome === 'gain') {
    return 'Priority ranking favors candidate.';
  }
  if (outcome === 'loss') {
    return 'Priority ranking favors baseline.';
  }
  return 'Priority ranking is tied.';
}

/**
 * Compares candidate and baseline policy metrics.
 * Unbiased `comparisonLabel` separates pure gains ('benefit'), mixed outcomes ('trade-off'),
 * pure regressions ('disadvantage'), and equal metrics ('tie'), independent of priority ranking.
 */
export function summarizePolicyDelta(
  candidate: PolicyMetrics,
  baseline: PolicyMetrics,
): PolicyDeltaSummary {
  const unmetDelta = candidate.unmetUnits - baseline.unmetUnits;
  const realizedBreachDelta =
    candidate.realizedReserveBreaches - baseline.realizedReserveBreaches;
  const verificationCountDelta = candidate.verificationCount - baseline.verificationCount;
  const expiryWasteDelta = candidate.expiryWasteUnits - baseline.expiryWasteUnits;

  const improvements: string[] = [];
  const regressions: string[] = [];

  if (realizedBreachDelta < 0) {
    const n = Math.abs(realizedBreachDelta);
    improvements.push(`${n} fewer donor reserve ${n === 1 ? 'breach' : 'breaches'}`);
  } else if (realizedBreachDelta > 0) {
    regressions.push(
      `${realizedBreachDelta} more donor reserve ${realizedBreachDelta === 1 ? 'breach' : 'breaches'}`,
    );
  }

  if (unmetDelta < 0) {
    const n = Math.abs(unmetDelta);
    improvements.push(`${n} fewer unmet ${n === 1 ? 'unit' : 'units'}`);
  } else if (unmetDelta > 0) {
    regressions.push(`${unmetDelta} more unmet ${unmetDelta === 1 ? 'unit' : 'units'}`);
  }

  if (verificationCountDelta < 0) {
    const n = Math.abs(verificationCountDelta);
    improvements.push(`${n} fewer stock ${n === 1 ? 'check' : 'checks'}`);
  } else if (verificationCountDelta > 0) {
    regressions.push(
      `${verificationCountDelta} additional stock ${verificationCountDelta === 1 ? 'check' : 'checks'}`,
    );
  }

  if (expiryWasteDelta < 0) {
    const n = Math.abs(expiryWasteDelta);
    improvements.push(`${n} fewer expired ${n === 1 ? 'unit' : 'units'}`);
  } else if (expiryWasteDelta > 0) {
    regressions.push(`${expiryWasteDelta} more expired ${expiryWasteDelta === 1 ? 'unit' : 'units'}`);
  }

  let comparisonLabel: PolicyComparisonLabel = 'tie';
  if (improvements.length > 0 && regressions.length > 0) {
    comparisonLabel = 'trade-off';
  } else if (improvements.length > 0) {
    comparisonLabel = 'benefit';
  } else if (regressions.length > 0) {
    comparisonLabel = 'disadvantage';
  }

  let outcome: 'gain' | 'tie' | 'loss' = 'tie';
  if (realizedBreachDelta < 0 || (realizedBreachDelta === 0 && unmetDelta < 0)) {
    outcome = 'gain';
  } else if (
    realizedBreachDelta > 0 ||
    unmetDelta > 0 ||
    (realizedBreachDelta === 0 && unmetDelta === 0 && verificationCountDelta > 0)
  ) {
    outcome = 'loss';
  } else if (verificationCountDelta < 0) {
    outcome = 'gain';
  }

  const priorityRationale = buildPriorityRationale(outcome, realizedBreachDelta, unmetDelta);

  let summary: string;
  if (comparisonLabel === 'trade-off') {
    summary = `${capitalizeFirst(formatClauseList(improvements))}, but ${formatClauseList(regressions)}.`;
  } else if (comparisonLabel === 'benefit') {
    summary = `${capitalizeFirst(formatClauseList(improvements))} (no metric worsened).`;
  } else if (comparisonLabel === 'disadvantage') {
    summary = `${capitalizeFirst(formatClauseList(regressions))} (no metric improved).`;
  } else {
    summary = 'Same unmet demand, donor reserve breaches, check count, and expiry waste.';
  }

  return {
    baselinePolicy: baseline.policy,
    candidatePolicy: candidate.policy,
    unmetDelta,
    realizedBreachDelta,
    verificationCountDelta,
    expiryWasteDelta,
    comparisonLabel,
    outcome,
    priorityRationale,
    summary,
  };
}

export function evaluatePairedPolicies(
  scenario: ScenarioInput,
  category: ScenarioCategory = 'accurate_stock',
  options: PolicyEvaluationOptions = {},
): ScenarioPolicyComparison {
  const baseline = projectBaselineScenario(scenario);
  const combinedHourlyDemand =
    getBaselineCombinedHourlyDemand(baseline) ?? buildCombinedHourlyDemand(baseline);
  const requests = buildShortageRequests(scenario, baseline);
  const shortagePairKeys = new Set<string>();
  for (const pair of baseline.byFacilityMedicine) {
    if (pair.firstShortageHour !== null) {
      shortagePairKeys.add(facilityMedicineKey(pair.facilityId, pair.medicineId));
    }
  }
  const truthByLotId = getTruthMap(scenario.worldTruth);
  const physicalLots = buildPhysicalLots(scenario.observedLots, truthByLotId);

  const dispatchCutoffHour = scenario.dispatchCutoffHour ?? scenario.horizonHours;
  const defaultConfirmationHour = options.defaultConfirmationHour ?? scenario.asOfHour;
  const defaultProtectionWindowHours = options.defaultProtectionWindowHours ?? 0;
  const procurementConfig = options.procurementConfig ?? DEFAULT_PROCUREMENT_CONFIG;

  let maxProtectionWindowHours = defaultProtectionWindowHours;
  if (scenario.reserveRules !== undefined) {
    for (const rule of scenario.reserveRules) {
      if (
        rule.protectionWindowHours !== undefined &&
        rule.protectionWindowHours > maxProtectionWindowHours
      ) {
        maxProtectionWindowHours = rule.protectionWindowHours;
      }
    }
  }
  const reserveHourlyDemand =
    maxProtectionWindowHours > 0
      ? combinedHourlyDemand.filter((entry) => entry.hour >= 0 && entry.hour < maxProtectionWindowHours)
      : [];

  const physicalLotsById = new Map<string, ObservedLot>();
  const physicalLotsByPair = new Map<string, ObservedLot[]>();
  for (const lot of physicalLots) {
    physicalLotsById.set(lot.lotId, lot);
    const k = facilityMedicineKey(lot.facilityId, lot.medicineId);
    const list = physicalLotsByPair.get(k);
    if (list) {
      list.push(lot);
    } else {
      physicalLotsByPair.set(k, [lot]);
    }
  }
  const reserveRuleByPair = new Map<string, DonorReserveRule>();
  for (const rule of scenario.reserveRules ?? []) {
    reserveRuleByPair.set(facilityMedicineKey(rule.facilityId, rule.medicineId), rule);
  }
  const reserveHourlyDemandByPair = new Map<string, HourlyDemandEntry[]>();
  for (const entry of reserveHourlyDemand) {
    const k = facilityMedicineKey(entry.facilityId, entry.medicineId);
    const list = reserveHourlyDemandByPair.get(k);
    if (list) {
      list.push(entry);
    } else {
      reserveHourlyDemandByPair.set(k, [entry]);
    }
  }
  const worldTruthList: WorldLotTruth[] =
    scenario.worldTruth !== undefined
      ? [...scenario.worldTruth]
      : scenario.observedLots.map((l) => ({
          lotId: l.lotId,
          physicalTotalUnits: l.observedTotalUnits,
        }));

  // 1. Ledger-only: acts on observedTotalUnits without verification (zero checks)
  const sharedContext = prepareAllocationContext({
    facilities: scenario.facilities,
    medicines: scenario.medicines,
    observedLots: scenario.observedLots,
    routes: scenario.routes,
    requests,
    ...(scenario.reserveRules !== undefined ? { reserveRules: scenario.reserveRules } : {}),
    hourlyDemand: reserveHourlyDemand,
  });

  const ledgerAllConfirmed = new Set<string>(scenario.observedLots.map((l) => l.lotId));
  const ledgerAllocation = allocateTransfersWithContext(
    {
      asOfHour: scenario.asOfHour,
      facilities: scenario.facilities,
      medicines: scenario.medicines,
      observedLots: scenario.observedLots,
      routes: scenario.routes,
      requests,
      ...(scenario.reserveRules !== undefined ? { reserveRules: scenario.reserveRules } : {}),
      hourlyDemand: reserveHourlyDemand,
      ...(scenario.staleThresholdHours !== undefined
        ? { staleThresholdHours: scenario.staleThresholdHours }
        : {}),
      defaultProtectionWindowHours,
      confirmedLotIds: ledgerAllConfirmed,
    },
    sharedContext,
    true,
  );

  const ledgerOnlyResult = finalizePolicyRun({
    policy: 'ledger-only',
    scenario,
    baseline,
    shortagePairKeys,
    combinedHourlyDemand,
    physicalLotsById,
    physicalLotsByPair,
    reserveRuleByPair,
    reserveHourlyDemandByPair,
    worldTruthList,
    truthByLotId,
    allocation: ledgerAllocation,
    verification: null,
    verificationCount: 0,
    extraReasons: [],
    defaultProtectionWindowHours,
    procurementConfig,
  });

  // 2. Always-confirm: requires confirmation on every candidate donor lot regardless of staleness or swing
  const allLotsRequireConfirm: ObservedLot[] = scenario.observedLots.map((lot) => ({
    ...lot,
    verificationRequired: true,
  }));

  const alwaysPrePlan = planWithVerification({
    asOfHour: scenario.asOfHour,
    dispatchCutoffHour,
    ...(scenario.staleThresholdHours !== undefined
      ? { staleThresholdHours: scenario.staleThresholdHours }
      : {}),
    defaultConfirmationHour,
    alwaysConfirm: true,
    facilities: scenario.facilities,
    medicines: scenario.medicines,
    observedLots: allLotsRequireConfirm,
    routes: scenario.routes,
    requests,
    ...(scenario.reserveRules !== undefined ? { reserveRules: scenario.reserveRules } : {}),
    hourlyDemand: reserveHourlyDemand,
    defaultProtectionWindowHours,
    ...(options.expectedConfirmationHours !== undefined
      ? { expectedConfirmationHours: options.expectedConfirmationHours }
      : {}),
    precomputedContext: sharedContext,
  });

  const candidateDonorLotIds = new Set<string>();
  const requestFacilitiesByMed = new Map<string, Set<string>>();
  for (const req of requests) {
    if (req.unmetUnits > 0) {
      let set = requestFacilitiesByMed.get(req.medicineId);
      if (set === undefined) {
        set = new Set<string>();
        requestFacilitiesByMed.set(req.medicineId, set);
      }
      set.add(req.facilityId);
    }
  }
  for (const lot of scenario.observedLots) {
    const facSet = requestFacilitiesByMed.get(lot.medicineId);
    if (facSet !== undefined && (facSet.size > 1 || !facSet.has(lot.facilityId))) {
      candidateDonorLotIds.add(lot.lotId);
    }
  }

  // Every ranked check + every late excluded check on a candidate donor lot was attempted
  const alwaysCheckedLotIds = new Set<string>([
    ...alwaysPrePlan.rankedChecks
      .filter((c) => candidateDonorLotIds.has(c.lotId))
      .map((c) => c.lotId),
    ...alwaysPrePlan.excludedChecks
      .filter((e) => e.reason.code === 'CHECK_TOO_LATE' && candidateDonorLotIds.has(e.lotId))
      .map((e) => e.lotId),
  ]);

  const alwaysRevealedCounts: RevealedLotCount[] = [];
  for (const lot of scenario.observedLots) {
    if (!alwaysCheckedLotIds.has(lot.lotId)) {
      continue;
    }
    const truth = truthByLotId.get(lot.lotId);
    const revealedTotalUnits = truth !== undefined ? truth.physicalTotalUnits : lot.observedTotalUnits;
    const revealedAtHour =
      truth !== undefined && truth.countRevealedHour !== undefined
        ? truth.countRevealedHour
        : (options.expectedConfirmationHours?.get(lot.lotId) ?? defaultConfirmationHour);
    alwaysRevealedCounts.push({
      lotId: lot.lotId,
      revealedTotalUnits,
      revealedAtHour,
    });
  }

  const alwaysPlan = planWithVerification({
    asOfHour: scenario.asOfHour,
    dispatchCutoffHour,
    ...(scenario.staleThresholdHours !== undefined
      ? { staleThresholdHours: scenario.staleThresholdHours }
      : {}),
    defaultConfirmationHour,
    alwaysConfirm: true,
    facilities: scenario.facilities,
    medicines: scenario.medicines,
    observedLots: allLotsRequireConfirm,
    routes: scenario.routes,
    requests,
    ...(scenario.reserveRules !== undefined ? { reserveRules: scenario.reserveRules } : {}),
    hourlyDemand: reserveHourlyDemand,
    defaultProtectionWindowHours,
    ...(options.expectedConfirmationHours !== undefined
      ? { expectedConfirmationHours: options.expectedConfirmationHours }
      : {}),
    revealedCounts: alwaysRevealedCounts,
    precomputedPrePlan: alwaysPrePlan,
    precomputedContext: sharedContext,
  });

  const alwaysConfirmResult = finalizePolicyRun({
    policy: 'always-confirm',
    scenario,
    baseline,
    shortagePairKeys,
    combinedHourlyDemand,
    physicalLotsById,
    physicalLotsByPair,
    reserveRuleByPair,
    reserveHourlyDemandByPair,
    worldTruthList,
    truthByLotId,
    allocation: alwaysPlan.finalAllocation,
    verification: alwaysPlan,
    verificationCount: alwaysCheckedLotIds.size,
    extraReasons: alwaysPlan.reasons,
    defaultProtectionWindowHours,
    procurementConfig,
  });

  // 3. Targeted-verification: only verifies timely stale lots with decisionSwingUnits > 0
  const targetedPrePlan = planWithVerification({
    asOfHour: scenario.asOfHour,
    dispatchCutoffHour,
    ...(scenario.staleThresholdHours !== undefined
      ? { staleThresholdHours: scenario.staleThresholdHours }
      : {}),
    defaultConfirmationHour,
    alwaysConfirm: false,
    facilities: scenario.facilities,
    medicines: scenario.medicines,
    observedLots: scenario.observedLots,
    routes: scenario.routes,
    requests,
    ...(scenario.reserveRules !== undefined ? { reserveRules: scenario.reserveRules } : {}),
    hourlyDemand: reserveHourlyDemand,
    defaultProtectionWindowHours,
    ...(options.expectedConfirmationHours !== undefined
      ? { expectedConfirmationHours: options.expectedConfirmationHours }
      : {}),
    precomputedContext: sharedContext,
  });

  const targetedCheckedLotIds = new Set<string>(
    targetedPrePlan.rankedChecks.map((c) => c.lotId),
  );
  const targetedRevealedCounts: RevealedLotCount[] = [];
  for (const lot of scenario.observedLots) {
    if (!targetedCheckedLotIds.has(lot.lotId)) {
      continue;
    }
    const truth = truthByLotId.get(lot.lotId);
    const revealedTotalUnits = truth !== undefined ? truth.physicalTotalUnits : lot.observedTotalUnits;
    const revealedAtHour =
      truth !== undefined && truth.countRevealedHour !== undefined
        ? truth.countRevealedHour
        : (options.expectedConfirmationHours?.get(lot.lotId) ?? defaultConfirmationHour);
    targetedRevealedCounts.push({
      lotId: lot.lotId,
      revealedTotalUnits,
      revealedAtHour,
    });
  }

  const targetedPlan = planWithVerification({
    asOfHour: scenario.asOfHour,
    dispatchCutoffHour,
    ...(scenario.staleThresholdHours !== undefined
      ? { staleThresholdHours: scenario.staleThresholdHours }
      : {}),
    defaultConfirmationHour,
    alwaysConfirm: false,
    facilities: scenario.facilities,
    medicines: scenario.medicines,
    observedLots: scenario.observedLots,
    routes: scenario.routes,
    requests,
    ...(scenario.reserveRules !== undefined ? { reserveRules: scenario.reserveRules } : {}),
    hourlyDemand: reserveHourlyDemand,
    defaultProtectionWindowHours,
    ...(options.expectedConfirmationHours !== undefined
      ? { expectedConfirmationHours: options.expectedConfirmationHours }
      : {}),
    revealedCounts: targetedRevealedCounts,
    precomputedPrePlan: targetedPrePlan,
    precomputedContext: sharedContext,
  });

  const targetedResult = finalizePolicyRun({
    policy: 'targeted-verification',
    scenario,
    baseline,
    shortagePairKeys,
    combinedHourlyDemand,
    physicalLotsById,
    physicalLotsByPair,
    reserveRuleByPair,
    reserveHourlyDemandByPair,
    worldTruthList,
    truthByLotId,
    allocation: targetedPlan.finalAllocation,
    verification: targetedPlan,
    verificationCount: targetedCheckedLotIds.size,
    extraReasons: targetedPlan.reasons,
    defaultProtectionWindowHours,
    procurementConfig,
  });

  const gainsAndLosses: PolicyDeltaSummary[] = [
    summarizePolicyDelta(targetedResult.metrics, ledgerOnlyResult.metrics),
    summarizePolicyDelta(targetedResult.metrics, alwaysConfirmResult.metrics),
  ];

  return {
    scenarioId: scenario.scenarioId,
    label: scenario.label,
    category,
    baseline,
    resultsByPolicy: {
      'ledger-only': ledgerOnlyResult,
      'always-confirm': alwaysConfirmResult,
      'targeted-verification': targetedResult,
    },
    gainsAndLosses,
  };
}

function emptyAggregate(policy: PolicyId): {
  policy: PolicyId;
  totalUnmetUnits: number;
  totalProposedReserveBreaches: number;
  totalRealizedReserveBreaches: number;
  totalExpiryWasteUnits: number;
  totalVerificationCount: number;
  totalAllocatedUnits: number;
  totalBridgeGapUnits: number;
  worstCaseUnmetUnits: number;
  worstCaseRealizedBreaches: number;
  worstCaseExpiryWasteUnits: number;
  worstCaseBridgeGapUnits: number;
  allConserved: boolean;
} {
  return {
    policy,
    totalUnmetUnits: 0,
    totalProposedReserveBreaches: 0,
    totalRealizedReserveBreaches: 0,
    totalExpiryWasteUnits: 0,
    totalVerificationCount: 0,
    totalAllocatedUnits: 0,
    totalBridgeGapUnits: 0,
    worstCaseUnmetUnits: 0,
    worstCaseRealizedBreaches: 0,
    worstCaseExpiryWasteUnits: 0,
    worstCaseBridgeGapUnits: 0,
    allConserved: true,
  };
}

export function evaluatePairedPoliciesSuite(
  scenarios: readonly PairedScenarioDefinition[],
): PolicyBenchmarkReport {
  if (scenarios.length > MAX_SCENARIOS) {
    throw new Error(
      `BOUND_EXCEEDED: scenarios count (${scenarios.length}) exceeds MAX_SCENARIOS (${MAX_SCENARIOS}).`,
    );
  }
  const scenarioComparisons: ScenarioPolicyComparison[] = [];
  const agg = {
    'ledger-only': emptyAggregate('ledger-only'),
    'always-confirm': emptyAggregate('always-confirm'),
    'targeted-verification': emptyAggregate('targeted-verification'),
  };

  const gainsSummary: string[] = [];
  const lossesSummary: string[] = [];

  for (const def of scenarios) {
    const comparison = evaluatePairedPolicies(def.scenario, def.category, def.options);
    scenarioComparisons.push(comparison);

    for (const policy of ['ledger-only', 'always-confirm', 'targeted-verification'] as const) {
      const m = comparison.resultsByPolicy[policy].metrics;
      const target = agg[policy];
      target.totalUnmetUnits += m.unmetUnits;
      target.totalProposedReserveBreaches += m.proposedReserveBreaches;
      target.totalRealizedReserveBreaches += m.realizedReserveBreaches;
      target.totalExpiryWasteUnits += m.expiryWasteUnits;
      target.totalVerificationCount += m.verificationCount;
      target.totalAllocatedUnits += m.allocatedUnits;
      target.totalBridgeGapUnits += m.bridgeGapUnits;
      target.worstCaseUnmetUnits = Math.max(target.worstCaseUnmetUnits, m.unmetUnits);
      target.worstCaseRealizedBreaches = Math.max(
        target.worstCaseRealizedBreaches,
        m.realizedReserveBreaches,
      );
      target.worstCaseExpiryWasteUnits = Math.max(
        target.worstCaseExpiryWasteUnits,
        m.expiryWasteUnits,
      );
      target.worstCaseBridgeGapUnits = Math.max(target.worstCaseBridgeGapUnits, m.bridgeGapUnits);
      target.allConserved = target.allConserved && m.conservationValid;
    }

    for (const delta of comparison.gainsAndLosses) {
      if (delta.outcome === 'gain') {
        gainsSummary.push(`[${def.scenario.scenarioId}] ${delta.summary}`);
      } else if (delta.outcome === 'loss') {
        lossesSummary.push(`[${def.scenario.scenarioId}] ${delta.summary}`);
      }
    }
  }

  return {
    scenarioComparisons,
    aggregatesByPolicy: agg,
    gainsSummary,
    lossesSummary,
  };
}
