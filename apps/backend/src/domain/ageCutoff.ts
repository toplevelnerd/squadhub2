export type YearBasis = 'season_start' | 'season_end';

export function validCutoff(month: number, day: number) {
  return month >= 1 && month <= 12 && day >= 1 &&
    day <= new Date(Date.UTC(2001, month, 0)).getUTCDate();
}

export function firstEligibleBirthDate(year: number, month: number, day: number, underAge: number) {
  // On the cutoff a player born exactly N years earlier has already reached N.
  const next = new Date(Date.UTC(year - underAge, month - 1, day + 1));
  return next.toISOString().slice(0, 10);
}

export function underAgeFromCode(code: string) {
  const match = /^(?:[MWFX])?U[-_ ]?([1-9][0-9]?)$/i.exec(code);
  return match ? Number(match[1]) : null;
}
