export const MAX_FACILITIES = 50;
export const MAX_MEDICINES = 30;
export const MAX_LOTS = 1000;
export const MAX_ROUTES = 500;
export const MAX_HORIZON_HOURS = 1440;
export const MAX_HISTORY_DAYS = 365;
export const MAX_DEMAND_RECORDS = 20000;
export const MAX_SCENARIOS = 100;
export const MAX_CANDIDATE_CHECKS = 100;
export const MAX_PROCUREMENTS = 500;
export const MAX_PROTECTION_WINDOW_HOURS = MAX_HORIZON_HOURS;
export const MAX_QUANTITY = 1_000_000;
export const MAX_HOUR_VALUE = 87_600;
export const MAX_RESERVE_RULES = MAX_FACILITIES * MAX_MEDICINES;

export const DEFAULT_TRAILING_WINDOW_DAYS = 7;
export const WARMUP_DAYS = 7;
export const MIN_SELECTION_HISTORY_DAYS = 14;
export const MIN_ELIGIBLE_ORIGINS = 6;
export const MIN_MODEL_POINTS = 3;
export const SELECTION_ORIGIN_RATIO = 0.7;

export type StorageType = 'ambient' | 'cold-chain' | 'controlled';

export const VALID_STORAGE_TYPES: readonly StorageType[] = [
  'ambient',
  'cold-chain',
  'controlled',
] as const;

export type FacilityRole = 'recipient' | 'donor' | 'hub';

export interface Facility {
  readonly facilityId: string;
  readonly name: string;
  readonly supportedStorageTypes: readonly StorageType[];
  readonly role?: FacilityRole;
}

export interface Medicine {
  readonly medicineId: string;
  readonly name: string;
  readonly storageType: StorageType;
  readonly minShelfLifeAfterArrivalHours: number;
  readonly unitLabel?: string;
}

/**
 * Ledger-observed inventory lot visible to planning modules.
 * Intentionally excludes hidden `physicalTotalUnits` (C2 / hidden-truth isolation).
 */
export interface ObservedLot {
  readonly lotId: string;
  readonly facilityId: string;
  readonly medicineId: string;
  readonly observedTotalUnits: number;
  readonly committedUnits: number;
  readonly countTimestampHour: number;
  readonly expiryHour: number;
  readonly plausibleLowUnits?: number;
  readonly plausibleHighUnits?: number;
  readonly verificationRequired?: boolean;
  readonly minimumRetainedUnits?: number;
}

/**
 * Hidden simulation truth used only by policy execution / count-reveal simulation.
 * Note: `committedUnits > physicalTotalUnits` is valid for stale-overcount worlds.
 */
export interface WorldLotTruth {
  readonly lotId: string;
  readonly physicalTotalUnits: number;
  readonly countRevealedHour?: number;
}

export interface Route {
  readonly routeId: string;
  readonly fromFacilityId: string;
  readonly toFacilityId: string;
  readonly travelHours: number;
  readonly capacityUnits: number;
  readonly available: boolean;
  readonly supportedStorageTypes: readonly StorageType[];
}

export interface ScheduledProcurement {
  readonly procurementId: string;
  readonly facilityId: string;
  readonly medicineId: string;
  readonly arrivalHour: number;
  readonly quantityUnits: number;
  readonly expiryHour: number;
  readonly lotId?: string;
}

export interface DailyUsageObservation {
  readonly facilityId: string;
  readonly medicineId: string;
  readonly dayIndex: number;
  readonly observedUnits: number | null;
  readonly stockoutCensored: boolean;
}

export interface HourlyDemandEntry {
  readonly facilityId: string;
  readonly medicineId: string;
  readonly hour: number;
  readonly demandUnits: number;
}

export interface DonorReserveRule {
  readonly facilityId: string;
  readonly medicineId: string;
  readonly minimumRetainedUnits?: number;
  readonly protectionWindowHours?: number;
  readonly bufferUnits?: number;
}

export interface MissingDataSummary {
  readonly missingHistoryObservations: number;
  readonly censoredHistoryObservations: number;
  readonly staleLotsCount: number;
}

export interface ScenarioProvenance {
  readonly source: string;
  readonly asOfHour: number;
  readonly originIsoUtc: string;
  readonly missingDataSummary: MissingDataSummary;
}

export interface ScenarioInput {
  readonly scenarioId: string;
  readonly label: string;
  readonly source: string;
  readonly originIsoUtc: string;
  readonly asOfHour: number;
  readonly horizonHours: number;
  readonly dispatchCutoffHour?: number;
  readonly staleThresholdHours?: number;
  readonly facilities: readonly Facility[];
  readonly medicines: readonly Medicine[];
  readonly observedLots: readonly ObservedLot[];
  readonly worldTruth?: readonly WorldLotTruth[] | undefined;
  readonly routes: readonly Route[];
  readonly scheduledProcurements: readonly ScheduledProcurement[];
  readonly dailyUsageHistory: readonly DailyUsageObservation[];
  readonly hourlyDemand: readonly HourlyDemandEntry[];
  readonly reserveRules?: readonly DonorReserveRule[];
}

export type DecisionReasonCode =
  | 'STALE_COUNT'
  | 'DONOR_RESERVE'
  | 'EXPIRY_AT_ARRIVAL'
  | 'EXPIRY_BEFORE_USE'
  | 'ROUTE_UNAVAILABLE'
  | 'STORAGE_INCOMPATIBLE'
  | 'ARRIVAL_AFTER_DEADLINE'
  | 'INSUFFICIENT_ROUTE_CAPACITY'
  | 'CHECK_TOO_LATE'
  | 'RESIDUAL_GAP'
  | 'LATE_PROCUREMENT'
  | 'NO_FEASIBLE_DONOR'
  | 'CONFIRMED_FALLBACK'
  | 'VERIFICATION_CHANGED_PLAN'
  | 'VERIFICATION_UNNEEDED'
  | 'COMMITTED_STOCK';

export type DecisionReasonSeverity = 'info' | 'warning' | 'critical';

export type EvidenceValue = string | number | boolean | null;

export interface DecisionReason {
  readonly code: DecisionReasonCode;
  readonly severity: DecisionReasonSeverity;
  readonly summary: string;
  readonly evidence: Readonly<Record<string, EvidenceValue>>;
}

export interface ValidationIssue {
  readonly path: string;
  readonly code: string;
  readonly message: string;
}

export interface ValidationResult {
  readonly valid: boolean;
  readonly issues: readonly ValidationIssue[];
  readonly provenance: ScenarioProvenance | null;
}

export function facilityMedicineKey(facilityId: string, medicineId: string): string {
  return `${facilityId}::${medicineId}`;
}
