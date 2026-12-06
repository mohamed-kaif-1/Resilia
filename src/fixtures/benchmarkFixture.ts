import type { PolicyEvaluationOptions } from '../domain/policies';
import type {
  DailyUsageObservation,
  DonorReserveRule,
  Facility,
  Medicine,
  ObservedLot,
  Route,
  ScenarioInput,
  ScheduledProcurement,
  StorageType,
  WorldLotTruth,
} from '../domain/types';

export interface BenchmarkFixtureBundle {
  readonly scenario: ScenarioInput;
  readonly options: PolicyEvaluationOptions;
}

function createMulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const BENCHMARK_CONFIG = {
  facilityCount: 20,
  medicineCount: 10,
  horizonDays: 14,
  horizonHours: 336,
  historyDays: 28,
  asOfHour: 24,
  dispatchCutoffHour: 12,
  staleThresholdHours: 12,
  seed: 20261206,
} as const;

export function createBenchmarkFixture(seed: number = BENCHMARK_CONFIG.seed): BenchmarkFixtureBundle {
  const rand = createMulberry32(seed);
  const randInt = (min: number, max: number): number =>
    min + Math.floor(rand() * (max - min + 1));

  // 20 facilities: 4 regional hubs, 6 donor depots, 10 recipient clinics
  const facilities: Facility[] = [];
  for (let i = 1; i <= BENCHMARK_CONFIG.facilityCount; i++) {
    const id = `FAC-${String(i).padStart(2, '0')}`;
    if (i <= 4) {
      facilities.push({
        facilityId: id,
        name: `Regional Hub ${String(i).padStart(2, '0')}`,
        supportedStorageTypes: ['ambient', 'cold-chain', 'controlled'],
        role: 'hub',
      });
    } else if (i <= 10) {
      const supportedStorageTypes: readonly StorageType[] =
        i % 2 === 0 ? ['ambient', 'cold-chain', 'controlled'] : ['ambient', 'cold-chain'];
      facilities.push({
        facilityId: id,
        name: `District Depot ${String(i).padStart(2, '0')}`,
        supportedStorageTypes,
        role: 'donor',
      });
    } else {
      const supportedStorageTypes: readonly StorageType[] =
        i === 20 ? ['ambient', 'cold-chain'] : ['ambient', 'cold-chain', 'controlled'];
      facilities.push({
        facilityId: id,
        name: `Clinic ${String(i).padStart(2, '0')}`,
        supportedStorageTypes,
        role: 'recipient',
      });
    }
  }

  // 10 medicines across ambient, cold-chain, controlled storage types
  const medicines: Medicine[] = [
    { medicineId: 'MED-01', name: 'Amoxicillin 500mg', storageType: 'ambient', minShelfLifeAfterArrivalHours: 24, unitLabel: 'packs' },
    { medicineId: 'MED-02', name: 'ORS Sachets', storageType: 'ambient', minShelfLifeAfterArrivalHours: 24, unitLabel: 'boxes' },
    { medicineId: 'MED-03', name: 'Azithromycin 250mg', storageType: 'ambient', minShelfLifeAfterArrivalHours: 12, unitLabel: 'packs' },
    { medicineId: 'MED-04', name: 'Metformin 500mg', storageType: 'ambient', minShelfLifeAfterArrivalHours: 24, unitLabel: 'packs' },
    { medicineId: 'MED-05', name: 'Paracetamol IV', storageType: 'ambient', minShelfLifeAfterArrivalHours: 12, unitLabel: 'vials' },
    { medicineId: 'MED-06', name: 'Insulin Glargine', storageType: 'cold-chain', minShelfLifeAfterArrivalHours: 36, unitLabel: 'pens' },
    { medicineId: 'MED-07', name: 'Oxytocin 10 IU', storageType: 'cold-chain', minShelfLifeAfterArrivalHours: 24, unitLabel: 'ampoules' },
    { medicineId: 'MED-08', name: 'Rotavirus Vaccine', storageType: 'cold-chain', minShelfLifeAfterArrivalHours: 36, unitLabel: 'doses' },
    { medicineId: 'MED-09', name: 'Morphine Sulfate 10mg', storageType: 'controlled', minShelfLifeAfterArrivalHours: 24, unitLabel: 'ampoules' },
    { medicineId: 'MED-10', name: 'Diazepam 5mg', storageType: 'controlled', minShelfLifeAfterArrivalHours: 24, unitLabel: 'packs' },
  ];

  const observedLots: ObservedLot[] = [];
  const worldTruth: WorldLotTruth[] = [];
  const dailyUsageHistory: DailyUsageObservation[] = [];
  const scheduledProcurements: ScheduledProcurement[] = [];
  const reserveRules: DonorReserveRule[] = [];

  let lotSeq = 1;
  let procSeq = 1;

  // 28-day daily usage history and initial multi-lot FEFO inventory for all 20 x 10 pairs
  for (let fIdx = 0; fIdx < facilities.length; fIdx++) {
    const fac = facilities[fIdx]!;
    const isRecipient = fac.role === 'recipient';
    const isHub = fac.role === 'hub';

    for (let mIdx = 0; mIdx < medicines.length; mIdx++) {
      const med = medicines[mIdx]!;
      const storageSupported = fac.supportedStorageTypes.includes(med.storageType);
      if (!storageSupported) {
        continue;
      }

      // Generate 28 days of daily usage history for all recipients and active donor/hub pairs
      const hasDemandHistory = isRecipient || (isHub && mIdx < 6) || (!isHub && mIdx < 4);
      const baseDaily = isRecipient ? 18 + ((fIdx + mIdx) % 5) * 6 : 8 + ((fIdx + mIdx) % 4) * 3;

      if (hasDemandHistory) {
        for (let dayOffset = 0; dayOffset < BENCHMARK_CONFIG.historyDays; dayOffset++) {
          const dayIndex = dayOffset - BENCHMARK_CONFIG.historyDays;
          const weekdayWave = ((dayOffset % 7) - 3) * 2;
          const roll = rand();
          let observedUnits: number | null = Math.max(0, baseDaily + weekdayWave + randInt(-2, 3));
          let stockoutCensored = false;

          // Deterministic sparse missing & censored observations while preserving >= 24 valid days
          if (dayOffset === 9 && (fIdx + mIdx) % 4 === 0) {
            observedUnits = null;
          } else if (dayOffset === 17 && (fIdx + mIdx) % 5 === 0) {
            stockoutCensored = true;
            observedUnits = Math.max(1, Math.floor(observedUnits * 0.6));
          } else if (roll < 0.02 && dayOffset > 2 && dayOffset < 25) {
            observedUnits = 0;
          }

          dailyUsageHistory.push({
            facilityId: fac.facilityId,
            medicineId: med.medicineId,
            dayIndex,
            observedUnits,
            stockoutCensored,
          });
        }
      }

      if (isRecipient) {
        // Recipients hold 2 FEFO lots: a short-dated lot and a standard lot
        // Stock covers ~1-4 days so some pairs short early (within bridge window), others later or not at all
        const targetCoverDays = (fIdx + mIdx) % 6 === 0 ? 15 : 1 + ((fIdx * 3 + mIdx) % 3);
        const totalInitial = baseDaily * targetCoverDays;
        const lot1Units = Math.floor(totalInitial * 0.4);
        const lot2Units = totalInitial - lot1Units;
        const committed1 = lot1Units > 8 && (fIdx + mIdx) % 3 === 0 ? 4 : 0;

        const lot1Id = `LOT-${String(lotSeq++).padStart(4, '0')}`;
        const lot2Id = `LOT-${String(lotSeq++).padStart(4, '0')}`;
        const shortExpiry = (fIdx + mIdx) % 4 === 0 ? 72 + ((fIdx + mIdx) % 3) * 24 : 280;

        observedLots.push({
          lotId: lot1Id,
          facilityId: fac.facilityId,
          medicineId: med.medicineId,
          observedTotalUnits: lot1Units,
          committedUnits: committed1,
          countTimestampHour: BENCHMARK_CONFIG.asOfHour,
          expiryHour: shortExpiry,
        });
        worldTruth.push({
          lotId: lot1Id,
          physicalTotalUnits: lot1Units,
          countRevealedHour: BENCHMARK_CONFIG.asOfHour,
        });

        observedLots.push({
          lotId: lot2Id,
          facilityId: fac.facilityId,
          medicineId: med.medicineId,
          observedTotalUnits: lot2Units,
          committedUnits: 0,
          countTimestampHour: BENCHMARK_CONFIG.asOfHour,
          expiryHour: 600,
        });
        worldTruth.push({
          lotId: lot2Id,
          physicalTotalUnits: lot2Units,
          countRevealedHour: BENCHMARK_CONFIG.asOfHour,
        });

        // Scheduled replenishment for recipients
        if ((fIdx + mIdx) % 2 === 0) {
          scheduledProcurements.push({
            procurementId: `PROC-${String(procSeq++).padStart(4, '0')}`,
            facilityId: fac.facilityId,
            medicineId: med.medicineId,
            arrivalHour: 96 + ((fIdx + mIdx) % 4) * 48,
            quantityUnits: baseDaily * 4,
            expiryHour: 720,
          });
        }
      } else {
        // Hub or Donor facility: 2 FEFO lots (lot1 shorter expiry / confirmed or stale, lot2 longer expiry)
        const donorMultiplier = isHub ? 14 : 9;
        const observed1 = (baseDaily + 10) * Math.floor(donorMultiplier * 0.45);
        const observed2 = (baseDaily + 10) * Math.ceil(donorMultiplier * 0.55);
        const committed1 = (fIdx + mIdx) % 3 === 0 ? 15 : 0;

        const isLot1Stale = (fIdx + mIdx) % 3 !== 0;
        const lot1Id = `LOT-${String(lotSeq++).padStart(4, '0')}`;
        const lot2Id = `LOT-${String(lotSeq++).padStart(4, '0')}`;

        const lot1Expiry = (fIdx + mIdx) % 5 === 0 ? 48 + (mIdx % 3) * 24 : 300;
        const floorUnits = isHub ? 60 : 40;

        if (isLot1Stale) {
          const lowPlausible = Math.max(committed1, Math.floor(observed1 * 0.55));
          const highPlausible = Math.ceil(observed1 * 1.2);
          // Mix of accurate, stale overcount, and stale undercount in hidden truth
          const variant = (fIdx + mIdx) % 4;
          const physical1 =
            variant === 0
              ? Math.max(committed1, Math.floor(observed1 * 0.6))
              : variant === 1
                ? Math.ceil(observed1 * 1.15)
                : observed1;
          const revealedHour = (fIdx + mIdx) % 7 === 0 ? 15 : 3 + ((fIdx + mIdx) % 7);

          observedLots.push({
            lotId: lot1Id,
            facilityId: fac.facilityId,
            medicineId: med.medicineId,
            observedTotalUnits: observed1,
            committedUnits: committed1,
            countTimestampHour: 0,
            expiryHour: lot1Expiry,
            plausibleLowUnits: lowPlausible,
            plausibleHighUnits: highPlausible,
            verificationRequired: true,
          });
          worldTruth.push({
            lotId: lot1Id,
            physicalTotalUnits: physical1,
            countRevealedHour: revealedHour,
          });
        } else {
          observedLots.push({
            lotId: lot1Id,
            facilityId: fac.facilityId,
            medicineId: med.medicineId,
            observedTotalUnits: observed1,
            committedUnits: committed1,
            countTimestampHour: BENCHMARK_CONFIG.asOfHour,
            expiryHour: lot1Expiry,
          });
          worldTruth.push({
            lotId: lot1Id,
            physicalTotalUnits: observed1,
            countRevealedHour: BENCHMARK_CONFIG.asOfHour,
          });
        }

        // Second lot is fresh confirmed FEFO backup lot
        observedLots.push({
          lotId: lot2Id,
          facilityId: fac.facilityId,
          medicineId: med.medicineId,
          observedTotalUnits: observed2,
          committedUnits: 0,
          countTimestampHour: BENCHMARK_CONFIG.asOfHour,
          expiryHour: 650,
        });
        worldTruth.push({
          lotId: lot2Id,
          physicalTotalUnits: observed2,
          countRevealedHour: BENCHMARK_CONFIG.asOfHour,
        });

        // Reserve rule: alternate between explicit floor and demand+buffer mode
        if ((fIdx + mIdx) % 2 === 0) {
          reserveRules.push({
            facilityId: fac.facilityId,
            medicineId: med.medicineId,
            minimumRetainedUnits: floorUnits,
            protectionWindowHours: 24,
          });
        } else {
          reserveRules.push({
            facilityId: fac.facilityId,
            medicineId: med.medicineId,
            protectionWindowHours: 24,
            bufferUnits: Math.floor(floorUnits * 0.6),
          });
        }

        // Periodic restocking at hubs
        if (isHub && mIdx % 3 === 0) {
          scheduledProcurements.push({
            procurementId: `PROC-${String(procSeq++).padStart(4, '0')}`,
            facilityId: fac.facilityId,
            medicineId: med.medicineId,
            arrivalHour: 120 + mIdx * 12,
            quantityUnits: 120,
            expiryHour: 720,
          });
        }
      }
    }
  }

  // Directed routes from hubs & donor depots to recipients (plus inter-hub corridors)
  const routes: Route[] = [];
  let routeSeq = 1;
  const donorFacilities = facilities.filter((f) => f.role === 'hub' || f.role === 'donor');
  const recipientFacilities = facilities.filter((f) => f.role === 'recipient');

  for (let rIdx = 0; rIdx < recipientFacilities.length; rIdx++) {
    const recipient = recipientFacilities[rIdx]!;
    // Connect each recipient to 4 donor/hub facilities deterministically
    for (let k = 0; k < 4; k++) {
      const donor = donorFacilities[(rIdx * 2 + k) % donorFacilities.length]!;
      const travelHours = 4 + ((rIdx + k) % 4) * 2;
      const available = !(rIdx % 5 === 0 && k === 0); // simulate occasional route outage
      const supportedStorageTypes: readonly StorageType[] = donor.supportedStorageTypes.filter((st) =>
        recipient.supportedStorageTypes.includes(st),
      );
      routes.push({
        routeId: `RTE-${String(routeSeq++).padStart(3, '0')}`,
        fromFacilityId: donor.facilityId,
        toFacilityId: recipient.facilityId,
        travelHours,
        capacityUnits: 90 + k * 25,
        available,
        supportedStorageTypes:
          supportedStorageTypes.length > 0 ? supportedStorageTypes : ['ambient'],
      });
    }
  }

  // Inter-hub feeder routes
  for (let h = 0; h < 4; h++) {
    const fromHub = facilities[h]!;
    const toHub = facilities[(h + 1) % 4]!;
    routes.push({
      routeId: `RTE-${String(routeSeq++).padStart(3, '0')}`,
      fromFacilityId: fromHub.facilityId,
      toFacilityId: toHub.facilityId,
      travelHours: 6,
      capacityUnits: 150,
      available: true,
      supportedStorageTypes: ['ambient', 'cold-chain', 'controlled'],
    });
  }

  const scenario: ScenarioInput = {
    scenarioId: 'benchmark-20x10x14d',
    label: '20-Facility 10-Medicine 14-Day Benchmark Scenario',
    source: 'Synthetic 20-Facility Benchmark Generator (Simulated)',
    originIsoUtc: '2026-12-06T00:00:00Z',
    asOfHour: BENCHMARK_CONFIG.asOfHour,
    horizonHours: BENCHMARK_CONFIG.horizonHours,
    dispatchCutoffHour: BENCHMARK_CONFIG.dispatchCutoffHour,
    staleThresholdHours: BENCHMARK_CONFIG.staleThresholdHours,
    facilities,
    medicines,
    observedLots,
    worldTruth,
    routes,
    scheduledProcurements,
    dailyUsageHistory,
    hourlyDemand: [],
    reserveRules,
  };

  return {
    scenario,
    options: {
      defaultConfirmationHour: 4,
      defaultProtectionWindowHours: 24,
      procurementConfig: {
        orderPlacedHour: 0,
        leadTimeHours: 48,
        minOrderQty: 20,
        lotMultiple: 10,
      },
    },
  };
}

export const DEFAULT_BENCHMARK_FIXTURE: BenchmarkFixtureBundle = createBenchmarkFixture();
