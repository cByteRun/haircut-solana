import { describe, expect, it } from 'vitest';
import { usd } from '../web/src/lib/format.ts';

describe('usd formatter', () => {
  it('prints what a new Intl.NumberFormat per call printed', () => {
    const fresh = (value: number, digits: number) => '$' + new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: digits }).format(value);
    for (const [value, digits] of [[1_234, 1], [56_789, 1], [1_250_000, 2], [987_654_321, 0], [12_000, 1]] as const) {
      expect(usd(value, digits)).toBe(fresh(value, digits));
      expect(usd(-value, digits)).toBe('-' + fresh(value, digits));
    }
    expect(usd(42.5)).toBe('$42.50');
    expect(usd(null)).toBe('—');
  });
});
