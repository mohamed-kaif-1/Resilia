import { describe, expect, it } from 'vitest';
import { GOLDEN_VERIFY_BEFORE_TRANSFER } from '../../src/fixtures/golden';

describe('Startup golden fixture', () => {
  it('encodes the exact Verify Before Transfer golden parameters and 3 cases', () => {
    const { common, cases } = GOLDEN_VERIFY_BEFORE_TRANSFER;

    expect(common.recipient).toBe('A');
    expect(common.medicine).toBe('X');
    expect(common.required_bridge_units).toBe(30);
    expect(common.first_shortage_hour).toBe(36);
    expect(common.dispatch_cutoff_hour).toBe(12);
    expect(common.travel_hours).toBe(8);
    expect(common.donor).toBe('B');
    expect(common.ledger_eligible_units).toBe(90);
    expect(common.minimum_retained_units).toBe(45);
    expect(common.alternate_donor).toBe('C');
    expect(common.alternate_available_units).toBe(12);

    expect(cases).toHaveLength(3);
    expect(cases[0]?.expected).toEqual({ B: 30, C: 0, residual_gap: 0 });
    expect(cases[1]?.expected).toEqual({ B: 5, C: 12, residual_gap: 13 });
    expect(cases[2]?.expected).toEqual({ B: 0, C: 12, residual_gap: 18 });
  });
});
