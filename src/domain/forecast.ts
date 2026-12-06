import {
  DEFAULT_TRAILING_WINDOW_DAYS,
  MIN_ELIGIBLE_ORIGINS,
  MIN_MODEL_POINTS,
  MIN_SELECTION_HISTORY_DAYS,
  SELECTION_ORIGIN_RATIO,
  WARMUP_DAYS,
  type DailyUsageObservation,
  type HourlyDemandEntry,
} from './types';

export type ForecastModelName = 'trailing-average' | 'seasonal-naive';
export type ForecastStatus = 'validated' | 'fallback' | 'insufficient-history';

export interface ForecastOptions {
  readonly forecastDays: number;
  readonly trailingWindowDays?: number;
  readonly evaluatedHorizonDays?: number;
}

export interface DailyForecastPoint {
  readonly dayOffset: number;
  readonly pointRaw: number;
  readonly pointUnits: number;
  readonly lowUnits: number;
  readonly highUnits: number;
  readonly bandLabel: 'empirical scenario range';
}

export interface OriginForecastSlice {
  readonly originDayIndex: number;
  readonly model: ForecastModelName;
  readonly predictions: ReadonlyArray<{
    readonly targetDayIndex: number;
    readonly predictedRaw: number;
    readonly actualUnits: number | null;
  }>;
  readonly censoredFallbackUsed: boolean;
}

export interface ForecastValidationSummary {
  readonly status: ForecastStatus;
  readonly selectedModel: ForecastModelName | 'fallback-mean';
  readonly trailingAverageSelectionMae: number | null;
  readonly seasonalNaiveSelectionMae: number | null;
  readonly heldOutMae: number | null;
  readonly sampleSize: number;
  readonly evaluatedHorizonDays: number;
  readonly qBand: number;
  readonly empiricalIntervalCoverage: number | null;
  readonly bandLabel: 'empirical scenario range';
  readonly selectionOriginCount: number;
  readonly heldBackOriginCount: number;
  readonly censoredObservationCount: number;
  readonly missingObservationCount: number;
  readonly censoredFallbackUsed: boolean;
}

export interface FacilityMedicineForecast {
  readonly facilityId: string;
  readonly medicineId: string;
  readonly dailyForecasts: readonly DailyForecastPoint[];
  readonly validation: ForecastValidationSummary;
}

export function sliceHistoryBefore(
  observations: readonly DailyUsageObservation[],
  originDayIndex: number,
): readonly DailyUsageObservation[] {
  return observations
    .filter((obs) => obs.dayIndex < originDayIndex)
    .sort((a, b) => a.dayIndex - b.dayIndex);
}

interface NonMissingPoint {
  readonly dayIndex: number;
  readonly observedUnits: number;
  readonly stockoutCensored: boolean;
}

function selectWindowPoints(
  points: readonly NonMissingPoint[],
): { readonly eligible: readonly NonMissingPoint[]; readonly censoredFallbackUsed: boolean } {
  const uncensored = points.filter((p) => !p.stockoutCensored);
  if (uncensored.length >= MIN_MODEL_POINTS) {
    return { eligible: uncensored, censoredFallbackUsed: false };
  }
  const hasCensored = points.some((p) => p.stockoutCensored);
  return { eligible: points, censoredFallbackUsed: hasCensored };
}

export function forecastTrailingAverageAtOrigin(
  historyBeforeOrigin: readonly DailyUsageObservation[],
  windowDays = DEFAULT_TRAILING_WINDOW_DAYS,
): { readonly value: number | null; readonly censoredFallbackUsed: boolean } {
  const nonMissing: NonMissingPoint[] = [];
  for (const obs of historyBeforeOrigin) {
    if (obs.observedUnits !== null) {
      nonMissing.push({
        dayIndex: obs.dayIndex,
        observedUnits: obs.observedUnits,
        stockoutCensored: obs.stockoutCensored,
      });
    }
  }
  if (nonMissing.length === 0) {
    return { value: null, censoredFallbackUsed: false };
  }

  const windowSlice = nonMissing.slice(-Math.max(1, windowDays));
  const { eligible, censoredFallbackUsed } = selectWindowPoints(windowSlice);
  if (eligible.length === 0) {
    return { value: null, censoredFallbackUsed: false };
  }

  let sum = 0;
  for (const pt of eligible) {
    sum += pt.observedUnits;
  }
  return {
    value: sum / eligible.length,
    censoredFallbackUsed,
  };
}

