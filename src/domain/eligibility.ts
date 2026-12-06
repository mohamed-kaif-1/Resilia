import {
  reasonArrivalAfterDeadline,
  reasonCommittedStock,
  reasonExpiryAtArrival,
  reasonExpiryBeforeUse,
  reasonInsufficientRouteCapacity,
  reasonRouteUnavailable,
  reasonStorageIncompatible,
} from './reasons';
import type { DecisionReason, Facility, Medicine, ObservedLot, Route } from './types';

export interface EligibilityInput {
  readonly donorLot: ObservedLot;
  readonly route: Route | undefined;
  readonly recipientFacility: Facility;
  readonly medicine: Medicine;
  readonly dispatchHour: number;
  readonly needByHour: number;
  readonly remainingRouteCapacity: number;
}

export interface EligibilityResult {
  readonly eligible: boolean;
  readonly arrivalHour: number | null;
  readonly availableLotUnits: number;
  readonly rejectedReasons: readonly DecisionReason[];
}

export function evaluateTransferEligibility(input: EligibilityInput): EligibilityResult {
  const {
    donorLot,
    route,
    recipientFacility,
    medicine,
    dispatchHour,
    needByHour,
    remainingRouteCapacity,
  } = input;

  const rejectedReasons: DecisionReason[] = [];
  const availableLotUnits = Math.max(0, donorLot.observedTotalUnits - donorLot.committedUnits);

  if (route === undefined || !route.available) {
    rejectedReasons.push(
      reasonRouteUnavailable({
        routeId: route !== undefined ? route.routeId : null,
        fromFacilityId: donorLot.facilityId,
        toFacilityId: recipientFacility.facilityId,
      }),
    );
  }

  const recipientSupported = recipientFacility.supportedStorageTypes.includes(medicine.storageType);
  const routeSupported =
    route === undefined || route.supportedStorageTypes.includes(medicine.storageType);

  if (!recipientSupported || !routeSupported) {
    rejectedReasons.push(
      reasonStorageIncompatible({
        medicineId: medicine.medicineId,
        storageType: medicine.storageType,
        recipientFacilityId: recipientFacility.facilityId,
        recipientSupported,
        routeId: route !== undefined ? route.routeId : null,
        routeSupported,
      }),
    );
  }

  if (remainingRouteCapacity <= 0) {
    rejectedReasons.push(
      reasonInsufficientRouteCapacity({
        routeId: route !== undefined ? route.routeId : 'MISSING_ROUTE',
        remainingCapacityUnits: remainingRouteCapacity,
      }),
    );
  }

  if (availableLotUnits <= 0) {
    rejectedReasons.push(
      reasonCommittedStock({
        lotId: donorLot.lotId,
        observedTotalUnits: donorLot.observedTotalUnits,
        committedUnits: donorLot.committedUnits,
      }),
    );
  }

  let arrivalHour: number | null = null;
  if (route !== undefined) {
    arrivalHour = dispatchHour + route.travelHours;

    if (arrivalHour > needByHour) {
      rejectedReasons.push(
        reasonArrivalAfterDeadline({
          routeId: route.routeId,
          dispatchHour,
          travelHours: route.travelHours,
          arrivalHour,
          needByHour,
        }),
      );
    }

    if (donorLot.expiryHour <= arrivalHour) {
      rejectedReasons.push(
        reasonExpiryAtArrival({
          lotId: donorLot.lotId,
          expiryHour: donorLot.expiryHour,
          arrivalHour,
        }),
      );
    } else if (donorLot.expiryHour < arrivalHour + medicine.minShelfLifeAfterArrivalHours) {
      rejectedReasons.push(
        reasonExpiryBeforeUse({
          lotId: donorLot.lotId,
          expiryHour: donorLot.expiryHour,
          arrivalHour,
          minShelfLifeAfterArrivalHours: medicine.minShelfLifeAfterArrivalHours,
        }),
      );
    }
  }

  return {
    eligible: rejectedReasons.length === 0,
    arrivalHour,
    availableLotUnits,
    rejectedReasons,
  };
}
