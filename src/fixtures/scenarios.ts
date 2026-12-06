import type { PairedScenarioDefinition } from '../domain/policies';
import type { DailyUsageObservation, ScenarioInput } from '../domain/types';
import { GOLDEN_VERIFY_BEFORE_TRANSFER, type GoldenCaseId } from './golden';

function buildConstantDailyHistory(
  facilityId: string,
  medicineId: string,
  days: number,
  dailyUnits: number,
): DailyUsageObservation[] {
  return Array.from({ length: days }, (_, idx) => ({
    facilityId,
    medicineId,
    dayIndex: idx - days,
    observedUnits: dailyUnits,
    stockoutCensored: false,
  }));
}

export function createGoldenScenario(caseId: GoldenCaseId = 'confirmed_surplus'): PairedScenarioDefinition {
  const common = GOLDEN_VERIFY_BEFORE_TRANSFER.common;
  const goldenCase = GOLDEN_VERIFY_BEFORE_TRANSFER.cases.find((c) => c.id === caseId);
  if (goldenCase === undefined) {
    throw new Error(`Unknown golden caseId: ${caseId}`);
  }

  // 66/day expands via forecast.ts into 3/hr for h%24 in [0,18) and 2/hr for [18,24):
  // [0, 36) = 66 + 36 = 102 units; [36, 48) = 18 + 12 = 30 units; [48, 72) = 66 units (covered by PROC-A-48).
  const scenario: ScenarioInput = {
    scenarioId: `golden-${goldenCase.id}`,
    label: `Golden Verify Before Transfer — ${goldenCase.label}`,
    source: GOLDEN_VERIFY_BEFORE_TRANSFER.sourceLabel,
    originIsoUtc: '2026-12-06T00:00:00Z',
    asOfHour: 24,
    horizonHours: 72,
    dispatchCutoffHour: common.dispatch_cutoff_hour,
    staleThresholdHours: 12,
    facilities: [
      { facilityId: 'A', name: 'Clinic A (Recipient)', supportedStorageTypes: ['ambient'], role: 'recipient' },
      { facilityId: 'B', name: 'District Hub B (Primary)', supportedStorageTypes: ['ambient'], role: 'donor' },
      { facilityId: 'C', name: 'Reserve Depot C (Fallback)', supportedStorageTypes: ['ambient'], role: 'donor' },
    ],
    medicines: [
      {
        medicineId: 'X',
        name: 'Amoxicillin 500mg',
        storageType: 'ambient',
        minShelfLifeAfterArrivalHours: 12,
        unitLabel: 'packs',
      },
    ],
    observedLots: [
      {
        lotId: 'LOT-A1',
        facilityId: 'A',
        medicineId: 'X',
        observedTotalUnits: 102,
        committedUnits: 0,
        countTimestampHour: 24,
        expiryHour: 240,
      },
      {
        lotId: 'LOT-B1',
        facilityId: 'B',
        medicineId: 'X',
        observedTotalUnits: common.ledger_eligible_units,
        committedUnits: 0,
        countTimestampHour: 0,
        expiryHour: 240,
        plausibleLowUnits: 45,
        plausibleHighUnits: 95,
        verificationRequired: true,
        minimumRetainedUnits: common.minimum_retained_units,
      },
      {
        lotId: 'LOT-C1',
        facilityId: 'C',
        medicineId: 'X',
        observedTotalUnits: common.alternate_available_units,
        committedUnits: 0,
        countTimestampHour: 24,
        expiryHour: 240,
        minimumRetainedUnits: 0,
      },
    ],
    worldTruth: [
      { lotId: 'LOT-A1', physicalTotalUnits: 102, countRevealedHour: 24 },
      {
        lotId: 'LOT-B1',
        physicalTotalUnits: goldenCase.physical_eligible_units,
        countRevealedHour: goldenCase.count_revealed_hour,
      },
      { lotId: 'LOT-C1', physicalTotalUnits: common.alternate_available_units, countRevealedHour: 4 },
    ],
    routes: [
      {
        routeId: 'R-BA',
        fromFacilityId: 'B',
        toFacilityId: 'A',
        travelHours: common.travel_hours,
        capacityUnits: 60,
        available: true,
        supportedStorageTypes: ['ambient'],
      },
      {
        routeId: 'R-CA',
        fromFacilityId: 'C',
        toFacilityId: 'A',
        travelHours: common.travel_hours,
        capacityUnits: 30,
        available: true,
        supportedStorageTypes: ['ambient'],
      },
    ],
    scheduledProcurements: [
      {
        procurementId: 'PROC-A-48',
        facilityId: 'A',
        medicineId: 'X',
        arrivalHour: 48,
        quantityUnits: 66,
        expiryHour: 240,
      },
    ],
    dailyUsageHistory: buildConstantDailyHistory('A', 'X', 28, 66),
    hourlyDemand: [],
    reserveRules: [
      {
        facilityId: 'B',
        medicineId: 'X',
        minimumRetainedUnits: common.minimum_retained_units,
        protectionWindowHours: 24,
      },
    ],
  };

  return {
    scenario,
    category: 'golden',
    description: GOLDEN_VERIFY_BEFORE_TRANSFER.description,
    expectedTakeaway: `Expected B=${goldenCase.expected.B}, C=${goldenCase.expected.C}, residual_gap=${goldenCase.expected.residual_gap}.`,
    options: {
      defaultConfirmationHour: 4,
      defaultProtectionWindowHours: 24,
      procurementConfig: {
        orderPlacedHour: 0,
        leadTimeHours: 48,
        minOrderQty: 0,
        lotMultiple: 1,
      },
    },
  };
}

