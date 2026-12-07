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

interface PairState {
  readonly facilityId: string;
  readonly medicineId: string;
  readonly key: string;
  lots: MutableLot[] | undefined;
  demandByHour: Float64Array | undefined;
  totalUnits: number;
  committedUnits: number;
  availableUnits: number;
  activeLotStartIdx: number;
  expiredWasteThisHour: number;
  expiredInTransitWasteThisHour: number;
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
  pair: PairState | undefined;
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
  return runLedgerSimulation('observed', input, undefined, undefined).result;
}

export function simulatePhysicalLedger(input: PhysicalLedgerInput): InventorySimulationResult {
  return runLedgerSimulation('physical', input, input.worldTruth, undefined).result;
}

export function simulatePhysicalLedgerCompact(
  input: PhysicalLedgerInput,
  shortagePairKeys: ReadonlySet<string>,
): {
  readonly result: InventorySimulationResult;
  readonly timelines: ReadonlyMap<string, readonly number[]>;
} {
  return runLedgerSimulation('physical', input, input.worldTruth, shortagePairKeys);
}

const demandCacheByArray = new WeakMap<
  readonly HourlyDemandEntry[],
  {
    readonly horizonHours: number;
    readonly length: number;
    readonly firstRef: HourlyDemandEntry | undefined;
    readonly lastRef: HourlyDemandEntry | undefined;
    readonly entries: ReadonlyArray<{
      readonly facilityId: string;
      readonly medicineId: string;
      readonly demandByHour: Float64Array;
    }>;
  }
>();