export function forecastSeasonalNaiveAtOrigin(
  historyBeforeOrigin: readonly DailyUsageObservation[],
  originDayIndex: number,
  horizonStepK: number,
): { readonly value: number | null; readonly censoredFallbackUsed: boolean } {
  const lookbackStart = originDayIndex - 14;
  const lookbackEnd = originDayIndex - 1;

  const inLookback: NonMissingPoint[] = [];
  const allNonMissing: NonMissingPoint[] = [];
  for (const obs of historyBeforeOrigin) {
    if (obs.dayIndex < originDayIndex && obs.observedUnits !== null) {
      const pt: NonMissingPoint = {
        dayIndex: obs.dayIndex,
        observedUnits: obs.observedUnits,
        stockoutCensored: obs.stockoutCensored,
      };
      allNonMissing.push(pt);
      if (obs.dayIndex >= lookbackStart && obs.dayIndex <= lookbackEnd) {
        inLookback.push(pt);
      }
    }
  }

  if (allNonMissing.length === 0) {
    return { value: null, censoredFallbackUsed: false };
  }

  const { eligible, censoredFallbackUsed } =
    inLookback.length > 0
      ? selectWindowPoints(inLookback)
      : selectWindowPoints(allNonMissing);

  const seasonalLagDay = originDayIndex + horizonStepK - 1 - 7 * Math.ceil(horizonStepK / 7);
  const exactMatch = eligible.find((pt) => pt.dayIndex === seasonalLagDay);
  if (exactMatch) {
    return { value: exactMatch.observedUnits, censoredFallbackUsed };
  }

  // Fallback to nearest prior eligible non-missing day within [t - 14, t - 1]
  let bestPrior: NonMissingPoint | undefined;
  for (const pt of eligible) {
    if (pt.dayIndex >= lookbackStart && pt.dayIndex <= lookbackEnd) {
      if (!bestPrior || pt.dayIndex > bestPrior.dayIndex) {
        bestPrior = pt;
      }
    }
  }
  if (bestPrior) {
    return { value: bestPrior.observedUnits, censoredFallbackUsed };
  }

  // Fallback if [t - 14, t - 1] was entirely null: nearest prior eligible observation < origin
  const latest = eligible[eligible.length - 1];
  return {
    value: latest ? latest.observedUnits : null,
    censoredFallbackUsed,
  };
}

export function forecastAtOrigin(
  observations: readonly DailyUsageObservation[],
  originDayIndex: number,
  model: ForecastModelName,
  horizonDays: number,
  trailingWindowDays = DEFAULT_TRAILING_WINDOW_DAYS,
): OriginForecastSlice {
  // Structural anti-leakage slice: strictly dayIndex < originDayIndex
  const priorHistory = sliceHistoryBefore(observations, originDayIndex);
  const actualByDay = new Map<number, number | null>();
  for (const obs of observations) {
    actualByDay.set(obs.dayIndex, obs.observedUnits);
  }

  let censoredFallbackUsed = false;
  const predictions: Array<{
    readonly targetDayIndex: number;
    readonly predictedRaw: number;
    readonly actualUnits: number | null;
  }> = [];

  if (model === 'trailing-average') {
    const res = forecastTrailingAverageAtOrigin(priorHistory, trailingWindowDays);
    censoredFallbackUsed = res.censoredFallbackUsed;
    const raw = res.value ?? 0;
    for (let k = 1; k <= horizonDays; k++) {
      const targetDayIndex = originDayIndex + k - 1;
      predictions.push({
        targetDayIndex,
        predictedRaw: raw,
        actualUnits: actualByDay.get(targetDayIndex) ?? null,
      });
    }
  } else {
    for (let k = 1; k <= horizonDays; k++) {
      const res = forecastSeasonalNaiveAtOrigin(priorHistory, originDayIndex, k);
      if (res.censoredFallbackUsed) {
        censoredFallbackUsed = true;
      }
      const targetDayIndex = originDayIndex + k - 1;
      predictions.push({
        targetDayIndex,
        predictedRaw: res.value ?? 0,
        actualUnits: actualByDay.get(targetDayIndex) ?? null,
      });
    }
  }

  return {
    originDayIndex,
    model,
    predictions,
    censoredFallbackUsed,
  };
}

