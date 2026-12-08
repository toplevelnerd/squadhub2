import { describe, it, expect } from 'vitest';
import { validCutoff, firstEligibleBirthDate, underAgeFromCode } from './ageCutoff.js';

describe('federation age cutoff', () => {
  it('allows the first eligible birthday and all later dates in a U14 season', () => {
    expect(firstEligibleBirthDate(2026, 12, 31, 14)).toBe('2013-01-01');
    expect(firstEligibleBirthDate(2027, 1, 1, 14)).toBe('2013-01-02');
    expect(firstEligibleBirthDate(2027, 9, 1, 14)).toBe('2013-09-02');
  });
  it('recognizes canonical youth classes and rejects invalid recurring dates', () => {
    expect(underAgeFromCode('MU14')).toBe(14);
    expect(underAgeFromCode('senior')).toBeNull();
    expect(validCutoff(2, 29)).toBe(false);
    expect(validCutoff(4, 31)).toBe(false);
  });
});
