import { describe, expect, it } from 'vitest';
import { SHELF_DENSITIES, cleanDensity } from '../src/lib/density';

describe('shelf density', () => {
  it('lists the three sizes from the smallest to the largest', () => {
    expect(SHELF_DENSITIES).toEqual(['compact', 'standard', 'detailed']);
  });

  it('keeps the three sizes as they are', () => {
    expect(cleanDensity('compact')).toBe('compact');
    expect(cleanDensity('standard')).toBe('standard');
    expect(cleanDensity('detailed')).toBe('detailed');
  });

  it('reads anything else as standard', () => {
    for (const value of [undefined, null, 0, 1, 2, 3, NaN, {}, [], true, '', 'Compact', 'DETAILED', ' compact', 'large']) {
      expect(cleanDensity(value), String(value)).toBe('standard');
    }
  });
});
