import {
  facilityMedicineKey,
  type Facility,
  type HourlyDemandEntry,
  type Medicine,
  type ObservedLot,
  type ScheduledProcurement,
  type WorldLotTruth,
} from './types';

export interface InTransitTransfer {
  readonly transferId: string;
  readonly lotId: string;
  readonly fromFacilityId: string;
  readonly toFacilityId: string;
  readonly medicineId: string;
  readonly dispatchHour: number;
  readonly arrivalHour: number;
  readonly quantityUnits: number;
  readonly expiryHour: number;
}

export interface ConservationCheckInput {
  readonly initialUnits: number;
  readonly arrivedReceipts: number;
  readonly currentFacilityUnits: number;
  readonly inTransitUnits: number;
  readonly consumedUnits: number;
  readonly expiredWasteUnits: number;
}

export interface ConservationCheckResult {
  readonly conserved: boolean;
  readonly expectedTotal: number;
  readonly actualTotal: number;
  readonly delta: number;
}

export function checkUnitConservation(input: ConservationCheckInput): ConservationCheckResult {
  const expectedTotal = input.initialUnits + input.arrivedReceipts;
  const actualTotal =
    input.currentFacilityUnits +
    input.inTransitUnits +
    input.consumedUnits +
    input.expiredWasteUnits;
  const delta = actualTotal - expectedTotal;
  return {
    conserved: delta === 0,
    expectedTotal,
    actualTotal,
    delta,
  };
}

export interface HourlyInventorySnapshot {
  readonly hour: number;
  readonly demandUnits: number;
  readonly servedUnits: number;
  readonly unmetUnits: number;
  readonly expiredWasteThisHour: number;
  readonly expiredInTransitWasteThisHour: number;
  readonly arrivedReceiptsThisHour: number;
  readonly endFacilityUnits: number;
  readonly endInTransitUnits: number;
  readonly cumulativeConsumedUnits: number;
  readonly cumulativeExpiredWasteUnits: number;
  readonly cumulativeArrivedExternalReceipts: number;
  readonly conservationDelta: number;
  readonly conservationValid: boolean;
}

export interface FacilityMedicineHourlyPoint {
  readonly facilityId: string;
  readonly medicineId: string;
  readonly hour: number;
  readonly demandUnits: number;
  readonly servedUnits: number;
  readonly unmetUnits: number;
  readonly partialFulfillment: boolean;
  readonly expiredWasteUnits: number;
  readonly expiredInTransitWasteUnits: number;
  readonly endingTotalUnits: number;
  readonly endingCommittedUnits: number;
  readonly endingAvailableUnits: number;
}

export interface LotConsumptionSummary {
  readonly lotId: string;
  readonly facilityId: string;
  readonly medicineId: string;
  readonly initialUnits: number;
  readonly committedUnits: number;
  readonly consumedUnits: number;
  readonly expiredWasteUnits: number;
  readonly endingUnits: number;
  readonly expiryHour: number;
  readonly countTimestampHour: number;
  readonly unbackedCommitmentShortfallUnits: number;
}

export interface InventorySimulationResult {
  readonly mode: 'observed' | 'physical';
  readonly horizonHours: number;
  readonly initialTotalUnits: number;
  readonly totalArrivedExternalReceipts: number;
  readonly totalConsumedUnits: number;
  readonly totalDemandUnits: number;
  readonly totalUnmetUnits: number;
  readonly totalFacilityExpiredWasteUnits: number;
  readonly totalExpiredInTransitWasteUnits: number;
  readonly totalExpiredWasteUnits: number;
  readonly endingFacilityUnits: number;
  readonly endingInTransitUnits: number;
  readonly totalUnbackedCommitmentShortfallUnits: number;
  readonly allHoursConserved: boolean;
  readonly hourlySnapshots: readonly HourlyInventorySnapshot[];
  readonly byFacilityMedicineHour: readonly FacilityMedicineHourlyPoint[];
  readonly lotSummaries: readonly LotConsumptionSummary[];
}

export interface ObservedLedgerInput {
  readonly horizonHours: number;
  readonly facilities: readonly Facility[];
  readonly medicines: readonly Medicine[];
  readonly observedLots: readonly ObservedLot[];
  readonly scheduledProcurements: readonly ScheduledProcurement[];
  readonly hourlyDemand: readonly HourlyDemandEntry[];
  readonly transfers?: readonly InTransitTransfer[];
}

export interface PhysicalLedgerInput extends ObservedLedgerInput {
  readonly worldTruth: readonly WorldLotTruth[];
}

