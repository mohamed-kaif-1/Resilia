import {
  MAX_DEMAND_RECORDS,
  MAX_FACILITIES,
  MAX_HISTORY_DAYS,
  MAX_HORIZON_HOURS,
  MAX_HOUR_VALUE,
  MAX_LOTS,
  MAX_MEDICINES,
  MAX_PROCUREMENTS,
  MAX_PROTECTION_WINDOW_HOURS,
  MAX_QUANTITY,
  MAX_RESERVE_RULES,
  MAX_ROUTES,
  VALID_STORAGE_TYPES,
  type MissingDataSummary,
  type ScenarioInput,
  type ScenarioProvenance,
  type StorageType,
  type ValidationIssue,
  type ValidationResult,
} from './types';

const ISO_UTC_REGEX = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?Z$/;

export function isNonNegativeInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && Number.isInteger(value) && value >= 0;
}

export function isPositiveInt(value: unknown): value is number {
  return isNonNegativeInt(value) && value >= 1;
}

export function isNonEmptyId(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

export function isValidIsoUtc(value: unknown): value is string {
  if (typeof value !== 'string') {
    return false;
  }
  const match = ISO_UTC_REGEX.exec(value);
  if (!match) {
    return false;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);
  const ms = match[7] ? Number(match[7].padEnd(3, '0')) : 0;

  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59 || second > 59) {
    return false;
  }

  const timestamp = Date.UTC(year, month - 1, day, hour, minute, second, ms);
  if (!Number.isFinite(timestamp)) {
    return false;
  }
  const parsed = new Date(timestamp);
  return (
    parsed.getUTCFullYear() === year &&
    parsed.getUTCMonth() === month - 1 &&
    parsed.getUTCDate() === day &&
    parsed.getUTCHours() === hour &&
    parsed.getUTCMinutes() === minute &&
    parsed.getUTCSeconds() === second
  );
}

export function normalizeHourToIsoUtc(originIsoUtc: string, hour: number): string {
  if (!isValidIsoUtc(originIsoUtc)) {
    throw new Error(`Invalid originIsoUtc: ${originIsoUtc}`);
  }
  if (!isNonNegativeInt(hour)) {
    throw new Error(`Hour must be a non-negative integer, received: ${String(hour)}`);
  }
  if (hour > MAX_HOUR_VALUE) {
    throw new Error(`Hour (${hour}) exceeds MAX_HOUR_VALUE (${MAX_HOUR_VALUE}).`);
  }
  const originMs = Date.parse(originIsoUtc);
  return new Date(originMs + hour * 3600_000).toISOString();
}

function isValidStorageType(value: unknown): value is StorageType {
  return typeof value === 'string' && (VALID_STORAGE_TYPES as readonly string[]).includes(value);
}

export function summarizeMissingData(input: ScenarioInput): MissingDataSummary {
  let missingHistoryObservations = 0;
  let censoredHistoryObservations = 0;
  for (const obs of input.dailyUsageHistory) {
    if (obs.observedUnits === null) {
      missingHistoryObservations += 1;
    }
    if (obs.stockoutCensored) {
      censoredHistoryObservations += 1;
    }
  }

  const staleThreshold = input.staleThresholdHours;
  let staleLotsCount = 0;
  for (const lot of input.observedLots) {
    const isFlagged = lot.verificationRequired === true;
    const isAgeStale =
      staleThreshold !== undefined &&
      isNonNegativeInt(staleThreshold) &&
      isNonNegativeInt(input.asOfHour) &&
      isNonNegativeInt(lot.countTimestampHour) &&
      input.asOfHour - lot.countTimestampHour >= staleThreshold;
    if (isFlagged || isAgeStale) {
      staleLotsCount += 1;
    }
  }

  return {
    missingHistoryObservations,
    censoredHistoryObservations,
    staleLotsCount,
  };
}