function computePercentile80(values: readonly number[]): number {
  if (values.length === 0) {
    return 0;
  }
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil(0.8 * sorted.length) - 1));
  return sorted[idx] ?? 0;
}

export function generateFacilityMedicineForecast(
  facilityId: string,
  medicineId: string,
  allHistory: readonly DailyUsageObservation[],
  options: ForecastOptions,
): FacilityMedicineForecast {
  const forecastDays = Math.max(1, options.forecastDays);
  const trailingWindowDays = Math.max(1, options.trailingWindowDays ?? DEFAULT_TRAILING_WINDOW_DAYS);
  const evaluatedHorizonDays = Math.max(1, options.evaluatedHorizonDays ?? 1);

  const series = allHistory
    .filter((obs) => obs.facilityId === facilityId && obs.medicineId === medicineId && obs.dayIndex < 0)
    .sort((a, b) => a.dayIndex - b.dayIndex);

  let missingObservationCount = 0;
  let censoredObservationCount = 0;
  const nonMissingPoints: NonMissingPoint[] = [];

  for (const obs of series) {
    if (obs.stockoutCensored) {
      censoredObservationCount += 1;
    }
    if (obs.observedUnits === null) {
      missingObservationCount += 1;
    } else {
      nonMissingPoints.push({
        dayIndex: obs.dayIndex,
        observedUnits: obs.observedUnits,
        stockoutCensored: obs.stockoutCensored,
      });
    }
  }

  // Fallback helper for insufficient/sparse histories
  const buildFallbackForecast = (
    status: 'insufficient-history' | 'fallback',
    selectedModel: ForecastModelName | 'fallback-mean',
    eligibleOriginsCount: number,
  ): FacilityMedicineForecast => {
    const trailingRes = forecastTrailingAverageAtOrigin(series, trailingWindowDays);
    const pointRaw = trailingRes.value ?? 0;
    const pointUnits = Math.max(0, Math.round(pointRaw));
    const dailyForecasts: DailyForecastPoint[] = Array.from(
      { length: forecastDays },
      (_, dayOffset) => ({
        dayOffset,
        pointRaw,
        pointUnits,
        lowUnits: pointUnits,
        highUnits: pointUnits,
        bandLabel: 'empirical scenario range',
      }),
    );

    return {
      facilityId,
      medicineId,
      dailyForecasts,
      validation: {
        status,
        selectedModel,
        trailingAverageSelectionMae: null,
        seasonalNaiveSelectionMae: null,
        heldOutMae: null,
        sampleSize: 0,
        evaluatedHorizonDays,
        qBand: 0,
        empiricalIntervalCoverage: null,
        bandLabel: 'empirical scenario range',
        selectionOriginCount: 0,
        heldBackOriginCount: eligibleOriginsCount,
        censoredObservationCount,
        missingObservationCount,
        censoredFallbackUsed: trailingRes.censoredFallbackUsed,
      },
    };
  };

  if (nonMissingPoints.length < MIN_MODEL_POINTS) {
    return buildFallbackForecast('insufficient-history', 'fallback-mean', 0);
  }

  const dMin = series[0]?.dayIndex ?? -1;
  const firstOrigin = dMin + WARMUP_DAYS;
  const actualByDay = new Map<number, number | null>();
  for (const obs of series) {
    actualByDay.set(obs.dayIndex, obs.observedUnits);
  }

  const eligibleOrigins: number[] = [];
  for (let t = firstOrigin; t <= -1; t++) {
    const priorNonMissingCount = nonMissingPoints.filter((p) => p.dayIndex < t).length;
    if (priorNonMissingCount < MIN_MODEL_POINTS) {
      continue;
    }
    let hasEvaluableTarget = false;
    for (let k = 1; k <= evaluatedHorizonDays; k++) {
      const targetDay = t + k - 1;
      if (targetDay < 0 && actualByDay.get(targetDay) !== null && actualByDay.get(targetDay) !== undefined) {
        hasEvaluableTarget = true;
        break;
      }
    }
    if (hasEvaluableTarget) {
      eligibleOrigins.push(t);
    }
  }

  const selectionCount = Math.floor(eligibleOrigins.length * SELECTION_ORIGIN_RATIO);
  const heldBackCount = eligibleOrigins.length - selectionCount;

  if (
    nonMissingPoints.length < MIN_SELECTION_HISTORY_DAYS ||
    eligibleOrigins.length < MIN_ELIGIBLE_ORIGINS ||
    heldBackCount < 3 ||
    selectionCount < 1
  ) {
    return buildFallbackForecast('fallback', 'trailing-average', eligibleOrigins.length);
  }

  const selectionOrigins = eligibleOrigins.slice(0, selectionCount);
  const heldBackOrigins = eligibleOrigins.slice(selectionCount);
  const firstHeldBackOrigin = heldBackOrigins[0]!;

  // Evaluate candidate models strictly on selection origins, never touching targets >= firstHeldBackOrigin
  const evalSelectionModel = (
    model: ForecastModelName,
  ): { readonly mae: number; readonly residuals: readonly number[]; readonly censoredFallbackUsed: boolean } => {
    let absErrorSum = 0;
    let count = 0;
    const residuals: number[] = [];
    let anyCensoredFallback = false;

    for (const origin of selectionOrigins) {
      const slice = forecastAtOrigin(series, origin, model, evaluatedHorizonDays, trailingWindowDays);
      if (slice.censoredFallbackUsed) {
        anyCensoredFallback = true;
      }
      for (const pred of slice.predictions) {
        if (pred.targetDayIndex >= firstHeldBackOrigin) {
          continue;
        }
        if (pred.actualUnits !== null) {
          const err = Math.abs(pred.actualUnits - pred.predictedRaw);
          absErrorSum += err;
          residuals.push(err);
          count += 1;
        }
      }
    }

    return {
      mae: count > 0 ? absErrorSum / count : Number.POSITIVE_INFINITY,
      residuals,
      censoredFallbackUsed: anyCensoredFallback,
    };
  };

  const trailingEval = evalSelectionModel('trailing-average');
  const seasonalEval = evalSelectionModel('seasonal-naive');

  // Deterministic tie-break: trailing-average if |maeA - maeB| <= 1e-9
  const selectedModel: ForecastModelName =
    Math.abs(trailingEval.mae - seasonalEval.mae) <= 1e-9 ||
    trailingEval.mae < seasonalEval.mae
      ? 'trailing-average'
      : 'seasonal-naive';

  const selectionResiduals =
    selectedModel === 'trailing-average' ? trailingEval.residuals : seasonalEval.residuals;
  const qBand = computePercentile80(selectionResiduals);

  // Evaluate selected model once on held-back origins
  let heldOutAbsErrorSum = 0;
  let heldOutSampleSize = 0;
  let heldOutCoveredCount = 0;
  let heldOutCensoredFallback = false;

  for (const origin of heldBackOrigins) {
    const slice = forecastAtOrigin(
      series,
      origin,
      selectedModel,
      evaluatedHorizonDays,
      trailingWindowDays,
    );
    if (slice.censoredFallbackUsed) {
      heldOutCensoredFallback = true;
    }
    for (const pred of slice.predictions) {
      if (pred.targetDayIndex >= 0 || pred.actualUnits === null) {
        continue;
      }
      const err = Math.abs(pred.actualUnits - pred.predictedRaw);
      heldOutAbsErrorSum += err;
      heldOutSampleSize += 1;

      const low = Math.max(0, Math.round(pred.predictedRaw - qBand));
      const high = Math.max(0, Math.round(pred.predictedRaw + qBand));
      if (pred.actualUnits >= low && pred.actualUnits <= high) {
        heldOutCoveredCount += 1;
      }
    }
  }

  const heldOutMae = heldOutSampleSize > 0 ? heldOutAbsErrorSum / heldOutSampleSize : null;
  const empiricalIntervalCoverage =
    heldOutSampleSize >= 5 ? heldOutCoveredCount / heldOutSampleSize : null;

  // Produce forward daily forecasts starting at origin t = 0
  const forwardSlice = forecastAtOrigin(series, 0, selectedModel, forecastDays, trailingWindowDays);
  const dailyForecasts: DailyForecastPoint[] = forwardSlice.predictions.map((pred, dayOffset) => {
    const pointRaw = Math.max(0, pred.predictedRaw);
    const pointUnits = Math.max(0, Math.round(pointRaw));
    const lowUnits = Math.max(0, Math.round(pointRaw - qBand));
    const highUnits = Math.max(0, Math.round(pointRaw + qBand));
    return {
      dayOffset,
      pointRaw,
      pointUnits,
      lowUnits,
      highUnits,
      bandLabel: 'empirical scenario range',
    };
  });

  return {
    facilityId,
    medicineId,
    dailyForecasts,
    validation: {
      status: 'validated',
      selectedModel,
      trailingAverageSelectionMae: Number.isFinite(trailingEval.mae) ? trailingEval.mae : null,
      seasonalNaiveSelectionMae: Number.isFinite(seasonalEval.mae) ? seasonalEval.mae : null,
      heldOutMae,
      sampleSize: heldOutSampleSize,
      evaluatedHorizonDays,
      qBand,
      empiricalIntervalCoverage,
      bandLabel: 'empirical scenario range',
      selectionOriginCount: selectionOrigins.length,
      heldBackOriginCount: heldBackOrigins.length,
      censoredObservationCount,
      missingObservationCount,
      censoredFallbackUsed:
        forwardSlice.censoredFallbackUsed ||
        heldOutCensoredFallback ||
        (selectedModel === 'trailing-average'
          ? trailingEval.censoredFallbackUsed
          : seasonalEval.censoredFallbackUsed),
    },
  };
}