interface MutableLot {
  readonly lotId: string;
  readonly facilityId: string;
  readonly medicineId: string;
  readonly initialUnits: number;
  readonly initialCommittedUnits: number;
  readonly countTimestampHour: number;
  readonly expiryHour: number;
  readonly unbackedCommitmentShortfallUnits: number;
  totalUnits: number;
  committedUnits: number;
  consumedUnits: number;
  expiredWasteUnits: number;
  expired: boolean;
}

interface ActiveInTransit {
  readonly transferId: string;
  readonly lotId: string;
  readonly toFacilityId: string;
  readonly medicineId: string;
  readonly arrivalHour: number;
  readonly quantityUnits: number;
  readonly expiryHour: number;
}

export function verifySimulationConservation(result: InventorySimulationResult): boolean {
  return (
    result.allHoursConserved &&
    result.hourlySnapshots.every((snap) => snap.conservationValid && snap.conservationDelta === 0)
  );
}

export function simulateObservedLedger(input: ObservedLedgerInput): InventorySimulationResult {
  return runLedgerSimulation('observed', input, undefined);
}

export function simulatePhysicalLedger(input: PhysicalLedgerInput): InventorySimulationResult {
  return runLedgerSimulation('physical', input, input.worldTruth);
}

function runLedgerSimulation(
  mode: 'observed' | 'physical',
  input: ObservedLedgerInput,
  worldTruth: readonly WorldLotTruth[] | undefined,
): InventorySimulationResult {
  const truthByLot = new Map<string, number>();
  if (worldTruth !== undefined) {
    for (const truth of worldTruth) {
      truthByLot.set(truth.lotId, truth.physicalTotalUnits);
    }
  }

  const lots: MutableLot[] = [];
  const lotById = new Map<string, MutableLot>();
  let initialTotalUnits = 0;
  let totalUnbackedCommitmentShortfallUnits = 0;

  for (const obs of input.observedLots) {
    const startingTotal =
      mode === 'physical' ? (truthByLot.get(obs.lotId) ?? obs.observedTotalUnits) : obs.observedTotalUnits;
    const shortfall = Math.max(0, obs.committedUnits - startingTotal);
    totalUnbackedCommitmentShortfallUnits += shortfall;
    initialTotalUnits += startingTotal;

    const mutableLot: MutableLot = {
      lotId: obs.lotId,
      facilityId: obs.facilityId,
      medicineId: obs.medicineId,
      initialUnits: startingTotal,
      initialCommittedUnits: obs.committedUnits,
      countTimestampHour: obs.countTimestampHour,
      expiryHour: obs.expiryHour,
      unbackedCommitmentShortfallUnits: shortfall,
      totalUnits: startingTotal,
      committedUnits: obs.committedUnits,
      consumedUnits: 0,
      expiredWasteUnits: 0,
      expired: false,
    };
    lots.push(mutableLot);
    lotById.set(mutableLot.lotId, mutableLot);
  }

  // Index procurements by arrival hour
  const procurementsByHour = new Map<number, ScheduledProcurement[]>();
  for (const proc of input.scheduledProcurements) {
    const bucket = procurementsByHour.get(proc.arrivalHour);
    if (bucket) {
      bucket.push(proc);
    } else {
      procurementsByHour.set(proc.arrivalHour, [proc]);
    }
  }

  // Index transfers by dispatch hour and track active in-transit shipments
  const transfersToDispatchByHour = new Map<number, InTransitTransfer[]>();
  const activeInTransit: ActiveInTransit[] = [];
  if (input.transfers !== undefined) {
    for (const transfer of input.transfers) {
      if (transfer.quantityUnits <= 0) {
        continue;
      }
      if (transfer.dispatchHour < 0) {
        // Already in transit prior to h = 0
        initialTotalUnits += transfer.quantityUnits;
        activeInTransit.push({
          transferId: transfer.transferId,
          lotId: transfer.lotId,
          toFacilityId: transfer.toFacilityId,
          medicineId: transfer.medicineId,
          arrivalHour: transfer.arrivalHour,
          quantityUnits: transfer.quantityUnits,
          expiryHour: transfer.expiryHour,
        });
      } else {
        const bucket = transfersToDispatchByHour.get(transfer.dispatchHour);
        if (bucket) {
          bucket.push(transfer);
        } else {
          transfersToDispatchByHour.set(transfer.dispatchHour, [transfer]);
        }
      }
    }
  }

  // Index hourly demand by hour and (facilityId, medicineId)
  const demandByHour = new Map<number, Map<string, number>>();
  const pairsSet = new Set<string>();
  const pairs: Array<{ readonly facilityId: string; readonly medicineId: string }> = [];

  const registerPair = (facilityId: string, medicineId: string): void => {
    const key = facilityMedicineKey(facilityId, medicineId);
    if (!pairsSet.has(key)) {
      pairsSet.add(key);
      pairs.push({ facilityId, medicineId });
    }
  };

  for (const fac of input.facilities) {
    for (const med of input.medicines) {
      registerPair(fac.facilityId, med.medicineId);
    }
  }
  for (const lot of input.observedLots) {
    registerPair(lot.facilityId, lot.medicineId);
  }
  for (const entry of input.hourlyDemand) {
    registerPair(entry.facilityId, entry.medicineId);
    let hourMap = demandByHour.get(entry.hour);
    if (!hourMap) {
      hourMap = new Map<string, number>();
      demandByHour.set(entry.hour, hourMap);
    }
    const key = facilityMedicineKey(entry.facilityId, entry.medicineId);
    hourMap.set(key, (hourMap.get(key) ?? 0) + entry.demandUnits);
  }

  pairs.sort((a, b) => {
    const facCmp = a.facilityId.localeCompare(b.facilityId);
    return facCmp !== 0 ? facCmp : a.medicineId.localeCompare(b.medicineId);
  });

  const hourlySnapshots: HourlyInventorySnapshot[] = [];
  const byFacilityMedicineHour: FacilityMedicineHourlyPoint[] = [];

  let cumulativeConsumedUnits = 0;
  let cumulativeFacilityExpiredWasteUnits = 0;
  let cumulativeExpiredInTransitWasteUnits = 0;
  let cumulativeArrivedExternalReceipts = 0;
  let totalDemandUnits = 0;
  let totalUnmetUnits = 0;
  let allHoursConserved = true;

  for (let h = 0; h < input.horizonHours; h++) {
    let expiredWasteThisHour = 0;
    let expiredInTransitWasteThisHour = 0;
    let arrivedReceiptsThisHour = 0;
    const expiredByPair = new Map<string, number>();
    const expiredInTransitByPair = new Map<string, number>();

    // Step 1: Expiry step (expiryHour <= h)
    for (const lot of lots) {
      if (!lot.expired && lot.expiryHour <= h) {
        const wasted = lot.totalUnits;
        if (wasted > 0) {
          expiredWasteThisHour += wasted;
          cumulativeFacilityExpiredWasteUnits += wasted;
          lot.expiredWasteUnits += wasted;
          const pairKey = facilityMedicineKey(lot.facilityId, lot.medicineId);
          expiredByPair.set(pairKey, (expiredByPair.get(pairKey) ?? 0) + wasted);
        }
        lot.totalUnits = 0;
        lot.committedUnits = 0;
        lot.expired = true;
      }
    }

    // Step 2: Receipt step (arrivalHour === h)
    // 2a: Scheduled procurements arriving at h
    const arrivingProcurements = procurementsByHour.get(h);
    if (arrivingProcurements) {
      for (const proc of arrivingProcurements) {
        arrivedReceiptsThisHour += proc.quantityUnits;
        cumulativeArrivedExternalReceipts += proc.quantityUnits;

        if (proc.quantityUnits === 0) {
          continue;
        }

        if (proc.expiryHour <= h) {
          expiredInTransitWasteThisHour += proc.quantityUnits;
          expiredWasteThisHour += proc.quantityUnits;
          cumulativeExpiredInTransitWasteUnits += proc.quantityUnits;
          const pairKey = facilityMedicineKey(proc.facilityId, proc.medicineId);
          expiredInTransitByPair.set(
            pairKey,
            (expiredInTransitByPair.get(pairKey) ?? 0) + proc.quantityUnits,
          );
          expiredByPair.set(pairKey, (expiredByPair.get(pairKey) ?? 0) + proc.quantityUnits);
        } else {
          const newLotId = proc.lotId !== undefined && !lotById.has(proc.lotId)
            ? proc.lotId
            : `PROC:${proc.procurementId}`;
          const arrivedLot: MutableLot = {
            lotId: newLotId,
            facilityId: proc.facilityId,
            medicineId: proc.medicineId,
            initialUnits: 0,
            initialCommittedUnits: 0,
            countTimestampHour: h,
            expiryHour: proc.expiryHour,
            unbackedCommitmentShortfallUnits: 0,
            totalUnits: proc.quantityUnits,
            committedUnits: 0,
            consumedUnits: 0,
            expiredWasteUnits: 0,
            expired: false,
          };
          lots.push(arrivedLot);
          lotById.set(arrivedLot.lotId, arrivedLot);
        }
      }
    }

    // 2b: In-transit transfers arriving at h
    for (let i = activeInTransit.length - 1; i >= 0; i--) {
      const shipment = activeInTransit[i]!;
      if (shipment.arrivalHour === h) {
        activeInTransit.splice(i, 1);
        if (shipment.expiryHour <= h) {
          expiredInTransitWasteThisHour += shipment.quantityUnits;
          expiredWasteThisHour += shipment.quantityUnits;
          cumulativeExpiredInTransitWasteUnits += shipment.quantityUnits;
          const pairKey = facilityMedicineKey(shipment.toFacilityId, shipment.medicineId);
          expiredInTransitByPair.set(
            pairKey,
            (expiredInTransitByPair.get(pairKey) ?? 0) + shipment.quantityUnits,
          );
          expiredByPair.set(pairKey, (expiredByPair.get(pairKey) ?? 0) + shipment.quantityUnits);
        } else {
          const arrivedLot: MutableLot = {
            lotId: `XFER:${shipment.transferId}:${shipment.lotId}`,
            facilityId: shipment.toFacilityId,
            medicineId: shipment.medicineId,
            initialUnits: 0,
            initialCommittedUnits: 0,
            countTimestampHour: h,
            expiryHour: shipment.expiryHour,
            unbackedCommitmentShortfallUnits: 0,
            totalUnits: shipment.quantityUnits,
            committedUnits: 0,
            consumedUnits: 0,
            expiredWasteUnits: 0,
            expired: false,
          };
          lots.push(arrivedLot);
          lotById.set(arrivedLot.lotId, arrivedLot);
        }
      }
    }

    // Optional intra-horizon dispatches scheduled at hour h
    const outgoingTransfers = transfersToDispatchByHour.get(h);
    if (outgoingTransfers) {
      for (const transfer of outgoingTransfers) {
        const donorLot = lotById.get(transfer.lotId);
        if (!donorLot || donorLot.expired || donorLot.expiryHour <= h) {
          continue;
        }
        const available = Math.max(0, donorLot.totalUnits - donorLot.committedUnits);
        const take = Math.min(transfer.quantityUnits, available);
        if (take > 0) {
          donorLot.totalUnits -= take;
          activeInTransit.push({
            transferId: transfer.transferId,
            lotId: transfer.lotId,
            toFacilityId: transfer.toFacilityId,
            medicineId: transfer.medicineId,
            arrivalHour: transfer.arrivalHour,
            quantityUnits: take,
            expiryHour: donorLot.expiryHour,
          });
        }
      }
    }

    // Step 3: FEFO demand fulfillment (expiryHour > h, available > 0, sorted by expiryHour asc, lotId asc)
    const hourDemands = demandByHour.get(h);
    let demandThisHour = 0;
    let servedThisHour = 0;
    let unmetThisHour = 0;

    for (const pair of pairs) {
      const pairKey = facilityMedicineKey(pair.facilityId, pair.medicineId);
      const demand = hourDemands?.get(pairKey) ?? 0;
      let remainingDemand = demand;
      let served = 0;

      if (demand > 0) {
        const eligibleLots = lots
          .filter(
            (lot) =>
              !lot.expired &&
              lot.facilityId === pair.facilityId &&
              lot.medicineId === pair.medicineId &&
              lot.expiryHour > h &&
              lot.totalUnits - lot.committedUnits > 0,
          )
          .sort((a, b) => {
            const expCmp = a.expiryHour - b.expiryHour;
            return expCmp !== 0 ? expCmp : a.lotId.localeCompare(b.lotId);
          });

        for (const lot of eligibleLots) {
          if (remainingDemand === 0) {
            break;
          }
          const available = Math.max(0, lot.totalUnits - lot.committedUnits);
          const take = Math.min(remainingDemand, available);
          if (take > 0) {
            lot.totalUnits -= take;
            lot.consumedUnits += take;
            remainingDemand -= take;
            served += take;
            cumulativeConsumedUnits += take;
          }
        }
      }

      const unmet = demand - served;
      demandThisHour += demand;
      servedThisHour += served;
      unmetThisHour += unmet;

      // Summarize ending stock for this (facilityId, medicineId) at hour h
      let endingTotalUnits = 0;
      let endingCommittedUnits = 0;
      let endingAvailableUnits = 0;
      for (const lot of lots) {
        if (!lot.expired && lot.facilityId === pair.facilityId && lot.medicineId === pair.medicineId) {
          endingTotalUnits += lot.totalUnits;
          endingCommittedUnits += lot.committedUnits;
          endingAvailableUnits += Math.max(0, lot.totalUnits - lot.committedUnits);
        }
      }

      byFacilityMedicineHour.push({
        facilityId: pair.facilityId,
        medicineId: pair.medicineId,
        hour: h,
        demandUnits: demand,
        servedUnits: served,
        unmetUnits: unmet,
        partialFulfillment: served > 0 && served < demand,
        expiredWasteUnits: expiredByPair.get(pairKey) ?? 0,
        expiredInTransitWasteUnits: expiredInTransitByPair.get(pairKey) ?? 0,
        endingTotalUnits,
        endingCommittedUnits,
        endingAvailableUnits,
      });
    }

    totalDemandUnits += demandThisHour;
    totalUnmetUnits += unmetThisHour;

    let endFacilityUnits = 0;
    for (const lot of lots) {
      endFacilityUnits += lot.totalUnits;
    }
    let endInTransitUnits = 0;
    for (const shipment of activeInTransit) {
      endInTransitUnits += shipment.quantityUnits;
    }

    const cumulativeExpiredWasteUnits =
      cumulativeFacilityExpiredWasteUnits + cumulativeExpiredInTransitWasteUnits;
    const conservation = checkUnitConservation({
      initialUnits: initialTotalUnits,
      arrivedReceipts: cumulativeArrivedExternalReceipts,
      currentFacilityUnits: endFacilityUnits,
      inTransitUnits: endInTransitUnits,
      consumedUnits: cumulativeConsumedUnits,
      expiredWasteUnits: cumulativeExpiredWasteUnits,
    });

    if (!conservation.conserved) {
      allHoursConserved = false;
    }

    hourlySnapshots.push({
      hour: h,
      demandUnits: demandThisHour,
      servedUnits: servedThisHour,
      unmetUnits: unmetThisHour,
      expiredWasteThisHour,
      expiredInTransitWasteThisHour,
      arrivedReceiptsThisHour,
      endFacilityUnits,
      endInTransitUnits,
      cumulativeConsumedUnits,
      cumulativeExpiredWasteUnits,
      cumulativeArrivedExternalReceipts,
      conservationDelta: conservation.delta,
      conservationValid: conservation.conserved,
    });
  }

  const lastSnapshot = hourlySnapshots[hourlySnapshots.length - 1];
  const lotSummaries: LotConsumptionSummary[] = lots
    .filter((l) => l.initialUnits > 0 || l.consumedUnits > 0 || l.expiredWasteUnits > 0 || l.totalUnits > 0)
    .map((l) => ({
      lotId: l.lotId,
      facilityId: l.facilityId,
      medicineId: l.medicineId,
      initialUnits: l.initialUnits,
      committedUnits: l.initialCommittedUnits,
      consumedUnits: l.consumedUnits,
      expiredWasteUnits: l.expiredWasteUnits,
      endingUnits: l.totalUnits,
      expiryHour: l.expiryHour,
      countTimestampHour: l.countTimestampHour,
      unbackedCommitmentShortfallUnits: l.unbackedCommitmentShortfallUnits,
    }));

  return {
    mode,
    horizonHours: input.horizonHours,
    initialTotalUnits,
    totalArrivedExternalReceipts: cumulativeArrivedExternalReceipts,
    totalConsumedUnits: cumulativeConsumedUnits,
    totalDemandUnits,
    totalUnmetUnits,
    totalFacilityExpiredWasteUnits: cumulativeFacilityExpiredWasteUnits,
    totalExpiredInTransitWasteUnits: cumulativeExpiredInTransitWasteUnits,
    totalExpiredWasteUnits:
      cumulativeFacilityExpiredWasteUnits + cumulativeExpiredInTransitWasteUnits,
    endingFacilityUnits: lastSnapshot?.endFacilityUnits ?? initialTotalUnits,
    endingInTransitUnits: lastSnapshot?.endInTransitUnits ?? 0,
    totalUnbackedCommitmentShortfallUnits,
    allHoursConserved,
    hourlySnapshots,
    byFacilityMedicineHour,
    lotSummaries,
  };
}
