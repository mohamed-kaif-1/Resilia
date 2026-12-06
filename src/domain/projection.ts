import {
  expandDailyForecastToHourlyDemand,
  generateFacilityMedicineForecast,
  type FacilityMedicineForecast,
} from './forecast';
import {
  simulateObservedLedger,
  type FacilityMedicineHourlyPoint,
  type InventorySimulationResult,
} from './inventory';
import {
  facilityMedicineKey,
  type DailyUsageObservation,
  type HourlyDemandEntry,
  type ObservedLot,
  type ScenarioInput,
} from './types';

export interface LotRiskItem {
  readonly lotId: string;
  readonly facilityId: string;
  readonly medicineId: string;
  readonly observedTotalUnits: number;
  readonly committedUnits: number;
  readonly availableUnits: number;
  readonly expiryHour: number;
  readonly countTimestampHour: number;
  readonly countAgeHours: number;
  readonly projectedWasteUnits: number;
  readonly expiresWithinHorizon: boolean;
}

export interface FacilityMedicineProjection {
  readonly facilityId: string;
  readonly medicineId: string;
  readonly firstShortageHour: number | null;
  readonly bridgeWindowEndHour: number;
  readonly bridgeDemandUnits: number;
  readonly firstShortageNeedUnits: number;
  readonly totalDemandUnits: number;
  readonly totalUnmetUnits: number;
  readonly partialFulfillmentHours: readonly number[];
  readonly projectedExpiryWasteUnits: number;
  readonly hourlyPoints: readonly FacilityMedicineHourlyPoint[];
  readonly lotRiskQueue: readonly LotRiskItem[];
  readonly forecast: FacilityMedicineForecast | null;
}

export interface BaselineProjectionResult {
  readonly scenarioId: string;
  readonly asOfHour: number;
  readonly horizonHours: number;
  readonly earliestShortageHour: number | null;
  readonly affectedFacilityIds: readonly string[];
  readonly totalUnmetUnits: number;
  readonly totalProjectedExpiryWasteUnits: number;
  readonly byFacilityMedicine: readonly FacilityMedicineProjection[];
  readonly lotRiskQueue: readonly LotRiskItem[];
  readonly simulation: InventorySimulationResult;
}

export interface ProjectionOptions {
  readonly useForecastWhenHourlyMissing?: boolean;
  readonly trailingWindowDays?: number;
}

function buildLotRiskItem(
  lot: ObservedLot,
  asOfHour: number,
  horizonHours: number,
  projectedWasteUnits: number,
): LotRiskItem {
  return {
    lotId: lot.lotId,
    facilityId: lot.facilityId,
    medicineId: lot.medicineId,
    observedTotalUnits: lot.observedTotalUnits,
    committedUnits: lot.committedUnits,
    availableUnits: Math.max(0, lot.observedTotalUnits - lot.committedUnits),
    expiryHour: lot.expiryHour,
    countTimestampHour: lot.countTimestampHour,
    countAgeHours: Math.max(0, asOfHour - lot.countTimestampHour),
    projectedWasteUnits,
    expiresWithinHorizon: lot.expiryHour < horizonHours,
  };
}

function sortLotRiskQueue(items: readonly LotRiskItem[]): LotRiskItem[] {
  return [...items].sort((a, b) => {
    const expCmp = a.expiryHour - b.expiryHour;
    return expCmp !== 0 ? expCmp : a.lotId.localeCompare(b.lotId);
  });
}

const baselineDemandCache = new WeakMap<
  BaselineProjectionResult,
  readonly HourlyDemandEntry[]
>();

export function getBaselineCombinedHourlyDemand(
  baseline: BaselineProjectionResult,
): readonly HourlyDemandEntry[] | undefined {
  return baselineDemandCache.get(baseline);
}