function runLedgerSimulation(
  mode: 'observed' | 'physical',
  input: ObservedLedgerInput,
  worldTruth: readonly WorldLotTruth[] | undefined,
  compactShortageKeys: ReadonlySet<string> | undefined,
): {
  readonly result: InventorySimulationResult;
  readonly timelines: ReadonlyMap<string, readonly number[]>;
} {
  const emitHourlyPoints = compactShortageKeys === undefined;
  const truthByLot = new Map<string, number>();
  if (worldTruth !== undefined) {
    for (const truth of worldTruth) {
      truthByLot.set(truth.lotId, truth.physicalTotalUnits);
    }
  }

  const pairsByKey = new Map<string, PairState>();
  const pairs: PairState[] = [];

  const registerPair = (facilityId: string, medicineId: string): PairState => {
    const key = facilityMedicineKey(facilityId, medicineId);
    let pair = pairsByKey.get(key);
    if (!pair) {
      pair = {
        facilityId,
        medicineId,
        key,
        lots: undefined,
        demandByHour: undefined,
        totalUnits: 0,
        committedUnits: 0,
        availableUnits: 0,
        activeLotStartIdx: 0,
        expiredWasteThisHour: 0,
        expiredInTransitWasteThisHour: 0,
      };
      pairsByKey.set(key, pair);
      pairs.push(pair);
    }
    return pair;
  };

  for (const fac of input.facilities) {
    for (const med of input.medicines) {
      registerPair(fac.facilityId, med.medicineId);
    }
  }

  const lots: MutableLot[] = [];
  const lotById = new Map<string, MutableLot>();
  const lotsByExpiryHour = new Map<number, MutableLot[]>();
  const pairsNeedingSort: PairState[] = [];
  let initialTotalUnits = 0;
  let currentFacilityUnits = 0;
  let totalUnbackedCommitmentShortfallUnits = 0;

  const registerActiveLot = (lot: MutableLot, sortImmediately: boolean): void => {
    lots.push(lot);
    lotById.set(lot.lotId, lot);
    const pair = registerPair(lot.facilityId, lot.medicineId);
    lot.pair = pair;
    pair.totalUnits += lot.totalUnits;
    pair.committedUnits += lot.committedUnits;
    pair.availableUnits += Math.max(0, lot.totalUnits - lot.committedUnits);

    if (pair.lots === undefined) {
      pair.lots = [lot];
    } else {
      pair.lots.push(lot);
      if (sortImmediately) {
        pair.lots.sort((a, b) => {
          const expCmp = a.expiryHour - b.expiryHour;
          return expCmp !== 0 ? expCmp : a.lotId.localeCompare(b.lotId);
        });
        pair.activeLotStartIdx = 0;
      } else if (pair.lots.length === 2) {
        pairsNeedingSort.push(pair);
      }
    }
    const expBucketHour = lot.expiryHour <= 0 ? 0 : lot.expiryHour;
    const expList = lotsByExpiryHour.get(expBucketHour);
    if (expList) {
      expList.push(lot);
    } else {
      lotsByExpiryHour.set(expBucketHour, [lot]);
    }
  };

  for (const obs of input.observedLots) {
    const startingTotal =
      mode === 'physical' ? (truthByLot.get(obs.lotId) ?? obs.observedTotalUnits) : obs.observedTotalUnits;
    const shortfall = Math.max(0, obs.committedUnits - startingTotal);
    totalUnbackedCommitmentShortfallUnits += shortfall;
    initialTotalUnits += startingTotal;
    currentFacilityUnits += startingTotal;

    const mutableLot: MutableLot = {
      lotId: obs.lotId,
      facilityId: obs.facilityId,
      medicineId: obs.medicineId,
      initialUnits: startingTotal,
      initialCommittedUnits: obs.committedUnits,
      countTimestampHour: obs.countTimestampHour,
      expiryHour: obs.expiryHour,
      unbackedCommitmentShortfallUnits: shortfall,
      pair: undefined,
      totalUnits: startingTotal,
      committedUnits: obs.committedUnits,
      consumedUnits: 0,
      expiredWasteUnits: 0,
      expired: false,
    };
    registerActiveLot(mutableLot, false);
  }

  for (let i = 0; i < pairsNeedingSort.length; i++) {
    pairsNeedingSort[i]!.lots!.sort((a, b) => {
      const expCmp = a.expiryHour - b.expiryHour;
      return expCmp !== 0 ? expCmp : a.lotId.localeCompare(b.lotId);
    });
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

  // Index transfers by dispatch hour and track active in-transit shipments by arrival hour
  const transfersToDispatchByHour = new Map<number, InTransitTransfer[]>();
  const inTransitByArrivalHour = new Map<number, ActiveInTransit[]>();
  let currentInTransitUnits = 0;
  if (input.transfers !== undefined) {
    for (const transfer of input.transfers) {
      if (transfer.quantityUnits <= 0) {
        continue;
      }
      if (transfer.dispatchHour < 0) {
        // Already in transit prior to h = 0
        initialTotalUnits += transfer.quantityUnits;
        currentInTransitUnits += transfer.quantityUnits;
        const arrivalBucket = inTransitByArrivalHour.get(transfer.arrivalHour);
        const shipment: ActiveInTransit = {
          transferId: transfer.transferId,
          lotId: transfer.lotId,
          toFacilityId: transfer.toFacilityId,
          medicineId: transfer.medicineId,
          arrivalHour: transfer.arrivalHour,
          quantityUnits: transfer.quantityUnits,
          expiryHour: transfer.expiryHour,
        };
        if (arrivalBucket) {
          arrivalBucket.push(shipment);
        } else {
          inTransitByArrivalHour.set(transfer.arrivalHour, [shipment]);
        }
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

  const demandLen = input.hourlyDemand.length;
  const firstDemandRef = demandLen > 0 ? input.hourlyDemand[0] : undefined;
  const lastDemandRef = demandLen > 0 ? input.hourlyDemand[demandLen - 1] : undefined;
  const cachedDemand = demandCacheByArray.get(input.hourlyDemand);
  if (
    cachedDemand !== undefined &&
    cachedDemand.horizonHours === input.horizonHours &&
    cachedDemand.length === demandLen &&
    cachedDemand.firstRef === firstDemandRef &&
    cachedDemand.lastRef === lastDemandRef
  ) {
    for (let i = 0; i < cachedDemand.entries.length; i++) {
      const item = cachedDemand.entries[i]!;
      registerPair(item.facilityId, item.medicineId).demandByHour = item.demandByHour;
    }
  } else {
    const demandEntries: Array<{
      readonly facilityId: string;
      readonly medicineId: string;
      readonly demandByHour: Float64Array;
    }> = [];
    let lastDemandFac = '';
    let lastDemandMed = '';
    let lastDemandPair: PairState | undefined;
    for (const entry of input.hourlyDemand) {
      let pair: PairState;
      if (entry.facilityId === lastDemandFac && entry.medicineId === lastDemandMed && lastDemandPair !== undefined) {
        pair = lastDemandPair;
      } else {
        pair = registerPair(entry.facilityId, entry.medicineId);
        lastDemandFac = entry.facilityId;
        lastDemandMed = entry.medicineId;
        lastDemandPair = pair;
      }
      if (entry.hour >= 0 && entry.hour < input.horizonHours && entry.demandUnits > 0) {
        if (pair.demandByHour === undefined) {
          pair.demandByHour = new Float64Array(input.horizonHours);
          demandEntries.push({
            facilityId: pair.facilityId,
            medicineId: pair.medicineId,
            demandByHour: pair.demandByHour,
          });
        }
        pair.demandByHour[entry.hour] = pair.demandByHour[entry.hour]! + entry.demandUnits;
      }
    }
    demandCacheByArray.set(input.hourlyDemand, {
      horizonHours: input.horizonHours,
      length: demandLen,
      firstRef: firstDemandRef,
      lastRef: lastDemandRef,
      entries: demandEntries,
    });
  }

  pairs.sort((a, b) => {
    const facCmp = a.facilityId.localeCompare(b.facilityId);
    return facCmp !== 0 ? facCmp : a.medicineId.localeCompare(b.medicineId);
  });

  const hourlySnapshots: HourlyInventorySnapshot[] = new Array<HourlyInventorySnapshot>(input.horizonHours);
  const byFacilityMedicineHour: FacilityMedicineHourlyPoint[] = emitHourlyPoints
    ? new Array<FacilityMedicineHourlyPoint>(input.horizonHours * pairs.length)
    : [];
  const compactTimelines = new Map<string, number[]>();
  const pairTimelines: Array<number[] | undefined> = emitHourlyPoints
    ? []
    : pairs.map((pair) => {
        if (compactShortageKeys.has(pair.key)) {
          const arr = new Array<number>(input.horizonHours).fill(0);
          compactTimelines.set(pair.key, arr);
          return arr;
        }
        return undefined;
      });
  let outPointIdx = 0;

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

    // Step 1: Expiry step (expiryHour <= h)
    const expiringLots = lotsByExpiryHour.get(h);
    if (expiringLots) {
      for (const lot of expiringLots) {
        if (!lot.expired && lot.expiryHour <= h) {
          const wasted = lot.totalUnits;
          const pair = lot.pair!;
          pair.totalUnits -= wasted;
          pair.committedUnits -= lot.committedUnits;
          pair.availableUnits -= Math.max(0, wasted - lot.committedUnits);
          if (wasted > 0) {
            expiredWasteThisHour += wasted;
            cumulativeFacilityExpiredWasteUnits += wasted;
            currentFacilityUnits -= wasted;
            lot.expiredWasteUnits += wasted;
            pair.expiredWasteThisHour += wasted;
          }
          lot.totalUnits = 0;
          lot.committedUnits = 0;
          lot.expired = true;
        }
      }
      lotsByExpiryHour.delete(h);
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
          const pair = pairsByKey.get(facilityMedicineKey(proc.facilityId, proc.medicineId));
          if (pair !== undefined) {
            pair.expiredInTransitWasteThisHour += proc.quantityUnits;
            pair.expiredWasteThisHour += proc.quantityUnits;
          }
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
            pair: undefined,
            totalUnits: proc.quantityUnits,
            committedUnits: 0,
            consumedUnits: 0,
            expiredWasteUnits: 0,
            expired: false,
          };
          currentFacilityUnits += proc.quantityUnits;
          registerActiveLot(arrivedLot, true);
        }
      }
    }

    // 2b: In-transit transfers arriving at h
    const arrivingTransfers = inTransitByArrivalHour.get(h);
    if (arrivingTransfers) {
      inTransitByArrivalHour.delete(h);
      for (const shipment of arrivingTransfers) {
        currentInTransitUnits -= shipment.quantityUnits;
        if (shipment.expiryHour <= h) {
          expiredInTransitWasteThisHour += shipment.quantityUnits;
          expiredWasteThisHour += shipment.quantityUnits;
          cumulativeExpiredInTransitWasteUnits += shipment.quantityUnits;
          const pair = pairsByKey.get(facilityMedicineKey(shipment.toFacilityId, shipment.medicineId));
          if (pair !== undefined) {
            pair.expiredInTransitWasteThisHour += shipment.quantityUnits;
            pair.expiredWasteThisHour += shipment.quantityUnits;
          }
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
            pair: undefined,
            totalUnits: shipment.quantityUnits,
            committedUnits: 0,
            consumedUnits: 0,
            expiredWasteUnits: 0,
            expired: false,
          };
          currentFacilityUnits += shipment.quantityUnits;
          registerActiveLot(arrivedLot, true);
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
          const donorPair = donorLot.pair!;
          donorPair.totalUnits -= take;
          donorPair.availableUnits -= take;
          currentFacilityUnits -= take;
          currentInTransitUnits += take;
          const shipment: ActiveInTransit = {
            transferId: transfer.transferId,
            lotId: transfer.lotId,
            toFacilityId: transfer.toFacilityId,
            medicineId: transfer.medicineId,
            arrivalHour: transfer.arrivalHour,
            quantityUnits: take,
            expiryHour: donorLot.expiryHour,
          };
          const arrivalBucket = inTransitByArrivalHour.get(transfer.arrivalHour);
          if (arrivalBucket) {
            arrivalBucket.push(shipment);
          } else {
            inTransitByArrivalHour.set(transfer.arrivalHour, [shipment]);
          }
        }
      }
    }

    // Step 3: FEFO demand fulfillment (expiryHour > h, available > 0, sorted by expiryHour asc, lotId asc)
    let demandThisHour = 0;
    let servedThisHour = 0;
    let unmetThisHour = 0;

    for (let pIdx = 0; pIdx < pairs.length; pIdx++) {
      const pair = pairs[pIdx]!;
      const demand = pair.demandByHour !== undefined ? pair.demandByHour[h]! : 0;
      let served = 0;

      if (demand > 0 && pair.availableUnits > 0 && pair.lots !== undefined) {
        let remainingDemand = demand;
        const pairLots = pair.lots;
        for (let lIdx = pair.activeLotStartIdx; lIdx < pairLots.length; lIdx++) {
          const lot = pairLots[lIdx]!;
          if (lot.expired) {
            if (lIdx === pair.activeLotStartIdx) {
              pair.activeLotStartIdx = lIdx + 1;
            }
            continue;
          }
          if (lot.expiryHour > h) {
            const available = Math.max(0, lot.totalUnits - lot.committedUnits);
            if (available > 0) {
              const take = Math.min(remainingDemand, available);
              lot.totalUnits -= take;
              lot.consumedUnits += take;
              pair.totalUnits -= take;
              pair.availableUnits -= take;
              remainingDemand -= take;
              served += take;
              cumulativeConsumedUnits += take;
              currentFacilityUnits -= take;
              if (remainingDemand === 0) {
                break;
              }
            }
          }
        }
      }

      const unmet = demand - served;
      demandThisHour += demand;
      servedThisHour += served;
      unmetThisHour += unmet;

      if (emitHourlyPoints) {
        const expiredWasteUnits = pair.expiredWasteThisHour;
        const expiredInTransitWasteUnits = pair.expiredInTransitWasteThisHour;
        pair.expiredWasteThisHour = 0;
        pair.expiredInTransitWasteThisHour = 0;

        byFacilityMedicineHour[outPointIdx++] = {
          facilityId: pair.facilityId,
          medicineId: pair.medicineId,
          hour: h,
          demandUnits: demand,
          servedUnits: served,
          unmetUnits: unmet,
          partialFulfillment: served > 0 && served < demand,
          expiredWasteUnits,
          expiredInTransitWasteUnits,
          endingTotalUnits: pair.totalUnits,
          endingCommittedUnits: pair.committedUnits,
          endingAvailableUnits: pair.availableUnits,
        };
      } else if (unmet > 0) {
        const tl = pairTimelines[pIdx];
        if (tl !== undefined) {
          tl[h] = unmet;
        }
      }
    }

    totalDemandUnits += demandThisHour;
    totalUnmetUnits += unmetThisHour;

    const endFacilityUnits = currentFacilityUnits;
    const endInTransitUnits = currentInTransitUnits;

    const cumulativeExpiredWasteUnits =
      cumulativeFacilityExpiredWasteUnits + cumulativeExpiredInTransitWasteUnits;
    const expectedTotal = initialTotalUnits + cumulativeArrivedExternalReceipts;
    const actualTotal =
      endFacilityUnits +
      endInTransitUnits +
      cumulativeConsumedUnits +
      cumulativeExpiredWasteUnits;
    const conservationDelta = actualTotal - expectedTotal;
    const conservationValid = conservationDelta === 0;

    if (!conservationValid) {
      allHoursConserved = false;
    }

    hourlySnapshots[h] = {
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
      conservationDelta,
      conservationValid,
    };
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
    result: {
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
    },
    timelines: compactTimelines,
  };
}
