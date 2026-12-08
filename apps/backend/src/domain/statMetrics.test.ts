import { describe, expect, it } from 'vitest';
import { effectiveMetrics, validStatValue } from './statMetrics.js';

describe('sport and club statistics settings', () => {
  it('offers distinct sport defaults and supports per-club switches and additions', () => {
    const basket = effectiveMetrics('basketball', []);
    const points = basket.find((item) => item.code === 'points')!;
    expect(effectiveMetrics('football', []).map((item) => item.code)).toContain('completed_passes');
    expect(effectiveMetrics('football', []).map((item) => item.code)).not.toContain('rebounds');
    expect(effectiveMetrics('basketball', [{ ...points, enabled: false }])
      .find((item) => item.code === 'points')?.enabled).toBe(false);
    expect(effectiveMetrics('basketball', []).find((item) => item.code === 'points')?.enabled).toBe(true);
  });
  it('keeps a measured zero valid and rejects invalid units', () => {
    expect(validStatValue('count', 0)).toBe(true);
    expect(validStatValue('count', 0.5)).toBe(false);
    expect(validStatValue('minutes', 12.5)).toBe(true);
    expect(validStatValue('percent', 100.1)).toBe(false);
  });
});
