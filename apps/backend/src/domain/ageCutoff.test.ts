import { describe, it, expect } from 'vitest';
import { playerAgeClass, validCutoff, firstEligibleBirthDate, underAgeFromCode } from './ageCutoff.js';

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

it('classifies birthdays on the federation cutoff and prefers U14 over eligible older teams', () => {
  const base = { federationId: 'fed', minAge: null, ageOverride: null, fullVersion: false, year: 2026, month: 12, day: 31 };
  const rules = [16, 14].map(n => ({ ...base, code: 'MU'+n, label: 'MU'+n, maxAge: n }));
  expect(playerAgeClass('2013-01-01', rules)).toBe('U14');
  expect(playerAgeClass('2012-12-31', rules)).toBe('U16');
  expect(playerAgeClass(null, rules)).toBeNull();
  expect(playerAgeClass('2001-12-31', rules)).toBeNull();
  expect(playerAgeClass('2012-12-31', [{ ...rules[1], fullVersion: true, maxAge: 15 }])).toBe('U14');
});
