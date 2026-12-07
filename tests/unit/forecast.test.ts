import { describe, expect, it } from 'vitest';
import {
  allocateDailyForecastToHours,
  expandDailyForecastToHourlyDemand,
  forecastAtOrigin,
  generateFacilityMedicineForecast,
} from '../../src/domain/forecast';
import type { DailyUsageObservation } from '../../src/domain/types';

function makeHistory(
  values: readonly (number | null)[],
  censoredIndices: ReadonlySet<number> = new Set(),
): DailyUsageObservation[] {
  const n = values.length;
  return values.map((val, idx) => ({
    facilityId: 'A',
    medicineId: 'X',
    dayIndex: idx - n,
    observedUnits: val,
    stockoutCensored: censoredIndices.has(idx),
  }));
}

describe('Demand forecasting, anti-leakage rolling validation, and hourly split', () => {
  it('guarantees strict anti-leakage: mutating future observations never alters earlier origin forecasts or model selection', () => {
    // 28 days: -28 .. -1
    const baseValues = Array.from({ length: 28 }, (_, i) => 10 + (i % 7) * 4);
    const originalHistory = makeHistory(baseValues);

    // Mutate the final 4 days (held-back region) dramatically
    const mutatedValues = [...baseValues];
    mutatedValues[24] = 9999;
    mutatedValues[25] = 9999;
    mutatedValues[26] = 9999;
    mutatedValues[27] = 9999;
    const mutatedHistory = makeHistory(mutatedValues);

    // Earlier origin forecasts (e.g. origin -10, -5) must be identical
    const origSlice = forecastAtOrigin(originalHistory, -5, 'trailing-average', 3);
    const mutSlice = forecastAtOrigin(mutatedHistory, -5, 'trailing-average', 3);
    expect(origSlice.predictions.map((p) => p.predictedRaw)).toEqual(
      mutSlice.predictions.map((p) => p.predictedRaw),
    );

    const origSeasonal = forecastAtOrigin(originalHistory, -5, 'seasonal-naive', 3);
    const mutSeasonal = forecastAtOrigin(mutatedHistory, -5, 'seasonal-naive', 3);
    expect(origSeasonal.predictions.map((p) => p.predictedRaw)).toEqual(
      mutSeasonal.predictions.map((p) => p.predictedRaw),
    );

    // Selection MAE, selected model, and qBand depend strictly on selection origins (< -7)
    const origForecast = generateFacilityMedicineForecast('A', 'X', originalHistory, {
      forecastDays: 3,
      evaluatedHorizonDays: 1,
    });
    const mutForecast = generateFacilityMedicineForecast('A', 'X', mutatedHistory, {
      forecastDays: 3,
      evaluatedHorizonDays: 1,
    });

    expect(origForecast.validation.status).toBe('validated');
    expect(origForecast.validation.selectedModel).toBe('seasonal-naive');
    expect(mutForecast.validation.selectedModel).toBe(origForecast.validation.selectedModel);
    expect(mutForecast.validation.trailingAverageSelectionMae).toBe(
      origForecast.validation.trailingAverageSelectionMae,
    );
    expect(mutForecast.validation.seasonalNaiveSelectionMae).toBe(
      origForecast.validation.seasonalNaiveSelectionMae,
    );
    expect(mutForecast.validation.qBand).toBe(origForecast.validation.qBand);
    // Held-out MAE increases only because held-back actuals changed
    expect(mutForecast.validation.heldOutMae).toBeGreaterThan(origForecast.validation.heldOutMae!);
  });

  it('selects seasonal-naive when weekly seasonality dominates, and breaks ties in favor of trailing-average', () => {
    const weeklyPattern = Array.from({ length: 28 }, (_, i) => (i % 7 === 0 ? 50 : 10));
    const seasonalRes = generateFacilityMedicineForecast('A', 'X', makeHistory(weeklyPattern), {
      forecastDays: 7,
    });
    expect(seasonalRes.validation.status).toBe('validated');
    expect(seasonalRes.validation.selectedModel).toBe('seasonal-naive');
    expect(seasonalRes.validation.heldOutMae).toBe(0);
    expect(seasonalRes.validation.empiricalIntervalCoverage).toBe(1);
    expect(seasonalRes.validation.bandLabel).toBe('empirical scenario range');

    // Constant demand -> both models achieve 0 MAE -> tie-break picks trailing-average
    const constantPattern = Array.from({ length: 28 }, () => 24);
    const tieRes = generateFacilityMedicineForecast('A', 'X', makeHistory(constantPattern), {
      forecastDays: 2,
    });
    expect(tieRes.validation.selectedModel).toBe('trailing-average');
    expect(tieRes.validation.trailingAverageSelectionMae).toBe(0);
    expect(tieRes.validation.seasonalNaiveSelectionMae).toBe(0);
  });

  it('distinguishes null missing observations from genuine zero observations', () => {
    // 20 days: 14 zeros + 6 nulls -> 14 non-missing (enough for selection), mean must be 0
    const values: Array<number | null> = Array.from({ length: 20 }, (_, i) =>
      i % 4 === 0 ? null : 0,
    );
    // Make sure >= 14 non-missing: 15 zeros, 5 nulls
    values[0] = 0;
    const res = generateFacilityMedicineForecast('A', 'X', makeHistory(values), {
      forecastDays: 2,
    });

    expect(res.validation.missingObservationCount).toBe(4);
    expect(res.dailyForecasts[0]?.pointUnits).toBe(0);

    // 7 days of [24, null, 24, null, 24, null, 24]: trailing mean must be 24 (NOT 24*4/7 = 13.7!)
    const sparse = makeHistory([24, null, 24, null, 24, null, 24]);
    const sparseRes = generateFacilityMedicineForecast('A', 'X', sparse, { forecastDays: 1 });
    expect(sparseRes.validation.status).toBe('fallback');
    expect(sparseRes.dailyForecasts[0]?.pointUnits).toBe(24);
  });

  it('handles sparse, empty, and all-missing histories deterministically without crashing', () => {
    const emptyRes = generateFacilityMedicineForecast('A', 'X', [], { forecastDays: 2 });
    expect(emptyRes.validation.status).toBe('insufficient-history');
    expect(emptyRes.dailyForecasts[0]?.pointUnits).toBe(0);
    expect(emptyRes.validation.heldOutMae).toBeNull();
    expect(emptyRes.validation.empiricalIntervalCoverage).toBeNull();

    const allMissing = makeHistory([null, null, null, null]);
    const missingRes = generateFacilityMedicineForecast('A', 'X', allMissing, { forecastDays: 2 });
    expect(missingRes.validation.status).toBe('insufficient-history');
    expect(missingRes.validation.missingObservationCount).toBe(4);
    expect(missingRes.dailyForecasts[0]?.pointUnits).toBe(0);
  });

  it('applies deterministic stockoutCensored exclusion when >= 3 uncensored points exist, and fallback when < 3', () => {
    // Window W = 7: 4 uncensored days at 40, 3 censored days at 5 -> exclude censored => 40
    const mostlyUncensored = makeHistory(
      [40, 40, 5, 40, 5, 40, 5],
      new Set([2, 4, 6]),
    );
    const uncensoredSlice = forecastAtOrigin(mostlyUncensored, 0, 'trailing-average', 1, 7);
    expect(uncensoredSlice.censoredFallbackUsed).toBe(false);
    expect(uncensoredSlice.predictions[0]?.predictedRaw).toBe(40);

    // Window W = 7: only 2 uncensored days at 40, 5 censored days at 5 -> < 3 uncensored => fallback includes all 7
    const mostlyCensored = makeHistory(
      [40, 5, 5, 40, 5, 5, 5],
      new Set([1, 2, 4, 5, 6]),
    );
    const fallbackSlice = forecastAtOrigin(mostlyCensored, 0, 'trailing-average', 1, 7);
    expect(fallbackSlice.censoredFallbackUsed).toBe(true);
    expect(fallbackSlice.predictions[0]?.predictedRaw).toBeCloseTo((40 * 2 + 5 * 5) / 7, 9);
  });

  it('sets empiricalIntervalCoverage to null when held-back sampleSize < 5', () => {
    // 14 days -> 7 eligible origins -> 4 selection, 3 held-back -> sampleSize = 3 (< 5)
    const fourteenDays = Array.from({ length: 14 }, (_, i) => 10 + i);
    const res = generateFacilityMedicineForecast('A', 'X', makeHistory(fourteenDays), {
      forecastDays: 2,
      evaluatedHorizonDays: 1,
    });
    expect(res.validation.status).toBe('validated');
    expect(res.validation.sampleSize).toBe(3);
    expect(res.validation.empiricalIntervalCoverage).toBeNull();
  });

  it('allocates daily forecast totals across 24 hours preserving the exact integer sum', () => {
    for (const total of [0, 1, 23, 24, 25, 30, 47, 100, 365]) {
      const hours = allocateDailyForecastToHours(total);
      expect(hours).toHaveLength(24);
      expect(hours.reduce((acc, v) => acc + v, 0)).toBe(total);
      for (const v of hours) {
        expect(Number.isInteger(v)).toBe(true);
        expect(v).toBeGreaterThanOrEqual(0);
      }
    }

    const forecast = generateFacilityMedicineForecast(
      'A',
      'X',
      makeHistory(Array.from({ length: 14 }, () => 30)),
      { forecastDays: 2 },
    );
    const hourlyDemand = expandDailyForecastToHourlyDemand(forecast, 36);
    expect(hourlyDemand).toHaveLength(36);
    const first24Sum = hourlyDemand.slice(0, 24).reduce((s, e) => s + e.demandUnits, 0);
    expect(first24Sum).toBe(30);
  });

  it('supports multi-day rolling-origin validation (evaluatedHorizonDays > 1) without future leakage', () => {
    const baseValues = Array.from({ length: 28 }, (_, i) => 12 + (i % 7) * 3);
    const baseForecast = generateFacilityMedicineForecast('A', 'X', makeHistory(baseValues), {
      forecastDays: 3,
      evaluatedHorizonDays: 3,
    });

    // Mutate final held-back days dramatically; selection metrics and selected model must stay identical
    const mutated = [...baseValues];
    mutated[25] = 5000;
    mutated[26] = 5000;
    mutated[27] = 5000;
    const mutatedForecast = generateFacilityMedicineForecast('A', 'X', makeHistory(mutated), {
      forecastDays: 3,
      evaluatedHorizonDays: 3,
    });

    expect(baseForecast.validation.status).toBe('validated');
    expect(baseForecast.validation.selectedModel).toBe('seasonal-naive');
    expect(mutatedForecast.validation.selectedModel).toBe(baseForecast.validation.selectedModel);
    expect(mutatedForecast.validation.trailingAverageSelectionMae).toBe(
      baseForecast.validation.trailingAverageSelectionMae,
    );
    expect(mutatedForecast.validation.seasonalNaiveSelectionMae).toBe(
      baseForecast.validation.seasonalNaiveSelectionMae,
    );
    expect(mutatedForecast.validation.qBand).toBe(baseForecast.validation.qBand);
    expect(mutatedForecast.validation.heldOutMae).toBeGreaterThan(baseForecast.validation.heldOutMae!);
  });
});