export function validateScenarioInput(input: ScenarioInput): ValidationResult {
  const issues: ValidationIssue[] = [];

  const pushIssue = (path: string, code: string, message: string): void => {
    issues.push({ path, code, message });
  };

  if (!isNonEmptyId(input.scenarioId)) {
    pushIssue('scenarioId', 'EMPTY_ID', 'scenarioId must be a non-empty string.');
  }
  if (!isNonEmptyId(input.label)) {
    pushIssue('label', 'EMPTY_TEXT', 'label must be a non-empty string.');
  }
  if (!isNonEmptyId(input.source)) {
    pushIssue('source', 'MISSING_PROVENANCE', 'source provenance label must be non-empty.');
  }
  if (!isValidIsoUtc(input.originIsoUtc)) {
    pushIssue('originIsoUtc', 'INVALID_ISO_UTC', 'originIsoUtc must be a valid ISO-8601 UTC string.');
  }
  if (!isNonNegativeInt(input.asOfHour)) {
    pushIssue('asOfHour', 'INVALID_HOUR', 'asOfHour must be a non-negative integer.');
  } else if (input.asOfHour > MAX_HOUR_VALUE) {
    pushIssue(
      'asOfHour',
      'BOUND_EXCEEDED',
      `asOfHour (${input.asOfHour}) exceeds MAX_HOUR_VALUE (${MAX_HOUR_VALUE}).`,
    );
  }
  if (!isPositiveInt(input.horizonHours)) {
    pushIssue('horizonHours', 'INVALID_HORIZON', 'horizonHours must be an integer >= 1.');
  } else if (input.horizonHours > MAX_HORIZON_HOURS) {
    pushIssue(
      'horizonHours',
      'BOUND_EXCEEDED',
      `horizonHours (${input.horizonHours}) exceeds MAX_HORIZON_HOURS (${MAX_HORIZON_HOURS}).`,
    );
  }

  if (input.dispatchCutoffHour !== undefined) {
    if (!isNonNegativeInt(input.dispatchCutoffHour)) {
      pushIssue(
        'dispatchCutoffHour',
        'INVALID_HOUR',
        'dispatchCutoffHour must be a non-negative integer.',
      );
    } else if (input.dispatchCutoffHour > MAX_HOUR_VALUE) {
      pushIssue(
        'dispatchCutoffHour',
        'BOUND_EXCEEDED',
        `dispatchCutoffHour (${input.dispatchCutoffHour}) exceeds MAX_HOUR_VALUE (${MAX_HOUR_VALUE}).`,
      );
    }
  }
  if (input.staleThresholdHours !== undefined) {
    if (!isNonNegativeInt(input.staleThresholdHours)) {
      pushIssue(
        'staleThresholdHours',
        'INVALID_HOUR',
        'staleThresholdHours must be a non-negative integer.',
      );
    } else if (input.staleThresholdHours > MAX_HOUR_VALUE) {
      pushIssue(
        'staleThresholdHours',
        'BOUND_EXCEEDED',
        `staleThresholdHours (${input.staleThresholdHours}) exceeds MAX_HOUR_VALUE (${MAX_HOUR_VALUE}).`,
      );
    }
  }

  // Bounds checks
  if (input.facilities.length > MAX_FACILITIES) {
    pushIssue(
      'facilities',
      'BOUND_EXCEEDED',
      `facilities count (${input.facilities.length}) exceeds MAX_FACILITIES (${MAX_FACILITIES}).`,
    );
  }
  if (input.medicines.length > MAX_MEDICINES) {
    pushIssue(
      'medicines',
      'BOUND_EXCEEDED',
      `medicines count (${input.medicines.length}) exceeds MAX_MEDICINES (${MAX_MEDICINES}).`,
    );
  }
  if (input.observedLots.length > MAX_LOTS) {
    pushIssue(
      'observedLots',
      'BOUND_EXCEEDED',
      `observedLots count (${input.observedLots.length}) exceeds MAX_LOTS (${MAX_LOTS}).`,
    );
  }
  if (input.routes.length > MAX_ROUTES) {
    pushIssue(
      'routes',
      'BOUND_EXCEEDED',
      `routes count (${input.routes.length}) exceeds MAX_ROUTES (${MAX_ROUTES}).`,
    );
  }
  if (input.scheduledProcurements.length > MAX_PROCUREMENTS) {
    pushIssue(
      'scheduledProcurements',
      'BOUND_EXCEEDED',
      `scheduledProcurements count (${input.scheduledProcurements.length}) exceeds MAX_PROCUREMENTS (${MAX_PROCUREMENTS}).`,
    );
  }
  if (input.hourlyDemand.length > MAX_DEMAND_RECORDS) {
    pushIssue(
      'hourlyDemand',
      'BOUND_EXCEEDED',
      `hourlyDemand count (${input.hourlyDemand.length}) exceeds MAX_DEMAND_RECORDS (${MAX_DEMAND_RECORDS}).`,
    );
  }
  if (input.dailyUsageHistory.length > MAX_DEMAND_RECORDS) {
    pushIssue(
      'dailyUsageHistory',
      'BOUND_EXCEEDED',
      `dailyUsageHistory count (${input.dailyUsageHistory.length}) exceeds MAX_DEMAND_RECORDS (${MAX_DEMAND_RECORDS}).`,
    );
  }
  if (input.reserveRules !== undefined && input.reserveRules.length > MAX_RESERVE_RULES) {
    pushIssue(
      'reserveRules',
      'BOUND_EXCEEDED',
      `reserveRules count (${input.reserveRules.length}) exceeds MAX_RESERVE_RULES (${MAX_RESERVE_RULES}).`,
    );
  }

  // Facilities
  const facilityIds = new Set<string>();
  input.facilities.forEach((fac, i) => {
    const base = `facilities[${i}]`;
    if (!isNonEmptyId(fac.facilityId)) {
      pushIssue(`${base}.facilityId`, 'EMPTY_ID', 'facilityId must be a non-empty string.');
    } else if (facilityIds.has(fac.facilityId)) {
      pushIssue(`${base}.facilityId`, 'DUPLICATE_ID', `Duplicate facilityId "${fac.facilityId}".`);
    } else {
      facilityIds.add(fac.facilityId);
    }

    if (!isNonEmptyId(fac.name)) {
      pushIssue(`${base}.name`, 'EMPTY_TEXT', 'Facility name must be non-empty.');
    }
    if (fac.supportedStorageTypes.length === 0) {
      pushIssue(
        `${base}.supportedStorageTypes`,
        'EMPTY_STORAGE_TYPES',
        'Facility must support at least one storage type.',
      );
    }
    fac.supportedStorageTypes.forEach((st, j) => {
      if (!isValidStorageType(st)) {
        pushIssue(
          `${base}.supportedStorageTypes[${j}]`,
          'INVALID_STORAGE_TYPE',
          `Invalid storage type "${String(st)}".`,
        );
      }
    });
  });

  // Medicines
  const medicineIds = new Set<string>();
  input.medicines.forEach((med, i) => {
    const base = `medicines[${i}]`;
    if (!isNonEmptyId(med.medicineId)) {
      pushIssue(`${base}.medicineId`, 'EMPTY_ID', 'medicineId must be a non-empty string.');
    } else if (medicineIds.has(med.medicineId)) {
      pushIssue(`${base}.medicineId`, 'DUPLICATE_ID', `Duplicate medicineId "${med.medicineId}".`);
    } else {
      medicineIds.add(med.medicineId);
    }

    if (!isNonEmptyId(med.name)) {
      pushIssue(`${base}.name`, 'EMPTY_TEXT', 'Medicine name must be non-empty.');
    }
    if (!isValidStorageType(med.storageType)) {
      pushIssue(
        `${base}.storageType`,
        'INVALID_STORAGE_TYPE',
        `Invalid storage type "${String(med.storageType)}".`,
      );
    }
    if (!isNonNegativeInt(med.minShelfLifeAfterArrivalHours)) {
      pushIssue(
        `${base}.minShelfLifeAfterArrivalHours`,
        'INVALID_QUANTITY',
        'minShelfLifeAfterArrivalHours must be a non-negative integer.',
      );
    } else if (med.minShelfLifeAfterArrivalHours > MAX_HOUR_VALUE) {
      pushIssue(
        `${base}.minShelfLifeAfterArrivalHours`,
        'BOUND_EXCEEDED',
        `minShelfLifeAfterArrivalHours (${med.minShelfLifeAfterArrivalHours}) exceeds MAX_HOUR_VALUE (${MAX_HOUR_VALUE}).`,
      );
    }
  });

  // Observed lots
  const lotIds = new Set<string>();
  input.observedLots.forEach((lot, i) => {
    const base = `observedLots[${i}]`;
    if (!isNonEmptyId(lot.lotId)) {
      pushIssue(`${base}.lotId`, 'EMPTY_ID', 'lotId must be a non-empty string.');
    } else if (lotIds.has(lot.lotId)) {
      pushIssue(`${base}.lotId`, 'DUPLICATE_ID', `Duplicate lotId "${lot.lotId}".`);
    } else {
      lotIds.add(lot.lotId);
    }

    if (!isNonEmptyId(lot.facilityId) || !facilityIds.has(lot.facilityId)) {
      pushIssue(
        `${base}.facilityId`,
        'DANGLING_FK',
        `Unknown facilityId "${lot.facilityId}".`,
      );
    }
    if (!isNonEmptyId(lot.medicineId) || !medicineIds.has(lot.medicineId)) {
      pushIssue(
        `${base}.medicineId`,
        'DANGLING_FK',
        `Unknown medicineId "${lot.medicineId}".`,
      );
    }
    if (!isNonNegativeInt(lot.observedTotalUnits)) {
      pushIssue(
        `${base}.observedTotalUnits`,
        'INVALID_QUANTITY',
        'observedTotalUnits must be a non-negative integer.',
      );
    } else if (lot.observedTotalUnits > MAX_QUANTITY) {
      pushIssue(
        `${base}.observedTotalUnits`,
        'BOUND_EXCEEDED',
        `observedTotalUnits (${lot.observedTotalUnits}) exceeds MAX_QUANTITY (${MAX_QUANTITY}).`,
      );
    }
    if (!isNonNegativeInt(lot.committedUnits)) {
      pushIssue(
        `${base}.committedUnits`,
        'INVALID_QUANTITY',
        'committedUnits must be a non-negative integer.',
      );
    } else if (lot.committedUnits > MAX_QUANTITY) {
      pushIssue(
        `${base}.committedUnits`,
        'BOUND_EXCEEDED',
        `committedUnits (${lot.committedUnits}) exceeds MAX_QUANTITY (${MAX_QUANTITY}).`,
      );
    }
    if (
      isNonNegativeInt(lot.observedTotalUnits) &&
      isNonNegativeInt(lot.committedUnits) &&
      lot.committedUnits > lot.observedTotalUnits
    ) {
      pushIssue(
        `${base}.committedUnits`,
        'INVALID_COMMITMENT',
        `committedUnits (${lot.committedUnits}) exceeds observedTotalUnits (${lot.observedTotalUnits}).`,
      );
    }
    if (!isNonNegativeInt(lot.countTimestampHour)) {
      pushIssue(
        `${base}.countTimestampHour`,
        'INVALID_HOUR',
        'countTimestampHour must be a non-negative integer.',
      );
    } else {
      if (lot.countTimestampHour > MAX_HOUR_VALUE) {
        pushIssue(
          `${base}.countTimestampHour`,
          'BOUND_EXCEEDED',
          `countTimestampHour (${lot.countTimestampHour}) exceeds MAX_HOUR_VALUE (${MAX_HOUR_VALUE}).`,
        );
      }
      if (isNonNegativeInt(input.asOfHour) && lot.countTimestampHour > input.asOfHour) {
        pushIssue(
          `${base}.countTimestampHour`,
          'INVALID_RANGE',
          `countTimestampHour (${lot.countTimestampHour}) cannot exceed asOfHour (${input.asOfHour}).`,
        );
      }
    }
    if (!isNonNegativeInt(lot.expiryHour)) {
      pushIssue(`${base}.expiryHour`, 'INVALID_HOUR', 'expiryHour must be a non-negative integer.');
    } else if (lot.expiryHour > MAX_HOUR_VALUE) {
      pushIssue(
        `${base}.expiryHour`,
        'BOUND_EXCEEDED',
        `expiryHour (${lot.expiryHour}) exceeds MAX_HOUR_VALUE (${MAX_HOUR_VALUE}).`,
      );
    }
    if (lot.plausibleLowUnits !== undefined) {
      if (!isNonNegativeInt(lot.plausibleLowUnits)) {
        pushIssue(
          `${base}.plausibleLowUnits`,
          'INVALID_QUANTITY',
          'plausibleLowUnits must be a non-negative integer.',
        );
      } else if (lot.plausibleLowUnits > MAX_QUANTITY) {
        pushIssue(
          `${base}.plausibleLowUnits`,
          'BOUND_EXCEEDED',
          `plausibleLowUnits (${lot.plausibleLowUnits}) exceeds MAX_QUANTITY (${MAX_QUANTITY}).`,
        );
      }
    }
    if (lot.plausibleHighUnits !== undefined) {
      if (!isNonNegativeInt(lot.plausibleHighUnits)) {
        pushIssue(
          `${base}.plausibleHighUnits`,
          'INVALID_QUANTITY',
          'plausibleHighUnits must be a non-negative integer.',
        );
      } else if (lot.plausibleHighUnits > MAX_QUANTITY) {
        pushIssue(
          `${base}.plausibleHighUnits`,
          'BOUND_EXCEEDED',
          `plausibleHighUnits (${lot.plausibleHighUnits}) exceeds MAX_QUANTITY (${MAX_QUANTITY}).`,
        );
      }
    }
    if (
      lot.plausibleLowUnits !== undefined &&
      lot.plausibleHighUnits !== undefined &&
      isNonNegativeInt(lot.plausibleLowUnits) &&
      isNonNegativeInt(lot.plausibleHighUnits) &&
      lot.plausibleLowUnits > lot.plausibleHighUnits
    ) {
      pushIssue(
        `${base}.plausibleLowUnits`,
        'INVALID_RANGE',
        `plausibleLowUnits (${lot.plausibleLowUnits}) exceeds plausibleHighUnits (${lot.plausibleHighUnits}).`,
      );
    }
    if (lot.minimumRetainedUnits !== undefined) {
      if (!isNonNegativeInt(lot.minimumRetainedUnits)) {
        pushIssue(
          `${base}.minimumRetainedUnits`,
          'INVALID_QUANTITY',
          'minimumRetainedUnits must be a non-negative integer.',
        );
      } else if (lot.minimumRetainedUnits > MAX_QUANTITY) {
        pushIssue(
          `${base}.minimumRetainedUnits`,
          'BOUND_EXCEEDED',
          `minimumRetainedUnits (${lot.minimumRetainedUnits}) exceeds MAX_QUANTITY (${MAX_QUANTITY}).`,
        );
      }
    }
  });

  // World truth (explicitly permits committedUnits > physicalTotalUnits)
  if (input.worldTruth !== undefined) {
    if (input.worldTruth.length > MAX_LOTS) {
      pushIssue(
        'worldTruth',
        'BOUND_EXCEEDED',
        `worldTruth count (${input.worldTruth.length}) exceeds MAX_LOTS (${MAX_LOTS}).`,
      );
    }
    const worldLotIds = new Set<string>();
    input.worldTruth.forEach((truth, i) => {
      const base = `worldTruth[${i}]`;
      if (!isNonEmptyId(truth.lotId)) {
        pushIssue(`${base}.lotId`, 'EMPTY_ID', 'lotId must be a non-empty string.');
      } else if (worldLotIds.has(truth.lotId)) {
        pushIssue(`${base}.lotId`, 'DUPLICATE_ID', `Duplicate worldTruth lotId "${truth.lotId}".`);
      } else {
        worldLotIds.add(truth.lotId);
        if (!lotIds.has(truth.lotId)) {
          pushIssue(
            `${base}.lotId`,
            'DANGLING_FK',
            `worldTruth lotId "${truth.lotId}" does not match any observedLot.`,
          );
        }
      }
      if (!isNonNegativeInt(truth.physicalTotalUnits)) {
        pushIssue(
          `${base}.physicalTotalUnits`,
          'INVALID_QUANTITY',
          'physicalTotalUnits must be a non-negative integer.',
        );
      } else if (truth.physicalTotalUnits > MAX_QUANTITY) {
        pushIssue(
          `${base}.physicalTotalUnits`,
          'BOUND_EXCEEDED',
          `physicalTotalUnits (${truth.physicalTotalUnits}) exceeds MAX_QUANTITY (${MAX_QUANTITY}).`,
        );
      }
      if (truth.countRevealedHour !== undefined) {
        if (!isNonNegativeInt(truth.countRevealedHour)) {
          pushIssue(
            `${base}.countRevealedHour`,
            'INVALID_HOUR',
            'countRevealedHour must be a non-negative integer.',
          );
        } else if (truth.countRevealedHour > MAX_HOUR_VALUE) {
          pushIssue(
            `${base}.countRevealedHour`,
            'BOUND_EXCEEDED',
            `countRevealedHour (${truth.countRevealedHour}) exceeds MAX_HOUR_VALUE (${MAX_HOUR_VALUE}).`,
          );
        }
      }
    });
  }

  // Routes
  const routeIds = new Set<string>();
  input.routes.forEach((route, i) => {
    const base = `routes[${i}]`;
    if (!isNonEmptyId(route.routeId)) {
      pushIssue(`${base}.routeId`, 'EMPTY_ID', 'routeId must be a non-empty string.');
    } else if (routeIds.has(route.routeId)) {
      pushIssue(`${base}.routeId`, 'DUPLICATE_ID', `Duplicate routeId "${route.routeId}".`);
    } else {
      routeIds.add(route.routeId);
    }

    if (!isNonEmptyId(route.fromFacilityId) || !facilityIds.has(route.fromFacilityId)) {
      pushIssue(
        `${base}.fromFacilityId`,
        'DANGLING_FK',
        `Unknown fromFacilityId "${route.fromFacilityId}".`,
      );
    }
    if (!isNonEmptyId(route.toFacilityId) || !facilityIds.has(route.toFacilityId)) {
      pushIssue(
        `${base}.toFacilityId`,
        'DANGLING_FK',
        `Unknown toFacilityId "${route.toFacilityId}".`,
      );
    }
    if (
      isNonEmptyId(route.fromFacilityId) &&
      isNonEmptyId(route.toFacilityId) &&
      route.fromFacilityId === route.toFacilityId
    ) {
      pushIssue(
        `${base}.toFacilityId`,
        'SELF_ROUTE',
        `Route "${route.routeId}" cannot have fromFacilityId === toFacilityId.`,
      );
    }
    if (!isPositiveInt(route.travelHours)) {
      pushIssue(`${base}.travelHours`, 'INVALID_HOUR', 'travelHours must be an integer >= 1.');
    } else if (route.travelHours > MAX_HOUR_VALUE) {
      pushIssue(
        `${base}.travelHours`,
        'BOUND_EXCEEDED',
        `travelHours (${route.travelHours}) exceeds MAX_HOUR_VALUE (${MAX_HOUR_VALUE}).`,
      );
    }
    if (!isNonNegativeInt(route.capacityUnits)) {
      pushIssue(
        `${base}.capacityUnits`,
        'INVALID_QUANTITY',
        'capacityUnits must be a non-negative integer.',
      );
    } else if (route.capacityUnits > MAX_QUANTITY) {
      pushIssue(
        `${base}.capacityUnits`,
        'BOUND_EXCEEDED',
        `capacityUnits (${route.capacityUnits}) exceeds MAX_QUANTITY (${MAX_QUANTITY}).`,
      );
    }
    if (route.supportedStorageTypes.length === 0) {
      pushIssue(
        `${base}.supportedStorageTypes`,
        'EMPTY_STORAGE_TYPES',
        'Route must support at least one storage type.',
      );
    }
    route.supportedStorageTypes.forEach((st, j) => {
      if (!isValidStorageType(st)) {
        pushIssue(
          `${base}.supportedStorageTypes[${j}]`,
          'INVALID_STORAGE_TYPE',
          `Invalid storage type "${String(st)}".`,
        );
      }
    });
  });

  // Scheduled procurements
  const procurementIds = new Set<string>();
  input.scheduledProcurements.forEach((proc, i) => {
    const base = `scheduledProcurements[${i}]`;
    if (!isNonEmptyId(proc.procurementId)) {
      pushIssue(`${base}.procurementId`, 'EMPTY_ID', 'procurementId must be a non-empty string.');
    } else if (procurementIds.has(proc.procurementId)) {
      pushIssue(
        `${base}.procurementId`,
        'DUPLICATE_ID',
        `Duplicate procurementId "${proc.procurementId}".`,
      );
    } else {
      procurementIds.add(proc.procurementId);
    }

    if (!isNonEmptyId(proc.facilityId) || !facilityIds.has(proc.facilityId)) {
      pushIssue(
        `${base}.facilityId`,
        'DANGLING_FK',
        `Unknown facilityId "${proc.facilityId}".`,
      );
    }
    if (!isNonEmptyId(proc.medicineId) || !medicineIds.has(proc.medicineId)) {
      pushIssue(
        `${base}.medicineId`,
        'DANGLING_FK',
        `Unknown medicineId "${proc.medicineId}".`,
      );
    }
    if (!isNonNegativeInt(proc.arrivalHour)) {
      pushIssue(`${base}.arrivalHour`, 'INVALID_HOUR', 'arrivalHour must be a non-negative integer.');
    } else if (proc.arrivalHour > MAX_HOUR_VALUE) {
      pushIssue(
        `${base}.arrivalHour`,
        'BOUND_EXCEEDED',
        `arrivalHour (${proc.arrivalHour}) exceeds MAX_HOUR_VALUE (${MAX_HOUR_VALUE}).`,
      );
    }
    if (!isNonNegativeInt(proc.quantityUnits)) {
      pushIssue(
        `${base}.quantityUnits`,
        'INVALID_QUANTITY',
        'quantityUnits must be a non-negative integer.',
      );
    } else if (proc.quantityUnits > MAX_QUANTITY) {
      pushIssue(
        `${base}.quantityUnits`,
        'BOUND_EXCEEDED',
        `quantityUnits (${proc.quantityUnits}) exceeds MAX_QUANTITY (${MAX_QUANTITY}).`,
      );
    }
    if (!isNonNegativeInt(proc.expiryHour)) {
      pushIssue(`${base}.expiryHour`, 'INVALID_HOUR', 'expiryHour must be a non-negative integer.');
    } else if (proc.expiryHour > MAX_HOUR_VALUE) {
      pushIssue(
        `${base}.expiryHour`,
        'BOUND_EXCEEDED',
        `expiryHour (${proc.expiryHour}) exceeds MAX_HOUR_VALUE (${MAX_HOUR_VALUE}).`,
      );
    }
    if (proc.lotId !== undefined && !isNonEmptyId(proc.lotId)) {
      pushIssue(`${base}.lotId`, 'EMPTY_ID', 'Optional lotId must be non-empty when supplied.');
    }
  });

  // Daily usage history
  const historyKeys = new Set<string>();
  input.dailyUsageHistory.forEach((obs, i) => {
    const base = `dailyUsageHistory[${i}]`;
    if (!isNonEmptyId(obs.facilityId) || !facilityIds.has(obs.facilityId)) {
      pushIssue(
        `${base}.facilityId`,
        'DANGLING_FK',
        `Unknown facilityId "${obs.facilityId}".`,
      );
    }
    if (!isNonEmptyId(obs.medicineId) || !medicineIds.has(obs.medicineId)) {
      pushIssue(
        `${base}.medicineId`,
        'DANGLING_FK',
        `Unknown medicineId "${obs.medicineId}".`,
      );
    }
    if (
      typeof obs.dayIndex !== 'number' ||
      !Number.isFinite(obs.dayIndex) ||
      !Number.isInteger(obs.dayIndex)
    ) {
      pushIssue(`${base}.dayIndex`, 'INVALID_DAY_INDEX', 'dayIndex must be a finite integer.');
    } else if (obs.dayIndex >= 0 || obs.dayIndex < -MAX_HISTORY_DAYS) {
      pushIssue(
        `${base}.dayIndex`,
        'BOUND_EXCEEDED',
        `dayIndex (${obs.dayIndex}) must be within [-${MAX_HISTORY_DAYS}, -1].`,
      );
    }

    if (obs.observedUnits !== null) {
      if (!isNonNegativeInt(obs.observedUnits)) {
        pushIssue(
          `${base}.observedUnits`,
          'INVALID_QUANTITY',
          'observedUnits must be null or a non-negative integer.',
        );
      } else if (obs.observedUnits > MAX_QUANTITY) {
        pushIssue(
          `${base}.observedUnits`,
          'BOUND_EXCEEDED',
          `observedUnits (${obs.observedUnits}) exceeds MAX_QUANTITY (${MAX_QUANTITY}).`,
        );
      }
    }

    if (
      isNonEmptyId(obs.facilityId) &&
      isNonEmptyId(obs.medicineId) &&
      Number.isInteger(obs.dayIndex)
    ) {
      const key = `${obs.facilityId}::${obs.medicineId}::${obs.dayIndex}`;
      if (historyKeys.has(key)) {
        pushIssue(
          base,
          'DUPLICATE_HISTORY_TUPLE',
          `Duplicate history observation for (${obs.facilityId}, ${obs.medicineId}, ${obs.dayIndex}).`,
        );
      } else {
        historyKeys.add(key);
      }
    }
  });

  // Hourly demand
  const demandKeys = new Set<string>();
  input.hourlyDemand.forEach((entry, i) => {
    const base = `hourlyDemand[${i}]`;
    if (!isNonEmptyId(entry.facilityId) || !facilityIds.has(entry.facilityId)) {
      pushIssue(
        `${base}.facilityId`,
        'DANGLING_FK',
        `Unknown facilityId "${entry.facilityId}".`,
      );
    }
    if (!isNonEmptyId(entry.medicineId) || !medicineIds.has(entry.medicineId)) {
      pushIssue(
        `${base}.medicineId`,
        'DANGLING_FK',
        `Unknown medicineId "${entry.medicineId}".`,
      );
    }
    if (!isNonNegativeInt(entry.hour)) {
      pushIssue(`${base}.hour`, 'INVALID_HOUR', 'hour must be a non-negative integer.');
    } else {
      if (entry.hour > MAX_HOUR_VALUE) {
        pushIssue(
          `${base}.hour`,
          'BOUND_EXCEEDED',
          `hour (${entry.hour}) exceeds MAX_HOUR_VALUE (${MAX_HOUR_VALUE}).`,
        );
      } else if (isPositiveInt(input.horizonHours) && entry.hour >= input.horizonHours) {
        pushIssue(
          `${base}.hour`,
          'HOUR_OUT_OF_HORIZON',
          `Demand hour (${entry.hour}) must be < horizonHours (${input.horizonHours}).`,
        );
      }
    }
    if (!isNonNegativeInt(entry.demandUnits)) {
      pushIssue(
        `${base}.demandUnits`,
        'INVALID_QUANTITY',
        'demandUnits must be a non-negative integer.',
      );
    } else if (entry.demandUnits > MAX_QUANTITY) {
      pushIssue(
        `${base}.demandUnits`,
        'BOUND_EXCEEDED',
        `demandUnits (${entry.demandUnits}) exceeds MAX_QUANTITY (${MAX_QUANTITY}).`,
      );
    }

    if (
      isNonEmptyId(entry.facilityId) &&
      isNonEmptyId(entry.medicineId) &&
      isNonNegativeInt(entry.hour)
    ) {
      const key = `${entry.facilityId}::${entry.medicineId}::${entry.hour}`;
      if (demandKeys.has(key)) {
        pushIssue(
          base,
          'DUPLICATE_DEMAND_TUPLE',
          `Duplicate demand entry for (${entry.facilityId}, ${entry.medicineId}, ${entry.hour}).`,
        );
      } else {
        demandKeys.add(key);
      }
    }
  });

  // Reserve rules
  if (input.reserveRules !== undefined) {
    const ruleKeys = new Set<string>();
    input.reserveRules.forEach((rule, i) => {
      const base = `reserveRules[${i}]`;
      if (!isNonEmptyId(rule.facilityId) || !facilityIds.has(rule.facilityId)) {
        pushIssue(
          `${base}.facilityId`,
          'DANGLING_FK',
          `Unknown facilityId "${rule.facilityId}".`,
        );
      }
      if (!isNonEmptyId(rule.medicineId) || !medicineIds.has(rule.medicineId)) {
        pushIssue(
          `${base}.medicineId`,
          'DANGLING_FK',
          `Unknown medicineId "${rule.medicineId}".`,
        );
      }
      if (rule.minimumRetainedUnits !== undefined) {
        if (!isNonNegativeInt(rule.minimumRetainedUnits)) {
          pushIssue(
            `${base}.minimumRetainedUnits`,
            'INVALID_QUANTITY',
            'minimumRetainedUnits must be a non-negative integer.',
          );
        } else if (rule.minimumRetainedUnits > MAX_QUANTITY) {
          pushIssue(
            `${base}.minimumRetainedUnits`,
            'BOUND_EXCEEDED',
            `minimumRetainedUnits (${rule.minimumRetainedUnits}) exceeds MAX_QUANTITY (${MAX_QUANTITY}).`,
          );
        }
      }
      if (rule.protectionWindowHours !== undefined) {
        if (!isNonNegativeInt(rule.protectionWindowHours)) {
          pushIssue(
            `${base}.protectionWindowHours`,
            'INVALID_HOUR',
            'protectionWindowHours must be a non-negative integer.',
          );
        } else if (rule.protectionWindowHours > MAX_PROTECTION_WINDOW_HOURS) {
          pushIssue(
            `${base}.protectionWindowHours`,
            'BOUND_EXCEEDED',
            `protectionWindowHours (${rule.protectionWindowHours}) exceeds MAX_PROTECTION_WINDOW_HOURS (${MAX_PROTECTION_WINDOW_HOURS}).`,
          );
        }
      }
      if (rule.bufferUnits !== undefined) {
        if (!isNonNegativeInt(rule.bufferUnits)) {
          pushIssue(
            `${base}.bufferUnits`,
            'INVALID_QUANTITY',
            'bufferUnits must be a non-negative integer.',
          );
        } else if (rule.bufferUnits > MAX_QUANTITY) {
          pushIssue(
            `${base}.bufferUnits`,
            'BOUND_EXCEEDED',
            `bufferUnits (${rule.bufferUnits}) exceeds MAX_QUANTITY (${MAX_QUANTITY}).`,
          );
        }
      }
      if (isNonEmptyId(rule.facilityId) && isNonEmptyId(rule.medicineId)) {
        const key = `${rule.facilityId}::${rule.medicineId}`;
        if (ruleKeys.has(key)) {
          pushIssue(base, 'DUPLICATE_ID', `Duplicate reserveRule for (${rule.facilityId}, ${rule.medicineId}).`);
        } else {
          ruleKeys.add(key);
        }
      }
    });
  }

  const valid = issues.length === 0;
  const provenance: ScenarioProvenance | null = valid
    ? {
        source: input.source,
        asOfHour: input.asOfHour,
        originIsoUtc: input.originIsoUtc,
        missingDataSummary: summarizeMissingData(input),
      }
    : null;

  return {
    valid,
    issues,
    provenance,
  };
}

export function assertValidScenarioInput(input: ScenarioInput): ScenarioProvenance {
  const result = validateScenarioInput(input);
  if (!result.valid || result.provenance === null) {
    const summary = result.issues
      .slice(0, 5)
      .map((issue) => `${issue.path}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid ScenarioInput: ${summary}`);
  }
  return result.provenance;
}
