import { describe, expect, it } from 'vitest';
import {
  simulateObservedLedger,
  simulatePhysicalLedger,
  verifySimulationConservation,
  type InTransitTransfer,
} from '../../src/domain/inventory';
import type {
  Facility,
  HourlyDemandEntry,
  Medicine,
  ObservedLot,
  ScheduledProcurement,
  WorldLotTruth,
} from '../../src/domain/types';

function createRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

describe('Seeded inventory conservation & non-negativity invariants', () => {
  const seeds = [101, 202, 303, 404, 505, 606, 707, 808];

  it.each(seeds)(
    'maintains exact unit conservation, non-negative stock, and zero expired arrivals for seed %i',
    (seed) => {
      const rand = createRng(seed);
      const horizonHours = 72;
      const facilities: Facility[] = [
        { facilityId: 'F1', name: 'Facility 1', supportedStorageTypes: ['ambient'] },
        { facilityId: 'F2', name: 'Facility 2', supportedStorageTypes: ['ambient'] },
        { facilityId: 'F3', name: 'Facility 3', supportedStorageTypes: ['ambient'] },
      ];
      const medicines: Medicine[] = [
        {
          medicineId: 'M1',
          name: 'Medicine 1',
          storageType: 'ambient',
          minShelfLifeAfterArrivalHours: 6,
        },
        {
          medicineId: 'M2',
          name: 'Medicine 2',
          storageType: 'ambient',
          minShelfLifeAfterArrivalHours: 6,
        },
      ];

      const observedLots: ObservedLot[] = [];
      const worldTruth: WorldLotTruth[] = [];
      for (let i = 0; i < 12; i++) {
        const total = Math.floor(rand() * 80);
        const committed = Math.floor(rand() * (total + 1));
        const physical = Math.floor(rand() * 90); // intentionally may be < committed
        const lotId = `LOT-${seed}-${i}`;
        observedLots.push({
          lotId,
          facilityId: facilities[i % facilities.length]!.facilityId,
          medicineId: medicines[i % medicines.length]!.medicineId,
          observedTotalUnits: total,
          committedUnits: committed,
          countTimestampHour: 0,
          expiryHour: Math.floor(rand() * 96),
        });
        worldTruth.push({
          lotId,
          physicalTotalUnits: physical,
        });
      }

      const scheduledProcurements: ScheduledProcurement[] = Array.from({ length: 6 }, (_, i) => ({
        procurementId: `PROC-${seed}-${i}`,
        facilityId: facilities[i % facilities.length]!.facilityId,
        medicineId: medicines[i % medicines.length]!.medicineId,
        arrivalHour: Math.floor(rand() * horizonHours),
        quantityUnits: Math.floor(rand() * 50),
        expiryHour: Math.floor(rand() * 90),
      }));

      const transfers: InTransitTransfer[] = observedLots.slice(0, 3).map((lot, i) => {
        const dispatchHour = Math.floor(rand() * 24);
        const travel = 1 + Math.floor(rand() * 12);
        return {
          transferId: `XFER-${seed}-${i}`,
          lotId: lot.lotId,
          fromFacilityId: lot.facilityId,
          toFacilityId: facilities[(i + 1) % facilities.length]!.facilityId,
          medicineId: lot.medicineId,
          dispatchHour,
          arrivalHour: dispatchHour + travel,
          quantityUnits: Math.floor(rand() * 20),
          expiryHour: lot.expiryHour,
        };
      });

      const hourlyDemand: HourlyDemandEntry[] = [];
      for (let h = 0; h < horizonHours; h++) {
        for (const fac of facilities) {
          for (const med of medicines) {
            if (rand() < 0.6) {
              hourlyDemand.push({
                facilityId: fac.facilityId,
                medicineId: med.medicineId,
                hour: h,
                demandUnits: Math.floor(rand() * 15),
              });
            }
          }
        }
      }

      const observedRes = simulateObservedLedger({
        horizonHours,
        facilities,
        medicines,
        observedLots,
        scheduledProcurements,
        hourlyDemand,
        transfers,
      });

      const physicalRes = simulatePhysicalLedger({
        horizonHours,
        facilities,
        medicines,
        observedLots,
        worldTruth,
        scheduledProcurements,
        hourlyDemand,
        transfers,
      });

      for (const res of [observedRes, physicalRes]) {
        expect(verifySimulationConservation(res)).toBe(true);
        for (const snap of res.hourlySnapshots) {
          expect(snap.endFacilityUnits).toBeGreaterThanOrEqual(0);
          expect(snap.endInTransitUnits).toBeGreaterThanOrEqual(0);
          expect(snap.unmetUnits).toBeGreaterThanOrEqual(0);
          expect(snap.servedUnits).toBeGreaterThanOrEqual(0);
        }
        for (const point of res.byFacilityMedicineHour) {
          expect(point.endingTotalUnits).toBeGreaterThanOrEqual(0);
          expect(point.endingAvailableUnits).toBeGreaterThanOrEqual(0);
          expect(point.servedUnits + point.unmetUnits).toBe(point.demandUnits);
        }
        for (const lot of res.lotSummaries) {
          expect(lot.endingUnits).toBeGreaterThanOrEqual(0);
          expect(lot.consumedUnits).toBeGreaterThanOrEqual(0);
          expect(lot.expiredWasteUnits).toBeGreaterThanOrEqual(0);
        }
      }

      // Deterministic replay check
      const observedReplay = simulateObservedLedger({
        horizonHours,
        facilities,
        medicines,
        observedLots,
        scheduledProcurements,
        hourlyDemand,
        transfers,
      });
      expect(observedReplay).toEqual(observedRes);
    },
  );
});
