import { reasonLateProcurement, reasonResidualGap } from './reasons';
import type { DecisionReason } from './types';

export interface ProcurementPlanInput {
  readonly facilityId: string;
  readonly medicineId: string;
  readonly netUnmetNeedTimeline: readonly number[];
  readonly orderPlacedHour: number;
  readonly leadTimeHours: number;
  readonly minOrderQty: number;
  readonly lotMultiple: number;
  readonly horizonHours: number;
}

export interface ProcurementPlanResult {
  readonly facilityId: string;
  readonly medicineId: string;
  readonly etaHour: number;
  readonly firstShortageHour: number | null;
  readonly bridgeGapUnits: number;
  readonly postEtaDemandUnits: number;
  readonly recommendedOrderUnits: number;
  readonly isLateProcurement: boolean;
  readonly reasons: readonly DecisionReason[];
}

export function planProcurement(input: ProcurementPlanInput): ProcurementPlanResult {
  const {
    facilityId,
    medicineId,
    netUnmetNeedTimeline,
    orderPlacedHour,
    leadTimeHours,
    minOrderQty,
    lotMultiple,
    horizonHours,
  } = input;

  if (!Number.isInteger(orderPlacedHour) || orderPlacedHour < 0) {
    throw new Error(
      `orderPlacedHour must be a finite non-negative integer, received: ${String(orderPlacedHour)}`,
    );
  }
  if (!Number.isInteger(leadTimeHours) || leadTimeHours < 0) {
    throw new Error(
      `leadTimeHours must be a finite non-negative integer, received: ${String(leadTimeHours)}`,
    );
  }
  if (!Number.isInteger(lotMultiple) || lotMultiple < 1) {
    throw new Error(`lotMultiple must be an integer >= 1, received: ${String(lotMultiple)}`);
  }
  if (!Number.isInteger(minOrderQty) || minOrderQty < 0) {
    throw new Error(`minOrderQty must be an integer >= 0, received: ${String(minOrderQty)}`);
  }
  if (!Number.isInteger(horizonHours) || horizonHours < 0) {
    throw new Error(`horizonHours must be an integer >= 0, received: ${String(horizonHours)}`);
  }

  const etaHour = orderPlacedHour + leadTimeHours;
  const effectiveLength = Math.min(horizonHours, netUnmetNeedTimeline.length);

  let firstShortageHour: number | null = null;
  let bridgeGapUnits = 0;
  let postEtaDemandUnits = 0;

  for (let h = 0; h < effectiveLength; h++) {
    const rawUnmet = netUnmetNeedTimeline[h]!;
    if (!Number.isFinite(rawUnmet)) {
      throw new Error(
        `netUnmetNeedTimeline[${h}] must be a finite number, received: ${String(rawUnmet)}`,
      );
    }
    const unmet = Math.max(0, rawUnmet);
    if (unmet > 0 && firstShortageHour === null) {
      firstShortageHour = h;
    }
    if (h < etaHour) {
      bridgeGapUnits += unmet;
    } else {
      postEtaDemandUnits += unmet;
    }
  }

  const recommendedOrderUnits =
    postEtaDemandUnits === 0
      ? 0
      : Math.ceil(Math.max(postEtaDemandUnits, minOrderQty) / lotMultiple) * lotMultiple;

  let isLateProcurement = false;
  const reasons: DecisionReason[] = [];

  if (firstShortageHour !== null && etaHour > firstShortageHour) {
    isLateProcurement = true;
    reasons.push(
      reasonLateProcurement({
        facilityId,
        medicineId,
        etaHour,
        firstShortageHour,
        bridgeGapUnits,
      }),
    );
  }

  if (bridgeGapUnits > 0) {
    reasons.push(
      reasonResidualGap({
        facilityId,
        medicineId,
        unmetUnits: bridgeGapUnits,
        firstShortageHour,
      }),
    );
  }

  return {
    facilityId,
    medicineId,
    etaHour,
    firstShortageHour,
    bridgeGapUnits,
    postEtaDemandUnits,
    recommendedOrderUnits,
    isLateProcurement,
    reasons,
  };
}