export const PAIRED_BENCHMARK_SCENARIOS: readonly PairedScenarioDefinition[] = [
  {
    scenario: {
      scenarioId: 'accurate_stock',
      label: 'Accurate Fresh Ledger Stock',
      source: 'Synthetic Benchmark Suite (Simulated)',
      originIsoUtc: '2026-12-06T00:00:00Z',
      asOfHour: 24,
      horizonHours: 72,
      dispatchCutoffHour: 12,
      staleThresholdHours: 12,
      facilities: [
        { facilityId: 'A', name: 'Clinic A', supportedStorageTypes: ['ambient'] },
        { facilityId: 'B', name: 'Hub B', supportedStorageTypes: ['ambient'] },
      ],
      medicines: [
        { medicineId: 'X', name: 'Amoxicillin', storageType: 'ambient', minShelfLifeAfterArrivalHours: 12 },
      ],
      observedLots: [
        { lotId: 'LOT-A1', facilityId: 'A', medicineId: 'X', observedTotalUnits: 102, committedUnits: 0, countTimestampHour: 24, expiryHour: 240 },
        { lotId: 'LOT-B1', facilityId: 'B', medicineId: 'X', observedTotalUnits: 80, committedUnits: 0, countTimestampHour: 24, expiryHour: 240, minimumRetainedUnits: 45 },
      ],
      worldTruth: [
        { lotId: 'LOT-A1', physicalTotalUnits: 102, countRevealedHour: 24 },
        { lotId: 'LOT-B1', physicalTotalUnits: 80, countRevealedHour: 4 },
      ],
      routes: [
        { routeId: 'R-BA', fromFacilityId: 'B', toFacilityId: 'A', travelHours: 8, capacityUnits: 60, available: true, supportedStorageTypes: ['ambient'] },
      ],
      scheduledProcurements: [
        { procurementId: 'PROC-A-48', facilityId: 'A', medicineId: 'X', arrivalHour: 48, quantityUnits: 66, expiryHour: 240 },
      ],
      dailyUsageHistory: buildConstantDailyHistory('A', 'X', 28, 66),
      hourlyDemand: [],
    },
    category: 'accurate_stock',
    description: 'Ledger counts are fresh and match physical stock.',
    expectedTakeaway: 'Targeted verification runs 0 checks and matches ledger-only while avoiding always-confirm overhead.',
    options: { defaultConfirmationHour: 4 },
  },
  {
    ...createGoldenScenario('limited_surplus'),
    scenario: {
      ...createGoldenScenario('limited_surplus').scenario,
      scenarioId: 'stale_overcount',
      label: 'Stale Overcount (90 Ledger vs 50 Physical)',
    },
    category: 'stale_overcount',
    description: 'Stale ledger overstates Hub B stock (90 observed vs 50 physical, reserve floor 45).',
    expectedTakeaway: 'Ledger-only breaches Hub B reserve; targeted verification protects reserve and deploys fallback C.',
  },
  {
    scenario: {
      scenarioId: 'stale_undercount',
      label: 'Stale Undercount (55 Ledger vs 95 Physical)',
      source: 'Synthetic Benchmark Suite (Simulated)',
      originIsoUtc: '2026-12-06T00:00:00Z',
      asOfHour: 24,
      horizonHours: 72,
      dispatchCutoffHour: 12,
      staleThresholdHours: 12,
      facilities: [
        { facilityId: 'A', name: 'Clinic A', supportedStorageTypes: ['ambient'] },
        { facilityId: 'B', name: 'Hub B', supportedStorageTypes: ['ambient'] },
      ],
      medicines: [
        { medicineId: 'X', name: 'Amoxicillin', storageType: 'ambient', minShelfLifeAfterArrivalHours: 12 },
      ],
      observedLots: [
        { lotId: 'LOT-A1', facilityId: 'A', medicineId: 'X', observedTotalUnits: 102, committedUnits: 0, countTimestampHour: 24, expiryHour: 240 },
        {
          lotId: 'LOT-B1',
          facilityId: 'B',
          medicineId: 'X',
          observedTotalUnits: 55,
          committedUnits: 0,
          countTimestampHour: 0,
          expiryHour: 240,
          plausibleLowUnits: 45,
          plausibleHighUnits: 95,
          verificationRequired: true,
          minimumRetainedUnits: 45,
        },
      ],
      worldTruth: [
        { lotId: 'LOT-A1', physicalTotalUnits: 102, countRevealedHour: 24 },
        { lotId: 'LOT-B1', physicalTotalUnits: 95, countRevealedHour: 4 },
      ],
      routes: [
        { routeId: 'R-BA', fromFacilityId: 'B', toFacilityId: 'A', travelHours: 8, capacityUnits: 60, available: true, supportedStorageTypes: ['ambient'] },
      ],
      scheduledProcurements: [
        { procurementId: 'PROC-A-48', facilityId: 'A', medicineId: 'X', arrivalHour: 48, quantityUnits: 66, expiryHour: 240 },
      ],
      dailyUsageHistory: buildConstantDailyHistory('A', 'X', 28, 66),
      hourlyDemand: [],
    },
    category: 'stale_undercount',
    description: 'Stale ledger understates Hub B stock (55 observed vs 95 physical).',
    expectedTakeaway: 'Targeted check unlocks hidden physical surplus and closes the entire 30-unit bridge gap.',
    options: { defaultConfirmationHour: 4 },
  },
  {
    scenario: {
      scenarioId: 'no_feasible_donor',
      label: 'No Feasible Donor (Exhausted Reserves & Commitments)',
      source: 'Synthetic Benchmark Suite (Simulated)',
      originIsoUtc: '2026-12-06T00:00:00Z',
      asOfHour: 24,
      horizonHours: 72,
      dispatchCutoffHour: 12,
      staleThresholdHours: 12,
      facilities: [
        { facilityId: 'A', name: 'Clinic A', supportedStorageTypes: ['ambient'] },
        { facilityId: 'B', name: 'Hub B', supportedStorageTypes: ['ambient'] },
        { facilityId: 'C', name: 'Depot C', supportedStorageTypes: ['ambient'] },
      ],
      medicines: [
        { medicineId: 'X', name: 'Amoxicillin', storageType: 'ambient', minShelfLifeAfterArrivalHours: 12 },
      ],
      observedLots: [
        { lotId: 'LOT-A1', facilityId: 'A', medicineId: 'X', observedTotalUnits: 102, committedUnits: 0, countTimestampHour: 24, expiryHour: 240 },
        { lotId: 'LOT-B1', facilityId: 'B', medicineId: 'X', observedTotalUnits: 45, committedUnits: 0, countTimestampHour: 24, expiryHour: 240, minimumRetainedUnits: 45 },
        { lotId: 'LOT-C1', facilityId: 'C', medicineId: 'X', observedTotalUnits: 15, committedUnits: 15, countTimestampHour: 24, expiryHour: 240 },
      ],
      worldTruth: [
        { lotId: 'LOT-A1', physicalTotalUnits: 102, countRevealedHour: 24 },
        { lotId: 'LOT-B1', physicalTotalUnits: 45, countRevealedHour: 4 },
        { lotId: 'LOT-C1', physicalTotalUnits: 15, countRevealedHour: 4 },
      ],
      routes: [
        { routeId: 'R-BA', fromFacilityId: 'B', toFacilityId: 'A', travelHours: 8, capacityUnits: 60, available: true, supportedStorageTypes: ['ambient'] },
        { routeId: 'R-CA', fromFacilityId: 'C', toFacilityId: 'A', travelHours: 8, capacityUnits: 30, available: true, supportedStorageTypes: ['ambient'] },
      ],
      scheduledProcurements: [
        { procurementId: 'PROC-A-48', facilityId: 'A', medicineId: 'X', arrivalHour: 48, quantityUnits: 66, expiryHour: 240 },
      ],
      dailyUsageHistory: buildConstantDailyHistory('A', 'X', 28, 66),
      hourlyDemand: [],
    },
    category: 'no_feasible_donor',
    description: 'All candidate donors are constrained by reserves or outbound commitments.',
    expectedTakeaway: 'Emits NO_FEASIBLE_DONOR and RESIDUAL_GAP without wasting checks.',
    options: { defaultConfirmationHour: 4 },
  },
  {
    scenario: {
      scenarioId: 'simultaneous_requests',
      label: 'Simultaneous Requests Competing for Donor Headroom',
      source: 'Synthetic Benchmark Suite (Simulated)',
      originIsoUtc: '2026-12-06T00:00:00Z',
      asOfHour: 0,
      horizonHours: 48,
      dispatchCutoffHour: 12,
      staleThresholdHours: 12,
      facilities: [
        { facilityId: 'A', name: 'Clinic A', supportedStorageTypes: ['ambient'] },
        { facilityId: 'D', name: 'Clinic D', supportedStorageTypes: ['ambient'] },
        { facilityId: 'B', name: 'Hub B', supportedStorageTypes: ['ambient'] },
      ],
      medicines: [
        { medicineId: 'X', name: 'Amoxicillin', storageType: 'ambient', minShelfLifeAfterArrivalHours: 6 },
      ],
      observedLots: [
        { lotId: 'LOT-B1', facilityId: 'B', medicineId: 'X', observedTotalUnits: 60, committedUnits: 0, countTimestampHour: 0, expiryHour: 200, minimumRetainedUnits: 30 },
      ],
      worldTruth: [{ lotId: 'LOT-B1', physicalTotalUnits: 60, countRevealedHour: 2 }],
      routes: [
        { routeId: 'R-BA', fromFacilityId: 'B', toFacilityId: 'A', travelHours: 4, capacityUnits: 40, available: true, supportedStorageTypes: ['ambient'] },
        { routeId: 'R-BD', fromFacilityId: 'B', toFacilityId: 'D', travelHours: 4, capacityUnits: 40, available: true, supportedStorageTypes: ['ambient'] },
      ],
      scheduledProcurements: [],
      dailyUsageHistory: [],
      hourlyDemand: [
        { facilityId: 'D', medicineId: 'X', hour: 24, demandUnits: 20 },
        { facilityId: 'A', medicineId: 'X', hour: 36, demandUnits: 20 },
      ],
    },
    category: 'simultaneous_requests',
    description: 'Clinics A and D both need 20 units while Hub B has only 30 units of transferable surplus.',
    expectedTakeaway: 'Shared ledger protects cumulative donor reserve (30 total shipped, 0 reserve breaches).',
    options: { defaultConfirmationHour: 2 },
  },
  {
    scenario: {
      scenarioId: 'route_outage',
      label: 'Primary Route Outage with Fallback Reroute',
      source: 'Synthetic Benchmark Suite (Simulated)',
      originIsoUtc: '2026-12-06T00:00:00Z',
      asOfHour: 24,
      horizonHours: 72,
      dispatchCutoffHour: 12,
      staleThresholdHours: 12,
      facilities: [
        { facilityId: 'A', name: 'Clinic A', supportedStorageTypes: ['ambient'] },
        { facilityId: 'B', name: 'Hub B', supportedStorageTypes: ['ambient'] },
        { facilityId: 'C', name: 'Depot C', supportedStorageTypes: ['ambient'] },
      ],
      medicines: [
        { medicineId: 'X', name: 'Amoxicillin', storageType: 'ambient', minShelfLifeAfterArrivalHours: 12 },
      ],
      observedLots: [
        { lotId: 'LOT-A1', facilityId: 'A', medicineId: 'X', observedTotalUnits: 102, committedUnits: 0, countTimestampHour: 24, expiryHour: 240 },
        { lotId: 'LOT-B1', facilityId: 'B', medicineId: 'X', observedTotalUnits: 90, committedUnits: 0, countTimestampHour: 24, expiryHour: 240, minimumRetainedUnits: 45 },
        { lotId: 'LOT-C1', facilityId: 'C', medicineId: 'X', observedTotalUnits: 12, committedUnits: 0, countTimestampHour: 24, expiryHour: 240 },
      ],
      worldTruth: [
        { lotId: 'LOT-A1', physicalTotalUnits: 102, countRevealedHour: 24 },
        { lotId: 'LOT-B1', physicalTotalUnits: 90, countRevealedHour: 4 },
        { lotId: 'LOT-C1', physicalTotalUnits: 12, countRevealedHour: 4 },
      ],
      routes: [
        { routeId: 'R-BA', fromFacilityId: 'B', toFacilityId: 'A', travelHours: 8, capacityUnits: 60, available: false, supportedStorageTypes: ['ambient'] },
        { routeId: 'R-CA', fromFacilityId: 'C', toFacilityId: 'A', travelHours: 8, capacityUnits: 30, available: true, supportedStorageTypes: ['ambient'] },
      ],
      scheduledProcurements: [
        { procurementId: 'PROC-A-48', facilityId: 'A', medicineId: 'X', arrivalHour: 48, quantityUnits: 66, expiryHour: 240 },
      ],
      dailyUsageHistory: buildConstantDailyHistory('A', 'X', 28, 66),
      hourlyDemand: [],
    },
    category: 'route_outage',
    description: 'Primary corridor B -> A is unavailable; Depot C provides partial fallback.',
    expectedTakeaway: 'Rejects B -> A with ROUTE_UNAVAILABLE, skips pointless check on B, dispatches C=12.',
    options: { defaultConfirmationHour: 4 },
  },
  {
    scenario: {
      scenarioId: 'supplier_delay',
      label: 'Delayed Supplier Delivery Past First Shortage',
      source: 'Synthetic Benchmark Suite (Simulated)',
      originIsoUtc: '2026-12-06T00:00:00Z',
      asOfHour: 0,
      horizonHours: 72,
      dispatchCutoffHour: 12,
      staleThresholdHours: 12,
      facilities: [
        { facilityId: 'A', name: 'Clinic A', supportedStorageTypes: ['ambient'] },
      ],
      medicines: [
        { medicineId: 'X', name: 'Amoxicillin', storageType: 'ambient', minShelfLifeAfterArrivalHours: 12 },
      ],
      observedLots: [
        { lotId: 'LOT-A1', facilityId: 'A', medicineId: 'X', observedTotalUnits: 20, committedUnits: 0, countTimestampHour: 0, expiryHour: 240 },
      ],
      worldTruth: [{ lotId: 'LOT-A1', physicalTotalUnits: 20, countRevealedHour: 0 }],
      routes: [],
      scheduledProcurements: [
        { procurementId: 'PROC-LATE', facilityId: 'A', medicineId: 'X', arrivalHour: 48, quantityUnits: 100, expiryHour: 240 },
      ],
      dailyUsageHistory: [],
      hourlyDemand: [
        { facilityId: 'A', medicineId: 'X', hour: 10, demandUnits: 20 },
        { facilityId: 'A', medicineId: 'X', hour: 20, demandUnits: 15 },
        { facilityId: 'A', medicineId: 'X', hour: 30, demandUnits: 10 },
        { facilityId: 'A', medicineId: 'X', hour: 55, demandUnits: 30 },
      ],
    },
    category: 'supplier_delay',
    description: 'Scheduled supplier delivery arrives at hour 48, after shortages begin at hour 20.',
    expectedTakeaway: 'Late delivery covers hour 55 demand but never retroactively offsets the 25-unit bridge gap.',
    options: {
      defaultConfirmationHour: 0,
      procurementConfig: { orderPlacedHour: 0, leadTimeHours: 48, minOrderQty: 10, lotMultiple: 5 },
    },
  },
  {
    scenario: {
      scenarioId: 'expiry_loss',
      label: 'Short-Dated Stock & Protection-Window Expiry Loss',
      source: 'Synthetic Benchmark Suite (Simulated)',
      originIsoUtc: '2026-12-06T00:00:00Z',
      asOfHour: 0,
      horizonHours: 48,
      dispatchCutoffHour: 8,
      staleThresholdHours: 12,
      facilities: [
        { facilityId: 'A', name: 'Clinic A', supportedStorageTypes: ['ambient'] },
        { facilityId: 'B', name: 'Hub B', supportedStorageTypes: ['ambient'] },
      ],
      medicines: [
        { medicineId: 'X', name: 'Amoxicillin', storageType: 'ambient', minShelfLifeAfterArrivalHours: 12 },
      ],
      observedLots: [
        { lotId: 'LOT-B-EXP', facilityId: 'B', medicineId: 'X', observedTotalUnits: 20, committedUnits: 0, countTimestampHour: 0, expiryHour: 8 },
        { lotId: 'LOT-B-GOOD', facilityId: 'B', medicineId: 'X', observedTotalUnits: 50, committedUnits: 0, countTimestampHour: 0, expiryHour: 200 },
      ],
      worldTruth: [
        { lotId: 'LOT-B-EXP', physicalTotalUnits: 20, countRevealedHour: 0 },
        { lotId: 'LOT-B-GOOD', physicalTotalUnits: 50, countRevealedHour: 0 },
      ],
      routes: [
        { routeId: 'R-BA', fromFacilityId: 'B', toFacilityId: 'A', travelHours: 8, capacityUnits: 50, available: true, supportedStorageTypes: ['ambient'] },
      ],
      scheduledProcurements: [],
      dailyUsageHistory: [],
      hourlyDemand: [
        { facilityId: 'A', medicineId: 'X', hour: 30, demandUnits: 30 },
        ...Array.from({ length: 24 }, (_, hour) => ({
          facilityId: 'B',
          medicineId: 'X',
          hour,
          demandUnits: 1,
        })),
      ],
      reserveRules: [
        { facilityId: 'B', medicineId: 'X', protectionWindowHours: 24, bufferUnits: 20 },
      ],
    },
    category: 'expiry_loss',
    description: 'Donor B holds an expiring lot (h=8) and must retain buffer + 24h donor demand.',
    expectedTakeaway: 'Expiring lot is rejected for arrival (EXPIRY_AT_ARRIVAL) and reserve protects donor demand + buffer.',
    options: { defaultConfirmationHour: 0, defaultProtectionWindowHours: 24 },
  },
  {
    scenario: {
      scenarioId: 'verification_no_benefit',
      label: 'Stale Count with Zero Decision Swing',
      source: 'Synthetic Benchmark Suite (Simulated)',
      originIsoUtc: '2026-12-06T00:00:00Z',
      asOfHour: 24,
      horizonHours: 72,
      dispatchCutoffHour: 12,
      staleThresholdHours: 12,
      facilities: [
        { facilityId: 'A', name: 'Clinic A', supportedStorageTypes: ['ambient'] },
        { facilityId: 'B', name: 'Hub B', supportedStorageTypes: ['ambient'] },
      ],
      medicines: [
        { medicineId: 'X', name: 'Amoxicillin', storageType: 'ambient', minShelfLifeAfterArrivalHours: 12 },
      ],
      observedLots: [
        { lotId: 'LOT-A1', facilityId: 'A', medicineId: 'X', observedTotalUnits: 102, committedUnits: 0, countTimestampHour: 24, expiryHour: 240 },
        {
          lotId: 'LOT-B1',
          facilityId: 'B',
          medicineId: 'X',
          observedTotalUnits: 200,
          committedUnits: 0,
          countTimestampHour: 0,
          expiryHour: 240,
          plausibleLowUnits: 150,
          plausibleHighUnits: 250,
          verificationRequired: true,
          minimumRetainedUnits: 45,
        },
      ],
      worldTruth: [
        { lotId: 'LOT-A1', physicalTotalUnits: 102, countRevealedHour: 24 },
        { lotId: 'LOT-B1', physicalTotalUnits: 190, countRevealedHour: 4 },
      ],
      routes: [
        { routeId: 'R-BA', fromFacilityId: 'B', toFacilityId: 'A', travelHours: 8, capacityUnits: 60, available: true, supportedStorageTypes: ['ambient'] },
      ],
      scheduledProcurements: [
        { procurementId: 'PROC-A-48', facilityId: 'A', medicineId: 'X', arrivalHour: 48, quantityUnits: 66, expiryHour: 240 },
      ],
      dailyUsageHistory: buildConstantDailyHistory('A', 'X', 28, 66),
      hourlyDemand: [],
    },
    category: 'verification_no_benefit',
    description: 'Hub B has ample surplus across its entire plausible range [150, 250].',
    expectedTakeaway: 'Targeted verification detects decisionSwingUnits=0 (VERIFICATION_UNNEEDED) and runs 0 checks.',
    options: { defaultConfirmationHour: 4 },
  },
  {
    scenario: {
      scenarioId: 'verification_misses_cutoff',
      label: 'Verification Delay Misses Dispatch Cutoff',
      source: 'Synthetic Benchmark Suite (Simulated)',
      originIsoUtc: '2026-12-06T00:00:00Z',
      asOfHour: 24,
      horizonHours: 72,
      dispatchCutoffHour: 12,
      staleThresholdHours: 12,
      facilities: [
        { facilityId: 'A', name: 'Clinic A', supportedStorageTypes: ['ambient'] },
        { facilityId: 'B', name: 'Hub B', supportedStorageTypes: ['ambient'] },
        { facilityId: 'C', name: 'Depot C', supportedStorageTypes: ['ambient'] },
      ],
      medicines: [
        { medicineId: 'X', name: 'Amoxicillin', storageType: 'ambient', minShelfLifeAfterArrivalHours: 12 },
      ],
      observedLots: [
        { facilityId: 'A', lotId: 'LOT-A1', medicineId: 'X', observedTotalUnits: 102, committedUnits: 0, countTimestampHour: 24, expiryHour: 240 },
        {
          lotId: 'LOT-B1',
          facilityId: 'B',
          medicineId: 'X',
          observedTotalUnits: 90,
          committedUnits: 0,
          countTimestampHour: 0,
          expiryHour: 240,
          plausibleLowUnits: 45,
          plausibleHighUnits: 95,
          verificationRequired: true,
          minimumRetainedUnits: 45,
        },
        {
          lotId: 'LOT-C1',
          facilityId: 'C',
          medicineId: 'X',
          observedTotalUnits: 12,
          committedUnits: 0,
          countTimestampHour: 24,
          expiryHour: 240,
          minimumRetainedUnits: 0,
        },
      ],
      worldTruth: [
        { lotId: 'LOT-A1', physicalTotalUnits: 102, countRevealedHour: 24 },
        { lotId: 'LOT-B1', physicalTotalUnits: 80, countRevealedHour: 14 },
        { lotId: 'LOT-C1', physicalTotalUnits: 12, countRevealedHour: 14 },
      ],
      routes: [
        { routeId: 'R-BA', fromFacilityId: 'B', toFacilityId: 'A', travelHours: 8, capacityUnits: 60, available: true, supportedStorageTypes: ['ambient'] },
        { routeId: 'R-CA', fromFacilityId: 'C', toFacilityId: 'A', travelHours: 8, capacityUnits: 30, available: true, supportedStorageTypes: ['ambient'] },
      ],
      scheduledProcurements: [
        { procurementId: 'PROC-A-48', facilityId: 'A', medicineId: 'X', arrivalHour: 48, quantityUnits: 66, expiryHour: 240 },
      ],
      dailyUsageHistory: buildConstantDailyHistory('A', 'X', 28, 66),
      hourlyDemand: [],
    },
    category: 'verification_misses_cutoff',
    description: 'Physical stock checks arrive at hour 14 after the hour-12 dispatch cutoff.',
    expectedTakeaway: 'Targeted verification protects fallback C=12 while always-confirm loses C too; ledger-only ships B=30 (explicit verification cutoff loss).',
    options: { defaultConfirmationHour: 4 },
  },
];