export function allocateDailyForecastToHours(dailyTotal: number): readonly number[] {
  if (!Number.isFinite(dailyTotal) || !Number.isInteger(dailyTotal) || dailyTotal < 0) {
    throw new Error(`dailyTotal must be a non-negative integer, received ${String(dailyTotal)}`);
  }
  const base = Math.floor(dailyTotal / 24);
  const rem = dailyTotal % 24;
  const hourly: number[] = new Array<number>(24);
  for (let h = 0; h < 24; h++) {
    hourly[h] = h < rem ? base + 1 : base;
  }
  return hourly;
}

export function expandDailyForecastToHourlyDemand(
  forecast: FacilityMedicineForecast,
  horizonHours: number,
): readonly HourlyDemandEntry[] {
  const entries: HourlyDemandEntry[] = [];
  for (let day = 0; day * 24 < horizonHours; day++) {
    const dailyPoint =
      forecast.dailyForecasts[day] ??
      forecast.dailyForecasts[forecast.dailyForecasts.length - 1];
    const dailyTotal = dailyPoint?.pointUnits ?? 0;
    const hours = allocateDailyForecastToHours(dailyTotal);
    for (let hourInDay = 0; hourInDay < 24; hourInDay++) {
      const hour = day * 24 + hourInDay;
      if (hour >= horizonHours) {
        break;
      }
      entries.push({
        facilityId: forecast.facilityId,
        medicineId: forecast.medicineId,
        hour,
        demandUnits: hours[hourInDay]!,
      });
    }
  }
  return entries;
}