export function projectBaselineScenario(
  scenario: ScenarioInput,
  options: ProjectionOptions = {},
): BaselineProjectionResult {
  const useForecastFallback = options.useForecastWhenHourlyMissing ?? true;
  const forecastDays = Math.max(1, Math.ceil(scenario.horizonHours / 24));

  // Track which (facilityId, medicineId) pairs already have explicit hourly demand
  const explicitPairKeys = new Set<string>();
  for (const entry of scenario.hourlyDemand) {
    explicitPairKeys.add(facilityMedicineKey(entry.facilityId, entry.medicineId));
  }

  // Group daily usage history by (facilityId, medicineId) once
  const historyByPair = new Map<string, DailyUsageObservation[]>();
  for (const obs of scenario.dailyUsageHistory) {
    const key = facilityMedicineKey(obs.facilityId, obs.medicineId);
    const list = historyByPair.get(key);
    if (list) {
      list.push(obs);
    } else {
      historyByPair.set(key, [obs]);
    }
  }

  const forecastsByPair = new Map<string, FacilityMedicineForecast>();
  const combinedHourlyDemand: HourlyDemandEntry[] = [...scenario.hourlyDemand];

  for (const fac of scenario.facilities) {
    for (const med of scenario.medicines) {
      const key = facilityMedicineKey(fac.facilityId, med.medicineId);
      const pairHistory = historyByPair.get(key);
      if (pairHistory) {
        const forecast = generateFacilityMedicineForecast(
          fac.facilityId,
          med.medicineId,
          pairHistory,
          {
            forecastDays,
            ...(options.trailingWindowDays !== undefined
              ? { trailingWindowDays: options.trailingWindowDays }
              : {}),
          },
        );
        forecastsByPair.set(key, forecast);

        if (useForecastFallback && !explicitPairKeys.has(key)) {
          const expanded = expandDailyForecastToHourlyDemand(forecast, scenario.horizonHours);
          for (let i = 0; i < expanded.length; i++) {
            combinedHourlyDemand.push(expanded[i]!);
          }
        }
      }
    }
  }

  // Baseline runs strictly on ObservedLot (never reading WorldLotTruth)
  const simulation = simulateObservedLedger({
    horizonHours: scenario.horizonHours,
    facilities: scenario.facilities,
    medicines: scenario.medicines,
    observedLots: scenario.observedLots,
    scheduledProcurements: scenario.scheduledProcurements,
    hourlyDemand: combinedHourlyDemand,
  });

  const wasteByLotId = new Map<string, number>();
  for (const summary of simulation.lotSummaries) {
    wasteByLotId.set(summary.lotId, summary.expiredWasteUnits);
  }

  const allLotRiskItems = sortLotRiskQueue(
    scenario.observedLots.map((lot) =>
      buildLotRiskItem(
        lot,
        scenario.asOfHour,
        scenario.horizonHours,
        wasteByLotId.get(lot.lotId) ?? 0,
      ),
    ),
  );

  const lotRiskByPair = new Map<string, LotRiskItem[]>();
  for (const item of allLotRiskItems) {
    const pairKey = facilityMedicineKey(item.facilityId, item.medicineId);
    const list = lotRiskByPair.get(pairKey);
    if (list) {
      list.push(item);
    } else {
      lotRiskByPair.set(pairKey, [item]);
    }
  }

  // Group scheduled procurements by (facilityId, medicineId) once
  const procsByPair = new Map<string, ScenarioInput['scheduledProcurements'][number][]>();
  for (const proc of scenario.scheduledProcurements) {
    const key = facilityMedicineKey(proc.facilityId, proc.medicineId);
    const list = procsByPair.get(key);
    if (list) {
      list.push(proc);
    } else {
      procsByPair.set(key, [proc]);
    }
  }

  // Group hourly points by (facilityId, medicineId) without per-point Map lookups when rectangular
  const pointsByPair = new Map<string, FacilityMedicineHourlyPoint[]>();
  const allPoints = simulation.byFacilityMedicineHour;
  const horizon = scenario.horizonHours;
  if (horizon > 0 && allPoints.length > 0 && allPoints.length % horizon === 0) {
    const pairCount = allPoints.length / horizon;
    for (let pIdx = 0; pIdx < pairCount; pIdx++) {
      const firstPt = allPoints[pIdx]!;
      const key = facilityMedicineKey(firstPt.facilityId, firstPt.medicineId);
      const arr = new Array<FacilityMedicineHourlyPoint>(horizon);
      for (let h = 0; h < horizon; h++) {
        arr[h] = allPoints[h * pairCount + pIdx]!;
      }
      pointsByPair.set(key, arr);
    }
  } else {
    for (const pt of allPoints) {
      const key = facilityMedicineKey(pt.facilityId, pt.medicineId);
      const list = pointsByPair.get(key);
      if (list) {
        list.push(pt);
      } else {
        pointsByPair.set(key, [pt]);
      }
    }
  }

  const byFacilityMedicine: FacilityMedicineProjection[] = [];
  const affectedFacilitiesSet = new Set<string>();
  let earliestShortageHour: number | null = null;

  const sortedPairKeys = [...pointsByPair.keys()].sort((a, b) => a.localeCompare(b));
  for (const key of sortedPairKeys) {
    const hourlyPoints = pointsByPair.get(key) ?? [];
    if (hourlyPoints.length === 0) {
      continue;
    }
    const { facilityId, medicineId } = hourlyPoints[0]!;

    let firstShortageHour: number | null = null;
    let totalDemandUnits = 0;
    let totalUnmetUnits = 0;
    let projectedExpiryWasteUnits = 0;
    const partialFulfillmentHours: number[] = [];

    for (const pt of hourlyPoints) {
      totalDemandUnits += pt.demandUnits;
      totalUnmetUnits += pt.unmetUnits;
      projectedExpiryWasteUnits += pt.expiredWasteUnits;
      if (pt.unmetUnits > 0 && firstShortageHour === null) {
        firstShortageHour = pt.hour;
      }
      if (pt.partialFulfillment) {
        partialFulfillmentHours.push(pt.hour);
      }
    }

    if (firstShortageHour !== null) {
      affectedFacilitiesSet.add(facilityId);
      if (earliestShortageHour === null || firstShortageHour < earliestShortageHour) {
        earliestShortageHour = firstShortageHour;
      }
    }

    // Bridge window ends at earliest non-expired procurement arrival strictly after firstShortageHour, or horizonHours
    let bridgeWindowEndHour = scenario.horizonHours;
    if (firstShortageHour !== null) {
      const pairProcs = procsByPair.get(key);
      if (pairProcs !== undefined) {
        for (const proc of pairProcs) {
          if (
            proc.quantityUnits > 0 &&
            proc.arrivalHour > firstShortageHour &&
            proc.arrivalHour < bridgeWindowEndHour &&
            proc.expiryHour > proc.arrivalHour
          ) {
            bridgeWindowEndHour = proc.arrivalHour;
          }
        }
      }
    }

    let bridgeDemandUnits = 0;
    if (firstShortageHour !== null) {
      for (let h = firstShortageHour; h < bridgeWindowEndHour && h < hourlyPoints.length; h++) {
        const pt = hourlyPoints[h]!;
        if (pt.hour >= firstShortageHour && pt.hour < bridgeWindowEndHour) {
          bridgeDemandUnits += pt.unmetUnits;
        } else {
          // fallback if non-contiguous
          for (const item of hourlyPoints) {
            if (item.hour >= firstShortageHour && item.hour < bridgeWindowEndHour) {
              bridgeDemandUnits += item.unmetUnits;
            }
          }
          break;
        }
      }
    }

    const pairLots = lotRiskByPair.get(key) ?? [];

    byFacilityMedicine.push({
      facilityId,
      medicineId,
      firstShortageHour,
      bridgeWindowEndHour,
      bridgeDemandUnits,
      firstShortageNeedUnits: bridgeDemandUnits,
      totalDemandUnits,
      totalUnmetUnits,
      partialFulfillmentHours,
      projectedExpiryWasteUnits,
      hourlyPoints,
      lotRiskQueue: pairLots,
      forecast: forecastsByPair.get(key) ?? null,
    });
  }

  const result: BaselineProjectionResult = {
    scenarioId: scenario.scenarioId,
    asOfHour: scenario.asOfHour,
    horizonHours: scenario.horizonHours,
    earliestShortageHour,
    affectedFacilityIds: [...affectedFacilitiesSet].sort((a, b) => a.localeCompare(b)),
    totalUnmetUnits: simulation.totalUnmetUnits,
    totalProjectedExpiryWasteUnits: simulation.totalExpiredWasteUnits,
    byFacilityMedicine,
    lotRiskQueue: allLotRiskItems,
    simulation,
  };
  baselineDemandCache.set(result, combinedHourlyDemand);
  return result;
}
