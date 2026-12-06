import { describe, expect, it } from 'vitest';
import { planProcurement } from '../../src/domain/procurement';

describe('Procurement planning for unresolved shortages', () => {
  it('computes bridgeGapUnits and postEtaDemandUnits without retroactively crediting late arrivals', () => {
    // 72h horizon: 30 units unmet over [36, 48) (bridge), 40 units unmet over [48, 72) (post-ETA).
    // Order placed at h=0, leadTime=48 -> eta=48 > firstShortageHour=36 -> LATE_PROCUREMENT + RESIDUAL_GAP.
    const timeline = Array.from({ length: 72 }, (_, h) => {
      if (h >= 36 && h < 48) return h < 42 ? 3 : 2; // 6*3 + 6*2 = 30
      if (h >= 48 && h < 68) return 2; // 20*2 = 40
      return 0;
    });

    const plan = planProcurement({
      facilityId: 'A',
      medicineId: 'X',
      netUnmetNeedTimeline: timeline,
      orderPlacedHour: 0,
      leadTimeHours: 48,
      minOrderQty: 50,
      lotMultiple: 12,
      horizonHours: 72,
    });

    expect(plan.etaHour).toBe(48);
    expect(plan.firstShortageHour).toBe(36);
    expect(plan.bridgeGapUnits).toBe(30);
    expect(plan.postEtaDemandUnits).toBe(40);
    // max(40, 50) = 50 -> ceil(50/12)*12 = 60
    expect(plan.recommendedOrderUnits).toBe(60);
    expect(plan.isLateProcurement).toBe(true);
    expect(plan.reasons.map((r) => r.code)).toEqual(['LATE_PROCUREMENT', 'RESIDUAL_GAP']);
  });

  it('orders zero when postEtaDemandUnits is zero even if minOrderQty > 0 or eta >= horizonHours', () => {
    // Case A: zero unmet demand anywhere
    const zeroPlan = planProcurement({
      facilityId: 'A',
      medicineId: 'X',
      netUnmetNeedTimeline: new Array<number>(48).fill(0),
      orderPlacedHour: 0,
      leadTimeHours: 24,
      minOrderQty: 100,
      lotMultiple: 10,
      horizonHours: 48,
    });
    expect(zeroPlan.firstShortageHour).toBeNull();
    expect(zeroPlan.bridgeGapUnits).toBe(0);
    expect(zeroPlan.postEtaDemandUnits).toBe(0);
    expect(zeroPlan.recommendedOrderUnits).toBe(0);
    expect(zeroPlan.isLateProcurement).toBe(false);
    expect(zeroPlan.reasons).toEqual([]);

    // Case B: unmet exists only before etaHour (eta >= horizonHours) -> recommendedOrderUnits = 0, bridgeGap = 18
    const etaBeyondHorizon = planProcurement({
      facilityId: 'A',
      medicineId: 'X',
      netUnmetNeedTimeline: [0, 0, 18, 0],
      orderPlacedHour: 0,
      leadTimeHours: 10,
      minOrderQty: 50,
      lotMultiple: 10,
      horizonHours: 4,
    });
    expect(etaBeyondHorizon.etaHour).toBe(10);
    expect(etaBeyondHorizon.firstShortageHour).toBe(2);
    expect(etaBeyondHorizon.bridgeGapUnits).toBe(18);
    expect(etaBeyondHorizon.postEtaDemandUnits).toBe(0);
    expect(etaBeyondHorizon.recommendedOrderUnits).toBe(0);
    expect(etaBeyondHorizon.isLateProcurement).toBe(true);
    expect(etaBeyondHorizon.reasons.map((r) => r.code)).toEqual([
      'LATE_PROCUREMENT',
      'RESIDUAL_GAP',
    ]);
  });

  it('handles timely procurement (eta <= firstShortageHour) with zero bridge gap and no feasible transfer fallback', () => {
    // ETA = 12, firstShortageHour = 12 -> timely! bridgeGapUnits = 0, postEta = 25, minOrderQty = 10, lotMultiple = 5
    const timely = planProcurement({
      facilityId: 'A',
      medicineId: 'X',
      netUnmetNeedTimeline: Array.from({ length: 24 }, (_, h) => (h === 12 ? 25 : 0)),
      orderPlacedHour: 4,
      leadTimeHours: 8,
      minOrderQty: 10,
      lotMultiple: 5,
      horizonHours: 24,
    });

    expect(timely.etaHour).toBe(12);
    expect(timely.firstShortageHour).toBe(12);
    expect(timely.bridgeGapUnits).toBe(0);
    expect(timely.postEtaDemandUnits).toBe(25);
    expect(timely.recommendedOrderUnits).toBe(25);
    expect(timely.isLateProcurement).toBe(false);
    expect(timely.reasons).toEqual([]);

    // Edge: negative/clamped entries and ETA = 0 with bridgeGapUnits = 0 while eta > firstShortageHour is impossible unless eta > firstShortageHour
    // Also test etaHour > firstShortageHour when bridge unmet = 0? No, if firstShortageHour < etaHour then bridgeGapUnits > 0.
    // Let's test invalid inputs throwing errors cleanly.
    expect(() =>
      planProcurement({
        facilityId: 'A',
        medicineId: 'X',
        netUnmetNeedTimeline: [0],
        orderPlacedHour: 0,
        leadTimeHours: 1,
        minOrderQty: 0,
        lotMultiple: 0,
        horizonHours: 1,
      }),
    ).toThrow(/lotMultiple/);

    expect(() =>
      planProcurement({
        facilityId: 'A',
        medicineId: 'X',
        netUnmetNeedTimeline: [0],
        orderPlacedHour: 0,
        leadTimeHours: 1,
        minOrderQty: -1,
        lotMultiple: 1,
        horizonHours: 1,
      }),
    ).toThrow(/minOrderQty/);

    expect(() =>
      planProcurement({
        facilityId: 'A',
        medicineId: 'X',
        netUnmetNeedTimeline: [0],
        orderPlacedHour: 0,
        leadTimeHours: 1,
        minOrderQty: 0,
        lotMultiple: 1,
        horizonHours: -1,
      }),
    ).toThrow(/horizonHours/);
  });
});
