export interface GoldenCommonSlice {
  readonly recipient: string;
  readonly medicine: string;
  readonly required_bridge_units: number;
  readonly first_shortage_hour: number;
  readonly dispatch_cutoff_hour: number;
  readonly travel_hours: number;
  readonly donor: string;
  readonly ledger_eligible_units: number;
  readonly minimum_retained_units: number;
  readonly alternate_donor: string;
  readonly alternate_available_units: number;
}

export type GoldenCaseId =
  | 'confirmed_surplus'
  | 'limited_surplus'
  | 'confirmation_too_late';

export interface GoldenCaseExpected {
  readonly B: number;
  readonly C: number;
  readonly residual_gap: number;
}

export interface GoldenCaseDefinition {
  readonly id: GoldenCaseId;
  readonly label: string;
  readonly count_revealed_hour: number;
  readonly physical_eligible_units: number;
  readonly expected: GoldenCaseExpected;
}

export interface GoldenFixture {
  readonly schema_version: 1;
  readonly description: string;
  readonly sourceLabel: string;
  readonly common: GoldenCommonSlice;
  readonly cases: readonly GoldenCaseDefinition[];
}

export const GOLDEN_VERIFY_BEFORE_TRANSFER: GoldenFixture = {
  schema_version: 1,
  description:
    'Golden decision fixtures. This is a decision slice, not a complete forecast dataset.',
  sourceLabel: 'Synthetic Verify Before Transfer Golden Fixture (Simulated)',
  common: {
    recipient: 'A',
    medicine: 'X',
    required_bridge_units: 30,
    first_shortage_hour: 36,
    dispatch_cutoff_hour: 12,
    travel_hours: 8,
    donor: 'B',
    ledger_eligible_units: 90,
    minimum_retained_units: 45,
    alternate_donor: 'C',
    alternate_available_units: 12,
  },
  cases: [
    {
      id: 'confirmed_surplus',
      label: '80 confirmed in time',
      count_revealed_hour: 4,
      physical_eligible_units: 80,
      expected: {
        B: 30,
        C: 0,
        residual_gap: 0,
      },
    },
    {
      id: 'limited_surplus',
      label: '50 confirmed in time',
      count_revealed_hour: 4,
      physical_eligible_units: 50,
      expected: {
        B: 5,
        C: 12,
        residual_gap: 13,
      },
    },
    {
      id: 'confirmation_too_late',
      label: 'Confirmation misses the cutoff',
      count_revealed_hour: 14,
      physical_eligible_units: 80,
      expected: {
        B: 0,
        C: 12,
        residual_gap: 18,
      },
    },
  ],
};
