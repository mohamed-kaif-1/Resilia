import { describe, expect, it } from 'vitest';
import { evaluateTransferEligibility } from '../../src/domain/eligibility';
import type { Facility, Medicine, ObservedLot, Route } from '../../src/domain/types';

const baseRecipient: Facility = {
  facilityId: 'A',
  name: 'Clinic A',
  supportedStorageTypes: ['ambient', 'cold-chain'],
};

const baseMedicine: Medicine = {
  medicineId: 'X',
  name: 'Amoxicillin',
  storageType: 'ambient',
  minShelfLifeAfterArrivalHours: 12,
};

const baseLot: ObservedLot = {
  lotId: 'LOT-B1',
  facilityId: 'B',
  medicineId: 'X',
  observedTotalUnits: 50,
  committedUnits: 10,
  countTimestampHour: 10,
  expiryHour: 100,
};

const baseRoute: Route = {
  routeId: 'R-BA',
  fromFacilityId: 'B',
  toFacilityId: 'A',
  travelHours: 8,
  capacityUnits: 60,
  available: true,
  supportedStorageTypes: ['ambient'],
};

describe('Transfer eligibility checks', () => {
  it('approves timely, compatible, non-expired, capacity-backed transfers (inclusive deadline)', () => {
    // dispatchHour 28 + travelHours 8 = arrivalHour 36 === needByHour 36 (timely)
    // arrivalHour 36 + minShelfLife 12 = 48 === expiryHour 48 (timely)
    const result = evaluateTransferEligibility({
      donorLot: { ...baseLot, expiryHour: 48 },
      route: baseRoute,
      recipientFacility: baseRecipient,
      medicine: baseMedicine,
      dispatchHour: 28,
      needByHour: 36,
      remainingRouteCapacity: 25,
    });

    expect(result.eligible).toBe(true);
    expect(result.arrivalHour).toBe(36);
    expect(result.availableLotUnits).toBe(40);
    expect(result.rejectedReasons).toEqual([]);
  });

  it('rejects missing route and unavailable route with ROUTE_UNAVAILABLE', () => {
    const missing = evaluateTransferEligibility({
      donorLot: baseLot,
      route: undefined,
      recipientFacility: baseRecipient,
      medicine: baseMedicine,
      dispatchHour: 0,
      needByHour: 36,
      remainingRouteCapacity: 0,
    });
    expect(missing.eligible).toBe(false);
    expect(missing.arrivalHour).toBeNull();
    expect(missing.rejectedReasons.map((r) => r.code)).toContain('ROUTE_UNAVAILABLE');
    expect(missing.rejectedReasons.map((r) => r.code)).toContain('INSUFFICIENT_ROUTE_CAPACITY');

    const unavailable = evaluateTransferEligibility({
      donorLot: baseLot,
      route: { ...baseRoute, available: false },
      recipientFacility: baseRecipient,
      medicine: baseMedicine,
      dispatchHour: 0,
      needByHour: 36,
      remainingRouteCapacity: 30,
    });
    expect(unavailable.eligible).toBe(false);
    expect(unavailable.rejectedReasons.map((r) => r.code)).toEqual(['ROUTE_UNAVAILABLE']);
  });

  it('rejects storage incompatibility on recipient or route with STORAGE_INCOMPATIBLE', () => {
    const coldMed: Medicine = {
      ...baseMedicine,
      storageType: 'cold-chain',
    };

    const routeIncompatible = evaluateTransferEligibility({
      donorLot: baseLot,
      route: baseRoute, // ambient only
      recipientFacility: baseRecipient, // supports cold-chain
      medicine: coldMed,
      dispatchHour: 0,
      needByHour: 36,
      remainingRouteCapacity: 30,
    });
    expect(routeIncompatible.eligible).toBe(false);
    expect(routeIncompatible.rejectedReasons.map((r) => r.code)).toEqual(['STORAGE_INCOMPATIBLE']);

    const recipientIncompatible = evaluateTransferEligibility({
      donorLot: baseLot,
      route: undefined,
      recipientFacility: { ...baseRecipient, supportedStorageTypes: ['ambient'] },
      medicine: coldMed,
      dispatchHour: 0,
      needByHour: 36,
      remainingRouteCapacity: 30,
    });
    expect(recipientIncompatible.eligible).toBe(false);
    expect(recipientIncompatible.rejectedReasons.map((r) => r.code)).toEqual([
      'ROUTE_UNAVAILABLE',
      'STORAGE_INCOMPATIBLE',
    ]);
  });

  it('rejects late arrivals, expired-at-arrival lots, insufficient post-arrival shelf life, and committed stock', () => {
    // dispatchHour 30 + travelHours 8 = 38 > needByHour 36 -> ARRIVAL_AFTER_DEADLINE
    // expiryHour 38 <= arrivalHour 38 -> EXPIRY_AT_ARRIVAL
    const expiredAndLate = evaluateTransferEligibility({
      donorLot: { ...baseLot, observedTotalUnits: 10, committedUnits: 10, expiryHour: 38 },
      route: baseRoute,
      recipientFacility: baseRecipient,
      medicine: baseMedicine,
      dispatchHour: 30,
      needByHour: 36,
      remainingRouteCapacity: 0,
    });

    expect(expiredAndLate.eligible).toBe(false);
    expect(expiredAndLate.availableLotUnits).toBe(0);
    expect(expiredAndLate.rejectedReasons.map((r) => r.code)).toEqual([
      'INSUFFICIENT_ROUTE_CAPACITY',
      'COMMITTED_STOCK',
      'ARRIVAL_AFTER_DEADLINE',
      'EXPIRY_AT_ARRIVAL',
    ]);

    // arrivalHour 8, minShelfLife 12 -> needs expiry >= 20; expiryHour 19 -> EXPIRY_BEFORE_USE
    const shortShelfLife = evaluateTransferEligibility({
      donorLot: { ...baseLot, expiryHour: 19 },
      route: baseRoute,
      recipientFacility: baseRecipient,
      medicine: baseMedicine,
      dispatchHour: 0,
      needByHour: 36,
      remainingRouteCapacity: 20,
    });
    expect(shortShelfLife.eligible).toBe(false);
    expect(shortShelfLife.rejectedReasons.map((r) => r.code)).toEqual(['EXPIRY_BEFORE_USE']);
  });
});
